import { nimiAppVitePlugin } from '@nimiplatform/app-tools/vite'
import { defineConfig, loadEnv, mergeConfig } from 'vite'
import editorConfig from './vite.config'

export default defineConfig(async (config) => {
  const root = import.meta.dirname
  const base = await editorConfig(config)
  if (config.mode === 'nimi-web' && base.server) {
    const { host: _host, port: _port, strictPort: _strictPort, ...restServer } = base.server
    base.server = restServer
  }
  return mergeConfig(base, {
    plugins: [
      nimiAppVitePlugin({
        root,
        env: { ...loadEnv(config.mode, root, ''), ...process.env },
        credentialMode: 'same-origin-cookie',
        release: config.mode === 'web-release'
      })
    ]
  })
})
