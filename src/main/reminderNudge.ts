import { dueNow, localMinute, reminderKey, type PadReminder } from '@shared/notepad'

/**
 * A reminder that comes due while 3dit is behind another program: its Dock icon
 * bounces, or its taskbar button flashes, until the person looks. The words wait
 * in the window (components/ReminderCard.tsx). The computer's own notification
 * is not used: a Mac asks the person's leave for it the first time any part of
 * it is touched, and whether an app signed as this one is may show one cannot be
 * known before it is installed.
 *
 * Asked every fifteen seconds and when the computer wakes, never with one long
 * timer: setTimeout takes no more than 24.8 days, and one of thirty fired at once.
 *
 * It goes by what the clock on the wall says. So on the one night a year the
 * clock goes back, a reminder put off ten minutes across that hour has no bounce:
 * its time has been. Its words still come up, ten minutes on: the page counts them.
 */

export const NUDGE_EVERY_MS = 15_000

/** The editor's window, as far as this needs it. */
export interface NudgeWindow {
  isFocused: () => boolean
  isMinimized: () => boolean
  restore: () => void
  flashFrame: (on: boolean) => void
  once: (event: 'focus', then: () => void) => unknown
}

export interface NudgeOptions {
  reminders: () => readonly PadReminder[]
  /** What the clock says now, 'YYYY-MM-DDTHH:MM'. */
  minute: () => string
  mac: boolean
  window: () => NudgeWindow | null
  /** A Mac's: 3dit is the program in front, with a window or without. */
  isActive: () => boolean
  bounce: () => void
  openWindow: () => void
}

export function createReminderNudge(o: NudgeOptions): { check: () => void; start: () => void; stop: () => void } {
  /** Each is called for once in a run, whatever the clock does after. */
  const told = new Set<string>()
  let first = true
  let timer: ReturnType<typeof setInterval> | null = null
  let flashing = false

  const call = (): void => {
    const window = o.window()
    if (window?.isFocused()) return
    if (o.mac) {
      // `critical` in index.ts: the ordinary bounce is one second long. Neither does anything for the program in front.
      if (!o.isActive()) o.bounce()
      else if (!window) o.openWindow()
      else if (window.isMinimized()) window.restore()
      return
    }
    if (!window || flashing) return
    flashing = true
    window.once('focus', () => {
      flashing = false
      window.flashFrame(false)
    })
    window.flashFrame(true)
  }

  const check = (): void => {
    const fresh = dueNow(o.reminders(), o.minute()).map(reminderKey).filter((key) => !told.has(key))
    for (const key of fresh) told.add(key)
    // Due already when 3dit was opened: the window that has just opened shows it.
    if (fresh.length > 0 && !first) call()
    first = false
  }

  return {
    check,
    start: () => {
      if (timer) return
      check()
      timer = setInterval(check, NUDGE_EVERY_MS)
    },
    stop: () => {
      if (timer) clearInterval(timer)
      timer = null
    }
  }
}

const ZONE_GIVEN = process.env.TZ !== undefined

/**
 * What the clock on the wall says now, also after the person has flown: Node
 * keeps the time zone it started in, and on a Mac reads the computer's again
 * when TZ is taken away, though it was never there. On Windows the bounce may go
 * by the old zone until 3dit is opened again; the pop-up does not, because
 * Chromium tells the page.
 */
export function wallMinute(): string {
  if (!ZONE_GIVEN) delete process.env.TZ
  return localMinute(new Date())
}
