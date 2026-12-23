"""Numeric screen dates; the approved pronunciation and recording stay untouched."""
import re,datetime
K='영공일이삼사오육칠팔구십백천'
def number(text):
    digits={'영':0,'공':0,'일':1,'이':2,'삼':3,'사':4,'오':5,'육':6,'칠':7,'팔':8,'구':9};units={'십':10,'백':100,'천':1000};total=0;n=0
    for c in text:
        if c in digits:n=digits[c]
        elif c in units:total+=(n or 1)*units[c];n=0
        else:raise ValueError('Not a Korean numeral')
    return total+n
ONES=['','하나','둘','셋','넷','다섯','여섯','일곱','여덟','아홉']
TENS=['','열','스물','서른','마흔','쉰','예순','일흔','여든','아흔']
NATIVE={TENS[t]+ONES[o]:10*t+o for t in range(10) for o in range(10) if t or o}
NATIVE.update({'한':1,'두':2,'세':3,'네':4,'스무':20,'열한':11,'열두':12,'열세':13,'열네':14})
def spoken_number(text):
    for suffix,n in sorted(NATIVE.items(),key=lambda item:-len(item[0])):
        if text.endswith(suffix):
            prefix=text[:-len(suffix)]
            if not prefix:return n
            if prefix.endswith(('백','천')):return number(prefix)+n
    return number(text)
def sino(n):
    if not 0<n<10000:raise ValueError('Unsupported metric reading')
    digits='영일이삼사오육칠팔구';parts=[]
    for unit,label in [(1000,'천'),(100,'백'),(10,'십')]:
        q,n=divmod(n,unit)
        if q:parts.append(('' if q==1 else digits[q])+label)
    if n:parts.append(digits[n])
    return ''.join(parts)
def reading_text(text):
    def metric(m):
        try:return sino(spoken_number(m[1]))+' '+m[2]
        except ValueError:return m[0]
    return re.sub(r'(?<![가-힣])([가-힣]{1,16})\s*(미터|셀|톤|노트)(?=$|[\s,.!?·]|입니|입니까|로|를|가|의|는|에|이|은|을|과|와|다)',metric,text)
def screen_text(text):
    def month_number(value):return {'유':6,'시':10}.get(value) or number(value)
    def date(m):
        y=number(m[1]) if m[1] else None;month=month_number(m[2]);day=number(m[3])
        try:datetime.date(y or 2000,month,day)
        except ValueError:return m[0]
        if y is not None and not 1000<=y<=9999:return m[0]
        return (str(y)+'년 ' if y else '')+str(month)+'월 '+str(day)+'일'
    text=re.sub(r'(?<![가-힣])(?:(['+K+r']+)년\s*)?(['+K+r']+|유|시)월\s*(['+K+r']+)일',date,text)
    def year(m):
        n=number(m[1]);return str(n)+'년' if 1000<=n<=9999 else m[0]
    text=re.sub(r'(?<![가-힣])(['+K+r']+)년',year,text)
    # Spoken spacing such as '일 년여의' is one duration on screen.
    text=re.sub(r'(?<![가-힣])(['+K+r']+)\s*년여(?=$|[\s,.!?·]|의|를|가|는|에|간)',lambda m:str(number(m[1]))+'년여',text)
    def month(m):
        n=month_number(m[1]);return str(n)+'월' if 1<=n<=12 else m[0]
    text=re.sub(r'(?<![가-힣])(['+K+r']+|유|시)월(?!\s*['+K+r']+일)(?=$|[\s,.!?·]|에|로|부터|까지|은|의|을|과|이|말|초|중)',month,text)
    def measure(m):
        if m[2]=='개' and m[1] in '영공일이삼사오육칠팔구':return m[0]
        try:n=spoken_number(m[1])
        except ValueError:return m[0]
        return str(n)+('m' if m[2]=='미터' else m[2])
    text=re.sub(r'(?<![가-힣])([가-힣]{1,16})\s*(미터|셀|개|톤|노트)(?=$|[\s,.!?·]|입니|입니까|로|를|가|의|는|에|이|은|을|과|와|다)',measure,text)
    digits={'영':'0','공':'0','일':'1','이':'2','삼':'3','사':'4','오':'5','육':'6','칠':'7','팔':'8','구':'9'}
    return re.sub(r'(?<![가-힣])([공영][공영일이삼사오육칠팔구]{1,4})형',lambda m:''.join(digits[c] for c in m[1])+'형',text)
