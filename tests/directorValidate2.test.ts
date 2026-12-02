import { describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { buildSlots } from '@shared/director/menu'
import { PRODUCT_REVEAL, RECIPES } from '@shared/director/recipes'
import { rhythmGrid } from '@shared/director/rhythm'
import type { Menu2, Shot2, SpinePlan2 } from '@shared/director/schema2'
import { BRAND_SCRIPT_NOTE, REPEATED_HEADLINE_NOTE, headlineKey, validateSpine2 } from '@shared/director/validate2'
import { CTA_REPLACED_NOTE, composeAd, graphemes } from '@shared/director/compose'
import { settle2 } from '@shared/director/run'
import { headlineCapacity } from '@shared/director/validate'
import { SCRIPTS } from '@shared/director/prompt'
import type { Brief } from '@shared/director/schema'

/**
 * The copy rules (docs/BETA.md R3), each worked by hand.
 *
 * - The brand kept as written: a product typed in Latin letters and a hook
 *   with none (the brand spelled in another script, or left out) loses its
 *   hook line, with a note.
 * - No line twice: the same words on two cards, whatever the case, spacing
 *   or punctuation, show once.
 * - A call to action too long for its card shows the brief's own, when that
 *   fits; else it is dropped as before.
 *
 * No Hindi or Telugu is written here: the non-Latin lines are the prompt's
 * own examples (SCRIPTS in shared/director/prompt.ts), measured to hold no
 * Latin letter below.
 */

const fps = 30
const TELUGU = SCRIPTS.telugu.example!
const HINDI = SCRIPTS.hindi.example!
const LATIN = /\p{Script=Latin}/u

const asset = (id: string, kind: MediaAsset['kind'] = 'image', over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/m/${id}`, name: `${id}.jpg`, kind, durationFrames: kind === 'video' ? 120 : 150, width: 1080, height: 1350, fps: kind === 'video' ? 30 : null, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 100, ...over
})

function project(): Project {
  const music: Clip = { id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  return {
    ...emptyProject(),
    settings: { ...emptyProject().settings, width: 1080, height: 1920, fps },
    assets: [asset('p1'), asset('p2'), asset('p3'), asset('p4'), asset('p5'), asset('song', 'audio', { width: null, height: null, hasVideo: false, durationFrames: 20 * fps })],
    clips: [music]
  }
}

function song(bpm: number, seconds: number): MusicAnalysis {
  const beatMs = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t <= seconds * 1000; t += beatMs) beats.push(Math.round(t))
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: seconds * 1000 }
}

const menu = (): Menu2 => ({ slots: buildSlots(project()), recipes: [...RECIPES], fallback: PRODUCT_REVEAL, heroCandidates: ['slot_02', 'slot_01', 'slot_03'], fps, seconds: 20, bpm: 100, holds: { min: 3, max: 8 }, drops: [] })
const shot = (slot: string, over: Partial<Shot2> = {}): Shot2 => ({ slot, role: 'story', weight: 'normal', move: 'in', speed: 'normal', headline: '', punch_word: '', why: 'x', ...over })
const plan = (shots: Shot2[], over: Partial<SpinePlan2> = {}): SpinePlan2 => ({ reasoning: 'r', recipe: 'product-reveal', hero: 'slot_02', style: 'hero', animation: 'rise', shots, ...over })
const ok = (v: ReturnType<typeof validateSpine2>): Extract<ReturnType<typeof validateSpine2>, { plan: unknown }> => {
  if ('rejected' in v) throw new Error(v.rejected)
  return v
}
const messages = (v: { problems: { message: string }[] }): string[] => v.problems.map((p) => p.message)
const count = (list: string[], text: string): number => list.filter((m) => m === text).length

describe('the borrowed lines are what this file needs them to be', () => {
  it('the prompt’s examples hold no Latin letter, and a Latin product does', () => {
    expect(TELUGU.length).toBeGreaterThan(0)
    expect(HINDI.length).toBeGreaterThan(0)
    expect(LATIN.test(TELUGU)).toBe(false)
    expect(LATIN.test(HINDI)).toBe(false)
    expect(LATIN.test('Aura serum')).toBe(true)
  })
})

describe('the brand kept as written', () => {
  const brief = { product: 'Aura serum' }
  const three = (hook: string, story = 'Glow all day'): SpinePlan2 =>
    plan([shot('slot_01', { role: 'hook', headline: hook, punch_word: hook.split(' ')[0] }), shot('slot_02', { role: 'product', headline: story }), shot('slot_03', { role: 'cta' })])

  it('a Latin product and a hook in another script: the hook line goes, with the note', () => {
    const v = ok(validateSpine2(three(TELUGU), menu(), { brief }))
    expect(v.plan.shots[0].headline).toBe('')
    expect(v.plan.shots[0].punch_word).toBe('')
    expect(count(messages(v), BRAND_SCRIPT_NOTE)).toBe(1)
    // The other lines are untouched.
    expect(v.plan.shots[1].headline).toBe('Glow all day')
  })

  it('a hook with the brand in Latin letters stays', () => {
    const v = ok(validateSpine2(three('Aura glows'), menu(), { brief }))
    expect(v.plan.shots[0].headline).toBe('Aura glows')
    expect(messages(v)).not.toContain(BRAND_SCRIPT_NOTE)
  })

  it('a product typed in another script: the rule has nothing to keep', () => {
    const v = ok(validateSpine2(three(TELUGU), menu(), { brief: { product: HINDI } }))
    expect(v.plan.shots[0].headline).toBe(TELUGU)
    expect(messages(v)).not.toContain(BRAND_SCRIPT_NOTE)
  })

  it('no brief given (the render checks, the older callers): no brand rule', () => {
    const v = ok(validateSpine2(three(TELUGU), menu()))
    expect(v.plan.shots[0].headline).toBe(TELUGU)
  })

  it('only the hook: a later line in another script stays', () => {
    const v = ok(validateSpine2(three('Aura glows', TELUGU), menu(), { brief }))
    expect(v.plan.shots[1].headline).toBe(TELUGU)
    expect(messages(v)).not.toContain(BRAND_SCRIPT_NOTE)
  })

  it('no shot called hook: the first shot is the opening line', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { headline: TELUGU }), shot('slot_02', { role: 'product', headline: 'Aura' })]), menu(), { brief }))
    expect(v.plan.shots[0].headline).toBe('')
    expect(v.plan.shots[1].headline).toBe('Aura')
  })

  it('a hook with no letter at all — a price, a year, a percentage, an emoji — is not another script: it stays', () => {
    // Each of these has no Latin letter, so a rule that asked only that would drop it.
    for (const hook of ['₹499', '2026', '50%', '🔥🔥']) {
      expect(LATIN.test(hook), hook).toBe(false)
      const v = ok(validateSpine2(three(hook), menu(), { brief }))
      expect(v.plan.shots[0].headline, hook).toBe(hook)
      expect(messages(v), hook).not.toContain(BRAND_SCRIPT_NOTE)
    }
  })

  it('the borrowed lines in another script are letters: the rule sees them', () => {
    expect(/\p{L}/u.test(TELUGU)).toBe(true)
    expect(/\p{L}/u.test(HINDI)).toBe(true)
  })

  it('a hook with no line is not a problem', () => {
    const v = ok(validateSpine2(three(''), menu(), { brief }))
    expect(messages(v)).not.toContain(BRAND_SCRIPT_NOTE)
  })
})

describe('no line twice', () => {
  it('the same words, in another case, spacing and punctuation: the second goes', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: 'Discover Noir 9' }), shot('slot_02', { role: 'product' }), shot('slot_03', { role: 'cta', headline: 'discover  noir 9!', punch_word: 'noir' })]), menu()))
    expect(v.plan.shots[0].headline).toBe('Discover Noir 9')
    expect(v.plan.shots[2].headline).toBe('')
    expect(v.plan.shots[2].punch_word).toBe('')
    expect(count(messages(v), REPEATED_HEADLINE_NOTE)).toBe(1)
  })

  it('three times: the first stays, two notes', () => {
    const v = ok(validateSpine2(plan(['slot_01', 'slot_02', 'slot_03'].map((s) => shot(s, { headline: 'Glow.' }))), menu()))
    expect(v.plan.shots.map((s) => s.headline)).toEqual(['Glow.', '', ''])
    expect(count(messages(v), REPEATED_HEADLINE_NOTE)).toBe(2)
  })

  it('different words stay: "Glow" and "Glow up"', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { headline: 'Glow' }), shot('slot_02', { headline: 'Glow up' })]), menu()))
    expect(v.plan.shots.map((s) => s.headline)).toEqual(['Glow', 'Glow up'])
    expect(messages(v)).not.toContain(REPEATED_HEADLINE_NOTE)
  })

  it('a line in another script and the same with a full stop: the second goes', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { headline: HINDI }), shot('slot_02', { headline: `${HINDI}.` })]), menu()))
    expect(v.plan.shots.map((s) => s.headline)).toEqual([HINDI, ''])
  })

  it('the vowel signs are part of the word: the same letters without them are another line', () => {
    const bare = HINDI.replace(/\p{M}/gu, '')
    expect(bare).not.toBe(HINDI)
    expect(headlineKey(bare)).not.toBe(headlineKey(HINDI))
    const v = ok(validateSpine2(plan([shot('slot_01', { headline: HINDI }), shot('slot_02', { headline: bare })]), menu()))
    expect(v.plan.shots.map((s) => s.headline)).toEqual([HINDI, bare])
  })

  it('shots with no line are never a repeat', () => {
    const v = ok(validateSpine2(plan(['slot_01', 'slot_02', 'slot_03'].map((s) => shot(s))), menu()))
    expect(messages(v)).not.toContain(REPEATED_HEADLINE_NOTE)
  })

  it('a hook dropped by the brand rule does not count: the later Latin line stays', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: TELUGU }), shot('slot_02', { headline: TELUGU }), shot('slot_03', { headline: 'Aura' })]), menu(), { brief: { product: 'Aura serum' } }))
    // The hook goes for the brand; the second line is then the first of its words, and stays.
    expect(v.plan.shots.map((s) => s.headline)).toEqual(['', TELUGU, 'Aura'])
    expect(messages(v)).not.toContain(REPEATED_HEADLINE_NOTE)
  })

  it('the key: case, punctuation, symbols and spacing go; the words stay', () => {
    expect(headlineKey('  Discover — Noir 9!! ')).toBe('discover noir 9')
    expect(headlineKey('50% off')).toBe('50 off')
  })
})

describe('a call to action too long for its card', () => {
  const grid = (): ReturnType<typeof rhythmGrid> => rhythmGrid(song(100, 20), { fps, seconds: 20, tempo: 100 })
  // 41 graphemes: over every card's capacity, whose ceiling is 40.
  const LONG = 'Order today and get free delivery all week'.slice(0, 41)
  const withCta = (cta: string, role: Shot2['role'] = 'cta'): SpinePlan2 =>
    plan([shot('slot_01', { role: 'hook', headline: 'Aura' }), shot('slot_02', { role: 'product', weight: 'hold' }), shot('slot_03', { role, headline: cta, punch_word: 'Order' })])
  const cardOf = (c: ReturnType<typeof composeAd>, i: number): boolean => c.layout.cards.some((card) => card.shot === i)

  it('the numbers this rests on: 41 is over the ceiling, and the shortest card holds the default call to action', () => {
    expect(graphemes(LONG)).toBe(41)
    expect(headlineCapacity(60)).toBe(40)
    expect(headlineCapacity(0)).toBe(19)
    expect(graphemes('Shop now')).toBeLessThanOrEqual(19)
  })

  it('shows the brief’s own, on its card, with the note', () => {
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    const i = c.plan.shots.findIndex((s) => s.role === 'cta')
    expect(c.plan.shots[i].headline).toBe('Shop now')
    expect(c.plan.shots[i].punch_word).toBe('')
    expect(cardOf(c, i)).toBe(true)
    expect(count(messages(c), CTA_REPLACED_NOTE)).toBe(1)
    expect(messages(c).join(' ')).not.toMatch(/too long to read/)
  })

  it('a brief’s call to action that does not fit either: dropped, as before', () => {
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: `${LONG}x` })
    const i = c.plan.shots.findIndex((s) => s.role === 'cta')
    expect(c.plan.shots[i].headline).toBe('')
    expect(cardOf(c, i)).toBe(false)
    expect(messages(c).join(' ')).toMatch(/too long to read/)
  })

  it('only a call to action: a hook as long is dropped', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: LONG }), shot('slot_02', { role: 'product', weight: 'hold' }), shot('slot_03', { role: 'cta' })]), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    expect(c.plan.shots[0].headline).toBe('')
    expect(messages(c)).not.toContain(CTA_REPLACED_NOTE)
  })

  it('no call to action given: dropped, as before', () => {
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid())
    expect(c.plan.shots.find((s) => s.role === 'cta')!.headline).toBe('')
  })

  it('not when the brief’s line is already on another card: no line twice', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: 'Shop now' }), shot('slot_02', { role: 'product', weight: 'hold' }), shot('slot_03', { role: 'cta', headline: LONG })]), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'shop now!' })
    expect(c.plan.shots.find((s) => s.role === 'cta')!.headline).toBe('')
    expect(messages(c)).not.toContain(CTA_REPLACED_NOTE)
  })

  it('the fit is the card’s own capacity, inclusive: exactly that many is shown, one more is dropped', () => {
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const probe = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    const i = probe.plan.shots.findIndex((s) => s.role === 'cta')
    const card = probe.layout.cards.find((c) => c.shot === i)!
    const capacity = headlineCapacity((card.endFrame - card.startFrame) / fps)
    // The worked numbers: a card under the ceiling, so the 41 above is over it and a line of `capacity` is not.
    expect(capacity).toBeGreaterThanOrEqual(19)
    expect(capacity).toBeLessThan(41)
    const exact = 'a'.repeat(capacity)
    const at = composeAd(v.plan, v.recipe, menu(), grid(), { cta: exact })
    expect(at.plan.shots[i].headline).toBe(exact)
    expect(cardOf(at, i)).toBe(true)
    const over = composeAd(v.plan, v.recipe, menu(), grid(), { cta: `${exact}a` })
    expect(over.plan.shots[i].headline).toBe('')
    expect(cardOf(over, i)).toBe(false)
  })

  it('a call to action in a wide script is counted as the eye counts it, by letters with their marks', () => {
    // The borrowed Hindi line has vowel signs: fewer graphemes than code points.
    expect(graphemes(HINDI)).toBeLessThan(Array.from(HINDI).length)
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: HINDI })
    const i = c.plan.shots.findIndex((s) => s.role === 'cta')
    expect(c.plan.shots[i].headline).toBe(HINDI)
    expect(cardOf(c, i)).toBe(true)
  })

  it('a line that shows nowhere — too long for its own card — does not stand in the way', () => {
    // Its key is the brief's call to action, but its card is dropped, so the words are not on screen. It comes
    // AFTER the call to action, so its own line is still there when the call to action's card is weighed.
    const shout = `Shop now${'!'.repeat(40)}`
    expect(headlineKey(shout)).toBe(headlineKey('Shop now'))
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: 'Aura' }), shot('slot_02', { role: 'cta', headline: LONG }), shot('slot_03', { role: 'story', headline: shout })]), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    const i = c.plan.shots.findIndex((s) => s.role === 'cta')
    const later = c.plan.shots.findIndex((s) => s.slot === 'slot_03')
    // The order this case needs, as laid out: the call to action first.
    expect(later).toBeGreaterThan(i)
    expect(c.plan.shots[later].headline).toBe('')
    expect(c.plan.shots[i].headline).toBe('Shop now')
    expect(cardOf(c, i)).toBe(true)
  })

  it('two long calls to action: the brief’s line is shown once, not twice', () => {
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: 'Aura' }), shot('slot_02', { role: 'cta', headline: LONG }), shot('slot_03', { role: 'cta', headline: LONG.replace('Order', 'Buy') })]), menu()))
    const c = composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    const ctas = c.plan.shots.map((s, i) => ({ s, i })).filter(({ s }) => s.role === 'cta')
    // Both cards were in the layout: else this case tests nothing.
    expect(ctas.filter(({ i }) => c.layout.cards.some((card) => card.shot === i) || c.plan.shots[i].headline === '').length).toBe(2)
    expect(ctas.filter(({ s }) => s.headline === 'Shop now')).toHaveLength(1)
    expect(count(messages(c), CTA_REPLACED_NOTE)).toBe(1)
  })

  it('does not reach back into the plan it was given', () => {
    const v = ok(validateSpine2(withCta(LONG), menu()))
    const before = JSON.stringify(v.plan)
    composeAd(v.plan, v.recipe, menu(), grid(), { cta: 'Shop now' })
    expect(JSON.stringify(v.plan)).toBe(before)
  })
})

describe('settle2 hands the rules the brief', () => {
  const brief: Brief = { product: 'Aura serum', benefit: 'glow', audience: '', tone: 'premium', cta: 'Shop now', seconds: 20, language: 'Telugu' }
  const grids = (): ReturnType<typeof rhythmGrid> => rhythmGrid(song(100, 20), { fps, seconds: 20, tempo: 100 })
  const LONG = 'Order today and get free delivery all week'.slice(0, 41)

  it('the model’s answer: the hook in another script goes, the long call to action is the brief’s', () => {
    const answer = plan([shot('slot_01', { role: 'hook', headline: TELUGU }), shot('slot_02', { role: 'product', weight: 'hold', headline: 'Glow' }), shot('slot_03', { role: 'cta', headline: LONG })])
    const s = settle2({ value: answer, truncated: false }, menu(), brief, grids)
    expect(s.baseline).toBe(false)
    const shots = s.composed.plan.shots
    expect(shots[0].headline).toBe('')
    expect(shots.find((x) => x.role === 'cta')!.headline).toBe('Shop now')
    const notes = s.problems.map((p) => p.message)
    expect(notes).toContain(BRAND_SCRIPT_NOTE)
    expect(notes).toContain(CTA_REPLACED_NOTE)
  })
})
