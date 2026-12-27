const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const load=require('./load-ts-module.cjs')
const {defaultVideoCategories:catalog,categoryArt,categoryPreset,parseVideoCategory,storageName,selectionNotes,workflow}=load('lib/videoCategories.ts')

test('approved catalog has six longforms, three shorts, five daily outputs and nine readable covers',()=>{
    assert.equal(catalog.filter(c=>c.format==='longform').length,6)
    assert.equal(catalog.filter(c=>c.format==='shorts').length,3)
    assert.equal(catalog.filter(c=>categoryPreset(c).daily).length,5)
    for(const c of catalog){
        assert.deepEqual(parseVideoCategory(c),c)
        assert.equal(fs.readFileSync(path.join(__dirname,'../public',categoryArt(c))).toString('ascii',8,12),'WEBP')
    }
})
test('renamed cards retain existing database keys and the correct production workflow',()=>{
    for(const [old,name,format,mode] of [
        ['여행 상품 쇼츠','여행상품 쇼츠','shorts','travel'],['아마존 상품 쇼츠','미국 아마존 상품 쇼츠','shorts','shopping'],
        ['롱폼 웹툰','무협 웹툰','longform','topic'],['중장년 이야기','한국 중장년 반전극','longform','topic'],
        ['X 소재 이야기','X 사연 반전 웹툰','shorts','topic']]){
        const c=parseVideoCategory({name:old,format})
        assert.equal(c.name,name);assert.equal(storageName(c),old);assert.equal(workflow(c),mode)
    }
    assert.equal(workflow(catalog.find(c=>c.name==='국방뉴스')),'news')
})
test('custom fields, style, length, uploaded image and edit revision apply to the selected category',()=>{
    const form={styles:['anime'],lengths:[25],fields:[{label:'배경',required:true,options:['서울','부산']}]}
    const c={...parseVideoCategory({name:'테스트',format:'shorts',image:'a'.repeat(64),form}),revision:'1'}
    assert.match(categoryArt(c),/video-category-images/);assert.deepEqual(c.form,form)
    const selection={name:c.name,format:c.format,revision:'1',style:'anime',length:25,answers:['서울']}
    assert.equal(selectionNotes(c,selection),'배경 · 서울')
    for(const invalid of [{answers:['']},{answers:['제주']},{revision:'0'},{style:'realistic'},{length:30}])assert.throws(()=>selectionNotes(c,{...selection,...invalid}))
})
