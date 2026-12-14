"""Original story animation planning; generated media remains a later verified step."""
STYLE = 'story_animation_2d'
TASK = '''[2D STORY ANIMATION — confirmed automatic-production profile]
Write an ORIGINAL short story, clear setup -> consequential escalation -> comic/emotional payoff.
Keep the confirmed total duration; chapter_minutes is a maximum, never permission to extend a short episode.
Use a small named cast, coherent flat 2D ink/cel art, stable distinct faces/costumes and reusable spaces.
visual_action contains unspoken visible events. Dialogue is concise and conversational; avoid narrating
visible actions, senior-narration quotas and one face crop per utterance. Silent reaction cuts are valid.
Use relationship shots, motivated detail/close/reverse shots, no crowded mandatory full cast per image.
Characters stay planted: brief hand/finger, head, gaze/face actions, newly drawn pose changes and
motivated cuts. No running cycles, sliding posed bodies or background-containing moving crops.
Every scene is one focal event, with explicit before/action/contact/result where relevant. Budget speech,
reading, action and motivated silence together. Approximately .17s between actual spoken end/onset,
never extra file-boundary silence or speed-up. Music is not a mandatory dialogue/cut clock.
Canonical speaker names/confirmed gender belong in metadata, never spoken text or subtitles.
Plan scene-specific Foley/editorial accents separately; actual audio and visual reviews are later evidence.
Reference videos describe a format only; do not copy their actors, characters, plot, dialogue, logos or music.
Add characters:[{name,gender,role,character_design}] to the result, covering every named speaker.
Use source-confirmed gender and distinct reusable character_design (face features, proportions, palette, clothing).
Add target_duration_seconds to every scene and make their sum match the confirmed duration.
Do not claim images, voice performances or final media already exist.'''

def applies(request):
    return request.get('script_style') == STYLE

def validate(value, request):
    if not applies(request): return
    scenes = value.get('scenes', [])
    target = request.get('duration_seconds') or request.get('duration_minutes', 3) * 60
    if not scenes or any(type(s.get('target_duration_seconds')) not in (int, float) or not 0 < s['target_duration_seconds'] <= 45 for s in scenes):
        raise ValueError('2D 이야기의 씬별 발화·행동 시간 예산이 필요합니다.')
    if abs(sum(s['target_duration_seconds'] for s in scenes)-target) > .1:
        raise ValueError('2D 이야기의 씬 시간 예산 합계가 확정 길이와 다릅니다.')
    roster=value.get('characters')
    if not isinstance(roster,list) or not roster or len(roster)>30 or any(not isinstance(c,dict) or not all(isinstance(c.get(k),str) and c[k].strip() for k in ('name','gender','role','character_design')) for c in roster):
        raise ValueError('실제 화자 이름·성별·역할·고정 인물 디자인 목록이 필요합니다.')
    names=[c['name'] for c in roster]
    if len(names)!=len(set(names)) or any(b.get('speaker') not in names for s in scenes for b in s.get('spoken_blocks',[]) if b.get('kind')=='dialogue'):
        raise ValueError('모든 대사 화자를 같은 고유 인물 이름에 연결하세요.')


def script_step_input(context):
    """Bound the Windows stdin payload for a confirmed 2D story's script and review."""
    import hashlib
    settings=context.get('confirmed_settings') or {}
    if not applies(settings):
        return None
    data=dict(context,confirmed_settings=dict(settings))
    guide=context.get('production_guidance','')
    approved=context.get('approved_guidance','')
    if data['confirmed_settings'].get('_approved_guidance') == approved:
        data['confirmed_settings'].pop('_approved_guidance',None)
    if guide:
        data['production_guidance_sha256']=hashlib.sha256(guide.encode()).hexdigest()
        data['approved_guidance']=approved.replace(guide,'[production_guidance]',1)
        # This step writes the fictional script. Keep production, direction, completion,
        # sound and voice rules. Exclude other series, delivery docs and incident logs.
        data['production_guidance']=guide.partition('\n# 연출 수정 이력')[0]
    return data
