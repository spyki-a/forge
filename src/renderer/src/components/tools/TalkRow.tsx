import { memo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ImageOff } from 'lucide-react'
import { clock } from '@shared/phoneWords'
import { bigOf } from '@shared/posters/inputs'
import { frameShape } from '@shared/posters/layouts'
import { GONE } from '@shared/posters/pick'
import { propsFor } from '@shared/posters/pictures'
import { byItself } from '@shared/posters/talk'
import type { Gets } from '@shared/posters/types'
import { wordsOf } from '@shared/posters/words'
import { mediaUrl } from '../../media'
import { useEditor } from '../../store'
import { givesWay, type TalkRow as Row } from '../../talk'
import { lit } from '../ui/lit'
import { LabelFace, PictureFace, PosterFace } from './PosterFace'
import { ALL_PROPS, Designs, DOUBTED, FACE, label, PICTURES, Pictures, quiet, RowWords, Trouble, UNSURE } from './PosterRow'
import { VideoFrame } from './VideoFrame'
import { once } from './shared'

const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
/** Only the person: less high than a poster, for there may be a dozen in a row. */
const BARE = { tall: 'size-9', square: 'h-9 w-12', wide: 'h-9 w-16' } as const
const WHAT: readonly { gets: Gets; name: string; title: string; open: string }[] = [
  { gets: 'poster', name: 'Poster', title: 'A poster while you say this', open: 'Change this poster' },
  { gets: 'label', name: 'Label', title: 'You stay on screen, with a few words beside you', open: 'Change this label' },
  { gets: 'nothing', name: 'Nothing', title: 'Only you', open: 'Change the words' }
]
export const TOUCHES = 'It would touch your face there.'
/** Under a line 3dit chose by itself: once its words are put right, all of them are on it. */
export const PART = 'Shows what was heard clearly.'
/** Under one that gets nothing for its words alone. */
export const HELD = 'Nothing yet: not heard clearly.'
/** And once it was looked at, where it is the only one of its list that was: one of three alone is a mistake to whoever watches. */
export const WITH_LIST = 'Waits for more of its list.'
/** Whether that is so, until somebody has looked at them. */
export const isHeld = (row: Row): boolean => row.pick.held === true && row.unsure.length > 0

/** The video as it is while a line is said: as it was looked at on the timeline, or else out of its file. */
function Live({ row }: { row: Row }): ReactNode {
  const still = useEditor((s) => s.talkStill(row.pick.id))
  const asset = useEditor((s) => s.project.assets.find((a) => a.id === row.asset))
  if (still) return <img src={mediaUrl(still)} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
  return asset ? <VideoFrame asset={asset} at={row.at} /> : null
}

/** Whatever list a line came back in, it is drawn again only when something of it is another one. */
const same = (a: Row, b: Row): boolean =>
  a === b ||
  (a.pick === b.pick && a.text === b.text && a.shows === b.shows && a.gets === b.gets && a.from === b.from && a.to === b.to && a.asset === b.asset && a.at === b.at && a.unsure.length === b.unsure.length && a.unsure.every((n, i) => n === b.unsure[i]))

export interface TalkLineProps {
  row: Row
  open: boolean
  /** It had a poster or a label when the list came up, and keeps that one's height: the three presses stay under the pointer whatever is pressed. */
  tall: boolean
}

export const TalkLine = memo(
  function TalkLine({ row, open, tall }: TalkLineProps): ReactNode {
    const { pick, text, shows, gets } = row
    const id = pick.id
    const shape = useEditor((s) => frameShape(s.project.settings))
    const now = useEditor((s) => s.talkHere() === id)
    const got = useEditor((s) => (gets === 'poster' ? s.talkPoster(id) : null))
    const placed = useEditor((s) => (gets === 'label' ? s.talkLabel(id) : null))
    const stands = useEditor((s) => gets === 'poster' && s.talkStanding(id) !== null)
    const { openTalkRow, setGets, setTalkBig, goToTalkLine } = useEditor.getState()
    const what = WHAT.find((w) => w.gets === gets)!
    const why = got && !got.ok && !stands && !('waits' in got) ? got.why : placed && !placed.ok && !placed.waits ? placed.why : null
    return (
      <div data-poster-row={id} data-talk-gets={gets} className="relative select-none border-b border-ink-850 last:border-b-0">
        {now && <span data-talk-now="" className="absolute inset-y-1 -left-2 w-[3px] rounded-full bg-accent-500" />}
        <div className="flex gap-2.5 py-2">
          <span className={`shrink-0 ${tall ? FACE[shape] : ''}`}>
            <button
              type="button"
              data-poster-open=""
              title={what.open}
              aria-label={what.open}
              aria-expanded={open}
              onClick={once(() => openTalkRow(open ? null : id))}
              className={`relative block overflow-hidden rounded border bg-ink-850 ${gets === 'nothing' ? BARE[shape] : FACE[shape]} ${open ? 'border-accent-500 ring-1 ring-accent-500' : 'border-ink-700 hover:border-ink-600'}`}
            >
              {gets !== 'poster' && <Live row={row} />}
              {gets === 'label' && <LabelFace line={id} />}
              {gets === 'poster' && (why === GONE ? <ImageOff size={14} className="absolute inset-0 m-auto text-red-800" /> : <PosterFace line={shows} pick={pick} talk />)}
            </button>
          </span>
          <div className="min-w-0 flex-1">
            <TalkTime row={row} onGo={() => goToTalkLine(id)} />
            {gets === 'nothing' ? (
              <Bare text={text} unsure={row.unsure} />
            ) : (
              <RowWords line={text} big={got?.ok ? got.poster.big : bigOf(shows, pick)} unsure={row.unsure} onBig={(big) => setTalkBig(id, big)} />
            )}
            {shows !== text && (
              <p data-talk-part="" className="mt-0.5 text-[10.5px] leading-snug text-ink-500">
                {PART}
              </p>
            )}
            {pick.held && (
              <p data-talk-held="" className="mt-0.5 text-[10.5px] leading-snug text-ink-500">
                {isHeld(row) ? HELD : WITH_LIST}
              </p>
            )}
            {why !== null && (
              // Red is for what the person has to see to: one 3dit chose by itself is left out, and that is all.
              <p data-poster-problem="" className={`mt-0.5 text-[10.5px] leading-snug ${(got ? givesWay(pick, got) : byItself(pick)) ? 'text-ink-500' : 'text-red-800'}`}>
                {why}
              </p>
            )}
            {/* Under the words, so it stays where it is when the picture beside it is another one. */}
            <div role="group" aria-label="What goes on this line" className="-ml-1.5 mt-1 flex items-center">
              {WHAT.map(({ gets: other, name, title }) => (
                <button key={other} type="button" data-talk-set={other} title={title} aria-pressed={gets === other} onClick={once(() => setGets(id, other))} className={`rounded px-1.5 py-0.5 text-[10.5px] ${gets === other ? lit(true) : 'text-ink-500 hover:text-ink-200'}`}>
                  {name}
                </button>
              ))}
            </div>
          </div>
        </div>
        {open && <Opened row={row} />}
      </div>
    )
  },
  (a, b) => a.open === b.open && a.tall === b.tall && same(a.row, b.row)
)

/** The words of a line that shows none of them: nothing to press, and a doubtful one is said to be all the same. */
function Bare({ text, unsure }: { text: string; unsure: readonly number[] }): ReactNode {
  return (
    <p dir="auto" className="break-words text-[11.5px] leading-[1.45] text-ink-400">
      {unsure.length === 0
        ? text
        : wordsOf(text).map((word, i) => (
            <span key={i}>
              <span {...(unsure.includes(i) ? { 'data-unsure': '', title: UNSURE, className: DOUBTED } : {})}>{word}</span>{' '}
            </span>
          ))}
    </p>
  )
}

/** In the corner of the words, which go round it: beside the three presses there is no room for it in a narrow column. */
function TalkTime({ row, onGo }: { row: Row; onGo: () => void }): ReactNode {
  const fps = useEditor((s) => s.project.settings.fps)
  return (
    <button type="button" data-talk-go="" title="Go to this line in the video" onClick={onGo} className="float-right ml-1 rounded pl-1 text-[10px] leading-[1.66] tabular-nums text-ink-500 hover:text-ink-200">
      {clock(row.from / fps)}
    </button>
  )
}

/* ------------------------------------------------------------- the row opened */

function Opened({ row }: { row: Row }): ReactNode {
  const { left, none } = useDoubts()
  return (
    <div data-poster-picker="" className="mb-2 select-none space-y-3 rounded-md bg-ink-900 p-2">
      <div className="space-y-1">
        <Said key={row.text} row={row} />
        {/* Next one stands here as well: the one over the list goes out of sight with the first press. */}
        <div className="flex flex-wrap justify-between gap-x-3 text-[10.5px] leading-snug text-ink-500">
          <span>Heard wrong? Type it right.</span>
          {left > 0 ? <NextOne /> : none && <span>{NONE_LEFT}</span>}
        </div>
      </div>
      {row.gets === 'poster' && <OfPoster row={row} />}
      {row.gets === 'label' && <OfLabel row={row} />}
    </div>
  )
}

/** Said where Next one stood. */
export const NONE_LEFT = 'No more words to check.'
/** In how many lines a word may be wrong, and whether there is none left of those there were. */
export function useDoubts(): { left: number; none: boolean } {
  const left = useEditor((s) => s.talkDoubted().length)
  const had = useRef(false)
  if (left > 0) had.current = true
  return { left, none: left === 0 && had.current }
}
/** To the next line with a word that may be wrong, with that word taken hold of in its box: there it is not underlined. */
export function NextOne(): ReactNode {
  const button = useRef<HTMLButtonElement | null>(null)
  const next = (): void => {
    const scroller = button.current?.closest<HTMLElement>('[data-card-scroll]')
    // Whoever goes on has looked at the words the cursor was in.
    const held = document.activeElement as HTMLElement | null
    held?.blur()
    const { talkLines, talkDoubted, talkOpen, openTalkRow } = useEditor.getState()
    const [rows, left] = [talkLines(), new Set(talkDoubted())]
    const after = rows.findIndex((r) => r.pick.id === talkOpen) + 1
    const to = [...rows.slice(after), ...rows.slice(0, after)].find((r) => left.has(r.pick.id))
    if (!to) return
    openTalkRow(to.pick.id)
    requestAnimationFrame(() => {
      const row = scroller?.querySelector<HTMLElement>(`[data-poster-row="${CSS.escape(to.pick.id)}"]`)
      if (!scroller || !row) return
      scroller.scrollTop += row.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 6
      const box = row.querySelector('textarea')
      const words = wordsOf(to.text)
      const from = words.slice(0, to.unsure[0]).join(' ').length + (to.unsure[0] > 0 ? 1 : 0)
      box?.focus({ preventScroll: true })
      box?.setSelectionRange(from, from + words[to.unsure[0]].length)
    })
  }
  return (
    // The box is left by the click and not by the press before it: once its words are written the page may move, and the click would land on something else.
    <button ref={button} type="button" data-talk-next="" title="Open the next line with a word that may be wrong" onMouseDown={(e) => e.preventDefault()} onClick={once(next)} className="text-ink-500 underline decoration-dotted underline-offset-2 hover:text-ink-200">
      Next one
    </button>
  )
}

/** The words, to be put right: written when the box is left, for each letter would else be another line. Left as they are, they were looked at and are right. */
function Said({ row }: { row: Row }): ReactNode {
  const [words, setWords] = useState(row.text)
  /** Escape takes back what was typed, and is no word that the rest is right. */
  const back = useRef(false)
  const settle = (box: HTMLTextAreaElement): void => {
    const typed = words.replace(/\s+/g, ' ').trim()
    if (typed === '') return setWords(row.text)
    // Another window came up: nobody has left the box.
    if (typed === row.text && (row.unsure.length === 0 || back.current || document.activeElement === box)) return
    useEditor.getState().setTalkWords(row.pick.id, typed)
  }
  return (
    <label className="block space-y-1">
      <span className={label}>What you said</span>
      <textarea
        dir="auto"
        rows={Math.min(5, Math.max(2, Math.ceil(row.text.length / 34)))}
        value={words}
        onFocus={() => (back.current = false)}
        onChange={(e) => {
          back.current = false
          setWords(e.target.value)
        }}
        onBlur={(e) => settle(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return
          // Escape closes the row, and closing it leaves the box: what was typed would be kept by the key that takes it back.
          e.preventDefault()
          e.stopPropagation()
          // Enter on Next one is held a moment longer than the box takes to open.
          if (e.repeat) return
          back.current = e.key === 'Escape'
          if (e.key === 'Enter') return e.currentTarget.blur()
          setWords(row.text)
        }}
        className="block w-full resize-none rounded border border-ink-700 bg-ink-950 px-2 py-1 text-[11.5px] leading-[1.45] text-ink-200 selection:bg-accent-500 selection:text-ink-950 focus:border-accent-500 focus:outline-none"
      />
    </label>
  )
}

function OfPoster({ row }: { row: Row }): ReactNode {
  const { pick, shows: text } = row
  const got = useEditor((s) => s.talkPoster(pick.id))
  const offers = useEditor((s) => s.talkOffers(pick.id))
  const look = useEditor((s) => s.talkLook())
  const stands = useEditor((s) => s.talkStanding(pick.id) !== null)
  const { setTalkPictures, setTalkDesign, posterOffers } = useEditor.getState()
  const you = { asset: row.asset, from: pick.said.from / 1000 }
  return (
    <>
      <Pictures line={text} pick={pick} you={you} fits={got.ok} set={(pictures) => setTalkPictures(pick.id, pictures)} offersFor={(pictures) => posterOffers(text, { ...pick, pictures })} />
      {/* Nobody in the talk is said over the list, once. */}
      <Trouble pictures={(pick.pictures ?? []).filter((p) => !('asset' in p) || p.asset !== row.asset)} gone={!got.ok && got.why === GONE} stands={stands} />
      <Designs offers={offers} design={got.ok ? got.poster.design : pick.design} look={look} onDesign={(design) => setTalkDesign(pick.id, design)} face={(design) => <PosterFace line={text} pick={pick} design={design} talk />} />
      <Again row={row}>Make this poster again</Again>
    </>
  )
}

const FIRST_PROPS = 10

function OfLabel({ row }: { row: Row }): ReactNode {
  const { pick, shows: text } = row
  const places = useEditor((s) => s.talkPlaces(pick.id))
  const placed = useEditor((s) => s.talkLabel(pick.id))
  const { setTalkDesign, setTalkPictures } = useEditor.getState()
  const [all, setAll] = useState(false)
  const stands = placed.ok ? placed.design : pick.design
  const has = pick.pictures?.flatMap((p) => ('prop' in p ? [p.prop] : []))[0]
  const said = propsFor(text, bigOf(text, pick) ?? { from: 0, count: 1 }).map((p) => p.prop)
  const props = all ? ALL_PROPS : [...new Set([...said, ...(has ? [has] : []), ...ALL_PROPS])].slice(0, Math.max(FIRST_PROPS, said.length))
  const ring = (on: boolean): string => (on ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-900' : 'border-ink-700 hover:border-ink-600')
  return (
    <>
      {places.length > 0 && (
        <div role="group" aria-label="Where it stands" className="space-y-1.5">
          <span className={`block ${label}`}>Where it stands</span>
          <div className="grid grid-cols-2 gap-1">
            {places.map(({ design, name, free }) => (
              <button key={design} type="button" data-talk-place={design} title={free ? undefined : TOUCHES} aria-pressed={design === stands} disabled={!free} onClick={() => setTalkDesign(pick.id, design)} className={`rounded px-1.5 py-1 text-[10.5px] disabled:opacity-40 ${lit(design === stands)}`}>
                {name}
              </button>
            ))}
          </div>
          {places.some((p) => !p.free) && <p className="text-[10.5px] leading-snug text-ink-500">{`Grey: ${TOUCHES[0].toLowerCase()}${TOUCHES.slice(1)}`}</p>}
        </div>
      )}
      <div role="group" aria-label="Picture beside you" className="space-y-1.5">
        <span className={`block ${label}`}>Picture beside you</span>
        <div className={PICTURES}>
          <button type="button" data-poster-picture="" title="Words only" aria-pressed={!has} onClick={() => setTalkPictures(pick.id, [])} className={`flex aspect-square flex-col items-center justify-center gap-0.5 rounded border bg-ink-850 text-[8.5px] leading-none text-ink-500 ${ring(!has)}`}>
            <ImageOff size={13} />
            None
          </button>
          {props.map((prop) => (
            <button key={prop} type="button" data-poster-picture={prop} title={prop} aria-label={prop} aria-pressed={prop === has} onClick={() => setTalkPictures(pick.id, [{ prop }])} className={`relative aspect-square overflow-hidden rounded border bg-ink-850 ${ring(prop === has)}`}>
              <PictureFace picture={{ prop }} />
            </button>
          ))}
        </div>
        <button type="button" onClick={once(() => setAll(!all))} className={`-ml-1 ${quiet}`}>
          {all ? 'Show fewer' : `All ${ALL_PROPS.length} pictures`}
        </button>
      </div>
      <Again row={row}>Make this label again</Again>
    </>
  )
}

/** Only where one stands, as in the other list. */
function Again({ row, children }: { row: Row; children: ReactNode }): ReactNode {
  const stands = useEditor((s) => s.project.clips.some((c) => c.poster?.talk && c.poster.line === row.pick.id))
  const busy = useEditor((s) => s.postersBuilding || s.posterWork !== null || s.posterMatching !== null)
  const { remakeTalk } = useEditor.getState()
  if (!stands) return null
  return (
    <button type="button" data-poster-again="" title="Lays it anew. What you changed on it by hand goes." disabled={busy} onClick={once(() => void remakeTalk(row.pick.id))} className={`w-full ${small}`}>
      {children}
    </button>
  )
}

/* ------------------------------------------------------------- the lines between */

/** The lines after each other that get nothing: one row for all of them, until it is pressed. */
export function Between({ rows, unfolded, onFold, children }: { rows: readonly Row[]; unfolded: boolean; onFold: () => void; children: ReactNode }): ReactNode {
  const now = useEditor((s) => {
    const here = s.talkHere()
    return !unfolded && here !== null && rows.some((r) => r.pick.id === here)
  })
  const Chevron = unfolded ? ChevronDown : ChevronRight
  return (
    <div data-talk-between={rows[0].pick.id} className="border-b border-ink-850 last:border-b-0">
      <button type="button" data-talk-fold="" aria-expanded={unfolded} onClick={once(onFold)} className="relative flex w-full items-center gap-1 py-1.5 text-left text-[10.5px] text-ink-500 hover:text-ink-200">
        {now && <span data-talk-now="" className="absolute inset-y-1 -left-2 w-[3px] rounded-full bg-accent-500" />}
        <Chevron size={11} className="shrink-0" />
        <span dir="auto" className="min-w-0 flex-1 truncate">
          {unfolded ? 'Show fewer' : rows.slice(0, 4).map((r) => r.text).join(' ')}
        </span>
        <span className="shrink-0 pl-1">{rows.length === 1 ? '1 line' : `${rows.length} lines`}</span>
      </button>
      {unfolded && <div className="border-t border-ink-850">{children}</div>}
    </div>
  )
}
