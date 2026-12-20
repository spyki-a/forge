import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * Fine-tuning Round 8, item 21: controls drawn only on hover.
 *
 * Tailwind 4 puts hover: and group-hover: under `@media (hover: hover)`, so a
 * control that is `opacity-0` until its row is hovered is never seen where
 * the pointer cannot hover (a Surface used as a tablet), and stays invisible
 * when the keyboard reaches it (opacity hides the focus ring too). Two such
 * buttons: the Media pool's Transcribe and a saved export setting's X. Each
 * now shows itself when the keyboard focuses it (`focus-visible`, which a
 * mouse click does not set) and faintly where there is no hover. Never
 * `group-focus-within`: a mouse click focuses a button in Chromium, so the
 * control would stay drawn after the pointer left. The fade grips are left:
 * selecting the clip shows them (FadeHandles.tsx).
 *
 * Measured with Tailwind 4.3.3's own compiler (the repo's): the arbitrary
 * variant `[@media(hover:none)]:opacity-60` compiles to
 * `@media (hover:none) { .\[\@media\(hover\:none\)\]\:opacity-60 { opacity: 60% } }`,
 * after `.opacity-0`, and `.focus-visible\:opacity-100:focus-visible` outranks it.
 */

const SRC = join(__dirname, '../../src/renderer/src')
const FOCUS = 'focus-visible:opacity-100'
const NO_HOVER = '[@media(hover:none)]:opacity-60'

function files(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== 'harness') out.push(...files(path))
    } else if (/\.tsx?$/.test(name)) out.push(path)
  }
  return out
}

/** Every quoted or template string in the source that names classes. */
function classStrings(source: string): string[] {
  return [...source.matchAll(/(['"`])((?:(?!\1)[^\n])*)\1/g)].map((m) => m[2])
}

/** A bare opacity-0 (no variant before it) together with a hover variant that shows it: drawn only on hover. */
const hoverOnly = (classes: string): boolean => /(?<![:\w/-])opacity-0(?![\w])/.test(classes) && /group-hover(?:\/\w+)?:opacity-100/.test(classes)

describe('a control drawn only on hover shows itself to the keyboard and where there is no hover', () => {
  const all = files(SRC).map((path) => ({ rel: relative(SRC, path).split('\\').join('/'), source: readFileSync(path, 'utf8') }))

  it('every one in the renderer, but the fade grips (shown when the clip is selected)', () => {
    const found: string[] = []
    for (const { rel, source } of all) {
      for (const classes of classStrings(source).filter(hoverOnly)) {
        if (rel === 'components/FadeHandles.tsx') continue
        found.push(rel)
        expect(classes, rel).toContain(FOCUS)
        expect(classes, rel).toContain(NO_HOVER)
      }
    }
    // The two this round found are among them (membership: a new one must carry the same classes).
    expect(found).toContain('components/MediaPool.tsx')
    expect(found).toContain('components/ExportStrip.tsx')
  })

  it('the Media pool’s Transcribe and a saved setting’s X, by their own words', () => {
    const pool = all.find((f) => f.rel === 'components/MediaPool.tsx')!.source
    const transcribe = [...pool.matchAll(/: 'Transcribe'\n/g)]
    expect(transcribe).toHaveLength(1)
    const button = pool.slice(pool.lastIndexOf('<button', transcribe[0].index!), pool.indexOf('</button>', transcribe[0].index!))
    expect(button).toContain(FOCUS)
    expect(button).toContain(NO_HOVER)

    const strip = all.find((f) => f.rel === 'components/ExportStrip.tsx')!.source
    const forget = [...strip.matchAll(/title="Forget these settings"/g)]
    expect(forget).toHaveLength(1)
    const x = strip.slice(strip.lastIndexOf('<button', forget[0].index!), strip.indexOf('</button>', forget[0].index!))
    expect(x).toContain(FOCUS)
    expect(x).toContain(NO_HOVER)
  })

  it('never focus-within: a mouse click would leave the control drawn after the pointer left', () => {
    for (const { rel, source } of all) expect(source, rel).not.toMatch(/focus-within/)
  })
})
