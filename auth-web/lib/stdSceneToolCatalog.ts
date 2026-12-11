import { STD_SCENE_DIRECTIONS } from './stdSceneEffectCatalog'
import { SCENE_MOTIONS } from './stdSceneMotion'
import { WUXIA_MOTIONS } from './stdWuxiaMotion'
import { WUXIA_TRANSITIONS } from './stdWuxiaTransition'
import { ordinaryTransitions } from './stdSceneEffectChoice'
import { faceMotionLabels } from './stdFaceMotion'
import { FACE_EXPRESSION_DIRECTION,faceExpressions } from './stdFaceExpression'

export const SCENE_DIRECTOR = 'scene_tool_orchestration/v1'
export const DIRECTING_DECISIONS = ['bubbles','background','acting','camera','shots','depth','lighting','action','sound','transition'] as const
export type SceneTool = {id:string;label:string;phase:'prepare'|'compose'|'render'|'verify';executor:'web'|'native';requires:string[];description:string;entry:string}
const tool=(id:string,label:string,phase:SceneTool['phase'],executor:SceneTool['executor'],requires:string[],description:string,entry:string):SceneTool=>({id,label,phase,executor,requires,description,entry})

/** The actual app/worker inventory, rather than an independent effect allowlist.
 * `native` means an existing source-production recipe, not an automatic API. */
export function sceneTools():SceneTool[] { return [
 tool('source_review','실제 소스·앞뒤 씬 검토','prepare','native',[], '실제 원화/영상/녹음의 SHA, 인과·해부학·소품·공간·가독성을 검토한다. 요약이나 프롬프트는 픽셀/청취 검토가 아니다.','worker/scene_repair_prepare.py'),
 tool('image_generate','추가 2D 원화·포즈·숏 생성','prepare','native',['source_review'],'승인 정체성·2D 스타일·소품 상태를 보존한 새 원화. 무협은 prepare_scene_imagegen_arguments의 실제 참조·사전검사를 사용한다.','worker/wuxia_generation_gate.py'),
 tool('layer_prepare','부품 분리·복원 배경·마스크','prepare','native',['source_review'],'실제 분리 부품과 가려진 바탕을 준비·검토한다. 인물·관중·배경을 포함한 사각 크롭을 움직이지 않는다.','worker/ae_region_motion.py'),
 tool('toon_scene','2D 영상툰 씬 구성','compose','web',['source_review'],'이미 활성화된 2D 영상툰의 현재 씬만 변경한다. 다른 씬과 제작 유형은 보존한다.','lib/stdVideoToonServer.ts'),
 tool('toon_prepare','2D 영상툰 연기 원화·입·눈 준비','prepare','web',['source_review'],'기존 2D 캐릭터/배경으로 표정·시선·작은 손동작 상태와 필요한 입·눈 패치를 생성·검토·적용하는 기존 큐.','lib/stdVideoToonPreparation.ts'),
 tool('ae_effect','AE 카메라·연출·전환 설정','compose','web',['source_review'],'아래 실제 effect_choices 중 선택. 원본에 묶인 위치·시간·보호영역은 계획에 기록한다. 설정 저장은 렌더 완료가 아니다.','lib/stdSceneEffectChoice.ts'),
 tool('ae_draft','말풍선 이미지·효과 글자·휩팬 구성','compose','web',['source_review'],'원문을 보존한 말풍선 PNG, 효과 글자, 휩팬을 기존 버전 검사 초안 경로로 저장한다.','lib/stdSceneAeQueue.ts'),
 tool('panel_compose','다중 패널·정보 순차 공개','compose','web',['source_review'],'검토한 동일 원화의 1~6개 패널·크롭·배치·등장 시점·포인트 자막을 기존 패널 렌더 경로에 저장한다. 새 역숏 원화 생성과 구분한다.','lib/stdPanelComposition.ts'),
 tool('motion_prepare','AIR Motion 준비 검사','prepare','web',['source_review'],'기존 동결 소스·확정 PCM·카메라·레이어를 컴파일하고 필요한 준비 자산을 확인한다. 기존 파일럿 계정·세션 권한을 유지한다.','lib/stdAirMotionScene.ts'),
 tool('motion_render','AIR Motion 제작','render','web',['motion_prepare'],'준비된 레이어·카메라·효과를 AIR Motion 엔진에 제출. AE와 별도 렌더러이며 AEP 호환으로 취급하지 않는다.','lib/stdAirMotionScene.ts'),
 tool('motion_apply','AIR Motion 결과 선택','verify','web',['motion_render'],'기존 실제 MP4/SHA 검증·현재 소스 검사 후 씬에 선택. 실제 화면·소리 검토는 별도다.','lib/stdAirMotionScene.ts'),
 tool('ae_render','AE 복합 합성·렌더','render','web',['source_review'],'저장된 카메라·부품·표정·입·눈·환경·말풍선·효과·전환을 확정 음성과 같은 시계로 동결하고 기존 AE 큐로 실행한다.','lib/stdSceneAeQueue.ts'),
 tool('mouth_preview','녹음 기준 국소 입 미리보기','compose','native',['source_review'],'실제 동일 원본·녹음에 연결된 contour/phoneme 계획으로 대표 발음과 전환 접촉표를 출력한다.','worker/scene_mouth_patch.py:preview'),
 tool('mouth_render','검토한 국소 입 합성','render','native',['mouth_preview'],'같은 입력/접촉표 SHA를 검토한 후 원음과 고정 영역을 보존해 렌더한다.','worker/scene_mouth_patch.py:render'),
 tool('sfx_generate','ElevenLabs 효과음 생성','prepare','web',['source_review'],'실제 사건·재질·어택·길이로 기존 씬 효과음 생성/재사용 경로 실행. 생성과 청취·배치는 별도다.','lib/stdSceneSfxGeneration.ts'),
 tool('sound_mix','확정 음성·효과음·환경음·음악 믹스','compose','native',['source_review'],'실제 사건/자막/전환 앵커와 어택을 연결하고 대사를 보호한다. 새 성우·음악 생성은 요청 범위에 있어야 한다.','docs/SCENE_SOUND_DIRECTING_GUIDE.md'),
 tool('generated_video','승인된 영상 생성·고정 시계 마감','prepare','native',['source_review'],'기존 Flow 생성/실제 다운로드 후 고정 시계·자막·원음 후처리. 장르/사용자 정책이 허용할 때만 사용한다.','docs/FLOW_SCENE_FINISH.md'),
 tool('output_review','최종 화면·청취·웹 재생 검토','verify','native',[],'완성 파일의 실제 프레임/녹음·이웃 씬 연결과 인증된 사용자 웹 선택/재생을 검토한다. 큐 접수·AEP 저장·기술 검증은 합격이 아니다.','worker/codex_chat_result.py'),
] }

export function sceneToolCatalog() { return {contract:SCENE_DIRECTOR,decisions:DIRECTING_DECISIONS,tools:sceneTools(),
 effect_choices:{directions:STD_SCENE_DIRECTIONS,camera:SCENE_MOTIONS,transition:ordinaryTransitions,wuxia_camera:WUXIA_MOTIONS,wuxia_transition:WUXIA_TRANSITIONS,
  structured_face_motion:faceMotionLabels,structured_expression:{id:FACE_EXPRESSION_DIRECTION,expressions:faceExpressions}},
 rules:['사건·감정·정보 공개와 확정 대사 시간을 먼저 설계한다.','필요한 도구를 복합 사용하되 효과/원화 수나 움직임 할당량을 만들지 않는다.','인물의 이동/달리기 대신 제자리 작은 연기·새 포즈·동기 있는 컷을 사용한다.','실제 원본·녹음·확정 시계와 현재 사용자 편집을 보존한다.','출력→실제 검토→등록/선택→인증된 재생은 각각 증거를 남긴다.']} }
