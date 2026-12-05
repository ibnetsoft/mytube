"""Billing failures must survive orchestration without triggering another provider."""
import asyncio

import pytest

from services import ai_router


@pytest.mark.parametrize('message,expected', [
    ('insufficient credits', True), ('HTTP status 402', True),
    ('insufficient balance', True), ('429 rate limit exceeded', False),
    ('quota exceeded per minute', False), ('connection reset', False),
])
def test_billing_classification_does_not_capture_transient_limits(message, expected):
    assert ai_router.is_credit_exhaustion_error(message) is expected


@pytest.mark.parametrize('model,service', [
    ('claude-job-model', 'claude_service'), ('deepseek-job-model', 'deepseek_service'),
])
def test_billing_failure_never_calls_fallback(monkeypatch, model, service):
    async def rejected(*a, **k):
        raise RuntimeError('insufficient credits')

    def forbidden(*a, **k):
        pytest.fail('billing failure selected another provider')

    monkeypatch.setattr(getattr(ai_router, service), 'generate_text', rejected)
    monkeypatch.setattr(ai_router, 'fallback_text_model', forbidden)
    with pytest.raises(ai_router.ProviderCreditExhaustedError, match='insufficient credits'):
        asyncio.run(ai_router.generate_text('local test', model))
