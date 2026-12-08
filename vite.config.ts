import { globSync, readFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import process from 'node:process'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import IconsResolver from 'unplugin-icons/resolver'
import Icons from 'unplugin-icons/vite'
import Components from 'unplugin-vue-components/vite'
import { defineConfig, loadEnv } from 'vite'
import {
  parseAppManifestV2,
  projectShellBootstrapFromManifest
} from '@nimiplatform/app-tools/vite'

import { ensureBrandAssets } from '@open-pencil/brand-tools'
import { openPencil } from '@open-pencil/core/node/vite'

import packageJson from './package.json'
import { viteBuildTarget } from './src/app/shell/support/baseline'
import { createOpenPencilAliases } from './vite/aliases'
import {
  localAutomationRoute,
  localAutomationToken,
  openPencilAutomationPlugin
} from './vite/automation'
import { bootSplashPlugin } from './vite/boot-splash'
import { cloudSitePlugin } from './vite/cloud-site'
import { donationDefine } from './vite/funding'
import { aiIconCollection } from './vite/icons'
import { inlineScriptPlugin } from './vite/inline-script'
import { metricsBrandPlugin } from './vite/metrics'
import { chunkFileNames, openPencilPwaPlugin } from './vite/pwa'
import { rawMarkdownPlugin } from './vite/raw-markdown'
import { createDevServerOptions } from './vite/server'
import { thirdPartyNoticesPlugin } from './vite/third-party-notices'

const host = process.env.TAURI_DEV_HOST
const automationRoute = localAutomationRoute(host)

export default defineConfig(async ({ command, mode }) => {
  // `--mode cloud` builds what a Cloud server serves on its own address: the editor and the
  // server's own pages (`pages/cloud.html`).
  const nimiWeb = mode === 'nimi-web' || mode === 'web-release'
  const nimiDesktop = mode === 'nimi-desktop'
  const nimi = nimiDesktop || nimiWeb
  const cloudSite = mode === 'cloud'
  // `--mode metrics` builds only the metrics dashboard (`pages/metrics.html`) for the feedback Worker,
  // which serves it under /admin behind Cloudflare Access.
  const metrics = mode === 'metrics'
  const env = loadEnv(mode, __dirname, 'VITE_')
  // `VITE_OPENPENCIL_CLOUD=off` builds the editor without OpenPencil Cloud.
  const cloud = env.VITE_OPENPENCIL_CLOUD !== 'off'
  // Agents automate the editor's own development server; a Cloud site, built or served, has none.
  const automation = !metrics && !cloudSite && !nimi
  await ensureBrandAssets(['web'])
  const outDir = metrics ? 'dist-metrics/admin' : cloudSite ? 'dist-cloud' : nimiWeb ? 'dist-web' : 'dist'
  return {
    resolve: {
      alias: createOpenPencilAliases(__dirname, { cloud })
    },
    define: {
      ...(nimiDesktop
        ? {
            __NIMI_APP_SHELL_BOOTSTRAP__: JSON.stringify(
              projectShellBootstrapFromManifest(
                parseAppManifestV2(readFileSync(resolve(__dirname, 'nimi.app.yaml'), 'utf8')),
                { carrier: 'native' }
              )
            )
          }
        : {}),
      __OPENPENCIL_APP_VERSION__: JSON.stringify(packageJson.version),
      __OPENPENCIL_CLOUD__: JSON.stringify(cloud),
      __OPENPENCIL_CLOUD_SITE__: JSON.stringify(cloudSite),
      ...donationDefine(__dirname),
      __OPENPENCIL_OFFICIAL_CLOUD_URL__: JSON.stringify(
        env.VITE_OPENPENCIL_OFFICIAL_CLOUD_URL ?? null
      ),
      __OPENPENCIL_LOCAL_AUTOMATION_TOKEN__: JSON.stringify(
        automation ? localAutomationToken(command) : null
      ),
      __OPENPENCIL_LOCAL_AUTOMATION_URL__: JSON.stringify(automationRoute.browserURL),
      __OPENPENCIL_LOCAL_AUTOMATION_HTTP_URL__: JSON.stringify(
        automationRoute.browserURL.replace(/^ws/, 'http')
      )
    },
    // Dependencies found only after the page loads, such as dynamic browser fixtures and semver
    // behind the campaigns, would make the optimizer reload the page mid-test or mid-story.
    optimizeDeps: { include: ['ai/test', 'semver'] },
    plugins: [
      nimi && {
        name: 'open-pencil-nimi-entry',
        transformIndexHtml: { order: 'pre', handler(html) {
          return html.replace('/src/main.ts', nimiWeb ? '/src/main.web.ts' : '/src/main.desktop.ts')
        } }
      },
      nimi && {
        name: 'open-pencil-nimi-public-assets',
        apply: 'build',
        generateBundle() {
          // Provider OAuth callbacks are part of the upstream standalone site.
          const publicDir = resolve(__dirname, 'public')
          const artwork = globSync(['brand/*', 'apple-touch-icon.png', 'favicon.ico', 'demo.fig'], { cwd: publicDir })
          for (const name of artwork) {
            this.emitFile({ type: 'asset', fileName: name.split(sep).join('/'), source: readFileSync(resolve(publicDir, name)) })
          }
        }
      },
      rawMarkdownPlugin(),
      inlineScriptPlugin(),
      bootSplashPlugin({
        entry: resolve(__dirname, 'src/splash/theme.ts'),
        pages: ['index.html', 'cloud.html', 'metrics.html']
      }),
      tailwindcss(),
      // Not added to the page: Core loads behind the support gate, so the app's canvas module,
      // which `boot.ts` loads, imports @open-pencil/core/runtime-assets/install itself.
      openPencil({ inject: false }),
      Icons({ compiler: 'vue3', customCollections: { ai: aiIconCollection() } }),
      Components({ resolvers: [IconsResolver({ prefix: 'icon', customCollections: ['ai'] })] }),
      automation ? openPencilAutomationPlugin(command, host) : undefined,
      vue({
        template: {
          compilerOptions: {
            isCustomElement: (tag) => tag.startsWith('nimi-')
          }
        }
      }),
      metrics ? metricsBrandPlugin((outDir) => resolve(outDir, '..')) : openPencilPwaPlugin(nimi),
      cloudSite ? cloudSitePlugin() : undefined,
      thirdPartyNoticesPlugin(__dirname, resolve(__dirname, outDir))
    ],
    clearScreen: false,
    // A Cloud server routes its own pages and falls back to the editor itself, so a development
    // server it takes files from answers only the files it has. Its dependency cache is its own,
    // so it runs beside the editor's development server in the same checkout.
    appType: cloudSite ? 'mpa' : 'spa',
    cacheDir: nimiWeb ? 'node_modules/.vite-nimi-web' : cloudSite ? 'node_modules/.vite-cloud' : undefined,
    publicDir: metrics ? false : 'public',
    base: metrics ? '/admin/' : '/',
    build: {
      // Syntax is lowered to the supported browser baseline; APIs are not polyfilled.
      target: viteBuildTarget(),
      copyPublicDir: !nimi,
      chunkSizeWarningLimit: 2500,
      // `check:bundle` reads the chunk graph from it.
      manifest: true,
      // Official releases upload their maps to PostHog for error reports, then remove them
      // (`tools/release/release-packages/src/sourcemaps/publish.ts`); no chunk links one.
      sourcemap: !metrics && env.VITE_OPENPENCIL_FEEDBACK === 'on' ? 'hidden' : false,
      outDir,
      rolldownOptions: {
        // The desktop Software Update and permission windows and a deck's presenter window are their own
        // pages; a Cloud server adds its own pages beside the editor, and the metrics dashboard builds
        // alone.
        input: metrics
          ? { metrics: resolve(__dirname, 'pages/metrics.html') }
          : cloudSite
            ? {
                main: resolve(__dirname, 'index.html'),
                cloud: resolve(__dirname, 'pages/cloud.html'),
                presenter: resolve(__dirname, 'pages/presenter.html')
              }
            : {
                main: resolve(__dirname, 'index.html'),
                ...(nimiWeb ? {} : {
                  updater: resolve(__dirname, 'pages/updater.html'),
                  permission: resolve(__dirname, 'pages/permission.html')
                }),
                presenter: resolve(__dirname, 'pages/presenter.html')
              },
        output: mode === 'web-release' ? {} : { chunkFileNames }
      }
    },
    server: createDevServerOptions(
      host,
      __dirname,
      cloudSite ? process.env.PORTLESS_URL : undefined
    )
  }
})
