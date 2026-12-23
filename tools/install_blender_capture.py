"""Install pinned scan and BVH data into the trusted local Blender actor library."""
import io
from pathlib import Path
import hashlib
import sys
import urllib.request
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from worker.blender_actor import library
from worker.blender_capture import ASSETS,CREDIT,MOTION_CREDIT,verified

SCAN='https://raw.githubusercontent.com/keijiro/InfiniteScan/150b6c46ebb6a011b93ed2e0fee9b612df78281b/Assets/InfiniteScan/'
CMU='https://raw.githubusercontent.com/Shriinivas/cmubvh/3bc9c75c481ac6e622f3c378369b293d8de9be45/Sequence-141-144/'


def download(name):
    if name.endswith('.bvh'):
        url=CMU+name[:3]+'/Data/'+name[:-4]+'.zip'
    else:
        url=SCAN+('Textures/' if name.endswith('.jpg') else '')+name
    limit=16*1024*1024
    with urllib.request.urlopen(url,timeout=60) as response:
        raw=response.read(limit+1)
    if len(raw)>limit:raise ValueError('Unexpected archive length')
    if name.endswith('.bvh'):
        with zipfile.ZipFile(io.BytesIO(raw)) as archive:
            with archive.open(name) as stream:raw=stream.read(limit+1)
    if hashlib.sha256(raw).hexdigest()!=ASSETS[name]:raise ValueError('Unexpected content for '+name)
    return raw


def install():
    root=library()/'capture-v1'
    root.mkdir(parents=True,exist_ok=True)
    for name in ASSETS:
        path=root/name
        if not path.exists():
            data=download(name)
            with path.open('xb') as output:output.write(data)
        print(verified(root,name))
    notice=root/'CREDITS.txt'
    if not notice.exists():
        with notice.open('x',encoding='utf8') as f:f.write(CREDIT+'\n'+MOTION_CREDIT+'\n')
    print(CREDIT,MOTION_CREDIT,sep='\n')


if __name__=='__main__':install()
