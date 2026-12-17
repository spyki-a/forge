import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

/*
 * Round 2, item 7: '+ Save current' named its settings through
 * window.prompt, which Electron does not answer in a page (it returns
 * nothing), so nothing was saved and nothing was said. The name is now asked
 * in a small field in the strip (ExportStrip.tsx), and no prompt is left
 * anywhere in the page.
 *
 * The field lives in the component's own state, which a static render cannot
 * open (no DOM here), so its wiring is pinned in the source, each anchor
 * counted; the census opens it for real by clicking '+ Save current'
 * (src/renderer/src/harness/census.ts, 'preset-naming').
 */

const ROOT = resolve(__dirname, '../../src/renderer/src')

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...sources(path))
    else if (/\.(ts|tsx)$/.test(name)) out.push(path)
  }
  return out
}

/**
 * A call of the page's prompt, however it is reached: window.prompt(,
 * globalThis.prompt(, self.prompt(, or the bare global prompt(. A word in a
 * sentence ("the prompt (…") or a comment naming it is not a call.
 */
const PROMPT = /\b(?:window|globalThis|self)\s*\.\s*prompt\s*\(|(?<![\w.$\s])prompt\(|^\s*prompt\(|[=(,]\s*prompt\(/gm

describe('no window.prompt in the page', () => {
  it('finds a prompt where one is written (the pattern works)', () => {
    expect('const name = window.prompt(\n'.match(PROMPT)).toHaveLength(1)
    expect('globalThis.prompt("x")'.match(PROMPT)).toHaveLength(1)
    expect('  prompt("x")'.match(PROMPT)).toHaveLength(1)
    // A word in a sentence, or a name ending in prompt, is not a call.
    expect('buildPrompt(x)'.match(PROMPT)).toBeNull()
    expect('the prompt.includes(x)'.match(PROMPT)).toBeNull()
    expect('was not the prompt ("x")'.match(PROMPT)).toBeNull()
    expect('// window.prompt does nothing in Electron'.match(PROMPT)).toBeNull()
    expect('const n = prompt("x")'.match(PROMPT)).toHaveLength(1)
  })

  it('has none under src/renderer', () => {
    const files = sources(ROOT)
    expect(files.length).toBeGreaterThan(50)
    const found = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(PROMPT)].map((m) => `${file.slice(ROOT.length + 1)}: ${m[0]}`)
    )
    expect(found).toEqual([])
  })
})

describe('+ Save current asks for the name in the strip', () => {
  const strip = readFileSync(join(ROOT, 'components/ExportStrip.tsx'), 'utf8')
  const count = (needle: string): number => strip.split(needle).length - 1

  it('opens a field seeded with the default name, and closes it on a second press', () => {
    expect(count("const [naming, setNaming] = useState<string | null>(null)")).toBe(1)
    expect(
      count(
        'setNaming((was) =>\n                  was === null ? `${ASPECTS[aspect].label} ${exportChoice.resolution} ${encoderInfo(exportChoice.encoder).label}` : null'
      )
    ).toBe(1)
    // The press is the button whose whole text is '+ Save current', and the field shows only while naming.
    const press = strip.indexOf('setNaming((was) =>')
    expect(strip.indexOf('+ Save current', press)).toBeGreaterThan(press)
    expect(count('{naming !== null && (')).toBe(1)
  })

  it('names the field, saves on Enter (the form) and closes on Escape', () => {
    expect(count('aria-label="Name these settings"')).toBe(1)
    const form = strip.slice(strip.indexOf('{naming !== null && ('), strip.indexOf('</form>'))
    expect(form.length).toBeGreaterThan(100)
    // Enter submits the form; a blank name saves nothing.
    expect(form).toContain('onSubmit={(e) => {')
    expect(form).toContain('const name = naming.trim()')
    expect(form).toContain('if (!name) return')
    expect(form.indexOf('void savePreset({')).toBeGreaterThan(form.indexOf('if (!name) return'))
    expect(form).toContain('                  name,\n')
    expect(form.indexOf('setNaming(null)')).toBeGreaterThan(form.indexOf('void savePreset({'))
    // Escape closes it.
    expect(form).toMatch(/if \(e\.key === 'Escape'\) \{[^}]*setNaming\(null\)/)
    // The Save button, held off while the name is blank.
    expect(form).toMatch(/<button\s+type="submit"\s+disabled=\{naming\.trim\(\) === ''\}[^>]*>\s*Save\s*<\/button>/)
    // What is saved is everything the panel shows, as before.
    expect(form).toContain('...exportChoice,')
    expect(form).toContain("suffix: `-${aspect.replace(':', 'x')}-${exportChoice.resolution}`")
    // The only savePreset in the strip is this one.
    expect(count('void savePreset(')).toBe(1)
  })
})
