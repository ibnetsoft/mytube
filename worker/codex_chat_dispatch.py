"""Turn a natural-language scene command into the existing fenced scene job.

The CLI chooses intent/target; this module validates ownership and lets Postgres
save the original message and bind the request atomically. Editor selection is
context, never an execution boundary.
"""
import json
import uuid
from pathlib import Path


def plan_path(executor):
    return (executor.root/'chat'/'dispatch'/executor.record['id']/str(executor.record['attempt'])/'command.json').resolve()


def dispatch_prompt(executor, path):
    row=executor.record
    return ('\n[일반 채팅의 실행 지시 — 현재 실행 계약]\n'
        '사용자가 이 채팅에서 맡긴 작업을 버튼 재클릭이나 씬 재선택으로 돌려보내지 마라. '
        '질문에는 답하고 실행 요청에는 작업을 수행하라. 현재 웹 선택은 참고 문맥일 뿐이다. '
        '메시지에 명시한 프로젝트·씬이 우선이며, 선택 씬이 달라도 지정한 씬을 대상으로 삼아라. '
        '프로젝트가 생략되면 첨부된 프로젝트를 사용하고, 씬이 생략된 경우에만 선택 씬을 참고한다. '
        '대상이 실제로 불명확할 때는 필요한 이름/번호만 이 채팅에서 물어라. 화면 선택이나 다른 버튼을 요구하지 마라.\n'
        '씬 수정·영상 생성/교체/효과 적용 지시이면 아래 인계 파일을 먼저 저장하라. '
        '이 단계에서 씬/미디어를 직접 변경하거나 새 제작을 중복 실행하지 마라. '
        '파일을 받은 워커가 사용자의 원문을 대상 씬의 기존 버전 검사 저장 경로에 저장·재조회하고 '
        '같은 요청에서 곧바로 실제 제작을 계속한다. 파일 저장은 완료가 아니므로 제작을 마쳤다고 말하지 마라. '
        '질문·가능 여부 확인·예시·실행하지 말라는 지시에는 인계 파일을 만들지 않는다. '
        '새 대본은 필요한 실효 설정을 이 채팅에서 확인하고 명시적 시작을 받아야 한다. '
        '일반 채팅이라는 이유로 이미 승인된 실행을 금지하거나 별도 버튼으로 보내지 마라.\n'
        '요청 소유자: '+row['owner_email']+'\n'
        '프로젝트 UUID가 없으면 기존 ScriptStore의 읽기 전용 경로로 현재 요청 소유자의 프로젝트 제목/ID만 '
        '제한 조회하여 사용자가 적은 프로젝트를 찾는다. 다른 계정의 데이터나 프로젝트 전체 payload를 읽지 마라. '
        '이전 실패 작업이나 다른 씬을 이번 지시 없이 재개하지 마라.\n'
        '인계 경로: '+str(path)+'\n'
        'JSON 형식: '+json.dumps({'contract':'ai_chat_scene_command/v1','request_id':row['id'],
            'attempt':row['attempt'],'project_id':'대상 프로젝트 UUID','scene_number':'양의 정수',
            'reason':'현재 사용자 메시지에서 실행 의도와 대상을 판단한 근거'},ensure_ascii=False)+'\n'
        '폴더는 이미 준비돼 있다. 정확한 JSON 하나만 저장하고 실행을 인계한다고 짧게 답하라.')


def bind_scene_command(executor, path):
    path=Path(path)
    if not path.is_file():
        return False
    if path.stat().st_size>12000:
        raise ValueError('채팅 작업 인계가 너무 큽니다.')
    plan=json.loads(path.read_text(encoding='utf-8-sig'))
    row=executor.record
    if (plan.get('contract')!='ai_chat_scene_command/v1' or plan.get('request_id')!=row['id']
            or type(plan.get('attempt')) is not int or plan['attempt']!=row['attempt']
            or type(plan.get('scene_number')) is not int or not 1<=plan['scene_number']<=100000
            or not isinstance(plan.get('reason'),str) or not plan['reason'].strip()):
        raise ValueError('채팅 작업의 요청·회차·씬 연결을 확인하지 못했습니다.')
    try:
        project=str(uuid.UUID(plan['project_id']))
    except (ValueError,KeyError,TypeError,AttributeError):
        raise ValueError('채팅에서 지정한 프로젝트를 확인하지 못했습니다.') from None
    executor.check_cancel()
    projects,_=executor.store.request('GET','std_projects',params={'select':'id,status',
        'id':'eq.'+project,'employee_email':'eq.'+row['owner_email'],'limit':'1'})
    if not projects or projects[0]['status'] in ('canceled','cancelled'):
        raise ValueError('지정한 프로젝트의 소유권 또는 실행 상태가 바뀌었습니다.')
    number=plan['scene_number']
    scenes,_=executor.store.request('GET','std_project_scenes',params={
        'select':'scene_number,updated_at,draft:metadata->scene_ae_draft',
        'project_id':'eq.'+project,'scene_number':'eq.'+str(number),'limit':'1'})
    if not scenes:
        raise ValueError('지정한 프로젝트에 '+str(number)+'씬이 없습니다. 씬 번호를 이 채팅에서 알려 주세요.')
    history,_=executor.store.request('GET','rpc/std_scene_ae_history',params={
        'p_project_id':project,'p_numbers':'{'+str(number)+'}'})
    latest=next((item for item in (history.get('latest') or []) if item['scene_number']==number),{})
    executor.check_cancel()
    bound,_=executor.store.request('POST','rpc/std_ai_chat_bind_scene_command',body={
        'p_id':row['id'],'p_worker':executor.worker_id,'p_lease':row['lease_token'],
        'p_attempt':row['attempt'],'p_project':project,'p_scene':number,
        'p_scene_updated_at':scenes[0]['updated_at'],'p_base':latest.get('id'),
        'p_draft_revision':(scenes[0].get('draft') or {}).get('revision')})
    if not bound or bound.get('error'):
        errors={'stale':'실행 준비 중 대상 씬이 변경됐습니다. 새 편집은 보존했습니다.',
                'lease':'채팅 작업의 실행 소유권이나 취소 상태가 바뀌었습니다.',
                'not_found':'지정한 프로젝트 또는 씬을 확인하지 못했습니다.',
                'locked':'현재 프로젝트의 편집 상태에서 씬 지시를 저장할 수 없습니다.'}
        raise ValueError(errors.get((bound or {}).get('error'),'채팅 지시를 대상 씬에 저장하지 못했습니다.'))
    # Read back the authoritative binding, never trust a model-authored receipt.
    saved,_=executor.store.request('GET','std_ai_chat_requests',params={
        'select':'mode,context,receipt','id':'eq.'+row['id'],'limit':'1'})
    actual=saved[0] if saved else {}
    if actual.get('mode')!='scene_edit' or actual.get('context')!=bound.get('context') or actual.get('receipt')!=bound.get('receipt'):
        raise ValueError('채팅 실행 대상의 저장 결과가 바뀌었습니다.')
    executor.verify_scene_request(actual['context'],actual['receipt'],executor.store)
    row.update(actual)
    executor.task.update(actual)
    executor.task['_dispatch_reason']=plan['reason'][:2000]
    executor.save()
    return True
