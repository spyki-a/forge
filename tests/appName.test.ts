import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- js-yaml ships no types; packaging.test.ts reads the config the same way
import { load } from 'js-yaml'
import { APP_NAME } from '@shared/appName'

/*
 * The app's name on the page comes from one place (src/shared/appName.ts),
 * and that place is the packaged app's own name: docs/BETA.md R7 renamed the
 * app to 3dit in electron-builder.yml, and a page that kept the old name
 * would fail here. The recovery bar and the update bar both say it from
 * APP_NAME, and so do the window's title, the Mac's app menu, the
 * microphone's refusal, the helper's "another window" refusals, the Open and
 * Save dialogs and the project file's sentences.
 */

const ROOT = join(__dirname, '..')
const read = (...parts: string[]): string => readFileSync(join(ROOT, ...parts), 'utf8')

interface Builder {
  productName?: unknown
  extraMetadata?: { productName?: unknown; name?: unknown }
}

describe('the app’s name on the page', () => {
  it('is the packaged app’s productName', () => {
    const names = [...read('electron-builder.yml').matchAll(/^productName:\s*(.+?)\s*$/gm)].map((m) => m[1].replace(/^['"]|['"]$/g, ''))
    expect(names).toHaveLength(1)
    expect(APP_NAME).toBe(names[0])
  })

  it('is also the name written into the packaged package.json, which names the installed app’s data folder; development keeps its own', () => {
    /*
     * electron-builder writes `extraMetadata` into the packaged package.json
     * and nothing else of the config (app-builder-lib fileTransformer.js
     * modifyMainPackageJson); Electron names the app, and its userData
     * folder, after that file's productName before its name (electron.d.ts
     * getName()). So the installed app's folder is `3dit` only through this
     * key. And the repository's package.json must NOT carry a productName:
     * that would move development's data folder (`forge`, both machines)
     * too, stranding the owner's settings, keys, packs and models.
     */
    const config = load(read('electron-builder.yml')) as Builder
    expect(config.productName).toBe(APP_NAME)
    expect(config.extraMetadata?.productName).toBe(APP_NAME)
    // The code name stays: package.json's name is not overwritten in the packaged file either.
    expect(config.extraMetadata?.name).toBeUndefined()
    const pkg = JSON.parse(read('package.json')) as Record<string, unknown>
    expect(pkg).not.toHaveProperty('productName')
    expect(pkg.name).toBe('forge')
  })

  it('is what the recovery bar and the update bar say, never a name written a second time', () => {
    const app = read('src', 'renderer', 'src', 'App.tsx')
    expect([...app.matchAll(/\$\{APP_NAME\} has unsaved work from /g)]).toHaveLength(1)
    expect(app).not.toMatch(/Forge has unsaved/)
    const bar = read('src', 'renderer', 'src', 'components', 'UpdateBar.tsx')
    expect([...bar.matchAll(/\{APP_NAME\} <strong>\{found\.version\}<\/strong> \{UPDATE_IS_OUT\}/g)]).toHaveLength(1)
    const settings = read('src', 'renderer', 'src', 'components', 'SettingsPanel.tsx')
    expect([...settings.matchAll(/\{APP_NAME\} <strong>\{check\.found\.version\}<\/strong> \{UPDATE_IS_OUT\}/g)]).toHaveLength(1)
  })

  it('is the window’s title (index.html cannot import it, so it is held equal here)', () => {
    const titles = [...read('src', 'renderer', 'index.html').matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1])
    expect(titles).toEqual([APP_NAME])
  })

  it('is the Mac’s app menu, not the package’s name ("forge" in development)', async () => {
    vi.resetModules()
    vi.doMock('electron', () => ({
      app: { getName: () => 'forge' },
      Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu: () => undefined },
      shell: { showItemInFolder: () => undefined }
    }))
    const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    try {
      const { buildMenu, EMPTY_MENU_STATE } = await import('../src/main/menu')
      const window = { isDestroyed: () => false, webContents: { send: () => undefined } }
      const template = buildMenu(window as never, EMPTY_MENU_STATE) as unknown as { label?: string; submenu?: { role?: string }[] }[]
      const appMenu = template.find((item) => item.submenu?.some((i) => i.role === 'about'))
      expect(appMenu?.label).toBe(APP_NAME)
    } finally {
      Object.defineProperty(process, 'platform', platform)
      vi.doUnmock('electron')
      vi.resetModules()
    }
  })
})

/*
 * No "Forge" a person can read is left anywhere in the code that draws the
 * window, says main's sentences, or names a dialog: every one comes from
 * APP_NAME. Read as source: each string literal (quoted, double-quoted or a
 * template) on a line that is not a comment, in src/main, src/preload,
 * src/shared and src/renderer/src, plus the window's own HTML. What may keep
 * the old name, each named with its reason, is the allow list; every other
 * match fails with its file and line, so a later "Forge" says where it is.
 */
const MAY_SAY_FORGE: Record<string, string> = {
  // Empty since the critics' fixes of piece 2: a console line is in the log, and since piece 1 the log is
  // drawn in the Report card and sent with a report, so a log line is something a person can read too.
}

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      // The harness page is the developer's, never the person's.
      if (name === 'harness') continue
      out.push(...sourceFiles(path))
    } else if (/\.(ts|tsx)$/.test(name)) out.push(path)
  }
  return out
}

/**
 * Every "Forge" on a line that is not a comment, as `file:line: line`. Not only inside quotes: JSX text
 * (`<span>Forge has…</span>`, `Don't open Forge` with its apostrophe) puts words on screen with no quote
 * around them, and a quote-only scan let both through (a critic measured it, 2026-12-08). A declared
 * identifier (`type Forge`, `interface Forge`) is code, not words, and `ForgeApi` is not the word at all.
 */
function forgeInStrings(file: string): string[] {
  const rel = relative(ROOT, file).split('\\').join('/')
  const hits: string[] = []
  readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => {
      const code = line.trim()
      if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*') || code.startsWith('{/*')) return
      const words = code.replace(/\b(type|interface|class|enum|namespace|const|let|var|function)\s+Forge\b/g, '')
      if (/\bForge\b/.test(words)) hits.push(`${rel}:${i + 1}: ${code}`)
    })
  return hits
}

describe('no old name left on screen', () => {
  const files = ['src/main', 'src/preload', 'src/shared', 'src/renderer/src'].flatMap((d) => sourceFiles(join(ROOT, d)))

  it('reads a real tree (the scan is not empty, and it sees the sites that changed)', () => {
    const rels = files.map((f) => relative(ROOT, f).split('\\').join('/'))
    expect(files.length).toBeGreaterThan(300)
    expect(rels).toEqual(
      expect.arrayContaining([
        'src/main/ipc.ts',
        'src/main/menu.ts',
        'src/renderer/src/recorder.ts',
        'src/renderer/src/fallbackBridge.ts',
        'src/shared/project.ts',
        'src/shared/sidecar/install.ts',
        'src/shared/render/looks.ts'
      ])
    )
  })

  it('finds a "Forge" in a string when one is there, and not in a comment or a type (the detector works)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'forge-appname-'))
    try {
      const probe = join(dir, 'probe.ts')
      writeFileSync(
        probe,
        [
          "const a = 'The AI helper is in use by another Forge window'",
          '// Forge in a comment',
          ' * Forge in a block comment',
          '        {/* Forge in a JSX comment */}',
          'const b = `${x} Forge project`',
          'type Forge = 1',
          'const c = "ForgeApi"',
          '        <span>Forge has unsaved work</span>',
          "        <p>Don't open Forge</p>",
          '        Forge is ready.'
        ].join('\n')
      )
      expect(forgeInStrings(probe).map((hit) => hit.split(': ').slice(1).join(': '))).toEqual([
        "const a = 'The AI helper is in use by another Forge window'",
        'const b = `${x} Forge project`',
        '<span>Forge has unsaved work</span>',
        "<p>Don't open Forge</p>",
        'Forge is ready.'
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('has no "Forge" in any string the app shows', () => {
    const hits = files.filter((f) => !(relative(ROOT, f).split('\\').join('/') in MAY_SAY_FORGE)).flatMap(forgeInStrings)
    expect(hits).toEqual([])
  })

  it('allows no file to keep the old name (a log line is read in the Report card too)', () => {
    expect(Object.keys(MAY_SAY_FORGE)).toEqual([])
  })

  it('has no "Forge" in the window’s own page', () => {
    expect(read('src', 'renderer', 'index.html')).not.toMatch(/\bForge\b/)
  })

  it('leaves the old name only in pages no person sees (named here, so nobody wonders)', () => {
    // graphics.html is the offscreen graphics window's page (src/main/graphics/frameServer.ts: show: false);
    // harness.html is the developer's harness page. Neither is ever on a person's screen.
    // Held as a reason, not a snapshot: renaming either title is fine; what this checks is that graphics.html
    // is still only ever loaded into a hidden window, which is why the scan above need not read it.
    const server = read('src', 'main', 'graphics', 'frameServer.ts')
    expect([...server.matchAll(/graphics\.html/g)].length).toBeGreaterThan(0)
    expect([...server.matchAll(/new BrowserWindow\(/g)]).toHaveLength(1)
    expect(server).toMatch(/new BrowserWindow\(\{[^}]*show:\s*false/)
  })
})
