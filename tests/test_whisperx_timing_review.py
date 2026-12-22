"""Safety of optional timing diagnostics; no model/network needed."""
import copy
import math
import json

import pytest

from worker.whisperx_timing_review import speech_rows, summarize_alignment, crosscheck_activity, run_review


@pytest.fixture
def source():
    return [{"row": 0, "text": "가", "speaker": "서진", "start": 0., "end": 1.},
            {"row": 1, "text": "나", "speaker": "도겸", "start": 1., "end": 2.}]


def aligned(rows, second_start=1.07):
    return [{"text": r["text"],
             "words": [{"word": r["text"], "start": start, "end": end, "score": .9}],
             "chars": [{"char": r["text"], "start": start, "end": end, "score": .9}]}
            for r, start, end in zip(rows, [.1, second_start], [.9, 1.9])]


def test_actual_speech_gap_not_file_or_row_boundaries_and_no_mutation(source):
    original = copy.deepcopy(source)
    result = summarize_alignment(source, aligned(source))
    assert result["gaps"][0]["seconds"] == pytest.approx(.17)
    assert result["gaps"][0]["status"] == "within_one_frame"
    assert source == original
    assert result["timing_mutated"] is result["performance_approved"] is False


def test_long_gap_is_only_reported_not_retimed(source):
    result = summarize_alignment(source, aligned(source, 1.4))
    assert result["gaps"][0]["status"] == "review_gap"
    assert result["gaps"][0]["automatic_timing_change"] is False


def test_partial_alignment_cannot_pass_gap(source):
    segments = aligned(source)
    segments[0]["chars"].append({"char": "끝"})
    result = summarize_alignment(source, segments)
    assert result["rows"][0]["status"] == "needs_review"
    assert result["gaps"][0]["status"] == "uncertain"


def test_low_support_is_not_final_approval(source):
    segments = aligned(source)
    segments[0]["words"][0]["score"] = .2
    assert summarize_alignment(source, segments)["gaps"][0]["status"] == "uncertain"


def test_window_end_is_not_accepted_as_actual_speech_end(source):
    segments = aligned(source)
    segments[0]["words"][0]["end"] = source[0]["end"]
    result = summarize_alignment(source, segments)
    assert result["rows"][0]["ending_at_window_boundary"] is True
    assert result["gaps"][0]["status"] == "uncertain"


def test_activity_disagreement_downgrades_but_never_retimes(source):
    result = summarize_alignment(source, aligned(source))
    result = crosscheck_activity(result, [{"start": .1, "end": .7}, {"start": 1.07, "end": 1.9}])
    assert result["rows"][0]["status"] == "needs_review"
    assert result["gaps"][0]["vad_seconds"] == pytest.approx(.37)
    assert result["gaps"][0]["status"] == "uncertain"
    assert result["rows"][0]["end"] == 1.


def test_cross_boundary_activity_is_ambiguous_not_clipped(source):
    result = crosscheck_activity(summarize_alignment(source, aligned(source)), [{"start": .1, "end": 1.2}])
    assert result["rows"][0]["activity_crosscheck"]["ending"] is None
    assert result["gaps"][0]["vad_seconds"] is None


def test_numpy_timestamps_produce_serializable_boundary_flags(source):
    import numpy as np
    segments = aligned(source)
    segments[0]["words"][0]["end"] = np.float64(1.)
    result = summarize_alignment(source, segments)
    assert isinstance(result["rows"][0]["ending_at_window_boundary"], bool)
    json.dumps(result, allow_nan=False)


def test_wrong_recording_rejected_before_model_loading(source, tmp_path):
    audio = tmp_path / "recording.wav"
    audio.write_bytes(b"not the frozen recording")
    snapshot = tmp_path / "snapshot.json"
    snapshot.write_text(json.dumps({"contract": "air_motion_snapshot/v1",
        "cuts": [{"animation": {"faces": [{"mode": "mouth", "speech": source}]}}],
        "audio": {"sha256": "0" * 64}}), encoding="utf8")
    output = tmp_path / "review.json"
    with pytest.raises(ValueError, match="SHA mismatch"):
        run_review(snapshot, audio, output)
    assert not output.exists()


@pytest.mark.parametrize("bad", [math.nan, -1., 9.])
def test_bad_timestamps_rejected(source, bad):
    segments = aligned(source)
    segments[0]["words"][0]["start"] = bad
    with pytest.raises(ValueError, match="timestamp"):
        summarize_alignment(source, segments)


def test_wrong_transcript_cannot_be_timed(source):
    segments = aligned(source)
    segments[0]["text"] = "틀림"
    with pytest.raises(ValueError, match="transcript"):
        summarize_alignment(source, segments)


def test_ambiguous_multi_scene_and_overlaps_rejected(source):
    cut = {"animation": {"faces": [{"mode": "mouth", "speech": source}]}}
    snapshot = {"contract": "air_motion_snapshot/v1", "cuts": [cut]}
    assert speech_rows(snapshot) == source
    snapshot["cuts"].append(cut)
    with pytest.raises(ValueError, match="one frozen scene"):
        speech_rows(snapshot)
    snapshot["cuts"].pop()
    source[1]["start"] = .5
    with pytest.raises(ValueError, match="overlapping"):
        speech_rows(snapshot)
