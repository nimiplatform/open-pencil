import { describe, expect, test } from 'bun:test'

import { cloudCatalogModels } from '@/app/ai/providers/openpencil/catalog'
import { settlingFetch } from '@/app/ai/providers/openpencil/model'

describe('OpenPencil Cloud catalog', () => {
  test('lists the catalog with the capabilities and context window the picker records', () => {
    const capabilities = (tools: boolean, vision: boolean) => ({ reasoning: false, tools, vision })
    const model = (id: string, tools: boolean, vision: boolean, contextTokens: number) => ({
      id,
      label: id.toUpperCase(),
      creditsPerMillionInputTokens: 1,
      creditsPerMillionOutputTokens: 1,
      contextTokens,
      capabilities: capabilities(tools, vision)
    })
    expect(
      cloudCatalogModels({
        defaultModelID: 'a',
        models: [
          model('a', true, true, 1_000_000),
          model('b', true, false, 200_000),
          model('c', false, false, 32_768)
        ]
      })
    ).toEqual([
      { id: 'a', name: 'A', contextWindow: 1_000_000, capabilities: ['tools', 'vision'] },
      { id: 'b', name: 'B', contextWindow: 200_000, capabilities: ['tools'] },
      { id: 'c', name: 'C', contextWindow: 32_768, capabilities: [] }
    ])
  })
})

describe('settlingFetch', () => {
  test('reports a request settled once its answer has been read to the end', async () => {
    let settled = 0
    const fetch = settlingFetch(
      async () => new Response('data: done\n\n'),
      () => settled++
    )
    const response = await fetch('https://ai.example.com/v1/chat/completions')
    expect(settled).toBe(0)
    expect(await response.text()).toBe('data: done\n\n')
    expect(settled).toBe(1)
  })

  test('reports a request settled when it fails or its answer is cancelled', async () => {
    let settled = 0
    const failing = settlingFetch(
      () => Promise.reject(new Error('offline')),
      () => settled++
    )
    await expect(failing('https://ai.example.com/v1/chat/completions')).rejects.toThrow('offline')
    expect(settled).toBe(1)

    const cancelled = await settlingFetch(
      async () => new Response('partial'),
      () => settled++
    )('https://ai.example.com/v1/chat/completions')
    await cancelled.body?.cancel()
    expect(settled).toBe(2)
  })
})
