"""Explicit, environment-bound connections for the existing TEST-ONLY package.

Absent configuration keeps the original offline quarantine. Credentials are
operator-supplied DPAPI state, never an installer file or inherited environment.
"""
import ipaddress
import json
import re
from urllib.parse import urlsplit


def origin(value):
    p=urlsplit(value if isinstance(value,str)else '')
    if not p.hostname or p.username or p.password or p.path not in ('','/')or p.query or p.fragment:
        raise ValueError('A bare test service origin is required')
    return p.scheme,p.hostname,p.port or (443 if p.scheme=='https'else 80)


def validate(data, reserved_ports=()):
    if data.get('contract')!='air_worker_test_connection/v1' or data.get('distribution_allowed')is not False:
        raise ValueError('Invalid test connection contract')
    web=origin(data.get('central_origin'));storage=origin(data.get('storage_origin'))
    if data.get('credential_file')!='central-token.dpapi':raise ValueError('Dedicated DPAPI credential file required')
    if data.get('mode')=='loopback':
        if any(s!='http'or h!='127.0.0.1'or not 40000<=p<60000 for s,h,p in (web,storage)) or web==storage or any(p in reserved_ports for _,_,p in (web,storage)):
            raise ValueError('Dedicated loopback protocol-test ports required')
    elif data.get('mode')=='staging':
        expected=data.get('supabase_project_ref','');production=data.get('production_supabase_ref','')
        if data.get('execution_approved')is not True:raise ValueError('Cloud staging execution requires explicit approval')
        if not re.fullmatch('[a-z0-9]{20}',expected)or not re.fullmatch('[a-z0-9]{20}',production)or expected==production:
            raise ValueError('Distinct confirmed staging and production database refs required')
        denied=data.get('production_origins',[])
        if not isinstance(denied,list)or not denied:raise ValueError('Production service denylist required')
        denied={origin(v)for v in denied}
        if any(s!='https'or p!=443 or (s,h,p)in denied for s,h,p in (web,storage))or storage[1]!=expected+'.supabase.co' or web[1]==storage[1]:
            raise ValueError('Staging HTTPS origins must be separate from production')
    else:raise ValueError('Unknown test connection mode')
    if not re.fullmatch('[A-Za-z0-9_-]{1,100}',data.get('worker_id','')):raise ValueError('Dedicated worker identity required')
    return web,storage


def load(home,reserved_ports):
    file=home/'test-connection.json'
    if not file.exists():return None
    if file.stat().st_size>8192:raise ValueError('Oversized test connection configuration')
    data=json.loads(file.read_text(encoding='utf-8'));web,storage=validate(data,reserved_ports)
    credential=(home/data['credential_file']).resolve()
    if credential.parent!=home.resolve()or not credential.is_file():raise ValueError('Missing scoped test credential')
    import win32crypt
    token=win32crypt.CryptUnprotectData(credential.read_bytes(),None,None,None,0)[1].decode('utf-8')
    if not re.fullmatch(r'awt_[A-Za-z0-9_-]{12}_[A-Za-z0-9_-]{32,128}',token):raise ValueError('Invalid opaque Worker credential')
    if data['mode']=='loopback' and not token.startswith('awt_isolatedTest'):raise ValueError('Loopback must use a synthetic test credential')
    return {'config':data,'origins':(web,storage),'token':token}


def addresses(connection,resolver):
    allowed=set()
    for scheme,host,port in connection['origins']:
        if scheme=='http':allowed.add((host,port));continue
        for item in resolver(host,port,type=1):
            address=item[4][0]
            if not ipaddress.ip_address(address).is_global:raise ValueError('Staging service resolved to a non-public address')
            allowed.add((address,port))
    return allowed
