# MOTION-007R-2 · 결함 처리 및 15분 기술 시험

2026-12-05 KST · `codex/air-motion-phase1` · 기준 `eae6f22b86b7f37b88d887e687f9e22be7d88a69`

**이 보고서는 로컬 기술 검증이다. 작품의 시각적 품질·실제 대사 립싱크·MOTION-007 전체 완료·MOTION-008·출시를 승인하지 않는다.** 기존 원화와 무협 시험 MP4 5종, 원음 및 검토 자료를 보존했다. 유료 API·TTS·AE·운영 DB/queue/policy·배포·설치 파일 변경·push/merge는 수행하지 않았다.

## 1. 기존 실패 테스트 3건

| 테스트 | 실제 원인 / 영향 | 최소 수정 / 로컬 결과 |
| --- | --- | --- |
| `test_dashboard_offline_harness_endpoint_reports_pass` | 한국어 smoke fixture가 영문 카테고리 이름을 발화에 반복해 Latin 제한에 걸림. research 참고자료에만 넣은 오염을 실제 생성 대본 오염처럼 판정하려는 negative fixture도 현 검증 범위와 불일치. 오프라인 진단 결과가 계속 FAIL이므로 진단 신뢰성을 차단 | 카테고리 metadata는 원래 값 유지, 한국어 fixture 표시명만 현지화하고 `language:ko` 명시. 참고자료 허용과 실제 대본 금융 오염 거부를 각각 검사. 품질 gate/기준값은 변경하지 않음. PASS |
| `test_jobs_endpoint_includes_running_autopilot_internal_step` | 작업 목록 payload allowlist에서 `current_step`을 누락하여 실제 진행 단계가 UI에 전달되지 않음. 상태 가시성 결함이며 프레임 합성에는 영향 없음 | 해당 필드 하나만 allowlist에 추가. 임의 token/대형 대본 필드가 여전히 제외됨을 검사. PASS |
| `test_central_hermes_chain_preserves_scoped_generation_controls` | 중앙 완료 handler의 plan→script→metadata chain에서 scoped 모델 override와 결과 교체/품질 대기 제어 누락. 또한 대기 중 기존 결과를 중간 단계가 ready로 덮어쓸 수 있음. 기존 대본 제작/교체 기능 P1이며 native 렌더 kernel과 별개 | 세 제어값을 동일 worker/category의 다음 job에 전달. 기존 Python Worker처럼 `defer_ready_until_quality_gate`인 중간 단계에서는 현재 topic 결과를 보존하고, 최종 metadata 단계에서 기존 방식으로 결과 반영. 비대기 경로 유지. 실제 handler를 격리 mock으로 호출해 검사. PASS |

수정 전 기존 두 테스트 파일 **3 FAIL / 5 PASS**, 수정 후 관련 Python 3파일 **14/14 PASS**. 기존 assertion을 삭제·완화하지 않았다. `worker-hermes-chain.cjs`는 실제 TS 완료 handler를 실행하는 6개 검사로 전달값, 현재 결과 보존, 비대기 동작, 최종 반영, 409/실패/native 다른 작업을 확인한다. 운영에 적용한 결과는 아니다.

## 2. 15분 기술 영상과 장편 실행 결함

기존 M006의 60초 복합 시험(5분 시험에 사용한 동일 자산/계약)과 M007R 최종 E의 실제 캐릭터 10초를 결합했다. **60초 기술 구간 + 실제 캐릭터 10초×3**를 10회 배치한 **90컷 / 900초**다. 실제 캐릭터는 매 구간 눈·입 pose chart·머리·어깨·카메라가 움직이고, 기술 구간은 기존 PSD/패럴랙스·GIF·얼굴·region/state 전환을 사용한다. 정지 이미지 한 장으로 시간을 채우지 않았다. 승인된 움직임 강도나 원본 이미지는 수정하지 않았다.

두 라이브러리의 `hair/cloth` ID 충돌을 최초 canonical 검증이 거부했다. 실제 캐릭터 라이브러리의 참조 ID만 `actual-`로 구분하고 source/patch/mask bytes·SHA·움직임은 유지했다. 최초 실패 증거를 보존했다.

첫 실제 장편 실행은 **고정 10분 CDP Runtime.evaluate timeout**에 걸려 약 13,700프레임에서 중단됐다. 완료로 기록하지 않았다. Worker는 실패를 기록하고 기존 재시도 예산 안에서 QUEUED로 복귀했다. 실패 JSON/log를 `attempt-1-timeout/`에 보존했다.

최소 수정은 프레임 루프 명령에만 `max(10분, frameCount/6fps + 2분)`의 유한 예산을 적용하되 **최대 2시간**으로 제한하는 것이다. 21,600프레임은 62분 budget이다. startup/HTTP timeout·취소 signal·owned 프로세스 정리·프레임 순서·최대 overlap 2·receiver pending 1·SHA 검증은 유지한다. 신규 엔진이나 화질 하향은 없다. 장편 자원 기록은 최대 256표본으로 제한하면서 시작/중간/끝을 보존하도록 decimation했다.

**재시도 최종 결과: COMPLETED. 전체 영상·음성 디코딩과 별도 실제 pixel 검사를 통과했다.**

### 음성 시험의 정확한 범위

입력은 M006 기존 `scene_editor_recording/v1` 녹음 **220,107 samples / 48kHz = 4.5855625초** 그대로다. 이후는 기존 FFmpeg `apad/atrim`으로 무음 패딩한다. 007R 여성 캐릭터 원음은 사용자 확인상 호흡·효과음뿐이며 실제 대사가 아니다. 실제 캐릭터 입은 기존의 명시적 3포즈 expression chart이며 가짜 발화 시간표/화자/음량 립싱크를 만들지 않았다. 두 번째 cycle부터 M006 mouth cue도 제거해 존재하지 않는 반복 대사를 흉내 내지 않는다.

따라서 **15분 영상/프레임/무음 포함 48kHz 출력 동기화의 기술 시험**이고, 15분 실제 대사 작품·stereo 보존 시험·900초 전체 PCM 입력 시험은 아니다. 현재 입력 PCM 상한 128MiB는 48kHz mono f32 약699초이므로 900초 연속 실녹음 단일 입력은 별도 제한 사항이다. 상한을 몰래 늘리지 않았다. 기존 voice/PCM SHA를 유지한다.

## 3. 장편 성능·자원 및 프레임/음성 검증

| 항목 | 실제 결과 |
| --- | --- |
| 최종 MP4 | `output/air-motion-007r2-20261205/motion007r2-long-900s.mp4`, **447,503,875bytes** |
| 규격 / 전체 decode | **1920×1080 / 24fps CFR / 21,600frame / 900.000초 PASS** |
| MP4 box / 누적 오차 | video timescale24000, sample duration1000tick 전부 일치. 최종 프레임 오차0. 컷 시작 양자화 최대36.667ms이며 누적하지 않음. 개별 컷 올림의21,650frame 대신21,600frame으로 **50frame 누적 증가 방지** |
| 음성 | 원래4.5855625초 PCM48kHz mono SHA 유지, 오프셋 **0sample**, correlation0.999982·원음 마지막 tail0.999991 |
| 전체 AAC decode | **43,200,512samples**. container presentation은43,200,000samples/900초이며 남는512sample(10.667ms)은 AAC decode padding. 10초 이후 decoded peak0.0인 무음, decoder error0. 이를 대사 길이나 누적 오프셋으로 세지 않음 |
| 실제 효과 / 전환 | 전체21,600frame 별도 pixel decode, **90컷/89경계**, reference mismatch0. 실제 캐릭터7,200frame: closed2880/half2160/open2160, 양눈 감김750frame. 머리 movement gain0.993/corr0.997, 어깨0.979/0.985. 얼굴/보호 ROI worst mean error1.688/255 |
| 순수 renderer block / frame loop | **949.722초 / 22.74fps**, frame loop947.112초 /22.81fps. 24fps 목표 미달,12–24fps 조건부 개발 범위 |
| Worker 전체 성공 실행 | 자산0.163초, Plan검증1.144초, render952.443초, 검증111.395초, 업로드 전 **1,066.763초(17분46.8초)**, local copy upload0.197초. Python runner 전체1,067.174초 |
| 최초 실패 포함 job 생성→완료 | **1,766.862초(29분26.9초)**. 실패608.367초와 수정/재시도 대기 포함, 순수 렌더 FPS에 섞지 않음 |
| 별도 pixel QA | 241.875초, 웹 build와 병행. 렌더 처리 속도로 사용하지 않음. 전체 오디오 streaming decode 약2.16초 |
| 단계 / transport | Canvas206.650초, readback257.762초, bridge누적941.890초, encoder backpressure39.559초. overlap2/pending1 유지, accepted21,600. NVENC `h264_nvenc` 실제 실행. GPU backend RTX5060/ANGLE Direct3D11 |
| CPU / RAM | 소유 Node/Chrome/encoder CPU 약2.90 logical core 평균 하한(12 logical CPU의 약24.2%). Node RSS peak294.77MiB, 소유 renderer 전체 sample peak **1,908.23MiB**. Python parent peak **540.46MiB**는 별도 관측 |
| GPU / VRAM | 장치 전체 GPU11–33%, encoder0–10%, VRAM2,506–3,254MiB. 다른 앱을 포함하여 이 작업 전용 VRAM으로 주장하지 않음 |
| disk | Worker scratch461,177,738bytes, 감시 중 scratch 최대461,713,072bytes. raw frame spool 없음. 감시 C free 최소35,560,165,376bytes. 출력 복사본/검토 ZIP 용량은 이 scratch 측정과 별도 |

소유 renderer RAM의 시간별 범위(유지 표본)는 아래와 같다. 초기화 후 대체로 약1.66–1.84GiB 범위였지만, 30초 이후 선형 기울기는 **+2.95MiB/분**이므로 zero-leak를 증명했다고 하지 않는다. warm-up/caches/allocator가 혼합된15분 관측이다. GPU VRAM은 공유 장치 값이다. 검증기의 MP4 box parser는 파일 전체를 읽는 방식이라 Python parent의 약540MiB peak와 더 긴 파일의 메모리 위험도 남긴다. 이번 실행에 OOM/Worker 중단은 없었다.

| 렌더 경과 구간 | 소유 renderer RAM 범위 MiB | 장치 VRAM 범위 MiB |
| --- | --- | --- |
| 0–25% | 983.63–1,868.38 | 2,506–3,187 |
| 25–50% | 1,697.81–1,848.82 | 2,967–3,198 |
| 50–75% | 1,696.26–1,878.83 | 2,857–3,231 |
| 75–100% | 1,702.92–1,877.59 | 2,950–3,254 |

원본471개 자원 표본의 peak는 모두 추적하고 시간 이력215개만 보존했다(상한256). `resource-history.csv`로 추이를 함께 제공한다. Python parent/disk watcher는 렌더 중간부터 시작했으며 renderer 전체 이력과 다른 범위다. 종료 시 process 소멸로 watcher가 종료됐고 기록은 유지됐다. 전체 시스템/다른 앱의 메모리 누수 부재를 검증한 것은 아니다.

실제 decoded contact sheet50프레임을 표시해 기술 fixture와 실제 캐릭터, 양눈 감김/3입 상태의 반복 및 구간 전환을 검토했다. 전체 프레임 자동 ROI 검사와 선택50프레임 시각 검토를 구분한다. 15분 실시간 재생 감상·연기 자연스러움·작품 품질 승인을 대신하지 않는다.

원시 자료: `output/air-motion-007r2-20261205/worker-home/temp/air-motion/*/{render-result,worker-metrics,receipt,ffprobe}.json`, `python-worker-disk-samples.jsonl`, `long-media-qa.json`, `benchmarks.json`. 절대 공통 경로는 `C:/Projects/air-motion-phase1/`이다.

검증은 Worker의 전체 FFprobe decode/box/음성 correlation과 별도 streaming 실제 pixel decode를 구분한다. 모든 raw RGBA를 RAM/디스크에 저장하지 않는다. 기존 M006 decoded reference grid와 M007R 전 프레임 Canvas ROI/pose/motion 근거를 재사용한다. 자동 수치 통과가 자연스러운 연기나 작품 최종 품질 승인이라는 뜻은 아니다.

## 4. 기존 A 10.96fps 병목

동일 입력 반복 시험은 기존 최종 `input-A-blink.zip`을 새 격리 Worker home에서 그대로 실행하며 시간 표식만 추가한다. 원본 5종을 덮어쓰지 않고 0/120/239의 pre-encode RGBA SHA 일치를 확인한다. 초기화·준비·Canvas·readback·bridge·encoder 수명/마지막 drain·Worker 검증을 구분한다. 인코더는 프레임 생산과 동시에 동작하므로 그 수명과 bridge 시간을 합산하지 않는다.

기존 A 수치: render block **21.905초 / 10.9566fps**, frame loop **16.482초 / 14.56fps**, Canvas **0.445초**, readback **3.343초**, bridge 누적 **16.021초**, encoder backpressure **0.639초**, Chromium ready **2.408초**, Worker render **27.875초**, 검증 **13.607초**, 업로드 전 **45.631초**. overlap 2이므로 일부 시간이 겹친다. bridge 시간 전체를 NVENC 처리 시간으로 부르지 않는다. 초기 cold run과 wrapper/검증 비용이 존재하며 단순 합성 연산 하나가 전체 병목이라고 단정할 근거는 없다.

동일 A bundle 재시험은 **MP4 전체 SHA까지 이전과 동일**했고 pre-encode 0/120/239 RGBA도 일치했다. 이번 render block은 **16.715초 / 14.36fps**, frame loop **12.263초**, Worker 업로드 전 **25.095초**다. 단계 측정값(초):

| 단계 | 기존 A | 동일 입력 재시험 |
| --- | --- | --- |
| Worker 자산 준비 / Plan 검증 | 0.284 / 3.261 | 0.129 / 1.985 |
| renderer 진입 전 검증(자산 SHA 검증 포함) | 별도 미측정 | 0.611 (자산 SHA 등 0.059는 그 부분집합) |
| 공통 Core bundle / Chrome launch-ready | 각각 분리 미측정 | 0.436 / 1.972 |
| 누적 Chromium ready / renderer 자산 준비 | 2.408 / 분리 미측정 | 2.469 / 0.013 |
| Canvas / readback / 누적 bridge | 0.445 / 3.343 / 16.021 | 0.284 / 2.728 / 11.973 |
| FFmpeg/NVENC 수명 / 마지막 stdin 종료 후 drain | 별도 미측정 | 16.248 / 0.401 |
| MP4 파일 확정 rename | 별도 미측정 | 0.010 |
| Worker 전체 render block / 검증 | 27.875 / 13.607 | 19.775 / 2.946 |

FFmpeg 수명에는 Chrome 준비·프레임 생산 대기가 포함되어 있어 순수 NVENC 연산 시간은 아니다. renderer 바깥 wrapper 차이는 이번 약3.06초이며 Node 시작/검증/정리 등을 분리하지 않은 잔여 시간이다. 원래 A의 검증13.607초와 bridge16.021초는 반복 시험에서 각각2.946초/11.973초로 관측됐으나 cache/OS 부하의 기여를 단정할 수 없다. Canvas 자체 시간은 전체보다 작다. 새 성능 최적화/엔진 변경 없이 기존 경로의 시간을 계측한 결과이며, 목표24fps를 달성했다는 보고가 아니다.

M006 5분 **23.54fps**와 실제 캐릭터 A를 직접 속도 개선/회귀 비교하지 않는다. 길이·효과·source·초기 cache·실행 시 부하가 다르다. 같은 입력 재시험도 OS load/cache를 통제한 최적화 실험은 아니다.

## 5. 실제 대사 자산 확보

확인된 로컬 후보는 project `775f0fb4-676b-494b-bf66-92bc8912ef33`, topic3445 씬8/9다. `C:/Projects/에어스튜디오/LongformGenerator/output/3445-scene08-09-face-motion-20261203/`의 timeline/audio-matches/face-motion-bindings와 실제 파일을 읽어 **녹음8개·자기 캐릭터 원화2개 SHA 일치**를 확인했다. 화자는 **서진·도겸**이며 예: 서진 “저 사람이에요. 박 노인 몫은 돌아온 사람한테만 준다던.”, 도겸 “내 이름도 저 장부에 있어. 돌아갈 때 확인했어.” 기존 텍스트/화자/시간표에 근거하며 새로운 청취/ASR 품질 승인을 주장하지 않는다.

이 원화·음성은 007R 여성과 다른 인물이다. 서로 바꿔 연결하지 않는다. 현재 자료는 `scene08_09_popup_face_motion/v1`의 기존 popup/AE 좌표 계약이다. 해당 원화/선택 구간의 canonical recording handoff(audio SHA·row_timeline·scene_clocks), source/parent/popup 좌표와 입 3종 PNG 연결·검수 자격을 native 입력으로 확인해야 한다. 기존 custom receipt를 새 native 승인으로 승격하지 않았다. 이번 실제 대사 native 출력은 미실행이며 `asset-readiness.json`에 파일별 해시·화자·구간·부족 항목을 기록했다. 기존 확정 음성/단어/속도/내부 쉼은 보존한다.

## 6. 어린이 만화 자산 확보

기존 알려진 제작 root 7곳을 범위를 정해 다시 조사했다. 같은 원화의 승인된 어린이 만화 source+화자 확인 녹음+준비 patch 묶음을 확보하지 못했다. `comic-book-3197` 이름만으로 어린이 장르/승인을 인정하지 않았고 무협 작품 속 child 검토 JPG를 어린이 작품으로 바꾸어 보고하지 않았다. 제공 여성 MP4도 어린이 작품 승인으로 사용하지 않는다. 전 컴퓨터/원격 저장소에 자산이 전혀 없다는 판정은 아니다.

최소 필요 자산은 ①project/scene·어린이 장르·승인 기준 원화 SHA·고유 화자명 ②기존 확정 녹음·텍스트/화자/실제 발화 구간·audio SHA와 시간 계약 ③같은 원화의 closed/half/open·양눈 PNG ④필요한 표정 mask/z-order·승인 hair 또는 cloth layer/mask/anchor/plate ⑤5–10초의 검수 가능한 native handoff다. 나레이션과 캐릭터 대사를 구분하고 약0.17초 발화 간격은 기존 외부 무음을 계산한 뒤 적용해야 하며 확정 프로젝트를 소급 변경하지 않는다. 새 유료 생성/TTS 없이 준비할 수 있는 자료만 후보로 삼았다. **어린이 실제 native 시험은 미실행**이다.

## 7. 기존 기능 회귀 및 추가 발견

| 이번 실행 | 결과 |
| --- | --- |
| 기존 실패3건 및 관련 Python3파일 | **14/14 PASS**, 수정 전3FAIL/5PASS 근거 보존 |
| 기존 Node184 + 신규 handler6/telemetry·deadline3 | **193/193 PASS**, 최종 변경 후 재검증. 실패/skip0 |
| Python 확대 회귀 | **78 PASS / 35 FAIL**. 기존 native34개는 이 실행에 포함되어 통과. 아래 실패를 면제하지 않음 |
| 웹 production build / 별도 TypeScript typecheck | **둘 다 PASS exit0**. build는 loopback dummy Supabase 환경으로 수행. 기존 Next 설정에 따라 build lint는 skipped; 전체 lint 통과로 주장하지 않음 |
| 실제 영상/오디오/효과/ledger / 같은 A 입력 | **PASS**, 전21,600frame/전AAC decode,89경계,효과 ROI,오디오0sample, A 전체 MP4 SHA 동일 |
| 기존 HTTP409 / STD·PRO / unsupported reject | 관련 Node suite PASS. 실제 운영 권한/모델/DB 변경 없음 |
| 실제 대사 native / 어린이 / 실제 사용자 UI 전체 / 장편 fault 전체 재시험 | **이번 미실행**. 후보 확보/계약 확인과 실제 제작을 구분. 과거 fault/브라우저 자료는 보존하되 새 성공으로 세지 않음 |
| AfterFX/aerender / 유료 API / 신규 TTS | **작업 실행0회** |

재현 로그: `three-failures-before.log`, `three-failures-after.log`, `node-regression-final.log`, `python-regression.log`, `web-build.log`, `typecheck.log`, `long-media-qa.log`, `benchmark-summary.log`, `timing-probe.log`. 현재 실행 과정의 실패/재시도 로그도 삭제하지 않았다.

별도로 넓힌 Python 검사에서는 **113개 중 78 PASS / 35 FAIL**을 실제 확인했다. 실패는 `test_generation_quality_gate.py` **4건**, `test_hermes_worker_stage_gates.py` **31건**이다. 생성 prompt/summary·금융/접미사 오염 판정과 checkpoint/chunk/JSON repair 등 테스트가 기대하는 함수/동작이 현 worker에 없는 문제다. 관련 제품/테스트 파일은 기준 eae6f22b와 LF 정규화 후 동일함을 확인했지만 **그 이유로 허용하지 않는다.** `additional-regression-failures.json`에 35개 이름/오류와 비교 근거를 남겼다.

기존 3건의 최소 수정과는 별개로 대본 생성/교체를 포함한 출시를 차단한다. 운영 policy를 바꾸거나 다수 생성 함수를 임의 이식해 우회하지 않았다. 단계별 계약·현재 활성 경로를 맞추는 별도 CTO 검토 범위가 필요하다. Node 통과를 전체 제품 Python/출시 QA 통과로 표현하지 않는다.

## 8. 남은 출시 차단 조건

1. 추가 발견된 Python35건의 실제 기능/테스트 계약 복구 및 회귀. 기존3건의 로컬 PASS만으로 제품 출시를 허용하지 않음.
2. 실제 사용자 편집기→Worker 제작 흐름과 실제 대사/다중 화자 native output 및 어린이 만화 시험. 승인된 원화/음성 handoff 필요.
3. 실제 캐릭터 눈·입 경계/연기·머리/어깨/복원판의 사용자 시각적 품질 승인. 이전 조건부 기술 사용 허가와 구분.
4. 15분 실제 작품/장시간 연속 실녹음/128MiB PCM 상한과 streaming 설계의 검토. 이번 반복 기술 스케줄과 무음 패딩으로 대체 승인하지 않음.
5. MP4 box 전체 읽기의 파일 크기 비례 메모리와 renderer RAM 추세를 추가 평가하고, 출시 전 보안/장편 fault·취소/사용자 UI 전체 QA의 최종 판정. 과거 M006 근거와 이번 재실행 범위를 구분.

MOTION-007 전체 완료 및 MOTION-008 착수는 보류한다. 운영 활성화를 차단 해결 수단으로 사용하지 않는다.

## 9. 변경 파일·로컬 커밋·검토 자료

제품의 최소 수정: `worker/dashboard_app.py`, `services/hermes_offline_harness.py`, `auth-web/app/api/worker-central/jobs/[jobId]/complete/route.ts`. 기존 설정/권한/토큰/PRO model catalog/production policy/AE 경로는 변경하지 않았다.

재사용 renderer 보완은 `scripts/air_motion_headless.cjs`의 자원 기록/단계 시간/유한 프레임 명령 budget, `scripts/air_motion_chromium.cjs`의 해당 명령 timeout 인자다. 새 그래픽 엔진이나 합성 효과 변경은 없다. 새 검사는 `auth-web/tests/{worker-hermes-chain,air-motion-telemetry}.cjs` 및 기존 Python 테스트2개에 추가했다. 재현 도구는 `scripts/air_motion_007r2_{long_prepare.py,long_plan.cjs,long_worker.py,long_qa.py,timing_probe.py,summarize.py}`다.

- 구현/테스트/재현 도구 로컬 커밋: **`cf1b3a6311da397a37dec953ab53d638fb932bec`**.
- 이 보고서는 후속 문서 커밋으로 보존하며 최종 report HEAD는 `review-artifacts.json`에 기록한다. 자기 SHA를 문서에 순환 삽입하지 않는다.
- 코드15파일과 본 보고서1파일, 총16개가 이번 변경이다. `changed-files.txt` 및 `AIR_MOTION_007R2.diff`에 전체 목록/실제 변경 코드를 제공한다.
- 필요한 로컬 코드 롤백: `git revert cf1b3a6311da397a37dec953ab53d638fb932bec`. 원본과 모든 output/실패 이력은 유지하며 운영 rollback은 없다.

재현 순서는 새 전용 output 폴더에서 long_prepare.py → long_plan.cjs → long_worker.py → long_qa.py, 별도 새 하위 폴더의 timing_probe.py, 최종 summarize.py다. 기존 M006/007R 참조 파일이 필요하며 원본을 덮어쓰지 않는다. Worker helper는 loopback/자기 home만 사용한다. 검토 ZIP에는 완성 입력 bundle·plan·참조 decode 자료·실제 MP4·원시 측정/검증 로그를 함께 제공한다.

검토 자료(모두 `C:/Projects/air-motion-phase1/` 아래):

- `docs/AIR_MOTION_007R2_IMPLEMENTATION_REPORT.md`
- `docs/AIR_MOTION_007R2.diff`
- `output/air-motion-007r2-20261205/benchmarks.json` 및 `additional-regression-failures.json`
- `output/air-motion-007r2-20261205/motion007r2-long-900s.mp4`
- `output/air-motion-007r2-20261205/long-decoded-review.jpg`
- `output/AIR_MOTION_007R2_CTO_REVIEW.zip`

최종 자료 SHA와 report HEAD는 `review-artifacts.json`에 기록한다. 기존 `.diff`/검토 문서/미커밋 작업은 staging 대상에서 제외했다. 이전5종/원본/이전 CTO ZIP의 SHA 보존 근거는 `preservation.json`에 있다. 로컬 main에 reset/checkout/merge를 수행하지 않았다. 필요한 로컬 롤백은 아래 구현 커밋에 대한 `git revert`이며 output/원본/실패 증거는 보존한다. CTO 최종 검토를 기다린다.
