// MARK: - Forum models (ported from ForumModels.swift + MarketModels.swift)

export interface MarketSubmarketRef {
  id: string
  slug: string
  label: string
  probability: number
  yesTokenId?: string
  noTokenId?: string
  negRisk?: boolean
}

export interface MarketRef {
  id: string
  slug: string
  question: string
  outcomes: string[]
  leadingProbability?: number
  imageUrl?: string
  isMulti: boolean
  resolvedOutcome?: string
  displayQuestion?: string
  category?: string
  volume?: number
  submarkets?: MarketSubmarketRef[]
  endDate?: string
}

export interface TopReply {
  postNo: number
  posterId: string
  body: string
}

export interface Post {
  no: number
  threadSlug: string
  posterId: string
  earlyCount?: number
  createdAt: Date | string
  editedAt?: Date | string
  body: string
  imageUrl?: string
  replyCount: number
  repostCount: number
  platinum?: boolean
  hasPosition?: boolean
  platAwardedAt?: Date | string
  marketResolvedAt?: Date | string
  upvotes?: number
  downvotes?: number
  pnl?: number
  calledAt?: number
  calledShares?: number
  calledSide?: string
  aged?: boolean
  replyTo?: number        // parent post number if this is a reply
  audience?: 'everyone' | 'board'
  showOnProfile?: boolean
  market?: MarketRef
  topReply?: TopReply
  jupPosition?: {
    coin: string
    side: 'long' | 'short'
    leverage: number
    entryPx: number
    sz: number
    pnl: number
    isOpen: boolean
    closedPx?: number
    liqPx?: number
  }
}

export type ThreadStatus = 'live' | 'settled' | 'archived'

export interface ForumThread {
  id: string
  slug: string
  title: string
  status: ThreadStatus
  featuredMarketSlug?: string
}

// MARK: - Notification models

export type NotifKind =
  | { type: 'reply';    post: Post; threadTitle: string }
  | { type: 'mention';  post: Post; threadTitle: string }
  | { type: 'resolved'; market: string; outcome: string; pnl: number }
  | { type: 'repost';   post: Post }
  | { type: 'thesis';   theirPost: Post; yourPost: Post; threadTitle: string }

export interface AppNotif {
  id: number
  kind: NotifKind
  triggererId: string
  time: string
  isRead: boolean
}
