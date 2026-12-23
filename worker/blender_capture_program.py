"""Bind a CC BY head scan to the facial deformation cage of a fictional actor."""
import bpy
from mathutils import Vector, geometry
from mathutils.bvhtree import BVHTree
from math import sin


def sat(t):
    return min(1.,max(0.,t))


def fit_scan(head,scan):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=scan['mesh'],use_anim=False,use_image_search=False)
    added=set(bpy.data.objects)-before
    source=next(o for o in added if o.type=='MESH')
    mesh=source.data
    mesh.calc_loop_triangles()
    # Coordinates fitted to the nose bridge and eye line of the pinned actor.
    pts=[source.matrix_world@v.co*50+Vector((0,.0111,1.38035)) for v in mesh.vertices]
    if len(pts)!=8844 or len(head.data.vertices)!=1621:raise ValueError('Scan topology mismatch')
    triangles=mesh.loop_triangles
    bvh=BVHTree.FromPolygons(pts,[t.vertices[:] for t in triangles],all_triangles=True)
    uv=mesh.uv_layers.active.data
    target=head.data
    layer=target.uv_layers.new(name='AIR registered scan')
    target.uv_layers.active_index=0
    mask=target.color_attributes.new(name='Scan coverage',type='FLOAT_COLOR',domain='POINT')
    coords=[]
    fitted=0
    for v in target.vertices:
        x,y,z=v.co
        # Preserve animated lips, eyelid margins, eyeballs, hairline and jaw seam.
        eyes=((abs(x)-.034)/.026)**2+((z-1.683)/.0135)**2
        lips=(x/.033)**2+((z-1.612)/.013)**2
        w=min(sat((1-(x/.075)**2-((z-1.654)/.108)**2)*3.8),sat((-.079-y)/.025),
              sat((eyes-1)*.7),sat((lips-.81)*.61),sat((1.728-z)/.021))
        pt,_,index,_=bvh.ray_cast(Vector((x*.965,-.30,z-.002)),Vector((0,1,0)))
        coord=(.5,.5)
        if index is None:w=0
        else:
            tri=triangles[index]
            tuv=[Vector((*uv[i].uv,0)) for i in tri.loops]
            coord=geometry.barycentric_transform(pt,*[pts[i] for i in tri.vertices],*tuv)[:2]
            if w>.001:
                fitted+=1
                # Move basis and every expression together, preserving relative deltas.
                displacement=max(-.008,min(.008,pt.y-y))*w*.61
                for key in target.shape_keys.key_blocks:key.data[v.index].co.y+=displacement
        coords.append(coord)
        mask.data[v.index].color=(w*.91,)*3+(1,)
    for loop in target.loops:layer.data[loop.index].uv=coords[loop.vertex_index]
    if fitted<100:raise ValueError('Scan registration failed')
    for o in added:bpy.data.objects.remove(o,do_unlink=True)
    tex=bpy.data.images.load(scan['albedo'])
    if tuple(tex.size)!=(4096,4096):raise ValueError('Scan texture mismatch')
    tex.pack()
    for mat in target.materials:
        tree=mat.node_tree
        base=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color']
        old=base.links[0].from_socket
        mapping=tree.nodes.new('ShaderNodeUVMap');mapping.uv_map=layer.name
        image=tree.nodes.new('ShaderNodeTexImage');image.image=tex
        coverage=tree.nodes.new('ShaderNodeVertexColor');coverage.layer_name=mask.name
        blend=tree.nodes.new('ShaderNodeMixRGB')
        tree.links.new(mapping.outputs[0],image.inputs['Vector'])
        tree.links.new(coverage.outputs[0],blend.inputs[0])
        tree.links.new(old,blend.inputs[1])
        tree.links.new(image.outputs[0],blend.inputs[2])
        tree.links.new(blend.outputs[0],base)
        # Retain fine detail from the registered colour scan under soft studio light.
        relief=tree.nodes.new('ShaderNodeBump')
        relief.inputs['Distance'].default_value=.00056
        gain=tree.nodes.new('ShaderNodeMath')
        gain.operation='MULTIPLY'
        gain.inputs[1].default_value=.58
        tree.links.new(coverage.outputs[0],gain.inputs[0])
        tree.links.new(gain.outputs[0],relief.inputs['Strength'])
        tree.links.new(image.outputs[0],relief.inputs['Height'])
        tree.links.new(relief.outputs[0],base.node.inputs['Normal'])
    head['Scan credit']=scan['credit']
    head['Registered vertices']=fitted
    target.update()
    return fitted


def portrait_finish(parts):
    # The taller scan rig's oral cavity is above the generic facial region.
    head=parts['Body']
    regions=head.data.color_attributes['AIR face regions']
    for v in head.data.vertices:
        x,y,z=v.co
        mouth=min(sat((.036-abs(x))/.009),sat((.029-abs(z-1.608))/.01),
                  sat((y+.128)/.012),sat((-.059-y)/.02))
        regions.data[v.index].color[1]=mouth
    for kind in ('Hair','Body'):
        if kind not in parts:continue
        for slot in parts[kind].material_slots:
            nodes=slot.material.node_tree.nodes
            shader=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
            if kind=='Hair':
                shader.inputs['Roughness'].default_value=.66
                shader.inputs['Specular IOR Level'].default_value=.13
            else:
                shader.inputs['Subsurface Weight'].default_value=.115
                shader.inputs['Coat Roughness'].default_value=.22
                shader.inputs['Specular IOR Level'].default_value=.27
                for n in nodes:
                    if n.type=='MIX_RGB' and n.blend_type=='ADD':
                        n.inputs[2].default_value=(.095,.024,.017,1)


def refine(values,shape,frame,seed,mood,previous,blocks):
    """Coupled lower face, lid follow-through, tiny binocular gaze shifts and affect."""
    t=frame+seed
    phase=sin(t*.079)+.54*sin(t*.137)
    gaze=.065*sin(phase*1.92)+.032*sin(t*.29)
    down=.045+.039*sin(t*.15)
    blink=values['eyeBlinkLeft']
    jaw=values['jawOpen']
    seal=shape in ('A','X')
    smile=mood=='smile'
    tense=mood=='angry'
    values.update(jawForward=jaw*.16,jawLeft=max(0,phase)*jaw*.052,
                  jawRight=max(0,-phase)*jaw*.052,cheekPuff=.045*values['mouthPucker'],
                  mouthRollLower=.17 if shape in ('G','A') else 0,
                  mouthRollUpper=.12 if shape=='A' else 0,
                  mouthShrugLower=.11 if shape in ('A','EU') else .025,
                  mouthShrugUpper=.07 if shape=='EU' else .02,
                  tongueOut=jaw*.065 if shape=='H' else 0)
    for side,s in [('Left',1),('Right',-1)]:
        skew=1+s*.054
        values.update({
            'eyeLookIn'+side:max(0,-gaze*s),'eyeLookOut'+side:max(0,gaze*s),
            'eyeLookDown'+side:down,'eyeSquint'+side:(.18 if tense else .06)*(1-blink),
            'eyeBlink'+side:sat(blink*1.19+down*.38),
            'mouthUpperUp'+side:jaw*(.19 if shape in ('D','EO') else .1)*skew,
            'mouthDimple'+side:(.19 if smile else .025)*skew,
            'noseSneer'+side:((.1 if tense else 0)+jaw*.07)*skew,
            'browOuterUp'+side:((.18 if smile or mood=='surprised' else .039)+.023*phase)*skew,
        })
        values['mouthSmile'+side]*=skew
    for key in values:
        if key not in blocks:raise ValueError('Missing facial channel '+key)
        if key.startswith(('eyeBlink','eyeLook')):continue
        rate=.36 if key.startswith(('brow','nose','cheek','eye','mouthSmile','mouthFrown','mouthDimple')) else 1 if seal else .83
        values[key]=sat(previous.get(key,values[key])*(1-rate)+values[key]*rate)
    previous.update(values)
