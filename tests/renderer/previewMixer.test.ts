import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { PreviewMixer } from '../../src/renderer/src/audioGraph'
import { DELAY_ROOM } from '../../src/renderer/src/voiceGraph'
import { BAND_Q_DB, VOICES, pitchShiftLoop, voiceById, type VoiceId } from '@shared/render/voice'

/*
 * The preview's mixer against a fake AudioContext (fine-tuning Round 9).
 *
 * There is no Web Audio here, so nothing below hears anything: the fake writes
 * down every node made and every connect and disconnect, and the tests read
 * the wiring. What it sounds like is the test page's and a person's to say.
 */

/** One written level: how, to what, and at which second of the context's clock. */
interface Write {
  how: 'set' | 'glide'
  value: number
  at: number
}

class FakeParam {
  value: number
  writes: Write[] = []
  /** What drives it: each wire's node and which of its outputs. */
  driven: Array<{ by: FakeNode; output: number }> = []
  constructor(value: number) {
    this.value = value
  }
  setValueAtTime(value: number, at: number): void {
    this.writes.push({ how: 'set', value, at })
  }
  setTargetAtTime(value: number, at: number): void {
    this.writes.push({ how: 'glide', value, at })
  }
}

/** Any node: what kind it is, and what it feeds NOW. */
class FakeNode {
  /** One entry per live connection, so the same wire laid twice is seen. */
  feeds: FakeNode[] = []
  disconnects = 0
  /** A control source's life. */
  started = 0
  stopped = 0
  constructor(
    readonly kind: string,
    readonly fields: Record<string, unknown> = {}
  ) {
    Object.assign(this, fields)
  }
  connect(to: FakeNode | FakeParam, output = 0): FakeNode | FakeParam {
    if (to instanceof FakeParam) to.driven.push({ by: this, output })
    else this.feeds.push(to)
    return to
  }
  disconnect(): void {
    this.feeds = []
    this.disconnects++
  }
  start(): void {
    this.started++
  }
  stop(): void {
    this.stopped++
  }
}

interface FakeLap {
  length: number
  sampleRate: number
  data: Float32Array[]
  copyToChannel: (from: Float32Array, channel: number) => void
}

class FakeContext {
  static last: FakeContext | null = null
  currentTime = 0
  sampleRate = 48000
  state = 'running'
  destination = new FakeNode('destination')
  /** Every node made, in order. */
  made: FakeNode[] = []
  /** Every buffer made, in order. */
  laps: FakeLap[] = []
  private wired = new Set<unknown>()
  constructor() {
    FakeContext.last = this
  }
  private make(kind: string, fields: Record<string, unknown> = {}): FakeNode {
    const node = new FakeNode(kind, fields)
    this.made.push(node)
    return node
  }
  createGain(): FakeNode {
    return this.make('gain', { gain: new FakeParam(1) })
  }
  createAnalyser(): FakeNode {
    return this.make('analyser', { fftSize: 2048 })
  }
  /** As a browser does: one source per element, ever. */
  createMediaElementSource(element: unknown): FakeNode {
    if (this.wired.has(element)) throw new Error('InvalidStateError: already connected')
    this.wired.add(element)
    return this.make('source', { element })
  }
  createBiquadFilter(): FakeNode {
    return this.make('filter', { type: 'lowpass', frequency: new FakeParam(350), Q: new FakeParam(1) })
  }
  createDelay(room: number): FakeNode {
    return this.make('delay', { room, delayTime: new FakeParam(0) })
  }
  createChannelSplitter(outputs: number): FakeNode {
    return this.make('splitter', { outputs })
  }
  createBufferSource(): FakeNode {
    return this.make('control', { buffer: null, loop: false })
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeLap {
    const data: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(0))
    const lap: FakeLap = { length, sampleRate, data, copyToChannel: (from, i) => void (data[i] = from) }
    this.laps.push(lap)
    return lap
  }
  resume(): Promise<void> {
    return Promise.resolve()
  }
  close(): Promise<void> {
    return Promise.resolve()
  }
}

const element = (): HTMLMediaElement => ({ volume: 0.3 }) as unknown as HTMLMediaElement
const context = (): FakeContext => FakeContext.last!
const made = (kind: string): FakeNode[] => context().made.filter((n) => n.kind === kind)
/** The node made for this element. */
const sourceOf = (el: HTMLMediaElement): FakeNode => made('source').find((n) => n.fields.element === el)!
/** The clip's gain: what its source feeds. */
const gainOf = (el: HTMLMediaElement): FakeNode => {
  expect(sourceOf(el).feeds).toHaveLength(1)
  return sourceOf(el).feeds[0]
}
/** By identity: two track gains are alike in every field, so an equality check would pass on the wrong one. */
const feedsOnly = (node: FakeNode, to: FakeNode): void => {
  expect(node.feeds).toHaveLength(1)
  expect(node.feeds[0] === to).toBe(true)
}
const writes = (gain: FakeNode): Write[] => (gain.fields.gain as FakeParam).writes

let mixer: PreviewMixer
beforeEach(() => {
  FakeContext.last = null
  vi.stubGlobal('window', { AudioContext: FakeContext })
  mixer = new PreviewMixer()
})
afterEach(() => vi.unstubAllGlobals())

describe('a clip in the preview’s mix', () => {
  it('is one source and one gain, into its track, and the element’s own volume steps aside', () => {
    mixer.attach('other', element(), 'v1')
    const before = context().made.length
    const el = element()
    expect(mixer.attach('c1', el, 'v1')).toBe(true)
    expect(context().made.slice(before).map((n) => n.kind)).toEqual(['source', 'gain'])
    expect(gainOf(el).feeds).toHaveLength(1)
    expect(el.volume).toBe(1)
  })

  it('asked again with the same element and track, nothing is made and nothing is moved', () => {
    const el = element()
    mixer.attach('c1', el, 'v1')
    const before = context().made.length
    const gain = gainOf(el)
    expect(mixer.attach('c1', el, 'v1')).toBe(true)
    expect(context().made).toHaveLength(before)
    expect(gain.disconnects).toBe(0)
    expect(gain.feeds).toHaveLength(1)
  })

  it('a NEW element for a known clip is wired, and the old one’s nodes are taken down', () => {
    const [first, second] = [element(), element()]
    mixer.attach('c1', first, 'v1')
    const oldSource = sourceOf(first)
    const oldGain = gainOf(first)
    expect(mixer.attach('c1', second, 'v1')).toBe(true)
    expect(made('source')).toHaveLength(2)
    expect(oldSource.feeds).toEqual([])
    expect(oldGain.feeds).toEqual([])
    // The levels written from here on reach the new one.
    mixer.setClipGain('c1', 0.2)
    expect(writes(gainOf(second))).toEqual([{ how: 'set', value: 0.2, at: 0 }])
    expect(writes(oldGain)).toEqual([])
  })

  it('forgotten, then attached with a new element, it is in the mix again', () => {
    const [first, second] = [element(), element()]
    mixer.attach('c1', first, 'v1')
    mixer.forget('c1')
    expect(mixer.has('c1')).toBe(false)
    expect(sourceOf(first).feeds).toEqual([])
    expect(mixer.attach('c1', second, 'v1')).toBe(true)
    expect(gainOf(second).feeds).toHaveLength(1)
  })

  it('moved to another track it feeds that track alone, and only its gain’s wire is touched', () => {
    const [here, there, moved] = [element(), element(), element()]
    mixer.attach('a', here, 'v1')
    mixer.attach('b', there, 'v2')
    const [v1] = gainOf(here).feeds
    const [v2] = gainOf(there).feeds
    expect(v1).not.toBe(v2)

    mixer.attach('c1', moved, 'v1')
    const gain = gainOf(moved)
    feedsOnly(gain, v1)
    const before = context().made.length
    expect(mixer.attach('c1', moved, 'v2')).toBe(true)
    feedsOnly(gain, v2)
    expect(context().made).toHaveLength(before)
    expect(sourceOf(moved).disconnects).toBe(0)
    // And back again: the track it is on is remembered from the move, not from the first attach.
    mixer.attach('c1', moved, 'v1')
    feedsOnly(gain, v1)
  })

  it('its first level is written at once and the later ones glide', () => {
    const el = element()
    mixer.attach('c1', el, 'v1')
    context().currentTime = 2
    mixer.setClipGain('c1', 0)
    context().currentTime = 3
    mixer.setClipGain('c1', 0.1)
    mixer.setClipGain('c1', 0.2)
    expect(writes(gainOf(el))).toEqual([
      { how: 'set', value: 0, at: 2 },
      { how: 'glide', value: 0.1, at: 3 },
      { how: 'glide', value: 0.2, at: 3 }
    ])
  })

  it('close() lets every clip go', () => {
    const [a, b] = [element(), element()]
    mixer.attach('a', a, 'v1')
    mixer.attach('b', b, 'v2')
    mixer.close()
    expect(sourceOf(a).feeds).toEqual([])
    expect(sourceOf(b).feeds).toEqual([])
    expect(mixer.has('a')).toBe(false)
  })

  it('an element the browser refuses answers false, and is not counted as in the mix', () => {
    const el = element()
    mixer.attach('c1', el, 'v1')
    expect(mixer.attach('c2', el, 'v1')).toBe(false)
    expect(mixer.has('c2')).toBe(false)
  })
})

/** Everything a voice is made of. A clip with none makes none of these. */
const VOICE_KINDS = ['filter', 'delay', 'splitter', 'control']
const voiceNodes = (): FakeNode[] => context().made.filter((n) => VOICE_KINDS.includes(n.kind))
const param = (node: FakeNode, name: string): FakeParam => node.fields[name] as FakeParam

describe('a clip’s voice in the preview’s mix', () => {
  /** A clip on a track, with its source and its gain taken before any voice is asked for. */
  const clip = (id = 'c1'): { el: HTMLMediaElement; source: FakeNode; gain: FakeNode } => {
    const el = element()
    mixer.attach(id, el, 'v1')
    return { el, source: sourceOf(el), gain: gainOf(el) }
  }

  it('no voice makes no node and touches no wire, however often it is asked', () => {
    const { source, gain } = clip()
    const before = context().made.length
    for (let i = 0; i < 60; i++) {
      mixer.setClipVoice('c1', undefined)
      mixer.restVoices()
    }
    expect(context().made).toHaveLength(before)
    expect(source.disconnects).toBe(0)
    feedsOnly(source, gain)
  })

  it.each(VOICES.filter((v) => v.band).map((v) => v.id))('%s is the preset’s highpass, then its lowpass, then the level', (id) => {
    const { source, gain } = clip()
    mixer.setClipVoice('c1', { id })
    const band = voiceById(id)!.band!
    expect(voiceNodes().map((n) => n.kind)).toEqual(['filter', 'filter'])
    const [high] = source.feeds
    feedsOnly(source, high)
    const [low] = high.feeds
    feedsOnly(high, low)
    feedsOnly(low, gain)
    expect([high, low].map((n) => (n as unknown as { type: string }).type)).toEqual(['highpass', 'lowpass'])
    expect([high, low].map((n) => param(n, 'frequency').value)).toEqual([band.low, band.high])
    expect([high, low].map((n) => param(n, 'Q').value)).toEqual([BAND_Q_DB, BAND_Q_DB])
  })

  it.each(VOICES.filter((v) => !v.band).map((v) => v.id))('%s is two taps driven by one looping lap, and the plain sound is not heard beside them', (id) => {
    const { source, gain } = clip()
    mixer.setClipVoice('c1', { id })
    const delays = made('delay')
    expect(delays).toHaveLength(2)
    // By identity, and nothing else: a wire straight to the gain would be the clip heard twice.
    expect(source.feeds).toHaveLength(2)
    expect(source.feeds.every((n, i) => n === delays[i])).toBe(true)

    const [split] = made('splitter')
    const [control] = made('control')
    expect(made('control')).toHaveLength(1)
    expect(split.fields.outputs).toBe(4)
    feedsOnly(control, split)
    expect((control as unknown as { loop: boolean }).loop).toBe(true)
    expect(control.started).toBe(1)
    delays.forEach((delay, tap) => {
      const [level] = delay.feeds
      feedsOnly(delay, level)
      feedsOnly(level, gain)
      // Delay A, gain A, delay B, gain B: the lap's own order. Their own values add nothing.
      for (const [driven, output] of [[param(delay, 'delayTime'), tap * 2], [param(level, 'gain'), tap * 2 + 1]] as const) {
        expect(driven.value).toBe(0)
        expect(driven.driven).toHaveLength(1)
        expect(driven.driven[0].by === split).toBe(true)
        expect(driven.driven[0].output).toBe(output)
      }
    })

    const loop = pitchShiftLoop(voiceById(id)!.pitch, context().sampleRate)
    const lap = (control as unknown as { buffer: FakeLap }).buffer
    expect(lap.length).toBe(loop.length)
    expect(lap.sampleRate).toBe(context().sampleRate)
    expect(lap.data.every((c, i) => Buffer.from(c.buffer).equals(Buffer.from(loop.channels[i].buffer)))).toBe(true)
    // A delay asked for beyond its room is cut short, which would bend the pitch.
    expect(delays.every((d) => d.fields.room === DELAY_ROOM)).toBe(true)
    expect(loop.maxDelay).toBeLessThan(DELAY_ROOM)
  })

  it('the shifter’s lap is made at the sound card’s rate', () => {
    clip()
    context().sampleRate = 44100
    mixer.setClipVoice('c1', { id: 'deep' })
    expect(context().laps[0].sampleRate).toBe(44100)
    expect(context().laps[0].length).toBe(pitchShiftLoop(voiceById('deep')!.pitch, 44100).length)
  })

  it('one lap serves every clip with that pitch', () => {
    clip('a')
    clip('b')
    mixer.setClipVoice('a', { id: 'deep' })
    mixer.setClipVoice('b', { id: 'deep' })
    expect(made('control')).toHaveLength(2)
    expect(context().laps).toHaveLength(1)
    mixer.setClipVoice('b', { id: 'monster' })
    expect(context().laps).toHaveLength(2)
  })

  it('the same voice again makes nothing and moves nothing', () => {
    const { source } = clip()
    mixer.setClipVoice('c1', { id: 'deep' })
    const [before, wires] = [context().made.length, source.disconnects]
    for (let i = 0; i < 60; i++) mixer.setClipVoice('c1', { id: 'deep' })
    expect(context().made).toHaveLength(before)
    expect(source.disconnects).toBe(wires)
  })

  /** Every node of these is out of the graph, and the control source is stopped once. */
  const gone = (nodes: FakeNode[]): void => {
    expect(nodes.length).toBeGreaterThan(0)
    for (const node of nodes) {
      expect(node.feeds, node.kind).toEqual([])
      expect(node.disconnects, node.kind).toBe(1)
      expect(node.stopped, node.kind).toBe(node.kind === 'control' ? 1 : 0)
    }
  }
  /** The voice's own nodes: those made since, buffers' taps' gains included. */
  const madeBy = (act: () => void): FakeNode[] => {
    const from = context().made.length
    act()
    return context().made.slice(from)
  }

  it('changed, the old one stops and only the new one is wired; None gives the plain wire back', () => {
    const { source, gain } = clip()
    const first = madeBy(() => mixer.setClipVoice('c1', { id: 'chipmunk' }))
    const second = madeBy(() => mixer.setClipVoice('c1', { id: 'phone' }))
    gone(first)
    expect(second.map((n) => n.kind)).toEqual(['filter', 'filter'])
    feedsOnly(source, second[0])
    mixer.setClipVoice('c1', undefined)
    gone(second)
    feedsOnly(source, gain)
    // One source per element, ever: a change rewires it and never makes another.
    expect(made('source')).toHaveLength(1)
  })

  it('forget and close stop it', () => {
    for (const end of [() => mixer.forget('c1'), () => mixer.close()]) {
      mixer = new PreviewMixer()
      const { source } = clip()
      const nodes = madeBy(() => mixer.setClipVoice('c1', { id: 'monster' }))
      end()
      gone(nodes)
      expect(source.feeds).toEqual([])
    }
  })

  it('a new element for the clip starts plain, and is given its voice when asked', () => {
    clip()
    const old = madeBy(() => mixer.setClipVoice('c1', { id: 'deep' }))
    const next = element()
    mixer.attach('c1', next, 'v1')
    gone(old)
    const source = sourceOf(next)
    expect(made('source')).toHaveLength(2)
    expect(source.feeds.map((n) => n.kind)).toEqual(['gain'])
    mixer.setClipVoice('c1', { id: 'deep' })
    expect(source.feeds.map((n) => n.kind)).toEqual(['delay', 'delay'])
  })

  it('moved to another track it keeps its voice', () => {
    const { el, source, gain } = clip()
    const voice = madeBy(() => mixer.setClipVoice('c1', { id: 'radio' }))
    mixer.attach('c1', el, 'v2')
    feedsOnly(source, voice[0])
    feedsOnly(voice[1], gain)
    expect(gain.feeds).toHaveLength(1)
  })

  it('rests half a second after it was last asked for, not sooner, and comes back', () => {
    const { source, gain } = clip()
    context().currentTime = 10
    const nodes = madeBy(() => mixer.setClipVoice('c1', { id: 'deep' }))
    context().currentTime = 11
    mixer.setClipVoice('c1', { id: 'deep' }) // still wanted: the half second starts again
    context().currentTime = 11.2
    mixer.restVoices()
    expect(source.feeds.map((n) => n.kind)).toEqual(['delay', 'delay'])
    context().currentTime = 11.6
    mixer.restVoices()
    gone(nodes)
    feedsOnly(source, gain)
    mixer.setClipVoice('c1', { id: 'deep' as VoiceId })
    expect(source.feeds.map((n) => n.kind)).toEqual(['delay', 'delay'])
  })
})

describe('the preview takes its players down through one door (Preview.tsx, by its source)', () => {
  const preview = readFileSync(resolve(__dirname, '..', '..', 'src/renderer/src/components/Preview.tsx'), 'utf8')
  const count = (pattern: RegExp): number => [...preview.matchAll(pattern)].length
  const between = (from: string, to: string): string => {
    expect(preview.split(from), from).toHaveLength(2)
    const at = preview.indexOf(from)
    const end = preview.indexOf(to, at)
    expect(end, to).toBeGreaterThan(at)
    return preview.slice(at, end)
  }

  it('dropPooled tells the mixer, and the sweep of deleted clips goes through it', () => {
    const drop = between('const dropPooled = useCallback(', '\n  }, [')
    expect(drop).toContain('mixer.current.forget(clipId)')
    expect(drop).toContain('pool.current.delete(clipId)')
    expect(drop).toContain('closePlayer(element)')
    const sweep = between('// Discard elements for clips that no longer exist', 'forgetStacks(new Set(')
    expect(sweep).toContain('dropPooled(clipId, element)')
  })

  it('every clip whose level is written is asked for its voice first, and the rest rest once a sync', () => {
    const sync = between('const syncMedia = useCallback(', '[project, fps, clipGainAt, scrubAudio]')
    const lines = sync.split('\n').map((l) => l.trim())
    const levels = lines.flatMap((l, i) => (l.includes('mixer.current.setClipGain(') ? [i] : []))
    expect(levels).toHaveLength(2)
    for (const at of levels) expect(lines[at - 1]).toBe('mixer.current.setClipVoice(clip.id, clip.voice)')
    // Nowhere else in the file is a level written without one.
    expect(count(/mixer\.current\.setClipGain\(/g)).toBe(2)
    // After both loops, so a clip asked for in this sync is never taken down by it.
    expect(count(/mixer\.current\.restVoices\(\)/g)).toBe(1)
    expect(sync).toMatch(/\n {6}\}\n\n {6}mixer\.current\.restVoices\(\)\n {4}\},\n/)
  })

  it('a sound whose file was found again goes by the same door, and its new element joins the mix (Round 10, item 10.9)', () => {
    const sounds = between('let element = elements.get(clip.id)', 'mixer.current.attach(clip.id, element, clip.trackId)')
    expect(sounds).toMatch(
      /if \(element && playerStale\(madeFrom\.get\(element\), asset\.path, asset\.offline\)\) \{\s+closePlayer\(element\)\s+elements\.delete\(clip\.id\)\s+mixer\.current\.forget\(clip\.id\)\s+element = undefined\s+\}\s+if \(!element\) \{/
    )
    expect(sounds).toMatch(/elements\.set\(clip\.id, element\)\s+madeFrom\.set\(element, \{ path: asset\.path, offline: asset\.offline === true \}\)/)
  })

  it('a player goes in one order (pause, no src, load, out of the page), and never by an empty src', () => {
    const close = between('function closePlayer(', '\n}\n')
    expect(close).toMatch(/element\.pause\(\)\s+element\.removeAttribute\('src'\)\s+element\.load\(\)\s+element\.remove\(\)/)
    expect(count(/\.src = ''/g)).toBe(0)
    // The sound pool's own loop uses it too, and still tells the mixer.
    expect(preview).toMatch(/if \(wanted\.has\(id\)\) continue\s+closePlayer\(element\)\s+elements\.delete\(id\)\s+mixer\.current\.forget\(id\)/)
  })
})
