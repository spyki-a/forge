import { beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { buildRenderPlan } from '@shared/render/plan'
import { bakeForExport, type Bakers } from '@shared/render/exportBake'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { buildSlots } from '@shared/director/menu'
import { gate } from '@shared/director/gate'
import { briefFor, gridsFor, menu2For, musicFor, settle2, type BriefDraft } from '@shared/director/run'
import { applyRecipe } from '@shared/director/apply2'
import { COPY_RULE } from '@shared/director/apply'
import { SCRIPTS } from '@shared/director/prompt'
import { BRAND_SCRIPT_NOTE, REPEATED_HEADLINE_NOTE, headlineKey } from '@shared/director/validate2'
import { CTA_REPLACED_NOTE } from '@shared/director/compose'
import type { Shot2, SpinePlan2 } from '@shared/director/schema2'
import { FFMPEG, makeTone, outputDir, pixelAt, run, saveFrame, writeNote } from './output'

/**
 * The copy rules (docs/BETA.md R3), RENDERED: a model's plan that breaks all
 * three, settled as `direct()` settles it (`settle2` with the brief), applied
 * and exported through `bakeForExport` and `buildRenderPlan`.
 *
 * - The hook in another script for a product typed in Latin: no card over the
 *   opening shot.
 * - A line said twice: one card for it.
 * - A call to action longer than any card holds: its card is drawn, with the
 *   brief's own call to action.
 *
 * The headline cards are stand-ins, as in spine2Render.int.test.ts: a white
 * square in the middle of a transparent frame, so a card's presence can be
 * read off one pixel; the words are read off the applied clips. The line in
 * another script is the prompt's own Telugu example (SCRIPTS), not one written
 * here. Media: lavfi `color` stills and a `sine` song (older than the floor).
 */

const fps = 30
const canvas = { width: 540, height: 960 }
const COLOURS = ['#d03030', '#30b050', '#3050d0', '#c040c0']
const rgbOf = (hex: string): number[] => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
const TELUGU = SCRIPTS.telugu.example!
const LONG = 'Order today and get free delivery all week'.slice(0, 41)
const CENTRE = { x: 270, y: 480 }

let dir = ''

async function still(file: string, colour: string): Promise<string> {
  await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=1080x1350`, '-frames:v', '1', file])
  return file
}

async function whiteSquare(file: string, width: number, height: number): Promise<string> {
  const x = Math.round(width / 2) - 50
  const y = Math.round(height / 2) - 50
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
    `color=c=black@0:s=${width}x${height},format=rgba[bg];color=c=white:s=100x100,format=rgba[b];[bg][b]overlay=${x}:${y}:format=rgb,format=rgba`,
    '-frames:v', '1', file
  ])
  return file
}

const bakers = (): Bakers => ({
  solid: async (spec, key, w, h) => {
    const file = join(dir, `${key}.png`)
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${spec.color.replace('#', '0x')}:s=${w}x${h}`, '-frames:v', '1', file])
    return file
  },
  text: (_spec, key, w, h) => whiteSquare(join(dir, `${key}.png`), w, h),
  textSequence: async () => null,
  title: async () => { throw new Error('no titles in this ad') },
  paper: async () => { throw new Error('no paper in this ad') },
  carousel: async () => { throw new Error('no carousel in this ad') },
  moment: async () => { throw new Error('no moments in this ad') },
  graphic: async () => { throw new Error('no graphics in this ad') }
})

function song(bpm: number, seconds: number): MusicAnalysis {
  const beatMs = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t <= seconds * 1000; t += beatMs) beats.push(Math.round(t))
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: seconds * 1000 }
}

async function edit(): Promise<Project> {
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  const assets: MediaAsset[] = []
  for (const [i, colour] of COLOURS.entries()) {
    assets.push({ id: `p${i + 1}`, path: await still(join(media, `p${i + 1}.png`), colour), name: `p${i + 1}.png`, kind: 'image', durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 100 })
  }
  assets.push({ id: 'song', path: await makeTone(join(media, 'song.m4a'), 220, 20, 0.3), name: 'song.m4a', kind: 'audio', durationFrames: 20 * fps, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 100 })
  const music: Clip = {
    id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const empty = emptyProject()
  return { ...empty, settings: { ...empty.settings, ...canvas, fps }, assets, clips: [music] }
}

const shot = (slot: string, over: Partial<Shot2>): Shot2 => ({ slot, role: 'story', weight: 'normal', move: 'in', speed: 'normal', headline: '', punch_word: '', why: 'x', ...over })

let file = ''
let settled: ReturnType<typeof settle2>
let applied: ReturnType<typeof applyRecipe>
const lines: string[] = []

beforeAll(async () => {
  dir = await outputDir('copyRules')
  const p = await edit()
  const draft: BriefDraft = { product: 'Aura serum', benefit: 'glow', audience: '', tone: 'premium', cta: 'Shop now', seconds: 16, language: 'Telugu' }
  const brief = briefFor(draft, 16)
  const music = musicFor(p)
  const grids = gridsFor(p, music, song(100, 20), 16)
  const slots = buildSlots(p)
  const menu = menu2For(p, gate(slots, {}, {}, { wantsPeople: false }), grids, brief, { pinned: null })
  const answer: SpinePlan2 = {
    reasoning: 'r', recipe: 'product-reveal', hero: slots[1].id, style: 'hero', animation: 'rise',
    shots: [
      shot(slots[0].id, { role: 'hook', headline: TELUGU }),
      shot(slots[1].id, { role: 'product', weight: 'hold', headline: 'Glow all day' }),
      shot(slots[2].id, { role: 'story', headline: 'glow ALL day!' }),
      shot(slots[3].id, { role: 'cta', headline: LONG })
    ]
  }
  settled = settle2({ value: answer, truncated: false }, menu, brief, grids)
  applied = applyRecipe(p, settled.composed, menu, { fps, videoTrackId: 'v1', brief, model: 'fake', catalogue: [], musicClipId: 'music', lookFile: null })
  const baked = await bakeForExport(applied.project, canvas, bakers(), (clip, err) => { throw new Error(`${clip.id}: ${String(err)}`) })
  file = join(dir, 'copy-rules.mp4')
  await run(FFMPEG, buildRenderPlan({ project: baked, outputPath: file, canvas }).args, { maxBuffer: 64 * 1024 * 1024 })
  lines.push('# copyRules', '', "A model's plan breaking the three copy rules (docs/BETA.md R3), settled, applied and rendered at 540×960. Cards are white squares.", '')
}, 600_000)

const at = (frame: number): number => frame / fps
const WHITE = (rgb: number[]): boolean => Math.min(...rgb) > 230

describe('the copy rules, rendered', () => {
  it('the plan was used, and each rule left its note', () => {
    expect(settled.baseline).toBe(false)
    const notes = settled.problems.map((p) => p.message)
    expect(notes).toContain(BRAND_SCRIPT_NOTE)
    expect(notes).toContain(REPEATED_HEADLINE_NOTE)
    expect(notes).toContain(CTA_REPLACED_NOTE)
  })

  it('the cards hold no line in another script, the line said twice once, and the brief’s call to action', () => {
    const contents = applied.project.clips
      .filter((c) => c.generatedBy?.rule === COPY_RULE && c.generatedBy.reason !== 'the end card')
      .map((c) => c.text!.content)
    lines.push(`- the headline cards: ${JSON.stringify(contents)}`)
    expect(contents).not.toContain(TELUGU)
    expect(contents.filter((c) => headlineKey(c) === headlineKey('Glow all day')).length).toBeLessThanOrEqual(1)
    expect(contents).toContain('Shop now')
    expect(contents).not.toContain(LONG)
  })

  it('no card over the opening shot; the call to action’s card is drawn', async () => {
    const { shots, cards } = settled.composed.layout
    const planShots = settled.composed.plan.shots
    const hook = shots[0]
    const tHook = at((hook.startFrame + hook.endFrame) / 2)
    const onHook = await pixelAt(file, tHook, CENTRE.x, CENTRE.y, canvas)
    await saveFrame(file, tHook, join(dir, 'hook.png'))
    lines.push(`- the opening shot at ${tHook.toFixed(2)} s, centre: rgb(${onHook.join(', ')}) — its picture, no card`)
    expect(WHITE(onHook)).toBe(false)
    for (let k = 0; k < 3; k++) expect(Math.abs(onHook[k] - rgbOf(COLOURS[0])[k]), `channel ${k}`).toBeLessThan(14)

    const ctaIndex = planShots.findIndex((s) => s.role === 'cta')
    const ctaCard = cards.find((c) => c.shot === ctaIndex)
    expect(ctaCard, 'a card for the call to action').toBeDefined()
    const tCta = at((ctaCard!.startFrame + ctaCard!.endFrame) / 2)
    const onCta = await pixelAt(file, tCta, CENTRE.x, CENTRE.y, canvas)
    await saveFrame(file, tCta, join(dir, 'cta.png'))
    lines.push(`- the call to action's card at ${tCta.toFixed(2)} s, centre: rgb(${onCta.join(', ')}) — drawn`)
    expect(WHITE(onCta)).toBe(true)
    await writeNote(dir, lines)
  }, 300_000)
})
