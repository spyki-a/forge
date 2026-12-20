import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  afterCrash,
  BINARIES_BODY,
  BINARIES_TITLE,
  CRASH_RELOAD_BODY,
  CRASH_RELOAD_GRACE_MS,
  CRASH_STAY_BODY,
  CRASH_TITLE,
  crashWords,
  PRELOAD_BODY,
  PRELOAD_TITLE
} from '../src/main/crashWords'
import { AUTOSAVE_INTERVAL_MS } from '@shared/project/recovery'

/*
 * Main's own dialogs (docs/BETA.md R2 item 5): the crash dialog said "Your
 * project was not saved automatically … use Cmd+S early next time", which was
 * untrue (the window autosaves every minute while there are unsaved changes,
 * and the next launch offers the autosave back) and Mac-only; it also showed
 * Chromium's reason code. The preload dialog showed the error's message, and
 * the binaries one the full path of the missing ffmpeg (the person's folder).
 */
const index = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')

describe('the crash dialog says what is true', () => {
  it('never that nothing was saved, and says the copy is offered back', () => {
    for (const body of [CRASH_RELOAD_BODY, CRASH_STAY_BODY]) {
      expect(body).not.toMatch(/not saved/i)
      expect(body).toMatch(/every minute/)
      expect(body).toMatch(/offers to bring that copy back/)
    }
    // "every minute" is the window's own interval.
    expect(AUTOSAVE_INTERVAL_MS).toBe(60_000)
    for (const words of [CRASH_TITLE, CRASH_RELOAD_BODY, CRASH_STAY_BODY, PRELOAD_TITLE, PRELOAD_BODY, BINARIES_TITLE, BINARIES_BODY]) {
      expect(words).not.toMatch(/Cmd|Ctrl|Forge|\(|code|crashed \(|ffmpeg|preload|\/|\u2014/)
    }
  })

  // The words of Round 8, item 19, character for character: the window stopped (it did not close), and what happens on OK.
  it('says the window stopped, and only the reload’s words promise it opens again', () => {
    expect(CRASH_TITLE).toBe('The window stopped unexpectedly')
    expect(crashWords('reload')).toEqual({
      title: 'The window stopped unexpectedly',
      body: 'The window will open again when you press OK. While a project has unsaved changes, the app keeps a copy of it every minute, and the window offers to bring that copy back. Changes from the last minute may be missing.'
    })
    expect(crashWords('stay')).toEqual({
      title: 'The window stopped unexpectedly',
      body: 'Quit and reopen the app. While a project has unsaved changes, the app keeps a copy of it every minute, and when it next opens it offers to bring that copy back. Changes from the last minute may be missing.'
    })
  })

  it('reloads after a first stop, and not after a clean exit or a second stop within a minute', () => {
    const t = 1_000_000_000
    expect(CRASH_RELOAD_GRACE_MS).toBe(60_000)
    // The first stop.
    expect(afterCrash(null, t, 'crashed')).toBe('reload')
    expect(afterCrash(null, t, 'oom')).toBe('reload')
    // A window closing, or the app quitting: never revived.
    expect(afterCrash(null, t, 'clean-exit')).toBe('stay')
    expect(afterCrash(t - 3 * 60 * 60 * 1000, t, 'clean-exit')).toBe('stay')
    // A second stop within a minute of the reload.
    expect(afterCrash(t, t + 1, 'crashed')).toBe('stay')
    expect(afterCrash(t, t + 59_999, 'crashed')).toBe('stay')
    // A minute on, and hours later.
    expect(afterCrash(t, t + 60_000, 'crashed')).toBe('reload')
    expect(afterCrash(t, t + 3 * 60 * 60 * 1000, 'killed')).toBe('reload')
  })

  it('each of main’s three error dialogs shows these words and nothing of the error', () => {
    // Round 8, item 19: the crash dialog's words are chosen by what happens after it (crashWords), so its box shows `words`.
    const boxes = [...index.matchAll(/dialog\.showErrorBox\(([^)]*)\)/g)].map((m) => m[1])
    expect(boxes).toEqual(['words.title, words.body', 'PRELOAD_TITLE, PRELOAD_BODY', 'BINARIES_TITLE, BINARIES_BODY'])
    expect(index).not.toMatch(/not saved automatically|details\.reason\}\)\. /)
  })

  it('after a crash, closing the window does not ask to save what a dead window cannot save', () => {
    // The render-process-gone handler, whole: from its line to the next handler.
    const at = index.indexOf("webContents.on('render-process-gone'")
    expect([...index.matchAll(/webContents\.on\('render-process-gone'/g)].length).toBe(1)
    const handler = index.slice(at, index.indexOf('\n  })', at))
    expect(handler).toContain('dialog.showErrorBox(words.title, words.body)')
    expect(handler).toMatch(/\bmenuState = EMPTY_MENU_STATE\b/)
  })

  it('opens the page again only when afterCrash says so and the window is still there, remembering when, per window', () => {
    const at = index.indexOf("webContents.on('render-process-gone'")
    const handler = index.slice(at, index.indexOf('\n  })', at))
    // The handler is whole: it ends at its own closing line, after the reload.
    expect(handler).toContain('window.webContents.reload()')
    expect([...index.matchAll(/webContents\.reload\(\)/g)]).toHaveLength(1)
    expect(handler).toContain('const action = afterCrash(reloadedAt, Date.now(), details.reason)')
    expect(handler).toContain('const words = crashWords(action)')
    expect(handler).toMatch(/if \(action === 'reload' && !window\.isDestroyed\(\)\) \{\n(?:\s+\/\/[^\n]*\n)?\s+if \(window\.isFullScreen\(\)\) window\.setFullScreen\(false\)\n\s+reloadedAt = Date\.now\(\)\n\s+window\.webContents\.reload\(\)\n/)
    // The fresh page learns of full screen only from the enter/leave events (fullScreen.ts), so a window reloaded in full
    // screen would show no Exit button: it leaves full screen first, once, inside the reload's branch (review of Round 8).
    expect([...index.matchAll(/window\.setFullScreen\(false\)/g)]).toHaveLength(1)
    // The reload comes after the dialog and after the resets, never before them.
    const order = ['dialog.showErrorBox(words.title, words.body)', 'menuState = EMPTY_MENU_STATE', 'leaving.pageGone()', 'window.webContents.reload()'].map((s) => handler.indexOf(s))
    expect(order.every((i) => i > -1)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // Per window: the time is a local of createWindow, declared once, before the handler.
    expect([...index.matchAll(/let reloadedAt: number \| null = null/g)]).toHaveLength(1)
    const create = index.indexOf('function createWindow(): void {')
    const declared = index.indexOf('let reloadedAt: number | null = null')
    expect(declared).toBeGreaterThan(create)
    expect(declared).toBeLessThan(at)
  })
})
