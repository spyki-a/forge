import { describe, expect, it } from 'vitest'
import { JSON_ONLY_NUDGE, THINKING_EXTRA_TOKENS, answerOf, askStructured, outOfRoomRetryNote, type RetryReason } from '@shared/director/ask'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'

/**
 * The one retry (shared/director/ask.ts): thinking off first; prose back and
 * not cut off → once more with thinking on and more room; cut off and not
 * parsing → once more with more room, thinking still off and the prompt
 * untouched (the Surface, 2026-11-30: a thinking model spent the room). Every
 * pass asks through it, so neither recovery can be handled in one and
 * forgotten in another.
 */

const result = (text: string, truncated = false, provider: CompletionResult['provider'] = 'ollama'): CompletionResult => ({
  text, provider, model: 'm', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated
})

function fake(answers: CompletionResult[]): { complete: (r: CompletionRequest) => Promise<CompletionResult>; asked: CompletionRequest[] } {
  const asked: CompletionRequest[] = []
  return {
    asked,
    complete: async (r) => {
      asked.push(r)
      return answers[asked.length - 1]
    }
  }
}

const request: CompletionRequest = { system: 's', user: 'u', schema: {}, maxTokens: 500 }

describe('askStructured', () => {
  it('asks once, thinking off, when the answer is JSON', async () => {
    const f = fake([result('{"a":1}')])
    const out = await askStructured(f.complete, request)
    expect(f.asked).toHaveLength(1)
    expect(f.asked[0].think).toBe(false)
    expect(out.parsed).toEqual({ value: { a: 1 } })
    expect(out.notes).toEqual([])
  })

  it('asks again with thinking on and more room when prose came back', async () => {
    const f = fake([result('Sure! Here is a plan.'), result('{"a":2}')])
    let retried = 0
    const out = await askStructured(f.complete, request, () => retried++)
    expect(f.asked.map((r) => r.think)).toEqual([false, true])
    expect(f.asked[1].maxTokens).toBe(500 + THINKING_EXTRA_TOKENS)
    expect(retried).toBe(1)
    expect(out.parsed).toEqual({ value: { a: 2 } })
    expect(out.notes[0]).toMatch(/asked again with thinking on/)
  })

  it('on the OpenAI shape the retry appends the nudge as the last line and keeps the raised room (docs/CLIPS.md §6.6)', async () => {
    const f = fake([result('Sure! Here is a plan.', false, 'openai'), result('{"a":3}', false, 'openai')])
    const out = await askStructured(f.complete, request)
    expect(f.asked).toHaveLength(2)
    // The first ask is the caller's prompt untouched; only the retry carries the line.
    expect(f.asked[0].user).toBe('u')
    expect(f.asked[1].user).toBe(`u\n${JSON_ONLY_NUDGE}`)
    expect(f.asked[1].user.split('\n').at(-1)).toBe('Answer with the JSON object only.')
    expect(f.asked[1].maxTokens).toBe(500 + THINKING_EXTRA_TOKENS)
    expect(f.asked[1].system).toBe('s')
    expect(out.parsed).toEqual({ value: { a: 3 } })
    expect(out.notes[0]).toMatch(/asked again for the JSON object only/)
  })

  it('on the Ollama shape the retry is unchanged: thinking on, the same user prompt, more room', async () => {
    const f = fake([result('Sure! Here is a plan.'), result('{"a":4}')])
    await askStructured(f.complete, request)
    expect(f.asked[1]).toEqual({ ...request, maxTokens: 500 + THINKING_EXTRA_TOKENS, think: true })
    expect(f.asked[1].user).not.toContain(JSON_ONLY_NUDGE)
  })

  /*
   * REPLACES "does not ask again when the answer was only cut off" (to
   * 2026-11-30), which held that a cut-off answer got no retry at all: the
   * Surface's Best clips ask then fell to the signals with no second try. What
   * that case also held, that a cut-off answer never gets the THINKING retry
   * (more thought would not fit either), is held here: think stays false.
   */
  it('asks once more with more room when the answer was cut off, thinking still off and the prompt untouched', async () => {
    const f = fake([result('{"a": [1, 2', true, 'openai'), result('{"a":5}', false, 'openai')])
    const why: RetryReason[] = []
    const out = await askStructured(f.complete, request, (w) => why.push(w))
    expect(f.asked).toHaveLength(2)
    expect(f.asked.map((r) => r.think)).toEqual([false, false])
    expect(f.asked[1].maxTokens).toBe(500 + THINKING_EXTRA_TOKENS)
    // The model was answering in JSON: no nudge, the caller's prompt as it was.
    expect(f.asked[1].user).toBe('u')
    expect(f.asked[1].system).toBe('s')
    expect(why).toEqual(['no-room'])
    expect(out.notes).toEqual([outOfRoomRetryNote()])
    expect(out.notes[0]).toMatch(/ran out of room/)
    expect(out.parsed).toEqual({ value: { a: 5 } })
  })

  it('an empty answer cut off (a model that spent the room thinking) gets the same retry', async () => {
    const f = fake([result('', true), result('{"a":6}')])
    const out = await askStructured(f.complete, request)
    expect(f.asked).toHaveLength(2)
    expect(f.asked[1]).toMatchObject({ maxTokens: 500 + THINKING_EXTRA_TOKENS, think: false })
    expect(out.parsed).toEqual({ value: { a: 6 } })
  })

  it('still one retry in all: cut off twice is asked twice, and the answer says it was cut off', async () => {
    const f = fake([result('{"a": [1', true), result('{"a": [1, 2', true), result('{"a":7}')])
    const out = await askStructured(f.complete, request)
    expect(f.asked).toHaveLength(2)
    expect('error' in out.parsed).toBe(true)
    expect(answerOf(out)).toMatchObject({ truncated: true })
    expect('error' in answerOf(out)).toBe(true)
  })

  it('does not ask again for a cut-off answer when there is no larger room to ask with (no maxTokens, or 0)', async () => {
    for (const maxTokens of [undefined, 0]) {
      const f = fake([result('{"a": [1', true)])
      let retried = 0
      const out = await askStructured(f.complete, { ...request, maxTokens }, () => retried++)
      expect(f.asked, String(maxTokens)).toHaveLength(1)
      expect(retried).toBe(0)
      expect(out.notes).toEqual([])
    }
  })

  it('a cut-off answer that parses is kept as it is, and says it was cut off', async () => {
    const f = fake([result('{"a":8}', true)])
    const out = await askStructured(f.complete, request)
    expect(f.asked).toHaveLength(1)
    expect(answerOf(out)).toEqual({ value: { a: 8 }, truncated: true })
  })

  it('the not-JSON retry tells its caller why, unchanged otherwise', async () => {
    const f = fake([result('Sure!'), result('{"a":9}')])
    const why: RetryReason[] = []
    await askStructured(f.complete, request, (w) => why.push(w))
    expect(why).toEqual(['not-json'])
  })
})
