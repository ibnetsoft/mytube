"""Export EXISTING reviewed PNGs/receipts; never calls an image/voice generator.

The scene preparation process can persist `record` in its existing result and
package `files` for the native Worker. Missing files remain preparation_required.
"""
from pathlib import Path
import json
from PIL import Image
from air_motion_native import digest

def export_existing(request):
    from ae_mouth import amplitude_cues,decode_scene_audio
    from ae_media_utils import ffmpeg
    from editor_face_motion import opacity_keys
    source=request['source'];project=request['project_id'];scene=request['scene'];size=(source['width'],source['height']);prepared={'assets':[]};files={};missing=[]
    if any(k not in ('source','project_id','scene','face_motion','expressions','ambient','region_packages','layer_bindings')for k in request):raise ValueError('Unsupported preparation export field')
    def patch(sha,paths):
        matches=[Path(p)for p in paths if Path(p).is_file()and digest(p)==sha]
        if len(matches)!=1:
            missing.append({'sha256':sha,'reason':'동일 SHA의 검수된 PNG가 한 개 필요합니다.','prepare':'기존 씬 준비 결과의 full-canvas layer.png를 찾아 같은 원화의 receipt와 함께 내보내세요. Crop-only PNG/다른 원화로 대체하지 않습니다.'});return None
        file=matches[0]
        with Image.open(file)as image:
            if image.format!='PNG'or image.size!=size:missing.append({'file':str(file),'reason':'원화와 같은 캔버스의 PNG가 필요합니다.'});return None
        id='prepared-'+sha
        if id not in files:prepared['assets'].append({'id':id,'sha256':sha,'kind':'patch','width':size[0],'height':size[1],'parent':{'id':source['id'],'sha256':source['sha256']}});files[id]=str(file.resolve())
        return id
    face=request.get('face_motion')
    if face:
        value=face['input'];receipt=face['receipt'];voice=Path(face['voice_file'])
        if value.get('source_sha256')!=source['sha256']or digest(voice)!=face['voice_sha256']:raise ValueError('Existing face source/voice SHA changed')
        if len(value['cues'])!=len(receipt['cues'])or any(r.get('source_sha256')!=source['sha256']or r.get('render_review',{}).get('passed')is not True for r in receipt['cues']):raise ValueError('Existing source-bound face preparation receipt required')
        groups=[];samples=None
        for cue,r in zip(value['cues'],receipt['cues']):
            mouth=cue['mode']=='editor_mouth_motion';poses=['closed','half','open']if mouth else ['left','right']
            if mouth:
                if samples is None:samples=decode_scene_audio(ffmpeg(),voice,scene['start'],scene['end']-scene['start'])
                cues=amplitude_cues(samples,cue['speech'],start=scene['start'],duration=scene['end']-scene['start'],fps=24);keys=opacity_keys(cues,cue['ranges'],24)
            else:keys={pose:[]for pose in poses}
            if len(r['patches'])!=len(poses):raise ValueError('Existing face pose receipt mismatch')
            groups.append([{'pose':pose,'assetId':patch(sha,face['patch_files']),'keys':keys[pose]}for pose,sha in zip(poses,r['patches'])])
        prepared['motion']={'input':value,'receipt':receipt,'audioSha256':face['voice_sha256'],'patches':groups}
    expression=request.get('expressions')
    if expression:
        receipt=expression['receipt'];cues=receipt['cues']if receipt.get('version')==2 else[receipt]
        if any(c.get('reviewed')is not True or c.get('source_sha256')!=source['sha256']for c in cues):raise ValueError('Existing expression preparation review required')
        prepared['expressions']={'input':expression['input'],'receipt':receipt,'patches':[{'assetId':patch(c['patch_sha256'],expression['patch_files']),'boxes':boxes}for c,boxes in zip(cues,expression['boxes'])]}
    if request.get('ambient'):
        prepared['ambient']=[]
        for item in request['ambient']:
            if item['loop']['source_sha256']!=source['sha256']:raise ValueError('Existing GIF source SHA changed')
            prepared['ambient'].append({'loop':item['loop'],'gifSha256':item['gif_sha256'],'frameAssetIds':[patch(f['sha256'],item['frame_files'])for f in item['loop']['frames']]})
    if request.get('layer_bindings'):
        # Raw PSD references/mask hashes must come from the reviewed M005
        # binding export; this exporter never estimates a layer/face transform.
        prepared['bindings']=request['layer_bindings']['bindings']
        for a in request['layer_bindings']['assets']:
            file=Path(request['layer_bindings']['files'][a['id']])
            if digest(file)!=a['sha256']:raise ValueError('PSD binding PNG SHA changed')
            prepared['assets'].append(a);files[a['id']]=str(file.resolve())
    if request.get('region_packages'):
        prepared['regions']=[]
        for item in request['region_packages']:
            if item['receipt'].get('state')!='approved':raise ValueError('Existing approved region layer package required')
            prepared['regions'].append(item['package'])
            for a in item['assets']:
                file=Path(item['files'][a['id']])
                if digest(file)!=a['sha256']:raise ValueError('Region package PNG/mask SHA changed')
                prepared['assets'].append(a);files[a['id']]=str(file.resolve())
    if missing:return {'state':'preparation_required','missing':missing}
    record={'project_id':project,'scene_number':scene['number'],'metadata':{'kind':'air_motion_preparation','cut_id':scene['cut_id'],'source_sha256':source['sha256'],'state':'prepared','enabled':True,'result':{'air_motion_prepared':prepared},'output_approval':False}}
    return {'state':'prepared','record':record,'files':files}

if __name__=='__main__':
    import sys
    result=export_existing(json.loads(Path(sys.argv[1]).read_text(encoding='utf-8')));Path(sys.argv[2]).write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
