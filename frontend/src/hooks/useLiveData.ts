import { useEffect, useRef, useState } from 'react'
import api from '@/api/client'

export type LiveStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

interface UseLiveDataOptions {
  enabled: boolean
  reportId: number | null
  /** The data of the report changed: report-update, widget-update or manual-refresh */
  onUpdate: (type: string) => void
}

const UPDATES = new Set(['report-update', 'widget-update', 'manual-refresh'])
const RETRY_MS = 3000
const MAX_RETRY_MS = 30_000
// After this many failures in a row the person reconnects by hand
const MAX_FAILURES = 10
// The server sends a heartbeat every 25 s: a longer silence is a dead connection
const SILENCE_MS = 70_000
// A stream that ends sooner than this did not work
const SHORT_LIFE_MS = 5000
// A background tab keeps the connection for this long
const HIDDEN_MS = 60_000

class LiveError extends Error {
  constructor(readonly status: number) { super(`Live updates: ${status}`) }
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, ms)
  signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
})

function open(reportId: number, signal: AbortSignal): Promise<Response> {
  // fetch instead of EventSource, which cannot send the Authorization header
  return fetch(`${import.meta.env.VITE_API_BASE_URL || '/api'}/live/subscribe?reportId=${reportId}`, {
    // Without this type the browser holds the first event back until the next one
    headers: { Accept: 'text/event-stream', Authorization: `Bearer ${localStorage.getItem('accessToken')}` },
    signal,
  })
}

/** Reads one stream until it ends; an event is complete at its empty line, wherever the network cut it */
async function listen(reportId: number, outer: AbortSignal, onOpen: () => void, onEvent: (type: string) => void) {
  const silent = new AbortController()
  const signal = AbortSignal.any([outer, silent.signal])
  let timer: ReturnType<typeof setTimeout> | undefined
  const alive = () => {
    clearTimeout(timer)
    timer = setTimeout(() => silent.abort(new LiveError(0)), SILENCE_MS)
  }
  try {
    alive()
    let response = await open(reportId, signal)
    if (response.status === 401) {
      // Any request of the API client renews an expired access token
      await api.get('/auth/me')
      response = await open(reportId, signal)
    }
    if (!response.ok || !response.body) throw new LiveError(response.status)
    onOpen()

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let type = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      alive()
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r\n|\n|\r(?!$)/)
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        if (line.startsWith('event:')) type = line.slice(6).trim()
        else if (line === '' && type) { onEvent(type); type = '' }
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Live updates of a report over SSE; the connection is restored after a failure and rests in a background tab */
export function useLiveData({ enabled, reportId, onUpdate }: UseLiveDataOptions) {
  const [status, setStatus] = useState<LiveStatus>('disconnected')
  const [lastUpdate, setLastUpdate] = useState<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [resting, setResting] = useState(false)
  const missed = useRef(false)
  const onUpdateRef = useRef(onUpdate)
  useEffect(() => { onUpdateRef.current = onUpdate })

  const active = enabled && !!reportId

  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const onVisibility = () => {
      clearTimeout(timer)
      if (document.hidden) {
        timer = setTimeout(() => { missed.current = true; setResting(true) }, HIDDEN_MS)
        return
      }
      setResting(false)
      if (missed.current) {
        missed.current = false
        onUpdateRef.current('report-update')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      missed.current = false
      setResting(false)
    }
  }, [active])

  useEffect(() => {
    if (!active || !reportId || resting) { setStatus('disconnected'); return }
    const controller = new AbortController()
    const { signal } = controller

    const onEvent = (type: string) => {
      if (!UPDATES.has(type)) return
      setLastUpdate(Date.now())
      if (document.hidden) missed.current = true
      else onUpdateRef.current(type)
    }
    const run = async () => {
      let failures = 0
      setStatus('connecting')
      while (!signal.aborted) {
        let openedAt = 0
        try {
          await listen(reportId, signal, () => { openedAt = Date.now(); setStatus('connected') }, onEvent)
          // The server ends every stream after half an hour: connecting again is not a failure
          if (Date.now() - openedAt > SHORT_LIFE_MS) { failures = 0; await wait(500, signal); continue }
        } catch (err) {
          if (signal.aborted) return
          if (openedAt > 0 && Date.now() - openedAt > SHORT_LIFE_MS) failures = 0
          if (err instanceof LiveError && (err.status === 403 || err.status === 404)) { setStatus('error'); return }
        }
        failures++
        setStatus('error')
        if (failures >= MAX_FAILURES) return
        await wait(Math.min(RETRY_MS * 1.5 ** (failures - 1), MAX_RETRY_MS), signal)
      }
    }
    void run()
    return () => controller.abort()
  }, [active, reportId, resting, attempt])

  return { status, lastUpdate, reconnect: () => setAttempt(a => a + 1) }
}
