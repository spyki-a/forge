import { describe, expect, it } from 'vitest'
import { cellIn, cutoutCancelRequest, cutoutProgressLine, findRequest, isUncut, printName, printOf, printRequest } from '@shared/cutoutCalls'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'

/** What the window may ask of main about cutting out and printing (shared/cutoutCalls.ts), and what it is told. */

const PHOTO = process.platform === 'win32' ? 'C:\\Photos\\Bride 5.30pm.jpg' : '/Photos/Bride 5.30pm.jpg'
const LOOK = { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2' }
const PRINT = { cut: 'subject', box: { x: 0.2, y: 0, width: 0.6, height: 1 }, look: LOOK }
const refusal = (run: () => unknown): string => {
  try {
    run()
  } catch (err) {
    return (err as Error).message
  }
  throw new Error('it was let in')
}

describe('a request to cut out or to print', () => {
  it('comes through with its own fields and nothing else', () => {
    expect(findRequest({ id: 'a', for: 'c1', pictures: [PHOTO], matte: '/etc/x' })).toEqual({ id: 'a', for: 'c1', pictures: [PHOTO] })
    const asked = { ...PRINT, picture: PHOTO, shown: 1080, side: 1080 }
    expect(printRequest({ id: 'a', for: 'c1', prints: [{ ...asked, out: '/tmp/x.png', cell: 3 }] })).toEqual({ id: 'a', for: 'c1', prints: [asked] })
    expect(cutoutCancelRequest({ id: 'a' })).toBe('a')
  })

  it('names only files of this computer, and no refusal repeats what was sent', () => {
    for (const picture of ['\\\\server\\share\\Bride.jpg', 'https://a.test/Bride.jpg', 'Bride.jpg', 'file:///Bride.jpg', 7, null]) {
      expect(refusal(() => findRequest({ id: 'a', for: 'c1', pictures: [picture] }))).toBe(NOT_A_LOCAL_FILE)
      expect(refusal(() => printRequest({ id: 'a', for: 'c1', prints: [{ ...PRINT, picture, shown: 1080, side: 1080 }] }))).toBe(NOT_A_LOCAL_FILE)
    }
    for (const bad of [{ for: 'c1', pictures: [] }, { id: 'a', pictures: [] }, { id: 'a', for: 'c1', pictures: 'Bride' }, { id: 'a', for: 'c1', pictures: Array(201).fill(PHOTO) }, null, 'Bride']) {
      expect(refusal(() => findRequest(bad))).not.toMatch(/Bride/)
    }
    for (const bad of [{ shown: 0 }, { shown: Infinity }, { side: NaN }, { cut: 'Bride' }, { look: { ...LOOK, ink: 'Bride' } }]) {
      expect(refusal(() => printRequest({ id: 'a', for: 'c1', prints: [{ ...PRINT, picture: PHOTO, shown: 1080, side: 1080, ...bad }] }))).not.toMatch(/Bride/)
    }
    refusal(() => cutoutCancelRequest({ id: '' }))
  })

  it('has a print all or not at all', () => {
    expect(printOf({ ...PRINT, more: 1 })).toEqual(PRINT)
    expect(printOf({ ...PRINT, look: { ...LOOK, ground: '#e5281e' } })?.look.ground).toBe('#e5281e')
    const wrong = [
      { cut: 'hung' },
      { cut: undefined },
      { box: undefined },
      { box: { x: 0.5, y: 0, width: 0.6, height: 1 } },
      { box: { x: -0.1, y: 0, width: 0.6, height: 1 } },
      { box: { x: 0, y: 0, width: 0, height: 1 } },
      { box: { x: 0, y: '0', width: 1, height: 1 } },
      { look: undefined },
      { look: { ...LOOK, kind: 'lines' } },
      { look: { ...LOOK, dot: 0.5 } },
      { look: { ...LOOK, dot: 0.001 } },
      { look: { ...LOOK, ink: 'red' } },
      { look: { ...LOOK, paper: '#fff' } },
      { look: { ...LOOK, ground: 'url(x)' } }
    ]
    for (const part of wrong) expect(printOf({ ...PRINT, ...part }), JSON.stringify(part)).toBeNull()
  })
})

describe('a print’s name', () => {
  it('carries its cell, on both systems, and says whether it stands in for a cut-out', () => {
    const name = printName('0123456789abcdef', 12.744, false)
    expect(name).toBe('0123456789abcdef-1274.png')
    expect(cellIn(`C:\\Users\\A\\AppData\\Roaming\\3dit\\prints\\${name}`)).toBe(12.74)
    expect(cellIn(`/Users/a/prints/${name}`)).toBe(12.74)
    expect(isUncut(`/prints/${name}`)).toBe(false)
    const standIn = printName('0123456789abcdef', 4, true)
    expect([cellIn(standIn), isUncut(standIn)]).toEqual([4, true])
    for (const other of ['Bride-1274.png', '0123456789abcdef.png', '0123456789abcdef-1274.jpg', '']) expect([cellIn(other), isUncut(other)]).toEqual([null, false])
  })
})

describe('what is said while it runs', () => {
  it('counts the pictures when there are several', () => {
    expect(cutoutProgressLine({ stage: 'find', at: 2, of: 4 })).toBe('Finding the person or thing in photo 2 of 4')
    expect(cutoutProgressLine({ stage: 'print', at: 3, of: 12 })).toBe('Printing 3 of 12')
    expect(cutoutProgressLine({ stage: 'find', at: 1, of: 1 })).toBe('Finding the person or thing…')
    expect(cutoutProgressLine({ stage: 'find', at: 2, of: 4, waiting: true })).toBe('Waiting for the last picture to finish…')
  })
})
