"""News URL to final landscape MP4 through the existing news voice/assembly pipeline."""
import argparse,os,time,uuid
from pathlib import Path
from worker.political_shorts_worker import PoliticalJob,once
from worker.foreign_shorts_worker import ROOT,save
from worker.news_article_sources import collect_articles
from worker.news_longform_plan import prepare_plan
from worker.news_longform_render import render
from worker.foreign_shorts_source import SourceError


class NewsLongformJob(PoliticalJob):
    output_family='news-longform'
    queue='std_news_longform_jobs'
    contract='news_longform/v1'
    rpc_prefix='std_news_longform_'
    media_script='news_longform_media.cjs'
    source_collector=staticmethod(collect_articles)
    planner=staticmethod(prepare_plan)
    renderer=staticmethod(render)
    def validate_voice_duration(self,voice):
        duration=voice.get('timeline',[{}])[-1].get('end',0)
        target=self.row['settings']['target_seconds']
        if not target*.9<=duration<=target*1.1:
            raise SourceError(f'실제 내레이션 {duration:.1f}초가 목표 {target}초의 허용 범위(±10%)를 벗어났습니다. 녹음·대본을 보존했습니다. 분량을 보정한 새 제작 버전이 필요합니다.')
    def stage(self,name,detail):
        detail=detail.replace('주제·기준일에 맞는 공식 원문','뉴스 URL의 원문·게시일·출처').replace('공공영상·정보 그래픽','가로형 정보 그래픽').replace('사용 가능한 공공영상 확인 · 장면별 자체 그래픽','16:9 장면별 자체 정보 그래픽')
        self.checkpoint(stage=name,detail=detail);print('News Longform',self.row['id'],name,flush=True)


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--once',action='store_true');parser.add_argument('--id');parser.add_argument('--home');args=parser.parse_args()
    if args.id:uuid.UUID(args.id)
    home=Path(args.home or ROOT/'output/news-longform')
    while True:
        try:
            worked=once(args.id,home,job_class=NewsLongformJob)
            save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':True,'processed_job':worked,'pid':os.getpid()})
        except Exception as exc:
            save(home/'worker-health.json',{'checked_at':time.time(),'queue_connected':False,'error':type(exc).__name__,'pid':os.getpid()})
        if args.once:break
        time.sleep(20)

if __name__=='__main__':main()
