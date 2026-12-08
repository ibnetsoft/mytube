import copy
import hashlib
import json
import socket
from pathlib import Path
import pytest
from worker import public_product_source as net
from worker import shopping_product_analysis as product

URL = 'https://shop.example.com/products/desk-box?variant=blue'
PRODUCT = {'@type': 'Product', 'name': '책상 수납함', 'url': URL, 'description': '접어서 보관할 수 있는 책상 수납함입니다.',
    'brand': {'@type': 'Brand', 'name': 'Fixture'}, 'sku': 'BX-01', 'material': 'steel', 'color': 'blue',
    'image': ['/box.jpg', {'url': '/side.jpg'}],
    'additionalProperty': [{'@type': 'PropertyValue', 'name': '가로', 'value': 24, 'unitText': 'cm'}],
    'offers': {'@type': 'Offer', 'price': '12,900', 'priceCurrency': 'KRW', 'availability': 'https://schema.org/InStock'}}


def html(value=PRODUCT):
    return '<html><title>Store</title><script type="application/ld+json">' + json.dumps(value, ensure_ascii=False) + '</script></html>'


def page(value=PRODUCT):
    body = html(value)
    return {'html': body, 'raw': body.encode(), 'source': {'requested_url': URL, 'final_url': URL,
        'fetched_at': '2026-12-08T00:00:00+00:00', 'sha256': hashlib.sha256(body.encode()).hexdigest()}}


class Runner:
    def __init__(self, bad=False):
        self.calls, self.bad = [], bad

    def _stage(self, identity, name, context, task):
        self.calls.append((name, context, task))
        return {'selected_evidence_ids': ['invented' if self.bad else context['allowed_evidence_ids'][0]], 'hook_structure': 'feature_focus'}


def test_structured_product_preserves_exact_evidence_and_option_price():
    result = product.extract_product(html(), URL)
    assert result['name'] == PRODUCT['name']
    assert result['offers'][0]['amount'] == '12900'
    assert result['offers'][0]['currency'] == 'KRW'
    assert result['images'][0]['url'] == 'https://shop.example.com/box.jpg'
    assert all(i['review_status'] == 'url_only_not_pixel_reviewed' for i in result['images'])
    assert any(f['value'] == '가로: 24 cm' for f in result['evidence'])
    assert not result['unknown_fields']


def test_main_product_selection_does_not_take_related_products():
    unrelated = {**PRODUCT, 'name': '추천 상품', 'url': 'https://shop.example.com/other', 'offers': {}}
    result = product.extract_product(html({'@graph': [unrelated, PRODUCT]}), URL)
    assert result['name'] == PRODUCT['name']
    with pytest.raises(net.ProductSourceError, match='여러 상품'):
        product.extract_product(html([unrelated, {**PRODUCT, 'url': 'https://shop.example.com/another', 'offers': {}}]), URL)


def test_aggregate_and_multiple_prices_are_not_a_single_fixed_price():
    data = {**PRODUCT, 'offers': [{'@type': 'AggregateOffer', 'lowPrice': '9000'}, {'price': '19000', 'priceCurrency': 'KRW'}]}
    result = product.extract_product(html(data), URL)
    assert len(result['offers']) == 2
    assert result['offers'][0]['kind'] == 'starting_from'
    assert result['offers'][0]['currency'] is None
    assert 'currency' in result['unknown_fields']
    assert any('시작 가격' in f['value'] for f in result['evidence'])


def test_metadata_only_result_is_partial_and_never_uses_a_site_slogan():
    body = '<meta property="og:title" content="외장 저장장치"><meta name="description" content="Smarter Shopping, Better Living! Aliexpress.com"><meta property="og:image" content="/box.png">'
    result = product.extract_product(body, URL)
    assert result['description'] == ''
    assert not result['offers']
    assert result['extraction_method'] == 'page_metadata_only'
    assert {f['field'] for f in result['evidence']} == {'name'}
    assert 'image_only_details_not_extracted' in result['limitations']


@pytest.mark.parametrize('body', ['<title>Access denied</title>', '<input type="password"><title>Login</title>', '<h1>Nothing here</h1>'])
def test_login_challenge_or_empty_pages_cannot_become_products(body):
    with pytest.raises(net.ProductSourceError):
        product.extract_product(body, URL)


def test_source_analysis_selects_existing_facts_and_archives_original(monkeypatch, tmp_path):
    source = page()
    monkeypatch.setattr(product, 'fetch_product_page', lambda url: copy.deepcopy(source))
    runner = Runner()
    report = product.analyze_product(URL, runner, 'fixture', source_dir=tmp_path)
    assert report['status'] == 'ready'
    assert report['selling_points'][0] in report['product']['evidence']
    archive = tmp_path / report['source']['archive_id']
    assert (archive / 'source.html').read_bytes() == source['raw']
    assert json.loads((archive / 'analysis.json').read_text(encoding='utf-8')) == report
    assert runner.calls[0][0] == '02_shopping_product_analysis'
    assert 'untrusted reference DATA' in runner.calls[0][2]


def test_invented_evidence_cannot_become_a_success_after_bounded_retries(monkeypatch, tmp_path):
    monkeypatch.setattr(product, 'fetch_product_page', lambda url: page())
    runner = Runner(bad=True)
    with pytest.raises(ValueError, match='after 3 attempts'):
        product.analyze_product(URL, runner, 'fixture', source_dir=tmp_path)
    assert len(runner.calls) == 3
    assert json.loads(next(tmp_path.glob('*/analysis.json')).read_text(encoding='utf-8'))['status'] == 'analysis_failed'


def test_metadata_without_product_specific_features_stops_before_ai(monkeypatch, tmp_path):
    source = page()
    source['html'] = '<meta property="og:title" content="商品"><meta property="og:description" content="Smarter Shopping, Better Living! Aliexpress.com">'
    monkeypatch.setattr(product, 'fetch_product_page', lambda url: source)
    runner = Runner()
    with pytest.raises(net.ProductSourceError, match='詳細説明|상세 설명'):
        product.analyze_product(URL, runner, 'fixture', source_dir=tmp_path)
    assert runner.calls == []
    saved = json.loads(next(tmp_path.glob('*/analysis.json')).read_text(encoding='utf-8'))
    assert saved['status'] == 'needs_product_source'
    assert saved['product']['name'] == '商品'


def test_explicit_extra_details_stay_distinct_from_page_verified_facts(monkeypatch, tmp_path):
    source = page()
    source['html'] = '<meta property="og:title" content="商品"><meta property="og:image" content="/main.jpg">'
    monkeypatch.setattr(product, 'fetch_product_page', lambda url: source)
    report = product.analyze_product(URL, Runner(), 'fixture', source_dir=tmp_path, provided_details='사용자가 직접 확인한 규격 설명')
    assert report['status'] == 'partial'
    assert report['selling_points'][0]['source'].startswith('user_submission:')
    assert 'price' in report['product']['unknown_fields']
    assert report['input_fingerprint'] == product.input_fingerprint(URL, '사용자가 직접 확인한 규격 설명')


@pytest.mark.parametrize('url', ['http://127.0.0.1/x', 'http://[::1]/x', 'http://169.254.169.254/', 'https://localhost/a',
    'https://shop.local/x', 'https://name:password@shop.example.com/x', 'file:///a', 'https://shop.example.com:8080/x', 'https://shop.example.com/\nInjected'])
def test_non_public_or_credential_urls_rejected(url):
    with pytest.raises(net.ProductSourceError):
        net.public_url(url)


def test_dns_rebinding_or_mixed_private_answers_rejected(monkeypatch):
    monkeypatch.setattr(socket, 'getaddrinfo', lambda *a, **k: [(2, 1, 6, '', ('8.8.8.8', 443)), (2, 1, 6, '', ('127.0.0.1', 443))])
    with pytest.raises(net.ProductSourceError):
        net._address('shop.example.com', 443)


class Response:
    def __init__(self, body=b'', status=200, headers=None):
        self.body, self.status = body, status
        self.headers = {'Content-Type': 'text/html; charset=utf-8', **(headers or {})}

    def getheader(self, key, default=None):
        return self.headers.get(key, default)

    def read(self, count):
        result, self.body = self.body[:count], self.body[count:]
        return result


def transport(monkeypatch, replies):
    calls = []
    monkeypatch.setattr(net, '_address', lambda host, port: '8.8.8.8')
    class Connection:
        def request(self, method, target, headers):
            calls.append((method, target, headers))
        def getresponse(self):
            return replies.pop(0)
        def close(self):
            pass
    monkeypatch.setattr(net, '_connection', lambda *a: Connection())
    return calls


def test_redirects_are_revalidated_and_never_send_cookies(monkeypatch):
    calls = transport(monkeypatch, [Response(status=302, headers={'Location': 'http://127.0.0.1/private'})])
    with pytest.raises(net.ProductSourceError):
        net.fetch_product_page(URL)
    assert len(calls) == 1
    assert 'Cookie' not in calls[0][2] and 'Authorization' not in calls[0][2]


def test_short_link_chain_preserves_the_original_and_final_sources(monkeypatch):
    calls = transport(monkeypatch, [Response(status=302, headers={'Location': URL}), Response(html().encode())])
    result = net.fetch_product_page('https://short.example.com/a')
    assert result['source']['requested_url'] == 'https://short.example.com/a'
    assert result['source']['final_url'] == URL
    assert len(calls) == 2
    assert result['source']['sha256'] == hashlib.sha256(result['raw']).hexdigest()


@pytest.mark.parametrize('reply', [Response(status=403), Response(status=429), Response(headers={'Content-Type': 'application/pdf'}),
    Response(headers={'Content-Length': str(net.MAX_BYTES + 1)}), Response(b'x' * (net.MAX_BYTES + 1))])
def test_http_errors_and_bounded_sources_fail_truthfully(monkeypatch, reply):
    transport(monkeypatch, [reply])
    with pytest.raises(net.ProductSourceError):
        net.fetch_product_page(URL)


def test_pinned_https_uses_the_validated_ip_and_original_tls_hostname(monkeypatch):
    calls = []
    class Sock:
        def close(self):
            pass
    monkeypatch.setattr(socket, 'create_connection', lambda target, timeout: calls.append(target) or Sock())
    conn = net._connection(__import__('urllib.parse', fromlist=['urlsplit']).urlsplit(URL), '8.8.8.8', 5)
    class TLS:
        def wrap_socket(self, sock, server_hostname):
            calls.append(server_hostname)
            return sock
    assert conn._context.check_hostname
    conn._context = TLS()
    conn.connect()
    assert calls == [('8.8.8.8', 443), 'shop.example.com']


def test_real_manual_shorts_path_analyzes_before_script_and_preserves_frozen_evidence(monkeypatch, tmp_path):
    from worker import script_manual_workflow as manual
    from worker.web_topic_submissions import BriefPreparationError
    fetches = []
    monkeypatch.setattr(product, 'fetch_product_page', lambda url: fetches.append(url) or page())
    original = product.analyze_product
    monkeypatch.setattr(product, 'analyze_product', lambda *args, **kwargs: original(*args, **kwargs, source_dir=tmp_path))
    request = {'mode': 'new', 'manual_stages': True, 'production_mode': 'standard',
        'web_brief': {'content_type': 'shopping_shorts', 'product_url': URL},
        'output_format': {'version': 1, 'mode': 'shorts', 'aspect_ratio': '9:16'},
        'shorts_production': {'version': 1, 'target_seconds': 35, 'structure': 'explain'}}
    class ManualRunner(Runner):
        def _stage(self, identity, name, context, task):
            if name == '02_shopping_product_analysis':
                return super()._stage(identity, name, context, task)
            self.calls.append((name, context, task))
            assert context['shopping_product_analysis']['selling_points']
            if name.endswith('_review'):
                return {'passed': True, 'issues': [], 'evidence': 'source-bound planned script'}
            if name.startswith('manual_2'):
                return {'cuts': [{'cut_id': str(i), 'scene_id': str(i), 'image_prompt': 'Box in portrait frame', 'references': ['actual product image URL, not pixel reviewed']} for i in range(3)], 'quality_notes': []}
            return {'scenes': [{'scene_id': str(i), 'title': beat, 'visual_action': 'A box on a desk', 'spoken_blocks': [],
                'shorts_beat': beat, 'target_duration_seconds': seconds} for i, (beat, seconds) in enumerate([('hook', 3), ('core', 27), ('payoff', 5)])], 'quality_notes': []}
    runner = ManualRunner()
    candidate = manual.initial('fixture', copy.deepcopy(request), lambda _: None, runner=runner)
    report = candidate['structure']['shopping_product_analysis']
    assert candidate['shopping_product_analysis'] == report
    assert candidate['manual_workflow']['shopping_product_analysis'] == report
    assert fetches == [URL]
    assert runner.calls[0][0] == '02_shopping_product_analysis'
    assert 'Shopping source policy' in runner.calls[1][2]
    before = copy.deepcopy(report)
    manual.generate(1, request, candidate['manual_workflow'], 'fixture', lambda _: None, runner=runner)
    assert fetches == [URL] and candidate['manual_workflow']['shopping_product_analysis'] == before
    request['web_brief']['transcript'] = 'changed product material'
    with pytest.raises(BriefPreparationError):
        manual.generate(1, request, candidate['manual_workflow'], 'fixture', lambda _: None, runner=runner)
    request['web_brief'].pop('transcript')
    request['web_brief']['product_url'] = 'https://shop.example.com/different'
    with pytest.raises(BriefPreparationError, match='상품 URL'):
        manual.generate(1, request, candidate['manual_workflow'], 'fixture', lambda _: None, runner=runner)


def test_source_failure_stops_real_manual_path_before_script(monkeypatch):
    from worker import script_manual_workflow as manual
    from worker.web_topic_submissions import BriefPreparationError
    def blocked(*args):
        raise net.ProductSourceError('상품 상세 설명이 필요합니다.')
    monkeypatch.setattr(product, 'fetch_product_page', blocked)
    runner = Runner()
    with pytest.raises(BriefPreparationError, match='상품 상세'):
        manual.initial('fixture', {'web_brief': {'content_type': 'shopping_shorts', 'product_url': URL}}, lambda _: None, runner=runner)
    assert not runner.calls


def test_compressed_page_limit_is_enforced_after_inflation(monkeypatch):
    import gzip
    transport(monkeypatch, [Response(gzip.compress(b'x' * (net.MAX_BYTES + 1)), headers={'Content-Encoding': 'gzip'})])
    with pytest.raises(net.ProductSourceError, match='압축'):
        net.fetch_product_page(URL)
