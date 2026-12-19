import cloudbase from '@cloudbase/js-sdk'
import type { Auth as CloudbaseAuth } from '@cloudbase/js-sdk/auth'

const envId = import.meta.env.VITE_CLOUDBASE_ENV_ID
const region = import.meta.env.VITE_CLOUDBASE_REGION || 'ap-shanghai'
const publishableKey = import.meta.env.VITE_PUBLISHABLE_KEY

if (!envId || !publishableKey) {
  throw new Error('缺少 CloudBase 环境配置，请检查 admin-web/.env.local')
}

export const app = cloudbase.init({
  env: envId,
  region,
  accessKey: publishableKey,
  auth: { detectSessionInUrl: true },
})

// 使用 Auth 模块的完整声明，包含 currentUser 的资料与密码维护方法。
export const auth = app.auth as unknown as CloudbaseAuth
