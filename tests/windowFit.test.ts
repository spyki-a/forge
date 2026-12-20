import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fitFirstWindow, type WorkArea } from '../src/main/windowFit'

/*
 * Fine-tuning Round 8, item 4: the first window on a small screen.
 *
 * The window is 1400 x 900 with a floor of 1100 x 680, and nothing read the
 * screen: a Windows laptop at 125% (a Surface's 2736 x 1824 at 200% too)
 * has a work area of 1368 x 864, and a 1920 x 1080 one at 150% of 1280 x 672,
 * so the window opened taller than the screen with its EXPORT strip under
 * the taskbar. main/windowFit.ts is pure; index.ts hands it the primary
 * display's work area.
 */

const DESIGN = { width: 1400, height: 900, minWidth: 1100, minHeight: 680 }
const area = (width: number, height: number, x = 0, y = 0): WorkArea => ({ x, y, width, height })

/** The window's box sits inside the work area. */
function inside(fit: ReturnType<typeof fitFirstWindow>, wa: WorkArea): boolean {
  return fit.x! >= wa.x && fit.y! >= wa.y && fit.x! + fit.width <= wa.x + wa.width && fit.y! + fit.height <= wa.y + wa.height
}

describe('a screen that fits the window', () => {
  it('gets the design back unchanged, with no place set and not maximised (the Mac, and every screen that fits)', () => {
    for (const wa of [area(1512, 944, 0, 38), area(2560, 1415, 0, 25), area(1920, 1040), area(1400, 900)]) {
      const fit = fitFirstWindow(DESIGN, wa)
      expect(fit).toEqual({ ...DESIGN, maximize: false })
      expect('x' in fit, `${wa.width}x${wa.height}`).toBe(false)
      expect('y' in fit, `${wa.width}x${wa.height}`).toBe(false)
    }
  })
})

describe('a screen too small for it', () => {
  it('1368 x 864 (125%, and a Surface at 200%): cut to the work area’s height, placed inside it, not maximised', () => {
    const wa = area(1368, 864)
    const fit = fitFirstWindow(DESIGN, wa)
    expect(fit.width).toBe(1368)
    expect(fit.height).toBe(864)
    expect(fit.minWidth).toBe(1100)
    expect(fit.minHeight).toBe(680)
    expect(fit.maximize).toBe(false)
    expect(inside(fit, wa)).toBe(true)
  })

  it('1536 x 816 (1920 x 1080 at 125%): wide enough and too short is still cut, in height only', () => {
    // The commonest Windows laptop: the width fits, so a check of the width alone would hand the 900 back.
    const wa = area(1536, 816)
    const fit = fitFirstWindow(DESIGN, wa)
    expect([fit.width, fit.height]).toEqual([1400, 816])
    expect([fit.minWidth, fit.minHeight]).toEqual([1100, 680])
    expect(fit.maximize).toBe(false)
    expect(fit.x).toBe(68)
    expect(fit.y).toBe(0)
    expect(inside(fit, wa)).toBe(true)
    // And the other way about: tall enough and too narrow is cut in width only.
    const narrow = fitFirstWindow(DESIGN, area(1280, 984))
    expect([narrow.width, narrow.height]).toEqual([1280, 900])
    expect(narrow.maximize).toBe(false)
    expect(inside(narrow, area(1280, 984))).toBe(true)
  })

  it('1280 x 672 (1920 x 1080 at 150%): the floor itself is cut, and the window is maximised', () => {
    const wa = area(1280, 672)
    const fit = fitFirstWindow(DESIGN, wa)
    expect([fit.width, fit.height]).toEqual([1280, 672])
    expect(fit.minWidth).toBe(1100)
    expect(fit.minHeight).toBe(672)
    expect(fit.maximize).toBe(true)
    expect(inside(fit, wa)).toBe(true)
  })

  it('a taskbar at the top or the left: the window starts below or beside it', () => {
    const top = area(1366, 728, 0, 40)
    const fit = fitFirstWindow(DESIGN, top)
    expect(fit.y).toBeGreaterThanOrEqual(40)
    expect(inside(fit, top)).toBe(true)
    const left = area(1300, 1040, 66, 0)
    const beside = fitFirstWindow(DESIGN, left)
    expect(beside.x).toBeGreaterThanOrEqual(66)
    expect(inside(beside, left)).toBe(true)
  })

  it('maximised exactly when the work area is under the floor, in either direction', () => {
    expect(fitFirstWindow(DESIGN, area(1100, 680)).maximize).toBe(false)
    expect(fitFirstWindow(DESIGN, area(1099, 800)).maximize).toBe(true)
    expect(fitFirstWindow(DESIGN, area(1300, 679)).maximize).toBe(true)
    expect(fitFirstWindow(DESIGN, area(1366, 720)).maximize).toBe(false)
    // Never larger than the work area, nor a floor above it.
    for (const wa of [area(1099, 800), area(1300, 679), area(1093, 574), area(1024, 728)]) {
      const fit = fitFirstWindow(DESIGN, wa)
      expect(fit.width).toBeLessThanOrEqual(wa.width)
      expect(fit.height).toBeLessThanOrEqual(wa.height)
      expect(fit.minWidth).toBeLessThanOrEqual(wa.width)
      expect(fit.minHeight).toBeLessThanOrEqual(wa.height)
      expect(inside(fit, wa)).toBe(true)
    }
  })
})

describe('index.ts opens the window through it', () => {
  const index = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
  const count = (s: string): number => index.split(s).length - 1

  it('fits once, inside createWindow, with the primary display’s work area, and the design written once', () => {
    expect(count('fitFirstWindow(')).toBe(1)
    expect(count('screen.getPrimaryDisplay().workArea')).toBe(1)
    const create = index.indexOf('function createWindow(): void {')
    const at = index.indexOf('fitFirstWindow(')
    const made = index.indexOf('mainWindow = new BrowserWindow({')
    expect(create).toBeGreaterThan(-1)
    expect(at).toBeGreaterThan(create)
    expect(made).toBeGreaterThan(at)
    // The design's four numbers, once, as one literal (tests/trimmerDock.test.ts reads them from it).
    const sizes = [...index.matchAll(/width: (\d+),\s*height: (\d+),\s*minWidth: (\d+),\s*minHeight: (\d+),/g)]
    expect(sizes).toHaveLength(1)
    expect(sizes[0].slice(1).map(Number)).toEqual([1400, 900, 1100, 680])
    expect(sizes[0].index!).toBeGreaterThan(at)
    expect(sizes[0].index!).toBeLessThan(made)
  })

  it('the window takes the fitted size, and is maximised before it is shown', () => {
    const made = index.indexOf('mainWindow = new BrowserWindow({')
    const options = index.slice(made, index.indexOf('\n  })', made))
    for (const line of ['width: fit.width,', 'height: fit.height,', 'minWidth: fit.minWidth,', 'minHeight: fit.minHeight,']) {
      expect(options, line).toContain(line)
    }
    expect(options).toContain('...(fit.x !== undefined && fit.y !== undefined ? { x: fit.x, y: fit.y } : {}),')
    const ready = index.indexOf("mainWindow.on('ready-to-show', () => {")
    const block = index.slice(ready, index.indexOf('\n  })', ready))
    const max = block.indexOf('if (fit.maximize) mainWindow?.maximize()')
    expect(max).toBeGreaterThan(-1)
    expect(max).toBeLessThan(block.indexOf('mainWindow?.show()'))
    expect(count('.maximize()')).toBe(1)
  })
})
