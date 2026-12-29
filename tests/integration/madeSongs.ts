import { writeFileSync } from 'node:fs'

/**
 * Songs made in the test, so that where their beats, their bars and their hits
 * lie is known. No recording of anybody's is needed, or allowed here.
 */

/** What the reader decodes to: written at another rate every sound would be moved by the converter. */
export const RATE = 22050

const TURN = 2 * Math.PI

/** Chance that is the same on every run. */
export function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const sound = (seconds: number, at: (t: number) => number): Float64Array => Float64Array.from({ length: Math.floor(seconds * RATE) }, (_, i) => at(i / RATE))

/** The four chords every song goes through, their lowest notes. */
export const ROOTS = [110, 87.3, 130.8, 98]

export class Made {
  readonly x: Float64Array
  private readonly next: () => number
  private readonly kept = new Map<string, Float64Array>()

  constructor(
    readonly seconds: number,
    seed = 7
  ) {
    this.x = new Float64Array(Math.floor(seconds * RATE))
    this.next = dice(seed)
  }

  put(at: number, what: Float64Array, loud = 1): void {
    const first = Math.round(at * RATE)
    for (let i = 0; i < what.length && first + i < this.x.length; i++) this.x[first + i] += what[i] * loud
  }

  /** Made once and played again: a chord is a dozen tones long. */
  private once(name: string, make: () => Float64Array): Float64Array {
    const made = this.kept.get(name) ?? make()
    this.kept.set(name, made)
    return made
  }

  kick = (at: number, loud = 1): void =>
    this.put(at, this.once('kick', () => {
      let turned = 0
      return sound(0.35, (t) => {
        turned += (48 + 110 * Math.exp(-t / 0.025)) / RATE
        return 0.95 * Math.sin(TURN * turned) * Math.min(1, t / 0.001) * Math.exp(-t / 0.11)
      })
    }), loud)

  snare = (at: number, loud = 1): void =>
    this.put(at, sound(0.25, (t) => (0.95 * (this.next() * 2 - 1) * Math.exp(-t / 0.06) + 0.35 * Math.sin(TURN * 190 * t) * Math.exp(-t / 0.05)) * Math.min(1, t / 0.001)), loud)

  hat = (at: number, loud = 1, long = 0.025): void => {
    let before = 0
    this.put(at, sound(long * 6, (t) => {
      const noise = this.next() * 2 - 1
      const high = noise - before
      before = noise
      return 0.3 * high * Math.min(1, t / 0.0005) * Math.exp(-t / long)
    }), loud)
  }

  /** A skin drum: deep at 75 Hz, light at 330. */
  drum = (at: number, hz: number, long: number, loud = 1): void =>
    this.put(at, this.once(`drum ${hz} ${long}`, () => {
      let turned = 0
      return sound(0.5, (t) => {
        turned += (hz * (1 + 0.35 * Math.exp(-t / 0.02))) / RATE
        return Math.sin(TURN * turned) * Math.min(1, t / 0.0015) * Math.exp(-t / long)
      })
    }), loud)

  bass = (at: number, hz: number, long: number, loud = 1): void =>
    this.put(at, this.once(`bass ${hz} ${long}`, () => sound(long, (t) => 0.22 * [1, 2, 3].reduce((sum, k) => sum + Math.sin(TURN * hz * k * t) / k, 0) * Math.min(1, t / 0.008) * Math.min(1, (long - t) / 0.03))), loud)

  chord = (at: number, root: number, long: number, loud = 1, attack = 0.05, release = 0.2): void =>
    this.put(at, this.once(`chord ${root} ${long} ${attack}`, () => {
      const tones = [1, 1.26, 1.498, 2].flatMap((r) => [1, 2, 3].map((k) => ({ hz: root * r * k, of: k ** -1.3, from: this.next() * TURN })))
      return sound(long + release, (t) => 0.07 * tones.reduce((sum, { hz, of, from }) => sum + of * Math.sin(TURN * hz * t + from), 0) * Math.min(1, t / attack) ** 1.2 * Math.min(1, Math.max(0, (long + release - t) / release)))
    }), loud)

  /** The blow of a trailer: a deep drum that rings, and the noise of it. */
  boom = (at: number, loud = 1): void => {
    let turned = 0
    let dull = 0
    this.put(at, sound(2.4, (t) => {
      turned += (34 + 50 * Math.exp(-t / 0.08)) / RATE
      dull += 0.4 * (this.next() * 2 - 1 - dull)
      return (0.9 * Math.sin(TURN * turned) * Math.exp(-t / 0.7) + 0.9 * dull * Math.exp(-t / 0.35)) * Math.min(1, t / 0.003)
    }), loud)
  }

  /** A melody whose notes begin where a singer puts them, beside every beat. */
  voice(from: number, to: number, loud = 1): void {
    for (let at = from; at < to; ) {
      const long = 0.3 + this.next()
      const hz = 220 * [1, 1.122, 1.26, 1.498, 1.682, 2][Math.floor(this.next() * 6)]
      this.put(at, sound(long, (t) => 0.12 * (Math.sin(TURN * hz * t) + 0.6 * Math.sin(TURN * 2 * hz * t)) * Math.min(1, t / 0.05) * Math.min(1, (long - t) / 0.05)), loud)
      at += long + this.next() * 0.3
    }
  }

  /** Pressed against the top, as a song that is sold is. `loud`: the whole of it, afterwards. */
  write(path: string, loud = 1): string {
    const sorted = Float64Array.from(this.x, Math.abs).sort()
    const top = sorted[Math.floor(sorted.length * 0.995)] || 1
    const data = Buffer.alloc(44 + this.x.length * 2)
    data.write('RIFF', 0)
    data.writeUInt32LE(36 + this.x.length * 2, 4)
    data.write('WAVEfmt ', 8)
    data.writeUInt32LE(16, 16)
    data.writeUInt16LE(1, 20)
    data.writeUInt16LE(1, 22)
    data.writeUInt32LE(RATE, 24)
    data.writeUInt32LE(RATE * 2, 28)
    data.writeUInt16LE(2, 32)
    data.writeUInt16LE(16, 34)
    data.write('data', 36)
    data.writeUInt32LE(this.x.length * 2, 40)
    for (let i = 0; i < this.x.length; i++) data.writeInt16LE(Math.round(Math.tanh((this.x[i] / top) * 0.8) * 0.95 * loud * 32767), 44 + i * 2)
    writeFileSync(path, data)
    return path
  }
}

/** The beats of an even speed, from `start` to the end. */
export const evenBeats = (bpm: number, seconds: number, start: number): number[] =>
  Array.from({ length: Math.floor((seconds - start - 0.2) / (60 / bpm)) }, (_, i) => start + (i * 60) / bpm)

export interface Band {
  seconds: number
  drums?: 'rock' | 'breaks' | 'waltz' | 'loud between' | 'four on the floor'
  /** Which of the first beats begins a bar. */
  first?: number
  voice?: boolean
}

/** A band on these beats: drums, a bass, and a chord for each bar. Its bars are given back. */
export function band(beats: readonly number[], { seconds, drums = 'rock', first = 0, voice = false }: Band): { song: Made; bars: number[] } {
  const song = new Made(seconds)
  const per = drums === 'waltz' ? 3 : 4
  for (let i = 0; i < beats.length; i++) {
    const at = beats[i]
    const gap = i + 1 < beats.length ? beats[i + 1] - at : at - beats[i - 1]
    const place = (((i - first) % per) + per) % per
    const root = ROOTS[(((Math.floor((i - first) / per) % 4) + 4) % 4)]
    if (drums === 'rock') {
      if (place % 2 === 0) song.kick(at, place === 0 ? 1 : 0.85)
      else song.snare(at)
      song.hat(at, 0.8)
      song.hat(at + gap / 2, 0.55)
    } else if (drums === 'breaks') {
      if (place === 0) song.kick(at)
      if (place === 2) song.kick(at + gap / 2, 0.95)
      if (place % 2 === 1) song.snare(at, 1.1)
      song.hat(at, 0.7)
      song.hat(at + gap / 2, 0.7)
    } else if (drums === 'waltz') {
      if (place === 0) song.kick(at)
      else song.snare(at, 0.35)
      song.hat(at, 0.4)
    } else if (drums === 'loud between') {
      song.kick(at, 0.75)
      song.hat(at + gap / 2, 2.6, 0.07)
      if (place % 2 === 1) song.snare(at, 0.45)
    } else {
      song.kick(at)
      song.hat(at + gap / 2, 0.9)
      if (place % 2 === 1) song.snare(at, 0.5)
    }
    song.bass(at, root / 2, +(gap * 0.9).toFixed(3), place === 0 ? 1 : 0.7)
    if (place === 0) song.chord(at, root, +(gap * per * 0.97).toFixed(3))
  }
  if (voice) song.voice(1, seconds - 1)
  return { song, bars: beats.filter((_, i) => i >= first && (i - first) % per === 0) }
}

/**
 * The rhythm of most dance music from the Caribbean: a kick on every beat, a
 * snare on 3/4 and on 1 1/2 of each two. It pulls as hard at three halves of
 * its speed as at its own.
 */
export function threeThreeTwo(bpm: number, seconds: number): { song: Made; beats: number[]; bars: number[] } {
  const song = new Made(seconds)
  const beats = evenBeats(bpm, seconds, 0.4)
  const gap = 60 / bpm
  beats.forEach((at, i) => {
    song.kick(at, 0.9)
    if (i % 2 === 0) {
      song.snare(at + 0.75 * gap, 0.7)
      song.snare(at + 1.5 * gap, 0.7)
    }
    if (i % 4 === 0) {
      song.bass(at, 55, +(gap * 3.5).toFixed(3), 0.9)
      song.chord(at, 2 * ROOTS[(i / 4) % 4], +(gap * 3.5).toFixed(3), 0.7)
    }
  })
  song.voice(2, seconds - 1)
  return { song, beats, bars: beats.filter((_, i) => i % 4 === 0) }
}

/** A dhol in six, swung: a beat is three eighths long, deep on the beat and lighter on its last third. */
export function dholInSix(bpm: number, seconds: number): { song: Made; beats: number[] } {
  const song = new Made(seconds)
  const beats = evenBeats(bpm, seconds, 0.3)
  const third = 20 / bpm
  beats.forEach((at, i) => {
    song.drum(at, 75, 0.18, i % 2 === 0 ? 1 : 0.8)
    song.drum(at + 2 * third, 75, 0.1, 0.6)
    song.drum(at + third, 330, 0.05, 0.45)
    song.drum(at + 2 * third, 330, 0.05, 0.4)
    song.hat(at, 0.6)
  })
  song.voice(2, seconds - 1)
  return { song, beats }
}

/** Long chords that come in at no even distance, with blows at these moments. */
export function noBeat(seconds: number, blows: readonly number[], seed: number): Made {
  const song = new Made(seconds, seed)
  const next = dice(seed + 1)
  for (let at = 0; at < seconds; ) {
    const long = 2.1 + 3 * next()
    song.chord(at, ROOTS[Math.floor(next() * 4)], +long.toFixed(2), 1.2, +(0.25 + 0.6 * next()).toFixed(2), 0.8)
    at += long * 0.93
  }
  for (const at of blows) song.boom(at, 0.7 + 0.4 * next())
  return song
}

/** A trailer: a pulse, and blows at these moments, each after `quiet` seconds of nothing. */
export function trailer(bpm: number, seconds: number, blows: readonly { at: number; quiet: number }[]): Made {
  const song = new Made(seconds)
  const silent = (t: number): boolean => blows.some(({ at, quiet }) => t > at - quiet - 0.02 && t < at - 0.02)
  evenBeats(bpm, seconds, 0.25).forEach((at, i) => {
    for (const [t, loud] of [[at, 1.3], [at + 30 / bpm, 0.8]] as const) if (!silent(t)) song.chord(t, 2 * ROOTS[Math.floor(i / 8) % 4], 0.1, loud, 0.012, 0.07)
    if (!silent(at) && i % 4 === 0) song.kick(at, 0.5)
  })
  for (const { at } of blows) {
    song.boom(at)
    song.chord(at, 55, 1.6, 3, 0.03, 0.6)
  }
  return song
}
