"""Bridge the five web schedules to their original, owner-bound Codex heartbeats."""
from contextlib import closing
import hashlib
import argparse
import json
import re
import secrets
import sys
import sqlite3
import time
import tomllib
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from dotenv import dotenv_values

HOME = Path('G:/AIRStudio/WorkData/Codex/DailySeries')
REPO = Path('G:/AIRStudio/Projects/LongformGenerator')
MEDIA = Path('G:/AIRStudio/WorkData/Media/AIRStudio')
DRAMA = Path('D:/AIRStudio/Media/NightlyThrillers')
KST = ZoneInfo('Asia/Seoul')
GROUPS = {
    'drama': ('12b9eac4-f3d1-47ca-9d8b-76e07c17c21e', '01a2a291-a3d0-7b92-891a-b0b934b3facd'),
    'amazon': ('1473c250-db58-4d0b-af6b-f288be9f8787', '01a2a1ed-d576-7bb1-b8c5-e782a5b43d70'),
    'history': ('1988e845-a772-4401-b795-348a4277fd4b', '01a2b545-95cd-7631-8591-219123766189'),
    'x-story': ('2e27005a-c036-438a-8a08-22a2aca1af2b', '01a2a1cd-a368-70d2-a1c0-f1ae8c8f5ce5'),
}
CONFIG = 'air_series_schedule_v1:'
APPLIED = 'air_series_applied_v1:'
VIDEO_ID = re.compile(r'[A-Za-z0-9_-]{11}')
CHANNEL = re.compile(r'UC[A-Za-z0-9_-]{22}')
CLOCK = re.compile(r'(?:[01]\d|2[0-3]):[0-5]\d')
LEASE = 6 * 3600


def presets():
    return json.loads((HOME / 'dailySeriesDefaults.json').read_text(encoding='utf-8-sig'))


def remote(method, *, ignore_duplicates=False, **kwargs):
    env = dotenv_values(REPO / '.env')
    key = env['SUPABASE_SERVICE_ROLE_KEY']
    url = env['NEXT_PUBLIC_SUPABASE_URL'].rstrip('/') + '/rest/v1/global_settings'
    headers = {'apikey': key, 'Authorization': 'Bearer ' + key,
               'Prefer': ('resolution=ignore-duplicates,return=minimal' if ignore_duplicates else 'resolution=merge-duplicates,return=minimal')}
    r = requests.request(method, url, headers=headers, timeout=12, **kwargs)
    if not r.ok:
        raise ValueError('예약 DB 응답 오류 HTTP ' + str(r.status_code))
    return r.json() if r.content else None


def configuration():
    defaults = presets()
    keys = [prefix+c['id'] for c in defaults for prefix in (CONFIG, APPLIED)]
    rows = remote('GET', params={'select': 'key,value,updated_at', 'key': 'in.('+','.join(keys)+')'})
    by_key = {r['key']: r for r in rows}
    configs = []
    for default in defaults:
        row = by_key.get(CONFIG+default['id'])
        overrides = json.loads(row['value']) if row else {}
        c = {**default, 'enabled': True, **{k: overrides[k] for k in ('enabled','channel','production','publication','days') if k in overrides}}
        if not (type(c['enabled']) is bool and CHANNEL.fullmatch(c['channel']) and CLOCK.fullmatch(c['production'])
                and c['days'] in (0,1) and (c['publication'] is None or CLOCK.fullmatch(c['publication']))):
            raise ValueError('잘못된 예약 설정: '+default['id'])
        c['revision'] = row['updated_at'] if row else 'initial'
        c['applied'] = by_key.get(APPLIED+c['id'],{}).get('value') == c['revision']
        configs.append(c)
    return configs


def slot(c, day):
    """The primary key is the original production date, independent of edits and channel."""
    start = datetime.fromisoformat(f"{day}T{c['production']}").replace(tzinfo=KST)
    zone = ZoneInfo(c['zone'])
    local_day = start.astimezone(zone).date() + timedelta(days=c['days'] if c['publication'] else 0)
    target = None
    if c['publication']:
        target = datetime.fromisoformat(f"{local_day}T{c['publication']}").replace(tzinfo=zone)
        # Round-trip through KST to move a skipped New York wall time forward by the DST gap.
        # fold=0 (the default) picks the first occurrence of a repeated wall time.
        target = target.astimezone(KST).astimezone(zone)
    return {'series':c['id'], 'day':str(day), 'start':start.isoformat(), 'release_day':str(local_day),
            'publish_at':target.isoformat() if target else None, 'channel':c['channel'], 'revision':c['revision']}


def receipt_files(series):
    if series in ('ko-drama','ja-drama'):
        return DRAMA.glob('20??-??-??/'+('ja/' if series=='ja-drama' else '')+'youtube-upload.json')
    if series=='history':
        return (MEDIA/'histori').glob('20??-??-??-*/게시 정보.json')
    if series=='amazon':
        return (MEDIA/'AmazonUSShorts').glob('*/youtube-upload.json')
    return (MEDIA/'LoveYou3am/Series').glob('[0-9][0-9][0-9]/youtube.json')


def receipts(c):
    for f in receipt_files(c['id']):
        d=json.loads(f.read_text(encoding='utf-8-sig'))
        vid=d.get('video_id') or d.get('videoId') or d.get('id')
        if not vid or not VIDEO_ID.fullmatch(str(vid)):
            continue
        if c['id']=='x-story' and vid=='5_WJOzSEkCI':
            continue  # Permanently private introduction.
        for field in ('series_release_day','scheduled_at','target_local','publishAt','date','publishedDateKST'):
            value=str(d.get(field) or '')[:10]
            if re.fullmatch(r'\d{4}-\d{2}-\d{2}',value):
                yield str(date.fromisoformat(value)),str(vid),str(f)
                break


def database():
    db=sqlite3.connect(HOME/'runs.sqlite3',timeout=10,isolation_level=None)
    db.row_factory=sqlite3.Row
    db.execute('PRAGMA journal_mode=WAL')
    db.execute("""CREATE TABLE IF NOT EXISTS runs(
        series TEXT, day TEXT, release_day TEXT, phase TEXT, token TEXT, until REAL,
        channel TEXT, publish_at TEXT, video TEXT, receipt TEXT,
        PRIMARY KEY(series,day), UNIQUE(series,release_day))""")
    db.execute('CREATE TABLE IF NOT EXISTS reminders(series TEXT, day TEXT, sent REAL, PRIMARY KEY(series,day))')
    db.execute("""CREATE TABLE IF NOT EXISTS direction_history(
        series TEXT, day TEXT, channel TEXT, brief TEXT, PRIMARY KEY(series,day,channel))""")
    return db


def existing(db,s):
    return db.execute('SELECT * FROM runs WHERE series=? AND (day=? OR release_day=?)',
                      (s['series'],s['day'],s['release_day'])).fetchone()


def import_existing(db,configs):
    # Only at cutover: legacy receipts use the original release day offset.
    count=0
    with db:
        for c in configs:
            for day,vid,f in receipts(c):
                prod=date.fromisoformat(day)-timedelta(days=c['days'])
                count+=db.execute("INSERT OR IGNORE INTO runs VALUES(?,?,?,'registered',NULL,0,?,NULL,?,?)",
                                  (c['id'],str(prod),day,c['channel'],vid,f)).rowcount
    return count


def wake_times(c,now):
    times={c['production']}
    if c['id']=='x-story':
        times.add('19:07')
    if c['id'] in ('history','x-story') and c['publication']:
        target=datetime.fromisoformat(slot(c,now.date())['publish_at']).astimezone(KST)
        times.add((target+timedelta(minutes=7 if c['id']=='x-story' else 0)).strftime('%H:%M'))
    return times


def automation_prompt(group):
    script=str(HOME/'controller.py')
    return (f"AIR Studio 웹어드민 연동 제작 예약 · {group}. 먼저 이 PC에서 python -X utf8 \"{script}\" plan {group} 을 실행하세요. "
            f"그 결과에 표시된 회차와 action만 처리하세요. 실행 규칙은 {HOME}/RUNBOOK.md, 기존 시리즈 제작 지침은 {HOME}/guides/{group}.md에서 읽으세요. "
            "웹 설정·회차 원장과 현재 사용자 변경이 예전 고정 시간·채널보다 우선합니다. 오류면 제작·게시를 멈추고 원인을 보고하세요. "
            "작업이 없으면 조용히 종료하세요. 중복 제작·업로드를 하지 마세요.")


def sync_plan(configs,ack=False):
    changes=[]
    now=datetime.now(KST)
    for group,(uid,thread) in GROUPS.items():
        rows=[c for c in configs if c['group']==group]
        times=sorted(set().union(*(wake_times(c,now) for c in rows if c['enabled'])))
        active=bool(times)
        file=Path.home()/'.codex/automations'/uid/'automation.toml'
        doc=tomllib.loads(file.read_text(encoding='utf-8-sig'))
        if doc['target_thread_id']!=thread or doc['kind']!='heartbeat':
            raise ValueError('기존 제작 채팅 연결이 변경됐습니다: '+group)
        hours=sorted({int(t[:2]) for t in times})
        minutes=sorted({int(t[3:]) for t in times})
        rule=('FREQ=DAILY;BYHOUR='+','.join(map(str,hours))+';BYMINUTE='+','.join(map(str,minutes))+';BYSECOND=0') if times else doc['rrule']
        status='ACTIVE' if active else 'PAUSED'
        prompt=automation_prompt(group)
        original=(HOME/'guides'/(group+'.md')).read_text(encoding='utf-8')
        if doc['prompt'] not in (prompt,original):
            raise ValueError('기존 제작 지침이 외부에서 수정됐습니다. 변경 내용을 보존하고 연결을 재확인하세요: '+group)
        desired=(status,rule.removeprefix('RRULE:'),prompt)
        appdb=Path.home()/'.codex/sqlite/codex.db'
        with closing(sqlite3.connect(appdb.as_uri()+'?mode=ro',uri=True,timeout=4)) as app:
            registered=app.execute('SELECT status,rrule,prompt,target_thread_id FROM automations WHERE id=?',(uid,)).fetchone()
        if not registered or registered[3]!=thread:
            raise ValueError('Codex에 등록된 제작 예약을 찾을 수 없습니다: '+group)
        if (doc['status'],doc['rrule'].removeprefix('RRULE:'),doc['prompt'])!=desired or (registered[0],registered[1].removeprefix('RRULE:'),registered[2])!=desired:
            changes.append(dict(mode='update',kind='heartbeat',id=uid,name=doc['name'],targetThreadId=thread,
                                rrule=rule,status=status,prompt=prompt))
        elif ack:
            for c in rows:
                if not c['applied']:
                    remote('POST',params={'on_conflict':'key'},json={'key':APPLIED+c['id'],'value':c['revision']})
    return changes


def run_action(db,c,day,now):
    s=slot(c,day)
    if not c['enabled'] or now<datetime.fromisoformat(s['start']):
        return None
    row=existing(db,s)
    if row and row['phase']=='registered':
        return None
    if row and row['day']!=str(day):
        return None
    if row and row['phase']=='uploading':
        return {**s,'action':'reconcile','claimed_release_day':row['release_day'],'claimed_channel':row['channel']}
    if row and row['until']>time.time():
        return None
    for release,vid,f in receipts(c):
        if release==s['release_day']:
            return {**s,'action':'verify_existing','video':vid,'receipt':f}
    if s['publish_at'] and datetime.fromisoformat(s['publish_at'])<=now:
        return None
    return {**s,'action':'resume' if row else 'claim'}


def plan(db,configs,group,now):
    output=[]
    for c in configs:
        if c['group']!=group or not c['enabled']:continue
        # Desktop wakes can lead or lag the nominal RRULE by several minutes,
        # including crossing midnight. Always claim the nominal KST production day.
        for offset in (-1,0,1):
            day=now.date()+timedelta(days=offset)
            start=datetime.fromisoformat(slot(c,day)['start'])
            delta=(start-now).total_seconds()
            if 0<delta<=900:
                output.append({'action':'wait_until','series':c['id'],'start':start.isoformat()})
            elif delta<=0 and (offset==0 or delta>=-900):
                a=run_action(db,c,day,now)
                if a:output.append(a)
        # Allow original publication checks without claiming another production.
        if c['id'] in ('history','x-story') and c['publication']:
            for release,vid,f in receipts(c):
                check_at=datetime.fromisoformat(release+'T'+c['publication']).replace(tzinfo=ZoneInfo(c['zone']))
                if 0<(check_at-now).total_seconds()<=900:
                    output.append({'action':'wait_until','series':c['id'],'start':check_at.isoformat()})
                if release==str(now.astimezone(ZoneInfo(c['zone'])).date()) and now>=check_at:
                    output.append(dict(action='verify_public',series=c['id'],video=vid,receipt=f))
    for row in db.execute("SELECT series,day,channel,release_day FROM runs WHERE phase='uploading' AND day<?",(str(now.date()),)):
        if any(c['id']==row['series'] and c['group']==group for c in configs):
            output.append({'action':'reconcile',**dict(row)})
    return output


def reserve_remote_slot(s):
    """The cloud scheduler uses these same insert-only production and release keys."""
    owner = hashlib.sha256(b'ejsh0519@naver.com').hexdigest()
    prefix = 'air_legacy_episode_v1:' + owner + ':' + s['series'] + ':'
    keys = [prefix + 'day:' + s['day'], prefix + 'release:' + s['release_day']]
    value = json.dumps({'executor':'desktop','day':s['day']}, separators=(',', ':'))
    remote('POST', ignore_duplicates=True, params={'on_conflict':'key'},
           json=[{'key':key, 'value':value} for key in keys])
    rows = remote('GET', params={'select':'key,value','key':'in.('+','.join(keys)+')'})
    if len(rows)!=2 or any(json.loads(row['value'])!={'executor':'desktop','day':s['day']} for row in rows):
        raise ValueError('서버 또는 다른 회차가 이미 이 제작일·공개일을 점유했습니다.')


def transition(db,c,args,now):
    day=date.fromisoformat(args.day)
    s=slot(c,day)
    direction={}
    if args.command=='claim':
        from channel_feedback import brief
        direction=brief(c['id'],s['channel'],str(day),remote)
    db.execute('BEGIN IMMEDIATE')
    try:
        row=db.execute('SELECT * FROM runs WHERE series=? AND day=?',(c['id'],str(day))).fetchone()
        if args.command=='claim':
            a=run_action(db,c,day,now)
            same_slot=day==now.date() or 0<=(now-datetime.fromisoformat(s['start'])).total_seconds()<=900
            if not same_slot or not a or a['action'] not in ('claim','resume'):
                raise ValueError('현재 시각에 제작 가능한 미점유 회차가 없습니다.')
            reserve_remote_slot(s)
            token=secrets.token_urlsafe(24)
            if row:
                db.execute("UPDATE runs SET token=?,until=? WHERE series=? AND day=?",(token,time.time()+LEASE,c['id'],str(day)))
            else:
                db.execute("INSERT INTO runs VALUES(?,?,?,'working',?,?,?,?,NULL,NULL)",(c['id'],str(day),s['release_day'],token,time.time()+LEASE,s['channel'],s['publish_at']))
            result={**s,'token':token,'resume':bool(row)}
            params=(s['series'],str(day),s['channel'])
            if not row and direction:
                db.execute('INSERT OR IGNORE INTO direction_history VALUES(?,?,?,?)',
                           (*params,json.dumps(direction,ensure_ascii=False)))
            saved=db.execute('SELECT brief FROM direction_history WHERE series=? AND day=? AND channel=?',params).fetchone()
            if saved:
                result['production_direction']=json.loads(saved[0])
        elif args.command=='reconcile':
            match=next(((vid,f) for rd,vid,f in receipts(c) if rd==(row['release_day'] if row else s['release_day']) and vid==args.video),None)
            if not match:raise ValueError('같은 회차의 등록 영상 ID와 영수증이 필요합니다.')
            if row:
                if row['video'] and row['video']!=match[0]:raise ValueError('등록된 영상 ID 불일치')
                db.execute("UPDATE runs SET phase='registered',token=NULL,until=0,video=?,receipt=? WHERE series=? AND day=?",(*match,c['id'],str(day)))
            else:
                db.execute("INSERT INTO runs VALUES(?,?,?,'registered',NULL,0,?,?,?,?)",(c['id'],str(day),s['release_day'],s['channel'],s['publish_at'],*match))
            result={'registered':match[0]}
        else:
            if not row or not args.token or row['token']!=args.token or row['phase']!='working' or row['until']<time.time():
                raise ValueError('제작권이 만료되었거나 다른 실행이 게시 단계에 들어갔습니다.')
            if not c['enabled']:raise ValueError('웹어드민에서 이 예약을 껐습니다.')
            if args.command=='before-upload':
                reserve_remote_slot(s)
                if any(rd in (s['release_day'],row['release_day']) for rd,_,_ in receipts(c)):
                    raise ValueError('같은 날짜의 유튜브 기록이 있습니다. 새 업로드 대신 기존 영상을 확인하세요.')
                if s['publish_at'] and datetime.fromisoformat(s['publish_at'])<=now:
                    raise ValueError('공개 시각이 지났습니다. 임의 공개하지 마세요.')
                db.execute("UPDATE runs SET phase='uploading',release_day=?,channel=?,publish_at=? WHERE series=? AND day=?",
                           (s['release_day'],s['channel'],s['publish_at'],c['id'],str(day)))
            else:
                db.execute("UPDATE runs SET until=? WHERE series=? AND day=?",(time.time()+LEASE,c['id'],str(day)))
            result=s
        db.commit()
        return result
    except BaseException:
        db.rollback()
        raise


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('command',choices=['plan','claim','check','before-upload','reconcile','import-existing','sync-plan','sync-ack','catchup','stock-check','stock-ready'])
    parser.add_argument('id',nargs='?');parser.add_argument('day',nargs='?')
    parser.add_argument('--token');parser.add_argument('--video')
    args=parser.parse_args()
    configs=configuration()
    api=sys.modules[__name__]
    if args.command.startswith('sync-'):
        result=sync_plan(configs,args.command=='sync-ack')
        if args.command=='sync-ack':
            try:
                import production_center
                production_center.push(api,configs,datetime.now(KST))
            except Exception as exc:
                print('관제 갱신 지연:',type(exc).__name__,file=sys.stderr)
        return result
    with closing(database()) as db:
        if args.command=='import-existing':return {'imported':import_existing(db,presets())}
        now=datetime.now(KST)
        if args.command=='catchup':
            groups=set()
            for c in configs:
                if not c['enabled']:continue
                day=now.date()
                start=datetime.fromisoformat(slot(c,day)['start'])
                if c['revision']!='initial' and datetime.fromisoformat(c['revision'])>start:continue
                late=(now-start).total_seconds()
                # Give the nominal heartbeat its turn. A saved-but-unsynced timing
                # change can need an immediate nudge. Never replay an old day.
                if late<0 or (c['applied'] and late<1200):continue
                s=slot(c,day)
                row=existing(db,s)
                if row:
                    try:
                        import production_center
                        if not production_center.recoverable(HOME,row,s,now):continue
                    except Exception:
                        continue
                elif late>7200:continue
                action=run_action(db,c,day,now)
                if not action or action['action'] not in ('claim','resume'):continue
                sent=time.time()
                admitted=db.execute('''INSERT INTO reminders VALUES(?,?,?) ON CONFLICT(series,day)
                    DO UPDATE SET sent=excluded.sent WHERE reminders.sent<=excluded.sent-2700''',
                    (c['id'],str(day),sent)).rowcount
                if admitted:groups.add(c['group'])
            return [{'group':g,'targetThreadId':GROUPS[g][1],'prompt':automation_prompt(g)} for g in sorted(groups)]
        if args.command=='plan':
            if args.id not in GROUPS:raise ValueError('등록된 제작 채팅을 지정하세요.')
            return plan(db,configs,args.id,now)
        c=next(c for c in configs if c['id']==args.id)
        if args.command in ('stock-check','stock-ready'):
            import production_center
            return production_center.stock_check(api,configs,db,c,date.fromisoformat(args.day),now,args.command=='stock-ready')
        result=transition(db,c,args,now)
        try:
            import production_center
            if args.command=='claim':
                bundle=production_center.prepared(HOME,slot(c,date.fromisoformat(args.day)))
                if bundle:result['prepared']=bundle
            if args.command=='reconcile':
                job=production_center.opportunity(api,configs,db,c,args.day,now)
                if job:result['prepare_only']=job
        except Exception as exc:
            print('예비 영상 조회 생략:',type(exc).__name__,file=sys.stderr)
        return result


if __name__=='__main__':
    try:print(json.dumps(main(),ensure_ascii=False,indent=2))
    except Exception as error:
        raise SystemExit(str(error))
