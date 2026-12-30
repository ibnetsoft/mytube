"""Resolve the grounded shortlist to real, attributable visual assets."""

import concurrent.futures as cf
import json
import math
import os
import re
import subprocess
from io import BytesIO
from pathlib import Path
from urllib.parse import urlparse

import cv2
import requests
from bs4 import BeautifulSoup
from PIL import Image, ImageDraw, ImageOps

KOGL = "https://www.kogl.or.kr"
COMMONS = "https://commons.wikimedia.org/w/api.php"
HEADERS = {
    "User-Agent": "AIRStudioTravel/1.0 (travel video production; https://mytube.vercel.app/)"
}


def read(file):
    return json.loads(Path(file).read_text(encoding="utf8"))


def distance(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, [*a, *b])
    return 12742 * math.asin(
        min(
            1,
            math.hypot(
                math.sin((lat1 - lat2) / 2),
                math.sqrt(math.cos(lat1) * math.cos(lat2))
                * math.sin((lon1 - lon2) / 2),
            ),
        )
    )


def coord(row):
    point = float(row["lat"]), float(row["lon"])
    if not (abs(point[0]) <= 90 and abs(point[1]) <= 180):
        raise ValueError("Invalid coordinates")
    return point


def compact(text):
    return re.sub(r"[^가-힣a-z0-9]", "", text.lower())


def places(hotel, research, search):
    home = coord(hotel.get("geo") or dict(zip(("lat", "lon"), research["hotel"])))
    result = []
    for p in research["places"][:18]:
        try:
            name = p["name"].strip()
            if (
                not 2 <= len(name) <= 32
                or not isinstance(p["facts"], str)
                or not p["facts"].strip()
            ):
                continue
            matches = [
                i
                for i, d in enumerate(search)
                if d["refs"] and compact(name) in compact(d["text"])
            ]
            if not matches:
                continue
            pos = coord(p)
            if not 0.08 <= distance(home, pos) <= 35 or any(
                distance(pos, coord(x)) < 0.25 or compact(name) == compact(x["name"])
                for x in result
            ):
                continue
            result.append(
                dict(p, name=name, source=matches[0], km=round(distance(home, pos), 1))
            )
        except (IndexError, KeyError, TypeError, ValueError):
            continue
    return home, sorted(result, key=lambda p: p["km"])


def get(url, limit=4500000, **kw):
    with requests.get(
        url, headers=HEADERS, allow_redirects=False, timeout=(6, 16), stream=True, **kw
    ) as r:
        if r.status_code != 200:
            raise ValueError("HTTP " + str(r.status_code))
        buf = bytearray()
        for b in r.iter_content(65536):
            buf.extend(b)
            if len(buf) > limit:
                raise ValueError("Asset too large")
        return bytes(buf)


def kogl(p):
    name = compact(p["name"])
    with requests.post(
        KOGL + "/search/ajaxRecommendSearchList.do",
        data=dict(
            startCount="0",
            listCount="45",
            query=p["name"],
            division="video",
            sort="ddate",
            searchPageType="S",
            requery="",
            rt="",
            orgCd="",
            startDate="",
            endDate="",
            atcTypeCode="",
            reSearch="",
            pageType="",
            searchAiTypeAddChc="",
        ),
        allow_redirects=False,
        timeout=12,
    ) as page:
        page.raise_for_status()
        soup = BeautifulSoup(page.content.decode(), "html.parser")
    out = []
    for a in soup.select("a[title][href]"):
        title = a["title"]
        code = re.search(r"recommendIdx=(\d+)", a["href"])
        if (
            not code
            or not a.select_one('img[alt="제1유형 마크"]')
            or name not in compact(title)
            or "세로" in title
        ):
            continue
        out.append((code[1], title))
    return out


def video(item):
    code, title = item
    url = KOGL + "/recommend/recommendDivView.do?division=video&recommendIdx=" + code
    d = BeautifulSoup(get(url).decode(), "html.parser")
    s = " ".join(d.stripped_strings)
    if "제1유형:출처표시" not in re.sub(r"\s+", "", s) or compact(title) not in compact(
        s
    ):
        return
    agency = re.search(r"([가-힣 A-Za-z0-9·()]{2,55})이\(가\) 보유한", s)
    if not agency:
        return
    owner = agency[1].strip().split("공공누리 유형")[-1].split("저작물")[-1].strip()
    year = re.search(r"촬영연도\s*:\s*(\d{4})", s)
    src = d.select_one("iframe#videoFrame")["src"]
    if not re.fullmatch("/movie/[a-zA-Z0-9/_-]+", src):
        return
    body = get(KOGL + src).decode()
    link = re.search(
        r"videoObj.src = '(/movie/upload/encoding/video/[\w/.-]+\.mp4)'", body
    )
    if not link:
        return
    path = Path("k" + code + ".mp4")
    if not path.exists():
        part = path.with_suffix(".partial")
        try:
            with (
                requests.get(
                    KOGL + link[1], stream=True, timeout=(6, 25), allow_redirects=False
                ) as r,
                part.open("wb") as f,
            ):
                if (
                    r.status_code != 200
                    or int(r.headers.get("content-length", 0)) > 160_000_000
                ):
                    return
                for chunk in r.iter_content(262144):
                    f.write(chunk)
                    if f.tell() > 160_000_000:
                        return
            subprocess.run(
                [
                    os.environ["FF"],
                    "-nostdin",
                    "-v",
                    "error",
                    "-protocol_whitelist",
                    "file",
                    "-f",
                    "mov",
                    "-i",
                    str(part),
                    "-t",
                    "75",
                    "-map",
                    "0:v:0",
                    "-an",
                    "-c:v",
                    "copy",
                    str(path),
                ],
                check=True,
                timeout=55,
            )
        finally:
            part.unlink(missing_ok=True)
    cap = cv2.VideoCapture(str(path))
    sec = cap.get(7) / max(cap.get(5), 1)
    cap.release()
    if sec < 8:
        return
    return dict(
        file=path.name,
        seconds=sec,
        title=title,
        url=url,
        author=owner,
        license="공공누리 제1유형",
        year=year[1] if year else "",
    )


def plain(value):
    return " ".join(BeautifulSoup(value, "html.parser").stripped_strings)[:200]


def commons(p, videos=False):
    lat, lon = coord(p)
    params = dict(
        action="query",
        format="json",
        generator="geosearch",
        ggscoord=f"{lat}|{lon}",
        ggsradius=850,
        ggslimit=32,
        ggsnamespace=6,
        prop="imageinfo|coordinates",
        iiprop="url|extmetadata|size",
        iiurlwidth=1600,
    )
    if videos:
        # Commons geosearch is mostly stills. Query by the full English place name as well.
        term = re.sub(r"[^\w -]", "", str(p.get("english") or p["name"]))[:60]
        if len(term) < 4:
            return []
        params = {k: v for k, v in params.items() if not k.startswith("ggs")}
        params.update(
            generator="search",
            gsrsearch=f'"{term}" filetype:video',
            gsrnamespace=6,
            gsrlimit=8,
        )
    pages = json.loads(get(COMMONS, params=params)).get("query", {}).get("pages", {})
    out = []
    for key, row in list(pages.items())[:14]:
        try:
            i = row["imageinfo"][0]
            meta = i["extmetadata"]
            if (
                i["width"] < 850
                or i["width"] < i["height"]
                or not i["url"]
                .lower()
                .endswith((".webm", ".ogv") if videos else (".jpg", ".jpeg"))
            ):
                continue
            license = plain(meta["LicenseShortName"]["value"])
            if not re.fullmatch(
                r"(CC BY [234]\.0|CC0(?: 1\.0)?|Public domain)", license
            ):
                continue
            title = row["title"]
            description = plain(meta.get("ImageDescription", {}).get("value", ""))
            near = any(
                distance(coord(c), coord(p)) < 0.72 for c in row.get("coordinates", [])
            )
            if not near and not any(
                len(compact(n)) >= 3
                and compact(n) in compact(title + " " + description)
                for n in [p["name"], p.get("english", "")]
            ):
                continue
            author = plain(meta["Artist"]["value"])
            if not author:
                continue
            if videos:
                link = i["url"]
                if not link.startswith("https://upload.wikimedia.org/"):
                    continue
                if row.get("coordinates") and not near:
                    continue
                dest = Path("w" + str(int(key)) + ".mp4")
                part = dest.with_suffix(".partial")
                try:
                    if not dest.exists():
                        part.write_bytes(get(link, 95_000_000))
                        subprocess.run(
                            [
                                os.environ["FF"],
                                "-v",
                                "error",
                                "-nostdin",
                                "-protocol_whitelist",
                                "file",
                                "-f",
                                "matroska" if link.lower().endswith(".webm") else "ogg",
                                "-i",
                                str(part),
                                "-an",
                                "-t",
                                "75",
                                "-map",
                                "0:v:0",
                                "-vf",
                                "scale=1280:-2",
                                "-c:v",
                                "libx264",
                                "-preset",
                                "veryfast",
                                str(dest),
                            ],
                            timeout=125,
                            check=True,
                        )
                    cap = cv2.VideoCapture(str(dest))
                    sec = cap.get(7) / max(cap.get(5), 1)
                    cap.release()
                    if sec >= 8:
                        out.append(
                            dict(
                                file=dest.name,
                                seconds=sec,
                                title=title,
                                author=author,
                                license=license,
                                licenseUrl=meta.get("LicenseUrl", {}).get("value", ""),
                                url=i["descriptionurl"],
                            )
                        )
                except (
                    ValueError,
                    requests.RequestException,
                    subprocess.SubprocessError,
                ):
                    pass
                finally:
                    part.unlink(missing_ok=True)
                if len(out) >= 3:
                    break
                continue
            dest = Path("w" + str(int(key)) + ".jpg")
            for link in dict.fromkeys([i.get("thumburl"), i["url"]]):
                if (
                    not link
                    or urlparse(link).hostname != "upload.wikimedia.org"
                    or not link.startswith("https://")
                ):
                    continue
                try:
                    img = Image.open(BytesIO(get(link, 18000000)))
                    if img.width * img.height > 45_000_000:
                        continue
                    img.thumbnail((2304, 1536))
                    img.convert("RGB").save(dest, quality=92)
                    break
                except Exception:
                    continue
            if dest.exists():
                out.append(
                    dict(
                        file=dest.name,
                        title=title,
                        author=author,
                        license=license,
                        licenseUrl=meta.get("LicenseUrl", {}).get("value", ""),
                        url=i["descriptionurl"],
                    )
                )
            if len(out) >= 4:
                break
        except (KeyError, IndexError, TypeError, ValueError):
            continue
    return out


def safe(fn, value, default=None):
    try:
        return fn(value)
    except Exception as exc:
        print(fn.__name__, type(exc).__name__, flush=True)
        return default


def collect():
    hotel = read("hotel.json")
    home, stops = places(hotel, read("research.json"), read("search.json"))
    with cf.ThreadPoolExecutor(3) as pool:

        def query(p):
            return (
                safe(kogl, p, [])
                if 32.8 <= home[0] <= 39 and 124 <= home[1] <= 132
                else []
            )

        opts = list(pool.map(query, stops))

        def getvideos(items):
            if not items:
                return []
            items = sorted(items, key=lambda pair: "드론" not in pair[1])
            order = list(dict.fromkeys([0, len(items) // 2, len(items) - 1, 1, 2]))
            found = []
            for j in order:
                if j < len(items) and (v := safe(video, items[j])):
                    found.append(v)
                if len(found) == 4:
                    break
            return found

        def media(pair):
            p, items = pair
            assets = getvideos(items)
            if not assets and not (32.8 <= home[0] <= 39 and 124 <= home[1] <= 132):
                assets = safe(lambda x: commons(x, True), p, [])
            if len(assets) < 2:
                assets += safe(commons, p, [])
            return dict(p, assets=assets)

        found = list(pool.map(media, zip(stops, opts)))
    used = set()
    for p in found:
        p["assets"] = [v for v in p["assets"] if v["file"] not in used]
        used.update(v["file"] for v in p["assets"])
    found = [p for p in found if p["assets"]]
    rooms = [p.name for p in sorted(Path().glob("room*.jpg"))]
    data = dict(home=home, stops=found, rooms=rooms)
    Path("available.json").write_text(
        json.dumps(data, ensure_ascii=False), encoding="utf8"
    )
    print([(p["name"], len(p["assets"])) for p in found], flush=True)
    if len(found) < 2:
        return
    files = rooms + [a["file"] for p in found for a in p["assets"]]
    sheet = Image.new("RGB", (1080, ((len(files) + 2) // 3) * 215), "#13171d")
    for j, f in enumerate(files):
        x = j % 3 * 360
        y = j // 3 * 215
        if f.endswith(".mp4"):
            cap = cv2.VideoCapture(f)
            cap.set(1, int(cap.get(7) * 0.38))
            ok, b = cap.read()
            cap.release()
            if not ok:
                raise ValueError("Invalid video")
            im = Image.fromarray(b[:, :, ::-1])
        else:
            im = Image.open(f)
        sheet.paste(ImageOps.contain(im, (355, 190)), (x, y))
        ImageDraw.Draw(sheet).text((x + 3, y + 191), f, fill="white", font_size=18)
    sheet.save("available.jpg", quality=86)


if __name__ == "__main__":
    collect()
