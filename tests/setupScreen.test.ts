import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

/*
 * The first-run setup card (src/renderer/src/components/SetupScreen.tsx,
 * src/shared/setup.ts), read as source: ONE SOURCE OF TRUTH. Its rows are the
 * components Settings and the Library draw, so it holds no key field, no
 * bridge call and no console call of its own; the key keeps its one field in
 * SettingsPanel.tsx (tests/settingsPanel.test.ts counts it there), and every
 * download stays a press on a row Settings also has. Plus where the card is
 * mounted, opened and reopened (App.tsx, the Help menu, Settings' foot).
 *
 * Source anchors are counted, never trusted to be unique (CLAUDE.md).
 */

const root = resolve(__dirname, '..')
const source = (path: string): string => readFileSync(resolve(root, path), 'utf8')
const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const count = (text: string, needle: string): number => [...text.matchAll(new RegExp(escapeRe(needle), 'g'))].length

const SETUP = 'src/renderer/src/components/SetupScreen.tsx'
const APP = 'src/renderer/src/App.tsx'
const PANEL = 'src/renderer/src/components/SettingsPanel.tsx'

/** Every identifier and string in the file, parsed: what the card could call, read or show. */
function names(path: string): { identifiers: string[]; strings: string[] } {
  const file = ts.createSourceFile(path, source(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const identifiers: string[] = []
  const strings: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) identifiers.push(node.text)
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) strings.push(node.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { identifiers, strings }
}

describe('the setup card holds nothing of its own', () => {
  const card = source(SETUP)
  const { identifiers, strings } = names(SETUP)

  it('no key field, no key, no bridge call, no console', () => {
    expect(count(card, 'type="password"')).toBe(0)
    // The keyboard's own names (e.key, onKeyDown, KeyboardEvent, the Escape listener) are not a key; anything else key-shaped is.
    expect(identifiers.filter((n) => /key|secret|token/i.test(n) && !['key', 'onKey', 'onKeyDown', 'KeyboardEvent'].includes(n))).toEqual([])
    expect(count(card, 'window.forge')).toBe(0)
    expect(identifiers).not.toContain('forge')
    expect(count(card, 'console.')).toBe(0)
    // No input of its own at all: every field on the card is a section's.
    expect(count(card, '<input')).toBe(0)
    expect(count(card, '<select')).toBe(0)
    expect(count(card, '<textarea')).toBe(0)
  })

  it('no download, install or provider press of its own: those are the rows’ (and the subject finder’s one store action)', () => {
    // Parsed names, so a comment that says "download" is not a press.
    for (const own of [
      'setDirectorProvider',
      'setDirectorSettings',
      'refreshDirector',
      'installHelper',
      'pressHelper',
      'getSpeechModel',
      'chooseSpeechModel',
      'refreshSpeechModels',
      'installAssetPack',
      'install',
      'remove',
      'cancelSpeechModel'
    ]) {
      expect(identifiers, own).not.toContain(own)
    }
    expect(identifiers.filter((n) => /download/i.test(n))).toEqual([])
    expect(strings.filter((s) => /download/i.test(s))).toEqual([])
    // The subject finder's press goes through the store, once.
    expect(count(card, 'useEditor((s) => s.getSubjectModel)')).toBe(1)
    expect(strings.filter((s) => /https?:/.test(s))).toEqual([])
    // No request and no link of its own: the network is main's alone, a link the window guard's.
    for (const net of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'ipcRenderer', 'openExternal', 'shell']) {
      expect(identifiers, net).not.toContain(net)
    }
    expect(count(card, '.open(')).toBe(0)
    expect(count(card, 'href=')).toBe(0)
  })

  it('draws the sections Settings and the Library draw, each once', () => {
    for (const reused of ['<HelperStatusSection />', '<SpeechModelSection legend={false} />', '<ModelServersSection />', '<PackRow ']) {
      expect(count(card, reused), reused).toBe(1)
    }
    // Imported from where Settings and the Library define them, not copied.
    expect(card).toMatch(/import \{ HelperStatusSection, ModelServersSection, SpeechModelSection, useHelperRow, useSpeechModelsAsked \} from '\.\/SettingsPanel'/)
    expect(card).toMatch(/import \{ PackRow, useLoadedPacks \} from '\.\/PackList'/)
    for (const defined of ['function HelperStatusSection', 'function SpeechModelSection', 'function ModelServersSection', 'function PackRow', 'function AddressBox']) {
      expect(count(card, defined), defined).toBe(0)
    }
  })

  it('its own words are named constants in src/shared/setup.ts: no literal sentence in the card', () => {
    // JSX text and string literals that read as words (a class list, an attribute value or a key name is not one).
    const words = strings.filter((s) => /[A-Za-z]{3,}\s+[a-z]{2,}/.test(s.trim()) && !/^[a-z0-9-[\]/:.%]+( [a-z0-9-[\]/:.%]+)*$/.test(s.trim()))
    expect(words).toEqual([])
  })
})

describe('the card’s shape and keys', () => {
  const card = source(SETUP)

  it('fits the smallest window: never taller than the window, its header and foot kept, its body the part that scrolls', () => {
    expect([...card.matchAll(/data-setup-card=""/g)]).toHaveLength(1)
    expect(card).toMatch(/className="fixed inset-0 z-\[60\] flex items-center justify-center bg-ink-950\/70 p-6"/)
    // The dialog's own class, the next className after its data attribute.
    expect([...card.matchAll(/data-setup-card=""[^]*?className="([^"]*)"/g)].map((m) => m[1].split(' ').slice(0, 6).join(' '))).toEqual(['flex max-h-full w-full max-w-xl flex-col overflow-hidden'])
    expect([...card.matchAll(/data-setup-body="" className="min-h-0 flex-1 [^"]*overflow-y-auto/g)]).toHaveLength(1)
    // The header (title and X), the intro and the foot (the keeps-going line and Later) each keep their height.
    expect([...card.matchAll(/<div className="flex shrink-0 items-center justify-between/g)]).toHaveLength(2)
    expect([...card.matchAll(/data-setup-intro="" className="shrink-0 /g)]).toHaveLength(1)
  })

  it('a press on the scrim does nothing (a stray click must not lose it mid-download); only Later, the X and Escape close it', () => {
    expect(card).not.toMatch(/addEventListener\('pointerdown'/)
    expect(card).not.toMatch(/addEventListener\('mousedown'/)
    // The scrim's own tag: written on one line, its class and nothing else.
    expect([...card.matchAll(/<div className="fixed inset-0 z-\[60\][^"]*">/g)]).toHaveLength(1)
    expect(count(card, 'onClick={onClose}')).toBe(2)
    expect(count(card, 'useEditor((s) => s.closeSetup)')).toBe(1)
  })

  it('keys pressed inside it stop at the card, but Escape, so Space and the arrows do not drive playback underneath', () => {
    expect([...card.matchAll(/onKeyDown=\{\(e\) => \{\s*if \(e\.key !== 'Escape'\) e\.stopPropagation\(\)\s*\}\}/g)]).toHaveLength(1)
    // and pressed outside it while it is on top, by a capture listener on the window (tests/renderer/setupScreen.test.tsx drives it).
    expect(count(card, "window.addEventListener('keydown', guard, true)")).toBe(1)
    expect(count(card, "window.removeEventListener('keydown', guard, true)")).toBe(1)
  })
})

describe('Settings keeps the one key field, and the sections are where the card reads them', () => {
  const panel = source(PANEL)
  it('exports the three sections the card draws, and Settings draws them in its old order', () => {
    for (const fn of ['export function HelperStatusSection(', 'export function SpeechModelSection(', 'export function ModelServersSection(', 'export function useSpeechModelsAsked(']) {
      expect(count(panel, fn), fn).toBe(1)
    }
    // HelperSection is the two together, the speech model inside the helper's section, before its foot line.
    expect([...panel.matchAll(/<HelperStatusSection>\s*<SpeechModelSection \/>\s*<\/HelperStatusSection>/g)]).toHaveLength(1)
    const card = panel.slice(panel.indexOf('function SettingsCard('), panel.indexOf('export function ModelServersSection('))
    const order = ['<ModelServersSection />', '<HelperSection />', '<UpdatesSection />', 'name="Hosted voice"', 'name="Pexels"', '{SETUP_REOPEN}']
    const at = order.map((part) => {
      expect(count(card, part), part).toBe(1)
      return card.indexOf(part)
    })
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // Settings asks the speech models as it opens, through the hook the card shares.
    expect(count(card, 'useSpeechModelsAsked()')).toBe(1)
  })
})

describe('where the card opens', () => {
  const app = source(APP)

  it('App mounts it once, unconditionally, under the cards Help opens over it, and asks the settings once at the start', () => {
    const mount = '<SetupScreen covered={shortcutsOpen || reportOpen || newOpen} />'
    expect(count(app, '<SetupScreen')).toBe(1)
    expect(app).toMatch(/\n\s*<SetupScreen covered=\{shortcutsOpen \|\| reportOpen \|\| newOpen\} \/>\n/)
    // The Shortcuts and Report cards share its z-[60]: a later sibling paints on top, so they come after it.
    for (const over of ['{shortcutsOpen && <Shortcuts ', '{reportOpen && <ReportProblem ']) {
      expect(count(app, over), over).toBe(1)
      expect(app.indexOf(over), over).toBeGreaterThan(app.indexOf(mount))
    }
    for (const card of ['src/renderer/src/components/Shortcuts.tsx', 'src/renderer/src/components/ReportProblem.tsx']) {
      expect(source(card), card).toContain('fixed inset-0 z-[60]')
    }
    // New project is drawn over every card by its own z.
    expect(source('src/renderer/src/components/NewProject.tsx')).toContain('fixed inset-0 z-[70]')
    expect([...app.matchAll(/useEffect\(\(\) => \{\s*void useEditor\.getState\(\)\.checkSetup\(\)\s*\}, \[\]\)/g)]).toHaveLength(1)
    expect(count(app, 'checkSetup(')).toBe(1)
  })

  it('Help > Set Up… opens it, through the store', () => {
    expect([...app.matchAll(/case 'setup': s\.setSetupOpen\(true\); break/g)]).toHaveLength(1)
  })

  it('Settings’ foot line opens it, through the store', () => {
    const panel = source(PANEL)
    expect(count(panel, 'useEditor((s) => s.setSetupOpen)')).toBe(1)
    expect(count(panel, 'onClick={() => openSetup(true)}')).toBe(1)
  })
})

describe('Help > Set Up…', () => {
  it('sends the page its command and nothing else, and Help keeps its one report item', async () => {
    vi.resetModules()
    const opened: string[] = []
    vi.doMock('electron', () => ({
      app: { getName: () => 'forge' },
      Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: () => undefined },
      shell: { openExternal: async (url: string) => void opened.push(url), showItemInFolder: () => undefined }
    }))
    const { buildMenu, EMPTY_MENU_STATE } = await import('../src/main/menu')
    const sent: unknown[] = []
    const window = { isDestroyed: () => false, webContents: { send: (...args: unknown[]) => void sent.push(args) } }
    type Item = { label?: string; click?: () => void; submenu?: Item[] }
    const template = buildMenu(window as never, EMPTY_MENU_STATE) as unknown as Item[]
    const help = template.find((item) => item.label === 'Help')!.submenu!
    const labels = help.map((i) => i.label)
    expect(labels).toEqual(expect.arrayContaining(['Keyboard Shortcuts', 'Set Up…', 'Show Logs', 'Report a Problem…']))
    expect(labels.filter((l) => /set ?up/i.test(l ?? ''))).toEqual(['Set Up…'])
    expect(help.filter((i) => /report|issue/i.test(i.label ?? ''))).toHaveLength(1)
    // The order that reads best: what to set up before what to do when something goes wrong.
    expect(labels.indexOf('Set Up…')).toBeLessThan(labels.indexOf('Report a Problem…'))
    help.find((i) => i.label === 'Set Up…')!.click!()
    expect(sent).toEqual([['menu:command', 'setup']])
    expect(opened).toEqual([])
    vi.doUnmock('electron')
  })
})
