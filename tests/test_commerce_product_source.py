import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from worker import commerce_product_source as source
from worker.shopping_automatic import settings_for, prepare_media

ROOT = Path(__file__).resolve().parents[1]


def brief():
    return {'contract': source.CONTRACT, 'connection_id': '11111111-1111-4111-a111-111111111111',
            'product_id': '22222222-2222-4222-a222-222222222222', 'product_revision': 1,
            'variant_id': 'black-m', 'product': json.loads((ROOT/'tests/fixtures/commerce-product.json').read_text(encoding='utf-8'))}


class CatalogSourceTests(unittest.TestCase):
    def test_default_apparel_model_is_stable_across_catalog_stock_and_locator_revisions(self):
        b=brief()
        assets={'version':1,'mode':'auto','model_id':'auto','template_id':'auto','background_id':'auto',
                'preferences':{'gender':'any','age_band':'any','body_type':'any','style':'any'}}
        with tempfile.TemporaryDirectory() as directory:
            first=source.analyze_product(b,None,'fixture',lambda _:None,shopping_asset_selection=assets,target_seconds=30,source_dir=directory)
            b['product_revision']=2;b['product']['variants'][0]['stock']=0;b['product']['assets'][0]['url']+='?new-locator'
            second=source.analyze_product(b,None,'fixture',lambda _:None,shopping_asset_selection=assets,target_seconds=30,source_dir=directory)
            self.assertEqual(first['shopping_asset_plan']['model']['id'],second['shopping_asset_plan']['model']['id'])
            self.assertEqual(first['shopping_asset_plan']['garment_kind'],'tops')
            self.assertEqual(first['shopping_asset_plan']['selected_options']['color_code'],'BLACK')
            self.assertNotEqual(first['input_fingerprint'],second['input_fingerprint'])

    def test_catalog_analysis_never_fetches_a_page_and_excludes_unselected_variant_price_and_stock(self):
        b = brief()
        with tempfile.TemporaryDirectory() as directory, patch('worker.shopping_product_analysis.fetch_product_page', side_effect=AssertionError('No page fetch')):
            report = source.analyze_product(b, None, 'fixture', lambda _: None, source_dir=directory)
            self.assertEqual(report['source']['acquisition'], 'seller_catalog_snapshot')
            self.assertEqual([p['id'] for p in report['product']['images']], ['black-front-v1'])
            self.assertEqual(report['product']['selected_options']['color_code'], 'BLACK')
            self.assertEqual(report['product']['offers'], [])
            self.assertTrue(all(f['field'] not in ('price', 'stock') for f in report['product']['evidence']))
            self.assertTrue((Path(directory)/('catalog-'+report['input_fingerprint'])/'catalog.json').is_file())
            self.assertNotIn('page_verified', report['product']['extraction_method'])

    def test_settings_are_opt_in_and_catalog_needs_no_dummy_product_url(self):
        normal = {'title': 'existing longform'}
        self.assertIs(settings_for(normal, 'unchanged'), normal)
        s = {'contract': 'shopping_video_settings/v1', 'product_url': '', 'product_source': brief(),
             'target_seconds': 30, 'paid_voice_review': False, 'music': 'none', 'look': 'clean_studio',
             'format': 'auto', 'visual_style': 'auto', 'assets': None}
        value = settings_for({'shopping': s}, 'confirmed fixture', owner='owner@example.invalid')
        self.assertEqual(value['web_brief']['commerce_product']['variant_id'], 'black-m')
        self.assertEqual(value['web_brief']['commerce_source_owner'], 'owner@example.invalid')
        self.assertEqual(value['web_brief']['product_url'], '')
        self.assertEqual(value['output_format']['aspect_ratio'], '9:16')
        with self.assertRaises(ValueError):
            settings_for({'shopping': {**s, 'paid_voice_review': True}}, 'fixture')

    def test_missing_selected_variant_photos_and_changed_fingerprint_are_not_accepted(self):
        b = brief(); old = source.input_fingerprint(b)
        b['variant_id'] = 'white-m'
        self.assertNotEqual(old, source.input_fingerprint(b))
        b['product']['assets'] = b['product']['assets'][:1]
        with self.assertRaises(ValueError):
            source.validated_brief(b)

    def test_actual_photo_hash_is_enforced_before_any_pixel_review(self):
        b = brief()
        report = {'product': {'images': [b['product']['assets'][0]]}}
        with tempfile.TemporaryDirectory() as directory, patch('worker.shopping_automatic.ROOT', Path(directory)), patch('worker.public_product_source.fetch_product_image', return_value={'raw': b'wrong bytes', 'source': {'content_type': 'image/png'}}):
            with self.assertRaisesRegex(RuntimeError, '해시'):
                prepare_media(report, {'web_brief': {'shopping_automation': True, 'commerce_product': b}}, None, 'fixture')
            self.assertNotIn('automatic_media', report)

    def test_refreshed_locator_keeps_frozen_source_identity_and_requires_the_same_bytes(self):
        b = brief(); raw = b'fixture image bytes'
        b['product']['assets'][0]['sha256'] = hashlib.sha256(raw).hexdigest()
        image = copy.deepcopy(b['product']['assets'][0])
        report = {'product': {'images': [image]}}
        class Runner:
            def _stage(self, *args):
                return {'views': {'product': {'candidate_id': 1, 'evidence': 'Actual attached fixture reviewed'}}, 'quality_notes': []}
        with tempfile.TemporaryDirectory() as directory, patch('worker.shopping_automatic.ROOT', Path(directory)), patch('worker.script_worker_store.ScriptStore') as store, patch('worker.public_product_source.fetch_product_image', return_value={'raw': raw, 'source': {'content_type': 'image/png'}}) as fetch:
            store.return_value.request.return_value = ([{'id': image['id'], 'sha256': image['sha256'], 'url': 'https://shop.example.com/fresh.png'}], None)
            prepare_media(report, {'web_brief': {'shopping_automation': True, 'commerce_product': b, 'commerce_source_owner': 'owner@example.invalid'}}, Runner(), 'fixture')
            fetch.assert_called_once_with('https://shop.example.com/fresh.png')
            self.assertEqual(report['automatic_media']['product_views']['product']['source_url'], image['url'])
            self.assertEqual(report['automatic_media']['product_views']['product']['sha256'], image['sha256'])
            self.assertEqual(store.return_value.request.call_args.kwargs['body']['p_owner'], 'owner@example.invalid')


if __name__ == '__main__':
    unittest.main()


def test_expired_uploaded_photo_uses_only_verified_owned_storage_path(monkeypatch):
    from worker import cowork_scene_assets
    raw=b'fixture original bytes';sha=hashlib.sha256(raw).hexdigest();b=brief()
    path='commerce-sources/'+b['connection_id']+'/'+sha+'.png'
    image={'id':'upload-'+sha,'sha256':sha,'mime_type':'image/png','url':'https://storage.googleapis.com/air-studio-prod/'+path+'?X-Goog-Expires=1&expired=true'}
    calls=[]
    monkeypatch.setenv('GCS_BUCKET_NAME','air-studio-prod')
    monkeypatch.setattr(cowork_scene_assets,'_download_gcs_bytes',lambda bucket,key:(calls.append((bucket,key)) or raw))
    assert source.stored_original(image,b,True)['raw']==raw
    assert calls==[('air-studio-prod',path)]
    calls.clear()
    assert source.stored_original(image,b,False) is None
    assert source.stored_original(image,{**b,'connection_id':'33333333-3333-4333-a333-333333333333'},True) is None
    assert source.stored_original({**image,'url':image['url'].replace('air-studio-prod','another-bucket')},b,True) is None
    assert source.stored_original({**image,'id':'external-photo'},b,True) is None
    assert calls==[]
    monkeypatch.setattr(cowork_scene_assets,'_download_gcs_bytes',lambda *args:b'changed bytes')
    import pytest
    with pytest.raises(ValueError):source.stored_original(image,b,True)
