# AIR-MOTION-PRODUCTION-BRIDGE-001 구현 보고

작성: 2026-12-06 KST. 저장소 `ibnetsoft/mytube`, 작업 브랜치 `codex/air-motion-phase1`.
기준 HEAD: `d1057b12d2001f1676be5d1744a0edd1bee62166`. **제품 구현 커밋: `be4135a2a82153c34c3da344b4335b9370f61f7f`; 준비 lease 호환성 수정: `70f8eb17d5b4cf2da71727193bcafd110063ad60`**.
문서 포함 최종 HEAD는 `D:/AIR-Motion-Production-Bridge-001-20261206/commit-evidence.json` 및 완료 메시지에 기록한다.

**운영 계약을 사용하는 Native 전달 제품 코드를 구현하고 격리 API→실제 기존 Worker→실제 MP4→receipt→씬 적용→브라우저 재생을 검증했다. 운영 활성화·정식 출시·MOTION-008B는 승인하지 않았고 실행하지 않았다.** 실제 PostgreSQL/Supabase Auth/Storage/GCS 서비스와 설치 패키지의 검증은 별도 미실행 항목이다. 이 보고서는 RC-001 재제출이 아니다.

## 1. 디스크 및 보존

시작 시 실제 여유 공간: C: **47.68GiB**, D: **33.50GiB**. 충분한 공간을 확인한 뒤 개발했다. 대형 시험 데이터·MP4·격리 소스·빌드·증거는 `D:/AIR-Motion-Production-Bridge-001-20261206/`에 저장했다.

local main `e92e4e332031e78a53264bd69ce015dd64eac2e9`과 기존22개 미추적 검토 파일의 SHA를 보존했다. 원본 이미지·저장 음성·패치는 읽고 새 시험 폴더에 복사했으며 원본을 덮어쓰지 않았다. 기존 설치0.0.8.7/운영 Worker를 교체하지 않았다. 과거 거절된 임시 사본 삭제·STD 서버 실행·관련 안내 저장을 반복하거나 다른 방식으로 우회하지 않았다.

## 2. 기존 누락과 실제 연결

기존 STD API는 `stdAirMotionLocal`의 Windows 경로·DPAPI·Local API에 의존했고 production에서 차단됐다. 중앙 queue/Worker/lease/receipt의 기존 구현을 실제 STD 제작 서비스와 연결했다.

흐름:

`기존 StdSceneAeEditor → 기존 /api/std/projects/[projectId]/air-motion → requireStdUser + 프로젝트 소유권 → 기존 freezeMotionCuts / scene_editor_recording/v1 → 공통 Motion Plan 재컴파일 → private 입력 bundle → 기존 remote_render_queue → 기존 claim_worker_render_job → 기존 render_worker → Canvas/Chromium + FFmpeg → 실제 MP4/음성 전수 검증 → lease별 private 업로드 → 기존 완료 RPC + receipt → GCS archive SHA 확인 → 명시적 씬 적용 → 기존 씬 재생`.

새 queue/table/독립 Worker/편집기/애니메이션 엔진은 만들지 않았다. 기존 AE 경로와 기존 Worker 역할을 유지한다. `air_motion_plan/v1`, `scene_editor_recording/v1`, `air_motion_job/v1`, `air_motion_output/v1`을 재사용하며 job bundle에 scoped Storage 참조만 추가했다. 원화·화자·cut·PCM·정수 frame ledger 검증과 기존 HTTP409를 유지했다.

## 3. 변경 파일과 재사용

제품/검사/재현 스크립트 총28파일:

- `auth-web/app/api/std/projects/[projectId]/air-motion/route.ts`
- `auth-web/app/api/std/projects/[projectId]/assets/file/route.ts`
- `auth-web/app/api/worker-central/jobs/[jobId]/complete/route.ts`
- `auth-web/app/api/worker-central/jobs/[jobId]/motion-transfer/route.ts`
- `auth-web/app/api/worker-central/jobs/[jobId]/progress/route.ts`
- `auth-web/app/api/worker-central/jobs/[jobId]/renew/route.ts`
- `auth-web/app/api/worker-central/jobs/claim/route.ts`
- `auth-web/components/StdSceneAeEditor.tsx`
- `auth-web/lib/airMotionWorker.ts`
- `auth-web/lib/stdAirMotionCentral.ts`
- `auth-web/lib/stdAirMotionScene.ts`
- `auth-web/lib/stdRenderQueue.ts`
- `auth-web/lib/stdSceneMedia.ts`
- `auth-web/lib/stdStoredZip.ts`
- `auth-web/lib/workerAuth.ts`
- `auth-web/tests/std-air-motion-central-support.cjs`
- `auth-web/tests/std-air-motion-central.cjs`
- `auth-web/tests/std-air-motion-dialogue-fixture.cjs`
- `scripts/air_motion_production_bridge_001.cjs`
- `scripts/air_motion_production_bridge_001.py`
- `tests/test_air_motion_central.py`
- `tests/test_music_hermes_admin_api.py`
- `tests/test_notion_learning_sync.py`
- `tests/test_worker_tts_speed_propagation.py`
- `worker/air_motion_native.py`
- `worker/air_motion_transport.py`
- `worker/central_client.py`
- `worker/render_worker.py`

| 부분 | 실제 구현 |
|---|---|
| STD API/편집기 | 기존 renderer 선택과 버튼·poll·취소·적용을 사용. 서버 options가 허용할 때만 Native 표시. AE 기본값 유지 |
| `stdAirMotionCentral` | 소유 프로젝트의 기존 준비 자산을 Supabase 우선/GCS fallback으로 SHA 검증, WAV 또는 기존 source-bound PCM 정보 확인, bundle 생성·기존 큐 등록 |
| `stdStoredZip` | 기존 `stdRenderQueue`의 ZIP writer를 공유 모듈로 이동. 새 decoder/라이브러리 없음 |
| queue 등록 | 기존 자산 intent + `remote_render_queue` primary key를 재사용. 같은 요청은 같은 ID, 다른 요청은 씬 updated_at CAS/dispatch 참조로 활성 작업 충돌 차단 |
| Worker/API | 기존 opaque token·capability·job claim·lease·progress·renew·complete/fail·outbox를 재사용. 전송 API만 기존 중앙 job 경로에 추가 |
| 결과 | 실제 MP4 SHA·Plan/원화/cut/PCM/frame 수·Worker/lease를 검증. 기존 GCS final-render 저장 계약에 archive/readback 후 자산 등록 |
| 재생/복구 | 짧은 private URL로 직접 재생. 신규 Native 접수를 꺼도 검증된 GCS 씬 영상은 기존 소유권 확인 경로에서 재생 가능 |

서버는 Node/Chromium/FFmpeg를 실행하거나 Windows Local API 토큰을 해독하지 않는다. 서버 준비는 기존 이미지 metadata/PSD 처리와 제한된 WAV PCM 확인을 사용한다. MP3 등은 기존 Worker에서 준비한 원음 SHA·PCM SHA·48kHz sample count가 필요하다. 해당 준비 결과나 cloud 준비 파일이 없으면 구체적인 준비 필요 오류를 반환하며 유료 생성/TTS를 호출하지 않는다. 로컬 경로만 있는 준비 파일은 운영 전달에 사용할 수 없다.

## 4. 권한·자산·동시성 보호

- STD 인증과 `std_projects.employee_email` 소유권 확인 후 자산/작업을 읽는다. 클라이언트의 Plan·receipt·파일 경로·승인 입력은 받지 않는다.
- 서버 opt-in과 토큰에 승인된 `render_air_motion`/capability, Worker가 보고한 capability를 모두 요구한다. 잘못된 배열 형식도 기존 `render_video` claim을 멈추지 않도록 좁혀 처리한다. 기존 Worker의 권한을 자동으로 넓히지 않는다.
- `content-assets`의 비공개 설정과 기존 GCS archive 준비를 접수 전에 확인한다. 정책을 변경하지 않는다. source/준비 파일은 현재 프로젝트 경로 및 SHA를 검증한다. 변조된 Supabase 원본을 정상 GCS 파일로 숨기지 않는다.
- 입력은 SHA를 주소에 포함한 immutable bundle이다. 원화·눈/입/표정·mask 등의 기존 준비 계약과 검토 receipt를 compiler가 다시 검사한다. Worker는 원본 음성도 독립 디코딩하여 PCM 길이/SHA를 확인한다.
- 전송 URL은 정확한 Worker token/Worker ID/instance/활성 lease에만 발급한다. Worker token을 asset 서버나 Node/Chromium에 전달하지 않는다. storage origin은 설정된 HTTPS origin과 일치해야 하며 redirect를 따라가지 않는다. loopback HTTP는 명시적인 격리 시험에서만 사용했다.
- 출력 경로는 project/job/lease별이며 overwrite하지 않는다. signed upload 응답이 불명확하면 저장된 실제 byte SHA로 복구한다. 완료 RPC의 idempotency를 유지하고 잠깐 읽을 수 없는 저장소는 503으로 재시도한다.
- 원화 교체·동일 ID SHA 변조와 저장 음성/화자 시간표/관련 active audio 변경에 기존 MP4가 잘못 재사용되지 않도록 검증한다. 이미 승인된 원본·AE 영상은 삭제하지 않는다.

사용한 SDK 동작은 설치된 `@supabase/storage-js` 구현과 공식 문서를 확인했다. read URL은 코드에서60초로 제한한다. 공급자의 signed upload URL 수명은2시간이므로, 취소 이후 주소가 남아 있어도 이전 lease 파일 경로에만 쓰게 하고 현재 완료/자산 등록은 서버 lease 검증으로 차단한다. 운영의 실제 Storage/IAM 설정은 미검증 상태다. [signed upload 공식 문서](https://supabase.com/docs/reference/javascript/storage-from-createsigneduploadurl), [signed read 공식 문서](https://supabase.com/docs/reference/javascript/storage-from-createsignedurl).

## 5. 발견하여 수정한 결함

1. **Windows 로컬 전용 전달**: cloud 실행에서 Local API/개발 PC 경로를 요구하던 연결을 기존 중앙 queue + scoped Storage로 분리했다.
2. **실제 PostgreSQL lease 형식 불일치**: 중앙 API의 TIMESTAMPTZ는 ISO 문자열인데 Worker가 숫자 epoch를 기대했다. claim/renew 경계에서 timezone-aware epoch로 정규화한다. 같은 ISO 입력을 기준 d1057b12의 AST 함수로 실행하면 기존 float clock에서 ValueError, 수정 함수는 정상 숫자를 반환한다(`lease-baseline-proof.json`).
3. **잘못된 claim으로 Worker 종료**: native 초기 입력 검증도 소유 job의 FAILED/보고 경로에서 처리한다. Worker 프로세스가 중단되지 않는 negative regression을 추가했다.
4. **완료 등록 중 저장소 일시 오류**: 잘못된 receipt는409, 실제 저장 상태를 잠시 확인할 수 없으면503으로 구분해 완료 outbox 재시도가 사라지지 않도록 했다.
5. **stale 음성/시간표 결과와 읽기 경로**: 중앙 결과에 음성 연결 증명을 보관하고 변경된 음성을 기존 영상으로 우회하지 않는다. 접수 OFF 후에도 완료 영상은 기존 GCS reader에서 읽는다.
6. **실제 자산 저장 표현 호환성**: 기존 Supabase 참조·GCS 참조·GCS의 mirrored storage 필드·fallback을 처리하고, 경로 변경으로 얼굴 preparation fingerprint가 달라지면 기존 차단을 유지한다.

7. **완료 preparation의 내부 lease 유출/정상 제작 차단**: 기존 `worker/ae_speaker_coordinates.py`는 ready 기록에도 `metadata.worker_token`을 보존한다. 전송 보안 검증이 이를 거절하여 정상 제작이409가 되는 것을 실제 테스트로 재현했다. 원본 기록은 그대로 두고 선택된 원화/음성 외 보조 기록의 전송 사본에서만 해당 lease를 제외한다. 기존 `connectPreparedMotion` 재검증의 Plan 해시가 정확히 같아야 허용하며 기타 비밀값·서명 URL 차단은 유지한다. before 1 FAIL → 수정 후 중앙17 PASS, 전체338/결합354 PASS (`prep-lease-before.tap`, `prep-lease-after.tap`).

개발 중 검출한 시험 사본의 env example/migration 누락은 원본 파일을 그대로 복사해 수정했다. 해당 collection 오류 로그도 보존하며 최종164건 검사에서는0이다. 새 ZIP 파일의 EOF 빈 줄은 staged diff 검사에서 제거했고 TypeScript emitted JS가 동일함을 확인했다. 이 공백 수정으로 기능 검사를 불필요하게 반복하지 않았다(`format-equivalence-proof.json`).

## 6. 실제 MP4 및 재생 시험

| 시험 | 결과 및 파일 |
|---|---|
| 보존된 중앙 경로 NVENC | `D:/AIR-Motion-Production-Bridge-001-20261206/verified/scene8-central-native-24fps.mp4` |
| 실제 CPU fallback | `D:/AIR-Motion-Production-Bridge-001-20261206/cpu/scene8-central-native-24fps.mp4` |
| 렌더링 중 취소 | `D:/AIR-Motion-Production-Bridge-001-20261206/cancel/verification.json` — CANCELED, 완료 receipt 등록 없음 |
| 실제 브라우저 재생 | 최종 `verified/verification.json`, `private-result-playback.png` —1920×1080, 재생 진행/decoded frame 확인 |
| 디코딩 검토 프레임 | `verified/decoded-frame-96.png` — 실제 MP4의96번 frame, 원본 크기로 확인 |

최종 규격: **1920×1080, 24/1 CFR, 203프레임, 8.458333초**, 입력48kHz mono PCM/기존 저장 대사, MP4의 영상/음성 presentation 길이 일치·오프셋0. Worker가 전체 video decode와 전체 audio/말끝 correlation을 검증했다. NVENC `961,125`bytes, SHA256 **`15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635`**. NVENC output은 기존 R4 native 기준 영상과 byte SHA가 같으며 새 Worker 작업에서 실제203프레임을 합성했다. `reused_verified_output:false`와 render metrics를 별도 기록한다.

같은 요청을 반복해도 queue1건/완료1건이었다. 완료 응답503 손실 후 기존 outbox가 재등록했고 재렌더링하지 않았다. private storage는 별도 origin의 소유 시험 서버에서 실행했으며 브라우저가 실제 인증 API의307을 따라가 MP4를 받아 재생했다. asset 요청에 사용자/Worker Authorization이 전달되지 않는 검사도 통과했다.

CPU는 실제 NVENC device 오류를 격리 환경에서 주어 libx264 fallback/전체 decode를 확인했다. 그 실제 파일을 현재 API의 동일 Plan/queue identity에 다시 연결해 archive·씬 적용·private 재생을 확인했다(`CPU_RESULT_CURRENT_API.json`). 추가 CPU 영상을 다시 인코딩한 것으로 기록하지 않는다.

서진·도겸의 기존 저장 대사와 준비 PNG를 사용했다. 화면의 비발화자는 새로 움직이지 않는다. 이 샘플에서 선택하지 않은 blink/GIF/hair를 켜지 않았다. amplitude 기반3포즈이며 정밀 음소 모델이 아니다. source/음성 원본을 변경하지 않았다. 96번 디코딩 frame을 직접 보았으나 전체 시각·청취 품질 승인은 사용자 검수 대기로 유지한다. 기존15분 기술 영상은 다시 제작하지 않았다. 마지막 준비 lease 수정은 전송 사본 처리이며 Canvas·음성 시계·정상 입력의 렌더링 동작을 변경하지 않는다. 해당 수정 후17개 중앙 검사와 전체 Node/타입/빌드는 재검증했고, 이미 검증한 MP4를 불필요하게 재인코딩하지 않았다.

## 7. 검사 결과

| 범위 | 최종 결과 |
|---|---|
| 기존321 Node + 이번17 | **338 PASS**, FAIL/SKIP/cancel0. 기존321 title 누락0 |
| 최신 main 결합 사본 | **347 + root7 = 354 PASS**, FAIL/SKIP0 |
| 필수 Python34 + 신규6 + 경로 수정3 | **43 PASS**, FAIL/SKIP/collection/setup error0 |
| 기존 실패164 정확히 같은 ID | **3 PASS / 161 FAIL / 0 SKIP / collection/setup error0** |
| TypeScript | 현재/결합 사본 모두 PASS |
| production build | 현재/결합 사본 모두 PASS. 기존 lint-ignore 설정은 변경하지 않았으며 별도 lint PASS로 주장하지 않음 |
| 실제 Native MP4·receipt·씬 적용·재생 | 격리 production-contract API + 실제 Worker에서 PASS |
| 기존 STD/PRO/AE | 관련 소유권·잠금·submit/reopen·HTTP409·기존 제작 계약 회귀 PASS. 실제 After Effects 실행은 NOT_RUN |
| 전체 STD 로그인 UI | **BLOCKED/NOT_RUN**. 위 컴포넌트/API/영상 시험으로 대체 PASS 처리하지 않음 |
| 실제 cloud PostgreSQL/Storage/Auth/GCS IAM | **NOT_RUN**. Docker daemon도 가용하지 않았으며 운영 연결을 하지 않음 |
| 새로운 Worker 설치/업데이트 | NOT_RUN/설치 파일 변경 없음 |

검사 소스 사본은 C: 원본과 SHA로 대조했고 격리 next.config의 disk cache OFF 외 제품 검증을 끄지 않았다. 마지막 실행 전후 소스 hash 고정, EOF 형식 수정의 emitted JS 동일성, 실제 실행 argv를 보관했다. 빌드/타입 검사와 Node 시험이 실제로 실행되었으며 manifest만으로 PASS를 만들지 않았다.

## 8. 잔여 Python 실패 판정

기존 분류와 기준 비교 자료를 재사용하고 정확한164개 ID를 다시 실행했다. 해결3건은 `test_music_hermes_admin_api`, `test_notion_learning_sync`, `test_worker_tts_speed_propagation`의 현재 중앙 완료 route 참조다. assertion을 삭제/완화하지 않았으며 TTS route의 실제 재export도 추가 확인했다. 제품 TTS/PRO 모델 설정을 옛 테스트에 맞추지 않았다.

잔여 **161 = D150 / C9 / E2**. 모든 case의 기존 근거·기준 결과·이번 오류 및 원인을 `FAILURE_REVIEW.json`과 raw pytest JSON에 보존한다. old route/source 문자열·retired entrypoint/SQLite·fixture/mock 등 기존 그룹을 새로 무조건 허용하지 않는다. source가 이 bridge와 독립적인 maintenance 후보도 기존 주요 제작/보안/권한/데이터 안정성 영향의 최종 판단은 CTO에게 남긴다. **출시 제외 승인0건**이다.

전체 시스템2391건을 이번에 다시 수행한 것으로 보고하지 않는다. 이전 전체 실패 gate를 유지하며 이번164건/43건과 전체 통계를 합산해 가짜 전체 PASS 수를 만들지 않는다. 기존35건의 별도 검사 결과는 이전 증거를 유지한다.

## 9. 최신 원격 main

원격 조회/fetch 및 최종 확인은 **cdcb4c77c18f46e222d046b4b5d42bf8116fcec0**이다. 최신 원격 변경을 결합한 별도 소스 사본에서354건·타입·웹 빌드를 검증했다. `git merge-tree`는 현재 제품 커밋에서도 `auth-web/app/std/page.tsx`, `auth-web/components/StdSceneAeEditor.tsx` 두 파일 충돌을 보고한다. 사본은 기존 native callback과 원격 directionState 동기화/반환/초기화를 함께 보존한다. 실제 브랜치/main 병합은 수행하지 않았다.

기존 프로젝트/씬 identity·음성/Worker 계약·권한·PRO 설정·migration의 원격 변경 범위는 이전 비교 자료와 최신 tree를 함께 확인했다. RC 자료를 새 구현 결과로 다시 제출하지 않는다. 새 후보/검사 증거는 이 작업 폴더에 기록한다.

## 10. 설치·운영 준비와 남은 개발/시험

기존0.0.8.7 설치본은 보존했다. 실제 렌더링은 **이번 브랜치의 기존 render_worker 소스**를 전용 home에서 실행했다. 브라우저 재생 시험은 기존 시험 설치의 Chromium을 읽어서 사용했다. 소스 Worker 시험을 기존0.0.8.7 EXE의 신규 transport 지원 성공으로 바꾸어 기록하지 않는다.

기존0.0.8.7은 `supabase-scoped/v1` capability가 없어 새 중앙 작업을 claim하지 못하도록 보호한다. 업데이트된 Worker의 승인된 패키징·설치/복귀·다른 역할 호환성 재확인은 **실제 후속 엔지니어링/시험**이다. installer 버전/운영 Worker/auto-update를 바꾸지 않았다. 신규 라이브러리0이며 기존 라이선스/배포 승인 대기도 유지한다.

추후 승인된 staging에서 기존 RPC/migration 적용 상태, private Storage bucket/용량, GCS archive/IAM, 실제 Supabase 인증 및 TLS 전송을 검증해야 한다. 이 환경 검증을 사용자 시각 승인만 남은 것으로 숨기지 않는다. 운영 DB/queue를 사용해서 대신 검증하지 않았다.

## 11. 활성화 및 복귀 조건 — 계획만

서버와 Worker의 `AIR_MOTION_CENTRAL_ENABLED`는 기본 OFF다. 향후 별도 승인 후 기존 token 발급/역할 관리에서 Native job/capability를 승인하고, HTTPS 중앙 주소 및 `AIRWORKER_STORAGE_ORIGIN`, 기존 비공개 저장소와 runtime을 준비한다. 새 토큰·정책을 자동 발급하거나 운영에 설정하지 않았다. 개발 PC Node/Chrome/Python 경로를 운영 전송에 하드코딩하지 않았다.

기존 AE 기본값을 유지하고 승인된 제한 파일럿부터 실제 로그인→씬→제작→결과→재제작/취소를 확인한다. 장애 시 Native 신규 접수/claim을 중단하고 기존 AE와 검증된 완료 영상 reader를 유지한다. source/기존 결과와 outbox를 지우지 않는다. 현재는 운영에 쓴 내용이 없어 로컬 코드 복귀는 해당 제품 커밋의 revert로 가능하다. 미래 운영에 중앙 결과가 생긴 뒤에는 read-only GCS reader/호환성을 유지한 web/Worker 버전 쌍으로 복귀해야 하며 단순 전체 revert로 이미 만든 결과를 끊지 않는다. main reset/clean/강제 push를 수행하지 않는다.

## 12. 승인 및 출시 차단

- **완료:** 실제 중앙 전달 제품 소스, 권한·SHA·capability·lease·receipt·씬 적용/재생·취소/복구의 격리 검증.
- **후속 엔지니어링/시험:** 승인된 Worker 패키지와 실제 cloud DB/Storage/Auth/TLS staging, 운영 설치/복귀 검증.
- **실행 권한/사용자 검수:** 전체 STD 인증 UI는 과거 거절 사유UNKNOWN으로 BLOCKED; 실제 영상 시각/청취 승인 대기.
- **CTO/권리 검토:** 잔여161건 출시 영향, 기존 runtime/폰트/GPL 등 라이선스·보안 검토, 정식 성능 예외. 내부 파일럿11.20fps 허용을 정식 출시 승인으로 확대하지 않음.

코드로 확인한 bridge 결함은 수정했고 관련 검사는 통과했다. 실제 cloud와 전체 사용자 흐름의 미검증을 PASS로 위장하지 않았다. 운영 배포·기능 활성화·원격 push/merge·운영 DB/queue 등록·Worker 교체·MOTION-008B는 **0회**이며 계속 보류한다.

## 13. 검토 자료

- 이 보고서: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_PRODUCTION_BRIDGE_001_REPORT.md`
- 판정표: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_RELEASE_GATE_MATRIX.json`
- 전체 diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_PRODUCTION_BRIDGE_001.diff`
- 검토 ZIP/검사·실패 JSON·실제 MP4: `D:/AIR-Motion-Production-Bridge-001-20261206/`

`VALIDATION_SUMMARY.json`, `FAILURE_REVIEW.json`, `lease-baseline-proof.json`, `CPU_RESULT_CURRENT_API.json`, `verified/verification.json`, 최종 `*-leasefix.log` 및 이전 validated log, 소스/보존/커밋 manifest를 함께 제공한다. 영상과 소스의 실제 품질 승인·운영 릴리스 승인은 CTO/사용자가 별도로 결정한다.
