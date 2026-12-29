import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IN_STEP, LONGEST_JUMP, LONGEST_WAIT, playersInStep, type PlayedPlayer } from '../../src/renderer/src/playersInStep'

/**
 * A made-up film that needs `slow` ms for a jump and shows nothing until it is
 * there, as a browser's player does. One picture of the window is 1/60 s.
 */
class Film implements PlayedPlayer {
  readyState = 2
  error: unknown = null
  speed = 1
  duration = 600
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
  /** By itself, with nobody asking for it: a decoder that is late, or was started early. */
  gets(seconds: number): void { this.at += seconds }
  pass(ms: number): void {
    this.now += ms
    if (this.there < 0) this.at += (ms / 1000) * this.speed
    else if (this.now >= this.there) { this.there = -1; this.readyState = 2 }
  }
}

const PICTURE = 1000 / 60

/**
 * Plays a film for so long. Both begin at 5 s, in step; a tenth of a second on
 * the film gets `late` by itself, or the clock is moved so far (`moved`). The
 * clock goes in whole frames, as the edit's does. `off`: how far they are apart
 * at the end; `right`: when they were last apart, counted from there, in ms.
 */
function played(film: Film, { late = 0, moved = 0, seconds = 5, speed = 1, heard = false, fps = 30, picture = PICTURE }: { late?: number; moved?: number; seconds?: number; speed?: number; heard?: boolean; fps?: number; picture?: number }) {
  const players = playersInStep<Film>()
  const seen = { black: 0, kept: 0, speeds: new Set<number>(), off: 0, right: 0 }
  film.gets(5)
  let hand = 0
  for (let now = 0; now < seconds * 1000; now += picture) {
    if (now >= 100 && now < 100 + picture) {
      film.gets(-late)
      hand = moved
    }
    const clock = 5 + hand + (Math.floor((now / 1000) * fps) / fps) * speed
    // As the preview does it: the canvas first, and then the players.
    const waits = players.waits(film, now)
    if (film.readyState < 2) waits ? seen.kept++ : seen.black++
    film.speed = players.lead(film, clock, speed, heard, now)
    seen.speeds.add(film.speed)
    seen.off = clock - film.currentTime
    if (film.readyState < 2 || Math.abs(seen.off) > IN_STEP + 0.01) seen.right = now - 100
    film.pass(picture)
  }
  return seen
}

describe('a player that is out of step while the edit plays', () => {
  it('is left alone where nobody sees it', () => {
    const film = new Film(300)
    const seen = played(film, { late: IN_STEP - 0.05 })
    expect([film.jumps, [...seen.speeds], seen.black]).toEqual([0, [1], 0])
  })

  it('makes up for a little by its speed, without a jump, and then plays as it should', () => {
    for (const late of [0.3, -0.3, 0.8, -0.8]) {
      const film = new Film(300)
      const seen = played(film, { late })
      expect(film.jumps).toBe(0)
      expect(Math.abs(seen.off)).toBeLessThan(0.05)
      expect(film.speed).toBe(1)
      expect(Math.max(...seen.speeds) > 1).toBe(late > 0)
      expect(Math.min(...seen.speeds) < 1).toBe(late < 0)
    }
  })

  it('and so does one that is heard, where it is early: a little slower for a moment is less than a jump back', () => {
    const film = new Film(300)
    const seen = played(film, { late: -0.4, heard: true })
    expect([film.jumps, [...seen.speeds]]).toEqual([0, [1, 0.7]])
    expect(Math.abs(seen.off)).toBeLessThan(0.05)
  })

  it('on a clock that goes in few and uneven steps too, and in a ramp: that is no clock that was moved', () => {
    for (const over of [{ fps: 24, picture: 83 }, { fps: 24, picture: 270 }, { fps: 12, speed: 0.25 }, { speed: 4, late: 0.9 }]) {
      const film = new Film(300)
      played(film, { late: 0.5, seconds: 8, ...over })
      expect(film.jumps, JSON.stringify(over)).toBe(0)
    }
    const players = playersInStep<Film>()
    const film = new Film(300)
    let clock = 0
    for (let now = 0; now < 4000; now += PICTURE) {
      const speed = 4 - (3.75 * now) / 4000
      if (now > 500 && now < 500 + PICTURE) film.gets(-0.9)
      film.speed = players.lead(film, clock, speed, false, now)
      clock += (speed * PICTURE) / 1000
      film.pass(PICTURE)
    }
    expect(film.jumps, 'a ramp from 4 to .25').toBe(0)
    expect(Math.abs(clock - film.currentTime)).toBeLessThan(IN_STEP)
  })

  it('jumps once where it is far off, though its film needs longer for a jump than the clock forgives', () => {
    for (const slow of [100, 300, 700]) {
      const film = new Film(slow)
      const seen = played(film, { late: 3 })
      // It was sent on again before it had arrived, for as long as it played: never in step, and black.
      expect(film.jumps, `${slow} ms`).toBe(1)
      expect(seen.black, `${slow} ms`).toBe(0)
      expect(Math.abs(seen.off), `${slow} ms`).toBeLessThan(IN_STEP)
      // One that is heard makes up for nothing by its speed: the second jump is led by the first.
      const heard = new Film(slow)
      expect(Math.abs(played(heard, { late: 3, heard: true }).off), `${slow} ms, heard`).toBeLessThan(IN_STEP)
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
    const seen = played(film, { late: 0.4, heard: true })
    expect(Math.max(...seen.speeds)).toBe(1)
    expect(Math.abs(seen.off)).toBeLessThan(IN_STEP)
    expect(film.jumps).toBe(1)
  })

  it('of a clip made slower or faster keeps to that speed', () => {
    for (const speed of [0.5, 2, 15]) {
      const seen = played(new Film(200), { late: 0.4, speed })
      expect(Math.abs(seen.off), `${speed}`).toBeLessThan(0.6)
      expect(Math.max(...seen.speeds), `${speed}`).toBeLessThanOrEqual(16)
    }
  })

  it('that is held on one picture is not driven by its speed', () => {
    const players = playersInStep<Film>()
    const film = new Film(100)
    expect(players.lead(film, 0.3, 0, false, 0)).toBe(0)
    expect(film.currentTime).toBe(0.3)
    film.pass(100)
    film.gets(0.3)
    expect(players.lead(film, 0.3, 0, false, 100)).toBe(0)
    expect(film.currentTime).toBe(0.3)
  })

  it('whose film needs longer for a jump than a picture is waited for arrives all the same', () => {
    for (const heard of [false, true]) {
      const film = new Film(1300)
      const seen = played(film, { late: 10, seconds: 8, heard })
      // It was sent again after a second, on its way, for ever: no picture came.
      expect(film.jumps, `heard ${heard}`).toBe(2)
      expect(seen.right, `heard ${heard}`).toBeLessThan(2700)
      expect(seen.black * PICTURE, `heard ${heard}`).toBeLessThan(700)
    }
  })

  it('that never arrives is sent again in the end, and nothing is learned from it', () => {
    const players = playersInStep<Film>()
    const film = new Film(1e9)
    const sent: number[] = []
    let clock = 0
    for (let now = 0; now < 2 * LONGEST_JUMP + 500; now += PICTURE) {
      const before = film.jumps
      clock = 10 + now / 1000
      players.lead(film, clock, 1, false, now)
      if (film.jumps > before) sent.push(now, film.currentTime - clock)
    }
    expect(sent).toHaveLength(6)
    expect([sent[0], sent[1], sent[3], sent[5]]).toEqual([0, 0, 0, 0])
    for (const i of [2, 4]) expect(Math.abs(sent[i] - sent[i - 2] - LONGEST_JUMP)).toBeLessThanOrEqual(PICTURE)
  })

  it('is not sent past the end of its film: there it has nothing to show, and begins again', () => {
    const sentTo = (seconds: number, duration: number): number => {
      const players = playersInStep<Film>()
      const film = new Film(400)
      film.duration = duration
      players.lead(film, 30, 1, true, 0)
      film.pass(400)
      film.gets(0.4)
      players.lead(film, 30.4, 1, true, 400)
      players.lead(film, seconds, 1, true, 416)
      return film.currentTime
    }
    expect(sentTo(40, 60)).toBeCloseTo(40.4, 5)
    expect(sentTo(59.7, 60)).toBeCloseTo(59.9, 5)
    // Never before the clock's own place, and of a film that is not open yet the end is not known.
    expect(sentTo(59.95, 60)).toBeCloseTo(59.95, 5)
    expect(sentTo(59.7, NaN)).toBeCloseTo(60.1, 5)
  })
})

describe('a player whose clock is moved while the edit plays', () => {
  it('goes there with it, however near it is, and is never made slower or faster for it', () => {
    for (const heard of [false, true]) {
      for (const moved of [-1, -0.77, -0.3, 0.3, 0.9, -7, 7]) {
        const film = new Film(100)
        const seen = played(film, { moved, heard })
        const what = `${moved} s${heard ? ', heard' : ''}`
        expect(film.jumps, what).toBe(1)
        expect([...seen.speeds], what).toEqual([1])
        expect(seen.right, what).toBeLessThan(200)
        expect(seen.black, what).toBe(0)
      }
    }
  })

  it('and makes up for what it is late after that jump by its speed, not by another', () => {
    const film = new Film(300)
    const seen = played(film, { moved: -0.8 })
    expect([film.jumps, [...seen.speeds]]).toEqual([1, [1, 1.3]])
    expect(Math.abs(seen.off)).toBeLessThan(0.05)
  })

  it('is left alone where it is near the new place already, though it was making up for something', () => {
    const players = playersInStep<Film>()
    const film = new Film(300)
    expect(players.lead(film, 0, 1, false, 0)).toBe(1)
    expect(players.lead(film, 0.3, 1, false, 300)).toBe(1.3)
    // It has gained nothing yet, and the clock is moved to just before it.
    expect(players.lead(film, 0.1, 1, false, 316)).toBe(1)
    expect(film.jumps).toBe(0)
  })

  it('in slow motion too, where three seconds of the edit are less than one of the film', () => {
    const film = new Film(100)
    const seen = played(film, { moved: -0.75, speed: 0.25 })
    expect([film.jumps, [...seen.speeds]]).toEqual([1, [0.25]])
    expect(seen.right).toBeLessThan(200)
  })

  it('at each round of a loop inside one film', () => {
    const players = playersInStep<Film>()
    const film = new Film(80)
    film.gets(2)
    const speeds = new Set<number>()
    let far = 0
    for (let now = 0; now < 5000; now += PICTURE) {
      const clock = 2 + (now % 800) / 1000
      film.speed = players.lead(film, clock, 1, false, now)
      speeds.add(film.speed)
      if (film.readyState >= 2) far = Math.max(far, Math.abs(clock - film.currentTime))
      film.pass(PICTURE)
    }
    expect([film.jumps, [...speeds]]).toEqual([6, [1]])
    expect(far).toBeLessThanOrEqual(IN_STEP)
  })

  it('that was kept from before and is played again from its beginning', () => {
    const players = playersInStep<Film>()
    const film = new Film(100)
    for (let now = 0; now < 800; now += PICTURE) {
      players.lead(film, now / 1000, 1, false, now)
      film.pass(PICTURE)
    }
    // Its piece was over; the edit is played again a while later, and for so long nobody asked for it.
    expect(players.lead(film, 0, 1, false, 30_000)).toBe(1)
    expect(film.currentTime).toBe(0)
  })

  it('by a hand that drags it slowly: the picture stays near the hand', () => {
    const players = playersInStep<Film>()
    const film = new Film(60)
    film.gets(20)
    let [clock, far] = [20, 0]
    for (let n = 0; n < 240; n++) {
      // Two frames back in every second picture of the window; not one of these steps is much.
      if (n % 2 === 0) clock -= 2 / 30
      film.speed = players.lead(film, clock, 1, false, n * PICTURE)
      if (film.readyState >= 2) far = Math.max(far, Math.abs(clock - film.currentTime))
      film.pass(PICTURE)
    }
    expect(far).toBeLessThan(0.4)
  })

  it('is led by how long its last jump took, not by how long nobody looked', () => {
    const players = playersInStep<Film>()
    const film = new Film(200)
    const at = (seconds: number, now: number): number => {
      players.lead(film, seconds, 1, true, now)
      return film.currentTime
    }
    expect(at(10, 0)).toBe(10)
    film.pass(200)
    film.gets(0.2)
    // A jump of .2 s is known. Another one, and stopped while it is under way.
    at(10.2, 200)
    expect(at(20, 216)).toBeCloseTo(20.2, 5)
    film.pass(5000)
    // It stands where the edit was stopped (stoppedSeeks.ts).
    film.gets(-0.2)
    // Played again, and moved again: .2 s ahead, not five seconds, nor one.
    at(20, 5300)
    expect(at(30, 5317)).toBeCloseTo(30.2, 5)
  })

  it('while it is on its way is let arrive, and then goes on to the new place', () => {
    const players = playersInStep<Film>()
    const film = new Film(300)
    players.lead(film, 10, 1, false, 0)
    film.pass(100)
    players.lead(film, 10.6, 1, false, 100)
    expect(film.jumps).toBe(1)
    film.pass(200)
    // .5 s off, which one that is only late would make up for by its speed.
    expect(players.lead(film, 10.8, 1, false, 300)).toBe(1)
    expect(film.jumps).toBe(2)
    expect(film.currentTime).toBeCloseTo(11.1, 5)
  })
})

describe('a player that has no picture yet', () => {
  const without = (over: Partial<PlayedPlayer> = {}): PlayedPlayer => ({ currentTime: 0, seeking: true, readyState: 1, error: null, duration: 60, ...over })

  it('keeps the picture before it on the canvas, and not for ever', () => {
    const players = playersInStep()
    const film = without()
    const kept = Array.from({ length: 120 }, (_, i) => i * PICTURE).filter((ms) => players.waits(film, 5000 + ms))
    expect(kept[0]).toBe(0)
    expect(kept).toHaveLength(Math.ceil(LONGEST_WAIT / PICTURE))
    // Played again later, it is waited for anew.
    expect(players.waits(film, 9000)).toBe(true)
    // On a computer that draws three pictures a second it ends as well.
    const slow = without()
    expect([0, 333, 666, 999, 1332, 1665].map((ms) => players.waits(slow, ms))).toEqual([true, true, true, true, false, false])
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

  it('is not waited for where its file cannot be read', () => {
    const players = playersInStep()
    expect(players.waits(without({ error: {} }), 0)).toBe(false)
  })
})

describe('the preview (Preview.tsx, by its source)', () => {
  const preview = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Preview.tsx'), 'utf8')

  it('leads a player that plays by these rules alone, and draws nothing while one the frame is black without is waited for', () => {
    // The colour and its cut-out both go through the one door, and take the speed that comes back.
    expect([...preview.matchAll(/inStep\.current\.lead\(/g)]).toHaveLength(1)
    expect(preview).toMatch(/const speed = seek\(video, target, held \? 0 : rate, sounds\)[\s\S]{0,900}const matteSpeed = seek\(matte, target, held \? 0 : rate, sounds\)[\s\S]{0,1400}video\.playbackRate = speed/)
    expect(preview).toMatch(/if \(matteSpeed > 0 && Math\.abs\(matte\.playbackRate - matteSpeed\) > 0\.001\) matte\.playbackRate = matteSpeed\n/)
    // Every player is asked, and the picture before is kept where none of a group has one. A group with no player in it waits for nobody.
    expect(preview).toMatch(/const waits = playing\s+\? playersSeen\(playhead\)\.map\(\(players\) => players\.map\(\(player\) => inStep\.current\.waits\(player, asked\)\)\)\.some\(\(group\) => !group\.includes\(false\)\)\s+: stopped\.current\.onTheWay\(playersAt\(playhead\), asked\)\s+if \(\(playing \|\| dirty\.current\) && !waits\) \{\s+dirty\.current = false\s+draw\(\)/)
  })

  it('reads the clock when the drawing is over, as the players do', () => {
    // From before the drawing it was behind by as long as that took. `lead` asks for the time itself: to it such a clock had
    // been moved back, and a film with one drawing of a quarter of a second jumped back and, at the next picture, forward.
    const tick = preview.slice(preview.indexOf('const tick = (): void => {'), preview.indexOf('raf = requestAnimationFrame(tick)'))
    expect(tick.match(/performance\.now\(\)/g)).toHaveLength(2)
    expect(tick).toMatch(/draw\(\)\s+\}\s+if \(!playing\) stopped\.current\.goOn\(asked\)\s+if \(playing\) \{\s+(?:\/\/.*\s+)*const now = performance\.now\(\)\n[\s\S]*clockStep\(\s+clockRef\.current\.anchor,\s+now,[\s\S]*syncMedia\(step\.frame, true\)/)
    expect(preview).toContain('return inStep.current.lead(video, target, rate, sounds, performance.now())')
  })

  it('waits for the films the frame is black without (filmsSeen), and takes a still for one that hides them once it is there', () => {
    const asks = preview.slice(preview.indexOf('const playersSeen = '), preview.indexOf('const tick = (): void => {', preview.indexOf('const playersSeen = ')))
    expect(asks).toMatch(/activeVideoClips\(project, frame\)\.filter\([\s\S]*asset\.kind === 'video' \|\| \([\s\S]*element\.complete && element\.naturalWidth > 0\)[\s\S]*filmsSeen\(on, frame, ASPECTS\[aspect\]\)\s+\.map\([\s\S]*\.filter\(\(players\) => players\.length > 0\)/)
    // A colour card's picture is kept under its version (elementFor).
    expect(asks).toContain('pool.current.get(clip.solid ? `${clip.id}:${clip.solid.version}` : clip.id)')
  })

  it('sends a player that is kept from before back to the start of its piece before its cut, and none that is on screen', () => {
    const ahead = preview.slice(preview.indexOf('of next.slice(0, PLAYERS_AHEAD_MAX)'))
    const body = ahead.slice(0, ahead.indexOf('  }, [playing, near, fps, project'))
    expect(body).toContain('made instanceof HTMLVideoElement && made.paused && Math.abs(made.currentTime - inPoint) > 0.02) made.currentTime = inPoint')
    // Nothing leaves out one that is open already.
    expect(body).not.toContain('continue')
    // Those ahead of the playhead itself. Asked from `near`, up to half a second before it, a piece that began in between
    // was one of them: Play pressed inside it sent its picture back to its start.
    expect(preview).toContain('const next = playersAhead(project.clips, useEditor.getState().playhead, fps).flatMap((clip) => {')
  })
})
