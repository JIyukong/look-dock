<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshRight, Search } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { errorMessage, formatDateTime } from '@/lib/format'
import type { DashboardSummary, SyncBatch } from '@/types'

const batches = ref<SyncBatch[]>([])
const freshness = ref<DashboardSummary['dataFreshness'] | null>(null)
const loading = ref(false)
const error = ref('')
const type = ref('')
const status = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)
const drawerOpen = ref(false)
const detailLoading = ref(false)
const current = ref<SyncBatch | null>(null)

const typeMeta: Record<string, string> = { inventory: '库存', ranks: '排名', products: '商品资料' }
const statusMeta: Record<string, { label: string; type: 'success' | 'warning' | 'danger' | 'info' }> = {
  success: { label: '成功', type: 'success' },
  partial_success: { label: '部分成功', type: 'warning' },
  failed: { label: '失败', type: 'danger' },
  running: { label: '运行中', type: 'info' },
}

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.syncBatches({
      page: targetPage,
      pageSize: pageSize.value,
      type: type.value || undefined,
      status: status.value || undefined,
    })
    batches.value = result.list
    hasMore.value = result.hasMore
    page.value = result.page
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function loadFreshness() {
  try {
    const summary = await api.dashboard()
    freshness.value = summary.dataFreshness
  } catch {
    freshness.value = null
  }
}

function search() {
  page.value = 1
  void load(1)
}

async function openDetail(batch: SyncBatch) {
  current.value = batch
  drawerOpen.value = true
  detailLoading.value = true
  try {
    const result = await api.syncBatch(batch._id)
    current.value = result.batch
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    detailLoading.value = false
  }
}

onMounted(() => {
  void load(1)
  void loadFreshness()
})
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>数据同步</h1>
        <p>追踪库存、排名和商品资料批次。当前页面只读；完整 544 款、Excel/Playwright 自动导入与人工触发属于后续接入。</p>
      </div>
      <ElButton :icon="RefreshRight" :loading="loading" @click="load(page)">刷新</ElButton>
    </header>

    <section class="freshness-grid">
      <div class="panel"><span>库存最近更新</span><strong>{{ formatDateTime(freshness?.stockUpdatedAt) }}</strong></div>
      <div class="panel"><span>排名最近同步</span><strong>{{ formatDateTime(freshness?.rankUpdatedAt) }}</strong></div>
      <div class="panel"><span>排名业务截止日</span><strong class="numeric">{{ freshness?.rankWindowEnd || '未设置' }}</strong></div>
    </section>

    <section class="filter-bar">
      <ElSelect v-model="type" placeholder="全部类型" clearable style="width: 150px" @change="search">
        <ElOption label="库存" value="inventory" />
        <ElOption label="排名" value="ranks" />
        <ElOption label="商品资料" value="products" />
      </ElSelect>
      <ElSelect v-model="status" placeholder="全部状态" clearable style="width: 150px" @change="search">
        <ElOption label="成功" value="success" />
        <ElOption label="部分成功" value="partial_success" />
        <ElOption label="失败" value="failed" />
        <ElOption label="运行中" value="running" />
      </ElSelect>
      <ElButton type="primary" :icon="Search" @click="search">查询</ElButton>
      <ElButton @click="type = ''; status = ''; search()">重置</ElButton>
    </section>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false" />

    <section class="panel table-panel" v-loading="loading">
      <ElTable :data="batches" row-key="_id" style="width: 100%">
        <ElTableColumn label="类型" width="120">
          <template #default="{ row }">{{ typeMeta[row.type] || row.type }}</template>
        </ElTableColumn>
        <ElTableColumn prop="dataDate" label="数据日期" width="120">
          <template #default="{ row }"><span class="numeric">{{ row.dataDate || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="120">
          <template #default="{ row }">
            <ElTag :type="statusMeta[row.status]?.type || 'info'" size="small">
              {{ statusMeta[row.status]?.label || row.status }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="开始 / 结束" min-width="210">
          <template #default="{ row }">
            <div>{{ formatDateTime(row.startedAt) }}</div>
            <div class="cell-sub">{{ formatDateTime(row.finishedAt) }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="统计" min-width="180">
          <template #default="{ row }">
            <span v-if="row.stats" class="numeric">
              读取 {{ row.stats.read ?? row.stats.total ?? 0 }} · 成功 {{ row.stats.success ?? 0 }} · 失败 {{ row.stats.failed ?? 0 }}
            </span>
            <span v-else>—</span>
          </template>
        </ElTableColumn>
        <ElTableColumn prop="triggeredBy" label="触发方式" width="110" />
        <ElTableColumn label="操作" width="90" fixed="right">
          <template #default="{ row }"><ElButton text type="primary" @click="openDetail(row)">详情</ElButton></template>
        </ElTableColumn>
        <template #empty><div class="empty-note">暂无同步批次；现有两款 MVP 数据为受控初始化录入</div></template>
      </ElTable>
      <div v-if="batches.length || page > 1" class="table-pagination">
        <ElPagination
          background
          layout="prev, pager, next"
          :current-page="page"
          :page-size="pageSize"
          :page-count="hasMore ? page + 1 : page"
          @current-change="load"
        />
      </div>
    </section>

    <ElDrawer v-model="drawerOpen" title="同步批次详情" size="480px">
      <div v-loading="detailLoading">
        <template v-if="current">
          <ElDescriptions :column="1" border>
            <ElDescriptionsItem label="类型">{{ typeMeta[current.type] || current.type }}</ElDescriptionsItem>
            <ElDescriptionsItem label="状态">{{ statusMeta[current.status]?.label || current.status }}</ElDescriptionsItem>
            <ElDescriptionsItem label="数据日期">{{ current.dataDate || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="开始时间">{{ formatDateTime(current.startedAt) }}</ElDescriptionsItem>
            <ElDescriptionsItem label="结束时间">{{ formatDateTime(current.finishedAt) }}</ElDescriptionsItem>
            <ElDescriptionsItem label="触发方式">{{ current.triggeredBy || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="幂等批次号"><span class="mono">{{ current.idempotencyKey || '—' }}</span></ElDescriptionsItem>
          </ElDescriptions>
          <h3 class="drawer-section-title">统计数据</h3>
          <pre class="stats-json">{{ JSON.stringify(current.stats || {}, null, 2) }}</pre>
          <h3 class="drawer-section-title">错误摘要</h3>
          <ElAlert :title="current.errorSummary || '无错误摘要'" :type="current.errorSummary ? 'warning' : 'success'" :closable="false" />
        </template>
      </div>
    </ElDrawer>
  </div>
</template>

<style scoped>
.freshness-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.freshness-grid .panel {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 20px;
}

.freshness-grid span { color: var(--ink-faint); font-size: 12px; }
.freshness-grid strong { font-size: 14px; font-weight: 550; }
.drawer-section-title { margin: 24px 0 12px; font-size: 14px; }
.stats-json { padding: 14px; overflow: auto; background: var(--surface-muted); border: 1px solid var(--line); font-family: var(--mono); font-size: 12px; }

@media (max-width: 760px) {
  .freshness-grid { grid-template-columns: 1fr; }
}
</style>
