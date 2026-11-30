import { describe, expect, it } from 'vitest'
import { bestClips, bestClipsRequest, MODEL_NO_ROOM_NOTE, MODEL_UNUSABLE_NOTE } from '@shared/bestclips/run'
import { bestClipsAskOver, modelReady } from '@shared/bestclips/session'
import { candidatesFor } from '@shared/bestclips/signals'
import {
  BEST_CLIPS_CHECK_CASES,
  BEST_CLIPS_STUB_CASES,
  caseFailures,
  CLIP_IT_CASE_NAMES,
  STUB_READY,
  seenOf,
  stubComplete,
  stubCount,
  stubIds,
  stubTalk,
  STUB_SECRET_KEY,
  STUB_SECRET_URL,
  type StubCalls
} from '../../src/renderer/src/harness/bestClipsStub'

/*
 * The harness's Best clips cases (docs/CLIPS.md §7.7's cards half), run here
 * through `bestClips` itself with the harness's model stub: every case the
 * page's check (harness/bestClipsCheck.ts) drives through the store and the
 * panel must already hold on the result, so a failure on the page is the
 * page's (the store, the panel), never a case that could not have passed.
 */

describe('the harness model stub', () => {
  it('reads the ids from the schema enum (best first) and the count from minItems', () => {
    const t = stubTalk()
    const c = candidatesFor(t, 60_000, null)
    const request = bestClipsRequest(c.candidates, 'en')
    expect(stubIds(request)).toEqual(c.candidates.map((x) => x.id))
    expect(stubCount(request)).toBe(3)
    const two = bestClipsRequest(c.candidates.slice(0, 2), 'en')
    expect(stubCount(two)).toBe(2)
  })

  it('a stub cut off is asked twice (the retry with more room) and gives the ran-out-of-room note, not could-not-be-used', async () => {
    const k = BEST_CLIPS_STUB_CASES.find((x) => x.model === 'cut-off')!
    const link = k.link()
    const calls: StubCalls = { n: 0 }
    const result = await bestClips(link.transcript, { heatmap: link.heatmap, language: link.language }, link.targetMs, bestClipsAskOver(stubComplete('cut-off', link, calls)))
    expect(calls.n).toBe(2)
    expect(result.fallback).toBe('no-room')
    expect(result.modelNote).toBe(MODEL_NO_ROOM_NOTE)
    expect(result.modelNote).not.toBe(MODEL_UNUSABLE_NOTE)
  })

  it('a stub that throws carries an address and a key; bestClips keeps neither', async () => {
    const k = BEST_CLIPS_STUB_CASES.find((x) => x.model === 'throws')!
    const link = k.link()
    const calls: StubCalls = { n: 0 }
    const result = await bestClips(link.transcript, { heatmap: link.heatmap, language: link.language }, link.targetMs, bestClipsAskOver(stubComplete('throws', link, calls)))
    expect(calls.n).toBe(1)
    const all = JSON.stringify(result)
    expect(all).not.toContain(STUB_SECRET_URL)
    expect(all).not.toContain(STUB_SECRET_KEY)
  })
})

describe('every harness case holds on bestClips’ own result', () => {
  for (const k of BEST_CLIPS_STUB_CASES) {
    it(k.name, async () => {
      const link = k.link()
      const ask = k.model === null ? undefined : bestClipsAskOver(stubComplete(k.model, link))
      const run = () => bestClips(link.transcript, { heatmap: link.heatmap, language: link.language }, link.targetMs, ask, { timeoutMs: k.model === 'never' ? 50 : 5_000 })
      const result = await run()
      const seen = seenOf(result)
      expect(caseFailures(k, seen, result.candidates, link.transcript)).toEqual([])
      if (k.twice) expect(seenOf(await run()).cards.map((x) => x.windowId)).toEqual(seen.cards.map((x) => x.windowId))
    })
  }
})

describe('what the page check runs', () => {
  it('is 30 card cases and at least 15 Clip it and row cases (45 since lane 4, piece 1): the number the session reads is their sum', () => {
    // Pinned here, not derived on the page from the same arrays (emptied arrays would read { ok: true, cases: [] } there).
    // The model-ask fix (2026-11-30) added one: an answer cut off twice, the ran-out-of-room note.
    expect(BEST_CLIPS_STUB_CASES).toHaveLength(30)
    // Lane 2 added two: the row's Size pressed through to Clip it, and its How many through to the request and the cards.
    // Lane 3 added three: the row's Captions (Smart 2, Custom, and an existing edit left alone) pressed through to step 4.
    // Lane 4, piece 1, added three: the row's Music chosen and laid, laid again by a second card, refused and Off.
    // A floor and the lane's cases by name, not an exact count: a later piece adds its cases without breaking this, and an
    // emptied or shortened list still fails.
    expect(CLIP_IT_CASE_NAMES.length).toBeGreaterThanOrEqual(15)
    for (const name of CLIP_IT_CASE_NAMES.slice(12, 15)) expect(name.startsWith('Music: ')).toBe(true)
    // The earlier lanes' twelve stay first and in their order (a later lane adds after them, never in among them).
    const earlier = [
      'Clip it on an empty timeline',
      'landed without the AI helper',
      'landed with the AI helper',
      'the AI helper there, the face finder not on disk',
      'a 16:9 edit on the timeline',
      'unsaved work',
      'M0’s Clip download',
      'Size 1:1 chosen in the row',
      'How many chosen as a person does',
      'Captions Smart 2 chosen in the row',
      'Captions Custom with a larger size',
      'Captions Smart 3 chosen'
    ]
    earlier.forEach((start, i) => expect(CLIP_IT_CASE_NAMES[i].startsWith(start), `${i}: ${CLIP_IT_CASE_NAMES[i]}`).toBe(true))
    expect(BEST_CLIPS_CHECK_CASES).toBe(BEST_CLIPS_STUB_CASES.length + CLIP_IT_CASE_NAMES.length)
    expect(new Set([...BEST_CLIPS_STUB_CASES.map((k) => k.name), ...CLIP_IT_CASE_NAMES]).size).toBe(BEST_CLIPS_CHECK_CASES)
  })

  it('the stub’s status is a ready model whatever the director setting is', () => {
    for (const choice of ['auto', 'ollama', 'openai'] as const) expect(modelReady(STUB_READY, choice), choice).toBe(true)
  })
})
