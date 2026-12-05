# MOTION-008A 격리 설치 패키지 구현·검증 보고서

2026-12-05 / `ibnetsoft/mytube` / `codex/air-motion-phase1`

**운영 배포 불가 시험 패키지**다. 기존 AIR Worker의 통합 entrypoint·Manager·역할·로컬 큐를 재사용한다. 별도의 Motion Worker 프로그램은 만들지 않았다. 정식 출시·운영 Worker 교체·MOTION-008B는 보류한다. R5 결함·작품·전체 회귀는 `AIR_MOTION_007R5_IMPLEMENTATION_REPORT.md`와 함께 검토한다.

## 1. 실제 코드와 커밋

구현 커밋: **`d64f6fdda7198cf3ed9832727029825725f4cba9`**, 27개 코드/검사 파일. 시작 HEAD는 `05766a9aaa3045efa9edcbc95d81a5e144ba4f79`다.

| 파일 | 역할 |
|---|---|
| `_dev/build_worker.py`, `scripts/build_air_worker_isolated.py` | 기존 build 진입점의 `--isolated-motion` 연결, 기존 onedir spec 재사용, 소스/환경 격리, runtime·npm·고지문·SHA·Inno 조립 |
| `packaging/windows/AIRWorker_onedir.spec` | 기존 얼굴 준비 역할의 `auth-web/lib/*.json` DATA 누락 수정. 시험 빌드에만 전용 runtime hook 추가 |
| `packaging/windows/AIRWorkerIsolated.iss`, `isolated_runtime_hook.py` | 별도 시험 AppId/설치 경로·운영 설치 보호, 시험 표시 삭제 시 실행 거부 |
| `worker/motion_runtime.py`, `scripts/air_motion_runtime.cjs` | 설치 루트 기준 상대 경로·버전·SHA·실제 경로 검증, 목록 누락/변조 시 host fallback 거부 |
| `worker/ae_media_utils.py`, `air_motion_native.py`, `air_motion_output.py` | 기존 FFmpeg/Node/FFprobe 호출 및 capability 검사를 검증된 runtime으로 연결 |
| `scripts/air_motion_chromium.cjs`, `air_motion_headless.cjs` | 기존 소유 Chromium controller와 인코더 경로에 bundled runtime 연결 |
| `worker/air_worker_entry.py` | 설정 import 전 시험 격리 활성화, `--motion-runtime-check` 추가, 기존 9개 역할 유지 |
| `worker/isolated_package.py`, `manager.py`, `render_worker.py`, `single_instance.py`, `worker_config.py` | 표시된 시험 패키지만 전용 home·포트·mutex·환경 적용. 원격 접속/다른 DB/AE 실행 차단, 시험 중앙 polling 생략. 일반 설치 동작 유지 |
| `scripts/air_worker_isolated_qa.py`, `air_worker_runtime_negative_qa.py`, `air_worker_package_audit.py`, `air_worker_install_cycle_qa.ps1` | 실제 설치 Manager/큐·영상·복구·runtime 손상·무결성/키 서명·설치 복귀 검사 |
| `scripts/air_motion_007r4_dialogue_qa.py` | 이전 실제 대사 자료를 덮어쓰지 않는 별도 검수 출력 |
| `tests/test_motion_runtime.py`, `test_isolated_package.py`, `test_isolated_package_build.py`, `auth-web/tests/air-motion-runtime.cjs` | 경로/해시/누락·격리·내부 소켓·프로필·실제 runtime 준비 파일 복사와 재개 회귀 |

공통 Motion Plan·Canvas 합성·Frame Ledger·음성 시계·AE 효과 계산은 교체하지 않았다. Node/Chromium/FFmpeg를 이미 있는 실행 경로에 연결했다. 새로운 npm/Python 라이브러리 설치나 그래픽 엔진은 없다.

## 2. R5 잔여 실패·출시 필수 결함

전체 Python은 **2,375 수집 / 2,204 PASS / 164 FAIL / 7 SKIP / collection 0**, Node는 **273 PASS**다. 필수 Python34·기존 수정35는 모두 PASS. 164개 실패 ID는 이전 분류와 동일하다. C9·D153·E2의 개별 근거와 운영 영향은 `AIR_MOTION_007R5_FAILURE_MATRIX.json`에 유지하며 CTO가 제외 여부를 결정한다.

실제 frozen 실행에서 발견한 얼굴 준비 Worker JSON 누락은 P1으로 수정했다. 새 시험 패키지의 Windows 내부 소켓 차단·Node public 데이터 누락·runtime 누락 시 host 탐색 분기도 수정했다. 초기 실패 후보를 승인된 설치본으로 취급하지 않는다.

## 3. 패키징 방식

`_dev/build_worker.py --isolated-motion` → 기존 `AIRWorker_onedir.spec` → 기존 통합 `AIRWorker.exe` 및 `_internal` → 검증된 runtime/공통 코드/데이터/고지문 → 전용 Inno Setup 순서다.

Git archive와 관련 로컬 변경을 새 build 경로로 복사하며 `.env`·사용자 DB/키 파일을 제외한다. 빌드 자식은 운영 키를 상속하지 않고 외부 연결을 거부한다. 실패한 frozen 결과를 버리고 처음부터 반복하지 않도록 검증된 자체 출력에 한해 재개 기능을 제공한다. 임의 main reset/clean을 사용하지 않는다.

Node의 `auth-web/public`과 Python 모듈의 `_internal/auth-web/lib`는 서로 다른 좌표계다. 기존 font catalog·font 파일·comic layout과 기존 장르 JSON을 각각 맞는 경로에 배치했다. 설치 파일 생성 전에 실제 Core import와 9개 기존 역할 import/dispatch를 검사한다. 역할 검사는 새 임시 복제에서 수행하고 로그를 보존한 후 복제를 정리한다.

## 4. 실제 runtime 구성

| 구성 | 실제 버전·설치 경로 |
|---|---|
| Python | frozen **3.13.5**, `_internal/python313.dll` 및 기존 Worker 모듈/의존성 |
| Node | **v24.5.0**, `runtime/node/node.exe` |
| Chromium | **149.0.7827.55**, `runtime/chromium/chrome-headless-shell.exe`와 동봉 파일. 실제 소유 CDP의 user agent로 버전 확인 |
| FFmpeg | **7.1 essentials / gyan.dev**, `runtime/ffmpeg/ffmpeg.exe` |
| FFprobe | 같은 **7.1 essentials**, `runtime/ffmpeg/ffprobe.exe` |
| 공통 코드 | 기존 `scripts/air_motion_worker.cjs`·headless/controller·Motion TS lib·기존 TS loader |
| npm closure | 기존 설치의 TypeScript/esbuild/ag-psd/mediabunny/opentype.js 등 **10개 패키지**. 테스트 및 `.v8-cache` 제외 |

개발 PC 경로는 빌드 입력 인자로만 사용했다. 실행 시에는 설치 루트 기준 경로를 사용한다. 실제 Manager/renderer 자식의 PATH에서 개발 Node/Python/Chrome 경로를 제거하고 영상을 제작했다. 검수용 호스트 Python은 설치 renderer 실행 환경과 구분한다.

NVENC를 먼저 시도하고 기존 recoverable encoder 오류 분류에 해당하는 경우 기존 libx264 CPU 경로로 재시도한다. 실제 `h264_nvenc` 성공 및 잘못된 시험 장치 번호에 의한 NVENC 실패→`libx264` 성공을 확인했다. GPU 드라이버를 설치/교체하지 않았다.

## 5. 설치 파일·SHA·보안 경계

- 시험 버전: **0.0.8.5**. 일반 Worker 버전/업데이트 채널은 변경하지 않음.
- 설치 파일: `output/air-motion-008a-20261205/build/installer-0085/AIRWorker-Isolated-008A-TEST-ONLY-0.0.8.5.exe`
- 크기: **891,448,947 bytes**.
- SHA256: **`c07b9981d2e8f9619c6b413528b06d974c8ef4c061ac269aa854c75c815a4cdd`**.
- 선언된 payload: **8,987파일 / 2,284,736,124 bytes**. 각 파일 SHA는 `PACKAGE-SHA256.json`, 도구 버전/해시는 `runtime/motion-runtime.json`에 기록.
- 설치 후 8,987개 선언 파일의 해시 대조 **불일치 0**. 시험 중 생성된 DB/토큰/출력은 별도 `isolated-data`이며 설치 파일에 포함되지 않음.

전용 AppId, lowest privilege, 별도 기본 폴더를 사용하고 startup/운영 업데이트 등록·앱 강제 종료·설치 후 자동 실행을 추가하지 않았다. 표시 없는 기존 폴더는 설치 대상으로 거부한다. frozen 시험 실행기는 격리 표시가 사라져도 일반 운영 모드로 전환하지 않는다.

시험 home/입력/출력/SQLite/토큰·포트43027/43028·mutex를 분리한다. 외부 주소·다른 로컬 서비스·외부 DB를 거부하고 Windows asyncio가 직접 만든 내부 소켓만 허용한다. 운영 인증 환경을 제거하며 기존 설정 파일을 보존하되 시험에서 운영 endpoint/키를 채택하지 않는다.

## 6. 신규 설치와 runtime negative 검사

실제 새 설치: `output/air-motion-008a-20261205/isolated-install-0085`, 설치 exit **0**.

개발 도구가 있는 호스트 환경에서도 다음을 실제 frozen 실행기로 검사했다.

| 시험 | 결과 |
|---|---|
| runtime 목록 누락 | exit1, host fallback 명시적 거부 |
| Node SHA 기대값 변조 | exit1, SHA mismatch |
| 격리 표시 누락 | exit1, 실행 거부 |
| runtime 목록·격리 표시 모두 누락 | exit1, frozen 표시로 실행 거부 |
| 원래 바이트 복원 | exit0, capability·버전 정상, 두 파일 byte-identical 복원 |

`qa-runtime-negative-0085/qa-result.json`, `install-integrity-0085.json`이 증거다. 실제 자산이나 운영 설치를 변조하지 않았다.

## 7. Manager·작업 큐·취소·복구·호환성

실제 기존 Manager → 인증 Local API → 기존 `job_store` → 기존 `render_worker` → 기존 native adapter → 로컬 결과 receipt 경로로 실행했다. 중앙 서버/운영 큐에는 등록하지 않았다.

- 누락/잘못된 토큰 모두 실제 **401**. 잘못된 native 계약 **409**.
- 동일 제출 UUID 재사용, 완료 후 재제출에도 `completed_at` 유지·COMPLETED 전이 1회. 재렌더를 새로 시작하지 않음.
- 실제 프레임25 이후 취소 → CANCELED, 완료 결과/부분 MP4 없음.
- 실제 프레임25 이후 **소유한 render Worker PID만** 종료(code71) → 기존 Manager의 ABANDONED→QUEUED→재시도→검증된 COMPLETED 1회. 부분 결과를 receipt로 인정하지 않음.
- 정상 종료/재시작·설정 해시 보존 PASS. Manager 종료 기록의 leftover PID 0.
- 기존 9개 역할의 installed import/dispatch 검사 PASS. 시험 autostart는 render/local API 두 역할이며 기존 역할·프로필 enum은 제거하지 않음.

역할 검사는 `--crash-now`의 import/dispatch 범위다. AE·외부 생성·원격 역할 main의 실제 제작 성공으로 확대하지 않는다. 기존 운영 Worker·트레이·인증·자동 업데이트 경로는 실행/교체하지 않았다.

## 8. 실제 MP4와 디코딩된 효과

| 파일 (위 output 경로 기준) | 실제 결과 |
|---|---|
| `qa-nvenc-0085/native-10s.mp4` | 1920×1080, 24fps CFR, **240프레임**, h264_nvenc |
| `qa-nvenc-0085/native-60s.mp4` | 동일 규격, **1,440프레임**, 6개 씬, h264_nvenc |
| `qa-cpu-0085/native-10s.mp4` | 동일 240프레임, 실제 NVENC 초기화 실패 후 libx264 |
| `qa-lifecycle-0085/recovered-10s.mp4` | 소유 Worker crash/retry 후 실제 240프레임 출력 |

전부 full video decode·MP4 box 24,000 timescale/1,000 tick·음성 offset **0 samples**·원음/발화 꼬리 검사를 통과했다. source PCM은 48kHz mono float이며 **220,107 samples 약4.5856초**다. 10초/60초 길이의 나머지 무음을 실제 연속 대사로 기록하지 않는다.

기존 M005의 plan hash가 입력 ZIP과 같음을 확인하고 기존 decoded-pixel QA를 새 결과에 재사용했다. **1,680프레임 ROI 오류 0**: 눈/입/GIF·피부 보호·고정 뿌리·가려짐·mask 각 검사 PASS. 60초의 상태 전환 11회, GIF 3프레임 사용 482/473/485회, 누적 오차0프레임. 머리/옷 끝부분의 실제 좌우 범위는 약11/10px다.

증거: `decoded-effects-0085/media-verification.json`, `decoded-contact-sheet.png`, 각 job/receipt/metrics JSON. **기술 fixture**이며 실제 어린이 작품·실제 장편 대사·미술 품질 승인으로 대체하지 않는다. 실제 저장 대사 품질과 어린이 부족 자료는 R5 보고서에 별도 기록했다.

## 9. 성능과 측정 한계

| 시험 | Core FPS | 제출→완료 FPS | 검증 시간 |
|---|---:|---:|---:|
| NVENC10초 | 13.77 | **5.80** | 6.32초 |
| NVENC60초 | 19.14 | **14.81** | 8.26초 |
| CPU10초 | 13.39 | **5.66** | 6.47초 |
| crash 복구10초 | 16.76 | **4.71** | 5.37초 |

Core FPS에는 Python 준비·큐·receipt 검증이 포함되지 않는다. CPU 행의 Core 값은 마지막 CPU 시도이며 앞선 NVENC 실패 비용은 전체 작업 시간에 포함된다. 복구 wall 시간에는 의도적 crash와 재시도가 포함된다. 각 stage timer는 overlap하므로 합산하지 않는다. 상세 Canvas/readback/bridge/초기화·Node RSS·MP4 SHA·전체 시간은 `benchmark-summary.json`과 개별 metrics에 기록했다.

단편 전체 처리 속도는 **12fps 미만**이다. 실제 병목은 소프트웨어 Canvas 및 readback/bridge에 더해 cold startup·반복 무결성 검사·전체 출력/음성 검증 비용이다. RTX5060/driver610.88/VRAM total8151MiB 장비에서 NVENC 인코딩은 성공했지만 Canvas graphics는 **SwiftShader**였다. 동시에 격리 installer가 동작한 조건이며 기존003B/006 수치와 동일 조건 비교가 아니다. 24fps 처리 성능 달성이나 출시 성능 승인을 주장하지 않는다.

Node peak RSS 약241~269MiB, max pending frames1·producer peak2. 해상도/화질/검증을 낮추거나 bridge 상한을 확대하지 않았다. GPU/CPU 사용률 및 VRAM의 프로세스별 시계열은 이번 단계에서 측정하지 않았다. 향후 실측 기반 초기화/검증/전송 비용 검토가 필요하나 SHA·권한·backpressure를 유지하는 별도 CTO 승인 범위로 남긴다. 새 엔진 최적화는 수행하지 않았다.

## 10. 설치 업데이트·복귀·설정

실제 격리 설치 **0.0.8.5 업데이트 → 0.0.8.4 복귀 → 0.0.8.5 복원** 3단계 모두 installer exit0·runtime check PASS. 기존 시험 설정 SHA256 `1a68630cd711c8f3ed1791950b4d417fd59efb2215dac88cbf8a5a9939e129b8`가 전 단계에서 동일했다. `output/air-motion-008a-20261205/install-cycle-0085/qa-result.json`과 각 설치/실행 로그를 보존했다.

시험 대상은 처음부터 이번 작업에서 만든 `isolated-install`이다. 운영 설치와 다른 디렉터리/표시/포트를 사용한다. 0.0.8.4는 복귀 시험용 이전 후보일 뿐 배포 승인본이 아니다. queued/running 작업을 포함한 운영 업그레이드·DB migration·원격 auto-update feed 호환성은 시험하지 않았다.

기존 `AIRWorker.iss`와 운영 update channel은 변경하지 않았다. 시험 패키지는 등록되지 않은 별도 채널이며 auto-update를 비활성화한 상태다. 정상 운영 업데이트에 연결됐다고 보고하지 않는다.

## 11. 라이선스·third-party notices

| 구성 | 확인과 배포 차단 사항 |
|---|---|
| Node | 실제 v24.5.0의 전체 LICENSE 및 포함 고지문 보존. [공식 해당 버전 LICENSE](https://raw.githubusercontent.com/nodejs/node/v24.5.0/LICENSE) |
| Chromium headless | 실제 cache의 `LICENSE.headless_shell`과 별도 Chromium LICENSE 보존. ABOUT은 Google copyright/terms를 포함하므로 전체 binary를 단순 BSD라고 승인하지 않음. 배포 provenance·구성요소/terms 검토 필요. [Chromium 프로젝트](https://www.chromium.org/chromium-projects/), [공식 LICENSE](https://raw.githubusercontent.com/chromium/chromium/main/LICENSE) |
| FFmpeg/libx264 | 실제 `-L`/`-buildconf`는 GPL/version3/libx264/static 옵션을 포함한 **GPLv3 계열 빌드**. LGPL 전용이라고 기록하지 않음. 해당 binary와 일치하는 complete corresponding source/제공 방식·libx264·특허 검토 전 배포 차단. AIR Worker 전체의 법적 라이선스를 임의 단정하지 않음. [FFmpeg 공식 법적 안내](https://ffmpeg.org/legal.html), [x264 COPYING](https://raw.githubusercontent.com/mirror/x264/master/COPYING) |
| npm/Python | npm10개/Python182개 actual inventory와 발견된 LICENSE/NOTICE 복사. 자동 수집의 notice 누락 후보는 npm1개(`@esbuild/win32-x64`), Python11개. 없다고 단정하거나 검토 완료로 처리하지 않음 |

Python 누락 후보: Cython, ctranslate2, et_xmlfile, moviepy, onnxruntime, openpyxl, pypdfium2, pywin32, tokenizers, tqdm, win10toast. package metadata/상위 프로젝트 고지문으로 충분한지 및 binary별 조건을 추가 확인해야 한다. 기존 `THIRD_PARTY_NOTICES`는 과거 참고 자료로 구분했다.

실제 구성/라이선스/차단 항목은 설치 `licenses/`의 inventory·FFmpeg 실제 출력·`DISTRIBUTION-BLOCKERS.json`에 있다. 고지문 복사만으로 재배포 적법성을 승인하지 않았다. 설치 파일은 unsigned이며 공개/운영 배포하지 않았다.

## 12. 비밀값·무결성 검사

원본 .env/사용자 SQLite/DPAPI/키 파일은 pristine payload에서 제외한다. pykakasi의9개 `.db` 사전만 설치 dependency의 원본 바이트와 일치할 때 허용하며 사용자 DB와 구분했다.

8,987개 payload 파일 전체 서명/해시 및 빌드 소스2,816개에서 상속된 운영 키 값 일치가 **0건**이다. 실제 값은 로그에 출력하지 않았다. 이는 모든 형태의 비밀값 부재를 완전히 증명한다는 뜻이 아니다.

raw signature 후보9건은 숨기지 않았다: 라이브러리 schema의 빈 PEM 예제·FFmpeg binary의 PEM marker·torch RECORD checksum substring·Chromium binary의 API-key 형태 문자열이다. 해석 가능한 private-key block은0건이다. Chromium vendor 문자열은 자체 운영 키와 구분하지만 보안·배포 검토 대상으로 유지한다. raw signature 검사를 임의 PASS로 바꾸지 않았다. `payload-audit-0085.json`, `signature-review.json` 참조.

Local API 시험 토큰은 별도 home에서 생성한 DPAPI 값을 제어 프로세스 메모리로만 사용했다. 운영 인증 파일을 열거나 운영 서비스에서 키를 조회하지 않았다. 보안 검사의 상속 환경 키 값은 메모리 비교에만 사용하고 기록하지 않았으며 Worker·설치 패키지에서 제외했다. 검토 ZIP에 시험 DPAPI/DB를 포함하지 않는다.

## 13. 회귀·실패·미실행

최종 Python2375/Node273·필수34·기존35·typecheck/build·Worker offline UI 결과는 R5 보고서에 있다. 추가로 설치 무결성/negative·실제 NVENC/CPU·취소/복구·역할·decoded effect 검사를 위 범위에서 통과했다.

초기 후보의 실제 실패는 로그와 함께 보존했다: 버전 PE 정보 부재(CDP로 수정), 사전 DB 오탐(바이트 provenance로 구분), 사용 중 installer 파일 잠금(별도 출력 사용), runtime 준비 지역 변수 오류(회귀 추가), Windows selfpipe 차단, Node public 데이터 및 Python 장르 JSON 누락. 실패 후보를 최종 성공에 합치지 않았다.

미실행/보류: STD 로그인한 실제 웹 UI, 실제 어린이 제작, 실제 장편 대사, 사용자 최종 시각·청취 승인, AE 실제 실행(금지), 운영 큐·DB·업데이트·설치 교체(금지), 공개 배포 라이선스/보안 심사. 원격 push/merge·유료 API·신규 TTS·AfterFX/aerender 호출은0이다.

## 14. 기존 자료·STD·PRO 보존

로컬 main `e92e4e332031e78a53264bd69ce015dd64eac2e9`, 기존 미커밋 검토 문서16개, 이전 주요 영상/원본10개와 이전 검토 파일의 SHA가 유지됐다. `output/air-motion-007r5-20261205/preservation.json` 참조. 기존 15분 영상은 재제작하지 않았다.

STD·PRO 권한/토큰·모델 설정·production policy와 AE 기능을 변경하지 않았다. 공통 onedir spec의 JSON DATA 누락 수정은 기존 얼굴 준비 역할을 살리는 범위다. onefile/운영 installer를 빌드하거나 교체하지 않았다.

## 15. 산출물·검토 첨부

보고서2개, R5 FAILURE_MATRIX, `docs/AIR_MOTION_007R5_008A.diff`, benchmark/qualification/해시·QA JSON, 실제 MP4를 함께 보존한다. 최종 검토 ZIP/manifest 경로와 보고서 HEAD는 완료 답변에 안내한다. 대용량 installer와 runtime payload는 별도 로컬 경로로 유지한다.

## 16. 롤백

소스: 기존 미커밋 자료를 별도 보존한 뒤 `git revert --no-commit d64f6fdda7198cf3ed9832727029825725f4cba9`를 검토한다. 강제 reset/clean/merge/push를 사용하지 않는다.

격리 설치: 소유 Manager의 정상 종료와 PID 정리를 확인한 뒤 이 작업의 시험 디렉터리에만 이전 private installer를 적용한다. 운영 설치를 대상으로 지정하지 않는다. 구성/receipt를 보존하고 버전/해시를 재검사한다. 실제 시험 절차는 `scripts/air_worker_install_cycle_qa.ps1`이다. 운영 복구 안전성까지 증명한 시험은 아니다.

## 17. 사용자/CTO 승인과 출시 차단

필요 승인: 실제 대사/무협의 시각·청취 품질, 어린이 작품 자료와 시험, STD 실제 인증 UI, Python164건의 출시 영향/제외 여부, 전체 처리 성능, 라이선스·vendor binary/서명·운영 rollout 검토다. Codex가 독자적으로 출시 차단을 해제하지 않았다.

## 18. 다음 단계

기존 공통 Core·브라우저/Headless Canvas·기존 Worker 구조를 유지한다. 새로운 물리/CUDA/립싱크/영상 생성 엔진은 제안 범위에 넣지 않았다. 우선 현재 검토 자료를 기반으로 출시 필수 후속 범위를 CTO가 확정해야 한다.

## 19. MOTION-008B

**착수 불가 / 실행하지 않음.** 이번 산출물은 로컬 시험 패키지와 그 검증 근거다. 운영 등록·policy 활성화·중앙 queue·push/merge·배포·기존 Worker 교체는 CTO 최종 승인 전 보류한다.
