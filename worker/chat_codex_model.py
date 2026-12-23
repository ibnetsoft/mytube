"""Keep web questions independent of desktop-only global Codex models."""
import os

DEFAULT_CHAT_MODEL = 'gpt-6-astra'


def question_model_arguments(thread_id=None):
    model = (os.getenv('AIR_CHAT_CODEX_MODEL') or '').strip() or DEFAULT_CHAT_MODEL
    # Resume has its own --model option; override saved session defaults too.
    return (['resume', thread_id] if thread_id else []) + ['--model', model]
