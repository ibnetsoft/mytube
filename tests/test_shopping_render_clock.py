"""Real short final-cut regression; legacy longform timing remains unchanged."""
import ast
from pathlib import Path

import pytest


tree = ast.parse(Path('services/remote_render_service.py').read_text(encoding='utf-8-sig'))
function = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == '_compute_image_durations')
scope = {}
exec(compile(ast.Module(body=[function], type_ignores=[]), '<render-clock>', 'exec'), scope)
durations = scope['_compute_image_durations']


def test_source_product_tail_uses_actual_selected_recording_clock():
    starts = [0, 1.3705668934240363, 4.9852834467120175, 9.613129251700679]
    end = 11.446689342403626
    result = durations(starts, 4, end, source_product_clock=True)
    assert result[-1] == pytest.approx(1.833560090702947)
    assert sum(result) == pytest.approx(end)
    assert result[0] < 2
    assert durations(starts, 4, end)[-1] == 2.0


def test_single_short_source_product_cut_does_not_get_legacy_padding():
    assert durations([0], 1, 0.75, source_product_clock=True) == [0.75]
    assert durations([0], 1, 0.75) == [2.0]
