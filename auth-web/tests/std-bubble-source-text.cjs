const {test}=require('node:test'),assert=require('node:assert/strict'),load=require('./load-ts-module.cjs')
const {rebindBubbleChoiceText}=load('lib/stdEditorBubbles.ts')
const choice={row:3,text:'원문 대사',style:'whisper',center:[.3,.4],tail:[.6,.7]}
test('an explicit source text edit keeps its selected bubble shape and geometry',()=>{
 const input=[choice,{...choice,row:4,text:'다른 대사'}],before=JSON.stringify(input)
 const result=rebindBubbleChoiceText(input,3,'원문 대사','바꾼 대사')
 assert.deepEqual(result[0],{...choice,text:'바꾼 대사'});assert.equal(result[1],input[1]);assert.equal(JSON.stringify(input),before)
 assert.deepEqual(rebindBubbleChoiceText(result,3,'바꾼 대사','원문 대사'),input)
})
test('unknown text or a moved/reused row cannot silently adopt a stale bubble',()=>{
 const input=[choice]
 assert.equal(rebindBubbleChoiceText(input,3,'다른 원문','새 대사'),input)
 assert.equal(rebindBubbleChoiceText(input,2,'원문 대사','새 대사'),input)
 assert.equal(rebindBubbleChoiceText(input,3,'원문 대사',' 원문 대사 '),input)
})
test('explicitly clearing a source line removes only its bubble',()=>{
 assert.deepEqual(rebindBubbleChoiceText([choice,{...choice,row:4}],3,'원문 대사','  '),[{...choice,row:4}])
})
