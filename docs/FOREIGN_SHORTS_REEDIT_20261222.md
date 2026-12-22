# 해외 영상 쇼츠 재편집

사용자 요청: 해외 채널 또는 영상 URL을 입력하고 한국어·일본어를 선택하면 세로 쇼츠로 자동 재편집하며, 쇼핑쇼츠와 구분한다.

## 사용자 흐름과 지원 범위

- 웹 `토픽 등록 → 제작 유형 → 해외 영상 쇼츠 재편집 · 한국어/일본어`에서 URL, 언어, 목표 길이, 채널 처리 개수와 화면 배치를 확인한 뒤 명시적으로 시작한다.
- 공개 YouTube 영상 한 편 또는 `@handle`/`channel/UC…` 채널 최신 영상 최대 5개. 원본 한 개당 쇼츠 한 편이며 원본 최대 30분·500MB, 목표 15–180초다.
- 실제 원본을 내려받고 자막 또는 로컬 Whisper 전사로 내용을 확인한다. 기존 로컬 Codex CLI가 원문과 실제 샘플 프레임을 받아 번역 내레이션과 시간 구간을 구성하고 독립적인 원문 대조를 수행한다. 샘플 6장은 전체 프레임 검토가 아니다.
- 기존 ElevenLabs 기본 설명 성우로 새 한국어·일본어 내레이션을 생성하고, 실제 선택 녹음과 발화 시간축에 자막·원본 구간을 연결한다. 녹음 속도를 보존하며 발화 간 약 0.17초를 적용한다.
- 원본 전체를 여백과 함께 보존하거나 사용자가 선택한 중앙 크롭을 적용한다. 1080×1920, 24fps, H.264/AAC MP4를 저장한다. 실제 길이는 내레이션 분량에 따른다.
- 원본 음성은 제외하며 원본 안의 외국어 글자는 보존한다. 새 이미지·움직임·패럴랙스·음악·효과음을 생성하지 않는다. 로그인/제한 영상 우회, 음성 복제와 YouTube 게시·업로드는 포함하지 않는다.
- 내 작업 목록에서 진행 단계, 취소·재시도, 완성 영상 재생·다운로드와 검토 메모를 제공한다. 완료 결과와 중간 파일은 재시도 시 보존한다.

## 실행 경로

`ForeignShortsStudio → /api/std/foreign-shorts → std_foreign_shorts_jobs → worker.foreign_shorts_worker → foreign_shorts_media.cjs → 새 소유 프로젝트/음원/최종 영상 등록`

쇼핑쇼츠의 폼·입력 계약·대기열을 사용하지 않는다. MP4 컨테이너의 순수 검사 함수만 기존 코드에서 재사용한다. 기존 쇼핑/일반 쇼츠·롱폼 경로의 회귀 검사를 수행했다.

새 테이블 두 개는 RLS를 활성화하고 직접 브라우저 접근을 차단한다. 서버는 로그인한 사용자만 조회·등록하며, worker RPC 여섯 개는 service_role만 실행한다. 원본 목록·파일/대본 해시, 실행 임대, 취소, 프로젝트 버전과 선택 음원을 확인한다. 웹의 대본·배치·씬 수정이 생기면 자동 덮어쓰지 않는다. 원본·출력 없는 성공 처리를 거부한다.

운영 Seoul DB에 추가 migration을 적용하고 실제 ACL/RLS를 읽어 확인했다. 관련 없는 프로젝트나 기존 작업을 변경하지 않았다.

## 검증 증거

- Python 21개: URL/채널 조회 경계, 파일/대본 연결, 실제 녹음 시계, 취소, CLI 첨부 경로와 구두점 표시를 확인했다. 실제 FFmpeg로 한국어·일본어 각각 동적인 가로 원본에서 3구간의 6초 세로 MP4를 만들고 전체 디코드와 선택 음원의 PCM 상관관계 >0.97을 확인했다. 이 음원은 기술용 합성 파형으로, 성우 청취 검수가 아니다.
- Node 15개: 기존 쇼핑/일반/리소스 경로, 실제 로컬 PostgreSQL의 owner/lease/CAS/ACL, HTTP 인증/입력 크기, TTS 가드와 등록→선택 녹음 재사용→최종 보관 bridge를 검사했다. DB/provider bridge fixture는 운영 제작이나 유료 음성 생성이 아니다.
- 실제 Edge 격리 브라우저에서 영상·채널, 한국어·일본어 요청이 전용 endpoint로 전달되는 것을 확인했다. 운영 DB 시험 등록 0회.
- `npm run build --prefix auth-web` 통과: Next.js 14.2.35, 타입과 정적 페이지 생성 포함.
- 실제 공개 영상 다운로드: Blender의 [Big Buck Bunny](https://www.youtube.com/watch?v=aqz-KE-bpKQ). [Blender Foundation/Big Buck Bunny 저작자 표시 CC BY 3.0](https://peach.blender.org/about/) 원본으로 다운로드 경로만 검사했으며 배포 파일에 포함하지 않았다. 실제 원본 SHA256: `5b18ffc814c3bf1865af11a75de3d3c840486ccf5b60535b5e8a712c341f8537`.
- 실제 채널 메타데이터 조회: `@BlenderOfficial` 최신 대상 `pvUy69I_Xuk` 확인. 임의 채널 이름으로 성공을 주장하지 않는다.
- 기존 저장소·내레이션 공급자 설정이 연결되어 있음을 확인했다. 실제 유료 성우 발음·연기, 완성된 사용자 콘텐츠와 인증된 운영 프로젝트 재생은 이 기술 검사의 증거에 포함하지 않는다.

## 로컬 운영

C 드라이브 격리 checkout에서 `scripts/start_foreign_shorts_worker.ps1`로 전용 hidden worker를 시작했다. `output/foreign-shorts/worker-health.json`의 `queue_connected:true`와 PID 40212를 확인했다. 시작 당시 대기열은 비어 있었다. 다른 제작 워커·Adobe 앱은 재시작하지 않았다.

이 worker는 해당 PC와 프로세스가 켜져 있을 때 실행한다. 재부팅 후 같은 시작 스크립트로 실행한다. 새 설치 시 `requirements-foreign-shorts.txt`와 기존 worker 의존성, `npm ci --prefix auth-web`, 기존 서버/저장소/음성 설정 및 Codex CLI 로그인이 필요하다. 원본·중간·최종 파일은 `output/foreign-shorts`에, CLI의 허용된 프레임 첨부는 `output/codex-local-console/foreign-shorts`에 보존한다. 디스크 1GB 미만에서는 새 다운로드를 중단한다.

개인 환경 파일, 자격 증명, 관리 연결 helper, 원본·시험 미디어와 런타임 기록은 Git에 포함하지 않는다. 운영 웹 배포 완료와 사용자 영상 제작 완료는 별도 증거다.
