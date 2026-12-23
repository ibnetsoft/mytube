"""Extract body-space trajectories from CMU ZYX BVH motion records."""
from pathlib import Path
import hashlib
import numpy as np



def read_bvh(file):
    tree,motion=Path(file).read_text().split('MOTION')
    fields=motion.strip().splitlines()
    poses=np.loadtxt(fields[2:])
    if abs(float(fields[1].split(':')[1])-1/120)>1e-6:raise ValueError('Expected 120 Hz')
    parents=[]
    joint=None
    col=0
    points={}
    rot={}
    for line in tree.splitlines():
        p=line.strip().split()
        if not p:continue
        if p[0] in ('JOINT','ROOT'):joint=p[1]
        if p[0]=='End':joint=None
        if p[0]=='{':parents.append(joint)
        if p[0]=='}':parents.pop()
        if p[0]=='OFFSET':offset=np.array(p[1:],float)
        if p[0]=='CHANNELS':
            if p[-3:]!=['Zrotation','Yrotation','Xrotation']:raise ValueError('Expected CMU ZYX')
            col+=int(p[1])
            z,y,x=np.deg2rad(poses[:,col-3:col].T)
            cx,cy,cz=np.cos([x,y,z])
            sx,sy,sz=np.sin([x,y,z])
            q=np.array([[cz*cy,cz*sy*sx-sz*cx,cz*sy*cx+sz*sx],
                        [sz*cy,sz*sy*sx+cz*cx,sz*sy*cx-cz*sx],
                        [-sy,cy*sx,cy*cx]]).transpose(2,0,1)
            if len(parents)==1:
                rot[joint]=q
                points[joint]=poses[:,:3]
            else:
                parent=parents[-2]
                rot[joint]=rot[parent]@q
                points[joint]=points[parent]+rot[parent]@offset
    if poses.shape[1]!=col:raise ValueError("BVH channels")
    return points

ASSETS={
    'Head.fbx':'88fb05d9917f020e41c629a4a06b4969d145dad50846b0e5319fc0755e7dbf8b',
    'lambertian.jpg':'4fc7297835e2081cb914d1a8507fc837687102eed7bd3c6bed25b72960a09e08',
    '143_23.bvh':'718db7ec0e356968b8581c79c015b99eba0cd6a53020d8c8b51f1fcbe033416e',
    '144_05.bvh':'ff4cd70ec26ae9214d32874a1b6de353be94b20d832b965da76e819d8f0601f5',
}
CREDIT='Infinite, 3D Head Scan by Lee Perry-Smith via keijiro/InfiniteScan (CC BY 3.0 https://creativecommons.org/licenses/by/3.0/), adapted and rigged by AIR Studio. https://github.com/keijiro/InfiniteScan'
MOTION_CREDIT='Motion data from mocap.cs.cmu.edu, NSF EIA-0196217, BVH via Shriinivas/cmubvh. Retargeted by AIR Studio.'
# Zero-based indices in the source recordings, before retiming.
CLIPS={'Jab':('143_23.bvh',66,'LeftHand'),'Cross':('143_23.bvh',141,'RightHand'),
       'Kick':('144_05.bvh',360,'RightFoot')}


def verified(folder,name):
    path=Path(folder)/name
    if not path.is_file() or hashlib.sha256(path.read_bytes()).hexdigest()!=ASSETS[name]:
        raise ValueError('스캔 또는 모션 캡처 원본 검증 실패 '+name)
    return str(path.resolve())


def tracks(folder,events,frames):
    sources={}
    output={}
    for i,event in enumerate(events):
        move=event['move']
        file,peak,effector=CLIPS[move]
        if file not in sources:sources[file]=read_bvh(verified(folder,file))
        p=sources[file]
        start=event['start']
        end=events[i+1]['start']-1 if i+1<len(events) else frames
        hit=start+min(16,(end-start)//2)
        # Anatomical axes independent of studio orientation and actor size.
        h=p['Hips']
        front=(p[effector]-h)[peak]*[1,0,1]
        front/=np.linalg.norm(front)
        axes=np.stack([front,np.cross([0,1,0],front),[0,1,0]]).T
        local=lambda k:(p[k]-h)@axes
        kick=move=='Kick'
        pre,post=(66,74) if kick else (38,41)
        rel=np.arange(start,end+1)-hit
        t=peak+np.clip(rel/np.where(rel<0,min(13,hit-start),min(15,end-hit)),-1,1)*np.where(rel<0,pre,post)
        weight=np.sin(np.pi*.5*np.clip(np.minimum(t-peak+pre,peak+post-t)/15,0,1))**2
        def sample(arr):
            j=t.astype(int)
            return arr[j]+(arr[j+1]-arr[j])*(t-j)[:,None]
        tip=local(effector)
        side=effector[:-4]
        pole=local(side+('Leg' if kick else 'ForeArm'))-(tip+local(side+('UpLeg' if kick else 'Arm')))*.5
        shoulder=sample(local('LeftArm')-local('RightArm'))
        neck=sample(local('Neck'))
        twist=-np.arctan2(shoulder[:,0],shoulder[:,1])
        lean=np.arctan2(neck[:,0],neck[:,2])
        # Preserve the measured curved trajectory, remapping its endpoints to the
        # posed guard and the partner's moving target in the IK pass.
        travel=sample(tip)
        home=np.where((rel<0)[:,None],tip[peak-pre],tip[peak+post])
        delta=tip[peak]-home
        drive=np.clip(((travel-home)*delta).sum(1)/(delta**2).sum(1),0,1)
        residual=(travel-home-drive[:,None]*delta)*.06
        shift=sample((h-h[peak])@axes)*.06
        elbow=sample(pole)
        other=sample(local('RightHand' if side=='Left' else 'LeftHand'))
        other=(other-other[0])*.06
        for j,f in enumerate(range(start,end+1)):
            output[str(f)]=dict(clip=file,source=round(float(t[j]),3),weight=float(weight[j]),
                twist=float(twist[j]),lean=float(lean[j]),drive=float(drive[j]),
                arc=residual[j].tolist(),pole=elbow[j].tolist(),root=shift[j].tolist(),guard=other[j].tolist())
    return output
