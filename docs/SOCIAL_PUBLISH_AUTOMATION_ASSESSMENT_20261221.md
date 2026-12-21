# 쇼츠 게시 자동화와 API 실행 구조 검토

후속 구현 완료: 단일 YouTube 게시 API, 최종 MP4 완료 이벤트, 연속 백그라운드 실행, 영구 웹 알림을 운영에 적용하고 신규 비공개 QA로 검증했다. 최신 동작·중복 방지·배포 근거는 [실제 자동 게시 검증 기록](YOUTUBE_FINAL_AUTO_PUBLISH_QA_20261221.md)을 따른다. 아래 내용은 구현 전 조사 시점의 기록이다. 외부 상품관리 토큰의 게시 권한 개방은 포함하지 않았다.

사용자 질문: 화면에서 하나씩 클릭해야 하는지, API를 만들면 더 빠르게 처리할 수 있는지 조사.

**결론: 유튜브는 계정 권한 승인 후 매번 화면을 조작할 필요가 없다. AIR의 실제 업로드·처리 결과 조회는 이미 API다. 현재 자동 게시도 구현되어 있다. 속도 개선의 우선 대상은 분 단위 작업 실행, 단계별 대기, 외부 프로그램에서 사용할 단일 게시 요청 경로다.**

이 문서는 조사와 개선 설계다. 아래 제안 API·즉시 실행 워커를 새로 구현하거나 운영 자동 게시 설정을 변경한 기록이 아니다. 새 업로드·#3457 재게시·프로젝트/음성 변경은 수행하지 않았다.

## 현재 무엇이 수동이었는가

| 과정 | 현재 구현과 필요한 사용자 동작 |
|---|---|
| 최초 Google 계정·채널 선택/권한 동의 | 실제 사용자가 승인. 토큰이 유효하게 유지되는 동안 영상마다 다시 로그인할 필요 없음. 철회/만료 등에는 재연결 가능성 있음 |
| AIR 앱 설정 | 운영 Google 앱 사용으로 키 재입력 없이 연결 가능. 직접 만든 앱의 Client ID/시크릿 경로도 유지 |
| 영상·제목·공개 범위 선택 | 수동 게시 UI에서 선택 가능. 자동 게시를 켜면 저장한 채널별 설정으로 새 완성 쇼츠를 준비 |
| 파일 업로드 | `SocialTransport.youtube()`가 YouTube `videos.insert` 재개 세션 → 실제 MP4 바이트 전송. YouTube Studio의 업로드 버튼을 매번 누르는 구조가 아님 |
| 상태 조회 | `videos.list`로 처리·channelId·실제 privacyStatus 조회. 사용자용 결과 조회 버튼과 인증된 백그라운드 cron 모두 제공 |
| UI 검증 | #3457 실사용 검증에서 설정 저장·미리보기·게시 시작·결과 표시를 실제 화면에서 확인했음. 이 브라우저 검증 과정은 일반 업로드 실행의 필수 단계가 아님 |

#3457 테스트에서는 자동 게시를 꺼 두고 해당 영상 한 건만 비공개로 시작했다. 실제 결과는 `BQY8X_sIOX4`, `processed`, `private`, 채널 `歴史の裏帳簿`. 초기 계정 승인, UI 검증, 전송 오류 수정·배포가 함께 포함된 소요시간을 순수 API 업로드 성능으로 해석하지 않는다.

## 이미 있는 AIR API

- `POST /api/commerce/social/app/managed`: 운영 Google 앱 선택.
- `POST /api/commerce/social/oauth/start`: OAuth 시작. Google 승인 후 서버 콜백이 소유자별 계정 연결 저장.
- `POST /api/commerce/social/configure`: 채널별 자동 게시·문구·공개 범위·지연 설정 저장.
- `POST /api/commerce/social/preview`: 실제 원본·계정·설정 검증, 게시 미리보기 생성.
- `POST /api/commerce/social/start`: 확인한 미리보기로 게시 작업 등록.
- `POST /api/commerce/social/process`: 해당 작업 진행·기존 접수 상태 조회.
- `GET /api/commerce/social/state`: 연결·설정·최근 게시 작업 조회.
- `/api/cron/social-publishing`: 브라우저가 닫혀도 게시 대기열과 신규 완성 쇼츠 발견을 처리.

현재 이 경로는 AIR 로그인 소유자 범위다. 외부 상품 연동 토큰은 게시/계정 관리에서 403으로 거절한다. 외부 상품관리 프로그램에 게시 요청을 개방하려면 별도 최소 권한·소유자/채널 범위와 취소/버전 검사를 설계해야 한다. OAuth 토큰을 외부 프로그램이나 브라우저로 전달하는 방식은 사용하지 않는다.

## 확인한 지연 요인

| 코드 위치 | 현재 동작 | 개선 대상 |
|---|---|---|
| `auth-web/vercel.json` | social-publishing cron이 매분 실행 | 정상 실행은 완료 이벤트로 즉시 깨우고 cron은 누락/중단 복구로 유지 |
| `socialPublishingService.ts:processSocialPublishingQueue` | 전역 게시 작업 최대 1개와 소유자 발견 최대 1개를 처리하고 종료 | 계정별 직렬화·플랫폼 제한을 유지하면서 서로 다른 계정/작업의 제한된 동시 처리 |
| `socialPublishingService.ts:process` | `transport.step` 한 번 후 다음 처리 시각을 30초 뒤로 설정 | 진행 가능한 네트워크 단계는 같은 워커 실행에서 연속 처리. 플랫폼의 비동기 변환을 기다릴 때만 후속 조회 예약 |
| `socialPublishingTransport.ts:youtube` | 세션 접수, 실제 파일 전송, 처리 readback이 각 단계 | 같은 승인 작업 안에서 세션 생성→파일 전송을 이어 진행. 최종 결과 조회는 API 응답에 따라 비동기로 계속 |
| `socialPublishingService.ts:preview/process`, `socialPublishingSource.ts:bytes` | 미리보기와 첫 전송에서 같은 원본 전체를 다시 읽어 검사 가능 | 검증된 동일 GCS 세대·SHA의 결과 재사용 검토. 소스/세대/설정이 바뀌면 반드시 재검증 |
| `socialPublishingService.ts:discover` | 완성 run/렌더 queue를 정기 발견 | 최종 MP4의 저장·채택 완료 이벤트에서 같은 중복 방지 키로 게시 요청 생성 |

실제 전송 속도·YouTube 인코딩 속도·할당량은 AIR가 보장할 수 없다. 줄일 수 있는 것은 UI 조작과 스케줄러 대기다. 배수나 완료 시간 약속은 개선 후 실측이 필요하다.

## 권장 개발 순서

1. **한 번의 게시 요청으로 작업을 끝까지 진행**. 기존 prepare/validate/enqueue/transport를 공통 서비스로 묶는다. 화면은 게시 시작 한 번과 진행/완료 표시를 제공한다. 서비스 내부의 실제 원본/채널/공개 범위 확인은 생략하지 않는다.
2. **최종 MP4 완료 이벤트에서 자동 요청**. 사용자가 자동 게시를 승인한 채널과 승인 이후 완성된 쇼츠만 대상으로 한다. 저장한 문구·공개 범위를 고정하고, 기존 cron 발견 경로와 같은 중복 방지 키를 사용한다.
3. **즉시 실행 워커와 단계별 연속 처리**. 예약 시각·취소·계정 해제·설정 버전을 매 전송 전 확인한다. 원격 접수 ID를 먼저 저장하고 이어 진행한다. 변환 중일 때만 지연 조회/백오프를 적용한다.
4. **외부 연동용 단일 게시 API**. 예: 제안 `POST /api/commerce/social/publish`, 입력은 소유권이 검증된 project/asset 식별자, 채널 선택, 저장 정책 버전, idempotency key. 새로 만든 API가 아니며 경로명도 설계안이다. 202 응답으로 작업 ID를 반환하고, 소유자 범위의 상태 조회/완료 통지를 제공한다.
5. **운영 검증**. 명시 승인한 신규 비공개 QA 건으로 브라우저를 닫은 상태에서 완료·오류 복구·중복 없음·실제 private/channelId/processed를 검증한다. 이미 게시한 #3457을 다시 올려 테스트하지 않는다.

권장 운영 흐름:

`최초 계정 승인·게시 정책 저장 → 상품 쇼츠 제작 시작 → 최종 MP4 저장 완료 → 자동 게시 요청 → 업로드 → 플랫폼 처리 조회 → 결과 URL·상태 저장/알림`

## 플랫폼별 차이

- 유튜브: OAuth 승인과 정상 연결이 유지되면 API 업로드·결과 조회 자동화 가능. API 키만으로 사용자 채널에 업로드하는 기능이 아니다.
- 인스타 릴스·스레드: 현재 연결/게시 어댑터와 자동 대기열 있음. 실계정/앱 권한 검증은 유튜브 실검증과 별개이며 해당 채널의 승인 상태에 따라 진행한다.
- 틱톡: 공식 지침상 영상별 미리보기, 사용자 직접 공개 범위 선택, 업로드 동의가 필요하다. API가 있어도 저장 설정만으로 무인 전송하는 방식으로 바꾸지 않는다.
- 네이버 블로그·티스토리: 현재 구현은 API 종료에 따른 게시 패키지 준비. 일반 글쓰기 공식 API 부재를 API 이름 추가로 해결했다고 하지 않는다. 별도로 승인된 실제 쓰기 연동 수단을 확보하기 전에는 편집기 등록을 구분한다.

## 근거

- 현재 저장소 `4b348816`의 실제 `auth-web/app/api/commerce/social/[[...path]]/route.ts`, `socialPublishingService.ts`, `socialPublishingTransport.ts`, `socialPublishingOAuth.ts`, `socialPublishingSource.ts`, `vercel.json`.
- [실제 #3457 계정 연결·비공개 업로드 기록](YOUTUBE_SHORTS_3457_PRIVATE_QA_20261221.md).
- [Google YouTube 인증·refresh token](https://developers.google.com/youtube/data/guides/authentication).
- [YouTube API 업로드](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert), [재개 가능한 업로드](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol).
- [TikTok 콘텐츠 공유 기준](https://developers.tiktok.com/docs/en/content-sharing-guidelines).
