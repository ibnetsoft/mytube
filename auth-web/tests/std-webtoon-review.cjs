const test=require('node:test'), assert=require('node:assert/strict'), path=require('node:path'), fs=require('node:fs');
const load=require('./load-ts-module.cjs');
const lib=load(path.resolve(__dirname,'../lib/stdWebtoonReviewPlan.ts'));
const fixture=()=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../tests/fixtures/webtoon-review-plan.json'),'utf8'));
const validate=p=>lib.validateReviewPlan(p,5,p.review.subtitles,['art-a','art-b'],['pop']);

test('multi-original review keeps the real subtitle clock and scene-relative editorial sound',()=>{
 const p=fixture();assert.equal(validate(p),p);
 const cues=lib.reviewSoundCues([{number:7,start:30,webtoon:{plan:p}}]);assert.equal(cues[0].start,30);assert.equal(cues[0].asset_id,'pop');assert.equal(cues[0].volume_db,-18);
});
test('foreign art, unsafe text masking, future speech, invented wording and overlapping captions fail',()=>{
 for(const change of [p=>p.shots[0].panels[0].source_id='foreign',p=>p.review.bubbles[0].box=[.1,.3,.2,.2],p=>p.review.bubbles[0].start=2.4,p=>p.review.captions[0].text='invented',p=>p.review.captions[1].start=1,p=>p.review.sounds[0].start=.5,p=>p.review.sources[1].sha256='unknown']){
  const p=fixture();change(p);assert.throws(()=>validate(p));
 }
});
test('saved cue text and timings cannot replace a changed actual recording',()=>{
 const p=fixture(), actual=structuredClone(p.review.subtitles);actual[0].end=1.5;
 assert.throws(()=>lib.validateReviewPlan(p,5,actual,['art-a','art-b'],['pop']));
 assert.throws(()=>lib.validateReviewPlan(p,5,p.review.subtitles,['art-a'],['pop']));
 assert.throws(()=>lib.validateReviewPlan(p,5,p.review.subtitles,['art-a','art-b'],[]));
});
test('JSONB key ordering does not invalidate an unchanged actual subtitle clock',()=>{
 const p=fixture(),actual=p.review.subtitles;
 p.review.subtitles=actual.map(row=>({end:row.end,start:row.start,text:row.text}));
 assert.equal(lib.validateReviewPlan(p,5,actual,['art-a','art-b'],['pop']),p);
});
