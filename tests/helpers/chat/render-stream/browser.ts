import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'

import { createRenderStreamModel, type RenderStreamScenario } from './model'

/** Test-only browser entrypoint. Uses the existing transport override, not production test hooks. */
export function installBrowserRenderStream(scenario: RenderStreamScenario) {
  const store = window.openPencil?.getStore?.()
  const setTransport = window.openPencil?.setChatTransport
  if (!store || !setTransport) throw new Error('Editor/chat bridge unavailable')
  const { model, ...controls } = createRenderStreamModel(scenario)
  setTransport(() =>
    createToolLoopTransport({
      store,
      model,
      signal: new AbortController().signal,
      effectiveModelID: 'streaming-jsx',
    })
  )
  return controls
}
