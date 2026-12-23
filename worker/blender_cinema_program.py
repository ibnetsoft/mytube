"""Blender-side fixed UV facial detail and camera-aware soft lights."""
import bpy
from mathutils import Vector


def skin(head,data):
    mesh=head.data
    layer=mesh.uv_layers.new(name='AIR portrait')
    color=mesh.color_attributes.new(name='AIR face area',type='FLOAT_COLOR',domain='POINT')
    x,z,width,y=data['projection']
    for v in mesh.vertices:
        p=head.matrix_world@v.co
        u=(p.x-x)/width
        h=(p.z-z)/width
        # No projection through the back of the head or onto teeth or neck.
        weight=max(0,min(1,(1-(u/.258)**2-(h/.385)**2)*3,(y+.006-p.y)/.012))
        lip=max(0,min(1,((h+.272)/.092)**2+(u/.154)**2))
        color.data[v.index].color=(weight*lip,)*3+(1,)
    for loop in mesh.loops:
        p=head.matrix_world@mesh.vertices[loop.vertex_index].co
        layer.data[loop.index].uv=(.5+(p.x-x)/width,.5+(p.z-z)/width)
    mesh.uv_layers.active_index=0
    tex=bpy.data.images.load(data['detail'])
    tex.pack()
    for mat in mesh.materials:
        tree=mat.node_tree
        shader=next(node for node in tree.nodes if node.type=='BSDF_PRINCIPLED')
        base=shader.inputs['Base Color']
        original=base.links[0].from_socket
        uv=tree.nodes.new('ShaderNodeUVMap');uv.uv_map=layer.name
        image=tree.nodes.new('ShaderNodeTexImage');image.image=tex
        mask=tree.nodes.new('ShaderNodeVertexColor');mask.layer_name=color.name
        mix=tree.nodes.new('ShaderNodeMixRGB')
        tree.links.new(uv.outputs[0],image.inputs['Vector'])
        tree.links.new(mask.outputs[0],mix.inputs[0])
        tree.links.new(original,mix.inputs[1])
        tree.links.new(image.outputs[0],mix.inputs[2])
        tree.links.new(mix.outputs[0],base)
        shader.inputs['Specular IOR Level'].default_value=.3


def light_camera(scene,plan,cam):
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.eevee.taa_render_samples=32
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.38
    dark=plan['light'] in ('night','space')
    for light in scene.objects:
        if light.type=='LIGHT' and light.data.type=='SUN':
            light.data.energy*=.19 if plan['light']=='studio' else .46
            light.data.angle=.32
    at=sum((Vector((*a['at'],1.36)) for a in plan['actors']),Vector())/len(plan['actors'])
    for offset,watts,width,tint in [
            ((-1.25,-1.58,.86),102,1.54,(1,.88,.79)),
            ((1.6,-1.5,.25),39,1.75,(.7,.83,1)),
            ((1.15,1.03,1.15),174,1.05,(1,.82,.66))]:
        bpy.ops.object.light_add(type='AREA',location=at+Vector(offset))
        light=bpy.context.object
        light.data.energy=watts*(.42 if dark else 1)
        light.data.color=tint
        light.data.shape='DISK';light.data.size=width
        light.rotation_euler=(at-light.location).to_track_quat('-Z','Y').to_euler()
    # Focus follows the interpolated shot target, keeping the original framing.
    dof=cam.data.dof
    if scene.render.engine=='CYCLES':
        # Balance indirect light on skin and keep lens blur off hard cuts.
        scene.view_settings.exposure=-.25
        if len(plan['shots'])>1:scene.render.use_motion_blur=False
    dof.use_dof=True
    for i,shot in enumerate(plan['shots']):
        start=shot['start']
        end=plan['shots'][i+1]['start']-1 if i+1<len(plan['shots']) else scene.frame_end
        for frame in range(start,end+1):
            t=(frame-start)/max(1,end-start)
            span=shot['opening']['span']+(shot['closing']['span']-shot['opening']['span'])*t*t*(3-2*t)
            dof.focus_distance=span*cam.data.lens/cam.data.sensor_width
            dof.aperture_fstop=4.8 if span<1.9 else 6.3
            dof.keyframe_insert('focus_distance',frame=frame)
            dof.keyframe_insert('aperture_fstop',frame=frame)
