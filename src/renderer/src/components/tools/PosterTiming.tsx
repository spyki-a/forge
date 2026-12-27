import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, Loader2, X } from 'lucide-react'
import type { Timing } from '@shared/posters/sounds'
import { secondsOf } from '@shared/posters/times'
import { linesOf } from '@shared/posters/words'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { transcribeGate } from '@shared/sidecar/row'
import { useEditor } from '../../store'
import { SpeechModelPress } from '../MediaPool'
import { HelperPointer } from '../SettingsPanel'
import { lit } from '../ui/lit'
import { once } from './shared'

const quiet = 'text-[10.5px] leading-snug text-ink-500'
const small = 'shrink-0 rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40'
const NAMES: Record<Timing, string> = { song: 'Song', voice: 'Voice', length: 'By length' }
const BY_LENGTH = 'so the posters go by length.'

/**
 * What the posters come by: a song, a voice, or how long each line takes to
 * read. Folded it says which; what is in its way it says folded too, or the
 * posters would go by length and nobody would know why.
 */
export function PosterTiming(): ReactNode {
  const count = useEditor((s) => linesOf(s.posterList().words).length)
  const times = useEditor((s) => s.posterTimes())
  const busy = useEditor((s) => s.postersBuilding)
  const unsaid = useEditor((s) => {
    const heard = s.posterPlan().plan?.heard
    return heard !== undefined && !heard.includes(true)
  })
  const { setPosterTiming, readPosterBeats } = useEditor.getState()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (times.lacks === 'reading') readPosterBeats()
  }, [times, readPosterBeats])
  if (count === 0) return null
  const Chevron = open ? ChevronUp : ChevronDown
  const lacks = times.lacks !== null || unsaid
  return (
    <div data-poster-timing={times.by} data-fold-down="poster-timing" className="shrink-0 border-t border-ink-800">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? 'poster-timing' : undefined}
        onClick={once(() => setOpen(!open))}
        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[11px] text-ink-200 hover:bg-ink-850"
      >
        Timing
        <span className="ml-auto text-[10.5px] text-ink-500">{NAMES[times.by]}</span>
        <Chevron size={12} className="shrink-0 text-ink-500" />
      </button>
      {(open || lacks) && (
        <div id="poster-timing" className="space-y-1.5 px-3 pb-2">
          {open && (
            <div role="group" aria-label="Timing" className="flex gap-1">
              {(['song', 'voice', 'length'] as const).map((by) => (
                <button key={by} type="button" data-poster-time={by} aria-pressed={times.by === by} disabled={busy} onClick={() => setPosterTiming(by)} className={`flex-1 rounded px-1.5 py-1 text-[10.5px] disabled:opacity-50 ${lit(times.by === by)}`}>
                  {NAMES[by]}
                </button>
              ))}
            </div>
          )}
          {times.by === 'song' ? <OnSong /> : times.by === 'voice' ? <OnVoice unsaid={unsaid} /> : <OnLength />}
        </div>
      )}
    </div>
  )
}

/** A sentence, and the press that goes with it. */
function Says({ children, press }: { children: ReactNode; press?: ReactNode }): ReactNode {
  return (
    <div className="flex items-center gap-2">
      <p className={`min-w-0 flex-1 break-words ${quiet}`}>{children}</p>
      {press}
    </div>
  )
}
const Waiting = ({ children }: { children: ReactNode }): ReactNode => (
  <p role="status" className={`flex items-center gap-1.5 ${quiet}`}>
    <Loader2 size={11} className="shrink-0 animate-spin" />
    <span className="min-w-0 truncate">{children}</span>
  </p>
)

function OnLength(): ReactNode {
  const seconds = useEditor((s) => {
    const { words, lines } = s.posterList()
    const all = linesOf(words)
    return Math.round(all.reduce((sum, line, i) => sum + secondsOf(line, lines[i], i === all.length - 1), 0))
  })
  return <Says>Each poster stays long enough to read: {seconds}&nbsp;s&nbsp;in&nbsp;all.</Says>
}

function OnSong(): ReactNode {
  const { lacks, name } = useEditor((s) => s.posterTimes())
  const { addPosterSound, readPosterBeats } = useEditor.getState()
  switch (lacks) {
    case 'none':
      return (
        <Says
          press={
            <button type="button" data-poster-add="song" onClick={once(() => void addPosterSound('song'))} className={small}>
              Add a song
            </button>
          }
        >
          No song on the timeline yet.
        </Says>
      )
    case 'muted':
      return <Says>The song on the timeline is muted, {BY_LENGTH}</Says>
    case 'reading':
      return <Waiting>Finding the beats of {name}</Waiting>
    case 'starting':
      return <Waiting>The AI helper is starting</Waiting>
    case 'no-helper':
      return (
        <Says>
          Finding the beats <HelperPointer />, {BY_LENGTH}
        </Says>
      )
    case 'unread':
      return (
        <Says
          press={
            <button type="button" data-poster-beats-again="" onClick={once(() => readPosterBeats(true))} className={small}>
              Try again
            </button>
          }
        >
          The beats of {name} could not be read, {BY_LENGTH}
        </Says>
      )
    case 'no-beat':
      return (
        <Says>
          {name} has no beat to follow, {BY_LENGTH}
        </Says>
      )
    default:
      return <Says>The posters change on the beats of {name}.</Says>
  }
}

function OnVoice({ unsaid }: { unsaid: boolean }): ReactNode {
  const { lacks, name, asset, takes } = useEditor((s) => s.posterTimes())
  const progress = useEditor((s) => (asset ? (s.transcribing[asset]?.progress ?? null) : null))
  const helper = useEditor((s) => s.helperStatus)
  const model = useEditor((s) => s.speechModel)
  const { addPosterSound, hearPosterVoice, refreshSpeechModel, cancelTranscribe } = useEditor.getState()
  const can = helperCan(helper, SIDECAR_METHODS.transcribe)
  useEffect(() => {
    if (can && model === null) void refreshSpeechModel()
  }, [can, model, refreshSpeechModel])
  const gate = transcribeGate(helper, model)
  switch (lacks) {
    case 'none':
      return (
        <>
          <Says
            press={
              <button type="button" data-poster-add="voice" onClick={once(() => void addPosterSound('voice'))} className={small}>
                Add a voice
              </button>
            }
          >
            No voice on the timeline yet.
          </Says>
          <p className={quiet}>Or record one: press the red dot beside an audio track.</p>
        </>
      )
    case 'muted':
      return <Says>The voice on the timeline is muted, {BY_LENGTH}</Says>
    case 'starting':
      return <Waiting>The AI helper is starting</Waiting>
    case 'listening':
      return (
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <Waiting>Listening to {name}</Waiting>
          </div>
          {progress !== null && <span className="shrink-0 text-[10.5px] tabular-nums text-ink-500">{Math.round(progress * 100)}%</span>}
          <button type="button" data-poster-listen-stop="" title="Stop listening" aria-label="Stop listening" onClick={once(() => cancelTranscribe(asset!))} className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100">
            <X size={10} />
          </button>
        </div>
      )
    case 'unheard':
      if (gate === 'no-helper')
        return (
          <Says>
            Hearing the words <HelperPointer />, {BY_LENGTH}
          </Says>
        )
      return (
        <>
          <Says
            press={
              gate === 'ready' ? (
                <button type="button" data-poster-listen="" onClick={once(() => void hearPosterVoice())} className={small}>
                  Listen
                </button>
              ) : undefined
            }
          >
            3dit has to hear the words of {name} once.
          </Says>
          {gate === 'no-model' && <SpeechModelPress inline />}
        </>
      )
    default:
      return unsaid ? (
        <Says>
          None of your lines is heard in {takes > 1 ? 'your recordings' : name}, {BY_LENGTH}
        </Says>
      ) : (
        <Says>Each poster comes when its line is said in {takes > 1 ? 'your recordings' : name}.</Says>
      )
  }
}
