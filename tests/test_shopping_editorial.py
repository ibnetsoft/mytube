import copy
import hashlib
import json
from PIL import Image,ImageDraw
import pytest
from worker.shopping_editorial import CONTRACT,concise_profile,studio_subject_box,validate_recipe


def test_studio_hint_removes_empty_border_but_does_not_mask_lifestyle_or_pale_products(tmp_path):
    source=tmp_path/'product.png';im=Image.new('RGB',(600,800),'#f4f3ef');ImageDraw.Draw(im).rectangle((150,200,450,700),fill='#232323');im.save(source)
    box=studio_subject_box(source)
    assert box['x']<150 and box['y']<200 and box['x']+box['width']>450 and box['y']+box['height']>700
    assert box['width']*box['height']<600*800*.6
    Image.new('RGB',(600,800),'#f4f3ef').save(source);assert studio_subject_box(source) is None
    Image.new('RGB',(600,800),'#343434').save(source);assert studio_subject_box(source) is None


def test_recipe_cannot_replace_recordings_rewrite_words_or_loop_source_footage(tmp_path):
    audio=tmp_path/'voice.wav';audio.write_bytes(b'approved recording');video=tmp_path/'product.mp4';video.write_bytes(b'original footage')
    sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
    recipe=dict(contract=CONTRACT,approved_excerpt_edit=True,audio_source=str(audio),audio_sha256=sha(audio),audio_duration=8,
        original_subtitles=[dict(text='Source words',start=2,end=4)],excerpts=[dict(text='Source words',start=2,end=4)],
        shots=[dict(kind='video',source=str(video),sha256=sha(video),start=0,end=2,source_start=1,source_end=3)])
    assert validate_recipe(recipe)==recipe
    for change in [dict(approved_excerpt_edit=False),dict(excerpts=[dict(text='Invented review',start=2,end=4)]),dict(shots=[{**recipe['shots'][0],'end':3}]),dict(shots=[{**recipe['shots'][0],'start':.1}])]:
        with pytest.raises(ValueError):validate_recipe({**recipe,**change})
    audio.write_bytes(b'replacement recording')
    with pytest.raises(ValueError,match='recording changed'):validate_recipe(recipe)


def test_profile_is_scoped_to_source_first_shopping_and_does_not_authorize_existing_audio_edits():
    for request in [{},{'web_brief':{}},{'web_brief':{'shopping_automation':{'format':'ugc_review'}}}]:
        assert concise_profile(request)==''
    profile=concise_profile({'web_brief':{'shopping_automation':{'source_strategy':'product_originals'}}})
    assert 'explicit edit authorization' in profile and 'first' not in concise_profile({})
