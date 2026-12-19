import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import type { CompletionRequest, CompletionResult } from '@shared/director/provider'
import type { Transcript } from '@shared/transcript'
import { DIRECT_GRAPHICS_STOPPED, REEL_STOPPED, adInTheWayLine, beatSecondsAtEnd, directResultLine, useEditor } from '../../src/renderer/src/store'

/*
 * Fine-tuning Round 7, through the real store with a fake bridge (no model,
 * no server): the Director's Stop (item 11), the refusal's words (item 23),
 * the ad's real length in the result (item 19) and the pictures' names in
 * the reasoning (item 15).
 *
 * A Stop before the ad is placed places NOTHING: no clip, no undo step, the
 * earlier result untouched, one line; no further ask goes to the model, not
 * even askStructured's "asking again". A Stop during the graphics pass keeps
 * the ad, skips the graphics, says so in the notes, and logs nothing.
 */

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1080, height: 1350, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 20, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

/** A steady 120 BPM over the asked range. */
function fakeBeats(durationMs: number): Record<string, unknown> {
  const beats = Array.from({ length: Math.floor(durationMs / 500) }, (_, i) => i * 500)
  return {
    bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2),
    drops: [{ ms: Math.round(durationMs * 0.5), score: 0.9 }], buildups: [], sections: [0, Math.round(durationMs * 0.5)],
    durationMs, onsets: beats, windowStartMs: 0
  }
}

/** A wait the test ends by hand. */
function gate<T>(): { wait: () => Promise<T>; open: (value: T) => void; reached: () => boolean } {
  let open!: (value: T) => void
  const promise = new Promise<T>((resolve) => (open = resolve))
  let reached = false
  return {
    wait: () => {
      reached = true
      return promise
    },
    open,
    reached: () => reached
  }
}

const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0))
async function until(what: string, reached: () => boolean): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (reached()) return
    await tick()
  }
  throw new Error(`the store never reached ${what}`)
}
/** Whether a promise has settled, after the microtasks queued so far have run. */
async function settled(p: Promise<unknown>): Promise<boolean> {
  let done = false
  void p.then(() => (done = true), () => (done = true))
  await tick()
  return done
}

const state = useEditor.getState
const forge = (): Record<string, unknown> => (window as unknown as { forge: Record<string, unknown> }).forge
const texts = (): string[] => state().notices.map((n) => n.text)
const prose = (): CompletionResult => ({ text: 'I cannot answer in JSON.', provider: 'openai', model: 'fake', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated: false })
const lookAnswer = (): CompletionResult => ({
  text: JSON.stringify({ people: 'none', shot: 'medium', mood: 'warm', product_visible: 'yes', hero: 'usable', words: 'a jar' }),
  provider: 'openai', model: 'fake', promptTokens: 1, outputTokens: 1, durationMs: 1, truncated: false
})
/** What the panel showed before the run: a Stop leaves it as it was. */
const EARLIER = { model: 'earlier', reasoning: 'the earlier ad', problems: [], baseline: true }

let asks: CompletionRequest[]

beforeEach(() => {
  asks = []
  vi.stubGlobal('window', {
    forge: {
      directorStatus: async () => [],
      directorSettings: async () => null,
      analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) => fakeBeats((range?.endMs ?? 20_000) - (range?.startMs ?? 0)),
      fileKeys: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `k:${p}`])),
      measurePhotos: async (paths: string[]) => ({
        measures: paths.map((p, i) => ({
          path: p, sharpness: 400, luma: 0.5, lumaStd: 0.2, darkClip: 0, brightClip: 0,
          dhash: ['ff00ff00ff00ff00', '00ff00ff00ff00ff', 'f0f0f0f00f0f0f0f'][i % 3], width: 1080, height: 1350
        })),
        keys: Object.fromEntries(paths.map((p) => [p, `k:${p}`]))
      }),
      directorComplete: async (r: CompletionRequest): Promise<CompletionResult> => {
        asks.push(r)
        return prose()
      },
      builtInLooks: async () => [],
      renderSolid: async (o: { clipId: string }) => `/drawn/${o.clipId}.png`
    }
  })
  useEditor.setState({
    project: { ...emptyProject(), assets: [photo('a'), photo('b'), photo('c'), SONG], clips: [clip('clip-song', 'song', 'a1', 0, 30 * 20)] },
    directBrief: { ...state().directBrief, product: 'Aura serum', tone: 'premium', seconds: 12 },
    directRecipe: 'auto',
    past: [],
    future: [],
    notices: [],
    decisions: [],
    lastDirection: EARLIER,
    directing: false,
    directStage: null
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the Director’s Stop, before the ad is placed (item 11)', () => {
  it('during the eyes: the wait ends at once, nothing is placed, no undo step, no further ask, one line', async () => {
    const g = gate<CompletionResult>()
    forge().directorComplete = (r: CompletionRequest): Promise<CompletionResult> => {
      asks.push(r)
      return r.images ? g.wait() : Promise.resolve(prose())
    }
    const before = state().project
    const errors = vi.spyOn(console, 'error')
    const run = state().direct()
    await until('the first look', g.reached)
    expect(state().directStage).toMatch(/^looking at picture 1 of /)
    const asked = asks.length
    state().stopDirect()
    // Ended without the model's answer: the wait is dropped, not waited out.
    expect(await settled(run)).toBe(true)
    g.open(lookAnswer())
    await run
    await tick()
    expect(asks.length).toBe(asked)
    // The measures already returned stay as the eyes' cache (history-less); nothing is placed.
    expect(state().project.clips).toBe(before.clips)
    expect(state().project.tracks).toBe(before.tracks)
    expect(state().past).toEqual([])
    expect(state().decisions).toEqual([])
    expect(state().lastDirection).toBe(EARLIER)
    expect(texts()).toEqual([REEL_STOPPED])
    expect(state().directing).toBe(false)
    expect(state().directStage).toBeNull()
    // A Stop is not a failure: no "not looked at" note, nothing logged.
    expect(errors).not.toHaveBeenCalled()
  })

  it('a prose answer that lands after the Stop sends no second ask ("asking again, thinking on")', async () => {
    const g = gate<CompletionResult>()
    forge().directorComplete = (r: CompletionRequest): Promise<CompletionResult> => {
      asks.push(r)
      return r.images ? Promise.resolve(lookAnswer()) : g.wait()
    }
    const before = state().project
    const errors = vi.spyOn(console, 'error')
    const run = state().direct()
    await until('the spine ask', g.reached)
    expect(state().directStage).toBe('asking the model')
    const spineAsks = (): number => asks.filter((r) => !r.images).length
    expect(spineAsks()).toBe(1)
    state().stopDirect()
    expect(await settled(run)).toBe(true)
    g.open(prose())
    await run
    await tick()
    await tick()
    expect(spineAsks()).toBe(1)
    // A Stop is not the model's failure: nothing logged for it.
    expect(errors).not.toHaveBeenCalled()
    expect(state().project.clips).toEqual(before.clips)
    expect(state().project.clips.some((c) => c.generatedBy)).toBe(false)
    expect(state().past).toEqual([])
    expect(state().lastDirection).toBe(EARLIER)
    expect(texts()).toEqual([REEL_STOPPED])
    expect(state().directing).toBe(false)
  })

  it('during the song’s beats: nothing placed, one line, Direct is free again', async () => {
    const g = gate<unknown>()
    forge().analyseBeats = () => g.wait()
    const before = state().project
    const run = state().direct()
    await until('the beats', g.reached)
    state().stopDirect()
    await run
    g.open(fakeBeats(12_000))
    await tick()
    expect(state().project).toBe(before)
    expect(asks).toEqual([])
    expect(texts()).toEqual([REEL_STOPPED])
    expect(state().directing).toBe(false)
  })

  for (const wait of ['fileKeys', 'measurePhotos'] as const) {
    it(`during the pictures’ ${wait === 'fileKeys' ? 'keys' : 'measures'}: the wait ends at once, nothing placed, one line`, async () => {
      const g = gate<unknown>()
      forge()[wait] = () => g.wait()
      const before = state().project
      const run = state().direct()
      await until(wait, g.reached)
      if (wait === 'measurePhotos') expect(state().directStage).toBe('measuring the pictures')
      state().stopDirect()
      // Ended without main's answer (measures can take up to 120 s there).
      expect(await settled(run)).toBe(true)
      await run
      expect(state().project).toBe(before)
      expect(asks).toEqual([])
      expect(state().past).toEqual([])
      expect(state().lastDirection).toBe(EARLIER)
      expect(texts()).toEqual([REEL_STOPPED])
      expect(state().directing).toBe(false)
    })
  }

  it('a Stop and then New: the stopped line is not said over the new project', async () => {
    const g = gate<unknown>()
    forge().analyseBeats = () => g.wait()
    const run = state().direct()
    await until('the beats', g.reached)
    state().stopDirect()
    state().newProject()
    g.open(fakeBeats(12_000))
    await run
    await tick()
    expect(texts()).not.toContain(REEL_STOPPED)
  })

  it('a Direct pressed right after a Stop keeps its own stop: the first one’s ending does not take it', async () => {
    const first = gate<unknown>()
    const second = gate<unknown>()
    let call = 0
    forge().analyseBeats = () => (++call === 1 ? first.wait() : second.wait())
    const run1 = state().direct()
    await until('the first beats', first.reached)
    state().stopDirect()
    // Pressed again before the first run has ended.
    const run2 = state().direct()
    await run1
    await until('the second beats', second.reached)
    expect(state().directing).toBe(true)
    // The second is stopped by its own Stop.
    state().stopDirect()
    expect(await settled(run2)).toBe(true)
    await run2
    expect(texts()).toEqual([REEL_STOPPED, REEL_STOPPED])
    expect(state().directing).toBe(false)
    expect(state().project.clips.some((c) => c.generatedBy)).toBe(false)
  })

  it('a Stop pressed with no Direct running changes nothing', async () => {
    state().stopDirect()
    await state().direct()
    expect(state().project.clips.some((c) => c.generatedBy?.rule === 'director.spine')).toBe(true)
    expect(texts().some((t) => t === REEL_STOPPED)).toBe(false)
    expect(state().directing).toBe(false)
  })
})

/** A talk of `n` sentences of six words, one word every 400 ms. */
function talk(assetId: string, n: number): Transcript {
  const words: Transcript['words'] = []
  const segments: Transcript['segments'] = []
  let index = 0
  for (let k = 0; k < n; k++) {
    const start = index
    const text = `In week ${k} sales${k} grew today.`
    for (const w of text.split(' ')) {
      words.push({ index, text: w, startMs: index * 400, endMs: index * 400 + 350, confidence: null })
      index += 1
    }
    segments.push({ id: `s${String(k).padStart(2, '0')}`, startMs: start * 400, endMs: (index - 1) * 400 + 350, text, wordStart: start, wordEnd: index - 1 })
  }
  return { assetId, language: 'en', model: 'whisper-small', durationMs: index * 400, words, segments }
}

describe('the Director’s Stop during the graphics pass (item 11)', () => {
  const TALK: MediaAsset = {
    id: 'talk', path: '/v/talk.mov', name: 'talk.mov', kind: 'video', durationFrames: 30 * 120, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 10
  }
  const isGraphics = (r: CompletionRequest): boolean => 'graphics' in ((r.schema as { properties?: Record<string, unknown> }).properties ?? {})

  it('keeps the ad as one undo step, skips the graphics, says so, and logs nothing', async () => {
    const g = gate<CompletionResult>()
    forge().directorComplete = (r: CompletionRequest): Promise<CompletionResult> => {
      asks.push(r)
      return isGraphics(r) ? g.wait() : Promise.resolve(prose())
    }
    const base = emptyProject('direct graphics')
    useEditor.setState({
      project: { ...base, settings: { ...base.settings, fps: 30, width: 1080, height: 1920 }, assets: [TALK], transcripts: { talk: talk('talk', 50) } },
      directBrief: { ...state().directBrief, product: 'Aura serum', seconds: 30 },
      directRecipe: 'energy'
    })
    const errors = vi.spyOn(console, 'error')
    const warns = vi.spyOn(console, 'warn')
    const run = state().direct()
    await until('the graphics pass', g.reached)
    const placed = state().project
    expect(placed.clips.some((c) => c.generatedBy?.rule === 'director.spine')).toBe(true)
    const graphicsAsks = (): number => asks.filter(isGraphics).length
    const asked = graphicsAsks()
    state().stopDirect()
    expect(await settled(run)).toBe(true)
    g.open(prose())
    await run
    await tick()
    expect(graphicsAsks()).toBe(asked)
    // The ad stands, as its one step; no graphic landed.
    expect(state().project.clips.filter((c) => c.generatedBy?.rule === 'director.spine').length).toBeGreaterThan(0)
    expect(state().project.clips.some((c) => c.generatedBy?.rule === 'director.graphic')).toBe(false)
    expect(state().past).toHaveLength(1)
    expect(state().lastDirection!.problems).toContain(DIRECT_GRAPHICS_STOPPED)
    expect(state().lastDirection!.problems.some((p) => p.startsWith('graphics were skipped'))).toBe(false)
    // Not "nothing was placed": the ad was.
    expect(texts()).not.toContain(REEL_STOPPED)
    // No log line for a Stop (caughtError writes console.error); the headline cards' bake needs a page this test has not.
    expect(errors).not.toHaveBeenCalled()
    expect(warns.mock.calls.filter((c) => c[0] !== 'A headline card did not bake')).toEqual([])
    expect(state().directing).toBe(false)
  })
})

describe('the refusal when the person’s clips are where the ad would go (item 23)', () => {
  it('names the track and the count, offers no lock, places nothing', async () => {
    expect(adInTheWayLine('V1', 2)).toBe('V1 has 2 clips where the ad would go. Move them out of that stretch or onto another video track, then direct again.')
    expect(adInTheWayLine('V1', 1)).toBe('V1 has 1 clip where the ad would go. Move it out of that stretch or onto another video track, then direct again.')
    const p = state().project
    useEditor.setState({ project: { ...p, clips: [...p.clips, clip('mine', 'a', 'v1', 0, 60), clip('mine-2', 'b', 'v1', 90, 60)] } })
    const before = state().project
    await state().direct()
    expect(texts()).toEqual(['V1 has 2 clips where the ad would go. Move them out of that stretch or onto another video track, then direct again.'])
    expect(texts()[0]).not.toMatch(/lock|—/)
    expect(state().project).toBe(before)
    expect(state().past).toEqual([])
    expect(state().directing).toBe(false)
  })
})

describe('the ad’s real length in the result (item 19)', () => {
  it('the clause only when the ad is shorter than the Length typed, and the song named when it is the reason', () => {
    const head = 'Standard cut, Energy'
    expect(directResultLine({ head, shots: 3, cards: 2, notes: 4, asked: 60, real: 20.1, songSeconds: 20 })).toBe(
      'Standard cut, Energy: 3 shots, 2 cards, 4 notes, 20 s long, not the 60 s asked for: the song is 20 s long'
    )
    expect(directResultLine({ head, shots: 3, cards: 1, notes: 0, asked: 60, real: 42, songSeconds: 90 })).toBe(
      'Standard cut, Energy: 3 shots, 1 card, 42 s long, not the 60 s asked for'
    )
    // As long as asked (whole seconds), or no Length typed: no clause.
    expect(directResultLine({ head, shots: 3, cards: 1, notes: 1, asked: 30, real: 29.6, songSeconds: 90 })).toBe('Standard cut, Energy: 3 shots, 1 card, 1 note')
    expect(directResultLine({ head, shots: 3, cards: 1, notes: 1, asked: null, real: 12, songSeconds: 20 })).toBe('Standard cut, Energy: 3 shots, 1 card, 1 note')
  })

  it('a 60 s Length over a 20 s song: the notice says how long the ad really is, and why', async () => {
    useEditor.setState({ directBrief: { ...state().directBrief, seconds: 60 } })
    await state().direct()
    const line = texts().find((t) => t.startsWith('Standard cut, '))!
    const m = /, (\d+) s long, not the 60 s asked for: the song is 20 s long$/.exec(line)
    expect(m, line).not.toBeNull()
    // The ad's own end (its end card included), never the Length typed: at most the song.
    const real = Number(m![1])
    expect(real).toBeLessThanOrEqual(20)
    const ad = state().project.clips.filter((c) => c.generatedBy?.rule.startsWith('director.'))
    const end = Math.max(...ad.map((c) => c.start + c.duration))
    expect(Math.abs(real - end / 30)).toBeLessThanOrEqual(1)
    expect(line).not.toContain('—')
  })

  it('up to one beat short of the Length is the Length kept; more than a beat short, or no grid and over a second, is not', () => {
    const head = 'Standard cut, Energy'
    const base = { head, shots: 3, cards: 1, notes: 0 }
    // 29.4 s at a 0.6 s beat with 30 asked: the ad ended on the last beat before the Length.
    expect(directResultLine({ ...base, asked: 30, real: 29.4, songSeconds: 90, beatSeconds: 0.6 })).toBe('Standard cut, Energy: 3 shots, 1 card')
    // 20.0 s with 30 asked: really shorter, the words and numbers as before.
    expect(directResultLine({ ...base, asked: 30, real: 20, songSeconds: 90, beatSeconds: 0.6 })).toBe(
      'Standard cut, Energy: 3 shots, 1 card, 20 s long, not the 30 s asked for'
    )
    // A song shorter than asked: the clause with its reason.
    expect(directResultLine({ ...base, asked: 30, real: 20, songSeconds: 20.2, beatSeconds: 0.6 })).toBe(
      'Standard cut, Energy: 3 shots, 1 card, 20 s long, not the 30 s asked for: the song is 20 s long'
    )
    // No grid: a second is the allowance.
    expect(directResultLine({ ...base, asked: 30, real: 29.1, songSeconds: 90, beatSeconds: null })).toBe('Standard cut, Energy: 3 shots, 1 card')
    expect(directResultLine({ ...base, asked: 30, real: 28.8, songSeconds: 90, beatSeconds: null })).toBe(
      'Standard cut, Energy: 3 shots, 1 card, 29 s long, not the 30 s asked for'
    )
    // A fast song (174 bpm, a 0.345 s beat): the allowance is that beat, not a second.
    expect(directResultLine({ ...base, asked: 30, real: 29.2, songSeconds: 90, beatSeconds: 0.345 })).toBe(
      'Standard cut, Energy: 3 shots, 1 card, 29 s long, not the 30 s asked for'
    )
    // A song a little shorter than asked, the ad within a beat of the Length: the allowance holds there too.
    expect(directResultLine({ ...base, asked: 30, real: 29.4, songSeconds: 29.8, beatSeconds: 0.6 })).toBe(
      'Standard cut, Energy: 3 shots, 1 card'
    )
  })

  it('the beat period at the ad’s end, from its grid', () => {
    // The gap after the last beat at or before the end; at the grid's last beat, the gap before it.
    expect(beatSecondsAtEnd({ fps: 30, beats: [0, 18, 36, 54] }, 40)).toBe(0.6)
    expect(beatSecondsAtEnd({ fps: 30, beats: [0, 18, 36, 60] }, 60)).toBe(0.8)
    expect(beatSecondsAtEnd({ fps: 30, beats: [0] }, 0)).toBeNull()
  })

  it('a slow song the ad cannot fill to the Length by less than a beat: no clause', async () => {
    // 1.6 s beats over a 40 s song, Length 30: the last beat at or before 30 s is 28.8 s, over a second short.
    const slow = (durationMs: number): Record<string, unknown> => {
      const beats = Array.from({ length: Math.floor(durationMs / 1600) + 1 }, (_, i) => i * 1600).filter((ms) => ms < durationMs)
      return {
        bpm: 60_000 / 1600, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2),
        drops: [], buildups: [], sections: [0], durationMs, onsets: beats, windowStartMs: 0
      }
    }
    forge().analyseBeats = async (_path: string, range?: { startMs?: number; endMs?: number }) => slow((range?.endMs ?? 40_000) - (range?.startMs ?? 0))
    // Twelve photos, none a near-copy of another, so the pictures can fill the Length.
    const hashes = ['ff00ff00ff00ff00', '00ff00ff00ff00ff', 'f0f0f0f00f0f0f0f', '0f0f0f0ff0f0f0f0', 'cccccccc33333333', '33333333cccccccc',
      'aaaaaaaa55555555', '55555555aaaaaaaa', 'ffff0000ffff0000', '0000ffff0000ffff', 'ff0000ff00ffff00', '00ffff00ff0000ff']
    forge().measurePhotos = async (paths: string[]) => ({
      measures: paths.map((p, i) => ({ path: p, sharpness: 400, luma: 0.5, lumaStd: 0.2, darkClip: 0, brightClip: 0, dhash: hashes[i % hashes.length], width: 1080, height: 1350 })),
      keys: Object.fromEntries(paths.map((p) => [p, `k:${p}`]))
    })
    const photos = Array.from({ length: 12 }, (_, i) => photo(`p${i}`))
    const song = { ...SONG, durationFrames: 30 * 40 }
    useEditor.setState({
      project: { ...state().project, assets: [...photos, song], clips: [clip('clip-song', 'song', 'a1', 0, 30 * 40)] },
      directBrief: { ...state().directBrief, seconds: 30 }
    })
    await state().direct()
    const line = texts().find((t) => t.startsWith('Standard cut, '))!
    const ad = state().project.clips.filter((c) => c.generatedBy?.rule.startsWith('director.'))
    const end = Math.max(...ad.map((c) => c.start + c.duration)) / 30
    // The case is real: the ad ends within one beat of the Length, and short of it in whole seconds.
    expect(end, line).toBeGreaterThan(30 - 1.6)
    // More than the one second allowed without a grid: only the beat's allowance keeps the clause out.
    expect(30 - end, line).toBeGreaterThan(1)
    expect(Math.round(end), line).toBeLessThan(30)
    expect(line).not.toContain('asked for')
  })

  it('a Length the ad fills: no clause', async () => {
    useEditor.setState({ directBrief: { ...state().directBrief, seconds: 12 } })
    await state().direct()
    const line = texts().find((t) => t.startsWith('Standard cut, '))!
    expect(line).not.toContain('asked for')
  })
})

describe('the reasoning names the hero by its picture (item 15)', () => {
  it('the standard cut’s reasoning and every note hold no picture code', async () => {
    await state().direct()
    const last = state().lastDirection!
    expect(last.reasoning).toMatch(/^Standard cut: .+, \d+ shots, .+ as the hero\.$/)
    expect(last.reasoning).not.toMatch(/slot_\d+/)
    for (const note of last.problems) expect(note).not.toMatch(/slot_\d+|^shots(\[\d+\])?(\.\w+)*: /)
  })
})

describe('the who-answers line is asked again (item 4)', () => {
  it('refreshDirector asks the status first and the settings only after it, so the line names a model the status saved', async () => {
    const order: string[] = []
    const status = gate<unknown>()
    forge().directorStatus = () => {
      order.push('status')
      return status.wait()
    }
    forge().directorSettings = async () => {
      order.push('settings')
      return null
    }
    const refresh = state().refreshDirector()
    await tick()
    expect(order).toEqual(['status'])
    status.open([])
    await refresh
    expect(order).toEqual(['status', 'settings'])
  })

  it('Direct asks the status at the press, without waiting for it', async () => {
    let asked = 0
    forge().directorStatus = () => {
      asked++
      return new Promise(() => undefined)
    }
    await state().direct()
    expect(asked).toBe(1)
    expect(state().project.clips.some((c) => c.generatedBy?.rule === 'director.spine')).toBe(true)
  })
})
