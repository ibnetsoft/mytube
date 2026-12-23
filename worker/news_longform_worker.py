"""News URL to final landscape MP4 through the existing news voice/assembly pipeline."""
import argparse,os,time,uuid,json
from pathlib import Path
from worker.political_shorts_worker import PoliticalJob,once
from worker.foreign_shorts_worker import ROOT,save
from worker.news_article_sources import collect_articles
from worker.news_longform_plan import prepare_plan
from worker.news_longform_render import render
from worker.foreign_shorts_source import SourceError

def same_json_evidence(left,right):
    """JSON round trips may change 1.0 to 1, but no other evidence types."""
    if type(left) in (int,float) and type(right) in (int,float):
        import math
        return math.isfinite(left) and math.isfinite(right) and left==right
    if type(left) is not type(right):return False
    if isinstance(left,dict):return left.keys()==right.keys() and all(same_json_evidence(left[k],right[k]) for k in left)
    if isinstance(left,list):return len(left)==len(right) and all(same_json_evidence(a,b) for a,b in zip(left,right))
    return left==right

def prepare_subject_plan(job,sources,directory,runner):
    runner.stage_output_dir=Path(directory)/'review_requests'
    if job.row['settings'].get('edit_profile') in ('subject_news_v1','explainer_news_v1'):
        from worker.news_media_sources import collect_media
        from worker.news_subject_brief import prepare_brief
        from worker.foreign_shorts_worker import ffmpeg_path
        job.stage('visuals','기사의 실제 보도 대상·행동·자료 날짜를 대본 작성 전에 확인 중')
        run=lambda args,**kw:job.process([ffmpeg_path(),'-hide_banner',*args],**kw)
        if job.row['settings'].get('automation')=='news_auto_v1':
            from worker.news_media_sources import collect_automatic_media
            assets=collect_automatic_media(job,sources,directory,runner,run)
        else:assets=collect_media(sources,job.row['settings'],directory,job.check)
        job.media_subject_brief=prepare_brief(job,sources,assets,directory,runner,lambda args,**kw:job.process([ffmpeg_path(),'-hide_banner',*args],**kw))
        job.stage('plan','확보한 실제 보도 대상 화면과 원문에 맞춰 대본 구성 중')
    return prepare_plan(job,sources,directory,runner)


class NewsLongformJob(PoliticalJob):
    output_family='news-longform'
    queue='std_news_longform_jobs'
    contract='news_longform/v1'
    rpc_prefix='std_news_longform_'
    media_script='news_longform_media.cjs'
    source_collector=staticmethod(collect_articles)
    planner=staticmethod(prepare_subject_plan)
    renderer=staticmethod(render)
    def reuse_evidence(self,directory):
        old=self.store.request('GET',self.queue,params={'id':'eq.'+self.row['settings']['reuse_job_id'],'owner_email':'eq.'+self.row['owner_email'],'select':'state,settings,sources,plan'})[0]
        if not old or old[0]['state']!='completed':raise SourceError('재편집할 원본 작업의 소유권·완료 상태를 확인하세요.')
        p=old[0]
        if any(self.row['settings'].get(k)!=p['settings'].get(k) for k in ['source_urls','topic','language','target_seconds','as_of','music','publish']) or not same_json_evidence(self.row.get('sources'),p['sources']) or not same_json_evidence(self.row.get('plan'),p['plan']):raise SourceError('재편집 원본 대본·기사·녹음 설정이 변경됐습니다.')
        return {'sources':p['sources'],'reused_plan':p['plan'],'quality_notes':['기존 완성본의 대본·한국어 녹음을 보존하는 자료화면 재편집 버전입니다.']}
    def prepare_visual_edit(self,plan,sources,directory,runner,run):
        if self.row['settings']['visual_mode']!='media_first':return plan
        from worker.news_media_sources import collect_media
        from worker.news_media_edit import prepare_edit
        self.stage('visuals','관련 사진·짧은 클립의 이용 근거와 실제 화면 검토 중')
        self.row['sources']=sources
        if self.row['settings'].get('presentation')=='motion_overlay_v1':
            from worker.news_media_sources import collect_automatic_media
            from worker.news_subject_brief import prepare_brief
            self.motion_seed_assets=[a for a in plan.get('media_catalog',[]) if not a.get('authorship')]
            assets=collect_automatic_media(self,sources,directory,runner,run,feedback={'presentation':'motion_overlay_v1','need':'At least 85% relevant actual moving video; current/sister ship whole-side, exact foreign ship and equipment B-roll, not photo holds.','narration':plan['scenes']})
            self.media_subject_brief=prepare_brief(self,sources,assets,directory,runner,run)
            plan={**plan,'presentation':'motion_overlay_v1'}
        else:assets=collect_media(sources,self.row['settings'],directory,self.check)
        if self.row['settings'].get('automation')=='news_auto_v1':
            labels={r['id']:r for r in (getattr(self,'media_subject_brief',{}).get('asset_labels',[]) or []) if isinstance(r,dict) and isinstance(r.get('id'),str) and isinstance(r.get('label'),str) and 1<=len(r['label'])<=32}
            assets=[{**a,**({'event_label':labels[a['id']]['label']} if a['id'] in labels else {}),**({'coverage':'underway'} if a.get('kind')=='video' and a.get('coverage')!='ceremony' and labels.get(a['id'],{}).get('coverage')=='underway' else {})} for a in assets]
        if self.row['settings'].get('edit_profile')=='explainer_news_v1':
            if self.row['settings'].get('automation')=='news_auto_v1':
                from worker.news_auto_graphics import complete
                plan=complete(self,plan,sources,directory,runner)
            from worker.news_infographics import author_assets
            assets=assets+author_assets(plan,sources,directory,run,self.check)
        return prepare_edit(self,plan,assets,directory,runner,run)
    def validate_voice_duration(self,voice):
        duration=voice.get('timeline',[{}])[-1].get('end',0)
        target=self.row['settings']['target_seconds']
        if not target*.9<=duration<=target*1.1:
            raise SourceError(f'실제 내레이션 {duration:.1f}초가 목표 {target}초의 허용 범위(±10%)를 벗어났습니다. 녹음·대본을 보존했습니다. 분량을 보정한 새 제작 버전이 필요합니다.')
    def stage(self,name,detail):
        if name=='render' and self.row['settings']['visual_mode']=='media_first':detail='사진·짧은 자료 클립을 내레이션에 맞춰 가로형 영상으로 편집 중'
        detail=detail.replace('주제·기준일에 맞는 공식 원문','뉴스 URL의 원문·게시일·출처').replace('공공영상·정보 그래픽','가로형 정보 그래픽').replace('사용 가능한 공공영상 확인 · 장면별 자체 그래픽','16:9 장면별 자체 정보 그래픽')
        self.checkpoint(stage=name,detail=detail);print('News Longform',self.row['id'],name,flush=True)


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--once',action='store_true');parser.add_argument('--id');parser.add_argument('--home');args=parser.parse_args()
    if args.id:uuid.UUID(args.id)
    home=Path(args.home or ('G:/WorkData/TestOutputs/AIRStudioNews' if os.name=='nt' else ROOT/'output/news-longform'))
    while True:
        try:
            worked=once(args.id,home,job_class=NewsLongformJob)
            save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':True,'processed_job':worked,'pid':os.getpid()})
        except Exception as exc:
            save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':False,'error':type(exc).__name__,'pid':os.getpid()})
        if args.once:break
        time.sleep(20)

if __name__=='__main__':main()
