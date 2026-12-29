/**
 * Where the players stand while nothing plays: a playhead that is dragged, or a
 * video whose moment is (MomentStrip.tsx).
 *
 * A player that is sought has no picture to draw until it is there, and one
 * that is sought again on its way tells of the last place only. So with a place
 * asked for at every step of the hand, and a big film that takes longer to get
 * there than the hand to its next step, the preview was black until the hand
 * lay still. Two rules put that right. A player goes on to the newest place
 * once it has come to the one before and that was drawn. And until a picture
 * is there, the one before it stays on screen.
 *
 * Clock and players are handed in, so both rules can be tested without a page.
 */

/** The parts of a media element this reads. */
export interface SoughtPlayer {
  currentTime: number
  readonly seeking: boolean
}

/** Nearer than this, in seconds, a stopped player already stands there. */
const THERE = 0.02
/** In ms. A seek that takes longer is not waited for: another may be the one that gets there, and black says that nothing has. */
export const LONGEST_SEEK = 1000

export interface StoppedSeeks<T extends SoughtPlayer> {
  /** Where a player is to stand now. `atOnce`: it is about to be heard from there, so it goes though it is under way. */
  aim(player: T, seconds: number, now: number, atOnce?: boolean): void
  /** It is led by another hand from here: it plays. */
  leave(player: T): void
  /** For the loop, once it has drawn: whoever has arrived goes on to where it was asked to since. */
  goOn(now: number): void
  /** One of these is on its way, so the canvas keeps what it shows. */
  onTheWay(players: Iterable<T>, now: number): boolean
}

export function stoppedSeeks<T extends SoughtPlayer>(): StoppedSeeks<T> {
  /** When each set out. Kept by the player, which can go while it is under way. */
  const setOut = new WeakMap<T, number>()
  const next = new Map<T, number>()
  const underWay = (player: T, now: number): boolean => player.seeking && now - (setOut.get(player) ?? -Infinity) < LONGEST_SEEK
  const go = (player: T, seconds: number, now: number): void => {
    next.delete(player)
    if (Math.abs(player.currentTime - seconds) <= THERE) return
    player.currentTime = seconds
    setOut.set(player, now)
  }
  return {
    aim(player, seconds, now, atOnce = false) {
      // One that has arrived but was not drawn yet still has its next place waiting.
      if (!atOnce && (underWay(player, now) || next.has(player))) next.set(player, seconds)
      else go(player, seconds, now)
    },
    leave: (player) => void next.delete(player),
    goOn(now) {
      for (const [player, seconds] of [...next]) if (!underWay(player, now)) go(player, seconds, now)
    },
    onTheWay(players, now) {
      for (const player of players) if (underWay(player, now)) return true
      return false
    }
  }
}
