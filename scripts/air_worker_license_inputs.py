"""Pinned license inputs shared by the existing Worker packaging paths."""
from pathlib import Path
import hashlib
import shutil


def complete_ffmpeg_license(notices, source):
    text = Path(source) / 'packaging/windows/motion-notices/GPL-3.0.txt'
    if hashlib.sha256(text.read_bytes()).hexdigest() != '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986':
        raise ValueError('Pinned GPL-3.0 license text SHA mismatch')
    shutil.copy2(text, Path(notices) / 'FFmpeg-LICENSE.txt')


def ffmpeg_license_data(source):
    target = Path(source) / 'build/_generated'
    target.mkdir(parents=True, exist_ok=True)
    complete_ffmpeg_license(target, source)
    return str(target / 'FFmpeg-LICENSE.txt'), 'licenses'
