# WhisperX 보조 검증과 두 렌더러 실제 비교

후속 자동 연결은 [자동 보조 검증 기록](SPEECH_TIMING_AUTOMATION_20261222.md)을 따른다. 아래는 자동 연결 이전의 로컬 비교 결과다.

2026-12-22 사용자 요청: 기존 제작 흐름을 유지하면서 대사 타이밍 검증을 보강하고, 같은 짧은 장면을 HyperFrames와 Remotion으로 시험 렌더한다.

## 결과와 적용 범위

**로컬 비교 완료. 기존 운영 웹·워커·AE 경로와 확정 프로젝트는 변경하지 않았다.**
`worker/whisperx_timing_review.py`는 저장된 실제 녹음과 단일 씬 snapshot을 입력받는 명시 실행 보조 검증기다. 기존 자막·입·음성·타이밍·큐를 저장하거나 교체하지 않는다. 운영 자동 실행·웹 배포·원격 채택을 주장하지 않는다.

최종 산출물 디렉터리: `D:/AIRStudioExperiments/media-render-comparison-20261222/trial-v3/`.
이전 기본 색상 출력·실패/중간 검사 근거는 같은 상위 폴더의 `trial-v1/`, `trial-v2/`에 보존했다. 최종v3은 동일 snapshot SHA를 확인하고 HyperFrames 출력과 타이밍 검증을 재사용했으며, Remotion의 색상 설정만 보정해 재출력했다. `reuse.json`에 입력·재사용 파일 SHA를 남겼다.

- `comparison.html`: 동시 재생·프레임 이동·결과표. 원본 WAV 하나만 재생한다.
- `comparison-approved-audio.mp4`: 나란히 비교 영상. 왼쪽 HyperFrames, 오른쪽 Remotion.
- `hyperframes-approved-audio.mp4`, `remotion-approved-audio.mp4`: 비교용 개별 MP4.
- **최종 근거**: `verification-final.json`, `whisperx-timing-final.json`, `audio-handoff.json`, `browser-review.json`.
- `hyperframes.mp4`, `remotion.mp4`: 최종 영상 렌더러 출력. v2에는 도구의 기본 색상/음향 출력도 보존했다. 초기 실패 로그와 중간 검증은 최종 판정의 근거로 사용하지 않는다.

## 같은 실제 입력

기존 AIR P16 로컬 검증에서 사용한 씬8 발췌를 재사용했다. 새로운 대본·음성·원화 생성은 없다.

- 기존 서진/도겸 녹음 네 줄, 1920×1080, 24fps, **317프레임 / 13.208333초 / 48kHz 634000샘플**.
- 원화 SHA `3f2d8ac2d0799bf4428ec8945ce69139175b72919cc5837411099fa645057afb`.
- 실제 녹음 WAV SHA `fed5c39d1899da34114c62ebf01dfcd67775153db90afd9914ba4bbaa0d3ba4a`.
- 디코딩된 원본 mono f32le PCM SHA `6f48dd4a3d594c4f11c714344eac27038a7baad072facf8507408138af60a475`.
- 원본 위치: `C:/Users/kimse/.codex/air3-p16-20261221/followup-20261221/dialogue/`의 snapshot/assets/provenance/recording. 등록된 원화·입 패치의 SHA 및 parent source 바인딩을 확인한 사본만 사용했다.

실제 원화는 상단 서진, 하단 도겸의 얼굴 패널과 오른쪽 장부를 쓰는 인물의 관계 구도다. 고정 카메라·기존 세 패널 배치를 유지하고, 소스에 등록된 두 화자의 closed/half/open 패치만 원래 정수 프레임 키에 따라 합성했다. 원화 위에 불확실한 분리 부위를 움직이거나 장면 이동을 추가하지 않았다.

이 시험의 연출 판단은 다음과 같다. ① 새로운 말풍선 없음, ② 배경 움직임 없음, ③ 기존 화자 입 패치 적용, ④ 고정 카메라, ⑤ 새 시점 없음, ⑥ 추가 포인트 자막 없음, ⑦ 충돌 사건이 없어 효과 글자 없음, ⑧ 기존 패널 구성 유지, ⑨ 추가 선/질감 효과 없음, ⑩ 단일 발췌이므로 새 전환 없음. 시험용 대조가 목적이며 이 범위를 새 회차의 최종 연출 완료로 확대하지 않는다. 기존 녹음·단어·연기속도·내부 쉼·입 키·시계를 보존했다.

## 렌더 비교

| 항목 | HyperFrames | Remotion |
|---|---:|---:|
| 설치 버전 | 0.10.59 | 4.0.551 |
| 최종 성공 실행 총시간 | 43.83초, 동일 입력의 v2 출력 재사용 | 70.35초, PNG/BT.709 보정 실행 |
| Remotion 번들 시간 | 해당 없음 | 19.65초, 위 총시간에 포함 |
| 공통 음성 결합 | 0.70초 | 0.72초 |
| 비교용 개별 파일 크기 | 1,139,966 bytes | 1,126,005 bytes |
| 영상 | 1920×1080 / 24CFR / 317f | 동일 |
| 전체 영상·음향 디코딩 | 통과 | 통과 |
| 기존 입 상태와 다른 프레임 | 두 화자 모두 0 | 두 화자 모두 0 |
| 승인 원음 대비 음성 지연 | 0샘플 | 0샘플 |

두 실제 MP4의 모든 프레임을 비교한 최종 SSIM은 **0.995659**다. 출력의 근접성을 나타내며 미학적 품질 점수는 아니다. 실제 표본 이미지와 브라우저 재생도 확인했다. 같은 정적 구도에서 소스에 등록된 세 입 상태를 재현한 시험이며, 음소별 립싱크 자연스러움이나 복잡한 AE 효과·3D·자막 편집까지 검증한 것이 아니다.

두 엔진을 순차 실행했고 동일한 Chrome, 2개 작업 단위, H264 CRF16을 사용했다. Remotion은 x264 medium, HyperFrames는 자체 기본 인코딩/브라우저 GPU 경로를 사용한다. 총시간에는 각 도구의 준비·번들·브라우저·렌더·인코딩이 포함된다. Remotion의 최종 번들 제외 시간은 약50.70초, HyperFrames 자체 로그의 렌더 구간은39.1초다. 기본 JPEG/색상 설정의 첫 Remotion 실행은73.92초(번들35.86초), 보정한 PNG 실행은70.35초(번들19.65초)였다. 워밍업·번들·캡처 방식도 달라 **이 개별 실행으로 일반적인 프레임 생성 성능의 우열을 판단하지 않는다.** 설치·모델 다운로드와 실패 재시도는 표의 성공 실행 시간에 포함하지 않았다.

### 브라우저 색상 보정

기본 Remotion4.0.551 출력은 `yuvj420p / pc / bt470bg`, HyperFrames는 `yuv420p / tv / bt709`였다. 실제 브라우저 화면에서 검정·대비 차이가 보여 기본 출력은 보존한 채 `imageFormat: png`, `colorSpace: bt709`를 명시하여 Remotion만 다시 렌더했다. 최종 두 파일은 모두 `yuv420p / tv / bt709`이고 전 프레임 SSIM은0.983204→0.995659로 높아졌다. 색상 설정의 효과이며 원화 수정이나 모델 품질 학습을 뜻하지 않는다. 명시 설정은 로컬 Remotion 어댑터에만 추가했다.

현재 판단: HTML/GSAP으로 작성하는 작은 독립 장면은 HyperFrames를 검토할 수 있고, React 컴포넌트를 반복 활용할 목적은 Remotion을 검토할 수 있다. 기존 엔진 교체를 결정할 근거는 아니다. 이번에는 두 어댑터가 동일한 저장된 프레임 계획을 실제 MP4로 재현할 수 있음을 확인했다.

### 기본 오디오 출력과 공통 결합

도구 기본 출력은 모두 stereo지만 원본은 mono다. 디코딩된 채널 평균을 원본과 비교하면 HyperFrames gain≈0.9971, Remotion≈0.7054로 약3dB 차이가 있었다. 기본 `-ac 1`의 equal-power 합산은 stereo에서 추가3dB를 만들 수 있으므로, 이를 실제 원음 gain으로 오해하지 않게 채널 평균과 채널 차이를 별도로 기록했다. v2의 `verification-v2.json`은 기본 출력에 대한 근거다.

비교용 최종본은 기존 제작 방식대로 **승인된 녹음과 샘플 시계를 공통 FFmpeg 단계에 유지**했다. 도구에서 만든 영상 스트림은 그대로 복사하고 동일 WAV→AAC mono48kHz192kbps를 결합했다. 재녹음·배속·무음 편집·gain 조절은 없다.

- 영상 H264 스트림 SHA가 결합 전후 동일하다.
- 두 파일의 AAC 스트림 SHA는 모두 `7b99e9c1f460118a54483e99e7d0b72c24a2843e1f2eae18659eb452cc74bc83`.
- 원음과 상관계수0.9999735, 추정 지연0샘플, gain≈0.99899. AAC 손실 압축이므로 원본 PCM byte 동일을 주장하지 않는다.
- 디코딩634880샘플의 마지막880샘플은 AAC 꼬리다. 원래634000샘플의 발화 시계를 늘린 것으로 처리하지 않는다.
- 이 검사는 신호·동기 검사다. 실제 연기 청취·성우 재승인을 수행한 것으로 표시하지 않는다.

## WhisperX에서 실제로 발견한 문제

WhisperX3.8.6의 한국어 기본 정렬 모델 `kresnik/wav2vec2-large-xlsr-korean`, revision `629c9a3501c10ba128bf3fa1eebb12af3be03f61`를 로컬 CPU에서 사용했다. 모델 다운로드 후 실제 검증은 offline으로 실행했다. 마지막 실행은 모델 로드·검증·발화 검출을 포함해16.13초였다.

| 연결 | CTC 강제 정렬 추정 | Silero 발화 검출 추정 | 최종 판정 |
|---|---:|---:|---|
| 1→2행 | 0.141초 | 0.224초 | 불확실 / 검토 필요 |
| 2→3행 | 0.141초 | 0.256초 | 불확실 / 검토 필요 |
| 3→4행 | 0.101초 | 0.384초 | 불확실 / 검토 필요 |

첫 행의 일부 단어는 CTC support0이었다. 첫 세 행의 마지막 단어 끝은 기존 행의 종료 시각에 붙었고, 독립 VAD의 말끝과83~283ms 차이가 발생했다. 이는 **파일/행 경계를 실제 말끝으로 오인하면 안 되는 실제 사례**다. 초기 CTC 단독 결과에서 둘째 간격을 정상으로 표시했던 중간 판정은 폐기했고 최종 보고서는 세 간격 모두 `uncertain`이다.

검증기에 다음을 추가했다.

- 녹음 파일 SHA, 실제 decoded PCM SHA·샘플수·48kHzmono 시계, snapshot 원문·SHA를 확인하고 검사 전후 입력이 같은지 확인한다.
- 알려진 대사를 정렬하며 독립 전사 성공으로 표시하지 않는다. 문장 분할 결과는 원래 발화 행에 다시 묶어 화자/행 연결을 보존한다.
- 누락된 단어·문자, 낮은 CTC support, 잘못된/범위 밖 시점, 겹치는 원본 행을 검출한다. 결측 시점을 보간해서 성공으로 만들지 않는다.
- 마지막 단어가 정렬창 끝11ms 안에 붙으면 실제 말끝으로 승인하지 않는다.
- Silero VAD와 onset/end를 교차검증하고60ms 넘게 다르면 검토 대상으로 남긴다. 발화가 행 경계를 넘으면 자르거나 화자를 추측하지 않는다.
- 기존0.17초 목표와24fps1프레임 허용폭은 진단값으로만 사용한다. 원래 시간표·녹음·입·자막을 자동 변경하지 않는다.

CTC와 VAD 모두 모델 추정이다. VAD는32ms 격자·임계값·리샘플링에 영향을 받으며 사람의 직접 청취나 sample-accurate 정답이 아니다. 단어별 강제 정렬만으로 모든 음절의 발화 끝·자연스러움·의도적 침묵을 승인하지 않는다. 이 기존 확정 발췌의 세 간격은 검토 메모로 보존했다.

## 실행 자료와 보존

코드: `scripts/render-comparison/`의 prepare/author/run/remotion/verify/audio-handoff/viewer/review와 `worker/whisperx_timing_review.py`.
Node 도구는 작업 전용 환경의 package-lock으로 고정했다. Python은 작업 전용 venv에서 alignment만 명시적으로 import한다. 전체 WhisperX의 ASR/pyannote/화자분리 기능을 설치·활성화했다고 주장하지 않는다. system torch는 변경하지 않고 해당 venv에2.8.0+cpu/torchaudio2.8.0+cpu를 설치했다. `requirements-alignment.txt`의 의존성을 별도 venv에 준비한 뒤 WhisperX3.8.6을 `--no-deps`로 설치하는 alignment 전용 구성이다. NLTK `punkt_tab`도 작업 전용 캐시에 준비한다.

재사용 명령 예시(PowerShell, `LAB`는 여유 공간이 있는 새 작업 폴더):

```powershell
# scripts/render-comparison/package.json과 package-lock.json을 LAB로 복사하고 LAB에서 npm ci.
# 실제 실행된 dependency lock: D:/AIRStudioExperiments/media-render-comparison-20261222/package-lock.json
node scripts/render-comparison/prepare.cjs SOURCE_SCENE_DIR LAB/trial-new
node scripts/render-comparison/author.cjs LAB/trial-new
node scripts/render-comparison/run.cjs LAB/trial-new 'C:/Program Files/Google/Chrome/Application/chrome.exe'
python scripts/render-comparison/audio-handoff.py LAB/trial-new
python scripts/render-comparison/verify.py LAB/trial-new --report verification-final.json --approved-audio
# alignment 전용 venv에서, NLTK_DATA/HF_HOME/model-dir를 동일 로컬 캐시로 지정:
python -m worker.whisperx_timing_review --snapshot LAB/trial-new/snapshot.json --audio LAB/trial-new/public/recording.wav --output LAB/trial-new/whisperx-timing-final.json --model-dir MODEL_CACHE
node scripts/render-comparison/viewer.cjs LAB/trial-new
node scripts/render-comparison/review.cjs LAB/trial-new
```

처음 기본 임시 경로가 G:로 연결되어 공간 부족이 발생했다. C: 부족이라는 초기 설명은 정정했다. 작업 전용 환경·캐시·출력을 D:로 이동하고 재개했으며 다른 프로젝트/캐시를 삭제하지 않았다. HyperFrames에는 `pcm_f32le` 인코딩을 지원하는 기존 전체 FFmpeg7.1을 지정해 중간 mix 실패를 복구했다. Remotion 전용 FFmpeg는 해당 인코더가 없었다. 실패 로그를 보존하고 무음 영상으로 성공 처리하지 않았다.

검증: 새 검증기 안전성 **14 tests PASS**, JS 구문 검사 통과, 두 실제 MP4 전체 디코딩,634개 화자×프레임 입 상태 검사, 공통 음성 스트림 및 영상 무재인코딩 해시 확인. 브라우저 검증은 `browser-review.json`을 따른다. 직접 청취, 사용자웹 미디어 교체, 운영 배포 및 외부 게시와 구분한다.

실험에서 생성한 일회성 브라우저/검사 프로세스는 종료했다. AE/Adobe 앱은 실행하지 않았다. 기존 앱·워커·다른 사용자의 작업은 유지했다. 의존성과 모델 캐시는 다음 명시 실행을 위해 D: 작업 폴더에 보존한다.
