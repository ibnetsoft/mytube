import copy,json
from pathlib import Path
import pytest
from worker.shopping_product_analysis import extract_product
from worker.shopping_shorts_plan import recommend
from worker.public_product_source import ProductSourceError

STATE=json.loads((Path(__file__).resolve().parents[1]/'auth-web/tests/shopping-uniqlo-fixture.json').read_text(encoding='utf-8'))
URL='https://store-kr.uniqlo.com/kr/ko/products/E465185-000/00?colorDisplayCode=09'
def html(state=STATE):
    return '<meta property="og:title" content="Generic title"><meta property="og:image" content="https://images.example.com/navy.jpg"><div class="product-detail"><img src="https://images.example.com/unrelated.jpg"></div><script>window.__PRELOADED_STATE__ = '+json.dumps(state,ensure_ascii=False)+';</script>'

def test_variant_state_beats_global_metadata_and_excludes_other_colors():
    p=extract_product(html(),URL);plan=recommend(p)
    assert p['extraction_method']=='public_product_state'
    assert p['name']=='젠더리스 크루넥T(5부)'
    assert p['selected_options']==dict(color_code='09',color_name='BLACK',size_code='004',size_name='M')
    assert [i['url'] for i in p['images']]==['https://images.example.com/black.jpg','https://images.example.com/black-detail.jpg']
    assert p['shared_detail_images']==['https://images.example.com/shared-blue.jpg']
    assert all(i['review_status']=='url_only_not_pixel_reviewed' for i in p['images'])
    assert plan['apparel_kind']=='tops' and plan['apparel_model_gender'] is None
    assert not p['offers']
    assert any(f['field']=='sku' and f['value']=='489927' for f in p['evidence'])
    assert any(f['field']=='description' and '드롭 숄더.' in f['value'] for f in p['evidence'])
    assert all(f['source'].startswith('public_state:') for f in p['evidence'])

@pytest.mark.parametrize('url',[URL.replace('=09','=69'),URL+'&colorDisplayCode=69',URL+'&sizeDisplayCode=005',URL.replace('E465185','E123456')])
def test_unverified_or_mismatched_selection_cannot_fall_back_to_wrong_metadata(url):
    with pytest.raises(ProductSourceError,match='색상 옵션'):extract_product(html(),url)

def test_public_state_is_never_executed_and_other_stores_stay_unchanged():
    with pytest.raises(ProductSourceError):extract_product(html().replace(';</script>','; throw new Error("must not execute");</script>'),URL)
    p=extract_product(html(),'https://shop.example.com/product')
    assert p['extraction_method']=='page_metadata_only' and p['name']=='Generic title'
    assert p['images'][0]['url'].endswith('navy.jpg')

def test_image_source_reuses_public_address_limits_and_decodes_actual_bytes(monkeypatch):
    import io
    from PIL import Image
    from worker import public_product_source as net
    from tests.test_shopping_product_analysis import transport,Response
    output=io.BytesIO();Image.new('RGB',(300,400)).save(output,format='JPEG')
    transport(monkeypatch,[Response(output.getvalue(),headers={'Content-Type':'image/jpeg'})])
    result=net.fetch_product_image('https://images.example.com/black.jpg')
    assert (result['source']['width'],result['source']['height'])==(300,400)
    assert result['source']['review_status']=='downloaded_not_pixel_reviewed'
    transport(monkeypatch,[Response(b'<html>not an image</html>',headers={'Content-Type':'text/html'})])
    with pytest.raises(ProductSourceError):net.fetch_product_image('https://images.example.com/invalid.jpg')
