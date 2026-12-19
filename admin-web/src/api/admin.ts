import { app } from '@/lib/cloudbase'
import type {
  Admin, AuditLog, Customer, CustomerInquirySummary, CustomerProductPreview,
  DashboardSummary, Inquiry, InquiryDetail, InquiryItem, PageResult, Product, ShareRecord, SyncBatch,
} from '@/types'

interface AdminResponse<T> {
  code: number
  message: string
  data: T | null
  requestId?: string
}

export class AdminApiError extends Error {
  code: number
  requestId?: string

  constructor(code: number, message: string, requestId?: string) {
    super(message)
    this.name = 'AdminApiError'
    this.code = code
    this.requestId = requestId
  }
}

type Payload = Record<string, unknown>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseResponse(value: unknown): AdminResponse<unknown> {
  let parsed = value
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown
    } catch {
      throw new AdminApiError(5000, '云函数返回了无法解析的结果')
    }
  }
  if (!isRecord(parsed) || typeof parsed.code !== 'number') {
    throw new AdminApiError(5000, '云函数没有返回有效结果')
  }
  return {
    code: parsed.code,
    message: typeof parsed.message === 'string' ? parsed.message : '',
    data: parsed.data === undefined ? null : parsed.data,
    requestId: typeof parsed.requestId === 'string' ? parsed.requestId : undefined,
  }
}

async function call<T>(action: string, payload: Payload = {}): Promise<T> {
  const response = await app.callFunction({
    name: 'admin',
    data: { ...payload, action },
  })
  const result = parseResponse(response.result as unknown)
  if (result.code !== 0 || result.data === null) {
    throw new AdminApiError(result.code || 5000, result.message || '操作失败', result.requestId)
  }
  return result.data as T
}

export const api = {
  getCurrentAdmin: () => call<{ admin: Admin; permissions: string[] }>('auth.getCurrentAdmin'),
  dashboard: () => call<DashboardSummary>('dashboard.getSummary'),

  customers: (params: Payload) => call<PageResult<Customer>>('customer.list', params),
  customer: (id: string) => call<{ customer: Customer; inquirySummary: CustomerInquirySummary | null }>('customer.get', { id }),
  revealPhone: (id: string) => call<{ phone: string }>('customer.revealPhone', { id }),
  reviewCustomer: (id: string, action: string, version: number, targetStatus?: string) =>
    call<{ customer: Customer }>('customer.review', { id, reviewAction: action, version, targetStatus }),

  products: (params: Payload) => call<PageResult<Product>>('product.list', params),
  product: (id: string) => call<{ product: Product }>('product.get', { id }),
  previewProduct: (id: string) => call<{ guest: CustomerProductPreview; approved: CustomerProductPreview }>('product.previewCustomerView', { id }),
  createProduct: (product: Payload) => call<{ product: Product }>('product.create', { product }),
  updateProduct: (id: string, version: number, product: Payload) =>
    call<{ product: Product }>('product.update', { id, version, product }),
  setProductVisibility: (id: string, version: number, visible: boolean) =>
    call<{ product: Product }>('product.setVisibility', { id, version, visible }),

  inquiries: (params: Payload) => call<PageResult<Inquiry>>('inquiry.list', params),
  inquiry: (id: string) => call<InquiryDetail>('inquiry.get', { id }),
  updateFollowup: (id: string, version: number, followup: Payload) =>
    call<{ followup: Inquiry['followup'] }>('inquiry.updateFollowup', { id, version, followup }),

  shares: (params: Payload) => call<PageResult<ShareRecord>>('share.list', params),
  share: (shareId: string) => call<{ share: ShareRecord; items: InquiryItem[] }>('share.get', { shareId }),
  revokeShare: (shareId: string, version: number) =>
    call<{ share: ShareRecord }>('share.revoke', { shareId, version }),

  audits: (params: Payload) => call<PageResult<AuditLog>>('audit.list', params),
  admins: (params: Payload) => call<PageResult<Admin>>('adminUser.list', params),
  updateAdmin: (id: string, version: number, admin: Payload) =>
    call<{ admin: Admin }>('adminUser.update', { id, version, admin }),
  syncBatches: (params: Payload) => call<PageResult<SyncBatch>>('syncBatch.list', params),
  syncBatch: (id: string) => call<{ batch: SyncBatch }>('syncBatch.get', { id }),
}
