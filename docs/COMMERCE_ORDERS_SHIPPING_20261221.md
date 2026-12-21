# 네이버·쿠팡 주문 수집·송장·배송 관리

## 구현 범위

활성 `auth-web/`의 국내 상품관리 화면에 판매자 계정별 주문 관리를 추가했다. 기존 롱폼·음성·영상 생성·상품 등록/가격 재고 동기화 경로를 변경하지 않는다. 주문 수집이 상품원장 재고를 다시 차감하거나 복원하지 않으며, 마켓 간 주문 재고 예약/배분은 별도다.

- 네이버: 변경 상품주문 조회→상품주문 상세 조회, 최대24시간 구간·50건 페이지·moreFrom/moreSequence 이어받기. 배송완료는 변경 목록만으로 감지하지 못하므로 저장 주문 상세를 다시 조회한다.
- 쿠팡: 일단위 페이징 발주서 조회, 최대31일 구간·50건 페이지·nextToken, 결제완료/상품준비중/배송지시/배송중/배송완료/추적불가 6개 상태를 순서대로 수집한다. 묶음배송번호 단건 조회도 제공한다.
- 마켓 주문 ID로 원장과 분리된 주문 사본을 중복 없이 저장한다. 부분 저장 후 실패해도 페이지 커서는 전부 저장한 뒤에만 전진하여 같은 페이지를 재수집할 수 있다. 수집 중지·재개를 지원한다.
- 소유자·판매자 계정별 최근 갱신순 25건 페이지, 현재 페이지 상태 필터, SKU·옵션·수량·취소/보류·마켓 상태·최종 조회 시각·처리 이력을 표시한다. 고객 이름·송장은 목록에서 마스킹한다.
- 발주 확인: 네이버 confirm, 쿠팡 acknowledgement. 상세 재조회로 실제 발주 확인 상태를 검사한다. 쿠팡은 준비중 변경 후 최신 배송지를 다시 받는다.
- 송장 등록: 최신 주문 요약→명시적인 등록 시작→전송→실제 상세 재조회. 네이버 일반 택배 dispatch, 쿠팡 전체 묶음의 모든 옵션을 같은 송장으로 전송한다.
- 국내 택배 6개(CJ대한통운·롯데·한진·로젠·우체국·경동)부터 지원하며 입력한 실제 송장번호의 숫자/자리수와 실제 발송 시각을 검사한다. 송장번호를 생성/채번하지 않는다.
- 자동 모드는 기본 꺼짐. 켜면 최소5분 간격의 수집 목표와 저장 주문의 순차 상태 조회를 진행한다. 서버 크론은 분당 한 작업을 처리하므로 계정·주문·페이지 수에 따라 간격이 길어질 수 있다. 신규 수집은 첫 최근24시간(네이버)/전일~금일(쿠팡)부터, 중단 복구는 마지막 완료 지점부터 겹침 구간을 두고 진행한다.
- 수집 대기열과 별도로 확인된 발주·송장 요청을 우선 처리한다. 브라우저가 닫혀도 저장된 요청을 서버에서 복구한다. 자동 모드 자체가 발주·송장을 임의 생성·전송하지 않는다.

## 전송·개인정보 보호

- AIR 로그인 소유자만 사용한다. 외부 상품연동 토큰은 접근403이며 POST는 동일 출처 검사한다. 판매자 계정·마켓·현재 인증 버전을 확인한다.
- 수취인 이름·안심 연락처·주소·배송 메모·송장은 기존 검증된 AES-GCM 저장 함수로 소유자/계정에 결합해 암호화한다. 주문자 이메일·통관번호·OTP·주민번호·전체 원본 API 응답을 보관하지 않는다. 목록은 요약/마스킹만 반환하고 배송지 상세는 선택한 주문에서 명시적으로 조회한다. 모든 응답은 private/no-store, 외부 오류 원문/구매자 정보는 로그·공유 요약에 넣지 않는다.
- 갱신되지 않은 수취인 정보는 30일 이후 순차적으로 비운다. 30일이 지난 종료 주문은 가져올 때도 배송지를 비운다. 자동 API 조회를 꺼도 기존 주문의 개인정보 정리 순환은 유지하며 마켓 원본 주문·업무 이력 자체는 삭제하지 않는다.
- 쿠팡 18자리 shipmentBoxId 등 큰 정수는 Node24의 JSON 원문 기반 파싱과 rawJSON 숫자 직렬화로 정확히 보존한다. Number 변환 후 반올림된 ID를 전송하지 않는다.
- 요약 이후 주소·상품 항목·수량·클레임·상태·계정 버전이 달라지면 전송을 멈추고 최신 요약을 요구한다. 쿠팡 송장 전송 직전 RU/UC 출고중지·반품 요청을 조회한다. 미확인/실패 응답은 출고 허용으로 해석하지 않는다.
- 버전/CAS·임대·서버 저장 미리보기·전송 전 의도 기록으로 중복 클릭/동시 실행을 제어한다. 전송 결과가 불확실하면 GET 재조회만 수행한다. 일치하지 않는 미확정 요청을 다른 송장으로 덮어쓰지 않는다. 마켓이 명확히 전부 거절한 요청은 정보를 보완하고 새 요약을 확인할 수 있다.
- HTTP200이나 개별/부분 성공만으로 완료하지 않는다. 송장·택배사·옵션/수량·마켓 상태의 실제 재조회가 일치해야 완료다. ‘배송지시’와 ‘실제 집화/배송중/배송완료’를 구분한다. 강제 배송완료 API는 호출하지 않는다.

## 사용 순서

1. 쇼핑쇼츠 → 국내 마켓 상품관리·쇼핑쇼츠 → 국내 판매 상품관리 열기.
2. 판매글 설정에서 네이버·쿠팡 판매자 계정을 연결·인증하고 해당 계정의 **주문 API 권한과 서버 허용 IP**를 확인한다. 기존 상품 API 인증만으로 주문 권한을 검증했다고 표시하지 않는다.
3. ‘네이버·쿠팡 주문·송장·배송 관리’에서 계정을 선택한다. 기간 수집 또는 상품주문번호/묶음배송번호 단건 조회로 가져온다. 자동 수집은 별도 버튼으로 켠다.
4. 주문을 선택하고 최신 배송지·상태를 확인한다. 결제완료·미확인 주문은 ‘발주 확인 처리 요약’→실제 처리 시작을 누른다.
5. 실제 발급받은 택배 송장번호·택배사·발송 시각을 입력하고 요약/배송지를 확인한 뒤 ‘실제 송장 등록 시작’을 누른다.
6. 마켓 재조회 결과와 이후 배송 상태를 확인한다. 전송 결과 불확실 상태에서는 ‘저장된 요청 결과 조회·복구’ 또는 판매자센터를 이용한다. 전송 전 대기 요청만 취소 가능하다.

## 현재 제약

- 국내 판매자배송·일반 택배·전체배송부터다. 부분 취소/수량 보류·클레임·분리배송·풀필먼트/직계약 물류·해외배송·COD·업체직송·기존 송장 수정은 판매자센터에서 확인한다. 다른 택배사·송장 발급·택배 예약/출력·물리적 출고는 포함하지 않는다.
- 쿠팡 발주서 목록은 반품 완료 건을 포함하지 않는다. 이 구현의 RU/UC 조회는 출고 전 차단 확인이며, 반품·취소 전체 업무 수집/환불 처리 모듈과 다르다. 30일 이전 쿠팡 주문의 송장 신규 등록은 클레임 조회 범위 때문에 판매자센터 확인을 요구한다.
- 네이버 탈퇴 구매자의 종료 주문 등 마켓이 제공하지 않는 상세는 생성하지 않는다. 기존 사본을 보존하고 누락/조회 오류로 표시한다.
- 동시 처리·임대·읽기 재시도는 제한되어 있으며 중복 전송을 피하기 위해 일부 불확실 건은 판매자센터 확인 대상으로 남긴다. 실제 계정 연결 후 계정별 응답·권한·물량 검증이 필요하다.

## 검증

- 신규 주문/배송28개를 포함한 관련126개 검사 통과. 기존 상품 등록·카테고리·엑셀·가격/재고/품절·마진·중복 방지 회귀 포함. TypeScript 검사 통과. 네이버 신형 initialQuantity/remainQuantity와 완료 수량 클레임·logisticsDirectContracted 검사 포함.
- 공식 형태 기반 테스트: 네이버 발주 확인의 별도 successProductOrderInfos, 발송 successProductOrderIds, 쿠팡 개별/부분 결과, 6상태/페이지, 18자리 숫자, 최상위 송장/택배사 이름 정규화, RU/UC 차단, 주소/수량/계정 변경, 중복 클릭/동시 임대, 응답 유실 GET 복구·재전송 차단, 중지/취소, 페이지 중간 저장 실패 복구, 여러 날 중단 복구, 개인정보 정리, 소유권/출처/크론 인증 검사.
- 실제 저장소에서는 실판매자 계정을 만들지 않은 **가상 QA 계정 ID** 두 개에 가상 주문만 저장했다. 상품/구매자 데이터가 없는 API fixture를 주입하여 암호문 저장/복호화·목록 마스킹·발주/송장/배송완료 재조회 상태 저장을 확인했다. 가상 작업 포인터는 로컬 메모리에 격리해 실제 서버 크론에 등록하지 않았다.
- 이 QA의 ‘배송완료’는 가상 API 응답으로 검증한 저장/처리 흐름이다. 실제 물품 배송 또는 실마켓 송장 등록 성공의 증거가 아니다.
- 실제 판매자 계정0·기존 마켓 등록 작업0, 실마켓 API 호출0. #3457 전체 progress_payload와 수정시각 불변, 상품원장 쓰기0·음성 생성0. 기존 롱폼/음성 변경 없음.
- 실행 코드 `8b6344362d890bcd955f550e9a815521a360decd`, Vercel 생산 배포 `dpl_4BQdNXpV9gkjKgrZy3RwB7iKQPWA` READY. 실제 Next 생산 빌드 완료와 `studio.airing.work` 별칭 반영 확인.
- 실제 로그인 Chrome의 동일 빌드에서 쇼핑쇼츠→국내 상품관리→새 주문·송장·배송 메뉴를 열었다. 주문 판매자 계정 선택과 계정0 안내·주문 API 권한/IP 연결 설명을 확인했다. 미선택 상태에서는 주문 수집·송장 시작 폼을 표시하지 않았다. 실계정이 없는 만큼 실제 고객 주문 상세나 송장 폼의 실마켓 전송을 유저웹에서 검증했다고 보고하지 않는다.

## 공식 근거

- [네이버 변경 상품 주문 조회](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-get-last-changed-status-pay-order-seller), [상세 조회](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-get-product-orders-pay-order-seller), [발주 확인](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-confirm-placed-product-orders-pay-order-seller), [발송 처리](https://apicenter.commerce.naver.com/docs/commerce-api/current/seller-dispatch-product-orders-pay-order-seller).
- [네이버 배송완료 감지 공식 답변](https://github.com/commerce-api-naver/commerce-api/discussions/2987), [물류직계약 처리 제한](https://github.com/commerce-api-naver/commerce-api/discussions/2887).
- [네이버 부분 취소 수량 공식 답변](https://github.com/commerce-api-naver/commerce-api/discussions/3300), [수량 클레임 필드 규격](https://github.com/commerce-api-naver/commerce-api/discussions/1773).
- [쿠팡 발주서 페이지](https://developers.coupang.com/ko/api/shipments/po-list-query-paging-by-day), [단건](https://developers.coupang.com/ko/api/shipments/single-po-query-using-shipmentboxid), [송장 업로드](https://developers.coupang.com/ko/api/shipments/uploading-waybills), [출고중지/반품 조회](https://developers.coupang.com/ko/api/returns/return-cancellation-request-list-query).
- [쿠팡 택배사 코드](https://developers.coupang.com/ko/api/logistics/courier-code), [18자리 배송번호 변경 공지](https://developers.coupang.com/ko/notices/updatethe-length-of-shipmentboxid-value-will-be-changed-to-18-digits-october-30-?market=KR).

신규 실행 파일: `lib/commerceOrders.ts`, `lib/commerceOrderTransport.ts`, `lib/commerceOrderService.ts`, `/api/commerce/orders/*`, `/api/cron/commerce-orders`, `components/CommerceOrdersPanel.tsx`. 기존 음원 암호화 함수는 보안 저장 도구로 재사용하며 함수·음원 데이터·음성 제작 동작은 변경하지 않았다.
