"""Exercise the actual subtitle writer with recorded stream events, never live TTS."""
import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

from services.tts_service import tts_service


def test_subtitle_generation(monkeypatch, tmp_path):
    calls = []

    class Communicate:
        def __init__(self, text, voice, rate):
            calls.append((text, voice, rate))

        async def stream(self):
            yield {'type': 'audio', 'data': b'local-stream-fixture'}
            yield {'type': 'SentenceBoundary', 'text': '안녕하세요.',
                   'offset': 5_000_000, 'duration': 12_500_000}

    monkeypatch.setitem(sys.modules, 'edge_tts', SimpleNamespace(Communicate=Communicate))
    monkeypatch.setattr(tts_service, 'output_dir', str(tmp_path))
    output = asyncio.run(tts_service.generate_edge_tts(
        text='안녕하세요.', voice='ko-KR-SunHiNeural', filename='recorded.mp3'))
    assert calls == [('안녕하세요.', 'ko-KR-SunHiNeural', '+0%')]
    assert Path(output).read_bytes() == b'local-stream-fixture'
    vtt = Path(output).with_suffix('.vtt').read_text(encoding='utf-8')
    assert vtt.startswith('WEBVTT\n')
    assert '00:00:00.500 --> 00:00:01.750' in vtt
    assert '안녕하세요.' in vtt
