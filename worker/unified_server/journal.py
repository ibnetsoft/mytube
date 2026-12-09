"""Local operator journal. Only the server writes immutable tenant bindings."""
import json
import sqlite3
import threading
import time
from pathlib import Path
from .scheduler import tenant_key


class Journal:
    def __init__(self, directory):
        self.root = Path(directory).resolve(); self.root.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self.db = sqlite3.connect(self.root/'server.sqlite3', check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''
          pragma journal_mode=WAL;
          create table if not exists executions(
            key text primary key, request_id text not null, attempt integer not null,
            attempt_id text not null, tenant text not null, project text, resource text not null,
            command text not null, state text not null, detail text not null default '',
            created real not null, started real, finished real, signal real, pid integer,
            job_object text, result text, error text);
          create table if not exists events(id integer primary key, key text not null,
            at real not null, state text not null, detail text not null);
        '''); self.db.commit()

    def begin(self, ticket, command):
        with self.lock:
            old = self.db.execute('select * from executions where key=?', (ticket.key,)).fetchone()
            if old:
                if old['tenant'] != tenant_key(ticket.owner) or old['attempt_id'] != ticket.attempt_id: raise ValueError('Execution owner/attempt mismatch')
                return False
            self.db.execute('insert into executions(key,request_id,attempt,attempt_id,tenant,project,resource,command,state,created,started) values(?,?,?,?,?,?,?,?,?,?,?)',
                (ticket.key,ticket.id,ticket.attempt,ticket.attempt_id,tenant_key(ticket.owner),ticket.project,ticket.resource,command,'starting',time.time(),time.time()))
            self.db.commit(); return True

    def event(self, ticket, state, detail, **fields):
        with self.lock:
            row = self.db.execute('select * from executions where key=?', (ticket.key,)).fetchone()
            if not row or row['tenant'] != tenant_key(ticket.owner) or row['attempt_id'] != ticket.attempt_id: raise ValueError('Foreign execution publication rejected')
            allowed = {'pid','job_object','result','error'}
            if set(fields)-allowed: raise ValueError('Immutable execution binding cannot be changed')
            stamp = time.time(); updates = {'state':state,'detail':detail,'signal':stamp,**fields}
            if state in ('completed','failed','interrupted','cancelled','recovery_required'): updates['finished']=stamp
            self.db.execute('update executions set '+','.join(k+'=?' for k in updates)+' where key=?', (*updates.values(),ticket.key))
            self.db.execute('insert into events(key,at,state,detail) values(?,?,?,?)',(ticket.key,stamp,state,detail))
            self.db.commit()

    def rows(self, limit=100):
        with self.lock:
            return [dict(r) for r in self.db.execute('select * from executions order by created desc limit ?', (min(200,max(1,limit)),))]

    def directory(self, ticket):
        # IDs from the DB must never become unvalidated path fragments.
        import hashlib
        path = self.root/'tenants'/tenant_key(ticket.owner)/hashlib.sha256(ticket.id.encode()).hexdigest()/str(ticket.attempt)
        path.mkdir(parents=True,exist_ok=True); return path

    def recover(self):
        with self.lock:
            self.db.execute("update executions set state='recovery_required',detail='이전 실행의 종료 확인 필요: 자동 중복 실행하지 않음' where state in ('starting','running','waiting_resource')")
            self.db.commit()

    def close(self): self.db.close()
