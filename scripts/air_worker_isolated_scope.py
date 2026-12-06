"""QA-only ownership check for a newly registered, external private test root."""
from pathlib import Path
import argparse,json,uuid

CONTRACT='air_motion_isolated_qa_scope/v1'

def validate_scope(install,workspace,registration=None):
    install=Path(install).resolve();allowed=Path(workspace).resolve()/'output'
    if install.is_relative_to(allowed):return install
    if not registration:raise ValueError('External test root requires ownership registration')
    registration=Path(registration).resolve()
    if not registration.is_relative_to(allowed):raise ValueError('Registration must be in checkout output')
    data=json.loads(registration.read_text(encoding='utf-8'))
    if data.get('contract')!=CONTRACT or data.get('distribution_allowed')is not False:raise ValueError('Invalid private scope contract')
    uuid.UUID(data['id'])
    raw=Path(data['root']);root=raw.resolve()
    if not raw.is_absolute()or not root.name.startswith(('AIR-Motion-Isolated-Closeout-','AIR-Motion-Isolated-Staging-'))or install!=root/'install':raise ValueError('External install must be the exact registered child')
    owner=json.loads((root/'.air-motion-test-root.json').read_text(encoding='utf-8'))
    if owner!=data:raise ValueError('External root ownership mismatch')
    return install

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--install',required=True);parser.add_argument('--registration');args=parser.parse_args()
    validate_scope(args.install,Path(__file__).resolve().parents[1],args.registration)
