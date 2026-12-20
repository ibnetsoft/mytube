"""Interactive-user entry point; never a SYSTEM/headless browser service."""
from __future__ import annotations
import argparse,os,sys
from pathlib import Path

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parents[1])
    parser.add_argument('--env-file',type=Path)
    parser.add_argument('--once',action='store_true')
    parser.add_argument('--apparel-only',action='store_true')
    args=parser.parse_args()
    os.environ['AIRWORKER_PROJECT_ROOT']=str(args.project_root.resolve())
    if args.env_file:os.environ['AIR_WORKER_ENV_FILE']=str(args.env_file.resolve())
    from worker.scene_video_prompt_worker import main as consume
    sys.argv=['flow-worker','--provider','flow','--script-root',str(args.project_root.resolve()),
        *(['--apparel-only'] if args.apparel_only else []),*([] if args.once else ['--loop'])]
    consume()

if __name__=='__main__':main()
