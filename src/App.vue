<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { MotionConfig } from 'motion-v'
import { ConfigProvider, TooltipProvider } from 'reka-ui'
import { computed, watch } from 'vue'

import { useLocale } from '@open-pencil/vue/i18n'

import { useInterfaceDirection } from '@/app/i18n/direction'
import { nimiActive, nimiIsWebApp, nimiState } from '@/app/nimi/session'
import { interfaceScalePreference } from '@/app/shell/interface-scale'
import { animationsEnabled } from '@/app/shell/motion'

import iconUrl from '../assets/storefront/icon.png'

/**
 * What every page of the app shares: the document's language, direction, interface size, and
 * motion policy. The editor's services and dialogs belong to its layout, which embeds never load.
 */
const { locale } = useLocale()
const dir = useInterfaceDirection()
const editorView = computed(() => {
  const state = nimiState.value
  if (state?.identity.status !== 'signed-in') return null
  return (
    state.webView?.viewKey ??
    (state.runtime.status === 'connected' ? state.runtime.scope.viewKey : null)
  )
})

// A signed-out Web identity clears in-memory editor stores before the next admission.
let admitted = false
watch([editorView, () => nimiState.value?.identity.status], ([view, identity]) => {
  if (!nimiIsWebApp.value) return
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
        <div v-if="nimiActive" class="flex h-full min-h-0 flex-col">
          <header
            v-if="editorView"
            class="relative z-30 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-panel px-3 py-1.5 text-xs"
          >
            <div class="flex items-center gap-2">
              <img :src="iconUrl" alt="" class="size-5 rounded" />
              <nimi-model-pill slot-id="main" />
            </div>
            <nimi-status-pill variant="pill" align="end" />
          </header>
          <main v-if="editorView" :key="editorView" class="relative min-h-0 flex-1 overflow-hidden">
            <RouterView />
          </main>
        </div>
        <RouterView v-else />
      </TooltipProvider>
    </ConfigProvider>
  </MotionConfig>
</template>
