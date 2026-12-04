# MOTION-007R · 실제 캐릭터 로컬 제작 시험 보고서

브랜치 `codex/air-motion-phase1` · 기준 `fb2ce05565c8d4a96762836f0081d060e259174f`

**기존 AIR Motion Core·AIR Worker로 실제 캐릭터 MP4 5종을 제작하고 검증했다.** 모두 10초, 1920×1080, 24fps CFR, 240frame, H.264 NVENC + AAC다. 사용자 확인상 원음에는 대사가 없으므로 **입 3포즈 전환 시험이며 실제 대사 립싱크 성공이 아니다.** 로컬 기술 시험 사용 허가 범위를 유지하고 작품 품질·운영 자산 승인으로 올리지 않았다. MOTION-007 전체 완료 판정도 보류한다.

최종 파일은 반드시 아래 **`final/`** 경로를 사용한다. 상위 폴더의 최초 출력과 실패/보완 이력은 보존했다.

## 1. 실제 MP4 5종

공통 절대 폴더: `C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/`

| 시험 | 최종 파일 | 실제 내용 | bytes |
| --- | --- | --- | --- |
| A | `motion007r-A-blink.mp4` | 양눈 동시 감김, 5frame × 5회; 입 닫힘 | 1,394,868 |
| B | `motion007r-B-three-poses.mp4` | closed/half/open 기술 시간표, 각각96/72/72frame | 1,402,492 |
| C | `motion007r-C-hair.mp4` | 승인 머리 mask/고정점, 2초 주기, 최대1.5 source pixel | 1,395,318 |
| D | `motion007r-D-shoulder.mp4` | 승인 어깨 옷감 mask/고정점, 2초 주기, 최대1.5 source pixel | 1,375,753 |
| E | `motion007r-E-combined.mp4` | 원화·눈·입·머리·어깨·기존 오디오와 공통 카메라 이동 | 7,808,653 |

원본 정지 원화는 1280×720이다. 기존 canvas-1080p24 profile에서1.5배로 출력했으며 원본보다 세부 묘사가 늘었다고 주장하지 않는다. E는 공통 source camera의 scale1.00→1.02, x0.500→0.503을 사용했다. 다른 시험은 경계 확인을 위해 고정 카메라다. 화면 밖 옷자락/신체를 생성하거나 추정하지 않았다.

## 2. 자산 검증과 복원판 보완

원본 MP4 SHA `47e0f201d30e889a53a3c46d98518e70201e0bd80be0ebe58332f205f8a0ac0e`, 승인된 기준 원화 SHA `4a556d8c4f71eafd5197eb15159568458cc54aa0c333ce70181121d495303975`를 유지했다. 원본 MP4, 기존27개 후보 파일, 원래 stereo WAV를 덮어쓰지 않았다.

- 기준48frame/2초에 실제 mouth48/12/0frame, 두 눈78frame/3.25초 patch를 연결했다. 입은 측정된 국소 중심 이동 closed(0,0), half(-1,13.5), open(-1.5,0)pixel, 눈은 저장된 얼굴 등록 affine(ECC 약0.9994)을 사용한다. 원영상 전체 카메라/시점 변형을 일반적으로 복원한 것은 아니다. 정합한 국소 patch를 동일 source 좌표에 합성하고 E의 출력 카메라는 공통 transform을 적용한다.
- 입·눈 full-canvas RGBA의 alpha가 지정 ROI 안에 있고 서로 겹치지 않는다. 승인 mask PNG/추출 patch의 실제 bytes/SHA를 보존했다. renderer용 mask는 동일 흑백 값이 alpha인 RGBA 파생본으로 준비했다. alpha를 두 번 적용하지 않는다.
- Core polygon은 승인 mask의 pixel 중심을 포함하는 경계상자로 지정했다. 실제 가동 alpha는 승인된 PNG와 동일하며 경계상자 전체를 새 가동 영역으로 칠하지 않았다.
- mask와 얼굴·손·책 보호 영역의 겹침0, 4pixel 확장한 보수적 이동 영역도 보호 영역과 겹침0이다. Core의 source/mask/SHA/보호 bbox/swept-envelope/rest 재구성 검증도 실제 렌더에서 통과했다.
- 머리 root(453,355), 옷감 root(818,570)pixel. root radius0.014×720=10.08pixel. source geometry에서0–240frame의 고정점 위치가 정확히 유지됨을 검사했다.
- 세 종류 복원판(hair-only/cloth-only/both)에 해당 원래 region layer를 정지 합성하면 기준 원화와 pixel 차이0이다. 움직이지 않는 영역/보호 영역의 원화 pixel은 바뀌지 않았다.

### 실제 시각 결함 발견과 수정

최초 영상은 codec/Canvas 일치 검사를 통과했지만 **움직이는 머리 안쪽 경계에 밝은 벽 색 틈**이 보였다. `decoded-regions-review.jpg`, `visual-finding-revision1.json`과 최초 C 영상의 SHA/파일을 보존했다. 자동 비교가 같은 renderer 결함을 공유할 수 있다는 점을 실제 사례로 기록한다.

원인은 부분 머리 cutout의 전체 하부를 벽 색으로 채운 복원판이었다. 최종 보완에서는 **내부 경계는 인접한 실제 머리 pixel을 연장**하고, 원래 바깥 윤곽의2.5pixel 노출 띠만 같은 원화의 벽 pixel을 사용했다. 어깨는 기존 옷감의 색 평면을 국소 추정해 diffusion의 검은 번짐/중복 주름을 줄였다. 새 유료 생성/추가 포즈/새 그래픽 엔진은 사용하지 않았다.

별도 의미 검사는 원래 어두운 머리 실루엣 안쪽6pixel 이상의1,846개 probe에서 밝은 벽색 노출을 찾는다. **최초 C는81frame에서 검출, 한 frame 최대24pixel → 최종 C/E 각240frame 모두0**이다. 최종 디코딩 contact sheet에서도 그 밝은 틈이 제거된 것을 확인했다. 이 수정은 로컬 시험 결함 보완이며 가려진 원래 머리/벽의 실제 정답을 복원했다는 뜻은 아니다.

`visual-finding-resolution.json`, `hair-gap-negative-control.json`, `final/decoded-regions-review.jpg`, `final/plate-repair-review.jpg` 참조.

## 3. 원본 오디오 확인

사용자 직접 확인: **“대사 없음 — 호흡·효과음만 있음.”** 임의 대사·이름·화자별 시간표를 만들지 않았다. 로컬 Whisper/VAD에서도 유효 대사 구간을 얻지 못했다.

기존 캐시 CLAP를 CPU/offline로 사용한 상대 소리 분류는 다음과 같다. 이는 사람의 청취나 보정된 확률을 대체하지 않는다.

| 원본 구간 | 기술 분석/사용자 확인에 따른 구분 |
| --- | --- |
| 전체 | 사용자 확인상 대사 없음, 호흡·효과음. 음악 근거는 확인되지 않음 |
| 0–2초 | 종이 마찰/접촉음 계열이 높은 상대 점수 |
| 2–4초 | 정적/룸톤에 가까운 낮은 소리; 디지털 무음과 구분 |
| 4–6초 | 작은 룸톤/배경 잡음 계열 |
| 6–8초 | 호흡/룸톤 계열 |
| 8–10초 | 작은 룸톤/정적 계열 |

`audio-review.json`, `audio-classification.json`에 측정과 사용자 확인을 분리해 기록했다. Codex가 독립적인 사람의 청취 검수를 수행했다고 보고하지 않는다.

**원본 stereo** `final/assets/original-audio-stereo48k.wav`는48kHz/481,280samples(10.026667초)를 전부 보존했다. 현재 Core/Worker 입력은 mono f32le이므로 **시험 파생본** `test-mixed-audio-10s-mono48k.wav/.f32le`는 원영상 구간0–10초의480,000samples다. 나머지26.667ms는 원본에 남기고 파생본에서 제외했으며 숨긴 편집이 아니다. mono 변환은 stereo 공간 정보 보존 검증이 아니다. gain을 저장 음성에 적용하거나 단어/속도/발화 간격을 변경하지 않았다.

격리 fixture는 Core의 기존 `final_narration` PCM master 컨테이너를 재사용한다. 이는 이 소리를 확정 나레이션이나 `scene_editor_recording/v1` 대사로 승인했다는 뜻이 아니다. 실제 scene recording 계약을 꾸미지 않았다.

**B/E 입 전환은1초 단위의 명시적 pose chart다.** 기존 expression patch 표시 operation으로 세 입 PNG를 시간별로 선택했다. 실제 mouth operation의 audio/speaker/dialogue 검증은 그대로 보존하며 가짜 speech row를 넣지 않았다. 혼합 오디오의 음량으로 입을 구동하지 않는다. 실제 대사 립싱크 성공/화자 일치 검증은 이번 결과에 포함하지 않는다.

## 4. 기존 코드 재사용과 실행 경로

`airMotionPlan.compileMotionPlan/validateMotionPlan` → 기존 `job_store.submit_job/claim_next_job` → `render_worker.process_one_job` → `air_motion_native.execute` → `air_motion_worker.cjs` → `air_motion_headless.runRender` → 공통 `airMotionCanvas/createLayerComposer/regionPoint/warpCanvas/drawWebMotion` → FFmpeg NVENC → 기존 MP4 verifier → LocalCopyUploadAdapter → 완료/receipt.

기존 Worker의 격리 home/SQLite와 loopback 설정만 사용했다. 운영 DB/queue나 원격 storage를 사용하지 않았다. `qualification:technical_fixture`와 별도 CTO local-test authorization을 기록했다. 이를 production/reviewed-package 승인으로 바꾸지 않았다. 기존 AE queue/render_video를 재해석하지 않았고 제품 Core/Worker/API/정책 코드는 수정하지 않았다.

추가한 재현/검사 도구7개:

- `scripts/air_motion_007r_prepare.py`
- `scripts/air_motion_007r_plan.cjs`
- `scripts/air_motion_007r_worker.py`
- `scripts/air_motion_007r_browser_qa.cjs`
- `scripts/air_motion_007r_media_qa.py`
- `scripts/air_motion_007r_hair_gap.py`
- `scripts/air_motion_007r_geometry_qa.cjs`

준비→Plan→Worker→browser QA→MP4 ROI QA→hair gap negative control→geometry QA 순서로 실행한다. 새 준비는 새 output 경로에만 쓰며 같은 프로젝트의 최초 출력/실패 경로를 보존한다.

## 5. 자동 검사와 실제 시각 검토

| 검사 | 결과와 실제 범위 |
| --- | --- |
| 실제 최종 MP4 전체 decode | **5×240=1,200frame PASS**, Worker FFprobe-count 및 별도 실제 픽셀 decode |
| 24fps CFR / MP4 box | 1920×1080, 240frame, video timescale24000, 모든 sample1000tick, 각10초 |
| 오디오 동기화 | 시험 mono 파생본 기준 오프셋0sample, AAC 상관0.999362, 마지막 비언어 소리 tail 상관0.998187. 원본 stereo 전체와 동일하다는 의미 아님 |
| 입 3포즈 / 눈 상태 | 모든 최종 frame에서 불일치0. B/E closed96/half72/open72, A/E 양눈 닫힘25frame |
| browser / owned headless | 각 영상0/120/239frame의 RGBA SHA 및 frame state 완전 일치. 모든 frame 전체 RGBA 비교를 했다고 확대하지 않음 |
| 실제 디코드와 Canvas ROI | 매 frame의 bounded ROI grid 비교, worst-frame ROI 평균 오차 최대1.6771/255. 전 frame 원시 RGBA를 RAM/디스크에 쌓지 않음 |
| 머리/어깨 실제 움직임 | C hair gain0.996/correlation0.998, D cloth gain0.956/correlation0.987, E hair0.989/0.997·cloth0.971/0.983. 정지 사진을 움직임 성공으로 세지 않음 |
| 고정점/보호 영역 | 각 region241개 시각의 root geometry 정확히 고정. cheek/jaw/hand/book 및 root ROI에서 Canvas와 같은 카메라의 정지 원화 차이0. 실제 MP4에는 codec 오차가 있으므로 모든 디코드 pixel이0차이라고 주장하지 않음 |
| 반복 경계 | 내부2/4/6/8초 region tip 좌표 일치, source 시작/종료rest 일치. 디코딩 loop 경계 인접 ROI screening <2/255. E 카메라 전체를 영상 처음으로 반복하는 무한 루프 시험은 아님 |
| 독립 머리 틈 negative control | 최초 결함 검출, 최종 C/E 밝은 내부 틈0 |
| 관련 Node 회귀 / Python Worker 회귀 | **46/46 PASS / 14/14 PASS**. 기존184/34 전체를 새로 실행한 결과 아님 |
| source/patch/mask/원음 보존 | 기존 hash 일치, 새 버전만 생성 |

시각 검토에서는 최종 `decoded-faces-review.jpg`, `decoded-regions-review.jpg`, E의 실제 전체 frame25/48과 asset review board를 표시해 보았다. 입 주변/눈 상태/턱·손·책·목선, 머리 내부 틈 보완을 확인했다. **전 frame 자동 검사와 선택한 실제 frame 시각 검토를 구분한다.** 전체 실시간 재생의 주관적 자연스러움/작품 최종 품질 승인은 사용자·CTO 검토 대상이다.

`media-qa.json`, `geometry-qa.json`, `browser-evidence.json`, `hair-gap-negative-control.json`이 수치 근거다. 최초 자동 PASS를 최종 품질 PASS로 간주하지 않았고 실제 발견한 머리 틈을 보완한 뒤 재출력했다. 도구의 Windows UTF-8 읽기 오류 및 준비 함수 label 이름 충돌은 수정 후 재실행했고 최초 실패 경로/로그를 보존했다. 제품 코드 결함을 숨긴 것이 아니다.

## 6. 성능과 제한

| 최종 시험 | render block FPS | frame loop FPS | Worker 경과(업로드까지, 초) |
| --- | --- | --- | --- |
| A | 10.96 | 14.56 | 45.64 |
| B | 14.30 | 18.26 | 28.72 |
| C | 15.82 | 19.51 | 22.88 |
| D | 16.61 | 20.17 | 21.18 |
| E | 16.28 | 19.71 | 21.07 |

24fps는 **출력 규격**이며 위 값은 실제 처리 속도다. 목표24fps 이상을 달성하지 않았다. A는12fps 미만이다. A Canvas0.445초/readback3.343초/bridge 대기16.021초/Chromium ready2.408초로 bridge/backpressure·초기화/종료 비용이 합성 계산보다 컸고 Worker 검증13.607초도 관측됐다. 단계는 겹치므로 더해 total로 해석하지 않는다. OS 부하를 통제한 원인 실험은 아니며 단일 관측을 자산/엔진 성능 회귀 원인으로 단정하지 않는다. 추후 승인된 범위에서 동일 입력의 cold-start/bridge/검증 시간을 분리 측정해야 한다. 새 최적화 엔진이나 품질/해상도 하향으로 보정하지 않았다.

실제 encoder는 모두h264_nvenc, producer 최대2frame/receiver pending1frame. owned working set 표본 최고 약1.48–1.95GiB, Node RSS 약210–247MiB. GPU/VRAM 원시 표본은 benchmarks.json에 있으며 장치 전체 값이라 이 작업만의 VRAM으로 단정하지 않는다. 10초 시험으로 장편 안정성을 승인하지 않는다.

## 7. 사용자 시각 검토 필요 사항

1. B/E의 입 피부 경계·아랫입술/턱 그림자·이중 윤곽, A/E의 양눈 감김/재개와 눈 경계 잔상.
2. C/E의 묶은 머리 끝 미세 움직임과 보완된 내부 경계. 가려진 부위는 주변 pixel 연장으로 준비했으므로 일반적인 큰 이동/다른 시점에 승인된 복원판이 아님.
3. D/E의 어깨 주름/몸 경계와 움직임 강도. 최대1.5 source pixel의 작은 시험이며 실제 옷자락이나 큰 신체 동작 시험 아님.
4. 2초 주기/끝 구간의 부드러움, E 카메라 이동에서 캐릭터 인상 유지. 명시적1초 입 pose chart의 기계적 전환을 자연 발화 품질로 평가하지 않음.
5. 원음의 호흡·효과음 보존과 시험 mono 출력의 감상 품질. stereo master는 별도 유지.

하나의 자산 검토 이미지: `C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/source-assets-review.jpg`.

## 8. 미완료 상태를 유지한 범위

다음 기존 실패3건을 수정/면제/성공으로 바꾸지 않았다: `test_dashboard_offline_harness_endpoint_reports_pass`(P2), `test_jobs_endpoint_includes_running_autopilot_internal_step`(P2), `test_central_hermes_chain_preserves_scoped_generation_controls`(P1). 기존 보고서/근거 유지.

**어린이 만화 시험, 15분 장편 시험, 실제 사용자 편집기→운영 전 제작 전체 흐름, 전체 출시 QA는 미완료**다. 이번 새 실제 캐릭터 영상5종은 허가된 local 기술 시험이다. MOTION-007 전체 완료/95%/작품 품질/운영 승인으로 올리지 않는다. MOTION-008은 착수하지 않았다.

## 9. 산출물·커밋·롤백

- 구현/재현 도구 커밋: `e857fdc381c09fa054780aa5326af47b96864cb2`. 보고서 후속 HEAD는 review-artifacts.json 및 완료 응답에 기록한다.
- 보고서: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007R_IMPLEMENTATION_REPORT.md`.
- 전체 binary diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_007R.diff` (fb2ce055→보고서 HEAD).
- 실제 MP4·한 장 검토 이미지·최종 QA·원시 benchmark/요약·입력 ZIP·receipt: `C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/`.
- 원음 분류/사용자 확인·최초 결함/보완 증거: 그 상위 폴더.
- CTO ZIP: `C:/Projects/air-motion-phase1/output/AIR_MOTION_007R_CTO_REVIEW.zip`.

운영 rollback은 없다. 승인된 로컬 도구 롤백은 `git revert e857fdc381c09fa054780aa5326af47b96864cb2`로 수행하고 보고서·원본·모든 시험 출력/실패 증거는 보존한다. main reset/강제 push/임의 merge를 사용하지 않는다.

원래 main·기존 미커밋 작업·이전 검토 ZIP을 보존했다. 유료 AI API/신규 TTS/AfterFX·aerender/운영 DB·queue·policy/원격 push·merge/배포/Worker 설치 교체는 수행하지 않았다. 시험과 검증을 마치고 CTO 검토를 기다린다.
