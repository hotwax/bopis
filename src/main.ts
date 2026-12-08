import { createApp, computed, reactive } from 'vue'
import App from './App.vue'
import router from './router';

import { IonicVue } from '@ionic/vue';

/* Core CSS required for Ionic components to work properly */
import '@ionic/vue/css/core.css';

/* Basic CSS for apps built with Ionic */
import '@ionic/vue/css/normalize.css';
import '@ionic/vue/css/structure.css';
import '@ionic/vue/css/typography.css';

/* Optional CSS utils that can be commented out */
import '@ionic/vue/css/padding.css';
import '@ionic/vue/css/float-elements.css';
import '@ionic/vue/css/text-alignment.css';
import '@ionic/vue/css/text-transformation.css';
import '@ionic/vue/css/flex-utils.css';
import '@ionic/vue/css/display.css';

/* Theme variables */
import "@common/css/settings.css"
import "@common/css/theme.css"
import './theme/variables.css';

import { createDxpI18n, logger, initialiseConfig, useNotificationStore } from '@common';
import { createPinia } from 'pinia'
import piniaPluginPersistedstate from 'pinia-plugin-persistedstate'
import localeMessages from '@/locales'
import { useUserStore } from './store/user';
import { useProductStore } from './store/productStore';
import { faroUtil } from '@/utils/faroUtil';
import { logStore } from '@/utils/logStore';

const app = createApp(App)
const pinia = createPinia();
pinia.use(piniaPluginPersistedstate)

export const i18n = createDxpI18n(localeMessages)

app.use(IonicVue, {
  mode: 'md',
  innerHTMLTemplatesEnabled: true
})
  .use(logger, {
    level: import.meta.env.VITE_DEFAULT_LOG_LEVEL === "debug" ? "debug" : "info",
    afterHooks: [faroUtil.faroLoggerHook, logStore.logStoreHook]
  })
  .use(pinia)
  .use(router)
  .use(i18n);

initialiseConfig({
  postLogin: useUserStore().postLogin,
  postLogout: useUserStore().postLogout,
  preLogout: useUserStore().preLogout,
  get oms() { return useUserStore().oms },
  set oms(val) { useUserStore().oms = val },
  get appVersion() { return useUserStore().appVersion },
  set appVersion(val) { useUserStore().appVersion = val },
  get current() { return useUserStore().current },
  set current(val) { useUserStore().current = val },
  router: router
})

faroUtil.initialiseFaro({
  getContext: () => ({
    facilityId: useProductStore().getCurrentFacility?.facilityId,
    deviceId: useNotificationStore().getFirebaseDeviceId
  })
})

router.isReady().then(() => {
  app.mount('#app');
});
