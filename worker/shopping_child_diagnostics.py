"""Bounded redacted diagnostics for shopping children, never public progress."""
import re
from worker.codex_chat_progress import safe_report


def applies(record):
    record=record or {}
    return ((record.get('receipt') or {}).get('settings') or {}).get('shopping',{}).get('contract')=='shopping_video_settings/v1' or (record.get('context') or {}).get('shopping_automation') is True


def failure_detail(record,lines):
    if not applies(record):return 'Codex process failed'
    # Keep the actual final error rather than the beginning of a traceback.
    tail='\n'.join(reversed(list(lines)))
    tail=re.sub(r'(?i)[a-z]:[\\/][^\n\"\']*','[local path]',tail)
    detail=safe_report(tail)
    return 'Codex process failed'+(': '+detail if detail else '')
