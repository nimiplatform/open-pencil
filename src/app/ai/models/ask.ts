import { valibotSchema } from '@ai-sdk/valibot'
import { generateText, Output } from 'ai'
import type * as v from 'valibot'

import { anySignal } from '@open-pencil/std/timing'

import type { AIModelRuntime } from '@/app/ai/models/runtime'

/** One question for a role's model: text and images in, text out, with none of OpenPencil's tools. */
export interface ModelQuestion {
  text: string
  images?: ReadonlyArray<{ mediaType: string; data: Uint8Array }>
  /** The most an API model may answer with; its profile's limit still applies. */
  maxOutputTokens?: number
  /**
   * `off` asks an API model not to think, for an answer of a few words. A model that always
   * thinks thinks the least it can, and keeps its profile's limit to think in.
   */
  thinking?: 'off'
  signal?: AbortSignal
}

/** Structured answer used by reviews and conversation titles. */
export interface ModelAnswer<T> {
  schema: v.GenericSchema<unknown, T>
  /** The structured output's name, for providers that take one. */
  name: string
}

/** What asking reaches outside the app, which tests replace. */
export interface ModelAskDependencies {
  generate?: typeof generateText
}

export async function askModel(
  runtime: AIModelRuntime,
  question: ModelQuestion,
  dependencies?: ModelAskDependencies
): Promise<string>
export async function askModel<T>(
  runtime: AIModelRuntime,
  question: ModelQuestion & { answer: ModelAnswer<T> },
  dependencies?: ModelAskDependencies
): Promise<T>
export async function askModel<T>(
  runtime: AIModelRuntime,
  question: ModelQuestion & { answer?: ModelAnswer<T> },
  { generate = generateText }: ModelAskDependencies = {}
): Promise<string | T> {
  const { text, images = [], signal, answer } = question
  const request = {
    model: runtime.model,
    abortSignal: signal ? anySignal([runtime.signal, signal]) : runtime.signal,
    maxRetries: 0,
    maxOutputTokens: question.maxOutputTokens,
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, text },
          ...images.map((image) => ({ type: 'file' as const, ...image }))
        ]
      }
    ]
  }
  if (!answer) {
    const { text } = await generate(request)
    request.abortSignal.throwIfAborted()
    return text
  }
  const { output } = await generate({
    ...request,
    output: Output.object({ schema: valibotSchema(answer.schema), name: answer.name })
  })
  request.abortSignal.throwIfAborted()
  return output
}
