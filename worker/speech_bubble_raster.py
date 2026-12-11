"""Rasterize editable bubble source into one transparent, content-addressed PNG."""
import hashlib
import json
import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

CONTRACT = 'bubble_png/v1'
FONTS = Path(__file__).resolve().parents[1] / 'auth-web' / 'public' / 'fonts'


def _font(name):
    # Use bundled fonts on every machine; never silently use a missing-glyph font.
    file = 'BlackHanSans-Regular.ttf' if str(name).startswith('BlackHan') else 'DoHyeon-Regular.ttf' if str(name).startswith('DoHyeon') else 'NotoSansKR-Bold.ttf'
    path = FONTS / file
    if not path.is_file():
        raise ValueError('Missing bubble font: ' + file)
    return path


def _outline(center, size, target, style):
    x, y = center
    rx, ry = size[0] / 2, size[1] / 2
    dx, dy = (target[0] - x, target[1] - y) if target else (0, 0)
    angle = math.atan2(dy / ry, dx / rx)
    tail = target is not None and style not in ('thought', 'narration') and math.hypot(dx / rx, dy / ry) > 1
    half = min(.14, 18 / max(1, math.hypot(rx * math.sin(angle), ry * math.cos(angle)))) if tail else 0
    steps = 40 if style == 'shout' else 24 if style == 'reaction' else 160
    points = []
    for i in range(steps + 1):
        q = angle + half + (math.pi * 2 - half * 2) * i / steps
        co, si = math.cos(q), math.sin(q)
        if style in ('rounded', 'narration', 'electronic'):
            power = .45 if style == 'rounded' else .3 if style == 'electronic' else .05
            px, py = rx * math.copysign(abs(co) ** power, co), ry * math.copysign(abs(si) ** power, si)
        else:
            radius = .94 + .06 * math.cos(q * 10) if style == 'thought' else 1
            px, py = rx * co * radius, ry * si * radius
        if style in ('shout', 'reaction') and i % 2:
            px *= .86; py *= .86
        points.append([x + px, y + py])
    if tail:
        points.append(list(target))
    return points


def _dashed(draw, points, color, width, scale, pattern=(12, 8)):
    # Maintain dash phase through vertices and the tail.
    distance = 0
    for a, b in zip(points, points[1:] + points[:1]):
        length = math.dist(a, b)
        at = 0
        while at < length:
            period = sum(pattern) * scale; on = pattern[0] * scale
            phase = distance % period
            step = min(length - at, (on if phase < on else period) - phase)
            if phase < on:
                draw.line([(a[0] + (b[0] - a[0]) * at / length, a[1] + (b[1] - a[1]) * at / length),
                           (a[0] + (b[0] - a[0]) * (at + step) / length, a[1] + (b[1] - a[1]) * (at + step) / length)], fill=color, width=width)
            at += max(step, .001); distance += max(step, .001)


def rasterize(graphic, directory, canvas=(1920, 1080), preset=False):
    """Keep the input dict intact. PNG bounds include the complete reviewed tail."""
    width, height = canvas
    editor = graphic.get('geometry') if preset else None
    rays = []; stroke = 3; dash = (12, 8) if graphic.get('bubble_style', graphic.get('style')) == 'whisper' else None
    background = (255, 254, 247, 255); leading = 1.16
    if editor:
        sx, sy = width / 1920, height / 1080
        points = [[p[0] * sx, p[1] * sy] for p in editor['body']]
        rays = [[[p[0] * sx, p[1] * sy] for p in ray] for ray in editor['rays']]
        center = [editor['x'] * sx, editor['y'] * sy]
        w = max(p[0] for p in points) - min(p[0] for p in points)
        h = max(p[1] for p in points) - min(p[1] for p in points)
        size = editor['font'] * sy; lines = editor['lines']; font_path = _font(None)
        stroke = editor['stroke'] * sy; dash = [v * sy for v in editor['dash']] if editor.get('dash') else None
        color = (10, 10, 10, 255); padding = 0; background = (255, 255, 255, 255); leading = 1.2
    elif preset:
        background = (255, 255, 255, 255)
        box = graphic['box']; x, y = box[0] * width, box[1] * height
        w, h = (box[2] - box[0]) * width, (box[3] - box[1]) * height
        center = [x + w / 2, y + h / 2]
        style = graphic['style']; color = (10, 10, 10, 255)
        points = _outline(center, [w, h], [graphic['speaker_anchor'][0] * width, graphic['speaker_anchor'][1] * height], style)
        padding = max(16, height * .022, min(w, h) * .16)
        size = max(26, min(height * .039, h * .3))
        lines = None; font_path = _font(None)
    else:
        center = [graphic['layout']['center'][0] * width, graphic['layout']['center'][1] * height]
        points = graphic['points']; style = graphic.get('bubble_style', 'dialogue')
        settings = graphic.get('style') or {}; font_path = _font(settings.get('font'))
        color = tuple(round(max(0, min(1, n)) * 255) for n in settings.get('fill', [.082, .106, .133])) + (255,)
        size = graphic['font_size']; lines = graphic['lines']
        w, h = graphic['layout']['size'][0] * width, graphic['layout']['size'][1] * height
        padding = min(w * .14, h * .12)
    if not points or not str(graphic.get('text', '')).strip():
        raise ValueError('Empty bubble artwork')
    scale = 2
    measure = ImageDraw.Draw(Image.new('RGBA', (1, 1)))
    # Fit actual font metrics, preserving every original character and explicit newline.
    for _ in range(40):
        font = ImageFont.truetype(str(font_path), max(1, round(size * scale)))
        if preset and not editor:
            lines = []
            for paragraph in str(graphic['text']).split('\n'):
                line = ''
                for char in paragraph:
                    if line and measure.textlength(line + char, font=font) > (w - padding * 2) * scale:
                        lines.append(line); line = ''
                    line += char
                lines.append(line)
        boxes = [measure.textbbox((0, 0), line, font=font) for line in lines]
        if max((b[2] - b[0] for b in boxes), default=0) <= (w - padding * 2) * scale and len(lines) * size * leading <= h - padding * 2:
            break
        size *= .94
    else:
        raise ValueError('Bubble text does not fit reviewed box')
    envelope = points + [p for ray in rays for p in ray]
    margin = max(4, math.ceil(stroke / 2) + 2)
    left = math.floor(min(p[0] for p in envelope) - margin); top = math.floor(min(p[1] for p in envelope) - margin)
    right = math.ceil(max(p[0] for p in envelope) + margin); bottom = math.ceil(max(p[1] for p in envelope) + margin)
    image = Image.new('RGBA', ((right - left) * scale, (bottom - top) * scale))
    draw = ImageDraw.Draw(image)
    polygon = [((p[0] - left) * scale, (p[1] - top) * scale) for p in points]
    for ray in rays:
        draw.polygon([((p[0] - left) * scale, (p[1] - top) * scale) for p in ray], fill=(10, 10, 10, 255))
    draw.polygon(polygon, fill=background)
    outline_color = (10, 10, 10, 255) if preset else (21, 27, 34, 255)
    if stroke and dash:
        _dashed(draw, polygon, outline_color, max(1, round(stroke * scale)), scale, dash)
    elif stroke:
        draw.line(polygon + polygon[:1], fill=outline_color, width=max(1, round(stroke * scale)), joint='curve')
    for i, line in enumerate(lines):
        draw.text(((center[0] - left) * scale, (center[1] - top + (i - (len(lines) - 1) / 2) * size * leading) * scale), line, font=font, fill=color, anchor='mm')
    image = image.resize((right - left, bottom - top), Image.Resampling.LANCZOS)
    # Include actual pixels in the name, so font/layout/text changes cannot reuse stale art.
    sha = hashlib.sha256(image.tobytes() + json.dumps(image.size).encode()).hexdigest()
    directory = Path(directory); directory.mkdir(parents=True, exist_ok=True)
    path = directory / (sha + '.png'); image.save(path)
    return {'contract': CONTRACT, 'file': str(path.resolve()), 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
            'origin': [left, top], 'size': list(image.size), 'anchor': [center[0] - left, center[1] - top]}


def prepare_plan(plan, directory):
    for graphic in (plan.get('wuxia_runtime') or {}).get('graphics', {}).values():
        if graphic.get('kind') == 'speech_bubble':
            graphic['bubble_image'] = rasterize(graphic, directory)
    cues = (plan.get('speech_bubbles') or {}).get('bubbles', [])
    if not cues:
        return
    canvas = (plan['output']['width'], plan['output']['height'])
    for cue in cues:
        cue['bubble_image'] = rasterize(cue, directory, canvas, preset=True)
