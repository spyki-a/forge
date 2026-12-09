import { describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { buildSlots } from '@shared/director/menu'
import { gate } from '@shared/director/gate'
import { briefFor, gridsFor, menu2For, musicFor, settle2, type BriefDraft } from '@shared/director/run'
import { spine2Prompt } from '@shared/director/prompt2'
import { validateSpine2 } from '@shared/director/validate2'
import { applyRecipe, endCardText } from '@shared/director/apply2'
import { COPY_RULE } from '@shared/director/apply'
import { PRODUCT_REVEAL, WEDDING_HIGHLIGHT, type Recipe } from '@shared/director/recipes'
import type { Shot2, SpinePlan2 } from '@shared/director/schema2'

/*
 * An empty Call to action means NO call to action (docs/PRODUCT.md §7 item 2,
 * the owner's word of 2026-12-09). It used to be "Shop now" (run.ts
 * DEFAULT_CTA), so a wedding ad could end on a sales line. Held here in every
 * path that makes an ad: the brief, the prompt, the model's plan (whose
 * call-to-action line is dropped by the app's own check), and the standard cut
 * from the recipe alone; for the Wedding highlight and the Product reveal; and
 * the ad stays the length that was asked. A typed call to action behaves
 * exactly as before.
 */

const fps = 30
const SECONDS = 16

const asset = (id: string, kind: MediaAsset['kind'] = 'image', over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/m/${id}`, name: `${id}.jpg`, kind, durationFrames: kind === 'video' ? 120 : 150, width: 1080, height: 1350, fps: kind === 'video' ? 30 : null, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 100, ...over
})

function project(): Project {
  const photos = ['p1', 'p2', 'p3', 'p4', 'p5']
  const placed: Clip[] = photos.map((id, i) => ({
    id: `c-${id}`, assetId: id, trackId: 'v1', start: i * 60, duration: 60, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }))
  const music: Clip = { id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  return {
    ...emptyProject(),
    settings: { ...emptyProject().settings, width: 1080, height: 1920, fps },
    assets: [...photos.map((id) => asset(id)), asset('song', 'audio', { width: null, height: null, hasVideo: false, durationFrames: 20 * fps })],
    clips: [...placed, music]
  }
}

function song(bpm: number, seconds: number): MusicAnalysis {
  const beatMs = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t <= seconds * 1000; t += beatMs) beats.push(Math.round(t))
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: seconds * 1000 }
}

const WEDDING: BriefDraft = { product: 'Priya & Arjun', benefit: 'our wedding day', audience: '', tone: 'calm', cta: '', seconds: SECONDS, language: 'English' }
const SERUM: BriefDraft = { product: 'Aura serum', benefit: 'glow', audience: '', tone: 'premium', cta: '', seconds: SECONDS, language: 'English' }

const shot = (slot: string, over: Partial<Shot2>): Shot2 => ({ slot, role: 'story', weight: 'normal', move: 'hold', speed: 'normal', headline: '', punch_word: '', why: 'x', ...over })

/** What a model writes when it is not told to: a call to action of its own on the last shot. */
function answerFor(recipe: Recipe, slots: { id: string }[]): SpinePlan2 {
  const middle: Shot2['role'] = recipe.roles.includes('product') ? 'product' : 'story'
  return {
    reasoning: 'r', recipe: recipe.id, hero: slots[1].id, style: recipe.type.styles[0], animation: recipe.type.animations[0],
    shots: [
      shot(slots[0].id, { role: 'hook', headline: 'Opening line' }),
      shot(slots[1].id, { role: middle, weight: 'hold' }),
      shot(slots[2].id, { role: 'story' }),
      shot(slots[3].id, { role: 'cta', headline: 'Book now', punch_word: 'Book' })
    ]
  }
}

/** The ad as `direct()` makes it: the brief, the menu, the answer settled (the plan, or the standard cut), applied. */
function direct(draft: BriefDraft, recipe: Recipe, answer: 'model' | 'none') {
  const p = project()
  const brief = briefFor(draft, SECONDS)
  const music = musicFor(p)
  const grids = gridsFor(p, music, song(100, 20), SECONDS)
  const slots = buildSlots(p)
  const menu = menu2For(p, gate(slots, {}, {}, { wantsPeople: false }), grids, brief, { pinned: recipe })
  const asked = answer === 'model' ? { value: answerFor(recipe, menu.slots), truncated: false } : { error: 'no model' }
  const settled = settle2(asked, menu, brief, grids)
  const applied = applyRecipe(p, settled.composed, menu, { fps, videoTrackId: 'v1', brief, model: 'fake', catalogue: [], musicClipId: 'music', lookFile: null })
  const cards = applied.project.clips.filter((c) => c.generatedBy?.rule === COPY_RULE)
  return { brief, settled, cards, recipe: settled.composed.recipe }
}

describe('an empty Call to action is no call to action', () => {
  it('the brief keeps it empty; a typed one is kept exactly', () => {
    expect(briefFor(SERUM, 20).cta).toBe('')
    expect(briefFor({ ...SERUM, cta: '   ' }, 20).cta).toBe('')
    expect(briefFor({ ...SERUM, cta: 'Shop now' }, 20).cta).toBe('Shop now')
    expect(briefFor({ ...SERUM, cta: '  Book your date ' }, 20).cta).toBe('Book your date')
  })

  it('the prompt asks for none when the brief has none, and gives a typed one as it always did', () => {
    const p = project()
    const grids = gridsFor(p, musicFor(p), song(100, 20), SECONDS)
    const brief = briefFor(SERUM, SECONDS)
    const menu = menu2For(p, gate(buildSlots(p), {}, {}, { wantsPeople: false }), grids, brief, { pinned: null })
    expect(spine2Prompt(brief, menu).user).not.toMatch(/call to action/i)
    expect(spine2Prompt({ ...brief, cta: 'Shop now' }, menu).user).toContain('call to action: Shop now')
  })

  it('the app’s own check drops a call-to-action line the model wrote anyway, and keeps the rest', () => {
    const p = project()
    const grids = gridsFor(p, musicFor(p), song(100, 20), SECONDS)
    const brief = briefFor(SERUM, SECONDS)
    const menu = menu2For(p, gate(buildSlots(p), {}, {}, { wantsPeople: false }), grids, brief, { pinned: PRODUCT_REVEAL })
    const raw = answerFor(PRODUCT_REVEAL, menu.slots)
    const headlines = (cta: string | undefined): string[] => {
      const v = validateSpine2(raw, menu, { brief: cta === undefined ? { product: brief.product } : { product: brief.product, cta } })
      if ('rejected' in v) throw new Error(v.rejected)
      return v.plan.shots.map((s) => s.headline)
    }
    const none = headlines('')
    expect(none).not.toContain('Book now')
    expect(none).toContain('Opening line')
    // Spaces are none too.
    expect(headlines('  ')).not.toContain('Book now')
    // A typed call to action leaves the model's line where it was, as before; so does a caller that names none.
    expect(headlines('Shop now')).toContain('Book now')
    expect(headlines(undefined)).toContain('Book now')
  })

  for (const recipe of [WEDDING_HIGHLIGHT, PRODUCT_REVEAL]) {
    const draft = recipe === WEDDING_HIGHLIGHT ? WEDDING : SERUM
    for (const answer of ['model', 'none'] as const) {
      const path = answer === 'model' ? 'the model’s plan' : 'the standard cut, with no model'
      it(`${recipe.name}, ${path}: no call-to-action words anywhere, the end card keeps the name, and the ad is the length asked`, () => {
        const empty = direct(draft, recipe, answer)
        expect(empty.recipe.id).toBe(recipe.id)
        expect(empty.settled.baseline).toBe(answer === 'none')
        const words = empty.cards.map((c) => c.text!.content)
        for (const invented of ['Shop now', 'Book now']) expect(words.join('\n')).not.toContain(invented)
        // No call-to-action shot carries a line.
        expect(empty.settled.composed.plan.shots.filter((s) => s.role === 'cta' && s.headline !== '')).toEqual([])
        // The end card is there, and says the name alone.
        expect(empty.settled.composed.layout.endCard).not.toBeNull()
        const end = empty.cards.find((c) => c.generatedBy?.reason === 'the end card')!
        expect(end.text!.content).toBe(draft.product)
        expect(end.text!.content).toBe(endCardText(recipe.type.endCard, empty.brief))

        // The same brief with a typed call to action: it is shown, and the ad is exactly as long, shot for shot.
        const typed = direct({ ...draft, cta: 'Shop now' }, recipe, answer)
        expect(typed.cards.find((c) => c.generatedBy?.reason === 'the end card')!.text!.content).toBe(`${draft.product}\nShop now`)
        const timing = (d: typeof empty): unknown => {
          const l = d.settled.composed.layout
          return { end: l.endFrame, endCard: l.endCard, black: l.black, shots: l.shots.map((s) => [s.slotId, s.startFrame, s.endFrame]) }
        }
        expect(timing(empty)).toEqual(timing(typed))
        // The length asked: the ad ends where the typed one always did, inside the window of the song asked for.
        expect(empty.settled.composed.layout.endFrame).toBeGreaterThan((SECONDS - 2) * fps)
        expect(empty.settled.composed.layout.endFrame).toBeLessThanOrEqual(SECONDS * fps)
      })
    }
  }
})
