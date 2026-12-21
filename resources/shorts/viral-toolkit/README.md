# 세로형 쇼츠 제작 리소스

사용자 제공 [시트](https://docs.google.com/spreadsheets/d/1-um6V4eJS3S_SCnU5RTNx1BvI73i38irUaRQpJw1Iuk/edit)의 첫 번째 쇼츠 제작 항목에 연결된 [원본 ZIP](https://drive.google.com/file/d/1O5lrm205kmxRlieYL-kfSbaUzM5vnA7o/view)을 2026-12-21 다운로드했다.

- `original.zip`: 내려받은 원본, SHA256 `6bc28be561bf4626e3868d87315d0834191cc4729ac45a1755a78cd3d032263f`.
- `source/Viral Shorts Toolkit with Free DeepSeek/`: 원본 PDF와 12개 스타일 가이드. macOS 메타데이터는 Git 등록에서 제외한다.
- `manifest.json`: 원본 위치, 12개 파일의 SHA256, 한국어 생성 카테고리와 적용 지침.
- `auth-web/lib/shortsResourceCatalog.json`: 웹과 로컬 워커가 함께 사용하는 생성 카테고리 목록. `python scripts/import_shorts_toolkit.py`로 다시 만든다.

웹 **토픽 등록 → 쇼츠 · 9:16 → 쇼츠 생성 카테고리** 및 연결된 대본워커의 신규 생성 화면에서 선택한다. 선택한 파일 해시를 접수·확정 설정·제작 패키지에 보존하며, 대본/이미지 프롬프트/영상 프롬프트/AE 지침/효과음 준비에 해당 시각 언어를 전달한다. 원본의 외부 설치·공급자 변경 지시는 실행하지 않는다. 기존 프로젝트, 승인 녹음과 기본 제작 경로는 유지한다.

가이드 등록과 생성 프롬프트 연결을 의미하며, 각 스타일 전용 Three.js/Vite 렌더러 설치나 실제 영상 출력 검증을 의미하지 않는다. 새 제작은 기존 설정 확인 및 명시적 시작 절차를 따른다.
