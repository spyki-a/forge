/**
 * Players kept in step with the clock while an edit plays. (While it is
 * stopped they are led by stoppedSeeks.ts.)
 *
 * The clock does not wait for a player. One that begins at its cut is a little
 * behind from its first picture on, and it was put right by a jump as soon as
 * that was more than .18 s. A jump has no picture until it is over, and in a big
 * film it takes longer than .18 s: so the player was behind again before it had
 * arrived, was sent on again, and the preview was black for up to a second, with
 * films of 1920x1080 too. So a player that is under way is left alone, is sent to
 * where the clock will be when it arrives, and makes up for a little by its speed.
 *
 * Clock and players are handed in, so all of it can be tested without a page.
 */

/** The parts of a media element this reads. */
export interface PlayedPlayer {
  currentTime: number
  readonly seeking: boolean
  readonly readyState: number
  readonly error: unknown
}

/** Nearer than this, in seconds, nobody sees that a picture is not the clock's. */
export const IN_STEP = 0.18
/** One that makes up for it goes on until it is so near, or it would soon be out of step again. */
const CAUGHT_UP = 0.03
/** So far off, in seconds, a silent player still makes up for it by its speed. It takes some seconds, in which nobody sees that a picture is a little old, and a jump is seen. */
const BY_SPEED = 1
const FASTER = 1.3
const SLOWER = 0.7
/** What a browser plays at the most. */
const MOST_SPEED = 16
/** In ms. A jump that takes longer is not waited for, nor is a picture: black says then that nothing comes. */
export const LONGEST_WAIT = 1000
/** In ms. While an edit plays the same is asked at every picture of the window. */
const ASKED_AGAIN = 250

export interface PlayersInStep<T extends PlayedPlayer> {
  /** Called at each picture of the window, for a player whose clip is on. The speed it is to play at; `heard`: it is not made faster. */
  lead(player: T, seconds: number, speed: number, heard: boolean, now: number): number
  /** Whether the picture that is on the canvas stays: the player on top has none yet. */
  waits(top: T | undefined, now: number): boolean
}

export function playersInStep<T extends PlayedPlayer>(): PlayersInStep<T> {
  /** When each set out on its jump, and how long its last one took. Kept by the player, which can go meanwhile. */
  const setOut = new WeakMap<T, number>()
  const took = new WeakMap<T, number>()
  const making = new WeakSet<T>()
  const without = new WeakMap<T, { since: number; asked: number }>()

  return {
    lead(player, seconds, speed, heard, now) {
      const since = setOut.get(player)
      if (since !== undefined) {
        if (player.seeking && now - since < LONGEST_WAIT) return speed
        if (!player.seeking) took.set(player, now - since)
        setOut.delete(player)
      }
      const behind = seconds - player.currentTime
      const off = Math.abs(behind)
      if (off <= (making.has(player) ? CAUGHT_UP : IN_STEP)) {
        making.delete(player)
        return speed
      }
      // One that is heard is not made faster: that is heard too. A little slower for a moment is less than a jump back.
      if (off <= BY_SPEED && speed > 0 && (behind < 0 || !heard)) {
        making.add(player)
        return Math.min(MOST_SPEED, speed * (behind > 0 ? FASTER : SLOWER))
      }
      making.delete(player)
      player.currentTime = seconds + (Math.min(took.get(player) ?? 0, LONGEST_WAIT) / 1000) * speed
      setOut.set(player, now)
      return speed
    },
    waits(top, now) {
      if (!top) return false
      if (top.readyState >= 2 || top.error) {
        without.delete(top)
        return false
      }
      // Not asked for a while: it was stopped, or its clip was over, and may have had a picture since.
      const before = without.get(top)
      const since = before && now - before.asked < ASKED_AGAIN ? before.since : now
      without.set(top, { since, asked: now })
      return now - since < LONGEST_WAIT
    }
  }
}
