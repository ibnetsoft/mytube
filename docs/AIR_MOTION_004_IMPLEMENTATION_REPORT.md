# AIR Motion MOTION-004 구현 및 검증 보고서

2026-12-04 KST / `ibnetsoft/mytube` / `C:/Projects/air-motion-phase1` / `codex/air-motion-phase1`.

**공통 Canvas에 준비된 GIF PNG·눈·입·표정·상태 원화 전환을 구현하고 실제 AE 독립 MP4로 검증했다. 작품 품질과 성능의 최종 승인은 별도다.** 실제 작품 B/C는 완전한 승인 자산 묶음을 확보하지 못해 미실행이다. 기술 fixture를 실제 무협/어린이 작품 성공으로 계산하지 않았다. MOTION-005 구현, 운영 연결 및 배포는 수행하지 않았다.

## 1. 실제 변경 파일

아래 경로는 작업 루트 기준이다. 기존 감사·003A·003B 보고서와 검토 diff는 보존했다.

| 파일 | 구현 |
|---|---|
| auth-web/lib/airMotionAnimation.ts | prepared ambient/face/state 계약 검증, 정수 frame 선택, 충돌 거부 |
| auth-web/lib/airMotionPreparedAdapter.ts | 기존 GIF manifest·얼굴 준비/검수 receipt·HOLD key·native state sample의 파생 adapter |
| auth-web/lib/airMotionPlan.ts | additive animation, operation/feature 도출, compiler 0.2.0, 0.1.0 비애니메이션 Plan 호환 |
| auth-web/lib/airMotionFrozenAdapter.ts | 기존 freeze/립싱크/표정 검증과 준비 결과 연결 |
| auth-web/lib/airMotionCanvas.ts | source 좌표에서 PNG 합성, 실제 alpha ROI 검증, 제한된 PNG cache |
| scripts/air_motion_headless.cjs | patch 자산 허용목록, 선택 frame 증거, 선택적 2-frame overlap |
| auth-web/tests/air-motion-animation.cjs | 18개 추가 회귀 |
| scripts/air_motion_004_prepare.py | 기존 GIF/음성/PNG를 이용한 기술 fixture 준비. 생성 API/TTS/AE 호출 없음 |
| scripts/air_motion_004_verify.cjs | A·표정·camera·다중 씬 샘플 및 벤치마크 |
| scripts/air_motion_004_additional.cjs | 브라우저 frame/PNG SHA·alpha ROI 검증 및 overlap/10초 시험 |
| scripts/air_motion_004_media.py | 실제 MP4 decode, 얼굴/GIF/state ROI, 음성·box·AE 참조 검증 |
| docs/AIR_MOTION_004_IMPLEMENTATION_REPORT.md | 이 보고서 |

`airMotionClock.ts`, `stdWebMotion.ts`, 기존 AE/Worker 및 운영 policy 코드는 변경하지 않고 재사용했다.

## 2. 기존 기능 재사용 및 실행 구조

`compileFrozenMotionPlan → lipSyncPlan / reviewedLipSyncAssets / freezeFaceMotion / freezeFaceExpressionWindows → preparedAnimation → compileMotionPlan → evaluateMotionFrame → animationFrame → createMotionCanvasRenderer → drawWebMotion / webMotionGeometry`.

- GIF: `stdAmbientLoop.validAmbientLoop`, `ambientFrameIndex`; Python `ambient_loop.prepare_gif`, `prepare_runtime`.
- 음성: 기존 `scene_editor_recording/v1`, 확정 SHA/row_timeline/scene_clocks. 신규 음성 모델 없음.
- 입: `ae_mouth.amplitude_cues`, `editor_face_motion.opacity_keys`의 실제 준비 결과. A의 HOLD key가 이전 AE 준비 결과와 동일함을 확인했다.
- 눈: `stdFaceMotionFreeze` cue/range/source geometry와 `matchingFaceMotionReceipt`.
- 표정: `parseFaceExpressionList`, `freezeFaceExpressionWindows`, `matchingFaceExpressionReceipt` 및 준비 PNG에 이미 들어 있는 alpha mask.
- 상태: `freezeWuxiaScene`가 내부에서 호출하는 `wuxiaSceneFrame`의 state/ambient sample을 재사용한다.
- 시간: 기존 exact global Frame Ledger, FPS 24/1, 최종 48kHz PCM padding.
- 합성: 기존 Canvas/PSD/camera 함수를 사용한다. 새 GIF decoder, PSD parser, Python/CUDA 그래픽 엔진, 립싱크 모델은 없다.

`air_motion_plan/v1`을 대체하지 않고 선택적 `animation`을 추가했다. 새 operation은 `source-patch-animation`, feature는 `source-state-schedule`, `prepared-ambient-png`, `prepared-mouth/blink/expression`이다. compiler는 `air-motion-core/0.2.0`; 기존 0.1.0 비애니메이션 Plan도 canonical 재검증과 기존 planHash 규칙으로 허용한다. 미지원 feature/임의 필드/실행 코드는 거부한다. 페이지에 운영 인증·Worker token·raw project 설정을 넘기지 않는다.

## 3. GIF 및 환경 반복 효과

기존 GIF의 disposal/투명도/프레임 길이는 Pillow 기반 기존 준비 함수가 해석한다. Canvas는 GIF를 직접 디코딩/재생하지 않고 검증된 full-source-size RGBA PNG만 읽는다. 원본 GIF SHA, 원화 SHA, 각 PNG SHA, duration/phase/window/repeat/protected ROI를 연결한다.

Plan에는 URL/저장소 인증을 넣지 않는다. 기존 ambient 계약의 실행 데이터만 추출하고 원문은 provenance SHA로 참조한다. 기존 validator/frame selector에 전달하는 내부 storage 필드는 고정된 비네트워크 placeholder이며 실제 다운로드는 명시된 local asset map만 사용한다. 원화당 최대 4개 loop, 원본의 2~16 PNG/20~2,000ms 조건 및 ROI/protected-region 검증을 유지했다.

역할 `hair/cloth/background/environment` 모두 계약 및 선택 회귀를 통과했다. 이 결과가 실제 머리카락/옷자락의 움직임 품질을 입증하는 것은 아니다. 실제 영상에서는 기존 3색 환경 GIF fixture를 사용했다.

## 4. 눈 깜빡임

left/right PNG와 source SHA/좌표를 함께 묶고 같은 half-open frame window에서 두 눈을 활성화한다. 한쪽 눈이 누락되면 거부한다. A의 지정 창 **[60,64)**에서만 두 눈이 닫히고 64프레임부터 원래 눈으로 돌아왔다.

눈 patch는 원화 좌표의 source composite에 들어간 뒤 camera 변환을 함께 받는다. state가 바뀌면 이전 원화/patch cache 및 composite를 재사용해 잔상을 남기지 않는다. 실제 decoded camera 샘플에서 눈·입 위치 ROI 오류 0을 확인했다.

## 5. 음성 기반 입 모양

closed/half/open 준비 PNG와 기존 opacity HOLD 결과를 사용한다. 화자·행 번호·text·voice ID·대사 start/end·음성 SHA가 서로 맞아야 한다. 입력이 다른 전체 확정 음성을 선택했는데 local recording으로 우회하는 경우도 기존 planner가 거부한다.

준비된 대사 창 안에서만 amplitude pose key를 선택한다. 창 밖/무음/다른 화자의 구간에서는 closed가 기본이다. Node 회귀에서 나레이션이 mouth speech로 연결되는 경우를 거부하고 2명의 화자가 서로 다른 창/기본 닫힌 상태를 갖는 것을 검증했다. 실제 MP4의 화자는 기존 synthetic fixture의 Mina 1명이다. 실제 2명 작품 성공으로 확대 해석하지 않는다.

A에서 open 33프레임, half 43프레임이 실제 검출됐고, 발화 사이 및 종료 후에는 closed였다. 기존 HTTP409 경로는 수정하지 않았고 회귀가 통과했다.

**품질 한계:** amplitude 3포즈는 음소/발음별 입술·혀·치아를 인식하지 않는다. 에너지 threshold와 cadence에 따른 단순 발화 표시이며 정밀 phoneme/viseme lip-sync가 아니다. 새 모델이나 음소 엔진은 만들지 않았다.

## 6. 얼굴 표정

기존 표정 receipt의 source SHA/patch SHA/id/window/state/center를 검증하고, 준비 PNG의 alpha를 원화 좌표에서 합성한다. 작은 입/눈 box와 기존 표정용 큰 mask envelope(최대 원화 폭 .67/높이 .85)를 구분한다. 전체 얼굴 mask의 계약 회귀도 통과했다.

표정/입/눈의 활성 box와 시간 및 동일 인물 표정 구간이 겹치면 보수적으로 거부한다. closed mouth가 쉬는 구간에도 덮을 수 있으므로 그 충돌도 검사한다. PNG를 실제 읽은 후 alpha가 승인 ROI/mask envelope 밖이면 중단한다. 검증되지 않은 복합 mask를 자동으로 중첩하지 않는다.

실제 기술 영상의 표정은 기존 eyelid PNG/alpha를 재사용한 **합성 fixture의 12번 ‘눈감고 사색’ 부분 표정**이며 [78,90) 창이다. 12종의 실제 작품 표정 자산 전체를 제작/검수했다는 뜻이 아니다. 기존 `editor_face_expression` 준비 결과를 받는 adapter가 구현됐고, 실제 작품용 준비 PNG가 없는 표정을 새로 생성하지 않았다.

## 7. 상태별 원화 전환과 프레임 시계

원화/PNG asset ID와 parent 원화 SHA가 일치해야 한다. 각 state frame 구간이 씬의 global ledger 범위를 틈/중복 없이 덮어야 한다. 얼굴 창이 다른 state/video 구간을 침범하면 거부한다. 기존 anatomy hold를 재사용하고 anatomy_required 원화는 source-bound approval도 확인한다.

60초 기술 시험은 12개 씬과 원화 상태 22회 전환을 포함한다. 두 번째 원화는 동일 synthetic 얼굴에 QA header만 바꾼 별도 기술 상태이다. 새로운 무협 동작/실제 작화로 제시하지 않는다. 각 상태의 GIF·눈·표정만 활성화되고 이전 patch가 제거됨을 decoded source/header/얼굴 ROI로 확인했다.

소수 프레임 시작 씬에서 `(globalIndex/24 - authoredSceneStart)`를 GIF phase로 다시 사용하면 frozen native clock과 어긋날 수 있었다. 예: sceneStart=.26, F_start=7, globalIndex=9에서 잘못된 115ms는 GIF 1번, 기존 local frame clock 83.333ms는 0번이다. 이를 **`localFrame = globalIndex - F_start`**, `localMs=localFrame/24*1000`으로 통일했다. cue/state/loop의 기존 frozen scene-frame 의미를 유지하며 씬마다 독립 ceil로 전체 시간을 늘리지 않는다.

위 수정 후 60초를 다시 렌더·decode했다. 최종본은 `motion004-d-ledger.mp4`이다. 최초 `motion004-d.mp4`는 fractional-phase 진단본으로 보존하고 최종 통과 자료에서 제외했다. 재현 값은 `fractional-phase-repro.json`, 단위 회귀는 `fractional scene starts retain frozen GIF frame phase`이다.

PSD 분리 패럴랙스+얼굴 patch, 승인 영상과 원화 patch 충돌, native timeline의 미지원 graphic/transition/cinematic/legacy mouth 실행 조합은 명시적으로 거부한다. 이를 생략한 불완전한 영상을 성공으로 반환하지 않는다. 기존 AE 경로는 보존했다.

## 8. 실제 MP4 샘플 및 작품 시험 상태

모든 경로의 루트는 `C:/Projects/air-motion-phase1/output/air-motion-004-20261204/`이다.

| 시험 | 실제 파일 | 결과 |
|---|---|---|
| A 기존 자산 | motion004-a-current.mp4 | 111 frames / 4.625초, GIF+눈+입+기존 저장 음성 |
| A 초기 측정본 | motion004-a.mp4 | 동일 효과; 초기 성능 측정 증거 |
| 표정 기술 시험 | motion004-expression.mp4 | 111 frames, 기존 eyelid PNG를 이용한 부분 표정 |
| camera 결합 | motion004-camera.mp4 | 111 frames, 실제 pan/zoom 및 동반 patch 이동 |
| 10초 기술 시험 | motion004-10.mp4 | 240 frames, 명시적 최종 visual tail, GIF 지속/표정 포함 |
| D 최종 | motion004-d-ledger.mp4 | 1,440 frames / 60초, 12씬, 지속 GIF·눈·표정·22회 source 전환 |
| 제한 overlap 2 | motion004-a-overlap2.mp4 | 111 frames, 최대 producer 2, 기본 1 방식과 MP4 bytes 동일 |
| B 실제 무협 작품 | 미실행 | 같은 승인 source SHA에 묶인 mouth/eye/hair/environment 전체 묶음 확보 불가 |
| C 실제 어린이 작품 | 미실행 | 승인 원화+2명 화자+blink/expression의 source-bound 준비 묶음 확보 불가 |

기존 로컬 scene44 hair AE 자료, scene38 mouth, 다른 episode의 blink PNG는 확인했다. 서로 다른 source/scene 자료를 섞어 B를 만들지 않았다. 조사 범위와 실제 디렉터리 목록은 `asset-availability.json`에 기록했다. 이는 컴퓨터 전체에 자산이 없다는 단정이 아니다.

확정 음성은 기존 review의 `scene-recording.mp3`를 그대로 사용했다. SHA256 `3a1f3d02c2fa253238c54984979bd25fde49bfb0383cda72bb287fdca12676c6`, 48k decode **220,107 samples**. D의 음성 발화는 처음 약 4.6초이며 뒤는 final-only silence다. 60초 내내 새로운 발화가 있는 작품을 시험한 것으로 계산하지 않는다. GIF/눈/표정/source 움직임은 후반에도 지속한다.

QA fixture의 기존 PNG는 원래 파일을 보존하고 기존 cue box에 맞춘 사본을 만들었다. 수작업 synthetic PNG의 외곽 1px alpha를 계약의 exclusive ROI 안으로 제한한 것으로 새 얼굴/입 그림을 생성하지 않았다. source/음성/원래 시간표를 덮어쓰지 않았고 0.17초 gap을 추가하지 않았다.

## 9. 실제 프레임·음성·MP4 검증

- 최종 통과 MP4 **7개**: 24/1 r_frame_rate=avg_frame_rate, H.264/AAC 1920×1080, 전체 decode 성공.
- 실제 `stts/tfhd/trex/trun` video duration은 timescale 24,000에서 전부 **1,000 ticks**, 0 tick 없음. N=111/240/1,440과 4.625/10/60초 일치.
- 얼굴/GIF/state ROI를 스트리밍 decode하여 전 프레임 검사. 최종 자료 오류 **0**. A open 33/half 43/blink 4; D closed-eye 224, state switch 22, GIF frame counts 469/502/469.
- A의 기존 AE 출력은 110프레임. 겹치는 **110개**의 입/눈/GIF classification 불일치 **0**. 손실 압축 RGB가 완전히 동일하다고 주장하지 않는다. 새 출력의 추가 마지막 CFR frame은 정상이다.
- source PCM 대비 실제 AAC decode의 offset **0 samples**, 전체/마지막 발화 100ms 상관 기준 통과. 원본 음성 SHA 보존. 최종 padding은 마지막에만 있으며 중간 대사/타이밍 변경 없음.
- browser/headless는 0,2,38,41,55,60,63,64,100,110 프레임의 전체 RGBA SHA와 source/pose/geometry/합성 순서 **10/10 일치**. 역방향 seek도 일치. 최종 D도 0/720/1,439의 source/pose/geometry/RGBA **3/3 일치**를 추가 확인했다.
- source/PNG hash 오염 및 실제 alpha ROI 이탈은 browser의 실제 PNG decode에서 거부됐다. 실행 중 외부 Plan 변경도 renderer 소유 snapshot에 영향을 주지 않았다.
- 60초 끝 경계 1,440, 씬별 global 경계 차분 합 1,440, 누적 길이 오차 **0프레임**. 준비 cue는 기존 scene-frame 의미로 투영한다. 이것이 모든 실제 작품의 감성적 대사 타이밍을 검수했다는 뜻은 아니다.

상세: `media-verification.json`, 각 `.ffprobe.json`, `browser-detailed-evidence.json`, `browser-d-evidence.json`, `ledger-media.log`. 초기 D는 명시적 superseded 상태다. 매 프레임 screenshot/PNG 저장이나 영상 재압축을 이용해 제작하지 않았다. Python/PIL은 decode ROI 참조 검사에만 사용하며 제품 그래픽 renderer가 아니다.

## 10. 실제 품질 검토

실제 디코딩한 `decoded-contact-sheet.png` 및 최종 D의 `decoded-additional-contact-sheet.png`를 직접 확인했다. 동일 synthetic 얼굴의 입 3포즈가 구분되고 두 눈이 함께 닫히며 재개된다. patch 이중 눈/입이나 떨어진 위치를 관찰하지 않았다. camera 샘플에서도 얼굴 patch가 원화와 함께 이동했다. source B header와 후반 GIF 색이 실제 출력에서 바뀌며 이전 state 잔상이 남지 않는다.

기술 fixture는 단순 도형 얼굴과 색상 GIF다. 자연스러운 무협 머리카락·옷·아이들의 연기, 복잡한 실제 얼굴 표정·2명 대화 품질을 증명하지 않는다. 실제 작품 B/C 품질 검토는 미실행으로 남긴다. 현 source-bound 준비/실제 render review 절차를 대체하는 제작 승인을 만들지 않았다. fixture receipt/관측은 synthetic QA 근거로만 기록했다.

## 11. 성능 및 제한 overlap 시험

RTX 5060 / driver 610.88 / ANGLE NVIDIA D3D11 / 기존 FFmpeg h264_nvenc. 단위는 모두 실제 측정값이다. 전체 FPS는 bundle/Chrome 시작/최종화를 포함한다. Canvas 시간은 draw 제출 비용이며 GPU 완료 비용이 readback에 포함될 수 있다.

| 최종 비교 | 003B 전체 FPS | 004 전체 FPS | Canvas ms/frame | readback ms/frame | bridge ms/frame | FFmpeg 보고 FPS | 판단 |
|---|---:|---:|---:|---:|---:|---:|---|
| 4.625초 기본 1 | 15.70 | **11.10** | 2.37 | 12.07 | 50.85 | 15.81 | 12 미만, 병목 있음 |
| 4.625초 overlap 2 | — | **13.28** | 3.57 | 11.27 | 49.50 | 19.94 | 조건부 |
| 10초 기본 1 | 19.31 | **15.08** | 1.29 | 10.88 | 43.12 | 18.34 | 조건부 |
| 60초 최종 단독 helper | 22.36 | **21.16** | 1.98 | 9.59 | 34.31 | 21.84 | 조건부 |

초기 연속 측정 A/표정/camera는 8.22/9.03/9.33fps, 최초 D는 15.67fps였다. 전송 대기 및 짧은 영상의 시작 비용이 주 병목이다. 기준 003B와 source/움직임 복잡도 및 측정 harness가 다르고 다른 desktop 부하를 완전히 격리하지 않았다. 특히 최종 D는 별도 helper 프로세스에서 측정했으므로 개선 전부를 phase 수정의 효과로 해석하지 않는다. 24fps 전체 처리 목표는 달성하지 못했다.

| 실행 | CPU 표본: 장치 12 logical 전체 | Node peak MiB | 소유 프로세스 표본 peak MiB | MP4 bytes |
|---|---:|---:|---:|---:|
| A 기본 | 약 18.14% | 256.7 | 1,694.5 | 247,543 |
| A overlap 2 | 약 16.46% | 273.5 | 1,825.6 | 247,543 |
| 10초 | 약 20.46% | 274.9 | 1,986.9 | 356,227 |
| 60초 최종 | 약 17.44% | 168.5 | 1,673.8 | 1,604,411 |

CPU/RAM은 소유 Chrome CDP process 목록+Node/FFmpeg PID의 2초 표본 근사치이며 종료 직전 CPU를 놓칠 수 있다. GPU 500ms 장치 전체 표본은 첫 전체 시험 GPU 9~53%/encoder 0~14%/VRAM 1,920~2,603MiB, 추가 시험 GPU 3~23%/encoder 0~11%/VRAM 1,899~2,439MiB였다. 다른 프로세스와 공유한 수치다. 최종 D 재실행 전용 utilization 표본은 수집하지 않았으며 GPU backend/실제 NVENC encoder/CPU/RAM/처리 FPS는 확인했다. 종료 후 수집된 `ledger-gpu-telemetry.csv`는 유휴 문맥이며 작업 사용량으로 사용하지 않았다.

기본 방식의 server pending 최대 **1**. 선택적 overlap은 이전 upload ACK를 기다리는 동안 다음 draw/readback만 겹친다. 다음 POST는 ACK 후 보내며 producer는 최대 **2**, server는 **1**을 넘지 않는다. 두 방식의 선택 10개 RGBA와 **MP4 전체 bytes/SHA도 동일**하다. 기본값은 1을 유지했다. 전체 프레임 RAM/PNG/압축 중간 영상 적재는 없다. PNG resident cache는 128MiB/32개 제한이며 state가 바뀌면 해제한다. decode 임시 메모리와 Chrome/GPU 메모리는 별도이며 표의 실제 RAM으로 측정했다.

요약 JSON: `benchmark-summary.json`. 원시 자료: `benchmarks.json`, `additional-benchmarks.json`, `ledger-benchmark.json`, 대응 GPU CSV. 새 엔진/새 라이브러리를 추가하지 않았다.

## 12. STD·PRO 및 운영 영향

계정·권한·토큰·PRO 모델·productionEnginePolicy 파일은 변경하지 않았다. `alternative_engines_enabled:false` 유지. 기존 HTTP409 및 전체 음성 충돌 방지, legacy v1, STD·PRO 회귀가 통과했다. 운영 API/queue에 새 renderer를 연결하지 않았다. Worker 설치 교체, 원격 push/merge, 운영 DB 쓰기/배포는 없다. 로컬 main 및 기존 dirty 작업을 변경하지 않았다.

## 13. 성공·실패·미실행 검사

| 검사 | 결과 |
|---|---|
| Node 관련 회귀 | **156/156 PASS**, 기존 138 + 신규 18, 실패/skip 0 |
| Python 관련 회귀 | **20/20 PASS**, GIF duration/disposal/alpha/SHA/native clock 포함 |
| TypeScript typecheck | PASS |
| 웹 production build | PASS; local placeholder 인증/telemetry 비활성 |
| 기존 browser UI | PASS; 기존 assertion 유지, policy 미활성 |
| 실제 저장된 003B Plan 호환 | 4.625/60초 compiler 0.1.0 Plan 2/2 PASS (별도 자료 검증) |
| 실제 최종 MP4 | **7/7 PASS**, CFR/box/full decode/음성/ROI |
| 기존 AE 참조 | 겹치는 110프레임 효과 선택 일치 |
| browser/headless | A 10프레임 + 최종 D 3프레임 RGBA/상태/geometry + reverse PASS |
| alpha/SHA/외부 Plan 변경 방어 | 실제 browser negative 검사 PASS |
| overlap/backpressure | producer≤2/server≤1 및 동일 MP4 bytes PASS |
| 초기 D fractional phase | 결함 재현 후 수정, 새 60초 출력 재검증 PASS. 최초 본은 diagnostic |
| 실제 작품 B / C | 각각 **미실행 1건**. 승인된 동일 source 준비 묶음 확보 불가 |
| AfterFX/aerender / 유료 API / 신규 TTS | 이 작업 호출 **0 / 0 / 0** |

실제 60초 연속 발화·실제 다중 화자 작품·전체 표정 라이브러리·물리적 hair/cloth 품질·다른 OS/GPU·운영 Worker 설치/queue는 이번에 검증한 것으로 계산하지 않는다. fake manifest만으로 성공을 기록하지 않았다. Python 기존 회귀의 JSX 파일 작성은 AE 프로세스 실행이 아니다.

## 14. 남은 문제

- 기본 짧은 sample의 11.10fps 및 24fps 미달. 현재 bridge/readback/시작 비용이 병목이다. overlap 2는 선택적 시험으로 유지했다.
- 실제 승인 작품 B/C와 감정별 full-face PNG 및 충분한 multi-speaker 준비 자산이 필요하다. 이번 기술 fixture의 실제 작품 품질 일반화는 불가하다.
- 분리 PSD/패럴랙스+얼굴 mask, 겹치는 얼굴 patch, native graphic/transition/cinematic/legacy mouth 조합은 명시적으로 거부한다. 기존 AE fallback을 제거하지 않았다. 이 adapter가 기존 전체 AE 기능과 동등하다고 주장하지 않는다.
- 실제 scene_editor/full narration 검증 문맥과 source-bound receipt를 거쳐 Plan을 만들어야 한다. 기술용 compile API/로컬 fixture는 운영 승인/권한 검증을 대신하지 않는다. 운영 연결은 하지 않았다.
- 현 helper PCM은 mono f32le 48kHz, local explicit asset map/Windows Chrome profile이다. 유효 PCM/codec priming/padding/presentation과 최종 silence를 구분하며 원본을 수정하지 않는다.

## 15. MOTION-005 권장 범위

CTO 승인 후 실제 승인 source별 B/C 자산 묶음으로 현 adapter 품질 검증을 먼저 수행한다. PSD 분리 layer의 좌표계와 얼굴 patch의 결합, mask가 겹치는 조합의 실제 source/render compatibility를 검증한다. native graphic/기존 legacy mouth 조합 등 현재 거부하는 feature는 명세와 source-bound 회귀를 갖춘 별도 adapter로 결정한다. 제한된 overlap 2의 장시간·취소·회복 검증과 실제 작품 부하도 후속 범위 후보이며 새 Python/CUDA 엔진으로 자동 전환하지 않는다. **이번에는 MOTION-005 코드를 구현하지 않았다.**

## 16. 로컬 커밋과 검토 자료

- 기준 HEAD `b92e8936dd75a12deafca9a6f3ed091a435c2656` / 이전 구현 `d72ba451`.
- 구현 커밋: **754a267c78b267536c3fefae827136100d2aadc0**. 보고서는 구현 커밋 이후 별도 로컬 문서 커밋으로 저장한다. 보고서 자신의 커밋은 `git log -1 -- docs/AIR_MOTION_004_IMPLEMENTATION_REPORT.md`로 확인한다.
- 전체 diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_004.diff` — `git diff --binary b92e8936 <보고서 포함 HEAD>`의 raw bytes.
- benchmark: `C:/Projects/air-motion-phase1/output/air-motion-004-20261204/benchmark-summary.json`.
- 실제 샘플: 위 8절. 대표 A `motion004-a-current.mp4`, 최종 D **`motion004-d-ledger.mp4`**.
- 원격 main은 작업 중 `82259e851feaa1b19f291d0adc1b816561ad2402`로 진행됐다. 읽기 전용 fetch/merge-tree에서 구현 커밋과의 기계적 충돌은 없었으며 tree `6d2c599b6a4ef98bd73c07a791ec9aeb4e61654e`를 확인했다. 실제 병합은 하지 않았다. 새 shared webtoon editor/cut identity와의 의미상 통합 검증은 향후 승인된 병합 범위에서 수행해야 한다. 기존 로컬 main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`는 그대로다.
- 원본 보고서/기존 미추적 003B/Phase1 diff 및 검토 문서 4개는 포함/수정하지 않는다. 기존 로컬 main과 운영 자산을 정리/삭제하지 않는다.

## 17. 롤백과 종료

승인된 롤백이 필요하면 작업 브랜치 또는 별도 검토 브랜치에서 `git revert 754a267c78b267536c3fefae827136100d2aadc0`로 구현 커밋만 되돌린다. main reset/clean/강제 push를 사용하지 않는다. 보고서/증거/원본 음성·이미지는 보존한다. 운영에 배포하지 않았으므로 운영 rollback 대상은 없다.

MOTION-004 구현과 검토 자료 준비를 마치고 중단한다. CTO의 다음 승인 전까지 MOTION-005·운영 연결·배포를 진행하지 않는다.
