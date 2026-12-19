import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/pages/LoginView.vue'),
      meta: { public: true, title: '登录' },
    },
    {
      path: '/',
      component: () => import('@/layouts/AdminLayout.vue'),
      redirect: '/overview',
      children: [
        {
          path: 'overview',
          name: 'overview',
          component: () => import('@/pages/DashboardView.vue'),
          meta: { title: '工作台', permission: 'dashboard.read' },
        },
        {
          path: 'customers',
          name: 'customers',
          component: () => import('@/pages/CustomerListView.vue'),
          meta: { title: '客户审核', permission: 'customer.read' },
        },
        {
          path: 'customers/:id',
          name: 'customer-detail',
          component: () => import('@/pages/CustomerDetailView.vue'),
          meta: { title: '客户详情', permission: 'customer.read' },
        },
        {
          path: 'products',
          name: 'products',
          component: () => import('@/pages/ProductListView.vue'),
          meta: { title: '商品管理', permission: 'product.read' },
        },
        {
          path: 'products/new',
          name: 'product-new',
          component: () => import('@/pages/ProductDetailView.vue'),
          meta: { title: '新建商品', permission: 'product.write' },
        },
        {
          path: 'products/:id',
          name: 'product-detail',
          component: () => import('@/pages/ProductDetailView.vue'),
          meta: { title: '商品编辑', permission: 'product.read' },
        },
        {
          path: 'inquiries',
          name: 'inquiries',
          component: () => import('@/pages/InquiryListView.vue'),
          meta: { title: '意向单', permission: 'inquiry.read' },
        },
        {
          path: 'inquiries/:id',
          name: 'inquiry-detail',
          component: () => import('@/pages/InquiryDetailView.vue'),
          meta: { title: '意向单详情', permission: 'inquiry.read' },
        },
        {
          path: 'sync',
          name: 'sync',
          component: () => import('@/pages/SyncView.vue'),
          meta: { title: '数据同步', permission: 'sync.read' },
        },
        {
          path: 'audit-logs',
          name: 'audit-logs',
          component: () => import('@/pages/AuditView.vue'),
          meta: { title: '操作审计', permission: 'audit.read' },
        },
        {
          path: 'admins',
          name: 'admins',
          component: () => import('@/pages/AdminUsersView.vue'),
          meta: { title: '管理员', permission: 'adminUser.manage' },
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/overview' },
  ],
})

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  await auth.initialize()

  if (to.meta.public) {
    return auth.isLoggedIn ? { name: 'overview' } : true
  }
  if (!auth.isLoggedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  const permission = to.meta.permission as string | undefined
  if (permission && !auth.can(permission)) return { name: 'overview' }
  return true
})

router.afterEach((to) => {
  document.title = `${String(to.meta.title || '管理后台')} · 镜心时装`
})

export default router
