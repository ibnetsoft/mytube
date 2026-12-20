# 상품관리 × AIR Studio 연동 API — 1차 구현

상품·옵션·원본 사진의 버전 저장, 제작 설정 미리보기·명시적 접수,
제작 슬롯 대기, 기존 쇼핑 제작 경로 연결 및 상태 조회를 제공한다.
마켓 상품 등록·영상 업로드 API는 이번 범위에 포함하지 않는다.

## 연결

AIR Studio → 쇼핑쇼츠 → **멀티마켓 상품 연동**에서 판매점 ID와 연결 이름을
입력하고 키를 만든다. 서버에만 보관하고 브라우저 번들·URL·로그에 넣지 않는다.
키는 한 번 표시하며 90일간 유효하다. **연동 키 갱신**은 상품·요청 연결을 유지하고
기존 키를 즉시 교체한다. **연결 해제**는 키와 대기/접수 실패 요청을 중지한다.
이미 시작한 작업·완성본은 기존 ‘내 쇼핑쇼츠 제작’에서 관리한다.

기본 주소: `https://studio.airing.work/api/commerce/v1`

외부 프로그램 요청 헤더:

```http
Authorization: Bearer <연동 키>
Content-Type: application/json
```

소유자와 판매점은 키에서 결정한다. 호출자가 이메일을 전송해 다른 계정을
선택할 수 없다. 별도 판매점에는 별도 연결을 만든다. 로그인한 AIR 사용자의
세션도 지원하며, 목록·저장 시 `connection_id`로 자기 연결을 지정한다.
연결 키 생성·갱신·해제는 AIR 로그인 세션만 허용한다.

## 경로

| 메서드·경로 | 기능 |
|---|---|
| `GET /connections` | 로그인 사용자의 연결 목록. 키 값·해시는 반환하지 않음 |
| `POST /connections` | 로그인 사용자가 연결 생성. `{external_store_id,label}` |
| `POST /connections` | `{action:"rotate",id}` 키 교체 / `{action:"revoke",id}` 연결 해제 |
| `POST /products` | `{product,expected_revision}` 신규·수정. 신규 버전은 `0` |
| `GET /products` | 현재 연결의 최근 상품 50개 |
| `GET /products/{id}` | 현재 상품 버전·옵션·사진 자료 |
| `POST /products/{id}/video-plan` | `{variant_id,settings}` 최종 제작 설정·해시 반환. 생성 실행 없음 |
| `POST /video-requests` | 확정한 상품·설정으로 제작 접수 |
| `GET /video-requests` | 최근 요청 50개와 연결된 실제 제작 상태 |
| `GET /video-requests/{id}` | 특정 접수·실제 제작 단계·결과 참조 |
| `POST /video-requests/{id}` | `{action,expected_revision,expected_run_revision}` 취소·실패 단계 재시도 |

조회는 파일 바이트를 반복 다운로드하지 않는다. 기존 제작 경로가 검증·등록한
완성본의 자산 ID·SHA와 소유자용 재생 주소를 반환한다. `owner_video_url`은 AIR
로그인이 필요한 주소이며 공개 CDN 링크나 외부 프로그램용 다운로드 권한이 아니다.
서버 간 미디어 다운로드·콜백·마켓 첨부는 별도 후속 범위다. 이 단계는 상태 폴링을 쓴다.

## 공통 상품

다음은 데이터 형식 예시다. `sha256`에는 실제 사진 바이트의 해시를 넣어야 한다.
예시 URL·해시로 실제 제작을 시작하지 않는다.

```json
{
  "product": {
    "contract": "commerce_product/v1",
    "external_id": "catalog-top-001",
    "name": "면 반소매 티셔츠",
    "brand": "판매 브랜드",
    "category": "의류 상의",
    "description": "판매자가 확인한 실제 상품 설명",
    "facts": [
      {"id":"material","field":"material","value":"면","source":"상품 규격표"}
    ],
    "variants": [
      {
        "id":"black-m", "sku":"TOP-BLK-M",
        "options":[{"name":"color","value":"BLACK"},{"name":"size","value":"M"}],
        "price":"19000", "currency":"KRW", "stock":12
      }
    ],
    "assets": [
      {
        "id":"front-black-v1",
        "url":"https://shop.example.com/front.png",
        "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        "mime_type":"image/png", "variant_ids":["black-m"], "role":"front"
      }
    ]
  },
  "expected_revision": 0
}
```

신규 저장 결과는 `{id,revision,unchanged:false}`다. 수정은 현재 `revision`을
`expected_revision`으로 보낸다. 같은 자료를 재전송하면 기존 버전을 반환한다.
다른 수정이 먼저 저장됐으면 `409`로 거절한다. 각 버전의 전체 자료를 보존하며
실행 중인 제작의 원본을 덮어쓰지 않는다.

- 요청 본문 최대 256KB, 옵션 최대 100개, 전체 사진 최대 32개.
- 한 제작에서 선택하는 옵션의 사진은 최대 8개. 상세·정면 등 필요한 구도를 제공한다.
- `variant_ids`로 실제 사진과 옵션을 연결한다. 자료가 없는 옵션은 제작 접수를 거절한다.
- 사진은 JPEG/PNG/WebP이며 공개 HTTP/HTTPS 주소를 사용한다. DNS·리다이렉트·
  파일 용량/형식은 기존 제한된 다운로드 경로에서 다시 검사한다.
- 같은 사진 ID에는 동일한 바이트/SHA만 연결한다. 파일이 달라지면 새 ID를 사용한다.
- 만료되는 사진 URL은 같은 ID/SHA로 상품을 다시 저장해 갱신할 수 있다. 워커는
  확정 버전의 자산 ID/SHA에 해당하는 최신 접근 주소만 조회하며 실제 바이트를 검증한다.
- 다운로드 성공·SHA 일치는 시각 검수 합격이 아니다. 실제 사진 구도·색상 검토를 별도로 한다.
- 가격·재고는 상품 데이터로 저장하고 기본 영상 문구에는 자동 삽입하지 않는다.
  판매자 자료는 출처가 있는 판매자 주장으로 기록하며 독립적인 성능 검증으로 표현하지 않는다.
- 주문자·배송지·결제 정보, 마켓 비밀 키 등 허용되지 않은 필드는 거절한다.

## 설정 확인 → 제작 접수

판매점 서버 예시:

```js
const base = 'https://studio.airing.work/api/commerce/v1';
const headers = {
  Authorization: `Bearer ${process.env.AIR_COMMERCE_TOKEN}`,
  'Content-Type': 'application/json'
};
async function api(path, body) {
  const response = await fetch(base + path, {
    method: body ? 'POST' : 'GET', headers,
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
const options = {
  audience: '편한 일상복을 찾는 성인',
  selling_points: '판매자 자료로 확인된 특징만 사용',
  format: 'auto', visual_style: 'auto', look: 'clean_studio',
  length_mode: 'fixed', target_seconds: 30,
  paid_voice_review: false, music: 'none'
};
const preview = await api(`/products/${productId}/video-plan`, {
  variant_id: 'black-m', settings: options
});
// 여기서 preview.summary와 실제 상품·사진·선택 옵션을 판매자에게 표시한다.
// 판매자의 명시적 시작 동작 이후 아래를 실행한다. 임시 저장/가져오기는 시작이 아니다.
const requestId = crypto.randomUUID(); // 전송 전에 저장하고 타임아웃 재전송에도 유지
const job = await api('/video-requests', {
  id: requestId, product_id: productId,
  expected_revision: preview.product_revision,
  variant_id: 'black-m', settings: options,
  expected_settings_hash: preview.settings_hash, confirmed: true
});
const status = await api(`/video-requests/${job.id}`);
```

판매자 화면은 최종 설정을 보여준 뒤 **상품 등록 및 홍보영상 제작 시작**을 한 번
누르게 구성한다. `confirmed:true`를 상품 임시 저장에 자동 부여하지 않는다.
일괄 시작도 상품별 최종 설정·생성 대상·비용 범위를 먼저 표시해야 한다.

미리보기의 `settings`는 원본 스냅샷을 포함한 서버 정규화 결과다. 접수에는 위 예시처럼
미리보기에 사용한 **원래 `options`**를 보낸다. 호출자가 `product_source`·소유자·원본
버전을 임의 주입하는 것을 허용하지 않는다. 설정 해시·상품 버전이 바뀌면 다시 확인한다.

초기 지원은 한국어·한국·현대, 9:16 1080×1920, 10~180초, 패럴럭스·PSD 없음,
배경음악·유료 음성 검수 없음, 최종 MP4 비공개 저장이다. 기존 의류 모델·템플릿과
상품별 구성 추천을 재사용한다. 다국어 설정은 후속 범위이며 현재 언어를 임의 변경하지 않는다.

## 작업 수명과 중복·복구

- 같은 요청 UUID와 같은 설정의 재전송은 기존 접수를 반환한다.
- 새 UUID여도 같은 연결·상품·옵션·실제 창작 입력이 같으면 기존 영상을 재사용한다.
  반환된 `id`가 요청한 UUID와 다를 수 있으므로 결과의 `id`를 저장한다.
- 가격·재고·사진 접근 URL만 바뀌면 창작 입력 키는 유지된다. 상품 디테일·원본 SHA·
  선택 옵션·제작 스타일·분량이 바뀌면 새 키다. 본문 배열 순서는 입력 순서대로 다룬다.
- 연결당 최대 100개 대기 요청을 접수하고 기존 소유자 제작 슬롯을 기다린다.
  롱폼 작업을 취소하거나 기존 활성 작업 제한을 해제하지 않는다.
- 기존 분 단위 제작 조정기가 대기를 접수한다. 워커 연결이 없으면 실제 준비 대기를 표시한다.
- 요청의 `revision`과 실제 제작의 `run_revision`은 별도다. 제어 시 둘을 전달해
  변경된 상태를 덮어쓰지 않는다. 접수 전 취소에는 `expected_run_revision:null`을 사용한다.
- 접수의 `dispatched`는 영상 완성이 아니다. 상세·목록은 연결된 실제 제작 상태를 표시한다.
- 완료는 기존 렌더 검증·자산 등록 결과를 따른다. 유료 검수를 생략한 음원에 청취 합격을 표시하지 않는다.
- 기존 URL 입력 제작, 일반 쇼츠·롱폼, 승인된 기존 프로젝트는 그대로 유지한다.
