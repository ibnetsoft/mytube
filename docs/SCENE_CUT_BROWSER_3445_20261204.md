# 씬 컷 탐색 연결 · 3445 · 2026-12-04

사용자 요청 범위: auth-web의 씬별 컷 펼치기, 기존 자료 연결, 썸네일·대사·시간·시점 이동. 매체 제작/대본 변경/음성 재생성은 수행하지 않음.

- 프로젝트: 775f0fb4-676b-494b-bf66-92bc8912ef33, 파천무혼3화 — 상자가 열린 밤.
- 35씬 / 현재 시각 컷49 / 이전 연출표176. 대사 행과 타이밍 편집 세그먼트를 컷으로 사용하지 않음.
- 현재 내부 경계(24fps): S04 20/103, S10 23/128/148, S11 20/44/55/104/177/259, S26 27/45, S32 192(원화복귀). 나머지는 지속 구도1컷. 현재 영상 썸네일48장과 승인 원화복귀 썸네일1장.
- 현재 소스35개 SHA 연결, 실제 경계 후보 전후 픽셀 및 최종 썸네일 전체 열람. 진행 중 새로 등록된 S28/S29 클립을 재조회/다운로드/열람해 반영.
- GCS 왕복SHA49개, std_project_assets other/scene_cut_thumbnail49개 및 project_payload.scene_cut_index 등록/재조회. CAS로 최신 프로젝트를 보존하고 index 이외 payload 필드가 동일함을 확인.
- UI: 기본 접힘, 펼친 씬만 이미지 요청, 썸네일SHA 확인, 현재/연출 계획 분리, 실제 컷 클릭시 해당 편집 시점으로 이동하고 기존 재생을 중지. 과거 계획은 이동 없이 대사 ID+텍스트가 일치하는 경우만 연결.
- 영상 ID/SHA·원화SHA·사용 구간·씬 길이 변경시 이전 현재 컷은 숨김. 새 에피소드에 없는 컷 메타데이터를 대사 개수로 임의 생성하지 않음.
- 검증: std-scene-cuts.cjs4개 통과; Next14 프로덕션 빌드/타입 통과. 로컬 정적 빌드의 public Supabase env 경고는 별도 기록하며 실제 인증 확인으로 해석하지 않음.
- 브라우저: Chrome의 다른 확장 UI가 자동화를 차단. 로그인 화면에서 펼치기·카드 클릭·썸네일 표시를 확인한 것으로 보고하지 않음.
- 배포 대상: Vercel mytube / team_0t8PZz0wazvv7ojLDxGHYKEw / production(main). 배포 ID/최종 상태는 로컬 delivery receipt에 별도 기록.
- 원본/세부 근거: D:/AIRStudio/LongformGenerator/output/3445-scene-cuts-ui-20261204/ 의 sources.json, candidate-cuts.json, evidence/, thumbnails.json, scene-cut-index.json, registration-receipt.json.

품질 제한: 연출표176항목이 현재 영상176컷으로 구현되었다는 의미가 아니다. 이번 작업은 씬 내부 구조를 정직하게 확인하는 기능이며 기존 영상의 연출 품질 개선을 대신하지 않는다.
