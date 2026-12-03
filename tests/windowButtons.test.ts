import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WINDOW_BUTTONS_BOTTOM, WINDOW_BUTTONS_END, WINDOW_BUTTONS_ROOM, windowButtonsBox, windowButtonsRoom } from '../src/shared/windowButtons'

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

  it('the overlap check keeps the buttons’ corner clear where the room is kept, and the room clears it', () => {
    expect(windowButtonsBox('MacIntel', false)).toEqual({ left: 0, top: 0, right: WINDOW_BUTTONS_END, bottom: WINDOW_BUTTONS_BOTTOM })
    expect(WINDOW_BUTTONS_ROOM).toBeGreaterThan(WINDOW_BUTTONS_END)
    expect(windowButtonsBox('MacIntel', true)).toBeNull()
    expect(windowButtonsBox('Win32', false)).toBeNull()
  })

  it('the update bar takes the same room as the recovery bar', () => {
    const bar = readFileSync(join(__dirname, '../src/renderer/src/components/UpdateBar.tsx'), 'utf8')
    expect([...bar.matchAll(/style=\{\{ paddingLeft: Math\.max\(16, room\) \}\}/g)]).toHaveLength(1)
    expect([...bar.matchAll(/room=\{windowButtonsRoom\(PLATFORM, fullScreen\)\}/g)]).toHaveLength(1)
    // And App hands it the window's own full-screen state, as the recovery bar reads it: every mount of the bar.
    const app = readFileSync(join(__dirname, '../src/renderer/src/App.tsx'), 'utf8')
    const mounts = [...app.matchAll(/<UpdateBar\b[^>]*\/>/g)].map((m) => m[0])
    expect(mounts).toEqual(['<UpdateBar fullScreen={fullScreen} />'])
  })
})
