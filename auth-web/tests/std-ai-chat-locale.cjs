const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),rt=require('../../scripts/std_web_runtime.cjs'),ts=require('typescript')
const {chatLocale,chatUiText}=rt.load('stdAiChatLocale'),{scriptFields,scriptOptionLabels,scriptDefaults}=rt.load('stdAiChatProduction')
const keys=new Set([...scriptFields.map(f=>f.label),...Object.values(scriptOptionLabels),...Object.values(scriptDefaults()).filter(v=>typeof v==='string'&&v)])
for(const file of ['components/StdAiChatWindow.tsx','components/StdAiChatDelivery.tsx','components/StdAiChatProductionSetup.tsx','components/StdAiChatProductionRuns.tsx','components/StdAiChatVoiceFinish.tsx']){
 const tree=ts.createSourceFile(file,fs.readFileSync(path.join(rt.web,file),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
 function walk(n){if(ts.isCallExpression(n)&&n.expression.getText(tree)==='ui'&&ts.isStringLiteral(n.arguments[0]))keys.add(n.arguments[0].text);ts.forEachChild(n,walk)}walk(tree)
}
for(const key of keys)assert(!/[가-힣]/.test(chatUiText('th',key)),key)
assert.equal(chatLocale('th'),'th');assert.equal(chatLocale('invalid'),'ko')
assert.equal(chatUiText('th','Codex 답변 완료'),'ตอบกลับแล้ว')
assert.equal(chatUiText('ko','메시지'),'메시지')
assert.equal(chatUiText('th','원문 대본과 인물 이름은 보존'),'원문 대본과 인물 이름은 보존')
console.log('PASS: all static chat controls and script options have Thai copy; legacy Korean and authored source text preserved')
