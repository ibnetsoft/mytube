"""Blender-only character dynamics, film shading and contact checks."""
import json
from pathlib import Path
import bpy
import numpy as np
from blender_secondary import SecondaryMotion,modes


def read3(vertices,prop='co'):
    data=np.empty(len(vertices)*3,np.float32)
    vertices.foreach_get(prop,data)
    return data.reshape(-1,3)


def bake(scene,obj,rig,hair):
    rest=read3(obj.data.vertices)
    edges=np.asarray([e.vertices[:] for e in obj.data.edges],int)
    simulation=SecondaryMotion(rest,edges,hair,scene.render.fps)
    groups=[g.name for g in obj.vertex_groups]
    bindings=[groups[max(v.groups,key=lambda g:g.weight).group] if v.groups else '' for v in obj.data.vertices]
    bones=sorted(set(bindings))
    indices=np.array([bones.index(k) for k in bindings])
    rotations={k:rig.data.bones[k].matrix_local.to_3x3() for k in bones if k in rig.data.bones}
    deltas=np.empty((scene.frame_end,len(rest),3),np.float32)
    for f in range(1,scene.frame_end+1):
        scene.frame_set(f)
        skin=obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        world=np.asarray(skin.matrix_world,dtype=np.float32)
        target=read3(skin.data.vertices)@world[:3,:3].T+world[:3,3]
        normal=read3(skin.data.vertices,'normal')@world[:3,:3].T
        motion=simulation.step(target,normal)
        # Bring the world-space displacement back into the dominant bone's bind frame.
        transforms=np.asarray([rotations[k]@rig.pose.bones[k].matrix.to_3x3().inverted()
                               if k in rotations else np.eye(3) for k in bones],dtype=np.float32)
        deltas[f-1]=np.einsum('nij,nj->ni',transforms[indices],motion@world[:3,:3])
    if not obj.data.shape_keys:obj.shape_key_add(name='Basis')
    baked=[]
    for index,(vector,coeff) in enumerate(modes(deltas)):
        key=obj.shape_key_add(name='Inertia %02d'%index,from_mix=False)
        key.slider_min=-1
        key.data.foreach_set('co',np.ascontiguousarray(rest+vector).ravel())
        for f,v in enumerate(coeff,1):
            key.value=float(v)
            key.keyframe_insert('value',frame=f)
        baked.append((vector,coeff))
    return baked,round(float(np.linalg.norm(deltas,axis=2).max())*1000,3)


def strands(obj,rig,baked):
    # Interpolate real tapered flyaways on the hair cards, with the same inertial modes.
    mesh=obj.data
    mesh.calc_loop_triangles()
    coords=read3(mesh.vertices)
    triangles=np.asarray([t.vertices[:] for t in mesh.loop_triangles])
    abc=coords[triangles]
    center=abc.mean(1)
    x,y,z=center.T
    scalp=(z>1.42)&((y>.061)|((abs(x)>.057)&(z>1.5))|(z>1.663))
    area=np.linalg.norm(np.cross(abc[:,1]-abc[:,0],abc[:,2]-abc[:,0]),axis=1)*scalp
    if area.sum()<1e-6:return 0
    rng=np.random.default_rng(157)
    portrait=obj.get('portrait')
    count=8500 if portrait else 1450
    ids=rng.choice(len(area),size=count,p=area/area.sum())
    tri=triangles[ids]
    weights=rng.dirichlet([1,1,1],size=count)
    roots=np.einsum('ni,nij->nj',weights,coords[tri])
    radial=roots-[0,.035,1.61]
    if portrait:radial=roots-[0,-.006,1.696]
    radial[:,2]=np.maximum(0,radial[:,2])
    def unit(a):return a/np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-7)
    normal=unit(radial)
    tangent=np.tile([0.,.32,-1.],(count,1))
    tangent[:,0]=-.22
    if portrait:
        tangent[:,0]=np.where(roots[:,0]>-.029,.62,-.59)
        tangent[:,1]=np.where(roots[:,1]<-.055,-.62,.52)
    tangent=unit(tangent-normal*(tangent*normal).sum(1,keepdims=True))
    width=unit(np.cross(tangent,normal))
    length=rng.uniform(.012,.039,(count,1))
    bow=rng.uniform(.0007,.0038,(count,1))
    sweep=rng.normal(0,.002,(count,1))
    if portrait:
        length*=.56
        bow*=.73
        sweep*=.47
    radius=rng.uniform(.000063,.00019,(count,1))
    points=[]
    for t in np.linspace(0,1,6):
        strand=roots+t*length*tangent+normal*(bow*np.sin(t*2.7)-.00035)+width*t*t*sweep
        for sign in (-1,1):points.append(strand+width*radius*(1-.94*t)*sign)
    points=np.stack(points,axis=1).reshape(-1,3)
    faces=[(k,k+1,k+3,k+2) for j in range(count) for k in range(j*12,j*12+10,2)]
    data=bpy.data.meshes.new('Tapered hair fibres')
    data.from_pydata(points.tolist(),[],faces)
    hair=bpy.data.objects.new('Hair fibres',data)
    bpy.context.scene.collection.objects.link(hair)
    hair.parent=rig
    # Copy each root's blended attachment instead of rigidly parenting shoulder-length ends.
    groups=[hair.vertex_groups.new(name=g.name) for g in obj.vertex_groups]
    for i,(triangle,weights_i) in enumerate(zip(tri,weights)):
        blend={}
        for j,w in zip(triangle,weights_i):
            for g in mesh.vertices[int(j)].groups:
                blend[g.group]=blend.get(g.group,0.)+w*g.weight
        for key,value in blend.items():
            if value>.001:groups[key].add(list(range(12*i,12*i+12)),float(value),'REPLACE')
    hair.modifiers.new('Head motion','ARMATURE').object=rig
    material=mesh.materials[0].copy()
    tree=material.node_tree
    shader=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
    image=next(n for n in tree.nodes if n.type=='TEX_IMAGE')
    tree.links.new(image.outputs['Color'],shader.inputs['Base Color'])
    tree.links.new(image.outputs['Alpha'],shader.inputs['Alpha'])
    data.materials.append(material)
    uv=mesh.uv_layers.active
    root_uv=np.array([[uv.data[l].uv[:] for l in mesh.loop_triangles[int(i)].loops] for i in ids])
    sample=np.einsum('ni,nij->nj',weights,root_uv)
    layer=data.uv_layers.new()
    layer.data.foreach_set('uv',np.repeat(sample.astype(np.float32),20,axis=0).ravel())
    hair.shape_key_add(name='Basis')
    for index,(vector,coeff) in enumerate(baked):
        key=hair.shape_key_add(name='Inertia %02d'%index,from_mix=False)
        key.slider_min=-1
        delta=np.einsum('ni,nij->nj',weights,vector[tri])
        key.data.foreach_set('co',(points+np.repeat(delta,12,axis=0)).astype(np.float32).ravel())
        for f,v in enumerate(coeff,1):
            key.value=float(v)
            key.keyframe_insert('value',frame=f)
    return count


def face_finish(head,tree,shader):
    # Weight glossy corneas separately. Preserve colour in small, deeply shadowed
    # mouth islands by approximating scattered light from the surrounding lips.
    mesh=head.data
    regions=mesh.color_attributes.new(name='AIR face regions',type='FLOAT_COLOR',domain='POINT')
    names=[g.name for g in head.vertex_groups]
    for vertex in mesh.vertices:
        eye=sum(g.weight for g in vertex.groups if names[g.group].endswith(('LeftEye','RightEye')))
        x,y,z=vertex.co
        mouth=abs(x)<.03 and 1.529<z<1.568 and -.051<y<.01
        regions.data[vertex.index].color=(eye,float(mouth),0,1)
    mask=tree.nodes.new('ShaderNodeVertexColor');mask.layer_name=regions.name
    split=tree.nodes.new('ShaderNodeSeparateColor')
    tree.links.new(mask.outputs[0],split.inputs[0])
    tree.links.new(split.outputs[0],shader.inputs['Coat Weight'])
    shader.inputs['Coat Roughness'].default_value=.13
    emission=tree.nodes.new('ShaderNodeMath')
    emission.operation='MULTIPLY';emission.inputs[1].default_value=.52
    tree.links.new(split.outputs[1],emission.inputs[0])
    tree.links.new(emission.outputs[0],shader.inputs['Emission Strength'])
    bounce=tree.nodes.new('ShaderNodeMixRGB')
    bounce.blend_type='ADD'
    bounce.inputs[0].default_value=1
    bounce.inputs[2].default_value=(.048,.014,.012,1)
    tree.links.new(shader.inputs['Base Color'].links[0].from_socket,bounce.inputs[1])
    tree.links.new(bounce.outputs[0],shader.inputs['Emission Color'])


def material_detail(parts):
    for kind in ('Body','Skin_original','Hair','Outfit_original'):
        if kind not in parts:continue
        skin=kind in ('Body','Skin_original')
        for slot in parts[kind].material_slots:
            # Body, garment and hands can share a GLB material. Isolate their responses.
            mat=slot.material.copy()
            slot.material=mat
            tree=mat.node_tree
            shader=next(n for n in tree.nodes if n.type=='BSDF_PRINCIPLED')
            normal=shader.inputs['Normal']
            if kind=='Hair':
                shader.inputs['Roughness'].default_value=.49
                shader.inputs['Specular IOR Level'].default_value=.24
                shader.inputs['Anisotropic'].default_value=.54
                continue
            coord=tree.nodes.new('ShaderNodeTexCoord')
            noise=tree.nodes.new('ShaderNodeTexNoise')
            noise.inputs['Scale'].default_value=280 if skin else 405
            noise.inputs['Detail'].default_value=2.5
            tree.links.new(coord.outputs['UV'],noise.inputs['Vector'])
            bump=tree.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value=.2 if skin else .31
            bump.inputs['Distance'].default_value=.00029 if skin else .00032
            if normal.is_linked:tree.links.new(normal.links[0].from_socket,bump.inputs['Normal'])
            tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
            tree.links.new(bump.outputs['Normal'],normal)
            if skin:
                shader.inputs['Subsurface Weight'].default_value=.17
                shader.inputs['Subsurface Radius'].default_value=(1.,.48,.28)
                shader.inputs['Subsurface Scale'].default_value=.0021
                shader.inputs['Specular IOR Level'].default_value=.34
                if kind=='Body':face_finish(parts[kind],tree,shader)
                # Stable UV-locked variation survives motion and optical denoising.
                rough=tree.nodes.new('ShaderNodeMapRange')
                rough.inputs['To Min'].default_value=.42
                rough.inputs['To Max'].default_value=.78
                tree.links.new(noise.outputs['Fac'],rough.inputs['Value'])
                tree.links.new(rough.outputs[0],shader.inputs['Roughness'])
            else:
                shader.inputs['Sheen Weight'].default_value=.14
                shader.inputs['Sheen Roughness'].default_value=.62


def renderer(scene):
    addon=bpy.context.preferences.addons.get('cycles')
    if addon:
        pref=addon.preferences
        for gpu in ('OPTIX','CUDA'):
            try:pref.compute_device_type=gpu
            except TypeError:continue
            pref.refresh_devices()
            if not any(d.type==gpu for d in pref.devices):continue
            for device in pref.devices:device.use=device.type==gpu
            scene.render.engine='CYCLES'
            scene.cycles.device='GPU'
            scene.cycles.samples=32
            scene.cycles.max_bounces=5
            scene.cycles.transparent_max_bounces=12
            scene.cycles.use_denoising=True
            if gpu=='OPTIX':scene.cycles.denoiser='OPTIX'
            scene.render.use_persistent_data=True
            scene.render.use_motion_blur=True
            scene.render.motion_blur_shutter=.24
            return 'Cycles '+gpu
    return 'Eevee'


def setup(scene,spec,rigs,costumes):
    results=[]
    for rig,parts in zip(rigs,costumes):
        material_detail(parts)
        _,cloth_mm=bake(scene,parts['Outfit_original'],rig,False)
        hair_mm=0
        count=0
        if 'Hair' in parts:
            keys,hair_mm=bake(scene,parts['Hair'],rig,True)
            count=strands(parts['Hair'],rig,keys)
        results.append(dict(hair_peak_mm=hair_mm,cloth_peak_mm=cloth_mm,fibres=count))
    contacts=[]
    crossings={}
    if spec['settings'].get('duel'):
        from blender_contact_program import correct,crossing_frames
        contacts=correct(scene,spec,rigs,costumes)
        crossings=dict(crossing_frames(scene,costumes))
    inspect=[r['frame'] for r in contacts if r['triangle_pairs_after'] or
             (r['hit'] and (r['gap_mm']<12 if r['response']=='Evade' else r['gap_mm']>8))]
    inspect=sorted(set(inspect).union(f for f in crossings if f-1 not in crossings))
    report=dict(contract='actor_physics/v1',actors=results,frames=scene.frame_end,engine=renderer(scene),
                checked=sum(r['hit'] for r in contacts),inspect=inspect,crossing_frames=len(crossings))
    path=Path(spec['directory'])
    (path/'contact-samples.json').write_text(json.dumps(contacts,indent=2))
    (path/'crossings.json').write_text(json.dumps(crossings))
    (path/'physics.json').write_text(json.dumps(report,indent=2))
    scene.frame_set(1)
