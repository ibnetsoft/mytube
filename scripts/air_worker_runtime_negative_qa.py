"""Verify installed runtime failures with host tools available; restore exact bytes."""
from pathlib import Path
import argparse, hashlib, json, os, shutil, subprocess

ROOT=Path(__file__).resolve().parents[1]

def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--install',required=True);parser.add_argument('--output',required=True);a=parser.parse_args()
    root=Path(a.install).resolve();out=Path(a.output).resolve()
    if not root.is_relative_to(ROOT/'output')or not out.is_relative_to(ROOT/'output'):raise ValueError('Owned test paths required')
    out.mkdir(parents=True,exist_ok=False);manifest=root/'runtime/motion-runtime.json';marker=root/'isolated-package.json'
    originals={p:p.read_bytes()for p in (manifest,marker)}
    assert json.loads(originals[marker])['distribution_allowed']is False
    env={k:v for k,v in os.environ.items()if not any(s in k.upper()for s in ['TOKEN','SECRET','API_KEY','PASSWORD','SUPABASE','DATABASE_URL'])}
    env['AIR_MOTION_FFPROBE']=str(root/'runtime/ffmpeg/ffprobe.exe')
    result={'checks':[],'host_node_available':bool(shutil.which('node')),'host_chrome_available':(Path(os.environ['ProgramFiles'])/'Google/Chrome/Application/chrome.exe').is_file(),'host_probe_configured':True,'distribution_allowed':False}
    def run(label,expected=None):
        p=subprocess.run([str(root/'AIRWorker.exe'),'--motion-runtime-check'],cwd=root,env=env,capture_output=True,timeout=60,creationflags=subprocess.CREATE_NO_WINDOW)
        data=p.stdout+b'\n'+p.stderr;(out/(label+'.log')).write_bytes(data)
        passed=p.returncode!=0 and expected.encode()in data if expected else p.returncode==0
        result['checks'].append({'case':label,'exit_code':p.returncode,'passed':passed})
        if not passed:raise AssertionError('Installed runtime guard failed: '+label)
        if expected is None:result['runtime_check']=json.loads(p.stdout.decode('utf-8').strip().splitlines()[-1])
    def absent(paths,label,message):
        moved=[]
        try:
            for p in paths:
                backup=p.with_name(p.name+'.owned-negative-backup')
                if backup.exists():raise ValueError('Existing backup must be preserved')
                p.rename(backup);moved.append((p,backup))
            run(label,message)
        finally:
            for p,backup in reversed(moved):backup.rename(p)
    try:
        absent([manifest],'missing-runtime-manifest','host fallback refused')
        broken=json.loads(originals[manifest]);broken['tools']['node']['sha256']='0'*64
        try:
            manifest.write_text(json.dumps(broken),encoding='utf-8');run('sha-mismatch','SHA mismatch')
        finally:manifest.write_bytes(originals[manifest])
        absent([marker],'missing-isolation-marker','marker missing')
        absent([manifest,marker],'both-markers-missing','marker missing')
        run('restored-runtime')
        result['exact_files_restored']=all(p.read_bytes()==data for p,data in originals.items())
        assert result['exact_files_restored']
        result['passed']=True
    except Exception as e:
        result['passed']=False;result['error']=repr(e);raise
    finally:
        for p,data in originals.items():
            if not p.exists()or p.read_bytes()!=data:p.write_bytes(data)
        (out/'qa-result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')

if __name__=='__main__':main()
