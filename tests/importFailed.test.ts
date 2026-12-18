import { describe, expect, it } from 'vitest'
import { importFailedText } from '@shared/importFailed'

/*
 * One notice per import (POLISH.md Round 6 item 3): a drop of 150 iPhone
 * photos on Windows put up 150 notices, each closed by its own X, each saying
 * the file's name twice. importFailedText makes the one notice: the name once
 * per file, the first three of them, and the reason once.
 */

const REASON = 'HEIC photos cannot be opened on Windows. Save them as JPEG first.'
const OTHER = 'That file could not be read as a video, picture or sound. It may be damaged, or in a format the app does not open.'

const posix = (n: number): { path: string; reason: string }[] =>
  Array.from({ length: n }, (_, i) => ({ path: `/Users/someone/Pictures/Wedding day/IMG_${1000 + i}.HEIC`, reason: REASON }))

/** How many times `name` is in `text`, as a whole run of characters. */
const times = (text: string, name: string): number => [...text.matchAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))].length

describe('the one notice for the files an import could not take in', () => {
  it('is nothing when every file came in', () => {
    expect(importFailedText([])).toBeNull()
  })

  it('keeps today’s shape for one file: its name, then the reason', () => {
    expect(importFailedText(posix(1))).toBe(`IMG_1000.HEIC: ${REASON}`)
    expect(importFailedText([{ path: 'C:\\Users\\someone\\Pictures\\Bride 5.30pm.heic', reason: REASON }])).toBe(`Bride 5.30pm.heic: ${REASON}`)
  })

  it('names two as "a and b", three as "a, b and c", each once, with the reason they share', () => {
    expect(importFailedText(posix(2))).toBe(`2 files could not be imported: IMG_1000.HEIC and IMG_1001.HEIC. ${REASON}`)
    const three = importFailedText(posix(3))!
    expect(three).toBe(`3 files could not be imported: IMG_1000.HEIC, IMG_1001.HEIC and IMG_1002.HEIC. ${REASON}`)
    for (const n of [1000, 1001, 1002]) expect(times(three, `IMG_${n}.HEIC`)).toBe(1)
    expect(times(three, REASON)).toBe(1)
  })

  it('names the first three of four or twelve and counts the rest; the others’ names are not in it', () => {
    expect(importFailedText(posix(4))).toBe(`4 files could not be imported: IMG_1000.HEIC, IMG_1001.HEIC, IMG_1002.HEIC and 1 more. ${REASON}`)
    const twelve = importFailedText(posix(12))!
    expect(twelve).toBe(`12 files could not be imported: IMG_1000.HEIC, IMG_1001.HEIC, IMG_1002.HEIC and 9 more. ${REASON}`)
    for (const n of [1000, 1001, 1002]) expect(times(twelve, `IMG_${n}.HEIC`)).toBe(1)
    for (let n = 1003; n < 1012; n++) expect(times(twelve, `IMG_${n}`)).toBe(0)
    expect(times(twelve, REASON)).toBe(1)
  })

  it('says how to find each reason when they differ, and gives none of them', () => {
    const mixed = importFailedText([...posix(2), { path: '/Volumes/CARD/DCIM/broken.mp4', reason: OTHER }])!
    expect(mixed).toBe('3 files could not be imported: IMG_1000.HEIC, IMG_1001.HEIC and broken.mp4. Import one of them on its own to see why.')
    expect(mixed).not.toContain(REASON)
    expect(mixed).not.toContain(OTHER)
  })

  it('takes the name from a Windows path and a POSIX path alike, and no folder reaches the notice', () => {
    const text = importFailedText([
      { path: 'D:\\Shoot\\Day 1\\Bride 5.30pm.heic', reason: REASON },
      { path: '/Users/someone/Shoot/Groom.heic', reason: REASON }
    ])!
    expect(text).toBe(`2 files could not be imported: Bride 5.30pm.heic and Groom.heic. ${REASON}`)
    for (const folder of ['Shoot', 'Day 1', 'someone', 'D:', '\\', '/']) expect(text, folder).not.toContain(folder)
    expect(text).not.toMatch(/—/)
  })
})
