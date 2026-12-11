import hashlib
from worker.chat_guidance_library import guidance_context,chunks


def write(root,name,text):
    p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(text,encoding='utf-8');return p


def test_sound_question_reads_actual_sound_and_voice_guidance(tmp_path):
    source=write(tmp_path,'docs/SCENE_SOUND_DIRECTING_GUIDE.md','# 음향감독 지침\n\n## 실제 사건음과 편집용 강조음\n사건음은 실제 재질과 접촉에 맞춘다.\n## 제작 순서\n최종 음성을 먼저 확정한다.')
    write(tmp_path,'docs/CHARACTER_VOICE_AUDITION_GUIDE.md','# 성우 비교\n실제 대사로 비교한다.')
    result=guidance_context(tmp_path,'음향 지침에서 사건음과 편집용 강조음을 어떻게 구분해?')
    assert any('실제 재질과 접촉' in s['text'] for s in result['excerpts'])
    assert all(s['sha256'] in {c['sha256'] for c in result['catalog']} for s in result['excerpts'])
    assert result['catalog'][0]['sha256']==hashlib.sha256(source.read_bytes()).hexdigest()


def test_deep_sections_of_long_document_are_searchable_and_bounded(tmp_path):
    write(tmp_path,'docs/DIRECTING_FEEDBACK.md','# 연출 이력\n'+('## 과거 기록\n이전 연출 지침입니다.\n'*2000)+'\n## 손목 연결 교정\n손목 관절은 실제 원화의 해부학적 연결을 확인한다.')
    result=guidance_context(tmp_path,'DIRECTING_FEEDBACK.md 손목 관절의 해부학적 연결 교정 내용을 알려줘')
    assert any('손목 관절' in s['text'] for s in result['excerpts'])
    assert sum(len(s['text']) for s in result['excerpts'])<=30000
    assert all(s['line_start']>0 and s['line_end']>=s['line_start'] for s in result['excerpts'])


def test_document_changes_are_visible_without_restart(tmp_path):
    p=write(tmp_path,'docs/DIRECTING_GUIDELINES.md','# 공통 연출\n기존 지침')
    old=guidance_context(tmp_path,'연출 지침')
    p.write_text('# 공통 연출\n새로운 고정 배경 보호 지침',encoding='utf-8')
    new=guidance_context(tmp_path,'연출 지침')
    assert old['catalog'][0]['sha256']!=new['catalog'][0]['sha256']
    assert '새로운 고정 배경' in new['excerpts'][0]['text']


def test_unlisted_personal_documents_are_not_indexed(tmp_path):
    write(tmp_path,'docs/private-diary.md','# 개인 기록\nPRIVATE')
    write(tmp_path,'docs/secret.env','SECRET')
    result=guidance_context(tmp_path,'개인 기록')
    assert not result['catalog'] and not result['excerpts']
