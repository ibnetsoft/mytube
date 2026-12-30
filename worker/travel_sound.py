import json
import math
import re
import wave
from pathlib import Path as P

import av
import numpy as np
from scipy.signal import butter, sosfilt

sr = 48000
here = P(__file__).parent


def read(p, n=1):
    with av.open(str(p)) as ctx:
        converter = av.AudioResampler(
            format="fltp", layout="mono" if n == 1 else "stereo", rate=sr
        )
        a = np.concatenate(
            [
                f.to_ndarray()
                for fr in ctx.decode(audio=0)
                for f in converter.resample(fr)
            ]
            + [f.to_ndarray() for f in converter.resample(None)],
            axis=1,
        )
    return a.T.squeeze().copy()


def write(path, a):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(a.ndim)
        w.setframerate(sr)
        w.setsampwidth(2)
        w.writeframes((np.clip(a, -1, 1) * 32767).astype("<i2").tobytes())


def rms(a):
    return np.sqrt(np.mean(a * a))


plan = json.loads(P("final.json").read_text("utf8"))
lines_in = plan["scenes"]
items = list(zip(json.loads(P("takes.json").read_text("utf8")), lines_in, strict=True))
gaps = {2: 3.8, len(items) - 1: 6.6, len(items) - 2: 1.2}
for j, (_, l) in enumerate(items[:-1]):
    if l["place"] != items[j + 1][1]["place"] and l["place"] != "숙소":
        gaps[j] = 3.6


def stamp(t):
    t = int(t * 1000 / sr + 0.5)
    return "%02d:%02d:%02d,%03d" % (
        t // 3600000,
        t // 60000 % 60,
        t // 1000 % 60,
        t % 1000,
    )


parts = []
lines = []
subs = []
t = int(sr * 0.45)
pad = 3600
for j, (name, s) in enumerate(items):
    p = P(name)
    a = sosfilt(butter(2, 75, "highpass", fs=sr, output="sos"), read(p)).astype(
        "float32"
    )
    db = 10 * np.log10(
        np.mean(a[: len(a) // 480 * 480].reshape(-1, 480) ** 2, axis=1) + 1e-10
    )
    hot = np.flatnonzero(db > max(-49, db.max() - 40))
    st = hot[0] * 480
    en = (hot[-1] + 1) * 480
    dur = int(en - st)
    a *= 10 ** (
        (-17.3 - 10 * np.log10(np.mean(10 ** (db[db > db.max() - 27] / 10)))) / 20
    )
    b = a[max(0, st - pad) : en + pad].copy()
    b[:190] *= np.linspace(0, 1, 190)
    b[-200:] *= np.linspace(1, 0, 200)
    parts.append((t - min(pad, st), b))
    words = s["parts"]
    weights = [
        len(re.sub("[^가-힣]", "", x)) + 0.9 * x.count("…") + 0.5 * x.count("?")
        for x in words
    ]
    sub = [t]
    centers = [(st + dur * w / sum(weights)) / 480 for w in np.cumsum(weights)[:-1]]
    for z, center in enumerate(centers):
        scores = (
            np.convolve(np.maximum(db, -56), np.ones(11) / 11, "same")
            + np.abs(np.arange(len(db)) - center) * 0.31
        )
        scores[: max(1, int((sub[-1] - t + st) / 480) + 38)] = 999
        scores[int(en / 480) - (len(centers) - z) * 38 :] = 999
        k = np.argmin(scores)
        sub.append(int(t + k * 480 - st))
    end = t + dur
    for u, v, x in zip(sub, sub[1:] + [end + 8500], words):
        assert v > u
        subs.append(
            str(len(subs) + 1) + "\n" + stamp(u) + " --> " + stamp(v) + "\n" + x + "\n"
        )
    lines.append(dict(start=t, end=end, sub=sub, words=words, take=name))
    t = end + int(sr * gaps.get(j, 0.38))
frames = math.ceil(t / 2000)
n = frames * 2000
P("travel.srt").write_text("\n".join(subs), encoding="utf-8-sig")
P("timeline.json").write_text(
    json.dumps(dict(frames=frames, lines=lines), ensure_ascii=False, indent=1),
    encoding="utf8",
)
if not 150 <= frames / 24 <= 390:
    raise ValueError("Invalid voice clock")


def S(i):
    return lines[i]["start"] / sr


def E(i):
    return lines[i]["end"] / sr


voice = np.zeros(n, np.float32)
for i, b in parts:
    voice[i : i + len(b)] += b
write("voice.wav", voice)
mix = np.zeros((n, 2), np.float32)


def add(src, start, db, env, offset=0):
    a = max(0, int(start * sr))
    i = round(offset * sr)
    length = min(n - a, len(src) - i)
    for j in range(0, length, sr * 5):
        k = min(j + sr * 5, length)
        gain = np.interp(np.arange(a + j, a + k) / sr, *zip(*env)).astype(
            np.float32
        ) * 10 ** (db / 20)
        mix[a + j : a + k] += src[i + j : i + k] * gain[:, None]


music = read(here / "trip-bed.mp3", 2)
music /= rms(music)
env = [(0, 0), (1, 1)]
for j, delay in gaps.items():
    if delay > 2:
        env.extend(
            [
                (E(j) - 0.2, 0.88),
                (E(j) + 0.6, 1.9),
                (E(j) + delay - 0.65, 1.65),
                (E(j) + delay - 0.18, 0.84),
            ]
        )
env = sorted(env)
for start in range(0, math.ceil(t / sr), 146):
    pts = sorted(
        set(
            [start, start + 4, start + 146, start + 150]
            + [x for x, _ in env if start < x < start + 150]
        )
    )
    add(
        music,
        start,
        -27.6,
        [
            (
                x,
                np.interp(x, *zip(*env))
                * min(1, (x - start) / (4 if start else 0.3), (start + 150 - x) / 4),
            )
            for x in pts
        ],
    )
sea = read(here / "trip-surf.mp3", 2)
sea /= rms(sea)
places = json.loads(P("available.json").read_text("utf8"))["stops"]
coast = {
    p["name"]
    for p in places
    if re.search("바다|해변|해안|해수욕|파도|해수면|모래사장", p["facts"])
}
waves = [(0, 0)]
for j, (_, r) in enumerate(items):
    gain = 0.82 if r["place"] in coast else 0
    waves.extend([(S(j), gain), (E(j), gain)])
    if gaps.get(j, 0) > 2:
        waves.append((E(j) + 0.75, 2.1 * gain))
for start in range(0, math.ceil(t / sr), 35):
    pts = sorted(
        set(
            [start, start + 3, start + 35, start + 38]
            + [x for x, _ in waves if start < x < start + 38]
        )
    )
    add(
        sea,
        start,
        -34,
        [
            (
                x,
                np.interp(x, *zip(*waves))
                * min(1, (x - start) / 3, (start + 38 - x) / 3),
            )
            for x in pts
        ],
    )
mix[-2 * sr :] *= np.linspace(1, 0, 2 * sr)[:, None]
mix += voice[:, None]
peaks = abs(mix) > 0.72
mix[peaks] = np.sign(mix[peaks]) * (
    0.72 + 0.15 * np.tanh((abs(mix[peaks]) - 0.72) / 0.15)
)
write("mix.wav", mix)
print(rms(mix))
