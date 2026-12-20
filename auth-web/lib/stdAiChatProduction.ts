import {isFlowAllScenes} from './stdFlowAllScenes'
import {validatedShoppingSettings} from './stdShoppingSettings'

// Explicit effective settings sent unchanged to the local script worker.
export const scriptFields = [
 {key:'title',label:'제목·주제',value:''},
 {key:'category',label:'카테고리',value:''},
 {key:'production_mode',label:'제작 유형',value:'standard',options:['standard','moving_comic','flow_all_scenes']},
 {key:'script_style',label:'대본 유형',value:'story',options:['story','story_animation_2d','japanese_historical_documentary','japanese_domestic_drama']},
 {key:'duration_minutes',label:'전체 길이(분)',value:15,min:1,max:360},
 {key:'chapter_minutes',label:'챕터 길이(분)',value:15,min:5,max:20},
 {key:'language',label:'언어',value:'ko',options:['ko','en','ja','es']},
 {key:'setting_country',label:'국가',value:'한국'},
 {key:'era_region',label:'시대·지역',value:'현대'},
 {key:'image_style',label:'이미지 스타일',value:'실사'},
 {key:'direction_profile',label:'연출 스타일',value:'auto',options:['auto','standard','japanese_folktale','vertical_webtoon_speed']},
 {key:'parallax_mode',label:'패럴럭스 범위',value:'selective',options:['selective','all_scenes']},
 {key:'image_layer_mode',label:'레이어 구성',value:'hybrid',options:['hybrid','full_psd']},
 {key:'required_video_scene_count',label:'영상 씬 수',value:0,min:0,max:999},
 {key:'image_layer_scene_start',label:'레이어 시작 씬(없음=0)',value:0,min:0,max:999},
 {key:'image_layer_scene_end',label:'레이어 종료 씬(없음=0)',value:0,min:0,max:999},
 {key:'character_state_count',label:'캐릭터 상태 수',value:0,options:[0,2,3]},
 {key:'character_state_scene_start',label:'상태 시작 씬(없음=0)',value:0,min:0,max:999},
 {key:'character_state_scene_end',label:'상태 종료 씬(없음=0)',value:0,min:0,max:999},
 {key:'youtube_url',label:'참고 영상 URL(선택)',value:''},
 {key:'notes',label:'참조·음악·추가 요청(선택)',value:''},
] as const
export const scriptOptionLabels:Record<string,string>={flow_all_scenes:'전체 씬 영상 · Flow',standard:'기본 영상',moving_comic:'모션 웹툰',story:'이야기',story_animation_2d:'2D 이야기 자동 제작',japanese_historical_documentary:'일본 역사 다큐',japanese_domestic_drama:'일본 생활극',ko:'한국어',en:'영어',ja:'일본어',es:'스페인어',auto:'자동',japanese_folktale:'일본 야담',vertical_webtoon_speed:'세로 웹툰',selective:'선택 씬',all_scenes:'모든 씬',hybrid:'선택 레이어',full_psd:'전체 레이어'}
export const scriptDefaults = () => Object.fromEntries(scriptFields.map(f=>[f.key,f.value])) as Record<string,string|number>
export function validatedScriptSettings(value:any) {
 const shopping=value?.shopping?validatedShoppingSettings(value.shopping):null
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==scriptFields.length+(shopping?1:0))throw Error('모든 제작 설정을 확인해 주세요.')
 const result:Record<string,any>={}
 for(const f of scriptFields){
  const v=value[f.key]
  if(typeof v!==typeof f.value||typeof v==='string'&&(v.length>(f.key==='notes'?4000:f.key==='youtube_url'?2048:200)||!v.trim()&&!['notes','youtube_url'].includes(f.key)))throw Error(f.label+'을 확인해 주세요.')
  if('options' in f&&!(f.options as readonly (string|number)[]).includes(v))throw Error(f.label+'을 확인해 주세요.')
  if('min' in f&&(!Number.isSafeInteger(v)||v<f.min||v>f.max))throw Error(f.label+' 범위를 확인해 주세요.')
  result[f.key]=typeof v==='string'?v.trim():v
 }
 if(isFlowAllScenes(result)&&(result.parallax_mode!=='selective'||result.image_layer_mode!=='hybrid'||result.required_video_scene_count!==0||result.image_layer_scene_start!==0||result.image_layer_scene_end!==0||result.character_state_count!==0||result.character_state_scene_start!==0||result.character_state_scene_end!==0))throw Error('전체 씬 Flow 모드는 선택 패럴럭스·선택 레이어·영상 씬 수 자동·레이어 및 상태 범위 0으로 확인해 주세요.')
 if(result.parallax_mode==='all_scenes'&&(result.production_mode!=='standard'||result.image_layer_mode!=='full_psd'||result.required_video_scene_count!==0||result.image_layer_scene_start!==0||result.image_layer_scene_end!==0))throw Error('전체 패럴럭스는 기본 영상·전체 레이어·영상 씬 0·레이어 범위 0으로 확인해 주세요.')
 if(result.character_state_count&&result.image_layer_mode!=='full_psd')throw Error('캐릭터 상태를 만들려면 전체 레이어를 선택해 주세요.')
 if(result.production_mode!=='standard'&&result.character_state_count)throw Error('상태 레이어는 기본 제작에서 사용하세요.')
 if(Boolean(result.image_layer_scene_start)!==Boolean(result.image_layer_scene_end)||Number(result.image_layer_scene_start)>Number(result.image_layer_scene_end))throw Error('레이어 범위를 확인해 주세요.')
 if(result.character_state_count&&(!result.character_state_scene_start||!result.character_state_scene_end||Number(result.character_state_scene_start)>Number(result.character_state_scene_end)))throw Error('상태 레이어 범위를 확인해 주세요.')
 if(shopping){
  if(result.production_mode!=='standard'||result.script_style!=='story'||result.language!=='ko'||result.required_video_scene_count!==0||result.parallax_mode!=='selective'||result.image_layer_mode!=='hybrid'||result.character_state_count!==0)throw Error('쇼핑쇼츠는 기본 제작·한국어·레이어 분리 없음으로 시작하세요.')
  result.shopping=shopping
 }
 return result
}
