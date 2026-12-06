# AIR-MOTION-SECURITY-CLEARANCE-001 완료 보고

2026-12-06 KST · ibnetsoft/mytube · codex/air-motion-phase1.
기준 ffde9c789543a4c06fc1dcf82b953a04212e5c70. 제품 수정 512eca6427c32d1bca9cd5c23e44e6934fc33a9e.

## 결론

**로컬 코드 보완·검증은 수행했으나 보안 차단은 해제하지 않는다. 실제 PR 생성·출시 불가다.** 공개 저장소의 실제 EVM 지갑 개인키와 service_role JWT 이력 노출을 확인했다. 자금 사용 및 JWT 폐기 여부는 UNKNOWN이다. 소스에서 비밀값을 지운 사실을 키 회수/이력 정리로 간주하지 않는다. 키 폐기·자산 이전·history rewrite·push·PR·운영 DB/queue·배포·Worker 교체·Native 활성화는 수행하지 않았다.

## 1. 코드 수정으로 해결한 결함

1. **3개 helper의 하드코딩 service_role 제거**: `_dev/find_user.py`, `_dev/upload_exe.py`, `auth-web/check_schema.js`. 서버 환경 변수만 받고 fallback key/운영 URL/고정 profile target을 제거했다. 쓰기 도구는 명시적 apply와 대상 설정을 요구하고 import만으로 실행하지 않는다. HTTPS·응답/예외의 비밀값 비출력을 검증했다. 기존 profile 수선 payload의 tier/잔액 정책은 바꾸지 않았고 실제 실행하지 않았다. retired AIRStudio 배포 기능을 재개하지 않았다.
2. **lease 실제 결함**: 기존0227D 갱신 함수는 UPDATE가 거부돼도 같은 lease 행을 반환했고, 완료 함수는 Worker/instance/만료 검사가 부족했다. 실제 local SQL로 각각 재현했다. 기존3개 RPC 서명/상태/queue/event 계약을 유지한 새 migration으로 exact actor·활성 상태·만료·row lock·idempotent replay를 보강했다. AE renew/progress HTTP도 서버가 인증한 Worker ID/type/instance/lease를 확인한다. Native의 기존 cohort/receipt 검증을 제거하지 않았다.
3. **파일명만 확인하던 패키징 방어**: innocuous JSON으로 이름을 바꾼 wallet/private key, privileged JWT, Worker token 등을 검출한다. ZIP은 메모리에서 bounded 검사하며 경로 추출/임시 삭제를 하지 않는다. 읽기 실패/손상/중첩/상한 초과를 clean으로 기록하지 않는다. 결과는 유형·위치·fingerprint만 포함한다. PEM header 문서/실제 body, CSS mask/SSH 이름을 구분하는 부정 검사도 추가했다. 실제 강한 key형태나 vendor 키를 자동 면제하지 않는다.
4. **패키지 로그 혼입**: 실제888 manifest9066개 중 debug.log1개가 실행 후 바뀐 것을 발견했다.9065개는 일치했다. 기존 설치본을 고치지 않고 새 source builder에서 로그 혼입을 거부하며 CDP version preflight의 CHROME_LOG_FILE을 payload 밖으로 보낸다. 별도 소유 runtime 링크 사본의 실제 Chromium 실행/정상 종료로 검증했다. 프로그램 바이너리 원본을 바꾸지 않았다.
5. **전체 GPL 누락 방어**: 기존 isolated builder뿐 아니라 정상 AIRWorker.spec/AIRWorker_onedir.spec도 동일 SHA-pinned GPL 입력을 쓰도록 연결했다. vendor cache의 짧은 -L 문구를 전체 GPL로 잘못 채택하지 않는다. 기존888은 재빌드하지 않았다.

실제 제품/패키징/검사 변경20파일:

- `_dev/find_user.py`
- `_dev/upload_exe.py`
- `auth-web/app/api/worker-central/jobs/[jobId]/progress/route.ts`
- `auth-web/app/api/worker-central/jobs/[jobId]/renew/route.ts`
- `auth-web/check_schema.js`
- `auth-web/tests/security-operator-helpers.cjs`
- `auth-web/tests/security-render-lease.cjs`
- `packaging/windows/AIRWorker.spec`
- `packaging/windows/AIRWorker_onedir.spec`
- `scripts/air_motion_pilot_sql_qa.cjs`
- `scripts/air_motion_secret_guard.py`
- `scripts/air_worker_license_inputs.py`
- `scripts/build_air_worker_isolated.py`
- `supabase/diagnostics/motion_pilot_safe_rollback.sql`
- `supabase/migrations/20261206093313_secure_motion_pilot_control_tables.sql`
- `supabase/migrations/20261206110335_harden_render_lease_transitions.sql`
- `tests/test_air_motion_secret_guard.py`
- `tests/test_air_worker_license_inputs.py`
- `tests/test_isolated_build_inputs.py`
- `tests/test_security_operator_helpers.py`

## 2. .wallet_key 사용 목적 및 실제 사용 판정

- `eth_account.Account.from_key`로 로컬에서만 계산했으며 저장 주소와 일치했다. API 인증 문자열이 아니라 **실제 EVM/BEP20 호환 지갑 개인키**다. 키/주소 값을 출력하지 않았다.
- 최초 추가: **db6ce669cf290420071d626d66734c74b2761045**, 2026-06-21 09:21:25 +09:00, `feat: implement centralized withdrawal system and update web admin UI`.
- 당시 `services/auth_service.py:get_or_create_wallet_info`는 프로젝트 루트 `.wallet_key`를 읽거나 `services.crypto_service.generate_bep20_wallet`로 생성했다. settings/withdraw 및 pages의 지갑 화면에서 호출되는 실행 가능한 앱 경로였다. 정산 history/withdrawal 합계와 지갑 주소 동기화에 사용하도록 작성됐다. 이 source 호출 가능성을 실제 자금 사용/실제 실행 로그로 과장하지 않는다.
- 현재 config.WALLET_KEY_PATH는 LOCALAPPDATA/AIRStudio/.wallet_key이며, LOCALAPPDATA→USERPROFILE→BASE_DIR/air_data 순으로 정해진다. 해당 현재 파일은 노출된 root 파일과 private key/address 모두 다르다. 현재 auth-web/Native renderer가 root 파일을 읽는 참조는 확인되지 않았다. 기존 web walletStage1은 별도 서버 계약이다.
- C:/Projects/air-motion-phase1 및 원래 LongformGenerator checkout의 root 파일은 같은 원본이다. 원본 파일/바이트/SHA를 보존했고 원래 main checkout은 수정하지 않았다.
- **자금·거래/체인 사용 UNKNOWN, test-only 근거 없음, 폐기·회수 근거 없음.** 키를 외부로 보내거나 체인/잔액을 조회하지 않았다. 공개 키 노출만으로 악용/도난이 발생했다고 주장하지 않는다.

상세 위치/참조·비교 bool·최초 commit·refs는 `WALLET_INVESTIGATION.json`에 있다. 실제 값이나 주소는 넣지 않았다.

## 3. 실제 노출 범위 및 추가 비밀정보

GitHub repository metadata의 private=false/visibility=public을 확인했다. 당시 read-only server main83a1cdff의 wallet blob은 보존 원본과 일치했다. 따라서 공개 노출이 확인된다. 처음 공개/푸시된 시점은 UNKNOWN이며 commit 날짜를 공개 시작으로 단정하지 않는다.

로컬103 remote-tracking refs/16tags에 최초 추가 commit이 포함된다. 이는 캐시된 ref 목록이며 현재 원격103branch가 모두 살아 있다는 뜻은 아니다. 서버 main 및 조회한2tag의 존재를 확인했다. 현재 metadata의 fork0은 과거 clone/cache0의 증거가 아니다. 로컬에서 wallet path의 내용 blob은1종이었다. 삭제 commit89b148cc 이후 작업 branch 현재 tree에는 추적되지 않고 root .gitignore 및 패키징 제외가 적용된다. **원격/history는 그대로다.**

접근 가능한 Git blob14575개/3,362,446,236bytes를 값 출력 없이 검사했다.64MiB 초과 skip0/검사 error0이며 이후 fetch된 새 remote delta54blob 및 전체 reachable commit message도 추가 검사했다. 임의 인코딩·암호화·과거 압축 바이너리 전체 해제를 완료했다고 주장하지 않는다.

추가 확인:

| 대상 | 판정 |
|---|---|
| helper3개의 동일 privileged JWT | role=service_role, exp claim이 현재 이전이 아님. 서명·유효/폐기 UNKNOWN. 외부 인증 시도 없음. 현재 source literal 제거, 공개 history 유지 |
| DashboardContent PEM marker | 입력 placeholder로, 실제 key body 없음. 값 유출로 분류하지 않음 |
| 기존 Claude routing test의 후보 | 명시적인 synthetic unit fixture; 실제 provider 호출/인증이 아님. 실제 JWT/wallet 면제 근거로 쓰지 않음 |
| 과거 chrome_profile_flow cache4후보 |1개는 CSS mask의 토큰 경계 오탐 확인.3개 Google client-key 형태는 소유·제한 UNKNOWN/REVIEW_REQUIRED. 현재 tree에는 없음 |
| 실제888 vendor 후보9개 | Chromium3, frozen yt_dlp6. binary/source provenance fingerprint를 보존했지만 재배포/보안 면제하지 않음 |

현재 tree 검사4625파일에서 노출 wallet/service JWT 값0, privileged JWT literal0을 확인했다. 이후 추가된 lease/검사 코드와 최종 diff/보고서/ZIP도 별도 검사한다. 단순 grep0을 모든 잠재 비밀정보 부재나 전체 history clean으로 표현하지 않는다. 상세 `REDACTED_SECRET_SCAN.json`, `CURRENT_TREE_SECRET_RECHECK.json`, `HISTORICAL_BROWSER_CACHE_REVIEW.json`, `ADDITIONAL_PRIVILEGED_KEY.json`, `NEW_REMOTE_SECRET_SCAN.json`.

## 4. 사용자가 직접 처리할 보안 조치

지갑 사용 여부는 기존 답변 “사용 여부 모름”을 유지한다. 사용자가 신뢰할 수 있는 지갑/보안 담당자와 관련 체인의 자산 및 향후 입금/지급 참조를 확인해야 한다. 자산이 있다면 노출되지 않은 안전한 새 지갑으로 이전해야 한다. Codex는 지갑 import/키 생성·교체/서명/전송을 하지 않았다. 원본 키 파일도 삭제하지 않았다. 지갑 개인키는 단순 비밀번호 변경이나 파일 삭제로 회수되지 않는다. [MetaMask 공식 안내](https://support.metamask.io/stay-safe/protect-yourself/how-to-report-a-scam)

Supabase 담당자는 해당 legacy JWT의 회전/폐기 이력을 확인해야 한다. 아직 유효하면 교체·폐기하고 web/Worker/기존 인증에 미치는 영향을 검토해야 한다. legacy 키 변경이 다른 키/세션에 무영향이라고 가정하지 않는다. 실제 키를 대화/보고서에 보내지 말고 회전·폐기 증거만 확인한다. [Supabase API key 안내](https://supabase.com/docs/guides/getting-started/api-keys)

`GIT_SECRET_REMEDIATION_PLAN.md`에는 제한된 새 정리 사본, 키 보호, refs/tag/PR/cache/협업자 조정, filter-repo 계획 형태 및 검증을 정리했다. 실제 filter-repo/history rewrite/force push/branch 삭제/키 폐기/전송은 승인하지도 실행하지도 않았다. 키 회수와 이력 정리는 별개이며, 원격 저장소를 비공개로 바꾸는 것만으로 기존 노출이 되돌아가지 않는다. [GitHub 공식 사고 대응](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)

## 5. Python161건 최종 판정

기존 FAILURE_MATRIX를 재분석하지 않고 개별 오류·기준3곳 재현·제품 경로/영향을 보존했다. **D150/C9/E2,26그룹,UNKNOWN0**, 출시 면제 승인0이다. 독립적인 기존 결함/오래된 시험 계약/환경 문제는 근거 있는 별도 유지보수 후보이며 CTO 판단 대상이다.

이번161개 전체를 다시 실행하거나 새 시스템 전수 통계를 추정하지 않았다. 관련59개와 필수34를 포함해81개를 실제 재검사했다. source helper key와 실제 lease 결함은 기존161목록 밖에서 새로 확인한 출시 관련 문제로 별도 수정했다. 이를 “기존 결함” 면제로 숨기지 않았다. 세부 `PYTHON_FAILURE_REVIEW.json`; 기존 baseline/각 실패 증거는 원본 파일 SHA 참조와 함께 보존했다.

## 6. DB 보강 및 안전 복귀

운영 DB는 읽기/쓰기/apply하지 않았다. actual Supabase schema/RLS/IAM과 old direct-client 목록은 아직 검증 대상이다.

기존 global_settings/remote_render_queue/RPC server-only migration과 새 `20261206110335_harden_render_lease_transitions.sql`을 순서대로 적용하는 로컬 SQL 검사 **19 PASS**:

- 지정 사용자/프로젝트/Worker·60초·동시 Native1개·기존 AE 양보는 기존/신규 Node 서비스 및 기존 claim RPC로 검증.
- 실제 기존 renewal/outcome 결함을 재현한 뒤 보강3RPC를 적용. expiry/worker/instance/lease mismatch, 잘못된 progress transition, canceled/late completion 거부.
- 같은 완료 요청은 한번만 반영하고 재전송을 ACK; hash 변경·foreign replay는409. row lock을 먼저 잡고 idempotency를 확인한다.
- named-role default EXECUTE가 PUBLIC revoke만으로 남는 조건, anon/auth table CRUD/RPC 차단, service_role 정상 동작, idempotent migration을 검증.
- safe rollback은 policy.enabled만 false로 하며 scope/jobs/receipt/ACL을 보존. malformed JSON은 transaction abort로 fail closed.

로컬 PGlite 단일 PostgreSQL/WASM connection이므로 실제 Supabase/여러 backend 동시 부하 시험은 아니다. Node fixture RPC만으로 SQL 성공을 대신하지 않고 실제0227D/0235 함수 구현을 사용했다.5arg legacy claim stub는 ACL signature 검사에만 사용했다.

`DB_APPLY_ROLLBACK_PLAN.md`의 순서: 기존0227D tables/RLS·0235 claim 존재 확인 → bounded read-only preflight → 승인된 변경창에서0933 control ACL →1103 lease 보강 → 승인된 web/기존 Worker 계약 확인. 두 준비 migration은 lock_timeout3s/statement_timeout10s이며 기존 업무 row를 수정하지 않는다. 실제 적용 전 새 claim 제어/기존 작업 drain 및 DDL 영향 검토가 필요하다.

`supabase/diagnostics/motion_pilot_safe_rollback.sql`은 Native 비활성화만 한다. 기존 owner cancel/lease cleanup을 사용하며 SQL로 결과/lease를 임의 수정하지 않는다. 공개 grants나 취약한 옛 RPC 복원은 복귀 방법으로 제공하지 않는다. live 적용은 별도 승인 사항이다.

## 7. 라이선스 및 실제888 설치본

실제 설치 payload9066파일/약2.286GB를 읽고 frozen Python13007모듈을 실행 없이 풀어 검사했다. 원래 manifest9065개 일치/1개 runtime/chromium/debug.log 변경을 명시했다. 해당 mutable log는 기존 local test 실행으로 바뀌며 바이너리 tamper로 단정하지 않는다. 누락/불일치를 조용히 PASS 처리하지 않았다.

원래 wallet 및 helper service JWT 값은 payload/압축 Python에서0 match다. PEM marker26개에 실제 key body는 없었다. broad provider signature는 구조/경계를 재검토했고 **강한 vendor 후보9개는 REVIEW_REQUIRED 유지**다. 새 content guard도 strong runtime key 형태에서 fail closed이며, 근거·승인 없는 whitelist로 새 패키지를 통과시키지 않는다. 이 검토로 현재888을 clean distribution으로 인증하지 않는다.

Node24.5.0 MIT/부속고지, Chromium149.0.7827.55 BSD/component, FFmpeg7.1Gyan의 GPLv3/libx264, npm10/Python182 기존 inventory를 재사용했다. 전체 GPL35149bytes/SHA3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986을 source에서 normal/isolated 양쪽에 연결했다. 실제888에는 여전히 전체 GPL 고지가 없고 설치 파일은 재빌드/교체/버전 증가하지 않았다.

정확 대응 FFmpeg/외부 library source·빌드 변경/소스 제공 방법 준비, libx264 재배포/특허, Chromium component/폰트, frozen GPL/LGPL/MPL Python 의무와 vendor signature9개 검토가 필요하다. **고지 source 수정은 완료, 대응 소스 제공·새 패키지 qualification은 추가 기술/공급망 작업, 법률 판단·재배포 허용은 별도 승인**이다. 이를 단순 사용자 품질 승인만 남은 것으로 표현하지 않는다. [FFmpeg legal](https://ffmpeg.org/legal.html)

## 8. 회귀 결과와 실제 MP4

| 검사 | 결과 |
|---|---|
| 기존367+신규 operator3+AE lease2 Node |372 PASS/0 FAIL/0 SKIP |
| 기존 main83 결합415+신규5 Node |420 PASS/0 FAIL(413 auth-web+7root) |
| 기존 output format→Native Plan |2 PASS |
| 관련 Python59+보안/패키징22 |81 PASS/0 FAIL/0 SKIP/0 collection error, 필수34 포함 |
| local actual SQL/role/rollback |19 PASS |
| TypeScript / production build |현재/기존 main83 결합 모두 PASS; 기존 lint skip 설정 유지 |
| 설치888 최소 Native MP4 |PASS:1080p/24fps CFR/203frame/8.458333s, decode·receipt·씬 적용·private playback |
| 기존 CPU fallback/취소/복구6종 |기존 실제 설치 증거/asset·runtime SHA 재사용. 장편/설치 시험 불필요 반복 없음 |
| 실제 STD 로그인UAT / server UI3 |BLOCKED/NOT_RUN. 과거 거절 작업 재시작/우회 없음 |
| 기존161전체·시스템 전수 |이번 미재실행, 기존 판정/실패 그대로 유지 |

새 영상 `D:/AIR-Motion-Security-Clearance-001-20261206/installed-native/scene8-central-native-24fps.mp4`, SHA15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635,961125bytes. 실제 installed Manager/render Worker를 사용했고 reused_verified_output=false다. 실제 production DB는 사용하지 않았다. 이 protocol/API fixture를 실제 사용자 로그인이나 작품 품질 승인으로 대체하지 않는다. 사용자 시각·청취 승인, 어린이 만화/실제 장편 대사는 기존 보류 상태다.

초기 unqualified dependency junction에 pinned opentype.js가 없어 scope별15개 Node 실패가 났다. 이전 검증 dependency와 현재 lockfile 일치를 확인해 소유 링크만 교체하고 기존 링크/실패 로그를 보존한 뒤 전체 통과했다. 초기 test harness의 실행 경로/exports 오류 및 local SQL fixture의 service-role table grant 누락도 최종 성공과 분리 기록했다. assertion/test 삭제·무조건 성공·skip/xfail·보안 guard 완화로 통과시키지 않았다.

기존367/415 test title 보존과 현재 web source1038파일 비교를 확인했다. Git EOL 정규화와 사본의 webpack disk-cache OFF 외에는 active web source 차이가 없다. 관련 빌드를 통과했고 유형/페이지 검사를 제거하지 않았다. 첫 커밋의 추가 공백2곳은 후속 문서 커밋에서 정리하며 동작은 바꾸지 않았다.

## 9. PR 자료 및 main 기준

기존 PR_DRAFT.md 원본은 새 증거 폴더에 먼저 보존한 뒤 요청대로 갱신한다. 변경/커밋 목록, redacted phase/전체 PR diff, 검사 JSON·로그, schema/rollback·보안 조치 계획을 준비한다. 원격 push/PR 생성은 하지 않는다.

이번 유지 검증의 main 기준은 기존 검증83a1cdff다. 작업 중 원격에는7538346e까지 새 shorts/chat/표지 변경이 추가됐다. 새 delta54blob/commit messages의 보안 검사에서는 추가 match0이지만 **그 새 기능의 의미상 통합을 PASS로 기록하지 않는다**. branch/main merge는 하지 않았고 실제 PR 전 당시 최신main 통합·승인이 필요하다. 관련 관측/범위는 REMOTE_MAIN_OBSERVATION.json/NEW_REMOTE_SECRET_SCAN.json에 있다. 무제한 새 기능 개발로 범위를 확대하지 않았다.

review diff는 wallet 삭제 hunk를 제외하고3helper의 과거 JWT 등 민감 문자열을 **메모리에서 치환한 검토본**이다. 원본 적용용 raw patch가 아니며 redaction metadata를 첨부한다. Git parent/history에 값이 존재하므로 local clean tree가 history clean이나 실제 PR 생성 승인이라는 뜻은 아니다. 영상/exe/ZIP/node_modules/.next/비밀값은 새 Git 커밋에 넣지 않는다.

## 10. 남은 차단 조건

- P0 wallet: 실제 자산 사용/안전 이전·폐기 근거와 공개 이력 대응 미확정.
- P0 service_role: 유효/폐기 UNKNOWN, 공개 이력 회수 미확정. source 제거만으로 면제 불가.
- 3cache 후보 및9vendor 후보 소유/제한·재배포 검토. 자동 허용하지 않음.
- 보강 DB/lease migration은 운영 미적용. 실제 ACL·기존 client·적용창·정상 Worker 연결 qualification이 필요.
- 최신 remote 기능과의 최종 의미 통합, 실제 STD 인증UAT가 필요. 미실행을 PASS 처리하지 않음.
- FFmpeg 대응 소스/최종 package qualification·라이선스 승인,161건 CTO 판정, 실제 작품/운영 성능 승인 유지.

실제 코드로 해결한 lease/내용 검사/helper 결함과 키 회수·이력·운영 검증 항목을 구분했다. 살아 있는 키를 승인만으로 안전하다고 선언하지 않는다. 보안 차단을 해제하지 않으며 정식 출시/008B는 불가다.

## 11. 필요한 승인 및 롤백

지갑 자산 확인/이전 범위, Supabase 키 교체·폐기/사용처 영향, 보호된 이력 정리 사본과 refs/force 작업, 대응 source/재배포, 실제 환경 확인 및 DB/웹/Worker 변경·UAT·Native 활성화는 각각 명시적 승인이 필요하다. 현재 실행 허용은 로컬 수정·시험·커밋뿐이다.

복귀 시 Native부터 OFF와 exact owner cancel을 유지한다. 이전 UI/Worker로 돌아가더라도 secret 삭제·패키지 검사·강화된 ACL/RPC/서버 lease guard를 보존하는 선택적 복귀만 검토한다. **제품 커밋 전체 revert로 하드코딩 JWT를 되살리거나 root wallet 파일을 추적 복구하지 않는다.** 운영 변경/강제 reset/clean은 하지 않았다. 기존 main/미커밋26개/원본 키·assets·영상·설치 파일·이전 review ZIP을 보존한다.

## 12. 로컬 HEAD 및 산출물

제품 구현512eca6427c32d1bca9cd5c23e44e6934fc33a9e. 이 보고서/gate/공백 정리는 후속 로컬 커밋한다. 자기참조 SHA 갱신 반복 없이 최종 HEAD는 `D:/AIR-Motion-Security-Clearance-001-20261206/commit-evidence.json`과 최종 사용자 보고에 기록한다.

산출물: 본 보고서, 갱신 RELEASE_GATE_MATRIX, PR_DRAFT.md, SECURITY_FINDINGS.json, WALLET_INVESTIGATION.json, secret scan/161재사용판정/license/DB계획 JSON·MD, redacted diff, 시험 증거와 검토 ZIP. 실제 PR 생성 가능 여부는 **BLOCKED**다.
