import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IN_STEP, LONGEST_WAIT, playersInStep, type PlayedPlayer } from '../../src/renderer/src/playersInStep'

/**
 * A made-up film that needs `slow` ms for a jump and shows nothing until it is
 * there, as a browser's player does. One picture of the window is 1/60 s.
 */
class Film implements PlayedPlayer {
  readyState = 2
  error: unknown = null
  speed = 1
  jumps = 0
  private at = 0
  private there = -1
  constructor(private readonly slow: number, private now = 0) {}
  get currentTime(): number { return this.at }
  set currentTime(seconds: number) {
    this.at = seconds
    this.jumps++
    this.there = this.now + this.slow
    this.readyState = 1
  }
  get seeking(): boolean { return this.there >= 0 }
  pass(ms: number): void {
    this.now += ms
    if (this.there < 0) this.at += (ms / 1000) * this.speed
    else if (this.now >= this.there) { this.there = -1; this.readyState = 2 }
  }
}

const PICTURE = 1000 / 60

/** Plays it for so long against a clock that began `ahead` seconds before it. */
function played(film: Film, { ahead, seconds = 5, speed = 1, heard = false }: { ahead: number; seconds?: number; speed?: number; heard?: boolean }) {
  const players = playersInStep<Film>()
  const seen = { black: 0, kept: 0, speeds: new Set<number>() }
  let [now, off] = [0, 0]
  while (now < seconds * 1000) {
    const clock = ahead + (now / 1000) * speed
    film.speed = players.lead(film, clock, speed, heard, now)
    seen.speeds.add(film.speed)
    const waits = players.waits(film, now)
    if (film.readyState < 2) waits ? seen.kept++ : seen.black++
    film.pass(PICTURE)
    now += PICTURE
    off = ahead + (now / 1000) * speed - film.currentTime
  }
  return { ...seen, off }
}

describe('a player that is out of step while the edit plays', () => {
  it('is left alone where nobody sees it', () => {
    const film = new Film(300)
    const seen = played(film, { ahead: IN_STEP - 0.01 })
    expect([film.jumps, [...seen.speeds], seen.black]).toEqual([0, [1], 0])
  })

  it('makes up for a little by its speed, without a jump, and then plays as it should', () => {
    for (const ahead of [0.3, -0.3]) {
      const film = new Film(300)
      const seen = played(film, { ahead })
      expect(film.jumps).toBe(0)
      expect(Math.abs(seen.off)).toBeLessThan(0.05)
      expect(film.speed).toBe(1)
      expect(Math.max(...seen.speeds) > 1).toBe(ahead > 0)
      expect(Math.min(...seen.speeds) < 1).toBe(ahead < 0)
    }
  })

  it('jumps once where it is far off, though its film needs longer for a jump than the clock forgives', () => {
    for (const slow of [100, 300, 700]) {
      const film = new Film(slow)
      const seen = played(film, { ahead: 3 })
      // It was sent on again before it had arrived, for as long as it played: never in step, and black.
      expect(film.jumps, `${slow} ms`).toBe(1)
      expect(seen.black, `${slow} ms`).toBe(0)
      expect(Math.abs(seen.off), `${slow} ms`).toBeLessThan(IN_STEP)
      // One that is heard makes up for nothing by its speed: the second jump is led by the first.
      const heard = new Film(slow)
      expect(Math.abs(played(heard, { ahead: 3, heard: true }).off), `${slow} ms, heard`).toBeLessThan(IN_STEP)
      expect(heard.jumps, `${slow} ms, heard`).toBeLessThanOrEqual(2)
    }
  })

  it('is sent to where the clock will be, once it is known how long its film takes', () => {
    const players = playersInStep<Film>()
    const film = new Film(400)
    players.lead(film, 3, 2, true, 0)
    expect(film.currentTime).toBe(3)
    film.pass(400)
    players.lead(film, 3.05, 2, true, 400)
    // Far off again: by its last jump it takes .4 s, in which twice .4 s of the film pass.
    players.lead(film, 9, 2, true, 416)
    expect(film.currentTime).toBeCloseTo(9.8, 5)
  })

  it('that is heard is never made faster', () => {
    const film = new Film(100)
    const seen = played(film, { ahead: 0.4, heard: true })
    expect(Math.max(...seen.speeds)).toBe(1)
    expect(Math.abs(seen.off)).toBeLessThan(IN_STEP)
    expect(film.jumps).toBe(1)
  })

  it('of a clip made slower or faster keeps to that speed', () => {
    for (const speed of [0.5, 2, 15]) {
      const seen = played(new Film(200), { ahead: 0.4, speed })
      expect(Math.abs(seen.off), `${speed}`).toBeLessThan(0.3)
      expect(Math.max(...seen.speeds), `${speed}`).toBeLessThanOrEqual(16)
    }
  })

  it('that is held on one picture is not driven by its speed', () => {
    const players = playersInStep<Film>()
    const film = new Film(100)
    expect(players.lead(film, 0.3, 0, false, 0)).toBe(0)
    expect(film.currentTime).toBe(0.3)
  })
})

describe('a player that has no picture yet', () => {
  const without = (over: Partial<PlayedPlayer> = {}): PlayedPlayer => ({ currentTime: 0, seeking: true, readyState: 1, error: null, ...over })

  it('keeps the picture before it on the canvas, and not for ever', () => {
    const players = playersInStep()
    const film = without()
    const kept = Array.from({ length: 120 }, (_, i) => i * PICTURE).filter((ms) => players.waits(film, 5000 + ms))
    expect(kept[0]).toBe(0)
    expect(kept).toHaveLength(Math.ceil(LONGEST_WAIT / PICTURE))
    // Played again later, it is waited for anew.
    expect(players.waits(film, 9000)).toBe(true)
  })

  it('is waited for anew when it had one in between', () => {
    const players = playersInStep()
    const film = without() as { -readonly [K in keyof PlayedPlayer]: PlayedPlayer[K] }
    for (let ms = 0; ms < 900; ms += PICTURE) players.waits(film, ms)
    film.readyState = 2
    expect(players.waits(film, 900)).toBe(false)
    film.readyState = 1
    expect([players.waits(film, 910), players.waits(film, 1110)]).toEqual([true, true])
  })

  it('is not waited for where its file cannot be read, nor where there is none', () => {
    const players = playersInStep()
    expect(players.waits(without({ error: {} }), 0)).toBe(false)
    expect(players.waits(undefined, 0)).toBe(false)
  })
})

describe('the preview (Preview.tsx, by its source)', () => {
  const preview = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Preview.tsx'), 'utf8')

  it('leads a player that plays by these rules alone, and draws nothing while the one on top is waited for', () => {
    // The colour and its cut-out both go through the one door, and take the speed that comes back.
    expect([...preview.matchAll(/inStep\.current\.lead\(/g)]).toHaveLength(1)
    expect(preview).toMatch(/const speed = seek\(video, target, held \? 0 : rate, sounds\)[\s\S]{0,900}const matteSpeed = seek\(matte, target, held \? 0 : rate, sounds\)[\s\S]{0,1400}video\.playbackRate = speed/)
    expect(preview).toMatch(/const waits = playing \? inStep\.current\.waits\(playersAt\(playhead\)\.at\(-1\), now\) : stopped\.current\.onTheWay\(playersAt\(playhead\), now\)\s+if \(\(playing \|\| dirty\.current\) && !waits\) \{\s+dirty\.current = false\s+draw\(\)/)
  })

  it('sends a player that is kept from before back to the start of its piece before its cut', () => {
    const ahead = preview.slice(preview.indexOf('of next.slice(0, PLAYERS_AHEAD_MAX)'))
    const body = ahead.slice(0, ahead.indexOf('  }, [playing, near, fps, project'))
    expect(body).toContain('made instanceof HTMLVideoElement && made.paused && Math.abs(made.currentTime - inPoint) > 0.02) made.currentTime = inPoint')
    // Nothing leaves out one that is open already.
    expect(body).not.toContain('continue')
  })
})
