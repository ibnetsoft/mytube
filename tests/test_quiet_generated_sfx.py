import wave

import numpy as np
import pytest

from worker.generated_sfx import decode


@pytest.mark.parametrize('level',[0, 1, 112, 12000])
def test_decode_quiet_room_noise_and_reject_silence(tmp_path,level):
    raw=tmp_path/'test.wav'
    clean=tmp_path/'clean.wav'
    samples=np.random.default_rng(31).integers(-level,level+1,24000,dtype=np.int16)
    with wave.open(str(raw),'wb') as w:
        w.setparams((1,2,48000,0,'NONE','not compressed'))
        w.writeframes(samples.tobytes())
    if level<=1:
        with pytest.raises(ValueError,match='silent'):
            decode(raw,clean)
        assert not clean.exists()
        return
    assert .47<decode(raw,clean)<=.5
    with wave.open(str(clean),'rb') as w:
        peak=np.abs(np.frombuffer(w.readframes(w.getnframes()),dtype='<i2')).max()
    assert 10000<peak<18000
