import { afterAll, describe, expect, it } from 'vitest'
import { addDays, addMonths, capital, dayWords, fullDay, monthDays, monthWords, weekdays, whenWords } from '../src/shared/month'

/*
 * The calendar's days (src/shared/month.ts). A month is the same whatever zone
 * the computer is in and whatever its clock does that night: in Cairo it goes
 * forward at midnight, in New York back at two, on Lord Howe by half an hour.
 */

const given = process.env.TZ
afterAll(() => {
  if (given === undefined) delete process.env.TZ
  else process.env.TZ = given
})
/** Every zone gives what UTC gives. One is far ahead of it, one far behind. */
const ZONES = ['UTC', 'Asia/Kolkata', 'America/New_York', 'Africa/Cairo', 'Australia/Lord_Howe', 'America/Sao_Paulo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']

describe.each(ZONES)('in %s', (zone) => {
  const here = (): void => {
    process.env.TZ = zone
    // Or the zones are never tried, and all of this passes.
    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone.replace('Calcutta', 'Kolkata')).toBe(zone)
  }

  it('a month is six whole weeks, each day once, in order', () => {
    here()
    for (let year = 2018; year <= 2030; year++) {
      for (let month = 1; month <= 12; month++) {
        const name = `${year}-${String(month).padStart(2, '0')}`
        for (const firstDay of [1, 6, 7]) {
          const days = monthDays(name, firstDay)
          expect(days).toHaveLength(42)
          expect(new Set(days).size, name).toBe(42)
          expect([...days].sort()).toEqual(days)
          expect(days.indexOf(`${name}-01`), name).toBeLessThan(7)
          expect(new Date(`${days[0]}T12:00:00Z`).getUTCDay(), name).toBe(firstDay % 7)
          const long = new Date(Date.UTC(year, month, 0)).getUTCDate()
          expect(days.filter((d) => d.startsWith(name)), name).toHaveLength(long)
        }
      }
    }
  })

  it('a day in words is that day, at that hour', () => {
    here()
    expect(whenWords('2026-04-24T00:00', '2026-04-20T09:00', 'en-GB')).toMatch(/^Fri,? 24 Apr, 00:00$/)
    expect(whenWords('2026-03-08T02:30', '2026-03-07T09:00', 'en-GB')).toBe('tomorrow, 02:30')
    expect(whenWords('2026-04-24T14:30', '2026-04-24T09:00', 'en-US')).toMatch(/^today, 2:30\sPM$/)
    expect(fullDay('2026-12-25', 'en-GB')).toMatch(/^Friday,? 25 December 2026$/)
  })
})

it('the days either side, over a month, a year and a leap day', () => {
  expect([addDays('2026-12-31', 1), addDays('2028-02-28', 1), addDays('2026-03-01', -1), addDays('2026-10-25', 7)]).toEqual(['2027-01-01', '2028-02-29', '2026-02-28', '2026-11-01'])
  expect([addMonths('2026-12', 1), addMonths('2026-01', -1), addMonths('2026-01', 13)]).toEqual(['2027-01', '2025-12', '2027-02'])
})

it('says today, tomorrow and yesterday by the day, not by the hours between', () => {
  expect(dayWords('2026-12-26', '2026-12-25T23:59', 'en-GB')).toBe('tomorrow')
  expect(dayWords('2026-12-24', '2026-12-25T00:01', 'en-GB')).toBe('yesterday')
  expect(dayWords('2026-12-25', '2026-12-25T00:01', 'en-GB')).toBe('today')
  expect(capital(whenWords('2026-12-25T18:00', '2026-12-25T10:00', 'en-GB'))).toBe('Today, 18:00')
  // Another year's is said.
  expect(dayWords('2027-12-28', '2026-12-25', 'en-GB')).toContain('2027')
  expect(dayWords('2026-12-28', '2026-12-25', 'en-GB')).not.toContain('2026')
})

it('the heads are the grid’s own days, and every language’s year and digits are the grid’s', () => {
  expect(weekdays(1, 'en-GB')).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  expect(weekdays(7, 'en-GB')[0]).toBe('Sun')
  expect(weekdays(6, 'en-GB')[0]).toBe('Sat')
  // Thailand's own year is 2569 and Iran's 1405, in other digits.
  for (const locale of ['th-TH', 'fa-IR', 'ar-SA', 'te-IN', 'hi-IN']) expect(monthWords('2026-12', locale), locale).toContain('2026')
})
