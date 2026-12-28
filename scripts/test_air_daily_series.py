from contextlib import closing
import argparse
import concurrent.futures
import importlib.util
import json
import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

spec=importlib.util.spec_from_file_location('controller',Path(__file__).with_name('air_daily_series.py'))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class DailySeriesTest(unittest.TestCase):
    def setUp(self):
        self.remote_rows={}
        def remote(method,params,json=None,ignore_duplicates=False):
            if method=='POST':
                self.assertTrue(ignore_duplicates)
                for row in json:self.remote_rows.setdefault(row['key'],row)
            else:
                keys=params['key'][4:-1].split(',')
                return [self.remote_rows[key] for key in keys if key in self.remote_rows]
        mocked=patch.object(m,'remote',remote);mocked.start();self.addCleanup(mocked.stop)
        self.folder=tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        for attr in ('HOME','DRAMA','MEDIA'):
            ctx=patch.object(m,attr,Path(self.folder.name));ctx.start();self.addCleanup(ctx.stop)
        self.date='2026-12-27'
        self.now=datetime.fromisoformat(self.date+'T21:01:00+09:00')
        self.cfg=dict(id='ko-drama',enabled=True,production='21:00',publication=None,days=0,
                      channel='UC4u8KzLyxVo_iyKTip1TYOg',zone='Asia/Seoul',revision='initial',group='drama')
        m.database().close()

    def call(self,command,cfg=None,**kw):
        args=argparse.Namespace(command=command,day=self.date,token=kw.get('token'),video=kw.get('video'))
        db=m.database()
        try:return m.transition(db,cfg or self.cfg,args,self.now)
        finally:db.close()

    def test_frozen_performance(self):
        import channel_feedback as feedback
        channel=self.cfg['channel']
        now=int(feedback.time.time()*1000)
        vid={'series':'ko-drama','id':'testvideo01','published':now-86400000,
             'points':{'24':{'at':now,'views':72,'analysis':{'mode':'test'}}}}
        key='air_public_metrics_v1:'+channel
        self.remote_rows[key]={'key':key,'value':json.dumps({'channel':channel,'videos':[vid]})}
        with patch.object(feedback,'BASE',m.HOME):
            feedback.record(m.remote,'ko-drama',vid['id'],24,{'views':72,'impressions':650,'ctr':1.4},now)
            direction=self.call('claim')['production_direction']
            self.assertIn('썸네일',direction['experiment'])
            self.assertEqual(direction['reference_video'],vid['id'])
            self.assertEqual(feedback.brief('history',channel,self.date,m.remote),{})
            del self.remote_rows[key]
            with closing(m.database()) as db:db.execute('UPDATE runs SET until=0')
            self.assertEqual(self.call('claim')['production_direction'],direction)

    def test_concurrent_threads_cannot_start_two_copies(self):
        def start(_):
            try:return self.call('claim')['token']
            except ValueError:return None
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            tokens=list(pool.map(start,range(5)))
        self.assertEqual(sum(bool(t) for t in tokens),1)
        self.assertTrue(self.call('claim',dict(self.cfg,id='ja-drama'))['token'])

    def test_disable_retarget_and_uncertain_upload(self):
        token=self.call('claim')['token']
        with self.assertRaises(ValueError):self.call('before-upload',dict(self.cfg,enabled=False),token=token)
        changed=dict(self.cfg,channel='UC3KbFJTqYtoautDGWlL21lg',publication='22:45')
        send=self.call('before-upload',changed,token=token)
        self.assertEqual(send['channel'],changed['channel'])
        self.assertTrue(send['publish_at'].startswith(self.date+'T22:45'))
        with self.assertRaises(ValueError):self.call('before-upload',changed,token=token)
        with self.assertRaises(ValueError):self.call('claim',changed)
        with closing(m.database()) as db:self.assertEqual(m.plan(db,[changed],'drama',self.now)[0]['action'],'reconcile')

    def test_registered_receipt_survives_channel_and_release_day_edits(self):
        root=m.DRAMA/self.date;root.mkdir()
        receipt=root/'youtube-upload.json'
        receipt.write_text(json.dumps({'videoId':'abcdefghijk','date':self.date}),encoding='utf8')
        with closing(m.database()) as db:
            self.assertEqual(m.import_existing(db,[self.cfg]),1)
            self.assertEqual(m.import_existing(db,[self.cfg]),0)
        receipt.unlink()
        with self.assertRaises(ValueError):self.call('claim',dict(self.cfg,days=1,publication='12:00'))

    def test_server_claim_blocks_local_on_same_release_day(self):
        slot=m.slot(self.cfg,self.date)
        prefix='air_legacy_episode_v1:'+m.hashlib.sha256(b'ejsh0519@naver.com').hexdigest()+':ko-drama:release:'
        key=prefix+slot['release_day']
        self.remote_rows[key]={'key':key,'value':'{"executor":"server","day":"2026-12-26"}'}
        with self.assertRaisesRegex(ValueError,'점유'):self.call('claim')
        with closing(m.database()) as db:self.assertEqual(db.execute('SELECT count(*) FROM runs').fetchone()[0],0)

    def test_early_wake_waits_and_late_wake_claims_original_day(self):
        with closing(m.database()) as db:
            early=self.now.replace(hour=20,minute=55)
            plan=m.plan(db,[self.cfg],'drama',early)
            self.assertEqual(plan[0]['action'],'wait_until')
            c=dict(self.cfg,production='23:59')
            self.now=datetime.fromisoformat('2026-12-28T00:03+09:00')
            self.assertEqual(m.plan(db,[c],'drama',self.now)[0]['day'],self.date)
            self.assertEqual(self.call('claim',c)['day'],self.date)

    def test_eastern_wall_clock_and_dst(self):
        east=dict(self.cfg,zone='America/New_York',publication='20:00',production='17:00')
        self.assertTrue(m.slot(east,'2027-01-13')['publish_at'].endswith('-05:00'))
        self.assertTrue(m.slot(east,'2027-07-13')['publish_at'].endswith('-04:00'))
        self.assertEqual(m.slot(dict(east,days=1,publication='02:30'),'2027-03-13')['publish_at'],'2027-03-14T03:30:00-04:00')

if __name__=='__main__':unittest.main()
