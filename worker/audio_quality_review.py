"""Explicit actual-audio review; transcription alone is never a listening pass."""
import json

PROMPT = '''You are reviewing an ACTUAL attached audio recording, not a script. Analyze the complete audio from the first audible sound to the last. No expected transcript is supplied. Do not search or infer visual content. First transcribe what you actually hear in its original language, with approximate time intervals and uncertain syllables. Then review the actual pronunciation, accent, intonation, breaths, pace, sentence endings, joins, cutoffs, clicks and noise. Identify specific audible words/events and their approximate times; generic praise is not evidence. Separate required retakes, optional stylistic improvements and sections worth preserving. State uncertainty. Do not invent exact milliseconds. Return JSON only with keys: heard_language, transcript (array of {start,end,text,uncertainty}), observations (array of {start,end,aspect,heard_words,observation,retake_required,severity}), overall_retake_required (boolean), limitations (array of strings). Observations and limitations in Korean. If you cannot perceive the audio, return heard_language="unknown", empty arrays, overall_retake_required=false and explicitly state that failure in limitations. Never pretend to have heard an absent recording.'''

def qualifies_as_audio_review(report,duration=None):
    if not isinstance(report,dict) or not report.get('transcript') or report.get('heard_language') in (None,'unknown'):
        return False
    aspects={'pronunciation','accent','intonation','breaths','pace','sentence endings','joins','cutoffs','clicks','noise',
             '발음','억양','호흡','속도','문장 연결','말끝','잡음','음색','운율','문장 끝','끊김'}
    observations=report.get('observations',[])
    if not isinstance(observations,list):return False
    if duration is not None:
        for item in [*report.get('transcript',[]),*observations]:
            if (not isinstance(item,dict) or not isinstance(item.get('start'),(int,float))
                    or not isinstance(item.get('end'),(int,float)) or not 0<=item['start']<item['end']<=duration+.05):return False
    concrete=[item for item in observations if isinstance(item,dict) and item.get('heard_words')
        and item.get('observation') and isinstance(item.get('start'),(int,float)) and isinstance(item.get('end'),(int,float))
        and item['end']>item['start'] and item.get('aspect') in aspects
        and isinstance(item.get('retake_required'),bool) and len(str(item['heard_words']))<=40]
    return len(concrete)>=3 and len({(item['start'],item['end']) for item in concrete})>=2

def acoustic_review_prompt(duration, language=None):
    context=f'The actual attached waveform is {duration:.3f} seconds long.'
    if language:context+=f' Its known production language is {language}; no expected words are provided.'
    return (context+' Listen to the complete waveform. Return one concise valid JSON object, no markdown. '
        'Use numeric time values inside the actual duration, never invent later audio. '
        'Keys: heard_language; transcript (at most 5 complete speech segments, each {start,end,text,uncertainty}); '
        'observations (3 to 5 concise entries {start,end,aspect,heard_words,observation,retake_required,severity}); '
        'overall_retake_required; limitations. Use aspects pronunciation, accent, intonation, breaths, pace, joins, cutoffs, noise. '
        'heard_words must be only a short audible phrase, at most 12 characters; never repeat the entire transcript in observations. '
        'Give acoustic details, for example which phrase rises/falls in pitch, breath placement, exaggerated stress, abrupt joins, '
        'or clipped/noisy syllables. Transcription alone or generic praise is not a voice-quality review. '
        'Do not invent defects to fill entries. Uncertain observations and unknown are valid. Keep each observation under 40 words. '
        'The audio must actually support every observation; do not infer a picture. No script or expected delivery is supplied.')

def validate_acoustic_response(response,duration):
    try:
        structured=json.loads(str(response.get('observations','')).strip().removeprefix('```json').removesuffix('```').strip())
    except (ValueError,TypeError):structured={}
    return {**response,'actual_audio_review':structured,'qualified_audio_observations':qualifies_as_audio_review(structured,duration),
        'human_listening':False}
