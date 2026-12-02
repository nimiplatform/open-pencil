import { expect, describe, test } from 'bun:test'

import { wrapLanguageModel } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { resolveLanguageModelID } from '@/app/ai/models/language-model'
import { toolImageMiddleware } from '@/app/ai/providers/tool-images'

describe('resolveLanguageModelID', () => {
  test('uses the selected OpenRouter model when no custom model is configured', () => {
    expect(
      resolveLanguageModelID({
        providerID: 'openrouter',
        modelID: 'anthropic/claude-sonnet-4.6',
        customModelID: ''
      })
    ).toBe('anthropic/claude-sonnet-4.6')
  })

  test('uses a custom OpenRouter model ID when provided', () => {
    expect(
      resolveLanguageModelID({
        providerID: 'openrouter',
        modelID: 'anthropic/claude-sonnet-4.6',
        customModelID: '  meta-llama/llama-3.3-70b-instruct  '
      })
    ).toBe('meta-llama/llama-3.3-70b-instruct')
  })
})

test.each([true, false])(
  'tool screenshots follow the model’s image-input support (%s)',
  async (takesImages) => {
    const captured = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('captured')
      }
    })
    const model = wrapLanguageModel({
      model: captured,
      middleware: toolImageMiddleware(takesImages)
    })
    await expect(
      model.doGenerate({
        prompt: [
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'render-1',
                toolName: 'export_image',
                output: {
                  type: 'content',
                  value: [
                    { type: 'text', text: '{"width":2}' },
                    {
                      type: 'file',
                      mediaType: 'image/png',
                      data: { type: 'data', data: 'iVBORw0KGgo=' }
                    }
                  ]
                }
              }
            ]
          }
        ]
      })
    ).rejects.toThrow('captured')
    const prompt = captured.doGenerateCalls[0]?.prompt
    if (!takesImages) {
      const serialized = JSON.stringify(prompt)
      expect(serialized).toContain('cannot view')
      expect(serialized).not.toContain('iVBOR')
      expect(prompt).toHaveLength(1)
      expect(prompt).toMatchObject([
        {
          role: 'tool',
          content: [
            {
              toolCallId: 'render-1',
              output: { type: 'text', value: expect.stringContaining('{"width":2}') }
            }
          ]
        }
      ])
      return
    }
    expect(prompt).toMatchObject([
      {
        role: 'tool',
        content: [
          {
            toolCallId: 'render-1',
            output: {
              type: 'text',
              value: '{"width":2}\nThe images follow in the next user message.'
            }
          }
        ]
      },
      {
        role: 'user',
        content: [
          { type: 'text' },
          { type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'iVBORw0KGgo=' } }
        ]
      }
    ])
  }
)
