import { useEffect, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import QRCode from 'qrcode'
import { Monitor } from 'lucide-react'
import { setFullDesktop, useFullDesktop, useIsWideScreen } from '@/lib/useIsDesktop'

/**
 * On desktop-sized windows, yuso renders its mobile app inside a phone frame,
 * with a side panel pitching the app and a QR code to continue on a real phone.
 * Everything inside the frame is fully usable (wallet connect, trading, reels).
 */
export default function PhoneFrame({ children }: { children: ReactNode }) {
  const wide = useIsWideScreen()
  const full = useFullDesktop()
  if (!wide || full) return <>{children}</>
  return (
    <div className="pf-page">
      <SidePanel />
      <div className="pf-device">
        <div className="pf-screen">{children}</div>
      </div>
    </div>
  )
}

function SidePanel() {
  const { pathname, search } = useLocation()
  const [qr, setQr] = useState<string | null>(null)
  const url = `${window.location.origin}${pathname}${search}`

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(url, {
      width: 360,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#060607', light: '#FFFFFF' },
    })
      .then((d) => { if (!cancelled) setQr(d) })
      .catch(() => { if (!cancelled) setQr(null) })
    return () => { cancelled = true }
  }, [url])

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

      <div className="pf-qr-row">
        <div className="pf-qr">
          {qr ? <img src={qr} alt="QR code to open yuso on your phone" /> : <div className="pf-qr-ph" />}
        </div>
        <div>
          <div className="pf-qr-title">Built for your phone</div>
          <div className="pf-qr-sub">Scan to open this page on mobile. Or use it right here.</div>
        </div>
      </div>

      <button type="button" className="pf-desktop-btn" onClick={() => setFullDesktop(true)}>
        <Monitor size={16} /> Open full desktop terminal
      </button>
    </aside>
  )
}
