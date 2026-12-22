"""Index the user-supplied toolkit as reference data, never executable skills."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / 'resources/shorts/viral-toolkit'
SOURCE = BASE / 'source/Viral Shorts Toolkit with Free DeepSeek'
STYLES = [
    ('engineered_within_3d', '3D 기계·공학 해부', '3d', 'explain', 'Explain a mechanism through causal steps, cutaways, exploded views, meshed gears and readable energy or fluid paths. Preserve geometry and contact.'),
    ('minutephysics_explainer', '화이트보드·손그림 과학', 'illustration', 'explain', 'Pose a question, sketch an intuitive setup, compare alternatives and end with a visual proof. Use warm paper, charcoal marker strokes and sparse semantic colors; plan progressive editable diagrams.'),
    ('3d-map-explainer', '3D 지도·지리 설명', '3d', 'explain', 'Explain geography or sourced data with relief maps, cobalt blueprint panels, layered stickers, region fills and readable editable labels. Use source-grounded geography and measurements.'),
    ('fern_3d_documentary', '3D 미스터리·탐사 다큐', '3d', 'story_turn', 'Build an evidence-led investigation with atmospheric noir dioramas, restrained stylized figures, tactical maps and investigative overlays. Distinguish documented facts from reconstructions.'),
    ('all_answers_science', '과학·논리 퍼즐', 'minimal', 'explain', 'Present a paradox, its constraints, the intuitive trap and a step-by-step visual solution. Use navy blueprint diagrams, stable counters and amber/red/teal semantic coding.'),
    ('zelva_parallax_story', '2.5D 패럴랙스 스토리', 'illustration', 'story_turn', 'Build a consequential story turn with expressive ink-wash illustration, warm vintage colors and consistent characters. Plan genuinely separated foreground, subject and background with clean underlying artwork.'),
    ('zackd_films_explainer', '3D 원리·현상 설명', '3d', 'explain', 'Start with a precise what-if question, show short causal steps and close with an insight. Use uncluttered stylized 3D subjects, cutaways, X-ray shells and legible physical relationships.'),
    ('paint_explainer', '페인트·코믹 설명', 'illustration', 'explain', 'Explain a concise list or comparison using expressive flat-painted comic figures, simple backdrops and editable outlined stat callouts. Keep the top entry banner and subtitles readable.'),
    ('cgp-grey-style', '벡터 캐릭터·지식 설명', 'minimal', 'explain', 'Build a clear argument with deadpan conversational narration, original flat-vector characters, lecture panels, maps, charts and diagrams. Preserve logical cause and effect rather than decorative motion.'),
    ('vox_style_explainer', '뉴스·데이터 콜라주', 'illustration', 'explain', 'Answer a concrete sourced question through editorial mixed-media collage, maps, charts and yellow highlighter accents. Keep source attribution and editable text separate from image pixels.'),
    ('roblox_style_3d', '블록형 3D 이야기', '3d', 'story_turn', 'Tell an original consequential story using articulated block-shaped characters, expressive replaceable faces and simple coherent town sets. Favor stationary gestures, pose changes and motivated cuts.'),
    ('rick_clips_3d_explainer', '2D 캐릭터·3D 공간', 'illustration', 'explain', 'Explain one event with original comic ink-outline characters inside hand-painted contour-lined 3D environments. Preserve a coherent palette, contact shadows, layered depth and readable cause and reaction.'),
]

def main():
    categories = []
    for key, label, image_style, structure, direction in STYLES:
        source = SOURCE / 'Skills' / key / 'SKILL.md'
        data = source.read_bytes()
        categories.append(dict(id=key, label=label, image_style=image_style, structure=structure,
            direction=direction, source_path=source.relative_to(ROOT).as_posix(),
            source_sha256=hashlib.sha256(data).hexdigest()))
    catalog = dict(version=1, aspect_ratio='9:16', width=1080, height=1920,
        source_url='https://drive.google.com/file/d/1O5lrm205kmxRlieYL-kfSbaUzM5vnA7o/view',
        source_sheet='https://docs.google.com/spreadsheets/d/1-um6V4eJS3S_SCnU5RTNx1BvI73i38irUaRQpJw1Iuk/edit',
        archive_sha256=hashlib.sha256((BASE/'original.zip').read_bytes()).hexdigest(),
        categories=categories)
    (ROOT/'auth-web/lib/shortsResourceCatalog.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    (BASE/'manifest.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print(f'Indexed {len(categories)} Shorts categories; source hashes recorded.')

if __name__ == '__main__':
    main()
