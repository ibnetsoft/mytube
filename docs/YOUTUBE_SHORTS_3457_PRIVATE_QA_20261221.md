# #3457 YouTube 비공개 업로드 검증

사용자 요청: 실제 계정 연결 → #3457 최종 MP4 비공개 업로드 → 결과 조회. 기존 롱폼과 음성 보존. 외부 공개 전환·음성 재생성·음성 검수는 범위에 포함하지 않는다.

**결과: 실제 계정 연결·비공개 업로드·YouTube 결과 조회 완료.** [비공개 영상 열기](https://www.youtube.com/watch?v=BQY8X_sIOX4). 실제 채널·공개 범위·처리 상태와 원본 보존 결과는 아래 최종 표에 기록했다.

## 시작 전 확인

- 프로젝트: `94becb36-7f8f-4e20-8487-ccbc290c9b4a`, #3457.
- 원본 기준은 `.runtime/youtube-3457-before.json`에 수정 시각과 전체 project/progress payload SHA로 저장했다. 이 파일에는 계정 키·토큰을 저장하지 않는다.
- 사용자별 YouTube 앱 연결/계정 레코드는 시작 시 모두 없었다. AIR 운영 Google 앱의 클라이언트 ID/시크릿은 설정되어 있었다.
- 운영 앱 점검은 `sys_api_google_drive_client_id`, `sys_api_google_drive_client_secret` 두 키만 읽는다. 관리자/다른 사용자의 Google refresh token이나 기존 YouTube 계정 권한을 가져오지 않는다.

## 연결 방법

설정 바로가기: https://studio.airing.work/std?tab=settings&settings_tab=publishing

1. **유튜브 쇼츠 → AIR 운영 Google 앱 사용**. 앱 시크릿을 브라우저에 표시하거나 사용자별 저장소에 복사하지 않고 운영 앱 참조만 저장한다.
2. **계정 연결** → 사용할 Google 계정과 YouTube 채널을 선택하고 Google에서 권한을 승인한다.
3. AIR에 돌아와 실제 채널 이름 확인.
4. **채널 사용 켜짐**, **완성 후 자동 게시 꺼짐**, **비공개**, **지연 0분**, 이번 상품 홍보의 AI/권리 안내를 확인하고 저장한다. 자동 게시를 켜서 기존 영상을 일괄 등록하지 않는다.
5. 완성 쇼츠에서 #3457 선택 → 미리보기 → 이 설정으로 게시 시작 → 결과 조회·진행.
6. 업로드 세션·video ID를 보존해 중복 전송 없이 진행한다. 실제 YouTube 처리 성공, 대상 channelId, `privacyStatus=private`를 확인한 뒤 결과 링크를 기록한다. 업로드 접수만으로 최종 성공이라 하지 않는다.

## 필요한 앱 설정

AIR 운영 앱은 기존 Google OAuth 클라이언트를 사용하며, 등록 콜백을 공유한다:

`https://studio.airing.work/api/admin/google-drive/oauth/callback`

공통 콜백은 `social_yt.`로 식별되는 일회성 소유자/브라우저 결합 요청만 사용자별 YouTube 연결로 전달한다. 기존 Drive·관리자 채널 요청은 기존 처리 경로를 유지한다. 새 연결의 액세스/갱신 토큰은 새로 승인한 사용자/채널에만 저장한다. 10분·1회 state, 앱 버전, HttpOnly/SameSite nonce, 고정 콜백 검사도 유지한다.

별도 Google 앱을 직접 사용할 경우:

1. [Google Cloud](https://console.cloud.google.com/)에서 프로젝트 선택 → YouTube Data API v3 활성화.
2. Google Auth Platform에서 앱 정보·대상 사용자 설정. 테스트 상태라면 테스트할 Google 계정을 테스트 사용자에 추가한다. 공개 서비스는 Google의 검증/정책 요건을 확인한다.
3. OAuth 클라이언트 유형 **웹 애플리케이션** 생성. 승인된 리디렉션 URI:
   `https://studio.airing.work/api/commerce/social/oauth/youtube/callback`
4. 데이터 액세스 범위: `https://www.googleapis.com/auth/youtube.upload`, `https://www.googleapis.com/auth/youtube.readonly`.
5. AIR 개발자 앱 연결 설정에 Client ID/시크릿 저장 → 계정 연결.

`redirect_uri_mismatch`가 나오면 현재 선택한 앱의 정확한 콜백을 Google 콘솔에 등록해야 한다. `access_denied`/테스트 사용자 제한은 앱 대상 사용자·계정 허용 여부를 확인한다. 로그인 자격 증명과 Google의 새 권한 승인은 사용자 확인 단계다.

## 검사와 증거 구분

- 새 운영 앱 경로와 기존 게시 흐름의 기능 검사 36개 통과. 타입 검사 통과.
- 모의/회귀 검사와 실제 계정 연결·업로드 결과는 구분한다. 실제 실행·복구·완료 증거는 아래에 기록했다.

### 실제 실행 경과

- 운영 코드 `9b3974d273df5a7000734f7e935a584a5823f0b6`, 배포 `dpl_EPxoP3bPZGGk3DnQs6wqP2y6MMc9`, READY 및 `studio.airing.work` 별칭 확인. 기존 관리자 YouTube OAuth 회귀 1개도 통과.
- 로그인 운영 웹에서 **AIR 운영 Google 앱 사용**을 선택하고, 앱 이름 **AIR STUDIO**의 실제 Google 계정/브랜드 계정 선택 화면에 도달했다. 사용자가 계정·권한 승인 단계를 진행했고 콜백 `social_oauth=connected`를 확인했다.
- 연결된 채널은 **歴史の裏帳簿**. AIR 화면의 실제 연결 이름으로 대조했다. 운영 DB의 해당 사용자별 앱/계정 레코드 생성도 확인했다.
- 채널 사용 켜짐·자동 게시 꺼짐·비공개·지연 0분·AI 표시·이번 게시 권리 확인 저장. #3457만 선택하고 실제 최종 MP4 미리보기/파일 버전 검사 후 게시를 시작했다. 제목: **[비공개 QA #3457] 검은 티셔츠, 목선부터 소매까지**. 대본·음성·원본 영상에는 변경하지 않았다.
- 최초 결과 조회에서 작업 상태 **업로드 중 / 플랫폼에 영상 전달 중**을 확인했다. 플랫폼 처리 완료와 비공개 readback은 다음 결과 기록으로 구분한다.
- 이 시점의 #3457 전체 payload SHA와 수정 시각이 시작 전 기준과 일치했다.
- 접수된 작업 ID: `008b216a6dedeba544fe59b8c774356ae5ef36933e434bdccdbbc938553d1008`. 해당 소유자 작업 레코드는 1개이며 재시작용 새 작업을 만들지 않았다.
- 실제 전송 확인 중 `youtube_transfer_uncertain` 오류가 발생했다. 원래 작업/접수 정보를 보존하고 복구를 진행했다. 재개 프로토콜의 HTTP 308 + Location 응답을 일반 리디렉션처럼 처리하면 네이티브 fetch가 예외를 내는 동작을 로컬 HTTP 서버로 재현했다.
- `b6ffa308` 공통 수정: 업로드 세션의 308 응답을 자동 이동 없이 직접 해석, 0바이트 상태 조회에서 빈 문자열 body 제거, 요청 단계별 안전한 오류 코드, 기존 접수 정보가 있는 수동 조회의 제한된 backoff 재조회, 실제 channelId/공개 범위/처리 상태/확인 시각을 이력에 표시. 신규 접수의 불확실한 재전송은 계속 차단한다. 실제 HTTP 회귀를 포함한 게시 검사 39개와 타입 검사 통과.
- 운영 `b6ffa308`의 실제 화면에서 **업로드 세션 접수됨 · 0 / 3049804바이트**를 확인한 뒤 같은 작업의 결과 조회로 재개했다. 실제 **HTTP 308** 상태 응답을 처리하고 **플랫폼 처리 중**으로 전환했다. 새 작업/새 게시 요청을 만들지 않았다.
- `e4fa47c9`는 추가로 Google이 반환하는 갱신 세션 주소를 허용된 Google 업로드 경로에서만 수용하고, 청크의 Range 응답으로 확인된 바이트만 기록한다. 다른 호스트·다른 Google 경로에는 토큰을 보내지 않는 회귀를 포함해 게시 검사 40개가 통과했다.

### 최종 결과 — 실제 비공개 업로드 완료

| 항목 | 확인 결과 |
|---|---|
| 영상 | https://www.youtube.com/watch?v=BQY8X_sIOX4 |
| YouTube video ID | `BQY8X_sIOX4` |
| 업로드 제목 | `[비공개 QA #3457] 검은 티셔츠, 목선부터 소매까지` |
| 채널 | `歴史の裏帳簿` |
| 실제 channelId | `UC3KbFJTqYtoautDGWlL21lg` |
| 실제 공개 범위 | `private` / 비공개 |
| 실제 처리 상태 | `processed` |
| API 결과 확인 시각 | 2026-12-21 11:53:43 KST (02:53:43 UTC) |
| AIR 게시 이력 | `플랫폼 게시 확인` |
| 중복 여부 | 같은 작업 ID 유지, 해당 사용자 작업 레코드 1개 |

YouTube API의 실제 영상 ID·채널·처리 상태·공개 범위를 readback했고, 로그인 유저웹 게시 이력에서 같은 결과와 링크를 확인했다. 이는 모의 응답이 아닌 실제 API 결과다. Shorts 피드 배치·외부 공개 전환·추가 배포는 수행하지 않는다.

최종 원본 확인: #3457의 전체 project/progress payload SHA와 `updated_at`이 시작 전 기준과 일치했다. 원본 영상 `0dda43ac-664f-5404-a199-dd868ad8c1aa`, 1080×1920, 23.041667초, 3,049,804바이트, SHA `27a55bba5dde19d12c10b145e0f7f28fe338391b70e59ed01908372093db5014`를 그대로 사용했다. 기존 롱폼·대본·음성 생성/검수 경로와 승인된 원본은 변경하지 않았다.

현재 사용 설정은 유튜브 계정 연결 유지·채널 사용 켜짐·자동 게시 꺼짐·비공개다. 다음 수동 업로드도 미리보기에서 대상 영상과 문구를 확인하고 시작할 수 있다.

최종 공통 경로 코드 `e4fa47c9ed2352d4bf6051132ac630ed69803a9d`, production 배포 `dpl_8Rs9qHA3zCPH9cXjbsgzJRJLb3um` READY 및 운영 도메인 별칭 확인. 생산 Next 빌드·타입 검사 통과. 게시 경로 검사 40개, 기존 관리자 YouTube OAuth 회귀 1개 통과.

공식 문서: [YouTube 인증 설정](https://developers.google.com/youtube/data/guides/authentication), [웹 서버 OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [테스트 영상 비공개 업로드](https://developers.google.com/youtube/data/guides/uploading_a_video).
