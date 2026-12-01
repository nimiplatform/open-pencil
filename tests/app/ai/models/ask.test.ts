import { describe, expect, test } from 'bun:test'

import type { generateText, LanguageModel } from 'ai'

import { asDouble } from '@open-pencil/test-support/doubles'

import { TITLE_ANSWER } from '@/app/ai/chat/history/title'
import { askModel, type ModelAskDependencies } from '@/app/ai/models/ask'
import type { AIModelRuntime } from '@/app/ai/models/runtime'

type GenerateOptions = Parameters<typeof generateText>[0]

/** An API model that answers with `result`, on a profile that thinks hard by default. */
function apiModel(result: { text?: string; output?: unknown }) {
  const calls: GenerateOptions[] = []
  const controller = new AbortController()
  const runtime = asDouble<AIModelRuntime>({
    model: asDouble<LanguageModel>({}),
    signal: controller.signal
  })
  const dependencies: ModelAskDependencies = {
    generate: asDouble<typeof generateText>(async (options: GenerateOptions) => {
      calls.push(options)
      return result
    })
  }
  return { runtime, calls, dependencies, controller }
}

describe('asking a role’s model', () => {
  test('keeps the configured model’s text and uses its session signal', async () => {
    const api = apiModel({ text: 'A red square.' })
    expect(await askModel(api.runtime, { text: 'Describe it' }, api.dependencies)).toBe(
      'A red square.'
    )
    expect(api.calls[0]?.abortSignal).toBe(api.controller.signal)
    expect(api.calls[0]?.reasoning).toBeUndefined()
    expect(api.calls[0]?.output).toBeUndefined()
  })

  test('gives an API model’s answer in the shape asked for, as structured output', async () => {
    const api = apiModel({ output: { title: 'Pricing cards' } })
    const answer = await askModel(
      api.runtime,
      { text: 'Name it', answer: TITLE_ANSWER },
      api.dependencies
    )
    expect(answer).toEqual({ title: 'Pricing cards' })
    expect(api.calls[0]?.output).toBeDefined()
  })

  test('discards a result when its session expires while the model is answering', async () => {
    const api = apiModel({ text: 'Old reply' })
    const result = askModel(api.runtime, { text: 'Describe it' }, api.dependencies)
    api.controller.abort()
    await expect(result).rejects.toThrow()
  })
})
