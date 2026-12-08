<script setup lang="ts">
import { computed } from 'vue'

import { useLocale } from '@open-pencil/vue/i18n'

import {
  modelIssue,
  modelSnapshot as snapshot,
  nimiScope as scope,
  openNimiModelDrawer,
  refreshModelSnapshot,
  textSelection
} from '@/app/nimi/session'
import AppButton from '@/components/ui/button/AppButton.vue'

const { locale } = useLocale()
const zh = computed(() => locale.value.startsWith('zh'))
const readiness = computed(() =>
  textSelection.value?.state === 'ready'
    ? zh.value
      ? '可用'
      : 'Ready'
    : snapshot.value?.config?.capabilities.some((c) => c.capabilityContract === 'text.generate')
      ? zh.value
        ? '已配置，尚未就绪'
        : 'Configured, not ready'
      : zh.value
        ? '尚未配置'
        : 'Not configured'
)
</script>
<template>
  <section class="flex flex-col gap-3 p-4">
    <h3 class="font-semibold">{{ zh ? '设计模型' : 'Design model' }}</h3>
    <p v-if="!scope">
      {{
        zh ? '连接 Nimi Home 后选择设计模型。' : 'Connect to Nimi Home to choose a design model.'
      }}
    </p>
    <template v-else>
      <p role="status">
        {{ modelIssue || (snapshot ? readiness : zh ? '正在读取模型配置…' : 'Loading model settings…')
        }}<template v-if="textSelection?.reasons.length">
          · {{ textSelection.reasons.join(', ') }}</template
        >
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <nimi-model-pill slot-id="main" />
        <AppButton @click="openNimiModelDrawer('main')">{{
          zh ? '选择设计模型' : 'Choose design model'
        }}</AppButton>
        <AppButton variant="outline" @click="refreshModelSnapshot">{{
          zh ? '刷新' : 'Refresh'
        }}</AppButton>
      </div>
    </template>
  </section>
</template>
