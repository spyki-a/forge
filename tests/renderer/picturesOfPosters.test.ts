import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrintWant } from '@shared/posters/place'
import { stretchOf } from '@shared/posters/pictures'
import type { Project } from '@shared/timeline'
import { useCatalog } from '../../src/renderer/src/catalog'
import { createPictures, PictureGone, type PosterPictures, type Shown } from '../../src/renderer/src/posterPictures'
import { catalog, openProject, photoAt, placeOf, playMain, stubPage, videoAt, type PlayedMain } from './postersMain'

/*
 * What is known of the pictures of posters (src/renderer/src/posterPictures.ts),
 * by itself: both pages of Narration ask it. Main is played (postersMain.ts).
 * What the typed page makes of it is postersStore.test.ts's and posterVideos.test.ts's.
 */
let main: PlayedMain
let p: Project
let fetching: unknown
let pictures: PosterPictures
const rest = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve()
  await new Promise((go) => setTimeout(go, 0))
}
beforeEach(() => {
  main = playMain()
  stubPage(main)
  useCatalog.setState({ ...useCatalog.getInitialState(), catalog, root: '/app/assets' })
  p = openProject([], { assets: [...['bust', 'couple', 'hung'].map(photoAt), videoAt('bust-talk'), videoAt('couple-talk')] })
  fetching = null
  pictures = createPictures({ get: () => ({ project: p, personFetch: fetching }) })
})
afterEach(() => vi.unstubAllGlobals())

const photo = (name: string): Shown => ({ picture: { asset: `asset-${name}` } })
const film = (name: string, from = 0, seconds = 3): Shown => ({ picture: { asset: `asset-${name}`, from }, film: stretchOf({ asset: '', from }, 30, seconds) })
/** What main was asked to look at, in order: a photo's or a video's name. */
const asked = (): string[] => [...main.finds.filter((f) => f.for === 'posters-photos').flatMap((f) => f.pictures), ...main.films.flatMap((f) => f.films.map((one) => one.path))].map((path) => path.split('/').pop()!)
/** Asks, and keeps what it was told; `over` once it resolves. */
function find(about: 'words' | 'talk', ...wanted: Shown[]): { said: string[]; over: boolean; stop: AbortController } {
  const ask = { said: [] as string[], over: false, stop: new AbortController() }
  void pictures.find(p, wanted, about, (at, of, isFilm) => ask.said.push(`${isFilm ? 'video' : 'photo'} ${at}/${of}`), ask.stop.signal).then(() => (ask.over = true))
  return ask
}
const want = (shown: Shown, more: Partial<PrintWant> = {}): PrintWant => {
  const what = { picture: shown.picture, cut: 'subject' as const, box: { x: 0, y: 0, width: 1, height: 1 }, width: 900, height: 1200, shown: 900, side: 1080, look: { kind: 'dots' as const, dot: 0.01, ink: '#000000', paper: '#ffffff' }, ...(shown.film ? { film: shown.film } : {}), ...more }
  return { key: JSON.stringify(what), ...what }
}
const print = (wants: PrintWant[], stop = new AbortController()): ReturnType<PosterPictures['print']> => pictures.print(p, wants, () => undefined, stop.signal)

describe('finding out', () => {
  it('the app’s own at once, photos one at a time, then videos one at a time; and it says which of how many', async () => {
    main.holding = new Set(['bust', 'bust-talk'])
    const ask = find('words', film('bust-talk'), photo('bust'), { picture: { prop: 'rings' } }, photo('couple'))
    await rest()
    expect([asked(), pictures.known(p, { picture: { prop: 'rings' } }), ask.said, ask.over]).toEqual([['bust.jpg'], expect.objectContaining({ clear: true }), ['photo 1/2'], false])
    main.held.get('bust')!()
    await rest()
    expect([asked(), ask.said.at(-1), ask.over]).toEqual([['bust.jpg', 'couple.jpg', 'bust-talk.mp4'], 'video 1/1', false])
    main.held.get('bust-talk')!()
    await rest()
    expect(ask.over).toBe(true)
    const known = pictures.known(p, film('bust-talk'))
    // The page asks in a selector.
    expect(pictures.known(p, film('bust-talk'))).toBe(known)
    expect([pictures.still(p, film('bust-talk')), pictures.still(p, photo('bust'))]).toEqual(['/stills/bust-talk.1.jpg', null])
  })

  it('both pages ask, and what one has found out the other has: nothing is looked at twice', async () => {
    main.holding = new Set(['bust', 'bust-talk'])
    const words = find('words', photo('bust'), film('bust-talk'))
    await rest()
    const talk = find('talk', film('bust-talk'), film('couple-talk'))
    await rest()
    main.held.get('bust')!()
    await rest()
    main.held.get('bust-talk')!()
    await rest()
    expect([words.over, talk.over]).toEqual([true, true])
    expect(asked().sort()).toEqual(['bust-talk.mp4', 'bust.jpg', 'couple-talk.mp4'])
  })

  it('a newer call of the same page takes the place of the older one, and what nobody wants any more is stopped', async () => {
    main.holding = new Set(['bust', 'couple'])
    const first = find('words', photo('bust'))
    await rest()
    const talk = find('talk', photo('bust'))
    const second = find('words', photo('couple'))
    await rest()
    // The talk still waits for it.
    expect([first.over, second.over, main.cancelled]).toEqual([true, false, []])
    talk.stop.abort()
    await rest()
    expect([talk.over, main.cancelled, asked()]).toEqual([true, [main.finds.find((f) => f.pictures[0] === placeOf('bust.jpg'))!.id], ['bust.jpg', 'couple.jpg']])
    main.held.get('couple')!()
    await rest()
    expect([second.over, pictures.known(p, photo('bust')), pictures.known(p, photo('couple'))]).toEqual([true, null, expect.anything()])
  })

  it('asked again at each letter it keeps nothing of the calls before', async () => {
    const { signal } = new AbortController()
    const [add, remove] = [vi.spyOn(signal, 'addEventListener'), vi.spyOn(signal, 'removeEventListener')]
    const hears = (): number => add.mock.calls.length - remove.mock.calls.length
    main.holding = new Set(['bust'])
    for (let i = 0; i < 20; i++) void pictures.find(p, [photo('bust')], 'words', () => undefined, signal)
    expect(hears()).toBe(1)
    await rest()
    main.held.get('bust')!()
    await rest()
    expect(hears()).toBe(0)
  })

  it('one place in a video is not another, nor is a longer look at it', async () => {
    find('words', film('bust-talk'))
    await rest()
    expect(pictures.known(p, film('bust-talk'))).not.toBeNull()
    expect([pictures.known(p, film('bust-talk', 2)), pictures.known(p, film('bust-talk', 0, 5))]).toEqual([null, null])
    // Where nobody has said yet where it begins there is nothing to look at.
    expect(find('talk', { picture: { asset: 'asset-bust-talk' } }).said).toEqual([])
  })

  it('videos wait for the person finder that is on its way, and photos do not', async () => {
    fetching = { at: 0 }
    const ask = find('words', film('bust-talk'), photo('bust'))
    await rest()
    expect([asked(), ask.over]).toEqual([['bust.jpg'], false])
    fetching = null
    pictures.resume()
    await rest()
    expect([asked(), ask.over]).toEqual([['bust.jpg', 'bust-talk.mp4'], true])
  })

  it('without a finder it is whole and says why, and is forgotten by itself: videos for theirs, photos for theirs', async () => {
    main.person = { present: false, bytes: 1 }
    main.without = 'finder'
    find('words', photo('bust'), film('bust-talk'))
    await rest()
    const whys = (): unknown[] => [pictures.whole(p, photo('bust')), pictures.whole(p, film('bust-talk'))]
    expect(whys()).toEqual(['finder', 'finder'])
    expect(pictures.forget(['finder'], 'videos')).toBe(true)
    expect([whys(), pictures.known(p, film('bust-talk'))]).toEqual([['finder', null], null])
    expect(pictures.forget(['finder'], 'videos')).toBe(false)
    expect([pictures.forget(['finder'], 'photos'), whys()]).toEqual([true, [null, null]])
  })

  it('one that fails is used as it is, and one that is not there is said to be gone until its file is found again', async () => {
    main.gone = new Set(['bust-talk', 'hung'])
    const ask = find('words', photo('hung'), film('bust-talk'))
    await rest()
    expect([ask.over, pictures.known(p, photo('hung')), pictures.known(p, film('bust-talk'))]).toEqual([true, 'gone', 'gone'])
    pictures.retry(new Set([placeOf('bust-talk.mp4')]))
    expect([pictures.known(p, photo('hung')), pictures.known(p, film('bust-talk'))]).toEqual(['gone', null])
    main.forge.findFilms = async () => Promise.reject(new Error('it broke'))
    main.gone.clear()
    find('words', film('couple-talk'))
    await rest()
    expect(pictures.whole(p, film('couple-talk'))).toBe('failed')
  })
})

describe('the large prints', () => {
  it('come with the app’s own pictures placed, and films ask with their frames', async () => {
    find('words', film('bust-talk'), { picture: { prop: 'rings' } })
    await rest()
    const [moving, prop] = [want(film('bust-talk')), want({ picture: { prop: 'rings' } })]
    const got = await print([moving, prop])
    expect(got!.prints.get(moving.key)).toMatchObject({ frames: 90, matte: expect.stringMatching(/\.matte\.mp4$/) })
    expect([...got!.props.keys()]).toEqual(['rings'])
    expect(main.prints[0].prints).toEqual([expect.objectContaining({ picture: placeOf('bust-talk.mp4'), film: film('bust-talk').film }), expect.not.objectContaining({ film: expect.anything() })])
  })

  it('null when it is stopped, and when an outline has left the disk: that one is found again', async () => {
    find('words', photo('bust'), film('bust-talk'), film('bust-talk', 4))
    await rest()
    const stop = new AbortController()
    main.printGate = new Promise(() => undefined)
    const stopped = print([want(photo('bust'))], stop)
    await rest()
    stop.abort()
    expect(await stopped).toBeNull()
    expect(main.cancelled).toEqual([main.prints[0].id])
    main.printGate = null
    main.uncut = new Set(['bust'])
    expect(await print([want(photo('bust'))])).toBeNull()
    expect(pictures.known(p, photo('bust'))).toBeNull()
    // Without the person finder no part of the video is known any more.
    main.person = { present: false, bytes: 1 }
    expect(await print([want(film('bust-talk'))])).toBeNull()
    expect([pictures.known(p, film('bust-talk')), pictures.known(p, film('bust-talk', 4))]).toEqual([null, null])
  })

  it('rejects when the file is not there', async () => {
    find('words', film('bust-talk'))
    await rest()
    main.gone = new Set(['bust-talk'])
    await expect(print([want(film('bust-talk'))])).rejects.toBeInstanceOf(PictureGone)
    expect(pictures.known(p, film('bust-talk'))).toBe('gone')
  })
})

describe('the small prints', () => {
  it('a video’s is a still one, of the small picture of the part that is shown', async () => {
    find('words', film('bust-talk'), film('bust-talk', 4))
    await rest()
    const [cut, whole] = [want(film('bust-talk', 4)), want(film('bust-talk', 4), { cut: 'whole' })]
    pictures.faces(p, [cut, whole], 'words')
    await rest()
    const asks = main.prints.flatMap((one) => one.prints)
    expect(asks.map(({ picture, cut, film }) => [picture, cut, film])).toEqual([['/stills/bust-talk.2.png', 'clear', undefined], ['/stills/bust-talk.2.jpg', 'whole', undefined]])
    expect([pictures.face(cut), pictures.face(want(film('bust-talk')))]).toEqual([expect.stringContaining('/prints/'), null])
    // Each once.
    pictures.faces(p, [cut, whole], 'words')
    await rest()
    expect(main.prints).toHaveLength(1)
  })
  it('of both pages: what one asks for does not throw out what the other waits for', async () => {
    find('words', photo('bust'), film('bust-talk'))
    await rest()
    // Four at a time, and the fifth is still to come when the other page asks.
    const words = [1, 2, 3, 4, 5].map((n) => want(photo('bust'), { shown: 900 + n }))
    const talk = want(film('bust-talk'))
    pictures.faces(p, words, 'words')
    pictures.faces(p, [talk], 'talk')
    await rest()
    await rest()
    expect([...words, talk].map((one) => pictures.face(one))).toEqual(Array(6).fill(expect.stringContaining('/prints/')))
  })
})
