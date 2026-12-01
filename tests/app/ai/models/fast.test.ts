import { expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { fastTasksRuntime } from '@/app/ai/models/fast'
import type { AIModelRuntime } from '@/app/ai/models/runtime'

test('names a conversation through the Fast task on the captured Nimi route', async () => {
  const held = asDouble<AIModelRuntime>({ signal: new AbortController().signal })
  const roles: string[] = []
  const result = await fastTasksRuntime(async (role) => {
    roles.push(role)
    return held
  })
  expect(result).toBe(held)
  expect(roles).toEqual(['fast'])
})

test('the conversation keeps its original title when Nimi is disconnected', async () => {
  expect(await fastTasksRuntime()).toBeNull()
})
