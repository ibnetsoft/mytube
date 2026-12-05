# AIR Motion MOTION-008A-CLOSEOUT 개발 종료 보고

- 작성일: 2026-12-05 KST. 저장소 `ibnetsoft/mytube`, 브랜치 `codex/air-motion-phase1`.
- 시작 HEAD: `e2302a14014ba2b30aeb81fd3eff473458909bbc`. 직전 구현 `882fb9a032e20d51a3bc4e3da5e5a82dc03b5e5a`.
- 이번 구현 커밋: `27d9c9ba77328bd44247d83e59b98612ac10d259`; packaging metadata `2f9221a7a2731720a1037d31d54bf507c9794e69`. 문서 커밋과 최종 HEAD는 동일 커밋에 자기 SHA를 삽입하지 않고 `output/air-motion-008a-closeout-20261205/final-commits.json`에 기록한다.
- **로컬 기술 종료 후보이며 정식 출시·운영 배포·MOTION-008B는 BLOCKED다.** 성능 목표 미달, 164건 실패의 CTO 제외 판정, 실제 STD UI, 작품 시청·청취 및 재배포 검토가 남는다. 출시 승인을 Codex가 대신하지 않는다.

이 문서의 증거 루트는 `C:/Projects/air-motion-phase1/output/air-motion-008a-closeout-20261205`이다. 이전 FINAL 보고서·diff·벤치마크·영상은 덮어쓰지 않았다.

## 1. 실제 수정 코드

| 파일 | 실제 변경 및 검증 |
|---|---|
| `scripts/air_motion_headless.cjs` | 프레임마다 8,294,400바이트 Buffer를 새로 할당하던 부분을 단일 Buffer로 재사용. FFmpeg write callback과 backpressure drain이 모두 끝나야 다음 프레임이 이 Buffer를 덮어쓴다. 성공 ACK를 본문 없는 HTTP 204로 변경. 기존 origin/nonce/순서/길이/초과·절단 검사, 음성·자산 검증 및 실패 응답 유지. |
| `scripts/air_motion_runtime.cjs` | 네 runtime 실행 파일 전체를 매번 1MiB 단위로 SHA256 검사한다. 대용량 readFileSync 할당만 제거했으며 검사를 생략하거나 캐시한 결과를 신뢰하지 않는다. |
| `auth-web/tests/air-motion-runtime.cjs`, `auth-web/tests/air-motion-write-fence.cjs` | 마지막 부분 청크의 변조 검출, write=true여도 callback 이전에는 Buffer 소유권이 풀리지 않음, write 실패 전파를 검사한다. 기존 assertion을 약화하지 않았다. |
| `scripts/build_air_worker_isolated.py`, `packaging/windows/AIRWorkerIsolated.iss` | 실제 변경을 포함한 시험 버전 0.0.8.7. 정확한 버전·경로·SHA로 고지를 추가. 기존 frozen Python 재사용은 364개 분석된 제품 소스·182개 의존성 버전·이전 payload 전체 SHA가 일치할 때만 허용하며 변경 Python은 전체 freeze를 요구한다. |
| `packaging/windows/motion-notices/` | Cython 3.2.5, ctranslate2 4.6.2, tokenizers 0.22.1 및 win10toast의 upstream 고지 5개와 출처·SHA·제한을 담은 index. win10toast 0.9의 정확한 출처 검토 필요 상태를 유지한다. |
| `.gitattributes` | SHA로 고정한 고지 파일의 Windows 줄바꿈 변환을 차단. 실제 core.autocrlf=true checkout에서 수정 전5/5 SHA 불일치, 수정 후0/5. 설치 payload는 동일하므로 버전/installer를 다시 올리지 않았다. |
| `scripts/air_worker_package_audit.py` | 고지 파일 존재 여부와 별도로 provenance의 REVIEW_REQUIRED를 출력한다. 파일이 있다는 이유로 재배포를 승인하지 않는다. |
| `scripts/air_worker_isolated_scope.py`, `scripts/air_worker_isolated_qa.py`, `scripts/air_worker_install_cycle_qa.ps1` | C 드라이브 공간 부족 후 별도 신규 시험 디렉터리를 사용할 수 있도록 QA 전용 소유권 등록을 추가. 등록 파일은 checkout/output 안에 있고 UUID·TEST-ONLY·부모 소유권 파일·정확한 install 자식이 모두 일치해야 한다. 일반 경로 제한을 해제하지 않으며 운영 Worker나 인증/권한 정책을 바꾸지 않는다. |
| `tests/test_isolated_build_inputs.py`, `tests/test_isolated_qa_scope.py` | notice SHA/버전 불일치, frozen 소스 변경 시 재사용 거부 및 외부 경로 소유권 negative 검사. |
| `docs/AIR_MOTION_RELEASE_GATE_MATRIX.json`, 이 보고서 | 최종 통계·근거·승인 대기와 실제 미달 상태를 갱신한다. |

공통 Canvas 합성, source/음성 계약, Frame Ledger, 카메라, 입 pose 계산, 기존 AE 경로, STD·PRO 정책과 모델 설정은 변경하지 않았다. Motion Worker를 별도로 만들지 않았다.

## 2. 두 차례 성능 개선과 동일 조건 비교

1920×1080, 24fps CFR, 동일 Motion Plan/원화·PNG·PCM, NVENC p4/8Mbps, producer overlap 최대 2 조건이다. Manager cold는 새 프로세스이며 OS 파일 캐시를 비우는 시험은 아니다. 시각 품질이나 해상도를 낮추지 않았다. 각 변형에 같은 5개 작업을 실행했고 측정 중 build·전체 회귀·디스크 압축을 실행하지 않았다.

| C 드라이브의 동일 조건 비교 | cold 10초 | warm 10초 | warm 60초 | 연속 10초-1 | 연속 10초-2 | warm 짧은 작업 3개 중앙값 |
|---|---:|---:|---:|---:|---:|---:|
| 원래 0.0.8.6 control | 23.49s | 24.43s | 99.87s | 22.46s | 22.44s | 22.46s |
| 1차: Buffer 및 스트리밍 SHA | 29.15s | 24.09s | 86.76s | 24.52s | 21.86s | 24.09s |
| 2차: 위 변경 + HTTP 204 ACK, 최종 선택 | 22.63s | 21.01s | 85.19s | 22.35s | 21.42s | 21.42s |

**20초 이하/전체 12fps 이상 목표는 미달이다.** warm 중앙값 개선은 약 1.04초, 4.6%이며 3초의 안정적인 단축을 달성했다고 보고하지 않는다. 중앙값 기준 약 11.21fps다. 이전 단계의 단일 23.0초와 이번 control은 동일한 실행이 아니므로 보장된 개선량으로 직접 빼지 않는다. 1차 결과의 cold 악화도 표에서 제외하지 않았다. 두 차례로 종료했고 추가 엔진·무제한 최적화는 수행하지 않았다.

표의 처리 시간은 **작업 제출부터 검증 완료 관측까지**이며 Manager 실행 전 대기는 포함하지 않는다. Manager 시작→역할 준비는 control cold 3.16초, 최종 선택 cold 3.11초로 별도 기록했다. 이를 더한 선택안 cold는 약25.73초다. D 신규 설치본도 Manager 준비4.00초가 별도여서 cold 제출27.15초와 합치면 약31.15초다. 목표 달성을 위해 초기화를 측정에서 없앤 것으로 해석하지 않는다.

각 대응 작업의 처음/중간/끝 RGBA SHA는 control·1차·2차가 모두 일치했다. 전 프레임 화소 동일성의 주장은 아니며 실제 인코딩 파일 전체 디코딩과 ROI 검사를 별도로 수행했다. 2차 짧은 작업 Node RSS 약 201MiB, control 약 240–242MiB. 전체 프로세스 RAM이 아닌 Node 값이다.

2차 warm 10초의 중첩 측정값은 runtime preflight 1.10s, Chromium 준비 1.48s, Canvas 2.88s, readback 6.46s, bridge 대기/전송 11.22s, encoder drain 0.10s, finalize 0.001s다. bridge/Canvas/readback/encoder는 서로 중첩하므로 합산하지 않는다. 큰 잔여 병목은 소프트웨어 Canvas readback 및 브라우저–Node–encoder 전달이다. 기존 CPU profile의 crypto·GC 비용을 줄였지만 이 경로 자체를 새 엔진으로 대체하지 않았다.

실제 신규 D 드라이브 설치본의 자격 검증은 별도 조건이다: cold 10초 27.15s, warm 10초 24.80s, warm 60초 79.95s, 연속 10초 20.90s/21.13s. 드라이브·캐시가 다른 이 수치를 C control과의 추가 개선 차수로 사용하지 않는다. 현재는 비실시간 로컬 batch 출력 범위에서 기술적으로 사용할 수 있으나 성능 기준 예외는 CTO/사용자 승인 사항이다.

증거: `performance-comparison.json`, `baseline-current/qa-result.json`, `attempt1/qa-result.json`, `attempt2/qa-result.json`, `installed-benchmark/qa-result.json`, `cpu-profile/`.

## 3. 잔여 Python 164건 판정 및 출시 필수 결함

기존 분석과 실제 baseline 실행 근거를 재사용했다. 이번 전체 검사의 실패 ID는 정확히 같은 164건이며 추가·삭제 0건이다. 기존 검사가 성공했던 35건과 필수 34건도 모두 통과한다. 이번 범위에서 추가로 확정한 인증/권한 우회·자산 훼손·영상/음성 손실·Worker 실행 불가 P0/P1은 없었다. 이는 검증하지 않은 실제 STD UI나 전체 서비스의 안전성을 보장한다는 뜻이 아니다.

| 기존 분류 | 개수 | 판정 |
|---|---:|---|
| A 신규 Motion 회귀 | 0 | 새 실패 ID 없음. 관련 native/security/receipt/HTTP409 검사는 통과. |
| B 이번 범위의 출시 필수 제품 결함 | 0 | 새로 확인된 미수정 P0/P1 없음. |
| C 시험 환경/의존성 | 9 | 인증 mock 1, legacy SQLite 7, fixture 1. 근거는 각 case와 baseline 로그. 제외 자동 승인 없음. |
| D 오래된 검사 계약 | 153 | 중앙 route 이전, 비활성 구형 entrypoint, 확정 설정/화자/TTS/저장/UI 계약 등의 기존 판정 유지. 실제 제품 권한을 옛 문자열 기대값에 맞춰 되돌리지 않았다. |
| E 독립 기존 결함 후보 | 2 | retired Python music endpoint의 concat 정리 오류. pre-Motion/MOTION-006/R3에서 같은 오류 재현, 현재 auth-web/Worker 호출 경로 부재 근거 재사용. 기존 legacy 호출자는 실패하므로 무해하다고 처리하지 않는다. |
| UNKNOWN Python 실패 | 0 | STD 승인 거절 사유 UNKNOWN과 별개다. |

164건 모두 CTO의 출시 제외 승인은 없다. 전체 Python suite는 FAIL 상태다. 기존 재현만으로 해제하지 않는다. `maintenance-candidates.json`과 release matrix에 테스트명, 메시지, 제품 경로, baseline, 영향, 분류를 유지했다. 기준은 pre-Motion `50d4716b`, MOTION-006 `f377acca`, R3 `b70bf70b`의 기존 184개 대상 격리 실행 결과이며 당시 전체 suite를 새로 실행했다고 주장하지 않는다.

별도 유지보수 후보는 위 C/D 시험환경·계약 정리와 E의 두 legacy music 실패다. 알려진 보안/주요 제작 기능 결함을 이 목록으로 숨기지 않았다. embedded RAM 관측이 빈 현상은 strict PATH에서 bare `powershell`을 찾지 못하는 ENOENT가 재현된 QA/관측 P2 문제다. 0을 0MiB로 보고하지 않으며 이전 외부 측정은 재사용하되 이번에 수정됐다고 하지 않는다. `telemetry-path-diagnostic.json` 참조.

## 4. 최종 회귀 결과

| 검사 | 최종 결과 및 범위 |
|---|---|
| 관련 Node | **277 PASS, 0 FAIL/SKIP/CANCEL**. 기존 274 + 새 SHA 1 + write ownership 2. |
| 전체 Python | **2,391 collected/executed, 2,220 PASS, 164 FAIL, 7 SKIP, collection error 0, setup/teardown error 0, xfail/xpass 0**. 추가 subtest 보고 1개를 포함한 실패 report는 165개지만 실패 test ID는 164개다. |
| 필수 Python / 기존 수정 35 | 정확한 기존 ID 각각 **34/34 PASS, 35/35 PASS**. 전체 run에서 추출했으며 축소 run으로 전체 성공률을 대신하지 않았다. |
| 추가 QA guard | scope 5건 및 packaging 6건 PASS. 최종 전체 Python에도 포함. |
| TypeScript / production build | 각각 exit 0. 시험 환경 변수만 사용, STD 서버를 시작하지 않았다. |
| STD·PRO·기존 AE | 지원 API/권한/저장 음성/재렌더/얼굴 준비/HTTP409 등 관련 Node/Python 계약 검사 PASS. 실제 STD 웹 제작·AE 실행은 별도 NOT_RUN이며 계약 검사로 대신 성공 처리하지 않는다. |
| 신규 native 및 기존 Worker | 설치본 10/60초 NVENC, 실제 NVENC 실패 후 libx264 CPU fallback, 실제 취소·복구·receipt, 9개 역할 import/dispatch PASS. |
| Worker offline UI | 기존 FINAL의 mock 네트워크 브라우저 UI PASS 증거 재사용. 현재 웹 UI 소스 변경 없고 반복하지 않았다. 실제 STD 인증 UI와 다르다. |
| 장편 | 기존 15분/21,600프레임 기술 영상 보존. Frame Ledger·음성 시계·합성식 변경이 없어 다시 제작하지 않았다. 버퍼 소유권 변경은 10/60초 복합 및 연속 작업으로 검사. |

전체 Python은 외부 I/O 차단·격리 SQLite/사용자 데이터·별도 snapshot에서 실행했다. `full-python-final-registered/pytest-results.json`, `required-and-original35-final.json`, `node-final.tap`, `web-regression.json`, `tested-source-match.json`이 최종 증거다. 일부 초기 harness 작업은 잘못된 cwd/경로로 수집하지 못했고 로그를 보존했으며 최종 수치에 성공으로 포함하지 않았다. Python용 선택 snapshot에서 빠진 extensionless 고지 두 개는 실제 builder/payload SHA 검사로 확인했다. 설치 후 추가된 외부 경로 scope/controller 4개는 QA 코드이며 설치 runtime에 들어가지 않는다. 마지막 Git attribute 변경은 제품 실행 코드가 아닌 checkout 메타데이터여서 별도 실제 checkout 검사로 검증했으며 전체 suite/build를 불필요하게 반복하지 않았다.

실패 테스트 삭제, assertion 약화, 새 skip/xfail 또는 예외 무시를 하지 않았다. 기존 7 skip은 기존 상태다.

## 5. 시험용 설치 패키지 및 격리 검증

- 파일: `C:/Projects/air-motion-phase1/output/air-motion-008a-closeout-20261205/build/installer/AIRWorker-Isolated-008A-TEST-ONLY-0.0.8.7.exe`
- SHA256: `3aa2fbcae5f481213119f68a4a8990f68ea57f3ba2b5ff65ac58094b651f662d`
- 크기: **891,678,715 bytes**. Payload **9,060 files / 2,285,858,675 bytes**.
- **TEST-ONLY / NOT-FOR-PRODUCTION / distribution_allowed=false**. 실제 runtime/고지 변경이 있어 버전을 올렸다. 공개 release/tag/업데이트 서버에는 등록하지 않았다.
- 기존 0.0.8.6 설치 파일 SHA `cf544b548647520e28b7bceb6e56e958c00ce8fb273ea162ba15549991ed4269`와 기존 자료를 유지했다.
- Python을 새로 freeze한 것으로 표시하지 않았다. `freeze-result.json`: 분석된 제품 Python 364개 byte 동일, frozen 의존성 182개 version 일치, 이전 inventory 전체 SHA 확인 후 기존 Worker를 재사용. AIRWorker.exe SHA `9967006cd594a17f024d8f530e5cb696ed63ff7d5555a9dfd77c1d8457ad32ae` 유지. Node 24.5.0/Google headless 149/FFmpeg·ffprobe 7.1 기존 실행 파일 SHA 유지, runtime 상대 경로·버전·실행 파일 전체 SHA 검사 유지.

C 드라이브 headroom guard 실패와 실제 설치 중 Win32 disk-full은 실패로 보존했다. 실제 C 설치는 자동 롤백됐으며 테스트가 성공했다고 하지 않는다. 기존 자료를 삭제하지 않고 소유 output의 기존 파일 일부만 lossless NTFS 압축했지만 충분하지 않았다. 이후 새 `D:/AIR-Motion-Isolated-Closeout-e2302a14/install`에 등록 기반으로 신규 설치했다. `D:/AIRStudio/AIRWorker` 등의 기존 운영 설치를 사용하지 않았다. D의 새 시험 루트 사용은 디스크 오류 복구이며 STD 승인 거절 작업의 경로 변경 재시도가 아니다.

최종 신규 설치, 0.0.8.7 덮어쓰기 업데이트, 0.0.8.6 복귀 및 0.0.8.7 복원에서 installer exit 0, runtime check PASS, 설정 SHA 동일을 확인했다. 작업을 실행 중인 채로 설치하지 않았다. 10/60초 출력, CPU fallback, frame 25 실제 취소와 부분 출력 정리, render-role crash/recovery 후 한 번 완료, Manager 정상 종료/재시작과 설정 보존을 확인했다. 9개 기존 역할은 `--crash-now` import/dispatch 검사이며 AE/원격/유료 생성 main 실행 성공을 의미하지 않는다.

`installation-result.json`, `new-install-result.json`, `install-cycle/qa-result.json`, `installed-lifecycle/qa-result.json`, `installed-roles/qa-result.json`, `payload-audit.json` 참조. C 실패 로그도 남겨 최종 D 결과와 구분했다. 설치 자격 시험의 엄격한 system-only PATH에서 host Node/Chrome/Python에 의존하지 않았다. 설치 controller에 사용한 호스트 Python은 QA 제어 도구이며 설치 Worker 자체의 의존성이 아니다.

## 6. 프레임·음성·효과 검증

| 실제 출력 | 프레임/길이 | 전체 디코딩 | 음성 오프셋 | ROI 오류 | 누적 frame 오차 |
|---|---|---|---|---|---|
| c-expression | 240 / 10s | PASS | 0 samples | 0 | 단일 컷 N/A |
| d-final | 1440 / 60s | PASS | 0 samples | 0 | 0 |

10초: open 33/half43/눈감김16 프레임, GIF 3종 각80. 60초: 눈감김48, state 전환11, 6개 cut의 global 경계0/244/487/730/973/1216/1440. 보호 피부/고정 anchor/가려짐 검사는 각각 모든 프레임을 통과했다. 영상 box는 24,000 timescale에서 프레임당1,000 tick이다. AAC raw sample-duration에는 encoder delay 1,024 samples가 포함되지만 presentation은 정확히10/60초이며 실제 상관 기반 동기 오프셋은0이다. 원래 소리는 약4.59초이고 나머지는 무음 padding이다.

Contact sheet 직접 확인: 0/12/36/60/78/120/239 등의 눈·입 상태, 보라색 hair/주황색 cloth 끝의 변화, GIF 색상/카메라/source 전환, 초록색 foreground의 입 가려짐을 확인했다. 단순 도형 fixture라 실제 캐릭터 피부/해부학/립싱크 품질 승인에 사용하지 않는다. 시트의 선택 프레임 직접 검토와 전 프레임 자동 ROI 검사는 별도 증거다.

이 시험 자산은 기존 MOTION-005 복합 **기술 fixture**이며 실제 작품 품질 승인과 구분한다. 공통 source좌표의 머리카락/옷 anchor, 보호 피부, 가려짐, 입 pose·눈·GIF가 포함됐는지 실제 MP4를 디코딩해 검사했다. Contact sheet의 직접 시각 확인도 자동 ROI 통계와 별도로 기록한다. sample 프레임 RGBA 일치만으로 전체 영상 성공으로 처리하지 않았다.

## 7. 라이선스 및 보안

실제 payload에는 npm 10개, frozen Python 182개가 조사됐다. 고지 누락은 **0/0**으로 보완했으며 정확한 버전/파일 SHA가 맞지 않으면 builder가 실패한다. 출처와 고지 SHA는 `packaging/windows/motion-notices/index.json` 및 설치본 licenses에 포함된다.

| 실제 포함 구성 | 최종 상태 |
|---|---|
| Node 24.5.0 | 기존 MIT/공식 binary SHA 및 포함 third-party notices 유지. |
| Google headless 149 | 실제 배포 binary는 Google Chrome 계열. Chromium의 BSD만으로 해당 branded binary 재배포 권리를 단정할 수 없어 REVIEW_REQUIRED. |
| FFmpeg 7.1 / libx264 | 실제 빌드는 GPL/version3/libx264를 포함. 정확한 대응 소스·빌드 옵션·소스 제공/offer·특허/상용 배포 검토 REVIEW_REQUIRED. LGPL-only라고 표시하지 않는다. |
| 기존 frozen Python | dtw-python·pykakasi·whisper-timestamped·mutagen GPL, pystray LGPL 등의 결합/소스·relinking 요구 REVIEW_REQUIRED. 고지가 있다고 전체 법적 의무를 충족한 것은 아니다. |
| npm 및 MPL | mediabunny MPL covered source 포함 상태와 certifi/tqdm 등 적용 의무 검토 유지. 일반 npm notice 누락 0. |
| Cython/ctranslate2/tokenizers | 해당 버전 sdist 또는 release-tag의 Apache/MIT 고지를 SHA로 고정하여 보완. |
| win10toast 0.9 | commit-pinned upstream MIT 고지는 추가했으나 정확한 0.9 wheel/source와 일치하는 권리 근거는 REVIEW_REQUIRED. 해당 배포본의 sdist/tag를 확보했다고 허위 표시하지 않는다. |
| Fonts/Worker 기존 구성 | 실제 54개 font 파일/27개 고유 SHA 및 기존 역할 유지. 일부 font의 권리 확인이 필요하며 기능/역할을 제거해 통과시키지 않는다. |

최종 payload 파일 SHA 불일치 0, source snapshot 2,823개 파일 검사, 프로세스에서 확인 가능한 운영 비밀값 일치 0. 이 실행에서 조회 가능한 운영 비밀 환경 변수는 1개였으며 그 값은 기록하지 않았다. raw signature scan은 **FAIL 상태(9 후보)** 유지. 9개 모두 이전과 같은 파일 SHA/같은 규칙이며 parseable private key 0이지만 모든 비밀이 없음을 보장하지 않는다. 공급업체 PEM marker/schema/checksum/API-like 문자열의 기존 검토 근거는 동일 bytes에만 재사용한다. 보안 승인은 별도다. `signature-review-final.json`에 일치 문자열 자체는 저장하지 않았다.

법률적 판단·재배포 권한 확인은 REVIEW_REQUIRED이며 **license_redistribution BLOCKED**를 유지한다. 라이선스 완전 검토 없이 외부 배포하지 않는다.

## 8. STD UI 및 실제 작품 상태

STD 서버 실행과 그 실행 안내 문서 저장의 과거 자동 승인 거절 사유는 **UNKNOWN**이다. 이번 단계에서 같은 서버 명령/문서 저장을 반복하거나 다른 경로·파일 형식으로 우회하지 않았다. 현재 사용 가능한 정식 override 절차가 확인되지 않아 **실제 STD 웹 UI는 NOT_RUN**이다. 코드·API·Node·웹 build·이전 mock Worker UI 결과로 실제 STD 제작 성공을 대체하지 않는다. 직접 검증은 허용된 사용자/CTO 절차로 별도로 수행해야 한다.

무협 MP4 5종과 서진·도겸 저장 대사 MP4는 원본 SHA로 보존했다. 기존 대사 시험은 203프레임/8.458333초, 화자 아닌 구간의 입 움직임 0 및 약 0.1667초 gap의 기술 검증을 재사용한다. 이번 변경에서 새 객관적 얼굴 patch 결함을 확인하지 않아 불필요하게 수정하지 않았다. amplitude 기반 closed/half/open 3포즈를 음소 인식 품질이라고 하지 않으며 **사용자의 최종 시청·청취 승인은 대기**다.

어린이 만화는 이전 로컬 조사에서 승인된 동일 source 묶음이 부족했던 상태를 유지한다. 필요한 항목은 프로젝트·씬 ID/승인 원화·SHA, 확정 저장 음성, 실제 화자/대사 시간표, 해당 원화의 3포즈 입·눈·표정 PNG/좌표, 필요한 mask/GIF다. 성인/가족 만화 또는 기술 fixture를 어린이 작품 성공으로 바꾸지 않았다. 신규 유료 생성·TTS 없이 **NOT_RUN**으로 두고 나머지 작업을 완료했다.

15분 기술 영상은 약 4.59초 음성 이후 무음이 이어지는 자료다. 15분 실제 대사 립싱크 성공으로 기록하지 않는다.

## 9. 개발 종료 판정 A–H

| 항목 | 판정 |
|---|---|
| A 기술 구현 | 기존 Motion Core/브라우저·Headless/Worker 및 이번 제한 수정은 로컬 기술 검증 완료. 운영 출시 승인과 다름. |
| B 출시 필수 코드 | 허용된 검사 범위에서 이번에 확인된 P0/P1 미수정 없음. Buffer 소유권·runtime 검사·고지 준비와 격리 설치 guard 수정 검증. 실제 UI 미검증 및 기존 164건을 해결 완료로 위장하지 않음. |
| C 성능 | 목표 **NOT_MET**. 두 차례 종료. 예외 승인 또는 별도 후속 최적화 범위 결정 필요. |
| D 사용자 직접 검증 | 실제 STD 인증 UI/기존 제작 경로 실제 실행의 승인된 검증 절차 필요. 과거 거절 사유 UNKNOWN. |
| E 작품 품질 | 무협 5종·실제 대사 시청/청취 승인 대기, 어린이 승인 자산 부족, 실제 장편 대사 별도. |
| F 라이선스/보안 승인 | 고지 공백은 보완했으나 재배포 권리·대응 소스/offer·font·win10toast provenance 및 raw 후보 검토 필요. |
| G 독립 유지보수 | C9/D153/E2 후보와 optional telemetry P2. CTO 제외 승인이 없으며 전체 suite FAIL 유지. |
| H 남은 출시 차단 | 성능 기준 미달, 164건의 CTO 판정, STD 실제 UI, 작품 품질/어린이/장편 대사 범위, 재배포 및 보안 검토. **출시 차단 유지**. |

추가 코드가 필요할 수 있는 작업은 readback/bridge 잔여 성능 개선 및 telemetry 이식성 같은 별도 범위다. 이번 두 차례 한도 이후 자동으로 개발하지 않는다. 사용자/CTO 승인만 필요한 결정은 성능 예외, 실패 제외 판정, 품질 시청·청취, 허용된 STD 직접 검증 및 법률/권리 확인이다. 확인된 미수정 P0/P1을 승인 항목으로 바꾼 것은 아니다.

## 10. 검토 자료, 보존 및 롤백

- 보고서: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_008A_CLOSEOUT_REPORT.md`
- 최신 판정표(164건 상세 유지): `C:/Projects/air-motion-phase1/docs/AIR_MOTION_RELEASE_GATE_MATRIX.json`
- 전체 diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_008A_CLOSEOUT.diff` (`git diff --binary e2302a14 <최종HEAD>`의 실제 bytes).
- 검토 묶음: `C:/Projects/air-motion-phase1/output/AIR_MOTION_008A_CLOSEOUT_REVIEW_20261205.zip`. 설치 파일과 대용량 원본/15분 영상은 이 묶음에 중복 포함하지 않고 별도 경로를 유지한다. 시험 자격 10/60초 및 CPU/복구 MP4와 JSON/log를 포함한다.
- 벤치마크/검사/설치 증거와 commit 목록: 증거 루트 및 `final-commits.json`.

기존 main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`, 초기 미추적 18개 문서/diff, 기존 리뷰·원본·5종 MP4·대사·15분 영상·설치 파일의 보존 결과는 `preservation.json`에 기록한다. FINAL 보고서는 CRLF checkout이므로 raw LF Git blob와 비교하지 않고 clean-filter blob 일치로 확인했다. lossless NTFS 압축은 파일 내용을 바꾸지 않았고 원본 삭제를 하지 않았다. 최종 owned 프로세스 잔류 검사는 `owned-processes-final.json` 참조.

코드 롤백은 현재 작업을 먼저 별도 보존한 뒤 이번 문서 커밋과 구현 커밋을 **역순으로 git revert**하는 방식이다. reset/clean/강제 push를 하지 않는다. 시험 설치 복귀는 실제 검증한 .7→.6 installer 경로를 사용하며 Manager/자식 프로세스를 정상 종료하고 설정 SHA를 보존한다. 기존 운영 Worker에는 적용하지 않는다. D의 신규 시험 폴더와 C의 증거를 임의 삭제하지 않는다.

원격 push/merge, 운영 DB·queue·policy·배포·Worker 교체, 유료 API/TTS/After Effects 실행은 수행하지 않았다. **MOTION-008B 착수 불가**이며 CTO 최종 검토까지 이 단계의 개발을 종료한다.
