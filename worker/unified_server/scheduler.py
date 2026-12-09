"""Bounded admission; no shared current-user/project/executor state."""
from dataclasses import dataclass
import hashlib
import threading
import time

RESOURCES = ('chat', 'script', 'generation', 'ae', 'air_motion', 'io')
DEFAULT_LIMITS = {'chat': 2, 'script': 2, 'generation': 2, 'ae': 1, 'air_motion': 1, 'io': 2}


def tenant_key(owner):
    if not isinstance(owner, str) or not owner.strip(): raise ValueError('Authenticated owner is required')
    return hashlib.sha256(owner.strip().lower().encode()).hexdigest()


@dataclass(frozen=True)
class Ticket:
    id: str
    owner: str
    resource: str
    project: str | None = None
    attempt: int = 1
    attempt_id: str = ''

    def __post_init__(self):
        tenant_key(self.owner)
        if not self.id or self.resource not in RESOURCES or self.attempt < 1: raise ValueError('Invalid execution binding')

    @property
    def key(self): return self.id + ':' + str(self.attempt)


class Admission:
    def __init__(self, total=4, per_owner=1, limits=None):
        self.total, self.per_owner = total, per_owner
        self.limits = {**DEFAULT_LIMITS, **(limits or {})}
        if not 1 <= total <= 16 or not 1 <= per_owner <= 2: raise ValueError('Invalid concurrency limits')
        if self.limits['ae'] != 1 or any(type(n) is not int or not 1 <= n <= 16 for n in self.limits.values()):
            raise ValueError('AE is exclusive; other resource limits must be bounded')
        self.active = {}; self.lock = threading.RLock(); self.paused = False

    def available(self):
        with self.lock:
            if self.paused or len(self.active) >= self.total: return []
            return [r for r in RESOURCES if sum(x.resource == r for x in self.active.values()) < self.limits[r]]

    def reserve(self, ticket):
        with self.lock:
            if ticket.key in self.active or ticket.resource not in self.available(): return False
            if sum(tenant_key(x.owner) == tenant_key(ticket.owner) for x in self.active.values()) >= self.per_owner: return False
            if ticket.project and any(x.project == ticket.project for x in self.active.values()): return False
            self.active[ticket.key] = ticket; return True

    def release(self, ticket):
        with self.lock:
            if self.active.get(ticket.key) == ticket: self.active.pop(ticket.key)

    def snapshot(self):
        with self.lock:
            return {'max_parallel': self.total, 'per_user': self.per_owner, 'limits': dict(self.limits),
                    'active': len(self.active), 'available': self.available(), 'paused': self.paused}
