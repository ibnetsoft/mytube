"""One owner-bound news URL job through research, revision, review, music and delivery."""
import json,math
from pathlib import Path
from worker.foreign_shorts_worker import save,ffmpeg_path
from worker.foreign_shorts_source import SourceError,digest
from worker.political_news_plan import fingerprint
from worker.political_shorts_worker import acquire_audio
from worker.news_auto_visual import select_reviewed,review
from worker.news_auto_sound import prepare_music,mix

def execute(job,directory,runner):
    home=Path(directory);home.mkdir(parents=True,exist_ok=True);qa=home/'qa';qa.mkdir(exist_ok=True);runner.stage_output_dir=home/'review_requests';settings=job.row['settings'];run=lambda args,**kw:job.process([ffmpeg_path(),'-hide_banner',*args],**kw)
    root=Path(__file__).resolve().parents[1]
    production_files=['worker/news_auto_pipeline.py','worker/news_auto_research.py','worker/news_auto_visual.py','worker/news_auto_sound.py','worker/news_longform_worker.py','worker/news_article_sources.py','worker/news_longform_plan.py','worker/news_media_sources.py','worker/news_media_edit.py','worker/news_media_render.py','worker/news_infographics.py','worker/news_dvids.py','worker/news_public_archive.py','worker/news_subject_brief.py','worker/news_caption_numbers.py','worker/political_news_plan.py','worker/political_shorts_worker.py','worker/codex_content_runner.py','worker/flow_model_catalog.py','auth-web/lib/newsLongform.ts','auth-web/lib/newsCaptionText.ts','auth-web/lib/stdNewsLongformMedia.ts','auth-web/lib/newsGeneratedMusic.ts','docs/NEWS_NARRATION_STYLE.md']
    production_files+=['worker/news_edit_timing.py','worker/news_auto_graphics.py','worker/news_motion.py','worker/news_motion_overlay.py','worker/news_motion_anchors.py','auth-web/lib/newsMotionPolicy.ts','requirements-news-longform.txt']
    runtime_code={p:digest(root/p) for p in production_files}
    if (qa/'runtime-code.json').exists():
        prior=json.loads((qa/'runtime-code.json').read_text(encoding='utf-8'))
        if prior!=runtime_code:save(qa/('runtime-code-history-'+fingerprint(prior)[:16]+'.json'),prior)
    save(qa/'runtime-code.json',runtime_code)
    if hasattr(runner,'config'):
        from dataclasses import replace
        from worker.flow_model_catalog import resolve
        runtime=qa/'runner-runtime.json'
        saved=json.loads(runtime.read_text(encoding='utf-8')) if runtime.exists() else None
        if saved and runner.config.model and saved['model']!=runner.config.model:raise SourceError('기존 뉴스 작업자의 명시적 모델 설정이 변경됐습니다.')
        config=replace(runner.config,model=saved['model']) if saved else runner.config
        model,_reasoning=resolve(config)
        runner.config=replace(config,model=model)
        save(runtime,{'model':model,'selection':'explicit configuration or supported account default','validated_by':'official model/list'})
    if settings.get('contract')!='news_longform/v1' or settings.get('publish')!='save_only' or settings.get('visual_mode')!='media_first':raise SourceError('뉴스 자동 제작 계약을 확인하세요.')
    if not job.row.get('project_id'):
        # Try the accepted source-valid text with new diagram options once before rewriting it.
        job.try_existing_narration=(home/'news-plan.json').exists() and not (home/'graphic-coverage.json').exists()
        saved_gaps=sorted(qa.glob('preproduction-gap-*.json'),key=lambda p:p.stat().st_mtime)
        if saved_gaps:job.media_planning_gap=json.loads(saved_gaps[-1].read_text(encoding='utf-8'))
        job.stage('research','URL 원문·비교 자료를 조사하고 부족한 근거를 추가 취재 중')
        packet=job.reuse_evidence(home) if settings.get('reuse_job_id') else job.source_collector(settings,home,runner,job.check)
        sources=packet['sources'];job.row['sources']=sources
        job.stage('plan','실제 자료 대상과 비교 근거에 맞춰 보도 문체 대본 작성·보정 중')
        for preproduction_attempt in range(3):
            plan=packet.get('reused_plan') or job.planner(job,sources,home,runner)
            try:
                plan=job.prepare_visual_edit(plan,sources,home,runner,run);break
            except SourceError as exc:
                job.try_existing_narration=False
                if preproduction_attempt==2 or packet.get('reused_plan'):raise
                gap={'attempt':preproduction_attempt,'error':str(exc),'narration':plan['scenes'],'quality_notes':getattr(job,'media_edit_gap',[])}
                save(qa/f'preproduction-gap-{preproduction_attempt}.json',gap)
                job.media_planning_gap=gap
                job.stage('visuals','실제 컷 선정에서 발견한 대상·장면 부족분을 추가 취재 중')
                from worker.news_media_sources import collect_automatic_media
                collect_automatic_media(job,sources,home,runner,run,feedback=gap)
        plan['quality_notes']=list(dict.fromkeys(plan.get('quality_notes',[])+packet['quality_notes']))
        job.checkpoint(sources=sources,plan=plan,quality_notes=plan['quality_notes']);job.bridge(home,'register',evidence_sha256=fingerprint({'sources':sources,'plan':plan,'settings_hash':job.row['settings_hash']}))
        job.row=job.store.request('GET',job.queue,params={'id':'eq.'+job.row['id'],'lease_token':'eq.'+job.row['lease_token'],'select':'*'})[0][0]
    sources=job.row['sources'];frozen=job.row['plan'];job.stage('voice','ElevenLabs 내레이션과 실제 발화 시계 저장 중');voice=job.bridge(home,'voice');audio=acquire_audio(job,voice,home);job.validate_voice_duration(voice)
    run(['-y','-v','error','-i',str(audio),'-vn','-ac','1','-ar','16000','-f','s16le',str(home/'voice-clock.pcm')]);total=math.ceil((home/'voice-clock.pcm').stat().st_size/32000*30)/30
    job.stage('visuals','실제 녹음 길이에 맞춰 컷 구간을 재검수·자동 보정 중')
    plan,version=select_reviewed(job,frozen,voice,total,home,runner,run)
    music=music_path=None
    if settings['music']=='elevenlabs':
        job.stage('music','원본 ElevenLabs 음악 연결 확인 중' if settings.get('reuse_job_id') else '기사 분위기에 맞춘 ElevenLabs 배경음악 생성·저장 중');music,music_path=prepare_music(job,plan,voice,total,home,runner)
    feedback=None
    for attempt in range(3):
        job.check()
        if feedback:plan,version=select_reviewed(job,plan,voice,total,home,runner,run,feedback)
        job.stage('render','검수한 실사·정보 그래픽·숫자 자막을 실제 녹음에 맞춰 합성 중')
        receipt=job.renderer(plan,sources,settings,voice,audio,{},home,run,job.check)
        if music:
            job.stage('mix','나레이션 음량과 배경음악 자동 덕킹·믹싱 검증 중');receipt=mix(receipt,voice,audio,music,music_path,home,run)
        job.stage('verify','완성 영상 컷별 실제 화면과 자막·파형·저장 연결 검수 중')
        final=review(job,plan,voice,total,qa/'output',runner,run,output=receipt['file'],attempt=attempt)
        if final['usable']:
            receipt['visual_edit_hash']=version['edit_hash'];receipt['automation_review']={**final,'output_sha256':receipt['sha256'],'full_decode_passed':receipt['full_decode_passed'],'visual_edit_revision':version['revision'],'automatic':True,'runtime_code_sha256':fingerprint(runtime_code)}
            receipt['quality_notes']+=final['quality_notes'];save(home/'render-receipt.json',receipt)
            result=job.bridge(home,'finish',receipt=receipt);save(home/'delivery.json',result)
            save(qa/'automation-result.json',{'job_id':job.row['id'],'input_urls':settings['source_urls'],'reference_urls_supplied':settings.get('media_source_urls',[]),'sources':len(sources),'source_sha256':receipt['sha256'],'narration_sha256':voice['audio_sha256'],'visual_edit_hash':version['edit_hash'],'music_generated':bool(music) and not music.get('reused',False),'music_reused':bool(music and music.get('reused')),'mix_verified':bool(receipt.get('sound_mix')),'output_review':receipt['automation_review'],'manual_plan_or_cut_overrides':False,'project_id':result['project_id'],'asset_id':result['asset_id']})
            (qa/'quality-notes.md').write_text('# 뉴스 URL 자동 제작 검토\n\n'+f"완성 {receipt['duration']:.2f}초 / 1920×1080 / 30fps. 실제 원문 {len(sources)}개, 컷 수정 이력 {version['revision']}.\n\n"+'\n'.join('- '+n for n in receipt['quality_notes'])+'\n\n전체 디코드와 컷별 실제 표본 화면을 자동 검토했습니다. 표본 검토는 모든 프레임의 연속 재생·사람의 청취와 다릅니다. 원문·대본·음성·음악·컷별 검토·수정 이력은 함께 보존했습니다. 관리자 게시·YouTube 업로드는 별도입니다.\n',encoding='utf-8')
            return
        feedback=final;save(qa/f'output-issues-{attempt}.json',final)
    raise SourceError('최종 영상 자동 보정 횟수 안에 실제 화면 문제를 해결하지 못했습니다. 원본·녹음·음악·검수 기록을 보존했습니다.')
