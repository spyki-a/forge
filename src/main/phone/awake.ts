/**
 * "Stay reachable while plugged in": the computer is kept from falling asleep by
 * itself while the switch is on, it is plugged in, and the phone can be heard.
 *
 * It asks for itself, every half minute and when the computer wakes, and not in
 * the listening: one turn of that lasts ten minutes when the key is refused, and
 * as long as Telegram says when it is asked too often. Nor does it wait for an
 * event: Electron says "on battery" on a Mac only (electron.d.ts).
 */
export const AWAKE_EVERY_MS = 30_000

/** Electron's power, as far as this needs it. */
export interface Power {
  onBattery: () => boolean
  /** powerSaveBlocker 'prevent-app-suspension': the screen still goes dark. */
  hold: () => number
  letGo: (id: number) => void
}

export type Held = 'yes' | 'battery' | 'no'

export interface Awake {
  check: () => void
  held: () => Held
  start: () => void
  stop: () => void
}

/** `wanted`: the switch is on, and the phone can be heard. `changed`: what `held` says is another thing than before. */
export function createAwake(power: Power, wanted: () => boolean, changed: () => void): Awake {
  let timer: ReturnType<typeof setInterval> | null = null
  let blocker: number | null = null
  let held: Held = 'no'

  const set = (now: Held): void => {
    if (now === 'yes' && blocker === null) blocker = power.hold()
    if (now !== 'yes' && blocker !== null) {
      power.letGo(blocker)
      blocker = null
    }
    if (now === held) return
    held = now
    changed()
  }
  const check = (): void => set(!timer || !wanted() ? 'no' : power.onBattery() ? 'battery' : 'yes')

  return {
    check,
    held: () => held,
    start: () => {
      timer ??= setInterval(check, AWAKE_EVERY_MS)
      check()
    },
    stop: () => {
      if (timer) clearInterval(timer)
      timer = null
      check()
    }
  }
}
