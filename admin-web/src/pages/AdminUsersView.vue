<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { RefreshRight } from '@element-plus/icons-vue'
import { api } from '@/api/admin'
import { useAuthStore } from '@/stores/auth'
import { errorMessage, formatDateTime } from '@/lib/format'
import type { Admin, Role } from '@/types'

const auth = useAuthStore()
const admins = ref<Admin[]>([])
const loading = ref(false)
const error = ref('')
const page = ref(1)
const pageSize = ref(20)
const hasMore = ref(false)
const editOpen = ref(false)
const saving = ref(false)
const currentId = ref('')
const form = reactive<{ name: string; role: Role; status: 'active' | 'disabled'; version: number }>({
  name: '', role: 'sales', status: 'active', version: 1,
})

const roleMeta: Record<Role, { label: string; description: string; type: 'success' | 'warning' | 'info' }> = {
  owner: { label: '负责人', description: '全部权限，含价格、停用客户、分享撤销、审计和管理员管理', type: 'success' },
  sales: { label: '销售', description: '客户审核、查看手机号、商品信息和意向跟进', type: 'warning' },
  operator: { label: '商品运营', description: '商品资料、可见性和同步批次；不能改价或起批量', type: 'info' },
}

async function load(targetPage = page.value) {
  loading.value = true
  error.value = ''
  try {
    const result = await api.admins({ page: targetPage, pageSize: pageSize.value })
    admins.value = result.list
    hasMore.value = result.hasMore
    page.value = result.page
  } catch (cause) {
    error.value = errorMessage(cause)
  } finally {
    loading.value = false
  }
}

function openEdit(admin: Admin) {
  currentId.value = admin._id
  form.name = admin.name
  form.role = admin.role
  form.status = admin.status
  form.version = admin.version || 1
  editOpen.value = true
}

async function save() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写显示名称')
    return
  }
  saving.value = true
  try {
    const result = await api.updateAdmin(currentId.value, form.version, {
      name: form.name.trim(),
      role: form.role,
      status: form.status,
    })
    const target = admins.value.find((item) => item._id === currentId.value)
    if (target) Object.assign(target, result.admin)
    editOpen.value = false
    ElMessage.success('管理员信息已更新')
  } catch (cause) {
    ElMessage.error(errorMessage(cause))
  } finally {
    saving.value = false
  }
}

onMounted(() => load(1))
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>管理员</h1>
        <p>角色决定可用操作。可信 UID 与 CloudBase 登录身份在服务端匹配，浏览器不能提交 UID 或角色绕过校验。</p>
      </div>
      <ElButton :icon="RefreshRight" :loading="loading" @click="load(page)">刷新</ElButton>
    </header>

    <ElAlert
      title="首期新增管理员账号仍需受控初始化：在 CloudBase 用户管理创建账号，再把可信 UID 绑定到 admin_users。当前页面负责名称、角色和启停，不提供公开自助注册。"
      type="info"
      :closable="false"
      show-icon
    />

    <ElAlert v-if="error" :title="error" type="error" show-icon :closable="false" />

    <section class="role-grid">
      <div v-for="(meta, role) in roleMeta" :key="role" class="panel">
        <ElTag :type="meta.type" size="small">{{ meta.label }}</ElTag>
        <p>{{ meta.description }}</p>
      </div>
    </section>

    <section class="panel table-panel" v-loading="loading">
      <ElTable :data="admins" row-key="_id" style="width: 100%">
        <ElTableColumn label="管理员" min-width="160">
          <template #default="{ row }">
            <div class="cell-main">{{ row.name }}</div>
            <div v-if="row._id === auth.admin?._id" class="cell-sub">当前登录账号</div>
          </template>
        </ElTableColumn>
        <ElTableColumn label="角色" width="120">
          <template #default="{ row }">
            <ElTag :type="roleMeta[row.role as Role]?.type || 'info'" size="small">
              {{ roleMeta[row.role as Role]?.label || row.role }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="状态" width="100">
          <template #default="{ row }">
            <ElTag :type="row.status === 'active' ? 'success' : 'info'" size="small">
              {{ row.status === 'active' ? '启用' : '停用' }}
            </ElTag>
          </template>
        </ElTableColumn>
        <ElTableColumn label="最近登录" min-width="150">
          <template #default="{ row }">{{ formatDateTime(row.lastLoginAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="创建时间" min-width="150">
          <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
        </ElTableColumn>
        <ElTableColumn label="操作" width="90" fixed="right">
          <template #default="{ row }"><ElButton text type="primary" @click="openEdit(row)">编辑</ElButton></template>
        </ElTableColumn>
        <template #empty><div class="empty-note">暂无管理员</div></template>
      </ElTable>
      <div v-if="admins.length || page > 1" class="table-pagination">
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

    <ElDialog v-model="editOpen" title="编辑管理员" width="460px">
      <ElForm label-position="top">
        <ElFormItem label="显示名称" required>
          <ElInput v-model="form.name" maxlength="30" />
        </ElFormItem>
        <ElFormItem label="角色">
          <ElSelect v-model="form.role" style="width: 100%">
            <ElOption v-for="(meta, role) in roleMeta" :key="role" :label="meta.label" :value="role" />
          </ElSelect>
        </ElFormItem>
        <ElFormItem label="状态">
          <ElRadioGroup v-model="form.status">
            <ElRadio value="active">启用</ElRadio>
            <ElRadio value="disabled">停用</ElRadio>
          </ElRadioGroup>
        </ElFormItem>
        <ElAlert
          v-if="currentId === auth.admin?._id"
          title="不能停用自己，也不能移除自己的负责人角色；系统至少保留一个启用状态的负责人。"
          type="warning"
          :closable="false"
        />
      </ElForm>
      <template #footer>
        <ElButton @click="editOpen = false">取消</ElButton>
        <ElButton type="primary" :loading="saving" @click="save">保存</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<style scoped>
.role-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.role-grid .panel { padding: 16px 18px; }
.role-grid p { margin: 12px 0 0; color: var(--ink-soft); font-size: 12px; line-height: 1.7; }

@media (max-width: 760px) {
  .role-grid { grid-template-columns: 1fr; }
}
</style>
