import type { Problem } from './conforms'
import type { Measure } from './gate'
import { headlineCapacity } from './validate'
import { layout, NO_END_CARD_NOTE, type Grid, type Layout, type ShotIntent } from './rhythm'
import type { Recipe } from './recipes'
import type { Menu2, SpinePlan2 } from './schema2'
import { headlineKey } from './validate2'
import { rampRate } from '../render/speed'

/**
 * A validated `spine@2` plan, timed: the plan's intentions handed to the
 * rhythm engine, and the headlines checked against how long each card is
 * really on screen (docs/PLAN.md §5.3).
 */

export interface Composed {
  plan: SpinePlan2
  recipe: Recipe
  layout: Layout
  problems: Problem[]
  /** The ad's one intensity, once coherence has set it (coherence.ts); the recipe's own before. */
  intensity?: number
}

/**
 * How many characters a reader sees — grapheme clusters, not code points.
 *
 * Measured in C0 (eval/findings.md): a Telugu or Devanagari vowel sign or
 * virama is a code point of its own, so "పెళ్లి కూతురు సిద్ధం" counted 20
 * where a reader sees about 12, and was dropped as too long to read.
 */
export function graphemes(text: string): number {
  const Segmenter = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment: (t: string) => Iterable<unknown> } }).Segmenter
  if (!Segmenter) return Array.from(text).length
  let n = 0
  for (const _ of new Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) n++
  return n
}

/** The note when a call to action too long for its card is replaced by the brief's own (docs/BETA.md R3). */
export const CTA_REPLACED_NOTE = "The call to action was too long for its card, so it shows the brief's own."

/**
 * NO_END_CARD_NOTE for a brief whose Call to action was left empty: the last
 * shot carries none then (validate2.ts clears that shot's line), so the note
 * says what is true of it.
 */
export const NO_END_CARD_NO_CTA_NOTE = 'the song is too short for an end card — the ad ends on its last shot'

export const SLOW_SPEED = 0.5
/**
 * The Director's ramp: normal speed easing to 0.4× across the shot — the
 * action slows as it lands. One `setpts` (render/speed.ts); the clip plays
 * its footage over 1.53 times its length.
 */
export const DIRECTOR_RAMP = { from: 1, to: 0.4 } as const

/** A clip's footage on the timeline at a speed: slow motion and a ramp stretch it; whole frames. */
function footageAt(frames: number | null, speed: SpinePlan2['shots'][number]['speed']): number | null {
  if (frames === null) return null
  if (speed === 'slow') return Math.floor(frames / SLOW_SPEED)
  if (speed === 'ramp') return Math.floor(frames / rampRate(DIRECTOR_RAMP.from, DIRECTOR_RAMP.to) + 1e-9)
  return frames
}

export function composeAd(
  plan: SpinePlan2,
  recipe: Recipe,
  menu: Menu2,
  grid: Grid,
  extras: {
    measures?: Record<string, Measure>
    subjects?: ReadonlySet<string>
    installed?: ReadonlySet<string>
    /** The brief's call to action (run.ts `briefFor`): a CTA card too long to read shows this instead, when it fits. */
    cta?: string
  } = {}
): Composed {
  const problems: Problem[] = []
  const slotById = new Map(menu.slots.map((s) => [s.id, s]))
  /** The brief left its Call to action empty (run.ts `briefFor`): there is none. A caller that passes none says nothing either way. */
  const noCta = typeof extras.cta === 'string' && extras.cta.trim() === ''

  const intents: ShotIntent[] = plan.shots.map((shot) => {
    const slot = slotById.get(shot.slot)!
    const measure = extras.measures?.[slot.assetId]
    const face = Boolean(slot.look && slot.look.people !== 'none' && (slot.look.shot === 'close' || slot.look.shot === 'medium'))
    return {
      slotId: slot.id,
      kind: slot.kind,
      footageFrames: footageAt(slot.frames, shot.speed),
      weight: shot.weight,
      face,
      hero: shot.slot === plan.hero,
      headline: shot.headline,
      // Its line was cleared for having no call to action; the picture still closes the ad.
      ...(noCta && shot.role === 'cta' ? { keep: true } : {}),
      ...(measure ? { sharpness: measure.sharpness, luma: measure.luma } : {}),
      hasSubject: extras.subjects?.has(slot.assetId) ?? false
    }
  })

  const timed = layout(recipe, grid, intents, { installed: extras.installed })
  for (const d of timed.dropped) problems.push({ path: '$.shots', message: `${d.slotId} left out — ${d.why}` })
  for (const n of timed.notes) problems.push({ path: '$.layout', message: noCta && n === NO_END_CARD_NOTE ? NO_END_CARD_NO_CTA_NOTE : n })

  // The plan as it was laid out: without the dropped shots.
  // Copies: a headline dropped below must not reach back into the caller's plan.
  const kept = new Set(timed.shots.map((s) => s.slotId))
  const shots = plan.shots.filter((s) => kept.has(s.slot)).map((s) => ({ ...s }))

  // Headlines: readable in the time the card is on screen, or not there.
  const fits = (card: (typeof timed.cards)[number]): boolean =>
    graphemes(shots[card.shot].headline) <= headlineCapacity((card.endFrame - card.startFrame) / grid.fps)
  /*
   * The lines that will be on screen as they stand: a card the layout kept,
   * whose line fits it. A line whose card the recipe's card count dropped, or
   * that is too long for its own card, shows nowhere, so it cannot stand in
   * the way of the brief's call to action below.
   */
  const onScreen = new Set(timed.cards.filter(fits).map((card) => card.shot))
  const cards = timed.cards.filter((card) => {
    // The kept shots and the layout's shots are the same list, in the same order.
    const shot = shots[card.shot]
    const seconds = (card.endFrame - card.startFrame) / grid.fps
    const capacity = headlineCapacity(seconds)
    const length = graphemes(shot.headline)
    if (length <= capacity) return true
    /*
     * A call to action too long for its card is replaced by the brief's own
     * (R3) — when that fits, is not the same text, and is not already another
     * card's line (two long CTA cards would otherwise both say it). The card
     * keeps its time: rhythm sized it for the longer line.
     */
    const cta = extras.cta?.trim() ?? ''
    const others = new Set(shots.filter((s, i) => s !== shot && s.headline && onScreen.has(i)).map((s) => headlineKey(s.headline)))
    if (shot.role === 'cta' && cta && cta !== shot.headline && graphemes(cta) <= capacity && !others.has(headlineKey(cta))) {
      shot.headline = cta
      shot.punch_word = ''
      // Now on screen: a second long call to action does not say it again.
      onScreen.add(card.shot)
      problems.push({ path: '$', message: CTA_REPLACED_NOTE })
      return true
    }
    problems.push({ path: `$.shots.${shot.slot}.headline`, message: `"${shot.headline}" is ${length} characters — too long to read in ${seconds.toFixed(1)}s (${capacity} fit) — card dropped` })
    shot.headline = ''
    shot.punch_word = ''
    return false
  })

  return { plan: { ...plan, shots }, recipe, layout: { ...timed, cards }, problems }
}
