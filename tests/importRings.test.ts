import { describe, it, expect, vi } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

/*
 * Files that import each other in a ring.
 *
 * UI round 1, Build 5 (2026-12-24): assetPath.ts began to import
 * isLocalAbsolutePath from localPath.ts. localPath.ts imported one sentence
 * from errorText.ts, which imports sidecar/helperPython.ts, which imports
 * assetPath.ts: a ring of five. Whoever enters such a ring first is still
 * half-read when the ring comes back round to it, and localPath.ts READ its
 * import as it loaded (`export const NOT_A_LOCAL_FILE = PLAIN_FILE_NOT_LOCAL`).
 * The page enters at errorText.ts, so the app's window came up blank:
 * "Cannot access 'PLAIN_FILE_NOT_LOCAL' before initialization". Typecheck was
 * clean and all 10,165 tests passed, because a test that imports localPath.ts
 * or assetPath.ts first enters the ring at a harmless place.
 *
 * So two guards. The ring itself: no NEW ring among the source files (the
 * ones known today only use their imports inside functions, which is why they
 * work). And the fault as it showed: errorText.ts read first, then the
 * sentence.
 */

const ROOT = resolve(__dirname, '..')
const SRC = join(ROOT, 'src')

/** The files a source imports at load: `import type`, an import of types only and `import()` are not among them. */
export function loadImports(source: string): string[] {
  const out: string[] = []
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of code.matchAll(/^[ \t]*(?:import|export)[ \t]+(type[ \t]+)?([\w$\s{},*]*?)[ \t\n]*from[ \t]*['"]([^'"]+)['"]/gm)) {
    if (m[1]) continue
    const braces = /^\s*\{([^}]*)\}\s*$/.exec(m[2])
    if (braces) {
      const names = braces[1].split(',').map((n) => n.trim()).filter(Boolean)
      if (names.length > 0 && names.every((n) => n.startsWith('type '))) continue
    }
    out.push(m[3])
  }
  for (const m of code.matchAll(/^[ \t]*import[ \t]*['"]([^'"]+)['"]/gm)) out.push(m[1])
  return out
}

/** Every group of files that reach each other, a file that imports itself left out. */
export function rings(graph: Map<string, string[]>): string[][] {
  let next = 0
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const found: string[][] = []
  const visit = (v: string): void => {
    index.set(v, next)
    low.set(v, next)
    next++
    stack.push(v)
    onStack.add(v)
    for (const w of graph.get(v) ?? []) {
      if (!graph.has(w)) continue
      if (!index.has(w)) {
        visit(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!))
    }
    if (low.get(v) !== index.get(v)) return
    const group: string[] = []
    let w: string
    do {
      w = stack.pop()!
      onStack.delete(w)
      group.push(w)
    } while (w !== v)
    if (group.length > 1) found.push(group.sort())
  }
  for (const v of graph.keys()) if (!index.has(v)) visit(v)
  return found
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}

function resolveImport(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@shared/')) base = join(SRC, 'shared', spec.slice('@shared/'.length))
  else if (spec.startsWith('@/')) base = join(SRC, 'renderer', 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec)
  else return null
  for (const end of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    if (existsSync(base + end) && statSync(base + end).isFile()) return base + end
  }
  return null
}

/** The app's source as a graph, its files named from the repository's top with forward slashes. */
function sourceGraph(): Map<string, string[]> {
  const name = (file: string): string => relative(ROOT, file).split('\\').join('/')
  const graph = new Map<string, string[]>()
  for (const file of sourceFiles(SRC)) {
    const to = loadImports(readFileSync(file, 'utf8')).map((spec) => resolveImport(file, spec)).filter((f): f is string => f !== null)
    graph.set(name(file), [...new Set(to.map(name))])
  }
  return graph
}

/**
 * The rings there are today. Each works because none of its files reads an
 * import while it loads: every use is inside a function. A ring is allowed if
 * it lies INSIDE one of these, so taking a file out of a ring, or undoing a
 * ring, breaks nothing here.
 */
const KNOWN_RINGS: string[][] = [
  ['src/shared/errorText.ts', 'src/shared/logText.ts'],
  ['src/shared/reframe/keys.ts', 'src/shared/reframe/path.ts', 'src/shared/render/crop.ts']
]

describe('the ring finder itself', () => {
  it('reads a plain import, a re-export, a bare import and an import over several lines', () => {
    expect(loadImports("import { a } from './a'\nexport { b } from './b'\nexport * from './c'\nimport './d'\nimport {\n  e,\n  f\n} from './e'\nimport g, { h } from \"./g\"\n")).toEqual([
      './a', './b', './c', './e', './g', './d'
    ])
  })

  it('leaves out what is gone when the file runs: import type, export type, an import of types only, import()', () => {
    expect(loadImports("import type { A } from './a'\nexport type { B } from './b'\nimport { type C, type D } from './c'\nconst e = await import('./e')\n")).toEqual([])
    // One value among the types is an import at load.
    expect(loadImports("import { type C, d } from './c'\n")).toEqual(['./c'])
  })

  it('does not swallow the import that follows a line it passes over', () => {
    expect(loadImports("export type A = B\nimport { c } from './c'\n")).toEqual(['./c'])
    expect(loadImports("import type { A } from './a'\nimport { b } from './b'\n")).toEqual(['./b'])
    expect(loadImports("/*\n * import { x } from './x'\n */\n// import { y } from './y'\nimport { z } from './z'\n")).toEqual(['./z'])
  })

  it('finds a ring of two, a ring of five, and no ring in a chain or in a file that imports itself', () => {
    const graph = (edges: Record<string, string[]>): Map<string, string[]> => new Map(Object.entries(edges))
    expect(rings(graph({ a: ['b'], b: ['a'], c: ['a'] }))).toEqual([['a', 'b']])
    expect(rings(graph({ a: ['b'], b: ['c'], c: ['d'], d: ['e'], e: ['a'], f: ['a'] }))).toEqual([['a', 'b', 'c', 'd', 'e']])
    expect(rings(graph({ a: ['b'], b: ['c'], c: [] }))).toEqual([])
    expect(rings(graph({ a: ['a', 'b'], b: [] }))).toEqual([])
    // Two rings that share no file stay two.
    expect(rings(graph({ a: ['b'], b: ['a'], c: ['d'], d: ['c', 'a'] })).sort()).toEqual([['a', 'b'], ['c', 'd']])
  })
})

describe('the app’s source', () => {
  const graph = sourceGraph()

  it('is read: hundreds of files, and the imports this test is about are seen', () => {
    expect(graph.size).toBeGreaterThan(400)
    // The edge that closed the ring is still there, so a walk that sees no imports cannot pass.
    expect(graph.get('src/shared/assetPath.ts')).toContain('src/shared/localPath.ts')
    expect(graph.get('src/shared/sidecar/helperPython.ts')).toContain('src/shared/assetPath.ts')
    expect(graph.get('src/shared/errorText.ts')).toContain('src/shared/sidecar/helperPython.ts')
    expect(graph.get('src/renderer/src/store.ts')?.length ?? 0).toBeGreaterThan(20)
  })

  it('has no new ring of files that import each other', () => {
    const fresh = rings(graph).filter((ring) => !KNOWN_RINGS.some((known) => ring.every((file) => known.includes(file))))
    // If this names a ring: one of its files is read half-loaded by another. Break the ring (move what is
    // shared into a file that imports nothing), or make the import `import type` if only types cross it.
    expect(fresh).toEqual([])
  })

  it('localPath.ts imports nothing: both sides of the IPC and assetPath.ts read it, from anywhere', () => {
    expect(graph.get('src/shared/localPath.ts')).toEqual([])
  })
})

describe('the fault as it showed', () => {
  it('with errorText.ts read first, as the page reads it, the sentence for a file on a share is there', async () => {
    vi.resetModules()
    const errors = await import('@shared/errorText')
    const local = await import('@shared/localPath')
    expect(typeof local.NOT_A_LOCAL_FILE).toBe('string')
    expect(local.NOT_A_LOCAL_FILE).toMatch(/^This file is on a network share or online/)
    expect(errors.PLAIN_FILE_NOT_LOCAL).toBe(local.NOT_A_LOCAL_FILE)
  })

  it('and with each file of that ring read first', async () => {
    for (const first of ['@shared/assetPath', '@shared/localPath', '@shared/logText', '@shared/sidecar/helperPython', '@shared/errorText']) {
      vi.resetModules()
      await import(/* @vite-ignore */ first)
      const local = await import('@shared/localPath')
      const errors = await import('@shared/errorText')
      expect([first, local.NOT_A_LOCAL_FILE]).toEqual([first, errors.PLAIN_FILE_NOT_LOCAL])
      expect([first, typeof errors.PLAIN_FILE_NOT_LOCAL]).toEqual([first, 'string'])
    }
  })
})
