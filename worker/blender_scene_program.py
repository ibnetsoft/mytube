"""Trusted Blender program. User/model data is JSON, never executable Python."""
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector


def build(spec):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.engine='BLENDER_EEVEE_NEXT'
    scene.render.resolution_x=spec['size']['width'];scene.render.resolution_y=spec['size']['height']
    scene.render.resolution_percentage=100;scene.render.fps=spec['clock']['fps']
    scene.frame_start=1;scene.frame_end=spec['clock']['frames']
    scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False
    scene.render.filepath=str(Path(spec['directory'])/'frames'/'frame-')
    scene.world=bpy.data.worlds.new('AIR Studio world');scene.world.color=(.02,.025,.04)
    scene.view_settings.view_transform='Standard'
    if spec['settings']['template']=='script_3d':
        sys.path.insert(0,str(Path(__file__).resolve().parent))
        from blender_story_program import stage
        stage(scene,spec)
        scene.frame_set(1)
        bpy.ops.wm.save_as_mainfile(filepath=str(Path(spec['directory'])/'scene.blend'))
        bpy.ops.render.render(animation=True)
        return
    width=8*scene.render.resolution_x/scene.render.resolution_y
    accent=tuple(int(spec['direction']['accent_hex'][i:i+2],16)/255 for i in (1,3,5))
    def material(name,color):
        m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
        nodes=m.node_tree.nodes;nodes.clear();out=nodes.new('ShaderNodeOutputMaterial');e=nodes.new('ShaderNodeEmission')
        e.inputs['Color'].default_value=(*color,1);m.node_tree.links.new(e.outputs[0],out.inputs[0]);return m
    white=material('Text',(.91,.95,1));cyan=material('Accent',accent);muted=material('Muted',(.42,.55,.69))
    background=material('Background',(.008,.016,.033))
    def box(name,x,z,w,h,mat,y=0):
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z));o=bpy.context.object;o.name=name;o.dimensions=(w,.16,h)
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(mat)
        return o
    box('Backdrop',0,0,width+3,11,background,y=.5)
    bpy.ops.object.camera_add(location=(0,-20,0));camera=bpy.context.object
    camera.rotation_euler=(Vector((0,0,0))-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type='ORTHO';camera.data.ortho_scale=max(width,8);scene.camera=camera
    # Blender's ortho_scale is the horizontal span for landscape, vertical for portrait.
    if spec['settings']['motion']=='push_in':
        camera.data.keyframe_insert('ortho_scale',frame=1);camera.data.ortho_scale*=.97
        camera.data.keyframe_insert('ortho_scale',frame=scene.frame_end)
    font=bpy.data.fonts.load(spec['font']) if spec.get('font') else None
    def text(name,body,x,z,size=.3,mat=white,align='LEFT',maximum=None):
        curve=bpy.data.curves.new(name,'FONT');curve.body=body;curve.size=size;curve.align_x=align
        curve.space_character=1.05;curve.extrude=0
        if font:curve.font=font
        o=bpy.data.objects.new(name,curve);scene.collection.objects.link(o);o.location=(x,-.3,z);o.rotation_euler=(math.pi/2,0,0);o.data.materials.append(mat)
        bpy.context.view_layer.update()
        if maximum and o.dimensions.x>maximum:o.scale*=maximum/o.dimensions.x
        return o
    def reveal(o,at):
        end=min(scene.frame_end,max(2,at+7));scale=o.scale.copy();o.scale=(.001,.001,.001)
        o.keyframe_insert('scale',frame=max(1,at));o.scale=scale;o.keyframe_insert('scale',frame=end)
    left=-width/2+.55;usable=width-1.1
    text('Heading',spec['settings']['title'],left,3.05,.43,maximum=usable)
    box('Heading rule',0,2.72,usable,.025,cyan,y=-.15)
    lines=spec['fact_lines'];features=[lines[i] for i in spec['direction']['feature_indices']]
    portrait=width<8
    if spec['settings']['template']=='product_card':
        image=bpy.data.images.load(spec['image']);iw,ih=image.size
        maxw=usable if portrait else usable*.48;maxh=3.25 if portrait else 4.7
        h=min(maxh,maxw*ih/iw);w=h*iw/ih;x=0 if portrait else left+maxw/2;z=.65 if portrait else -.15
        bpy.ops.mesh.primitive_plane_add(size=2,location=(x,-.2,z),rotation=(math.pi/2,0,0));o=bpy.context.object;o.name='Original product image';o.scale=(w/2,h/2,1)
        m=bpy.data.materials.new('Original pixels');m.use_nodes=True;n=m.node_tree.nodes;n.clear()
        tex=n.new('ShaderNodeTexImage');tex.image=image;e=n.new('ShaderNodeEmission');out=n.new('ShaderNodeOutputMaterial')
        m.node_tree.links.new(tex.outputs['Color'],e.inputs['Color']);m.node_tree.links.new(e.outputs[0],out.inputs[0]);o.data.materials.append(m)
        x=left if portrait else .55;start=-1.65 if portrait else .85;maxtext=usable if portrait else usable*.46
        for i,line in enumerate(features):
            o=text('Feature '+str(i+1),line,x,start-i*.7,.29,maximum=maxtext)
            reveal(o,1+i*max(1,int(scene.frame_end*.16)))
    else:
        bars=spec['settings']['bars'];maximum=max(b['value'] for b in bars);step=usable/len(bars)
        for i,b in enumerate(bars):
            h=3.35*b['value']/maximum;x=left+step*(i+.5)
            o=box('Bar '+str(i),x,-1.55+h/2,step*.57,max(.012,h),cyan)
            target=o.scale.copy();center=o.location.z;o.scale.z=.001;o.location.z=-1.55
            o.keyframe_insert('scale',frame=1);o.keyframe_insert('location',frame=1)
            o.scale=target;o.location.z=center;o.keyframe_insert('scale',frame=max(2,int(scene.frame_end*.55)))
            o.keyframe_insert('location',frame=max(2,int(scene.frame_end*.55)))
            text('Value '+str(i),str(b['value']),x,-1.15+h,.24,align='CENTER',maximum=step*.85)
            text('Label '+str(i),b['label'],x,-2.05,.23,align='CENTER',maximum=step*.9)
        if features:text('Chart context',features[0],left,-2.85,.23,mat=muted,maximum=usable)
    scene.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(spec['directory'])/'scene.blend'))
    bpy.ops.render.render(animation=True)


if __name__=='__main__':
    build(json.loads(Path(sys.argv[sys.argv.index('--')+1]).read_text(encoding='utf-8')))
