import type { CardGradient, CardShape, MediaAsset } from '@shared/timeline'
import { HELD_PACK_IDS, PACK_HELD, type PackListing } from '@shared/assets/pack'
import { LOOKS, cubeFor } from '@shared/render/looks'
import { cardShape, shapeBox, shapePainter } from '@shared/render/cardShape'
import { buildSolidSvg } from '@shared/render/text'
import { LOOK_EXPORT_FAILED, LOOK_EXTENSION, lookFileBase, lookSizeRefusal, parseLook, readLookText, serializeLook, type LookRead } from '@shared/look'
import type { Job } from '@shared/types'
import { buildYtDlpArgs, captionKeys, outputStem, type IngestRequest, type LinkMeta } from '@shared/ingest/args'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { parseJson3, type CaptionFetch } from '@shared/ingest/captions'
import type { LinkClip } from '@shared/ingest/linkClip'
import { LISTEN_BUSY, listenRequest, type ListenProgress, type ListenStage } from '@shared/ingest/listen'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import { helperCan } from '@shared/sidecar/helperCan'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import type { Transcript } from '@shared/transcript'
import type { VideoCutsProgress, VideoCutsRequest, VideoLook } from '@shared/videoCuts'
import { HELPER_PACK } from '@shared/sidecar/packManifest'
import { packBytes, packPlatform, type PackPlatform, type PlatformUnsupported } from '@shared/sidecar/pack'
import {
  HELPER_BLOCKED_BY_POLICY,
  HELPER_NOT_INSTALLED,
  helperStatusReason,
  packOffer,
  type PackOffer,
  type SidecarStatus
} from '@shared/sidecar/status'
import { HELPER_PYTHON_MISSING, type HelperSource } from '@shared/sidecar/helperPython'
import { REPORT_NOT_SENT } from '@shared/report'
import { changeFrom, emptyPad, withChange, type PadAnswer, type PadChange, type PadProblem } from '@shared/notepad'
import { UPDATE_NOT_CHECKED, type UpdateCheck } from '@shared/update'
import type { AppFilesSizes, ClearAnswer } from '@shared/appFiles'
import type { PhoneStatus } from '@shared/phone'
import { PHONE_STATES, type PhoneStateName } from './phoneStates'
import { SELFTEST_GROUP_NAMES, VCRUNTIME_SENTENCE, degradedBySelftest, type SelftestRecord } from '@shared/sidecar/selftest'
import {
  CHECKING_SPACE,
  CHECKING_STARTING,
  CHECKING_THE_HELPER,
  HELPER_BUSY,
  HELPER_JOB_INPUT,
  HELPER_PRESET,
  UNPACKING_PYTHON,
  bytesLeft,
  checkingGroupText,
  downloadingText,
  helperInstallRequest,
  helperRemoveRequest,
  installProgress,
  installingText,
  INSTALL_STAGES,
  type HelperJobKind,
  type InstallStage
} from '@shared/sidecar/install'
import {
  SPEECH_MODEL_BUSY,
  SPEECH_MODEL_HOST,
  SPEECH_MODEL_LABEL,
  SPEECH_MODEL_NAMES,
  SPEECH_MODEL_NOT_DOWNLOADED,
  SPEECH_MODEL_SETTING,
  isSpeechModelName,
  speechModelName,
  speechModelPin,
  speechModelRequest,
  type SpeechModelName,
  type SpeechModelProgress,
  type SpeechModelStatus
} from '@shared/asr/speechModel'
import {
  REFRAME_FAILURES,
  REFRAME_PRESET,
  REFRAME_STAGES,
  type FaceModelProgress,
  type FaceModelRequest,
  type ReframeAnalyseRequest,
  type ReframeCollectResult,
  type ReframeFailureReason
} from '@shared/reframe/job'
import { harnessSubjectTrack } from './reframeStub'
import { SETUP_SETTING, SETUP_VERSION } from '@shared/setup'
import { DEFAULT_DIRECTOR, keptAside, onSide, publicConfig, type DirectorConfig, type ServerSide } from '@shared/director/provider'
import { keyOriginOf } from '@shared/director/keyBinding'
import { PEOPLE_MODEL_LABEL, type PeopleModelProgress } from '@shared/peopleModel'
import { SUBJECT_MODEL_LABEL, subjectModelRequest, type SubjectModelProgress } from '@shared/subjectModel'
import { harnessCancelCutouts, harnessCutouts, harnessFindCutouts, harnessFindFilms, harnessPrintCutouts, onHarnessCutouts } from './cutoutsStub'
import {
  SPLIT_BUSY,
  SPLIT_GET_AGAIN,
  splitCancelRequest,
  splitModelRequest,
  splitRunRequest,
  type SplitProgress,
  type SplitRunRequest,
  type SplitRunResult
} from '@shared/splitModel'

/**
 * A working stand-in for the Electron bridge, so the UI runs in a browser.
 *
 * Not a mock in the testing sense — nothing asserts on it. It exists so the
 * interface can be opened, clicked and looked at without building and launching
 * the app, which is the one thing that cannot be done from outside the machine.
 * Layout, panel logic, what appears when a clip is selected, where the text box
 * lands: all of that is renderer-side and all of it has been reported as broken
 * at some point.
 *
 * What it cannot stand in for: ffmpeg, the Python sidecar, real decoding, and
 * the export. Those are real work in other processes. Anything the harness
 * shows about THOSE is worthless, and it says so rather than faking a result.
 */

const unsupported = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} needs the real app — the harness has no ${what.toLowerCase()}`)
}

/**
 * Settings for this page's lifetime; the harness has no disk to keep them on.
 * The first-run setup card is SEEN from the start (shared/setup.ts): without
 * it the card opens over the page at load, and every census row and overlap
 * state would read under its scrim. A check that wants the card opens it
 * through the store (census.ts `setupCard`); nothing here ever deletes it.
 */
const harnessSettings: Record<string, unknown> = { [SETUP_SETTING]: SETUP_VERSION }

/**
 * The look file (docs/CLIPS.md §10, shared/look.ts), held in memory: there
 * is no disk and no dialog here. An export writes `text` and `name` (and
 * counts itself); an import reads `text` through main's own checks
 * (`lookSizeRefusal` on its UTF-8 bytes, then `readLookText`), so any text a
 * driving script puts here, a hostile one included, is tried as main would
 * try a file. `cancel` plays the dialog's Cancel for both. Exposed as
 * `window.__forgeLookFile`.
 */
export const harnessLookFile = {
  /** The file's text, or null for no file chosen (an import then answers null, as a cancelled dialog does). */
  text: null as string | null,
  /** The last export's file name. */
  name: '',
  /** How many exports were written. */
  writes: 0,
  /** While true, both dialogs answer as Cancel did. */
  cancel: false,
  /** While true, an export fails to write, as main's does on a folder it cannot write to (LOOK_EXPORT_FAILED). */
  failWrite: false,
  /** Put any text in the file, so a bad one can be tried on the page. */
  put(text: string): void {
    harnessLookFile.text = text
  },
  reset(): void {
    harnessLookFile.text = null
    harnessLookFile.name = ''
    harnessLookFile.writes = 0
    harnessLookFile.cancel = false
    harnessLookFile.failWrite = false
  }
}

async function harnessExportLook(look: unknown): Promise<string | null> {
  // As main's look:export: what is written is the payload read as a stranger's look.
  const read = parseLook(look)
  if (!read.ok) throw new Error(read.reason)
  if (harnessLookFile.cancel) return null
  if (harnessLookFile.failWrite) throw new Error(LOOK_EXPORT_FAILED)
  harnessLookFile.text = serializeLook(read.look)
  harnessLookFile.name = `${lookFileBase(read.look.name)}.${LOOK_EXTENSION}`
  harnessLookFile.writes++
  return harnessLookFile.name
}

async function harnessImportLook(): Promise<LookRead | null> {
  if (harnessLookFile.cancel || harnessLookFile.text === null) return null
  // As main's look:import: the size first (main's is a stat, before any read), then the text.
  const tooLarge = lookSizeRefusal(new TextEncoder().encode(harnessLookFile.text).length)
  if (tooLarge) return { ok: false, reason: tooLarge }
  return readLookText(harnessLookFile.text)
}

/** Files the harness has made, so they can be handed back as assets. */
const made = new Map<string, { width: number; height: number }>()

/* --------------------------------------------------------------- packs */

/**
 * Two packs, in the two states that matter.
 *
 * One published, so there is something to press, and one unpublished, because
 * that is what every pack in the real build is today and the panel has to look
 * right in it. Mutable: installing one here changes what the button says, which
 * is the whole point of having it.
 */
const harnessPacks: PackListing[] = [
  {
    id: 'library',
    name: 'Asset library',
    summary: '88 fonts, 412 transitions, 50 title templates, SFX and props',
    group: 'library',
    version: 1,
    url: 'https://example.invalid/library.tar.gz',
    sha256: 'a'.repeat(64),
    bytes: 85_000_000,
    state: { kind: 'available' }
  },
  {
    id: 'stickers-telugu',
    name: 'Telugu reactions',
    summary: '78 reaction stickers with transparency',
    group: 'stickers',
    version: 1,
    url: '',
    sha256: '',
    bytes: 14_000_000,
    state: { kind: 'unpublished' }
  }
]

/* ------------------------------------------------------- link captions */

const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const FILLER = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima']

/**
 * A link's caption track, made up — never anyone's speech.
 *
 * The measured ASR shape (docs/EFFECTS.md §40): a window event, then one
 * roll-up event per line, its first word at `tStartMs` and the rest at
 * `tOffsetMs`, `acAsrConf` 0, and a "\n" `aAppend` event between lines. Twelve
 * sentences, "row <n> …" so a check can tell them apart, each ending in a full
 * stop, one every 12 s from 1 s: twelve rows, and three chapters of 5, 4 and 3.
 */
function harnessJson3(): unknown {
  const events: unknown[] = [{ tStartMs: 0, dDurationMs: 150_000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 }]
  for (let row = 0; row < 12; row++) {
    const start = 1_000 + row * 12_000
    const words = ['row', NUMBER_WORDS[row], ...Array.from({ length: 7 }, (_, k) => FILLER[(row + k) % FILLER.length])]
    words[words.length - 1] += '.'
    events.push({
      tStartMs: start,
      dDurationMs: 6_000,
      wWinId: 1,
      segs: words.map((w, k) => (k === 0 ? { utf8: w, acAsrConf: 0 } : { utf8: ` ${w}`, tOffsetMs: k * 400, acAsrConf: 0 }))
    })
    events.push({ tStartMs: start + 3_900, dDurationMs: 2_100, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] })
  }
  return { wireMagic: 'pb3', events }
}

/**
 * The links the stubs know by name (CLIPS.md §3b.8). Any other link is the
 * twelve-row talk too; these two are the states a check needs besides it.
 */
export const HARNESS_LINKS = {
  /** Twelve rows, three chapters, English. */
  talk: 'https://www.youtube.com/watch?v=HarnessTalk',
  /** The same details and chapters, and no caption track in any language. */
  noCaptions: 'https://www.youtube.com/watch?v=NoCaptions1',
  /** Details that name no language, so the user chooses one. */
  noLanguage: 'https://www.youtube.com/watch?v=NoLanguage1'
} as const

const isLink = (url: string, which: string): boolean => parseLink(url)?.url === parseLink(which)?.url

function harnessMeta(url: string): LinkMeta {
  const link = parseLink(url)
  if (!link) throw new Error('That is not a link yt-dlp can read')
  return {
    id: link.videoId ?? link.key,
    title: 'A harness talk in twelve rows',
    duration: 150,
    language: isLink(url, HARNESS_LINKS.noLanguage) ? null : 'en',
    chapters: [
      { start_time: 0, end_time: 50, title: 'Opening' },
      { start_time: 50, end_time: 100, title: 'Middle' },
      { start_time: 100, end_time: 150, title: 'Close' }
    ],
    heatmap: null,
    channel: 'Harness channel',
    uploader: 'Harness channel',
    webpage_url: link.url
  }
}

function harnessCaptions(url: string, language: string): CaptionFetch {
  const link = parseLink(url)
  if (!link) throw new Error('That is not a link yt-dlp can read')
  const keys = captionKeys(language)
  if (!keys) throw new Error('Choose the video’s language to fetch its captions')
  const linkKey = linkCacheKey(link)
  // yt-dlp's answer for a video with none of these languages: `NA`, nothing written (EFFECTS.md §40).
  if (isLink(url, HARNESS_LINKS.noCaptions)) return { linkKey, keys, tracks: [], transcript: null }
  const asr = keys[keys.length - 1]
  return {
    linkKey,
    keys,
    tracks: [{ key: asr, kind: 'asr', path: `harness://url/${linkKey}/${linkKey}.captions.${asr}.json3` }],
    transcript: parseJson3(harnessJson3(), `url:${linkKey}`, 'youtube-asr', keys[0])
  }
}

/**
 * Downloads asked for, recorded rather than run: the request, a Clip it's
 * words and credit, and the argv main would spawn yt-dlp with — built by the
 * same `buildYtDlpArgs`, so a check can count its `--download-sections`.
 */
export interface HarnessIngest {
  id: string
  request: IngestRequest
  clip: LinkClip | null
  args: string[]
}
export const harnessIngests: HarnessIngest[] = []

/**
 * A download job that only records its request. It is queued and stays so —
 * the harness has no yt-dlp — and nothing broadcasts it, so the export list
 * and the store's jobs are left as they were; the clip never lands here.
 */
function harnessStartIngest(request: IngestRequest, clip?: LinkClip | null): Job {
  const link = parseLink(request.url)
  if (!link) throw new Error('That is not a link yt-dlp can read')
  const id = `harness-dl-${harnessIngests.length + 1}`
  const stem = outputStem(link, request)
  const { args } = buildYtDlpArgs(request, { ffmpegPath: 'harness/ffmpeg', destDir: 'harness/downloads', stem })
  harnessIngests.push({ id, request, clip: clip ?? null, args })
  return {
    id,
    presetId: 'ingest',
    input: link.url,
    inputName: `harness · ${stem}`,
    output: 'harness/downloads',
    params: {},
    status: 'queued',
    progress: 0,
    speed: null,
    error: null,
    startedAt: null,
    finishedAt: null
  }
}

/** One caption track read back by its keys, as `ingest:captionTrack` does from the reload cache. */
function harnessCaptionTrack(linkKey: string, key: string): { key: string; kind: 'asr' | 'lines'; json: unknown } {
  const talk = parseLink(HARNESS_LINKS.talk)!
  if (key.endsWith('-orig') && linkKey === linkCacheKey(talk)) return { key, kind: 'asr', json: harnessJson3() }
  throw new Error('The captions this clip was picked from are no longer on this machine')
}

/* -------------------------------------------------------------- reframe */

/*
 * The reframe's job, STUBBED deterministically (docs/CLIPS.md §4.9) — the
 * second place this file fakes a result on purpose, for the packs' reason:
 * what is worth looking at here is everything after the job (the store's one
 * update, the followed crop in the Output view, the Source outline's two
 * rectangles, the drags, the round trips), and all of that is renderer logic.
 * The track is `harnessSubjectTrack`'s, not anything found: there is no AI
 * helper here. Detection is the integration tests'.
 *
 * Unlike a download, this job IS broadcast — queued, running through the
 * stages, done — so `setJobs` collects it the way the app's does. Only the
 * reframe jobs are in that list; a recorded download never is.
 */
const jobListeners = new Set<(jobs: Job[]) => void>()
const faceModelListeners = new Set<(update: FaceModelProgress) => void>()

interface HarnessReframeJob {
  job: Job
  request: ReframeAnalyseRequest
  /** Why it failed, typed, as main keeps it for collect. */
  failure: ReframeFailureReason | null
  collected: boolean
}

/**
 * What a driving script reads and sets (`window.forgeReframe`): whether the
 * face finder is "on disk" — false at first, so the dock reads its first-time
 * label and a press goes through the fetch — and every analysis asked for.
 */
export const harnessReframe: {
  modelPresent: boolean
  /** ms each stage of a stubbed job takes; a check may raise it to watch the bar. */
  stageMs: number
  jobs: HarnessReframeJob[]
} = { modelPresent: false, stageMs: 60, jobs: [] }

const FACE_MODEL: Omit<ModelStatus, 'present'> = {
  bytes: 1_083_786,
  label: 'the face finder',
  host: 'storage.googleapis.com'
}

/** Every stubbed job, as main's list would hold them: the reframe's analyses, then the AI helper's jobs. */
function harnessJobs(): Job[] {
  return [...harnessReframe.jobs.map((entry) => ({ ...entry.job })), ...harnessHelper.jobs.map((job) => ({ ...job }))]
}

function broadcastJobs(): void {
  const jobs = harnessJobs()
  for (const listener of jobListeners) listener(jobs)
}

function patchJob(id: string, patch: Partial<Job>): void {
  const entry = harnessReframe.jobs.find((e) => e.job.id === id)
  if (!entry || entry.job.status === 'cancelled') return
  entry.job = { ...entry.job, ...patch }
  broadcastJobs()
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Every stub job's number, never reset: Clear empties `jobs`, and an id taken
 * from its length came round again — the store collects each id once per
 * window (main's are UUIDs), so a second Follow on the same page was never
 * collected and nothing was said.
 */
let reframeJobCount = 0

function harnessAnalyse(request: ReframeAnalyseRequest): Job {
  const id = `harness-reframe-${++reframeJobCount}`
  const job: Job = {
    id,
    presetId: REFRAME_PRESET,
    input: request.path,
    inputName: request.name,
    output: '',
    params: { assetId: request.assetId },
    status: 'queued',
    progress: 0,
    speed: null,
    error: null,
    startedAt: null,
    finishedAt: null
  }
  // The app's job fails fast on these; so does this one, with the same reasons.
  const refusal: ReframeFailureReason | null = request.phrase
    ? 'phrase-needs-ground'
    : !harnessReframe.modelPresent
      ? 'model-missing'
      : null
  harnessReframe.jobs.push({ job, request, failure: refusal, collected: false })
  broadcastJobs()

  void (async () => {
    await wait(harnessReframe.stageMs)
    patchJob(id, { status: 'running', startedAt: Date.now(), progress: 0, speed: REFRAME_STAGES.shots.label })
    if (refusal) {
      patchJob(id, { status: 'failed', error: REFRAME_FAILURES[refusal], finishedAt: Date.now(), speed: null })
      return
    }
    for (const stage of ['faces', 'reduce'] as const) {
      await wait(harnessReframe.stageMs)
      patchJob(id, { progress: REFRAME_STAGES[stage].from, speed: REFRAME_STAGES[stage].label })
    }
    await wait(harnessReframe.stageMs)
    patchJob(id, { status: 'done', progress: 1, finishedAt: Date.now(), speed: null })
  })()
  return { ...job }
}

function harnessCollectSubjects(jobId: string): ReframeCollectResult {
  const entry = harnessReframe.jobs.find((e) => e.job.id === jobId)
  if (!entry) throw new Error('That analysis was cleared from the list')
  const { job, request } = entry
  if (job.status === 'cancelled') return { kind: 'failed', reason: 'cancelled', message: REFRAME_FAILURES.cancelled }
  if (job.status === 'failed') {
    const reason = entry.failure ?? 'failed'
    return { kind: 'failed', reason, message: REFRAME_FAILURES[reason] }
  }
  if (job.status !== 'done') throw new Error('That analysis has not finished')
  if (entry.collected) return { kind: 'already' }
  entry.collected = true
  const size = made.get(request.path) ?? { width: request.width, height: request.height }
  return {
    kind: 'track',
    assetId: request.assetId,
    clipIds: [...request.clipIds],
    track: harnessSubjectTrack({
      key: `harness:${request.path}`,
      width: size.width,
      height: size.height,
      durationMs: fakeDurationMs(request.path)
    }),
    cached: false
  }
}

async function harnessFaceModel(request: FaceModelRequest = {}): Promise<ModelStatus> {
  if (request.download && !harnessReframe.modelPresent) {
    for (let step = 0; step <= 4; step++) {
      await wait(harnessReframe.stageMs)
      for (const listener of faceModelListeners) listener({ progress: step / 4, message: `fetching ${FACE_MODEL.label}` })
    }
    harnessReframe.modelPresent = true
  }
  return { ...FACE_MODEL, present: harnessReframe.modelPresent }
}

/* -------------------------------------------------------- the AI helper */

/*
 * The AI helper's status and its presses, STUBBED (docs/CLIPS.md §3a.4 "The
 * bridge", §3a.7's harness check): the third place this file fakes a result
 * on purpose, for the packs' reason. What is worth looking at is the Settings
 * row in each of its states, the pointers to it, the EXPORT row's stages, and
 * the greys of the controls that ask for a method, and every one of those is
 * renderer logic. Nothing is fetched, unpacked or run: the job's stages walk
 * on a timer over the manifest's own files and numbers (packManifest.ts), so
 * every size on screen is the one the real job would give, and the speed
 * column's words are the job's own (shared/sidecar/install.ts). Whether a real
 * pack installs is tests/integration/helperPack.int.test.ts's.
 *
 * The page starts in the harness's own state, as it always has: a helper that
 * failed with no rung named, in main's own words for Windows' "no Python"
 * ("The AI helper stopped (code 9009)": the row shows it in plain words,
 * PLAIN_HELPER_NO_START, rowed in 'settings-helper'). The reframe and Clip it
 * checks and the census's 'settings-helper' rows are written against it. A
 * check moves the stub with `harnessHelper.set(state)` and puts it back with
 * `reset()`; every move is broadcast on `onSidecarStatus`, as main's are, so
 * App takes it the way it takes main's (the store's status, and Follow the
 * subject's grey through `reframeHelperFrom`).
 */

/**
 * This window's pack, by the rule the row reads its sizes with
 * (shared/sidecar/row.ts `packFactsFor`): 'Win…' is the Windows build,
 * anything else the Mac's arm64 one. The check holds the two equal.
 */
const HARNESS_PLATFORM: PackPlatform = /^win/i.test(typeof navigator === 'undefined' ? '' : navigator.platform)
  ? 'win32-x64'
  : 'darwin-arm64'

/** The manifest's pack for this window: its files are what the stubbed download walks. */
export const HARNESS_HELPER_PACK = HELPER_PACK.platforms[HARNESS_PLATFORM]

/**
 * The Small speech model's pinned files as asr.py fetches them: config.json,
 * vocabulary.txt, tokenizer.json and model.bin of Systran/faster-whisper-small
 * at 536b066…, 486,212,372 B in all (measured 2026-10-16, docs/CLIPS.md §3a.4),
 * from the shared table (SPEECH_MODELS), as every model's bytes in the stub are.
 * The press's words come from it through `speechModelLabel`, never from a size
 * written on screen.
 */
export const HARNESS_SPEECH_MODEL_BYTES = speechModelPin('small').bytes

/** The machine the 'unsupported' state stands for: a Mac on macOS 13, worded by the app's own rule. */
const UNSUPPORTED_MACHINE = packPlatform({ platform: 'darwin', arch: 'arm64', osVersion: '13.6', translated: false }) as PlatformUnsupported

/** The rung an installed pack runs on. */
const PACK_SOURCE: Extract<HelperSource, { kind: 'pack' }> = { kind: 'pack', pack: HELPER_PACK.pack, root: `harness/python/${HELPER_PACK.pack}` }

/** What main's Check again refuses with when no pack this build accepts is installed (src/main/sidecar/install.ts `checkAgain`). */
const NOTHING_TO_CHECK = 'The AI helper is not installed, so there is nothing to check'

/**
 * The states a check can put the stub in. `harness` is the page's own (no
 * rung named); `ready-short` is a pack whose beats group failed its self-test
 * for want of the Visual C++ runtime, as on a clean Windows (§16.45 (a));
 * `update` an older pack's receipt (§16.46); `policy` a pack Windows' policy
 * refuses to start (§3a.4 "Group Policy").
 */
export type HarnessHelperState = 'harness' | 'absent' | 'ready' | 'ready-short' | 'update' | 'damaged' | 'unsupported' | 'policy'

/**
 * The harness's own status: failed, no source, so the row offers nothing. Its
 * error is one main really sends (it was "harness: no sidecar", which drew the
 * catch-all once the row went through plainError: the critics' fix).
 */
const HARNESS_FAILED = { state: 'failed', error: 'The AI helper stopped (code 9009)' } as unknown as SidecarStatus

/** Every self-test group passing. */
const allGroupsOk = (): SelftestRecord => Object.fromEntries(SELFTEST_GROUP_NAMES.map((group) => [group, 'ok']))

/** The beats group failed on a machine without the Visual C++ runtime: `selftestReason`'s words for a DLL load failure on win32. */
export const HARNESS_BEATS_FAILED = `beats ${VCRUNTIME_SENTENCE}`

/**
 * A ready pack's status as main broadcasts it (service.ts `readyStatus`):
 * hello registers every method the manifest expects, and the splitter's and the
 * person finder's, which came with the app's own code and changed no pack; a failed self-test
 * group's methods are merged into `degraded`.
 */
function readyStatus(selftest: SelftestRecord): SidecarStatus {
  return {
    state: 'ready',
    source: PACK_SOURCE,
    hello: {
      protocolVersion: 1,
      python: HELPER_PACK.python.version,
      platform: 'harness',
      capabilities: [...HARNESS_HELPER_PACK.expects, SIDECAR_METHODS.split, SIDECAR_METHODS.splitModel, SIDECAR_METHODS.people, SIDECAR_METHODS.peopleModel],
      degraded: degradedBySelftest(selftest),
      executable: `${PACK_SOURCE.root}/${HARNESS_HELPER_PACK.python}`,
      prefix: PACK_SOURCE.root,
      path: []
    },
    selftest: { ...selftest }
  }
}

/**
 * The offer main makes for what is on disk (status.ts `packOffer`): every
 * byte, less the files verified in `downloads/` (install.ts `bytesLeft`).
 */
function offerFor(kind: 'install' | 'update' | 'repair', downloaded: Readonly<Record<string, number>>): PackOffer {
  const offer = packOffer(HELPER_PACK, HARNESS_PLATFORM, null, false, null, bytesLeft(HELPER_PACK, HARNESS_PLATFORM, downloaded))
  return offer.supported ? { ...offer, kind } : offer
}

/**
 * A pack's ready or failed status with what a Repair would still fetch, as
 * main's service puts it there (service.ts `withRepairLeft`): only while a
 * cancelled job's verified downloads are kept.
 */
function withRepairLeft(status: SidecarStatus, downloaded: Readonly<Record<string, number>>): SidecarStatus {
  if (status.state !== 'ready' && status.state !== 'failed') return status
  const { bytesLeft: _stale, ...rest } = status
  const left = bytesLeft(HELPER_PACK, HARNESS_PLATFORM, downloaded)
  return left < packBytes(HARNESS_HELPER_PACK) ? { ...rest, bytesLeft: left } : rest
}

/**
 * The status a state stands for, with `downloaded` the files a cancelled job
 * left verified (none by default): exported, so the census builds each row's
 * state from the same numbers the stub walks.
 */
export function harnessHelperStatus(state: HarnessHelperState, downloaded: Readonly<Record<string, number>> = {}): SidecarStatus {
  switch (state) {
    case 'harness':
      return HARNESS_FAILED
    case 'absent':
      return { state: 'absent', offer: offerFor('install', downloaded) }
    case 'update':
      return { state: 'absent', offer: offerFor('update', downloaded) }
    case 'unsupported':
      return { state: 'absent', offer: packOffer(HELPER_PACK, UNSUPPORTED_MACHINE, null, false) }
    case 'damaged':
      return { state: 'damaged', reason: HELPER_PYTHON_MISSING, offer: offerFor('repair', downloaded) }
    case 'policy':
      return withRepairLeft({ state: 'failed', error: HELPER_BLOCKED_BY_POLICY, source: PACK_SOURCE }, downloaded)
    case 'ready':
      return withRepairLeft(readyStatus(allGroupsOk()), downloaded)
    case 'ready-short':
      return withRepairLeft(readyStatus({ ...allGroupsOk(), beats: HARNESS_BEATS_FAILED }), downloaded)
    default: {
      const unknown: never = state
      return unknown
    }
  }
}

/** One press the stub was sent, in order, with what it was sent: what a check reads back. */
export interface HarnessHelperPress {
  call: 'installHelper' | 'removeHelper' | 'checkHelperAgain' | 'speechModel'
  options?: unknown
}

const sidecarListeners = new Set<(status: SidecarStatus) => void>()
const speechListeners = new Set<(update: SpeechModelProgress) => void>()
const helperCancels = new Set<string>()
let helperJobCount = 0
const HELPER_STEP_MS = 40

/** What a driving script reads and sets (`window.__forgeHelperStub`). */
export const harnessHelper = {
  /** ms each step of a stubbed job takes: a file of the download, a few lock lines, a self-test group. */
  stepMs: HELPER_STEP_MS,
  state: 'harness' as HarnessHelperState,
  /** The last status broadcast; `sidecarStatus()` answers with it, as main answers from its last broadcast. */
  status: HARNESS_FAILED,
  /** The pack's files verified in `downloads/`: what a cancel leaves, and what "· N MB left" is made of. A success and a Remove empty it (§16.47). */
  downloaded: {} as Record<string, number>,
  /** The AI helper's jobs in the list, as main's queue holds them (presetId 'helper'). */
  jobs: [] as Job[],
  /** Which of the three speech models are "on disk". */
  speechOnDisk: { small: false, medium: false, 'large-v3': false } as Record<SpeechModelName, boolean>,
  /** Whether the Small speech model is "on disk": the one model there was before the choice, and what the checks written then read. */
  get speechPresent(): boolean {
    return harnessHelper.speechOnDisk.small
  },
  set speechPresent(present: boolean) {
    harnessHelper.speechOnDisk.small = present
  },
  /** While true, a speech model's fetch stops half way and waits there until its X (or this going false): "being fetched" held still to be read. */
  speechHold: false,
  /** While true, the next speech model fetch fails half way (answered not on disk, as main answers a fetch that did not finish); it then goes false. */
  speechFail: false,
  presses: [] as HarnessHelperPress[],

  /**
   * The three speech models in the states a reading needs, e.g.
   * `{ small: 'present', medium: 'absent', 'large-v3': 'fetching' }`: a
   * 'fetching' one is fetched through the bridge's own `speechModel` with
   * `speechHold` on, so its progress (naming the model) reaches every
   * listener and stays at 50 % until cancelled or `speechHold` goes false.
   * At most one 'fetching', as main fetches one model at a time. Answers the
   * fetch's promise (rejecting "Cancelled" on its X), or null when none.
   */
  speechModelsIn(states: Partial<Record<SpeechModelName, 'present' | 'absent' | 'fetching'>>): Promise<SpeechModelStatus> | null {
    const fetching = SPEECH_MODEL_NAMES.filter((name) => states[name] === 'fetching')
    if (fetching.length > 1) throw new Error('One speech model is fetched at a time')
    for (const name of SPEECH_MODEL_NAMES) {
      if (states[name] === 'present') harnessHelper.speechOnDisk[name] = true
      if (states[name] === 'absent' || states[name] === 'fetching') harnessHelper.speechOnDisk[name] = false
    }
    if (fetching.length === 0) return null
    harnessHelper.speechHold = true
    return harnessSpeechModel({ download: true, model: fetching[0] })
  },

  /** Put the stub in a state and broadcast it. */
  set(state: HarnessHelperState): SidecarStatus {
    harnessHelper.state = state
    return publish(harnessHelperStatus(state, harnessHelper.downloaded))
  },

  /** The page's own state again: no job, nothing downloaded, no speech model, the harness's failed helper. */
  reset(): void {
    for (const job of harnessHelper.jobs) if (job.status === 'queued' || job.status === 'running') helperCancels.add(job.id)
    harnessHelper.jobs = []
    harnessHelper.downloaded = {}
    harnessHelper.speechOnDisk = { small: false, medium: false, 'large-v3': false }
    harnessHelper.speechHold = false
    harnessHelper.speechFail = false
    // The choice back to its default (small), so a later check reads Small's size.
    delete harnessSettings[SPEECH_MODEL_SETTING]
    harnessHelper.presses = []
    harnessHelper.stepMs = HELPER_STEP_MS
    harnessSubject.reset()
    harnessPeople.reset()
    harnessSplit.reset()
    broadcastJobs()
    harnessHelper.set('harness')
  }
}

function publish(status: SidecarStatus): SidecarStatus {
  harnessHelper.status = status
  for (const listener of sidecarListeners) listener(status)
  return status
}

class HelperCancelled extends Error {
  constructor() {
    super('Cancelled')
    this.name = 'CancelledError'
  }
}

const activeHelperJob = (): Job | undefined => harnessHelper.jobs.find((j) => j.status === 'queued' || j.status === 'running')

/** A job's progress or stage, as the queue patches it; nothing lands on a job that has ended. */
function patchHelperJob(id: string, patch: Partial<Job>): void {
  const at = harnessHelper.jobs.findIndex((j) => j.id === id)
  if (at === -1 || !['queued', 'running'].includes(harnessHelper.jobs[at].status)) return
  harnessHelper.jobs[at] = { ...harnessHelper.jobs[at], ...patch }
  broadcastJobs()
}

/** How many of the lock's lines one step of the stubbed pip installs. */
const LINES_PER_STEP = 8

/**
 * Install, Repair or Update, walked as main's job reports itself
 * (src/main/sidecar/install.ts `run`): checking space; downloading every file
 * `downloads/` does not hold verified, by the manifest's sizes; unpacking
 * Python; the lock's lines; the check, its slow first start, then each
 * self-test group. Each stage change is broadcast as `installing` unless a
 * helper is up (service.ts `reportHelperInstall`). A cancel ends it at the
 * next step, and the status says what is on disk again, with what is left to
 * fetch (`settleHelperStatus`); a success deletes the downloads and restarts
 * the helper from the new pack.
 */
async function runHelperJob(id: string): Promise<void> {
  const before = harnessHelper.status
  const helperUp = before.state === 'ready'
  const total = packBytes(HARNESS_HELPER_PACK)
  const step = async (): Promise<void> => {
    await wait(harnessHelper.stepMs)
    if (helperCancels.has(id)) throw new HelperCancelled()
  }
  let stage: InstallStage | null = null
  const report = (s: InstallStage, fraction: number, text: string): void => {
    if (s !== stage) {
      stage = s
      if (!helperUp) publish({ state: 'installing', stage: INSTALL_STAGES[s].label })
    }
    patchHelperJob(id, { progress: installProgress(s, fraction), speed: text })
  }

  try {
    await step()
    patchHelperJob(id, { status: 'running', startedAt: Date.now() })
    // 0. Checking
    report(0, 0, CHECKING_SPACE)
    if (harnessHelper.state === 'unsupported') throw new Error(UNSUPPORTED_MACHINE.unsupported)
    await step()

    // 1. Downloading: only what downloads/ does not hold verified.
    let done = total - bytesLeft(HELPER_PACK, HARNESS_PLATFORM, harnessHelper.downloaded)
    let fetched = 0
    const started = performance.now()
    report(1, done / total, downloadingText(done, total, null))
    for (const file of [HARNESS_HELPER_PACK.interpreter, ...HARNESS_HELPER_PACK.wheels]) {
      if (harnessHelper.downloaded[file.name] === file.bytes) continue
      await step()
      harnessHelper.downloaded[file.name] = file.bytes
      done += file.bytes
      fetched += file.bytes
      // The stub's own rate, from its own clock: nothing here pretends to be a network.
      const seconds = (performance.now() - started) / 1000
      report(1, done / total, downloadingText(done, total, seconds > 0 ? fetched / seconds : null))
    }

    // 2. Unpacking
    report(2, 0, UNPACKING_PYTHON)
    await step()
    report(2, 1, UNPACKING_PYTHON)

    // 3. Installing the libraries: one lock line per wheel.
    const lines = HARNESS_HELPER_PACK.wheels.length
    for (let n = 0; n < lines; n += LINES_PER_STEP) {
      report(3, n / lines, installingText(n, lines))
      await step()
    }
    report(3, 1, installingText(lines, lines))
    await step()

    // 4. Checking the AI helper: the slow first start, then each self-test group as it starts.
    report(4, 0, CHECKING_STARTING)
    await step()
    // The first hello is back: the column drops "starting" before the first group names itself.
    report(4, 0.5 / (SELFTEST_GROUP_NAMES.length + 1), CHECKING_THE_HELPER)
    await step()
    for (const [i, group] of SELFTEST_GROUP_NAMES.entries()) {
      report(4, (i + 1) / (SELFTEST_GROUP_NAMES.length + 1), checkingGroupText(group))
      await step()
    }

    // Done: the downloads go (§16.47), and the helper restarts from the new pack.
    harnessHelper.downloaded = {}
    patchHelperJob(id, { status: 'done', progress: 1, speed: null, finishedAt: Date.now() })
    harnessHelper.state = 'ready'
    publish({ state: 'starting', source: PACK_SOURCE })
    await wait(harnessHelper.stepMs)
    publish(harnessHelperStatus('ready'))
  } catch (err) {
    const cancelled = err instanceof HelperCancelled
    const at = harnessHelper.jobs.findIndex((j) => j.id === id)
    if (at !== -1) {
      const ended = harnessHelper.jobs[at].status === 'cancelled'
      harnessHelper.jobs[at] = {
        ...harnessHelper.jobs[at],
        status: cancelled || ended ? 'cancelled' : 'failed',
        error: cancelled || ended ? null : err instanceof Error ? err.message : String(err),
        speed: null,
        finishedAt: harnessHelper.jobs[at].finishedAt ?? Date.now()
      }
      broadcastJobs()
    }
    // What is on disk, said again: "· N MB left" after a cancel, or the helper that was up all along with what a Repair still fetches.
    publish(helperUp ? withRepairLeft(before, harnessHelper.downloaded) : harnessHelperStatus(harnessHelper.state, harnessHelper.downloaded))
  } finally {
    helperCancels.delete(id)
  }
}

/** `installHelper`: a job in the list, or the one already running (main's `install`). */
function harnessInstallHelper(options: unknown): Job {
  const request = helperInstallRequest(options)
  harnessHelper.presses.push({ call: 'installHelper', options: request })
  const running = activeHelperJob()
  if (running) return { ...running }
  const kind: HelperJobKind = request.repair ? 'repair' : request.update ? 'update' : 'install'
  const job: Job = {
    id: `harness-helper-${++helperJobCount}`,
    presetId: HELPER_PRESET,
    input: 'harness/python',
    inputName: HELPER_JOB_INPUT,
    output: '',
    params: { kind },
    status: 'queued',
    progress: 0,
    speed: null,
    error: null,
    startedAt: null,
    finishedAt: null
  }
  harnessHelper.jobs.push(job)
  broadcastJobs()
  void runHelperJob(job.id)
  return { ...job }
}

/** A helper job's X: a queued one ends at once, a running one at its next step (main's queue). */
function cancelHelperJob(id: string): boolean {
  const job = harnessHelper.jobs.find((j) => j.id === id)
  if (!job) return false
  if (job.status === 'queued') {
    helperCancels.add(id)
    job.status = 'cancelled'
    job.finishedAt = Date.now()
    broadcastJobs()
  } else if (job.status === 'running') {
    helperCancels.add(id)
  }
  return true
}

/** Remove: refused while a job runs; otherwise the pack and its downloads go, and the models with the box ticked. */
async function harnessRemoveHelper(options: unknown): Promise<void> {
  const { models } = helperRemoveRequest(options)
  harnessHelper.presses.push({ call: 'removeHelper', options: { models } })
  if (activeHelperJob()) throw new Error(HELPER_BUSY)
  await wait(harnessHelper.stepMs)
  harnessHelper.downloaded = {}
  if (models) {
    harnessHelper.speechOnDisk = { small: false, medium: false, 'large-v3': false }
    harnessSplit.onDisk = false
  }
  harnessHelper.set('absent')
}

/** What the downloaded models take (main's `modelsBytes`): each speech model's pinned files while it is "on disk", else nothing. */
async function harnessModelsBytes(): Promise<number> {
  return SPEECH_MODEL_NAMES.reduce((sum, name) => sum + (harnessHelper.speechOnDisk[name] ? speechModelPin(name).bytes : 0), 0)
}

/**
 * Check again (§16.45 (a)): the self-test again, nothing downloaded — here,
 * the runtime "now installed", so every group passes, and the helper
 * restarts on the new record as main's does.
 */
async function harnessCheckHelperAgain(): Promise<void> {
  harnessHelper.presses.push({ call: 'checkHelperAgain' })
  if (activeHelperJob()) throw new Error(HELPER_BUSY)
  if (harnessHelper.state !== 'ready' && harnessHelper.state !== 'ready-short') throw new Error(NOTHING_TO_CHECK)
  await wait(harnessHelper.stepMs * SELFTEST_GROUP_NAMES.length)
  harnessHelper.state = 'ready'
  publish({ state: 'starting', source: PACK_SOURCE })
  await wait(harnessHelper.stepMs)
  publish(harnessHelperStatus('ready', harnessHelper.downloaded))
}

/** The speech model's fetch in flight (which model), and whether its X was pressed (main's `asr:modelCancel`). */
const speechFetch = { running: null as SpeechModelName | null, cancelled: false, done: null as Promise<SpeechModelStatus> | null }

/**
 * A speech model's status, or its fetch on `download: true` exactly (main's
 * `asr:model`): the model the payload names, else the one chosen in this
 * page's settings (`speechModel`, read as main reads it); refused with the
 * status's reason while no helper is ready, as `getSidecar()` refuses; a
 * press for another model while one is fetched is refused as main refuses
 * it; progress on `onSpeechModelProgress`, naming its model; its X ends it at
 * the next step with "Cancelled", the model not on disk.
 */
async function harnessSpeechModel(payload?: unknown): Promise<SpeechModelStatus> {
  const request = speechModelRequest(payload)
  const { download } = request
  harnessHelper.presses.push({ call: 'speechModel', options: request.model === undefined ? { download } : { download, model: request.model } })
  const model = request.model ?? speechModelName(harnessSettings[SPEECH_MODEL_SETTING])
  const status = harnessHelper.status
  if (status.state !== 'ready') throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
  // As main: a press for another model while one is fetched is refused before
  // anything is asked, even when that model is already on disk.
  if (download && speechFetch.running !== null && speechFetch.running !== model) throw new Error(SPEECH_MODEL_BUSY)
  if (download && !harnessHelper.speechOnDisk[model]) {
    // Two presses for the same model share one fetch, as main's do.
    if (!speechFetch.done) {
      speechFetch.running = model
      speechFetch.cancelled = false
      speechFetch.done = (async (): Promise<SpeechModelStatus> => {
        try {
          for (let step = 0; step <= 8; step++) {
            await wait(harnessHelper.stepMs)
            if (speechFetch.cancelled) throw new Error('Cancelled')
            for (const listener of speechListeners) listener({ progress: step / 8, message: `fetching ${SPEECH_MODEL_LABEL}`, model })
            // Held AFTER half way is said, so the line reads "… 50%" while it waits.
            while (step === 4 && harnessHelper.speechHold && !speechFetch.cancelled) await wait(harnessHelper.stepMs)
            if (speechFetch.cancelled) throw new Error('Cancelled')
            // A failed fetch, as main answers one whose files did not all arrive: not on disk, no throw.
            if (step === 4 && harnessHelper.speechFail) {
              harnessHelper.speechFail = false
              return harnessSpeechStatus(model)
            }
          }
        } finally {
          speechFetch.running = null
          speechFetch.cancelled = false
          speechFetch.done = null
        }
        harnessHelper.speechOnDisk[model] = true
        return harnessSpeechStatus(model)
      })()
    }
    return speechFetch.done
  }
  return harnessSpeechStatus(model)
}

/** What `asr.model` answers for one model in the stub: its pinned bytes from the shared table, on disk or not. */
function harnessSpeechStatus(model: SpeechModelName): SpeechModelStatus {
  return { present: harnessHelper.speechOnDisk[model], bytes: speechModelPin(model).bytes, label: SPEECH_MODEL_LABEL, host: SPEECH_MODEL_HOST, model }
}

/* ------------------------------------------------------ the subject finder */

/** The person finder's status and its fetch, as the subject finder's below; `fail` makes the next one fail. `window.__forgePeopleStub`. */
export const harnessPeople = {
  onDisk: false,
  hold: false,
  fail: false,
  asked: [] as { download: boolean }[],
  reset(): void {
    Object.assign(harnessPeople, { onDisk: false, hold: false, fail: false, asked: [] })
    if (peopleFetch.done) peopleFetch.cancelled = true
  }
}
const peopleListeners = new Set<(update: PeopleModelProgress) => void>()
const peopleFetch = { cancelled: false, done: null as Promise<ModelStatus> | null }

async function harnessPeopleModel(payload?: unknown): Promise<ModelStatus> {
  const download = (payload as { download?: unknown } | undefined)?.download === true
  harnessPeople.asked.push({ download })
  const status = harnessHelper.status
  if (status.state !== 'ready') throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
  const now = (): ModelStatus => ({ present: harnessPeople.onDisk, bytes: 249_537, label: PEOPLE_MODEL_LABEL, host: 'storage.googleapis.com' })
  if (!download || harnessPeople.onDisk) return now()
  peopleFetch.done ??= (async (): Promise<ModelStatus> => {
    try {
      for (let step = 0; step <= 4; step++) {
        await wait(harnessHelper.stepMs)
        for (const listener of peopleListeners) listener({ progress: step / 4 })
        while (step === 2 && harnessPeople.hold && !peopleFetch.cancelled) await wait(harnessHelper.stepMs)
        if (peopleFetch.cancelled) throw new Error('Cancelled')
        if (harnessPeople.fail) throw new Error('The person finder could not be downloaded')
      }
    } finally {
      Object.assign(peopleFetch, { cancelled: false, done: null })
      harnessPeople.fail = false
    }
    harnessPeople.onDisk = true
    return now()
  })()
  return peopleFetch.done
}

/**
 * The subject finder's status and its fetch (main's `depth:subjectModel`,
 * shared/subjectModel.ts), stubbed as the speech model's: refused with the
 * status's reason while no helper is ready, as `getSidecar()` refuses; the
 * fetch only on `download: true`, two presses sharing one, its progress on
 * `onSubjectModelProgress`, held at half way while `hold`, ended by its X
 * with "Cancelled". What a check reads and sets: `window.__forgeSubjectStub`.
 */
export const harnessSubject = {
  onDisk: false,
  hold: false,
  /** Every request, in order: `{ download }`. */
  asked: [] as { download: boolean }[],
  reset(): void {
    harnessSubject.onDisk = false
    harnessSubject.hold = false
    harnessSubject.asked = []
    if (subjectFetch.done) subjectFetch.cancelled = true
  }
}
const subjectListeners = new Set<(update: SubjectModelProgress) => void>()
const subjectFetch = { cancelled: false, done: null as Promise<ModelStatus> | null }
const SUBJECT_MODEL_BYTES = 114_538_221

function harnessSubjectStatus(): ModelStatus {
  return { present: harnessSubject.onDisk, bytes: SUBJECT_MODEL_BYTES, label: SUBJECT_MODEL_LABEL, host: 'huggingface.co' }
}

async function harnessSubjectModel(payload?: unknown): Promise<ModelStatus> {
  const { download } = subjectModelRequest(payload)
  harnessSubject.asked.push({ download })
  const status = harnessHelper.status
  if (status.state !== 'ready') throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
  if (!download || harnessSubject.onDisk) return harnessSubjectStatus()
  if (!subjectFetch.done) {
    subjectFetch.cancelled = false
    subjectFetch.done = (async (): Promise<ModelStatus> => {
      try {
        for (let step = 0; step <= 8; step++) {
          await wait(harnessHelper.stepMs)
          if (subjectFetch.cancelled) throw new Error('Cancelled')
          for (const listener of subjectListeners) listener({ progress: step / 8, message: `fetching ${SUBJECT_MODEL_LABEL}` })
          while (step === 4 && harnessSubject.hold && !subjectFetch.cancelled) await wait(harnessHelper.stepMs)
          if (subjectFetch.cancelled) throw new Error('Cancelled')
        }
      } finally {
        subjectFetch.cancelled = false
        subjectFetch.done = null
      }
      harnessSubject.onDisk = true
      return harnessSubjectStatus()
    })()
  }
  return subjectFetch.done
}

/* ------------------------------------------------ Split vocals and music */

/**
 * Split vocals and music with no AI helper to do it (shared/splitModel.ts), so
 * that all of it can be looked at here: the item's second line, the strip and
 * its Stop, and two lanes that play. The fetch and the split take about two
 * seconds each and answer as main does: refused with no helper, one at a time,
 * "Cancelled" after a Stop, the same two files for the same stretch. The
 * halves are two tones this page makes, a high one for the Vocals and a low
 * one for the Music, as long as the stretch.
 *
 * To see it: `__forgeHelperStub.set('ready')`, a song on an audio track, then
 * the clip's right-click. `window.__forgeSplitStub` is this object.
 */
export const harnessSplit = {
  /** Whether the voice splitter is "on disk": false at first, so the item says its size. */
  onDisk: false,
  /** ms between two of a stage's eight steps. */
  stepMs: 250,
  /** While true a stage stops half way and waits there, for its line to be read or its X pressed. */
  hold: false,
  /** The next split fails with these words, as main words one (SPLIT_FAILED); then null again. */
  fail: null as string | null,
  /** Every call, in order, with what it was sent. */
  asked: [] as { call: 'splitModel' | 'splitVocals' | 'cancelSplit'; request: unknown }[],
  reset(): void {
    harnessSplit.onDisk = false
    harnessSplit.stepMs = 250
    harnessSplit.hold = false
    harnessSplit.fail = null
    harnessSplit.asked = []
    splitRunning = null
  }
}
const SPLIT_STEPS = 8
const splitListeners = new Set<(update: SplitProgress) => void>()
let splitRunning: { id: string } | null = null
/** The halves made, by the file and the stretch. */
const splitMade = new Map<string, Pick<SplitRunResult, 'vocals' | 'music'>>()

async function splitSteps(id: string, stage: SplitProgress['stage']): Promise<void> {
  if (splitRunning) throw new Error(SPLIT_BUSY)
  const mine = { id }
  splitRunning = mine
  const stopped = (): boolean => splitRunning !== mine
  for (let step = 1; step <= SPLIT_STEPS; step++) {
    await wait(harnessSplit.stepMs)
    if (stopped()) throw new Error('Cancelled')
    for (const listener of splitListeners) listener({ id, stage, progress: step / SPLIT_STEPS })
    while (step === SPLIT_STEPS / 2 && harnessSplit.hold && !stopped()) await wait(harnessSplit.stepMs)
  }
  splitRunning = null
}

function splitNeedsHelper(): void {
  const { status } = harnessHelper
  if (status.state !== 'ready') throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
}

async function harnessSplitModel(payload?: unknown): Promise<ModelStatus> {
  const { download, id } = splitModelRequest(payload)
  harnessSplit.asked.push({ call: 'splitModel', request: payload })
  splitNeedsHelper()
  if (download && id !== null && !harnessSplit.onDisk) {
    await splitSteps(id, 'model')
    harnessSplit.onDisk = true
  }
  return { present: harnessSplit.onDisk, bytes: 59_074_342, label: 'the voice splitter', host: 'downloads.3dit.meme' }
}

function halfFile(seconds: number, hz: number, name: string): SplitRunResult['vocals'] {
  const rate = 8000
  const path = toneWav(seconds, rate, hz)
  soundFiles.set(path, { name, seconds, sound: true })
  return { path, size: 44 + Math.round(seconds * rate) * 2 }
}

async function harnessSplitVocals(request: SplitRunRequest): Promise<SplitRunResult> {
  // Main's own check, but for the file: this page's are blob: addresses, which main refuses.
  const { id, startMs, endMs } = splitRunRequest({ ...request, path: '/harness' })
  harnessSplit.asked.push({ call: 'splitVocals', request })
  splitNeedsHelper()
  if (!harnessSplit.onDisk) throw new Error(SPLIT_GET_AGAIN)
  await splitSteps(id, 'split')
  if (harnessSplit.fail !== null) {
    const words = harnessSplit.fail
    harnessSplit.fail = null
    throw new Error(words)
  }
  const key = `${startMs} ${endMs} ${request.path}`
  const seconds = (endMs - startMs) / 1000
  const files = splitMade.get(key) ?? { vocals: halfFile(seconds, 660, 'vocals.wav'), music: halfFile(seconds, 165, 'music.wav') }
  splitMade.set(key, files)
  return { id, ...files }
}

function harnessCancelSplit(payload: unknown): void {
  const id = splitCancelRequest(payload)
  harnessSplit.asked.push({ call: 'cancelSplit', request: payload })
  if (splitRunning?.id === id) splitRunning = null
}

const packCancels = new Set<string>()
const packListeners = new Set<(update: { id: string; progress: number | null; message: string }) => void>()

function emitPackProgress(id: string, progress: number | null, message: string): void {
  for (const listener of packListeners) listener({ id, progress, message })
}

function blobUrl(data: BlobPart, type: string): string {
  return URL.createObjectURL(new Blob([data], { type }))
}

/**
 * Record a picture's REAL size.
 *
 * The harness must never guess at dimensions. The first run of it drew every
 * text clip twice — once from the baked PNG, once from the editing overlay, in
 * different places — which looks exactly like a placement bug and was purely
 * this file claiming a 1920x1080 image was 1080x1920. A harness that lies sends
 * you hunting for faults that are not there.
 */
async function measured(url: string): Promise<string> {
  const size = await new Promise<{ width: number; height: number }>((resolve) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => resolve({ width: 0, height: 0 })
    image.src = url
  })
  if (size.width > 0) made.set(url, size)
  return url
}

/**
 * A synthetic photograph.
 *
 * Distinct colours and a number on each, because "the wrong clip is showing"
 * and "the layer order is upside down" are both invisible with identical
 * placeholders.
 */
function samplePhoto(index: number, width = 1600, height = 1067): Promise<string> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const hue = (index * 47) % 360
  const sky = ctx.createLinearGradient(0, 0, 0, height)
  sky.addColorStop(0, `hsl(${hue} 55% 62%)`)
  sky.addColorStop(1, `hsl(${(hue + 40) % 360} 45% 28%)`)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)

  // A figure, roughly where a subject sits, so framing and matting have a shape.
  ctx.fillStyle = `hsl(${(hue + 180) % 360} 40% 18%)`
  ctx.beginPath()
  ctx.ellipse(width * 0.42, height * 0.34, width * 0.07, width * 0.07, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(width * 0.35, height * 0.44, width * 0.14, height * 0.5)

  ctx.fillStyle = 'rgba(255,255,255,0.85)'
  ctx.font = `bold ${Math.round(height * 0.16)}px sans-serif`
  ctx.textAlign = 'right'
  ctx.fillText(String(index + 1), width - 40, height - 40)

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      const url = URL.createObjectURL(blob!)
      made.set(url, { width, height })
      resolve(url)
    }, 'image/png')
  })
}

/**
 * A synthetic VIDEO — a real, decodable, seekable file.
 *
 * Recorded from a canvas rather than faked, because the things that need
 * checking about video cannot be checked against a still: playback rate,
 * seeking, drift, trimming, and now speed. Until this existed the harness could
 * only ever produce images, so an entire half of the editor was invisible to
 * it — and "only images" is exactly the blind spot that lets a video-only bug
 * ship.
 *
 * A moving counter and a sweeping bar, so a frame can be identified on sight:
 * "it is showing the wrong moment" is impossible to see in a static gradient.
 */
async function sampleVideo(seconds = 6, fps = 30, pattern: 'counter' | 'columns' = 'counter'): Promise<string> {
  const width = 640
  const height = 360
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!

  const stream = canvas.captureStream(fps)
  const type = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((t) =>
    MediaRecorder.isTypeSupported(t)
  )
  const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
  const chunks: BlobPart[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }

  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })
  recorder.start()

  /*
   * Paced by the wall clock, not by a frame count.
   *
   * The first version drew `seconds * fps` frames one per animation frame,
   * which on a 60Hz display recorded 180 frames in three seconds and produced a
   * three-second file that the harness then announced as six. A harness that
   * misreports a duration sends you hunting a trimming bug that does not exist
   * — the same trap this file already carries a warning about for image sizes.
   */
  const start = performance.now()
  await new Promise<void>((resolve) => {
    const draw = (): void => {
      const t = (performance.now() - start) / 1000
      if (t >= seconds) {
        resolve()
        return
      }
      if (pattern === 'columns') drawColumns(ctx, width, height)
      else {
        ctx.fillStyle = `hsl(${Math.round(t * 90) % 360} 45% 22%)`
        ctx.fillRect(0, 0, width, height)
      }
      // A bar sweeping once per second: a seek landing early is visible.
      ctx.fillStyle = '#f97a4b'
      ctx.fillRect(((t % 1) * width) | 0, 0, 8, height)
      ctx.fillStyle = '#fff'
      ctx.font = 'bold 84px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(t.toFixed(2), width / 2, height / 2)
      requestAnimationFrame(draw)
    }
    requestAnimationFrame(draw)
  })

  recorder.stop()
  await done
  const url = URL.createObjectURL(new Blob(chunks, { type: type ?? 'video/webm' }))
  made.set(url, { width, height })
  // What was actually recorded, asked of the file itself.
  videoFiles.set(url, await videoSeconds(url))
  return url
}

/**
 * A picture whose every column says where it is (the reframe check's video,
 * harness/reframeCheck.ts): 16 px columns, each its own hue and alternately
 * light and dark, crossed by a dark rule every 45 rows. The bridge's usual
 * video is one flat colour with a bar and a counter, and a crop moved sideways
 * over a flat colour looks the same as one that did not move — this one does
 * not: two crops a column apart differ over most of their area, and so do a
 * stacked pair of halves and the one crop they replaced.
 *
 * The hue steps 9° a column, so it runs once across the frame and never
 * comes round again. A first version stepped 37°, which repeats every ten
 * columns: the two single shots' crops, 320 px apart, measured only 18.8/255
 * apart (now 74–107).
 */
function drawColumns(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  for (let x = 0, k = 0; x < width; x += 16, k++) {
    ctx.fillStyle = `hsl(${(k * 9) % 360} 70% ${k % 2 === 0 ? 38 : 62}%)`
    ctx.fillRect(x, 0, 16, height)
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.55)'
  for (let y = 0; y < height; y += 45) ctx.fillRect(0, y, width, 5)
}

/**
 * The reframe check's file: six seconds of `drawColumns`, recorded and known
 * to the bridge as a 640×360 video, as `pickMedia`'s own video is.
 */
export function recordColumnsVideo(): Promise<string> {
  return sampleVideo(6, 30, 'columns')
}

/**
 * How long a recorded blob really is.
 *
 * Chromium reports `Infinity` for MediaRecorder webm until it has been seeked
 * past the end, which is why this asks twice instead of trusting `duration`.
 */
async function videoSeconds(url: string): Promise<number> {
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.src = url
  await new Promise<void>((resolve) => {
    video.onloadedmetadata = () => resolve()
    video.onerror = () => resolve()
  })
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration
  await new Promise<void>((resolve) => {
    video.onseeked = () => resolve()
    video.onerror = () => resolve()
    video.currentTime = 1e6
  })
  return Number.isFinite(video.currentTime) && video.currentTime > 0 ? video.currentTime : 1
}

/** Which synthetic files are video, and how long each one is. */
const videoFiles = new Map<string, number>()

/**
 * The URL tile's Choose (the clip maker's lane 2, piece 2): ONE video, "a
 * recording of the harness talk". Two seconds of the counter are recorded,
 * and the file is known to the bridge as the talk's own length, so the
 * talk's words (`harnessTranscribe`) fit it and Best clips has a minute's
 * stretches to find in it. A deliberate fiction, and the only one about a
 * length here: playing the file past its second second shows nothing new.
 * What is under examination with it is the tile, the words and Clip it.
 */
export const HARNESS_TALK_FILE_SECONDS = 150
const talkFiles = new Set<string>()

async function talkFile(): Promise<string> {
  const url = await sampleVideo(2)
  videoFiles.set(url, HARNESS_TALK_FILE_SECONDS)
  talkFiles.add(url)
  return url
}

/**
 * The AI helper's transcription, STUBBED for the talk file: the harness talk's
 * twelve rows (made up, never anyone's speech) as the file's words, after a
 * few progress steps broadcast as main's are. Refused as main refuses it when
 * the helper cannot transcribe, or the chosen speech model is not on disk
 * (the helper's own sentence). `hold` keeps it at its first step until it is
 * cancelled or `hold` goes false, for a check to read "transcribing" still;
 * `fail` makes the next one fail (then goes false). `asked` records each ask.
 */
export const harnessTranscribe = {
  stepMs: 30,
  hold: false,
  fail: false,
  asked: [] as { assetId: string; path: string; initialPrompt?: string }[]
}
const transcribeListeners = new Set<(update: { assetId: string; progress: number | null; message?: string }) => void>()
const transcribeCancels = new Set<string>()

/**
 * The same length the asset record claims.
 *
 * A waveform is indexed by the peaks' own duration, so a stub that disagreed
 * with `asset()` would draw every clip's sound stretched or squashed — and it
 * would look like a bug in the mapping rather than a bug in the fixture.
 */
function fakeDurationMs(path: string): number {
  return Math.round((videoFiles.get(path) ?? soundFiles.get(path)?.seconds ?? 12) * 1000)
}

function asset(path: string, name: string, fps: number, kind: MediaAsset['kind']): MediaAsset {
  const size = made.get(path) ?? { width: 1600, height: 1067 }
  return {
    id: `a-${Math.random().toString(36).slice(2, 9)}`,
    path,
    name,
    kind,
    // A recorded clip reports its REAL length. Claiming twelve seconds for a
    // six-second file would let a trim run off the end of the media, which is
    // precisely the sort of fiction that sends you hunting a bug that is not there.
    durationFrames:
      kind === 'image' ? fps * 5 : Math.round((videoFiles.get(path) ?? 12) * fps),
    width: kind === 'audio' ? null : size.width,
    height: kind === 'audio' ? null : size.height,
    fps: kind === 'image' ? null : fps,
    hasVideo: kind !== 'audio',
    hasAudio: kind === 'audio',
    size: 1024
  }
}

/**
 * Best clips' Music (the clip maker's lane 4): the song the file dialog
 * "chooses" when asked for one sound file. A real WAV the bridge writes (a
 * quiet tone, never anyone's music), known to the probe as a sound file of
 * `seconds` called `name` — so a song shorter than a card's clip is laid
 * again after itself. `unreadable` makes the next one a file with no sound
 * (refused, as a video or a silent file is), then goes false. `chosen`
 * records each path given out.
 */
export const harnessSong = {
  seconds: 20,
  name: 'harness song.wav',
  unreadable: false,
  chosen: [] as string[]
}
/** The sound files the bridge made, by path: their names and lengths for the probe. */
const soundFiles = new Map<string, { name: string; seconds: number; sound: boolean }>()

/** A second of a quiet 440 Hz tone as a WAV blob URL (made here, never anyone's music), so the preview's mixer has a file it can open. */
function toneWav(seconds = 1, rate = 8000, hz = 440): string {
  const samples = Math.round(seconds * rate)
  const view = new DataView(new ArrayBuffer(44 + samples * 2))
  const ascii = (at: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 1600), true)
  return URL.createObjectURL(new Blob([view.buffer], { type: 'audio/wav' }))
}

function songFile(): string {
  const url = toneWav()
  const sound = !harnessSong.unreadable
  harnessSong.unreadable = false
  soundFiles.set(url, { name: harnessSong.name, seconds: harnessSong.seconds, sound })
  harnessSong.chosen.push(url)
  return url
}

/** What finding a song's beats comes to: they are found, it is not done yet, it fails, or there are none (the census's Timing states). */
export const harnessBeats = {
  does: 'find' as 'find' | 'wait' | 'fail' | 'none',
  /** The beats alone; or with the hits and the loudness a reel with videos is cut by; or those with no steady beat. */
  song: 'plain' as 'plain' | 'hits' | 'no-beat'
}

/** The rest of what the AI helper says of a song: loud from its middle on, a sound on every beat, and three hits, the second after a quiet. */
function fakeHits(durationMs: number): Partial<MusicAnalysis> {
  const at = (share: number): number => Math.round((durationMs * share) / 500) * 500
  return {
    per: 4,
    barSure: 1,
    attacks: Array.from({ length: Math.floor(durationMs / 500) }, (_, i) => ({ ms: i * 500, strength: i % 4 === 0 ? 0.8 : 0.4 })),
    hits: [
      { ms: at(0.2), strength: 0.6, sharp: true, quietMs: 0 },
      { ms: at(0.5), strength: 1, sharp: true, quietMs: 900 },
      { ms: at(0.8), strength: 0.7, sharp: false, quietMs: 0 }
    ],
    loud: { stepMs: 100, of: Array.from({ length: Math.ceil(durationMs / 100) }, (_, i) => (i * 200 < durationMs ? 0.25 : 0.85)) }
  }
}

/**
 * Looking through a video for its own cuts (main's `videoCuts:find`): it has
 * `cuts`, in ms, or it waits half way until it is stopped, or it fails. `asked`
 * records each ask. `window.__forgeVideoCutsStub`.
 */
export const harnessVideoCuts = {
  does: 'find' as 'find' | 'wait' | 'fail',
  cuts: [] as number[],
  asked: [] as VideoCutsRequest[],
  reset(): void {
    Object.assign(harnessVideoCuts, { does: 'find', cuts: [], asked: [] })
  }
}
const lookListeners = new Set<(update: VideoCutsProgress) => void>()
const looksStopped = new Set<string>()

async function harnessLookThrough(request: VideoCutsRequest): Promise<VideoLook> {
  harnessVideoCuts.asked.push(request)
  for (const done of [0.25, 0.5]) for (const listener of lookListeners) listener({ id: request.id, done })
  while (harnessVideoCuts.does === 'wait' && !looksStopped.has(request.id)) await wait(30)
  if (looksStopped.delete(request.id)) throw new Error('Cancelled')
  if (harnessVideoCuts.does === 'fail') throw new Error('harness: the video could not be looked through')
  return { cuts: harnessVideoCuts.cuts.filter((ms) => ms < request.durationMs), ends: request.durationMs }
}

/** Steady 120 BPM, so beat-driven planning has something plausible to chew. */
function fakeBeats(durationMs: number): Record<string, unknown> {
  const step = 500
  const beats = Array.from({ length: Math.floor(durationMs / step) }, (_, i) => i * step)
  return {
    bpm: 120,
    beats,
    downbeats: beats.filter((_, i) => i % 4 === 0),
    tiers: beats.map((_, i) => (i % 16 >= 12 ? 3 : 2)),
    drops: [{ ms: Math.round(durationMs * 0.5), score: 0.9 }],
    buildups: [],
    sections: [0, Math.round(durationMs * 0.5)],
    durationMs,
    onsets: beats,
    windowStartMs: 0
  }
}

/**
 * The director's provider settings, kept in memory so the panel round-trips:
 * as main holds them, changed by main's own two rules (`onSide`, `keptAside`),
 * and shown through its `publicConfig`.
 */
let harnessDirector: DirectorConfig = { ...DEFAULT_DIRECTOR }

/*
 * The menu and the window's full-screen state, as listeners a script can call.
 *
 * There is no menu bar here, so `onMenuCommand` used to drop its callback —
 * which made File > New the one control in the app that no harness run could
 * reach: the New Project dialog opens from that command and nothing else. The
 * same for full screen and its Exit button. Keeping the listeners costs
 * nothing, and `window.forgeMenu('new')` / `window.forgeFullScreen(true)` stand
 * in for the main process sending them.
 */
const menuListeners = new Set<(command: string) => void>()
const fullScreenListeners = new Set<(on: boolean) => void>()

function sendMenuCommand(command: string): void {
  if (menuListeners.size === 0) throw new Error('Nothing is listening for menu commands yet')
  for (const listener of menuListeners) listener(command)
}

function sendFullScreen(on: boolean): void {
  if (fullScreenListeners.size === 0) throw new Error('Nothing is listening for full screen yet')
  for (const listener of fullScreenListeners) listener(on)
}

/*
 * Help > Report a Problem, stubbed: main's preview, Send and Copy. Nothing
 * leaves the page. A driving script (the census's report recipes) sets what
 * the preview shows and whether Send fails, and reads what was sent or copied.
 */
export const harnessReport = {
  /** The preview's log lines and how many were cut. */
  lines: [] as string[],
  cut: 0,
  /** Send rejects with main's own failure sentence while this is true. */
  failSend: false,
  sent: [] as unknown[],
  copied: [] as unknown[],
  reset(): void {
    harnessReport.lines = []
    harnessReport.cut = 0
    harnessReport.failSend = false
    harnessReport.sent = []
    harnessReport.copied = []
  }
}

/** The contact card's Copy, stubbed: copied nowhere, and refused while `fail` is true. */
export const harnessContact = { fail: false }

/*
 * The Notepad, stubbed as main keeps it (main/notepad.ts), in memory: gone with
 * the page. A driving script (the census's Notepad recipes) puts a pad in it,
 * and says what its file answers: `problem` 'unread' is a file that cannot be
 * opened, 'disk' one that cannot be written, 'recovered' one that was damaged.
 */
export const harnessPad = {
  pad: emptyPad(),
  problem: null as PadProblem | null,
  /** Every change main was handed, in order. */
  puts: [] as PadChange[],
  reset(): void {
    harnessPad.pad = emptyPad()
    harnessPad.problem = null
    harnessPad.puts = []
  }
}

/*
 * The update notice, stubbed: main's version, the switch, Check now's answer
 * and Later. Nothing leaves the page. A driving script (the census's update
 * recipes) sets what Check now answers and reads what was asked.
 */
export const harnessUpdate = {
  // package.json's version since R7, so the Version row is drawn at its real length.
  version: '0.1.0-beta.1',
  notice: true,
  /** What Check now answers; `failCheck` rejects it with main's own sentence instead. */
  answer: { kind: 'newest' } as UpdateCheck,
  failCheck: false,
  checks: 0,
  laters: 0,
  reset(): void {
    harnessUpdate.version = '0.1.0-beta.1'
    harnessUpdate.notice = true
    harnessUpdate.answer = { kind: 'newest' }
    harnessUpdate.failCheck = false
    harnessUpdate.checks = 0
    harnessUpdate.laters = 0
  }
}

const phoneListeners = new Set<(status: PhoneStatus) => void>()
/*
 * The phone (Settings > Telegram), stubbed: a state, and what each press makes
 * of it. No bot and no Telegram: anything with a colon after a number is taken
 * for a key. A driving script puts any state on screen by its name (`show`) and
 * reads which presses main was given; what was pasted is never among them.
 */
export const harnessPhone = {
  status: PHONE_STATES.off as PhoneStatus,
  /** How long the key is being checked, and Disconnect takes. */
  stepMs: 600,
  presses: [] as string[],
  set(status: PhoneStatus): void {
    harnessPhone.status = status
    for (const listener of phoneListeners) listener(status)
  },
  show(name: PhoneStateName): void {
    harnessPhone.set(PHONE_STATES[name])
  },
  async press(name: string, then: PhoneStatus, first?: PhoneStatus): Promise<void> {
    harnessPhone.presses.push(name)
    if (first) harnessPhone.set(first)
    await new Promise((r) => setTimeout(r, harnessPhone.stepMs))
    harnessPhone.set(then)
  }
}

const GB = 1024 ** 3
const MB = 1024 ** 2
/** Sizes of the kind a person would have. The working files whole, and 40 MB of them used just now. */
const harnessSizes = (): AppFilesSizes => ({
  working: { bytes: 1.2 * GB, free: 1.2 * GB - 40 * MB },
  kept: {
    downloads: { bytes: 4.8 * GB, folder: '/harness/3dit/downloads' },
    split: { bytes: 310 * MB, folder: '/harness/3dit/stems' },
    recordings: { bytes: 0, folder: null },
    pictures: { bytes: 96 * MB, folder: null }
  }
})

/*
 * The files 3dit made, stubbed: made-up sizes, and a Clear that takes what is free.
 * No file is touched. A driving script (the census's files recipes) sets the
 * sizes, or has Clear refused, and reads how often it was asked.
 */
export const harnessFiles = {
  sizes: harnessSizes(),
  /** What a Clear is refused for, or null. */
  busy: null as 'export' | 'preview' | null,
  clears: 0,
  reset(): void {
    harnessFiles.sizes = harnessSizes()
    harnessFiles.busy = null
    harnessFiles.clears = 0
  },
  clear(): ClearAnswer {
    harnessFiles.clears++
    if (harnessFiles.busy !== null) return { kind: 'busy', with: harnessFiles.busy }
    const { bytes, free } = harnessFiles.sizes.working
    harnessFiles.sizes = { ...harnessFiles.sizes, working: { bytes: bytes - free, free: 0 } }
    return { kind: 'cleared', freed: free, sizes: harnessFiles.sizes }
  }
}

/** How many frames each clip has baked, for the harness to read back. */
const titleFrames = new Map<string, number>()
/** Byte sizes of the caption pictures baked, and the concat list naming them. */
const captionFrames: number[] = []
const captionList = { text: '' }

/** `harnessTranscribe`'s job: see there. */
async function harnessTranscribeFile(request: { assetId: string; path: string; initialPrompt?: string }): Promise<Transcript> {
  harnessTranscribe.asked.push({ assetId: request.assetId, path: request.path, ...(request.initialPrompt ? { initialPrompt: request.initialPrompt } : {}) })
  const status = harnessHelper.status
  if (!helperCan(status, SIDECAR_METHODS.transcribe)) throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
  const model = speechModelName(harnessSettings[SPEECH_MODEL_SETTING])
  if (!harnessHelper.speechOnDisk[model]) throw new Error(SPEECH_MODEL_NOT_DOWNLOADED)
  transcribeCancels.delete(request.assetId)
  const tell = (progress: number | null): void => {
    for (const listener of transcribeListeners) listener({ assetId: request.assetId, progress })
  }
  for (let step = 0; step < 4; step++) {
    tell(step / 4)
    await new Promise((r) => setTimeout(r, harnessTranscribe.stepMs))
    while (harnessTranscribe.hold && !transcribeCancels.has(request.assetId)) await new Promise((r) => setTimeout(r, harnessTranscribe.stepMs))
    if (transcribeCancels.has(request.assetId)) {
      transcribeCancels.delete(request.assetId)
      throw new Error('Cancelled')
    }
    if (harnessTranscribe.fail && step === 1) {
      harnessTranscribe.fail = false
      throw new Error('harness: the speech model stopped')
    }
  }
  return { ...parseJson3(harnessJson3(), request.assetId, 'youtube-asr', 'en'), model: 'harness speech model' }
}

/**
 * "Transcribe with Whisper" for a LINK (the clip maker's lane 2, piece 3),
 * STUBBED as main's `ingest:listen` behaves, with nothing downloaded and no
 * helper: refused as main refuses it (the helper unable to transcribe, the
 * chosen speech model not on disk, another link's press running), then the
 * two stages broadcast as main's are — the sound, then the words — and the
 * harness talk's twelve made-up rows as the link's words, keyed and named as
 * main's are (`url:<linkKey>`, the speech model's own name, never
 * `youtube-…`). `hold` keeps it at its stage (`holdAt`) until it is cancelled
 * or `hold` goes false; `fail` makes the next one fail at its words (then goes
 * false). `asked` records each ask; `removed` counts the sound files main
 * would have removed (one per ask that reached the sound, however it ended).
 */
export const harnessListen = {
  stepMs: 30,
  hold: false,
  holdAt: 'sound' as ListenStage,
  fail: false,
  asked: [] as { url: string; initialPrompt?: string }[],
  removed: 0
}
const listenListeners = new Set<(update: ListenProgress) => void>()
const listenCancels = new Set<string>()
let listenRunning: string | null = null

async function harnessIngestListen(request: { url: string; initialPrompt?: string }): Promise<Transcript> {
  const { link, initialPrompt } = listenRequest(request)
  harnessListen.asked.push({ url: link.url, ...(initialPrompt ? { initialPrompt } : {}) })
  const linkKey = linkCacheKey(link)
  if (listenRunning !== null && listenRunning !== linkKey) throw new Error(LISTEN_BUSY)
  // The gate, before anything is "downloaded".
  const status = harnessHelper.status
  if (!helperCan(status, SIDECAR_METHODS.transcribe)) throw new Error(helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
  const model = speechModelName(harnessSettings[SPEECH_MODEL_SETTING])
  if (!harnessHelper.speechOnDisk[model]) throw new Error(SPEECH_MODEL_NOT_DOWNLOADED)
  listenRunning = linkKey
  listenCancels.delete(linkKey)
  const tell = (stage: ListenStage, progress: number | null): void => {
    for (const listener of listenListeners) listener({ linkKey, stage, progress })
  }
  try {
    for (const stage of ['sound', 'words'] as const) {
      for (let step = 0; step < 4; step++) {
        tell(stage, step / 4)
        await new Promise((r) => setTimeout(r, harnessListen.stepMs))
        while (harnessListen.hold && harnessListen.holdAt === stage && !listenCancels.has(linkKey)) {
          await new Promise((r) => setTimeout(r, harnessListen.stepMs))
        }
        if (listenCancels.has(linkKey)) throw new Error('Cancelled')
        if (harnessListen.fail && stage === 'words' && step === 1) {
          harnessListen.fail = false
          throw new Error('harness: the speech model stopped')
        }
      }
    }
    return { ...parseJson3(harnessJson3(), `url:${linkKey}`, 'youtube-asr', 'en'), model: 'harness speech model' }
  } finally {
    // Main removes the sound however the press ends.
    harnessListen.removed++
    listenCancels.delete(linkKey)
    if (listenRunning === linkKey) listenRunning = null
  }
}

export function installHarnessBridge(): void {
  let sampleCount = 0

  /** The stand-in's dropped folders, by name in lower case: the same files for the same folder. */
  const droppedFolders = new Map<string, string[]>()
  const bridge = {
    getPathForFile: () => '',

    probe: async (paths: string[], fps: number) => ({
      assets: paths.map((p, i) => {
        // A song the Music chip chose: a sound file of its own length, or (unreadable) one with no sound in it.
        const song = soundFiles.get(p)
        if (song) return { ...asset(p, song.name, fps, 'audio'), durationFrames: Math.round(song.seconds * fps), hasAudio: song.sound }
        const probed = asset(p, talkFiles.has(p) ? 'talk recording.webm' : videoFiles.has(p) ? `clip ${i + 1}.webm` : `sample ${i + 1}`, fps,
          videoFiles.has(p) ? 'video' : 'image')
        // The talk's recording is a talk: it has sound to transcribe (the URL tile's Choose refuses a silent video).
        return talkFiles.has(p) ? { ...probed, hasAudio: true } : probed
      }),
      failed: []
    }),

    /** Stands in for the file dialog: makes pictures rather than opening any. */
    pickMedia: async (options?: { one?: boolean; sound?: boolean }) => {
      // Best clips' Music: one sound file, the harness song.
      if (options?.one && options.sound) return [songFile()]
      // The URL tile's Choose: one video, the talk's recording.
      if (options?.one) return [await talkFile()]
      const files: string[] = []
      for (let i = 0; i < 3; i++) files.push(await samplePhoto(sampleCount++))
      // One real recorded clip alongside the stills, so anything that only
      // applies to moving pictures — speed, seeking, playback rate — can
      // actually be tried here.
      files.push(await sampleVideo())
      return files
    },

    /**
     * Stands in for main's reading of a drop (main/dropFolder.ts): a path
     * like '/harness/Day 1' — starting with '/', its last segment with no
     * dot — is a dropped FOLDER of that name holding three pictures, made the
     * first time that name (any case) is dropped and the SAME three every
     * time after, as a folder on a disk would be: dropping it again shows the
     * store adding nothing twice. Anything else (a blob URL from pickMedia,
     * '/x/a.jpg') is a loose file. The page has no disk, so the session drops
     * a folder by calling the store's `importDropped` with such a path.
     * Two names stand for what a disk can refuse: '/harness/Locked' is a
     * folder that cannot be opened, '/harness/Huge' one so big the bound is
     * reached before any media (main's `unreadable` and `capped` with none).
     */
    listDropped: async (paths: string[]) => {
      const loose: string[] = []
      const folders: { name: string; files: string[]; capped: boolean; unreadable?: boolean }[] = []
      for (const path of paths) {
        const last = path.split('/').filter(Boolean).pop() ?? ''
        if (!path.startsWith('/') || last === '' || last.includes('.')) {
          loose.push(path)
          continue
        }
        const key = last.toLowerCase()
        if (key === 'locked') {
          folders.push({ name: last, files: [], capped: false, unreadable: true })
          continue
        }
        if (key === 'huge') {
          folders.push({ name: last, files: [], capped: true })
          continue
        }
        let files = droppedFolders.get(key)
        if (!files) {
          files = []
          for (let i = 0; i < 3; i++) files.push(await samplePhoto(sampleCount++))
          droppedFolders.set(key, files)
        }
        folders.push({ name: last, files: [...files], capped: false })
      }
      return { loose, folders }
    },

    pickLut: async () => {
      const look = LOOKS[2]
      return blobUrl(cubeFor(look, 9), 'text/plain')
    },

    builtInLooks: async () =>
      LOOKS.map((look) => ({
        id: look.id,
        name: look.name,
        description: look.description,
        file: blobUrl(cubeFor(look, 9), 'text/plain')
      })),

    // Marked as main's 'assets:place' marks everything it places: the app brought it (docs/BETA.md R2 item 2).
    placeAsset: async (file: string, fps: number) => ({
      ...asset(file, file.split('/').pop() ?? 'placed', fps, videoFiles.has(file) ? 'video' : 'image'),
      library: true as const
    }),

    writeTitleImage: async (_clipId: string, bytes: ArrayBuffer) =>
      // Straight back out as a URL the preview can load, so text really draws.
      measured(blobUrl(bytes, 'image/png')),

    /*
     * Baked animation frames, counted rather than written.
     *
     * There is no disk here, but how MANY frames a clip bakes is the part of
     * the export path a browser can genuinely check — it is decided entirely by
     * the animation and the clip, and getting it wrong means either a frozen
     * caption or a folder full of identical pictures.
     */
    writeTitleFrame: async (clipId: string, frame: number) => {
      titleFrames.set(clipId, Math.max(titleFrames.get(clipId) ?? 0, frame + 1))
      return `harness://${clipId}.seq/%05d.png`
    },
    clearTitleFrames: async (clipId: string) => {
      titleFrames.delete(clipId)
    },
    // The eval pulls a run's footage frames in node and serves them; the app itself needs ffmpeg for this.
    momentFrames: unsupported("A moment's footage frames"),

    /*
     * Baked captions, counted and kept rather than written.
     *
     * There is no disk here, but HOW MANY distinct pictures a timeline bakes is
     * the number the whole optimisation turns on — it is decided entirely by the
     * caption timings and the animation, and a regression that quietly baked one
     * picture per frame would look identical in every other respect.
     */
    writeCaptionFrame: async (_exportId: string, index: number, bytes: ArrayBuffer) => {
      captionFrames.push(bytes.byteLength)
      return `harness://captions/${String(index).padStart(5, '0')}.png`
    },
    writeCaptionList: async (_exportId: string, text: string) => {
      captionList.text = text
      return 'harness://captions/captions.txt'
    },
    clearCaptionFrames: async (_exportId: string) => {
      captionFrames.length = 0
      captionList.text = ''
    },

    renderText: unsupported('Text rasterising'),
    /*
     * Main's own drawing (titles.ts renderSolid), painted by the browser and
     * not by sharp: a rectangle of this file's own showed a mixed card flat.
     * A glow is main's in its colours and its shape, without the grain that
     * main paints into it (cardPixels.ts): its rings are this page's alone.
     * A shape is cut out by main's own painter (cardShape.ts), so it is one.
     * The exact size is this canvas's; that main's file is that size too is
     * tests/cardPicture.test.ts's.
     */
    renderSolid: async (options: { width: number; height: number; color: string; opacity: number; gradient?: CardGradient; shape?: CardShape }) => {
      const { color, opacity, width, height, gradient } = options
      const shape = cardShape(options.shape)
      const card = shape ? shapeBox(shape, width, height) : { width, height }
      const image = new Image()
      const loaded = new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('The colour card could not be drawn'))
      })
      image.src = `data:image/svg+xml,${encodeURIComponent(buildSolidSvg(color, opacity, card.width, card.height, gradient))}`
      await loaded
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0, card.width, card.height)
      if (shape) {
        const { pixels, row } = shapePainter(shape, ctx.getImageData(0, 0, card.width, card.height).data, width, height)
        for (let y = 0; y < height; y++) row(y)
        ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
      }
      const url = canvas.toDataURL('image/png')
      made.set(url, { width: options.width, height: options.height })
      return url
    },

    titleSlots: async () => [],
    renderTitle: unsupported('Title templates'),

    assetCatalog: async () => ({
      catalog: { version: 1, generatedAt: '', entries: [] },
      root: '',
      exists: false
    }),
    assetFileUrl: async (relative: string) => relative,
    // The app's own faces are in the repository, which this page is served from (census.ts `ownCatalog`); the library's are nowhere.
    assetFontData: async (file: string) => (file.includes('/assets/fonts/') ? (await fetch(file)).arrayBuffer() : unsupported('Font loading')()),
    transitionLibrary: async () => [],

    /*
     * Asset packs, SIMULATED — and the one place this file fakes a result on
     * purpose.
     *
     * A download is real work elsewhere, so by the rule above this should
     * refuse. But the thing worth looking at here is not the download: it is
     * the button's state machine — bar, indeterminate stage, cancel, installed,
     * remove, try again — and every one of those is renderer logic. Refusing
     * would leave a panel of four greyed buttons with nothing to click, which
     * checks nothing at all.
     *
     * So the bytes are imaginary and the catalog stays empty, which it does in
     * every other harness state too. Nothing here says anything about whether a
     * real pack unpacks; `tests/assetPacks.test.ts` is what covers that.
     */
    assetPacks: async () => harnessPacks.map((pack) => ({ ...pack })),
    installAssetPack: async (id: string) => {
      // As main refuses one (src/main/assets/packs.ts): a held pack, before anything is fetched.
      if (HELD_PACK_IDS.has(id)) throw new Error(PACK_HELD)
      const pack = harnessPacks.find((p) => p.id === id)
      if (!pack) throw new Error(`There is no pack called ${id}`)
      if (pack.state.kind === 'held') throw new Error(PACK_HELD)
      packCancels.delete(id)

      for (let step = 0; step <= 10; step++) {
        await new Promise((resolve) => setTimeout(resolve, 120))
        if (packCancels.has(id)) {
          packCancels.delete(id)
          throw new Error('Cancelled')
        }
        emitPackProgress(id, step / 10, `fetching ${pack.name}`)
      }
      // The two stages with no total, which is what the striped bar is for.
      emitPackProgress(id, null, 'checking what arrived')
      await new Promise((resolve) => setTimeout(resolve, 250))
      emitPackProgress(id, null, 'unpacking')
      await new Promise((resolve) => setTimeout(resolve, 250))

      pack.state = { kind: 'installed', version: pack.version }
      return { ...pack }
    },
    cancelAssetPack: async (id: string) => {
      packCancels.add(id)
    },
    removeAssetPack: async (id: string) => {
      const pack = harnessPacks.find((p) => p.id === id)
      // A held pack removed is held again, as main lists it: it cannot be got back.
      if (pack) pack.state = HELD_PACK_IDS.has(id) ? { kind: 'held' } : { kind: 'available' }
      return harnessPacks.map((entry) => ({ ...entry }))
    },
    onPackProgress: (cb: (update: { id: string; progress: number | null; message: string }) => void) => {
      packListeners.add(cb)
      return () => packListeners.delete(cb)
    },

    analyseBeats: async (_path: string, range?: { startMs?: number; endMs?: number }) => {
      while (harnessBeats.does === 'wait') await new Promise((r) => setTimeout(r, 30))
      if (harnessBeats.does === 'fail') throw new Error('harness: the beats could not be read')
      const found = fakeBeats((range?.endMs ?? 30_000) - (range?.startMs ?? 0))
      if (harnessBeats.does === 'none') return { ...found, beats: [] }
      if (harnessBeats.song === 'plain') return found
      const steady = harnessBeats.song === 'hits'
      return { ...found, ...fakeHits(found.durationMs as number), beatIs: steady ? 'steady' : 'none', sure: steady ? 1 : 0.1 }
    },

    /*
     * Peaks are INTERLEAVED min/max pairs — two numbers per bucket, the
     * trough and the crest. This returned one number per bucket, which is a
     * different array with the same field name: anything reading it as pairs
     * read half the file at twice the rate, with every trough taken from the
     * next bucket's crest. The trimmer never noticed because it draws
     * `max - min` and any two numbers make a bar.
     *
     * It also has a shape now. A flat band proves a waveform is drawn; it
     * cannot show whether the right PART of the file was drawn, which is the
     * only hard question a clip waveform asks.
     */
    peaks: async (path: string, buckets = 400) => {
      const values: number[] = []
      for (let i = 0; i < buckets; i++) {
        const t = i / buckets
        // A four-bar loop with a kick on the beat, so a trimmed clip's
        // waveform can be checked against where it was trimmed from.
        const beat = Math.pow(Math.max(0, Math.sin(t * Math.PI * 64)), 6)
        const swell = 0.25 + 0.55 * Math.sin(t * Math.PI)
        const amp = Math.min(1, swell * (0.35 + beat) + 0.04)
        values.push(-amp * 0.9, amp)
      }
      return { values, buckets, durationMs: fakeDurationMs(path) }
    },
    // Nobody speaks in a made-up file.
    levels: async () => new Uint8Array(),
    cancelLevels: async () => undefined,
    // A made-up video is one take, unless it is told otherwise (harnessVideoCuts).
    findVideoCuts: harnessLookThrough,
    cancelVideoCuts: async (id: string) => void looksStopped.add(id),
    onVideoCutsProgress: (cb: (update: VideoCutsProgress) => void) => {
      lookListeners.add(cb)
      return () => lookListeners.delete(cb)
    },

    bakeParallax: unsupported('Depth baking'),
    cancelParallax: async () => undefined,
    onParallaxProgress: () => () => undefined,

    // No sidecar here: the gate lets every photo through, as it does in the app
    // when the sidecar cannot measure. Keys by path, so a look is asked once.
    measurePhotos: async (paths: string[]) => ({
      measures: [],
      keys: Object.fromEntries(paths.map((p) => [p, `harness:${p}`])),
      unavailable: 'the harness has no sidecar'
    }),
    fileKeys: async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `harness:${p}`])),

    splitStems: async (path: string) => ({
      instrumental: path,
      voice: path,
      backend: 'harness',
      quality: 'emphasised' as const
    }),

    /*
     * Downloads cannot happen here, but the PANEL must still be clickable —
     * it is renderer logic, which is exactly what the harness exists to check.
     * So status answers honestly and the two actions refuse by name.
     */
    ingestStatus: async () => ({ ready: false, tool: null, reason: 'harness: no yt-dlp' }),
    // Recorded, never run: Clip it's job and its argv are what a check reads (CLIPS.md §3b.8).
    startIngest: async (request: IngestRequest, clip?: LinkClip | null) => harnessStartIngest(request, clip),
    collectIngest: unsupported('Downloading'),
    // Deterministic stand-ins for a link's details and caption track, so the
    // URL tile's transcript rows can be clicked through (CLIPS.md §3b.8).
    ingestMeta: async (url: string) => harnessMeta(url),
    ingestCaptions: async (url: string, language: string) => harnessCaptions(url, language),
    ingestCaptionTrack: async (linkKey: string, key: string) => harnessCaptionTrack(linkKey, key),
    // "Transcribe with Whisper" for a link, stubbed (see `harnessListen`): nothing is downloaded here.
    ingestListen: (request: { url: string; initialPrompt?: string }) => harnessIngestListen(request),
    cancelListen: async (url: string) => {
      const link = parseLink(url)
      if (link) listenCancels.add(linkCacheKey(link))
    },
    onListenProgress: (cb: (update: ListenProgress) => void) => {
      listenListeners.add(cb)
      return () => listenListeners.delete(cb)
    },

    // The reframe's job, stubbed (see `harnessReframe`): §4.9's shots and faces, broadcast like the app's.
    analyseSubjects: async (request: ReframeAnalyseRequest) => harnessAnalyse(request),
    collectSubjects: async (jobId: string) => harnessCollectSubjects(jobId),
    faceModel: (request?: FaceModelRequest) => harnessFaceModel(request),
    onFaceModelProgress: (cb: (update: FaceModelProgress) => void) => {
      faceModelListeners.add(cb)
      return () => faceModelListeners.delete(cb)
    },

    voiceStatus: async () => [
      { id: 'kokoro' as const, label: 'Kokoro (on this machine)', kind: 'local' as const, ready: false, reason: 'harness: no sidecar' },
      { id: 'hosted' as const, label: 'Hosted API', kind: 'hosted' as const, ready: false, reason: 'harness: no network' }
    ],
    voiceOptions: async () => [],
    speak: unsupported('Speech'),

    /*
     * The director, without a model.
     *
     * Status is honest — no server here — and settings round-trip in memory
     * so the panel's picker and key field can be exercised. `directorComplete`
     * is the one call that genuinely needs a model; the store falls back to
     * the deterministic baseline plan when it fails, which is the path worth
     * being able to click through in a browser.
     */
    directorStatus: async () => [
      { id: 'ollama' as const, label: 'Ollama (on this machine)', kind: 'local' as const, ready: false, reason: 'harness: no model server', models: [] },
      { id: 'openai' as const, label: 'Local server (LM Studio, llama.cpp)', kind: 'local' as const, ready: false, reason: 'harness: no model server' }
    ],
    directorModels: async () => [],
    directorSettings: async () => publicConfig(harnessDirector),
    setDirectorSettings: async (patch: {
      provider?: 'auto' | 'ollama' | 'openai'
      side?: ServerSide
      ollama?: Partial<{ baseUrl: string; model: string }>
      openai?: Partial<{ baseUrl: string; apiKey: string; model: string }>
    }) => {
      const current = patch.side ? onSide(harnessDirector, patch.side) : harnessDirector
      const openai = { ...current.openai, ...(patch.openai ?? {}) }
      if (patch.openai?.apiKey !== undefined) openai.keyOrigin = keyOriginOf(openai.baseUrl)
      const other = keptAside(current, openai.baseUrl)
      harnessDirector = {
        provider: patch.side ? 'openai' : (patch.provider ?? current.provider),
        ollama: { ...current.ollama, ...(patch.ollama ?? {}) },
        openai,
        ...(other ? { other } : {})
      }
      return publicConfig(harnessDirector)
    },
    directorComplete: unsupported('Directing with a model'),

    transcribe: (request: { assetId: string; path: string; initialPrompt?: string }) => harnessTranscribeFile(request),
    cancelTranscribe: async (assetId: string) => {
      transcribeCancels.add(assetId)
    },
    // The AI helper, stubbed (see `harnessHelper`): the page's own failed helper until a check moves it.
    sidecarStatus: async () => harnessHelper.status,
    installHelper: async (options?: unknown) => harnessInstallHelper(options ?? {}),
    removeHelper: (options: unknown) => harnessRemoveHelper(options),
    checkHelperAgain: () => harnessCheckHelperAgain(),
    helperModelsBytes: () => harnessModelsBytes(),
    speechModel: (request?: unknown) => harnessSpeechModel(request ?? {}),
    cancelSpeechModel: async () => {
      if (speechFetch.running !== null) speechFetch.cancelled = true
    },
    onSpeechModelProgress: (cb: (update: SpeechModelProgress) => void) => {
      speechListeners.add(cb)
      return () => speechListeners.delete(cb)
    },
    // The subject finder, stubbed (see `harnessSubject`).
    subjectModel: (request?: unknown) => harnessSubjectModel(request ?? {}),
    cancelSubjectModel: async () => {
      if (subjectFetch.done) subjectFetch.cancelled = true
    },
    onSubjectModelProgress: (cb: (update: SubjectModelProgress) => void) => {
      subjectListeners.add(cb)
      return () => subjectListeners.delete(cb)
    },
    // Split vocals and music, stubbed (see `harnessSplit`).
    splitModel: (request?: unknown) => harnessSplitModel(request ?? {}),
    splitVocals: (request: SplitRunRequest) => harnessSplitVocals(request),
    cancelSplit: async (request: unknown) => harnessCancelSplit(request),
    onSplitProgress: (cb: (update: SplitProgress) => void) => {
      splitListeners.add(cb)
      return () => splitListeners.delete(cb)
    },
    // Printed dots, stubbed (cutoutsStub.ts).
    findCutouts: (request: unknown) =>
      harnessFindCutouts(request, () => (harnessHelper.status.state !== 'ready' ? 'helper' : harnessSubject.onDisk ? 'here' : 'finder')),
    // And of a video, whose person the person finder finds (see `harnessPeople`).
    findFilms: (request: unknown) =>
      harnessFindFilms(request, () => (harnessHelper.status.state !== 'ready' ? 'helper' : harnessPeople.onDisk ? 'here' : 'finder')),
    peopleModel: harnessPeopleModel,
    cancelPeopleModel: async () => {
      if (peopleFetch.done) peopleFetch.cancelled = true
    },
    onPeopleModelProgress: (cb: (update: PeopleModelProgress) => void) => {
      peopleListeners.add(cb)
      return () => peopleListeners.delete(cb)
    },
    printCutouts: harnessPrintCutouts,
    cancelCutouts: async (request: unknown) => harnessCancelCutouts(request),
    onCutoutProgress: onHarnessCutouts,
    onTranscribeProgress: (cb: (update: { assetId: string; progress: number | null; message?: string }) => void) => {
      transcribeListeners.add(cb)
      return () => transcribeListeners.delete(cb)
    },
    onSidecarStatus: (cb: (status: SidecarStatus) => void) => {
      sidecarListeners.add(cb)
      return () => sidecarListeners.delete(cb)
    },

    startRender: unsupported('Exporting'),
    // Only the software H.264 the plan falls back to anyway.
    encoders: async () => [{ id: 'libx264' as const, ok: true }],
    // One X for every job, as in the app: here a stubbed reframe job or the AI helper's job can be cancelled.
    cancelRender: async (id: string) => {
      if (cancelHelperJob(id)) return
      const entry = harnessReframe.jobs.find((e) => e.job.id === id)
      if (!entry || entry.job.status === 'done' || entry.job.status === 'failed') return
      patchJob(id, { status: 'cancelled', finishedAt: Date.now(), speed: null })
    },
    listJobs: async () => harnessJobs(),
    clearFinished: async () => {
      harnessReframe.jobs = harnessReframe.jobs.filter((e) => e.job.status === 'queued' || e.job.status === 'running')
      harnessHelper.jobs = harnessHelper.jobs.filter((job) => job.status === 'queued' || job.status === 'running')
      broadcastJobs()
    },
    graphicsSelfTest: async () => ({
      ok: false,
      transparentFraction: 0,
      opaqueFraction: 0,
      bytes: 0,
      message: 'harness: no frame server'
    }),

    chooseExportPath: async () => null,
    saveProject: async () => null,
    openProject: async () => null,
    // Nothing is missing here — no file the harness made can move — so a relink finds nothing to repoint.
    relinkAssets: async () => ({}),
    revealPath: async () => undefined,
    // The files 3dit made (`harnessFiles`).
    measureFiles: async () => harnessFiles.sizes,
    clearFiles: async () => harnessFiles.clear(),
    // Kept, so a stubbed reframe job reaches the store as main's broadcast would.
    onJobsChanged: (cb: (jobs: Job[]) => void) => {
      jobListeners.add(cb)
      return () => jobListeners.delete(cb)
    },

    /*
     * Settings, held in memory for the session.
     *
     * Not faked as refusals like the render calls are: the app READS these
     * during startup, so a throw here takes the whole window down — which is
     * exactly what it did when they were missing and the App rendered into the
     * error boundary instead. Nothing is written to disk, which is the honest
     * limit; presets made here last as long as the page does.
     */
    getSettings: async () => ({ ...harnessSettings }),
    setSetting: async (key: string, value: unknown) => {
      // As main's settings:set: the speech model choice is one of the three names, or refused.
      if (key === SPEECH_MODEL_SETTING && !isSpeechModelName(value)) throw new Error(`There is no speech model ${JSON.stringify(value)}`)
      harnessSettings[key] = value
      return { ...harnessSettings }
    },

    // A look's file, in memory (`harnessLookFile`).
    exportLook: harnessExportLook,
    importLook: harnessImportLook,

    /*
     * Autosave and recovery: inert, by design.
     *
     * There is no main process to write a file or build a menu, and these are
     * all fire-and-forget from the renderer's side — so doing nothing is the
     * truthful answer rather than a refusal the caller would have to handle.
     * The menu's commands and full screen are kept (see `menuListeners`), so a
     * script can play the part of the main process.
     */
    // Help > Report a Problem (`harnessReport`): main's answers, stood in; nothing is sent anywhere.
    reportPreview: async () => ({ version: '0.1.0-beta.1', system: 'macOS 15.5, Apple silicon', lines: [...harnessReport.lines], cut: harnessReport.cut }),
    sendReport: async (input: unknown) => {
      harnessReport.sent.push(input)
      if (harnessReport.failSend) throw new Error(REPORT_NOT_SENT)
      return { ok: true as const }
    },
    copyReport: async (input: unknown) => {
      harnessReport.copied.push(input)
    },
    // The contact card's Copy (`harnessContact`): the button alone answers here.
    copyContact: async () => {
      if (harnessContact.fail) throw new Error('harness: no clipboard')
    },
    // The Notepad (`harnessPad`). Monday first, so the page looks the same on every computer.
    readPad: async (): Promise<PadAnswer> => ({ pad: harnessPad.problem === 'unread' ? emptyPad() : harnessPad.pad, problem: harnessPad.problem, firstDay: 1 }),
    putPad: async (sent: unknown) => {
      const change = changeFrom(sent)
      if (!change) throw new Error('not a change to the Notepad')
      if (harnessPad.problem === 'unread') return 'unread' as const
      harnessPad.puts.push(change)
      harnessPad.pad = withChange(harnessPad.pad, change)
      return harnessPad.problem === 'disk' ? ('disk' as const) : null
    },
    // The phone (`harnessPhone`).
    phoneStatus: async () => harnessPhone.status,
    onPhoneChanged: (cb: (status: PhoneStatus) => void) => {
      phoneListeners.add(cb)
      return () => phoneListeners.delete(cb)
    },
    phoneConnect: async (pasted: string) => harnessPhone.press('connect', PHONE_STATES[/\d+:\S+/.test(pasted) ? 'digits' : 'not-a-key'], PHONE_STATES.checking),
    phoneDigits: async () => harnessPhone.press('digits', { ...PHONE_STATES.digits, digits: '135790' }),
    phoneCancel: async () => harnessPhone.press('cancel', PHONE_STATES.off),
    phoneStay: async (on: boolean) => {
      harnessPhone.presses.push('stay')
      if (harnessPhone.status.is === 'on') harnessPhone.set({ ...harnessPhone.status, stay: { on, held: on ? 'yes' : 'no' } })
    },
    phoneDisconnect: async () => harnessPhone.press('disconnect', PHONE_STATES.off),
    // The update notice (`harnessUpdate`): main's answers, stood in; nothing is asked of the network. Main never sends a notice here.
    updateState: async () => ({ version: harnessUpdate.version, notice: harnessUpdate.notice }),
    setUpdateNotice: async (on: boolean) => {
      harnessUpdate.notice = on
      return on
    },
    checkUpdate: async (): Promise<UpdateCheck> => {
      harnessUpdate.checks++
      if (harnessUpdate.failCheck) throw new Error(UPDATE_NOT_CHECKED)
      return harnessUpdate.answer
    },
    updateLater: async () => {
      harnessUpdate.laters++
    },
    onUpdateAvailable: () => () => undefined,
    autosaveProject: async () => null,
    recoveries: async () => [],
    recoverProject: async () => null,
    clearAutosave: async () => undefined,
    // The harness saves nothing: a project with changes is replaced as if Don't Save were pressed.
    askSave: async () => 'discard' as const,
    reportMenuState: () => undefined,
    rememberRecent: () => undefined,
    reportSaved: () => undefined,
    onMenuCommand: (cb: (command: string) => void) => {
      menuListeners.add(cb)
      return () => menuListeners.delete(cb)
    },
    onMenuOpen: () => () => undefined,
    onFullScreen: (cb: (on: boolean) => void) => {
      fullScreenListeners.add(cb)
      return () => fullScreenListeners.delete(cb)
    },
    // What the main process does: leave, then tell the window it has left.
    exitFullScreen: () => {
      if (fullScreenListeners.size > 0) sendFullScreen(false)
    },

    // The browser can open a microphone; only the main process can turn a
    // recording into a WAV, so saving a take is refused with a reason.
    microphonePermission: async () => true,
    saveVoiceOver: unsupported('Saving a voice-over')
  }

  window.forge = bridge as unknown as Window['forge']
  // The main process's half of the menu and of full screen, for a driving script.
  ;(window as unknown as { forgeMenu: (command: string) => void }).forgeMenu = sendMenuCommand
  ;(window as unknown as { forgeFullScreen: (on: boolean) => void }).forgeFullScreen = sendFullScreen
  // Readable from a driving script, which cannot see a module-scoped Map.
  ;(window as unknown as { forgeTitleFrames: Map<string, number> }).forgeTitleFrames = titleFrames
  ;(
    window as unknown as { forgeCaptionBake: { frames: number[]; list: { text: string } } }
  ).forgeCaptionBake = { frames: captionFrames, list: captionList }
  // The downloads asked for, with their argv (`harnessStartIngest`).
  ;(window as unknown as { forgeIngestLog: HarnessIngest[] }).forgeIngestLog = harnessIngests
  // The reframe stub's switches and its record (`harnessReframe`), for a driving script.
  ;(window as unknown as { forgeReframe: typeof harnessReframe }).forgeReframe = harnessReframe
  // The AI helper stub's switches and its record (`harnessHelper`): set(state), reset(), presses.
  ;(window as unknown as { __forgeHelperStub: typeof harnessHelper }).__forgeHelperStub = harnessHelper
  ;(window as unknown as { __forgeSubjectStub: typeof harnessSubject }).__forgeSubjectStub = harnessSubject
  ;(window as unknown as { __forgePeopleStub: typeof harnessPeople }).__forgePeopleStub = harnessPeople
  ;(window as unknown as { __forgeVideoCutsStub: typeof harnessVideoCuts }).__forgeVideoCutsStub = harnessVideoCuts
  ;(window as unknown as { __forgeSplitStub: typeof harnessSplit }).__forgeSplitStub = harnessSplit
  ;(window as unknown as { __forgeCutoutStub: typeof harnessCutouts }).__forgeCutoutStub = harnessCutouts
  // The look file in memory (`harnessLookFile`): put(text) a file to import, read the last export's text and name.
  ;(window as unknown as { __forgeLookFile: typeof harnessLookFile }).__forgeLookFile = harnessLookFile
  // The report card's stub (`harnessReport`): its preview, Send's failure switch, what was sent and copied.
  ;(window as unknown as { __forgeReportStub: typeof harnessReport }).__forgeReportStub = harnessReport
  // The Notepad's stub (`harnessPad`): what is in it, what its file answers, what was put.
  ;(window as unknown as { __forgePadStub: typeof harnessPad }).__forgePadStub = harnessPad
  // The update notice's stub (`harnessUpdate`): Check now's answer and failure switch, how many checks and Laters.
  ;(window as unknown as { __forgeUpdateStub: typeof harnessUpdate }).__forgeUpdateStub = harnessUpdate
  // The phone's stub (`harnessPhone`): show('<a name in phoneStates.ts>'), set(status), the presses main was given.
  ;(window as unknown as { __forgePhoneStub: typeof harnessPhone }).__forgePhoneStub = harnessPhone
  // The files 3dit made (`harnessFiles`): their sizes, what a Clear is refused for, how many Clears.
  ;(window as unknown as { __forgeFilesStub: typeof harnessFiles }).__forgeFilesStub = harnessFiles
}
