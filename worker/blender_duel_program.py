"""Frame-local analytic IK for paired screen combat. All coordinates in metres."""
from math import sqrt
from mathutils import Vector
from pathlib import Path
import json
from blender_duel import exchange_clock

BASE='mixamorig:'


def rotate(bone,world,delta,frame):
    q=world.to_quaternion()
    local=bone.rotation_quaternion.copy()
    key=(local@q.inverted()@delta@q).normalized()
    if key.dot(local)<0:key.negate()
    bone.rotation_quaternion=key
    bone.keyframe_insert('rotation_quaternion',frame=frame)


def solve(rig,frame,side,leg,target,pole,tip,keep_rotation=False):
    names=('UpLeg','Leg','Foot','ToeBase') if leg else ('Arm','ForeArm','Hand','HandMiddle1')
    upper,lower,end,finger=[rig.pose.bones[BASE+side+k] for k in names]
    m=rig.matrix_world
    a,b,c,d=[m@k.head for k in (upper,lower,end,finger)]
    length1,length2=(a-b).length,(c-b).length
    ray=(target-a).normalized()
    reach=min(length1+length2-.001,max(abs(length1-length2)+.001,(target-a).length))
    bend=(pole-ray*pole.dot(ray)).normalized()
    along=(length1**2-length2**2+reach**2)/(2*reach)
    elbow=a+ray*along+bend*sqrt(max(0,length1**2-along**2))
    endpoint=a+ray*reach
    q1=(b-a).rotation_difference(elbow-a)
    q2=(q1@(c-b)).rotation_difference(endpoint-elbow)
    rotate(upper,m@upper.matrix,q1,frame)
    rotate(lower,q1.to_matrix().to_4x4()@m@lower.matrix,q2,frame)
    total=q2@q1
    direction=tip if tip is not None else (endpoint-elbow).normalized()
    q3=(total@(d-c)).rotation_difference(direction)
    if leg and tip is None:
        # A planted shoe retains its original pitch and roll, including the toe angle.
        q3=(m@end.bone.matrix_local).to_quaternion()@(total@(m@end.matrix).to_quaternion()).inverted()
    if keep_rotation:
        q3=total.inverted()
    rotate(end,total.to_matrix().to_4x4()@m@end.matrix,q3,frame)
    return endpoint


def stage_duel(scene,spec,rigs):
    actors=spec['direction']['actors']
    notes=[]
    for f,event,p in exchange_clock(spec['direction']['exchanges'],scene.frame_end):
        scene.frame_set(f)
        first=0 if actors[0]['role']==event['attacker'] else 1
        kick=event['move']=='Kick'
        strike='Left' if event['move']=='Jab' else 'Right'
        forward=Vector((1-2*first,0,0))
        defense=event['response']
        pose=spec.get('tracks',{}).get(str(f))
        mix=pose['weight'] if pose else 0.
        if pose:
            # Keep the partner's timing and replace the attacker's generic ramp.
            p['drive']+=.91*mix*(pose['drive']-p['drive'])
            def vector(key):
                x,y,z=pose[key]
                return Vector((forward.x*x,forward.x*y,z))
            arc=vector('arc')*mix
            if arc.length>.16:arc=arc.normalized()*.16
        # Body target follows the actual defender. A missed strike stays in the original lane.
        guard=rigs[1-first]
        chest=guard.matrix_world@guard.pose.bones[BASE+'Spine2'].head
        physical=spec['settings'].get('physical')
        torso=physical and defense=='React'
        contact=Vector((.46*forward.x,0,chest.z+(-.115 if torso else -.08 if kick else .042)))
        if defense=='React':contact.x=chest.x
        contact-=forward*(.204 if defense=='Block' else .13)
        contact.y=forward.x*(.055 if strike=='Left' else -.055)
        # Offset the end effectors by glove and shoe length.
        goal=contact-forward*(.148 if kick else .092)
        reach=None
        for j,rig in enumerate(rigs):
            s=1-2*j
            attacking=first==j
            origin=Vector((-.46*s,0,0))
            retreat=(.25*p['retreat'] if defense=='Evade' else .125*p['recoil'] if defense=='React' else .035*p['recoil'])
            travel=-.075 if kick and torso else -.16 if kick else .058 if defense=='Block' else .125
            shift=(travel*p['drive']-.045*p['wind']) if attacking else -retreat
            rig.location.x=origin.x+s*shift
            rig.location.z-=.065+.025*p['settle']
            if pose and attacking:
                root=vector('root')
                rig.location+=Vector((.33*root.x,.49*root.y,.46*root.z))*mix
            rig.keyframe_insert('location',frame=f)
            # Bone matrices remain valid in armature space after translating the root.
            rig.matrix_world.translation=rig.location.copy()
            for side,sign in [('Left',1),('Right',-1)]:
                foot=origin+Vector((s*sign*.19,s*sign*.135,.103))
                if not attacking:foot.x-=s*retreat*(.7 if sign<0 else .35)
                toe=None
                kicking=kick and attacking and side==strike
                if kicking:
                    foot=foot.lerp(origin+Vector((.31*s,-s*.12,.55)),p['chamber'])
                    foot=foot.lerp(goal,p['drive'])
                    if pose:
                        foot+=arc*.79
                        foot.z=max(.103,foot.z)
                    toe=Vector((s,sign*.25*s,-.74)).lerp(Vector((s,0,-.12)),p['drive'])
                pole=Vector((s,.28*sign*s,.42))
                if kicking:
                    # Keep the knee anterior to the shin throughout the chamber and extension.
                    hip=rig.matrix_world@rig.pose.bones[BASE+side+'UpLeg'].head
                    ray=foot-hip
                    pole=Vector((-ray.z*s,.09*sign*s,ray.x*s))
                    if pose:pole=pole.normalized().lerp(vector('pole').normalized(),.54*mix)
                ankle=solve(rig,f,side,True,foot,pole,toe)
                if kicking:reach=ankle
                shoulder=rig.matrix_world@rig.pose.bones[BASE+side+'Arm'].head
                hand=Vector((origin.x+s*(shift+.235+.035*sign),s*sign*.125,shoulder.z+.07))
                wrist_pole=Vector((-.24*s,.38*sign*s,-1))
                if attacking and side==strike and not kick:
                    hand.x-=s*.07*p['wind']
                    hand=hand.lerp(goal,p['drive'])
                    if pose:
                        hand+=arc*.85
                        wrist_pole=wrist_pole.lerp(vector('pole').normalized(),.68*mix)
                elif attacking and pose and side!=strike:
                    guard_motion=vector('guard')
                    if guard_motion.length>.1:guard_motion=guard_motion.normalized()*.1
                    hand+=guard_motion*(.65*mix)
                elif not attacking and defense=='Block' and side!=strike:
                    hand=hand.lerp(contact,p['brace'])
                elif not attacking and torso:
                    # Open the guard for a scripted body reaction, then close it on recovery.
                    hand.y+=s*sign*.14*p['brace']
                    hand.z+=.055*p['brace']
                    hand.x-=s*.048*p['brace']
                wrist=solve(rig,f,side,False,hand,wrist_pole,None)
                if attacking and not kick and side==strike:reach=wrist
        if p['hit']:
            notes.append(dict(frame=f,move=event['move'],response=defense,reach_error_m=round((goal-reach).length,4)))
            if pose:notes[-1].update(clip=pose['clip'],source_sample=pose['source'])
    (Path(spec['directory'])/'choreography.json').write_text(json.dumps(notes))
