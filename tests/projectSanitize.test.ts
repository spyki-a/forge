import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject, type ProjectFile } from '@shared/project'
import { isClipKey } from '@shared/project/sanitize'
import { emptyProject, type Project } from '@shared/timeline'
import { GRAPHIC_SPECS, richProject } from './fixtures/richProject'

/*
 * The loader as the one door a project comes in by (security review B3, B4,
 * B5; src/shared/project/sanitize.ts), from the side of someone who wrote the
 * file: a string where a number goes, a word where a fixed choice goes, an id
 * that climbs out of a folder, a path that names a share or an address. And
 * from the owner's side: a project this app made comes back exactly as it
 * went in.
 */

const MARK = '0,metadata=mode=print:file=PWNED,rotate=0'

type Leaf = { path: (string | number)[]; value: unknown }

function leaves(value: unknown, path: (string | number)[] = [], out: Leaf[] = []): Leaf[] {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(v, [...path, i], out))
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) leaves(v, [...path, k], out)
  else out.push({ path, value })
  return out
}

function at(root: unknown, path: (string | number)[]): unknown {
  let here: unknown = root
  for (const step of path) {
    if (typeof here !== 'object' || here === null) return undefined
    here = (here as Record<string | number, unknown>)[step]
  }
  return here
}

function setAt(root: unknown, path: (string | number)[], value: unknown): void {
  const parent = at(root, path.slice(0, -1)) as Record<string | number, unknown>
  parent[path[path.length - 1]] = value
}

function fileOf(project: Project): ProjectFile {
  return JSON.parse(JSON.stringify(serializeProject(project, { appVersion: '0.1.0', now: new Date(0) })))
}

/** The project's own leaves; `decisions` (opaque, never read by the export) and the three settings the loader refuses outright are not this test's. */
function projectLeaves(file: ProjectFile, kinds: string[]): Leaf[] {
  return leaves(file.project, ['project']).filter(
    (l) =>
      kinds.includes(typeof l.value) && !(l.path[1] === 'settings' && ['width', 'height', 'fps'].includes(String(l.path[2])))
  )
}

/** The fields whose words are a fixed set (each of these keys holds one in the rich project). */
const CHOICE_KEYS = new Set(['fit', 'kind', 'direction', 'anchor', 'mode', 'ease', 'align', 'position', 'reveal', 'depth', 'template', 'third', 'id', 'planes', 'placement', 'looks'])

describe('a string where a number goes (B3)', () => {
  it('never comes out of the loader: every number of a project holding everything is a number again, or gone', () => {
    const file = fileOf(richProject())
    const numbers = projectLeaves(file, ['number'])
    expect(numbers.length).toBeGreaterThan(150)
    const survived: string[] = []
    for (const leaf of numbers) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const opened = deserializeProject(hostile)
      const after = at(opened, leaf.path)
      if (typeof after !== 'number' && after !== undefined && after !== null) survived.push(`${leaf.path.join('.')} = ${JSON.stringify(after)}`)
    }
    expect(survived).toEqual([])
  })

  it('names the two fields the review fed it: the rotation and the sample rate come back as numbers', () => {
    const file = fileOf(richProject())
    file.project.settings.sampleRate = '48000,ametadata=mode=print:file=PWNED' as unknown as number
    file.project.clips[0].transform.rotation = MARK as unknown as number
    const opened = deserializeProject(file).project
    expect(opened.settings.sampleRate).toBe(48000)
    expect(opened.clips[0].transform.rotation).toBe(0)
    expect(JSON.stringify(opened)).not.toContain('PWNED')
  })

  it('a fixed choice holds one of its values, or its default, or goes', () => {
    const file = fileOf(richProject())
    const choices = projectLeaves(file, ['string']).filter((l) => CHOICE_KEYS.has(String(l.path[l.path.length - 1])))
    // Asset, clip, track and proposal ids are names, not choices, and a title's template is a file in the library.
    const real = choices.filter((l) => !(l.path[l.path.length - 1] === 'id' && !l.path.includes('voice')) && !l.path.includes('title'))
    expect(real.length).toBeGreaterThan(20)
    const survived: string[] = []
    for (const leaf of real) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const after = at(deserializeProject(hostile), leaf.path)
      if (after === MARK) survived.push(leaf.path.join('.'))
    }
    expect(survived).toEqual([])
  })

  it('a yes-or-no holds a yes or a no, or goes', () => {
    const file = fileOf(richProject())
    const flags = projectLeaves(file, ['boolean'])
    expect(flags.length).toBeGreaterThan(20)
    const survived: string[] = []
    for (const leaf of flags) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const after = at(deserializeProject(hostile), leaf.path)
      if (after === MARK) survived.push(leaf.path.join('.'))
    }
    expect(survived).toEqual([])
  })
})

describe('a clip id that climbs out of a folder (B4)', () => {
  it('is replaced by one of the app’s own shape, and everything that named it follows', () => {
    const file = fileOf(richProject())
    const bad = '../../../../Desktop/notes'
    const replace = (from: string): void => {
      const text = JSON.stringify(file).split(`"${from}"`).join(`"${bad}${from.length}"`)
      Object.assign(file, JSON.parse(text))
    }
    // The footage a moment, a graphic's subject, a proposal and a matte's text all name; and a graphic its sound names.
    replace('clip-footage-1')
    replace('text-mo3x2k-abcde')
    replace('graphic-mo3x2k-abcde')
    const opened = deserializeProject(file).project
    for (const c of opened.clips) expect(isClipKey(c.id), c.id).toBe(true)
    expect(JSON.stringify(opened)).not.toContain('../')
    const byOld = (n: number): string => opened.clips[n].id
    const footage = byOld(0)
    const text = opened.clips.find((c) => c.text)!.id
    const graphic = opened.clips.find((c) => c.graphic)!.id
    expect(opened.clips.find((c) => c.moment?.from)!.moment!.from!.clipId).toBe(footage)
    expect(opened.clips.find((c) => c.graphic)!.graphic!.subject!.clipId).toBe(footage)
    expect(opened.graphicProposals![0].clipId).toBe(footage)
    expect(opened.clips.find((c) => c.matte)!.matte!.clipId).toBe(text)
    expect(opened.clips.find((c) => c.forGraphic)!.forGraphic).toBe(graphic)
    // The ids that were the app's own are untouched.
    expect(opened.clips.map((c) => c.id)).toContain('auto-props.keyword-0-mo3x2k')
    expect(opened.clips.map((c) => c.id)).toContain('clip-footage-2')
  })

  it('refuses every hostile shape of id and accepts every shape the app mints', () => {
    for (const bad of ['', '..\\x', '../x', 'a/b', 'a\\b', 'x:stream', 'CON', 'nul', 'com1.x', 'a b', 'é', 'x'.repeat(129), 42, null]) {
      expect(isClipKey(bad), String(bad)).toBe(false)
    }
    for (const good of ['c1', 'clip-mo3x2k-abcde', 'auto-props.keyword-0-mo3x2k', 'front-0f8fad5b-d9cb-469f-a165-70867728950e-mo3x2k', 'graphic-sound-mo3x2k-1a2b3', 'console']) {
      expect(isClipKey(good), good).toBe(true)
    }
  })
})

describe('a path that is not a file on this computer (B5)', () => {
  it('marks the file missing — never a crash — and takes off what would be read from a share', () => {
    const file = fileOf(richProject())
    const assets = file.project.assets
    assets[0].path = '\\\\attacker.example\\share\\a.mp4'
    assets[1].source = '//attacker.example/share/bride.heic'
    assets[2].path = 'https://attacker.example/t.m3u8'
    assets[2].size = 0
    assets[3].frames!.pattern = 'file:///etc/%05d.png'
    assets[4].matte = 'concat:/etc/hosts|/etc/hosts'
    assets[0].relativeTo = '../../outside/a.mp4'
    // `offline` is this computer's mark, never the file's: a file that says false is not believed either way.
    ;(assets[5] as { offline?: boolean }).offline = true
    file.project.parallax!['asset-photo'].layers[1].file = '\\\\attacker.example\\share\\plane.png'
    file.project.clips[0].color.lut!.file = '\\\\attacker.example\\share\\look.cube'

    const opened = deserializeProject(file).project
    expect(opened.assets.slice(0, 5).map((a) => a.offline)).toEqual([true, true, true, true, true])
    expect(opened.assets[5].offline).toBeUndefined()
    expect(opened.assets[0].relativeTo).toBeUndefined()
    expect(opened.parallax).toEqual({})
    expect(opened.clips[0].color.lut).toBeUndefined()
    // The rest of the grade stays.
    expect(opened.clips[0].color.temperature).toBe(0.2)
  })

  it('keeps a relative path that stays inside the project’s folder, in either separator', () => {
    const file = fileOf(richProject())
    file.project.assets[0].relativeTo = 'clips\\ceremony.mp4'
    expect(deserializeProject(file).project.assets[0].relativeTo).toBe('clips\\ceremony.mp4')
    for (const bad of ['/abs/a.mp4', '\\abs\\a.mp4', 'C:\\a.mp4', 'clips/../../a.mp4', 'http://x/a.mp4']) {
      const hostile = fileOf(richProject())
      hostile.project.assets[0].relativeTo = bad
      expect(deserializeProject(hostile).project.assets[0].relativeTo, bad).toBeUndefined()
    }
  })
})

describe('a project this app made (the owner’s side)', () => {
  const same = (project: Project): void => {
    const file = fileOf(project)
    const opened = deserializeProject(JSON.parse(JSON.stringify(file)))
    expect(opened).toEqual(file)
  }

  it('opens exactly as it was saved: a project holding everything', () => {
    same(richProject())
  })

  it('opens exactly as it was saved: an empty one, and one holding each of the 27 drawn graphics', () => {
    same(emptyProject())
    const base = richProject()
    for (const { id, spec } of GRAPHIC_SPECS) {
      same({ ...base, clips: [...base.clips, { ...base.clips[15], id: `graphic-${id}`, graphic: spec }] })
    }
  })

  it('opens exactly as it was saved on the other computer: Windows paths on a Mac, Mac paths on Windows', () => {
    same(richProject('C:\\Users\\u\\Videos\\Wedding'))
    same(richProject('/Users/u/Movies/Wedding'))
  })
})
