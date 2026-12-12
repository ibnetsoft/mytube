"""Immutable, source-bound quotations; whitespace splitting must not rewrite words."""
import math
import re

CONTRACT = 'webtoon_source_text/v1'

def compact(text):
    return re.sub(r'\s+', '', text)

def validate_source_text(ledger, subtitles, sources):
    if not isinstance(ledger, dict) or ledger.get('contract') != CONTRACT:
        raise ValueError('Original dialogue ledger contract required')
    quotes = ledger.get('quotes')
    if not isinstance(quotes, list) or not 1 <= len(quotes) <= 300:
        raise ValueError('Original dialogue ledger is empty or too large')
    seen, used = set(), set()
    for q in quotes:
        if not isinstance(q, dict): raise ValueError('Invalid original dialogue entry')
        identity, source = q.get('id'), q.get('source_id')
        region = q.get('region')
        if not isinstance(identity, str) or not identity or identity in seen or not isinstance(source, str) or source not in sources or not re.fullmatch('[a-f0-9]{64}', q.get('source_sha256', '')) or q['source_sha256'] != sources[source]:
            raise ValueError('Original dialogue source identity changed')
        if not isinstance(region, list) or len(region) != 4 or any(type(n) not in (int, float) or not math.isfinite(n) for n in region) or min(region[:2]) < 0 or min(region[2:]) <= 0 or region[0]+region[2] > 1.000001 or region[1]+region[3] > 1.000001:
            raise ValueError('Original dialogue source region required')
        if not isinstance(q.get('layer_path'), str) or not re.fullmatch(r'/\d+(?:/\d+)*', q['layer_path']) or q.get('kind') not in ('dialogue', 'narration', 'thought') or not isinstance(q.get('speaker'), str) or not q['speaker'].strip() or not isinstance(q.get('text'), str) or not 0 < len(q['text'].strip()) <= 3000:
            raise ValueError('Original dialogue attribution required')
        indices = q.get('subtitle_indices')
        if not isinstance(indices, list) or not indices or any(type(n) is not int or n < 0 or n >= len(subtitles) for n in indices) or indices != list(range(indices[0],indices[-1]+1)) or any(n in used for n in indices):
            raise ValueError('Original dialogue subtitle binding required')
        if compact(''.join(subtitles[n]['text'] for n in indices)) != compact(q['text']):
            raise ValueError('Original dialogue wording changed: '+identity)
        seen.add(identity); used.update(indices)
    return ledger
