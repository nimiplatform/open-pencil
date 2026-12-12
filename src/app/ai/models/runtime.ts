import { createNimiLocalAppVercelLanguageModel } from '@nimiplatform/sdk-adapter-vercel-ai'
import { wrapLanguageModel } from 'ai'
import { ref } from 'vue'

import { providerKind } from '@open-pencil/core/constants'
import { messageStores } from '@open-pencil/vue/i18n'

import { modelConnection } from '@/app/ai/models/store'
import type { AIModelConnection, AIModelRole } from '@/app/ai/models/types'
import { toolImageMiddleware } from '@/app/ai/providers/tool-images'
import type { ModelCredentialStore } from '@/app/ai/providers/types'
import { NIMI_MAIN_SLOT_ID, captureNimiScope } from '@/app/nimi/session'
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

export async function createAIModelRuntime(role: AIModelRole): Promise<AIModelRuntime> {
  const { client, signal } = captureNimiScope()
  let slotId = role === 'design' ? NIMI_MAIN_SLOT_ID : role
  let snapshot = await client.aiConfig.get({ slotId })
  signal.throwIfAborted()

  // An unassigned role inherits Design. Never reroute a blocked or unavailable choice.
  if (
    slotId !== NIMI_MAIN_SLOT_ID &&
    snapshot.config === null &&
    !snapshot.effectiveSelections.length
  ) {
    slotId = NIMI_MAIN_SLOT_ID
    snapshot = await client.aiConfig.get({ slotId })
    signal.throwIfAborted()
  }
  const { revision, effectiveSelections } = snapshot
  const selection = effectiveSelections.find((item) => item.capabilityContract === 'text.generate')
  if (selection?.state !== 'ready' || !selection.resource) {
    throw new Error(messageStores.ai.get().chatModelNotFound)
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
  const expectedRevision = /^[1-9][0-9]*$/u.test(revision) ? revision : undefined
  const localExpectation =
    resource.oneofKind === 'local' && resource.local.loadoutRef && selection.localLoadoutRevision
      ? {
          expectedLocalLoadoutRef: resource.local.loadoutRef,
          expectedLocalLoadoutRevision: selection.localLoadoutRevision
        }
      : {}
  const protectedModel = createNimiLocalAppVercelLanguageModel({
    ai: client.ai,
    executionMode: 'sync',
    slotId,
    ...(expectedRevision || 'expectedLocalLoadoutRef' in localExpectation
      ? {
          selection: {
            slotId,
            ...(expectedRevision ? { expectedRevision } : {}),
            ...localExpectation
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
