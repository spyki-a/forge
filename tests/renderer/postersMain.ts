import { vi } from 'vitest'
import { APP_PROP_FILES, type AssetCatalog } from '@shared/assets/catalog'
import type { CutFacts } from '@shared/cutout'
import { FILM_NOT_READ, type CutoutProgress, type FilmsRequest, type FindRequest, type FoundFilm, type FoundPicture, type PrintedPicture, type PrintRequest, type WholeBecause } from '@shared/cutoutCalls'
import { wholePicture } from '@shared/cutoutFacts'
import { emptyProject, DEFAULT_SETTINGS, type MediaAsset, type Project } from '@shared/timeline'
import { PICTURES, TALL, type PictureName } from '../fixtures/posters'

/*
 * Main as the Narration tile meets it, for the tests that run the real store:
 * it finds what is in a photo by the photo's name (fixtures/posters PICTURES:
 * "bust", "couple-2"), knows the app's own props, and prints. What it was
 * asked is kept, and any answer can be held back.
 */

let folder = 0
/** A photo's place, another one in every test: what the store knows of a file it keeps for as long as the app is open. */
export const placeOf = (file: string): string => `/photos/${folder}/${file}`
export const photoAt = (name: string): MediaAsset => ({
  id: `asset-${name}`, path: placeOf(`${name}.jpg`), name: `${name}.jpg`, kind: 'image', durationFrames: 300, width: 1200, height: 1500, fps: null, hasVideo: true, hasAudio: false, size: 1000
})
/** Ten seconds of film. */
export const videoAt = (name: string): MediaAsset => ({ ...photoAt(name), path: placeOf(`${name}.mp4`), name: `${name}.mp4`, kind: 'video', fps: 30, hasAudio: true })
export const catalog: AssetCatalog = {
  version: 1, entries: APP_PROP_FILES.map((file) => ({ id: file, kind: 'prop' as const, name: file.replace('.png', '').replace(/_/g, ' '), file: `app_props/${file}`, tags: [] }))
} as unknown as AssetCatalog

const nameIn = (path: string): string => path.split('/').pop()!.replace(/\.\w+$/, '')

export interface PlayedMain {
  finds: FindRequest[]
  /** The videos whose person was asked for. */
  films: FilmsRequest[]
  /** The person finder: here or not; null, there is no AI helper to ask. */
  person: { present: boolean; bytes: number } | null
  /** Its fetch waits while this is set, and fails with this error. */
  fetchGate: Promise<void> | null
  fetchFails: Error | null
  prints: PrintRequest[]
  cancelled: string[]
  drawn: string[]
  /** Photos whose finding waits, by name; `letGo` answers them. */
  held: Map<string, () => void>
  holding: Set<string>
  /** Every print waits while this is set. */
  printGate: Promise<void> | null
  without: WholeBecause | null
  gone: Set<string>
  /** Videos that are there and cannot be read now, and why. */
  unread: Map<string, 'failed' | 'full'>
  /** The second the pictures of a video end. */
  ends: Map<string, number>
  /** How loud a file is, by its path; one that is not here has no sound. */
  levels: Map<string, Uint8Array>
  /** The files that were listened to, and what of it waits. */
  listened: string[]
  levelsGate: Promise<void> | null
  /** Prints whose outline is not on the disk any more, once each. */
  uncut: Set<string>
  say: (update: CutoutProgress) => void
  /** How many hear it. */
  hearing: () => number
  forge: Record<string, unknown>
}

export function playMain(): PlayedMain {
  folder++
  const running = new Map<string, { id: string; stop: () => void }>()
  const listeners = new Set<(update: CutoutProgress) => void>()
  let made = 0
  const main: PlayedMain = {
    finds: [], films: [], person: { present: true, bytes: 249_537 }, fetchGate: null, fetchFails: null, prints: [], cancelled: [], drawn: [], held: new Map(), holding: new Set(), printGate: null, without: null, gone: new Set(), unread: new Map(), ends: new Map(), levels: new Map(), listened: [], levelsGate: null, uncut: new Set(),
    say: (update) => listeners.forEach((hear) => hear(update)),
    hearing: () => listeners.size,
    forge: {}
  }
  /** As src/main/cutouts.ts: a newer call for the same thing stops the older one, and a Stop ends it. */
  const only = async <T>({ id, for: about }: { id: string; for: string }, work: () => Promise<T>): Promise<T> => {
    if (main.cancelled.includes(id)) throw new Error('Cancelled')
    running.get(about)?.stop()
    let stopped = false
    const stop = new Promise<never>((_, no) => running.set(about, { id, stop: () => ((stopped = true), no(new Error('Cancelled'))) }))
    stop.catch(() => undefined)
    const answer = await Promise.race([work(), stop])
    if (stopped) throw new Error('Cancelled')
    return answer
  }
  const factsOf = (path: string): FoundPicture => {
    const name = nameIn(path)
    if (path.includes('app_props')) return { path, cut: 'clear', facts: PICTURES.thing }
    if (main.gone.has(name)) return { path, gone: true }
    if (main.without) return { path, cut: 'whole', facts: wholePicture(1200, 1500), because: main.without }
    const facts: CutFacts = PICTURES[name.replace(/-.*/, '') as PictureName]
    return facts.found ? { path, cut: 'subject', facts } : { path, cut: 'whole', facts, because: 'none' }
  }
  main.forge = {
    levels: async ({ id, path }: { id: string; path: string }) => {
      main.listened.push(path)
      await main.levelsGate
      if (main.cancelled.includes(id)) throw new Error('Cancelled')
      if (main.gone.has(nameIn(path))) throw new Error('That file could not be read')
      return main.levels.get(path) ?? new Uint8Array()
    },
    cancelLevels: async (id: string) => void main.cancelled.push(id),
    findCutouts: (request: FindRequest) => {
      main.finds.push(request)
      return only(request, async () => {
        for (const path of request.pictures) if (main.holding.has(nameIn(path))) await new Promise<void>((go) => main.held.set(nameIn(path), go))
        return request.pictures.map(factsOf)
      })
    },
    findFilms: (request: FilmsRequest) => {
      main.films.push(request)
      return only(request, async () => {
        const answers: FoundFilm[] = []
        for (const { path } of request.films) {
          const name = nameIn(path)
          if (main.holding.has(name)) await new Promise<void>((go) => main.held.set(name, go))
          const facts: CutFacts = PICTURES[name.replace(/-.*/, '') as PictureName]
          const whole = `/stills/${name}.${main.films.length}.jpg`
          const [unread, last] = [main.unread.get(name), main.ends.get(name)]
          const ends = last === undefined ? {} : { ends: last }
          if (main.gone.has(name)) answers.push({ gone: true })
          else if (unread) answers.push({ unread: true, ...(unread === 'full' ? { full: true } : {}) })
          else if (!main.person?.present) answers.push({ cut: 'whole', facts: wholePicture(1200, 1500), still: { whole }, because: main.person ? 'finder' : 'helper', ...ends })
          else answers.push({ cut: 'subject', facts, still: { whole, cut: whole.replace('.jpg', '.png') }, ...ends })
        }
        return answers
      })
    },
    peopleModel: async ({ download }: { download?: boolean }) => {
      if (!main.person) throw new Error('There is no AI helper')
      if (download) {
        await main.fetchGate
        if (main.fetchFails) throw main.fetchFails
        main.person.present = true
      }
      return { ...main.person }
    },
    onPeopleModelProgress: () => () => undefined,
    printCutouts: (request: PrintRequest) => {
      main.prints.push(request)
      return only(request, async () => {
        if (main.printGate) await main.printGate
        return request.prints.map((ask, i): PrintedPicture => {
          main.say({ id: request.id, stage: 'print', at: i + 1, of: request.prints.length, ...(ask.film ? { film: true } : {}) })
          if (main.gone.has(nameIn(ask.picture))) return { missing: 'picture' }
          if (main.uncut.delete(nameIn(ask.picture))) return { missing: 'cut' }
          if (ask.film) {
            if (main.unread.has(nameIn(ask.picture))) throw new Error(FILM_NOT_READ)
            if (ask.cut === 'subject' && !main.person?.present) return { missing: main.person ? 'finder' : 'helper' }
            const name = `/prints/${String(++made).padStart(16, '0')}-1200`
            return { path: `${name}.mp4`, width: 900, height: 1200, size: 7000, frames: ask.film.runs[0].frames, ...(ask.cut === 'subject' ? { matte: `${name}.matte.mp4` } : {}) }
          }
          return { path: `/prints/${String(++made).padStart(16, '0')}-1200.png`, width: 900, height: 1200, size: 5000 }
        })
      })
    },
    cancelCutouts: async ({ id }: { id: string }) => {
      main.cancelled.push(id)
      for (const [about, run] of running) if (run.id === id) (running.delete(about), run.stop())
    },
    onCutoutProgress: (hear: (update: CutoutProgress) => void) => (listeners.add(hear), () => listeners.delete(hear)),
    placeAsset: async (file: string): Promise<MediaAsset> => ({ ...photoAt(nameIn(file)), id: `lib-${nameIn(file)}`, path: `/app/assets/${file}`, library: true }),
    renderSolid: async ({ clipId }: { clipId: string }) => (main.drawn.push(clipId), `/cards/${clipId}.png`),
    writeTitleImage: async (clipId: string) => (main.drawn.push(clipId), `/cards/${clipId}.png`),
    listDropped: async (paths: string[]) => ({ loose: paths, folders: [] }),
    probe: async (paths: string[]) => ({
      assets: paths.map((path): MediaAsset => (path.endsWith('.jpg') ? photoAt(nameIn(path)) : path.endsWith('.heic') ? { ...photoAt(nameIn(path)), source: path } : { ...photoAt(nameIn(path)), path, name: path.split('/').pop()!, kind: path.endsWith('.mp4') ? 'video' : 'audio' })),
      failed: []
    }),
    pickMedia: async () => [],
    cancelSplit: async () => undefined
  }
  return main
}

/** What the page has that node has not. The letters are measured by the fixtures (vi.mock of posters/letters). */
export function stubPage(main: PlayedMain): void {
  const page = new EventTarget()
  const remove = page.removeEventListener.bind(page)
  // Node reads `true` here as no capture, and leaves the listener where it is; a page reads it as it was added.
  page.removeEventListener = (type, listener, options) => remove(type, listener, typeof options === 'boolean' ? { capture: options } : options)
  vi.stubGlobal('window', Object.assign(page, { forge: main.forge }))
  const canvas = { width: 0, height: 0, getContext: () => ({}), toBlob: (done: (blob: null) => void) => done(null) }
  vi.stubGlobal('document', { createElement: () => canvas })
}

export const FACES = new Set(['Anton', 'Bricolage Grotesque', 'Noto Sans Telugu', 'Noto Sans Devanagari'])

export const openProject = (photos: readonly string[] = [], more: Partial<Project> = {}): Project => ({
  ...emptyProject('Posters'), settings: { ...DEFAULT_SETTINGS, ...TALL, fps: 30 }, assets: photos.map(photoAt), ...more
})
