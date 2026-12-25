import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, posix, win32 } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { buildRenderPlan, RenderError, type RenderRequest } from '@shared/render/plan'
import { defaultMask } from '@shared/render/mask'
import { filterGraphOf } from '@shared/render/graphFile'
import { copyLooks, filterFilesOf, filterNameFate, filterNamesOf, isPrintableAscii, lookCopyName, LOOK_COPY, LOOK_COPY_MAX } from '../src/main/render/filterNames'
import { escapeFilterPath } from '@shared/captions/timeline'

/*
 * The names the export graph's filters open files by (Round 2 item 4, the
 * fix): a path with a letter outside printable ASCII is named relative to the
 * export's working folder, a look with no such name is copied first, and
 * every other path goes exactly as it always went. The Windows failure cannot
 * be reproduced on the Mac's build; tests/integration/nonLatinExport.int.test.ts
 * runs the whole export on both CI runners.
 */

/** Cyrillic and Greek, as the integration test uses: outside Windows-1252. */
const NL = 'Женя Ωμέγα'

/* ------------------------------------------------------------ the decision */

describe('filterNameFate: each file’s fate, from its path alone', () => {
  it('a path of printable ASCII is untouched, a space, a percent sign, a quote and brackets included, in both shapes', () => {
    for (const path of ['/Users/jane/Looks/warm look 100%.cube', "/Users/jane/Bride's [final].cube", '/a/b,c;d=e:f.cube']) {
      expect(filterNameFate(path, 'look', '/Users/jane/tmp', posix), path).toEqual({ kind: 'as-is' })
      expect(filterNameFate(path, 'captions', '/Users/jane/tmp', posix), path).toEqual({ kind: 'as-is' })
    }
    for (const path of ['C:\\Users\\jane\\Looks\\warm look 100%.cube', "D:\\Bride's [final].cube"]) {
      expect(filterNameFate(path, 'look', 'C:\\Users\\jane\\AppData\\Roaming\\3dit\\tmp', win32), path).toEqual({ kind: 'as-is' })
    }
    // Even when the working folder itself has such letters: an ASCII path goes as it always went.
    expect(filterNameFate('/Looks/warm.cube', 'look', `/Users/${NL}/tmp`, posix)).toEqual({ kind: 'as-is' })
  })

  it('a path under the working folder’s tree, with such letters, gets its relative name, with forward slashes', () => {
    expect(filterNameFate(`/Users/${NL}/Library/3dit/looks/v1/warm.cube`, 'look', `/Users/${NL}/Library/3dit/tmp`, posix)).toEqual({ kind: 'relative', name: '../looks/v1/warm.cube' })
    expect(filterNameFate(`/Users/${NL}/Library/3dit/tmp/captions-x.ass`, 'captions', `/Users/${NL}/Library/3dit/tmp`, posix)).toEqual({ kind: 'relative', name: 'captions-x.ass' })
    const roaming = `C:\\Users\\${NL}\\AppData\\Roaming\\3dit`
    expect(filterNameFate(`${roaming}\\looks\\v1\\warm.cube`, 'look', `${roaming}\\tmp`, win32)).toEqual({ kind: 'relative', name: '../looks/v1/warm.cube' })
    expect(filterNameFate(`${roaming}\\looks\\v1\\warm.cube`, 'look', `${roaming}\\steady`, win32)).toEqual({ kind: 'relative', name: '../looks/v1/warm.cube' })
    expect(filterNameFate(`${roaming}\\tmp\\captions-x.ass`, 'captions', `${roaming}\\tmp`, win32)).toEqual({ kind: 'relative', name: 'captions-x.ass' })
    // A look the person keeps in their own Downloads: the account folder is shared, so the relative name has none of its letters.
    expect(filterNameFate(`C:\\Users\\${NL}\\Downloads\\warm.cube`, 'look', `${roaming}\\tmp`, win32)).toEqual({ kind: 'relative', name: '../../../../Downloads/warm.cube' })
  })

  it('on Windows, a look on another drive has no relative name and needs a copy; a caption file there goes as it is', () => {
    expect(filterNameFate(`D:\\${NL}\\warm.cube`, 'look', `C:\\Users\\${NL}\\AppData\\Roaming\\3dit\\tmp`, win32)).toEqual({ kind: 'copy' })
    expect(filterNameFate(`D:\\${NL}\\captions.ass`, 'captions', `C:\\Users\\${NL}\\AppData\\Roaming\\3dit\\tmp`, win32)).toEqual({ kind: 'as-is' })
  })

  it('a relative name that still has such letters: a copy for a look, as it is for a caption file', () => {
    const cwd = `/Users/${NL}/Library/3dit/tmp`
    expect(filterNameFate('/Volumes/Δίσκος/warm.cube', 'look', cwd, posix)).toEqual({ kind: 'copy' })
    expect(filterNameFate('/Volumes/Δίσκος/captions.ass', 'captions', cwd, posix)).toEqual({ kind: 'as-is' })
    const roaming = `C:\\Users\\${NL}\\AppData\\Roaming\\3dit`
    expect(filterNameFate('C:\\Δίσκος\\warm.cube', 'look', `${roaming}\\tmp`, win32)).toEqual({ kind: 'copy' })
    expect(filterNameFate('C:\\Δίσκος\\captions.ass', 'captions', `${roaming}\\tmp`, win32)).toEqual({ kind: 'as-is' })
  })

  it('printable ASCII is a space to a tilde, nothing else', () => {
    expect(isPrintableAscii(' ~azAZ09%\'[]')).toBe(true)
    for (const s of ['é', 'Ж', '\t', '\x7f', 'a\u00a0b']) expect(isPrintableAscii(s), JSON.stringify(s)).toBe(false)
  })
})

describe('filterFilesOf and filterNamesOf: the map the plan takes', () => {
  const look = (file: string, intensity = 1): Partial<Clip> => ({ color: { brightness: 0, contrast: 1, saturation: 1, lut: { file, intensity } } })
  const clipWith = (over: Partial<Clip>): Clip => ({ id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over })

  it('takes every look a clip carries and the caption file, never a share or an address, a look at zero once', () => {
    const files = filterFilesOf(
      {
        clips: [
          clipWith(look('/a/one.cube')),
          clipWith({ ...look('/a/one.cube'), id: 'd' }),
          clipWith({ ...look('/a/two.cube'), id: 'e', adjustment: true }),
          clipWith({ ...look('/a/off.cube', 0), id: 'f' }),
          clipWith({ ...look('\\\\host\\share\\Ж.cube'), id: 'g' }),
          clipWith({ ...look('//host/share/Ж.cube'), id: 'h' }),
          clipWith({ ...look('https://x/Ж.cube'), id: 'i' })
        ]
      },
      '/t/captions.ass'
    )
    expect(files).toEqual([
      { path: '/a/one.cube', kind: 'look' },
      { path: '/a/two.cube', kind: 'look' },
      { path: '/t/captions.ass', kind: 'captions' }
    ])
  })

  it('names the copy relative to the working folder, or by its full path when that is ASCII and has no relative name', () => {
    const cwd = `C:\\Users\\${NL}\\AppData\\Roaming\\3dit\\steady`
    const look = `D:\\${NL}\\warm.cube`
    const files = [{ path: look, kind: 'look' as const }]
    expect(filterNamesOf(files, cwd, win32)).toEqual({})
    expect(filterNamesOf(files, cwd, win32, { [look]: `C:\\Users\\${NL}\\AppData\\Roaming\\3dit\\tmp\\look-${'a'.repeat(32)}.cube` })).toEqual({ [look]: `../tmp/look-${'a'.repeat(32)}.cube` })
    expect(filterNamesOf(files, cwd, win32, { [look]: `E:\\tmp\\look-${'a'.repeat(32)}.cube` })).toEqual({ [look]: `E:\\tmp\\look-${'a'.repeat(32)}.cube` })
    expect(filterNamesOf(files, cwd, win32, { [look]: `E:\\${NL}\\look-${'a'.repeat(32)}.cube` })).toEqual({})
  })
})

/* ------------------------------------------------------------------ the plan */

describe('the plan takes the names at every site a filter opens a file', () => {
  const asset: MediaAsset = { id: 'v', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 300, width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: true, size: 0 }
  const base: Clip = { id: 'a', assetId: 'v', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  const LOOK = `/Users/${NL}/3dit/looks/v1/warm.cube`
  const LAYER = `/Users/${NL}/3dit/looks/v1/cool.cube`
  const ASS = `/Users/${NL}/3dit/tmp/captions-x.ass`
  const NAMES = { [LOOK]: '../looks/v1/warm.cube', [LAYER]: '../looks/v1/cool.cube', [ASS]: 'captions-x.ass' }

  function project(clipLook: number | null, layerLook: number | null, mask = false): Project {
    const clips: Clip[] = [{ ...base, ...(mask ? { mask: defaultMask('grade') } : {}), color: { ...base.color, ...(clipLook === null ? {} : { lut: { file: LOOK, intensity: clipLook } }) } }]
    if (layerLook !== null) clips.push({ ...base, id: 'adj', assetId: 'v', trackId: 'v2', adjustment: true, color: { ...base.color, lut: { file: LAYER, intensity: layerLook } } })
    const p = emptyProject()
    return { ...p, tracks: [...p.tracks.filter((t) => t.id !== 'v2'), { id: 'v2', kind: 'video', name: 'V2', muted: false, locked: false, hidden: false } as Project['tracks'][number]], assets: [asset], clips }
  }
  const graph = (request: RenderRequest): string => filterGraphOf(buildRenderPlan(request).args)
  const named = (g: string): string[] => [...g.matchAll(/lut3d=file=([^:]+):/g)].map((m) => m[1])

  it('a clip’s look, full and partial, and with a grade mask: every lut3d takes the name, none the path', () => {
    // Full: one lut3d. Partial: the split-and-blend, one lut3d. A grade mask: the look on the masked copy (applyLook's second caller).
    for (const [intensity, mask] of [[1, false], [0.5, false], [1, true], [0.5, true]] as const) {
      const g = graph({ project: project(intensity, null, mask), outputPath: '/o/x.mp4', filterNames: NAMES })
      const files = named(g)
      expect(files.length, `${intensity} ${mask}`).toBeGreaterThanOrEqual(1)
      expect(files.every((f) => f === '../looks/v1/warm.cube'), files.join(' | ')).toBe(true)
      expect(g).not.toContain(NL)
    }
  })

  it('an adjustment layer’s look, full and partial: every lut3d takes the name', () => {
    for (const intensity of [1, 0.5]) {
      const g = graph({ project: project(null, intensity), outputPath: '/o/x.mp4', filterNames: NAMES })
      const files = named(g)
      expect(files, String(intensity)).toEqual(['../looks/v1/cool.cube'])
      expect(g).not.toContain(NL)
    }
  })

  it('all three sites in one graph, counted: the clip’s look, the layer’s look and the caption file', () => {
    for (const intensity of [1, 0.5]) {
      const g = graph({ project: project(intensity, intensity), outputPath: '/o/x.mp4', subtitlesPath: ASS, filterNames: NAMES })
      expect(named(g).sort(), String(intensity)).toEqual(['../looks/v1/cool.cube', '../looks/v1/warm.cube'])
      expect([...g.matchAll(/ass=filename=([^:]+):/g)].map((m) => m[1])).toEqual(['captions-x.ass'])
      expect(g).not.toContain(NL)
      // Without the map, the same three sites carry the full paths, as always.
      const plain = graph({ project: project(intensity, intensity), outputPath: '/o/x.mp4', subtitlesPath: ASS })
      expect(named(plain).sort()).toEqual([LAYER, LOOK].sort())
      expect([...plain.matchAll(/ass=filename=([^:]+):/g)].map((m) => m[1])).toEqual([ASS])
    }
  })

  it('the name is escaped as any path in a filter is', () => {
    const g = graph({ project: project(1, null), outputPath: '/o/x.mp4', filterNames: { [LOOK]: "../my looks/it's,[1].cube" } })
    expect(g).toContain("lut3d=file=../my looks/it\\\\\\'s\\,\\[1\\].cube:")
  })

  it('a share is still refused when the map has an entry for it, at both look sites', () => {
    const share = '\\\\host\\share\\warm.cube'
    for (const layer of [false, true]) {
      const p = project(layer ? null : 1, layer ? 1 : null)
      const clips = p.clips.map((c) => (c.color?.lut ? { ...c, color: { ...c.color, lut: { file: share, intensity: 1 } } } : c))
      expect(() => buildRenderPlan({ project: { ...p, clips }, outputPath: '/o/x.mp4', filterNames: { [share]: 'warm.cube' } }), String(layer)).toThrow(RenderError)
    }
  })

  it('without the map, or with one that names none of its files, the plan is byte for byte what it was', () => {
    const request: RenderRequest = { project: project(0.5, 1, true), outputPath: '/o/x.mp4', subtitlesPath: ASS, fontsDir: '/fonts' }
    const before = buildRenderPlan(request).args
    expect(buildRenderPlan({ ...request, filterNames: undefined }).args).toEqual(before)
    expect(buildRenderPlan({ ...request, filterNames: {} }).args).toEqual(before)
    expect(buildRenderPlan({ ...request, filterNames: { '/elsewhere.cube': 'x.cube' } }).args).toEqual(before)
  })

  it('a name the map does not own (a key on the prototype) is not taken', () => {
    const g = graph({ project: project(1, null), outputPath: '/o/x.mp4', filterNames: Object.create({ [LOOK]: 'stolen.cube' }) as Record<string, string> })
    expect(g).not.toContain('stolen.cube')
  })
})

/* ------------------------------------------------------------------ the copies */

describe('copyLooks: a look with no name of its own is copied into the temporaries folder', () => {
  const temp = mkdtempSync(join(tmpdir(), 'forge-looks-'))
  afterAll(() => rmSync(temp, { recursive: true, force: true }))

  it('under a name of hex only, its extension kept, and the same look again reuses it, its time refreshed', async () => {
    const away = join(temp, NL)
    mkdirSync(away, { recursive: true })
    const look = join(away, 'Warm.CUBE')
    writeFileSync(look, 'LUT_3D_SIZE 2\n')
    // The look was last changed a month ago: its first copy must still be born now, or the
    // week's sweep could take it from under the export (Windows' CopyFileW keeps the source's time).
    const month = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    utimesSync(look, month, month)
    const dir = join(temp, 'tmp')
    const first = await copyLooks([look], dir)
    const copy = first[look]
    expect(basename(copy)).toMatch(LOOK_COPY)
    expect(Date.now() - statSync(copy).mtimeMs).toBeLessThan(60_000)
    expect(basename(copy).endsWith('.cube')).toBe(true)
    expect(readFileSync(copy, 'utf8')).toBe('LUT_3D_SIZE 2\n')
    // A week and a day old: used again, it is now again.
    const old = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
    utimesSync(copy, old, old)
    const second = await copyLooks([look], dir)
    expect(second[look]).toBe(copy)
    expect(readdirSync(dir)).toEqual([basename(copy)])
    expect(Date.now() - statSync(copy).mtimeMs).toBeLessThan(60_000)
    // The look changed: a new copy, the old one left for the sweep.
    writeFileSync(look, 'LUT_3D_SIZE 2\n# changed\n')
    const third = await copyLooks([look], dir)
    expect(third[look]).not.toBe(copy)
    expect(readFileSync(third[look], 'utf8')).toContain('changed')
  })

  it('a look that cannot be read is left out, and nothing is left behind', async () => {
    const dir = join(temp, 'missing-tmp')
    expect(await copyLooks([join(temp, 'gone.cube')], dir)).toEqual({})
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
  })

  it('a file larger than any look is not copied: it goes by its own path, as before', async () => {
    const look = join(temp, NL, 'huge.cube')
    mkdirSync(join(temp, NL), { recursive: true })
    writeFileSync(look, 'x'.repeat(2048))
    const dir = join(temp, 'huge-tmp')
    expect(await copyLooks([look], dir, { maxBytes: 1024 })).toEqual({})
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
    expect(Object.keys(await copyLooks([look], dir, { maxBytes: 4096 }))).toEqual([look])
    expect(LOOK_COPY_MAX).toBeGreaterThanOrEqual(16 * 1024 * 1024)
  })

  it('a move refused (a scanner, another export): the copy already under the name is used, else the look is left out; no temporary stays', async () => {
    const look = join(temp, NL, 'held.cube')
    mkdirSync(join(temp, NL), { recursive: true })
    writeFileSync(look, 'LUT_3D_SIZE 2\n')
    const busy = () => Promise.reject(Object.assign(new Error('busy'), { code: 'EBUSY' }))
    const dir = join(temp, 'held-tmp')
    expect(await copyLooks([look], dir, { rename: busy })).toEqual({})
    expect(readdirSync(dir)).toEqual([])
    // Another export put the same look's copy under the name meanwhile.
    const info = statSync(look)
    const target = join(dir, lookCopyName(look, info.size, info.mtimeMs))
    const racing = async (from: string) => {
      writeFileSync(target, readFileSync(from))
      throw Object.assign(new Error('busy'), { code: 'EPERM' })
    }
    expect(await copyLooks([look], dir, { rename: racing })).toEqual({ [look]: target })
    expect(readdirSync(dir)).toEqual([basename(target)])
  })

  it('the copy’s name depends on the path, the size and the time, and only a plain extension is kept', () => {
    const a = lookCopyName('/x/a.cube', 10, 1, posix)
    expect(a).toMatch(LOOK_COPY)
    expect(lookCopyName('/x/a.cube', 10, 1, posix)).toBe(a)
    expect(lookCopyName('/x/b.cube', 10, 1, posix)).not.toBe(a)
    expect(lookCopyName('/x/a.cube', 11, 1, posix)).not.toBe(a)
    expect(lookCopyName('/x/a.cube', 10, 2, posix)).not.toBe(a)
    expect(lookCopyName('/x/a.3DL', 10, 1, posix).endsWith('.3dl')).toBe(true)
    expect(lookCopyName('/x/a.Жcube', 10, 1, posix).endsWith('.cube')).toBe(true)
    expect(lookCopyName('C:\\x\\a.cube', 10, 1, win32).endsWith('.cube')).toBe(true)
  })
})

/* -------------------------------------------------------------------- the job */

const spawned = vi.hoisted(() => ({
  calls: [] as { args: string[]; cwd?: string; script: string }[],
  outcome: 'ok' as 'ok' | 'fail'
}))

vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { readFileSync: read, writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (options: { args: string[]; outputPath: string | null; cwd?: string }) => {
      const script = options.args[options.args.indexOf('-filter_complex_script') + 1]
      spawned.calls.push({ args: options.args, cwd: options.cwd, script: read(script, 'utf8') })
      write(options.args[options.args.length - 1], 'NEW')
      const promise = spawned.outcome === 'ok' ? Promise.resolve() : Promise.reject(new Error('ffmpeg exited with code 1'))
      return { promise, cancel: () => undefined }
    }
  }
})

describe('the export job: the working folder, the copy, a cancel and the failure’s line', () => {
  const temp = mkdtempSync(join(tmpdir(), 'forge-names-'))
  afterAll(() => rmSync(temp, { recursive: true, force: true }))
  beforeEach(() => {
    spawned.calls.length = 0
    spawned.outcome = 'ok'
  })

  const asset: MediaAsset = { id: 'v', path: '/media/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 300, width: 640, height: 360, fps: 30, hasVideo: true, hasAudio: true, size: 0 }
  function project(lut?: string): Project {
    const clip: Clip = { id: 'a', assetId: 'v', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1, ...(lut ? { lut: { file: lut, intensity: 1 } } : {}) } }
    // Loudness off, so the export is the job's one ffmpeg: the runs that measure the mix are tests/mixLoudness.test.ts's.
    return { ...emptyProject(), settings: { ...emptyProject().settings, loudness: undefined }, assets: [asset], clips: [clip] }
  }

  /** A tree of its own: `<case>/<NL>/userData/{tmp,looks}` and an out folder. */
  function tree(name: string): { userData: string; tmp: string; look: string; out: string } {
    const userData = join(temp, name, NL, 'userData')
    const tmp = join(userData, 'tmp')
    mkdirSync(join(userData, 'looks'), { recursive: true })
    mkdirSync(join(temp, name, 'out'), { recursive: true })
    const look = join(userData, 'looks', 'warm.cube')
    writeFileSync(look, 'LUT_3D_SIZE 2\n')
    return { userData, tmp, look, out: join(temp, name, 'out', 'Final.mp4') }
  }

  it('runs from the temporaries folder when a name is in use and nothing is steadied, the graph naming the look relatively', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const t = tree('cwd')
    await startRender({ project: project(t.look), outputPath: t.out, tempDir: t.tmp }, () => undefined).promise
    expect(spawned.calls).toHaveLength(1)
    expect(spawned.calls[0].cwd).toBe(t.tmp)
    expect(spawned.calls[0].script).toContain('lut3d=file=../looks/warm.cube:')
    expect(spawned.calls[0].script).not.toContain(NL)
  })

  it('with nothing to name, no working folder, as always', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const dir = join(temp, 'plain')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'warm.cube'), 'x')
    await startRender({ project: project(join(dir, 'warm.cube')), outputPath: join(dir, 'Final.mp4'), tempDir: join(temp, 'plain-tmp') }, () => undefined).promise
    expect(spawned.calls).toHaveLength(1)
    expect(spawned.calls[0].cwd).toBeUndefined()
    expect(spawned.calls[0].script).toContain(`lut3d=file=${escapeFilterPath(join(dir, 'warm.cube'))}:`)
  })

  it('a look with no relative name is copied first, and the graph names the copy', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const t = tree('copy')
    // Not in a tree the temporaries folder shares: the relative name climbs through other letters.
    const awayDir = join(temp, 'copy', 'Δίσκος')
    mkdirSync(awayDir, { recursive: true })
    const away = join(awayDir, 'warm.cube')
    writeFileSync(away, 'LUT_3D_SIZE 2\n')
    await startRender({ project: project(away), outputPath: t.out, tempDir: t.tmp }, () => undefined).promise
    expect(spawned.calls).toHaveLength(1)
    expect(spawned.calls[0].cwd).toBe(t.tmp)
    const copy = readdirSync(t.tmp).find((n) => LOOK_COPY.test(n))
    expect(copy, readdirSync(t.tmp).join(' ')).toBeDefined()
    expect(spawned.calls[0].script).toContain(`lut3d=file=${copy}:`)
    expect(spawned.calls[0].script).not.toContain('Δίσκος')
  })

  it('a cancel while a look is being copied: cancelled, no ffmpeg, the chosen file untouched, no temporary beside it', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const t = tree('cancel')
    const awayDir = join(temp, 'cancel', 'Δίσκος')
    mkdirSync(awayDir, { recursive: true })
    const away = join(awayDir, 'warm.cube')
    writeFileSync(away, 'LUT_3D_SIZE 2\n')
    writeFileSync(t.out, 'OLD')
    const handle = startRender({ project: project(away), outputPath: t.out, tempDir: t.tmp }, () => undefined)
    // The copy is under way (it is awaited); the cancel lands before it ends.
    handle.cancel()
    const err = await handle.promise.then(() => null, (e: unknown) => e)
    expect((err as Error)?.name).toBe('CancelledError')
    expect(spawned.calls, 'no ffmpeg started').toHaveLength(0)
    expect(readFileSync(t.out, 'utf8')).toBe('OLD')
    expect(readdirSync(join(temp, 'cancel', 'out'))).toEqual(['Final.mp4'])
  })

  it('a failure says which folder to run its command from, and keeps the copy for it', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const t = tree('fail')
    const awayDir = join(temp, 'fail', 'Δίσκος')
    mkdirSync(awayDir, { recursive: true })
    const away = join(awayDir, 'warm.cube')
    writeFileSync(away, 'LUT_3D_SIZE 2\n')
    spawned.outcome = 'fail'
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const err = await startRender({ project: project(away), outputPath: t.out, tempDir: t.tmp }, () => undefined).promise.then(() => null, (e: unknown) => e)
      expect(err).toBeInstanceOf(Error)
      const lines = said.mock.calls.map((c) => c.join(' '))
      expect(lines).toHaveLength(1)
      expect(lines[0]).toContain(`run it from the temporaries folder (${t.tmp}); the command:`)
      expect(lines[0]).toContain('-filter_complex_script')
    } finally {
      said.mockRestore()
    }
    expect(readdirSync(t.tmp).filter((n) => LOOK_COPY.test(n))).toHaveLength(1)
    // With no working folder, the line is as it was.
    spawned.calls.length = 0
    const plain = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await startRender({ project: project(), outputPath: join(temp, 'fail', 'out', 'Plain.mp4'), tempDir: t.tmp }, () => undefined).promise.catch(() => undefined)
      expect(plain.mock.calls.map((c) => c.join(' '))[0]).not.toContain('run it from')
    } finally {
      plain.mockRestore()
    }
  })

  it('a filterNames in the options a caller hands the job never reaches the plan: the job makes its own', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const dir = join(temp, 'smuggled')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'warm.cube'), 'x')
    const look = join(dir, 'warm.cube')
    const options = { project: project(look), outputPath: join(dir, 'Final.mp4'), tempDir: join(dir, 'tmp'), filterNames: { [look]: '../../etc/evil.cube' } }
    await startRender(options as Parameters<typeof startRender>[0], () => undefined).promise
    expect(spawned.calls[0].script).not.toContain('evil.cube')
    expect(spawned.calls[0].script).toContain(`lut3d=file=${escapeFilterPath(look)}:`)
  })

  it('render:start builds the job’s options field by field, with no filterNames and no spread of what the page sent', () => {
    const ipc = readFileSync(join(__dirname, '..', 'src/main/ipc.ts'), 'utf8')
    const start = ipc.slice(ipc.indexOf("ipcMain.handle('render:start'"), ipc.indexOf("ipcMain.handle('render:encoders'"))
    expect(start.length).toBeGreaterThan(1000)
    const literal = start.slice(start.indexOf('const options: RenderOptions = {'), start.indexOf('\n    }\n', start.indexOf('const options: RenderOptions = {')))
    expect([...start.matchAll(/const options: RenderOptions = \{/g)]).toHaveLength(1)
    expect(literal).toContain('project: request.project,')
    expect(literal).not.toContain('filterNames')
    // No spread of anything (an ellipsis in a comment's prose is not one).
    expect(literal).not.toMatch(/\.\.\.[\w(]/)
  })
})

describe('workingFolder: the steady folder first, the temporaries folder only when a name is in use', () => {
  it('answers each case', async () => {
    const { workingFolder } = await import('../src/main/render/renderJob')
    expect(workingFolder('/s', true, '/t')).toBe('/s')
    expect(workingFolder('/s', false, '/t')).toBe('/s')
    expect(workingFolder(undefined, true, '/t')).toBe('/t')
    expect(workingFolder(undefined, false, '/t')).toBeUndefined()
  })
})

describe('the sweep takes a look’s copy after a week, as it takes the scripts', () => {
  it('old copies and a cut-short copy go, a fresh one stays', async () => {
    const { sweepTemporaries } = await import('../src/main/render/renderJob')
    const dir = mkdtempSync(join(tmpdir(), 'forge-sweep-looks-'))
    try {
      const DAY = 24 * 60 * 60 * 1000
      const now = Date.now()
      const hex = 'ab'.repeat(16)
      const files = { old: `look-${hex}.cube`, part: `look-${'cd'.repeat(16)}.cube.0a1b2c3d.part`, fresh: `look-${'ef'.repeat(16)}.cube`, other: 'look-mine.cube' }
      for (const name of Object.values(files)) writeFileSync(join(dir, name), 'x')
      for (const name of [files.old, files.part, files.other]) utimesSync(join(dir, name), new Date(now - 8 * DAY), new Date(now - 8 * DAY))
      const removed = await sweepTemporaries(dir, 7 * DAY, now)
      expect([...removed].sort()).toEqual([files.old, files.part].sort())
      expect(readdirSync(dir).sort()).toEqual([files.fresh, files.other].sort())
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
