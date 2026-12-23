"""Measure evaluated Blender surfaces, including clothing and shoes, after posing."""
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import bpy
import numpy as np


class Surface:
    def __init__(self, parts, prefix=None):
        self.pieces=[]
        offset=0
        for kind,obj in parts.items():
            if kind not in ('Skin_original','Outfit_original','Shoes','Body'):continue
            mesh=obj.data
            if prefix:
                groups={g.index for g in obj.vertex_groups if g.name.startswith(prefix)}
                use={v.index for v in mesh.vertices if any(g.group in groups and g.weight>.25 for g in v.groups)}
                if not use:continue
            else:use=None
            mesh.calc_loop_triangles()
            tris=[list(t.vertices) for t in mesh.loop_triangles if use is None or all(i in use for i in t.vertices)]
            if not tris:continue
            indices,faces=np.unique(np.asarray(tris,dtype=np.int32).flatten(),return_inverse=True)
            self.pieces.append((obj,indices,(faces.reshape(-1,3)+offset).tolist()))
            offset+=len(indices)
        self.faces=[tri for _,_,tris in self.pieces for tri in tris]
        if not self.faces:raise ValueError('Missing contact surface')

    def sample(self,graph):
        points=[]
        for obj,indices,_ in self.pieces:
            evaluated=obj.evaluated_get(graph)
            vertices=evaluated.data.vertices
            if len(vertices)!=len(obj.data.vertices):raise ValueError('Unexpected contact mesh topology')
            coords=np.empty(len(vertices)*3,dtype=np.float32)
            vertices.foreach_get('co',coords)
            m=np.asarray(evaluated.matrix_world)
            points.append(coords.reshape(-1,3)[indices]@m[:3,:3].T+m[:3,3])
        return np.concatenate(points)


def measure(moving,body,graph):
    vertices=moving.sample(graph)
    opponent=body.sample(graph)
    receiver=BVHTree.FromPolygons(opponent.tolist(),body.faces,all_triangles=True)
    tip=BVHTree.FromPolygons(vertices.tolist(),moving.faces,all_triangles=True)
    intersections=len(tip.overlap(receiver))
    # Sample both sides, including a sparse surface meeting dense knuckles.
    near=opponent[((opponent>=vertices.min(0)-.045)&(opponent<=vertices.max(0)+.045)).all(axis=1)]
    candidates=[(receiver.find_nearest(v)[3],tuple(v)) for v in vertices]
    candidates.extend((tip.find_nearest(v)[3],tuple(v)) for v in near)
    distance,point=min(candidates)
    return intersections,distance,point


def surfaces(parts):
    return dict(body=Surface(parts),Jab=Surface(parts,'mixamorig:LeftHand'),
                Cross=Surface(parts,'mixamorig:RightHand'),
                Kick=Surface(parts,('mixamorig:RightFoot','mixamorig:RightToeBase')))


def surface_offset(moving,body,graph,sign,clearance):
    """Find first contact along the actual strike axis, from the near side."""
    vertices=moving.sample(graph)
    opponent=body.sample(graph)
    receiver=BVHTree.FromPolygons(opponent.tolist(),body.faces,all_triangles=True)
    faces=moving.faces
    def intersects(shift):
        tip=BVHTree.FromPolygons((vertices+[shift*sign,0,0]).tolist(),faces,all_triangles=True)
        return bool(tip.overlap(receiver))
    # Start from a separated position. Bracket the first crossing before refining.
    lo=-.19
    if intersects(lo):return 0.
    for step in range(1,31):
        hi=step*.01-.19
        if intersects(hi):
            for _ in range(6):
                mid=(lo+hi)*.5
                if intersects(mid):hi=mid
                else:lo=mid
            return lo-clearance
        lo=hi
    return 0.


def check_events(scene,events,actors,parts,rigs=None):
    from blender_duel import exchange_clock
    from blender_duel_program import solve
    meshes=[surfaces(p) for p in parts]
    for frame,event,p in exchange_clock(events,scene.frame_end):
        if p['drive']<.25:continue
        scene.frame_set(frame)
        first=0 if actors[0]['role']==event['attacker'] else 1
        moving=meshes[first][event['move']]
        body=meshes[1-first]['body']
        graph=bpy.context.evaluated_depsgraph_get()
        overlap,distance,point=measure(moving,body,graph)
        before=overlap
        evade=event['response']=='Evade'
        if rigs and (overlap or (p['hit'] and not evade and distance>.003)):
            sign=1-2*first
            clearance=.035 if evade else .0014 if p['hit'] else .003+.043*(1-p['drive'])
            adjust=surface_offset(moving,body,graph,sign,clearance)
            rig=rigs[first]
            kick=event['move']=='Kick'
            side='Left' if event['move']=='Jab' else 'Right'
            joint=rig.pose.bones['mixamorig:'+side+('Foot' if kick else 'Hand')]
            target=rig.matrix_world@joint.head
            target.x+=sign*adjust
            if kick:
                hip=rig.matrix_world@rig.pose.bones['mixamorig:RightUpLeg'].head
                ray=target-hip
                pole=Vector((-ray.z*sign,-.09*sign,ray.x*sign))
            else:
                pole=Vector((-.24*sign,.38*sign*(1 if side=='Left' else -1),-1))
            if adjust:
                solve(rig,frame,side,kick,target,pole,None,keep_rotation=True)
                scene.frame_set(frame)
                graph=bpy.context.evaluated_depsgraph_get()
                overlap,distance,point=measure(moving,body,graph)
        yield frame,event,p,overlap,distance,before


def correct(scene,spec,rigs,parts):
    plan=spec['direction']
    results=[]
    for frame,event,phase,overlap,distance,before in check_events(scene,plan['exchanges'],plan['actors'],parts,rigs):
        if phase['hit'] or before or overlap:
            results.append(dict(frame=frame,hit=phase['hit'],response=event['response'],
                                triangle_pairs_before=before,triangle_pairs_after=overlap,
                                gap_mm=round(distance*1000,2)))
    return results


def crossing_frames(scene,parts):
    # A forearm, knee or other non-striking limb can cross the opponent between
    # scripted hits. Inspect both evaluated character surfaces after all corrections.
    bodies=[Surface(p) for p in parts]
    for f in range(1,scene.frame_end+1):
        scene.frame_set(f)
        graph=bpy.context.evaluated_depsgraph_get()
        a,b=[BVHTree.FromPolygons(body.sample(graph).tolist(),body.faces,all_triangles=True)
             for body in bodies]
        overlaps=a.overlap(b)
        if overlaps:yield f,len(overlaps)
