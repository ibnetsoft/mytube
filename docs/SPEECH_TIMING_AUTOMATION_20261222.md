# WhisperX 자동 보조 검증

2026-12-22 사용자 지시: 기존 제작 흐름에 자동 연결하되 원본 음성과 확정 타이밍을 유지하고, 불확실한 구간만 품질 메모와 웹 화면에 표시한다.

## 동작 계약

- 최종 음성이 선택되거나 저장된 대사/시간표가 바뀔 때 DB trigger가 검증을 예약한다. 구간 미리듣기 자산만 생성한 경우는 최종 음성 선택이 아니므로 예약하지 않는다.
- 새 `std_speech_timing_reviews`가 요청·lease·checkpoint·결과를 보관한다. 검증 워커가 수정할 수 있는 대상은 이 표뿐이다. 기존 project/assets/음성/자막/입/AE/렌더 입력과 품질 메모는 덮어쓰지 않는다.
- fingerprint는 소유자·프로젝트·선택 음성 ID/실물 SHA·언어·녹음 기준 대사·화자·편집 시점/음성 설정에 묶인다. 같은 요청은 중복 예약하지 않는다. 취소·소유권·원문·시간표·음성 변경 후에는 과거 결과를 현재 결과로 게시하지 않는다.
- 기존 통합 로컬 워커의 AE lane에 `speech_timing` 역할을 추가했다. 기존 제작 역할을 우선하며 한 번에 최대8행/90초 분석창으로 나누고 checkpoint를 남긴다. 분석 subprocess는180초 제한이며 lease20분으로 보호한다. 긴 에피소드를 한 번에 메모리에 디코딩하지 않는다.
- 원본 파일은 SHA로 확인하여 캐시하고, 검증용 mono48kHz WAV 사본에서만 crop/resample한다. 분석창 origin을 원래 시간표로 복원한다.50ms 이하의 디코더 끝 반올림 차이는 분석 사본의 무음으로만 표시/기록하고 원본은 유지한다. 그보다 큰 길이 오류는 성공 처리하지 않는다.
- WhisperX CTC와 독립 Silero 발화 검출을 비교한다. 낮은 support, 누락된 음절, 창 끝에 붙은 말끝, 모델 간 불일치, 저장된 편집 시점과 녹음 기준 시점 차이, 기준 밖/불확실한 대사 간격만 `quality_notes`로 남긴다. 모델 추정값을 청취 합격이나 정확한 발화 끝으로 표시하지 않는다.
- 검증 실패는 재시도 대기/별도 안내이며 제작 완료 조건이나 승인된 녹음의 사용 여부를 바꾸지 않는다. 원본으로 되돌아가는 임의 fallback이나 새 유료 음성 생성은 없다.

## 웹 화면

음성·연출/자막·렌더 화면에 `SpeechTimingNotes`를 연결했다. 불확실한 씬/대사 번호, 원래 시간 범위, 구체적인 검토 사유를 표시한다. 정상 구간은 나열하지 않는다. 검증 실패 안내와 추정 시점의 불확실성을 구분한다.

`GET /api/std/projects/{id}/speech-timing`은 기존 인증을 사용한다. DB RPC 안에서 실제 owner를 다시 확인하고 현재 fingerprint에 해당하는 결과만 반환한다. 현재 editor의 선택 음성 ID와 저장 버전이 API의 현재 버전과 다르면 메모를 숨긴다. 다른 탭/워커에서 바뀐 경우에도 오래된 메모가 계속 남지 않도록 재확인하며 숨겨진 탭은 DB를 조회하지 않는다.

클라이언트에는 소스 저장 경로, 서비스키, 원시 모델 tensor/전체 정렬 원문을 전달하지 않는다. 새 표에는 RLS를 적용하고 anon/authenticated의 직접 읽기/쓰기 및 claim/finish/source 함수 실행을 차단했다. API의 owner 검증 후 service role만 접근한다.

## 실행 환경

웹에는 WhisperX나 GPU 의존성을 추가하지 않았다. CPU 분석용 Python 환경은 별도다. 현재 PC는 기존 검증 환경의 WhisperX3.8.6/torch2.8.0+cpu를 재사용한다. 실제 한국어 모델 검증을 수행했으며 다른 언어는 해당 언어 정렬 모델이 필요하다. 공식 공개 모델의 최초 다운로드는 로컬 모델 준비이며 유료 추론 API가 아니다. 준비/지원 오류는 자동 합격으로 만들지 않는다.

설정은 `AIR_SPEECH_TIMING_PYTHON`, `AIR_SPEECH_TIMING_MODEL_CACHE`, `AIR_SPEECH_TIMING_HF_HOME`, `AIR_SPEECH_TIMING_NLTK_DATA`, `AIR_SPEECH_TIMING_WORK_DIR`, `AIR_SPEECH_TIMING_OFFLINE`을 사용한다. 다른 워커의 모델 경로·TEMP·녹음 설정을 전역 변경하지 않는다. 별도 venv에 `worker/requirements-speech-timing.txt`를 설치한 뒤 `pip install --no-deps whisperx==3.8.6`을 실행하는 alignment 전용 구성이다. 최초 모델/문장 tokenizer 준비는 [로컬 비교 기록](MEDIA_TIMING_RENDER_COMPARISON_20261222.md)을 따른다.

## 검증과 보존

- 실제 기존13.2초 녹음과 후반 발췌를 새 분석 경로에 넣어 검증했다. 원본 WAV SHA를 전후 확인하고 분석 origin을 원래 시점으로 복원했다. 원본 편집/재녹음/재렌더는 수행하지 않았다.
- 실제 SQL 실행 검사: 최종 음성 선택 시 자동 예약, 미리듣기 미예약, 중복 제거, 올바른 lease만 완료, 소유권 차단, 대본/시간 변경·취소 후 과거 결과 제외, 검증 전후 프로젝트/음성 행 동일, RLS/함수 권한을 확인했다.
- 브라우저 검사: 인증 헤더 전달, 불확실 메모 표시, 정상 결과 숨김, 프로젝트/소스 변경 즉시 과거 메모 제거, 다른 선택 음성의 결과 숨김, GET 외 변경 요청0을 확인했다.
- 신규 검증기/투영/역할 우선순위 Python18개와 새 SQL/브라우저2개 검사를 통과했다. 물리C:의 현재 운영 main 기반 격리 소스에서 Next production build를 통과했다. 배포와 워커 채택의 실제 영수증은 작업 기록을 따른다.
- 확장 회귀의 기존 레거시6건은 현재 워커에서 종료된 coordinates/highlight/video-tail 경로와 오래된 HTTP mock을 기대했다. 외부 네트워크를 차단한 변경 전 운영 소스(`9608a311`)와 변경 후 비교 모두38 PASS/동일6 FAIL이었다. 이 요청에서 종료된 역할을 되살리거나 기존 실패를 신규 전체 통과로 보고하지 않았다.

실행 근거: `D:/AIRStudioExperiments/speech-timing-auto-20261222/`의 build/DB/runtime/model/browser/audit 영수증. 기존 확정 프로젝트에 대한 일괄 재검증을 실행하지 않았다. 향후 선택되는 최종 녹음부터 자동 검증한다.
