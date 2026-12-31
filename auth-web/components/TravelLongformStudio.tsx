'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import type { TripJob } from '@/lib/travelLongform'

const endpoint = '/api/std/travel-longform'
type Card = Omit<TripJob, 'owner' | 'token' | 'attempts'>
export default function TravelLongformStudio({ headers }: { headers: Record<string, string> }) {
  const [url, setUrl] = useState(''),
    [jobs, setJobs] = useState<Card[]>([]),
    [error, setError] = useState('')
  const [canPublish, setCanPublish] = useState<boolean | null>(null)
  const [publish, setPublish] = useState(true)
  const [busy, setBusy] = useState(false),
    [preview, setPreview] = useState({ id: '', url: '' })
  const last = useRef(0),
    auth = JSON.stringify(headers)
  const api = useCallback(
    async (body?: object) => {
      const res = await fetch(endpoint, {
        method: body ? 'POST' : 'GET',
        headers: { ...JSON.parse(auth), 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error || '로그인 상태를 확인하세요.')
      return data
    },
    [auth],
  )
  const refresh = useCallback(async () => {
    const n = ++last.current
    try {
      const data = await api()
      if (n === last.current) {
        setJobs(data.items)
        setCanPublish(data.canPublish === true)
      }
    } catch (e) {
      if (n === last.current) setError((e as Error).message)
    }
  }, [api])
  const active = jobs.some((j) => !j.complete)
  useEffect(() => {
    void refresh()
    const t = setInterval(refresh, active ? 12000 : 60000)
    return () => {
      clearInterval(t)
      last.current++
    }
  }, [refresh, active])
  async function act(body: {
    action: string
    id: string
    file?: string
    url?: string
    rights?: boolean
    autoPublish?: boolean
  }) {
    setBusy(true)
    setError('')
    try {
      const data = await api(body)
      if (body.file === 'travel.mp4') setPreview({ id: body.id, url: data.url })
      else if (body.file) window.location.assign(data.url)
      else {
        if (body.action === 'start') {
          setUrl('')
          setPublish(true)
        }
        await refresh()
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-6">
      <form
        className="space-y-4 rounded-2xl border border-teal-400/25 bg-[#142a30] p-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !active && canPublish !== null)
            void act({
              action: 'start',
              id: crypto.randomUUID(),
              url,
              rights: true,
              autoPublish: canPublish && publish,
            })
        }}
      >
        <label className="block font-bold" htmlFor="trip-url">
          숙소 상세 URL
        </label>
        <div className="flex flex-wrap gap-3">
          <input
            type="url"
            id="trip-url"
            required
            maxLength={2048}
            placeholder="여기어때 또는 마이리얼트립 숙소 주소"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            className="min-w-0 flex-1 basis-72 rounded-lg border border-white/20 bg-black/30 px-3 py-3"
          />
          <button
            disabled={canPublish === null || active || busy || !url.trim()}
            className="rounded-lg bg-teal-300 px-5 py-3 font-bold text-slate-950 disabled:opacity-50"
          >
            {active ? '제작 진행 중' : canPublish && publish ? '제작 후 자동 공개' : '여행롱폼 자동 제작'}
          </button>
        </div>
        <p className="text-sm text-teal-100">
          주변 명소 조사 → 하루 코스와 대본 → 여행지 실사와 동선 지도 → 숙소 소개
        </p>
        <p className="text-sm text-slate-300">
          약 4분 · 가로 16:9 · 한국어 여성 AI 내레이션 · 자막과 배경음악 · MP4 저장
        </p>
        {canPublish && (
          <label className="flex items-center gap-2 text-sm font-bold text-teal-100">
            <input
              type="checkbox"
              checked={publish}
              disabled={busy || active}
              onChange={(e) => setPublish(e.target.checked)}
            />
            완성 후 결심트래블 유튜브 채널에 자동으로 전체 공개
          </label>
        )}
        <p className="text-xs leading-5 text-slate-400">
          제작을 누르면 숙소 사진 사용 권한이 있음을 확인하고 검색 및 유료 음성 생성을 시작합니다. 여행지 자료가
          부족하면 중지합니다.{' '}
          {canPublish && publish
            ? '공개 사용 권한이 있는 자료만 사용하세요. 제작 PC에서 채널을 확인한 뒤 게시합니다.'
            : '완성 파일만 저장합니다.'}
        </p>
      </form>
      {error && (
        <p role="alert" className="text-rose-300">
          {error}
        </p>
      )}
      <div className="flex justify-between">
        <h2 className="font-bold">내 여행롱폼</h2>
        <button type="button" onClick={() => void refresh()} className="text-sm text-teal-200">
          새로고침
        </button>
      </div>
      {jobs.map((j) => (
        <article key={j.id} className="space-y-3 rounded-xl border border-white/10 p-4">
          <p className="text-sm text-gray-400">
            {new Date(j.created).toLocaleString('ko-KR')} · {j.url}
          </p>
          <p role="status" className="text-teal-200">
            {j.stage} {j.duration ? Math.round(j.duration) + '초' : ''}
          </p>
          {j.autoPublish && !j.complete && <p>완성 후 결심트래블에 전체 공개 예정</p>}
          {j.delivery && (
            <p className="text-sm text-teal-100">
              결심트래블 ·{' '}
              {j.delivery.status === 'public' && j.delivery.videoId ? (
                <a
                  className="underline"
                  href={'https://youtu.be/' + j.delivery.videoId}
                  target="_blank"
                  rel="noreferrer"
                >
                  전체 공개 완료 · 유튜브에서 보기
                </a>
              ) : j.delivery.status === 'queued' ? (
                '공개 업로드 대기'
              ) : j.delivery.status === 'sending' ? (
                '업로드 및 공개 확인 중'
              ) : j.delivery.status === 'review' ? (
                '공개 여부 확인 필요 · 중복 업로드 보류'
              ) : (
                '자동 게시 중지 · 파일과 채널 연결을 확인하세요.'
              )}
            </p>
          )}
          {j.stops && <p>{j.stops.join(' → ')}</p>}
          {j.error ? (
            <p className="text-amber-200">{j.error}</p>
          ) : j.complete ? (
            <div className="flex flex-wrap gap-4">
              {(['travel.mp4', 'travel.srt', 'sources.txt'] as const).map((file, i) => (
                <button
                  className="text-teal-200 underline"
                  key={file}
                  type="button"
                  disabled={busy}
                  onClick={() => void act({ action: 'link', id: j.id, file })}
                >
                  {['완성 영상 보기', '자막', '출처와 여행 정보'][i]}
                </button>
              ))}
              {preview.id === j.id && (
                <>
                  <video src={preview.url} controls className="w-full rounded-xl" />
                  <a href={preview.url} target="_blank" rel="noreferrer">
                    MP4 열기 및 저장
                  </a>
                </>
              )}
            </div>
          ) : (
            <button type="button" disabled={busy} onClick={() => void act({ action: 'cancel', id: j.id })}>
              제작 취소
            </button>
          )}
        </article>
      ))}
    </div>
  )
}
