import { beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { buildRenderPlan } from '@shared/render/plan'
import { bakeForExport, type Bakers } from '@shared/render/exportBake'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { buildSlots } from '@shared/director/menu'
import { gate } from '@shared/director/gate'
import { BEATS_NEED_HELPER_NOTE, adSeconds, beatsFor, briefFor, expectedRecipe, gridsFor, menu2For, musicFor, settle2, type BriefDraft } from '@shared/director/run'
import { applyRecipe } from '@shared/director/apply2'
import { SPINE_RULE } from '@shared/director/apply'
import { FFMPEG, makeTone, outputDir, pixelAt, run, saveFrame, writeNote } from './output'

/**
 * The degraded modes of docs/PLAN.md §9, each RENDERED (docs/BETA.md R1 begins
 * this file; one case per row as the rows are built).
 *
 * Row "no sidecar" — a fresh install: no AI helper, so the beat analysis
 * fails, and no model either. Built exactly as `direct()` builds it
 * (store.ts): `beatsFor` with an ask that rejects the way main's 'audio:beats'
 * does without the helper, `gridsFor` on what it gave, the gate with no eyes,
 * `menu2For`, `settle2` on an answer that is an error (no model: the standard
 * cut), `applyRecipe` — then the export path, `bakeForExport` and
 * `buildRenderPlan`, through the bundled ffmpeg.
 *
 * The file must be a playable ad of the length asked, with cuts in it: each
 * shot shows its own picture, neighbours differ, and every cut lands on the
 * recipe's own even beat (the song's 133 BPM tone is never heard as beats).
 *
 * Media: three stills from lavfi `color` and a song from lavfi `sine`, both
 * older than the 2018 floor (tests/oldestFfmpeg.test.ts).
 */

const fps = 30
const canvas = { width: 540, height: 960 }
const ASKED = 12
const COLOURS = ['#d03030', '#30b050', '#3050d0']
const rgbOf = (hex: string): number[] => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
const RAW = "Error invoking remote method 'audio:beats': Error: The AI helper is not installed"

let dir = ''

async function still(file: string, colour: string): Promise<string> {
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=1080x1350`, '-frames:v', '1', file])
  return file
}

const bakers = (): Bakers => ({
  // The black and the end card's colour card: their own colour. The cards' type: nothing drawn (a transparent pixel).
  solid: async (spec, key, w, h) => {
    const file = join(dir, `${key}.png`)
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${spec.color.replace('#', '0x')}:s=${w}x${h}`, '-frames:v', '1', file])
    return file
  },
  text: async (_spec, key) => {
    const file = join(dir, `${key}.png`)
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black@0:s=16x16,format=rgba', '-frames:v', '1', file])
    return file
  },
  textSequence: async () => null,
  title: async () => { throw new Error('no titles in this ad') },
  paper: async () => { throw new Error('no paper in this ad') },
  carousel: async () => { throw new Error('no carousel in this ad') },
  moment: async () => { throw new Error('no moments in this ad') },
  graphic: async () => { throw new Error('no graphics in this ad') }
})

async function durationOf(file: string): Promise<number> {
  const out = await run(FFMPEG, ['-hide_banner', '-i', file]).catch((err: { stderr: string }) => err)
  const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(out.stderr)
  if (!m) throw new Error(`no duration for ${file}`)
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

async function edit(): Promise<Project> {
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  const photo = async (id: string, colour: string): Promise<MediaAsset> => ({
    id, path: await still(join(media, `${id}.png`), colour), name: `${id}.png`, kind: 'image', durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 100
  })
  const assets: MediaAsset[] = [
    await photo('p1', COLOURS[0]),
    await photo('p2', COLOURS[1]),
    await photo('p3', COLOURS[2]),
    {
      id: 'song', path: await makeTone(join(media, 'song.m4a'), 220, 20, 0.3), name: 'song.m4a', kind: 'audio', durationFrames: 20 * fps, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 100
    }
  ]
  const music: Clip = {
    id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const empty = emptyProject()
  return { ...empty, settings: { ...empty.settings, ...canvas, fps }, assets, clips: [music] }
}

/** `direct()`'s steps with no AI helper and no model, from the cleared project to the ad applied. */
async function directWithNothing(p: Project): Promise<{ applied: ReturnType<typeof applyRecipe>; note: string | null; settled: ReturnType<typeof settle2>; seconds: number; tempoFrames: number }> {
  const draft: BriefDraft = { product: 'Aura serum', benefit: '', audience: '', tone: 'energetic', cta: '', seconds: ASKED, language: 'English' }
  const music = musicFor(p)
  const seconds = adSeconds(draft, music, expectedRecipe(draft, null))
  // A fresh install: the helper's status says not installed, and the ask rejects.
  const beats = await beatsFor(
    music,
    async () => {
      throw new Error(RAW)
    },
    { helperAbsent: true }
  )
  const brief = briefFor(draft, seconds)
  const slots = buildSlots(p)
  const gated = gate(slots, {}, {}, { wantsPeople: false })
  const grids = gridsFor(p, music, beats.analysis, seconds)
  const menu = menu2For(p, gated, grids, brief)
  const settled = settle2({ error: 'no model is running' }, menu, brief, grids)
  const applied = applyRecipe(p, settled.composed, menu, { fps, videoTrackId: 'v1', brief, model: 'baseline', catalogue: [], musicClipId: 'music', lookFile: null })
  return { applied, note: beats.note, settled, seconds, tempoFrames: grids(settled.composed.recipe).beatFrames }
}

let file = ''
let built: Awaited<ReturnType<typeof directWithNothing>>
const lines: string[] = []

beforeAll(async () => {
  dir = await outputDir('degraded')
  const p = await edit()
  built = await directWithNothing(p)
  const baked = await bakeForExport(built.applied.project, canvas, bakers(), (clip, err) => { throw new Error(`${clip.id}: ${String(err)}`) })
  file = join(dir, 'no-helper.mp4')
  await run(FFMPEG, buildRenderPlan({ project: baked, outputPath: file, canvas }).args, { maxBuffer: 64 * 1024 * 1024 })
  lines.push('# degraded', '', 'docs/PLAN.md §9, rendered. Row "no sidecar": no AI helper (the beat analysis rejects) and no model (the standard cut).', '',
    `no-helper.mp4 — ${built.settled.composed.recipe.name} at ${built.settled.composed.recipe.tempo} BPM (${built.tempoFrames} frames a beat at ${fps} fps), ${ASKED} s asked.`, '')
}, 600_000)

const at = (frame: number): number => frame / fps
const PHOTO = { x: 60, y: 300 }

describe('no AI helper, no model: the ad still lands', () => {
  it('the beats are not read, the note says so, and the standard cut is built at the recipe’s tempo', () => {
    // The line that is true of a fresh install: the song was not read, and the helper would read it (the whole-group review).
    expect(built.note).toBe(BEATS_NEED_HELPER_NOTE)
    expect(built.settled.baseline).toBe(true)
    expect(built.seconds).toBe(ASKED)
    expect(built.tempoFrames).toBeCloseTo((60 * fps) / built.settled.composed.recipe.tempo, 5)
  })

  it('is a playable file of the length asked', async () => {
    const seconds = await durationOf(file)
    lines.push(`- length: ${seconds.toFixed(3)} s; the layout ends at ${at(built.settled.composed.layout.endFrame).toFixed(3)} s; asked ${ASKED} s`)
    expect(Math.abs(seconds - ASKED)).toBeLessThanOrEqual(1 / fps + 0.05)
    expect(built.settled.composed.layout.endFrame).toBe(ASKED * fps)
  }, 120_000)

  it('has cuts in it, each on the recipe’s own beat, each shot its own picture', async () => {
    const shots = built.settled.composed.layout.shots
    const spine = built.applied.project.clips.filter((c) => c.generatedBy?.rule === SPINE_RULE).sort((a, b) => a.start - b.start)
    expect(shots.length).toBeGreaterThanOrEqual(3)
    expect(spine.length).toBe(shots.length)
    const colourOf = new Map(built.applied.project.assets.filter((a) => a.kind === 'image').map((a) => [a.id, rgbOf(COLOURS[['p1', 'p2', 'p3'].indexOf(a.id)] ?? '#000000')]))
    const seen: number[][] = []
    for (const [i, shot] of shots.entries()) {
      // Every cut on the even beat: a whole number of the recipe's beats from where the music starts.
      const beats = shot.startFrame / built.tempoFrames
      expect(Math.abs(beats - Math.round(beats)), `shot ${i + 1} starts on a beat`).toBeLessThan(1 / built.tempoFrames + 1e-9)
      const t = at((shot.startFrame + shot.endFrame) / 2)
      const got = await pixelAt(file, t, PHOTO.x, PHOTO.y, canvas)
      await saveFrame(file, t, join(dir, `shot${i + 1}.png`))
      const want = colourOf.get(spine[i].assetId)!
      lines.push(`- shot ${i + 1} ${at(shot.startFrame).toFixed(2)}–${at(shot.endFrame).toFixed(2)} s (${(shot.startFrame / built.tempoFrames).toFixed(2)} beats in): rgb(${got.join(', ')}), want rgb(${want.join(', ')})`)
      for (let k = 0; k < 3; k++) expect(Math.abs(got[k] - want[k]), `shot ${i + 1} channel ${k}`).toBeLessThan(14)
      seen.push(got)
    }
    // Cuts, not one long shot: each shot differs from the one before.
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i].some((v, k) => Math.abs(v - seen[i - 1][k]) > 60), `a cut between shot ${i} and shot ${i + 1}`).toBe(true)
    }
    // And the FILE cuts where the layout says: two frames before each boundary is the shot before, two after is the shot after.
    for (let i = 1; i < shots.length; i++) {
      const b = shots[i].startFrame
      const before = await pixelAt(file, at(b - 2), PHOTO.x, PHOTO.y, canvas)
      const after = await pixelAt(file, at(b + 2), PHOTO.x, PHOTO.y, canvas)
      const wantBefore = colourOf.get(spine[i - 1].assetId)!
      const wantAfter = colourOf.get(spine[i].assetId)!
      lines.push(`- the cut at frame ${b}: rgb(${before.join(', ')}) two frames before, rgb(${after.join(', ')}) two after`)
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(before[k] - wantBefore[k]), `before the cut at frame ${b}, channel ${k}`).toBeLessThan(14)
        expect(Math.abs(after[k] - wantAfter[k]), `after the cut at frame ${b}, channel ${k}`).toBeLessThan(14)
      }
    }
    await writeNote(dir, lines)
  }, 300_000)
})
