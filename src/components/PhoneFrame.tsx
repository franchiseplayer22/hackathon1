import type { ReactNode } from 'react'
import { useFullDesktop, useIsWideScreen } from '@/lib/useIsDesktop'
import WaveLines from '@/components/WaveLines'

/**
 * On desktop-sized windows, yuso renders its mobile app inside a phone frame,
 * next to a short side panel pitching the app.
 * Everything inside the frame is fully usable (wallet connect, trading, reels).
 */
export default function PhoneFrame({ children }: { children: ReactNode }) {
  const wide = useIsWideScreen()
  const full = useFullDesktop()
  if (!wide || full) return <>{children}</>
  return (
    <div className="pf-page">
      <WaveLines />
      <SidePanel />
      <div className="pf-device">
        <div className="pf-screen">{children}</div>
      </div>
    </div>
  )
}

function SidePanel() {
  return (
    <aside className="pf-side">
      <div className="pf-brand">yuso</div>
      <h1 className="pf-headline">
        Your feed,<br />with live odds.
      </h1>
      <p className="pf-sub">
        Scroll clips and posts, see the live market on each one, and trade it in one tap.
        Jupiter Perps &amp; Prediction markets on Solana.
      </p>
    </aside>
  )
}
