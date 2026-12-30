"""Local Studio supplements and source-bound direction for existing AIR production jobs."""
import argparse
import json
import math
import sqlite3
import time
from contextlib import closing
from datetime import date, datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent
RULES = BASE / 'channelDirection.json'
if not RULES.exists():
    RULES = BASE.parent / 'auth-web/lib/channelDirection.json'
POLICY = json.loads(RULES.read_text(encoding='utf-8'))
HOUR = 3600000
HORIZONS = (24, 72, 168)
SHORT = {'x-story', 'amazon', 'fortune'}


def reports(remote, channels):
    keys = ['air_public_metrics_v1:' + c for c in set(channels)]
    rows = remote('GET', params={'select':'key,value', 'key':'in.('+','.join(keys)+')'})
    result = {}
    for row in rows:
        data = json.loads(row['value'])
        if row['key'] in keys and row['key'] == 'air_public_metrics_v1:'+data['channel']:
            result[data['channel']] = data
    return result


def opened():
    db = sqlite3.connect(BASE/'performance.sqlite3',timeout=5)
    db.execute('''CREATE TABLE IF NOT EXISTS reviews(
        channel TEXT, video TEXT, horizon INTEGER, observed INTEGER, reviewed INTEGER,
        state TEXT, values_json TEXT, PRIMARY KEY(channel, video, horizon, observed))''')
    return db


def points(report, series):
    for v in report.get('videos', []):
        if v.get('hidden') or v['series'] != series:
            continue
        for h in HORIZONS:
            p = v['points'].get(str(h))
            if p and 0 <= p['at']-v['published']-h*HOUR < 2*HOUR:
                yield v, h, p


def review(db,channel,v,h,p):
    return db.execute('SELECT state,reviewed,values_json FROM reviews WHERE channel=? AND video=? AND horizon=? AND observed=?',
                      (channel,v['id'],h,p['at'])).fetchone()


def action(series, metrics):
    if not metrics or metrics.get('views',0)<50:
        return None
    if series in SHORT:
        if metrics.get('stayed',100)<45:
            return '첫 화면에서 관계·효용을 즉시 보여주고 첫 문장을 줄인다.'
        if metrics.get('avg_pct',100)<75:
            return '중간 설명을 줄이고 핵심 정보를 읽을 시간을 확보한다.'
    else:
        if metrics.get('impressions',0)>=300 and metrics.get('ctr',100)<2:
            return '제목과 썸네일을 하나의 구체적 의문으로 통일하고 축소본 가독성을 확인한다.'
        if metrics.get('avg_pct',100)<25:
            return '제목의 핵심 증거나 대사를 5초 안에 먼저 보여주고 배경 설명은 뒤로 옮긴다.'
    return None


def brief(series, channel, day, remote, now=None):
    policy=POLICY.get(series)
    if not policy or policy['channel']!=channel:
        return {}
    now=now or int(time.time()*1000)
    out={'channel':channel,'series':series,'guide':policy['guide'],'experiment':policy['seed'],'evidence':[]}
    if series=='defense':
        out['receipt_guide']=('하루뉴스 새 회차의 원본과 최종 MP4는 G:/AIRStudio/WorkData/TestOutputs/harunews-주제영문-YYYYMMDD 폴더에 모은다. '
            '같은 폴더의 youtube-reservation.json에 file, sha256, videoId, channelId, privacy, publishAt, verifiedAt을 기록한다. '
            '실제 업로드와 썸네일 확인을 마친 후 YouTube를 재조회해 processing, upload를 실제 상태로 갱신한다. '
            'succeeded와 processed가 확인되면 관제센터 자동 정리 대상이다. 자료를 직접 삭제하지 않는다.')
    if series=='ko-drama':
        out['length']='12~15분' if date.fromisoformat(day).toordinal()%2 else '20분'
    if series=='ja-drama':
        out['setting']='에도 시대' if date.fromisoformat(day).toordinal()%2 else '현대 일본'
    try:
        report=reports(remote,[channel])[channel]
        by_age={}
        with closing(opened()) as db:
            for v,h,p in points(report,series):
                if now-p['at']>14*24*HOUR or p['at']<by_age.get(h,{}).get('observed',0):
                    continue
                stored=review(db,channel,v,h,p)
                data=json.loads(stored[2]) if stored and stored[0]=='ok' else {}
                by_age[h]={'video':v['id'],'hours':h,'published':v['published'],'observed':p['at'],
                    'views':p['views'],'likes':p.get('likes'),'comments':p.get('comments'),
                    'analysis':p.get('analysis',{}),'studio':data,'studio_at':stored[1] if stored else None}
        out['evidence']=sorted(by_age.values(),key=lambda e:(e['observed'],e['hours']),reverse=True)
        for e in out['evidence']:
            choice=action(series,e['studio'])
            mode=e['analysis'].get('mode')
            if choice or mode in ('repeat','test','hold'):
                out['reference_video']=e['video']
                out['experiment']=choice or {
                    'repeat':'강한 편의 갈등 전개나 효용을 보여준 방법만 새 소재에서 다시 검증한다.',
                    'test':'조회가 낮아진 원인을 단정하지 말고 첫 화면에 결과나 효용을 먼저 보여주는 한 가지를 시험한다.',
                    'hold':'소재를 바꾸되 현재 전개와 표현 방식을 유지한다.'}[mode]
                break
    except Exception:
        out['notice']='성과 조회 일시 실패. 기존 채널 방향으로 계속하고 작업 기록에 남긴다.'
    return out


def pending(remote, now):
    all_reports=reports(remote,[s['channel'] for s in POLICY.values()])
    queue=[]
    issues=[]
    with closing(opened()) as db:
        for series,rule in POLICY.items():
            c=rule['channel']
            r=all_reports.get(c,{})
            if now-r.get('discovered',0)>3*HOUR:
                issues.append([series,'stale'])
            for v in r.get('videos',[]):
                if v['series']!=series or v.get('hidden'):continue
                for h in HORIZONS:
                    due=v['published']+h*HOUR
                    if due>int(datetime.fromisoformat('2026-12-28T20:00:00+09:00').timestamp()*1000) and 2*HOUR<=now-due<3*HOUR and str(h) not in v['points']:
                        issues.append([v['id'],h,'missed'])
            for v,h,p in points(r,series):
                rec=review(db,c,v,h,p)
                if now-p['at']>24*HOUR or rec and (rec[0]=='ok' or now-rec[1]<6*HOUR):
                    continue
                queue.append(dict(series=series,channel=c,video=v['id'],hours=h,views=p['views'],observed=p['at'],
                                  analysis=p.get('analysis'),format='short' if series in SHORT else 'long'))
    return {'pending':queue,'issues':issues,'channels':len(all_reports)}


def record(remote, series, video, hours, data, now):
    c=POLICY[series]['channel']
    r=reports(remote,[c])[c]
    v,h,p=next((v,h,p) for v,h,p in points(r,series) if v['id']==video and hours==h and 0<=now-p['at']<24*HOUR)
    allowed={'views','avg_pct','seconds','subscribers'}|({'stayed','engaged','shown'} if series in SHORT else {'ctr','impressions','first30'})
    if not isinstance(data,dict) or set(data)-allowed or any(type(x) not in (int,float) or not math.isfinite(x)
            or (x<0 and k!='subscribers') or (k in ('stayed','ctr') and x>100) for k,x in data.items()):
        raise ValueError('지표 이름과 수치를 확인하세요.')
    ok='views' in data and bool(data.keys() & {'avg_pct','ctr','stayed','seconds'})
    state='ok' if ok else 'retry'
    with closing(opened()) as db, db:
        old=review(db,c,v,h,p)
        if old and old[0]=='ok':
            return {'state':'already reviewed'}
        if ok and series=='fortune' and data['views']>=50:
            variant='sign' if data.get('stayed',100)<45 else 'lead'
            signal={'variant':variant,'observed':p['at'],'video':video}
            key='air_fortune_layout_v1:'+c
            remote('POST',params={'on_conflict':'key'},json={'key':key,'value':json.dumps(signal)})
        db.execute('INSERT OR REPLACE INTO reviews VALUES(?,?,?,?,?,?,?)',(c,video,h,p['at'],now,state,json.dumps(data)))
    return {'state':state,'next':action(series,data)}


if __name__=='__main__':
    from controller import remote
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=['pending','brief','record'])
    parser.add_argument('series',nargs='?',choices=list(POLICY))
    parser.add_argument('video',nargs='?')
    parser.add_argument('hours',nargs='?',type=int,choices=HORIZONS)
    args=parser.parse_args()
    now=int(time.time()*1000)
    if args.command=='pending':
        result=pending(remote,now)
    elif args.command=='brief':
        result=brief(args.series,POLICY[args.series]['channel'],str(date.today()),remote)
    else:
        result=record(remote,args.series,args.video,args.hours,json.loads(input()),now)
    print(json.dumps(result,ensure_ascii=False,indent=2))
