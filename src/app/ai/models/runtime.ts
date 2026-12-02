import { createNimiLocalAppVercelLanguageModel } from '@nimiplatform/sdk-adapter-vercel-ai'
import { wrapLanguageModel } from 'ai'
import { ref } from 'vue'

import { providerKind } from '@open-pencil/core/constants'

import { modelConnection } from '@/app/ai/models/store'
import type { AIModelConnection, AIModelRole } from '@/app/ai/models/types'
import { toolImageMiddleware } from '@/app/ai/providers/tool-images'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import { captureNimiScope } from '@/app/nimi/session'
import { appCredentialServices } from '@/app/settings/credentials/app'
import {
  initializeCredentialMigration,
  providerCredentialRef
} from '@/app/settings/credentials/migration'
import type { CredentialRef, CredentialStatus } from '@/app/settings/credentials/types'

export function modelConnectionCredentialRef(connection: AIModelConnection): CredentialRef {
  return providerCredentialRef(connection.providerID, connection.credentialProfileId)
}

export async function modelConnectionCredentialStatus(
  connectionId: string
): Promise<CredentialStatus> {
  const connection = modelConnection(connectionId)
  if (!connection || providerKind(connection.providerID) === 'acp') return 'missing'
  return appCredentialServices.manager.status(modelConnectionCredentialRef(connection))
}

/** Changes whenever a model connection's key is saved or cleared, so status views can refresh. */
export const modelCredentialRevision = ref(0)

export async function setModelConnectionAPIKey(connectionId: string, value: string): Promise<void> {
  const connection = modelConnection(connectionId)
  if (!connection || providerKind(connection.providerID) === 'acp') return
  const reference = modelConnectionCredentialRef(connection)
  const key = value.trim()
  try {
    if (key) await appCredentialServices.manager.set(reference, key)
    else await appCredentialServices.manager.clear(reference)
  } finally {
    modelCredentialRevision.value++
  }
}

export async function resolveModelConnectionAPIKey(connectionId: string): Promise<string | null> {
  await initializeCredentialMigration()
  const connection = modelConnection(connectionId)
  if (!connection || providerKind(connection.providerID) === 'acp') return null
  return appCredentialServices.resolver.resolve(modelConnectionCredentialRef(connection))
}

/** The stored credential of a connection, for a model whose sign-in refreshes. */
export function modelConnectionCredentialStore(connectionId: string): ModelCredentialStore {
  return {
    load: () => resolveModelConnectionAPIKey(connectionId),
    // A refreshed sign-in is not a key change, so the open chat keeps its transport.
    save: async (value) => {
      const connection = modelConnection(connectionId)
      if (!connection) return
      await appCredentialServices.manager.set(modelConnectionCredentialRef(connection), value)
    }
  }
}

export type AIModelRuntime = {
  model: ReturnType<typeof wrapLanguageModel>
  takesImages: boolean
  signal: AbortSignal
}

/** All four editor tasks use the text capability configured for this App in Nimi. */
export async function createAIModelRuntime(_role: AIModelRole): Promise<AIModelRuntime> {
  const { client, signal } = captureNimiScope()
  const { record, revision, effectiveSelections } = await client.aiConfig.get()
  signal.throwIfAborted()
  const selection = effectiveSelections.find((item) => item.capabilityContract === 'text.generate')
  if (!selection)
    throw new Error(
      'Nimi has no effective text.generate selection. Choose a text model in Nimi settings.'
    )
  if (selection.state !== 'ready' || !selection.resource) {
    throw new Error(`Nimi text.generate: ${selection.state}. ${selection.reasons.join(', ')}`)
  }
  const resource = selection.resource
  const features =
    resource.oneofKind === 'local'
      ? resource.local.configuredFeatures
      : resource.oneofKind === 'cloud'
        ? resource.cloud.target.supportedFeatures
        : resource.oneofKind === 'external'
          ? resource.external.target.supportedFeatures
          : []
  const protectedModel = createNimiLocalAppVercelLanguageModel({
    ai: client.ai,
    executionMode: 'sync',
    ...(record
      ? {
          configuration: {
            configRef: record.configRef,
            expectedRevision: revision,
            ...(resource.oneofKind === 'local'
              ? {
                  expectedLocalLoadoutRef: resource.local.loadoutRef,
                  expectedLocalLoadoutRevision: selection.localLoadoutRevision
                }
              : {})
          }
        }
      : {})
  })
  const takesImages = features.includes('input.image')
  return {
    model: wrapLanguageModel({
      model: protectedModel,
      middleware: toolImageMiddleware(takesImages)
    }),
    takesImages,
    signal
  }
}
