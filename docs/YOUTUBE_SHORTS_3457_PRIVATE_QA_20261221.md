# #3457 YouTube 비공개 업로드 검증

사용자 요청: 실제 계정 연결 → #3457 최종 MP4 비공개 업로드 → 결과 조회. 기존 롱폼과 음성 보존. 외부 공개 전환·음성 재생성·음성 검수는 범위에 포함하지 않는다.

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

## 현재 증거 단계

- 새 운영 앱 경로와 기존 게시 흐름의 기능 검사 36개 통과. 타입 검사 통과.
- 운영 계정 승인·실제 업로드 결과는 실행 후 아래에 추가한다. 이 기록 자체는 계정 연결/업로드 완료 증거가 아니다.

공식 문서: [YouTube 인증 설정](https://developers.google.com/youtube/data/guides/authentication), [웹 서버 OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [테스트 영상 비공개 업로드](https://developers.google.com/youtube/data/guides/uploading_a_video).
