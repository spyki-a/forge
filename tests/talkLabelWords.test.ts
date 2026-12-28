import { expect, it } from 'vitest'
import { designOf } from '@shared/posters/layouts'
import { clipEnd, type Clip } from '@shared/timeline'
import { builtTalk, filmed } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * A label's words stand on cards as large as themselves, over the live video
 * (R104). The big word came to its card at more than its size and faded in
 * there: first a card with nothing on it, then letters that hung over its edges.
 */
const talks = Object.values(TALKS).map((text) => builtTalk(filmed('', text)))
const parts = (live: boolean): Clip[][] =>
  talks.flatMap((p) => [...new Set(p.clips.flatMap((c) => (c.poster && !!designOf(c.poster.design)?.layout.live === live ? [c.poster.line] : [])))].map((line) => p.clips.filter((c) => c.poster?.line === line)))

it('every word of a label is there whole from the frame its card is, and goes with it', () => {
  expect(parts(true).length).toBeGreaterThan(5)
  for (const clips of parts(true)) {
    const cards = clips.filter((c) => c.solid)
    expect(clips.some((c) => c.poster!.part === 'big')).toBe(true)
    for (const c of clips.filter((one) => one.text)) {
      expect(c.text!.animationId, c.text!.content).toBeUndefined()
      expect(c.transitionIn, c.text!.content).toBeUndefined()
      expect(cards.some((card) => card.start === c.start && clipEnd(card) === clipEnd(c) && card.transitionIn === undefined), c.text!.content).toBe(true)
    }
  }
})

it('on a poster, whose ground is there before them, the big words shrink onto their place and the others rise as they did', () => {
  const come = parts(false).flatMap((clips) => clips.flatMap((c) => (c.text?.animationId ? [`${c.poster!.part} ${c.text.animationId}`] : [])))
  expect(new Set(come)).toEqual(new Set(['big zoom-out', 'tail rise']))
})
