<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { RefreshRight } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { errorMessage, formatDateTime } from '@/lib/format'
import type { DashboardSummary } from '@/types'

const router = useRouter()
const auth = useAuthStore()
const summary = ref<DashboardSummary | null>(null)
const loading = ref(false)
const error = ref('')

const cards = computed(() => {
  const data = summary.value
  if (!data) return []
  return [
    {
      label: '待审核客户', value: data.customers.pending,
      note: `已通过 ${data.customers.approved} · 已驳回 ${data.customers.rejected}`,
      to: '/customers?status=pending', permission: 'customer.read', alert: data.customers.pending > 0,
    },
    {
      label: '待跟进意向', value: data.inquiries.toContact,
      note: `其中 ${data.inquiries.unrecorded} 单尚未建立跟进记录`,
      to: '/inquiries', permission: 'inquiry.read', alert: data.inquiries.toContact > 0,
    },
    {
      label: '缺货但有待入库', value: data.products.outWithIncoming,
      note: '可结合预计出货时间回复店主',
      to: '/products?stockState=out_with_incoming', permission: 'product.read', alert: data.products.outWithIncoming > 0,
    },
    {
      label: '库存异常', value: data.products.negativeStock + data.products.missingLaunch,
      note: `负库存 ${data.products.negativeStock} · 缺上架日期 ${data.products.missingLaunch}`,
      to: '/products?stockState=negative', permission: 'product.read', alert: data.products.negativeStock > 0,
    },
  ].filter((card) => auth.can(card.permission))
})

const syncStatusMeta: Record<string, { label: string; type: 'success' | 'warning' | 'danger' | 'info' }> = {
  success: { label: '成功', type: 'success' },
  partial_success: { label: '部分成功', type: 'warning' },
  failed: { label: '失败', type: 'danger' },
  running: { label: '运行中', type: 'info' },
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    summary.value = await api.dashboard()
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

function open(path: string) {
  void router.push(path)
}

onMounted(load)
</script>

<template>
  <div class="page" v-loading="loading">
    <header class="page-header">
      <div>
        <h1>工作台</h1>
        <p>优先处理客户准入、店主报货和到货异常。这里不展示未经埋点验证的访问或成交数据。</p>
      </div>
      <div class="page-actions">
        <ElButton :icon="RefreshRight" :loading="loading" @click="load">刷新</ElButton>
      </div>
    </header>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load">重新加载</ElButton>
    </ElAlert>

    <section v-if="cards.length" class="stat-grid" aria-label="待办事项">
      <button
        v-for="card in cards"
        :key="card.label"
        type="button"
        class="stat-card"
        :class="{ 'is-alert': card.alert }"
        @click="open(card.to)"
      >
        <div class="stat-label">{{ card.label }}</div>
        <div class="stat-value">{{ card.value }}</div>
        <div class="stat-note">{{ card.note }}</div>
      </button>
    </section>

    <div class="dashboard-grid">
      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>意向跟进</h2>
            <p>意向单不是订单，不锁库存、不收款，也不自动回写销量。</p>
          </div>
          <ElButton v-if="auth.can('inquiry.read')" text type="primary" @click="open('/inquiries')">查看全部</ElButton>
        </div>
        <div class="panel-body">
          <template v-if="summary">
            <div class="followup-grid">
              <div><span>全部意向单</span><strong>{{ summary.inquiries.total }}</strong></div>
              <div><span>今日分享</span><strong>{{ summary.inquiries.todayShared }}</strong></div>
              <div><span>已联系</span><strong>{{ summary.inquiries.contacted }}</strong></div>
              <div><span>已确认意向</span><strong>{{ summary.inquiries.confirmed }}</strong></div>
              <div><span>线下成交</span><strong>{{ summary.inquiries.offlineClosed }}</strong></div>
              <div><span>已关闭</span><strong>{{ summary.inquiries.closed }}</strong></div>
            </div>
          </template>
          <div v-else class="empty-note">暂无意向数据</div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>数据时效</h2>
            <p>库存与排名分别显示，避免一条同步链路失败被另一条掩盖。</p>
          </div>
        </div>
        <div class="panel-body freshness-list">
          <div>
            <span>库存最近更新</span>
            <strong>{{ formatDateTime(summary?.dataFreshness.stockUpdatedAt) }}</strong>
          </div>
          <div>
            <span>排名最近同步</span>
            <strong>{{ formatDateTime(summary?.dataFreshness.rankUpdatedAt) }}</strong>
          </div>
          <div>
            <span>排名业务截止日</span>
            <strong class="numeric">{{ summary?.dataFreshness.rankWindowEnd || '未设置' }}</strong>
          </div>
          <ElButton v-if="auth.can('sync.read')" text type="primary" @click="open('/sync')">查看同步批次</ElButton>
        </div>
      </section>
    </div>

    <section class="panel table-panel">
      <div class="panel-header">
        <div>
          <h2>最近同步批次</h2>
          <p>完整 544 款与自动同步接入前，这里可能为空。</p>
        </div>
      </div>
      <ElTable :data="summary?.recentSyncBatches || []" style="width: 100%">
        <ElTableColumn prop="type" label="类型" width="120" />
        <ElTableColumn prop="dataDate" label="数据日期" width="130" />
        <ElTableColumn label="状态" width="120">
          <template #default="{ row }">
            <ElTag :type="syncStatusMeta[row.status]?.type || 'info'" size="small">
              {{ syncStatusMeta[row.status]?.label || row.status }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="开始时间" min-width="150">
          <template #default="{ row }">{{ formatDateTime(row.startedAt) }}</template>
        </ElTableColumn>
        <ElTableColumn prop="errorSummary" label="错误摘要" min-width="200" show-overflow-tooltip />
        <template #empty><div class="empty-note">暂无同步批次</div></template>
      </ElTable>
    </section>
  </div>
</template>

<style scoped>
.dashboard-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.65fr);
  gap: 16px;
  align-items: start;
}

.followup-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px 16px;
}

.followup-grid div {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.followup-grid span,
.freshness-list span {
  color: var(--ink-soft);
  font-size: 12px;
}

.followup-grid strong {
  font-family: var(--mono);
  font-size: 22px;
  font-weight: 500;
}

.freshness-list {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.freshness-list > div {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.freshness-list strong {
  font-size: 13px;
  font-weight: 550;
}

@media (max-width: 1100px) {
  .dashboard-grid { grid-template-columns: 1fr; }
}

@media (max-width: 460px) {
  .followup-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>
