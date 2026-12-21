export const COMMERCE_EXCEL_VERSION='commerce_excel/v1'
export const COMMERCE_EXCEL_LIMITS={fileBytes:3*1024*1024,expandedBytes:16*1024*1024,entryBytes:6*1024*1024,zipEntries:160,totalRows:6000,products:100,variants:500,photos:400}
export const COMMERCE_EXCEL_SHEETS={
    '상품':['상품관리번호','상품명','브랜드','상품분류','상세설명','출처URL'],
    '옵션':['상품관리번호','옵션ID','SKU','옵션명1','옵션값1','옵션명2','옵션값2','옵션명3','옵션값3','판매가','통화','재고'],
    '사진':['상품관리번호','사진ID','사진URL','원본SHA256','사진구도','옵션ID목록'],
    '근거':['상품관리번호','근거ID','항목','값','출처'],
    '마켓':['상품관리번호','마켓','판매자계정ID','판매상품명','카테고리번호','제조자','원산지','AS연락처','AS안내','고시유형','인증대상','일반판매조건'],
    '배송':['상품관리번호','마켓','항목','값'],
    '고시':['상품관리번호','마켓','항목','값'],
    '옵션매핑':['상품관리번호','마켓','상품옵션명','마켓옵션명'],
    '쿠팡식별':['상품관리번호','옵션ID','브랜드구분','브랜드ID','브랜드명','GTIN','MPN','상품일치확인'],
} as const
export const EXCEL_IMPORT_STATES:Record<string,string>={review:'검토 대기',queued:'등록 대기',running:'상품 등록 중',completed:'상품원장 등록 완료',completed_with_errors:'일부 상품 확인 필요',cancelled:'남은 상품 취소',market_review:'마켓 등록 검토',market_queueing:'마켓 접수 중',market_queued:'마켓 접수 완료',market_partial:'일부 마켓 접수 확인 필요'}
