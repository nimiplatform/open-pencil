import { expect, test } from 'bun:test'

import { createAIModelRuntime } from '@/app/ai/models/runtime'

import { mockTauriIPC } from '#tests/helpers/tauri/mocks'

test('asking for a design model never starts a native agent when Nimi is disconnected', async () => {
  const commands: string[] = []
  await mockTauriIPC((command) => {
    commands.push(command)
    return null
  })
  await expect(createAIModelRuntime('design')).rejects.toThrow('Nimi Home')
  expect(commands).not.toContain('host_start')
})
