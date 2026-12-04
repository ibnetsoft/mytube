"""Download an existing Flow result via Windows UI Automation, then verify new bytes.

Uses the already logged-in Chrome window. No cookies, browser profile databases,
private endpoints, DevTools, or Chrome-internal download pages are read.
The operator supplies the observed Flow window handle and output file.
"""
from __future__ import annotations
import argparse, hashlib, json, os, shutil, subprocess, time
from datetime import datetime, timezone
from pathlib import Path

def desktop_available():
    """Do not claim UI work on a locked, non-interactive Windows desktop."""
    if os.name!='nt':return False
    import ctypes
    from ctypes import wintypes
    user=ctypes.windll.user32
    user.OpenInputDesktop.restype=wintypes.HANDLE
    handle=user.OpenInputDesktop(0,False,1)
    if not handle:return False
    try:
        text=ctypes.create_unicode_buffer(256);needed=wintypes.DWORD()
        user.GetUserObjectInformationW.argtypes=[wintypes.HANDLE,ctypes.c_int,wintypes.LPVOID,wintypes.DWORD,ctypes.POINTER(wintypes.DWORD)]
        return bool(user.GetUserObjectInformationW(handle,2,text,ctypes.sizeof(text),ctypes.byref(needed))) and text.value.lower()=='default'
    finally:
        user.CloseDesktop.argtypes=[wintypes.HANDLE];user.CloseDesktop(handle)


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp=path.with_suffix('.tmp');tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');tmp.replace(path)

def emit(**value):print(json.dumps(value,ensure_ascii=False),flush=True)

def stamp(p):
    s=p.stat();return [s.st_size,s.st_mtime_ns]

def files(roots):
    out={}
    for root in roots:
        if root.is_dir():
            for p in root.iterdir():
                if p.is_file() and p.suffix.lower() in ['.mp4','.crdownload','.tmp']:
                    try:out[str(p.resolve())]=stamp(p)
                    except OSError:pass
    return out

def save_dialogs(desk,w):
    # The native Chromium Save As window is often an owned CHILD of the
    # browser and does not appear in Desktop.windows().
    result={}
    for d in w.descendants(control_type='Window'):
        try:
            if d.window_text() in ['다른 이름으로 저장','Save As'] and d.class_name()=='#32770':result[d.handle]=d
        except Exception:pass
    for d in desk.windows():
        try:
            if d.window_text() in ['다른 이름으로 저장','Save As'] and d.process_id()==w.process_id():result[d.handle]=d
        except Exception:pass
    return list(result.values())

def connect(args,allow_save_dialog=False):
    from pywinauto import Desktop
    desk=Desktop(backend='uia');w=desk.window(handle=args.window_handle)
    if 'Google Flow' not in w.window_text():raise RuntimeError('Selected handle is not the observed Google Flow window')
    if allow_save_dialog and save_dialogs(desk,w):return desk,w,None
    if w.is_minimized():w.restore()
    w.set_focus()
    bars=[e for e in w.descendants(control_type='Edit') if e.element_info.name in ['주소창 및 검색창','Address and search bar']]
    if len(bars)!=1:raise RuntimeError('Cannot uniquely verify the visible Flow address bar')
    address=bars[0].get_value()
    if address.removeprefix('https://').rstrip('/')!='flow.google.com/project/'+args.project:
        raise RuntimeError('Visible browser address differs from the assigned Flow project')
    docs=[e for e in w.descendants(control_type='Document') if 'Google Flow' in e.element_info.name]
    if len(docs)!=1:raise RuntimeError('Flow document is not uniquely visible')
    return desk,w,docs[0]

def snapshot(desk,w,doc):
    relevant=[]
    for e in doc.descendants() if doc is not None else []:
        n=e.element_info.name;t=e.element_info.control_type
        if n and (t in ['MenuItem','Menu'] or (t=='Button' and any(x in n for x in ['다운로드','Download','720','1080','원본']))):
            r=e.rectangle();relevant.append(dict(name=n,type=t,rect=[r.left,r.top,r.right,r.bottom]))
    dialogs=[]
    for d in save_dialogs(desk,w):
            controls=[]
            for e in d.descendants():
                if e.element_info.control_type in ['Edit','Button','ComboBox']:
                    controls.append(dict(name=e.element_info.name,type=e.element_info.control_type,auto_id=e.element_info.automation_id))
            dialogs.append(dict(handle=d.handle,title=d.window_text(),controls=controls))
    return dict(window_handle=w.handle,window_title=w.window_text(),flow_controls=relevant,save_dialogs=dialogs)

def open_menu(doc,title):
    cards=[e for e in doc.descendants() if e.element_info.name==title and e.element_info.control_type=='Group']
    if len(cards)!=1:raise RuntimeError('Existing generated video card was not uniquely found')
    # Flow exposes all cards under one accessibility group. Associate by the
    # actual card's vertical extent, not the first Download button in Chrome.
    r=cards[0].rectangle()
    buttons=[e for e in doc.descendants(control_type='Button')
             if e.element_info.name in ['다운로드','Download']
             and r.top<=e.rectangle().mid_point().y<r.bottom
             and e.rectangle().left>=r.right]
    if len(buttons)!=1:raise RuntimeError('Cannot uniquely associate the official Download button with this video')
    buttons[0].click_input()

def validate(source,args,attempt):
    import imageio_ffmpeg
    digest=hashlib.sha256(source.read_bytes()).hexdigest();dest=args.output.resolve()
    if dest!=source.resolve():
        if dest.exists():raise RuntimeError('Refusing to replace an existing output file')
        shutil.copy2(source,dest)
    generator=imageio_ffmpeg.read_frames(str(dest), input_params=["-threads","2"], output_params=["-threads","2"]);meta=next(generator);generator.close()
    p=subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-threads','2','-filter_threads','2','-i',str(dest),'-f','null','-'],capture_output=True,timeout=45)
    if p.returncode:raise RuntimeError('Downloaded video failed full-stream decoding')
    result=dict(status='downloaded_and_verified',download_source=str(source),output=str(dest),saved_directly_to_output=dest==source.resolve(),sha256=digest,bytes=dest.stat().st_size,width=meta['size'][0],height=meta['size'][1],fps=meta['fps'],duration=meta['duration'],all_frames_decoded=True,expected_sha256=args.expected_sha,exact_same_original=digest==args.expected_sha if args.expected_sha else None,existing_files_not_accepted_as_downloads=True,completed_at=datetime.now(timezone.utc).isoformat())
    attempt.update(result);write(args.state,attempt);emit(**result)
    if args.expected_sha and digest!=args.expected_sha:raise RuntimeError('New file downloaded, but bytes differ from the assigned original; inspect before adoption')

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['probe','open-menu','download','watch','save-dialog'])
    parser.add_argument('--window-handle',type=int,required=True)
    parser.add_argument('--project',required=True);parser.add_argument('--asset-title',required=True)
    parser.add_argument('--menu-label');parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--state',type=Path,required=True);parser.add_argument('--watch-dir',action='append',type=Path,default=[])
    parser.add_argument('--timeout',type=float,default=90);parser.add_argument('--expected-sha')
    parser.add_argument('--filename-auto-id',default='1001');parser.add_argument('--save-button-name',default='저장(S)')
    args=parser.parse_args();args.output.parent.mkdir(parents=True,exist_ok=True)
    roots=list(dict.fromkeys([args.output.parent,Path.home()/'Downloads',*args.watch_dir]))
    desk,w,doc=connect(args,allow_save_dialog=args.action in ['probe','watch','save-dialog'])
    if args.action=='probe':emit(**snapshot(desk,w,doc));return
    if args.action in ['open-menu','download']:
        attempt=dict(status='official_download_requested',project=args.project,asset_title=args.asset_title,menu_label=args.menu_label,started_at=datetime.now(timezone.utc).isoformat(),baseline=files(roots),watch_roots=[str(r) for r in roots],window_handle=w.handle)
        write(args.state,attempt)
        if args.menu_label:
            options=[e for e in w.descendants() if e.element_info.control_type in ['MenuItem','Button'] and e.element_info.name==args.menu_label]
            if len(options)!=1:raise RuntimeError('Official original-download menu option is not uniquely visible')
            options[0].click_input()
        else:open_menu(doc,args.asset_title)
        emit(status='official_download_clicked')
        if args.action=='open-menu':emit(**snapshot(desk,w,doc));return
    else:
        if args.state.exists():attempt=json.loads(args.state.read_text(encoding='utf-8'))
        elif args.action=='save-dialog' and save_dialogs(desk,w):
            attempt=dict(status='resume_save_dialog_from_python_official_click',project=args.project,asset_title=args.asset_title,started_at=datetime.now(timezone.utc).isoformat(),baseline=files(roots),baseline_captured_at_save_prompt=True,watch_roots=[str(r) for r in roots],window_handle=w.handle)
            write(args.state,attempt)
        else:raise RuntimeError('Download attempt state is missing')

    def submit_save(dialog):
        if not args.filename_auto_id or not args.save_button_name:raise RuntimeError('Supply observed filename control ID and Save button name')
        edits=[e for e in dialog.descendants(control_type='Edit') if e.element_info.automation_id==args.filename_auto_id]
        buttons=[e for e in dialog.descendants(control_type='Button') if e.element_info.name==args.save_button_name]
        if len(edits)!=1 or len(buttons)!=1:raise RuntimeError('Observed filename/Save controls no longer match')
        if args.output.exists():raise RuntimeError('Output already exists; refusing overwrite')
        target=str(args.output.resolve())
        # Real keyboard events update the native Save As filename model. Some
        # UIA ValuePattern setters change the exposed text but Save keeps the old name.
        escape={'+':'{+}','^':'{^}','%':'{%}','~':'{~}','(':'{(}',')':'{)}','{':'{{}','}':'{}}'}
        edits[0].set_focus();edits[0].type_keys('^a')
        edits[0].type_keys(''.join(escape.get(c,c) for c in target),with_spaces=True,pause=.001)
        accepted=False
        until=time.monotonic()+3
        while time.monotonic()<until:
            if Path(edits[0].get_value()).resolve()==args.output.resolve():accepted=True;break
            time.sleep(.1)
        if not accepted:raise RuntimeError('Save As filename did not accept the assigned output path')
        buttons[0].click_input();emit(status='save_as_submitted',output=target)
        attempt['save_dialog_submitted']=True;write(args.state,attempt)

    if args.action=='save-dialog':
        dialogs=save_dialogs(desk,w)
        if len(dialogs)!=1:raise RuntimeError('Save As dialog is not uniquely visible')
        submit_save(dialogs[0])
    deadline=time.monotonic()+args.timeout;last={}
    while time.monotonic()<deadline:
        current=files(roots)
        for f,stat in current.items():
            # Only the filename assigned through this job's native Save As is
            # evidence. An unrelated concurrent browser download is never adopted.
            if Path(f).resolve()!=args.output.resolve():continue
            if Path(f).suffix.lower()!='.mp4' or attempt['baseline'].get(f)==stat:continue
            if last.get(f)==stat and not Path(f+'.crdownload').exists() and stat[0]>10000:
                validate(Path(f),args,attempt);return
        last=current
        dialogs=save_dialogs(desk,w)
        if dialogs:
            if len(dialogs)!=1:raise RuntimeError('More than one Save As dialog; refusing to guess')
            if args.action in ['download','watch']:submit_save(dialogs[0])
            else:
                attempt['status']='save_dialog_visible';write(args.state,attempt);emit(**snapshot(desk,w,doc));return
        time.sleep(.75)
    attempt['status']='no_completed_download_observed';attempt['partial_files']=[f for f,v in files(roots).items() if Path(f).suffix.lower()=='.crdownload' and attempt['baseline'].get(f)!=v]
    write(args.state,attempt);emit(status=attempt['status'],partial_files=attempt['partial_files']);raise RuntimeError('Official click did not produce a new completed video within the bounded wait')

if __name__=='__main__':
    try:main()
    except Exception as exc:emit(status='error',error=str(exc));raise SystemExit(1)
