const assert = require('node:assert/strict'), fs = require('node:fs/promises'), path = require('node:path')
const { chromium } = require('@playwright/test')
const base = process.env.STD_MEME_TEST_URL || 'http://127.0.0.1:3029'
assert(['localhost','127.0.0.1'].includes(new URL(base).hostname), 'Use a local test server')
const out = path.resolve(__dirname, '../../_dev/meme-animation-evidence')
function wave(hz) {
    const rate=48000, length=rate*8, b=Buffer.alloc(44+length*2)
    b.write('RIFF'); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(rate,24); b.writeUInt32LE(rate*2,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34); b.write('data',36); b.writeUInt32LE(length*2,40)
    for(let i=0;i<length;i++) b.writeInt16LE(Math.round(Math.sin(i/rate*hz*2*Math.PI)*7000*(i%rate<rate*.7?1:0)),44+i*2)
    return b
}
;(async()=>{
    await fs.mkdir(out,{recursive:true})
    const browser=await chromium.launch({headless:true,args:['--autoplay-policy=no-user-gesture-required']})
    const context=await browser.newContext({viewport:{width:1450,height:1000},acceptDownloads:true})
    const page=await context.newPage(), errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    try {
        await page.goto(base+'/std/meme-animation',{waitUntil:'domcontentloaded',timeout:120000})
        await page.getByRole('heading',{name:'2D 밈 애니메이션',exact:true}).waitFor({timeout:120000})
        const preview=page.locator('canvas')
        assert.equal(await preview.evaluate(c=>c.width),1280)
        await page.getByLabel('컷 이름',{exact:true}).fill('테스트 첫 컷')
        await page.getByLabel('동작',{exact:true}).selectOption('wave')
        await page.getByLabel('재생 위치',{exact:true}).press('Home')
        await preview.evaluate(c=>{window.__memeBefore=c.getContext('2d').getImageData(0,0,c.width,c.height).data})
        await page.getByLabel('재생 위치',{exact:true}).press('ArrowRight')
        await page.getByLabel('재생 위치',{exact:true}).press('ArrowRight')
        await page.getByLabel('재생 위치',{exact:true}).press('ArrowRight')
        const diff=await preview.evaluate(c=>{
            const before=window.__memeBefore
            const now=c.getContext('2d').getImageData(0,0,c.width,c.height).data
            let changed=0, background=0
            for(let i=0;i<now.length;i++) if(now[i]!==before[i]) {changed++; const pixel=Math.floor(i/4),x=pixel%c.width,y=Math.floor(pixel/c.width);if(x<80&&y<80)background++}
            return {changed,background}
        })
        assert(diff.changed>200,'actual arm movement must change pixels'); assert.equal(diff.background,0,'fixed background must remain fixed')
        await page.screenshot({path:path.join(out,'desktop.png'),fullPage:true})
        await page.getByRole('button',{name:'복제',exact:true}).click()
        assert.equal(await page.locator('[data-meme-cut]').count(),4)
        await page.getByRole('button',{name:'← 앞으로',exact:true}).click()
        await page.getByRole('button',{name:'삭제',exact:true}).click()
        assert.equal(await page.locator('[data-meme-cut]').count(),3)
        await page.locator('[data-meme-cut]').nth(1).click()
        await page.getByLabel('화면 자막',{exact:true}).fill('두 번째 컷 수정 확인')
        assert.equal(Number(await page.getByLabel('재생 위치',{exact:true}).inputValue()),2,'editing the second cut must keep its preview visible')
        await page.getByLabel('화면 자막',{exact:true}).fill('벌써 이 시간이라고?')
        await page.locator('[data-meme-cut]').first().click()
        await page.getByLabel('배경음악 파일',{exact:true}).setInputFiles({name:'music-fixture.wav',mimeType:'audio/wav',buffer:wave(220)})
        await page.getByText('music-fixture.wav',{exact:false}).waitFor()
        await page.getByLabel('음성 파일',{exact:true}).setInputFiles({name:'voice-fixture.wav',mimeType:'audio/wav',buffer:wave(440)})
        await page.getByText('voice-fixture.wav',{exact:false}).waitFor()
        await page.getByLabel('음원 시작 위치 (초)',{exact:true}).nth(0).fill('0.25')
        await page.getByText('이 브라우저에 편집본·음원을 저장했습니다.',{exact:true}).waitFor()
        await page.reload({waitUntil:'domcontentloaded'})
        await page.getByText('이 브라우저의 편집본과 음원을 복원했습니다.',{exact:true}).waitFor({timeout:30000})
        await page.getByText('voice-fixture.wav',{exact:false}).waitFor()
        assert.equal(await page.getByLabel('음원 시작 위치 (초)',{exact:true}).nth(0).inputValue(),'0.25')
        await page.getByRole('button',{name:'재생',exact:true}).click()
        await page.waitForTimeout(250)
        await page.getByRole('button',{name:'일시정지',exact:true}).click()
        assert(Number(await page.getByLabel('재생 위치',{exact:true}).inputValue())>0)
        await page.getByLabel('화면 비율').selectOption('9:16')
        await page.setViewportSize({width:390,height:844})
        assert.equal(await preview.evaluate(c=>c.width),720)
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'mobile must not scroll horizontally')
        await page.screenshot({path:path.join(out,'mobile.png'),fullPage:true})
        await page.getByRole('button',{name:'영상 만들기',exact:true}).click()
        const link=page.getByRole('link',{name:/영상 다운로드/})
        await link.waitFor({timeout:180000})
        const outputVideo=page.locator('video')
        await outputVideo.evaluate(v=>v.readyState>=1?Promise.resolve():new Promise(resolve=>v.addEventListener('loadedmetadata',resolve,{once:true})))
        const metadata=await outputVideo.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration}))
        assert.equal(metadata.width,720);assert.equal(metadata.height,1280);assert(Math.abs(metadata.duration-6)<.15)
        const downloaded=page.waitForEvent('download');await link.click();const file=await downloaded
        await file.saveAs(path.join(out,file.suggestedFilename()))
        await outputVideo.evaluate(async v=>{v.currentTime=2.4;await new Promise(resolve=>v.addEventListener('seeked',resolve,{once:true}))})
        const png=await outputVideo.evaluate(v=>{const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);return c.toDataURL('image/png').split(',')[1]})
        await fs.writeFile(path.join(out,'rendered-second-cut.png'),Buffer.from(png,'base64'))
        const audio=await page.evaluate(async()=>{
            const blob=await(await fetch(document.querySelector('video').src)).arrayBuffer(),ctx=new AudioContext()
            try {const buffer=await ctx.decodeAudioData(blob),data=buffer.getChannelData(0);let sum=0;for(let i=0;i<data.length;i++)sum+=data[i]*data[i];return{duration:buffer.duration,rms:Math.sqrt(sum/data.length)}}finally{await ctx.close()}
        })
        assert(audio.rms>.02,'rendered output must contain mixed audible audio')
        // Re-export while cancelling: no output should be adopted from an aborted encode.
        await page.getByRole('button',{name:'영상 만들기',exact:true}).click()
        await page.getByRole('button',{name:'출력 취소',exact:true}).click()
        await page.getByRole('alert').filter({hasText:'출력을 취소했습니다'}).waitFor({timeout:30000})
        assert.equal(await page.locator('video').count(),0)
        assert.deepEqual(errors,[])
        await fs.writeFile(path.join(out,'verification.json'),JSON.stringify({metadata,audio,animationDiff:diff,errors},null,2))
        console.log(JSON.stringify({passed:true,metadata,audio,animationDiff:diff,out}))
    } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
