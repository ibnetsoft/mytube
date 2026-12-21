"""Local public-fetch adapter. No browser session, cookies or credentials."""
import base64,json,sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from worker.public_product_source import fetch_product_page,fetch_product_image,fetch_product_video,fetch_product_json
try:
    request=json.loads(sys.stdin.read(16385))
    if set(request)!={'url','kind'} or request['kind'] not in ('page','image','video','json'):raise ValueError('Invalid public read')
    result={'page':fetch_product_page,'image':fetch_product_image,'video':fetch_product_video,'json':fetch_product_json}[request['kind']](request['url'])
    print(json.dumps({'source':result['source'],'data':base64.b64encode(result['raw']).decode('ascii')}))
except Exception:
    print(json.dumps({'error':'public_source_unavailable'}));sys.exit(1)
