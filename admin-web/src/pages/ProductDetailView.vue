<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { ArrowLeft, View } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { errorMessage, formatDateTime, formatMoney, productStatusMeta } from '@/lib/format'
import type { CustomerProductPreview, Product, ProductStatus } from '@/types'

interface ProductForm {
  sku: string
  name: string
  brand: 'welover' | 'apecta'
  category: string
  categoryName: string
  year: string
  season: string
  status: ProductStatus
  launchDate: string
  eta: string
  priceYuan: number
  minOrder: number
  stock: number
  incoming: number
  colorsText: string
  sizesText: string
  material: string
  sellingPoint: string
  afterSales: string
  cover: string
  imagesText: string
  visible: boolean
}

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const productId = ref(String(route.params.id || ''))
const product = ref<Product | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const previewOpen = ref(false)
const previewLoading = ref(false)
const previewMode = ref<'guest' | 'approved'>('guest')
const preview = ref<{ guest: CustomerProductPreview; approved: CustomerProductPreview } | null>(null)

const canWrite = computed(() => auth.can('product.write'))
const canPrice = computed(() => auth.admin?.role === 'owner')
const canVisibility = computed(() => auth.can('product.visibility'))
const isNew = computed(() => !productId.value)
const etlStockLocked = computed(() => auth.admin?.role === 'operator' && product.value?.stockSource === 'etl')

function emptyForm(): ProductForm {
  return {
    sku: '', name: '', brand: 'welover', category: '', categoryName: '', year: '', season: '',
    status: 'on_sale', launchDate: '', eta: '', priceYuan: 0, minOrder: 1,
    stock: 0, incoming: 0, colorsText: '', sizesText: '', material: '', sellingPoint: '',
    afterSales: '', cover: '', imagesText: '', visible: false,
  }
}

const form = reactive<ProductForm>(emptyForm())
const statusOptions = Object.entries(productStatusMeta).map(([value, meta]) => ({
  value: value as ProductStatus,
  label: meta.label,
}))

function splitList(value: string): string[] {
  return value.split(/[\n,，]/).map((item) => item.trim()).filter(Boolean)
}

function fillForm(record: Product) {
  Object.assign(form, {
    sku: record.sku || '',
    name: record.name || '',
    brand: record.brand || 'welover',
    category: record.category || '',
    categoryName: record.categoryName || '',
    year: record.year === null || record.year === undefined ? '' : String(record.year),
    season: record.season || '',
    status: record.status || 'on_sale',
    launchDate: record.launchDate || '',
    eta: record.eta || '',
    priceYuan: (Number(record.priceFen) || 0) / 100,
    minOrder: Number(record.minOrder) || 1,
    stock: Number(record.stock) || 0,
    incoming: Number(record.incoming) || 0,
    colorsText: (record.colors || []).join('，'),
    sizesText: (record.sizes || []).join('，'),
    material: record.material || '',
    sellingPoint: record.sellingPoint || '',
    afterSales: record.afterSales || '',
    cover: record.cover || '',
    imagesText: (record.images || []).join('\n'),
    visible: record.visible !== false,
  })
}

async function load() {
  if (!productId.value) return
  loading.value = true
  error.value = ''
  try {
    const result = await api.product(productId.value)
    product.value = result.product
    fillForm(result.product)
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

function validate(): boolean {
  if (!/^[A-Za-z0-9_-]{4,40}$/.test(form.sku.trim())) {
    ElMessage.warning('款号需为 4-40 位字母、数字、下划线或短横线')
    return false
  }
  if (!form.name.trim() || !form.category.trim()) {
    ElMessage.warning('请填写商品名称和品类')
    return false
  }
  if (!Number.isFinite(form.priceYuan) || form.priceYuan < 0) {
    ElMessage.warning('批发价不能小于 0')
    return false
  }
  const priceFen = Math.round(form.priceYuan * 100)
  if (Math.abs(priceFen / 100 - form.priceYuan) > 0.000001) {
    ElMessage.warning('批发价最多保留两位小数')
    return false
  }
  if (!Number.isInteger(form.minOrder) || form.minOrder < 1 || form.minOrder > 999) {
    ElMessage.warning('起批量需为 1-999 的整数')
    return false
  }
  if (!Number.isInteger(form.stock) || form.stock < -999999 || form.stock > 9999999) {
    ElMessage.warning('可售库存需为 -999999 至 9999999 的整数')
    return false
  }
  if (!Number.isInteger(form.incoming) || form.incoming < 0 || form.incoming > 9999999) {
    ElMessage.warning('待入库需为 0-9999999 的整数')
    return false
  }
  const images = splitList(form.imagesText)
  if (images.some((item) => !item.startsWith('cloud://'))) {
    ElMessage.warning('商品图片目前必须填写 cloud:// 云存储 fileID')
    return false
  }
  if (form.cover && !form.cover.startsWith('cloud://')) {
    ElMessage.warning('封面必须填写 cloud:// 云存储 fileID')
    return false
  }
  return true
}

function buildPayload(): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: form.name.trim(),
    brand: form.brand,
    category: form.category.trim(),
    categoryName: form.categoryName.trim() || form.category.trim(),
    year: form.year ? Number(form.year) : null,
    season: form.season.trim(),
    status: form.status,
    launchDate: form.launchDate,
    eta: form.eta,
    colors: splitList(form.colorsText),
    sizes: splitList(form.sizesText),
    material: form.material.trim(),
    sellingPoint: form.sellingPoint.trim(),
    afterSales: form.afterSales.trim(),
    cover: form.cover.trim(),
    images: splitList(form.imagesText),
  }
  if (canPrice.value) {
    payload.priceFen = Math.round(form.priceYuan * 100)
    payload.minOrder = form.minOrder
  }
  if (!etlStockLocked.value) {
    payload.stock = form.stock
    payload.incoming = form.incoming
  }
  if (canVisibility.value || isNew.value) payload.visible = form.visible
  if (isNew.value) payload.sku = form.sku.trim().toUpperCase()
  return payload
}

async function save() {
  if (!validate()) return
  saving.value = true
  try {
    if (isNew.value) {
      const result = await api.createProduct(buildPayload())
      productId.value = result.product._id
      product.value = result.product
      fillForm(result.product)
      ElMessage.success('商品已创建')
      await router.replace(`/products/${result.product._id}`)
    } else if (product.value) {
      const result = await api.updateProduct(productId.value, product.value.version, buildPayload())
      product.value = result.product
      fillForm(result.product)
      ElMessage.success('商品资料已保存')
    }
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    saving.value = false
  }
}

async function openPreview() {
  if (!product.value || isNew.value) return
  previewOpen.value = true
  previewLoading.value = true
  try {
    preview.value = await api.previewProduct(productId.value)
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    previewLoading.value = false
  }
}

const currentPreview = computed(() => preview.value?.[previewMode.value] || null)
const stockLevelText: Record<string, string> = { empty: '无现货', tight: '库存偏紧', enough: '库存充足' }

onMounted(load)
</script>

<template>
  <div class="page" v-loading="loading">
    <header class="page-header">
      <div>
        <ElButton text :icon="ArrowLeft" @click="router.push('/products')">返回商品列表</ElButton>
        <h1 style="margin-top: 8px">{{ isNew ? '新建商品' : '商品编辑' }}</h1>
        <p>款号是库存与排名关联键，创建后不可修改。价格以元输入，服务端按整数分保存。</p>
      </div>
      <div v-if="product" class="page-actions">
        <ElButton :icon="View" @click="openPreview">顾客视角预览</ElButton>
      </div>
    </header>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load">重新加载</ElButton>
    </ElAlert>

    <ElAlert
      v-if="!canWrite && product"
      title="当前角色只有商品查看权限，不能修改商品。"
      type="info"
      :closable="false"
      show-icon
    />
    <ElAlert
      v-if="etlStockLocked"
      title="该商品库存由同步任务维护。商品运营不能修改库存、待入库和 ETA；如需调整，请由负责人处理或先切换维护模式。"
      type="warning"
      :closable="false"
      show-icon
    />

    <template v-if="product || isNew">
      <section class="panel">
        <div class="panel-header">
          <h2>基础资料</h2>
          <span v-if="product" class="mono muted">版本 {{ product.version }}</span>
        </div>
        <ElForm :disabled="!canWrite" label-position="top" class="panel-body">
          <div class="form-grid">
            <ElFormItem label="款号（创建后不可修改）" required>
              <ElInput v-model="form.sku" :disabled="!isNew" class="mono" maxlength="40" placeholder="例如 162K197054" />
            </ElFormItem>
            <ElFormItem label="商品名称" required>
              <ElInput v-model="form.name" maxlength="80" />
            </ElFormItem>
            <ElFormItem label="品牌" required>
              <ElSelect v-model="form.brand" style="width: 100%">
                <ElOption label="welover · 极简通勤" value="welover" />
                <ElOption label="apecta · 韩系冷感极简" value="apecta" />
              </ElSelect>
            </ElFormItem>
            <ElFormItem label="品类代码" required>
              <ElInput v-model="form.category" maxlength="30" placeholder="例如 dress" />
            </ElFormItem>
            <ElFormItem label="品类显示名称">
              <ElInput v-model="form.categoryName" maxlength="30" placeholder="留空则使用品类代码" />
            </ElFormItem>
            <ElFormItem label="年份">
              <ElInput v-model="form.year" class="numeric" maxlength="4" placeholder="例如 2026" />
            </ElFormItem>
            <ElFormItem label="季节">
              <ElInput v-model="form.season" maxlength="20" placeholder="例如 秋冬" />
            </ElFormItem>
            <ElFormItem label="销售状态">
              <ElSelect v-model="form.status" style="width: 100%">
                <ElOption v-for="item in statusOptions" :key="item.value" :label="item.label" :value="item.value" />
              </ElSelect>
            </ElFormItem>
            <ElFormItem label="上架日期（用于 3/7/15 天新品口径）">
              <ElDatePicker
                v-model="form.launchDate"
                type="date"
                value-format="YYYY-MM-DD"
                format="YYYY-MM-DD"
                placeholder="选择真实上架日期"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem label="颜色（逗号或换行分隔）">
              <ElInput v-model="form.colorsText" placeholder="黑色，米灰" />
            </ElFormItem>
            <ElFormItem label="尺码（逗号或换行分隔）">
              <ElInput v-model="form.sizesText" placeholder="S，M，L" />
            </ElFormItem>
          </div>
        </ElForm>
      </section>

      <section class="panel">
        <div class="panel-header">
          <div>
            <h2>价格、库存与到货</h2>
            <p>库存变化会记录维护方式；负库存仅用于内部排查，顾客接口会按 0 展示。</p>
          </div>
        </div>
        <ElForm :disabled="!canWrite" label-position="top" class="panel-body">
          <div class="form-grid">
            <ElFormItem :label="canPrice ? '批发价（元）' : '批发价（仅负责人可修改）'">
              <ElInputNumber
                v-model="form.priceYuan"
                :disabled="!canPrice"
                :min="0"
                :max="10000000"
                :precision="2"
                :step="10"
                controls-position="right"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem :label="canPrice ? '起批量（件）' : '起批量（仅负责人可修改）'">
              <ElInputNumber
                v-model="form.minOrder"
                :disabled="!canPrice"
                :min="1"
                :max="999"
                :precision="0"
                controls-position="right"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem label="可售库存（内部可为负数）">
              <ElInputNumber
                v-model="form.stock"
                :disabled="etlStockLocked"
                :min="-999999"
                :max="9999999"
                :precision="0"
                controls-position="right"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem label="待入库件数">
              <ElInputNumber
                v-model="form.incoming"
                :disabled="etlStockLocked"
                :min="0"
                :max="9999999"
                :precision="0"
                controls-position="right"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem label="预计出货日期（ETA）">
              <ElDatePicker
                v-model="form.eta"
                type="date"
                value-format="YYYY-MM-DD"
                format="YYYY-MM-DD"
                placeholder="无明确日期可留空"
                :disabled="etlStockLocked"
                style="width: 100%"
              />
            </ElFormItem>
            <ElFormItem label="店主可见性">
              <ElSwitch
                v-model="form.visible"
                :disabled="!canVisibility || (!isNew && !canWrite)"
                active-text="审核通过后可见"
                inactive-text="隐藏"
              />
            </ElFormItem>
          </div>
        </ElForm>
      </section>

      <section class="panel">
        <div class="panel-header"><h2>图片与文案</h2></div>
        <ElForm :disabled="!canWrite" label-position="top" class="panel-body">
          <ElAlert
            title="首期图片维护使用已有私有云存储 fileID，暂未开放本地上传；存储桶不会改为公共读。"
            type="info"
            :closable="false"
            style="margin-bottom: 18px"
          />
          <div class="form-grid">
            <ElFormItem label="封面 cloud:// fileID" class="span-2">
              <ElInput v-model="form.cover" class="mono" maxlength="500" />
            </ElFormItem>
            <ElFormItem label="商品图片 fileID（每行一个，最多 9 张）" class="span-2">
              <ElInput v-model="form.imagesText" type="textarea" :rows="5" class="mono" />
            </ElFormItem>
            <ElFormItem label="面料" class="span-2">
              <ElInput v-model="form.material" maxlength="200" />
            </ElFormItem>
            <ElFormItem label="卖点" class="span-2">
              <ElInput v-model="form.sellingPoint" type="textarea" :rows="3" maxlength="1000" show-word-limit />
            </ElFormItem>
            <ElFormItem label="售后文案" class="span-2">
              <ElInput v-model="form.afterSales" type="textarea" :rows="3" maxlength="1000" show-word-limit />
            </ElFormItem>
          </div>
          <div v-if="product?.imageUrls?.length" class="image-gallery">
            <ElImage
              v-for="(url, index) in product.imageUrls"
              :key="`${url}-${index}`"
              :src="url"
              fit="cover"
              :preview-src-list="product.imageUrls.filter(Boolean)"
              preview-teleported
            />
          </div>
        </ElForm>
      </section>

      <section v-if="product" class="panel">
        <div class="panel-header">
          <div>
            <h2>排名与同步信息</h2>
            <p>只展示真实同步结果，不提供手动排名编辑。</p>
          </div>
        </div>
        <div class="panel-body">
          <div class="rank-list">
            <span class="rank-chip">7 日 #{{ product.ranks?.d7 || '—' }}</span>
            <span class="rank-chip">15 日 #{{ product.ranks?.d15 || '—' }}</span>
            <span class="rank-chip">30 日 #{{ product.ranks?.d30 || '—' }}</span>
            <span class="rank-chip">窗口截止 {{ product.rankWindowEnd || '—' }}</span>
          </div>
          <ElDescriptions :column="3" border style="margin-top: 20px">
            <ElDescriptionsItem label="库存更新">{{ formatDateTime(product.stockUpdatedAt) }}</ElDescriptionsItem>
            <ElDescriptionsItem label="排名更新">{{ formatDateTime(product.rankUpdatedAt) }}</ElDescriptionsItem>
            <ElDescriptionsItem label="价格更新">{{ formatDateTime(product.priceUpdatedAt) }}</ElDescriptionsItem>
          </ElDescriptions>
        </div>
      </section>

      <div v-if="canWrite" class="panel form-footer">
        <ElButton @click="router.push('/products')">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="save">
          {{ isNew ? '创建商品' : '保存修改' }}
        </ElButton>
      </div>
    </template>

    <ElDialog v-model="previewOpen" title="顾客视角预览" width="620px">
      <div v-loading="previewLoading">
        <ElRadioGroup v-model="previewMode" style="margin-bottom: 20px">
          <ElRadioButton value="guest">未审核游客</ElRadioButton>
          <ElRadioButton value="approved">审核通过客户</ElRadioButton>
        </ElRadioGroup>
        <template v-if="currentPreview">
          <ElAlert
            :title="previewMode === 'guest' ? '不应出现批发价、真实库存件数、待入库或 ETA。' : '仅审核通过客户可看到价格与真实库存。'"
            :type="previewMode === 'guest' ? 'warning' : 'success'"
            :closable="false"
            style="margin-bottom: 16px"
          />
          <ElDescriptions :column="2" border>
            <ElDescriptionsItem label="款号">{{ currentPreview.sku || product?.sku }}</ElDescriptionsItem>
            <ElDescriptionsItem label="新品状态">{{ currentPreview.newTagText || '—' }}</ElDescriptionsItem>
            <ElDescriptionsItem label="批发价">
              {{ previewMode === 'approved' ? formatMoney(currentPreview.priceFen) : '不可见' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="库存">
              <template v-if="previewMode === 'approved'">{{ currentPreview.stock ?? 0 }} 件</template>
              <template v-else>{{ stockLevelText[currentPreview.stockLevel || 'empty'] }}</template>
            </ElDescriptionsItem>
            <ElDescriptionsItem label="待入库">
              {{ previewMode === 'approved' ? `${currentPreview.incoming ?? 0} 件` : '不可见' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="预计出货">
              {{ previewMode === 'approved' ? (currentPreview.eta || '未提供') : '不可见' }}
            </ElDescriptionsItem>
            <ElDescriptionsItem label="真实热销名次" :span="2">
              <div v-if="currentPreview.rankList?.length" class="rank-list">
                <span v-for="rank in currentPreview.rankList" :key="rank.period" class="rank-chip">{{ rank.text }}</span>
              </div>
              <span v-else>暂无有效名次</span>
            </ElDescriptionsItem>
          </ElDescriptions>
        </template>
      </div>
    </ElDialog>
  </div>
</template>
