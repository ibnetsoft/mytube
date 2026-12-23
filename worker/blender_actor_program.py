"""Blender-only animation for pinned clothed adult Rocketbox GLBs."""
import bpy
from math import sin,cos,pi,radians,dist
from mathutils import Vector,Quaternion,Matrix

BASE='mixamorig:'
# jaw aperture, rounding, lateral spread. Silence never opens the jaw.
VISEMES={'X':(0,0,0),'A':(0,0,0),'B':(.17,.0,.25),'C':(.43,.05,.23),
         'I':(.20,0,.57),'EU':(.14,.13,.18),'EO':(.59,.25,.04),
         'D':(.82,.03,.06),'E':(.44,.66,0),'F':(.21,.95,0),'G':(.09,0,.2),'H':(.29,.04,.23)}

def face_keys(head,track,beats,n,seed=0,capture=False):
    blocks=head.data.shape_keys.key_blocks
    previous={}
    mouth={f:(v,a) for f,v,a in track}
    for frame in range(1,n+1):
        mood=next(b['face'] for b in reversed(beats) if b['start']<=frame)
        shape,power=mouth.get(frame,('X',0))
        jaw,rounding,spread=VISEMES[shape]
        if shape not in ('X','A'):
            def neighbor(f,i):
                code,weight=mouth.get(f,(shape,power))
                return VISEMES[code][i]*weight
            jaw,rounding,spread=[(.22*neighbor(frame-1,i)+.51*neighbor(frame,i)+.27*neighbor(frame+1,i))
                                 for i in range(3)]
            power=1
        blink=max(0,1-abs((frame+seed)%(91+seed%17)-34)/2.5)
        values={'jawOpen':power*jaw*.81,'mouthFunnel':power*rounding*.64,'mouthPucker':power*rounding*.48,
                'mouthClose':.32 if shape=='A' else 0,'browInnerUp':.58 if mood in ('worried','surprised') else .04}
        for side in ('Left','Right'):
            values.update({'mouthStretch'+side:power*spread,'mouthSmile'+side:.32*(1-rounding) if mood=='smile' else 0,
                           'mouthPress'+side:.44 if shape=='A' else 0,'mouthLowerDown'+side:.13*jaw*power,
                           'cheekSquint'+side:.16 if mood=='smile' else 0,
                           'mouthFrown'+side:.38 if mood=='worried' else 0,
                           'eyeBlink'+side:blink,'browDown'+side:.65 if mood=='angry' else 0,
                           'eyeWide'+side:.45 if mood=='surprised' else 0})
        if capture:
            from blender_capture_program import refine
            refine(values,shape,frame,seed,mood,previous,blocks)
        for key,value in values.items():
            blocks[key].value=value
            blocks[key].keyframe_insert('value',frame=frame)
    return len(previous)

def motion(move,t,duration):
    # Vectors are expressed in the actor's local space (-Y forward, Z vertical).
    targets={};lift=0;lean=0
    if move in ('Run','Jump','Crouch','Dodge','Kick','Punch'):
        phase=t*duration*2*pi*1.53
        strength=sin(pi*t)
        extend=sin(pi*min(1,max(0,(t-.19)/.64)))**2
        airborne=min(1,max(0,(t-.16)/.69))
        jump=4*airborne*(1-airborne)
        if move=='Jump':lift=jump*min(.72,9.81*(duration*.69)**2/8)
        if move=='Run':lift=.065*abs(sin(phase))**4
        lean={'Crouch':26,'Jump':15,'Dodge':28,'Punch':16,'Run':12,'Kick':-13}[move]*(1 if move=='Run' else strength)
        for side,s in [('Left',1),('Right',-1)]:
            thigh=6;shin=-7;upper=10;lower=91
            if move=='Jump':
                compress=max(0,1-min(abs(t-.14),abs(t-.86))/.15)
                thigh=5+compress*49+jump*(37+s*19)
                shin=-5-compress*51-jump*(43-s*17)
                upper=-42*compress+112*jump;lower=18+81*jump
            elif move=='Run':
                stride=s*sin(phase);recovery=max(0,s*cos(phase))
                thigh=18+37*stride;shin=min(thigh-6,thigh-18-81*recovery)
                upper=12-50*stride;lower=upper+83
            elif move in ('Crouch','Dodge'):
                thigh=7+strength*(59 if move=='Crouch' else 43+s*13)
                shin=-7-strength*39;upper=16+strength*26;lower=91+strength*49
            elif move=='Kick':
                if s==-1:thigh=8+101*strength;shin=-12-35*strength+129*extend
                else:thigh=7+strength*12;shin=-7-12*strength
                upper=20+s*24*strength;lower=113
            elif move=='Punch':
                thigh=14+s*10;shin=-15+s*13
                upper=28+62*extend if s==-1 else 33
                lower=144-54*extend if s==-1 else 155
            for joint,angle,spread in [('UpLeg',thigh,.1),('Leg',shin,-.04),('Arm',upper,.14),('ForeArm',lower,-.1)]:
                a=radians(angle)
                targets[side+joint]=Vector((s*spread,-sin(a),-cos(a))).normalized()
    return targets,lift,radians(lean)

def rig_motion(rig,actions,actor,scene,duel=False,tracks=None):
    # Sample imported motion capture, blend local rotations across beats and
    # solve target directions against the actual bind skeleton for action beats.
    rig.animation_data_clear()
    bones=sorted([b for b in rig.pose.bones if b.name.startswith(BASE)],key=lambda b:len(b.parent_recursive))
    rest={b.name:b.bone.matrix_local.copy() for b in bones}
    relative={b.name:rest[b.parent.name].inverted()@rest[b.name] if b.parent else rest[b.name] for b in bones}
    following={'UpLeg':'Leg','Leg':'Foot','Arm':'ForeArm','ForeArm':'Hand'}
    axis={BASE+side+k:relative[BASE+side+v].translation.normalized()
          for side in ('Left','Right') for k,v in following.items()}
    grip={}
    for side,sign in [('Left',1),('Right',-1)]:
        prefix=BASE+side+'Hand'
        hinge=(rest[prefix+'Pinky1'].translation-rest[prefix+'Index1'].translation).normalized()*sign
        for digit in ('Index','Middle','Ring','Pinky','Thumb'):
            for j,degrees in enumerate((59,79,49) if digit!='Thumb' else (20,25,14),1):
                name=prefix+digit+str(j)
                grip[name]=(rest[name].to_quaternion().inverted()@hinge,radians(degrees))
    channels={}
    for name,action in actions.items():
        curves={}
        for c in action.fcurves:
            if not c.data_path.startswith('pose.bones['):continue
            bone=c.data_path.split('"')[1];prop=c.data_path.split('.')[-1]
            if prop=='rotation_quaternion' or (prop=='location' and bone==BASE+'Hips'):
                curves.setdefault((bone,prop),{})[c.array_index]=c
        channels[name]=curves
    hips=BASE+'Hips';last={};previous={};start_at=actor['at'];yaw=actor['yaw']
    for i,b in enumerate(actor['beats']):
        start=b['start'];end=actor['beats'][i+1]['start']-1 if i+1<len(actor['beats']) else scene.frame_end
        move=b['move'];clip=move if move in actions else 'Idle'
        duration=(end-start+1)/scene.render.fps
        curves=channels[clip];span=max(1,float(actions[clip].frame_range[1]))
        for frame in range(start,end+1):
            t=(frame-start)/max(1,end-start)
            sample=((frame-start)+(12 if clip in ('Talk','Wave','Clap') else 0))%span
            targets,lift,lean=motion(move,t,duration)
            sample_pose=tracks.get(str(frame)) if tracks and move in ('Jab','Cross','Kick') else None
            if duel:
                from blender_duel import pulse
                phase=frame-start-min(16,(end-start)//2)
                drive=pulse(phase,-6,0,8)
                lean=radians(7+{'React':-22*pulse(phase,-1,3,10),'Evade':-18*pulse(phase,-7,1,10),
                                'Jab':12*drive,'Cross':15*drive,'Kick':-16*drive}.get(move,0))
                targets,_,_=motion('Punch',0,duration)
                if sample_pose:
                    mix=.76*sample_pose['weight']
                    lean=lean*(1-mix)+(sample_pose['lean']+.067)*mix
            blend=min(1,(frame-start+1)/min(5,end-start+1)) if previous else 1
            world={};pose={}
            for bone in bones:
                name=bone.name;key=name[len(BASE):]
                base=(world[bone.parent.name]@relative[name]) if bone.parent else relative[name].copy()
                cs=curves.get((name,'rotation_quaternion'))
                q=Quaternion([cs[j].evaluate(sample) for j in range(4)]).normalized() if cs else Quaternion()
                pos=Vector((0,0,0))
                if name==hips:
                    vals=curves.get((name,'location'))
                    if vals:pos=Vector([vals[j].evaluate(sample) for j in range(3)])
                    if previous:pos=previous[name][1].lerp(pos,blend)
                if key in targets:
                    baseq=base.to_quaternion()
                    current=baseq@q@axis[name]
                    q=baseq.inverted()@current.rotation_difference(targets[key])@baseq@q
                if targets and name in grip:
                    axis_local,angle=grip[name]
                    q=Quaternion(axis_local,angle*(1 if duel or move in ('Punch','Kick') else .42))
                if duel and key=='Spine1':
                    rot=base.to_quaternion()
                    twist={'Jab':-21,'Cross':23,'Kick':14}.get(move,0)*drive
                    if sample_pose:twist=twist*(1-mix)+sample_pose['twist']*57.29578*mix
                    q=rot.inverted()@Quaternion((0,0,1),radians(twist))@rot@q
                if targets and key.endswith('Foot'):
                    # Keep weight-bearing feet level as the knees flex.
                    foot=relative[name.replace('Foot','ToeBase')].translation.normalized()
                    baseq=base.to_quaternion()
                    target=Vector((.25 if key.startswith('Left') else -.25,-1,-.74)).normalized()
                    q=baseq.inverted()@(baseq@q@foot).rotation_difference(target)@baseq@q
                if key=='Spine' and lean:
                    rot=base.to_quaternion()
                    q=rot.inverted()@Quaternion((1,0,0),lean)@rot@q
                if previous:q=previous[name][0].slerp(q,blend)
                if name in last and last[name][0].dot(q)<0:q.negate()
                world[name]=base@Matrix.LocRotScale(pos,q,None)
                pose[name]=(q.copy(),pos.copy())
                bone.rotation_mode='QUATERNION';bone.rotation_quaternion=q
                bone.keyframe_insert('rotation_quaternion',frame=frame)
                if name==hips:
                    bone.location=pos;bone.keyframe_insert('location',frame=frame)
            last=pose
            floor=min(world[BASE+side+'Foot'].translation.z for side in ('Left','Right'))
            x,y=Vector(start_at).lerp(Vector(b['to']),t)
            angle=yaw+((b['yaw']-yaw+180)%360-180)*t
            rig.location=(x,y,.105-floor+lift)
            rig.rotation_mode='XYZ';rig.rotation_euler.z=radians(angle)
            rig.keyframe_insert('location',frame=frame);rig.keyframe_insert('rotation_euler',frame=frame)
        previous=last;start_at=b['to'];yaw=b['yaw']

def perform(scene,spec):
    scene.eevee.taa_render_samples=18
    cinema=spec['settings'].get('cinema')
    rigs=[]
    costumes=[]
    capture=spec['settings'].get('capture')
    report=[]
    for i,actor in enumerate(spec['direction']['actors']):
        data=spec['performers'][actor['role']]
        before=set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=data['path'])
        added=set(bpy.data.objects)-before
        rig=next(o for o in added if o.type=='ARMATURE')
        actions={strip.action.name.split('.')[0]:strip.action for track in rig.animation_data.nla_tracks for strip in track.strips}
        keep={'Body','Hair','Shoes','Skin_original','Outfit_original'}
        parts={}
        for ob in added:
            if ob==rig:continue
            name=ob.name.split('.')[0]
            if name not in keep:
                bpy.data.objects.remove(ob,do_unlink=True)
                continue
            parts[name]=ob
        if not {'Body','Outfit_original','Skin_original'}.issubset(parts):raise ValueError('Incomplete actor')
        head=parts['Body']
        if cinema:
            from blender_cinema_program import skin
            skin(head,data)
        fitted=0
        if data.get('scan'):
            from blender_capture_program import fit_scan
            fitted=fit_scan(head,data['scan'])
            if 'Hair' in parts:parts['Hair']['portrait']=True
        for mat in head.data.materials:
            for node in mat.node_tree.nodes:
                if node.type=='BSDF_PRINCIPLED':
                    node.inputs['Subsurface Weight'].default_value=.045
                    node.inputs['Subsurface Scale'].default_value=.008
        rig.name=actor['role']+' · '+data['model']
        rigs.append(rig)
        costumes.append(parts)
        rig_motion(rig,actions,actor,scene,spec['settings'].get('duel'),spec.get('tracks'))
        channels=face_keys(head,data['mouth'],actor['beats'],scene.frame_end,29*i,capture)
        report.append(dict(role=actor['role'],channels=channels,registered=fitted))
        for a in actions.values():a.use_fake_user=False
    if spec['settings'].get('duel'):
        from blender_duel_program import stage_duel
        stage_duel(scene,spec,rigs)
    if spec['settings'].get('physical'):
        from blender_physical_program import setup
        setup(scene,spec,rigs,costumes)
    if capture:
        from pathlib import Path
        import json
        for parts in costumes:
            if parts['Body'].get('Registered vertices'):
                from blender_capture_program import portrait_finish
                portrait_finish(parts)
            sub=parts['Body'].modifiers.new('Facial smoothing','SUBSURF')
            sub.levels=1
            sub.render_levels=2
        tracks=spec.get('tracks',{})
        summary=dict(contract='capture/v1',frames=scene.frame_end,actors=report,
                     motion_frames=len(tracks),clips=sorted(set(t['clip'] for t in tracks.values())))
        scene['AIR credits']=spec['credits']
        (Path(spec['directory'])/'capture.json').write_text(json.dumps(summary),encoding='utf8')
    if cinema:return
    # Soft key and rim for the performers.
    for x,y,z,power,size in [(-2.1,-3.2,3.7,130,3.2),(1.3,1.2,3.1,85,2.3)]:
        bpy.ops.object.light_add(type='AREA',location=(x,y,z))
        light=bpy.context.object;light.data.energy=power;light.data.shape='DISK';light.data.size=size
        light.rotation_euler=(Vector((0,0,1.4))-light.location).to_track_quat('-Z','Y').to_euler()
