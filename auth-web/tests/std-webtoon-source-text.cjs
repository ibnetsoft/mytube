const assert=require('node:assert/strict');
const {validateSourceText}=require('../../scripts/std_web_runtime.cjs').load('stdWebtoonSourceText');
const sources={psd:'a'.repeat(64)},subtitles=[{text:'성녀님.'},{text:'당신께서 오시기를 손꼽아 기다렸습니다.'}];
const ledger={contract:'webtoon_source_text/v1',quotes:[{id:'greeting',source_id:'psd',source_sha256:sources.psd,region:[0,.1,1,.5],layer_path:'/4/1',kind:'dialogue',speaker:'바하만',text:'성녀님. 당신께서 오시기를 손꼽아 기다렸습니다.',subtitle_indices:[0,1]}]};
validateSourceText(ledger,subtitles,sources);
for(const change of [l=>l.quotes[0].text='새로 쓴 해설',l=>l.quotes[0].source_sha256='b'.repeat(64),l=>l.quotes[0].subtitle_indices=[1,0],l=>l.quotes[0].subtitle_indices=[0,0],l=>l.quotes[0].region=[0,0,NaN,1],l=>l.quotes[0].layer_path='inferred foreground',l=>l.quotes.push(structuredClone(l.quotes[0]))]){
 const copy=structuredClone(ledger);change(copy);assert.throws(()=>validateSourceText(copy,subtitles,sources));
}
const wrapped=structuredClone(subtitles);wrapped[1].text='당신께서\n오시기를 손꼽아 기다렸습니다.';validateSourceText(ledger,wrapped,sources);
console.log('PASS source-bound original wording, whitespace wrapping, source replacement and ambiguous-binding rejection.');
