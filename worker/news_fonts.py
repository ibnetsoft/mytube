"""Use the shipped Japanese font for both graphic cards and libass, without missing-glyph fallback."""
from functools import lru_cache
import hashlib
import shutil
from pathlib import Path
from PIL import ImageFont
ROOT=Path(__file__).resolve().parents[1]

@lru_cache(maxsize=1)
def font_directory():
    directory=ROOT/'.runtime/news-longform-fonts';directory.mkdir(parents=True,exist_ok=True)
    source=ROOT/'auth-web/public/fonts/NotoSansJP-Regular.woff'
    digest=hashlib.sha256(source.read_bytes()).hexdigest()
    target=directory/('NotoSansJP-'+digest[:16]+'.ttf')
    if not target.exists():
        from fontTools.ttLib import TTFont
        with TTFont(source) as face:
            face.flavor=None;temporary=target.with_suffix('.tmp');face.save(temporary);temporary.replace(target)
    korean=directory/'NotoSansKR-Bold.ttf'
    if not korean.exists():shutil.copyfile(ROOT/'auth-web/public/fonts/NotoSansKR-Bold.ttf',korean)
    return directory,target,korean

def font(size,language):
    _,japanese,korean=font_directory()
    return ImageFont.truetype(str(japanese if language=='ja' else korean),size)
