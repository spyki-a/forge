import { afterEach, describe, expect, it, vi } from 'vitest'
import { bestClips, MODEL_SLOW_NOTE, MODEL_STOPPED_NOTE, type BestClipsAsk } from '@shared/bestclips/run'
import { CAP_MS, CAP_WORDS } from '@shared/bestclips/windows'
import { PAUSE_BOUNDARY_MS, segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { bestClipsFigures } from './eval/bestClipsEval'
import { modelPicked, sideOf } from './fixtures/bestClipsExit'

/*
 * Best clips' Stop (fine-tuning Round 6, item 10), in the shared run: an
 * `options.signal` that is aborted ends the wait at once with the talk's own
 * signals' picks, `MODEL_STOPPED_NOTE` and fallback 'stopped'. Aborted before
 * the call, the model is not asked at all; aborted during the ask, the run
 * returns at once (well before its 180 s timeout) and its abort listener is
 * taken off the signal. Every reader of `fallback` takes the new value: the
 * eval counts it as an answer not used, and the exit page never counts its
 * cards as the model's. Every transcript is made up (Latin nonsense).
 */

/** A made-up punctuated talk: `n` sentences of 8..14 words (seeded), 280 ms a word. */
function madeUpTalk(n: number, seed: number): Transcript {
  const VOCAB = ['zor', 'plim', 'tavek', 'mubo', 'senra', 'kilo', 'drav', 'oppen', 'vestra', 'nim', 'rulo', 'fesh', 'gandu', 'brel']
  let a = seed >>> 0
  const r = (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const words: Word[] = []
  let at = 0
  for (let k = 0; k < n; k++) {
    const length = 8 + Math.floor(r() * 7)
    for (let i = 0; i < length; i++) {
      const last = i === length - 1
      const text = VOCAB[Math.floor(r() * 400) % VOCAB.length] + (last ? '.' : '')
      words.push({ index: words.length, text, startMs: at, endMs: at + 280, confidence: null })
      at += 280 + (last ? 300 : 60)
    }
  }
  return { assetId: 'url:test', language: 'en', model: 'test', durationMs: at, words, segments: segmentIntoSentences(words, PAUSE_BOUNDARY_MS, { maxWords: CAP_WORDS, maxMs: CAP_MS }) }
}

const T = madeUpTalk(60, 41)

/** A signal that counts the abort listeners on it, and how many are left. */
function countedSignal(): { controller: AbortController; added: () => number; left: () => number } {
  const controller = new AbortController()
  const signal = controller.signal
  let added = 0
  let removed = 0
  const add = signal.addEventListener.bind(signal)
  const remove = signal.removeEventListener.bind(signal)
  signal.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions | boolean) => {
    if (type === 'abort') added++
    add(type, listener, options)
  }) as typeof signal.addEventListener
  signal.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: EventListenerOptions | boolean) => {
    if (type === 'abort') removed++
    remove(type, listener, options)
  }) as typeof signal.removeEventListener
  return { controller, added: () => added, left: () => added - removed }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('bestClips with a Stop', () => {
  it('already aborted: the signals’ cards with the stopped note, and the model is never asked', async () => {
    let asked = 0
    const ask: BestClipsAsk = async () => {
      asked++
      return new Promise<never>(() => undefined)
    }
    const controller = new AbortController()
    controller.abort()
    const stopped = await bestClips(T, null, 60_000, ask, { timeoutMs: 180_000, signal: controller.signal })
    const noModel = await bestClips(T, null, 60_000)
    expect(asked).toBe(0)
    expect(stopped.fallback).toBe('stopped')
    expect(stopped.modelNote).toBe(MODEL_STOPPED_NOTE)
    expect(stopped.model).toBeNull()
    expect(stopped.cards.length).toBe(3)
    expect(stopped.cards.every((c) => c.scoredBy === 'signals')).toBe(true)
    // The same picks as a run with no model at all.
    expect(stopped.cards).toEqual(noModel.cards)
  })

  it('aborted mid-ask: returns at once, long before the 180 s timeout, and takes its listener off the signal', async () => {
    vi.useFakeTimers()
    let asked = 0
    const ask: BestClipsAsk = () => {
      asked++
      return new Promise<never>(() => undefined)
    }
    const counted = countedSignal()
    let settled = false
    const run = bestClips(T, null, 60_000, ask, { timeoutMs: 180_000, signal: counted.controller.signal }).then((r) => {
      settled = true
      return r
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(asked).toBe(1)
    expect(settled).toBe(false)
    expect(counted.added()).toBe(1)
    counted.controller.abort()
    // Microtasks only: no timer is moved, so it is the abort that ended the wait, not the 180 s.
    for (let i = 0; i < 10 && !settled; i++) await Promise.resolve()
    expect(settled).toBe(true)
    const result = await run
    expect(result.fallback).toBe('stopped')
    expect(result.modelNote).toBe(MODEL_STOPPED_NOTE)
    expect(result.cards.every((c) => c.scoredBy === 'signals')).toBe(true)
    expect(counted.left()).toBe(0)
  })

  it('a run that ends without a stop also takes its listener off, and a timeout still says the model was slow', async () => {
    vi.useFakeTimers()
    const counted = countedSignal()
    const run = bestClips(T, null, 60_000, () => new Promise<never>(() => undefined), { timeoutMs: 5_000, signal: counted.controller.signal })
    await vi.advanceTimersByTimeAsync(5_000)
    const result = await run
    expect(result.fallback).toBe('timeout')
    expect(result.modelNote).toBe(MODEL_SLOW_NOTE)
    expect(counted.added()).toBe(1)
    expect(counted.left()).toBe(0)
    // An abort after the run ended changes nothing it returned.
    counted.controller.abort()
    expect(result.fallback).toBe('timeout')
  })

  it('is read by every reader of `fallback`: the eval counts it as not used, the exit page never as the model’s', async () => {
    const controller = new AbortController()
    controller.abort()
    const stopped = await bestClips(T, null, 60_000, async () => new Promise<never>(() => undefined), { signal: controller.signal })
    const figures = bestClipsFigures([
      {
        model: { ...stopped, answered: false, parsed: false, prose: false, truncated: false, wrongShape: false },
        signals: await bestClips(T, null, 60_000)
      } as never
    ])
    expect(figures.unusable).toBe(1)
    expect(figures.filledCards).toBe(0)
    expect(modelPicked(sideOf({ cards: stopped.cards, note: stopped.note, modelNote: stopped.modelNote }, true))).toBe(false)
  })
})
