# TTS·제목 번역·중복 빌드 최적화 사전 준비

반복 로그/DB 조회까지 포함한 최신 합본은 `4f730304`이며
`docs/LOG_DB_OPTIMIZATION_PREP_20261221.md`에 최신 C: 검증을 기록했다.

후속 파일 전송/채팅 응답 개선과 합친 최신 소스는 `837d3820`이다.
최신 C: 빌드/76개 관련 테스트/환경 검증은
`docs/MEDIA_CHAT_TRANSFER_PREP_20261221.md`를 따른다.
이 문서 아래의 e4880a43/37개 기록은 해당 시점의 좁은 범위 증거로 보존한다.

사용자 지시: 지금 세 항목을 최적화하고 실제 C:에서 빌드 검증까지 마친다.
운영 반영은 기존 예약인 **2026-12-22 00:49경 Asia/Seoul**에 함께 수행한다.

## 준비된 소스

- 브랜치: `codex/supabase-usage-prep-20261221`
- 작업 위치: `C:/Projects/에어스튜디오/LongformGenerator/_dev/supabase-usage-prep-20261221`
- 추가 코드 커밋: `e4880a4348d4565f84abc98fcf7f0ca0fc715498`.
- 이전 채팅 조회/worker exact count 최적화 `9a2d97c7`을 포함한 후속 커밋이다.
- 최신 적용용 `supabase-usage-prep.patch`는 production 기준 `c9660573`부터의 관련 변경을 담는다.
  이후 운영 변경을 보존하며 필요한 변경만 반영해야 한다. 현재 main이나 운영을 이전 기준으로 되돌리지 않는다.

## 변경 내용

### TTS 상태 관찰

`StdBackgroundTts.tsx`가 기존 직렬/가시성 polling 도구를 사용한다. 숨긴 탭은
추가 조회를 멈추고 돌아오면 즉시 확인한다. queued/processing은 10초,
작업이 없거나 종료된 상태는 60초 간격이다. 오류는 backoff하고 요청은
timeout/cleanup으로 중단한다. 서버 음성 작업은 취소하지 않는다. 완료 통지,
기존 확인 상태와 onComplete 실행을 보존한다. 이는 상태 조회 비용 최적화이며
음성 생성 내용·성우·녹음·처리 방식은 바꾸지 않는다.

### 프로젝트·토픽 제목 번역

`useStdTitleTranslations.ts`와 `stdTitleTranslationQueue.ts`를 실제 웹 페이지의
두 제목 번역 경로에 연결했다. 계정/세션·대리 조회·언어·ID·정확한 원문별로
진행/완료/재시도 대기를 관리한다. 목록 배열의 재생성이나 순서 변경으로
같은 요청을 다시 시작하지 않는다. 숨긴 탭은 쉬고, 원문과 같은 번역도
완료로 인정한다. 일부 결과만 돌아오면 누락 항목만 재시도하며 실패/빈 결과는
30초부터 최대 15분까지 항목별로 backoff한다. 서버의 60초 제한보다 짧게
잘라 불필요한 재생성을 만들지 않도록 제목 요청 timeout은 70초다.

응답은 ID와 원문을 대조해 수용하고 계정/언어 변경 뒤 늦게 도착한 응답은
버린다. 원문과 같은 프로젝트 번역도 소유자별 작은 목록 캐시에 보존하여
목록 새로고침/재실행 때 누락으로 취급하지 않는다. 제목이 바뀌면 이전 결과를
이어 붙이지 않는다. 서버 인증·소유권·영구 저장·다시 읽기 경로는 보존했다.

### 중복 빌드

실제 같은 SHA의 Git main 자동 production + 별도 production 빌드와,
작업 브랜치 자동 preview + 별도 production 빌드를 확인했다.

- `auth-web/vercel.json`: `codex/**`의 자동 배포만 비활성화한다. main과
  다른 브랜치의 기존 자동 배포, 명시적으로 필요한 preview는 유지한다.
- `scripts/vercel_production_once.cjs`: 기본은 읽기 전용이다. 정확한 프로젝트,
  팀, root와 SHA별 production 기록을 확인한다. READY는 재사용, 진행 중이면
  대기하며 main은 Git 자동 배포를 기다린다. preview를 production으로 간주하지 않는다.
- 명시적 `--apply --expected-production ...`만 생성 경로에 진입한다. 모든
  worktree가 공유하는 Git 디렉터리 잠금, 현재 production ID, 원격 브랜치와
  검토 SHA 일치를 확인하고 Git source 기반 production을 한 번 요청한다.
- API/히스토리 조회 실패나 production 변경은 신규 생성으로 넘어가지 않는다.
  `--force`, 배포 삭제, 관측 비활성화, 요금제 변경은 사용하지 않는다.
- `AGENTS.md`와 `docs/VERCEL_DEPLOYMENT_WORKFLOW.md`에 동일 커밋을
  Git 자동 배포와 수동 배포로 중복 제출하지 않는 실행 경로를 기록했다.

잠금은 이 도구의 동시 실행을 보호하며 다른 외부 클라이언트까지 막지는 않는다.
기존 배포 재사용 결과도 실제 운영 도메인의 선택/서비스 검증과는 별개다.
환경·설정만 변경된 경우 재사용 적합성을 따로 검토해야 한다.

## 실제 C: 검증

- 소스는 위 커밋에서 `git archive`로 내보냈다. 물리 경로:
  `C:/Users/kimse/.codex/tmp/vercel-cost-prep-20261221-e4880a43`.
- `C:/Projects`는 G:로 연결되므로 이 경로로 검증 완료를 주장하지 않았다.
- package.json/lockfile SHA가 이전 C: lockfile 설치와 같음을 검증한 뒤,
  그 C: node_modules만 재사용했다. 새 소스와 `.next`, 로그/temp/cache는 C:에
  분리했다. G: 공유 의존성과 이전 빌드 결과를 바꾸지 않았다.
- C:에서 관련 Node 테스트 **37개 통과, 실패 0**. TTS 숨김/복귀/유휴/완료,
  오류 backoff와 cleanup, 부분 제목 번역/원문 동일/원문 변경,
  계정·언어 전환의 늦은 응답 폐기, 캐시와 서버 소유권/저장,
  기존 채팅 scene-command, 배포 재사용/진행 대기/잠금/드리프트를 확인했다.
- 배포 도구를 실제 계정에 기본 읽기 모드로 실행해 `would-create-once`,
  `mutated:false`를 확인했다. `--apply` 경로는 주입된 테스트로 검증했으며
  원격 production 빌드를 생성하지 않았다.
- 전체 Next production 빌드 결과와 소스/아티팩트 SHA는
  `docs/verification/vercel-optimization-20261221/`의 영수증을 따른다.
  기존 Next 설정의 lint 생략은 유지하며 TypeScript 검사를 우회하지 않는다.
- **Next.js 14.2.35 전체 production 빌드 성공, exit 0**. 컴파일, 타입 검사,
  page data, 정적 페이지 50개 생성, 최적화/trace를 완료했다.
  시작/종료: 2026-12-21 **19:13:09–19:15:58 Asia/Seoul**.
  Build ID: `6aFr35s-RtYlCfOEpudDv`. 소스 검증 SHA 12개가 빌드 전후
  같으며 physical_drive는 `C:\\`, deployed는 false다.
- 이 37개는 관련 범위 테스트다. 이전 조사에서 기록한 별개 chat bridge mock
  fixture 3건을 포함한 전체 저장소 테스트가 통과했다는 뜻은 아니다.

## 예약 실행

기존 자동화 `e0c744d3-3226-412a-93e1-c767531f8748`를 그대로 사용한다.
새 자동화나 더 이른 배포를 만들지 않는다. 예약 시 최신 운영 소스와 worker를
확인하고 다른 작업의 변경을 보존하며 준비 변경을 반영한다. 그 사이 앱 소스가
달라졌으면 병합 결과를 재검증한다. main 경로는 Git 배포 하나만 기다리고,
수동 경로는 위 재사용/잠금 도구를 사용한다. READY/실제 도메인/SHA와 관련
기능 및 worker adoption을 각각 확인한 뒤 전후 지표를 비교하고 한 번 실행 후
자동화를 비활성화한다. Supabase 서울 실제 이전·DB DDL·로그 정책 변경은
이 예약의 실행 범위에 추가하지 않았다.

이번 준비 단계에서 운영 배포, 원격 빌드, 워커 재시작, DB 변경 또는 설정의
원격 적용은 수행하지 않았다. 절감률은 적용 뒤 같은 조건의 실측으로 확인한다.
