# MOTION-007R5 구현·검증 보고서

2026-12-05 / `ibnetsoft/mytube` / `C:/Projects/air-motion-phase1` / `codex/air-motion-phase1`

시작 HEAD: `05766a9aaa3045efa9edcbc95d81a5e144ba4f79`. 정식 출시 차단을 유지한다. 이번 범위는 출시 관련 안정화와 기존 실제 대사 검수이며 작품 품질·STD 실제 웹 UI·독립 결함의 출시 허용을 자동 승인하지 않았다. 격리 패키지 결과는 `AIR_MOTION_008A_IMPLEMENTATION_REPORT.md`와 함께 검토한다.

## 1. 실제 수정과 출시 관련 결함

| 결함 | 실제 증거·영향 | 최소 수정 |
|---|---|---|
| 기존 frozen 얼굴 준비 역할의 장르 JSON 누락 / P1 | 설치본 `--role ae_mouth_worker --crash-now`가 `japaneseHistoricalDocumentaryStyle.json` FileNotFoundError로 import 실패. 해당 준비 역할을 시작할 수 없음 | `packaging/windows/AIRWorker_onedir.spec`에 기존 `auth-web/lib/*.json`을 추가. 격리 조립기도 같은 파일을 `_internal/auth-web/lib`에 복사. 역할·정책·JSON 내용은 유지 |
| 설치 renderer가 개발 PC 도구에 의존 / P1 | 기존 Node·Chrome·FFmpeg·FFprobe 탐색은 호스트 설치에 의존 | `worker/motion_runtime.py`, `scripts/air_motion_runtime.cjs`의 상대 경로·버전·SHA 검증을 기존 실행 경로에 연결. 정상 source checkout의 기존 탐색은 보존 |
| 새 격리 가드가 Windows asyncio 내부 소켓 차단 / P1 | 첫 설치본 Local API와 dashboard의 ProactorEventLoop 기동 실패 | `worker/isolated_package.py`에서 해당 프로세스가 직접 만든 살아 있는 loopback listener만 추가 허용. 외부 주소·다른 로컬 서비스·다른 DB 차단 유지 |
| 새 설치 조립기의 공통 코드 데이터 누락 / P1 | Node 초기화 실패. 웹 public의 comic layout·font catalog를 찾지 못함 | 기존 데이터를 해당 상대 경로에 포함하고 실제 Core import 사전검사 추가 |
| 설치 runtime 목록이 사라지면 호스트 탐색 가능 / P1 | source용 legacy fallback이 marked 설치에도 적용될 수 있는 분기 확인 | Python·Node loader가 marked 설치의 목록 누락을 명시적으로 거부. SHA 불일치·경로 이탈 거부 유지 |

기존 얼굴 준비 결함은 기준 HEAD의 spec에도 JSON DATA가 없고 해당 Python 모듈은 동일하다는 정적 근거를 저장했다. 과거 frozen 바이너리를 실제 실행해 재현했다고 기록하지 않는다. `output/air-motion-008a-20261205/face-worker-baseline-evidence.json` 참조.

일반 Manager의 역할·mutex·설정 로드·원격 경로는 유지한다. 별도 표시된 시험 패키지만 전용 home/포트/mutex를 사용하며 중앙 등록·운영 인증 정보 로드·tray updater를 실행하지 않는다. 기존 `render_worker`와 로컬 큐·취소·receipt를 재사용한다. 새 Worker 프로그램이나 그래픽 엔진은 만들지 않았다.

## 2. 잔여 Python 164건과 유지보수 분리

기존 R3C 분류 및 오류를 재사용하고 최신 전체 검사 ID를 대조했다. **164개 ID가 모두 일치하며 추가 실패·미분류는 0개**다. 테스트 삭제·assertion 약화·새 skip/xfail은 없다.

| 분류 | 실패 수 | 처리 |
|---|---:|---|
| C 시험 환경·의존성 | 9 | retired SQLite fixture 7, 누락 sample fixture 1, GCS credential mock 1. 운영 DB/키를 연결해 통과시키지 않음 |
| D 오래된 테스트 계약 | 153 | 종료 endpoint·현재 storage/번역/설정 확인·화자 geometry/역할/문구 계약과 충돌. 과거 정책·모델·API를 재활성화하지 않음 |
| E 독립 기존 결함 | 2 | retired 음악 경로 임시파일 정리. 현재 웹/Worker 경로와 구분해 유지보수 후보로 기록 |
| A 신규 Motion 실패 / UNKNOWN | 0 / 0 | 최신 전체 검사에 추가된 실패 없음 |

전체 개별 오류·그룹·제품 경로: `docs/AIR_MOTION_007R5_FAILURE_MATRIX.json`. 기준 비교는 R3C의 기존 검증 자료를 인용하며 새 worktree 비교를 수행한 것처럼 기록하지 않는다. 새 설치 시험에서 발견한 위 P1 결함은 별도 추가 항목으로 기록했다.

153건을 모두 AIR Studio에서 무해하다고 승인한 것이 아니다. 특히 storage/ownership, submission lock, 얼굴 준비, 저장 음성 관련 구형 기대값은 현재 계약 검사·실행 증거와 함께 CTO 검토 대상으로 유지한다. **독립 결함의 출시 제외 결정은 CTO 권한**이다.

## 3. 실제 저장 대사·립싱크 검증

기존 영상과 원화·음성을 덮어쓰지 않았다.

`output/air-motion-007r4-20261205/dialogue-half-repair/scene8-saved-dialogue-native-24fps.mp4`

씬8의 서진·도겸 저장 대사 두 개와 동일 원화/patch를 사용한 기존 보완 후보를 다시 검사했다. 원화 SHA는 `3f2d8ac2d0799bf4428ec8945ce69139175b72919cc5837411099fa645057afb`다. 원본 영상 폴더에 결과를 다시 쓰지 않도록 기존 QA 도구에 별도 출력 인자를 추가했다.

- 1920×1080, 24fps CFR, 203프레임, 8.458333초 전체 디코딩 PASS.
- 음성 offset 0 samples. 원음 상관 0.9999800, 마지막 발화 꼬리 상관 0.9999431. 두 원본에서 유지한 PCM 구간은 bit-identical.
- 서진 closed/half/open: 126/60/17프레임. 도겸: 138/53/12프레임. 포즈 오류 0, 각 화자의 발화 구간 밖 nonclosed 0.
- 대사 간 추정 간격 8,000 samples = 0.166667초. 기존 외부 무음을 포함한 값이며 추가 0.17초를 덧붙이지 않았다. RMS 경계 추정 해상도는 10ms다.
- 여섯 patch의 지정 ROI 밖 alpha 0. 실제 디코딩 검토표와 확대 3포즈 이미지를 열어 확인했다.

반열림 보완 후보에서 과거 opacity 혼합과 같은 이중 윤곽을 새로 확정하지 못했으므로 불필요한 patch·원화 변경은 하지 않았다. closed patch 경계의 피부색 진단값은 MAE 약 3.0/3.9이며 변화하는 입술·수염 픽셀과 구분해 기록했다. 이는 자연스러움 승인이나 모든 seam 부재의 증명이 아니다. half와 open의 시각적 차이가 작고 3포즈 전환이 제한적이라는 품질 한계를 유지한다.

검수 자료: `output/air-motion-007r5-20261205/lipsync-review/dialogue-qa.json`, `decoded-dialogue-review.jpg`, `lipsync-pose-detail.png`, `lipsync-alpha-skin.json`, `lipsync-skin-diagnostic.json`. **음량 기반 HOLD 3포즈이며 음소 인식이 아니다. 사용자 최종 시각·청취 승인은 별도 대기 상태**다. 앞뒤 전체 작품 연출·실시간 전편 시청·운영 자산 승인을 주장하지 않는다.

## 4. 어린이 만화

기존 조사와 7개 로컬 제작 경로의 제한된 상위 폴더 재확인을 재사용했다. 승인 원화·같은 source의 face patch·확정 대사·화자 정보가 연결된 어린이 묶음을 확보하지 못해 실제 5~15초 작품 시험은 **미실행**이다. 기존 가족 comic3197이나 무협 시험을 어린이 성공으로 바꾸지 않았다.

필요 자료: 어린이 프로젝트/씬 ID 및 원화 승인·SHA, 실제 녹음/텍스트/화자/voice/시간표, 동일 source의 closed/half/open·양눈 PNG와 좌표 검수, 선택한 표정 및 mask/GIF 계약이다. `output/air-motion-007r5-20261205/children-readiness.json`에 기존 근거와 부족 항목을 저장했다. 새 유료 생성·TTS는 없다.

## 5. STD 실제 웹 UI

**미실행 유지. 기존 자동 승인 검토의 구체적인 거절 이유는 UNKNOWN**이다. 동일 서버 명령을 다시 요청하거나 다른 서버로 우회하지 않았다. 현재 Worker offline UI PASS는 STD 실제 UI를 대신하지 않는다.

사용자가 직접 실행할 수 있는 명령(운영 비밀값 입력 금지):

```powershell
Set-Location 'C:\Projects\air-motion-phase1\auth-web'
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:9'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='local-test-only'
$env:SUPABASE_SERVICE_ROLE_KEY='local-test-only'
$env:NEXT_TELEMETRY_DISABLED='1'
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3027
```

목적은 loopback production build의 화면 확인이다. 브라우저에서 `http://127.0.0.1:3027`을 열고 콘솔/네트워크 오류·공개 화면을 확인한 뒤 Ctrl+C로 종료한다. 위 값은 실제 인증을 제공하지 않으므로 이 명령만으로 보호된 STD 제작 흐름을 성공 처리할 수 없다. 로그인한 editor의 저장·제출·상태/재렌더/409 검증에는 별도로 승인된 **격리 인증 backend와 시험 계정/자산**이 필요하다. 운영 키·DB를 연결하거나 인증 gate를 제거하지 않는다.

## 6. 전체 회귀와 실제 실행 범위

| 항목 | 결과·범위 |
|---|---|
| 전체 Python | 2,375 수집, **2,204 PASS / 164 FAIL / 7 SKIP / collection 0** |
| 보고서 내부 실패 집계 | 고유 실패 테스트 164. subtest report까지 포함한 pytest 표시 165 failed, subtests 22. 실패를 숨기거나 하나를 누락하지 않음 |
| 필수 Python / 기존 수정 35 | **34/34 PASS, 35/35 PASS**, 전체 검사 ID로 재확인 |
| Node | 기존 관련 268 + 신규 runtime 5 = **273 PASS / 0 FAIL / 0 SKIP** |
| TypeScript / 웹 production build | PASS. 웹 제품 소스는 이번 단계에서 변경하지 않음 |
| Worker offline UI | 현재 HTML의 retry 표시·요청 흐름 PASS. 운영 queue 미연결 |
| STD·PRO·권한·자산·HTTP409 | 기존 제작/모델 설정/소유권/재렌더/저장 음성/동결·충돌 계약 회귀 PASS. 실제 인증된 STD 제작 UI는 미실행 |
| 기존 AE·얼굴 준비 | 기존 준비/재시도/소스 좌표 계약 PASS. frozen 역할 DATA 결함 수정 및 import 검사. AfterFX/aerender 실제 실행 0 |
| native/NVENC/CPU·취소/복구·receipt | 실제 격리 설치 실행 결과와 MP4는 008A 보고서 참조. 계획/manifest 생성만으로 성공 판정하지 않음 |

최종 Python JSON/로그: `output/air-motion-007r5-20261205/full-python-final-0085/pytest-results.json`, `full-python-final-0085.log`. Node: `node-final-0085.tap`. `regression-summary.json`과 FAILURE_MATRIX에 고유 실패/필수 검사 대조를 저장했다.

중간 검사에서 누락된 `.env.example`로 수집 오류가 발생했고 추적된 예제 파일만 시험 사본에 복원했다. 작업 폴더를 잘못 지정한 QA는 해당 프로세스를 중지하고 격리 사본에서 재실행했다. 초기 명령 오류·중지·수집 오류를 최종 성공 통계에 합치지 않았으며 로그를 보존했다. 운영 DB 대신 시험 전용 DB/금지 I/O 기록을 사용했다.

## 7. STD·PRO와 운영 영향

권한·토큰·PRO 모델·production policy·기존 AE 기능은 변경하지 않았다. 164건을 줄이려고 과거 저장소/번역 API·모델·설정 gate·정밀 얼굴 검증을 되돌리지 않았다. 이번 공통 spec DATA 수정은 기존 얼굴 준비 역할의 배포 파일 누락을 해결한다. 웹 새 기능·운영 renderer 활성화·새 queue 등록은 없다.

기존 15분 영상과 무협 5종·원본·이전 검토 자료를 보존했다. 원화/음성 시계·공통 Canvas 프레임 계산을 변경하지 않아 15분 영상은 재제작하지 않았다. 기존 장편의 4.59초 음성 이후 무음을 실제 장편 대사 성공으로 기록하지 않는다.

## 8. 설치·라이선스·보안과 남은 승인

runtime 구성, 설치 파일/SHA, 격리 신규 설치·업데이트/복귀, 실제 MP4/성능, 기존 Worker 역할 호환성 및 라이선스 검사는 **008A 보고서**에 기록한다. 시험용 패키지는 배포 불가 상태다. 운영 설치는 교체하지 않았다.

남은 출시 차단: CTO의 Python164건 제외/추가 수정 결정, STD 인증 UI 실제 검증, 실제 무협 및 대사의 사용자 시각·청취 승인, 어린이 실제 제작, 실제 장편 대사 검증, runtime/의존성 라이선스·보안/배포 검토다. MOTION-007 전체 완료와 정식 출시를 승인하지 않았으며 **MOTION-008B는 착수하지 않는다**.

## 9. 커밋·diff·롤백

관련 제품/패키징/검사 코드 27개를 로컬 커밋했다. 구현 SHA는 `d64f6fdda7198cf3ed9832727029825725f4cba9`다. 보고서 HEAD는 최종 검토 manifest에 기록한다. 전체 변경은 `docs/AIR_MOTION_007R5_008A.diff`에 기준 HEAD부터 추출한다.

롤백은 기존 미커밋 작업을 먼저 별도 보존한 후 관련 구현 커밋에 `git revert --no-commit <구현 SHA>`를 적용해 검토하는 방식이다. main/reset/clean/force push를 사용하지 않는다. 격리 설치 복구 절차는 008A에 별도로 기록한다. 원격 push/merge·운영 배포·DB/queue/policy 변경·운영 Worker 교체는 수행하지 않았다.
