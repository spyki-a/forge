import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * Fine-tuning Round 8, item 12: the build's clock in the header.
 *
 * The header drew the build's time (e.g. 14:32:07) and a tooltip about a stale
 * running app in every build, the installed one included, where it means
 * nothing to the person. It is drawn only in development now: behind
 * `import.meta.env.DEV`, which a production `electron-vite build` sets false,
 * so the branch, the clock and its tooltip are dropped from the packaged
 * bundle. vitest runs with DEV true, so what is read here is the source; the
 * built bundle is read after `npm run build` (the record says how).
 */

const app = readFileSync(join(__dirname, '../../src/renderer/src/App.tsx'), 'utf8')

/** The end of the parenthesis opened at `open`. */
function closing(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return i
  }
  throw new Error(`no closing parenthesis for ${open}`)
}

describe('the header’s build clock', () => {
  it('is drawn only in development, its tooltip with it', () => {
    const clock = [...app.matchAll(/BUILD_STAMP\.slice\(11, 19\)/g)]
    expect(clock, 'the clock, once').toHaveLength(1)
    const tip = [...app.matchAll(/the running app is stale/g)]
    expect(tip, 'its tooltip, once').toHaveLength(1)
    const guards = [...app.matchAll(/\{import\.meta\.env\.DEV && \(/g)]
    const holding = guards.filter((g) => {
      const open = g.index! + g[0].length - 1
      const end = closing(app, open)
      return clock[0].index! > open && clock[0].index! < end && tip[0].index! > open && tip[0].index! < end
    })
    expect(holding, 'one DEV guard holds the clock and its tooltip').toHaveLength(1)
    // The guarded element is the one span: the clock is its text and the tooltip its title.
    const open = holding[0].index! + holding[0][0].length - 1
    const inner = app.slice(open + 1, closing(app, open)).trim()
    expect(inner.startsWith('<span')).toBe(true)
    expect(inner.endsWith('</span>')).toBe(true)
  })
})
