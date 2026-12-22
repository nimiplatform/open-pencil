import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { repoPath } from '@open-pencil/test-support/paths'

import { fetchBundledDemo, openDemoDocument, openTour } from '@/app/demo/document'
import { createEditorStore } from '@/app/editor/session'
import { getActiveStore, getTabsSnapshot } from '@/app/tabs'

/** The tour from Cloud, after `meanwhile` runs as a user could while it loads; null for none. */
function tourSource(meanwhile: () => void = () => undefined, found = true) {
  return async () => {
    meanwhile()
    return found ? new Uint8Array([1, 2, 3]) : null
  }
}

const savedFrames = {
  request: globalThis.requestAnimationFrame,
  cancel: globalThis.cancelAnimationFrame
}

/** Animation frames that arrive at once, as a shown page draws them. */
function drawFramesAtOnce() {
  globalThis.requestAnimationFrame = (callback) => {
    queueMicrotask(() => callback(0))
    return 1
  }
  globalThis.cancelAnimationFrame = () => undefined
}

afterEach(() => {
  globalThis.requestAnimationFrame = savedFrames.request
  globalThis.cancelAnimationFrame = savedFrames.cancel
})

describe('opening the demo', () => {
  test('opens the tour from Cloud in a tab that is still blank', async () => {
    const store = createEditorStore()
    // Opening a file replaces the tab's graph, which is how the demo knows it opened.
    const open = spyOn(store, 'openFigFile').mockImplementation(async () => {
      store.replaceGraph(new SceneGraph())
    })
    drawFramesAtOnce()
    expect(await openDemoDocument(store, tourSource())).toBe(true)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0]?.[0].name).toBe('Demo.fig')
  })

  test('leaves a tab alone once something was drawn while the demo loaded', async () => {
    const store = createEditorStore()
    const open = spyOn(store, 'openFigFile').mockResolvedValue(undefined)
    const drawn = tourSource(() => {
      store.graph.createNode('RECTANGLE', store.state.currentPageId, { width: 10, height: 10 })
    })
    // The caller learns the demo did not open, so a welcome offering it stays.
    expect(await openDemoDocument(store, drawn)).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })

  test('fails when the server names no tour', async () => {
    const store = createEditorStore()
    await expect(openDemoDocument(store, tourSource(undefined, false))).rejects.toThrow(
      'The tour is unavailable'
    )
  })
})

describe('opening the tour', () => {
  test('closes its blank tab again when the tour fails to load', async () => {
    const documents = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')
    const before = documents().map((tab) => tab.id)
    await expect(openTour(tourSource(undefined, false))).rejects.toThrow('The tour is unavailable')
    // Closing the last document shows Home, which is not a document tab.
    expect(documents().map((tab) => tab.id)).toEqual(before)
  })

  test('keeps its tab when a page was added there before the failure', async () => {
    const documents = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')
    const before = documents().length
    // The page in view stays empty: only the document as a whole shows the edit.
    await expect(
      openTour(tourSource(() => getActiveStore().addPage('Notes'), false))
    ).rejects.toThrow()
    expect(documents()).toHaveLength(before + 1)
  })

  test('keeps its tab when something was drawn there before the failure', async () => {
    const documents = () => getTabsSnapshot().filter((tab) => tab.kind === 'document')
    const before = documents().length
    const drawn = tourSource(() => {
      const store = getActiveStore()
      store.graph.createNode('RECTANGLE', store.state.currentPageId, { width: 10, height: 10 })
    }, false)
    await expect(openTour(drawn)).rejects.toThrow()
    expect(documents()).toHaveLength(before + 1)
  })
})

describe('bundled sample design edit and export', () => {
  test('opens bundled public/demo.fig, edits text and component layers, and exports SVG and .fig', async () => {
    const bytes = await readFile(repoPath('public/demo.fig'))
    const graph = await parseFigFile(new Uint8Array(bytes).buffer)
    const store = createEditorStore(graph)
    try {
      const nodes = [...store.graph.getAllNodes()]
      const textNode = expectDefined(
        nodes.find((node) => node.type === 'TEXT'),
        'sample text node'
      )
      const componentNode = expectDefined(
        nodes.find((node) => node.type === 'COMPONENT'),
        'sample component node'
      )

      // Edit text and component properties through the editor store.
      store.updateNodeWithUndo(textNode.id, { text: 'Nimi Sample Headline' }, 'Edit text')
      store.updateNodeWithUndo(componentNode.id, { name: 'Nimi Sample Button' }, 'Rename component')

      expect(store.graph.getNode(textNode.id)?.text).toBe('Nimi Sample Headline')
      expect(store.graph.getNode(componentNode.id)?.name).toBe('Nimi Sample Button')

      // Export selected layer to SVG and verify original export format integrity.
      const svg = renderNodesToSVG(store.graph, store.state.currentPageId, [textNode.id])
      expect(svg).toContain('<svg')
      expect(svg).toContain('Nimi Sample Headline')

      // Export full edited document back to .fig and round-trip parse it.
      const exportedFig = await exportFigFile(store.graph)
      const roundTripped = await parseFigFile(new Uint8Array(exportedFig).buffer)
      const restoredNodes = [...roundTripped.getAllNodes()]
      const restoredText = restoredNodes.find(
        (node) => node.type === 'TEXT' && node.text === 'Nimi Sample Headline'
      )
      const restoredComponent = restoredNodes.find(
        (node) => node.type === 'COMPONENT' && node.name === 'Nimi Sample Button'
      )
      expect(restoredText).toBeDefined()
      expect(restoredComponent).toBeDefined()
    } finally {
      store.dispose()
    }
  })

  test('fetchBundledDemo loads demo.fig from same-origin base URL', async () => {
    const sample = new Uint8Array([0x66, 0x69, 0x67])
    const requested: string[] = []
    const loaded = await fetchBundledDemo(async (input) => {
      requested.push(String(input))
      return new Response(sample, { status: 200 })
    }, 'https://open-pencil.localhost:4481/')
    expect(requested).toEqual(['https://open-pencil.localhost:4481/demo.fig'])
    expect(loaded).toEqual(sample)
  })
})
