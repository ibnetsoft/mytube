# AIR-MOTION-UAT-001 인수 시험 준비 및 제품 검증 보고

작성일: 2026-12-06 KST. Repository `ibnetsoft/mytube`, branch `codex/air-motion-phase1`. 기준 HEAD `65a88a05ad042a0f88f4c1b3dcd70f11e3a5eb1b`. **제품 수정 커밋 `e65b46d513410f1d493a01663a2e4503db01e332`**. 문서 포함 최종 HEAD는 `output/air-motion-uat-001-20261206/commit-evidence.json` 및 최종 완료 메시지에 기록한다.

## 1. 실제 사용자 시험 가능 여부

**부분 준비 완료. 기존 영상 7종의 시각·청취 검수는 가능하다. 실제 STD 로그인부터 영상 재생까지의 전체 인수 시험은 BLOCKED/NOT_RUN이다.** 제품 연결은 기존 구현을 재사용했고, 준비 과정에서 실제 편집기 결함 두 가지를 수정했다. 신규 애니메이션·엔진·중복 편집기·검수 HTML을 만들지 않았다. 전체 사용자 UAT를 PASS로 선언하지 않는다.

| 환경·시험 | 상태 |
|---|---|
| 기존 격리 Worker0.0.8.7/runtime SHA·capability·인증된 Local API 읽기 | 현재 PASS |
| 기존 STD 편집기 컴포넌트와 진행/준비/취소 제어 | 현재 회귀 PASS. synthetic transport의 컴포넌트 시험 |
| 실제 제품 API→Worker→receipt→MP4→씬 적용·재생 | INTEGRATION-001의 실제 증거 재사용. 해당 서버/Core 소스·출력 SHA 불변 확인 |
| 사용자 직접 영상 시청·청취 | 검수 대상 및 미승인 기록 양식 준비. 사용자 판정 PENDING |
| 실제 STD 로그인·프로젝트 선택·전체 인증 UI·실제 격리 DB/Auth | BLOCKED/NOT_RUN. 시험 주소·실사용 UAT 계정·인증 백엔드 미제공 |
| 정식 출시/MOTION-008B | 승인 없음·차단 유지 |

운영 DB/queue·운영 Worker를 시험 환경으로 사용하지 않는다. 기존 시험 설치 `D:/AIR-Motion-Isolated-Closeout-e2302a14/install`을 그대로 재사용했다. 신규 설치/업데이트/패키지 버전 변경은0건이다.

## 2. 전체 STD 인증 UI 상태

기존 자동 승인 검토가 STD 서버 실행과 해당 실행 안내 문서 저장을 거절한 상태이며 구체적 이유는 **UNKNOWN**이다. 이번 세션에는 이를 해제할 정식 예외 실행 절차가 제공되지 않았다. 거절 명령/저장 작업을 반복하거나 다른 포트·경로·인증 모형 서버로 우회하지 않았다. 이번 STD 서버 실행 요청은0회다.

Node/브라우저 검사에서 기존 `StdSceneAeEditor`와 `useStdSceneAe`를 실제 실행했다. Playwright가 메모리 안에서 요청/응답을 가로채 지연·오류·상태를 재현한다. listening 웹 서버, 실제 로그인 또는 실제 Supabase DB/Auth를 실행한 검사가 아니다. 이 결과와 이전 API 통합 성공을 전체 인증 UI의 성공으로 바꾸지 않는다. Worker Local API의 실제 DPAPI 인증 조회 성공도 STD 사용자 로그인 성공과 구분한다.

전체 사용자 흐름 12단계(로그인→프로젝트→씬 편집기→native 선택→설정 저장→준비 확인→요청→Worker→MP4→씬 적용→재생→재제작/취소)는 `UAT_ACCEPTANCE_RECORD.template.json`에 각각 human_execution=NOT_RUN, verdict=null로 준비했다. 서버 시작 명령이나 거절된 실행 안내는 이 보고서에 재작성하지 않는다.

## 3. 실제 제품 연결 상태

기존 활성 STD page→기존 scene editor→`/api/std/projects/[projectId]/air-motion`→기존 server freeze/canonical Plan→기존 Local API queue/Worker0.0.8.7→실제 output receipt·byte SHA→별도 영상 자산·명시적 씬 적용·기존 player 경로를 유지했다. 운영 기본 AE와 production native OFF, 소유권·저장 음성/원화 SHA·화자·시간표·capability·HTTP409·동일 입력 dedup 보호는 변경하지 않았다.

`reused-integration-evidence.json`에서 서버/공통 Core8파일의 기준 커밋 내용이 같은지 확인했고, 이전에 raw SHA가 기록된 제품 파일은 그 SHA도 일치한다. Worker 코드와 설치파일, 음성 시계, compositor/encoder를 변경하지 않았다. 따라서 새 영상을 만들거나 기존15분/무협 영상을 다시 인코딩하지 않았다.

기존 실제 결과는 1920×1080,24fps CFR,203프레임/8.458333초의 NVENC MP4다. 저장 대사 PCM406000sample/48kHz,기존 decoded QA에서 음성 오프셋0·화자별 pose 오류0·비발화/무음의 열린 입0을 검증했다. 현재 파일 SHA는 `15308918c5b5cdc365d3709c91455bdc40d7232df1de6847d2976fd3a2b0b635`로 같다. amplitude 3포즈 립싱크이며 음소 인식 기반 정밀 립싱크로 표현하지 않는다. 이전 실제 취소·retry·부분 출력 제거·중복 방지 증거도 재사용했다.

이번 현재 Worker preflight는 실제0.0.8.7 package marker·runtime SHA·capability를 확인하고 기존 완료 작업 `1913d627-b9d0-59d7-8d4a-dd3435ec4190`을 인증된 격리 API로 읽었다. 새 작업 제출0건,새 MP4 생성0건이다. `worker-readiness.json` 참조. 운영 DB/queue에는 접속하지 않았다.

## 4. 실제 수정한 코드와 재현

제품 변경은 `auth-web/components/StdSceneAeEditor.tsx` 한 파일이다. `auth-web/tests/std-air-motion-uat-ui.cjs`에 기존 컴포넌트 회귀5건을 추가했다. 기존 시험 삭제·assertion 약화·skip/xfail 추가는 없다.

| 결함 | 실제 수정 전 재현 | 영향·수정 |
|---|---|---|
| UAT-P1-001: 오래된 상태 조회가 새 응답을 덮어씀 | 준비 성공이 지워짐,구체적 부족 자산 안내가 사라짐,취소 표시가 예전 렌더링으로 되돌아감. 수정 전3개 검사 FAIL | 씬별 요청 revision과 프로젝트/인증 scope로 오래된 응답을 제외. 요청 중 poll 적용을 막고 준비/부족 결과를 다음 명시적 행동까지 보존 |
| UAT-P1-002: Worker PREPARING 제어 누락 | Worker 준비 중 제작 버튼/제작 방식 선택이 열림. 수정 전1개 검사 FAIL | 준비·대기·렌더·검증 중 준비/제작 재요청과 renderer 전환을 막음. 공통 action 진입점도 검사하므로 다른 기존 요청 버튼 경로의 반복도 막음. 취소는 유지 |

수정 전 네 개 결함 검사는 **4FAIL**,동일 검사 수정 후 **4PASS**다. 다섯 번째 양성 회귀는 준비 확인 후 명시적 제작이 상태 조회를 재개하여 queued→rendering→complete를 표시하는지 확인한다. PREPARING 검사에서는 실제 버튼 상태뿐 아니라 hook의 action을 직접 호출해 POST0건도 검증한다.

이 수정은 UI 관찰/요청 제어 범위다. 서버 queue의 기존 deterministic identity를 새로 만들거나 Worker의 실제 취소 계약을 대체하지 않았다. 준비 결과를 보존한 뒤에도 명시적인 새 제작 요청은 정상 polling을 재개한다. 프로젝트/인증 변경 때 revision과 보존 상태를 초기화한다.

## 5. 사용자 품질 검수 대상

기존 영상은 모두 원래 위치에 보존했고 각 byte SHA가 기존 기록과 일치한다. 재생 가능한 검수 대상은 아래7종이다. 기존 읽기 전용 갤러리 `C:/Projects/air-motion-phase1/output/air-motion-pilot-001-20261205/review.html`에서 원래6종을 보고, 신규 편집기 결과는 아래 링크로 별도 재생할 수 있다. 중복 player/편집기를 추가하지 않았다.

| 대상 | 실제 파일 | 사용자 승인 |
|---|---|---|
| 눈 깜빡임 | [A-blink](C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/motion007r-A-blink.mp4) | PENDING_USER_REVIEW |
| 입 3포즈 전환 | [B-three-poses](C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/motion007r-B-three-poses.mp4) | PENDING_USER_REVIEW |
| 머리카락 | [C-hair](C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/motion007r-C-hair.mp4) | PENDING_USER_REVIEW |
| 어깨 옷감 | [D-shoulder](C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/motion007r-D-shoulder.mp4) | PENDING_USER_REVIEW |
| 전체 복합 효과 | [E-combined](C:/Projects/air-motion-phase1/output/air-motion-007r-20261204/final/motion007r-E-combined.mp4) | PENDING_USER_REVIEW |
| 서진·도겸 실제 저장 대사 | [scene8-dialogue](C:/Projects/air-motion-phase1/output/air-motion-007r4-20261205/dialogue-half-repair/scene8-saved-dialogue-native-24fps.mp4) | PENDING_USER_REVIEW |
| 실제 씬 편집기 연동 서진·도겸 저장 대사 | [scene8-editor-integration](C:/Projects/air-motion-phase1/output/air-motion-integration-001-20261205/component-storage-recovered-final/scene8-editor-native-24fps.mp4) | PENDING_USER_REVIEW |

A는 눈 주변 잔상·양눈 동기화·자연스러움,B는 closed/half/open 경계,C는 머리카락 뿌리/얼굴 보호,D는 어깨/옷감/신체 보호,E는 복합 효과와 원화 일관성을 확인한다. 이 다섯 영상의 원음은 호흡·효과음이므로 실제 대사 립싱크 성공으로 승인하지 않는다. 서진·도겸의 저장 대사 및 신규 편집기 결과에서는 실제 발화자/듣는 캐릭터·대사 시작/종료·무음·반열림 입술/alpha/이중 윤곽·청취 품질을 확인한다.

자동 decoded/ROI 검증은 이전 기술 증거다. 이번에 사용자의 미학적·청취 승인을 대신 생성하지 않았다. `UAT_REVIEW_TARGETS.json`은 SHA와 대상별 항목을 담고 있으며 모든 user_verdict가 PENDING이다. 얼굴·입술 자연스러움이나 실제 작품 품질은 현재 미승인이다.

## 6. 어린이 만화 시험

기존 R4/R5의 제한된 로컬 자산 조사와 `children-readiness.json`을 재사용했다. 이번 인수 자료 묶음에 같은 승인 원화·확정 대사·화자·prepared patch가 연결된 어린이 작품이 추가되지는 않았다. 전체 PC에 어린이 파일이 전혀 없다고 단정하지 않는다. 장르/승인 근거 없는 기존 가족 만화 후보나 무협 영상을 어린이 성공으로 재분류하지 않았다. **실제 어린이 제작은 NOT_RUN**이다.

최소 필요한 자료는 어린이 프로젝트/씬 ID,승인 원화와 SHA,기존 저장 음성과 대사/고유 화자/voice/시간표,같은 source의 closed/half/open·양눈 patch와 좌표 검수,선택한 표정/mask/GIF/anchor 계약이다. 기존 자산이 확인되기 전 신규 유료 생성/TTS를 호출하지 않는다. 부족 상태를 이번 작업 전체의 중단 사유로 삼지 않았다.

## 7. 잔여 Python 실패 판정

이전 전체 검사2391건의2220PASS/164FAIL/7SKIP/collection error0을 재사용했다. 이번 전체 Python은 재실행하지 않았다. 사용자 요구 필수34건은 현재 환경에서 다시 실행해 모두 PASS다. 기존164건의 분류는 D:오래된 시험 계약153,C:환경9,E:독립 후보2이며 CTO 출시 제외 승인=false를 유지한다.

독립 후보2건은 retired Python music endpoint의 concat 임시 파일 cleanup 오류로,기준 커밋 재현·현재 auth-web/Worker 호출 관계와 별도 유지보수 근거가 기존 자료에 있다. 이것도 출시 허용 승인이 아니다. D/C 분류 역시 보안·주요 제작 기능의 무해함을 이번에 새로 확정한 뜻이 아니다. 기존 판정표/근거를 보존하고 CTO 검토를 유지한다. 이번 UI 변경을 이유로 인증/권한/데이터 보호 또는 주요 제작 관련 실패를 별도 유지보수로 임의 이동하지 않았다.

근거: `docs/AIR_MOTION_RELEASE_GATE_MATRIX.json`, `output/air-motion-008a-closeout-20261205/maintenance-candidates.json`,이번 `release-blockers-reused.json`. 기존 release matrix는 수정하지 않았고 full Python FAIL/제외 REVIEW_REQUIRED를 유지한다.

## 8. 라이선스 상태

기존0.0.8.7 실제 설치 payload 기반 license closeout 및 pilot 확인을 재사용했다. 현재 runtime 검증과 package marker는 distribution_allowed=false다. 라이선스 overall=REVIEW_REQUIRED,출시 gate=BLOCKED를 유지한다. Node/Chromium/FFmpeg·libx264/npm/Python 구성의 재배포 조건과 소스 제공 관련 승인 과제를 자동 해제하지 않는다. 기존 기록에는 win10toast0.9의 정확한 wheel/source license provenance 확인 필요가 남아 있다.

이번 변경은 기존 React 코드와 기존 검사 도구만 사용한다. 신규 라이브러리/라이선스·notice 누락이나 설치 payload 변경은 발생하지 않았다. 법률적 판단/재배포 권한 승인을 새로 완료한 것이 아니다. 시험 설치파일은 TEST-ONLY/NOT-FOR-PRODUCTION 그대로다.

## 9. 최종 회귀 및 남은 출시 차단

| 검사 | 이번 결과 |
|---|---|
| 기존 Node310 + 신규 컴포넌트5 | **315PASS**,FAIL/SKIP/cancel0. 기존310 title 모두 유지. `node-final.tap`, `baseline-coverage.json` |
| 필수 Python34 | collected/executed34,PASS34,FAIL/SKIP/collection/setup/teardown error0. `required-python/pytest-results.json` |
| TypeScript | PASS(exit0), `typecheck.log` |
| production build | PASS(exit0), `web-build.log` |
| build 사본 동일성 | tracked1310파일 복사 SHA 확인. 제품/스크립트 원본과1309파일 byte 동일,사본의 next.config만 webpack disk cache OFF. 기존 타입/정적 페이지 생성 설정 유지. `build-source-proof.json` |
| 기존 STD/AE/PRO,인증·권한·SHA·HTTP409 | 기존310 관련 회귀 내 PASS. 실제 운영 AE 실행/STD 사용자 로그인은 별도 NOT_RUN. 정책·모델·권한·토큰 변경 없음 |
| 실제 Worker 전달·MP4·receipt·적용·재생·취소 | 이전 실제 제품 통합 증거 재사용,서버/Core/Worker 불변 및 MP4 SHA 확인. 현재 runtime·인증된 API 읽기 PASS |
| 전체 실제 인증 UI/실제 사용자 UAT | BLOCKED/NOT_RUN. 컴포넌트/API 성공으로 대체하지 않음 |

이번에는 이전에 성공했던 동일 드라이브·캐시 OFF의 별도 build 사본 방식을 처음부터 사용했다. 예전 생성 `.next`/거절된 임시 정리 대상은 삭제·이동·우회하지 않았다. 새 시험 자료와 소스 사본은 이번 output에 보존했다. 필수 Python은 동일 사본의 first-party 코드와 격리 home/네트워크·DB audit를 사용했고 운영 데이터를 쓰지 않았다.

남은 출시 차단은 전체 실제 인증 UI·로컬 DB/Auth 검증,실제 사용자 UAT/시각·청취 품질 승인,어린이 승인 자료 및 실제 제작 검증,기존 Python164건의 CTO 출시 판정,재배포 라이선스 승인,정식 운영 성능 승인이다. UI 결함 수정과 관련 회귀는 끝났지만 이 항목들을 기술 PASS로 바꾸지 않았다. 추가 신규 애니메이션이나 반복 성능 최적화를 하지 않았다.

## 10. 사용자 직접 수행 항목

1. 기존 갤러리와 위 MP4를 재생해 눈·입·화자·머리카락·옷감·원화 일관성·전체 음성/영상 품질을 확인한다. 영상마다 통과/수정 필요/보류와 정확한 시점·캐릭터·관찰을 남긴다.
2. `output/air-motion-uat-001-20261206/UAT_ACCEPTANCE_RECORD.template.json`의 reviewer/일시/품질 항목에 실제 판정을 기록한다. 현재 null/PENDING은 사용자 승인이 아니다.
3. 전체 로그인 UAT는 정식으로 승인된 격리 웹 실행 환경·로컬 DB/Auth·시험 계정이 마련된 뒤12단계를 실행한다. 현재 제공된 활성 시험 URL/계정은 없으므로 지금 가능한 작업처럼 안내하지 않는다. 실행 전에 production DB/queue와 분리된 근거가 필요하다. 기존 거절 명령을 재실행하라는 요청은 하지 않는다.
4. 어린이 시험의 승인된 기존 프로젝트/씬 및 자료 묶음,Python 제외/추가 수정·라이선스·운영 성능의 CTO 결정을 제공한다. 이 항목의 승인과 미해결 제품 결함을 혼동하지 않는다.

## 11. 로컬 HEAD와 보존

제품 커밋은 `e65b46d513410f1d493a01663a2e4503db01e332`다. 변경은 기존 편집기1파일과 신규 회귀1파일이며 보고서는 별도 문서 커밋에 기록한다. 문서 포함 최종 HEAD는 `output/air-motion-uat-001-20261206/commit-evidence.json`에 보존한다. 이번 전체 diff와 검토 증거도 같은 output 및 `docs/AIR_MOTION_UAT_001.diff`에 준비한다.

기존 local main `e92e4e332031e78a53264bd69ce015dd64eac2e9`,시작 시 미추적 검토파일21개 SHA,원본 자산·영상7종·이전 보고서/검토자료를 보존했다. 기존 설치 Worker 교체0,신규 작업/영상0,paid API/TTS0,운영 DB/queue 변경0,push/merge/배포0이다. 거절된 서버/안내 저장/임시 파일 정리 작업을 반복하지 않았다.

롤백은 이후의 미커밋 작업을 보존하고 이번 문서 및 제품 커밋만 역순 `git revert`한다. main reset/clean/강제 push/임의 merge를 사용하지 않는다. 이번에 Worker/DB/자산을 변경하지 않았으므로 운영 설치·데이터 롤백 작업은 없다. 거절된 임시 파일 정리는 별도 제한을 그대로 유지한다.

## 12. MOTION-008B 착수 여부

**착수 불가.** 전체 실제 사용자 UAT·품질·기존 출시 판정과 라이선스·운영 성능의 CTO 최종 승인이 남아 있다. 정식 운영 출시 및 배포를 진행하지 않았다. 이번 로컬 수정·검증 및 검수 자료 준비를 완료한 뒤 CTO 검토를 기다린다.
