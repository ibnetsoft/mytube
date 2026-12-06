# AIR-MOTION-RC-001 정식 출시 후보 준비 보고

작성일: 2026-12-06 KST. 저장소 ibnetsoft/mytube, 브랜치 codex/air-motion-phase1. 기준 HEAD fa98146457e8f3de413a0f624f5f18e4968390a9. **제품 수정 커밋 283b6df3b3ff3fb035252a1546ee6103cbb25d62**. 문서 포함 최종 HEAD는 RC 증거의 commit-evidence.json 및 완료 메시지에 기록한다.

**판정: 격리 출시 후보의 호환성 코드 수정·회귀 검증 완료. 정식 운영 출시 및 MOTION-008B는 차단 유지.** 최신 원격 main을 실제 fetch했으며 실제 main 병합·push·운영 배포는 하지 않았다. 실제 STD 인증 UI와 운영용 native 전달 경로는 검증 완료로 표시하지 않는다.

증거 기본 경로: `D:/AIR-Motion-RC-001-Evidence-20261206/`. C: 공간 부족과 임시 사본 정리의 자동 승인 거절 때문에 상세 증거는 D:에 보존했다. C:의 지정 보고서와 release matrix도 갱신한다.

## 1. 최신 원격 main 호환성

- 원격 ls-remote 및 fetch 결과: origin/main **cdcb4c77c18f46e222d046b4b5d42bf8116fcec0**. 시작 시 origin/main도 같은 SHA였으며 캐시만 보고 최신으로 간주하지 않았다. fetch는 원격 읽기 작업이고 local main을 변경하지 않는다.
- merge-base: **09b8c2a46d7bf0a85b39b54a6a1dea8cebcdb6e2**. 시작 Motion HEAD는 기준에서36커밋,원격은8커밋이 서로 다른 방향이다.
- git merge-tree의 기계적 충돌: `auth-web/app/std/page.tsx`, `auth-web/components/StdSceneAeEditor.tsx` **2파일·3구간**. 실제 브랜치에서 main을 병합하지 않고 계산한 tree를 코드 전용 격리 사본으로 내보냈다.
- 페이지는 native 결과 callback과 원격 directionState 동기화 effect를 함께 보존했다. 편집기는 native 상태 초기화와 directionState 초기화,양쪽 반환 필드를 함께 유지했다. 원격 말풍선 편집·production notes·다운로드 기능도 제거하지 않았다.
- 해소된 후보는 `D:/AIR-Motion-RC-001-20261206/integration`,수정 브랜치 사본은 `D:/AIR-Motion-RC-001-20261206/active`다. 자동 Git 병합이 가능한 것으로 주장하지 않는다. 실제 병합 시 CTO가 두 파일의 해소 내용을 검토해야 한다.

| 검토 분야 | 확인 결과 |
|---|---|
| STD 씬 편집기 | 원격에 연출/미디어 동기화·말풍선 편집·production notes 표시 추가. Native callback과 동기화 상태를 보존한 후보를 검증 |
| project/scene/cut identity | UUID/씬 번호/기존 cut 계약 변경 없음. 원격 동기화와 native 결과 선택의 의미 충돌은 아래 P1 수정으로 해결 |
| 저장 음성·Worker 계약 | 해당 계약 파일의 원격 변경 없음. scene_editor_recording/v1·Motion Plan/receipt·capability 유지 |
| 인증·권한 | 원격 scene-ae의 동기화 조회도 기존 인증/프로젝트 소유권 안에서 실행. native 권한/HTTP409 회귀 유지. 실제 로그인 검증은 별도 BLOCKED |
| 영상 자산 등록 | 원격 미디어 포인터 변경이 구 native 결과에 가려지는 문제 수정. SQL 필수 file_name 누락도 수정 |
| 기존 AE | 경로와 편집기 기능 유지. 계약 회귀 통과,After Effects 실제 실행은 수행하지 않음 |
| PRO 설정 | 모델·토큰·권한 정책 파일 변경 없음. 공유 UI의 원격 변경은 기존 코드대로 유지하고 관련 회귀 확인 |
| DB schema/migration | 원격32개 변경 파일에 migration 추가/변경 없음. RC 신규 migration도 없음. 기존 air0239의 file_name NOT NULL,scene_id 존재와 air0246의 drive_file_id nullable을 코드로 확인. 실제 배포 DB migration 상태는 조회하지 않음 |

`branch-comparison.json`, `merge-tree.txt`, `integration-resolution-proof.json`, `origin-main-integration-resolution.patch`, `schema-compatibility.json` 참조. 후보 patch는 검토 자료이며 실제 main에 적용하지 않았다.

## 2. 실제 수정 코드와 출시 필수 결함

제품 코드2파일,검사2파일을 수정했다.

| 파일 | 수정 |
|---|---|
| auth-web/lib/stdSceneMedia.ts | source selection과 source ID/SHA 집합이 바뀌면 구 native 결과가 새 미디어를 가리지 않도록 보호. 같은 원화 ID의 SHA 변조는 기존처럼 fail-closed |
| auth-web/lib/stdAirMotionScene.ts | 명시적 결과 적용 시 서버가 source_selection을 기록. job asset의 필수 file_name/MIME 제공. 동일 Plan을 새로 서버 검증한 명시적 cache 요청만 현재 선택 증명 갱신 |
| auth-web/tests/std-air-motion-integration.cjs | 신규6건: 교체 미디어 우선·legacy 재적용·기존 AE 보존·필수 파일명·DB 제약·동일 Plan cache 재적용 |
| auth-web/tests/std-air-motion-test-support.cjs | std_project_assets INSERT의 file_name NOT NULL을 SQL23502로 검사. 기존 메모리 어댑터가 숨겼던 실제 schema 실패를 감추지 않음 |

**P0: 새 native 작업 자산 INSERT에 file_name이 없었다.** 실제 기존 schema에서 등록이 실패해 Worker로 전달되지 않을 수 있었다. 기존 인메모리 어댑터는 제약을 검사하지 않아 이전 시험이 통과했다. 제품 row에 `scene_N_air_motion_job.json`과 application/json을 제공하고 어댑터도 강화했다. SQL 제약을 제거하거나 DB를 바꾸지 않았다. nullable drive_file_id에 가짜 Drive ID를 만들지 않았다.

**P1: 새 연출 미디어가 구 native 결과에 가려졌다.** 원격의 scene pointer/asset 갱신과 기존 air_motion_result가 함께 있으면 이전 결과가 우선했다. 명시적으로 적용한 결과에 현재 포인터와 source ID/SHA 집합을 연결하고,달라지면 기존 일반 미디어 선택 경로를 사용한다. 기존 결과/원화/승인 영상을 삭제하지 않는다. source_selection 없는 legacy binding은 자동 우선하지 않으며,원래 조건이 유효할 때 명시적 재적용으로 갱신한다. 같은 source ID의 실제 SHA 불일치 차단은 유지한다.

**P1: 메모만 바뀐 같은 Plan의 cache 결과를 다시 적용할 수 없었다.** 직접 오래된 apply는 계속409다. 사용자가 제작을 명시적으로 다시 요청해 서버가 현재 자료로 같은 canonical Plan과 bundle을 검증한 경우만 선택 증명을 새로 연결한다. Worker/픽셀을 중복 생성하지 않으며 브라우저가 receipt를 만드는 방식이 아니다.

신규 engine/animation·립싱크 모델·GIF decoder·물리 엔진·PSD parser·권한 정책을 추가/변경하지 않았다. 원격 main 기능을 중복 구현하지 않았다. 사용자 품질 승인을 생성하지 않았다.

## 3. 격리 통합 시험 및 최종 회귀

| 검사 | 수정 브랜치 사본 | origin/main 결합 후보 |
|---|---:|---:|
| 기존315개 포함 Node | **321 PASS**,FAIL/SKIP/cancel0 | **330+7=337 PASS**,FAIL/SKIP/cancel0 |
| 필수 Python | **34/34 PASS**,collection error0 | **34/34 PASS**,collection error0 |
| TypeScript typecheck | PASS | PASS |
| 웹 production build | PASS | PASS |
| source/미디어 교체·기존 AE·동일 Plan 재적용·SQL23502 | PASS | PASS |
| 실제 컴포넌트/API/설치 Worker/MP4/씬 적용/재생 | 기존 증거+이번 common 코드 검증 | 이번 실제 경로 PASS. Auth/DB만 격리 어댑터 |

결합 후보의337건에는 기존315건,RC6건,원격 추가 검사와 세 가지 양쪽 기능 결합 검사가 포함된다. 관련 API/컴포넌트 검사와 실제 사용자 인증 UI를 구분한다. 원격의 listening STD 서버를 요구하는 browser script는 실행하지 않았다.

세 가지 결함을 실패 검사로 재현하고 코드로 수정했다. 기존 SHA mismatch 검사가 중간에 실패했을 때 assertion을 약화하지 않고 fail-closed 보호를 복구했다. D: 초기13개 실패는 복사에서 빠진 기존 로컬 opentype.js 의존성 때문에 발생했다. 기존 패키지의 같은 bytes를 복사한 뒤 검사 전체를 다시 실행했다. 원인·실패 로그를 보존했고 테스트 삭제/새 skip/xfail/예외 무시는 없다.

소스 사본은 수정한 원본 제품 파일과 SHA/byte 비교한다. 결합 후보는 merge-tree와 원격 SHA·해소 파일 SHA로 별도 추적한다. build 사본에서만 disk cache를 껐고 타입/정적 생성 검사를 끄지 않았다. Python 제품 코드와 renderer/음성 시계는 바뀌지 않아 이미 분류된 전체2391건/15분 영상을 불필요하게 반복하지 않았다.

## 4. 실제 Worker 결과·STD 인증 UI 상태

설치0.0.8.7을 바꾸지 않고 기존 actual MP4를 재사용했다. 결합된 편집기 컴포넌트→실제 제품 route/service→기존 Local API/Worker→receipt/MP4 SHA→씬 적용·기존 player 재생까지 통과했다. 실제 Worker job과 출력은 기존 완료 결과를 재사용했으며 새 인코딩 성공으로 세지 않는다.

결과는1920×1080,24/1 CFR,203프레임/8.458333초,원래 저장 음성 PCM406000sample/48kHz다. MP4 SHA는 **15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635**로 같다. 이전 전체 디코딩·화자별 mouth ROI·음성 오프셋0 검증을 동일 byte 근거로 재사용한다. 이번 실제 API 검사에서도 메모 변경 뒤 직접 apply409→fresh canonical compile200→같은 Worker job 재적용200을 확인했다.

**전체 STD 인증 UI는 BLOCKED/NOT_RUN.** 기존 실행/안내 저장 자동 거절 사유UNKNOWN,현재 정식 예외 실행 절차 없음. 동일 명령·다른 포트·대체 로그인 서버를 시도하지 않았다. 인메모리 Auth/DB 어댑터를 실제 Supabase·로그인·DB transaction 성공으로 표시하지 않는다. 기존 actual 취소·부분 출력 제거·retry/중복 방지 증거와 현재 관련 회귀도 유지한다.

## 5. Python164건 최종 판정

현재 실패 목록은 기존 전체 검사2391건의 **2220PASS/164FAIL/7SKIP/collection error0**에 속한 정확한164개 nodeid와 일치한다. 기존 분류는 **D153(오래된 검사 계약),C9(시험 환경),E2(독립 후보)**다. 보존된 pre-motion 비교의164건 모두 FAIL을 확인했다. 같은 원인 분류를 새로 추정하거나 원래 baseline을 재실행했다고 주장하지 않는다.

`PYTHON_164_FINAL_DISPOSITION.json`에 각 nodeid·근본 원인·관련 코드·우선순위·기존 영향 판정·baseline 결과·제외 미승인을 기록했다. 원래184건 분석에서 A(신규 Motion 회귀)는0이며 현재164집합에도 A가 없다. 이 사실만으로 현재 STD/PRO/Auth 전체를 검증한 것은 아니다. 각 분야의 주장 범위와 실제 UI 미실행 한계를 함께 유지한다.

E2는 현재 web/Worker 호출 관계와 분리된 retired Python music cleanup 후보이며 기준 재현 근거가 있다. D/C 및E2 모두 **출시 제외 승인=false,REVIEW_REQUIRED**다. 보안·주요 제작·데이터 손실·Worker에 영향이 불명확한 항목을 독자적으로 허용하지 않는다. 이번 P0/P1 수정은164건을 다른 목록으로 옮기는 처리가 아니라 실제 새 제품 경로의 결함 수정이다. 전체 Python FAIL gate를 유지한다.

## 6. 실제0.0.8.7 라이선스 확인

설치 payload의 **고지/라이선스384파일**과4개 runtime SHA가 inventory와 일치했다. npm10개·Python182개 기존 고지 목록과 supplemental notices를 재사용했다. 확인된 새 고지 누락은0이다. 실제 FFmpeg 빌드는7.1 essentials이며 --enable-gpl/--enable-version3/--enable-libx264가 있다. LGPL-only 빌드로 표시하지 않는다. GPL 구성 사용에 관한 원칙은 [FFmpeg 공식 법률 안내](https://ffmpeg.org/legal.html),Node의 저작권/고지는 [v24.5.0 LICENSE](https://github.com/nodejs/node/blob/v24.5.0/LICENSE),Chromium 기본 고지는 [upstream LICENSE](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/LICENSE)를 확인했다.

위 확인은 실제 bundled Google-branded headless의 재배포 허가,정확한 FFmpeg/libx264 대응 소스/빌드 스크립트/제공 방식,Python GPL/LGPL source/relinking,MPL covered source,54폰트/27SHA 권리,win10toast0.9 정확한 provenance 및 기존 vendor credential-like9건 검토를 완료한 뜻이 아니다. **라이선스/보안 REVIEW_REQUIRED,배포 BLOCKED**를 유지한다. 임의 소스 제공 확약이나 재배포 승인을 만들지 않았다. 실제 설치파일/Worker 버전은 재제작·교체하지 않는다.

## 7. 사용자 품질 승인 및 어린이 시험

기존 무협5종·서진/도겸 대사·신규 편집기 결과 **7종 전부 SHA가 같다**. 사용자 시각·청취 판정은 모두PENDING이다. 자동 ROI·decode 성공을 미학적 자연스러움의 승인으로 바꾸지 않는다. 원래5종의 호흡/효과음은 실제 대사로 취급하지 않는다. amplitude3포즈의 품질 한계도 그대로다.

최종 주요 검수 파일: `C:/Projects/air-motion-phase1/output/air-motion-integration-001-20261205/component-storage-recovered-final/scene8-editor-native-24fps.mp4`.

눈 깜빡임·입술 경계/이중 윤곽·대사 시작/종료·듣는 인물의 입·머리/옷감 뿌리와 신체 보호·원화 일관성·전체 음성/영상 품질을 사용자가 직접 확인해야 한다. 이전 UAT 검수 대상/미승인 양식을 유지하며 `quality-review-targets.json`에 같은 원본을 연결했다. 승인된 어린이 source/voice/speaker/동일 원화 patch 묶음은 확보되지 않아 NOT_RUN이다. 새 유료 생성/TTS는0이다.

## 8. 출시 필수 개발 과제와 승인 과제

- **수정 완료 코드:** 필수 작업 file_name,교체 미디어 우선,동일 Plan 재적용 증명. 관련 회귀 PASS.
- **통합 작업:** 두 파일의 검토된 충돌 해소를 실제 승인된 통합 브랜치에 적용해야 한다. 현재는 사본만 검증했고 main을 병합하지 않았다.
- **실행/기술 검증:** 실제 격리 Auth/DB/STD 로그인 UAT가 필요하다. 특히 현재 제품 native 요청은 Windows DPAPI·로컬 파일·Local API 격리 경로이며 production에서 hard-OFF다. Vercel 운영용 admission/asset transport/Worker 전달과 실인증 연결은 현재 제품 경로에서 출시 검증을 마치지 않았다. **단순 flag 승인만으로 운영 가능하지 않다.** 기존 중앙 계약을 재사용하는 운영 연결의 구현·실증 범위는 별도 승인 개발 과제다. 이를 품질 승인 대기로 위장하지 않는다.
- **승인/자료:** 사용자 품질·어린이 승인 자산·실제 장편 대사 검증,Python164 CTO판정,라이선스/재배포·보안,운영 성능 결정이 필요하다. 내부 파일럿11.20fps 허용은 정식 운영의12fps 예외가 아니다.
- **환경:** C: 공간과 거절된 새 worktree 사본 정리는 사용자/정식 절차가 필요하다. 이 보고서 작성 중 가능한 저장 대응과 최종 커밋 상태는 아래 기록한다.

## 9. 독립 기존 유지보수 대상

기존 E2 retired music cleanup과D/C의 검사 계약/환경 개선은 기존 근거와 함께 별도 목록으로 유지했다. 보안/데이터/기존 STD 제작/PRO/Worker에 영향이 없다는 증거 없이 모두 독립 결함으로 선언하지 않는다. baseline FAIL은 필요 근거 중 하나이며 출시 면제는 CTO가 결정한다. 실제 확인한 새 native P0/P1은 별도 유지보수로 미루지 않고 코드로 수정했다.

## 10. 운영 배포 계획 — 실행하지 않음

1. CTO가 코드/통합 해소·출시 실패 판정·법적 배포 요건을 검토한다. 실제 격리 UI/DB/Auth 시험과 품질 결과를 확보한다.
2. 승인된 통합 브랜치에서 origin/main 최신 SHA를 다시 pin하고 해소안을 적용해 CI를 재검증한다. 배포 대상은 기존 `auth-web/`와 기존 Worker runtime 구성이다. 별도 앱/엔진을 만들지 않는다.
3. RC 코드의 신규 DB migration은0이다. 기존 air0239/0246 적용 상태는 승인된 환경에서 확인한다. source_selection은 기존 JSON metadata의 추가 필드이며 자동 DB 변환/기존 승인 영상 덮어쓰기는 없다.
4. 승인된 Vercel 웹 릴리스도 처음에는 기존 AE 기본/native OFF로 한다. 현재 로컬 전용 경로를 Linux 운영에서 켜지 않는다. 운영용 연결/자산 전달·권한/receipt 실증과 별도 기능 활성화 승인 전 공개 native 제작을 허용하지 않는다.
5. 기존 Manager·역할·capability·token 제한을 유지한다.0.0.8.7 TEST-ONLY 설치파일은 정식 배포 가능 표시로 바꾸지 않는다. 향후 승인된 Worker 설치/업데이트는 실제 런타임·라이선스·SHA와 버전 호환을 확인하고 기존 설정 보존/복귀 검증 뒤 제한된 시험 대상부터 적용한다. 이번에는 실행하지 않는다.
6. 실제 STD 제한 파일럿은 승인된 격리 환경에서 소수 프로젝트·정확한 저장 음성/준비 자산으로 실시한다. 새 source에는 새 source-bound 준비를 요구하고 미지원 효과는 명시적으로 거부한다. PRO 모델/권한/토큰 정책은 바꾸지 않는다.
7. 오류율·권한/소유권·중복/취소·SHA/receipt·재생·음성 동기화를 확인한 뒤에만 범위를 넓힌다. 자동 운영 queue 연결이나 policy 활성화는 별도 승인 사항이다.

## 11. 롤백 계획 — 실행하지 않음

권한/소유권 실패·source/audio SHA 불일치·잘못된 media 선택·receipt/취소/출력 손실이 발견되면 native 활성화를 중단하고 기존 AE 경로를 유지한다. 현재는 이미 production OFF다. 소유 작업만 기존 취소 API로 취소하고 다른 Worker 역할/앱을 강제 종료하지 않는다. 원본·이전 승인 영상·음성·준비 자산과 로그를 보존한다.

웹은 승인된 이전 Vercel 배포 또는 RC 커밋 역순 revert로 복귀한다. main reset/clean/강제 push를 사용하지 않는다. 추가 JSON 필드는 이전 웹에서 무시할 수 있으며 DB schema rollback/출력 삭제는 필요 없다. legacy native 결과는 내역/재생 파일을 유지하며 현재 source 검증 뒤 명시적으로 재적용한다.

이번 Worker 설치는 바뀌지 않아 실제 rollback이 필요 없다. 향후 설치 rollback은 검증된 기존 설치본과 설정/인증정보를 보존하고 해당 웹의 version/capability 조건을 함께 확인한다. 엄격한0.0.8.7 경로에 구버전을 섞어 native가 동작한다고 간주하지 않는다. 버전 복귀 중 native는OFF로 두고 실제 복구 검증 후 재승인한다.

## 12. 보존·저장 문제·최종 로컬 HEAD

local main e92e4e332031e78a53264bd69ce015dd64eac2e9와 시작 시22개 미추적 검토 파일 SHA,원본/영상/기존 보고서/설치파일을 보존했다. 원격 push/merge,운영 DB/queue/배포/Worker 교체,새paid/TTS/AfterFX/aerender는0이다.

C: 전체 worktree 체크아웃이 대형 원화 때문에 실패했고 Git이 첫 실패를 복구했다. sparse worktree 재료화도 공간 부족으로 실패해 새 복사본이 남았다. 그 **새 사본 정리도 자동 승인 검토에서 거절**됐으며 구체 사유UNKNOWN이다. 해당 삭제를 다른 방법으로 재시도하지 않았다. 기존에 거절된 STD 실행/안내/임시 정리도 반복하지 않았다. D:의 소스/의존성 사본에서 가능한 검증을 계속했다.

출시 판정표에 중복 내장됐던 기존 실패 원문은 **고정 Git commit/blob/JSON pointer와 SHA로 참조**한다. 원문은 기준 커밋과 기존 분석 파일·D: 사본에 그대로 보존하고,164개 nodeid·분류·미승인 상태를 새 판정 증거로 확인했다. 이는 테스트/원인 자료 삭제나 실패 허용 처리가 아니다. 기존 판정표 중복을 줄여 문서 갱신·커밋 저장 공간을 확보했다. 상세한 전후 hash와 전체 데이터 동등성 검사를 증거에 남겼다.

제품 커밋: **283b6df3b3ff3fb035252a1546ee6103cbb25d62**. 문서 포함 최종 HEAD/커밋·보존·build source proof는 `commit-evidence.json`에 기록한다. 전체 diff와 code-only diff,후보 integration patch,Node/Python·build/typecheck·API 증거 및164건 판정을 RC 검토 ZIP에 보존한다. 토큰/운영 env/브라우저 인증/설치 binary는 포함하지 않는다.

## 13. MOTION-008B 착수 가능 여부

**불가.** 이번 작업은 격리 RC 코드·검증·계획 준비다. 실제 인증 UI/운영 연결 기술 검증,출시 실패 판정,품질/자료·라이선스·보안·운영 성능의 승인 없이 정식 출시를 진행하지 않는다. 실제 main 병합/운영 배포/MOTION-008B를 수행하지 않았다. 로컬 결과를 제출하고 CTO 검토를 기다린다.
