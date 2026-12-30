"""One-way, episode-scoped disposal on sync-ack. Never claim or publish a job."""
from contextlib import closing
from datetime import date, datetime
from pathlib import Path
import hashlib
import json
import os
import re
import sqlite3
import stat
import time

import drive_guard as guard

KEY = 'air_center_v1:uploads'
QUIET = 15 * 60
QA = Path('G:/WorkData/TestOutputs')
PREP = Path('G:/WorkData/Temp/CodexPrep')
TRAVEL = 'UCbdwwit92CBfyTwR40Wv65A'
DEFENSE = 'UCh_6L8wJz44h6qVQPfkughw'
DRAMAS = ('ko-drama','ja-drama')
MEDIA = set(('.mp4 .m4v .mov .avi .mkv .webm .mxf .mpeg .mpg .m2ts .h264 .wav .aac .m4a '
             '.mp3 .ogg .flac .pcm .f32 .f32le .opus .aif .aiff .pkf .png .jpg .jpeg .bmp '
             '.webp .heic .tif .tiff .gif .psd .psb .aep .aepx .prproj .sesx .blend .srt .vtt .ass').split())
PROTECTED = set(('references reference shared templates brand models assets-library music-library fonts '
                 'config settings tools node_modules runtime scripts vendor fixtures tests logs receipts '
                 'history evidence stock reserve backup .git .venv venv').split())


class Hold(Exception):
    """No positive evidence for this episode yet."""


def require(condition):
    if not condition:
        raise Hold()


def load(path):
    require(guard.safe(path) and path.is_file() and path.stat().st_size < 2_000_000)
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    require(isinstance(data,dict))
    return data


def instant(value):
    dt = datetime.fromisoformat(value)
    require(dt.tzinfo is not None)
    return dt.timestamp()


def receipt(api, row):
    """Only exact controller-owned layouts; the ledger cannot supply a deletion root."""
    series, day = row['series'], row['day']
    require(row['phase']=='registered' and str(date.fromisoformat(day))==day)
    p = Path(row['receipt'])
    if series in DRAMAS:
        parent = api.DRAMA/day
        expected = (parent/'ja' if series=='ja-drama' else parent)/'youtube-upload.json'
    elif series=='history':
        require(p.parent.name.startswith(row['release_day']+'-'))
        expected = api.MEDIA/'histori'/p.parent.name/'게시 정보.json'
    elif series=='amazon':
        require(re.fullmatch(r'[0-9]{3}-[\w-]+',p.parent.name))
        expected = api.MEDIA/'AmazonUSShorts'/p.parent.name/'youtube-upload.json'
    else:
        require(series=='x-story' and re.fullmatch(r'[0-9]{3}',p.parent.name))
        expected = api.MEDIA/'LoveYou3am/Series'/p.parent.name/'youtube.json'
    require(p==expected and '..' not in p.parts and guard.safe(p))
    require(not (api.HOME/'incidents'/f'{series}-{day}.json').exists())
    return p


def evidence(row, d):
    vid, channel = row['video'],row['channel']
    require(re.fullmatch(r'[A-Za-z0-9_-]{11}',vid) and re.fullmatch(r'UC[A-Za-z0-9_-]{22}',channel))
    ids = [d[k] for k in ('video_id','videoId','id') if k in d]
    channels = [d[k] for k in ('channelId','channel_id','cid') if k in d]
    require(ids and channels and all(i==vid for i in ids) and all(c==channel for c in channels))
    require(d.get('series_day',row['day'])==row['day'] and
            d.get('series_release_day',row['release_day'])==row['release_day'])
    require(d.get('pending',False) is False and not d.get('error') and
            d.get('processing','succeeded') in ('succeeded','processed') and
            d.get('upload','processed')=='processed' and
            d.get('status','') in ('','published','public','scheduled','processed','registered'))
    if row['publish_at']:
        expected = instant(row['publish_at'])
        times = [d[k] for k in ('publishAt','scheduled_at','target_local','scheduled') if d.get(k)]
        require(times and all(instant(v)==expected for v in times))
    proof = d.get('upload_verified')
    if proof is not None:
        require(proof['video']==vid and proof['channel']==channel and proof['processed'] is True
                and proof['complete'] is True and proof['visibility']==('scheduled' if row['publish_at'] else 'public'))
        return instant(proof['checked_at'])
    # Native receipts from the existing series. Mere video IDs, drafts and HTTP success are insufficient.
    if row['series']=='x-story':
        require(d.get('processing')=='succeeded' and d.get('pending') is False and
                (d.get('privacy')=='public' or row['publish_at'] and d.get('scheduled')))
        return instant(d['checkedAt'])
    if row['series'] in DRAMAS:
        require(all(d.get(k) is True for k in ('hdProcessed','publicVerified','playbackVerified','channelVerified'))
                and d.get('privacyStatus')=='public')
        return instant(d['updatedAt'])
    if row['series']=='amazon':
        require(d.get('status')=='scheduled' and d.get('youtube_checks')=='no_issues_found'
                and vid in d.get('verification','') and 'scheduled' in d['verification']
                and instant(d['upload_observed_at'])<=instant(d['verified_at']))
        return instant(d['verified_at'])
    require(row['series']=='history' and d.get('status')=='public')
    verified=d['public_verification']
    require(verified['visibility']=='public' and verified['signed_out_playback']=='verified')
    return instant(verified['checked_at'])


def identity(p):
    s=p.lstat()
    require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and s.st_ino and not p.is_symlink()
            and not getattr(s,'st_file_attributes',0)&1025)
    return (s.st_ino,s.st_size,s.st_mtime_ns)


def match_video(root, d, deadline):
    digest=d.get('sha256') or d.get('fileSha256')
    require(isinstance(digest,str) and re.fullmatch('[0-9a-fA-F]{64}',digest))
    # File fields are hints only. Never follow a receipt outside its own folder.
    hint=d.get('file')
    candidates=[root/Path(hint).name] if hint else list(root.glob('*.mp4'))
    require(len(candidates)<=12)
    for p in candidates:
        require(p.parent==root and p.suffix.lower()=='.mp4' and guard.safe(p))
        before=identity(p)
        require(before[1]>0)
        h=hashlib.sha256()
        with p.open('rb') as src:
            while data:=src.read(2**20):
                require(time.monotonic()<deadline)
                h.update(data)
        require(identity(p)==before)
        if h.hexdigest()==digest.lower():
            return p,before
    raise Hold()


def groups(api, rows, since):
    by_key={(r['series'],r['day']):r for r in rows}
    for row in rows:
        if row['phase']!='registered':
            continue
        if row['series'] in DRAMAS:
            pair=[by_key.get((s,row['day'])) for s in DRAMAS]
            if pair[0] and pair[0]['phase']=='registered' and row is not pair[0]:
                continue
            yield pair
        else:
            yield [row]
    # External schedules keep their own immutable per-day registration records.
    history=api.HOME.parents[1]/'Productions/GyeolsimTravel-Daily/history'
    for p in history.glob('20??-??-??.json'):
        if p.stat().st_mtime>=since:
            yield [{'series':'travel','receipt':str(p),'day':p.stem}]
    for p in QA.glob('harunews-*/youtube-reservation.json'):
        if p.stat().st_mtime>=since:
            yield [{'series':'defense','receipt':str(p),'day':p.parent.name}]


def external(api,row,p,d):
    if row['series']=='travel':
        day=str(date.fromisoformat(row['day']))
        require(d['date']==day and d['channel']==TRAVEL and d['status']=='published')
        points=d['destinations']
        yt=points['youtube']
        require(yt['target']==TRAVEL and re.fullmatch('[a-zA-Z0-9_-]{11}',yt['id']) and yt['id']==d['uploadId'])
        stamps=[]
        for name in ('youtube','blog','clip'):
            info=points[name]
            require(info['status']=='published' and info['id'] and info['url'])
            stamps.append(instant(info['verifiedAt']))
        require(datetime.fromtimestamp(min(stamps),api.KST).date()==date.fromisoformat(day))
        return api.MEDIA/('GyeolsimTravel-'+day),min(stamps),yt['id']
    require(re.fullmatch('harunews-[a-zA-Z0-9-]+-[0-9]{8}',p.parent.name))
    require(d['channelId']==DEFENSE and re.fullmatch('[a-zA-Z0-9_-]{11}',d['videoId'])
            and d['processing']=='succeeded' and d['upload']=='processed'
            and (d['privacy']=='public' or d['privacy']=='private' and instant(d['publishAt'])>instant(d['verifiedAt'])))
    if not d.get('sha256'):
        d['sha256']=load(p.parent/'qa.json')['sha256']
    return p.parent,instant(d['verifiedAt']),d['videoId']


def files(root, before, deadline):
    require(guard.safe(root) and root.is_dir())
    stack=[root]
    while stack:
        folder=stack.pop()
        require(guard.safe(folder) and not (folder/'.git').exists() and not (folder/'pyvenv.cfg').exists())
        for p in folder.iterdir():
            require(time.monotonic()<deadline)
            if p.name.startswith('.') or p.name.casefold() in PROTECTED:
                continue
            if p.is_dir():
                require(guard.safe(p))
                stack.append(p)
            elif p.suffix.lower() in MEDIA or re.fullmatch(
                r'(?i)(?:script(?:-[\w-]+)?|spoken|spoken_blocks|story|cuts|[\w.-]+[.-]prompt|prompt)\.(?:txt|md|json)',p.name):
                info=identity(p)
                require(info[2]/1e9<=before)
                yield p,info


def inspect_group(api, group, since, now, deadline):
    paths=[]
    for row in group:
        if row and row['receipt']:
            p=Path(row['receipt'])
            if p.is_file() and p.stat().st_mtime>=since:
                paths.append(p)
    if not paths:
        return
    require(len(paths)==len(group))
    finals={}
    proofs={}
    roots=[]
    vids=[]
    checked=[]
    for row,p in zip(group,paths):
        series=row['series']
        if series not in ('defense','travel'):
            require(p==receipt(api,row))
        proofs[p]=identity(p)
        d=load(p)
        if series in ('defense','travel'):
            root,verified,vid=external(api,row,p,d)
        else:
            root,verified,vid=p.parent,evidence(row,d),row['video']
        require(since<=verified<=now-QUIET and proofs[p][2]/1e9<=now-QUIET)
        require(guard.safe(root) and not (root/'.keep').exists())
        if series in ('travel','defense'):
            require(not d.get('error') and d.get('pending',False) is False)
        video,info=match_video(root,d,deadline)
        require(info[2]/1e9<=verified+1 and vid not in vids)
        finals[video]=info
        vids.append(vid)
        checked.append(verified)
        if series!='ja-drama':
            roots.append(root)
        if series not in ('defense','travel'):
            for base in (QA,PREP):
                extra=base/'AIRStudioEpisodes'/series/row['day']
                if extra.exists():
                    roots.append(extra)
        if series in ('travel','defense'):
            for base in (QA,PREP):
                if base/root.name!=root and (base/root.name).exists():
                    roots.append(base/root.name)
    records={}
    for root in roots:
        require(not (root/'.keep').exists())
        records.update(files(root,min(now-QUIET,max(checked)+1),deadline))
    require(all(records.get(p)==info for p,info in finals.items()))
    return records,finals,proofs,vids


def sweep(api, rows, revision, now, state, deadline):
    since=revision/1000
    waiting=0
    selected=None
    # A registered row alone never authorizes deletion. Check receipts again on each batch.
    for group in groups(api,rows,since):
        if time.monotonic()>=deadline:
            waiting+=1
            break
        try:
            key='|'.join(r['series']+':'+r['day'] for r in group if r)
            if key in state['done']:
                continue
            plan=inspect_group(api,group,since,now,deadline)
            if plan:
                selected=(key,plan)
                break
        except (Hold,KeyError,TypeError,ValueError,OSError):
            waiting+=1
    if not selected:
        return waiting
    key,(records,finals,proofs,vids)=selected
    require(guard.policy(api,KEY)==state['policy'])
    require(time.monotonic()<deadline)
    require(all(guard.safe(p) and identity(p)==s for p,s in finals.items()))
    removed=count=0
    # Never remove a final during an incomplete batch. A changed source invalidates that batch.
    try:
        for p in [p for p in records if p not in finals]+list(finals):
            if p not in finals and (count>=300 or time.monotonic()>=deadline):
                return waiting+1
            require(all(identity(f)==stamp for f,stamp in proofs.items()))
            if p not in finals:
                require(all(identity(f)==stamp for f,stamp in finals.items()))
            require(guard.safe(p) and identity(p)==records[p])
            p.unlink()
            removed+=records[p][1]
            count+=1
        state['done'][key]=vids
    except (Hold,OSError):
        waiting+=1
    finally:
        if count:
            state['history']=[dict(at=int(now*1000),count=count,removed=removed),*state['history'][:4]]
    return waiting


def tick(api,items,now):
    result=dict(state='unverified',revision=0,waiting=0,history=[])
    try:
        with guard.exclusive(api.HOME):
            path=api.HOME/'upload-cleanup.json'
            state=load(path) if path.exists() else dict(done={},history=[])
            result['history']=state['history']
            policy=guard.policy(api,KEY)
            if not policy:
                return result
            result['revision']=policy['revision']
            if not policy['enabled']:
                return {**result,'state':'off'}
            require(0<policy['revision']<=now.timestamp()*1000)
            if guard.busy(items,now):
                return {**result,'state':'deferred'}
            with closing(sqlite3.connect((api.HOME/'runs.sqlite3').as_uri()+'?mode=ro',uri=True,timeout=.25)) as db:
                db.row_factory=sqlite3.Row
                rows=list(db.execute('SELECT * FROM runs ORDER BY day DESC'))
            if any(r['phase'] in ('working','uploading') and r['until']>now.timestamp() for r in rows):
                return {**result,'state':'deferred'}
            state['policy']=policy
            waiting=sweep(api,rows,policy['revision'],now.timestamp(),state,time.monotonic()+8)
            del state['policy']
            tmp=path.with_suffix(f'.{os.getpid()}.new')
            with tmp.open('x',encoding='utf8') as f:
                json.dump(state,f)
            tmp.replace(path)
            return {**result,'state':'idle','waiting':waiting,'history':state['history']}
    except (Hold,OSError,TypeError,KeyError,ValueError,sqlite3.Error):
        return result
