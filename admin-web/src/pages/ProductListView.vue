<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Plus, RefreshRight, Search } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { errorMessage, formatDate, formatMoney, productStatusMeta } from '@/lib/format'
import type { Product, ProductStatus } from '@/types'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const products = ref<Product[]>([])
const loading = ref(false)
const error = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)
const keyword = ref('')
const brand = ref('')
const status = ref<ProductStatus | ''>('')
const visible = ref('')
const stockState = ref(
  ['out', 'negative', 'incoming', 'out_with_incoming', 'missing_launch', 'missing_image']
    .includes(String(route.query.stockState)) ? String(route.query.stockState) : ''
)
const busyId = ref('')

const statusOptions = Object.entries(productStatusMeta).map(([value, meta]) => ({
  value: value as ProductStatus,
  label: meta.label,
}))
const stockOptions = [
  { value: 'out', label: '零库存及负库存' },
  { value: 'negative', label: '仅负库存' },
  { value: 'incoming', label: '有待入库' },
  { value: 'out_with_incoming', label: '缺货但有待入库' },
  { value: 'missing_launch', label: '缺上架日期' },
  { value: 'missing_image', label: '缺封面' },
]

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.products({
      page: targetPage,
      pageSize: pageSize.value,
      keyword: keyword.value.trim() || undefined,
      brand: brand.value || undefined,
      status: status.value || undefined,
      visible: visible.value || undefined,
      stockState: stockState.value || undefined,
      sortField: 'updatedAt',
      sortOrder: 'desc',
    })
    products.value = result.list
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
  keyword.value = ''
  brand.value = ''
  status.value = ''
  visible.value = ''
  stockState.value = ''
  search()
}

async function toggleVisibility(product: Product, value: string | number | boolean) {
  const next = Boolean(value)
  if (next === product.visible) return
  busyId.value = product._id
  try {
    const result = await api.setProductVisibility(product._id, product.version, next)
    product.visible = result.product.visible
    product.version = result.product.version
    ElMessage.success(next ? '商品已对审核通过客户可见' : '商品已隐藏')
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
    await load(page.value)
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
        <h1>商品管理</h1>
        <p>维护批发价、起批量、库存、到货、上架日期和可见性。排名与销量由同步链路维护，不能在此手工伪造。</p>
      </div>
      <div v-if="auth.can('product.write')" class="page-actions">
        <ElButton type="primary" :icon="Plus" @click="router.push('/products/new')">新建商品</ElButton>
      </div>
    </header>

    <section class="filter-bar" aria-label="商品筛选">
      <ElInput
        v-model="keyword"
        class="search-input"
        clearable
        placeholder="款号或商品名称"
        :prefix-icon="Search"
        @keyup.enter="search"
        @clear="search"
      />
      <ElSelect v-model="brand" placeholder="全部品牌" clearable style="width: 140px" @change="search">
        <ElOption label="welover" value="welover" />
        <ElOption label="apecta" value="apecta" />
      </ElSelect>
      <ElSelect v-model="status" placeholder="销售状态" clearable style="width: 130px" @change="search">
        <ElOption v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
      </ElSelect>
      <ElSelect v-model="visible" placeholder="可见性" clearable style="width: 130px" @change="search">
        <ElOption label="已可见" value="true" />
        <ElOption label="已隐藏" value="false" />
      </ElSelect>
      <ElSelect v-model="stockState" placeholder="库存与资料异常" clearable style="width: 180px" @change="search">
        <ElOption v-for="item in stockOptions" :key="item.value" :label="item.label" :value="item.value" />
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
      <ElTable :data="products" row-key="_id" style="width: 100%">
        <ElTableColumn label="商品" min-width="260">
          <template #default="{ row }">
            <div class="product-cell">
              <ElImage v-if="row.coverUrl" :src="row.coverUrl" fit="cover" class="product-thumb" />
              <div v-else class="product-thumb image-placeholder">无图</div>
              <div>
                <div class="cell-main">{{ row.name || '未命名商品' }}</div>
                <div class="cell-sub mono">{{ row.sku }} · {{ row.brand }}</div>
              </div>
            </div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="品类 / 上新" min-width="130">
          <template #default="{ row }">
            <div>{{ row.categoryName || row.category || '—' }}</div>
            <div class="cell-sub numeric">{{ formatDate(row.launchDate) }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="批发价" width="110" align="right">
          <template #default="{ row }"><span class="numeric">{{ formatMoney(row.priceFen) }}</span></template>
        </ElTableColumn>
        <ElTableColumn label="可售 / 待入库" width="130" align="right">
          <template #default="{ row }">
            <div class="numeric" :class="{ 'danger-text': row.stock < 0 }">{{ row.stock }} / {{ row.incoming }}</div>
            <div class="cell-sub">{{ row.stockSource === 'etl' ? '同步维护' : '手工维护' }}</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="100">
          <template #default="{ row }">
            <ElTag :type="productStatusMeta[row.status as ProductStatus]?.type || 'info'" size="small">
              {{ productStatusMeta[row.status as ProductStatus]?.label || row.status }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="店主可见" width="100">
          <template #default="{ row }">
            <ElSwitch
              :model-value="row.visible"
              :loading="busyId === row._id"
              :disabled="!auth.can('product.visibility')"
              aria-label="切换商品可见性"
              @change="(value: string | number | boolean) => toggleVisibility(row, value)"
            />
          </template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <ElButton text type="primary" @click="router.push(`/products/${row._id}`)">
              {{ auth.can('product.write') ? '编辑' : '查看' }}
            </ElButton>
          </template>
        </ElTableColumn>
        <template #empty><div class="empty-note">{{ error ? '加载失败' : '没有符合条件的商品' }}</div></template>
      </ElTable>
      <div v-if="products.length || page > 1" class="table-pagination">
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

<style scoped>
.image-placeholder {
  display: grid;
  place-items: center;
  color: var(--ink-faint);
  font-size: 11px;
}
</style>
