"""Local Korean speech alignment. Times come from the waveform, never character count."""
import json
import unicodedata

INITIAL='ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'
VOWEL='ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'
FINAL='_ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'
WEIGHT_SHA='f5351acad927a63ca59fe6d7e3680dee314313ccf56a99e6de6cdf15207278e0'
VOCAB_SHA='70340da7e5ddd6aaf42b71df8dbffe25664743649abf1115e8ec4814ca5862dc'


def decompose(text):
    result=[]
    for c in unicodedata.normalize('NFC',text):
        if '가'<=c<='힣':
            cv,final=divmod(ord(c)-0xac00,28)
            first,middle=divmod(cv,21)
            result.extend((INITIAL[first],VOWEL[middle]))
            if final:result.append(FINAL[final])
        elif c.isspace() and result and result[-1]!=' ':result.append(' ')
        elif c.isalpha() or c.isnumeric():return []
    return result[:-1] if result and result[-1]==' ' else result


def align(logits,tokens,blank):
    """Max-probability CTC path, including mandatory blanks on repeated symbols."""
    import numpy as np
    n=len(logits)
    if not tokens or len(tokens)>n or n*len(tokens)>3000000:return None
    labels=np.full(2*len(tokens)+1,blank,dtype=int)
    labels[1::2]=tokens
    skip=np.zeros(len(labels),dtype=bool)
    skip[3::2]=labels[3::2]!=labels[1:-2:2]
    score=np.full(len(labels),-np.inf);score[0]=0.
    trace=np.zeros((n,len(labels)),np.uint8)
    for i,row in enumerate(logits):
        choices=np.stack((score,np.r_[-np.inf,score[:-1]],np.where(skip,np.roll(score,2),-np.inf)))
        trace[i]=choices.argmax(axis=0)
        score=choices.max(axis=0)+row[labels]
    state=len(labels)-1 if score[-1]>score[-2] else len(labels)-2
    if not np.isfinite(score[state]):return None
    peaks=[None]*len(tokens)
    for i in range(n-1,-1,-1):
        if state%2:
            j=state//2
            if peaks[j] is None or logits[i,tokens[j]]>logits[peaks[j],tokens[j]]:peaks[j]=i
        state-=int(trace[i,state])
    matches=sum(logits[i].argmax()==t for i,t in zip(peaks,tokens))
    return peaks if matches>=.32*len(tokens) else None


def pose(c):
    if c in 'ㅁㅂㅃㅍㄻㄼㅄ':return 'A'
    if c in 'ㅏㅑ':return 'D'
    if c in 'ㅓㅕ':return 'EO'
    if c in 'ㅐㅔㅒㅖ':return 'C'
    if c in 'ㅣㅢ':return 'I'
    if c=='ㅡ':return 'EU'
    if c in 'ㅗㅛㅘㅙㅚ':return 'E'
    if c in 'ㅜㅠㅝㅞㅟ':return 'F'
    return 'B'


def track(chars,peaks,start,end,fps,levels):
    # Visual anticipation, short closures and sustained vowels between acoustic peaks.
    anchors=[]
    for c,p in zip(chars,peaks):
        if c==' ':continue
        center=start+round((p*.02+.0125)*fps-.5)
        if c in VOWEL:
            anchors.append((center,pose(c),2))
            if c in 'ㅘㅙㅚㅝㅞㅟ':
                anchors.append((center+1,pose(dict(zip('ㅘㅙㅚㅝㅞㅟ','ㅏㅐㅔㅓㅔㅣ'))[c]),2))
        elif pose(c)=='A':
            anchors.append((center,'A',3))
        elif c!='ㅇ':
            anchors.append((center,'B',1))
    result=[]
    for f in range(start,end+1):
        power=levels[f-1]
        if not anchors:break
        k,v,priority=min(anchors,key=lambda a:(abs(a[0]-f)+(.95 if a[2]==1 else 0),-a[2]))
        if abs(k-f)>.25*fps:continue
        if v=='A' and abs(k-f)>1: v='B'
        if power>.002 or v=='A':
            result.append([f,v,round(min(1,.58+power*6),3)])
    return result


def korean_tracks(lines,samples,clock,levels,folder,check):
    from worker.blender_actor import checksum
    targets=[(i,decompose(l['text'])) for i,l in enumerate(lines) if l.get('actor')]
    if not any(chars for _,chars in targets):return {}
    import numpy as np
    import onnxruntime as ort
    if checksum(folder/'model.onnx')!=WEIGHT_SHA or checksum(folder/'vocab.json')!=VOCAB_SHA:
        raise ValueError('한국어 발음 모델 검증에 실패했습니다.')
    vocab=json.loads((folder/'vocab.json').read_text(encoding='utf8'))
    options=ort.SessionOptions();options.intra_op_num_threads=4
    session=ort.InferenceSession(str(folder/'model.onnx'),sess_options=options,providers=['CPUExecutionProvider'])
    fps=clock['fps'];results={}
    for i,chars in targets:
        check()
        if not chars:continue
        start,end=lines[i]['start'],lines[i]['end']
        x=np.asarray(samples[round((start-1)*16000/fps):round(end*16000/fps)],dtype=np.float32)
        if len(x)<1600 or x.std()<3:continue
        x=(x-x.mean())/(x.std()+1e-6)
        # Limit transformer attention memory on long subtitle intervals.
        chunks=[]
        for j in range(0,len(x),160000):
            check()
            part=x[j:j+160000]
            if len(part)<400:break
            chunks.append(session.run(None,{'input_values':np.pad(part,(0,80))[None]})[0][0])
        logits=np.concatenate(chunks)
        peaks=align(logits,[vocab[c] for c in chars],vocab['[PAD]'])
        if peaks is not None:
            keys=track(chars,peaks,start,end,fps,levels)
            if any(k[1] not in ('A','B') for k in keys):results[i]=keys
    return results
