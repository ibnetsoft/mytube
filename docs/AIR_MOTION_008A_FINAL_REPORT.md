# AIR MOTION-008A-FINAL 구현·출시 검토 보고서

2026-12-05 KST. 브랜치 `codex/air-motion-phase1`, 기준 `4278a05c0fd6f19b21325563a897a815a0ad653b`, 구현 커밋 `882fb9a032e20d51a3bc4e3da5e5a82dc03b5e5a`. **정식 출시 차단 유지, MOTION-008B 착수 불가.** 로컬 기술 안정화·시험 패키지 범위의 결과다.

## 1. 실제 수정

- `auth-web/lib/airMotionCanvas.ts`
- `auth-web/tests/air-motion-worker.cjs`
- `packaging/windows/AIRWorkerIsolated.iss`
- `scripts/air_motion_chromium.cjs`
- `scripts/air_motion_headless.cjs`
- `scripts/air_motion_worker.cjs`
- `scripts/air_worker_install_cycle_qa.ps1`
- `scripts/air_worker_isolated_qa.py`
- `scripts/build_air_worker_isolated.py`
- `tests/test_isolated_build_inputs.py`
- `tests/test_motion_output_validation.py`
- `tests/test_motion_runtime.py`
- `worker/air_motion_native.py`
- `worker/air_motion_output.py`
- `worker/motion_runtime.py`

기존 Motion Core/Canvas/Headless Chromium/FFmpeg와 기존 AIR Worker Manager·9역할을 재사용했다. 새로운 엔진/물리/AI/TTS/AE 기능을 만들거나 제거하지 않았다.

## 2. 병목과 최소 수정

- Windows에서 job 범위의 runtime 검증 context를 추가했다. 같은 검증 결과를 재사용하는 동안 manifest·4개 실행 파일의 쓰기/삭제와 상위 경로 교체를 열린 핸들로 막는다. 전역/stat-only 캐시가 아니며 scope 종료 후 다시 SHA 검증한다. 다른 플랫폼은 매 호출 검증한다. 모든 DLL/라이브러리를 잠근다는 뜻은 아니다.
- 신규 작업은 canonical 검증과 렌더를 한 Node 호출에서 실행한다. 원음/PCM identity를 인코더 시작 전에 검사한다. 기존 checkpoint 재사용은 별도 canonical 검증을 유지한다.
- 전체 비디오 decode와 AAC 원음/끝부분 검증을 유지한다. 이미 디코딩한 창에 마지막 발화가 있으면 그 동일 샘플로 끝부분을 검사해 중복 FFmpeg 실행을 없앴다. 창 밖의 끝부분은 기존 별도 decode를 유지한다. 음성 시계·대사 간격은 바꾸지 않았다.
- 자원 표본 수집이 최초 프레임을 기다리게 하지 않고, 소유 측정 프로세스와 CDP 질의에 제한 시간을 적용했다. Canvas decode/ROI·파일·검증 세부 시간을 남긴다.
- 읽기 전용 이전 빌드 입력의 동일 바이트만 hardlink로 재사용한다. 변경 입력은 별도 복사하고 mutable checkout에는 hardlink하지 않는다. 패키지 고지문 수집을 package-local/LICENCE/native component 경로까지 확장했다.

## 3. 동일 조건 설치본 비교

1920×1080, 24fps CFR, 같은 Plan·원화/patch/PSD/GIF·PCM, 같은 Node/Chromium/FFmpeg SHA, NVENC p4/8Mbps, overlap 최대 2다. ZIP comment만 독립 작업 식별을 위해 다르고 내부 자산은 같다. 비교 전후 다섯 작업의 3개 표본 RGBA 해시가 각각 일치했다. 모든 프레임 픽셀 동일성으로 과장하지 않는다.

| 작업 | 수정 전 제출→완료 / 전체 FPS | 수정 후 제출→완료 / 전체 FPS | 수정 후 Core / frame loop |
|---|---|---|---|
| cold-10s | 40.90s / 5.87fps | 29.87s / 8.04fps | 14.97 / 17.78fps |
| warm-10s | 33.12s / 7.25fps | 23.04s / 10.42fps | 16.02 / 18.69fps |
| warm-60s | 98.19s / 14.67fps | 85.94s / 16.76fps | 19.36 / 19.92fps |
| sequence-10s-1 | 34.33s / 6.99fps | 23.51s / 10.21fps | 15.83 / 18.36fps |
| sequence-10s-2 | 34.44s / 6.97fps | 22.50s / 10.67fps | 16.21 / 18.67fps |

상세: `output/air-motion-008a-final-20261205/benchmark-comparison.json`. 개발 source 실행도 같은 설치 runtime으로 별도 5개 작업을 전후 측정했다. 기존 5.7~5.8fps 기록에는 동시 패키징 등 다른 조건이 있어 새 통제 기준과 직접 개선율을 계산하지 않는다. 새 기준에서는 표의 전후 값을 사용한다.

**순수 24fps 및 전체 12fps 목표 달성 여부는 출시 matrix의 실측 FAIL/PASS를 따른다.** 목표 미달을 성공으로 바꾸지 않았다. 짧은 작업은 runtime 검증·Node/브라우저 초기화·전체 검증의 고정 비용이 크고, 긴 작업은 RGBA readback/binary bridge가 지배한다. encoder 시간은 프레임 공급과 겹치며 단순 합산하지 않는다. 해상도·효과·비트레이트를 낮추지 않았다.

추가 개선 후보는 기존 구조 안에서 Core/font SHA 기반 불변 bundle cache, 전체 ROI/작품 검증을 전제로 한 기존 GPU 옵션 qualification, RGBA 업로드 복사/대기 시간의 세부 profile, 역할을 유지한 Python/Node 초기화 지연 분석이다. 프로젝트 자산·인증 공유나 2프레임 상한 완화, 품질 저하를 전제로 하지 않는다. 이번에는 적용하지 않았으며 후속 범위는 CTO가 결정한다.

## 4. Cold/warm 및 계측 한계

Cold는 새 Manager/첫 작업이다. OS cache flush·재부팅 시험이 아니다. Warm은 같은 Manager의 다음 작업이며 Node/Chrome는 작업마다 새로 실행한다. 설치본 Manager 첫 역할 준비 시간 전후는 5.57s → 5.51s다. 표의 작업 대기 시간에 이 최초 시작 시간을 더한 값도 사용자 체감 cold 대기 시간으로 봐야 한다.

onedir이므로 매 시작 runtime 압축 해제는 없다. 설치 해제 시간은 `installed-validation-result.json`의 설치 단계에 별도 기록한다. Python interpreter/bootloader/import 내부 시간은 외부 관찰로 개별 분리하지 못했으며 역할 준비 시간에 포함된다. Node 전체 호출과 Core preflight/bundle/Chrome/자산 decode/Canvas/readback/bridge/encoder drain/전체 video decode/AAC 검증/receipt 전달을 구분해 남겼다. 짧은 receipt 생성·파일 bookkeeping은 Python 총 시간의 잔여값으로만 관찰되며 개별 계측값을 만들어내지 않았다.

NVENC 사용과 Canvas GPU 가속을 구분한다. CDP SystemInfo 실제 진단에서 개발용 일반 Chrome 158은 2d_canvas/gpu_compositing/rasterization enabled 및 RTX 5060 D3D11이었다. 설치용 headless shell 149 기본값은 2d_canvas unavailable_software, gpu_compositing/rasterization disabled_software 및 SwiftShader였다. 같은 149 runtime으로 맞춘 source/설치 비교는 모두 같은 software 기본값이므로 포장 자체의 차이와 버전/종류/설정 차이를 혼동하지 않는다. `gpu-backend-verification.json` 참조.

기존 controller에 제한된 hardware 시험 옵션만 추가해 --enable-gpu를 검증했다. 이 후보는 149에서도 해당 GPU 기능 enabled/RTX 5060 D3D11 및 readback 개선이 있었지만 표본 RGBA 해시가 달라 기본값으로 채택하지 않았다. export Canvas의 `willReadFrequently:true`는 그대로다. 브라우저 전체 GPU 기능 또는 별도 WebGL probe만으로 이 특정 export Canvas가 실제 GPU raster를 썼다고 주장하지 않는다.

## 5. Python 164건 최종 판정

FIXED 0 / RELEASE_BLOCKER 0 / BASELINE_INDEPENDENT 2 / TEST_ENVIRONMENT 9 / OBSOLETE_TEST_CONTRACT 153 / UNKNOWN 0. 여기의 0은 **기존 164개 집합** 기준이며 이번 성능·설치 수정 건수를 뜻하지 않는다. 개별 원문 오류·현재 결과·영향·우선순위·근본 원인·기준 재현을 matrix에 전부 포함했다. 26개 잔여 원인 그룹이다.

R3B의 동일 현재 184개 시험을 과거 제품 코드에 적용한 실행 자료를 재사용했다: MOTION 이전 `50d4716b`, MOTION-006 `f377acca`, R3 `b70bf70b`. 각 커밋 자체의 전체 시험이라고 표현하지 않으며 이번에 기준 재검사를 새로 실행한 것으로 기록하지 않는다. baseline 자료는 `output/air-motion-007r3b-20261205/baseline184-A/B/C/pytest-results.json`이다.

환경 9건은 retired SQLite fixture 7, 누락 sample fixture 1, credential AST mock 1이다. 독립 후보 2건은 retired 음악 endpoint의 임시 concat 정리 오류다. storage/소유권/저장 음성/화자 geometry/중앙 receipt/제출 원자성 등 민감한 구형 기대값은 현재 계약 회귀와 함께 검토해야 한다. 오래된 assertion 또는 기준 재현만으로 출시 제외를 승인하지 않았다. **모든 제외는 CTO REVIEW_REQUIRED**다.

## 6. 전체 회귀

| 검사 | 결과 |
|---|---|
| 전체 Python | 2,383 수집 / 2,212 PASS / 164 고유 FAIL / 7 SKIP / collection error 0 |
| 실패 report | subtest 포함 165; 고유 테스트 실패 164와 구분 |
| 필수 34 / 이전 수정 35 | 각각 전부 PASS |
| 관련 Node | 기존 273 + 새 원음 identity 부정 검사 1 = 274 PASS, 실패/skip 0 |
| TypeScript / production build | PASS / PASS |
| Worker offline UI | 실제 HTML/JS, 네트워크 mock, PASS; STD 인증 UI 대체 아님 |
| 신규 runtime·tail·packaging 부정 검사 | PASS; 파일 변조/잠금 해제/끝부분 손실/긴 음성 경로/출처 보존 포함 |

실패 ID는 이전 164개와 정확히 같고 새 실패/해소된 기존 실패는 각각 0이다. 테스트 삭제·assertion 약화·새 skip/xfail은 없다. 패키징 고지문 수집의 마지막 변경은 전체 검사 이후여서 별도 `packaging-target-final.log` 3개와 실제 최종 패키지 실행으로 확인했다. 설치 QA도 별도 PowerShell의 Get-FileHash 명령 탐색 오류가 발생해 같은 SHA256을 .NET으로 계산하도록 수정하고 실제 복귀 시험으로 확인했다. 설치 실행 전의 최초 실패는 `installed-validation-attempt1.json`과 로그에 보존했다. 추가 RAM 관측을 위해 QA controller에 한 작업 profile 모드만 추가하고 실제 10초 출력으로 검증했다. 기존 benchmark 5작업 및 모든 기존 검사는 유지했다. 이 보조 도구들은 frozen 제품/음성 시계의 변경이 아니다. 해당 파일 차이는 `tested-source-match.json`에 공개했다. 준비 중 중단한 초기 harness 실행은 최종 통계에 합치지 않았다.

## 7. 작품 품질 상태

기존 무협 5종과 서진·도겸 저장 대사 203프레임 영상을 보존하고 R5 검증을 재사용했다. 화자 밖 입 움직임 0, 음성 offset 0, 원본 PCM 보존, 대사 간 약 8,000samples/0.166667s 근거는 기존 `lipsync-review/dialogue-qa.json`에 있다. 음량 기반 closed/half/open이며 정밀 음소 립싱크가 아니다. 이번 수정으로 새 객관적 입술·눈·원화 결함을 확정하지 않아 원화/patch/mask를 덮어쓰지 않았다. 최종 시각·청취 승인은 REVIEW_REQUIRED다.

어린이 실제 작품은 NOT_RUN. 승인 프로젝트/씬 ID·원화 SHA, 같은 source의 closed/half/open 및 양눈·표정 PNG와 좌표, 기존 확정 음성·화자·대사 시간표, 필요한 mask/GIF 묶음이 부족하다. 가족 comic3197·무협·기술 fixture를 어린이 성공으로 바꾸지 않았다. 기존 15분 기술 영상은 보존하며 실제 장편 대사 성공으로 기록하지 않는다. 그 시험의 약 4.59초 이후는 무음이다.

## 8. STD 실제 UI

NOT_RUN. 이전 서버 실행 거절 사유 UNKNOWN을 유지했다. 이번에는 기존 명령을 포함한 수동 안내 문서 저장 요청도 자동 검토에서 `blocked by policy`로 거절됐다. 구체적 이유 UNKNOWN, 반복/우회 없음. **정확한 기존 명령은 기존 `docs/AIR_MOTION_007R5_IMPLEMENTATION_REPORT.md` 5절에 보존되어 있다.** 보고서에 명령을 재전송하지 않았다.

수동 검증 대상은 ①STD 로그인 ②소유 프로젝트 선택 ③씬 편집 ④저장 음성 ⑤움직임 설정 ⑥준비 자산 ⑦Motion Plan ⑧시험 Worker 등록 ⑨실제 제작 ⑩결과/receipt ⑪기존 제작 흐름의 결과 사용이다. 모든 단계가 NOT_RUN이다. 기존 dummy 인증값에는 인증 서버가 없어 로그인 자체를 완료할 수 없다. CTO가 지정한 비운영 인증/DB/스토리지/계정/소유 시험 프로젝트와 허용된 격리 Worker 연결이 필요하며 운영 값으로 바꾸거나 production policy를 활성화하는 절차가 아니다. `std-ui-approval-status.json` 참조.

## 9. 설치 구성·SHA

기존 private patch 버전 0.0.8.5 다음인 **0.0.8.6**이다. 기존 Worker 제품 버전/자동 업데이트 채널을 출시 버전으로 올리지 않았다. Installer AppName 및 marker에 TEST-ONLY / NOT-FOR-PRODUCTION, distribution_allowed:false, auto_update:false를 유지한다.

`C:\Projects\air-motion-phase1\output\air-motion-008a-final-20261205\build\installer\AIRWorker-Isolated-008A-TEST-ONLY-0.0.8.6.exe`

SHA256: `cf544b548647520e28b7bceb6e56e958c00ce8fb273ea162ba15549991ed4269`. 891,676,202bytes. Inventory 9,055files / 2,285,820,199bytes, 해시 목록 파일 자체는 제외다. 기존 0.0.8.5 SHA `c07b9981d2e8f9619c6b413528b06d974c8ef4c061ac269aa854c75c815a4cdd`를 보존했다.

| runtime | 실제 버전 | 실행 파일 SHA256 |
|---|---|---|
| node | v24.5.0 | `56dbd529d1eaa0f59c8f015ea604fe3d505a77ef9592fc4aed8030dc79f1bc14` |
| chromium | Chromium headless 149.0.7827.55 | `28016df6864d302434c9231e1f9f1a8a7ecc512cb2fe3faabb2a36130b96bcf1` |
| ffmpeg | ffmpeg version 7.1-essentials_build-www.gyan.dev Copyright (c) 2000-2024 the FFmpeg developers | `2ce797a0f88d7f067180338fb227f7b1928ea727bd9a4d7a1d022f7c52af71a3` |
| ffprobe | ffprobe version 7.1-essentials_build-www.gyan.dev Copyright (c) 2007-2024 the FFmpeg developers | `436bf02524d50135ed9965b90d1e0ad7f26c5c236132613a2edb87ef8b6873d0` |

Node는 공식 v24.5.0 SHASUMS의 win-x64/node.exe와 일치했다. detached signature까지 검증했다는 뜻은 아니다. 개발 PC의 Python/Node/Chrome 경로 대신 설치 manifest 상대 경로를 쓴다. 설치 시험은 PATH를 System32만 남기고 실제 렌더를 수행했다. 실행 파일 내부 진단 경로 문자열의 완전 부재와 런타임 경로 의존성 부재는 구분한다.

## 10. 격리 설치·업데이트·복귀

`isolated-install-0086`만 대상으로 새 설치, 같은 시험 채널 업데이트, 0.0.8.5 복귀, 0.0.8.6 복원을 확인했다. 운영 설치/AppId/DB/queue와 연결하지 않았다. Manager·9역할/Node/Chrome/FFmpeg capability·10/60초 NVENC·CPU fallback·연속 5작업·실제 frame 취소·소유 render 역할 crash 후 복구·완료 1회·부분 출력 정리·재시작·설정 SHA 보존을 확인했다. 기존 역할 검사는 import/dispatch이며 AE/유료 생성의 실제 실행 성공을 의미하지 않는다.

실제 출력: `improved-installed/cold-10s.mp4`, `warm-10s.mp4`, `warm-60s.mp4`, `sequence-10s-1.mp4`, `sequence-10s-2.mp4`; `installed-cpu/native-10s.mp4`; `installed-lifecycle/recovered-10s.mp4`. 모든 경로의 공통 부모는 `C:/Projects/air-motion-phase1/output/air-motion-008a-final-20261205`다. 각 Worker receipt에 전체 decode/CFR/box duration/원음 및 끝부분 상관/offset 0을 기록했다. 10/60초 기술 fixture 1,680프레임의 얼굴/GIF/anchor/PSD 가려짐 ROI는 `decoded-effects`에서 별도 확인했다.

## 11. 자원·디스크

설치본 Node RSS 최대는 cold 10초 319.4MiB, warm 10초 240.6MiB, 60초 242.5MiB였다. Node CPU 누적 user+system은 각각 13.625s / 12.953s / 65.328s다. 장치 전체 VRAM 표본 최대는 각각 2,344 / 2,339 / 2,425MiB, GPU utilization 표본 최대 15 / 15 / 17%, encoder utilization 표본 최대 0 / 6 / 12%였다. cold의 표본 0%는 실제 NVENC가 없었다는 뜻이 아니며 실제 encoder 실행/성공을 별도로 확인했다. GPU/VRAM 값은 다른 앱도 포함하므로 Worker 전용으로 단정하지 않는다.

설치본의 embedded 합산 working-set 표본은 기준/후보 모두 비어 있었다. 0을 0MiB로 보고하지 않고 정리 JSON에는 unavailable로 표시했으며 raw 결과는 보존했다. 원인은 아직 확정하지 않았다. 별도 profile-10s의 외부 50개 표본에서 소유 Python Manager/render/API·Node·Chromium·FFmpeg 최대 11프로세스의 working-set 합계 최대 1,363.58MiB, private commit 합계 최대 1,533.63MiB를 관측했다. 공유 페이지 중복 가능성과 private commit이 실제 상주 메모리가 아니라는 점을 구분했다. 이 관측의 추가 부하는 전후 matched 성능 비교에 포함하지 않았다. `resource-summary.json` 및 외부 JSONL 참조. 장기 누수의 새 15분 실측 결과로 표현하지 않는다.

최대 대기 frame 1/producer 2, 실제 encoder 및 MP4 크기는 각 JSON에 있다. 기존 15분 영상은 프레임/음성 시계를 바꾸지 않았으므로 재제작하지 않았고, 변경한 startup/검증/취소·복구 경로에는 실제 10/60초·연속 작업 회귀를 적용했다.

공간 확보는 소유 이전 시험 출력과 새 staged payload에만 NTFS 무손실 압축을 적용했다. 파일을 삭제하거나 원본 바이트를 바꾸지 않았다. 기준 설치본 0.0.8.5와 matched runtime은 압축하지 않았고 모든 timed benchmark는 압축 작업 종료 뒤 실행했다. 최종 복귀 시험 전 시험 설치의 무손실 압축도 별도 로그로 남겼다.

## 12. 라이선스·보안

Node MIT 및 포함된 component notice, 실제 Google headless shell 149의 ABOUT/집계 LICENSE, FFmpeg 실제 `-L/-buildconf`, Python 182/npm 10의 실제 inventory를 기준으로 조사했다. npm notice gap 0, Python gap 4(Cython/ctranslate2/tokenizers/win10toast)다. 추가 확보한 source-license 자료는 `license-source-evidence`의 별도 검토 자료이며 설치에 포함했다고 기록하지 않는다.

FFmpeg는 --enable-gpl/--enable-version3/--enable-libx264 실제 build로 GPLv3다. LGPL 전용이라고 기록하지 않는다. 정확히 일치하는 complete corresponding source 및 제공 방식/libx264·기타 native closure/특허 조건 검토가 필요하다. 실제 headless ABOUT는 Google Chrome을 명시하므로 upstream Chromium BSD 텍스트만으로 재배포를 승인하지 않는다. 이 항목들과 누락 notice는 **배포 BLOCKED**다. 설치 compiler 6.7.1의 실제 license는 commercial use를 포함한 허용 및 notice 보존 조건을 명시하지만 NC banner/현재 purchase 안내도 별도 법무 검토 자료로 보존했다.

기존 frozen Python에도 dtw-python 1.7.5 / pykakasi 2.3.0 / whisper-timestamped 1.15.9의 GPLv3, mutagen 1.48.1의 GPL-2.0-or-later, pystray 0.19.5의 LGPLv3가 포함된다. in-process 결합·해당 source 제공·LGPL 교체/재링크 의무 범위는 별도 법률 검토 및 배포 차단 항목이다. 이 사실만으로 AIR Worker 전체의 법적 라이선스를 단정하지 않는다. 기존 역할을 제거하여 통과시키지도 않았다.

mediabunny 1.61.6(MPL-2.0), certifi 2025.11.12(MPL-2.0), tqdm 4.67.1(MPL-2.0 AND MIT)의 covered source/고지 제공도 확인해야 한다. mediabunny에는 src/ 및 선언 포함 TS 138개가 실제 포함되어 있으므로 source가 전부 없다고 주장하지 않는다. 파일 단위 고지와 preferred-source 완전성을 확인해야 하며 MPL을 전체 제품 소스 공개 의무로 과장하지 않는다. 패키지 font 54개 파일/27개 고유 SHA 중 Noto 원문은 포함되어 있으나 다른 family의 정확한 배포·임베딩 고지 충족을 확인하지 못해 BLOCKED다. 저장소에 있다는 이유로 폰트 재배포를 승인하지 않는다. 상세 항목은 `license-review.json`에 보존했다.

공식 근거: [Node v24.5.0 LICENSE](https://raw.githubusercontent.com/nodejs/node/v24.5.0/LICENSE), [FFmpeg legal](https://ffmpeg.org/legal.html), [MPL 공식 FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/), [Inno license](https://jrsoftware.org/files/is/license.txt). 고지문 존재만으로 의무 이행을 승인하지 않았다.

전체 inventory SHA 및 상속된 운영 키 값 검사는 통과했다. 실제 PyInstaller Analysis가 포함한 first-party Python 원본 364개도 별도 signature 검사에서 후보 0이었다(`analyzed-product-source-signatures.json`). raw vendor signature 후보는 `signature-review-final.json`과 원본 audit에 유지하며 자동 PASS로 바꾸지 않았다. `.env`/사용자 DB/DPAPI/키 파일은 pristine payload에서 제외했고 pykakasi .db 사전은 dependency와 byte provenance가 일치할 때만 허용했다. 모든 형태의 비밀키 부재나 코드 서명 완료를 주장하지 않는다.

## 13. 남은 출시 조건·승인

성능 목표 미달, Python164건 제외 판단, STD 실제 인증 제작 UI, 실제 무협/대사 시각·청취 승인, 어린이 작품, 실제 장편 대사, GPL source/Google runtime/native notice/보안·서명·운영 rollout 검토를 남긴다. Codex가 출시 차단을 해제하지 않았다. 상태별 원문 근거는 `docs/AIR_MOTION_RELEASE_GATE_MATRIX.json`이다.

## 14. 보존·산출물·롤백

기존 main HEAD 및 초기 미커밋 문서 17개, 이전 검토·주요 원본/영상·0.0.8.5 설치 파일 해시를 보존했다. `preservation.json` 참조. 원격 push/merge·운영 DB/queue/policy/deploy·운영 Worker 교체·AE·유료 생성·신규 TTS는 수행하지 않았다. 신규 소리·원화·작품 자산 생성도 없다.

관련 수정만 로컬 커밋했다. 소스 복귀 전 기존 미커밋 자료와 보고서를 별도로 보존한다. `final-commits.json`에 기록한 검토/QA commit을 먼저 `git revert --no-commit`으로 검토하고, 이어 제품 commit `882fb9a032e20d51a3bc4e3da5e5a82dc03b5e5a`을 같은 방식으로 검토한다. QA profile 분기와 겹치는 문맥 충돌 가능성을 숨기지 않으며 두 commit을 시간 역순으로 처리한다. reset/clean/강제 push를 사용하지 않는다. 격리 설치 복귀는 소유 Manager 정상 종료 후 이 시험 디렉터리에만 보존된 0.0.8.5 installer를 적용하고 설정·runtime SHA를 재검사한다. 실제 검증한 절차는 `scripts/air_worker_install_cycle_qa.ps1`이다. 운영 복구 안전성까지 증명한 것이 아니다.

전체 diff `docs/AIR_MOTION_008A_FINAL.diff`, 최종 report/matrix, benchmark JSON·실제 MP4·설치/복귀·보안/라이선스 증거를 보존한다. 보고서 commit HEAD와 검토 ZIP SHA는 완료 답변 및 `final-commits.json`에 별도 기록한다. 문서 자체의 자기참조 SHA를 만들어내지 않는다.

## 15. MOTION-008B

**착수하지 않았으며 승인 불가 상태다.** 로컬 기술 검증 범위 종료 후 CTO 최종 검토를 기다린다.
