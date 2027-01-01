import { EventEmitter } from 'node:events'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { appPages } from '@shared/windowGuard'
import { guardEveryWindow, guardPermissions, type GuardedContents } from '../src/main/windowGuard'

/*
 * Security review 2026-12-01, B1 and B2, wired: the real handlers of
 * src/main/windowGuard.ts, hung on a stand-in app and webContents (plain
 * emitters), and the events Electron fires (electron.d.ts: will-navigate,
 * will-frame-navigate and will-redirect hand an event with `url` and
 * `preventDefault`; web-contents-created hands each new webContents) fired at
 * them with the addresses an attacker's drop or page would produce. And the
 * source: main registers the guard before any window, reads the development
 * address only through the packaged gate, and has no other window-open
 * handler that could stand in for it.
 */

const root = join(__dirname, '..')
const editorFile = pathToFileURL('/Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html').href
const graphicsFile = pathToFileURL('/Applications/3dit.app/Contents/Resources/app.asar/out/renderer/graphics.html').href
const pages = appPages(editorFile, graphicsFile, null)

class FakeContents extends EventEmitter {
  openHandler: ((details: { url: string }) => { action: 'deny' }) | null = null
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'deny' }): void {
    this.openHandler = handler
  }
}

/** A window made after the guard was registered, as every window of the app is. */
function guardedWindow(): { contents: FakeContents; openExternal: ReturnType<typeof vi.fn> } {
  const app = new EventEmitter()
  const openExternal = vi.fn(async (_url: string) => undefined)
  guardEveryWindow(app as unknown as Parameters<typeof guardEveryWindow>[0], pages, openExternal)
  const contents = new FakeContents()
  app.emit('web-contents-created', {}, contents as unknown as GuardedContents)
  return { contents, openExternal }
}

/** Fire one navigation event; true when the handler refused it. */
function navigate(contents: FakeContents, event: string, url: string): boolean {
  let refused = false
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  contents.emit(event, { url, preventDefault: () => (refused = true) })
  return refused
}

describe('every window the app makes', () => {
  it('stays on the editor when a stranger\'s page, a photo or a link is dropped on it', () => {
    const { contents } = guardedWindow()
    for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect']) {
      expect(contents.listenerCount(event), event).toBe(1)
      for (const url of [
        'file:///Users/someone/Downloads/sticker.svg',
        'file:///Users/someone/Pictures/Bride%205%3A30pm.jpg',
        'https://attacker.example/steal.html',
        'forge-media://m/?p=%2FUsers%2Fsomeone%2Fsticker.svg'
      ]) {
        expect(navigate(contents, event, url), `${event} ${url}`).toBe(true)
      }
      // The app's own page is not refused.
      expect(navigate(contents, event, editorFile), event).toBe(false)
    }
  })

  it('hands the system only an https link and the one mail link, and never opens a window', async () => {
    const { contents, openExternal } = guardedWindow()
    expect(contents.openHandler).not.toBeNull()
    for (const url of ['file:///C:/Users/someone/Downloads/x.exe', 'smb://attacker.example/share', 'ms-msdt:/id x', 'http://example.com/']) {
      expect(contents.openHandler!({ url })).toEqual({ action: 'deny' })
    }
    expect(openExternal).not.toHaveBeenCalled()
    expect(contents.openHandler!({ url: 'https://lmstudio.ai' })).toEqual({ action: 'deny' })
    expect(openExternal).toHaveBeenCalledTimes(1)
    expect(openExternal).toHaveBeenCalledWith('https://lmstudio.ai/')
    for (const url of ['mailto:someone@example.com', 'mailto:hello@3dit.meme?subject=x']) expect(contents.openHandler!({ url })).toEqual({ action: 'deny' })
    expect(openExternal).toHaveBeenCalledTimes(1)
    expect(contents.openHandler!({ url: 'mailto:hello@3dit.meme' })).toEqual({ action: 'deny' })
    expect(openExternal.mock.calls.map(([url]) => url)).toEqual(['https://lmstudio.ai/', 'mailto:hello@3dit.meme'])
  })
})

describe('the web permissions', () => {
  function handlers(): {
    request: (permission: string, details: { requestingUrl?: string; mediaTypes?: string[] }) => boolean | undefined
    check: (permission: string, details: { requestingUrl?: string; mediaType?: string }) => boolean
  } {
    let request: Parameters<Parameters<typeof guardPermissions>[0]['setPermissionRequestHandler']>[0] | null = null
    let check: Parameters<Parameters<typeof guardPermissions>[0]['setPermissionCheckHandler']>[0] | null = null
    guardPermissions(
      {
        setPermissionRequestHandler: (h) => (request = h),
        setPermissionCheckHandler: (h) => (check = h)
      },
      pages
    )
    return {
      request: (permission, details) => {
        let answer: boolean | undefined
        request!({}, permission, (granted) => (answer = granted), details)
        return answer
      },
      check: (permission, details) => check!({}, permission, '', details)
    }
  }

  it("gives a dropped page neither the microphone nor the camera, and the editor the microphone", () => {
    const h = handlers()
    expect(h.request('media', { requestingUrl: 'file:///Users/someone/Downloads/invite.html', mediaTypes: ['audio'] })).toBe(false)
    expect(h.request('media', { requestingUrl: editorFile, mediaTypes: ['audio', 'video'] })).toBe(false)
    expect(h.request('notifications', { requestingUrl: editorFile })).toBe(false)
    expect(h.request('openExternal', { requestingUrl: editorFile })).toBe(false)
    expect(h.request('media', { requestingUrl: editorFile, mediaTypes: ['audio'] })).toBe(true)
    expect(h.check('media', { requestingUrl: 'https://attacker.example/', mediaType: 'audio' })).toBe(false)
    expect(h.check('media', { requestingUrl: editorFile, mediaType: 'audio' })).toBe(true)
  })
})

/** Every .ts file under a folder. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|tsx)$/.test(name) ? [path] : []
  })
}

/**
 * A source file's name from the repo's root, written with forward slashes on
 * both systems: on Windows `join` writes `src\main\index.ts`, and a name
 * compared as it stood matched nothing there (CI at 9d51c68: both name checks
 * below failed on the Windows runner and passed on the Mac).
 */
function repoName(file: string): string {
  return file.slice(root.length + 1).split('\\').join('/')
}

describe("main's wiring", () => {
  const index = readFileSync(join(root, 'src/main/index.ts'), 'utf8')

  it('registers the guard on every window before the first one is made, and the permissions once ready', () => {
    const guards = [...index.matchAll(/guardEveryWindow\(/g)]
    expect(guards).toHaveLength(1)
    const perms = [...index.matchAll(/guardPermissions\(session\.defaultSession, pages\)/g)]
    expect(perms).toHaveLength(1)
    const ready = index.indexOf('app.whenReady().then(() => {')
    const firstWindow = index.indexOf('  createWindow()\n', ready)
    expect(ready).toBeGreaterThan(0)
    expect(firstWindow).toBeGreaterThan(ready)
    // The guard at module level, before whenReady; the permissions inside it, before the first window.
    expect(guards[0].index!).toBeLessThan(ready)
    expect(perms[0].index!).toBeGreaterThan(ready)
    expect(perms[0].index!).toBeLessThan(firstWindow)
  })

  it('reads the development address only through the packaged gate, at every site in main', () => {
    const files = sources(join(root, 'src/main'))
    let sites = 0
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      // Every mention of the name in code (comments left out), in any form: dotted,
      // bracketed or destructured. Each must be the dotted read wrapped by the gate.
      const code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length)).replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length))
      for (const m of code.matchAll(/ELECTRON_RENDERER_URL/g)) {
        sites++
        const gated = 'devRendererUrl(app.isPackaged, process.env.'
        const before = code.slice(Math.max(0, m.index! - gated.length), m.index!)
        expect(before, `${file} at ${m.index}`).toBe(gated)
      }
    }
    // index.ts once, graphics/frameServer.ts twice (the page it loads, and the path it reports);
    // a fourth gated read is fine, none at all means the scan matched nothing.
    expect(sites).toBeGreaterThanOrEqual(3)
    // And nothing loads or opens on the variable directly.
    expect(index).not.toMatch(/loadURL\(process\.env/)
  })

  it('hands the system a link in only one place: the guard (https only)', () => {
    const files = sources(join(root, 'src/main'))
    const sites = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bopenExternal\b/g)].map((m) => ({ file: repoName(file), index: m.index! }))
    )
    // The scan matched something (the guard's own call), so an empty list cannot pass for a clean one.
    expect(sites.filter((site) => site.file === 'src/main/windowGuard.ts').length).toBeGreaterThan(0)
    // Since the owner's answer of 2026-12-08 the Help menu opens no link, and the Report card none either (the repository goes private).
    const allowed = new Set(['src/main/windowGuard.ts', 'src/main/index.ts'])
    for (const site of sites) expect(allowed.has(site.file), `${site.file} at ${site.index}`).toBe(true)
    // Nor reached past the word: shell['open' + 'External'] or Reflect.get(shell, …).
    for (const file of files) expect(readFileSync(file, 'utf8'), repoName(file)).not.toMatch(/\bshell\s*\[|Reflect\.get\(\s*shell\b/)
    // index.ts only hands shell.openExternal to the guard.
    const index = readFileSync(join(root, 'src/main/index.ts'), 'utf8')
    const indexSites = [...index.matchAll(/openExternal/g)]
    expect(indexSites.length).toBeGreaterThan(0)
    for (const m of indexSites) {
      expect(index.slice(m.index! - 'guardEveryWindow(app, pages, (url) => shell.'.length, m.index!)).toBe('guardEveryWindow(app, pages, (url) => shell.')
    }
    expect([...readFileSync(join(root, 'src/main/menu.ts'), 'utf8').matchAll(/\bopenExternal\b/g)]).toHaveLength(0)
    // In the guard, only the link linkToOpen let through reaches it.
    const guard = readFileSync(join(root, 'src/main/windowGuard.ts'), 'utf8')
    const guardCalls = [...guard.matchAll(/openExternal\(([^)]*)\)/g)]
    expect(guardCalls.map((m) => m[1])).toEqual(['link'])
    expect(guard).toMatch(/const link = linkToOpen\(/)
  })

  it("has no window-open handler but the guard's (a looser one set later on a window would replace it)", () => {
    const files = sources(join(root, 'src/main'))
    const openHandlers = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\.setWindowOpenHandler\(/g)].map(() => repoName(file))
    )
    expect(openHandlers).toEqual(['src/main/windowGuard.ts'])
  })
})
