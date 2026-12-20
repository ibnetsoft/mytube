import os,unittest
from unittest.mock import patch
from worker.flow_worker_service import load_shopping_storage

class ShoppingStorageTests(unittest.TestCase):
    def test_only_existing_storage_settings_are_loaded_and_empty_values_keep_env(self):
        class Store:
            def request(self,method,table,params):
                self_query.append((method,table,params))
                return [{'key':'sys_api_gcs_client_email','value':'service-fixture'},
                        {'key':'sys_api_gcs_private_key','value':''},
                        {'key':'unrelated_secret','value':'ignore'}],None
        self_query=[]
        with patch.dict(os.environ,{'GCS_PRIVATE_KEY':'existing-fixture'},clear=True):
            load_shopping_storage(Store())
            self.assertEqual(os.environ['GCS_CLIENT_EMAIL'],'service-fixture')
            self.assertEqual(os.environ['GCS_PRIVATE_KEY'],'existing-fixture')
            self.assertNotIn('unrelated_secret',os.environ)
        self.assertEqual(self_query[0][:2],('GET','global_settings'))
        self.assertEqual(self_query[0][2]['limit'],4)
        self.assertNotIn('elevenlabs',self_query[0][2]['key'])
