import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, Ear, Loader2, Sparkles, Square, Video, X } from 'lucide-react'
import { lookingLine } from '@shared/cutoutCalls'
import { standsUp } from '@shared/edit/orientation'
import { PEOPLE_MODEL_GET, PEOPLE_MODEL_GETTING, STOP_PEOPLE_MODEL } from '@shared/peopleModel'
import { clock } from '@shared/phoneWords'
import { NOTHING_CHANGED } from '@shared/posters/build'
import type { FrameShape } from '@shared/posters/layouts'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { partMegabytes } from '@shared/sidecar/row'
import { useCatalog } from '../../catalog'
import { buildWaitsLine, narrationWaits, useEditor } from '../../store'
import { secondsSaid, type TalkFile, type TalkRow } from '../../talk'
import { WhyWhole } from '../CutOuts'
import { SpeechModelPress } from '../MediaPool'
import { HelperPointer } from '../SettingsPanel'
import { BigButton } from '../ui/Tile'
import { DropHere, useDrop } from './DropFiles'
import { useStillRow } from './PosterRow'
import { Between, isHeld, NextOne, NONE_LEFT, TalkLine, useDoubts } from './TalkRow'
import { VideoFrame } from './VideoFrame'
import { once } from './shared'

const quiet = 'text-[10.5px] leading-snug text-ink-500'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
const link = 'text-ink-500 underline decoration-dotted underline-offset-2 hover:text-ink-200 disabled:opacity-40 disabled:hover:text-ink-500'
const dashed = 'flex w-full items-center justify-center gap-1.5 rounded border border-dashed border-ink-600 px-2 text-[11px] text-ink-300 hover:border-accent-500 hover:text-ink-100'
const BACK = 'Back to the choice. Your lines stay.'
const THEN = 'Then your lines come here, about one in three with a poster. You change what you like.'
const some = (n: number, one: string): string => (n === 1 ? `1 ${one}` : `${n} ${one}s`)

/** "My video" in the Narration tile, from an empty timeline to the lines. What it does is talk.ts; `look` is the page's own copy of the look both pages have. */
export function MyVideo({ onBack, look }: { onBack: () => void; look: ReactNode }): ReactNode {
  const at = useEditor((s) => s.talkAt())
  // The lines stay on the page whatever has become of the video: what stands on the timeline must be there to change and to clear.
  const lines = useEditor((s) => s.talkLines().length > 0)
  const open = useEditor((s) => s.talkOpen)
  const { addTalkVideo, openTalkRow } = useEditor.getState()
  const { over, handlers } = useDrop((paths) => void addTalkVideo(paths), 'Add another video')
  useTalkAsked()
  return (
    <div
      data-narration="video"
      data-talk-at={at}
      className="relative flex h-full flex-col"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || open === null) return
        // The window's own Escape leaves full screen.
        e.stopPropagation()
        openTalkRow(null)
        e.currentTarget.querySelector<HTMLElement>(`[data-poster-row="${CSS.escape(open)}"] [data-poster-open]`)?.focus()
      }}
      {...handlers}
    >
      <div data-card-scroll="" className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-2.5 p-3 pb-2">
          <div className="flex items-center gap-1.5">
            <button type="button" title={BACK} aria-label={BACK} onClick={once(onBack)} className="-ml-1 rounded p-1 text-ink-500 hover:bg-ink-800 hover:text-ink-200">
              <ArrowLeft size={13} />
            </button>
            <span className="text-[13px] font-medium text-ink-200">My video</span>
          </div>
          <Source />
          <Hear />
          {lines && <Pauses />}
          {lines && <Finder />}
          {lines && look}
        </div>
        {lines && <TalkRows open={open} />}
      </div>
      {lines && <TalkFoot />}
      {over && <DropHere>Drop to add your video</DropHere>}
    </div>
  )
}

/** While the page is open, what it needs is found out. */
function useTalkAsked(): void {
  const { refreshTalk, refreshSpeechModel } = useEditor.getState()
  useEffect(() => refreshTalk(true), [refreshTalk])
  const project = useEditor((s) => s.project)
  const catalog = useCatalog((s) => s.catalog)
  const faces = useCatalog((s) => s.fontsEpoch)
  const helper = useEditor((s) => s.helperStatus)
  useEffect(() => refreshTalk(), [refreshTalk, project, catalog, faces, helper])
  const can = helperCan(helper, SIDECAR_METHODS.transcribe)
  const model = useEditor((s) => s.speechModel)
  useEffect(() => {
    if (can && model === null) void refreshSpeechModel()
  }, [can, model, refreshSpeechModel])
}

/* ---------------------------------------------------------------- the video */

const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(48px,1fr))] gap-1.5'

/** A moment into it: the first picture of a recording is often the hand that started it. */
function FileFrame({ file }: { file: TalkFile }): ReactNode {
  const asset = useEditor((s) => s.project.assets.find((a) => a.id === file.asset))
  return asset ? <VideoFrame asset={asset} at={Math.min(1, file.seconds / 3)} /> : null
}

const AddAnother = (): ReactNode => (
  <button type="button" data-talk-add="" onClick={once(() => void useEditor.getState().addTalkVideo())} className={`${dashed} py-1.5`}>
    <Video size={13} />
    Add another video
  </button>
)

function Source(): ReactNode {
  const at = useEditor((s) => s.talkAt())
  const files = useEditor((s) => s.talkFiles())
  const { addTalkVideo, useTalkFile: put, setTalkFile } = useEditor.getState()
  if (at === 'no-video')
    return (
      <div className="space-y-1.5">
        <button type="button" data-talk-add="" onClick={once(() => void addTalkVideo())} className={`${dashed} py-5`}>
          <Video size={13} />
          Add your video, or drop it here
        </button>
        <p className={quiet}>You, talking to the camera. Posters and labels go on top. What you say stays.</p>
      </div>
    )
  const several = at === 'pick' || files.length > 1
  if (several)
    return (
      <div className="space-y-1.5">
        <p className="text-[11px] text-ink-300">{at === 'pick' ? 'Which one are you talking in?' : 'Which ones are you talking in?'}</p>
        <div className={GRID}>
          {files.map((file) => (
            <button
              key={file.asset}
              type="button"
              data-talk-file={file.asset}
              title={file.name}
              aria-label={file.name}
              aria-pressed={at === 'pick' ? undefined : file.on}
              onClick={at === 'pick' ? once(() => put(file.asset)) : () => setTalkFile(file.asset, !file.on)}
              className={`relative aspect-square overflow-hidden rounded border bg-ink-850 ${at !== 'pick' && file.on ? 'border-ink-600 ring-2 ring-accent-500 ring-offset-1 ring-offset-ink-950' : 'border-ink-700 hover:border-ink-600'}`}
            >
              <FileFrame file={file} />
              <span className="absolute bottom-0.5 left-0.5 rounded-sm bg-black/60 px-0.5 text-[8.5px] leading-[1.35] tabular-nums text-white">{clock(file.seconds)}</span>
              {at !== 'pick' && file.on && (
                <span className="absolute right-0.5 top-0.5 flex size-3.5 items-center justify-center rounded-full bg-accent-500 text-ink-950">
                  <Check size={9} strokeWidth={3} />
                </span>
              )}
            </button>
          ))}
        </div>
        {at === 'pick' && (
          <>
            <AddAnother />
            <p className={quiet}>It goes on the timeline. What you say stays.</p>
          </>
        )}
        <Finding />
        <Shape />
      </div>
    )
  const [file] = files
  if (!file) return null
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span className="relative size-9 shrink-0 overflow-hidden rounded border border-ink-700 bg-ink-850">
          <FileFrame file={file} />
        </span>
        <div className="min-w-0 flex-1">
          <span title={file.name} className="block truncate text-[11px] text-ink-200">
            {file.name}
          </span>
          <Finding>{clock(file.seconds)} on the timeline</Finding>
        </div>
      </div>
      <Shape />
    </div>
  )
}

/** An upright video that came to clips that were there already is cut to their shape: the project is not turned under them, but the press is here. */
function Shape(): ReactNode {
  const upright = useEditor((s) => {
    const on = s.talkFiles().filter((file) => file.on)
    return on.every((file) => s.project.assets.some((a) => a.id === file.asset && standsUp(a))) ? on.length : 0
  })
  const { width, height } = useEditor((s) => s.project.settings)
  const { setAspect } = useEditor.getState()
  if (upright === 0 || height > width) return null
  return (
    <div data-talk-upright="" className="flex items-center gap-2">
      <p className={`min-w-0 flex-1 ${quiet}`}>{`${upright === 1 ? 'Your video is' : 'Your videos are'} upright and this project is ${width > height ? 'wide' : 'square'}.`}</p>
      <button type="button" data-talk-shape="" title="Here the top and bottom of your video are cut off" onClick={once(() => setAspect('9:16'))} className={`shrink-0 ${small}`}>
        Switch to 9:16
      </button>
    </div>
  )
}

const Waiting = ({ children }: { children: ReactNode }): ReactNode => (
  <p role="status" className={`flex items-center gap-1.5 ${quiet}`}>
    <Loader2 size={11} className="shrink-0 animate-spin" />
    <span className="min-w-0 truncate">{children}</span>
  </p>
)

/** Which part of the video is looked at now, in the place of what is said there else. */
function Finding({ children }: { children?: ReactNode }): ReactNode {
  const finding = useEditor((s) => s.talkFinding)
  const finder = useEditor((s) => s.personModel?.present === true)
  if (finding) return <Waiting>{lookingLine(finding, finder, true)}</Waiting>
  return children ? <span className={`block ${quiet}`}>{children}</span> : null
}

export const TOO_LOUD = 'It is too loud around you to find the long pauses.'
export const LOOKING_FOR_PAUSES = 'Looking for long pauses'
/** How many long pauses there are and what goes with them, in the video's own time and not the pauses'. */
export const pausesFound = (count: number, seconds: number): string => `${some(count, 'long pause')}. Without ${count === 1 ? 'it' : 'them'} your video is ${secondsSaid(seconds)} shorter.`

/** The long pauses of the talk, and the press that cuts them. With none, and once they are cut, there is nothing here. */
function Pauses(): ReactNode {
  const is = useEditor((s) => s.talkPauses())
  const hearing = useEditor((s) => s.talkAt() === 'hearing')
  const other = useEditor((s) => s.talkWork !== null || narrationWaits(s, 'video') !== null)
  // Mostly they are known before the lines are. Where they are not, the lines below stay where they are when it is told.
  const [waited, setWaited] = useState(false)
  if (is.at === 'listening' && !waited) setWaited(true)
  if (is.at !== 'none' && is.at !== 'listening' && waited) setWaited(false)
  if (is.at === 'none' && !waited) return null
  return (
    <div data-talk-pauses={is.at} className="flex min-h-[29px] items-center gap-2">
      {is.at === 'listening' && <Waiting>{LOOKING_FOR_PAUSES}</Waiting>}
      {is.at === 'loud' && <p className={quiet}>{TOO_LOUD}</p>}
      {is.at === 'found' && (
        <>
          <p className={`min-w-0 flex-1 ${quiet}`}>{pausesFound(is.count, is.seconds)}</p>
          <button type="button" data-talk-cut="" disabled={hearing || other} title="One Undo brings them back" onClick={once(useEditor.getState().cutPauses)} className={`shrink-0 ${small}`}>
            {is.count === 1 ? 'Cut it' : 'Cut them'}
          </button>
        </>
      )}
    </div>
  )
}

/* ------------------------------------------------------- from the video to its words */

/** The size of the person finder while it is known and not here: whoever fetches it has said it. */
const useFinderSize = (): string | null => useEditor((s) => (s.personModel && !s.personModel.present && !s.personFetch ? partMegabytes(s.personModel.bytes) : null))

/** What is in the way, what is being done, or the press. */
function Hear(): ReactNode {
  const at = useEditor((s) => s.talkAt())
  const off = useEditor((s) => s.talkQuiet())
  const { turnTalkSoundOn } = useEditor.getState()
  return (
    <>
      <InTheWay />
      {off && at !== 'no-video' && at !== 'pick' && at !== 'missing' && (
        <div data-talk-quiet="" className="flex items-center gap-2">
          <p className={`min-w-0 flex-1 ${quiet}`}>Your video is not heard on the timeline.</p>
          <button type="button" data-talk-sound="" onClick={once(turnTalkSoundOn)} className={`shrink-0 ${small}`}>
            Turn its sound on
          </button>
        </div>
      )}
    </>
  )
}

function InTheWay(): ReactNode {
  const at = useEditor((s) => s.talkAt())
  const busy = useEditor((s) => s.postersBuilding)
  const size = useFinderSize()
  const { hearTalk, getPersonFinder, setShelfTool } = useEditor.getState()
  // A size is one word to the eye: never its number at the end of one line and its MB on the next.
  const withFinder = size ? `The person finder, ${size.replace(' ', '\u00a0')}, comes with it.` : null
  switch (at) {
    case 'no-helper':
      return (
        <p className={quiet}>
          To hear you, 3dit <HelperPointer className="text-ink-200" />.
        </p>
      )
    case 'starting':
      return <Waiting>The AI helper is starting</Waiting>
    case 'no-model':
      return (
        // The press is the speech model's own; the small finder is said to come with it, and does.
        <div
          data-talk-needs=""
          className="space-y-1.5"
          onClickCapture={(e) => {
            const press = (e.target as HTMLElement).closest('button')
            if (press && press.dataset.speechCancel === undefined && size) void getPersonFinder()
          }}
        >
          <SpeechModelPress inline alone />
          <p className={quiet}>{['3dit needs this once, to hear you.', withFinder, 'Your video never leaves this computer.'].filter(Boolean).join(' ')}</p>
        </div>
      )
    case 'unheard':
      return (
        <div className="space-y-1.5">
          <BigButton
            icon={Ear}
            data-talk-hear=""
            disabled={busy}
            onClick={once(() => {
              if (size) void getPersonFinder()
              void hearTalk()
            })}
            className="w-full"
          >
            Hear what I say
          </BigButton>
          <p className={quiet}>{[THEN, withFinder].filter(Boolean).join(' ')}</p>
        </div>
      )
    case 'hearing':
      return <Listening />
    case 'no-sound':
      return <Another>This video has no sound, so there is nothing to hear.</Another>
    case 'wordless':
      return <Another>No words are heard in this video. Is it the right one?</Another>
    case 'missing':
      return (
        <p data-talk-missing="" className="text-[10.5px] leading-snug text-red-800">
          This video is not where it was. Find it in{' '}
          <button type="button" onClick={once(() => setShelfTool('upload'))} className="underline decoration-dotted underline-offset-2 hover:text-red-700">
            Upload
          </button>
          .
        </p>
      )
    default:
      return null
  }
}

function Listening(): ReactNode {
  const share = useEditor((s) => s.talkShare)
  const lines = useEditor((s) => s.talkLines().length > 0)
  const { stopHearing } = useEditor.getState()
  const percent = Math.round((share ?? 0) * 100)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Waiting>Listening to what you say</Waiting>
        </div>
        {share !== null && <span className="shrink-0 text-[10.5px] tabular-nums text-ink-500">{percent}%</span>}
        <button type="button" data-talk-stop-hearing="" title="Stop listening" aria-label="Stop listening" onClick={once(stopHearing)} className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100">
          <X size={10} />
        </button>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-ink-800">
        <div className={`h-full bg-accent-500 ${share === null ? 'w-1/3 animate-pulse' : 'transition-[width]'}`} style={share === null ? undefined : { width: `${percent}%` }} />
      </div>
      {!lines && <p className={quiet}>{THEN}</p>}
    </div>
  )
}

const Another = ({ children }: { children: ReactNode }): ReactNode => (
  <div className="space-y-1.5">
    <p className={quiet}>{children}</p>
    <AddAnother />
  </div>
)

/** Without the finder, and where it found nobody, posters are made all the same: only that is said, and its press. */
function Finder(): ReactNode {
  const nobody = useEditor((s) => s.talkNobody())
  return <PersonFinder missing="Posters show all of the picture. To cut you out of it, 3dit needs the person finder." here={nobody ? 'No person was found in this video, so posters show all of the picture.' : null} />
}

/** The person finder as either page shows it: on its way, not here with its press, or `here`. It runs in the AI helper: where that is not there either, that is said first. */
export function PersonFinder({ missing, here }: { missing: string; here: string | null }): ReactNode {
  const model = useEditor((s) => s.personModel)
  const fetching = useEditor((s) => s.personFetch)
  const noHelper = useEditor((s) => s.helperStatus !== null && s.helperStatus.state !== 'starting' && !helperCan(s.helperStatus, SIDECAR_METHODS.people))
  const { getPersonFinder, stopPersonFinder, cutPosterVideosAgain } = useEditor.getState()
  if (fetching)
    return (
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <Waiting>{PEOPLE_MODEL_GETTING}</Waiting>
        </div>
        {fetching.progress !== null && <span className="shrink-0 text-[10.5px] tabular-nums text-ink-500">{Math.round(fetching.progress * 100)}%</span>}
        <button type="button" data-person-stop="" title={STOP_PEOPLE_MODEL} aria-label={STOP_PEOPLE_MODEL} onClick={once(stopPersonFinder)} className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100">
          <X size={10} />
        </button>
      </div>
    )
  if (noHelper) return <WhyWhole because="helper" left={false} film cutAgain={cutPosterVideosAgain} />
  if (model && !model.present)
    return (
      <div className="space-y-1">
        <p className={quiet}>{missing}</p>
        <button type="button" data-person-get="" title="Fetched once from storage.googleapis.com, then kept on this computer" onClick={once(() => void getPersonFinder())} className={small}>
          {`${PEOPLE_MODEL_GET} · ${partMegabytes(model.bytes)}`}
        </button>
      </div>
    )
  return here ? <p className={quiet}>{here}</p> : null
}

/* ----------------------------------------------------------------- the list */

/** A run of lines that got nothing when the list came up, or a line that got something, or will once its words are looked at. */
type Group = { row: TalkRow } | { between: TalkRow[] }

/**
 * The posters and the labels as rows, and what is between them folded. Where a
 * line stands is what it was when the list came up: one that is given a poster
 * or nothing by hand stays where it is, as high as it was, until its fold is
 * shut or the page is opened again.
 */
function TalkRows({ open }: { open: string | null }): ReactNode {
  const rows = useEditor((s) => s.talkLines())
  const hold = useStillRow(open)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  /** Lines that stand as a row of their own, and those that keep a poster's height. */
  const own = useRef(new Map<string, boolean>())
  const high = useRef(new Set<string>())
  const groups: Group[] = []
  for (const row of rows) {
    const { id } = row.pick
    if (row.gets !== 'nothing') high.current.add(id)
    const stands = row.gets !== 'nothing' || isHeld(row)
    if (!own.current.has(id) || (stands && !unfolded.has(id))) own.current.set(id, stands)
    const last = groups[groups.length - 1]
    if (own.current.get(id)) groups.push({ row })
    else if (last && 'between' in last) last.between.push(row)
    else groups.push({ between: [row] })
  }
  const fold = (lines: readonly TalkRow[], shut: boolean): void => {
    const next = new Set(unfolded)
    for (const { pick, gets } of lines) {
      if (!shut) next.add(pick.id)
      else {
        next.delete(pick.id)
        own.current.delete(pick.id)
        if (gets === 'nothing') high.current.delete(pick.id)
      }
    }
    setUnfolded(next)
  }
  const shutOn = groups.flatMap((g) => ('between' in g && g.between.some((r) => r.pick.id === open) && !g.between.some((r) => unfolded.has(r.pick.id)) ? [g.between] : []))[0]
  // Next one opens a line that lies in a fold too.
  useLayoutEffect(() => {
    if (shutOn) fold(shutOn, false)
  }, [open])
  const line = (row: TalkRow): ReactNode => <TalkLine key={row.pick.id} row={row} open={open === row.pick.id} tall={high.current.has(row.pick.id)} />
  return (
    <div ref={(node) => hold(node?.closest<HTMLDivElement>('[data-card-scroll]') ?? null)} className="border-t border-ink-800 px-3">
      <Head rows={rows} />
      <div data-poster-rows="">
        {groups.map((group) => {
          if ('row' in group) return line(group.row)
          const lines = group.between
          const isOpen = lines.some((r) => unfolded.has(r.pick.id))
          return (
            <Between key={`between:${lines[0].pick.id}`} rows={lines} unfolded={isOpen} onFold={() => {
                if (isOpen && lines.some((r) => r.pick.id === open)) useEditor.getState().openTalkRow(null)
                fold(lines, isOpen)
              }}
            >
              {lines.map(line)}
            </Between>
          )
        })}
      </div>
    </div>
  )
}

/** Where in the list a line is: its own row, or the folded one it is in. */
const placeOf = (rows: readonly TalkRow[], id: string, root: ParentNode): HTMLElement | null => {
  const row = root.querySelector<HTMLElement>(`[data-poster-row="${CSS.escape(id)}"]`)
  if (row) return row
  const at = rows.findIndex((r) => r.pick.id === id)
  for (let i = at; i >= 0; i--) {
    const fold = root.querySelector<HTMLElement>(`[data-talk-between="${CSS.escape(rows[i].pick.id)}"]`)
    if (fold) return fold
  }
  return null
}

function Head({ rows }: { rows: readonly TalkRow[] }): ReactNode {
  const fps = useEditor((s) => s.project.settings.fps)
  const here = useEditor((s) => s.talkHere())
  const busy = useEditor((s) => s.postersBuilding || s.talkAt() !== 'ready')
  const { left, none } = useDoubts()
  const [asking, setAsking] = useState(false)
  const bar = useRef<HTMLDivElement | null>(null)
  const far = useFar(bar, here, rows)
  const { posters, labels } = useEditor((s) => s.talkPlan())
  const bare = rows.length - posters - labels
  const held = rows.filter(isHeld).length
  const waits = held === 0 ? '' : left === 1 ? ' It gets nothing until you check it.' : held === left ? ' They get nothing until you check them.' : held === 1 ? ' One of them gets nothing until you check it.' : ` ${held} of them get nothing until you check them.`

  /** Brought up to the top. */
  const show = (id: string): void => {
    const scroller = bar.current?.closest<HTMLElement>('[data-card-scroll]')
    const place = scroller && placeOf(rows, id, scroller)
    if (place) scroller.scrollTop += place.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 6
  }
  const line = here === null ? undefined : rows.find((r) => r.pick.id === here)
  return (
    <>
      {/* No higher than nothing: it stands over the list, and the list does not move for it. */}
      <div ref={bar} className="pointer-events-none sticky top-1 z-10 flex h-0 justify-end">
        {far && line && (
          <button type="button" data-talk-here="" title="Show the line that is said here" onClick={() => show(line.pick.id)} className="pointer-events-auto h-fit shrink-0 rounded border border-ink-600 bg-ink-800 px-2 py-0.5 text-[10.5px] text-ink-200 shadow-sm hover:bg-ink-700 hover:text-ink-100">
            {`Go to ${clock(line.from / fps)}`}
          </button>
        )}
      </div>
      <div className={`space-y-0.5 pb-1.5 pt-2 ${quiet}`}>
        <p data-talk-count="" className="text-ink-300">
          {`${some(posters, 'poster')}, ${some(labels, 'label')}.`}
        </p>
        <Beside
          press={
            <button type="button" data-talk-again="" aria-expanded={asking} disabled={busy} onClick={once(() => setAsking(!asking))} className={link}>
              Hear it again
            </button>
          }
        >
          {bare === 0 ? 'Every line gets one.' : bare === rows.length ? 'All lines get nothing.' : bare === 1 ? 'The other line gets nothing.' : `The other ${bare} lines get nothing.`}
        </Beside>
        {/* Its place stays when the last one is put right: the rows under it would move up under the pointer. */}
        {(left > 0 || none) && (
          <div data-talk-doubted="">
            <Beside press={left > 0 && <NextOne />}>{none ? NONE_LEFT : `Some words may be wrong in ${some(left, 'line')}.${waits}`}</Beside>
          </div>
        )}
      </div>
      {asking && <Names onDone={() => setAsking(false)} />}
    </>
  )
}

/** A sentence, and at the end of its line the press that goes with it. */
const Beside = ({ children, press }: { children: ReactNode; press: ReactNode }): ReactNode => (
  <div className="flex items-baseline gap-2">
    <p className="min-w-0 flex-1">{children}</p>
    <span className="shrink-0">{press}</span>
  </div>
)

/** Whether the line under the playhead is out of sight. */
function useFar(bar: { current: HTMLElement | null }, here: string | null, rows: readonly TalkRow[]): boolean {
  const [far, setFar] = useState(false)
  useEffect(() => {
    const scroller = bar.current?.closest<HTMLElement>('[data-card-scroll]')
    const place = scroller && here !== null ? placeOf(rows, here, scroller) : null
    if (!scroller || !place) return setFar(false)
    const watch = new IntersectionObserver((records) => setFar(!records.at(-1)!.isIntersecting), { root: scroller })
    watch.observe(place)
    return () => watch.disconnect()
  }, [bar, here, rows])
  return far
}

/** Names a machine cannot know how to write: heard once more with them, and what was changed by hand stays. */
function Names({ onDone }: { onDone: () => void }): ReactNode {
  const had = useEditor((s) => s.project.vocabulary ?? '')
  const [names, setNames] = useState(had)
  const go = once(() => {
    onDone()
    void useEditor.getState().hearAgain(names.trim())
  })
  return (
    <div data-talk-names="" className="mb-2 space-y-1.5 rounded-md bg-ink-900 p-2">
      <label className="block space-y-1">
        <span className="block text-[10.5px] text-ink-300">Names to listen for</span>
        <input
          type="text"
          dir="auto"
          autoFocus
          value={names}
          maxLength={2000}
          placeholder="Priya, Arjun, Taj Falaknuma"
          onChange={(e) => setNames(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') onDone()
            else if (e.key === 'Enter') go({ detail: 0 })
          }}
          className="block w-full rounded border border-ink-700 bg-ink-950 px-2 py-1 text-[11.5px] text-ink-200 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none"
        />
      </label>
      <div className="flex items-center gap-2">
        <p className={`min-w-0 flex-1 ${quiet}`}>What you changed stays.</p>
        <button type="button" data-talk-listen="" onClick={go} className={`shrink-0 ${small}`}>
          Listen again
        </button>
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- the foot */

export const NOTHING_CHOSEN = 'Every line gets nothing. Press Poster or Label on one.'
export const NOTHING_CLEAR = 'Too little was heard clearly. Check the lines, or press Poster on one.'

function TalkFoot(): ReactNode {
  const { posters, labels, problem, notes, stands } = useEditor((s) => s.talkPlan())
  const at = useEditor((s) => s.talkAt())
  const building = useEditor((s) => s.talkWork)
  const said = useEditor((s) => s.talkSaid())
  const other = useEditor((s) => narrationWaits(s, 'video'))
  const looking = useEditor((s) => !s.postersBuilding)
  const { buildTalk, cancelTalk, clearTalk } = useEditor.getState()
  const none = posters + labels === 0 && !stands
  const waits = useEditor((s) => s.talkLines().some(isHeld))
  const blocked = problem ?? (none ? (waits ? NOTHING_CLEAR : NOTHING_CHOSEN) : null)
  const lines = other !== null ? [buildWaitsLine(other)] : problem === NOTHING_CHANGED ? [...(said ? [] : [problem]), ...notes] : blocked ? [blocked] : notes
  const count = [posters > 0 ? some(posters, 'poster') : '', labels > 0 ? some(labels, 'label') : ''].filter((words) => words !== '').join(', ')
  return (
    // In a low window what it says scrolls, and the rows keep more than half.
    <div data-poster-foot="" className="flex max-h-[45%] shrink-0 flex-col gap-1.5 border-t border-ink-800 px-3 pb-3 pt-2.5">
      {building ? (
        <div role="status" className="space-y-1.5">
          <span className="block truncate text-[10.5px] text-ink-300">{building.line}</span>
          <div className="h-1 overflow-hidden rounded-full bg-ink-800">
            <div className="h-full bg-accent-500 transition-[width]" style={{ width: `${Math.round(((building.at + 0.5) / building.of) * 100)}%` }} />
          </div>
        </div>
      ) : (
        <div className="min-h-0 space-y-1.5 overflow-y-auto empty:hidden">
          {said && (
            <p role="status" data-poster-note="" className="text-[10.5px] leading-snug text-emerald-800">
              {said}
            </p>
          )}
          {lines.map((words) => (
            <p key={words} data-poster-said="" className={quiet}>
              {words}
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
        {building ? (
          <BigButton icon={Square} variant="secondary" data-talk-stop="" title={looking ? 'Stop: the posters stay as they are' : 'Stop: nothing is placed'} onClick={once(cancelTalk)} className="w-full">
            Stop
          </BigButton>
        ) : (
          <>
            <BigButton icon={Sparkles} data-talk-build="" disabled={blocked !== null || other !== null || at !== 'ready'} onClick={once(() => void buildTalk())} className="min-w-0 flex-1">
              {stands ? 'Build again' : count === '' ? 'Build' : `Build ${count}`}
            </BigButton>
            {stands && (
              <button type="button" data-talk-clear="" title="Take these posters and labels off your video. Your lines stay." onClick={once(clearTalk)} className={small}>
                Clear
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- the door */

/** Where the person stands in the drawing for each shape of video, so that the head is whole in all of them, and what is beside them. */
const SCENES = {
  tall: { size: [90, 160], you: { poster: '', video: '' }, light: [58, 30, 24, 50], small: [9, 22], big: [8, 48, 27], label: [9, 30] },
  square: { size: [120, 120], you: { poster: 'translate(28 4.8) scale(.72)', video: 'translate(30 -8) scale(.8)' }, light: [92, 14, 20, 42], small: [9, 16], big: [8, 42, 27], label: [8, 20] },
  wide: { size: [160, 90], you: { poster: 'translate(80 -30) scale(.75)', video: 'translate(60 -30) scale(.75)' }, light: [126, 12, 22, 44], small: [9, 30], big: [8, 64, 34], label: [16, 30] }
} as const

/** Somebody talking, drawn for the card of the first page: a poster of them, them with a label, and only them. */
export function TalkSample({ gets, shape }: { gets: TalkRow['gets']; shape: FrameShape }): ReactNode {
  const look = useEditor((s) => s.posterList().look)
  const id = `talk-sample-${gets}`
  const poster = gets === 'poster'
  const { size: [width, height], you, light, small: line, big, label } = SCENES[shape]
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMax slice" aria-hidden className="absolute inset-0 size-full">
      <defs>
        <pattern id={id} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" fill={look.paper} />
          <circle cx="2.5" cy="2.5" r="1.55" fill={look.ink} />
        </pattern>
        <linearGradient id={`${id}-wall`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfd6dc" />
          <stop offset="1" stopColor="#aab4bd" />
        </linearGradient>
      </defs>
      <rect width={width} height={height} fill={poster ? look.accent : `url(#${id}-wall)`} />
      {!poster && <rect x={light[0]} y={light[1]} width={light[2]} height={light[3]} rx="1" fill="#e6ebef" />}
      <g transform={you[poster ? 'poster' : 'video'] || undefined}>
        <path d="M4 160 C6 128 24 119 45 119 C66 119 84 128 86 160 Z" fill={poster ? `url(#${id})` : '#5c7391'} />
        <path d="M37 104 h16 v18 q-8 7 -16 0 Z" fill={poster ? look.paper : '#b98a6c'} />
        <ellipse cx="45" cy="88" rx="17" ry="21" fill={poster ? look.paper : '#c99a7a'} />
        <path d="M26 88 C22 62 34 56 46 57 C60 57 68 64 64 88 C62 78 58 74 50 74 C40 75 30 74 26 88 Z" fill={poster ? look.ink : '#2b2523'} />
        <path d="M39 100 q6 5 12 0" stroke={poster ? look.ink : '#7c4a3a'} strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
      {poster && (
        <g fill={look.paper} fontFamily="Anton, Impact, sans-serif">
          <text x={line[0]} y={line[1]} fontSize="8" fontFamily="'Bricolage Grotesque', sans-serif">
            We start with
          </text>
          <text x={big[0]} y={big[1]} fontSize={big[2]}>
            LIGHT
          </text>
        </g>
      )}
      {gets === 'label' && (
        <g transform={`translate(${label[0]} ${label[1]})`}>
          <rect width="40" height="21" fill={look.accent} />
          <text x="4" y="17" fontSize="16" fontFamily="Anton, Impact, sans-serif" fill={look.paper}>
            9 AM
          </text>
        </g>
      )}
    </svg>
  )
}
