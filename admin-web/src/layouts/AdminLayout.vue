<script setup lang="ts">
import { computed, ref, watch, type Component } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  DataBoard, User, Goods, Tickets, Refresh, Document, Setting, Menu as MenuIcon,
} from '@element-plus/icons-vue'
import { useAuthStore } from '@/stores/auth'
import { auth } from '@/lib/cloudbase'

interface NavItem {
  path: string
  label: string
  icon: Component
  permission: string
}

const authStore = useAuthStore()
const route = useRoute()
const router = useRouter()
const drawerOpen = ref(false)
const passwordOpen = ref(false)
const passwordSaving = ref(false)
const passwordForm = ref({ oldPassword: '', newPassword: '', confirmPassword: '' })

const navGroups = computed(() => {
  const groups = [
    {
      label: '日常工作',
      items: [
        { path: '/overview', label: '工作台', icon: DataBoard, permission: 'dashboard.read' },
        { path: '/customers', label: '客户审核', icon: User, permission: 'customer.read' },
        { path: '/products', label: '商品管理', icon: Goods, permission: 'product.read' },
        { path: '/inquiries', label: '意向单', icon: Tickets, permission: 'inquiry.read' },
      ] satisfies NavItem[],
    },
    {
      label: '数据与安全',
      items: [
        { path: '/sync', label: '数据同步', icon: Refresh, permission: 'sync.read' },
        { path: '/audit-logs', label: '操作审计', icon: Document, permission: 'audit.read' },
        { path: '/admins', label: '管理员', icon: Setting, permission: 'adminUser.manage' },
      ] satisfies NavItem[],
    },
  ]
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => authStore.can(item.permission)) }))
    .filter((group) => group.items.length)
})

const today = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric', weekday: 'short',
}).format(new Date())

watch(() => route.fullPath, () => { drawerOpen.value = false })

async function handleAccountCommand(command: string) {
  if (command === 'logout') {
    await authStore.logout()
    await router.replace('/login')
  }
  if (command === 'password') {
    passwordForm.value = { oldPassword: '', newPassword: '', confirmPassword: '' }
    passwordOpen.value = true
  }
}

async function changePassword() {
  const { oldPassword, newPassword, confirmPassword } = passwordForm.value
  if (newPassword.length < 8) {
    ElMessage.warning('新密码至少 8 位')
    return
  }
  if (newPassword !== confirmPassword) {
    ElMessage.warning('两次输入的新密码不一致')
    return
  }
  passwordSaving.value = true
  try {
    await auth.currentUser.updatePassword(newPassword, oldPassword)
    ElMessage.success('密码已修改，请妥善保管')
    passwordOpen.value = false
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '密码修改失败')
  } finally {
    passwordSaving.value = false
  }
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <div class="sidebar-brand">
        <strong>LOOK DOCK</strong>
        <span>档口业务工作台</span>
      </div>
      <nav class="sidebar-nav">
        <div v-for="group in navGroups" :key="group.label">
          <div class="nav-group-label">{{ group.label }}</div>
          <RouterLink
            v-for="item in group.items"
            :key="item.path"
            :to="item.path"
            class="nav-item"
          >
            <ElIcon><component :is="item.icon" /></ElIcon>
            <span>{{ item.label }}</span>
          </RouterLink>
        </div>
      </nav>
      <div class="sidebar-account">
        <ElDropdown trigger="click" @command="handleAccountCommand">
          <div class="sidebar-account-main" role="button" tabindex="0">
            <div class="account-avatar">{{ authStore.admin?.name?.slice(0, 1) || '管' }}</div>
            <div style="flex: 1; min-width: 0">
              <div class="account-name">{{ authStore.admin?.name || '管理员' }}</div>
              <div class="account-role">{{ authStore.roleLabel }}</div>
            </div>
          </div>
          <template #dropdown>
            <ElDropdownMenu>
              <ElDropdownItem command="password">修改密码</ElDropdownItem>
              <ElDropdownItem command="logout" divided>退出登录</ElDropdownItem>
            </ElDropdownMenu>
          </template>
        </ElDropdown>
      </div>
    </aside>

    <div class="main-shell">
      <header class="topbar">
        <div style="display: flex; align-items: center; gap: 10px">
          <ElButton
            class="mobile-menu-button"
            text
            circle
            aria-label="打开导航"
            @click="drawerOpen = true"
          >
            <ElIcon :size="20"><MenuIcon /></ElIcon>
          </ElButton>
          <span class="topbar-title">{{ route.meta.title || '管理后台' }}</span>
        </div>
        <div class="topbar-right">
          <span class="topbar-date">{{ today }}</span>
          <ElDropdown trigger="click" @command="handleAccountCommand">
            <ElButton text>{{ authStore.admin?.name || '管理员' }}</ElButton>
            <template #dropdown>
              <ElDropdownMenu>
                <ElDropdownItem command="password">修改密码</ElDropdownItem>
                <ElDropdownItem command="logout" divided>退出登录</ElDropdownItem>
              </ElDropdownMenu>
            </template>
          </ElDropdown>
        </div>
      </header>

      <main class="page-content">
        <RouterView />
      </main>
    </div>

    <ElDrawer v-model="drawerOpen" direction="ltr" size="248px" :with-header="true" title="LOOK DOCK" class="mobile-drawer">
      <nav class="sidebar-nav" style="padding-top: 8px">
        <div v-for="group in navGroups" :key="group.label">
          <div class="nav-group-label">{{ group.label }}</div>
          <RouterLink v-for="item in group.items" :key="item.path" :to="item.path" class="nav-item">
            <ElIcon><component :is="item.icon" /></ElIcon>
            <span>{{ item.label }}</span>
          </RouterLink>
        </div>
      </nav>
    </ElDrawer>

    <ElDialog v-model="passwordOpen" title="修改登录密码" width="420px">
      <ElForm label-position="top">
        <ElFormItem label="当前密码">
          <ElInput v-model="passwordForm.oldPassword" type="password" show-password autocomplete="current-password" />
        </ElFormItem>
        <ElFormItem label="新密码（至少 8 位）">
          <ElInput v-model="passwordForm.newPassword" type="password" show-password autocomplete="new-password" />
        </ElFormItem>
        <ElFormItem label="确认新密码">
          <ElInput v-model="passwordForm.confirmPassword" type="password" show-password autocomplete="new-password" />
        </ElFormItem>
      </ElForm>
      <template #footer>
        <ElButton @click="passwordOpen = false">取消</ElButton>
        <ElButton type="primary" :loading="passwordSaving" @click="changePassword">确认修改</ElButton>
      </template>
    </ElDialog>
  </div>
</template>
