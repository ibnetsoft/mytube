# AIR-SECURITY-INCIDENT-001 — 보안 사고 대응 보고서

조사일: 2026-12-06 KST. 저장소 `ibnetsoft/mytube`, 브랜치 `codex/air-motion-phase1`.
기준 HEAD: `0a325aa3bce5d89d479b6d6c0b2a0919af0f4607`.
제품 보안 수정 커밋: `763ed08d1e3da2a6b2c094b8c6d5ba9a6050f813`.
증거 디렉터리: `D:/AIR-Security-Incident-001-20261206`.

**판정: SECURITY BLOCKED. 키 폐기·운영 변경·출시 승인은 수행하지 않았다.**
관리 API의 현재 legacy service_role 키는 공개 Git 이력의 키와 동일하다. 같은 발급 시각의 privileged API key가 최근 성공한 감사 기록도 확인했다. 키를 직접 인증에 사용한 검사는 하지 않았다. 지갑·provider 키·개인정보의 실제 탈취 여부는 확정하지 않았다.

## 1. 지갑 공개 주소 및 사용 목적

- 공개 주소: `0xE9515C76f45E0e8bA33FC6cB98f4658DA8C94465`.
- `.wallet_key`를 로컬 메모리에서 읽어 `eth_account.Account.from_key`로 공개 주소만 계산했다. 저장 주소와 일치한다. 개인키·시드·복구 문구는 출력하지 않았다. 거래 서명 및 자산 이전은 0회다.
- `services/crypto_service.py:generate_bep20_wallet`의 설계상 BEP20/BSC용 EVM 키다. 같은 공개 주소가 Ethereum 등 다른 EVM 체인에서도 성립하므로, 키만으로 실제 사용 체인을 단정할 수 없다.
- 최초 추가: `db6ce669cf290420071d626d66734c74b2761045`, 2026-06-21 09:21:25 KST. 당시 `services/auth_service.py:get_or_create_wallet_info`가 저장소 루트 파일을 읽었고, `app/routers/pages.py` 지갑 화면과 `app/routers/settings.py:request_withdrawal`에서 사용했다.
- 현재 레거시 앱은 `config.WALLET_KEY_PATH`의 사용자 로컬 파일을 읽는다. 출금 신청은 내부 정산 잔액을 계산해 요청을 등록하는 경로다. 조사한 경로에서 이 키로 실제 온체인 송금에 서명하는 호출은 확인하지 못했다.
- 원본 파일은 삭제·덮어쓰기하지 않았다. 현재 작업 브랜치에서는 이미 Git 추적 해제 및 ignore 상태다. 이것은 공개된 개인키의 안전성 회복을 의미하지 않는다.

## 2. 자산 존재 여부

공개 주소만 RPC 및 탐색기에 보냈다. 기존 개인키는 외부로 전송하지 않았다.

| 조회 대상 | 결과 | 범위 및 한계 |
|---|---|---|
| 루트 지갑 BSC mainnet | BNB 0, 조회한 USDT 0, 발신 nonce 0 | chain 56, 조회 블록 137757723 근방의 개별 호출 |
| 루트 지갑 Ethereum mainnet | ETH 0, 조회한 USDT 0, 발신 nonce 0 | chain 1, 조회 블록 26570961 근방의 개별 호출 |
| 루트 지갑 AIR | raw balance 0 | 소스 기본 AIR 계약, Ethereum. 운영 설정 override가 조회되지 않아 기본 계약을 사용 |
| 운영 `wallet_accounts`의 공개 주소 4개 | BSC/Ethereum 기본 코인·조회한 USDT 및 Ethereum AIR 모두 0 | 공개 주소와 chain_id만 읽었다. 개인키 열은 읽지 않음 |
| Ethereum 탐색기 | 루트 주소 거래 및 token balance 목록 빈 응답 | Blockscout의 해당 조회 범위 |
| BSC 최근 거래 내역 | 미확정 | BscScan 403, 대체 Routescan API는 chain unsupported |

조회한 USDT 계약: BSC `0x55d398326f99059fF775485246999027B3197955`, Ethereum `0xdAC17F958D2ee523a2206206994597C13D831ec7`.
AIR 기본 계약: `0xC0d415c55576596437e865533Dd2730293999EDf`.

**다른 토큰·체인·과거 잔액까지 0이라고 판정하지 않는다.** nonce 0은 수신 내역, 토큰 permit 서명 또는 다른 체인 사용이 없다는 증명이 아니다. 금전 잔액이 없다는 이유로 보안 차단을 해제하지 않는다.

증거: `WALLET_PUBLIC.json`, `PUBLIC_WALLET_RPC.json`, `PUBLIC_WALLET_EXPLORERS.json`, `BSC_PUBLIC_HISTORY.json`, `CENTRAL_WALLET_BALANCES.json`, `AIR_TOKEN_BALANCES.json`.

## 3. 운영 지갑 연결 여부

로그인된 공식 Supabase CLI의 관리 권한으로 `--read-only` 트랜잭션을 사용했다. 노출 키를 운영 데이터 접근 자격증명으로 쓰지 않았다. 알려진 주소만 대상으로 검사했고 큰 프로젝트 payload는 읽지 않았다.

- 루트 주소와 일치하는 `wallet_accounts.address`, `profiles.wallet_address`: 없음.
- `withdrawals.dest_address`, `wallet_withdrawal_requests.to_address`의 일치 기록: 각각 0건.
- wallet/withdraw/treasury 이름의 `global_settings`에서 해당 주소를 참조하는 설정: 0건.
- 이전 조사에서 보존한 로컬 설치 앱 지갑은 노출 루트 지갑과 다르다. 이 결과를 모든 운영 호스트에 일반화하지 않는다.
- **운영 `wallet_accounts` 4개는 `key_storage_mode=plain_db`다.** 관련 테이블의 RLS는 켜져 있고 client 정책은 없지만 service_role은 이를 우회한다. 따라서 노출 service_role의 잠재 영향은 루트 지갑 하나에 한정되지 않는다.

현재 조사 범위에서는 노출 루트 지갑의 운영 연결을 찾지 못했다. 과거 모든 PC·외부 정산 시스템의 미사용까지 증명한 것은 아니다. 4개 custodial 지갑은 별도로 잠재 노출 대상으로 관리해야 한다.

증거: `DB_WALLET_LINK.json`, `DB_WALLET_OPERATIONAL_REFERENCE.json`, `DB_WALLET_STORAGE.json`, `DB_WALLET_RLS.json`.

## 4. 비정상 거래 의심 여부

조회된 체인 기록에서 비정상 출금을 입증하는 거래는 발견하지 못했다. BSC 거래 이력 조회가 완료되지 않았고, 미조회 토큰·체인이 있으므로 **침해 없음 판정은 불가**다. 노출된 키는 영구적으로 불신한다. 해당 주소에 신규 입금하지 않도록 소유자에게 알리고, 다른 잔액 또는 운영 사용이 확인되면 깨끗한 기기에서 새 지갑으로의 안전한 이전을 소유자가 승인·수행해야 한다. Codex는 송금·서명·지갑 변경을 하지 않았다.

## 5. 노출 인증키 종류

| 항목 | 확인 결과 |
|---|---|
| Supabase legacy service_role JWT | 개발 도구 3개가 같은 값. 로컬 보존 설치 ZIP 및 관리 API의 현재 legacy 키와도 동일 |
| 프로젝트 | `giorysjpgxzdypbmxwmx` (`pica`) |
| 도구 경로 | `_dev/find_user.py`, `_dev/upload_exe.py`, `auth-web/check_schema.js` |
| 최초 파일 추가 | 앞의 Python 도구 2개: `905579db74a8b328750d40a192776ca1e8e5d1e7` (2026-03-28); JS 도구: `1d8a7c41fc4c9698386955e07465979ba4344ea8` (2026-04-17) |
| 현재 로컬 일반 server 변수 | 원본 checkout의 `SUPABASE_SERVICE_ROLE_KEY`는 `sb_secret` 형식으로, 노출 JWT와 다름 |
| 로컬 별도 Worker 변수 | 원본 checkout의 `AIR_WEB_WORKER_SERVICE_ROLE_KEY`에는 노출 JWT와 같은 값이 남아 있음 |
| 추가 ElevenLabs 키 | 과거 TTS API 코드 2개 blob과 구형 설치 ZIP 및 현재 원본 checkout의 설정 값이 동일 |
| 추가 Google/메일 항목 | 로컬 구형 설치 ZIP에 YouTube/Gemini API key 및 SMTP_PASS가 존재. Google 값은 현재 로컬 값과 다르고, SMTP_PASS는 현재 로컬 값과 동일. 유효성 및 실제 배포 범위는 미확정 |

현재 중앙 설정 `sys_api_elevenlabs`는 과거 노출 ElevenLabs 값과 **다르다**. `sys_api_elevenlabs_keys`에서 추출된 현재 키 2개도 과거 값과 일치하지 않았다. 서버에서 일방향 digest만 반환받아 로컬 비교했다. 중앙 API 키 원문은 읽지 않았다. 로컬에 남은 구형 키의 폐기 여부 및 다른 사용처는 UNKNOWN이다. provider 유료 API·TTS 호출로 유효성을 시험하지 않았다.

## 6. 현재 키 폐기 여부

- 관리 API가 반환한 현재 legacy service_role 값과 노출 값을 로컬에서 비교한 결과 **동일**했다. 값·일부 문자열은 기록하지 않았다.
- 감사 로그의 `apikey` payload role/발급 시각이 노출 legacy 키와 일치하는 성공 요청이 관찰됐다. 첫 집계는 200 응답 460,865건 및 204 응답 13건이었다. 이후 별도 rolling 24시간 집계에서는 461,418건, 마지막 성공은 **2026-12-06 12:06:12 UTC / 21:06:12 KST**였다. 두 집계는 조회 시각이 달라 동일한 고정 창의 통계가 아니다.
- 이것은 실제 정상 서비스·워커의 사용일 수도 있다. 전체 요청의 행위자 또는 악용 여부를 확정한 수치는 아니다. 그러나 **만료 claim 확인만으로 끝낸 이전 UNKNOWN보다 강한 현재 키·최근 수용 증거**다. 폐기 완료로 볼 수 없다.
- 관리 CLI의 키 목록에는 legacy anon/service_role 외에 publishable 2개 및 secret 1개도 공존한다. 새 키 존재만으로 기존 JWT가 무효화되지 않는다.
- legacy enabled 전용 endpoint의 현재 toggle 값 및 signing-key 폐기 상태는 직접 확인하지 못했다. 노출 키를 직접 사용한 실시간 인증 시험은 수행하지 않았다. 최근 수용 기록 이후의 상태까지 추정하지 않는다.
- 키 발급·폐기·환경변수 변경·사용자 세션 종료는 0회다.

증거: `SUPABASE_KEY_METADATA.json`, `LEGACY_KEY_ADMIN_COMPARISON.json`, `LEGACY_ROLE_LOG_COUNTS.json`, `PRIVILEGED_LOG_LATEST.json`, `LEGACY_ENABLED_ADMIN_STATUS.json`.

## 7. 과거 AIR-0225B와의 관계

직접 읽은 문서:

- `worknote/AIR-0225B-stage0-service-role-removal-investigation.md` (2026-07-11).
- `worknote/AIR-0225B-affected-release-inventory.md`.
- `docs/AIR_0225B_R0_SERVICE_ROLE_ROTATION_AUDIT.md` (2026-07-12/13).

당시 기록은 공개 `AIR-releases`의 v2.0.8–v2.3.5 **19개 릴리즈 / 114개 자산** 삭제와 GitHub service_role Secret 제거를 기록한다. 반면 7월 13일에는 ECC 서명키 교체만 확인됐고 legacy 키 비활성화는 미확인/활성 상태로 기록돼 있다.

현재 GitHub API에서도 대상 19개 릴리즈의 자산 수가 모두 0임을 확인했다. 두 저장소의 GitHub Actions Secret 이름 목록에도 `SUPABASE_SERVICE_ROLE_KEY`가 없다. 이것이 Supabase 키 폐기 증거는 아니다.

로컬 `release/AIRStudio-0.1.1-win-x64.zip`의 `app/_internal/.env`에서 이번 JWT와 정확한 일치를 확인했다. 이 로컬 파일의 외부 배포 여부 및 당시 삭제된 v2.3.5 파일과의 byte 동일성은 입증하지 못했다. 삭제된 7월 파일 원본이 없으므로 **그 설치본의 키와의 직접 비교는 UNKNOWN**으로 남긴다. 과거 기록의 프로젝트·키 종류와 현재 증거는 연결되지만 이를 원본 byte 비교로 과장하지 않는다.

공개 v2.0.1/v2.0.7 ZIP은 HTTP Range로 중앙 디렉터리와 설정 파일 이름만 확인했다. `.env`/`.wallet_key` 항목은 없었지만 압축 실행파일 내부까지 안전하다고 인증한 검사는 아니다. July 성공 CI run `29154760108`의 로그는 현재 조회 불가였고, 삭제·보존기간 만료 중 어느 원인인지는 확정하지 못했다.

## 8. 인증키 사용처 및 영향 범위

| 경로/환경 | 역할 및 교체 영향 |
|---|---|
| `auth-web/lib/supabaseAdmin.ts` 및 `auth-web/app/api/**` | STD·PRO·관리·정산·프로젝트·작업 API의 서버 전용 Supabase 클라이언트. 새 secret 적용 후 웹 배포/검증 필요 |
| `auth-web/lib/supabaseClient.ts`, 인증 API | public/anon 변수는 publishable로 전환 가능 여부 확인 필요. 서버 키를 NEXT_PUBLIC 변수에 넣어서는 안 됨 |
| Vercel `mytube` | production/development/preview의 service-role 변수 존재를 복호화 없이 메타데이터로 확인. 운영 값의 형식·교체 완료 여부는 확정하지 않음. 세 환경 모두 별도 검증 필요 |
| GitHub Secrets | mytube 및 AIR-releases에 service_role 이름 없음. mytube의 SMTP 등 다른 Secret 이름은 남아 있음. 값은 조회하지 않음 |
| `services/render_queue_worker.py`, `remote_drive_worker.py`, `services/web_admin_client.py` | 레거시 직접 Supabase 접근. SDK가 아닌 수동 헤더 사용도 있어 단순 변수 교체만으로 호환성을 단정할 수 없음 |
| `worker/ae_highlight_worker.py`, `worker/cowork_scene_assets.py`, `worker/codex_character_assets.py`, Hermes/콘솔/SFX 등 | 운영자용 제작·배치의 server credential 소비 후보. 전체 경로 목록은 `CREDENTIAL_USAGE_PATHS.json` 및 `MANUAL_SERVICE_HEADER_USAGE.json` |
| 원본 checkout `worker/ae_mouth_automation.py` | `AIR_WEB_WORKER_SERVICE_ROLE_KEY`를 `/api/worker/ae-mouth/continue`에 사용하는 경로가 존재. 이 파일의 최신 main 변경은 현재 Motion 브랜치에 일괄 병합하지 않았음. 계정별 제한 Worker 인증 이관 또는 명시적 중단 계획 필요 |
| AIR Worker central/native 경로 | 기존 제한 Worker token·capability·claim·receipt 계약 유지. 사용자 설치물에 server key를 넣는 방식으로 문제를 해결하지 않음 |
| AIR Studio Desktop / 구형 설치본 / 자동 업데이트 | 과거 service-role 직접 접근 설계와 기존 사용자 소지본을 포함한 영향 조사 필요. 신규 패키지에서 제거해도 과거 배포본의 키는 회수되지 않음 |
| `auth-web/lib/walletStage1.ts`, `auth-web/app/api/desktop-wallet/route.ts` | 회원별 지갑 생성·정산·출금 신청. 서버 권한 탈취 시 평문 지갑 키와 내부 잔액·대장도 영향권. 실제 송금 자동 실행을 조사 과정에서 수행하지 않음 |

실행 중인 AIRWorker 3개 및 관련 Python 2개 프로세스의 이름/역할만 관찰했다. render_worker/local_api 역할이 확인됐지만 모든 호스트·역할·키 로딩 상태는 확정하지 않았다. 프로세스 종료·재시작은 하지 않았다.

관리 연결 플러그인 3개는 대상 프로젝트 조회가 되지 않았으나, 사용자 재인증 지시 후 **로그인된 공식 로컬 CLI**가 정상 관리 권한으로 대상 프로젝트를 반환했다. 이후 관리 조회는 이 경로로 수행했다. 노출 키나 인증 우회를 사용하지 않았다.

## 9. 운영 데이터 접근 조사

운영 조회는 읽기 전용이었다. 주소 검사 등은 transaction-local statement timeout 3초를 사용했고, 프로젝트 payload 전개·서명·mutation RPC는 실행하지 않았다. 로그는 rolling 24시간 단위로 순차 집계했다.

- 한 집계 시점에 edge 592,222, auth 15,708, postgres 9,671, postgrest 1,067, auth-audit 11, storage 1개 등의 로그가 반환됐다. 개별 조사 시각이 다르므로 후속 집계와 단순 합산하지 않는다.
- privileged GET의 상위 경로는 global_settings, profiles, std_projects, script_worker_jobs, std_tts_jobs 등이다. 정상 polling일 가능성을 포함해 행위자 대조가 필요하다. 빈번한 조회 자체를 침해로 판정하지 않는다.
- PATCH/DELETE 집계: 추천 주제 DELETE 13건, 씬 PATCH 8건, 프로젝트 PATCH 3건, profiles PATCH 1건. 요청 body 및 변경 전후값이 없으므로 승인된 변경인지, 회원 등급·추천인·수수료를 바꿨는지 확정하지 않았다.
- auth-audit의 해당 창은 login 1, token_refreshed 5, token_revoked 5였다. 해당 스트림에서 create/update/delete 액션은 조회되지 않았다. DB 직접 변경을 전부 추적하는 증거는 아니다.
- wallet_accounts GET 1건은 private_key 명시 및 wildcard/무지정 projection이 아니었다. 해당 1건을 개인키 유출 증거로 판정하지 않는다. 다른 시기 접근 부재도 입증하지 않는다.
- 관찰한 Storage 항목은 public 이미지 GET이다. 대량 Storage 접근/삭제 또는 다른 전송 경로까지 부재라고 확정할 수 없다.
- 지정해 확인한 user_logs/audit_logs/admin_action_logs/activity_logs 이름의 public 테이블은 없었다. 이것만으로 모든 감사 체계가 없다고 단정하지 않는다.
- Vercel 최근 1시간 로그 집계는 error 957/info 940/warn 940이었다. 원문·비밀값을 복사하지 않았고, 원인 또는 침해와의 인과를 확정하지 않았다.
- global_settings의 키 이름·설정 유무만 확인했을 때 GCS private key, Gemini, Claude, ElevenLabs 관련 설정이 존재했다. 서비스 키로 읽을 수 있는 다른 자격증명도 **잠재 노출 범위**에 포함해야 한다. 그 값은 조회·저장하지 않았다.

서비스별 정확한 보존기간/요금제 및 7월까지 이어지는 전체 로그 가용성은 확정하지 못했다. 현재 관찰 창 밖의 침해, 직접 SQL, 기존 다운로드·백업·캐시는 남은 조사 범위다. **로그가 없거나 이상을 입증하지 못했다는 이유로 침해 없음 판정을 하지 않는다.**

## 10. 추가 비밀정보 및 공개 노출 범위

- GitHub API로 mytube와 AIR-releases가 현재 PUBLIC임을 확인했다.
- 2026-12-06 조회한 원격 main `d5507446d4eb6ca87ca13ece5927c4b2d4e514d9`에도 같은 `.wallet_key`와 3개 도구의 JWT가 남아 있다. 로컬 수정만 커밋했으며 push는 하지 않았다.
- 실제 원격 refs 117개(브랜치 103/태그 14)를 조회했다. 모두 로컬 object로 확인 가능했고 116개에서 지갑 추가 커밋에 도달할 수 있었다. 이는 각 ref의 현재 파일에 모두 키가 있다는 뜻이 아니라 **이력 도달성**이다. 최초 공개 push 시각은 UNKNOWN이며 commit 시각과 구분한다.
- 기존 전체 유형 검사 증거를 재사용하고, 추가로 알게 된 provider/SMTP/운영자 설정 값들과 **14,685개 Git blob / 3,368,222,022 bytes**를 로컬 비교했다. 양성 blob은 지갑 1, JWT 도구 3, ElevenLabs 과거 TTS 소스 2였다. API 키·비밀번호 원문은 결과에 없다.
- ElevenLabs 하드코딩은 `fb73856dd1873087e3a8ee3314d59ae50d7a30d3`(2026-08-18) 및 후속 버전에서 확인됐다. 현재 HEAD 및 관찰한 원격 main의 해당 파일에는 없다. 과거 공개 이력과 현재 로컬 설정에 남아 있으므로 폐기 여부는 별도 확인해야 한다.
- 보존한 미커밋 검토 자료 27개에서 이번에 비교한 실제 노출 값의 일치는 없었다. 일반 암호문·알 수 없는 키까지 검출한 증명은 아니다.
- 구형 로컬 0.1.1 ZIP은 API/메일 키를 포함하므로 외부 공유 대상으로 쓰지 않는다. 원본은 증거로 보존했다. Google 값의 과거 권한·현재 유효성은 UNKNOWN이며 SMTP/ElevenLabs는 현재 로컬 값과 같았다.
- 실제 0.0.8.8 시험 설치 payload 9,066개 파일과 압축 해제해 읽은 PYZ 13,007개 모듈을 새로 확인한 설치본 키 5개와 대조: 일치 0. 설치/실행/재빌드 없이 읽기 전용 검사했다. 기존 wallet/JWT 검사 결과도 보존했다.
- 공개 Worker 0.2.5 transfer ZIP은 텍스트 멤버 2개에서 known key를 찾지 못했다. 포함된 Inno 설치 EXE 내부까지 인증한 검사는 아니다. 모든 과거 설치본 전체를 안전하다고 판정하지 않는다.
- GitHub의 현재 Actions artifact 목록은 0개, 조사 기간의 July workflow run 메타데이터는 31개였다. 옛 로그 및 삭제된 배포본 전체의 추가 노출은 미확정이다.
- 이전 조사에서 남긴 브라우저 cache의 key-shaped 후보, vendor runtime 후보 9개, 라이선스 검토와 하나의 mutable debug.log manifest 차이는 기존 REVIEW_REQUIRED 상태를 유지한다.

## 11. 실제 코드 수정 및 회귀

수정 코드 9개 파일은 제품 보안 커밋에 포함했다. 운영 데이터나 설정은 바꾸지 않았다.

| 파일 | 수정 내용 |
|---|---|
| `services/auth_service.py` | 실제 지갑 읽기·보관은 유지하고 화면 반환을 address/balance/saved_external_wallet whitelist로 제한. 개인키와 향후 추가 비밀 필드를 템플릿에 넘기지 않음 |
| `auth-web/lib/walletStage1.ts` | server-only 경계. DB/network 오류 원문이 signing payload를 반사해 hosted log에 노출되는 것을 방지. 지갑 생성·기존 지갑·동시 생성 처리 및 공개 반환 계약 유지 |
| `scripts/air_motion_secret_guard.py` | 기존 검출기에 underscore 형식 provider secret 탐지 추가. PyInstaller의 scripts/pure/data/binary TOC를 PYZ 압축 전에 검사. 비밀 설정 파일 및 강한 credential 후보, 읽기 실패는 차단. vendor 후보를 자동 면제하지 않음 |
| `packaging/windows/AIRStudio.spec` | 위 검사 연결. 구형 Desktop을 재출시/빌드한 것은 아님 |
| `packaging/windows/AIRWorker.spec`, `AIRWorker_onedir.spec` | 기존 Worker 두 패키징 경로에 동일 검사 연결. 신규 Worker 제품 없음 |
| `auth-web/tests/security-wallet-boundary.cjs` | 서버 저장소에만 signing material이 남는지, 공개 응답과 오류 로그에 키가 반사되지 않는지 검사 |
| `tests/test_wallet_public_boundary.py` | 실제 메서드의 저장 지갑 보존·공개 반환·신규 로컬 저장 경계를 synthetic fixture로 검사 |
| `tests/test_air_motion_secret_guard.py` | 압축 전 입력, 원본 env 이름 변경, provider secret, 읽기 실패, 비밀 출력 방지 등 negative regression 추가 |

이전 커밋의 3개 도구 literal 제거, 제한된 Worker 인증 및 lease/권한 보강은 유지했다. 실패 테스트 삭제, assertion 약화, 근거 없는 skip/xfail은 없다.

| 검사 | 결과 |
|---|---|
| 기존 Node 372 + 신규 2 | **374 PASS / 0 FAIL / 0 SKIP** |
| 기존 관련 Python 81 + 신규 10 | **91 PASS / 0 FAIL / 0 SKIP / collection error 0**. 기존 필수 34개 포함 |
| TypeScript 및 웹 production build | **PASS**. 최신 wallet 소스를 시험 사본에 반영해 최종 재확인 |
| 원본/시험 사본 검증 | auth-web 차이는 문서화한 webpack cache OFF 설정 1개뿐 |
| Python 및 세 spec 문법 검사 | PASS |
| 이번 코드의 실제 노출 값 검사 | 일치 0. 테스트의 material 없는 PEM/알고리즘 marker 후보 3개는 별도로 기록 |
| 최초 시험 환경 오류 | Node 사본에서 root 공통 scripts 누락으로 13 FAIL. 사본 입력 복원 후 위 374 PASS. 최초 로그도 보존 |
| 신규 Node fixture 초기 오류 | DB mock의 반환 user_id 누락으로 1 FAIL. 실제 DB 계약에 맞춰 fixture를 수정했고 assertion은 유지 |
| SQL 19개, 이전 native MP4/설치/취소 시험 | 이전 증거 재사용. 관련 SQL·렌더러·시계·queue 코드를 이번에 바꾸지 않았으므로 재제작하지 않음 |
| 전체 Python 161 FAIL 및 라이선스 | 기존 미해결 상태 보존. 이번 결과를 전체 시스템 실패 0으로 기록하지 않음 |
| 실제 STD 로그인 UI | 이번 보안 조사에서 NOT_RUN. 기존 BLOCKED를 대체 성공 처리하지 않음 |
| 새로운 시험 설치 파일 | 제작 안 함. 이번 추가 build gate가 실제 전체 제품 패키징에서 통과했다고 주장하지 않음 |

## 12. 인증키 교체 계획 — 승인 전 미실행

이 계획은 7월 문서의 “기존 노출 키를 남겨 롤백” 제안을 대체한다. **노출 키를 정상 롤백 자격증명으로 재사용하지 않는다.**

1. 사고 대응 책임자를 정하고 현재 관리·감사 증거를 보존한다. Native/pilot OFF 유지. 이상 접근이 확인되면 제작 중단 가능성을 감수한 긴급 폐기 여부를 사용자가 결정한다. 무기한 무중단 이전을 기다려서는 안 된다.
2. Vercel production/preview/development, 운영자용 배치 및 각 Worker 호스트의 실제 소비자를 대조한다. 현재 운영 변수의 값은 보고서·채팅·Git에 복사하지 않는다. public key/secret key/사용자 세션/제한 Worker token을 구분한다.
3. 승인 후 서버별 신규 secret key와 필요한 publishable key를 준비한다. 서버는 기존 `SUPABASE_SERVICE_ROLE_KEY` 변수 이름을 유지해 새 secret 값을 사용할 수 있다. 클라이언트의 기존 public/anon 변수에는 publishable 값만 적용한다. 새 비밀키를 Desktop/Worker 설치 파일에 넣지 않는다.
4. 먼저 SDK 및 수동 HTTP 소비자를 격리 시험한다. secret API key를 사용자 JWT로 취급하지 않는다. 특히 Edge Function/webhook/수동 Authorization 구성은 새 키의 `apikey` 및 별도 사용자/Worker 인증 계약에 맞는지 확인한다. 기존 AE/STD/PRO/정산·저장·취소·receipt도 검사한다. 이미 배포한 모든 구형 Desktop에 새 server key를 재배포하는 우회는 금지한다.
5. 승인된 웹 환경변수 변경 및 배포, 운영자 배치 설정 변경·재시작을 순서대로 수행한다. `AIR_WEB_WORKER_SERVICE_ROLE_KEY` 소비 경로는 기존 제한 Worker 인증으로 전환하거나 승인된 중단 대상으로 분리한다. 미확인 호스트를 교체 완료로 표시하지 않는다.
6. 승인 후 legacy anon/service_role API keys를 비활성화하고 관리 상태가 비활성인지 확인한다. **노출 JWT는 legacy 서명 secret을 신뢰하는 경로에서 수용될 수 있으므로 그 신뢰 폐기까지 별도로 확인해야 한다.** ECC 키를 새로 만들었다는 사실만으로 완료 처리하지 않는다.
7. 현재 서명키 체계와 세션 만료 설정을 확인하고 승인 후 legacy JWT signing secret을 revoke한다. old-key 세션·Storage/Realtime·사용자 지정 검증기에 대한 영향은 별도 확인한다. 사고 대응 긴급성에 따라 즉시 폐기하면 일부 사용자 재로그인·구형 워커/클라이언트 중단 가능성이 있다. 이미 유출된 토큰을 다시 로그인해 보는 시험은 하지 않는다.
8. privileged API 접근 로그·일반 사용자 권한 차단·신규 제한 Worker 인증·기존 제작 및 정산의 정상 흐름을 새 자격증명으로 확인한다. 누락 소비자가 있으면 새 키/새 토큰으로 전환하거나 중단 상태로 유지한다. 노출 키를 재활성화하지 않는다.
9. service_role로 접근할 수 있었던 GCS/provider 설정, Worker 인증 정보 및 평문 custodial 지갑 4개의 잠재 영향을 추가 조사한다. 저장된 server-side secret의 연쇄 교체와 지갑 신규 주소/키 보관 개선은 별도 승인·변경 계획이 필요하다. 현재 local ElevenLabs 키 및 과거 Google/메일 키의 폐기 상태도 각 소유자가 확인한다.

추가 개발 필요: 운영자 제작 배치의 제한된 인증 이관 및 평문 custodial 키 보관의 암호화/KMS 전환 검토. 이를 이미 코드로 해결했다고 기록하지 않는다. 운영 키·주소·DB 자료를 임의 교체하지 않았다.

공식 근거(2026-12-06 확인):

- [Supabase — Rotate a leaked API key](https://supabase.com/docs/guides/security/rotate-leaked-api-keys): legacy API key 비활성화와 legacy JWT secret 폐기를 구분하고, 노출 키 재활성화를 피하도록 안내한다.
- [Supabase — JWT signing keys](https://supabase.com/docs/guides/auth/signing-keys): rotation과 revocation, 기존 세션 및 legacy secret 영향이 다르다.
- [Supabase — API key migration](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys): SDK·수동 헤더·webhook·구형 소비자별 이전 필요.

## 13. Git 이력·공개 릴리즈 정리 계획 — 승인 전 미실행

1. 먼저 자격증명의 실질적 효력을 폐기한다. 이력 삭제는 탈취된 키를 무효화하지 못한다.
2. 원본 checkout, 기존 main, 증거 ZIP, 키 파일을 보존한다. 승인 후 별도의 정리용 clone에서 refs/태그/PR cache/릴리즈/CI 목록을 확정한다.
3. 현재 main의 wallet 및 도구 hardcoding 제거, 과거 wallet 경로·3개 JWT·추가 ElevenLabs literal을 포함한 이력 정리안을 검토한다. replace-text 자료 자체는 비밀정보이므로 Git·보고서·공유 ZIP에 넣지 않는다. 브라우저 cache 후보도 별도 판정한다.
4. 협업자의 변경 보존, 보호 브랜치 정책, tag/signature 변경 및 오래된 clone의 재오염 방지를 계획한 후에만 history rewrite/force update 여부를 CTO가 결정한다. GitHub cache/PR refs는 필요하면 GitHub Support와 조율한다. 키 폐기 후 이력 정리가 반드시 필요한지와 보존 요구도 함께 검토한다.
5. 삭제된 19개 자산을 재업로드하지 않는다. 나머지 공개 설치본과 기존 사용자 소지본은 추가 포렌식·소유자 통지 범위다. 새로운 파일로 바꾸거나 추가 릴리즈를 지우는 행위는 별도 승인한다.
6. 공유 자료는 redacted allowlist만 사용하고, 원본 release 폴더나 전체 checkout을 ZIP으로 공유하지 않는다. 새 패키징 gate는 후보 검토를 우회하지 않고 fail closed한다.

실제 rewrite, force push, 브랜치/태그/릴리즈 삭제, 원본 키 파일 삭제 및 업로드는 0회다.

[GitHub 공식 정리 지침](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)은 먼저 키 폐기 및 협업자/캐시/재오염 위험 처리를 요구한다.

## 14. 사용자가 승인·직접 처리할 작업

- **긴급:** 대상 Supabase 프로젝트의 legacy API keys 비활성화 및 legacy JWT signing secret 신뢰 폐기와 필요한 서버 키 교체. 서비스 중단/재로그인 가능성을 포함한 운영 승인 필요.
- 노출 루트 지갑을 더 이상 신뢰하지 않고 신규 입금을 막는다. 다른 토큰·체인 또는 실제 운영 사용/잔액을 알고 있다면 알려준다. 실제 자산 이전·지갑 주소 변경·custodial 지갑 조치는 소유자 별도 승인 사항이다. 개인키를 채팅으로 보내지 않는다.
- 과거 공개 이력의 ElevenLabs 키와 현재 local 키, 구형 설치 ZIP의 Google/SMTP 항목에 대해 소유자 관리 화면에서 폐기/교체 상태를 확인한다. API를 호출해 키 유효성을 시험하지 않는다.
- provider/GCS/Worker token 등 service_role로 접근 가능한 다른 비밀정보의 연쇄 교체 범위를 승인한다.
- 공개 저장소/캐시/릴리즈 이력 정리와 필요한 운영 코드 배포는 별도 승인한다. 현 보고서는 이를 실행한 증거가 아니다.

## 15. 긴급 보안 차단 및 남은 한계

**P0 유지:** 현재 노출 legacy credential 및 과거 공개 지갑 개인키. 평문 custodial 키의 잠재 노출 영향도 해소되지 않았다.
**추가 보안 검토:** ElevenLabs 과거 공개 키의 폐기/현재 local 소비, 과거 Google/SMTP 설치본, service_role로 읽을 수 있는 다른 자격증명, 미확인 운영자 호스트와 전체 감사 범위.

Native 운영 활성화 OFF, 단일 계정 pilot 미활성화, PR/push/merge 보류, 운영 DB migration·queue 등록·배포·Worker 교체 보류를 유지한다. 기존 Python 161 FAIL 및 라이선스 REVIEW_REQUIRED도 해소/허용 처리하지 않는다.

시각 품질·실제 사용자 UAT·출시 승인은 이번 보안 수정으로 자동 승인되지 않는다. 원격 저장소에는 여전히 노출 자료가 있으므로 **안전한 공개 PR 생성 가능 상태가 아니다.**

## 16. 최종 로컬 HEAD·보존 및 증거

- 보안 구현 HEAD: `763ed08d1e3da2a6b2c094b8c6d5ba9a6050f813`.
- 보고서 및 gate 문서 커밋을 포함한 최종 로컬 HEAD는 최종 응답과 `D:/AIR-Security-Incident-001-20261206/FINAL_STATE.json`에 확정 기록한다. 커밋 자체의 SHA를 같은 커밋 본문 안에 자기 참조로 기록하지 않는다.
- 기존 local main 및 처음 존재한 미커밋 검토 자료 27개는 hash 비교상 변경 없음. 원본 `.wallet_key`, 기존 영상/설치본/보고서를 보존했다. 자동 승인 거절 작업의 우회·삭제 재시도는 하지 않았다.
- `FINAL_PRESERVATION_AND_QA_PROOF.json`, `FINAL_WEB_CHECKS.json`, `final-python.log`, `OWNED_CODE_SECRET_SCAN.json`이 관련 증거다. 시험 사본 build와 실제 인증 UI 검사를 구분한다.
- `AIR_SECURITY_INCIDENT_001.diff`는 이번 기준 HEAD 이후의 코드/보고서 변경만 포함한다. 과거 키 삭제 hunk를 재출력한 전체 PR diff가 아니다. 공유용 review ZIP은 원본 키·환경변수·runtime·installer·Git object·QA checkout을 제외한다.
- 코드 롤백이 필요한 경우 보안 구현 커밋의 영향 파일을 검토한 뒤 새로운 로컬 revert 커밋을 만든다. 원격 이력 reset/force 작업은 하지 않는다. 키 폐기 후 노출된 키를 복원하는 방식의 운영 롤백은 금지한다.
