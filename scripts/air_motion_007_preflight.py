"""Read-only source/asset preflight; write evidence only under this checkout/output.

This tool never approves sources, calls a generator, submits a queue job, or
converts an existing AE preview into a native-render success.
"""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
MAIN = Path("C:/Projects/에어스튜디오/LongformGenerator")
BASE = "f377acca357f17f9f29ea7d0a94f834477c027ed"


def sha(path):
    h = hashlib.sha256()
    with Path(path).open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def git(*args, cwd=ROOT):
    return subprocess.check_output(["git", *args], cwd=cwd)


def save(path, value):
    with path.open("x", encoding="utf-8") as target:
        json.dump(value, target, ensure_ascii=False, indent=2)


def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--triage-tests", action="store_true")
    args = parser.parse_args()
    out = args.output.resolve()
    if not out.is_relative_to((ROOT / "output").resolve()):
        raise ValueError("Evidence must stay under the task checkout/output")
    out.mkdir(parents=True, exist_ok=False)
    original_main = {
        "head": git("rev-parse", "HEAD", cwd=MAIN).decode().strip(),
        "status_sha256": hashlib.sha256(git("status", "--porcelain=v1", "-z", cwd=MAIN)).hexdigest(),
    }
    scans = []
    for folder in [MAIN / "output", MAIN / "_dev", Path("D:/AIRStudio/LongformGenerator"),
                   Path("D:/AIRStudio/AIRWorker/output"), Path("D:/AIRStudio/AIRWorker/temp"),
                   Path("D:/AIRStudio/motion-render-media"), Path("D:/AIRStudio/wuxia-source-cache")]:
        if not folder.is_dir():
            scans.append({"root": str(folder), "exists": False})
            continue
        result = subprocess.run(
            ["rg", "--files", str(folder), "-g", "*.json", "-g", "*.png", "-g", "*.jpg",
             "-g", "*.psd", "-g", "*.wav", "-g", "*.mp3", "-g", "!**/node_modules/**"],
            capture_output=True, text=True, encoding="utf-8", check=False,
        )
        if result.returncode not in (0, 1):
            raise RuntimeError(f"Asset inventory failed: {folder}: {result.stderr}")
        names = result.stdout.splitlines()
        terms = ("children", "child", "kids", "cartoon", "어린", "동화", "만화", "comic-book")
        candidates = [name for name in names if any(term in name.lower() for term in terms)]
        scans.append({"root": str(folder), "exists": True, "file_count": len(names),
                      "children_name_candidates": candidates,
                      "scope": "bounded known production roots and asset extensions; not a whole-machine proof"})
    save(out / "asset-inventory.json", scans)

    folder = MAIN / "output/3445-scene08-09-face-motion-20261203"
    timeline = json.loads((folder / "timeline.json").read_text(encoding="utf-8"))
    receipt = json.loads((folder / "web-receipt.json").read_text(encoding="utf-8"))
    from PIL import Image
    chosen = [folder / name for name in [
        "timeline.json", "face-motion-bindings.json", "mouth-patches.json", "eye-patches.json",
        "quality-notes.json", "quality-notes.ko.md", "render-verification.json",
        "source-collection-verification.json", "web-receipt.json", "audio-matches.json",
        "qa-all-dialogues.jpg", "eye-patch-review.jpg", "mouth-reuse-review.jpg",
    ]]
    chosen += sorted((folder / "patches").glob("*.png"))
    chosen += sorted(folder.glob("audio-*.mp3"))
    chosen += [Path(name) for name in timeline["sources"].values()]
    # Previously produced AE media is reference evidence only, never a 007 result.
    chosen += [folder / "scene-8-face-motion-native.mp4"]
    candidate = out / "candidate-review"
    candidate.mkdir()
    rows = []
    for index, path in enumerate(chosen):
        if not path.is_file():
            rows.append({"original": str(path), "exists": False})
            continue
        digest = sha(path)
        copy = candidate / f"{index:03d}-{path.name}"
        shutil.copyfile(path, copy)
        entry = {"original": str(path), "file": copy.name, "bytes": path.stat().st_size,
                 "sha256": digest, "existing_receipt_sha_match": None}
        if path.parent == folder / "patches":
            proof = receipt.get("source_files", {}).get("patches/" + path.name)
            entry["existing_receipt_sha_match"] = digest == proof["sha256"] if proof else None
        if path.suffix.lower() in (".png", ".jpg"):
            with Image.open(path) as image:
                entry["dimensions"] = list(image.size)
        rows.append(entry)
    source_checks = {key: {"file": value, "expected_sha256": timeline["source_shas"][key],
                          "actual_sha256": sha(value), "matches": sha(value) == timeline["source_shas"][key]}
                     for key, value in timeline["sources"].items()}
    manifest = {
        "state": "candidate_only_not_native_admitted", "new_approval": False,
        "project_id": timeline["project_id"], "topic_id": timeline["topic_id"],
        "source_contract": timeline["contract"], "source_checks": source_checks, "files": rows,
        "missing": [
            "Same-source selected reviewed hair/cloth masks, anchors, protected regions and clean plate",
            "Selected source-bound expression and ambient GIF preparation",
            "Canonical editor_face_motion/PreparedAnimation handoff for these custom popup/AE bindings",
            "A separately identified approved children project/scene/source/recording and prepared patches",
        ],
        "warning": "Old AE preview and output-derived crops are reference evidence, not a MOTION-007 native MP4 or automatic patch approval.",
    }
    save(candidate / "manifest.json", manifest)
    (candidate / "README.ko.md").write_text(
        "# 기존 무협 자산 검토 후보\n\n승인/원격 등록/새 렌더가 아닙니다. manifest의 원본 위치, SHA, 기존 receipt 일치 여부와 크기를 확인하세요.\n\n"
        "scene-8-face-motion-native.mp4는 이름과 달리 기존 AE 프로젝트의 출력 증거이며 MOTION-007 Headless 출력이 아닙니다. "
        "입 half/open-from-native는 기존 영상에서 추출된 crop이며 full-canvas 준비/현재 원화 검수를 대체하지 않습니다.\n\n"
        "후보는 3445/씬8·9의 기존 서진·도겸 원화/눈/입/녹음입니다. 같은 source의 hair/cloth clean plate·mask, "
        "표정/GIF와 기존 편집기 선택 및 canonical handoff가 필요합니다. 어린이 프로젝트를 이 자료로 대체하지 않습니다.\n",
        encoding="utf-8",
    )
    sources = ["worker/dashboard_app.py", "tests/test_worker_dashboard_offline_harness.py",
               "tests/test_targeted_worker_routing.py",
               "auth-web/app/api/worker-central/jobs/[jobId]/complete/route.ts"]
    save(out / "baseline-source-identity.json", [{
        "path": name, "baseline": BASE,
        "baseline_sha256": hashlib.sha256(git("show", f"{BASE}:{name}")).hexdigest(),
        "current_sha256": sha(ROOT / name),
        "same_as_baseline": hashlib.sha256(git("show", f"{BASE}:{name}")).hexdigest() == sha(ROOT / name),
        "same_text_after_crlf_normalization": git("show", f"{BASE}:{name}").replace(b"\r\n", b"\n") == (ROOT / name).read_bytes().replace(b"\r\n", b"\n"),
    } for name in sources])
    if args.triage_tests:
        home = out / "triage-home"
        env = {**os.environ, "PYTHONUTF8": "1", "AIRWORKER_PROJECT_ROOT": str(ROOT),
               "AIRWORKER_HOME": str(home), "AIR_WORKER_SCRATCH_DIR": str(home / "scratch"),
               "AIR_WORKER_LOG_DIR": str(home / "logs"), "AIR_WORKER_TEMP_DIR": str(home / "temp"),
               "AIR_WORKER_OUTPUT_DIR": str(home / "output"), "AIRWORKER_CENTRAL_SERVER_URL": "http://127.0.0.1:9"}
        with (out / "triage-before.log").open("xb") as log:
            result = subprocess.run([sys.executable, "-m", "pytest", "-q",
                                     "tests/test_worker_dashboard_offline_harness.py",
                                     "tests/test_targeted_worker_routing.py"],
                                    cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
        save(out / "triage-run.json", {"exit_code": result.returncode, "scope": "offline/local mocks only"})
    old = ROOT / "output/air-motion-006-20261204/review-artifacts.json"
    review = json.loads(old.read_text(encoding="utf-8"))
    checks = [{"path": entry["path"], "unchanged": sha(ROOT / entry["path"]) == entry["sha256"]}
              for entry in review["files"]]
    save(out / "preservation.json", {
        "main_before": original_main,
        "main_after": {"head": git("rev-parse", "HEAD", cwd=MAIN).decode().strip(),
                       "status_sha256": hashlib.sha256(git("status", "--porcelain=v1", "-z", cwd=MAIN)).hexdigest()},
        "MOTION006_files": checks,
        "MOTION006_zip_sha256": sha(ROOT / "output/AIR_MOTION_006_CTO_REVIEW_20261204.zip"),
    })
    if not all(check["unchanged"] for check in checks):
        raise AssertionError("Previous review evidence changed")
    print(json.dumps({"evidence": str(out), "candidate_files": len(rows),
                      "source_checks": source_checks, "status": "review_required_not_complete"}, ensure_ascii=False))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
