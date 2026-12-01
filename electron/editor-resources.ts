import path from 'node:path'

/** Resolve a packaged editor asset against the immutable renderer directory. */
export function resolveEditorResource(request: string, directory: string): string | null {
  let url: URL
  let pathname: string
  try {
    url = new URL(request)
    pathname = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (url.protocol !== 'nimi-app:' || url.host !== 'open-pencil' || url.username || url.password) {
    return null
  }
  if (/[\\:\0]/.test(pathname) || pathname.split('/').includes('..')) return null
  return path.join(directory, pathname === '/' ? 'index.html' : pathname)
}
