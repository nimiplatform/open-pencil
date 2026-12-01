import { generateText } from 'ai'

import { DEADLINE_MS } from '@open-pencil/std/timing'

import { createAIModelRuntime } from '@/app/ai/models/runtime'
import type { ModelConfig, ModelProviderRuntime } from '@/app/ai/providers/types'

export type ProviderConnectionTestResult =
  | { ok: true }
  | { ok: false; reason: ProviderConnectionTestFailureReason }

export type ProviderConnectionTestFailureReason =
  | 'missing-api-key'
  | 'missing-sign-in'
  | 'missing-base-url'
  | 'missing-model'
  | 'invalid-base-url'
  | 'auth'
  | 'sign-in-expired'
  | 'plan-forbidden'
  | 'insufficient-credit'
  | 'model-not-found'
  | 'api-type'
  | 'browser-network'
  | 'network'
  | 'cloud-unavailable'
  | 'cloud-credits-exhausted'
  | 'unknown'

export async function testProviderConnection(
  _config: ModelConfig,
  _runtime?: ModelProviderRuntime
): Promise<ProviderConnectionTestResult> {
  try {
    const { model, signal } = await createAIModelRuntime('design')
    await generateText({
      model,
      prompt: 'Reply with OK.',
      maxRetries: 0,
      abortSignal: AbortSignal.any([signal, AbortSignal.timeout(DEADLINE_MS.slowRequest)])
    })
    return { ok: true }
  } catch {
    return { ok: false, reason: 'unknown' }
  }
}
