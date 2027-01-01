import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * A raw error never reaches the screen (docs/BETA.md R2 item 5).
 *
 * Every toast, notice and status line that shows why something failed is
 * built through src/shared/errorText.ts: `caughtError(err)` in a catch (the
 * raw text to the log, the plain sentence to the screen), `plainError(text)`
 * for a failure main sends up as data (a job's error, the AI helper's status),
 * and `unwrapError(err)` only to MATCH on main's words ('Cancelled', the
 * speech model's "not downloaded yet"), never to show them. Before this, about
 * sixty places showed `err instanceof Error ? err.message : String(err)` as
 * it came: "Error invoking remote method 'sidecar:transcribe': SidecarError:
 * The AI helper stopped (code 9009)", and ffmpeg's output naming the person's
 * folders.
 *
 * This walks the renderer's own source (the harness is not the interface)
 * and holds the rule for the future: a caught error's text is read only on a
 * line that writes to the console, or at the few places listed below, each
 * with its reason and its exact count, so a new one cannot hide behind them.
 * Anchors are counted, never trusted to be unique (CLAUDE.md).
 */

const root = resolve(__dirname, '../..')
const posix = (path: string): string => relative(root, path).split(sep).join('/')
const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return walk(path)
    return /\.tsx?$/.test(entry.name) ? [path] : []
  })

const files = walk(resolve(root, 'src/renderer/src')).filter((p) => !posix(p).startsWith('src/renderer/src/harness/'))
const lines = files.flatMap((p) => readFileSync(p, 'utf8').split('\n').map((text, i) => ({ at: posix(p), line: i + 1, text })))

/**
 * A caught error's own text: its message (also `err?.message` and
 * `(err as Error).message`), its String, the error put whole into a template,
 * added to a string, or stringified.
 */
const NAMES = '(?:err|error|e|reason|exc)'
const RAW_READ = new RegExp(
  [
    `\\b${NAMES}\\??\\.message\\b`,
    `\\(${NAMES} as [A-Za-z]+\\)\\.message\\b`,
    `String\\(${NAMES}\\)`,
    `\\$\\{${NAMES}\\}`,
    `\\b(?:err|error)\\s*\\+\\s*['"\x60]`,
    `JSON\\.stringify\\((?:err|error)\\b`
  ].join('|'),
  'g'
)

/**
 * The places a caught error's text may still be read off the console, each
 * with what it does with it. Exact counts: one more is a failure.
 */
const ALLOWED: Record<string, { count: number; why: string }> = {
  // The worker's start failure is a reason the pool LOGS ("Graphic frames are encoded on the main thread: …") and never shows.
  'src/renderer/src/encodePool.ts': { count: 2, why: 'the reason a worker did not start, logged by startWorkers' },
  // The worker posts its failure to the pool, which rejects with it; every caller of a bake catches through caughtError.
  'src/renderer/src/graphicEncodeWorker.ts': { count: 2, why: 'a worker’s failure posted to the pool, thrown on to callers' }
}

describe('a raw error never reaches the screen (R2 item 5)', () => {
  it('the walk reads the renderer: the store and the panels are in it', () => {
    for (const at of ['src/renderer/src/store.ts', 'src/renderer/src/App.tsx', 'src/renderer/src/components/ExportStrip.tsx']) {
      expect(files.map(posix)).toContain(at)
    }
  })

  it('a caught error’s text is read only for the console, or at the listed places', () => {
    const reads = lines.flatMap((l) => [...l.text.matchAll(RAW_READ)].map((m) => ({ ...l, read: m[0] })))
    // The anchor does find reads: the console's are among them (graphicCanvas logs four), so none below means none, not unseen.
    expect(reads.filter((r) => r.at === 'src/renderer/src/graphicCanvas.ts' && /console\./.test(r.text)).length).toBeGreaterThanOrEqual(4)
    const shown = reads.filter((r) => !/console\.(?:warn|error|log|info|debug)\(/.test(r.text))
    const byFile = new Map<string, number>()
    for (const r of shown) byFile.set(r.at, (byFile.get(r.at) ?? 0) + 1)
    const outside = shown.filter((r) => !(r.at in ALLOWED)).map((r) => `${r.at}:${r.line}: ${r.text.trim()}`)
    expect(outside).toEqual([])
    for (const [at, { count, why }] of Object.entries(ALLOWED)) expect(byFile.get(at) ?? 0, `${at} (${why})`).toBe(count)
  })

  it('no hand-made strip of Electron’s wrapping and no local copy of the idiom: one function', () => {
    const strips = lines.filter((l) => /remote method/i.test(l.text) && !/^\s*(?:\/\/|\*|\/\*)/.test(l.text))
    expect(strips.map((l) => `${l.at}:${l.line}`)).toEqual([])
    for (const gone of ['helperErrorText', 'const errorText', 'const message = (err']) {
      expect(lines.filter((l) => l.text.includes(gone)).map((l) => `${l.at}:${l.line}`), gone).toEqual([])
    }
  })

  it('unwrapError is matched on, never shown: no notify, set or template takes it', () => {
    const uses = lines.filter((l) => l.text.includes('unwrapError('))
    // It is used (the store matches 'Cancelled' and the speech model's sentence): an empty list would prove nothing.
    expect(uses.length).toBeGreaterThanOrEqual(3)
    for (const u of uses) {
      const where = `${u.at}:${u.line}: ${u.text.trim()}`
      expect(/notify\(unwrapError|error: unwrapError|\$\{unwrapError|setError\(unwrapError/.test(u.text), where).toBe(false)
      expect(/^\s*(?:const raw = unwrapError\(err\)|if \(!?\/cancel\/i\.test\(unwrapError\(err\)\)\))/.test(u.text) || /^\s*import /.test(u.text), where).toBe(true)
    }
  })

  it('the widened anchor sees every form it names (a self-check on made-up lines)', () => {
    for (const line of ['notify((err as Error).message)', 'notify(err?.message)', 'notify(`${e}`)', 'notify(`${reason}`)', "notify(err + '')", 'notify(JSON.stringify(err))', 'notify(String(exc))']) {
      expect([...line.matchAll(RAW_READ)].length, line).toBe(1)
    }
  })

  /*
   * A failure main sends up as DATA (a job's error, a probe's failed list) is
   * not a caught error, so RAW_READ cannot see it: the critics found two shown
   * raw (a failed link download's toast, the audition's probe failure). Every
   * line that builds a toast or a stored line from such an `.error` field
   * reads it inside plainError.
   */
  it('a failure main sends up as data reaches a toast or a stored line only through plainError', () => {
    const DATA_ERROR = /(?<![\w.$])([A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[\d+\])*\??)\.error\b(?!\s*\()/g
    const builds = lines.filter((l) => /\bnotify\(|\bset\(\{|setError\(/.test(l.text))
    const reads = builds.flatMap((l) =>
      [...l.text.matchAll(DATA_ERROR)]
        .filter((m) => m[1] !== 'console')
        .map((m) => ({ where: `${l.at}:${l.line}: ${l.text.trim()}`, plain: l.text.slice(0, m.index).endsWith('plainError(') }))
    )
    // The anchor does find them: the import notices are among the plain ones. (The download's toast read its
    // job's error on its notify line until Round 6, item 6; it is now read once, below, for the toast and the
    // Clip download's stored line alike.)
    expect(reads.filter((r) => r.plain).length).toBeGreaterThanOrEqual(4)
    expect(reads.filter((r) => !r.plain).map((r) => r.where)).toEqual([])
  })

  it('a failed download’s reason is put in plain words once, and both the toast and the Clip download’s line take that', () => {
    const store = readFileSync(resolve(root, 'src/renderer/src/store.ts'), 'utf8')
    // Every read of a job's error in the store: exactly one, and inside plainError.
    const reads = [...store.matchAll(/^.*\bjob\.error\b.*$/gm)].map((m) => m[0])
    expect(reads.filter((l) => /plainError\(job\.error\)/.test(l))).toHaveLength(1)
    for (const line of reads) expect(line.replace(/plainError\(job\.error\)/g, '').replace(/\bjob\.error\s*\?/g, '').replace(/&& job\.error\b/g, ''), line).not.toMatch(/\bjob\.error\b/)
    const plainAt = [...store.matchAll(/const plain = job\.status === 'failed' && job\.error \? plainError\(job\.error\) : null/g)]
    expect(plainAt).toHaveLength(1)
    // The toast and the settle use it, as written: no second plainError, no raw error.
    const after = store.slice(plainAt[0].index, plainAt[0].index + 900)
    expect(after).toMatch(/get\(\)\.notify\(plain\)/)
    expect(after).toMatch(/settleLinkClip\(job\.id, job\.status === 'cancelled' \? \{ kind: 'stopped' \} : \{ kind: 'failed', error: plain \}\)/)
  })

  it('a model server’s reason, which can hold a hosted server’s raw answer, is drawn through plainError', () => {
    const settings = readFileSync(resolve(root, 'src/renderer/src/components/SettingsPanel.tsx'), 'utf8')
    // Under the boxes of a server chosen by name, and on Auto the title of its state.
    expect([...settings.matchAll(/\{reasonHere\(asked\.reason\)\}/g)].length).toBe(1)
    expect([...settings.matchAll(/title=\{[^}]*\? reasonHere\(asked\.reason\) : undefined\}/g)].length).toBe(1)
    expect([...settings.matchAll(/const reasonHere = \(reason: string\): string => plainError\(reason\)\./g)].length).toBe(1)
    expect([...settings.matchAll(/[{?]\s*\w+\??\.reason\s*[}:]/g)].length).toBe(0)
    const director = readFileSync(resolve(root, 'src/renderer/src/components/Director.tsx'), 'utf8')
    expect([...director.matchAll(/plainError\(chosen\.reason\)/g)].length).toBe(1)
    // The raw reason drawn as it is, alone or with a default after it.
    expect([...director.matchAll(/\{chosen\??\.reason\s*(?:\}|\?\?)/g)].length).toBe(0)
  })

  it('a failure main sends up as data is shown through plainError: a job’s error, an import’s', () => {
    const exportStrip = readFileSync(resolve(root, 'src/renderer/src/components/ExportStrip.tsx'), 'utf8')
    // Both places a job's error is drawn: the headline's tooltip and the job's card.
    expect([...exportStrip.matchAll(/job\.error\b/g)].length).toBe(4)
    expect([...exportStrip.matchAll(/plainError\((?:headline\.)?job\.error\)/g)].length).toBe(2)
    const store = readFileSync(resolve(root, 'src/renderer/src/store.ts'), 'utf8')
    // The three import notices (Choose, Upload, a drop) give main's failure in plain words, one notice per import
    // (POLISH.md Round 6 item 3): each reason through plainError on its own notify line, where the test above sees it.
    expect([...store.matchAll(/\$\{f\.error\}/g)].length).toBe(0)
    expect([...store.matchAll(/reason: f\.error\b/g)].length).toBe(0)
    expect([...store.matchAll(/\$\{plainError\(f\.error\)\}/g)].length).toBe(0)
    const sites = [...store.matchAll(/^.*reason: plainError\(f\.error\).*$/gm)].map((m) => m[0])
    expect(sites).toHaveLength(3)
    for (const line of sites) expect(line, line).toMatch(/\bnotify\(importFailedText\(/)
    // And no import notice per file any more.
    expect([...store.matchAll(/failed\.forEach\(\(f\) => notify\(/g)].length).toBe(0)
  })
})
