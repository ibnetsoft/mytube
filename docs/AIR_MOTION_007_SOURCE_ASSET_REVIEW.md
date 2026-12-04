# MOTION-007 · 제공 MP4 추출 자산 승인 검토

2026-12-04 KST · 기준 HEAD `48e78f91372a5914b77137c5a2a231c387f24558`

사용자의 재개 지시에 따라 기존 MP4에서 기준 원화/입/눈/음성 트랙을 실제 추출하고 머리·옷감 mask와 복원판 초안을 준비했다. **모든 새 후보는 pending_user_review/approved:false다.** 새 native 결과 영상이나 MOTION-007 정식 완료를 보고하는 단계가 아니다.

## 실제 검토 이미지

공통 폴더: `C:/Projects/air-motion-phase1/output/air-motion-007-source-prep-20261204/candidates/`

| 항목 | 실제 파일 및 근거 |
| --- | --- |
| 기준 원화 | `source-artwork.png` · 원본 48frame/2.000초, 1280×720 원래 크기 |
| 입 3포즈·양눈 닫힘 비교 | `face-poses-review.jpg` · 실제 합성 PNG의 얼굴 crop |
| 입 | `mouth-closed.png`, `mouth-half.png`, `mouth-open.png` · 원본 48/12/0frame. 실제 입 픽셀의 중심 정렬만 적용; 새 입/치아를 그리지 않음 |
| 눈 | `eye-left-closed.png`, `eye-right-closed.png` · 같은 78frame/3.250초에서 두 눈 동시 추출. 기존 눈 위치에 등록 정합한 영역만 합성 |
| 영역 mask 위치 | `region-mask-overlay.jpg` · 분홍=머리 끝 일부, 초록=어깨 옷감, 노랑=제안 고정점 |
| 실제 mask / 복원판 비교 | `masks-and-plate-review.jpg` · mask의 흰색 픽셀만 가동 후보 |
| 원본 크기 mask/layer | `hair-mask.png`, `cloth-mask.png`, `hair-layer.png`, `cloth-layer.png` |
| 보호 영역 | `protected-face-hand-book.png` · 얼굴·손·책과 region mask 겹침 0pixel |
| 복원판 초안 | `clean-plate-draft.png` · local OpenCV Telea radius3, mask 내부만 처리. 가려지지 않은 단독 그림에서는 번짐/선 단절이 보여 **확정 복원판으로 사용하지 않음** |

각 face patch는 1280×720 RGBA PNG이며 지정 ROI 밖 alpha=0이다. 입과 눈 alpha는 겹치지 않는다. 닫힌 입을 얹은 rest 이미지는 기준 원화와 실제 pixel 차이 0이다. 기준 원화 자체를 변형하거나 덮어쓰지 않았다. 다른 프레임의 patch 정합/자연스러움은 사용자 검토 및 실제 합성 시험이 필요하다.

## 음성 추출과 확인 한계

원본: `C:/Users/kimse/Downloads/gemini_generated_video_94afa9eb.mp4`.
SHA256 `47e0f201d30e889a53a3c46d98518e70201e0bd80be0ebe58332f205f8a0ac0e` 유지.

- `original-audio-stereo48k.wav`: 원래 혼합 오디오를 그대로 디코딩한 48kHz stereo PCM.
- `original-audio-mono48k.f32le`: 같은 오디오의 기존 renderer용 48kHz mono float32 후보. 481,280samples / 10.026667초. 대사/속도/쉼/타이밍 편집 없음.
- 기존 캐시에 있던 faster-whisper-small과 Silero VAD를 **offline/local_files_only**로 사용했다. 자동 언어 판별은 불확실하고 유효한 대사를 얻지 못했다. 분석용 gain 12배/한국어 고정 검사에서도 VAD 발화 구간과 transcript가 비어 있다. gain은 인식 입력 배열에만 적용했으며 저장 원본/후보 녹음은 바꾸지 않았다.
- 이 결과만으로 인간이 들을 수 있는 음성의 부재를 확정하지 않는다. 원본 오디오를 직접 확인할 수 있게 제공한다. 검증된 대사/화자/발화 clock은 없으며 임의 문장·이름·scene_editor_recording/v1 계약을 만들지 않았다.

## 이번 승인 대상과 재개 순서

1. 위 **기준 원화와 눈·입 패치**를 로컬 시험에 사용할지 확인한다.
2. 표시한 **머리 끝 일부와 어깨 옷감 mask/고정점**을 확인한다. 옷자락은 화면 밖이므로 어깨 옷감 움직임을 옷자락 검증으로 보고하지 않는다. 제안 이동 폭은 최대1.5px이며 움직임 실행/anchor 고정 검증은 별도다.
3. 복원판은 가려지는 영역의 초안으로 남긴다. 실제 region 렌더에 연결하기 전 노출 경계/원래 선을 보완·검수해야 한다. 기존 `prepare_layers` 차단을 바꾸거나 승인 receipt를 꾸미지 않았다.
4. 대사 립싱크 시험에는 실제 들리는 확정 대사/화자 확인이 필요하다. 이 파일이 대사 없는 영상이면 기존 대사 녹음이 별도로 필요하며 새 TTS를 호출하지 않는다. 나레이션/효과음을 화자의 발화로 간주해 입을 움직이지 않는다.

## 실행 및 보존

`scripts/air_motion_007_source_assets.py SOURCE OUTPUT --analysis FRAME_ANALYSIS_JSON`으로 후보를 재현한다. 도구는 원본 SHA와 output 범위를 확인하고 새 폴더만 생성한다. 새 그래픽 엔진이나 GIF/PSD decoder를 개발하지 않았다. 실제 worker admission/등록/렌더/원격 쓰기는 수행하지 않았다.

별도 분석 폴더 `C:/Projects/air-motion-phase1/output/air-motion-007-source-prep-20261204/`에 frame-analysis.json, transcript-local-unconfirmed.json, audio-analysis-unconfirmed.json, verification.json과 원본 추출 provenance를 보존한다. 240frame는 순차 분석했으며 모든 프레임 RGBA를 RAM/디스크에 적재하지 않았다. 표시용 face thumbnail만 만든 진단 contact sheet는 완성 영상이 아니다.

유료 API/신규 TTS/AfterFX·aerender/운영 DB·queue·policy/배포/원격 push·merge/Worker 설치 교체는 모두 수행하지 않았다. 기존 main·미커밋 작업 및 이전 검토 ZIP은 보존한다.

검토 패키지: `C:/Projects/air-motion-phase1/output/AIR_MOTION_007_SOURCE_ASSETS_20261204.zip`.

**현재 상태: 로컬 추출 자산 준비 및 승인 검토 대기. MOTION-007 전체 출시 QA 완료가 아님.**
