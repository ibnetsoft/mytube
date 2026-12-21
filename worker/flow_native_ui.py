"""Normal signed-in Chrome public UI. No extension, CDP, cookie export or stealth.

This deterministic operator is restricted to all-scene 16:9 first-frame jobs.
It writes submission intent before clicking and resumes the same project only.
"""
from __future__ import annotations
import argparse,hashlib,json,os,re,subprocess,time
from pathlib import Path
from urllib.parse import urlparse


def write(path,value):
    temp=path.with_suffix('.tmp');temp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');temp.replace(path)


def project_url(url):
    p=urlparse(url)
    return p.scheme=='https' and p.hostname=='flow.google.com' and bool(re.fullmatch(r'/project/[a-f0-9-]{36}(?:/edit/[a-f0-9-]{36})?/?',p.path))


def wait(function,seconds=30):
    deadline=time.monotonic()+seconds;last=None
    while time.monotonic()<deadline:
        try:
            value=function()
            if value:return value
        except (RuntimeError,LookupError) as e:last=e
        time.sleep(.5)
    raise RuntimeError('Flow public UI did not reach the expected state: '+str(last or function.__name__))


def activate(element):
    """Use public accessibility actions before needing a hardware cursor.

    Fall back only when a pattern is absent, never after an ambiguous action
    failure (especially the paid generation button).
    """
    from pywinauto.uia_defines import NoPatternInterfaceError
    for pattern,method in (('iface_invoke','Invoke'),('iface_selection_item','Select'),
                           ('iface_expand_collapse','Expand'),('iface_legacy_iaccessible','DoDefaultAction')):
        try:interface=getattr(element,pattern)
        except (NoPatternInterfaceError,AttributeError):continue
        if pattern=='iface_legacy_iaccessible' and not interface.CurrentDefaultAction:continue
        getattr(interface,method)();return
    # A completed thumbnail is decorative; its immediately enclosing named
    # media card owns the public Invoke action. Never walk to a broad container.
    if getattr(getattr(element,'element_info',None),'control_type',None)=='Image':
        card=element.parent()
        if card.element_info.control_type=='Group' and card.element_info.name:
            images=card.descendants(control_type='Image')
            if len(images)==1 and images[0].element_info.name==element.element_info.name:
                try:interface=card.iface_invoke
                except (NoPatternInterfaceError,AttributeError):pass
                else:interface.Invoke();return
    raise RuntimeError('Assigned Flow control has no public accessibility action')


class ChromeFlow:
    def __init__(self,url):
        from pywinauto import Desktop
        self.desktop=Desktop(backend='uia');self.window=None;self.created_window=False
        def find():
            for w in self.desktop.windows(class_name='Chrome_WidgetWin_1'):
                if 'Google Flow' not in w.window_text():continue
                bars=[e for e in w.descendants(control_type='Edit') if e.element_info.name in ('주소창 및 검색창','Address and search bar')]
                if len(bars)==1 and self.normalize(bars[0].get_value())==url:
                    if w.is_minimized():w.restore()
                    self.window=w;return w
        if not find():
            locations=[Path(os.environ.get(k,''))/'Google/Chrome/Application/chrome.exe' for k in ('PROGRAMFILES','PROGRAMFILES(X86)','LOCALAPPDATA')]
            exe=next((p for p in locations if p.is_file()),None)
            if not exe:raise RuntimeError('Installed Google Chrome executable was not found')
            # Normal profile/normal window. Never change flags, account or browser security.
            subprocess.Popen([str(exe),'--new-window',url],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            self.created_window=True
            wait(find,45)
        self.window.set_focus()
        wait(lambda:self.document(),45)
        wait(lambda:self.matches('계정 세부정보','Button') or self.matches('새 프로젝트','Button') or self.matches('미디어 다운로드','Button') or self.matches('프로젝트','TabItem'),45)
        # The redesigned homepage defaults to Quick Flows. Enter the public
        # projects tab before looking for its unchanged New Project control.
        if url.rstrip('/')=='https://flow.google.com' and not self.matches('새 프로젝트','Button'):
            if self.matches('Skip','Button'):self.click('Skip')
            self.click('프로젝트','TabItem')
            wait(lambda:self.matches('새 프로젝트','Button'),45)

    @staticmethod
    def normalize(value):return 'https://'+value.removeprefix('https://').rstrip('/')

    def url(self):
        bars=[e for e in self.window.descendants(control_type='Edit') if e.element_info.name in ('주소창 및 검색창','Address and search bar')]
        if len(bars)!=1:raise RuntimeError('Cannot uniquely read the public Chrome address bar')
        value=self.normalize(bars[0].get_value())
        if value!='https://flow.google.com' and not project_url(value):raise RuntimeError('Chrome left the assigned public Flow page')
        return value

    def document(self):
        docs=[e for e in self.window.descendants(control_type='Document') if 'Google Flow' in e.element_info.name]
        if len(docs)!=1:raise RuntimeError('Flow accessibility document is not uniquely visible')
        return docs[0]

    def matches(self,name,kind=None):
        return [e for e in self.elements() if e.element_info.name==name
                and (kind is None or e.element_info.control_type==kind) and e.is_visible()]

    def elements(self):
        try:return self.document().descendants()
        except KeyError as error:
            # Flow replaces its accessibility tree just after submission. UIA
            # can briefly expose an element with no control type; pywinauto
            # raises KeyError(None) before yielding any controls. Treat this as
            # a missing observation, never as a failed/new submission.
            if error.args==(None,):return []
            raise

    def one(self,name,kind=None):
        found=self.matches(name,kind)
        if len(found)!=1:raise LookupError(f'Flow control is not unique: {name} ({len(found)})')
        return found[0]

    def click(self,name,kind='Button'):
        activate(wait(lambda:self.one(name,kind)))

    def text(self):
        return '\n'.join(e.element_info.name for e in self.elements() if e.element_info.name)

    def paste(self,element,text):
        # A public editable ValuePattern does not need a hardware cursor,
        # keyboard routing or the user's clipboard. Verify the assigned field.
        value=element.iface_value
        if value.CurrentIsReadOnly:raise RuntimeError('Assigned Flow text field is read-only')
        value.SetValue(text)
        wait(lambda:element.get_value().rstrip('\r\n')==text.rstrip('\r\n'),5)

    def inspect(self):
        return {'url':self.url(),'window_handle':self.window.handle,'controls':[
            {'name':e.element_info.name,'type':e.element_info.control_type}
            for e in self.elements() if e.element_info.name][:180]}

    def configure(self,job):
        if not self.matches('동영상','RadioButton'):self.click('설정 트리거')
        for name in ('동영상','프레임',job.get('aspect','16:9'),'720p','x1'):self.click(name,'RadioButton')
        self.click('모델 제품군 선택')
        self.click(job['model'],'MenuItem')
        slider=wait(lambda:self.one('길이','Slider'))
        slider.iface_range_value.SetValue(job['seconds']-3)
        if f"{job['seconds']}초" not in self.text():raise RuntimeError('Flow duration does not match the frozen request')
        self.click('설정 트리거')

    def attach(self,path):
        picker=self.upload_dialog()
        if not picker:
            if not self.matches('미디어 업로드','Button'):
                self.click('시작' if self.matches('시작','Button') else '이미지 소재')
            existing=self.matches(path.name,'ListItem')
            if len(existing)==1:
                activate(existing[0])
                if self.matches('프롬프트에 추가','Button'):self.click('프롬프트에 추가')
                wait(lambda:self.one('이미지 소재','Button'));return
            self.click('미디어 업로드');picker=wait(self.upload_dialog)
        edits=[e for e in picker.descendants(control_type='Edit') if e.element_info.automation_id=='1148']
        if len(edits)!=1:raise RuntimeError('Native upload filename field was not found')
        edits[0].set_edit_text(str(path.resolve()))
        if edits[0].get_value()!=str(path.resolve()):raise RuntimeError('Upload filename differs from the assigned source')
        buttons=[e for e in picker.descendants() if e.element_info.control_type in ('Button','SplitButton') and e.element_info.automation_id=='1']
        if len(buttons)!=1:raise RuntimeError('Native upload Open button was not found')
        activate(buttons[0])
        option=wait(lambda:self.one(path.name,'ListItem'),90)
        activate(option)
        if self.matches('프롬프트에 추가','Button'):self.click('프롬프트에 추가')
        wait(lambda:self.one('이미지 소재','Button'))

    def upload_dialog(self):
        windows=[w for w in self.window.descendants(control_type='Window')
                 if w.class_name()=='#32770' and w.window_text() in ('열기','Open')]
        if len(windows)>1:raise RuntimeError('Assigned Chrome has multiple upload dialogs; refusing to guess')
        return windows[0] if windows else None

    def close_owned(self,media_url):
        # A user may have added another tab while generation was running.
        # Never close that window or a window showing a different page.
        if self.url()!=media_url or len(self.window.descendants(control_type='TabItem'))!=1:return False
        edits=self.matches('이 동영상을 어떻게 수정할지 설명하세요…','Edit')
        if len(edits)!=1:return False
        try:
            if edits[0].get_value().strip():return False
        except Exception:return False  # Unknown unsaved state must be preserved.
        handle=self.window.handle;self.window.close()
        return not any(w.handle==handle for w in self.desktop.windows(class_name='Chrome_WidgetWin_1'))


def generate(job_file,directory,timeout=600):
    from worker.flow_download_ui import desktop_available
    if not desktop_available():raise RuntimeError('Interactive Windows desktop is unavailable; preserve this job for recovery')
    job=json.loads(job_file.read_text(encoding='utf-8'))
    if (job.get('contract')!='flow_chrome_python/v1' or not (job.get('aspect')=='16:9' or job.get('aspect')=='9:16' and job.get('shopping_portrait') is True) or job.get('seconds') not in (5,8)
            or job.get('candidates')!=1 or not re.fullmatch(r'[a-f0-9-]{36}',str(job.get('job_id','')))
            or not re.fullmatch(r'[a-f0-9]{64}',str(job.get('input_hash','')))):
        raise ValueError('An explicit supported all-scene Flow request is required')
    source=Path(job['source_file']);digest=hashlib.sha256(source.read_bytes()).hexdigest()
    if digest!=job['source_sha256']:raise ValueError('Frozen source bytes changed')
    fingerprint=hashlib.sha256(json.dumps(job,sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    state_file=directory/'flow-native-state.json';receipt=directory/'flow-generation-receipt.json'
    state=json.loads(state_file.read_text(encoding='utf-8')) if state_file.exists() else {'input_sha256':fingerprint}
    if state['input_sha256']!=fingerprint:raise ValueError('Frozen Flow native input changed')
    if state.get('status') in ('provider_activity_rejected','provider_failed'):raise RuntimeError(state['reason'])
    url=state.get('media_url') or state.get('project_url') or 'https://flow.google.com'
    ui=ChromeFlow(url)
    if getattr(ui,'created_window',False):
        state.update(window_owned=True,window_handle=ui.window.handle);write(state_file,state)
    elif state.get('window_owned') and state.get('window_handle')!=ui.window.handle:
        state['window_owned']=False;write(state_file,state)
    if not state.get('project_url'):
        if state.get('submission_intent_at'):raise RuntimeError('Uncertain paid submission is preserved; no duplicate submission')
        ui.click('새 프로젝트')
        url=wait(lambda:ui.url() if project_url(ui.url()) else None)
        state.update(project_url=url,status='project_created');write(state_file,state)
        ui.paste(wait(lambda:ui.one('수정 가능한 텍스트','Edit')),job['project_name'])
    if ui.url().split('/edit/')[0]!=state['project_url']:raise RuntimeError('Flow project differs from the assigned job')
    # Never pay again on restart. Unsubmitted preparation is safe to repeat.
    completed=ui.matches('생성된 동영상 썸네일','Image')
    if not state.get('submission_intent_at') and not completed:
        if ui.upload_dialog() or ui.matches('미디어 업로드','Button'):state['preparation_phase']='attaching'
        if state.get('preparation_phase') not in ('attaching','prompting'):
            ui.configure(job);state['preparation_phase']='attaching';write(state_file,state)
        if state['preparation_phase']=='attaching':
            ui.attach(source);state['preparation_phase']='prompting';write(state_file,state)
        ui.paste(wait(lambda:ui.one('무엇을 만들고 싶으신가요?','Edit')),job['prompt'])
        if not ui.one('생성 시작','Button').is_enabled():raise RuntimeError('Flow generation button is not enabled')
        write(directory/'flow-configured-ui.json',{'input_hash':job['input_hash'],'source_sha256':digest,'observed_ui':ui.inspect()})
        # Desktop compositing can include another application's foreground
        # pixels. Keep the assigned document's accessibility proof only.
        state.update(status='submission_intent',submission_intent_at=time.time());write(state_file,state)
        ui.click('생성 시작');state.update(status='submitted',submitted_at=time.time());write(state_file,state)
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        completed=ui.matches('생성된 동영상 썸네일','Image')
        if completed:
            if len(completed)!=1:raise RuntimeError('Assigned project has more than one video; no result guessed')
            activate(completed[0])
            media=wait(lambda:ui.url() if '/edit/' in ui.url() else None)
            if media.split('/edit/')[0]!=state['project_url']:raise RuntimeError('Completed edit belongs to another Flow project')
            state.update(status='generated',media_url=media);write(state_file,state)
            result={'state':'generated','contract':job['contract'],'project_url':state['project_url'],'media_url':media,
                    'source_sha256':digest,'input_hash':job['input_hash'],'job_id':job['job_id'],'generation_controller':'normal_chrome_public_windows_ui'}
            write(receipt,result)
            if state.get('window_owned'):
                try:result['owned_window_closed']=ui.close_owned(media)
                except Exception as error:result['window_cleanup_note']=str(error)[:300]
                write(receipt,result)
            return result
        text=ui.text()
        if ui.matches('다시 시도','Button') and ('비정상적인 활동이 감지되었습니다' in text or ('동영상을 생성할 수 없습니다.' in text and '환불' in text)):
            activity='비정상적인 활동이 감지되었습니다' in text
            reason='Flow가 비정상 활동 사유로 생성을 거절했습니다. 접수 기록을 보존했으며 자동으로 다시 결제하지 않습니다.' if activity else 'Flow가 생성 실패와 환불을 표시했습니다. 접수 기록을 보존했습니다.'
            state.update(status='provider_activity_rejected' if activity else 'provider_failed',reason=reason)
            (directory/'flow-provider-failure.txt').write_text(text,encoding='utf-8');write(state_file,state);raise RuntimeError(reason)
        time.sleep(2)
    raise RuntimeError('Existing Flow generation has not completed within the bounded wait; resume the same project without submitting again')


def main():
    p=argparse.ArgumentParser();p.add_argument('--job',type=Path);p.add_argument('--output',type=Path,required=True);p.add_argument('--inspect-url');p.add_argument('--timeout',type=int,default=600);a=p.parse_args()
    a.output.mkdir(parents=True,exist_ok=True)
    if a.inspect_url:
        if a.inspect_url!='https://flow.google.com' and not project_url(a.inspect_url):raise ValueError('Only an observed public Flow page is allowed')
        result=ChromeFlow(a.inspect_url).inspect();write(a.output/'native-inspection.json',result)
    else:
        try:result=generate(a.job,a.output,a.timeout)
        except Exception as error:
            write(a.output/'flow-native-error.json',{'reason':str(error)[:900],'at':time.time()})
            raise
    print(json.dumps(result,ensure_ascii=False),flush=True)


if __name__=='__main__':main()
