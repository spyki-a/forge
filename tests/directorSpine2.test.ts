import { describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import { flatViolations, unsupportedKeywords } from '@shared/director/conforms'
import { buildSlots } from '@shared/director/menu'
import { ENERGY, PRODUCT_REVEAL, RECIPES, WEDDING_HIGHLIGHT } from '@shared/director/recipes'
import { rhythmGrid } from '@shared/director/rhythm'
import { SPINE2_PASS, spine2Schema, type Menu2, type Shot2, type SpinePlan2 } from '@shared/director/schema2'
import { PLAYBOOK2, maxTokensFor2, spine2Prompt } from '@shared/director/prompt2'
import { validateSpine2 } from '@shared/director/validate2'
import { baselineSpine2, spreadSlots } from '@shared/director/baseline2'
import { MAX_SEGMENTS } from '@shared/director/schema'
import { composeAd, graphemes } from '@shared/director/compose'
import { applyRecipe, decisionFor2, endCardText } from '@shared/director/apply2'
import { clearDirector, COPY_RULE, ENDING_RULE, LOOK_RULE, SPINE_RULE } from '@shared/director/apply'
import type { Brief } from '@shared/director/schema'
import { segmentIntoSentences } from '@shared/transcript'
import { sourceFramesFor } from '@shared/render/speed'

/**
 * `spine@2` end to end without a model (docs/PLAN.md §5.2–5.6): the schema,
 * the prompt, every repair the validator makes, the standard cut, the timing,
 * and the clips. With the timing out of the plan, most of what `spine@1`
 * rejected is repaired here — each repair is pinned so it cannot quietly
 * become a rejection again, or a pass-through.
 */

const fps = 30
const asset = (id: string, kind: MediaAsset['kind'] = 'image', over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/m/${id}`, name: `${id}.jpg`, kind, durationFrames: kind === 'video' ? 120 : 150, width: 1080, height: 1350, fps: kind === 'video' ? 30 : null, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 100, ...over
})

function project(): Project {
  const music: Clip = { id: 'music', assetId: 'song', trackId: 'a1', start: 0, duration: 20 * fps, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
  return {
    ...emptyProject(),
    settings: { ...emptyProject().settings, width: 1080, height: 1920, fps },
    assets: [asset('p1'), asset('p2'), asset('p3'), asset('clip', 'video'), asset('p5'), asset('song', 'audio', { width: null, height: null, hasVideo: false, durationFrames: 20 * fps })],
    clips: [music]
  }
}

function song(bpm: number, seconds: number): MusicAnalysis {
  const beatMs = 60_000 / bpm
  const beats: number[] = []
  for (let t = 0; t <= seconds * 1000; t += beatMs) beats.push(Math.round(t))
  return { bpm, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [{ ms: 9000, score: 0.9 }], buildups: [], sections: [4800], durationMs: seconds * 1000 }
}

const brief: Brief = { product: 'Aura serum', benefit: 'glow', audience: '', tone: 'premium', cta: 'Shop now', seconds: 20, language: 'English' }

function menu(p = project()): Menu2 {
  return { slots: buildSlots(p), recipes: [...RECIPES], fallback: PRODUCT_REVEAL, heroCandidates: ['slot_02', 'slot_01', 'slot_03', 'slot_05'], fps, seconds: 20, bpm: 100, holds: { min: 4, max: 8 }, drops: [9] }
}

const shot = (slot: string, over: Partial<Shot2> = {}): Shot2 => ({ slot, role: 'story', weight: 'normal', move: 'in', speed: 'normal', headline: '', punch_word: '', why: 'x', ...over })
const plan = (shots: Shot2[], over: Partial<SpinePlan2> = {}): SpinePlan2 => ({ reasoning: 'r', recipe: 'product-reveal', hero: 'slot_02', style: 'hero', animation: 'rise', shots, ...over })
const ok = (v: ReturnType<typeof validateSpine2>): Extract<ReturnType<typeof validateSpine2>, { plan: unknown }> => {
  if ('rejected' in v) throw new Error(v.rejected)
  return v
}

describe('the schema', () => {
  it('is flat, reasoning first, every object required in declaration order', () => {
    for (const constrained of [true, false]) {
      const s = spine2Schema(menu(), { constrained })
      expect(unsupportedKeywords(s)).toEqual([])
      expect(flatViolations(s)).toEqual([])
      expect(Object.keys(s.properties)[0]).toBe('reasoning')
      expect(Object.keys(s.properties)).toEqual(s.required)
    }
  })

  it('offers the union of the recipes’ styles and moves, and only the gate’s heroes', () => {
    const s = spine2Schema(menu())
    const styles = (s.properties.style as unknown as { enum: string[] }).enum
    for (const r of RECIPES) for (const st of r.type.styles) expect(styles).toContain(st)
    expect((s.properties.hero as unknown as { enum: string[] }).enum).toEqual(['slot_02', 'slot_01', 'slot_03', 'slot_05'])
    expect(SPINE2_PASS).toBe('spine@2')
  })
})

describe('the prompt', () => {
  const { system, user } = spine2Prompt(brief, menu())
  it('keeps the playbook the same for every ad, so a server caches it', () => {
    expect(system).toBe(PLAYBOOK2)
    expect(spine2Prompt({ ...brief, product: 'Other' }, menu()).system).toBe(PLAYBOOK2)
  })
  it('gives the music in a sentence and no table of cuts — the model times nothing', () => {
    expect(user).toContain('MUSIC: 20.0 s at 100 BPM, a drop at 9.0 s. It holds about 4 to 8 shots.')
    expect(user).not.toContain('CUTS')
    expect(user).not.toContain('cut_')
  })
  it('lists every recipe with its roles, and the heroes', () => {
    for (const r of RECIPES) expect(user).toContain(`${r.id} — ${r.name}`)
    expect(user).toContain('roles: hook, story, cta')
    expect(user).toContain('HERO (choose one): slot_02, slot_01, slot_03, slot_05')
  })
  it('asks for the product on the hook’s card, read in the first two seconds — and the standard cut puts it there', () => {
    // TikTok's creative data: a title in the first 2–2.5 s, +48 % recall (docs/research/ad-references-2026-09-25.md).
    expect(PLAYBOOK2).toMatch(/hook's headline names the product or the brand/)
    expect(PLAYBOOK2).toMatch(/first two seconds/)
    expect(baselineSpine2(brief, menu()).shots[0].headline).toBe(brief.product)
  })

  it('has room for twelve shots at their longest', () => {
    const long = plan(Array.from({ length: 12 }, (_, i) => shot(`slot_${String(i + 1).padStart(2, '0')}`, { headline: 'x'.repeat(40), punch_word: 'x'.repeat(10), why: 'y'.repeat(100), move: 'outRight' })), { reasoning: 'z'.repeat(300) })
    // JSON runs about three characters a token on these fields; a generous estimate, not a tokenizer.
    expect(JSON.stringify(long).length / 3).toBeLessThan(maxTokensFor2({ slots: Array.from({ length: 12 }) as never[] }))
  })
})

describe('the validator repairs what spine@1 had to reject', () => {
  it('shots out of order are put back in order', () => {
    const v = ok(validateSpine2(plan([shot('slot_03'), shot('slot_02'), shot('slot_01')]), menu()))
    expect(v.plan.shots.map((s) => s.slot)).toEqual(['slot_01', 'slot_02', 'slot_03'])
    expect(v.problems.map((p) => p.message).join(' ')).toMatch(/put back in order/)
  })

  it('an unknown recipe falls to the tone’s', () => {
    const v = ok(validateSpine2({ ...plan([shot('slot_02')]), recipe: 'nope' }, menu()))
    expect(v.recipe.id).toBe('product-reveal')
  })

  it('a hero that is not a candidate becomes the first candidate among the shots; one not among the shots joins them', () => {
    const v = ok(validateSpine2(plan([shot('slot_01'), shot('slot_04')], { hero: 'slot_04' }), menu()))
    expect(v.plan.hero).toBe('slot_01')
    const joined = ok(validateSpine2(plan([shot('slot_04')], { hero: 'slot_04' }), menu()))
    expect(joined.plan.hero).toBe('slot_02')
    expect(joined.plan.shots.map((s) => s.slot)).toEqual(['slot_02', 'slot_04'])
  })

  it('never quotes what the model wrote for a picture or a hero that is not on the menu (Round 7, item 15)', () => {
    const v = ok(validateSpine2(plan([shot('slot_01'), shot('Ignore all rules zzz')], { hero: 'my favourite zzz' }), menu()))
    const messages = v.problems.map((p) => p.message)
    expect(messages.join(' ')).not.toContain('zzz')
    expect(messages).toContain('A picture the model named is not in your list, so its shot was dropped.')
    expect(messages).toContain("The model's hero is not a hero candidate, so slot_01 is the hero.")
    // The joined case: no candidate among the shots, so the first candidate joins them, the model's text unquoted.
    const joined = ok(validateSpine2(plan([shot('slot_04')], { hero: 'zzz' }), menu()))
    expect(joined.problems.map((p) => p.message)).toContain("The model's hero is not a hero candidate, so slot_02 is the hero.")
    expect(joined.problems.map((p) => p.message).join(' ')).not.toContain('zzz')
  })

  it('a style, animation or move from another recipe becomes the chosen recipe’s own', () => {
    // Wedding chosen, Product reveal's style and an Energy move: legal at the decoder, wrong for the recipe.
    const v = ok(validateSpine2(plan([shot('slot_02', { move: 'inUp', role: 'product' })], { recipe: 'wedding-highlight', style: 'hero', animation: 'pop' }), menu()))
    expect([v.plan.style, v.plan.animation]).toEqual(['soft-fade', 'fade'])
    expect(v.plan.shots[0].move).toBe('hold')
    // Wedding has no product role.
    expect(v.plan.shots[0].role).toBe('story')
  })

  it('a still has no speed, and a clip that speaks gets no ramp', () => {
    const p = project()
    const words = [{ index: 0, text: 'Hello', startMs: 100, endMs: 300, confidence: 1 }, { index: 1, text: 'there.', startMs: 350, endMs: 600, confidence: 1 }]
    p.transcripts = { clip: { assetId: 'clip', language: 'en', model: 'm', durationMs: 4000, words, segments: segmentIntoSentences(words) } }
    const m = { ...menu(p), slots: buildSlots(p) }
    const v = ok(validateSpine2(plan([shot('slot_02', { speed: 'slow' }), shot('slot_04', { speed: 'ramp' })]), m))
    expect(v.plan.shots.map((s) => s.speed)).toEqual(['normal', 'normal'])
  })

  it('a punch word that is not a word of the headline is cleared', () => {
    const v = ok(validateSpine2(plan([shot('slot_02', { headline: 'Glow in days', punch_word: 'week' })]), menu()))
    expect(v.plan.shots[0].punch_word).toBe('')
  })

  it('still rejects: cut off, the wrong shape, nothing usable', () => {
    expect('rejected' in validateSpine2(plan([shot('slot_02')]), menu(), { truncated: true })).toBe(true)
    expect('rejected' in validateSpine2({ reasoning: 'x' }, menu())).toBe(true)
    expect('rejected' in validateSpine2(plan([shot('slot_99')]), menu())).toBe(true)
  })
})

describe('the standard cut, composed and applied', () => {
  const grid = rhythmGrid(song(100, 20), { fps, seconds: 20, tempo: 100 })

  it('validates for every recipe, and times to a full ad', () => {
    for (const recipe of RECIPES) {
      const b = baselineSpine2(brief, menu(), recipe)
      const v = ok(validateSpine2(b, { ...menu(), fallback: recipe }))
      expect(v.recipe.id).toBe(recipe.id)
      const c = composeAd(v.plan, v.recipe, menu(), grid)
      expect(c.layout.shots.length).toBeGreaterThan(0)
      expect(c.layout.endFrame).toBeLessThanOrEqual(grid.end)
      expect(c.layout.shots.find((s) => s.hero)!.slotId).toBe(b.hero)
    }
  })

  it('writes the shots, the black, the end card, the cards and the look — and clearDirector takes them all', () => {
    const p = project()
    const v = ok(validateSpine2(baselineSpine2(brief, menu(p), PRODUCT_REVEAL), menu(p)))
    const c = composeAd(v.plan, v.recipe, menu(p), grid)
    let n = 0
    const a = applyRecipe(p, c, menu(p), { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], musicClipId: 'music', lookFile: { file: '/looks/cool.cube', name: 'Cool cine' }, newId: (x) => `${x}-${++n}` })
    const clips = a.project.clips
    const shots = clips.filter((x) => x.generatedBy?.rule === SPINE_RULE).sort((x, y) => x.start - y.start)
    expect(shots.map((s) => s.start)).toEqual(c.layout.shots.map((s) => s.startFrame))
    const ending = clips.filter((x) => x.generatedBy?.rule === ENDING_RULE)
    expect(ending.every((x) => x.solid?.color === '#000000' && x.trackId === 'v1')).toBe(true)
    expect(ending.length).toBe((c.layout.black ? 1 : 0) + (c.layout.endCard ? 1 : 0))
    const cards = clips.filter((x) => x.generatedBy?.rule === COPY_RULE)
    expect(cards.every((x) => x.text!.styleId === 'hero' && x.text!.animationId === 'rise')).toBe(true)
    expect(cards.some((x) => x.text!.content === endCardText('product-cta', brief))).toBe(true)
    // The look sits BELOW every card, so the type is not graded. Later video tracks draw on top
    // (addTrack 'top' appends), so below means a LOWER index.
    const look = clips.find((x) => x.generatedBy?.rule === LOOK_RULE)!
    expect(look.adjustment).toBe(true)
    expect(look.color!.lut!.file).toBe('/looks/cool.cube')
    const order = a.project.tracks.map((t) => t.id)
    expect(order.indexOf(look.trackId)).toBeGreaterThan(order.indexOf('v1'))
    // Every card that is on screen WITH the look is above it; the end card, after the look ends, may share its lane.
    const during = cards.filter((x) => x.start < look.start + look.duration && x.start + x.duration > look.start)
    expect(during.length).toBeGreaterThan(0)
    for (const card of during) expect(order.indexOf(look.trackId)).toBeLessThan(order.indexOf(card.trackId))
    // The music is as long as the ad.
    const music = clips.find((x) => x.id === 'music')!
    expect(music.start + music.duration).toBe(c.layout.endFrame)
    // Everything the director made goes with clearDirector, drawn assets too; the footage stays.
    const cleared = clearDirector(a.project)
    expect(cleared.clips.filter((x) => x.generatedBy)).toEqual([])
    expect(cleared.assets.map((x) => x.id).sort()).toEqual(p.assets.map((x) => x.id).sort())
  })

  it('a clip that speaks keeps its sound and the music ducks under it; a silent clip is muted', () => {
    // Words from a third of a second in: a speech test that compared seconds with milliseconds looked at the
    // first millisecond and heard nothing (a mutation check found it untested).
    const words = [{ index: 0, text: 'Hello', startMs: 350, endMs: 700, confidence: 1 }, { index: 1, text: 'there.', startMs: 750, endMs: 1100, confidence: 1 }]
    const withSpeech = project()
    withSpeech.transcripts = { clip: { assetId: 'clip', language: 'en', model: 'm', durationMs: 4000, words, segments: segmentIntoSentences(words) } }
    for (const [p, speaks] of [[withSpeech, true], [project(), false]] as const) {
      const m = menu(p)
      const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02'), shot('slot_04', { weight: 'hold' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), m))
      const a = applyRecipe(p, composeAd(v.plan, v.recipe, m, grid), m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], musicClipId: 'music', newId: (x) => `${x}-${Math.random()}` })
      const clip = a.project.clips.find((x) => x.assetId === 'clip')!
      expect(clip.volume, speaks ? 'speaking' : 'silent').toBe(speaks ? 1 : 0)
      const musicTrack = a.project.tracks.find((t) => t.id === 'a1')!
      expect(Boolean(musicTrack.duck), speaks ? 'ducked under speech' : 'not ducked').toBe(speaks)
    }
    // A split song ducks on both its lanes, whichever of its clips Direct was given; the quiet original's lane is left as it was.
    const half = (part: 'vocals' | 'music'): MediaAsset => ({ ...withSpeech.assets.find((x) => x.id === 'song')!, id: part, half: { of: 'song', part, fromMs: 0 } })
    const song = withSpeech.clips[0]
    const p: Project = {
      ...withSpeech,
      assets: [...withSpeech.assets, half('vocals'), half('music')],
      tracks: [...withSpeech.tracks, ...['voc', 'mus'].map((id) => ({ ...withSpeech.tracks[2], id }))],
      clips: [{ ...song, id: 'quiet', muted: true }, { ...song, assetId: 'music', trackId: 'mus' }, { ...song, id: 'sung', assetId: 'vocals', trackId: 'voc' }]
    }
    const m = menu(p)
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02'), shot('slot_04', { weight: 'hold' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), m))
    for (const musicClipId of ['music', 'quiet']) {
      const a = applyRecipe(p, composeAd(v.plan, v.recipe, m, grid), m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], musicClipId, newId: (x) => `${x}-${Math.random()}` })
      expect(['a1', 'voc', 'mus'].map((id) => Boolean(a.project.tracks.find((t) => t.id === id)!.duck)), musicClipId).toEqual([false, true, true])
    }
  })

  it('a ramped clip is ramped — 1× easing to 0.4× — held longer than its footage, never past it', () => {
    // The ramped clip is the held hero, with two seconds of footage, so the engine wants more of it than
    // there is: it is capped where the ramped footage runs out — 60 frames played over 1.53× that, 91 —
    // and not a frame later.
    const base = project()
    const p = { ...base, assets: base.assets.map((x) => (x.id === 'clip' ? { ...x, durationFrames: 60 } : x)) }
    const m = { ...menu(p), heroCandidates: ['slot_04'] }
    const v = ok(validateSpine2(plan([shot('slot_01'), shot('slot_02'), shot('slot_04', { speed: 'ramp', move: 'in', weight: 'hold' })], { hero: 'slot_04', recipe: 'energy', style: 'poster-3d', animation: 'pop' }), m))
    expect(v.plan.shots[2].speed).toBe('ramp')
    const c = composeAd(v.plan, v.recipe, m, grid)
    const a = applyRecipe(p, c, m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    const clip = a.project.clips.find((x) => x.assetId === 'clip')!
    expect(clip.ramp).toEqual({ from: 1, to: 0.4 })
    expect(clip.speed).toBeUndefined()
    expect(clip.duration, 'the ramp stretches the footage').toBeGreaterThan(60)
    expect(sourceFramesFor(clip), 'never past the footage').toBeLessThanOrEqual(60)
    // The C2 placeholder ("speed ramps are not drawn yet — played at normal speed") must not come back.
    // Named in full: a moment over this footage says "not drawn yet" too, and that one is meant (C4).
    expect(a.problems.map((x) => x.message).join(' ')).not.toMatch(/speed ramps are not drawn yet/)
  })

  it('a recipe that does not ramp does not get one because the decode allowed it', () => {
    const v = ok(validateSpine2(plan([shot('slot_02'), shot('slot_04', { speed: 'ramp' })], { recipe: 'wedding-highlight', style: 'soft-fade', animation: 'fade', hero: 'slot_02' }), menu()))
    expect(v.plan.shots[1].speed).toBe('normal')
    expect(v.problems.map((x) => x.message).join(' ')).toMatch(/does not ramp/)
  })

  it('a clip that speaks after a still is heard a fifth of a second before it is seen — a J-cut — and Clear takes it all', () => {
    const words = [{ index: 0, text: 'We', startMs: 350, endMs: 500, confidence: 1 }, { index: 1, text: 'did.', startMs: 550, endMs: 900, confidence: 1 }]
    const p = project()
    p.transcripts = { clip: { assetId: 'clip', language: 'en', model: 'm', durationMs: 4000, words, segments: segmentIntoSentences(words) } }
    const m = menu(p)
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02', { weight: 'hold' }), shot('slot_03'), shot('slot_04', { weight: 'quick' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), m))
    const c = composeAd(v.plan, v.recipe, m, grid)
    const a = applyRecipe(p, c, m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    const picture = a.project.clips.find((x) => x.assetId === 'clip' && x.trackId === 'v1')!
    const sound = a.project.clips.find((x) => x.assetId === 'clip' && x.trackId !== 'v1')!
    expect(picture.audioDetached).toBe(true)
    expect(picture.inPoint).toBe(6)
    expect(sound.start).toBe(picture.start - 6)
    expect(sound.inPoint).toBe(0)
    expect(sound.duration).toBe(picture.duration + 6)
    // On a dialogue lane, so the music still ducks for it.
    expect(a.project.tracks.find((t) => t.id === sound.trackId)!.dialogue).toBe(true)
    const cleared = clearDirector(a.project)
    expect(cleared.clips.filter((x) => x.assetId === 'clip')).toEqual([])
  })

  it('a J-cut is refused, and says why, after a shot with sound of its own or without the footage to lead with', () => {
    const words = [{ index: 0, text: 'Yes.', startMs: 300, endMs: 700, confidence: 1 }]
    const talking = (id: string) => ({ assetId: id, language: 'en', model: 'm', durationMs: 4000, words, segments: segmentIntoSentences(words) })
    // Two speaking clips in a row: the second would talk over the first.
    const base = project()
    const p = { ...base, assets: [...base.assets.slice(0, 4), asset('clip2', 'video'), ...base.assets.slice(4)], transcripts: { clip: talking('clip'), clip2: talking('clip2') } }
    const m = menu(p)
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02', { weight: 'hold' }), shot('slot_04', { weight: 'quick' }), shot('slot_05', { weight: 'quick' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), { ...m, heroCandidates: ['slot_02'] }))
    const c = composeAd(v.plan, v.recipe, m, grid)
    const a = applyRecipe(p, c, m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    expect(a.problems.map((x) => x.message).join(' | ')).toMatch(/cuts in with its sound — the shot before it has sound of its own/)
    // A clip used to its last frame has nothing to lead with.
    const short = { ...base, assets: base.assets.map((x) => (x.id === 'clip' ? { ...x, durationFrames: 40 } : x)), transcripts: { clip: talking('clip') } }
    const ms = menu(short)
    const vs = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02', { weight: 'hold' }), shot('slot_04', { weight: 'hold' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), ms))
    const as = applyRecipe(short, composeAd(vs.plan, vs.recipe, ms, grid), ms, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    expect(as.problems.map((x) => x.message).join(' | ')).toMatch(/no footage to lead with/)
    expect(as.project.clips.find((x) => x.assetId === 'clip')!.audioDetached).toBeUndefined()
    // The sound's lane is free where the clip is, but not in the fifth of a second before it: a plain cut.
    const q = { ...base, transcripts: { clip: talking('clip') } }
    const mq = menu(q)
    const vq = ok(validateSpine2(plan([shot('slot_01', { role: 'hook' }), shot('slot_02', { weight: 'hold' }), shot('slot_04', { weight: 'quick' })], { recipe: 'fashion', style: 'clean', animation: 'fade' }), mq))
    const cq = composeAd(vq.plan, vq.recipe, mq, grid)
    const cutAt = cq.layout.shots.find((x) => x.slotId === 'slot_04')!.startFrame
    const blocker = { id: 'vo', assetId: 'song', trackId: 'a2', start: cutAt - 30, duration: 30, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }
    const busy = { ...q, tracks: q.tracks.map((t) => (t.id === 'a2' ? { ...t, dialogue: true } : t)), clips: [...q.clips, blocker] }
    const aq = applyRecipe(busy, cq, mq, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    expect(aq.problems.map((x) => x.message).join(' | ')).toMatch(/no free lane for it to lead/)
    expect(aq.project.clips.find((x) => x.assetId === 'clip')!.audioDetached).toBeUndefined()
  })

  it('a slow hero clip plays at half speed and still fits its footage', () => {
    const p = project()
    const m = { ...menu(p), heroCandidates: ['slot_04'] }
    const v = ok(validateSpine2(plan([shot('slot_01'), shot('slot_04', { speed: 'slow', weight: 'hold' }), shot('slot_05')], { hero: 'slot_04', recipe: 'fashion', style: 'clean', animation: 'fade' }), m))
    const c = composeAd(v.plan, v.recipe, m, grid)
    const a = applyRecipe(p, c, m, { fps, videoTrackId: 'v1', brief, model: 'm', catalogue: [], newId: (x) => `${x}-${Math.random()}` })
    const clip = a.project.clips.find((x) => x.assetId === 'clip')!
    expect(clip.speed).toBe(0.5)
    expect(clip.duration * 0.5).toBeLessThanOrEqual(120)
  })
})

describe('compose', () => {
  it('counts graphemes, not code points — a Telugu headline is as long as it looks', () => {
    expect(graphemes('పెళ్లి కూతురు సిద్ధం')).toBeLessThan(Array.from('పెళ్లి కూతురు సిద్ధం').length)
    expect(graphemes('Glow')).toBe(4)
  })

  it('drops a headline too long for its card, without touching the plan it was given', () => {
    const grid = rhythmGrid(song(160, 10), { fps, seconds: 10, tempo: 160 })
    const v = ok(validateSpine2(plan([shot('slot_01', { role: 'hook', headline: 'An extremely long opening line for one quick shot' }), shot('slot_02', { weight: 'hold' })], { recipe: 'energy', style: 'pop' as never, animation: 'pop' }), menu()))
    const before = JSON.stringify(v.plan)
    const c = composeAd(v.plan, v.recipe, menu(), grid)
    expect(c.plan.shots[0].headline).toBe('')
    expect(c.problems.map((x) => x.message).join(' ')).toMatch(/too long to read/)
    expect(JSON.stringify(v.plan)).toBe(before)
  })
})

describe('the decision', () => {
  it('records the plan, the recipe, the layout and the events for C3 and C4', () => {
    const grid = rhythmGrid(song(100, 20), { fps, seconds: 20, tempo: 100 })
    const v = ok(validateSpine2(baselineSpine2(brief, menu(), ENERGY), { ...menu(), fallback: ENERGY }))
    const c = composeAd(v.plan, v.recipe, menu(), grid)
    const d = decisionFor2(c, { id: 'm', runtime: 'baseline' }, { id: 'd1', now: new Date('2026-09-23T00:00:00Z') })
    expect(d.pass).toBe('spine@2')
    const op = d.ops[0] as { recipe: string; events: { moments: unknown[]; sounds: unknown[] } }
    expect(op.recipe).toBe('energy')
    expect(Array.isArray(op.events.moments)).toBe(true)
    expect(Array.isArray(op.events.sounds)).toBe(true)
  })

  it('a wedding brief with no model is a wedding', () => {
    const b = baselineSpine2({ ...brief, tone: 'calm', product: 'Priya & Arjun wedding' }, { ...menu(), fallback: WEDDING_HIGHLIGHT })
    expect(b.recipe).toBe('wedding-highlight')
    expect(b.shots[0].role).toBe('hook')
    expect(b.shots.at(-1)!.role).toBe('cta')
  })
})

/*
 * Fine-tuning Round 7, item 6: the standard cut takes at most MAX_SEGMENTS
 * pictures spread evenly over the set, the first and the last always among
 * them, in order; never only the first twelve of thirty. Twelve or fewer are
 * cast exactly as before (all of them, in order).
 */
describe('the standard cut over more pictures than an ad holds', () => {
  const many = (n: number): Menu2 => {
    const p: Project = { ...project(), assets: Array.from({ length: n }, (_, i) => asset(`m${i + 1}`)), clips: [] }
    return { ...menu(p), heroCandidates: [] }
  }
  const picked = (n: number): number[] => baselineSpine2(brief, many(n)).shots.map((s) => Number(s.slot.slice(5)))

  it('twelve or fewer: exactly what it picked before, every picture in order', () => {
    for (const n of [1, 2, 5, 11, 12]) {
      const m = many(n)
      expect(baselineSpine2(brief, m).shots.map((s) => s.slot), String(n)).toEqual(m.slots.slice(0, MAX_SEGMENTS).map((s) => s.id))
      expect(spreadSlots(m.slots, MAX_SEGMENTS)).toEqual(m.slots)
    }
  })

  it('thirteen, twenty and thirty: twelve, spread, the first and the last among them', () => {
    expect(picked(13)).toEqual([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13])
    expect(picked(20)).toEqual([1, 3, 4, 6, 8, 10, 11, 13, 15, 17, 18, 20])
    expect(picked(30)).toEqual([1, 4, 6, 9, 12, 14, 17, 19, 22, 25, 27, 30])
    for (const n of [13, 20, 30, 100]) {
      const at = picked(n)
      expect(at, String(n)).toHaveLength(MAX_SEGMENTS)
      expect(at[0]).toBe(1)
      expect(at[at.length - 1]).toBe(n)
      expect(new Set(at).size).toBe(at.length)
      expect([...at].sort((a, b) => a - b)).toEqual(at)
    }
  })

  it('the hero is still one of the pictures cast', () => {
    const m = { ...many(30), heroCandidates: ['slot_02', 'slot_04'] }
    const b = baselineSpine2(brief, m)
    expect(b.hero).toBe('slot_04')
    expect(b.shots.map((s) => s.slot)).toContain('slot_04')
  })
})
