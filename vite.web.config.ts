import { nimiWebViteConfig } from '@nimiplatform/app-tools/web'
import { defineConfig, loadEnv, mergeConfig } from 'vite'
import editorConfig from './vite.config'

export default defineConfig(async (config) => {
  const root = import.meta.dirname
  return mergeConfig(await editorConfig(config), nimiWebViteConfig({
    root, env: { ...loadEnv(config.mode, root, ''), ...process.env },
    credentialMode: 'same-origin-cookie', serve: config.command === 'serve',
    release: config.mode === 'web-release'
  }))
})
