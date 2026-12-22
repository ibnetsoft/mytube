const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto')
const load=require('./load-ts-module.cjs'),{validateTopicSubmission}=load('lib/topicSubmission.ts')
const catalog=require('../lib/shortsResourceCatalog.json')
const base={title:'왜 기어가 반대로 돌까?',story:'기어의 접촉과 회전 방향을 설명한다.',category:'지식',language:'ko',production_mode:'standard',setting_country:'한국',era_region:'현대',image_style:'realistic',output_format:{version:1,mode:'shorts',aspect_ratio:'9:16'},shorts_production:{version:1,target_seconds:60,structure:'explain'}}
test('12 categories are backed by downloaded guides with exact hashes',()=>{
    assert.equal(catalog.categories.length,12)
    assert.equal(new Set(catalog.categories.map(i=>i.id)).size,12)
    for(const item of catalog.categories){
        const bytes=fs.readFileSync(path.join('..',item.source_path))
        assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),item.source_sha256)
    }
})
test('server rejects unknown, stale, longform, shopping and incompatible mode selections',()=>{
    const item=catalog.categories[0],selection={version:1,category_id:item.id}
    for(const change of [
        {shorts_resource:{version:1,category_id:'../arbitrary'}},
        {shorts_resource:{...selection,source_sha256:'stale'}},
        {output_format:undefined,shorts_production:undefined,duration_minutes:15,shorts_resource:selection},
        {content_type:'shopping_shorts',shorts_resource:selection},
        {production_mode:'nonverbal_preschool',shorts_resource:selection},
    ]) assert.throws(()=>validateTopicSubmission({...base,...change}))
    const clean=validateTopicSubmission(base);assert.equal('shorts_resource' in clean,false)
    const normalized=validateTopicSubmission({...base,shorts_resource:selection})
    assert.equal(normalized.shorts_resource.source_sha256,item.source_sha256)
    assert.equal(normalized.image_style,item.image_style)
})
