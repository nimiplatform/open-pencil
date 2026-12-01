import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { readDocumentAsset } from '../../electron/document-assets.ts'
import { resolveEditorResource } from '../../electron/editor-resources.ts'

test('an opened design reads its artwork, including UTF-8 names', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'pencil-assets-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const document = path.join(root, '草稿.pen')
  await writeFile(document, '{}')
  await mkdir(path.join(root, 'assets'))
  await writeFile(path.join(root, 'assets', '画.svg'), '<svg>笔</svg>')
  assert.equal(Buffer.from(await readDocumentAsset(document, './assets/画.svg')).toString(), '<svg>笔</svg>')
  for (const refused of ['/image.png', '../outside.png', '.private/asset.svg', 'config.json', 'missing.png']) {
    assert.equal(await readDocumentAsset(document, refused), null)
  }
  if (process.platform !== 'win32') {
    await symlink(path.join(root, 'assets'), path.join(root, 'linked'))
    assert.equal(await readDocumentAsset(document, 'linked/画.svg'), null)
  }
})

test('the packaged URI maps only the editor origin and its asset directory', () => {
  const directory = path.resolve('dist')
  assert.equal(resolveEditorResource('nimi-app://open-pencil/', directory), path.join(directory, 'index.html'))
  assert.equal(resolveEditorResource('nimi-app://open-pencil/assets/画.wasm', directory), path.join(directory, 'assets', '画.wasm'))
  for (const refused of ['nimi-app://other/a', 'https://localhost/a', 'nimi-app://open-pencil/a/%2e%2e%2fsecret', 'nimi-app://open-pencil/a%5c..%5csecret']) {
    assert.equal(resolveEditorResource(refused, directory), null)
  }
})
