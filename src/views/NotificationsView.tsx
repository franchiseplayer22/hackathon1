import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { C } from '@/constants/tokens'
import { useAuthStore } from '@/stores/useAuthStore'
import { fetchNotifications } from '@/lib/notifications'
import type { AppNotif } from '@/constants/models'

function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const m = Math.floor(ms / 60000)
  if (m < 1) return 'now'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h`
  return `${Math.floor(h / 24)}d`
}

function NotifRow({ notif, onClick }: { notif: AppNotif; onClick: () => void }) {
  const { kind } = notif

  let title = ''
  let body = ''
  let dotColor = '#8E8E93'

  if (kind.type === 'reply') {
    title = `@${kind.post.posterId} replied`
    body = kind.post.body?.slice(0, 80) ?? ''
    dotColor = '#91B4D4'
  } else if (kind.type === 'mention') {
    title = `@${kind.post.posterId} mentioned you`
    body = kind.post.body?.slice(0, 80) ?? ''
    dotColor = '#91B4D4'
  } else if (kind.type === 'resolved') {
    title = `Market resolved: ${kind.outcome}`
    body = kind.market
    dotColor = kind.pnl >= 0 ? '#00C805' : '#EB2E2B'
  } else if (kind.type === 'repost') {
    title = `@${kind.post.posterId} reposted your post`
    body = kind.post.body?.slice(0, 80) ?? ''
    dotColor = '#A2BE5A'
  } else if (kind.type === 'thesis') {
    title = `@${kind.theirPost.posterId} replied to your thesis`
    body = kind.theirPost.body?.slice(0, 80) ?? ''
    dotColor = '#B08EF5'
  }

  return (
    <button
      onClick={onClick}
      className="pressable"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 12,
        padding: '12px 16px',
        background: notif.isRead ? 'transparent' : 'rgba(255,255,255,0.03)',
        width: '100%',
        border: 'none',
        borderBottom: `1px solid ${C.divider}`,
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <div style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: notif.isRead ? 'transparent' : dotColor, marginTop: 6, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
          <span style={{ fontSize: 13.5, color: '#fff', fontWeight: 500 }}>{title}</span>
          <span style={{ fontSize: 12, color: C.secondary, flexShrink: 0, marginLeft: 8 }}>{relativeTime(notif.time)}</span>
        </div>
        {body && <div style={{ fontSize: 13, color: C.secondary }} className="line-clamp-2">{body}</div>}
      </div>
    </button>
  )
}

export default function NotificationsView() {
  const navigate = useNavigate()
  const username = useAuthStore((s) => s.username)
  const [notifs, setNotifs] = useState<AppNotif[]>([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!username) return
    setLoading(true)
    fetchNotifications(username)
      .then(setNotifs)
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [username])

  function handleNotifTap(notif: AppNotif) {
    const { kind } = notif
    if (kind.type === 'reply' || kind.type === 'mention' || kind.type === 'repost') {
      navigate(`/post/${kind.post.no}`)
    } else if (kind.type === 'thesis') {
      navigate(`/post/${kind.theirPost.no}`)
    }
  }

  return (
    <div style={{ minHeight: '100%', backgroundColor: C.screen }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: C.header, paddingTop: 'var(--safe-top)', borderBottom: `1px solid ${C.divider}` }}>
        <div style={{ padding: '12px 16px' }}>
          <span style={{ fontSize: 17, fontWeight: 700, color: '#fff' }}>Notifications</span>
        </div>
      </div>

      {!username ? (
        <div style={{ padding: 40, textAlign: 'center' }}>
          <div style={{ color: C.secondary, fontSize: 14, marginBottom: 16 }}>Sign in to see notifications</div>
          <button onClick={() => navigate('/login')} style={{ background: '#fff', border: 'none', borderRadius: 20, padding: '10px 24px', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Sign in</button>
        </div>
      ) : loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 40 }}>
          <div className="spin" style={{ width: 24, height: 24, border: `2px solid ${C.divider}`, borderTopColor: '#fff', borderRadius: '50%' }} />
        </div>
      ) : notifs.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: C.secondary, fontSize: 14 }}>No notifications yet.</div>
      ) : (
        <div>
          {notifs.map((n) => (
            <NotifRow key={n.id} notif={n} onClick={() => handleNotifTap(n)} />
          ))}
        </div>
      )}
    </div>
  )
}
