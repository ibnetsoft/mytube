const test = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const {renderToStaticMarkup} = require('react-dom/server')
const load = require('./load-ts-module.cjs')
const {stdUiText} = load('lib/stdUiText.ts')
const {localizeSubtitleStatus} = load('lib/stdSubtitleStatus.ts')
const {SubtitleWorkerTransitionList} = load('components/SubtitleWorkerTransition.tsx')

test('Thai effect labels keep every interpolation value in the UI', () => {
    for (const [file, name] of [
        ['stdSceneEditorThai','STD_SCENE_EDITOR_TH'], ['stdSceneEffectThai','SCENE_EFFECT_THAI'],
        ['stdSceneMediaThai','STD_SCENE_MEDIA_THAI'], ['stdScenePanelCopy','STD_SCENE_PANEL_TH'],
    ]) {
        const dictionary = load('lib/'+file+'.ts')[name]
        for (const key of Object.keys(dictionary)) {
            const actual = stdUiText('th',key)
            assert.match(actual, /[ก-๙]/, key)
            assert.doesNotMatch(actual, /[가-힣]/, key)
            const tokens = text => [...text.matchAll(/\{(\w+)\}/g)].map(match=>match[1]).sort()
            assert.deepEqual(tokens(actual),tokens(key),key)
        }
    }
    const notice = localizeSubtitleStatus('씬 3개에 효과를 적용했습니다. 렌더하려면 AE 작업 요청을 누르세요.', 'th')
    assert.match(notice,/3/); assert.match(notice,/AE/); assert.doesNotMatch(notice,/[가-힣]/)
    const filename = '원화 {file} 7.png'
    const saved = localizeSubtitleStatus('에셋 ('+filename+') 저장 완료! GCS API 보관본도 준비합니다.', 'th')
    assert.ok(saved.includes(filename)); assert.match(saved,/[ก-๙]/)
})

test('Thai scene plan translates standard effect names, timings and headings and preserves authored material', () => {
    const rows = {from_cut_id:'C001',to_cut_id:'C002',effect_label:'하드 컷',duration_seconds:0,reason:'작가의 연출 메모'}
    const project = {project_payload:{structure:{
        cut_transition_plan:{contract:'manual_cut_transition_plan/v1',transitions:[
            {...rows,transition_id:'t1'},
            {...rows,transition_id:'t2',from_cut_id:'C002',to_cut_id:'C003',effect_label:'사용자가 붙인 전환 이름',duration_seconds:0.24},
        ]},
        sfx_generation_plan:{contract:'elevenlabs_sfx_plan/v1',cues:[
            {id:'one',cut_id:'C001',prompt:'바람 소리 원문',volume_db:-4,offset_seconds:.3,duration_seconds:1.8},
        ]},
    }}}
    const draw = locale => renderToStaticMarkup(React.createElement(SubtitleWorkerTransitionList,{project,locale}))
    const th = draw('th'), ko = draw('ko')
    for (const authored of ['작가의 연출 메모','사용자가 붙인 전환 이름','바람 소리 원문']) {
        assert.ok(th.includes(authored)); assert.ok(ko.includes(authored))
    }
    for (const generated of ['하드 컷','대본워커 전환 지침','효과음 프롬프트','저장 지침','적용 시점']) {
        assert.ok(ko.includes(generated)); assert.ok(!th.includes(generated))
    }
    assert.match(th,/0\.24 วินาที/); assert.match(th,/0\.3 วินาที/)
})
