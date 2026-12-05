"""Summarize recorded R3 test evidence; never executes a product job or network call."""
from collections import Counter
from pathlib import Path
import ast
import importlib.metadata
import json
import platform
import subprocess
import sys
import re

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/air-motion-007r3-20261205'


def read(name):
    return json.loads((OUT / name).read_text(encoding='utf-8-sig'))


def failed(data):
    return {c['nodeid']: c for c in data['cases'] if any(p['outcome'] == 'failed' for p in c['phases'])}


GROUPS = {
    'quality': ('B', 'P1', '품질 검증 삭제: 중복/가짜 이미지 프롬프트 및 전 카테고리 금융 오염을 놓침',
                'services/generation_quality_gate.py:validate_generation_package',
                '기존 quality_policy 값을 소비하는 검증 복구. 조사 참고문헌은 생성 본문 오염 검사에서 계속 제외'),
    'checkpoint': ('B', 'P1', '중간 대본/플랜 체크포인트 및 재개 호출이 제거됨',
                   'worker/hermes_worker.py:_save_topic_generation_checkpoint,_save_script_plan_checkpoint,_process_script_generate',
                   '소유 job/topic별 원자적 로컬 체크포인트와 기존 비지연 원격 계약 복구; 지연 교체는 승인된 topic을 덮어쓰지 않음'),
    'json': ('B', 'P1', '실제 JSON 응답 재시도 대신 합성 대체 결과를 반환하거나 누락 씬을 감춤',
             'worker/hermes_worker.py:_generate_narrative_blueprint,_build_visual_direction_plan,_evaluate_script_quality,_parse_script_chunk_sections',
             '제한된 실제 응답 재시도/엄격한 씬 ID 및 JSON 검사 복구. 실패는 예외로 전달'),
    'length': ('B', 'P1', '씬 길이/재작성 단위 검사 소실; 템플릿 분량 채우기 위험',
               'worker/hermes_worker.py:_ensure_scene_section_target_length,_revise_script_sections',
               '기존 20% 경계와 짧은 씬 거부, 실제 씬 ID를 유지하는 작은 재작성 묶음 복구'),
    'language': ('B', 'P1', '문장/문자 정리가 일본어 CJK를 제거하고 한국어 반복을 놓치며 합성 구제 대본을 반환',
                 'worker/hermes_worker.py:_clean_section_text,_deduplicate_script_text,_build_korean_language_rescue_script,_build_japanese_language_rescue_script',
                 'CJK/문장 경계 복구, 합성 구제 결과 대신 명시적 오류; 실제 AI 응답 경로를 유지'),
    'persona': ('B', 'P2', '기존 카테고리별 문체 보조 함수와 chunk prompt 연결 소실',
                'worker/hermes_worker.py:_script_category_persona_instruction,_build_script_chunk_prompt',
                '이전 카테고리 지시 보조 코드 재사용; 기존 작성 story_core는 유지'),
    'model': ('B', 'P1', '작업별 명시 모델/장편 분할 전달 누락',
              'worker/hermes_worker.py:_process_script_generate,_process_script_plan_generate;app/services/scene_planner.py:plan_scenes,plan_scenes_batched',
              '작업 지역 변수와 optional model_override 전달 복구. 전역 모델 설정/PRO 카탈로그를 바꾸지 않음'),
    'verdict': ('B', 'P1', 'manual_override를 재작성 판단과 최종 승인에서 구별하지 않음',
                'worker/hermes_worker.py:_script_needs_revision,_validate_script_generate_stage',
                '재작성 여부만 구분하고 최종 품질 gate의 우회는 금지; 추가 부정 테스트 통과'),
    'handoff': ('D', 'P1', '옛 compact payload 테스트가 현재 중앙 chain의 원본 구조 전달 계약과 충돌',
                'worker/hermes_worker.py:_report_remote_outcome;auth-web/tests/worker-hermes-chain.cjs',
                '제품 handoff를 축소하지 않고 실제 complete 호출의 구조/등장인물/QA 보존으로 테스트 최소 교정'),
    'grid': ('D', 'P2', '기존 1개 grid 묶음 변수명이 현재 재귀 4-panel window 구현과 다름; 재시도 예산도 상이',
             'worker/hermes_worker.py:_generate_direct_image_grid_prompts',
             '현재 shot_design/재귀 window 유지, 실제 window 경계 검증으로 테스트 교정; 기존 3회/6000 token 예산 복구'),
}


def group(node):
    if 'remote_script_result_omits' in node: return 'handoff'
    if 'image_grid_generation' in node: return 'grid'
    if 'test_generation_quality_gate' in node or 'finance' in node: return 'quality'
    if 'checkpoint' in node or 'batched_scene_planning' in node: return 'checkpoint'
    if 'persona' in node: return 'persona'
    if any(w in node for w in ['length_', 'twenty_percent', 'too_short', 'short_scene', 'rewrite_is_chunked']): return 'length'
    if any(w in node for w in ['deduplicate', 'cleanup_section', 'language_rescue', 'korean_language_rescue']): return 'language'
    if 'model_override' in node: return 'model'
    if 'revision_keeps' in node: return 'verdict'
    return 'json'


baselines = {name: read(f'compare-{name}/pytest-results.json') for name in ['pre-motion', 'motion006', 'motion007r2']}
before = failed(baselines['motion007r2'])
final = read('full-final-v5/pytest-results.json')
final_cases = {c['nodeid']: c for c in final['cases']}
items = []
for node, case in before.items():
    key = group(node)
    category, priority, reason, code, fix = GROUPS[key]
    file, function = node.split('::', 1)
    tree = ast.parse((OUT / 'baselines/motion007r2' / file).read_text(encoding='utf-8-sig'))
    fn = next(n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == function.split('[')[0])
    source = ast.get_source_segment((OUT / 'baselines/motion007r2' / file).read_text(encoding='utf-8-sig'), fn)
    after_node = node.replace('test_remote_script_result_omits_large_media_structure', 'test_remote_script_result_preserves_current_central_handoff')
    after = final_cases.get(after_node)
    result = 'PASS' if after and all(p['outcome'] != 'failed' for p in after['phases']) else 'FAIL_OR_NOT_EXECUTED'
    items.append(dict(nodeid=node, test_file=file, test_function=function, root_cause=key, classification=category,
        priority=priority, actual_errors=[p['error'] for p in case['phases'] if p['outcome'] == 'failed'],
        trigger=source, product_code=code, cause=reason,
        baseline_reproduction={name: node in failed(data) for name, data in baselines.items()},
        introduced_by_motion=False,
        motion_engine_impact='공통 Canvas/프레임 시계 결함은 아님. 상위 대본/자산 준비 및 중앙 handoff 신뢰성에 간접 영향',
        std_impact='대본/씬 준비 또는 결과 승인·재개의 관련 경로. 현재 web 권한/토큰 정책은 변경 없음',
        pro_impact='공유 대본 준비 경로에는 영향 가능. PRO 모델 기본값/설정/권한/토큰 변경 없음',
        worker_impact='Hermes 제작 준비/품질 gate/중간 저장 및 중앙 결과 경로. native 렌더 계산은 변경 없음',
        release_impact='수정 전 관련 제작 경로 출시 차단' if priority == 'P1' else '품질/검증 부채, 안전성 경로 별도 평가',
        correction=fix, after_nodeid=after_node, after=result))

baseline_stats = {name: {k: v for k, v in data.items() if k not in ['cases','collected_ids','blocked_live_io','collection_errors']} for name, data in baselines.items()}
analysis = dict(base='e273f1014f9118d57d601ba954eac5292def2330', original_failed=35,
    scope='원래 35건은 2개 파일 65개 검사. 확대 전체 tests와 구분; 35건 외 전체의 세 기준 비교는 실시하지 않음',
    root_history='dbbf4f59 이전 7fa322cb의 같은 현재 65개 테스트는 64 PASS/1 FAIL. 기존 story_core 의도 변경은 보존',
    baseline_stats=baseline_stats, original_failures=items,
    root_counts=dict(Counter(i['root_cause'] for i in items)),
    classifications=dict(Counter(i['classification'] for i in items)))
(OUT / 'failure-analysis.json').write_text(json.dumps(analysis, ensure_ascii=False, indent=2), encoding='utf-8')

remaining = []
def remaining_assessment(node, errors):
    file = node.split('::')[0]
    joined = '\n'.join(errors)
    if 'no_synthetic_content' in file:
        return ('B/D 검토', 'P1', '합성 대체 helper 존재와 별도 음악/metadata 실패 후 대체 결과 경로가 혼재',
                '현재 호출 가능 경로에서 대체 결과가 정상 완료되면 출시 차단. 사용 안 하는 helper AST 실패와 분리해야 함')
    if 'hermes_category_readiness' in file:
        return ('B/D 검토', 'P1', '미사용 legacy fallback/strict 판정 helper와 현 실제 planner 실패 거부 경로의 계약 불일치',
                '자동 허용하지 않음. 실제 현재 호출 관계와 생성 fallback 정책 판정 필요')
    if 'source_topics' in file or 'grounded_script' in file:
        return ('D', 'P2', '옛 gpt-6-astra 모델 기대값과 현재 저장소 모델 설정 불일치',
                '현재 PRO/기본 모델을 변경하지 않음. 모델 설정 변경이 아닌 테스트 계약 검토 대상')
    if 'no such table:' in joined or 'fixture\\\\sample_render' in joined or 'sample_render' in joined:
        return ('C', 'P2', '격리된 legacy SQLite 스키마 또는 저장소에 없는 렌더 fixture 전제',
                '실제 운영 DB를 시험 fixture로 연결하지 않음. 새 격리 fixture 준비 전 검증 미완료')
    if 'topic_translation_' in file:
        return ('D/E 검토', 'P2', 'retired Python app helper 호출 인자/상태와 과거 번역 endpoint 계약 불일치',
                '현재 웹/로컬 Codex 번역 경로를 변경하지 않음. 현재 제품 호출 여부를 별도 확인해야 함')
    if any(w in file for w in ['content_language','codex_content_runner','video_prompt_contract']):
        return ('D 검토', 'P1', '기존 fixture가 현재 설정 확인/청취 QA/음성 연기 tag/no-dialogue 보호 계약을 충족하지 않음',
                '기존 gate를 약화하지 않음. 현재 실제 제작 패키지로 검증 필요하므로 해당 제작 경로 승인 보류')
    if any(w in file for w in ['ec_supplemental_assets','filmcraft_pipeline']):
        return ('D 검토', 'P2', '현재 비활성 운영 기능의 옛 활성 기대값',
                '통과를 위해 운영 policy를 켜지 않음. 기존 AE 기능은 제거하지 않음')
    if 'project_music_integration' in file or 'scene_asset_matcher' in file:
        return ('B/C/E 검토', 'P1', 'retired Python 앱의 mock/파일 정리/fixture 또는 반환 계약 문제',
                '현재 웹과의 호출 관계 확인 필요. 기존 desktop 경로 전체를 현재 STD/PRO 결함 또는 무관으로 단정하지 않음')
    if any(w in file for w in ['ae_speaker_coordinates','submitted_video_coordinates','longform_asset_readiness']):
        return ('B/D 검토', 'P1', '원화·화자·좌표·필수 자산 gate와 기존 fixture/기대값의 충돌',
                '자산 보호를 약화하지 않음. 실제 관련 경로 검증 전 출시 차단')
    if file.startswith('tests/test_std_') or any(w in file for w in ['gcs_storage','audio_storage','gcs_manifest']):
        return ('B/D 검토', 'P1', '현재 웹의 파일 분리/Storage 우선순위/소유권/UI와 기존 source 계약 기대값 불일치',
                '관련 Node 계약 PASS로 전부 면제하지 않음. 현재 handler·자산·UI 호출 관계 검토 전 출시 차단')
    return ('B/D/E 검토', 'P2', '오류 전문과 해당 테스트의 실제 전제 참조; 현재/과거 계약 또는 fixture 판단 미확정',
            '전체 시스템 통과로 면제하지 않음. 현재 운영 호출 관계 확인 및 CTO 범위 판정 필요')

for node, case in failed(final).items():
    errors = [p['error'] for p in case['phases'] if p['outcome'] == 'failed']
    category, priority, cause, impact = remaining_assessment(node, errors)
    remaining.append(dict(nodeid=node, errors=errors,
        classification_review=category, priority=priority, cause=cause, operational_impact=impact,
        product_trace=sorted(set(re.findall(r'(?:worker|services|app|auth-web)[\\/][^\s:]+:\d+', '\n'.join(errors)))),
        baseline_comparison='원래 35건 외에는 동일 전체 기준 실행을 하지 않음; 신규 회귀 여부 단정 금지',
        status='UNRESOLVED', release='관련 현재 활성 경로의 계약/실행 확인 또는 CTO의 범위별 판정 필요; 자동 면제하지 않음'))
(OUT / 'remaining-failures.json').write_text(json.dumps(dict(
    unique_failed=len(remaining), failed_reports_including_subtests=final['failed_reports_including_subtests'],
    by_file=dict(Counter(c['nodeid'].split('::')[0] for c in remaining)), cases=remaining), ensure_ascii=False, indent=2), encoding='utf-8')

env = dict(python=sys.version, executable=sys.executable, platform=platform.platform(),
           node=subprocess.check_output(['node','--version'],text=True).strip(),
           dependencies=sorted({d.metadata['Name'] + '==' + d.version for d in importlib.metadata.distributions() if d.metadata['Name']}),
           protected_io='Runner audit blocks external networking, unowned local services, direct AE launches; no paid generation or live TTS requested')
(OUT / 'environment.json').write_text(json.dumps(env, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'original':len(items),'original_after':dict(Counter(i['after'] for i in items)),
                  'remaining':len(remaining),'total':final['collected'],'pass':final['passed']}, ensure_ascii=False))
