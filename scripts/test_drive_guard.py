import json
import os
import tempfile
import time
import unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import drive_guard as g


class DriveGuardTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name).resolve()
        self.bucket=self.root/'case'/'auth-web/.next/cache/webpack/client-production'
        self.bucket.mkdir(parents=True)
        self.file=self.bucket/'index.pack'
        self.file.write_bytes(b'webpack test')
        self.later=time.time()+8*86400

    def run_sweep(self, free=15,now=None):
        return g.sweep([self.root],free*g.GIB,now or self.later,time.monotonic()+5)

    def test_cache_pressure_and_age(self):
        self.assertEqual(self.run_sweep(50)['eligible'],12)
        self.assertEqual(self.run_sweep(now=time.time())['count'],0)
        self.assertTrue(self.file.exists())
        self.assertEqual(self.run_sweep()['removed'],12)
        self.assertFalse(self.file.exists())
        self.assertEqual(self.run_sweep()['count'],0)

    def test_media_and_mixed_folder_protected(self):
        for name in ('final.mp4','original.png','recording.wav','settings.json','clip.pack.mp4'):
            (self.bucket/name).write_text('source')
        self.assertEqual(self.run_sweep()['count'],0)
        self.assertEqual(len(list(self.bucket.iterdir())),6)

    def test_hard_link_and_junction_protected(self):
        other=self.root/'original'
        os.link(self.file,other)
        self.assertEqual(self.run_sweep()['count'],0)
        other.unlink()
        real=self.root/'real'
        self.bucket.rename(real)
        if os.name=='nt':
            import _winapi
            _winapi.CreateJunction(str(real),str(self.bucket))
        else:
            self.bucket.symlink_to(real,target_is_directory=True)
        self.assertEqual(self.run_sweep()['count'],0)
        self.assertTrue(self.file.exists())

    def test_caps(self):
        with patch.object(g,'MAX_BATCH',11):
            self.assertEqual(self.run_sweep()['count'],0)
        self.assertTrue(g.sweep([self.root],1,self.later,0)['partial'])
        self.assertTrue(self.file.exists())

    def test_overlapping_sync_is_read_only(self):
        api=SimpleNamespace(HOME=self.root)
        with g.exclusive(self.root),patch.object(g,'sweep') as sweep:
            self.assertEqual(g.tick(api,[],datetime.now())['state'],'unverified')
            sweep.assert_not_called()

    def test_production_priority(self):
        now=datetime(2026,12,30,10,0)
        self.assertTrue(g.busy([dict(start='10:25',status='waiting')],now))
        self.assertTrue(g.busy([dict(start='02:00',status='working')],now))
        self.assertTrue(g.busy([dict(start='09:00',status='external',external=True)],now))
        self.assertFalse(g.busy([dict(start='13:00',status='waiting')],now))

    def test_unverified_off_and_busy_never_clean(self):
        api=SimpleNamespace(HOME=self.root)
        with patch.object(g,'policy') as read,patch.object(g,'sweep') as sweep,patch.object(g,'volumes',return_value=[dict(letter='G',free=9)]):
            for opt,state in [(None,'unverified'),(dict(enabled=False,revision=1),'off'),(dict(enabled=True,revision=1),'deferred')]:
                read.return_value=opt
                self.assertEqual(g.tick(api,[dict(status='working')],datetime.now())['state'],state)
            sweep.assert_not_called()

    def test_snapshot_is_bounded_and_throttled(self):
        api=SimpleNamespace(HOME=self.root)
        with patch.object(g,'policy',return_value=dict(enabled=True,revision=1)),patch.object(g,'ROOTS',[self.root]),patch.object(g,'volumes',return_value=[dict(letter='G',free=9)]),patch.object(g.shutil,'disk_usage',return_value=SimpleNamespace(free=15)):
            result=g.tick(api,[],datetime.fromtimestamp(self.later))
            self.assertEqual(result['last']['count'],1)
            self.assertNotIn(str(self.root),json.dumps(result))
            with patch.object(g,'sweep') as sweep:
                g.tick(api,[],datetime.fromtimestamp(self.later+100))
                sweep.assert_not_called()


if __name__=='__main__':
    unittest.main()
