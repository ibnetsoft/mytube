const test=require('node:test')
const assert=require('node:assert/strict')
const load=require('./load-ts-module.cjs')
const catalog=load('lib/videoCategories.ts')
const {cleanTitle,titleLinks,parseNetflix}=load('lib/screenReviewSources.ts')
const {editList,arrange,scriptBeats,validCut}=load('lib/screenReview.ts')

const assets=[
    {kind:'image',label:'학교',description:'영희와 학교에서 만났다.',url:'secret',source:'page'},
    {kind:'image',label:'바다',description:'바다 앞에서 철수가 기다렸다.',url:'secret',source:'page'},
    {kind:'video',duration:19,label:'공식 티저',description:'공식 영상',url:'secret',source:'page'}
]
test('review catalog selection is a title-based longform workflow with no additional mandatory fields',()=>{
    const c=catalog.defaultVideoCategories.find(c=>c.name==='드라마·영화 리뷰')
    assert.equal(catalog.workflow(c),'review')
    assert.equal(c.format,'longform')
    assert.equal(catalog.selectionNotes(c,{length:c.form.lengths[0],style:c.form.styles[0],answers:[]}), '')
})
test('title discovery normalizes and deduplicates, and never sends arbitrary links',()=>{
    assert.equal(cleanTitle('  두   사람  '),'두 사람')
    assert.equal(cleanTitle('a\nb'),'')
    assert.equal(cleanTitle('a'.repeat(101)),'')
    assert.deepEqual(titleLinks('https://www.netflix.com/kr/title/12345678 https://netflix.com/title/12345678 https://example.com/title/88888888 "wgWikibaseItemId":"Q43"'),{ids:['12345678'],entity:'Q43'})
})
test('only exact titles, public promo clips and relevant card images from allowed hosts',()=>{
    const host='https://img.nflxso.net'
    const trailer={duration:'PT1M30S',contentUrl:host+'/so/1.mp4?v=1',name:'티저',thumbnailUrl:host+'/1.jpg'}
    const data='<h1>두 사람</h1><meta property="og:image" content="'+host+'/1.jpg"><script type="application/ld+json">'+
        JSON.stringify({name:'두 사람',trailer})+'</script><img src="'+host+'/recommendation.jpg">'+
        '<li data-uia="episode-card"><img src="'+host+'/2.jpg">2화 바다</li>'+
        '<li data-uia="episode-card"><img src="'+host+'/1.jpg?v=2"></li>'+
        '<li data-uia="episode-card"><img src="https://img.nflxso.net.invalid/3.jpg"></li>'+
        '<video src="'+host+'/so/2.mp4"></video>'
    assert.equal(parseNetflix(data,'12345678',['다른 작품']),undefined)
    const {assets}=parseNetflix(data,'12345678',['두사람'])
    assert.deepEqual(assets.map(a=>a.kind),['image','image','video'])
    assert.equal(assets[2].duration,90)
    assert.equal(assets[1].description,'2화 바다')
})
test('title alone alternates images and bounded non-overlapping video windows',()=>{
    const cuts=arrange(assets,'','mixed',2)
    assert.equal(cuts.reduce((n,c)=>n+c.seconds,0),120)
    assert.equal(cuts[0].asset,2)
    assert.notEqual(cuts[1].asset,2)
    assert.deepEqual(cuts.filter(c=>c.asset===2).map(c=>c.start),[2,8,14])
    assert.ok(cuts.every(c=>validCut(c,assets[c.asset])))
    assert.ok(!validCut({...cuts[0],start:18},assets[2]))
    assert.ok(!validCut({...cuts[0],seconds:0},assets[2]))
    assert.equal(JSON.stringify(editList('테스트',assets,cuts)).includes('secret'),false)
})
test('matches script in order by Korean keywords, keeping all text on long lines',()=>{
    const cuts=arrange(assets,'철수는 바다 앞에 섰다. 학교에서 영희가 기다린다.','mixed',2)
    assert.deepEqual(cuts.map(c=>c.asset),[1,0])
    const text='영희'.repeat(91)
    assert.equal(scriptBeats(text).join(''),text)
    assert.throws(()=>arrange([assets[2]],'시작\n둘\n셋\n넷\n다섯\n여섯','mixed',2))
})
