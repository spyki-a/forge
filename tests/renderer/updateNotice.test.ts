import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/appName'
import {
  RELEASE_PAGE_PREFIX,
  UPDATE_CHECK_NOW,
  UPDATE_DOWNLOAD,
  UPDATE_LATER,
  UPDATE_NEWEST,
  UPDATE_NOT_CHECKED,
  UPDATE_ROW_TITLE,
  UPDATE_SWITCH,
  UPDATE_VERSION
} from '@shared/update'
import { UpdateBarView, openReleasePage } from '../../src/renderer/src/components/UpdateBar'
import { UpdatesSection } from '../../src/renderer/src/components/SettingsPanel'

/*
 * The update notice on the page: the bar (UpdateBar.tsx) and the Settings
 * row (SettingsPanel.tsx UpdatesSection), drawn to static markup over a plain
 * stand-in for the store (as settingsPanelRender.test.ts does). What it
 * holds: Download is drawn, and opens, only for a page under the project's
 * releases, and only through window.open (which main's window guard hands
 * the system for https only); the bar keeps the Mac's window buttons' room
 * as the recovery bar does; the row's words and its three results.
 */

const fake = vi.hoisted(() => ({ state: {} as Record<string, unknown> }))
vi.mock('../../src/renderer/src/store', () => ({
  useEditor: (select: (s: Record<string, unknown>) => unknown) => select(fake.state)
}))

const PAGE = `${RELEASE_PAGE_PREFIX}tag/v0.1.0-beta.3`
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

const bar = (page: string | null, room = 84): string =>
  renderToStaticMarkup(createElement(UpdateBarView, { found: { version: '0.1.0-beta.3', page }, room, onDownload: () => undefined, onLater: () => undefined }))
const row = (): string => renderToStaticMarkup(createElement(UpdatesSection))

describe('the bar', () => {
  it('says the app’s name, the version and "is out.", with Download and Later', () => {
    const html = bar(PAGE)
    expect(html).toContain(`${APP_NAME} <strong>0.1.0-beta.3</strong> is out.`)
    expect(html).toContain(`>${UPDATE_DOWNLOAD}</button>`)
    expect(html).toContain(`>${UPDATE_LATER}</button>`)
  })

  it('has no Download for a page that is not the project’s own, and keeps Later', () => {
    for (const page of [null, 'https://evil.example/forge/releases/tag/v1', 'http://github.com/spyki-a/forge/releases/tag/v1']) {
      const html = bar(page)
      expect(html, String(page)).not.toContain('data-update-download')
      expect(html, String(page)).toContain(`>${UPDATE_LATER}</button>`)
    }
  })

  it('keeps the Mac’s window buttons’ room at its left, as the recovery bar does', () => {
    expect(bar(PAGE, 84)).toContain('padding-left:84px')
    expect(bar(PAGE, 0)).toContain('padding-left:16px')
  })

  it('Download opens the release’s page through window.open, and nothing else', () => {
    expect(openReleasePage(PAGE)).toBe(true)
    expect(opened).toEqual([[PAGE, '_blank', 'noopener,noreferrer']])
    for (const page of [null, 'https://evil.example/', 'javascript:alert(1)', `${RELEASE_PAGE_PREFIX}../../evil`]) {
      expect(openReleasePage(page), String(page)).toBe(false)
    }
    expect(opened).toHaveLength(1)
  })

  it('the bar and the row open a page only through openReleasePage', () => {
    const read = (name: string): string => readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', name), 'utf8')
    const barSource = read('UpdateBar.tsx')
    expect([...barSource.matchAll(/window\.open\(/g)]).toHaveLength(1)
    expect(barSource).toContain('onDownload={() => void openReleasePage(found.page)}')
    const settings = read('SettingsPanel.tsx')
    expect(settings).not.toMatch(/window\.open\(/)
    expect([...settings.matchAll(/openReleasePage\(check\.found\.page\)/g)]).toHaveLength(1)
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
    fake.state.updateCheck = { kind: 'newer', found: { version: '0.1.0-beta.3', page: null } }
    expect(row()).not.toContain(`>${UPDATE_DOWNLOAD}</button>`)
    // The row's Download is held to the releases page as the bar's is: a page that is not one has no button.
    for (const page of ['https://evil.example/forge/releases/tag/v1', 'http://github.com/spyki-a/forge/releases/tag/v1']) {
      fake.state.updateCheck = { kind: 'newer', found: { version: '0.1.0-beta.3', page } }
      expect(row(), page).not.toContain(`>${UPDATE_DOWNLOAD}</button>`)
    }
    fake.state.updateCheck = { kind: 'failed', message: UPDATE_NOT_CHECKED }
    html = row()
    expect(html).toContain(UPDATE_NOT_CHECKED)
    expect(html).toContain(`>${UPDATE_CHECK_NOW}</button>`)
  })

  it('Check now is held while a check runs', () => {
    fake.state.updateCheck = { kind: 'checking' }
    expect(row()).toMatch(/<button data-updates-check=""[^>]*disabled=""/)
  })
})
