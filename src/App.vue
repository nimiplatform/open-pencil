<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { MotionConfig } from 'motion-v'
import { ConfigProvider, TooltipProvider } from 'reka-ui'
import { computed, watch } from 'vue'

import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { useInterfaceDirection } from '@/app/i18n/direction'
import {
  nimiActive,
  nimiRevoked,
  nimiShell,
  nimiViewKey,
  nimiWorkspaceResetEpoch
} from '@/app/nimi/session'
import { interfaceScalePreference } from '@/app/shell/interface-scale'
import { animationsEnabled } from '@/app/shell/motion'

/**
 * What every page of the app shares: the document's language, direction, interface size, and
 * motion policy. The editor's services and dialogs belong to its layout, which embeds never load.
 */
const { locale } = useLocale()
const ai = useMessages('ai')
watch(
  [nimiShell, locale, ai],
  ([shell, language, messages]) => {
    const slots = shell?.bootstrap.aiSlots
    if (!shell || !slots) return
    const labels: Record<string, string> = {
      main: messages.modelRoleDesignDescription,
      review: messages.modelRoleReview,
      vision: messages.modelCapabilityVision,
      fast: messages.chatTitle
    }
    shell.setDeclaredSlots(
      language === 'en'
        ? slots
        : slots.map((slot) => ({ ...slot, label: labels[slot.slotId] ?? slot.label }))
    )
  },
  { immediate: true }
)

const dir = useInterfaceDirection()
const allowsGuestPreview = computed(
  () => nimiShell.value?.bootstrap.accessMode === 'guest-preview'
)
const editorMounted = computed(
  () => !nimiRevoked.value && (Boolean(nimiViewKey.value) || allowsGuestPreview.value)
)
const workspaceKey = computed(() => `workspace-${nimiWorkspaceResetEpoch.value}`)

useHead({
  titleTemplate: (title) => (title ? `${title} — OpenPencil` : 'OpenPencil'),
  htmlAttrs: {
    lang: locale,
    dir,
    'data-interface-scale': interfaceScalePreference,
    'data-motion': computed(() => (animationsEnabled.value ? 'full' : 'off'))
  }
})
</script>

<template>
  <MotionConfig :reduced-motion="animationsEnabled ? 'never' : 'always'">
    <ConfigProvider :dir="dir">
      <TooltipProvider :delay-duration="400">
        <RouterView v-if="!nimiActive" />
        <main
          v-else-if="editorMounted"
          :key="workspaceKey"
          class="relative h-full min-h-0 overflow-hidden"
        >
          <RouterView />
        </main>
      </TooltipProvider>
    </ConfigProvider>
  </MotionConfig>
</template>
