<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { customerStatusMeta, errorMessage, formatDateTime } from '@/lib/format'
import type { Customer, CustomerInquirySummary } from '@/types'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const customer = ref<Customer | null>(null)
const inquirySummary = ref<CustomerInquirySummary | null>(null)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const id = String(route.params.id)

const canReview = computed(() => auth.can('customer.review'))
const isOwner = computed(() => auth.admin?.role === 'owner')

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await api.customer(id)
    customer.value = result.customer
    inquirySummary.value = result.inquirySummary
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

async function revealPhone() {
  if (!customer.value) return
  try {
    await ElMessageBox.confirm(
      '查看完整手机号会写入操作审计。请仅在客户核对、报货跟进等必要场景使用。',
      '查看完整手机号',
      { type: 'warning', confirmButtonText: '确认查看并记录', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  try {
    const result = await api.revealPhone(id)
    await ElMessageBox.alert(result.phone || '未记录手机号', '完整手机号 · 本次查看已审计', {
      confirmButtonText: '我知道了',
    })
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  }
}

async function review(action: 'approve' | 'reject' | 'ban' | 'restore', targetStatus?: 'approved' | 'rejected') {
  if (!customer.value) return
  const labels: Record<string, string> = {
    approve: '通过客户准入', reject: '驳回客户申请', ban: '停用该客户', restore: '恢复该客户',
  }
  const descriptions: Record<string, string> = {
    approve: '通过后，该客户可以查看批发价、真实可售库存、待入库和预计出货信息。',
    reject: '驳回后，该客户只能查看游客可见的款式信息。',
    ban: '停用后该客户将不能按已审核身份报货。此操作仅负责人可执行。',
    restore: `恢复为${targetStatus === 'rejected' ? '已驳回' : '已通过'}状态。`,
  }
  try {
    await ElMessageBox.confirm(descriptions[action], labels[action], {
      type: action === 'ban' || action === 'reject' ? 'warning' : 'success',
      confirmButtonText: '确认', cancelButtonText: '取消',
    })
  } catch {
    return
  }

  saving.value = true
  try {
    const result = await api.reviewCustomer(id, action, customer.value.version, targetStatus)
    customer.value = result.customer
    ElMessage.success('客户状态已更新')
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
    if (errorMessage(cause).includes('刷新')) await load()
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="page" v-loading="loading">
    <header class="page-header">
      <div>
        <ElButton text :icon="ArrowLeft" @click="router.push('/customers')">返回客户列表</ElButton>
        <h1 style="margin-top: 8px">客户详情</h1>
        <p>不收集地址、门店名称、联系人和备注；此页仅展示准入、手机号和最近意向摘要。</p>
      </div>
      <div v-if="customer" class="page-actions">
        <ElTag :type="customerStatusMeta[customer.status]?.type || 'info'">
          {{ customerStatusMeta[customer.status]?.label || customer.status }}
        </ElTag>
        <ElButton
          v-if="auth.can('customer.phone.read')"
          @click="revealPhone"
        >查看完整手机号</ElButton>
      </div>
    </header>

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false">
      <ElButton text type="primary" @click="load">重新加载</ElButton>
    </ElAlert>

    <template v-if="customer">
      <div class="detail-grid">
        <section class="panel">
          <div class="panel-header"><h2>注册与审核</h2></div>
          <div class="panel-body">
            <div class="profile-head">
              <ElAvatar :src="customer.avatarUrl || undefined" :size="64">
                {{ customer.phoneMasked?.slice(0, 1) || '客' }}
              </ElAvatar>
              <div>
                <div class="profile-phone numeric">{{ customer.phoneMasked || '未记录手机号' }}</div>
                <div class="soft" style="margin-top: 6px">
                  {{ customer.phoneVerified ? '微信手机号已验证' : '手动填写或未完成微信验证' }}
                </div>
              </div>
            </div>
            <ElDescriptions :column="2" border class="detail-descriptions">
              <ElDescriptionsItem label="客户编号">
                <span class="mono">{{ customer._id }}</span>
              </ElDescriptionsItem>
              <ElDescriptionsItem label="审核方式">{{ customer.approvalType || '人工审核' }}</ElDescriptionsItem>
              <ElDescriptionsItem label="注册时间">{{ formatDateTime(customer.createdAt) }}</ElDescriptionsItem>
              <ElDescriptionsItem label="资料更新">{{ formatDateTime(customer.updatedAt) }}</ElDescriptionsItem>
              <ElDescriptionsItem label="最近审核">{{ formatDateTime(customer.reviewedAt) }}</ElDescriptionsItem>
              <ElDescriptionsItem label="状态变更">{{ formatDateTime(customer.statusChangedAt) }}</ElDescriptionsItem>
              <ElDescriptionsItem label="数据版本" class="numeric">{{ customer.version }}</ElDescriptionsItem>
            </ElDescriptions>
          </div>
          <div v-if="canReview" class="form-footer">
            <ElButton
              v-if="customer.status === 'pending' || customer.status === 'rejected'"
              type="success"
              :loading="saving"
              @click="review('approve')"
            >通过准入</ElButton>
            <ElButton
              v-if="customer.status === 'pending'"
              type="danger"
              plain
              :disabled="saving"
              @click="review('reject')"
            >驳回申请</ElButton>
            <ElButton
              v-if="isOwner && customer.status === 'approved'"
              type="danger"
              :disabled="saving"
              @click="review('ban')"
            >停用客户</ElButton>
            <template v-if="isOwner && customer.status === 'banned'">
              <ElButton :loading="saving" @click="review('restore', 'rejected')">恢复为已驳回</ElButton>
              <ElButton type="success" :disabled="saving" @click="review('restore', 'approved')">恢复为已通过</ElButton>
            </template>
          </div>
        </section>

        <aside class="panel">
          <div class="panel-header"><h2>最近意向单</h2></div>
          <div class="panel-body">
            <template v-if="inquirySummary">
              <dl class="summary-list">
                <div><dt>商品行数</dt><dd>{{ inquirySummary.itemCount }}</dd></div>
                <div><dt>总件数</dt><dd>{{ inquirySummary.totalQty }}</dd></div>
                <div><dt>最近更新</dt><dd>{{ formatDateTime(inquirySummary.lastUpdatedAt) }}</dd></div>
                <div><dt>最近分享</dt><dd>{{ formatDateTime(inquirySummary.lastSharedAt) }}</dd></div>
              </dl>
              <ElButton
                v-if="auth.can('inquiry.read')"
                type="primary"
                plain
                style="width: 100%; margin-top: 20px"
                @click="router.push(`/inquiries/${inquirySummary.wishListId}`)"
              >打开意向单</ElButton>
            </template>
            <div v-else class="empty-note">该客户暂无意向单</div>
          </div>
        </aside>
      </div>
    </template>
  </div>
</template>

<style scoped>
.profile-head {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-bottom: 24px;
}

.profile-phone {
  font-size: 22px;
  font-weight: 550;
}

.detail-descriptions {
  margin-top: 4px;
}

.summary-list {
  margin: 0;
}

.summary-list div {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding: 11px 0;
  border-bottom: 1px solid var(--line);
}

.summary-list dt { color: var(--ink-soft); }
.summary-list dd { margin: 0; font-family: var(--mono); }

:deep(.detail-descriptions .el-descriptions__label) {
  width: 110px;
  color: var(--ink-soft);
  background: var(--surface-muted);
}
</style>
