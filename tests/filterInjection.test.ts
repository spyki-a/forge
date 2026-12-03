import { describe, expect, it } from 'vitest'
import { buildRenderPlan, localInput, RenderError } from '@shared/render/plan'
import { deserializeProject, serializeProject } from '@shared/project'
import { filterNumber } from '@shared/render/filterNumber'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import type { Project } from '@shared/timeline'
import { richProject } from './fixtures/richProject'

/*
 * The export's own lock (security review B3, B5): the plan builds ffmpeg's
 * filtergraph from the project, and a project that did not come through the
 * loader — the page hands `render:start` whatever it holds — must still not
 * be able to add a filter of its own or name an input that is not a file on
 * this computer.
 *
 * Every leaf of a project holding everything is set in turn to a string that
 * would, pasted raw, add ffmpeg's `metadata` filter writing a file named
 * PWNED; the plan is built from it as it stands (no loader), and neither the
 * filtergraph nor any input may carry it. A plan that refuses (throws) is a
 * safe answer: nothing is run.
 */

const MARK = '0,metadata=mode=print:file=PWNED,rotate=0'

type Path = (string | number)[]

function leafPaths(value: unknown, path: Path = [], out: Path[] = []): Path[] {
  if (Array.isArray(value)) value.forEach((v, i) => leafPaths(v, [...path, i], out))
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) leafPaths(v, [...path, k], out)
  else out.push(path)
  return out
}

function setAt(root: unknown, path: Path, value: unknown): void {
  let here = root as Record<string | number, unknown>
  for (const step of path.slice(0, -1)) here = here[step] as Record<string | number, unknown>
  here[path[path.length - 1]] = value
}

/** What ffmpeg would read as instructions: the filtergraph, and every input. */
function readByFfmpeg(args: string[]): string[] {
  return args.filter((_, i) => i > 0 && ['-filter_complex', '-i', '-vf', '-af'].includes(args[i - 1]))
}

function plan(project: Project): string[] | null {
  try {
    return readByFfmpeg(buildRenderPlan({ project, outputPath: '/forge-rich/out.mp4' }).args)
  } catch {
    return null
  }
}

describe('a filter the project tries to add (B3)', () => {
  it('builds the export of a project holding everything as it is', () => {
    const args = plan(richProject())
    expect(args).not.toBeNull()
    expect(args!.join('\n')).toContain('rotate=')
    expect(args!.join('\n')).toContain('aresample=48000')
  })

  it('never reaches the filtergraph or an input from any leaf, with no loader in the way', () => {
    const project = richProject()
    const paths = leafPaths(project)
    expect(paths.length).toBeGreaterThan(400)
    const reached: string[] = []
    let built = 0
    for (const path of paths) {
      const hostile = structuredClone(project)
      setAt(hostile, path, MARK)
      const args = plan(hostile)
      if (args === null) continue
      built++
      if (args.some((a) => a.includes('metadata=mode=print') || a.includes('PWNED'))) reached.push(path.join('.'))
    }
    expect(reached).toEqual([])
    // Most still export: the guard is not "refuse everything".
    expect(built).toBeGreaterThan(paths.length / 2)
  })

  it('writes the turn and the sample rate the review fed it as numbers', () => {
    const project = richProject()
    project.settings.sampleRate = '48000,ametadata=mode=print:file=PWNED' as unknown as number
    // A clip with no turn keys: its turn is written as it stands.
    const still = project.clips.findIndex((c) => c.id === 'clip-photo-burns')
    project.clips[still].transform.rotation = MARK as unknown as number
    const graph = plan(project)!.join('\n')
    expect(graph).not.toContain('PWNED')
    expect(graph).toContain('aresample=48000')
    expect(graph).toContain('rotate=0*PI/180')
  })

  it('the number writer only ever writes a number', () => {
    for (const hostile of [MARK, '48000', '', null, undefined, {}, [], Number.NaN, Infinity, -Infinity, true]) {
      const written = String(filterNumber(hostile, 48000))
      expect(written, String(hostile)).toMatch(/^-?\d+(\.\d+)?(e[+-]\d+)?$/)
    }
    expect(filterNumber(44100, 48000)).toBe(44100)
    expect(filterNumber(-12.5, 0)).toBe(-12.5)
  })
})

describe('an input that is not a file on this computer (B5)', () => {
  it('is refused where it is handed to ffmpeg, for each place the export reads a file', () => {
    const cases: [string, (p: Project) => void][] = [
      ['footage', (p) => (p.assets[0].path = 'https://attacker.example/t.m3u8')],
      ['a still', (p) => (p.assets[1].path = '\\\\attacker.example\\s\\bride.png')],
      ['a sound', (p) => (p.assets[2].path = 'tcp://attacker.example:9')],
      ['a self-drawn card, size 0', (p) => (p.assets[5].path = 'concat:/etc/hosts')],
      ['drawn frames', (p) => (p.assets[3].frames!.pattern = '//attacker.example/s/%05d.png')],
      ['a sticker’s matte', (p) => (p.assets[4].matte = 'concat:/etc/hosts|/etc/hosts')],
      ['a depth plane', (p) => (p.parallax!['asset-photo'].layers[0].file = '\\\\attacker.example\\s\\plane.png')],
      ['a look', (p) => (p.clips[0].color.lut!.file = '\\\\attacker.example\\s\\look.cube')],
      ['an adjustment layer’s look', (p) => (p.clips.find((c) => c.adjustment)!.color.lut = { file: 'smb://attacker.example/s/look.cube', intensity: 1 })]
    ]
    for (const [what, make] of cases) {
      const project = richProject()
      make(project)
      let error: unknown = null
      try {
        buildRenderPlan({ project, outputPath: '/forge-rich/out.mp4' })
      } catch (err) {
        error = err
      }
      expect(error, what).toBeInstanceOf(RenderError)
      expect((error as Error).message, what).toBe(NOT_A_LOCAL_FILE)
    }
  })

  it('lets a file of this computer through, in either shape', () => {
    expect(localInput('/Users/u/a.mp4')).toBe('/Users/u/a.mp4')
    expect(localInput('C:\\Users\\u\\a.mp4')).toBe('C:\\Users\\u\\a.mp4')
  })

  it('through the loader, the same project is refused before the export: its files are marked missing', () => {
    const project = richProject()
    project.assets[0].path = 'https://attacker.example/t.m3u8'
    const opened = deserializeProject(JSON.parse(JSON.stringify(serializeProject(project, { appVersion: '1' })))).project
    expect(opened.assets[0].offline).toBe(true)
  })
})
