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
function session(takesImages = true) {
  const controller = new AbortController()
  const submitted = Promise.withResolvers<unknown>()
  const response = Promise.withResolvers<string>()
  const uploads: Uint8Array[] = []
  nimiState.value = asDouble<NonNullable<typeof nimiState.value>>({
    identity: { status: 'signed-in', user: null, viewKey: 'design', signal: controller.signal },
    revoked: false,
    runtime: { status: 'connected' },
    view: {
      viewKey: 'design',
      scope: {
        signal: controller.signal,
        client: {
          aiConfig: {
            get: async () => ({
              revision: '4',
              effectiveSelections: [
                {
                  capabilityContract: 'text.generate',
                  state: 'ready',
                  resource: {
                    oneofKind: 'external',
                    external: { target: { supportedFeatures: takesImages ? ['input.image'] : [] } }
                  }
                }
              ]
            })
          },
          ai: {
            artifacts: {
              uploadStream: async ({ body, mimeType }: { body: Uint8Array; mimeType: string }) => {
                uploads.push(body)
                return { artifactId: 'uploaded-image', mimeType, sizeBytes: body.byteLength }
              }
            },
            scenario: {
              execute: async (input: unknown, options: unknown) => {
                submitted.resolve({ input, options })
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
      expect(await model.submitted.promise).toMatchObject({
        input: { type: 'text-generate' },
        options: { selection: { slotId: 'vision', expectedRevision: '4' } }
      })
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

test('a text-only selection cannot upload or change the selected bitmap', async () => {
  const { store, image, renderer } = await imageEditor()
  const model = session(false)
  try {
    await vectorizeImageNode(store, image.id)
    expect(model.uploads).toHaveLength(0)
    expect(store.graph.getNode(image.id)?.type).toBe('RECTANGLE')
    expect(canVectorizeImageNode(store)).toBe(true)
  } finally {
    store.dispose()
    renderer.destroy()
  }
})
