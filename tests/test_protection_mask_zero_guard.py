"""Keep a native Pillow failure isolated from the complete Python test process."""
import json
import subprocess
import sys
from pathlib import Path


def test_zero_guard_is_identity_and_positive_guard_still_protects_neighbours():
    root = Path(__file__).resolve().parents[1]
    script = """
import json
from worker.wuxia_sword_aura import protection_mask
p=[[[.25,.25],[.75,.25],[.75,.75],[.25,.75]]]
exact=protection_mask((21,21),p,guard=0)
expanded=protection_mask((21,21),p,guard=3)
print(json.dumps({'exact':exact.getbbox(),'expanded':expanded.getbbox(),'inside':exact.getpixel((10,10)),'outside':exact.getpixel((3,10))}))
"""
    result = subprocess.run([sys.executable, '-c', script], cwd=root, capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr
    data = json.loads(result.stdout)
    assert data == {'exact': [5, 5, 16, 16], 'expanded': [2, 2, 19, 19], 'inside': 255, 'outside': 0}


def test_invalid_protection_guards_are_rejected_before_native_filter():
    import pytest
    from worker.wuxia_sword_aura import protection_mask
    for value in [-1, True, 1.5, '3']:
        with pytest.raises(ValueError, match='nonnegative integer'):
            protection_mask((21, 21), [], guard=value)
