import copy
import hashlib
import json
from pathlib import Path
import numpy as np
import pytest
from worker.shopping_motion import reviewed_mask, composite
from worker.audio_quality_review import qualifies_as_audio_review

def test_motion_is_inside_the_actual_scene_trim_without_looping_or_retiming():
    from worker.shopping_motion import motion_clock_frames
    assert motion_clock_frames(8,2.5)==(192,60,132,0)
    assert motion_clock_frames(8,2.5,5.334308390022674)==(192,60,68,64)
    assert motion_clock_frames(8,2.5,1)==(192,24,0,168)
    with pytest.raises(ValueError):motion_clock_frames(8,2.5,0)

def test_unrequested_blink_and_unknown_face_use_source_eyes_without_retiming():
    from worker.shopping_motion import blink_motion_weights
    values=[[.3,.3] for _ in range(24)]
    values[10]=[.05,.05];values[18]=None
    weights,excluded=blink_motion_weights([.3,.3],values)
    assert len(weights)==24
    assert weights[0]==1 and weights[10]==0 and weights[18]==0
    assert excluded==[10,18]
    assert np.all((weights>=0)&(weights<=1))
    with pytest.raises(ValueError):blink_motion_weights([float('nan'),.3],values)

def test_generated_white_glints_cannot_replace_the_source_eye_palette():
    from worker.shopping_motion import source_eye_palette
    source=np.array([[20,15,10],[80,65,50],[120,100,90]],dtype=np.uint8)
    donor=np.array([[0,0,0],[150,140,120],[255,255,255]],dtype=np.uint8)
    result=source_eye_palette(donor,source)
    assert np.array_equal(result,source)

def manifest():
    return {'contract':'shopping_protected_eyes/v1','source_sha256':'a'*64,'pixel_reviewed':True,
        'moving_part':'eye_apertures','canvas':[720,1280],
        'polygons':[[[315,169],[335,169],[340,174],[320,175]],[[385,169],[405,169],[410,174],[390,175]]]}

def test_fixed_garment_background_and_face_pixels_survive_every_donor_change():
    m=manifest();alpha=reviewed_mask(m,'a'*64,720,1280)
    rng=np.random.default_rng(12);source=rng.integers(0,256,(1280,720,3),dtype=np.uint8)
    for amount in (0,.25,1):
        donor=rng.integers(0,256,source.shape,dtype=np.uint8)
        result=composite(source,donor,alpha,amount)
        assert np.array_equal(result[alpha==0],source[alpha==0])
        assert np.array_equal(result[300:1100],source[300:1100])
        if amount==1:assert np.any(result[alpha>0]!=source[alpha>0])

@pytest.mark.parametrize('change',[{'source_sha256':'b'*64},{'pixel_reviewed':False},{'moving_part':'loose_rectangle'},
    {'polygons':[[[0,0],[719,0],[719,1279],[0,1279]]]*2}])
def test_unreviewed_wrong_source_or_loose_rectangles_are_rejected(change):
    m=manifest();m.update(change)
    with pytest.raises(ValueError):reviewed_mask(m,'a'*64,720,1280)

def test_transcript_only_generic_praise_or_no_audio_cannot_be_a_voice_quality_pass():
    assert not qualifies_as_audio_review({'heard_language':'Korean','transcript':[{'text':'목선'}],'observations':[]})
    assert not qualifies_as_audio_review({'heard_language':'unknown','transcript':[],'observations':[]})
    concrete={'heard_language':'Korean','transcript':[{'text':'목선'}], 'observations':[
        {'start':i,'end':i+1,'aspect':aspect,'heard_words':'목선','observation':'소리의 구체적 관찰','retake_required':False} for i,aspect in enumerate(['발음','억양','호흡'])]}
    assert qualifies_as_audio_review(concrete)
    assert not qualifies_as_audio_review(concrete,1)
    generic=copy.deepcopy(concrete)
    for item in generic['observations']:item.update(start=0,end=25)
    assert not qualifies_as_audio_review(generic)

def test_apparel_details_cannot_be_waived_with_generic_identity_approval_or_quality_notes():
    from worker.scene_video_generation import required_visual_identity_passed
    review={'anatomy_passed':True,'identity_passed':True,'notes':['fabric changed']}
    assert required_visual_identity_passed({},review) is True
    assert required_visual_identity_passed({'shopping_motion_policy':{}},review) is True
    spec={'shopping_motion_policy':{'contract':'shopping_motion_policy/v1'}}
    assert required_visual_identity_passed(spec,review) is False
    assert required_visual_identity_passed(spec,{**review,'face_geometry_passed':True,'product_details_passed':False}) is False
    assert required_visual_identity_passed(spec,{**review,'face_geometry_passed':True,'product_details_passed':True}) is True

def test_cached_praise_is_revalidated_instead_of_reusing_an_old_approval_flag():
    from worker.audio_quality_review import validate_acoustic_response
    raw={'observations':'{"heard_language":"Korean","transcript":[],"observations":[]}', 'qualified_audio_observations':True}
    checked=validate_acoustic_response(raw,25.7)
    assert checked['qualified_audio_observations'] is False
    assert raw['qualified_audio_observations'] is True
    assert checked['observations']==raw['observations']
