import type { ModelCredentialStore } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'

import {
  parseChatGPTCredential,
  serializeChatGPTCredential,
  type ChatGPTCredential
} from './credential'
import { createCodexFetch } from './fetch'

/** A fetch signed by a stored ChatGPT sign-in, which keeps the tokens it refreshes. */
export function chatGPTFetch(
  credential: ChatGPTCredential,
  store?: ModelCredentialStore,
  fetchImpl?: FetchFunction,
  promptCacheKey?: string
): FetchFunction {
  return createCodexFetch({
    credential,
    fetch: fetchImpl,
    promptCacheKey,
    load: store && (async () => parseChatGPTCredential((await store.load()) ?? '')),
    save: store && ((next) => store.save(serializeChatGPTCredential(next)))
  })
}
