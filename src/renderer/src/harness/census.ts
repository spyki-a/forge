import rowsText from '../../../../tests/fixtures/ui-census.json?raw'
import { PLAIN_EXPORT_FAILED, plainError } from '@shared/errorText'
import { KEY_FOR_ANOTHER_ADDRESS, KEY_NEEDS_HTTPS, KEY_NOT_SENT_ON } from '@shared/director/keyBinding'
import type { CompletionRequest, CompletionResult, LlmStatus, PublicDirectorConfig } from '@shared/director/provider'
import { DEFAULT_KEY } from '@shared/render/chromaKey'
import { LOOK_STRENGTH } from '@shared/render/looks'
import { defaultMask } from '@shared/render/mask'
import { GLOW, SHADOW, type ClipShadow } from '@shared/render/shadow'
import { DRAG_MIME } from '@shared/dragPayload'
import { transitionsFromMasks } from '@shared/transitions/registry'
import { APP_PROPS_FOLDER, APP_PROP_FILES, groupedProps, type CatalogEntry } from '@shared/assets/catalog'
import { BUILT_IN_MANIFEST, PACK_REFRESH_LABEL, type PackListing } from '@shared/assets/pack'
import { SUBJECT_MODEL_LABEL, SUBJECT_MODEL_NOT_DOWNLOADED } from '@shared/subjectModel'
import { isPropSound, type CardGradient, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Job } from '@shared/types'
import { REEL_RULE } from '@shared/automation/reel'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { GRID_RULE } from '@shared/automation/grid'
import { STRIP_RULE } from '@shared/automation/strips'
import { FILMSTRIP_RULE } from '@shared/automation/filmstrip'
import { PROP_RULE } from '@shared/automation/apply'
import { SANDWICH_RULE } from '@shared/automation/sandwich'
import { SPINE_RULE } from '@shared/director/apply'
import { TRAY_MIN, TRAY_RAIL } from '@shared/curveTray'
import { FOLDOUT_MIN, FOLDOUT_START, type FoldoutTab } from '@shared/foldout'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { runFromRows } from '@shared/ingest/wordRun'
import { cardKey, musicBeatLine, musicStepLine, newCardRecord, STEP_TEXT, transitionsStepLine, withStep, type CardStepState } from '@shared/bestclips/cardClip'
import type { TransitionOutcome } from '@shared/bestclips/transitions'
import { MUSIC_OFF, type MusicOutcome, type MusicSong } from '@shared/bestclips/music'
import { clipSourceWindow, clipWords } from '@shared/edit/clipIt'
import { withClipRamp } from '@shared/render/speed'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { withSound, type Timing } from '@shared/posters/sounds'
import { DIRECT_STAGE_MORE_ROOM, urlSourceFor, useEditor, type LinkClipJob, type ShelfToolId, type UrlSourceStatus } from '../store'
import { unplayableKey } from '../previewPlayable'
import { MODEL_NO_ROOM_NOTE, MODEL_STOPPED_NOTE } from '@shared/bestclips/run'
import { FROM_WORDS_LISTED_NOTE } from '@shared/director/fromWords'
import { BEATS_NEED_HELPER_NOTE, BEATS_UNREAD_NOTE, NO_BEATS_NOTE } from '@shared/director/run'
import { BRAND_SCRIPT_NOTE, REPEATED_HEADLINE_NOTE } from '@shared/director/validate2'
import { CTA_REPLACED_NOTE } from '@shared/director/compose'
import { LIBRARY_GRAPHIC_RULE } from '@shared/graphics/apply'
import { ON_SCREEN_REASON } from '@shared/graphics/budget'
import { LIBRARY_GRAPHICS } from '@shared/graphics/library'
import { captionRoute } from '@shared/graphics/fromTimeline'
import { HARNESS_HELPER_PACK, HARNESS_LINKS, harnessBeats, harnessContact, harnessHelper, harnessHelperStatus, harnessLookFile, harnessPad, harnessPeople, type harnessFiles, type harnessReport, type harnessUpdate } from './bridge'
import { DOWNLOAD_PAGE, type UpdateCheck } from '@shared/update'
import { REPORT_COPY, REPORT_EMAIL_MAX, REPORT_MESSAGE_MAX } from '@shared/report'
import { LOOKS_SETTING, LOOK_KIND, LOOK_SCHEMA, SAVED_LOOKS_MAX, lookFromProject, serializeLook } from '@shared/look'
import { harnessSubjectTrack } from './reframeStub'
import { harnessCutouts } from './cutoutsStub'
import { endReel, setReel, type ReelFace } from './reelStates'
import { FINDER, setTalk, talkFilm, type TalkFace } from './talkStates'
import type { PersonFinderState } from '../personFinder'
import type { Gets } from '@shared/posters/types'
import { FIRST_LOOK } from '@shared/edit/print'
import { PHONE_STATES, type PhoneStateName } from './phoneStates'
import { INDIC_CLUSTERS } from './graphicCheck'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { harnessDropsTranscript, harnessGraphicsRun, type HarnessWordSource } from './graphicsStub'
import { stubComplete, STUB_READY } from './bestClipsStub'
import { catalogFamilies, useCatalog } from '../catalog'
import { usePacks } from '../packs'
import { usePad, type PadSection } from '../notepad'
import { emptyPad, localMinute, type Pad, type PadProblem } from '@shared/notepad'
import { addDays } from '@shared/month'
import { SHELF_TOOLS } from '../components/shelf/tools'
import { EMPTY_DRAWER_LINE, noMatchesLine, SFX_PLAY_TITLE, SFX_STOP_TITLE } from '../components/Library'
import type { SettingsPageId } from '@shared/settingsPages'
import type { SidecarStatus } from '@shared/sidecar/status'
import { HELPER_JOB_INPUT, HELPER_PRESET, INSTALL_STAGES, downloadingText } from '@shared/sidecar/install'
import { packBytes } from '@shared/sidecar/pack'
import { SPEECH_MODEL_HOST, SPEECH_MODEL_LABEL, SPEECH_MODEL_NAMES, speechModelPin, type SpeechModelName, type SpeechModelStatus } from '@shared/asr/speechModel'

/**
 * The UI census: is every control still on screen, in its own place?
 *
 * docs/WINDOW.md rebuilds the whole window over thirteen steps, and the rule it
 * is written against is WHERE-THINGS-ARE's: a feature that exists but cannot be
 * found is the same as one that does not exist. A test can say a component
 * still RENDERS a label; only the running page can say the label is somewhere a
 * person can get to. So each row of tests/fixtures/ui-census.json names a label,
 * the place it lives (`home`) and the state it needs (`needs`), and this walks
 * them: for every `needs` it starts from a fresh project, builds that state
 * through the store — never through the panels, which are the thing under
 * examination — opens the home, and counts.
 *
 * COUNTS, inside the home, and the count has to come out exact. The first
 * version searched `document.body.innerText` for a substring, and a verifier
 * hid some fifty controls one at a time without it noticing: "Key" was found
 * in "Keyframes", Director's "Direct" in "Director", the strip "Diagonal" in
 * the grid's "Diagonal sweep", a Props "Off" in the Inspector's Loudness Off,
 * the clip menu's "Cut" in the Inspector the right-click had just filled. So:
 *
 * - A row is looked for only inside its home's own elements (`homeRoots`), and
 *   an overlay's only inside the overlay that opened.
 * - A text row matches a rendered TEXT NODE whose whole text is the label —
 *   the source spelling, so CSS upper-case does not matter — and an attribute
 *   row an attribute whose whole value is. A row marked `part` (the static
 *   half of "3 words", "Get · 81 MB") may sit inside a longer text, but only
 *   at word boundaries.
 * - What is counted is how many carriers the row's state ADDS to the home over
 *   a fresh, empty project — and that must equal the controls the row stands
 *   for (`count`, default 1). Fewer is a missing control. More is reported too,
 *   as ambiguous: something else carries the label, so this control could go
 *   and the count would not notice.
 *
 * `(await __forgeCensus()).missing` is the rows that did not come out exact,
 * and an empty list has to be earned: a scenario that cannot be built THROWS,
 * with the reason, and so does a layout the home finders do not recognise,
 * because a census that cannot see the screen must not report a clean one.
 * Rows the harness cannot show at all carry `harnessOnly: false` and are
 * counted in `skipped`, never in `checked`; tests/uiCensus.test.ts pins those
 * to their file instead.
 *
 * Run it in the FRONTED tab. The bridge's synthetic video is recorded with
 * requestAnimationFrame, which a background tab never runs — so the media
 * import hangs there, and this says so instead of waiting forever.
 *
 * Not rowed, because they have no stable text to count (WINDOW.md §3): the
 * project path and unsaved dot; toasts (their words are the event's); the
 * panel dividers; Escape, the keyboard map and the menu router (no UI); a pool
 * tile's thumbnail, name and duration (its tooltip is rowed); a font tile
 * (its sample appears only once a font file loads, which the harness cannot
 * serve, and its title is the family's name); the Library's scroll sentinel
 * and PackList's progress bar; a transcript segment (timecode and spoken
 * words) and an editable word (its tooltip is rowed); MusicRange's name and
 * seconds (its handles are rowed); dropping onto the picture, and the reframe
 * rectangle; the waveform, tone-curve and keyframe-graph canvases and the
 * Waveform clip header (name, timecodes); the Trimmer dock's name in its
 * header (its tooltip's words are rowed; the name is the clip's, data, not
 * the interface's); on the timeline the ruler, clip
 * bodies, trim handles and ClipWaveform; and the app-shell loads (§3.20).
 */

/* ---------------------------------------------------------------- rows */

const MATCHES = ['text', 'title', 'aria-label', 'placeholder'] as const
type Match = (typeof MATCHES)[number]

/**
 * The Shelf's tools (step 9), each a home: the panel its tile opens, found as
 * the open tool's `data-shelf-panel` — never the strip over it (the header
 * until step 11), whose tiles name every tool in words some panels also use
 * ("Grid split", "Director"). `openHome` opens
 * it through the store, from the home grid. The step-8 homes they replace:
 * `source` (the Upload / YouTube / Narration row), and the left panel's tabs
 * `media`, `library`, `transcript` and `create`.
 *
 * A home's name is letters only (the fixture's rule, tests/uiCensus.test.ts),
 * so a tool's home is its id's words run together, less any word that starts
 * with a digit: `beat-sync` is `beatsync`, `props-3d` is `props`.
 *
 * DERIVED from the registry, never written out. The table was hand-written
 * once, and a verifier swapped two of its pairs — director with beat-sync,
 * text with grade — and every test passed: each home was still there, only
 * opening the wrong tool. Between the eight automation tiles, which all
 * opened the same panel until step 10 split it, nothing on screen would have
 * said so either; now each opens its own (components/tools/), and a row filed
 * under the wrong one is missing. tests/renderer/censusHomes.test.ts holds the rule.
 */
type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
type HomeWord<Word extends string> = Word extends `${Digit}${string}` ? '' : Word
/** The same rule as `toolHomeOf`, for the compiler: `'props-3d'` gives `'props'`. */
type ToolHomeOf<Id extends string> = Id extends `${infer Word}-${infer Rest}`
  ? `${HomeWord<Word>}${ToolHomeOf<Rest>}`
  : HomeWord<Id>
type ToolHome = ToolHomeOf<ShelfToolId>

/** A tool's home: its id's words run together, less any that starts with a digit. */
export function toolHomeOf(id: ShelfToolId): ToolHome {
  return id
    .split('-')
    .filter((word) => !/^\d/.test(word))
    .join('') as ToolHome
}

/** Each tool home, and the tool whose panel it is. */
export const TOOL_HOMES = Object.fromEntries(SHELF_TOOLS.map((tool) => [toolHomeOf(tool.id), tool.id])) as Readonly<
  Record<ToolHome, ShelfToolId>
>
/**
 * The Shelf itself, in two faces: its home grid of tiles (their labels as
 * text, their hints as titles), and — with a tool open — the strip the grid
 * folds into (step 11: each tool's tile named by its title, the Home tile's
 * "All the tools") over the tool's panel. The whole Shelf, in whatever face
 * the scenario put it; `openHome` puts it on the home grid, and the
 * 'shelf-tool-open' recipe opens a tool for the strip's rows.
 */
const SHELF_HOME = 'shelf'
/**
 * The Curve tray's three faces, each a home of its own: closed to its rail,
 * open on Keys, open on Curves. One element, but three places a person looks —
 * and they cannot share a home, because a home's empty-project count is taken
 * once per home: on Curves an empty project already shows the property tabs
 * Zoom … Volume, which the Keys rows would then never be able to add to.
 */
const TRAY_FACES = { rail: 'rail', keys: 'keys', curve: 'curves' } as const
type TrayFace = (typeof TRAY_FACES)[keyof typeof TRAY_FACES]
/**
 * The fold-out panel beside the picture (components/Foldout.tsx), in its two
 * open faces, each a home of its own for the tray's reason. Shut it draws
 * nothing, so it has no home then. `foldtranscript` opens the Transcript tab
 * on whichever words the scenario left asked for (`foldout.words`), so a
 * recipe that asks for the clip's words is not undone by the opening.
 */
const FOLDOUT_FACES = { foldclips: 'clips', foldtranscript: 'transcript' } as const satisfies Record<string, FoldoutTab>
type FoldoutHome = keyof typeof FOLDOUT_FACES
/**
 * The fold-out's lines for nothing yet (Foldout.tsx's empty face of the
 * Transcript tab, BestClips.tsx's of the Clips tab). On an empty project they
 * are all the panel shows, and any state with words or cards REPLACES them —
 * so what they say is not there for a state to add to, and the empty-project
 * count of a fold-out home leaves them out.
 *
 * Found on the page, 2026-11-27: the Transcript tab's line ends "press Get
 * transcript", the speech model's press reads "Get the speech model · 464 MB",
 * and its row ("Get", a part) was read absent — one "Get" before, one after.
 * A state that still shows the line and adds a label the line holds is then
 * read ambiguous, which is the loud way to be wrong.
 */
export const FOLDOUT_NOTHING_YET = '[data-foldout-empty], [data-best-empty]'
/**
 * The URL tile's controls that are a LINK's only (IngestPanel marks each:
 * the box and its buttons, the kinds, Just a part of it, Get transcript…).
 * With the person's own video as the tile's source none of them is drawn, so
 * what they say is not there for a file's state to add to, and the
 * empty-project count leaves them out for the rows of a file's recipe
 * (`fileIsSource`). The same reason as FOLDOUT_NOTHING_YET, one home over.
 *
 * Found on the page, 2026-11-29: the empty tile shows "Get transcript", a file
 * with no speech model shows "Get the speech model · 464 MB" in its place, and
 * the row ("Get", a part) was read absent: one "Get" before, one after.
 */
export const LINK_ONLY = '[data-link-only]'
/** A recipe whose state has the person's own video as the URL tile's source: every one is named 'file-…', and each starts from `fileChosen()`. */
export const fileIsSource = (need: string): boolean => need.startsWith('file-')
/**
 * The Shelf's home grid (Shelf.tsx ShelfHome). With a tool open the grid is
 * not drawn — the strip is, in its place — so what the grid's tiles say is not
 * there for a folded Shelf's state to add to, and the empty-project count
 * leaves the grid out for the rows of a recipe that opens a tool
 * (`shelfIsFolded`). The same reason as FOLDOUT_NOTHING_YET, one home over.
 *
 * Found on the page, 2026-12-09: from that day until it was built the strip's
 * Narration tile carried the home tile's own tooltip, so the
 * row for the strip's tooltip was read absent with the tooltip on screen: one
 * on the grid before, one on the strip after.
 */
export const SHELF_GRID = '[data-shelf-tool="home"]'
/** The recipes that show the Shelf with a tool open, so its strip and not its grid: each one's `show` is `shelfShows('upload')`. */
export const SHELF_FOLDED: readonly string[] = ['shelf-tool-open', 'reel-building-strip']
export const shelfIsFolded = (need: string): boolean => SHELF_FOLDED.includes(need)
/**
 * The OUTPUT and EXPORT strips under the Shelf (step 7), each a home in
 * two faces, as the tray is: open (`output`, `export`) — the body, the settings
 * themselves — and closed (`outputbar`, `exportbar`) — the header row, and what
 * a strip keeps in reach while shut: OUTPUT's one line, EXPORT's button and its
 * running job. Each face is a home of its own for the tray's reason: a home's
 * empty-project count is taken once, in one face.
 */
const STRIP_FACES = {
  output: { strip: 'output', open: true },
  outputbar: { strip: 'output', open: false },
  export: { strip: 'export', open: true },
  exportbar: { strip: 'export', open: false }
} as const
type StripFace = keyof typeof STRIP_FACES
/**
 * Homes that are on screen whatever the Shelf shows (the tray's and the
 * strips' once put in that face). `dock` is the Trimmer dock (step 8: the
 * waveform and the clip editor that were the `waveform` and `inspector` homes),
 * which is on screen only while a clip is selected or a Library sound is being
 * auditioned — the scenario's own state shows it, so it needs no opening; with
 * neither it is not there at all, and `fresh()` checks that it is not.
 */
const FIXED_HOMES = ['header', 'canvasbar', 'preview', 'toolbox', 'foldclips', 'foldtranscript', 'dock', 'rail', 'keys', 'curve', 'output', 'outputbar', 'export', 'exportbar', 'transport', 'timeline'] as const
/**
 * Overlays: counted only inside the one element that appeared when the scenario
 * opened it. `settings` is the panel under the header's gear (step 6), opened
 * through the store as the gear opens it. `poolmenu` is the right-click menu on
 * a tile of the Upload panel (MediaPool.tsx PoolMenu), opened by a contextmenu
 * on the tile as `clipmenu` is on a clip. `report` is Help > Report a
 * Problem…'s card (components/ReportProblem.tsx), opened by the menu command
 * as `shortcuts` is, over the bridge's stubbed preview (`harnessReport`).
 * `setup` is the first-run setup card (components/SetupScreen.tsx), opened
 * through the store as Help > Set Up… opens it (`setupCard`); the bridge's
 * settings start with it SEEN, so it never opens over the page by itself.
 * `reminder` is a due reminder's pop-up (components/ReminderCard.tsx). The
 * Notepad's own panel hangs from its button inside the header, so its rows are
 * the header's.
 */
const OVERLAY_HOMES = ['clipmenu', 'poolmenu', 'newproject', 'shortcuts', 'settings', 'report', 'setup', 'reminder'] as const

type Home = ToolHome | typeof SHELF_HOME | (typeof FIXED_HOMES)[number] | (typeof OVERLAY_HOMES)[number]
/** Every home a row may name. Exported for tests/renderer/censusHomes.test.ts. */
export const HOMES: readonly string[] = [...Object.keys(TOOL_HOMES), SHELF_HOME, ...FIXED_HOMES, ...OVERLAY_HOMES]
const isOverlay = (home: string): boolean => (OVERLAY_HOMES as readonly string[]).includes(home)

export interface CensusRow {
  label: string
  match: Match
  home: Home
  needs: string
  file: string
  line: number
  newHome: string
  /** The label is part of a longer text (a static half beside a number or a name). Matched at word boundaries. */
  part?: true
  /** How many controls with this label the row stands for, in its home and state (default 1). */
  count?: number
  /** False for a control the harness cannot show; the source-membership test pins it to its file. */
  harnessOnly?: false
  note?: string
}

export interface CensusMiss extends CensusRow {
  /** absent · not rendered (in the DOM but with no box) · ambiguous (more carriers than the row accounts for) */
  why: string
  /** What carries the label in the home now, whole or at a word boundary, each with how often: for following the miss up. */
  seen: string[]
}

/** One row's count, for following a miss up or for checking a new row before it goes in the fixture. */
export interface CensusTally {
  row: string
  expected: number
  /** Carriers in the row's state, and in an empty project, by the row's own rule. */
  count: number
  base: number
  /** In the DOM but with no box. */
  hidden: number
  /** The same two counts with the other rule (whole ⇄ part), to see whether flipping `part` would help or hurt. */
  other: [number, number]
}

export interface CensusResult {
  missing: CensusMiss[]
  checked: number
  /** Rows marked harnessOnly: false, not looked for here. */
  skipped: number
  /** The clip and asset ids each scenario built, for following a miss up by hand. */
  scenario: Record<string, Record<string, string>>
  /** With `trace`: every checked row's count. */
  trace?: CensusTally[]
  ms: number
}

export interface CensusOptions {
  /** Only these `needs` (for working on one scenario). The result then says nothing about the rest. */
  needs?: string[]
  /** Leave the last scenario on screen instead of putting the page back. */
  keep?: boolean
  /** Return every checked row's count, not only the misses. */
  trace?: boolean
}

/**
 * Every tool on the Shelf has a home of its own. The homes are derived from
 * the registry, so none can be missing or stray; what a new tool's id can
 * still do is run together into a home another tool already has (`beat-sync`
 * beside a `beatsync`), into one that is not letters only (`3d-props` gives
 * `props` — fine — but `3d` gives nothing), or into the name of a home that is
 * not a tool's (`output`, `settings`) — and then its rows would be counted in
 * the wrong place.
 */
function checkToolHomes(): void {
  const homes = SHELF_TOOLS.map((tool) => toolHomeOf(tool.id))
  const others: readonly string[] = [SHELF_HOME, ...FIXED_HOMES, ...OVERLAY_HOMES]
  const shared = homes.filter((home, i) => homes.indexOf(home) !== i || others.includes(home))
  const unlettered = homes.filter((home) => !/^[a-z]+$/.test(home))
  if (shared.length > 0 || unlettered.length > 0 || Object.keys(TOOL_HOMES).length !== SHELF_TOOLS.length) {
    throw new Error(
      `census: the Shelf's tools do not each make a home of their own — shared [${shared.join(', ')}], not letters only [${unlettered.join(', ')}]; change the id or toolHomeOf`
    )
  }
}

function parseRows(): CensusRow[] {
  checkToolHomes()
  let parsed: unknown
  try {
    parsed = JSON.parse(rowsText)
  } catch (err) {
    throw new Error(`census: tests/fixtures/ui-census.json does not parse — ${String(err)}`)
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('census: the fixture holds no rows')
  }
  return parsed.map((row: CensusRow, i) => {
    const where = `row ${i} (${JSON.stringify(row?.label)})`
    if (typeof row?.label !== 'string' || row.label.trim() === '') throw new Error(`census: ${where} has no label`)
    if (!MATCHES.includes(row.match)) throw new Error(`census: ${where} has match ${JSON.stringify(row.match)}`)
    if (!HOMES.includes(row.home)) throw new Error(`census: ${where} has an unknown home ${JSON.stringify(row.home)}`)
    if (!(row.needs in RECIPES)) {
      throw new Error(`census: ${where} needs ${JSON.stringify(row.needs)}, which no recipe here builds`)
    }
    if (row.count !== undefined && !(Number.isInteger(row.count) && row.count >= 2)) {
      throw new Error(`census: ${where} has count ${JSON.stringify(row.count)} — leave it out for one, or give a whole number from 2`)
    }
    return row
  })
}

const expected = (row: CensusRow): number => row.count ?? 1
const rowName = (row: CensusRow): string => `${row.label} [${row.home}/${row.needs}]`

/* ------------------------------------------------------------- waiting */

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Two animation frames: React has committed and the browser has laid it out.
 *
 * A background tab never runs them, and a census that waited on one forever
 * would look exactly like a hang in the app. So it gives up, and says why.
 */
export async function frames(): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              'census: requestAnimationFrame did not fire in 3 s — the harness tab is in the background. Bring it to the front and run again.'
            )
          ),
        3000
      )
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
  } finally {
    clearTimeout(timer)
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`census: ${what} did not finish in ${ms / 1000} s`)), ms)
  })
  try {
    return await Promise.race([promise, timeout])
  } finally {
    clearTimeout(timer)
  }
}

/* ------------------------------------------------------------ matching */

/*
 * The same two functions are in tests/uiCensus.test.ts, which applies the same
 * rule to the source. Change both or neither.
 */

/** Whitespace as the screen shows it: runs collapsed, ends trimmed. */
const norm = (text: string): string => text.replace(/\s+/g, ' ').trim()

const WORD = /[\p{L}\p{N}]/u

/** `label` inside `text`, but not inside a longer word: "Key" is not in "Keyframes", nor "Split" in "Splits". */
function bounded(text: string, label: string): boolean {
  const first = WORD.test(label[0])
  const last = WORD.test(label[label.length - 1])
  for (let at = text.indexOf(label); at !== -1; at = text.indexOf(label, at + 1)) {
    const before = at > 0 ? text[at - 1] : ''
    const after = text[at + label.length] ?? ''
    if ((!first || !WORD.test(before)) && (!last || !WORD.test(after))) return true
  }
  return false
}

const fits = (text: string, label: string, part: boolean): boolean => text === label || (part && bounded(text, label))

/* ------------------------------------------------------------- homes */

const only = <T extends Element>(found: ArrayLike<T>, what: string): T => {
  if (found.length !== 1) throw new Error(`census: expected one ${what}, found ${found.length} — the layout changed; update homeRoots`)
  return found[0]
}

const childrenOf = (el: Element | null | undefined, n: number, what: string): Element[] => {
  const kids = el ? [...el.children] : []
  if (kids.length !== n) throw new Error(`census: expected ${what} to have ${n} parts, found ${kids.length} — the layout changed; update homeRoots`)
  return kids
}

/** A react-resizable-panels Group's own panels, each as the element its content is in. */
function panels(group: Element | null, n: number, what: string): Element[] {
  if (!group) throw new Error(`census: no panel group for ${what}`)
  const found = [...group.querySelectorAll(':scope > [data-panel]')]
  if (found.length !== n) throw new Error(`census: expected ${n} panels in ${what}, found ${found.length} — the layout changed; update homeRoots`)
  // <div data-panel><div>{children}</div></div>: the content's own root is two down.
  return found.map((panel, i) => {
    const content = panel.firstElementChild?.firstElementChild
    if (!content) throw new Error(`census: panel ${i} of ${what} is empty`)
    return content
  })
}

const positioned = (el: Element): string => getComputedStyle(el).position

/**
 * The left column's holder (step 8): one vertical Group of the Shelf (the left
 * panel's tabs until step 9) and, only while there is something to trim, the
 * Trimmer dock under it.
 *
 * Told apart by `data-dock` on the dock's root, never by its words. Anything
 * else throws: no Group, no panel or three, the dock first, a second panel
 * that is not the dock, or a `data-dock` anywhere but here — a dock drawn
 * outside its home would be counted in none.
 */
function leftSplit(holder: Element): { shelf: Element; dock: Element | null } {
  const [group] = childrenOf(holder, 1, 'the left column’s holder')
  if (!group.matches('[data-group]')) {
    throw new Error('census: the left column’s holder holds no panel group — the layout changed; update homeRoots')
  }
  const n = group.querySelectorAll(':scope > [data-panel]').length
  if (n !== 1 && n !== 2) {
    throw new Error(`census: expected the Shelf, and the dock under it at most, in the left column; found ${n} panels — the layout changed; update homeRoots`)
  }
  const [shelf, dock = null] = panels(group, n, 'the left column’s split')
  if (shelf.matches('[data-dock]')) {
    throw new Error('census: the left column’s first panel is the Trimmer dock, not the Shelf — the layout changed; update homeRoots')
  }
  if (dock && !dock.matches('[data-dock]')) {
    throw new Error('census: the left column’s second panel is not the Trimmer dock — the layout changed; update homeRoots')
  }
  const docks = document.querySelectorAll('[data-dock]').length
  if (docks !== (dock ? 1 : 0)) {
    throw new Error(`census: ${docks} [data-dock] on the page and ${dock ? 'one' : 'none'} in the left column — the layout changed; update homeRoots`)
  }
  return { shelf, dock }
}

/**
 * What the Shelf is showing, by what it says: `data-shelf-tool` on its root is
 * "home" (the grid, one child) or the open tool's id (two children: the strip
 * of tool tiles the grid folds into, which carries `data-shelf-strip` — the
 * "← Tools" header until step 11 — then the panel, which carries
 * `data-shelf-panel`). Never by its words — the tiles' labels and titles and
 * the panels' controls are what is counted. Anything else throws, and so does
 * a second Shelf, a second strip, or a panel outside this one: each would be
 * counted in no home, or in two.
 */
function shelfFace(shelf: Element): { showing: string; panel: Element | null } {
  const showing = shelf.getAttribute('data-shelf-tool')
  if (!showing) {
    throw new Error('census: the left column’s first panel is not the Shelf (no data-shelf-tool on it) — the layout changed; update homeRoots')
  }
  if (document.querySelectorAll('[data-shelf-tool]').length !== 1) {
    throw new Error(`census: ${document.querySelectorAll('[data-shelf-tool]').length} [data-shelf-tool] on the page — expected the one Shelf; update homeRoots`)
  }
  const panelsOnPage = document.querySelectorAll('[data-shelf-panel]').length
  if (showing === 'home') {
    const [grid] = childrenOf(shelf, 1, 'the Shelf’s home grid')
    if (panelsOnPage !== 0 || grid.matches('[data-shelf-panel]') || document.querySelectorAll('[data-shelf-strip]').length !== 0) {
      throw new Error('census: the Shelf says it shows its home grid and a tool’s panel or the strip is on the page — the layout changed; update homeRoots')
    }
    return { showing, panel: null }
  }
  if (!SHELF_TOOLS.some((tool) => tool.id === showing)) {
    throw new Error(`census: the Shelf says it shows ${JSON.stringify(showing)}, which is no tool in shelf/tools.ts`)
  }
  const [strip, panel] = childrenOf(shelf, 2, `the Shelf open on ${showing}`)
  if (
    !strip.matches('[data-shelf-strip]') ||
    strip.matches('[data-shelf-panel]') ||
    !panel.matches('[data-shelf-panel]') ||
    panelsOnPage !== 1 ||
    document.querySelectorAll('[data-shelf-strip]').length !== 1
  ) {
    throw new Error(`census: the Shelf open on ${showing} is not [strip, panel] — the layout changed; update homeRoots`)
  }
  return { showing, panel }
}

/**
 * Today's window, found by its structure rather than by any label — the labels
 * are what is under examination. Every step that moves a panel has to update
 * this, and a finder that no longer recognises the layout throws.
 *
 *   header · [ left column | right column ], both the full height under the header
 *   left = holder [ Shelf panel | Trimmer dock panel ] / OUTPUT strip / EXPORT strip
 *     (step 7: the two strips under the holder, each told apart by its
 *     `data-strip`; `openHome` puts a strip in the face asked for. Step 8:
 *     the Inspector's column is gone; the holder is a vertical Group of the
 *     left panel and, only while there is something to trim, the dock, told
 *     apart by its `data-dock`; the left column runs full height. Step 9: the
 *     left panel is the Shelf — its home grid, or an open tool's strip of
 *     tiles (step 11; a header until then) over its panel (`shelfFace`) — and
 *     the source row that headed the column is three of its tiles, so nothing
 *     sits above the holder)
 *   right = centre / [ transport + timeline | curve tray ]
 *   centre = canvas bar / [ toolbox + [ fold-out panel | preview ] ]
 *     (step 4: the bar over the picture row. The clip maker's layout: the
 *     picture row's second child is a horizontal Group, always there, of the
 *     fold-out panel — collapsed to nothing while shut, its root then
 *     `data-foldout="shut"` and empty — and the Preview's own panel)
 *   curve tray = the lower row's second panel, whatever its width: a 28 px
 *     rail when closed, a few hundred px open (step 5). The rail, Keys and
 *     Curves homes are all its root; `openHome` puts it in the right face.
 */
function layout(): Record<Exclude<Home, (typeof OVERLAY_HOMES)[number]>, Element[]> {
  const header = only(document.querySelectorAll('#root .drag-region'), 'header (.drag-region)')
  const app = header.parentElement
  if (!app) throw new Error('census: the header has no parent')
  const group = only(app.querySelectorAll(':scope > [data-group]'), 'panel group under the header')
  if (group.previousElementSibling !== header) {
    throw new Error('census: something sits between the header and the panels — nothing has since step 8; update homeRoots')
  }

  // The header's home: the bar, and what sits above it in the app's own flow — the
  // recovery banner, the Exit full screen pill. Not the full-window overlays.
  const kids = [...app.children]
  const chrome = kids.slice(0, kids.indexOf(group)).filter((el) => positioned(el) !== 'fixed')

  // The two columns. The right one is a Group itself, directly inside its
  // panel, of the centre over the lower row — which is a Group again.
  const [left, right] = panels(group, 2, 'the window')
  if (left.matches('[data-group]')) throw new Error('census: the left column is a panel group — the layout changed; update homeRoots')
  const [middle, lower] = panels(right.matches('[data-group]') ? right : null, 2, 'the right column')
  if (middle.matches('[data-group]')) throw new Error('census: the centre is a panel group — the layout changed; update homeRoots')
  const [timelineColumn, tray] = panels(lower.matches('[data-group]') ? lower : null, 2, 'the lower row')
  // By what the tray says it is showing, never by its words. A second panel
  // that does not say is something else in the tray's place.
  if (!(Object.values(TRAY_FACES) as string[]).includes(tray.getAttribute('data-curve-tray') ?? '')) {
    throw new Error('census: the lower row’s second panel is not the Curve tray — the layout changed; update homeRoots')
  }
  // The left column: the Shelf's and the dock's holder, then OUTPUT, then
  // EXPORT, and nothing above them. By what each strip says it is, never by
  // its words — those are being counted.
  const [holder, output, exporting] = childrenOf(left, 3, 'the left column')
  for (const [strip, id] of [[output, 'output'], [exporting, 'export']] as const) {
    if (strip.getAttribute('data-strip') !== id) {
      throw new Error(`census: the left column has no ${id.toUpperCase()} strip where it should be — the layout changed; update homeRoots`)
    }
  }
  const { shelf, dock } = leftSplit(holder)
  const face = shelfFace(shelf)
  // A tool's home is its panel while that tool is the one open, and nowhere
  // otherwise: a row counted in a tool that is not open is absent.
  const tools = Object.fromEntries(
    (Object.entries(TOOL_HOMES) as [ToolHome, ShelfToolId][]).map(([home, id]) => [
      home,
      face.showing === id && face.panel ? [face.panel] : []
    ])
  ) as Record<ToolHome, Element[]>
  // The centre column: the canvas bar, then the picture row under it. By
  // position, never by the bar's words — those are what is being counted.
  const [canvasbar, pictureRow] = childrenOf(middle, 2, 'the centre column')
  const [toolbox, beside] = childrenOf(pictureRow, 2, 'the picture row')
  if (!beside.matches('[data-group]')) {
    throw new Error('census: the picture row’s second child is not the fold-out panel’s group — the layout changed; update homeRoots')
  }
  const [foldout, preview] = panels(beside, 2, 'the fold-out panel and the picture')
  // By what the panel says it is showing, never by its words.
  const folded = foldout.getAttribute('data-foldout')
  if (folded !== 'shut' && !(Object.values(FOLDOUT_FACES) as string[]).includes(folded ?? '')) {
    throw new Error('census: the picture row’s first panel is not the fold-out panel — the layout changed; update homeRoots')
  }
  if (document.querySelectorAll('[data-foldout]').length !== 1) {
    throw new Error(`census: ${document.querySelectorAll('[data-foldout]').length} [data-foldout] on the page — expected the one panel; update homeRoots`)
  }
  // The bar has two or three parts of its own, so a bar moved BELOW the picture
  // would still split as "two children" here; the preview canvas says which is which.
  only(preview.querySelectorAll('canvas[data-forge-preview="1"]'), 'preview canvas under the canvas bar')
  const [transport, timeline] = childrenOf(timelineColumn, 2, 'the timeline column')

  return {
    header: chrome,
    shelf: [shelf],
    ...tools,
    // Not on screen: no roots, so a row counted here is "absent — its home is not on screen".
    dock: dock ? [dock] : [],
    canvasbar: [canvasbar],
    toolbox: [toolbox],
    preview: [preview],
    // Each open face's root only while it is the face showing: a row looked for
    // in a face that is not open is absent.
    foldclips: folded === 'clips' ? [foldout] : [],
    foldtranscript: folded === 'transcript' ? [foldout] : [],
    transport: [transport],
    timeline: [timeline],
    rail: [tray],
    keys: [tray],
    curve: [tray],
    output: [output],
    outputbar: [output],
    export: [exporting],
    exportbar: [exporting]
  }
}

function homeRoots(home: Home): Element[] {
  if (isOverlay(home)) throw new Error(`census: ${home} is an overlay; its root is whatever opened`)
  return layout()[home as Exclude<Home, (typeof OVERLAY_HOMES)[number]>]
}

/** Every fixed-position element: an overlay is the one that was not there before it opened. */
function fixedElements(): Set<Element> {
  return new Set([...document.body.querySelectorAll('*')].filter((el) => positioned(el) === 'fixed'))
}

/** The overlay that opened: the new fixed elements, outermost only. More than one is a scenario that opened too much. */
function overlayRoots(before: Set<Element>, home: string): Element[] {
  const added = [...fixedElements()].filter((el) => !before.has(el))
  const outer = added.filter((el) => !added.some((other) => other !== el && other.contains(el)))
  if (outer.length > 1) {
    throw new Error(`census: opening ${home} put ${outer.length} new overlays on screen; expected one`)
  }
  return outer
}

/* ------------------------------------------------------------- looking */

const SVG = 'http://www.w3.org/2000/svg'

/** It has a box, and CSS does not hide it. Opacity is not hiding: a hover-revealed button is still there to find. */
function rendered(el: Element): boolean {
  if (el.getClientRects().length === 0) return false
  const check = (el as Element & { checkVisibility?: (options?: { visibilityProperty?: boolean }) => boolean })
    .checkVisibility
  return check ? check.call(el, { visibilityProperty: true }) : true
}

interface Carrier {
  value: string
  shown: () => boolean
}

/**
 * What a person could read in a set of roots, collected once per look.
 *
 * Text is taken from text NODES, not innerText: a node is the unit React
 * renders a literal as, so "3 words" from `{n} words` is the nodes "3" and
 * " words", and a label is matched against the whole of one. It is also the
 * source spelling — innerText would read a `uppercase` header as EXPORTS.
 */
function screen(roots: Element[]): ((row: CensusRow, part: boolean) => { shown: number; hidden: number }) & {
  seen: (row: CensusRow) => string[]
} {
  const memo = new Map<string, Carrier[]>()

  const texts = (): Carrier[] => {
    const out: Carrier[] = []
    const seen = new Set<Node>()
    for (const root of roots) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (seen.has(node)) continue
        seen.add(node)
        const parent = node.parentElement
        // An SVG <title> is a tooltip, matched as one; the rest are not text on screen.
        if (!parent || parent.closest('title, style, script, template, textarea')) continue
        const value = norm(node.nodeValue ?? '')
        if (!value) continue
        const text = node
        out.push({
          value,
          shown: () => {
            // An option is on screen when its select is: a person opens it to read the rest.
            const select = parent.closest('select')
            if (select) return rendered(select)
            if (!rendered(parent)) return false
            const range = document.createRange()
            range.selectNodeContents(text)
            return range.getClientRects().length > 0
          }
        })
      }
    }
    return out
  }

  const attributes = (attr: string): Carrier[] => {
    const out: Carrier[] = []
    const seen = new Set<Element>()
    for (const root of roots) {
      for (const el of [root, ...root.querySelectorAll(`[${attr}]`)]) {
        if (seen.has(el) || !el.hasAttribute(attr)) continue
        seen.add(el)
        out.push({ value: norm(el.getAttribute(attr) ?? ''), shown: () => rendered(el) })
      }
      // An SVG shape's tooltip is a <title> child, not an attribute: the volume envelope's is.
      if (attr === 'title') {
        for (const el of root.querySelectorAll('title')) {
          if (el.namespaceURI !== SVG || !el.parentElement || seen.has(el)) continue
          seen.add(el)
          const shape = el.parentElement
          out.push({ value: norm(el.textContent ?? ''), shown: () => rendered(shape) })
        }
      }
    }
    return out
  }

  const pool = (match: Match): Carrier[] => {
    let found = memo.get(match)
    if (!found) {
      found = match === 'text' ? texts() : attributes(match)
      memo.set(match, found)
    }
    return found
  }

  const count = (row: CensusRow, part: boolean): { shown: number; hidden: number } => {
    let shown = 0
    let hidden = 0
    for (const carrier of pool(row.match)) {
      if (!fits(carrier.value, row.label, part)) continue
      if (carrier.shown()) shown++
      else hidden++
    }
    return { shown, hidden }
  }

  const seen = (row: CensusRow): string[] => {
    const times = new Map<string, number>()
    for (const carrier of pool(row.match)) {
      if (!fits(carrier.value, row.label, true)) continue
      const key = `${carrier.value.slice(0, 80)}${carrier.shown() ? '' : ' (hidden)'}`
      times.set(key, (times.get(key) ?? 0) + 1)
    }
    return [...times].map(([value, n]) => (n > 1 ? `${value} ×${n}` : value))
  }

  return Object.assign(count, { seen })
}

type Counter = ReturnType<typeof screen>

interface Base {
  /** By the row's own rule, and by the other one (for the trace). */
  own: number
  other: number
}

/**
 * The rows of one home that do not come out exact.
 *
 * Most rows are there at once; some wait on a load (peaks, a rasterised card),
 * so a miss is asked again for `patience` ms before it counts.
 */
async function look(
  rows: CensusRow[],
  roots: () => Element[],
  base: Map<CensusRow, Base>,
  patience = 2000
): Promise<{ misses: { row: CensusRow; why: string; seen: string[] }[]; tallies: CensusTally[] }> {
  const final = new Map<CensusRow, CensusTally>()
  const tally = (row: CensusRow, count: Counter): CensusTally => {
    const own = count(row, Boolean(row.part))
    const other = count(row, !row.part)
    const b = base.get(row) ?? { own: 0, other: 0 }
    return { row: rowName(row), expected: expected(row), count: own.shown, base: b.own, hidden: own.hidden, other: [other.shown, b.other] }
  }
  const exact = (t: CensusTally): boolean => t.count - t.base === t.expected

  let pending = rows
  let empty = false
  let last: Counter | null = null
  const deadline = performance.now() + patience
  for (;;) {
    const found = roots()
    empty = found.length === 0
    const count = screen(found)
    last = count
    for (const row of pending) final.set(row, tally(row, count))
    pending = pending.filter((row) => !exact(final.get(row)!))
    if (pending.length === 0 || performance.now() > deadline) break
    await sleep(100)
  }

  const misses = pending.map((row) => {
    const t = final.get(row)!
    const added = t.count - t.base
    const why = empty
      ? 'absent — its home is not on screen'
      : added > t.expected
        ? `ambiguous — ${t.count} on screen here, ${t.base} of them in an empty project; the row accounts for ${t.expected}`
        : t.hidden > 0
          ? 'not rendered'
          : 'absent'
    return { row, why, seen: last ? last.seen(row) : [] }
  })
  return { misses, tallies: rows.map((row) => final.get(row)!) }
}

/* ------------------------------------------------------------ clicking */

const editor = (): ReturnType<typeof useEditor.getState> => useEditor.getState()

function buttons(): HTMLButtonElement[] {
  return [...document.querySelectorAll('button')]
}

function buttonByText(test: (text: string) => boolean, what: string): HTMLButtonElement {
  const found = buttons().find((b) => test((b.textContent ?? '').trim()))
  if (!found) throw new Error(`census: no button for ${what}`)
  return found
}

async function click(button: HTMLElement): Promise<void> {
  button.click()
  await frames()
}

/**
 * Put the Shelf on its home grid (null) or open one tool, through the store as
 * a tile and the strip's Home do, and wait for the Shelf to say it shows it.
 */
async function shelfShows(tool: ShelfToolId | null): Promise<void> {
  editor().setShelfTool(tool)
  const want = tool ?? 'home'
  const deadline = performance.now() + 2000
  for (;;) {
    await frames()
    const says = layout().shelf[0].getAttribute('data-shelf-tool')
    if (says === want) return
    if (performance.now() > deadline) throw new Error(`census: the Shelf was asked for ${want} and shows ${says}`)
  }
}

async function escape(): Promise<void> {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  await frames()
}

/**
 * Open a home. A Shelf tool is opened from the home grid, never straight from
 * another tool or from itself.
 *
 * Going home unmounts the open panel, which is the only way to reset its local
 * state (the Library's drawer, Director's More) — so a tool is never left open
 * from one scenario to the next to keep whatever the last one did.
 */
async function openHome(home: Home): Promise<void> {
  if (home in TRAY_FACES) return trayShows(TRAY_FACES[home as keyof typeof TRAY_FACES])
  if (home in FOLDOUT_FACES) return foldoutShows(FOLDOUT_FACES[home as FoldoutHome])
  if (home in STRIP_FACES) return stripShows(home as StripFace)
  if (home === SHELF_HOME) return shelfShows(null)
  if (!(home in TOOL_HOMES)) return
  await shelfShows(null)
  await shelfShows(TOOL_HOMES[home as ToolHome])
}

/**
 * Put the Curve tray in one face, through the store as its own buttons do, and
 * wait for the page to show it.
 *
 * The width is measured as well as the face: an open tray left inside the
 * 28 px rail — the Panel not following the store — would still give every
 * text node in it a box, and every row would be counted as found.
 */
async function trayShows(face: TrayFace): Promise<void> {
  if (face === 'rail') {
    editor().setTrayOpen(false)
  } else {
    editor().setTrayTab(face)
    editor().setTrayOpen(true)
  }
  const deadline = performance.now() + 2000
  for (;;) {
    await frames()
    const tray = layout().curve[0]
    const shows = tray.getAttribute('data-curve-tray')
    const width = tray.closest('[data-panel]')?.getBoundingClientRect().width ?? 0
    const right = face === 'rail' ? width <= TRAY_RAIL + 2 : width >= TRAY_MIN - 2
    if (shows === face && right) return
    if (performance.now() > deadline) {
      throw new Error(`census: the Curve tray was asked for ${face} and shows ${shows} in ${Math.round(width)} px`)
    }
  }
}

/**
 * Open the fold-out panel on a tab, or shut it, through the store as its
 * toggles and its close button do, and wait for the page to show it.
 *
 * Measured as well as read, as the tray is: an open face left in a panel the
 * Group never widened would still give its text nodes boxes. Opening keeps the
 * words the scenario asked for (`openFoldout(tab)` leaves them).
 */
async function foldoutShows(tab: FoldoutTab | null): Promise<void> {
  if (tab === null) editor().closeFoldout()
  else editor().openFoldout(tab)
  const deadline = performance.now() + 2000
  for (;;) {
    await frames()
    const root = document.querySelector('[data-foldout]')
    const shows = root?.getAttribute('data-foldout') ?? null
    const width = root?.closest('[data-panel]')?.getBoundingClientRect().width ?? -1
    const right = tab === null ? shows === 'shut' && width >= 0 && width <= 1 : shows === tab && width >= FOLDOUT_MIN - 2
    if (right) return
    if (performance.now() > deadline) {
      throw new Error(`census: the fold-out panel was asked for ${tab ?? 'shut'} and shows ${shows} in ${Math.round(width)} px`)
    }
  }
}

/**
 * Put a strip in one face, through the store as its triangle does, and wait
 * for the page to show it.
 *
 * Read two ways, as the tray's width is: `data-open` is what the strip says it
 * is showing, and the body's own box is what is on screen. A body left showing
 * under a header that says closed would put every one of its rows on screen in
 * the closed face, and they would be counted there.
 */
async function stripShows(face: StripFace): Promise<void> {
  const { strip, open } = STRIP_FACES[face]
  if (strip === 'output') editor().setOutputOpen(open)
  else editor().setExportOpen(open)
  const deadline = performance.now() + 2000
  for (;;) {
    await frames()
    const root = layout()[strip][0]
    const says = root.getAttribute('data-open')
    const body = root.querySelector('[data-strip-body]')
    const shown = body !== null && rendered(body)
    if (says === String(open) && shown === open) return
    if (performance.now() > deadline) {
      throw new Error(
        `census: the ${strip.toUpperCase()} strip was asked to be ${open ? 'open' : 'closed'} and says data-open=${says}, its body ${body ? (shown ? 'shown' : 'hidden') : 'missing'}`
      )
    }
  }
}

/**
 * No Trimmer dock: nothing selected, nothing auditioned, and none on screen.
 *
 * Every scenario starts here (`fresh`), and the Library's audition ends here
 * too. It stands for the rows that said "nothing to trim" in words — the
 * Inspector's "No clip selected" and "Select a clip", the waveform's "Select a
 * clip, or pick a sound in the Library…" — which the dock, hidden then, no
 * longer has anywhere to say (step 8). And a dock left on screen would put its
 * carriers into every home's empty-project count. So it throws, as a layout the
 * finders do not recognise does, rather than count over it.
 */
async function noDock(): Promise<void> {
  const deadline = performance.now() + 2000
  for (;;) {
    const { selectedClipId, audition } = editor()
    const shown = layout().dock.length > 0
    if (selectedClipId === null && !audition && !shown) return
    if (performance.now() > deadline) {
      throw new Error(
        selectedClipId !== null
          ? `census: clip ${selectedClipId} is still selected in a fresh project`
          : audition
            ? `census: the Library is closed and "${audition.name}" is still being auditioned — Library.tsx ends the audition when it unmounts, or the Trimmer dock never closes on its own`
            : 'census: the Trimmer dock is on screen with nothing selected and nothing auditioned — it should not be drawn at all then (WINDOW.md §3.18)'
      )
    }
    await frames()
  }
}

/** The curve panel keeps its Motion / Colour tab in local state; put it back on Motion. */
async function curveOnMotion(): Promise<void> {
  const tab = buttons().find((b) => (b.textContent ?? '').trim() === 'motion')
  if (tab) await click(tab)
}

/** The newer version the update states offer, with its page on the owner's website (under DOWNLOAD_PAGE_PREFIX). */
/** A page under the rule but not the fallback DOWNLOAD_PAGE, so a refused page replaced by the fallback cannot pass for one read. */
export const HARNESS_UPDATE = { version: '0.1.0-beta.2', page: `${DOWNLOAD_PAGE}/mac` }

/**
 * The recovery bar, the update bar or both, put in the store as main's
 * answers put them (App.tsx's `recoveries()` at launch, main's
 * `update:available`), and waited for on screen. Taken out again on close.
 */
function topBars(o: { recovery?: boolean; update?: boolean }): Built {
  return {
    show: async () => {
      if (o.recovery) editor().setRecoveryOffer({ file: '/census/autosave/census.forge', name: 'Census wedding', savedAt: Date.UTC(2026, 11, 3, 10, 0), projectId: 'census-recovered' })
      if (o.update) editor().offerUpdate(HARNESS_UPDATE)
      await frames()
      for (const [on, bar] of [[o.recovery, 'data-recovery-bar'], [o.update, 'data-update-bar']] as const) {
        if (on && document.querySelectorAll(`[${bar}]`).length !== 1) throw new Error(`census: the ${bar} is not on screen after the store was given it`)
      }
      // A newer version always has its Download: read here, so a bar that lost it is not counted clean.
      if (o.update && !document.querySelector('[data-update-bar] [data-update-download]')) throw new Error('census: the update bar has no Download')
    },
    close: async () => {
      useEditor.setState({ recoveryOffer: null, updateOffer: null })
      await frames()
    }
  }
}

/**
 * Settings > Security, updates, logs with its Updates row after Check now, pressed through the
 * store over the bridge's stub (`harnessUpdate`), which answers `answer` or
 * fails with main's own sentence. The row scrolled into view.
 */
function updatesChecked(answer: UpdateCheck | 'fail'): Built {
  const panel = settingsWindow('security')
  return {
    show: async () => {
      const stub = (window as unknown as { __forgeUpdateStub: typeof harnessUpdate }).__forgeUpdateStub
      stub.reset()
      if (answer === 'fail') stub.failCheck = true
      else stub.answer = answer
      await panel.show?.()
      await editor().checkForUpdate()
      await frames()
      if (stub.checks !== 1) throw new Error(`census: Check now asked main ${stub.checks} times, not once`)
      const row = document.querySelector('[data-settings-card] [data-updates-row]')
      if (!row) throw new Error('census: Settings > Security, updates, logs has no Updates row')
      row.scrollIntoView({ block: 'nearest' })
      await frames()
    },
    close: async () => {
      await panel.close?.()
      useEditor.setState({ updateCheck: { kind: 'idle' } })
    }
  }
}

/**
 * Settings > Security, updates, logs with its Updates row while a check runs: the state set in
 * the store (the bridge's stub answers at once, so a real press would never
 * be seen running). The row scrolled into view; closing puts the row back to
 * idle.
 */
function updatesChecking(): Built {
  const panel = settingsWindow('security')
  return {
    show: async () => {
      await panel.show?.()
      useEditor.setState({ updateCheck: { kind: 'checking' } })
      await frames()
      const button = document.querySelector('[data-settings-card] [data-updates-row] [data-updates-check]')
      if (!button) throw new Error('census: the Updates row has no Check now button')
      if (!(button as HTMLButtonElement).disabled) throw new Error('census: Check now is not held while the check runs')
      button.scrollIntoView({ block: 'nearest' })
      await frames()
    },
    close: async () => {
      await panel.close?.()
      useEditor.setState({ updateCheck: { kind: 'idle' } })
      await frames()
    }
  }
}

/**
 * Settings > Security, updates, logs with its Files after `press` is
 * pressed: 'Clear', which asks, or then 'Clear them' too. The bridge's stub
 * answers (`harnessFiles`), its sizes as it has them unless `prepare` changes them.
 */
function filesPressed(press: ('Clear' | 'Clear them')[], prepare?: (stub: typeof harnessFiles) => void, state?: () => void): Built {
  const panel = settingsWindow('security', { prepare: state })
  const stub = (window as unknown as { __forgeFilesStub: typeof harnessFiles }).__forgeFilesStub
  return {
    show: async () => {
      stub.reset()
      prepare?.(stub)
      await panel.show?.()
      await frames()
      const files = document.querySelector('[data-settings-card] [data-files]')
      if (!files) throw new Error('census: Settings > Security, updates, logs has no Files')
      for (const words of press) {
        const button = [...files.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === words)
        if (!button || button.disabled) throw new Error(`census: Files has no "${words}" to press`)
        await click(button)
      }
      files.scrollIntoView({ block: 'nearest' })
      await frames()
    },
    close: async () => {
      await panel.close?.()
      stub.reset()
    }
  }
}

/** A page of Settings with one of its folds opened by its press. */
function unfolded(page: Built, fold: 'privacy' | 'licences'): Built {
  return {
    ...page,
    show: async () => {
      await page.show?.()
      const press = document.querySelector<HTMLElement>(`[data-settings-card] [data-settings-fold="${fold}"]`)
      if (!press || press.getAttribute('aria-expanded') !== 'false') throw new Error(`census: no shut ${fold} to open`)
      await click(press)
      if (press.getAttribute('aria-expanded') !== 'true') throw new Error(`census: ${fold} did not open`)
    }
  }
}

/** The contact card under the six, its Copy pressed: it copied, or main refused. */
function contactCopied(fail: boolean): Built {
  const cards = settingsWindow(null)
  return {
    show: async () => {
      await cards.show?.()
      harnessContact.fail = fail
      const press = document.querySelector<HTMLElement>('[data-settings-card] [data-contact-copy]')
      if (!press) throw new Error('census: the six cards have no contact card with a Copy')
      await click(press)
      harnessContact.fail = false
    },
    close: cards.close
  }
}

/** Settings > Telegram in one of its states, and then with one thing on it pressed. */
function telegram(state: PhoneStateName, press?: string): Built {
  const page = settingsWindow('telegram', { prepare: () => editor().setPhoneStatus(PHONE_STATES[state]) })
  return {
    ...page,
    show: async () => {
      await page.show?.()
      await frames()
      if (!press) return
      const found = document.querySelectorAll<HTMLElement>(`[data-settings-card] ${press}`)
      if (found.length !== 1) throw new Error(`census: ${found.length} of ${press} on Settings > Telegram, not one`)
      await click(found[0])
    }
  }
}

/** The log lines the report card's states show: the app's own kind of line, made up. */
export const REPORT_HARNESS_LINES = Array.from(
  { length: 30 },
  (_, i) => `2026-12-03T10:${String(i).padStart(2, '0')}:00.000Z ${i % 5 === 0 ? 'error' : 'info'} app the census's made-up line ${i + 1}`
)

/**
 * The tallest log the card can show: 200 lines of real length (the critics'
 * review of beta piece 2: the 30 short lines above never put the card's
 * tallest face on screen), in the shape the log writes since 2026-12-08,
 * when file names came out of it (src/shared/logText.ts withoutFileNames;
 * tests/renderer/reportCard.test.tsx holds every line unchanged by it): a
 * failed export's ffmpeg tail, and a failed channel's two lines, the
 * wrapper's and Electron's own with its stack through the app's code, which
 * is kept, so the lines stay long.
 */
export const REPORT_HARNESS_LONG_LINES = Array.from({ length: 200 }, (_, i) => {
  const at = `2026-12-03T11:${String(i % 60).padStart(2, '0')}:00.000Z`
  if (i % 4 === 0) return `${at} error export ffmpeg: [mov,mp4,m4a,3gp,3g2,mj2 @ 0x7f8a1c00${i}] moov atom not found`
  if (i % 4 === 1) return `${at} error export ffmpeg: [file].mov: Invalid data found when processing input`
  if (i % 4 === 2)
    return `${at} error app Error occurred in handler for 'media:probe': Error: ENOENT: no such file or directory, open '[file].mov' | at async open (node:internal/fs/promises:638:11) | at async Object.probe (file:///~/AppData/Local/Programs/3dit/resources/app.asar/out/main/index.js:1:${23456 + i}) | at async WebContents.<anonymous> (node:electron/js2c/browser_init:2:87596)`
  return `${at} info export frame=${1000 + i} fps=29.97 q=23.0 size=${20000 + i}kB time=00:00:${String(i % 60).padStart(2, '0')}.00 bitrate=5321.4kbits/s speed=1.02x`
})
/** The longest email the card takes: one address of exactly REPORT_EMAIL_MAX characters. */
export const REPORT_HARNESS_LONG_EMAIL = `${'a'.repeat(REPORT_EMAIL_MAX - '@example.com'.length)}@example.com`

/** A React-held box's value set as typing sets it. */
function typeIn(box: HTMLInputElement | HTMLTextAreaElement, text: string): void {
  const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(box, text)
  box.dispatchEvent(new Event('input', { bubbles: true }))
}

/** A line with no space to break at, then words in two scripts: the widest a row meets. */
const NOTEPAD_LONG = `https://example.invalid/${'a-long-address-'.repeat(12)} వధువు కుటుంబ ఫోటోలు పంపాలి, and the album proofs by Friday`

/** A Notepad with something of every kind in it, by today's own clock. */
function notepadFull(): Partial<Pad> {
  const now = localMinute(new Date())
  const today = now.slice(0, 10)
  return {
    reminders: [
      { id: 'census-missed', text: 'Send the bride the first ten photos', at: `${addDays(today, -1)}T20:00`, doneAt: null },
      { id: 'census-soon', text: 'Back up the wedding cards', at: `${addDays(today, 1)}T10:00`, doneAt: null },
      { id: 'census-later', text: NOTEPAD_LONG.slice(0, 300), at: `${addDays(today, 400)}T23:59`, doneAt: null },
      { id: 'census-done', text: 'Order the frames', at: `${addDays(today, -3)}T09:00`, doneAt: `${addDays(today, -3)}T09:12` }
    ],
    notes: Array.from({ length: 14 }, (_, i) => ({ id: `census-note-${i}`, text: i === 1 ? NOTEPAD_LONG : `Note number ${i + 1}\nand its second line`, changedAt: Date.now() - i * 86_400_000 }))
  }
}

/**
 * The Notepad over the bridge's stub (`harnessPad`), read from it as the app
 * reads main's. The pop-up of what is due is put away, or it would lie over the
 * panel in a small window; `popped` is for the pop-up itself.
 */
function notepad(o: { section?: PadSection; pad?: Partial<Pad>; problem?: PadProblem; shut?: boolean; popped?: boolean; then?: () => void; press?: string }): Built {
  return {
    show: async () => {
      harnessPad.reset()
      harnessPad.pad = { ...emptyPad(), ...o.pad }
      harnessPad.problem = o.problem ?? null
      usePad.setState(usePad.getInitialState(), true)
      await usePad.getState().load()
      if (!o.popped) usePad.getState().hide()
      if (o.section) usePad.getState().show(o.section)
      if (!o.shut) usePad.getState().setOpen(true)
      o.then?.()
      await frames()
      if (o.press) {
        const found = document.querySelectorAll<HTMLElement>(o.press)
        if (found.length !== 1) throw new Error(`census: ${found.length} of ${o.press} in the Notepad, not one`)
        await click(found[0])
      }
    },
    close: async () => {
      harnessPad.reset()
      usePad.setState({ ...usePad.getInitialState(), ready: true }, true)
    }
  }
}

/**
 * Help > Report a Problem…'s card, opened by the menu command over the
 * bridge's stub (`harnessReport`): its preview's lines and cut, a message
 * typed, then Send or Copy pressed, and the card's answer waited for. Closed
 * by Escape, as a person closes it.
 */
function reportCard(o: { lines: string[]; cut?: number; message?: string; email?: string; press?: 'send' | 'copy' | 'send-then-copy'; failSend?: boolean; refused?: boolean }): Built {
  return {
    show: async () => {
      const stub = (window as unknown as { __forgeReportStub: typeof harnessReport }).__forgeReportStub
      stub.reset()
      stub.lines = [...o.lines]
      stub.cut = o.cut ?? 0
      stub.failSend = o.failSend === true
      menu('report')
      const card = async (test: (el: Element) => boolean, what: string): Promise<Element> => {
        const deadline = performance.now() + 2000
        for (;;) {
          await frames()
          const el = document.querySelector('[data-report-card]')
          if (el && test(el)) return el
          if (performance.now() > deadline) throw new Error(`census: the report card never showed ${what}`)
        }
      }
      const open = await card((el) => el.hasAttribute('data-report-ready'), 'its preview')
      // Opening the card sends nothing and copies nothing: only Send and Copy do.
      if (stub.sent.length > 0 || stub.copied.length > 0) throw new Error('census: the report card sent or copied something as it opened')
      if (o.message !== undefined) typeIn(open.querySelector('[data-report-message]') as HTMLTextAreaElement, o.message)
      if (o.email !== undefined) typeIn(open.querySelector('[data-report-email]') as HTMLInputElement, o.email)
      await frames()
      if (o.press === 'send' || o.press === 'send-then-copy') {
        await click(open.querySelector('[data-report-send]') as HTMLButtonElement)
        const failing = o.failSend === true || o.refused === true
        await card((el) => (failing ? el.querySelector('[data-report-error]') !== null : el.getAttribute('data-report-card') === 'sent'), failing ? 'its refusal' : 'Sent')
        // A refused address is refused on the page: nothing reached main.
        if (o.refused && stub.sent.length > 0) throw new Error('census: the report card sent a report with an address it refused')
      }
      if (o.press === 'copy' || o.press === 'send-then-copy') {
        const copy = [...open.querySelectorAll('button')].find((b) => (b.textContent ?? '').trim() === REPORT_COPY)
        if (!copy) throw new Error('census: the report card has no Copy')
        await click(copy)
      }
    },
    close: escape
  }
}

/**
 * The first-run setup card (components/SetupScreen.tsx), opened through the
 * store as Help > Set Up… opens it, after `prepare` has put what it should
 * show: the helper's status, the speech models and the subject finder in the
 * store (so the card asks the bridge nothing over them), and the packs store's
 * listing. The model servers' answer is let land first, as `settingsWindow`
 * does, before `after` changes it. Closed by Escape, the card's own way out,
 * which writes "seen" as every close does.
 */
function setupCard(prepare: () => void, after?: () => void): Built {
  return {
    show: async () => {
      prepare()
      editor().setSetupOpen(true)
      const deadline = performance.now() + 2000
      for (;;) {
        await frames()
        if (document.querySelector('[data-setup-card]')) break
        if (performance.now() > deadline) throw new Error('census: the setup card never opened')
      }
      await editor().refreshDirector()
      after?.()
      await frames()
    },
    close: escape
  }
}

/** The asset library's listing (pack.ts BUILT_IN_MANIFEST's library pack) in a state, alone in the packs store. */
function setupLibrary(state: PackListing['state'], patch: Partial<ReturnType<typeof usePacks.getState>> = {}): void {
  const library = BUILT_IN_MANIFEST.packs.find((pack) => pack.group === 'library')
  if (!library) throw new Error('census: the built-in manifest has no library pack')
  packsAre({ packs: [{ ...library, state }], ...patch })
}

/** The subject finder's status as main answers it (salient.py's bytes, label and host), on disk or not. */
const subjectIs = (present: boolean): void =>
  useEditor.setState({ subjectModel: { present, bytes: HARNESS_SUBJECT_BYTES, label: SUBJECT_MODEL_LABEL, host: 'huggingface.co' }, subjectFetch: null })

/** The tallest face's refusal and failure: long, in the app's own plain words, as caughtError gives them. */
const SETUP_TALLEST_HELPER_ERROR = 'The AI helper could not be installed: the download stopped before it finished. Check the connection, then press Install again.'
const SETUP_TALLEST_PACK_ERROR = 'The asset library could not be installed: the download did not match what was expected, so nothing was changed. Try again.'
/** salient.py MODEL_BYTES: what the subject finder's press names (bridge.ts holds the same number). */
const HARNESS_SUBJECT_BYTES = 114_538_221

/** A ready helper whose speech models are all known (none on disk, Small chosen) and whose subject finder is not on disk. */
function setupReady(): void {
  editor().setHelperStatus(harnessReadyHelper())
  speechModelsAre({})
  subjectIs(false)
  setupLibrary({ kind: 'available' })
}

const menu = (command: string): void =>
  (window as unknown as { forgeMenu: (command: string) => void }).forgeMenu(command)
const fullScreen = (on: boolean): void =>
  (window as unknown as { forgeFullScreen: (on: boolean) => void }).forgeFullScreen(on)

/* ------------------------------------------------------------ building */

export interface Env {
  /** What the bridge's pickMedia made: three stills and one recorded video. */
  paths: string[]
}

interface Built {
  /** Something to do after the home is open: open an overlay, a picker, a drawer. */
  show?: () => Promise<void>
  /** Undo `show`, where leaving it would spill into the next scenario. */
  close?: () => Promise<void>
  ids?: Record<string, string>
}

interface Media {
  photos: MediaAsset[]
  video: MediaAsset
}

/**
 * The synthetic media, imported into the fresh project.
 *
 * The harness records its video without sound (bridge `asset()` sets hasAudio
 * only for audio), and half the clip editor — Sound, fades, Voice, Detach —
 * exists only for a clip that has some. So the video is marked as having it:
 * this is "a video with sound", which WINDOW.md §6 Step 0 asks for by name.
 */
async function media(env: Env): Promise<Media> {
  await editor().importAssets(env.paths)
  const assets = editor().project.assets
  const photos = assets.filter((a) => a.kind === 'image')
  const video = assets.find((a) => a.kind === 'video')
  if (photos.length < 3 || !video) {
    throw new Error(
      `census: the import made ${photos.length} photos and ${video ? 'a' : 'no'} video — expected three and one`
    )
  }
  editor().update((p) => ({
    ...p,
    assets: p.assets.map((a) => (a.id === video.id ? { ...a, hasAudio: true, name: 'census video' } : a))
  }))
  return { photos, video: { ...video, hasAudio: true, name: 'census video' } }
}

const clipById = (id: string): Clip => {
  const found = editor().project.clips.find((c) => c.id === id)
  if (!found) throw new Error(`census: clip ${id} is not on the timeline`)
  return found
}

/** The clips the last action added. */
function addedSince(before: Set<string>, what: string): string {
  const made = editor().project.clips.filter((c) => !before.has(c.id))
  if (made.length === 0) throw new Error(`census: ${what} added no clip`)
  return made[made.length - 1].id
}

/** Onto the first video (or audio) track with room, after what is there. */
function place(assetId: string): string {
  const before = new Set(editor().project.clips.map((c) => c.id))
  editor().addAssetToTimeline(assetId)
  return addedSince(before, `placing asset ${assetId}`)
}

function topVideoTrack(): string {
  const video = editor().project.tracks.filter((t) => t.kind === 'video' && !t.locked)
  const top = video[video.length - 1]
  if (!top) throw new Error('census: the project has no video track')
  return top.id
}

async function made(promise: Promise<string | null>, what: string): Promise<string> {
  const id = await promise
  if (!id) throw new Error(`census: ${what} returned no clip`)
  return id
}

function focus(clipId: string, offset = 5): void {
  editor().select(clipId)
  editor().setPlayhead(clipById(clipId).start + offset)
}

function patchClip(clipId: string, patch: Partial<Clip>): void {
  editor().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)) }))
}

async function photoClip(env: Env): Promise<{ m: Media; P: string }> {
  const m = await media(env)
  const P = place(m.photos[0].id)
  editor().select(P)
  editor().setPlayhead(10)
  return { m, P }
}

/** A photo with a shadow or a glow on it, its row in the dock brought into view: the overlap check asks what covers a control only where it can be seen. */
async function castClip(env: Env, shadow: ClipShadow, button: string): Promise<Built> {
  const { P } = await photoClip(env)
  editor().setShadow(P, { ...shadow })
  return {
    ids: { P },
    show: async () => {
      buttonByText((t) => t === button, `the dock’s ${button}`).parentElement!.scrollIntoView({ block: 'start' })
      await frames()
    }
  }
}

/** A photo as printed dots, its panel brought into view, with `panel` as what the store says of it. */
async function printedClip(env: Env, panel: (P: string) => Partial<ReturnType<typeof editor>>): Promise<Built> {
  const { P } = await photoClip(env)
  await editor().setPrintedDots(P, { cut: false })
  return {
    ids: { P },
    show: async () => {
      useEditor.setState(panel(P))
      await frames()
      document.querySelector('[data-print-panel]')?.scrollIntoView({ block: 'start' })
      await frames()
    }
  }
}

/**
 * The Director's result is drawn only while its ad is in the project
 * (Director.tsx: an Undo of the run, New or Open takes it): one clip of the
 * ad, a census photo under the Director's rule, nothing selected.
 */
async function directorAd(env: Env): Promise<void> {
  const m = await media(env)
  const P = place(m.photos[0].id)
  editor().update((p) => ({
    ...p,
    clips: p.clips.map((c) => (c.id === P ? { ...c, generatedBy: { rule: SPINE_RULE, reason: 'census' } } : c))
  }))
  editor().select(null)
}

/** The in and out marks, set in a clip's own frames. */
function marksOn(clipId: string, from: number, to: number): void {
  const { start } = clipById(clipId)
  editor().setRangeIn(start + from)
  editor().setRangeOut(start + to)
}

async function videoClip(env: Env): Promise<{ m: Media; V: string }> {
  const m = await media(env)
  const V = place(m.video.id)
  focus(V, 0)
  return { m, V }
}

/** The bridge's landscape video on the timeline, selected, on a 9:16 canvas: what the reframe offers to follow. */
async function landscapeTalk(env: Env): Promise<{ m: Media; V: string }> {
  const { m, V } = await videoClip(env)
  if (!((m.video.width ?? 0) > (m.video.height ?? 0))) {
    throw new Error(`census: the bridge's video is ${m.video.width}×${m.video.height}, not landscape`)
  }
  editor().setAspect('9:16')
  focus(V, 0)
  return { m, V }
}

/** A depth bake as the sidecar would leave it; `subject` makes the front plane a person. */
function bakeDepth(assetId: string, subject: boolean): void {
  editor().update((p) => ({
    ...p,
    parallax: {
      ...p.parallax,
      [assetId]: {
        width: 1600,
        height: 1067,
        separated: true,
        spread: 0.5,
        subject,
        layers: [
          { file: 'census-far.png', index: 0, depth: 0, coverage: 1 },
          { file: 'census-near.png', index: 1, depth: 1, coverage: 0.3 }
        ]
      }
    }
  }))
}

const SHAKE = { kind: 'shake' as const, amount: 0.15, hz: 12, decay: 0.5 }
const MOVE = { kind: 'kenburns' as const, direction: 'in' as const, amount: 0.15 }

function job(id: string, presetId: string, status: Job['status'], progress: number): Job {
  const now = Date.now()
  return {
    id,
    presetId,
    input: '',
    inputName: `census ${id}`,
    output: status === 'done' ? `/census/${id}.mp4` : '',
    params: {},
    status,
    progress,
    speed: null,
    error: null,
    startedAt: now - 8000,
    finishedAt: status === 'done' ? now - 1000 : null
  }
}

let silence: string | null = null

/** A sound file in the media, on the silent WAV, with or without sound as the probe would say. */
function censusAudio(id: string, name: string, hasAudio: boolean, fps: number): MediaAsset {
  return { id, path: silentWav(), name, kind: 'audio', durationFrames: 30 * fps, width: null, height: null, fps, hasVideo: false, hasAudio, size: 1 }
}

/** Beat sync's tile over files drawn for it. */
async function reel(face: ReelFace): Promise<Built> {
  await setReel(face, censusAudio('census-song', 'census song', true, editor().project.settings.fps))
  await frames()
  return { close: endReel }
}

/** A plain clip of a whole file at the start of a track. */
function placedClip(id: string, assetId: string, trackId: string, duration: number): Clip {
  return {
    id, assetId, trackId, start: 0, duration, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  }
}

/** One second of silence as a WAV blob, for a song the preview's audio element can actually open. */
function silentWav(seconds = 1, rate = 8000): string {
  if (silence) return silence
  const samples = seconds * rate
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples * 2, true)
  silence = URL.createObjectURL(new Blob([view.buffer], { type: 'audio/wav' }))
  return silence
}

/** Put entries into the catalog, as an installed pack would. Root '' so no tile asks the server for a file. */
function catalogWith(entries: CatalogEntry[]): void {
  useCatalog.setState({
    catalog: { version: 2, generatedAt: '', scannedFrom: '', entries } as unknown as NonNullable<
      ReturnType<typeof useCatalog.getState>['catalog']
    >,
    root: '',
    exists: true
  })
}

/** The Library's Graphics chip pressed, found inside the Library (its text is "Graphics" and the count: OUTPUT and the Transcript tile say "Graphics" too). */
async function graphicsDrawer(): Promise<void> {
  const chip = homeRoots('library')
    .flatMap((root) => [...root.querySelectorAll<HTMLButtonElement>('button')])
    .find((b) => (b.firstChild?.nodeValue ?? '').trim() === 'Graphics')
  if (!chip) throw new Error('census: the Library shows no Graphics chip')
  await click(chip)
  if (!document.querySelector('[data-library-graphic]')) throw new Error('census: the Graphics drawer opened with no tile')
  if (document.querySelectorAll('[data-library-graphic]').length !== LIBRARY_GRAPHICS.length) {
    throw new Error(`census: the Graphics drawer shows ${document.querySelectorAll('[data-library-graphic]').length} tiles, not ${LIBRARY_GRAPHICS.length}`)
  }
}

/** One of the Library's drawer chips pressed, found inside the Library by its label (the text before its count). */
async function libraryChip(label: string): Promise<void> {
  const chip = homeRoots('library')
    .flatMap((root) => [...root.querySelectorAll<HTMLButtonElement>('button')])
    .find((b) => (b.firstChild?.nodeValue ?? '').trim() === label)
  if (!chip) throw new Error(`census: the Library shows no ${label} chip`)
  await click(chip)
}

/** THROWS unless the Library shows these words as one line's whole text. */
function libraryShows(words: string): void {
  const shown = homeRoots('library').some((root) => [...root.querySelectorAll('div')].some((d) => (d.textContent ?? '').trim() === words))
  if (!shown) throw new Error(`census: the Library does not say ${JSON.stringify(words)}`)
}

/**
 * An empty drawer of an empty library (Round 8 item 7): its chip pressed, and
 * the line that says where its files come from read. The pack list is open by
 * itself on an empty library, so no Get button.
 */
function libraryEmptyDrawer(label: string, line: string): Built {
  catalogWith([])
  return {
    show: async () => {
      await libraryChip(label)
      libraryShows(line)
    }
  }
}

/**
 * The Props drawer (UI round 1, builds 4 and 5): its chip pressed, the block
 * that places props on spoken words, and the app's own pictures under it in
 * their groups, with one that is not the app's last, under More. `fresh` is a
 * new install: no library, so none of those, and the pack list under the
 * pictures, brought into view as its button brings it: below the fold no
 * check reads its buttons. THROWS unless what is drawn is that, in that order.
 */
function libraryProps(fresh = false): Built {
  const listed = [...appProps(), ...(fresh ? [] : [libraryProp()])]
  catalogWith(listed)
  return {
    show: async () => {
      await libraryChip('Props')
      const drawn = homeRoots('library').flatMap((root) => [...root.querySelectorAll('[data-place-props], [data-props-group], [draggable="true"]')])
      const blocks = drawn.filter((el) => el.hasAttribute('data-place-props'))
      if (blocks.length !== 1 || drawn[0] !== blocks[0]) throw new Error(`census: the Library's Props drawer shows ${blocks.length} Place props blocks over its pictures, not one`)
      const headings = drawn.filter((el) => el.hasAttribute('data-props-group')).map((el) => el.textContent ?? '')
      const wanted = groupedProps(listed).map((group) => group.label ?? '')
      if (headings.join() !== wanted.join()) throw new Error(`census: the Props drawer's headings are ${JSON.stringify(headings)}, not ${JSON.stringify(wanted)}`)
      const pictures = drawn.filter((el) => el.hasAttribute('draggable'))
      if (pictures.length !== listed.length) throw new Error(`census: ${pictures.length} pictures under the Place props block, not ${listed.length}`)
      if (!fresh) return
      const packs = homeRoots('library').flatMap((root) => [...root.querySelectorAll(`button[aria-label="${PACK_REFRESH_LABEL}"]`)])
      if (packs.length !== 1) throw new Error(`census: the Props drawer of a new install shows ${packs.length} pack lists, not one`)
      if (!(pictures[pictures.length - 1].compareDocumentPosition(packs[0]) & Node.DOCUMENT_POSITION_FOLLOWING)) throw new Error('census: the pack list is not under the props')
      const list = packs[0].closest('[data-packs-under]')
      const scroller = list?.parentElement
      if (!list || !scroller) throw new Error('census: the pack list has no box of its own under the props')
      list.scrollIntoView({ block: 'nearest' })
      await frames()
      const box = list.getBoundingClientRect()
      const around = scroller.getBoundingClientRect()
      // Half a pixel for the rounding of a scroll.
      if (box.height === 0 || box.top < around.top - 0.5 || box.bottom > around.bottom + 0.5) throw new Error(`census: the pack list is not in view: ${Math.round(box.top)} to ${Math.round(box.bottom)}, the drawer ${Math.round(around.top)} to ${Math.round(around.bottom)}`)
    }
  }
}

/** The app's own pictures and faces, whose files are in the repository: read as what the states below stand on needs them. */
const OWN_PROPS = import.meta.glob<string>('../../../../assets/app_props/*.png', { query: '?url', import: 'default' })
const OWN_FACES = import.meta.glob<string>('../../../../assets/fonts/{Anton-Regular,BricolageGrotesque-Bold}.ttf', { query: '?url', import: 'default' })
const FACE_NAMES: Record<string, string> = { Anton: 'Anton-Regular', 'Bricolage Grotesque': 'BricolageGrotesque-Bold' }

/** The catalogue as main reads it from the app's own folders, with what the posters are made of: their two faces, and every picture. */
async function ownCatalog(): Promise<void> {
  const url = async (files: Record<string, () => Promise<string>>, name: string): Promise<string> => {
    const [file] = Object.keys(files).filter((path) => path.endsWith(`/${name}`))
    if (!file) throw new Error(`census: ${name} is not in the repository`)
    // A whole address: mediaUrl takes anything else for a file of main's.
    return new URL(await files[file](), location.href).href
  }
  const props = await Promise.all(appProps().map(async (entry) => ({ ...entry, file: await url(OWN_PROPS, entry.file.split('/').pop()!) })))
  const faces = await Promise.all(
    Object.entries(FACE_NAMES).map(async ([family, name]) => ({
      id: `census-face-${name}`,
      kind: 'font' as const,
      name: family,
      file: await url(OWN_FACES, `${name}.ttf`),
      tags: [],
      meta: { family, source: 'bundled' } as CatalogEntry['meta']
    }))
  )
  catalogWith([...props, ...faces])
  // A face asked for before this page listed any had failed for good.
  useCatalog.setState((s) => ({ failedFonts: new Map(), fontsEpoch: s.fontsEpoch + 1 }))
}

/** What the Narration tile's states say. */
const POSTER_LINES = ['We opened our cafe in March', 'The light was perfect', 'Come and see us', 'She said yes']
const LONG_LINE = 'so last summer we kept working on this one small idea for a really long time and nobody wanted it but then one day somebody did and that was that'

const narrationPart = (selector: string): HTMLElement => only(document.querySelectorAll<HTMLElement>(`[data-narration] ${selector}`), `${selector} on the Narration tile`)

/** Every row's pictures found and printed, or its reason said: the tile asks for them once it is open. */
async function postersReady(): Promise<void> {
  const deadline = performance.now() + 30_000
  for (;;) {
    await frames()
    const { posterList, posterRow, posterPrint, posterCutting, personFetch } = editor()
    const { words, lines } = posterList()
    const ready = words.split('\n').filter(Boolean).every((line, i) => {
      const row = lines[i] && posterRow(line, lines[i])
      // While the person finder is fetched a video waits for it.
      return row && (row.ok ? row.poster.prints.every((want) => posterPrint(want)) : !('waits' in row) || personFetch !== null)
    })
    if (ready && posterCutting === null) break
    if (performance.now() > deadline) throw new Error('census: the posters of the Narration tile were never ready')
  }
  await frames()
}

/**
 * Narration's "My words, my photos" with these lines and photos, their posters
 * ready, then what `then` does. `lacks`: the photos cannot be cut out, for the
 * want of the subject finder or of the AI helper. `ai`: an AI model answers,
 * and picks the photos of Match photos.
 */
async function narration({ lines = POSTER_LINES, photos = [], lacks, ai, then }: { lines?: string[]; photos?: MediaAsset[]; lacks?: 'finder' | 'helper'; ai?: boolean; then?: () => Promise<void> }): Promise<Built> {
  await ownCatalog()
  const { status } = harnessHelper
  const forge = window.forge as unknown as Record<string, unknown>
  const { directorStatus, directorComplete } = forge
  if (ai) Object.assign(forge, { directorStatus: async () => STUB_READY, directorComplete: matchModel })
  // Cut out before, or the stand-in would ask for the AI helper this page has not.
  if (!lacks) for (const { path } of photos) harnessCutouts.mattes.add(path)
  // What a photo is cut out to is kept by its path for as long as the page is open: these are others.
  else editor().update((p) => ({ ...p, assets: p.assets.map((a) => (photos.some(({ id }) => id === a.id) ? { ...a, path: `${a.path}#${lacks}` } : a)) }))
  if (lacks === 'finder') {
    harnessHelper.status = harnessReadyHelper()
    editor().setHelperStatus(harnessReadyHelper())
    subjectIs(false)
  }
  editor().typePosterWords(lines.join('\n'))
  editor().settlePosters(true)
  return {
    show: async () => {
      if (lines.length === 0) await click(narrationPart('[data-narration-open]'))
      await postersReady()
      await then?.()
    },
    close: async () => {
      harnessHelper.status = status
      Object.assign(forge, { directorStatus, directorComplete })
    }
  }
}

/** The AI model of these states: each photo is something else to it, and it wants the first one for every line that may have it. */
async function matchModel({ images, user }: CompletionRequest): Promise<CompletionResult> {
  const answer = images ? { reasoning: '', words: `photo ${images[0]}`, people: 'none', shot: 'wide', mood: 'calm', product_visible: 'no', hero: 'usable' } : { word: 1, photo: user.startsWith('PHOTOS:') ? 1 : 0 }
  return { text: JSON.stringify(answer), model: 'stub', provider: 'ollama', truncated: false, promptTokens: 0, outputTokens: 0, durationMs: 0 }
}

/** One row of it opened, the one of the first line, and brought into view: its top, or its foot. */
async function narrationOpened(block: 'start' | 'end' = 'start'): Promise<void> {
  await click(narrationPart('[data-poster-row]:first-child [data-poster-open]'))
  narrationPart('[data-poster-picker]').scrollIntoView({ block })
  await frames()
}

/**
 * Its Timing fold unfolded, with the song or the voice it names on the
 * timeline (`none`: without one), and the thing that is in its way.
 */
interface TimedFace {
  by: Timing
  none?: true
  muted?: true
  beats?: (typeof harnessBeats)['does']
  /** What is not on this computer. */
  without?: 'helper' | 'model'
  /** The lines somebody says in the recording. Unset, nobody has read it yet. */
  said?: readonly string[]
  listening?: true
  /** Dragged onto its track: nobody has said what it is. */
  unnamed?: true
  /** Its file is not where it was. */
  gone?: true
  /** The song is over after five seconds: it is played again, or once. */
  short?: 'again' | 'once'
  /** What stands in the box; without a line the fold is not there. */
  lines?: string[]
  /** Photos of theirs, matched to the lines first, and a song beside the sound that nobody has named: all that the page can say at once. */
  photos?: MediaAsset[]
}
let timedFiles = 0

/** These lines said, a word every .3 s and a second between two. */
function spoken(assetId: string, lines: readonly string[]): Transcript {
  let at = 600
  const words = lines.flatMap((line) => {
    const own = line.split(' ').map((text) => ({ index: 0, text, startMs: (at += 300) - 300, endMs: at - 20, confidence: 0.9 }))
    at += 1000
    return own
  }).map((w, index) => ({ ...w, index }))
  return { assetId, language: 'en', model: 'harness speech model', durationMs: 30_000, words, segments: segmentIntoSentences(words) }
}

/** As a file that was dragged onto a track is: nobody has said that it is a song, and its track does not step back. */
const dragged = (p: Project): Project => ({ ...p, tracks: p.tracks.map(({ duck: _, ...track }) => track), posters: { ...p.posters!, songs: undefined } })

async function narrationTimed({ by, none, muted, beats = 'find', without, said, listening, unnamed, gone, short, lines = POSTER_LINES, photos }: TimedFace): Promise<Built> {
  const { update, setPosterTiming, setHelperStatus } = editor()
  if (by !== 'length' && !none) {
    const { fps } = editor().project.settings
    // Another file each time: what was read of one is kept for as long as the page is open.
    const id = `census-${by}-${(timedFiles += 1)}`
    const file = { ...censusAudio(id, by === 'song' ? 'A song.wav' : 'My voice.m4a', true, fps), ...(gone ? { offline: true } : {}), ...(short ? { durationFrames: 5 * fps } : {}) }
    update((p) => {
      const named = withSound({ ...p, assets: [...p.assets, { ...file, path: `${file.path}#${id}` }] }, file, unnamed ? 'song' : by, 0)
      if (!named) throw new Error('census: no track for the sound')
      const laid = unnamed ? dragged(named) : named
      return { ...laid, clips: muted ? laid.clips.map((c) => (c.assetId === id ? { ...c, muted: true } : c)) : laid.clips, transcripts: said ? { ...laid.transcripts, [id]: spoken(id, said) } : laid.transcripts }
    })
    if (listening) useEditor.setState({ transcribing: { [id]: { progress: 0.42 } } } as never)
    if (photos) {
      const song = censusAudio(`${id}-song`, 'A song.wav', true, fps)
      update((p) => {
        const laid = withSound({ ...p, assets: [...p.assets, { ...song, path: `${song.path}#${song.id}` }] }, song, 'song', 0)
        if (!laid) throw new Error('census: no track for the song beside it')
        return dragged(laid)
      })
    }
  }
  harnessBeats.does = beats
  setPosterTiming(by)
  editor().setPosterSongOnce(short === 'once')
  const built = await narration({
    lines,
    photos,
    ai: photos !== undefined,
    then: async () => {
      if (photos) await editor().matchPosterPhotos()
      if (without !== 'helper') {
        setHelperStatus(harnessReadyHelper())
        speechModelIs(without !== 'model')
      }
      if (lines.length === 0) return
      await click(narrationPart('[data-poster-timing] > button'))
      // And how long the second poster stays, in its row.
      if (by === 'length' || (!none && !unnamed && !gone && !muted && !without && !photos && beats === 'find')) {
        await click(narrationPart('[data-poster-row]:nth-child(2) [data-poster-open]'))
        narrationPart('[data-poster-seconds]').scrollIntoView({ block: 'end' })
        await frames()
      }
    }
  })
  return {
    ...built,
    close: async () => {
      await built.close?.()
      harnessBeats.does = 'find'
    }
  }
}

/** Three photos and two videos added in the tile, the first of these on the first poster, the other on none. */
async function narrationFilms(env: Env, { seconds = 12, person = { personModel: FINDER.here }, then }: { seconds?: number; person?: Partial<PersonFinderState>; then?: () => Promise<void> } = {}): Promise<Built> {
  const { photos } = await media(env)
  const { settings } = editor().project
  const films = await Promise.all([talkFilm('census-film-1', 'IMG_4127.MOV', seconds, settings), talkFilm('census-film-2', 'IMG_4131.MOV', 8, settings)])
  editor().update((p) => ({ ...p, assets: [...p.assets, ...films] }))
  const { personModel, personFetch } = editor()
  harnessHelper.status = harnessReadyHelper()
  editor().setHelperStatus(harnessReadyHelper())
  // It comes by itself with a first video, and so where it is not there that did not work.
  Object.assign(harnessPeople, { onDisk: person.personModel?.present === true, fail: true })
  useEditor.setState(person)
  const built = await narration({
    photos,
    then: async () => {
      editor().update((p) => ({ ...p, posters: { ...p.posters!, photos: [...photos.map((a) => a.id), ...films.map((a) => a.id)] } }))
      editor().setPosterPictures(editor().posterList().lines[0].id, [{ asset: films[0].id, from: 1.5 }])
      await postersReady()
      await then?.()
    }
  })
  return {
    ...built,
    close: async () => {
      await built.close?.()
      useEditor.setState({ personModel, personFetch })
    }
  }
}

const THREE_FILES = [{ name: 'IMG_4127.MOV', seconds: 96 }, { name: 'IMG_4131.MOV', seconds: 12, on: false }, { name: 'IMG_4140.MOV', seconds: 9, on: false }]

/** "My video" in one of its states: its page opened by its card, the pictures of its rows there. `model`: whether the speech model is on this computer. */
const PAUSES = { at: 'found', count: 22, seconds: 22.6 } as const
async function talk(face: TalkFace, { model = true, then }: { model?: boolean; then?: () => Promise<void> } = {}): Promise<Built> {
  await ownCatalog()
  if (face.at !== 'no-helper' && face.at !== 'starting') {
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(model)
  }
  const { ready, undo } = await setTalk(face)
  return {
    show: async () => {
      await click(narrationPart('[data-narration-video]'))
      await ready()
      await then?.()
      await frames()
      await ready()
      await frames()
    },
    close: async () => undo()
  }
}

/** The row of a line that gets this, the `nth` of them, opened and brought into view. */
async function talkOpened(gets: Gets, nth: number): Promise<void> {
  const row = document.querySelectorAll<HTMLElement>(`[data-narration] [data-talk-gets="${gets}"]`)[nth]
  if (!row) throw new Error(`census: no row ${nth} on My video gets ${gets}`)
  await click(row.querySelector<HTMLElement>('[data-poster-open]')!)
  row.scrollIntoView({ block: 'start' })
  await frames()
}

async function narrationBuilt(): Promise<void> {
  await editor().buildPosters()
  if (!editor().project.clips.some((c) => c.poster)) throw new Error(`census: the posters were not built: ${editor().notices.map((n) => n.text).join(' ') || 'no word why'}`)
  await frames()
}

/** The app's own props as the scan lists them, by an absolute path. No file is asked for: catalogWith's root is ''. */
function appProps(): CatalogEntry[] {
  return APP_PROP_FILES.map((file) => ({
    id: `census-prop-${file}`,
    kind: 'prop' as const,
    name: file.replace('.png', '').replace(/_/g, ' '),
    file: `/census/${APP_PROPS_FOLDER}/${file}`,
    tags: [],
    meta: {} as CatalogEntry['meta']
  }))
}

/** A prop that is not the app's: the library pack's one with a name of its own. */
const libraryProp = (): CatalogEntry => ({
  id: 'census-prop-library',
  kind: 'prop',
  name: 'holographic badge',
  file: 'props_3d/holographic_badge_3d.png',
  tags: [],
  meta: {} as CatalogEntry['meta']
})

function stickers(n: number): CatalogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `census-sticker-${i}`,
    kind: 'sticker' as const,
    name: `census sticker ${i}`,
    file: `stickers/census-${i}.mp4`,
    tags: [],
    meta: {
      form: 'clip',
      matte: '',
      category: i % 2 === 0 ? '01_Census_Faces' : '02_Census_Reactions',
      width: 100,
      height: 100,
      durationMs: 1000,
      loops: false,
      hasAudio: false
    } as unknown as CatalogEntry['meta']
  }))
}

function transitions(n: number): CatalogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `census-transition-${i}`,
    kind: 'transition' as const,
    name: `census transition ${i}`,
    file: `transitions/census-${i}.png`,
    tags: [],
    meta: { maskType: 'image', group: 'census' } as CatalogEntry['meta']
  }))
}

function sfx(n: number): CatalogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `census-sfx-${i}`,
    kind: 'sfx' as const,
    name: `census sfx ${i}`,
    file: `sfx/census-${i}.wav`,
    tags: [],
    meta: { durationMs: 800 } as unknown as CatalogEntry['meta']
  }))
}

/** A pack as the list from main describes one. Nothing here is fetched: the list is set, never loaded. */
function pack(id: string, state: PackListing['state']): PackListing {
  return {
    id: `census-${id}`,
    name: `Census ${id}`,
    summary: `census pack, ${id}`,
    group: 'stickers',
    version: 2,
    url: '',
    sha256: '',
    bytes: 1_000_000,
    state
  } as PackListing
}

function packsAre(patch: Partial<ReturnType<typeof usePacks.getState>>): void {
  usePacks.setState({ loaded: true, loading: false, error: null, inFlight: new Map(), failed: new Map(), ...patch })
}

/** One installed pack alone in the list, and its Remove pressed in the Library: the row's question, then Keep it to put it back. THROWS when the question does not come or does not go. */
function packRemoveAsked(installed: PackListing): Built {
  packsAre({ packs: [installed] })
  const inLibrary = (words: string): HTMLButtonElement => {
    const found = homeRoots('library')
      .flatMap((root) => [...root.querySelectorAll<HTMLButtonElement>('button')])
      .find((b) => (b.textContent ?? '').trim() === words)
    if (!found) throw new Error(`census: the pack list shows no ${words} button`)
    return found
  }
  return {
    show: async () => {
      await click(inLibrary('Remove'))
      if (!document.querySelector(`[data-pack-ask="${installed.id}"]`)) throw new Error('census: Remove on a pack did not ask first')
    },
    close: async () => {
      await click(inLibrary('Keep it'))
      if (document.querySelector('[data-pack-ask]')) throw new Error('census: Keep it left the pack row asking')
    }
  }
}

/** The URL tile's form, as the store holds it; opening the `url` home shows it. */
async function youtube(patch: Parameters<ReturnType<typeof useEditor.getState>['setIngest']>[0]): Promise<void> {
  editor().setIngest(patch)
}

/**
 * A link in the URL tile and Get transcript pressed through the store, against
 * the bridge's stubs (CLIPS.md §3b.8), ending in `status`. The transcript, when
 * there is one.
 */
async function linkFetched(url: string, status: UrlSourceStatus): Promise<Transcript | null> {
  await youtube({ url })
  await editor().getTranscript()
  const source = editor().urlSource
  if (!source || source.status !== status) {
    throw new Error(`census: Get transcript on ${url} came to ${source?.status ?? 'nothing'}, not ${status}`)
  }
  return source.transcript
}

/**
 * Choose pressed through the store: the bridge's picker answers with one
 * "talk recording" (bridge.ts `talkFile`), imported and made the URL tile's
 * source. The file's id.
 */
async function fileChosen(): Promise<string> {
  await withTimeout(editor().chooseSourceFile(), 30_000, "the bridge's one-file pickMedia")
  const id = editor().tileFile?.assetId
  if (!id || !editor().project.assets.some((a) => a.id === id)) throw new Error('census: Choose made no file the URL tile’s source')
  return id
}

/**
 * A video clip whose transcript is the harness's Hindi and Telugu clusters
 * (graphicCheck.ts INDIC_CLUSTERS), one word each, inside the clip's window:
 * a track captionRoute answers `indic` for. Throws when it does not, so a
 * state read without it is never clean for the wrong reason.
 */
async function indicCaptionTrack(env: Env): Promise<{ V: string }> {
  const { m, V } = await videoClip(env)
  const assetId = m.video.id
  const words = INDIC_CLUSTERS.map((text, index) => ({ index, text, startMs: index * 150, endMs: index * 150 + 140, confidence: 1 }))
  const last = words[words.length - 1]
  editor().update((p) => ({
    ...p,
    transcripts: {
      ...p.transcripts,
      [assetId]: {
        assetId,
        language: 'hi',
        model: 'census',
        durationMs: last.endMs,
        words,
        segments: [{ id: 's0', startMs: 0, endMs: last.endMs, text: INDIC_CLUSTERS.join(' '), wordStart: 0, wordEnd: words.length - 1 }]
      }
    }
  }))
  if (!captionRoute(editor().project).indic) throw new Error('census: the cluster transcript is not read as a Hindi or Telugu caption track')
  return { V }
}

/** The helper able to transcribe and the small speech model on disk, as the store hears it (nothing is transcribed). */
function fileCanTranscribe(): void {
  editor().setHelperStatus(harnessReadyHelper())
  speechModelIs(true)
}

/**
 * The chosen file with words: the harness talk's twelve made-up rows (fetched
 * from the bridge's link, as `linkWords`) written as the project's transcript
 * of the file, as Whisper's landing writes one; the box's link cleared again.
 * Whisper itself through the bridge's stub is `__forgeTileFileCheck`'s.
 */
async function fileWords(): Promise<Transcript> {
  const talk = await linkWords()
  const id = await fileChosen()
  const words: Transcript = { ...talk, assetId: id, model: 'harness speech model' }
  editor().update((p) => ({ ...p, transcripts: { ...p.transcripts, [id]: words } }))
  return words
}

/** `fileWords`, answering the file's id. */
async function fileWordsId(): Promise<string> {
  const words = await fileWords()
  return words.assetId
}

/**
 * The talk's three cards each clipped, their records filled in as
 * 'link-best-clips-clipped' fills one, with step 4 reading `lines` in turn
 * (the captions choice's lines, the clip maker's lane 3), the music step
 * `music`'s lines in turn (lane 4; Off when not given) and the transitions
 * step `blends`' (lane 4, piece 2; Off when not given). Each record's clip is
 * a real clip on the timeline: a record whose clip is not there is not shown.
 */
async function clippedWithCaptionLines(
  env: Env,
  lines: readonly string[],
  music: readonly { state: CardStepState; text: string }[] = [],
  blends: readonly { state: CardStepState; text: string }[] = []
): Promise<Built> {
  const { video } = await media(env)
  await linkWords()
  await editor().analyseBestClips()
  const source = editor().urlSource
  const cards = editor().bestClips.last?.result.cards ?? []
  if (!source || cards.length < lines.length) throw new Error(`census: Analyse on the bridge’s talk gave ${cards.length} cards, not ${lines.length}`)
  const records: Record<string, ReturnType<typeof newCardRecord>> = {}
  lines.forEach((line, i) => {
    const clipId = place(video.id)
    let record = newCardRecord(cardKey(source.linkKey, cards[i]), source.linkKey, cards[i], { reframe: true, shape: 'set', captions: true, projectId: editor().project.id ?? null })
    record = { ...withStep(record, 'download', 'done', STEP_TEXT.landed), clipId }
    record = withStep(record, 'reframe', 'skipped', STEP_TEXT.reframeNoHelper)
    record = withStep(record, 'captions', 'done', line)
    record = withStep(record, 'graphics', 'done', STEP_TEXT.graphicsNone)
    const tune = music[i] ?? { state: 'skipped', text: STEP_TEXT.musicOff }
    record = withStep(record, 'music', tune.state, tune.text)
    const blend = blends[i] ?? { state: 'skipped', text: STEP_TEXT.transitionsOff }
    record = withStep(record, 'transitions', blend.state, blend.text)
    records[record.key] = record
  })
  useEditor.setState({ bestClipsClipped: records })
  return {}
}

/**
 * A song chosen in Best clips' row for the census (the clip maker's lane 4):
 * made up, never a file, its name the chip's longest reading — wide capitals,
 * cut in the middle to `chipName`'s fourteen characters.
 */
const CENSUS_SONG: MusicSong = { path: '/harness/census/MMWW MMWW WEDDING MEDLEY WWMM.wav', name: 'MMWW MMWW WEDDING MEDLEY WWMM.wav', durationMs: 20_000 }

/** The music step's lines for these outcomes, as the step writes them. */
const musicLines = (outcomes: readonly MusicOutcome[]): { state: CardStepState; text: string }[] => outcomes.map((o) => musicStepLine(o))

/** The transitions step's lines for these outcomes, as the step writes them (the clip maker's lane 4, piece 2). */
const blendLines = (outcomes: readonly TransitionOutcome[]): { state: CardStepState; text: string }[] => outcomes.map((o) => transitionsStepLine(o))

/** The twelve-row talk's transcript, fetched. */
async function linkWords(): Promise<Transcript> {
  const t = await linkFetched(HARNESS_LINKS.talk, 'ready')
  if (!t) throw new Error('census: the bridge’s talk has no transcript')
  return t
}

/**
 * Clip download pressed on rows 3 to 6 of the talk, then its job's end
 * written through the store as `settleLinkClip` writes it (fine-tuning Round
 * 6, item 6): the harness's downloads never land or fail (bridge.ts
 * `harnessStartIngest`), so the record is set on the job Clip it started.
 */
async function linkClipEnded(end: Omit<LinkClipJob, 'id'>): Promise<void> {
  editor().setUrlRun(runFromRows(await linkWords(), 2, 5))
  await editor().clipItFromLink()
  const source = editor().urlSource
  if (!source?.clipped || source.clipJob?.state !== 'running') throw new Error('census: Clip download started no job')
  const back = end.state === 'failed' || end.state === 'stopped'
  useEditor.setState({ urlSource: { ...source, clipJob: { ...end, id: source.clipJob.id }, ...(back ? { clipped: false } : {}) } })
}

/**
 * "Transcribe with Whisper" held for `url` (the talk's by default) at `stage`
 * through the store, the talk's link in the box, the helper able to
 * transcribe and the speech model on disk: what the stub passes through too
 * fast to look at. Nothing is pressed and nothing is downloaded.
 */
async function linkListening(stage: 'meta' | 'sound' | 'words', progress: number | null = null, url: string = HARNESS_LINKS.talk): Promise<void> {
  const link = parseLink(url)!
  await youtube({ url: link.url })
  fileCanTranscribe()
  // yt-dlp known to be there (the bridge says it is not): the reading stage's line is "Reading the link…"; the
  // -tool recipes say otherwise (Round 6, item 8).
  useEditor.setState({ linkListen: { linkKey: linkCacheKey(link), url: link.url, stage, progress }, linkTool: { ready: true } })
}

/**
 * The talk's link with words the speech model made, as `transcribeLink`'s
 * landing writes them: the talk's twelve made-up rows (fetched from the
 * bridge's captions for their shape), the speech model's name, no track,
 * `bySpeechModel`. The helper able to transcribe and the model on disk.
 */
async function linkHeard(): Promise<Transcript> {
  const talk = await linkWords()
  const heard: Transcript = { ...talk, model: 'harness speech model' }
  fileCanTranscribe()
  useEditor.setState((s) => (s.urlSource ? { urlSource: { ...s.urlSource, transcript: heard, tracks: [], bySpeechModel: true, run: null, anchorRow: null, clipped: false } } : {}))
  return heard
}

/**
 * A failure as it used to reach the screen (docs/BETA.md R2 item 5): Electron's
 * wrapping, a class name and Windows' exit code for a Python that is not
 * there. Whisper's failed state (link-listen-failed) shows it through
 * plainError, PLAIN_HELPER_NO_START, where the raw one stood.
 */
export const HARNESS_RAW_FAILURE = "Error invoking remote method 'asr:transcribe': SidecarError: The AI helper stopped (code 9009)"

/**
 * The failure whose plain sentence is the LONGEST plainError writes
 * (PLAIN_NO_ANSWER, 147 characters; tests/errorText.test.ts holds that it is
 * the longest): Node's bare "fetch failed" from the captions fetch. The link's
 * failed state (link-failed) shows it, so the narrow tile is read at its most
 * lines. A main sentence kept as written may run to 240 characters; none is
 * shown here.
 */
export const HARNESS_LONGEST_FAILURE = "Error invoking remote method 'ingest:captions': TypeError: fetch failed"

/**
 * The talk's link in the box with its fetch held at `status` — the states the
 * stubs pass through too fast to look at. yt-dlp is known to be there (the
 * bridge's status says it is not), so reading says "Reading the link…"; the
 * -tool recipes set it otherwise (Round 6, item 8).
 */
async function linkAt(status: UrlSourceStatus, error: string | null = null): Promise<void> {
  const link = parseLink(HARNESS_LINKS.talk)!
  await youtube({ url: link.url })
  useEditor.setState({
    linkTool: { ready: true },
    urlSource: {
      linkKey: linkCacheKey(link),
      url: link.url,
      meta: null,
      fetchedAt: null,
      transcript: null,
      tracks: [],
      language: null,
      status,
      error,
      run: null,
      anchorRow: null,
      clipped: false
    }
  })
}

/**
 * The settings window on a page (null: its six cards), opened through the store
 * as the header's gear and the pointers open it — after `prepare` has put the
 * state it should show, and with `config` changing what the model servers offer.
 *
 * AI models asks the model servers again when it is drawn. Its answer is let
 * land first and then asked for once more, in order, so neither can arrive after
 * `config` and overwrite it. Closed by Escape, which is the window's own way out.
 */
function settingsWindow(
  page: SettingsPageId | null,
  options: {
    prepare?: () => void
    config?: (c: PublicDirectorConfig) => void
    /** The OpenAI-shaped server's reason, as main's status would give it (the bridge's server never answers). */
    openaiReason?: string
    /** Every server's row instead of the bridge's, as main's status would give them. */
    status?: LlmStatus[]
  } = {}
): Built {
  return {
    show: async () => {
      options.prepare?.()
      if (page === null) editor().setSettingsOpen(true)
      else editor().openSettingsAt(page)
      await frames()
      await editor().refreshDirector()
      // The Updates row and About ask main for the version and the switch when drawn: its answer landed before anything is counted.
      await editor().refreshUpdateInfo()
      const current = editor().directorConfig
      if (!current) throw new Error('census: the settings window has no model config')
      if (options.config) {
        const next = { ...current, ollama: { ...current.ollama }, openai: { ...current.openai } }
        options.config(next)
        useEditor.setState({ directorConfig: next })
      }
      if (options.status) useEditor.setState({ directorStatus: options.status })
      if (options.openaiReason) {
        const reason = options.openaiReason
        useEditor.setState({
          directorStatus: (editor().directorStatus ?? []).map((p) =>
            p.id === 'openai' ? { ...p, kind: 'hosted' as const, label: 'Hosted API', ready: false, reason } : p
          )
        })
        await frames()
      }
    },
    close: escape
  }
}

/** A server's row, as main's status gives it. */
const AI_ROW = {
  ollama: { id: 'ollama', label: 'Ollama (on this machine)', kind: 'local', ready: true, reason: null },
  local: { id: 'openai', label: 'Local server (LM Studio, llama.cpp)', kind: 'local', ready: true, reason: null },
  hosted: { id: 'openai', label: 'Hosted API', kind: 'hosted', ready: true, reason: null }
} as const satisfies Record<string, LlmStatus>

/** Auto, with a hosted server in use and LM Studio kept beside it, whose row is `kept`. */
const autoWithKept = (kept: LlmStatus): Built =>
  settingsWindow('ai', {
    config: (c) => {
      c.other = { side: 'lmstudio', baseUrl: c.openai.baseUrl, model: 'census-model' }
      c.openai = { baseUrl: 'https://census.invalid/v1', model: 'census', hasKey: true, keyGoes: true }
    },
    status: [AI_ROW.ollama, AI_ROW.hosted, kept]
  })

/** Settings > AI models with a key typed and not saved. */
const typingAKey = (built: Built): Built => ({
  ...built,
  show: async () => {
    await built.show?.()
    await frames()
    const box = document.querySelector<HTMLInputElement>('[data-settings-card] input[type="password"]')
    if (!box) throw new Error('census: AI models has no key box')
    typeIn(box, 'census')
    await frames()
  }
})

/** The setup card's model servers with Hosted chosen by name, and `reason` why it is not ready. */
const hostedChosen = (reason: string): void => {
  const config = editor().directorConfig
  if (!config) throw new Error('census: the setup card has no model config')
  useEditor.setState({
    directorConfig: { ...config, provider: 'openai', openai: { ...config.openai, baseUrl: 'https://census.invalid/v1', hasKey: true } },
    directorStatus: [AI_ROW.ollama, { ...AI_ROW.hosted, ready: false, reason }]
  })
}

/** LM Studio in use and a hosted server kept, which Auto does not ask. */
const hostedKept = (c: PublicDirectorConfig): void => {
  c.other = { side: 'hosted', baseUrl: 'https://census.invalid/v1', model: 'census' }
}

/**
 * A ready AI helper as an installed pack reports it: every method the
 * manifest expects, every self-test group ok. What the bridge's own page never
 * reaches (its helper fails by design); the bridge's stub builds it, so the
 * census and `__forgeHelperPackCheck` read one status (bridge.ts `harnessHelper`).
 */
function harnessReadyHelper(): SidecarStatus {
  return harnessHelperStatus('ready')
}

/**
 * The three speech models as `asr.model` answers for each (on disk or not, each
 * model's bytes from the shared table, as the bridge's stub has them), and the
 * choice: every model known, so Settings > Voice models asks nothing over them.
 */
const speechModelsAre = (onDisk: Partial<Record<SpeechModelName, boolean>>, choice: SpeechModelName = 'small'): void => {
  const speechModels = Object.fromEntries(
    SPEECH_MODEL_NAMES.map((model) => [
      model,
      { present: onDisk[model] === true, bytes: speechModelPin(model).bytes, label: SPEECH_MODEL_LABEL, host: SPEECH_MODEL_HOST, model }
    ])
  ) as Record<SpeechModelName, SpeechModelStatus>
  useEditor.setState({ speechModels, speechChoice: choice, speechModel: speechModels[choice] })
}

/** Small chosen, on disk or not; Medium and Large not on disk. */
const speechModelIs = (present: boolean): void => speechModelsAre({ small: present })

/** A fetch in flight of `model`, at 42 %. */
const speechFetching = (model: SpeechModelName): void => useEditor.setState({ speechFetch: { progress: 0.42, model } })

/** The AI helper's install in EXPORT's list as main broadcasts it, presetId 'helper': downloading, with no helper up. */
function helperInstalling(): Job {
  const total = packBytes(HARNESS_HELPER_PACK)
  return {
    ...job('census-helper', HELPER_PRESET, 'running', 0.2),
    inputName: HELPER_JOB_INPUT,
    params: { kind: 'install' },
    speed: downloadingText(Math.round(total * 0.4), total, 4.2 * 1024 * 1024)
  }
}

/** The Media pool with the synthetic media, the helper able to transcribe and the speech model not on disk. */
async function poolWithoutSpeechModel(env: Env): Promise<Built> {
  await media(env)
  editor().setHelperStatus(harnessReadyHelper())
  speechModelIs(false)
  return {}
}

/** Settings > AI helper, its row in a state of the bridge's stub. */
function helperRowIn(status: SidecarStatus, extra?: () => void): Built {
  return settingsWindow('helper', {
    prepare: () => {
      editor().setHelperStatus(status)
      extra?.()
    }
  })
}

/** Settings > Voice models with a ready helper, Small on disk or not. */
function speechLinesWith(small: boolean, extra?: () => void): Built {
  return settingsWindow('voice', {
    prepare: () => {
      editor().setHelperStatus(harnessReadyHelper())
      speechModelIs(small)
      extra?.()
    }
  })
}

/**
 * One recipe per `needs` value: the state a row's control appears in.
 *
 * Every recipe starts from `fresh()` — a new project, nothing imported or
 * selected, the store and catalog as the page had them — because several rows
 * are only on screen when something is ABSENT (the empty pool, "No music on
 * the timeline", "Nothing transcribed yet"), and building one big scenario
 * makes them vanish.
 */
/**
 * The census video on the timeline, selected, with a run of Find graphics
 * landed on it (CLIPS.md §6.6) from the stub transcript of `source`; `link`
 * makes the video a link's asset with a channel, as Clip it's are.
 */
async function graphicsRun(env: Env, source: HarnessWordSource, link: boolean): Promise<Built> {
  const { m, V } = await videoClip(env)
  if (link) {
    const pageUrl = 'https://example.invalid/watch?v=census'
    editor().update((p) => ({
      ...p,
      assets: p.assets.map((a) =>
        a.id === m.video.id
          ? {
              ...a,
              credit: {
                source: 'link' as const,
                title: 'A census talk',
                author: 'Census Channel',
                pageUrl,
                line: `A census talk — Census Channel, ${pageUrl}`,
                attributionRequired: true,
                fetchedAt: new Date(0).toISOString()
              }
            }
          : a
      )
    }))
  }
  let placed: string[] = []
  editor().update((p) => {
    const out = harnessGraphicsRun(p, V, source)
    placed = out.placed
    return out.project
  })
  for (const id of placed) await editor().rebakeGraphic(id)
  focus(V, 0)
  return { ids: { V } }
}

/**
 * A "My look" state (OUTPUT, docs/CLIPS.md §10): `build` runs through the
 * store's own look actions on the harness bridge's in-memory settings and
 * look file, and `close` puts both back, since `fresh` restores the store
 * but not the bridge. Assumes the page has no saved look of its own (a
 * freshly loaded harness page has none): the 'none' rows count the empty
 * section's line.
 */
async function lookState(build: () => Promise<void>): Promise<Built> {
  const setting = (await window.forge.getSettings())[LOOKS_SETTING]
  const file = { text: harnessLookFile.text, name: harnessLookFile.name, writes: harnessLookFile.writes, cancel: harnessLookFile.cancel }
  const close = async (): Promise<void> => {
    await window.forge.setSetting(LOOKS_SETTING, setting)
    Object.assign(harnessLookFile, file, { failWrite: false })
  }
  try {
    await build()
  } catch (err) {
    await close()
    throw err
  }
  return { close }
}

/** A look file's text, written by hand: what a stranger's file may hold. */
const lookText = (captions: Record<string, unknown>, graphics: Record<string, unknown>, header: Record<string, unknown> = {}): string =>
  JSON.stringify({ kind: LOOK_KIND, schema: LOOK_SCHEMA, name: 'Census look', author: '', version: 1, licence: '', ...header, captions, graphics })

/** The look file holds `text`, and Import a look reads it. */
async function importText(text: string): Promise<void> {
  harnessLookFile.put(text)
  await editor().importLookFile()
}

const RECIPES: Record<string, (env: Env) => Promise<Built>> = {
  /* nothing at all: a new, empty project */
  none: async () => ({}),
  /*
   * The fold-out panel's Transcript tab asked for the selected clip's words,
   * with no clip selected and no link: its empty line for the clip. Asked
   * through the store as the Transcript tile's toggle asks; the home then
   * opens the tab and keeps the words.
   */
  'foldout-clip-words': async () => {
    editor().openFoldout('transcript', 'clip')
    return {}
  },
  /*
   * Both transcripts there (the clip maker's layout, piece 3): the talk's
   * words ready in the URL tile's box AND the census video selected on the
   * timeline. The Transcript tab then shows the asked one (the link's, as a
   * window starts) with its two-way switch at the top: "The link" pressed,
   * "The selected clip" one click away.
   */
  'foldout-both-words': async (env) => {
    await linkWords()
    const { V } = await videoClip(env)
    return { ids: { V } }
  },

  /*
   * States the harness cannot reach; their rows are marked harnessOnly:
   * false and skipped. The recipes refuse rather than build nothing, so a row
   * that loses its flag fails loudly instead of being "found" in an empty project.
   */
  'render-crash': async () => {
    throw new Error('the crash screen needs a component to throw while rendering')
  },
  'canvas-drawn': async () => {
    throw new Error('this text is painted on the preview canvas, where no DOM query can read it')
  },
  'screen-card-frames-failed': async () => {
    throw new Error('the frames note needs the preview’s pull of a recording to fail, and here the bridge refuses every pull, so whether it shows depends on when the Preview first draws the card; read it in the development app')
  },
  'graphic-drawn-flat': async () => {
    throw new Error('the drawn-flat note needs WebGL missing, and the harness’s WebGL starts; the compositor option pretends it missing and reads it')
  },

  /*
   * The settings window's six cards and each page, as the harness has them:
   * the bridge's AI helper has failed by design (bridge.ts sidecarStatus), so
   * AI helper says "Not running" and Voice models that it needs it.
   */
  'settings-cards': async () => settingsWindow(null),
  'settings-ai': async () => settingsWindow('ai'),
  'settings-voice': async () => settingsWindow('voice'),
  /* Voice models while the AI helper is not installed, and in the moment it starts */
  'settings-voice-absent': async () => settingsWindow('voice', { prepare: () => editor().setHelperStatus(harnessHelperStatus('absent')) }),
  'settings-voice-starting': async () => settingsWindow('voice', { prepare: () => editor().setHelperStatus(null) }),
  /* Voice models on a computer the AI helper is not built for */
  'settings-voice-unsupported': async () => settingsWindow('voice', { prepare: () => editor().setHelperStatus(harnessHelperStatus('unsupported')) }),
  'settings-helper': async () => settingsWindow('helper'),
  // A ready helper, and what main says of the two parts that have no press of their own there.
  'settings-helper-parts': async () =>
    helperRowIn(harnessReadyHelper(), () => {
      const part = { label: 'census', host: 'census.invalid' }
      useEditor.setState({ splitModel: { ...part, present: true, bytes: 59_074_342 } })
      editor().setReframeModel({ ...part, present: false, bytes: 1_083_786 })
      useEditor.setState({ personModel: FINDER.not })
    }),
  /* Telegram: every state a phone can be in (phoneStates.ts); an installed app is at 'closed', and there alone the card says "soon" */
  'settings-telegram': async () => telegram('off'),
  'settings-telegram-closed': async () => telegram('closed'),
  'settings-telegram-checking': async () => telegram('checking'),
  'settings-telegram-not-a-key': async () => telegram('not-a-key'),
  'settings-telegram-refused': async () => telegram('refused'),
  'settings-telegram-webhook': async () => telegram('webhook'),
  'settings-telegram-no-answer': async () => telegram('no-answer'),
  'settings-telegram-not-saved': async () => telegram('not-saved'),
  'settings-telegram-digits': async () => telegram('digits'),
  'settings-telegram-digits-wrong': async () => telegram('digits-wrong'),
  'settings-telegram-digits-over': async () => telegram('digits-over'),
  'settings-telegram-digits-tries': async () => telegram('digits-tries'),
  'settings-telegram-digits-unreached': async () => telegram('digits-unreached'),
  'settings-telegram-on': async () => telegram('on'),
  'settings-telegram-starting': async () => telegram('starting'),
  'settings-telegram-unreached': async () => telegram('unreached'),
  'settings-telegram-key-ended': async () => telegram('key-ended'),
  'settings-telegram-taken': async () => telegram('taken'),
  'settings-telegram-disk': async () => telegram('disk'),
  'settings-telegram-unreadable': async () => telegram('unreadable'),
  'settings-telegram-blocked': async () => telegram('blocked'),
  'settings-telegram-twice': async () => telegram('twice'),
  'settings-telegram-reading': async () => telegram('reading'),
  'settings-telegram-waiting': async () => telegram('waiting'),
  'settings-telegram-stay': async () => telegram('stay'),
  'settings-telegram-battery': async () => telegram('battery'),
  'settings-telegram-stay-idle': async () => telegram('stay-idle'),
  'settings-telegram-no-switch': async () => telegram('no-switch'),
  'settings-telegram-hosted': async () => telegram('hosted'),
  'settings-telegram-no-ai': async () => telegram('no-ai'),
  'settings-telegram-left-behind': async () => telegram('left-behind'),
  'settings-telegram-longest': async () => telegram('longest'),
  'settings-telegram-disconnect': async () => telegram('on', '[data-phone-disconnect]'),
  'settings-cards-closed': async () => settingsWindow(null, { prepare: () => editor().setPhoneStatus(PHONE_STATES.closed) }),
  'settings-security': async () => settingsWindow('security'),
  /* Privacy opened: where a phone can be connected, where none can, and at its longest: an Ollama at another address, and a hosted server the saved key goes to */
  'settings-security-privacy': async () => unfolded(settingsWindow('security'), 'privacy'),
  'settings-security-privacy-closed': async () => unfolded(settingsWindow('security', { prepare: () => editor().setPhoneStatus(PHONE_STATES.closed) }), 'privacy'),
  'security-ai-elsewhere': async () =>
    unfolded(
      settingsWindow('security', {
        config: (c) => {
          c.ollama.baseUrl = 'http://ollama.census.invalid:11434'
          c.openai = { baseUrl: 'https://census.invalid/v1', model: 'census', hasKey: true, keyGoes: true }
        }
      }),
      'privacy'
    ),
  /* Files: Clear's question, what it says after, and each reason there is nothing to press */
  'settings-files-asked': async () => filesPressed(['Clear']),
  'settings-files-cleared': async () => filesPressed(['Clear', 'Clear them']),
  'settings-files-preview': async () => filesPressed(['Clear', 'Clear them'], (stub) => (stub.busy = 'preview')),
  'settings-files-in-use': async () => filesPressed(['Clear'], (stub) => (stub.sizes.working.free = 0)),
  'settings-files-export': async () =>
    filesPressed([], undefined, () => editor().setExportPreparing({ id: '0123456789ab', name: 'census-9x16.mp4', stage: 'cards', done: 3, total: 12 })),
  'settings-about': async () => settingsWindow('about'),
  'settings-about-licences': async () => unfolded(settingsWindow('about'), 'licences'),
  /* the contact card after its Copy: done, and refused */
  'settings-contact-copied': async () => contactCopied(false),
  'settings-contact-failed': async () => contactCopied(true),
  /* AI helper before it has reported */
  'sidecar-starting': async () => settingsWindow('helper', { prepare: () => editor().setHelperStatus(null) }),
  /* the AI helper is up: an installed pack with every feature (docs/CLIPS.md §3a.4's green row): Repair and Remove */
  'sidecar-running': async () => helperRowIn(harnessReadyHelper()),
  /*
   * The AI helper's row in each state of §3a.4's table, as the bridge's stub
   * builds it from the manifest (bridge.ts `harnessHelperStatus`): sizes from
   * the offer or the pack, never written here.
   */
  /* no pack: Install with its size */
  'helper-absent': async () => helperRowIn(harnessHelperStatus('absent')),
  /* a cancelled install left the interpreter verified in downloads/: "· N MB left" */
  'helper-partial': async () =>
    helperRowIn(harnessHelperStatus('absent', { [HARNESS_HELPER_PACK.interpreter.name]: HARNESS_HELPER_PACK.interpreter.bytes })),
  /* the install downloading with no helper up: the row says so and sends its X to EXPORT, whose row names the job */
  'helper-installing': async () => {
    editor().setJobs([helperInstalling()])
    return helperRowIn({ state: 'installing', stage: INSTALL_STAGES[1].label })
  },
  /* a pack whose beats group failed for want of the Visual C++ runtime: N−1 of N, its sentence and link, Check again */
  'helper-short': async () => helperRowIn(harnessHelperStatus('ready-short')),
  /* an older pack's receipt: Update */
  'helper-update': async () => helperRowIn(harnessHelperStatus('update')),
  /* a Mac on macOS 13: nothing to press */
  'helper-unsupported': async () => helperRowIn(harnessHelperStatus('unsupported')),
  /* the pack's Python gone: red, Repair */
  'helper-damaged': async () => helperRowIn(harnessHelperStatus('damaged')),
  /* a pack Windows' policy refuses to start (§3a.4 "Group Policy") */
  'helper-policy': async () => helperRowIn(harnessHelperStatus('policy')),
  /* a Repair in EXPORT's list beside the running pack: the row says Repairing, the job row names it */
  'helper-repairing': async () => {
    editor().setJobs([{ ...helperInstalling(), id: 'census-helper-repair', params: { kind: 'repair' } }])
    return helperRowIn(harnessReadyHelper())
  },
  /* an Update over an older pack: Updating, and its job row */
  'helper-updating': async () => {
    editor().setJobs([{ ...helperInstalling(), id: 'census-helper-update', params: { kind: 'update' } }])
    return helperRowIn(harnessHelperStatus('update'))
  },
  /* someone's own FORGE_PYTHON, a bare interpreter: not green, and the Install that replaces it in an installed app */
  'helper-env': async () =>
    helperRowIn({
      state: 'ready',
      source: { kind: 'env', python: 'C:\\Python312\\python.exe' },
      hello: { protocolVersion: 1, python: '3.12.10', platform: 'harness', capabilities: [], degraded: {}, executable: 'C:\\Python312\\python.exe', prefix: 'C:\\Python312', path: [] }
    }),
  /* Remove pressed on a whole pack: its question, its box off */
  'helper-remove-asked': async () =>
    helperRowIn(harnessReadyHelper(), () => useEditor.setState({ helperUi: { busy: null, error: null, removing: { models: false } } })),
  /* the helper can transcribe and the speech model is not on disk: Voice models' list offers it, sized */
  'speech-model-offered': async () => speechLinesWith(false),
  /* …and once it is on disk */
  'speech-model-present': async () => speechLinesWith(true),
  /* the speech model being fetched: "Getting the speech model… 42%" in the list, and its X */
  'speech-model-fetching': async () => speechLinesWith(false, () => speechFetching('small')),
  /* the choice of three: Small on this machine and chosen, Medium and Large each with its sized press */
  'speech-models-choice': async () => speechLinesWith(true),
  /* Medium being fetched while Small is chosen: Large's press waits, the sentence saying why under the list */
  'speech-model-busy': async () => speechLinesWith(true, () => speechFetching('medium')),
  /* the same state, for the greyed press's title: a row is one label in one home and state, and the sentence and the title are both SPEECH_MODEL_BUSY */
  'speech-model-busy-press': async (env) => RECIPES['speech-model-busy'](env),
  /* the Media pool with a video in it, the helper up and no speech model: the bar over the pool with its sized press */
  'speech-model-missing': async (env) => poolWithoutSpeechModel(env),
  /* the Media pool before main has answered: Transcribe greyed "the AI helper is starting" */
  'pool-helper-starting': async (env) => {
    await media(env)
    editor().setHelperStatus(null)
    return {}
  },
  /* …while the press fetches it: its progress on the button and the X beside it */
  'speech-fetching-pool': async (env) => {
    const built = await poolWithoutSpeechModel(env)
    speechFetching('small')
    return built
  },
  /* Medium chosen and not on disk while Large is fetched from Settings: the pool's press for Medium waits, its title saying why */
  'speech-busy-pool': async (env) => {
    const built = await poolWithoutSpeechModel(env)
    speechModelsAre({ small: true }, 'medium')
    speechFetching('large-v3')
    return built
  },
  /*
   * The same state, for the greyed Transcribe's title: a row is one label in
   * one home and state, and the bar's text and the title are both "needs the
   * speech model".
   */
  'transcribe-no-model': async (env) => poolWithoutSpeechModel(env),
  fullscreen: async () => ({ show: async () => fullScreen(true), close: async () => fullScreen(false) }),
  'newproject-open': async () => ({
    show: async () => menu('new'),
    close: async () => {
      const dialog = buttons().filter((b) => (b.textContent ?? '').trim() === 'Cancel')
      if (dialog.length === 0) throw new Error('census: the New Project dialog has no Cancel')
      await click(dialog[dialog.length - 1])
    }
  }),
  'shortcuts-open': async () => ({ show: async () => menu('shortcuts'), close: escape }),

  /*
   * The bars at the window's top, built through the store as main's answers
   * fill it (App.tsx asks main for an autosave once at launch; main's launch
   * check sends a newer version): the recovery bar, the update bar, both.
   */
  'recovery-offered': async () => topBars({ recovery: true }),
  'update-offered': async () => topBars({ update: true }),
  'update-and-recovery-offered': async () => topBars({ recovery: true, update: true }),

  /* ---- Settings > Security, updates, logs: its Updates row after Check now (`updatesChecked`): the newest, a newer version, a failed check */
  'settings-updates-newest': async () => updatesChecked({ kind: 'newest' }),
  'settings-updates-newer': async () => updatesChecked({ kind: 'newer', version: HARNESS_UPDATE.version, page: HARNESS_UPDATE.page }),
  'settings-updates-failed': async () => updatesChecked('fail'),
  /* ---- the same row while a check runs (Round 8, item 20): Check now reads Checking… and is held; set in the store, since the stub answers at once */
  'settings-updates-checking': async () => updatesChecking(),

  /* ---- the Notepad (`notepad`), hung from its button in the header: each section empty and full, what each press opens, what stands in its way */
  'notepad-dot': async () => notepad({ pad: notepadFull(), shut: true }),
  'notepad-reminders': async () => notepad({ section: 'reminders' }),
  'notepad-reminders-full': async () => notepad({ section: 'reminders', pad: notepadFull() }),
  'notepad-reminder-changing': async () => notepad({ section: 'reminders', pad: notepadFull(), then: () => usePad.getState().edit('census-soon') }),
  'notepad-reminder-passed': async () =>
    notepad({
      section: 'reminders',
      then: () => {
        usePad.getState().fill({ text: 'Too late for this', day: '2020-01-01', time: '10:00' })
        usePad.getState().keep()
      }
    }),
  'notepad-reminder-delete': async () => notepad({ section: 'reminders', pad: { reminders: notepadFull().reminders!.slice(1, 2) }, press: '[data-notepad] li button[title="Delete"]' }),
  'notepad-calendar': async () => notepad({ section: 'calendar', pad: notepadFull() }),
  'notepad-notes': async () => notepad({ section: 'notes' }),
  'notepad-notes-full': async () => notepad({ section: 'notes', pad: notepadFull() }),
  'notepad-note': async () => notepad({ section: 'notes', pad: notepadFull(), then: () => usePad.getState().openNote('census-note-0') }),
  'notepad-note-delete': async () =>
    notepad({ section: 'notes', pad: notepadFull(), then: () => usePad.getState().openNote('census-note-0'), press: '[data-notepad] fieldset button:last-of-type' }),
  'notepad-unread': async () => notepad({ section: 'reminders', problem: 'unread' }),
  'notepad-disk': async () => notepad({ section: 'notes', pad: notepadFull(), problem: 'disk' }),
  'notepad-recovered': async () => notepad({ section: 'notes', pad: notepadFull(), problem: 'recovered' }),
  /* ---- a reminder's pop-up: one missed, and more than the window is tall */
  'reminder-due': async () => notepad({ pad: { reminders: notepadFull().reminders!.slice(0, 1) }, shut: true, popped: true }),
  'reminder-many': async () =>
    notepad({
      pad: { reminders: Array.from({ length: 9 }, (_, i) => ({ ...notepadFull().reminders![0], id: `census-due-${i}`, text: i === 3 ? NOTEPAD_LONG.slice(0, 300) : `Call number ${i + 1}` })) },
      shut: true,
      popped: true
    }),

  /* ---- Help > Report a Problem…'s card (`reportCard`): empty, with the log shown and cut, after a failed Send, sent, copied */
  'report-open': async () => reportCard({ lines: [] }),
  'report-filled': async () => reportCard({ lines: REPORT_HARNESS_LINES, cut: 12, message: 'The export stopped at 40%.' }),
  'report-failed': async () => reportCard({ lines: REPORT_HARNESS_LINES, message: 'The export stopped at 40%.', press: 'send', failSend: true }),
  'report-sent': async () => reportCard({ lines: REPORT_HARNESS_LINES, message: 'The export stopped at 40%.', press: 'send' }),
  'report-copied': async () => reportCard({ lines: REPORT_HARNESS_LINES, message: 'The export stopped at 40%.', press: 'copy' }),
  'report-email-refused': async () =>
    reportCard({ lines: REPORT_HARNESS_LINES, message: 'The export stopped at 40%.', email: 'not an address', press: 'send', refused: true }),
  // The card's tallest face, all at once: 200 long lines with the cut note, the longest message and email, a failed Send, then Copy.
  'report-tallest': async () =>
    reportCard({
      lines: REPORT_HARNESS_LONG_LINES,
      cut: 37,
      message: 'The export stopped at 40% and the window went grey. '.repeat(80).slice(0, REPORT_MESSAGE_MAX),
      email: REPORT_HARNESS_LONG_EMAIL,
      press: 'send-then-copy',
      failSend: true
    }),

  /* ---- the first-run setup card (`setupCard`): as it first opens with nothing installed, the helper ready, a machine
     the helper is not built for, each download running, the subject finder on disk, a key kept for another address,
     and its tallest face */
  'setup-first-open': async () =>
    setupCard(() => {
      editor().setHelperStatus(harnessHelperStatus('absent'))
      setupLibrary({ kind: 'available' })
    }),
  'setup-helper-ready': async () => setupCard(setupReady),
  'setup-helper-unsupported': async () =>
    setupCard(() => {
      editor().setHelperStatus(harnessHelperStatus('unsupported'))
      setupLibrary({ kind: 'available' })
    }),
  'setup-speech-fetching': async () =>
    setupCard(() => {
      setupReady()
      speechFetching('small')
    }),
  'setup-subject-fetching': async () =>
    setupCard(() => {
      setupReady()
      useEditor.setState({ subjectFetch: { progress: 0.42 } })
    }),
  'setup-subject-present': async () =>
    setupCard(() => {
      setupReady()
      subjectIs(true)
    }),
  // A press that failed: the card's own failure line above its foot (store `setupNotice`; the toast is under the
  // scrim). Set after it opens, as a failure raised while it is open is.
  'setup-subject-failed': async () => setupCard(setupReady, () => useEditor.setState({ setupNotice: SUBJECT_MODEL_NOT_DOWNLOADED })),
  // The subject finder's status ask failed: its row says so, with no press, until the card is opened again.
  'setup-subject-unchecked': async () =>
    setupCard(() => {
      setupReady()
      useEditor.setState({ subjectModel: null, subjectAskFailed: true })
    }),
  'setup-pack-installing': async () =>
    setupCard(() => {
      editor().setHelperStatus(harnessHelperStatus('absent'))
      setupLibrary({ kind: 'available' }, { inFlight: new Map([['library', { progress: 0.3, message: 'downloading' }]]) })
    }),
  'setup-key-elsewhere': async () =>
    setupCard(
      () => {
        editor().setHelperStatus(harnessHelperStatus('absent'))
        setupLibrary({ kind: 'available' })
      },
      () => hostedChosen(KEY_FOR_ANOTHER_ADDRESS)
    ),
  // Every long line at once: the helper short of a feature (its N of M and the Visual C++ sentence), a refusal under
  // it, a speech model being fetched with the others waiting (the busy sentence), the subject finder being fetched,
  // the library's failure in red, and a model server's reason.
  'setup-tallest': async () =>
    setupCard(
      () => {
        editor().setHelperStatus(harnessHelperStatus('ready-short'))
        useEditor.setState({ helperUi: { busy: null, error: SETUP_TALLEST_HELPER_ERROR, removing: null } })
        speechModelsAre({})
        speechFetching('medium')
        subjectIs(false)
        useEditor.setState({ subjectFetch: { progress: 0.42 } })
        setupLibrary({ kind: 'available' }, { failed: new Map([['library', SETUP_TALLEST_PACK_ERROR]]) })
      },
      () => {
        hostedChosen(KEY_NEEDS_HTTPS)
        // and the card's failure line above the foot, which takes its height from the body.
        useEditor.setState({ setupNotice: SETUP_TALLEST_HELPER_ERROR })
      }
    ),

  /* ---- Narration's "My words, my photos": the empty box; four lines with three photos, a row of them opened, Look opened; a line
     too long for a poster; a photo that is gone; photos being cut out, and the finder or the AI helper not here; Match photos where an
     AI model answers, on its way, and done with a photo left over; a build under
     way, one that is done (its foot, and the end of an opened row), a line changed after it, a poster of it deleted; and another maker building */
  'narration-empty': async () => narration({ lines: [] }),
  'narration-lines': async (env) => narration({ photos: (await media(env)).photos }),
  'narration-open': async (env) => narration({ photos: (await media(env)).photos, then: narrationOpened }),
  'narration-look': async (env) => narration({ photos: (await media(env)).photos, then: async () => click(narrationPart('[data-fold-down="poster-look"] button')) }),
  'narration-long': async (env) => narration({ photos: (await media(env)).photos, lines: [POSTER_LINES[0], LONG_LINE] }),
  'narration-gone': async (env) => {
    const { photos } = await media(env)
    return narration({
      photos,
      then: async () => {
        const [shown] = editor().posterList().lines.flatMap(({ pictures }) => pictures ?? []).flatMap((p) => ('asset' in p ? [p.asset] : []))
        if (!shown) throw new Error('census: no poster has a photo in it')
        editor().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === shown ? { ...a, offline: true } : a)) }))
        await postersReady()
      }
    })
  },
  'narration-cutting': async (env) => narration({ photos: (await media(env)).photos, then: async () => useEditor.setState({ posterCutting: { at: 2, of: 3 } }) }),
  'narration-match': async (env) => narration({ photos: (await media(env)).photos, ai: true }),
  'narration-matching': async (env) => narration({ photos: (await media(env)).photos, ai: true, then: async () => useEditor.setState({ posterMatching: 'Looking at photo 2 of 3' }) }),
  'narration-matched': async (env) =>
    narration({
      photos: (await media(env)).photos,
      ai: true,
      then: async () => {
        await editor().matchPosterPhotos()
        if (!editor().posterMatchSaid()) throw new Error('census: Match photos left no photo over, so it said nothing')
        await postersReady()
      }
    }),
  'narration-no-finder': async (env) => narration({ photos: (await media(env)).photos, lacks: 'finder' }),
  'narration-no-helper': async (env) => narration({ photos: (await media(env)).photos, lacks: 'helper' }),
  'narration-building': async (env) => narration({ photos: (await media(env)).photos, then: async () => useEditor.setState({ postersBuilding: true, posterWork: { line: 'Printing 2 of 4', at: 1, of: 4 } }) }),
  'narration-built': async (env) => narration({ photos: (await media(env)).photos, then: narrationBuilt }),
  'narration-built-open': async (env) =>
    narration({
      photos: (await media(env)).photos,
      then: async () => {
        await narrationBuilt()
        await narrationOpened('end')
      }
    }),
  'narration-changed': async (env) =>
    narration({
      photos: (await media(env)).photos,
      then: async () => {
        await narrationBuilt()
        editor().typePosterWords(POSTER_LINES.join('\n').replace('perfect', 'golden'))
        editor().settlePosters(true)
        await postersReady()
      }
    }),
  'narration-away': async (env) =>
    narration({
      photos: (await media(env)).photos,
      then: async () => {
        await narrationBuilt()
        const [{ id }] = editor().posterList().lines
        editor().selectMany(editor().project.clips.filter((c) => c.poster?.line === id).map((c) => c.id))
        editor().deleteSelection()
        await frames()
      }
    }),
  /* Its Timing fold: by length, on a song, with a voice, and each thing that can be in the way of the two. */
  'narration-timing': async () => narrationTimed({ by: 'length' }),
  'narration-song': async () => narrationTimed({ by: 'song' }),
  'narration-song-short': async () => narrationTimed({ by: 'song', short: 'again' }),
  'narration-song-once': async () => narrationTimed({ by: 'song', short: 'once' }),
  'narration-no-song': async () => narrationTimed({ by: 'song', none: true }),
  'narration-song-muted': async () => narrationTimed({ by: 'song', muted: true }),
  'narration-song-reading': async () => narrationTimed({ by: 'song', beats: 'wait' }),
  'narration-song-unread': async () => narrationTimed({ by: 'song', beats: 'fail' }),
  'narration-no-beat': async () => narrationTimed({ by: 'song', beats: 'none' }),
  'narration-song-no-helper': async () => narrationTimed({ by: 'song', without: 'helper' }),
  'narration-voice': async () => narrationTimed({ by: 'voice', said: POSTER_LINES.filter((_, i) => i !== 2) }),
  'narration-no-voice': async () => narrationTimed({ by: 'voice', none: true }),
  'narration-voice-unsaid': async () => narrationTimed({ by: 'voice', said: ['Nobody says any of these'] }),
  'narration-voice-unheard': async () => narrationTimed({ by: 'voice' }),
  'narration-voice-no-model': async () => narrationTimed({ by: 'voice', without: 'model' }),
  'narration-voice-no-helper': async () => narrationTimed({ by: 'voice', without: 'helper' }),
  'narration-voice-listening': async () => narrationTimed({ by: 'voice', listening: true }),
  'narration-song-gone': async () => narrationTimed({ by: 'song', gone: true }),
  'narration-song-unnamed': async () => narrationTimed({ by: 'song', unnamed: true }),
  'narration-voice-unnamed': async () => narrationTimed({ by: 'voice', unnamed: true, said: POSTER_LINES }),
  'narration-voice-wordless': async () => narrationTimed({ by: 'voice', said: [] }),
  'narration-voice-turned': async () => narrationTimed({ by: 'voice', said: [...POSTER_LINES.slice(1), POSTER_LINES[0]] }),
  'narration-together': async (env) => narrationTimed({ by: 'voice', said: [...POSTER_LINES.slice(1), 'Nobody typed this one'], photos: (await media(env)).photos }),
  'narration-said': async () => narrationTimed({ by: 'voice', said: POSTER_LINES, lines: [] }),
  /* The poster of the first line selected, so the dock stands under the rows. */
  'narration-dock': async (env) =>
    narration({
      photos: (await media(env)).photos,
      then: async () => {
        await narrationBuilt()
        const made = editor().project.clips.find((c) => c.poster && c.assetId !== null)
        if (!made) throw new Error('census: no poster has a picture of its own on the timeline')
        focus(made.id)
        await frames()
      }
    }),
  /* Videos among the photos, which "Begins at" chooses the part of; and the person finder not here, on its way. */
  'narration-films': async (env) => narrationFilms(env),
  'narration-film-open': async (env) => narrationFilms(env, { then: narrationOpened }),
  'narration-film-short': async (env) => narrationFilms(env, { seconds: 2, then: narrationOpened }),
  'narration-film-finder': async (env) => narrationFilms(env, { person: { personModel: FINDER.not } }),
  'narration-film-getting': async (env) => narrationFilms(env, { person: { personModel: FINDER.not, personFetch: { progress: 0.4 } } }),

  /* ---- Narration's "My video", from the empty page to a talk with its posters built (talkStates.ts). */
  'talk-no-video': async () => talk({ at: 'no-video' }),
  'talk-pick': async () => talk({ at: 'pick', files: THREE_FILES }),
  'talk-several': async () => talk({ at: 'unheard', files: THREE_FILES }),
  'talk-missing': async () => talk({ at: 'missing' }),
  'talk-no-sound': async () => talk({ at: 'no-sound' }),
  'talk-no-helper': async () => talk({ at: 'no-helper' }),
  'talk-starting': async () => talk({ at: 'starting' }),
  'talk-no-model': async () => talk({ at: 'no-model', more: { personModel: FINDER.not } }, { model: false }),
  'talk-unheard': async () => talk({ at: 'unheard', more: { personModel: FINDER.not } }),
  'talk-upright': async () => talk({ at: 'unheard', upright: true }),
  'talk-unheard-off': async () => talk({ at: 'unheard', quiet: true }),
  'talk-hearing': async () => talk({ at: 'hearing', more: { talkShare: 0.42 } }),
  'talk-wordless': async () => talk({ at: 'wordless' }),
  'talk-lines': async () => talk({ at: 'ready' }),
  'talk-lines-off': async () => talk({ at: 'ready', quiet: true, more: { personModel: FINDER.not, personFailed: true } }),
  'talk-lines-finder': async () => talk({ at: 'ready', more: { personModel: FINDER.not } }),
  'talk-lines-getting': async () => talk({ at: 'ready', more: { personModel: FINDER.not, personFetch: { progress: 0.4 } } }),
  'talk-lines-nobody': async () => talk({ at: 'ready', nobody: true }),
  /* Its long pauses: found, one of them, not told apart from the room, not known yet, and cut. */
  'talk-pauses': async () => talk({ at: 'ready', pauses: PAUSES }),
  'talk-pause': async () => talk({ at: 'ready', pauses: { at: 'found', count: 1, seconds: 0.4 } }),
  'talk-pauses-loud': async () => talk({ at: 'ready', pauses: { at: 'loud' } }),
  'talk-pauses-waiting': async () => talk({ at: 'ready', pauses: { at: 'listening' } }),
  'talk-pauses-cut': async () => talk({ at: 'ready', stands: true, pauses: PAUSES }, { then: async () => click(narrationPart('[data-talk-cut]')) }),
  'talk-finding': async () => talk({ at: 'ready', more: { talkFinding: { at: 3, of: 9 } } }),
  'talk-looking': async () => talk({ at: 'ready', more: { personModel: FINDER.not, personFailed: true, talkFinding: { at: 3, of: 9 } } }),
  'talk-look': async () => talk({ at: 'ready' }, { then: async () => click(narrationPart('[data-fold-down="poster-look"] button')) }),
  'talk-poster': async () => talk({ at: 'ready' }, { then: async () => talkOpened('poster', 1) }),
  'talk-label': async () => talk({ at: 'ready' }, { then: async () => talkOpened('label', 0) }),
  'talk-nothing': async () =>
    talk({ at: 'ready' }, {
      then: async () => {
        await click(narrationPart('[data-talk-between]:nth-child(3) [data-talk-fold]'))
        await talkOpened('nothing', 0)
      }
    }),
  'talk-names': async () => talk({ at: 'ready' }, { then: async () => click(narrationPart('[data-talk-again]')) }),
  /* The playhead on a line that is out of sight. */
  'talk-long': async () => talk({ at: 'ready', times: 12 }, { then: async () => editor().setPlayhead(editor().talkLines()[200].from + 5) }),
  'talk-building': async () => talk({ at: 'ready', pauses: PAUSES, more: { talkWork: { line: 'Printing moving picture 3 of 9', at: 2, of: 9 } } }, { then: async () => useEditor.setState({ postersBuilding: true }) }),
  'talk-built': async () => talk({ at: 'ready', stands: true, said: '9 posters and 6 labels placed over your video, as ordinary clips.' }),
  'talk-problem': async () => talk({ at: 'ready', problem: '30 posters is the most. Give some lines a label or nothing.' }),
  'talk-waits': async () => talk({ at: 'ready', stands: true }, { then: async () => useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync', reelStage: null }) }),

  'narration-waits': async (env) => narration({ photos: (await media(env)).photos, then: async () => useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync', reelStage: null }) }),

  /* ---- clips, one kind each */
  'photo-clip': async (env) => ({ ids: { P: (await photoClip(env)).P } }),
  /* a shadow and a glow on it, each with its sliders open under Rotate and scrolled into view */
  'photo-shadow': async (env) => castClip(env, SHADOW, 'Shadow'),
  'photo-glow': async (env) => castClip(env, GLOW, 'Glow'),
  /* printed dots: whole because nothing was found, while the person is looked for, and with the finder or the AI helper not here */
  'photo-printed': async (env) => printedClip(env, (P) => ({ printedWhole: { [P]: 'none' } })),
  'photo-printing': async (env) => printedClip(env, (P) => ({ printing: { [P]: { stage: 'find', at: 1, of: 1, look: FIRST_LOOK, cut: true, slow: true } } })),
  'photo-print-finder': async (env) => printedClip(env, (P) => ({ printedWhole: { [P]: 'finder' } })),
  'photo-print-no-helper': async (env) => printedClip(env, (P) => ({ printedWhole: { [P]: 'helper' } })),
  'photo-move': async (env) => {
    const { P } = await photoClip(env)
    editor().setMotion(P, MOVE)
    return { ids: { P } }
  },
  'photo-shake': async (env) => {
    const { P } = await photoClip(env)
    editor().setMotion(P, SHAKE)
    return { ids: { P } }
  },
  'photo-depth': async (env) => {
    const { m, P } = await photoClip(env)
    bakeDepth(m.photos[0].id, false)
    return { ids: { P } }
  },
  'photo-depth-shake': async (env) => {
    const { m, P } = await photoClip(env)
    bakeDepth(m.photos[0].id, true)
    editor().setMotion(P, SHAKE)
    return { ids: { P } }
  },
  /* a move split across two clips: setMotion drops `window`, so it is written directly */
  'photo-split-move': async (env) => {
    const { P } = await photoClip(env)
    editor().setMotion(P, MOVE)
    patchClip(P, { motion: { ...MOVE, window: { from: 30, length: 300 } } })
    return { ids: { P } }
  },
  /* the front half of a text-behind-subject sandwich (putBehindSubject needs the sidecar) */
  'subject-cutout': async (env) => {
    const { P } = await photoClip(env)
    patchClip(P, { generatedBy: { rule: SANDWICH_RULE, reason: 'census' } })
    return { ids: { P } }
  },
  'playhead-off-clip': async (env) => {
    const { m, P } = await photoClip(env)
    place(m.photos[1].id)
    editor().select(P)
    const p = clipById(P)
    editor().setPlayhead(p.start + p.duration + 30)
    return { ids: { P } }
  },
  'playhead-at-end': async (env) => {
    const { m, P } = await photoClip(env)
    place(m.photos[1].id)
    editor().select(P)
    editor().setPlayhead(1e9)
    return { ids: { P } }
  },
  'transitions-error': async (env) => {
    const { P } = await photoClip(env)
    useCatalog.setState({ transitionsError: 'census: the mask library did not load' })
    return { ids: { P } }
  },
  'transition-tags': async (env) => {
    const { P } = await photoClip(env)
    // One mask wipe, made the way the library makes them, so the tag chips have a tag.
    const masks = transitionsFromMasks([{ id: 'mask:census', name: 'census grid', file: 'masks/census.png', tags: ['grid'] }])
    useCatalog.setState({ transitions: [...useCatalog.getState().transitions, ...masks] })
    return { ids: { P } }
  },
  /* a tag chip on, over a clip with no transition: the narrowed list shows its "Pick one" (Round 4 item 16) */
  'transition-tag-on': async (env) => {
    const { P } = await photoClip(env)
    const masks = transitionsFromMasks([{ id: 'mask:census', name: 'census grid', file: 'masks/census.png', tags: ['grid'] }])
    useCatalog.setState({ transitions: [...useCatalog.getState().transitions, ...masks] })
    return {
      ids: { P },
      show: async () => {
        await frames()
        const chip = buttons().find((b) => /^\d+ masks$/.test(b.title))
        if (!chip) throw new Error('census: no tag chip in Transition in')
        await click(chip)
      }
    }
  },
  'two-clips': async (env) => {
    const m = await media(env)
    const A = place(m.photos[0].id)
    const B = place(m.photos[1].id)
    const dissolve = useCatalog.getState().transitions.find((t) => t.family === 'dissolve')
    if (!dissolve) throw new Error('census: the transition registry has no dissolve')
    editor().setTransition(B, dissolve.id)
    focus(B)
    return { ids: { A, B } }
  },
  /* two photos both selected: the dock's line that its controls change only the first, and the bin's plural title (Round 4 item 12) */
  'two-clips-selected': async (env) => {
    const m = await media(env)
    const A = place(m.photos[0].id)
    const B = place(m.photos[1].id)
    editor().selectMany([A, B])
    editor().setPlayhead(clipById(A).start + 5)
    return { ids: { A, B } }
  },
  /* the same dissolve after the video, which plays to its file's end: the track closes up (Round 4 item 11) */
  'two-clips-video-first': async (env) => {
    const m = await media(env)
    const A = place(m.video.id)
    const B = place(m.photos[1].id)
    const dissolve = useCatalog.getState().transitions.find((t) => t.family === 'dissolve')
    if (!dissolve) throw new Error('census: the transition registry has no dissolve')
    editor().setTransition(B, dissolve.id)
    focus(B)
    return { ids: { A, B } }
  },
  'split-view': async (env) => {
    const { P } = await photoClip(env)
    editor().setSplitRatio(0.5)
    return { ids: { P } }
  },
  'colour-curve': async (env) => {
    const { P } = await photoClip(env)
    editor().setColor(P, { curves: { master: [{ x: 0, y: 0 }, { x: 0.5, y: 0.62 }, { x: 1, y: 1 }] } })
    return {
      ids: { P },
      show: async () => click(buttonByText((t) => t === 'colour', 'the curve panel Colour tab')),
      close: curveOnMotion
    }
  },
  'drop-chip': async (env) => {
    const m = await media(env)
    place(m.photos[0].id)
    editor().setPlayhead(10)
    const asset = m.photos[1]
    return {
      show: async () => {
        const canvas = document.querySelector('canvas[data-forge-preview="1"]')
        if (!canvas?.parentElement) throw new Error('census: no preview canvas to drop onto')
        const dataTransfer = new DataTransfer()
        dataTransfer.setData(
          DRAG_MIME,
          JSON.stringify({ kind: 'media', file: asset.path, name: asset.name, assetId: asset.id, mediaKind: 'image' })
        )
        canvas.parentElement.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
        await frames()
      },
      close: async () => {
        const keep = document.querySelector<HTMLElement>('[title="Keep it as it is"]')
        if (keep) await click(keep)
      }
    }
  },

  'video-clip': async (env) => ({ ids: { V: (await videoClip(env)).V } }),
  'video-slow': async (env) => {
    const { V } = await videoClip(env)
    editor().setClipSpeed(V, 0.5)
    focus(V, 0)
    return { ids: { V } }
  },
  'video-steady': async (env) => {
    const { V } = await videoClip(env)
    editor().setSteady(V, true)
    return { ids: { V } }
  },
  'video-keyed': async (env) => {
    const { V } = await videoClip(env)
    editor().setKey(V, DEFAULT_KEY)
    return { ids: { V } }
  },
  'key-pick': async (env) => {
    const { V } = await videoClip(env)
    editor().setKey(V, DEFAULT_KEY)
    editor().setPreviewTool('key')
    return { ids: { V } }
  },
  /* a look applied, as the Looks grid applies one: the bridge's built-in looks are real .cube blobs */
  'video-look': async (env) => {
    const { V } = await videoClip(env)
    const [look] = await window.forge.builtInLooks()
    if (!look) throw new Error('census: the bridge offers no built-in looks')
    editor().setColor(V, { brightness: 0.2, lut: { file: look.file, name: look.name, intensity: LOOK_STRENGTH } })
    return { ids: { V } }
  },
  /*
   * The dock's Screen card (docs/CLIPS.md §6.16, phase 3's piece 4): its
   * refusals, each said under the greyed moves (graphics/screenCard.ts
   * `screenCardRefusal`); 'video-steady' and 'video-look' above give two of
   * them, these the rest. Then a card made, with its recording selected (one
   * card per recording) and with the card itself selected (its panel).
   */
  'video-turned': async (env) => {
    const { V } = await videoClip(env)
    editor().setTransform(V, { rotation: 90 })
    return { ids: { V } }
  },
  'video-opacity-keys': async (env) => {
    const { V } = await videoClip(env)
    editor().setKeyframe(V, 'opacity', 0, 1)
    return { ids: { V } }
  },
  'video-under-look': async (env) => {
    const { V } = await videoClip(env)
    // From the top track up: an adjustment clip is a grade on what is below it.
    const A = await made(editor().addAdjustmentLayer(topVideoTrack(), 0), 'addAdjustmentLayer')
    editor().setColor(A, { brightness: 0.2 })
    focus(V, 0)
    return { ids: { V, A } }
  },
  'video-short': async (env) => {
    const { V } = await videoClip(env)
    editor().trimClipEnd(V, clipById(V).start + 20)
    focus(V, 0)
    return { ids: { V } }
  },
  'screen-card-recording': async (env) => {
    const { V } = await videoClip(env)
    const K = await made(editor().addScreenCard(V, 'tilt-in'), 'addScreenCard')
    focus(V, 0)
    return { ids: { V, K } }
  },
  'screen-card-selected': async (env) => {
    const { V } = await videoClip(env)
    const K = await made(editor().addScreenCard(V, 'pull-back'), 'addScreenCard')
    focus(K, 40)
    return { ids: { V, K } }
  },
  // A Director-style ramp (normal easing to 0.4x), which no control makes: the speed panel's line that it plays without its own sound.
  'video-ramped': async (env) => {
    const { V } = await videoClip(env)
    editor().update((p) => withClipRamp(p, V, { from: 1, to: 0.4 }))
    focus(V, 0)
    return { ids: { V } }
  },
  'video-envelope': async (env) => {
    const { V } = await videoClip(env)
    editor().setKeyframe(V, 'volume', 0, 1)
    editor().setKeyframe(V, 'volume', 30, 0.5)
    return { ids: { V } }
  },
  'video-pip': async (env) => {
    const { V } = await videoClip(env)
    editor().setTransform(V, { scale: 0.5 })
    return { ids: { V } }
  },
  'video-path': async (env) => {
    const { V } = await videoClip(env)
    editor().addWaypoint(V)
    return { ids: { V } }
  },
  transcribing: async (env) => {
    const { m, V } = await videoClip(env)
    useEditor.setState({ transcribing: { [m.video.id]: { progress: null } } })
    return { ids: { V } }
  },
  transcript: async (env) => {
    const { m, V } = await videoClip(env)
    const assetId = m.video.id
    editor().update((p) => ({
      ...p,
      transcripts: {
        ...p.transcripts,
        [assetId]: {
          assetId,
          language: 'en',
          model: 'census',
          durationMs: 2000,
          words: [{ index: 0, text: 'hello', startMs: 0, endMs: 500, confidence: 0.9 }],
          segments: [{ id: 's0', startMs: 0, endMs: 500, text: 'hello', wordStart: 0, wordEnd: 0 }]
        }
      }
    }))
    return { ids: { V } }
  },
  'transcript-editing': async (env) => {
    const built = await RECIPES.transcript(env)
    return {
      ...built,
      show: async () => {
        const edit = document.querySelector<HTMLElement>('[title*="Correct a misheard word"]')
        if (!edit) throw new Error('census: the transcript has no Edit button')
        await click(edit)
      }
    }
  },
  /*
   * The Transcript tile's rows of the clip's words (CLIPS.md §3b.6): the
   * transcript's one word picked — the cut's length on the timeline, and
   * Cut to these words pressable.
   */
  'transcript-run': async (env) => {
    const built = await RECIPES.transcript(env)
    const V = built.ids?.V
    if (!V) throw new Error('census: the transcript scenario made no clip')
    const clip = clipById(V)
    const transcript = editor().project.transcripts[clip.assetId]
    const words = transcript ? clipWords(transcript, clipSourceWindow(clip, editor().project.settings.fps)) : null
    if (!words) throw new Error('census: the transcript’s clip plays none of its words')
    editor().setClipRun(V, words.transcript, { from: 0, to: words.transcript.words.length - 1 })
    return built
  },
  /* the same clip made a hold: one frame for its whole length, no words of its own, and the tile says so */
  'transcript-hold': async (env) => {
    const built = await RECIPES.transcript(env)
    const V = built.ids?.V
    if (!V) throw new Error('census: the transcript scenario made no clip')
    patchClip(V, { hold: true })
    return built
  },
  /* the same clip trimmed to two seconds after its one word (0–0.5 s): nothing is said in what it plays */
  'transcript-silent': async (env) => {
    const built = await RECIPES.transcript(env)
    const V = built.ids?.V
    if (!V) throw new Error('census: the transcript scenario made no clip')
    const fps = editor().project.settings.fps
    patchClip(V, { inPoint: 2 * fps, duration: 2 * fps })
    return built
  },
  /* the same clip with its sound lifted onto a track of its own: a cut would put the picture out of sync with it, and the tile says so */
  'transcript-detached': async (env) => {
    const built = await RECIPES.transcript(env)
    const V = built.ids?.V
    if (!V) throw new Error('census: the transcript scenario made no clip')
    patchClip(V, { audioDetached: true })
    return built
  },
  /*
   * The Transcript tile's own Transcribe, greyed by its method and the speech
   * model as the Media pool's is (docs/CLIPS.md §3a.4). On the bridge's own
   * page the helper has failed, so 'video-clip' shows it greyed with the
   * pointer; these are its other states.
   */
  /* pressable: a video clip selected, the helper able to transcribe, the speech model on disk */
  'transcribe-ready': async (env) => {
    const { V } = await videoClip(env)
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(true)
    return { ids: { V } }
  },
  /* the helper able to transcribe and the model not on disk: greyed "needs the speech model", the sized press under it */
  'transcript-no-model': async (env) => {
    const { V } = await videoClip(env)
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(false)
    return { ids: { V } }
  },
  /*
   * The same state again, for the press's text under the button: a row is one
   * label in one home and state, and the title and the text are both "needs
   * the speech model".
   */
  'transcript-speech-press': async (env) => RECIPES['transcript-no-model'](env),
  /* before main has answered: greyed, "the AI helper is starting" on its title */
  'transcript-helper-starting': async (env) => {
    const { V } = await videoClip(env)
    editor().setHelperStatus(null)
    return { ids: { V } }
  },
  /* …and the same words under it */
  'transcript-starting-line': async (env) => RECIPES['transcript-helper-starting'](env),
  /*
   * The Transcript tile's Graphics section (CLIPS.md §6.6) after a run of Find
   * graphics on the census video: one keyword placed and one counter waiting
   * with "check the number", from a stub transcript of each source the plan
   * names — a YouTube ASR track, a YouTube uploader track, an unsure Whisper
   * word (harness/graphicsStub.ts: the answer is stubbed, the validator and
   * the landing are the app's). The ASR one is a link's asset, its channel
   * credited, so the Speaker's "Use the channel name" press shows.
   */
  'transcript-graphics-asr': async (env) => graphicsRun(env, 'youtube-asr', true),
  'transcript-graphics-lines': async (env) => graphicsRun(env, 'youtube-lines', false),
  'transcript-graphics-whisper': async (env) => graphicsRun(env, 'whisper-unsure', false),
  /*
   * The same section after a REAL Find with no model (try-out 1, 2026-11-15):
   * the bridge has none, so the baseline's graphics run over
   * harness/graphicsStub.ts' three English sentences, and the run drops the
   * counter "$500" for the truth (said negated) and the keyword "gear" for
   * room (within 6 s of the ring), each listed with its reason and Add. Add on
   * the counter is refused (the ring is on screen then); Add on the keyword
   * lands. Left on screen with `__forgeCensus({ needs: ['transcript-graphics-drops'], keep: true })`.
   */
  'transcript-graphics-drops': async (env) => {
    const { m, V } = await videoClip(env)
    const assetId = m.video.id
    editor().update((p) => ({ ...p, transcripts: { ...p.transcripts, [assetId]: harnessDropsTranscript(assetId) } }))
    await editor().findGraphics(V)
    const drops = editor().lastGraphics?.drops ?? []
    const addable = drops.filter((d) => d.add !== undefined)
    const truth = addable.some((d) => d.template === 'counter' && d.reason.includes('said negated'))
    const room = addable.some((d) => d.template === 'keyword' && d.reason.startsWith('within 6 s of'))
    if (!truth || !room) {
      throw new Error(
        `census: the no-model Find dropped ${drops.map((d) => `${d.template} "${d.text}" (${d.reason}${d.add ? ', Add' : ''})`).join('; ') || 'nothing'}, not a negated counter and a keyword for room, each with Add`
      )
    }
    focus(V, 0)
    return { ids: { V } }
  },
  /*
   * Add graphic from these words (try-out 1, 2026-11-15, piece 5) pressed on
   * the same three sentences, no Find run: the row "I do not charge $500." is
   * picked and pressed, the validator refuses the counter (said negated), and
   * it is listed among the dropped graphics with its reason, Add and the note
   * that it was not added. The pick stays, so the button is pressable. Left
   * on screen with `__forgeCensus({ needs: ['transcript-graphics-words'], keep: true })`:
   * click the row "40% of couples book early." and press the button (the
   * ring lands at 0:00); press Add on the "$500" row (refused: the ring is
   * on screen then); click the row "Light matters more than gear.", drag
   * its Start down onto "gear" (Start cannot pass End, so pick the row
   * first) and press the button (the keyword "gear" lands, within 6 s of
   * the ring).
   */
  'transcript-graphics-words': async (env) => {
    const { m, V } = await videoClip(env)
    const assetId = m.video.id
    editor().update((p) => ({ ...p, transcripts: { ...p.transcripts, [assetId]: harnessDropsTranscript(assetId) } }))
    const clip = clipById(V)
    const transcript = editor().project.transcripts[assetId]
    const words = transcript ? clipWords(transcript, clipSourceWindow(clip, editor().project.settings.fps)) : null
    if (!words) throw new Error('census: the clip plays none of the stub transcript’s words')
    editor().setClipRun(V, words.transcript, runFromRows(words.transcript, 1, 1), 1)
    const note = editor().addGraphicFromWords(V)
    const drops = editor().lastGraphics?.drops ?? []
    const listed = drops.some((d) => d.template === 'counter' && d.add !== undefined && d.reason.includes('said negated') && d.refused === FROM_WORDS_LISTED_NOTE)
    if (note !== FROM_WORDS_LISTED_NOTE || !listed) {
      throw new Error(`census: Add graphic from these words on "I do not charge $500." gave ${JSON.stringify(note)} and listed ${drops.map((d) => `${d.template} "${d.text}" (${d.reason})`).join('; ') || 'nothing'}`)
    }
    focus(V, 0)
    return { ids: { V } }
  },
  /* Find graphics pressed and its ask still out: the button reads "Finding graphics…", its X beside it */
  'transcript-finding': async (env) => {
    const built = await RECIPES.transcript(env)
    const V = built.ids?.V
    if (!V) throw new Error('census: the transcript scenario made no clip')
    useEditor.setState({ findingGraphics: V })
    return built
  },
  /* the same, asking the second of five windows: the button counts them (Round 7, item 12); `fresh` puts it back */
  'transcript-finding-parts': async (env) => {
    const built = await RECIPES['transcript-finding'](env)
    useEditor.setState({ findingGraphicsPart: { at: 2, of: 5 } })
    return built
  },
  /*
   * The right-click menu on a pool tile (MediaPool.tsx PoolMenu), in each of
   * its states: a photo; the video with no transcript (its Transcribe greyed
   * as the page's helper leaves the tile's); the video transcribed, the
   * helper ready and the speech model on disk (Transcribe again); a missing
   * photo (Relink…, no reveal); and Remove from project pressed on the video
   * played by one clip and by three (the question, in the menu).
   */
  'poolmenu-photo': async (env) => poolMenu(env, 'photo'),
  'poolmenu-video': async (env) => poolMenu(env, 'video'),
  'poolmenu-transcribed': async (env) => poolMenu(env, 'transcribed'),
  'poolmenu-offline': async (env) => poolMenu(env, 'offline'),
  'poolmenu-used-one': async (env) => poolMenu(env, 'used-one'),
  'poolmenu-used-three': async (env) => poolMenu(env, 'used-three'),
  'poolmenu-ring': async (env) => poolMenu(env, 'ring'),
  'poolmenu-busy': async (env) => poolMenu(env, 'busy'),
  /*
   * The Upload panel's folders (shared/edit/folders.ts). `folderScene` makes
   * three: "Ceremony" with two photos, "Reception" with the video, "Empty"
   * with nothing, and leaves the third photo in no folder. The window's own
   * state (folded, a name being typed) is set in `show`, once the panel is
   * open: the panel going ends a name being typed, and StrictMode's second
   * mount would end one set before it.
   */
  'pool-folders': async (env) => {
    await folderScene(env)
    return {}
  },
  'pool-folded': async (env) => {
    await folderScene(env)
    return {
      show: async () => {
        editor().toggleFolder('Ceremony')
        await frames()
      }
    }
  },
  'pool-rename': async (env) => {
    await folderScene(env)
    return {
      show: async () => {
        editor().startRenameFolder('Reception')
        editor().setFolderDraft('ceremony')
        await frames()
      },
      close: async () => {
        editor().cancelFolderEdit()
        await frames()
      }
    }
  },
  'pool-new-folder': async () => ({
    show: async () => {
      editor().startNewFolder()
      await frames()
    },
    close: async () => {
      editor().cancelFolderEdit()
      await frames()
    }
  }),
  'poolmenu-move': async (env) => {
    const m = await folderScene(env)
    await shelfShows('upload')
    return {
      ids: { A: m.photos[0].id },
      show: async () => {
        rightClick(document.querySelector<HTMLElement>(`[data-pool-tile="${CSS.escape(m.photos[0].id)}"]`), 'the Ceremony photo’s tile')
        await frames()
        // "Move to" opens on hover (ui/Menu.tsx Submenu, onPointerEnter): React makes that from a pointerover.
        const move = document.querySelector<HTMLElement>('[data-pool-menu-item="move-to"]')
        if (!move) throw new Error('census: the pool menu has no Move to')
        move.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, cancelable: true }))
        await frames()
      },
      close: escape
    }
  },
  foldermenu: async (env) => {
    await folderScene(env)
    await shelfShows('upload')
    return {
      show: async () => {
        rightClick(document.querySelector<HTMLElement>('[data-pool-folder="Ceremony"] [data-pool-folder-header]'), 'the Ceremony folder’s header')
        await frames()
      },
      close: escape
    }
  },
  'clipmenu-open': async (env) => clipMenu(env, false),
  'clipmenu-detached': async (env) => clipMenu(env, true),
  /* the same menu with a ready AI helper and the voice splitter not on disk: Split vocals and music says what it gets first */
  'clipmenu-split-first': async (env) => {
    editor().setHelperStatus(harnessReadyHelper())
    useEditor.setState({ splitModel: { present: false, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' } })
    return clipMenu(env, false)
  },

  'text-clip': async (env) => textClip(env, false),
  'text-fill': async (env) => textClip(env, true),
  /* More words than there are chips for: the line that says so, and the box of chips at its fullest, which `show` brings into view. */
  'text-long': async (env) => {
    const built = await textClip(env, false)
    await editor().setText(built.ids!.T, { content: Array.from({ length: 201 }, (_, i) => `w${i}`).join(' ') })
    return {
      ...built,
      show: async () => {
        buttonByText((t) => t === 'w0', 'the first word’s chip').parentElement!.parentElement!.scrollIntoView({ block: 'nearest' })
        await frames()
      }
    }
  },
  'text-fontpicker': async (env) => ({
    ...(await textClip(env, false)),
    show: async () => click(buttonByText((t) => t.endsWith('Change'), 'the text card font Change')),
    close: escape
  }),
  'colour-clip': async () => colourClip(),
  /*
   * A mixed card with a middle colour, so the dock shows every row it can have
   * for one (From, Middle, To, Direction, Opacity, One colour). It is far down
   * the dock, so it is scrolled into view: the overlap check asks what covers
   * a control only where it can be seen.
   */
  'colour-clip-mixed': async () => mixedCard({ to: '#ffb35c', via: '#d6457a', angle: 90 }),
  /* The same card as a glow: its wells' other names, and Size, Across and Down under Direction. The block at its tallest. */
  'colour-clip-round': async () => mixedCard({ to: '#ffb35c', via: '#d6457a', angle: 90, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } }),
  /*
   * The Looks tile when main could write no look's file: the bridge always
   * lists all seven, so the list is emptied here. No look is then the only
   * card, with the line that says why. The next fresh() puts the list back.
   */
  'looks-missing': async () => {
    useCatalog.setState({ looks: [], looksAnswered: true })
    return {}
  },
  'adjustment-clip': async () => {
    const A = await made(editor().addAdjustmentLayer(topVideoTrack(), 0), 'addAdjustmentLayer')
    focus(A)
    return { ids: { A } }
  },
  'paper-clip': async () => {
    const N = await made(editor().addPaperClip(topVideoTrack(), 0), 'addPaperClip')
    focus(N)
    return { ids: { N } }
  },
  'paper-customise': async (env) => ({
    ...(await RECIPES['paper-clip'](env)),
    show: async () => click(buttonByText((t) => t === 'Customise', 'the paper Customise')),
    close: async () => {
      const hide = buttons().find((b) => (b.textContent ?? '').trim() === 'Hide')
      if (hide) await click(hide)
    }
  }),
  /*
   * A lower third over the census video, selected: the dock's graphic panel
   * (components/GraphicPanel.tsx, CLIPS.md §6.6) with its "Role". Added through
   * the store as the panel's own clip would be, not through the panel.
   */
  'graphic-lower-third': async (env) => {
    await videoClip(env)
    const G = await made(
      editor().addGraphicClip(topVideoTrack(), 0, {
        data: { template: 'lower-third', name: 'Census Speaker', role: '' },
        seconds: 3.5,
        beats: [0.5],
        place: { auto: true, third: 'bottom' },
        seed: 1,
        version: 1
      }),
      'addGraphicClip'
    )
    focus(G)
    return { ids: { G } }
  },
  /*
   * A counter over the census video, selected: the dock's graphic panel with
   * its Depth choice (Flat, Tilt, Parallax, Dolly, Focus), which only a
   * template whose `threeD` is true shows (components/GraphicPanel.tsx,
   * CLIPS.md §6.16). Added through the store, not the panel, and no hero:
   * Flat is pressed.
   */
  'graphic-counter': async (env) => {
    await videoClip(env)
    const G = await made(
      editor().addGraphicClip(topVideoTrack(), 0, {
        data: { template: 'counter', value: '40', label: 'census clients' },
        seconds: 3,
        beats: [0.5],
        place: { auto: true, third: 'middle' },
        seed: 1,
        version: 1
      }),
      'addGraphicClip'
    )
    focus(G)
    return { ids: { G } }
  },
  /*
   * Step 6's two-sided templates over the census video, selected (docs/CLIPS.md
   * §9): the dock's graphic panel with one field per side's label and value
   * ("Before label" … "Right value", components/GraphicPanel.tsx
   * FIELD_LABELS) and the Depth choice (their `threeD` is true). Added through
   * the store, not the panel.
   */
  'graphic-before-after': async (env) => {
    await videoClip(env)
    const G = await made(
      editor().addGraphicClip(topVideoTrack(), 0, {
        data: { template: 'before-after', before: { label: 'census then', value: '10' }, after: { label: 'census now', value: '20' } },
        seconds: 4,
        beats: [0.5, 1.2],
        place: { auto: true, third: 'middle' },
        seed: 1,
        version: 1
      }),
      'addGraphicClip'
    )
    focus(G)
    return { ids: { G } }
  },
  'graphic-versus': async (env) => {
    await videoClip(env)
    const G = await made(
      editor().addGraphicClip(topVideoTrack(), 0, {
        data: { template: 'versus', left: { label: 'census this', value: '10' }, right: { label: 'census that', value: '20' } },
        seconds: 4,
        beats: [0.5, 1.2],
        place: { auto: true, third: 'middle' },
        seed: 1,
        version: 1
      }),
      'addGraphicClip'
    )
    focus(G)
    return { ids: { G } }
  },
  'ring-clip': async (env) => {
    await media(env)
    const R = await made(editor().addCarouselClip(topVideoTrack(), 0), 'addCarouselClip')
    focus(R)
    return { ids: { R } }
  },
  'title-clip': async (env) => {
    const { m, P } = await photoClip(env)
    const base = clipById(P)
    const T = 'census-title'
    editor().update((p) => ({
      ...p,
      assets: [
        ...p.assets,
        { ...m.photos[2], id: 'census-title-asset', name: 'census title', durationFrames: 300 }
      ],
      clips: [
        ...p.clips,
        {
          ...base,
          id: T,
          assetId: 'census-title-asset',
          trackId: topVideoTrack(),
          start: 0,
          duration: 60,
          crop: undefined,
          title: { template: 'census', texts: ['First', 'Second'], version: 1 }
        } as Clip
      ]
    }))
    focus(T)
    return { ids: { T } }
  },

  mask: async (env) => maskClip(env, 'blur', true),
  'mask-still': async (env) => maskClip(env, 'blur', false),
  'mask-grade': async (env) => maskClip(env, 'grade', true),
  keyframes: async (env) => {
    const m = await media(env)
    const P = place(m.photos[0].id)
    editor().select(P)
    editor().setKeyframe(P, 'zoom', 0, 1.2)
    editor().setKeyframe(P, 'zoom', 60, 1.5)
    const start = clipById(P).start
    // Two points on the motion path, so it has something to clear.
    editor().setPlayhead(start + 10)
    editor().addWaypoint(P)
    editor().setPlayhead(start + 40)
    editor().addWaypoint(P)
    editor().setPlayhead(start)
    return { ids: { P } }
  },

  /* ---- the Output and Export settings */
  /* a clip being split: the strip's line and its Stop (the store's own state, no split) */
  'timeline-splitting': async () => {
    useEditor.setState({ splitting: { stage: 'split', progress: 0.42 } })
    return {}
  },
  /* a clip whose own sound is off: the mark before its name */
  'timeline-quiet': async (env) => {
    const { V } = await videoClip(env)
    editor().toggleClipMute(V)
    return { ids: { V } }
  },
  /* only a part of a clip's sound (components/PartLevel.tsx): the marks on the selected clip, a part made of them, and the marks somewhere else */
  'part-marks': async (env) => {
    const { V } = await videoClip(env)
    marksOn(V, 10, 30)
    return { ids: { V } }
  },
  'part-changed': async (env) => {
    const { V } = await videoClip(env)
    marksOn(V, 10, 30)
    editor().pullPart(clipById(V), { from: 10, to: 30 }, -0.25)
    return { ids: { V } }
  },
  'part-marks-elsewhere': async (env) => {
    const { V } = await videoClip(env)
    const { duration } = clipById(V)
    marksOn(V, duration + 10, duration + 30)
    return { ids: { V } }
  },
  'timeline-marks': async (env) => {
    await photoClip(env)
    editor().select(null)
    editor().setRangeIn(0)
    editor().setRangeOut(30)
    return {}
  },
  'export-jobs': async () => {
    editor().setJobs([job('running', 'export', 'running', 0.4), job('done', 'export', 'done', 1)])
    return {}
  },
  /*
   * How the last export ended, in EXPORT's header (shared/render/exportHeadline.ts):
   * nothing under way, and the last RENDER — a job the export queued, whose
   * presetId is 'render' (main/ipc.ts) — done, failed, or one waiting its turn.
   */
  'export-done': async () => {
    editor().setJobs([job('census-render', 'render', 'done', 1)])
    return {}
  },
  'export-failed': async () => {
    editor().setJobs([
      // What main stores for an export that failed with no cause it can name (shared/errorText.ts exportFailure).
      { ...job('census-render', 'render', 'failed', 0.3), finishedAt: Date.now() - 1000, error: PLAIN_EXPORT_FAILED }
    ])
    return {}
  },
  'export-waiting': async () => {
    editor().setJobs([job('census-render', 'render', 'queued', 0)])
    return {}
  },
  /*
   * An export being prepared (Round 2, item 9): its cards drawn before it is
   * queued, three of twelve so far. The Exports list's first row, with its X,
   * and the header's bar with the strip closed. The store's own state, as
   * onExport sets it (the harness's chooseExportPath gives no file, so the
   * flow itself never gets this far here).
   */
  'export-preparing': async () => {
    editor().setExportPreparing({ id: '0123456789ab', name: 'census-9x16.mp4', stage: 'cards', done: 3, total: 12 })
    return {}
  },
  /*
   * '+ Save current' pressed (Round 2, item 7): the field that names the
   * settings, the component's own state, so it is opened the way a person
   * opens it, by the click, once the strip is open; a second press closes it.
   */
  'preset-naming': async () => ({
    show: async () => click(buttonByText((t) => t === '+ Save current', 'EXPORT’s + Save current')),
    close: async () => {
      if (document.querySelector('[aria-label="Name these settings"]')) {
        await click(buttonByText((t) => t === '+ Save current', 'EXPORT’s + Save current'))
      }
    }
  }),
  'saved-preset': async () => {
    await editor().savePreset({
      ...editor().exportChoice,
      id: 'census-preset',
      name: 'Census preset',
      aspect: '9:16',
      crf: 20,
      preset: 'medium',
      loudness: -14,
      captions: true,
      suffix: '-census'
    } as Parameters<ReturnType<typeof useEditor.getState>['savePreset']>[0])
    return { close: async () => editor().removePreset('census-preset') }
  },
  /* a caption style the burn-in cannot draw, so the preview's canvas does */
  'captions-drawn': async () => {
    editor().setCaptionStyle('kinetic')
    return {}
  },
  /*
   * A one-look track in a face libass cannot find by its name (the Clean
   * preset's Montserrat, captions/libassFaces.ts, docs/CLIPS.md §16.131), so
   * the canvas draws it and the note says why. Throws when captionRoute does
   * not answer `face`, so the row cannot pass on another route's note.
   *
   * The face reason holds only when the catalogue has the face (fine-tuning
   * Round 5, item 13), and the harness's catalogue is empty: one Montserrat
   * font entry is put in it, and the catalogue the page had is put back on
   * close (the font picker's library line and LibraryFontLine's rows rely on
   * it being empty). Its file is never read: the bridge refuses font loading,
   * so the canvas draws the fallback face, which is all the note's row needs.
   */
  'captions-drawn-face': async () => {
    const { catalog, root, exists, loadedFonts, failedFonts } = useCatalog.getState()
    catalogWith([
      {
        id: 'census-font-montserrat',
        kind: 'font',
        name: 'Montserrat',
        file: 'fonts/Montserrat-ExtraBold.ttf',
        tags: [],
        meta: { family: 'Montserrat', source: 'bundled' } as unknown as CatalogEntry['meta']
      }
    ])
    editor().setCaptionStyle('clean')
    const routing = captionRoute(editor().project, catalogFamilies(useCatalog.getState().catalog))
    if (!routing.face || routing.route !== 'canvas') throw new Error('census: the Clean preset is not read as a face libass cannot find')
    return { close: async () => useCatalog.setState({ catalog, root, exists, loadedFonts, failedFonts }) }
  },
  /* the captions switch reads the other way */
  'captions-flipped': async () => {
    editor().setCaptionsEnabled(!editor().project.captions.enabled)
    return {}
  },
  /*
   * Smart placement's toggle in the caption block (docs/CLIPS.md §5.4), with
   * no subject track. The page's own AI helper has failed (bridge.ts), so an
   * empty project already shows it greyed with the pointer; these are its
   * other two states: a helper that can find faces ("reframe a clip first"
   * on the tooltip), and one that has not answered yet.
   */
  /*
   * The caption block's Looks row (the clip maker's lane 3, piece 2) with two
   * looks chosen: its line, in each of its four cases. A text style named in
   * the overrides; a Hindi or Telugu track made of the harness's own cluster
   * fixture (graphicCheck.ts INDIC_CLUSTERS, EFFECTS §51's), so captionRoute
   * answers indic. The row and its three choices are on an empty project.
   */
  'captions-looks-two': async () => {
    editor().setCaptionLooks('smart2')
    return {}
  },
  'captions-looks-text-style': async () => {
    editor().setCaptionOverride('textStyleId', TEXT_STYLES[0].id)
    editor().setCaptionLooks('smart2')
    return {}
  },
  'captions-looks-indic': async (env) => {
    const ids = await indicCaptionTrack(env)
    editor().setCaptionLooks('smart2')
    return { ids }
  },
  'captions-looks-indic-text-style': async (env) => {
    const ids = await indicCaptionTrack(env)
    editor().setCaptionOverride('textStyleId', TEXT_STYLES[0].id)
    editor().setCaptionLooks('smart2')
    return { ids }
  },
  /* Two looks chosen, then captions turned off: the row greyed with Smart 2 lit, its line hidden (the face a person sees on a project saved with looks). */
  'captions-looks-off': async () => {
    editor().setCaptionLooks('smart2')
    editor().setCaptionsEnabled(false)
    return {}
  },
  'captions-placement-no-track': async () => {
    editor().setHelperStatus(harnessReadyHelper())
    return {}
  },
  /*
   * OUTPUT's "My look" (creator style, piece 2; docs/CLIPS.md §10). Two
   * saved, the second the project's (marked); the save form open; and each
   * note the section can show, from the import, save, apply or export that
   * says it.
   */
  'looks-saved': async () =>
    lookState(async () => {
      await editor().saveLook({ name: 'Census look one' })
      editor().setGraphicsStyle('neon')
      await editor().saveLook({ name: 'Census look two' })
    }),
  'look-form': async () =>
    lookState(async () => {
      editor().startLookSave()
    }),
  'look-name-needed': async () =>
    lookState(async () => {
      await editor().saveLook({ name: '' })
    }),
  'look-list-full': async () =>
    lookState(async () => {
      for (let n = 1; n <= SAVED_LOOKS_MAX; n++) await editor().saveLook({ name: `Census look ${n}` })
      await editor().saveLook({ name: 'Census look one more' })
    }),
  'look-exported': async () =>
    lookState(async () => {
      await editor().saveLook({ name: 'Census look' })
      await editor().exportSavedLook('Census look')
    }),
  'look-export-failed': async () =>
    lookState(async () => {
      await editor().saveLook({ name: 'Census look' })
      harnessLookFile.failWrite = true
      await editor().exportSavedLook('Census look')
    }),
  /* a look naming a caption font this computer does not have, applied (the page's catalogue has loaded, so it is known) */
  'look-font-missing': async () =>
    lookState(async () => {
      if (useCatalog.getState().catalog === null) throw new Error('the catalogue has not loaded, so a missing font cannot be known')
      const look = lookFromProject({ captions: { enabled: true, styleId: 'pop', overrides: { fontFamily: 'Nowhere Census Sans' } } }, { name: 'Census look' })
      await importText(serializeLook(look))
      editor().applySavedLook('Census look')
    }),
  'look-refused-damaged': async () => lookState(() => importText('not a look')),
  'look-refused-not-a-look': async () => lookState(() => importText(JSON.stringify({ kind: 'something else' }))),
  'look-refused-newer': async () =>
    lookState(() => importText(lookText({ styleId: 'pop' }, { styleId: 'clean' }, { schema: LOOK_SCHEMA + 1 }))),
  'look-refused-large': async () => lookState(() => importText(`{"pad":"${'z'.repeat(70_000)}"}`)),
  'look-refused-caption-style': async () => lookState(() => importText(lookText({ styleId: 'census-no-such' }, { styleId: 'clean' }))),
  'look-refused-graphic-style': async () => lookState(() => importText(lookText({ styleId: 'pop' }, { styleId: 'census-no-such' }))),
  /* a file under a taken name, its author line past the cap, an unknown text style and animation, and two settings that cannot be used */
  'look-import-changed': async () =>
    lookState(async () => {
      await editor().saveLook({ name: 'Census look' })
      await importText(
        lookText(
          { styleId: 'pop', overrides: { textStyleId: 'census-no-such', animationId: 'census-no-such', fontSize: 'big', wordsPerLine: -3 } },
          { styleId: 'clean' },
          { author: 'x'.repeat(200) }
        )
      )
    }),
  /* one setting that cannot be used */
  'look-import-dropped-one': async () =>
    lookState(() => importText(lookText({ styleId: 'pop', overrides: { fontSize: 'big' } }, { styleId: 'clean' }))),
  'captions-placement-starting': async () => {
    editor().setHelperStatus(null)
    return {}
  },
  'export-bitrate': async () => {
    editor().setExportChoice({ bitrateKbps: 8000 })
    return {}
  },
  'loudness-off': async () => {
    editor().setLoudness(undefined)
    return {}
  },
  'encoders-unknown': async () => {
    useEditor.setState({ encoders: null })
    return {}
  },
  'encoder-prores': async () => {
    useEditor.setState({ encoders: [{ id: 'libx264', ok: true }, { id: 'prores_ks', ok: true }] })
    editor().setExportChoice({ encoder: 'prores_ks', container: 'mov' })
    return {}
  },
  'encoder-broken': async () => {
    editor().setExportChoice({ encoder: 'libx265' })
    return {}
  },
  'encoder-hardware': async () => {
    useEditor.setState({ encoders: [{ id: 'libx264', ok: true }, { id: 'h264_videotoolbox', ok: true }] })
    editor().setExportChoice({ encoder: 'h264_videotoolbox', bitrateKbps: null })
    return {}
  },
  'caption-fontpicker': async () => ({
    show: async () => click(buttonByText((t) => t.startsWith('Font'), 'the caption Font button')),
    close: escape
  }),
  'style-gallery': async () => ({
    show: async () => click(buttonByText((t) => t.startsWith('Browse all'), 'the caption Browse all')),
    close: escape
  }),

  /* ---- the Shelf's tools */
  'offline-asset': async (env) => {
    const m = await media(env)
    editor().update((p) => ({
      ...p,
      assets: p.assets.map((a) => (a.id === m.photos[0].id ? { ...a, offline: true } : a))
    }))
    return {}
  },
  /*
   * The offline bar's second line (relink.ts madeElsewhereNote): one missing
   * file in the app's own voiceover folder, so the line is drawn.
   */
  'offline-voiceover': async (env) => {
    const m = await media(env)
    editor().update((p) => ({
      ...p,
      assets: p.assets.map((a) =>
        a.id === m.photos[0].id ? { ...a, offline: true, path: '/Users/x/Library/Application Support/3dit/voiceover/take.wav' } : a
      )
    }))
    return {}
  },
  /*
   * Files being imported (POLISH.md Round 6 item 5): the line under the
   * Upload button, read off the store's session-only count, as a drop of a
   * card's worth of files shows it while main probes them.
   */
  'pool-importing': async () => {
    useEditor.setState({ importing: 300 })
    return {}
  },
  /*
   * A video this computer's preview cannot show (Round 6 item 1), marked
   * through the store as the preview's own <video> marks it: its pool
   * thumbnail says "No preview". The census video itself plays.
   */
  'pool-no-preview': async (env) => {
    const m = await media(env)
    const video = editor().project.assets.find((a) => a.id === m.video.id)
    if (!video) throw new Error('census: the census video is not in the project')
    // The mark waits for the probe to read the file; the bridge's probe reads any path.
    await editor().markUnplayable(video)
    if (editor().unplayable[unplayableKey(video)] !== true) throw new Error('census: the census video was not marked')
    return {}
  },
  /*
   * A cut-out whose outline was left on another computer: printed whole under
   * a stand-in's name, which here is put behind the picture's own address. The
   * bar's press cuts it (`__forgeHelperStub`, `__forgeSubjectStub.onDisk`).
   */
  'pool-cutouts-left': async (env) => {
    const { P } = await photoClip(env)
    await editor().setPrintedDots(P, { cut: false })
    const printed = clipById(P).assetId
    editor().update((p) => ({
      ...p,
      assets: p.assets.map((a) => (a.id === printed && a.cutout ? { ...a, path: `${a.path}#/0123456789abcdef-1274.uncut.png`, cutout: { ...a.cutout, cut: 'subject' } } : a))
    }))
    return { ids: { P } }
  },
  /*
   * Something dragged over the Upload tile. The drop zone is the pool's own
   * root (MediaPool.tsx), found by structure — the first element in the open
   * tool's panel — never by the Upload button's words, which are counted.
   */
  'pool-dragover': async () => {
    const pool = (): Element => {
      const [panel] = homeRoots('upload')
      const root = panel?.firstElementChild
      if (!root) throw new Error('census: the Upload tile shows no pool to drag over')
      return root
    }
    return {
      show: async () => {
        pool().dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true }))
        await frames()
      },
      close: async () => {
        pool().dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true }))
        await frames()
      }
    }
  },
  /*
   * More than one page (Library PAGE = 120) and two categories, for the chips
   * and "Loading more". Nothing is clicked: the Library opens on Stickers by
   * itself (the user, WINDOW.md §7.6), and these rows are how that is checked —
   * on any other drawer they are not there.
   */
  'library-stickers': async () => {
    catalogWith(stickers(130))
    return {}
  },
  'library-sfx': async () => {
    catalogWith(sfx(3))
    return { show: async () => click(buttonByText((t) => t.startsWith('SFX'), 'the SFX chip')) }
  },
  /* a library with sounds in it, open on Stickers: an empty DRAWER, which has its own way to get more */
  'library-empty-drawer': async () => {
    catalogWith(sfx(3))
    return {}
  },
  /* Round 8 item 7: each empty drawer says where its files come from (Stickers' line is the 'none' state's, Transitions' the built-ins'); an empty Props drawer is a damaged copy, and says that */
  'library-empty-props': async () => libraryEmptyDrawer('Props', EMPTY_DRAWER_LINE.prop),
  /*
   * The Props drawer with props in it: Place props on spoken words over the
   * pictures in their groups (UI round 1, builds 4 and 5). At rest on an empty project, so with the
   * line for no transcribed clip; with a dozen props placed, the most its list
   * of reasons holds, and nothing selected; the same with a clip selected, so
   * the Trimmer dock under it (the overlap check's own state: no row); and
   * while Beat sync builds. And a new install's (no row, the overlap check's
   * own state): the app's own pictures, and the pack list under them.
   */
  'library-props': async () => libraryProps(),
  'library-props-fresh': async () => libraryProps(true),
  'library-props-placed': async (env) => {
    const { P } = await photoClip(env)
    const base = clipById(P)
    editor().update((p) => ({
      ...p,
      clips: [
        ...p.clips,
        ...Array.from({ length: 12 }, (_, i) => ({
          ...base,
          id: `census-prop-clip-${i}`,
          start: base.start + base.duration * (i + 1),
          generatedBy: { rule: PROP_RULE, reason: `"census" matched prop ${i}` }
        }))
      ]
    }))
    editor().select(null)
    return { ids: { P }, ...libraryProps() }
  },
  'library-props-dock': async (env) => {
    const built = await RECIPES['library-props-placed'](env)
    editor().select(built.ids!.P)
    return built
  },
  /* A prop of the app's own, placed: its sound is on the track it brought, named in the timeline. */
  'prop-sound': async (env) => {
    const { photos } = await media(env)
    const prop = { ...photos[0], id: 'census-prop', path: `/census/${APP_PROPS_FOLDER}/camera.png`, name: 'camera.png', library: true as const }
    editor().update((p) => ({ ...p, assets: [...p.assets, prop] }))
    place(prop.id)
    if (!editor().project.clips.some(isPropSound)) throw new Error('census: the prop brought no sound')
    return {}
  },
  'library-props-waits': async (env) => {
    await RECIPES['reel-building'](env)
    return libraryProps()
  },
  'library-empty-titles': async () => libraryEmptyDrawer('Titles', EMPTY_DRAWER_LINE.title),
  'library-empty-sfx': async () => libraryEmptyDrawer('SFX', EMPTY_DRAWER_LINE.sfx),
  'library-empty-fonts': async () => libraryEmptyDrawer('Fonts', EMPTY_DRAWER_LINE.font),
  /*
   * Round 8 item 7: a search that empties a drawer, typed long so the overlap
   * check sees the line wrap: it says so with the words and the drawer, and
   * nothing under it. THROWS when the line does not come, or a Get button or
   * a folder line comes with it. Close empties the box.
   */
  'library-no-match': async () => {
    catalogWith(sfx(3))
    const query = 'a long search for something this library does not hold at all'
    const box = (): HTMLInputElement => {
      const found = homeRoots('library')
        .map((root) => root.querySelector<HTMLInputElement>('input[placeholder="Search the library"]'))
        .find((el) => el !== null)
      if (!found) throw new Error('census: the Library shows no search box')
      return found
    }
    return {
      show: async () => {
        typeIn(box(), query)
        await frames()
        libraryShows(noMatchesLine(query, 'Stickers'))
        const below = homeRoots('library').flatMap((root) => [...root.querySelectorAll<HTMLButtonElement>('button')]).filter((b) => /^Get .+ →$/.test((b.textContent ?? '').trim()))
        if (below.length > 0) throw new Error('census: a search that matched nothing offers a download')
        if (homeRoots('library').some((root) => (root.textContent ?? '').includes('Looked in'))) throw new Error('census: the Library shows a folder line')
      },
      close: async () => {
        typeIn(box(), '')
        await frames()
      }
    }
  },
  /*
   * Round 8 item 6: a sound playing in the Library, its row titled Stop with
   * a square. The harness's sounds are no files, so play() is let resolve
   * while the row is pressed and put back after; close presses the row again,
   * which stops it. THROWS when the row does not say Stop, or does not stop.
   */
  'library-sfx-playing': async () => {
    catalogWith(sfx(3))
    const realPlay = HTMLMediaElement.prototype.play
    const row = (title: string): HTMLElement | null =>
      homeRoots('library')
        .map((root) => root.querySelector<HTMLElement>(`[data-library-sfx][title="${title}"]`))
        .find((el) => el !== null) ?? null
    return {
      show: async () => {
        await libraryChip('SFX')
        HTMLMediaElement.prototype.play = () => Promise.resolve()
        try {
          const first = row(SFX_PLAY_TITLE)
          if (!first) throw new Error('census: the Library shows no sound to play')
          await click(first)
          if (!row(SFX_STOP_TITLE)) throw new Error('census: a sound pressed in the Library is not shown playing')
        } catch (err) {
          HTMLMediaElement.prototype.play = realPlay
          throw err
        }
      },
      close: async () => {
        const playing = row(SFX_STOP_TITLE)
        if (playing) await click(playing)
        HTMLMediaElement.prototype.play = realPlay
        if (row(SFX_STOP_TITLE)) throw new Error('census: pressing the playing sound did not stop it')
      }
    }
  },
  /*
   * One transition in the library: the Transitions tile opens the Library on
   * its Transitions drawer, where it shows — the Library tile, on Stickers,
   * would show "Nothing here." instead.
   */
  'library-transitions': async () => {
    catalogWith(transitions(1))
    return {}
  },
  /*
   * The Library on its Graphics drawer (try-out 1 piece 6): one tile per
   * template the Library offers, drawn in the project's look, with a
   * catalogue (three sounds) and with none (still loading). The drawer needs
   * no catalogue: its tiles show where "No library loaded" would.
   */
  'library-graphics': async () => {
    catalogWith(sfx(3))
    return { show: graphicsDrawer }
  },
  'library-graphics-loading': async () => {
    useCatalog.setState({ catalog: null, loading: true, error: null })
    return { show: graphicsDrawer }
  },
  /*
   * A Graphics tile clicked over the census video, at the playhead: the
   * counter lands on the top video track, selected, and the dock shows its
   * Graphic panel with the note that no words tie it. A second click at the
   * same playhead is refused with the Add path's notice ("another graphic is
   * on screen then"), which stays in the notices: THROWS when either does
   * not come out so. On screen with
   * `__forgeCensus({ needs: ['library-graphic-placed'], keep: true })`.
   */
  'library-graphic-placed': async (env) => {
    await videoClip(env)
    await openHome('library')
    await graphicsDrawer()
    const tile = (): HTMLElement => {
      const found = homeRoots('library')
        .map((root) => root.querySelector<HTMLElement>('[data-library-graphic="counter"]'))
        .find((el) => el !== null)
      if (!found) throw new Error('census: the Graphics drawer shows no Counter tile')
      return found
    }
    await click(tile())
    const placed = editor().project.clips.filter((c) => c.graphic?.data.template === 'counter' && c.generatedBy?.rule === LIBRARY_GRAPHIC_RULE)
    if (placed.length !== 1 || editor().selectedClipId !== placed[0].id) {
      throw new Error(`census: a click on the Counter tile placed ${placed.length} counters, selected ${JSON.stringify(editor().selectedClipId)}`)
    }
    await click(tile())
    const again = editor().project.clips.filter((c) => c.graphic?.data.template === 'counter').length
    const last = editor().notices[editor().notices.length - 1]?.text
    if (again !== 1 || last !== ON_SCREEN_REASON) {
      throw new Error(`census: a second click at the same playhead left ${again} counters and the notice ${JSON.stringify(last)}`)
    }
    return { ids: { G: placed[0].id } }
  },
  /* one pack in each state the list can show a button for */
  'packs-states': async () => {
    const busy = pack('busy', { kind: 'available' })
    const failed = pack('failed', { kind: 'available' })
    packsAre({
      packs: [busy, failed, pack('stale', { kind: 'stale', installed: 1 }), pack('installed', { kind: 'installed', version: 2 })],
      inFlight: new Map([[busy.id, { progress: 0.4, message: 'census: downloading' }]]),
      failed: new Map([[failed.id, 'census: the download failed']])
    })
    return {}
  },
  'packs-error': async () => {
    packsAre({ packs: [], error: 'census: the list could not be fetched' })
    return {}
  },
  'packs-none': async () => {
    packsAre({ packs: [] })
    return {}
  },
  'packs-unreleased': async () => {
    packsAre({ packs: [pack('unreleased', { kind: 'unpublished' })] })
    return {}
  },
  /* a held pack (the sticker packs and the meme sounds since 2026-12-16): Coming soon, not pressable */
  'packs-held': async () => {
    packsAre({ packs: [pack('held', { kind: 'held' })] })
    return {}
  },
  /* the install's last stretch (Round 8, item 11): main has said it is done and rescans; Finishing…, not pressable */
  'packs-finishing': async () => {
    const finishing = pack('finishing', { kind: 'available' })
    packsAre({ packs: [finishing], inFlight: new Map([[finishing.id, { progress: 1, message: 'census: installed' }]]) })
    return {}
  },
  /* Remove pressed on an installed pack: the row asks first (Round 8, item 8); close answers Keep it */
  'packs-remove-asked': async () => packRemoveAsked(pack('installed', { kind: 'installed', version: 2 })),
  /* the same on an installed held pack, with its own question */
  'packs-remove-asked-held': async () => packRemoveAsked(pack('installed-held', { kind: 'installed', version: 2, held: true })),
  /*
   * A sound picked in the Library, in the Trimmer dock before it is placed —
   * the dock shows for it with nothing selected. Its rows are all in `dock`,
   * so `close` runs once: leaving the Library has to end the audition and take
   * the dock away (Library.tsx), which `fresh` alone would never see, because
   * it puts the store back first.
   */
  audition: async () => {
    catalogWith(sfx(1))
    await openHome('library')
    await click(buttonByText((t) => t.startsWith('SFX'), 'the SFX chip'))
    const row = document.querySelector<HTMLElement>('[title="Play and show in the trimmer"]')
    if (!row) throw new Error('census: the Library shows no sound to audition')
    await click(row)
    if (!editor().audition) throw new Error('census: clicking a Library sound did not audition it')
    return {
      close: async () => {
        await shelfShows(null)
        await noDock()
      }
    }
  },
  'ingest-range': async () => {
    await youtube({ useRange: true })
    return {}
  },
  'ingest-instrumental': async () => {
    await youtube({ kind: 'instrumental' })
    return {}
  },
  /*
   * The kinds row's lists unfolded (the clip maker's layout, piece 4): the
   * chosen kind's chip is the list's button, and its choices sit under the
   * row in the flow. Opened through the store as the chip opens them; folded,
   * only the chosen one is on screen, on the chip.
   */
  'link-qualities': async () => {
    editor().setFoldDownOpen('link-quality')
    return {}
  },
  'link-formats': async () => {
    await youtube({ kind: 'instrumental' })
    editor().setFoldDownOpen('link-format')
    return {}
  },
  'ingest-bad-link': async () => {
    await youtube({ url: 'not a link' })
    return {}
  },
  /*
   * The URL tile's transcript (CLIPS.md §3b): the bridge's twelve-row talk
   * with three chapters — rows, the handles resting at the ends, the chips,
   * Clip it greyed until a run is picked.
   */
  'link-transcript': async () => {
    await linkWords()
    return {}
  },
  /*
   * Best clips (CLIPS.md §7.5): Analyse at 1 min on the twelve-row talk with
   * no model (the bridge's director status has none), so the talk's own
   * signals pick: three cards, each "Picked from the talk's own signals",
   * and the no-model note under them.
   */
  'link-best-clips': async () => {
    await linkWords()
    await editor().analyseBestClips()
    const shown = editor().bestClips.last?.result.cards.length ?? 0
    if (shown !== 3) throw new Error(`census: Analyse on the bridge's talk gave ${shown} cards, not 3`)
    return {}
  },
  /*
   * The same Analyse with the harness's model stub answering (bestClipsStub.ts
   * 'good': the first three ids of the request's own menu, titled with their
   * windows' words): three cards, each "Picked by the model". The stub stands
   * in for the bridge's status and complete for the press only.
   */
  'link-best-clips-model': async () => {
    const transcript = await linkWords()
    const meta = editor().urlSource?.meta ?? null
    const forge = window.forge as unknown as Record<string, unknown>
    const kept = { directorStatus: forge.directorStatus, directorComplete: forge.directorComplete }
    Object.assign(forge, {
      directorStatus: async () => STUB_READY,
      directorComplete: stubComplete('good', { transcript, heatmap: meta?.heatmap ?? null, language: meta?.language ?? '', targetMs: editor().bestClips.targetMs })
    })
    try {
      await editor().analyseBestClips()
    } finally {
      Object.assign(forge, kept)
    }
    const cards = editor().bestClips.last?.result.cards ?? []
    if (cards.length !== 3 || cards.some((c) => c.scoredBy !== 'model')) throw new Error(`census: the model stub's Analyse gave ${cards.length} cards, ${cards.filter((c) => c.scoredBy === 'model').length} of them the model's, not 3`)
    return {}
  },
  /*
   * The same Analyse with the harness's model stub answering cut off
   * (bestClipsStub.ts 'cut-off': half an object, truncated, and again when
   * askStructured asks with more room): the signals' three cards and the
   * ran-out-of-room note (MODEL_NO_ROOM_NOTE) under them.
   */
  /*
   * The same Analyse with the model asked and never answering, and the
   * running line's Stop pressed through the store (Round 6, item 10): the
   * signals' three cards and the stopped note under them.
   */
  'link-best-clips-stopped': async () => {
    await linkWords()
    const forge = window.forge as unknown as Record<string, unknown>
    const kept = { directorStatus: forge.directorStatus, directorComplete: forge.directorComplete }
    Object.assign(forge, {
      directorStatus: async () => STUB_READY,
      directorComplete: () => new Promise<never>(() => undefined)
    })
    try {
      const run = editor().analyseBestClips()
      await frames()
      editor().stopBestClips()
      await run
    } finally {
      Object.assign(forge, kept)
    }
    const result = editor().bestClips.last?.result
    if (!result || result.modelNote !== MODEL_STOPPED_NOTE || result.cards.length !== 3) {
      throw new Error(`census: the stopped Analyse gave ${result?.cards.length ?? 0} cards and the note ${JSON.stringify(result?.modelNote ?? null)}`)
    }
    return {}
  },
  'link-best-clips-no-room': async () => {
    const transcript = await linkWords()
    const meta = editor().urlSource?.meta ?? null
    const forge = window.forge as unknown as Record<string, unknown>
    const kept = { directorStatus: forge.directorStatus, directorComplete: forge.directorComplete }
    Object.assign(forge, {
      directorStatus: async () => STUB_READY,
      directorComplete: stubComplete('cut-off', { transcript, heatmap: meta?.heatmap ?? null, language: meta?.language ?? '', targetMs: editor().bestClips.targetMs })
    })
    try {
      await editor().analyseBestClips()
    } finally {
      Object.assign(forge, kept)
    }
    const result = editor().bestClips.last?.result
    if (!result || result.modelNote !== MODEL_NO_ROOM_NOTE || result.cards.length !== 3) {
      throw new Error(`census: the cut-off stub's Analyse gave ${result?.cards.length ?? 0} cards and the note ${JSON.stringify(result?.modelNote ?? null)}`)
    }
    return {}
  },
  /*
   * Direct asking again because the model's first answer ran out of room
   * (askStructured's 'no-room' retry): the button reads the stage. Set
   * through the store, as a run in flight is; `fresh` puts it back.
   */
  'director-asking-more-room': async () => {
    useEditor.setState({ directing: true, directStage: DIRECT_STAGE_MORE_ROOM })
    return {}
  },
  /*
   * An ad Direct landed with no beats to cut on (docs/BETA.md R1: a song read
   * and found to have none): the note on its own line under the result, never
   * folded among the notes. Set through the store, as a run leaves it.
   */
  'director-no-beats': async (env) => {
    await directorAd(env)
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [NO_BEATS_NOTE], baseline: true } })
    return {}
  },
  /*
   * The same, when the song was never read (the whole-group review): the ask
   * failed with the AI helper installed (stopped, broken) or not installed —
   * each its own line, so a fresh install is not told its song has no beats.
   */
  'director-beats-unread': async (env) => {
    await directorAd(env)
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [BEATS_UNREAD_NOTE], baseline: true } })
    return {}
  },
  'director-beats-need-helper': async (env) => {
    await directorAd(env)
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [BEATS_NEED_HELPER_NOTE], baseline: true } })
    return {}
  },
  /*
   * An ad whose copy the rules changed (docs/BETA.md R3): the three notes, as
   * the store's describeProblem gives them (their words alone), shown by
   * clicking "3 notes" open as a person does — the list is the panel's own state.
   */
  'director-copy-notes': async (env) => {
    await directorAd(env)
    useEditor.setState({
      lastDirection: { model: '', reasoning: '', problems: [BRAND_SCRIPT_NOTE, REPEATED_HEADLINE_NOTE, CTA_REPLACED_NOTE], baseline: true }
    })
    return {
      show: async () => click(buttonByText((t) => t === '3 notes', 'the Director’s "3 notes"'))
    }
  },
  /*
   * The Director's pictures with the first photo left out by its switch
   * (docs/BETA.md R2 item 3): that row reads "Put back", the header counts
   * the ad less it. Through the store's own action, as the switch calls it.
   */
  'director-left-out': async (env) => {
    const { m, P } = await photoClip(env)
    editor().setAssetLeftOut(m.photos[0].id, true)
    return { ids: { P } }
  },
  /*
   * Every picture in the Director's list left out (the census's three photos
   * and its video): the line under the list says why Direct is greyed out.
   */
  'director-all-left-out': async (env) => {
    const { m, P } = await photoClip(env)
    for (const asset of [...m.photos, m.video]) editor().setAssetLeftOut(asset.id, true)
    return { ids: { P } }
  },
  /*
   * Best clips' length list unfolded (the clip maker's layout, piece 2): the
   * four lengths under "Duration", opened through the store as its button
   * opens it. Folded, only the chosen one is on screen, on the button.
   */
  'link-best-lengths': async () => {
    await linkWords()
    editor().setFoldDownOpen('best-length')
    return {}
  },
  /*
   * Best clips' count list unfolded (the clip maker's lane 2): 1 to 4 and
   * Custom under "How many", opened through the store as its chip opens it.
   */
  'link-best-counts': async () => {
    await linkWords()
    editor().setFoldDownOpen('best-count')
    return {}
  },
  /* Custom pressed: the number box on the list's line, holding the count (3) */
  'link-best-count-custom': async () => {
    await linkWords()
    editor().setFoldDownOpen('best-count')
    editor().setBestClipsPicksText('3')
    return {}
  },
  /* the Custom box holding 10, the widest count: "How many · 10" is the row's tightest case at the 240 px column (the whole-lane review) */
  'link-best-count-custom-wide': async () => {
    await linkWords()
    editor().setBestClipsPicks(10)
    editor().setFoldDownOpen('best-count')
    editor().setBestClipsPicksText('10')
    return {}
  },
  /* a count out of range typed in the Custom box: refused in place, the range said */
  'link-best-count-refused': async () => {
    await linkWords()
    editor().setFoldDownOpen('best-count')
    editor().setBestClipsPicksText('11')
    return {}
  },
  /* Best clips' size list unfolded: 16:9, 9:16 and 1:1 under "Size" */
  'link-best-sizes': async () => {
    await linkWords()
    editor().setFoldDownOpen('best-size')
    return {}
  },
  /*
   * Best clips' captions list unfolded (the clip maker's lane 3, piece 3):
   * One look (chosen), Smart 2, Smart 3 and Custom under "Captions", opened
   * through the store as its chip opens it.
   */
  'link-best-captions': async () => {
    await linkWords()
    editor().setBestClipsCaptionChoice('one')
    editor().setFoldDownOpen('best-captions')
    return {}
  },
  /* the chip folded, reading "Captions · Smart 2" */
  'link-best-captions-smart2': async () => {
    await linkWords()
    editor().setBestClipsCaptionChoice('smart2')
    return {}
  },
  /* the chip folded, reading "Captions · Smart 3" */
  'link-best-captions-smart3': async () => {
    await linkWords()
    editor().setBestClipsCaptionChoice('smart3')
    return {}
  },
  /* the chip folded, reading "Captions · Custom" */
  'link-best-captions-custom-folded': async () => {
    await linkWords()
    editor().setBestClipsCaptionChoice('custom')
    return {}
  },
  /* Custom chosen, the list open: Font, Size with its "-" and "+", Place with Top, Middle and Bottom on the list's line */
  'link-best-captions-custom': async () => {
    await linkWords()
    editor().setBestClipsCaptionChoice('custom')
    editor().setFoldDownOpen('best-captions')
    return {}
  },
  /*
   * Custom's three controls open WHILE an Analyse of this link runs (the
   * whole-lane review): the captions list stays open in a run, How many and
   * Duration greyed, the spinner in Analyse, the row at its most lines.
   */
  'link-best-captions-custom-running': async () => {
    const transcript = await linkWords()
    const source = editor().urlSource
    if (!source) throw new Error('census: the talk has no transcript on screen')
    editor().setBestClipsCaptionChoice('custom')
    editor().setFoldDownOpen('best-captions')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: source.linkKey, targetMs: s.bestClips.targetMs, picks: 3, transcript } } }))
    return {}
  },
  /*
   * Best clips' Music (the clip maker's lane 4, piece 1). Each recipe sets the
   * choice itself (session state the page may hold from a check): the chip
   * folded Off; its list unfolded with nothing chosen yet (Off and Choose a
   * song…); a song chosen, folded at the chip's longest reading and unfolded
   * (the song a choice of its own); the refusal line; and the list open,
   * its refusal line shown, while Analyse runs: the row at its most lines.
   */
  'link-best-music-off': async () => {
    await linkWords()
    useEditor.setState({ bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false })
    return {}
  },
  'link-best-music': async () => {
    await linkWords()
    useEditor.setState({ bestClipsMusic: MUSIC_OFF, bestClipsMusicRefused: false })
    editor().setFoldDownOpen('best-music')
    return {}
  },
  'link-best-music-song': async () => {
    await linkWords()
    useEditor.setState({ bestClipsMusic: { song: CENSUS_SONG, known: CENSUS_SONG }, bestClipsMusicRefused: false })
    return {}
  },
  'link-best-music-song-open': async () => {
    await linkWords()
    useEditor.setState({ bestClipsMusic: { song: CENSUS_SONG, known: CENSUS_SONG }, bestClipsMusicRefused: false })
    editor().setFoldDownOpen('best-music')
    return {}
  },
  'link-best-music-refused': async () => {
    await linkWords()
    useEditor.setState({ bestClipsMusic: { song: CENSUS_SONG, known: CENSUS_SONG }, bestClipsMusicRefused: true })
    editor().setFoldDownOpen('best-music')
    return {}
  },
  'link-best-music-running': async () => {
    const transcript = await linkWords()
    const source = editor().urlSource
    if (!source) throw new Error('census: the talk has no transcript on screen')
    useEditor.setState({ bestClipsMusic: { song: CENSUS_SONG, known: CENSUS_SONG }, bestClipsMusicRefused: true })
    editor().setFoldDownOpen('best-music')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: source.linkKey, targetMs: s.bestClips.targetMs, picks: 3, transcript } } }))
    return {}
  },
  /*
   * Best clips' Transitions (the clip maker's lane 4, piece 2), on the owner's
   * own video (on a link it is greyed, reading Off: every link state shows
   * that): its list unfolded, Off chosen (each recipe sets the choice: session
   * state a check may leave); the chip On, folded (its lit reading); and the
   * list open while Analyse runs (the row at its most lines with a file).
   */
  'file-best-transitions': async () => {
    await fileChosen()
    useEditor.setState({ bestClipsTransitions: false })
    editor().setFoldDownOpen('best-transitions')
    return {}
  },
  'file-best-transitions-on': async () => {
    await fileChosen()
    useEditor.setState({ bestClipsTransitions: true })
    return {}
  },
  'file-best-transitions-running': async () => {
    await fileWordsId()
    const source = urlSourceFor(editor())
    if (!source?.file || !source.transcript) throw new Error('census: the file has no words to analyse')
    useEditor.setState({ bestClipsTransitions: true, bestClipsMusic: { song: CENSUS_SONG, known: CENSUS_SONG }, bestClipsMusicRefused: false })
    editor().setFoldDownOpen('best-transitions')
    const transcript = source.transcript
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: source.linkKey, targetMs: s.bestClips.targetMs, picks: 3, transcript } } }))
    return {}
  },
  /* three cards clipped, the transitions step's lines: blended, the first clip, a link's */
  'link-best-clips-clipped-transitions': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [], [
      ...blendLines(['joined', 'first']),
      { state: 'skipped', text: STEP_TEXT.transitionsLink }
    ]),
  /* and when it did not blend: no footage to spare, not a clip Clip it made, a gap */
  'link-best-clips-clipped-transitions-skips': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [], blendLines(['no-footage', 'not-ours', 'apart'])),
  /* the last three: a blend already there, no picture, a clip before with a speed ramp */
  'link-best-clips-clipped-transitions-more': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [], blendLines(['already', 'no-picture', 'ramped'])),
  /* three cards clipped, the music step's lines when it laid the song: laid, laid again, left as you changed it */
  'link-best-clips-clipped-music': async (env) => clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], musicLines(['laid', 'again', 'changed'])),
  /* and when it did not: the project's own music, no room for a track, a song that could not be read */
  'link-best-clips-clipped-music-skips': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [...musicLines(['own', 'no-room']), { state: 'failed', text: STEP_TEXT.musicUnreadable }]),
  /*
   * The music step's lines when the beat was wanted (lane 4, piece 3's sync): laid with the farthest blend said, laid
   * again with every blend on a beat, and laid without the beat for want of the AI helper.
   */
  'link-best-clips-clipped-music-beat': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [
      { state: 'done', text: musicBeatLine(false, { worstMs: 120, fps: 30 }) },
      { state: 'done', text: musicBeatLine(true, { worstMs: 0, fps: 30 }) },
      { state: 'done', text: musicBeatLine(false, { miss: 'no-helper' }) }
    ]),
  /* and laid again without the beat because the helper could not read it (the longest of the sync's lines); and a second card's song whose beat is being read */
  'link-best-clips-clipped-music-beat-unread': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsOn, STEP_TEXT.captionsOn], [
      { state: 'done', text: musicBeatLine(true, { miss: 'unread' }) },
      { state: 'running', text: STEP_TEXT.musicBeatReading }
    ]),
  /* three cards clipped, their captions steps reading the choice's lines: two looks, three looks, your own look */
  'link-best-clips-clipped-looks': async (env) => clippedWithCaptionLines(env, [STEP_TEXT.captionsLooks2, STEP_TEXT.captionsLooks3, STEP_TEXT.captionsCustom]),
  /* the same, each kept off the faces: the three longest of step 4's lines */
  'link-best-clips-clipped-looks-smart': async (env) =>
    clippedWithCaptionLines(env, [STEP_TEXT.captionsLooks2Smart, STEP_TEXT.captionsLooks3Smart, STEP_TEXT.captionsCustomSmart]),
  /* an Analyse of ANOTHER link held in flight: the Clips tab says Best clips is still looking at another video */
  'link-best-clips-elsewhere': async () => {
    const transcript = await linkWords()
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: 'census-another-link', targetMs: s.bestClips.targetMs, picks: 3, transcript } } }))
    return {}
  },
  /* an Analyse held in flight through the store: the no-model run answers too fast to look at */
  'link-best-clips-running': async () => {
    const transcript = await linkWords()
    const source = editor().urlSource
    if (!source) throw new Error('census: the talk has no transcript on screen')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: source.linkKey, targetMs: s.bestClips.targetMs, picks: 3, transcript } } }))
    return {}
  },
  /*
   * Clip it on a card, step 0's question open (CLIPS.md §7.5): the fresh
   * project is 16:9, and marked unsaved, so the card reads "Saves this project
   * first…" and "…nothing is reframed." Set through the store: pressing Clip
   * it needs clips on the timeline, and what is counted is the question.
   */
  'link-best-clips-question': async () => {
    await linkWords()
    await editor().analyseBestClips()
    const source = editor().urlSource
    const card = editor().bestClips.last?.result.cards[0]
    if (!source?.transcript || !card) throw new Error('census: Analyse on the bridge’s talk gave no card to ask about')
    useEditor.setState({
      dirty: true,
      bestClipsQuestion: { key: cardKey(source.linkKey, card), card, linkKey: source.linkKey, transcript: source.transcript }
    })
    return {}
  },
  /*
   * The same question with 1:1 chosen as the Size and the 16:9 project saved
   * (a file of its own, nothing changed): the card reads "Start a new 1:1
   * project for this clip" and "This project is saved and stays as it is; a
   * new 1:1 project opens with just this clip."
   */
  'link-best-clips-question-square': async () => {
    await linkWords()
    await editor().analyseBestClips()
    const source = editor().urlSource
    const card = editor().bestClips.last?.result.cards[0]
    if (!source?.transcript || !card) throw new Error('census: Analyse on the bridge’s talk gave no card to ask about')
    useEditor.setState({
      dirty: false,
      projectPath: '/census/saved.forge',
      bestClipsSize: '1:1',
      bestClipsQuestion: { key: cardKey(source.linkKey, card), card, linkKey: source.linkKey, transcript: source.transcript }
    })
    return {}
  },
  /*
   * A card clipped, its record filled in (CLIPS.md §7.5): landed, the project
   * set to 9:16, the follow skipped for want of the AI helper, captions on,
   * graphics run, none found. Written through the store: the harness's downloads never
   * land (bridge.ts `harnessStartIngest`). The record's clip is a real clip on
   * the timeline (the census video placed): a record whose clip is not on the
   * timeline is not shown, and the card offers Clip it again.
   */
  'link-best-clips-clipped': async (env) => {
    const { video } = await media(env)
    const clipId = place(video.id)
    await linkWords()
    await editor().analyseBestClips()
    const source = editor().urlSource
    const card = editor().bestClips.last?.result.cards[0]
    if (!source || !card) throw new Error('census: Analyse on the bridge’s talk gave no card to clip')
    let record = newCardRecord(cardKey(source.linkKey, card), source.linkKey, card, {
      reframe: true,
      shape: 'set',
      captions: true,
      projectId: editor().project.id ?? null
    })
    record = { ...withStep(record, 'download', 'done', STEP_TEXT.landed), clipId }
    record = withStep(record, 'reframe', 'skipped', STEP_TEXT.reframeNoHelper)
    record = withStep(record, 'captions', 'done', STEP_TEXT.captionsOn)
    record = withStep(record, 'graphics', 'done', STEP_TEXT.graphicsNone)
    // Music Off at the press (the clip maker's lane 4): the step's line for that; and the transitions step on a link's card (piece 2).
    record = withStep(record, 'music', 'skipped', STEP_TEXT.musicOff)
    record = withStep(record, 'transitions', 'skipped', STEP_TEXT.transitionsOff)
    useEditor.setState({ bestClipsClipped: { [record.key]: record } })
    return {}
  },
  /* rows 3–6 picked: the run's length, and From and To mirroring it */
  'link-run': async () => {
    editor().setUrlRun(runFromRows(await linkWords(), 2, 5))
    return {}
  },
  /* Clip it pressed (the bridge records the job): Add another clip */
  'link-clipped': async () => {
    editor().setUrlRun(runFromRows(await linkWords(), 2, 5))
    await editor().clipItFromLink()
    if (!editor().urlSource?.clipped) throw new Error('census: Clip it did not send the run')
    return {}
  },
  /* Clip download landed (Round 6, item 6): "It is on the timeline." while its clip is (the census video placed stands in for it) */
  'link-clip-landed': async (env) => {
    const { video } = await media(env)
    const clipId = place(video.id)
    await linkClipEnded({ state: 'landed', clipId })
    return {}
  },
  /* Clip download failed: the line, the reason in plain words (the longest the app writes), and Clip download back */
  'link-clip-failed': async () => {
    await linkClipEnded({ state: 'failed', error: plainError(HARNESS_LONGEST_FAILURE) })
    return {}
  },
  /* Clip download stopped from EXPORT: the line and Clip download back */
  'link-clip-stopped': async () => {
    await linkClipEnded({ state: 'stopped' })
    return {}
  },
  /* Clip download finished under another project: the line and Add another clip */
  'link-clip-other-project': async () => {
    await linkClipEnded({ state: 'other-project' })
    return {}
  },
  /* a link with no caption track: the notice pointing at Transcribe with Whisper, greyed with the pointer to Settings (the page's own helper fails), the chips setting From and To */
  'link-no-captions': async () => {
    await linkFetched(HARNESS_LINKS.noCaptions, 'none')
    return {}
  },
  /* the same, with the AI helper up and the speech model on disk: Transcribe with Whisper pressable, its title saying what it downloads; Best clips points at it */
  'link-no-captions-helper': async () => {
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(true)
    await linkFetched(HARNESS_LINKS.noCaptions, 'none')
    return {}
  },
  /* the same link before the AI helper has answered: "the AI helper is starting" under Transcribe with Whisper's row, and as its title */
  'link-no-captions-starting': async () => {
    editor().setHelperStatus(null)
    await linkFetched(HARNESS_LINKS.noCaptions, 'none')
    return {}
  },
  /* the same state again, for Transcribe with Whisper's title (the line under its row is the same words) */
  'link-no-captions-starting-title': async (env) => RECIPES['link-no-captions-starting'](env),
  /* details that name no language: the user chooses one */
  'link-no-language': async () => {
    await linkFetched(HARNESS_LINKS.noLanguage, 'language')
    return {}
  },
  'link-reading': async () => {
    await linkAt('meta')
    return {}
  },
  /*
   * The same, main having said yt-dlp is not on this computer (the store's
   * `linkTool`, Round 6 item 8): the read fetches it first, and the line says
   * so; Whisper's first stage the same.
   */
  'link-reading-tool': async () => {
    await linkAt('meta')
    useEditor.setState({ linkTool: { ready: false } })
    return {}
  },
  'link-listen-reading-tool': async () => {
    await linkListening('meta')
    useEditor.setState({ linkTool: { ready: false } })
    return {}
  },
  /*
   * "Transcribe with Whisper" for a link (the clip maker's lane 2, piece 3),
   * each stage held through the store (the bridge's stub passes through them
   * too fast to look at; __forgeTileFileCheck presses it through the stub):
   * reading the details, the sound at 40 %, the words at 25 %, the failure,
   * another link's press running.
   */
  'link-listen-reading': async () => {
    await linkListening('meta')
    return {}
  },
  'link-listen-sound': async () => {
    await linkListening('sound', 0.4)
    return {}
  },
  'link-listen-words': async () => {
    await linkListening('words', 0.25)
    return {}
  },
  'link-listen-failed': async () => {
    const link = parseLink(HARNESS_LINKS.talk)!
    await youtube({ url: link.url })
    fileCanTranscribe()
    // The line as the store now writes it: a raw failure through caughtError, in plain words (R2 item 5).
    useEditor.setState({ linkListenFailed: { linkKey: linkCacheKey(link), error: plainError(HARNESS_RAW_FAILURE) } })
    return {}
  },
  'link-listen-elsewhere': async () => {
    await linkListening('words', 0.25, HARNESS_LINKS.noCaptions)
    await youtube({ url: parseLink(HARNESS_LINKS.talk)!.url })
    return {}
  },
  /* a link's press still running when Choose made the person's own video the source (the whole-lane review): its line and Stop under the file's row, the file's Whisper greyed with LISTEN_BUSY */
  'file-listen-elsewhere': async () => {
    await linkListening('words', 0.25, HARNESS_LINKS.noCaptions)
    await fileChosen()
    fileCanTranscribe()
    if (!editor().linkListen) throw new Error('census: the link press was not held through Choose')
    return {}
  },
  /* the words Whisper made for the talk's link landed (written through the store as its landing writes them): the button's title says a press downloads the sound again and replaces them, and Get transcript's that the captions would */
  'link-heard': async () => {
    await linkHeard()
    return {}
  },
  /* the talk's link with its CAPTIONS' words, the AI helper up and the speech model on disk: Transcribe with Whisper's title says what it downloads and that the captions' words go (never "again") */
  'link-captions-helper': async () => {
    await linkWords()
    fileCanTranscribe()
    return {}
  },
  /* rows 3–6 of those words picked: Clip download, as for captions' words */
  'link-heard-run': async () => {
    editor().setUrlRun(runFromRows(await linkHeard(), 2, 5))
    if (!editor().urlSource?.run) throw new Error('census: the run over the heard words was not picked')
    return {}
  },
  'link-fetching': async () => {
    await linkAt('captions')
    return {}
  },
  'link-failed': async () => {
    await linkAt('failed', plainError(HARNESS_LONGEST_FAILURE))
    return {}
  },
  /*
   * The person's OWN video as the URL tile's source (the clip maker's lane 2,
   * piece 2): Choose pressed through the store, the bridge's picker answering
   * with its one "talk recording" (bridge.ts `talkFile`). The page's own AI
   * helper fails, so Transcribe with Whisper is greyed with the pointer to
   * Settings, and Best clips points at Whisper.
   */
  'file-source': async () => {
    await fileChosen()
    return {}
  },
  /* the same, the helper able to transcribe and the speech model not on disk: Whisper greyed, the sized press under it */
  'file-no-model': async () => {
    await fileChosen()
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(false)
    return {}
  },
  /* the same state again, for the press's text under Whisper's row: its title and the press's text are both "needs the speech model" */
  'file-speech-press': async (env) => RECIPES['file-no-model'](env),
  /* the same before the AI helper has answered: "the AI helper is starting" */
  'file-starting': async () => {
    await fileChosen()
    editor().setHelperStatus(null)
    return {}
  },
  /* the same state again, for the status line's text (the button's title is the same words) */
  'file-starting-line': async (env) => RECIPES['file-starting'](env),
  /* pressable: the helper able to transcribe, the speech model on disk, no words yet */
  'file-ready': async () => {
    await fileChosen()
    fileCanTranscribe()
    return {}
  },
  /* Whisper running, held at 25 % through the store (the stub answers too fast to look at): the running line and Stop */
  'file-transcribing': async () => {
    const id = await fileChosen()
    fileCanTranscribe()
    useEditor.setState({ transcribing: { [id]: { progress: 0.25 } } })
    return {}
  },
  /* the last press failed: the failure line */
  'file-failed': async () => {
    await fileChosen()
    fileCanTranscribe()
    useEditor.setState((s) => (s.tileFile ? { tileFile: { ...s.tileFile, failed: true } } : {}))
    return {}
  },
  /* the file with its words (the harness talk's, written as the project's transcript of it): the Transcript toggle, Whisper again */
  'file-words': async () => {
    await fileWords()
    fileCanTranscribe()
    return {}
  },
  /* rows 3–6 of the file's words picked: Clip it, the run's line */
  'file-run': async () => {
    const t = await fileWords()
    editor().setUrlRun(runFromRows(t, 2, 5))
    if (!editor().tileFile?.run) throw new Error('census: the run over the file’s words was not picked')
    return {}
  },
  /* Clip it pressed: the stretch on the timeline, the line and Add another clip */
  'file-clipped': async () => {
    const t = await fileWords()
    editor().setUrlRun(runFromRows(t, 2, 5))
    editor().clipItFromFile()
    if (!editor().tileFile?.clipped || editor().project.clips.length !== 1) throw new Error('census: Clip it on the file’s words placed nothing')
    return {}
  },
  /* the file's words and a clip of it selected: the Transcript tab's switch, "Your video" pressed */
  'file-both-words': async () => {
    const t = await fileWords()
    editor().setUrlRun(runFromRows(t, 2, 5))
    editor().clipItFromFile()
    const placed = editor().project.clips[0]
    if (!placed) throw new Error('census: no clip of the file to select')
    focus(placed.id, 0)
    editor().openFoldout('transcript', 'link')
    return { ids: { V: placed.id } }
  },
  /* Analyse on the file's words with no model: three cards, each with Clip it titled for your video */
  'file-best-clips': async () => {
    await fileWords()
    await editor().analyseBestClips()
    const shown = editor().bestClips.last?.result.cards.length ?? 0
    if (shown !== 3) throw new Error(`census: Analyse on the file’s words gave ${shown} cards, not 3`)
    return {}
  },
  /* a FILE card's question (the whole-lane review): the file's cards, a 16:9 project with unsaved work, the question set through the store as 'link-best-clips-question' sets a link card's */
  'file-best-clips-question': async () => {
    await fileWords()
    await editor().analyseBestClips()
    const source = urlSourceFor(editor())
    const card = editor().bestClips.last?.result.cards[0]
    if (!source?.file || !source.transcript || !card) throw new Error('census: Analyse on the file’s words gave no card to ask about')
    useEditor.setState({
      dirty: true,
      bestClipsQuestion: { key: cardKey(source.linkKey, card), card, linkKey: source.linkKey, transcript: source.transcript }
    })
    return {}
  },
  /*
   * A file card clipped, its record written through the store as
   * 'link-best-clips-clipped' writes a link card's (pressing it would start
   * the follow and Find graphics running under the count): the card's stretch
   * placed from the file, the download step "not needed", the follow skipped
   * for want of the AI helper, captions on, graphics none found.
   */
  'file-best-clips-clipped': async () => {
    const id = await fileWordsId()
    await editor().analyseBestClips()
    const source = urlSourceFor(editor())
    const card = editor().bestClips.last?.result.cards[0]
    if (!source?.file || !card) throw new Error('census: Analyse on the file’s words gave no card')
    const clipId = editor().placeAssetRange(id, card.startMs, card.endMs)
    if (!clipId) throw new Error('census: the card’s stretch could not be placed from the file')
    let record = newCardRecord(cardKey(source.linkKey, card), source.linkKey, card, { reframe: true, shape: 'set', captions: true, projectId: editor().project.id ?? null })
    record = { ...withStep(record, 'download', 'done', STEP_TEXT.notNeeded), clipId, jobId: 'census-file-card' }
    record = withStep(record, 'reframe', 'skipped', STEP_TEXT.reframeNoHelper)
    record = withStep(record, 'captions', 'done', STEP_TEXT.captionsOn)
    record = withStep(record, 'graphics', 'done', STEP_TEXT.graphicsNone)
    // The music step's line when the step itself threw (lane 4): the plainest failure, on a file's card; the transitions step's too (piece 2).
    record = withStep(record, 'music', 'failed', STEP_TEXT.musicFailed)
    record = withStep(record, 'transitions', 'failed', STEP_TEXT.transitionsFailed)
    useEditor.setState({ bestClipsClipped: { [record.key]: record } })
    return {}
  },
  'ingest-running': async () => {
    useEditor.setState({
      jobs: [job('census-dl', 'ingest', 'running', 0.2)],
      pendingIngests: { 'census-dl': { projectPath: null } }
    })
    return {}
  },
  /*
   * A tool open on the Shelf, for the strip the home grid folds into (step 11;
   * the "← Tools" header until then): Home, and every tool's tile by its
   * title, Upload's the pressed one.
   */
  'shelf-tool-open': async () => ({
    show: async () => shelfShows('upload'),
    close: async () => shelfShows(null)
  }),
  /*
   * A reel under way while ANOTHER tool is open: the strip keeps the home
   * grid's busy badges (step 11), so Beat sync and One photo show it from
   * Upload. 'reel-building' alone shows them on the grid.
   */
  'reel-building-strip': async () => {
    useEditor.setState({ reelBuilding: true, reelStage: null })
    return {
      show: async () => shelfShows('upload'),
      close: async () => shelfShows(null)
    }
  },
  'director-more': async () => ({
    show: async () =>
      click(buttonByText((t) => t.toLowerCase().startsWith('more'), 'the Director More button'))
  }),
  /*
   * A photo chosen in One photo's or Grid split's Choose from media list
   * (step 12): the second of the three, the first being the selected one. The
   * choice is the open panel's own state, so it is clicked, as Director's More
   * is — inside the open panel only, where the list is found by its
   * `data-source-choice` buttons, never by a photo's name.
   */
  'source-chosen': async (env) => {
    const { P } = await photoClip(env)
    return {
      ids: { P },
      show: async () => {
        const choices = document.querySelectorAll<HTMLElement>('[data-shelf-panel] [data-source-choice]')
        if (choices.length !== 3) throw new Error(`census: ${choices.length} photos to choose from in the open panel, expected the three imported`)
        await click(choices[1])
        if (choices[1].getAttribute('aria-pressed') !== 'true') throw new Error('census: the second photo did not become the chosen one')
      }
    }
  },
  /*
   * The model servers on Settings > AI models (they were under Director's
   * gear until step 6). As the harness bridge answers they are a local server
   * with no key — 'settings-ai' — and these two change that.
   */
  /* the OpenAI-shaped server pointed somewhere that is not this machine, with no key yet */
  'director-hosted': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.openai.baseUrl = 'https://census.invalid/v1'
      }
    }),
  /* Hosted pressed for the first time: its own empty boxes, LM Studio kept */
  'ai-hosted-new': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.provider = 'openai'
        c.other = { side: 'lmstudio', baseUrl: c.openai.baseUrl, model: 'census-model' }
        c.openai.baseUrl = ''
      },
      status: [AI_ROW.ollama, { ...AI_ROW.hosted, ready: false, reason: 'Add the address and your key in Settings > AI models.' }]
    }),
  /* Ollama alone, with a model that runs on Ollama's own servers */
  'ai-ollama-cloud': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.provider = 'ollama'
        c.ollama.model = 'census:120b-cloud'
      },
      status: [{ ...AI_ROW.ollama, kind: 'hosted', models: ['census:120b-cloud'], elsewhere: [{ model: 'census:120b-cloud', host: 'ollama.com' }] }, AI_ROW.hosted]
    }),
  /* Auto with Hosted in use and LM Studio kept: ready, and not; and the other way round */
  'ai-auto-kept': async () => autoWithKept({ ...AI_ROW.local, aside: true }),
  'ai-auto-kept-off': async () => autoWithKept({ ...AI_ROW.local, aside: true, ready: false, reason: 'census' }),
  'ai-auto-hosted-kept': async () => settingsWindow('ai', { config: hostedKept }),
  'setup-ai-hosted-kept': async () =>
    setupCard(setupReady, () => {
      const current = editor().directorConfig
      if (!current) throw new Error('census: the setup card has no model config')
      const next = { ...current }
      hostedKept(next)
      useEditor.setState({ directorConfig: next })
    }),
  /* a key saved: the field says so, and offers to clear it */
  'director-key': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.openai.hasKey = true
        c.openai.keyGoes = true
      }
    }),
  /* LM Studio in use while the one key is a hosted server's, and a key being typed: the box calls none saved, and says what Save would do */
  'ai-key-replaces': async () =>
    typingAKey(
      settingsWindow('ai', {
        config: (c) => {
          c.provider = 'openai'
          hostedKept(c)
          c.openai.hasKey = true
        }
      })
    ),
  /* Hosted with its Server box empty, and a key being typed: Save waits for the address the key is saved for */
  'ai-key-no-address': async () =>
    typingAKey(
      settingsWindow('ai', {
        config: (c) => {
          c.provider = 'openai'
          c.openai.baseUrl = ''
          c.other = { side: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', model: 'census-model' }
        }
      })
    ),
  /*
   * Security review B7: a key saved, the box on another address (main's
   * hostedKeyReason). The reason's line is the one under the key, where Hosted
   * was chosen by name, so each state adds exactly one.
   */
  'director-key-elsewhere': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.provider = 'openai'
        c.openai.baseUrl = 'https://census.invalid/v1'
        c.openai.hasKey = true
      },
      openaiReason: KEY_FOR_ANOTHER_ADDRESS
    }),
  /* a key saved for a plain http address that is not this computer: kept, never sent */
  'director-key-plain-http': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.provider = 'openai'
        c.openai.baseUrl = 'http://census.invalid/v1'
        c.openai.hasKey = true
      },
      openaiReason: KEY_NEEDS_HTTPS
    }),
  /* a keyed check the server tried to send on to another address: not followed, and the reason says so */
  'director-key-not-sent-on': async () =>
    settingsWindow('ai', {
      config: (c) => {
        c.provider = 'openai'
        c.openai.baseUrl = 'https://census.invalid/v1'
        c.openai.hasKey = true
      },
      openaiReason: KEY_NOT_SENT_ON
    }),
  'music-clip': async () => {
    // A song and no photos: "Upload some photos" only shows without them.
    const fps = editor().project.settings.fps
    editor().update((p) => ({
      ...p,
      assets: [
        ...p.assets,
        {
          id: 'census-song',
          // A real (silent) file, so the preview's mixer has something it can load.
          path: silentWav(),
          name: 'census song',
          kind: 'audio',
          durationFrames: 30 * fps,
          width: null,
          height: null,
          fps,
          hasVideo: false,
          hasAudio: true,
          size: 1
        }
      ]
    }))
    const S = place('census-song')
    // Trimmed, so the range is a part of the song and "Use all" has something to undo.
    editor().setSourceRange(S, 0, 15 * fps)
    return { ids: { S } }
  },
  /*
   * The song on the timeline with the AI helper not installed (Round 7, item 20): Grid split's line under Build
   * grid says landing on the beats needs it. The status as the bridge's stub makes it, set as main's broadcast
   * sets it; `fresh` puts the store back.
   */
  'music-clip-no-helper': async (env) => {
    const built = await RECIPES['music-clip'](env)
    editor().setHelperStatus(harnessHelperStatus('absent'))
    return built
  },
  /*
   * Add music's song imported only (shared/edit/addMusic.ts): an audio track
   * already held a clip, or there was no audio track. The picker is the
   * system's, which the harness cannot press, so the recipe makes the timeline
   * Add music would have met, the song in the media, and the store's note as
   * Add music leaves it. The line is drawn only while its reason holds
   * (`addMusicLineFor`), so the timeline has to be the real one.
   */
  'add-music-held': async () => {
    const fps = editor().project.settings.fps
    const audioTrack = editor().project.tracks.find((t) => t.kind === 'audio')
    if (!audioTrack) throw new Error('census: the project has no audio track')
    editor().update((p) => ({
      ...p,
      assets: [...p.assets, censusAudio('census-room-tone', 'census room tone', false, fps), censusAudio('census-added-song', 'census added song', true, fps)],
      // A clip with no sound on the audio track: the sync does not read it, and Add music does not place over it.
      clips: [...p.clips, placedClip('census-room-tone-clip', 'census-room-tone', audioTrack.id, 10 * fps)]
    }))
    useEditor.setState({ addMusicNote: { reason: 'held', assetId: 'census-added-song' } })
    return {}
  },
  'add-music-no-track': async () => {
    const fps = editor().project.settings.fps
    editor().update((p) => ({
      ...p,
      tracks: p.tracks.filter((t) => t.kind !== 'audio'),
      clips: p.clips.filter((c) => p.tracks.find((t) => t.id === c.trackId)?.kind !== 'audio'),
      assets: [...p.assets, censusAudio('census-added-song', 'census added song', true, fps)]
    }))
    useEditor.setState({ addMusicNote: { reason: 'no-track', assetId: 'census-added-song' } })
    return {}
  },
  /*
   * a reel under way: Beat sync's progress and Stop, and One photo's mirrors of them. Beat sync's, as the store
   * names it (reelMaker), so the other makers' tiles each say "Wait for Beat sync to finish" (Round 7, item 2).
   */
  'reel-building': async () => {
    useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync', reelStage: null })
    return {}
  },
  /*
   * Beat sync with videos in it (harness/reelStates.ts): videos alone; with photos between them, one that somebody
   * talks in, one taken out and one gone last; every one taken out; two on the timeline, heard under the reel; too
   * little to show, and one too short; one over three minutes and big ones, which take long to look through; the
   * second of three being looked through; built, with the biggest hit named; one of its pieces selected; built on a
   * song with no steady beat, one video not read; more files than pieces.
   */
  'reel-videos': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32, tall: true }, { seconds: 9 }, { seconds: 61 }] }),
  'reel-mixed': async () => reel({ videos: [{ seconds: 95 }, { seconds: 14 }, { seconds: 32, tall: true }], photos: 9, talks: 1, press: [2, 3, 3] }),
  'reel-out': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32 }], photos: 3, out: true }),
  'reel-heard': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32 }, { seconds: 9 }], under: 2 }),
  'reel-short': async () => reel({ videos: [{ seconds: 9 }, { seconds: 0.5 }], photos: 1 }),
  'reel-long': async () => reel({ videos: [{ seconds: 260 }, { seconds: 100, big: true }, { seconds: 120, big: true }], pace: 'calm' }),
  'reel-looking': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32 }, { seconds: 9 }], look: 'wait', build: 'looking' }),
  'reel-built': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32, tall: true }, { seconds: 25 }], photos: 3, build: 'done' }),
  'reel-piece': async () => reel({ videos: [{ seconds: 14 }, { seconds: 32, tall: true }, { seconds: 25 }], build: 'done', piece: true }),
  'reel-no-beat': async () => reel({ videos: [{ seconds: 40 }, { seconds: 32 }], beat: 'no-beat', look: 'fail', build: 'done' }),
  'reel-many': async () => reel({ videos: [{ seconds: 20 }, { seconds: 30 }, { seconds: 15 }], photos: 100, build: 'done' }),
  /*
   * One photo's own build under way: its Building, Stop and progress row (each reel tile shows its own build's,
   * and the other one waits: Round 7, item 2). `fresh` restores the store.
   */
  'one-photo-building': async () => {
    useEditor.setState({ reelBuilding: true, reelMaker: 'One photo', reelStage: null })
    return {}
  },
  /* landscape photos on a portrait canvas: the canvas bar's chip offers 16:9 */
  'orientation-mismatch': async (env) => {
    await media(env)
    editor().setAspect('9:16')
    return {}
  },
  /*
   * Three portrait photos on a landscape canvas: the chip offers 9:16.
   *
   * The bridge only paints landscape stills (1600×1067), so the pool's records
   * are turned on their side through the store. Only the records: the pixels
   * stay landscape, which nothing counted here looks at — the chip reads each
   * asset's width and height (shared/edit/orientation.ts), never the picture.
   */
  'orientation-portrait': async (env) => {
    const m = await media(env)
    const turned = new Set(m.photos.map((a) => a.id))
    editor().update((p) => ({
      ...p,
      assets: p.assets.map((a) =>
        turned.has(a.id) && a.width !== null && a.height !== null ? { ...a, width: a.height, height: a.width } : a
      )
    }))
    const standing = editor().project.assets.filter((a) => turned.has(a.id) && (a.height ?? 0) > (a.width ?? 0))
    if (standing.length !== 3) throw new Error(`census: ${standing.length} of the three photos stand up after turning them`)
    if (editor().aspect !== '16:9') throw new Error(`census: a fresh project is ${editor().aspect}, not 16:9`)
    return {}
  },
  // One video filmed upright, alone in a wide project. A state of its own: 'talk-upright' opens its page by the card on the Narration tile, which is not there while the canvas bar is counted.
  'orientation-video': async () => {
    const { settings } = editor().project
    const film = await talkFilm('census-film-1', 'IMG_4127.MOV', 12, { width: settings.height, height: settings.width })
    editor().update((p) => ({ ...p, assets: [...p.assets, film] }))
    return {}
  },
  /*
   * The reframe (docs/CLIPS.md §4.8). The harness's AI helper is not running
   * (bridge.ts sidecarStatus), so `reframe.helper` is 'missing' on this page;
   * each recipe says which it wants. The talk is the bridge's 640×360 video on
   * the timeline, selected, on a 9:16 canvas — landscape video on a portrait
   * canvas, which raises the canvas bar's offer and the dock's section.
   */
  'reframe-offer': async (env) => {
    const { V } = await landscapeTalk(env)
    editor().setReframeHelper('ready')
    // Not on disk yet: the button names what its first press will fetch.
    editor().setReframeModel({ present: false, bytes: 1_083_786, label: 'the face finder', host: 'storage.googleapis.com' })
    return { ids: { V } }
  },
  'reframe-no-helper': async (env) => {
    const { V } = await landscapeTalk(env)
    editor().setReframeHelper('missing')
    return { ids: { V } }
  },
  /* the same before the helper has answered: "the AI helper is starting" in the dock and on the canvas chip, no pointer */
  'reframe-helper-starting': async (env) => {
    const { V } = await landscapeTalk(env)
    editor().setReframeHelper('unknown')
    return { ids: { V } }
  },
  /* the talk following the bridge's stub track (harness/reframeStub.ts): three shots, the third stacked */
  'reframe-followed': async (env) => {
    const { m, V } = await landscapeTalk(env)
    editor().setReframeHelper('ready')
    editor().setReframeModel({ present: true, bytes: 1_083_786, label: 'the face finder', host: 'storage.googleapis.com' })
    const fps = editor().project.settings.fps
    const track = harnessSubjectTrack({
      key: `harness:${m.video.path}`,
      width: m.video.width ?? 0,
      height: m.video.height ?? 0,
      durationMs: (m.video.durationFrames / fps) * 1000
    })
    editor().update((p) => ({
      ...p,
      subjects: { ...(p.subjects ?? {}), [m.video.id]: track },
      clips: p.clips.map((c) => (c.id === V ? { ...c, follow: { version: 1 } } : c))
    }))
    focus(V, 0)
    return { ids: { V } }
  },
  /*
   * Follow the subject's analysis under way for the selected talk (Round 7, item 13): the dock's busy button with
   * its X beside it. The job as main broadcasts it, which puts the file in reframe.pending (syncReframeJobs);
   * `fresh` puts the jobs and the store back.
   */
  'reframe-finding': async (env) => {
    const { m, V } = await landscapeTalk(env)
    editor().setReframeHelper('ready')
    editor().setReframeModel({ present: true, bytes: 1_083_786, label: 'the face finder', host: 'storage.googleapis.com' })
    editor().setJobs([
      { ...job('census-reframe-live', 'reframe', 'running', 0.4), inputName: 'census video', params: { assetId: m.video.id }, speed: 'finding faces' }
    ])
    if (editor().reframe.pending[m.video.id] !== 'census-reframe-live') throw new Error('census: the running analysis is not pending for the talk')
    focus(V, 0)
    return { ids: { V } }
  },
  /* the analysis in EXPORT's list, as main broadcasts it: presetId 'reframe', its stage in `speed` */
  'reframe-running': async () => {
    editor().setJobs([
      { ...job('census-reframe', 'reframe', 'running', 0.4), inputName: 'census video', params: { assetId: 'census-talk' }, speed: 'finding faces' }
    ])
    return {}
  },
  /* one clip from every automation and the Director, and a Director result */
  generated: async (env) => {
    const { P } = await photoClip(env)
    const base = clipById(P)
    const rules = [REEL_RULE, ONE_PHOTO_RULE, GRID_RULE, STRIP_RULE, FILMSTRIP_RULE, PROP_RULE, SPINE_RULE]
    editor().update((p) => ({
      ...p,
      clips: [
        ...p.clips,
        ...rules.map((rule, i) => ({
          ...base,
          id: `census-generated-${i}`,
          start: base.start + base.duration * (i + 1),
          generatedBy: { rule, reason: 'census' }
        }))
      ]
    }))
    useEditor.setState({ lastDirection: { model: '', reasoning: '', problems: [], baseline: true } })
    return { ids: { P } }
  }
}

async function clipMenu(env: Env, detached: boolean): Promise<Built> {
  const { V } = await videoClip(env)
  if (detached) editor().detachAudio(V)
  editor().select(null)
  return {
    ids: { V },
    show: async () => {
      const element = [...document.querySelectorAll<HTMLElement>('div[class*="group/clip"]')].find((d) =>
        (d.textContent ?? '').includes('census video')
      )
      if (!element) throw new Error('census: the video clip is not on the timeline to right-click')
      const box = element.getBoundingClientRect()
      element.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: box.left + Math.min(20, box.width / 2),
          clientY: box.top + box.height / 2
        })
      )
      await frames()
    },
    close: escape
  }
}

type PoolMenuState = 'photo' | 'video' | 'transcribed' | 'offline' | 'used-one' | 'used-three' | 'ring' | 'busy'

/**
 * The Upload tool open on the synthetic media, and a tile's menu opened by a
 * contextmenu on the tile (`data-pool-tile`), as a right-click opens it. The
 * tool is opened HERE, before the census notes the fixed elements on screen,
 * so the menu is the one overlay `show` adds. For the question, `show` then
 * presses the menu's own Remove from project (`data-pool-menu-item="remove"`).
 * `ring`: a card ring of the three photos, and the menu of the first, which
 * no clip of its own plays (asked about, "Remove it"). `busy`: a reel being
 * built (the store's flag, no build), so Remove is greyed with its reason.
 */
async function poolMenu(env: Env, state: PoolMenuState): Promise<Built> {
  const m = await media(env)
  const target = state === 'photo' || state === 'offline' || state === 'ring' || state === 'busy' ? m.photos[0] : m.video
  if (state === 'offline') {
    editor().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === target.id ? { ...a, offline: true } : a)) }))
  }
  if (state === 'transcribed') {
    editor().setHelperStatus(harnessReadyHelper())
    speechModelIs(true)
    editor().update((p) => ({
      ...p,
      transcripts: {
        ...p.transcripts,
        [target.id]: {
          assetId: target.id,
          language: 'en',
          model: 'census',
          durationMs: 2000,
          words: [{ index: 0, text: 'hello', startMs: 0, endMs: 500, confidence: 0.9 }],
          segments: [{ id: 's0', startMs: 0, endMs: 500, text: 'hello', wordStart: 0, wordEnd: 0 }]
        }
      }
    }))
  }
  const uses = state === 'used-one' ? 1 : state === 'used-three' ? 3 : 0
  for (let i = 0; i < uses; i++) place(target.id)
  if (state === 'ring') await made(editor().addCarouselClip(topVideoTrack(), 0), 'addCarouselClip')
  if (state === 'busy') useEditor.setState({ reelBuilding: true })
  editor().select(null)
  await shelfShows('upload')
  return {
    ids: { A: target.id },
    show: async () => {
      const tile = document.querySelector<HTMLElement>(`[data-pool-tile="${CSS.escape(target.id)}"]`)
      if (!tile) throw new Error(`census: no pool tile for ${target.id} to right-click`)
      const box = tile.getBoundingClientRect()
      tile.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          button: 2,
          clientX: box.left + box.width / 2,
          clientY: box.top + box.height / 2
        })
      )
      await frames()
      if (uses > 0 || state === 'ring') {
        const remove = document.querySelector<HTMLElement>('[data-pool-menu-item="remove"]')
        if (!remove) throw new Error('census: the pool menu has no Remove from project to press')
        await click(remove)
      }
    },
    close: escape
  }
}

/** A right-click on `el`, at its middle, as the pool's tiles and folder headers take one. */
function rightClick(el: HTMLElement | null, what: string): void {
  if (!el) throw new Error(`census: no ${what} to right-click`)
  const box = el.getBoundingClientRect()
  el.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2
    })
  )
}

/**
 * The synthetic media in three folders, through the store's own actions:
 * "Ceremony" (the first two photos), "Reception" (the video), "Empty"
 * (nothing). The third photo stays in no folder, in the top grid.
 */
async function folderScene(env: Env): Promise<Media> {
  const m = await media(env)
  for (const name of ['Ceremony', 'Reception', 'Empty']) {
    const problem = editor().makeFolder(name)
    if (problem !== null) throw new Error(`census: could not make the folder ${name}: ${problem}`)
  }
  editor().moveAssetsToFolder([m.photos[0].id, m.photos[1].id], 'Ceremony')
  editor().moveAssetsToFolder([m.video.id], 'Reception')
  return m
}

/** A colour card, selected: flat black, or in `look`'s colours. */
async function colourClip(look?: Parameters<ReturnType<typeof editor>['addSolidClip']>[2]): Promise<Built> {
  const C = await made(editor().addSolidClip(topVideoTrack(), 0, look), 'addSolidClip')
  // A colour card is NAMED "Colour", and the clip header shows the name: one more "Colour" that is not a control.
  const assetId = clipById(C).assetId
  editor().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === assetId ? { ...a, name: 'census card' } : a)) }))
  focus(C)
  return { ids: { C } }
}

async function mixedCard(gradient: CardGradient): Promise<Built> {
  return {
    ...(await colourClip({ color: '#3b1d6e', gradient })),
    show: async () => {
      buttonByText((t) => t === 'One colour', 'the colour card One colour').parentElement!.scrollIntoView({ block: 'nearest' })
      await frames()
    }
  }
}

async function textClip(env: Env, filled: boolean): Promise<Built> {
  const { P } = await photoClip(env)
  const T = await made(editor().addTextClip(topVideoTrack(), 0), 'addTextClip')
  // Its first word in a colour of its own, its second in the card's: a chip of each kind.
  await editor().setText(T, { styleId: 'white-glow', stroke: 0.05, wordColors: [{ word: 0, color: '#2f6bff' }] })
  if (filled) editor().fillWithClipBelow(T)
  focus(T, 10)
  return { ids: { P, T } }
}

async function maskClip(env: Env, mode: 'blur' | 'grade', animated: boolean): Promise<Built> {
  const m = await media(env)
  const P = place(m.photos[0].id)
  editor().setMask(P, defaultMask(mode))
  if (animated) editor().animateMask(P, true)
  focus(P, 0)
  return { ids: { P } }
}

/* ------------------------------------------------------------- running */

/** Every plain (non-function) field of a zustand state, to put back later. */
function snapshot<T extends object>(state: T): Partial<T> {
  return Object.fromEntries(Object.entries(state).filter(([, value]) => typeof value !== 'function')) as Partial<T>
}

let mediaPaths: string[] | null = null

async function syntheticMedia(): Promise<string[]> {
  if (mediaPaths) return mediaPaths
  if (document.visibilityState !== 'visible') {
    throw new Error(
      'census: the harness tab is hidden, and the bridge records its video with requestAnimationFrame — bring the tab to the front'
    )
  }
  const paths = await withTimeout(window.forge.pickMedia(), 30_000, "the bridge's pickMedia")
  if (paths.length < 4) throw new Error(`census: pickMedia gave ${paths.length} files, expected four`)
  mediaPaths = paths
  return paths
}

/**
 * A census run's page: the synthetic media, a `fresh` that puts the window as
 * every scenario starts it, and a `restore` that puts the page back as it was
 * before the run. Shared with the overlap check (overlapCheck.ts), which
 * stands the same states up to measure them rather than count them.
 */
export interface CensusPage {
  env: Env
  fresh: () => Promise<void>
  restore: () => Promise<void>
}

export async function censusPage(): Promise<CensusPage> {
  const editorBefore = snapshot(useEditor.getState())
  const catalogBefore = snapshot(useCatalog.getState())
  const packsBefore = snapshot(usePacks.getState())
  const padBefore = snapshot(usePad.getState())
  const padFileBefore = { pad: harnessPad.pad, problem: harnessPad.problem, puts: harnessPad.puts }
  const exportChoiceBefore = useEditor.getState().exportChoice
  const env: Env = { paths: await syntheticMedia() }

  const fresh = async (): Promise<void> => {
    useEditor.setState(editorBefore)
    useCatalog.setState(catalogBefore)
    usePacks.setState(packsBefore)
    // The Notepad shut and empty, whatever the page had: its panel is counted in the header, and a reminder due would pop up over every scenario.
    harnessPad.reset()
    usePad.setState({ ...usePad.getInitialState(), ready: true })
    // Closed for every scenario, whatever the page had: the panel is an overlay
    // home, found as the thing opening it ADDS, and one already open adds nothing.
    editor().setSettingsOpen(false)
    // No phone connected, whatever the page had: the Telegram card and the list of what leaves show it.
    editor().setPhoneStatus(PHONE_STATES.off)
    // The setup card too, for the same reason (the bridge seeds it seen, so only a scenario opens it).
    useEditor.setState({ setupOpen: false })
    /*
     * No jobs, whatever the page had, for the same reason: EXPORT's list is
     * counted as what a scenario ADDS. Measured: run after the reframe check
     * on the same page, the bridge's finished analyses were still in the list,
     * so the empty project already showed "Exports", "Clear" and a "Finding
     * the subject · …" row, and those three rows came out absent. Set, not
     * `setJobs`, so nothing is collected; the page's own list comes back with
     * the rest of its state at the end.
     */
    useEditor.setState({ jobs: [] })
    // No bar at the window's top, whatever the page had: the header home is counted as what a scenario ADDS.
    useEditor.setState({ recoveryOffer: null, updateOffer: null, updateCheck: { kind: 'idle' } })
    editor().newProject()
    await frames()
    // The Shelf on its tiles: whatever tool the last scenario opened is shut,
    // the Library among them, which ends any audition (Library.tsx).
    await shelfShows(null)
    // The fold-out panel shut, on Clips and the link's words: how a window starts.
    useEditor.setState({ foldout: FOLDOUT_START })
    await foldoutShows(null)
    await curveOnMotion()
    // Nothing selected and the Library shut: no dock (the successor of "No clip selected").
    await noDock()
  }

  const restore = async (): Promise<void> => {
    await fresh().catch(() => undefined)
    useEditor.setState(editorBefore)
    Object.assign(harnessPad, padFileBefore)
    usePad.setState(padBefore)
    // The bridge keeps the export choice in its settings too; put that back.
    editor().setExportChoice(exportChoiceBefore)
  }

  return { env, fresh, restore }
}

/** The census's states, by name, for the overlap check: every `needs` a row can name. */
export const CENSUS_STATES: readonly string[] = Object.keys(RECIPES)

/**
 * Stand one census state up as a run does after `fresh`: its recipe, then each
 * home opened in turn (a Shelf tool, a strip's face, the fold-out panel's
 * tab), then what the recipe opens over them. Returns what to undo before the
 * next state. Overlays (the clip menu, the settings panel…) are not homes the
 * overlap check opens.
 */
export async function standCensusState(env: Env, need: string, homes: readonly string[]): Promise<{ close: () => Promise<void> }> {
  const recipe = RECIPES[need]
  if (!recipe) throw new Error(`census: no recipe for ${JSON.stringify(need)}`)
  for (const home of homes) {
    if (!HOMES.includes(home) || isOverlay(home)) throw new Error(`census: ${JSON.stringify(home)} is not a home that can be opened`)
  }
  const built = await recipe(env)
  await frames()
  for (const home of homes) await openHome(home as Home)
  if (built.show) await built.show()
  await frames()
  return { close: async () => (built.close ? built.close() : undefined) }
}

/**
 * The parts of the window the overlap check reads, found as the census finds
 * its homes (by structure, never by words; a layout the finders do not know
 * throws): the header's own row, the whole left column (the Shelf, the
 * Trimmer dock, OUTPUT and EXPORT), the fold-out panel, the canvas bar, the
 * tool strip and the transport. Not the Preview, the timeline or the Curve
 * tray: what overlaps there is drawn to (overlapCheck.ts says what is left
 * out and why).
 */
export function windowRegions(): Record<'header' | 'left' | 'panel' | 'canvasbar' | 'toolbox' | 'transport', Element[]> {
  const homes = layout()
  const header = only(document.querySelectorAll('#root .drag-region'), 'header (.drag-region)')
  const group = only(header.parentElement!.querySelectorAll(':scope > [data-group]'), 'panel group under the header')
  const [left] = panels(group, 2, 'the window')
  const foldout = document.querySelector('[data-foldout]')
  return {
    // The header's row and what sits above it in the window's own flow (the header home's roots): the recovery and update bars.
    header: homes.header,
    left: [left],
    panel: foldout && foldout.getAttribute('data-foldout') !== 'shut' ? [foldout] : [],
    canvasbar: homes.canvasbar,
    toolbox: homes.toolbox,
    transport: homes.transport
  }
}

export async function runCensus(options: CensusOptions = {}): Promise<CensusResult> {
  const started = performance.now()
  for (const hook of ['forgeMenu', 'forgeFullScreen'] as const) {
    if (typeof (window as unknown as Record<string, unknown>)[hook] !== 'function') {
      throw new Error(`census: window.${hook} is missing — the harness bridge did not install it`)
    }
  }
  const all = parseRows()
  for (const need of options.needs ?? []) {
    if (!(need in RECIPES)) throw new Error(`census: no recipe for ${JSON.stringify(need)}`)
  }
  const wanted = all.filter((row) => !options.needs || options.needs.includes(row.needs))
  const rows = wanted.filter((row) => row.harnessOnly !== false)

  const page = await censusPage()
  const { env, fresh } = page

  const missing: CensusMiss[] = []
  const trace: CensusTally[] = []
  const scenario: CensusResult['scenario'] = {}
  let checked = 0

  try {
    /*
     * The empty project's count of every label in its home, which a row's own
     * state has to ADD to. Taken twice, a moment apart, keeping the larger: a
     * carrier still loading the first time would otherwise make a row look
     * ambiguous later.
     */
    const base = new Map<CensusRow, Base>()
    const needBase = rows.filter((row) => row.needs !== 'none' && !isOverlay(row.home))
    if (needBase.length > 0) {
      await fresh()
      for (const home of [...new Set(needBase.map((row) => row.home))]) {
        await openHome(home)
        await frames()
        for (let pass = 0; pass < 2; pass++) {
          if (pass > 0) await sleep(250)
          const count = screen(homeRoots(home))
          // A fold-out home's lines for nothing yet are replaced by any state's face: not counted (FOLDOUT_NOTHING_YET).
          const gone = home in FOLDOUT_FACES ? screen(homeRoots(home).flatMap((root) => [...root.querySelectorAll(FOLDOUT_NOTHING_YET)])) : null
          // A link's own controls are not drawn with a file as the source: not counted for a file's rows (LINK_ONLY).
          const linkOnly = screen(homeRoots(home).flatMap((root) => [...root.querySelectorAll(LINK_ONLY)]))
          // The Shelf's home grid is not drawn with a tool open: not counted for a folded Shelf's rows (SHELF_GRID).
          const grid = home === SHELF_HOME ? screen(homeRoots(home).flatMap((root) => (root.matches(SHELF_GRID) ? [root] : [...root.querySelectorAll(SHELF_GRID)]))) : null
          for (const row of needBase.filter((r) => r.home === home)) {
            const was = base.get(row) ?? { own: 0, other: 0 }
            const replaced = (part: boolean): number =>
              (gone ? gone(row, part).shown : 0) + (fileIsSource(row.needs) ? linkOnly(row, part).shown : 0) + (grid && shelfIsFolded(row.needs) ? grid(row, part).shown : 0)
            base.set(row, {
              own: Math.max(was.own, count(row, Boolean(row.part)).shown - replaced(Boolean(row.part))),
              other: Math.max(was.other, count(row, !row.part).shown - replaced(!row.part))
            })
          }
        }
      }
    }

    for (const need of Object.keys(RECIPES)) {
      const mine = rows.filter((row) => row.needs === need)
      if (mine.length === 0) continue
      await fresh()

      let built: Built
      try {
        built = await RECIPES[need](env)
      } catch (err) {
        throw new Error(`census: could not build '${need}': ${err instanceof Error ? err.message : String(err)}`)
      }
      if (built.ids) scenario[need] = built.ids
      await frames()

      const homes = [...new Set(mine.map((row) => row.home))]
      for (const home of homes) {
        const here = mine.filter((row) => row.home === home)
        await openHome(home)
        const before = isOverlay(home) ? fixedElements() : null
        if (built.show) {
          try {
            await built.show()
          } catch (err) {
            throw new Error(`census: could not open '${need}' in ${home}: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
        await frames()

        const roots = before ? () => overlayRoots(before, home) : () => homeRoots(home)
        const { misses, tallies } = await look(here, roots, base)
        for (const { row, why, seen } of misses) missing.push({ ...row, why, seen })
        if (options.trace) trace.push(...tallies)
        checked += here.length
        if (built.close) await built.close()
        await frames()
      }
    }
  } finally {
    if (!options.keep) await page.restore()
  }

  return {
    missing,
    checked,
    skipped: wanted.length - rows.length,
    scenario,
    ...(options.trace ? { trace } : {}),
    ms: Math.round(performance.now() - started)
  }
}

export function installCensus(): void {
  ;(window as unknown as { __forgeCensus: typeof runCensus }).__forgeCensus = runCensus
}
