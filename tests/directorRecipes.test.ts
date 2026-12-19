import { describe, expect, it } from 'vitest'
import { DRAWABLE_MOMENTS, ENERGY, FASHION, FIRST_RECIPES, RECIPES, TRAILER, WEDDING_HIGHLIGHT, looksLikeWedding, recipeById, recipeForTone } from '@shared/director/recipes'
import { MIN_SHOT_SECONDS } from '@shared/director/rhythm'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { TEXT_ANIMATIONS } from '@shared/render/textAnimation'
import { LOOKS } from '@shared/render/looks'
import { TRANSITIONS } from '@shared/transitions/registry'
import { TONES } from '@shared/director/schema'
import { expectedRecipe, fallbackRecipe, gridsFor, menu2For } from '@shared/director/run'

/**
 * The directing recipes (docs/PLAN.md §5.1) against the registries they name.
 * A recipe naming a style, look or family that does not exist would fail at
 * the moment a user's ad needed it; here it fails the suite instead.
 */

const MOVES = ['in', 'out', 'inLeft', 'inRight', 'inUp', 'inDown', 'outLeft', 'outRight', 'panLeft', 'panRight', 'panUp', 'panDown', 'hold']
const FAMILIES = new Set(TRANSITIONS.map((t) => t.family).concat(['whip', 'glitch', 'light', 'wipe', 'film']))

describe.each(RECIPES.map((r) => [r.id, r] as const))('recipe %s', (_id, recipe) => {
  it('names only styles, animations and a look that exist', () => {
    const styles = new Set(TEXT_STYLES.map((s) => s.id))
    const animations = new Set(TEXT_ANIMATIONS.map((a) => a.id))
    for (const s of recipe.type.styles) expect(styles.has(s), s).toBe(true)
    for (const a of recipe.type.animations) expect(animations.has(a), a).toBe(true)
    if (recipe.look !== 'none') expect(LOOKS.map((l) => l.id)).toContain(recipe.look)
    expect(recipe.type.styles.length).toBeGreaterThan(0)
    expect(recipe.type.animations.length).toBeGreaterThan(0)
  })

  it('names only transition families and moves that exist', () => {
    for (const f of recipe.transitions.families) expect(FAMILIES.has(f), f).toBe(true)
    for (const m of recipe.moves.stills) expect(MOVES, m).toContain(m)
    expect(recipe.transitions.stillsShare).toBeGreaterThan(0)
    expect(recipe.transitions.stillsShare).toBeLessThanOrEqual(0.6)
  })

  it('places only moments C4 draws, within its budget', () => {
    for (const k of recipe.moments.kinds) expect(DRAWABLE_MOMENTS, k).toContain(k)
    expect(recipe.moments.kinds.length).toBeGreaterThanOrEqual(recipe.moments.budget)
    expect(recipe.moments.budget).toBeLessThanOrEqual(3)
    expect(recipe.treatments.kinds.length).toBeGreaterThanOrEqual(recipe.treatments.budget)
  })

  it('paces in seconds, never under its own shortest shot, over the whole body', () => {
    expect(recipe.shortestSeconds).toBeGreaterThanOrEqual(MIN_SHOT_SECONDS)
    for (let p = 0; p <= 1.0001; p += 0.05) {
      const seconds = recipe.pacing(p)
      expect(Number.isFinite(seconds)).toBe(true)
      expect(seconds, `p = ${p.toFixed(2)}`).toBeGreaterThanOrEqual(recipe.shortestSeconds)
      expect(seconds).toBeLessThanOrEqual(8)
    }
    // Out of range is clamped, never NaN or negative.
    expect(recipe.pacing(-1)).toBeGreaterThan(0)
    expect(recipe.pacing(2)).toBeGreaterThan(0)
  })

  it('reserves an ending that fits inside ten seconds of music at its own tempo', () => {
    const beat = 60 / recipe.tempo
    const ending = recipe.ending.blackBeats * beat + recipe.ending.endCardSeconds
    expect(recipe.ending.endCardSeconds).toBeGreaterThanOrEqual(1.5)
    expect(ending).toBeLessThan(10 * 0.5)
  })

  it('holds the hero longest, and a wedding hero for six seconds', () => {
    expect(recipe.hold.hero).toBeGreaterThanOrEqual(recipe.hold.faces)
    expect(recipe.hold.hero).toBeGreaterThan(1)
    if (recipe.id === 'wedding-highlight') expect(recipe.hold.heroMinSeconds).toBe(6)
    expect(recipe.intensity).toBeGreaterThanOrEqual(0)
    expect(recipe.intensity).toBeLessThanOrEqual(1)
  })
})

describe('the numbers the ad research set (docs/research/ad-references-2026-09-25.md)', () => {
  it('Energy and Trailer never design a shot under 0.85 s, and at 124 BPM their floor is two beats — never a shot every beat', () => {
    const beat = 60 / 124
    for (const recipe of [ENERGY, TRAILER]) {
      for (let p = 0; p <= 1.0001; p += 0.05) expect(recipe.pacing(p), `${recipe.id} at ${p.toFixed(2)}`).toBeGreaterThanOrEqual(0.85)
      expect(Math.ceil(recipe.shortestSeconds / beat - 1e-9), recipe.id).toBeGreaterThanOrEqual(2)
    }
  })

  it('Energy still accelerates: its first shot more than twice its last', () => {
    expect(ENERGY.pacing(0) / ENERGY.pacing(1)).toBeGreaterThan(2)
    for (let p = 0.05; p <= 1.0001; p += 0.05) expect(ENERGY.pacing(p)).toBeLessThan(ENERGY.pacing(p - 0.05))
  })

  it('Fashion holds 4.5 to 7 seconds, longest in the middle, and may stretch to twice its design', () => {
    expect(FASHION.pacing(0)).toBeCloseTo(4.5, 6)
    expect(FASHION.pacing(0.5)).toBeCloseTo(7, 6)
    expect(FASHION.pacing(1)).toBeCloseTo(4.5, 6)
    expect(FASHION.maxStretch).toBe(2)
    expect(FASHION.shortestSeconds).toBeGreaterThanOrEqual(3)
  })

  it('a wedding is a sixty-second teaser; the other recipes default to thirty', () => {
    expect(WEDDING_HIGHLIGHT.defaultSeconds).toBe(60)
    for (const r of RECIPES.filter((x) => x.id !== 'wedding-highlight')) expect(r.defaultSeconds, r.id).toBe(30)
  })
})

describe('choosing a recipe without a model', () => {
  it('every tone has one', () => {
    for (const tone of TONES) expect(recipeForTone(tone, { briefText: '', peopleInSet: false })).toBeTruthy()
  })

  it('a calm or premium brief that says wedding is a wedding, in any of the niche’s words', () => {
    expect(recipeForTone('calm', { briefText: 'Priya & Arjun — the wedding film', peopleInSet: false }).id).toBe('wedding-highlight')
    expect(recipeForTone('premium', { briefText: 'Sravani & Karthik pelli video', peopleInSet: false }).id).toBe('wedding-highlight')
    expect(recipeForTone('calm', { briefText: 'Noir 9 perfume', peopleInSet: false }).id).toBe('fashion')
    expect(recipeForTone('calm', { briefText: 'a family day', peopleInSet: true }).id).toBe('wedding-highlight')
    expect(recipeForTone('premium', { briefText: 'Aura serum', peopleInSet: true }).id).toBe('product-reveal')
    expect(recipeForTone('urgent', { briefText: 'wedding sale', peopleInSet: true }).id).toBe('energy')
  })

  it('matches whole words, not letters inside other words', () => {
    expect(looksLikeWedding('the bridegroom arrives')).toBe(false)
    expect(looksLikeWedding('Mehendi night')).toBe(true)
    expect(looksLikeWedding('Groomed dogs')).toBe(false)
  })

  it('the first two to build are the wedding and the product reveal', () => {
    expect(FIRST_RECIPES.map((id) => recipeById(id)!.name)).toEqual(['Wedding highlight', 'Product reveal'])
    expect(recipeById('nope')).toBeNull()
  })
})

/*
 * With no model, the brief's own words come before the tone (docs/BETA.md R2
 * item 4). The panel's tone starts at "energetic", so a wedding brief left
 * there got Energy. Every tone but urgent, which no one leaves by default.
 */
describe('without a model, the brief’s words come before the tone', () => {
  it('the default tone: a wedding, a product, a fashion piece each get their own recipe', () => {
    const on = (briefText: string): string => recipeForTone('energetic', { briefText, peopleInSet: false }).id
    expect(on('Priya & Arjun wedding teaser')).toBe('wedding-highlight')
    expect(on('Aura serum launch')).toBe('product-reveal')
    expect(on('Noir 9 perfume, autumn collection')).toBe('fashion')
    // No such words: the tone, as before.
    expect(on('')).toBe('energy')
    expect(on('Stride running club')).toBe('energy')
  })

  it('the words win over every tone but urgent', () => {
    for (const tone of ['energetic', 'playful', 'premium', 'calm'] as const) {
      expect(recipeForTone(tone, { briefText: 'our wedding film', peopleInSet: false }).id, tone).toBe('wedding-highlight')
      expect(recipeForTone(tone, { briefText: 'the new serum', peopleInSet: true }).id, tone).toBe('product-reveal')
      expect(recipeForTone(tone, { briefText: 'the lookbook', peopleInSet: false }).id, tone).toBe('fashion')
    }
    // A sale is Energy's job, whatever it sells.
    expect(recipeForTone('urgent', { briefText: 'perfume sale', peopleInSet: false }).id).toBe('energy')
  })

  it('a wedding before a product: "bridal cream" is a wedding', () => {
    expect(recipeForTone('energetic', { briefText: 'bride and the cream', peopleInSet: false }).id).toBe('wedding-highlight')
    expect(recipeForTone('energetic', { briefText: 'perfume launch', peopleInSet: false }).id).toBe('product-reveal')
  })

  it('a colour is not a product: "cream and gold", "bottle green" with a collection are fashion', () => {
    expect(recipeForTone('energetic', { briefText: 'cream and gold lehenga collection', peopleInSet: false }).id).toBe('fashion')
    expect(recipeForTone('energetic', { briefText: 'bottle green saree collection', peopleInSet: false }).id).toBe('fashion')
    // Both kinds of word in one brief: the product list is read first, by design.
    expect(recipeForTone('energetic', { briefText: 'serum launch, autumn collection', peopleInSet: false }).id).toBe('product-reveal')
  })

  it('whole words: "productive" and "launcher" are not a product', () => {
    expect(recipeForTone('energetic', { briefText: 'a productive launcher', peopleInSet: false }).id).toBe('energy')
  })

  it('the panel’s expected recipe (its length) reads the same words, from any field', () => {
    const draft = { product: 'Priya & Arjun', benefit: '', audience: '', cta: '', tone: 'energetic' as const }
    expect(expectedRecipe({ ...draft, benefit: 'our wedding' }, null).id).toBe('wedding-highlight')
    expect(expectedRecipe({ ...draft, benefit: 'our wedding' }, null).defaultSeconds).toBe(60)
    expect(expectedRecipe({ ...draft, product: 'Aura serum' }, null).id).toBe('product-reveal')
    // A pinned recipe is still the one.
    expect(expectedRecipe({ ...draft, benefit: 'our wedding' }, ENERGY).id).toBe('energy')
  })

  it('"weds" is a wedding word, whatever the tone but urgent (Round 7, item 5)', () => {
    expect(recipeForTone('energetic', { briefText: 'Priya weds Arjun', peopleInSet: false })).toBe(WEDDING_HIGHLIGHT)
    expect(recipeForTone('calm', { briefText: 'Priya weds Arjun', peopleInSet: false })).toBe(WEDDING_HIGHLIGHT)
    expect(recipeForTone('urgent', { briefText: 'Priya weds Arjun', peopleInSet: false })).toBe(ENERGY)
    expect(looksLikeWedding('Priya Weds Arjun')).toBe(true)
    // Whole words only.
    expect(looksLikeWedding('Wednesday sale')).toBe(false)
  })
})

/*
 * Round 7, item 5: Direct's own standard cut (menu2For's fallback) and the
 * panel's "Auto: <recipe>" line come from ONE function, fallbackRecipe.
 */
describe('one function for the recipe without a model', () => {
  it('menu2For’s fallback is fallbackRecipe’s, people seen or not, for every tone', async () => {
    const { buildSlots } = await import('@shared/director/menu')
    const { emptyProject } = await import('@shared/timeline')
    const p = emptyProject()
    const photos = ['a', 'b'].map((id) => ({ id, path: `/m/${id}.jpg`, name: `${id}.jpg`, kind: 'image' as const, durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 1 }))
    const withPhotos = { ...p, assets: photos }
    const grids = gridsFor(withPhotos, null, null, 15)
    const look = (people: 'none' | 'two') => ({ people, shot: 'medium' as const, mood: 'warm' as const, product_visible: 'no' as const, hero: 'usable' as const, words: '' })
    for (const tone of TONES) {
      for (const [product, benefit] of [['Priya and Arjun', 'our wedding'], ['Priya weds Arjun', ''], ['Glow', 'serum launch'], ['', ''], ['Noir 9', 'the autumn collection']]) {
        for (const people of ['none', 'two'] as const) {
          const slots = buildSlots(withPhotos).map((s) => ({ ...s, look: look(people) }))
          // Every field the words are read from, not the product alone.
          const brief = { product, benefit, audience: '', tone, cta: '', seconds: 15, language: 'English' }
          const menu = menu2For(withPhotos, { slots, heroCandidates: [] }, grids, brief)
          expect(menu.fallback, `${tone} ${product} ${people}`).toBe(fallbackRecipe(brief, people !== 'none', null))
        }
      }
    }
  })
})
