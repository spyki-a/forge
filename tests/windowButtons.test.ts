import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WINDOW_BUTTONS_ROOM, windowButtonsRoom } from '../src/shared/windowButtons'

/*
 * The Mac's close, minimise and zoom buttons are drawn over the top left of
 * the page (titleBarStyle 'hiddenInset'). The recovery bar is the first thing
 * in the window when it shows, and its words began under them.
 */
describe('room for the window buttons on a Mac', () => {
  it('keeps the corner free on a Mac, past where the three buttons end', () => {
    // The buttons end about 72 px in; the room has to clear them.
    expect(windowButtonsRoom('MacIntel', false)).toBe(WINDOW_BUTTONS_ROOM)
    expect(WINDOW_BUTTONS_ROOM).toBeGreaterThanOrEqual(76)
  })

  it('asks for nothing in full screen, where macOS takes the buttons away', () => {
    expect(windowButtonsRoom('MacIntel', true)).toBe(0)
  })

  it('asks for nothing on Windows, which keeps its own title bar', () => {
    expect(windowButtonsRoom('Win32', false)).toBe(0)
    expect(windowButtonsRoom('', false)).toBe(0)
  })

  it('the recovery bar takes that room, and the window is still made without a title bar on a Mac', () => {
    const app = readFileSync(join(__dirname, '../src/renderer/src/App.tsx'), 'utf8')
    const bars = [...app.matchAll(/<div\s+data-recovery-bar[^>]*>/g)]
    expect(bars).toHaveLength(1)
    expect(bars[0][0]).toContain('paddingLeft: Math.max(16, windowButtonsRoom(PLATFORM, fullScreen))')

    // If main stops hiding the title bar, the room is no longer needed: this says so.
    const main = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
    expect([...main.matchAll(/titleBarStyle: process\.platform === 'darwin' \? 'hiddenInset' : 'default'/g)]).toHaveLength(1)
  })
})
