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
 * That is for a player that is late while the clock runs on. Where the clock
 * itself went to another place (a click, a drag, a loop that begins again, Play
 * after a while) the player goes there with it, however near it is: made slower,
 * the film played on from where it was for up to three seconds.
 *
 * Clock and players are handed in, so all of it can be tested without a page.
 */

/** The parts of a media element this reads. */
export interface PlayedPlayer {
  currentTime: number
  readonly seeking: boolean
  readonly readyState: number
  readonly error: unknown
  /** In seconds; not a number until the file is open. */
  readonly duration: number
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
/** In ms. A picture is not waited for any longer: black says then that nothing comes. */
export const LONGEST_WAIT = 1000
/** In ms. One that is under way for so long is sent again. Far more than any film needs, or one that needs a little more would never arrive. */
export const LONGEST_JUMP = 5000
/** In ms. While an edit plays the same is asked at every picture of the window, on a slow computer too. */
const ASKED_AGAIN = 500
/** In seconds of the film. The clock goes in whole pictures, so its places are never even; further off than this it was moved. */
const MOVED = 0.1
/** In seconds. A player that is sent to the end of its film has nothing to show there, and begins it again. */
const BEFORE_END = 0.1

export interface PlayersInStep<T extends PlayedPlayer> {
  /** Called at each picture of the window, for a player whose clip is on. The speed it is to play at; `heard`: it is not made faster. */
  lead(player: T, seconds: number, speed: number, heard: boolean, now: number): number
  /** Whether the picture that is on the canvas stays: this player, which the frame would be black without, has none yet. */
  waits(player: T, now: number): boolean
}

export function playersInStep<T extends PlayedPlayer>(): PlayersInStep<T> {
  /** When each set out on its jump, and how long its last one took. Kept by the player, which can go meanwhile. */
  const setOut = new WeakMap<T, number>()
  const took = new WeakMap<T, number>()
  const making = new WeakSet<T>()
  /** What each was asked last. `slip`: how far the clock went beside its own way since it was moved. */
  const asked = new WeakMap<T, { seconds: number; now: number; speed: number; slip: number }>()
  /** Those whose clock was moved, until they are there. */
  const moved = new WeakSet<T>()
  const without = new WeakMap<T, { since: number; asked: number }>()

  return {
    lead(player, seconds, speed, heard, now) {
      const before = asked.get(player)
      const passed = before ? now - before.now : Infinity
      const last = { seconds, now, speed, slip: before ? before.slip + seconds - before.seconds - (passed / 1000) * before.speed : Infinity }
      asked.set(player, last)
      if (Math.abs(last.slip) > MOVED * Math.max(1, speed)) {
        last.slip = 0
        moved.add(player)
        making.delete(player)
      }
      // Stopped meanwhile, or its clip was over: nobody saw it arrive, and it may be on its way to another place.
      if (passed > ASKED_AGAIN) setOut.delete(player)
      const since = setOut.get(player)
      if (since !== undefined) {
        if (player.seeking && now - since < LONGEST_JUMP) return speed
        if (!player.seeking) took.set(player, now - since)
        setOut.delete(player)
      }
      const behind = seconds - player.currentTime
      const off = Math.abs(behind)
      if (off <= (making.has(player) ? CAUGHT_UP : IN_STEP)) {
        moved.delete(player)
        making.delete(player)
        return speed
      }
      // One that is heard is not made faster: that is heard too. A little slower for a moment is less than a jump back.
      if (off <= BY_SPEED && speed > 0 && (behind < 0 || !heard) && !moved.has(player)) {
        making.add(player)
        return Math.min(MOST_SPEED, speed * (behind > 0 ? FASTER : SLOWER))
      }
      moved.delete(player)
      making.delete(player)
      const [there, end] = [seconds + ((took.get(player) ?? 0) / 1000) * speed, player.duration - BEFORE_END]
      player.currentTime = there > end ? Math.max(seconds, end) : there
      setOut.set(player, now)
      return speed
    },
    waits(player, now) {
      if (player.readyState >= 2 || player.error) {
        without.delete(player)
        return false
      }
      // Not asked for a while: it was stopped, or its clip was over, and may have had a picture since.
      const before = without.get(player)
      const since = before && now - before.asked < ASKED_AGAIN ? before.since : now
      without.set(player, { since, asked: now })
      return now - since < LONGEST_WAIT
    }
  }
}
