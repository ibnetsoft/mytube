"""Dedicated loopback Codex console. No legacy manager/dashboard dependency.

Database stores requests, progress, results and approvals. Local files are recovery
copies. Existing topic/project scripts are preserved until a scoped publication.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import threading
import time
import uuid
import socket
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor

import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from pydantic import BaseModel, Field, model_validator
from typing import Literal
from worker.script_worker_store import ScriptStore, StoreUnavailable
from worker.script_worker_media import media_summary

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'worker'))
from dotenv import load_dotenv
for env_path in (ROOT / '.env', ROOT / '.env.local', ROOT / 'auth-web/.env.local'):
    load_dotenv(env_path, override=False)
import worker_config as local_worker_config  # Configure the worker data/scratch drive before any jobs start.

PORT = 3003
ORIGIN = f'http://127.0.0.1:{PORT}'
TOKEN = secrets.token_urlsafe(32)
OUT = ROOT / 'output/codex-local-console'
WORKER_ID = os.getenv('AIR_SCRIPT_WORKER_ID') or hashlib.sha256((socket.gethostname() + str(ROOT)).encode()).hexdigest()[:24]
ASSETS = ROOT / 'worker/codex_console'
DOCS = {'repair': ROOT / 'docs/리페어프로세스.md', 'new': ROOT / 'docs/신규생성프로세스.md'}
app = FastAPI(title='AIR AI Local Worker', docs_url=None, redoc_url=None, openapi_url=None)
AE_WORKER_ROLE = 'ae_highlight_worker'


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    # Windows scanners can briefly hold a just-written recovery file open.
    for attempt in range(5):
        try:
            temp.replace(path)
            break
        except PermissionError:
            if attempt == 4:
                raise
            time.sleep(.05 * (attempt + 1))


def db_read(table, **params):
    # Fixed internal table/column callers only; no generic SQL/REST proxy.
    url = (os.environ.get('NEXT_PUBLIC_SUPABASE_URL') or os.environ.get('SUPABASE_URL') or '').rstrip('/')
    key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY') or ''
    if not url or not key:
        raise RuntimeError('Database configuration missing')
    response = requests.get(f'{url}/rest/v1/{table}', params=params, headers={
        'apikey': key, 'Authorization': f'Bearer {key}', 'Prefer': 'count=exact',
    }, timeout=45)
    response.raise_for_status()
    total = response.headers.get('Content-Range', '').split('/')[-1]
    return response.json(), int(total) if total.isdigit() else None


def object_value(value):
    return value if isinstance(value, dict) else {}


def read_ae_state():
    path = ROOT / 'output/codex-local-console/ae_state_unused.json'
    try:
        import worker_config
        path = worker_config.STATE_DIR / 'ae_highlight_worker.json'
    except Exception:
        pass
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding='utf-8'))
        heartbeat = float(data.get('heartbeat_at') or 0)
        data['fresh'] = bool(heartbeat and time.time() - heartbeat < 45)
        if not data['fresh']:
            data['status'] = 'stopped'
            data['pid'] = None
        return data
    except Exception:
        return {}


def ae_console_status(limit=20):
    state = read_ae_state()
    try:
        import ae_highlight_worker
        scan_limit = max(1, min(int(limit), 100))
        rows = ae_highlight_worker.fetch_candidate_projects(scan_limit)
        if os.getenv('AE_RENDER_PREGEN_TOPICS') == '1':
            rows.extend(ae_highlight_worker.fetch_candidate_topics(scan_limit))
        jobs_for_render = ae_highlight_worker._find_scene_jobs(rows, force=False)
        planned = ready = rendering = failed = missing_source = review_pending = 0
        recent = []
        for row in rows:
            source_type = str(row.get('__source_type') or 'topic')
            structure = (object_value(object_value(row.get('project_payload')).get('structure'))
                         if source_type == 'project' else object_value(row.get('pregenerated_structure')))
            scenes = structure.get('scenes') if isinstance(structure.get('scenes'), list) else []
            for index, scene in enumerate(scenes):
                if not isinstance(scene, dict):
                    continue
                effect_plan = object_value(scene.get('ae_effect_plan'))
                motion_plan = object_value(scene.get('ae_motion_plan'))
                plan_kind = 'effect' if effect_plan.get('enabled') else 'motion' if motion_plan.get('enabled') else ''
                plan = effect_plan if plan_kind == 'effect' else motion_plan
                if not plan.get('enabled'):
                    continue
                planned += 1
                metadata = object_value(scene.get('metadata'))
                asset_key = 'ae_motion_asset' if plan_kind == 'motion' else 'ae_effect_asset'
                status_key = 'ae_motion_status' if plan_kind == 'motion' else 'ae_effect_status'
                video_key = 'ae_motion_video_url' if plan_kind == 'motion' else 'ae_video_url'
                ae_asset = object_value(metadata.get(asset_key))
                status = str(ae_asset.get('status') or scene.get(status_key) or 'planned').lower()
                ready += status == 'ready'
                rendering += status == 'rendering'
                failed += status in ('failed', 'needs_attention')
                review_pending += status == 'review_pending'
                missing_source += 0 if ae_highlight_worker._gcs_ref_from_scene(scene) else 1
                if len(recent) < 100:
                    recent.append({
                        'topic_id': str(row.get('id') or ''),
                        'source_type': source_type,
                        'title': row.get('generated_title') or row.get('topic') or str(row.get('id') or ''),
                        'scene_number': scene.get('scene_number') or scene.get('scene_order') or index + 1,
                        'preset': plan.get('preset') or 'wuxia_sword_aura',
                        'plan_kind': plan_kind,
                        'mood': plan.get('mood') or '',
                        'camera': plan.get('camera') or '',
                        'targets': plan.get('targets') if isinstance(plan.get('targets'), list) else [],
                        'status': status,
                        'media_url': ae_asset.get('media_url') or scene.get(video_key) or '',
                        'review_sha256': ae_asset.get('render_sha256') or '',
                        'review_points': (object_value(object_value(ae_asset.get('manga_qa')).get('render'))
                                          .get('review_points') or []),
                        'review_available': bool(ae_asset.get('review_local_path')),
                        'error': ae_asset.get('error') or '',
                    })
        recent.sort(key=lambda item: (item['status'] != 'review_pending', item['status'] != 'needs_attention'))
        afterfx = Path(os.environ.get('AE_AFTERFX_PATH') or ae_highlight_worker.DEFAULT_AFTERFX)
        aerender = Path(os.environ.get('AE_AERENDER_PATH') or ae_highlight_worker.DEFAULT_AERENDER)
        return {
            'success': True,
            'state': state,
            'candidate_count': len(jobs_for_render),
            'topics_scanned': len(rows),
            'summary': {'planned': planned, 'ready': ready, 'rendering': rendering,
                        'failed': failed, 'review_pending': review_pending,
                        'missing_source': missing_source, 'recent': recent[:20]},
            'jobs': [{'topic_id': job.topic_id, 'title': job.topic_title, 'scene_number': job.scene_number,
                      'preset': job.preset, 'plan_kind': job.plan_kind, 'duration_seconds': job.duration_seconds,
                      'mood': object_value(job.scene.get('ae_motion_plan' if job.plan_kind == 'motion' else 'ae_effect_plan')).get('mood') or '',
                      'camera': object_value(job.scene.get('ae_motion_plan' if job.plan_kind == 'motion' else 'ae_effect_plan')).get('camera') or '',
                      'targets': object_value(job.scene.get('ae_motion_plan' if job.plan_kind == 'motion' else 'ae_effect_plan')).get('targets') or [],
                      'source': {'bucket': job.source.bucket, 'path': job.source.path}}
                     for job in jobs_for_render[:20]],
            'capability': {'afterfx_path': str(afterfx), 'aerender_path': str(aerender),
                           'afterfx_exists': afterfx.is_file(), 'aerender_exists': aerender.is_file()},
        }
    except Exception as exc:
        return {
            'success': False,
            'state': state,
            'candidate_count': 0,
            'topics_scanned': 0,
            'summary': {'planned': 0, 'ready': 0, 'rendering': 0, 'failed': 0,
                        'review_pending': 0, 'missing_source': 0, 'recent': []},
            'jobs': [],
            'capability': {},
            'error': str(exc),
        }


def ae_review_target(source_type: str, identity: str, scene_number: int):
    import ae_highlight_worker as ae
    if source_type not in ('project', 'topic') or not re.fullmatch(r'[A-Za-z0-9-]{1,80}', identity):
        raise ValueError('Invalid AE review target')
    if scene_number < 1:
        raise ValueError('Invalid AE scene number')
    table = 'std_projects' if source_type == 'project' else 'topics_queue'
    column = 'project_payload' if source_type == 'project' else 'pregenerated_structure'
    base_url, headers = ae._supabase()
    response = ae._request('GET', f'{base_url}/rest/v1/{table}', headers,
                           params={'select': f'id,{column}', 'id': 'eq.' + identity, 'limit': '1'})
    rows = response.json()
    if not isinstance(rows, list) or not rows:
        raise ValueError('AE review target was not found')
    row = rows[0]
    if not isinstance(row, dict) or str(row.get('id') or '') != identity:
        raise ValueError('AE review target identity changed; refresh the review')
    payload = object_value(row.get('project_payload')) if source_type == 'project' else {}
    structure = (object_value(payload.get('structure')) if source_type == 'project'
                 else object_value(row.get('pregenerated_structure')))
    scenes = structure.get('scenes') if isinstance(structure.get('scenes'), list) else []
    scene = next((item for index, item in enumerate(scenes, 1)
                  if isinstance(item, dict) and str(item.get('scene_number') or item.get('scene_order') or index) == str(scene_number)), None)
    if scene is None:
        raise ValueError('AE review scene was not found')
    asset = object_value(object_value(scene.get('metadata')).get('ae_effect_asset'))
    return ae, base_url, headers, table, column, row, payload, structure, scene, asset


def start_ae_worker_process():
    return {'success':False,'error':'제출 전 준비만 대본워커에서 수행합니다. 제출 후 실행은 통합워커를 사용하세요.'}


def summary(row, kind):
    project = kind == 'project'
    payload = object_value(row.get('project_payload')) if project else row
    structure = object_value(payload.get('structure') if project else row.get('pregenerated_structure'))
    scenes = structure.get('scenes') or []
    progress = object_value(row.get('progress_payload'))
    script = payload.get('script') if project else row.get('pregenerated_script')
    return {
        'kind': kind, 'id': str(row['id']), 'topic_id': str(row.get('topic_queue_id') or row['id']),
        'title': row.get('title') or row.get('generated_title') or row.get('topic') or '',
        'owner': row.get('employee_email') or row.get('assigned_employee_email') or '',
        'status': row.get('status'), 'category_id': row.get('category_id') or payload.get('category_id'),
        'has_script': bool(script), 'scenes': len(scenes),
        'image_links': sum(bool(s.get('image_url')) for s in scenes if isinstance(s, dict)),
        'thumbnail': '사용자 저장 완료' if progress.get('thumbnail_completed') else
                     '배경 준비' if progress.get('thumbnail_bg_url') else '미확인',
        'protected': bool(row.get('submitted_at')) or row.get('status') in
            ('review_requested', 'submitted', 'approved', 'completed', 'paid', 'canceled', 'cancelled'),
    }


def source(kind, identity):
    if kind not in ('topic', 'project'):
        raise ValueError('Invalid source kind')
    if kind == 'topic' and (not identity.isdigit() or len(identity) > 16):
        raise ValueError('Invalid topic ID')
    if kind == 'project':
        uuid.UUID(identity)
    rows, _ = db_read('topics_queue' if kind == 'topic' else 'std_projects', select='*', id=f'eq.{identity}')
    if len(rows) != 1:
        raise ValueError('Source not found')
    row = rows[0]
    item = summary(row, kind)
    payload = object_value(row.get('project_payload'))
    structure = object_value(payload.get('structure') if kind == 'project' else row.get('pregenerated_structure'))
    script = (payload.get('script') if kind == 'project' else row.get('pregenerated_script')) or ''
    # Fingerprint includes ownership, submission and all payload changes, not only prose.
    return {'kind': kind, 'id': identity, 'summary': item, 'row': row,
            'structure': structure, 'script': script, 'fingerprint': digest(row)}


class StartRequest(BaseModel):
    mode: str
    settings_confirmed: bool = False
    manual_stages: bool = Field(default=False, strict=True)
    kind: str = 'topic'
    source_id: str = Field(default='', max_length=64)
    title: str = Field(default='', max_length=200)
    category: str = Field(default='', max_length=80)
    category_id: str = Field(default='', max_length=16)
    duration_minutes: int = Field(default=15, ge=1, le=360)
    duration_seconds: int | None = Field(default=None, ge=1, le=3600)
    output_format: dict | None = None
    shorts_production: dict | None = None
    language: Literal['ko', 'en', 'ja', 'es'] = 'ko'
    setting_country: str = Field(default='', max_length=80)
    era_region: str = Field(default='현대 지방 소도시', max_length=120)
    image_style: str = Field(default='실사', max_length=80)
    script_style: Literal['story', 'japanese_historical_documentary', 'japanese_domestic_drama', 'nonverbal_preschool'] = 'story'
    production_mode: Literal['standard', 'moving_comic', 'nonverbal_preschool'] = 'standard'
    direction_profile: Literal['auto', 'standard', 'japanese_folktale', 'vertical_webtoon_speed'] = 'auto'
    parallax_mode: Literal['selective', 'all_scenes'] = 'selective'
    image_layer_mode: Literal['hybrid', 'full_psd'] = 'hybrid'
    generation_defaults_profile: Literal['efficient_v1'] | None = None
    generate_publish_package: bool | None = Field(default=None, strict=True)
    reuse_check_policy: Literal['compatible_first_v2', 'compatible_first_v3'] | None = None
    concentrated_scene_effects: bool = False
    character_state_count: Literal[0, 2, 3] = 0
    character_state_scene_start: int | None = Field(default=None, ge=1, le=999)
    character_state_scene_end: int | None = Field(default=None, ge=1, le=999)
    image_layer_scene_start: int | None = Field(default=None, ge=1, le=999)
    image_layer_scene_end: int | None = Field(default=None, ge=1, le=999)
    required_video_scene_count: int = Field(default=18, ge=0, le=999)
    ae_scene_delivery: Literal['local', 'gcs'] = 'local'
    generate_bgm_prompt: bool = Field(default=False, strict=True)
    notes: str = Field(default='', max_length=4000)
    youtube_url: str = Field(default='', max_length=2048)
    web_topic_id: str = Field(default='', max_length=36)
    web_brief: dict = Field(default_factory=dict)
    historical_sources: list[dict] | None = Field(default=None, max_length=12)
    source_ids: list[str] = Field(default_factory=list, max_length=256)
    grounded_type: Literal['sermon', 'education'] = 'sermon'
    audience: str = Field(default='시니어 성도', max_length=200)
    perspective: str = Field(default='', max_length=500)
    passage: str = Field(default='', max_length=200)
    chapter_minutes: int = Field(default=15, ge=5, le=20)
    sermon_voice_id: str = Field(default='', max_length=100, pattern=r'^[A-Za-z0-9_-]*$')
    sermon_voice_speed: float = Field(default=1., ge=.85, le=1.15)

    @model_validator(mode='after')
    def validate_image_layer_scene_range(self):
        from worker.shorts_production import is_shorts, profile
        if is_shorts(self.model_dump()):
            selected = profile(self.model_dump())
            self.duration_seconds = selected['target_seconds']
            self.duration_minutes = (self.duration_seconds + 59) // 60
            self.manual_stages = self.production_mode != 'nonverbal_preschool'
        elif self.duration_seconds is not None and self.duration_seconds < 60:
            raise ValueError('일반 제작의 초 단위 길이는 60초 이상입니다.')
        if self.manual_stages and (self.mode != 'new' or self.production_mode == 'nonverbal_preschool'):
            raise ValueError('단계별 진행은 신규 대본 작업에서 사용하세요. 논버벌 전용 작업은 기존 흐름을 유지합니다.')
        if self.character_state_count and (self.mode != 'new' or self.production_mode != 'standard'):
            raise ValueError('장면 상태 레이어는 신규 기본 영상 작업에서 선택하세요.')
        if self.character_state_count:
            if self.character_state_scene_start is None or self.character_state_scene_end is None:
                raise ValueError('장면 상태 레이어를 적용할 시작 씬과 종료 씬을 입력하세요.')
            if self.character_state_scene_start > self.character_state_scene_end:
                raise ValueError('장면 상태 레이어의 시작 씬은 종료 씬보다 클 수 없습니다.')
            self.image_layer_mode = 'full_psd'
        long_sermon = self.mode == 'grounded' and self.grounded_type == 'sermon'
        from worker.story_chapters import applies as long_story
        if not long_sermon and ((self.duration_minutes > 60 and not long_story(self.model_dump())) or len(self.source_ids) > 12):
            raise ValueError('일반 모드는 최대 60분입니다. 일본어·이야기·기존 영상 신규 생성은 장별 야담으로 최대 180분까지 가능합니다.')
        if long_story(self.model_dump()) and (self.duration_seconds is not None or self.youtube_url):
            raise ValueError('장편 야담은 분 단위 목표와 직접 입력한 이야기로 제작하세요. 원본 영상 길이 지정과 함께 사용할 수 없습니다.')
        if long_story(self.model_dump()) and self.chapter_minutes < 15:
            raise ValueError('장편 야담은 장별 목표를 15~20분으로 설정하세요.')
        if self.production_mode == 'nonverbal_preschool':
            if self.duration_minutes > 10 or (self.duration_seconds and self.duration_seconds > 600):
                raise ValueError('논버벌 유아 애니메이션은 1~10분으로 설정하세요.')
            self.script_style = 'nonverbal_preschool'
            self.required_video_scene_count = 0
            self.image_layer_mode = 'full_psd'
        if self.parallax_mode == 'all_scenes':
            if self.production_mode != 'standard':raise ValueError('전체 패럴럭스는 기본 제작 모드에서 선택하세요.')
            self.required_video_scene_count=0
            self.image_layer_mode='full_psd'
            self.image_layer_scene_start=None
            self.image_layer_scene_end=None
        start, end = self.image_layer_scene_start, self.image_layer_scene_end
        if self.concentrated_scene_effects and self.production_mode == 'standard':
            if self.parallax_mode == 'all_scenes' or self.image_layer_mode == 'full_psd':
                raise ValueError('효과 집중 범위는 선택 패럴럭스와 하이브리드 레이어 모드에서 사용하세요.')
            if start is None or end is None or start <= self.required_video_scene_count:
                raise ValueError('효과 시작·종료 씬을 입력하고 시작 씬은 영상 구간 다음으로 지정하세요.')
        if (start is None) != (end is None):
            raise ValueError('레이어 생성 시작 씬과 종료 씬을 함께 입력하세요.')
        if start is not None and start > end:
            raise ValueError('레이어 생성 시작 씬은 종료 씬보다 클 수 없습니다.')
        return self


class SourceRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    kind: Literal['scripture', 'commentary', 'reference']
    locator: str = Field(min_length=1, max_length=300)
    translation: str = Field(default='', max_length=100)
    permission_notes: str = Field(min_length=1, max_length=500)
    text: str = Field(min_length=1, max_length=40000)
    book: str = Field(default='', max_length=80)
    chapter: int | None = Field(default=None, ge=1, le=150)
    verse_start: int | None = Field(default=None, ge=1, le=176)
    verse_end: int | None = Field(default=None, ge=1, le=176)

    @model_validator(mode='after')
    def scripture_index(self):
        if any((self.book, self.chapter, self.verse_start, self.verse_end)):
            if self.kind != 'scripture' or not all((self.book.strip(), self.chapter, self.verse_start, self.verse_end)):
                raise ValueError('성경 색인은 책·장·시작절·끝절을 모두 입력하세요.')
            if self.verse_end < self.verse_start:
                raise ValueError('끝절은 시작절보다 작을 수 없습니다.')
        return self


def load_sources(identities, *, sermon=False):
    from worker.grounded_script import MAX_PACKET_CHARS
    if not identities or len(set(identities)) != len(identities):
        raise ValueError('중복 없이 자료를 선택하세요.')
    rows = []
    for identity in identities:
        if len(identity) != 32 or any(c not in '0123456789abcdef' for c in identity):
            raise ValueError('잘못된 자료 ID입니다.')
        path = OUT / 'sources' / (identity + '.json')
        if not path.is_file():
            raise ValueError('등록 자료를 찾을 수 없습니다.')
        rows.append(json.loads(path.read_text(encoding='utf-8')))
    if not sermon and sum(len(s['text']) for s in rows) > MAX_PACKET_CHARS:
        raise ValueError('선택 원문은 합계 80,000자 이하로 나눠 작업하세요. 자동 절단하지 않습니다.')
    return rows


class ApproveRequest(BaseModel):
    candidate_hash: str


class Jobs:
    def __init__(self, root, store=None):
        self.root = root
        self.worker_id = WORKER_ID
        self.lock = threading.RLock()
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.rows = {}
        self.store = store
        self.cloud_ready = False
        self.cloud_error = ''
        self.inflight = set()
        for path in root.glob('*/job.json'):
            try:
                item = json.loads(path.read_text(encoding='utf-8'))
                if item['status'] in ('queued', 'running') and item.get('worker_id', self.worker_id) == self.worker_id:
                    item.update(status='interrupted', stage='서버 재시작: 자동 재실행하지 않음', sync_status='pending', updated_at=time.time())
                    write_json(path, item)
                self.rows[item['id']] = item
            except (ValueError, KeyError):
                continue

    def bundle(self, identity):
        def read(name, default):
            path = self.root / identity / (name + '.json')
            return json.loads(path.read_text(encoding='utf-8')) if path.exists() else default
        return {'job': dict(self.rows[identity]), 'request': read('request', {}),
                'source': read('source', {}), 'candidate': read('candidate', {}),
                'references': read('references', [])}

    def restore(self, bundle):
        item = dict(bundle['job'])
        identity = item['id']
        # Remote identifiers are validated before they can become local paths.
        if len(identity) != 32 or any(c not in '0123456789abcdef' for c in identity):
            raise ValueError('잘못된 작업 ID입니다.')
        for name in ('request', 'source', 'candidate', 'references'):
            write_json(self.root / identity / (name + '.json'), bundle.get(name, [] if name == 'references' else {}))
        item['sync_status'] = 'synced'
        self.rows[identity] = item
        write_json(self.root / identity / 'job.json', item)

    def sync(self, identity, required=False):
        if self.store is None:
            return
        with self.lock:
            item = self.rows[identity]
            bundle = self.bundle(identity)
            try:
                revision = self.store.save(bundle)
                if revision is not None:
                    item['storage_revision'] = revision
                item.update(sync_status='synced', sync_error='')
            except StoreUnavailable as exc:
                item.update(sync_status='pending', sync_error=str(exc))
                if required:
                    raise
            finally:
                if 'storage_revision' in bundle['job']:
                    item['storage_revision'] = bundle['job']['storage_revision']
                write_json(self.root / identity / 'job.json', item)

    def connect(self):
        if self.store is None or self.cloud_ready:
            return
        with self.lock:
            if self.cloud_ready:
                return
            try:
                # Upgrade pre-revision recovery copies only against the untouched
                # migration baseline. Never adopt a newer remote version blindly.
                for identity, item in self.rows.items():
                    if 'storage_revision' not in item and item.get('sync_status') == 'pending':
                        try:
                            baseline = self.store.get(identity)['job']
                        except ValueError:
                            continue
                        if baseline.get('storage_revision') == 0 and baseline.get('worker_id') == self.worker_id:
                            item['storage_revision'] = 0
                for remote in self.store.active():
                    if remote['worker_id'] == self.worker_id:
                        identity = remote['id']
                        if identity not in self.rows:
                            self.restore(self.store.get(identity))
                        from worker.script_delivery_status import active as delivery_active
                        if self.rows[identity]['status'] in ('queued', 'running') and not delivery_active(self.root, identity):
                            self.update(identity, status='interrupted', stage='서버 재시작 · 재실행 필요')
                        else:
                            # A completed result may still be waiting for upload.
                            self.sync(identity)
                # Migrate existing local records and retry an interrupted upload.
                for identity in list(self.rows):
                    if self.rows[identity].get('sync_status') != 'synced':
                        self.sync(identity)
                self.cloud_ready = True
                self.cloud_error = ''
            except StoreUnavailable as exc:
                self.cloud_error = str(exc)
                raise

    def load(self, identity):
        # Pending durable recovery copies remain readable during a cloud outage.
        # Mutation routes already hold self.lock and still use the same CAS sync.
        if self.rows.get(identity, {}).get('sync_status') == 'pending':
            snapshot = self.bundle(identity)
            candidate = snapshot.get('candidate') or {}
            if not candidate or digest(candidate) == snapshot['job'].get('candidate_hash'):
                return snapshot
        with self.lock:
            if self.store and identity not in self.inflight and self.rows.get(identity, {}).get('sync_status') != 'pending':
                self.restore(self.store.get(identity))
            elif identity not in self.rows:
                if not self.store:
                    raise ValueError('작업을 찾지 못했습니다.')
                self.restore(self.store.get(identity))
            return self.bundle(identity)

    def update(self, identity, **fields):
        with self.lock:
            self.rows[identity].update(fields, updated_at=time.time())
            write_json(self.root / identity / 'job.json', self.rows[identity])
            self.sync(identity)

    def listing(self):
        with self.lock:
            return sorted((dict(r) for r in self.rows.values()), key=lambda r: r['created_at'], reverse=True)

    def busy(self):
        return bool(self.inflight) or any(
            r['status'] in ('queued', 'running') and r.get('worker_id', self.worker_id) == self.worker_id
            for r in self.rows.values())

    def start(self, request, snapshot, sources=None, retry_of=None, identity=None):
        with self.lock:
            self.connect()
            if self.busy():
                raise ValueError('이미 실행 또는 대기 중인 작업이 있습니다. 완료 후 시작하세요.')
            previous = self.load(identity)['job'] if identity and retry_of == identity else None
            if previous and previous.get('manual_workflow'):
                raise ValueError('단계별 결과 화면에서 실패한 단계만 다시 생성하세요.')
            if previous and previous['status'] not in ('failed', 'interrupted'):
                raise ValueError('실패하거나 중단된 작업만 재실행할 수 있습니다.')
            identity = identity or uuid.uuid4().hex
            if len(identity) != 32 or any(c not in '0123456789abcdef' for c in identity):
                raise ValueError('잘못된 작업 ID입니다.')
            # Stamp only NEW reservations. Retries retain their saved policy and assets.
            if not retry_of and request.mode in ('new', 'grounded'):
                from worker.script_generation_defaults import DEFAULTS
                request = StartRequest.model_validate({**DEFAULTS, **request.model_dump(exclude_unset=True)})
            if not retry_of and request.mode == 'new' and 'manual_stages' not in request.model_fields_set and request.production_mode != 'nonverbal_preschool':
                request = StartRequest.model_validate({**request.model_dump(), 'manual_stages': True})
            if not retry_of and request.mode == 'new':
                validate_script_category(request.category, request.category_id)
            title = snapshot['summary']['title'] if snapshot else request.title.strip()
            from worker.content_language import resolve_setting
            setting = resolve_setting(request.model_dump())
            item = {'id': identity, 'mode': request.mode, 'title': title, 'status': 'queued',
                    'stage': '대기', 'created_at': time.time(), 'updated_at': time.time(),
                    'kind': request.kind, 'source_id': request.source_id,
                    'language': setting['language'],
                    'setting_country': setting['setting_country'],
                    'era_region': setting['era_region'],
                    'image_style': setting['image_style'],
                    'content_setting': setting,
                    'published': False, 'worker_id': self.worker_id, 'retry_of': retry_of}
            if request.manual_stages:
                from worker.script_manual_workflow import CONTRACT, LABELS
                item['manual_workflow']={'contract':CONTRACT,'revision':0,'stages':[{'name':n,'status':'running' if i==0 else 'pending'} for i,n in enumerate(LABELS)]}
            item['auto_delivery_requested'] = bool(
                request.mode == 'new' and request.settings_confirmed and not request.manual_stages
                and request.production_mode == 'standard' and request.category_id.isdigit())
            if previous and 'storage_revision' in previous:
                item['storage_revision'] = previous['storage_revision']
            self.rows[identity] = item
            write_json(self.root / identity / 'job.json', item)
            write_json(self.root / identity / 'request.json', request.model_dump())
            if snapshot:
                write_json(self.root / identity / 'source.json', snapshot)
            if sources:
                write_json(self.root / identity / 'references.json', sources)
            try:
                self.sync(identity, required=True)
            except StoreUnavailable:
                # No CLI execution when the durable queue reservation failed.
                item.update(status='failed', stage='시작 전 Database 저장 실패', updated_at=time.time())
                write_json(self.root / identity / 'job.json', item)
                raise
            self.inflight.add(identity)
            self.pool.submit(self.run, identity, request, snapshot)
            return dict(item)

    def run(self, identity, request, snapshot):
        try:
            self.update(identity, status='running', stage='AI 준비', error='')
            from worker.codex_local_workflow import produce
            candidate = produce(identity, request.model_dump(), snapshot, self.root / identity,
                                lambda stage: self.update(identity, stage=stage),
                                sources=json.loads((self.root / identity / 'references.json').read_text(encoding='utf-8'))
                                if (self.root / identity / 'references.json').exists() else None)
            write_json(self.root / identity / 'candidate.json', candidate)
            if candidate.get('sfx_plan'):
                write_json(self.root / identity / 'sfx-plan.json', candidate['sfx_plan'])
            (self.root / identity / 'candidate.md').write_text(candidate.get('action_script') or candidate['script'], encoding='utf-8')
            self.update(identity, status='completed' if request.mode == 'topics' else 'awaiting_approval',
                        stage='1/5 대본 검토 대기 · 다음 단계 수동 시작' if request.manual_stages else '토픽 후보 저장 · 선택 가능' if request.mode == 'topics' else '초안 저장 · 검토 대기',
                        **({'manual_workflow': __import__('worker.script_manual_workflow',fromlist=['state_summary']).state_summary(candidate['manual_workflow'])} if candidate.get('manual_workflow') else {}),
                        candidate_hash=digest(candidate), remaining=candidate.get('remaining', []))
        except Exception as exc:
            # Do not expose HTTP URLs, credentials, CLI stdout or source dumps to browser logs.
            from worker.web_topic_submissions import BriefPreparationError
            self.update(identity, status='failed', stage=f'생성 중단 ({type(exc).__name__})',
                        error=str(exc) if isinstance(exc, BriefPreparationError) else
                        '검수 또는 실행 실패. 원본은 변경되지 않았습니다. 로컬 단계 산출물을 확인하세요.')
        finally:
            with self.lock:
                self.inflight.discard(identity)

    def approve(self, identity, expected_hash, current_source=None):
        with self.lock:
            item = self.rows.get(identity)
            if not item or item['status'] != 'awaiting_approval':
                raise ValueError('승인 대기 작업이 아닙니다.')
            candidate = json.loads((self.root / identity / 'candidate.json').read_text(encoding='utf-8'))
            if candidate.get('manual_workflow'):
                raise ValueError('단계별 결과 화면에서 각 단계를 확인·확정하세요.')
            if digest(candidate) != expected_hash or item['candidate_hash'] != expected_hash:
                raise ValueError('수정안 버전이 달라졌습니다. 다시 확인하세요.')
            path = self.root / identity / 'source.json'
            if path.exists() and json.loads(path.read_text(encoding='utf-8')):
                original = json.loads(path.read_text(encoding='utf-8'))
                if not current_source or original['fingerprint'] != current_source['fingerprint']:
                    raise ValueError('원본이 변경됐습니다. 기존 수정안을 바로 승인할 수 없습니다.')
            self.update(identity, status='approved_pending_repair', stage='승인 기록 · 연관 자료 검증/적용 대기',
                        approved_at=time.time(), approved_hash=expected_hash)
            if self.store and self.rows[identity].get('sync_status') != 'synced':
                raise StoreUnavailable('승인은 로컬에 보관됐지만 Database 저장이 지연됐습니다. 재동기화하세요.')


store = ScriptStore()
jobs = Jobs(OUT, store)
from worker.codex_local_chat import LocalChat
chat = LocalChat(OUT, ROOT, jobs.pool)

class ChatMessage(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    context: dict | None = None
    mode: Literal['chat', 'scene_edit'] = 'chat'
    receipt: dict | None = None
    request_id: str | None = Field(default=None, max_length=80)

    @model_validator(mode='after')
    def validate_context(self):
        if self.context is not None:
            context = self.context
            if (len(json.dumps(context, ensure_ascii=False)) > 9000
                    or not re.fullmatch(r'[a-fA-F0-9-]{36}', str(context.get('project_id', '')))
                    or (context.get('scene_number') is not None and (type(context['scene_number']) is not int or context['scene_number'] < 1))):
                raise ValueError('프로젝트와 선택 씬 정보를 확인해 주세요.')
            if set(context) - {'project_id','project_title','view','scene_number','cut_id','scene_text','direction','can_edit'}:
                raise ValueError('지원하지 않는 채팅 문맥입니다.')
        if self.mode == 'scene_edit':
            receipt = self.receipt or {}
            if (not self.context or self.context.get('can_edit') is not True or not self.context.get('scene_number')
                    or not isinstance(receipt.get('direction'),str) or not receipt['direction'].strip() or len(receipt['direction'])>3000
                    or receipt.get('stage') != 'direction_saved'
                    or receipt.get('project_id') != self.context['project_id'] or receipt.get('scene_number') != self.context['scene_number']
                    or not re.fullmatch(r'[a-fA-F0-9-]{36}', str(receipt.get('draft_revision','')))):
                raise ValueError('웹에 저장된 씬 수정 요청을 확인해 주세요.')
        if self.receipt is not None and len(json.dumps(self.receipt, ensure_ascii=False)) > 5000:
            raise ValueError('수정 요청 정보가 너무 깁니다.')
        return self

@app.get('/api/chat')
def chat_status():
    return chat.snapshot()

@app.get('/api/chat/tasks/{identity}/media')
def chat_task_media(identity: str, request: Request):
    # A media element cannot attach the normal local API header.
    if not secrets.compare_digest(request.query_params.get('local_token',''), TOKEN):
        raise HTTPException(401)
    try:
        version=request.query_params.get('version','after')
        if version not in ('before','after'): raise ValueError('영상 버전 오류')
        path=chat.version_media_path(identity,'before') if version=='before' else chat.media_path(identity)
        return FileResponse(path, media_type='video/mp4')
    except (ValueError,KeyError):
        raise HTTPException(404, '완료 영상을 확인하지 못했습니다.')

@app.get('/api/chat/tasks/{identity}/comparison')
def chat_comparison(identity: str):
    try:
        return chat.comparison(identity)
    except KeyError:
        raise HTTPException(404,'요청을 찾지 못했습니다.')
    except ValueError as exc:
        raise HTTPException(409,str(exc))

@app.post('/api/chat')
def chat_send(request: ChatMessage):
    try:
        if request.context is None and request.mode == 'chat' and request.request_id is None:
            return chat.send(request.message)
        return chat.send(request.message, context=request.context, mode=request.mode, receipt=request.receipt, request_id=request.request_id)
    except ValueError as exc:
        raise HTTPException(409, str(exc))

@app.post('/api/chat/new')
def chat_new():
    try:
        return chat.reset()
    except ValueError as exc:
        raise HTTPException(409, str(exc))


class ChatTaskAction(BaseModel):
    expected_attempt: int = Field(ge=1, le=1000000)


class ChatVideoSelection(ChatTaskAction):
    version: Literal['before','after']
    expected_revision: str = Field(min_length=10,max_length=80)


@app.post('/api/chat/tasks/{identity}/select-version')
def chat_select_version(identity: str, action: ChatVideoSelection):
    try:
        return chat.select_version(identity,action.expected_attempt,action.version,action.expected_revision)
    except KeyError:
        raise HTTPException(404,'요청을 찾지 못했습니다.')
    except ValueError as exc:
        raise HTTPException(409,str(exc))


@app.post('/api/chat/tasks/{identity}/cancel')
def chat_cancel(identity: str, action: ChatTaskAction):
    try:
        return chat.cancel(identity, action.expected_attempt)
    except KeyError:
        raise HTTPException(404, '요청을 찾지 못했습니다.')
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@app.post('/api/chat/tasks/{identity}/retry')
def chat_retry(identity: str, action: ChatTaskAction):
    try:
        return chat.retry(identity, action.expected_attempt)
    except KeyError:
        raise HTTPException(404, '요청을 찾지 못했습니다.')
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@app.on_event('startup')
def start_subtitle_translations():
    from worker.script_delivery_status import start as start_delivery_status
    app.state.delivery_status_stop = start_delivery_status(store, jobs.root)
    from worker.script_delivery_supervisor import start as start_delivery_supervisor
    app.state.delivery_supervisor_stop = start_delivery_supervisor(jobs.root, ROOT, jobs.worker_id)
    from worker.codex_subtitle_translation import start_translation_loop
    app.state.subtitle_translation_stop = start_translation_loop(jobs)
    from worker.script_preparation import start_preparation_loop
    app.state.preparation_stop = start_preparation_loop(jobs)
    from worker.script_web_bridge import start as start_web_bridge
    app.state.web_bridge_stop = start_web_bridge(store, jobs.worker_id, ORIGIN, TOKEN)
    from worker.wuxia_scene_review_queue import start_review_loop
    app.state.scene_image_review_stop = start_review_loop(jobs)
    from worker.scene_video_prompt_worker import start_prompt_loop
    app.state.scene_video_prompt_stop = start_prompt_loop(jobs)


@app.on_event('shutdown')
def stop_subtitle_translations():
    app.state.delivery_status_stop.set()
    app.state.delivery_supervisor_stop.set()
    app.state.subtitle_translation_stop.set()
    app.state.preparation_stop.set()
    app.state.web_bridge_stop.set()
    app.state.scene_image_review_stop.set()
    app.state.scene_video_prompt_stop.set()


@app.middleware('http')
async def local_boundary(request: Request, call_next):
    if request.headers.get('host') != f'127.0.0.1:{PORT}':
        return JSONResponse({'error': 'Loopback host required'}, status_code=403)
    # The web app may open only the chat landing page as a top-level popup.
    chat_navigation = (request.method == 'GET' and request.url.path == '/chat'
                       and request.headers.get('sec-fetch-mode') == 'navigate'
                       and request.headers.get('sec-fetch-dest') == 'document')
    if request.headers.get('sec-fetch-site') == 'cross-site' and not chat_navigation:
        return JSONResponse({'error': 'Cross-site request denied'}, status_code=403)
    origin = request.headers.get('origin')
    if origin and origin != ORIGIN:
        return JSONResponse({'error': 'Origin denied'}, status_code=403)
    media_file = (request.method == 'GET' and re.fullmatch(r'/api/jobs/[a-f0-9]{32}/sermon-media', request.url.path)
                  and secrets.compare_digest(request.query_params.get('token', ''), TOKEN))
    prepared_media = (request.method in ('GET','PUT') and ('/assets/file' in request.url.path or request.url.path=='/api/std/assets/gcs-file' or request.url.path.startswith('/api/local/uploads/') or '/artwork/file/' in request.url.path or request.url.path.startswith('/api/manual-reference-images/')) and secrets.compare_digest(request.query_params.get('local_token',''),TOKEN))
    chat_media = (request.method == 'GET' and re.fullmatch(r'/api/chat/tasks/[a-zA-Z0-9-]{1,80}/media', request.url.path)
                  and secrets.compare_digest(request.query_params.get('local_token',''),TOKEN))
    if request.url.path.startswith('/api/') and not prepared_media and not media_file and not chat_media and not secrets.compare_digest(request.headers.get('x-codex-local', ''), TOKEN):
        return JSONResponse({'error': '로컬 화면을 새로고침하세요.'}, status_code=401)
    if request.url.path.startswith('/api/ae-highlight'):
        return JSONResponse({'error':'AE 실행·출력 검수는 제출 후 통합워커에서 담당합니다.'}, status_code=410)
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    return response


@app.get('/')
def index():
    return HTMLResponse((ASSETS / 'index.html').read_text(encoding='utf-8').replace('__LOCAL_TOKEN__', TOKEN))


@app.get('/chat')
def chat_popup():
    return HTMLResponse((ASSETS / 'chat-popup.html').read_text(encoding='utf-8').replace('__LOCAL_TOKEN__', TOKEN))


@app.get('/assets/{name}')
def asset(name: str):
    if name not in ('chat-popup.js', 'chat-popup.css', 'app.js', 'style.css', 'grounded.js', 'topics.js', 'management.js', 'refresh.js', 'submissions.js', 'guidelines.js', 'settings.js', 'settings-review.js', 'settings-review.css', 'manual-stages.js', 'modern_japan_watercolor.json'):
        raise HTTPException(404)
    return FileResponse(ASSETS / name)


SCRIPT_SETTING_FIELDS = frozenset(('category', 'category_id', 'duration_minutes', 'language',
    'chapter_minutes',
    'setting_country', 'era_region', 'image_style', 'script_style', 'production_mode',
    'direction_profile', 'parallax_mode', 'image_layer_mode', 'image_layer_scene_start', 'image_layer_scene_end',
    'character_state_count', 'character_state_scene_start', 'character_state_scene_end', 'required_video_scene_count', 'generate_bgm_prompt', 'notes', 'concentrated_scene_effects',
    'generation_defaults_profile', 'generate_publish_package', 'reuse_check_policy'))
SCRIPT_SETTINGS_KEY = 'codex_script_defaults_' + WORKER_ID


def validate_script_category(category, category_id):
    """Verify registered IDs against their actual names before reserving work."""
    category_id = str(category_id or '').strip()
    if not category_id:
        return  # An explicitly custom category has no registered ID.
    if not category_id.isdigit() or int(category_id) < 1:
        raise ValueError('카테고리 ID가 올바르지 않습니다. 카테고리를 다시 선택해 주세요.')
    try:
        rows, _ = db_read('categories', select='id,name', id='eq.' + str(int(category_id)), limit=2)
    except Exception as exc:
        raise StoreUnavailable('카테고리를 확인할 수 없습니다. 연결을 확인한 뒤 다시 시도해 주세요.') from exc
    if len(rows) != 1:
        raise ValueError('선택한 카테고리를 찾을 수 없습니다. 카테고리를 다시 선택해 주세요.')
    actual = str(rows[0].get('name') or '').strip()
    if str(category or '').strip() != actual:
        raise ValueError(f'카테고리 이름과 ID가 일치하지 않습니다. 선택한 ID는 "{actual}"입니다. 카테고리를 다시 선택해 주세요.')


def normalize_script_settings(value):
    # global_settings.value is text on existing installations; PostgREST can
    # return the stored JSON document as a string rather than an object.
    if isinstance(value, str):
        value = json.loads(value)
    if not isinstance(value, dict) or set(value) - SCRIPT_SETTING_FIELDS:
        raise ValueError('지원하지 않는 대본 설정입니다.')
    from worker.script_generation_defaults import DEFAULTS
    parsed = StartRequest(mode='new', title='기본 설정', **{**DEFAULTS, **value})
    return parsed.model_dump(include=SCRIPT_SETTING_FIELDS)


def load_script_settings():
    rows, _ = store.request('GET', 'global_settings', params={'select': 'value', 'key': 'eq.' + SCRIPT_SETTINGS_KEY, 'limit': '1'})
    value = (rows[0].get('value') or {}) if rows else {
        'category':'옛날이야기', 'category_id':'2', 'setting_country':'한국'}
    if isinstance(value, str):
        value = json.loads(value)
    value = dict(value)
    settings_version = value.pop('_scene_defaults_version', 0)
    # Migrate the former implicit 18-video default only when no layer range
    # was saved. Explicitly configured ranges and other modes remain intact.
    if (not settings_version and value.get('production_mode', 'standard') == 'standard'
            and value.get('parallax_mode', 'selective') == 'selective'
            and value.get('image_layer_mode', 'hybrid') == 'hybrid'
            and not value.get('character_state_count')
            and value.get('image_layer_scene_start') is None
            and value.get('image_layer_scene_end') is None):
        value.update(image_layer_scene_start=19, image_layer_scene_end=50)
        if value.get('required_video_scene_count', 18) == 18:
            value['required_video_scene_count'] = 0
    return normalize_script_settings(value)


@app.get('/api/script-settings')
def script_settings_get():
    try:
        return {'settings': load_script_settings()}
    except (ValueError, StoreUnavailable) as exc:
        raise HTTPException(503, str(exc))


@app.post('/api/script-settings')
def script_settings_save(value: dict):
    try:
        settings = normalize_script_settings(value)
        validate_script_category(settings.get('category'), settings.get('category_id'))
        store.request('POST', 'global_settings', params={'on_conflict': 'key'},
            body={'key': SCRIPT_SETTINGS_KEY, 'value': {**settings, '_scene_defaults_version': 1}, 'updated_at': datetime.now(timezone.utc).isoformat()},
            prefer='resolution=merge-duplicates,return=representation')
        return {'settings': settings}
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(503, str(exc))


@app.get('/health')
def health():
    from worker.generation_validation import PROFILE
    return {'service': 'codex-local-console', 'port': PORT, 'legacy_dashboard': False,
            'shorts_production_version': 1,
            'generation_validation_profile': PROFILE,
            'effect_scope_version': 1,
            'script_web_delivery_version': 1,
            'scene_image_review_version': 1,
            'scene_image_review_running': bool(getattr(app.state, 'scene_image_review_stop', None)) and not app.state.scene_image_review_stop.is_set(),
            'wuxia_mouth_automation': 'wuxia_mouth_auto/v1',
            'documentary_evidence_profile': 'japanese_documentary_evidence/v1'}


class MouthPolicySettings(BaseModel):
    enabled: bool = True
    start_scene: int = Field(default=19, ge=1, le=10000)
    max_dialogue_scenes: int = Field(default=10, ge=0, le=1000)


@app.get('/api/mouth-policy')
def mouth_policy_get():
    from mouth_work_policy import load_policy
    return load_policy()


@app.post('/api/mouth-policy')
def mouth_policy_save(value: MouthPolicySettings):
    from mouth_work_policy import SETTINGS, normalize
    policy = normalize(value.model_dump())
    write_json(SETTINGS, policy)
    return policy


class GuidelineProposal(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    issue: str = Field(min_length=1, max_length=4000)
    instruction: str = Field(min_length=1, max_length=4000)
    category: str = Field(default='', max_length=80)
    language: str = Field(default='', max_length=8)
    source_job_id: str = Field(default='', max_length=32)


class GuidelineReview(BaseModel):
    action: Literal['approve','reject','retire']
    note: str = Field(default='', max_length=1000)


@app.get('/api/script-guidelines')
def guidelines_list():
    from worker.script_guidelines import list_guidelines
    try:
        return list_guidelines(store)
    except StoreUnavailable as exc:
        raise HTTPException(503, str(exc))


@app.post('/api/script-guidelines')
def guideline_propose(request: GuidelineProposal):
    from worker.script_guidelines import propose
    try:
        return propose(store, request.model_dump())
    except (ValueError, StoreUnavailable) as exc:
        raise HTTPException(400, str(exc))


@app.post('/api/script-guidelines/{identity}/review')
def guideline_review(identity: str, request: GuidelineReview):
    from worker.script_guidelines import review
    try:
        return review(store, identity, request.action, request.note)
    except (ValueError, StoreUnavailable) as exc:
        raise HTTPException(400, str(exc))


@app.post('/api/script-guidelines/{identity}/notion-sync')
def guideline_notion_sync(identity: str):
    from worker.script_guidelines import sync_notion
    try:
        return sync_notion(store, identity)
    except Exception:
        raise HTTPException(502, 'Notion 동기화 실패. Database 지침은 유지됩니다. Notion 연결 설정을 확인하세요.')


@app.get('/api/status')
def status():
    cloud_summary = None
    storage_error = ''
    try:
        jobs.connect()
        if jobs.store:
            cloud_summary = jobs.store.stats()
    except StoreUnavailable as exc:
        storage_error = str(exc)
    return {'jobs': jobs.listing(), 'codex_installed': bool(shutil.which(os.environ.get('CODEX_EXECUTABLE', 'codex'))),
            'script_model': 'gpt-6.1-sol', 'output': str(OUT), 'server': '대본 전용 워커 · Database 저장',
            'cloud_summary': cloud_summary, 'worker_id': jobs.worker_id, 'local_busy': jobs.busy(), 'producer_inflight_ids': sorted(jobs.inflight),
            'storage': {'connected': jobs.cloud_ready and not storage_error, 'error': storage_error or jobs.cloud_error,
                        'checked_at': (cloud_summary or {}).get('checked_at'),
                        'pending': sum(r.get('sync_status') == 'pending' for r in jobs.rows.values())},
            'login_status': '미확인 — CLI 설치 확인은 로그인/실행 성공을 보장하지 않습니다.'}


@app.get('/api/ae-highlight/status')
def ae_highlight_status(limit: int = 20):
    return ae_console_status(limit)


@app.post('/api/ae-highlight/start')
def ae_highlight_start():
    try:
        return start_ae_worker_process()
    except Exception as exc:
        raise HTTPException(502, f'AE 워커 시작 실패: {exc}')


@app.post('/api/ae-highlight/stop')
def ae_highlight_stop():
    try:
        from shutdown_flag import request_shutdown
        request_shutdown(AE_WORKER_ROLE)
        return {'success': True, 'status': 'shutdown_requested'}
    except Exception as exc:
        raise HTTPException(502, f'AE 워커 중지 요청 실패: {exc}')


class AeSceneReviewRequest(BaseModel):
    source_type: Literal['project', 'topic']
    identity: str
    scene_number: int = Field(ge=1)
    decision: Literal['approved', 'rejected']
    reviewer: str = Field(min_length=1, max_length=120)
    note: str = Field(min_length=1, max_length=1000)
    render_sha256: str


@app.get('/api/ae-highlight/review-media/{source_type}/{identity}/{scene_number}')
def ae_review_media(source_type: str, identity: str, scene_number: int):
    try:
        import worker_config
        from media_checkpoint import verified_local_mp4
        _, _, _, _, _, _, _, _, _, asset = ae_review_target(source_type, identity, scene_number)
        path = asset.get('review_local_path')
        if asset.get('status') not in ('review_pending', 'ready') or not verified_local_mp4(
                path, worker_config.TEMP_DIR / 'ae_highlight', 0.5):
            raise ValueError('Review media is unavailable')
        return FileResponse(path, media_type='video/mp4', filename=f'ae-scene-{scene_number:03d}.mp4',
                            content_disposition_type='inline')
    except ValueError as exc:
        raise HTTPException(404, str(exc))
    except Exception as exc:
        raise HTTPException(502, f'AE review media lookup failed: {exc}')


@app.post('/api/ae-highlight/review')
def review_ae_scene(request: AeSceneReviewRequest):
    try:
        import worker_config
        from manga_scene_review import apply_review
        ae, base_url, headers, _, _, _, _, structure, _, _ = ae_review_target(
            request.source_type, request.identity, request.scene_number)
        apply_review(structure, scene_number=request.scene_number, decision=request.decision,
                     reviewer=request.reviewer, note=request.note,
                     expected_sha256=request.render_sha256,
                     allowed_media_root=worker_config.TEMP_DIR / 'ae_highlight')
        result = ae._request('POST', f'{base_url}/rest/v1/rpc/air_update_ae_scene',
                             {**headers, 'Content-Type': 'application/json'}, json={
                                 'p_source_type': request.source_type,
                                 'p_identity': request.identity,
                                 'p_scene_number': request.scene_number,
                                 'p_operation': 'review',
                                 'p_plan_kind': 'effect',
                                 'p_expected_sha256': request.render_sha256,
                                 'p_review_decision': request.decision,
                                 'p_reviewer': request.reviewer,
                                 'p_note': request.note,
                             }).json()
        if not isinstance(result, dict) or not result.get('applied'):
            code = result.get('code') if isinstance(result, dict) else 'invalid_response'
            raise ValueError(f'AE review conflict ({code}); refresh the scene')
        return {'status': 'ready' if request.decision == 'approved' else 'needs_attention',
                'scene_number': request.scene_number, 'source_type': request.source_type,
                'identity': request.identity}
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except Exception as exc:
        raise HTTPException(502, f'AE visual review could not be saved: {exc}')


@app.get('/api/catalog')
def catalog(kind: str = 'topic', page: int = 0, q: str = ''):
    if kind not in ('topic', 'project') or page < 0 or page > 10000 or len(q) > 200:
        raise HTTPException(400)
    topic = kind == 'topic'
    params = {'select': 'id,topic,generated_title,category_id,status,assigned_employee_email,pregenerated_script,pregenerated_structure,progress_payload' if topic else
              'id,title,status,employee_email,topic_queue_id,submitted_at,project_payload,progress_payload',
              'order': 'id.desc' if topic else 'updated_at.desc', 'offset': page * 40, 'limit': 40}
    if q.strip():
        from worker.console_title_search import catalog_filter
        params['or'] = catalog_filter(q, kind, jobs.root)
    try:
        rows, total = db_read('topics_queue' if topic else 'std_projects', **params)
        return {'items': [summary(row, kind) for row in rows], 'total': total, 'page': page,
                'has_more': len(rows) == 40 if total is None else (page + 1) * 40 < total}
    except Exception:
        raise HTTPException(502, '목록을 읽지 못했습니다. DB 연결/설정을 확인하세요. 0건으로 처리하지 않습니다.')


class TitleDisplayItem(BaseModel):
    title: str = Field(max_length=2000)
    topic_id: str | int | None = None
    project_id: str | None = None


class TitleDisplayRequest(BaseModel):
    items: list[TitleDisplayItem] = Field(max_length=100)


@app.post('/api/title-display')
def title_display(request: TitleDisplayRequest):
    from worker.console_title_display import display_titles
    try:
        return display_titles([item.model_dump() for item in request.items], store, jobs)
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.get('/api/categories')
def categories():
    try:
        rows, _ = db_read('categories', select='id,name', order='id', limit=500)
        return {'items': rows}
    except Exception:
        raise HTTPException(502, '카테고리 조회 실패')


@app.get('/api/source/{kind}/{identity}')
def read_source(kind: str, identity: str):
    try:
        result = source(kind, identity)
        return {k: result[k] for k in ('kind', 'id', 'summary', 'script', 'fingerprint')}
    except Exception:
        raise HTTPException(400, '대상 대본 조회에 실패했습니다.')


@app.get('/api/docs/{name}')
def document(name: str):
    if name not in DOCS:
        raise HTTPException(404)
    return {'text': DOCS[name].read_text(encoding='utf-8')}


class SubmissionReview(BaseModel):
    action: Literal['approve', 'reject']
    note: str = Field(default='', max_length=1000)


@app.get('/api/web-topics')
def web_topics(state: str = 'pending'):
    from worker.web_topic_submissions import list_submissions
    try:
        return list_submissions(store, state)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.get('/api/web-topics/{identity}')
def web_topic(identity: str):
    from worker.web_topic_submissions import get_submission
    try:
        return get_submission(store, identity)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.post('/api/web-topics/{identity}/korean-review')
def web_topic_korean_review(identity: str):
    from worker.web_topic_submissions import get_submission
    from worker.topic_review_translation import request_review
    try:
        return request_review(get_submission(store, identity), jobs)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.post('/api/web-topics/{identity}/review')
def review_web_topic(identity: str, request: SubmissionReview):
    from worker.web_topic_submissions import get_submission, generation_request, review_submission
    try:
        with jobs.lock:
            row = get_submission(store, identity)
            if row['status'] != 'pending':
                raise ValueError('이미 검토된 토픽입니다.')
            if request.action == 'reject':
                if not request.note.strip():
                    raise ValueError('반려 사유를 입력하세요.')
                return review_submission(store, identity, 'rejected', request.note.strip())
            generation = StartRequest.model_validate(generation_request(row))
            validate_script_category(generation.category, generation.category_id)
            jobs.connect()
            if jobs.busy():
                raise ValueError('대본 작업이 실행 중입니다. 완료 후 승인하세요.')
            # Claim once before invoking any model; a second console cannot approve again.
            claimed = review_submission(store, identity, 'approved', request.note.strip())
            try:
                job = jobs.start(generation, None, identity=claimed['job_id'])
            except Exception:
                # Keep the durable claim on ambiguous failures. Never double-execute a paid job.
                raise HTTPException(502, '승인은 저장되었지만 실행을 확인하지 못했습니다. 승인됨 목록의 작업 상태와 작업 이력에서 확인하세요.')
            return {'id': job['id'], 'status': 'approved'}
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.post('/api/jobs')
def start(request: StartRequest):
    if request.mode not in ('new', 'repair', 'grounded', 'topics'):
        raise HTTPException(400, '모드를 선택하세요.')
    if request.mode == 'new' and not request.settings_confirmed:
        raise HTTPException(409, '대본 생성 전 각 설정을 확인하고 시작해 주세요.')
    snapshot = None
    references = None
    try:
        if request.mode == 'new':
            defaults = load_script_settings()
            request = StartRequest.model_validate({**defaults, **request.model_dump(exclude_unset=True)})
        if request.mode == 'repair':
            snapshot = source(request.kind, request.source_id)
            if not snapshot['script'] or not snapshot['structure'].get('scenes'):
                raise ValueError('대본 또는 장면 구조가 없어 자동 수정안을 만들 수 없습니다.')
        elif request.mode == 'topics':
            if not request.category.strip():
                raise ValueError('토픽 카테고리를 입력하세요.')
            references = load_sources(request.source_ids)
            request.title = request.title.strip() or references[0]['title'][:180] + ' · 토픽 구성'
        elif request.mode == 'grounded':
            if not request.title.strip() or not request.perspective.strip() or not request.passage.strip():
                raise ValueError('제목·본문 범위·해석 관점을 입력하세요.')
            references = load_sources(request.source_ids, sermon=request.grounded_type == 'sermon')
            if request.grounded_type == 'sermon' and not any(s['kind'] == 'scripture' for s in references):
                raise ValueError('설교에는 성경 원문 자료가 필요합니다.')
        elif not request.title.strip() or not request.category.strip():
            raise ValueError('신규 생성의 제목과 카테고리를 입력하세요.')
        return jobs.start(request, snapshot, references)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))
    except Exception:
        raise HTTPException(502, '작업 준비 실패. 원본은 변경되지 않았습니다.')


@app.get('/api/jobs/{identity}')
def detail(identity: str):
    try:
        bundle = jobs.load(identity)
    except ValueError:
        raise HTTPException(404, '작업을 찾지 못했습니다.')
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))
    return job_detail(bundle)


def job_detail(bundle):
    candidate = bundle.get('candidate') or {}
    snapshot = bundle.get('source') or {}
    job_row = dict(bundle['job'])
    from worker.story_chapters import progress as story_progress
    chapter_progress = story_progress(jobs.root / job_row['id']) if re.fullmatch(r'[a-f0-9]{32}', job_row['id']) else None
    from worker.content_language import resolve_setting
    content_setting = candidate.get('content_setting') or job_row.get('content_setting')
    if not content_setting and (job_row.get('language') or job_row.get('setting_country')):
        content_setting = resolve_setting(job_row)
    image_stage_info = {
        'status': 'pending_downstream',
        'label': '배경 설정 저장 완료 (실제 이미지 생성은 후속 단계에서 적용)',
        'summary': content_setting.get('summary_label') if content_setting else '',
    }
    return {'job': job_row, 'story_progress': chapter_progress, 'script': candidate.get('action_script') or candidate.get('script', ''),
            'content_setting': content_setting, 'image_stage_info': image_stage_info,
            'sfx_summary': {'status': (candidate.get('sfx_plan') or {}).get('status', 'not_run'),
                            'count': len(candidate.get('sfx_cues') or []),
                            'review_count': sum(bool(c.get('needs_review')) for c in candidate.get('sfx_cues') or [])},
            'original': snapshot.get('script', ''), 'remaining': candidate.get('remaining', []),
            'citations': candidate.get('sections', []) if candidate.get('source_manifest') else [],
            'sources': candidate.get('source_manifest', []), 'grounding_report': candidate.get('grounding_report'),
            'topics': candidate.get('topics', []), 'source_analysis': candidate.get('source_analysis'),
            'result_data': candidate, 'result_origin': '전용 워커에 저장된 작업 결과',
            'media': media_summary(candidate),
            'source_link': {'kind': job_row.get('kind'), 'id': job_row.get('source_id')}
                           if job_row.get('source_id') else None}


@app.get('/api/history')
def history(page: int = 0, origin: Literal['all', 'dedicated', 'legacy'] = 'all',
            q: str = '', state: str = 'all'):
    if page < 0 or page > 10000 or len(q) > 200 or state not in (
            'all', 'queued', 'pending', 'running', 'rendering', 'failed', 'interrupted',
            'completed', 'awaiting_approval', 'approved_pending_repair', 'canceled'):
        raise HTTPException(400, '조회 조건을 확인하세요.')
    try:
        return store.history(page, origin, q, state, translation_root=jobs.root)
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.get('/api/history/legacy/{identity}')
def legacy_detail(identity: str):
    try:
        row = store.legacy(identity)
        payload = object_value(row.get('payload'))
        candidate = object_value(row.get('result_payload'))
        topic_id = str(payload.get('topic_queue_id') or '')
        project_id = str(payload.get('project_id') or '')
        link = {'kind': 'topic', 'id': topic_id} if topic_id.isdigit() else (
            {'kind': 'project', 'id': project_id} if project_id else None)
        result_origin = '기존 작업에 저장된 결과 스냅샷'
        script = candidate.get('script') or ''
        if not script and link:
            try:
                current = source(link['kind'], link['id'])
                script = current['script']
                result_origin = '연결된 대본의 현재 저장본 · 이 작업 당시의 결과 스냅샷이 아닙니다'
            except (ValueError, requests.RequestException, RuntimeError):
                result_origin = '작업 결과 대본 없음 · 연결된 현재 대본도 조회할 수 없습니다'
        elif not script:
            result_origin = '작업에 저장된 대본 없음 · 아래 결과 데이터 확인'
        job = {'id': row['id'], 'origin': 'legacy', 'mode': row['job_type'],
               'title': payload.get('upload_title') or payload.get('topic') or payload.get('title') or row['job_type'],
               'status': row['status'], 'stage': row.get('message') or row.get('worker_status') or '',
               'error': row.get('error_message') or ''}
        result = job_detail({'job': job, 'candidate': candidate})
        result.update(script=script, result_origin=result_origin, source_link=link)
        media_row = {'origin': 'legacy', 'id': identity, 'title': job['title'], 'job_type': row['job_type'],
                     'source_kind': link['kind'] if link else '', 'source_id': link['id'] if link else ''}
        store.enrich_media([media_row])
        result['media'] = media_row['media']
        result['job']['title'] = media_row['title']
        return result
    except ValueError:
        raise HTTPException(404, '기존 작업을 찾지 못했습니다.')
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.post('/api/jobs/{identity}/sync')
def sync_job(identity: str):
    try:
        bundle = jobs.load(identity)
        if bundle['job'].get('sync_status') == 'pending':
            jobs.sync(identity, required=True)
        return {'status': 'synced'}
    except ValueError:
        raise HTTPException(404, '작업을 찾지 못했습니다.')
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))


@app.post('/api/jobs/{identity}/retry')
def retry_job(identity: str):
    try:
        bundle = jobs.load(identity)
        if bundle['job']['status'] not in ('failed', 'interrupted'):
            raise ValueError('실패하거나 중단된 작업만 재실행할 수 있습니다.')
        request = StartRequest(**bundle['request'])
        snapshot = bundle['source'] or None
        if request.mode == 'repair':
            current = source(request.kind, request.source_id)
            if not snapshot or snapshot['fingerprint'] != current['fingerprint']:
                raise ValueError('원본이 변경됐습니다. 대본 보관함에서 새 수정 작업을 시작하세요.')
        from worker.story_chapters import applies as long_story
        if (request.mode == 'grounded' and request.grounded_type == 'sermon') or long_story(request.model_dump()):
            # Resume in the SAME directory: chapter files and fingerprints stay intact.
            return jobs.start(request, snapshot, bundle['references'], retry_of=identity, identity=identity)
        return jobs.start(request, snapshot, bundle['references'], retry_of=identity)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))
    except Exception:
        raise HTTPException(502, '재실행 준비에 실패했습니다. 원본과 연결 상태를 확인하세요.')


class YouTubeRequest(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


@app.post('/api/youtube-transcript')
def youtube_transcript(request: YouTubeRequest):
    from worker.youtube_transcript import extract_transcript
    try:
        return extract_transcript(request.url)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(502, str(exc))


@app.get('/api/references')
def references(q: str = '', translation: str = '', book: str = '', chapter: int | None = None, verse: int | None = None):
    from worker.bible_library import BibleLibrary
    library = BibleLibrary(OUT / 'sources')
    try:
        return library.search(q, translation, book, chapter, verse)
    finally:
        library.close()


@app.post('/api/references')
def add_reference(request: SourceRequest):
    from worker.grounded_script import validate_source
    try:
        row = validate_source(request.model_dump())
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    row.update(id=uuid.uuid4().hex, created_at=time.time())
    write_json(OUT / 'sources' / (row['id'] + '.json'), row)
    from worker.bible_library import BibleLibrary
    library = BibleLibrary(OUT / 'sources')
    try:
        library.put(row)
    finally:
        library.close()
    return {'id':row['id'], 'title':row['title'], 'sha256':row['sha256']}


@app.get('/api/references/{identity}')
def reference(identity: str):
    try:
        return load_sources([identity])[0]
    except ValueError as exc:
        raise HTTPException(404, str(exc))


class BibleImportRequest(BaseModel):
    translation: str = Field(min_length=1, max_length=100)
    permission_notes: str = Field(min_length=1, max_length=500)
    verses: list[dict] = Field(min_length=1, max_length=2000)


@app.post('/api/bible/import')
def import_bible(request: BibleImportRequest):
    """Structured, exact verse library. No scraping or silently substituted translation."""
    try:
        prepared = []
        for verse in request.verses:
            item = SourceRequest(title=f"{verse.get('book', '')} {verse.get('chapter', '')}:{verse.get('verse', '')}",
                kind='scripture', book=verse.get('book'), chapter=verse.get('chapter'),
                verse_start=verse.get('verse'), verse_end=verse.get('verse'), text=verse.get('text'),
                translation=request.translation, permission_notes=request.permission_notes,
                locator=f"{verse.get('book', '')} {verse.get('chapter', '')}:{verse.get('verse', '')}")
            from worker.grounded_script import validate_source
            row = validate_source(item.model_dump())
            # Same exact verse/translation/conditions import is idempotent; revisions get separate IDs.
            row['id'] = digest(row)[:32]
            prepared.append(row)
        if len({(r['book'], r['chapter'], r['verse_start']) for r in prepared}) != len(prepared):
            raise ValueError('동일 번역본·장절이 중복되었습니다.')
        for row in prepared:
            path = OUT / 'sources' / (row['id'] + '.json')
            if not path.exists():
                write_json(path, {**row, 'created_at': time.time()})
        from worker.bible_library import BibleLibrary
        library = BibleLibrary(OUT / 'sources')
        try:
            for row in prepared:
                library.put(json.loads((OUT / 'sources' / (row['id'] + '.json')).read_text(encoding='utf-8')), commit=False)
            library.db.commit()
        finally:
            library.close()
        return {'count': len(prepared), 'source_ids': [r['id'] for r in prepared]}
    except ValueError as exc:
        raise HTTPException(400, str(exc))


class SermonMediaRequest(BaseModel):
    voice_id: str = Field(default='', max_length=100, pattern=r'^[A-Za-z0-9_-]*$')


@app.post('/api/jobs/{identity}/sermon-media')
def resume_sermon_media(identity: str, request: SermonMediaRequest):
    raise HTTPException(410, '대본 승인은 영상 제출이 아닙니다. 유저웹에서 제출한 뒤 통합워커에서 설교 제작을 요청하세요.')


@app.get('/api/jobs/{identity}/sermon-media')
def sermon_media_file(identity: str, chapter: int | None = None, image: str = ''):
    try:
        bundle = jobs.load(identity)
        if not bundle['candidate'].get('sermon_plan'):
            raise ValueError('설교 작업이 아닙니다.')
        root = jobs.root / identity / 'sermon-media'
        if image:
            if not re.fullmatch(r'ch[0-9]{3}-s[0-9]{4}', image):
                raise ValueError('잘못된 설교 화면 번호입니다.')
            name = image + '.png'
        elif chapter is not None:
            if not 1 <= chapter <= len(bundle['candidate']['sermon_plan']['chapters']):
                raise ValueError('잘못된 설교 장 번호입니다.')
            name = f'chapter-{chapter:03d}.mp4'
        else:
            name = 'sermon-final.mp4'
        path = root / name
        if not path.is_file():
            raise ValueError('제작 완료된 파일이 없습니다.')
        return FileResponse(path, media_type='image/png' if image else 'video/mp4', filename=name)
    except ValueError as exc:
        raise HTTPException(404, str(exc))


@app.post('/api/jobs/{identity}/approve')
def approve(identity: str, request: ApproveRequest):
    try:
        item = jobs.load(identity)['job']
        current = source(item['kind'], item['source_id']) if item['mode'] == 'repair' else None
        jobs.approve(identity, request.candidate_hash, current)
        bundle = jobs.load(identity)
        return {'status': 'approved_pending_repair', 'published': False}
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    except StoreUnavailable as exc:
        raise HTTPException(502, str(exc))
    except Exception:
        raise HTTPException(502, '원본 재확인 실패. 승인하거나 덮어쓰지 않았습니다.')


from worker.script_manual_workflow import register as register_manual_routes
register_manual_routes(app,jobs,TOKEN)

from worker.script_web_incremental import register as register_incremental_delivery
register_incremental_delivery(app,jobs)

from worker.script_artwork_collection import register as register_artwork_routes
register_artwork_routes(app,jobs)

from worker.script_preparation_api import register as register_preparation_routes
register_preparation_routes(app,TOKEN)


if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='127.0.0.1', port=PORT, access_log=False)
