"""Read-only payload integrity, credential-signature and license inventory audit.

This is evidence for a local test package, not legal/distribution approval.
Credential matches report only file/rule/name, never matched bytes.
"""
from pathlib import Path
import argparse, hashlib, json, os, re

def sha(p):
    with p.open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()

def main():
    ap=argparse.ArgumentParser();ap.add_argument('--package',required=True);ap.add_argument('--output',required=True);ap.add_argument('--source',required=True);args=ap.parse_args()
    package=Path(args.package).resolve();out=Path(args.output).resolve()
    inventory=json.loads((package/'PACKAGE-SHA256.json').read_text(encoding='utf-8'))
    signatures={'private-key':re.compile(rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----'),'google-api-key':re.compile(rb'AIza[0-9A-Za-z_-]{35}'),'openai-project-key':re.compile(rb'sk-proj-[0-9A-Za-z_-]{48,}')}
    inherited={k:v.encode()for k,v in os.environ.items()if any(s in k.upper()for s in ['API_KEY','SERVICE_ROLE_KEY','ACCESS_TOKEN','CLIENT_SECRET','DATABASE_URL'])and len(v)>=24}
    mismatches=[];matches=[];total=0
    for item in inventory['files']:
        p=(package/item['path']).resolve()
        if not p.is_relative_to(package):raise ValueError('Inventory path escaped package')
        if not p.is_file()or sha(p)!=item['sha256']:mismatches.append(item['path']);continue
        total+=item['bytes']
        # Every file, including native binaries and frozen archive, is scanned in
        # bounded chunks. Include overlap for keys crossing a chunk boundary.
        with p.open('rb')as f:
            tail=b''
            while data:=f.read(4*1024**2):
                block=tail+data
                for name,pattern in signatures.items():
                    if pattern.search(block):matches.append({'path':item['path'],'rule':name})
                for name,value in inherited.items():
                    if value in block:matches.append({'path':item['path'],'rule':'inherited-secret-value','variable_name':name})
                tail=block[-512:]
    libraries={}
    for kind in ('npm','python'):
        entries=json.loads((package/'licenses'/f'{kind}-inventory.json').read_text(encoding='utf-8'))
        libraries[kind]={'count':len(entries),'missing_notice':[{'name':e['name'],'version':e['version'],'license':e['license']}for e in entries if not e['notices']],
            'review_required':[{'name':e['name'],'version':e['version'],'reasons':e['review_required']}for e in entries if e.get('review_required')]}
    source=Path(args.source).resolve();source_matches=[];source_files=0
    for p in source.rglob('*'):
        if not p.is_file()or p.suffix not in ('.py','.ts','.tsx','.js','.cjs','.json','.spec')or p.stat().st_size>16*1024**2:continue
        source_files+=1;data=p.read_bytes()
        for name,value in inherited.items():
            if value in data:source_matches.append({'path':p.relative_to(source).as_posix(),'variable_name':name})
    result={'distribution_allowed':False,'payload_files':len(inventory['files']),'payload_bytes':total,'sha_mismatches':mismatches,'credential_signature_matches':matches,'inherited_secret_variables_checked':sorted(inherited),'source_files_checked':source_files,'source_inherited_secret_matches':source_matches,'libraries':libraries,'limitations':['Pattern scanning does not prove the absence of every secret.','Frozen Python archive is compressed; its source snapshot was separately checked for inherited secret values.','Full third-party and corresponding-source legal review is required.'],'passed_integrity':not mismatches,'passed_inherited_secret_scan':not source_matches and not any(m['rule']=='inherited-secret-value'for m in matches),'passed_signature_scan':not matches}
    out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({k:v for k,v in result.items()if k not in ('libraries','credential_signature_matches')},ensure_ascii=False))
    return 0 if not mismatches and not matches and not source_matches else 1

if __name__=='__main__':raise SystemExit(main())
