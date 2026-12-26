import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dueNow, isDay, isMinute, localMinute, padFrom, reminderKey, withChange, emptyPad, type PadReminder } from '../src/shared/notepad'
import { NUDGE_EVERY_MS, createReminderNudge, wallMinute, type NudgeWindow } from '../src/main/reminderNudge'

/*
 * When a reminder is due: when the clock on the wall says its time, wherever
 * the computer is. And what 3dit does about it from behind another program
 * (src/main/reminderNudge.ts).
 */

const given = process.env.TZ
const zone = (name: string): void => {
  process.env.TZ = name
}
afterAll(() => {
  if (given === undefined) delete process.env.TZ
  else process.env.TZ = given
})
const reminder = (at: string, id = 'a'): PadReminder => ({ id, text: 'call', at, doneAt: null })
/** The first minute of a day at which it is due, going by real time from `from`, or null. */
const firstDue = (at: string, from: string, minutes = 36 * 60): string | null => {
  const start = Date.parse(from)
  for (let i = 0; i <= minutes; i++) {
    const now = new Date(start + i * 60_000)
    if (dueNow([reminder(at)], localMinute(now)).length > 0) return now.toISOString().slice(0, 16)
  }
  return null
}

describe('due when the wall says so', () => {
  it.each([
    // zone, for, what real time that is
    ['Asia/Kolkata', '2026-12-25T18:00', '2026-12-25T12:30'],
    ['Europe/London', '2026-12-25T18:00', '2026-12-25T18:00'],
    ['America/New_York', '2026-12-25T18:00', '2026-12-25T23:00'],
    ['Pacific/Kiritimati', '2026-12-25T18:00', '2026-12-25T04:00'],
    ['Pacific/Pago_Pago', '2026-12-25T18:00', '2026-12-26T05:00'],
    // The clock goes forward over it: at the first minute after.
    ['America/New_York', '2026-03-08T02:30', '2026-03-08T07:00'],
    ['Africa/Cairo', '2026-04-24T00:15', '2026-04-23T22:00'],
    ['Australia/Lord_Howe', '2026-10-04T02:10', '2026-10-03T15:30'],
    // And back, so that it comes twice: the first time.
    ['America/New_York', '2026-11-01T01:30', '2026-11-01T05:30'],
    ['Europe/London', '2026-10-25T01:30', '2026-10-25T00:30']
  ])('%s, for %s', (name, at, real) => {
    zone(name)
    expect(firstDue(at, new Date(Date.parse(`${real}:00Z`) - 5 * 60 * 60_000).toISOString())).toBe(real)
  })

  it('and carried to another country it is due by that country’s clock', () => {
    const at = '2026-12-25T18:00'
    const now = new Date('2026-12-25T12:30:00Z')
    zone('Asia/Kolkata')
    expect(dueNow([reminder(at)], localMinute(now))).toHaveLength(1)
    zone('Europe/London')
    expect(dueNow([reminder(at)], localMinute(now))).toHaveLength(0)
  })

  it('an answered one never is', () => {
    expect(dueNow([{ ...reminder('2026-01-01T10:00'), doneAt: '2026-01-01T10:01' }], '2026-12-25T10:00')).toEqual([])
  })

  it('a time is one there is', () => {
    expect(['2026-02-28T00:00', '2028-02-29T23:59', '0002-12-25T10:00'].map(isMinute)).toEqual([true, true, true])
    expect(['2026-02-29T00:00', '2026-12-25T24:00', '2026-12-25T1:00', '2026-12-25 10:00', '12026-12-25T10:00', '', null].map(isMinute)).toEqual(Array(7).fill(false))
    expect([isDay('2026-04-31'), isDay('2026-04-30')]).toEqual([false, true])
  })
})

it('what is read is what was written, whatever words are in it', () => {
  const words = 'తెలుగు "quotes" \\ \n\t </script> 😀 \u2028 ' + '\ud83d'
  let pad = withChange(emptyPad(), { list: 'notes', item: { id: 'a', text: words, changedAt: 5 } })
  pad = withChange(pad, { list: 'reminders', item: reminder('2026-12-25T18:00') })
  const read = padFrom(JSON.stringify({ notepad: 1, saves: 3, ...pad }), () => 'x', 0)
  expect(read).toEqual({ pad, saves: 3, damaged: false })
})

describe('behind another program', () => {
  let minute = ''
  let list: PadReminder[] = []
  let did: string[] = []
  let window: (NudgeWindow & { focus: () => void }) | null = null
  let active = false
  const makeWindow = (over: { focused?: boolean; minimized?: boolean } = {}): NudgeWindow & { focus: () => void } => {
    let then: (() => void)[] = []
    return {
      isFocused: () => over.focused === true,
      isMinimized: () => over.minimized === true,
      restore: () => void did.push('restore'),
      flashFrame: (on) => void did.push(`flash ${on}`),
      once: (_event, run) => then.push(run),
      focus: () => {
        const runs = then
        then = []
        for (const run of runs) run()
      }
    }
  }
  const nudge = (mac: boolean): ReturnType<typeof createReminderNudge> =>
    createReminderNudge({ reminders: () => list, minute: () => minute, mac, window: () => window, isActive: () => active, bounce: () => void did.push('bounce'), openWindow: () => void did.push('open') })

  beforeEach(() => {
    vi.useFakeTimers()
    minute = '2026-12-25T10:00'
    list = [reminder('2026-12-25T10:01')]
    did = []
    window = makeWindow()
    active = false
  })
  afterEach(() => void vi.useRealTimers())

  it('the Dock bounces within fifteen seconds of its minute, once, and again for each other one', () => {
    const it = nudge(true)
    it.start()
    vi.advanceTimersByTime(NUDGE_EVERY_MS * 3)
    expect(did).toEqual([])
    minute = '2026-12-25T10:01'
    vi.advanceTimersByTime(NUDGE_EVERY_MS)
    expect(did).toEqual(['bounce'])
    vi.advanceTimersByTime(NUDGE_EVERY_MS * 10)
    expect(did).toEqual(['bounce'])
    // Put off: another time is another call.
    list = [reminder('2026-12-25T10:11')]
    minute = '2026-12-25T10:11'
    vi.advanceTimersByTime(NUDGE_EVERY_MS)
    expect(did).toEqual(['bounce', 'bounce'])
    // The clock going back over it is not.
    minute = '2026-12-25T09:30'
    vi.advanceTimersByTime(NUDGE_EVERY_MS)
    minute = '2026-12-25T10:11'
    vi.advanceTimersByTime(NUDGE_EVERY_MS)
    expect(did).toHaveLength(2)
    it.stop()
    list = [reminder('2026-12-25T10:11', 'b')]
    vi.advanceTimersByTime(NUDGE_EVERY_MS * 2)
    expect(did).toHaveLength(2)
  })

  it('not for one that was due when 3dit opened, nor with the person looking at it', () => {
    minute = '2026-12-25T10:05'
    const it = nudge(true)
    it.start()
    vi.advanceTimersByTime(NUDGE_EVERY_MS * 3)
    window = makeWindow({ focused: true })
    list = [reminder('2026-12-25T10:05', 'b')]
    vi.advanceTimersByTime(NUDGE_EVERY_MS)
    expect(did).toEqual([])
    it.stop()
  })

  it('with 3dit in front on a Mac there is no bounce to see: its window is opened, or brought back', () => {
    active = true
    for (const [is, does] of [[null, ['open']], [makeWindow({ minimized: true }), ['restore']], [makeWindow(), []]] as const) {
      did = []
      window = is
      minute = '2026-12-25T10:00'
      const it = nudge(true)
      it.check()
      minute = '2026-12-25T10:01'
      it.check()
      expect(did).toEqual(does)
    }
  })

  it('on Windows the taskbar button flashes until the window is looked at', () => {
    const it = nudge(false)
    it.check()
    minute = '2026-12-25T10:01'
    it.check()
    list = [...list, reminder('2026-12-25T10:01', 'b')]
    it.check()
    expect(did).toEqual(['flash true'])
    window!.focus()
    expect(did).toEqual(['flash true', 'flash false'])
    list = [...list, reminder('2026-12-25T10:01', 'c')]
    it.check()
    expect(did).toEqual(['flash true', 'flash false', 'flash true'])
  })

  it('one put off a month is called for in a month, not at once', () => {
    list = [reminder('2027-01-30T10:00')]
    const it = nudge(true)
    it.start()
    vi.advanceTimersByTime(60 * 60_000)
    expect(did).toEqual([])
    it.stop()
  })
})

it('the wall’s minute is this computer’s, and the key is the reminder at its time', () => {
  zone('Asia/Kolkata')
  vi.useFakeTimers({ now: new Date('2026-12-25T20:00:30Z') })
  expect(wallMinute().slice(0, 13)).toBe(localMinute(new Date()).slice(0, 13))
  vi.useRealTimers()
  expect(reminderKey(reminder('2026-12-25T10:00'))).not.toBe(reminderKey(reminder('2026-12-25T10:10')))
})
