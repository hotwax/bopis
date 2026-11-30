import vue from '@vitejs/plugin-vue'
import { ideTraceVue } from 'chrome-ide-trace/vite'
import legacy from '@vitejs/plugin-legacy'
import path from 'path'
import { defineConfig, loadEnv } from 'vite'
import { versionInfoUtil } from '../../common/utils/versionInfoUtil'
import { commonEnvPlugin } from '../../common/vite/commonEnvPlugin'
import { appUpdatePwaOptions } from '../../common/vite/appUpdatePwa'
import pkg from './package.json'
import { VitePWA } from 'vite-plugin-pwa'
import manifest from "./manifest.json"

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const appBuild = JSON.parse(env.VITE_APP_VERSION_CONFIG).buildVersion

  return {
    base: appBuild ? `/${appBuild}/` : '/',
    build: {
      outDir: appBuild ? `dist/${appBuild}` : 'dist'
    },
    plugins: [
      commonEnvPlugin(),
      ideTraceVue(),
      vue(),
      legacy(),
      // The framework's detect-only update worker: no caching; useAppUpdate (App.vue) registers it.
      VitePWA(appUpdatePwaOptions({ manifest }))
    ],
    define: {
      'import.meta.env.VITE_APP_VERSION_INFO': JSON.stringify(JSON.stringify(versionInfoUtil.getVersionInfo(pkg.version)))
    },
    resolve: {
      dedupe: ['vue', 'vue-router', '@ionic/vue', '@ionic/vue-router', 'pinia', 'vue-i18n'],
      alias: {
        '@': path.resolve(__dirname, 'src'),
        '@common': path.resolve(__dirname, '../../common')
      },
    },
    server: {
      port: 8100
    },
    test: {
      globals: true,
      environment: 'jsdom'
    }
  }
})
