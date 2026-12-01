import { build } from 'esbuild';
import { prepareElectronIcons } from './app-icons.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
prepareElectronIcons(appRoot);
await build({
  entryPoints: [path.join(appRoot, 'electron/main.ts')],
  outfile: path.join(appRoot, 'dist-electron/main.js'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  packages: 'external',
  define: { __NIMI_ELECTRON_PRODUCTION__: 'false' },
});

const result = await build({
  entryPoints: [path.join(appRoot, 'electron/preload.cts')],
  outfile: path.join(appRoot, 'dist-electron/preload.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  metafile: true,
  logLevel: 'silent',
});
for (const output of Object.values(result.metafile?.outputs || {})) {
  for (const imp of output.imports || []) {
    if (imp.external && imp.path.startsWith('@nimiplatform/')) {
      throw new Error(`Electron preload bundle must not retain external Nimi import: ${imp.path}`);
    }
  }
}

if (process.platform === 'darwin') {
  const { execFileSync } = await import('node:child_process')
  const source = path.join(appRoot, 'desktop/swift/sf-symbols/Sources/SFSymbols')
  execFileSync('xcrun', ['swiftc', '-O', '-target', 'arm64-apple-macosx13.0',
    path.join(source, 'Catalogue.swift'), path.join(source, 'Outlines.swift'), path.join(source, 'Render.swift'),
    path.join(appRoot, 'electron/symbols/main.swift'), '-o', path.join(appRoot, 'dist-electron/open-pencil-symbols')], { stdio: 'inherit' })
}
