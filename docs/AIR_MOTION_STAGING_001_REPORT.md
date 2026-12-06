# AIR-MOTION-STAGING-001 완료 보고

- 작성일: 2026-12-06 KST
- 저장소/브랜치: ibnetsoft/mytube / codex/air-motion-phase1
- 기준 HEAD: 9098d79a29edad5b7c514ca67546a0f12c16a607
- 제품·패키징 구현 커밋: 88c6012d0d5e99e09aff38ec671316650c5f9d86
- 판정: **수정 설치본의 로컬 격리 검증 완료. 클라우드 실행 NOT_RUN. 정식 출시·외부 배포·MOTION-008B 승인 없음.**
- 증거 폴더: D:/AIR-Motion-Staging-001-20261206

## 1. 실제 수정 코드

기존 remote_render_queue, STD Native API, render_worker, Motion Core, 업로드/receipt/씬 적용을 재사용했다. 신규 큐나 별도 Worker 제품은 만들지 않았다. 제품·패키징·검사 파일 27개이며 전체 목록은 아래에 있다.

설치본 시험에서 실제 확인한 결함과 수정:

1. TEST-ONLY 패키지는 중앙 URL이 있어도 remote_enabled=False로 고정되어 실제 Manager가 scoped 작업을 claim하지 못했다. isolated_connection에서 전용 DPAPI 인증·목적지·환경을 검증한 경우에만 기존 render_worker의 중앙 claim을 허용했다. 설정이 없으면 종전 오프라인 격리 상태를 유지한다. 일반 Worker 권한/기본값은 바꾸지 않았다.
2. 프로세스가 중단된 중앙 Native 작업은 로컬 재시도 0회 소진 후 FAILED가 되어도 서버 실패 보고 outbox에 들어가지 않았다. 중앙 Native 및 기존 render_video의 해당 실패만 pending outbox에 넣는다. 로컬 임의 재렌더·권한·재시도 한도 변경은 없다.
3. 재시작 후 완료/실패 보고에 새 Manager instance ID를 사용하면 원래 lease 소유자 검증에 실패했다. 저장된 원래 worker_instance_id를 사용하도록 수정하고 완료/실패 negative regression을 추가했다.
4. Staging이라고 명시한 웹은 분리된 DB ref와 archive bucket을 요구한다. privileged Supabase client 생성 전, Native admission, 실제 GCS fallback/archive 시점에 검사한다. DB global_settings가 archive bucket을 바꾸는 경우도 차단한다. 미지정 운영 환경의 기존 동작과 Native 기본 OFF는 유지한다.

시험 도구의 DB 생성 직후 스키마 대기, 이전 작업 식별자 구분, Manager 상태의 실제 소유 PID 참조도 보완했다. 초기 실패 로그는 삭제하지 않았다. 기존 테스트의 assertion 삭제·약화나 skip 추가는 없다.

## 2. 신규 Worker 설치 버전

**AIR Worker 0.0.8.8 / TEST-ONLY / NOT-FOR-PRODUCTION**. 기존 Manager/역할/설치 구조를 그대로 사용한다. 운영 AppId·자동 업데이트·시작 프로그램 등록·운영 설치 교체는 수행하지 않았다. 내부 legacy Worker version 0.2.4와 renderer 0.1.0/compiler 0.3.0은 기존 구분을 유지한다.

기존 0.0.8.7 원본 설치 폴더를 보존했다. 복귀 설치 파일은 기존 9,060개 payload SHA를 확인해 재구성한 시험 파일이다. 원래 설치 파일과 바이트 동일하다고 추정하지 않으며 재구성 증거는 rollback-payload-proof.json에 있다.

## 3. 설치 파일 위치 및 SHA256

- 최종 설치 파일: D:/AIR-Motion-Staging-001-20261206/build/installer-recovery-fixed/AIRWorker-Isolated-008A-TEST-ONLY-0.0.8.8.exe
- SHA256: `7893159e3a6a85635eed8971d227f0ad95ed9f0b074b688ac383e8c0e967f29b`
- 크기: 891,712,535 bytes
- payload: 9,066개 inventory 항목, 2,285,938,585 bytes. 별도 PACKAGE-SHA256.json과 runtime/motion-runtime.json 포함.
- build 결과: D:/AIR-Motion-Staging-001-20261206/build/build-result.json
- 설치본: D:/AIR-Motion-Isolated-Staging-Final-9098d79a/install
- 업데이트/복귀 시험본: D:/AIR-Motion-Isolated-Staging-Update-9098d79a/install

설치 후 전체 비교에서 Chromium의 쓰기 가능한 debug.log 1개가 달라졌다. 원래 불일치 결과도 보존했다. 나머지 **9,065개 immutable 항목과 inventory 원문은 일치**한다. 코드·runtime·원화·patch SHA 검증 예외는 없다. 정확한 전 파일 일치 PASS로 표현하지 않는다. fresh-install-integrity-release-reviewed.json 참조.

## 4. 격리 설치 시험 결과

| 항목 | 결과·범위 |
|---|---|
| 신규 전용 디렉터리 설치 | PASS, 최종 0.0.8.8 파일 사용 |
| 0.0.8.7 → 0.0.8.8 | PASS |
| 0.0.8.8 → 0.0.8.7 → 0.0.8.8 | PASS, 각 단계 runtime/capability 검증 |
| 기존 설정·DPAPI 상태 보존 | PASS, 소유 시험 상태 SHA 유지 |
| 표시 없는 기존 디렉터리 덮어쓰기 | 거부 PASS, exit 7·정확한 보호 문구·sentinel 보존 |
| 실제 Manager/render_worker/LocalAPI | PASS, 설치된 AIRWorker.exe로 실행 |
| 기존 9개 역할 | import/dispatch PASS. AE·유료 생성·운영 원격 역할의 실제 제작은 실행하지 않음 |
| 설치본 Native capability | supabase-scoped/v1 확인, 0.0.8.7 복귀 시 해당 capability 없음 |
| 실제 취소·부분 출력 정리 | PASS, 중앙 계약 및 LocalAPI 각각 검사 |
| Worker 중단·재시작·복구 | PASS, 소유 실행 파일/PID 확인 후 시험 중단 |
| 완료 보고 실패 후 재시작 | PASS, pending → acked, 렌더 metrics SHA·mtime 불변 |
| 종료 | 소유 Manager 정상 종료, 잔여 PID 0 확인 |

install-cycle-release/qa-result.json 및 final-install-lifecycle-and-duration/*/qa-result.json 참조. 설치 전에 완료한 이전 0.0.8.7 시험을 새 설치본의 통과 근거로 사용하지 않았다.

## 5. 운영용 Native 전달 검증

실제 제품 STD prepare/render/status/retry/apply와 worker-central register/claim/progress/renew/transfer/complete/fail 경로를 호출했다. 설치본 Manager와 render_worker가 기존 계약을 통해 가져온 작업을 실제 렌더링했다. 반복 제작 요청은 1건이며 승인 capability가 registry upsert로 보존되는지 확인했다. 번들/원화/저장 음성/MP4 SHA, 원래 lease와 identity, 결과 receipt를 검증했다.

다만 인증 사용자·DB RPC·서명 오브젝트 저장소는 소유한 메모리/HTTP 시험 어댑터다. **실제 Supabase PostgreSQL/Auth/Storage, GCS IAM, 클라우드 queue 검증이 아니다.** 설치된 렌더러와 MP4 생성은 실제이며 호스트 Python 렌더러로 대체하지 않았다. 렌더 자식 PATH에서 개발 PC runtime을 제외했다.

실제 중앙 실패 복구: 25프레임 이상 처리한 소유 render_worker를 중단 → Manager 복구 → 로컬 FAILED/max_retries=0 → 중앙 실패 outbox ack → STD 기존 retry 요청 → 새 queue 작업 1건 → MP4 완료 1건. 취소 후 결과 등록·중복 완료·승인 영상 무단 적용을 허용하지 않는다.

## 6. 실제 MP4 시험

| 시험 | 출력 | 검증 |
|---|---|---|
| 서진·도겸 저장 대사 NVENC | final-installed/nvenc-r2/scene8-central-native-24fps.mp4 | 1920×1080, 24/1 CFR, 203프레임, 8.458333초, h264_nvenc |
| 같은 대사 CPU fallback | final-installed/cpu/scene8-central-native-24fps.mp4 | 같은 규격, NVENC 장치 실패 → libx264 실제 성공 |
| 중단 후 사용자 재시도 | final-installed/recovery-r3/scene8-central-native-24fps.mp4 | 실제 새 작업 렌더링, 서버 FAILED 및 COMPLETED 각각 검증 |
| 결과 보고 재시작 | final-installed/outbox-restart/scene8-central-native-24fps.mp4 | 재렌더 없이 완료 outbox 회복 |
| 10초 NVENC | final-install-lifecycle-and-duration/nvenc/native-10s.mp4 | 240프레임, 전체 디코딩, 오프셋 0 samples |
| 60초 NVENC | final-install-lifecycle-and-duration/nvenc/native-60s.mp4 | 1,440프레임, 전체 디코딩, 오프셋 0 samples |
| 10초 CPU fallback | final-install-lifecycle-and-duration/cpu/native-10s.mp4 | 240프레임, 전체 디코딩, 오프셋 0 samples |
| LocalAPI Worker 중단 복구 | final-install-lifecycle-and-duration/lifecycle/recovered-10s.mp4 | 실제 ABANDONED 전이·1회 결과 완료 |

위 상대 경로의 기준은 D:/AIR-Motion-Staging-001-20261206이다. 대사 NVENC MP4 SHA는 `15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635`다. 실제 비공개 재생 API → 307 → 서명 오브젝트 → 브라우저 decode/재생과 명시적 씬 적용까지 통과했다. 별도 STD 로그인 UI 성공으로 기록하지 않는다.

10초 NVENC 접수→관찰 완료 20.591초, 60초 74.939초, 10초 CPU 24.678초. 설치본 검증 수치이며 기존 warm 성능의 동일 조건 개선 비교가 아니다. 새 최적화는 수행하지 않았다. 실제 대사 중앙 작업은 렌더 17.277초, 검증 2.783초, 업로드 전 총 23.356초다. 이 값들은 중첩될 수 있어 합산하지 않는다. 기존 파일럿 성능 허용과 정식 성능 승인 상태를 바꾸지 않는다.

영상 자동 검사·브라우저 한 프레임 시각 확인과 사용자 최종 시각/청취 승인은 별개다. 기존 원화·음성·무협 5종·15분 영상은 보존했다. amplitude 3포즈를 음소 립싱크로 표현하지 않는다. 어린이 만화는 승인된 동일 source 자산 묶음 부족으로 NOT_RUN이다.

## 7. Staging 환경 구성

웹은 auth-web을 배포 root로 하는 기존 Next.js/Vercel mytube 구조를 사용한다. Node 24.x, npm run build. auth-web/vercel.staging.json은 시험 배포 전용이며 cron을 비운다. 기존 운영 vercel.json·TTS cron·기본 Native OFF는 변경하지 않는다.

구현된 준비 파일:

- packaging/staging/web-environment.example.json: 이름만 있는 비밀 환경 변수와 빈 Staging 값, Native 기본 0.
- packaging/staging/worker-connection.example.json: execution_approved=false, 운영 목적지 denylist, 전용 DPAPI credential 파일명.
- scripts/air_motion_staging_preflight.cjs: 네트워크 쓰기 없는 사전 검사. 정상 분리 설정과 운영 ref 혼입 거부를 검사했다.

필요한 환경 변수 이름은 위 example에 있다: AIR_MOTION_ENVIRONMENT, AIR_MOTION_CENTRAL_ENABLED, AIR_MOTION_STAGING_SUPABASE_REF, AIR_MOTION_PRODUCTION_SUPABASE_REF, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, DESKTOP_SESSION_SECRET, AIR_MOTION_STAGING_GCS_BUCKET, AIR_MOTION_PRODUCTION_GCS_BUCKET, GCS_BUCKET_NAME, GCS_PROJECT_ID, GCS_CLIENT_EMAIL, GCS_PRIVATE_KEY. 비밀값은 보고서·Git·설치 파일에 넣지 않는다.

향후 승인된 Preview에만 branch/deployment override를 적용하고, 분리된 DB/Auth·비공개 content-assets·GCS/IAM·사용자·프로젝트·기존 관리자 발급 Worker token을 사용한다. 운영 service key/global_settings/작업/자료를 복사하지 않는다. Worker는 환경별 새 설치/data root와 새 전용 token을 사용한다. 기존 state를 둔 채 환경을 바꾸는 동작은 검증되지 않았다. 전체 적용 대상 schema/RPC migration을 검토 후 Staging에만 적용해야 한다. 이번에는 DB schema/migration을 변경·실행하지 않았다.

## 8. 기존 클라우드 환경 재사용 가능 여부

사용자 지시에 따라 연결 계정·기존 배포·공개 설정을 다시 조회했다. Vercel mytube 프로젝트와 READY Preview가 실제 존재한다. 프로젝트 ID는 prj_qOrtiqRQZdkcuOECm92LxtRQsMZo다. 그러나 NEXT_PUBLIC_SUPABASE_URL은 production/preview/development 공용 `https://giorysjpgxzdypbmxwmx.supabase.co`다. **기존 Preview를 바로 사용하면 운영 DB/queue 혼입 위험이 있으므로 사용하지 않았다.**

AIR Studio Supabase 연결에서는 프로젝트 목록이 비었으며 알려진 ref의 상세/branch 조회도 PermissionDenied였다. 다른 연결 계정의 조회된 프로젝트는 AIR Studio 격리 자원임을 확인할 근거가 없어 사용하지 않았다. Staging이 어디에도 없다고 단정하지 않는다. 현재 권한으로 재사용 가능한 격리 DB를 확인하지 못한 상태다. 운영 비밀키나 다른 REST 경로로 권한을 우회하지 않았다. CLOUD_DISCOVERY.json 참조.

## 9. 신규 리소스 필요 여부 및 예상 비용

기존 격리 Supabase ref와 별도 GCS/IAM이 확인되면 우선 재사용한다. 확인되지 않으면 신규 자원 승인이 필요하며 아직 생성하지 않았다. 공식 요금 기준으로 Supabase Free는 조건 충족 시 $0, Pro 기본은 월 $25부터, 추가 프로젝트는 compute 월 $10부터다. 현재 계정의 한도/잔여 credit/플랜은 확인하지 않아 실제 청구액을 확정할 수 없다. GCS는 저장 위치·용량·요청·전송량, Vercel은 계정 플랜/사용량에 따라 추가 비용이 발생할 수 있다. 무료라고 보장하지 않는다.

근거: https://supabase.com/pricing 및 https://cloud.google.com/storage/pricing . 환경 분리 방식: https://supabase.com/docs/guides/deployment/managing-environments , https://vercel.com/docs/deployments/environments . 자원·배포·과금 승인 없이 생성/배포하지 않는다.

## 10. 필요한 사용자 승인

- 실제 AIR Studio 계정에서 격리 Supabase 프로젝트/branch를 확인할 수 있는 정식 접근 권한. 기존 ref가 확인되면 재사용하고 없을 때만 신규 자원/비용 승인.
- 전용 GCS bucket/IAM·시험 사용자/프로젝트·Worker 인증과 Preview 범위 설정 승인.
- 준비된 코드의 해당 Preview 배포 및 실제 cloud UAT 실행 승인. 운영 배포 승인이 아니다.
- 사용자 시각/청취 품질, 잔여 Python 실패의 출시 영향, 라이선스/재배포 조건, 정식 성능 예외는 별도 CTO 판정.

## 11. 실제 로그인 UAT 상태

**클라우드 실제 로그인 UAT: NOT_RUN. 전체 STD 로컬 인증 UI: BLOCKED/NOT_RUN.** 과거 자동 거절 사유 UNKNOWN을 유지하고 거절된 Next 서버/안내 저장/삭제를 재시도하거나 우회하지 않았다. 실제 클라우드 로그인→프로젝트→STD 편집기→Native 선택→설정/저장 음성/준비 자산→원격 claim→업로드→씬 적용/재생→재제작/취소의 14단계는 환경 분리 및 실행 승인 후 수행 대상이다. 이번 소유 API 계층/설치본/MP4 시험과 구분한다.

## 12. Python 잔여 실패 및 회귀 결과

기존 원인/기준 비교 증거를 재사용했다. 164건 중 이전 단계에서 3 PASS, 161 FAIL(D150/C9/E2), skip/collection error 0이었다. 이번에 161건을 전체 재실행하거나 새 전체 통계를 추정하지 않았다. 원래 164건 및 pre-motion/MOTION-006/current 비교와 per-case 운영 영향은 PYTHON_FAILURE_DECISIONS.json에 유지한다. D는 오래된 계약, C는 환경, E는 독립 경로라는 기존 근거 분류이며 출시 허용 승인이 아니다. 이번 선택 141건과 기존 161건의 ID 교집합은 0이다.

| 검사 | 이번 결과 |
|---|---|
| 현재 브랜치 Node | 342 PASS / 0 FAIL / 0 SKIP / 0 cancel (기존 338 + Staging 4) |
| 최신 main 소스 결합 Node | 358 PASS = auth-web 351 + root 7 (기존 354 포함) |
| Python 관련 확대 검사 | 141 collected, 141 PASS, 0 FAIL/SKIP/xfail/collection/setup error, blocked live IO 0 |
| 필수 Python 34 및 이전 관련 43 | 위 141건에 포함하여 PASS |
| TypeScript | 현재/격리 결합 모두 PASS |
| production build | 현재/격리 결합 모두 PASS |
| STD·PRO·AE 계약, 권한·SHA·HTTP409 | 관련 Node/Python 범위 PASS |
| 실제 AE 실행·실제 PRO 모델/운영 제작 | NOT_RUN, 정책/설정 변경 없음 |
| 실제 cloud PostgreSQL/Auth/Storage/GCS IAM | NOT_RUN |
| 기존 전체 Python 161건 | 이전 실패/영향 판정 보존, CTO 출시 판정 필요 |

빌드 사본 618개 웹 파일을 원본과 비교했다. 유일한 차이는 허용된 webpack disk cache 비활성화용 next.config.mjs이며 type/page 검사를 제거하지 않았다. 기존 lint 설정은 그대로이며 lint PASS로 확대 표현하지 않는다. web-built-source-proof.json과 build 로그 참조.

중간 실패: 기존 UI 시험의 임시 parent 폴더 누락, 확대 Python 사본의 config.py/templates 누락, 시험 도구의 초기 jobs 테이블/PID 참조 오류는 환경/도구를 최소 보완 후 재검증했다. 제품 복구 결함은 실패 회귀(수정 전 3 FAIL/1 PASS, 추가 AE case 포함 수정 후 5 PASS)와 실제 설치본으로 검증했다. 실패 로그는 보존하며 assertion 약화/검사 범위 축소로 통과시키지 않았다.

## 13. 라이선스 및 패키지 보안

실제 포함 runtime: Node v24.5.0, Chromium headless 149.0.7827.55, FFmpeg/FFprobe 7.1 essentials. FFmpeg 실제 buildconf는 GPL/version3/libx264를 포함한다. licenses 아래 Node/Chromium/headless/Python/FFmpeg 원문·buildconf·npm 10개·Python 182개 inventory 및 고지가 존재하며 자동 확인된 missing notice는 0이다. 기존 고지를 SHA 검증하여 재사용했다. 신규 다운로드로 다른 바이너리를 바꾸지 않았다.

**REVIEW_REQUIRED / 외부 배포 BLOCKED**: 정확한 FFmpeg 대응 소스/소스 제공 의무, libx264 조건/특허, Chromium 구성요소/재배포/브랜딩, frozen GPL/LGPL Python 의존성·MPL/폰트, win10toast 0.9 정확한 release provenance, 서명 없는 설치 파일 및 업데이트 승인이 남아 있다. 법률 검토 완료라고 주장하지 않는다.

상속된 비밀값 비교 대상 DEEPSEEK_API_KEY의 payload/source 일치 0, source 2,854개 검사. raw signature는 vendor 바이너리/문서 9개에서 FAIL이며 모두 이전 시험 패키지와 SHA가 같다. 이것만으로 안전 판정을 내리지 않았고 REVIEW_REQUIRED로 유지했다. pattern scan은 모든 비밀 부재의 증명이 아니다. 실제 운영 키는 읽거나 Staging으로 복사하지 않았고 시험 인증은 전용 합성 token을 DPAPI로만 저장했다. review ZIP/설치 파일에 DPAPI/환경 파일/실제 token을 포함하지 않는다.

환경·권한 보안은 단위/계약 범위에서 검증했지만 실제 클라우드 RLS/IAM/업로드 정책/DB 분리는 실제 환경에서 재검증해야 한다. 운영 DB 조회/변경 0, 운영 queue 등록 0, 클라우드 resource/deploy 생성 0, 유료 AI/TTS 호출 0, AE 실행 0이다.

## 14. 최신 main 호환성

읽기 전용 ls-remote로 최신 origin/main `cdcb4c77c18f46e222d046b4b5d42bf8116fcec0`을 재확인했다. 구현 커밋과의 merge-tree는 auth-web/app/std/page.tsx와 auth-web/components/StdSceneAeEditor.tsx 2개 내용 충돌이다. 격리 사본에서 기존 수동 결합 해법 및 최신 source를 검증했고 Node 358/typecheck/build가 통과했다. 실제 branch/main merge 또는 push는 수행하지 않았다. 합병 시 UI 의도 보존·원본 source 동일성·계약 검증을 다시 확인해야 한다. main/원화/음성/기존 미커밋 23개 검토 자료는 보존한다.

## 15. 남은 출시 차단 항목

1. 실제 별도 Supabase/Auth/Storage·GCS·원격 Worker·STD 로그인 UAT의 환경 구성 및 실행 검증.
2. 기존 161건 실패의 CTO 출시 영향 판정. 자동 예외 승인 없음.
3. 사용자 시각/청취 품질 승인, 어린이 만화 승인 자산·실제 시험, 실제 장편 대사 검증의 해당 범위 판정.
4. 라이선스/대응 소스/재배포·9개 raw signature 및 설치 서명 검토.
5. 정식 성능 기준/예외 승인. 이번 설치 검증 수치로 기존 성능 gate를 해제하지 않음.
6. 실제 main 병합 전 2개 UI 충돌 해결 검증. 이번 작업에서는 병합 금지 유지.

확인된 로컬 연결/복구 결함은 코드로 수정·검증했다. 아직 실행하지 못한 클라우드 RLS/IAM/UI 위험을 단순 승인만 받으면 이미 검증된 것으로 취급하지 않는다. 출시/운영 활성화/MOTION-008B는 불가 상태다.

## 16. 최종 로컬 HEAD 및 증거

제품 구현: 88c6012d0d5e99e09aff38ec671316650c5f9d86. 본 보고서·gate를 포함한 후속 로컬 문서 커밋이 최종 HEAD이며 정확한 값은 D:/AIR-Motion-Staging-001-20261206/commit-evidence.json 및 최종 사용자 보고에 기록한다. 보고서 자기 커밋 SHA를 자기 본문에 넣기 위한 반복 커밋은 만들지 않는다.

전체 diff: C:/Projects/air-motion-phase1/docs/AIR_MOTION_STAGING_001.diff . 검토 ZIP: D:/AIR-Motion-Staging-001-20261206/AIR_MOTION_STAGING_001_REVIEW.zip . ZIP에는 보고서/gate/diff/선택 검사 로그/판정 JSON/실제 MP4/manifest를 담으며 대용량 설치 파일과 인증 파일은 별도다.

## 17. 롤백 방법

운영 배포/운영 설치를 변경하지 않아 운영 롤백은 필요 없다. 시험 Manager를 기존 종료 절차로 종료한 후 표시된 전용 시험 디렉터리에만 보존된 0.0.8.7 재구성 설치 파일을 적용할 수 있다. 이번 0.0.8.7↔0.0.8.8 cycle에서 설정/DPAPI 보존과 capability 복귀를 검증했다. 업무 중인 운영 Worker/다른 프로젝트를 종료하지 않는다.

코드 복귀는 미커밋 자료를 보존하고 88c6012d0d5e99e09aff38ec671316650c5f9d86 및 본 보고서 문서 커밋을 검토한 뒤 관련 커밋만 git revert한다. reset/clean/main 변경/강제 push는 사용하지 않는다. 향후 승인된 Preview 시험은 feature flag OFF→시험 Worker 중지→그 Preview rollback 순서로 중단하며 운영 설정을 건드리지 않는다.

## 실제 변경 파일 목록

- auth-web/lib/airMotionWorker.ts
- auth-web/lib/stdAirMotionCentral.ts
- auth-web/lib/supabaseAdmin.ts
- auth-web/tests/std-air-motion-central-support.cjs
- auth-web/tests/std-air-motion-test-support.cjs
- auth-web/tests/std-air-motion-uat-ui.cjs
- packaging/windows/AIRWorkerIsolated.iss
- packaging/windows/AIRWorker_onedir.spec
- scripts/air_motion_production_bridge_001.cjs
- scripts/air_worker_install_cycle_qa.ps1
- scripts/air_worker_isolated_qa.py
- scripts/air_worker_isolated_scope.py
- scripts/build_air_worker_isolated.py
- worker/central_client.py
- worker/isolated_package.py
- worker/job_store.py
- worker/render_worker.py
- auth-web/lib/airMotionStaging.ts
- auth-web/tests/air-motion-staging.cjs
- auth-web/vercel.staging.json
- packaging/staging/web-environment.example.json
- packaging/staging/worker-connection.example.json
- scripts/air_motion_installed_bridge.cjs
- scripts/air_motion_staging_preflight.cjs
- tests/test_air_motion_staging_recovery.py
- tests/test_isolated_staging_connection.py
- worker/isolated_connection.py
