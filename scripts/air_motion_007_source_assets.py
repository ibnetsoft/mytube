"""Prepare review-only assets from the user-selected existing MP4, offline.

No renderer admission, approval receipt, generation API, or TTS is performed.
Masks/clean plate are proposals, not approved existing production assets.
"""
from pathlib import Path
import argparse
import hashlib
import json
import subprocess

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = "47e0f201d30e889a53a3c46d98518e70201e0bd80be0ebe58332f205f8a0ac0e"
MOUTH = (587, 346, 720, 440)
EYES = [(490, 218, 612, 277), (664, 209, 789, 273)]


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def font(size):
    return ImageFont.truetype("C:/Windows/Fonts/malgun.ttf", size)


def polygon(size, points):
    result = Image.new("L", size)
    ImageDraw.Draw(result).polygon(points, fill=255)
    return result


def main():
    parser = argparse.ArgumentParser(__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--analysis", type=Path, required=True)
    args = parser.parse_args()
    out = args.output.resolve()
    if not out.is_relative_to((ROOT / "output").resolve()) or sha(args.source) != EXPECTED:
        raise ValueError("Wrong source or output scope")
    out.mkdir(parents=True, exist_ok=False)
    raw = out / "extracted"
    raw.mkdir()
    cap = cv2.VideoCapture(str(args.source))
    frames = {}
    for index in [0, 12, 48, 78]:
        cap.set(cv2.CAP_PROP_POS_FRAMES, index)
        ok, bgr = cap.read()
        if not ok or bgr.shape[:2] != (720, 1280):
            raise ValueError("Unexpected decoded source frame")
        frames[index] = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        Image.fromarray(frames[index]).save(raw / f"frame-{index:03d}.png")
    cap.release()
    base = Image.fromarray(frames[48]).convert("RGBA")
    base.save(out / "source-artwork.png")
    size = base.size
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    for options in [["-vn", "-c:a", "pcm_s16le", str(out / "original-audio-stereo48k.wav")],
                    ["-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", str(out / "original-audio-mono48k.f32le")]]:
        subprocess.run([ffmpeg, "-v", "error", "-i", str(args.source), *options], check=True)

    # Keep real mouth pixels; only translate each measured mouth centre. Do not
    # synthesize teeth/phonemes or squash an open pose into a closed mouth.
    def mouth_centre(rgb):
        gray = cv2.cvtColor(rgb[355:445, 580:735], cv2.COLOR_RGB2GRAY)
        _, _, stats, _ = cv2.connectedComponentsWithStats((gray < 100).astype(np.uint8))
        x, y, w, h, _ = max(stats[1:], key=lambda row: row[4])
        return [float(x + 580 + w / 2), float(y + 355 + h / 2)]

    centre = mouth_centre(frames[48])
    patch_files, patch_rows, composites = {}, [], {}
    mouth_mask = Image.new("L", size)
    ImageDraw.Draw(mouth_mask).rounded_rectangle((590, 349, 717, 436), radius=22, fill=255)
    mouth_mask = mouth_mask.filter(ImageFilter.GaussianBlur(1.2))
    # Clip the soft alpha to the declared canonical rectangular ROI.
    clipping = Image.new("L", size)
    ImageDraw.Draw(clipping).rectangle((MOUTH[0], MOUTH[1], MOUTH[2] - 1, MOUTH[3] - 1), fill=255)
    mouth_mask = Image.fromarray(np.minimum(np.array(mouth_mask), np.array(clipping)))
    mouth_mask.save(out / "mouth-mask.png")
    for pose, index in [("closed", 48), ("half", 12), ("open", 0)]:
        measured = mouth_centre(frames[index])
        shift = [centre[0] - measured[0], centre[1] - measured[1]]
        pixels = cv2.warpAffine(frames[index], np.array([[1, 0, shift[0]], [0, 1, shift[1]]], np.float32),
                                size, flags=cv2.INTER_LINEAR)
        patch = Image.fromarray(pixels).convert("RGBA")
        patch.putalpha(mouth_mask)
        name = f"mouth-{pose}.png"
        patch.save(out / name)
        composite = Image.alpha_composite(base, patch)
        composite.save(out / f"composite-mouth-{pose}.png")
        patch_files[pose] = name
        composites[pose] = composite
        patch_rows.append({"pose": pose, "file": name, "frame": index, "at_seconds": index / 24,
                           "translation_pixels": shift, "roi": list(MOUTH), "sha256": sha(out / name)})

    # Both eye patches come from the same actual closed-eye frame. Registration
    # affects only the extracted feature; the reference artwork is never warped.
    analysis = json.loads(args.analysis.read_text(encoding="utf-8"))[78]
    if analysis["ecc"] < 0.99:
        raise ValueError("Blink registration is uncertain")
    aligned = frames[78].copy()
    aligned[125:485, 420:850] = cv2.warpAffine(
        frames[78][125:485, 420:850], np.array(analysis["warp"], np.float32), (430, 360),
        flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
    blink = base.copy()
    eye_union = np.zeros((720, 1280), np.uint8)
    for side, box in zip(["left", "right"], EYES):
        mask = Image.new("L", size)
        ImageDraw.Draw(mask).rounded_rectangle((box[0] + 3, box[1] + 3, box[2] - 4, box[3] - 4), radius=12, fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(1))
        clip = Image.new("L", size)
        ImageDraw.Draw(clip).rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=255)
        mask = Image.fromarray(np.minimum(np.array(mask), np.array(clip)))
        patch = Image.fromarray(aligned).convert("RGBA")
        patch.putalpha(mask)
        name = f"eye-{side}-closed.png"
        patch.save(out / name)
        blink = Image.alpha_composite(blink, patch)
        eye_union = np.maximum(eye_union, np.array(mask))
        patch_rows.append({"pose": side + "_closed", "file": name, "frame": 78,
                           "at_seconds": 78 / 24, "roi": list(box), "registration": analysis,
                           "sha256": sha(out / name)})
    blink.save(out / "composite-blink.png")
    Image.fromarray(eye_union).save(out / "eyes-mask.png")

    # Explicit, small user-review proposals on visible hair and shoulder fabric.
    # The garment hem is outside the source frame and is not invented here.
    face = polygon(size, [(478, 214), (531, 190), (747, 185), (793, 242), (788, 350),
                          (755, 412), (698, 466), (633, 494), (558, 452), (495, 379), (469, 311)])
    protected = np.array(face)
    ImageDraw.Draw(face).rectangle((140, 515, 440, 667), fill=255)
    ImageDraw.Draw(face).polygon([(230, 611), (1070, 618), (1180, 719), (210, 719)], fill=255)
    protected = np.array(face)
    face.save(out / "protected-face-hand-book.png")
    regions = [
        {"id": "hair", "label": "머리카락 끝부분", "points": [(444, 354), (453, 349), (461, 359),
         (469, 380), (479, 393), (478, 413), (470, 425), (453, 429), (440, 414), (439, 393)],
         "anchor": [453, 355], "colour": [231, 62, 173]},
        {"id": "cloth", "label": "보이는 어깨 옷감 (옷자락은 화면 밖)", "points": [(807, 558), (828, 569),
         (855, 585), (889, 601), (898, 608), (869, 608), (839, 596), (817, 581)],
         "anchor": [818, 570], "colour": [58, 211, 115]},
    ]
    rgb = np.array(base)[:, :, :3]
    union = np.zeros((720, 1280), np.uint8)
    overlay = base.copy()
    region_rows = []
    for region in regions:
        mask = np.array(polygon(size, region["points"]))
        if region["id"] == "hair":
            mask[np.max(rgb, axis=2) > 130] = 0
        else:
            mask[(rgb[:, :, 0] > 145) | (rgb[:, :, 1] > 120) | (rgb[:, :, 2] > 145)] = 0
        mask[protected > 0] = 0
        if int(np.count_nonzero(mask)) < 100:
            raise ValueError("Region proposal is too small after protection")
        Image.fromarray(mask).save(out / f"{region['id']}-mask.png")
        layer = base.copy()
        layer.putalpha(Image.fromarray(mask))
        layer.save(out / f"{region['id']}-layer.png")
        colour = Image.new("RGBA", size, tuple(region["colour"]) + (0,))
        colour.putalpha(Image.fromarray((mask.astype(np.float32) * 0.7).astype(np.uint8)))
        overlay = Image.alpha_composite(overlay, colour)
        union = np.maximum(union, mask)
        region_rows.append({**region, "mask": f"{region['id']}-mask.png", "layer": f"{region['id']}-layer.png",
                            "pixels": int(np.count_nonzero(mask)), "max_motion_proposal_pixels": 1.5,
                            "human_approved": False})
    draw = ImageDraw.Draw(overlay)
    for region in regions:
        draw.line(region["points"] + [region["points"][0]], fill=tuple(region["colour"]) + (255,), width=2)
        x, y = region["anchor"]
        draw.ellipse((x - 5, y - 5, x + 5, y + 5), fill="yellow", outline="black", width=2)
    draw.rounded_rectangle((20, 15, 800, 115), radius=10, fill=(15, 15, 15, 220))
    draw.text((35, 25), "승인 대기 · 분홍: 머리카락 / 초록: 어깨 옷감 / 노랑 점: 고정점", font=font(21), fill="white")
    draw.text((35, 65), "얼굴·손·책 보호 · 옷자락/큰 신체 동작은 이 원화에서 준비하지 않음", font=font(20), fill="white")
    overlay.convert("RGB").save(out / "region-mask-overlay.jpg", quality=95)
    # A draft conventional image fill is reviewable; it is never marked as an
    # approved clean plate or substituted for the guarded prepare_layers API.
    plate_rgb = cv2.inpaint(rgb, union, 3, cv2.INPAINT_TELEA)
    Image.fromarray(plate_rgb).save(out / "clean-plate-draft.png")
    changed = np.any(plate_rgb != rgb, axis=2)
    assert not np.any(changed & (union == 0))
    assert not np.any(changed & (protected > 0))
    assert not np.any((eye_union > 0) & (np.array(mouth_mask) > 0))
    for row in patch_rows:
        a = np.array(Image.open(out / row["file"]))[:, :, 3]
        x, y, xx, yy = row["roi"]
        outside = a.copy()
        outside[y:yy, x:xx] = 0
        assert not outside.any()

    # Actual composites, not simulated pose diagrams.
    cards = [("기준 · 닫힘", base), ("반쯤 열림 · 0.5초 추출", composites["half"]),
             ("열림 · 0초 추출", composites["open"]), ("양쪽 눈 감김 · 3.25초 추출", blink)]
    sheet = Image.new("RGB", (1280, 400), "#202020")
    draw = ImageDraw.Draw(sheet)
    for i, (label, image) in enumerate(cards):
        face_crop = image.crop((450, 175, 825, 485)).convert("RGB")
        face_crop.thumbnail((310, 345))
        sheet.paste(face_crop, (i * 320 + (320 - face_crop.width) // 2, 55))
        draw.text((i * 320 + 8, 15), label, font=font(17), fill="white")
    sheet.save(out / "face-poses-review.jpg", quality=96)
    masks = Image.new("RGB", (1280, 420), "#202020")
    draw = ImageDraw.Draw(masks)
    for i, (name, crop) in enumerate([("hair", (410, 325, 505, 450)), ("cloth", (780, 535, 930, 625))]):
        before = base.crop(crop).convert("RGB")
        mask = Image.open(out / f"{name}-mask.png").crop(crop).convert("RGB")
        plate = Image.fromarray(plate_rgb).crop(crop)
        for j, (label, image) in enumerate([("원본", before), ("흰색 = 가동 mask", mask), ("복원판 후보", plate)]):
            image.thumbnail((390, 165))
            x = j * 425 + 15
            y = i * 210
            masks.paste(image, (x, y + 35))
            draw.text((x, y + 5), ("머리 · " if i == 0 else "옷감 · ") + label, font=font(19), fill="white")
    masks.save(out / "masks-and-plate-review.jpg", quality=96)
    pcm = np.fromfile(out / "original-audio-mono48k.f32le", dtype="<f4")
    rows = [{"file": p.relative_to(out).as_posix(), "sha256": sha(p), "bytes": p.stat().st_size}
            for p in sorted(out.rglob("*")) if p.is_file()]
    manifest = {"contract": "air_motion_source_asset_candidates/v1", "state": "pending_user_review",
                "approved": False, "production_registered": False, "input": str(args.source.resolve()),
                "input_sha256": EXPECTED, "source_frame": 48, "source_time": 2, "source_sha256": sha(out / "source-artwork.png"),
                "width": 1280, "height": 720, "fps": 24, "patches": patch_rows, "regions": region_rows,
                "clean_plate": {"file": "clean-plate-draft.png", "method": "local OpenCV Telea radius3 inside proposed masks only",
                                "approved": False},
                "audio": {"pcm_sample_rate": 48000, "pcm_samples": len(pcm), "decoded_duration": len(pcm) / 48000,
                          "sha256": sha(out / "original-audio-mono48k.f32le"), "speech_confirmed": False,
                          "timing_changed": False, "new_tts": False},
                "qc": {"patch_alpha_inside_declared_roi": True, "mouth_eye_alpha_disjoint": True,
                       "clean_plate_protected_pixel_changes": 0, "clean_plate_changes_outside_masks": 0},
                "limitations": ["No character name/script/speaker clock invented", "Existing audio may be ambience; local recognition found no confirmed words",
                                "No hem visible: proposed garment motion is a small shoulder-fabric area",
                                "No expression or GIF asset invented", "No native renderer admission or approval receipt produced"],
                "files": rows}
    (out / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"output": str(out), "files": len(rows), "qc": manifest["qc"], "state": manifest["state"]}))


if __name__ == "__main__":
    main()
