import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { LONGEST_SEEK, stoppedSeeks, type StoppedSeeks } from '../../src/renderer/src/stoppedSeeks'

/*
 * Where the players stand while nothing plays (stoppedSeeks.ts). The player
 * here is as a browser's is: sought, it has no picture until it is there, and
 * sought again on its way it goes to the last place, telling of no other.
 */
class Player {
  seeking = false
  /** What it was sent to, in order, and what was drawn of it. */
  sent: number[] = []
  drawn: number[] = []
  private at: number
  private there = 0
  constructor(private readonly takes: number, at = 0) {
    this.at = at
  }
  get currentTime(): number {
    return this.at
  }
  set currentTime(to: number) {
    this.at = to
    this.sent.push(to)
    this.seeking = true
    this.there = now + this.takes
  }
  arrive(): void {
    if (this.seeking && now >= this.there) this.seeking = false
  }
}

let now = 0
let seeks: StoppedSeeks<Player>
beforeEach(() => {
  now = 0
  seeks = stoppedSeeks()
})
/** The preview's loop, once each 16 ms: a new place from the hand first, then the canvas, then whoever has arrived goes on. Black is a canvas drawn with a player that has no picture. */
function loop(player: Player, steps: number, hand: (step: number) => number | null): { black: number; kept: number } {
  let [black, kept] = [0, 0]
  for (let step = 0; step < steps; step++, now += 16) {
    player.arrive()
    const to = hand(step)
    if (to !== null) seeks.aim(player, to, now)
    if (seeks.onTheWay([player], now)) kept++
    else if (player.seeking) black++
    else player.drawn.push(player.currentTime)
    seeks.goOn(now)
  }
  return { black, kept }
}

describe('a stopped player', () => {
  it('goes where it is sent, and not at all where it stands already', () => {
    const player = new Player(50, 2)
    seeks.aim(player, 2.01, now)
    expect(player.sent).toEqual([])
    seeks.aim(player, 3, now)
    expect(player.sent).toEqual([3])
  })

  it('dragged for a second and a half through a film that takes a fifth of a second to get anywhere shows a picture each time, never black, and ends where the hand did', () => {
    const player = new Player(200)
    const { black, kept } = loop(player, 130, (step) => (step < 94 ? 1 + step / 30 : null))
    expect(black).toBe(0)
    expect(kept).toBeGreaterThan(60)
    // Every place it was sent to was drawn before it was sent on.
    expect(player.sent.length).toBeGreaterThanOrEqual(6)
    for (const to of player.sent) expect(player.drawn).toContain(to)
    expect(player.currentTime).toBeCloseTo(1 + 93 / 30, 5)
    expect(player.seeking).toBe(false)
  })

  it('a quick one goes to every place', () => {
    const player = new Player(10)
    loop(player, 20, (step) => (step < 12 ? 1 + step : null))
    expect(player.sent).toHaveLength(12)
  })

  it('one that has arrived and was not drawn yet waits for that, though the hand is quicker', () => {
    const player = new Player(20)
    seeks.aim(player, 1, now)
    now += 10
    seeks.aim(player, 2, now)
    now += 20
    player.arrive()
    // It has arrived at 1. A step of the hand comes before the canvas is drawn.
    seeks.aim(player, 3, now)
    expect([player.sent, player.seeking, seeks.onTheWay([player], now)]).toEqual([[1], false, false])
    seeks.goOn(now)
    expect(player.sent).toEqual([1, 3])
  })

  it('that gets nowhere is not waited for longer than a second, by the canvas or by the next place', () => {
    const player = new Player(60_000)
    seeks.aim(player, 1, now)
    now += LONGEST_SEEK - 1
    seeks.aim(player, 2, now)
    seeks.goOn(now)
    expect([player.sent, seeks.onTheWay([player], now)]).toEqual([[1], true])
    now += 1
    expect(seeks.onTheWay([player], now)).toBe(false)
    seeks.goOn(now)
    expect(player.sent).toEqual([1, 2])
  })

  it('that is about to be heard goes there at once, and the canvas waits for that place', () => {
    const player = new Player(200)
    seeks.aim(player, 1, now)
    now += 100
    seeks.aim(player, 2, now)
    now += 100
    seeks.aim(player, 3, now, true)
    expect(player.sent).toEqual([1, 3])
    now += 150
    expect(seeks.onTheWay([player], now)).toBe(true)
    seeks.goOn(now)
    now += 60
    player.arrive()
    seeks.goOn(now)
    // The place it was asked to before is not gone back to.
    expect(player.sent).toEqual([1, 3])
  })

  it('that somebody else has sent away is not waited for: the canvas is as it always was', () => {
    const player = new Player(200)
    player.currentTime = 5
    expect(seeks.onTheWay([player], now)).toBe(false)
    seeks.aim(player, 6, now)
    expect(player.sent).toEqual([5, 6])
  })

  it('that plays, or is gone, is sent nowhere after that', () => {
    const player = new Player(20)
    seeks.aim(player, 1, now)
    seeks.aim(player, 2, now)
    seeks.leave(player)
    now += 100
    player.arrive()
    seeks.goOn(now)
    expect(player.sent).toEqual([1])
  })

  it('each of them for itself: a cut-out and its colour', () => {
    const [quick, slow] = [new Player(10), new Player(400)]
    seeks.aim(quick, 1, now)
    seeks.aim(slow, 1, now)
    now = 16
    quick.arrive()
    expect([seeks.onTheWay([quick], now), seeks.onTheWay([quick, slow], now)]).toEqual([false, true])
  })
})

describe('the preview (Preview.tsx, by its source)', () => {
  const preview = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Preview.tsx'), 'utf8')
  const once = (text: string): number => {
    expect(preview.split(text), text).toHaveLength(2)
    return preview.indexOf(text)
  }

  it('leads its videos by it while nothing plays, at once for one that a scrub makes heard; a muted one is not heard', () => {
    expect(preview).toMatch(/if \(!isPlaying\) \{\s+stopped\.current\.aim\(video, target, performance\.now\(\), decision\.burst && sounds\)\s+return\s+\}\s+stopped\.current\.leave\(video\)\s+if \(Math\.abs\(video\.currentTime - target\) > DRIFT_TOLERANCE\) video\.currentTime = target/)
    // The colour and the cut-out of a clip, and no place of their own beside it.
    expect(preview).toMatch(/const sounds = asset\.hasAudio && playsOwnSound\(clip\)\s+seek\(video, target, sounds\)/)
    once('seek(matte, target, sounds)')
    expect([...preview.matchAll(/(?:video|matte)\.currentTime = /g)]).toHaveLength(1)
  })

  it('draws first and sends on after, keeps the picture only while nothing plays, and lets a closed player go', () => {
    const draws = once('if (playing || (dirty.current && !stopped.current.onTheWay(playersAt(playhead), now))) {')
    const goes = once('if (!playing) stopped.current.goOn(now)')
    expect(preview.slice(draws, goes)).toMatch(/\{\s+dirty\.current = false\s+draw\(\)\s+\}\s+$/)
    expect(preview).toMatch(/stopped\.current\.leave\(element\)\s+closePlayer\(element\)/)
    expect(preview.slice(once('const playersAt = '), draws)).toContain('pool.current.get(`${clip.id}#matte`)')
  })
})
