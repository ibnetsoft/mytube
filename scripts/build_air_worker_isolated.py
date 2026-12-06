"""Build the existing AIRWorker onedir spec plus verified native runtimes.

All outputs are new paths under output/. This cannot publish, push, update an
installed Worker, or produce a release-approved package.
"""
from pathlib import Path, PurePosixPath
import argparse
import ast
import hashlib
import importlib.metadata
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
import zipfile

ROOT=Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:sys.path.insert(0,str(ROOT))
from scripts.air_motion_secret_guard import assert_no_embedded_credentials
from scripts.air_worker_license_inputs import complete_ffmpeg_license
TEST_VERSION='0.0.8.8'


def validate_output(out, external=False, resume=False):
    out=Path(out).resolve()
    if out.is_relative_to(ROOT/'output'):return out
    if not external or out.name!='build' or not out.parent.name.startswith('AIR-Motion-Staging-'):
        raise ValueError('Fresh dedicated external Staging build directory required')
    if out.exists():
        proof=out/'freeze-result.json'
        if not resume or not proof.is_file() or json.loads(proof.read_text(encoding='utf-8')).get('exit_code')!=0 or not(out/'source/packaging/windows/isolated_runtime_hook.py').is_file():
            raise ValueError('Existing external build requires a successful owned freeze')
    return out


def sha(file):
    with Path(file).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()


def write(path,value):
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8')


def validate_payload_file(package,relative):
    p=Path(relative)
    if p.name.startswith('.env')or p.suffix in ('.sqlite','.dpapi','.key','.log')or p.name in ('.wallet_key','.token_balance'):
        raise ValueError('State/credential file in pristine payload: '+relative)
    if p.suffix=='.db':
        # pykakasi ships immutable transliteration dictionaries with a .db suffix;
        # allow only byte-identical files from that installed dependency, no user DB.
        prefix='_internal/pykakasi/data/'
        if not p.as_posix().startswith(prefix):raise ValueError('User database in payload: '+relative)
        import pykakasi
        original=Path(pykakasi.__file__).parent/'data'/p.name
        if not original.is_file()or sha(original)!=sha(package/p):raise ValueError('Dictionary provenance mismatch: '+relative)
    # A secret renamed to an innocent JSON/text file must not bypass the
    # filename guard. Errors contain types/locations only, never credentials.
    assert_no_embedded_credentials(Path(package)/p,relative)


def clean_env(home):
    env={k:v for k,v in os.environ.items()if not any(p in k.upper()for p in ['API_KEY','SERVICE_ROLE','TOKEN','SECRET','PASSWORD','GOOGLE_APPLICATION_CREDENTIALS','DATABASE_URL'])}
    env.update(LOCALAPPDATA=str(home/'localappdata'),AIRWORKER_HOME=str(home/'worker-home'),
        AIR_WORKER_LOG_DIR=str(home/'logs'),AIR_WORKER_SCRATCH_DIR=str(home/'scratch'),
        AIRWORKER_CENTRAL_SERVER_URL='http://127.0.0.1:9',DASHBOARD_URL='http://127.0.0.1:9',
        NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:9',SUPABASE_SERVICE_ROLE_KEY='local-test-only',
        TEMP=str(home/'temp'),TMP=str(home/'temp'),PYTHONUTF8='1',PYTHONIOENCODING='utf-8',
        HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',AIR_WORKER_ISOLATED_BUILD='1')
    for key in ['LOCALAPPDATA','AIRWORKER_HOME','AIR_WORKER_LOG_DIR','AIR_WORKER_SCRATCH_DIR','TEMP']:
        Path(env[key]).mkdir(parents=True,exist_ok=True)
    return env


def snapshot(out,reuse=None):
    dest=out/'source';dest.mkdir()
    if reuse is not None:
        reuse=Path(reuse).resolve()
        if not reuse.is_relative_to(ROOT/'output')or not(reuse/'packaging/windows/isolated_runtime_hook.py').is_file():
            raise ValueError('Only an immutable prior isolated source snapshot may be reused')
        # Link only byte-identical archived inputs, never the mutable checkout.
        # New/changed inputs are independent copies. Generated files are excluded.
        files=subprocess.check_output(['git','ls-files','-z'],cwd=ROOT).decode().split('\0')
        files+=subprocess.check_output(['git','ls-files','--others','--exclude-standard','-z'],cwd=ROOT).decode().split('\0')
        linked=copied=0
        for rel in sorted(set(files)):
            p=PurePosixPath(rel)
            if not rel or p.name.startswith('.env')or p.suffix in ('.db','.sqlite','.dpapi','.key')or p.name in ('.wallet_key','.token_balance'):continue
            assert not p.is_absolute()and '..'not in p.parts
            actual=ROOT/rel
            if not actual.is_file():continue
            target=dest/rel;target.parent.mkdir(parents=True,exist_ok=True);prior=reuse/rel
            if prior.is_file()and prior.stat().st_size==actual.stat().st_size and sha(prior)==sha(actual):
                os.link(prior,target);linked+=1
            else:shutil.copy2(actual,target);copied+=1
        write(out/'snapshot-reuse.json',{'prior':str(reuse),'linked_immutable_inputs':linked,'independent_copies':copied,'checkout_hardlinks':False})
        return dest
    archive=out/'source-input.zip'
    subprocess.run(['git','archive','--format=zip','-o',str(archive),'HEAD'],cwd=ROOT,check=True)
    with zipfile.ZipFile(archive)as z:
        for item in z.infolist():
            p=PurePosixPath(item.filename)
            if item.is_dir()or p.name.startswith('.env')or p.suffix in ('.db','.sqlite','.dpapi','.key')or p.name in ('.wallet_key','.token_balance'):continue
            assert not p.is_absolute()and '..'not in p.parts
            file=dest.joinpath(*p.parts);file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(z.read(item))
    archive.unlink()  # Owned temporary archive; preserve source/records, avoid duplicate multi-GB storage.
    candidates=subprocess.check_output(['git','diff','--name-only'],cwd=ROOT,text=True).splitlines()+subprocess.check_output(['git','ls-files','--others','--exclude-standard'],cwd=ROOT,text=True).splitlines()
    for rel in candidates:
        if rel.split('/')[0]not in ('worker','scripts','packaging','_dev','tests','auth-web'):continue
        p=ROOT/rel
        if p.is_file()and not p.name.startswith('.env')and p.suffix in ('.py','.cjs','.ts','.json','.spec','.iss'):
            file=dest/rel;file.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,file)
    return dest


def npm_runtime(source,target,notices):
    # Dependencies used by the existing compiler/Canvas browser bundler. Recursively
    # copy their actual installed pinned closures, never the whole web application.
    selected=set();missing=[]
    def copy(name):
        if name in selected:return
        p=source/name
        if not(p/'package.json').is_file():missing.append(name);return
        selected.add(name);data=json.loads((p/'package.json').read_text(encoding='utf-8'))
        shutil.copytree(p,target/name,ignore=shutil.ignore_patterns('test','tests','__tests__','.cache','.v8-cache'),dirs_exist_ok=True)
        for dep in data.get('dependencies',{}):copy(dep)
        for dep in data.get('optionalDependencies',{}):
            if (source/dep).is_dir():copy(dep)
    for name in ('typescript','esbuild','@esbuild/win32-x64','ag-psd','mediabunny','opentype.js'):copy(name)
    if missing:raise RuntimeError('Missing runtime npm dependencies: '+str(missing))
    inventory=[]
    for name in sorted(selected):
        p=source/name;data=json.loads((p/'package.json').read_text(encoding='utf-8'));texts=[]
        for f in p.iterdir():
            if f.is_file()and any(s in f.name.lower()for s in ['license','copying','notice']):
                destination=notices/'npm'/name.replace('/','_')/f.name;destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(f,destination);texts.append(destination.relative_to(notices).as_posix())
        provenance='installed package'
        if name=='@esbuild/win32-x64'and not texts:
            parent=source/'esbuild';parent_data=json.loads((parent/'package.json').read_text(encoding='utf-8'))
            if parent_data.get('version')!=data.get('version'):raise ValueError('esbuild binary/license version mismatch')
            license_file=parent/'LICENSE.md'
            if license_file.is_file():
                destination=notices/'npm'/name.replace('/','_')/'esbuild-LICENSE.md';destination.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(license_file,destination);texts.append(destination.relative_to(notices).as_posix());provenance='same-version installed esbuild project LICENSE.md'
        inventory.append({'name':name,'version':data.get('version'),'license':data.get('license'),'notices':texts,'notice_provenance':provenance})
    write(notices/'npm-inventory.json',inventory)


def python_notices(work,notices,supplements=None):
    analysis=next(work.rglob('Analysis-00.toc'))
    tree=ast.literal_eval(analysis.read_text(encoding='utf-8'))
    modules=set()
    def visit(v):
        if isinstance(v,(tuple,list)):
            if len(v)>=3 and isinstance(v[0],str)and isinstance(v[1],str)and v[1].endswith(('.py','.pyd')):modules.add(v[0].split('.')[0])
            for item in v:visit(item)
    visit(tree)
    mapping=importlib.metadata.packages_distributions();names={name for module in modules for name in mapping.get(module,[])}
    supplemental=Path(supplements or ROOT/'packaging/windows/motion-notices')
    index=json.loads((supplemental/'index.json').read_text(encoding='utf-8'))if(supplemental/'index.json').is_file()else {'entries':[]}
    if index.get('entries')and(index.get('contract')!='air_worker_supplemental_notices/v1'or index.get('distribution_allowed')is not False):raise ValueError('Invalid supplemental notice contract')
    inventory=[]
    for name in sorted(names):
        d=importlib.metadata.distribution(name);copied=[]
        for f in d.files or []:
            if any(k in str(f).lower()for k in ['license','licence','copying','notice']):
                file=d.locate_file(f)
                if file.is_file():
                    # RECORD-listed package-local notices also carry bundled native
                    # component terms (e.g. onnxruntime/PDFium), not just dist-info.
                    relative=Path(*f.parts)
                    if relative.is_absolute()or '..'in relative.parts:continue
                    target=notices/'python'/name/relative;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(file,target);copied.append(target.relative_to(notices).as_posix())
        provenance=[];review=[]
        for entry in index['entries']:
            if entry['name'].casefold()!=name.casefold():continue
            if entry['version']!=d.version:raise ValueError('Supplemental license version mismatch: '+name)
            for item in entry['notices']:
                relative=PurePosixPath(item['file']);file=(supplemental/relative).resolve()
                if relative.is_absolute()or '..'in relative.parts or not file.is_relative_to(supplemental.resolve())or sha(file)!=item['sha256']:raise ValueError('Supplemental license path/SHA mismatch: '+name)
                target=notices/'python'/name/'upstream'/file.name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(file,target);copied.append(target.relative_to(notices).as_posix())
            provenance.append({'source':entry['source'],'source_sha256':entry.get('source_sha256'),'version':entry['version']})
            if entry.get('review_required'):review.append(entry['review_required'])
        inventory.append({'name':name,'version':d.version,'license':d.metadata.get('License-Expression')or d.metadata.get('License'),'notices':copied,'supplemental_provenance':provenance,'review_required':review})
    write(notices/'python-inventory.json',inventory)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--output',required=True);parser.add_argument('--node',required=True)
    parser.add_argument('--chromium',required=True);parser.add_argument('--ffprobe',required=True)
    parser.add_argument('--iscc',required=True)
    parser.add_argument('--external-output',action='store_true',help='Fresh D: Staging build only; never reuse or clean an existing external directory')
    parser.add_argument('--runtime-reference',help='Verify and reuse an existing private package runtime and its exact notices')
    parser.add_argument('--resume-runtime',action='store_true',help='Finish a successful, preserved isolated freeze after runtime preparation')
    parser.add_argument('--finish-frozen',action='store_true',help='Prepare runtimes and installer from a successful preserved isolated freeze')
    parser.add_argument('--refreeze',action='store_true',help='Incrementally rebuild only the owned source/work/dist paths after a validated isolated build')
    parser.add_argument('--installer-folder',default='installer')
    parser.add_argument('--reuse-input-source',help='Reuse identical immutable inputs from a preserved prior isolated snapshot')
    parser.add_argument('--reuse-frozen-package',help='Repackage verified unchanged frozen Python with current Motion scripts/notices; refuses changed analyzed Python')
    args=parser.parse_args();out=Path(args.output).resolve()
    if not args.installer_folder.replace('-','').isalnum():raise ValueError('A single owned installer folder name is required')
    validate_output(out,args.external_output,any((args.refreeze,args.resume_runtime,args.finish_frozen)))
    if args.reuse_frozen_package:
        if any((args.refreeze,args.resume_runtime,args.finish_frozen)):raise ValueError('Choose one isolated build mode')
        reuse_frozen(args,out)
        return
    if shutil.disk_usage(out.parent).free<(6 if args.refreeze or args.resume_runtime or args.finish_frozen else 7 if args.reuse_input_source else 16)*1024**3:raise OSError('Insufficient isolated build disk headroom')
    if args.resume_runtime or args.finish_frozen:
        frozen=json.loads((out/'freeze-result.json').read_text(encoding='utf-8'))
        if frozen['exit_code'] != 0 or not (out/'source/packaging/windows/isolated_runtime_hook.py').is_file():
            raise ValueError('Only a successful isolated freeze can resume')
        finish_runtime(args,out,out/'source',time.monotonic()-frozen['seconds'],prepared=not args.finish_frozen)
        return
    if args.refreeze:
        source=out/'source'
        if not (source/'packaging/windows/isolated_runtime_hook.py').is_file()or not(out/'freeze-result.json').is_file():raise ValueError('No validated owned isolated build to refreeze')
        candidates=subprocess.check_output(['git','diff','--name-only'],cwd=ROOT,text=True).splitlines()+subprocess.check_output(['git','ls-files','--others','--exclude-standard'],cwd=ROOT,text=True).splitlines()
        for rel in candidates:
            p=ROOT/rel
            if rel.split('/')[0]in ('worker','scripts','packaging','_dev','tests','auth-web')and p.is_file()and p.suffix in('.py','.cjs','.ts','.json','.spec','.iss'):
                target=source/rel;target.parent.mkdir(parents=True,exist_ok=True);target.unlink(missing_ok=True);shutil.copy2(p,target)
    else:
        out.mkdir(parents=True,exist_ok=False);source=snapshot(out,args.reuse_input_source)
    env=clean_env(out/'build-home')
    # Build children inherit this narrow network guard through Python startup.
    guard=out/'build-guard';guard.mkdir(exist_ok=True);(guard/'sitecustomize.py').write_text("import sys\ndef guard(event,args):\n if event in ('socket.connect','socket.getaddrinfo'):raise PermissionError('Offline isolated Worker build')\nsys.addaudithook(guard)\n",encoding='utf-8')
    env['PYTHONPATH']=str(guard)
    probe=Path(args.ffprobe).resolve();vendor=source/'_dev/vendor/ffprobe';vendor.mkdir(parents=True,exist_ok=True);(vendor/'ffprobe.exe').unlink(missing_ok=True);shutil.copy2(probe,vendor/'ffprobe.exe')
    license_file=probe.parent/'FFmpeg-LICENSE.txt'
    if license_file.exists():
        (vendor/'FFmpeg-LICENSE.txt').unlink(missing_ok=True);shutil.copy2(license_file,vendor/'FFmpeg-LICENSE.txt')
    build_log=out/'pyinstaller.log';started=time.monotonic()
    with build_log.open('w',encoding='utf-8')as log:
        result=subprocess.run([sys.executable,'-m','PyInstaller','--noconfirm',*([]if args.refreeze else ['--clean']),'--distpath',str(out/'dist'),'--workpath',str(out/'pyi-work'),str(source/'packaging/windows/AIRWorker_onedir.spec')],cwd=source,env=env,stdout=log,stderr=subprocess.STDOUT)
    write(out/'freeze-result.json',{'exit_code':result.returncode,'seconds':time.monotonic()-started,'spec':'existing AIRWorker_onedir.spec with isolated runtime hook'})
    if result.returncode:raise RuntimeError('Existing onedir build failed; see '+str(build_log))
    finish_runtime(args,out,source,started)


def finish_runtime(args,out,source,started,prepared=False):
    package=out/'dist/AIRWorker';runtime=package/'runtime'
    if prepared:
        for required in ('AIRWorker.exe','runtime/node/node.exe','runtime/chromium','runtime/ffmpeg/ffprobe.exe','licenses/DISTRIBUTION-BLOCKERS.json'):
            if not (package/required).exists():raise ValueError('Incomplete prepared payload: '+required)
    else:
        prepare_runtime(args,out,source,package,runtime)
    # Core imports both contracts at module load. PyInstaller's _internal/public
    # copy is not the Node compiler's auth-web/public coordinate system.
    copy_core_public(source,package)
    copy_worker_contracts(source,package)
    ready=subprocess.check_output([str(package/'runtime/node/node.exe'),'-e',"require('./scripts/air_motion_worker.cjs');console.log('compiler-ready')"],cwd=package,text=True,stderr=subprocess.STDOUT,timeout=45)
    if 'compiler-ready'not in ready:raise RuntimeError('Packaged Core import preflight failed')
    (out/'core-import-preflight.log').write_text(ready,encoding='utf-8')
    chromium=Path(args.chromium).resolve()
    tools={}
    for name,path in [('node','runtime/node/node.exe'),('chromium','runtime/chromium/'+chromium.name),('ffmpeg','runtime/ffmpeg/ffmpeg.exe'),('ffprobe','runtime/ffmpeg/ffprobe.exe')]:
        file=package/path
        version='CDP verification pending' if name=='chromium' else subprocess.check_output([str(file),'--version'if name=='node'else'-version'],stderr=subprocess.STDOUT,text=True).splitlines()[0]
        tools[name]={'path':path,'sha256':sha(file),'version':version}
    manifest={'contract':'air_motion_runtime/v1','version':TEST_VERSION+'-test','distribution_allowed':False,'tools':tools}
    write(runtime/'motion-runtime.json',manifest)
    # Headless shell has no Windows VERSIONINFO resource. Query the actual owned
    # browser instead; the existing controller closes its browser/profile in finally.
    script="const c=require('./scripts/air_motion_chromium.cjs');(async()=>{const b=await c.launchOwnedChromium();try{console.log(await b.evaluate(()=>navigator.userAgent))}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1})"
    browser_env=clean_env(out/'chromium-version-home')
    browser_env['CHROME_LOG_FILE']=str((out/'chromium-version.log').resolve())
    agent=subprocess.check_output([str(package/'runtime/node/node.exe'),'-e',script],cwd=package,env=browser_env,text=True,timeout=45).strip()
    import re
    match=re.search(r'HeadlessChrome/([\d.]+)',agent)
    if not match:raise RuntimeError('Cannot verify live Chromium version: '+agent)
    tools['chromium']['version']='Chromium headless '+match[1]
    write(runtime/'motion-runtime.json',manifest)
    write(package/'isolated-package.json',{'contract':'air_worker_isolated_package/v1','version':TEST_VERSION,'distribution_allowed':False,'label':'TEST-ONLY / NOT-FOR-PRODUCTION','local_api_port':43027,'dashboard_port':43028,'test_roles':['render_worker','local_api'],'auto_update':False})
    preflight_roles(out,package)
    build_installer(args,out,source,package,started)


def build_installer(args,out,source,package,started):
    inventory=[{'path':p.relative_to(package).as_posix(),'bytes':p.stat().st_size,'sha256':sha(p)}for p in sorted(package.rglob('*'))if p.is_file() and p.name!='PACKAGE-SHA256.json']
    for f in inventory:validate_payload_file(package,f['path'])
    write(package/'PACKAGE-SHA256.json',{'contract':'air_worker_package_files/v1','files':inventory,'distribution_allowed':False})
    installer=out/args.installer_folder;installer.mkdir(exist_ok=True)
    with(out/'inno.log').open('w',encoding='utf-8')as log:
        result=subprocess.run([str(Path(args.iscc).resolve()),'/DPackageDir='+str(package),'/DOutputPath='+str(installer),'/DTestVersion='+TEST_VERSION,str(source/'packaging/windows/AIRWorkerIsolated.iss')],cwd=source,stdout=log,stderr=subprocess.STDOUT)
    if result.returncode:raise RuntimeError('Isolated Inno build failed')
    exe=next(installer.glob('*.exe'))
    if not exe.name.endswith('-'+TEST_VERSION+'.exe'):raise ValueError('Installer/manifest version mismatch')
    write(out/'build-result.json',{'package':str(package),'installer':str(exe),'installer_sha256':sha(exe),'installer_bytes':exe.stat().st_size,'version':TEST_VERSION,'distribution_allowed':False,'label':'TEST-ONLY / NOT-FOR-PRODUCTION','payload_files':len(inventory),'payload_bytes':sum(f['bytes']for f in inventory),'seconds':time.monotonic()-started})
    print('Built TEST ONLY installer:',exe,flush=True)


def prepare_runtime(args,out,source,package,runtime):
    runtime.mkdir(exist_ok=True)
    notices=package/'licenses';notices.mkdir(exist_ok=True)
    probe=Path(args.ffprobe).resolve()
    node=Path(args.node).resolve();(runtime/'node').mkdir(exist_ok=True);shutil.copy2(node,runtime/'node/node.exe')
    chromium=Path(args.chromium).resolve();shutil.copytree(chromium.parent,runtime/'chromium',ignore=shutil.ignore_patterns('debug.log','*.log','Crashpad'),dirs_exist_ok=True)
    import imageio_ffmpeg
    ffmpeg=Path(imageio_ffmpeg.get_ffmpeg_exe());(runtime/'ffmpeg').mkdir(exist_ok=True);shutil.copy2(ffmpeg,runtime/'ffmpeg/ffmpeg.exe');shutil.copy2(probe,runtime/'ffmpeg/ffprobe.exe')
    for rel in ('scripts/air_motion_worker.cjs','scripts/air_motion_headless.cjs','scripts/air_motion_chromium.cjs','scripts/air_motion_runtime.cjs','scripts/air_motion_verify_media.py','auth-web/tests/load-ts-module.cjs'):
        target=package/rel;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/rel,target)
    shutil.copytree(source/'auth-web/lib',package/'auth-web/lib',ignore=shutil.ignore_patterns('*.map'),dirs_exist_ok=True)
    write(package/'auth-web/package.json',{'name':'air-worker-motion-runtime','version':'0.0.8-test','private':True})
    npm_runtime(ROOT/'auth-web/node_modules',package/'auth-web/node_modules',notices)
    python_notices(out/'pyi-work',notices,source/'packaging/windows/motion-notices')
    reference=Path(args.runtime_reference).resolve()if args.runtime_reference else None
    if reference:
        inventory=json.loads((reference/'PACKAGE-SHA256.json').read_text(encoding='utf-8'))
        indexed={v['path']:v for v in inventory['files']}
        for n,actual in [('runtime/node/node.exe',node),('runtime/chromium/'+chromium.name,chromium),('runtime/ffmpeg/ffprobe.exe',probe),('runtime/ffmpeg/ffmpeg.exe',ffmpeg)]:
            if n not in indexed or sha(actual)!=indexed[n]['sha256']:raise ValueError('Referenced runtime SHA mismatch: '+n)
        for n in ('Node-LICENSE.txt','Chromium-LICENSE.txt'):
            item=indexed.get('licenses/'+n);file=reference/'licenses'/n
            if not item or sha(file)!=item['sha256']:raise ValueError('Referenced runtime notice SHA mismatch: '+n)
            shutil.copy2(file,notices/n)
    else:
        for n,url in [('Node-LICENSE.txt','https://raw.githubusercontent.com/nodejs/node/v'+subprocess.check_output([str(node),'--version'],text=True).strip().lstrip('v')+'/LICENSE'),('Chromium-LICENSE.txt','https://raw.githubusercontent.com/chromium/chromium/main/LICENSE')]:
            urllib.request.urlretrieve(url,notices/n)
    for f in chromium.parent.glob('LICENSE*'):shutil.copy2(f,notices/f.name)
    for f in ('LICENSE.txt','LICENSE'):
        p=Path(sys.base_prefix)/f
        if p.exists():shutil.copy2(p,notices/'Python-LICENSE.txt')
    (notices/'FFmpeg-actual-license.txt').write_bytes(subprocess.check_output([str(ffmpeg),'-hide_banner','-L'],stderr=subprocess.STDOUT))
    (notices/'FFmpeg-buildconf.txt').write_bytes(subprocess.check_output([str(ffmpeg),'-buildconf'],stderr=subprocess.STDOUT))
    complete_ffmpeg_license(notices,source)
    shutil.copy2(source/'packaging/windows/THIRD_PARTY_NOTICES.md',notices/'prior-worker-notices.md')
    block={'distribution_allowed':False,'required_review':['FFmpeg actual GPLv3 build and complete matching sources/source offer','libx264 GPL terms and codec patent review','Chromium headless runtime provenance, component notices and ABOUT/terms','Existing frozen GPL/LGPL Python dependencies: integration/source/relinking review','MPL covered-source notices and availability; no whole-product license inference','Font redistribution/embedding terms and notices','win10toast exact release license provenance; supplemental upstream notice is not approval','unsigned isolated installer, no production/update approval']}
    write(notices/'DISTRIBUTION-BLOCKERS.json',block)


def reuse_frozen(args,out):
    """Reuse the existing Worker, not a second program or an unchecked host freeze."""
    prior=Path(args.reuse_frozen_package).resolve();build=prior.parent.parent
    if not prior.is_relative_to(ROOT/'output')or out.exists():raise ValueError('New output and owned prior package required')
    marker=json.loads((prior/'isolated-package.json').read_text(encoding='utf-8'))
    if marker.get('contract')!='air_worker_isolated_package/v1'or marker.get('distribution_allowed')is not False:raise ValueError('Only private frozen packages can be reused')
    analysis=next((build/'pyi-work').rglob('Analysis-00.toc'));tree=ast.literal_eval(analysis.read_text(encoding='utf-8'));checked=set()
    def visit(v):
        if isinstance(v,(list,tuple)):
            if len(v)>=3 and isinstance(v[1],str):
                p=Path(v[1])
                if p.suffix=='.py'and p.is_relative_to(build/'source'):
                    rel=p.relative_to(build/'source');current=ROOT/rel
                    if not current.is_file()or sha(p)!=sha(current):raise ValueError('Frozen Python source changed; full freeze required: '+str(rel))
                    checked.add(str(rel))
            for item in v:visit(item)
    visit(tree)
    if not checked:raise ValueError('No first-party frozen source provenance')
    previous=json.loads((prior/'licenses/python-inventory.json').read_text(encoding='utf-8'))
    for item in previous:
        if importlib.metadata.version(item['name'])!=item['version']:raise ValueError('Frozen dependency version changed: '+item['name'])
    inventory=json.loads((prior/'PACKAGE-SHA256.json').read_text(encoding='utf-8'))
    for item in inventory['files']:
        file=(prior/item['path']).resolve()
        if not file.is_relative_to(prior)or sha(file)!=item['sha256']:raise ValueError('Prior frozen package integrity mismatch')
    if shutil.disk_usage(ROOT).free<2*1024**3:raise OSError('Insufficient private repack disk headroom')
    started=time.monotonic();out.mkdir(parents=True);source=snapshot(out,build/'source');package=out/'dist/AIRWorker';package.parent.mkdir()
    immutable={'.exe','.dll','.pyd','.pak','.dat','.bin','.ttf','.otf','.woff','.woff2','.zip'}
    def copy(a,b):
        if Path(a).suffix.lower()in immutable:os.link(a,b);return b
        return shutil.copy2(a,b)
    shutil.copytree(prior,package,copy_function=copy)
    for name in ('air_motion_headless.cjs','air_motion_runtime.cjs'):
        shutil.copy2(source/'scripts'/name,package/'scripts'/name)
    runtime=json.loads((package/'runtime/motion-runtime.json').read_text(encoding='utf-8'));runtime['version']=TEST_VERSION+'-test';write(package/'runtime/motion-runtime.json',runtime)
    marker['version']=TEST_VERSION;write(package/'isolated-package.json',marker)
    python_notices(build/'pyi-work',package/'licenses',source/'packaging/windows/motion-notices')
    complete_ffmpeg_license(package/'licenses',source)
    blockers=json.loads((package/'licenses/DISTRIBUTION-BLOCKERS.json').read_text(encoding='utf-8'));blockers['required_review']+=['Frozen Python GPL/LGPL integration/source/relinking obligations','MPL covered-source notices','Font redistribution/embedding rights','win10toast exact 0.9 provenance remains REVIEW_REQUIRED'];write(package/'licenses/DISTRIBUTION-BLOCKERS.json',blockers)
    write(out/'freeze-result.json',{'exit_code':0,'mode':'verified-existing-frozen-python','source':str(prior),'python_sources_verified':len(checked),'dependencies_verified':len(previous),'worker_exe_sha256':sha(package/'AIRWorker.exe'),'seconds':0,'new_python_freeze':False})
    preflight_roles(out,package)
    build_installer(args,out,source,package,started)


def copy_core_public(source,package):
    shutil.copytree(source/'auth-web/public/fonts',package/'auth-web/public/fonts',dirs_exist_ok=True)
    target=package/'auth-web/public/comic/layouts.json';target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(source/'auth-web/public/comic/layouts.json',target)


def copy_worker_contracts(source,package):
    target=package/'_internal/auth-web/lib';target.mkdir(parents=True,exist_ok=True)
    for p in (source/'auth-web/lib').glob('*.json'):shutil.copy2(p,target/p.name)


def preflight_roles(out,package):
    # Use a NEW clone so import-time state/token creation never contaminates the
    # pristine payload. Hardlinks are private build artifacts, never host assets.
    clone=out/('role-preflight-'+str(time.time_ns()))
    shutil.copytree(package,clone,copy_function=os.link,ignore=shutil.ignore_patterns('isolated-data','PACKAGE-SHA256.json'))
    env=clean_env(clone/'build-home');env['PATH']=str(Path(os.environ['SystemRoot'])/'System32')
    checks=[]
    for role in ('ae_mouth_worker','manager','render_worker','ae_highlight_worker','comfy_scene_video_worker','premiere_final_worker','remote_drive_worker','hermes_worker','local_api'):
        check=subprocess.run([str(clone/'AIRWorker.exe'),'--role',role,'--crash-now'],cwd=clone,env=env,capture_output=True,timeout=90,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        log=check.stdout+b'\n'+check.stderr;(out/('role-preflight-'+role+'.log')).write_bytes(log)
        passed=check.returncode==1 and b'Traceback'not in log and b'Failed to execute script'not in log
        checks.append({'role':role,'exit_code':check.returncode,'passed_import_dispatch':passed})
        write(out/'role-preflight.json',{'passed':all(x['passed_import_dispatch']for x in checks),'checks':checks,'scope':'existing role imports/dispatch, not AE or paid generation execution','distribution_allowed':False})
        if not passed:raise RuntimeError('Frozen role import preflight failed: '+role)
    # Logs/results above are durable; this owned hardlink clone is temporary.
    if not clone.resolve().is_relative_to(out.resolve())or not clone.name.startswith('role-preflight-'):
        raise ValueError('Refusing preflight cleanup outside owned build output')
    shutil.rmtree(clone)


if __name__=='__main__':main()
