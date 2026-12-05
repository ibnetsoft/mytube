# AIR-MOTION-INTEGRATION-001 제품 연결 구현 보고

작성: 2026-12-05 KST. Repository `ibnetsoft/mytube`, branch `codex/air-motion-phase1`. 시작 HEAD `e30d6d5a6d7a6bfb00c892deec12e3c466851c9a`. 구현 커밋 **`e87f9bbc9fff0814e0d3e19708e3755ef5cbf5bc`**. 문서 포함 최종 HEAD는 `output/air-motion-integration-001-20261205/commit-evidence.json`에 기록한다.

**판정: 실제 제품 편집기·API·기존 Worker·결과 연결 코드 구현 및 격리 컴포넌트/API 통합 시험 PASS. 전체 STD 인증 웹 UI·실제 로컬 Supabase DB/Auth 시험은 NOT_RUN/BLOCKED이며 사용자 파일럿 전체 성공이나 운영 출시 승인으로 처리하지 않는다.** 운영 기본 AE, 정책 및 production native OFF를 유지한다.

## 1. 기존 연결 누락 원인

활성 `auth-web/app/std/page.tsx`는 `StdSceneAeEditor`를 사용하지만 native 준비 route를 호출하지 않았다. 기존 별도 Motion Studio의 제작 방식 선택은 이 활성 씬 편집기에 연결되지 않았다. 기존 `/air-motion` POST는 freeze/admission만 수행했고 local bundle/Worker 제출, 진행·취소, 결과 byte 검증 및 씬 영상 적용까지 이어지지 않았다. PSD freezer에는 AE 전용 preparation 조건이 있었고, 설치 Worker0.0.8.7의 local 제출은 precompiled reviewed Plan을 중앙 admission 없이 받지 않는 기존 보호 규칙이 있다.

새 편집기·새 queue·새 엔진 대신 이 누락만 기존 계약에 연결했다. 기존 legacy POST와 AE 경로를 유지했다.

## 2. 실제 변경 파일

모두 `C:/Projects/air-motion-phase1/` 기준이다.

| 파일 | 변경 |
|---|---|
| `auth-web/components/StdSceneAeEditor.tsx` | 기존 편집기 내 AE/native 선택, 준비·제작·진행·취소·명시적 재시도·기존 player 재생·명시적 결과 적용. 사용자/프로젝트 전환 시 요청·blob 격리 |
| `auth-web/app/std/page.tsx` | 적용 결과를 기존 assets/scenes 상태에 합침. 기존 원화·AE 자산 보존 |
| `auth-web/app/api/std/projects/[projectId]/air-motion/route.ts` | 기존 준비 POST 보존, 실제 scene action GET/POST 및 인증 영상 응답. 클라이언트 Plan/receipt/PCM 주입 거부 |
| `auth-web/lib/stdAirMotionScene.ts` | 기존 freeze/recording/Plan/admission을 묶는 제품 서비스. 소유권·잠금·capability·dedup·취소·receipt·CAS 적용 |
| `auth-web/lib/stdAirMotionLocal.ts` | 기존 설치 runtime 검증/DPAPI Local API/compile bundle/실제 output SHA 연결. 프로젝트별 로컬 파일 격리 및 cache 소유권 복구 |
| `auth-web/lib/stdMotionAutomation.ts` | 선택된 native PSD에 한해 정확한 source-bound layer handoff를 받는 선택 인자. AE 기본 검증 유지 |
| `auth-web/lib/stdSceneMedia.ts` | 명시적으로 연결된 native 결과 선택 및 실제 원화/PSD SHA 확인. 결과를 새 원화로 재선택하지 않음 |
| `auth-web/lib/stdSceneVideo.ts` | 미적용 native 영상과 production의 격리 native 영상은 일반 씬 영상 선택에서 제외 |
| `auth-web/app/api/std/projects/[projectId]/assets/file/route.ts` | 기존 인증 자산 로더에서 검증된 local MP4 응답 재사용 |
| `auth-web/tests/std-air-motion-integration.cjs`, `std-air-motion-local.cjs` | 신규 33건 제품/로컬 보안·복구·준비·결과 회귀 |
| `auth-web/tests/std-air-motion-test-support.cjs`, `std-air-motion-route-support.cjs` | 격리 memory DB/Auth adapter. 실제 route/service·freezer는 실행 |
| `auth-web/tests/std-air-motion-dialogue-fixture.cjs` | 기존 실제 R4 자산을 시험용 프로젝트 공간에 내보냄. 원본 수정·운영 승인 없음 |
| `auth-web/tests/air-motion-worker-api.cjs` | 새 backend 격리 조건에 맞춰 시험 환경만 local로 명시. 기존 401/404/읽기 횟수 assertion 유지 |
| `auth-web/tests/load-ts-module.cjs` | 정적 CJS runtime 로더를 실제 Node require로 검증 |
| `scripts/air_motion_integration_001.cjs`, `scripts/air_motion_integration_001_lifecycle.cjs` | 기존 컴포넌트/API/실제 Worker의 재현 가능한 통합·취소·재시도 시험 |

새 npm/Python 의존성, DB migration, Worker 제품 수정 및 설치 파일 변경은 없다.

## 3. 기존 STD 씬 편집기와 설정 연결

native 선택은 non-production loopback 브라우저에서 서버가 격리 capability를 허용할 때만 노출한다. 기본 AE와 기존 작업 요청 동작은 유지한다. 제작 방식은 씬별 요청 선택이며 운영 기본값을 저장하지 않는다. 효과 값은 기존 `scene_effect_directions`, 저장 motion/camera/layer 설정, 선택된 region plan 및 ambient/state 계약 한 곳에서 읽는다. 새로운 효과 설정 사본을 만들지 않았다.

사용자가 선택하지 않은 blink 등은 Plan에 추가하지 않는다. 준비·대기·렌더링·영상 검증·완료·실패·취소 상태를 같은 편집기에 표시한다. 버튼 연속 클릭은 ref와 busy 상태로 억제하고 서버/Worker에서도 deterministic identity로 중복 작업을 막는다. 인증/프로젝트가 바뀐 늦은 응답과 blob을 폐기한다.

## 4. 준비 자산과 효과별 연결

| 효과 | 실제 연결 및 검증 | 이번 실제 작품 시험 |
|---|---|---|
| 저장 대사 입 | 기존 scene recording/화자·원화 검증, 준비된 opacity HOLD 3포즈 | 서진·도겸 203프레임 실제 MP4 PASS |
| 눈/표정 | 기존 editor face cue·expression window 및 source-bound PNG/receipt→기존 prepared adapter | 기존 Node 회귀 PASS. 이 대사 시험에서는 미선택, 자동 추가 없음 |
| 머리카락/옷감 | 기존 enabled region_motion_plan·승인 layer package·mask/clean plate·고정점→기존 region operation | 계약/근본 검증 회귀 PASS. 선택된 영역의 handoff 누락은 구체적409, 조용한 생략 금지 |
| GIF/환경 반복 | 기존 frozen loop/분해 PNG/SHA/ROI/프레임 기간과 전역 clock | 기존 Node/Python 회귀 PASS. 신규 작품 시험은 해당 선택 없음 |
| 카메라 | 기존 저장 editor pose만 기존 선형 key 계약의 cosine 표본 25개로 변환 | 선택 없음은 고정 유지, 명시적 선택 변환 단위 검사 PASS |
| PSD/패럴랙스 | 기존 ag-psd/Canvas layer 계약, source·cut과 일치하는 기존 prepared bindings만 허용 | 기존 Core/region 회귀 및 native/AE gate 검사 PASS. 승인된 실제 복합 PSD 작품 자산 시험 NOT_RUN |

원화·저장 음성 파일은 프로젝트 ID SHA namespace 내부에 미리 내보낸 로컬 사본만 사용한다. 원본 SHA·prepared PNG SHA·PCM SHA를 실제 bytes와 비교한다. 파일 누락 시 정확한 asset/준비 방법을409 `preparation_required`로 돌려준다. 기존 preparation Worker 및 handoff 계약을 소비하며 자동 유료 생성·TTS·새 승인 receipt 생성은 하지 않는다. HTTP409의 전체 확정 음성 충돌·화자·원화 불일치 보호를 유지한다. 준비 자산이 부족한 일반 씬은 제작 성공으로 표시하지 않는다.

## 5. Motion Plan 생성과 0.0.8.7 호환성

서버가 기존 requester 인증과 프로젝트 소유권, 씬 편집 잠금, 저장 녹음/row_timeline/scene_clocks를 검사한다. approved 프로젝트 변경을 막고 review_requested 재편집은 기존 completed-delivery RPC 조건을 재사용한다. 기존 `freezeMotionCuts`→`connectPreparedMotion`→`compileFrozenMotionPlan`의 canonical validation, `air_motion_plan/v1`과 `scene_editor_recording/v1`, project/scene/cut ID·source/audio/PCM SHA·정수 Frame Ledger를 유지한다.

client POST는 scene/action만 받는다. prepared PNG의 좌표/화자/시간/원화 receipt를 서버에서 검증하고 `technical-fixture-only` Plan은 사용자 제작 경로에서 거부한다. PSD의 AE preparation을 무조건 제거하지 않고, 해당 source ID/SHA/cut을 검증한 native layer handoff에만 다른 경로를 적용한다. 기존 compiler의 bounds/qualification/face-layer/occlusion 검사는 유지한다. PSB와 미지원 효과·sound/overlay 조합은 명시적으로 거부한다.

발견한 실제 시간 결함도 최소 수정했다. 406000/48000의 부동소수 표현을 그대로 ceil하면203이 아닌204프레임이 될 수 있었다. 정확한48k sample/24fps 경계에서만 표현 spill을 ULP 수준으로 정규화하고 PCM lower bound를 유지한다. 실제 한 sample이 추가된48001sample은25프레임으로 올리는 negative 검사도 유지한다. 원음 샘플/대사 gap/기존 Core 시간 계약은 바꾸지 않았다.

## 6. Worker 전달·인증·queue·취소

production OFF + 명시적 isolated backend flag + loopback DB 주소 + TEST-ONLY 0.0.8.7 marker/역할/포트 검증을 모두 통과해야 한다. 운영 DB 주소는 인증 I/O보다 먼저 거부한다. 기존 package-relative runtime SHA 검증을 재사용한다. DPAPI 토큰은 서버 메모리에만 사용하고 client/Plan/로그/검토 ZIP에 넣지 않는다.

설치 Worker가 기존 frozen adapter로 재컴파일하도록 bundle에 `compile`과 `preparationRecords`를 넣는다. precompiled Plan/serverAdmitted 표식을 위조하지 않는다. 기존 `/jobs/submit`→claim→render_air_motion→receipt를 사용한다. 중앙/운영 queue 등록은0건이다.

project/scene/Plan/bundle 기반 동일 job intent와 Worker deterministic job identity를 재사용한다. 제출 응답 유실도 같은 intent로 회복한다. 취소/실패 후에만 명시적 retry_of로 새 입력 identity를 만들며 재시도 버튼 반복은 작업을 추가하지 않는다. 취소 전에 Worker의 프로젝트/Plan/bundle 연결을 먼저 확인하므로 다른 프로젝트 작업으로 ID를 바꿔도 취소되지 않는다.

cache-build mutex는 queue가 아니며 살아 있는 소유자를 침범하지 않는다. dead PID 확인 후 자기 cache lock만 회복한다. 원음/PCM/bundle cache 변조는 SHA로 차단한다. runtime 로더의 동적 createRequire가 Next 번들에서 `(void 0)(...)`로 바뀌던 실제 build 문제를 정적 기존 CJS 참조로 고쳤다.

## 7. 결과 영상 등록·적용·재생

Worker COMPLETED만으로 완료 자산을 만들지 않는다. 기존 output contract, project/Plan/source/cut/PCM, actual job identity, 전체 decode/sync와 실제 MP4 byte SHA를 검증한다. 격리 output 내부 realpath와 크기 상한도 확인한다. 기존 std_project_assets에 별도 `air_motion_scene_video`를 등록하며 quality는 pending이다. 승인 영상/원화를 덮어쓰지 않는다.

사용자가 별도로 결과 적용을 선택해야 scene.metadata.air_motion_result가 저장된다. 설정/source fingerprint 변경은409, updated_at CAS 충돌도409다. 기존 assets/file 권한 경로와 loadScenePreviewVideo/player를 재사용한다. 일반 씬 영상 선택에도 적용된 결과만 반영한다. source 선택 함수가 원화/PSD SHA를 다시 검사하며 production에서는 격리 결과를 사용하지 않는다. 기존 씬 영상 선택·assets/file 다운로드·player 입력 계층까지 확인했다. local 결과를 운영 GCS로 업로드하거나 중앙 제작 queue에 넘기지 않았다. 전체 프로젝트 최종 합성 및 운영 AE/GCS 입력 경로에서의 실제 재사용 실행은 NOT_RUN이며 이를 자동 지원/출시 성공으로 주장하지 않는다.

## 8. 실제 통합 MP4 및 음성 검증

증거 루트: `C:/Projects/air-motion-phase1/output/air-motion-integration-001-20261205/`.

- 최초 실제 생성: `component-api-worker-v3/scene8-editor-native-24fps.mp4`.
- 최종 컴포넌트/API 재검증: `component-storage-recovered-final/scene8-editor-native-24fps.mp4`.
- 실제 렌더링 중 취소 후 명시적 재시도: `api-worker-lifecycle-v2/scene8-retried-native-24fps.mp4`.
- 공통 출력 SHA256: `15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635`.
- 1920×1080,24/1 CFR,203프레임,8.458333초,실제 h264_nvenc,PCM406000sample/48kHz. 음성 presentation 길이8.458333초,오프셋0sample. 영상 box timescale24000/각1000ticks. AAC sample duration/최종화는 기존 decoder 검증 유지.
- 실제 렌더 취소 시 부분 output 제거 확인, retry는 별도 Worker job 완료, 반복 retry가 세 번째 작업을 만들지 않음. 취소 job `6a51f6cd-9ece-5819-b5dd-02915b251e86`,완료 retry `d9e46932-8bb9-5d34-b78a-7b8c279ad7a8`.
- 최종 UI 재검증은 최초 Worker job `1913d627-b9d0-59d7-8d4a-dd3435ec4190`/Plan `e2995eaa10b32731fae924d420d793929c06f4e6ab24abeff7e2adc3f7261b8a`의 기존 완료 출력을 재사용했다. 새 인코딩/성능 측정으로 세지 않는다.

`decoded-dialogue/dialogue-qa.json`: 실제203프레임 전체 디코딩, 서진 closed126/half60/open17,도겸 closed138/half53/open12. pose 오류0,비발화/무음 구간의 열린 입0. decoded mouth ROI 최대MAE 각각2.753/2.304(<5). 원래 MP3에서 보존한 대사 PCM은 bit-identical,실제 발화 gap 추정8000sample=0.1667초(약4프레임,추정해상도10ms)이다. head/tail correlation과 오프셋 검증 PASS. 기존 R4 자동 검사 코드를 재사용했다. 최종 MP4는 동일 SHA이므로 이 검증 결과가 적용된다.

`decoded-dialogue/decoded-dialogue-review.jpg` 실제 프레임을 직접 확인했다. 표본에서 캐릭터/얼굴 위치를 보존하면서 화자별 입 전환이 보인다. 모든 표본·움직임의 미학적 자연스러움, 반열림 입술/alpha/이중 윤곽, 실제 청취 승인은 사용자 PENDING이다. amplitude HOLD 3포즈이며 정밀 음소 립싱크가 아니다.

시험 exporter는 기존 R4 실제 decoded QA와 현재 PNG/저장 excerpt 시간표의 정확한 SHA에 준비 handoff를 기술적으로 rebind한다. 기존 receipt를 운영 승인으로 승격하거나 브라우저에서 receipt를 만들지 않는다. 기존 프로젝트 원본 JSON·원화·대사·MP4는 보존한다. 어린이 만화 승인 자산 및 실제 PSD 복합 작품 시험은 새로 생성하지 않았다.

## 9. 회귀 결과와 미실행 범위

| 검사 | 결과/근거 |
|---|---|
| 기존 Node277 + 신규33 | 310 PASS,FAIL/SKIP/canceled0. `node-regression-closeout.tap`,기존277 title 전부 포함 |
| 필수 Python | collected/executed34,PASS34,FAIL/SKIP/collection error0. `required-python-final-utf8/pytest-results.json` |
| TypeScript | PASS(exit0). 최종 동일 제품 소스 C: 시험 사본의 `typecheck-final-identical-source.log` |
| production build | PASS(exit0). 같은 제품 소스/동일 드라이브 시험 사본·webpack disk cache OFF에서 `web-build-final-identical-source.log`. 기존 checkout의 초기 build PASS 이후 저장 공간/다른 드라이브 실패 로그도 보존. STD 서버 실행0회 |
| 실제 편집기 컴포넌트/API | PASS. renderer 기본 AE,준비검사,빠른2회클릭당 POST1,작업1,실제 player 재생,명시적 적용,기존 자산 로더 확인 |
| 실제 Worker 취소/재시도 | PASS. 실제 RENDERING 프레임 진행 후 취소·부분출력 제거·retry완료·중복 방지 |
| 인증/권한/SHA/HTTP409 | PASS. 미인증401,다른 owner404,원격backend409beforeDB,clientreceipt400,missing409,전체음성충돌/화자/원화/SHA/출력증거불일치/다른project취소 거부 |
| 기존 AE/STD·PRO | 관련277 Node/필수34 Python 계약 회귀 PASS. 새 모델/권한/토큰/정책 변경 없음. AE 실행·실운영 제작 시험은 수행 안 함 |
| CPU fallback | 기존 closeout 실제 MP4 및 필수Python 근거 재사용. Worker/encoder 변경이 없어 실제 새 CPU 영상을 불필요하게 재제작하지 않음 |
| 전체 Python164 잔여 | 기존 판정표 재사용,전체 suite 미재실행. 이번 연결의 원인으로 확인된 추가 실패 없음. 출시 허용 판단은 CTO에 유지 |
| 실제 STD 웹 UI/실제 Supabase | NOT_RUN/BLOCKED. 전체 페이지·실인증·실DB 트랜잭션을 실행한 것으로 주장하지 않음 |

초기 실패/복구 로그도 보존했다. 준비 API의 새 격리 gate 조건에서 기존 검사환경의 설정이 없어409가 나온 문제는 local 조건 명시만 수정했고 원래401/404/asset읽기 assertion을 유지했다. 초기 frame204 문제는 제품 코드로 수정했다. 컴포넌트 harness 초기 charset 누락·잘못된 legacy speaker 필드 변이도 바로잡았으며 canonical editor_speaker 변이로 실제409를 검증했다. 테스트 삭제·assertion 약화·새 skip/xfail은 없다.

## 10. STD UI 제한 및 시험의 실체

브라우저 시험은 기존 React 편집기 컴포넌트를 실제 실행하고 Playwright의 인프로세스 요청 interception으로 실제 제품 route/service에 전달했다. DB/Auth만 memory adapter이며 Worker와 렌더링/MP4/receipt는 실제다. 임의 통과 server/가짜 receipt/fixture Plan으로 권한 검증을 대체하지 않았다. 실제 Supabase 인증 SDK와 DB 제약/트랜잭션/실행 페이지 전체 검증은 별도로 필요하다.

거절된 STD 서버 명령·안내 문서 저장을 반복하거나 다른 포트/서버로 우회하지 않았다. 차단 사유 UNKNOWN. 웹 build와 허용된 컴포넌트/API 검사 성공을 전체 STD 웹 UI 성공으로 표시하지 않는다.

## 11. 환경 오류와 보존

C:와 D:의 저장 공간 소진으로 후속 build/component 실행 일부가 중단됐다. 실패 로그를 지우지 않았다. 생성 build 출력은 D:의 전용 폴더로 이동했고 source 코드는 C:에 유지한다. 이 과정에서 시험 snapshot의 dependency junction을 따라 일부 공용 npm 파일이 이동된 실수가 있었다. 즉시 복사 복구했다. 이동 사본885개와 원래 위치의 SHA가 일치하고, 중단 중 빈 사본1개는 원래 정상 `_sha2.js`4588byte를 보존했다. 기존 파일 덮어쓰기 없이 원래 경로를 복구한 근거는 `dependency-recovery.json`이다.

임시 복사본 정리/남은 로그 병합 명령은 자동 승인 검토에서 거절됐다. 구체적 사유 UNKNOWN. 해당 삭제/이동을 재시도하지 않았고 자료는 그대로 보존한다. 허용된 비파괴적 사본 보존으로 주요 증거를 원래 output 경로에서도 읽을 수 있다. D: 임시 사본은 새 배포물/의존성이 아니다.

기존20개 미추적 검토 파일 SHA,local main `e92e4e332031e78a53264bd69ce015dd64eac2e9`,원본 자산/영상/15분자료,설치0.0.8.7을 보존했다. 신규 설치파일·Worker 버전 변경0,paid API/TTS/AfterFX/aerender0,운영DB/queue/배포/push/merge0이다. 새 performance 최적화·15분 재렌더를 하지 않았다.

## 12. 남은 출시 차단 및 사용자 확인

- 실제 전체 STD 인증 UI와 실제 격리 DB/Auth 검증. 기존 실행 제한은 UNKNOWN/BLOCKED로 유지한다.
- 실제 작품의 사용자 시각/청취 품질 승인. 어린이 만화의 같은 source에 연결된 승인 원화·저장 대사/화자·mouth/blink/expression patch·mask/GIF가 필요하다.
- PSD/복합효과는 준비된 handoff/bindings와 실제 승인 작품 자산의 호환성 검증이 필요하다. 자료 부족을 조용한 효과 생략으로 처리하지 않는다.
- 기존 Python164의 CTO 출시 판정,배포 라이선스/재배포 권한,정식 운영 성능 예외는 기존 상태 그대로다. 이번 코드로 독자 해제하지 않는다.
- 저장 공간 확보와 생성된 시험 cache/사본 정리는 사용자 환경 관리가 필요하다. 정상 원본/의존성은 복구했고 제품 실패로 숨기지 않는다.

내부 격리 시험 연결 구현의 완료와 정식 출시 승인·전체 실제 사용자 파일럿 완료는 구분한다. 운영 출시 및 MOTION-008B는 진행하지 않는다.

## 13. 커밋·diff·롤백

관련 제품/테스트/재현 runner18파일은 `e87f9bbc9fff0814e0d3e19708e3755ef5cbf5bc`로 로컬 커밋했고 이 보고서는 별도 문서 커밋으로 기록한다. 최종 SHA/검사 상태는 `output/air-motion-integration-001-20261205/commit-evidence.json`에 기록한다. 전체 binary diff는 `docs/AIR_MOTION_INTEGRATION_001.diff`,검토 ZIP에는 보고서·diff·핵심 로그·actual MP4·decoded 검토 이미지를 넣는다. DPAPI 토큰/운영 환경파일/브라우저 인증정보/전체 Worker 설치파일은 포함하지 않는다.

롤백은 새 미커밋 작업을 먼저 보존하고 이번 문서 및 구현 커밋만 역순 `git revert`한다. main reset/clean/강제 push/임의 merge를 사용하지 않는다. 설치 Worker는 변경하지 않아 설치 롤백은 필요 없다. 새 video/job 자산은 격리 memory DB 및 local Worker 시험 데이터이며 운영 DB 되돌리기 작업은 없다. 생성된 cache와 자료 정리는 이번 거절을 우회하여 수행하지 않는다.

추가 환경 설명: 생성 `.next`를 다른 드라이브로 이동한 뒤 ESM 외부 모듈 탐색과 Next의 Windows client entry 경로 문제가 발생했다. 원래 제품 config를 수정하지 않고 같은 C: 드라이브의 별도 `output/air-motion-integration-001-20261205/web-source-qa`에서 현재1303개 소스의 byte/SHA가 동일한 시험 사본을 준비했다. 저장 공간을 위해 그 사본에서만 webpack disk cache를 OFF했다. 컴파일·타입·page generation 검사는 끄지 않았다. 최종 build 로그는 `web-build-final-identical-source.log`,환경 차이는 `web-build-final-environment.json`에 기록한다. 이 사본은 중복 제품 편집기나 배포물이 아니다. 원래 checkout의 생성 `.next`는 D: 전용 시험 폴더를 가리키므로 이후 환경 정리가 필요하다. 실패한 다른 드라이브 build 로그도 보존한다.
