"""Install a pinned local Windows Blender cast. Keep source licenses with the assets."""
import argparse
from pathlib import Path
import shutil
import sys
import tempfile
import urllib.request
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from worker.blender_actor import MODELS, checksum, library

AVATARS = 'https://raw.githubusercontent.com/memoriesrohit/avatar-studio/2fd9ec82fbe1613d40ae38aadcca3f410725f740/'
ROCKETBOX = 'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/0943055db6ec570bcef9f2c8b41c9e5467c808f9/'
RHUBARB = 'Rhubarb-Lip-Sync-1.14.0-Windows'
ARCHIVE = RHUBARB + '.zip'
FILES = {
    'LICENSE': (AVATARS+'LICENSE', '463e1d949eadc76ab09d6b47579a137903a0a109527eb8bbf0c68446d72dc7c7'),
    'THIRD_PARTY_NOTICES.md': (AVATARS+'THIRD_PARTY_NOTICES.md', '8f94ab609a0e609933d229a0ecd4a7a45454bc2856f50d3e5173504935beab5d'),
    'LICENSE.md': (ROCKETBOX+'LICENSE.md', '17474e386e0b9e1a700cc3d06b2b0882a2c376d9c6b49c7f8274409b8f8d2352'),
    ARCHIVE: ('https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v1.14.0/'+ARCHIVE,
              '62fa416a8d5e382a3828ee4bef358ce520d0b4cabdeaea75a7ac266d098d1fe3'),
    **{key+'.glb': (AVATARS+'models/'+key+'.glb', sha) for key,sha in MODELS.items()},
}


def install(prep, dest, source):
    prep.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='BlenderActors-', dir=prep) as tmp:
        root = Path(tmp)
        for name, (url, sha) in FILES.items():
            path = root/name
            if source:
                shutil.copyfile(source/name, path)
            else:
                with urllib.request.urlopen(url, timeout=120) as response, path.open('xb') as out:
                    shutil.copyfileobj(response, out)
            if checksum(path) != sha:
                raise ValueError(f'Unexpected download: {name}')
        # Extract only a byte-verified, pinned distribution.
        with zipfile.ZipFile(root/ARCHIVE) as archive:
            archive.extractall(root)
        (root/ARCHIVE).unlink()
        (root/RHUBARB).rename(root/'rhubarb')
        files = [f.relative_to(root) for f in root.rglob('*') if f.is_file()]
        for name in files:
            if (dest/name).exists() and checksum(dest/name) != checksum(root/name):
                raise ValueError(f'Refusing to replace a different file: {name}')
        for name in files:
            if not (dest/name).exists():
                (dest/name).parent.mkdir(exist_ok=True, parents=True)
                with (root/name).open('rb') as src, (dest/name).open('xb') as dst:
                    shutil.copyfileobj(src, dst)
        print(f'Checked {len(MODELS)} actors and Rhubarb in {dest}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--prep', type=Path, default=Path('G:/WorkData/Temp/CodexPrep'))
    parser.add_argument('--source', type=Path, help='Offline directory with pinned downloads')
    args = parser.parse_args()
    install(args.prep, library(), args.source)
