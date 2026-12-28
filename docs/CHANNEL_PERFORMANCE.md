# 공개 성과를 다음 자동 제작에 반영하기

2026-12-28 사용자 요청. 기존 7개 채널에 한정한다. 새 시리즈나 게시 권한을 만들지 않는다.

* Vercel의 /api/cron/channel-performance는 5분마다 실제 공개 시각 기준 24·72·168시간 측정을 확인한다. 2시간마다 채널별 최신 공개 목록 50건을 조회한다. 공개 ID와 채널, 공개 상태, 영상 길이를 다시 확인한다. 지연은 실제 측정 시각으로 기록하고 2시간 이상 지난 누락은 다른 시점의 수치로 대체하지 않는다. 실패 시 채널별로 다음 실행에서 재시도한다. 최근 45일의 공개 데이터는 global_settings의 air_public_metrics_v1:채널ID 행에 저장한다. 운영 개시 전 영상에는 도래하는 시점만 적용한다.
* 웹툰 채널은 현재 운영하는 3분 이내 일상 쇼츠와 3분 초과 장편을 분리한다. 편성이 바뀌면 classify를 재검토한다. 같은 채널·유형·시점과 30분 이내의 경과시간 차이로 이전 최대 10편을 비교한다. 비교 3편 미만, 중앙값 20회 미만, 1시간 초과 지연이면 기준안을 쓴다. 중앙값의 70% 미만은 하나만 바꾸고 140% 이상은 강한 요소를 재시험한다. 이 숫자는 내부 실험 기준이다. 조회수만으로 이탈 원인을 확정하지 않는다.
* 한국어·일본어 반전극, 한국사, JIN, 일상 웹툰은 기존 PC controller.py가 첫 claim에서 근거와 제작 지시를 함께 잠근다. 하루뉴스와 승인된 무협 장편은 channel_feedback.py brief defense 또는 brief wuxia를 사용한다. 웹 제작은 실제 연결 채널과 카테고리 일치 시에만 신규 기획에 넣는다. 운세는 기존 12띠와 설정을 유지하고 제목색을 구분하며 첫 줄 강조와 띠 강조를 비교한다. 원본 영상을 바꾸지 않는다.
* 배포본 scripts/air_daily_series.py, scripts/air_daily_series_runbook.md, scripts/channel_feedback.py, auth-web/lib/channelDirection.json을 G:/AIRStudio/WorkData/Codex/DailySeries에 controller.py, RUNBOOK.md, channel_feedback.py, channelDirection.json으로 유지한다. 실행 원장과 기존 guides를 덮어쓰지 않는다.
* PC의 별도 분석 예약은 channel_feedback.py pending으로 채널별 대상과 공백을 조회한다. 해당 YouTube Studio 영상의 게시 이후 누적 지표만 확인해 JSON 한 줄을 python -X utf8 channel_feedback.py record -- SERIES VIDEO HOURS 표준 입력에 준다. views, seconds, avg_pct, subscribers와 롱폼 impressions, ctr, first30 또는 쇼츠 stayed, engaged, shown을 숫자로 입력한다. 비율 단위는 퍼센트다. 모르는 필드는 생략한다. 실패 시 {}를 보내 6시간 간격으로 최대 하루 재시도한다. 개인 지표는 로컬 performance.sqlite3에 실제 조회 시각으로 분리하며 운세에는 레이아웃 선택과 공개 측정 식별자만 보낸다. 로그아웃, 지표 지연 시 공개 성과만으로 계속한다.
