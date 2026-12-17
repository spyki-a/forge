import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { startDrag } from '../../src/renderer/src/drag'

/*
 * Only the opener of an undo group closes it (docs/POLISH.md, Round 3,
 * item 1): begin() says false, and changes nothing, when a group is already
 * open, so a caller that commits anyway would close another's group early,
 * and a caller that opens and never commits leaves history off for good
 * (Waveform committed only with a clip selected).
 */

const RENDERER = resolve(__dirname, '../../src/renderer/src')

/** A source file's name from the renderer's folder, with forward slashes on every system (Windows joins with a backslash). */
const named = (path: string): string => path.slice(RENDERER.length + 1).split(sep).join('/')

function sources(dir: string): { file: string; text: string }[] {
  const out: { file: string; text: string }[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...sources(path))
    else if (/\.tsx?$/.test(entry.name)) out.push({ file: named(path), text: readFileSync(path, 'utf8') })
  }
  return out
}

describe('every caller of begin() keeps its answer', () => {
  const all = sources(RENDERER)
  // The files that take the store's pair: `useEditor((s) => s.begin)`, or the store itself.
  const callers = all.filter((s) => s.text.includes('useEditor((s) => s.begin)') || s.file === 'store.ts')

  it('the callers are found (so the checks below are not passing on nothing)', () => {
    const names = callers.map((c) => c.file)
    for (const known of ['store.ts', 'components/Timeline.tsx', 'components/CropOverlay.tsx', 'components/FadeHandles.tsx', 'components/MusicRange.tsx', 'components/Waveform.tsx']) {
      expect(names).toContain(known)
    }
  })

  it('no begin() is called as a bare statement, its answer thrown away', () => {
    for (const { file, text } of callers) {
      const bare = [...text.matchAll(/^\s*(get\(\)\.)?begin\(\)\s*$/gm)]
      expect(bare.map((m) => m[0].trim()), file).toEqual([])
    }
  })

  it('no store commit() is called unconditionally in a component that opens groups', () => {
    for (const { file, text } of callers) {
      if (file === 'store.ts') continue
      const bare = [...text.matchAll(/^\s*commit\(\)\s*$/gm)]
      expect(bare.map((m) => m[0].trim()), file).toEqual([])
    }
  })

  /*
   * A second press while a drag is still held (a second finger on the
   * Surface, a pen and a finger, two MusicRange handles): its begin() says
   * false, and a flag ASSIGNED that answer forgot the group the first press
   * opened, so neither release committed and history stayed off for good.
   */
  it('a press that stores begin()’s answer keeps a group its own earlier press opened', () => {
    const sites: string[] = []
    for (const { file, text } of callers) {
      if (file === 'store.ts') continue
      // Not a `const x = begin()`: a fresh local per press cannot forget anything.
      for (const m of text.matchAll(/^\s*(?!const\b)(\S+) = begin\(\)(.*)$/gm)) {
        sites.push(file)
        expect([' || opened.current', ' || held'], `${file}: ${m[0].trim()}`).toContain(m[2])
      }
    }
    // Timeline, CropOverlay twice, MusicRange, Waveform.
    expect(sites).toHaveLength(5)
  })

  it('every commit() in a component with an opened flag is under exactly that flag (an audition’s release commits too)', () => {
    let count = 0
    for (const { file, text } of callers) {
      if (file === 'store.ts') continue
      for (const m of text.matchAll(/^.*\bcommit\(\).*$/gm)) {
        if (/^\s*(\/\/|\*)/.test(m[0])) continue
        count++
        expect(['if (opened.current) commit()', 'if (opened) commit()', 'if (own) commit()'], `${file}: ${m[0].trim()}`).toContain(m[0].trim())
      }
    }
    expect(count).toBeGreaterThanOrEqual(10)
  })

  it('MusicRange and Waveform close a group they opened when they are taken away mid-drag', () => {
    for (const name of ['components/MusicRange.tsx', 'components/Waveform.tsx']) {
      const text = callers.find((c) => c.file === name)!.text
      const unmount = [...text.matchAll(/\(\) => \(\) => \{\r?\n\s*if \(opened\.current\) commit\(\)\r?\n\s*opened\.current = false\r?\n\s*\},\r?\n\s*\[commit\]/g)]
      expect(unmount, name).toHaveLength(1)
    }
  })
})

describe('startDrag commits only the group its begin() opened', () => {
  const listeners = new Map<string, () => void>()
  function fakeWindow(): void {
    listeners.clear()
    vi.stubGlobal('window', {
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name)
    })
    vi.stubGlobal('requestAnimationFrame', () => 1)
    vi.stubGlobal('cancelAnimationFrame', () => undefined)
  }
  afterEach(() => vi.unstubAllGlobals())
  const event = { preventDefault: () => undefined, stopPropagation: () => undefined }

  it('a drag that opened the group commits it on release', () => {
    fakeWindow()
    let commits = 0
    startDrag(event, { onFrame: () => undefined }, () => true, () => commits++)
    listeners.get('pointerup')!()
    expect(commits).toBe(1)
  })

  it('a drag inside a group already open leaves the closing to that group’s opener', () => {
    fakeWindow()
    let commits = 0
    startDrag(event, { onFrame: () => undefined }, () => false, () => commits++)
    listeners.get('pointerup')!()
    expect(commits).toBe(0)
  })
})
