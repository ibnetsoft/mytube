# AIR Motion MOTION-005 구현·검증 보고서

2026-12-04 KST · Repository `ibnetsoft/mytube` · 작업 폴더 `C:/Projects/air-motion-phase1`

브랜치 `codex/air-motion-phase1` · 시작 HEAD `342dba980d30c5132bb6bce28d9cffa0c664b136` · 구현 커밋 `147ff5b3fd7eae7447b88854df36b6dd4033e05d`.

**공통 Core에서 머리카락·옷자락 mesh 변형과 PSD 캐릭터 layer 안의 얼굴/GIF 합성을 구현했다. 1080p 24fps 실제 MP4 10초·60초 기술 시험과 디코딩 검증을 통과했다. 실제 작품 A·B는 동일 원화 SHA에 연결된 승인 자산 묶음 부족으로 미실행이다. 기술 fixture를 작품 품질 합격으로 대체하지 않는다.** 사용자 추정 진행률 55→70%는 일정 목표이며, 이번 기술 시험으로 실제 작품 검증까지 70% 달성했다고 확정하지 않는다.

운영 정책/queue 연결은 이번 범위에 없다. AE 기능은 보존했고, 운영 배포·DB 쓰기·push·merge·설치 파일 교체를 하지 않았다. MOTION-006 실행은 CTO 검토 대상이다.

## 1. 실제 변경 파일

구현 커밋의 제품 라이브러리·시험 코드 16개:

- `auth-web/lib/airMotionAnimation.ts`
- `auth-web/lib/airMotionCanvas.ts`
- `auth-web/lib/airMotionLayerCanvas.ts`
- `auth-web/lib/airMotionPlan.ts`
- `auth-web/lib/airMotionPreparedAdapter.ts`
- `auth-web/lib/airMotionRegions.ts`
- `auth-web/lib/stdWebMotion.ts`
- `auth-web/tests/air-motion-regions.cjs`
- `scripts/air_motion_005_asset_inventory.py`
- `scripts/air_motion_005_browser_qa.cjs`
- `scripts/air_motion_005_checks.cjs`
- `scripts/air_motion_005_media.py`
- `scripts/air_motion_005_prepare.py`
- `scripts/air_motion_005_verify.cjs`
- `scripts/air_motion_chromium.cjs`
- `scripts/air_motion_headless.cjs`

추가 문서: `docs/AIR_MOTION_005_IMPLEMENTATION_REPORT.md`. 전체 변경 diff: `docs/AIR_MOTION_005.diff` (시작 HEAD부터 보고서 커밋까지, binary 포함). diff 자체는 재귀 포함을 피하기 위해 생성 산출물로 보존한다.

`output/air-motion-005-20261204/`의 MP4·JSON·로그·이미지는 로컬 검토 산출물이며 Git의 기존 output 제외 정책을 유지했다. 기존 003B/004/Phase1 보고서와 diff는 수정하지 않았다.

## 2. 기존 코드 재사용과 실행 경로

| 기존 구현 | 이번 연결 |
| --- | --- |
| `stdRegionMotion.validateRegionMotions`, `regionTransform`, 내부 `motionPhase`/`motionAngle` | polygon/anchor/강도/주기/방향/phase 검증 및 source 좌표 변형 계산 |
| `stdWebMotionAdvanced.warpCanvas` → 기존 `drawMesh` WebGL | 준비된 hair/cloth PNG의 작은 alpha 범위만 mesh 변형. 새 shader/물리/그래픽 엔진 없음 |
| `stdWebMotion.readWebPsd`, `applyPsdRasterMask` | 기존 ag-psd 파서·blend·layer 순서·mask 처리 유지. raw raster와 별도 mask coverage를 추가 제공 |
| `webMotionGeometry`, `drawWebMotion` | 최종 캐릭터 layer와 얼굴/region patch에 동일한 layer pose/depth/camera 적용 |
| `airMotionAnimation`, `airMotionPlan`, `airMotionClock` | 기존 source state, face/GIF clock, global integer ledger와 canonical 검증 재사용 |
| `airMotionPreparedAdapter.preparedAnimation` | 기존 준비 자료에 bindings/regions를 부가 전달. 기존 face/audio/HOLD 검증 유지 |
| `regionLayerKey`, `ae_region_layers.build_layers/load_runtime` 계약 | 새 `regionPackageFromReviewed`가 기존 승인 상태·geometry key·저장 파일 role/SHA·clean plate를 확인한 패키지만 수용 |
| `ae_region_motion.prepare_layers` | 자동 분할·복원 거부를 **그대로 유지**. 승인 자산 생성기로 바꾼 것이 아님 |
| `stdAmbientLoop`, `worker/ambient_loop.py` | 기존 GIF 분해 PNG·duration/alpha/source/ROI 검증과 공통 ledger 선택 유지 |
| `scene_editor_recording/v1`, `lipSyncPlan`, `freezeFaceMotion` 등 | MOTION-002/004의 음성·화자·원화·HTTP409 경로 변경 없음 |

새 경로: `compileMotionPlan` → `validateAnimation`/`validateLayerRegions` → `evaluateMotionFrame` → `createMotionCanvasRenderer` → `createLayerComposer.compose` → `regionPoint`/기존 `warpCanvas` → 기존 `drawWebMotion` → RGBA binary bridge → FFmpeg `h264_nvenc` + AAC.

이 경로는 브라우저와 소유 Headless Chromium에서 같은 TypeScript를 실행한다. Python 신규 코드는 시험 자산/인벤토리/출력 검증 도구이며 production frame renderer가 아니다.

## 3. 머리카락 움직임 구현

새 `airMotionRegions.ts::regionPoint`가 기존 region matrix의 변위를 anchor 거리별 smoothstep 가중치로 적용한다. rootRadius 내부는 정확한 항등 변환, 끝부분은 강도·주기·방향·phase에 따른 반복 변형이다. 시작/종료는 1/4 주기의 완만한 envelope로 원위치에 연결한다. 회전·수평·수직·scale/hold를 기존 계약 안에서 사용한다.

새 `airMotionLayerCanvas.ts::regionProof`가 PNG bytes/SHA, 별도 mask와 alpha의 일치, exact polygon 안의 alpha, root coverage, 보호 영역 비침범, 보수적 swept envelope와 layer bounds를 확인한다. clean plate + 정지 region PNG 합성이 source reference를 채널 오차 1 이하로 재구성해야 한다. source 원본 자체를 warp하지 않는다.

이번 프로파일은 승인된 **exact alpha/분리 PNG**를 요구한다. 자동 contour/가려진 영역 자동 복원·부모 관절/bend/walk/restAngle 프로파일은 명시적으로 거부한다. 기존 Python 분해 결과라도 feather가 검증 polygon 밖으로 나가거나 크기/원화가 다르면 재검수 없이 자동 수용하지 않는다.

기술 C의 첫 4초에서 실제 디코딩한 보라색 hair 끝 ROI의 source X 범위는 11.31px, D는 11.24px였다. 실제 머리카락 실루엣/광택/복잡한 가림 품질을 증명하는 수치는 아니다. GIF role=hair는 기존 프레임 반복이고, 이번 region hair는 정지 PNG의 mesh 변형으로 구별한다.

## 4. 옷자락 움직임 구현

같은 RegionPackage에 role `cloth`를 두어 머리카락과 동시에 변형한다. mask/anchor/clean plate/protectedBoxes 검증이 동일하게 적용된다. 준비 자산이 도포·소매·치마·망토·띠 중 무엇인지는 제작자가 승인한 영역과 파일이 결정하며, 엔진이 신체를 자동 추정하지 않는다.

기술 C/D의 주황색 cloth 끝 X 범위는 각각 10.00px/9.88px였다. 수학적 anchor 검증과 실제 디코딩한 root 색/위치 검사 모두 통과했다. 얼굴·손·몸 보호는 제공된 보호 영역 및 보수적 이동 envelope에 근거하므로, 빠진 신체 보호 영역을 자동 판별했다고 주장하지 않는다.

## 5. PSD 및 패럴랙스 통합

`LayerBinding`은 PSD source ID, PSD 파일 SHA, target layer ID, full-document reference PNG, layer bounds, **unmasked raw RGBA SHA**, 별도 **raster mask alpha SHA**, 증거 SHA를 묶는다. runtime `bindingProof`는 실제 파싱한 layer와 bounds/hash를 비교하고, full-document reference가 해당 raw layer와 픽셀 단위로 같으며 layer 밖에 alpha가 없는지 확인한다.

캐릭터 patch를 source 좌표에서 해당 layer 내부로 이동해 합성한 다음 원래 mask를 한 번만 적용한다. 최종 layer의 left/top, opacity, blend, depth, pose는 그대로 `drawWebMotion`에 전달한다. 앞쪽 foreground layer가 얼굴을 다시 가리며, 얼굴을 화면 최상단에 올리지 않는다.

기존 pass-through 그룹의 절대 source 위치와 픽셀 layer 순서를 유지한다. 기존 renderer가 거부하는 그룹 mask/비기본 그룹 opacity·blend, clipping/vector mask/adjustment/effect 및 검증되지 않은 rig/advanced 효과는 계속 거부한다. 일반 parent rig/임의 그룹 변형을 새로 지원한 것이 아니다. PSD/face 차단은 검증된 binding이 있는 조합에만 해제했다.

C는 background/character/foreground 3개 layer, character 이동 + depth 0.3, foreground depth 0.7, camera pan/zoom을 동시에 사용했다. 50% mask 띠를 매 프레임 검사하여 이중 mask 적용을 배제했고, 입을 가리는 foreground ROI도 모든 프레임에서 유지됐다.

## 6. 얼굴 애니메이션 복합 적용

기존 expression/blink/mouth PNG와 cue/HOLD를 해당 캐릭터 layer에 붙인다. 같은 layer의 검증되지 않은 얼굴 box/time 중첩은 계속 거부한다. 얼굴 patch alpha가 source ROI 밖으로 나가면 거부하며, 원래 캐릭터 raw alpha로도 clip한 뒤 layer mask를 적용한다.

C의 표정 시험은 기존 004의 기술용 eyelid PNG를 별도 expression 시간 창에 선택한 것이다. 실제 작품의 미소·분노 등 다종 표정 PNG나 얼굴 전체 감정 연기의 품질을 검증한 것으로 확대하지 않는다.

layer별 합성은 source/clean plate → 호환되는 얼굴 patch → region PNG → 해당 layer의 GIF 순서로 구성하고, 최종 PSD 원래 z-order/blend/opacity/가림을 유지한다. 모든 씬을 한 화면 최상단 overlay 순서로 강제하지 않는다. 서로 가려야 하는 복잡한 얼굴/region 겹침이나 arbitrary interleaving이 검증되지 않은 패키지는 이 프로파일에서 허용하지 않는다.

state 변경 때 현재 sourceId/layerId에 연결된 package/face/GIF만 선택한다. 캐시는 자산 선택을 바꾸지 않으며 D의 11회 source 전환에서 이전 patch 잔류 검사는 통과했다.

기존 `compileFrozenMotionPlan`의 lipSyncPlan/화자·대사·음성/원화 검증과 미지원 AE preparation 차단은 유지한다. 새로운 PSD layer reference는 Core의 명시적 binding 계약으로 제공해야 한다. 기존 모든 AE PSD preparation을 자동 번역하거나 운영 웹 제출 경로에 바로 연결한 것이 아니다. 이 경계를 무시한 production enablement는 하지 않았다.

## 7. 실제 작품 자산 확보 현황

`output/air-motion-005-20261204/asset-inventory.json`에 로컬 `_dev/data/output/ae_layer_tests/assets`에서 선별한 723개 후보 경로와 bounded receipt/file 조사를 기록했다. 운영 DB·원격 storage를 조회하지 않았다. 모든 디스크/프로젝트에 자산이 없다는 결론은 아니다.

| 대상 | 실제 확인 | 결론/필요한 준비 |
| --- | --- | --- |
| 무협 3436 scene 44 | `_dev/3436-scene44-hair/master-receipt.json`, 분리 hair PNG 2개와 배경판, 기존 native.mp4. receipt source SHA `b6a8468e834ca910d7902479759f31ff55a7cf83184ce5313150d29b5723f19c`; 기존 구간은 36frame/1.5초 | receipt는 기존 결과의 근거이며 이번 승인 승격 아님. 같은 원화의 눈/3입/옷 mask/확정음성 row clock/GIF 패키지가 한 묶음으로 확인되지 않아 5–10초 A 미실행 |
| 저장 mouth PNG | `output/codex-local-console/prepared-mouths/db8d06105d1e7d77cbd8e8aa3e831ab1c09b0d5460b77b922a8785b9508e5f24/`에 closed/half/open와 receipt, 실제 PNG SHA 일치 | source-reference SHA `cbb4a81d03624837e5fde5c611d39c71e9e00d2a71eb7d15882fbbd9bcf66185`, scene44와 다르므로 붙이지 않음 |
| saved wuxia trial | `output/motion2d-research/wuxia-trial/saved-assets-trial/manifest.json`과 audio.bin | manifest의 D: 경로 background.png, mouth_closed/half/open.png, blink.png, hair.png 및 로컬 대응 파일이 없음 |
| PSD recovery draft | `output/codex-local-console/3384-scene-recovery-v3/layers-draft/*provisional-layer-package.psd` | draft를 승인으로 표시하거나 사용하지 않음 |
| 어린이 만화 B | 같은 source/기존 확정음성/화자/눈/입/표정/region plate를 묶은 승인 패키지를 이번 로컬 검사에서 확인 못함 | `comic-book-3197`은 제목 “마을에서 쫓겨난 며느리가 십 년 뒤 들고 온 보따리”의 다른 작품. 어린이 승인 사례로 사용하지 않음. 임의 씬 ID/화자/승인 기록을 만들지 않음 |

A의 다음 준비 대상은 scene44 또는 CTO가 선택한 동일 source의 기존 승인 5–10초 구간이다. 원화 원본과 SHA, 기존 확정 recording/row_timeline/scene_clocks, 같은 source의 3입/양눈/표정 receipt, 검수된 hair/cloth 분리 PNG·mask·clean plate, 승인 GIF ROI를 확보한다. 기존 1.5초 결과를 늘려 작품 시험을 완료 처리하지 않는다.

B는 실제 어린이 프로젝트/씬 ID와 기존 승인 원화·녹음 묶음을 먼저 지정해야 한다. 그 씬의 화자별 3입/눈/표정과 hair 또는 cloth package가 필요하다. `ae_region_layers.build_layers/load_runtime`의 승인 입력 경로를 사용하되 자동 분할/배경 생성으로 우회하지 않는다. 신규 유료 AI/TTS는 호출하지 않았다.

## 8. 실제 MP4 샘플

공통 경로에서 NVENC로 생성한 최종 검토 파일:

| 샘플 | 절대 파일 경로 | 프레임/재생시간 | 파일 크기 |
| --- | --- | --- | --- |
| C 기술 PSD 복합 | `C:/Projects/air-motion-phase1/output/air-motion-005-20261204/motion005-c-expression.mp4` | 240 / 10.000초 | 2,334,607 bytes |
| D 기술 다중 씬 | `C:/Projects/air-motion-phase1/output/air-motion-005-20261204/motion005-d-final.mp4` | 1440 / 60.000초 | 13,988,332 bytes |
| M004 동일 Plan 회귀 | `C:/Projects/air-motion-phase1/output/air-motion-005-20261204/motion005-regression.mp4` | 111 / 4.625초 | 247,543 bytes |

모두 1920×1080, H.264 + AAC, 24fps CFR. A 실제 무협/B 실제 어린이 작품 MP4는 미생성이다. 초기 c/d, determinism 진단 영상은 삭제하지 않고 보존하며 최종 CTO 판정은 위 c-expression/d-final을 사용한다. 취소 시험의 partial MP4는 정해진 취소 처리에 따라 제거됐다.

C SHA256 `b6c99607f1a5d53a953f40bfb6d978b2cde7a3dc78980287b75b56f95e1a759b`. D SHA256 `971c728a624594e29b57d6554a84d893d978db107a075e39e8257ac0e27592d6`.

## 9. 작품별 품질 검토

실제 작품 A/B: 자산/source 승인 연결 부족으로 미실행, 작품 품질 합격 판단 없음.

기술 C/D: 실제 MP4의 디코딩 contact sheet `decoded-contact-sheet.png`를 직접 확인했다. 보라색/주황색 사각형은 움직임과 alpha/anchor 판별을 쉽게 하는 기술용 region이며 사실적인 머리카락/옷자락 묘사가 아니다. 녹색 전경판이 입 일부를 가리는 것은 layer occlusion 시험용이다. 눈/입/GIF/카메라/region 변화와 state background 전환이 보이고 얼굴 ROI/전경 순서는 유지됐다. 실제 캐릭터의 해부학·섬세한 머리결·의상 주름·미술/감정 연기·다중 화자 작품 품질을 증명하지 않는다.

기존 음성은 변경하지 않았다. D에는 새 대사 없이 기존 약 4.586초 PCM을 처음에 배치하고 나머지를 기술 clock 시험용 무음으로 채웠다. 60초 내내 실제 작품 대사가 이어지는 시험이 아니다. 원래 발화 속도/단어/내부 pause를 수정하거나 0.17초 gap을 추가하지 않았다. 연출 지침의 실제 작품 완성 기준과 기술 fixture를 구분한다.

## 10. 프레임 및 음성 검증

`air_motion_005_media.py`가 MP4를 실제 디코딩하여 **C 240frame + D 1440frame 전체**에서 확인했다. 단순 manifest 성공 판정이 아니다.

| 항목 | C | D |
| --- | --- | --- |
| mouth open/half | 33 / 43 frames | 33 / 43 frames |
| 닫힌 눈 (blink/표정) | 16 frames | 48 frames |
| GIF frame 0/1/2 | 80/80/80 | 482/473/485 |
| source state 전환 | 0 | 11 |
| root/보호 얼굴/foreground/단일 mask 검사 | 각각 240/240 통과 | 각각 1440/1440 통과 |
| ROI 판정 오류 | 0 | 0 |
| PCM 상관 최대 위치 | 0 samples | 0 samples |
| 원본 녹음 상관 | 0.999981676 | 0.999981676 |
| 마지막 발화 100ms 상관 | 0.999991060 | 0.999991060 |
| video/audio presentation duration | 10.000 / 10.000 s | 60.000 / 60.000 s |

FFprobe rate/avg_rate 모두 24/1, sample duration은 MP4 stts timescale 24000에서 모든 video sample이 1000tick이다. AAC raw box에는 1024sample priming이 포함되므로 coded 총 tick을 그대로 presentation 길이로 오해하지 않았다. 실제 decoded PCM의 원본 발화와 마지막 발화 구간을 별도로 비교해 잘림/오프셋을 검사했다.

D의 global ledger 경계 `[0,244,487,730,973,1216,1440]`, fractional scene end `[10.13,20.26,30.39,40.52,50.65,60]`를 재사용했다. 씬별 재올림을 합산하지 않고 global 경계 차로 프레임 수를 정해 최종 누적 오차 0frame이다. 새로운 60초 녹음 계약이나 대사 retiming을 만들지 않았다.

C의 7개 선택 frame와 D의 3개 선택 frame에서 브라우저/헤드리스 RGBA SHA 및 frame state가 완전히 같고 역순 재생도 같다. 이 비교는 전체 1680 frame에 대한 무손실 RGBA 전수 비교를 뜻하지 않는다. M004 동일 Plan의 frame 0/55/110 SHA도 기존 출력 전 단계 hash와 일치했다.

## 11. 성능 개선 전후 비교

| 시험 | M004 보고 기준 | 이번 최종 관측 |
| --- | --- | --- |
| 4.625초 기본 | 11.10fps (overlap1) | 이번 기본 overlap1은 추가 재시험하지 않음 |
| 4.625초 overlap2 | 13.28fps | 동일 M004 Plan 17.38fps (6.385초 처리) |
| 10초 PSD 복합 C | 동일 fixture 기준 없음 | 15.53fps (15.455초 처리), 조건부 허용 범위 |
| 60초 | 21.16fps | 복합 D 26.32fps (54.711초 처리), 목표 24fps 초과 |

단일 측정이며 M004와 fixture 복잡도·OS 부하·시작 시점이 다르다. 위 차이를 정밀 통제 벤치마크나 모든 실제 작품에서의 속도 보장으로 주장하지 않는다. 초기 이번 C/D는 19.38/25.99fps였지만 최종 비교는 determinism 수정과 표정이 포함된 위 최종 수치를 사용한다.

| 최종 측정 | C (240f) | M004 회귀 (111f) | D (1440f) |
| --- | --- | --- | --- |
| Canvas 누적 시간 | 2934.0ms | 333.4ms | 9470.1ms |
| RGBA readback | 2790.5ms | 1051.5ms | 13872.9ms |
| bridge 응답 대기 누적 | 12759.1ms | 4322.0ms | 51987.6ms |
| producer 최대 보유 | 2 frames | 2 frames | 2 frames |
| receiver 최대 pending | 1 frame | 1 frame | 1 frame |
| 실제 encoder 인자 | h264_nvenc | h264_nvenc | h264_nvenc |

overlap 때문에 bridge 누적 시간이 Canvas/readback과 겹친다. 세 값을 더해 total time으로 해석하지 않는다. bridge 응답 대기에는 전송과 FFmpeg pipe backpressure가 함께 들어가며 순수 네트워크 속도 측정이 아니다.

개선한 범위는 source art 캐시 최대 2개/256MiB, patch 캐시 최대 32개/128MiB, layer work/crop 128MiB budget, 원래 SHA 검증 후 PNG decode 재사용, 정적 layer signature 캐시, 작은 region alpha 범위 mesh, 기존 overlap2 유지다. D에서 PSD decode=2, source cache hit=10, PNG decode=19, layer rebuild=1782/cache hit=1098을 관측했다. 프로세스 전체 RAM 상한이 이 캐시 budget의 합과 같다는 뜻은 아니다.

Chrome은 렌더 작업별 소유 프로세스와 임시 profile을 사용한다. D의 여러 씬은 같은 프로세스 안에서 실행되며, 서로 다른 프로젝트를 같은 Chromium에 합치는 pool은 만들지 않았다. RGBA는 기존 직접 HTTP binary 경로를 사용하고 CDP Network/Fetch 전송이나 프레임 순서 완화는 하지 않았다.

24fps 미달 C/짧은 회귀는 현재 조건부 허용 범위다. 병목은 고정 초기화·asset proof/readback과 bridge/encoder backpressure이며, 향후 승인 범위에서 lifecycle 비용 및 전송/읽기 비용을 분리 측정할 수 있다. 품질/해상도를 낮추거나 새 CUDA/Python 엔진으로 우회하지 않았다.

## 12. CPU/GPU/RAM/VRAM 측정

| 관측 | C | 회귀 | D |
| --- | --- | --- | --- |
| 소유 Node/Chrome/FFmpeg Working Set 합 최대 표본 | 1586.76MiB | 1968.50MiB | 1687.24MiB |
| Node RSS 최고 | 298.66MiB | 301.40MiB | 362.79MiB |
| CPU process-seconds 증가 / 관측 wall seconds | 약 3.24 cores | 약 3.70 cores | 약 3.52 cores |

2초 간격 Windows process 표본이며 종료된 자식/샘플 사이 peak를 놓칠 수 있다. CPU 값은 논리 코어 1개를 100%로 보는 합산 근사로, 시스템 전체 CPU %가 아니다. shared Chrome GPU process도 소유 instance의 SystemInfo PID 목록으로 조사했다.

RTX 5060 ANGLE D3D11이 실제 Canvas/WebGL renderer로 확인됐고 FFmpeg에 `h264_nvenc`를 지정한 실제 encode가 성공했다. 500ms 간격 nvidia-smi 공용 장치 표본 최대 GPU 21%, encoder 11%, VRAM 2749MiB였다. 다른 프로그램의 사용량도 포함되므로 이번 렌더 전용 VRAM이라고 단정하지 않는다. raw `final-gpu-telemetry.csv`, 소유 process 표본이 든 `final-benchmarks.json`, 요약 `benchmark-summary.json`을 보존한다.

## 13. STD·PRO 영향

권한·계정·토큰·production engine policy·PRO 모델 설정 파일을 수정하지 않았다. 기존 `alternative_engines_enabled:false`와 AE 기본 경로를 유지한다. scene 저장 음성/full final narration, SHA/화자/원화/HTTP409 검증은 기존 회귀를 통과했다.

기존 웹 UI에서 저장 PSD/녹음 → native MP4 → 업로드/관리자 검토의 **로컬 mock browser 회귀**가 통과했다. 운영 upload/DB/queue에 시험물을 등록한 것이 아니다. MOTION-005는 공통 library와 로컬 실행 경로의 구현이며, 운영 Worker/권한 gate 연결을 선행하지 않는다.

## 14. 성공·실패·미실행 테스트

| 구분 | 결과 / 근거 (`output/air-motion-005-20261204/`) |
| --- | --- |
| 기존 Node 156 + 새 region 12 | **168/168 PASS**, `node-tests-final.log` |
| 기존 Python 20 | **20/20 PASS**, `python-tests.log` |
| TypeScript | **PASS**, 순차 최종 `typecheck-final.log` (프로세스 exit 0) |
| Next 웹 build | **PASS**, `build-final.log` (exit 0; 기존 설정대로 lint skip) |
| 기존 브라우저 UI/1080p/vertical/취소 | **PASS**, `browser-ui.log` |
| 기존 Plan 0.1/0.2, canonical/requiredFeatures | **PASS**, 기존 Core 및 새 Node 회귀 |
| root/phase/period/direction/반복 경계/source 보호 | **PASS**, Node + 전체 decoded ROI |
| 실제 PSD raster/mask SHA, alpha, clean plate, 보호영역 위반, unbound PSD, source bytes 변조 | **7/7 거부 PASS**, `browser-negative-tests.json` |
| C/D MP4 효과/입·눈/GIF/state/occlusion/CFR/audio | **PASS**, `media-verification.json`와 각 ffprobe JSON |
| 최종 Core 브라우저/헤드리스 frame 비교 | **PASS**, `current-frame-check.log`, `current-c-expression.json`, `current-d-final.json` |
| 실행 중 취소/partial 제거/소유 process 정리 | **PASS**, `cancellation.json`; close 동시 호출은 같은 cleanup Promise를 기다림 |
| STD·PRO/기존 HTTP409/음성·화자 충돌 | **PASS**, 관련 Node 회귀 |
| 실제 작품 무협 A/어린이 B/다중화자 작품 | **미실행**, §7 자산·승인 연결 부족 |
| 일반 body rig/그룹 mask/기타 advanced PSD | **지원 안 함**, 기존 명시적 거부 유지 |
| AfterFX/aerender 실행·유료 API·신규 TTS | **이 작업에서 각 0회**. renderer 계측과 실행 경로에 근거; 다른 사용자 프로그램의 전역 활동 감사라는 뜻은 아님 |

초기 실패와 수정 증거도 숨기지 않는다. 처음 sparse browser와 sequential headless의 RGBA hash가 달랐고, 확인한 픽셀 차이는 최대 1/channel였다. Chrome Canvas backend 자동 전환을 막기 위해 export용 CPU readback Canvas를 처음부터 만들고 source/patch copy도 고정했다. 수정 후 선택 frame과 역순 비교가 완전 일치했다. `debug-a.png/debug-b.png`와 `motion005-c-expression-before-determinism.mp4` 등 진단 산출물은 보존한다.

한 차례 build와 typecheck를 병렬 실행했을 때 build가 `.next/types`를 재생성하면서 typecheck에 TS6053 generated-file missing이 발생했다 (`typecheck.log`). 제품 TS 오류로 처리하지 않고 build 뒤 순차 typecheck를 수행해 최종 PASS를 확인했다. Python/new Node/negative tests의 최종 실패는 없다. 위 미실행 항목을 통과 수에 합산하지 않는다.

재현 명령은 저장소 루트에서 기술 fixture용 **새 출력 폴더**를 사용한다. 기존 MP4를 덮어쓰지 않는 guard를 유지한다.

```powershell
python scripts/air_motion_005_prepare.py output/air-motion-005-recheck
node scripts/air_motion_005_verify.cjs output/air-motion-005-recheck
node scripts/air_motion_005_checks.cjs output/air-motion-005-recheck
node scripts/air_motion_005_browser_qa.cjs output/air-motion-005-recheck
python scripts/air_motion_005_media.py output/air-motion-005-recheck C:/Projects/에어스튜디오/LongformGenerator/_dev/vendor/ffprobe/ffprobe.exe
```

기존 004 시험 자산/녹음을 의존하며 새 AI/TTS를 생성하지 않는다. asset inventory는 `python scripts/air_motion_005_asset_inventory.py` (기존 bounded 후보 목록을 입력으로 사용)로 재확인한다. 웹 build는 기존 로컬 build용 loopback placeholder 환경을 사용해 운영 서비스에 연결하지 않았다.

## 15. 남은 기술적 문제

- 실제 승인 hair/cloth/face/PSD 자산 조합과 작품의 정서·연기·해부학 품질은 A/B에서 검증해야 한다. 현재 C/D 사각형 fixture 결과로 이를 주장할 수 없다.
- 부드러운 mesh는 실제 cloth physics/충돌/가려진 뒷면 복원을 제공하지 않는다. 큰 각도나 접힌 소매/신체와 겹치는 영역은 현재 보수적 검증에서 거부될 수 있다.
- 승인 exact alpha와 clean plate 재구성, full-document raw reference, PSD mask/raster hash가 필요하다. 기존 AE 준비물이 이 요건을 충족하지 않으면 무조건 자동 호환되지 않는다.
- 원본 blend/z-order는 보존하지만 임의 hierarchy rig/복합 group mask/face-region 중첩/자동 actor 분리는 지원 범위 밖이다.
- amplitude closed/half/open 립싱크는 음소 인식이 아니며 발음별 자음/모음·치아/혀·연기 표정의 정밀 동기를 보장하지 않는다. 나레이션/다른 화자는 기존 range·speaker 계약으로 차단한다.
- 표본 GPU/CPU/RAM 측정과 선택 RGBA 비교의 한계, single-run 성능 변동은 §10–12와 같다. 전체 프로젝트/고해상도 PSD의 실사용 성능 보장은 아니다.
- 실제 브라우저 UI의 운영 제출이나 운영 Worker 연결은 하지 않았다. 기존 unsupported preparation/HTTP409를 제거하지 않았다.

## 16. MOTION-006 권장 범위 (미실행)

CTO가 이번 코드·샘플·실제 자산 부족을 검토한 뒤, 승인된 A/B target scene package 확보와 작품 품질 검증을 우선한다. 운영 Worker 연결이 승인되는 경우에만 소유 작업 snapshot, 승인 receipt/asset hash, bounded cache/취소/격리, 기존 권한·계정 정책을 유지하는 adapter를 연결한다. shadow/local 검증 → source-bound 작품 출력 검수 → 별도 운영 승인 순서가 적절하다. 이번 작업에서 queue/policy를 켜거나 다음 단계 구현을 시작하지 않았다.

## 17. 로컬 커밋 SHA와 검토 자료

- 구현: `147ff5b3fd7eae7447b88854df36b6dd4033e05d` (`feat(motion): integrate reviewed region meshes and PSD face layers`).
- 이 보고서는 후속 문서 전용 커밋에 저장한다. 최종 보고서 HEAD는 완료 응답과 검토 bundle manifest에서 확인한다. 자신의 SHA를 본문에 재귀 삽입하지 않는다.
- 전체 diff: `C:/Projects/air-motion-phase1/docs/AIR_MOTION_005.diff`.
- 상세 benchmark: `C:/Projects/air-motion-phase1/output/air-motion-005-20261204/final-benchmarks.json`.
- 요약/자원: 같은 폴더 `benchmark-summary.json`, `final-gpu-telemetry.csv`.
- 프레임·음성/브라우저 증거: 같은 폴더 `media-verification.json`, `browser-negative-tests.json`, `current-c-expression.json`, `current-d-final.json`, `decoded-contact-sheet.png`, `cancellation.json`.
- A/B 부족한 파일·source 관계: 같은 폴더 `asset-inventory.json`.
- 원본 문서 보존: 같은 폴더 `preservation.json`.

기존 감사/통합계획/Phase1/003B/004 검토 문서의 사전 SHA256 7개가 일치했다. 로컬 main HEAD `e92e4e332031e78a53264bd69ce015dd64eac2e9`는 유지했다. 원본 작업 폴더의 status는 최초 86 M/711 D/403 untracked, 후속 관측은 88 M/711 D/407 untracked였다. 이 작업은 원본 tree에 쓰기/정리/reset/checkout 명령을 수행하지 않았으며, 관측 차이를 이번 작업 변경으로 포함하거나 되돌리지 않았다. 검토용 별도 작업 폴더의 기존 미추적 문서 5개도 보존했다.

## 18. 롤백 방법

운영 배포가 없어 운영 rollback 대상은 없다. 승인된 로컬 롤백 시 작업 브랜치 또는 별도 검토 브랜치에서 `git revert 147ff5b3fd7eae7447b88854df36b6dd4033e05d`로 **구현 커밋만** 되돌린다. 필요하면 보고서 커밋은 별도로 관리하며 검토 MP4/JSON/기존 원본은 보존한다. local main reset/clean/강제 push/임의 merge를 사용하지 않는다.

MOTION-005 범위 작업을 종료하고 CTO 검토를 기다린다.
