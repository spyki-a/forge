import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/appName'
import { linkToOpen } from '@shared/windowGuard'
import {
  DOWNLOAD_PAGE,
  DOWNLOAD_PAGE_PREFIX,
  safeDownloadPage,
  UPDATE_CHECK_NOW,
  UPDATE_CHECKING,
  UPDATE_DOWNLOAD,
  UPDATE_LATER,
  UPDATE_NEWEST,
  UPDATE_NOT_CHECKED,
  UPDATE_ROW_TITLE,
  UPDATE_SWITCH,
  UPDATE_VERSION
} from '@shared/update'
import { UpdateBarView, openDownloadPage } from '../../src/renderer/src/components/UpdateBar'
import { UpdatesSection } from '../../src/renderer/src/components/SettingsPanel'

/*
 * The update notice on the page: the bar (UpdateBar.tsx) and the Settings
 * row (SettingsPanel.tsx UpdatesSection), drawn to static markup over a plain
 * stand-in for the store (as settingsPanelRender.test.ts does). What it
 * holds: a newer version always has its Download, which opens only a page
 * under DOWNLOAD_PAGE_PREFIX (the version's own when it is the owner's, else
 * the fixed DOWNLOAD_PAGE), and only through window.open (which main's
 * window guard hands the system for https only), the page's ONE window.open;
 * the bar keeps the Mac's window buttons' room as the recovery bar does; the
 * row's words and its three results.
 */

const fake = vi.hoisted(() => ({ state: {} as Record<string, unknown> }))
vi.mock('../../src/renderer/src/store', () => ({
  useEditor: (select: (s: Record<string, unknown>) => unknown) => select(fake.state)
}))

const PAGE = `${DOWNLOAD_PAGE_PREFIX}download/mac`
let opened: unknown[][] = []

beforeEach(() => {
  opened = []
  vi.stubGlobal('window', { open: (...args: unknown[]) => opened.push(args) })
  fake.state = {
    updateInfo: { version: '0.1.0-beta.2', notice: true },
    refreshUpdateInfo: async () => undefined,
    setUpdateNotice: async () => undefined,
    updateCheck: { kind: 'idle' },
    checkForUpdate: async () => undefined
  }
})

afterEach(() => vi.unstubAllGlobals())

const bar = (page: string, room = 84): string =>
  renderToStaticMarkup(createElement(UpdateBarView, { found: { version: '0.1.0-beta.3', page }, room, onDownload: () => undefined, onLater: () => undefined }))
const row = (): string => renderToStaticMarkup(createElement(UpdatesSection))

describe('the bar', () => {
  it('says the app’s name, the version and "is out.", with Download and Later', () => {
    const html = bar(PAGE)
    expect(html).toContain(`${APP_NAME} <strong>0.1.0-beta.3</strong> is out.`)
    expect(html).toContain(`>${UPDATE_DOWNLOAD}</button>`)
    expect(html).toContain(`>${UPDATE_LATER}</button>`)
  })

  it('has its Download whatever the page (the press opens the fixed page for one not the owner’s), and keeps Later', () => {
    for (const page of [DOWNLOAD_PAGE, 'https://evil.example/download', 'http://3dit.meme/download']) {
      const html = bar(page)
      expect(html, String(page)).toContain(`>${UPDATE_DOWNLOAD}</button>`)
      expect(html, String(page)).toContain(`>${UPDATE_LATER}</button>`)
      // The address is never in the markup: the button carries no link of its own.
      expect(html, String(page)).not.toContain('href=')
    }
  })

  it('keeps the Mac’s window buttons’ room at its left, as the recovery bar does', () => {
    expect(bar(PAGE, 84)).toContain('padding-left:84px')
    expect(bar(PAGE, 0)).toContain('padding-left:16px')
  })

  it('Download opens the owner’s page through window.open, and for any other address the fixed page, never that address', () => {
    expect(openDownloadPage(PAGE)).toBe(PAGE)
    expect(opened).toEqual([[PAGE, '_blank', 'noopener,noreferrer']])
    const refused = [null, undefined, 'https://evil.example/', 'javascript:alert(1)', `${DOWNLOAD_PAGE_PREFIX}../../evil`, 'https://3dit.meme.evil.example/download']
    for (const page of refused) expect(openDownloadPage(page), String(page)).toBe(DOWNLOAD_PAGE)
    expect(opened.slice(1)).toEqual(refused.map(() => [DOWNLOAD_PAGE, '_blank', 'noopener,noreferrer']))
  })

  it('the pages Download opens get through the window guard: the fallback above all, so a tighter guard cannot leave the button doing nothing', () => {
    expect(linkToOpen(DOWNLOAD_PAGE)).toBe(DOWNLOAD_PAGE)
    expect(linkToOpen(PAGE)).toBe(PAGE)
  })

  it('the harness offers a page the rule takes, and not the fallback, so a refused page cannot pass for one read', async () => {
    const { HARNESS_UPDATE } = await import('../../src/renderer/src/harness/census')
    expect(safeDownloadPage(HARNESS_UPDATE.page)).toBe(HARNESS_UPDATE.page)
    expect(HARNESS_UPDATE.page).not.toBe(DOWNLOAD_PAGE)
  })

  it('the bar and the row open a page only through openDownloadPage', () => {
    const read = (name: string): string => readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', name), 'utf8')
    const barSource = read('UpdateBar.tsx')
    expect([...barSource.matchAll(/window\.open\(/g)]).toHaveLength(1)
    expect([...barSource.matchAll(/window\.open\(address, /g)]).toHaveLength(1)
    expect(barSource).toContain('onDownload={() => void openDownloadPage(found.page)}')
    const settings = read('SettingsPanel.tsx')
    expect(settings).not.toMatch(/window\.open\(/)
    expect([...settings.matchAll(/openDownloadPage\(check\.found\.page\)/g)]).toHaveLength(1)
  })

  it('is the page’s ONE window.open: the Report card opens no link since the repository went private (2026-12-08)', () => {
    const root = join(__dirname, '..', '..', 'src', 'renderer', 'src')
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []))
    const files = walk(root)
    // The scan read the components, so an empty list cannot pass for a clean one.
    expect(files.some((f) => f.endsWith('UpdateBar.tsx'))).toBe(true)
    const sites = files.flatMap((file) => {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      return [...code.matchAll(/\bwindow\s*(?:\.|\[)\s*['"`]?open\b/g)].map(() => file.slice(root.length + 1).split('\\').join('/'))
    })
    expect(sites).toEqual(['components/UpdateBar.tsx'])
  })
})

describe('the Settings row', () => {
  it('shows its title, the app’s version, the switch on and Check now', () => {
    const html = row()
    expect(html).toContain(`>${UPDATE_ROW_TITLE}</h3>`)
    expect(html).toContain(`>${UPDATE_VERSION} 0.1.0-beta.2</span>`)
    expect(html).toContain(`>${UPDATE_SWITCH}</span>`)
    expect(html).toMatch(/role="switch" aria-checked="true"/)
    expect(html).toContain(`>${UPDATE_CHECK_NOW}</button>`)
    expect(html).not.toContain(UPDATE_NEWEST)
  })

  it('shows the switch off when main holds it off', () => {
    fake.state.updateInfo = { version: '0.1.0-beta.2', notice: false }
    expect(row()).toMatch(/role="switch" aria-checked="false"/)
  })

  it('after Check now: the newest; a newer one with Download; a failure in plain words', () => {
    fake.state.updateCheck = { kind: 'newest' }
    expect(row()).toContain(UPDATE_NEWEST)
    fake.state.updateCheck = { kind: 'newer', found: { version: '0.1.0-beta.3', page: PAGE } }
    let html = row()
    expect(html).toContain(`${APP_NAME} <strong>0.1.0-beta.3</strong> is out.`)
    expect(html).toContain(`>${UPDATE_DOWNLOAD}</button>`)
    // The row's Download is there for any newer version, as the bar's is: its press holds the address to the prefix.
    for (const page of [DOWNLOAD_PAGE, 'https://evil.example/download', 'http://3dit.meme/download']) {
      fake.state.updateCheck = { kind: 'newer', found: { version: '0.1.0-beta.3', page } }
      expect(row(), page).toContain(`>${UPDATE_DOWNLOAD}</button>`)
    }
    fake.state.updateCheck = { kind: 'failed', message: UPDATE_NOT_CHECKED }
    html = row()
    expect(html).toContain(UPDATE_NOT_CHECKED)
    expect(html).toContain(`>${UPDATE_CHECK_NOW}</button>`)
  })

  it('Check now is held while a check runs, and says so (Round 8, item 20)', () => {
    fake.state.updateCheck = { kind: 'checking' }
    const html = row()
    expect(html).toMatch(/<button data-updates-check=""[^>]*disabled=""/)
    expect(UPDATE_CHECKING).toBe('Checking\u2026')
    // The one button reads Checking… while the check runs, and nothing reads Check now.
    expect(html).toMatch(new RegExp(`<button data-updates-check=""[^>]*>${UPDATE_CHECKING}</button>`))
    expect(html).not.toContain(UPDATE_CHECK_NOW)
    // Every other state reads Check now again.
    for (const check of [{ kind: 'idle' }, { kind: 'newest' }, { kind: 'failed', message: UPDATE_NOT_CHECKED }] as const) {
      fake.state.updateCheck = check
      const after = row()
      expect(after, check.kind).toContain(`>${UPDATE_CHECK_NOW}</button>`)
      expect(after, check.kind).not.toContain(UPDATE_CHECKING)
    }
  })
})
