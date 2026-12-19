import type { DateValue, FollowupStatus, CustomerStatus, ProductStatus } from '@/types'

export function formatDateTime(value: DateValue | unknown): string {
  if (!value) return '—'
  let date: Date | null = null
  if (value instanceof Date) date = value
  else if (typeof value === 'number') date = new Date(value)
  else if (typeof value === 'string') date = new Date(value)
  else if (typeof value === 'object' && value !== null) {
    const record = value as { $date?: string | number; seconds?: number }
    if (record.$date !== undefined) date = new Date(record.$date)
    else if (typeof record.seconds === 'number') date = new Date(record.seconds * 1000)
  }
  if (!date || Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

export function formatDate(value: DateValue | unknown): string {
  if (!value) return '未填写'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  return formatDateTime(value).split(' ')[0] || '—'
}

export function formatMoney(fen: number | undefined): string {
  return `¥${((Number(fen) || 0) / 100).toFixed(2)}`
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试'
}

export const customerStatusMeta: Record<CustomerStatus, { label: string; type: 'warning' | 'success' | 'danger' | 'info' }> = {
  pending: { label: '待审核', type: 'warning' },
  approved: { label: '已通过', type: 'success' },
  rejected: { label: '已驳回', type: 'danger' },
  banned: { label: '已停用', type: 'info' },
}

export const productStatusMeta: Record<ProductStatus, { label: string; type: 'success' | 'warning' | 'info' }> = {
  on_sale: { label: '在售', type: 'success' },
  presale: { label: '预售', type: 'warning' },
  sold_out: { label: '缺货', type: 'info' },
}

export const followupStatusMeta: Record<FollowupStatus, { label: string; type: 'warning' | 'primary' | 'success' | 'info' }> = {
  to_contact: { label: '待联系', type: 'warning' },
  contacted: { label: '已联系', type: 'primary' },
  confirmed: { label: '已确认', type: 'success' },
  offline_closed: { label: '线下成交', type: 'success' },
  closed: { label: '已关闭', type: 'info' },
}
