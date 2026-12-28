import type { PrintedFile, WholeBecause } from '@shared/cutoutCalls'
import { wholePicture } from '@shared/cutoutFacts'
import type { KnownPicture, PrintWant } from '@shared/posters/place'
import type { PosterPicture } from '@shared/posters/types'
import type { MediaAsset } from '@shared/timeline'
import type { News, PosterPictures, Shown } from '../../src/renderer/src/posterPictures'
import { PICTURES, type PictureName } from '../fixtures/posters'
import { photoAt } from './postersMain'

/*
 * What is known of the pictures, played for "My video": every stretch of a
 * video holds the same person, a prop is a thing, and a print is a name. What
 * was asked is kept, and any answer can be held back or stopped.
 */
export interface PlayedPictures extends PosterPictures {
  /** Each call of `find`, by what it was to look for. */
  finds: Shown[][]
  /** How often the look at a video was stopped with no newer call there that wants the same. */
  cutShort: number
  prints: PrintWant[][]
  /** What a video shows; null: nobody. */
  looks: PictureName | null
  because: WholeBecause
  gone: Set<string>
  /** While these are set, a find or a print waits for them. */
  findGate: Promise<void> | null
  printGate: Promise<void> | null
  failing: boolean
  /** Whatever is known is forgotten. */
  clear: () => void
}

const keyOf = ({ picture, film }: Shown): string => JSON.stringify([picture, film])
export function playPictures(): PlayedPictures {
  const known = new Map<string, KnownPicture>()
  const hearing = new Set<(what: News) => void>()
  let made = 0
  const until = (gate: Promise<void> | null, signal: AbortSignal): Promise<unknown> => Promise.race([gate ?? Promise.resolve(), new Promise((go) => signal.addEventListener('abort', go, { once: true }))])
  const nameOf = (picture: PosterPicture): string => ('asset' in picture ? picture.asset : picture.prop)
  const world: PlayedPictures = {
    finds: [], cutShort: 0, prints: [], looks: 'selfie', because: 'none', gone: new Set(), findGate: null, printGate: null, failing: false,
    clear: () => known.clear(),
    known: (_, shown) => (world.gone.has(nameOf(shown.picture)) ? 'gone' : (known.get(keyOf(shown)) ?? null)),
    path: (_, picture) => `/pictures/${nameOf(picture)}`,
    still: (_, shown) => (known.has(keyOf(shown)) ? `/stills/${nameOf(shown.picture)}.jpg` : null),
    whole: (_, shown) => (known.get(keyOf(shown))?.facts.found === false ? world.because : null),
    async find(_, wanted, __, said, signal) {
      const own = [...wanted]
      world.finds.push(own)
      const isFilm = ({ picture, film }: Shown): boolean => 'asset' in picture && film !== undefined
      // The app's own pictures are read at once, beside the look at a video, and each kind is counted by itself.
      for (const shown of [...wanted].sort((a, b) => Number('asset' in a.picture) - Number('asset' in b.picture))) {
        // What is known is not looked for again, and is no news.
        if (known.has(keyOf(shown))) continue
        const video = isFilm(shown)
        const like = wanted.filter((one) => isFilm(one) === video)
        said(like.indexOf(shown) + 1, like.length, video)
        if ('asset' in shown.picture) {
          const cut = (): void => void (world.finds.at(-1) === own && world.cutShort++)
          signal.addEventListener('abort', cut)
          await until(world.findGate, signal)
          signal.removeEventListener('abort', cut)
        }
        if (signal.aborted) return
        const facts = !video ? PICTURES.thing : world.looks ? PICTURES[world.looks] : wholePicture(1080, 1920)
        known.set(keyOf(shown), { picture: shown.picture, facts, clear: 'prop' in shown.picture })
        hearing.forEach((run) => run('found'))
      }
    },
    forget: (because) => {
      const again = [...known].filter(([, one]) => !one.facts.found && because.includes(world.because))
      for (const [key] of again) known.delete(key)
      if (again.length > 0) hearing.forEach((run) => run('forgotten'))
      return again.length > 0
    },
    unread: () => null,
    seconds: () => null,
    retry: () => undefined,
    resume: () => undefined,
    face: ({ key }) => `/faces/${key.length}`,
    faces: () => undefined,
    async print(_, wants, said, signal) {
      world.prints.push([...wants])
      const prints = new Map<string, PrintedFile>()
      const props = new Map<string, MediaAsset>()
      for (const [i, want] of wants.entries()) {
        said(`Printing ${i + 1} of ${wants.length}`, i, wants.length)
        await until(world.printGate, signal)
        if (signal.aborted) return null
        if (world.failing) throw new Error('no')
        const film = (want as { film?: { runs: { frames: number }[] } }).film
        const path = `/prints/${String(++made).padStart(16, '0')}-1200`
        prints.set(want.key, { path: `${path}.${film ? 'mp4' : 'png'}`, width: 900, height: 1200, size: 5000, ...(film ? { frames: film.runs.reduce((n, r) => n + r.frames, 0), matte: `${path}.matte.mp4` } : {}) })
        if ('prop' in want.picture) props.set(want.picture.prop, { ...photoAt(want.picture.prop), id: `lib-${want.picture.prop}`, path: `/app/assets/app_props/${want.picture.prop.replace(/ /g, '_')}.png`, library: true })
      }
      return { prints, props }
    },
    onNews: (run) => (hearing.add(run), () => hearing.delete(run))
  }
  return world
}
