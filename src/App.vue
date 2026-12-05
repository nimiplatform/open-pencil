<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { MotionConfig } from 'motion-v'
import { ConfigProvider, TooltipProvider } from 'reka-ui'
import { computed, watch } from 'vue'

import NimiConnection from '@/components/NimiConnection.vue'
import { nimiSession, nimiState } from '@/app/nimi/session'
import { useLocale } from '@open-pencil/vue/i18n'

import { useInterfaceDirection } from '@/app/i18n/direction'
import { interfaceScalePreference } from '@/app/shell/interface-scale'
import { animationsEnabled } from '@/app/shell/motion'

/**
 * What every page of the app shares: the document's language, direction, interface size, and
 * motion policy. The editor's services and dialogs belong to its layout, which embeds never load.
 */
const { locale } = useLocale()
const dir = useInterfaceDirection()
const editorView = computed(() => {
  const state = nimiState.value
  if (state?.identity.status !== 'signed-in') return null
  if (nimiSession.value?.account.kind === 'app-session') return state.webView?.viewKey
  return state.runtime.status === 'connected' ? state.identity.viewKey : null
})

// A new Web identity gets new in-memory editor stores. Saved documents remain on this device.
let admitted = false
watch([editorView, () => nimiState.value?.identity.status], ([view, identity]) => {
  if (nimiSession.value?.account.kind !== 'app-session') return
  if (view) admitted = true
  else if (admitted && identity === 'signed-out') {
    admitted = false
    window.location.reload()
  }
})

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
        <div v-if="nimiSession" class="flex h-full min-h-0 flex-col">
          <NimiConnection :in-workspace="!!editorView" />
          <main v-if="editorView" :key="editorView" class="relative min-h-0 flex-1 overflow-hidden"><RouterView /></main>

        </div>
        <RouterView v-else />
      </TooltipProvider>
    </ConfigProvider>
  </MotionConfig>
</template>
