import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ImageOff, Minus, Plus, Type } from 'lucide-react'
import { APP_PROP_GROUPS } from '@shared/assets/catalog'
import { CUTTING_FAILED, NOTHING_FOUND } from '@shared/cutoutCalls'
import { isPhoto } from '@shared/edit/photos'
import { bigOf } from '@shared/posters/inputs'
import { designOf, frameShape } from '@shared/posters/layouts'
import { GONE, type Offer } from '@shared/posters/pick'
import { propsFor, samePicture } from '@shared/posters/pictures'
import { colourOf, TOO_LONG, WHY } from '@shared/posters/place'
import { LEAST_SECONDS, MOST_SECONDS, secondsOf } from '@shared/posters/times'
import { isFilm, type BigWords, type PosterLook, type PosterPick, type PosterPicture } from '@shared/posters/types'
import { splitWords, wordsOf } from '@shared/posters/words'
import { followPointer } from '../../drag'
import { propName } from '../../posters'
import { useEditor } from '../../store'
import { lit } from '../ui/lit'
import { BeginsAt } from './BeginsAt'
import { PictureFace, PosterFace } from './PosterFace'
import { once } from './shared'

const PRESS_WORDS = 'Press a word to make it big. Drag for two or three.'
const OPEN_ROW = 'Change the picture or the design'
export const UNSURE = 'This word may be wrong'
export const DOUBTED = 'underline decoration-accent-500 decoration-dotted decoration-2 underline-offset-[3px]'
export const DIVIDE = 'Divide it'
const DIVIDE_HINT = 'Breaks it into shorter lines. No word changes.'
/** What a poster stays longer or shorter with a press. */
const STEP = 0.5

export const label = 'text-[10px] uppercase tracking-wide text-ink-600'
export const quiet = 'rounded px-1 py-0.5 text-[10.5px] text-ink-500 underline decoration-dotted underline-offset-2 hover:text-ink-200'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'

/** The row's picture has the video's own shape. */
export const FACE = { tall: 'h-16 w-9', square: 'size-12', wide: 'h-9 w-16' } as const
/** The designs' cards and the pictures: as many in a row as the column has room for. */
const CARDS = { tall: 'grid-cols-[repeat(auto-fill,minmax(42px,1fr))]', square: 'grid-cols-[repeat(auto-fill,minmax(42px,1fr))]', wide: 'grid-cols-[repeat(auto-fill,minmax(58px,1fr))]' } as const
export const PICTURES = 'grid grid-cols-[repeat(auto-fill,minmax(32px,1fr))] gap-1.5'

/** What the words of a line are for the pointer and the keys: a press makes one big, a drag over two or three makes those. `unsure`: words by their places that may be misheard. */
export function RowWords({ line, big, unsure, onBig }: { line: string; big: BigWords | null; unsure?: readonly number[]; onBig: (big: BigWords) => void }): ReactNode {
  const words = wordsOf(line)
  const root = useRef<HTMLParagraphElement | null>(null)
  /** While the pointer is held. */
  const [held, setHeld] = useState<BigWords | null>(null)
  const [stop, setStop] = useState(0)
  const shown = held ?? big
  const isBig = (i: number): boolean => shown !== null && i >= shown.from && i < shown.from + shown.count

  const reach = (from: number, to: number): BigWords => {
    const count = Math.min(3, Math.abs(to - from) + 1) as BigWords['count']
    return { from: to >= from ? from : from - count + 1, count }
  }
  const press = (from: number) => (event: PointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return
    let now = reach(from, from)
    setHeld(now)
    setStop(from)
    followPointer(
      event.pointerId,
      (moved) => {
        const over = document.elementFromPoint(moved.clientX, moved.clientY)?.closest<HTMLElement>('[data-poster-word]')
        if (!over || !root.current?.contains(over)) return
        now = reach(from, Number(over.dataset.posterWord))
        setHeld(now)
      },
      () => {
        setHeld(null)
        onBig(now)
      }
    )
  }
  const onKey = (i: number) => (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    // The playhead's keys everywhere else.
    event.preventDefault()
    event.stopPropagation()
    const to = Math.min(words.length - 1, Math.max(0, i + (event.key === 'ArrowRight' ? 1 : -1)))
    setStop(to)
    root.current?.querySelector<HTMLElement>(`[data-poster-word="${to}"]`)?.focus()
    if (!event.shiftKey || !big) return
    const [first, last] = [Math.min(big.from, to), Math.max(big.from + big.count - 1, to)]
    if (last - first < 3) onBig({ from: first, count: (last - first + 1) as BigWords['count'] })
  }
  return (
    <p ref={root} dir="auto" role="group" aria-label={PRESS_WORDS} title={PRESS_WORDS} className="text-[11.5px] leading-[1.45] text-ink-400">
      {words.map((word, i) => (
        <span key={i}>
          <button
            type="button"
            data-poster-word={i}
            aria-pressed={isBig(i)}
            tabIndex={i === Math.min(stop, words.length - 1) ? 0 : -1}
            onPointerDown={press(i)}
            // A key press: the pointer's own was heard above.
            onClick={(event) => event.detail === 0 && onBig({ from: i, count: 1 })}
            onKeyDown={onKey(i)}
            {...(unsure?.includes(i) ? { 'data-unsure': '', title: UNSURE } : {})}
            className={`-mx-0.5 max-w-full break-words rounded-sm px-0.5 text-left ${isBig(i) ? 'bg-accent-900 text-accent-300' : 'hover:bg-ink-800 hover:text-ink-100'} ${unsure?.includes(i) ? DOUBTED : ''}`}
          >
            {word}
          </button>{' '}
        </span>
      ))}
    </p>
  )
}

/** One line that is not in the recording the others are in. */
const isUnheard = (heard: readonly boolean[] | undefined, at: number): boolean => heard?.[at] === false && heard.includes(true)
const ELSEWHERE = 'Said in another place. Put the lines in the order you say them.'

/** Build, a new look or Match photos is on its way. */
const posterBusy = (s: { postersBuilding: boolean; posterWork: unknown; posterMatching: unknown }): boolean => s.postersBuilding || s.posterWork !== null || s.posterMatching !== null

export interface PosterRowProps {
  line: string
  pick: PosterPick
  /** Its place in the list, from 0. */
  at: number
  last: boolean
  open: boolean
}

/** One line as its poster. Only the row that changes is drawn again: a pick is another object when something of it is. */
export const PosterRow = memo(function PosterRow({ line, pick, at, last, open }: PosterRowProps): ReactNode {
  const got = useEditor((s) => s.posterRow(line, pick))
  /** Its poster on the timeline is what the line asks for: nothing is in its way, whatever became of its picture. */
  const stands = useEditor((s) => !got.ok && s.posterStanding(line, pick) !== null)
  const away = useEditor((s) => s.posterAway(line, pick))
  const busy = useEditor(posterBusy)
  const shape = useEditor((s) => frameShape(s.project.settings))
  const dividing = useEditor((s) => s.posterDividing.includes(pick.id))
  const unheard = useEditor((s) => isUnheard(s.posterPlan().plan?.heard, at))
  const elsewhere = useEditor((s) => s.posterPlan().plan?.elsewhere?.[at] === true)
  const openPosterRow = useEditor((s) => s.openPosterRow)
  const divide = useEditor((s) => s.dividePosterLine)
  const free = useEditor((s) => s.freePosterDesign)
  const remake = useEditor((s) => s.remakePoster)
  const big = got.ok ? got.poster.big : bigOf(line, pick)
  const words = wordsOf(line)
  const long = !got.ok && !stands && got.why === TOO_LONG
  // It fits as one poster, and says a little much for one.
  const divisible = long || splitWords(line).length > 1
  const none = pick.pictures?.length === 0
  const gone = !got.ok && !stands && got.why === GONE
  return (
    <div data-poster-row={pick.id} className="select-none border-b border-ink-850 last:border-b-0">
      <div className="flex gap-2.5 py-2">
        <button
          type="button"
          data-poster-open=""
          title={OPEN_ROW}
          aria-label={`${OPEN_ROW}, line ${at + 1}`}
          aria-expanded={open}
          onClick={once(() => openPosterRow(open ? null : pick.id))}
          className={`relative shrink-0 self-start overflow-hidden rounded border bg-ink-850 ${FACE[shape]} ${away ? 'opacity-40' : ''} ${open ? 'border-accent-500 ring-1 ring-accent-500' : 'border-ink-700 hover:border-ink-600'}`}
        >
          {gone ? <ImageOff size={14} className="absolute inset-0 m-auto text-red-800" /> : !got.ok && !stands && none ? <Type size={14} className="absolute inset-0 m-auto text-ink-600" /> : <PosterFace line={line} pick={pick} />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            {long ? (
              // As much of it as tells which line it is: a whole letter was pasted as one, and what helps stood five screens under it.
              <p dir="auto" className="line-clamp-3 min-w-0 flex-1 break-words text-[11.5px] leading-[1.45] text-ink-400">
                {line.slice(0, 240)}
              </p>
            ) : (
              <span dir="auto" className="min-w-0 flex-1 truncate text-[15px] font-bold leading-6 text-ink-100">
                {big ? words.slice(big.from, big.from + big.count).join(' ') : line}
              </span>
            )}
            <span className="shrink-0 text-[10px] tabular-nums text-ink-600">{at + 1}</span>
          </div>
          {!long && <RowWords line={line} big={big} onBig={(words) => useEditor.getState().setPosterBig(pick.id, words)} />}
          {away && (
            <p data-poster-away="" className="mt-0.5 text-[10.5px] leading-snug text-ink-500">
              Deleted on the timeline.{' '}
              <button type="button" data-poster-back="" disabled={busy} onClick={once(() => void remake(pick.id))} className={`-ml-1 ${quiet}`}>
                Make this poster
              </button>
            </p>
          )}
          {unheard && !away && (
            <p data-poster-unheard="" className="mt-0.5 text-[10.5px] leading-snug text-ink-500">
              {elsewhere ? ELSEWHERE : 'Not heard in the recording.'}
            </p>
          )}
          {!got.ok && !stands && !away && !('waits' in got) && (
            <p data-poster-problem="" className="mt-0.5 text-[10.5px] leading-snug text-red-800">
              {got.why}{' '}
              {gone && !open && (
                <button type="button" onClick={once(() => openPosterRow(pick.id))} className={`-ml-1 ${quiet}`}>
                  Another picture
                </button>
              )}
              {!long && !gone && pick.design && pick.own?.includes('design') && (
                <button type="button" onClick={once(() => free(pick.id))} className={`-ml-1 ${quiet}`}>
                  Another design
                </button>
              )}
            </p>
          )}
          {divisible && (
            <button type="button" data-poster-divide="" title={DIVIDE_HINT} disabled={dividing} onClick={once(() => void divide(pick.id))} className={long ? `mt-1 ${small}` : `-ml-1 mt-0.5 ${quiet}`}>
              {dividing ? 'Dividing…' : DIVIDE}
            </button>
          )}
        </div>
      </div>
      {open && <OpenRow line={line} pick={pick} at={at} last={last} />}
    </div>
  )
})

/* ------------------------------------------------------------- the row opened */

export const YOU = 'You, as you say this'
const FIRST_PHOTOS = 14
const FIRST_PROPS = 10
/** The app's own pictures in the Library's order. */
export const ALL_PROPS = APP_PROP_GROUPS.flatMap(({ files }) => files.map(propName))

function OpenRow({ line, pick, at, last }: Omit<PosterRowProps, 'open'>): ReactNode {
  const look = useEditor((s) => s.posterLook ?? s.posterList().look)
  const offers = useEditor((s) => s.posterOffers(line, pick))
  const got = useEditor((s) => s.posterRow(line, pick))
  const away = useEditor((s) => s.posterAway(line, pick))
  const stands = useEditor((s) => s.project.clips.some((c) => c.poster?.line === pick.id))
  const busy = useEditor(posterBusy)
  const { setPosterDesign, setPosterSeconds, setPosterPictures, posterOffers, remakePoster } = useEditor.getState()
  const chosen = pick.pictures ?? []
  // On a song it stays to a beat, and a press is one of them; with a voice as long as the line is said.
  const timed = useEditor((s) => s.posterPlan().plan?.stays?.[at] ?? null)
  const beat = useEditor((s) => s.posterPlan().plan?.beat ?? null)
  const bySaying = timed !== null && beat === null
  const seconds = timed ?? secondsOf(line, pick, last)
  const shortest = beat === null ? seconds <= LEAST_SECONDS : seconds - beat < LEAST_SECONDS - 0.05
  const stay = (way: 1 | -1): number =>
    beat !== null ? Math.min(MOST_SECONDS, Math.max(LEAST_SECONDS, seconds + way * beat)) : Math.min(MOST_SECONDS, Math.max(LEAST_SECONDS, way > 0 ? Math.floor(seconds / STEP + 1.001) * STEP : Math.ceil(seconds / STEP - 1.001) * STEP))
  return (
    <div data-poster-picker="" className="mb-2 select-none space-y-3 rounded-md bg-ink-900 p-2">
      <Pictures line={line} pick={pick} fits={got.ok} set={(pictures) => setPosterPictures(pick.id, pictures)} offersFor={(pictures) => posterOffers(line, { ...pick, pictures })} />
      {chosen.map((picture, i) =>
        isFilm(picture) ? (
          <Begins key={picture.asset} picture={picture} number={chosen.length > 1 ? i + 1 : null} seconds={seconds} onChange={(from) => setPosterPictures(pick.id, chosen.map((p) => (p === picture ? { ...picture, from } : p)))} />
        ) : null
      )}
      <Trouble pictures={chosen} gone={!got.ok && got.why === GONE} stands={stands} />
      <Designs offers={offers} design={got.ok ? got.poster.design : pick.design} look={look} onDesign={(design) => setPosterDesign(pick.id, design)} face={(design) => <PosterFace line={line} pick={pick} design={design} />} />

      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`mr-1 ${label}`}>Stays</span>
        <button type="button" title="Shorter" aria-label="Shorter" disabled={bySaying || shortest} onClick={() => setPosterSeconds(pick.id, stay(-1))} className={`${small} px-1.5`}>
          <Minus size={11} />
        </button>
        <span data-poster-seconds="" className="w-10 text-center text-[11px] tabular-nums text-ink-200">
          {seconds.toFixed(1)} s
        </span>
        <button type="button" title="Longer" aria-label="Longer" disabled={bySaying || seconds >= MOST_SECONDS} onClick={() => setPosterSeconds(pick.id, stay(1))} className={`${small} px-1.5`}>
          <Plus size={11} />
        </button>
        {bySaying ? (
          <span className="w-full text-[10.5px] text-ink-500">as your voice has it</span>
        ) : (
          pick.seconds !== undefined && (
            <button type="button" title="As long as the line takes to read" onClick={() => setPosterSeconds(pick.id, null)} className={quiet}>
              {beat === null ? 'By length' : 'By the song'}
            </button>
          )
        )}
      </div>

      {(stands || away) && (
        <button type="button" data-poster-again="" title={away ? undefined : 'Lays it anew. What you changed on it by hand goes.'} disabled={busy} onClick={once(() => void remakePoster(pick.id))} className={`w-full ${small}`}>
          {away ? 'Make this poster' : 'Make this poster again'}
        </button>
      )}
    </div>
  )
}

/** Where a video of a poster begins; `number`: which of its pictures it is, where there are more. */
function Begins({ picture, number, seconds, onChange }: { picture: { asset: string; from: number }; number: number | null; seconds: number; onChange: (from: number) => void }): ReactNode {
  const asset = useEditor((s) => s.project.assets.find((a) => a.id === picture.asset && a.kind === 'video' && !a.offline))
  if (!asset) return null
  const row = <BeginsAt asset={asset} from={picture.from} seconds={seconds} onChange={onChange} />
  if (number === null) return row
  return (
    <div className="flex gap-1.5">
      <span className="mt-1 flex size-3.5 shrink-0 items-center justify-center rounded-full bg-accent-500 text-[9px] font-medium text-ink-950">{number}</span>
      <div className="min-w-0 flex-1">{row}</div>
    </div>
  )
}

export const NO_PERSON_FOUND = 'No clear person was found in this part of the video, so all of it is printed.'
export const FILM_CUTTING_FAILED = 'This video could not be cut out.'

/** What became of a line's pictures, where that is not what was asked for. */
export function Trouble({ pictures, gone, stands }: { pictures: readonly PosterPicture[]; gone: boolean; stands: boolean }): ReactNode {
  const nothingIn = useEditor((s) => pictures.find((p) => s.posterWhole(p) === 'none'))
  const failed = useEditor((s) => pictures.find((p) => s.posterWhole(p) === 'failed'))
  const { cutPosterPhotosAgain } = useEditor.getState()
  return (
    <>
      {gone && <p className="text-[10.5px] leading-snug text-red-800">{stands ? `${GONE}. The poster on the timeline stays as it is.` : `${GONE}.`}</p>}
      {nothingIn && <p className="text-[10.5px] leading-snug text-ink-500">{isFilm(nothingIn) ? NO_PERSON_FOUND : NOTHING_FOUND}</p>}
      {failed && (
        <p className="text-[10.5px] leading-snug text-ink-500">
          {isFilm(failed) ? FILM_CUTTING_FAILED : CUTTING_FAILED}{' '}
          <button type="button" onClick={once(cutPosterPhotosAgain)} className={quiet}>
            Try again
          </button>
        </p>
      )}
    </>
  )
}

/** The designs that hold a line, each as the line would look in it. */
export function Designs({ offers, design, look, onDesign, face }: { offers: readonly Offer[]; design: string | undefined; look: PosterLook; onDesign: (design: string) => void; face: (design: string) => ReactNode }): ReactNode {
  const shape = useEditor((s) => frameShape(s.project.settings))
  const [others, setOthers] = useState(false)
  const mine = design ? designOf(design) : null
  // One card for each design, in the colours it has here or would have.
  const cards: Offer[] = []
  for (const offer of offers) {
    if (!offer.ok) continue
    const had = cards.findIndex((card) => card.layout === offer.layout)
    if (had < 0) cards.push(offer)
    else if (offer.design === design) cards[had] = offer
  }
  const grounds = offers.filter((o) => o.ok && o.layout === mine?.layout.id)
  const not = offers.filter((o, i) => !o.ok && !cards.some((card) => card.layout === o.layout) && offers.findIndex((q) => q.layout === o.layout) === i)
  if (cards.length === 0) return null
  return (
    <div role="group" aria-label="Design" className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className={label}>Design</span>
        {mine && <span className="truncate text-[10.5px] text-ink-300">{mine.layout.name}</span>}
      </div>
      <div className={`grid gap-1.5 ${CARDS[shape]}`}>
        {cards.map((card) => {
          const chosen = card.layout === mine?.layout.id
          return (
            <button
              key={card.layout}
              type="button"
              data-poster-design={card.layout}
              title={card.name}
              aria-label={card.name}
              aria-pressed={chosen}
              onClick={() => onDesign(card.design)}
              style={{ backgroundColor: colourOf(look, card.ground) }}
              className={`relative overflow-hidden rounded border ${shape === 'tall' ? 'aspect-[9/16]' : shape === 'square' ? 'aspect-square' : 'aspect-video'} ${chosen ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-900' : 'border-ink-700 hover:border-ink-600'}`}
            >
              {face(card.design)}
            </button>
          )
        })}
      </div>
      {grounds.length > 1 && (
        <div role="group" aria-label="Background" className="flex items-center gap-1.5">
          <span className="mr-1 text-[10.5px] text-ink-500">Background</span>
          {grounds.map((offer) => (
            <button
              key={offer.design}
              type="button"
              data-poster-ground={offer.design}
              aria-label={`Background ${grounds.indexOf(offer) + 1}`}
              title="This design on another background"
              aria-pressed={offer.design === design}
              onClick={() => onDesign(offer.design)}
              style={{ backgroundColor: colourOf(look, offer.ground) }}
              className={`size-5 rounded-full border border-ink-600 ${offer.design === design ? 'ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-900' : ''}`}
            />
          ))}
        </div>
      )}
      {not.length > 0 && (
        <button type="button" aria-expanded={others} onClick={once(() => setOthers(!others))} className={`-ml-1 ${quiet}`}>
          {others ? 'Hide them' : `${not.length} more ${not.length === 1 ? 'does' : 'do'} not fit here`}
        </button>
      )}
      {others && (
        <ul className="space-y-0.5 text-[10.5px] leading-snug text-ink-500">
          {[...new Set(not.map((offer) => offer.why))].map((why) => (
            <li key={why}>
              <span className="text-ink-300">{not.filter((offer) => offer.why === why).map((offer) => offer.name).join(', ')}.</span> {why}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * The pictures a line's poster can have. `you`: the line is one the person says
 * in their video, and themselves as they say it is the first of them; another
 * video has no words of theirs under it, so there are photos behind it only.
 * `fits`: the poster stands with what is chosen now.
 */
export function Pictures({ line, pick, fits, you, set, offersFor }: { line: string; pick: PosterPick; fits: boolean; you?: { asset: string; from: number }; set: (pictures: PosterPicture[]) => void; offersFor: (pictures: PosterPicture[]) => readonly Offer[] }): ReactNode {
  const assets = useEditor((s) => s.project.assets)
  const added = useEditor((s) => (you ? undefined : s.posterList().photos))
  const chosen = pick.pictures ?? []
  const [several, setSeveral] = useState(chosen.length > 1)
  const [allPhotos, setAllPhotos] = useState(false)
  const [allProps, setAllProps] = useState(false)
  /** The picture that was pressed last does not fit beside the others. */
  const [refused, setRefused] = useState(false)
  const [first, more] = fits && pick.design ? [designOf(pick.design)?.layout.pictures === 1, chosen.length > 1] : [false, false]

  const photos = [...new Set([...(added ?? []), ...assets.filter(isPhoto).map((a) => a.id)])].filter((id) => assets.some((a) => a.id === id))
  const shownPhotos = allPhotos ? photos : photos.filter((id, i) => i < FIRST_PHOTOS || chosen.some((p) => 'asset' in p && p.asset === id))
  const said = propsFor(line, bigOf(line, pick) ?? { from: 0, count: 1 }).map((p) => p.prop)
  const mine = chosen.flatMap((p) => ('prop' in p ? [p.prop] : []))
  // What the line speaks of first; in the whole list each keeps its place.
  const props = allProps ? ALL_PROPS : [...new Set([...said, ...mine, ...ALL_PROPS])].slice(0, Math.max(FIRST_PROPS, said.length))

  const press = (picture: PosterPicture): void => {
    setRefused(false)
    // One that is there already stays as it is: a video begins where the person put it.
    if (!several) return set([chosen.find((p) => samePicture(p, picture)) ?? picture])
    const without = chosen.filter((p) => !samePicture(p, picture))
    if (without.length < chosen.length) return without.length > 0 ? set(without) : undefined
    const next = [...chosen.slice(0, 2), picture]
    const side = offersFor(next).filter((o) => designOf(o.design)!.layout.pictures === 3)
    // Two that stand side by side are not given up for a third that does not fit there. One that is not cut out yet is taken.
    if (next.length > 1 && side.every((o) => !o.ok && o.why === WHY.wide)) return setRefused(true)
    set(next)
  }
  const cell = (picture: PosterPicture, name: string): ReactNode => {
    const at = chosen.findIndex((p) => samePicture(p, picture))
    const isYou = you !== undefined && 'asset' in picture && picture.asset === you.asset
    return (
      <button
        key={'asset' in picture ? `a:${picture.asset}` : `p:${picture.prop}`}
        type="button"
        data-poster-picture={'asset' in picture ? picture.asset : picture.prop}
        title={name}
        aria-label={name}
        aria-pressed={at >= 0}
        onClick={() => press(picture)}
        className={`relative aspect-square overflow-hidden rounded border bg-ink-850 ${at >= 0 ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-900' : 'border-ink-700 hover:border-ink-600'}`}
      >
        <PictureFace picture={chosen[at] ?? picture} plain={isYou} />
        {isYou && <span className="absolute inset-x-0 bottom-0 bg-black/60 text-center text-[8.5px] leading-[1.4] text-white">You</span>}
        {several && at >= 0 && <span className="absolute right-0.5 top-0.5 flex size-3.5 items-center justify-center rounded-full bg-accent-500 text-[9px] font-medium text-ink-950">{at + 1}</span>}
      </button>
    )
  }
  return (
    <div role="group" aria-label="Picture" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className={label}>Picture</span>
        {photos.length + (you ? 1 : 0) > 1 && (
          <span className="flex gap-1">
            {([false, true] as const).map((many) => (
              <button
                key={String(many)}
                type="button"
                aria-pressed={several === many}
                title={many ? 'Two or three pictures side by side' : 'One picture'}
                onClick={() => {
                  setSeveral(many)
                  if (!many && chosen.length > 1) set(chosen.slice(0, 1))
                }}
                className={`rounded px-1.5 py-0.5 text-[10px] ${lit(several === many)}`}
              >
                {many ? 'Up to three' : 'One'}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className={PICTURES}>
        {you && cell(you, YOU)}
        <button
          type="button"
          data-poster-picture=""
          aria-pressed={pick.pictures?.length === 0}
          title="Words only"
          onClick={() => {
            setSeveral(false)
            set([])
          }}
          className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded border bg-ink-850 text-[8.5px] leading-none text-ink-500 ${pick.pictures?.length === 0 ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-900' : 'border-ink-700 hover:border-ink-600'}`}
        >
          <ImageOff size={13} />
          None
        </button>
        {shownPhotos.map((id) => {
          const asset = assets.find((a) => a.id === id)!
          return cell(asset.kind === 'video' ? { asset: id, from: 0 } : { asset: id }, asset.name)
        })}
      </div>
      {(refused || (first && more)) && (
        <p data-poster-beside="" className="text-[10.5px] leading-snug text-ink-500">
          {refused ? 'That one does not fit beside the rest.' : 'These do not fit side by side. Only the first is shown.'}
        </p>
      )}
      {photos.length > shownPhotos.length && (
        <button type="button" onClick={once(() => setAllPhotos(true))} className={`-ml-1 ${quiet}`}>
          All {photos.length} {photos.some((id) => assets.some((a) => a.id === id && a.kind === 'video')) ? 'photos and videos' : 'photos'}
        </button>
      )}
      <div className={`pt-1 ${label}`}>Pictures in 3dit</div>
      <div className={PICTURES}>{props.map((prop) => cell({ prop }, prop))}</div>
      <button type="button" onClick={once(() => setAllProps(!allProps))} className={`-ml-1 ${quiet}`}>
        {allProps ? 'Show fewer' : `All ${ALL_PROPS.length} pictures`}
      </button>
    </div>
  )
}

/**
 * The scroller's place held while a row opens: another one that was open above
 * it closes, and the row that was pressed would slide away from under the
 * pointer (docs/WINDOW.md §8.6).
 */
export function useStillRow(open: string | null): (node: HTMLDivElement | null) => void {
  const scroller = useRef<HTMLDivElement | null>(null)
  const before = useRef(open)
  const pressed = open ?? before.current
  /** How far under the top edge of what is seen the row is. */
  const look = (): { top: number; under: number } | null => {
    const row = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-poster-row]') ?? [])].find((r) => r.dataset.posterRow === pressed)
    return row ? { top: row.offsetTop, under: row.offsetTop - scroller.current!.scrollTop } : null
  }
  // Read here, while the page still stands as it was pressed. What an open row holds may have grown since the page was drawn last (All 138 pictures), and once that row is shut the shorter page has moved by itself: read then, the row went 400 pixels off.
  const was = open === before.current ? null : look()
  useLayoutEffect(() => {
    before.current = open
    const now = was && look()
    if (was && now) scroller.current!.scrollTop = now.top - was.under
  }, [open])
  return (node) => (scroller.current = node)
}
