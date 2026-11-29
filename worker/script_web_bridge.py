"""Outbound database relay for the authorized user-web console.

Existing loopback routes retain ownership, candidate hashes and stage approvals.
Claimed mutations are NEVER replayed after a timeout or worker restart.
"""
from __future__ import annotations
import base64
import logging
import os
import json
import re
import socket
import threading
from concurrent.futures import ThreadPoolExecutor
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit
import requests

LOG = logging.getLogger(__name__)
VERSION = 1

def valid_path(path):
    if not isinstance(path, str) or len(path) > 4096 or any(c in path for c in ('\\', '\r', '\n', '#')):
        return False
    if path.startswith('//') or '..' in path.split('?')[0]:
        return False
    p = urlsplit(path)
    return not p.scheme and not p.netloc and (p.path in ('/', '/health') or p.path.startswith('/api/')
        or bool(re.fullmatch(r'/assets/[a-zA-Z0-9_.-]+|/production-settings\.(js|css)', p.path)))

def console_document(origin, token):
    response = requests.get(origin + '/', timeout=15, allow_redirects=False)
    response.raise_for_status()
    html = response.text
    def asset(path):
        if not valid_path(path):
            raise ValueError('Invalid console asset path')
        result = requests.get(origin + path, timeout=15, allow_redirects=False)
        result.raise_for_status()
        return result.text
    script_paths = re.findall(r'<script\s+src="([^"]+)"[^>]*></script>', html)
    style_paths = re.findall(r'<link\s+rel="stylesheet"\s+href="([^"]+)"[^>]*>', html)
    paths = list(dict.fromkeys(script_paths + style_paths))
    with ThreadPoolExecutor(max_workers=4) as pool:
        resources = dict(zip(paths, pool.map(asset, paths)))
    def style(match):
        return '<style>' + resources[match.group(1)] + '</style>'
    # Preserve defer semantics: execute the original scripts after the body exists.
    scripts = re.findall(r'<script\s+src="([^"]+)"[^>]*></script>', html)
    html = re.sub(r'<script\s+src="[^"]+"[^>]*></script>', '', html)
    html = re.sub(r'<link\s+rel="stylesheet"\s+href="([^"]+)"[^>]*>', style, html)
    inline = ''.join('<script>' + resources[path].replace('</script', '<\\/script') + '</script>' for path in scripts)
    html = html.replace('</body>', inline + '</body>')
    html = html.replace('\nvoid loadProductionOverview();\n', '\nif(!window.__SCRIPT_WEB__)void loadProductionOverview();\n')
    html = html.replace('</body>', "<script>if(window.__SCRIPT_WEB__)view('jobs');</script></body>")
    return html.replace(token, 'web-bridge').replace('127.0.0.1:3003', '웹 연결 대본워커')

def execute(command, origin, token):
    path, method = command.get('path'), command.get('method')
    if not valid_path(path) or method not in ('GET', 'POST', 'PUT', 'DELETE', 'PATCH'):
        raise ValueError('Invalid console route')
    if path == '/' and method == 'GET':
        return {'status': 200, 'content_type': 'text/html; charset=utf-8', 'body': console_document(origin, token), 'encoding': 'text'}
    # Replace the dummy token only on this computer, never expose its real value.
    path = path.replace('web-bridge', token)
    payload = command.get('body')
    data = base64.b64decode(payload['base64'], validate=True) if isinstance(payload, dict) and 'base64' in payload else payload
    response = requests.request(method, origin + path, data=data,
        headers={'x-codex-local': token, 'Content-Type': command.get('content_type') or 'application/json'}, timeout=60, allow_redirects=False)
    if len(response.content) > 3_000_000:
        raise ValueError('화면 전송 한도를 초과했습니다. 큰 미디어는 저장소 다운로드를 사용하세요.')
    content_type = response.headers.get('content-type', 'application/octet-stream')
    if any(v in content_type for v in ('json', 'text/', 'javascript', 'xml')):
        body, encoding = response.text.replace(token, 'web-bridge'), 'text'
    else:
        body, encoding = base64.b64encode(response.content).decode('ascii'), 'base64'
    return {'status': response.status_code, 'content_type': content_type, 'body': body, 'encoding': encoding}

def redis(command):
    url = os.getenv('KV_REST_API_URL') or os.getenv('UPSTASH_REDIS_REST_URL')
    key = os.getenv('KV_REST_API_TOKEN') or os.getenv('UPSTASH_REDIS_REST_TOKEN')
    if not url or not key:
        raise ValueError('Web bridge Redis settings unavailable')
    response = requests.post(url, json=command, headers={'Authorization': 'Bearer ' + key}, timeout=15)
    response.raise_for_status()
    data = response.json()
    if data.get('error'):
        raise ValueError('Web bridge Redis request failed')
    return data.get('result')

PREFIX = 'air:script-web:v1:'

def start(store, worker_id, origin, token):
    stop = threading.Event()
    if not (os.getenv('KV_REST_API_URL') or os.getenv('UPSTASH_REDIS_REST_URL')):
        return stop
    def process(row):
        key = PREFIX + 'request:' + row['id']
        try:
            if row.get('expires_at', 0) < int(time.time() * 1000):
                raise TimeoutError('Expired before execution')
            row['response'] = execute(row['request'], origin, token)
            row['state'] = 'completed'
            row['completed_at'] = int(time.time() * 1000)
        except Exception as exc:
            row['state'] = 'failed'
            row['error'] = '요청 응답을 확인하지 못했습니다. 작업 이력에서 실제 반영 여부를 확인하세요. (' + type(exc).__name__ + ')'
            LOG.warning('Script web bridge request failed: %s', type(exc).__name__)
        row.pop('request', None)
        try:
            redis(['SET', key, json.dumps(row), 'EX', 180])
        except Exception as exc:
            LOG.warning('Script web bridge response save failed: %s', type(exc).__name__)
    def loop():
        heartbeat = 0
        reads = ThreadPoolExecutor(max_workers=4, thread_name_prefix='script-web-read')
        writes = ThreadPoolExecutor(max_workers=1, thread_name_prefix='script-web-write')
        futures = set()
        while not stop.is_set():
            try:
                now = int(time.time() * 1000)
                if time.monotonic() - heartbeat > 15:
                    value = {'worker_id': worker_id, 'label': socket.gethostname(), 'last_seen': now, 'version': VERSION}
                    redis(['SET', PREFIX + 'presence:' + worker_id, json.dumps(value), 'EX', 90])
                    redis(['ZADD', PREFIX + 'workers', now, worker_id])
                    redis(['ZREMRANGEBYSCORE', PREFIX + 'workers', '-inf', now - 86400000])
                    heartbeat = time.monotonic()
                futures = {f for f in futures if not f.done()}
                if len(futures) >= 8:
                    stop.wait(0.4)
                    continue
                # Exclusive pop; no automatic replay of claimed mutations.
                identity = redis(['LPOP', PREFIX + 'queue:' + worker_id])
                if not identity:
                    stop.wait(0.8)
                    continue
                key = PREFIX + 'request:' + identity
                raw = redis(['GET', key])
                if not raw:
                    continue
                row = json.loads(raw)
                if row.get('worker_id') != worker_id or row.get('state') != 'queued' or row.get('expires_at', 0) < now:
                    continue
                row['state'] = 'running'
                redis(['SET', key, json.dumps(row), 'EX', 180])
                executor = reads if row['request'].get('method') == 'GET' else writes
                futures.add(executor.submit(process, row))
            except Exception as exc:
                LOG.warning('Script web bridge connection: %s', type(exc).__name__)
                stop.wait(10)
        reads.shutdown(wait=False, cancel_futures=True)
        writes.shutdown(wait=False, cancel_futures=True)
    threading.Thread(target=loop, name='script-web-bridge', daemon=True).start()
    return stop
