const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), http = require('node:http')
const { build } = require('esbuild'), { chromium } = require('@playwright/test')
;(async () => {
    const bundle = await build({ stdin: { contents: `
        import React from 'react'; import {createRoot} from 'react-dom/client';
        import {StdWuxiaGraphics} from './components/StdWuxiaScenePreview';
        import {ArtworkBubble} from './components/StdSceneBubblePicker';
        const styles=['dialogue','rounded','shout','whisper','thought','reaction','narration','electronic'];
        function Test(){const [text,setText]=React.useState('원문은 수정할 수 있어요!');
          const graphics=styles.map((s,i)=>({kind:'speech_bubble',bubble_style:s,text,style:{size:38,font:'NotoSansKR-Bold'},layout:{center:[.25+(i%2)*.5,.12+Math.floor(i/2)*.25],size:[.38,.16],tail:[.47+(i%2)*.5,.2+Math.floor(i/2)*.25]}}));
          return <><textarea aria-label="원문" value={text} onChange={e=>setText(e.target.value)}/><div style={{position:'relative',width:960,height:540}}><StdWuxiaGraphics graphics={graphics} animate={false}/></div><div style={{display:'grid',gridTemplateColumns:'repeat(3,320px)'}}>{[...styles,'thought_radial'].map(style=><div key={style} style={{position:'relative',width:320,height:180}}><ArtworkBubble style={style} text={text} center={[.5,.5]} tail={[.72,.73]}/></div>)}</div></>}
        createRoot(document.getElementById('root')).render(<Test/>);
    `, resolveDir: path.resolve('.'), loader: 'tsx' }, bundle: true, write: false, platform: 'browser', jsx: 'automatic', tsconfig: 'tsconfig.json' })
    const server = http.createServer((req, res) => {
        if (req.url === '/bundle.js') { res.setHeader('content-type','application/javascript'); return res.end(bundle.outputFiles[0].contents) }
        if (req.url === '/fonts/NotoSansKR-Bold.ttf') { res.setHeader('content-type','font/ttf'); return res.end(fs.readFileSync('public/fonts/NotoSansKR-Bold.ttf')) }
        res.setHeader('content-type','text/html; charset=utf-8')
        res.end(`<style>@font-face{font-family:'Wuxia Noto Sans KR';src:url('/fonts/NotoSansKR-Bold.ttf');font-weight:700}body{background:#455568;color:white}svg{position:absolute;inset:0;width:100%;height:100%}textarea{width:500px}</style><div id="root"></div><script src="/bundle.js"></script>`)
    })
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve))
    const browser = await chromium.launch({ headless: true })
    try {
        const page = await browser.newPage({viewport:{width:1020,height:650}}), errors=[]
        page.on('pageerror',e=>errors.push(e.message))
        await page.goto(`http://127.0.0.1:${server.address().port}`)
        await page.waitForFunction(()=>document.querySelectorAll('[data-bubble-render="png"]').length===17)
        assert.equal(await page.locator('svg text').count(),0,'speech is pixels, with no separate live text')
        const original = await page.locator('svg image').first().getAttribute('href')
        assert(original.startsWith('data:image/png;base64,'))
        await page.getByRole('textbox',{name:'원문',exact:true}).fill('수정한 원문도 이미지에 반영됩니다.')
        await page.waitForFunction(old=>document.querySelector('svg image')?.getAttribute('href')!==old && document.querySelectorAll('svg image').length===17,original)
        assert.equal(await page.getByRole('textbox',{name:'원문',exact:true}).inputValue(),'수정한 원문도 이미지에 반영됩니다.')
        const image = await page.locator('svg image').first().getAttribute('href')
        const pixels = await page.evaluate(async url=>{
            const img=new Image();img.src=url;await img.decode();const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
            const ctx=c.getContext('2d');ctx.drawImage(img,0,0);const p=ctx.getImageData(0,0,c.width,c.height).data;
            let ink=0,transparent=0;for(let i=0;i<p.length;i+=4){if(p[i+3]===0)transparent++;if(p[i+3]>240&&p[i]<70&&p[i+1]<70)ink++}return {ink,transparent};
        },image)
        assert(pixels.ink>500 && pixels.transparent>500)
        assert.deepEqual(errors,[])
        fs.mkdirSync('../_dev/bubble-image-evidence',{recursive:true})
        await page.screenshot({path:'../_dev/bubble-image-evidence/preview.png',fullPage:true})
        console.log('PASS: 8 native + 9 editor PNG presets, Korean pixels, transparency, editable source and pixel refresh')
    } finally { await browser.close(); await new Promise(resolve=>server.close(resolve)) }
})().catch(error=>{console.error(error);process.exitCode=1})
