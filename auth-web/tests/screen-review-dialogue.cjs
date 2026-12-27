const assert=require('node:assert/strict')
const test=require('node:test')
const load=require('./load-ts-module.cjs')
const {extractInserts,chooseInserts,composeReview,narrationAnchor}=load('lib/screenReviewDialogue.ts')
const {subtitleFile}=load('lib/screenReviewNarration.ts')
const {editList}=load('lib/screenReview.ts')
const {parsePlatform}=load('lib/screenReviewSources.ts')
const assets=[{kind:'video',duration:45,description:'영화',label:'예고편',url:'blob:private'},
    {kind:'image',duration:0,description:'여름',label:'여름'}]
class Track {
    constructor({length,sampleRate}){this.length=length;this.duration=length/sampleRate;this.pcm=new Float32Array(length);this.sampleRate=sampleRate}
    getChannelData(){return this.pcm}
}
const line={text:'만날까요?',speaker:'지현',start:3.1,end:4.3}
const match={after:0,complete:true,musicFree:true,mainCharacter:true,relevant:true,reason:'초대',lines:[line,{text:'좋아요.',speaker:'지우',start:4.5,end:5.5}]}
const mic=new Float32Array(48000*7).fill(.09)
const voice=new Track({length:48000*30+318,sampleRate:48000})
const narration={voice,captions:Array.from({length:6},(_,i)=>({start:i*5+.1,end:i*5+4.9,text:'해설 '+i+'.'}))}
for(const c of narration.captions)voice.pcm.fill(.12,Math.round(c.start*48000),Math.round(c.end*48000))
const extract=(m,offset=0,pcm=mic)=>extractInserts([m],0,assets[0],offset,pcm,i=>narrationAnchor(narration,i))

test('only audible, complete, well identified dialogue at safe narration seams is eligible',()=>{
    for(const change of [{musicFree:false},{complete:false},{mainCharacter:false},{relevant:false},{after:5},{after:1.5},
        {lines:[{...line,speaker:'화자 1'}]},{lines:[{...line,start:-1}]},{lines:[{...line,end:8}]},{lines:[line,line]}]){
        assert.equal(extract({...match,...change}).length,0)
    }
    assert.equal(extract(match,0,new Float32Array(mic.length)).length,0)
    assert.equal(extract(match,43).length,0)
    assert.equal(narrationAnchor({...narration,captions:[{...narration.captions[0],text:'미완성 구절,'},narration.captions[1]]},0),undefined)
    assert.equal(extract(match).length,1)
})
test('dialogue replaces no narration, shifts the remaining clock exactly, and reserves its source range',t=>{
    const old=global.AudioBuffer
    global.AudioBuffer=Track
    t.after(()=>{global.AudioBuffer=old})
    const second={...match,after:3,lines:[{...line,text:'같이 가요.'}]}
    const options=[...extract(match),...extract({...match,after:3},10),...extract(second),...extract(second,10)]
    const selected=chooseInserts(options,30)
    assert.equal(selected.length,2)
    const {cuts,narration:final}=composeReview(assets,'trailers',2,narration,selected)
    assert.equal(cuts.filter(c=>c.dialogue).length,2)
    const frames=cuts.reduce((n,c)=>n+Math.round(c.seconds*24),0)
    assert.equal(frames,Math.ceil(final.voice.duration*24))
    let src=0,dst=0
    for(const x of selected){
        const at=x.frame*2000
        assert.deepEqual(final.voice.pcm.slice(dst,dst+at-src),voice.pcm.slice(src,at))
        dst+=at-src;src=at
        assert.deepEqual(final.voice.pcm.slice(dst,dst+x.audio.length),x.audio)
        dst+=x.audio.length
        assert.ok(cuts.filter(c=>!c.dialogue&&c.asset===0).every(c=>c.start>=x.cut.start+x.cut.seconds||c.start+c.seconds<=x.cut.start))
    }
    assert.deepEqual(final.voice.pcm.slice(dst),voice.pcm.slice(src))
    assert.equal(final.captions.length,9)
    assert.equal(final.captions[1].speaker,'지현')
    assert.equal(final.captions[2].speaker,'지우')
    assert.match(subtitleFile(final.captions),/만날까요/)
    assert.ok(!JSON.stringify(editList('영화',assets,cuts)).includes('blob:private'))
    assert.equal(composeReview(assets,'mixed',2,narration,[]).narration,narration)
})
test('Japanese cuts preserve the original samples, keep original text for the EDL and show only timed Japanese captions',t=>{
    const old=global.AudioBuffer
    global.AudioBuffer=Track
    t.after(()=>{global.AudioBuffer=old})
    const jp={...narration,language:'ja',captions:narration.captions.map(c=>({...c,text:'次の場面です。'}))}
    const lines=match.lines.map((l,i)=>({...l,speaker:i?'ジウ':'ジヒョン',captionJa:i?'いいですよ。':'会いませんか？'}))
    const find=ls=>extractInserts([{...match,lines:ls}],0,assets[0],0,mic,i=>narrationAnchor(jp,i),'ja')
    const [clip]=find(lines)
    assert.deepEqual(clip.audio,extract(match)[0].audio)
    assert.equal(clip.cut.dialogue[0].original,line.text)
    for(const captionJa of [undefined,'','번역 없음','未翻訳','???','No translation']){
        assert.equal(find([lines[0],{...lines[1],captionJa}]).length,0)
    }
    const result=composeReview(assets,'mixed',2,jp,[clip])
    assert.equal(result.narration.language,'ja')
    const srt=subtitleFile(result.narration.captions)
    assert.match(srt,/会いませんか？/)
    assert.doesNotMatch(srt,/[가-힣]/)
    assert.equal(result.narration.captions[1].start,clip.frame/24+clip.cut.dialogue[0].start)
    assert.equal(result.narration.captions[3].start,jp.captions[1].start+clip.cut.seconds)
})

test('public promotional files require matching works, provider hosts, durations and explicit trailer metadata',()=>{
    for(const [provider,host] of [['disney','cdn.disneyplus.com'],['prime','m.media-amazon.com']]){
        const trailer={contentUrl:'https://'+host+'/promo.mp4',duration:'PT1M20S'}
        const items=[trailer,{...trailer,contentUrl:'https://'+host+'.invalid/client.mp4'},{...trailer,duration:'PT55M'}]
        const html='<h1>작품</h1><script type="application/ld+json">'+JSON.stringify({name:'작품',trailer:items})+'</script>'
        const media=parsePlatform(html,provider,['작품'],provider)
        assert.deepEqual(media.assets.map(a=>a.url),[trailer.contentUrl])
        assert.equal(parsePlatform(html,provider,['다른작품'],provider),undefined)
    }
})
