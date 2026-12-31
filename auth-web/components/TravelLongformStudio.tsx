'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import type { TripJob } from '@/lib/travelLongform'

const endpoint = '/api/std/travel-longform'
type Card = Omit<TripJob, 'owner' | 'token' | 'attempts'>
export default function TravelLongformStudio({ headers }: { headers: Record<string, string> }) {
  const [url, setUrl] = useState(''),
    [jobs, setJobs] = useState<Card[]>([]),
    [error, setError] = useState('')
  const [connections, setConnections] = useState({ youtube: false, blogger: false })
  const [notice, setNotice] = useState('')
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const result = q.get('travel_oauth')
    if (!result) return
    const provider = q.get('provider') === 'blogger' ? 'Blogger' : 'YouTube'
    const reasons: Record<string, string> = {
      connected: provider + ' API 연결을 확인했습니다.',
      expired: '연결 요청이 만료되었습니다. 다시 연결해 주세요.',
      changed: '계정 설정이 변경됐습니다. 다시 연결해 주세요.',
      cancelled: 'Google 연결을 취소했습니다.',
      scope: 'Google에서 필요한 게시 권한을 모두 승인해 주세요.',
      wrong_channel: '결심트래블 유튜브 채널을 선택하세요.',
      wrong_blog: '결심트래블 블로그에 글을 쓸 수 있는 Google 계정을 선택하세요.',
      blog_permission: '블로그를 확인하지 못했습니다. Blogger API 사용 설정과 글 작성 권한을 확인하세요.',
      channel_permission: '채널을 확인하지 못했습니다. YouTube Data API와 채널 권한을 확인하세요.',
    }
    setNotice(reasons[result] || 'Google 앱 설정과 게시 권한을 확인하세요.')
    q.delete('provider')
    q.delete('travel_oauth')
    history.replaceState(history.state, '', location.pathname + '?' + q.toString() + location.hash)
  }, [])
  const [canPublish, setCanPublish] = useState<boolean | null>(null)
  const [blogId, setBlogId] = useState('')
  const [blog, setBlog] = useState(true)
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
        setConnections(data.connections || { youtube: false, blogger: false })
        setBlogId(data.blogId || '')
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
    provider?: 'youtube' | 'blogger'
    action: string
    id: string
    file?: string
    url?: string
    rights?: boolean
    blogId?: string
    previous?: string
    enabled?: boolean
    autoPublish?: boolean
  }) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const data = await api(body)
      if (body.action === 'connect') {
        window.location.assign(data.url)
        return
      }
      if (body.file === 'travel.mp4') setPreview({ id: body.id, url: data.url })
      else if (body.file) window.location.assign(data.url)
      else {
        if (body.action === 'blogger') {
          setBlogId(data.blogId)
          setBlog(true)
        }
        if (body.action === 'start') {
          setUrl('')
          setPublish(true)
          setBlog(true)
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
              blogId: canPublish && publish && blog ? blogId : '',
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
        {canPublish && blogId && (
          <label className="flex items-center gap-2 text-sm font-bold text-teal-100">
            <input
              type="checkbox"
              checked={publish && blog}
              disabled={busy || active || !publish}
              onChange={(e) => setBlog(e.target.checked)}
            />
            유튜브 공개 후 결심트래블 블로그에 여행 글과 영상 함께 게시
          </label>
        )}
        <p className="text-xs leading-5 text-slate-400">
          제작을 누르면 숙소 사진 사용 권한이 있음을 확인하고 검색 및 유료 음성 생성을 시작합니다. 여행지 자료가
          부족하면 중지합니다.{' '}
          {canPublish && publish
            ? '공개 사용 권한이 있는 자료만 사용하세요. API 연결 전에는 파일을 저장하고 연결 후 게시합니다.'
            : '완성 파일만 저장합니다.'}
        </p>
      </form>
      {canPublish && (
        <section className="space-y-3 rounded-xl border border-teal-400/25 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">결심트래블 자동 게시 · Google API</h2>
            <a className="text-sm text-teal-200 underline" href="/std?tab=settings&settings_tab=travel_google">
              API 설정 및 연결 검사
            </a>
          </div>
          <p className="text-sm text-slate-300">
            유튜브는 결심트래블 채널을, Blogger는 해당 블로그의 작성자 계정을 선택하세요. 연결 후에는 브라우저를
            닫아도 게시됩니다.
          </p>
          {notice && (
            <p role="status" className="text-sm text-teal-100">
              {notice}
            </p>
          )}
          {(['youtube', 'blogger'] as const).map((provider) => {
            const name = provider === 'youtube' ? 'YouTube' : 'Blogger'
            return (
              <div key={provider} className="flex flex-wrap items-center gap-3">
                <span className="grow text-sm">
                  {name} · {connections[provider] ? 'API 연결됨' : '최초 승인 필요'}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void act({ action: 'connect', id: '', provider })}
                  className="rounded-lg bg-teal-200 px-3 py-2 text-sm font-bold text-slate-950"
                >
                  {name} {connections[provider] ? '다시 연결' : 'API 연결'}
                </button>
                {connections[provider] && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={name + ' API 연결 해제'}
                    onClick={() => void act({ action: 'disconnect', id: '', provider })}
                    className="text-sm underline"
                  >
                    연결 해제
                  </button>
                )}
              </div>
            )
          })}
          <p className="text-xs text-slate-400">
            연결 해제는 에어스튜디오 여행롱폼의 API 사용을 중지합니다. 대기 중인 게시물은 재연결 후 이어집니다.
          </p>
        </section>
      )}
      {canPublish && (
        <details className="rounded-xl border border-white/15 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-teal-100">
            결심트래블 블로그 자동 게시 · {blogId ? '켜짐' : '꺼짐'}
          </summary>
          <div className="mt-3 space-y-3 text-sm">
            <p>
              여행 코스와 촬영 팁, 숙소 정보에 유튜브 영상과 장면별 바로가기를 넣습니다. 유튜브의 전체 공개를
              확인한 뒤 Blogger API로 게시합니다.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <a className="underline" target="_blank" rel="noreferrer" href="https://gyulsimtravel.blogspot.com/">
                블로그 보기
              </a>
              {blogId && (
                <a
                  className="underline"
                  target="_blank"
                  rel="noreferrer"
                  href={'https://www.blogger.com/blog/posts/' + blogId}
                >
                  글 관리
                </a>
              )}
              <button
                type="button"
                className="rounded-lg border border-teal-200/40 px-3 py-2 text-teal-100"
                disabled={busy}
                onClick={() => void act({ action: 'blogger', id: '', enabled: !blogId, previous: blogId })}
              >
                {blogId ? '블로그 게시 끄기' : '블로그 게시 켜기'}
              </button>
            </div>
          </div>
        </details>
      )}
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
              ) : !connections.youtube && ['queued', 'sending'].includes(j.delivery.status) ? (
                'YouTube API 연결 대기'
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
          {j.blog && !j.error && (
            <p className="text-sm text-teal-100">
              Google Blogger ·{' '}
              {j.blog.status === 'public' && j.blog.url ? (
                <a className="underline" target="_blank" rel="noreferrer" href={j.blog.url}>
                  공개 완료 · 여행 글 보기
                </a>
              ) : !connections.blogger && ['waiting', 'ready', 'writing'].includes(j.blog.status) ? (
                'Blogger API 연결 대기'
              ) : j.delivery && ['blocked', 'review'].includes(j.delivery.status) ? (
                '유튜브 공개 확인 전까지 보류'
              ) : (
                {
                  waiting: '유튜브 공개 후 여행 글 작성 예정',
                  writing: '여행 글 작성 중',
                  ready: '여행 글 게시 대기',
                  sending: '게시 확인 중',
                  review: '중복 방지를 위해 게시 결과 확인 필요',
                  blocked: '글 작성 또는 블로그 연결 확인 필요',
                  public: '공개 확인 중',
                }[j.blog.status]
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
