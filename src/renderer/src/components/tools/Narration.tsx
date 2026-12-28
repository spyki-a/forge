import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ChevronDown, ChevronUp, ImagePlus, Loader2, Sparkles, Square, WandSparkles, X } from 'lucide-react'
import { modelReady } from '@shared/bestclips/session'
import { isPhoto } from '@shared/edit/photos'
import { LOCKED, NOTHING_CHANGED } from '@shared/posters/build'
import { MOST_LOOKED } from '@shared/posters/ask'
import { posterCount } from '@shared/posters/lay'
import { frameShape } from '@shared/posters/layouts'
import { LOOKS } from '@shared/posters/looks'
import { MOST_POSTERS } from '@shared/posters/pick'
import { photosToDeal } from '@shared/posters/pictures'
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
import { shouldAskOnFocus } from '../Director'
import { usePersonFinderAsked } from '../SettingsPanel'
import { lit } from '../ui/lit'
import { BigButton } from '../ui/Tile'
import { DropHere, useDrop } from './DropFiles'
import { MyVideo, PersonFinder, TalkSample } from './MyVideo'
import { PosterFace } from './PosterFace'
import { PosterRow, useStillRow } from './PosterRow'
import { PosterTiming, SaidWords } from './PosterTiming'
import { once } from './shared'

const quiet = 'text-[10.5px] leading-snug text-ink-500'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
const BACK = 'Back to the choice. Your lines stay.'
const MATCH_HINT = 'The AI looks at your photos and picks one for each line. What you picked yourself stays.'
const matchHint = (here: number): string => (here > MOST_LOOKED ? MATCH_HINT.replace('your photos', `${MOST_LOOKED} of your ${here} photos`) : MATCH_HINT)
const MATCH_STOP = 'Stop. Your list stays as it is.'
export const MATCH_FIRST = 'Build waits until the photos are chosen.'

type Page = 'choice' | 'words' | 'writing' | 'video'
/** Which of the two was open last in this project. */
let last: { generation: number; page: Page } | null = null

/** What was begun here is what the tile opens on, and not the choice. Of both, the one that was open last. */
const begun = (): Page => {
  const { posterList, projectGeneration, project } = useEditor.getState()
  const { words, photos = [] } = posterList()
  const typed = words !== '' || photos.length > 0
  const talked = project.talk !== undefined
  if (typed && talked) return last?.generation === projectGeneration && last.page === 'words' ? 'words' : 'video'
  return typed ? 'words' : talked ? 'video' : 'choice'
}

/**
 * The Narration tile. "My words, my photos" is what the person types, a line a
 * poster, with their photos in it (posters.ts); "My video" is what they say in
 * a video of themselves (MyVideo.tsx, talk.ts). What a poster is, is
 * shared/posters/.
 */
export function Narration(): ReactNode {
  const generation = useEditor((s) => s.projectGeneration)
  return <Pages key={generation} />
}

function Pages(): ReactNode {
  const [page, setPage] = useState(begun)
  useAsking()
  usePersonFinderAsked()
  useEffect(() => {
    if (page !== 'choice') last = { generation: useEditor.getState().projectGeneration, page: page === 'writing' ? 'words' : page }
  }, [page])
  const back = (): void => setPage('choice')
  if (page === 'choice') return <Choice onOpen={setPage} />
  return page === 'video' ? <MyVideo onBack={back} look={<TalkLook />} /> : <MyWords writing={page === 'writing'} onBack={back} />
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

const CARD = 'block w-full rounded-lg border border-ink-700 bg-ink-900 p-2.5 text-left shadow-sm hover:border-accent-500'

function Choice({ onOpen }: { onOpen: (page: Page) => void }): ReactNode {
  const show = useEditor((s) => s.showPosterSamples)
  const shape = useEditor((s) => frameShape(s.project.settings))
  useEffect(() => {
    show(true)
    return () => show(false)
  }, [show])
  const sample = `relative min-w-0 flex-1 overflow-hidden rounded-sm bg-ink-850 ${shape === 'tall' ? 'aspect-[9/16]' : shape === 'square' ? 'aspect-square' : 'aspect-video'}`
  return (
    <div data-narration="choice" className="space-y-2.5 p-3">
      <div>
        <div className="text-[13px] font-medium text-ink-200">Narration</div>
        <p className={quiet}>Where do the words come from?</p>
      </div>
      <button
        type="button"
        data-narration-open=""
        onClick={once(() => onOpen('writing'))}
        className={CARD}
      >
        <span className="flex max-w-64 gap-1.5">
          {SAMPLES.map(({ line, pick }) => (
            <span key={pick.id} className={sample}>
              <PosterFace line={line} pick={pick} />
            </span>
          ))}
        </span>
        <span className="mt-2 block text-[12px] font-medium text-ink-100">My words, my photos</span>
        <span className={`block ${quiet}`}>Type your lines. Each one becomes a poster.</span>
      </button>
      <button type="button" data-narration-video="" onClick={once(() => onOpen('video'))} className={CARD}>
        <span className="flex max-w-64 gap-1.5">
          {(['poster', 'label', 'nothing'] as const).map((gets) => (
            <span key={gets} className={sample}>
              <TalkSample gets={gets} />
            </span>
          ))}
        </span>
        <span className="mt-2 block text-[12px] font-medium text-ink-100">My video</span>
        <span className={`block ${quiet}`}>You, talking. Posters and labels come in as you speak.</span>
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

/** `writing`: it was opened to type in, with the press that says so. */
function MyWords({ writing, onBack }: { writing: boolean; onBack: () => void }): ReactNode {
  const open = useEditor((s) => s.posterOpen)
  const openPosterRow = useEditor((s) => s.openPosterRow)
  const scroller = useStillRow(open)
  const { over, handlers } = useDrop((paths) => void useEditor.getState().addPosterPhotos(paths), 'Add photos or videos')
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
          <Words writing={writing} />
          <Photos />
          <TypedLook />
        </div>
        <Rows open={open} />
      </div>
      <PosterTiming />
      <Foot />
      {over && <DropHere>Drop to add photos or videos</DropHere>}
    </div>
  )
}

function Words({ writing }: { writing: boolean }): ReactNode {
  const box = useRef<HTMLTextAreaElement>(null)
  // Without it what is typed next goes to the window's keys: an S cut the clip under the playhead.
  useEffect(() => {
    if (!writing) return
    const end = box.current!.value.length
    box.current!.focus({ preventScroll: true })
    box.current!.setSelectionRange(end, end)
  }, [writing])
  const words = useEditor((s) => s.posterList().words)
  const type = useEditor((s) => s.typePosterWords)
  const settle = useEditor((s) => s.settlePosters)
  const count = linesOf(words).length
  return (
    <div className="space-y-1">
      <textarea
        ref={box}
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
      <SaidWords />
    </div>
  )
}

function Photos(): ReactNode {
  const { photos: here, films, used, away, filmsAway } = usePictures()
  useFinderWith(films)
  const typed = useEditor((s) => linesOf(s.posterList().words).length > 0)
  const cutting = useEditor((s) => s.posterCutting)
  const dropped = useEditor((s) => s.posterDropNote)
  const notShown = useEditor((s) => s.posterNotShown())
  const lacks = useEditor((s) => s.posterLacks())
  const pick = useEditor((s) => s.pickPosterPhotos)
  const again = useEditor((s) => s.cutPosterPhotosAgain)
  const setShelfTool = useEditor((s) => s.setShelfTool)
  const matching = useEditor((s) => s.posterMatching)
  const matched = useEditor((s) => s.posterMatchSaid())
  const all = here + films
  const none = all + away === 0
  const one = all === 1
  // The AI looks at photos only.
  const several = typed && here > 1
  const aiThere = useAiThere(several)
  const press = matching !== null || (several && aiThere)
  return (
    <div className="space-y-1">
      <button
        type="button"
        data-poster-photos=""
        onClick={once(() => void pick())}
        className={`flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-ink-600 px-2 text-[11px] text-ink-300 hover:border-accent-500 hover:text-ink-100 ${none ? 'py-4' : 'py-1.5'}`}
      >
        <ImagePlus size={13} />
        {none ? 'Add or drop photos and videos' : 'Add photos or videos'}
      </button>
      {/* One line, always there: what it says changes while photos are cut out, and nothing under it moves. */}
      {all > 0 && (
        // As high as Match photos, which comes when an AI has answered: that may be a while after. Beside it there is room for fewer words.
        <div className={`flex items-center gap-2 ${several ? 'min-h-6' : ''}`}>
          <p role="status" className={`flex min-h-[1.375em] min-w-0 flex-1 items-center gap-1.5 ${quiet}`}>
            {matching ?? cutting ? (
              <>
                <Loader2 size={11} className="shrink-0 animate-spin" />
                {matching ?? (cutting!.of > 1 ? `Cutting out photo ${cutting!.at} of ${cutting!.of}` : 'Cutting out your photo')}
              </>
            ) : !typed ? (
              `${counted(here, films)}. Type a line to see ${one ? 'it' : 'them'}.`
            ) : one ? (
              `${counted(here, films)}, on ${used ? 'a poster' : 'no poster yet'}.`
            ) : (
              press ? `${used === all ? `All ${all}` : `${used || 'None'} of ${all}`} on posters.` : `${counted(here, films)}, ${used === all ? 'all' : used || 'none'} on posters.`
            )}
          </p>
          {press && <Match here={here} />}
        </div>
      )}
      {matched && !matching && (
        <p role="status" data-poster-matched="" className={`break-words ${quiet}`}>
          {matched}
        </p>
      )}
      {away > 0 && (
        <p data-poster-missing="" className="text-[10.5px] leading-snug text-red-800">
          {away === 1 ? `${filmsAway ? 'One video is not where it was.' : 'One photo is not where it was.'} Drop it here, or find it in ` : `${away} ${filmsAway === 0 ? 'photos' : filmsAway === away ? 'videos' : 'photos and videos'} are not where they were. Drop them here, or find them in `}
          <button type="button" onClick={once(() => setShelfTool('upload'))} className="underline decoration-dotted underline-offset-2 hover:text-red-700">
            Upload
          </button>
          .
        </p>
      )}
      {films > 0 && <PersonFinder missing="The person finder cuts people out of a video. Without it all of the picture is printed." here={null} />}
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

const counted = (photos: number, films: number): string =>
  [photos > 0 ? (photos === 1 ? '1 photo' : `${photos} photos`) : '', films > 0 ? (films === 1 ? '1 video' : `${films} videos`) : ''].filter((words) => words !== '').join(' and ')

/**
 * What the posters can show: the photos that are dealt, the videos that were
 * added here (dealt to no line by themselves), how many of both are on a
 * poster, and those whose files are not where they were.
 */
function usePictures(): { photos: number; films: number; used: number; away: number; filmsAway: number } {
  const list = useEditor((s) => s.posterList())
  const assets = useEditor((s) => s.project.assets)
  const shown = new Set(list.lines.flatMap(({ pictures = [] }) => pictures.flatMap((p) => ('asset' in p ? [p.asset] : []))))
  const asked = new Set([...(list.photos ?? []), ...shown])
  const here = assets.filter((a) => !a.offline)
  const added = here.filter((a) => isPhoto(a) && list.photos?.includes(a.id)).map((a) => a.id)
  const photos = photosToDeal(added, here.filter(isPhoto).map((a) => a.id))
  const films = here.flatMap((a) => (a.kind === 'video' && asked.has(a.id) ? [a.id] : []))
  const away = assets.filter((a) => a.offline && asked.has(a.id))
  return { photos: photos.length, films: films.length, used: [...photos, ...films].filter((id) => shown.has(id)).length, away: away.length, filmsAway: away.filter((a) => a.kind === 'video').length }
}

/** The first video that is added brings the person finder; a project that has some already is shown its press. */
function useFinderWith(films: number): void {
  const model = useEditor((s) => s.personModel)
  const { getPersonFinder } = useEditor.getState()
  const had = useRef(films)
  useEffect(() => {
    if (films > 0 && !model) return
    if (films > 0 && had.current === 0 && model && !model.present) void getPersonFinder()
    had.current = films
  }, [films, model, getPersonFinder])
}

/** The AI model picks a photo for each line, and the X that stops it. */
function Match({ here }: { here: number }): ReactNode {
  const matching = useEditor((s) => s.posterMatching !== null)
  const busy = useEditor((s) => s.postersBuilding || s.posterWork !== null)
  const { matchPosterPhotos, cancelMatch } = useEditor.getState()
  return matching ? (
    <button type="button" data-poster-match-stop="" title={MATCH_STOP} aria-label={MATCH_STOP} onClick={once(cancelMatch)} className="shrink-0 rounded p-1 text-ink-500 hover:bg-ink-800 hover:text-ink-200">
      <X size={13} />
    </button>
  ) : (
    <button type="button" data-poster-match="" title={matchHint(here)} disabled={busy} onClick={once(() => void matchPosterPhotos())} className={`flex shrink-0 items-center gap-1 ${small}`}>
      <WandSparkles size={11} />
      Match photos
    </button>
  )
}

let focusAskedAt = -Infinity
/** Whether an AI model would answer. The servers are asked only while there is something to ask the model (`wanted`), and again when the person comes back to the window from starting one. */
function useAiThere(wanted: boolean): boolean {
  const there = useEditor((s) => s.directorStatus !== null && s.directorConfig !== null && modelReady(s.directorStatus, s.directorConfig.provider))
  const refresh = useEditor((s) => s.refreshDirector)
  useEffect(() => {
    if (wanted) void refresh()
  }, [wanted, refresh])
  useEffect(() => {
    if (!wanted || there) return
    const onFocus = (): void => {
      const now = performance.now()
      if (!shouldAskOnFocus(there, now, focusAskedAt)) return
      focusAskedAt = now
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [wanted, there, refresh])
  return there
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
const label = 'w-12 shrink-0 text-[10.5px] text-ink-500'
const chip = (on: boolean): string => `rounded px-1.5 py-1 text-[10.5px] ${lit(on)}`

function TypedLook(): ReactNode {
  const look = useEditor((s) => s.posterLook ?? s.posterList().look)
  return <Look look={look} locked={useEditor((s) => s.posterLocked())} set={useEditor((s) => s.setPosterLook)} />
}

/** The posters of a video have a look of their own: the two lists stand in one film and need not match. */
function TalkLook(): ReactNode {
  return <Look look={useEditor((s) => s.talkLook())} locked={useEditor((s) => s.talkPlan().problem === LOCKED)} set={useEditor((s) => s.setTalkLook)} />
}

function Look({ look, locked, set }: { look: PosterLook; locked: boolean; set: (patch: Partial<Omit<PosterLook, 'id'>>) => void }): ReactNode {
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
        <fieldset id="poster-look" disabled={busy || locked} className="space-y-2.5 px-2 pb-2.5 pt-1 disabled:opacity-50">
          {locked && <p className="text-[10.5px] leading-snug text-ink-300">{LOCKED}</p>}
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
          <div role="group" aria-label="Dots" className="flex flex-wrap items-center gap-1">
            <span className={label}>Dots</span>
            {DOTS.map(({ name, dot }) => (
              <button key={name} type="button" aria-pressed={look.dot === dot} onClick={() => set({ dot })} className={chip(look.dot === dot)}>
                {name}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Big word" className="flex flex-wrap items-center gap-1">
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
    <div className="border-t border-ink-800 px-3">
      <p className={`pt-2 ${quiet}`}>Press a small poster to change it.</p>
      <div data-poster-rows="">
        {lines.slice(0, MOST_POSTERS).map((line, i) =>
          picks[i] ? <PosterRow key={picks[i].id} line={line} pick={picks[i]} at={i} last={i === Math.min(lines.length, MOST_POSTERS) - 1} open={open === picks[i].id} /> : null
        )}
      </div>
      {lines.length > MOST_POSTERS && (
        <p className={`py-2 ${quiet}`}>
          {lines.length - MOST_POSTERS === 1 ? 'One more line' : `${lines.length - MOST_POSTERS} more lines`} in the box. {MOST_POSTERS} is the most. Keep the {MOST_POSTERS} you want.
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
  const matching = useEditor((s) => s.posterMatching !== null)
  const { buildPosters, cancelPosters, clearPosters } = useEditor.getState()
  const busy = building || dressing

  const problem = count === 0 ? null : (planned.problem ?? planned.plan?.problem ?? null)
  const notes = planned.plan?.notes ?? []
  const said = other !== null ? [buildWaitsLine(other)] : matching ? [MATCH_FIRST] : problem === NOTHING_CHANGED ? [...(note ? [] : [problem]), ...notes] : problem ? [problem] : notes
  return (
    // In a low window what it says scrolls, and the rows keep more than half.
    <div data-poster-foot="" className="flex max-h-[45%] shrink-0 flex-col gap-1.5 border-t border-ink-800 px-3 pb-3 pt-2.5">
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
        <div className="min-h-0 space-y-1.5 overflow-y-auto empty:hidden">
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
        </div>
      )}
      <div
        className="flex shrink-0 gap-1.5"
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
            <BigButton icon={Sparkles} data-poster-build="" disabled={count === 0 || problem !== null || other !== null || matching} onClick={once(() => void buildPosters())} className="min-w-0 flex-1">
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
