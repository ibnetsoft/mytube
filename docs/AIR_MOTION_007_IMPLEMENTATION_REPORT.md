# AIR Motion MOTION-007 실행 및 출시 차단 보고서

2026-12-04 KST · `ibnetsoft/mytube` · `C:/Projects/air-motion-phase1` · `codex/air-motion-phase1`

기준 HEAD `f377acca357f17f9f29ea7d0a94f834477c027ed`.
검사/자산 수집 도구 및 테스트 수정 커밋 `850ad60cead34b40a1b47e76da0bb0894542c5ee`.

**판정: RELEASE_BLOCKED / MOTION-007 정식 완료 아님. 95% 도달 또는 출시 가능으로 표시하지 않는다.**

후속 사용자 지시로 로컬 자산 추출을 재개했다. 최신 자산 검토 상태는 §20 및 `AIR_MOTION_007_SOURCE_ASSET_REVIEW.md`를 따른다. 아래 최초 차단 보고와 기존 증거는 이력으로 유지한다.

무협의 실제 원화·눈·입·녹음 후보와 사용자가 추가 지정한 MP4를 확보·검사했다. 그러나 요청한 모든 효과의 동일 원화 승인/준비 계약과 어린이 씬의 저장 음성/대사 계약을 연결할 수 없어 실제 작품 native 제작·품질 검증이 성립하지 않는다. CTO 지시 §14의 실제 작품 미실행/제작 자산 연결 차단 조건과 §16의 “완료 또는 출시 차단 문제가 확인되면 작업을 중단”을 적용했다. 15분 렌더와 전체 출시 QA를 통과한 것으로 대체하지 않는다.

운영 DB/queue/policy·STD/PRO 권한/토큰·모델·설치 파일을 변경하지 않았고 push/merge/배포를 하지 않았다. MOTION-008을 구현하지 않았다.

## 1. 실제 변경 파일

- `tests/test_targeted_worker_routing.py`: 폐기된 internal Worker 완료 경로 대신 실제 `worker-central/jobs/[jobId]/complete/route.ts`를 읽도록 수정. 기존 worker identity/target 검증 4개 모두 유지.
- `scripts/air_motion_007_preflight.py`: 알려진 제작 폴더의 읽기 전용 자산 조사, 기존 SHA/크기/receipt 비교, 로컬 검토 후보 복사, 격리된 추가 검사 실행, 기존 산출물/main 보존 확인. 자산 승인·생성·queue 등록 기능 없음.
- `docs/AIR_MOTION_007_IMPLEMENTATION_REPORT.md`: 이번 보고서.

실제 제품 렌더러·API·편집기·PRO 설정 코드는 수정하지 않았다. 생성 diff와 output 자료는 기존 Git 제외/미추적 자료 정책을 유지한다. 이전 미추적 검토 문서 7개를 stage하지 않았다.

## 2. 추가 실패 4건의 처리 결과

이번 기준 f377의 수정 전 관련 2개 파일 검사 결과는 **4 FAIL / 4 PASS**였다. M006의 6 PASS에는 별도 Worker 보조 검사 2개가 더 포함되어 있었으며 이번 8개와 분모가 다르다. 테스트 경로 수정 후 **3 FAIL / 5 PASS**다. 실패를 삭제하거나 성공으로 강제 처리하지 않았다.

| ID / 우선도 | 테스트 및 실제 오류 | 원인과 조치 | 기존 기능 / native / 출시 판단 |
| --- | --- | --- | --- |
| LEGACY-01 / P2 | `test_dashboard_offline_harness_endpoint_reports_pass`: `AssertionError: 'fail' != 'pass'`; 내부 `latin=1120, max=693`, contamination `no errors returned` | “유효” Korean fixture에 영문 category 제목을 반복하여 Latin 한도 초과. 또 다른 negative fixture는 benchmark 연구 노트만 오염시키지만 현 gate는 의도적으로 실제 생성 내용만 검사함. fixture/계약 불일치로 별도 이슈 기록, guard를 약화하지 않음 | 기존 Hermes offline/start preflight가 fail하므로 그 경로의 가용성 문제는 남음. 실제 language=en 제작의 오류를 입증한 것은 아님. native render 경로는 harness를 호출하지 않음. 무조건 허용/합격 처리하지 않음 |
| LEGACY-02 / P2 | `test_jobs_endpoint_includes_running_autopilot_internal_step`: `KeyError: 'current_step'` | `api_jobs`가 만든 payload.current_step을 `_prune_job_for_list` allowlist가 제거. progress_message는 유지. 별도 표시 결함으로 기록 | 기존 Hermes 목록 상세 표시 영향. 실제 작업/voice clock/권한 손상 근거 없음. native 상세 진행은 progress_message 사용. 미수정/실패 유지 |
| LEGACY-03 / P2 | `test_topic_completion_records_generating_worker_and_chains_target`: old internal route `FileNotFoundError` | **수정함**. 실제 중앙 완료 handler로 검사 대상을 변경; generated_by_worker_id/instance/job_id 및 target_worker_id 검증을 모두 유지 | 실제 handler에 해당 연결이 존재하며 수정 후 PASS. 폐기된 API를 다시 만들거나 제품 라우팅을 바꾸지 않음 |
| LEGACY-04 / P1 | `test_central_hermes_chain_preserves_scoped_generation_controls`: missing `ai_model_override: jobPayload.ai_model_override` | 실제 script_plan_generate→script_generate payload에서 ai_model_override / defer_ready_until_quality_gate / existing_result_replacement 전달이 빠짐. 별도 P1 이슈 기록 | 사용자가 고른 모델·준비 완료 gate·교체 통제 유실 위험. 실제 운영 사고 발생을 주장하지 않음. native render_air_motion은 이 script 생성 chain을 쓰지 않지만 Hermes chain을 포함한 전체 출시 승인에는 별도 해결/검토 필요. 이번에 PRO/quality 정책을 임의 변경하지 않음 |

근거: `existing-issues.json`, `triage-before.log`, `triage-after.log`, `baseline-normalized-proof.json`. 실제 코드와 기존 기준을 검토한 위험 분류이며 “원래 실패했으니 허용”이라는 면제가 아니다. 이번 조사 범위에서 P0를 식별하지 못했으나 제품 전체의 P0 부재를 보증하지 않는다.

관련 소스는 6196과 f377의 Git blob이 같고, 수정 전 checkout은 그 blob의 CRLF 버전과 일치했다. M006의 archive 기준 실패 로그도 보존했다. `baseline-source-identity.json`의 raw SHA 차이는 CRLF 차이이며 보완 proof에서 정규화/수정 전 일치를 별도로 입증한다. 테스트 수정 후 targeted test 파일만 달라지는 것이 정상이다.

## 3. 실제 제작 자산 연결 결과

알려진 7개 제작 루트를 bounded 조사했다. 예: 원래 main의 output/_dev, `D:/AIRStudio/LongformGenerator`, AIRWorker output/temp, motion-render-media, wuxia-source-cache. 전체 경로 목록·파일 수·이름 기반 어린이 후보는 `asset-inventory.json`에 있다. C:/D: 복제본과 중복 경로가 있으므로 고유 자산 개수로 합산하지 않는다. UUID/다른 이름으로 저장된 모든 파일이나 모든 디스크에 어린이 자산이 없다고 주장하지 않는다. 운영 DB나 원격 storage는 조회하지 않았다.

**새로 구체화한 무협 후보**: 토픽 3445 / 프로젝트 `775f0fb4-676b-494b-bf66-92bc8912ef33` / 씬8·9. 원본 폴더:

`C:/Projects/에어스튜디오/LongformGenerator/output/3445-scene08-09-face-motion-20261203/`

timeline/face-motion-bindings/원본 서진·도겸 원화/눈·입 crop/기존 녹음/기존 receipt와 검토 이미지/이전 AE 출력 등 **38개 후보 항목**을 `output/air-motion-007-20261204/candidate-review/`에 복사했다. 후보 묶음은 승인된 native 입력 bundle이 아니다.

- 서진 원화 SHA `c32aaac04a209c9de3c55a8268e4d6fab293aa247c2e51ee45698ac8846afe72` 실제 일치.
- 도겸 원화 SHA `a01dcc92c7110b6a0b191339da6a11d77f03d27a93acff3908c335e29393f1da` 실제 일치.
- 두 원화는 1672×941. 눈 patch는 예를 들어 120×52/80×55, 닫힌 입은 89×40/145×66 crop이다. 기존 receipt에 기록된 관련 PNG SHA를 재확인했다.
- 기존 계약은 `scene08_09_popup_face_motion/v1`이고 원화→popup crop/atlas→화면 변환이 있다. `scene_editor_recording/v1` 또는 canonical `PreparedAnimation` full-canvas handoff로 간주하지 않는다. full-canvas 준비가 필요한 M006 exporter에 crop-only PNG의 parent SHA만 바꿔 넣지 않는다.
- `half/open-from-native` 일부 파일은 **이전 AE 렌더의 출력 crop**이다. 원래 source에 검수된 3포즈 준비 결과라고 승격하지 않는다.
- 같은 source에 선택·검수된 hair/cloth clean plate/mask/anchor/보호 영역, 표정/GIF, 해당 popup 변환을 보존한 canonical handoff가 후보 묶음에서 확인되지 않았다.

기존 M006 `export_existing` / `connectPreparedMotion` 경로는 그대로다. 이번 자산 파일 목록만으로 실제 AIR Studio 저장/준비/admission/Worker 전달이 성공했다고 보고하지 않는다.

## 4. 무협 작품 시험

**NOT_RUN — 요구한 복합 효과의 승인 source-bound 준비 및 실제 native 제작 연결 부족.**

기존 씬8은 timeline상 81.83–102.74초, 기존 AE 출력 502frame/약20.917초다. 그 파일을 5–15초 M007 native 시험으로 재명명하지 않았다. 기존 녹음을 임의 자르거나 발화/속도/간격을 바꾸지 않았다. 재개 시 완전한 대사와 기존 clock을 보존하는 5–15초 구간을 선택하고 같은 source의 부족 준비 자산을 연결해야 한다.

`candidate-review/037-scene-8-face-motion-native.mp4`는 파일 이름에 native가 있어도 기존 AE 프로젝트의 출력 근거다. **이번 Headless renderer 출력이 아니다.** 이 작업의 AfterFX/aerender 실행은 0회다.

## 5. 어린이 만화 시험 및 사용자 추가 파일

사용자가 자산 문의에 다음 파일을 지정했다:

`C:/Users/kimse/Downloads/gemini_generated_video_94afa9eb.mp4`

원본은 보존하고 `output/air-motion-007-20261204/user-video/`에 검토 복사본·FFprobe JSON·6개 시점 전체 PNG·contact sheet·기존 오디오의 48k stereo PCM WAV를 준비했다. 유료 API/TTS 호출이나 대사 편집 없이 로컬 디코딩만 했다.

- 실제 SHA `47e0f201d30e889a53a3c46d98518e70201e0bd80be0ebe58332f205f8a0ac0e`, 4,194,112 bytes.
- 영상 1280×720, H.264, 24/1fps, 메타데이터 240frame/10.000초. AAC 48k stereo presentation 10.026667초. 원본의 26.667ms 길이 차이를 임의 잘라 맞추지 않음.
- 전체 video/audio decoder error 검사 exit 0. 이는 native 출력의 1080p/box/음성 SHA QA 통과를 의미하지 않음.
- 0/2/4/6/8/9.5초 PNG를 시각 확인. 전통 복장의 여성 한 명이 실내에 보이고 첫 표본은 입이 열려 있으며 뒤 표본은 닫혀 있다. 사용자가 지정한 어린이 시험 **후보**로 보존한다. 등장인물이 성인처럼 보인다는 이유로 대상 장르를 임의 변경하지 않는다.
- 이미 움직임이 합성된 MP4다. 원화·개별 3포즈·눈/표정 mask·화자와 실제 대사 clock·저장 녹음 계약이 영상 파일 하나에서 제공되지는 않는다. 영상에서 분리하지 못한 화자/대사를 추정해 승인하지 않았다. 실제 청취/대사 대조와 음소 수준 립싱크 검수는 하지 않았다.
- `frame-2s.png`와 추출 WAV는 **승인 검토 후보**다. 이를 승인 원화/확정 scene recording으로 자동 등록하지 않았다. 기존 영상과 얼굴 좌표 충돌 차단을 우회하지 않는다.

따라서 **M007 어린이 native 5–15초 제작·품질 시험은 NOT_RUN**. 이전 MP4 재사용/재인코딩을 새 합성 성공으로 대체하지 않는다. `user-video/preparation-request.json`에 현재 파일로 가능한 범위와 필요한 입력을 기록했다.

## 6. 기타 작품 시험

조선 옛날이야기/야담/시니어/일반 웹툰 native 추가 제작은 **NOT_RUN**. 이번 실제 작품 출시 차단 확인 후 범위를 확대하지 않았다. 3197 comic-book 자료나 3445의 child-source-review 파일명을 어린이 만화 승인 근거로 사용하지 않았다. 실사와 일러스트 품질의 비교 결과를 만들지 않았다. 제공 MP4의 전통 실내 일러스트를 별도 다른 장르의 출시 합격으로 재분류하지 않았다.

## 7. 15분 장편 영상 시험

**NOT_RUN / 새 21,600frame MP4 없음.** CTO의 출시 차단 확인 시 중단 지시에 따라 진행하지 않았다. M006의 5분/7200frame 결과를 15분 결과로 보고하지 않는다. 해상도/FPS/효과를 낮춘 대체 시험도 하지 않았다.

추가 유의점: 현재 128MiB 입력 PCM profile은 48k mono float32의 약699초 분량이다. 따라서 실제 900초 전 구간이 음성인 master 입력은 현재 상한을 넘는다. 짧은 기존 음성을 긴 기술 타임라인에 padding하는 시험과 이 경우는 다르다. 자원 상한을 조용히 풀지 않았으며 장편 실제 음성 profile 검증은 재개 시 별도 필요하다. 이번에는 실제 해당 입력으로 admission 실행/15분 RAM/VRAM/누적 오차 검증을 수행하지 않았다.

## 8. 실제 작품 품질 평가

자동 검사는 파일 hash/dimensions/기존 receipt 연결과 제공 영상의 전체 decoder error 검사다. 시각 검사는 기존 무협 qa-all-dialogues 이미지와 제공 영상 6시점 contact sheet다. 둘을 전체 프레임 native 품질 승인으로 합치지 않는다.

무협 기존 이미지에서는 화자 popup/기존 말풍선과 두 인물의 얼굴을 확인했다. provided MP4에서도 6개 표본의 얼굴/구성을 확인했다. **새 native 영상에서** 얼굴 일관성·말과 입 동기·hair/cloth anchor·가려짐·표정 자연스러움을 검증한 것은 아니다. 보이지 않는 신체의 해부학을 추정 승인하지 않았다. 기존 guide의 source 보호/원본 음성/대화 gap을 변경하지 않았다.

현재 amplitude 기반 closed/half/open은 음량 대응이며 음소/감정 연기의 정확한 재현을 보장하지 않는다. 기존 영상의 유려한 입 모양을 이 방식의 성능으로 보고하지 않는다.

## 9. 사용자 제작 과정 검증

native 준비 API의 저장 음성/FrozenAdapter handoff 및 권한/409 회귀 **16개 재검사 PASS**. 실제 Next handler의 격리 mock 검사이며 운영 웹/실제 DB 검증이 아니다.

그러나 실제 자산으로 기존 편집기의 프로젝트 선택→씬→효과→준비→Plan→Worker 등록→렌더→결과→기존 제작 사용까지의 11단계는 **NOT_RUN**. 자산 명세와 raw 파일을 모았다는 이유로 이 흐름을 완료 처리하지 않았다. 별도 중복 편집기나 운영 노출 UI를 만들지 않았다. M006 준비 API는 queue 쓰기를 하지 않는 descriptor/admission 경로인 점도 유지한다.

## 10. Worker 안정성

이번 장편 cancel/restart/Chrome/FFmpeg/NVENC/네트워크/upload/중복 완료 fault suite는 **NOT_RUN**. M006의 실제 장애/CPU fallback/취소/outbox 검증 증거를 보존하고 CTO ZIP에 참고 JSON을 포함하되 M007 장편 재검증으로 계산하지 않는다.

이번 새 native 작업을 claim/등록하지 않았고 다른 Chrome/AE/Worker 프로세스를 종료하지 않았다. source 조사·영상 decode 및 격리 offline 테스트만 실행했다.

## 11. 보안 및 권한 검증

- 기존 native 계약/실제 API handler 16 PASS: production hard-off, capability, 소유권/lease, 기존 저장 음성 연결 및 canonical 검증 관련 회귀.
- 이전 Motion Core/loopback nonce/Host/Origin/CSP/asset allowlist/순서 및 resource cap 코드는 변경하지 않았다.
- 자산 수집 도구는 명시된 로컬 루트 읽기와 이 checkout/output 쓰기만 수행한다. 토큰/환경 파일/서비스 계정을 검토 묶음으로 복사하지 않는다. 전체 프로젝트 payload를 ZIP에 담지 않았다.
- 사용자 원본 MP4 SHA 및 원래 main HEAD/dirty status fingerprint, M006 manifest의 61개 파일 SHA를 확인했다. M005/M006 검토 ZIP도 보존한다.
- 사용자 입력 MP4나 이전 AE receipt에 native approval을 부여하지 않았다.

이는 장편/운영 보안 전체 통과 판정이 아니다. 실제 원격 DB·Drive·운영 queue·설치형 rollout은 실행하지 않았다.

## 12. STD·PRO 회귀

STD·PRO 모델/catalog/BYOK/API/토큰·사용자 권한과 기존 AE renderer·씬 편집·대본/자막·저장 음성을 수정하지 않았다. 외부 AI/AE 자동 fallback도 추가하지 않았다. `alternative_engines_enabled:false` 및 production native 차단 유지.

M006 당시 Node184/Python34/typecheck/build/UI 성공 로그는 보존된 과거 근거다. 이번 전체 STD·PRO 출시 QA를 수행한 결과로 다시 세지 않는다. LEGACY-04 P1의 기존 Hermes control 전달 문제는 이 원칙과 별도로 추적해야 한다.

## 13. 성능 및 자원 사용량

새 native 렌더가 없으므로 M007 처리 FPS/Canvas/bridge/NVENC/장편 CPU/RAM/VRAM/디스크 peak는 **미측정**이다. source decode 시간을 native 성능으로 보고하지 않는다.

`output/air-motion-007-20261204/benchmarks.json`은 native_render_runs 빈 배열과 NOT_RUN 사유를 명시한다. 포함된 17.10/18.74/23.54fps는 각각 **M006의 10초/60초/5분 참고값**이며 이번 개선값/15분 성능이 아니다. 목표 24fps 달성이나 메모리 안정성을 새로 주장하지 않는다.

## 14. 성공·실패·미실행 테스트

| 이번 실행 | 결과 |
| --- | --- |
| 기존 추가 실패 2파일 8검사 / 수정 전 | 4 FAIL / 4 PASS, 기준 재현 |
| 동일 검사 / 테스트 경로 수정 후 | **3 FAIL / 5 PASS**, 해당 1건 수정 확인 |
| native Worker 계약 + 실제 API mock handler | **16/16 PASS** |
| 새 preflight 실행 / Python syntax | **PASS**, 실제 자산 복사·SHA·보존 증거 생성 |
| 무협 원본 2개 source SHA / 관련 기존 patch receipt SHA | **PASS**, 후보 자격만 확인 |
| 사용자 MP4 video/audio 전체 decoder error 검사 | **PASS exit0**, 원본/검토 복사본 SHA 보존 |
| 기존 Node184 전체 / 필수 Python34 전체 | **이번 미실행**, 출시 차단 시 중단. M006 결과와 구분 |
| typecheck / 웹 production build / 실제 브라우저 UI 전체 | **이번 미실행**, TS/웹 제품 변경 없음; 출시 차단 후 전체 QA 확대하지 않음 |
| 실제 무협/어린이/기타 native 영상 품질·다중 화자 | **미실행**, 자산/제작 연결 차단 |
| 15분 1080p24/21600frame/전체 decode/box/오디오/누적 오차 | **미실행**, 새 장편 출력 없음 |
| 장편 Worker fault/cancel/resource/security/STD·PRO 전체 | **미실행**, M006 과거 증거와 분리 |
| 신규 유료 API / 신규 TTS / AfterFX·aerender 실행 | **이번 실행 모두 0회** |

“미실행”을 테스트 성공이나 조건부 출시 승인으로 세지 않는다. source 검사 및 새 도구 결과가 manifest 생성 수준인 항목은 그 범위만 보고했다.

## 15. 출시 차단 문제

1. **P1 / M007-REAL-WUXIA**: 요청한 실제 무협 복합 native 영상 미실행. 확인된 기존 custom popup/AE 자산을 canonical source/layer/recording 준비 계약에 연결하지 못했고 같은 원화의 선택·검수된 hair/cloth/expression/GIF 묶음 부족.
2. **P1 / M007-REAL-CHILDREN**: 제공 MP4는 확보했지만 project/scene/기준 원화/저장 음성 clock/분리 patch 준비가 없어 실제 어린이 native 시험 미실행. 기존 완성 영상을 통과 증거로 사용할 수 없음.
3. **P1 / M007-RELEASE-QA**: 15분/실제 사용자 전체 제작 흐름/출시 QA 검증이 남아 있음. 앞선 차단 확인에 따른 의도된 중단이며 통과로 면제하지 않음.
4. **P1 / LEGACY-04**: 기존 Hermes chain control 누락은 별도 문제로 보존. 해당 생성 chain을 포함한 제품 출시 판단에서 해결/범위 결정을 요구함.

현재 native 결과에서 심각한 변형/틀린 화자/음성 잘림/누적 오차가 새로 관측됐다는 뜻은 아니다. 해당 실제 출력 자체를 만들지 못했으므로 안전성을 입증할 수 없다는 차단이다.

## 16. 사용자 품질 승인 및 재개에 필요한 사항

구체적인 요청 파일: `output/air-motion-007-20261204/needed-assets-request.json`.

- **무협**: 후보 3445 씬8·9 사용 여부와 5–15초 대사 구간을 확인한다. 같은 source의 기존 `scene_editor_recording/v1`/audio SHA/화자/row_timeline/scene_clocks, 눈·입 full-canvas와 popup 변환 검수 handoff, 선택된 승인 hair/cloth mask·clean plate·anchor/보호 영역, 필요한 표정/GIF를 준비한다. 서로 다른 source의 PNG를 재지정하지 않는다.
- **어린이**: 제공 MP4에서 기준 원화로 사용할 프레임을 승인하거나 원래 승인 원화를 제공한다. `frame-2s.png`는 검토 후보일 뿐이다. 해당 기존 AIR Studio project/scene와 캐릭터 고유명, 실제 대사 텍스트·화자 시간표 및 확정 녹음 연결, 같은 source의 준비 자산이 필요하다. 추출 WAV는 원래 혼합 음성의 보존본으로, 분리 성우 트랙이나 저장 녹음 계약을 자동 대체하지 않는다.
- 기존 파일의 위치를 알면 그 위치/프로젝트·씬을 지정하여 이어서 검증할 수 있다. 없는 원화/음성/패치를 만들기 위한 신규 유료 API/TTS 승인은 이번 지시에 포함되지 않았다.
- 최종 사용자 작품 품질 승인은 새 native 5–15초 MP4를 만든 뒤 요청해야 한다. 현재 old AE/제공 MP4 확인은 그 최종 승인 요청을 대체하지 않는다.

## 17. MOTION-008 권장 범위

**MOTION-008 착수 권고 아님.** 먼저 M007 내에서 위 실제 자산·canonical handoff·P1 이슈를 해결하고 실제 작품과 15분/전체 QA를 재개해야 한다. 그 결과를 CTO가 승인한 뒤에만 다음 범위를 확정한다. 운영 policy/queue/설치/배포를 먼저 활성화하여 이번 차단을 우회하지 않는다.

## 18. 로컬 커밋 SHA 및 검토 자료

검사/테스트 수정: `850ad60cead34b40a1b47e76da0bb0894542c5ee`. 보고서는 후속 문서 커밋이며 최종 report HEAD는 review-artifacts.json/완료 응답에 기록한다.

- 보고서: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007_IMPLEMENTATION_REPORT.md`
- 전체 binary diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007.diff` (f377→report HEAD)
- 벤치마크/차단 상태: `C:/Projects/air-motion-phase1/output/air-motion-007-20261204/benchmarks.json`
- 검토 후보·원본/제공 MP4·준비 요청·4건 이슈·로그: 같은 output 폴더.
- CTO ZIP: `C:/Projects/air-motion-phase1/output/AIR_MOTION_007_CTO_REVIEW_20261204.zip`

ZIP의 MP4는 **기존 AE reference와 사용자 제공 원본 복사본**이다. M007 native 결과가 없다. ZIP에 구분과 SHA를 기록한다. 이전 M005/M006 자료는 그대로 보존한다. 원래 main은 HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`와 기존 미커밋 작업을 유지한다.

## 19. 롤백 방법

운영 변경이 없어 운영 rollback은 없다. 승인된 로컬 롤백 시 `git revert 850ad60cead34b40a1b47e76da0bb0894542c5ee`로 도구/테스트 경로 수정만 되돌릴 수 있다. 보고서·원본·후보·이슈·검토 ZIP을 보존한다. main reset/강제 push/임의 merge/이전 output 삭제를 사용하지 않는다.

**출시 차단 상태로 작업을 중단하고 CTO 검토 및 구체적인 자산 연결 지시를 기다린다.**

## 20. 사용자 제공 MP4 추출 재개 — 2026-12-04

사용자가 제공 MP4에서 기준 원화/기존 음성을 추출하고 승인할 원화·패치·mask를 실제 이미지로 보여 달라고 지시하여 로컬 자산 준비를 재개했다. 이는 기존 자산이 없다는 이유로 조사를 반복한 것이 아니라 실제 후보 PNG/PCM/mask/layer/복원판 초안을 만든 작업이다.

- 기준48frame/2초, 입 closed/half/open은48/12/0frame, 양눈 닫힘은78frame/3.25초에서 실제 추출.
- source 크기의 RGBA patch와 mask를 생성했고 실제 얼굴 합성 비교·mask overlay 이미지를 검토했다. ROI 밖 alpha/입눈 충돌/얼굴손책 보호/원본 SHA 보존을 파일에서 확인했다.
- 새 후보는 모두 `approved:false`, `pending_user_review`. 복원판의 번짐/선 단절은 초안 한계로 남겼고 실행용 승인으로 올리지 않았다. 옷자락 대신 화면에 보이는 어깨 옷감 영역만 제안했다.
- 음성 트랙은481,280samples/48kHz로 추출·보존했다. 기존 로컬 ASR/VAD에서 확인 가능한 대사를 얻지 못했다. 대사/화자/저장 음성 계약을 꾸미거나 새 TTS로 보충하지 않았다.
- 상세 이미지·오디오·준비 상태는 `docs/AIR_MOTION_007_SOURCE_ASSET_REVIEW.md` 및 `output/air-motion-007-source-prep-20261204/candidates/manifest.json`에 기록한다.

현재는 해당 후보의 사용자 검토 단계다. 실제 작품 native MP4·15분 장편·전체 출시 QA를 완료했다고 변경하지 않는다. 유료 API·운영 변경 없이 진행했다.

## 21. MOTION-007R 조건부 허가에 따른 실제 캐릭터 시험

후속 CTO 지시로 fb2ce055 추출 원화/입눈 patch/머리·어깨 mask/고정점의 **로컬 기술 시험 사용**을 허가받았다. 기존 AIR Worker와 공통 Core로10초1080p24 MP45종(A눈/B입3포즈/C머리/D어깨/E복합)을 실제 제작·디코딩했다. 최초 머리 내부의 밝은 틈을 시각 검토에서 발견해 복원판 보완 후 새 final 경로로 재제작했고 원본/최초 출력은 보존했다.

사용자가 원음에 대사 없이 호흡·효과음만 있다고 확인했다. B/E는 명시적3포즈 전환이며 실제 립싱크 성공으로 기록하지 않는다. 혼합 음량을 입에 연결하거나 대사 시간표를 꾸미지 않았다.

최종 경로는 `output/air-motion-007r-20261204/final/`, 상세 결과는 `docs/AIR_MOTION_007R_IMPLEMENTATION_REPORT.md`다. 기존 실패3건·어린이 만화·15분 장편 및 MOTION-007 전체 완료 판정은 미완료/보류 상태를 유지한다. 이번 허가는 실제 작품 품질/운영 자산 승인이 아니다.
