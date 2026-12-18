import type { ReactNode } from 'react'
import type { KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, Loader2, Minus, PanelLeftClose, PanelLeftOpen, Plus, Scissors, Sparkles, X } from 'lucide-react'
import { foldoutShowing } from '@shared/foldout'
import { ASPECTS, type AspectKey } from '@shared/render/aspect'
import { PICKS_LISTED, PICKS_MAX, PICKS_MIN } from '@shared/bestclips/schema'
import { resolveStyle, type CaptionPosition, type StyleOverrides } from '@shared/captions/style'
import {
  CAPTION_POSITIONS,
  CAPTION_SIZE_PERCENT,
  CARD_CAPTION_CHOICES,
  fontSizeOfPercent,
  sizePercentOf,
  type CardCaptionChoice
} from '@shared/bestclips/captionChoice'
import { fontFamilies, useCatalog } from '../../catalog'
import { LibraryFontLine } from '../LibraryFontLine'
import { choiceFamilies } from '@shared/captions/libraryFonts'
import { questionLive, useEditor, urlSourceFor } from '../../store'
import { foldDownChoices, foldDownKeyDown, refocus } from '../ui/FoldDown'
import { LIT, lit, UNLIT } from '../ui/lit'
import { chipName } from '@shared/bestclips/music'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { formatMark } from '@shared/ingest/section'
import type { BestClipCard } from '@shared/bestclips/run'
import {
  ADD_FOLLOWS,
  ADD_KEEPS_SHAPE,
  ADD_TO_PROJECT,
  cardClipGone,
  cardClippable,
  cardDownloadsIn,
  cardKey,
  CLIP_IT_CARD,
  CLIP_IT_CARD_FILE_TITLE,
  CLIP_IT_CARD_TITLE,
  narrowerThanLandscape,
  NOT_NOW,
  QUESTION_HEAD,
  startNewProject,
  startNewSaved,
  startNewSaves,
  START_NEW_WAITS,
  STEP_LABEL,
  unsavedWork,
  type CardClipRecord
} from '@shared/bestclips/cardClip'
import {
  analyseRefusal,
  BEST_CLIPS_CUSTOM_RANGE,
  BEST_CLIPS_LENGTHS,
  BEST_CLIPS_CANNOT_LISTEN,
  BEST_CLIPS_NEEDS_TRANSCRIPT,
  BEST_CLIPS_NEEDS_WHISPER,
  BEST_CLIPS_RUNNING,
  BEST_CLIPS_RUNNING_ELSEWHERE,
  STOP_WAITING,
  cardRange,
  cardWords,
  parsePicks,
  runningHere,
  SCORED_BY_LABEL,
  shownBestClips
} from '@shared/bestclips/session'

/**
 * Best clips (docs/CLIPS.md §7.5's first half, sheet 27), in two parts since
 * the clip maker's layout (the user's sketch of 2026-11-27): what you choose
 * stays in the URL tile, and what Analyse finds unfolds beside the picture.
 *
 * IN THE URL TILE, four parts IngestPanel places in the sketch's order
 * (2026-11-27), each on screen whenever the box holds a link, so it can be
 * found before there are words: **Analyse** (`AnalyseButton`) in a row with
 * Get transcript — it downloads nothing, folds the row's lists and opens the
 * panel on Clips; the pointer under that row (`BestClipsPointer`: what to
 * press first, or that Analyse waits for another video's run, so a greyed
 * Analyse always says why here); the "Clips" toggle (`ClipsToggle`), beside
 * Transcript, that opens and closes the panel on its Clips tab, saying how
 * many clips were found; and the options (`BestClips`): the heading, then
 * one row of chips — "How many" (1 to 4, or a typed 1 to 10), "Duration" (1
 * to 4 min), "Size" (16:9, 9:16, 1:1), "Captions" (One look, Smart 2,
 * Smart 3, Custom: lane 3), "Music" (Off or a song of yours: lane 4) and
 * "Transitions" (Off or On, for your own video: lane 4, piece 2), each a
 * fold-down list — ending in Analyse.
 * Nothing long: no
 * card and no note is drawn here, because the 240 px column also holds the
 * Trimmer dock.
 *
 * IN THE PANEL (`BestClipsCards`, the fold-out's Clips tab, Foldout.tsx): the
 * running line, the cards and the notes under them, or one plain line saying
 * what to press when there is nothing yet. The cards sit one to a row in a
 * narrow panel and two or more in a wide one (a grid that fills, each card at
 * least 15rem): a 9:16 face with the stretch's length (no thumbnail in v1,
 * §7.5: unmeasured), and beside it the title, the why, the range, the word
 * count and who picked it. A title may be in any script: it wraps anywhere a
 * line must break, is never cut or clamped, and nothing here assumes Latin
 * widths.
 *
 * NEVER ON SCREEN: the result's `problems` and `askNotes`, or any error's
 * text. They can quote the model or name a server; only the fixed notes are
 * shown (`note`, `modelNote`, a card's `note`).
 *
 * CLIP IT on a card (§7.5 steps 0 to 5) sits at the foot of its text column.
 * When the timeline already has clips and the project is not the Size
 * chosen, the card asks first, in place: "Start a new <size> project for this
 * clip" or "Add it to this project", each with a line saying what it does.
 * Once pressed, the card lists what ran and what was skipped, and why (the
 * store's `bestClipsClipped` record, shared/bestclips/cardClip.ts); the other
 * cards stay pressable: on a project already the Size chosen they join its
 * timeline without a question (design 5), on another shape each asks.
 *
 * No hook but the store's, so a test can call each part as a function.
 */

export const ANALYSE_TITLE = 'Find the stretches of this video most worth posting, from its words — nothing is downloaded'

/** What a card shows under its text: Clip it, the question, or what Clip it did. */
interface CardFoot {
  record: CardClipRecord | undefined
  /** The clips on this timeline: a record whose clip is no longer among them is not shown, and the card can be clipped again. */
  clips: readonly { id: string }[]
  asking: boolean
  /** Another card's question is open, or a download is being asked for. */
  blocked: boolean
  /** A download is being asked for: the question's choices wait for it. */
  busy: boolean
  /** Start new would save this project first (`unsavedWork`). */
  unsaved: boolean
  /** A card's clip is still downloading into this project: Start new waits for it. */
  pendingHere: boolean
  /** This project's canvas is narrower than a landscape video: Add follows faces. */
  follows: boolean
  /** The size chosen in Best clips' row: what Start new makes. */
  size: AspectKey
  /** The card is of the person's own video: Clip it downloads nothing and has no link to credit (its title says so). */
  file: boolean
  clipIt: () => void
  answer: (choice: 'new' | 'add' | null) => void
}

function Steps({ record }: { record: CardClipRecord }): ReactNode {
  return (
    <ul data-card-steps="" aria-live="polite" className="space-y-0.5">
      {record.steps.map((step) => (
        <li key={step.name} data-card-step={step.name} data-step-state={step.state} className="text-[10px] leading-snug [overflow-wrap:anywhere]">
          <span className="text-ink-300">{STEP_LABEL[step.name]}</span>
          {' '}
          <span className={step.state === 'failed' ? 'text-red-800' : 'text-ink-500'}>{step.text}</span>
        </li>
      ))}
    </ul>
  )
}

function Question({
  busy,
  unsaved,
  pendingHere,
  follows,
  size,
  answer
}: Pick<CardFoot, 'busy' | 'unsaved' | 'pendingHere' | 'follows' | 'size' | 'answer'>): ReactNode {
  const choice = 'w-full rounded bg-ink-850 px-2 py-1 text-left text-[11px] text-ink-100 transition-colors hover:bg-ink-800 disabled:opacity-50'
  return (
    <div data-best-question="" role="group" aria-label={QUESTION_HEAD} className="space-y-1 rounded border border-accent-500/40 bg-accent-500/5 p-1.5">
      <p className="text-[10.5px] leading-snug text-ink-300">{QUESTION_HEAD}</p>
      <button type="button" data-best-choice="new" onClick={() => answer('new')} disabled={busy || pendingHere} className={choice}>
        <span className="block font-medium">{startNewProject(size)}</span>
        <span className="block text-[10px] leading-snug text-ink-500">
          {pendingHere ? START_NEW_WAITS : unsaved ? startNewSaves(size) : startNewSaved(size)}
        </span>
      </button>
      <button type="button" data-best-choice="add" onClick={() => answer('add')} disabled={busy} className={choice}>
        <span className="block font-medium">{ADD_TO_PROJECT}</span>
        <span className="block text-[10px] leading-snug text-ink-500">{follows ? ADD_FOLLOWS : ADD_KEEPS_SHAPE}</span>
      </button>
      <button type="button" data-best-choice="cancel" onClick={() => answer(null)} className="rounded px-2 py-0.5 text-[10.5px] text-ink-500 hover:text-ink-200">
        {NOT_NOW}
      </button>
    </div>
  )
}

function Foot({ record, clips, asking, blocked, busy, unsaved, pendingHere, follows, size, file, clipIt, answer }: CardFoot): ReactNode {
  if (asking) return <Question busy={busy} unsaved={unsaved} pendingHere={pendingHere} follows={follows} size={size} answer={answer} />
  return (
    <>
      {/* A clip undone, deleted or in another project: what the record says no longer holds here. */}
      {record && !cardClipGone(record, clips) && <Steps record={record} />}
      {cardClippable(record, clips) && (
        <button
          type="button"
          onClick={clipIt}
          disabled={blocked}
          title={file ? CLIP_IT_CARD_FILE_TITLE : CLIP_IT_CARD_TITLE}
          className="mt-1 flex items-center gap-1.5 rounded bg-accent-500 px-2.5 py-1 text-[11px] font-medium text-ink-950 transition-colors hover:bg-accent-400 disabled:opacity-40"
        >
          <Scissors size={12} aria-hidden />
          {CLIP_IT_CARD}
        </button>
      )}
    </>
  )
}

function Card({ card, foot }: { card: BestClipCard; foot: CardFoot }): ReactNode {
  return (
    <li data-best-card={card.windowId} data-scored-by={card.scoredBy} className="flex gap-2 rounded border border-ink-800 bg-ink-950/60 p-1.5">
      {/* The tall face: 9:16, the stretch's length on it; self-start, so a tall text column cannot stretch it. */}
      <div className="flex aspect-[9/16] w-12 shrink-0 self-start flex-col items-center justify-center rounded bg-ink-850 text-ink-400">
        <span data-card-length="" className="text-[10px] tabular-nums">
          {formatMark(card.endMs - card.startMs)}
        </span>
      </div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p data-card-title="" className="whitespace-normal text-[11px] font-medium leading-snug text-ink-100 [overflow-wrap:anywhere]">
          {card.title}
        </p>
        <p data-card-why="" className="whitespace-normal text-[10.5px] leading-snug text-ink-400 [overflow-wrap:anywhere]">
          {card.why}
        </p>
        <p className="text-[10px] text-ink-500">
          <span data-card-range="" className="tabular-nums">
            {cardRange(card)}
          </span>
          {' · '}
          <span data-card-words="">{cardWords(card)}</span>
        </p>
        <p data-card-by="" className="text-[10px] text-ink-500">
          {SCORED_BY_LABEL[card.scoredBy]}
        </p>
        {card.note && (
          <p data-card-note="" className="text-[9.5px] leading-snug text-ink-600">
            {card.note}
          </p>
        )}
        <div data-best-clip-it={card.windowId} className="pt-0.5">
          <Foot {...foot} />
        </div>
      </div>
    </li>
  )
}

/** The length list's id: one fold-down open at a time (the store's `foldDownOpen`). */
export const BEST_CLIPS_LENGTH_LIST = 'best-length'
/** The count list's id. */
export const BEST_CLIPS_COUNT_LIST = 'best-count'
/** The size list's id. */
export const BEST_CLIPS_SIZE_LIST = 'best-size'
/** The captions list's id (the clip maker's lane 3). */
export const BEST_CLIPS_CAPTIONS_LIST = 'best-captions'
/** The music list's id (the clip maker's lane 4). */
export const BEST_CLIPS_MUSIC_LIST = 'best-music'
/** The transitions list's id (the clip maker's lane 4, piece 2). */
export const BEST_CLIPS_TRANSITIONS_LIST = 'best-transitions'
/** Every list of Best clips' row: Analyse folds whichever is open. */
export const BEST_CLIPS_ROW_LISTS: readonly string[] = [BEST_CLIPS_COUNT_LIST, BEST_CLIPS_LENGTH_LIST, BEST_CLIPS_SIZE_LIST, BEST_CLIPS_CAPTIONS_LIST, BEST_CLIPS_MUSIC_LIST, BEST_CLIPS_TRANSITIONS_LIST]
/** The lists read at Clip it, not by Analyse: they stay open and live while it runs. */
const LIVE_IN_A_RUN: readonly string[] = [BEST_CLIPS_SIZE_LIST, BEST_CLIPS_CAPTIONS_LIST, BEST_CLIPS_MUSIC_LIST, BEST_CLIPS_TRANSITIONS_LIST]
/** The count chip's name. Not "Clips": the heading row's toggle already reads that, with the number found. */
export const BEST_CLIPS_HOW_MANY = 'How many'
export const BEST_CLIPS_HOW_MANY_TITLE = 'How many clips Analyse finds'
/** The count list's last choice: a number box on the list's line. */
export const BEST_CLIPS_CUSTOM = 'Custom'
export const BEST_CLIPS_CUSTOM_TITLE = `Type how many clips, from ${PICKS_MIN} to ${PICKS_MAX}`
/** The Custom box's name for a screen reader. */
export const BEST_CLIPS_CUSTOM_LABEL = `How many clips, ${PICKS_MIN} to ${PICKS_MAX}`
/** The size chip's name, the sketch's word, and its tooltip. */
export const BEST_CLIPS_SIZE = 'Size'
export const BEST_CLIPS_SIZE_TITLE =
  'The shape each clip is made: on an empty timeline Clip it sets this project to it; a project of another shape with clips on it is asked about first'
/** The captions chip's name (the clip maker's lane 3, sheet 30's "Captions"), and its tooltip. */
export const BEST_CLIPS_CAPTIONS = 'Captions'
export const BEST_CLIPS_CAPTIONS_TITLE =
  'How the captions look when Clip it turns them on in a new project or on an empty timeline: one look, two or three looks in turn, or your own'
/** The captions list's choices: the OUTPUT strip's words for the first three (its Looks row), and the count list's Custom. */
export const BEST_CLIPS_ONE_LOOK = 'One look'
export const BEST_CLIPS_SMART2 = 'Smart 2'
export const BEST_CLIPS_SMART3 = 'Smart 3'
export const BEST_CLIPS_SMART2_TITLE = 'Two looks in turn, changing every 5 lines'
export const BEST_CLIPS_SMART3_TITLE = 'Three looks in turn, changing every 5 lines'
export const BEST_CLIPS_CAPTIONS_CUSTOM_TITLE = 'One look of your own: choose the font, the size and the place'
/** Each choice as the chip and the list show it. */
export const CAPTION_CHOICE_LABEL: Readonly<Record<CardCaptionChoice, string>> = {
  one: BEST_CLIPS_ONE_LOOK,
  smart2: BEST_CLIPS_SMART2,
  smart3: BEST_CLIPS_SMART3,
  custom: BEST_CLIPS_CUSTOM
}
const CAPTION_CHOICE_TITLE: Readonly<Partial<Record<CardCaptionChoice, string>>> = {
  smart2: BEST_CLIPS_SMART2_TITLE,
  smart3: BEST_CLIPS_SMART3_TITLE,
  custom: BEST_CLIPS_CAPTIONS_CUSTOM_TITLE
}
/** Custom's three controls (sheet 30: font, size, placement; sheet 9: "font +" / "font -"), in the OUTPUT strip's words. */
export const CAPTIONS_FONT = 'Font'
export const CAPTIONS_FONT_TITLE = 'The captions’ font'
export const CAPTIONS_SIZE = 'Size'
export const CAPTIONS_SMALLER = 'Smaller'
export const CAPTIONS_SMALLER_TITLE = 'Make the captions smaller'
export const CAPTIONS_LARGER = 'Larger'
export const CAPTIONS_LARGER_TITLE = 'Make the captions larger'
export const CAPTIONS_PLACE = 'Place'
export const CAPTIONS_TOP = 'Top'
export const CAPTIONS_MIDDLE = 'Middle'
export const CAPTIONS_BOTTOM = 'Bottom'
export const CAPTION_PLACE_LABEL: Readonly<Record<CaptionPosition, string>> = { top: CAPTIONS_TOP, center: CAPTIONS_MIDDLE, bottom: CAPTIONS_BOTTOM }
/**
 * The music chip's name (the clip maker's lane 4, sheet 30's "BGM" in a plain
 * word), its tooltip, and its list: Off, Choose a song…, and the song once
 * one is chosen. A song's whole name is in the chip's tooltip, after this one.
 */
export const BEST_CLIPS_MUSIC = 'Music'
export const BEST_CLIPS_MUSIC_TITLE = 'A song of yours under the clips Clip it makes, softer while anyone speaks'
export const BEST_CLIPS_MUSIC_OFF = 'Off'
export const BEST_CLIPS_MUSIC_OFF_TITLE = 'No song: Clip it leaves the sound as it is'
export const BEST_CLIPS_CHOOSE_SONG = 'Choose a song…'
export const BEST_CLIPS_CHOOSE_SONG_TITLE = 'Choose a sound file of yours from your computer'
/** Under the music list, when the file chosen has no sound to use (a video, a silent or unreadable file). */
export const BEST_CLIPS_MUSIC_REFUSED = 'That file has no sound to play under the clips, so nothing was changed.'
/**
 * The transitions chip (the clip maker's lane 4, piece 2; transitions.ts):
 * Off or On, a short blend into the clip before at each join of the owner's
 * own clips. Greyed for a link (its clip is one continuous shot: the owner,
 * 2026-11-27, transitions are "not for the links but for the users own
 * videos"), reading Off there whatever it is set to, with the reason in its
 * tooltip.
 */
export const BEST_CLIPS_TRANSITIONS = 'Transitions'
export const BEST_CLIPS_TRANSITIONS_TITLE = 'A short blend between the clips Clip it places from your own video, one after another; with a song, the song is moved so its beat falls on the blends'
export const BEST_CLIPS_TRANSITIONS_LINK_TITLE = 'For your own videos: a clip from a link is one shot, so it needs no blend'
export const BEST_CLIPS_TRANSITIONS_OFF = 'Off'
export const BEST_CLIPS_TRANSITIONS_OFF_TITLE = 'Clip it puts each clip straight after the one before'
export const BEST_CLIPS_TRANSITIONS_ON = 'On'
export const BEST_CLIPS_TRANSITIONS_ON_TITLE = 'Clip it blends each clip into the one before, when that clip has the video to spare'
/** The length list's name, the sketch's word. */
export const BEST_CLIPS_DURATION = 'Duration'
export const BEST_CLIPS_DURATION_TITLE = 'How long each clip should be'
/** The toggle that opens and closes the panel on its Clips tab. */
export const CLIPS_TOGGLE = 'Clips'
export const CLIPS_TOGGLE_TITLE = 'Show or hide the clips Analyse found, beside the picture'

/** The Clips tab with no link in the box and no video of your own chosen. */
export const FOLDOUT_CLIPS_NO_LINK = 'No clips yet. Paste a video link, or Choose your own video, in the URL tile to find its best clips.'
/** The Clips tab with a link that has no words yet (a video with no captions says so instead). */
export const FOLDOUT_CLIPS_NO_WORDS = 'No clips yet. Press Get transcript or Transcribe with Whisper in the URL tile, then Analyse.'
/** The Clips tab with the person's own video, no words yet. */
export const FOLDOUT_CLIPS_NO_FILE_WORDS = 'No clips yet. Press Transcribe with Whisper in the URL tile, then Analyse.'
/** The Clips tab with the link's words, nothing analysed yet. */
export const FOLDOUT_CLIPS_EMPTY = 'No clips yet. Press Analyse in the URL tile, at the end of Best clips’ row.'

/**
 * What the URL tile's Best clips parts read: the tile's source (the link's,
 * or the person's own video's), and whether Analyse can run on it. `link` is
 * true while there IS a source to show Best clips for: a link in the box, or a
 * video of the person's own.
 */
function useBestClipsHere(): {
  link: boolean
  source: ReturnType<typeof urlSourceFor>
  running: boolean
  here: boolean
  refusal: ReturnType<typeof analyseRefusal>
  found: number
} {
  const ingest = useEditor((s) => s.ingest)
  const urlSource = useEditor((s) => s.urlSource)
  const tileFile = useEditor((s) => s.tileFile)
  const project = useEditor((s) => s.project)
  const state = useEditor((s) => s.bestClips)
  const source = urlSourceFor({ urlSource, ingest, tileFile, project })
  return {
    link: parseLink(ingest.url) !== null || source?.file !== undefined,
    source,
    running: state.running !== null,
    here: runningHere(state, source),
    refusal: analyseRefusal(state, source),
    found: shownBestClips(state, source)?.cards.length ?? 0
  }
}

/**
 * Analyse, the LAST thing in Best clips' row of choices (`BestClips`), pushed
 * to the row's end: the choices are made along the row and Analyse acts on
 * them — the user, 2026-11-27: "put the analyse button after all the toggeles
 * like a check listing". (It sat beside Get transcript, as the sketch of that
 * morning drew it, until then.) On screen whenever the box holds a link;
 * greyed until there are words, and while one runs. It downloads nothing,
 * folds every list of the row and opens the panel on Clips. The solid accent fill
 * is an ACTION's; a chosen choice is lit instead (ui/lit.ts).
 */
export function AnalyseButton(): ReactNode {
  const analyse = useEditor((s) => s.analyseBestClips)
  const openFoldout = useEditor((s) => s.openFoldout)
  const foldDownOpen = useEditor((s) => s.foldDownOpen)
  const setFoldDownOpen = useEditor((s) => s.setFoldDownOpen)
  const setPicksText = useEditor((s) => s.setBestClipsPicksText)
  const { link, here, refusal } = useBestClipsHere()
  if (!link) return null
  return (
    <button
      type="button"
      data-best-analyse=""
      onClick={() => {
        // What it finds unfolds beside the picture; the store's Analyse is left as it was. The row's
        // lists fold for good: left open, one would unfold again by itself when the run ends.
        if (foldDownOpen !== null && BEST_CLIPS_ROW_LISTS.includes(foldDownOpen)) setFoldDownOpen(null)
        setPicksText(null)
        openFoldout('clips')
        void analyse()
      }}
      disabled={refusal !== null}
      title={ANALYSE_TITLE}
      className="ml-auto flex items-center gap-1.5 rounded bg-accent-500 px-2.5 py-1 text-[11px] font-medium text-ink-950 transition-colors hover:bg-accent-400 disabled:opacity-40"
    >
      {here && <Loader2 size={12} className="animate-spin" aria-hidden />}
      Analyse
    </button>
  )
}

/**
 * The pointer under Best clips' row of choices: what to press first (for a
 * video with no captions, Transcribe with Whisper), or that Analyse waits for
 * another video's run — so a greyed Analyse always says why, whether the
 * panel is open or not.
 */
export function BestClipsPointer(): ReactNode {
  const { link, source, running, here } = useBestClipsHere()
  const state = useEditor((s) => s.bestClips)
  // Whisper making the words of the link in the box: both presses are greyed, so pointing at them would send the owner nowhere.
  const listening = useEditor((s) => {
    if (s.linkListen === null || s.tileFile) return false
    const boxLink = parseLink(s.ingest.url)
    return boxLink !== null && s.linkListen.linkKey === linkCacheKey(boxLink)
  })
  // The same for the person's own video: its Whisper running, the button greyed.
  const fileListening = useEditor((s) => s.tileFile !== null && Boolean(s.transcribing[s.tileFile.assetId]))
  if (!link) return null
  // Whether the link on screen has words, whatever runs elsewhere.
  const noWords = analyseRefusal({ ...state, running: null }, source) === 'no-transcript'
  const fetching = source?.status === 'meta' || source?.status === 'captions'
  const pointer =
    // The person's own video with no words yet: Transcribe with Whisper makes them.
    source?.file && noWords
      ? fileListening
        ? null
        : BEST_CLIPS_NEEDS_WHISPER
      : // No captions: Transcribe with Whisper makes the words (piece 3); with no AI helper its own pointer says what to install.
        source?.status === 'none' && !listening
        ? BEST_CLIPS_CANNOT_LISTEN
      : noWords && !fetching && !listening
        ? BEST_CLIPS_NEEDS_TRANSCRIPT
        : // Analyse greyed by another link's run: the tile says why, whether the panel is open or not.
          running && !here
          ? BEST_CLIPS_RUNNING_ELSEWHERE
          : null
  if (!pointer) return null
  return (
    <p data-best-pointer="" aria-live="polite" className="mt-1.5 text-[10.5px] leading-snug text-ink-500">
      {pointer}
    </p>
  )
}

/**
 * The Clips toggle: opens and closes the panel on its Clips tab, pressed while
 * it shows (lit then, ui/lit.ts), with the number of clips found. At the end
 * of Best clips' heading row; on screen whenever the box holds a link.
 */
export function ClipsToggle(): ReactNode {
  const foldout = useEditor((s) => s.foldout)
  const toggleFoldout = useEditor((s) => s.toggleFoldout)
  const { link, found } = useBestClipsHere()
  if (!link) return null
  const showing = foldoutShowing(foldout, 'clips')
  const Panel = showing ? PanelLeftClose : PanelLeftOpen
  return (
    <button
      type="button"
      data-best-toggle=""
      aria-pressed={showing}
      onClick={() => toggleFoldout('clips')}
      title={CLIPS_TOGGLE_TITLE}
      className={`ml-auto flex items-center gap-1.5 rounded px-2 py-1 text-[11px] transition-colors ${lit(showing)}`}
    >
      <Panel size={12} aria-hidden />
      {CLIPS_TOGGLE}
      {found > 0 && (
        <span data-best-count="" className="rounded bg-ink-800 px-1 text-[10px] tabular-nums text-ink-200">
          {found}
        </span>
      )}
    </button>
  )
}

/** One chip of Best clips' row: its own `[data-fold-down]` box, laid out as the row's own (`contents`), the chip and, open, its list. */
interface RowChip {
  id: string
  /** The chip's name: "How many", "Duration", "Size", "Captions". */
  name: string
  /** What is chosen, shown after a dot: "3", "1 min", "9:16", "Smart 2". */
  chosen: string
  title: string
  /** The chip's own data attribute, for the tests and the harness. */
  data: `data-${string}`
  open: boolean
  disabled?: boolean
  /**
   * Lit (ui/lit.ts): a value chip always is (a value is always chosen); an
   * on / off chip (Music) only while it is on, so Off reads as not chosen.
   */
  on?: boolean
  fold: (open: boolean) => void
  /** The unfolded list (`foldDownChoices`), drawn only while open. */
  list: () => ReactNode
}

/**
 * A chip and its list in a box of their own. The box is the `[data-fold-down]`
 * root `refocus` looks in (FoldDown.tsx: the FIRST direct-child
 * `button[aria-expanded]` of the nearest root), so each chip gets the
 * keyboard back from its own list; and it is `display: contents`, so the chip
 * stays a member of the row's wrapping flex line. The list is `basis-full
 * order-last`: a line of its own UNDER the row, after Analyse, in the flow —
 * never floating over anything. Called as a function, so a test walking the
 * tree holds its buttons as `BestClips`' own.
 */
function rowChip({ id, name, chosen, title, data, open, disabled, on = true, fold, list }: RowChip): ReactNode {
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <div key={id} data-fold-down={id} data-open={open} onKeyDown={foldDownKeyDown(open, fold)} className="contents">
      <button
        type="button"
        {...{ [data]: '' }}
        aria-expanded={open}
        data-lit={on}
        // Only while the list is in the page: folded, its id names nothing.
        aria-controls={open ? `fold-down-${id}` : undefined}
        title={title}
        disabled={disabled}
        onClick={() => fold(!open)}
        // max-w-full and the value's truncate: a backstop, so a value wider than the column (a long name in a wide script) ends in an ellipsis inside it rather than past it; the whole value is in the title.
        className={`flex min-w-0 max-w-full items-center gap-1 rounded px-2 py-1 text-[11px] transition-colors disabled:opacity-40 ${on ? LIT : UNLIT}`}
      >
        <span className="shrink-0">{name}</span>
        <span aria-hidden>·</span>
        <span className="min-w-0 truncate">{chosen}</span>
        <Chevron size={11} className="shrink-0" aria-hidden />
      </button>
      {open && list()}
    </div>
  )
}

/** The count list's value for Custom (the list's choices are the numbers and this). */
const CUSTOM = 'custom'

/** The music list's values: Off, the song chosen, and the dialog. */
type MusicListValue = 'off' | 'song' | 'choose'

/**
 * Custom's three controls, on the captions list's own line, under its four
 * choices (sheet 30: font, size, placement): each starts as the project's
 * caption style has it, and only what the owner changes is kept
 * (`setBestClipsCaptionCustom`); Clip it's step 4 writes those into the
 * caption overrides (captionChoice.ts).
 *
 * - Font: a native select over the families the OUTPUT strip's font picker
 *   lists (the catalog's, `fontFamilies`), the style's own first when the
 *   catalog does not hold it. Native, so its open list is the system's own
 *   and covers nothing on the page; no face is loaded here (the preview
 *   loads the caption's face once it draws it).
 * - Size: "-" and "+" either side of the per cent, in the OUTPUT strip's
 *   Size step and range (`CAPTION_SIZE_PERCENT`), each greyed at its end.
 * - Place: Top, Middle, Bottom, the chosen one lit (ui/lit.ts).
 *
 * Each control is a group that does not break, and the three wrap as whole
 * groups: at the 240 px column, Font on one line, Size on the next, Place on
 * a third. A component of its own, drawn only while Custom is chosen and the
 * list open, so the catalog is read only then.
 */
function CaptionsCustom(): ReactNode {
  const custom = useEditor((s) => s.bestClipsCaptions.custom)
  const setCustom = useEditor((s) => s.setBestClipsCaptionCustom)
  const styleId = useEditor((s) => s.project.captions.styleId)
  const overrides = useEditor((s) => s.project.captions.overrides)
  const catalog = useCatalog((s) => s.catalog)
  const style = resolveStyle(styleId, overrides as StyleOverrides | undefined)
  const family = custom.fontFamily ?? style.fontFamily
  const listed = fontFamilies(catalog).map((entry) => (entry.meta as { family: string }).family)
  const families = [...new Set([family, style.fontFamily, ...listed])]
  const percent = sizePercentOf(custom.fontSize ?? style.fontSize)
  const place = custom.position ?? style.position
  // `from` is the button pressed. Landing on an end greys it, and a greyed button drops the keyboard to the page,
  // where Escape no longer reaches the list's box: so the keyboard moves to the other button first.
  const step = (by: number, from: unknown): void => {
    const next = Math.min(CAPTION_SIZE_PERCENT.max, Math.max(CAPTION_SIZE_PERCENT.min, percent + by))
    if (next === percent) return
    // Back at the style's own size is unset again: only what the owner changed is kept (else '+' then '-' writes 86 pt for Pop's 84).
    setCustom({ fontSize: next === sizePercentOf(style.fontSize) ? null : fontSizeOfPercent(next) })
    if (next === CAPTION_SIZE_PERCENT.min || next === CAPTION_SIZE_PERCENT.max) {
      const other = next === CAPTION_SIZE_PERCENT.min ? '[data-best-captions-larger]' : '[data-best-captions-smaller]'
      const group = (from as { parentElement?: { querySelector?: (q: string) => { focus?: () => void } | null } | null } | null)?.parentElement
      group?.querySelector?.(other)?.focus?.()
    }
  }
  const label = 'text-[10.5px] text-ink-400'
  const small = 'flex h-5 w-5 items-center justify-center rounded bg-ink-850 text-ink-300 hover:text-ink-100 disabled:opacity-40'
  return (
    <span data-best-captions-custom="" className="mt-0.5 flex basis-full flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex items-center gap-1.5">
        <label htmlFor="best-captions-font" className={label}>
          {CAPTIONS_FONT}
        </label>
        <select
          id="best-captions-font"
          data-best-captions-font=""
          value={family}
          title={CAPTIONS_FONT_TITLE}
          onChange={(event) => setCustom({ fontFamily: event.target.value === style.fontFamily ? null : event.target.value })}
          // Escape is the list's (it folds); every other key stays here, out of the window's own shortcuts.
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation()
          }}
          className="w-36 min-w-0 rounded border border-ink-750 bg-ink-950 px-1 py-0.5 text-[11px] text-ink-200 outline-none focus:border-accent-500"
        >
          {families.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </span>
      <span className="flex items-center gap-1">
        <span className={label}>{CAPTIONS_SIZE}</span>
        <button type="button" data-best-captions-smaller="" aria-label={CAPTIONS_SMALLER} title={CAPTIONS_SMALLER_TITLE} disabled={percent <= CAPTION_SIZE_PERCENT.min} onClick={(event) => step(-CAPTION_SIZE_PERCENT.step, event.currentTarget)} className={small}>
          <Minus size={11} aria-hidden />
        </button>
        <span data-best-captions-size="" aria-live="polite" className="w-8 text-center text-[11px] tabular-nums text-ink-200">
          {`${percent}%`}
        </span>
        <button type="button" data-best-captions-larger="" aria-label={CAPTIONS_LARGER} title={CAPTIONS_LARGER_TITLE} disabled={percent >= CAPTION_SIZE_PERCENT.max} onClick={(event) => step(CAPTION_SIZE_PERCENT.step, event.currentTarget)} className={small}>
          <Plus size={11} aria-hidden />
        </button>
      </span>
      <span role="group" aria-labelledby="best-captions-place" className="flex items-center gap-1">
        <span id="best-captions-place" className={label}>
          {CAPTIONS_PLACE}
        </span>
        {CAPTION_POSITIONS.map((position) => (
          <button
            key={position}
            type="button"
            data-best-captions-place={position}
            aria-pressed={place === position}
            onClick={() => setCustom({ position })}
            className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${lit(place === position)}`}
          >
            {CAPTION_PLACE_LABEL[position]}
          </button>
        ))}
      </span>
    </span>
  )
}

/**
 * Under the captions choice, on the list's line: the one line when the look
 * chosen draws a font that comes with the asset library and is not here
 * (LibraryFontLine; the families as Clip it's step 4 would write the choice,
 * captions/libraryFonts.ts `choiceFamilies`).
 */
export function CaptionsFontLine(): ReactNode {
  const choice = useEditor((s) => s.bestClipsCaptions)
  const captions = useEditor((s) => s.project.captions)
  return <LibraryFontLine families={choiceFamilies(captions, choice)} className="mt-0.5 basis-full text-[10px] leading-snug text-ink-600" />
}

/**
 * Best clips in the URL tile: its heading with the Clips toggle at the row's
 * end, then ONE row of choices that wraps, read left to right like a check
 * list and ending in Analyse, then the pointer line. The cards are
 * `BestClipsCards`, beside the picture.
 *
 * The user, 2026-11-27 (after the layout landed with Analyse above these
 * choices, as that morning's sketch drew it): "it goes like a row of
 * selection and in the end anallyse … in the same row our next toggles will
 * add to right ( captions ; smart1,2 , graphics toggle on/ off , bgm,
 * transcions with sync, broll coming soon... ) so put the analyse button
 * after all the toggeles like a check listing kind of so every toggele
 * selected get highlight".
 *
 * So the row is: **How many** (1, 2, 3, 4 or Custom, a typed 1 to 10; three
 * at first), **Duration** (1 to 4 min), **Size** (16:9, 9:16, 1:1, 9:16 at
 * first; what Clip it makes of a card, `cardClipPlan`) and **Captions** (One
 * look at first, Smart 2, Smart 3, or Custom with its font, size and place:
 * how step 4 turns the captions on, captionChoice.ts), **Music** (Off, or
 * a song of yours that Clip it lays under the clips it places: music.ts) and
 * **Transitions** (Off or On: a short blend at each join of your own
 * video's clips, transitions.ts; greyed for a link), each a chip that says
 * what is chosen and is its fold-down list's button — the clip maker's later
 * choices go HERE, before Analyse — and **Analyse** last, at the row's end.
 * A value chip always has a value, so it is always lit (ui/lit.ts); an on /
 * off chip (Music, Transitions) is lit only while on, so "Music · Off" reads
 * as not chosen. Analyse is the one solid button. One list open at a time
 * (the store's `foldDownOpen`); How many and Duration are greyed and folded
 * while Analyse runs (a count or a length changed mid-run would drop its
 * answer without a word); Size, Captions, Music and Transitions are read at
 * Clip it, so they stay live.
 *
 * At the 240 px column the row wraps to four to six lines (reckoned from the
 * classes, not measured): How many; Duration and Size; Captions, with "Music
 * · Off" beside it at One look; then Music (with a song) or Transitions, and
 * Analyse last, on a line of its own when it does not fit beside them (as
 * with the spinner while it runs).
 *
 * Each chip is in a `[data-fold-down]` box of its own (`rowChip`); the row
 * itself is not a fold-down root, and no bare `button[aria-expanded]` is its
 * direct child.
 */
export function BestClips(): ReactNode {
  const state = useEditor((s) => s.bestClips)
  const setLength = useEditor((s) => s.setBestClipsLength)
  const setPicks = useEditor((s) => s.setBestClipsPicks)
  const picksText = useEditor((s) => s.bestClipsPicksText)
  const setPicksText = useEditor((s) => s.setBestClipsPicksText)
  const size = useEditor((s) => s.bestClipsSize)
  const setSize = useEditor((s) => s.setBestClipsSize)
  const captionChoice = useEditor((s) => s.bestClipsCaptions.choice)
  const setCaptionChoice = useEditor((s) => s.setBestClipsCaptionChoice)
  const music = useEditor((s) => s.bestClipsMusic)
  const musicRefused = useEditor((s) => s.bestClipsMusicRefused)
  const chooseSong = useEditor((s) => s.chooseBestClipsSong)
  const setMusicOn = useEditor((s) => s.setBestClipsMusicOn)
  const clearMusicRefused = useEditor((s) => s.clearBestClipsMusicRefused)
  const foldDownOpen = useEditor((s) => s.foldDownOpen)
  const setFoldDownOpen = useEditor((s) => s.setFoldDownOpen)
  const transitions = useEditor((s) => s.bestClipsTransitions)
  const setTransitions = useEditor((s) => s.setBestClipsTransitions)
  const { link, running, source } = useBestClipsHere()

  // On screen whenever the box holds a link; its words are the link's own, or none yet.
  if (!link) return null

  // Size, Captions, Music and Transitions are read at Clip it, not by Analyse: their lists stay open while it runs.
  const isOpen = (id: string): boolean => foldDownOpen === id && !(running && !LIVE_IN_A_RUN.includes(id))
  const folder =
    (id: string) =>
    (next: boolean): void => {
      setFoldDownOpen(next ? id : null)
      // A half-typed count goes with its list.
      if (picksText !== null) setPicksText(null)
    }

  /* How many: the listed counts, then Custom with its box once chosen (or while the count is not a listed one). */
  const customShown = picksText !== null || !PICKS_LISTED.includes(state.picks)
  const counts: { value: number | typeof CUSTOM; label: string }[] = [
    ...PICKS_LISTED.map((n) => ({ value: n, label: String(n) })),
    { value: CUSTOM, label: BEST_CLIPS_CUSTOM }
  ]
  const typed = picksText ?? String(state.picks)
  const refused = picksText !== null && picksText.trim() !== '' && parsePicks(picksText) === null
  const commit = (): boolean => {
    // The store's draft as it is NOW, not this render's: Escape clears it, and the blur that follows (the
    // keyboard going back to the chip) must then find nothing to take.
    const draft = useEditor.getState().bestClipsPicksText
    if (draft === null) return true
    const n = parsePicks(draft)
    if (n === null) return draft.trim() === '' ? (setPicksText(null), true) : false
    setPicks(n)
    setPicksText(null)
    return true
  }
  const customBox = customShown ? (
    <span className="flex basis-full flex-wrap items-center gap-1.5">
      <input
        data-best-custom=""
        value={typed}
        onChange={(event) => setPicksText(event.target.value)}
        onFocus={() => {
          if (picksText === null) setPicksText(String(state.picks))
        }}
        onBlur={() => void commit()}
        onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
          // Escape throws the typed count away (as MarkField's does) and is then the list's: it folds, and the
          // keyboard goes back to the chip. The draft goes FIRST: that move blurs the box, and the blur commits.
          if (event.key === 'Escape') {
            setPicksText(null)
            return
          }
          // Every other key stays here, out of the window's own shortcuts.
          event.stopPropagation()
          if (event.key === 'Enter' && commit()) {
            refocus(event)
            setFoldDownOpen(null)
          }
        }}
        spellCheck={false}
        inputMode="numeric"
        title={BEST_CLIPS_CUSTOM_TITLE}
        aria-label={BEST_CLIPS_CUSTOM_LABEL}
        aria-invalid={refused}
        className={`w-12 rounded border bg-ink-950 px-1.5 py-0.5 text-center text-[11px] tabular-nums outline-none ${
          refused ? 'border-amber-500/70 text-amber-800' : 'border-ink-750 text-ink-200 focus:border-accent-500'
        }`}
      />
      {refused && (
        <span data-best-custom-range="" role="alert" className="text-[10.5px] leading-snug text-amber-800">
          {BEST_CLIPS_CUSTOM_RANGE}
        </span>
      )}
    </span>
  ) : null

  const lengths = BEST_CLIPS_LENGTHS.map((length) => ({ value: length.ms, label: length.label }))
  const sizes = (Object.keys(ASPECTS) as AspectKey[]).map((key) => ({ value: key, label: key }))
  const captionChoices = CARD_CAPTION_CHOICES.map((choice) => ({ value: choice, label: CAPTION_CHOICE_LABEL[choice], title: CAPTION_CHOICE_TITLE[choice] }))
  const listAt = 'order-last basis-full'
  /* Music: Off, Choose a song… (the dialog; the list stays open), and the last song chosen, so Off and back is one press. */
  const musicChoices: { value: MusicListValue; label: string; title: string }[] = [
    { value: 'off', label: BEST_CLIPS_MUSIC_OFF, title: BEST_CLIPS_MUSIC_OFF_TITLE },
    { value: 'choose', label: BEST_CLIPS_CHOOSE_SONG, title: BEST_CLIPS_CHOOSE_SONG_TITLE },
    ...(music.known ? [{ value: 'song' as const, label: chipName(music.known.name), title: music.known.name }] : [])
  ]
  const foldMusic = (next: boolean): void => {
    folder(BEST_CLIPS_MUSIC_LIST)(next)
    clearMusicRefused()
  }
  /* Transitions: live only for the owner's own video; a link's reads Off, greyed, whatever is set. */
  const ownVideo = source?.file !== undefined
  const transitionsOn = ownVideo && transitions
  const transitionChoices: { value: 'off' | 'on'; label: string; title: string }[] = [
    { value: 'off', label: BEST_CLIPS_TRANSITIONS_OFF, title: BEST_CLIPS_TRANSITIONS_OFF_TITLE },
    { value: 'on', label: BEST_CLIPS_TRANSITIONS_ON, title: BEST_CLIPS_TRANSITIONS_ON_TITLE }
  ]

  return (
    <section data-best-clips="" className="mt-3 border-t border-ink-850 pt-2.5">
      <div className="flex flex-wrap items-center gap-1">
        <h3 className="flex items-center gap-1.5 text-[11.5px] text-ink-200">
          <Sparkles size={12} className="text-accent-400" aria-hidden />
          Best clips
        </h3>
        <ClipsToggle />
      </div>

      <div data-best-row="" className="mt-2 flex flex-wrap items-center gap-1.5">
        {rowChip({
          id: BEST_CLIPS_COUNT_LIST,
          name: BEST_CLIPS_HOW_MANY,
          chosen: String(state.picks),
          title: BEST_CLIPS_HOW_MANY_TITLE,
          data: 'data-best-how-many',
          open: isOpen(BEST_CLIPS_COUNT_LIST),
          disabled: running,
          fold: folder(BEST_CLIPS_COUNT_LIST),
          list: () =>
            foldDownChoices<number | typeof CUSTOM>({
              id: BEST_CLIPS_COUNT_LIST,
              label: BEST_CLIPS_HOW_MANY,
              value: customShown ? CUSTOM : state.picks,
              choices: counts,
              onOpenChange: folder(BEST_CLIPS_COUNT_LIST),
              onChoose: (value) => {
                if (value === CUSTOM) {
                  if (picksText === null) setPicksText(String(state.picks))
                  return
                }
                setPicks(value)
              },
              keepOpen: (value) => value === CUSTOM,
              choiceData: 'data-best-picks',
              className: listAt,
              after: customBox
            })
        })}

        {rowChip({
          id: BEST_CLIPS_LENGTH_LIST,
          name: BEST_CLIPS_DURATION,
          chosen: lengths.find((length) => length.value === state.targetMs)?.label ?? '',
          title: BEST_CLIPS_DURATION_TITLE,
          data: 'data-best-duration',
          open: isOpen(BEST_CLIPS_LENGTH_LIST),
          disabled: running,
          fold: folder(BEST_CLIPS_LENGTH_LIST),
          list: () =>
            foldDownChoices({
              id: BEST_CLIPS_LENGTH_LIST,
              label: BEST_CLIPS_DURATION,
              value: state.targetMs,
              choices: lengths,
              onOpenChange: folder(BEST_CLIPS_LENGTH_LIST),
              onChoose: setLength,
              choiceData: 'data-best-length',
              className: listAt
            })
        })}

        {/* §7.5 step 0's size, chosen before Analyse as well: a card's clip is made this shape; an edit's shape is never changed without asking. */}
        {rowChip({
          id: BEST_CLIPS_SIZE_LIST,
          name: BEST_CLIPS_SIZE,
          chosen: size,
          title: BEST_CLIPS_SIZE_TITLE,
          data: 'data-best-size-chip',
          open: isOpen(BEST_CLIPS_SIZE_LIST),
          fold: folder(BEST_CLIPS_SIZE_LIST),
          list: () =>
            foldDownChoices<AspectKey>({
              id: BEST_CLIPS_SIZE_LIST,
              label: BEST_CLIPS_SIZE,
              value: size,
              choices: sizes,
              onOpenChange: folder(BEST_CLIPS_SIZE_LIST),
              onChoose: setSize,
              choiceData: 'data-best-size',
              className: listAt
            })
        })}

        {/*
          The clip maker's lane 3: how the captions look when Clip it turns them on (captionChoice.ts). A value chip,
          always lit; read at Clip it, so it stays live while Analyse runs. Custom keeps the list open and shows its
          three controls on the list's line.
        */}
        {rowChip({
          id: BEST_CLIPS_CAPTIONS_LIST,
          name: BEST_CLIPS_CAPTIONS,
          chosen: CAPTION_CHOICE_LABEL[captionChoice],
          title: BEST_CLIPS_CAPTIONS_TITLE,
          data: 'data-best-captions-chip',
          open: isOpen(BEST_CLIPS_CAPTIONS_LIST),
          fold: folder(BEST_CLIPS_CAPTIONS_LIST),
          list: () =>
            foldDownChoices<CardCaptionChoice>({
              id: BEST_CLIPS_CAPTIONS_LIST,
              label: BEST_CLIPS_CAPTIONS,
              value: captionChoice,
              choices: captionChoices,
              onOpenChange: folder(BEST_CLIPS_CAPTIONS_LIST),
              onChoose: setCaptionChoice,
              keepOpen: (value) => value === 'custom',
              choiceData: 'data-best-captions',
              className: listAt,
              after: (
                <>
                  {captionChoice === 'custom' ? <CaptionsCustom /> : null}
                  <CaptionsFontLine />
                </>
              )
            })
        })}

        {/*
          The clip maker's lane 4: a song of the owner's under what Clip it places (music.ts). An on / off chip: lit only
          with a song chosen. Read at Clip it, so it stays live while Analyse runs. The song's name is cut in the middle
          to keep the chip inside the 240 px column; its whole name is in the tooltip.
        */}
        {rowChip({
          id: BEST_CLIPS_MUSIC_LIST,
          name: BEST_CLIPS_MUSIC,
          chosen: music.song ? chipName(music.song.name) : BEST_CLIPS_MUSIC_OFF,
          title: music.song ? `${BEST_CLIPS_MUSIC_TITLE}: ${music.song.name}` : BEST_CLIPS_MUSIC_TITLE,
          data: 'data-best-music-chip',
          open: isOpen(BEST_CLIPS_MUSIC_LIST),
          on: music.song !== null,
          fold: foldMusic,
          list: () =>
            foldDownChoices<MusicListValue>({
              id: BEST_CLIPS_MUSIC_LIST,
              label: BEST_CLIPS_MUSIC,
              value: music.song ? 'song' : 'off',
              choices: musicChoices,
              onOpenChange: foldMusic,
              onChoose: (value) => {
                if (value === 'choose') void chooseSong()
                else setMusicOn(value === 'song')
              },
              keepOpen: (value) => value === 'choose',
              choiceData: 'data-best-music',
              className: listAt,
              after: musicRefused ? (
                <span data-best-music-refused="" role="alert" className="basis-full text-[10.5px] leading-snug text-amber-800">
                  {BEST_CLIPS_MUSIC_REFUSED}
                </span>
              ) : null
            })
        })}

        {/*
          The clip maker's lane 4, piece 2: a blend at each join of the owner's own clips (transitions.ts). An on / off
          chip, lit only while On; greyed, folded and reading Off for a link. Read at Clip it, so it stays live while
          Analyse runs.
        */}
        {rowChip({
          id: BEST_CLIPS_TRANSITIONS_LIST,
          name: BEST_CLIPS_TRANSITIONS,
          chosen: transitionsOn ? BEST_CLIPS_TRANSITIONS_ON : BEST_CLIPS_TRANSITIONS_OFF,
          title: ownVideo ? BEST_CLIPS_TRANSITIONS_TITLE : BEST_CLIPS_TRANSITIONS_LINK_TITLE,
          data: 'data-best-transitions-chip',
          open: ownVideo && isOpen(BEST_CLIPS_TRANSITIONS_LIST),
          disabled: !ownVideo,
          on: transitionsOn,
          fold: folder(BEST_CLIPS_TRANSITIONS_LIST),
          list: () =>
            foldDownChoices<'off' | 'on'>({
              id: BEST_CLIPS_TRANSITIONS_LIST,
              label: BEST_CLIPS_TRANSITIONS,
              value: transitions ? 'on' : 'off',
              choices: transitionChoices,
              onOpenChange: folder(BEST_CLIPS_TRANSITIONS_LIST),
              onChoose: (value) => setTransitions(value === 'on'),
              choiceData: 'data-best-transitions',
              className: listAt
            })
        })}

        {/* The clip maker's later choices go here, before Analyse. */}

        <AnalyseButton />
      </div>

      <BestClipsPointer />
    </section>
  )
}

/**
 * The fold-out's Clips tab: the running line, the cards and the notes under
 * them, or one line saying what to press first.
 */
export function BestClipsCards(): ReactNode {
  const ingest = useEditor((s) => s.ingest)
  const urlSource = useEditor((s) => s.urlSource)
  const tileFile = useEditor((s) => s.tileFile)
  const project = useEditor((s) => s.project)
  const state = useEditor((s) => s.bestClips)
  const question = useEditor((s) => s.bestClipsQuestion)
  const clipped = useEditor((s) => s.bestClipsClipped)
  const clipItFromCard = useEditor((s) => s.clipItFromCard)
  const answer = useEditor((s) => s.answerBestClipsQuestion)
  const dirty = useEditor((s) => s.dirty)
  const projectPath = useEditor((s) => s.projectPath)
  const settings = useEditor((s) => s.project.settings)
  const clips = useEditor((s) => s.project.clips)
  const projectId = useEditor((s) => s.project.id ?? null)
  const size = useEditor((s) => s.bestClipsSize)
  const stopBestClips = useEditor((s) => s.stopBestClips)

  const typed = urlSourceFor({ urlSource, ingest, tileFile, project })
  const file = typed?.file !== undefined
  // A source to show cards for: a link in the box, or the person's own video.
  const link = file || parseLink(ingest.url) !== null
  const source = link ? typed : null
  const running = state.running !== null
  const here = runningHere(state, source)
  const result = shownBestClips(state, source)
  // A question asked over other words (they changed since) is open on no card and blocks none.
  const live = questionLive(question, source)
  const noWords = analyseRefusal({ ...state, running: null }, source) === 'no-transcript'
  // Nothing to show and nothing running: one line saying what to press.
  const empty =
    running || result
      ? null
      : !link
        ? FOLDOUT_CLIPS_NO_LINK
        : file && noWords
          ? FOLDOUT_CLIPS_NO_FILE_WORDS
          : source?.status === 'none'
            ? BEST_CLIPS_CANNOT_LISTEN
            : noWords
              ? FOLDOUT_CLIPS_NO_WORDS
              : FOLDOUT_CLIPS_EMPTY

  return (
    <div data-best-clips-tab="" className="space-y-2">
      {running && (
        // Its Stop, here or for another video (Round 6, item 10): the cards land from the talk's own signals.
        <div className="flex items-center gap-2">
          <p data-best-running={here ? 'here' : 'elsewhere'} aria-live="polite" className="min-w-0 flex-1 text-[10.5px] text-ink-500">
            {here ? BEST_CLIPS_RUNNING : BEST_CLIPS_RUNNING_ELSEWHERE}
          </p>
          <button
            type="button"
            data-best-stop=""
            onClick={() => stopBestClips()}
            title={STOP_WAITING}
            aria-label={STOP_WAITING}
            className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          >
            <X size={10} />
          </button>
        </div>
      )}
      {empty && (
        <p data-best-empty="" className="text-[11px] leading-snug text-ink-500">
          {empty}
        </p>
      )}

      {result && (
        <div aria-live="polite" className="space-y-2">
          {result.cards.length > 0 && source && (
            // One card to a row in a narrow panel, more in a wide one; a card is never under 15rem, or the panel's width if less.
            <ul data-best-cards="" className="grid items-start gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(min(15rem,100%),1fr))]">
              {result.cards.map((card) => {
                const key = cardKey(source.linkKey, card)
                return (
                  <Card
                    key={card.windowId}
                    card={card}
                    foot={{
                      record: clipped[key],
                      clips,
                      asking: live && question.key === key,
                      // A file's card downloads nothing: a download being asked for does not hold it.
                      blocked: live || (!file && ingest.busy),
                      busy: !file && ingest.busy,
                      unsaved: unsavedWork({ dirty, projectPath }),
                      pendingHere: cardDownloadsIn(clipped, projectId) > 0,
                      follows: narrowerThanLandscape(settings),
                      size,
                      file,
                      clipIt: () => void clipItFromCard(card),
                      answer: (choice) => void answer(choice)
                    }}
                  />
                )
              })}
            </ul>
          )}
          {result.note && (
            <p data-best-note="" className="text-[10.5px] leading-snug text-ink-400">
              {result.note}
            </p>
          )}
          {result.modelNote && (
            <p data-best-model-note="" className="text-[10px] leading-snug text-ink-500">
              {result.modelNote}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
