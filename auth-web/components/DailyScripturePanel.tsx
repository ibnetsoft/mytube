'use client'
import DailyFortunePanel from './DailyFortunePanel'
export default function DailyScripturePanel({headers}:{headers:Record<string,string>}){return <div className="space-y-5"><p className="rounded-xl border border-amber-300/20 p-4 text-sm text-slate-300">시편과 잠언의 영어 말씀 원문 한 구절을 매일 다르게 표시합니다. World English Bible 공개 도메인 번역 · 30초 세로 영상 · 새 잔잔한 찬양풍 피아노 연주 18% · 내레이션 없음. 예약은 매일 오후 8시(한국 시간), @ksocks-d3z 공개 게시입니다.</p><DailyFortunePanel headers={headers} scripture/></div>}
