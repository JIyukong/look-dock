export type Role = 'owner' | 'sales' | 'operator'
export type CustomerStatus = 'pending' | 'approved' | 'rejected' | 'banned'
export type ProductStatus = 'on_sale' | 'presale' | 'sold_out'
export type FollowupStatus = 'to_contact' | 'contacted' | 'confirmed' | 'offline_closed' | 'closed'
export type DateValue = string | number | null

export interface PageResult<T> {
  list: T[]
  hasMore: boolean
  page: number
  pageSize: number
}

export interface Admin {
  _id: string
  name: string
  role: Role
  status: 'active' | 'disabled'
  lastLoginAt?: DateValue
  createdAt?: DateValue
  updatedAt?: DateValue
  version: number
}

export interface Customer {
  _id: string
  status: CustomerStatus
  phoneMasked: string
  phoneVerified?: boolean
  avatarFileID?: string
  avatarUrl?: string
  approvalType?: string
  reviewedAt?: DateValue
  reviewedBy?: string
  statusChangedAt?: DateValue
  createdAt?: DateValue
  updatedAt?: DateValue
  version: number
}

export interface CustomerInquirySummary {
  wishListId: string
  itemCount: number
  totalQty: number
  lastUpdatedAt?: DateValue
  lastSharedAt?: DateValue
}

export interface Product {
  _id: string
  sku: string
  name: string
  brand: 'welover' | 'apecta'
  category: string
  categoryName?: string
  year?: number | null
  season?: string
  cover?: string
  coverUrl?: string
  images?: string[]
  imageUrls?: string[]
  status: ProductStatus
  visible: boolean
  priceFen: number
  minOrder: number
  stock: number
  incoming: number
  eta?: string
  launchDate?: string
  colors?: string[]
  sizes?: string[]
  material?: string
  sellingPoint?: string
  afterSales?: string
  ranks?: Record<'d7' | 'd15' | 'd30', number | undefined>
  rankWindowEnd?: string
  stockSource?: 'manual' | 'etl'
  stockUpdatedAt?: DateValue
  rankUpdatedAt?: DateValue
  priceUpdatedAt?: DateValue
  createdAt?: DateValue
  updatedAt?: DateValue
  version: number
}

export interface CustomerProductPreview {
  sku?: string
  priceFen?: number
  stock?: number
  incoming?: number
  eta?: string
  stockLevel?: 'empty' | 'tight' | 'enough'
  newTagText?: string
  rankList?: Array<{ period: string; days: number; rank: number; text: string }>
  viewerApproved: boolean
}

export interface Followup {
  _id?: string
  status: FollowupStatus
  nextFollowUpAt?: DateValue
  version: number
  updatedAt?: DateValue
  updatedBy?: string
}

export interface Inquiry {
  _id: string
  customerId?: string
  phoneMasked: string
  itemCount: number
  totalQty: number
  brands: string[]
  lastUpdatedAt?: DateValue
  lastSharedAt?: DateValue
  followup: Followup
}

export interface InquiryItem {
  wishId?: string
  productId?: string
  sku: string
  name: string
  cover?: string
  coverUrl?: string
  brand?: string
  color?: string
  size?: string
  qty: number
  minOrder?: number
  currentSku?: string
  currentPriceFen?: number
  currentStock?: number
  currentIncoming?: number
  currentEta?: string
  currentVisible?: boolean
  currentStatus?: string
}

export interface ShareRecord {
  _id: string
  shareId: string
  wishListId?: string
  status: 'active' | 'revoked' | 'expired'
  createdAt?: DateValue
  revokedAt?: DateValue
  itemCount?: number
  totalQty?: number
  version?: number
}

export interface AuditLog {
  _id: string
  actorName?: string
  action: string
  targetType: string
  targetId: string
  result: string
  requestId?: string
  diff?: unknown
  reasonCode?: string
  createdAt?: DateValue
}

export interface SyncBatch {
  _id: string
  type: string
  status: string
  dataDate?: string
  startedAt?: DateValue
  finishedAt?: DateValue
  triggeredBy?: string
  stats?: Record<string, number>
  errorSummary?: string
  idempotencyKey?: string
}

export interface DashboardSummary {
  customers: Record<CustomerStatus, number>
  products: {
    total: number
    visible: number
    hidden: number
    outWithIncoming: number
    negativeStock: number
    missingLaunch: number
  }
  inquiries: {
    total: number
    todayShared: number
    toContact: number
    unrecorded: number
    contacted: number
    confirmed: number
    offlineClosed: number
    closed: number
  }
  dataFreshness: {
    stockUpdatedAt?: DateValue
    rankUpdatedAt?: DateValue
    rankWindowEnd?: string | null
  }
  recentSyncBatches: SyncBatch[]
}

export interface InquiryDetail {
  inquiry: Inquiry
  items: InquiryItem[]
  shares: ShareRecord[]
  legacyShare: (ShareRecord & { createdAt?: DateValue }) | null
}
