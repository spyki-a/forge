import { describe, expect, it } from 'vitest'
import { LONG_PAUSE, levelMeter, quietIn, sameMoment, type Quiet } from '../src/shared/levels'

/*
 * Where nobody speaks in a sound (src/shared/levels.ts), on made-up talks: a
 * room of its own loudness, a voice that is on for as long as each word, and
 * whatever else a test lays between. The levels are read by main from a file:
 * tests/integration/levels.int.test.ts.
 */

const RATE = 16000
type Sound = { from: number; to: number; db: number; kind?: 'voice' | 'noise' | 'music' }

/** The same sound every time. */
function noise(): () => number {
  let seed = 7
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return (seed / 0x7fffffff) * 2 - 1
  }
}

/** Sounds over a room. Every level is the mean one, in decibels under full. */
function made(seconds: number, room: number, sounds: Sound[]): Uint8Array {
  const next = noise()
  const loud = (db: number): number => 32768 * 10 ** (db / 20)
  const samples = Float64Array.from({ length: seconds * RATE }, () => next() * Math.sqrt(3) * loud(room))
  for (const { from, to, db, kind = 'voice' } of sounds) {
    for (let i = Math.round(from * RATE); i < Math.round(to * RATE); i++) {
      const t = i / RATE
      // A voice is syllables of a fifth of a second, a song notes that die away.
      const wave =
        kind === 'noise' ? next() * Math.sqrt(3)
        : kind === 'music' ? Math.sin(t * 2 * Math.PI * [220, 277, 330][Math.floor(t * 2) % 3]) * 2.2 * Math.exp(-2 * ((t * 2) % 1))
        : (Math.sin(t * 2 * Math.PI * 140) + 0.5 * Math.sin(t * 2 * Math.PI * 700)) * (0.9 + 0.4 * Math.sin(t * 2 * Math.PI * 5))
      samples[i] += wave * loud(db)
    }
  }
  const meter = levelMeter(RATE)
  // In pieces of an odd length, as a program hands them on.
  const all = Int16Array.from(samples, (v) => Math.max(-32768, Math.min(32767, Math.round(v))))
  for (let i = 0; i < all.length; i += 1777) meter.hear(all.subarray(i, i + 1777))
  return meter.levels()
}

const word = (from: number, to: number, confidence: number | null = 0.9): { startMs: number; endMs: number; confidence: number | null } => ({ startMs: from * 1000, endMs: to * 1000, confidence })
const SPOKEN = [{ from: 1, to: 3 }, { from: 5, to: 7 }, { from: 7.4, to: 9 }]
const spoken = (db: number): Sound[] => SPOKEN.map((s) => ({ ...s, db }))
/** The words as a transcriber times them: each lasts until the next one. */
const WORDS = [word(0.4, 3), word(3, 7), word(7, 9)]
/** The pauses of SPOKEN in ten seconds: before it, in it and after it, and not the .4 s in which nobody waits. */
const PAUSES = [[0, 1], [3, 5], [9, 10]]
/** Those that are as long as a pause. */
const seen = (quiet: Quiet[] | null): number[][] | null => quiet && quiet.filter((q) => q.to - q.from >= LONG_PAUSE - 0.01).map((q) => [q.from, q.to].map((s) => Math.round(s * 10) / 10))

describe('the levels of a sound', () => {
  it('are one each hundredth of a second, in half decibels under full, and nothing at all is the quietest there is', () => {
    const meter = levelMeter(RATE)
    meter.hear(new Int16Array(RATE).fill(32767))
    meter.hear(new Int16Array(RATE))
    const levels = meter.levels()
    expect(levels).toHaveLength(200)
    expect([levels[10], levels[150]]).toEqual([0, 255])
    expect(made(1, -40, [])[50] / 2).toBeCloseTo(40, -0.5)
  })

  it('of a file without sound are none, and so are its pauses', () => {
    expect(levelMeter(RATE).levels()).toHaveLength(0)
    expect(quietIn(new Uint8Array(), WORDS)).toEqual([])
    expect(quietIn(new Uint8Array(), [])).toEqual([])
  })
})

describe('where nobody speaks', () => {
  it('is found in a quiet room, in a loud one, and with a voice that is quiet itself', () => {
    for (const [voice, room] of [[-38, -66], [-20, -80], [-38, -52], [-55, -75], [-30, -42]]) expect(seen(quietIn(made(10, room, spoken(voice)), WORDS))).toEqual(PAUSES)
  })

  it('is not guessed where the room is as loud as the voice, and nobody is told that there is none', () => {
    expect(quietIn(made(10, -40, spoken(-38)), WORDS)).toBeNull()
    expect(quietIn(made(10, -34, spoken(-32)), WORDS)).toBeNull()
  })

  it('is found however short it is, but not between two syllables', () => {
    const talk = (rest: number): number => quietIn(made(7, -66, [{ from: 0, to: 3, db: -38 }, { from: 3 + rest, to: 6, db: -38 }]), [word(0, 3), word(3, 6)])!.filter((q) => q.from < 5).length
    expect([0.05, 0.3, 0.8].map(talk)).toEqual([0, 1, 1])
  })

  it('a click in a pause does not end it, a short word does', () => {
    const levels = (s: Sound): Uint8Array => made(10, -66, [...spoken(-38), s])
    expect(seen(quietIn(levels({ from: 4, to: 4.03, db: -30, kind: 'noise' }), WORDS))).toEqual(PAUSES)
    for (const to of [4.2, 4.09]) expect(seen(quietIn(levels({ from: 4, to, db: -38 }), WORDS))).toEqual([[0, 1], [3, 4], [Math.round(to * 10) / 10, 5], [9, 10]])
  })

  it('a breath that is hardly louder than the room belongs to the pause it is taken in', () => {
    const levels = (db: number): Uint8Array => made(10, -66, [...spoken(-38), { from: 4.2, to: 4.8, db, kind: 'noise' }])
    expect(seen(quietIn(levels(-61), [word(0.4, 3), word(4.9, 7), word(7, 9)]))).toEqual(PAUSES)
    expect(seen(quietIn(levels(-54), [word(0.4, 3), word(4.9, 7), word(7, 9)]))).toEqual([[0, 1], [3, 4.2], [9, 10]])
  })

  it('nobody is cut off for being quiet: a second person further off, or a whisper, of whom no word was written down', () => {
    // Syllables with a hair of nothing between them, for two seconds of a pause of five.
    const said = (syllable: number, rest: number, db: number, kind: Sound['kind']): Sound[] =>
      Array.from({ length: Math.round(2 / (syllable + rest)) }, (_, i) => ({ from: 4.5 + i * (syllable + rest), to: 4.5 + i * (syllable + rest) + syllable, db, kind }))
    const words = [word(0.4, 3), word(8, 11)]
    const quiet = (more: Sound[], room = -66): number[][] | null => seen(quietIn(made(12, room, [{ from: 1, to: 3, db: -38 }, { from: 8, to: 11, db: -38 }, ...more]), words))
    expect(quiet([])).toEqual([[0, 1], [3, 8], [11, 12]])
    for (const [db, room] of [[-48, -66], [-52, -66], [-56, -72], [-58, -76]] as const) {
      expect(quiet(said(0.22, 0.08, db, 'voice'), room), `${db}`).toEqual([[0, 1], [3, 4.5], [6.5, 8], [11, 12]])
      expect(quiet(said(0.15, 0.1, db, 'noise'), room), `${db}, whispered`).toEqual([[0, 1], [3, 4.5], [6.4, 8], [11, 12]])
    }
    // Each piece as short as a click.
    expect(quiet(said(0.04, 0.05, -54, 'noise'))).toEqual([[0, 1], [3, 4.5], [6.4, 8], [11, 12]])
  })

  it('and a file whose silence was made has pauses though its room is nothing at all', () => {
    expect(seen(quietIn(made(10, -120, [...spoken(-38), { from: 4, to: 4.5, db: -80, kind: 'noise' }]), WORDS))).toEqual(PAUSES)
  })

  it('nor does a word hold one that the transcriber lets last through all of it', () => {
    const lips: Sound = { from: 4, to: 4.05, db: -52, kind: 'noise' }
    const levels = made(10, -66, [...spoken(-38), lips])
    expect(seen(quietIn(levels, [word(1, 2.7), word(2.7, 4.9), word(4.9, 9)]))).toEqual(PAUSES)
    expect(seen(quietIn(levels, [word(1, 3), word(3.1, 5.3), word(5.3, 9)]))).toEqual(PAUSES)
  })

  it('the t a word ends with is a part of the word, and the p that begins one', () => {
    // .15 s of nothing before the t, .06 s after the p.
    const t = made(10, -66, [...spoken(-38), { from: 3.15, to: 3.17, db: -45, kind: 'noise' }])
    expect(seen(quietIn(t, WORDS))).toEqual([[0, 1], [3.2, 5], [9, 10]])
    const p = made(10, -66, [...spoken(-38), { from: 4.92, to: 4.94, db: -45, kind: 'noise' }])
    expect(quietIn(p, WORDS)![1].to).toBeCloseTo(4.92, 1)
  })

  it('a word that was heard clearly and lies whole in the quiet was said quietly: nothing of it is cut', () => {
    const levels = made(10, -66, spoken(-38))
    const more = (w: ReturnType<typeof word>): number[][] | null => seen(quietIn(levels, [...WORDS, w]))
    expect(more(word(3.8, 4.2))).toEqual([[0, 1], [9, 10]])
    expect(more(word(3.8, 4.2, null))).toEqual([[0, 1], [9, 10]])
    // One it doubted it may have made up, and one beside the voice has its time a little out.
    expect(more(word(3.8, 4.2, 0.3))).toEqual(PAUSES)
    expect(more(word(4.82, 4.95))).toEqual(PAUSES)
    expect(more(word(3.05, 3.12))).toEqual(PAUSES)
  })

  it('under a song of the same file is found only where the song is hardly heard', () => {
    const song = (db: number): Uint8Array => made(10, -70, [...spoken(-30), { from: 0, to: 10, db, kind: 'music' }])
    expect(seen(quietIn(song(-68), WORDS))).toEqual(PAUSES)
    // Never a piece of somebody speaking.
    for (const db of [-60, -55, -50, -45, -40, -35, -30]) for (const q of quietIn(song(db), WORDS) ?? []) for (const s of SPOKEN) expect(Math.min(q.to, s.to) - Math.max(q.from, s.from)).toBeLessThan(0.1)
  })
})

describe('the same moment heard twice', () => {
  /** Words as long and as far apart as they come, from .5 s on. */
  function talk(seed: number, seconds: number, db = -20): Sound[] {
    const out: Sound[] = []
    for (let [t, i] = [0.5, seed]; t < seconds - 1; i++) {
      const long = 0.15 + ((i * 37) % 11) / 20
      out.push({ from: t, to: t + long, db: db - ((i * 7) % 9) })
      t += long + ((i * 53) % 7 === 0 ? 0.9 : 0.04 + ((i * 29) % 5) / 40)
    }
    return out
  }
  const under = (sounds: Sound[], more: Sound[]): Sound[] => [...sounds, ...more]
  const later = (sounds: Sound[], by: number, quieter: number): Sound[] => sounds.map((s) => ({ ...s, from: s.from + by, to: s.to + by, db: s.db - quieter }))
  const song: Sound = { from: 0, to: 30, db: -26, kind: 'music' }
  const said = talk(1, 30)
  const camera = made(30, -62, said)

  it('is known by a recorder that is quieter, in a louder room, and began earlier or later', () => {
    for (const [by, quieter, room] of [[0.12, 9, -50], [0, 14, -52], [2.5, -6, -58]]) {
      const recorder = made(33, room, later(said, by, quieter))
      expect(sameMoment(camera, recorder, by)).toBeCloseTo(by, 1)
      // Laid by hand against the talk it is a few frames off, and it is told by how much.
      expect(sameMoment(camera, recorder, by + 0.2)).toBeCloseTo(by, 1)
      expect(sameMoment(camera, recorder, by + 0.6)).toBeNull()
    }
  })

  it('is no song, no other talk, no voice in a song, and not the song that both of them have', () => {
    const others = { 'a song': made(30, -70, [song]), 'another talk': made(30, -60, talk(40, 30)), 'a voice in a song': made(30, -70, under(talk(23, 30, -22), [song])) }
    for (const [name, other] of Object.entries(others)) expect(sameMoment(camera, other, 0), name).toBeNull()
    // The song was playing in the room, or is in the file already.
    expect(sameMoment(made(30, -62, under(said, [song])), others['a song'], 0)).toBeNull()
    // As loud as the voice it is told for it, and there no pause is found in the talk: nothing is cut.
    const loud = made(30, -62, under(said, [{ ...song, db: -20 }]))
    expect([sameMoment(loud, others['a song'], 0), (quietIn(loud, []) ?? []).filter((q) => q.to - q.from >= LONG_PAUSE)]).toEqual([0, []])
  })

  it('is not told by a few seconds, or by nothing', () => {
    const recorder = made(30, -50, later(said, 0, 9))
    expect(sameMoment(camera.subarray(0, 250), recorder, 0)).toBeNull()
    for (const none of [new Uint8Array(), new Uint8Array(3000).fill(255), new Uint8Array(3000).fill(90)]) expect([sameMoment(camera, none, 0), sameMoment(none, camera, 0)]).toEqual([null, null])
    expect(sameMoment(camera, recorder, 100)).toBeNull()
  })
})
