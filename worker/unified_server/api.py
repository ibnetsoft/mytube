"""Loopback-only operator console; no arbitrary command submission endpoint."""
import hmac
import json
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def serve(server, port=3005):
    token=secrets.token_urlsafe(32);origin='http://127.0.0.1:'+str(port)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def valid(self, mutation=False):
            if self.headers.get('Host')!='127.0.0.1:'+str(port):return False
            if self.headers.get('Origin') not in (None,origin):return False
            if self.headers.get('Sec-Fetch-Site') not in (None,'same-origin','none'):return False
            if mutation and self.headers.get('Origin')!=origin:return False
            return True
        def authorized(self):return hmac.compare_digest(self.headers.get('x-air-server-token',''),token)
        def reply(self, status, payload, content='application/json; charset=utf-8'):
            data=payload.encode() if isinstance(payload,str) else json.dumps(payload,ensure_ascii=False).encode()
            self.send_response(status);self.send_header('Content-Type',content);self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
            self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data)
        def do_GET(self):
            if not self.valid():self.reply(403,{'error':'Local operator access only'});return
            if self.path=='/':
                self.reply(200,Path(__file__).with_name('dashboard.html').read_text(encoding='utf-8').replace('__TOKEN__',token),'text/html; charset=utf-8');return
            if not self.authorized():self.reply(403,{'error':'Operator token required'});return
            if self.path=='/api/state':self.reply(200,server.snapshot())
            else:self.reply(404,{'error':'Not found'})
        def do_POST(self):
            if not self.valid(True) or not self.authorized():self.reply(403,{'error':'Local operator access only'});return
            try:
                length=int(self.headers.get('Content-Length','0'))
                if not 0<=length<=4096:raise ValueError('Invalid request size')
                body=json.loads(self.rfile.read(length) or b'{}')
                if self.path=='/api/drain':server.pause();self.reply(200,{'draining':True})
                elif self.path=='/api/resume':server.resume();self.reply(200,{'draining':False})
                elif self.path=='/api/stop':server.stop();self.reply(200,{'draining':True,'stopping':True})
                elif self.path=='/api/control':self.reply(200,{'result':server.control(body['request_id'],int(body['attempt']),body['action'])})
                else:self.reply(404,{'error':'Not found'})
            except (ValueError,KeyError):self.reply(400,{'error':'작업 ID·회차·동작을 확인하세요.'})
            except Exception:self.reply(503,{'error':'작업 제어 응답을 확인하지 못했습니다. 상태를 다시 조회하세요.'})
    http=ThreadingHTTPServer(('127.0.0.1',port),Handler)
    port=http.server_address[1];origin='http://127.0.0.1:'+str(port)
    return http
