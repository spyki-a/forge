import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { ObjectSchema } from '@shared/director/conforms'
import { THINKING_EXTRA_TOKENS } from '@shared/director/ask'
import { PICKS, PICKS_LISTED, PICKS_MAX, PICKS_MIN, bestClipsSchema, picksWanted, validPicks } from '@shared/bestclips/schema'
import {
  NUM_CTX,
  PROMPT_BUDGET_TOKENS,
  bestClipsPrompt,
  maxTokensForBestClips,
  menuFits,
  menuSize,
  pickLine,
  requestTokensAtMost
} from '@shared/bestclips/prompt'
import { validateBestClips } from '@shared/bestclips/validate'
import { NO_MODEL_NOTE, bestClips, bestClipsRequest, filledNote, type BestClipsAsk } from '@shared/bestclips/run'
import { CONDENSED_MAX_CHARS, MAX_CANDIDATES, candidatesFor, signalsPicks } from '@shared/bestclips/signals'
import { shortfallNote } from '@shared/bestclips/windows'
import {
  BEST_CLIPS_CUSTOM_RANGE,
  bestClipsBelongs,
  initialBestClips,
  parsePicks,
  shownBestClips,
  withLength,
  withPicks
} from '@shared/bestclips/session'
import type { Transcript } from '@shared/transcript'
import { latin, sentencesOf, talk, transcriptOf } from './eval/bestClipsFixtures'

/*
 * How many clips Best clips finds (the clip maker's lane 2, design 4): the
 * count is part of what is asked — 1, 2, 3 (the default), 4, or a typed 1 to
 * 10 — and everything that read the fixed PICKS = 3 reads it. The default
 * gives byte for byte what PICKS = 3 gave (the existing tests of the prompt,
 * schema and results pass unchanged; the first case here holds the request
 * whole); each function is held here for 1, 4 and 10. Every transcript is
 * made up (Latin nonsense from the eval's fixtures). No model, no network.
 */

/** A long made-up talk (~25 min): MAX_CANDIDATES candidates at 1 min, room for ten picks. */
const LONG: Transcript = transcriptOf(talk(sentencesOf(400, latin, 31)), 'en')
const LONG_C = candidatesFor(LONG, 60_000, null)
const COUNTS = [1, 4, 10] as const

/** An ask that picks the first `n` ids of the request's own menu (n = its schema's minItems), titled with plain words. */
function picking(seen: { requests: { schema: ObjectSchema; maxTokens: number; user: string }[] } = { requests: [] }): BestClipsAsk {
  return async (request) => {
    seen.requests.push(request as never)
    const picks = (request.schema as ObjectSchema).properties.picks as unknown as { minItems: number; items: { properties: { id: { enum: string[] } } } }
    const ids = picks.items.properties.id.enum.slice(0, picks.minItems)
    return { answer: { value: { reasoning: 'compared', picks: ids.map((id) => ({ id, title: 'plim', why: 'It lands.' })) }, truncated: false }, model: { id: 'stub', runtime: 'openai' }, notes: [] }
  }
}

describe('the count asked for: the default is the old request, byte for byte', () => {
  it('bestClipsRequest with no count, and with 3, is the request PICKS = 3 made', () => {
    expect(PICKS).toBe(3)
    expect(LONG_C.candidates.length).toBe(MAX_CANDIDATES)
    // The menu for three is the whole prefilter: menuSize(3) is MAX_CANDIDATES.
    expect(menuSize(3)).toBe(MAX_CANDIDATES)
    expect(JSON.stringify(bestClipsRequest(LONG_C.candidates, 'en', 3))).toBe(JSON.stringify(bestClipsRequest(LONG_C.candidates, 'en')))
    const r = bestClipsRequest(LONG_C.candidates, 'en')
    expect(r.maxTokens).toBe(950)
    expect((r.schema as ObjectSchema).properties.picks).toMatchObject({ minItems: 3, maxItems: 3 })
    expect(r.user.split('\n')).toContain('Pick the 3 candidates a viewer would most want to watch on their own, each a different id.')

    // The request at e104ef4 (before the count existed), as a digest: computed there from these very fixtures with
    // that tree's own bestClipsRequest, and the same here, so a change common to the default and to an explicit 3
    // is caught too.
    expect(createHash('sha256').update(JSON.stringify(r)).digest('hex')).toBe('101db8995a034f618e4bb995a1a88dec9d69d0442c75e8ebb2f5641b3506f357')
  })
})

describe('validPicks and the listed counts', () => {
  it('takes a whole number from 1 to 10 only; the list is 1, 2, 3, 4', () => {
    expect([PICKS_MIN, PICKS_MAX]).toEqual([1, 10])
    expect(PICKS_LISTED).toEqual([1, 2, 3, 4])
    expect([1, 3, 4, 7, 10].every(validPicks)).toBe(true)
    // MUTATION (validPicks without its upper bound): fails this toEqual (11 taken).
    expect([0, 11, -1, 2.5, Number.NaN, Infinity].map((n) => validPicks(n))).toEqual([false, false, false, false, false, false])
  })
})

describe('picksWanted for 1, 4 and 10', () => {
  it('asks for the count, or every candidate when fewer', () => {
    // MUTATION (picksWanted ignores its count, back to PICKS): fails "toEqual([1, 4, 10])".
    expect(COUNTS.map((n) => picksWanted(24, n))).toEqual([1, 4, 10])
    expect(COUNTS.map((n) => picksWanted(2, n))).toEqual([1, 2, 2])
    expect(COUNTS.map((n) => picksWanted(0, n))).toEqual([0, 0, 0])
  })
})

describe('bestClipsSchema for 1, 4 and 10', () => {
  it('exactly that many picks in the constrained schema; none counted in the validator’s', () => {
    const ids = LONG_C.candidates.map((c) => c.id)
    for (const n of COUNTS) {
      // MUTATION (bestClipsSchema reads picksWanted(ids.length) without the count): fails this toMatchObject for 1 and 10.
      expect(bestClipsSchema(ids, { picks: n }).properties.picks, String(n)).toMatchObject({ minItems: n, maxItems: n })
      expect(JSON.stringify(bestClipsSchema(ids, { picks: n, constrained: false })), String(n)).not.toMatch(/"minItems"|"maxItems"/u)
    }
    expect((bestClipsSchema(ids, { picks: 1 }).properties.picks as { description: string }).description).toBe('Exactly one pick')
    expect((bestClipsSchema(ids, { picks: 10 }).properties.picks as { description: string }).description).toBe('Exactly 10 picks, each a different candidate')
  })
})

describe('bestClipsPrompt for 1, 4 and 10', () => {
  it('the pick line says the count; nothing else in the prompt changes', () => {
    const three = bestClipsPrompt(LONG_C.candidates, 'en')
    for (const n of COUNTS) {
      const p = bestClipsPrompt(LONG_C.candidates, 'en', n)
      // MUTATION (bestClipsPrompt's pick line from picksWanted(candidates.length) alone): fails this toContain for 1, 4 and 10.
      expect(p.user.split('\n'), String(n)).toContain(pickLine(n))
      expect(p.system).toBe(three.system)
      expect(p.user.replace(pickLine(n), pickLine(3))).toBe(three.user)
    }
  })
})

describe('menuSize: a larger count shows the model fewer candidates, so the budget test holds for every count', () => {
  it('MAX_CANDIDATES for 1 to 3; never fewer than the count; the three rules hold for 1 to 10 at the longest rows', () => {
    expect([1, 2, 3].map((n) => menuSize(n))).toEqual([MAX_CANDIDATES, MAX_CANDIDATES, MAX_CANDIDATES])
    const sizes: number[] = []
    for (let n = PICKS_MIN; n <= PICKS_MAX; n++) {
      const m = menuSize(n)
      sizes.push(m)
      expect(m, String(n)).toBeGreaterThanOrEqual(n)
      expect(m, String(n)).toBeLessThanOrEqual(MAX_CANDIDATES)
      // The budget test's own three rules, for this count over m rows of the longest condensed text.
      const longest = Array.from({ length: m }, (_, i) => ({ id: `w${100 + i}`, condensed: 'x'.repeat(CONDENSED_MAX_CHARS) }))
      const prompt = bestClipsPrompt(longest, 'te', n)
      const total = requestTokensAtMost(prompt, n)
      // MUTATION (menuSize returns MAX_CANDIDATES whatever the count): fails here from 4 picks (the one-character-a-token rule).
      expect(total, `${n} picks over ${m}`).toBeLessThanOrEqual(PROMPT_BUDGET_TOKENS)
      expect(total + THINKING_EXTRA_TOKENS, `${n} picks over ${m}`).toBeLessThanOrEqual(NUM_CTX)
      expect(prompt.system.length + prompt.user.length + maxTokensForBestClips(n), `${n} picks over ${m}`).toBeLessThanOrEqual(NUM_CTX)
      // And it is the most that fits: one more row breaks a rule (or the menu is already whole).
      if (m < MAX_CANDIDATES) expect(menuFits(m + 1, n), `${n} picks over ${m + 1}`).toBe(false)
    }
    // Never growing as the count grows.
    for (let i = 1; i < sizes.length; i++) expect(sizes[i]).toBeLessThanOrEqual(sizes[i - 1])
    // What ten cost, by the code's own arithmetic: the answer's room and the menu (read in the report).
    expect(maxTokensForBestClips(10)).toBe(2700)
    expect(menuSize(10)).toBe(11)
  })
})

describe('bestClipsRequest and bestClips for 1, 4 and 10', () => {
  it('the request asks for the count, over a menu of menuSize(count), with the answer room for that count', async () => {
    for (const n of COUNTS) {
      const seen = { requests: [] as { schema: ObjectSchema; maxTokens: number; user: string }[] }
      const r = await bestClips(LONG, null, 60_000, picking(seen), { picks: n })
      expect(seen.requests, String(n)).toHaveLength(1)
      const asked = seen.requests[0]
      expect(asked.schema.properties.picks, String(n)).toMatchObject({ minItems: n, maxItems: n })
      // MUTATION (bestClips builds its candidates with the default menu whatever the count): fails this toBe for 4 and 10.
      expect(((asked.schema.properties.picks as unknown as { items: { properties: { id: { enum: string[] } } } }).items.properties.id.enum).length, String(n)).toBe(menuSize(n))
      // MUTATION (bestClipsRequest's maxTokens for PICKS whatever the count): fails this toBe for 1 and 4 and 10.
      expect(asked.maxTokens, String(n)).toBe(maxTokensForBestClips(n))
      expect(asked.user.split('\n'), String(n)).toContain(pickLine(n))
      // Cards: exactly the count, every one the model's, in time order, no shortfall.
      expect(r.cards, String(n)).toHaveLength(n)
      expect(r.cards.every((c) => c.scoredBy === 'model'), String(n)).toBe(true)
      expect(r.cards.map((c) => c.startMs), String(n)).toEqual([...r.cards.map((c) => c.startMs)].sort((a, b) => a - b))
      expect([r.note, r.modelNote], String(n)).toEqual([null, null])
    }
  })

  it('with no model, the signals’ best: as many as the count, NO_MODEL_NOTE', async () => {
    for (const n of COUNTS) {
      const r = await bestClips(LONG, null, 60_000, undefined, { picks: n })
      // MUTATION (the signals-only route slices PICKS whatever the count): fails this toHaveLength for 1, 4 and 10.
      expect(r.cards, String(n)).toHaveLength(n)
      expect(r.cards.every((c) => c.scoredBy === 'signals'), String(n)).toBe(true)
      expect(r.modelNote).toBe(NO_MODEL_NOTE)
    }
  })

  it('a model answer short of the count is filled from the signals and the note counts against the count', async () => {
    const short: BestClipsAsk = async (request) => {
      const ids = ((request.schema as ObjectSchema).properties.picks as unknown as { items: { properties: { id: { enum: string[] } } } }).items.properties.id.enum
      return { answer: { value: { reasoning: 'r', picks: [{ id: ids[0], title: 'plim', why: 'It lands.' }] }, truncated: false }, model: { id: 'stub', runtime: 'openai' }, notes: [] }
    }
    const r = await bestClips(LONG, null, 60_000, short, { picks: 4 })
    expect(r.cards).toHaveLength(4)
    expect(r.cards.filter((c) => c.scoredBy === 'model')).toHaveLength(1)
    expect(r.modelNote).toBe(filledNote(1, 4))
  })
})

describe('validateBestClips for 1, 4 and 10', () => {
  it('keeps picks up to the count and drops the rest, saying so', () => {
    const ids = LONG_C.candidates.map((c) => c.id)
    const answer = { reasoning: 'r', picks: ids.slice(0, 12).map((id) => ({ id, title: 'plim', why: 'It lands.' })) }
    for (const n of COUNTS) {
      const v = validateBestClips(answer, LONG_C, LONG, n)
      if ('rejected' in v) throw new Error(v.rejected)
      // MUTATION (the validator's wanted from picksWanted(ids.length) without the count): fails this toHaveLength for 1, 4 and 10.
      expect(v.picks, String(n)).toHaveLength(n)
      expect(v.problems.filter((p) => p.message === `more than ${n} picks`), String(n)).toHaveLength(12 - n)
    }
  })
})

describe('the shortfall note and the signals’ picks for 1, 4 and 10', () => {
  /** A short talk: room for exactly two stretches of 1 min apart (tests/bestClips.test.ts' own). */
  const SHORT = transcriptOf(talk(sentencesOf(24, latin, 5)))

  it('says fewer than asked only when fewer are found than the count; its words stay what was found', () => {
    expect(candidatesFor(SHORT, 60_000, null).candidates).toHaveLength(2)
    // MUTATION (shortfallNote's `found >= wanted` back to `found >= 3`): fails the one-pick null and the four-pick line.
    expect(shortfallNote(SHORT, 60_000, 1, 1)).toBeNull()
    expect(shortfallNote(SHORT, 60_000, 2, 1)).toBeNull()
    expect(shortfallNote(SHORT, 60_000, 2, 4)).toContain('Only 2 stretches of about 1 min')
    expect(shortfallNote(SHORT, 60_000, 2, 10)).toContain('Only 2 stretches of about 1 min')
    // Through candidatesFor, measured against its count.
    expect(candidatesFor(SHORT, 60_000, null, MAX_CANDIDATES, 1).note).toBeNull()
    expect(candidatesFor(SHORT, 60_000, null, MAX_CANDIDATES, 4).note).toContain('Only 2 stretches')
    // The long talk has room for ten.
    for (const n of COUNTS) expect(candidatesFor(LONG, 60_000, null, menuSize(n), n).note, String(n)).toBeNull()
  })

  it('signalsPicks takes the count', () => {
    // MUTATION (signalsPicks slices 3 whatever the count): fails this toEqual.
    expect(COUNTS.map((n) => signalsPicks(LONG_C, n).picks.length)).toEqual([1, 4, 10])
    expect(signalsPicks(LONG_C).picks).toHaveLength(3)
  })
})

describe('the count in the session: what was asked, and what is shown', () => {
  const asked = { linkKey: 'yt-a', targetMs: 60_000, picks: 3, transcript: LONG }

  it('a result for another count is not shown; a count changed clears the cards as a length does', async () => {
    const result = await bestClips(LONG, null, 60_000)
    const state = { ...initialBestClips(), last: { ...asked, result } }
    expect(state.picks).toBe(3)
    expect(shownBestClips(state, { linkKey: 'yt-a', transcript: LONG })).toBe(result)
    // MUTATION (bestClipsBelongs not comparing the count): fails this toBeNull.
    expect(shownBestClips({ ...state, picks: 4 }, { linkKey: 'yt-a', transcript: LONG })).toBeNull()
    expect(bestClipsBelongs(asked, { linkKey: 'yt-a', targetMs: 60_000, picks: 4, transcript: LONG })).toBe(false)
    expect(bestClipsBelongs(asked, { linkKey: 'yt-a', targetMs: 60_000, picks: 3, transcript: LONG })).toBe(true)
    // MUTATION (withPicks keeps `last`): fails this toBeNull.
    expect(withPicks(state, 4).last).toBeNull()
    expect(withPicks(state, 4).picks).toBe(4)
    // The same count keeps them; a count out of range changes nothing.
    expect(withPicks(state, 3)).toBe(state)
    for (const bad of [0, 11, 2.5]) expect(withPicks(state, bad), String(bad)).toBe(state)
    // A length change keeps the count.
    expect(withLength({ ...state, picks: 7 }, 120_000).picks).toBe(7)
  })

  it('parsePicks takes a whole number from 1 to 10 as typed; the range line says the range', () => {
    expect(['1', ' 7 ', '10', '04'].map(parsePicks)).toEqual([1, 7, 10, 4])
    // MUTATION (parsePicks rounding or clamping instead of refusing: `Math.min(10, Math.round(Number(t)))`): fails this toEqual.
    expect(['0', '11', '4.5', '4.0', '3x', '', 'seven', '-2', '1e1', '\u0661'].map(parsePicks)).toEqual([null, null, null, null, null, null, null, null, null, null])
    expect(BEST_CLIPS_CUSTOM_RANGE).toBe('Type a whole number from 1 to 10.')
  })
})
