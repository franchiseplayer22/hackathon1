import { useEffect, useState, useSyncExternalStore } from 'react'

export const DESKTOP_QUERY = '(min-width: 768px)'
export const COMPACT_SIDEBAR_QUERY = '(max-width: 1279px)'

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(query).matches,
  )

  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setMatches(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [query])

  return matches
}

/* ── View mode: on wide screens yuso shows the mobile app inside a phone frame by default.
   Visitors can opt into the full desktop terminal (persisted), or force it with ?desktop=1. ── */
const FULL_DESKTOP_KEY = 'yuso:full-desktop'
const listeners = new Set<() => void>()

function readInitialFullDesktop(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const param = new URLSearchParams(window.location.search).get('desktop')
    if (param === '1') return true
    if (param === '0') return false
    return window.localStorage.getItem(FULL_DESKTOP_KEY) === '1'
  } catch {
    return false
  }
}

let fullDesktop = readInitialFullDesktop()

export function setFullDesktop(value: boolean) {
  fullDesktop = value
  try { window.localStorage.setItem(FULL_DESKTOP_KEY, value ? '1' : '0') } catch { /* private mode */ }
  listeners.forEach((l) => l())
}

function subscribeFullDesktop(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useFullDesktop(): boolean {
  return useSyncExternalStore(subscribeFullDesktop, () => fullDesktop, () => false)
}

/** True when the browser window is desktop-sized, regardless of view mode. */
export function useIsWideScreen(): boolean {
  return useMediaQuery(DESKTOP_QUERY)
}

/** True when the desktop layout should render: a wide window AND the visitor chose the full desktop terminal.
 *  Inside the phone frame this is false, so every view renders its mobile layout. */
export function useIsDesktop(): boolean {
  const wide = useIsWideScreen()
  const full = useFullDesktop()
  return wide && full
}

export function useIsCompactSidebar(): boolean {
  return useMediaQuery(COMPACT_SIDEBAR_QUERY)
}
