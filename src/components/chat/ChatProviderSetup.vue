<script setup lang="ts">
import { useLocale } from '@open-pencil/vue/i18n'

import { openNimiModelDrawer } from '@/app/nimi/session'
import { openSettingsDialog } from '@/app/settings/dialog'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

const { locale } = useLocale()
function openModelSettings() {
  if (!openNimiModelDrawer('main')) openSettingsDialog('ai')
}
</script>

<template>
  <AppPlaceholder
    data-test-id="provider-setup"
    :label="locale.startsWith('zh') ? '选择可用模型以编辑设计' : 'Choose a ready model to edit with AI'"
  >
    <template #icon>
      <icon-lucide-sparkles class="size-5" />
    </template>
    <template #action>
      <AppButton
        color="primary"
        variant="solid"
        class="w-full"
        data-test-id="provider-setup-open-settings"
        @click="openModelSettings"
      >
        {{ locale.startsWith('zh') ? '模型设置' : 'Model settings' }}
      </AppButton>
    </template>
  </AppPlaceholder>
</template>
