import hashlib
import json
import os
import tempfile
import unittest
from datetime import datetime,timedelta
from pathlib import Path
from unittest.mock import patch

import air_daily_series as api
import upload_cleanup as u


class Cleanup(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name).resolve()
        self.use(api,'HOME',root/'Codex/DailySeries')
        self.use(api,'MEDIA',root/'Media/AIRStudio')
        self.use(api,'DRAMA',root/'NightlyThrillers')
        self.use(u,'QA',root/'QA')
        self.use(u,'PREP',root/'Temp')
        api.HOME.mkdir(parents=True)
        self.db=api.database()
        self.addCleanup(self.db.close)
        self.now=datetime.now(api.KST)+timedelta(minutes=25)
        self.time=(self.now-timedelta(minutes=23)).isoformat()
        self.day=self.time[:10]
        self.revision=int((self.now.timestamp()-3600)*1000)
        self.setting=u.guard.policy_value('test',True,self.revision,u.KEY)
        self.policy=self.enterContext(patch.object(u.guard,'policy',return_value=self.setting))
        self.channel='UC'+'c'*22
        self.root=api.MEDIA/'LoveYou3am/Series/012'
        self.root.mkdir(parents=True)
        self.video=self.root/'episode.mp4'
        self.video.write_bytes(b'finished')
        self.sha=hashlib.sha256(b'finished').hexdigest()
        self.pic=self.root/'original.png'
        self.pic.write_bytes(b'frame')
        self.receipt=self.root/'youtube.json'
        self.vid='abcdefghijk'
        self.publish=(self.now+timedelta(hours=5)).isoformat()
        self.data=dict(id=self.vid,cid=self.channel,publishAt=self.publish,scheduled=self.publish,
                       checkedAt=self.time,pending=False,processing='succeeded',sha256=self.sha)
        self.write()
        self.insert('x-story',self.receipt,self.vid,self.publish)

    def use(self,obj,name,value):
        self.enterContext(patch.object(obj,name,value))

    def write(self):
        self.receipt.write_text(json.dumps(self.data))

    def insert(self,name,p,vid,pub=None):
        self.db.execute("INSERT INTO runs VALUES (?,?,?,'registered',NULL,0,?,?,?,?)",
                        (name,self.day,self.day,self.channel,pub,vid,str(p)))

    def tick(self,items=None):
        return u.tick(api,items or [],self.now)

    def test_future_scheduled_keeps_receipt_history_stock_and_other_episodes(self):
        other=self.root.parent/'013'
        extra=u.QA/'AIRStudioEpisodes/x-story'/self.day
        protected=[other,self.root/'shared',api.HOME/'reserve/x-story'/self.day]
        for p in protected+[extra]:
            p.mkdir(parents=True)
            (p/'final.mp4').write_bytes(b'stock')
        result=self.tick()
        self.assertEqual(result['history'][0]['count'],3)
        self.assertFalse(self.video.exists() or self.pic.exists() or (extra/'final.mp4').exists())
        self.assertTrue(self.receipt.exists())
        self.assertTrue(all((p/'final.mp4').exists() for p in protected))
        self.assertEqual(self.tick()['history'],result['history'])
        self.assertEqual(self.db.execute('SELECT phase FROM runs').fetchone()[0],'registered')

    def test_no_cleanup_without_positive_verification(self):
        for key,val in [('id','other'),('pending',True),('cid','other'),('processing','processing'),
                        ('scheduled',self.time),('status','draft'),('sha256','0'*64),
                        ('checkedAt',self.now.isoformat()),('checkedAt',(self.now-timedelta(days=1)).isoformat())]:
            with self.subTest(key=key),patch.dict(self.data,{key:val}):
                self.write()
                self.assertEqual(self.tick()['waiting'],1)
                self.assertTrue(self.video.exists() and self.pic.exists())
        self.write()
        self.db.execute("UPDATE runs SET phase='uploading'")
        self.assertEqual(self.tick()['history'],[])
        self.assertTrue(self.video.exists())

    def test_policy_lock_and_active_jobs(self):
        self.assertEqual(self.tick([dict(status='working')])['state'],'deferred')
        self.policy.return_value=None
        self.assertEqual(self.tick()['state'],'unverified')
        off={**self.setting,'enabled':False}
        self.policy.return_value=off
        self.assertEqual(self.tick()['state'],'off')
        self.policy.side_effect=[self.setting,off]
        self.assertEqual(self.tick()['state'],'unverified')
        self.assertTrue(self.video.exists())

    def test_no_unrelated_receipt_or_link(self):
        outside=api.HOME/'youtube.json'
        outside.write_bytes(self.receipt.read_bytes())
        self.db.execute("UPDATE runs SET receipt=?",(str(outside),))
        self.assertEqual(self.tick()['waiting'],1)
        self.db.execute("UPDATE runs SET receipt=?",(str(self.receipt),))
        os.link(self.pic,api.HOME/'shared.png')
        self.assertEqual(self.tick()['waiting'],1)
        self.assertTrue(self.pic.exists() and self.video.exists())

    def test_limited_batch_keeps_final_for_reverification(self):
        for i in range(301):
            (self.root/f'{i}.jpg').write_bytes(b'frame')
        self.assertEqual(self.tick()['waiting'],1)
        self.assertTrue(self.video.exists())
        self.assertEqual(self.tick()['waiting'],0)
        self.assertFalse(self.video.exists())

    def test_both_drama_uploads_required(self):
        self.db.execute('DELETE FROM runs')
        for i,name in enumerate(u.DRAMAS):
            folder=api.DRAMA/self.day/('ja' if i else '')
            folder.mkdir(parents=True)
            (folder/'film.mp4').write_bytes(b'finished')
            p=folder/'youtube-upload.json'
            vid='d'*10+str(i)
            p.write_text(json.dumps(dict(videoId=vid,channelId=self.channel,updatedAt=self.time,
                privacyStatus='public',publicVerified=True,playbackVerified=True,hdProcessed=True,
                channelVerified=True,fileSha256=self.sha)))
            self.insert(name,p,vid)
            self.assertEqual(self.tick()['waiting'],1-i)
            self.assertEqual((folder/'film.mp4').exists(),not i)
        self.assertEqual(len(list(api.DRAMA.rglob('*.mp4'))),0)

    def test_multisite_requires_three_confirmations(self):
        self.db.execute('DELETE FROM runs')
        folder=api.MEDIA/('GyeolsimTravel-'+self.day)
        folder.mkdir()
        file=folder/'tour.mp4'
        file.write_bytes(b'finished')
        receipt=api.HOME.parents[1]/'Productions/GyeolsimTravel-Daily/history'/f'{self.day}.json'
        receipt.parent.mkdir(parents=True)
        points={k:dict(id=self.vid,url='https://example.com',status='published',verifiedAt=self.time,
                       target=u.TRAVEL) for k in ('youtube','blog','clip')}
        for status in ('draft','published'):
            points['clip']['status']=status
            receipt.write_text(json.dumps(dict(destinations=points,status='published',sha256=self.sha,
                uploadId=self.vid,date=self.day,channel=u.TRAVEL)))
            self.tick()
            self.assertEqual(file.exists(),status=='draft')

    def test_explicit_studio_history_requires_matching_time_and_identity(self):
        self.db.execute('DELETE FROM runs')
        folder=api.MEDIA/'histori'/(self.day+'-event')
        folder.mkdir(parents=True)
        vid=folder/'history.mp4'
        vid.write_bytes(b'finished')
        self.insert('history',folder/'게시 정보.json',self.vid,self.publish)
        proof=dict(channel=self.channel,video=self.vid,complete=True,processed=True,visibility='scheduled',checked_at=self.time)
        for publish in (self.time,self.publish):
            (folder/'게시 정보.json').write_text(json.dumps(dict(video_id=self.vid,channel_id=self.channel,
                target_local=publish,sha256=self.sha,upload_verified=proof)))
            self.tick()
            self.assertEqual(vid.exists(),publish!=self.publish)

    def test_newer_material_protected(self):
        later=datetime.fromisoformat(self.time).timestamp()+10
        os.utime(self.pic,(later,later))
        self.assertEqual(self.tick()['waiting'],1)
        self.assertTrue(self.pic.exists() and self.video.exists())

    def test_defense_processing_not_complete(self):
        self.db.execute('DELETE FROM runs')
        folder=u.QA/'harunews-test-20261230'
        folder.mkdir(parents=True)
        file=folder/'cut.mp4'
        file.write_bytes(b'finished')
        for status in ('uploaded','processed'):
            (folder/'youtube-reservation.json').write_text(json.dumps(dict(videoId=self.vid,channelId=u.DEFENSE,
                sha256=self.sha,upload=status,processing='succeeded',privacy='private',publishAt=self.publish,
                verifiedAt=self.time)))
            self.tick()
            self.assertEqual(file.exists(),status=='uploaded')
