# AIR Studio Vercel 비용 조사 — 2026-12-21

후속 파일/채팅 전송 구현: `docs/MEDIA_CHAT_TRANSFER_PREP_20261221.md`.
추가 사용자 지시에 따라 직접 private media 전송과 채팅 delta/기존 응답 수정
복구를 준비했다. 아래 조사 수치는 반영 전이며 운영 절감률로 바꾸어 읽지 않는다.

후속 실행 기록(19:15 KST): 사용자의 추가 지시에 따라 TTS·프로젝트/토픽 제목
번역·중복 빌드 방지를 실제 코드로 준비했고, C: 전체 production 빌드와 관련
37개 테스트를 통과했다. 아래 조사 당시의 '추가 후보'와 구현 상태를 구분한다.
현재 준비 상태/커밋/검증은 `docs/VERCEL_COST_OPTIMIZATION_PREP_20261221.md`를
따른다. 운영 반영 시각은 바뀌지 않았다.

## 결론과 실행 시점

실제 청구·사용량·배포 내역·운영 코드에서 비용 증가 원인을 확인했다. 우선순위는 반복/중복 빌드, 유휴 상태 조회, 큰 응답과 미디어 프록시 전송, 함수/배포 저장 증가다. Supabase를 서울로 옮기는 것만으로 이 비용은 해결되지 않는다. 반복 조회를 먼저 줄이면 Vercel 함수·관측 이벤트와 Supabase 요청·로그를 함께 줄일 수 있다.

이번 조사는 읽기 전용이다. 운영 배포, 워커 재시작, 유료 플랜/로그 설정 변경, 배포 삭제, DB 변경은 하지 않았다. 기존 예약인 2026-12-22 00:49경 Asia/Seoul에 검증된 기존 최적화 변경을 반영한다. 추가 개선 후보는 검증 후 적용하며, 이번 조사 결과를 이미 구현·배포한 것으로 간주하지 않는다.

## 대상과 집계 범위

- Team: `eclozers-projects` / `team_0t8PZz0wazvv7ojLDxGHYKEw`
- AIR Studio: `mytube` / `prj_qOrtiqRQZdkcuOECm92LxtRQsMZo`, `studio.airing.work`
- 확인한 production: `dpl_FinCb44GsKzZNUdiHvXedJzLU3QQ`, READY, 소스 `c96605739f3d0e92fd68a92e9a313d43538a5494`
- 이전 청구 기간: 2026-11-14 08:00Z–12-14 08:00Z, 30일.
- 현재 비교 구간: 2026-12-14 08:00Z–12-21 08:00Z, 7일. USD. 아래 금액은 세금/결제 영수증이 아닌 API 청구 집계다.
- 경로별 수치는 별도 구간 2026-12-20 00:00Z–12-21 00:00Z, 전체 환경이다. 상위 40개 그룹이므로 전체 요청량/전송량의 합계나 비중으로 확대하지 않는다.
- 데이터는 Vercel 연결 도구와 설치된 Vercel CLI 54.15.1로 읽었다. CLI 프로젝트 확인 및 metric schema 확인 후 제한된 쿼리를 사용했다.

## 실제 비용

`effectiveCost`는 크레딧 적용 전 비용, `billedCost`는 적용 후 집계다. 서로 섞어서 비교하지 않는다.

| 항목 | 이전 30일, 크레딧 전 | 현재 7일, 크레딧 전 | 하루 평균 변화 |
|---|---:|---:|---:|
| Build CPU Minutes | $12.5300 | $5.2780 | 약 1.81배 |
| Fluid Provisioned Memory | $11.1834 | $2.5711 | 약 0.99배 |
| Observability Events | $12.4226 | $2.5426 | 약 0.88배 |
| Fast Origin Transfer | $7.1876 | $1.9873 | 약 1.18배 |
| Function Storage | $2.6225 | $1.5683 | 약 2.56배 |
| Deployment Storage | $2.9332 | $0.8072 | 약 1.18배 |
| Fluid Active CPU | $2.8587 | $0.7139 | 약 1.07배 |
| Function Invocations | $0.9845 | $0.2581 | 약 1.12배 |

팀 전체 이전 30일: 기본료 포함 크레딧 전 $72.7268, 크레딧 후 $52.7268. 현재 7일: 기본료 포함 크레딧 전 $20.2460, 크레딧 후 $4.5161. 현재 구간의 낮은 청구액은 사용량이 사라진 뜻이 아니며 크레딧 영향을 받는다.

현재 7일의 프로젝트별 크레딧 전 집계는 `mytube` $15.6506, `airing` $0.0793, 팀 Pro 기본료 일할 $4.5161이다. 변동 비용의 99% 이상이 AIR Studio `mytube`다. 이번 집계에서 CDN Requests/Fast Data Transfer는 $0이므로 일반 CDN 대역폭을 주된 청구 원인으로 설명하면 안 된다. Vercel Origin 전송량과 Supabase Egress는 다른 계량이며 서로 합산하지 않는다.

## 1. 빌드와 함수 저장 증가

현재 7일 Build CPU 1,508분 중 12-20 08:00Z 일별 레코드가 1,304 CPU분/$4.564다. CPU분은 병렬 코어를 합산한 사용량이며 벽시계 1,304분이라는 뜻이 아니다. 해당 Build 레코드는 3/3, 이전 기간은 30/30개를 확인했다.

최근 배포 100건 표본은 production 43, preview/target 미지정 57, READY 95, ERROR 5다. 조회 구간에는 더 오래된 페이지가 있으므로 일주일 전체 건수로 보고하지 않는다. 같은 커밋의 preview와 production을 수십 초 간격으로 각각 빌드하거나 production을 두 번 만든 사례가 여러 건 있다. 테스트 목적이 있을 수 있으므로 모두 불필요하다고 단정하지 않는다. Git 자동 빌드와 수동 CLI 배포의 중복을 우선 추적하고, 검증된 배포의 승격/재사용 가능성을 확인한다. 일반 Next `.next` 빌드는 Vercel `--prebuilt` 산출물과 같지 않다.

함수 저장 비용의 하루 평균이 약 2.56배다. 중복 배포 축소와 함께 실제 Linux 함수 번들/배포별 저장량을 측정할 필요가 있다. 현재 C: 빌드의 Windows trace 243개를 파일 경로로 중복 제거하면 고유 입력 약 126.1MB다. scene-ae/scene-work trace는 각각 약 119.3MB이며 폰트·이미지 라이브러리가 크다. 이것은 로컬 논리 의존성 크기이며 Vercel 압축 번들 크기 또는 청구 GB가 아니다. API별 무거운 공용 import 및 tracing include 축소 후보로만 사용한다.

배포 보존을 줄이거나 삭제하면 롤백 가능성을 잃을 수 있다. 운영/검증/롤백 기준을 먼저 정하고 보존 정책을 검토한다. 이번 조사에서는 삭제하지 않았다. 저장 비용은 일별 계량되므로 과거 발생분이 삭제 즉시 없어지는 것으로 설명하지 않는다. [Vercel Deployment Storage](https://vercel.com/docs/deployment-storage)

## 2. 반복 조회가 양쪽 서비스에 비용을 만듦

12월 20일 UTC의 실제 함수 호출:

| 경로 | 호출 |
|---|---:|
| TTS jobs 상태 조회 | 36,086 |
| 프로젝트 제목 번역 | 15,110 |
| ai-chat | 11,696 |
| ai-chat 하위 경로 | 7,026 |
| topic-submissions | 4,838 |
| scene-video | 4,780 |
| cron ai-chat-production | 1,440 |
| cron tts | 1,440 |

`auth-web/components/StdBackgroundTts.tsx`는 프로젝트 선택 후 10초마다 상태를 읽으며 숨긴 탭/유휴 상태에서도 계속 예약한다. TTS 생성 횟수가 36,086이라는 뜻이 아니다. GET 경로는 인증과 소유권 확인 및 상태 조회를 수행하므로 Vercel 호출과 Supabase 요청을 함께 만든다. 숨김/유휴/오류 backoff 및 화면 복귀 재조회가 개선 후보이며 완료 통지와 서버 작업의 지속을 보존해야 한다.

`auth-web/app/page.tsx` 제목 번역은 누락 제목을 POST하고 반환된 번역만 캐시에 기록한다. 반환되지 않은 제목과 의존성 변경/실패 재시도가 반복 요청을 만들 수 있다. 15,110회의 정확한 구성은 요청 범위/언어/실패별로 추가 확인해야 하며 하나의 코드 줄로 모두 설명하지 않는다. 이미 처리/진행/재시도 대기를 분리하고 중복 제거를 보존하는 개선 후보를 기록했다.

기존 준비 커밋 `9a2d97c7`의 채팅 조회 최적화는 숨김 중지, 유휴 10초, 작업 중 2초, 오류 backoff/abort를 적용한다. 이번에 발견한 TTS/제목 번역 개선은 그 커밋에 포함되지 않는다.

운영 소스 `auth-web/vercel.json`에는 분당 cron 8개가 있다. 빈 큐일 때의 비용은 검토할 수 있지만 제출 작업·배송/주문 동기화의 지연과 복구 영향을 확인하지 않고 일괄 중지하거나 간격을 바꾸지 않는다.

메모리 비용은 CPU 사용 시각뿐 아니라 함수가 I/O를 기다리며 살아 있는 구간에도 발생할 수 있다. DB 왕복/중복 요청 감소가 도움이 되며 CPU만 낮다고 무료로 해석하면 안 된다. [Vercel Fluid compute 과금](https://vercel.com/docs/functions/usage-and-pricing)

## 3. 큰 응답과 미디어 프록시 전송

12월 20일 UTC origin 전송: `assets/file` 4,652,857,286 bytes(약 4.65GB, 490호출), `ai-chat` 3,507,189,125 bytes(약 3.51GB, 11,696호출)다. 경로별 메트릭이므로 DB와의 전송량 또는 사용자 최종 다운로드량과 같다고 단정하지 않는다.

채팅 GET은 최근 60개 메시지와 작업 context/receipt/progress를 되돌린다. 반복 조회 감소 후 변경분/상태만 반환하는 계약을 검토한다. 작업 소유권·버전·취소·복구 정보를 무턱대고 제거하지 않는다.

`assets/file`은 인증/소유권 확인 후 GCS 또는 기존 Supabase에서 파일을 받아 Vercel을 통해 전달한다. 동영상 `delivery=url`에는 이미 서명 URL 경로가 구현돼 있으므로 모든 동영상이 프록시를 지난다고 설명하면 안 된다. 490건의 실제 미디어 유형과 사용 위치를 확인하고, 필요한 곳에만 소유권 검증 후 제한된 서명 URL 전달을 확장한다. 공개 버킷 전환은 필요하지 않다. 이미지/오디오의 프록시 사용 및 cache/range 동작도 확인 대상이다.

## 4. 관측 비용과 경고

현재 7일 Observability Events $2.5426, 이전 30일 $12.4226이다. 별도 비용 항목이며 Log Ingestion(Supabase)와 다르다. 반복 HTTP 요청 감소를 먼저 측정한다. Plus의 기존 데이터/조회 기능을 잃을 수 있으므로 비용만 보고 관측을 즉시 끄지 않았다. [Observability Plus](https://vercel.com/docs/observability/observability-plus)

최근 production 로그의 제한된 표본에서 이미지 요청에 `PassThrough`의 close/error listener가 11개 추가됐다는 MaxListenersExceededWarning을 확인했다. 이것만으로 실제 메모리 누수를 확정하지 않는다. 요청 종료/취소 시 stream listener 해제를 추적하고 수치 제한만 높여 경고를 숨기지 않는다.

## 5. 리전 확인과 서울 이전 순서

production deployment API는 `regions=[iad1]`, 최근 약 6시간 production function_region 메트릭은 iad1 16,195호출이었다. 같은 시각 읽은 runtime log의 일부 region 필드는 icn1로 표시됐다. 그 필드만 보고 함수 전체가 서울로 옮겨졌다고 결론내리지 않는다. 배포/함수 메트릭 기준으로는 미국 리전이며 Supabase는 Mumbai다. 실제 리전 변경 전 함수별 실행 리전과 요청 ingress 메타데이터를 구분해 다시 확인한다.

서울은 미국과 함수 단가가 다르며 이동 자체를 비용 절감으로 보장하지 않는다. 먼저 요청·오류·응답 크기를 줄인 뒤, DB와 함수 위치를 함께 설계하고 지연/메모리 점유/단가를 비교한다. 실제 Supabase 서울 이전은 백업·복원·Storage/Auth/키/워커 연결·롤백을 준비한 별도 전환 작업이다. 이번 예약에 실제 DB 이전은 포함하지 않는다.

## 증거와 다음 실행

- 실제 C: 원본 증거: `C:/Users/kimse/.codex/tmp/vercel-cost-audit-20261221/`.
- 보관 사본: 이 문서와 같은 브랜치의 `docs/verification/vercel-cost-20261221/`.
- billing-summary.json: 전체 집계, Build 일별 레코드 및 샘플 한계.
- day20-invocations.json / day20-origin.json / day20-cpu.json: 정확한 UTC 하루 쿼리와 결과.
- recent-regions.json: 최근 함수 리전 쿼리와 결과.
- local-function-traces.json: 중복 제거한 로컬 의존성 trace, 운영 번들 크기 아님.
- deployment-sample.json: 제한된 배포 100건의 상태/타깃/커밋 메타데이터.

기존 C: Next production 빌드는 성공했으며 코드는 이번 조사로 바뀌지 않았다. `docs/SUPABASE_OPTIMIZATION_PREP_20261221.md` 및 기존 빌드 영수증의 커밋 범위가 유효하다. 추가 코드를 수정하면 그 변경에 대한 별도 검증이 필요하다. 예약 실행 시 최신 운영 변경을 보존하고 준비된 패치를 재검증해 적용한 다음 같은 조건으로 요청·전송·오류를 비교한다. 비용 집계는 지연될 수 있으므로 배포 직후 절감률을 확정하지 않는다.
