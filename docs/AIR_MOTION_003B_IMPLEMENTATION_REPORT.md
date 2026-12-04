# AIR Motion MOTION-003B 구현 및 검증 보고서

2026-12-04 KST. Repository `ibnetsoft/mytube`, 작업 루트 `C:/Projects/air-motion-phase1`, 브랜치 `codex/air-motion-phase1`.

**판정: 공통 Core와 AE 독립 출력의 로컬 타당성을 입증했다. 성능은 조건부 허용이다. 운영 도입/배포 승인을 의미하지 않는다.** 신규 렌더러/PSD parser/GIF decoder/립싱크 모델은 만들지 않았다. MOTION-004 구현과 운영 연결은 수행하지 않았다.

## 1. 실제 변경 파일

경로는 위 작업 루트 기준이다. 기존 검토 문서 4개는 수정하지 않았다.

| 파일 | 변경 |
|---|---|
| auth-web/lib/airMotionClock.ts | 정수/유리수 global Frame Ledger |
| auth-web/lib/airMotionPlan.ts | air_motion_plan/v1 compiler, integrity validation, frame evaluator |
| auth-web/lib/airMotionFrozenAdapter.ts | 기존 freeze 결과에서 실행 가능한 부분만 파생; 미지원 효과 거부 |
| auth-web/lib/airMotionCanvas.ts | UI 없는 공통 Canvas 실행 경계 |
| auth-web/lib/stdWebMotion.ts | 공유 geometry 계산, global frame 선택, 마지막 CFR duration 및 최종 PCM padding |
| auth-web/lib/stdLipSync.ts | 씬 ON에서 캐릭터 대사의 누락/잘못된 종류 검증 |
| auth-web/lib/stdSceneRecordingContract.ts | speaker 추가 전 v1 시간표 호환 |
| auth-web/lib/stdSceneRecording.ts | 정확한 v2 fingerprint 캐시 재사용; v3 우선 |
| auth-web/tests/air-motion-core.cjs | clock/plan/seek/unsupported/bridge/executable pin 회귀 |
| auth-web/tests/std-scene-recording-lipsync.cjs | horizontal/대사 종류/legacy speaker 회귀 |
| auth-web/tests/std-scene-recording.cjs | legacy 캐시 원본 무변경·재조립 방지·v3 우선 회귀 |
| auth-web/tests/std-web-motion-browser.cjs | 실제 import 규칙 및 비활성 정책/명시적 fixture UI 검증 |
| scripts/air_motion_chromium.cjs | 소유한 headless Chrome의 최소 CDP 실행/종료 |
| scripts/air_motion_headless.cjs | bounded RGBA HTTP bridge → 기존 FFmpeg stdin |
| scripts/air_motion_003b_verify.cjs | 기존 음성/PSD fixture, 브라우저 비교, 3개 길이 벤치마크 및 CPU 재시도 |
| scripts/air_motion_verify_media.py | FFprobe, 실제 ISO BMFF duration, 전체 decode, PCM 동기 검증 |
| docs/AIR_MOTION_003B_IMPLEMENTATION_REPORT.md | 이 보고서 |

## 2. 공통 Motion Plan 구현

`compileMotionPlan()`은 검증한 `air_motion_snapshot/v1`의 파생 실행 계획을 만든다. 기존 제작/음성 계약을 변경하지 않는다. `validateMotionPlan()`은 같은 compiler로 다시 파생하여 canonical JSON 전체를 비교한다. ledger, feature, operation, hash를 임의 변경하면 거부한다.

- schema `air_motion_plan/v1`, compiler `air-motion-core/0.1.0`, sourceSnapshotHash와 planHash.
- projectId, sceneId, cutId, source asset ID/SHA256/종류/원본 크기, patch의 parent ID/SHA256.
- full_project는 projectOrigin `0` 필수. scene_excerpt는 알려진 원본 offset 또는 `null`; 모르는 offset을 0으로 발명하지 않는다. excerpt의 실행 프레임은 로컬 시계이며 전체 프로젝트 배치가 아니다.
- FPS `{numerator:24,denominator:1}`, global ledger, source PCM sample rate/count/hash, 별도 codec 진단.
- composite operation, source_pixels 좌표계, requiredFeatures, aspect 유지 1080p/24/48k profile.
- 임의 코드/JSX/shader/credential 필드는 whitelist 밖이므로 거부한다. 데이터에서 코드를 실행하지 않는다. credential/executable marker도 거부한다. 실행 계획에 URL, 저장소 인증, 사용자 이메일, Worker token을 복사하지 않는다.

`compileFrozenMotionPlan()`은 기존 `freezeMotionCuts`/snapshot의 source/audio identity와 prepared_direction을 사용한다. frozen 원문 전체는 hash 참조 `frozen_motion_snapshot/v1`로만 남기며, 파생 whitelist snapshot hash와 구분한다. 활성 효과·mix·overlay·알 수 없는 frozen 필드는 자동 생략하지 않고 거부한다. 원래의 검증/receipt 절차를 대체하는 승인을 생성하지 않는다.

`scene_editor_recording/v1`, ambient_loop, wuxia timeline, face/expression, PSD 계약의 원본 식별은 sourceContracts의 SHA 참조로 보존할 수 있다. **실행 가능한 adapter는 현재 정지 이미지와 raster PSD camera/depth뿐이다.** 얼굴/GIF/표정/상태 전환을 이 profile이 지원한다고 선언하지 않는다. 활성으로 들어오면 거부한다.

## 3. 기존 코드 재사용

호출: `compileFrozenMotionPlan → compileMotionPlan → createMotionCanvasRenderer.drawFrame(k) → evaluateMotionFrame → drawWebMotion → webMotionGeometry / interpolateMotion / renderAdvancedLayer`.

PSD는 기존 `readWebPsd → ag-psd → applyPsdRasterMask`를 그대로 호출한다. camera/depth 계산을 기존 draw 함수에서 `webMotionGeometry()`로 추출하여 draw와 Core 결과가 공유한다. 새 Python 합성기는 없다. 기존 `stdWebMotionAdvanced`와 AE 제작 경로를 보존했다. Core의 advanced/face 실행 adapter 확대는 별도 단계다.

브라우저는 기존 Mediabunny/WebCodecs, helper는 동일 Canvas 모듈과 기존 imageio-FFmpeg의 h264_nvenc/libx264를 사용한다. 신규 npm/Python 의존성이나 라이선스를 추가하지 않았다. 기존 Playwright/esbuild/Chrome/mediabunny/ag-psd/FFmpeg 및 NumPy/SciPy 시험 환경을 사용했다. raw CDP는 Node 내장 WebSocket으로 제어하며 그래픽 코드를 중복 구현하지 않는다.

## 4. Phase 1 추가 검증

| 항목 | 재현/수정/결과 |
|---|---|
| horizontal의 reviewedLipSyncAssets 생략 | ordinary scene edit이면 horizontal=false. 그 외 씬 요청은 기존 scope guard에서 차단. 검증 우회 성공 경로 없음. 해당 분기는 수정하지 않았고 mouth 누락 시 두 설정 모두 거부하는 회귀 추가 |
| dialogue_kind 누락/오류 | canonical 캐릭터가 있는 행은 기존 shots filter에서 제외될 수 있었음. local ON에서 누락/잘못된 값/모순되는 narration을 명시적으로 거부. 화자 없는 legacy narration은 그대로 허용하며 voice ID만으로 캐릭터를 추론하지 않음 |
| speaker 전 v1 자산 | 기존 비교가 undefined speaker를 거부. 필드가 없으면 exact text/voice/time 검증 + 현재 canonical 캐릭터/입 cue/source 검증을 사용. 필드가 있으면 일치 필수 |
| 구형 캐시 | v2 source fingerprint를 실제 기존 방식 그대로 계산, 다운로드 SHA 확인 후 저장 자산 ID/bytes/시간표를 재사용. 현행 v3가 있으면 우선. 구형 자산을 수정하거나 재등록하지 않음 |
| 전체 확정 음성 | needsSceneRecording의 부재 조건 및 전체 narration identity 경로 유지. stale audio ID/전체 음성 충돌을 local 음성으로 우회하지 못함 |
| 얼굴/video 충돌 | 기존 HTTP 409 API 테스트 유지·통과. source ID/SHA/얼굴 좌표 충돌 차단을 제거하지 않음 |

## 5. Frame Ledger와 시험

기존 `services/ffmpeg_slideshow_service.py::native_sequence_frame_counts()`의 **누적 절대 경계 ceil 후 차분** 알고리즘과 기존 Python 회귀를 재사용했다. TS 구현은 BigInt decimal/rational로 계산하여 JSON float의 반복 합산을 피한다. 네이티브 Python 함수 자체는 변경하지 않았다.

`F_i=ceil(fps*T_i)`, 각 구간 `[F_i,F_(i+1))`. 마지막 경계는 PCM sample/rate, 승인된 scene clock, 명시적 visual tail 중 가장 늦은 시각을 덮는다. 0프레임 구간은 합성이 전에 명시적으로 거부한다. 48kHz/24fps에서 1프레임=2,000 samples. 최종 출력용 버퍼에만 pad하며 중간 대사, 원본 MP3, 자막/voice anchor는 바꾸지 않는다. 0.17초 gap을 새로 넣지 않았다.

| 입력 | global frame count | 독립 ceil의 잘못된 결과 |
|---|---:|---:|
| 0.26초 × 4 | 25, counts [7,6,6,6] | 28 |
| × 100 | 624 | 700 |
| × 129 | 805 | 903 |
| × 10,000 | 62,400 | 70,000 |

44.1k/48k sample 경계, 정확한 1/24 및 그 전후 decimal, 0/음수/비유효 시간, excerpt/full origin, random seek/reverse, 파생 ledger 변조와 미지원 operation을 검증했다.

## 6. fractional tail 해결 증거

기존 `video.add(t,min(1/fps,duration-t))`를 global ledger의 N개 프레임 및 **매번 `video.add(frame/fps,1/fps)`**로 변경했다. 씬 선택도 global frame boundary로 한다. muxer는 기존 Mediabunny 그대로다.

- 승인 scene clock: 4.597551020408165초 → **111 frames / 4.625초**.
- 기존 MP3 coded metadata: 202,752 samples @44.1k = 176×1,152 samples. 이것을 유효 PCM 길이라고 간주하지 않았다.
- 기존 master를 FFmpeg로 실제 48k decode: **220,107 samples / 4.5855625초**.
- 48k 출력 ledger: 222,000 samples, 끝 pad 1,893 samples / 39.4375ms.
- 기존 review의 Chrome MP3 decode 220,106 samples와 FFmpeg의 1 sample 차이는 구분한다. 이번 브라우저/Worker 비교에는 동일 검증 PCM을 사용했다.
- MP3 skip, AAC priming/padding, presentation 길이는 source PCM과 별도다. 원본에서 이미 처리한 codec skip을 대사마다 다시 빼지 않았다.

## 7. 실제 MP4 경로

최종 검증 자산 폴더:

`C:/Projects/air-motion-phase1/output/air-motion-003b-verified-20261204/`

- `browser-fractional-tail-111frames.mp4`
- `headless-nvenc-4.625s.mp4`
- `headless-nvenc-10s.mp4`
- `headless-nvenc-60s.mp4`
- `headless-cpu-fallback-4.625s.mp4`

합성 자산은 기존 ag-psd로 만든 640×360 3-layer PSD, 출력은 1920×1080. 음성은 기존 review의 `scene-recording.mp3`를 재사용했다. 신규 TTS/AI 호출은 없다. 10/60초는 승인 clock 이후 명시적 시험 visual tail로 마지막 화면과 최종 무음을 유지하는 부하 fixture다. 긴 대사·다수 씬·GIF/얼굴 효과의 실전 성능을 대표하지 않는다.

원본 MP3 SHA256: `3a1f3d02c2fa253238c54984979bd25fde49bfb0383cda72bb287fdca12676c6`. 실행기는 원본 음성, PCM, 이미지/PSD bytes의 SHA를 각각 확인한다. 실제 helper PCM profile은 mono f32le/48kHz이다. stereo/다중 음원 실행 adapter는 이번 타당성 profile 밖이다.

## 8. FFprobe / MP4 box / 음성 검증

5개 파일 모두 H.264/AAC, 1920×1080, r_frame_rate=avg_frame_rate=24/1, 전체 decode 성공.

| 출력 | video frames / seconds | 실제 video sample duration | audio presentation |
|---|---|---|---|
| Browser | 111 / 4.625 | timescale 24, 전부 1 tick | 4.629333초 |
| NVENC 짧은 샘플 | 111 / 4.625 | timescale 24,000, 전부 1,000 ticks | 4.625초 |
| NVENC 10초 | 240 / 10 | 동일 | 10초 |
| NVENC 60초 | 1,440 / 60 | 동일 | 60초 |
| libx264 | 111 / 4.625 | 동일 | 4.625초 |

`stts`와 fragmented `tfhd/trex/trun`을 직접 읽어 sample 수/길이를 확인했다. FFprobe가 추정한 packet duration에만 의존하지 않았다. 0 tick 및 1프레임과 다른 video sample은 없다.

Browser의 AAC presentation은 codec tail로 video보다 208 samples / 약 4.33ms 길다. 유효 PCM을 더 길게 말한 것으로 간주하지 않는다. 모든 샘플에서 source PCM과 측정 offset **0 samples**, 전체 상관 >0.9999, 마지막 발화 100ms 상관 >0.9999였다. 마지막 발화가 보존되고 A/V 끝 차이는 1프레임 이내다. `media-verification.json`에 exact 수치/SHA/full decode/box 결과를 기록했다.

## 9. 브라우저 / headless 비교와 안전한 bridge

동일 Plan, 0/55/110 프레임에서 전체 RGBA SHA256 **3/3 일치**. source, cut, pose, geometry, 합성 순서 상태도 일치한다. 브라우저 reverse 110/55/0 재생 결과 역시 동일하다. 이는 선택 프레임 검증이며 모든 프레임의 브라우저 간 화소 비교를 했다는 뜻은 아니다. `browser-evidence.json`, `benchmarks.json` 참조.

공통 renderer는 실행 시 Plan snapshot을 소유하며 UI 수정과 분리한다. 자산은 hash 검증 후 기존 PSD/image loader로 읽고 한 번에 현재 artwork만 유지한다. 지원하지 않는 PSD layer target도 거부한다.

bridge는 raw RGBA POST → 길이/순서 확인 → FFmpeg stdin write/drain → ACK 순서다. producer가 ACK를 기다리므로 관측 maxPendingFrames=1, client/server의 현재 frame buffer만 유지한다. 압축 중간 영상, base64 frame, 프레임별 PNG, 전 프레임 RAM 적재, 녹화/MediaRecorder/screenshot frame loop가 없다.

127.0.0.1 ephemeral port, 작업별 192-bit nonce, 정확한 Host/Origin/path, 명시된 asset map, strict CSP를 사용한다. 외부 fetch/CSP, 잘못된 nonce/Origin/asset/sequence/byte length 차단을 실제 확인했다. Plan에는 코드 실행 경로가 없으며 encoder는 설치된 imageio-FFmpeg로 pin하고 codec/장치 번호도 제한한다. Chrome은 새 전용 profile/context로 실행하고 종료/정리한다. 운영 인증/Worker token을 전달하지 않는다.

## 10. RTX 5060 벤치마크

NVIDIA GeForce RTX 5060, driver 610.88, VRAM 8,151MiB, 기존 FFmpeg 7.1. Chromium graphics: `ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 ... Direct3D11 ... D3D11)`. 실제 파일 encoder metadata는 `h264_nvenc`이다. AE를 호출하지 않는다.

| 길이 | frames | Canvas 제출 FPS | readback ms/frame | bridge MB/s | FFmpeg 보고 FPS | 전체 FPS | 판정 |
|---|---:|---:|---:|---:|---:|---:|---|
| 4.625초 | 111 | 1,337.35 | 10.331 | 223.35 | 21.22 | **15.70** | 조건부 |
| 10초 | 240 | 2,216.07 | 9.772 | 241.78 | 22.73 | **19.31** | 조건부 |
| 60초 | 1,440 | 5,130.03 | 9.688 | 245.80 | 22.97 | **22.36** | 조건부 |

전체 FPS에는 bundle/Chrome 시작/자원 표본/최종화가 포함된다. frame loop만은 20.74/22.45/22.92fps. Canvas 수치는 CPU draw 제출 시간이며 GPU 작업 완료 비용은 getImageData에 포함될 수 있다. FFmpeg 보고 FPS도 입력 대기를 포함한 관측값이고 encoder 단독 한계 벤치마크가 아니다. 동일 GPU를 쓰는 다른 데스크톱 프로세스와 완전히 격리한 측정은 아니다.

| 길이 | Node peak MiB | 소유 프로세스 표본 peak MiB | CPU 표본: 1-core / 12 logical 전체 |
|---|---:|---:|---|
| 4.625초 | 380.1 | 2,017.1 | 약 259.4% / 21.62% |
| 10초 | 367.8 | 2,566.1 | 약 254.1% / 21.17% |
| 60초 | 382.9 | 2,746.3 | 약 277.2% / 23.10% |

CPU/RAM은 전용 Chrome의 CDP process 목록 + Node/FFmpeg PID를 2초 간격으로 Get-Process 표본화한 근삿값이다. 종료된 프로세스의 마지막 CPU 구간을 놓칠 수 있다. `process.cpuUsage` 원시값도 저장했다. GPU 500ms 표본은 전체 장치 사용량: GPU 1~27%, encoder 0~13%, VRAM 1,501~2,105MiB. 작업 단독 GPU 사용량으로 해석하지 않는다. 실패 시험과 CPU 재시도도 GPU 표본 범위에 포함된다.

최종 MP4 크기는 172,010 / 234,393 / 791,201 bytes, CPU 샘플 131,518 bytes. 초기 증거/log 포함 검증 폴더는 약 2.5MiB였으며 로그/후속 검사에 따라 늘어난다. 프레임 중간 디스크 사용은 0; 별도 재사용 PCM은 880,428 bytes, PSD 37,154 bytes이다.

## 11. 실패와 CPU fallback

검증용으로 NVENC 장치 9999를 지정해 실제 encoder 초기화 실패를 유발했다. stderr `No capable devices found`, `Could not open encoder before EOF`를 기록했다. 이는 GPU 부재가 아니라 의도한 음성/자산 보존 복구 시험이다. 부분 출력은 helper가 정리했다.

같은 Plan/source/PCM을 **명시적으로 libx264로 재실행**하여 111프레임 MP4와 같은 3개 RGBA hash를 얻었다. 전체 16.03fps, FFmpeg 보고 20.99fps, CPU/RAM 표본 약 20.89% / 2,175.8MiB. 자동으로 다른 그래픽 엔진을 선택하지 않는다. 상세 root cause는 `cpu-fallback.json`의 stderr/encoderFailure와 원시 resource 표본에 있다.

초기 Playwright **프레임 요청 관찰** 경로는 1.78fps였고, URL predicate를 좁혀도 CDP 본문 복사 비용이 남았다. 해당 실패/병목 증거는 `output/air-motion-003b-20261204`, `...-optimized-20261204`, `...-direct-20261204`, `...-binary-20261204` 및 대응 run log에 보존했다. 시험 소유 프로세스 트리만 종료했다. 최종 helper는 Network/Fetch domain을 켜지 않는 최소 CDP로 제어하며 frame은 직접 HTTP로만 전달한다. 기존 사용자 브라우저/AE는 조작하지 않았다.

## 12. 기존 브라우저 시험 정비

test transpiler에 `esModuleInterop:true`를 추가하여 제품 빌드와 맞췄다. CJS next/dynamic stub에도 `__esModule:true`를 지정했다. 변경 후 확인된 이전 label/닫힌 details 상호작용을 현재 실제 UI에 맞춰 검증했다. assertion은 삭제하거나 무조건 성공시키지 않았다.

disk의 `productionEnginePolicy.json`은 계속 `alternative_engines_enabled:false`. 먼저 실제 비활성 UI를 검사한 뒤, 시험 메모리 안에서만 별도 enabled fixture bundle을 올려 기존 선택/복귀 assertion을 실행한다. PSD mask/stack/layer motion, advanced rig/mesh 저장, 16:9/9:16 MP4, 취소, lazy asset 해제, mock upload/review 및 providerCalls=0 검사를 통과했다. 실제 운영 업로드/queue 등록이 아니다.

## 13. STD·PRO 영향

STD/PRO 계정 회귀를 포함한 기존 권한/토큰/정책/모델 시험을 통과했다. 정책·PRO 설정·인증 파일은 변경하지 않았다. 제품에서 달라진 부분은 씬 저장 음성의 모호한 캐릭터 종류 거부/legacy 캐시 호환 및 기존 브라우저 CFR 끝 처리다. 전체 확정 음성 경로와 HTTP409 정책은 유지된다. 새 Core/helper는 운영 라우트·queue·Worker 설치에 연결하지 않았다. 기존 AE/EffectCraft/FilmCraft 기능과 렌더러를 제거하지 않았다.

## 14. 성공·실패·미실행 결과

| 최종 검사 | 결과 |
|---|---|
| Node 관련 회귀 | **138/138 PASS**, 실패/skip 0. 기존 122 + Phase1 추가 4 + Core/bridge/pin 12 |
| Python 관련 회귀 | **20/20 PASS**, 실패 0 |
| 추가 cache/Core 최종 검사 | 4/4 및 12/12 PASS; 중복 실행이므로 138에 더하지 않음 |
| TypeScript typecheck | PASS |
| Next production build | PASS; loopback placeholder 인증으로 수행, telemetry 비활성 |
| 기존 browser UI script | PASS; 3개 완료 assertion 그룹, assertion 삭제 없음 |
| MP4 파일 검사 | **5/5 PASS**, 전체 decode 및 실제 box/PCM 검증 |
| Browser/headless pixels/state | 선택 프레임 3/3 PASS; reverse 일치 |
| bridge backpressure/security | PASS; peak pending 1, 잘못된 요청과 외부 fetch 거부 |
| NVENC 실패 주입 | 예상 실패 **1**, CPU 재시도 PASS. 정상 검사의 실패로 숨기지 않음 |
| AfterFX/aerender 실행 / 유료 API / 신규 TTS | 이 작업에서 **0 / 0 / 0**. 새 실행 경로는 local Chrome/FFmpeg 및 로컬 시험만 사용 |

초기 browser loader/UI 기대값 오류와 전송 병목/중간 중단은 11·12절과 로그에 기록했다. 최종 검사에서 unresolved failure는 없다. 운영 queue/실프로젝트 대량 합성/원격 Worker 배포/얼굴·GIF adapter 출력/다른 OS·GPU는 이번 범위에서 실행하지 않았으며 성공으로 계산하지 않는다.

증거는 검증 폴더의 `node-tests.log`, `python-tests.log`, `core-final-test.log`, `cache-final-test.log`, `typecheck.log`, `build.log`, `browser-ui-tests.log`, `media-verification.json`, 각 `.ffprobe.json`, `browser-evidence.json`, `benchmarks.json`, `gpu-telemetry.csv`, `cpu-fallback.json`, `source-preservation.json`에 있다. 일부 추가 검사 log는 이전 `...-final-20261204` 폴더에 남아 있다.

## 15. 남은 문제 및 병목

24fps 전체 목표에는 미달한다. 1080p RGBA는 약 199MB/s@24fps이며 현재 단일 ACK 경로에서 readback 약 9.7ms와 bridge 약 34ms가 직렬로 더해진다. 시작 비용은 짧은 샘플에 특히 크다. GPU encode 성공만으로 전체 렌더링이 GPU에서 완료됐다고 해석할 수 없다.

3-layer의 낮은 복잡도와 긴 마지막 hold에 유리한 fixture다. 실제 PSD 대형 레이어, 지속 camera motion, face/GIF 동시 합성 및 많은 컷에서 재측정해야 한다. 현재 profile은 mono PCM/기존 Chrome/Windows와 explicit local asset map에 제한된다. helper의 2초 자원 표본 수집 자체도 측정 비용을 포함한다. 운영 수준의 scheduler/cancel/recovery/배포 안전성 검증을 대신하지 않는다.

## 16. MOTION-004 권장 범위

승인 후 기존 ambient/GIF 시간표, source-SHA-bound mouth/eye/expression cue, patch parent/좌표와 state selection의 **adapter**를 공통 Frame Evaluator에 연결한다. 기존 구현/receipt를 재사용하고 새 decoder/model을 중복 개발하지 않는다. camera와 patch가 같은 transform을 따르는 실제 pixel 회귀가 먼저다.

동시에 pending 상한 2 안의 readback/전송 overlap 등 현재 bridge 병목 개선을 별도 측정하되, Python/CUDA 엔진으로 자동 전환하지 않는다. 실제 프로젝트의 clock·최종 발화·STD/PRO/409 회귀, 긴 다중 씬 렌더, 지원 feature 명세를 갖춘 뒤 운영 Worker 연결 범위를 CTO가 결정한다. 이번 작업에서는 이를 구현하지 않았다.

## 17. 로컬 커밋 및 브랜치 안전성

- 시작 HEAD: `e88a67ca2724062a4568139861808011f49dc3fc`.
- 구현 커밋: **d72ba4510cc1e9ac7c487c6f8e44afb69303aa9c**. 이 보고서는 해당 구현을 검토한 후 별도 로컬 문서 커밋으로 저장한다. 문서 자신의 SHA는 `git log -1 -- docs/AIR_MOTION_003B_IMPLEMENTATION_REPORT.md`로 조회한다.
- 기준 `50d4716b763d35333bee0f20d155ccb4e8324348` 포함. 브랜치 유지. 원격 push/merge/rebase/reset/배포/DB 변경/운영 queue 등록/Worker 설치 교체 없음.
- 원격 main 재확인: `c71d41062dc1742e14d01482e9c2d66bcff6b141`. 구현 커밋과의 read-only merge-tree 결과는 **exit 0, tree `8afe4a1b314a89373122ba762a09333d9231970a`**. 충돌 없음이 의미상 호환성 승인이나 운영 병합 승인은 아니다.
- 원격 4개 변경(archive, 기존 scene editor fields, draggable source-bound bubble, positioning 가독성)은 새 Core와 직접 파일 충돌하지 않는다. 실제 merge 시 scene recording/face receipt/source/editor timing에 대한 회귀를 다시 수행해야 한다.
- 기존 로컬 main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`는 변경하지 않았다. 마지막 관측 dirty 상태: 수정 86 / 삭제 711 / 미추적 403. 이전 자료의 402와 달라진 외부 미추적 항목을 삭제/정리하지 않았다. 제품 코드와 문서 변경은 phase1 worktree에 한정했으며 별도 소유 Chrome profile을 정리했다.
- 구현 커밋에서 재실행한 read-only merge-tree도 exit 1로 같은 10개 충돌을 확인했다. 기존 로컬 main의 예상 충돌 10개는 std/page.tsx, std-subtitle-page-persistence.cjs, std-voice-dialog-browser.cjs, codex_content_runner.py, local_media_dashboard.py, local_media_status.html, motion_automation_worker.py, script_worker_store.py, speech_bubbles.py, wuxia_generation_gate.py. UI/editor·worker·자산/검토·역할 캐시의 독립 변경 및 일부 줄바꿈 차이이며 기존 003A 문서의 상세 원인 분석을 보존했다. 임의 해결/병합하지 않았다.

기존 검토 문서 보존 SHA256:

| 파일 | SHA256 |
|---|---|
| AIR_MOTION_ENGINE_AUDIT.md | 60882ea3e67b8c634eaaef09dc18754d6a840f6cbffeab8b904b8704004bb5e7 |
| AIR_MOTION_PHASE1_REVIEW.md | 938b42a239b950777e3d034632fad20a2b3c4d406cb168dd05d107a7717d44d4 |
| AIR_MOTION_PHASE1.diff | 3fad3e3f26031404cdb989ac28b385e36a7120a179f158e1f78eb4e81ea677e7 |
| AIR_MOTION_RENDERER_INTEGRATION_PLAN.md | f18299a5d90bb7ce652e2a2be5e61714c12c51bc54cb38b66894fdaa4ddd5815 |

기존 미추적 review/diff/plan 문서 3개는 이번 커밋에 포함하지 않는다.

## 18. 롤백

CTO가 롤백을 승인하면 **이 작업 브랜치 또는 별도 검토 브랜치에서** `git revert d72ba4510cc1e9ac7c487c6f8e44afb69303aa9c`로 구현 커밋만 되돌릴 수 있다. reset/clean/원본 main 강제 변경을 사용하지 않는다. 후속 보고서 커밋은 기록으로 남겨도 된다. 원본 MP3/기존 review 자료/신규 샘플은 별도 보존되어 있으며 제품 소스 revert로 삭제되지 않는다. 운영에 배포하지 않았으므로 운영 롤백은 필요하지 않다.

MOTION-003B 작업을 마친 뒤 CTO 검토를 기다린다.
