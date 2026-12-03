import { isLocalAbsolutePath } from './localPath'
import { SERVED_EXT, extOf } from './media'
import type { AppPages } from './windowGuard'

/**
 * What the app's internal media address (`forge-media`) may hand out, and to
 * whom: the rule, as a pure function (security review 2026-12-01, B6).
 * main/mediaProtocol.ts only applies it; tests/mediaServe.test.ts feeds it
 * an address and an asker and reads the answer.
 *
 * Why it matters: the address used to serve ANY file on the disk, the
 * settings file holding the saved key included, to whatever page was in the
 * window, with every page allowed to read the answer. Piece 1 keeps any other
 * page out of the window; this is the lock behind that one.
 *
 * Served: a file on this computer (piece 2's isLocalAbsolutePath, never a
 * share or an address) whose name ends in one of the kinds the editor shows
 * (SERVED_EXT in shared/media.ts: video, sound, pictures, the library's .svg
 * pictures, fonts and .cube looks). Everything else in the app's own folder
 * (settings.json, the catalog, autosaves: all .json) is not one of them.
 *
 * Asked by: only the app's own pages. A page that asks so it can read the
 * answer sends where it is from (the Origin header); that must be one of the
 * app's pages, and the answer names that page back, never "anyone" (`*`). A
 * page that only shows a picture or plays a sound may send nothing; when it
 * does say where it is from (the Referer header), that too must be ours.
 */

/** The answer: serve, naming back the page allowed to read it (null when the asker sent none), or refuse. */
export type MediaServeAnswer =
  | { serve: true; allowOrigin: string | null }
  | { serve: false; status: 400 | 403 }

/** Who asked, as the request says it: the Origin header and the referring page, each absent or a string. */
export interface MediaAsker {
  origin: string | null
  referrer: string | null
}

/**
 * The origins the app's pages send. A built page is a file: page; the Origin
 * a file: page sends could not be measured here (Electron does not start in
 * this sandbox), and Chromium writes it either as `file://` or as `null`, so
 * both are the built pages'. The development server's page sends its own
 * `http://localhost:…`, and is in `pages` only when the app is not packaged.
 */
export function appOrigins(pages: AppPages): Set<string> {
  const out = new Set<string>()
  for (const page of pages.all) {
    let u: URL
    try {
      u = new URL(page)
    } catch {
      continue
    }
    if (u.protocol === 'file:') {
      out.add('file://')
      out.add('null')
    } else if (u.protocol === 'http:' || u.protocol === 'https:') {
      out.add(u.origin)
    }
  }
  return out
}

/** The origin a referring page belongs to, as appOrigins writes it; null for anything that is not a page of ours' kind. */
function referrerOrigin(referrer: string): string | null {
  let u: URL
  try {
    u = new URL(referrer)
  } catch {
    return null
  }
  if (u.protocol === 'file:') return u.host === '' || u.host === 'localhost' ? 'file://' : null
  if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin
  return null
}

/** Is the file's name one the editor shows? Only the name's end is read; a drive-letter colon is not part of it. */
export function isServedKind(path: string): boolean {
  return SERVED_EXT.has(extOf(path))
}

/**
 * Serve `target` to `asker`, or not. `target` is the `?p=` value as the
 * request carried it (null when absent).
 */
export function mediaServeRule(target: string | null, asker: MediaAsker, pages: AppPages): MediaServeAnswer {
  if (!target) return { serve: false, status: 400 }
  if (!isLocalAbsolutePath(target)) return { serve: false, status: 403 }
  if (!isServedKind(target)) return { serve: false, status: 403 }

  const ours = appOrigins(pages)
  if (asker.origin !== null && !ours.has(asker.origin)) return { serve: false, status: 403 }
  if (asker.referrer !== null) {
    const from = referrerOrigin(asker.referrer)
    if (from === null || !ours.has(from)) return { serve: false, status: 403 }
  }
  return { serve: true, allowOrigin: asker.origin }
}

/**
 * Headers for every answer, so a served file can never run script as a page:
 * were an .svg (or anything) ever opened as a document rather than shown as a
 * picture, it is sandboxed and may load nothing and run nothing. Pictures,
 * sound and video ignore these, so what the editor shows is unchanged.
 */
export const SERVED_DOCUMENT_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; sandbox"
