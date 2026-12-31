import { beforeEach, describe, expect, it, vi } from 'vitest'
import { probeFilmEnd } from '../src/main/ffmpeg/probe'

/*
 * What ffprobe is asked for where a film's clips are cut (probe.ts `stillsAt`),
 * and what is left when it does not answer. ffprobe is played here; what the
 * real one says of real films is tests/integration/filmEnd.int.test.ts.
 */

type Done = (err: Error | null, stdout: string) => void
const asked = vi.hoisted(() => ({ calls: [] as { args: string[]; timeout: number }[], answer: (() => null) as (place: string, call: number) => string | null }))
vi.mock('node:child_process', () => ({
  execFile: (_file: string, args: string[], options: { timeout: number }, done: Done) => {
    asked.calls.push({ args, timeout: options.timeout })
    if (args.includes('-show_format')) return done(null, JSON.stringify({ format: { start_time: '0', duration: '1000' }, streams: [] }))
    const said = asked.answer(args[args.indexOf('-read_intervals') + 1], asked.calls.length)
    return said === null ? done(new Error('no answer'), '') : done(null, said)
  }
}))

/** A film of 30 pictures a second to 1 s, one at 900 s, and its last at 999. */
const packets = [...Array.from({ length: 31 }, (_, i) => i / 30), 900, 999]
/** What ffprobe reads of it for these places: each from its only key frame on. */
const film = (places: string): string =>
  places.split(',').map((place) => {
    const end = Number(place.split('%')[1] || Infinity)
    return packets.filter((at) => at < end).map((at, i) => `${at},${at},100,${i === 0 ? 'K__' : '___'}`).join('\n')
  }).join('\n')
/** The same of a film with a key frame at each of `keys`. */
const keyed = (times: readonly number[], keys: readonly number[]) => (asking: string): string =>
  asking.split(',').map((place) => {
    const [from, to] = place.split('%').map(Number)
    const key = Math.max(...keys.filter((at) => at <= from))
    return times.filter((at) => at >= key && at < (to || Infinity)).map((at) => `${at},${at},100,${keys.includes(at) ? 'K__' : '___'}`).join('\n')
  }).join('\n')
const places = (): string[] => asked.calls.slice(2).map(({ args }) => args[args.indexOf('-read_intervals') + 1])

describe('what is on where a film is cut', () => {
  beforeEach(() => {
    asked.calls.length = 0
    asked.answer = film
  })

  it('is asked for with no more on a command line than Windows takes, however many cuts there are', async () => {
    const cuts = Array.from({ length: 1700 }, (_, i) => 2 + i / 2)
    const end = await probeFilmEnd('/a/film.mp4', false, undefined, cuts)
    expect(end).toEqual({ last: 999, stills: [{ on: 1, next: 900, open: 1 }] })
    expect(places().length).toBeGreaterThan(3)
    for (const { args } of asked.calls) expect(args.join(' ').length).toBeLessThan(25_000)
  })

  it('takes no picture that was read for another cut for the next one', async () => {
    // Behind 1 s the next comes at 100 s; what is read for 950 s begins at 900.
    asked.answer = keyed([0, 0.5, 1, 100, 900, 999], [0, 900])
    const { stills = [] } = (await probeFilmEnd('/a/film.mp4', false, undefined, [2, 950]))!
    expect([...stills].sort((a, b) => a.on - b.on)).toEqual([{ on: 1, next: 100, open: 1 }, { on: 900, next: 999, open: 900 }])
  })

  it('is asked for once, over all of them, where each place is too much', async () => {
    asked.answer = (place) => (place.includes(',') ? null : film(place))
    const end = await probeFilmEnd('/a/film.mp4', false, undefined, [2, 40, 700])
    expect(end).toEqual({ last: 999, stills: [{ on: 1, next: 900, open: 1 }] })
  })

  it('takes nothing away from the film’s end when it is not answered, and keeps what was found', async () => {
    asked.answer = (place, call) => (call <= 2 ? film(place) : null)
    expect(await probeFilmEnd('/a/film.mp4', false, undefined, [2])).toEqual({ last: 999 })
    // The second question of two: of 0.5 s nothing is said, and of the pause behind 1 s only from further on.
    asked.calls.length = 0
    const slow = [0, 0.4, 0.8, 900, 999]
    asked.answer = (place, call) => (call > 3 ? null : place.split(',').map((p) => slow.filter((at) => at < Number(p.split('%')[1] || Infinity)).map((at, i) => `${at},${at},100,${i === 0 ? 'K__' : '___'}`).join('\n')).join('\n'))
    expect(await probeFilmEnd('/a/film.mp4', false, undefined, [0.5, 3])).toEqual({ last: 999, stills: [{ on: 0.4, next: 0.8, open: 0.4 }] })
  })

  it('has one limit for all its questions together', async () => {
    let now = 1_000
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
    asked.answer = (place) => ((now += 4_000), film(place))
    await probeFilmEnd('/a/film.mp4', false, undefined, [2], 15_000)
    clock.mockRestore()
    expect(asked.calls.slice(2).map(({ timeout }) => timeout)).toEqual([15_000, 11_000, 7_000, 3_000])
  })
})
