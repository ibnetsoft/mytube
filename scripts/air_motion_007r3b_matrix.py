"""Build the fixed-184 failure matrix from recorded comparisons, never infer passes."""
from collections import Counter
from pathlib import Path
import ast
import hashlib
import json
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/air-motion-007r3b-20261205'


def read(rel): return json.loads((OUT / rel).read_text(encoding='utf-8-sig'))
def write(path, value): path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
def outcome(case):
    if case is None: return 'NOT_COLLECTED'
    if any(p['outcome']=='failed' for p in case['phases']): return 'FAIL'
    if any(p['outcome']=='skipped' for p in case['phases']): return 'SKIP'
    return 'PASS'


# These are reviewed causes, not classifications assigned merely because an old
# commit also fails. The exact original and baseline errors remain in each case.
DEFS = {
 'silent_guard': ('B','P1','무음 영상 guard 공통 계약 연결 누락',
  '기존 services.video_prompt_contract는 no audible dialogue와 legacy no dialogue를 모두 허용하지만 세 검증기가 후자만 검사했다. 정상 준비 패키지를 거부하는 실제 결함을 공통 helper 재사용으로 수정했다.',
  ['services/video_prompt_contract.py','services/generation_quality_gate.py','worker/hermes_worker.py','worker/codex_content_runner.py']),
 'synthetic_registration': ('B','P1','생성 실패 후 대체 내용 성공 등록',
  '실제 metadata/캐릭터/music dispatcher가 실패·불완전 응답을 임의 내용으로 채웠다. 유효 결과의 정상 경로는 유지하고 실패는 등록 전 전달한다. 음악의 누락 PREPARING 상태도 실제 SQLite 상태 머신으로 수정·검증했다. 이제 호출 없는 legacy helper도 기존 실패 계약대로 거부한다.',
  ['worker/hermes_worker.py:_normalize_publish_metadata,_generate_publish_metadata,_generate_main_character_anchor,_process_music_prompt_pack_generate', 'tests/test_motion_release_generation_integrity.py']),
 'dormant_guards': ('D','P2','미사용 legacy helper와 현행 strict 요구 계약 불일치',
  '현재 실제 planner는 항상 실제 검증 결과를 요구하며 fallback 호출이 없다. 옛 helper 직접 호출 테스트와 정의가 어긋나 있었다. 호출 부재를 기록하고 helper의 명시적 거부 계약 및 strict 요구 설명을 복구했다. 정상 생성 기능을 OFF하지 않았다.',
  ['worker/hermes_worker.py:_requires_strict_scene_planner_success,_build_fallback_scene_plan,_fallback_narration_section','output/air-motion-007r3b-20261205/inactive-fallback-callgraph.json']),
 'guideline_mock': ('C','P2','지침 DB 의존성을 누락한 로컬 영속성 시험',
  '진단 wrapper로 실제 원인 StoreUnavailable→unowned 127.0.0.1:9 지침 조회를 확인했다. 영속성 단위 시험에 지침 저장소 fixture만 명시하고 실제 저장소 실패 시 모델 실행·완료를 막는 부정 검사를 추가했다.',
  ['tests/test_source_topics.py:test_api_job_persistence_and_restart','worker/codex_local_workflow.py:produce','worker/script_guidelines.py:approved_guidelines','output/air-motion-007r3b-20261205/source-topic-diagnostic.json']),
 'legacy_sqlite': ('C','P2','격리된 retired 앱 SQLite 스키마/의존성 fixture 누락',
  '실제 오류는 no such table이다. 시험이 retired Python 앱 DB 의존성을 mock/초기화하지 않았다. 운영/기존 AppData DB를 연결해 통과시키지 않는다. Bulk upload의 JSONResponse도 진단에서 projects 테이블 누락에 따른 500임을 확인했다.',
  ['database.py','services/autopilot_service.py','app/routers/music.py','app/routers/image.py','services/music_plan_service.py','output/air-motion-007r3b-20261205/bulk-upload-diagnostic.json']),
 'legacy_cleanup': ('E','P2','retired Python 음악 렌더 임시 파일 정리 결함',
  'mock subprocess/파일 fixture 실패 뒤 존재하지 않는 concat 임시 파일을 삭제하며 오류를 덮는다. app.routers.music의 retired 경로이며 현재 auth-web/Worker에서 이 endpoint로 연결하는 참조가 없다. 현재 음악 mission Worker는 다른 경로이며 별도로 수정·검증했다.',
  ['app/routers/music.py:render_music_playlist','tests/test_project_music_integration.py']),
 'missing_fixture': ('C','P2','저장소에 없는 FFmpeg sample_render fixture',
  'worker/fixture/sample_render를 copytree하는 단계에서 FileNotFoundError다. 실제 renderer를 실행하기 전의 시험 자산 문제이며 native 필수 clock 회귀와 실제 NVENC/CPU 출력은 별도 실행했다.',
  ['tests/test_ffmpeg_slideshow_service.py:test_ffmpeg_renderer_produces_exact_duration_and_progress','services/ffmpeg_slideshow_service.py']),
 'storage_contract': ('D','P2','GCS 주 저장소·인증 stream 계약 이전의 저장소/Drive 기대값',
  'Supabase→Drive 업로드, Drive 재조회, 옛 inline signing/helper 이름을 요구한다. 현재 업로드/최종 manifest는 GCS, 웹 legacy playback은 소유권 확인 뒤 GCS/Supabase stream이다. backend를 바꾸지 않았으며 실제 자산 GET의 소유권·서명 순서·legacy stream을 새 경계 검사로 검증했다.',
  ['auth-web/lib/stdAssetStorage.ts','auth-web/lib/stdMediaLoading.ts','auth-web/lib/stdRenderQueue.ts','auth-web/app/api/std/projects/[projectId]/assets/file/route.ts','remote_drive_worker.py:_download_asset_with_fallback','auth-web/tests/std-motion-release-assets.cjs']),
 'credentials_mock': ('C','P2','GCS manifest 시험의 불완전 SimpleNamespace',
  '실제 Worker에는 _get_gcs_credentials가 있지만 AST로 함수만 떼어 실행하는 mock 객체에는 없다. credential 접근을 없애거나 운영 credential을 넣어 통과시키지 않는다.',
  ['tests/test_gcs_manifest_prepare.py','remote_drive_worker.py:_prepare_gcs_manifest_job,_get_gcs_credentials']),
 'translation_contract': ('D','P2','retired 번역 API/함수의 옛 인자·provider fallback 기대값',
  '2인자 helper에 4인자를 전달하거나 제거된 _supabase_headers를 patch한다. 현재 웹은 queue/로컬 Codex 번역 경로를 사용한다. 기존 AI API 번역 fallback을 되살리지 않는다.',
  ['app/routers/user_topics.py:_fetch_stored_translations','auth-web/app/api/std/projects/[projectId]/subtitle-translations/route.ts','worker/script_worker_store.py']),
 'workflow_join': ('D','P2','화자 좌표 fixture에 workflow_project 소유권 join 누락',
  'ae_speaker_coordinates.process_one은 belongs(row, preparation)과 현재 프로젝트 제출 상태를 확인한다. 옛 fake row/GET 응답에는 workflow_project가 없어 claim을 거부한다. 해당 보호를 제거하지 않았다.',
  ['worker/ae_speaker_coordinates.py:process_one','worker/workflow_roles.py:belongs,asset_query,assert_project','tests/test_workflow_roles.py']),
 'workflow_role': ('D','P2','개별 구형 Worker 대신 제출 경계의 통합 실행 역할',
  'Unknown media role 또는 옛 ae_mouth_worker 명령 문자열 기대다. 준비는 대본 Worker, 제출 후 제작은 통합 Worker라는 현재 역할/등록 계약을 따른다. 기존 AE 기능을 제거하거나 재설치하지 않는다.',
  ['worker/local_media_supervisor.py:role_command','worker/manager.py','worker/workflow_roles.py','worker/production_engine_policy.py']),
 'retired_entrypoint': ('D','P2','종료된 구형 작성·검수 endpoint의 성공 기대값',
  '현재 endpoint는 의도적으로 410을 반환해 로컬 대본 Worker/제출 후 통합 Worker로 안내한다. 옛 admin 대본·직접 AE 승인 경로를 재활성화하지 않는다. 현재 준비 PSD→제출 경로는 별도 Node 검사로 확인한다.',
  ['worker/codex_local_console.py','auth-web/app/api/admin/codex-worker/route.ts','worker/workflow_roles.py','auth-web/tests/std-ae-scene-pipeline.cjs']),
 'face_refinement': ('D','P2','단일 visibility 응답을 다단계 얼굴 정밀화에도 돌려주는 fixture',
  'fixture가 모든 _stage에 {speakers:[...]}만 반환한다. 현 crop refinement는 정확한 단일 speaker 및 crop-local geometry와 독립 review를 요구하므로 Face refinement changed speaker로 거부한다. source SHA/화자/좌표 보호는 유지한다.',
  ['tests/test_submitted_video_coordinates.py','worker/ae_mouth.py:locate_speakers','worker/mouth_geometry.py','tests/test_mouth_geometry.py']),
 'model_catalog': ('D','P2','고정 gpt-6-astra 기대값과 현재 모델 선택 계약',
  '실제 반환은 현재 저장소가 지정한 gpt-6.1-sol이다. 모델·PRO 설정을 과거 테스트에 맞추어 변경하지 않았다.',
  ['tests/test_source_topics.py:test_summary_model_routing','tests/test_grounded_script.py','worker/codex_content_runner.py:_stage']),
 'confirmed_settings': ('D','P2','새 대본 시작의 설정 확인 필드를 생략한 fixture',
  'settings_confirmed 없는 새 요청은 409가 현재 계약이다. 언어 저장/설정 상속 검사에 이 전제를 생략했다. 사용자 확인 gate를 제거하지 않았다.',
  ['worker/codex_local_console.py:api_jobs,StartRequest','tests/test_content_language.py','tests/test_native_worker_settings.py']),
 'listening_qa': ('D','P2','강화된 청취 QA 필드를 누락한 model fixture',
  'fake senior-review가 story_spine/dialogue_context/anti_sermon 점수와 first-time listener summary를 주지 않아 올바르게 거부된다. 실제 기록/대사를 임의 승인하지 않았다.',
  ['worker/codex_content_runner.py:generate','worker/senior_script_guard.py','tests/test_content_language.py']),
 'vocal_tags': ('D','P2','V4 vocal-performance 시작 tag가 없는 fixture',
  '기존 mock spoken scene에 initial audio tag가 없다. 현 V4 계약이 거부하며 실제 TTS 호출 실패가 아니다. tag/연기 검증은 약화하지 않았다.',
  ['worker/elevenlabs_performance.py','worker/codex_content_runner.py','tests/test_codex_content_runner.py']),
 'freeze_guard': ('D','P2','금지된 영상 frame hold/tpad를 기대하는 옛 시험',
  '영상 부족분을 last-frame hold로 늘리는 과거 기대와 충돌한다. 현 길이/실제 source clock 보호를 유지하며 정지 반복으로 장편을 채우지 않는다.',
  ['worker/motion_media_storage.py','worker/lipsync_video_worker.py','services/ffmpeg_slideshow_service.py']),
 'plane_guard': ('D','P2','분리 depth plane 대신 character에 depth finishing을 적용한 fixture',
  'matching separated plane 보호에 따라 거부한다. 얼굴/캐릭터에 부적합한 변형을 허용하지 않았다.',
  ['worker/ae_scene_effects.py','tests/test_motion_studio.py']),
 'review_label': ('D','P2','입력 영상 검토 label의 ground-truth 문구 기대',
  '실제 이미지 첨부/paired_source_times는 있으나 현재 label은 actual input video다. 원본 입력을 검증된 ground truth라고 단정하는 과거 문구 assertion에서 실패한다. 효과/시간 코드 결함으로 재현된 것이 아니다.',
  ['worker/motion_automation_worker.py:review_output','tests/test_motion_video_review.py']),
 'long_path': ('D','P2','Windows 긴 cwd 우회 경로를 금지하는 fixture literal',
  '동일 source SHA인 세 기준이 짧은 시험 경로에서 PASS, 통제된 긴 경로에서 native-layer-requests != requests로 FAIL한다. cwd 우회는 기존 CreateProcess 제한 대응이며 출력·참조 byte 검증은 통과한다. 실제 경로 길이에 민감한 오래된 assertion이다.',
  ['worker/manga_layer_generation.py:NativeCodexLayerGenerator.generate','tests/test_manga_layer_generation.py','output/air-motion-007r3b-20261205/long-path-verified-0/pytest-results.json']),
 'state_tuple': ('D','P2','상태 원화 준비 함수 반환 tuple을 list로 읽는 시험',
  'prepare_requested_scene_states는 (results, failures)를 반환하고 실제 호출자는 두 값으로 unpack한다. 옛 시험이 results[0][scene_number]로 tuple의 list를 dict처럼 읽는다.',
  ['scripts/finish_user_topic_images.py:prepare_requested_scene_states','tests/test_finish_user_topic_images.py']),
 'central_route': ('D','P2','이전 internal Worker complete 파일 위치 기대',
  '삭제된 /api/internal/worker/jobs/[jobId]/complete/route.ts를 읽다 실패한다. 현재 제한된 중앙 completion은 /api/worker-central/jobs/[jobId]/complete/route.ts이며 receipt/lease/소유권 검사는 유지한다.',
  ['auth-web/app/api/worker-central/jobs/[jobId]/complete/route.ts','auth-web/tests/worker-hermes-chain.cjs','auth-web/tests/air-motion-worker-api.cjs']),
 'engine_policy': ('D','P2','비활성 대체 엔진의 성공 기대값',
  '현재 productionEngineError가 거부하는 EffectCraft/FilmCraft를 fixture가 실행 가능하다고 기대한다. 정책을 활성화하지 않고 AE/FFmpeg/native 경로를 별도 검증한다.',
  ['worker/production_engine_policy.py','auth-web/lib/stdProductionEnginePolicy.ts']),
 'scene_policy': ('D','P2','모든 프로젝트 첫 12씬에 영상을 강제하던 기대',
  '현재 프로젝트/장르별 선택·준비된 PSD/원화 예외를 반영하지 않은 legacy 숫자/markup 기대다. 현재 scene policy를 변경하지 않았다.',
  ['services/longform_asset_readiness.py','auth-web/lib/stdPolicy.ts','auth-web/app/api/std/projects/[projectId]/submit/route.ts']),
 'submission_lock': ('D','P2','구형 submitted_at-null 문자열과 현재 freeze/RPC 계약',
  '현재 updated_at 조건 및 registerSubmissionPipeline의 frozen snapshot/원자적 RPC로 등록한다. 옛 inline .is(submitted_at,null) 문자열이 없는 것을 실패로 본다. 별도 native/central lease·중복 결과·receipt 경계를 검사했다.',
  ['auth-web/app/api/std/projects/[projectId]/submit/route.ts','auth-web/lib/stdSubmissionPipeline.ts','auth-web/tests/std-ae-scene-pipeline.cjs']),
 'topic_claim': ('D','P2','NULL-only 필터 및 inline subtitle defaults 기대',
  '현 추천은 assigned_employee_email NULL/빈값 OR와 isUnclaimedPendingTopic을 함께 사용한다. claim의 render_settings는 기본값을 병합한다. old literal count/정확한 한 줄 이름은 현재 구현과 다르며 소유권 검증을 제거하지 않았다.',
  ['auth-web/lib/stdRecommendations.ts','auth-web/app/api/std/topics/[topicId]/claim/route.ts']),
 'tts_contract': ('D','P2','분리된 TTS 본문·persist-before-return/preview helper 계약',
  'route는 stdTtsGenerate 재export다. 현 preview는 저장 성공 후 persistence_pending:false로 응답하며 재생·prefetch·시각 동기는 별도 helper/서명 stream을 사용한다. 옛 inline/data-URL/background-cache 문자열을 요구한다.',
  ['auth-web/lib/stdTtsGenerate.ts','auth-web/app/std/page.tsx','auth-web/lib/stdSegmentAudioCache.ts','auth-web/lib/stdTtsReadiness.ts']),
 'web_ui_contract': ('D','P2','과거 UI·inline helper의 source snapshot 기대',
  '레이아웃/문구/분리 helper/선택된 원화 처리의 정확한 문자열을 요구하는 source assertion이다. 현재 모듈과 호출은 타입 검사/build에서 확인하며 원래 assertion을 약화하거나 모두 통과로 바꾸지 않는다. 실제 STD 웹 UI는 별도 미실행 gate다.',
  ['auth-web/app/std/page.tsx','auth-web/lib/stdMediaLoading.ts','auth-web/lib/stdSceneMedia.ts','auth-web/lib/stdWeb.ts']),
 'worker_ui_contract': ('D','P2','구형 Worker 대시보드 문구·profile 역할 목록 기대',
  '현재 통합 profile/작업 경로/지침 UI와 old exact command/문구가 다르다. 토큰/role guard를 현재 실행으로 검증했으며 이를 복구하려고 과거 Worker 역할이나 정책 UI를 되살리지 않았다.',
  ['worker/dashboard_app.py','worker/worker_config.py','worker/local_media_supervisor.py','worker/hermes_worker.py']),
 'legacy_template': ('D','P2','retired Jinja 화면 구조 기대',
  '현재 제품 auth-web React 화면 대신 retired templates를 검사한다. 해당 문자열 실패가 native 렌더링이나 현재 사용자 API 장애로 발생한 것이 아니다.',
  ['templates/pages/image_gen.html','templates/base.html','auth-web/app/std/page.tsx']),
}


def classify(node):
    file, name = node.split('::',1)
    stem = Path(file).stem
    if stem=='test_video_prompt_contract': return 'silent_guard'
    if stem=='test_no_synthetic_content_fallbacks': return 'synthetic_registration'
    if stem=='test_hermes_category_readiness': return 'dormant_guards'
    if stem=='test_source_topics': return 'guideline_mock' if name=='test_api_job_persistence_and_restart' else 'model_catalog'
    if stem in {'test_grounded_script'}: return 'model_catalog'
    if stem in {'test_autopilot_pipeline','test_script_style_dynamic_integration','test_scene_asset_matcher'}: return 'legacy_sqlite'
    if stem=='test_project_music_integration': return 'legacy_cleanup' if 'render_playlist' in name else 'legacy_sqlite'
    if stem=='test_ffmpeg_slideshow_service': return 'missing_fixture'
    if stem=='test_gcs_manifest_prepare': return 'credentials_mock'
    if stem.startswith('test_topic_translation_'): return 'translation_contract'
    if stem=='test_ae_speaker_coordinates': return 'workflow_join'
    if stem in {'test_ae_scene_preparation','test_local_media_supervisor'}: return 'workflow_role'
    if stem in {'test_admin_topic_visibility','test_manga_console_review','test_sermon_chapters'}: return 'retired_entrypoint'
    if stem=='test_submitted_video_coordinates': return 'face_refinement'
    if stem=='test_content_language': return 'confirmed_settings' if name.startswith('test_request_language') else 'listening_qa'
    if stem=='test_native_worker_settings': return 'confirmed_settings'
    if stem=='test_codex_content_runner': return 'vocal_tags'
    if stem in {'test_lipsync_video_worker','test_motion_media_storage'}: return 'freeze_guard'
    if stem=='test_motion_studio': return 'plane_guard'
    if stem=='test_motion_video_review': return 'review_label'
    if stem=='test_manga_layer_generation': return 'long_path'
    if stem=='test_finish_user_topic_images': return 'state_tuple'
    if stem in {'test_music_hermes_admin_api','test_notion_learning_sync','test_worker_tts_speed_propagation'}: return 'central_route'
    if stem in {'test_ec_supplemental_assets','test_filmcraft_pipeline'}: return 'engine_policy'
    if stem=='test_longform_asset_readiness': return 'scene_policy'
    if stem=='test_std_project_submission_requirements': return 'submission_lock' if 'deduplication' in name else 'scene_policy'
    if stem=='test_std_topic_claim_locking': return 'topic_claim'
    if stem=='test_std_vrew_fast_preview': return 'tts_contract'
    if stem in {'test_audio_storage_priority','test_gcs_storage_integration','test_google_drive_admin_config','test_std_asset_upload_fallback','test_std_render_drive_folder_contract','test_std_render_supabase_fallback','test_std_scene_asset_direct_upload','test_std_scene_media_hydration','test_std_submit_generated_scene_archives'}: return 'storage_contract'
    if stem=='test_std_video_media_priority':
        return 'storage_contract' if any(w in name for w in ['storage','uploads','stream','video_assets']) else 'web_ui_contract'
    if stem in {'test_dashboard_pipeline_ui','test_dashboard_rendering_jobs','test_quality_policy_registry','test_remote_drive_worker_progress','test_worker_update_button','test_category_writing_profiles'}: return 'worker_ui_contract'
    if stem in {'test_scene_asset_review_ui','test_scene_crop_import_ui'}: return 'legacy_template'
    if stem in {'test_google_drive_oauth_reconnect','test_std_impersonation_authorization','test_std_media_console_noise','test_std_project_list_compact_metadata','test_std_sfx_library','test_std_submit_feedback','test_std_subtitle_mobile_layout','test_std_subtitle_section_controls','test_std_topic_cards'}: return 'web_ui_contract'
    return 'UNKNOWN'


original = read('original-184.json')
comparisons = {name:read(f'baseline184-{letter}/pytest-results.json') for name,letter in [('pre-motion','A'),('motion006','B'),('motion007r3','C')]}
comparison_cases = {name:{c['nodeid']:c for c in d['cases']} for name,d in comparisons.items()}
final = read('full-final-verified/pytest-results.json')
final_cases = {c['nodeid']:c for c in final['cases']}
groups, cases = {}, []
for old in original:
    node = old['nodeid']
    group_id = classify(node)
    if group_id=='UNKNOWN': raise ValueError('Unreviewed case '+node)
    category, priority, title, cause, code = DEFS[group_id]
    after = outcome(final_cases.get(node))
    baseline = {}
    for name, items in comparison_cases.items():
        case = items.get(node)
        baseline[name]={'outcome':outcome(case),'errors':[p['error'] for p in case['phases'] if p['outcome']=='failed'] if case else []}
    if group_id=='long_path':
        for i,name in enumerate(comparisons):
            probe=read(f'long-path-verified-{i}/pytest-results.json')
            assert probe['failed']==1 and probe['setup_teardown_errors']==0
            baseline[name]['controlled_long_path']={'outcome':'FAIL','error':probe['cases'][0]['phases'][1]['error'],
                                                   'qualification':'Same fixed test; long cwd causes the documented existing short-cwd fallback. Three source SHAs identical.'}
    else:
        assert all(x['outcome']=='FAIL' for x in baseline.values()), node
    record={'nodeid':node,'group_id':group_id,'classification':category,'priority':priority,
            'original_errors':old['errors'],'baseline_comparison':baseline,'after':after,
            'release_blocker_after_fix':category=='B' and after!='PASS'}
    assert not record['release_blocker_after_fix'],node
    cases.append(record)
    if group_id not in groups:
        independent = category in {'C','D','E'}
        groups[group_id]={'id':group_id,'title':title,'classification':category,'priority':priority,'root_cause':cause,
          'product_code':code,'tests':[],'failure_count_before':0,
          'motion_engine_impact':'공통 Plan/Canvas/clock/encoder 변경 없음. 준비/입력/등록 검증에 관한 B 결함은 이번에 수정.' if category=='B' else '이번 실패 원인은 native renderer의 프레임/음성 계산 결함이 아님. 해당 원인과 현재 경로를 구분한 범위의 판정.',
          'std_impact':'공유 준비·등록 경로의 잘못된 거부/대체 결과를 수정; 정상 결과·소유권·시간표 보호 유지.' if category=='B' else '구체 원인은 위 계약/fixture/retired 경로. 현재 STD 실제 웹 UI 및 운영 서비스 전체 성공을 주장하지 않음.',
          'pro_impact':'공유 준비 경로에는 같은 수정 적용. PRO 모델/권한/토큰/설정은 변경하지 않음.',
          'worker_impact':'기존 인증/lease/재시도·취소 보호 유지. B 등록·상태 결함은 실제 상태 머신/부정 검사로 보완.' if category=='B' else '이 분류는 위 실패 원인의 현재 Worker 실행·안정성 영향에 한정. native 종료/취소와 실제 출력은 별도 검사.',
          'security_impact':'인증/권한/자산 SHA 검증 제거 없음. 기존 R3 negative regression 및 자산 GET 경계 6개 유지.',
          'scope_of_exclusion':'현재 auth-web + 현행 Worker의 이번 native 출시 경로. retired 앱을 안전/정상이라고 포괄 승인하지 않음.',
          'cto_review_required':True,'codex_released':False,
          'independent_exclusion_candidate':independent,
          'candidate_evidence':{'baseline_reproduced':True,'new_motion_regression':False,
             'production_failure_mechanism':'fixture/옛 검사 계약 자체의 실패이며 현재 제품 결함이라는 증거가 아님' if category in {'C','D'} else 'retired app.routers.music 임시 파일 정리 경로; 현재 auth-web/worker endpoint 참조 없음' if category=='E' else '실제 제작 경로 결함을 수정하여 후보 제외 대신 수정 검증',
             'permission_or_security_bypass_from_this_failure':False,'data_loss_risk_in_current_release_path':False,
             'worker_instability_from_this_failure_in_current_release_path':False,
             'limitations':'실제 STD 웹 UI 미실행. 운영 DB/클라우드/설치형 AE 실실행은 하지 않음. 후보 허용은 CTO만 결정.'}}
    groups[group_id]['tests'].append(node)
    groups[group_id]['failure_count_before']+=1
for group in groups.values():
    members=[c for c in cases if c['group_id']==group['id']]
    group['after_counts']=dict(Counter(c['after']for c in members))
    group['release_blocker_after_fix']=any(c['release_blocker_after_fix']for c in members)
    if not group['release_blocker_after_fix'] and not any(c['after']=='FAIL' for c in members):
        group['independent_exclusion_candidate']=False
    group['baseline_reproduction']={name:dict(Counter(c['baseline_comparison'][name]['outcome']for c in members))for name in comparisons}

assert len(cases)==184 and sum(g['failure_count_before']for g in groups.values())==184
for group in groups.values():
    for source in group['product_code']:
        assert (ROOT/source.split(':')[0]).exists(), source
statistics={k:final[k]for k in ['collected','executed_cases','passed','failed','failed_reports_including_subtests','skipped','collection_error_count','setup_teardown_errors','xfail','xpass']}
matrix={'contract':'air_motion_007r3b_failure_matrix/v1','date_kst':'2026-12-05','baseline':'b70bf70b4ce7550cf98db4d84133439e7076d585',
 'scope':'Fixed original 184 case IDs; historical products receive identical current test modules, not represented as each commit own full suite.',
 'classification_counts':{key:sum(c['classification']==key for c in cases) for key in ['A','B','C','D','E','UNKNOWN']},'unknown_count':0,'new_motion_regressions_in_original_184':0,
 'original_after_counts':dict(Counter(c['after']for c in cases)),'final_full_python_statistics':statistics,
 'groups':list(groups.values()),'cases':cases,
 'additional_node':read('additional-node-comparison.json'),
 'std_web_ui_execution':read('std-ui-execution.json'),
 'new_full_failures_outside_original_184':[c['nodeid']for c in final['cases']if outcome(c)=='FAIL'and c['nodeid']not in {x['nodeid']for x in cases}],
 'baseline_summary':{name:{k:d[k]for k in ['collected','passed','failed','failed_reports_including_subtests','skipped','collection_error_count']}for name,d in comparisons.items()},
 'decision':{'codex_released':False,'overall_release_blocked':True,'release_related_confirmed_P0_P1_failures_remaining':0,
             'cto_exclusion_approval_required':True,'std_web_ui':'NOT_EXECUTED: automatic approval blocked despite explicit user permission; reason UNKNOWN; user chose to retain not-executed status',
             'motion007_complete':False,'motion008_started':False}}
assert not matrix['new_full_failures_outside_original_184'],matrix['new_full_failures_outside_original_184']
write(ROOT/'docs/AIR_MOTION_007R3B_FAILURE_MATRIX.json',matrix)
write(OUT/'matrix-summary.json',{k:v for k,v in matrix.items()if k not in {'groups','cases'}})
print(json.dumps({'classifications':matrix['classification_counts'],'groups':len(groups),'after':matrix['original_after_counts'],'full':statistics},ensure_ascii=False))
