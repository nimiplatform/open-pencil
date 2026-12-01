<script setup lang="ts">
import { useHead } from '@unhead/vue'
import { MotionConfig } from 'motion-v'
import { ConfigProvider, TooltipProvider } from 'reka-ui'
import { computed } from 'vue'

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
          <NimiConnection />
          <main v-if="editorView" :key="editorView" class="relative min-h-0 flex-1 overflow-hidden"><RouterView /></main>
          <section v-else class="m-auto max-w-md p-6">
            <h1 class="text-xl font-semibold">OpenPencil</h1>
            <p>{{ locale.startsWith('zh') ? '连接 Nimi Home 后打开你的设计工作区。' : 'Connect to Nimi Home to open your design workspace.' }}</p>
          </section>
        </div>
        <RouterView v-else />
      </TooltipProvider>
    </ConfigProvider>
  </MotionConfig>
</template>
