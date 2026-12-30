import json
import math
import os
import subprocess as sp
from functools import lru_cache
from pathlib import Path as P

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

cv2.setNumThreads(4)
W = 1920
H = 1080
F = 24
t = json.loads(P("timeline.json").read_text("utf8"))
L = t["lines"]
N = t["frames"]


def s(i):
    return round(L[i]["start"] / 2000)


def e(i):
    return round(L[i]["end"] / 2000)


def u(i, j):
    return round(L[i]["sub"][j] / 2000)


def K(i):
    return s(i) - 5


def sec(x):
    return int(x * 24)


def read(file):
    return json.loads(P(file).read_text(encoding="utf8"))


data = read("available.json")
plan = read("final.json")
sites = {x["name"]: x for x in data["stops"] if x["name"] in plan["route"]}
assets = {
    name: [a for a in site["assets"] if a["file"] in plan["media"]]
    for name, site in sites.items()
}
assets["숙소"] = [{"file": f} for f in data["rooms"] if f in plan["media"]]
names = [scene["place"] for scene in plan["scenes"]]
counters = {name: 0 for name in assets}
times = {}
cuts = []
for i, name in enumerate(names):
    start = K(i) if i else 0
    end = K(i + 1) if i + 1 < len(names) else N
    n = max(1, round((end - start) / (5.1 * F)))
    for a, b in zip(range(n), range(1, n + 1)):
        pos = counters[name]
        pool = assets[name]
        # Vary angles across rounds; use fresh intervals until a source is exhausted.
        cycle, ix = divmod(pos, len(pool))
        if len(pool) > 2 and cycle % 2:
            ix = (ix + 1) % len(pool)
        asset = pool[ix]
        if len(pool) > 1 and cuts and cuts[-1][1] == asset["file"]:
            asset = pool[(ix + 1) % len(pool)]
        counters[name] += 1
        src = asset["file"]
        offset = times.get(src, 0.8)
        duration = (end - start) / (n * F)
        if "seconds" in asset:
            speed = min(
                [0.97, 1.2, 0.84, 1.04][cycle % 4], (asset["seconds"] - 1.3) / duration
            )
            if (
                cycle
                and offset < asset["seconds"] * 0.24 * cycle
                and asset["seconds"] * 0.24 * cycle + duration * speed
                < asset["seconds"] - 0.4
            ):
                offset = asset["seconds"] * 0.24 * cycle
            if offset + speed * duration > asset["seconds"] - 0.32:
                offset = 0.22
            times[src] = offset + speed * duration + 0.6
        else:
            offset = 0
            speed = 1 if pos % 2 else 1.12
        cuts.append(
            (
                start + round((end - start) * a / n),
                src,
                offset,
                speed,
                [1, 1.08, 1.14, 1.04][cycle % 4],
            )
        )
cuts.append((N, None, 0, 0))
assert all(a[0] < b[0] for a, b in zip(cuts, cuts[1:]))
P("cuts.json").write_text(json.dumps(cuts))
navy = "#072832"
cream = "#fffbea"
yellow = "#ffdb69"
mint = "#92e5d8"
fonts = P(__file__).resolve().parents[1] / "auth-web/public/fonts"


@lru_cache(None)
def font(size, b=0):
    return ImageFont.truetype(
        str(
            fonts
            / [
                "NotoSansKR-Bold.ttf",
                "GmarketSansBold.otf",
                "NanumMyeongjo-Bold.ttf",
                "NanumSquareExtraBold.ttf",
            ][b]
        ),
        size,
    )


def label(d, x, y, string, size, fill="white", b=0, anchor="lm", maxw=1750, stroke=0):
    while font(size, b).getlength(string) > maxw:
        size -= 1
    d.text(
        (x, y),
        string,
        font=font(size, b),
        fill=fill,
        anchor=anchor,
        stroke_width=stroke,
        stroke_fill="#0c242c",
    )


def dot(d, x, y, r, co):
    d.ellipse((x - r, y - r, x + r, y + r), fill=co)


def dashed(d, pts, col, w=4):
    for a, b in zip(pts, pts[1:]):
        x, y = a
        dx, dy = b[0] - x, b[1] - y
        length = math.hypot(dx, dy)
        for k in range(0, int(length), 18):
            d.line(
                (
                    x + k * dx / length,
                    y + k * dy / length,
                    x + (k + 10) * dx / length,
                    y + (k + 10) * dy / length,
                ),
                fill=col,
                width=w,
            )


def pin(d, x, y, c):
    d.polygon([(x - 15, y - 15), (x + 15, y - 15), (x, y + 6)], c)
    dot(d, x, y - 22, 16, c)
    dot(d, x, y - 22, 6, navy)


def wave(d, x, y, w, col):
    d.line([(x + v, y + 4 * math.sin(v * 0.11)) for v in range(w)], col, 4)


def art(kind, arg):
    a = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(a)
    if kind == "sub":
        f = font(48)
        ww = min(905, int(f.getlength(arg) / 2 + 32))
        d.rounded_rectangle((960 - ww, 911, 960 + ww, 1002), 13, fill=(4, 18, 23, 195))
        label(d, 960, 954, arg, 48, "white", 0, "mm")
    if kind == "chapter":
        n, place, sub = arg
        d.rectangle((0, 0, W, H), (3, 20, 26, 55))
        label(d, 117, 588, "TRIP    /    " + n, 32, yellow, 1)
        label(d, 107, 693, place, 97, cream, 1, maxw=1390)
        label(d, 118, 795, sub, 40, "white", 0)
        d.line((120, 633, 201, 633), yellow, 6)
    if kind == "small":
        a1, a2 = arg
        ww = int(font(29).getlength(a2))
        d.rounded_rectangle((74, 62, 223 + ww, 123), 30, (4, 30, 37, 190))
        dot(d, 109, 92, 8, yellow)
        label(d, 136, 92, a1, 25, yellow, 1)
        label(d, 195, 91, a2, 29, "white", 0)
    if kind == "title":
        d.rectangle((0, 0, W, H), (3, 23, 30, 98))
        label(d, 960, 313, "TRAVEL    /    ONE DAY", 34, yellow, 1, "mm")
        label(d, 960, 482, plan["title"], 110, cream, 1, "mm", 1650)
        wave(d, 885, 592, 150, yellow)
        label(d, 960, 704, "   ·   ".join(plan["route"]), 49, "white", 2, "mm")
    if kind == "map":
        d.rounded_rectangle((105, 148, 963, 830), 30, (3, 30, 38, 223))
        label(d, 161, 225, "오늘의 여행 코스", 50, cream, 1)
        label(d, 900, 225, "동선 개략도", 26, mint, 0, "rm")
        route = plan["route"] + ["숙소"]
        coords = [(sites[n]["lon"], sites[n]["lat"]) for n in plan["route"]] + [
            (data["home"][1], data["home"][0])
        ]
        xx, yy = zip(*coords)
        points = [
            (
                192 + int((x - min(xx)) * 630 / max(0.001, max(xx) - min(xx))),
                474 - int((y - min(yy)) * 152 / max(0.001, max(yy) - min(yy))),
            )
            for x, y in coords
        ]
        for j in range(1, len(points)):
            x, y = points[j]
            while any(math.dist((x, y), pt) < 56 for pt in points[:j]):
                x += 56
            points[j] = (min(913, x), y)
        dashed(d, points, mint)
        for j, ((x, y), text) in enumerate(zip(points, route)):
            c = yellow if j == arg else cream
            dot(d, x, y, 23, c)
            label(d, x, y, str(j + 1), 24, navy, 1, "mm")
            dx = 167 + 397 * (j % 2)
            dy = 601 + 113 * (j // 2)
            label(d, dx, dy, "0" + str(j + 1), 27, c, 1)
            label(d, dx + 64, dy, text, 36, c, 0, maxw=294)
    if kind == "credit":
        d.rectangle((0, 0, W, H), (2, 21, 31, 155))
        label(d, 960, 303, "오늘의 여행", 80, cream, 1, "mm")
        wave(d, 896, 420, 128, yellow)
        originals = [m for place in sites for m in assets[place]]
        authors = " · ".join(dict.fromkeys(a["author"] for a in originals))
        credits = " / ".join(dict.fromkeys(a["license"] for a in originals))
        for y, txt in [
            (514, authors),
            (584, credits),
            (664, "개별 영상 출처와 이용 조건은 함께 제공된 자료에 수록했습니다."),
            (744, "AI 내레이션과 음악으로 구성한 여행 제안입니다."),
        ]:
            label(d, 960, y, txt, 34, cream, 0, "mm", 1640)
    x, y, r, b = a.getbbox()
    q = np.asarray(a.crop((x, y, r, b)))
    color = np.ascontiguousarray(q[:, :, :3][:, :, ::-1])
    alpha = np.ascontiguousarray(np.repeat(q[:, :, 3:], 3, axis=2))
    return x, y, cv2.multiply(color, alpha, scale=1 / 255), 255 - alpha


events = []


def add(start, end, k, arg="", fade=8):
    events.append((start, end, k, arg, fade))


for i, l in enumerate(L):
    for j, (start, st) in enumerate(zip(l["sub"], l["words"])):
        add(
            round(start / 2000),
            u(i, j + 1) if j + 1 < len(l["words"]) else e(i) + 4,
            "sub",
            st,
            0,
        )
add(e(2) + 2, K(3), "title", "", 10)
add(s(1), e(1), "map", 0)
for j, name in enumerate(plan["route"] + ["숙소"]):
    i = names.index(name, 3)
    end = next((K(k) for k in range(i + 1, len(names)) if names[k] != name), N)
    add(
        K(i),
        K(i) + sec(4.2),
        "chapter",
        (f"{j + 1:02}", name, "하루의 끝" if name == "숙소" else "오늘의 여행"),
        12,
    )
    add(K(i) + sec(4.5), end, "small", (f"{j + 1:02}", name))
    if name == "숙소":
        add(K(i) - sec(5), K(i), "map", j)
add(e(len(L) - 1) + 6, N - 3, "credit", "", 15)


@lru_cache(maxsize=6)
def graphic(k, arg):
    return art(k, arg)


def overlay(im, fr):
    for start, end, k, arg, fade in events:
        if fr < start or fr >= end:
            continue
        x, y, col, inv = graphic(k, arg)
        h, w = col.shape[:2]
        crop = im[y : y + h, x : x + w]
        weight = min(1, (fr - start + 0.5) / fade, (end - fr) / fade) if fade else 1
        if weight < 1:
            cv2.addWeighted(
                crop,
                1 - weight,
                cv2.add(cv2.multiply(crop, inv, scale=1 / 255), col),
                weight,
                0,
                dst=crop,
            )
        else:
            cv2.multiply(crop, inv, dst=crop, scale=1 / 255)
            cv2.add(crop, col, dst=crop)
    if fr > N - 27:
        cv2.convertScaleAbs(im, dst=im, alpha=(N - fr - 1) / 26)
    return im


def getframes(i, preview=False):
    a, src, at, speed, *z = cuts[i]
    end = cuts[i + 1][0]
    samples = [(a + end) // 2] if preview else range(a, end)
    if src.endswith(".jpg"):
        im = cv2.imread(src)
        h, w = im.shape[:2]
        for k in samples:
            t = (k - a) / (end - a)
            zoom = (1.02 + 0.085 * t) if i % 2 else 1.13 - 0.09 * t
            if speed > 1:
                zoom = 1.13 - 0.1 * t
            scale = max(W / w, H / h) * zoom
            x = (W - scale * w) * (0.24 + 0.55 * t if i % 2 else 0.74 - 0.45 * t)
            y = (H - scale * h) * (0.35 if speed == 1 else 0.69)
            f = cv2.warpAffine(im, np.float32([[scale, 0, x], [0, scale, y]]), (W, H))
            yield overlay(f, k)
        return
    cap = cv2.VideoCapture(src, cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 3])
    fps = cap.get(5)
    assert fps > 0
    start = round(at * fps)
    nextframe = start
    if preview:
        nextframe += round((samples[0] - a) * speed * fps / F)
    cap.set(1, nextframe)
    for k in samples:
        want = start + round((k - a) * speed * fps / F)
        while nextframe <= want:
            ok = cap.grab()
            assert ok, (src, want, cap.get(7))
            if nextframe == want:
                _, last = cap.retrieve()
            nextframe += 1
        pic = last
        if z and z[0] > 1:
            h, w = pic.shape[:2]
            dw = int(w * (1 - 1 / z[0]) / 2)
            dh = int(h * (1 - 1 / z[0]) / 2)
            pic = pic[dh:-dh, dw:-dw]

        f = cv2.resize(pic, (W, H), interpolation=cv2.INTER_LINEAR)
        yield overlay(f, k)
    cap.release()


if __name__ == "__main__":
    args = [
        os.environ["FF"],
        "-v",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pixel_format",
        "bgr24",
        "-video_size",
        "1920x1080",
        "-framerate",
        "24",
        "-i",
        "pipe:0",
        "-i",
        "mix.wav",
        "-vf",
        "scale=out_color_matrix=bt709,format=yuv420p",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-c:v",
        "h264_nvenc",
        "-preset",
        "p4",
        "-rc",
        "vbr",
        "-cq",
        "19",
        "-b:v",
        "6400k",
        "-maxrate",
        "10M",
        "-bufsize",
        "15M",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        "48000",
        "-metadata",
        "title=" + plan["title"],
        "-movflags",
        "+faststart",
        "travel.mp4",
    ]
    if os.environ.get("TRAVEL_CPU") == "1":
        args[args.index("h264_nvenc") : args.index("-c:a")] = [
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
        ]
    proc = sp.Popen(args, stdin=sp.PIPE)
    try:
        with open("progress.txt", "w") as log:
            for i in range(len(cuts) - 1):
                for f in getframes(i):
                    proc.stdin.write(memoryview(f))
                print(i, cuts[i + 1][0], flush=True, file=log)
    finally:
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError("encoder")

    rows = [
        plan["title"],
        "여행자 관점으로 구성한 가상 일정입니다. 사용한 영상의 촬영일과 이동 시점은 다를 수 있습니다.",
        "동선은 직선거리 기반 개략도입니다. 방문 전에 개방 여부와 당일 교통을 확인하세요.",
        read("hotel.json")["url"],
        "",
        "여행지 조사",
    ]
    search = read("search.json")
    for name in plan["route"]:
        site = sites[name]
        rows.extend(["", name, site["facts"]])
        for ref in search[site["source"]]["refs"]:
            rows.extend([ref["title"] or "검색 출처", ref["url"]])
        for a in assets[name]:
            if a["file"] in {c[1] for c in cuts}:
                rows.extend(
                    [
                        " · ".join(
                            [a["author"], a.get("year", ""), a["title"], a["license"]]
                        ),
                        a["url"],
                        a.get("licenseUrl", ""),
                    ]
                )
    rows += [
        "영상·사진 발췌 및 크기·속도 조정, 자막·내레이션 추가",
        "공공누리 제1유형 안내 https://www.kogl.or.kr/info/licenseType1.do",
        "AI 음성 ElevenLabs Yooni · 음악 및 파도 효과음 OpenAI Sound",
    ]
    P("sources.txt").write_text(chr(10).join(rows), encoding="utf-8-sig")
    import av

    with av.open("travel.mp4") as video:
        v, a = video.streams.video[0], video.streams.audio[0]
        if (
            v.width != 1920
            or v.height != 1080
            or abs(float(a.duration * a.time_base) - N / F) > 0.1
        ):
            raise ValueError("Invalid clocks")
        v.thread_type = "AUTO"
        v.thread_count = 5
        if sum(1 for _ in video.decode(video=0)) != N:
            raise ValueError("Missing frames")
