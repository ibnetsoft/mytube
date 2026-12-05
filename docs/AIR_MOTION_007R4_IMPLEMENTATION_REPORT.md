# MOTION-007R4 실제 작품 기술·시각 검증 보고서

2026-12-05 KST · `C:/Projects/air-motion-phase1` · `codex/air-motion-phase1`

R3C 제품 수정 **`8639d5aa5d60945003203c7e501236e8c154aede`**, R4 준비/검증 변경 **`979583a10f71b74e94f916b2a9bd53cf75565985`**.

## 1. 판정

**부분 검증 완료이며 R4 전체 완료 후보는 아니다.** 기존 무협 영상 5종을 실제 디코딩해 검증했고, 확인된 서진·도겸 저장 대사로 AE 없이 실제 native MP4를 제작했다. 반열림 patch의 겹친 윤곽에 대해 로컬 보완 후보를 만들고 별도 MP4로 검증했다. 어린이 만화 자산 묶음과 STD 실제 웹 UI는 보류 상태이고, 사용자 시각·청취 승인도 받지 않았다. 정식 출시 및 MOTION-008은 승인하지 않는다.

## 2. 기존 무협 MP4 5종 검증

원본 폴더 `output/air-motion-007r-20261204/final/`의 다음 다섯 파일을 보존했다.

- A `motion007r-A-blink.mp4`: 양눈 깜빡임.
- B `motion007r-B-three-poses.mp4`: 명시적인 입 3포즈 순서 시험이며 대사 립싱크 아님.
- C `motion007r-C-hair.mp4`: 기존 승인 시험 mask의 부분 머리카락 움직임.
- D `motion007r-D-shoulder.mp4`: 화면 안의 어깨 옷감 움직임.
- E `motion007r-E-combined.mp4`: 입/눈/머리/어깨 및 기존 작은 카메라 이동.

5종 각각 1920×1080·24fps CFR·240프레임/10초, 총 **1,200프레임을 실제 재디코딩**했다. 기존 Canvas 표본의 mouth/eye/region/root/cheek/jaw/hand/book ROI와 비교해 포즈 오류 0, ROI fidelity 검사를 통과했다. 머리·옷 움직임 상관과 반복 경계를 확인했다. 전체 프레임을 사람이 실시간 재생해 시각 승인한 결과는 아니다.

별도의 밝은 틈 negative control은 과거 C의 결함을 검출하고, 최종 C/E의 어두운 머리카락 내부 probe에서 밝은 틈 0픽셀을 확인했다. 카메라가 움직이는 E는 각 프레임 camera/fit을 반영해 source 좌표를 매핑한다. 고정 anchor의 Core 회귀도 통과했다. 이 검사는 검사 영역 바깥의 모든 시각 결함이 없다는 보증은 아니다.

실제 열린 파일: 기존·새 `decoded-faces-review.jpg`, `decoded-regions-review.jpg`, E frame168, source-assets-review 및 plate-repair-review. 샘플에서 입/눈의 뚜렷한 이중 윤곽이나 얼굴·어깨·보호 신체 부위의 새 변형은 확인되지 않았다. 복원판 단독에는 삭제 영역이 보이지만 실제 moving layer 아래 합성된 출력과 구분했다. 화면 밖 옷자락을 만들지 않았다.

새 검수 파일은 `output/air-motion-007r4-20261205/character-review/`에만 쓴다. 이전 5종 MP4·원화·patch·mask·복원판을 덮어쓰지 않았다. 이 자산의 기존 승인은 로컬 기술 시험용이며 작품/운영 승인으로 승격하지 않았다.

## 3. 실제 대사·화자·원화 확보

기존 로컬 프로젝트 **`775f0fb4-676b-494b-bf66-92bc8912ef33`**, topic **3445**, 씬8의 실제 저장 대사를 사용했다. 자료 위치:

`C:/Projects/에어스튜디오/LongformGenerator/output/3445-scene08-09-face-motion-20261203/`

| 화자 | 기존 저장 대사 | 원본 파일 | SHA256 |
|---|---|---|---|
| 서진 | 저 사람이에요. 박 노인 몫은 돌아온 사람한테만 준다던. | `audio-8-0.mp3` | `31bf7935b080a5ec1dbe9fc6dffb75b0df2f1dc963495dd57cb055885045b90c` |
| 도겸 | 내 이름도 저 장부에 있어. 돌아갈 때 확인했어. | `audio-8-1.mp3` | `3f699faa877ca031c6680d89f4ec26bafadd47bf0209f762fcb368b0ee868873` |

기존 audio-matches/exact-audio-assets/project 자료의 text·화자·실제 voice ID·asset ID·SHA를 대조했다. 서진과 도겸은 서로 다른 저장 voice다. 원본 씬 전후 대사는 앞 “알겠어요.”, 뒤 “그럼 모른 척은 못 하겠네요.”이며, 시험의 목적은 장부 대화 속 두 화자의 기존 음성과 입 움직임 경계 확인이다. 새 대사·TTS를 만들지 않았다.

원화는 기존 씬8 패널 atlas다. SHA:

`3f2d8ac2d0799bf4428ec8945ce69139175b72919cc5837411099fa645057afb`

기존 source-bound receipt 및 실제 로컬 PNG와 SHA가 일치한다. `lipSyncPlan`이 선택하는 기존 virtual panel source ID를 그대로 사용했다. 단순 DB image ID로 강제 대체하지 않았다. 새 원화·배경·인물·구도 또는 시점을 생성하지 않았다. 여성 캐릭터의 호흡/효과음 MP4를 이 대사에 연결하지 않았다.

## 4. 씬 녹음 및 Motion Plan 연결

로컬 시험 복사본에 `scene_editor_recording/v1`의 `row_timeline`, `scene_clocks`, 실제 파생 WAV/PCM SHA를 구성하고 **기존 `validateSceneRecording`과 `lipSyncPlan`을 실제 실행**했다. 같은 프로젝트/원화/화자·voice·대사/씬 범위 연결을 확인했다. 확인된 원본 snapshot에는 전체 확정 audio URL/ID/active audio asset이 없으며, `needsSceneRecording`도 true인지 먼저 검증했다. 전체 음성 충돌을 씬 음성으로 우회하지 않았다.

충돌 full narration ID를 추가하면 거부, 잘못된 화자를 timeline와 저장 metadata 양쪽에 넣어도 거부되는 negative check를 수행했다. Core의 canonical validation 및 source-parent SHA 검사를 유지했다. 기존 로컬 승인 이미지와 PNG를 실제 번들에 넣었다. 운영 DB/queue/저장소에 등록하지 않았다.

기존 `ae_mouth.amplitude_cues`를 재사용해 각 화자의 실제 저장 음성과 대사 구간 안에서만 closed/half/open HOLD key를 만든다. 다른 화자의 발화와 무음에는 닫힌 입이다. 새 음소 인식이나 립싱크 모델은 없다. 이 3포즈 방식은 음소·발음과 정밀하게 일치하는 품질을 보장하지 않는다.

시간은 48kHz PCM으로 계산했다. 원본의 외부 무음만 별도 파생 시험에서 단축하고, 유지한 발화/내부 쉼의 PCM이 원본 decode 구간과 bit 단위로 일치함을 재검사했다. 원본 MP3 및 확정 프로젝트의 대사/시간표는 바꾸지 않았다. 두 발화 사이에는 기존 외부 무음을 포함하여 **8,000 samples = 0.166667초**를 배치했다. 발화 시작·끝은 10ms RMS 창의 에너지 추정이며 실제 청취/음소 경계 확정과 구분한다. 발화 말미의 미세한 청감은 사용자 확인 대상이다.

전체 출력은 **406,000 PCM samples / 203프레임 / 8.458333초**다. Core의 기존 rational time 형식 `{numerator:"203",denominator:"24"}`를 사용해 부동소수점 ceil로 1프레임이 늘어나는 QA 입력 오류를 해결했다. Core clock을 느슨하게 바꾸거나 새 clock을 만들지 않았다.

## 5. 실제 MP4 2종

| 버전 | 파일 | 결과 |
|---|---|---|
| 기존 반열림 재사용 | `output/air-motion-007r4-20261205/dialogue/scene8-saved-dialogue-native-24fps.mp4` | 실제 saved dialogue·기존 3포즈 출력 |
| 반열림 보완 후보 | `output/air-motion-007r4-20261205/dialogue-half-repair/scene8-saved-dialogue-native-24fps.mp4` | 동일 음성/타이밍/source, 보완된 half PNG를 실제 출력 |

둘 다 기존 AIR Worker·공통 Motion Core·Headless Chromium·FFmpeg/NVENC를 실행했다. Plan/manifest 생성만으로 성공 처리하지 않았다. 실제 Worker status COMPLETED, native result receipt, MP4 파일, 전체 decode 및 mouth ROI 검사가 있다. 운영 작업 완료 또는 사용자 웹 제출 완료를 뜻하지 않는다.

이 시험은 씬 excerpt용 로컬 Core 입력이다. 녹음/립싱크 계약과 source 선택은 실제 공통 검증을 재사용하지만, 인증된 웹 편집기→서버→실계정 Worker E2E 제출을 실행한 결과는 아니다.

## 6. 실제 시각 결함과 보완 후보

새 대사 시험에서 기존 half 포즈는 닫힌 입과 열린 입의 55% opacity 혼합 결과라 입술 윤곽이 겹쳐 보였다. 도겸의 half에서 특히 관찰됐다. 기존 receipt가 있다고 새 영상의 품질을 자동 승인하지 않았다.

원본을 보존하고 같은 reviewed open 픽셀의 입 사각형 안에 한 번의 단조 수직 remap을 적용한 **기술 시험 후보**를 별도 폴더에 만들었다. 두 포즈를 반투명 중첩하지 않고, 사각형 경계 픽셀은 원본과 동일하게 유지하며 새 전체 얼굴을 생성하지 않았다. Core/AE 기능을 바꾸지 않았고 Python/CUDA 그래픽 엔진·AI 모델을 개발하지 않았다. 새 후보를 기존 approval로 승인하지 않았다.

실제 후보 PNG와 decoded contact sheet를 열어 비교했다. 보완 후보에서는 이전의 겹친 입술 윤곽이 줄어든 것으로 관찰되지만, 자연스러움과 적정한 half 형태는 사용자 시각 검토 대상이다. 원본/후보의 JPEG와 MP4를 제공하고 로컬 기술 시험 채택 여부를 요청했다. **응답/승인 대기 상태**이며 운영 asset으로 등록하지 않았다.

- 원본 비교: `dialogue/dialogue-patch-review.jpg`
- 보완 후보: `dialogue-half-repair/dialogue-patch-review.jpg`
- 실제 출력 표본: `dialogue-half-repair/decoded-dialogue-review.jpg`
- 경계 픽셀 검사: `dialogue-half-repair/repair-edge-checks.json`

## 7. 프레임·음성·화자 검증

두 버전 각각 **203프레임 전체 decode**, 1920×1080, 24/1 CFR, video/audio presentation 8.458333초, MP4 video sample count203·duration tick1000을 확인했다. AAC raw padding을 발화나 누적 오프셋으로 계산하지 않았다. 음성 오프셋은 **0 samples**, 원본 파생 PCM과 AAC decode 상관은 약 **0.99998**, 말미 상관 약 **0.99994**다.

각 프레임의 실제 decoded mouth ROI를 3포즈 PNG와 비교했다. 원본/보완 후보 모두 서진·도겸 pose mismatch0, 발화 범위 밖 nonclosed0이다. 후보의 최대 ROI MAE는 서진 약2.753, 도겸 약2.304로 검사 기준5 미만이다. 서진은 closed126/half60/open17, 도겸은 closed138/half53/open12프레임이다. 듣는 인물의 입을 다른 화자의 음량으로 움직이지 않는다.

별도의 브라우저 Canvas에서도 후보의 Worker encode 전 표본 frame0/101/202 SHA가 일치했다. 이는 세 표본의 byte 일치이며 전 프레임 byte 일치라고 표현하지 않는다. 모든 요청은 소유 fixture로 처리했고 실제 STD 서버/로그인 검증을 대체하지 않는다.

## 8. 성능 및 자원

| 계측 | 기존 half 버전 | 보완 후보 |
|---|---:|---:|
| Worker 전체 시간 | 21.021초 | 23.139초 |
| 검증 포함 처리 FPS | 9.66 | 8.77 |
| renderer 계측 FPS | 15.36 | 15.98 |
| Canvas 누적 | 0.554초 | 0.679초 |
| RGBA readback | 2.111초 | 2.406초 |
| bridge | 9.003초 | 9.789초 |
| Worker 검증 | 4.432초 | 5.605초 |
| Node RSS peak | 약209MiB | 약209MiB |
| 소유 process working set peak | 약2.16GiB | 약2.05GiB |
| producer peak / max pending | 2 / 1 | 2 / 1 |

짧은 작업의 전체 FPS는 12 미만이며 성능 목표 달성을 주장하지 않는다. bridge가 주요 비용이고 초기화·Plan 검증·최종 검증 비용이 추가된다. 포함 관계가 있는 계측 구간은 단순 합산하지 않는다. 이 실험의 OS 부하·cache·동시 QA 조건을 통제하지 않았으므로 이전 5분/15분 FPS와 직접 비교하거나 보완으로 성능이 개선/악화됐다고 단정하지 않는다. 신규 성능 엔진/해상도 저하/무제한 overlap은 없다.

`benchmark-summary.json`과 각 Worker scratch의 `render-result.json`, `worker-metrics.json`에 CPU/GPU/VRAM 표본·시간·실제 encoder·bytes·SHA를 보존했다. GPU/VRAM CSV는 장치 전체 값으로 타 프로세스 영향이 있어 작업 전용 VRAM 측정이라고 하지 않는다. CPU fallback 및 실제 취소는 R3C의 별도 로컬 회귀에서 통과했다.

## 9. 어린이 만화와 실제 UI

기존 R2의 제한된 로컬 7개 root 조사 및 현재 명명 후보를 재확인했다. `comic-book-3197`의 manifest 제목은 “마을에서 쫓겨난 며느리가 십 년 뒤 들고 온 보따리”이고 파일명만으로 어린이 장르/승인 원화/동일 원화 patch가 확인되지 않는다. 이 자료를 임의로 어린이 작품으로 재분류하지 않았다. 승인된 어린이 source+saved speech+준비 얼굴 patch 묶음은 이번 조사에서 확보하지 못했다. 사용자에게 해당 로컬 폴더를 요청했고 다른 작업은 계속 수행했다. **어린이 실제 native 영상은 미실행**이다.

최소 필요 자료: 프로젝트/씬 ID·어린이 장르·승인 원화 SHA, 실제 저장 음성·텍스트·고유 화자·voice·시간표, 같은 원화의 closed/half/open·양눈 PNG와 검수, 선택된 표정/머리/옷/mask/anchor/source 계약이다. 기술 fixture나 무협 두 화자를 어린이 성공으로 바꾸지 않는다. `children-readiness.json` 참조.

STD 실제 웹 UI는 기존 승인 명령의 일반 실행 요청이 자동 승인 검토에서 거절되어 **미실행**이다. 구체 원인 UNKNOWN, 우회 없음. R3C 보고서에 정확한 명령/폴더/포트/env 이름 및 결과가 있다. Worker offline UI는 통과했지만 STD 성공으로 계산하지 않는다.

## 10. 연출·품질 기록 및 장편 보존

공통 연출/씬 완성/음향 지침과 실제 source·전후 대사를 확인했다. 해당 기술 시험의 열 가지 연출 선택/미적용 이유, 관찰 파일, 실제 시각 판단과 수치 검사 한계는 `quality-notes.json`에 기록했다. 주어진 검증 범위를 작품 한 씬의 완성 제작으로 확대하지 않았다. 의미 없는 새 숏/효과/음향을 추가하지 않았다.

기존 15분 기술 MP4는 SHA **`f1c5649b4f2b1f7e61d21e484ca8272564ba7732059d0951138e05c00b5211f3`**, 447,503,875bytes로 보존했다. 1920×1080·24fps·21,600프레임 및 기존 전체 decode/0샘플 offset/순수22.74fps 기술 결과를 유지한다. 이를 이번에 다시 실행했다고 하거나 15분 실제 연속 대사 립싱크로 기록하지 않는다.

## 11. 변경 파일과 회귀

R4는 Core/renderer 제품 코드를 변경하지 않았다. 실제 준비/검증 도구 7개를 변경했다.

- `scripts/air_motion_007r_media_qa.py`, `air_motion_007r_hair_gap.py`: 원본 폴더와 별도 검수 output 지정.
- `air_motion_007r4_dialogue_prepare.py`: 기존 source/음성/receipt 검증, local PCM excerpt·기존 patch 배치·버전 half 보완.
- `air_motion_007r4_dialogue_plan.cjs`: 기존 녹음/lipSyncPlan 검증·negative checks·canonical Core.
- `air_motion_007r4_dialogue_worker.py`: 기존 Worker의 실제 로컬 번들/receipt/MP4.
- `air_motion_007r4_dialogue_qa.py`: 전체 decode·화자/포즈/휴지·retained PCM·출력 규격.
- `air_motion_007r4_dialogue_browser.cjs`: 별도 Canvas/Worker 표본 SHA 비교.

실제 관찰과 보완 후보의 적용 범위·한계는 기존 `docs/DIRECTING_FEEDBACK.md`에도 추가 기록했다. 자동 정책 활성화나 작품 승인으로 취급하지 않는다.

제품 두 곳 및 회귀 결과는 R3C 보고서 참조: 전체 Python2,184/164/7, 필수34·기존35 PASS, Node 고유268 PASS, typecheck/build PASS, NVENC/CPU fallback/실제 취소 PASS. QA 초기에 old helper 메서드명과 안전한 browser crypto origin/유리수 time 입력 오류가 있었고 수정 후 실제 검사로 재확인했다. 이를 제품 성공으로 숨기지 않았다. 유료 API/TTS/After Effects 실행은 0회다.

## 12. 남은 차단·승인·롤백

R4 전체 완료 후보 조건 중 어린이 만화 실검증과 STD 실제 UI가 충족되지 않았다. 실제 무협·대사 보완 후보의 사용자 시각·청취 검토도 필요하다. 남은 Python164건의 출시 영향은 CTO 판정 대상이다. 정식 출시 차단을 해제하지 않았으며 **MOTION-008 착수는 불가**다.

자료는 `output/AIR_MOTION_007R3C_R4_CTO_REVIEW.zip`에 보고서·분류·전체 diff·검사 로그/JSON·버전별 실제 MP4·검수 이미지·벤치마크로 묶는다. 원본 소스 전체·개인 프로젝트 dump·DB·인증 파일은 패키지에서 제외한다. 최종 보고서 포함 HEAD는 `review-manifest.json`에 기록한다.

롤백은 R4 도구 커밋 `979583a10f71b74e94f916b2a9bd53cf75565985`를 revert하는 방식이다. R3C 제품 수정까지 되돌릴 때는 이어서 `8639d5aa5d60945003203c7e501236e8c154aede`를 revert한다. 원본/후보/검토 영상은 보존하며 운영 변경·push·merge·배포·Worker 설치 파일 교체를 하지 않았다.
