import { describe, expect, it } from 'vitest'
import { cellIn, cutoutCancelRequest, cutoutProgressLine, lookingLine, findRequest, isUncut, printName, printOf, printRequest, filmOf, filmsRequest } from '@shared/cutoutCalls'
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

describe('which frames of a video', () => {
  const FILM = { fps: 30, runs: [{ at: 4.5, frames: 90 }, { at: 9, frames: 12, speed: 1.5, to: 2 }] }

  it('come through whole, with their own fields and nothing else', () => {
    expect(filmOf({ ...FILM, more: 1, runs: [{ ...FILM.runs[0], path: 'x' }, FILM.runs[1]] })).toEqual(FILM)
    expect(filmsRequest({ id: 'a', for: 'posters', films: [{ path: PHOTO, film: FILM, out: '/x' }] })).toEqual({ id: 'a', for: 'posters', films: [{ path: PHOTO, film: FILM }] })
    // Thirty seconds are the most, at any rate of pictures.
    for (const fps of [24, 25, 30000 / 1001, 30, 50, 60]) {
      expect(filmOf({ fps, runs: [{ at: 0, frames: Math.round(30 * fps) }] })).not.toBeNull()
      expect(filmOf({ fps, runs: [{ at: 0, frames: Math.round(30 * fps) + 1 }] })).toBeNull()
    }
    expect(filmOf({ fps: 30, runs: Array(120).fill({ at: 1, frames: 2 }) })).not.toBeNull()
  })

  it('or not at all: a number that is none, no whole frames, more than thirty seconds, a speed the app has not', () => {
    const run = (more: object): object => ({ fps: 30, runs: [{ at: 1, frames: 30, ...more }] })
    const wrong = [
      null, 'x', [], { fps: 30 }, { fps: 30, runs: [] }, { fps: 0, runs: [{ at: 1, frames: 30 }] }, { fps: NaN, runs: [{ at: 1, frames: 30 }] }, { fps: 241, runs: [{ at: 1, frames: 30 }] },
      { fps: 30, runs: Array(121).fill({ at: 1, frames: 2 }) }, { fps: 30, runs: [{ at: 1, frames: 500 }, { at: 1, frames: 500 }] }, { fps: 30, runs: [null] },
      run({ at: -1 }), run({ at: Infinity }), run({ at: '1' }), run({ at: 90_000 }), run({ frames: 0 }), run({ frames: 1.5 }), run({ frames: -3 }), run({ frames: '30' }), run({ speed: 0 }), run({ speed: 9 }), run({ to: 0.05 }), run({ speed: NaN })
    ]
    for (const film of wrong) {
      expect(filmOf(film), JSON.stringify(film)).toBeNull()
      expect(refusal(() => filmsRequest({ id: 'a', for: 'p', films: [{ path: PHOTO, film }] }))).not.toMatch(/Bride/)
    }
    expect(refusal(() => filmsRequest({ id: 'a', for: 'p', films: [{ path: '\\\\server\\share\\Bride.mp4', film: FILM }] }))).toBe(NOT_A_LOCAL_FILE)
    refusal(() => filmsRequest({ id: 'a', for: 'p', films: Array(201).fill({ path: PHOTO, film: FILM }) }))
  })

  it('go with a print, and so does the size it had: even, no larger than 3dit makes one, and never a cut by clear parts', () => {
    const ask = { ...PRINT, cut: 'subject', picture: PHOTO, shown: 1080, side: 1080, film: FILM }
    const as = { width: 1080, height: 1300, cell: 12.74 }
    const asked = (more: object): object => printRequest({ id: 'a', for: 'c1', prints: [{ ...ask, ...more }] })
    expect(asked({ as, row: 1 })).toEqual({ id: 'a', for: 'c1', prints: [{ ...ask, as }] })
    expect(asked({ as: { ...as, cell: null } })).toMatchObject({ prints: [{ as: { cell: null } }] })
    for (const bad of [{ film: { fps: 30 } }, { film: null }, { cut: 'clear' }, { as: { ...as, width: 1081 } }, { as: { ...as, height: 4000 } }, { as: { width: 1080, height: 1300 } }, { as: { ...as, cell: 0 } }, { as, film: undefined }]) refusal(() => asked(bad))
    expect(printRequest({ id: 'a', for: 'c1', prints: [ask], row: { at: 3, of: 9, x: 1 } }).row).toEqual({ at: 3, of: 9 })
    expect(printRequest({ id: 'a', for: 'c1', prints: [ask], row: { at: 0, of: 9 } }).row).toBeUndefined()
  })
})

describe('a print’s name', () => {
  it('carries its cell, on both systems, and says whether it stands in for a cut-out', () => {
    const name = printName('0123456789abcdef', 12.744, 'cut')
    expect(name).toBe('0123456789abcdef-1274.png')
    expect(cellIn(`C:\\Users\\A\\AppData\\Roaming\\3dit\\prints\\${name}`)).toBe(12.74)
    expect(cellIn(`/Users/a/prints/${name}`)).toBe(12.74)
    expect(isUncut(`/prints/${name}`)).toBe(false)
    const standIn = printName('0123456789abcdef', 4, 'uncut')
    expect([cellIn(standIn), isUncut(standIn)]).toEqual([4, true])
    for (const other of ['Bride-1274.png', '0123456789abcdef.png', '0123456789abcdef-1274.jpg', '']) expect([cellIn(other), isUncut(other)]).toEqual([null, false])
    // A film's three. Its outline is found by the name of its colours.
    const films = (['film', 'uncut-film', 'matte'] as const).map((kind) => printName('0123456789abcdef', 12.744, kind))
    expect(films).toEqual(['0123456789abcdef-1274.mp4', '0123456789abcdef-1274.uncut.mp4', '0123456789abcdef-1274.matte.mp4'])
    expect(films.map((film) => [cellIn(film), isUncut(film)])).toEqual([[12.74, false], [12.74, true], [12.74, false]])
  })
})

describe('what is said while it runs', () => {
  it('counts the pictures when there are several', () => {
    expect(cutoutProgressLine({ stage: 'find', at: 2, of: 4 })).toBe('Finding the person or thing in photo 2 of 4')
    expect(cutoutProgressLine({ stage: 'print', at: 3, of: 12 })).toBe('Printing 3 of 12')
    expect(cutoutProgressLine({ stage: 'find', at: 1, of: 1 })).toBe('Finding the person or thing…')
    expect(cutoutProgressLine({ stage: 'find', at: 2, of: 4, waiting: true })).toBe('Waiting for the last picture to finish…')
  })

  it('and the videos, whose finder and whose print are others', () => {
    const film = true as const
    expect(cutoutProgressLine({ stage: 'find', at: 1, of: 2, film })).toBe('Finding the person in video 1 of 2')
    expect(cutoutProgressLine({ stage: 'print', at: 3, of: 9, film })).toBe('Printing moving picture 3 of 9')
    expect(cutoutProgressLine({ stage: 'print', at: 1, of: 9, film, waiting: true })).toBe('Waiting for the last picture to finish…')
    // Nobody can be found without the person finder, and the page says that it is not there.
    const said = (at: number, of: number): string[] => [true, false].flatMap((finder) => [true, false].map((talk) => lookingLine({ at, of }, finder, talk)))
    expect(said(3, 11)).toEqual(['Finding you in part 3 of 11', 'Finding the person in video 3 of 11', 'Looking at your video, part 3 of 11', 'Looking at video 3 of 11'])
    expect(said(1, 1)).toEqual(['Finding you in your video', 'Finding the person…', 'Looking at your video', 'Looking at your video'])
  })
})
