"""Read-only question context in the request's cancellable owned process tree."""
import json
import sys
from pathlib import Path


def main():
    from worker.codex_chat_knowledge import collect_context
    from worker.script_worker_store import ScriptStore
    payload=json.load(sys.stdin)
    print(json.dumps({'type':'context.started'}),flush=True)
    bundle=collect_context(ScriptStore(),payload['record'],Path(payload['workspace']))
    print(json.dumps({'type':'context.ready','bundle':bundle},ensure_ascii=False),flush=True)


if __name__=='__main__':main()
