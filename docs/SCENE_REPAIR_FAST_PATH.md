# 국소 씬 수정 빠른 실행 경로

사용자 요청 2026-12-08: 4.625초 입 수정에 약49분을 소비한 원인을 해결한다.
입·눈 등 작은 수정과 AE 레이어 전체 연출/영상 생성을 구분한다. 아래 경로는
현재 **입 국소 합성**만 구현했다. 다른 종류를 자동 지원한다고 주장하지 않는다.

## 실행 순서

운영 준비에서 `python scripts/prepare_scene_repair_runtime.py`를 한 번 실행한다.
공유 `.runtime/scene-repair` 가상환경에 검증한 버전을 설치한다. Windows 격리 CLI는
일반 사용자 AppData의 설치 패키지를 읽지 못할 수 있으므로 일반 Python의
find_spec 성공만으로 CLI 준비 완료라고 판단하지 않는다. context에 기록된
공유 Python 경로로 실행한다. 장면마다 pip/pydeps를 만들지 않는다. 실제 격리
실행 시험은 별도로 기록하며 이 준비는 브라우저 접근 권한을 바꾸지 않는다.

1. 통합워커는 현재/앞뒤 최대3씬만 조회해 전용 폴더에 `scene-repair-context.json`
   및 `scene-snapshot.json`을 만든다. payload 전체를 다시 조회하지 않는다.
   context의 `python_executable`(워커가 실제로 검사한 Python)을 사용해
   `python -m worker.scene_repair_prepare CONTEXT_FILE`로 SHA 캐시 원본을 받는다.
   dependencies가 이미 true면 설치를 반복하지 않는다. 지시/선택 변경은 충돌이다.
   `matching_mouth_recipe`는 같은 프로젝트·씬·영상 SHA와 음성/대본/기타 메타데이터가
   일치할 때만 제공한다. 같은 원본의 이미 준비한 마스크·추적·윤곽은 복사해
   현재 요청 부분만 수정한다. 다른 얼굴/소스에 좌표를 재사용하지 않는다.
2. 실제 원화/선택 영상과 해당 부분을 관찰한다. 입 국소 수정에는 AE GUI를
   먼저 열지 않는다. 원본별 clean plate와 **이전 입 전체 이동 범위+새 입 전체
   범위**를 포함하는 검토한 mask, 실제 추적 행렬, 승인 음성의 기존 프레임별
   weights와 recording SHA, 옆얼굴/정면에 맞는 윤곽을 준비한다. 다른 씬의 좌표를
   복사하지 않는다. 배경·얼굴 외곽선·인접 인물을 마스크에 넣지 않는다.
3. `python -m worker.scene_mouth_patch preview PLAN`은 각 발음 최고 가중치,
   섞이는 전환 구간, 시작/끝의 수정 전후 시트를 만든다. **실제 시트를 한 번
   관찰**해 잔상/중복 입/코·턱 침범을 바로 고친다. 전체 영상을 만든 후 처음
   발견하는 방식으로 되돌아가지 않는다. 단일 윤곽 보간으로 이중 노출을 없앤다.
4. `python -m worker.scene_mouth_patch render PLAN --reviewed-preview-sha SHA`
   로 한 번 출력한다. 입력/미리보기 SHA가 바뀌면 거부한다. 원본 클립의 외부
   픽셀·카메라·바람·자막·전환과 원본 음성 스트림/프레임 시계를 유지한다.
   실제 파일 디코딩 및 불변 영역 기본 확인을 실행한다. 입력/출력 SHA가 같으면
   검증된 출력 receipt를 재사용한다. 새 AI 전체 영상 검수 루프를 추가하지 않는다.
5. 최종 MP4의 수정 구간을 실제로 확인하고 `scene-local-finish-plan.json`으로
   인계한 뒤 종료한다. 등록 코드를 매번 작성하지 않는다. 통합워커가 현재 회차/
   lease/지시 revision/원본 선택을 확인하고 저장소 왕복 SHA·DB 비교·씬 선택·결과
   영수증을 처리한다. 인증 재생 성공 여부는 별도 증거이며 실패를 성공으로 만들지 않는다.

## 렌더 입력 계약

`scene_mouth_patch/v1` JSON 필드:

- `video`, `artwork`, `clean_plate`, `mask`, `tracking`, `visemes`: 각 `{file: 절대경로, sha256}`.
- `clock`: `{frames,fps,width,height}`, `mouth_id`, `recording_sha256`.
- `tracking` 파일: 각 프레임 `{frame,matrix:[[a,b,c],[d,e,f]],median_error}`.
- `visemes` 파일: 기존 mouth 레코드 배열, `id`, `recording_master_sha256`, `weights`.
- `crop:[x,y,x2,y2]`, `contours:{REST,A,EO,EI,O,U,L}`의 원화 좌표 점 목록.
- `preserve_tail_frames`: 실제 기존 전환 프레임 수. `max_tracking_error_px`: 검토 기준.
- `source_review:{artwork_sha256,notes}`: 실제 원본과 마스크/원근 검토 기록.
- 선택 색/치아 범위: `inside_rgb`, `outline_rgb`, `teeth_rgb`, `teeth_fractions`(7개).

최종 인계 `scene_local_finish/v1`:

```json
{
  "contract":"scene_local_finish/v1",
  "project_id":"현재 UUID", "scene_number":4,
  "direction_revision":"현재 저장 revision",
  "source_prior_asset_id":"수정 시작 기준 자산",
  "source_prior_sha256":"그 기준 영상 SHA",
  "source_image_sha256":"기준 preview의 원화 SHA",
  "clock":{"frames":111,"fps":24,"width":1672,"height":942},
  "render_plan":"현재 회차 폴더의 렌더 PLAN 절대경로",
  "render_receipt":"같은 폴더의 mouth-patch-result.json 절대경로",
  "reviewed_sha256":"실제로 확인한 최종 MP4 SHA",
  "review_notes":"실제 수정 구간 관찰 결과와 남은 제한"
}
```

## 실패를 반복하지 않는 기준

- AE 전용 기능/편집 AEP 납품이 필요하면 AE를 유지한다. 본 렌더 전에 작은
  파일 출력 시험을 **한 번** 수행한다. QUEUED/호출 반환/빈 파일은 성공이 아니다.
  파일 생성이 안 되면 같은 호출을 반복하지 말고 구체적인 원인 또는 이미
  허용된 대체 엔진으로 분기한다. 공유 AE 앱 강제 종료나 보안 설정 우회는 금지다.
- 로그인/브라우저 host/권한 거부는 한 번 실제 확인 후 별도 장애로 기록한다.
  국소 렌더에 불필요한 Flow/Chrome 호출을 하지 않는다. 거부를 다른 기술로 우회하지 않는다.
- 검토 기록/등록 코드를 새로 만드는 것보다 공통 도구를 사용한다. 기존 원화,
  음성, 타이밍, 원본 자산과 다른 사용자의 편집을 보존한다.
- 새 원근·원화·실제 음성 판단은 여전히 사람/작업자의 판단이 필요하다.
  벤치마크의 렌더 초수를 모든 새 수정의 납품 시간으로 약속하지 않는다.
