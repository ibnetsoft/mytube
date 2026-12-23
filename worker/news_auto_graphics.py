"""Source-checked fallback diagram candidates; never a rewrite or an all-chart edit."""
import copy,json
from pathlib import Path
from worker.foreign_shorts_source import SourceError
from worker.political_news_plan import fingerprint
from worker.news_infographics import validate_spec

def complete(job,plan,sources,directory,runner):
    missing=[i+1 for i,s in enumerate(plan['scenes']) if not s.get('infographic')]
    if not missing:return plan
    home=Path(directory);cache=home/'graphic-coverage.json';binding=fingerprint({'sources':sources,'plan':plan,'settings':job.row['settings_hash']})
    def apply(rows):
        if not isinstance(rows,list) or any(not isinstance(r,dict) or type(r.get('scene')) is not int for r in rows) or sorted(r['scene'] for r in rows)!=missing:raise SourceError('자료 부족에 대비한 장면별 도식 후보가 필요합니다.')
        candidate=copy.deepcopy(plan)
        for row in rows:
            validate_spec(row.get('infographic'),sources);candidate['scenes'][row['scene']-1]['infographic']=row['infographic']
        return candidate
    if cache.exists():
        saved=json.loads(cache.read_text(encoding='utf-8'))
        if saved['binding']==binding and saved['review'].get('supported') is True:return apply(saved['rows'])
        (home/('graphic-coverage-history-'+saved['binding'][:16]+'.json')).write_text(json.dumps(saved,ensure_ascii=False,indent=2),encoding='utf-8')
    context={'sources':sources,'plan':plan,'missing_scenes':missing,'actual_media_subject_brief':getattr(job,'media_subject_brief',None)}
    for attempt in range(3):
        job.check()
        proposal=runner._stage('news-graphics-'+job.row['id'],'video_toon_foreign_news_longform_graphic_candidates_'+str(attempt),context,
            'Create optional SOURCE-BOUND explanatory diagram candidates for every missing_scenes index. Return {scenes:[{scene:integer,infographic:{kind:"bars"|"lengths"|"dimensions"|"process",title:string,unit:string,rows:[{label:string,value:number|string,source_id:string,quote:string}],note:string}}]}. '
            'Do not change narration, existing charts or facts. These are extra EDITING OPTIONS when licensed documentary shots cannot fill an explanation; the final edit still interleaves real footage and 25-60% graphics, never every candidate. '
            'Prefer an informative current/future distinction, event sequence, comparison or sourced dimension diagram. Not a bullet list, combat ranking or weapon operation tutorial. Each 2-3 rows has label <=12 Korean characters, process value <=24 and note <=45. Each quote is an exact contiguous 12-600 character passage of the supplied body. Numeric values MUST be literal sourced numbers; no invented scores or percentages. '
            'Use only facts related to that scene. A question/conclusion may diagram the actual sourced milestones or current/future distinction it discusses. Preserve qualifications and true dates. Return only the requested infographic fields, not a new script. All candidates undergo independent evidence and actual rendered-pixel checks.')
        try:
            rows=proposal.get('scenes');candidate=apply(rows)
            checked=runner._stage('news-graphics-'+job.row['id'],'video_toon_foreign_news_longform_graphic_candidate_review_'+str(attempt),{'sources':sources,'scenes':candidate['scenes'],'added_scene_numbers':missing},
                'Audit only the newly added infographic specifications against the actual article bodies, exact row quotes and corresponding scene meaning. Return {supported:boolean,issues:[string],quality_notes:[string]}. Reject unsupported values/labels, false current/future implications, mixed units and invented derived scores. These are optional original data-diagram candidates, not documentary imagery or claims of an all-graphic final edit. Do not require absent future footage/audio or rewrite narration. No external evidence.')
            if checked.get('supported') is not True or not isinstance(checked.get('issues'),list) or checked['issues']:raise SourceError('; '.join(map(str,checked.get('issues',[])))[:700])
            cache.write_text(json.dumps({'binding':binding,'rows':rows,'review':checked,'narration_unchanged':True},ensure_ascii=False,indent=2),encoding='utf-8');return candidate
        except (SourceError,TypeError,KeyError) as exc:context['repair_feedback']=str(exc);context['proposed_candidates']=proposal
    raise SourceError('부족한 자료 장면의 추가 도식 후보를 원문 근거로 검증하지 못했습니다.')
