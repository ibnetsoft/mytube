"""Blender-side orthographic albedo bakes, one per approved adult rig."""
import bpy
import json
import sys
from math import pi
from pathlib import Path

folder, dest = map(Path,sys.argv[sys.argv.index('--')+1:])
for model in json.loads((dest/'models.json').read_text()):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.render.fps=24
    bpy.ops.import_scene.gltf(filepath=str(folder/(model+'.glb')))
    rig=next(o for o in scene.objects if o.type=='ARMATURE')
    rig.animation_data_clear()
    for b in rig.pose.bones:
        b.matrix_basis.identity()
    for o in scene.objects:
        if o.type!='MESH':continue
        if o.name not in ('Hair','Body','Skin_original','Outfit_original'):
            o.hide_render=True
            continue
        for mat in o.data.materials:
            tree=mat.node_tree
            node=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
            col=node.inputs['Base Color']
            if col.is_linked:
                tree.links.new(col.links[0].from_socket,node.inputs['Emission Color'])
            node.inputs['Emission Strength'].default_value=1
    bpy.context.view_layer.update()
    eyes=[rig.matrix_world@rig.data.bones['mixamorig:'+s+'Eye'].head_local for s in ('Left','Right')]
    center=(eyes[0]+eyes[1])/2
    scale=(eyes[0]-eyes[1]).length*3.8
    height=center.z-scale*.063
    bpy.ops.object.camera_add(location=(center.x,-2,height),rotation=(pi/2,0,0))
    cam=scene.camera=bpy.context.object
    cam.data.type='ORTHO'
    cam.data.ortho_scale=scale
    scene.view_settings.view_transform='Standard'
    scene.render.resolution_x=scene.render.resolution_y=512
    scene.render.resolution_percentage=100
    scene.eevee.taa_render_samples=8
    scene.render.filepath=str(dest/(model+'.png'))
    bpy.ops.render.render(write_still=True)
    (dest/(model+'.json')).write_text(json.dumps([center.x,height,scale,center.y]))
