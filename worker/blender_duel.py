"""One exchange clock drives both performers. Plan data contains no bone or file names."""
import math


def compile_duel(plan,cast):
    actors=[]
    for i,role in enumerate(cast):
        pos=[-.46 if i==0 else .46,0]
        yaw=90 if i==0 else -90
        beats=[]
        for e in plan['exchanges']:
            move=e['move'] if e['attacker']==role['role'] else e['response']
            beats.append(dict(start=e['start'],move=move,face='worried' if move=='React' else 'angry',to=pos,yaw=yaw))
        actors.append(dict(role=role['role'],at=pos,yaw=yaw,beats=beats))
    return dict(plan,actors=actors)


def pulse(f,begin,peak,end):
    t=(f-begin)/(peak-begin) if f<=peak else (end-f)/(end-peak)
    t=min(1,max(0,t))
    return t*t*(3-2*t)


def exchange_clock(events,frames):
    for i,event in enumerate(events):
        start=event['start']
        end=events[i+1]['start']-1 if i+1<len(events) else frames
        contact=start+min(16,(end-start)//2)
        for frame in range(start,end+1):
            f=frame-contact
            yield frame,event,dict(hit=f==0,wind=pulse(f,-10,-5,0),drive=pulse(f,-6,0,8),
                                    brace=pulse(f,-7,0,7),retreat=pulse(f,-7,1,10),
                                    recoil=pulse(f,-1,3,10),chamber=pulse(f,-9,-4,3),
                                    settle=math.sin(math.pi*(frame-start)/(end-start)))
