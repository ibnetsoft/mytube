"""Build a source-only worker archive without credentials or project assets."""
from pathlib import Path
import argparse
import zipfile
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {'.py', '.js', '.html', '.css', '.txt'}

def files(root=ROOT):
    for directory in ['worker', 'services', 'utils']:
        base = root / directory
        if not base.exists():
            continue
        for path in sorted(base.rglob('*')):
            excluded = {'__pycache__', 'node_modules', '.venv', 'fixture', 'output', 'config', 'cache', 'logs', 'state'}
            if not path.is_file() or excluded.intersection(path.relative_to(base).parts):
                continue
            if path.suffix in ALLOWED:
                yield path
    for path in sorted((root / 'docs' / 'wuxia-props').rglob('*')):
        if path.is_file() and path.suffix in {'.md', '.json', '.png'}:
            yield path
    for name in ['config.py', 'db.py', 'database.py', 'remote_drive_worker.py',
                 'worker/connection.env.example', 'docs/리페어프로세스.md',
                 'docs/신규생성프로세스.md', 'docs/worker-installation.md',
                 'docs/SCRIPT_WORKER_PRODUCTION_GUIDE.md', 'docs/SCRIPT_WORKER_WEB_DELIVERY.md', 'docs/JAPANESE_CATEGORY_SCRIPT_GUIDE.md',
                 'docs/current-affairs-production-defaults.md', 'docs/japanese-historical-documentary.md',
                 'docs/JAPANESE_DOMESTIC_DRAMA.md', 'docs/CURRENT_VIDEO_PRODUCTION_WORKFLOW.md',
                 'docs/wuxia-generation-rules.json', 'docs/WUXIA_GENERATION_GATE.md',
                 'docs/wuxia-webtoon-production-defaults.md', 'docs/WUXIA_TRANSITIONS.md', 'docs/WUXIA_SERIES_PLAN_03_50.md', 'docs/WUXIA_SERIES_DELIVERY.md', 'docs/wuxia-props/PROP_BIBLE.md',
                 'docs/WUXIA_AE_PRODUCTION_PLAYBOOK.md', 'docs/WUXIA_EP02_FINAL_RENDER_RECORD.md',
                 'docs/pawnshop-series/SERIES_BIBLE_AND_TOPICS_2026-11-01.md',
                 'auth-web/public/fonts/NotoSansKR-Bold.ttf', 'auth-web/public/fonts/DoHyeon-Regular.ttf',
                 'auth-web/public/fonts/BlackHanSans-Regular.ttf', 'scripts/install_script_worker.ps1','scripts/start_flow_video_worker.ps1','docs/FLOW_SCENE_VIDEO_WORKFLOW.md',
                 'auth-web/public/fonts/Noto-Sans-LICENSE.txt',
                 'auth-web/public/fonts/licenses/dohyeon-OFL.txt', 'auth-web/public/fonts/licenses/blackhansans-OFL.txt',
                 'docs/DIRECTING_GUIDELINES.md','docs/DIRECTING_FEEDBACK.md','docs/SCENE_COMPLETION_DIRECTING_GUIDE.md','docs/SCENE_SOUND_DIRECTING_GUIDE.md','docs/VIDEO_TOON_PRODUCTION.md',
                 'auth-web/lib/japaneseDomesticDramaStyle.json',
                 'auth-web/lib/shortsResourceCatalog.json',
                 'auth-web/lib/japaneseHistoricalDocumentaryStyle.json', 'auth-web/lib/japaneseFolktaleStyle.json', 'worker/codex_console/modern_japan_watercolor.json']:
        path = root / name
        if path.is_file():
            yield path
    for path in sorted((root / 'resources/shorts/viral-toolkit').rglob('*')):
        if path.is_file() and path.suffix in {'.md', '.json', '.pdf'} and '__MACOSX' not in path.parts and not path.name.startswith('.'):
            yield path

def build(target, root=ROOT):
    target.parent.mkdir(parents=True, exist_ok=True)
    paths = sorted(set(files(root)))
    manifest = {path.relative_to(root).as_posix(): hashlib.sha256(path.read_bytes()).hexdigest() for path in paths}
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as bundle:
        for path in paths:
            bundle.write(path, path.relative_to(root).as_posix())
        bundle.writestr('bundle-manifest.json', json.dumps({'role': 'script', 'files': manifest}, indent=2))
    return len(paths)

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', default=str(ROOT / 'output/worker-distribution/AIR-script-worker.zip'))
    args = parser.parse_args()
    target = Path(args.output).resolve()
    print(f'Created {target}: {build(target)} source files; no environment or user asset files')
