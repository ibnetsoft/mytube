import copy
from worker.speech_timing_worker import quality_notes

def test_only_uncertain_rows_and_gaps_are_notes_and_input_is_unchanged():
    rows=[{'row':0,'start':0.,'end':1.,'status':'measured','scene_number':1},
          {'row':1,'start':1.,'end':2.,'status':'needs_review','scene_number':2,
           'minimum_ctc_score':.1,'ending_at_window_boundary':True}]
    gaps=[{'from_row':0,'to_row':1,'seconds':.1,'vad_seconds':.3,'status':'uncertain'}]
    before=copy.deepcopy((rows,gaps))
    notes=quality_notes(rows,gaps)
    assert len(notes)==2 and notes[0]['row']==1
    assert all(n['automatic_timing_change'] is False for n in notes)
    assert (rows,gaps)==before
    assert '구간 경계' in notes[0]['message']

def test_clean_measurements_add_no_warning():
    assert quality_notes([{'row':0,'start':0,'end':1,'status':'measured'}],[])==[]

def test_saved_clock_mismatch_is_a_note_without_changing_either_clock():
    row={'row':0,'start':0,'end':1,'editor_start':.3,'editor_end':1.3,'status':'measured',
         'minimum_ctc_score':.9,'activity_crosscheck':{'ctc_agrees_within_60ms':True}}
    before=copy.deepcopy(row)
    notes=quality_notes([row],[])
    assert len(notes)==1 and '시간표' in notes[0]['message']
    assert row==before
