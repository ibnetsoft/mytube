# AIR Motion MOTION-007R3 구현·회귀 보고서

작성일: 2026-12-05 KST. 저장소 `ibnetsoft/mytube`, 작업 폴더 `C:/Projects/air-motion-phase1`, 브랜치 `codex/air-motion-phase1`.

기준 HEAD는 `e273f1014f9118d57d601ba954eac5292def2330`이며 이전 구현은 `cf1b3a63`이다. **원래 Python 실패 35건은 모두 최종 PASS다. 그러나 확대 Python 전체에는 실패가 남아 있으므로 시스템 전체 회귀 통과·출시 차단 해소·MOTION-007 완료를 선언하지 않는다.** MOTION-008은 수행하지 않았다.

이 문서의 통계는 실제 로컬 실행 결과다. 작업 원본과 이전 보고서·영상은 보존했다. 운영 DB/queue/policy, 원격 브랜치, 배포, Worker 설치 파일은 변경하지 않았다. 신규 유료 API·TTS·AE 실행이나 작품 자산 생성은 수행하지 않았다. 후술한 초기 시험의 로컬 저장소 격리 한계는 이 주장과 구별한다.

## 1. 원래 실패 35건 전체 목록

원래 확대 검사 기록은 **113개 중 78 PASS/35 FAIL**이며, 기존 필수 Python 34개가 포함된 제한된 검사였다. 이번에는 원래 실패가 속한 두 파일의 전체 **65개**를 별도 기준 비교하고, 이후 `tests/` 전체를 실행했다. 35건이 전체 저장소의 실패 전부였다는 뜻은 아니다.

`Q`는 `tests/test_generation_quality_gate.py`, `H`는 `tests/test_hermes_worker_stage_gates.py`다. 매개변수별 실패를 별도 건으로 기록했다. 아래 표의 오류는 실제 오류 마지막 요약이며, 전문·발생 조건(실제 테스트 함수 본문)·제품 함수·STD/PRO/Worker/출시 영향·수정 방법·기준별 재현 결과는 `docs/AIR_MOTION_007R3_FAILURE_ANALYSIS.json`에 보존했다.

| # | 파일 / 함수 | 실제 오류 요약 | 분류 / 우선순위 | 최종 |
|---:|---|---|---|---|
| 1 | Q / test_generation_quality_gate_rejects_deterministic_image_prompt_fallback | assert False; + where False = any(<generator object test_generation_quality_gate_rejects_deterministic_image_prompt_fal | B / P1 | PASS |
| 2 | Q / test_generation_quality_gate_rejects_duplicate_scene_summary_and_hook | assert False; + where False = any(<generator object test_generation_quality_gate_rejects_duplicate_scene_summary_and_ho | B / P1 | PASS |
| 3 | Q / test_generation_quality_gate_blocks_finance_contamination_for_non_story_category | assert False; + where False = any(<generator object test_generation_quality_gate_blocks_finance_contamination_for_non_s | B / P1 | PASS |
| 4 | Q / test_old_story_contamination_ignores_korean_suffix_substrings | assert not True; + where True = any(<generator object test_old_story_contamination_ignores_korean_suffix_substrings.<lo | B / P1 | PASS |
| 5 | H / test_generation_checkpoint_saves_script_before_media_completion | AttributeError: module 'hermes_worker' has no attribute '_save_topic_generation_checkpoint' | B / P1 | PASS |
| 6 | H / test_generation_checkpoint_failure_stops_pipeline | AttributeError: module 'hermes_worker' has no attribute '_save_topic_generation_checkpoint' | B / P1 | PASS |
| 7 | H / test_visual_direction_plan_normalizes_approved_camera_language_case | AssertionError: assert ['slow push-i...ng shot', ...] == ['slow push-in', 'gentle pan']; ; At index 1 diff: 'slow pull-b | B / P1 | PASS |
| 8 | H / test_scene_length_accepts_bounded_twenty_percent_variance | AttributeError: module 'hermes_worker' has no attribute '_ensure_scene_section_target_length' | B / P1 | PASS |
| 9 | H / test_remote_script_result_omits_large_media_structure | AttributeError: module 'hermes_worker' has no attribute '_compact_remote_result_payload' | D / P1 | PASS |
| 10 | H / test_structured_rewrite_fails_when_rewrite_is_too_short | AttributeError: module 'hermes_worker' has no attribute '_revise_script_sections' | B / P1 | PASS |
| 11 | H / test_blueprint_uses_json_mode_and_allows_two_format_repairs | AssertionError: assert '제목' == 'ok'; ; - ok; + 제목 | B / P1 | PASS |
| 12 | H / test_script_plan_rejects_finance_content_before_model_generation | Failed: DID NOT RAISE ValueError | B / P1 | PASS |
| 13 | H / test_script_generate_stage_rejects_finance_content_for_every_category | Failed: DID NOT RAISE RuntimeError | B / P1 | PASS |
| 14 | H / test_script_revision_keeps_revise_verdict_even_without_critical_issues | AssertionError: assert not True; + where True = <function _script_needs_revision at 0x0000013820379260>({'verdict': 'ma | B / P1 | PASS |
| 15 | H / test_deduplicate_script_text_handles_korean_words_ending_in_da | AssertionError: assert '그는 바다 근처에서 단... 다음 선택을 고민했다.' == '그는 바다 근처에서 단... 다음 선택을 고민했다.'; ; Skipping 733 identical leadin | B / P1 | PASS |
| 16 | H / test_cleanup_section_text_preserves_japanese_cjk_characters_and_punctuation | AssertionError: assert '' == '彼は「海」へ行った。カタカナ、漢字。'; ; - 彼は「海」へ行った。カタカナ、漢字。 | B / P1 | PASS |
| 17 | H / test_korean_language_rescue_script_is_disabled | Failed: DID NOT RAISE RuntimeError | B / P1 | PASS |
| 18 | H / test_language_rescue_scripts_are_disabled[_build_korean_language_rescue_script-주제-제목] | Failed: DID NOT RAISE RuntimeError | B / P1 | PASS |
| 19 | H / test_language_rescue_scripts_are_disabled[_build_japanese_language_rescue_script-テーマ-タイトル] | Failed: DID NOT RAISE RuntimeError | B / P1 | PASS |
| 20 | H / test_script_category_persona_varies_by_category[무협-ko-강호 chronicler] | AttributeError: module 'hermes_worker' has no attribute '_script_category_persona_instruction' | B / P2 | PASS |
| 21 | H / test_script_category_persona_varies_by_category[옛날이야기-ko-fireside Korean folktale storyteller] | AttributeError: module 'hermes_worker' has no attribute '_script_category_persona_instruction' | B / P2 | PASS |
| 22 | H / test_script_category_persona_varies_by_category[English Folktales-en-English fireside folktale narrator] | AttributeError: module 'hermes_worker' has no attribute '_script_category_persona_instruction' | B / P2 | PASS |
| 23 | H / test_script_category_persona_varies_by_category[日本昔話-ja-mukashibanashi storyteller] | AttributeError: module 'hermes_worker' has no attribute '_script_category_persona_instruction' | B / P2 | PASS |
| 24 | H / test_script_chunk_prompt_includes_category_persona_overlay | AttributeError: module 'hermes_worker' has no attribute '_script_category_persona_instruction' | B / P2 | PASS |
| 25 | H / test_short_scene_is_rejected_instead_of_being_padded_with_template_text | AttributeError: module 'hermes_worker' has no attribute '_ensure_scene_section_target_length' | B / P1 | PASS |
| 26 | H / test_scene_length_helper_does_not_create_a_script_fallback | AttributeError: module 'hermes_worker' has no attribute '_ensure_scene_section_target_length' | B / P1 | PASS |
| 27 | H / test_scene_length_helper_allows_bounded_narration_variance | AttributeError: module 'hermes_worker' has no attribute '_ensure_scene_section_target_length' | B / P1 | PASS |
| 28 | H / test_script_jobs_support_scoped_model_override_and_smaller_longform_chunks | assert 'get("ai_model_override")' in 'def _process_script_generate(job: dict, job_id: str, job_log) -> tuple[str, dict]: | B / P1 | PASS |
| 29 | H / test_script_plan_jobs_support_scoped_model_override | assert 'get("ai_model_override")' in 'def _process_script_plan_generate(job: dict, job_id: str, job_log) -> tuple[str, d | B / P1 | PASS |
| 30 | H / test_longform_script_plan_jobs_use_batched_scene_planning_with_checkpoints | assert 'target_duration >= 600' in 'def _process_script_plan_generate(job: dict, job_id: str, job_log) -> tuple[str, dic | B / P1 | PASS |
| 31 | H / test_script_rewrite_is_chunked_to_preserve_every_scene_contract | AttributeError: module 'hermes_worker' has no attribute '_revise_script_sections' | B / P1 | PASS |
| 32 | H / test_image_grid_generation_uses_small_batches_to_avoid_json_truncation | assert 'grid_batch_size = 1' in 'def _generate_direct_image_grid_prompts(\n ai_router,\n model: str,\n topic: s | D / P2 | PASS |
| 33 | H / test_visual_direction_plan_retries_real_json_without_fallback | assert 'for attempt in range(3)' in 'def _build_visual_direction_plan(\n ai_router,\n model: str,\n topic: str, | B / P1 | PASS |
| 34 | H / test_script_quality_retries_malformed_json_response | assert 1 == 2; + where 1 = <test_hermes_worker_stage_gates.test_script_quality_retries_malformed_json_response.<locals> | B / P1 | PASS |
| 35 | H / test_script_quality_retry_uses_compact_prompt_without_full_scene_structure | assert 'compact_prompt = f' in 'async def _evaluate_script_quality(\n ai_router, model: str, topic: str, upload_title | B / P1 | PASS |

모든 원래 node ID를 최종 실행에 대응시켰다. `test_remote_script_result_omits_large_media_structure`는 현재 계약에 맞는 `test_remote_script_result_preserves_current_central_handoff`로 이름을 바꾸었으며 삭제하거나 성공을 고정하지 않았다.

## 2. 근본 원인별 분류

원래 35건의 분류는 **A 0 / B 33 / C 0 / D 2 / E 0**이다. B는 기존 제품 결함, D는 오래된 테스트 계약이다. 이 분류를 후속 확대 실패에 자동 적용하지 않는다.

| 근본 원인 | 건수 | 분류 | 수정 |
|---|---:|---|---|
| 품질 검증 삭제: 중복/가짜 이미지 프롬프트 및 전 카테고리 금융 오염을 놓침 | 6 | B | 기존 quality_policy 값을 소비하는 검증 복구. 조사 참고문헌은 생성 본문 오염 검사에서 계속 제외 |
| 중간 대본/플랜 체크포인트 및 재개 호출이 제거됨 | 3 | B | 소유 job/topic별 원자적 로컬 체크포인트와 기존 비지연 원격 계약 복구; 지연 교체는 승인된 topic을 덮어쓰지 않음 |
| 실제 JSON 응답 재시도 대신 합성 대체 결과를 반환하거나 누락 씬을 감춤 | 5 | B | 제한된 실제 응답 재시도/엄격한 씬 ID 및 JSON 검사 복구. 실패는 예외로 전달 |
| 씬 길이/재작성 단위 검사 소실; 템플릿 분량 채우기 위험 | 6 | B | 기존 20% 경계와 짧은 씬 거부, 실제 씬 ID를 유지하는 작은 재작성 묶음 복구 |
| 옛 compact payload 테스트가 현재 중앙 chain의 원본 구조 전달 계약과 충돌 | 1 | D | 제품 handoff를 축소하지 않고 실제 complete 호출의 구조/등장인물/QA 보존으로 테스트 최소 교정 |
| manual_override를 재작성 판단과 최종 승인에서 구별하지 않음 | 1 | B | 재작성 여부만 구분하고 최종 품질 gate의 우회는 금지; 추가 부정 테스트 통과 |
| 문장/문자 정리가 일본어 CJK를 제거하고 한국어 반복을 놓치며 합성 구제 대본을 반환 | 5 | B | CJK/문장 경계 복구, 합성 구제 결과 대신 명시적 오류; 실제 AI 응답 경로를 유지 |
| 기존 카테고리별 문체 보조 함수와 chunk prompt 연결 소실 | 5 | B | 이전 카테고리 지시 보조 코드 재사용; 기존 작성 story_core는 유지 |
| 작업별 명시 모델/장편 분할 전달 누락 | 2 | B | 작업 지역 변수와 optional model_override 전달 복구. 전역 모델 설정/PRO 카탈로그를 바꾸지 않음 |
| 기존 1개 grid 묶음 변수명이 현재 재귀 4-panel window 구현과 다름; 재시도 예산도 상이 | 1 | D | 현재 shot_design/재귀 window 유지, 실제 window 경계 검증으로 테스트 교정; 기존 3회/6000 token 예산 복구 |

공통 역사적 원인은 `dbbf4f59`의 큰 Worker 덮어쓰기 과정에서 이미 있던 checkpoint, 실제 JSON 재시도, 문장 정리, 모델 전달 및 검증 함수가 제거·대체된 것이다. 필요한 함수와 호출을 이전 구현에서 선별 재사용했다. Worker 전체를 과거 버전으로 되돌리지 않았으며, 이후의 `story_core`, shot_design, 재귀 4-panel window, Codex 이미지 전달, 지연 교체·중앙 완료 계약을 보존했다.

원래 35건 밖에서 추가 수정한 근본 원인은 다음과 같다.

- **P0 / 이미지 처리 프로세스 종료:** `worker/wuxia_sword_aura.py:protection_mask`, `guard=0`에서 Pillow `MaxFilter(1)`이 Windows 네이티브 정수 나눗셈 오류로 Python을 종료했다. 반경 0의 수학적 항등 처리를 직접 반환한다. 양수 확장·음수/잘못된 타입 거부를 유지했다.
- **P0 / Worker 대시보드 인증 우회:** `worker/dashboard_app.py:require_auth`가 `pass`였다. 기존 `local_api_token.verify_token`과 기존 Bearer/cookie 계약을 복구했다. `/api/` middleware로 기존 helper를 호출하지 않던 상태·오디오 및 하위 Voice Studio router도 보호한다. 기존 login cookie에 HttpOnly를 추가했다. 토큰 발급/저장/회전 방식과 STD·PRO 중앙 권한·토큰 정책은 변경하지 않았다.
- **P1 / 재시도 소유권·예산·취소:** `process_one_job`에서 중앙 작업의 로컬 자동 재시도, 크레딧 부족의 자동 재시도, 외부 CANCELED/COMPLETED의 덮어쓰기 위험을 차단했다. FAILED 전이 후 갱신한 retry_count로 예산을 판단한다. 기존 수동 충전 후 재실행 기능을 복구했다.
- **P1 / 사용 불가능한 음성 노출:** `auth-web/app/api/std/voices/route.ts`가 이미 계산한 `usableVoiceIds`를 등록 음성에 적용하지 않았다. 실제 사용 가능한 ID로 필터링한다. 신규 음성 생성·키 설정 변경은 없다.
- **P1 / 정상 씬 준비 오탐:** `_scene_plan_repetition_errors`가 동일한 연기 지시 `tts_direction`을 반복 이야기로 판단했다. 안정된 음색/연기 지시의 재사용만 허용하고 실제 요약·상황·연출·종결 연결·비트 및 내부 템플릿 유출 검사는 유지한다.

## 3. 기준 커밋 비교

같은 설치 Python/의존성을 사용하고 명시적 경로의 `git archive`를 각 출력 디렉터리에 풀었다. 기존 브랜치나 main을 reset/병합하지 않았다. 다음은 **동일한 두 테스트 파일의 65개** 결과다.

| 기준 | 수집 | PASS | FAIL | skip | collection error |
|---|---:|---:|---:|---:|---:|
| MOTION 이전 `50d4716b763d35333bee0f20d155ccb4e8324348` | 65 | 30 | 35 | 0 | 0 |
| MOTION-006 `f377acca357f17f9f29ea7d0a94f834477c027ed` | 65 | 30 | 35 | 0 | 0 |
| MOTION-007R2 `e273f1014f9118d57d601ba954eac5292def2330` | 65 | 30 | 35 | 0 | 0 |
| R3 최종 | 65 | 65 | 0 | 0 | 0 |

35개 실패 ID가 세 기준에서 동일했다. 추가 역사 검증: 덮어쓰기 직전 `7fa322cb39a13224b54b40c4937b2e342265f3f1`의 자체 66개는 66 PASS, 여기에 **현재의 65개**를 가져가 실행하면 64 PASS/1 FAIL이었다. 차이 1개는 옛 고정 이야기 템플릿이 모델 작성 `story_core`를 바꾸던 문제다. 그 템플릿을 복원하지 않았다.

인증 우회 역시 세 기준의 실제 `require_auth` 함수 AST를 분리 실행하여 missing/invalid 입력 모두 통과함을 확인했다. 이는 함수 단위 증빙이며 기준 버전의 실제 서버/운영 작업을 호출한 증빙은 아니다. `baseline-dashboard-auth.json`에 방법·소스 SHA를 기록했다.

**원래 35건을 제외한 확대 실패 전체에 대해서는 세 기준의 동일 전체 실행을 완료하지 않았다.** 따라서 나머지 실패를 모두 기존 결함이라고 단정하거나 신규 회귀가 없다고 주장하지 않는다. 모든 코드 스냅샷·환경 및 기준 로그 경로는 출력 폴더의 `baseline-roots.json`, `environment.json`에 있다.

## 4. P0/P1/P2 및 출시 영향

P0 프로세스 종료와 인증 우회, P1 원래 대본·준비·복구 결함 및 재시도/음성 노출/반복 오탐을 수정했다. 원래 35건의 P1/P2 개수와 건별 영향은 분석 JSON에 있다. 사용된 정책 값은 기존 `services/quality_policy.py`의 값이며 운영 policy를 활성화하거나 registry를 수정하지 않았다.

확대 실패는 자동 면제하지 않았다. 후술한 현재 제작 경로 관련 미검증 항목 및 합성 대체 결과 계약 문제 때문에 **전체 제품 출시는 차단 상태**다. 단순 테스트 문자열 교체, 기능 OFF, 과거 PRO 모델 복원으로 숫자를 맞추지 않았다. 남은 범위는 실제 코드·기존/현재 계약 증빙과 함께 CTO가 검토해야 한다.

## 5. 실제 수정 파일과 재사용

| 파일 | 변경 |
|---|---|
| `app/services/scene_planner.py` | 기존 단일/장편 batch planner에 작업 지역 model_override 전달 |
| `auth-web/app/api/std/voices/route.ts` | 기존 usableVoiceIds로 등록 음성 노출 필터 |
| `services/ai_router.py` | 기존 ProviderCreditExhaustedError/분류 복구. 명시 fallback_model은 현재 계약대로 유지하며 자동 provider 변경만 billing에서 차단 |
| `services/generation_quality_gate.py` | 기존 policy/실제 생성 본문 기준 중복·오염·준비 검증 복구 |
| `services/image_grid_prompts.py` | 기존 policy minimum 인자 및 양수 검증, 기본값 유지 |
| `worker/hermes_worker.py` | 실제 JSON/문장/작업 모델/분할/checkpoint/재개·엄격 gate·재시도 소유권·정상 voice 지시 오탐 복구 |
| `worker/dashboard_app.py` | DPAPI 인증/전체 API 보호·기존 수동 credit retry·checkpoint 재개·HttpOnly |
| `worker/wuxia_sword_aura.py` | guard 0 identity, 잘못된 guard 거부 |
| `tests/test_hermes_worker_stage_gates.py` | 현재 중앙 handoff 및 재귀 grid 계약 검증 |
| `tests/test_std_tts_persistence.py` | 현재 web TTS/Storage/GCS/소유자 계약 추적 |
| `tests/test_subtitle.py` | 신규 TTS 없는 stream fixture와 실제 byte/VTT 시각 assertion |
| `tests/test_dashboard_generated_script_edit.py` | 정상 API 검사에 임시 실제 로컬 토큰 제공 |
| `tests/test_dashboard_rendering_jobs.py` | 정상 API 검사에 임시 실제 로컬 토큰 제공; 기존 profile assertion 유지 |
| `tests/test_worker_dashboard_offline_harness.py` | 정상 API 검사에 임시 실제 로컬 토큰 제공; 기존 결과 assertion 유지 |

추가 테스트 파일: `tests/test_protection_mask_zero_guard.py`, `tests/test_hermes_recovery_integrity.py`, `tests/test_hermes_failure_ownership.py`, `tests/test_ai_credit_failure_integrity.py`, `tests/test_dashboard_auth_integrity.py`, `tests/conftest.py`, `auth-web/tests/std-voice-availability.cjs`.

QA 도구: `scripts/air_motion_007r3_pytest.py`(격리·I/O 차단·전 케이스 결과), `scripts/air_motion_007r3_evidence.py`(기록 집계), `scripts/air_motion_007r3_browser.cjs`(실제 dashboard HTML/JS의 오프라인 브라우저 검증). 새 엔진이나 운영 기능이 아니다.

테스트 계약 수정 근거:

1. 중앙 script completion은 현재 구조·등장인물·QA를 다음 단계로 전달해야 한다. 옛 compact 함수를 되살려 이 자료를 버리는 대신 실제 `_report_remote_outcome` complete 호출을 검사한다. R2 중앙 체인 Node 회귀도 유지했다.
2. grid의 옛 변수명 대신 현재 재귀 4-panel window의 실제 경계와 1-window 처리 구조를 검사한다. shot_design은 유지했다.
3. 삭제된 `stdLocalMedia.ts`/얇은 route 파일을 본문 구현으로 취급하던 TTS 검사는 현재 `stdTtsGenerate.ts`, Storage/GCS 자산 및 소유자 확인 reader로 연결했다. 기존 FS permission feature를 재활성화하지 않았다.
4. `test_subtitle_generation`은 원래 assertion 없이 외부 TTS를 요청하는 unmarked async 수동 스크립트였다. 실제 writer에 로컬 stream fixture를 전달하고 출력 byte·VTT 시각·문장을 검증하도록 교정했다. 실제 음성 생성/품질을 검증한 것으로 계산하지 않는다.
5. dashboard의 정상 동작 테스트에 실제 임시 로컬 토큰을 제공했다. 인증 helper를 무조건 성공으로 대체하지 않으며 기존 응답 assertion은 유지한다. 별도 부정 검사로 인증 거부를 검증한다.

기존 테스트를 삭제하거나 새로운 skip/xfail을 추가하지 않았다. 모델 기본값·PRO 카탈로그 및 `config.py`, 중앙 권한/토큰 구현, Motion Plan/Canvas/clock/encoder 코드는 변경하지 않았다.

## 6. 수정 전후 실행 결과

| 실행 | 수집 | PASS | 고유 FAIL | skip | collection error | 판정 |
|---|---:|---:|---:|---:|---:|---|
| 원래 65개 / R2 | 65 | 30 | 35 | 0 | 0 | 35개 실패 |
| 원래 대상+보조 / 중간 | 87 | 87 | 0 | 0 | 0 | 87개 제한 회귀 |
| 전체 v1 | 2298 | 2106 | 185 | 7 | 0 | 로컬 AppData 격리 한계 |
| 전체 v2 | 2310 | 2110 | 193 | 7 | 1 | 예제 누락/시작 인코딩 오류 포함 |
| 전체 v3 | 2325 | 2133 | 185 | 7 | 0 | 인코딩·수집 보완 |
| 전체 v4 | 2325 | 2134 | 184 | 7 | 0 | voice 지시 오탐 수정 |
| 전체 최종 v5 | 2335 | 2144 | 184 | 7 | 0 | 인증 복구+10개 부정/정상 HTTP 검사 포함 |

초기 전체 실행은 Pillow 오류로 exit `-1073741676`과 함께 중단되어 완료 통계가 없다. 수집됐던 2,288개를 모두 실행했다고 기록하지 않았다. 이때 `test_std_tts_persistence.py`의 삭제된 파일 참조로 collection error 1건도 발견·수정했다.

중간 v2는 snapshot에서 `.env.example`을 빠뜨려 collection error 1건이 생겼고, Windows UTF-8 설정을 프로세스 시작 후 적용해 일부 fixture 읽기에 cp949 오류가 났다. 예제 파일 포함 및 test-only UTF-8 재시작으로 보완했다. 중간 실행을 최종 통계로 쓰지 않는다. 기존 PRO 모델/운영 설정을 바꾸어 해결하지 않았다.

**격리 한계:** 초기 full-v1에는 legacy `LOCALAPPDATA` 격리가 누락됐다. 당시 retired Python 앱 코드가 기존 로컬 AppData 저장소를 참조했을 가능성이 있으며 해당 단계의 파일 접근 전수 감사는 없어 변경 없음으로 증명할 수 없다. 이후 실행은 자체 `legacy-localappdata`, Worker home, source snapshot을 사용했다. 외부 네트워크는 runner가 차단했으며 운영 Supabase DB/queue 변경을 수행하지 않았다. 이 초기 실행을 사용자 로컬 저장소 보존의 증거로 사용하지 않는다.

## 7. 전체 Python 검사 통계와 범위

| 최종 항목 | 개수 |
|---|---:|
| 전체 수집 | 2335 |
| 실행된 고유 케이스 | 2335 |
| 통과 | 2144 |
| 고유 케이스 실패 | 184 |
| 실패 report (subtest 포함) | 185 |
| 기존 skip | 7 |
| collection error | 0 |
| setup/teardown error | 0 |
| xfail | 0 |
| xpass | 0 |

숫자는 고유 node ID 기준이다. pytest 터미널은 `test_all_three_languages_served_from_db_after_pipeline`에서 실패한 unittest subtest와 부모 call 실패를 각각 세어 **고유 실패보다 1개 많은 실패 report**를 표시한다. 둘 다 원본 JSON/로그에 보존했다. 새 skip/xfail은 없다. 기존 skip 7건은 설치형 AE 실행을 요구하는 point-caption 2, typography 1, scene-editor 1, panel 3건이며 AE 실실행 통과로 계산하지 않는다. FastAPI lifecycle deprecation 경고 4건은 별도다.

기존 필수 Python은 `test_ambient_loop.py`, `test_wuxia_state_clip.py`, `test_wuxia_mouth.py`, `test_native_sequence_clock.py`의 20개와 `test_air_motion_worker.py`의 14개다. **최종 전체 실행에 34개 모두 포함되어 PASS**다. 이 통계를 전체 Python 통과와 혼동하지 않는다. 원래 65개와 신규/보조 검사는 전체 수에 다시 더하지 않는다.

`tests/` 아래 수집 가능한 전체 파일을 대상으로 했다. `_dev`, scratch, 운영/수동 scripts, 실제 queue를 전제로 하는 별도 fixture 스크립트 등 `tests/` 밖의 67개 후보는 이 pytest 전체 범위에 포함하지 않았다. 이를 skip 또는 PASS로 세지 않는다. source snapshot은 동일 설치 의존성을 사용하며 `auth-web/node_modules`만 기존 디렉터리를 읽는 junction이다. 예제 외 실제 `.env`나 자격증명은 복사하지 않았다.

## 8. Node·웹·브라우저 및 짧은 영상 회귀

| 검사 | 결과 / 한계 |
|---|---|
| 기존 Node 193 + 등록 음성 가용성 2 | **195/195 PASS**, fail/skip 0. 최종 Worker 수정 후 재실행 |
| TypeScript | `npm run typecheck` PASS; production build 다음 순차 실행 |
| 웹 production build | PASS. 기존 설정대로 lint 단계 skip; loopback placeholder 인증/telemetry OFF로 수행 |
| Worker dashboard 브라우저 | 실제 HTML/JS에서 충전 후 재실행 버튼·단일 POST·모달 닫힘·중앙/취소 작업 숨김 PASS. 모든 요청 mock, 외부 d3 resource 차단 |
| 실제 HTTP 인증 | 임시 DPAPI/기존 local token으로 missing/invalid 401, Bearer/cookie 정상 접근, rotation 즉시 폐기, login/logout 및 HttpOnly 확인 |
| STD 웹 실제 서버 UI | **미실행**. 로컬 서버 시작이 자동 승인 검토에서 차단됨(도구가 구체 사유 미제공). 오프라인 Worker UI를 STD 웹 end-to-end 통과로 대체하지 않음 |
| 기존 STD·PRO / 409 / 권한·SHA·지원 거부 | 관련 Node 및 필수 Python 계약 회귀 PASS. 모든 기존 UI/운영 계정 경로를 포괄하는 성공 주장은 아님 |
| 기존 AE 경로 | 관련 Python/Node 준비·좌표·전달 검사 실행. 확대 실패 및 기존 AE-required skip이 있으므로 AE 전체 PASS 아님. 실제 AE 실행 0회 |
| native NVENC / CPU fallback | 아래 실제 10초 MP4 두 개 및 검증 receipt PASS |
| 취소·복구 | 기존 native 14개 및 추가 Hermes 소유권/취소/예산 테스트 PASS. 실제 프로세스 강제 종료 fault suite/15분 재렌더는 이번에 재실행하지 않음 |

기존 `scripts/air_motion_007r2_timing_probe.py`로 동일한 승인된 **로컬 기술 시험용 A-blink bundle**을 새 Worker home에 넣었다. 신규 자산·대사를 만들지 않았다. CPU 시험은 기존 격리용 NVENC device fault 주입만 사용했다.

| 실제 출력 | encoder / 시도 | 24fps 프레임 | 렌더 block FPS | 전체 Worker 관측 |
|---|---|---:|---:|---:|
| `C:\Projects\air-motion-phase1\output\air-motion-007r3-20261205\native-nvenc\delivered\ada026f1c19e217b7b8f1823fcbeaaa848437d6166c4cd5a2c1c7c7c059f7bf6.mp4` | h264_nvenc / 1 | 240 | 15.63 | 24.02s |
| `C:\Projects\air-motion-phase1\output\air-motion-007r3-20261205\native-cpu-fallback\delivered\ada026f1c19e217b7b8f1823fcbeaaa848437d6166c4cd5a2c1c7c7c059f7bf6.mp4` | libx264 / 2 | 240 | 18.49 | 22.54s |

두 출력 모두 실제 MP4 full decode, 240프레임, 24/1 CFR, 10초 영상/음성 presentation, `sync_offset_samples=0`, 오디오 상관계수 약0.99936, 마지막 유효 음성 tail 약0.99819를 확인했다. MP4 box의 video timescale 24,000과 프레임당 1,000 tick, audio 48kHz/AAC padding/edit 처리를 receipt에 보존했다. 원본 stereo가 아닌 기존 렌더 입력의 mono PCM 파생 시험 음성이다. 원음에 대사가 없다는 기존 확인을 유지한다.

동일 A 입력의 이전 결과와 비교한 **세 개 sampled pre-encode RGBA SHA가 각각 일치**했다. 모든 프레임의 원화 품질 승인이나 실제 립싱크 성공을 뜻하지 않는다. CPU와 NVENC의 압축 MP4 byte SHA가 같아야 한다고 요구하지 않았다. 성능은 다른 검사와 부하가 겹친 관측값이며 최적화 성과·동일 조건 우열로 비교하지 않는다. 전체 목표 24fps 달성 보고가 아니다.

기존 15분 `output/air-motion-007r2-20261205/motion007r2-long-900s.mp4`와 benchmark를 SHA로 재확인하여 보존했다. MP4 SHA는 `f1c5649b4f2b1f7e61d21e484ca8272564ba7732059d0951138e05c00b5211f3`, 크기 447,503,875 bytes다. 프레임 ledger/음성 시계/native 실행·검증 코드는 변경하지 않아 15분을 다시 제작하지 않았다. 약4.59초 기존 오디오 이후 무음을 실제 장편 대사 립싱크로 계산하지 않는다.

## 9. STD·PRO 영향

- STD는 사용 불가능한 등록 음성 노출을 수정했고, 기존 scene recording/음성 SHA/화자/원화 좌표/HTTP409 및 정책 회귀를 유지했다. 대본 준비와 재개는 공유 Hermes 경로의 복구 영향을 받는다.
- PRO의 모델 기본값, 저장 설정, 카탈로그, 토큰/권한은 변경하지 않았다. 오래된 `gpt-6-astra` 기대값을 맞추려고 현 모델 설정을 바꾸지 않았다. 작업별 `ai_model_override`만 지역 변수로 전달하고 전역 Config에 쓰지 않는다.
- 작업 준비의 기존 품질 policy 값을 복구된 gate가 소비하므로, 이전에 누락되던 실제 실패를 이제 거부할 수 있다. 이는 자동 성공보다 엄격하다. 운영 policy registry 활성화는 하지 않았다.
- 전체 STD/PRO 운영 제작은 외부 서비스/운영 queue 호출 금지 때문에 실제 계정으로 실행하지 않았다. 남은 source/UI 계약 실패를 관련 Node PASS로 면제하지 않는다.

## 10. 기존 Worker 영향

Hermes 대본·씬 준비, 중간 저장, 재개, 품질 판정, 결과 전달 및 오류/재시도에 한정된 변경이다. 지연 교체 체크포인트는 job/topic 소유권과 임시 파일→원자적 replace를 사용하며 승인된 topic을 미리 덮어쓰지 않는다. 기존 비지연 legacy checkpoint의 원격 계약은 모의 응답으로 검증했으며 운영 호출하지 않았다. 이 legacy 서비스 자격증명 경로를 신규 native Worker 권한으로 확장하지 않았다.

대시보드는 기존 로컬 토큰 로그인으로 접근해야 한다. 무인증 상태 API/미디어와 하위 API도 보호한다. 중앙 Worker token, source permission, native lease/receipt 및 installer는 변경하지 않았다. 새 API endpoint는 기존 `job_store.retry_after_credit_recharge`를 재사용하고 중앙/비크레딧/비실패 작업은 기존 조건대로 거부한다. 브라우저에서 버튼을 숨기는 것만 보안 검증으로 삼지 않았다.

## 11. 신규 Motion Engine 영향

공통 Motion Core/Plan/Canvas/clock, GIF decoder, PSD parser, 립싱크 모델 및 FFmpeg/NVENC encoder 계산은 변경하지 않았다. native 34개와 실제 두 출력은 정상이다. 보호 mask의 반경0 항등 수정은 기존 이미지 준비 프로세스 종료를 막으며 양수 반경 효과를 바꾸지 않는다. 다른 장시간 성능·VRAM·복합 효과 품질이 개선됐다고 주장하지 않는다.

실제 무협 시각 품질 승인, 실제 대사 립싱크, 어린이 만화 실제 제작, 실제 장편 대사 검증은 기존 보류 상태다. 신규 작품 자산·음성·추가 품질 엔진을 만들지 않았다.

## 12. 남은 실패·미실행과 운영 영향

잔여 고유 실패 **184건 / 65개 파일**. 분류의 '검토'는 확정된 과거 회귀 분류가 아니며 세 기준 전체 비교 미실시 한계를 포함한다.

| 테스트 파일 | 실패 | 원인/검토 구분 및 운영 영향 |
|---|---:|---|
| `tests/test_admin_topic_visibility.py` | 2 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_ae_scene_preparation.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_ae_speaker_coordinates.py` | 6 | 원화·화자·좌표·필수 자산 gate와 기존 fixture/기대값의 충돌 — 자산 보호를 약화하지 않음. 실제 관련 경로 검증 전 출시 차단 |
| `tests/test_audio_storage_priority.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_autopilot_pipeline.py` | 1 | 격리된 legacy SQLite 스키마 또는 저장소에 없는 렌더 fixture 전제 — 실제 운영 DB를 시험 fixture로 연결하지 않음. 새 격리 fixture 준비 전 검증 미완료 |
| `tests/test_category_writing_profiles.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_codex_content_runner.py` | 3 | 기존 fixture가 현재 설정 확인/청취 QA/음성 연기 tag/no-dialogue 보호 계약을 충족하지 않음 — 기존 gate를 약화하지 않음. 현재 실제 제작 패키지로 검증 필요하므로 해당 제작 경로 승인 보류 |
| `tests/test_content_language.py` | 8 | 기존 fixture가 현재 설정 확인/청취 QA/음성 연기 tag/no-dialogue 보호 계약을 충족하지 않음 — 기존 gate를 약화하지 않음. 현재 실제 제작 패키지로 검증 필요하므로 해당 제작 경로 승인 보류 |
| `tests/test_dashboard_pipeline_ui.py` | 3 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_dashboard_rendering_jobs.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_ec_supplemental_assets.py` | 1 | 현재 비활성 운영 기능의 옛 활성 기대값 — 통과를 위해 운영 policy를 켜지 않음. 기존 AE 기능은 제거하지 않음 |
| `tests/test_ffmpeg_slideshow_service.py` | 1 | 격리된 legacy SQLite 스키마 또는 저장소에 없는 렌더 fixture 전제 — 실제 운영 DB를 시험 fixture로 연결하지 않음. 새 격리 fixture 준비 전 검증 미완료 |
| `tests/test_filmcraft_pipeline.py` | 1 | 현재 비활성 운영 기능의 옛 활성 기대값 — 통과를 위해 운영 policy를 켜지 않음. 기존 AE 기능은 제거하지 않음 |
| `tests/test_finish_user_topic_images.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_gcs_manifest_prepare.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_gcs_storage_integration.py` | 10 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_google_drive_admin_config.py` | 2 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_google_drive_oauth_reconnect.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_grounded_script.py` | 2 | 옛 gpt-6-astra 모델 기대값과 현재 저장소 모델 설정 불일치 — 현재 PRO/기본 모델을 변경하지 않음. 모델 설정 변경이 아닌 테스트 계약 검토 대상 |
| `tests/test_hermes_category_readiness.py` | 6 | 미사용 legacy fallback/strict 판정 helper와 현 실제 planner 실패 거부 경로의 계약 불일치 — 자동 허용하지 않음. 실제 현재 호출 관계와 생성 fallback 정책 판정 필요 |
| `tests/test_lipsync_video_worker.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_local_media_supervisor.py` | 6 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_longform_asset_readiness.py` | 1 | 원화·화자·좌표·필수 자산 gate와 기존 fixture/기대값의 충돌 — 자산 보호를 약화하지 않음. 실제 관련 경로 검증 전 출시 차단 |
| `tests/test_manga_console_review.py` | 9 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_manga_layer_generation.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_motion_media_storage.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_motion_studio.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_motion_video_review.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_music_hermes_admin_api.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_native_worker_settings.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_no_synthetic_content_fallbacks.py` | 2 | 합성 대체 helper 존재와 별도 음악/metadata 실패 후 대체 결과 경로가 혼재 — 현재 호출 가능 경로에서 대체 결과가 정상 완료되면 출시 차단. 사용 안 하는 helper AST 실패와 분리해야 함 |
| `tests/test_notion_learning_sync.py` | 2 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_project_music_integration.py` | 5 | 격리된 legacy SQLite 스키마 또는 저장소에 없는 렌더 fixture 전제 — 실제 운영 DB를 시험 fixture로 연결하지 않음. 새 격리 fixture 준비 전 검증 미완료 / retired Python 앱의 mock/파일 정리/fixture 또는 반환 계약 문제 — 현재 웹과의 호출 관계 확인 필요. 기존 desktop 경로 전체를 현재 STD/PRO 결함 또는 무관으로 단정하지 않음 |
| `tests/test_quality_policy_registry.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_remote_drive_worker_progress.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_scene_asset_matcher.py` | 1 | retired Python 앱의 mock/파일 정리/fixture 또는 반환 계약 문제 — 현재 웹과의 호출 관계 확인 필요. 기존 desktop 경로 전체를 현재 STD/PRO 결함 또는 무관으로 단정하지 않음 |
| `tests/test_scene_asset_review_ui.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_scene_crop_import_ui.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_script_style_dynamic_integration.py` | 2 | 격리된 legacy SQLite 스키마 또는 저장소에 없는 렌더 fixture 전제 — 실제 운영 DB를 시험 fixture로 연결하지 않음. 새 격리 fixture 준비 전 검증 미완료 |
| `tests/test_sermon_chapters.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_source_topics.py` | 6 | 옛 gpt-6-astra 모델 기대값과 현재 저장소 모델 설정 불일치 — 현재 PRO/기본 모델을 변경하지 않음. 모델 설정 변경이 아닌 테스트 계약 검토 대상 |
| `tests/test_std_asset_upload_fallback.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_impersonation_authorization.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_media_console_noise.py` | 5 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_project_list_compact_metadata.py` | 3 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_project_submission_requirements.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_render_drive_folder_contract.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_render_supabase_fallback.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_scene_asset_direct_upload.py` | 3 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_scene_media_hydration.py` | 4 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_sfx_library.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_submit_feedback.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_submit_generated_scene_archives.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_subtitle_mobile_layout.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_subtitle_section_controls.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_topic_cards.py` | 1 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_topic_claim_locking.py` | 2 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_video_media_priority.py` | 7 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_std_vrew_fast_preview.py` | 13 | 현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치 — 관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단 |
| `tests/test_submitted_video_coordinates.py` | 3 | 원화·화자·좌표·필수 자산 gate와 기존 fixture/기대값의 충돌 — 자산 보호를 약화하지 않음. 실제 관련 경로 검증 전 출시 차단 |
| `tests/test_topic_translation_admin_pipeline.py` | 10 | retired Python app helper 호출 인자/상태와 과거 번역 endpoint 계약 불일치 — 현재 웹/로컬 Codex 번역 경로를 변경하지 않음. 현재 제품 호출 여부를 별도 확인해야 함 |
| `tests/test_topic_translation_db.py` | 12 | retired Python app helper 호출 인자/상태와 과거 번역 endpoint 계약 불일치 — 현재 웹/로컬 Codex 번역 경로를 변경하지 않음. 현재 제품 호출 여부를 별도 확인해야 함 |
| `tests/test_video_prompt_contract.py` | 4 | 기존 fixture가 현재 설정 확인/청취 QA/음성 연기 tag/no-dialogue 보호 계약을 충족하지 않음 — 기존 gate를 약화하지 않음. 현재 실제 제작 패키지로 검증 필요하므로 해당 제작 경로 승인 보류 |
| `tests/test_worker_tts_speed_propagation.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |
| `tests/test_worker_update_button.py` | 1 | 오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정 — 전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요 |

각 실패의 전체 node ID와 실제 오류, 시험 조건 및 관련 추적은 분석 JSON의 `expanded_remaining`에 있다. 일부는 오래된 route/UI 문자열·모델 기대값, retired Python 앱 또는 mock/fixture 전제다. 그 판단이 확정되지 않은 현재 활성 경로는 검증 부채로 남기며 근거 없이 PASS/skip으로 바꾸지 않았다.

특히 다음은 출시 검토에서 별도 판정이 필요하다.

1. `test_no_synthetic_content_fallbacks`와 category readiness: 이번에 실제 blueprint/visual/QA 호출의 합성 대체 경로를 제거했지만, 호출되지 않는 옛 helper와 음악·metadata 등 별도 생성 경로의 fallback 계약은 남아 있다. AST의 helper 존재와 실제 호출 가능한 fallback을 구별해야 한다. 임의 일괄 hard-disable은 정상 제작까지 막으므로 수행하지 않았다. 실제 합성 대체 결과가 성공 등록되는 경로는 **P1 출시 차단**이다.
2. STD Storage/TTS/미디어/업로드/주제 lock/impersonation 및 AE speaker/원화/자산 연결의 source 또는 fixture 기대값 실패: 관련 현재 handler/소유권/좌표 계약의 검증 필요. 인증·원화 보호를 약화하지 않았다. 현재 경로 영향 미확정 항목은 **출시 차단**으로 남긴다.
3. retired 앱의 번역·음악·일괄 이미지/SQLite, 누락 FFmpeg sample fixture, 오래된 model/API/UI snapshot 기대값: 현재 웹과의 호출 관계를 확인한 범위만 제한적으로 분류했다. 현재 모델/운영 정책을 과거 테스트에 맞추지 않았다. 현재 제품과 무관하다고 전부 단정하지 않는다.
4. 실제 STD 웹 UI, 운영 계정·중앙 queue·클라우드 저장소·외부 모델/TTS end-to-end, 설치형 AE와 installer 시험은 미실행이다. 로컬 mock/계약 PASS로 대신 승인하지 않는다.

전체 실패 집계에는 이들을 전부 포함한다. 현재 단계에서 실패 0 또는 전체 출시 가능 판정을 요청하는 것이 아니다.

## 13. 출시 차단 판정과 CTO 요청

**판정: 전체 시스템 출시 차단 유지.** 원래 35건, 프로세스 종료, 확인된 대시보드 인증 우회 및 관련 최소 결함은 수정·검증했다. 확대 검사 전체 성공과 실제 작품 승인 조건은 충족하지 않았다.

CTO에게 이 코드·원래 35건 분석·확대 잔여 실패를 함께 제출한다. 잔여 생성 fallback/현재 STD·AE 계약 확인 및 테스트 부채 정리의 범위별 우선순위와 승인 여부를 요청한다. 남은 실패를 “기준에서도 실패”라는 이유로 승인 처리하지 않았다. MOTION-007 완료, 원격 push/merge/배포, MOTION-008 착수를 승인한 것으로 해석하지 않는다.

## 14. 로컬 커밋·검토 자료

구현/테스트/QA 로컬 커밋: **`436ced63d72fb42c3b4fa90c55346fa0e6b11e50`**. 기준 `e273f101` 이후 관련 변경만 커밋했다. 보고서·분석 JSON은 후속 로컬 기록 커밋이며 최종 HEAD/정확한 SHA·파일 SHA는 `output/air-motion-007r3-20261205/review-artifacts.json`에 있다. 자기 자신의 최종 commit SHA를 문서 내부에 기록하려고 연속 커밋하지 않았다.

검토자가 첨부할 파일:

- `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007R3_IMPLEMENTATION_REPORT.md`
- `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007R3_FAILURE_ANALYSIS.json`
- `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007R3.diff` — `git diff --binary e273f101 FINAL_HEAD` 전체 변경. self diff는 커밋하지 않는다.
- `C:/Projects/air-motion-phase1/output/AIR_MOTION_007R3_CTO_REVIEW.zip` — 보고서·diff·JSON·전체 최종 pytest 결과·기준 비교·Node/웹/UI 로그·인증/보존 증빙·native benchmark/receipt·실제 짧은 MP4 2개 포함. 원본 자격증명/Worker DB/토큰/실제 `.env`는 포함하지 않는다.

전체 자료는 `C:/Projects/air-motion-phase1/output/air-motion-007r3-20261205/`에 보존한다. 큰 source snapshot, 이전 15분 MP4 및 기존 원본은 중복 압축하지 않고 기존 경로와 SHA로 안내한다. 이전 미커밋 검토 문서는 stage하지 않았다. 기존 main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`가 유지됨을 확인했다.

재현 시 기존 출력 폴더를 덮어쓰지 말고 새 전용 출력 폴더를 사용한다. 전체 pytest는 자격증명이 없는 별도 소스 사본에서 `python -X utf8 scripts/air_motion_007r3_pytest.py NEW_OUTPUT tests --continue-on-collection-errors -q --tb=short` 방식이다. 새 경로를 사용하고 예제/fixture와 임시 `LOCALAPPDATA`도 포함해야 한다. 실제 운영 파일/서비스를 pytest fixture로 사용하지 않는다.

## 15. 롤백

검토 전 로컬 변경이다. 필요하면 해당 branch에서 **구현 커밋을 `git revert 436ced63d72fb42c3b4fa90c55346fa0e6b11e50`** 하여 제품 코드와 테스트 변경을 함께 되돌린다. 이미 다른 작업이 추가됐다면 diff를 먼저 확인하고 충돌을 개별 해결한다. 보고서 후속 커밋은 별도 기록으로 보존할 수 있다. 강제 reset, main 변경, 원격 강제 push를 사용하지 않는다. 로컬 출력·기존 15분 MP4·원본·미커밋 문서는 rollback으로 삭제하지 않는다.

R3 관련 작업 후 CTO 검토를 기다린다. 실제 작품/전체 시스템 완료·출시 승인과 MOTION-008은 보류한다.
