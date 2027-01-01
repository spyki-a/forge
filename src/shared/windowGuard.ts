import { CONTACT_MAILTO } from './contact'

/**
 * What a window of the app may navigate to, open, and be granted: the rules,
 * as pure functions (security review 2026-12-01, B1 and B2).
 *
 * main/windowGuard.ts wires them to every webContents the app makes; nothing
 * here touches Electron, so each rule is tested with an address in and an
 * answer out (tests/windowGuard.test.ts).
 *
 * Why it matters: a file or a link dropped anywhere outside the three drop
 * areas used to replace the editor with that page, and the preload runs again
 * in whatever document the window holds, so the page got window.forge. And
 * every link a page asked to open went to the system whatever its kind
 * (file:, smb:, a custom app's address).
 */

/** The app's own pages, as addresses: the built files always, the development server's only when not packaged. */
export interface AppPages {
  /** The editor's page: the one page that may use the microphone. */
  editor: string[]
  /** Every page of the app (the editor's and the hidden graphics window's): the only places a window may navigate to. */
  all: string[]
}

/**
 * The development server's address, honoured ONLY when the app is not
 * packaged. A packaged app reads nothing from the environment about where its
 * page is: otherwise anything that could start it with ELECTRON_RENDERER_URL
 * set would load its own page into the editor's window, bridge and all.
 * Every site that reads the variable goes through this.
 */
export function devRendererUrl(isPackaged: boolean, value: string | undefined): string | null {
  if (isPackaged) return null
  if (typeof value !== 'string' || value.trim().length === 0) return null
  return value
}

/** `http://localhost:5173` + `graphics.html` → `http://localhost:5173/graphics.html`, whether or not the base ends in a slash. */
function devPage(devUrl: string, file: string): string | null {
  try {
    return new URL(file, devUrl.endsWith('/') ? devUrl : `${devUrl}/`).href
  } catch {
    return null
  }
}

/**
 * The app's pages from where they were loaded: `editorFile` and `graphicsFile`
 * are the built pages' file: addresses; `devUrl` is devRendererUrl's answer.
 */
export function appPages(editorFile: string, graphicsFile: string, devUrl: string | null): AppPages {
  const editor = [editorFile]
  const all = [editorFile, graphicsFile]
  if (devUrl !== null) {
    const devEditor = devPage(devUrl, 'index.html')
    const devGraphics = devPage(devUrl, 'graphics.html')
    if (devEditor) {
      editor.push(devEditor)
      all.push(devEditor)
    }
    if (devGraphics) all.push(devGraphics)
  }
  return { editor, all }
}

/**
 * One page's identity: the kind, the machine and the path, with the query and
 * the part after # left out (they do not make it another page).
 *
 * A file: address must name no machine: `file://somehost/share/index.html` is
 * a file on another computer, not ours. The path is compared without regard
 * to case, because Windows writes the drive letter either way and both
 * systems' disks ignore case by default. A served page counts `/` as
 * `/index.html`, as the server does. Anything else (data:, blob:, about:,
 * forge-media:, a custom app's address) is no page of ours: null.
 */
function pageKey(address: string): string | null {
  let u: URL
  try {
    u = new URL(address)
  } catch {
    return null
  }
  if (u.protocol === 'file:') {
    if (u.host !== '' && u.host !== 'localhost') return null
    let path: string
    try {
      path = decodeURIComponent(u.pathname)
    } catch {
      return null
    }
    return `file://${path.toLowerCase()}`
  }
  if (u.protocol === 'http:' || u.protocol === 'https:') {
    const path = u.pathname.endsWith('/') ? `${u.pathname}index.html` : u.pathname
    return `${u.origin}${path}`
  }
  return null
}

/** True when `address` is one of `pages` (same kind, machine and path). */
export function isAppPage(address: string, pages: readonly string[]): boolean {
  const key = pageKey(address)
  if (key === null) return false
  return pages.some((page) => pageKey(page) === key)
}

/**
 * May a window go to this address (a navigation, a frame's navigation or a
 * redirect)? Only to one of the app's own pages. A dropped photo, a dropped
 * .html or .svg, a dragged link, a link clicked in a page: all refused, and
 * the editor stays as it was.
 */
export function isAllowedNavigation(address: string, pages: AppPages): boolean {
  return isAppPage(address, pages.all)
}

/**
 * What a page's request to open a link becomes: the link to hand the system,
 * or null for nothing. An https address with a host goes to the browser, and
 * one mail link to the mail program: 3dit's own (contact.ts), compared as it
 * was written and before anything reads it, so no other address, no subject,
 * no words and no file can ride along. file:, smb:, http:, javascript:, a
 * custom app's address: never handed to the system. The window itself never
 * opens either way.
 */
export function linkToOpen(address: string): string | null {
  if (address === CONTACT_MAILTO) return CONTACT_MAILTO
  let u: URL
  try {
    u = new URL(address)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.hostname === '') return null
  return u.href
}

/**
 * The web permissions the editor uses: the microphone, for a voice-over
 * (src/renderer/src/recorder.ts, getUserMedia with audio only). Full screen is
 * the window's own (the menu's togglefullscreen role, not the page's full
 * screen request) and Cut/Copy/Paste are the menu's roles, not the page's
 * clipboard calls: neither asks the page's permission. Everything else is
 * refused, and the microphone only to the editor's own page, for sound only.
 */
export function permissionAllowed(
  permission: string,
  requestingUrl: string | undefined,
  mediaTypes: readonly string[] | undefined,
  pages: AppPages
): boolean {
  if (permission !== 'media') return false
  if (typeof requestingUrl !== 'string' || !isAppPage(requestingUrl, pages.editor)) return false
  const types = mediaTypes ?? []
  return types.length > 0 && types.every((type) => type === 'audio')
}

/** The same rule for Chromium's quiet check ("would it be allowed?"): sound from the editor's page, nothing else. */
export function permissionCheckAllowed(
  permission: string,
  requestingUrl: string | undefined,
  mediaType: string | undefined,
  pages: AppPages
): boolean {
  if (permission !== 'media') return false
  if (typeof requestingUrl !== 'string' || !isAppPage(requestingUrl, pages.editor)) return false
  return mediaType !== 'video'
}
