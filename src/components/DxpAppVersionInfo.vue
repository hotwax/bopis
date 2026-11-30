<template>
  <div class="section-header">
    <div>
      <h1>{{ translate('App') }}</h1>
      <p class="overline">{{ translate("Version: ", { appVersion }) }}</p>
    </div>
    <div class="ion-text-end">
      <p class="overline">{{ translate("Built: ", { builtDateTime: getDateTime(appInfo.builtTime) }) }}</p>
      <ion-button v-if="updateAvailable" @click="applyUpdate" data-testid="settings-app-update-btn" fill="outline" color="dark" size="small">{{ translate("Update") }}</ion-button>
    </div>
  </div>
</template>
  
<script setup lang="ts">
import { IonButton } from '@ionic/vue';
import { DateTime } from 'luxon';
import { translate, useAppUpdate } from '@common';
import { useUserStore } from '@/store/user';

const userStore = useUserStore();

const { updateAvailable, applyUpdate } = useAppUpdate();

const appInfo = (import.meta.env.VITE_APP_VERSION_INFO ? JSON.parse(import.meta.env.VITE_APP_VERSION_INFO as string) : {}) as any;
const appVersion = appInfo.branch ? (appInfo.branch + "-" + appInfo.revision) : appInfo.tag ? appInfo.tag : "";
const getDateTime = (time: any) => time ? DateTime.fromMillis(time).setZone(userStore.currentTimeZoneId).toLocaleString(DateTime.DATETIME_MED) : "";
</script>