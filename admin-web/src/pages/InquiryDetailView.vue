<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import {
  errorMessage, followupStatusMeta, formatDateTime, formatMoney, productStatusMeta,
} from '@/lib/format'
import type {
  FollowupStatus, InquiryDetail, InquiryItem, ShareRecord,
} from '@/types'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const id = String(route.params.id)
const detail = ref<InquiryDetail | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const shareLoading = ref('')
const snapshotOpen = ref(false)
const snapshotLoading = ref(false)
const snapshot = ref<{ share: ShareRecord; items: InquiryItem[] } | null>(null)

const followupForm = reactive<{
  status: FollowupStatus
  nextFollowUpAt: string | null
  version: number
}>({ status: 'to_contact', nextFollowUpAt: null, version: 1 })

const canFollow = computed(() => auth.can('inquiry.follow'))
const canRevoke = computed(() => auth.can('inquiry.share.revoke'))
const statusOptions = Object.entries(followupStatusMeta).map(([value, meta]) => ({
  value: value as FollowupStatus,
  label: meta.label,
}))

function toTimestamp(value: unknown): string | null {
  if (!value) return null
  let date: Date | null = null
  if (value instanceof Date) date = value
  else if (typeof value === 'number') date = new Date(value)
  else if (typeof value === 'string') date = new Date(value)
  else if (typeof value === 'object') {
    const record = value as { $date?: string | number; seconds?: number }
    if (record.$date !== undefined) date = new Date(record.$date)
    else if (typeof record.seconds === 'number') date = new Date(record.seconds * 1000)
  }
  return date && !Number.isNaN(date.getTime()) ? String(date.getTime()) : null
}

function applyDetail(result: InquiryDetail) {
  detail.value = result
  followupForm.status = result.inquiry.followup.status
  followupForm.nextFollowUpAt = toTimestamp(result.inquiry.followup.nextFollowUpAt)
  followupForm.version = result.inquiry.followup.version || 1
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    applyDetail(await api.inquiry(id))
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function saveFollowup() {
  saving.value = true
  try {
    const result = await api.updateFollowup(id, followupForm.version, {
      status: followupForm.status,
      nextFollowUpAt: followupForm.nextFollowUpAt ? Number(followupForm.nextFollowUpAt) : null,
    })
    if (detail.value) detail.value.inquiry.followup = result.followup
    followupForm.version = result.followup.version
    followupForm.nextFollowUpAt = toTimestamp(result.followup.nextFollowUpAt)
    ElMessage.success('跟进状态已保存')
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    saving.value = false
  }
}

async function openSnapshot(share: ShareRecord) {
  shareLoading.value = share.shareId
  snapshotOpen.value = true
  snapshotLoading.value = true
  snapshot.value = null
  try {
    snapshot.value = await api.share(share.shareId)
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    snapshotLoading.value = false
    shareLoading.value = ''
  }
}

async function revoke(share: ShareRecord) {
  try {
    await ElMessageBox.confirm(
      '撤销后，该历史分享的外部只读链接将失效；店主当前意向单不会被清空。此操作会写入审计。',
      '撤销分享',
      { type: 'warning', confirmButtonText: '确认撤销', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  shareLoading.value = share.shareId
  try {
    const result = await api.revokeShare(share.shareId, share.version || 1)
    const target = detail.value?.shares.find((item) => item.shareId === share.shareId)
    if (target) {
      target.status = result.share.status
      target.revokedAt = result.share.revokedAt
      target.version = result.share.version
    }
    ElMessage.success('分享已撤销')
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    shareLoading.value = ''
  }
}

onMounted(load)
</script>

<template>
  <div class="page" v-loading="loading">
    <header class="page-header">
      <div>
        <ElButton text :icon="ArrowLeft" @click="router.push('/inquiries')">返回意向列表</ElButton>
        <h1 style="margin-top: 8px">意向单详情</h1>
        <p>当前清单用于销售沟通；价格和库存仅作参考，最终价格、排期与成交由销售人工确认。</p>
      </div>
      <div v-if="detail?.inquiry.customerId" class="page-actions">
        <ElButton @click="router.push(`/customers/${detail.inquiry.customerId}`)">查看客户</ElButton>
      </div>
    </header>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load">重新加载</ElButton>
    </ElAlert>

    <template v-if="detail">
      <div class="inquiry-summary panel">
        <div><span>客户</span><strong class="numeric">{{ detail.inquiry.phoneMasked || '未关联手机号' }}</strong></div>
        <div><span>清单规模</span><strong>{{ detail.inquiry.itemCount }} 款 / {{ detail.inquiry.totalQty }} 件</strong></div>
        <div><span>最近更新</span><strong>{{ formatDateTime(detail.inquiry.lastUpdatedAt) }}</strong></div>
        <div><span>最近分享</span><strong>{{ formatDateTime(detail.inquiry.lastSharedAt) }}</strong></div>
      </div>

      <div class="detail-grid">
        <section class="panel table-panel">
          <div class="panel-header">
            <div>
              <h2>当前报货清单</h2>
              <p>共 {{ detail.items.length }} 行；当前库存按顾客口径最低显示为 0。</p>
            </div>
          </div>
          <ElTable :data="detail.items" row-key="wishId" style="width: 100%">
            <ElTableColumn label="款号 / 商品" min-width="220">
              <template #default="{ row }">
                <div class="product-cell">
                  <ElImage v-if="row.coverUrl" :src="row.coverUrl" fit="cover" class="product-thumb" />
                  <div>
                    <div class="cell-main">{{ row.name || row.currentSku || row.sku }}</div>
                    <div class="cell-sub mono">{{ row.sku }}<template v-if="row.currentSku && row.currentSku !== row.sku"> → {{ row.currentSku }}</template></div>
                  </div>
                </div>
              </template>
            </ElTableColumn>
            <ElTableColumn label="颜色 / 尺码" min-width="120">
              <template #default="{ row }">
                <div>{{ row.color || '—' }}</div>
                <div class="cell-sub">{{ row.size || '—' }}</div>
              </template>
            </ElTableColumn>
            <ElTableColumn label="数量 / 起批" width="100" align="right">
              <template #default="{ row }">
                <div class="numeric">{{ row.qty }} 件</div>
                <div class="cell-sub">{{ row.minOrder || 1 }} 件起</div>
              </template>
            </ElTableColumn>
            <ElTableColumn label="当前批发价" width="120" align="right">
              <template #default="{ row }">
                <span class="numeric">{{ row.currentPriceFen === undefined ? '—' : formatMoney(row.currentPriceFen) }}</span>
              </template>
            </ElTableColumn>
            <ElTableColumn label="现货 / 待入库 / ETA" min-width="160">
              <template #default="{ row }">
                <div class="numeric">{{ row.currentStock ?? '—' }} / {{ row.currentIncoming ?? '—' }}</div>
                <div class="cell-sub">{{ row.currentEta || '暂无 ETA' }}</div>
              </template>
            </ElTableColumn>
            <ElTableColumn label="商品状态" width="110">
              <template #default="{ row }">
                <ElTag v-if="row.currentStatus" size="small" :type="productStatusMeta[row.currentStatus as keyof typeof productStatusMeta]?.type || 'info'">
                  {{ productStatusMeta[row.currentStatus as keyof typeof productStatusMeta]?.label || row.currentStatus }}
                </ElTag>
                <div v-if="row.currentVisible === false" class="cell-sub danger-text">当前已隐藏</div>
                <div v-else class="cell-sub">当前可见</div>
              </template>
            </ElTableColumn>
            <template #empty><div class="empty-note">清单中没有商品</div></template>
          </ElTable>
        </section>

        <aside class="panel followup-panel">
          <div class="panel-header"><h2>销售跟进</h2></div>
          <ElForm label-position="top" class="panel-body" :disabled="!canFollow">
            <ElAlert
              title="“已确认”仅表示人工确认拿货意向；“线下成交”不回写销量、库存或销售额。"
              type="info"
              :closable="false"
              style="margin-bottom: 18px"
            />
            <ElFormItem label="跟进状态">
              <ElSelect v-model="followupForm.status" style="width: 100%">
                <ElOption v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
              </ElSelect>
            </ElFormItem>
            <ElFormItem label="下次跟进时间（中国时区）">
              <ElDatePicker
                v-model="followupForm.nextFollowUpAt"
                type="datetime"
                value-format="x"
                format="YYYY-MM-DD HH:mm"
                placeholder="可留空"
                style="width: 100%"
              />
            </ElFormItem>
            <ElButton v-if="canFollow" type="primary" style="width: 100%" :loading="saving" @click="saveFollowup">
              保存跟进
            </ElButton>
            <div class="cell-sub" style="margin-top: 14px">
              最近更新：{{ formatDateTime(detail.inquiry.followup.updatedAt) }} · 版本 {{ followupForm.version }}
            </div>
          </ElForm>
        </aside>
      </div>

      <section class="panel table-panel">
        <div class="panel-header">
          <div>
            <h2>分享记录</h2>
            <p>新分享按次保存快照；旧版仅保存最近一次分享，兼容撤销将在下一阶段接入。</p>
          </div>
        </div>
        <ElTable :data="detail.shares" row-key="_id" style="width: 100%">
          <ElTableColumn prop="createdAt" label="分享时间" min-width="150">
            <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
          </ElTableColumn>
          <ElTableColumn label="快照规模" width="140">
            <template #default="{ row }">{{ row.itemCount || 0 }} 款 / {{ row.totalQty || 0 }} 件</template>
          </ElTableColumn>
          <ElTableColumn label="状态" width="110">
            <template #default="{ row }">
              <ElTag :type="row.status === 'active' ? 'success' : 'info'" size="small">
                {{ row.status === 'active' ? '有效' : row.status === 'revoked' ? '已撤销' : row.status }}
              </ElTag>
            </template>
          </ElTableColumn>
          <ElTableColumn label="撤销时间" min-width="140">
            <template #default="{ row }">{{ formatDateTime(row.revokedAt) }}</template>
          </ElTableColumn>
          <ElTableColumn label="操作" width="180" fixed="right">
            <template #default="{ row }">
              <ElButton text type="primary" :loading="shareLoading === row.shareId" @click="openSnapshot(row)">查看快照</ElButton>
              <ElButton
                v-if="canRevoke && row.status === 'active'"
                text
                type="danger"
                :disabled="shareLoading === row.shareId"
                @click="revoke(row)"
              >撤销</ElButton>
            </template>
          </ElTableColumn>
          <template #empty><div class="empty-note">暂无独立分享记录</div></template>
        </ElTable>
        <div v-if="detail.legacyShare" class="legacy-share">
          <div>
            <strong>旧版最近分享</strong>
            <span class="cell-sub">{{ formatDateTime(detail.legacyShare.createdAt) }} · {{ detail.legacyShare.itemCount || 0 }} 款</span>
          </div>
          <ElTag type="warning" size="small">等待兼容撤销</ElTag>
        </div>
      </section>
    </template>

    <ElDialog v-model="snapshotOpen" title="历史分享快照" width="680px">
      <div v-loading="snapshotLoading">
        <ElAlert title="快照不含价格、销量、完整手机号或 OpenID。" type="info" :closable="false" style="margin-bottom: 16px" />
        <ElTable :data="snapshot?.items || []" max-height="460">
          <ElTableColumn prop="sku" label="款号" min-width="150" />
          <ElTableColumn prop="name" label="商品" min-width="180" />
          <ElTableColumn label="规格" min-width="130">
            <template #default="{ row }">{{ row.color || '—' }} / {{ row.size || '—' }}</template>
          </ElTableColumn>
          <ElTableColumn prop="qty" label="数量" width="90" align="right" />
        </ElTable>
      </div>
    </ElDialog>
  </div>
</template>

<style scoped>
.inquiry-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 20px;
  padding: 18px 20px;
}

.inquiry-summary div {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.inquiry-summary span {
  color: var(--ink-faint);
  font-size: 12px;
}

.inquiry-summary strong {
  font-size: 14px;
  font-weight: 550;
}

.followup-panel {
  position: sticky;
  top: 80px;
}

.legacy-share {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 20px;
  border-top: 1px solid var(--line);
  background: var(--surface-muted);
}

.legacy-share > div {
  display: flex;
  align-items: center;
  gap: 12px;
}

@media (max-width: 760px) {
  .inquiry-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .followup-panel { position: static; }
  .legacy-share { align-items: flex-start; }
  .legacy-share > div { flex-direction: column; gap: 4px; align-items: flex-start; }
}
</style>
