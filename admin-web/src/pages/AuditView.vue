<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { RefreshRight, Search } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { errorMessage, formatDateTime } from '@/lib/format'
import type { AuditLog } from '@/types'

const logs = ref<AuditLog[]>([])
const loading = ref(false)
const error = ref('')
const action = ref('')
const targetType = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)
const detailOpen = ref(false)
const current = ref<AuditLog | null>(null)

const actionOptions = [
  'customer.approve', 'customer.reject', 'customer.ban', 'customer.restore',
  'phone.reveal', 'product.create', 'product.update', 'product.show', 'product.hide',
  'inquiry.followup', 'share.revoke', 'adminUser.update',
]
const targetOptions = ['customer', 'product', 'wish', 'share', 'adminUser']

const actionLabels: Record<string, string> = {
  'customer.approve': '通过客户', 'customer.reject': '驳回客户',
  'customer.ban': '停用客户', 'customer.restore': '恢复客户',
  'phone.reveal': '查看完整手机号', 'product.create': '新建商品',
  'product.update': '修改商品', 'product.show': '显示商品', 'product.hide': '隐藏商品',
  'inquiry.followup': '更新意向跟进', 'share.revoke': '撤销分享',
  'adminUser.update': '更新管理员',
}

const resultMeta: Record<string, { label: string; type: 'success' | 'danger' | 'warning' | 'info' }> = {
  success: { label: '成功', type: 'success' },
  failed: { label: '失败', type: 'danger' },
  denied: { label: '已拒绝', type: 'warning' },
}

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.audits({
      page: targetPage,
      pageSize: pageSize.value,
      auditAction: action.value || undefined,
      targetType: targetType.value || undefined,
    })
    logs.value = result.list
    hasMore.value = result.hasMore
    page.value = result.page
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

function search() {
  page.value = 1
  void load(1)
}

function openDetail(log: AuditLog) {
  current.value = log
  detailOpen.value = true
}

function diffText(value: unknown): string {
  if (value === null || value === undefined) return '无字段差异'
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return '差异内容无法格式化'
  }
}

onMounted(() => load(1))
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>操作审计</h1>
        <p>审核、停用、改价、显隐、查看完整手机号、撤销分享和权限变更只可追加记录，不提供编辑或删除。</p>
      </div>
      <ElButton :icon="RefreshRight" :loading="loading" @click="load(page)">刷新</ElButton>
    </header>

    <section class="filter-bar">
      <ElSelect v-model="action" placeholder="全部操作" clearable filterable style="width: 190px" @change="search">
        <ElOption v-for="item in actionOptions" :key="item" :label="actionLabels[item] || item" :value="item" />
      </ElSelect>
      <ElSelect v-model="targetType" placeholder="全部对象" clearable style="width: 150px" @change="search">
        <ElOption v-for="item in targetOptions" :key="item" :label="item" :value="item" />
      </ElSelect>
      <ElButton type="primary" :icon="Search" @click="search">查询</ElButton>
      <ElButton @click="action = ''; targetType = ''; search()">重置</ElButton>
    </section>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false" />

    <section class="panel table-panel" v-loading="loading">
      <ElTable :data="logs" row-key="_id" style="width: 100%">
        <ElTableColumn label="时间" min-width="140">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作人" min-width="110">
          <template #default="{ row }">{{ row.actorName || '系统' }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作" min-width="160">
          <template #default="{ row }">
            <div>{{ actionLabels[row.action] || row.action }}</div>
            <div class="cell-sub mono">{{ row.action }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="对象" min-width="200">
          <template #default="{ row }">
            <div>{{ row.targetType }}</div>
            <div class="cell-sub mono">{{ row.targetId }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="结果" width="100">
          <template #default="{ row }">
            <ElTag :type="resultMeta[row.result]?.type || 'info'" size="small">
              {{ resultMeta[row.result]?.label || row.result }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="请求 ID" min-width="170">
          <template #default="{ row }"><span class="mono muted">{{ row.requestId || '—' }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="差异" width="90" fixed="right">
          <template #default="{ row }">
            <ElButton text type="primary" :disabled="!row.diff" @click="openDetail(row)">查看</ElButton>
          </template>
        </ElTableColumn>
        <template #empty><div class="empty-note">暂无审计记录</div></template>
      </ElTable>
      <div v-if="logs.length || page > 1" class="table-pagination">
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

    <ElDialog v-model="detailOpen" title="审计字段差异" width="640px">
      <template v-if="current">
        <ElDescriptions :column="1" border style="margin-bottom: 16px">
          <ElDescriptionsItem label="操作">{{ current.action }}</ElDescriptionsItem>
          <ElDescriptionsItem label="对象">{{ current.targetType }} / {{ current.targetId }}</ElDescriptionsItem>
          <ElDescriptionsItem label="请求 ID">{{ current.requestId || '—' }}</ElDescriptionsItem>
        </ElDescriptions>
        <pre class="audit-diff">{{ diffText(current.diff) }}</pre>
      </template>
    </ElDialog>
  </div>
</template>

<style scoped>
.audit-diff {
  max-height: 420px;
  margin: 0;
  padding: 16px;
  overflow: auto;
  background: var(--surface-muted);
  border: 1px solid var(--line);
  font-family: var(--mono);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>
