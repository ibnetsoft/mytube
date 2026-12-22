"""Read-only, source-bound WhisperX timing review for a frozen AIR scene.

Run explicitly after the final recording is saved. Never retime, replace audio,
change subtitle rows, approve performance, or enqueue a production render here.
Heavy optional dependencies are imported only by ``run_review``.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.metadata
import json
import math
import time
from pathlib import Path


def sha256(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def speech_rows(snapshot: dict) -> list[dict]:
    if snapshot.get("contract") != "air_motion_snapshot/v1":
        raise ValueError("Expected a frozen air_motion_snapshot/v1")
    # This adapter deliberately handles one scene; do not guess cut offsets.
    if len(snapshot.get("cuts", [])) != 1:
        raise ValueError("Select exactly one frozen scene with scene-local times")
    rows = {}
    for face in snapshot["cuts"][0].get("animation", {}).get("faces", []):
        if face.get("mode") != "mouth":
            continue
        for row in face.get("speech", []):
            if row["row"] in rows and rows[row["row"]] != row:
                raise ValueError("Conflicting source speech row")
            rows[row["row"]] = row
    ordered = sorted(rows.values(), key=lambda r: (r["start"], r["row"]))
    previous_end = 0.0
    for row in ordered:
        start, end = row["start"], row["end"]
        if (not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (start, end))
                or start < previous_end - 1e-7 or end <= start
                or not str(row.get("text", "")).strip()
                or not str(row.get("speaker", "")).strip()):
            raise ValueError("Invalid or overlapping speech windows; review explicitly")
        previous_end = end
    if not ordered:
        raise ValueError("No source-bound dialogue rows")
    return ordered


def summarize_alignment(rows: list[dict], segments: list[dict], *, fps: int = 24,
                        target_gap: float = 0.17) -> dict:
    if len(rows) != len(segments):
        raise ValueError("Alignment segment count changed")
    reviewed = []
    for row, segment in zip(rows, segments):
        if segment.get("text") != row["text"]:
            raise ValueError("Alignment transcript changed")
        words = segment.get("words", [])
        chars = segment.get("chars", [])
        meaningful_chars = [c for c in chars if any(x.isalnum() for x in c.get("char", ""))]
        missing_chars = [c for c in meaningful_chars if "start" not in c or "end" not in c]
        meaningful_words = [w for w in words if any(x.isalnum() for x in w.get("word", ""))]
        missing_words = [w for w in meaningful_words if "start" not in w or "end" not in w]
        timed = [w for w in meaningful_words if "start" in w and "end" in w]
        previous = row["start"]
        for word in timed:
            start, end = word["start"], word["end"]
            if (not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (start, end))
                    or start < row["start"] - .011 or end > row["end"] + .011
                    or start < previous - .011 or end < start):
                raise ValueError("Invalid measured word timestamp")
            previous = end
        scores = [w["score"] for w in timed if isinstance(w.get("score"), (int, float))]
        if any(not math.isfinite(s) or not 0 <= s <= 1 for s in scores):
            raise ValueError("Invalid CTC support score")
        confidence = min(scores) if scores else None
        complete = bool(timed) and bool(meaningful_chars) and not missing_chars and not missing_words
        # Scores are CTC support, not calibrated confidence or listening approval.
        onset = float(timed[0]["start"]) if timed else None
        ending = float(timed[-1]["end"]) if timed else None
        # Last CTC tokens can be stretched through trailing silence to the crop
        # boundary. A boundary-clamped estimate is not an actual spoken ending.
        clamped = bool(ending is not None and abs(ending - row["end"]) <= .011)
        reliable = (complete and len(scores) == len(timed) and confidence is not None
                    and confidence >= .5 and not clamped)
        reviewed.append({
            **row, "status": "measured" if reliable else "needs_review",
            "measured_onset": onset, "measured_ending": ending,
            "onset_delta": None if onset is None else onset - row["start"],
            "ending_delta": None if ending is None else ending - row["end"],
            "timed_word_count": len(timed), "missing_word_count": len(missing_words),
            "missing_character_count": len(missing_chars), "minimum_ctc_score": confidence,
            "ending_at_window_boundary": clamped,
            "word_timestamps": words,
        })
    gaps = []
    for before, after in zip(reviewed, reviewed[1:]):
        supported = before["status"] == after["status"] == "measured"
        gap = (after["measured_onset"] - before["measured_ending"]
               if before["measured_ending"] is not None and after["measured_onset"] is not None else None)
        gaps.append({"from_row": before["row"], "to_row": after["row"],
                     "seconds": gap, "frames": None if gap is None else gap * fps,
                     "target_seconds": target_gap, "tolerance_seconds": 1 / fps,
                     "status": ("uncertain" if not supported else
                                "within_one_frame" if abs(gap - target_gap) <= 1 / fps else "review_gap"),
                     "automatic_timing_change": False})
    return {"rows": reviewed, "gaps": gaps,
            "status": "review_available" if all(r["status"] == "measured" for r in reviewed) else "needs_review",
            "timing_mutated": False, "performance_approved": False,
            "limitations": [
                "Known source text is force-aligned; this is not an independent transcript verification.",
                "Onsets/endings are model estimates inside the existing row windows, not sample-accurate ground truth.",
                "Low CTC support or unaligned characters prevents a reliable gap decision.",
                "A last word clamped to the supplied window edge is not accepted as a measured spoken ending.",
                "Speech outside supplied windows, acting quality and motivated silence need separate review.",
            ]}


def crosscheck_activity(report: dict, intervals: list[dict], *, tolerance=.06) -> dict:
    """Annotate CTC estimates with independent VAD support; never promote a pass."""
    estimates = []
    for row in report["rows"]:
        overlaps = [s for s in intervals if s["end"] > row["start"] and s["start"] < row["end"]]
        bounded = overlaps and all(s["start"] >= row["start"] and s["end"] <= row["end"] for s in overlaps)
        onset = min(s["start"] for s in overlaps) if bounded else None
        end = max(s["end"] for s in overlaps) if bounded else None
        agrees = (bounded and row["measured_onset"] is not None and row["measured_ending"] is not None
                  and abs(row["measured_onset"] - onset) <= tolerance
                  and abs(row["measured_ending"] - end) <= tolerance)
        row["activity_crosscheck"] = {"onset": onset, "ending": end,
                                      "ctc_agrees_within_60ms": bool(agrees)}
        if not agrees:
            row["status"] = "needs_review"
        estimates.append({"row": row["row"], "onset": onset, "ending": end})
    for gap, before, after in zip(report["gaps"], report["rows"], report["rows"][1:]):
        a, b = before["activity_crosscheck"], after["activity_crosscheck"]
        gap["vad_seconds"] = b["onset"] - a["ending"] if a["ending"] is not None and b["onset"] is not None else None
        gap["ctc_vs_vad_difference_seconds"] = (None if gap["vad_seconds"] is None or gap["seconds"] is None
                                                else gap["seconds"] - gap["vad_seconds"])
        if before["status"] != "measured" or after["status"] != "measured":
            gap["status"] = "uncertain"
    if any(row["status"] != "measured" for row in report["rows"]):
        report["status"] = "needs_review"
    report["activity_crosscheck"] = {"method": "faster-whisper Silero VAD", "intervals": intervals,
        "estimates": estimates, "agreement_tolerance_seconds": tolerance,
        "limitations": "VAD is a frame-grid activity estimate, not a transcript, listening approval or sample-accurate boundary."}
    return report


def run_review(snapshot_path: Path, audio_path: Path, output: Path, *, language="ko",
               device="cpu", model_name=None, model_dir=None) -> dict:
    start_time = time.perf_counter()
    snapshot_bytes = snapshot_path.read_bytes()
    snapshot = json.loads(snapshot_bytes.decode("utf-8-sig"))
    rows = speech_rows(snapshot)
    audio_hash = sha256(audio_path)
    if audio_hash != snapshot["audio"]["sha256"]:
        raise ValueError("Frozen final recording SHA mismatch")
    pcm_contract = snapshot["audio"]["pcm"]
    import numpy as np
    import soundfile as sf
    import torch
    from whisperx.alignment import align, load_align_model, DEFAULT_ALIGN_MODELS_HF, DEFAULT_ALIGN_MODELS_TORCH

    torch.set_num_threads(min(4, torch.get_num_threads()))
    original, rate = sf.read(str(audio_path), dtype="float32", always_2d=True)
    if rate != pcm_contract["sampleRate"] or original.shape != (pcm_contract["sampleCount"], 1):
        raise ValueError("Frozen mono PCM clock mismatch")
    if hashlib.sha256(original[:, 0].astype("<f4").tobytes()).hexdigest() != pcm_contract["sha256"]:
        raise ValueError("Frozen decoded PCM SHA mismatch")
    if rows[-1]["end"] > len(original) / rate + 1 / rate:
        raise ValueError("Speech window exceeds recording")
    # Exact rational resampling for the alignment model only; saved WAV unchanged.
    from scipy.signal import resample_poly
    audio = resample_poly(original[:, 0], 16000 // math.gcd(rate, 16000),
                          rate // math.gcd(rate, 16000)).astype(np.float32)
    model, metadata = load_align_model(language_code=language, device=device,
                                      model_name=model_name, model_dir=model_dir)
    arguments = [{"start": r["start"], "end": r["end"], "text": r["text"]} for r in rows]
    raw_by_row, segments = [], []
    for row, argument in zip(rows, arguments):
        # WhisperX can split one utterance at sentence punctuation. Keep its
        # sentence segments attached to their original source row, never zip a
        # flat sentence list to a dialogue list or interpolate missing words.
        measured = align([argument], model, metadata, audio, device,
                         interpolate_method="ignore", return_char_alignments=True)
        parts = measured["segments"]
        reconstructed = "".join(p.get("text", "") for p in parts)
        if "".join(reconstructed.split()) != "".join(row["text"].split()):
            raise ValueError("WhisperX sentence splitting changed source text")
        segments.append({"text": row["text"],
                         "words": [w for p in parts for w in p.get("words", [])],
                         "chars": [c for p in parts for c in p.get("chars", [])]})
        raw_by_row.append({"row": row["row"], "alignment": measured})
    report = summarize_alignment(rows, segments)
    from faster_whisper.vad import get_speech_timestamps, VadOptions
    activity = get_speech_timestamps(audio, VadOptions(
        threshold=.35, min_silence_duration_ms=64, min_speech_duration_ms=64, speech_pad_ms=0))
    intervals = [{"start": float(s["start"] / 16000), "end": float(s["end"] / 16000)} for s in activity]
    crosscheck_activity(report, intervals)
    if sha256(audio_path) != audio_hash or snapshot_path.read_bytes() != snapshot_bytes:
        raise ValueError("Source changed during review; discard this report")
    report.update({"contract": "air_whisperx_timing_review/v1",
                   "snapshot_sha256": hashlib.sha256(snapshot_bytes).hexdigest(),
                   "audio_sha256": audio_hash, "pcm_sha256": pcm_contract["sha256"],
                   "sample_rate": rate, "sample_count": len(original), "language": language,
                   "model": model_name or DEFAULT_ALIGN_MODELS_HF.get(language) or DEFAULT_ALIGN_MODELS_TORCH.get(language),
                   "model_revision": getattr(model.config, "_commit_hash", None),
                   "model_metadata": {k: v for k, v in metadata.items() if k != "dictionary"},
                   "device": device, "seconds": time.perf_counter() - start_time,
                   "versions": {p: importlib.metadata.version(p) for p in
                                ["whisperx", "torch", "torchaudio", "transformers", "faster-whisper"]},
                   "production_adoption": False, "raw_alignment": raw_by_row})
    output.parent.mkdir(parents=True, exist_ok=True)
    # Review evidence is versioned by the caller, never overwrite a prior report.
    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False)
    with output.open("x", encoding="utf-8") as handle:
        handle.write(payload)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--snapshot", type=Path, required=True)
    parser.add_argument("--audio", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--language", default="ko")
    parser.add_argument("--device", choices=["cpu", "cuda"], default="cpu")
    parser.add_argument("--model")
    parser.add_argument("--model-dir")
    args = parser.parse_args()
    report = run_review(args.snapshot, args.audio, args.output, language=args.language,
                        device=args.device, model_name=args.model, model_dir=args.model_dir)
    print(json.dumps({"status": report["status"], "rows": len(report["rows"]),
                      "gaps": report["gaps"], "seconds": report["seconds"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
