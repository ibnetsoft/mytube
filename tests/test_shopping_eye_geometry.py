from types import SimpleNamespace
import numpy as np
from worker.shopping_face_landmarks import eye_geometry

def points(transform=lambda x,y:(x,y),gaze=0):
    values={33:(100,100),133:(120,100),468:(110+gaze,101),263:(160,100),362:(180,100),473:(170+gaze,101)}
    return {i:SimpleNamespace(x=transform(*p)[0]/720,y=transform(*p)[1]/1280) for i,p in values.items()}

def test_head_translation_scale_and_rotation_do_not_become_gaze():
    source=eye_geometry(points(),720,1280)
    changed=eye_geometry(points(lambda x,y:(2*x-y+50,x+2*y+25)),720,1280)
    assert np.allclose(source['relative_irises'],changed['relative_irises'])

def test_actual_pupil_movement_survives_in_eye_basis():
    source=eye_geometry(points(),720,1280)
    changed=eye_geometry(points(gaze=1),720,1280)
    assert np.allclose(np.asarray(changed['relative_irises'])-source['relative_irises'],[[.05,0],[.05,0]])
