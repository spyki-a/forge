import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BINARIES_BODY, BINARIES_TITLE, CRASH_BODY, CRASH_TITLE, PRELOAD_BODY, PRELOAD_TITLE } from '../src/main/crashWords'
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
    expect(CRASH_BODY).not.toMatch(/not saved/i)
    expect(CRASH_BODY).toMatch(/every minute/)
    expect(CRASH_BODY).toMatch(/offers to bring that copy back/)
    // "every minute" is the window's own interval.
    expect(AUTOSAVE_INTERVAL_MS).toBe(60_000)
    for (const words of [CRASH_TITLE, CRASH_BODY, PRELOAD_TITLE, PRELOAD_BODY, BINARIES_TITLE, BINARIES_BODY]) {
      expect(words).not.toMatch(/Cmd|Ctrl|Forge|\(|code|crashed \(|ffmpeg|preload|\//)
    }
  })

  it('each of main’s three error dialogs shows these words and nothing of the error', () => {
    const boxes = [...index.matchAll(/dialog\.showErrorBox\(([^)]*)\)/g)].map((m) => m[1])
    expect(boxes).toEqual(['CRASH_TITLE, CRASH_BODY', 'PRELOAD_TITLE, PRELOAD_BODY', 'BINARIES_TITLE, BINARIES_BODY'])
    expect(index).not.toMatch(/not saved automatically|details\.reason\}\)\. /)
  })

  it('after a crash, closing the window does not ask to save what a dead window cannot save', () => {
    // The render-process-gone handler, whole: from its line to the next handler.
    const at = index.indexOf("webContents.on('render-process-gone'")
    expect([...index.matchAll(/webContents\.on\('render-process-gone'/g)].length).toBe(1)
    const handler = index.slice(at, index.indexOf('\n  })', at))
    expect(handler).toContain('dialog.showErrorBox(CRASH_TITLE, CRASH_BODY)')
    expect(handler).toMatch(/\bmenuState = EMPTY_MENU_STATE\b/)
  })
})
