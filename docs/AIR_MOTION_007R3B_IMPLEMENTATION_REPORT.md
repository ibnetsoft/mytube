# AIR Motion MOTION-007R3B 구현·검증 보고서

작성일: 2026-12-05 KST. 저장소 `ibnetsoft/mytube`, 작업 폴더 `C:/Projects/air-motion-phase1`, 브랜치 `codex/air-motion-phase1`.

기준 HEAD: `b70bf70b4ce7550cf98db4d84133439e7076d585`. 구현 커밋: `f7a5565143d95446f27981e22186cb01f020b0e1`.

## 1. 결과와 판정 범위

기존 Python 실패 184건을 32개 근본 원인으로 전수 분류했다. A(신규 Motion 회귀) 0, B(기존 제품 결함) 6, C(환경·의존성) 10, D(오래된 시험 계약) 166, E(현재 출시 경로와 독립적인 기존 결함) 2, UNKNOWN 0이다. 분류는 같은 오류의 기준 재현뿐 아니라 실제 현재 호출 경로·보호 계약을 확인한 결과다. 각 테스트 함수, 원문 오류, 기준별 오류와 결과, 제품 파일, 영향 및 제한은 `docs/AIR_MOTION_007R3B_FAILURE_MATRIX.json`에 보존했다.

수정 후 원래 184건 중 14건 통과, 170건 실패다. 14건은 제품 결함 6건, 미사용 helper 계약 6건, 단위시험 fixture 1건, 짧은 격리 경로에서 통과하는 기존 Windows 경로 시험 1건으로 나뉜다. 마지막 1건을 제품 코드로 고쳤다고 계산하지 않는다. 긴 경로에서는 같은 오래된 assertion 실패가 재현된다.

확인된 이번 출시 경로의 P0/P1 실패는 수정 후 남지 않았으나, 이것은 전체 기능의 무결함 또는 출시 승인을 의미하지 않는다. **출시 차단은 유지한다.** 남은 Python 170건 및 추가 Node 24건의 제외 후보에 대한 CTO 승인과 STD 실제 웹 UI 검증 판단이 필요하다. MOTION-007 최종 완료, 실제 작품 품질 승인 및 MOTION-008 착수를 선언하지 않는다.

## 2. 기존 실패 184건과 근본 원인

A/B/C/D/E의 의미는 CTO 지시와 같다. B의 두 그룹은 공유 제작 준비·결과 등록에 직접 영향을 주므로 P1으로 수정했다. 나머지는 이번 출시 경로에 한정한 P2/제외 검토 후보이며, 기존이라는 이유만으로 허용하지 않았다. 32개 그룹 요약과 184개 테스트별 결과를 보고서 뒤에 수록했다. JSON에는 오류 메시지 전체와 세 기준별 재현 결과도 포함한다.

주요 근거:

- 무음 영상 계약: 기존 공통 helper는 `no audible dialogue`와 legacy `no dialogue`를 모두 허용하지만 세 검증기는 후자만 인정했다. 정상 입력 거부를 수정했다.
- 결과 무결성: metadata·주인공 identity·음악 prompt 생성 실패나 불완전 응답이 임의 내용으로 채워져 완료될 수 있었다. 실제 성공 경로는 보존하고 실패를 등록 전에 전달한다.
- 음악 Worker: 실제 dispatcher에 CLAIMED → PREPARING 단계가 없어 다음 상태 전이가 실패했다. 격리된 실제 SQLite job store로 정상 완료·빈 응답·일부 누락·provider 오류를 검사했다.
- 번역 22건은 구형 Python 함수 인자/제거된 helper 및 provider fallback 기대다. 현재 웹의 queue/로컬 Codex 번역 경로를 과거 AI API 경로로 되돌리지 않았다.
- 얼굴 좌표 6건은 workflow project 소유권 join이 없는 fixture, 정밀화 3건은 단일 응답을 모든 단계에 재사용한 fixture다. 실제 소유권·화자·crop 좌표 보호를 제거하지 않았다.
- GCS/서명 stream 이전의 저장소 기대, 의도적인 410 endpoint 종료, 설정 확인 409, 비활성 EffectCraft/FilmCraft 기대 및 UI source 문자열 검사는 실제 현재 계약과 구분했다. 운영 정책을 활성화하지 않았다.
- SQLite 7건은 격리된 retired 앱 DB의 schema fixture 누락이다. bulk upload는 실제 진단 응답이 `500 / no such table: projects`였다. 운영 DB로 연결해 통과시키지 않았다.
- E 2건은 retired `app.routers.music.render_music_playlist`의 실패 뒤 임시 concat 파일 정리 문제다. 현행 auth-web/Worker의 해당 endpoint 호출 참조가 없음을 확인했다. 구형 앱 자체가 정상이라고 판정하지 않았고 CTO 제외 검토 대상으로 남겼다.

## 3. 기준 커밋 비교

`git archive`로 읽기 전용 커밋 사본을 별도 output 폴더에 추출했다. 기존 main/작업 브랜치를 reset·clean·merge하지 않았다. 동일 Python 3.13.5, Node v24.5.0 및 설치 의존성을 사용하고, **같은 현재 184개 테스트 ID와 모듈**을 각 역사적 제품 코드에 적용했다. 각 커밋의 자체 전체 시험 결과라고 표현하지 않는다.

| 기준 | SHA | 수집 | 통과 | 고유 실패 | skip | collection error |
|---|---|---:|---:|---:|---:|---:|
| MOTION 이전 | `50d4716b763d35333bee0f20d155ccb4e8324348` | 184 | 1 | 183 | 0 | 0 |
| MOTION-006 | `f377acca357f17f9f29ea7d0a94f834477c027ed` | 184 | 1 | 183 | 0 | 0 |
| MOTION-007R3 | `b70bf70b4ce7550cf98db4d84133439e7076d585` | 184 | 1 | 183 | 0 | 0 |

세 기준의 실패 ID 183개가 일치했다. 실패 report 수는 subtest를 포함하면 각 184개다. 나머지 manga 시험은 세 기준 모두 짧은 경로에서 통과한다. 동일 제품 파일 SHA를 확인하고 긴 경로를 통제해 다시 실행하니 세 기준 모두 `native-layer-requests != requests`라는 옛 경로 literal assertion으로 실패했다. 원래 R3 결과와 환경 차이를 숨기지 않는다.

근거: `output/air-motion-007r3b-20261205/baseline-inventory.json`, `baseline184-A/B/C/pytest-results.json`, 대응 로그, `long-path-source-proof.json`, `long-path-verified-0/1/2/pytest-results.json`. Windows TEMP/TMP/LOCALAPPDATA, Worker home 및 SQLite를 모두 output 내부로 격리했다. 네트워크/AE 실행 audit를 적용했고 실제 운영 DB·인증 정보는 사용하지 않았다. 초기 R3의 AppData 격리 한계가 있는 실행을 기준 증거로 사용하지 않았다.

## 4. P0/P1/P2와 실제 수정 파일

제품 수정은 다음 세 파일에 한정한다.

| 파일 | 수정 및 이유 |
|---|---|
| `services/generation_quality_gate.py` | 기존 공통 무음 영상 guard 재사용; 정상 계약 입력 거부 수정 |
| `worker/codex_content_runner.py` | 동일 공통 guard 검증; 나머지 길이·카메라·음성 금지 조건 유지 |
| `worker/hermes_worker.py` | guard 정규화/검증, 합성 대체 결과 등록 차단, 원본 identity 유지, provider credit 오류 전달, 음악 상태 전이·전체 task 수 검증 |

검사·증거 도구 변경:

- `tests/test_source_topics.py`: 영속성 단위시험에 지침 저장소 fixture만 추가. 원래 assertion을 유지하고, 실제 지침 저장소 실패 때 모델 실행·완료·승인을 막는 negative test 추가.
- `tests/test_motion_release_generation_integrity.py`: 정상·부정 결과 및 실제 job store 상태 전이 17건.
- `auth-web/tests/std-motion-release-assets.cjs`: 실제 자산 GET handler를 실행하는 소유권·서명 순서·비밀값 비노출 경계 6건.
- `scripts/air_motion_007r3b_baselines.py`, `air_motion_007r3b_pytest.py`, `air_motion_007r3b_matrix.py`, `air_motion_007r3b_browser.cjs`, `air_motion_007r3b_cancel.py`: 격리 비교·전수 결과·근거 생성·오프라인 UI·실제 취소 검증.
- 문서: 본 보고서와 `docs/AIR_MOTION_007R3B_FAILURE_MATRIX.json`.

9개 legacy private fallback helper에는 명시적 거부를 추가했다. 실제 호출 부재는 `inactive-fallback-callgraph.json`으로 기록했다. 기존 역사적 본문은 대규모 삭제·정리를 피하려고 남겼다. 정상 생성 기능을 OFF한 것이 아니며 실제 정상 응답·사전 확정 identity·음악 완료 경로가 별도로 통과한다. strict planner helper의 `True`는 **성공 강제 처리 아닌 실제 검증 결과를 요구한다는 조건**이다. 기존 실제 planner의 강제 검증 계약을 반영한다.

## 5. 보안 및 결과 무결성 회귀

기존 R3의 인증·프로세스 종료·재시도 negative regression을 유지했다. 인증 없는 요청, 다른 사용자 프로젝트/자산, 임의 Drive fallback, ETag를 이용한 소유권 우회, 서명 전 소유권 확인, 응답의 service credential 비노출을 검사했다. 실제 user auth 및 저장소 호출은 시험 fixture로 격리했다.

provider 오류/credit 부족/빈 응답/불완전 task·identity가 임의 결과·파일·COMPLETED로 바뀌지 않는다. 정상 생성 결과는 그대로 보존된다. 새 검사에서 모델 provider는 mock이며 유료 API/TTS 호출은 없다. 기존 SHA·HTTP409·lease·중복 완료·취소·복구 검사는 유지했다. 권한/토큰/PRO 모델/운영 policy 변경은 없다.

실제 native job을 25프레임 이상 진행한 뒤 기존 취소 계약으로 취소했다. 결과는 CANCELED, 완료 결과/MP4/partial 파일 없음, 소유 자식 프로세스 잔존 0이다. PID와 생성 시각으로 소유 범위를 확인했으며 다른 프로세스를 종료하지 않았다. 근거: `native-cancel/cancel-evidence.json`.

## 6. 수정 전후 전체 Python 결과

| 범위 | 수집 | 통과 | 고유 실패 | skip | collection error |
|---|---:|---:|---:|---:|---:|
| 기존 R3 전체 | 2,335 | 2,144 | 184 | 7 | 0 |
| 이번 최종 전체 | 2,353 | 2,176 | 170 | 7 | 0 |
| 필수 Python | 34 | 34 | 0 | 0 | 0 |
| R3 원래 수정 대상 | 35 | 35 | 0 | 0 | 0 |
| 최종 중요 gate 묶음 | 148 | 148 | 0 | 0 | 0 |

최종 전체는 2,353개 모두 실행했고 setup/teardown error 0, xfail/xpass 0이다. 실패 report는 171개로 고유 실패 170개와 다르다. 번역 unittest의 실패 subtest와 부모 report가 함께 기록된 결과다. 기존 AE 의존 skip 7개를 유지했고 신규 skip/xfail은 추가하지 않았다. 170개는 모두 원래 184개 집합 안에 있으며 새 실패 ID가 없다. 본문 통계는 마지막 `full-final-verified/pytest-results.json`을 기준으로 한다. 실행 종료 코드는 실패가 남아 있으므로 1이다.

증가한 수집 18개는 새 generation integrity 17개와 지침 저장소 실패 1개다. 검사 범위를 줄이거나 실패를 삭제하지 않았다. `required-and-original35.json`에는 필수 및 기존 35개 각 테스트 결과가 있다. `tested-source-match.json`은 최종 전체 실행의 격리 소스와 실제 수정 파일 일치를 확인한다.

초기 조사 중 long-path probe의 parent 폴더 누락 및 취소 도구의 미설치 psutil 의존성으로 검사 시도가 실패했다. 폴더 준비와 Windows 기본 CIM으로 도구를 고쳤고 재실행 근거를 별도로 보존했다. 이 중간 실패를 제품 실패나 최종 통과 결과로 합산하지 않았다. source/bulk 진단 wrapper는 원래 실패 assertion을 그대로 실행하므로 의도적으로 실패하며 원인 확인 자료다.

## 7. Node 및 웹 회귀

| 범위 | 테스트 | 통과 | 실패 | skip |
|---|---:|---:|---:|---:|
| CTO 지정 기존 Node | 195 | 195 | 0 | 0 |
| 신규 자산 경계 | 6 | 6 | 0 | 0 |
| 추가 제작 경계 14개 파일(위 6개 중복 포함) | 63 | 39 | 24 | 0 |
| 실행 Node 고유 합집합 | 258 | 234 | 24 | 0 |

필수 201개 통과 로그: `node-required-verified.log`. 추가 범위는 `node-additional-files.json`, `node-release-boundaries.log`, `node-current-submission.log`, `additional-node-comparison.json`을 참조한다. 전체 저장소의 모든 Node 검사를 실행했다고 주장하지 않는다.

추가 24건은 시험 loader가 `@/lib/stdRenderReadiness`, `./stdGeneratedSfx`를 제공하지 않거나 `{}` mock 때문에 `freezeGeneratedSfx is not a function`이 발생한다. 의도한 assertion 이전의 시험 harness 의존성 문제(C)다. 같은 현재 14개 모듈을 세 역사 기준에 적용해 각각 **63/39/24/0, 동일 실패 24건**을 확인했다. mock을 보완한 뒤 도달할 다른 assertion까지 모두 올바르다고 추정하지 않는다. 제품에서 실제 모듈을 제거하거나 구형 EC/AE 경로를 활성화해 맞추지 않았다. 현재 준비 PSD→기존 AE 제출 파이프라인 13개 및 pipeline status 4개 등은 별도 통과한다.

TypeScript typecheck와 웹 production build는 통과했다(`typecheck.log`, `web-build.log`). Worker 오프라인 UI는 실제 dashboard HTML/JS를 브라우저에서 실행해 local credit retry POST 1회·modal 닫힘, central/canceled retry 숨김, pageerror 0을 확인했다. 모든 네트워크를 fixture로 처리하고 외부 D3 요청을 차단했다. 이는 실제 STD 웹 UI 성공을 대신하지 않는다.

## 8. STD 실제 웹 UI 실행 결과

**미실행 유지 — 사용자가 직접 실행 불가 및 미실행 유지를 명시했다.** 사용자의 전용 서버 실행 승인을 받은 후 일반 실행 절차로 요청했지만 실행 도구가 프로세스 생성 전에 `blocked by policy`로 거절했다. 상세 자동 차단 사유는 제공되지 않아 **UNKNOWN**이다. 사용자에게 직접 실행 방법을 안내했으나 직접 실행 불가 응답을 받았다. 이후 다른 shell·도구·서버로 우회하지 않았다.

- 정확한 명령: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3027`
- 작업 폴더: `C:/Projects/air-motion-phase1/auth-web`
- 환경 변수 이름: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_TELEMETRY_DISABLED`. 비밀값은 기록하지 않는다.
- 주소/포트: loopback `127.0.0.1:3027`.
- 목적: 운영 서비스를 호출하지 않는 시험 데이터 기반 실제 STD UI 검증.
- 실행에 필요한 조건: 실행 제공자의 정식 허용 또는 사용자 직접 시작. 사용자의 작업 승인은 이미 있었으며 반복 승인을 요청하지 않았다.
- 현재 실제 실행 가능 여부: 불가. 근거는 `std-ui-execution.json`.

STD 실제 사용자 제작 E2E, 실계정 PRO 동작 및 운영 클라우드·queue 연동은 미실행이다. API unit/타입/build 검사를 이러한 E2E의 성공으로 계산하지 않는다.

## 9. STD·PRO 및 기존 Worker 영향

공유 준비·등록 경로의 올바른 입력 거부 및 거짓 대체 결과 문제를 수정했다. STD/PRO 설정·모델·토큰·권한은 변경하지 않았다. 불완전한 사전 캐릭터 정보는 합성 identity로 메우지 않고 필요한 source 필드를 명시하여 실패한다. 기존 데이터가 이런 보완에 의존했다면 운영자가 실제 정보를 준비한 뒤 재시도해야 한다. 현재 데이터 전체에 대한 운영 조사는 수행하지 않았다.

기존 AE 코드/설치 파일과 제작 역할을 보존했다. AE 제출 계약 검사는 통과하지만 AfterFX/aerender 실행은 0회이며 설치형 AE 실제 렌더 성공은 이번 결과가 아니다. 기존 Worker 로컬 job store·복구·취소·인증 검사를 통과했고 native 실출력과 실제 취소를 확인했다. 운영 Worker 설치·queue 등록·실계정 결과 업로드는 수행하지 않았다.

## 10. 신규 Motion Engine 및 최소 영상 회귀

Plan/Canvas/프레임·음성 시계/encoder 구현을 수정하지 않았다. Worker 준비·결과 등록 영향에 맞춰 기존 10초 A-blink 입력으로 NVENC 및 CPU fallback을 실제 실행했다. 기존 15분 영상을 다시 제작하지 않았다.

| 항목 | NVENC | CPU fallback |
|---|---:|---:|
| 실제 encoder | h264_nvenc | libx264 |
| 프레임/규격 | 240 / 24fps CFR / 1920×1080 | 동일 |
| 영상·음성 presentation 길이 | 10초 / 10초 | 동일 |
| 전체 Worker 소요 | 25.889초 | 30.450초 |
| 전체 처리 FPS(검증 포함) | 9.27 | 7.88 |
| 출력 bytes | 1,394,868 | 1,287,335 |
| 결과 | COMPLETED, 실제 receipt | COMPLETED, 실제 receipt |

두 출력 모두 전체 decode 및 기존 output verifier를 통과한다. 동일 Plan 및 frame 0/120/239의 encode 전 RGBA hash가 이전 A와 일치한다. 3프레임 hash를 모든 프레임의 픽셀 일치 또는 작품 시각 품질 승인으로 확대하지 않는다. CPU 시험은 격리된 시험 설정에서 NVENC 장치 실패를 유도하여 실제 실패→libx264 성공의 두 encoder 시도를 기록했다. 기존 원본 audio는 호흡·효과음이며 대사 립싱크 성공이 아니다.

샘플:

- `output/air-motion-007r3b-20261205/native-nvenc/motion007r2-A-timing-probe.mp4`
- `output/air-motion-007r3b-20261205/native-cpu-fallback/motion007r2-A-timing-probe.mp4`

`native-benchmark-summary.json`, 각 `timing-comparison.json`, `job-result.json`에 초기화·합성·readback·bridge·인코딩·검증·자원 표본과 SHA를 보존했다. 이번 측정은 짧은 회귀의 전체 비용이며 과거 5분/15분 순수 렌더 FPS와 직접 비교하지 않는다. 12fps 미만은 짧은 작업의 준비·검증 비용과 bridge 지배 비용으로 설명되며 성능 최적화는 이번 범위에서 수행하지 않았다. NVENC Worker 검증 5.083초, render 18.601초, Canvas 0.228초, readback 2.814초, bridge 11.933초다. CPU는 검증 2.893초, render(encoder 실패 재시도 포함) 25.503초다. 계측 구간은 포함 관계가 있어 단순 합산하지 않는다.

기존 15분 MP4, 실제 무협 MP4 5종 및 원본을 SHA 재확인해 보존했다(`preservation.json`). 15분 시험의 4.59초 호흡·효과음 이후 무음을 실제 장편 대사 검증으로 기록하지 않는다.

## 11. 남은 실패·미실행과 출시 차단

Python 남은 170건: C 9, D 159, E 2. 추가 Node 실패 24건: C. 원문 실패와 테스트 ID는 JSON 및 뒤의 표에 전부 남겼다. 예외 무시·삭제·assertion 약화·근거 없는 skip은 하지 않았다. 독립성은 이번 native 출시 경로에 한정한 판정이며 모든 기존 기능이 정상이라는 판정은 아니다.

남은 차단/승인 사항:

1. CTO가 32개 원인과 남은 실패의 실제 영향·제외 근거를 검토하고 제외 허용 여부를 결정해야 한다. Codex는 제외나 출시 승인을 확정하지 않았다.
2. STD 실제 웹 UI와 실제 사용자 제작 E2E는 미실행으로 유지한다. 오프라인 Worker UI/API unit으로 대체하지 않는다.
3. 실제 무협 시각 품질 승인, 실제 대사 립싱크, 어린이 만화 실제 제작, 실제 장편 대사는 기존 상태를 유지한다. 이 단계에서는 신규 작품 자산·품질 개발을 하지 않았다. R4의 별도 범위다.

MOTION-007R3B의 코드·분류·검증 자료를 제출하고 CTO 검토를 기다린다. 전체 제품 무결함, MOTION-007 최종 완료 또는 출시 승인으로 표시하지 않는다.

## 12. 보존·작업 제한 준수

로컬 main은 `e92e4e332031e78a53264bd69ce015dd64eac2e9` 그대로다. 기존 미커밋 문서 12개와 기존 영상·원본 등 주요 10개 파일의 SHA가 일치한다. R3B 검사는 별도 소스 사본/Worker home/DB/임시 폴더에서 실행했다. 기존 설치 파일/운영 DB/운영 queue/policy/PRO 모델을 변경하지 않았다. push·merge·운영 배포·After Effects·유료 API·신규 TTS 호출은 수행하지 않았다. 새 엔진/새 기능/MOTION-008은 개발하지 않았다.

## 13. CTO 검토 자료

기본 폴더는 `C:/Projects/air-motion-phase1/`다.

- 본 보고서: `docs/AIR_MOTION_007R3B_IMPLEMENTATION_REPORT.md`
- 전수 분석: `docs/AIR_MOTION_007R3B_FAILURE_MATRIX.json`
- 전체 binary diff: `docs/AIR_MOTION_007R3B.diff` (기준 b70bf70b → 보고서 포함 최종 HEAD)
- 검토 ZIP: `output/AIR_MOTION_007R3B_CTO_REVIEW.zip`
- 원본 검사 자료: `output/air-motion-007r3b-20261205/`

ZIP에는 보고서/분류/diff, 최종·기준별 검사 로그/JSON, Node 추가 실패, UI 미실행 근거, 권한·취소·Worker UI 증거, 10초 MP4 2종 및 실제 receipt/계측을 포함한다. 소스 전체 사본/node_modules/Worker DB/인증 파일 및 기존 447MB 장편 파일은 포함하지 않고 보존 경로/SHA로 참조한다.

## 14. 로컬 커밋

구현·검사 커밋: `f7a5565143d95446f27981e22186cb01f020b0e1`. 본 문서 및 실패 JSON은 후속 문서 커밋으로 분리한다. 보고서가 자기 자신을 포함한 commit SHA를 가질 수 없으므로 최종 보고서 포함 HEAD와 두 commit 목록은 검토 패키지의 `review-manifest.json`에 기록한다. 원격 push는 하지 않는다.

## 15. 롤백 방법

기존 미커밋 문서와 시험 원본을 보존한 상태에서 CTO가 롤백을 지시하면 `git revert f7a5565143d95446f27981e22186cb01f020b0e1`로 구현만 되돌린다. 필요하면 manifest에 기록된 보고서 커밋도 별도로 revert한다. reset/clean/강제 push/기존 main 변경을 사용하지 않는다. output 영상·로그는 검토 증거로 남기며 삭제하지 않는다. revert 자체는 이번 작업에서 실행하지 않았다.


## 부록 A. 근본 원인 32개 요약

| 그룹 | 분류/우선순위 | 기존 실패 | 수정 후 통과/실패 | 원인 |
|---|---|---:|---|---|
| retired_entrypoint | D/P2 | 12 | 0/12 | 종료된 구형 작성·검수 endpoint의 성공 기대값 |
| workflow_role | D/P2 | 7 | 0/7 | 개별 구형 Worker 대신 제출 경계의 통합 실행 역할 |
| workflow_join | D/P2 | 6 | 0/6 | 화자 좌표 fixture에 workflow_project 소유권 join 누락 |
| storage_contract | D/P2 | 31 | 0/31 | GCS 주 저장소·인증 stream 계약 이전의 저장소/Drive 기대값 |
| legacy_sqlite | C/P2 | 7 | 0/7 | 격리된 retired 앱 SQLite 스키마/의존성 fixture 누락 |
| worker_ui_contract | D/P2 | 8 | 0/8 | 구형 Worker 대시보드 문구·profile 역할 목록 기대 |
| vocal_tags | D/P2 | 3 | 0/3 | V4 vocal-performance 시작 tag가 없는 fixture |
| confirmed_settings | D/P2 | 5 | 0/5 | 새 대본 시작의 설정 확인 필드를 생략한 fixture |
| listening_qa | D/P2 | 4 | 0/4 | 강화된 청취 QA 필드를 누락한 model fixture |
| engine_policy | D/P2 | 2 | 0/2 | 비활성 대체 엔진의 성공 기대값 |
| missing_fixture | C/P2 | 1 | 0/1 | 저장소에 없는 FFmpeg sample_render fixture |
| state_tuple | D/P2 | 1 | 0/1 | 상태 원화 준비 함수 반환 tuple을 list로 읽는 시험 |
| credentials_mock | C/P2 | 1 | 0/1 | GCS manifest 시험의 불완전 SimpleNamespace |
| web_ui_contract | D/P2 | 20 | 0/20 | 과거 UI·inline helper의 source snapshot 기대 |
| model_catalog | D/P2 | 7 | 0/7 | 고정 gpt-6-astra 기대값과 현재 모델 선택 계약 |
| dormant_guards | D/P2 | 6 | 6/0 | 미사용 legacy helper와 현행 strict 요구 계약 불일치 |
| freeze_guard | D/P2 | 2 | 0/2 | 금지된 영상 frame hold/tpad를 기대하는 옛 시험 |
| scene_policy | D/P2 | 2 | 0/2 | 모든 프로젝트 첫 12씬에 영상을 강제하던 기대 |
| long_path | D/P2 | 1 | 1/0 | Windows 긴 cwd 우회 경로를 금지하는 fixture literal |
| plane_guard | D/P2 | 1 | 0/1 | 분리 depth plane 대신 character에 depth finishing을 적용한 fixture |
| review_label | D/P2 | 1 | 0/1 | 입력 영상 검토 label의 ground-truth 문구 기대 |
| central_route | D/P2 | 4 | 0/4 | 이전 internal Worker complete 파일 위치 기대 |
| synthetic_registration | B/P1 | 2 | 2/0 | 생성 실패 후 대체 내용 성공 등록 |
| legacy_cleanup | E/P2 | 2 | 0/2 | retired Python 음악 렌더 임시 파일 정리 결함 |
| legacy_template | D/P2 | 2 | 0/2 | retired Jinja 화면 구조 기대 |
| guideline_mock | C/P2 | 1 | 1/0 | 지침 DB 의존성을 누락한 로컬 영속성 시험 |
| submission_lock | D/P2 | 1 | 0/1 | 구형 submitted_at-null 문자열과 현재 freeze/RPC 계약 |
| topic_claim | D/P2 | 2 | 0/2 | NULL-only 필터 및 inline subtitle defaults 기대 |
| tts_contract | D/P2 | 13 | 0/13 | 분리된 TTS 본문·persist-before-return/preview helper 계약 |
| face_refinement | D/P2 | 3 | 0/3 | 단일 visibility 응답을 다단계 얼굴 정밀화에도 돌려주는 fixture |
| translation_contract | D/P2 | 22 | 0/22 | retired 번역 API/함수의 옛 인자·provider fallback 기대값 |
| silent_guard | B/P1 | 4 | 4/0 | 무음 영상 guard 공통 계약 연결 누락 |

각 그룹의 제품 경로·현재 STD/PRO/Worker/보안 영향·기준 재현 및 제외 제한은 JSON의 `groups`에 기록했다. 분류 B 이외의 남은 실패는 CTO 제외 검토 후보이며 자동 허용 상태가 아니다.

## 부록 B. 원래 184개 테스트별 결과

원문 오류 및 기준별 오류는 동일 ID의 JSON `cases`를 참조한다.

| 테스트 파일 및 함수 | 그룹 | 분류/우선순위 | 현재 |
|---|---|---|---|
| `tests/test_admin_topic_visibility.py::test_codex_worker_admin_can_bulk_hide_visible_topics_for_repair` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_admin_topic_visibility.py::test_codex_worker_admin_lists_repair_jobs_separately_from_normal_generation` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_ae_scene_preparation.py::test_supervisor_has_one_cross_platform_preparation_role` | workflow_role | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_coordinate_job_claims_analyzes_and_publishes_validated_scene` | workflow_join | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_analysis_failure_is_visible_and_never_counted_as_ready` | workflow_join | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_worker_does_not_overwrite_reclaimed_job` | workflow_join | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_uncertain_scene_does_not_block_following_scenes` | workflow_join | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_retry_uses_fresh_analysis_identity_not_cached_rejected_response` | workflow_join | D/P2 | FAIL |
| `tests/test_ae_speaker_coordinates.py::test_shutdown_requeues_coordinate_job_before_next_scene` | workflow_join | D/P2 | FAIL |
| `tests/test_audio_storage_priority.py::test_storage_audio_never_attempts_drive` | storage_contract | D/P2 | FAIL |
| `tests/test_audio_storage_priority.py::test_storage_failure_without_drive_reports_failure` | storage_contract | D/P2 | FAIL |
| `tests/test_autopilot_pipeline.py::AutoPilotPipelineTests::test_queue_status_exposes_worker_and_active_project_state` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_category_writing_profiles.py::test_worker_applies_profile_to_plan_draft_and_rewrite` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_codex_content_runner.py::test_staged_runner_preserves_plan_script_media_dependency[None-None]` | vocal_tags | D/P2 | FAIL |
| `tests/test_codex_content_runner.py::test_staged_runner_preserves_plan_script_media_dependency[None-02_script]` | vocal_tags | D/P2 | FAIL |
| `tests/test_codex_content_runner.py::test_staged_runner_preserves_plan_script_media_dependency[None-02b_script_qa]` | vocal_tags | D/P2 | FAIL |
| `tests/test_content_language.py::test_request_language_is_persisted[ko]` | confirmed_settings | D/P2 | FAIL |
| `tests/test_content_language.py::test_request_language_is_persisted[en]` | confirmed_settings | D/P2 | FAIL |
| `tests/test_content_language.py::test_request_language_is_persisted[ja]` | confirmed_settings | D/P2 | FAIL |
| `tests/test_content_language.py::test_request_language_is_persisted[es]` | confirmed_settings | D/P2 | FAIL |
| `tests/test_content_language.py::test_full_script_stages_use_selected_language[ko]` | listening_qa | D/P2 | FAIL |
| `tests/test_content_language.py::test_full_script_stages_use_selected_language[en]` | listening_qa | D/P2 | FAIL |
| `tests/test_content_language.py::test_full_script_stages_use_selected_language[ja]` | listening_qa | D/P2 | FAIL |
| `tests/test_content_language.py::test_full_script_stages_use_selected_language[es]` | listening_qa | D/P2 | FAIL |
| `tests/test_dashboard_pipeline_ui.py::test_cached_benchmark_still_submits_real_web_research_job` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_dashboard_pipeline_ui.py::test_hermes_title_generation_has_timeout_and_fallback` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_dashboard_pipeline_ui.py::test_server_restart_helper_matches_project_dashboard_processes` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_dashboard_rendering_jobs.py::test_worker_profiles_split_generation_and_rendering_roles` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_ec_supplemental_assets.py::test_submitted_ec_job_generates_reviews_publishes_and_reaches_renderer` | engine_policy | D/P2 | FAIL |
| `tests/test_ffmpeg_slideshow_service.py::test_ffmpeg_renderer_produces_exact_duration_and_progress` | missing_fixture | C/P2 | FAIL |
| `tests/test_filmcraft_pipeline.py::test_filmcraft_cache_and_serial_scheduler_are_engine_specific` | engine_policy | D/P2 | FAIL |
| `tests/test_finish_user_topic_images.py::test_scene_state_source_request_preserves_unconfirmed_timing` | state_tuple | D/P2 | FAIL |
| `tests/test_gcs_manifest_prepare.py::test_gcs_manifest_downloads_config_and_assets_without_legacy_bucket_key` | credentials_mock | C/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_admin_render_queue_supports_direct_http_links` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_asset_complete_and_upload_routes_archive_to_gcs` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_asset_file_streaming_route_priority` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_asset_init_route_keeps_supabase_primary_and_gcs_secondary` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_direct_storage_url_and_fallback_hierarchy` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_project_detail_route_enriches_gcs_and_supabase_direct_cdn` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_remote_drive_worker_has_three_tier_storage` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_std_page_prioritizes_direct_cdn_urls` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_std_render_queue_generates_gcs_manifest_and_async_builder` | storage_contract | D/P2 | FAIL |
| `tests/test_gcs_storage_integration.py::TestGcsStorageIntegrationContract::test_tts_narration_and_segment_audio_archiving` | storage_contract | D/P2 | FAIL |
| `tests/test_google_drive_admin_config.py::test_worker_receives_admin_drive_token_and_root_through_bridge` | storage_contract | D/P2 | FAIL |
| `tests/test_google_drive_admin_config.py::test_submit_and_tts_use_current_drive_root_without_false_success` | storage_contract | D/P2 | FAIL |
| `tests/test_google_drive_oauth_reconnect.py::test_admin_settings_offers_drive_reconnect_instead_of_refresh_token_entry` | web_ui_contract | D/P2 | FAIL |
| `tests/test_grounded_script.py::test_grounded_stages_pin_astra` | model_catalog | D/P2 | FAIL |
| `tests/test_grounded_script.py::test_grounded_pipeline_mocked_no_paid_generation[False]` | model_catalog | D/P2 | FAIL |
| `tests/test_hermes_category_readiness.py::test_all_script_plan_jobs_require_real_scene_planner_output` | dormant_guards | D/P2 | PASS |
| `tests/test_hermes_category_readiness.py::test_fallback_scene_plan_builds_slots_without_ai_output` | dormant_guards | D/P2 | PASS |
| `tests/test_hermes_category_readiness.py::test_long_fallback_scene_plan_does_not_trip_repetition_qa` | dormant_guards | D/P2 | PASS |
| `tests/test_hermes_category_readiness.py::test_fallback_scene_plan_uses_category_when_style_is_generic` | dormant_guards | D/P2 | PASS |
| `tests/test_hermes_category_readiness.py::test_non_economy_category_fallbacks_do_not_use_economy_copy` | dormant_guards | D/P2 | PASS |
| `tests/test_hermes_category_readiness.py::test_fallback_narration_section_avoids_repeated_fillers` | dormant_guards | D/P2 | PASS |
| `tests/test_lipsync_video_worker.py::LipSyncWorkerTest::test_final_render_preserves_speed_and_refuses_wrong_duration` | freeze_guard | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_no_overlapping_children_and_alternating_roles` | workflow_role | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_three_failures_block_role_and_render_pause_is_preserved` | workflow_role | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_region_jobs_use_separate_serialized_worker` | workflow_role | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_coordinate_role_does_not_import_ae_render_worker` | workflow_role | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_all_role_commands_resolve_to_tracked_entrypoints` | workflow_role | D/P2 | FAIL |
| `tests/test_local_media_supervisor.py::test_submitted_ae_waiting_project_is_polled_before_final_submission` | workflow_role | D/P2 | FAIL |
| `tests/test_longform_asset_readiness.py::test_sync_defaults_video_required_zone_to_first_12_scenes` | scene_policy | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_media_requires_local_token_and_valid_local_mp4` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_approval_patches_only_selected_row_and_unblocks_scene[project-project-1-std_projects-project_payload]` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_approval_patches_only_selected_row_and_unblocks_scene[topic-topic-1-topics_queue-pregenerated_structure]` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_rejection_and_changed_media_never_approve` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_rejects_cross_origin_bad_identity_and_missing_note` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_rejects_mismatched_database_row` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_rpc_preserves_concurrent_unrelated_scene_change` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_review_rpc_rechecks_status_after_local_hash_verification` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_console_review.py::test_gcs_scene_url_is_published_only_by_review_approval` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_manga_layer_generation.py::test_native_bridge_passes_local_portrait_to_builtin_tool_without_api_fallback` | long_path | D/P2 | PASS |
| `tests/test_motion_media_storage.py::test_short_video_imports_the_actual_last_frame_only_after_source_end` | freeze_guard | D/P2 | FAIL |
| `tests/test_motion_studio.py::test_native_diagnostic_covers_all_current_effects_without_truncation` | plane_guard | D/P2 | FAIL |
| `tests/test_motion_video_review.py::test_video_review_receives_time_aligned_input_frames` | review_label | D/P2 | FAIL |
| `tests/test_music_hermes_admin_api.py::test_complete_route_chains_prompt_pack_after_music_trend_completion` | central_route | D/P2 | FAIL |
| `tests/test_native_worker_settings.py::test_new_jobs_inherit_defaults_but_preserve_explicit_fields` | confirmed_settings | D/P2 | FAIL |
| `tests/test_no_synthetic_content_fallbacks.py::test_synthetic_content_fallback_functions_are_hard_disabled` | synthetic_registration | B/P1 | PASS |
| `tests/test_no_synthetic_content_fallbacks.py::test_active_generation_paths_do_not_report_fallback_completion` | synthetic_registration | B/P1 | PASS |
| `tests/test_notion_learning_sync.py::test_worker_completion_mirrors_content_feedback_to_notion` | central_route | D/P2 | FAIL |
| `tests/test_notion_learning_sync.py::test_worker_settings_can_save_notion_env_values` | central_route | D/P2 | FAIL |
| `tests/test_project_music_integration.py::ProjectMusicIntegrationTest::test_get_music_plan_normalizes_track_count_from_saved_config` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_project_music_integration.py::ProjectMusicIntegrationTest::test_save_music_plan_persists_plan_and_updates_topic` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_project_music_integration.py::ProjectMusicStatusTest::test_generate_music_track_uses_selected_music_provider` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_project_music_integration.py::ProjectMusicStatusTest::test_music_render_playlist_queues_remote_drive_render` | legacy_cleanup | E/P2 | FAIL |
| `tests/test_project_music_integration.py::ProjectMusicStatusTest::test_music_render_playlist_requires_thumbnail_and_metadata` | legacy_cleanup | E/P2 | FAIL |
| `tests/test_quality_policy_registry.py::test_worker_policy_route_and_dashboard_are_wired` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_remote_drive_worker_progress.py::test_drive_downloads_retry_then_fall_back_to_supabase_storage` | worker_ui_contract | D/P2 | FAIL |
| `tests/test_scene_asset_matcher.py::test_bulk_route_assigns_numbered_file_without_ai` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_scene_asset_review_ui.py::test_scene_asset_review_panel_is_rendered_from_scene_data` | legacy_template | D/P2 | FAIL |
| `tests/test_scene_crop_import_ui.py::test_scene_review_links_to_project_aware_crop_page` | legacy_template | D/P2 | FAIL |
| `tests/test_script_style_dynamic_integration.py::AutopilotPromptCaptureTests::test_manual_plan_absent_branch_directive_once` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_script_style_dynamic_integration.py::AliasAndDefaultPolicyEndToEndTests::test_db_failure_does_not_abort_autopilot_script_generation` | legacy_sqlite | C/P2 | FAIL |
| `tests/test_sermon_chapters.py::test_media_queue_requires_current_approval_and_can_set_voice_after_draft` | retired_entrypoint | D/P2 | FAIL |
| `tests/test_source_topics.py::test_api_job_persistence_and_restart` | guideline_mock | C/P2 | PASS |
| `tests/test_source_topics.py::test_summary_model_routing[02_topic_candidates-gpt-6-astra]` | model_catalog | D/P2 | FAIL |
| `tests/test_source_topics.py::test_summary_model_routing[02_script-gpt-6-astra]` | model_catalog | D/P2 | FAIL |
| `tests/test_source_topics.py::test_summary_model_routing[02_grounded_write-gpt-6-astra]` | model_catalog | D/P2 | FAIL |
| `tests/test_source_topics.py::test_summary_model_routing[02f_scene_visual_director-gpt-6-astra]` | model_catalog | D/P2 | FAIL |
| `tests/test_source_topics.py::test_summary_model_routing[02g_uploaded_video_scene_director-gpt-6-astra]` | model_catalog | D/P2 | FAIL |
| `tests/test_std_asset_upload_fallback.py::test_std_asset_upload_keeps_successful_local_file_when_drive_sync_fails` | storage_contract | D/P2 | FAIL |
| `tests/test_std_asset_upload_fallback.py::test_std_bulk_upload_reports_remote_and_local_results_separately` | storage_contract | D/P2 | FAIL |
| `tests/test_std_impersonation_authorization.py::test_std_impersonation_page_uses_a_real_session_token` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_media_console_noise.py::test_std_media_api_urls_are_not_rendered_directly_after_restore_failures` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_media_console_noise.py::test_subtitle_scene_cards_use_scene_visuals_before_stale_subtitle_media` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_media_console_noise.py::test_failed_drive_media_restore_does_not_emit_browser_404s` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_media_console_noise.py::test_failed_drive_audio_restore_does_not_fall_back_to_a_stale_tts_endpoint` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_media_console_noise.py::test_unlisted_cached_project_is_restored_without_a_failing_detail_request` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_project_list_compact_metadata.py::test_project_list_uses_compact_start_and_submission_dates` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_project_list_compact_metadata.py::test_same_topic_submission_is_shared_without_duplicate_rendering` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_project_list_compact_metadata.py::test_project_list_shows_a_compact_saved_thumbnail_first` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_project_submission_requirements.py::test_project_list_requires_video_for_the_intro_scenes_before_submit` | scene_policy | D/P2 | FAIL |
| `tests/test_std_project_submission_requirements.py::test_submission_claim_and_render_queue_deduplication_prevent_duplicate_jobs` | submission_lock | D/P2 | FAIL |
| `tests/test_std_render_drive_folder_contract.py::test_std_render_submission_keeps_project_files_in_one_drive_folder` | storage_contract | D/P2 | FAIL |
| `tests/test_std_render_drive_folder_contract.py::test_remote_render_outputs_use_manifest_project_folder_first` | storage_contract | D/P2 | FAIL |
| `tests/test_std_render_supabase_fallback.py::test_std_render_manifest_records_storage_fallback_locations` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_asset_direct_upload.py::test_dual_store_completion_is_idempotent_and_checks_project_persistence` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_asset_direct_upload.py::test_drive_archive_failure_does_not_block_a_storage_upload` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_asset_direct_upload.py::test_thumbnail_upload_uses_the_same_supabase_first_flow` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_media_hydration.py::test_project_scene_hydration_prefers_live_topic_supabase_media_before_drive_fallback` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_media_hydration.py::test_project_scene_hydration_prefers_supabase_video_before_drive_fallback` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_media_hydration.py::test_project_scene_hydration_prioritizes_the_uploaded_scene_asset` | storage_contract | D/P2 | FAIL |
| `tests/test_std_scene_media_hydration.py::test_media_restore_supports_legacy_assets_without_scene_number` | storage_contract | D/P2 | FAIL |
| `tests/test_std_sfx_library.py::test_sfx_library_request_includes_the_current_std_session_token` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_submit_feedback.py::test_project_submit_has_visible_pending_and_completion_feedback` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_submit_generated_scene_archives.py::test_render_queue_archives_generated_supabase_images_to_drive_with_asset_records` | storage_contract | D/P2 | FAIL |
| `tests/test_std_subtitle_mobile_layout.py::test_subtitle_workspace_uses_page_scroll_on_mobile_and_keeps_desktop_split_view` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_subtitle_mobile_layout.py::test_subtitle_cards_and_preview_do_not_clip_on_mobile` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_subtitle_section_controls.py::test_selected_scene_controls_live_in_the_style_toolbar_and_stay_disabled_until_selected` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_subtitle_section_controls.py::test_transition_name_is_not_repeated_below_the_scene_time` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_topic_cards.py::test_topic_cards_show_a_single_title_without_an_extra_start_button` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_topic_claim_locking.py::test_std_recommendations_exclude_assigned_rows_even_if_status_is_pending` | topic_claim | D/P2 | FAIL |
| `tests/test_std_topic_claim_locking.py::test_old_story_topics_receive_their_subtitle_style_defaults_on_claim` | topic_claim | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_image_page_groups_all_configured_video_scenes_before_collapsed_body` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_image_page_explains_continuous_and_cut_video_workflows` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_existing_video_assets_are_preferred_over_scene_images` | storage_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_project_asset_stream_uses_drive_when_storage_copy_was_pruned` | storage_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_image_page_keeps_video_upload_available_when_a_scene_has_an_image` | web_ui_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_new_visual_uploads_are_saved_to_supabase_then_drive` | storage_contract | D/P2 | FAIL |
| `tests/test_std_video_media_priority.py::test_upload_init_keeps_storage_available_when_drive_is_unavailable` | storage_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_preview_returns_generated_audio_before_drive_persistence` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_preview_persists_the_same_audio_in_background` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_word_progress_is_shown_only_in_the_subtitle_editor` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_cached_preview_fetches_authenticated_audio_before_playback` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_cached_preview_regenerates_when_cached_drive_audio_fails` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_preview_deduplicates_requests_and_prefetches_upcoming_segments` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_subtitle_sync_retimes_saved_blocks_from_actual_audio_duration` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_final_tts_requires_dialogue_voice_different_from_narration` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_playback_syncs_the_current_scene_video` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_preview_falls_back_to_the_current_scene_media_when_subtitle_media_is_stale` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_vrew_preview_uses_scene_image_when_video_is_a_google_drive_view_link` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_elevenlabs_subscription_checks_use_a_short_server_cache` | tts_contract | D/P2 | FAIL |
| `tests/test_std_vrew_fast_preview.py::test_background_cache_omits_non_uuid_fallback_uploader_ids` | tts_contract | D/P2 | FAIL |
| `tests/test_submitted_video_coordinates.py::test_submission_extracts_analyzes_tracks_persists_and_reuses_without_codex` | face_refinement | D/P2 | FAIL |
| `tests/test_submitted_video_coordinates.py::test_cannot_reanalyze_after_direction_approval_or_reuse_changed_video` | face_refinement | D/P2 | FAIL |
| `tests/test_submitted_video_coordinates.py::test_corrupt_persisted_coordinates_are_not_used` | face_refinement | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestFetchStoredTranslationsIgnoresAdminColumns::test_completed_status_with_filled_columns_returns_translation` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestFetchStoredTranslationsIgnoresAdminColumns::test_failed_status_with_null_columns_returns_empty` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestFetchStoredTranslationsIgnoresAdminColumns::test_ignores_translated_at_and_translation_status_columns` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestFetchStoredTranslationsIgnoresAdminColumns::test_pending_status_with_null_columns_returns_empty` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_all_three_languages_served_from_db_after_pipeline` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_completed_pipeline_serves_from_db_no_ai` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_failed_pipeline_uses_ai_fallback` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_mixed_completed_and_pending_topics` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_pending_pipeline_uses_ai_fallback` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_admin_pipeline.py::TestTranslateEndpointWithTranslationStatus::test_translation_status_not_in_response` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_empty_topic_ids_returns_empty` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_excludes_rows_with_null_translation` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_returns_empty_on_network_error` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_returns_empty_when_columns_absent` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_returns_stored_translation_when_column_exists` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestFetchStoredTranslations::test_unsupported_lang_returns_empty` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_calls_ai_for_missing_translations_and_saves` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_degrades_gracefully_when_supabase_not_configured` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_partial_db_hit_only_calls_ai_for_missing` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_response_structure_matches_existing_contract` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_returns_stored_translation_without_ai_call` | translation_contract | D/P2 | FAIL |
| `tests/test_topic_translation_db.py::TestTranslateEndpointDbFirst::test_stored_takes_precedence_over_ai` | translation_contract | D/P2 | FAIL |
| `tests/test_video_prompt_contract.py::test_visible_speech_passes_both_generation_validators` | silent_guard | B/P1 | PASS |
| `tests/test_video_prompt_contract.py::test_legacy_prompt_remains_valid_and_new_sanitization_is_idempotent` | silent_guard | B/P1 | PASS |
| `tests/test_video_prompt_contract.py::test_visible_speech_does_not_allow_generated_audio` | silent_guard | B/P1 | PASS |
| `tests/test_video_prompt_contract.py::test_publish_gate_accepts_silent_visual_speech_without_new_errors` | silent_guard | B/P1 | PASS |
| `tests/test_worker_tts_speed_propagation.py::test_worker_speed_is_propagated_to_user_tts_path` | central_route | D/P2 | FAIL |
| `tests/test_worker_update_button.py::test_worker_update_button_calls_git_pull_api` | worker_ui_contract | D/P2 | FAIL |
