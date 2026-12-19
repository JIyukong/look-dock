import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { auth } from '@/lib/cloudbase'
import { api } from '@/api/admin'
import type { Admin } from '@/types'

export const useAuthStore = defineStore('auth', () => {
  const admin = ref<Admin | null>(null)
  const permissions = ref<string[]>([])
  const initialized = ref(false)
  const loading = ref(false)
  const authError = ref('')
  let initPromise: Promise<void> | null = null
  let listenerBound = false

  const isLoggedIn = computed(() => admin.value !== null)
  const roleLabel = computed(() => ({
    owner: '负责人',
    sales: '销售',
    operator: '商品运营',
  })[admin.value?.role || 'sales'])

  function reset() {
    admin.value = null
    permissions.value = []
  }

  function bindListener() {
    if (listenerBound) return
    listenerBound = true
    auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') reset()
    })
  }

  async function loadCurrentAdmin() {
    const result = await api.getCurrentAdmin()
    admin.value = result.admin
    permissions.value = result.permissions
    authError.value = ''
  }

  async function initialize() {
    if (initialized.value) return
    if (initPromise) return initPromise
    bindListener()
    loading.value = true
    initPromise = (async () => {
      try {
        const sessionResult = await auth.getSession()
        if (sessionResult.error) throw new Error(sessionResult.error.message)
        if (!sessionResult.data?.session) {
          reset()
          return
        }
        await loadCurrentAdmin()
      } catch (error) {
        reset()
        authError.value = error instanceof Error ? error.message : '登录状态检查失败'
      } finally {
        initialized.value = true
        loading.value = false
      }
    })()
    try {
      await initPromise
    } finally {
      initPromise = null
    }
  }

  async function login(username: string, password: string) {
    loading.value = true
    authError.value = ''
    try {
      const result = await auth.signInWithPassword({ username, password })
      if (result.error) throw new Error(result.error.message)
      await loadCurrentAdmin()
      initialized.value = true
    } catch (error) {
      reset()
      const message = error instanceof Error ? error.message : '登录失败，请检查账号和密码'
      authError.value = message
      throw new Error(message)
    } finally {
      loading.value = false
    }
  }

  async function logout() {
    await auth.signOut()
    reset()
  }

  function can(permission: string) {
    return permissions.value.includes('*') || permissions.value.includes(permission)
  }

  return {
    admin, permissions, initialized, loading, authError,
    isLoggedIn, roleLabel, initialize, login, logout, can,
  }
})
