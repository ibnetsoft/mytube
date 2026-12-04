"""Local QA preparation only: reuse existing pixels/audio, no generation or AE.
Not production artwork approval. Existing worker GIF and amplitude/HOLD code is used.
"""
from pathlib import Path
import sys,json,hashlib,shutil
from PIL import Image,ImageDraw
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root/'worker'))
from ambient_loop import prepare_gif,prepare_runtime,digest
from editor_face_motion import opacity_keys
from ae_mouth import amplitude_cues,decode_scene_audio
from ae_media_utils import ffmpeg

def main():
    out=Path(sys.argv[1]).resolve();out.mkdir(parents=True,exist_ok=True)
    old=root/'output/air-motion-phase1-review-20261204'
    frozen=json.loads((old/'frozen-local-recording.json').read_text(encoding='utf-8'));previous=json.loads((old/'existing-ae-prepared.json').read_text(encoding='utf-8'))
    source=old/'source.png';voice=old/'scene-recording.mp3';duration=frozen['recording']['clocks']['1']['end'];motion=frozen['face_motion']
    assert digest(voice)==frozen['recording']['audio']['metadata']['sha256']
    gif=prepare_gif(source,old/'environment.gif',out/'gif-prepared',region=[.85,.35,.96,.47],protected_regions=[[.32,.1,.68,.9]],role='environment',end_ms=4597)
    for f in gif['frames']:
        f['media_url']='https://fixture.invalid/'+f['local_path'];f['gcs_bucket']='local-fixture';f['gcs_path']=str((out/'gif-prepared'/f['local_path']).resolve())
    runtime=prepare_runtime(source,[gif],out/'gif-runtime',lambda:None,lambda f,p:shutil.copyfile(f['gcs_path'],p))
    # Technical state switch fixture, not a new production drawing/identity.
    state_b=out/'state-b-qa.png'
    with Image.open(source)as image:
        state=image.convert('RGBA');draw=ImageDraw.Draw(state);draw.rectangle((12,46,280,72),fill='#655080');draw.text((18,52),'STATE B / LOCAL QA ONLY',fill='white');state.save(state_b)
    gif_b=prepare_gif(state_b,old/'environment.gif',out/'gif-b-prepared',region=[.85,.35,.96,.47],protected_regions=[[.32,.1,.68,.9]],role='environment',end_ms=60000)
    for f in gif_b['frames']:
        f['media_url']='https://fixture.invalid/'+f['local_path'];f['gcs_bucket']='local-fixture';f['gcs_path']=str((out/'gif-b-prepared'/f['local_path']).resolve())
    prepare_runtime(state_b,[gif_b],out/'gif-b-runtime',lambda:None,lambda f,p:shutil.copyfile(f['gcs_path'],p))
    (out/'state-b.json').write_text(json.dumps({'source':str(state_b),'sha256':digest(state_b),'ambient':gif_b,'fixture_only':True}),encoding='utf-8')
    patches=[];size=Image.open(source).size
    def isolated(name,boxes):
        # Preserve the original files. Clip a versioned test copy to the exact
        # source-coordinate ROI used by the existing worker (exclusive right/bottom).
        layer=Image.new('RGBA',size)
        with Image.open(old/name)as image:
            for b in boxes:
                rect=tuple(round(v*size[i%2])for i,v in enumerate(b));layer.paste(image.crop(rect),rect)
        path=out/(name.replace('.png','-roi.png'));layer.save(path);return path
    mouth=motion['cues'][0];samples=decode_scene_audio(ffmpeg(),voice,0,duration)
    cues=amplitude_cues(samples,mouth['speech'],start=0,duration=duration,fps=24);keys=opacity_keys(cues,mouth['ranges'],24)
    assert keys==previous['cue_records'][0]['keys']
    for pose in ['closed','half','open']:
        p=isolated(pose+'.png',mouth['boxes']);patches.append({'pose':pose,'file':str(p),'sha256':digest(p),'keys':keys[pose]})
    blink=motion['cues'][1]
    for side,box in zip(['left','right'],blink['boxes']):
        p=isolated('blink.png',[box]);target=out/(side+'-blink-roi.png');shutil.copyfile(p,target);patches.append({'pose':side,'file':str(target),'sha256':digest(target),'keys':[]})
    expression=isolated('blink.png',blink['boxes'])
    (out/'preparation.json').write_text(json.dumps({'fixture_only':True,'real_production_artwork':False,'source':str(source),'source_sha256':digest(source),'voice':str(voice),'audio_sha256':digest(voice),'duration':duration,'frozen':frozen,'ambient':gif,'runtime':runtime,'patches':patches,'expression':{'file':str(expression),'sha256':digest(expression),'boxes':blink['boxes'],'description':'synthetic eyes-closed expression; existing eyelid pixels, not a newly generated character asset'},'local_review':{'kind':'synthetic_fixture_only','evidence':str(old/'decoded-contact-sheet.png'),'evidence_sha256':digest(old/'decoded-contact-sheet.png'),'observation':'Existing decoded frame 60 shows both closed eyes on the same synthetic face; mouth closed/half/open and isolated environment GIF are visible. Original source and PNG coordinates are retained.'},'generation_calls':0,'tts_calls':0,'after_effects_calls':0},ensure_ascii=False,indent=2),encoding='utf-8')
    print('Prepared existing GIF runtime and verified amplitude/HOLD keys; originals preserved')
if __name__=='__main__':main()
