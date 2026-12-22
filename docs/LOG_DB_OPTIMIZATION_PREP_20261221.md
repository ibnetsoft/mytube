# 반복 로그 오류·DB 조회 최적화 사전 준비

사용자 지시: 반복 로그 오류와 DB 조회도 미리 최적화하고 실제 C:에서
검증한다. 운영 반영은 기존 **2026-12-22 00:49경 Asia/Seoul** 예약에 합친다.

## 준비 소스와 원인

- 브랜치: `codex/supabase-usage-prep-20261221`.
- worktree: `C:/Projects/에어스튜디오/LongformGenerator/_dev/supabase-usage-prep-20261221`.
- 최신 코드: **`4f7303048fd7e5e7156c6039ef54673c3dff7561`**.
  `842ff7a5`의 충돌/조회 변경과 이전 파일/채팅·TTS·제목·배포·polling 최적화를 포함한다.
- 운영 조사에서 확인된 오류는 `save_script_worker_job(jsonb,bigint)`의
  `40001`, `Script job changed on another worker; reload before saving`이다.
  advisory lock과 expected revision 검사는 그대로 보존했다.
- `ScriptStore.request`는 충돌을 일반 연결 장애로 취급했고, `Jobs.sync`는
  같은 오래된 revision을 pending으로 보관해 다시 저장할 수 있었다.
  이 구조를 수정했다. 이전 조사 전체 오류를 하나의 호스트/작업으로 확정한
  것은 아니므로 모든 오류가 이 코드 하나에서 발생했다고 주장하지 않는다.

## 반복 저장과 로그 오류

`StoreRevisionConflict`를 일반 장애와 분리했다. HTTP 상태만 보지 않고 해당
RPC의 DB 코드 `40001`과 실제 알려진 두 메시지를 확인한다. PostgREST의
`40*`가 HTTP 500으로 전달될 수 있기 때문이다. 다른 함수의 serialization
오류나 일반 네트워크/서버 오류를 영구 충돌로 바꾸지 않는다.
[PostgREST 오류 매핑](https://docs.postgrest.org/en/stable/references/errors.html)

충돌이 발생하면 해당 ID 한 건을 제한된 readback으로 확인한다. 저장하려던
**모든** row 필드와 원격 내용이 같고 revision이 더 앞서 있을 때만 응답 유실로
판단해 이미 커밋된 버전을 채택한다. worker/status/request/source/candidate/
references 중 하나라도 다르면 버전을 강제로 최신값으로 바꾸어 재저장하지 않는다.

실제 충돌은 프로젝트 URL·job ID·expected revision별로 쓰기 fence를 둔다.
같은 프로세스의 새 Store 인스턴스와 동시 호출도 공유하며, 로컬 job의 작은
충돌 표시는 재시작 뒤에도 stale 재전송을 차단한다. 원격을 읽지 못한 경우
60초 cooldown 뒤 **읽기만** 재시도한다. GET의 기존 제한된 연결 재시도는
유지하고, 일반 POST timeout을 자동 재전송하지 않는다. 충돌 확인 GET은
해당 ID/limit 1, 시도별 timeout 5초이며 JSON 배열을 반복 확장하지 않는다.

충돌 원인을 추적할 수 있도록 최초에 job/worker/expected/remote revision만
기록하고, 동일 fence의 매 호출마다 같은 로그를 추가하지 않는다. 원문 대본,
후보 payload, 인증 키를 로그에 남기지 않는다. 이것은 오류를 숨기는 변경이
아니라 반복되는 실패 쓰기를 중단하고 별도 상태로 드러내는 변경이다.

## 원본 보존과 종료 정리

- 로컬 console은 `sync_status=conflict`와 HTTP 409를 사용한다. 네트워크
  저장 대기나 저장 완료로 보고하지 않는다.
- live 로컬 파일을 원격 내용으로 덮어쓰지 않고 `sync-conflicts/<version>/`
  아래 local/remote JSON을 별도로 보관한다. 조회 실패 때는 local부터 보관하고,
  원격을 나중에 확인하면 새 version에 양쪽을 보관할 수 있다.
- 채팅의 script child도 새 후보가 생긴 뒤 충돌하면 job/request/candidate와
  별도 원격 사본을 보존한 뒤 실패를 전파한다. 확인되지 않은 대본을 완료
  결과로 발행하지 않는다.
- child 종료 정리에서도 보존된 충돌 또는 읽을 수 없는 로컬 복구 기록을
  확인하면 원격 row를 새로 받아 중단 상태로 덮어쓰지 않는다. 정상적인
  취소 종료와 local stopped acknowledgement 경로는 유지했다.
- 필요한 것은 각 충돌의 실제 로컬/원격 비교다. 이 준비가 기존 운영의
  모든 충돌 row를 이미 병합하거나 복구했다는 뜻은 아니다. 해당 비교는
  예약 운영 반영 시 작업 소유권·취소·최신 버전을 확인하며 수행한다.

## DB 조회

1. 공통 `ScriptStore.request`의 기본 `Prefer: count=exact`를 제거했다.
   총합이 필요한 stats 2개와 history 1개 호출은 명시적으로 exact를 유지한다.
   ID/상태/lease/소유권 조회와 RPC·일반 쓰기에 불필요한 count를 붙이지 않는다.
   건수 미지정일 때 페이지 순회가 행수 기준으로 계속되는 기존 경로는 유지한다.
   exact count는 테이블이 커질수록 느려질 수 있다.
   [PostgREST count](https://docs.postgrest.org/en/stable/references/api/pagination_count.html)
2. active 목록은 실제 소비자가 사용하는 id/worker_id만 읽는다. 단일 job은
   필요한 복구 필드를 명시하고 알려진 ID/limit 1로 읽는다. 필요한 candidate/
   source를 임의로 생략하지 않는다.
3. 진행 heartbeat마다 기존 stats/history 캐시를 무효화하던 동작을 줄였다.
   상태·제목·mode·candidate hash·등록·publish 변화는 즉시 무효화하고,
   같은 상태의 stage/시간 갱신은 기존 stats TTL을 보존하고 history 무효화를
   15초 단위로 합친다. 반환 값의 실제 checked_at/cached 표시를 유지한다.
4. 동시에 들어오는 stats 읽기는 하나의 count 조회를 공유한다. 조회 도중
   중요 상태가 바뀐 결과는 최신 캐시로 굳히지 않도록 epoch를 확인한다.

SQL 함수, 버전 검사, RLS/grant, 인덱스, 로그 정책은 변경하지 않았다.
기존 JSON/이미지/대본의 의미나 작업 취소·lease 확인을 지우지 않았다.
운영 EXPLAIN ANALYZE나 부하 시험, 큰 프로젝트 JSON 반복 확장은 실행하지 않았다.

## C: 검증

- Git archive 소스: 위 최신 커밋. 물리 경로
  `C:/Users/kimse/.codex/tmp/log-db-prep-20261221-4f730304`.
  `C:/Projects`의 G: 연결을 C: 빌드로 취급하지 않았다.
- Python 검증은 C: 모듈을 import하고 테스트용 인증 값만 사용했다. 외부
  TCP 연결은 차단하고 in-process/loopback 테스트만 허용했다. worker home,
  temp/output/scratch도 C: 검증 폴더로 분리했다.
- 같은 실제 충돌을 500회 호출하는 단위시험은 쓰기 1회/확인 읽기 1회,
  로컬/원격 원본 보존과 revision 불변을 검증했다. 실제 운영 호출량이나
  비용 절감률의 측정 결과가 아니다.
- SQLSTATE 분류, 동시 저장, 응답 유실의 정확한 readback, 조회 실패 cooldown,
  원격 삭제/다른 worker/수정 payload, 재시작, API 409, 부분 후보와 종료 정리,
  count/캐시/페이지/미디어 의미의 회귀를 검사한다.
- 최종 Python/UI/Next 결과와 소스·아티팩트 SHA는
  `docs/verification/log-db-optimization-20261221/`를 따른다.
- **최신 C: 소스의 Python 테스트 65개 통과, 실패 0**. 정상 취소 종료와
  충돌/손상된 복구 기록의 종료 정리를 함께 검사했다. 운영용 인증 정보를
  사용하지 않았고 외부 연결 차단이 켜졌음을 영수증에 남겼다.
- C: operator UI JavaScript 문법 검사와 이력 오류/목록 보존 시험도 통과했다.
- **전체 Next.js 14.2.35 production 빌드 성공, exit 0**.
  시작/종료: 2026-12-21 **20:13:18–20:15:44 Asia/Seoul**.
  Build ID: `i9QMJ_nqH4d4fbDNz7OVv`. 컴파일·타입 검사·page data·정적 페이지
  50개 생성·최적화/trace를 완료했고 소스 hash 24개가 전후 같았다.
  기존 lint 생략 설정은 유지했으며 타입 검사를 우회하지 않았다.
- 기존 웹의 공개 설정을 값 복사/노출 없이 연결했고 최종 클라이언트 번들에서
  pica 공개 URL/key 포함 및 누락 경고 0건을 확인했다. 환경/운영 설정을
  변경하지 않았다. physical_drive=C:, deployed=false 기록을 보관했다.
- 이번 worker 변경은 `auth-web/`과 배포 도구의 기존 소스를 바꾸지 않았다.
  이전 웹 76개 테스트 기록은 해당 소스의 증거로 유지하며, 새 worker 검증과
  전체 C: 웹 빌드는 이 단계의 기록을 사용한다. 전체 저장소 테스트 통과를
  주장하지 않는다.

## 예약 반영과 측정

기존 자동화 `e0c744d3-3226-412a-93e1-c767531f8748` 하나에 최신 코드와
검증을 연결한다. 최신 main/production 및 실제 실행 worker 파일을 다시
비교하고 다른 작업을 보존하며 병합한다. `worker-adoption-baseline.json`은
알려진 G: worker 폴더의 읽기 전용 디스크 hash이며 프로세스 adoption 증명은
아니다. 새 worker는 실행 경로/시작 시각/새 상태 응답 및 실제 작업 동작까지
확인한다. 진행 작업·source·승인 녹음·취소/lease를 보존하는 전환을 사용한다.

실제 충돌의 local/remote 복구본을 비교하고, 무조건 revision만 올려 덮어쓰지
않는다. READY/실제 도메인/소스와 기존 미디어·채팅 동작을 함께 확인한다.
동일 조건의 로그 오류·RPC 횟수·DB 전송/CPU와 Vercel 지표를 비교하고 한 번
실행 후 예약을 비활성화한다. 실제 서울 이전이나 신규 유료 프로젝트,
운영 DB DDL/로그 정책 변경은 이 예약의 실행 범위에 추가하지 않았다.

이번 준비에서 운영 DB 쓰기·배포·실행 worker 재시작은 수행하지 않았다.
