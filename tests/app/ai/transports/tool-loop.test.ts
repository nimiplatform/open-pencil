import 'fake-indexeddb/auto'
import { expect, spyOn, test } from 'bun:test'

import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { createDeferred } from '@open-pencil/std/async'

import { compactionMessage } from '@/app/ai/chat/compaction/marker'
import { currentRun } from '@/app/ai/reply/run'
import type { Skill } from '@/app/ai/skills/types'
import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'
import * as figmaFactory from '@/app/automation/bridge/figma-factory'
import { createEditorStore } from '@/app/editor/session/create'

import { skillFixture } from '#tests/helpers/chat/skills'
import { MOCK_USAGE } from '#tests/helpers/chat/usage'
function replyModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: null,
        chunkDelayInMs: null,
        chunks: [
          { type: 'text-start', id: 'reply' },
          { type: 'text-delta', id: 'reply', delta: 'Done' },
          { type: 'text-end', id: 'reply' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: undefined },
            usage: MOCK_USAGE
          }
        ]
      })
    })
  })
}

async function send(transport: ReturnType<typeof createToolLoopTransport>): Promise<void> {
  const stream = await transport.sendMessages({
    trigger: 'submit-message',
    chatId: 'thinking-level',
    messageId: undefined,
    abortSignal: undefined,
    messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }]
  })
  const reader = stream.getReader()
  try {
    while (!(await reader.read()).done);
  } finally {
    reader.releaseLock()
  }
}

test('a managed model receives no provider-specific controls', async () => {
  const store = createEditorStore()
  const model = replyModel()
  try {
    const transport = createToolLoopTransport({
      store,
      model,
      effectiveModelID: 'text.generate',
      signal: new AbortController().signal
    })
    await send(transport)
    expect(model.doStreamCalls).toHaveLength(1)
    expect(model.doStreamCalls[0]?.providerOptions ?? {}).toEqual({})
    expect(model.doStreamCalls[0]?.maxOutputTokens).toBeUndefined()
  } finally {
    store.dispose()
  }
})

test('enabled skills reach the model as a listing and the tools that load them', async () => {
  const store = createEditorStore()
  const model = replyModel()
  // Each message reads the skills again; the second finds none left.
  const reads: Skill[][] = [[skillFixture()], []]
  let enabled: Skill[] = []
  try {
    const transport = createToolLoopTransport({
      store,
      signal: new AbortController().signal,
      model,
      effectiveModelID: 'claude-test',

      skills: {
        refresh: async () => {
          enabled = reads.shift() ?? []
        },
        enabled: () => enabled
      }
    })
    await send(transport)
    await send(transport)
    const [withSkills, without] = model.doStreamCalls.map((call) => ({
      system: call.prompt.flatMap((message) =>
        message.role === 'system' ? [message.content] : []
      ),
      tools: (call.tools ?? []).map((tool) => tool.name)
    }))
    expect(withSkills?.system.join('\n')).toContain('<name>grid</name>')
    expect(withSkills?.tools).toEqual(expect.arrayContaining(['load_skill', 'read_skill_file']))
    expect(without?.system.join('\n')).not.toContain('<name>grid</name>')
    expect(without?.tools).not.toContain('load_skill')
  } finally {
    store.dispose()
  }
})

test('skills the user runs only by name are neither listed nor loadable', async () => {
  const store = createEditorStore()
  const model = replyModel()
  const manual = skillFixture({ name: 'release', modelInvocable: false })
  try {
    const transport = createToolLoopTransport({
      store,
      signal: new AbortController().signal,
      model,
      effectiveModelID: 'claude-test',

      skills: { refresh: async () => undefined, enabled: () => [manual] }
    })
    await send(transport)
    const [call] = model.doStreamCalls
    expect((call?.tools ?? []).map((tool) => tool.name)).not.toContain('load_skill')
    expect(JSON.stringify(call?.prompt)).not.toContain('release')
  } finally {
    store.dispose()
  }
})

test('a waiting message ends the run once the current tool calls finish', async () => {
  const previousTools = aiToolOverrides.value
  const store = createEditorStore()
  const factory = spyOn(figmaFactory, 'makeFigmaFromStore').mockImplementation(
    (editor) => new FigmaAPI(editor.graph)
  )
  let calls = 0
  const model = new MockLanguageModelV4({
    doStream: async () => {
      calls++
      return {
        stream: simulateReadableStream({
          initialDelayInMs: null,
          chunkDelayInMs: null,
          chunks: [
            {
              type: 'tool-call',
              toolCallId: `call-${calls}`,
              toolName: 'get_selection',
              input: '{}'
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage: MOCK_USAGE
            }
          ]
        })
      }
    }
  })
  let waiting = false
  try {
    aiToolOverrides.value = {}
    const transport = createToolLoopTransport({
      store,
      signal: new AbortController().signal,
      model,
      effectiveModelID: 'test',

      yieldWhen: () => waiting
    })
    waiting = true
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'steer',
      messageId: undefined,
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Inspect' }] }],
      abortSignal: undefined
    })
    const reader = stream.getReader()
    const types: string[] = []
    try {
      while (true) {
        const next = await reader.read()
        if (next.done) break
        types.push(next.value.type)
      }
    } finally {
      reader.releaseLock()
    }
    // One model step: its tool call ran and has its result, then the run gave way.
    expect(calls).toBe(1)
    expect(types).toContain('tool-output-available')
  } finally {
    aiToolOverrides.value = previousTools
    factory.mockRestore()
    store.dispose()
  }
})

test('a compacted conversation reaches the model as its summary and what followed it', async () => {
  const store = createEditorStore()
  let prompt: unknown
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      prompt = options.prompt
      return replyModel().doStream(options)
    }
  })
  try {
    const transport = createToolLoopTransport({
      store,
      signal: new AbortController().signal,
      model,
      effectiveModelID: 'claude-test'
    })
    const marker = compactionMessage({
      summary: 'Built the hero.',
      trigger: 'manual',
      tokensBefore: 5000
    })
    const stream = await transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'compacted',
      messageId: undefined,
      abortSignal: undefined,
      messages: [
        { id: 'old', role: 'user', parts: [{ type: 'text', text: 'Make a hero section' }] },
        { id: 'reply', role: 'assistant', parts: [{ type: 'text', text: 'Hero is done' }] },
        marker,
        { id: 'new', role: 'user', parts: [{ type: 'text', text: 'Now a footer' }] }
      ]
    })
    const chunks: unknown[] = []
    const reader = stream.getReader()
    for (let read = await reader.read(); !read.done; read = await reader.read())
      chunks.push(read.value)
    const sent = JSON.stringify(prompt)
    expect(sent).toContain('Built the hero.')
    expect(sent).toContain('Now a footer')
    expect(sent).not.toContain('Make a hero section')
    expect(sent).not.toContain('Hero is done')
    // The reply keeps what its last request held, for the context meter.
    expect(chunks).toContainEqual(
      expect.objectContaining({
        type: 'finish',
        messageMetadata: {
          usage: {
            contextTokens: 2,
            firstRequestTokens: 1,
            inputTokens: 1,
            outputTokens: 1,
            cacheReadTokens: null
          }
        }
      })
    )
  } finally {
    store.dispose()
  }
})

test('Stop ends a reply whose context-limit lookup has not answered', async () => {
  const store = createEditorStore()
  try {
    const transport = createToolLoopTransport({
      store,
      signal: new AbortController().signal,
      model: replyModel(),
      effectiveModelID: 'test',

      // The model catalog never answers.
      contextLimits: () => createDeferred<null>().promise
    })
    const controller = new AbortController()
    const sent = transport.sendMessages({
      trigger: 'submit-message',
      chatId: 'stalled',
      messageId: undefined,
      abortSignal: controller.signal,
      messages: [{ id: 'user', role: 'user', parts: [{ type: 'text', text: 'Hello' }] }]
    })
    await Promise.resolve()
    expect(currentRun(store).active).toBe(true)
    controller.abort()
    await sent
    expect(currentRun(store).active).toBe(false)
  } finally {
    store.dispose()
  }
})
