import threading
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock
import pytest
from worker.script_worker_store import ScriptStore, StoreUnavailable


def test_history_reuses_read_and_does_not_share_mutable_rows():
    store = ScriptStore()
    store._read_history = Mock(return_value={'items': [{'id': 'one'}], 'total': 1})
    first = store.history()
    first['items'].clear()
    second = store.history()
    assert len(second['items']) == 1 and second['cached'] is True
    assert first['checked_at'] == second['checked_at']
    assert store._read_history.call_count == 1
    store.invalidate_history()
    store.history()
    assert store._read_history.call_count == 2


def test_concurrent_same_history_is_one_database_read():
    store = ScriptStore()
    entered, release = threading.Event(), threading.Event()
    def read(*args):
        entered.set()
        assert release.wait(2)
        return {'items': [], 'total': 0}
    store._read_history = Mock(side_effect=read)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(store.history)
        assert entered.wait(1)
        second = pool.submit(store.history)
        release.set()
        assert first.result()['total'] == second.result()['total'] == 0
    assert store._read_history.call_count == 1


def test_expired_or_invalidated_history_failure_remains_failure():
    store = ScriptStore()
    store._read_history = Mock(return_value={'items': [], 'total': 0})
    store.history()
    store.invalidate_history()
    store._read_history.side_effect = StoreUnavailable('actual Database read failure')
    with pytest.raises(StoreUnavailable):
        store.history()
    assert not store._history_inflight


def test_save_invalidates_the_history_snapshot():
    store = ScriptStore()
    store._read_history = Mock(return_value={'items': [], 'total': 0})
    store.history()
    store.request = Mock(return_value=(7, None))
    store.save({'job': {'id': 'a' * 32, 'title': 'draft', 'mode': 'new', 'status': 'awaiting_approval', 'created_at': 1, 'updated_at': 1}, 'candidate': {}})
    assert store.history()['cached'] is False
    assert store._read_history.call_count == 2
