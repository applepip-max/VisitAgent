import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig(({ mode }) => {
  const port = process.env.PORT || loadEnv(mode, process.cwd(), '').PORT || '3100'
  const target = `http://localhost:${port}`
  return { plugins: [vue()], server: { proxy: { '/api': target, '/chat': target } } }
})
