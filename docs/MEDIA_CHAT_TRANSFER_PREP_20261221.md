# 파일 전송·채팅 응답 최적화 사전 준비

후속 반복 로그/DB 조회 개선을 합친 최신 코드는 `4f730304`다.
최신 C: 전체 빌드와 worker 검증은 `docs/LOG_DB_OPTIMIZATION_PREP_20261221.md`를
따른다. 아래 미디어/채팅의 837d3820/76개 기록은 해당 시점의 증거로 보존한다.

사용자 지시: 파일 전송과 채팅 응답 크기도 미리 최적화하고 실제 C:에서
빌드 검증한다. 운영 반영은 기존 예약 **2026-12-22 00:49경 Asia/Seoul**에
이전 Supabase·TTS·제목 번역·중복 빌드 최적화와 함께 수행한다.

## 준비 소스

- 브랜치 `codex/supabase-usage-prep-20261221`.
- worktree `C:/Projects/에어스튜디오/LongformGenerator/_dev/supabase-usage-prep-20261221`.
- 최신 코드 커밋 **`837d382048bb98cbec053bbb5e97fdb93eb447a9`**.
  미디어/채팅 변경 `60e64b75`와 이전 `e4880a43`, `9a2d97c7`을 포함한다.
- C: 검증 소스는 이 Git 커밋에서 archive로 내보냈다. 최신 운영 변경을
  덮어쓰는 기준점으로 사용하지 않는다. 예약 시 최신 소스에 변경을 병합한다.

## 파일 전송

`assets/file`의 기존 프로젝트/자산 소유권, 허용 상태 및 Native 검증을 먼저
통과한 뒤 이미지·오디오에도 `delivery=url`을 지원한다. GCS 또는 기존
Supabase의 private URL만 발급하며 공개 버킷/ACL로 바꾸지 않는다. 이미지와
오디오는 60분, 기존 동영상 재생 계약은 24시간으로 유지한다. JSON 응답은
private/no-store, 인증별 Vary, referrer 제한을 적용한다. URL 요청이 파일
캐시의 ETag로 304 처리되지 않도록 분리했다.

`stdAssetFileFetch.ts`를 실제 프로젝트 이미지/오디오 복원, 자막/최종 녹음
읽기 및 채팅 비교 영상의 파일 읽기에 연결했다. 인증된 같은 앱의 URL 확인
요청 뒤 저장소 bytes는 앱 Authorization·대리 조회 헤더·쿠키·referrer 없이
받는다. 기존 썸네일/씬 preview=960 경로와 동영상 range 재생 URL 경로는
그대로 유지한다. 비교 영상의 실제 파일 SHA 검증도 유지한다.

직접 받기가 CORS/만료/저장소 문제로 실패하면 인증된 기존 proxy reader로
돌아간다. 실패한 프로젝트/세션은 5분 동안 proxy를 우선하여 모든 자산의
인증 조회가 이중으로 반복되는 일을 막는다. 최대 100개의 작은 실패 표시만
메모리에 두며 signed URL이나 파일을 로컬 영구 저장소에 추가하지 않는다.
인증 실패는 파일 요청을 재시도하지 않고, 관찰 요청 취소는 proxy 재요청으로
바꾸지 않는다. URL 서명 장애도 기존 primary/archive reader를 사용할 수 있다.

2026-12-21 19:29 KST에 실제 `air-studio-prod` 버킷 메타데이터를 읽기 전용으로
확인했다. CORS는 `https://studio.airing.work`의 HEAD/GET/PUT을 허용한다.
버킷 설정을 변경하지 않았다. 다른 preview/local origin은 fallback 대상이
될 수 있다. 예약 반영 후 실제 운영 도메인의 다운로드와 재생을 검증한다.

직접 전송은 Vercel 중계 bytes를 줄이는 변경이다. 같은 원본을 받는 저장소
자체의 전송량이나 Supabase legacy Egress까지 같은 비율로 감소한다고
해석하지 않는다. 전체 미디어를 다시 생성하거나 승인 녹음을 변경하지 않았다.

## 채팅 변경분 전송

신규 웹 클라이언트가 최대 6KB의 cursor 헤더로 마지막 메시지 seq와 기존
작업/버전 동작의 내용 revision을 보낸다. 첫 진입과 이전 대화 페이지는
완전한 기존 snapshot을 받고, 주기 조회는 새 메시지와 변경된 작업만 받는다.
기존 클라이언트/잘못된 cursor에는 기존 전체 응답 계약을 유지한다.

새 메시지는 owner 범위에서 seq 오름차순, 최대 60개씩 읽는다. 한 번에
60개보다 많이 쌓였어도 누락 없이 후속 조회한다. 이미 불러온 대화·작업·버전
동작과 older_cursor는 클라이언트에서 병합해 보존한다. 오래된 페이지를 많이
열어도 최근 대화와 진행 중인 작업/버전의 부모를 우선해 최대 100개 요청을
추적한다. 소유자/로그인 전환 및 mutation 중 늦은 응답 폐기 검사는 유지한다.

작업 revision은 전체 공개 작업 레코드와 등록/선택 링크를 포함한다. 작업의
context, receipt, 상세 결과, 대본, 품질 메모, 시도/취소/버전 정보를 잘라내지
않는다. 변경된 작업은 그대로 온전하게 전달한다. DB timestamp의 microsecond
변화도 transport revision에 포함해 같은 millisecond의 갱신을 놓치지 않는다.

소스 SQL에서 worker가 같은 request/role/attempt의 assistant 메시지를
UPSERT하는 경로도 확인했다. 새 seq만 읽으면 이 수정을 놓치므로, 변경된
작업의 최근 표시 범위 assistant 응답을 owner/ID/seq로 제한해 다시 읽는다.
기존 seq를 교체 병합하여 완성 응답 수정도 반영한다. 관련 SQL에는
`std_ai_chat_message_history(owner_email,seq desc)` 인덱스 정의가 있다.
실제 운영 query plan 변경이나 DDL은 실행하지 않았다.

이 전송 최적화가 모든 DB 조회를 없애는 것은 아니다. 현재 작업의 상세 DB
읽기와 소유권·취소·worker 연결·등록 확인을 유지하고, 메시지의 반복 읽기와
브라우저에 다시 보내는 전체 payload를 줄인다. runtime 상태를 캐시된 성공으로
대체하지 않는다.

## 검증과 영수증

- 실제 C: 경로: `C:/Users/kimse/.codex/tmp/media-chat-prep-20261221-837d3820`.
  `C:/Projects`의 G: 연결과 구분한다.
- package.json/lockfile이 이전 C: lockfile 설치와 같음을 확인하고 C:
  node_modules만 재사용했다. 새 소스·출력·로그·temp/cache는 C:에 분리했다.
- 첫 빌드에서 root worker 환경에 웹 인증용 공개 anon key가 없다는 경고를
  발견했다. 검증 runner가 기존 `auth-web/.env.local`의 공개 설정 두 개만
  연결하도록 고쳤고 pica project ref 일치를 확인했다. 환경 파일/키 값을
  문서나 소스에 복사하지 않았으며 실제 운영 설정도 변경하지 않았다.
  최종 빌드는 이 웹 설정으로 수행하며 별도 build-environment 영수증을 남긴다.
- 이 최신 소스로 C:의 관련 Node 테스트 **76개 통과, 실패 0**.
  이전 37개와 채팅 변경분/수정/페이지 경계/대량 역사/버전·등록, private URL,
  타인 소유권/비인증, 서명 실패/CORS fallback/취소, 범위 요청을 포함한다.
- 대본/대화가 큰 합성 fixture에서 전체 snapshot **268,915 bytes**, 변경 없는
  delta **199 bytes**를 확인했다. 원시 JSON 전송 계약의 비교다. 운영 트래픽,
  압축 후 bytes, 청구액 또는 전체 Supabase 비용 절감률의 실측은 아니다.
- 전체 Next production 빌드의 최종 결과와 SHA는
  `docs/verification/media-chat-transfer-20261221/` 영수증을 따른다.
- **Next.js 14.2.35 전체 production 빌드 성공, exit 0**.
  최종 시작/종료는 2026-12-21 **19:39:09–19:41:01 Asia/Seoul**,
  Build ID는 `1a-yaPBl0pkNWDpXg3dgF`다. 컴파일·타입 검사·page data·
  정적 페이지 50개 생성·최적화/trace를 완료했다. 소스 SHA 17개가 빌드
  전후 같고 physical_drive는 C:, deployed는 false다.
- 생성된 브라우저 번들에 기존 pica 공개 URL과 anon key가 실제 포함됐음을
  값 노출 없이 확인했다. 최종 공개 설정 누락 경고 **0건**.
  `build-environment.json`과 `client-environment-check.json`에 기록했다.
- 별개의 기존 chat bridge mock fixture 3건까지 포함한 전체 저장소 테스트
  통과를 주장하지 않는다. 기존 Next 설정의 lint 생략과 타입 검사를 구분한다.

## 예약 실행

기존 자동화 `e0c744d3-3226-412a-93e1-c767531f8748` 하나에 이 소스와
영수증을 연결한다. 예약 시 최신 운영 앱과 워커를 확인하고 다른 작업을
보존한 채 준비 변경을 병합한다. 소스가 달라진 병합 결과는 C:에서 재검증한다.
`docs/VERCEL_DEPLOYMENT_WORKFLOW.md`의 단일 빌드 경로를 사용한다.
READY/실제 도메인/소스와 인증된 채팅·소유권·새 응답/기존 수정 응답·미디어
복원·직접 전송/fallback·음성/영상 재생·worker adoption을 각각 확인한다.
반영 전후 같은 조건의 요청·응답·origin bytes와 DB 지표를 비교하고 한 번
실행 후 자동화를 비활성화한다. 실제 서울 이전·DB DDL·로그/요금제 변경을
이 준비 작업에 추가하지 않는다.

이번 준비에서 원격 빌드/운영 배포, 버킷 설정 변경, DB 쓰기, 워커 재시작은
수행하지 않았다. 버킷 확인은 메타데이터 읽기만 수행했다.
