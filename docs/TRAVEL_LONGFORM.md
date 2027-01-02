# 여행롱폼

새 영상 → 여행롱폼 또는 /std?tab=travel_longform 에서 여기어때·마이리얼트립의 공개 숙소 상세 URL을 넣고 자동 제작을 누른다. 숙소 사진 이용 권한 확인을 시작 버튼에 포함한다. 날짜와 추적 매개변수는 보존하지 않는다. 쇼츠의 추천 필터는 기존대로 유지한다. 사용자가 직접 지정한 숙소는 객실 소개에 한정하며 공개 후기의 반복된 불편을 안내한다. 이 PC에 연결된 소유자에게만 신규 제작의 결심트래블 전체 공개가 기본 선택된다. 체크를 끄면 해당 편은 파일만 저장한다.

## 실행 경로

- /api/std/travel-longform에서 본인 확인 후 사용자당 하나의 진행 작업을 암호화된 global_settings에 저장한다. 다른 사용자 대리 접근을 허용하지 않는다. 35초마다 상태를 갱신하고 150초 동안 갱신되지 않은 작업은 새 임대 토큰으로 재시도한다. 시도별 파일과 최종 다운로드 권한을 분리한다. 취소 시 기존 실행의 결과는 등록할 수 없다.
- scripts/travel_longform_worker.cjs가 숙소 좌표 또는 주소를 확보한다. Google 검색 근거를 포함한 Gemini 조사에서 명소와 설명을 추출한다. 직선거리 35km 이내 후보의 공공누리 제1유형 및 허용된 Wikimedia Commons 실사를 조회한다. 후보가 부족하면 인근으로 재조사한다. 실제 영상이 없거나 경유지 2곳을 확인하지 못하면 중지한다. 경로는 추천 동선 개략도이며 교통수단별 길찾기는 포함하지 않는다.
- 실사 접촉 시트와 별도 객실 사진 검사를 거쳐 2~3곳을 선택한다. 한 장을 고르는 참여형 구성, 짧은 질문, 여행지 중심 한국어 대본, 명소 탐방 후 객실, 처음 장면으로 돌아오는 결말을 적용한다. 상호, 미등록 파일 및 분량을 검사한다. Yooni 음성을 문단별로 합성한 뒤 실제 길이와 쉼을 이용해 자막과 컷을 배치한다. 음악과 해변용 파도 소리는 제주 테스트에서 Sound로 생성한 원본을 사용한다. 원본 여행지 클립의 음원은 제외한다.
- 출력은 1920×1080 24fps H.264/AAC MP4, 한글 SRT 및 출처 TXT다. 프레임 수·음성 길이와 저장 크기를 검증한 뒤 본인에게만 단기 서명 링크를 제공한다. 출처와 표본 후기는 공개 전 다시 확인한다.

## 운영

auth-web 의존성 설치와 FFmpeg, Python 3.13의 requests, beautifulsoup4, av, numpy, scipy, opencv-python, pillow가 필요하다. 기본 NVENC 사용, CPU 전용은 TRAVEL_CPU=1 설정. 기존 프로젝트와 같은 Supabase 서비스 및 채널 암호화 설정, GCS, 유료 Gemini 검색 설정, ElevenLabs 설정을 사용한다.

웹은 연결된 main 배포를 따른다. 별도 Windows 제작 워커는 scripts/start_travel_longform_worker.ps1 -ConfigPath <운영용 auth-web/.env.local 경로>로 시작한다. 실행 중인 워커가 있으면 중복 시작하지 않는다. 재부팅 후에는 이 워커도 다시 실행해야 한다. 영상은 API로 전송한다. 블로그에는 이 PC의 Codex 자동화와 로그인된 Chrome이 필요하다. 작업 경로 기본값은 G:/AIRStudio/WorkData/Productions/TravelLongform 이다. 작업 중인 원본이나 설정을 삭제하지 않는다.

## YouTube와 Blogger 연결

[채널 관리 → 여행롱폼 API](https://studio.airing.work/std?tab=settings&settings_tab=travel_google) 또는 [여행롱폼](https://studio.airing.work/std?tab=travel_longform)에서 결심트래블 소유자 계정으로 설정한다. 다른 계정이나 대리 로그인으로 게시 권한을 부여할 수 없다.

- YouTube API 연결에서 채널 UCbdwwit92CBfyTwR40Wv65A를 선택해 읽기와 업로드 권한을 승인한다. 공개 조회 키는 선택 사항이며 수동 키가 YOUTUBE_API_KEY에 우선한다. 키 검사는 공개 정보만 읽고 게시 권한 검사는 인증과 대상 채널을 확인한다.
- 기본 앱 또는 여행롱폼 전용 웹 클라이언트 ID와 보안 비밀번호를 사용한다. 앱 교체는 YouTube 연결 해제 후 가능하다. 기존 /api/admin/google-drive/oauth/callback 경로, PKCE와 10분짜리 일회성 요청을 사용한다. 갱신 토큰과 수동 설정은 암호화하고 브라우저로 반환하지 않는다.
- Chrome에서 [결심트래블 글 관리](https://www.blogger.com/blog/posts/8987526875352567547)에 작성 권한이 있는 계정으로 로그인해 둔다. 여행롱폼에서 블로그 자동 게시와 해당 제작 건의 블로그 체크가 모두 필요하다. 체크를 해제하면 동영상만 게시한다. 유튜브 공개를 끄면 파일만 저장한다. 블로그에는 API 키와 OAuth를 사용하지 않는다.

## 자동 공개

- 워커는 제작 완료 즉시 YouTube API 전송을 시작하고 20초 간격으로 중단된 작업을 확인한다. 영상은 한국어 여행, 전체 공개, 아동용 아님과 합성 콘텐츠를 지정하고 8MiB 단위로 이어서 보낸다. 확인한 영상의 채널과 처리 완료 및 실제 전체 공개가 일치해야 한다.
- scripts/travel_longform_article.cjs에서 여행 글과 영상 삽입 HTML을 만들면 Chrome 게시 대기로 바뀐다. 이 PC의 Codex 예약이 약 10분마다 scripts/travel_longform_browser.cjs next로 대기 중인 글 한 건을 확인한다. 대기 글이 없으면 브라우저를 열지 않는다. 로그인이나 권한 확인이 안 되면 새 글을 만들지 않는다.
- Chrome에서 블로그 번호, 공개 도메인, 제목과 동영상 중복 여부를 확인한다. begin에서 영상별로 한 번만 글 작성을 허용한다. record로 초안 ID를 기록하고 confirm에서 설정과 글 ID를 다시 검사한다. publish-once 결과에만 게시 버튼을 한 번 누른다. published는 공개 페이지에서 대상 블로그, 글 ID 및 YouTube 플레이어를 검증한다. 30분 이상 중단된 건은 기존 게시 결과만 확인한다. 불명확한 결과는 hold로 보류하고 다시 작성하지 않는다.
- 블로그 게시에는 PC와 Codex가 실행 중이어야 한다. 별도의 네이버 여행 예약과 작업을 공유하지 않는다. 기존 [제주 영상](https://youtu.be/rwbhOkGBMfk)과 [여행 글](https://gyulsimtravel.blogspot.com/2026/12/blog-post.html)은 다시 게시하지 않는다.
