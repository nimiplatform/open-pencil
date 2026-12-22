<script setup lang="ts">
import { isNimiConnectionRequiredResult } from '@nimiplatform/app-shell'
import { templateRef } from '@vueuse/core'
import { nextTick, ref, watch } from 'vue'

import type { DocumentKind } from '@open-pencil/scene-graph'
import { errorMessage, isAbortError } from '@open-pencil/std/errors'
import { useViewportKind } from '@open-pencil/vue/editor/viewport-kind'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { openTour } from '@/app/demo/document'
import { captureNimiScope, nimiIsWebApp, requestNimiRuntime } from '@/app/nimi/session'
import { pickDesignFromPC } from '@/app/document/open-from-pc'
import { openFileInNewTab } from '@/app/tabs/open/file'
import { toast } from '@/app/shell/ui'
import { openFileDialog } from '@/app/shell/menu/use'
import { activeTab } from '@/app/tabs'
import { DOCUMENT_KIND_ICONS } from '@/components/document/kinds'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import Tip from '@/components/ui/overlay/Tip.vue'

import HomeJoinRoom from './HomeJoinRoom.vue'

const { destination = null, creatingDisabled = false } = defineProps<{
  /** The place a new design is created in, when it is not a local file. */
  destination?: string | null
  /** Home does not know yet where a new design would go, as while Cloud checks the session. */
  creatingDisabled?: boolean
}>()
const { locale } = useLocale()
const openingFromPC = ref(false)
const openingSample = ref(false)
async function openSample() {
  if (openingSample.value) return
  openingSample.value = true
  try {
    await openTour()
  } catch (error) {
    toast.error(errorMessage(error))
  } finally {
    openingSample.value = false
  }
}
function formatOpenFromPCError(error: unknown): string {
  const message = errorMessage(error)
  if (message !== 'INTEGRATION_PROVIDER_INTERRUPTED') return message
  return locale.value.startsWith('zh')
    ? '文件传输已中断。请打开主电脑上的 OpenPencil，然后重试。'
    : 'File transfer stopped. Open OpenPencil on your primary PC and try again.'
}
async function openFromPC() {
  if (openingFromPC.value) return
  const gate = requestNimiRuntime({
    feature: locale.value.startsWith('zh') ? '从主电脑打开副本' : 'Open copy from PC',
    action: 'storage'
  })
  if (isNimiConnectionRequiredResult(gate)) {
    if (!gate.prompted) {
      toast.error(
        locale.value.startsWith('zh')
          ? '请先在 Nimi 中心连接主电脑。'
          : 'Connect to your primary PC in Nimi Center first.'
      )
    }
    return
  }
  openingFromPC.value = true
  try {
    const scope = captureNimiScope()
    const file = await pickDesignFromPC(scope)
    scope.signal.throwIfAborted()
    if (file) await openFileInNewTab(file, { signal: scope.signal })
  } catch (error) {
    if (isAbortError(error)) return
    toast.error(formatOpenFromPCError(error))
  } finally {
    openingFromPC.value = false
  }
}
const emit = defineEmits<{ 'new-document': [kind: DocumentKind] }>()

/** What Home offers to create, side by side, as Figma's Home and New file tab offer theirs. */
const CREATE_CHOICES = [
  { kind: 'design', label: 'createDesign', icon: DOCUMENT_KIND_ICONS.design },
  { kind: 'board', label: 'createBoard', icon: DOCUMENT_KIND_ICONS.board },
  { kind: 'slides', label: 'createSlides', icon: DOCUMENT_KIND_ICONS.slides }
] as const satisfies ReadonlyArray<{ kind: DocumentKind; label: string; icon: unknown }>
const query = defineModel<string>({ required: true })
const menu = useMessages('menu')
const files = useMessages('files')
const { isMobile, isTouch } = useViewportKind()
const searchInput = templateRef<{ focus: (options?: FocusOptions) => void }>('searchInput')

function focusSearch(onCleanup: (cleanup: () => void) => void): void {
  // Focusing the field would raise a touch screen's keyboard over the page.
  const tab = activeTab.value
  if (isTouch.value || !tab || tab.kind === 'document') return
  const tabId = tab.id
  const previousFocus = document.activeElement
  if (previousFocus instanceof HTMLElement && previousFocus.closest('[role="tablist"]')) return
  let cancelled = false
  onCleanup(() => {
    cancelled = true
  })
  void nextTick(() => {
    if (cancelled || isTouch.value || activeTab.value?.id !== tabId) return
    if (document.activeElement !== previousFocus) return
    searchInput.value?.focus({ preventScroll: true })
  })
}

watch(
  () => activeTab.value?.id,
  (_id, _previousId, onCleanup) => focusSearch(onCleanup),
  { immediate: true, flush: 'post' }
)
</script>

<template>
  <div class="mb-4 flex flex-col gap-3 md:mb-6 xl:flex-row xl:items-center">
    <AppInput
      ref="searchInput"
      v-model="query"
      type="search"
      name="file-search"
      autocomplete="off"
      class="min-w-0 xl:flex-1"
      size="md"
      :density="isTouch ? 'comfortable' : 'compact'"
      :placeholder="isMobile ? files.searchFiles : files.searchRecentAndStorageFiles"
      :aria-label="files.searchFiles"
    >
      <template #leading><icon-lucide-search class="size-4" /></template>
    </AppInput>
    <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:contents">
      <div class="col-span-2 grid sm:col-span-1 xl:contents">
        <HomeJoinRoom :size="isTouch ? 'lg' : 'md'" />
      </div>
      <AppButton
        :size="isTouch ? 'lg' : 'md'"
        variant="outline"
        class="col-span-2 sm:col-span-1"
        data-test-id="home-open-file"
        @click="openFileDialog"
      >
        <template #leading><icon-lucide-folder-open class="size-3.5" /></template>
        {{ menu.open }}
      </AppButton>
      <AppButton v-if="nimiIsWebApp" :size="isTouch ? 'lg' : 'md'"
        variant="outline" :loading="openingSample" @click="openSample">
        {{ locale.startsWith('zh') ? '打开示例设计' : 'Open sample' }}
      </AppButton>
      <AppButton v-if="nimiIsWebApp" :size="isTouch ? 'lg' : 'md'"
        variant="outline" :loading="openingFromPC" @click="openFromPC">
        {{ locale.startsWith('zh') ? '从主电脑打开副本…' : 'Open copy from PC…' }}
      </AppButton>
      <Tip
        v-for="choice in CREATE_CHOICES"
        :key="choice.kind"
        :label="destination ? files.createIn({ place: destination }) : ''"
        :disabled="!destination"
        side="bottom"
      >
        <AppButton
          :size="isTouch ? 'lg' : 'md'"
          variant="outline"
          :data-test-id="`home-new-${choice.kind}`"
          :disabled="creatingDisabled"
          @click="emit('new-document', choice.kind)"
        >
          <template #leading><component :is="choice.icon" class="size-3.5" /></template>
          {{ files[choice.label] }}
        </AppButton>
      </Tip>
    </div>
  </div>
</template>
