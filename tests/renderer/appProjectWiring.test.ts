import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * App.tsx's wiring of the polish audit's round 1 (items 1, 3, 5, 7): App is
 * never rendered in a test here, so its effects are pinned by their source,
 * every anchor counted (CLAUDE.md). What the wiring hands on is tested in
 * projectRoutes.test.ts (the question and its rules), projectSwap.test.ts
 * (the store) and errorBoundary.test.ts (the card).
 */

const root = resolve(__dirname, '../..')
const app = readFileSync(resolve(root, 'src/renderer/src/App.tsx'), 'utf8')
const count = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length

/** The text of the makeProjectRoutes({ … }) call: the deps App hands the routes. */
function routeDeps(): string {
  expect(count(app, /makeProjectRoutes\(\{/g)).toBe(1)
  const start = app.indexOf('makeProjectRoutes({')
  const end = app.indexOf('[saveNow]', start)
  expect(end).toBeGreaterThan(start)
  return app.slice(start, end)
}

describe('every way App replaces the project goes through the routes', () => {
  it('App loads, starts and reads a project only inside the routes’ deps', () => {
    const deps = routeDeps()
    for (const call of [/\.loadProject\(/g, /\.newProject\(/g, /window\.forge\.openProject\(/g, /window\.forge\.recoverProject\(/g]) {
      expect(count(app, call), String(call)).toBe(1)
      expect(count(deps, call), String(call)).toBe(1)
    }
    // The recovered autosave keeps its changes: `opts` reaches loadProject (`unsaved` is set by routes.recover).
    expect(deps).toContain('useEditor.getState().loadProject(opened.project, opened.path, opened.decisions, opts)')
    expect(deps).toContain('askSave: () => window.forge.askSave()')
    expect(deps).toContain('save: () => saveNow()')
    expect(deps).toContain('stopRecording: () => stopVoiceOver()')
    expect(deps).toMatch(/dirty: s\.dirty, recording: s\.recording !== null, projectId: s\.project\.id \?\? null/)
  })

  it('every save goes through saveOpenProject, wired once in the store (Round 10, 10.2): nothing else writes the file or marks it saved', () => {
    const store = readFileSync(resolve(root, 'src/renderer/src/store.ts'), 'utf8')
    // The wiring, one place: the page's write, the mark with the project that was written, the autosave.
    const from = store.indexOf('export function saveTheOpen(')
    const wiring = store.slice(from, store.indexOf('\n}\n', from))
    expect(from).toBeGreaterThan(-1)
    expect(wiring).toContain('saveOpenProject(')
    for (const [what, pattern] of [['the write', /window\.forge\.saveProject\(/g], ['the mark', /\bmarkSaved\(/g]] as const) {
      expect(count(store, pattern), what).toBe(1)
      expect(count(wiring, pattern), what).toBe(1)
      expect(count(app, pattern), what).toBe(0)
    }
    // Its two callers: App's saveNow, which answers true only for a save with everything in it, and Best clips.
    expect(count(app, /\bsaveTheOpen\(/g)).toBe(1)
    expect(app).toContain("return (await saveTheOpen(forceDialog)) === 'saved'")
    expect(count(store, /await saveTheOpen\(/g)).toBe(1)
  })

  it('the autosave has what is typed in Narration this moment, before it reads the project', () => {
    expect(count(app, /window\.forge\.autosaveProject\(/g)).toBe(1)
    expect(app).toMatch(/useEditor\.getState\(\)\.settlePosters\(\)\n\s*const \{ project, projectPath, decisions, dirty \} = useEditor\.getState\(\)\n\s*if \(!dirty\) return\n\s*void window\.forge\.autosaveProject\(project, /)
  })

  it('the routes’ notice (the depth layers left on the other computer, item 13) reaches the store as information', () => {
    const deps = routeDeps()
    expect(count(deps, /notify:/g)).toBe(1)
    expect(deps).toContain("notify: (text) => useEditor.getState().notify(text)\n")
  })

  it('File > Open, Open Recent and Cmd/Ctrl+O are openNow, and openNow is routes.openFromFile', () => {
    expect(count(app, /routes\.openFromFile\(/g)).toBe(1)
    const openNow = app.slice(app.indexOf('const openNow = useCallback('), app.indexOf('const crashed = useRef('))
    expect(openNow).toContain('await routes.openFromFile(path)')
    // Three callers: the menu's Open, Open Recent's path, the hotkey.
    expect(count(app, /void openNow\(/g)).toBe(3)
    expect(app).toContain("case 'open': void openNow(); break")
    expect(app).toContain('window.forge.onMenuOpen((path) => void openNow(path))')
    expect(app).toMatch(/'\$mod\+o': \(e\) => \{\s*e\.preventDefault\(\)\s*void openNow\(\)/)
  })

  it('New Project’s Start is routes.startNew, and the card closes only when it started', () => {
    expect(count(app, /routes\s*\.startNew\(choice\)/g)).toBe(1)
    expect(app).toMatch(/\.startNew\(choice\)\s*\.then\(\(started\) => \{\s*if \(started\) setNewOpen\(false\)/)
  })

  it('Recover is routes.recover, and the bar goes only once the autosave is in the window', () => {
    expect(count(app, /routes\s*\.recover\(recovery\.file\)/g)).toBe(1)
    expect(app).toMatch(/\.recover\(recovery\.file\)\s*\.then\(\(recovered\) => \{\s*if \(recovered\) setRecovery\(null\)/)
  })

  it('Discard deletes that autosave copy, by the offer’s project id, unless it is the open project’s', () => {
    const bars = [...app.matchAll(/<div\s+data-recovery-bar/g)]
    expect(bars).toHaveLength(1)
    const bar = app.slice(bars[0].index!, app.indexOf('</div>\n      )}', bars[0].index!))
    const discard = bar.slice(bar.indexOf('</button>'), bar.lastIndexOf('Discard'))
    expect(count(bar, />\s*Discard\s*</g)).toBe(1)
    expect(discard).toContain('const projectId = discardedAutosave(recovery.projectId, useEditor.getState().project.id)')
    expect(discard).toContain('if (projectId) void window.forge.clearAutosave(projectId)')
    expect(discard).toContain('setRecovery(null)')
  })
})

describe('the window’s crash boundary is inside App', () => {
  it('one boundary, with the save and the crash flag, around the layout; the Notices outside it', () => {
    expect(count(app, /<ErrorBoundary\b/g)).toBe(1)
    expect(count(app, /<\/ErrorBoundary>/g)).toBe(1)
    const open = app.indexOf('<ErrorBoundary')
    const close = app.indexOf('</ErrorBoundary>')
    const inside = app.slice(open, close)
    expect(inside).toContain('onSave={() => void saveNow()}')
    expect(inside).toMatch(/onCrashChange=\{\(down\) => \{\s*crashed\.current = down\s*\}\}/)
    for (const part of ['<Header />', '<UpdateBar ', 'data-recovery-bar', '<NewProject', '<Group orientation="horizontal" className="flex-1">']) {
      expect(inside, part).toContain(part)
    }
    expect(count(app, /<Notices \/>/g)).toBe(1)
    expect(app.indexOf('<Notices />')).toBeGreaterThan(close)
    // App's own effects (the autosave, the menu, its state, the keys) are above its return, so the boundary never unmounts them.
    const appReturn = app.indexOf('  return (\n    <div className="relative flex h-full flex-col')
    expect(appReturn).toBeGreaterThan(0)
    for (const effect of ['window.setInterval(', 'window.forge.onMenuCommand(', 'window.forge.reportMenuState(', 'const off = tinykeys(window,']) {
      expect(count(app, new RegExp(effect.replace(/[.(]/g, '\\$&'), 'g')), effect).toBe(1)
      expect(app.indexOf(effect), effect).toBeLessThan(appReturn)
    }
    // main.tsx's boundary around App stays, the last resort for a throw in App itself.
    const main = readFileSync(resolve(root, 'src/renderer/src/main.tsx'), 'utf8')
    expect(main).toMatch(/<ErrorBoundary>\s*<App \/>\s*<\/ErrorBoundary>/)
  })

  it('under the card the menu’s editing commands and its cards do nothing; Save, Save As and Stop recording still run', () => {
    expect(app).toContain('if (crashed.current && !WHILE_CRASHED.has(command)) return')
    const set = /const WHILE_CRASHED = new Set\(\[([^\]]*)\]\)/.exec(app)
    expect(set).not.toBeNull()
    const names = [...set![1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    for (const kept of ['save', 'saveAs', 'stopRecording']) expect(names).toContain(kept)
    for (const edit of ['undo', 'redo', 'cut', 'paste', 'duplicate', 'delete', 'selectAll', 'export']) expect(names).not.toContain(edit)
    // Each of these opens a card inside the crashed layout: it showed nothing, then came up after Try again.
    for (const card of ['new', 'open', 'shortcuts', 'report', 'setup']) expect(names).not.toContain(card)
    // It is an allow list: anything added to it gets through under the card, so nothing else may be in it.
    for (const name of names) expect(['save', 'saveAs', 'stopRecording'], name).toContain(name)
  })

  it('under the card the editing keys and Open do nothing; Save and Save As still answer', () => {
    const set = /const KEYS_WHILE_CRASHED = new Set\(\[([^\]]*)\]\)/.exec(app)
    expect(set).not.toBeNull()
    const keys = [...set![1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    for (const kept of ['$mod+s', '$mod+Shift+s']) expect(keys).toContain(kept)
    for (const edit of ['Delete', 'Backspace', 'KeyS', '$mod+z', '$mod+v', '$mod+d', '$mod+o', '$mod+/']) expect(keys).not.toContain(edit)
    for (const key of keys) expect(['$mod+s', '$mod+Shift+s'], key).toContain(key)
    // Every binding goes through `live`, which checks the flag, and the one ignore of Round 3 items 5 and 6
    // (shortcutKeys.ts) decides which keys reach them; tinykeys' own default ignore is not used.
    expect(count(app, /tinykeys\(window,/g)).toBe(1)
    expect(app).toMatch(
      /const off = tinykeys\(window, Object\.fromEntries\(Object\.entries\(keys\)\.map\(\(\[key, run\]\) => \[key, live\(key, run\)\]\)\), \{\s*ignore: \(e\) => shortcutIgnored\(e, arrival\.byPointer\)\s*\}\)/
    )
    expect(app).toMatch(/if \(!crashed\.current \|\| KEYS_WHILE_CRASHED\.has\(key\)\) runShortcut\(e, run\)/)
    // The listeners go when the effect does.
    expect(app).toMatch(/return \(\) => \{\s*off\(\)\s*window\.removeEventListener\('pointerdown', onPointer, true\)/)
  })
})
