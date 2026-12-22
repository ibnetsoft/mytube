"""Server-only persistence for the independent script worker.

Legacy queues are read-only. No renderer/manager imports or queue claims.
"""
import os
import copy
import threading
import re
import time
import weakref
import logging
import requests
from concurrent.futures import ThreadPoolExecutor, Future
from worker.script_worker_media import media_summary, unknown_media, thumbnail

TABLE = 'script_worker_jobs'
LEGACY_TYPES = ('codex_content_generate', 'script_generate', 'script_plan_generate')
HISTORY_TYPES = ('new', 'repair', 'grounded', 'topics') + LEGACY_TYPES
HISTORY_FILTER = 'in.(' + ','.join(HISTORY_TYPES) + ')'


class StoreUnavailable(RuntimeError):
    pass


class StoreRevisionConflict(StoreUnavailable):
    def __init__(self, details=None, remote_row=None):
        super().__init__('저장 버전이 충돌했습니다. 로컬 결과를 보존했고 반복 저장을 중지했습니다. 원격 버전과 비교해 복구하세요.')
        self.details = dict(details or {})
        self.remote_row = remote_row


_CONFLICTS = {}
_SAVE_LOCKS = weakref.WeakValueDictionary()
_SAVE_GUARD = threading.Lock()
_LOCAL_FIELDS = ('sync_error', 'sync_status', 'sync_conflict', 'sync_conflict_snapshot', 'storage_revision')


def _save_lock(key):
    with _SAVE_GUARD:
        lock = _SAVE_LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _SAVE_LOCKS[key] = lock
        return lock


class ScriptStore:
    def __init__(self):
        self._stats = None
        self._stats_at = 0
        self._stats_epoch = 0
        self._stats_lock = threading.Lock()
        self._history_cache = {}
        self._history_inflight = {}
        self._history_lock = threading.Lock()
        self._history_epoch = 0
        self._saved_summaries = {}
        self._history_invalidated_at = 0

    def invalidate_history(self):
        with self._history_lock:
            self._history_epoch += 1
            self._history_cache.clear()
            self._history_inflight.clear()

    def request(self, method, table, *, params=None, body=None, prefer='', session=None, timeout=15):
        url = (os.getenv('NEXT_PUBLIC_SUPABASE_URL') or os.getenv('SUPABASE_URL') or '').rstrip('/')
        key = os.getenv('SUPABASE_SERVICE_ROLE_KEY', '')
        if not url or not key:
            raise StoreUnavailable('Database 연결 설정이 없습니다.')
        try:
            # Retry only reads and explicit upserts: a timeout on a regular
            # write may mean the server committed it despite a lost response.
            retry_safe = method.upper() in ('GET', 'HEAD') or (
                method.upper() == 'POST' and bool((params or {}).get('on_conflict'))
                and 'resolution=merge-duplicates' in prefer)
            attempts = 3 if retry_safe else 1
            for attempt in range(attempts):
                try:
                    response = (session or requests).request(method, f'{url}/rest/v1/{table}', params=params,
                        json=body, headers={'apikey': key, 'Authorization': f'Bearer {key}',
                                            'Prefer': prefer}, timeout=timeout)
                    break
                except (requests.ConnectionError, requests.Timeout):
                    if attempt + 1 == attempts:
                        raise
                    time.sleep(0.5 * (2 ** attempt))
            if table == 'rpc/save_script_worker_job' and response.status_code >= 400:
                try:
                    failure = response.json()
                except ValueError:
                    failure = {}
                if (failure.get('code') == '40001' and failure.get('message') in (
                    'Script job changed on another worker; reload before saving', 'Script job no longer exists')):
                    raise StoreRevisionConflict()
            if response.status_code == 409:
                raise StoreUnavailable('다른 대본 작업이 실행 중이거나 저장 버전이 충돌했습니다.')
            if table == 'rpc/std_script_worker_deliver' and response.status_code >= 400:
                try:
                    message = str(response.json().get('message') or '')
                except ValueError:
                    message = ''
                if any(marker in message for marker in ('유저웹', '프로젝트', '대본', '씬 연결', '작업이', '계정', '항목이', '등록 입력')):
                    raise StoreUnavailable(message[:500])
            response.raise_for_status()
            count = response.headers.get('Content-Range', '').split('/')[-1]
            return (response.json() if response.content else []), int(count) if count.isdigit() else None
        except (requests.RequestException, ValueError) as exc:
            raise StoreUnavailable('Database 읽기/저장 실패. 연결을 확인한 뒤 다시 시도하세요.') from exc

    def save(self, bundle):
        key = ((os.getenv('NEXT_PUBLIC_SUPABASE_URL') or os.getenv('SUPABASE_URL') or '').rstrip('/'), bundle['job']['id'])
        with _save_lock(key):
            return self._save_bundle(bundle, key)

    @staticmethod
    def _row(bundle):
        job = dict(bundle['job'])
        for field in _LOCAL_FIELDS:
            job.pop(field, None)
        return {'id': job['id'], 'title': job['title'], 'mode': job['mode'],
               'status': job['status'], 'worker_id': job.get('worker_id', ''),
               'created_at': job['created_at'], 'updated_at': job['updated_at'],
               'job_record': job, 'request_data': bundle.get('request', {}),
               'source_snapshot': bundle.get('source', {}),
               'candidate': bundle.get('candidate', {}), 'reference_sources': bundle.get('references', [])}
    def _save_bundle(self, bundle, key):
        row = self._row(bundle)
        job = row['job_record']
        revision = bundle['job'].get('storage_revision')
        if revision is not None and (type(revision) is not int or revision < 0):
            raise ValueError('잘못된 저장 버전입니다.')
        gate_key = (*key, revision)
        marker = bundle['job'].get('sync_conflict')
        with _SAVE_GUARD:
            cached = copy.deepcopy(_CONFLICTS.get(gate_key))
        if cached is None and isinstance(marker, dict) and marker.get('expected_revision') == revision:
            cached = marker
        if cached and (cached.get('remote_checked') or time.time() < cached.get('retry_after', 0)):
            bundle['job']['sync_conflict'] = dict(cached)
            raise StoreRevisionConflict(cached)

        def reconcile():
            details = {'job_id': row['id'], 'worker_id': job.get('worker_id', ''), 'expected_revision': revision,
                       'remote_checked': False, 'detected_at': time.time(), 'retry_after': time.time() + 60}
            remote = None
            try:
                rows, _ = self.request('GET', TABLE, params={'select': '*', 'id': 'eq.' + row['id'], 'limit': 1}, timeout=5)
                if not isinstance(rows, list) or len(rows) > 1 or (rows and not isinstance(rows[0], dict)):
                    raise StoreUnavailable('저장 버전 재조회 응답을 확인하지 못했습니다.')
                remote = rows[0] if rows else None
                details.update(remote_checked=True, remote_revision=remote.get('revision') if remote else None, remote_missing=remote is None)
                remote_revision = remote.get('revision') if remote else None
                # A lost response is recoverable only after exact readback of ALL saved fields.
                if (type(remote_revision) is int and remote_revision > (revision if revision is not None else -1)
                    and all(remote.get(field) == value for field, value in row.items())):
                    with _SAVE_GUARD:
                        _CONFLICTS.pop(gate_key, None)
                    bundle['job'].pop('sync_conflict', None)
                    return remote_revision
            except StoreUnavailable:
                pass  # Retain the stale-write fence; retry only this read after its cooldown.
            with _SAVE_GUARD:
                first_conflict = gate_key not in _CONFLICTS
                if len(_CONFLICTS) >= 256:
                    _CONFLICTS.pop(next(iter(_CONFLICTS)))
                _CONFLICTS[gate_key] = dict(details)
            if first_conflict:
                logging.warning('Script sync conflict fenced (job=%s, worker=%s, expected=%s, remote=%s)',
                                row['id'], job.get('worker_id', ''), revision, details.get('remote_revision'))
            bundle['job']['sync_conflict'] = dict(details)
            raise StoreRevisionConflict(details, remote)

        if cached:
            saved_revision = reconcile()
        else:
            try:
                saved_revision, _ = self.request('POST', 'rpc/save_script_worker_job',
                    body={'p_row': row, 'p_expected_revision': revision})
            except StoreRevisionConflict:
                saved_revision = reconcile()
        # Preserve the committed version even if a secondary write fails.
        bundle['job'].pop('sync_conflict', None)
        bundle['job']['storage_revision'] = saved_revision
        if row['candidate'] and job['mode'] != 'topics':
            from worker.script_guidelines import record_outcome
            record_outcome(self, job, row['request_data'], row['candidate'])
        web_topic_id = bundle.get('request', {}).get('web_topic_id')
        if web_topic_id:
            import uuid
            web_topic_id = str(uuid.UUID(web_topic_id))
            linked_ids = [job['id']]
            if job.get('retry_of'):
                linked_ids.append(job['retry_of'])
            if any(not re.fullmatch(r'[a-f0-9]{32}', value) for value in linked_ids):
                raise ValueError('잘못된 토픽 연결 작업 ID입니다.')
            self.request('PATCH', 'user_topic_submissions', params={
                'id': 'eq.' + web_topic_id, 'status': 'eq.approved',
                'job_id': 'in.(' + ','.join(linked_ids) + ')'},
                body={'job_id': job['id']}, prefer='return=minimal')
        summary = tuple(job.get(field) for field in ('status', 'title', 'mode', 'candidate_hash', 'registered_topic_id', 'registered_project_id', 'published'))
        changed = self._saved_summaries.get(job['id']) != summary
        if len(self._saved_summaries) >= 256 and job['id'] not in self._saved_summaries:
            self._saved_summaries.pop(next(iter(self._saved_summaries)))
        self._saved_summaries[job['id']] = summary
        if changed:
            self._stats_epoch += 1
            self._stats_at = 0
        # Progress heartbeats must not defeat the existing stats/history read caches.
        if changed or time.monotonic() - self._history_invalidated_at >= 15:
            self.invalidate_history()
            self._history_invalidated_at = time.monotonic()
        return saved_revision

    def stats(self):
        with self._stats_lock:
            return self._read_stats()

    def _read_stats(self):
        if self._stats is not None and self._stats_at > 0 and time.monotonic() - self._stats_at < 15:
            return dict(self._stats)
        epoch = self._stats_epoch
        _, total = self.request('GET', 'script_worker_history', params={'select': 'id', 'limit': 1, 'job_type': HISTORY_FILTER}, prefer='count=exact')
        _, approvals = self.request('GET', TABLE, params={'select': 'id', 'status': 'eq.awaiting_approval', 'limit': 1}, prefer='count=exact')
        active = self.active()
        result = {'total': total, 'approvals': approvals, 'active': len(active), 'checked_at': time.time()}
        if epoch == self._stats_epoch:
            self._stats = result
            self._stats_at = time.monotonic()
        return dict(result)

    def get(self, identity):
        if not re.fullmatch(r'[a-f0-9]{32}', identity):
            raise ValueError('잘못된 작업 ID입니다.')
        rows, _ = self.request('GET', TABLE, params={'select': 'revision,job_record,request_data,source_snapshot,candidate,reference_sources', 'id': f'eq.{identity}', 'limit': 1})
        if not rows:
            raise ValueError('저장된 작업을 찾지 못했습니다.')
        row = rows[0]
        return {'job': {**row['job_record'], 'storage_revision': row['revision']}, 'request': row['request_data'],
                'source': row['source_snapshot'], 'candidate': row['candidate'],
                'references': row['reference_sources']}

    def active(self):
        rows, _ = self.request('GET', TABLE, params={'select': 'id,worker_id',
            'status': 'in.(queued,running)'})
        return rows

    def history(self, page=0, origin='all', q='', state='all', translation_root=None):
        key = (page, origin, q.strip(), state, str(translation_root or ''))
        with self._history_lock:
            cached = self._history_cache.get(key)
            if cached and time.monotonic() - cached[0] < 60:
                return {**copy.deepcopy(cached[1]), 'cached': True}
            future = self._history_inflight.get(key)
            owner = future is None
            if owner:
                future = Future()
                self._history_inflight[key] = future
            epoch = self._history_epoch
        if not owner:
            return copy.deepcopy(future.result(timeout=65))
        try:
            result = self._read_history(page, origin, q, state, translation_root)
            result.update(checked_at=time.time(), cached=False)
            with self._history_lock:
                if self._history_epoch == epoch:
                    if len(self._history_cache) >= 12:
                        self._history_cache.pop(next(iter(self._history_cache)))
                    self._history_cache[key] = (time.monotonic(), copy.deepcopy(result))
            future.set_result(result)
            return result
        except Exception as exc:
            future.set_exception(exc)
            raise
        finally:
            with self._history_lock:
                if self._history_inflight.get(key) is future:
                    self._history_inflight.pop(key, None)

    def _read_history(self, page, origin, q, state, translation_root):
        params = {'select': '*', 'order': 'created_at.desc,id.desc', 'offset': page * 40, 'limit': 40,
                  'job_type': HISTORY_FILTER}
        if origin != 'all':
            params['origin'] = f'eq.{origin}'
        if state != 'all':
            params['status'] = f'eq.{state}'
        if q.strip():
            from worker.console_title_search import history_filter
            params['or'] = history_filter(q, self, translation_root)
        rows, count = self.request('GET', 'script_worker_history', params=params, prefer='count=exact')
        self.enrich_media(rows)
        return {'items': rows, 'total': count, 'page': page,
                'has_more': len(rows) == 40 if count is None else (page + 1) * 40 < count}

    def enrich_media(self, rows):
        topics = {str(r.get('source_id')) for r in rows if r['origin'] == 'legacy' and r.get('source_kind') == 'topic' and re.fullmatch(r'\d{1,16}', str(r.get('source_id') or ''))}
        projects = {str(r.get('source_id')) for r in rows if r['origin'] == 'legacy' and r.get('source_kind') == 'project' and re.fullmatch(r'[a-fA-F0-9-]{36}', str(r.get('source_id') or ''))}
        dedicated = {r['id'] for r in rows if r['origin'] == 'dedicated' and re.fullmatch(r'[a-f0-9]{32}', r['id'])}
        queries = {}
        if topics:
            where = 'in.(' + ','.join(sorted(topics)) + ')'
            queries['topics'] = ('topics_queue', {'select': 'id,pregenerated_structure,progress_payload', 'id': where})
            queries['characters'] = ('topic_character_assets', {'select': 'topic_queue_id,character_key,name,image_url', 'topic_queue_id': where, 'limit': 1000})
        if topics or projects:
            clauses = []
            if topics:
                clauses.append('topic_queue_id.in.(' + ','.join(sorted(topics)) + ')')
            if projects:
                clauses.append('id.in.(' + ','.join(sorted(projects)) + ')')
            queries['projects'] = ('std_projects', {'select': 'id,title,topic_queue_id,project_payload,progress_payload', 'or': '(' + ','.join(clauses) + ')', 'order': 'updated_at.desc', 'limit': 1000})
        if dedicated:
            queries['dedicated'] = (TABLE, {'select': 'id,candidate', 'id': 'in.(' + ','.join(sorted(dedicated)) + ')'})
        results, failed = {}, set()
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = {name: pool.submit(self.request, 'GET', table, params=params) for name, (table, params) in queries.items()}
            for name, future in futures.items():
                try:
                    results[name] = future.result()[0]
                except StoreUnavailable:
                    results[name] = []
                    failed.add(name)
        topic_map = {str(r['id']): r for r in results.get('topics', [])}
        project_map = {str(r['id']): r for r in results.get('projects', [])}
        candidates = {r['id']: r.get('candidate') or {} for r in results.get('dedicated', [])}
        for row in rows:
            sid = str(row.get('source_id') or '')
            row['media'] = unknown_media('미디어 조회 실패' if failed else '연결 자료 없음')
            if row['origin'] == 'dedicated' and row['id'] in candidates:
                row['media'] = media_summary(candidates[row['id']])
                row['media']['basis'] = '이 작업의 생성 결과 · 저장된 이미지 링크 기준'
            elif row.get('source_kind') == 'topic' and sid in topic_map:
                topic = topic_map[sid]
                registry = [r for r in results.get('characters', []) if str(r['topic_queue_id']) == sid]
                row['media'] = media_summary(topic, topic.get('progress_payload'), registry, registry_available='characters' not in failed)
                row['media']['basis'] = '현재 토픽 연결 자료 · 저장된 이미지 링크 기준'
                if not row['media']['thumbnail']['url']:
                    for project in results.get('projects', []):
                        if str(project.get('topic_queue_id')) != sid:
                            continue
                        thumb = thumbnail(project.get('project_payload'), project.get('progress_payload'))
                        if thumb['url']:
                            thumb['label'] = '연결 프로젝트 · ' + thumb['label']
                            row['media']['thumbnail'] = thumb
                            break
                    if not row['media']['thumbnail']['url'] and 'projects' in failed:
                        row['media']['thumbnail']['label'] = '썸네일 조회 실패'
            elif row.get('source_kind') == 'project' and sid in project_map:
                project = project_map[sid]
                row['media'] = media_summary(project.get('project_payload'), project.get('progress_payload'))
                row['media']['basis'] = '현재 프로젝트 연결 자료 · 저장된 이미지 링크 기준'
                if row['title'] == row['job_type']:
                    row['title'] = project.get('title') or row['title']

    def legacy(self, identity):
        import uuid
        uuid.UUID(identity)
        rows, _ = self.request('GET', 'remote_hermes_queue', params={'select': '*',
            'id': f'eq.{identity}', 'job_type': 'in.(' + ','.join(LEGACY_TYPES) + ')'})
        if not rows:
            raise ValueError('기존 대본 작업을 찾지 못했습니다.')
        return rows[0]
