from services.hermes_offline_harness import (
    TARGET_CATEGORIES,
    assert_offline_harness_passes,
    run_offline_harness,
)


def test_hermes_offline_harness_passes_without_api_calls():
    report = run_offline_harness()

    assert report["status"] == "pass", report
    assert report["api_calls"] == 0
    assert report["failed_count"] == 0


def test_hermes_offline_harness_covers_all_generation_categories():
    report = run_offline_harness()

    assert set(report["categories"]) == set(TARGET_CATEGORIES)
    for category in TARGET_CATEGORIES:
        assert any(
            check["category"] == category and check["name"].endswith("complete package smoke")
            for check in report["checks"]
        )


def test_hermes_offline_harness_assertion_helper():
    assert_offline_harness_passes()


def test_korean_smoke_fixture_keeps_category_without_repeating_english_metadata_as_speech():
    from services.hermes_offline_harness import build_valid_sample_payload
    from services.generation_quality_gate import validate_generation_package
    payload = build_valid_sample_payload("English Folktales")
    assert payload["category"] == "English Folktales"
    assert payload["language"] == "ko"
    assert "영어권 옛이야기" in payload["script"]
    assert validate_generation_package(payload, category="English Folktales") == []
    payload["script"] += " English metadata must not replace Korean speech. " * 200
    assert any("too much Latin" in e for e in validate_generation_package(payload, category="English Folktales"))


def test_research_context_is_distinct_from_generated_financial_contamination():
    from services.hermes_offline_harness import build_valid_sample_payload
    from services.generation_quality_gate import validate_generation_package
    payload = build_valid_sample_payload("옛날이야기")
    payload["benchmark_analysis"] = {"candidates": [{"title": "삼성전자 주가와 코스피 반등"}]}
    assert validate_generation_package(payload, category="옛날이야기") == []
    payload["script"] += " 오늘은 삼성전자 주가와 코스피 반등을 분석한다."
    assert any("off-category finance/economy contamination" in e for e in validate_generation_package(payload, category="옛날이야기"))
