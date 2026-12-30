"""Run as a standalone unittest suite with TEMP on the test volume."""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import air_daily_series as api
import production_center as center


class TestCenter(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.cfg = dict(id='history', group='history', production='03:00', enabled=True,
                        channel='UC'+'a'*22, zone='Asia/Seoul', publication='02:20',
                        days=1, applied=True, revision='initial')
        self.now = datetime(2026,12,29,12,0,tzinfo=api.KST)
        self.slot = api.slot(self.cfg,self.now.date())
        for p in [patch.object(api,'HOME',self.home),patch.object(api,'configuration',return_value=[self.cfg]),
                  patch.object(api,'receipt_files',return_value=[]),patch.object(api,'remote',side_effect=AssertionError()),
                  patch.object(api.time,'time',return_value=self.now.timestamp()),patch.object(api,'datetime',wraps=datetime)]:
            mock = p.start()
            self.addCleanup(p.stop)
        mock.now.return_value = self.now
        self.db = api.database()
        self.addCleanup(self.db.close)
        self.db.execute("""INSERT INTO runs VALUES('history',?,?,'working','private',?,?,?,NULL,NULL)""",
                        (self.slot['day'],self.slot['release_day'],self.now.timestamp()-30,
                         self.cfg['channel'],self.slot['publish_at']))

    def catchup(self):
        with patch.object(sys,'argv',['controller','catchup']):
            return api.main()

    def test_expired_same_day_once(self):
        self.assertEqual([i['group'] for i in self.catchup()],['history'])
        self.assertEqual([],self.catchup())
        self.assertEqual('private',self.db.execute('SELECT token FROM runs').fetchone()[0])
        self.assertEqual('working',self.db.execute('SELECT phase FROM runs').fetchone()[0])

    def test_no_steal_or_reupload(self):
        for phase,until in [('working',self.now.timestamp()+1),('uploading',0),('registered',0)]:
            self.db.execute('UPDATE runs SET phase=?,until=?',(phase,until))
            self.assertEqual([],self.catchup())
        self.db.execute("DELETE FROM runs")
        self.assertEqual([],self.catchup())  # no late new episode
        self.cfg['production']='11:00'
        self.assertEqual(1,len(self.catchup()))

    def test_no_unsafe_retry(self):
        self.cfg['enabled']=False
        self.assertEqual([],self.catchup())
        self.cfg['enabled']=True
        self.cfg['revision']=self.now.isoformat()
        self.assertEqual([],self.catchup())
        self.cfg['revision']='initial'
        self.db.execute("UPDATE runs SET channel='other'")
        self.assertEqual([],self.catchup())
        self.db.execute("UPDATE runs SET channel=?",(self.cfg['channel'],))
        (self.home/'incidents').mkdir()
        file=self.home/'incidents/history-2026-12-29.json'
        for reason in ('blocked_channel_access','review','unknown'):
            file.write_text(json.dumps({**self.slot,'phase':reason}))
            self.assertEqual([],self.catchup())
        file.write_text('broken')
        self.assertEqual([],self.catchup())
        file.write_text(json.dumps({**self.slot,'phase':'transient','upload_started':False}))
        self.assertEqual(1,len(self.catchup()))

    def test_receipt_and_deadline(self):
        with patch.object(api,'receipts',return_value=[(self.slot['release_day'],'x'*11,'path')]):
            self.assertEqual([],self.catchup())
        self.cfg.update(days=0,publication='11:00')
        self.db.execute("UPDATE runs SET release_day=?,publish_at=?",('2026-12-29',api.slot(self.cfg,self.now.date())['publish_at']))
        self.assertEqual([],self.catchup())

    def test_no_observability_data_leak_or_writes(self):
        n=self.db.total_changes
        item=center.snapshot(api,[self.cfg],self.now)
        self.assertEqual(n,self.db.total_changes)
        self.assertEqual('retry',item['items'][0]['status'])
        for word in ('private','token','receipt',self.cfg['channel'],str(self.home)):
            self.assertNotIn(word,json.dumps(item))

    def test_optional_failure_does_not_cancel_sync(self):
        with patch.object(sys,'argv',['controller','sync-ack']),patch.object(api,'sync_plan',return_value=[]),patch.object(center,'push',side_effect=OSError()):
            self.assertEqual([],api.main())

    def test_reserve_guards_and_reuse(self):
        self.db.execute("UPDATE runs SET phase='registered',until=0")
        def issue():
            return center.opportunity(api,[self.cfg],self.db,self.cfg,self.slot['day'],self.now)
        with patch.object(center.shutil,'disk_usage',return_value=SimpleNamespace(free=2**30)):
            self.assertIsNone(issue())
        with patch.object(center.shutil,'disk_usage',return_value=SimpleNamespace(free=25*2**30)),patch.object(center,'signed_target',return_value=0) as target:
            self.assertIsNone(issue())
            target.return_value=2
            job=issue()
            self.assertEqual('2026-12-30',job['day'])
            self.assertIsNone(issue())
            self.assertIsNone(center.prepared(self.home,job))
            p=Path(job['folder'])
            (p/'final.mp4').write_bytes(b'test')
            (p/'notes.md').write_text('qa')
            day=self.now.date()+timedelta(days=1)
            with patch.object(center,'datetime',wraps=datetime) as clock:
                clock.now.return_value=self.now
                result=center.stock_check(api,[self.cfg],self.db,self.cfg,day,self.now,True)
            self.assertEqual('2026-12-31',result['prepare_only']['day'])
            self.assertEqual(str(p),center.prepared(self.home,job))
            self.assertIsNone(center.prepared(self.home,{**job,'revision':'changed'}))
            self.assertEqual(1,self.db.execute('SELECT count(*) FROM runs').fetchone()[0])


class DisplaySchedule(unittest.TestCase):
    def test_external_hours_do_not_change_maintenance_guards(self):
        now = datetime(2026,12,30,12,0,tzinfo=api.KST)
        for status,rule,expected in [('ACTIVE','1,9,17,19','external'),('PAUSED','1,9,17,19','off'),('ACTIVE','24,25','unknown')]:
            fixture = f'status="{status}"\nrrule="FREQ=DAILY;BYHOUR={rule};BYMINUTE=50;BYSECOND=0"'
            with patch.object(Path,'read_text',return_value=fixture), patch.object(Path,'is_file',return_value=False):
                before = list(center.external_rows(api,now))
                view = list(center.external_rows(api,now,display=True))
                self.assertEqual(before,list(center.external_rows(api,now)))
                for row in before:
                    self.assertEqual('unknown',row['status'])
                    self.assertNotIn('starts',row)
                for row in view:
                    self.assertEqual(expected,row['status'])
                    if expected != 'unknown':
                        self.assertEqual(['01:50','09:50','17:50','19:50'],row['starts'])
                    else:
                        self.assertNotIn('starts',row)


if __name__=='__main__':
    unittest.main()
