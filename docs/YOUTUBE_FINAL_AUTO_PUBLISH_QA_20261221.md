# 최종 MP4 완료 → 유튜브 자동 게시 검증

## 적용 동작

- AIR 로그인 `POST /api/commerce/social/publish` 한 번으로 저장 정책 검증, 실제 최종 MP4·GCS 세대·SHA 검사, 연결 채널 확인, 작업 등록과 백그라운드 실행을 시작한다. 입력: `channel: "youtube"`, `project_id`, `expected_revision`, `confirmed: true`. 선택 입력은 게시 문구 `edit`, 예상 `expected_asset_id`. 응답 202에 `job`, 소유자 인증이 필요한 `status_url`을 돌려준다. 기존 preview/start/process API는 호환 유지한다. 외부 상품관리 토큰의 채널 관리 권한은 확대하지 않는다.
- 쇼핑 제작의 최종 파일 채택 및 production checkpoint가 완료된 뒤 이벤트를 저장한다. 일반 세로 최종 렌더도 `complete_std_motion_job` 성공 뒤 로컬 워커가 완료 신호를 보낸다. 서버는 호출자가 보낸 소유자를 사용하지 않고 실제 job → project → 최종 asset/SHA와 완료 상태를 조회한다. 제작 run이 있으면 그 run의 채택 완료·취소 여부도 검사한다.
- 쇼츠·9:16만 대상이다. 채널 사용·자동 게시를 켠 이후 완성된 파일만 저장한 공개 범위·문구·지연으로 게시한다. 기존 완성 영상의 소급 업로드는 하지 않는다. 다른 비율·롱폼과 기존 음성은 게시 경로에서 수정하지 않는다.
- 기존 암호화 저장소에 완료 이벤트와 작업 포인터를 먼저 저장한다. Vercel `waitUntil`로 정상 경로를 즉시 실행하고, cron은 유실된 완료 신호·중단·예약·플랫폼 처리 조회를 복구한다. 계정별 실행 잠금과 작업 CAS/lease를 유지하며, cron은 최대 3개 작업을 제한적으로 처리한다.
- 유튜브 세션 생성 → 서버 확인된 청크 전송 → 접수 ID 조회는 진행 가능한 동안 같은 실행에서 이어 처리한다. 유튜브 변환 중에는 조회 간격을 두고, 일시 오류는 기존 백오프로 복구한다. 실행 시간 한도를 넘기면 durable queue가 이어받는다.
- 중복 키는 소유자 범위의 `채널 + 연결 계정 + 프로젝트 + 최종 파일 SHA`다. 완료 이벤트와 수동 단일 요청이 겹쳐도 같은 작업을 반환한다. 불확실한 원격 접수는 새 게시를 생성하지 않고 기존 영수증부터 조회한다. 설정 변경/연결 해제/원본 변경 검사도 유지한다. 프로젝트 취소·삭제·롱폼 전환이 확인되면 남은 파일 전송도 중지하고 기존 접수 결과 조회만 허용한다.
- `videos.list`의 실제 채널 ID·공개 범위·처리 결과 확인 후 완료로 기록한다. 소유자별 영구 웹 알림을 작업·결과별 한 번 저장한다. AIR의 다른 화면에서도 알림을 표시하며, 확인한 알림은 읽음 처리한다. 이메일·OS 푸시는 추가하지 않았다.
- 로컬 워커의 `POST /api/worker/social-publishing`는 기존 worker 인증으로 완료를 전달한다. `action: "status"`와 같은 렌더 job ID로 해당 최종 파일의 공개 가능한 작업 영수증·알림만 조회할 수 있다. OAuth 토큰과 업로드 세션 URL은 응답하지 않는다.

## 실제 운영 QA

신규 **기술 테스트 파일**을 별도로 인코딩해 사용했다. 대본·모델·상품 원본·내레이션 생성은 수행하지 않았다. 정적 QA 안내 화면과 무음 오디오 트랙을 가진 6초 MP4이며, AE 제작 품질이나 내레이션 청취 검증을 대신하는 자료가 아니다.

| 항목 | 확인 결과 |
|---|---|
| QA 프로젝트 | `03bf99a5-0893-4ec1-aafa-c68040010583` · `[기술 QA] 유튜브 자동 비공개 업로드 · 2026-12-21` |
| 실제 파일 | 1080×1920, 영상 6.0초 / 오디오 6.0213초, 35,191바이트 |
| SHA-256 | `13b9fff410679ecc0de7607122589cce8f8bf606e120a5860385625735fc9b40` |
| 실제 렌더 영수증 | 로컬 FFmpeg 인코딩 및 GCS 파일 검사 후 신규 QA 프로젝트에 등록. renderer `ffmpeg_technical_qa`; 실제 파일이 있는 기술 fixture임을 명시 |
| 완료 신호 | 2026-12-21 03:23:30.989 UTC 요청 → 03:23:32.863 UTC HTTP 202 accepted |
| 게시 작업 | `4d3cd93c304c88f2d95c1227f7d22030b44a628ffc8881f2d20efdf58b6c7618` |
| 실제 유튜브 영상 | [새 비공개 QA 영상](https://www.youtube.com/watch?v=5ShuE5kGKL0) |
| 실제 결과 | `processed`, `private`, 채널 `UC3KbFJTqYtoautDGWlL21lg` / `歴史の裏帳簿` |
| 결과 확인 시각 | 2026-12-21 12:24:22 KST. 완료 신호부터 약 52초; 이 단일 측정은 다른 영상의 처리 시간 보장이 아님 |
| 수동 개입 | 최초 완료 신호 뒤 게시 시작·process 버튼 없이 업로드와 결과 확인 완료 |
| 웹 알림 | 업로드·결과 확인 완료 / 비공개 / 해당 영상 링크를 가진 알림 **1건**, 인증된 운영 화면에서 확인 |
| 단일 API 실사용 | 같은 QA 프로젝트를 웹의 `저장 설정으로 유튜브 자동 업로드` 버튼으로 재요청. 기존 완료 작업·영상 유지 |
| 중복 확인 | 재요청 전후 QA 작업의 암호화 영수증 전체 해시·updated_at 동일. 소유자 게시 작업 총 **2건**(#3457 + 신규 QA), 알림 **1건** 유지 |

기술 fixture의 실제 파일 등록·완료 신호·유튜브 접수/처리를 검증했다. 신규 대본부터 AE 전체 제작을 다시 실행한 검증은 아니다. 연결 채널의 YouTube Studio 동영상 세부정보에서도 같은 QA 제목·`https://youtube.com/shorts/5ShuE5kGKL0` 링크·비공개 표시를 확인했다. 영상 전체 재생 완료를 별도로 주장하지 않는다. 업로드 대상 계정의 API로 확인한 private/processed/channelId와 AIR 알림이 게시 완료 근거다. 유튜브 Shorts 피드 배치는 플랫폼이 결정한다.

## 보존 및 배포

- #3457 원본 프로젝트 `94becb36-7f8f-4e20-8487-ccbc290c9b4a`의 전체 project/progress JSON 해시와 updated_at이 기존 기준과 일치한다. 선택 음성·최종 MP4와 기존 비공개 영상 `BQY8X_sIOX4`는 유지했다. #3457을 다시 업로드하지 않았다.
- 유료 음성 API/청취 검수, 기존 음성 재생성, 롱폼 프로젝트 쓰기는 수행하지 않았다. 제작 경로의 회귀 테스트에서 롱폼 정책 제외와 기존 제작 단계 보존을 확인했다.
- 신규 자동 게시 설정은 **켜짐 / 비공개 / 지연 0분**으로 저장했다. 이후 새로 완성되는 쇼츠에 적용한다.
- 운영 코드 첫 검증 배포: `fb28946e5dda5722b3a465b27e2ef82bb6a9a9a8`, Vercel `dpl_4tR3DAUMq6RXFKtGV9CWkRNXiLQw` READY. 최종 코드 `d84601511c7db23519bbc4aa34de7a96fdb79036`, Vercel `dpl_63Y7mG7KRThuBcYuGnGyuFYxtFcc`의 빌드·타입 검사·READY 및 `studio.airing.work` 운영 alias 확인. 중복 요청 문구와 worker 결과 조회, 프로젝트 취소·삭제 시 남은 전송 중지도 포함한다.
- 로컬 G 소스와 supervisor가 실제 선택한 `bubble-image-output/LongformGenerator` worker checkout에 최종 등록 뒤의 짧은 wakeup만 같은 위치에 적용했다. 두 위치의 기존 다른 수정과 release descriptor 선택은 보존했다. supervisor는 작업별 `--once` 프로세스를 시작하므로 다음 프로세스가 새 코드를 읽는다. 이미 실행 중인 프로세스의 hot reload를 주장하지 않으며, 그 프로세스가 보낸 기존 완료 영수증은 cron으로 복구한다.

## 검증

- 게시 서비스/HTTP/이벤트/인증/중복/복구/알림 회귀 테스트 49개 통과.
- 로컬 wakeup의 고정 목적지·인증·시간 제한·실패 격리 Python 테스트 2개 통과.
- 기존 유튜브 OAuth 테스트 1개와 제작 run·쇼핑 finish·롱폼 보존 테스트 3개 통과.
- 로컬 `next build`와 타입 검사 완료. 최종 운영 빌드·타입 검사와 운영 도메인 alias READY 확인.

구현 근거: [Vercel waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil), [YouTube resumable upload](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol), [YouTube videos.list](https://developers.google.com/youtube/v3/docs/videos/list). 대기열 저장·재시도는 AIR 자체 저장소가 담당하며, waitUntil만으로 영구 실행을 보장하지 않는다.
