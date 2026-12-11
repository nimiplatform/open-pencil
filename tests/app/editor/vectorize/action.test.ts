import { afterEach, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'
import { repoPath } from '@open-pencil/test-support/paths'

import { createEditorStore } from '@/app/editor/session/create'
import { canVectorizeImageNode, vectorizeImageNode } from '@/app/editor/vectorize'
import { nimiState } from '@/app/nimi/session'

afterEach(() => {
  nimiState.value = undefined
})

async function imageEditor() {
  const store = createEditorStore()
  const ck = await getCanvasKit()
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(8, 8), 'surface'))
  store.setCanvasKit(ck, renderer)
  const bytes = await readFile(repoPath('tests/fixtures/vectorize/euro_shield.png'))
  const imageHash = store.storeImage(bytes)
  const image = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
    name: 'Shield',
    width: 120,
    height: 80,
    fills: [
      {
        type: 'IMAGE',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        imageHash,
        imageScaleMode: 'FILL'
      }
    ]
  })
  store.select([image.id])
  return { store, image, renderer }
}

/** The public AI boundary captures the uploaded pixels and holds the response until the test releases it. */
function session() {
  const controller = new AbortController()
  const submitted = Promise.withResolvers<unknown>()
  const response = Promise.withResolvers<string>()
  const uploads: Uint8Array[] = []
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    runtime: {
      status: 'connected',
      scope: {
        signal: controller.signal,
        client: {
          ai: {
            artifacts: {
              uploadStream: async ({ body, mimeType }: { body: Uint8Array; mimeType: string }) => {
                uploads.push(body)
                return { artifactId: 'uploaded-image', mimeType, sizeBytes: body.byteLength }
              }
            },
            scenario: {
              execute: async (input: unknown) => {
                submitted.resolve(input)
                return {
                  output: {
                    type: 'text-generate',
                    items: [{ type: 'text', text: await response.promise }],
                    finishReason: 'stop'
                  },
                  traceId: 'vector-test'
                }
              }
            }
          }
        }
      }
    }
  })
  return { controller, submitted, response, uploads }
}

const svg = '<svg viewBox="0 0 12 8"><path fill="#369" d="M1 1H11V7H1Z"/></svg>'

test.each(['ready', 'image replaced', 'session ended'] as const)(
  'vectorize an image while %s',
  async (state) => {
    const { store, image, renderer } = await imageEditor()
    const model = session()
    try {
      const work = vectorizeImageNode(store, image.id)
      const input = await model.submitted.promise
      expect(input).toMatchObject({ type: 'text-generate' })
      expect(model.uploads[0]?.slice(0, 8)).toEqual(
        Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])
      )
      expect(canVectorizeImageNode(store)).toBe(false)
      if (state === 'image replaced') {
        store.graph.updateNode(image.id, {
          fills: image.fills.map((fill) => ({ ...fill, imageHash: 'changed' }))
        })
      }
      if (state === 'session ended') model.controller.abort()
      model.response.resolve(svg)
      await work
      if (state === 'ready') {
        expect(store.graph.getNode(image.id)).toBeUndefined()
        const frame = expectDefined(
          store.graph.getNode([...store.state.selectedIds][0]),
          'replacement'
        )
        expect(frame.type).toBe('FRAME')
        expect(store.graph.getChildren(frame.id).map((node) => node.type)).toEqual(['VECTOR'])
        store.undo.undo()
        expect(store.graph.getNode(image.id)?.type).toBe('RECTANGLE')
      } else {
        expect(store.graph.getNode(image.id)?.type).toBe('RECTANGLE')
        if (state === 'image replaced')
          expect(store.graph.getNode(image.id)?.fills[0]?.imageHash).toBe('changed')
      }
      expect(canVectorizeImageNode(store)).toBe(true)
    } finally {
      store.dispose()
      renderer.destroy()
    }
  }
)
