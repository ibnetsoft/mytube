"""Sidecar for the existing owner-bound daily series. Never claim, upload or edit schedules."""
import hashlib
import hmac
import json
import shutil
import sqlite3
import sys
import tomllib
from contextlib import closing
from datetime import date, datetime, timedelta
from pathlib import Path

PREFIX = 'air_center_v1:'
STOCK = ('ko-drama', 'ja-drama', 'history', 'x-story')
MIN_FREE = 15
EXTERNAL = {
    'defense': ('04cb4b77-0a79-4f95-8450-e53da3b7f0bc', '04:00', '10:00'),
    'travel': ('dab71230-8177-44a8-bd1f-e128c3389b15', '01:50', None)
}


def incident(home, series, day):
    file = home/'incidents'/f'{series}-{day}.json'
    if not file.exists():
        return ''
    try:
        data = json.loads(file.read_text(encoding='utf-8-sig'))
        if data['day'] == str(day) and data['series'] == series:
            if data['phase'] == 'blocked_channel_access':
                return 'access'
            if data['phase'] == 'transient' and data.get('upload_started') is False:
                return 'transient'
    except (ValueError, KeyError, TypeError, OSError):
        pass
    return 'review'


def recoverable(home, row, slot, now):
    """Extend catchup only to expired, unchanged pre-upload leases on this KST day."""
    return bool(row and row['phase'] == 'working' and row['until'] <= now.timestamp()
                and not row['video'] and not row['receipt'] and slot['day'] == str(now.date())
                and all(row[k] == slot[k] for k in ('series','day','release_day','channel','publish_at'))
                and (not slot['publish_at'] or datetime.fromisoformat(slot['publish_at']) > now)
                and incident(home, row['series'], row['day']) in ('', 'transient'))


def signed_target(api, series, channel, revision):
    # Only an authenticated, explicit setting for this exact schedule can enable prep.
    from dotenv import dotenv_values
    key = PREFIX + 'stock:' + series
    rows = api.remote('GET', params={'select':'value','key':'eq.'+key})
    if not rows:
        return 0
    obj = json.loads(rows[0]['value'])
    target = obj['target']
    if type(target) is not int or target not in (2,3):
        return 0
    secret = dotenv_values(api.REPO/'.env')['SUPABASE_SERVICE_ROLE_KEY'].encode()
    message = f'{key}|{channel}|{revision}|{target}'.encode()
    return target if hmac.compare_digest(hmac.digest(secret,message,'sha256').hex(),obj['signature']) else 0


def folder(home, series, day):
    return home/'reserve'/series/str(day)


def prepared(home, s):
    """Local only. A reviewed, dated bundle is an input to QA, never an upload receipt."""
    if s['series'] not in STOCK:
        return None
    root = folder(home,s['series'],s['day'])
    try:
        info = json.loads((root/'ready.json').read_text(encoding='utf-8-sig'))
        video = root/'final.mp4'
        if (all(info[k] == s[k] for k in ('series','day','channel','revision','release_day'))
                and info['qa'] is True and video.stat().st_size == info['bytes'] > 0
                and len(info['sha256']) == 64 and (root/'notes.md').stat().st_size > 0):
            return str(root)
    except (ValueError, KeyError, TypeError, OSError):
        pass
    return None


def stock_plan(api, db, c, now, target, free):
    if c['id'] not in STOCK:
        return [], None
    ready, missing = [], []
    for offset in range(1,4):
        s = api.slot(c,now.date()+timedelta(days=offset))
        if api.existing(db,s):
            continue
        if prepared(api.HOME,s):
            ready.append(s['day'])
        elif offset <= target:
            missing.append(s)
    if not c['enabled'] or not missing or free < MIN_FREE or not target:
        return ready, None
    if db.execute("SELECT 1 FROM runs WHERE phase IN ('working','uploading') AND until>? LIMIT 1",
                  (now.timestamp(),)).fetchone():
        return ready, None
    first = missing[0]
    return ready, {**first, 'folder':str(folder(api.HOME,c['id'],first['day']))}


def opportunity(api, configs, db, c, day, now):
    # Only after a normal registration. A separate insert-only ticket prevents duplicate prep.
    if c['id'] not in STOCK or str(now.date()) != day or not c['enabled']:
        return None
    free = shutil.disk_usage(api.HOME).free // 2**30
    if free < max(20, MIN_FREE):
        return None
    times = [x['production'] for x in configs if x['enabled']] + [x[1] for x in EXTERNAL.values()]
    for clock in times:
        start = datetime.fromisoformat(f'{now.date()}T{clock}').replace(tzinfo=now.tzinfo)
        if (start-now).total_seconds() % 86400 < 7200:
            return None
    row = db.execute("SELECT channel,phase FROM runs WHERE series=? AND day=?",(c['id'],day)).fetchone()
    if not row or row['phase'] != 'registered' or row['channel'] != c['channel']:
        return None
    target = signed_target(api,c['id'],c['channel'],c['revision'])
    _, job = stock_plan(api,db,c,now,target,free)
    if job and not any(rd == job['release_day'] for rd,_,_ in api.receipts(c)):
        root = Path(job['folder'])
        root.mkdir(parents=True,exist_ok=True)
        try:
            with (root/'ticket.json').open('x',encoding='utf-8') as f:
                json.dump(job,f)
        except FileExistsError:
            return None
        return job
    return None


def state(api, c, s, row, now):
    if row and row['day'] != s['day']:
        return 'review'
    if row and row['phase'] == 'registered':
        return 'registered'
    if row and row['phase'] == 'uploading':
        return 'verify'
    if not c['enabled']:
        return 'off'
    reason = incident(api.HOME,c['id'],s['day'])
    if reason in ('access','review'):
        return reason
    if row:
        if row['until'] > now.timestamp():
            return 'working'
        if recoverable(api.HOME,row,s,now) and (c['revision']=='initial' or
                datetime.fromisoformat(c['revision']) <= datetime.fromisoformat(s['start'])):
            return 'retry'
        return 'review'
    late = (now-datetime.fromisoformat(s['start'])).total_seconds()
    return 'waiting' if late < 0 else 'due' if late <= 7200 else 'review'


def external_rows(api, now, *, display=False):
    for series,(uid,start,publish) in EXTERNAL.items():
        status = 'external'
        times = []
        try:
            doc = tomllib.loads((Path.home()/'.codex/automations'/uid/'automation.toml').read_text(encoding='utf-8-sig'))
            if doc['status'] != 'ACTIVE':
                status = 'off'
            parts = dict(pair.split('=',1) for pair in doc['rrule'].removeprefix('RRULE:').split(';'))
            if parts['FREQ'] != 'DAILY':
                raise ValueError()
            # The maintenance guards must keep treating multi-slot schedules as busy.
            # Expand them only in the read-only view sent to the web dashboard.
            hours = parts['BYHOUR'].split(',') if display else [parts['BYHOUR']]
            minute = int(parts['BYMINUTE'])
            slots = sorted(set(int(h) for h in hours))
            if not (0 <= slots[0] <= slots[-1] <= 23 and 0 <= minute < 60):
                raise ValueError()
            times = [f'{h:02}:{minute:02}' for h in slots]
            start = times[0]
        except (KeyError,ValueError,OSError,TypeError,AttributeError):
            status = 'unknown'
        day = now.date()
        if series == 'travel':
            day = max(day,date(2026,12,30))
            if status == 'external' and (api.HOME.parents[1]/'Productions/GyeolsimTravel-Daily/history'/f'{day}.json').is_file():
                status = 'record'
        yield dict(id=series,day=str(day),start=start,status=status,
                   publish=f'{day}T{publish}:00+09:00' if publish else None, external=True,
                   **({'starts': times} if display and len(times) > 1 else {}))


def snapshot(api, configs, now):
    items = []
    free = (shutil.disk_usage(api.HOME).free * 100 // 2**30) / 100
    with closing(sqlite3.connect((api.HOME/'runs.sqlite3').as_uri()+'?mode=ro',uri=True,timeout=1)) as db:
        db.row_factory = sqlite3.Row
        for c in configs:
            s = api.slot(c,now.date())
            row = api.existing(db,s)
            status = state(api,c,s,row,now)
            publish = s['publish_at']
            if row and status in ('registered','verify'):
                publish = row['publish_at']
                if not publish and row['receipt']:
                    try:
                        receipt = json.loads(Path(row['receipt']).read_text(encoding='utf-8-sig'))
                        stamp = receipt.get('target_local') or receipt.get('publishAt') or receipt.get('scheduled_at')
                        if stamp and datetime.fromisoformat(stamp).tzinfo:
                            publish = stamp
                    except (ValueError,TypeError,OSError,AttributeError):
                        pass
            ready,_ = stock_plan(api,db,c,now,0,free)
            previous = db.execute("""SELECT day,phase FROM runs WHERE series=? AND day<? AND phase!='registered'
                                      ORDER BY day DESC LIMIT 1""",(c['id'],s['day'])).fetchone()
            items.append(dict(id=c['id'],day=row['day'] if row else s['day'],start=c['production'],
                              status=status,publish=publish,ready=ready,
                              previous=previous['day'] if previous else None,
                              until=int(row['until']*1000) if row and row['phase']=='working' else None))
    items.extend(external_rows(api,now))
    return {'at':int(now.timestamp()*1000),'free':free,'minimum':MIN_FREE,'items':items}


def push(api, configs, now):
    payload = snapshot(api,configs,now)
    try:
        import drive_guard
        payload['drive'] = drive_guard.tick(api,payload['items'],now)
        for drive in payload['drive']['volumes']:
            if drive['letter']=='G':
                payload['free'] = drive['free'] * 100 // 2**30 / 100
    except Exception as exc:
        print('디스크 확인 보류:',type(exc).__name__,file=sys.stderr)
    try:
        import upload_cleanup
        payload['uploads'] = upload_cleanup.tick(api,payload['items'],now)
    except Exception as exc:
        print('업로드 파일 정리 보류:',type(exc).__name__,file=sys.stderr)
    # Keep this after drive_guard and upload_cleanup. No scheduling decisions use it.
    displayed = {row['id']: row for row in external_rows(api, now, display=True)}
    payload['items'] = [displayed.get(row['id'], row) for row in payload['items']]
    api.remote('POST',params={'on_conflict':'key'},json={
        'key':PREFIX+'snapshot','value':json.dumps(payload,separators=(',',':')),
        'updated_at':now.isoformat()})
    return payload


def stock_check(api, configs, db, c, day, now, finish):
    root = folder(api.HOME,c['id'],day)
    job = json.loads((root/'ticket.json').read_text(encoding='utf-8'))
    s = api.slot(c,day)
    delta = (day-now.date()).days
    start = datetime.fromisoformat(s['start'])
    times = [x['production'] for x in configs if x['enabled']] + [x[1] for x in EXTERNAL.values()]
    if (not c['enabled'] or c['id'] not in STOCK or job != {**s,'folder':str(root)}
            or delta < 0 or (start-now).total_seconds() < 7200 or api.existing(db,s)
            or shutil.disk_usage(api.HOME).free < MIN_FREE*2**30
            or any((datetime.fromisoformat(f'{now.date()}T{clock}').replace(tzinfo=now.tzinfo)-now
                    ).total_seconds() % 86400 < 7200 for clock in times)
            or db.execute("SELECT 1 FROM runs WHERE phase IN ('working','uploading') AND until>? LIMIT 1",
                          (now.timestamp(),)).fetchone()
            or max(1,delta) > signed_target(api,c['id'],c['channel'],c['revision'])):
        raise ValueError('예비 제작 조건이 맞지 않습니다. 정규 작업을 우선합니다.')
    if any(rd == s['release_day'] for rd,_,_ in api.receipts(c)):
        raise ValueError('이미 등록된 회차입니다.')
    if not finish:
        from channel_feedback import brief
        return {'prepare_only':job,'direction':brief(c['id'],s['channel'],str(day),api.remote)}
    video = root/'final.mp4'
    if not video.stat().st_size or not (root/'notes.md').stat().st_size:
        raise ValueError('검수본 또는 검수 기록이 없습니다.')
    with video.open('rb') as f:
        digest = hashlib.file_digest(f,'sha256').hexdigest()
    with (root/'ready.json').open('x',encoding='utf-8') as f:
        json.dump({**s,'qa':True,'bytes':video.stat().st_size,'sha256':digest},f)
    result = {'ready':str(day)}
    # One ticket at a time. Re-evaluate the next date against the target and live load.
    next_job = opportunity(api,configs,db,c,str(now.date()),datetime.now(api.KST))
    if next_job:
        result['prepare_only'] = next_job
    return result
