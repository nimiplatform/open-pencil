import { AI_PROVIDERS, providerKind } from '@open-pencil/core/constants'

import { aiModelSettings, modelConnectionCredentialRef } from '@/app/ai/models'
import { mcpConnectionSettings, mcpConnectionCredentialRef } from '@/app/integrations/mcp'
import { storageCredentialRefs, storageProviderRegistry } from '@/app/integrations/storage'
import {
  EXA_CREDENTIAL,
  PEXELS_CREDENTIAL,
  UNSPLASH_CREDENTIAL,
  providerCredentialRef
} from '@/app/settings/credentials/migration'
import { credentialKey, credentialRef } from '@/app/settings/credentials/reference'

import { setBrowserCredentialPersistence } from './app'
import type { CredentialRef } from './types'

function uniqueCredentialRefs(references: CredentialRef[]): CredentialRef[] {
  return [...new Map(references.map((reference) => [credentialKey(reference), reference])).values()]
}

export function appCredentialRefs(): CredentialRef[] {
  const legacyAIRefs = AI_PROVIDERS.filter((provider) => providerKind(provider.id) !== 'acp').map(
    (provider) => providerCredentialRef(provider.id)
  )
  const modelConnectionRefs = aiModelSettings.value.connections
    .filter((connection) => providerKind(connection.providerID) !== 'acp')
    .map(modelConnectionCredentialRef)
  const storageCredentials = storageProviderRegistry
    .list()
    .flatMap((provider) => storageCredentialRefs(provider.id))
  return uniqueCredentialRefs([
    ...legacyAIRefs,
    ...modelConnectionRefs,
    PEXELS_CREDENTIAL,
    UNSPLASH_CREDENTIAL,
    EXA_CREDENTIAL,
    // Include saved credentials from the retired vectorization providers in persistence changes.
    credentialRef('vectorize-recraft', 'api-key'),
    credentialRef('vectorize-fal', 'api-key'),
    credentialRef('vectorize-quiver', 'api-key'),
    ...mcpConnectionSettings.value.connections.map((connection) =>
      mcpConnectionCredentialRef(connection.id)
    ),
    ...storageCredentials
  ])
}

export function setAppCredentialPersistence(remembered: boolean): Promise<void> {
  return setBrowserCredentialPersistence(remembered, appCredentialRefs())
}
