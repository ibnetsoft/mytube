// These presets describe work on the actual artwork. A saved direction is distinct
// from a renderer setting or an already reviewed mask, mouth patch or animation.
type DirectionGroup = { label: string; entries: [string, string][] }
export const SCENE_DIRECTION_GROUPS: Record<'visual' | 'movement' | 'camera' | 'transition', DirectionGroup[]> = {
    visual: [
        { label:'빛·기운', entries:[
            ['local_glow','국소 발광'], ['glow','글로우'], ['light_pulse','빛 맥동'], ['reflected_light','반사광'],
            ['blade_reflection','검날 반사광'], ['energy_release','기운 방출'], ['energy_flow','기운 이동'],
            ['energy_convergence','기운 수렴·응집'], ['energy_wave','기운 돌파 파동'], ['aura','검기·신체 기운'],
            ['lightning','전격·방전'], ['embers','빛 입자·불티'],
        ] },
        { label:'충격·액션', entries:[
            ['impact_shake','충격 흔들림'], ['impact_flash','접촉 섬광'], ['debris_burst','파편 분출'], ['impact_dust','흙먼지'],
            ['shock_wave','충격파·방사선'], ['attack_lines','속도선·공격 방향선'], ['afterimage','잔상'],
            ['contact_light','접촉부 강조'], ['instant_reveal','순간 공개'], ['hatching','고정 사선 해칭'],
        ] },
        { label:'날씨·환경', entries:[
            ['flame_motion','불꽃 흔들림'], ['firelight','불빛 일렁임'], ['shadow_motion','그림자 흔들림'],
            ['heat_refraction','열기 굴절'], ['steam','증기 이동·소산'], ['fog','안개 이동'], ['rain','비'], ['snow','눈발'],
            ['rain_ripple','빗방울 파문'], ['vignette','비네팅'],
        ] },
        { label:'글자·표정', entries:[
            ['dialogue_bubble','대사 말풍선'], ['thought_bubble','속마음 말풍선'], ['shout_bubble','외침 말풍선'],
            ['reaction_bubble','반응 말풍선'], ['world_text','시스템·세계관 글자'], ['action_typography','효과 글자·동작 타이포'],
            ['info_panel','정보 패널'], ['lip_sync','녹음에 맞춘 입모양'], ['eye_blink','눈 감기·깜빡임'],
        ] },
    ],
    movement: [
        { label:'인물·소품', entries:[
            ['hair_wind','머리카락 흔들림'], ['cloth_wind','옷자락·허리끈 흔들림'], ['body_tremble','어깨·몸 떨림'],
            ['fist','주먹 쥐기'], ['prop_motion','팔·손·소품 동작'], ['hand_loop','반복 손동작'],
        ] },
        { label:'환경·레이어', entries:[
            ['leaf_motion','나뭇가지·잎 흔들림'], ['flag_motion','깃발 흔들림'], ['parallax','3단 패럴럭스'],
            ['popup_closeup','팝업 클로즈업'], ['popup_exit','팝업 등장·퇴장'], ['panel_bounce','패널 바운스'],
        ] },
    ],
    camera: [{ label:'강조 연출 지시', entries:[['punch_in','순간 줌인'], ['whip_accent','빠른 팬·슬라이드'], ['lens_zoom','볼록 렌즈 후 순간 줌']] }],
    transition: [{ label:'장면 연결 지시', entries:[
        ['flashback','회상 진입 디졸브'], ['return_present','현재 복귀 디졸브'], ['match_dissolve','형태·빛 연결 디졸브'],
        ['color_dissolve','색광 디졸브'], ['object_wipe','오브젝트 와이프'], ['defocus_cut','블러 전환'],
        ['slide_blur','슬라이드·방향 블러'], ['snow_transition','눈발 전환'],
    ] }],
}

export const STD_SCENE_DIRECTIONS = Object.values(SCENE_DIRECTION_GROUPS).flatMap(groups =>
    groups.flatMap(group => group.entries.map(([id, label]) => ({ id, label }))))
