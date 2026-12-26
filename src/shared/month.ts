/**
 * The Notepad's calendar: the days of a month, and a day in words.
 *
 * A day is its text, 'YYYY-MM-DD', and the arithmetic on it is in UTC, where
 * every day has a midnight and 24 hours. A local one may have neither: in Cairo
 * the clock goes forward AT midnight, and where it goes back a day has 25 hours,
 * so 24 on from its midnight is still that day and stood in the month twice.
 * Nothing here reads the clock or the time zone.
 *
 * THIS FILE IMPORTS NOTHING (src/shared/notepad.ts says why).
 */

const DAY_MS = 86_400_000

const utc = (at: string): number => Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1, +(at.slice(8, 10) || 1), +at.slice(11, 13), +at.slice(14, 16))
const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export const addDays = (day: string, n: number): string => dayOf(utc(day) + n * DAY_MS)

/** 'YYYY-MM', n months on. */
export function addMonths(month: string, n: number): string {
  return dayOf(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + n, 1)).slice(0, 7)
}

/** The six weeks that hold a month, always six so that nothing under them moves. `firstDay`: 1 Monday to 7 Sunday. */
export function monthDays(month: string, firstDay: number): string[] {
  const first = `${month}-01`
  const before = (new Date(utc(first)).getUTCDay() - firstDay + 7) % 7
  return Array.from({ length: 42 }, (_, i) => addDays(first, i - before))
}

/*
 * In words, in the computer's own language and its own twelve or twenty-four
 * hours, as the day and time boxes beside them are. Always the Gregorian year
 * and plain digits: the grid's are, and a Thai or Persian computer's own would
 * print another year over it.
 */
const words = (at: string, options: Intl.DateTimeFormatOptions, locale?: string): string =>
  new Intl.DateTimeFormat(locale, { calendar: 'gregory', numberingSystem: 'latn', timeZone: 'UTC', ...options }).format(utc(at))

export const monthWords = (month: string, locale?: string): string => words(`${month}-01`, { month: 'long', year: 'numeric' }, locale)

/** A day in full, for its button's name. */
export const fullDay = (day: string, locale?: string): string => words(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, locale)

/** The heads of the seven columns. 2024 began on a Monday. */
export const weekdays = (firstDay: number, locale?: string): string[] =>
  Array.from({ length: 7 }, (_, i) => words(addDays('2024-01-01', firstDay - 1 + i), { weekday: 'short' }, locale))

/** 'today', 'tomorrow', 'yesterday', or the day; with its year when that is not this one. */
export function dayWords(day: string, today: string, locale?: string): string {
  const off = Math.round((utc(day.slice(0, 10)) - utc(today.slice(0, 10))) / DAY_MS)
  if (off === 0) return 'today'
  if (off === 1) return 'tomorrow'
  if (off === -1) return 'yesterday'
  return words(day.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }, locale)
}

/** 'tomorrow, 10:00'. `at` and `now` are local minutes, 'YYYY-MM-DDTHH:MM'. */
export const whenWords = (at: string, now: string, locale?: string): string => `${dayWords(at, now, locale)}, ${words(at, { timeStyle: 'short' }, locale)}`

/** The first letter of a line. A language with no capitals is left as it is. */
export const capital = (line: string): string => line.slice(0, 1).toUpperCase() + line.slice(1)
