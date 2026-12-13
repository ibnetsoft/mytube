"""Read supported Flow prompt/review model defaults via official model/list only."""
import functools,json,queue,subprocess,threading,time


def read_models(executable):
    messages=queue.Queue()
    process=subprocess.Popen([executable,'app-server','--listen','stdio://'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,text=True,encoding='utf-8',creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    def read():
        for line in process.stdout:
            try:messages.put(json.loads(line))
            except ValueError:pass
    threading.Thread(target=read,daemon=True).start()
    def send(method,params,identity=None):
        value={'method':method,'params':params}
        if identity is not None:value['id']=identity
        process.stdin.write(json.dumps(value)+'\n');process.stdin.flush()
    def call(method,params,identity):
        send(method,params,identity);deadline=time.monotonic()+30
        while time.monotonic()<deadline:
            try:message=messages.get(timeout=max(.01,deadline-time.monotonic()))
            except queue.Empty:break
            if message.get('id')==identity:
                if message.get('error'):raise RuntimeError('Flow worker model/list: '+str(message['error']))
                return message['result']
        raise RuntimeError('Flow worker could not read the supported account model catalog')
    try:
        call('initialize',{'clientInfo':{'name':'air_flow_model_catalog','version':'1.0'}},1)
        send('initialized',{})
        return call('model/list',{'limit':100,'includeHidden':True},2)['data']
    finally:
        process.stdin.close();process.terminate()
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.kill();process.wait()


@functools.lru_cache(maxsize=8)
def _resolve(executable,explicit,hour):
    models=read_models(executable)
    eligible=[m for m in models if 'image' in m.get('inputModalities',['text','image'])]
    if explicit:
        selected=next((m for m in eligible if m['model']==explicit),None)
        if not selected:raise ValueError('지정한 Flow 검토 모델을 현재 계정에서 사용할 수 없습니다: '+explicit)
    else:selected=next((m for m in eligible if m.get('isDefault') and not m.get('hidden')),None)
    if not selected:raise ValueError('현재 계정의 기본 이미지 검토 모델을 확인하지 못했습니다.')
    return selected['model'],selected.get('defaultReasoningEffort')


def resolve(config):
    return _resolve(config.executable,config.model,int(time.time()/3600))
