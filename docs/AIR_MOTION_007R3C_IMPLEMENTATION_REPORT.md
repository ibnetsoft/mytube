# MOTION-007R3C 구현 및 회귀 보고서

2026-12-05 KST · `ibnetsoft/mytube` · `C:/Projects/air-motion-phase1` · `codex/air-motion-phase1`

기준 HEAD `9fede4b4f3f3a88e00a7d922dfe4613545c8dc3a`. R3C 구현 커밋 **`8639d5aa5d60945003203c7e501236e8c154aede`**. R4 검증 도구/로컬 준비 변경은 별도 **`979583a10f71b74e94f916b2a9bd53cf75565985`**다.

## 1. 결과 및 완료 범위

실제 제품 코드 두 곳을 수정했다. 재렌더 요청의 종료 프로젝트·비활성 엔진 검사 누락과 얼굴 준비 Worker의 실패 결과 재시도 누락을 고쳤다. 기존 32개 분류와 세 역사 기준 비교를 재사용했으며 184건을 처음부터 재분류하지 않았다.

전체 Python은 **2,355 수집/실행, 2,184 PASS, 164 FAIL, 7 SKIP, collection error 0**이다. 기존 필수 Python 34개와 기존 수정 35개는 모두 통과했다. 추가 Node 실패 24건을 포함한 현재 관련 범위 73개가 모두 통과했고, 필수 Node 195개와 권한 6개도 통과했다. 두 Node 묶음의 중복 6개를 제외한 고유 합계는 **268 PASS / 0 FAIL / 0 SKIP**다.

실행 가능한 코드 수정·회귀의 **조건부 검토 후보**로 제출한다. 남은 독립 실패의 CTO 제외 판정과 STD 실제 웹 UI 검증은 보류 상태다. 전체 제품 무결함, 정식 출시, MOTION-007 최종 완료 또는 MOTION-008 착수를 승인하지 않는다. R4는 별도 보고서의 부분 검증 상태다.

## 2. 실제 수정한 제품 코드

| 파일/함수 | 재현된 결함 | 최소 수정 | 검증 |
|---|---|---|---|
| `auth-web/app/api/std/projects/[projectId]/reopen/route.ts` / `POST` | 일반 submit에는 있는 closed-project 및 `productionEngineError` 검사가 reopen에는 없어 종료 프로젝트 또는 비활성 설정이 기존 작업을 받거나 새 작업 등록으로 진행 | 소유권 조회 다음, 작업 조회·등록 이전에 기존 submit과 같은 `approved/canceled` 409 및 기존 엔진 policy 거부 적용 | 수정 전 새 경계 검사 5 FAIL/4 PASS → 수정 후 9 PASS |
| `worker/ae_speaker_coordinates.py` / `process_one` | geometry를 results에 먼저 넣은 뒤 patch/preview 준비가 실패. 재시도는 results에 있는 씬을 완료로 간주해 건너뛰고 실패 상태가 고착 | 준비와 preview 성공 후에만 결과 등록. 이전 `preparation_error` 결과는 재처리. 중단 재큐에도 유효 완료 결과만 보존 | 새 부정 검사 수정 전 2 FAIL/9 PASS → 관련 geometry/role/lease/복구 31 PASS |

첫 수정은 기존 policy를 우회하던 경계를 맞추며 정책 자체를 바꾸지 않는다. 인증·소유권 필터가 먼저 실행되고 기존 active-job 재사용은 정상 프로젝트에서 202로 유지한다. 새 검사에는 타인 프로젝트 404, 새 음성이 필요한 프로젝트 409, 중복 등록 없음, 정상 경로 202가 포함된다.

두 번째 수정은 실패한 준비를 완료로 표시하지 않는다. 기존 완료 씬 보존, lease 상실 시 쓰기 금지, 이후 씬 계속 처리, 종료 시 재큐 및 source/geometry 검증을 유지한다. 실제 provider/이미지 생성 호출 없이 orchestration fixture로 검사했고 geometry 자체의 엄격한 검사는 기존 `test_mouth_geometry.py`로 별도 확인했다.

## 3. Python 실패 수정 결과

R3B의 170건 중 좌표 Worker 관련 6건이 통과한다. 해당 시험은 현재 소유권 join과 프로젝트 상태 조회를 생략한 옛 fixture도 갖고 있었다. fixture에 실제 현재 join/상태 응답을 추가했고, 준비/모델 단계는 명시적으로 격리했다. 기존 claim·lease·timeout·실패·완료 보존 assertion을 유지했다. 실제 재시도 결함을 드러내는 부정 검사 2개를 추가해 제품 수정 전 실패를 먼저 보존했다.

| 구분 | R3B | R3C |
|---|---:|---:|
| 전체 수집/실행 | 2,353 | 2,355 |
| PASS | 2,176 | 2,184 |
| 고유 FAIL | 170 | 164 |
| SKIP | 7 | 7 |
| collection / setup·teardown error | 0 / 0 | 0 / 0 |
| xfail / xpass | 0 / 0 | 0 / 0 |
| 실패 report(subtest 포함) | 171 | 165 |

고유 실패와 report 수의 1건 차이는 기존 번역 unittest의 subtest/부모 report 중복이다. 전체 종료 코드는 남은 실패 때문에 1이다. 기존 AE 의존 skip 7개는 그대로이며 새 skip/xfail은 없다. 원래 184개 바깥에서 새 Python 실패는 발생하지 않았다. 긴 경로 literal 시험 등 나머지 시험 계약을 광범위하게 재작성하지 않았다.

근거: `output/air-motion-007r3c-20261205/full-python-final/pytest-results.json`, `full-python-final.log`, `required-and-original35.json`, `coordinates-before/after/pytest-results.json`. 전체 검사는 git archive와 현재 수정 overlay로 만든 별도 소스 사본에서 같은 의존성을 사용했다. TEMP/TMP/LOCALAPPDATA/Worker home/SQLite 격리와 외부 네트워크·AE 실행 audit를 기존 도구로 유지했다.

## 4. Node 실패 수정 결과와 시험 무결성

7개 기존 시험 파일의 누락 모듈 및 옛 제출 실행 가정을 최소 범위로 보완했다.

- `std-motion-resubmit.cjs`, `std-reopen-assets.cjs`, `std-strict-submission.cjs`: 기존 실제 readiness/policy/helper 연결. 구형 loader의 JSON 파일 처리도 기존 공용 TS loader로 대체했다.
- `std-render-content-identity.cjs`, `std-submission-pipeline.cjs`: `{}` 대신 실제 `stdGeneratedSfx` 구현 연결. 자산·음성·BGM/SFX 보호 assertion은 유지했다.
- `std-submit-ae-resubmit.cjs`: 현재 submit의 frozen pipeline 호출, 사용자 ID, mouth requirement, 원본 clip 1,000개 초과 로딩, duplicate 결과 및 오류 전달을 검사한다. 제거된 inline mouth scheduling을 복구하지 않았다.
- `std-submit-freeze.cjs`: 별도 project/submission/legacy mouth 쓰기 순서 대신 **실제 `registerSubmissionPipeline` wrapper와 manifest hash를 실행**해 `register_std_pipeline` 원자적 등록을 확인한다. 동결 전 부분 submitted timestamp 없음, 사본 불변, RPC 실패 때 accepted 아님을 추가 확인한다.
- 신규 `std-reopen-release-guards.cjs`: 제품 경계 9개 부정/정상 검사.

활성 중복 작업의 현재 응답은 409가 아니라 작업을 재등록하지 않는 **202**이므로 상태 기대값을 바로잡고 pages/preparation 호출 없음 검사를 유지했다. EC라는 옛 시험 이름은 실제 fixture가 검사하는 Motion 경로로 바꿨다. EffectCraft/FilmCraft 정책을 활성화하거나 보안 assertion을 삭제하지 않았다. 이 변경 근거는 실제 submit/reopen, `stdSubmissionPipeline.ts`, 기존 R3B 분석에 있다.

`node-required-final.tap`에는 이전 필수/권한 201개 이름이 모두 존재함을 확인했다. `node-additional-final.tap`은 73 PASS다. 추가 묶음은 원래 63개에 새 reopen 9개와 원자 등록 실패 1개를 더한 범위다. 기존 실패 테스트를 삭제하지 않았고 저장소의 모든 Node 테스트를 실행했다고 주장하지 않는다.

## 5. 남은 독립 결함과 기준 비교 재사용

남은 164건은 **C 9 / D 153 / E 2 / UNKNOWN 0**이다. 상세 ID·현재 오류·그룹별 경로와 이전 결과는 `docs/AIR_MOTION_007R3C_FAILURE_MATRIX.json`에 기록했다. 근거 원본인 R3B JSON 및 전체 diff의 SHA도 보존했다.

기존 기준 `50d4716b`, `f377acca`, `b70bf70b`에서 동일한 현재 184개 시험 계약으로 183 FAIL/1 PASS가 재현된 자료를 재사용한다. 이 단계에서 같은 역사 시험을 무의미하게 반복하지 않았다. 과거 실패 사실만으로 출시에서 제외하지 않으며, 현재 호출 관계·정책·fixture 문제라는 기존 그룹별 근거와 제한을 함께 제출한다.

C에는 retired 앱의 격리 DB schema fixture, 누락 sample_render, 불완전 GCS mock이 남아 있다. D에는 구형 저장소/번역 API/설정 확인/정밀 얼굴 geometry fixture 및 source 문자열 기대가 남아 있다. E의 retired 음악 renderer 임시파일 정리 2건은 현재 auth-web/Worker endpoint 참조가 없는 별도 유지보수 후보다. 이를 전체 AIR Studio에서 안전하거나 정상이라고 포괄 승인하지 않는다. CTO가 현재 제작·보안·데이터 손실·Worker 안정성 영향과 제외 가능 여부를 결정해야 한다.

## 6. 전체 회귀 및 보안·권한

| 항목 | 결과/근거 |
|---|---|
| 전체 Python | 2,184 PASS / 164 FAIL / 7 SKIP / collection error 0 |
| 필수 Python 34 / 기존 수정 35 | 모두 PASS, 각 ID JSON 보존 |
| 필수 Node 195 / 권한 6 | 201 PASS, 누락된 이전 이름 0 |
| 추가 Node 범위 | 73 PASS, 기존 실패 24건 해소 |
| TypeScript / production build | PASS (`typecheck.log`, `web-build.log`) |
| Worker 오프라인 UI | PASS, 실제 dashboard HTML/JS·retry 요청/표시 검사; 모든 서비스 fixture |
| 기존 AE 제작 | 준비·동결·기존 경로 계약 회귀 PASS. AfterFX/aerender 실제 실행은 하지 않음 |
| 신규 native/NVENC | 실제 기존 A 및 실제 저장 대사 MP4 검증. R4 상세 참조 |
| CPU fallback | 실제 NVENC 시험 장치 실패 → libx264 성공, 240프레임/10초 검증 |
| 취소·프로세스 종료 | 실제 프레임 진행 후 CANCELED, 완료/partial/소유 자식 잔존 없음 |
| 재시도·receipt·SHA·HTTP409·STD/PRO | 기존 필수 Node/Python negative regression 유지, 타입/build 및 실제 로컬 native 출력 검사 |
| STD 실제 웹 UI | 미실행, 다음 절 참조 |

권한 검사 제거, 토큰/PRO 모델 변경, 운영 policy 변경은 없다. 인증 누락/타인 자산/서명 순서/비밀값 비노출의 기존 권한 6개와 새 reopen 소유권 경계를 통과했다. 운영 DB/queue에 접속하거나 결과를 등록하지 않았다. 실제 로컬 완료와 운영 제작 성공을 구분한다.

## 7. STD 실제 웹 UI

기존 사용자 승인이 있는 다음 명령을 일반 실행 절차로 **한 번** 재요청했다.

```text
작업 폴더: C:/Projects/air-motion-phase1/auth-web
node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3027
```

환경 변수 이름은 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_TELEMETRY_DISABLED`다. 시험용 값만 지정했고 비밀값은 문서에 기록하지 않는다. 목적은 운영 호출 없는 fixture 기반 실제 STD UI다.

실행 도구가 프로세스 생성 전에 `blocked by policy`로 거절했다. 구체적 사유는 **UNKNOWN**이다. 승인 제한을 다른 shell/서버/도구로 우회하지 않았다. 이전의 사용자 직접 실행 불가 응답도 유지하며 반복 승인을 요구하지 않았다. `std-ui-execution.json`에 결과를 기록했다. Worker 오프라인 UI와 별도 Canvas 비교는 STD E2E의 대체 성공이 아니다. 이 항목 때문에 다른 코딩/검증을 중단하지 않았다.

## 8. R4 및 영상 범위

R4를 별도 승인 대기 없이 이어서 수행했다. 기존 무협 5종 1,200프레임과 밝은 머리카락 틈 negative control을 재검사했다. 실제 서진·도겸 저장 대사/음성/원화/기존 patch를 검증해 native MP4 두 버전을 출력했다. 옛 반열림의 겹친 윤곽을 발견해 로컬 픽셀 보완 후보도 실제 출력·디코딩했다. 새 유료 API/TTS/AE/그래픽 엔진은 사용하지 않았다. 상세 품질·한계·승인 대기는 `AIR_MOTION_007R4_IMPLEMENTATION_REPORT.md`에 있다.

15분 21,600프레임 기술 영상은 SHA로 보존하고 재제작하지 않았다. Core/음성 시계/장편 실행 구조를 변경하지 않았으므로 10초 및 8.458초 로컬 회귀로 영향 범위를 확인했다. 호흡·효과음 후 무음인 기존 장편을 실제 연속 대사 성공으로 바꾸지 않는다.

## 9. 실제 변경 파일과 검토 도구 보완

R3C 커밋의 변경 파일 12개는 제품 2개, 기존/신규 Node 검사 8개, Python 검사 1개, Worker UI QA 도구 1개다. 전체 목록은 `git show --stat 8639d5aa` 및 diff에 있다. R4 커밋의 7개는 준비/검증 도구이며 실제 변형된 후보 PNG·MP4는 output에 보존한다.

기존 검사 도구가 output 폴더를 고정하거나 원본 폴더에 검수 파일을 쓰던 부분은 별도 output 인자를 받도록 보완했다. 이전 UI JSON/PNG는 기존 검토 ZIP 바이트와 일치함을 확인했고, 새 Worker UI는 현재 소스의 HTML을 별도 폴더로 추출해 실행했다. 초기 snapshot 준비가 끝나기 전 시작된 검사(수집 0/명령 오류)는 원인 수정 뒤 새 폴더의 최종 전체 검사로 대체했으며 성공 통계에 섞지 않았다. 중간 QA 실패 로그도 남겼다.

## 10. 보존 및 제한 준수

로컬 main `e92e4e332031e78a53264bd69ce015dd64eac2e9`, 기존 미커밋 문서 13개, 이전 주요 영상/원본 10개 파일의 SHA가 일치한다. 기존 R3B 보고서/분류/diff 및 모든 기존 원본은 보존했다. 원격 push/merge, 운영 DB/queue/policy/배포, Worker 설치 파일 교체, 새로운 유료 API/TTS/AE 실행은 없다. MOTION-008은 시작하지 않았다.

## 11. 남은 출시 차단 및 사용자 승인

1. 남은 Python 164건의 범위 제외/별도 유지보수 여부는 CTO 판정 대상이다. Codex는 독자적으로 제외하지 않았다.
2. STD 실제 웹 UI 실행·인증된 사용자 제작 E2E는 미실행이다. 정식 실행 허용 또는 사용자 시작 등의 허용된 방법이 필요하다.
3. R4의 실제 작품 시각·청취 품질 승인, 보완 후보 채택, 어린이 만화 승인 자산 및 실검증이 필요하다. 새 대사 시험의 기술 통과만으로 작품 승인하지 않는다.
4. 짧은 새 대사 작업의 검증 포함 FPS는 12 미만이다. 지배 비용과 계측은 R4 보고서에 공개하며 성능 목표를 달성했다고 기록하지 않는다.

MOTION-008 착수 가능 여부는 **아니오**다. 이번 지시에서 계속 금지됐고 출시/작품 검토 조건도 남아 있다.

## 12. 검토 자료·커밋·롤백

- 보고서: `docs/AIR_MOTION_007R3C_IMPLEMENTATION_REPORT.md`
- 기존 분류를 재사용한 현재 오류/결과: `docs/AIR_MOTION_007R3C_FAILURE_MATRIX.json`
- R3C 구현 diff: `docs/AIR_MOTION_007R3C.diff` (`9fede4b4` → `8639d5aa`)
- R4 변경 diff: `docs/AIR_MOTION_007R4.diff` (`8639d5aa` → `979583a1`)
- 보고서 포함 전체 diff: `docs/AIR_MOTION_007R3C_R4.diff`
- 검토 패키지: `output/AIR_MOTION_007R3C_R4_CTO_REVIEW.zip`
- 최종 보고서 포함 HEAD: 검토 패키지 `review-manifest.json`에 기록(문서 자체 commit의 자기 참조 방지).

롤백 지시가 있으면 기존 미커밋 자료를 보존하고 `git revert 979583a10f71b74e94f916b2a9bd53cf75565985` 후 `git revert 8639d5aa5d60945003203c7e501236e8c154aede`로 단계별 되돌린다. 보고서 커밋도 필요 시 별도 revert한다. output의 원본/버전별 영상·근거는 삭제하지 않는다. reset/clean/강제 push는 사용하지 않으며 이번에 롤백을 실행하지 않았다.
