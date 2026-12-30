# Meta 매일 자동 게시

[에어스튜디오 채널 관리](https://studio.airing.work/std?tab=settings&settings_tab=publishing)에서 기본 계정마다 따로 설정합니다. 새 연결은 자동 게시가 꺼진 상태로 시작합니다. 이전 설정이 있는 계정은 다시 연결한 뒤 게시 설정도 다시 저장하세요.

## 1. Meta 쪽 준비

[Meta 앱 대시보드](https://developers.facebook.com/apps/)에서 사용할 제품의 로그인과 게시 권한을 설정합니다. 제품별로 표시되는 앱 ID와 시크릿이 다를 수 있습니다. 개발 모드에서는 사용할 계정에 앱 역할을 지정하고 초대를 수락하세요. 역할이 없는 외부 계정은 앱 심사, 고급 액세스 또는 비즈니스 인증이 필요할 수 있습니다.

| 대상 | 준비할 계정과 앱 | 요청 권한 |
| --- | --- | --- |
| [Threads](https://developers.facebook.com/docs/threads/get-started/get-access-tokens-and-permissions/) | Threads 프로필, Threads API 사용 사례의 앱 ID와 시크릿 | threads_basic, threads_content_publish |
| [Instagram](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login/) | 비즈니스 또는 크리에이터 계정, Instagram Login의 Instagram 앱 ID와 시크릿 | instagram_business_basic, instagram_business_content_publish |
| [Facebook](https://developers.facebook.com/docs/video-api/guides/reels-publishing/) | 콘텐츠 제작 권한이 있는 페이지의 숫자 ID, Facebook 로그인 앱 ID와 시크릿 | pages_show_list, pages_read_engagement, pages_manage_posts |

Meta의 유효한 OAuth 리디렉션 URI에 다음 중 해당 서비스의 주소를 등록합니다. 에어스튜디오의 개발자 앱 연결 설정에 표시되는 값과 정확히 일치해야 합니다.

- https://studio.airing.work/api/commerce/social/oauth/threads/callback
- https://studio.airing.work/api/commerce/social/oauth/instagram/callback
- https://studio.airing.work/api/commerce/social/oauth/facebook/callback

## 2. 에어스튜디오에서 연결

1. 채널 관리 → 채널 · 자동 게시 → 계정 연결 · 카테고리 설정에서 플랫폼을 고릅니다.
2. 개발자 앱 연결 설정에 해당 앱 ID와 시크릿을 입력하고 앱 설정을 저장합니다. 시크릿과 액세스 토큰은 채팅이나 저장소에 남기지 마세요.
3. Facebook은 페이지 ID도 입력합니다. 계정 연결을 눌러 Meta에서 권한을 승인합니다. 돌아오면 해당 플랫폼을 다시 선택하고 연결된 계정 또는 페이지 이름을 확인합니다.
4. 제목·본문 템플릿, 태그, 홍보 구분과 안내 문구를 확인합니다. 스레드는 제목을 포함해 500자 이내로 작성합니다. 글만 게시하면 영상은 첨부되지 않습니다. 새 글은 쇼츠 완성을 기준으로 준비됩니다.
5. 자동 게시 방식에서 매일 한 편을 선택하고 한국 시간을 지정합니다. 게시 권리를 확인하고 게시 설정을 저장하면 별도 승인 없이 전송합니다. 추가 계정은 직접 선택 게시만 지원합니다.

## 3. 운영과 중지

- 매일 모드를 켠 뒤 완성된 본인 프로젝트의 쇼츠를 완성 순서대로 처리합니다. 이전에 만들어 둔 영상은 직접 선택하여 미리볼 수 있습니다. 기본 계정에 적용되는 자동화이므로 카테고리는 영상 필터로 쓰이지 않습니다.
- 세로 MP4 1080×1920, 최대 128MB, 180초 이하가 대상입니다. Facebook 릴스는 3~90초입니다. 세 채널이 함께 쓸 영상은 이 범위로 준비하세요.
- 지정 시각까지 대상이 없으면 건너뜁니다. 뒤늦게 완성된 영상은 다음 날부터 대상입니다. 분 단위 서버 작업과 플랫폼 처리 시간에 따라 실제 공개 시각은 늦어질 수 있습니다.
- 저장 전용, 선택 게시 전용, 별도 판매 작업이나 여행 채널에 묶인 영상은 제외합니다. 특정 프로젝트를 제외하려면 완성 전에 ‘선택 게시만’으로 설정하세요.
- 게시 이력에서 진행 상태와 게시물 링크를 확인합니다. 실패한 작업은 계정 권한과 파일·문구를 확인하세요. ‘플랫폼 결과 확인 필요’가 표시되면 먼저 해당 채널에서 접수 여부를 확인하세요. 중복 방지를 위해 결과가 불분명한 게시 요청은 다시 보내지 않습니다.
- 자동 게시 방식을 끔으로 바꾸고 저장하면 이후 자동 전송을 중지합니다. 대기 중인 영상은 대기 취소를 이용하고, 플랫폼에 이미 접수된 게시물은 해당 플랫폼에서 관리하세요.
