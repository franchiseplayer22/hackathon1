import { useEffect, useState } from 'react'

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

export function useIsDesktop(): boolean {
  return useMediaQuery(DESKTOP_QUERY)
}

export function useIsCompactSidebar(): boolean {
  return useMediaQuery(COMPACT_SIDEBAR_QUERY)
}
