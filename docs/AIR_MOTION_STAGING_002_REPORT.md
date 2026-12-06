# AIR-MOTION-STAGING-002: 기존 인프라의 단일 계정 내부 시험 준비

- 날짜: 2026-12-06 KST
- 기준 HEAD: 2b84e565ed62e150765861765b7689ceec87ee09
- 제품 구현 커밋: 58f464ccc10fae9b7265f2f98b9f8a5796c122b8
- 브랜치: codex/air-motion-phase1
- **허용 대상은 ejsh0519@naver.com 한 계정뿐이다. 운영 기능 활성화·DB 변경·배포·Worker 교체는 수행하지 않았다.**
- 증거: D:/AIR-Motion-Staging-002-20261206

## 1. 방향 변경 및 기존 배포 구조

별도 Vercel/Supabase 프로젝트, 별도 Worker 서버, 새 작업 큐를 만들지 않았다. 기존 Vercel `mytube`의 auth-web/Next.js, 기존 Supabase, content-assets/GCS 저장 방식, remote_render_queue, 기존 AIR Worker Manager/render_worker를 재사용한다. 기존 별도 Staging 설계와 환경 example은 과거 증거로 보존하지만 이번 제한적 운영 시험의 전제 조건으로 사용하지 않는다.

기존 Vercel 프로젝트 확인 증거는 D:/AIR-Motion-Staging-001-20261206/CLOUD_DISCOVERY.json을 재사용한다. 기존 Preview의 운영 Supabase 공유는 이 방향에서 예상된 구성이다. 기존 auth-web/vercel.json/TTS cron, package/lockfile/Node runtime/PRO 모델을 변경하지 않았다. 연결 정보나 운영 인증값을 시험 폴더로 복사하지 않았다. 신규 자원/배포 0회다.

## 2. 실제 구현한 단일 계정 접근 제어

새 서버 모듈 auth-web/lib/airMotionPilot.ts가 이메일을 `ejsh0519@naver.com`으로 고정한다. 다른 회원·다른 관리자는 is_admin/is_superadmin 여부와 무관하게 거부한다. 관리자의 다른 사용자 가장하기 헤더/쿼리도 Native API에서 거부하며 해당 계정으로 직접 로그인해야 한다.

기존 `AIR_MOTION_CENTRAL_ENABLED=1` master flag와 기존 관리자 설정 저장소의 `global_settings` key `air_motion_pilot`를 함께 사용한다. 설정은 다음 계약의 JSON 문자열이며 서버에서만 읽고 검증한다.

```json
{"contract":"air_motion_pilot/v1","enabled":false,"accounts":[],"worker_ids":[]}
```

실제 승인 후에는 계정의 **진짜 profiles.id**와 그 계정 소유의 **전용 시험 프로젝트 UUID**, 허용 Worker ID를 운영자가 확정한다. accounts는 최대 1개다. wildcard·중복·빈 활성화 범위·잘못된 타입은 거부한다. 예시는 packaging/pilot/air-motion-pilot.example.json이며 비활성 상태다. 실제 ID를 만들어내거나 운영 설정을 저장하지 않았다.

승인 여부는 이메일만이 아니라 인증된 requester.user.id ↔ profiles.id ↔ 설정된 account ID, 프로젝트 허용 목록, 현재 std_projects.employee_email을 확인한다. profiles.is_approved=false는 거부한다. 기존 STD 소유권 기준인 employee_email을 유지하며 다른 회원의 프로젝트를 시험 대상으로 편입하지 않는다. 원래 STD·PRO 권한/토큰 정책은 변경하지 않았다.

설정은 요청마다 캐시 없이 읽는다. 누락·비활성·손상·조회 오류/예외는 Native 거부로 처리한다. AE claim은 유지한다. 설정 쓰기는 기존 requireSuperAdmin으로 보호된 `/api/admin/settings/global`의 exact key 목록과 사전 JSON 검증에 연결했다. 검증 실패 전에 다른 설정을 쓰지 않는다. 이것은 로컬 코드이며 운영 API를 호출하지 않았다.

## 3. STD 씬 편집기·프로젝트·자산·결과 분리

기존 씬 편집기의 서버 options 조회를 그대로 재사용한다. 허용 계정/프로젝트가 아니면 403이며 기존 UI는 Native 선택기를 표시하지 않는다. 계정/프로젝트 변경 시 권한과 선택을 초기화하는 기존 코드를 유지했다. 일반 회원에게 별도 편집기나 신규 기능을 노출하지 않는다. 기본 AE와 기존 효과 설정 저장 경로를 유지한다.

prepare/render/retry/status/result/apply/cancel을 모두 서버에서 검사한다. 클라이언트가 email, 승인 정책, Plan, receipt를 POST body에 추가해 권한을 만들 수 없다. 실제 씬 저장 음성·원화·patch·mask·준비 상태와 SHA 검사는 기존 구조를 유지한다.

기존 std_project_assets와 remote_render_queue metadata에 서버 생성 `air_motion_pilot` scope(user_id/project_id)를 기록한다. 영상 자산도 해당 scope를 계승한다. 원래 project/scene/cut UUID와 private `std-projects/{projectId}/...` 경로, 소유권, 원화·음성·MP4 SHA, integer Frame Ledger, receipt 검증은 바꾸지 않았다. 기존 운영 승인 영상 덮어쓰기는 하지 않는다. 일반 회원과의 분리는 별도 DB가 아닌 이 소유권/전용 프로젝트/경로/서버 scope에 의한 논리적 분리다. 관리자 기존 조회 권한까지 제거했다는 의미는 아니다.

## 4. 작업 큐·Worker·서버 검증

기존 `render_video`(AE)와 `render_air_motion`을 유지한다. Worker 인증 token의 allowed_job_types, 관리자 승인 capability, 실제 보고 capability, 기존 supabase-scoped/v1에 **허용 Worker ID**를 추가로 교차 검증한다. 요청 body의 worker_id/capability만으로 권한을 넓힐 수 없다. 승인되지 않은 Worker에는 Native 종류만 제거하고 기존 AE 종류는 유지한다.

claim 결과, 파일 전송 서명, renew/progress, complete/fail, 결과 검증에서 시험 scope·현재 계정/소유권·Worker 허용 여부를 재검사한다. 조작된/없는 scope, 다른 프로젝트/이메일/사용자, 취소/만료/다른 lease는 파일 서명 또는 결과 등록 전에 거부한다. 중앙 flag를 OFF 했을 때 renew/progress의 검사를 건너뛰던 경로도 닫았다. 명시적인 로컬 기술 시험의 기존 Native lease 계약은 별도 회귀로 보존했다.

설정 철회는 다음 서버 읽기부터 새 Native claim·전송·결과 등록을 막고 진행 lease에 409를 반환한다. 기존 0.0.8.8 Worker의 LeaseConflict 중단 경로를 재사용한다. **실제 운영 네트워크에서의 중단 지연 및 DB 최종 상태 정리는 이번에 실행하지 않았다.** 아래 중단 계획에서 별도 검증 대상으로 둔다. 이미 검증/저장된 영상의 기존 소유자 재생 API는 과거 결과 접근을 유지하며 신규 제작 권한으로 취급하지 않는다.

## 5. 기존 Supabase schema 호환성

코드·migration 기준으로 기존 global_settings(key/value), profiles(id/email/is_approved), std_projects(id/employee_email), std_project_scenes(metadata), std_project_assets(metadata), worker_tokens, remote_render_queue(metadata/email/job_type/lease)를 재사용한다. key/value는 기존 관리자 API처럼 JSON 문자열로 저장한다. 새 테이블·컬럼·RPC·migration·작업 큐는 필요하지 않다.

근거: migrations/air_0239_std_web_service_foundation.sql, migrations/air_0227d_worker_central_protocol.sql 및 기존 관리자 설정/소유권 코드. 기존 claim RPC의 p_allowed_job_types/worker_group 필터와 lease/outcome RPC를 그대로 사용한다. 운영 DB에 SQL을 적용하거나 project_payload를 펼쳐 조회하지 않았다. **운영 schema/RPC/RLS 실물 확인 및 실제 Auth/Storage/GCS IAM 검증은 NOT_RUN**이다. 기존 프로젝트 접근 권한 제한은 우회하지 않았다.

## 6. Worker 0.0.8.8 및 실제 MP4 검증

기존 시험 설치 파일 0.0.8.8을 다시 빌드하거나 운영 Worker를 교체하지 않았다. 새 서버 정책을 적용한 소유 로컬 프로토콜 시험에서 설치된 AIRWorker.exe Manager → claim → 자산 SHA → 실제 렌더 → 업로드 → receipt → 씬 적용 → 비공개 브라우저 재생을 검증했다.

- 실제 설치본: D:/AIR-Motion-Isolated-Staging-Final-9098d79a/install
- 결과: D:/AIR-Motion-Staging-002-20261206/installed-native/scene8-central-native-24fps.mp4
- 1920×1080, 24/1 CFR, 203프레임, 8.458333초, h264_nvenc, 전체 디코딩 PASS, 음성 오프셋 0 samples.
- MP4 SHA256: 15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635
- 실제 재렌더이며 installed-worker-metrics.json의 reused_verified_output=false. 동일한 원화/음성이므로 기존 영상과 동일 SHA인 것을 캐시 재생으로 대신하지 않았다.
- 서버 DB/RPC/인증 사용자/Storage/GCS는 소유한 시험 어댑터다. fixture의 이메일은 검증 대상 계정과 같지만 **그 실제 사용자의 로그인 성공이나 운영 프로젝트 설정 완료를 뜻하지 않는다.**

`air_motion_job/v1`, Plan, payload, lease, transport, receipt는 바꾸지 않았고 0.0.8.8이 그대로 소비했다. Worker/Python/runtime/의존성/설치 코드는 변경하지 않았다.

### 남은 Worker 운영 연결 제약 — 개발/검증 항목

0.0.8.8은 **TEST-ONLY** 패키지다. 종전 `isolated_connection`의 staging 모드는 운영과 같은 Supabase ref 및 운영 목적지를 의도적으로 거부한다. 이 보호를 끄거나 marker 제거/다른 경로로 우회하지 않았다. 따라서 **현재 시험 설치 파일이 그대로 기존 운영 주소에 연결 가능한 상태라고 보고하지 않는다.**

실제 제한적 운영 시험 전, 기존 일반 AIR Worker의 승인된 패키징·설정 경로에 같은 Native runtime/capability가 포함되는지 확인하고 필요한 통합 패키징과 시험을 완료해야 한다. 별도 Worker 제품/서버를 만드는 작업이 아니다. 이번 단계의 0.0.8.8 호환성 PASS는 로컬 실제 계약/렌더링에 한정된다. 운영 연결/설치 교체 승인은 별도이며 이 기술 제약을 단순 승인 대기로 숨기지 않는다.

## 7. 회귀 검사 및 실제 UI 상태

| 검사 | 최종 결과 |
|---|---|
| 기존 342 Node + 서버 scope 14 + UI 비노출 1 | **357 PASS**, FAIL/SKIP/cancel 0 |
| 필수 Python 34 + 기존 관련 항목 | **43 collected / 43 PASS**, FAIL/SKIP/collection error 0 |
| TypeScript typecheck | PASS |
| 웹 production build | PASS (lint 기존 설정 유지, lint PASS로 주장하지 않음) |
| 일반 회원·다른 관리자·가장하기·UID 혼입·미허용 프로젝트 | 거부 PASS |
| 관리자 설정의 인증·유효성·비활성화 | PASS, 시험 DB 쓰기만 사용 |
| 기존 AE 종류 유지·설정 조회 실패 시 AE claim | PASS |
| 정책 철회/flag OFF·외국 scope/lease/서명/receipt | 관련 검사 PASS |
| 기존 STD·PRO·AE·HTTP409·SHA·중복 요청·취소 계약 | 기존 Node/Python 범위 PASS |
| 실제 0.0.8.8 Native MP4·씬 적용·재생 | PASS, 로컬 시험 어댑터 |
| 실제 ejsh0519 로그인→클라우드 전 흐름 | **NOT_RUN** |
| 기존 제한된 로컬 STD 서버 | BLOCKED/NOT_RUN, 거절 작업 재시도/우회 없음 |
| 실제 AE/PRO 운영 제작 | NOT_RUN, 설정/모델/권한 변경 없음 |

D: 시험 사본의 원본 파일 SHA 2,125개를 검사했다. 유일한 의도된 build 차이는 webpack disk cache 비활성화이며 type/page 검사를 없애지 않았다. 최종 snapshot 유지 검사가 통과했다. 중간 소스 검증에서 뒤에 추가한 시험 파일 변경을 감지한 실패와 초기 평가기의 신규 모듈 해석 실패도 보존했다. 최종 전체 Node/type/build를 다시 검증했다. assertion 삭제·약화·실패 삭제·skip 추가는 없다. 기존 15분 영상/무협/대사/원본 자산은 보존했다.

## 8. Python 161건 및 라이선스/보안 판정

기존 분석을 반복하지 않고 D:/AIR-Motion-Staging-001-20261206/PYTHON_FAILURE_DECISIONS.json의 164개 원래 사례/기준 비교/운영 영향을 재사용했다. 3개는 이전에 PASS, 나머지는 **161 FAIL(D150/C9/E2)**다. 이번 Python 제품 변경은 없고 관련 43개를 재검사했다. 전체 Python을 재실행하거나 새 전체 통계를 추정하지 않았다.

근본 원인별 목록·개별 영향·기준 재현 결과와 현재 유지 판정은 D:/AIR-Motion-Staging-002-20261206/FAILURE_REVIEW.json에 있다. 오래된 계약/환경/retired 경로라는 근거를 유지하되, 보안·주요 제작·Worker 영향까지 일괄 면제한 것은 아니다. **161개 전부의 출시 허용을 승인하지 않으며 CTO_REVIEW_REQUIRED를 유지한다.** 새 web 정책의 인증/분리 회귀는 위 실제 테스트로 검증했다. 기존 실패를 숨기기 위해 Python/AE/PRO를 비활성화하지 않았다.

실제 0.0.8.8 runtime/라이브러리가 바뀌지 않아 기존 패키지 감사 결과를 재사용한다. npm10/Python182 고지 누락 자동 검사 0이지만 FFmpeg GPLv3/libx264 대응 소스·재배포, Chromium/폰트/frozen Python 의존성/win10toast 출처, 서명과 raw vendor signature 9개 검토는 남아 있다. REVIEW_REQUIRED/외부 배포 BLOCKED이며 새 법률 승인을 생성하지 않았다. 신규 비밀키·npm/Python 의존성을 추가하지 않았다.

## 9. 제한적 운영 시험 계획 — 승인 전 실행 금지

1. 이번 코드/diff와 대상 한 계정 범위를 CTO가 검토한다. 기존 Vercel mytube와 기존 Supabase를 사용하며 별도 리소스를 만들지 않는다.
2. 승인된 읽기 절차로 실제 profiles.id, 계정 소유의 시험 전용 프로젝트/씬, 준비 자산 SHA, private Storage/GCS 경로, 현재 schema/RPC/RLS를 확인한다. 일반 회원 프로젝트를 복제 없이 임의 시험 범위로 사용하지 않는다. 기존 운영 자료/인증 정보를 새 환경에 복사하지 않는다.
3. 기존 Worker의 운영 연결 제약을 해결하는 승인된 일반 패키징 경로를 검증한다. 현재 TEST-ONLY 설치본의 보호를 우회하지 않는다. 허용 Worker ID/승인 capability/토큰 job type을 기존 관리자 체계로 확정한다. 기존 AE 권한은 유지한다.
4. **사용자/CTO 배포·DB 설정 쓰기·Worker 교체 승인 후에만** 검토된 기존 main 통합/웹 배포/설정 저장을 수행한다. 현재 origin/main은 cdcb4c77...이며 merge-tree는 StdSceneAeEditor.tsx와 app/std/page.tsx의 기존 두 충돌을 유지한다. 실제 merge/push는 수행하지 않았다.
5. Native master OFF, pilot enabled=false 상태로 AE/일반 회원/다른 관리자 거부를 먼저 확인한다. 운영 범위값은 실제 UUID만 채우고 현 단계에서 저장하지 않는다.
6. 승인 후에만 해당 한 계정·명시 프로젝트·명시 Worker에 한정하여 두 gate를 활성화한다. 실제 로그인→프로젝트→씬→효과/음성/준비 확인→Native→claim→MP4→receipt→씬 적용/재생→재제작/취소를 시험한다. 최초 한 씬으로 시작하고 일반 회원은 음성/자산/작업/결과를 조회하거나 만들 수 없어야 한다.
7. 운영 네트워크의 취소/권한 철회/lease 중단/복구, 일반 AE 및 일반 사용자 제작을 함께 확인한다. 이때 라이선스·보안·161건/품질·성능 조건을 별도로 판정한다. 시험 성공을 정식 출시 승인으로 대체하지 않는다.

## 10. 즉시 비활성화·롤백 계획

- 일반 종료는 기존 소유자 API로 해당 Native 작업을 취소하고 완료/취소 및 부분 출력 정리를 확인한 뒤, 기존 관리자 설정의 pilot.enabled를 false로 저장한다. 계정/프로젝트/Worker 목록은 감사/복구를 위해 보존한다. 기존 AE 작업을 취소하거나 Worker 전체를 강제 종료하지 않는다.
- 긴급 차단은 pilot.enabled=false를 먼저 적용한다. 다음 서버 읽기에서 Native admission·claim·전송·결과 등록이 거부되고 renew/progress는 409가 된다. 기존 Worker는 LeaseConflict 처리로 렌더를 중단한다. 실제 운영에서 지연 상한/중단·부분 정리·중앙 row의 lease 만료 이후 상태 회수는 **별도 필수 시험**이다. 비활성화 뒤 소유자 Native API도 차단되므로, 진행 row/실패 outbox를 자동으로 정리했다고 주장하지 않는다. 대상을 정확히 확인하는 승인된 관리자 복구 절차를 운영 시험 전에 검증해야 한다.
- 추가 master flag OFF는 기존 배포 설정 변경 승인 절차로 적용한다. env만 바꾸는 절차를 즉시 무배포 kill switch라고 표현하지 않는다. DB 정책 읽기는 캐시하지 않는다.
- 소유자의 이미 검증된 MP4와 원본/저장 음성은 보존한다. 기존 AE 선택/웹 배포 버전/Worker 버전으로 돌아가는 범위와 백업을 확인한다. TEST-ONLY 패키지를 운영 설치에 덮어쓰지 않는다.
- 코드 복귀는 미커밋 자료를 보존한 채 58f464ccc10fae9b7265f2f98b9f8a5796c122b8 및 후속 문서 커밋만 검토 후 revert한다. reset/clean/main 변경/강제 push를 하지 않는다. 운영 설정/배포는 지금 변경하지 않았다.

## 남은 기술 작업과 승인 항목

**기술/실행 검증:** 승인된 일반 Worker 패키징/운영 연결, 실제 schema/RLS/IAM 및 로그인 UAT, 긴급 철회 시 진행 row/outbox 정리와 취소 지연 검증, main의 기존 2개 UI 충돌 통합 검증. 아직 검증되지 않은 사항을 사용자 승인만으로 PASS 처리하지 않는다.

**사용자/CTO 결정:** 운영 설정 쓰기/배포/Worker 변경, 대상 진짜 ID 확정, 161건 출시 영향, 라이선스·보안·시각/청취 품질·운영 성능 기준. 정식 출시와 MOTION-008B 승인 없음.

**최종 로컬 HEAD:** 제품 58f464ccc10fae9b7265f2f98b9f8a5796c122b8; 보고서/gate 문서 커밋을 포함한 최종 값은 D:/AIR-Motion-Staging-002-20261206/commit-evidence.json과 최종 사용자 보고에 기록한다. 전체 diff는 docs/AIR_MOTION_STAGING_002.diff, 검토 ZIP은 D:/AIR-Motion-Staging-002-20261206/AIR_MOTION_STAGING_002_REVIEW.zip에 보존한다.

## 실제 변경 파일

- auth-web/app/api/admin/settings/global/route.ts
- auth-web/app/api/std/projects/[projectId]/air-motion/route.ts
- auth-web/app/api/worker-central/jobs/[jobId]/motion-transfer/route.ts
- auth-web/app/api/worker-central/jobs/[jobId]/progress/route.ts
- auth-web/app/api/worker-central/jobs/[jobId]/renew/route.ts
- auth-web/app/api/worker-central/jobs/claim/route.ts
- auth-web/lib/stdAirMotionCentral.ts
- auth-web/lib/stdAirMotionScene.ts
- auth-web/lib/workerAuth.ts
- auth-web/tests/air-motion-worker-api.cjs
- auth-web/tests/std-air-motion-central-support.cjs
- auth-web/tests/std-air-motion-uat-ui.cjs
- auth-web/lib/airMotionPilot.ts
- auth-web/tests/air-motion-pilot.cjs
- packaging/pilot/air-motion-pilot.example.json
