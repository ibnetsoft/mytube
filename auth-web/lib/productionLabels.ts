export const names:Record<string,string> = {
    'ko-drama':'한국 반전극', 'ja-drama':'일본 반전극', history:'his토리 · 한국사',
    'x-story':'무협웹툰 · 일상 쇼츠', amazon:'JIN · 미국 쇼핑', defense:'하루뉴스 · 국방', travel:'결심트래블 · 제주'
}
export const labels = {
    registered:'등록 완료', working:'제작 중', waiting:'시작 대기', due:'시작 확인 중', off:'꺼짐',
    verify:'업로드 대조', retry:'복구 대기', access:'채널 권한 필요', review:'확인 필요',
    unknown:'연결 확인', external:'별도 예약', record:'기록 있음'
}
export type Phase = keyof typeof labels
export type Entry = {id:string, day:string, start:string, starts?:string[], publish:string|null, status:Phase,
    previous?:string|null, ready?:string[], until?:number|null, external?:boolean}
export type Cleanup = {scanned:number,eligible:number,removed:number,count:number,skipped:number,partial:boolean}
export type DriveStatus = {
    state:'idle'|'deferred'|'off'|'unverified',revision:number,low:number,critical:number,days:number,
    volumes:{letter:string,free:number,total:number}[],last:Cleanup|null,history:Cleanup[]
}
export type UploadCleanup = {
    state:'idle'|'deferred'|'off'|'unverified',revision:number,waiting:number,
    history:{at:number,count:number,removed:number}[]
}
export type Snapshot = {uploads?:UploadCleanup,drive?:DriveStatus,at:number,free:number,minimum:number,items:Entry[]}
