import numpy as np
import pytest
from worker.blender_secondary import SecondaryMotion,modes
from worker.blender_scene_render import validate


def grid():
    points=np.array([[0,.16,1.54],[.01,.16,1.54],[0,.16,1.55],[.01,.16,1.55],
                     [0,-.04,1.62]],np.float32)
    edges=np.array([[0,1],[0,2],[1,3],[2,3],[3,4]])
    return points,edges


def test_inertia_preserves_roots_and_settles():
    rest,edges=grid()
    sim=SecondaryMotion(rest,edges,True,24)
    normal=np.zeros_like(rest)
    sim.step(rest,normal)
    motion=[]
    for i in range(32):
        delta=sim.step(rest+[.06,0,0],normal)
        assert np.isfinite(delta).all()
        assert np.linalg.norm(delta,axis=1).max()<=.041001
        assert np.all(delta[-1]==0)
        motion.append(delta[0,0])
    assert motion[0]<0
    assert abs(motion[-1])<.0001
    assert np.all(sim.step(rest+[2.,0,0],normal)==0)


@pytest.mark.parametrize('fps',[24,25,30])
def test_clothing_pin_compression_and_no_inward_spikes(fps):
    rest,edges=grid()
    rest[:,2]-=.76
    rest[-1,2]=.08
    sim=SecondaryMotion(rest,edges,False,fps)
    normal=np.zeros_like(rest);normal[:,0]=1
    sim.step(rest,normal)
    folded=rest.copy()
    folded[1,0]*=.68
    displacement=sim.step(folded,normal)
    assert displacement[:,0].min()>=-.001001
    assert np.linalg.norm(displacement,axis=1).max()<=.012001
    assert np.allclose(displacement[-1],0)
    assert np.linalg.norm(displacement[:2])>0


def test_shape_bake_is_self_contained_and_bounded():
    rng=np.random.default_rng(46)
    frames=rng.normal(size=(9,8,3))*.003
    keys=list(modes(frames))
    assert len(keys)<=9
    assert all(np.abs(c).max()<=1.0001 for _,c in keys)
    rebuilt=sum(c[:,None,None]*v[None] for v,c in keys)
    assert np.allclose(rebuilt,frames,atol=1e-6)
    assert list(modes(frames*0))==[]


def test_physics_needs_cast_and_cinema():
    with pytest.raises(ValueError,match='배역'):
        validate(dict(contract='blender_scene/v1',settings=dict(physical=True,template='script_3d'),clock={},size={}))
