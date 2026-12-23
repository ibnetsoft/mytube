"""Political-news queue runner. Existing shopping/foreign workers never claim this queue."""
import argparse,json,os,re,shutil,socket,threading,time,uuid
from pathlib import Path
import requests
from urllib.parse import urlsplit
from worker.foreign_shorts_worker import Job,JobStopped,ROOT,save,ffmpeg_path
from worker.foreign_shorts_source import SourceError,digest
from worker.script_worker_store import ScriptStore
from worker.political_news_sources import collect,download_video
from worker.political_news_plan import prepare_plan,fingerprint
from worker.political_news_render import render

class PoliticalJob(Job):
    output_family='political-shorts'
    queue='std_political_shorts_jobs'
    contract='political_shorts/v1'
    rpc_prefix='std_political_shorts_'
    media_script='political_shorts_media.cjs'
    source_collector=staticmethod(collect)
    planner=staticmethod(prepare_plan)
    renderer=staticmethod(render)
    def rpc(self,name,body):return super().rpc(name.replace('std_foreign_shorts_',self.rpc_prefix),body)
    def stage(self,name,detail):self.checkpoint(stage=name,detail=detail);print('Political Shorts',self.row['id'],name,flush=True)
    def bridge(self,directory,action,**values):
        directory=Path(directory);inp=directory/('bridge-'+action+'.json');out=directory/('bridge-'+action+'-result.json')
        save(inp,{'job_id':self.row['id'],'lease_token':self.row['lease_token'],'action':action,**values})
        try:self.process(['node',str(ROOT/'scripts'/self.media_script),str(inp),str(out)],cwd=ROOT,timeout=14400)
        except SourceError:
            message=getattr(self,'last_process_error','')
            if message.startswith(('정치','뉴스','웹 ','선택','저장','사용','공공','실제','확정')):
                raise SourceError(re.sub(r'https?://\S+|[A-Za-z]:[\\/]\S+','[로컬 기록 참조]',message)[:600]) from None
            raise
        if not out.exists():raise SourceError('뉴스 미디어 처리 영수증이 없습니다.')
        return json.loads(out.read_text(encoding='utf-8'))

def acquire_audio(job,voice,directory):
    audio=Path(directory)/'narration.mp3'
    if audio.exists() and digest(audio)==voice['audio_sha256']:return audio
    u=urlsplit(voice['audio_url'])
    if u.scheme!='https' or not u.hostname or not (u.hostname=='storage.googleapis.com' or u.hostname.endswith('.storage.googleapis.com')):raise SourceError('확정 뉴스 음원 보관 주소를 확인하세요.')
    with requests.get(voice['audio_url'],timeout=(10,60),stream=True,allow_redirects=False) as r:
        r.raise_for_status();size=0;temp=audio.with_suffix('.tmp')
        with temp.open('wb') as f:
            for block in r.iter_content(65536):
                job.check();size+=len(block)
                if size>(256 if job.contract=='news_longform/v1' else 30)*1024**2:raise SourceError('뉴스 음원 파일 크기 제한을 초과했습니다.')
                f.write(block)
    if digest(temp)!=voice['audio_sha256']:raise SourceError('선택 뉴스 녹음의 실제 해시가 다릅니다.')
    temp.replace(audio);return audio

def review_media(job,source,media,directory,runner,run):
    # A license is not a review of pixels or source-event relevance.
    frames=[];frame_dir=ROOT/'output/codex-local-console/foreign-shorts'/job.row['id']/source['id'];frame_dir.mkdir(parents=True,exist_ok=True)
    # Decode the entire video before allowing it. Duration is measured from decoded frames.
    out,_=run(['-v','error','-i',media['file'],'-map','0:v:0','-an','-vf','fps=1,scale=2:2','-pix_fmt','rgb24','-f','rawvideo','-'])
    duration=len(out)/12
    if duration<1 or duration>1800:raise SourceError('공공영상의 실제 길이가 지원 범위를 벗어났습니다.')
    for i in range(3):
        path=frame_dir/f'review-{i+1}.png';at=min(duration-.2,duration*(i+.5)/3)
        run(['-y','-ss',str(at),'-i',media['file'],'-frames:v','1','-vf','scale=720:-2',str(path)]);frames.append(str(path.resolve()))
    relevant=[s for s in job.row['plan']['scenes'] if s.get('footage_source_id')==source['id']]
    review=runner._stage('political-'+job.row['id'],'video_toon_foreign_political_footage_'+source['id'],{'language':job.row['settings']['language'],'source':{k:v for k,v in source.items() if k not in ('media_url','text')},'proposed_scenes':relevant,'_local_image_paths':frames},
      'Inspect these actual sampled video frames for relevance to the proposed source-bound news scenes. Return {use_footage:boolean,reason:string}. '
      'Reject unrelated events, contradictory date/person context, news-agency inserts/logos, unreviewable identity or misleading illustrations. '
      'These are LIMITED samples, not full motion/audio review. If uncertain return false. Licensing is separately checked; do not invent permission.')
    if review.get('use_footage') is not True:raise SourceError('공공영상 관련성 검토: '+str(review.get('reason','사용 판단 불확실'))[:200])
    return {**media,'duration':duration,'reviewed':True,'review':review}

def execute(job,home=None,runner=None):
    directory=Path(home or ROOT/'output'/job.output_family)/job.row['id'];directory.mkdir(parents=True,exist_ok=True)
    if shutil.disk_usage(directory).free<1024**3:raise SourceError('뉴스 제작 드라이브의 여유 공간이 1GB 미만입니다.')
    from worker.codex_content_runner import CodexStagedContentRunner
    runner=runner or CodexStagedContentRunner();runner.cancel_check=job.check
    if job.contract=='news_longform/v1' and job.row['settings'].get('automation')=='news_auto_v1':
        from worker.news_auto_pipeline import execute as auto_execute
        return auto_execute(job,directory,runner)
    ffmpeg=ffmpeg_path();run=lambda args,**kw:job.process([ffmpeg,'-hide_banner',*args],**kw)
    settings=job.row['settings']
    if settings.get('contract')!=job.contract or settings.get('publish')!='save_only' or settings.get('music')!='none':raise SourceError('확정 뉴스 제작 설정을 확인하세요.')
    if job.row.get('project_id'):
        sources=job.row['sources'];plan=job.row['plan']
    else:
        job.stage('research','주제·기준일에 맞는 공식 원문 확인 중')
        packet=job.reuse_evidence(directory) if hasattr(job,'reuse_evidence') and settings.get('reuse_job_id') else job.source_collector(settings,directory,runner,job.check);sources=packet['sources']
        job.stage('plan','사실·주장·인용 대조와 뉴스 구성 중')
        plan=packet.get('reused_plan') or job.planner(job,sources,directory,runner)
        if hasattr(job,'prepare_visual_edit'):plan=job.prepare_visual_edit(plan,sources,directory,runner,run)
        plan['quality_notes']=list(dict.fromkeys(plan['quality_notes']+packet['quality_notes']))
        job.checkpoint(sources=sources,plan=plan,quality_notes=plan['quality_notes'])
        job.bridge(directory,'register',evidence_sha256=fingerprint({'sources':sources,'plan':plan,'settings_hash':job.row['settings_hash']}))
        job.row=job.store.request('GET',job.queue,params={'id':'eq.'+job.row['id'],'lease_token':'eq.'+job.row['lease_token'],'select':'*'})[0][0]
    job.stage('voice','내레이션 생성·선택 녹음과 발화 시계 연결 중')
    voice=job.bridge(directory,'voice');audio=acquire_audio(job,voice,directory)
    if hasattr(job,'validate_voice_duration'):job.validate_voice_duration(voice)
    job.stage('visuals','사용 가능한 공공영상 확인 · 장면별 자체 그래픽 준비 중')
    media={};notes=[]
    if settings['visual_mode']=='public_or_graphics':
        ids={s.get('footage_source_id') for s in plan['scenes']}
        for source in sources:
            if source['id'] not in ids or not source.get('media_url'):continue
            try:media[source['id']]=review_media(job,source,download_video(source,directory,job.check),directory,runner,run)
            except (SourceError,requests.RequestException) as exc:notes.append('공공영상 대신 자체 그래픽 사용: '+(str(exc)[:250] if isinstance(exc,SourceError) else type(exc).__name__))
    if settings['visual_mode']=='media_first':notes.append('이용 근거와 실제 표본 화면을 확인한 사진·짧은 자료 영상으로 편집했습니다.')
    elif not media:notes.append('현재 작업에 적합한 이용 가능 공공영상이 없어 자체 정보 그래픽으로 제작했습니다.' if settings['visual_mode']!='graphics' else '선택한 자체 그래픽 전용 설정으로 제작했습니다.')
    plan={**plan,'quality_notes':plan['quality_notes']+notes}
    job.stage('render','실제 녹음에 맞춰 공공영상·정보 그래픽·자막 렌더 중')
    receipt=job.renderer(plan,sources,settings,voice,audio,media,directory,run,job.check)
    job.stage('verify','최종 영상 전체 디코드·녹음 연결·저장소 재조회 확인 중')
    result=job.bridge(directory,'finish',receipt=receipt)
    save(directory/'delivery.json',result)

def once(identity=None,home=None,store=None,job_class=PoliticalJob):
    store=store or ScriptStore();row=store.request('POST','rpc/'+job_class.rpc_prefix+'claim',body={'p_worker':socket.gethostname()+'-'+job_class.output_family,'p_id':identity})[0]
    if not row:return False
    job=job_class(row,store);thread=threading.Thread(target=job.heartbeat,daemon=True);thread.start()
    try:execute(job,home)
    except JobStopped:
        try:job.checkpoint(state='cancelled',detail='취소 확인 완료 · 자료·녹음·이전 결과 보존')
        except Exception:pass
    except Exception as exc:
        label='뉴스 롱폼' if job.contract=='news_longform/v1' else '정치 뉴스'
        message=str(exc) if isinstance(exc,SourceError) else label+' 현재 단계 처리 실패 ('+type(exc).__name__+'). 연결·실행 기록을 확인하세요.'
        if job.contract=='news_longform/v1':save(Path(home or ROOT/'output'/job.output_family)/row['id']/'qa'/'execution-failure.json',{'stage':job.row.get('stage'),'error_type':type(exc).__name__,'message':message,'completed':False})
        try:job.checkpoint(state='failed',detail=message[:1000])
        except Exception:pass
        print(label+' failed:',row['id'],message,flush=True)
    finally:job.finished.set();thread.join(timeout=3)
    return True

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--once',action='store_true');parser.add_argument('--id');parser.add_argument('--home');args=parser.parse_args()
    if args.id:uuid.UUID(args.id)
    home=Path(args.home or ROOT/'output/political-shorts')
    while True:
        try:worked=once(args.id,home);save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':True,'processed_job':worked,'pid':os.getpid()})
        except Exception as exc:save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':False,'error':type(exc).__name__,'pid':os.getpid()})
        if args.once:break
        time.sleep(30)
if __name__=='__main__':main()
