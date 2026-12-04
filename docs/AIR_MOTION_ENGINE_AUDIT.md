# AIR Motion Engine — Phase 1 감사 및 수정 보고서

작성일: 2026-12-04. 범위: MOTION-001 / MOTION-002만. 이 문서는 소스 감사, 로컬 실행 결과, 미검증 운영 상태를 구분한다. 신규 애니메이션 엔진 개발이나 운영 반영 완료 보고서가 아니다.

## 1. 브랜치, HEAD, 기준 및 작업 보호

| 구분 | 확인 결과 |
| --- | --- |
| Repository | `ibnetsoft/mytube` (`https://github.com/ibnetsoft/mytube.git`) |
| 지시 기준 | `50d4716b763d35333bee0f20d155ccb4e8324348` |
| 시작 작업 폴더 | `C:/Projects/에어스튜디오/LongformGenerator` |
| 시작 브랜치 / HEAD | `main` / `e92e4e332031e78a53264bd69ce015dd64eac2e9` |
| 시작 미커밋 상태 | 수정 86, 삭제 711, 미추적 402. staged 변경 없음. 원화/시험 미디어 삭제, 웹/워커/문서 수정 등이 혼재 |
| 원격 main 확인 | `git ls-remote origin refs/heads/main` = `09b8c2a46d7bf0a85b39b54a6a1dea8cebcdb6e2` |
| 감사·수정 기준 HEAD | 위 원격 main과 동일한 로컬 `origin/main` |
| 격리 작업 폴더 / 브랜치 | `C:/Projects/air-motion-phase1` / `codex/air-motion-phase1` |

**브랜치 충돌 발견:** 기준 커밋은 시작 `main` HEAD의 조상이 아니다 (`git merge-base --is-ancestor` exit 1). 시작 `main`에는 `stdSceneRecording.ts`, `stdFaceMotionFreeze.ts`, 씬 AE 라우트 등의 추적 파일이 없고 `stdMotionAutomation.ts`는 이전 단일 등록 형태다. 미커밋 수정에도 씬 저장 음성 연결 구현은 없다. 따라서 이 분기에서 오류 문자열이 없다는 사실을 “해결됨”으로 판단하지 않았다. 기존 수정/삭제를 복구하거나 덮어쓰지 않고, 기준 기능이 존재하는 실제 원격 main을 격리해 수정했다. 이 브랜치를 원래 `main`에 무조건 병합해서는 안 되며 CTO가 분기 이력을 먼저 확인해야 한다.

기준 커밋 이후 원격 main에는 7개 커밋, 42개 파일, +1875/-80 변경이 있었다:

| 커밋 | 내용 |
| --- | --- |
| `ce543bcb` | 같은 언어의 검토 번역 숨김·요청 생략 |
| `dc619923` | Flow 기반 씬 영상 요청 워커 경로 |
| `2037231d` | 포인트 자막 italic 및 AE glyph |
| `47d8f86e` | 오래된 편집기 저장에서 검토 음성 타이밍 보호 |
| `4a73c5c4` | 최신 활성 씬 이미지 복원 |
| `ecde1b46` | 소스에 연결된 컷 브라우저·탐색 |
| `09b8c2a4` | 현재 클립 구간 기준 탐색·소스 검토 기록 |

원격의 해당 변경들에도 문제의 립싱크 차단 조건은 남아 있었다. 원격 조회만 수행했으며 fetch에 의한 병합, push, 배포는 하지 않았다.

## 2. 기존 기능 구현 상태 매트릭스

상태는 감사 기준 `09b8c2a4`의 소스와 명시된 로컬 증거 기준이다. IMPLEMENTED는 운영 설치/전체 제작 검증을 의미하지 않는다. PARTIAL은 일부 계약·범위만 구현됨, MISSING은 해당 통합 기능 없음, CONFLICT는 현재 경로나 정책 충돌을 뜻한다. 경로는 저장소 루트 기준이다.

| 기능 | 상태 | 파일·함수·호출 관계 및 실제 범위 |
| --- | --- | --- |
| `stdSceneRecording` | IMPLEMENTED | `auth-web/lib/stdSceneRecording.ts`. 저장된 `vrew_segment_tts` 선택 → 다운로드 해시 확인 → MP3 정규화·정렬·합성 → `scene_editor_recording/v1`. 음성을 새로 생성하지 않는다 |
| `prepareSceneRecording` | IMPLEMENTED | 위 파일. `stdSceneAeQueue.commitSceneAe`가 요청 scope에 대해서만 호출. source ID/SHA·문구·성우·속도·direction·voice performance로 캐시 선택. 이번 수정에서 캐시 실파일 해시도 검증 |
| `needsSceneRecording` | IMPLEMENTED | 원래 `stdSceneRecording.ts`; 이번에 `stdSceneRecordingContract.ts`로 공유 추출·재수출. 전체 음성 선택/활성 narration 자산이 하나라도 있으면 fallback 불허 |
| `freezeMotionCuts` | IMPLEMENTED | `auth-web/lib/stdMotionAutomation.ts` → `buildMotionAutomation(..., sceneScope, recording)`. 씬 편집용 frozen 입력 반환, 전체 제출 RPC 없음 |
| `buildMotionAutomation` | IMPLEMENTED | 같은 파일. 원본 선택, 확정 시간, 연출, 상태 컷, 오디오, 효과를 고정. 전체 제출은 `registerMotionAutomation`에서 동일 구현을 통해 RPC 등록 |
| 씬 음성 + 립싱크 ON | CONFLICT → IMPLEMENTED | 기존에는 `recording && lipsync.enabled` 즉시 throw. 수정 후 동일 planner에 씬 계약 전달, 모든 대사에 기존 입 좌표 연결 또는 현재 fingerprint의 검토 영상 요구 |
| `lipSyncPlan` | IMPLEMENTED | `auth-web/lib/stdLipSync.ts`. 전체 음성 identity/성우/문구/속도/시간 검증 및 씬별 대사 fingerprint. 이번에 선택적 씬 recording context 추가; 전체 경로 유지 |
| `lipSyncSceneStarts` | IMPLEMENTED | `auth-web/lib/stdRecordedSceneClock.ts`, `stdLipSync.ts`에서 재수출. 확정 전체 녹음의 명시 시작/꼬리 구간 또는 대사 기반 시작. 씬 recording은 `scene_clocks`를 직접 사용 |
| `stdFaceMotionFreeze` / `freezeFaceMotion` | IMPLEMENTED | `auth-web/lib/stdFaceMotionFreeze.ts` → `stdFaceMotion.parseFaceMotion`, `subtitleDialogueSpeakerName`. 정규화 얼굴 box, 대사 row/text/character, 범위·겹침·최소 3프레임 검증. `stdSceneAeQueue`와 이번 scene lip-sync 연결에서 재사용 |
| `matchingFaceMotionReceipt` | IMPLEMENTED | 같은 파일. `scene-ae/route.ts`의 `verifiedOutput` 등에서 source SHA, cue/범위, pose SHA 및 rendered-frame review 기록 검사. 큐 등록과 출력 준비 완료는 별도 상태 |
| `freezeWuxiaScene` | IMPLEMENTED | `auth-web/lib/stdWuxiaNative.ts`. `buildMotionAutomation` → 상태 원화·해부 검토·clip·mouth·ambient 검증 → 프레임 samples. recording clock 옵션 보존 |
| `wuxiaSceneFrame` | IMPLEMENTED | `auth-web/lib/stdWuxiaPresentation.ts`. 현재 시점의 상태/그래픽/입모양/카메라/전환을 결정; `freezeWuxiaScene`가 동일 함수로 각 프레임 고정. 역탐색/정지에 wall clock 사용 안 함 |
| `hasAmbientLoops` | IMPLEMENTED | `auth-web/lib/stdAmbientLoop.ts`. 패키지의 enabled loop 감지 → automation 경로 활성화; 실제 실행 전 `freezeAmbientLoops`/상태 SHA 검증 |
| `hasWuxiaMouths` | IMPLEMENTED | `auth-web/lib/stdWuxiaMouth.ts`. 상태의 enabled mouth 감지. `validWuxiaMouth`, `mouthMatchesRecording`, `wuxiaMouthFrame`가 원화/음성/화자/말풍선과 3포즈 연결 |
| GIF·환경 반복 | IMPLEMENTED | `worker/ambient_loop.py`: `prepare_gif`가 GIF disposal/프레임 길이를 PNG patch로 준비, `prepare_runtime`·`jsx`가 실행. 웹은 `ambientFrameIndex`; 원본 SHA·ROI·보호 영역·2~16프레임 제한. GIF `<img>`의 독립 시계를 사용하지 않음 |
| 눈 깜빡임 | IMPLEMENTED | `stdFaceMotion.ts`의 `editor_eye_blink` → 위 freeze → `worker/editor_face_motion.py:prepare/opacity_keys/jsx`. 별도 `eye-blink/route.ts` 및 기존 eye 준비 경로도 존재. 기존 worker 합성은 AE 계열 |
| 입 모양·립싱크 | IMPLEMENTED | 전체 검토 영상: `reviewedLipSyncAssets` / `lipsync/route.ts` / `worker/lipsync_video_worker.py`. 스틸 입: `editor_face_motion.py`가 실제 음성 amplitude에 따라 closed/half/open keys 생성. 상태 입: `stdWuxiaMouth.ts` / `worker/wuxia_native_timeline.py`. 음소 단위 언어별 viseme 엔진은 아님 |
| 머리카락·옷자락 | PARTIAL | `ambient_loop/v1`의 `role: hair/cloth`는 준비된 patch 재생 지원. `stdRegionMotion.ts`·`worker/ae_region_motion.py`의 polygon/anchor/bend/반복 변형도 존재. 모든 원화의 자동 segmentation·리깅·자연스러운 천/머리 물리 동작이 완성된 것은 아님 |
| 브라우저 네이티브 MP4 | IMPLEMENTED | `auth-web/lib/stdWebMotion.ts:exportWebMotion` → Canvas composition + Mediabunny + AVC/AAC, 24/30fps. PSD 레이어·리그·mesh·native path/effects 등 기존 기능 있음. 이번 로컬 fixture에서 실제 24fps MP4 생성/디코딩 확인. 현 운영 policy에서는 대체 엔진 등록 비활성 |
| 기존 Python MP4·FFmpeg/NVENC | IMPLEMENTED | `stdRenderQueue.ts` → render worker → `services/ffmpeg_slideshow_service.py:render_ffmpeg_slideshow`. `h264_nvenc` 또는 `libx264`, NVENC 실패 시 CPU 재시도. 일반 슬라이드는 ambient/mouth를 누락시킬 수 있어 해당 제출 차단 |
| AE | IMPLEMENTED | `worker/ae_scene_production.py:_render_native`는 이름과 달리 `AfterFX`/`aerender`를 반드시 요구. `native.mp4` 파일명은 AE 독립 엔진이라는 뜻이 아님. 씬 편집/무협/얼굴 합성의 현재 기본 실행 경로 |
| EffectCraft | PARTIAL | `worker/effectcraft_render.py` + `auth-web/lib/effectcraftSource.json`. revision/SHA에 고정된 외부 로컬 CLI의 독립 렌더 adapter 있음. binary 설치·실행은 이번 미검증, 정책에서 비활성. 웹 전용 리그·효과 자동 변환 불가 |
| FilmCraft | PARTIAL | `worker/filmcraft_render.py`, `filmcraft_native.py`, `filmcraftSource.json`, `filmcraftNativeContract.json`. 씬·master GPU composition adapter 존재. binary/GPU 실제 실행 미검증·정책 비활성. PSD는 준비 영상 필요 |
| AIR Worker | IMPLEMENTED | `worker/air_worker_entry.py` → `manager.py`의 역할별 프로세스 → AE/motion/render 작업자. `local_media_supervisor.py`, `ae_highlight_worker.py`, `wuxia_scene_ae_job.py`, `motion_automation_worker.py`가 기존 큐/복구/결과 처리. 설치된 바이너리의 버전·가동·최신 계약 채택은 미검증 |
| STD·PRO 기능/권한 | PARTIAL | `stdWeb.requireStdUser` + 프로젝트 owner, worker token/lease, 암호화된 계정별 video model catalog 존재. 이 모션 경로에서 membership별 별도 기능 gate는 확인되지 않음. PRO 등급과 hybrid 영상 모델 선택은 별개이며 AE-only는 모델 키를 읽지 않음. 새 요금제 권한표를 이번에 만들거나 변경하지 않음 |
| GIF+blink+hair+lip-sync의 AE 없는 통합 AIR Motion 출력 | MISSING | 재생·합성·인코더 재료는 존재하지만 현재 모든 계약을 공통 프레임 위에서 AE 없이 처리하고 같은 출력 receipt로 검증하는 단일 통합 경로는 확인되지 않음. 새로 렌더러 전체를 만들 이유는 없음 |
| 작업 main과 원격 main 일치 | CONFLICT | 시작 `main`의 이력 및 기능 유실. 원격 main 기반 변경만 이번 커밋에 포함; 원래 미커밋 작업은 보존 |

## 3. 기존 렌더링 아키텍처

```mermaid
flowchart TD
    A[auth-web 씬 편집 / 전체 제출] --> B[인증 · 프로젝트 소유권 · 자산 선택]
    B --> C{전체 확정 음성 존재?}
    C -->|존재| D[selectNarrationAsset / identity / lipSyncPlan]
    C -->|없음 · 씬 요청| E[prepareSceneRecording / 저장 segment MP3]
    E --> F[scene_editor_recording/v1 / row_timeline / scene_clocks]
    F --> D
    D --> G[freezeMotionCuts / buildMotionAutomation]
    G --> H[씬 큐 또는 전체 automation snapshot]
    H --> I[AIR Worker / 실제 자산 SHA 검증]
    I --> J[현재 기본 AE 씬 합성 / 얼굴 patch / 상태 timeline]
    J --> K[FFmpeg 씬 인코딩 · 최종 조립 · 오디오 믹스]
    K --> L[출력 검토 receipt / 준비 결과 등록]
    B -. 기존 별도 옵션 · 정책 비활성 .-> M[브라우저 Canvas + Mediabunny MP4]
    I -. 별도 queue · 정책 비활성 .-> N[EffectCraft / FilmCraft CLI adapter]
```

씬 요청의 구체 경로는 `scene-ae/route.ts` → `submitSceneAe` → `commitSceneAe` → `needsSceneRecording/prepareSceneRecording` → `freezeMotionCuts` → `freezeFaceMotion`·원화/상태/영상 충돌 확인 → `std_commit_scene_ae_requests`다. 워커는 다운로드 자산 해시를 확인하고, 얼굴 pose 준비·음성 분석·프레임 합성·출력 검토 후 결과를 반환한다. 서버의 입력 검증 통과는 실제 출력이나 픽셀 승인과 다르다.

전체 제출은 같은 build 경로를 사용하되 기존 전체 음성 identity, reviewed lip-sync 영상, renderer별 RPC를 유지한다. 일반 FFmpeg 슬라이드 경로, 브라우저 경로, AE의 `_render_native`, FilmCraft native adapter는 서로 다른 구현이다. 이름이 비슷하다고 같은 엔진으로 취급하지 않았다.

## 4. 립싱크 차단 원인

기준 커밋과 원격 main 모두 다음 조건이 있었다:

```ts
if (recording && (!sceneScope || project.project_payload?.lipsync?.enabled)) {
    throw Error('이 씬의 확정 음성에 맞는 립싱크 연결을 먼저 확인해 주세요.')
}
```

씬 recording은 sparse한 원래 subtitle index의 `row_timeline`, 요청 scope에 대한 로컬 `scene_clocks`를 갖는다. 기존 `lipSyncPlan`은 전체 `audio` asset 및 전체 `subtitle_timeline`만 선택하므로 이 계약을 읽지 못했다. 따라서 실제 입 좌표와 대사가 올바른 경우에도 lipsync ON은 검증 전에 거부되었다. OFF만 허용하고 전체 planner를 건너뛰는 구조였다. 조건만 지우면 `reviewedLipSyncAssets`가 다시 전체 음성을 요구하거나 씬 음성/좌표를 검증하지 못하므로 단순 삭제로 해결할 수 없다.

## 5. 수정 내용 및 파일

| 파일 | 변경 |
| --- | --- |
| `auth-web/lib/stdSceneRecordingContract.ts` (추가) | 기존 recording type/validator/fallback predicate를 공용 추출. 계약, scope, SHA 형식, 저장/인메모리 시간표 일치, row text/voice/canonical speaker, 유한값·순서·범위·시작0·마지막 duration 검증. JSONB key 순서에는 독립적으로 비교 |
| `auth-web/lib/stdSceneRecording.ts` | 기존 소스 선택/합성 재사용. speaker를 row metadata와 캐시 identity에 결합, 내부 fingerprint version 3. 캐시도 실제 바이트 SHA256 확인. 공개 저장 계약은 v1 유지 |
| `auth-web/lib/stdLipSync.ts` | `lipSyncPlan`에 선택적 `SceneLipSyncContext` 추가. 전체 음성이 존재/선택된 경우 씬 context 거부. 요청 row를 recording clock으로 검증하고 기존 shot/fingerprint 계산 재사용. ON은 모든 대사의 character/입 box/source fingerprint를 기존 `freezeFaceMotion`과 `scenePanelSource`로 확인하거나 동일 fingerprint의 기존 검토 영상을 요구 |
| `auth-web/lib/stdMotionAutomation.ts` | recording 존재 시 씬 scope 제한을 유지하면서 실제 planner 호출. OFF도 recording 계약 검증. recording과 실제 fps를 reviewed asset 연결로 전달. 패널 씬도 recording ON에서는 대사별 입 연결을 생략하지 않음. 무음 placeholder row는 speech timeline이 없으므로 speech 출력에서 제외하고 씬 원화·clock은 유지 |
| `auth-web/lib/stdSceneAeQueue.ts` | 상태 clip의 기존 409를 유지하고 일반 씬 선택 영상에도 동일한 원화 입·눈 좌표 충돌 409 적용 |
| `auth-web/tests/std-scene-recording-lipsync.cjs` (추가) | 실제 freezer/planner/source/face validator를 사용한 OFF/ON 및 잘못된 연결·시각·전체 음성 우회·무음 컷 검증. DB·storage/provider I/O만 차단/대체 |
| `auth-web/tests/std-motion-account-regression.cjs` (추가) | 실제 `requireStdUser`에서 STD/PRO 각각 정상 token/무token/잘못된 token 결과 확인. 프로필·인증 외 I/O는 fixture |
| `auth-web/tests/std-scene-recording.cjs` | canonical speaker fixture 및 cache 파일 손상 해시 회귀 추가 |
| `auth-web/tests/std-scene-ae.cjs` | 일반/무협 영상 + 원화 얼굴 좌표의 HTTP 409 및 큐 미등록 회귀 추가 |
| `docs/AIR_MOTION_ENGINE_AUDIT.md` | 본 통합 보고서 |

립싱크 OFF 강제 변경, 음성 재생 속도/내용 변경, 기존 녹음 교체, renderer/policy/model 설정 변경은 없다. 저장된 실제 음성/시각을 그대로 결합하며 이번 수리에서 일괄 0.17초 재타이밍을 적용하지 않는다. 확정 타이밍 보존 지시를 따른다.

## 6. 재사용한 기존 코드

`scene_editor_recording/v1`, `sceneRecordingSources`, `finalizeNarrationMp3`, `mp3FrameDuration`, `fileContentHash`, `assertAssetScope`, `lipSyncPlan`의 대사/shot/fingerprint·경계 검증, `selectNarrationAsset/assertNarrationIdentity`, `lipSyncSceneStarts`, `freezeFaceMotion`, `parseFaceMotion`, `subtitleDialogueSpeakerName`, `scenePanelSource`, 큐의 상태별 원화/영상 충돌 검사 및 출력 receipt 검사를 재사용했다.

ON에서 스틸 입모양 연결이 통과할 때 `reviewedLipSyncAssets`의 반환 Map에 새 가짜 영상을 넣지 않는다. 기존 스틸 원화를 유지해 뒤 단계가 원래 `editor_face_motion` 실행 계약을 만들도록 한다. 실제 출력은 워커가 만들고 기존 receipt로 별도 확인한다. 검토 영상 경로도 유지하며, 음성/원화 identity가 바뀌면 fingerprint 불일치로 재사용을 차단한다.

## 7. 테스트 결과 및 증거 한계

| 검사 | 결과 | 검증 내용 |
| --- | --- | --- |
| Node 관련 회귀 15개 파일 | **122 PASS / 0 FAIL / 0 SKIP** | 아래 명령. 새 freezer/planner 9개 케이스와 STD·PRO 인증, 기존 전체 음성, 모델 보존, 상태 clip·mouth, source identity, ambient, HTTP409 포함 |
| Python 4개 파일 | **20 PASS** | GIF 실제 픽셀/프레임 duration, 상태 영상·입, native sequence clock |
| `npm run typecheck` | **PASS** | TypeScript noEmit |
| 최종 `npm run build` | **PASS** | 실행 환경의 Supabase URL은 `127.0.0.1:9`, 키는 로컬 placeholder 사용. 운영 환경변수·DB에 연결하지 않음 |
| 기존 `std-web-motion-browser.cjs` 전체 | **FAIL 1 (기존 오류)** | UI pageerror: `Cannot read properties of undefined (reading 'alternative_engines_enabled')`. baseline `09b8c2a4`의 lib/components/test를 별도 archive로 추출해 같은 오류 재현. 본 수정으로 발생한 오류로 판단하지 않음 |
| 위 브라우저 테스트의 MP4 생성 부분 | **PASS** | 실제 `output/web-motion-browser-test/final.mp4`: 42,135 bytes, H.264/AAC, 1920×1080, 1초, 24fps/24frames. FFmpeg 전체 decode exit 0. UI 테스트 전체 성공으로 보고하지 않음 |
| 실제 운영 씬 저장·큐 등록·AE/설치 worker 렌더 | **미실행** | 운영 DB·배포·worker 설치 교체 금지 범위 준수. API tests는 fixture 기반. 실제 인물 원화/녹음의 최종 픽셀·청취 품질을 검증했다고 주장하지 않음 |
| NVENC GPU / EffectCraft / FilmCraft 실제 실행 | **미실행** | 구현 감사만 수행; binary 설치/GPU 지원은 이번 검증 범위 밖 |
| 외부 AI 영상 API / 실제 PRO 모델 호출 | **미실행** | 호출 금지 준수. hybrid/model 경로는 mocks로 설정/fingerprint/secret 분리 검증 |

필수 항목별 증거:

- 씬 저장 음성 + OFF/ON: `std-scene-recording-lipsync.cjs`가 실제 `freezeMotionCuts` 실행, audio ID·row index·scene start/end·성우·원화 유지 및 설정 무변경 확인.
- 기존 전체 음성: `std-lipsync.cjs`, `std-lipsync-api.cjs`, `std-content-identity.cjs`, 기존 motion tests.
- 해시 불일치: 실제 시험 MP3 segment bytes 및 캐시 bytes 손상 거부; recording SHA 형식 및 음성 SHA 변경으로 기존 검토 영상 fingerprint 무효화.
- 화자/원화: canonical speaker 변경, 잘못된 cue character, art ID/SHA 변경, stale fingerprint 및 잘못된 box 거부.
- 영상/얼굴 충돌: 일반·무협 API 각각 HTTP409, 등록 job 없음; 기존 clip 회귀 유지.
- 시각: 음수·겹침·범위 이탈·최종 길이 불일치·불연속 씬 ID·무음 컷 보존.
- STD·PRO: 각 계정의 인증 결과 보존, AE-only의 모델 키 미조회, hybrid의 설정 고정/secret 배제, 모델 catalog 계정격리·빈 키 보존, 대체 엔진 차단 정책 유지.

Node 명령 (`auth-web/`에서 실행):

```text
node --test tests/std-scene-recording-lipsync.cjs tests/std-motion-account-regression.cjs tests/std-scene-recording.cjs tests/std-lipsync.cjs tests/std-lipsync-api.cjs tests/std-scene-ae.cjs tests/std-motion-automation.cjs tests/std-content-identity.cjs tests/std-wuxia-clips.cjs tests/std-wuxia-mouth.cjs tests/std-wuxia-presentation.cjs tests/std-ambient-loop.cjs tests/std-production-engine-policy.cjs tests/std-video-models.cjs tests/std-policy.cjs
```

Python 명령 (루트):

```text
python -m pytest tests/test_ambient_loop.py tests/test_wuxia_state_clip.py tests/test_wuxia_mouth.py tests/test_native_sequence_clock.py -q
```

검사 로그는 격리 작업 폴더의 `motion-tests.log`, `motion-python-tests.log`, `motion-typecheck.log`, `motion-build.log`, `motion-browser-tests.log`, `motion-browser-baseline.log`에 있다. 시험 MP4와 baseline archive는 로컬 증거이며 제품 배포물/운영 영상이 아니다. 로그·빌드·미디어·archive는 커밋에 포함하지 않는다.

## 8. STD·PRO 영향 범위

이 변경은 계정 등급과 무관한 씬 저장 음성 검증 연결이다. 전체 음성/전체 제출, PRO 모델 등록·선택·암호화 저장, 계정 토큰/잔액/지급 정책, worker token/lease, 인증·소유권 검사 및 대체 엔진 활성화 정책은 변경하지 않았다. `requireStdUser`는 이 경로에서 membership에 따른 별도 gate를 제공하지 않으므로 “이번 수정으로 PRO 전용 모션 권한이 생김”이라고 볼 수 없다.

`membership` / `membership_tier`, 관리자 등급 변경 UI, 과거 desktop의 키/잔액 정책이 함께 존재한다. 현재 웹 scene endpoint의 기능 gate와 과거 desktop 요금제 설명을 혼동하지 않아야 한다. CTO의 별도 권한 설계 전까지 지금 정책을 보존한다.

## 9. 추가 개발이 필요한 기능

1. `ambient_loop/v1`, `editor_face_motion`, `wuxia_native_timeline`을 동일 render clock으로 소비하는 AE 독립 composition adapter.
2. 기존 pose/patch 준비 결과를 AI 재생성 없이 재사용할 수 있는 명시적 입력·검토·캐시 계약. 현재 editor face pose 준비는 local Codex 이미지 준비 및 검토를 포함한다.
3. 해당 adapter의 영상·오디오 시간표, source SHA, frame count, output review receipt 및 취소/복구 검증.
4. 필요 시 hair/cloth source segmentation·pose 제작 UX. 이미 있는 GIF/region/PNG patch 재생 및 리깅 코드는 재작성하지 않는다.
5. 통합 경로 완성 후 별도 승인하에 UI 선택·기능 권한·운영 policy 정리. 현재 `alternative_engines_enabled:false`는 그대로 유지한다.

이 항목들은 이번 작업의 실행 대상이 아니며 개발을 시작하지 않았다.

## 10. 다음 단계 권장 구현 방식

CTO 검토 후 기존 browser `exportWebMotion` 또는 기존 로컬 렌더 adapter 중 실행 환경에 맞는 하나에, 이미 고정된 프레임 samples/PNG patches를 읽는 작은 composition adapter를 붙이는 방식을 권장한다. 두 엔진을 동시에 신규 개발하지 않는다. 기본 원화 → 상태/카메라 → 영역 patch → 입/눈 → 텍스트 순서와 출력 보호 영역을 명시하고, 음성은 sample 정확도를 보존한 채 프레임에 결합한다. 24fps visual clock과 기존 audio SHA/row/scene binding을 공통 계약으로 유지한다.

첫 검증은 저장된 합성 fixture와 검토 완료 pose를 사용해 GIF + eye + hair/cloth + mouth가 같은 clock에서 정지/탐색/최종 MP4까지 일치하는지 확인한다. 기존 AE 결과와 frame 수·source 범위·음성 동기 비교를 통과한 후 별도 policy 변경을 검토한다. 외부 AI 영상 API를 필수 의존성으로 추가하지 않는다. 일반 dialogue gap은 실제 발화 끝→다음 onset 약 0.17초 지침을 따르되 이미 확정된 녹음을 임의 재타이밍하지 않는다.

## 11. 커밋 및 검토 방법

검토 브랜치: `codex/air-motion-phase1`. 시작점: `09b8c2a46d7bf0a85b39b54a6a1dea8cebcdb6e2`.

코드/테스트/본 보고서를 명시적으로 선택하여 로컬 커밋한다. 커밋 식별은 `git log -1 codex/air-motion-phase1`로 확인하며 최종 응답에 실제 SHA를 제공한다. 문서가 자기 자신을 포함하는 커밋 SHA를 미리 추정해 기록하지 않는다. `git diff 09b8c2a4..codex/air-motion-phase1`로 이번 범위만 검토할 수 있다. push, 운영 deploy, DB migration, worker 설치 배포는 수행하지 않는다.

## 12. 남은 문제 및 위험

- 시작 `main`이 기준 기능을 잃은 분기라는 점이 가장 큰 통합 위험이다. 별도 브랜치 결과를 보존하고 CTO가 원격 main 기준으로 검토해야 한다. 원래 미커밋 작업은 이번 커밋에 섞지 않았다.
- 씬 recording 내부 fingerprint가 v3가 되어 이전 합성 캐시는 다음 요청에서 한 번 다시 조립된다. 기존 녹음/캐시는 삭제하지 않으며 TTS 모델을 다시 호출하지 않는다. 요청 시 저장소 읽기 비용은 늘어난다.
- local recording ON은 대사 전체의 입모양 연결 또는 이미 검토된 동일 recording 영상이 필요하다. 좌표가 없거나 오래된 경우 실제 수정 대상으로 남겨 차단한다. 단순 ON으로 자동 얼굴 위치를 추정하지 않는다.
- `lipsync/route.ts`의 기존 전체 음성 기반 별도 영상 준비 API를 씬 recording 생성 API로 확장하지 않았다. 새 씬 저장 음성은 기존 editor 입모양 제작 경로로 연결하며, 전체 음성 선택과 충돌하면 우회하지 않는다.
- 구조화 검증은 실제 픽셀에서 얼굴 위치가 맞는지 자체적으로 증명하지 않는다. 워커의 원화 SHA, pose 픽셀 검토, 렌더 출력 receipt 검사는 계속 필요하다. 이번에는 실제 운영 미디어를 처리하지 않았다.
- AE 독립 렌더 통합, 설치 worker의 실제 채택, NVENC/GPU·외부 로컬 CLI 실행은 이번 완료 범위 밖이다. 문서 저장/로컬 커밋만으로 운영 채택을 주장하지 않는다.
- 기존 브라우저 UI 테스트 번들의 JSON default-import 오류는 baseline에서도 재현된다. CTO가 다음 테스트 기반 정비에서 수정할 수 있도록 기록하며 이번 제품 코드에 별도 우회는 추가하지 않았다.

MOTION-001 및 MOTION-002 이후 신규 엔진 개발·푸시·배포로 진행하지 않고 CTO 검토를 기다린다.
