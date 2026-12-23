"""Blender-side builder for validated Astra 3D plans. No external assets or scripts."""
import bpy
from math import sin,cos,pi,radians,dist
from mathutils import Vector
from functools import lru_cache

def rgb(c):
    return tuple((int(c[i:i+2],16)/255)**2.2 for i in (1,3,5))

@lru_cache(None)
def paint(c,finish):
    mat=bpy.data.materials.new(c+' '+finish)
    mat.use_nodes=True
    bs=mat.node_tree.nodes.get('Principled BSDF')
    color=(*rgb(c),1)
    bs.inputs['Base Color'].default_value=color
    bs.inputs['Roughness'].default_value=.3 if finish=='metal' else .62
    if finish=='metal':bs.inputs['Metallic'].default_value=.55
    if finish=='glow':
        bs.inputs['Emission Color'].default_value=color
        bs.inputs['Emission Strength'].default_value=3.5
    return mat

def pivot(name,parent=None,p=(0,0,0)):
    o=bpy.data.objects.new(name,None)
    bpy.context.scene.collection.objects.link(o)
    o.parent=parent;o.location=p
    return o

def mesh(kind):
    m=bpy.ops.mesh
    if kind in ('box','panel'):m.primitive_cube_add(size=1)
    elif kind=='sphere':m.primitive_uv_sphere_add(segments=24,ring_count=14,radius=.5)
    elif kind=='crystal':m.primitive_ico_sphere_add(subdivisions=2,radius=.5)
    elif kind=='cylinder':m.primitive_cylinder_add(vertices=32,radius=.5,depth=1)
    elif kind=='cone':m.primitive_cone_add(vertices=24,radius1=.5,depth=1)
    elif kind=='ring':m.primitive_torus_add(major_radius=.43,minor_radius=.07,major_segments=48,minor_segments=10)
    elif kind=='star':
        points=[((.5 if i%2==0 else .23)*sin(pi*i/5),y,(.5 if i%2==0 else .23)*cos(pi*i/5))
                for y in (-.5,.5) for i in range(10)]
        data=bpy.data.meshes.new('star')
        data.from_pydata(points,[],[list(reversed(range(10))),list(range(10,20))]+
                           [(i,(i+1)%10,10+(i+1)%10,10+i) for i in range(10)])
        obj=bpy.data.objects.new('star',data);bpy.context.scene.collection.objects.link(obj)
        return obj
    else:raise ValueError('Unknown mesh')
    obj=bpy.context.object
    if kind in ('sphere','ring'):
        for f in obj.data.polygons:f.use_smooth=True
    if kind in ('box','panel','cylinder'):
        b=obj.modifiers.new('Soft edges','BEVEL');b.width=.055 if kind!='panel' else .008;b.segments=3
    return obj

def place(parent,kind,p,size,c,finish='matte',rot=(0,0,0)):
    ob=mesh(kind)
    ob.parent=parent;ob.location=p;ob.scale=size
    ob.rotation_euler=tuple(map(radians,rot))
    ob.data.materials.append(paint(c,finish))
    return ob

def animate_parts(obj,parent,scene):
    kind=obj['shape'];color=obj['color']
    ink='#182539';glass='#39566E';cream='#FFF0CA';wood='#814934';gold='#FFBD59'
    def piece(shape,p,size,c=None,rot=(0,0,0),finish=None,anchor=parent):
        return place(anchor,shape,p,size,c or color,finish or ('matte' if c else obj['material']),rot)
    def light(p,size,c=gold):
        return piece('box',p,size,c,finish='glow')
    def travel_samples():
        keys=obj['keys']
        length=0
        for a,b in zip(keys,keys[1:]):
            travel=dist(a['at'][:2],b['at'][:2])
            n=b['frame']-a['frame']
            for t in range(n):
                yield a['frame']+t,length+travel*t/n,travel/n
            length+=travel
        yield keys[-1]['frame'],length,0
    if kind=='car':
        piece('box',(0,0,-.119),(.99,.94,.39))
        piece('box',(-.05,0,.206),(.59,.83,.45),glass)
        piece('box',(-.05,0,.45),(.57,.85,.095))
        for sign in (-1,1):
            piece('box',(-.08,.421*sign,.21),(.04,.026,.4))
            for door in (-.214,.061):
                piece('box',(door,.474*sign,.007),(.058,.017,.027),ink)
            piece('box',(.205,.484*sign,.153),(.064,.122,.077))
            light((.49,.29*sign,-.08),(.025,.18,.103),cream)
            light((-.49,.29*sign,-.08),(.03,.15,.13),'#FE4529')
            for x in (-.31,.31):
                wheel=pivot('Wheel',parent,(x,.445*sign,-.299))
                wheel.scale=(obj['size'][2]/obj['size'][0],1,1)
                piece('cylinder',(0,0,0),(.40,.40,.115),ink,(90,0,0),anchor=wheel)
                piece('cylinder',(0,.06*sign,0),(.23,.23,.014),'#D4DCE8',(90,0,0),'metal',wheel)
                spoke=piece('box',(0,.071*sign,0),(.032,.012,.185),glass,anchor=wheel)
                piece('cylinder',(0,.079*sign,0),(.073,.073,.013),ink,(90,0,0),anchor=wheel)
                length=0
                for i,key in enumerate(obj['keys']):
                    if i:length+=dist(key['at'],obj['keys'][i-1]['at'])
                    spoke.rotation_euler.y=length/max(.01,.2*obj['size'][2])
                    spoke.keyframe_insert('rotation_euler',frame=key['frame'])
        piece('box',(.5,0,-.18),(.02,.31,.09),ink)
        for x in (-.494,.494):piece('box',(x,0,-.258),(.038,.918,.063),glass)
    elif kind=='person':
        skin='#D9956A'
        piece('sphere',(0,0,.323),(.56,.8,.247),skin)
        piece('sphere',(0,.035,.391),(.601,.832,.191),ink)
        piece('sphere',(0,-.391,.306),(.092,.115,.037),skin)
        piece('cylinder',(0,0,.192),(.216,.36,.14),skin)
        piece('box',(0,0,.037),(.622,.59,.335))
        piece('box',(0,0,-.109),(.615,.555,.076),ink)
        # Cancel inherited non-uniform scale at joints. Animate in units of body height.
        w,d,h=obj['size']
        rig=pivot('Joint space',parent)
        rig.scale=(h/w,h/d,1)
        samples=list(travel_samples())
        for sign in (-1,1):
            piece('sphere',(.106*sign,-.377,.325),(.056,.062,.032),ink)
            piece('sphere',(.261*sign,0,.314),(.1,.11,.048),skin)
            arm=pivot('Shoulder',rig,(.39*sign*w/h,0,.148))
            piece('sphere',(0,0,-.122),(.078,.083,.335),anchor=arm)
            piece('sphere',(0,0,-.29),(.057,.061,.085),skin,anchor=arm)
            leg=pivot('Hip',rig,(.166*sign*w/h,0,-.108))
            piece('box',(0,0,-.085),(.08,.099,.202),ink,anchor=leg)
            knee=pivot('Knee',leg,(0,0,-.17))
            piece('box',(0,0,-.083),(.074,.08,.185),ink,anchor=knee)
            foot=pivot('Ankle',knee,(0,0,-.17))
            piece('box',(0,-.023,-.024),(.082,.144,.056),wood,anchor=foot)
            for i,(f,length,speed) in enumerate(samples):
                stride=length*2*pi/(h*.76)
                weight=min(1,max(s[2] for s in samples[max(0,i-2):i+3])*scene.render.fps/h*2.4,
                           (len(samples)-1-i)/4)
                swing=sign*sin(stride)*weight
                bend=.52*max(0,sign*cos(stride))*weight
                arm.rotation_euler.x=-.44*swing
                leg.rotation_euler.x=.48*swing+bend*.48
                knee.rotation_euler.x=-bend
                foot.rotation_euler.x=bend-leg.rotation_euler.x
                leg.location.z=-.108-.34*(1-cos(.48*swing))
                leg.keyframe_insert('location',frame=f)
                for joint in (arm,leg,knee,foot):joint.keyframe_insert('rotation_euler',frame=f)
    elif kind in ('tree','pine'):
        piece('cylinder',(0,0,-.25),(.147,.147,.51),wood)
        if kind=='pine':
            for i,w in enumerate([1,.8,.61]):piece('cone',(0,0,-.044+i*.15),(w,w,.49))
        else:
            for x,y,z,w in [(0,0,.192,.65),(-.188,0,.05,.61),(.188,0,.015,.61),(0,.14,.074,.68)]:
                piece('crystal',(x,y,z),(w,w,w*.93))
    elif kind in ('house','tower'):
        house=kind=='house'
        piece('box',(0,0,-.16 if house else 0),(.88,.87,.68) if house else (1,1,1))
        if house:
            for sign in (-1,1):
                piece('box',(.234*sign,0,.324),(.59,.99,.064),'#923E2E',(0,sign*31,0))
            piece('box',(0,0,.133),(.49,.855,.49),cream,(0,45,0))
            piece('box',(.27,.204,.362),(.1,.121,.262),wood)
        piece('box',(0,-.447 if house else -.507,-.321),(.158,.025,.36),wood)
        for sign in (-1,1):
            for z in ([-.106] if house else [-.33,-.12,.09,.3]):
                light((sign*.255,-.441 if house else -.505,z),(.165,.025,.18 if house else .103))
                if house:
                    piece('box',(sign*.255,-.46,z),(.012,.017,.189),wood)
                    piece('box',(sign*.255,-.46,z),(.175,.017,.013),wood)
                    piece('box',(sign*.255,-.469,z-.1),(.203,.067,.026),wood)
                light((sign*(.449 if house else .505),.12,z),(.025,.17,.19 if house else .106))
    elif kind=='mountain':
        piece('cone',(0,0,0),(1,1,1))
        piece('cone',(0,0,.391),(.229,.229,.222),'#E1EAF4')
    elif kind=='cloud':
        for x,y,z,d in [(0,.04,.04,.92),(-.29,0,-.11,.7),(.29,0,-.129,.63)]:
            piece('sphere',(x,y,z),(.58*d,.98*d,d))
    elif kind=='streetlamp':
        piece('cylinder',(0,0,-.113),(.19,.19,.776),ink)
        piece('sphere',(0,0,.32),(.74,.74,.235),gold,finish='glow')
        piece('cone',(0,0,.44),(1,1,.12),ink)
    elif kind=='flower':
        piece('cylinder',(0,0,-.135),(.055,.055,.73),'#438742')
        for i in range(6):
            t=i*pi/3
            piece('sphere',(.286*cos(t),0,.305+.107*sin(t)),(.404,.27,.158))
        piece('sphere',(0,-.125,.305),(.349,.25,.155),gold)
    elif kind=='boat':
        piece('box',(0,0,-.385),(1,.94,.23))
        piece('cylinder',(0,0,.103),(.026,.055,.795),wood)
        piece('cone',(.142,0,.116),(.474,.13,.674),cream)
        piece('cone',(-.158,0,.037),(.337,.135,.51),'#F2AC58')
    elif kind=='rocket':
        piece('cylinder',(0,0,-.046),(.64,.64,.69))
        piece('cone',(0,0,.39),(.67,.67,.22),'#EF5741')
        piece('cylinder',(0,0,.285),(.66,.66,.036),'#EF5741')
        piece('sphere',(0,-.315,.107),(.318,.071,.147),ink)
        for sign in (-1,1):piece('cone',(sign*.333,0,-.323),(.33,.27,.351),'#EF5741')
        piece('cylinder',(0,0,-.439),(.412,.412,.112),glass)
    elif kind=='bird':
        piece('sphere',(0,0,0),(.773,.25,.499))
        piece('sphere',(.278,0,.179),(.252,.228,.462))
        piece('cone',(.428,0,.128),(.142,.122,.18),gold,(0,90,0))
        for sign in (-1,1):
            wing=pivot('Wing',parent,(0,.074*sign,.03))
            piece('sphere',(0,.212*sign,0),(.453,.432,.149),anchor=wing)
            for frame,length,speed in travel_samples():
                wing.rotation_euler.x=sign*.94*cos(frame*pi/4)*min(1,speed*26)
                wing.keyframe_insert('rotation_euler',frame=frame)
    else:
        piece(kind,(0,0,0),(1,1,1/.14 if kind=='ring' else 1))

def stage(scene,spec):
    plan=spec['direction']
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.eevee.taa_render_samples=12
    scene.world.use_nodes=True
    background=scene.world.node_tree.nodes.get('Background')
    background.inputs['Color'].default_value=(*rgb(plan['sky']),1)
    background.inputs['Strength'].default_value=1.25
    power,tint,tilt={
        'day':(3.6,'#FFF4DE',41),'sunrise':(3.9,'#FFD0A1',66),
        'dusk':(4.1,'#FFBE83',69),'night':(1.4,'#AFCBFF',52),
        'studio':(3.2,'#FFF6EB',38),'space':(3.8,'#D9E8FF',62)
    }[plan['light']]
    for strength,c,x,z in [(power,tint,tilt,-39),(power*.36,'#D4E6FF',38,62),(power*.65,'#FFE0BD',72,158)]:
        bpy.ops.object.light_add(type='SUN',rotation=(radians(x),0,radians(z)))
        sun=bpy.context.object.data
        sun.energy=strength;sun.color=rgb(c);sun.angle=.115
    if plan['ground']!='none':
        bpy.ops.mesh.primitive_plane_add(size=500)
        bpy.context.object.data.materials.append(paint(plan['ground_color'],'metal' if plan['ground']=='sea' else 'matte'))
    for item in plan['objects']:
        root=pivot(item['name'])
        animate_parts(item,root,scene)
        for key in item['keys']:
            root.location=key['at']
            root.rotation_euler=tuple(map(radians,key['rotation']))
            root.scale=tuple(v*key['scale'] for v in item['size'])
            for field in ('location','scale','rotation_euler'):root.keyframe_insert(field,frame=key['frame'])
        # Piecewise linear trajectories preserve exact positions at impacts and holds.
        for curve in root.animation_data.action.fcurves:
            for point in curve.keyframe_points:point.interpolation='LINEAR'
    if spec.get('performers'):
        from blender_actor_program import perform
        perform(scene,spec)
    bpy.ops.object.camera_add()
    cam=bpy.context.object;scene.camera=cam
    cam.data.lens=44;cam.data.clip_start=.025;cam.data.clip_end=600
    portrait=any(v.get('scan') for v in spec.get('performers',{}).values()) and len(plan['actors'])==1
    if portrait:cam.data.lens=72
    cam.rotation_mode='QUATERNION'
    for i,shot in enumerate(plan['shots']):
        start=shot['start']
        end=plan['shots'][i+1]['start']-1 if i+1<len(plan['shots']) else scene.frame_end
        scene.timeline_markers.new(shot['action'],frame=start)
        a=shot['opening'];b=shot['closing']
        for frame in range(start,end+1):
            t=(frame-start)/max(1,end-start)
            u=t*t*(3-2*t)
            angle=radians(a['angle']+u*((b['angle']-a['angle']+180)%360-180))
            elevation=radians(a['elevation']+u*(b['elevation']-a['elevation']))
            aim=Vector(a['aim']).lerp(Vector(b['aim']),u)
            radius=(a['span']+u*(b['span']-a['span']))*cam.data.lens/cam.data.sensor_width
            cam.location=aim+radius*Vector((sin(angle)*cos(elevation),-cos(angle)*cos(elevation),sin(elevation)))
            cam.rotation_quaternion=(aim-cam.location).to_track_quat('-Z','Y')
            cam.keyframe_insert('location',frame=frame)
            cam.keyframe_insert('rotation_quaternion',frame=frame)
    if spec.get('performers') and spec['settings'].get('cinema'):
        from blender_cinema_program import light_camera
        light_camera(scene,plan,cam)
        if portrait and scene.render.engine=='CYCLES':
            scene.view_settings.exposure-=.48
            for lamp in scene.objects:
                if lamp.type=='LIGHT' and lamp.data.type=='AREA':
                    if lamp.location.y>plan['actors'][0]['at'][1]:lamp.data.energy*=.38
                    elif lamp.location.x>plan['actors'][0]['at'][0]:lamp.data.energy*=.54
                    else:lamp.data.size*=.68
