<script setup lang="ts">
import { ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  aiSetupDialogOpen,
  aiSetupOffersTour,
  closeAISetup
} from '@/app/ai/models/settings/onboarding/dialog'
import { openTour } from '@/app/demo/document'
import { openNimiModelSettings } from '@/app/nimi/session'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppDialogHeader, AppDialogFooter, AppDialogRoot } from '@/components/ui/dialog'

import AISetupWelcome from './AISetupWelcome.vue'
const ai = useMessages('ai')

function onOpenChange(open: boolean): void {
  if (!open) closeAISetup()
}

function chooseModel(): void {
  closeAISetup()
  openNimiModelSettings()
}

const tourOpening = ref(false)
const tourFailed = ref(false)

/**
 * The tour opens in a tab of its own; AI stays one click away in Settings. The dialog closes,
 * which marks the welcome done, only once the tour is open: a failure stays in front of the
 * person with a way to try again, and a tour that a paste or a drawing in its tab stopped
 * leaves the welcome as it was.
 */
async function takeTour(): Promise<void> {
  if (tourOpening.value) return
  tourOpening.value = true
  tourFailed.value = false
  try {
    if (await openTour()) closeAISetup()
  } catch (error) {
    console.error('[Tour] Could not open the tour:', error)
    tourFailed.value = true
  } finally {
    tourOpening.value = false
  }
}
</script>

<template>
  <AppDialogRoot
    :open="aiSetupDialogOpen"
    size="md"
    data-test-id="ai-setup-dialog"
    @update:open="onOpenChange"
  >
    <AppDialogHeader :heading="ai.aiSetupWelcomeTitle" />
    <AISetupWelcome
      :offers-tour="aiSetupOffersTour"
      :tour-opening="tourOpening"
      :tour-failed="tourFailed"
      @tour="takeTour"
    />
    <AppDialogFooter>
      <AppButton @click="closeAISetup">{{ ai.aiSetupSkip }}</AppButton>
      <AppButton color="primary" @click="chooseModel">{{ ai.selectModel }}</AppButton>
    </AppDialogFooter>
  </AppDialogRoot>
</template>
