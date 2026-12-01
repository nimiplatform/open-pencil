import { describe, expect, test } from 'bun:test'

import { createCloudServicesClient } from '@open-pencil/cloud/client'

import { testProviderConnection } from '@/app/ai/models/connection-test'
import { cloudModelConfig } from '@/app/ai/providers/openpencil/model'

describe('testing a saved provider entry in the Nimi App', () => {
  test('cannot send a direct provider request when Nimi is disconnected', async () => {
    let called = false
    const client = createCloudServicesClient({
      endpoint: 'https://ai.example.com',
      tokens: { token: async () => 'test-token', invalidate: () => undefined },
      fetch: async () => {
        called = true
        return Response.json({})
      }
    })
    const { config, runtime } = cloudModelConfig(client, 'test/model', 'workspace-1')
    expect((await testProviderConnection(config, runtime)).ok).toBe(false)
    expect(called).toBe(false)
  })
})
