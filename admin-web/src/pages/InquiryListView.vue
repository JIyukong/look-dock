<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { RefreshRight, Search } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { errorMessage, followupStatusMeta, formatDateTime } from '@/lib/format'
import type { FollowupStatus, Inquiry } from '@/types'

const router = useRouter()
const inquiries = ref<Inquiry[]>([])
const loading = ref(false)
const error = ref('')
const keyword = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.inquiries({
      page: targetPage,
      pageSize: pageSize.value,
      keyword: keyword.value.trim() || undefined,
    })
    inquiries.value = result.list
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

onMounted(() => load(1))
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>意向单</h1>
        <p>查看店主报货清单并人工跟进。这里没有支付、发货、锁库存或自动扣减库存，线下成交也不会回写销量。</p>
      </div>
    </header>

    <section class="filter-bar">
      <ElInput
        v-model="keyword"
        class="search-input"
        clearable
        placeholder="按客户手机号搜索"
        :prefix-icon="Search"
        maxlength="30"
        @keyup.enter="search"
        @clear="search"
      />
      <ElButton type="primary" :icon="Search" @click="search">查询</ElButton>
      <ElButton @click="keyword = ''; search()">重置</ElButton>
      <div class="filter-spacer" />
      <ElButton :icon="RefreshRight" :loading="loading" @click="load(page)">刷新</ElButton>
    </section>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load(page)">重新加载</ElButton>
    </ElAlert>

    <section class="panel table-panel" v-loading="loading">
      <ElTable :data="inquiries" row-key="_id" style="width: 100%">
        <ElTableColumn label="客户" min-width="160">
          <template #default="{ row }">
            <div class="cell-main numeric">{{ row.phoneMasked || '未关联手机号' }}</div>
            <div class="cell-sub">
              <RouterLink v-if="row.customerId" :to="`/customers/${row.customerId}`" class="primary-text">
                查看客户
              </RouterLink>
              <span v-else>历史意向单</span>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="清单规模" width="130">
          <template #default="{ row }">
            <div class="numeric">{{ row.itemCount }} 款 / {{ row.totalQty }} 件</div>
            <div class="cell-sub">{{ row.brands?.join(' / ') || '—' }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="跟进状态" width="120">
          <template #default="{ row }">
            <ElTag :type="followupStatusMeta[row.followup.status as FollowupStatus]?.type || 'info'" size="small">
              {{ followupStatusMeta[row.followup.status as FollowupStatus]?.label || row.followup.status }}
            </ElTag>
            <div v-if="row.followup._id === undefined" class="cell-sub">尚未建立跟进</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="清单更新" min-width="140">
          <template #default="{ row }">{{ formatDateTime(row.lastUpdatedAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="最近分享" min-width="140">
          <template #default="{ row }">{{ formatDateTime(row.lastSharedAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="100" fixed="right">
          <template #default="{ row }">
            <ElButton text type="primary" @click="router.push(`/inquiries/${row._id}`)">查看与跟进</ElButton>
          </template>
        </ElTableColumn>
        <template #empty><div class="empty-note">{{ error ? '加载失败' : '暂无意向单；店主提交报货清单后会出现在这里' }}</div></template>
      </ElTable>
      <div v-if="inquiries.length || page > 1" class="table-pagination">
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
  </div>
</template>
