import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('@cloudbase')) return 'cloudbase'
          if (id.includes('element-plus') || id.includes('@element-plus')) return 'element'
          if (/node_modules[/\\](vue|vue-router|pinia|@vue)[/\\]/.test(id)) return 'vue-vendor'
          return undefined
        },
      },
    },
  },
})
