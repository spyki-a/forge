import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, ChevronUp, ImagePlus, Loader2, Sparkles, Square } from 'lucide-react'
import { isPhoto } from '@shared/edit/photos'
import { NOTHING_CHANGED } from '@shared/posters/build'
import { posterCount } from '@shared/posters/lay'
import { frameShape } from '@shared/posters/layouts'
import { LOOKS } from '@shared/posters/looks'
import { MOST_POSTERS } from '@shared/posters/pick'
import type { PosterLook } from '@shared/posters/types'
import { linesOf, MOST_TYPED } from '@shared/posters/words'
import { DOT_SIZES } from '@shared/render/dots'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { useCatalog } from '../../catalog'
import { stepStarts, writeInStep } from '../../oneStep'
import { SAMPLES } from '../../posters'
import { buildRunning, buildWaitsLine, useEditor } from '../../store'
import { WhyWhole } from '../CutOuts'
import { lit } from '../ui/lit'
import { BigButton } from '../ui/Tile'
import { PosterFace } from './PosterFace'
import { PosterRow, useStillRow } from './PosterRow'
import { once } from './shared'

const quiet = 'text-[10.5px] leading-snug text-ink-500'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
const BACK = 'Back to the choice. Your lines stay.'

/** Something was typed or added here: the tile opens on it, and not on the choice. */
const begun = (): boolean => {
  const { words, photos = [] } = useEditor.getState().posterList()
  return words !== '' || photos.length > 0
}

/**
 * The Narration tile. "My words, my photos" is all of it for now: what the
 * person types, a line a poster, with their photos in it. What it does is
 * posters.ts; what a poster is, is shared/posters/.
 */
export function Narration(): ReactNode {
  const generation = useEditor((s) => s.projectGeneration)
  return <Pages key={generation} />
}

function Pages(): ReactNode {
  const [page, setPage] = useState<'choice' | 'words'>(() => (begun() ? 'words' : 'choice'))
  useAsking()
  return page === 'choice' ? <Choice onOpen={() => setPage('words')} /> : <MyWords onBack={() => setPage('choice')} />
}

/** While the tile is open, what its rows need is found out; when it closes, what was typed is in the project. */
function useAsking(): void {
  const { refreshPosters, settlePosters, cutPosterPhotosAgain } = useEditor.getState()
  useEffect(() => {
    refreshPosters(true)
    return () => settlePosters(true)
  }, [refreshPosters, settlePosters])

  const posters = useEditor((s) => s.project.posters)
  const assets = useEditor((s) => s.project.assets)
  const width = useEditor((s) => s.project.settings.width)
  const height = useEditor((s) => s.project.settings.height)
  const catalog = useCatalog((s) => s.catalog)
  const faces = useCatalog((s) => s.fontsEpoch)
  useEffect(() => refreshPosters(), [refreshPosters, posters, assets, width, height, catalog, faces])

  const helper = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.salient))
  const had = useRef(helper)
  useEffect(() => {
    if (helper && !had.current) cutPosterPhotosAgain()
    had.current = helper
  }, [helper, cutPosterPhotosAgain])
}

/* --------------------------------------------------------------- the choice */

function Choice({ onOpen }: { onOpen: () => void }): ReactNode {
  const show = useEditor((s) => s.showPosterSamples)
  const shape = useEditor((s) => frameShape(s.project.settings))
  useEffect(() => {
    show(true)
    return () => show(false)
  }, [show])
  return (
    <div data-narration="choice" className="space-y-2.5 p-3">
      <div>
        <div className="text-[13px] font-medium text-ink-200">Narration</div>
        <p className={quiet}>Where do the words come from?</p>
      </div>
      <button
        type="button"
        data-narration-open=""
        onClick={once(onOpen)}
        className="block w-full rounded-lg border border-ink-700 bg-ink-900 p-2.5 text-left shadow-sm hover:border-accent-500"
      >
        <span className="flex max-w-64 gap-1.5">
          {SAMPLES.map(({ line, pick }) => (
            <span key={pick.id} className={`relative min-w-0 flex-1 overflow-hidden rounded-sm bg-ink-850 ${shape === 'tall' ? 'aspect-[9/16]' : shape === 'square' ? 'aspect-square' : 'aspect-video'}`}>
              <PosterFace line={line} pick={pick} />
            </span>
          ))}
        </span>
        <span className="mt-2 block text-[12px] font-medium text-ink-100">My words, my photos</span>
        <span className={`block ${quiet}`}>Type your lines. Each one becomes a poster.</span>
      </button>
      <div data-narration-soon="" className="rounded-lg border border-dashed border-ink-700 p-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[12px] font-medium text-ink-500">Write it for me</span>
          <span className="shrink-0 text-[10px] text-ink-600">Coming soon</span>
        </div>
        <p className={quiet}>Give a topic, and the AI writes the lines.</p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------ my words, my photos */

function MyWords({ onBack }: { onBack: () => void }): ReactNode {
  const open = useEditor((s) => s.posterOpen)
  const openPosterRow = useEditor((s) => s.openPosterRow)
  const scroller = useStillRow(open)
  const { over, handlers } = useDrop()
  return (
    <div
      data-narration="words"
      className="relative flex h-full flex-col"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || open === null || e.target instanceof HTMLTextAreaElement) return
        // The window's own Escape leaves full screen.
        e.stopPropagation()
        openPosterRow(null)
        e.currentTarget.querySelector<HTMLElement>(`[data-poster-row="${CSS.escape(open)}"] [data-poster-open]`)?.focus()
      }}
      {...handlers}
    >
      <div ref={scroller} data-card-scroll="" className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-2.5 p-3 pb-2">
          <div className="flex items-center gap-1.5">
            <button type="button" title={BACK} aria-label={BACK} onClick={once(onBack)} className="-ml-1 rounded p-1 text-ink-500 hover:bg-ink-800 hover:text-ink-200">
              <ArrowLeft size={13} />
            </button>
            <span className="text-[13px] font-medium text-ink-200">My words, my photos</span>
          </div>
          <Words />
          <Photos />
          <Look />
        </div>
        <Rows open={open} />
      </div>
      <Foot />
      {over && (
        <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-ink-950/85">
          <div className="rounded-lg border-2 border-dashed border-accent-500 px-6 py-4 text-xs text-accent-400">Drop to add photos</div>
        </div>
      )}
    </div>
  )
}

/** Files from the disk, dropped anywhere on the page. */
function useDrop(): { over: boolean; handlers: Record<'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop', (e: DragEvent) => void> } {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const files = (run: (e: DragEvent) => void) => (e: DragEvent): void => {
    // Words dragged into the box are the box's own.
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    run(e)
  }
  return {
    over,
    handlers: {
      onDragEnter: files(() => {
        depth.current++
        setOver(true)
      }),
      onDragOver: files(() => undefined),
      onDragLeave: files(() => {
        if (--depth.current <= 0) setOver(false)
      }),
      onDrop: files((e) => {
        depth.current = 0
        setOver(false)
        const paths = Array.from(e.dataTransfer.files).map((file) => window.forge.getPathForFile(file)).filter((path) => path !== '')
        if (paths.length === 0) useEditor.getState().notify('Those items have no file on disk. Use Add photos instead.', 'info')
        else void useEditor.getState().addPosterPhotos(paths)
      })
    }
  }
}

function Words(): ReactNode {
  const words = useEditor((s) => s.posterList().words)
  const type = useEditor((s) => s.typePosterWords)
  const settle = useEditor((s) => s.settlePosters)
  const count = linesOf(words).length
  return (
    <div className="space-y-1">
      <textarea
        data-poster-words=""
        dir="auto"
        aria-label="Your lines"
        value={words}
        maxLength={MOST_TYPED}
        onChange={(e) => type(e.target.value)}
        onBlur={() => settle(true)}
        rows={4}
        placeholder={'We opened our cafe in March\nThe light was perfect\nCome and see us'}
        className="block w-full resize-y rounded border border-ink-700 bg-ink-950 px-2 py-1.5 text-[12px] leading-[1.5] text-ink-200 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none"
      />
      <div className={`flex justify-between gap-2 ${quiet}`}>
        <span>{words.length >= MOST_TYPED ? `The box is full: it holds ${MOST_TYPED.toLocaleString('en-US')} letters.` : 'One line is one poster.'}</span>
        {count > 0 && <span className="shrink-0 tabular-nums">{count === 1 ? '1 line' : `${count} lines`}</span>}
      </div>
    </div>
  )
}

function Photos(): ReactNode {
  const assets = useEditor((s) => s.project.assets)
  const photos = useEditor((s) => s.posterList().photos)
  const cutting = useEditor((s) => s.posterCutting)
  const dropped = useEditor((s) => s.posterDropNote)
  const notShown = useEditor((s) => s.posterNotShown())
  const lacks = useEditor((s) => s.posterLacks())
  const pick = useEditor((s) => s.pickPosterPhotos)
  const again = useEditor((s) => s.cutPosterPhotosAgain)
  const here = new Set(assets.filter(isPhoto).map((a) => a.id))
  const added = (photos ?? []).filter((id) => here.has(id)).length
  const none = here.size === 0
  return (
    <div className="space-y-1">
      <button
        type="button"
        data-poster-photos=""
        onClick={once(() => void pick())}
        className={`flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-ink-600 px-2 text-[11px] text-ink-300 hover:border-accent-500 hover:text-ink-100 ${none ? 'py-4' : 'py-1.5'}`}
      >
        <ImagePlus size={13} />
        {none ? 'Add photos, or drop them here' : 'Add photos'}
      </button>
      {/* One line, always there: what it says changes while photos are cut out, and nothing under it moves. */}
      {!none && (
        <p role="status" className={`flex min-h-[1.375em] items-center gap-1.5 ${quiet}`}>
          {cutting ? (
            <>
              <Loader2 size={11} className="shrink-0 animate-spin" />
              {cutting.of > 1 ? `Cutting out photo ${cutting.at} of ${cutting.of}` : 'Cutting out your photo'}
            </>
          ) : added > 0 ? (
            added === 1 ? 'Your photo is used first.' : `Your ${added} photos are used first.`
          ) : (
            here.size === 1 ? 'One photo in Upload.' : `${here.size} photos in Upload.`
          )}
        </p>
      )}
      {dropped && <p className={quiet}>{dropped}</p>}
      {notShown && <p className={quiet}>{notShown}</p>}
      {lacks && !cutting && (
        <div data-poster-lacks="">
          <WhyWhole because={lacks} left={false} cutAgain={again} />
        </div>
      )}
    </div>
  )
}

/* --------------------------------------------------------------------- look */

const DOTS = [
  { name: 'Fine', dot: DOT_SIZES.fine },
  { name: 'Medium', dot: DOT_SIZES.medium },
  { name: 'Large', dot: DOT_SIZES.large }
]
const LETTERS = [
  { name: 'CAPITALS', letters: 'capitals' },
  { name: 'As typed', letters: 'typed' }
] as const
const COLOURS = [
  { name: 'Light', role: 'paper' },
  { name: 'Colour', role: 'accent' },
  { name: 'Dark', role: 'ink' }
] as const
const label = 'w-14 shrink-0 text-[10.5px] text-ink-500'
const chip = (on: boolean): string => `rounded px-1.5 py-1 text-[10.5px] ${lit(on)}`

function Look(): ReactNode {
  const look = useEditor((s) => s.posterLook ?? s.posterList().look)
  const set = useEditor((s) => s.setPosterLook)
  const busy = useEditor((s) => s.postersBuilding)
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronUp : ChevronDown
  const swatches = (of: Pick<PosterLook, 'paper' | 'accent' | 'ink'>): ReactNode =>
    COLOURS.map(({ role }) => <span key={role} style={{ backgroundColor: of[role] }} className="size-3 shrink-0 rounded-full border border-ink-600/60" />)
  return (
    <div data-fold-down="poster-look" className="rounded border border-ink-800">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? 'poster-look' : undefined}
        onClick={once(() => setOpen(!open))}
        className="flex w-full items-center gap-1.5 px-2 py-1.5 text-left text-[11px] text-ink-200 hover:bg-ink-850"
      >
        Look
        <span className="ml-auto flex gap-1">{swatches(look)}</span>
        <Chevron size={12} className="shrink-0 text-ink-500" />
      </button>
      {open && (
        <fieldset id="poster-look" disabled={busy} className="space-y-2.5 px-2 pb-2.5 pt-1 disabled:opacity-50">
          <div role="group" aria-label="Colours" className="grid grid-cols-3 gap-1.5">
            {LOOKS.map(({ id, name, colours }) => {
              const on = COLOURS.every(({ role }) => look[role].toLowerCase() === colours[role])
              return (
                <button key={id} type="button" data-poster-look={id} aria-pressed={on} onClick={() => set(colours)} className={`flex flex-col items-center gap-1 rounded px-1 py-1.5 text-[10.5px] ${lit(on)}`}>
                  <span className="flex -space-x-1">{swatches(colours)}</span>
                  {name}
                </button>
              )
            })}
          </div>
          <div className="flex justify-between gap-2">
            {COLOURS.map(({ name, role }) => (
              <label key={role} className="flex flex-1 cursor-pointer flex-col gap-1 text-[10.5px] text-ink-500">
                <input
                  type="color"
                  aria-label={name}
                  value={look[role]}
                  {...stepStarts}
                  onChange={(e) => writeInStep(e, () => set({ [role]: e.target.value }))}
                  className="h-6 w-full cursor-pointer rounded border border-ink-700 bg-ink-800"
                />
                {name}
              </label>
            ))}
          </div>
          <div role="group" aria-label="Dots" className="flex items-center gap-1">
            <span className={label}>Dots</span>
            {DOTS.map(({ name, dot }) => (
              <button key={name} type="button" aria-pressed={look.dot === dot} onClick={() => set({ dot })} className={chip(look.dot === dot)}>
                {name}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Big word" className="flex items-center gap-1">
            <span className={label}>Big word</span>
            {LETTERS.map(({ name, letters }) => (
              <button key={letters} type="button" aria-pressed={look.letters === letters} onClick={() => set({ letters })} className={chip(look.letters === letters)}>
                {name}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  )
}

/* --------------------------------------------------------------------- rows */

function Rows({ open }: { open: string | null }): ReactNode {
  const words = useEditor((s) => s.posterList().words)
  const picks = useEditor((s) => s.posterList().lines)
  const lines = linesOf(words)
  if (lines.length === 0) return <p className={`px-3 py-4 text-center ${quiet}`}>Your posters show here while you type.</p>
  return (
    <div data-poster-rows="" className="border-t border-ink-800 px-3">
      {lines.slice(0, MOST_POSTERS).map((line, i) =>
        picks[i] ? <PosterRow key={picks[i].id} line={line} pick={picks[i]} at={i} last={i === Math.min(lines.length, MOST_POSTERS) - 1} open={open === picks[i].id} /> : null
      )}
      {lines.length > MOST_POSTERS && (
        <p className={`py-2 ${quiet}`}>
          {lines.length - MOST_POSTERS === 1 ? 'One more line' : `${lines.length - MOST_POSTERS} more lines`} in the box. {MOST_POSTERS} posters is the most at once.
        </p>
      )}
    </div>
  )
}

/* --------------------------------------------------------------------- foot */

function Foot(): ReactNode {
  const count = useEditor((s) => linesOf(s.posterList().words).length)
  const standing = useEditor((s) => posterCount(s.project))
  const planned = useEditor((s) => s.posterPlan())
  const building = useEditor((s) => s.postersBuilding)
  const work = useEditor((s) => s.posterWork)
  const dressing = useEditor((s) => s.posterLook !== null)
  const note = useEditor((s) => s.posterSaid())
  const other = useEditor((s) => buildRunning(s, 'narration'))
  const { buildPosters, cancelPosters, clearPosters } = useEditor.getState()
  const busy = building || dressing

  const problem = count === 0 ? null : (planned.problem ?? planned.plan?.problem ?? null)
  const said = other !== null ? [buildWaitsLine(other)] : problem === NOTHING_CHANGED && note ? [] : problem ? [problem] : (planned.plan?.notes ?? [])
  return (
    <div data-poster-foot="" className="shrink-0 space-y-1.5 border-t border-ink-800 px-3 pb-3 pt-2.5">
      {busy ? (
        <div role="status" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-[10.5px] text-ink-300">{work?.line ?? (building ? 'Starting…' : 'Changing the look…')}</span>
          </div>
          <div className="h-1 overflow-hidden rounded-full bg-ink-800">
            <div className={`h-full bg-accent-500 ${work ? 'transition-[width]' : 'w-1/3 animate-pulse'}`} style={work ? { width: `${Math.round(((work.at + 0.5) / work.of) * 100)}%` } : undefined} />
          </div>
        </div>
      ) : (
        <>
          {note && (
            <p role="status" data-poster-note="" className="text-[10.5px] leading-snug text-emerald-800">
              {note}
            </p>
          )}
          {said.map((line) => (
            <p key={line} data-poster-said="" className={quiet}>
              {line}
            </p>
          ))}
        </>
      )}
      <div
        className="flex gap-1.5"
        onClickCapture={(e) => {
          // Stop comes in where Clear stood, and Clear where Stop stood.
          if (e.detail > 1) e.stopPropagation()
        }}
      >
        {busy ? (
          <BigButton icon={Square} variant="secondary" data-poster-stop="" title={building ? 'Stop: nothing is placed' : 'Stop: the posters stay as they are'} onClick={once(cancelPosters)} className="w-full">
            Stop
          </BigButton>
        ) : (
          <>
            <BigButton icon={Sparkles} data-poster-build="" disabled={count === 0 || problem !== null || other !== null} onClick={once(() => void buildPosters())} className="min-w-0 flex-1">
              {standing > 0 ? 'Build again' : count === 0 ? 'Build' : count === 1 ? 'Build 1 poster' : `Build ${count} posters`}
            </BigButton>
            {standing > 0 && (
              <button type="button" data-poster-clear="" title="Take these posters off the timeline. Your lines stay." onClick={once(clearPosters)} className={small}>
                Clear
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
