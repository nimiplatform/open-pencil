<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { openNimiModelSettings } from '@/app/nimi/session'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

const ai = useMessages('ai')
</script>

<template>
  <AppPlaceholder data-test-id="provider-setup" :label="ai.aiSetupWelcomeAITitle">
    <template #icon>
      <icon-lucide-sparkles class="size-5" />
    </template>
    <template #action>
      <AppButton
        color="primary"
        variant="solid"
        class="w-full"
        data-test-id="provider-setup-open-settings"
        @click="openNimiModelSettings()"
      >
        {{ ai.selectModel }}
      </AppButton>
    </template>
  </AppPlaceholder>
</template>
