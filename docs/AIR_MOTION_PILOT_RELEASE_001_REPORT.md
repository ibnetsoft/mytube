# AIR-MOTION-PILOT-RELEASE-001 결과 보고

작성일: 2026-12-06 KST. 저장소 ibnetsoft/mytube, `codex/air-motion-phase1`.
기준 `74cf8b5b43379ada810fa08a95409adc4ec368b6`, 보안 제품 커밋 `89b148cc923c81cae7ce2c3b22a1a903ee13cc9f`, main 출력 호환성 제품 커밋 `6006804b50d8e2ff60553271efbe6f480e3f702d`.

## 1. 결론과 작업 범위

기존 AIR Studio/기존 중앙 queue/기존 AIR Worker를 재사용하여 단일 계정 시험의 실제 보안·제어 결함을 수정했다. 별도 클라우드, queue, Worker 제품, 애니메이션 기능을 추가하지 않았다. 시험 계정은 **ejsh0519@naver.com**으로 고정하고 서버가 검증한 사용자 ID·서버 설정의 허용 ID·프로젝트 소유권을 모두 확인한다. Native 기본값 OFF를 유지했다. 운영 설정·DB·queue·설치·배포는 변경하지 않았다.

**출시/원격 push/실제 PR 생성/MOTION-008B는 차단한다.** 특히 기존 Git 이력의 `.wallet_key` 보안 사고는 계정 사용 여부 UNKNOWN으로 열려 있다. 로컬 파일 제거만으로 비밀정보가 회수되거나 이력이 정리되었다고 판단하지 않는다. 사용자 답변은 “사용 여부 모름”이다.

## 2. 실제 수정 코드와 결함

- **Native 인증 ID**: 기존 STD 인증 helper가 검증된 Auth 사용자 ID를 이메일로 찾은 profile ID로 치환하는 경우와, 이메일만 서명한 기존 desktop token의 한계를 확인했다. STD/PRO 일반 토큰 계약을 바꾸지 않고 Native에만 HttpOnly 서명 ID proof를 추가했다. 기존 로그인에서 PIN·승인·동일 profile ID 확인 후 발급하며 8시간 만료, 원래 세션 token SHA 결합, 강한 서버 비밀값이 필요하다. 또는 서버 `auth.getUser(token)`의 실제 ID를 사용한다. 클라이언트 email/role/metadata나 관리자의 가장하기로 proof를 만들지 않는다. 오래된 이메일 전용 세션은 Native 사용 전에 재로그인이 필요하다.
- **시험 제한**: canonical Plan의 최대 1,440프레임과 PCM 최대 60초를 서버에서 검사한다. 저장 음성을 자르거나 강제로 줄이지 않는다. queue의 기대 프레임도 재검사한다. 기존 직렬 claim RPC에 Native 동시 1개를 강제하고, Native priority=-100 및 대기/렌더링 AE가 있으면 Native claim을 양보한다. 이미 실행 중인 Native의 강제 선점이나 AE 무지연 SLA를 보장하는 변경은 아니다.
- **비활성화 후 취소**: OFF 이후 신규 제작·자산 전달·성공 receipt 등록은 거부하면서, 정확한 소유자/프로젝트/기존 scope의 상태·취소 및 정확한 Worker/lease의 실패 보고는 정리할 수 있게 했다. 서명 없는 임의 receipt/외국 자산은 허용하지 않는다.
- **DB 우회 방어**: source schema에서 control table의 RLS와 named-role RPC 권한 누락을 발견했다. PUBLIC만 revoke해도 기존 anon/authenticated 직접 grant가 남을 수 있다. 새 migration은 기존 global_settings/remote_render_queue와 기존 render RPC 5 signature를 service_role 전용으로 보호한다. 새 테이블/queue나 회원 정책은 없다. **실제 운영 ACL 상태는 조회하지 않았고 migration도 적용하지 않았다.** 현재 직접 DB 접근 client 목록·ACL을 먼저 검토해야 한다.
- **비밀 파일**: 기존 `.wallet_key`를 Git 추적에서 제거하고 ignore했다. 원본 SHA/파일은 그대로 보존했다. QA 사본은 현재 사용자/SYSTEM ACL의 별도 보존 위치로 이동했다. 실제 자금 사용·주소/키 정합·키 회수는 검증하지 않았다. 원격 이력에 이미 존재하므로 보안 담당자의 사용 확인·필요시 지갑 교체/이동·이력 대응이 필요하다. 비밀값은 보고서·검토 diff·ZIP에 넣지 않는다.
- **라이선스 고지**: 실제 0.0.8.8 설치본의 FFmpeg 고지가 606-byte `ffmpeg -L` 안내뿐이고 약속된 전체 GPL 문서가 없었다. 기존 fresh/repack builder 모두 정확한 GPLv3 원문 SHA를 검증하여 포함하게 수정했다. 패키징 최종 검사에서 `.wallet_key`/`.key`/`.token_balance`도 거부한다. 기존 설치본 자체는 수정/재빌드하지 않았다.

실제 변경 파일(26개; key 삭제의 내용은 보안상 표시하지 않음):

- `.gitignore`
- `.wallet_key`
- `auth-web/app/api/desktop-login/route.ts`
- `auth-web/app/api/std/projects/[projectId]/air-motion/route.ts`
- `auth-web/app/api/std/projects/[projectId]/assets/file/route.ts`
- `auth-web/app/api/worker-central/jobs/claim/route.ts`
- `auth-web/lib/airMotionPilot.ts`
- `auth-web/lib/airMotionPilotSession.ts`
- `auth-web/lib/stdAirMotionCentral.ts`
- `auth-web/lib/stdAirMotionScene.ts`
- `auth-web/lib/workerAuth.ts`
- `auth-web/tests/air-motion-pilot-release.cjs`
- `auth-web/tests/air-motion-pilot.cjs`
- `auth-web/tests/air-motion-worker-api.cjs`
- `auth-web/tests/std-air-motion-central-support.cjs`
- `auth-web/tests/std-air-motion-central.cjs`
- `packaging/windows/motion-notices/GPL-3.0.txt`
- `scripts/air_motion_installed_bridge.cjs`
- `scripts/air_motion_pilot_sql_qa.cjs`
- `scripts/air_motion_production_bridge_001.cjs`
- `scripts/build_air_worker_isolated.py`
- `supabase/diagnostics/motion_pilot_control_acl_preflight.sql`
- `supabase/migrations/20261206093313_secure_motion_pilot_control_tables.sql`
- `tests/test_isolated_build_inputs.py`
- `auth-web/components/StdSceneAeEditor.tsx`
- `auth-web/tests/std-air-motion-uat-ui.cjs`

## 3. 단일 계정 보안 검증

기존357 Node 전체를 보존하고9개 보안 시험과1개 Native 세로/가로 결과 재생 컴포넌트 시험을 추가했다. 단순 문자열 숨김 대신 실제 route/서비스의 거부 응답, queue/asset 변경 없음, 서명 검증을 검사했다.

| 항목 | 결과 및 범위 |
|---|---|
| 지정 계정+서버 검증 ID, 원래 token 결합/변조/만료/약한 key 거부 | PASS_LOCAL |
| 다른 회원/다른 관리자/가장하기/직접 API/UID 치환 | PASS_LOCAL; 관리자 지위로 우회 불가 |
| 타인/미허용 프로젝트·Worker·범위 없는 작업 | 기존/신규 회귀 PASS_LOCAL |
| SHA/권한/HTTP409/임의 성공 receipt 차단 | PASS_LOCAL |
| 60초 경계/hostile queued frame count/동시 1개/AE 양보 | PASS_LOCAL |
| 비활성화 후 owner cancel·실패 정리/성공 등록 거부 | 실제 설치 Worker 포함 PASS_LOCAL |
| DB role별 table CRUD/RPC 우회·service AE/Native 경로 | 실제 로컬 PostgreSQL/WASM10개 검사 PASS |
| 실제 계정 로그인/실제 운영 RLS/IAM | NOT_RUN; 위 시험의 synthetic ID를 실제 사용자 ID로 승인하지 않음 |

로컬 DB 검사는 PGlite0.6.1의 단일 connection PostgreSQL/WASM이며, 실제 Supabase나 여러 backend의 동시 부하 검사로 표현하지 않는다. CLI3.5.0으로 migration 파일만 생성했다. 이 도구들은 D:의 dev-only 자료이며 제품 npm/Python 의존성·설치 파일에 추가하지 않았다.

## 4. Python 잔여161건 최종 판정

기존 분석 `D:/AIR-Motion-Staging-001-20261206/PYTHON_FAILURE_DECISIONS.json`을 재사용했다. 원래164 중 이전에 해결한3개를 실패 목록에 다시 넣지 않았다. 나머지 **161개 전부 현재 재현**, **26개 근본 원인**, **D150/C9/E2**, UNKNOWN0이다. 각 사례의 테스트 ID·실제 오류·관련 코드·STD/PRO/Worker/보안 영향·기준 재현 자료는 `D:/AIR-Motion-Pilot-Release-001-20261206/FAILURE_MATRIX.json`에 있다.

기준 비교는 기존 pre-motion/motion006/motion007r3 동일 FAIL 증거를 재사용했으며, 이번 단계에서 그 세 기준을 새 worktree로 재시험했다고 주장하지 않는다. 현재 실패 ID 집합은 기존161과 정확히 같다. 오래된 source/fixture 계약과 retired Python 앱 경로를 현 auth-web/중앙 Worker 경로와 대조했다. 현재 Node/Python 관련 검사와 실제 Worker 결과는 별도 근거다. 실패 assertion/테스트를 수정·삭제·skip하거나 제품 guard를 과거 기대에 맞추지 않았다.

| 근본 원인 | 건수 | 분류 |
|---|---:|---|
| legacy_cleanup | 2 | E |
| retired_entrypoint | 12 | D |
| workflow_role | 7 | D |
| storage_contract | 31 | D |
| legacy_sqlite | 7 | C |
| worker_ui_contract | 8 | D |
| vocal_tags | 3 | D |
| confirmed_settings | 5 | D |
| listening_qa | 4 | D |
| engine_policy | 2 | D |
| missing_fixture | 1 | C |
| state_tuple | 1 | D |
| credentials_mock | 1 | C |
| web_ui_contract | 20 | D |
| model_catalog | 7 | D |
| freeze_guard | 2 | D |
| scene_policy | 2 | D |
| plane_guard | 1 | D |
| review_label | 1 | D |
| central_route | 1 | D |
| legacy_template | 2 | D |
| submission_lock | 1 | D |
| topic_claim | 2 | D |
| tts_contract | 13 | D |
| face_refinement | 3 | D |
| translation_contract | 22 | D |


판정: 이161건에서 신규 Native P0/P1을 가리키는 새로운 실행 결함은 확인되지 않았으나 **출시 면제는 모두 CTO_REVIEW_REQUIRED**다. D(오래된 테스트 계약), C(시험 환경), E(retired 앱의 독립 결함) 별도 유지보수 후보로 제시한다. “기존 기준에서도 FAIL” 하나만으로 허용하지 않았으며 현재 경로 근거와 미검증 실제 UI를 함께 기록했다. 별도로 발견한 키 보안 사고·DB 보강·Worker 운영 연결은 이161건 면제에 숨기지 않고 출시 차단으로 유지한다.

첫 축약 시험 사본에는 unchanged root 파일이 없어 collection error13이 났다. 원본 파일을 덮어쓰지 않고 누락된 tracked 파일만 사본에 보충한 뒤 최종 collection error0을 확인했다. 실패 로그도 보존했다. 두 unowned loopback `127.0.0.1:9` I/O 시도는 harness가 차단했으며 운영/유료 서비스 호출은 없다.

## 5. 최신 main 격리 통합

중간 읽기 전용 fetch/조회 기준 `origin/main=f512b2767fc8fbf6479a4e189624f6ba3e0830c1`. 검사 도중 main에 AI채팅/active-project 변경2커밋이 추가되어 기존 cdcb 결과를 최신 결과로 재사용하지 않고 다시 검증했다. 제품 커밋 시점 분기: merge-base `09b8c2a46d7bf0a85b39b54a6a1dea8cebcdb6e2`, main전용12/작업전용47커밋.

실제 detached worktree `D:/AIR-Motion-Pilot-Release-001-20261206/integration`에서 임시 index/commit-tree/merge-tree로 통합 tree를 만들었다. **실제 main/작업 branch merge·reset은 하지 않았다.** 기계적 충돌은 `auth-web/app/std/page.tsx`, `auth-web/components/StdSceneAeEditor.tsx` 2개다. Native 선택/상태/행동과 upstream AI채팅의 현재 프로젝트 및 saveChatInstruction을 모두 보존했다. bubble-layout의 기존 main ffmpeg tracing 설정도 보존했다. 의미 검토상 identity/녹음/queue/PRO 설정을 바꾸지 않았으며 새 chat Python5개도 통과했다.

통합본 타입/build PASS, Node **379PASS/2FAIL**이다.2개는 main에 추가된 `std-ai-chat-browser.cjs`, `std-ai-chat-context-browser.cjs`가 `127.0.0.1:3027`에 접속하다 `ERR_CONNECTION_REFUSED`한 실제 실패다. 기존 거절 서버를 시작하거나 재시도/우회하지 않았다. 이를 skip/PASS로 바꾸지 않았다. 당시 branch Node366 test title은 해당 f512 통합본에 전부 유지되었다. 최종367개는 아래 main83 통합본에서 전부 확인했다. `LATEST_MAIN_UI_RESOLUTION.diff`는 upstream을 기준으로 한 검토용 UI 해결안이며 아직 제품 branch에 main을 병합한 상태는 아니다. 실제 PR 통합 시 재검토가 필요하다.

현재 branch 시험 사본1035개 active-web 파일은 Git EOL 정규화 후 원본과 비교했다. 사본의 유일한 의도된 설정 차이는 webpack disk cache OFF(72자 hook)이며 type/page 검사나 인증을 없애지 않았다. 실제 main 통합본의 추가 tracing은 upstream 변경으로 구분했다.


### 최종 main83 추가 확인

최종 원격 조회는 **83a1cdff169a30b2560c1882e79d55946a760ecc**이며, 위 f512 이후 출력 비율/프로젝트 전환 중 저장 완료가 다른 프로젝트에 적용되지 않도록 하는4커밋을 추가 반영했다. 기존 f512 관측/실패 로그를 지우지 않았다.2개 UI 해결안은 새 출력 설정/세션 guard와 Native를 모두 보존한다. Native 및 기존 AE의 공통 결과 video가 선택된9:16/16:9 비율을 따르도록 실제 제품 코드를 한 줄 보완하고 실제 Chromium 컴포넌트 재생 DOM/비율 전환 회귀1개를 추가했다. 현재 Node367 PASS, 타입/build PASS다.

최종 격리본은 **415 Node PASS/0 FAIL**, 별도 실제 Native 서비스 prepare→canonical Plan의 명시9:16(효과 enabled/disabled) **2 PASS**, 타입/build PASS다. 실제 영상/저장 음성 SHA와 프레임 계약은 바꾸지 않았다. 새 main helper가 기존 frozen adapter에 정확한 비율을 전달하므로 별도 renderer/변환기를 개발하지 않았다. 실제 서버가 필요한 기존chat2개 및 새 output-format-browser1개는 **NOT_RUN**으로 명시적으로 분리했고, 같은 접속 실패/거절 서버 작업을 반복하지 않았다. 이전f512 실행2FAIL은 보존한다. 실제 로그인UAT PASS가 아니다.

main83 Node/test 목록·입력 tree는 MAIN83_INTEGRATION_INPUT.json, integration-main83-*.log/results.json, main83-output-plan.log에 있다. 초기 추가 Plan fixture2개가 render_settings/valid motion 필드를 빠뜨려 실패한 로그도 별도 보존했으며 fixture를 실제 저장 계약에 맞춘 후2PASS를 확인했다. test assertion을 약화하지 않았다. 실제 UI 비율 보완은 출력/음성 시계 변경이 없어 MP4/15분 재렌더는 반복하지 않았다.

## 6. 전체 회귀 결과

| 검사 | 최종 결과 |
|---|---|
| 현재 Node(기존357+보안9+UI1) | 367 PASS /0 FAIL /0 SKIP |
| 최신 main83 통합 Node | auth-web408 PASS + root7 PASS =415 PASS/0 FAIL; 별도 Native 출력 Plan2 PASS; 서버 UI3 NOT_RUN |
| 필수 Python34 및 관련43 | 현재59 PASS에 포함,43의 중복 합산 없음 |
| Python 선택 전체 | unique220:59 PASS/161 FAIL/0 SKIP/0 collection error |
| 위 실패161 단일 실행 | collected209:48 PASS/161 FAIL; subtest 포함 실패 report162 |
| 관련/outbox/packaging | 59 PASS(관련43+outbox5+packaging11) |
| 최신 main 새 Python | 5 PASS/0 FAIL, deprecation warning4 |
| TypeScript / production build | 마지막 portrait 수정 포함 현재 및 최신 main83 통합 모두 PASS; 기존 lint skip 설정 유지 |
| 기존 STD/PRO/AE·SHA·HTTP409 | 관련 계약/회귀 PASS; 실제 운영 제작/After Effects 실행은 NOT_RUN |
| 실제 0.0.8.8 NVENC/CPU/취소/철회/복구/outbox | 6개 PASS_LOCAL |
| 실제 STD 인증 UI | BLOCKED/NOT_RUN; 컴포넌트/API/영상 재생 시험으로 대체 PASS 금지 |
| 전체2391 등 시스템 전수 통계 | 이 단계 미재실행; 기존 전수 결과 보존, 새 총계 추정 없음 |

예전 original35 검사는 기존 증거를 보존한다. 이번 요구의 필수34/관련43과 original35 별도 새 실행을 혼동하지 않는다. 단순 collection/manifest 생성 대신 실제 설치 Worker와 MP4 전체 decode/receipt/씬 적용/브라우저 private 결과 재생을 확인했다. 신규 AI/TTS0회, AfterFX/aerender0회, 운영 queue/DB0회다.

## 7. 실제 MP4와 Worker0.0.8.8 호환성

기존 설치 `D:/AIR-Motion-Isolated-Staging-Final-9098d79a/install`의 Manager/render Worker를 사용했다. host PATH fallback을 제거한 채 설치 runtime Node/Chromium/FFmpeg로 출력했다. 현재 설치 파일 SHA256은 `7893159e3a6a85635eed8971d227f0ad95ed9f0b074b688ac383e8c0e967f29b`이며 이번 단계에 교체/버전 증가/재설치를 하지 않았다.

- `D:/AIR-Motion-Pilot-Release-001-20261206/installed/nvenc/scene8-central-native-24fps.mp4`
- `D:/AIR-Motion-Pilot-Release-001-20261206/installed/cpu/scene8-central-native-24fps.mp4`
- recovery/outbox-restart에도 검증용 실제 MP4 보존.

출력1920×1080,24fps CFR,203프레임/8.458333초, 샘플 clock 기준 음성 offset0, 전체 decode PASS. NVENC 결과 SHA256 `15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635`. CPU는 실제 NVENC 실패에서 libx264 fallback을 검증했다. 캐시된 이전 MP4를 성공 근거로 재사용하지 않았다.

표준 취소는 CANCELED/출력 없음. 철회 시험은 실제25프레임 후 두 gate를 끄고 owner cancel을 수행했다. Worker는 FAILED/AIR_MOTION_PERMISSION_DENIED(lease lost), 서버 canceled/ack abandoned, full/partial MP4 없음이다. 표준 사용자 취소와 철회 실패를 같은 상태로 기록하지 않는다. 강제 종료 복구 후1회 완료, 완료응답 유실 후 outbox 재시작은 metricsSHA/mtime 유지로 재렌더 없음도 확인했다. owned Manager는 정상 종료했다.

서버·Auth·Storage/GCS·DB는 소유 로컬 어댑터다. **실제 사용자 로그인/클라우드 queue 성공이 아니다.** 기존 15분/무협5종/서진·도겸 원화·음성·영상은 보존했고 새 장편/작품을 생성하지 않았다. 어린이 만화 승인 자산은 확보되지 않아 NOT_RUN이며 fixture를 실제 작품으로 승인하지 않는다.

## 8. 라이선스 및 패키지 보안

실제888 설치본의 Node24.5.0/Chromium149.0.7827.55/FFmpeg7.1 Gyan 및 npm/Python 고지 파일을 SHA로 재확인했다. 이전 npm10/Python182 목록을 재사용하며 제품 runtime 의존성은 변경하지 않았다. 누락된 전체 GPLv3는 source builder에서 보완했고35149bytes/SHA `3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986`, 원본 short notice 보존/변조 거부/비밀파일 거부5개 추가 시험 PASS다.

현재888에 이 새 고지가 포함되었다고 주장하지 않는다. 향후 승인된 기존 Worker 정상 패키징에 적용/검증해야 한다. 정확한 FFmpeg·외부 library 대응 소스/소스 제공 방식, libx264 재배포·특허, Chromium component/폰트, frozen Python GPL/LGPL 재링크/소스 및 MPL 조건, win10toast0.9 출처, vendor signature9개/코드 서명은 **REVIEW_REQUIRED**다. 자동 목록 검사만으로 법률 승인을 만들지 않는다.

근거: [FFmpeg legal](https://ffmpeg.org/legal.html), [실제 Node24.5.0 LICENSE](https://raw.githubusercontent.com/nodejs/node/v24.5.0/LICENSE), [GNU GPLv3](https://www.gnu.org/licenses/gpl-3.0.txt). 실제 포함 파일·SHA·남은 요건은 `LICENSE_REVIEW.json`에 있다. 외부 배포 불가를 유지한다.

## 9. 필요한 DB 변경 및 Worker 업데이트

migration `20261206093313_secure_motion_pilot_control_tables.sql`은 server-only control table/RPC 권한 보강이다. 기존 DB 값·회원 tier/token·PRO 모델·queue 계약은 변경하지 않는다. operating apply 전 `supabase/diagnostics/motion_pilot_control_acl_preflight.sql`로 대상2table/정해진 RPC의 schema·ACL·policy만 읽고 현재 direct-client/Worker 역할을 확인해야 한다. payload/자산/설정 비밀값 전수 조회는 하지 않는다. liveACL 미확인 상태를 안전 판정으로 바꾸지 않는다.

**888은 TEST-ONLY/NOT-FOR-PRODUCTION**이며 operating origin 차단을 유지했다. 이 보호를 우회해 시험 계정 운영 사용으로 전환하지 않는다. 기존 AIR Worker의 승인된 정상 배포 절차에 현재 Native capability/runtime와 고지 수정을 연결하고 별도 qualification/승인을 받아야 한다. 별도 Motion Worker나 서버를 만들지 않는다. 현재 operating Worker는 그대로다.

## 10. PR 준비 상태와 변경 자료

제품 코드 로컬 커밋 완료. 변경/커밋 목록·검토용 diff·main 해결안·회귀/보안/라이선스·DB/Worker/롤백 계획을 `D:/AIR-Motion-Pilot-Release-001-20261206/PR_DRAFT.md` 및 review ZIP으로 준비한다. 실제 push/PR/merge는 하지 않았다.

대용량 영상/installer/dev runtime/node_modules/.next/비밀키를 새 커밋에 추가하지 않았다. 기존 tracked6MB `AIR_MOTION_007R3B_FAILURE_MATRIX.json`은 사용자 보존 자료로 그대로 두었고 PR size 검토 대상으로 표시했다. 원격 이력의 키가 소거되었다고 인증하지 않는다. **모든 diff는 `.wallet_key` 내용 삭제 hunk를 제외한 보안 검토용**이며 별도 삭제 메타데이터로 생략을 명시한다. 불특정 외부에 전달하기 전 보안 담당자 확인이 필요하다.

## 11. 향후 실제 파일럿 순서 — 지금 실행 금지

1. wallet incident 소유자/사용 이력 조사 및 필요시 교체·이력 대응을 먼저 결정한다. Git에서 숨기는 것만으로 해결하지 않는다.
2.161건 유지보수 분리·보안/라이선스·main UI 해결안을 CTO가 검토한다. 승인된 실제 schema/ACL 및 구 Worker direct-client를 읽기 확인하고 migration 순서/영향을 승인한다.
3. 비밀정보/대용량 감사 후 **별도 push/PR 승인**을 받고 main 통합·코드 검토한다. 현재는 자료만 준비했다.
4. 명시적 DB 변경/웹 배포/Worker 변경 승인 후 보강 migration, 기존 웹/기존 Worker 정상 패키지를 검증된 순서로 적용한다. 모든 Native gate OFF를 유지하며 AE/일반 회원 거부를 먼저 확인한다.
5. 실제 승인 계정의 불변 UID·시험 전용 project IDs·시험 Worker ID/capability를 확정한다. 예시 fixture UUID를 운영 값으로 사용하지 않는다. 설정은 기존 global_settings/feature flag를 사용한다.
6. 별도 활성화 승인 후 오직 해당 계정/프로젝트/Worker에서만 Native를 켜고60초·동시1개로 로그인→효과/저장음성/준비→claim→실제 MP4→receipt→씬 적용/재생→재제작/취소를 UAT한다. 일반 회원/다른 관리자 거부와 기존 AE 제작을 함께 확인한다.
7. 무협/실제 대사 영상에 대한 사용자의 시각·청취 평가를 받는다.3포즈 음량 기반 립싱크를 음소 정밀 동기로 표현하지 않는다. 성능의 내부 파일럿 허용과 정식 운영 예외 승인은 구분한다.

## 12. 남은 출시 차단 / 사용자 승인 필요 사항

| 항목 | 상태 | 다음 조치 성격 |
|---|---|---|
| 기존 tracked wallet key | P0 OPEN, 사용 UNKNOWN | 소유자 조사/필요시 키·자금·이력 대응; 삭제만으로 완료 불가 |
| DB table/RPC 직접 접근 방어 | 로컬 수정/SQL검사 PASS, live미적용 | 실제 ACL/direct-client 검증 및 승인된 적용 필요 |
| 정상 Worker operating 연결/전체 GPL 고지 | ENGINEERING_REQUIRED | 기존 정상 패키징 qualification;888 guard 우회 금지 |
| 실제 STD 로그인 UAT | BLOCKED/NOT_RUN | 승인된 실행 환경에서 실제 절차; 거절 서버 재시도 금지 |
| 최신 main 실제 통합/서버 UI3 | 격리415+2PASS/서버 UI3 NOT_RUN(이전2FAIL 보존) | 검토용 UI 해결안 PR 반영/서버 허용 환경 재검증 |
| Python161 제외 후보 | CTO_REVIEW_REQUIRED | 개별/그룹별 근거 검토, 일괄 허용 없음 |
| 재배포 라이선스/대응 소스 | REVIEW_REQUIRED/BLOCKED | 법률/소스 제공 및 패키지 최종 확인 |
| 실제 작품 품질·어린이 만화 | 사용자 승인 대기 / NOT_RUN | 실제 이미지·청취 검수, 기존 승인 자산 확보 |
| 정식 성능 예외·배포/활성화 | 별도 승인 필요 | 내부 파일럿 허용을 정식 출시로 확대하지 않음 |

사용자 승인만 남은 항목과 추가 기술/실행 검증이 필요한 항목을 위처럼 분리했다. 미적용 보안 변경이나 Worker 운영 연결을 단순 품질 승인 대기로 위장하지 않는다.

## 13. 롤백 및 보존

Native부터 비활성화하고 기존 owner cancel/lease 종료/부분 출력 정리를 확인한다. AE 및 검증 완료된 소유자 MP4/원본 음성은 보존한다. 기존 승인 웹/Worker 버전 복귀는 별도 배포·교체 승인을 받아 수행한다. 운영 Native를 지금 활성화하지 않았다.

로컬 코드 되돌림은 이 제품 커밋을 기준으로 **필요한 web 동작만 검토해 선택적으로** 준비한다. `.wallet_key` 삭제/ignore를 되돌리는 전체 revert나 과거 blob 복원은 하지 않는다. DB ACL/RLS를 anon/authenticated 공개로 되돌려 호환성을 해결하지 않는다. license 고지와 비밀파일 배제도 유지한다. reset/clean/강제push/main 변경은 금지한다. 현재 원본 key/미커밋25개 자료는 SHA로 보존한다.

## 14. 로컬 커밋 및 검토 자료

제품 수정: `89b148cc923c81cae7ce2c3b22a1a903ee13cc9f` 및 `6006804b50d8e2ff60553271efbe6f480e3f702d`. 이 보고서와 gate 갱신을 별도 로컬 문서 커밋하며, 자기참조 SHA 수정 반복 없이 **최종 HEAD는 `D:/AIR-Motion-Pilot-Release-001-20261206/commit-evidence.json` 및 최종 사용자 보고**에 기록한다. 검토 자료는 같은 D: 폴더의 `AIR_MOTION_PILOT_RELEASE_001_REVIEW.zip`, `AIR_MOTION_PILOT_RELEASE_001.diff`, `PR_FULL_REDACTED.diff`, `LATEST_MAIN_UI_RESOLUTION.diff`, `FAILURE_MATRIX.json`, `LICENSE_REVIEW.json`, `VALIDATION_SUMMARY.json`에 보존한다.

정식 출시, 실제 PR 생성, operating 변경 및 MOTION-008B는 승인되지 않았다.
