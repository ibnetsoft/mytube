import copy
import pytest
from worker.webtoon_source_text import validate_source_text

def data():
    source={'psd':'a'*64}
    subtitles=[{'text':'성녀님.'},{'text':'당신께서 오시기를 손꼽아 기다렸습니다.'}]
    ledger={'contract':'webtoon_source_text/v1','quotes':[{'id':'greeting','source_id':'psd','source_sha256':'a'*64,'region':[0,.1,1,.5],'layer_path':'/4/1','kind':'dialogue','speaker':'바하만','text':'성녀님. 당신께서 오시기를 손꼽아 기다렸습니다.','subtitle_indices':[0,1]}]}
    return ledger,subtitles,source

def test_exact_original_survives_subtitle_wrapping_but_not_rewriting():
    ledger,subs,source=data();validate_source_text(ledger,subs,source)
    subs[1]['text']='당신께서\n오시기를 손꼽아 기다렸습니다.';validate_source_text(ledger,subs,source)
    subs[1]['text']='정말 오래 기다렸습니다.'
    with pytest.raises(ValueError,match='wording changed'):validate_source_text(ledger,subs,source)

@pytest.mark.parametrize('change',[
 lambda l:l['quotes'][0].update(source_sha256='b'*64),
 lambda l:l['quotes'][0].update(subtitle_indices=[1,0]),
 lambda l:l['quotes'][0].update(subtitle_indices=[0,0]),
 lambda l:l['quotes'][0].update(region=[0,0,float('nan'),1]),
 lambda l:l['quotes'][0].update(layer_path='inferred foreground'),
 lambda l:l['quotes'].append(copy.deepcopy(l['quotes'][0])),
])
def test_changed_or_ambiguous_source_bindings_cannot_render(change):
    ledger,subs,source=data();change(ledger)
    with pytest.raises(ValueError):validate_source_text(ledger,subs,source)
