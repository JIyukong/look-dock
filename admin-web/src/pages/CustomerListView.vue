<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { RefreshRight, Search } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { customerStatusMeta, errorMessage, formatDateTime } from '@/lib/format'
import type { Customer, CustomerStatus } from '@/types'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const customers = ref<Customer[]>([])
const loading = ref(false)
const error = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)
const status = ref<CustomerStatus | ''>(
  ['pending', 'approved', 'rejected', 'banned'].includes(String(route.query.status))
    ? String(route.query.status) as CustomerStatus
    : ''
)
const keyword = ref('')
const busyId = ref('')

const statusOptions = Object.entries(customerStatusMeta).map(([value, meta]) => ({
  value: value as CustomerStatus,
  label: meta.label,
}))

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.customers({
      page: targetPage,
      pageSize: pageSize.value,
      status: status.value || undefined,
      keyword: keyword.value.trim() || undefined,
    })
    customers.value = result.list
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

function resetFilters() {
  status.value = ''
  keyword.value = ''
  search()
}

function changePage(next: number) {
  void load(next)
}

async function review(customer: Customer, action: 'approve' | 'reject') {
  const approving = action === 'approve'
  try {
    await ElMessageBox.confirm(
      approving
        ? `确认通过 ${customer.phoneMasked || '该客户'} 的准入申请？通过后可查看批发价、真实库存和到货信息。`
        : `确认驳回 ${customer.phoneMasked || '该客户'}？驳回后仅可查看游客可见内容。`,
      approving ? '通过客户审核' : '驳回客户申请',
      { type: approving ? 'success' : 'warning', confirmButtonText: '确认', cancelButtonText: '取消' }
    )
  } catch {
    return
  }

  busyId.value = customer._id
  try {
    const result = await api.reviewCustomer(customer._id, action, customer.version)
    Object.assign(customer, result.customer)
    ElMessage.success(approving ? '已通过审核' : '已驳回申请')
    if (status.value && status.value !== result.customer.status) await load(1)
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    busyId.value = ''
  }
}

onMounted(() => load(1))
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>客户审核</h1>
        <p>审核制准入。未通过用户可以看款式图片，但不能查看批发价、真实库存、待入库和预计出货信息。</p>
      </div>
    </header>

    <section class="filter-bar" aria-label="客户筛选">
      <ElInput
        v-model="keyword"
        class="search-input"
        clearable
        placeholder="搜索完整手机号或手机号片段"
        :prefix-icon="Search"
        maxlength="30"
        @keyup.enter="search"
        @clear="search"
      />
      <ElSelect v-model="status" placeholder="全部状态" clearable style="width: 150px" @change="search">
        <ElOption v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
      </ElSelect>
      <ElButton type="primary" :icon="Search" @click="search">查询</ElButton>
      <ElButton @click="resetFilters">重置</ElButton>
      <div class="filter-spacer" />
      <ElButton :icon="RefreshRight" :loading="loading" @click="load(page)">刷新</ElButton>
    </section>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load(page)">重新加载</ElButton>
    </ElAlert>

    <section class="panel table-panel" v-loading="loading">
      <ElTable :data="customers" row-key="_id" style="width: 100%">
        <ElTableColumn label="客户" min-width="190">
          <template #default="{ row }">
            <div class="customer-cell">
              <ElAvatar :src="row.avatarUrl || undefined" :size="36">
                {{ row.phoneMasked?.slice(0, 1) || '客' }}
              </ElAvatar>
              <div>
                <div class="cell-main numeric">{{ row.phoneMasked || '未留手机号' }}</div>
                <div class="cell-sub">{{ row.phoneVerified ? '微信手机号已验证' : '手动填写或未验证' }}</div>
              </div>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="110">
          <template #default="{ row }">
            <ElTag :type="customerStatusMeta[row.status as CustomerStatus]?.type || 'info'" size="small">
              {{ customerStatusMeta[row.status as CustomerStatus]?.label || row.status }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="注册时间" min-width="135">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="最近审核" min-width="135">
          <template #default="{ row }">{{ formatDateTime(row.reviewedAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="250" fixed="right">
          <template #default="{ row }">
            <ElButton text type="primary" @click="router.push(`/customers/${row._id}`)">详情</ElButton>
            <template v-if="auth.can('customer.review')">
              <ElButton
                v-if="row.status === 'pending' || row.status === 'rejected'"
                text
                type="success"
                :loading="busyId === row._id"
                @click="review(row, 'approve')"
              >通过</ElButton>
              <ElButton
                v-if="row.status === 'pending'"
                text
                type="danger"
                :disabled="busyId === row._id"
                @click="review(row, 'reject')"
              >驳回</ElButton>
            </template>
          </template>
        </ElTableColumn>
        <template #empty><div class="empty-note">{{ error ? '加载失败' : '没有符合条件的客户' }}</div></template>
      </ElTable>
      <div v-if="customers.length || page > 1" class="table-pagination">
        <ElPagination
          background
          layout="prev, pager, next"
          :current-page="page"
          :page-size="pageSize"
          :page-count="hasMore ? page + 1 : page"
          @current-change="changePage"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
.customer-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}
</style>
