# AIR Motion MOTION-006 구현 및 격리 검증 보고서

2026-12-04 KST · `ibnetsoft/mytube` · `C:/Projects/air-motion-phase1` · `codex/air-motion-phase1`

시작 HEAD `6196be6a0d1fe4bab33e48596c0b3a02c7aa3d9e` · 구현 커밋 `9cdd55545302038af9f06ab75bc26b83e96f56c0`.

**기존 AIR Worker의 render_worker 안에 공통 Motion Core 실행·검증·전달을 통합했다. 10초·60초·5분 실제 MP4와 실제 프로세스 장애/취소 복구를 검증했다. 운영 연결을 활성화하지 않았다. 실제 무협 C/어린이 D는 같은 원화 SHA의 승인 준비 자산 묶음 부족으로 미실행이다.** 기술 fixture 성공은 작품 품질 합격이 아니다. 사용자 일정 목표 70→85%는 CTO 판단 대상으로 남기며 이번 결과만으로 전체 제품 85% 완성을 확정하지 않는다.

운영 DB/queue/policy·STD/PRO 토큰·PRO 모델·설치 파일·로컬 main은 변경하지 않았고 push/merge/배포는 하지 않았다. 별도 Worker 제품이나 신규 그래픽/물리/음성 엔진을 만들지 않았다.

## 1. 실제 변경 파일

소스·시험 27개:

- `auth-web/app/api/std/projects/[projectId]/air-motion/route.ts`
- `auth-web/app/api/worker-central/jobs/claim/route.ts`
- `auth-web/lib/airMotionWorker.ts`
- `auth-web/lib/workerAuth.ts`
- `auth-web/tests/air-motion-worker-api.cjs`
- `auth-web/tests/air-motion-worker.cjs`
- `scripts/air_motion_006_browser_check.cjs`
- `scripts/air_motion_006_bundle.py`
- `scripts/air_motion_006_central_test.py`
- `scripts/air_motion_006_faults.py`
- `scripts/air_motion_006_final_checks.py`
- `scripts/air_motion_006_local_test.py`
- `scripts/air_motion_006_metrics.py`
- `scripts/air_motion_006_one.py`
- `scripts/air_motion_006_prepare.cjs`
- `scripts/air_motion_headless.cjs`
- `scripts/air_motion_worker.cjs`
- `tests/test_air_motion_worker.py`
- `worker/air_motion_native.py`
- `worker/air_motion_output.py`
- `worker/air_motion_preparation.py`
- `worker/air_motion_process.py`
- `worker/central_client.py`
- `worker/job_store.py`
- `worker/local_api_app.py`
- `worker/manager.py`
- `worker/render_worker.py`

후속 문서 `docs/AIR_MOTION_006_IMPLEMENTATION_REPORT.md`와 생성 diff `docs/AIR_MOTION_006.diff`를 별도 보존한다. output의 JSON/로그/MP4는 기존 Git 제외 정책을 유지하며 CTO ZIP에 담는다. 기존 미추적 검토 문서 6개와 MOTION-005 산출물을 포함해 stage하지 않았다.

## 2. 기존 Worker 코드 재사용 및 큐 구분

| 기존 경로 | 역할과 이번 처리 |
| --- | --- |
| `local_media_supervisor.pending_roles/role_command` | 기존 scene AE/motion 준비·후처리 직렬 실행. native 역할/두 번째 native queue 등록을 추가하지 않음 |
| `motion_automation_worker.unseal/render_base`, `wuxia_scene_ae_job` | 기존 AE 렌더·검수와 원화/얼굴 준비 결과의 생산 경로. 렌더 실행은 그대로 보존; native에서 이 AE job을 다른 의미로 소비하지 않음 |
| `render_worker.run_forever/process_one_job` | 기존 Manager가 실행하는 render 역할 안에 **job_type으로 분기**. 기존 render_video→remote_render_service 경로는 유지 |
| `job_store.submit_job/claim_next_job/transition` | 기존 SQLite 원자 claim/상태/재시도 예산 사용. native 등록만 content identity로 중복 방지 |
| `central_client.register/claim_job/report_progress/renew_lease/complete_job/fail_job` | 기존 Worker Bearer 인증·중앙 lease·idempotency·응답 유실 outbox 사용 |
| `upload_adapter.LocalCopyUploadAdapter/GoogleDriveUploadAdapter`, `drive_adapter.download_input_package` | 로컬 격리 전달 및 기존 폴더 제한 Drive 입출력 재사용. Drive는 별도 지정된 격리 폴더만 허용 |
| `Manager._cancel_job` | 기존 역할/상태 파일 유지. native만 cooperative cancel flag 사용; 기존 AE/legacy 취소 처리 보존 |
| 공통 Core/Canvas/region/PSD | MOTION-005 구현을 그대로 import. 새 Python renderer나 GIF/PSD decoder 없음 |

scene/motion metadata queue는 **준비/연출/검수 자산**을 생산한다. central `remote_render_queue`의 lease 계열은 **최종 native 실행**을 맡는다. 같은 native 작업을 metadata AE queue와 central queue 양쪽에 등록하는 경로는 만들지 않았다. 기존 `wuxia_scene_ae`를 native로 재해석하지 않는다.

이번 로컬 경로: 기존 인증 local API `/jobs/submit` → native content identity → 같은 `job_store` → 기존 `render_worker` → `air_motion_native.process_job/execute` → 기존 Node/Chromium/Canvas/FFmpeg → 검증 → 기존 upload adapter → 기존 완료/outbox.

## 3. 실제 제작 자산 연결

### 구현

- `air_motion_preparation.export_existing`: 기존 full-canvas PNG/receipt의 실제 SHA·크기를 확인하고 준비 handoff를 내보낸다. `editor_face_motion.opacity_keys`, `ae_mouth.amplitude_cues/decode_scene_audio`를 재사용하며 확정 녹음의 기존 시간만 계산한다. 이미지 생성/새 TTS/새 음소 모델을 호출하지 않는다.
- PNG가 없거나 crop-only/다른 source이면 구체적인 PNG SHA/파일/준비 방법이 든 `preparation_required`를 반환한다. 표정 receipt, GIF 분해 PNG, 승인 region package와 M005 layer binding 파일의 SHA도 재사용한다. `state:prepared`는 입력 준비 상태이며 `output_approval:false`다.
- `airMotionWorker.connectPreparedMotion`: 같은 project/scene/cut의 `metadata.result.air_motion_prepared`를 연결한다. 현재 source SHA·frozen cue/좌표/대사·원본 음성 계약을 검증하고 기존 `compileFrozenMotionPlan`/`lipSyncPlan`을 사용한다. region은 현재 사용자가 enabled로 저장한 `region_motion_plan`의 geometry/timing과 같아야 하고, 실제 `region_layer_package` 승인/key/파일 role/SHA 증거를 다시 확인한다.
- 선택하지 않은 입·눈·표정은 기존 frozen adapter가 거부한다. 준비된 GIF가 있어도 frozen 선택에 없는 효과를 활성화하지 않는다. 미지원 효과/복합 AE preparation은 기존 명시적 거부를 유지한다.
- 새 `POST /api/std/projects/[projectId]/air-motion`은 **격리 전용 준비/admission API**다. 기존 STD 사용자 인증과 employee_email 소유권, 저장 recording v1/row_timeline/scene_clocks를 검증한다. `freezeMotionCuts`의 scene-scope 읽기 경로를 사용해 기존 음성을 재생성하지 않는다. 이 API는 어느 queue에도 쓰지 않고 검증된 job descriptor/Plan 또는 준비 필요 상태를 반환한다.
- 중앙에서 admission된 Plan은 인증된 central lease 컨텍스트에서만 reviewed_sources 컴파일 결과로 받을 수 있다. 로컬 임의 `preparationValidated:true`로 승격할 수 없다. standalone compiled fixture는 technical_fixture 자격만 허용한다. Worker는 canonical Plan/project/asset/PCM SHA를 실행 직전 다시 검사한다.

### 실제 작품 자산 부족과 준비 경로

`asset-status.json`에 이전 723개 bounded 후보 조사와 이번 실행 가능한 export/연결 경로를 기록했다. 운영 DB/storage를 조회하거나 새 원화/음성을 생성하지 않았다.

- **무협 3436 scene44**: `_dev/3436-scene44-hair/master-receipt.json`과 분리 PNG/기존 36frame·1.5초 결과가 있다. receipt의 source는 `b6a8468e834ca910d7902479759f31ff55a7cf83184ce5313150d29b5723f19c`이다. 별도 mouth PNG source는 `cbb4a81d03624837e5fde5c611d39c71e9e00d2a71eb7d15882fbbd9bcf66185`로 다르므로 결합하지 않았다. 같은 원화에 연결된 양눈/3입/옷 mask·clean plate/음성 row clock/GIF의 승인된 5–10초 묶음이 필요하다.
- **saved wuxia trial**: `output/motion2d-research/wuxia-trial/saved-assets-trial/manifest.json`은 D: 경로 background.png, mouth_closed/half/open.png, blink.png, hair.png를 가리키지만 해당 원본/로컬 대응 파일이 없다. manifest와 audio.bin만으로 제작 성공 처리하지 않았다.
- **어린이 작품**: 같은 승인 원화/기존 녹음/화자별 얼굴/표정/region 패키지를 확인하지 못했다. `comic-book-3197`은 다른 성인 서사 작품이며, recovery의 `*provisional-layer-package.psd`는 승인 PSD가 아니다. 어린이 프로젝트/씬 ID를 임의로 만들지 않았다.

사용자가 준비할 작업은 다음과 같다. 기존 승인 5–10초 scene ID/원화 SHA와 확정 저장 녹음을 선택하고, 해당 source의 준비 결과 `face-motion/.../layer.png` 및 기존 receipt를 찾는다. mouth crop만 있으면 기존 좌표/피부 경계의 full-canvas 준비와 검수가 필요하며, 다른 원화의 PNG를 재지정하지 않는다. 기존 region-layers 승인과 region-motion 선택에 같은 source·mask·clean plate·anchor/보호 영역을 연결하고, PSD는 M005 raw layer reference/raster/mask 증거를 내보낸다. `python worker/air_motion_preparation.py request.json handoff.json`으로 기존 파일만 검증/export하고 기존 자산 등록/검수 절차에 handoff를 저장한다. 그 뒤 격리 준비 API/Worker 입력 bundle에 연결한다.

AE 결과 receipt가 patch SHA를 기록해도 실제 PNG·mask·opacity 파일이 중앙 자산으로 저장됐다는 뜻은 아니다. 이번 exporter가 이 간극을 명시적으로 드러내고 연결하며, 없는 파일을 승인/생성으로 채우지 않는다. 모든 legacy AE PSD preparation을 자동 번역한 것은 아니다. 호환성이 입증되지 않은 AE 효과/레이어 조합은 계속 거부한다.

## 4. Capability와 작업 등록

- 새 실행 유형: **`render_air_motion`**. 기존 central render lease queue의 새 `job_type`이며 별도 서비스/큐 제품이 아니다.
- capability namespace `air_motion`, contract `air_motion_plan:v1`, renderer `air_worker_canvas_ffmpeg`.
- compiler: 0.1.0/0.2.0/0.3.0. Plan schema는 기존 `air_motion_plan/v1` 유지.
- features: still-camera, psd-raster-mask-camera-depth, source-state-schedule, prepared-ambient-png, prepared-mouth/blink/expression, psd-source-bound-layers, prepared-region-mesh, technical-fixture-only.
- 서버 claim은 **인증 token의 allowed_job_types/capability ∩ 실제 프로세스가 보고한 profile**로 좁힌다. body로 token 권한을 넓히지 않는다. 구형 render_video Worker/보고 capability 없는 프로세스는 새 유형을 받지 못한다.
- Worker도 Node·기존 TS runtime deps·Chrome·FFmpeg·FFprobe·numpy/scipy/PIL/imageio-ffmpeg가 준비되어야 native capability를 보고한다. 실행 직전 동일 contract/compiler/features/canonical hash를 검증한다.
- 코드상의 격리 flag와 loopback central URL 조건을 모두 요구한다. Next `NODE_ENV=production`에서는 flag를 줘도 native 준비/claim/완료 경로가 차단된다. 기존 alternative_engines_enabled:false는 그대로다.
- local API의 native submit은 project/Plan/bundle 해시에서 stable UUID를 만들고 실제 기존 SQLite primary key/원자 claim을 이용한다. 같은 입력 재등록·6개 thread 중복 claim 시험에서 한 작업만 실행됐다. 중복 insert 후 transaction rollback도 처리한다.

저장소 migration상 job_type은 TEXT이며 기존 metadata/result/idempotency RPC를 재사용하여 신규 DDL을 작성/적용하지 않았다. 실제 운영 schema drift/Postgres RPC는 이번에 조회/실행하지 않았다. 중앙 등록 준비 API는 descriptor만 반환하며 운영 queue enqueue를 구현·실행 경로로 활성화하지 않는다. 실제 서버 API 배포/운영 token의 새 유형 provision/설치 배포는 별도 CTO 승인 대상이다.

## 5. AIR Worker 실행 adapter

`air_motion_native.execute` 순서:

1. 기존 local/central claim과 현재 job/lease 권한 확인.
2. 기존 Drive 다운로드 또는 명시된 격리 input root의 bundle 사용. bundle SHA, archive path/중복/symlink/ADS/크기 검증.
3. source/PNG/음성 SHA 및 파일 연결 확인. 기존 저장 음성을 48k mono PCM으로 decode하고 예상 sample 수+1까지만 받아 과다/잘린 입력을 **거부**한다. 정상 음성을 잘라 통과시키지 않는다.
4. Node의 공통 compiler/canonical validation. canonical Plan·원화·PCM·project 연결 재확인.
5. 기존 Headless Chromium → 같은 Canvas → bounded HTTP RGBA bridge → NVENC/필요 시 CPU.
6. 기존 전체 확정 녹음/scene master PCM을 finite pad/trim하여 AAC 인코딩. 원래 말/속도/내부 pause/4frame dialogue-gap 정책을 새로 덮어쓰지 않는다.
7. FFprobe 전 프레임 decode, decoder error, CFR/sample box duration, audio presentation 길이, PCM 상관/마지막 발화 검사.
8. native receipt/checkpoint 저장 → 기존 upload adapter → 완료/ack outbox.

확정 master 음성의 PCM/AAC 처리를 연결한 것이다. 기존 frozen `sounds`/미지원 BGM·SFX overlay를 조용히 생략하거나 새로운 믹서 계약으로 자동 변환하지 않았다. 미지원 조합은 기존 차단을 유지한다.

기존 사용자의 Chrome 탭/Adobe 프로젝트는 사용하지 않는다. 기존 설치 AIR Worker를 교체한 것이 아니라 이 checkout의 기존 render 역할에서 실행했다. 설치형 환경에 Node/TS/Chrome 등이 없는 경우 capability/preparation 단계에서 멈추며 설치 파일을 임의로 바꾸지 않는다.

## 6. NVENC 자동 fallback

실제 invalid GPU index로 NVENC 초기화 실패를 일으키고, 별도 시험에서 frame 25 이후 **해당 job의 FFmpeg PID만** 종료했다. 두 경우 모두 같은 job/Plan/원본으로 libx264를 자동 재시도하여 실제 MP4 decode/음성 검증까지 통과했다.

GPU/인코더 진단 또는 실제 인코딩 중 FFmpeg/pipe 종료만 fallback 대상이다. 자산 SHA/권한/Plan/미지원 효과/입력 파일/디스크 오류는 제외한다. 최초 검사에서 NVENC 오류보다 `write EOF`가 먼저 도착하는 race를 발견하여 pipe failure와 실제 stderr를 함께 판정하도록 수정했다. `Permission denied`, `No space left`, input decode/path 오류는 encoder fallback으로 숨기지 않는다.

receipt의 encoder_attempts에 실패 이유/인코더 진단과 최종 실제 encoder를 기록한다. h264_nvenc 및 libx264 성공 출력 모두 실제 full decode를 거쳤고 partial MP4는 결과로 등록하지 않았다. 물리적으로 GPU가 없는 다른 PC는 미실행이며 absence/unsupported 분류는 계약 단위 시험과 실제 invalid-device 실패로 검증했다.

## 7. 취소 및 자동 복구

| 장애/경쟁 | 실제 검증 결과 |
| --- | --- |
| NVENC 초기화 실패 | 실제 실패 → 자동 CPU 성공 |
| 렌더 중 FFmpeg 종료 | 실제 owned PID 종료 → 같은 Plan CPU 재시도 성공 |
| Chromium 종료 | 실제 owned Chrome 종료 → cleanup/local retry 성공; CPU fallback으로 오분류하지 않음 |
| Worker 프로세스 종료 | 실제 Worker child 강제 종료 → 소유 Windows Job Object가 자식 정리 → 기존 abandoned/retry로 복구 성공 |
| 업로드 네트워크 실패 | 실제 렌더 후 시험 adapter가 ConnectionError → 기존 예산으로 재큐 → 검증 MP4 재사용 성공 (mtime/render-result 재생성 없음) |
| 완료 응답 유실 | loopback central이 완료를 저장한 뒤 연결 종료 → local COMPLETED/ack pending → 기존 outbox replay → 등록 1회 |
| 중복 등록/claim/완료 | stable local ID, SQLite 원자 claim, 기존 중앙 idempotency key 재사용; 결과 1회 |
| disk 부족 | 격리 단위 시험에서 추출/인코딩 전 명시적 실패 |
| 사용자 취소 | 실제 frame 생성 후 flag → CANCELED, 완성 등록/partial 없음 |
| lease 만료/다른 소유자 | Worker 실행 전 차단과 실제 Next outcome 핸들러 409 거부 시험 |

Windows에서는 이 job의 Node에 kill-on-close Job Object를 적용한다. Python Worker가 죽어도 그 자식 Chrome/FFmpeg만 정리한다. 기존 Manager 역할/일반 AE 취소 경로는 보존했다. Native는 cooperative flag를 사용하며 업로드 중 취소는 기존 adapter 반환 후 확인한다.

처음 Chromium 종료 시험에서 FFmpeg 파일 핸들이 닫히기 전에 partial unlink를 시도해 EBUSY가 발생했다. FFmpeg close를 기다린 뒤 삭제하도록 수정했고 실제 종료/취소 재시험이 통과했다. 원래 실패 로그도 보존한다.

native restart는 nonempty output 파일만 보고 COMPLETED로 올리지 않는다. source/Plan/PCM와 native receipt/MP4 SHA·decode 결과를 확인한 checkpoint만 재사용한다. 기존 AE receipt를 native checkpoint로 인정하지 않는다. local retry 예산 및 central retry 소유권은 유지한다. 중앙 프로토콜에는 별도 cancel terminal RPC가 없으므로 중앙 작업의 local CANCELED는 `AIR_MOTION_CANCELLED` 실패 통보로 재claim을 막는 방식이다. 네트워크 장애 시 취소 통보도 기존 outbox에서 재전송한다.

## 8. 작업 상태와 결과 receipt

기존 QUEUED→CLAIMED→PREPARING→RENDERING→UPLOADING→COMPLETED/FAILED/CANCELED를 유지한다. 자산/Plan/프레임·인코딩/검증/업로드 상세는 progress_message 및 phase-events.jsonl에 기록하고, Manager 상태 파일의 preparing/rendering/uploading/idle 형태는 보존한다.

`air_motion_output/v1` 필드: project/job/scene/cut identity, source asset SHA, canonical Plan SHA, PCM SHA, renderer `air_worker_canvas_ffmpeg`, renderer_version `air-motion-worker/0.1.0`, compiler, 실제 encoder/attempts, frame 수·24/1 FPS·video/audio presentation duration, 실제 MP4 SHA, full-decode/음성/box 증거, effects 상태, quality_review 상태.

Worker receipt의 effects/quality는 `pending_actual_review`다. 이번 기술 fixture의 독립 decoded ROI 검사는 별도 media evidence에 PASS로 보존하며 이를 작품 승인으로 바꾸지 않는다. AE input preparation 검수는 재사용하지만 Native **출력 승인**은 재사용하지 않는다. 실제 파일/검증/전달 전에는 completed를 쓰지 않는다.

Next outcome 핸들러는 token capability/worker/instance/lease/만료와 native receipt를 검증한 뒤 기존 idempotent outcome RPC를 사용한다. 같은 remote row metadata의 air_motion_output을 CAS로 저장하며, 저장 응답 실패는 같은 key로 재시도할 수 있다. 새 영상 DB/별도 queue를 만들거나 프로젝트를 자동 승인/게시하지 않는다.

## 9. 보안 및 자원 관리

- Python→Node 환경은 Windows runtime에 필요한 이름만 allowlist로 복사한다. Worker token, service_role, BYOK/API key, GCS credential은 제외한다. Windows 환경 이름 대소문자도 처리한다.
- Headless page에는 canonical Plan과 job-bound asset allowlist만 전달한다. 기존 loopback nonce, Host/Origin, CSP, PNG/source SHA/ROI, 순서/길이 검사 유지.
- job별 소유 temp/profile/lock/cache, project/Plan hash identity. 서로 다른 프로젝트의 browser/auth/cache pool을 공유하지 않는다.
- 입력 ZIP 500MiB, 추출 합계 1GiB/4096 files, manifest 8MiB, PCM 128MiB, receipt identity 160KiB profile. 큰/불명확한 입력은 명시적으로 거부한다. archive traversal·symlink·case collision·Windows ADS/reserved name도 거부한다.
- M005 source 2개/256MiB, patch 32개/128MiB, layer work/crop 128MiB 캐시 유지. producer 보유 최대 2frame, receiver pending 1frame. RGBA 전체 프레임을 RAM/디스크에 모으지 않는다.
- telemetry도 시작+최근 256개로 제한하고 최고 working set을 별도 추적한다. 5분 측정의 149개 표본은 이 한도 안에 모두 보존됐다. 캐시 budget은 프로세스 전체 RAM/VRAM hard limit와 같지 않다.
- Drive live 경로는 별도 `AIR_MOTION_ISOLATED_DRIVE_FOLDER_ID == AIRWORKER_DRIVE_FOLDER_ID`를 요구한다. 기존 기본 운영 폴더 fallback을 사용하지 않으며 실제 Drive 계정에는 접속하지 않았다.

소유 process 수명 구현은 [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)의 자식 상속/kill-on-close 모델을 따른다. 새 schema/라이브러리 설치 없이 기존 SDK/RPC 사용 범위만 확인했으며 [Supabase RPC reference](https://supabase.com/docs/reference/javascript/rpc)를 대조했다.

## 10. 실제 MP4 샘플

공통 절대 폴더: `C:/Projects/air-motion-phase1/output/air-motion-006-20261204/`

| 시험 | 파일 | 프레임/시간 | bytes | 판정 |
| --- | --- | --- | --- | --- |
| A 복합 기술 | worker-native-10s.mp4 | 240 / 10.000s | 2,334,607 | Worker 실제 출력·decode PASS |
| B 다중 씬 기술 | worker-native-60s.mp4 | 1440 / 60.000s | 13,990,952 | central 프로토콜 격리+실제 Worker 출력 PASS |
| E 장편 기술 | worker-native-300s.mp4 | 7200 / 300.000s | 69,989,749 | Worker 출력·전체 decode PASS |

모두 1920×1080, 24fps CFR, H.264 NVENC + AAC다. CPU fallback MP4/receipt도 fault-home/fault-delivered와 fault-evidence.json에 보존한다. 파일 SHA는 sample-map.json/benchmarks.json/review manifest에 있다.

10초는 기존 M005 출력과 MP4 SHA까지 같다. 60초의 encoded SHA는 달라도 공통 선택 RGBA frame SHA는 같다. encoder bitstream 동일성과 효과/타이밍 동일성을 구분한다. fixture의 얼굴/사각형 region/가림판/GIF/header는 실제 작품 원화가 아니다.

## 11. 5분 장편 시험 결과

30개 컷/59회 source state 전환, hair·cloth·camera·GIF 지속 구간, 원래 저장 음성, 7200 frame를 실행했다. 단일 source frame을 길게 hold한 출력이 아니다. decoded ROI에서 hair/cloth root, 얼굴 보호, mask 단일 적용, foreground 가림, 입·눈/GIF/state 판정 오류 **0건**이었다.

- video/audio presentation 각 300.000s, 24/1 CFR.
- MP4 video timescale 24000, 모든 sample duration 1000tick.
- global ledger 끝 7200, fractional cut 경계를 global ceil로 계산하여 누적 오차 0frame.
- 확정 PCM 상관 위치 0sample, 원본 및 마지막 발화 구간 상관 통과. priming/padding의 raw AAC tick과 presentation 길이를 구분했다.
- source decode 2회/cache hit 58회, patch decode 19회. 최대 보유/pending frame 2/1.
- 원래 약 4.586초 녹음을 처음에 두고 나머지를 기술 시계 시험용 무음으로 패딩했다. 5분 전체가 새로운 대사/실제 작품 녹음이라는 뜻이 아니다. 신규 TTS는 없다.
- Node working set 첫 20% 평균 236.81MiB, 마지막 20% 245.78MiB, warmup 이후 약 +1.53MiB/min의 작은 양의 추세가 관측됐다. 5분 동안 급증/프레임 비례 누적은 관측되지 않았지만 **무누수/무한 장편 안정성 증명은 아니다**. 더 긴 안정성은 향후 별도 검증이 필요하다.

## 12. 실제 작품 시험 및 영상·음성 검수

C 실제 무협, D 실제 어린이: §3의 source/승인/파일 부족으로 미실행. 작품 영상 파일 또는 작품 품질 합격을 보고하지 않는다.

A/B/E 기술 출력은 기존 M005 검증기를 재사용해 **고유 8880 frame 전체**를 MP4에서 디코딩해 효과 ROI를 검사했다. A는 두 QA run에서 재사용되므로 중복을 고유 frame 수에 더하지 않았다. 독립 strict full decode/음성/box 검증도 3파일 모두 PASS다.

| 구간 | 상태 전환 | 눈 닫힘 | mouth open/half | ROI 오류 |
| --- | --- | --- | --- | --- |
| 10초 | 0 | 16 | 33 / 43 | 0 |
| 60초 | 11 | 48 | 33 / 43 | 0 |
| 300초 | 59 | 240 | 33 / 43 | 0 |

브라우저/헤드리스/역순 seek에서 각 출력 3개 선택 frame의 RGBA 및 frame state가 완전 일치했다. 전 frame 무손실 RGBA 비교를 했다고 확대하지 않는다. decoded-contact-sheet를 직접 보아 얼굴/PNG/가림/카메라/region/GIF가 함께 나오는 것을 확인했다. 보라/주황 사각형은 hair/cloth 검사용이며, 표정 시험은 기존 eyelid PNG의 별도 cue다. 실제 머리결/도포 주름/감정 연기/다중 화자 작품 품질은 이 영상으로 증명할 수 없다.

## 13. 성능 및 CPU/GPU/RAM/VRAM

| 측정 | 10초 A | 60초 B | 300초 E |
| --- | --- | --- | --- |
| Headless render block FPS | 17.10 | 18.74 | 23.54 |
| frame loop FPS (초기화 제외) | 20.87 | 19.53 | 23.76 |
| Worker 전체 경과 | 20.214s | 88.062s | 335.424s |
| 자산 준비 | 0.068s | 0.071s | 0.080s |
| 별도 Node Plan 검증 wall | 1.000s | 1.098s | 1.115s |
| Python에서 관측한 render 단계 | 15.848s | 79.173s | 308.336s |
| Chromium ready (위 render에 포함) | 1.361s | 1.781s | 1.173s |
| Canvas 누적 | 2.851s | 12.821s | 49.172s |
| RGBA readback | 2.722s | 17.537s | 84.613s |
| bridge 응답 대기 누적 | 10.859s | 72.602s | 301.930s |
| MP4 검증 | 2.748s | 7.081s | 25.016s |
| 로컬 전달 | 0.003s | 0.008s | 0.040s |
| owned process Working Set 표본 최고 | 1513.52MiB | 1575.23MiB | 1666.93MiB |
| Node RSS 최고 | 210.14MiB | 216.75MiB | 260.46MiB |
| CPU 합산 근사 | 2.82 cores | 2.69 cores | 2.85 cores |
| device GPU / encoder 최고 | 24% / 9% | 별도 GPU 표본 미수집 | 24% / 12% |
| device VRAM 최고 | 2438MiB | 미수집 | 2745MiB |

M005 같은 fixture의 보고 기준은 10초 15.53fps/60초 26.32fps였다. 이번 수치는 Worker/진행 상태/검증 단계가 추가된 단일 관측이며 OS 부하를 통제하지 않았다. 서로 다른 fixture/시점 차이를 성능 개선이나 회귀의 단일 원인으로 단정하지 않는다. 현재 순수 render block은 목표 24fps 미달이며 12–24fps 조건부 허용 범위다. 전체 Worker 10초 처리 FPS는 약 11.87지만 렌더 속도와 분리해 기록했다.

bridge 대기에는 실제 전송과 FFmpeg backpressure가 함께 포함되고 Canvas/readback과 overlap한다. 위 시간을 더해 total로 해석하지 않는다. 인코딩은 frame 생산과 스트리밍으로 겹치므로 별도의 고립된 NVENC 실행시간을 꾸며 보고하지 않는다. 다음 측정에서 lifecycle/검증/bridge를 분리할 수 있으나 이번에는 새로운 최적화 엔진을 만들지 않았다.

nvidia-smi 표본은 다른 앱이 함께 쓰는 장치 전체 값이며 job 전용 VRAM으로 단정하지 않는다. B는 GPU telemetry 추가 전 실행으로 해당 항목 미수집이다. CPU는 owned process seconds / 경과시간 근사로 시스템 전체 CPU %가 아니다. 2초 표본 사이 peak를 놓칠 수 있다. 디스크 사용량은 worker-metrics의 각 job scratch 크기(약 3.79/15.66/72.52MB)를 기록했으며 최종 MP4/검토 복사본을 포함한 전체 작업 폴더 크기와 구분한다.

## 14. STD·PRO 영향

STD 우선으로 기존 scene recording/lipSyncPlan/full narration/화자·원화/HTTP409/STD·PRO 회귀가 통과했다. 실제 서버 preparation handler는 기존 사용자/프로젝트 소유권 검사부터 수행한다. PRO catalog/BYOK/API/토큰 정책 파일은 수정하지 않았다. 기존 AE 기본 제작 방식과 Alternative false를 유지했다.

새 실행은 준비된 자산의 합성이며 외부 AI 영상 생성이 아니다. 기존 브라우저 UI 검사는 mock 저장 PSD/확정 음성→MP4→upload/review 경로가 PASS했고, 운영 사용자에게 native 메뉴/기능을 노출하지 않았다.

## 15. 성공·실패·미실행 테스트

| 검사 | 결과/근거 (output/air-motion-006-20261204) |
| --- | --- |
| 기존 Node168 + 새 Worker/실제 API handler16 | **184/184 PASS**, node-tests-final.log 및 최신 native API 추가 검사16 PASS |
| 기존 Python20 + 신규14 | **34/34 PASS**, python-required-final.log |
| 타입 검사 / production build | **PASS**, typecheck-final.log/build-final.log (exit 0) |
| 기존 브라우저 UI / AE default / 취소 | **PASS**, browser-ui.log |
| capability/구형 claim/소유권·만료/임의 권한확장 | **PASS**, Node 실제 handler + Worker 단위/loopback 시험 |
| SHA/Plan/원화/PCM/미지원 / legacy Plan / 409 | **PASS**, 기존 회귀와 신규 검사 |
| 실제 A/B/E MP4 / 전 decode / CFR / 음성 / ledger | **PASS**, strict-media-verification.json, media-qa-60/300 evidence |
| 실제 NVENC/CPU fallback/Chrome·Worker·FFmpeg crash/취소 | **PASS**, fault-evidence.json/faults-final.log |
| 업로드 실패/재시작 cache / 완료 유실/outbox/중복 결과 | **PASS**, fault 및 central-b-evidence.json |
| source/asset 권한 오류·disk 부족 no-launch | **PASS**, 신규 Python 단위 시험 |
| 실제 클라우드 Postgres lease/Drive I/O / 설치형 배포 | **미실행**, 운영 변경 금지·격리 계정/설치 교체 승인 없음 |
| 실제 무협 C / 어린이 D | **미실행**, 승인 자산 부족 |
| AfterFX/aerender·유료 AI·신규 TTS | **이번 실행 각 0회**, 테스트/runtime 경로 기준; 다른 사용자 프로세스 전역 감사는 아님 |

추가로 기존 Worker/Hermes 보조 검사 10개를 실행하여 6 PASS/4 FAIL이었다. 아래 4건은 **기준 6196be6a 소스 archive에서도 동일하게 재현**했다 (python-additional-scoped.log, python-baseline-final.log).

1. Hermes offline harness endpoint: 기존 English Folktales latin-text 비율 제한(1120 > 693)과 old-story economy contamination 검사가 fail. baseline-offline-harness.json 참조, API calls=0.
2. dashboard jobs endpoint: 기존 current_step 기대 필드가 없어 KeyError.
3. targeted topic completion: 이전 `/api/internal/worker/.../complete/route.ts` 파일이 기준에서도 없음.
4. central Hermes chain: 기준 complete handler에 ai_model_override 전달 문자열이 없음.

이 보조 실패를 숨기거나 MOTION-006에서 관련 없는 Hermes/PRO 설정을 바꿔 해결하지 않았다. 필수 168/20 회귀와 새 native 검사는 별도 모두 PASS다.

초기 native 시험 실패도 보존했다. 상속된 D: scratch/log 경로와 Windows env 대소문자 때문에 첫 Node 초기화가 실패했다. 운영 DB/queue 작업은 없었고 테스트 전용 새 hash 디렉터리만 사용했다. 이후 모든 Worker home/scratch/log/output/project root를 checkout의 격리 폴더로 명시했다. 중복 submit 후 SQLite 열린 transaction, pipe EOF의 encoder 분류, Chrome 종료 시 EBUSY cleanup도 각각 수정 후 통과했다. 실패 산출물을 기존 사용자 작업처럼 삭제/덮어쓰지 않았다.

## 16. 남은 문제와 한계

- 실제 승인 작품 C/D의 source-bound 전체 자산과 연출/해부학/감정 품질은 검증해야 한다. exporter/준비 필요 상태가 없는 파일을 새로 확보했다는 뜻은 아니다.
- 모든 AE preparation을 무손실 자동 번역하지 않는다. 미지원 BGM/SFX/복합 PSD·group mask/효과/AE 전용 동작은 명시적 거부를 유지한다. 검증되지 않은 source/face/region 조합을 운영에서 풀지 않는다.
- 중앙 통신은 loopback protocol harness와 실제 Next handler 격리 검사다. 운영 Postgres RPC/schema 및 실제 Drive 계정은 검증하지 않았다. source-side 준비 handoff의 실제 웹 저장/다운로드/검수 흐름도 운영 적용 증거가 아니다.
- Cloud/설치 rollout을 위해서는 기존 Worker runtime 의존성 공급, 허용 유형·capability provision, Native input bundle의 기존 저장소 연동을 별도 검토해야 한다. 설치 파일은 교체하지 않았다.
- NVENC가 없는 실제 다른 PC, 실제 GPU 부족 환경, 더 긴 출력, 느린 원격 storage는 미실행이다. 현재 invalid-device/실제 process crash가 그 모든 환경을 대체하지 않는다.
- 5분의 작은 양의 RAM 추세와 whole-device GPU attribution, B GPU 표본 누락, 통제되지 않은 단일 성능 관측 한계가 있다.
- amplitude 3-pose는 음소/표정 연기 모델이 아니다. 해상도를 낮추거나 모델을 새로 만들어 결과를 보정하지 않았다.

## 17. MOTION-007 권장 범위 (구현하지 않음)

CTO가 이번 코드/receipt/샘플을 검토한 뒤 실제 C/D 자산과 handoff를 먼저 완성·검증하는 것이 우선이다. 이후 승인된 범위에서 native output의 source-bound 효과·작품 검수와 운영 연결 준비를 단계적으로 검토한다. 실제 cloud lease/Drive/업로드 응답 유실·long-run 자원 검증과 설치 runtime 공급은 별도 승인된 격리 환경에서 진행해야 한다. 이번 작업에서 MOTION-007/008이나 운영 활성화를 선행하지 않았다.

## 18. 로컬 커밋과 CTO 검토 자료

구현 커밋 `9cdd55545302038af9f06ab75bc26b83e96f56c0`. 이 문서는 후속 문서 커밋에 저장하며 최종 report HEAD는 완료 응답/review-artifacts.json에서 확인한다 (자기 SHA 재귀 삽입 안 함).

검토용 절대 경로:

- `C:/Projects/air-motion-phase1/docs/AIR_MOTION_006_IMPLEMENTATION_REPORT.md`
- `C:/Projects/air-motion-phase1/docs/AIR_MOTION_006.diff` — 기준6196부터 report HEAD까지 binary 포함, 자기 자신은 포함하지 않는 생성 파일.
- `C:/Projects/air-motion-phase1/output/air-motion-006-20261204/benchmarks.json` — 실제 raw render/process 표본과 Worker 단계 포함.
- 같은 폴더 benchmark-summary.json, strict-media-verification.json, frame-regression.json, central-b-evidence.json, fault-evidence.json, sample-map.json, asset-status.json, preservation.json, 테스트 로그/decoded contact sheets.
- 같은 폴더 `worker-native-10s.mp4`, `worker-native-60s.mp4`, `worker-native-300s.mp4`.
- `C:/Projects/air-motion-phase1/output/AIR_MOTION_006_CTO_REVIEW_20261204.zip` — 위 자료, 입력 기술 bundle와 관련 테스트 증거.

MOTION-005 review manifest의 29개 파일 SHA가 모두 일치했고 기존 ZIP/보고서/diff/benchmark/MP4를 보존했다. 원본 local main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9` 유지. 원본 작업 폴더에 reset/checkout/clean/merge/파일 쓰기 명령을 하지 않았다. 기존 미커밋 문서를 stage하지 않았다.

재현은 운영 환경 변수를 쓰지 않는 **새 격리 Worker home/output**에서 수행한다. 현재 재현 입력 ZIP에는 기존 기술 PNG/음성만 있으며 AI/TTS 호출이 없다. source `scripts/air_motion_006_prepare.cjs`, `_bundle.py`, `_local_test.py`, `_central_test.py`, `_faults.py`, `_final_checks.py`, `_browser_check.cjs`가 실제 수행 경로다. Node 회귀의 작업 디렉터리는 auth-web이다. build와 typecheck는 .next/types 경합을 피하도록 순차 수행한다.

## 19. 롤백 방법

운영 배포가 없으므로 운영 rollback은 없다. 승인된 로컬 롤백 시 작업/검토 브랜치에서 `git revert 9cdd55545302038af9f06ab75bc26b83e96f56c0`로 구현 커밋만 되돌린다. 보고서/원본 입력/검증 MP4·JSON/이전 검토 자료를 보존하며 local main reset/강제 push/임의 merge를 사용하지 않는다. 기존 설치 Worker와 운영 token/policy를 바꾼 것이 아니므로 이를 원복하는 작업도 하지 않는다.

MOTION-006 범위 작업을 종료하고 CTO 검토를 기다린다.
