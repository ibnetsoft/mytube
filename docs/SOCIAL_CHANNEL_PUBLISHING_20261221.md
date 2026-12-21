# AIR Studio 채널 설정과 쇼츠 게시

유튜브 후속 개선: 최종 MP4 완료 신호로 즉시 자동 실행하고 실제 채널·비공개/공개 범위·처리 결과를 확인한 뒤 웹 알림을 저장한다. 기존 완성 쇼츠도 저장 설정으로 한 번 요청할 수 있다. [단일 API와 실제 신규 비공개 QA 기록](YOUTUBE_FINAL_AUTO_PUBLISH_QA_20261221.md) 참조.

사용 위치: 유저웹 **설정 → 채널 · 자동 게시**.

바로가기: https://studio.airing.work/std?tab=settings&settings_tab=publishing

| 채널 | 구현한 동작 | 연결 조건 |
|---|---|---|
| 유튜브 쇼츠 | 완성 후 자동 업로드, 비공개/일부 공개/전체 공개, 처리·계정·공개 범위 조회 | Google OAuth, YouTube Data API |
| 인스타그램 릴스 | 영상 컨테이너 생성 → 처리 조회 → 게시 → 게시물 링크 확인, 피드 공유 선택 | Instagram Login, 비즈니스/크리에이터 계정, 게시 권한 |
| 스레드 | 영상 컨테이너 생성 → 처리 조회 → 게시 → 게시물 링크 확인 | Threads OAuth, 게시 권한 |
| 틱톡 | 자동으로 **확인 대기** 준비. 영상별 미리보기·직접 고른 공개 범위·광고 표시·음악 및 업로드 동의 후 전송, 완료 상태 조회 | TikTok Login/Content Posting, 앱 심사, AIR 미디어 URL 도메인 검증 |
| 네이버 블로그 | 글 초안·HTML·영상 다운로드·이미지 첨부 목록 준비, 글 복사, 편집기 열기 | 블로그 ID. 일반 글쓰기 API 종료로 편집기에서 등록 완료 필요 |
| 티스토리 | 위와 같은 게시 패키지 | 블로그 ID. Open API 종료로 편집기에서 등록 완료 필요 |

블로그 초안 준비와 실제 게시 완료는 다른 상태다. 이 릴리스는 네이버·티스토리 로그인을 저장하거나 비공식 쓰기 API를 호출하지 않는다. Shorts 피드 노출·추천은 YouTube에서 결정하며, 업로드 성공과 구분한다.

## 연결과 사용

1. 채널 카드 선택. 유튜브는 **AIR 운영 Google 앱 사용**으로 키 재입력 없이 연결할 수 있다. 직접 만든 앱을 사용할 때와 다른 채널은 개발자 앱 설정에서 앱 ID/시크릿을 저장한다.
2. 직접 만든 앱이라면 화면에 표시되는 **해당 채널의 콜백 URL**을 개발자 콘솔에 등록. 운영 Google 앱은 기존 AIR 공통 등록 콜백을 사용한다.
3. 계정 연결에서 OAuth 승인 후 AIR로 돌아와 계정 이름 확인.
4. 제목·본문 템플릿, 태그, 홍보 안내, 공개 범위, 게시 지연, 사용 권한 확인을 저장. **채널 사용**과 원하는 경우 **완성 후 자동 게시/준비**를 켠다.
5. 이후 완성된 쇼츠부터 자동 대기열로 들어간다. 기존 영상은 완성 쇼츠를 직접 선택 → 미리보기 → 게시 시작으로 요청한다. 기본값은 모든 채널 꺼짐이며 기존 #3457을 자동 게시하지 않는다.
6. 이력에서 대기 취소, 결과 조회·진행, 게시물 링크 또는 블로그 패키지를 확인한다. 이미 접수된 게시물 삭제·공개 범위 변경은 해당 플랫폼에서 관리한다.

템플릿 변수는 `{title}`, `{product_name}`, `{product_url}`. 게시 전 문구 편집 가능. 스레드는 최종 문구 500자, 릴스·틱톡 2200자. 현재 공통 파일 범위는 **1080×1920 MP4, 음성 트랙 포함, 180초 이하, 128MB 이하**다. 별도 재인코딩과 음성 생성·검수는 수행하지 않는다.

### 앱 설정

- YouTube: Google Cloud에서 YouTube Data API v3 활성화 → 웹 OAuth 클라이언트 생성 → `youtube.upload`, `youtube.readonly`. OAuth 앱의 게시 상태·테스터·사용자 제한은 Google 콘솔에서 확인한다. 2026년 현재 영상 API 문서에 따라 예전의 ‘미검증 앱은 무조건 비공개’ 제한을 AIR가 임의 적용하지 않는다. 사용자가 정한 공개 범위와 실제 결과를 대조한다.
- Instagram: Meta 앱의 **Instagram API with Instagram Login** 사용. `instagram_business_basic`, `instagram_business_content_publish`. Facebook Page 방식의 토큰·권한과 혼용하지 않는다. 개인 일반 계정은 지원 대상이 아니다.
- Threads: Meta Threads 앱 ID/시크릿. `threads_basic`, `threads_content_publish`.
- TikTok: Login Kit와 Content Posting의 Direct Post, `user.info.basic`, `video.publish`. `https://studio.airing.work/api/commerce/social/media/`의 도메인 또는 URL 접두사를 개발자 앱에서 실제 검증한 뒤 설정에 표시한다. 공개 게시 심사 여부도 운영자가 실제 결과를 확인해 표시한다. 이 체크는 플랫폼 심사 자체를 수행하거나 승인을 증명하지 않는다. 미심사 앱은 나만 보기로 제한하며 TikTok 자체의 계정·사용량 제한도 적용된다. 내부 전용 업로더는 TikTok 심사 대상 용도에 맞지 않을 수 있으므로 공개 서비스 앱 요건을 충족해야 한다.

TikTok에서는 공개 범위를 미리 선택하지 않는다. 댓글·듀엣·이어 붙이기와 홍보 표시도 기본 꺼짐이다. 최신 creator_info의 선택지와 제한을 표시하고, 게시할 때 다시 확인한다. 내 브랜드·제3자 유료 파트너십 표시와 AI 표시를 선택할 수 있다. 음악 확인과 필요한 브랜디드 콘텐츠 정책 동의는 영상·문구·계정에 결합해 기록한다. 서버의 저장 영상은 검증된 AIR URL에서 `PULL_FROM_URL`로 전달한다. 게시 완료 후 프로필 반영에는 시간이 걸릴 수 있다.

## 공통 경로와 보호 범위

- 새 인증된 `/api/commerce/social/` 경로. AIR 소유자 인증·같은 출처 검증. 외부 상품 연동 토큰으로 계정·게시 설정 관리 불가. 기존 관리자 YouTube 연결·레거시 `/api/publishing`과 분리.
- 기존 보안 함수를 사용해 앱 키·액세스/갱신 토큰·업로드 세션·미디어 주소를 서버 저장소에서 암호화. 클라이언트에 시크릿을 다시 반환하지 않는다. 레코드 키에 소유 범위를 결합한다.
- OAuth state는 브라우저 nonce, 소유자, 채널, 앱 버전, 콜백 도메인에 결합하고 10분·1회 사용. 신원을 API로 조회한다. 토큰 갱신은 CAS로 직렬화하며 변경·해제된 연결을 다시 사용하지 않는다.
- 프로젝트 소유자, 현재 쇼츠 모드, 선택된 최종 파일, 저장 상태, 실제 GCS 세대·바이트·SHA·MP4 트랙·길이를 확인한다. 전달 파일의 GCS 세대를 고정한다.
- 계정·프로젝트·최종 SHA별 작업 키로 이중 클릭·대본 완료 이벤트와 렌더 완료 이벤트의 중복 등록을 막는다. 채널 설정 버전·계정 버전·CAS 임대 사용. 전송 전 취소와 버전 변경을 검사한다.
- YouTube 재개 가능한 세션/오프셋을 보존한다. Meta 컨테이너/게시 ID와 TikTok publish_id를 보존한다. 응답 유실은 기존 접수 상태를 먼저 조회한다. 식별자도 유실된 불확실한 게시를 임의로 다시 등록하지 않는다. 명확히 전송 전 실패한 작업만 새 미리보기와 명시 시작으로 재요청 가능하다.
- Instagram/Threads/TikTok용 전달 URL은 24시간·추측 불가능·작업/원본 한정 기능 주소다. GET/HEAD와 Range를 제공하고 취소/실패/만료 시 거절한다. 영구 공개 버킷이나 로그인 쿠키를 전달하지 않는다.
- 브라우저가 닫혀도 `/api/cron/social-publishing`이 기존 CRON_SECRET 검증 후 분당 최대 게시 작업 1개와 소유자 발견 작업 1개를 진행한다. 제작 완료 run과 일반 렌더 완료 queue를 각 10건 이내로 읽고 시간+ID 커서를 사용한다. 설정을 켠 시점 이전 완료물과 롱폼을 자동 게시하지 않는다. 물량·플랫폼 처리에 따라 지연될 수 있다.
- 프로젝트/자막/음성/기존 렌더를 변경하는 쓰기 경로를 추가하지 않았다. 공개 게시를 테스트 목적으로 자동 실행하지 않는다.

## 검증 기록

- 계정·원본 분리, 중복/동시 시작, 설정/계정/파일 변경, 취소, 불확실 응답, TikTok 동의/creator 제한, 블로그 패키지, OAuth, 실제 MP4 읽기·Range와 인증/cron 회귀 검사.
- 실제 #3457 최종 파일을 읽기 전용 확인: `0dda43ac-664f-5404-a199-dd868ad8c1aa`, 1080×1920, 23.041667초, 3,049,804바이트, SHA-256 `27a55bba5dde19d12c10b145e0f7f28fe338391b70e59ed01908372093db5014`. 실제 MP4 컨테이너·저장 세대·해시 일치. 외부 게시와 음성 청취/생성/검수는 수행하지 않음.
- 실제 플랫폼 승인·계정 연결·실게시 성공 검증은 별도 증거가 필요하다. 모의 API 검사를 실제 플랫폼 게시 성공으로 보고하지 않는다. 최종 배포·화면 검증 기록은 아래 후속 기록에 덧붙인다.

### 운영 반영 기록

- 초기 설정 기능 코드 `f59bac807db9e80d3999dcbdce0a1ed48f279f5a`, Vercel production `dpl_Atmc6AVuht1FHC91XH26uC2SihLp`, READY 및 `studio.airing.work` 별칭 확인. Next 생산 빌드·타입 검사 통과.
- 새 게시 검사 34개, 기존 국내 상품·엑셀·등록·동기화·주문 검사 126개, 기존 관리자 YouTube OAuth 회귀 1개 통과. 마지막 검사는 저장소 루트에서 실행하는 기존 실행 방식을 사용했다.
- 로그인된 운영 Chrome에서 6개 카드, 각 채널 설정·연결 조건, 제목·본문·공개 범위·지연·권리 선택, #3457 완성 목록, 연결 전 비활성화, 블로그 API 종료/초안 안내를 실제 확인했다. 전체 설정 화면은 3열 카드와 내부 세로 스크롤로 겹침 없이 표시됐다.
- 유튜브 설정은 **사용 꺼짐·자동 게시 꺼짐·비공개·권리 미확인** 기본값 그대로 저장해 API와 DB 레코드 생성을 확인했다. 앱 자격 증명이나 실계정 연결은 추가하지 않았다. 저장 성공 문구가 폼 재마운트 때 사라지는 문제를 발견해 부모 상태로 이동했고, 프로필 저장 버튼과 채널 저장 동작도 화면에서 분리했다.
- 최종 `f59bac80` 로그인 화면에서 바로가기가 채널 탭으로 열리고, 프로필 저장 대신 채널별 저장 안내가 표시되는 것을 확인했다. 기본값 재저장 후 **“게시 설정을 저장했습니다.”**가 폼 갱신 뒤에도 실제 화면에 남는 것까지 확인했다.
- 실제 #3457의 전체 project/progress payload SHA-256과 `updated_at=2026-12-20T16:17:33.245+00:00` 불변을 확인했다. 사용자 프로젝트·기존 음성 쓰기/생성/검수·외부 게시 0건.
- 운영 HTTP: 로그인 없는 채널 state 401, 인증 없는 cron 401, 잘못된 미디어 capability 404. 프로젝트 파일 원본 읽기와 저장된 영상의 보호 범위를 확인했다.
- 로컬 운영 점검은 배포된 환경의 암호화 키를 임의로 복사하지 않았다. 운영에서 저장한 설정의 복호화·표시는 운영 웹 경로에서 확인하고, 로컬에서는 레코드 존재와 원본 프로젝트 불변을 확인했다.

### 유튜브 실제 계정·비공개 업로드 후속 검증

2026-12-21 운영 Google 앱 참조 연결과 새 사용자별 OAuth 승인을 적용했다. 새 토큰은 선택한 사용자/채널에만 저장하며 기존 관리자·Drive 계정 권한을 사용하지 않는다. #3457을 `歴史の裏帳簿` 채널에 실제 비공개 업로드하고 `processed`, `private`, channelId 일치를 조회했다. 결과: https://www.youtube.com/watch?v=BQY8X_sIOX4 . 같은 작업 1건으로 전송 오류를 복구했고 원본 프로젝트/음성을 보존했다.

최종 공통 업로드 코드 `e4fa47c9`는 HTTP 308, 갱신 세션 URL의 호스트/경로 검증, Range 오프셋, 제한된 수동 재조회와 실제 확인 결과 표시를 포함한다. 게시 검사 40개·기존 관리자 OAuth 회귀 1개·생산 빌드 통과. 자세한 연결 설정과 실제 증거는 [#3457 비공개 QA](YOUTUBE_SHORTS_3457_PRIVATE_QA_20261221.md).

## 공식 문서와 종료 공지

- [YouTube videos](https://developers.google.com/youtube/data/reference/rest/v3/videos), [재개 업로드](https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol)
- [Instagram Login](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login), [Content Publishing](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/content-publishing)
- [Meta Threads 공식 Postman](https://www.postman.com/meta/threads/documentation/dht3nzz/threads-api)
- [TikTok 공유 UI 기준](https://developers.tiktok.com/docs/en/content-sharing-guidelines), [Direct Post](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post)
- [네이버 공식 종료 공지](https://developers.naver.com/notice/article/10000000000030668634) (현재 공지 본문 조회 오류), [종료 보도](https://www.fnnews.com/news/202004211210190824)
- [티스토리 종료 공지](https://notice.tistory.com/2664) (브라우징 도구 robots 제한), [당시 공지 인용 논의](https://github.com/woowacourse-teams/2023-dong-gle/discussions/613)
