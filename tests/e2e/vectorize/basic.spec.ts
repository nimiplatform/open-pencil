import { expectDefined } from '@open-pencil/test-support/assert'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
const editor = useEditorSetupWithClear('/?test')
async function rightClickSelected(): Promise<void> {
  const box = expectDefined(await editor.canvas.canvas.boundingBox(), 'canvas bounds')
  const point = await editor.page.evaluate(() => {
    const store = window.openPencil?.getStore?.()
    if (!store || store.state.selectedIds.size !== 1) return null
    const node = store.graph.getNode([...store.state.selectedIds][0])
    if (!node) return null
    return {
      x: (node.x + node.width / 2) * store.state.zoom + store.state.panX,
      y: (node.y + node.height / 2) * store.state.zoom + store.state.panY
    }
  })
  const selectedPoint = expectDefined(point, 'selected node screen point')
  await editor.page.mouse.click(box.x + selectedPoint.x, box.y + selectedPoint.y, {
    button: 'right'
  })
}

async function createImageNode(): Promise<string> {
  return editor.page.evaluate(async () => {
    const store = window.openPencil?.getStore?.()
    if (!store) throw new Error('OpenPencil store not initialized')

    const imageCanvas = document.createElement('canvas')
    imageCanvas.width = 120
    imageCanvas.height = 80
    const context = imageCanvas.getContext('2d')
    if (!context) throw new Error('Cannot create image fixture canvas')
    context.fillStyle = '#4488cc'
    context.fillRect(0, 0, 120, 80)
    const blob = await new Promise<Blob>((resolve, reject) => {
      imageCanvas.toBlob((result) => {
        if (result) resolve(result)
        else reject(new Error('toBlob failed'))
      }, 'image/png')
    })
    const hash = store.storeImage(new Uint8Array(await blob.arrayBuffer()))
    const node = store.graph.createNode('RECTANGLE', store.state.currentPageId, {
      name: 'Vectorize Target',
      x: 180,
      y: 180,
      width: 120,
      height: 80,
      fills: [
        {
          type: 'IMAGE',
          color: { r: 0, g: 0, b: 0, a: 1 },
          visible: true,
          opacity: 1,
          imageHash: hash,
          imageScaleMode: 'FILL'
        }
      ]
    })
    store.select([node.id])
    store.zoomToSelection()
    store.requestRender()
    return node.id
  })
}

test('Convert to vector appears only for a single image node', async () => {
  await createImageNode()
  await editor.canvas.waitForRender()
  await rightClickSelected()
  await expect(editor.page.getByTestId('context-vectorize')).toBeVisible()
  await editor.page.keyboard.press('Escape')

  await editor.canvas.drawRect(400, 400, 60, 60)
  await rightClickSelected()
  await expect(editor.page.getByTestId('context-vectorize')).toHaveCount(0)
  editor.canvas.assertNoErrors()
})
