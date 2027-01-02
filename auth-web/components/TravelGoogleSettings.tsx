'use client'
import { useCallback, useEffect, useState, type FormEvent } from 'react'

type Provider = 'youtube'
type Source = 'manual' | 'server' | 'none'
type Settings = {
  blogId?: string
  app: Source
  project: string
  redirect: string
  revision: string
  connections: Record<Provider, boolean>
} & Record<Provider, Source>
const names = { youtube: 'YouTube', app: 'Google OAuth' }
const labels = { server: '서버 기본값', manual: '직접 입력', none: '미등록' }
const btn =
  'min-h-10 rounded-lg bg-teal-200 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-teal-100 disabled:opacity-50'
const secondary =
  'min-h-10 rounded-lg border border-slate-600 px-3 py-2 text-sm font-medium text-slate-100 hover:border-teal-300 disabled:opacity-50'
const field =
  'block w-full min-w-0 rounded-lg border border-white/20 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-400 focus:border-teal-300'
export default function TravelGoogleSettings({ headers }: { headers: Record<string, string> }) {
  const [settings, set] = useState<Settings | null>(null)
  const [busy, wait] = useState(false)
  const [message, notify] = useState({ ok: true, text: '' })
  const auth = JSON.stringify(headers)
  const api = useCallback(
    async (body: object) => {
      const response = await fetch('/api/std/travel-longform', {
        method: 'POST',
        headers: { ...JSON.parse(auth), 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw Error(result.error || '설정 요청에 실패했습니다.')
      return result
    },
    [auth],
  )
  useEffect(() => {
    let active = true
    set(null)
    api({ action: 'googleSettings' })
      .then((v) => {
        if (active) set(v)
      })
      .catch((e) => {
        if (active) notify({ ok: false, text: e.message })
      })
    return () => {
      active = false
    }
  }, [api])
  async function run(
    action: 'connect' | 'googleSave' | 'googleVerify',
    provider: Provider | 'app',
    args: Record<string, string> = {},
    form?: HTMLFormElement,
  ) {
    if (!settings || busy) return
    wait(true)
    notify({ ok: true, text: '' })
    try {
      const result = await api({ action, provider, revision: settings.revision, ...args })
      if (action === 'connect') {
        window.location.assign(result.url)
        return
      }
      if (action === 'googleSave') {
        set({ ...result, blogId: settings.blogId })
        form?.reset()
      }
      const text =
        action === 'googleVerify'
          ? args.kind === 'publish'
            ? '결심트래블 게시 권한을 확인했습니다.'
            : '결심트래블 공개 정보를 확인했습니다.'
          : args.mode === 'reset'
            ? '수동 설정을 해제했습니다.'
            : provider === 'app'
              ? '앱을 저장했습니다. YouTube 계정 연결을 완료하세요.'
              : '결심트래블 조회에 성공해 키를 저장했습니다.'
      notify({ ok: true, text: names[provider] + ' · ' + text })
    } catch (e) {
      notify({ ok: false, text: names[provider] + ' · ' + (e as Error).message })
    } finally {
      wait(false)
    }
  }
  function submit(e: FormEvent<HTMLFormElement>, p: Provider | 'app') {
    e.preventDefault()
    const form = e.currentTarget
    const values = new FormData(form)
    const args: Record<string, string> = { mode: 'save' }
    for (const k of p === 'app' ? ['clientId', 'clientSecret'] : ['apiKey']) args[k] = String(values.get(k) || '')
    void run('googleSave', p, args, form)
  }
  const p = 'youtube' as const
  const locked = settings?.connections.youtube
  return (
    <section
      className="mx-auto grid max-w-4xl gap-4 text-slate-100"
      aria-label="여행롱폼 API 설정"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">결심트래블 자동 게시</h2>
          <p className="mt-1 text-sm text-slate-300">
            영상은 YouTube API로, 블로그 글은 제작 PC의 Chrome에서 게시합니다.
          </p>
        </div>
        <a className="text-sm font-semibold text-teal-200 underline" href="/std?tab=travel_longform">
          여행롱폼으로 이동
        </a>
      </div>
      {(busy || message.text) && (
        <p
          role="status"
          className={
            'rounded-xl border p-3 text-sm ' +
            (message.ok
              ? 'border-teal-300/40 bg-teal-950 text-teal-100'
              : 'border-rose-300/50 bg-rose-950 text-rose-100')
          }
        >
          {busy ? 'Google 설정을 확인하고 있습니다.' : message.text}
        </p>
      )}
      {!settings && !message.text && <p>설정을 불러오는 중입니다.</p>}
      {settings && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <article className="min-w-0 space-y-4 rounded-2xl border border-white/15 bg-[#14212d] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">{names[p]}</h3>
                <span className={settings.connections[p] ? 'text-sm text-teal-200' : 'text-sm text-amber-200'}>
                  {settings.connections[p] ? '게시 계정 연결됨' : '게시 권한 필요'}
                </span>
              </div>
              <p className="text-sm text-slate-300">결심트래블 채널에 영상 전체 공개</p>
              <div className="flex flex-wrap gap-2">
                <button
                  className={btn}
                  type="button"
                  disabled={busy || settings.app === 'none'}
                  onClick={() => void run('connect', p)}
                >
                  {names[p]} {settings.connections[p] ? '다시 연결' : 'API 연결'}
                </button>
                <button
                  className={secondary}
                  type="button"
                  disabled={busy || !settings.connections[p]}
                  onClick={() => void run('googleVerify', p, { kind: 'publish' })}
                >
                  게시 권한 검사
                </button>
              </div>
              <div className="border-t border-white/15 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <strong>공개 조회 키 · 선택</strong>
                  <span>{labels[settings[p]]}</span>
                </div>
                <form className="mt-3 grid gap-2" autoComplete="off" onSubmit={(e) => submit(e, p)}>
                  <input
                    type="password"
                    name="apiKey"
                    autoComplete="new-password"
                    className={field}
                    maxLength={96}
                    required
                    aria-label={names[p] + ' API 키'}
                    placeholder="새 API 키 입력"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button className={secondary} disabled={busy}>
                      검사 후 저장
                    </button>
                    <button
                      type="button"
                      className={secondary}
                      disabled={busy || settings[p] === 'none'}
                      onClick={() => void run('googleVerify', p, { kind: 'public' })}
                    >
                      현재 키 검사
                    </button>
                    {settings[p] === 'manual' && (
                      <button
                        type="button"
                        disabled={busy}
                        className="text-sm underline"
                        onClick={() => void run('googleSave', p, { mode: 'reset' })}
                      >
                        수동 키 해제
                      </button>
                    )}
                  </div>
                </form>
              </div>
            </article>
            <article className="min-w-0 space-y-4 rounded-2xl border border-white/15 bg-[#14212d] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">Blogger</h3>
                <span className="text-sm text-teal-200">
                  Chrome 자동 게시 · {settings.blogId ? '켜짐' : '꺼짐'}
                </span>
              </div>
              <p className="break-all text-sm text-slate-300">gyulsimtravel.blogspot.com</p>
              <a
                className={secondary + ' inline-flex items-center'}
                href="https://www.blogger.com/blog/posts/8987526875352567547"
                target="_blank"
                rel="noreferrer"
              >
                Blogger 글 관리 열기
              </a>
              <div className="space-y-2 border-t border-white/15 pt-4 text-sm leading-6 text-slate-300">
                <p>블로그 API 키 없이 YouTube 전체 공개 후 여행 글과 영상을 함께 올립니다.</p>
                <p>
                  제작 PC에서 Codex를 실행하고 Chrome에 결심트래블 작성자 계정으로 로그인해 두세요. 자동 게시
                  설정은 여행롱폼에서 변경할 수 있습니다.
                </p>
              </div>
            </article>
          </div>
          <p className="text-sm leading-6 text-slate-300">
            API 키는 공개 채널 조회에만 사용합니다. 게시 권한 검사는 영상이나 글을 올리지 않습니다. 계정을 연결하면
            공개 대기 중인 작업이 이어집니다.
          </p>
          <details className="min-w-0 rounded-2xl border border-white/15 bg-slate-900/60 p-5">
            <summary className="cursor-pointer font-semibold">
              Google OAuth 앱 설정 · {labels[settings.app]} {settings.project && ' · ' + settings.project}
            </summary>
            <div className="mt-4 grid gap-3 text-sm">
              <p>
                기본 앱이 있으면 바로 계정을 연결할 수 있습니다. 별도 웹 앱을 사용할 때만 아래 두 값을 함께
                입력하세요.
              </p>
              <a
                className="text-teal-200 underline"
                target="_blank"
                rel="noopener noreferrer"
                href={
                  'https://console.cloud.google.com/apis/credentials' +
                  (settings.project ? '?project=' + settings.project : '')
                }
              >
                Google Cloud 사용자 인증 정보 열기
              </a>
              <p>승인된 리디렉션 URI</p>
              <code className="break-all rounded-lg bg-black/30 p-3">{settings.redirect}</code>
              {locked ? (
                <p>다른 앱으로 변경하려면 여행롱폼에서 YouTube 연결을 먼저 해제하세요.</p>
              ) : (
                <form autoComplete="off" className="grid gap-3" onSubmit={(e) => submit(e, 'app')}>
                  <label>
                    클라이언트 ID
                    <input
                      className={field}
                      name="clientId"
                      required
                      maxLength={180}
                      placeholder="…apps.googleusercontent.com"
                      autoComplete="off"
                    />
                  </label>
                  <label>
                    클라이언트 보안 비밀번호
                    <input
                      className={field}
                      type="password"
                      autoComplete="new-password"
                      required
                      maxLength={256}
                      name="clientSecret"
                      placeholder="Google OAuth 클라이언트 시크릿"
                    />
                  </label>
                  <div className="flex flex-wrap gap-3">
                    <button className={btn} disabled={busy}>
                      여행롱폼 앱 저장
                    </button>
                    {settings.app === 'manual' && (
                      <button
                        type="button"
                        className={secondary}
                        disabled={busy}
                        onClick={() => void run('googleSave', 'app', { mode: 'reset' })}
                      >
                        기본 앱으로 복원
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          </details>
        </>
      )}
    </section>
  )
}
