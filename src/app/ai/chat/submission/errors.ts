import type { Ref } from 'vue'

import { AgentSetupError, type AgentSetupProblem } from '@/app/ai/agents/setup/readiness'
import { VisionModelUnavailableError } from '@/app/ai/attachment/image/analyze'
import { nimiFailureDetail } from '@/app/ai/chat/failure'

export interface SubmissionMessages {
  openSettings: string
  requestFailed: string
  visionUnavailable: string
  cloudUnavailable: string
  runSetup: string
  agentSetup: Record<AgentSetupProblem, string>
}

export interface SubmissionErrorOptions {
  messages: Ref<SubmissionMessages>
  reportError: (message: string, action?: { label: string; run: () => void }) => void
  openModelSettings: () => void
  openSetup: () => void
}

/** Explains why a message could not be sent, with the fix when there is one. */
export function reportSubmissionError(options: SubmissionErrorOptions, error: unknown): void {
  const detail = nimiFailureDetail(error)
  console.error('Nimi chat:', detail)
  if (error instanceof AgentSetupError) {
    options.reportError(options.messages.value.agentSetup[error.problem], {
      label: options.messages.value.runSetup,
      run: options.openSetup
    })
    return
  }
  if (error instanceof VisionModelUnavailableError) {
    options.reportError(options.messages.value.visionUnavailable, {
      label: options.messages.value.openSettings,
      run: options.openModelSettings
    })
    return
  }
  options.reportError(detail ?? options.messages.value.requestFailed)
}
