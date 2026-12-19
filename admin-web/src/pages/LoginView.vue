<script setup lang="ts">
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'

const authStore = useAuthStore()
const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const submitting = ref(false)
const errorText = ref('')

async function submit() {
  if (!username.value.trim() || !password.value) {
    errorText.value = '请输入管理员账号和密码'
    return
  }
  submitting.value = true
  errorText.value = ''
  try {
    await authStore.login(username.value.trim(), password.value)
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/overview'
    const safeRedirect = redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/overview'
    await router.replace(safeRedirect)
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '登录失败'
  } finally {
    submitting.value = false
  }
}

function contactOwner() {
  ElMessage.info('请联系负责人在 CloudBase 用户管理中重置密码')
}
</script>

<template>
  <div class="login-page">
    <section class="login-brand">
      <div class="login-wordmark">welover / apecta</div>
      <div class="login-statement">
        <h1>让每一次报货，<br />都有清楚的回应。</h1>
        <p>客户准入、商品资料、库存到货与销售跟进集中处理。<br />这里不处理线上支付，也不把意向单当成真实订单。</p>
      </div>
      <div class="login-foot">镜心时装 · 内部业务系统</div>
    </section>

    <section class="login-form-side">
      <div class="login-form-wrap">
        <h2>管理员登录</h2>
        <p>仅面向已授权的负责人、销售和商品运营。</p>
        <ElAlert
          v-if="errorText || authStore.authError"
          :title="errorText || authStore.authError"
          type="error"
          :closable="false"
          show-icon
          style="margin-bottom: 20px"
        />
        <ElForm label-position="top" @submit.prevent="submit">
          <ElFormItem label="账号">
            <ElInput
              v-model="username"
              size="large"
              autocomplete="username"
              placeholder="请输入管理员账号"
              @keyup.enter="submit"
            />
          </ElFormItem>
          <ElFormItem label="密码">
            <ElInput
              v-model="password"
              size="large"
              type="password"
              show-password
              autocomplete="current-password"
              placeholder="请输入登录密码"
              @keyup.enter="submit"
            />
          </ElFormItem>
          <ElButton type="primary" :loading="submitting" @click="submit">进入工作台</ElButton>
        </ElForm>
        <div class="login-security">
          登录状态用于核验管理员身份。查看完整手机号等敏感操作会留下审计记录。
          <ElButton link type="primary" style="padding: 0; margin-top: 8px" @click="contactOwner">
            忘记密码？联系负责人重置
          </ElButton>
        </div>
      </div>
    </section>
  </div>
</template>
