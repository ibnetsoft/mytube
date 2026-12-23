"""Bounded position-based secondary motion in metres, with animated attachment targets."""
import numpy as np


def mobility(vertices,hair):
    x,y,z=vertices.T
    if hair:
        # Exclude eyelashes, eyebrows, scalp roots and any shoulder accessories.
        loose=np.maximum((y-.09)/.13,(1.68-z)/.24)
        free=((y>.055)|((abs(x)>.055)&(z>1.42)))&(z>1.39)
        return np.clip(loose,0,1)*free
    # Seams, shoes, hands and the neckline stay pinned.
    hem=np.exp(-((z-.78)/.17)**2)
    leg=np.exp(-((z-.37)/.21)**2)
    arm=(abs(x)>.185)*np.clip((.52-abs(x))/.1,0,1)
    return np.maximum.reduce([hem,.58*leg,.55*arm])*np.clip((z-.125)/.12,0,1)*np.clip((1.38-z)/.15,0,1)


class SecondaryMotion:
    def __init__(self,rest,edges,hair,fps):
        self.weight=mobility(rest,hair)[:,None]
        self.limit=.041 if hair else .012
        self.hair=hair
        self.dt=1/fps
        self.a,self.b=edges.T
        self.rest_length=np.linalg.norm(rest[self.a]-rest[self.b],axis=1,keepdims=True)
        self.fold=np.sin(rest[:,2:3]*94+rest[:,0:1]*17+rest[:,1:2]*21)
        self.degree=np.maximum(1,np.bincount(edges.ravel(),minlength=len(rest)))[:,None]
        self.previous=None
        self.velocity=np.zeros_like(rest)
        self.offset=np.zeros_like(rest)

    def step(self,target,normal):
        if self.previous is None:
            self.previous=target
            return self.offset.copy()
        # Integrate inertia relative to skinned motion. Spring-damper substeps
        # keep the short fabric time constant stable at 24, 25 and 30 fps.
        delta=target-self.previous
        speed=delta/self.dt
        velocity=self.velocity-speed
        previous=self.offset
        offset=previous.copy()
        frequency=26 if self.hair else 43
        for _ in range(4):
            acceleration=-frequency**2*offset-1.1*frequency*velocity
            acceleration[:,2]-=1.5 if self.hair else .35
            velocity+=acceleration*(self.dt/4)
            offset+=velocity*(self.dt/4)
        offset*=self.weight
        a,b=self.a,self.b
        edge=target[a]-target[b]
        baseline=np.linalg.norm(edge,axis=1,keepdims=True)
        for _ in range(3):
            diff=offset[a]-offset[b]
            moved=edge+diff
            stretch=moved*(1-baseline/np.maximum(np.linalg.norm(moved,axis=1,keepdims=True),1e-7))
            correction=.43*stretch+.17*diff
            # Jacobi edge constraints with pinned roots, independent of vertex order.
            accum=np.zeros_like(offset)
            np.add.at(accum,a,-correction)
            np.add.at(accum,b,correction)
            offset+=accum/self.degree*self.weight
        if not self.hair:
            # Compressed edges gather into short folds at flexing joints.
            squeeze=np.clip(1-baseline/np.maximum(self.rest_length,1e-6),0,.42)
            compression=np.zeros_like(self.weight)
            np.add.at(compression,a,squeeze)
            np.add.at(compression,b,squeeze)
            offset+=normal*(.009*(1+self.fold)*self.weight*compression/self.degree)
            # Keep fabric close to its moving body envelope on inward folds.
            inward=np.minimum(0,(offset*normal).sum(axis=1,keepdims=True)+.001)
            offset-=normal*inward
        mag=np.maximum(1e-8,np.linalg.norm(offset,axis=1,keepdims=True))
        offset*=np.minimum(1,self.limit*self.weight/mag)
        if np.max(np.linalg.norm(delta,axis=1))>.65:offset.fill(0)
        self.velocity=speed+(offset-previous)/self.dt
        self.offset=offset
        self.previous=target
        return offset


def modes(deltas,count=16):
    """A low-rank shape-key bake keeps long takes portable without external caches."""
    x=np.asarray(deltas,dtype=np.float32).reshape(len(deltas),-1)
    residual=x.copy()
    for _ in range(min(count,len(x))):
        energy=np.einsum('ij,ij->i',residual,residual)
        k=int(np.argmax(energy))
        if energy[k]<1e-10:break
        vector=residual[k].copy()
        coeff=np.einsum('ij,j->i',residual,vector)/energy[k]
        residual-=coeff[:,None]*vector
        yield vector.reshape((-1,3)),coeff
