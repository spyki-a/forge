import { createHash } from 'node:crypto'
import { expect } from 'vitest'
import { isPhoto } from '@shared/edit/photos'
import { readyRows, type MadeRow } from '@shared/posters/build'
import { layPosters, type Laid, type PosterFiles } from '@shared/posters/lay'
import { fillPicks, type PosterSetting } from '@shared/posters/pick'
import type { PrintWant } from '@shared/posters/place'
import type { PosterPick } from '@shared/posters/types'
import { linesOf } from '@shared/posters/words'
import { DEFAULT_SETTINGS, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { LOOK, settingOf, TALL } from './index'

/* A project with posters on it, as the store will make one: for the tests of what happens to them afterwards. */
let made = 0
export const newId = (prefix: string): string => `${prefix}-t-${(made++).toString(36)}`

export const photo = (id: string): MediaAsset => ({
  id, path: `/photos/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 300, width: 1200, height: 1500, fps: null, hasVideo: true, hasAudio: false, size: 1000
})
export const clip = (id: string, trackId: string, start: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId: 'film', trackId, start, duration, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
/** Nobody may write into the project that was handed in: Undo gives it back. */
export function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const one of Object.values(value)) frozen(one)
  }
  return value
}

export const project = (words: string, { fps = 30, canvas = TALL, photos = ['bust', 'hung', 'couple'], clips = [] as Clip[] } = {}): Project => {
  const lines = linesOf(words)
  return {
    ...emptyProject('Posters'), settings: { ...DEFAULT_SETTINGS, ...canvas, fps },
    assets: [...photos.map(photo), { ...photo('film'), kind: 'video', durationFrames: 9000 }], clips,
    posters: { words, look: LOOK, lines: lines.map((_, i) => ({ id: `l${i}` })) }
  }
}
export const settingFor = (p: Project, more: Partial<PosterSetting> = {}): PosterSetting => settingOf(p.assets.filter((a) => isPhoto(a) && a.id !== 'film').map((a) => a.id), p.settings, { look: p.posters!.look, ...more })
export const filled = (p: Project): PosterPick[] => fillPicks(linesOf(p.posters!.words), p.posters!.lines, settingFor(p)) as PosterPick[]
export const rowsOf = (p: Project): MadeRow[] => {
  const { rows, problem } = readyRows(linesOf(p.posters!.words), p.posters!.lines, settingFor(p))
  expect(problem).toBeNull()
  return rows as MadeRow[]
}
/** Each print made, and named by what it is of. */
export const printed = (wants: readonly PrintWant[]): PosterFiles['prints'] =>
  new Map(wants.map((want) => [want.key, { path: `/prints/${createHash('sha256').update(want.key).digest('hex').slice(0, 16)}.png`, width: want.width, height: want.height, size: 5000 }]))
export const filesFor = (rows: readonly MadeRow[]): PosterFiles => ({
  prints: printed(rows.flatMap((r) => r.poster.prints)),
  props: new Map(rows.flatMap((r) => r.poster.prints).flatMap(({ picture }) => ('prop' in picture ? [[picture.prop, { ...photo(`prop-${picture.prop}`), path: `/props/${picture.prop}.png`, name: picture.prop, library: true as const }] as const] : [])))
})
/** What the store does on a press: the picks filled in, and all of it laid. */
export const build = (p: Project, how: Parameters<typeof layPosters>[3] = {}): Laid => {
  const ready = frozen({ ...p, posters: { ...p.posters!, lines: filled(p) } })
  const rows = rowsOf(ready)
  return layPosters(ready, rows, filesFor(rows), { newId, ...how })
}
export const laid = (p: Project, how: Parameters<typeof layPosters>[3] = {}): Project => {
  const got = build(p, how)
  expect(got.done, got.note).toBe(true)
  return got.project
}

export const of = (p: Project, line: string): Clip[] => p.clips.filter((c) => c.poster?.line === line)
export const part = (p: Project, line: string, name: string): Clip => of(p, line).find((c) => c.poster!.part === name)!

export const LINES = ['The light was perfect', 'We opened our cafe in March', 'She said yes', 'We shot 40 weddings last year', 'Our team never sleeps in December', 'Is your first cut too long?']
export const IDS = LINES.map((_, i) => `l${i}`)
export const WORDS = LINES.join('\n')
