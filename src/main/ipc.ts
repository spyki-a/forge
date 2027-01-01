import { BrowserWindow, clipboard, dialog, ipcMain, shell, app, systemPreferences } from 'electron'
import { access, mkdir, open, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { Job } from '@shared/types'
import { APP_NAME } from '@shared/appName'
import type { MediaAsset, ParallaxBake, Project } from '@shared/timeline'
import { ALL_EXTENSIONS, AUDIO_EXT, VIDEO_EXT } from '@shared/media'
import { deserializeProject, serializeProject, type DecisionRecord } from '@shared/project'
import {
  autosaveName,
  worthRecovering,
  type AutosaveRecord
} from '@shared/project/recovery'
import { matchByName } from '@shared/project/relink'
import { nameAfterSave } from '@shared/project/newProject'
import { countFlatDepth } from '@shared/project/flatDepth'
import { isLocalAbsolutePath, NOT_A_LOCAL_FILE } from '@shared/localPath'
import { PLAIN_EXPORT_NAME_IN_USE, SOMETHING_WENT_WRONG } from '@shared/errorText'
import { SAVE_QUESTION, leaveAnswer, type LeaveAnswer } from '@shared/leaveWords'
import { safeTakeBase, voiceOverArgs } from '@shared/render/voiceover'
import {
  LOOK_CHANNELS,
  LOOK_EXPORT_FAILED,
  LOOK_EXTENSION,
  LOOK_FILE_MAX_BYTES,
  LOOK_NOT_A_LOOK,
  LOOK_TOO_LARGE,
  LOOK_UNREADABLE,
  lookFileBase,
  lookSizeRefusal,
  parseLook,
  readLookText,
  serializeLook,
  type LookRead
} from '@shared/look'
import { execFile } from 'node:child_process'
import { release } from 'node:os'
import { lastLogLines } from './log'
import { copyReport, reportPreview, sendReport, type ReportDeps } from './report'
import { CONTACT_ADDRESS, CONTACT_COPY } from '@shared/contact'
import { REPORT_CHANNELS, systemLabel } from '@shared/report'
import { PAD_CHANNELS, emptyPad, type PadAnswer } from '@shared/notepad'
import type { Notepad } from './notepad'
import { PHONE_CANCEL, PHONE_CONNECT, PHONE_DIGITS, PHONE_DISCONNECT, PHONE_STATUS, PHONE_STAY, type PhoneStatus } from '@shared/phone'
import { PHONE_FAILED } from '@shared/phonePageWords'
import { probeMany } from './ffmpeg/probe'
import { getSidecar, helperPackDeps, settleHelperStatus, sidecarStatus, stopSidecar } from './sidecar/service'
import { createHelperPackJobs, unbuiltWorkers, type HelperPackJobs, type HelperPackWorkers } from './sidecar/install'
import { HELPER_CHANNELS, helperInstallRequest, helperRemoveRequest } from '@shared/sidecar/install'
import { SIDECAR_METHODS, type ModelStatus } from '@shared/sidecar/protocol'
import { PEOPLE_MODEL_CHANNELS } from '@shared/peopleModel'
import { SUBJECT_MODEL_CHANNELS, subjectModelRequest, type SubjectModelProgress } from '@shared/subjectModel'
import { SPLIT_CHANNELS } from '@shared/splitModel'
import { LEVELS_CHANNELS } from '@shared/levels'
import { VIDEO_CUTS_CHANNELS } from '@shared/videoCuts'
import { CUTOUT_CHANNELS } from '@shared/cutoutCalls'
import {
  SPEECH_MODEL_BUSY,
  SPEECH_MODEL_CHANNELS,
  SPEECH_MODEL_NOT_DOWNLOADED,
  SPEECH_MODEL_SETTING,
  isSpeechModelName,
  speechModelName,
  speechModelRequest,
  type SpeechModelName,
  type SpeechModelProgress,
  type SpeechModelStatus
} from '@shared/asr/speechModel'
import { VOCABULARY_MAX_CHARS, joinSplitNumbers, segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { JobQueue, withExportFailure } from './queue'
import { queuesBusy, stopQueues, STOP_WORK_LIMIT_MS } from './leaving'
import { outputInUse, releasesTemporaries, startRender, sweepTemporaries, type RenderOptions } from './render/renderJob'
import { heldPreparations, removeOtherPreparations, removePreparation, sweepPreparations, takeEnded } from './render/exportPrep'
import { isExportId } from '@shared/render/exportId'
import { cardGradient } from '@shared/render/cardColour'
import { cardShape } from '@shared/render/cardShape'
import { probeEncoders } from './render/encoders'
import { keyDistanceScale } from './render/keyScale'
import type { EncodeSpec } from '@shared/render/encode'
import type { FrameRange } from '@shared/render/exportShape'
import { runGraphicsSelfTest } from './graphics/tier2'
import { transitionsFromMasks, type TransitionDef } from '@shared/transitions/registry'
import type { MaskTag } from '@shared/transitions/classify'
import { entriesOfKind, isClipSticker, type ClipStickerMeta } from '@shared/assets/catalog'
import { fileKey, toAsset } from './assets'
import { locateAsset, probeImports, relinkable } from './imports'
import { listDropped } from './dropFolder'
import {
  captionListPath,
  captionsForExport,
  writeCaptionFrame,
  writeCaptionList,
  clearCaptionFrames
} from './captions'
import { createLevels } from './levels'
import { createVideoCuts, type VideoCuts } from './videoCuts'
import { peaksFor } from './waveform'
import { FFMPEG_PATH, FFPROBE_PATH } from './ffmpeg/paths'
import { ensureLooks } from './looks'
import { separateStems } from './separate'
import { createSplit, type Split } from './split'
import { PRINTS_FOLDER, createCutouts, type Cutouts } from './cutouts'
import { createPeopleModel } from './peopleModel'
import { speak, voiceOptions, voiceStatus } from './voice'
import { getSettings, rendererSettings, setRendererSetting, setSettings } from './store'
import { checkForUpdate, laterUpdate, type UpdateDeps } from './update'
import { UPDATE_CHANNELS, type UpdateState } from '@shared/update'
import {
  complete as directorComplete,
  directorSettings,
  directorStatus,
  ollamaModels,
  setDirectorSettings
} from './director'
import { loadCatalog, resolveAssetFile, assetsRootExists, assetsRoot, bundledAssetsRoot, appPropsDir } from './assets/scan'
import { installPack, listPacks, refreshPacksInstalled, removePack } from './assets/packs'
import { BUILT_IN_MANIFEST } from '@shared/assets/pack'
import { preparePlaceableFile, placeableName, placedName } from './assets/place'
import { markLibraryAssets, searchFoldersOf } from './assets/libraryMark'
import { drawOwnPictures } from './openCards'
import { withPrintsHere, withPrintsOf } from './openPrints'
import { readTitleSlots, renderSolid, renderText, renderTitle, writeTitleImage, writeTitleFrame, clearTitleFrames } from './titles'
import { extractMomentFrames } from './render/momentFrames'
import { IDLE_CACHE_MS, sweepIdleCaches, sweepPartials } from './cacheSweep'
import { createAppFiles } from './appFiles'
import { FILES_CHANNELS } from '@shared/appFiles'
import type { FootageRequest } from '@shared/render/moment'
import { tagMasks } from './transitions/maskTags'
import { downloadMedia, downloadsDir, type IngestHandle } from './ingest/download'
import { ensureYtDlp, ytDlpManifest, ytDlpStatus } from './ingest/binary'
import { choiceOf, createLinkTool, STALE_REFRESH_RETRY } from './ingest/fresh'
import { LinkRuns, captionTrackHandler, captionsHandler, metaHandler } from './ingest/meta'
import { CancelledError } from './ffmpeg/run'
import { needsStems, outputStem } from '@shared/ingest/args'
import { parseLink } from '@shared/ingest/url'
import { startRequest } from './ingest/start'
import { listenHandler, sweepAllListen } from './ingest/listen'
import { LISTEN_CHANNELS, type HeardWords } from '@shared/ingest/listen'
import { helperCan } from '@shared/sidecar/helperCan'
import { HELPER_NOT_INSTALLED, helperStatusReason } from '@shared/sidecar/status'
import { collectDownload, type IngestEntry } from '@shared/ingest/collect'
import { REFRAME_CHANNELS } from '@shared/reframe/job'
import { createReframeJobs, type ReframeJobs } from './reframe/analyse'

interface ExportRequest {
  project: Project
  outputPath: string
  canvas?: { width: number; height: number }
  crf?: number
  preset?: string
  encode?: EncodeSpec
  range?: FrameRange
  /** Styled captions the renderer baked, ready to composite in the one pass. */
  captionOverlay?: { listPath: string; y: number; height: number }
  /** This export's id: its cards and caption pictures are named by it (shared/render/exportId.ts). */
  exportId: string
}

/**
 * The link reads in flight (`ingest:meta`, `ingest:captions`): one run per link
 * key and kind (LinkRuns), each with its own AbortController.
 */
const linkRuns = new LinkRuns()

/**
 * yt-dlp for every link action — a download, a link's details and captions,
 * "Transcribe with Whisper", a link sent from the phone (index.ts hands it on) —
 * kept fresh by those actions alone (ingest/fresh.ts): a copy over two weeks old
 * is fetched again first, once a run, and a failure in yt-dlp itself fetches a
 * newer one and tries once more. Made once, so "once a run" and "fetched during
 * this run" are this run's.
 */
export const linkTool = createLinkTool({
  find: async (onMessage, signal) => choiceOf(await ensureYtDlp(onMessage, { signal })),
  refresh: async (onMessage, signal, why) =>
    choiceOf(await ensureYtDlp(onMessage, { refresh: true, signal, ...(why === 'stale' ? { retry: STALE_REFRESH_RETRY } : {}) })),
  manifest: ytDlpManifest,
  now: Date.now
})

/**
 * The app-wide speech model choice (shared/asr/speechModel.ts
 * SPEECH_MODEL_SETTING), from the settings file's window half: never the
 * main half, which holds the hosted keys. Read at each ask, so a choice the
 * window just wrote is the one used; anything not one of the three is 'small'.
 */
function chosenSpeechModel(): SpeechModelName {
  return speechModelName(rendererSettings()[SPEECH_MODEL_SETTING])
}

/**
 * The app's own folders, where only what it brought lives: the asset library
 * in use, the installed packs, the SVG rasters (assets/place.ts) and the
 * rendered stills (titles.ts). markLibraryAssets reads an older project's
 * files against them. The library that ships with the app is one whatever
 * assetsRoot() now answers: once packs are installed that is userData/assets,
 * and a sticker placed from the shipped library before then is still the app's.
 */
function libraryRoots(): string[] {
  const userData = app.getPath('userData')
  return [assetsRoot(), bundledAssetsRoot(), join(userData, 'assets'), join(userData, 'raster'), join(userData, 'titles'), join(userData, PRINTS_FOLDER)]
}

/**
 * The app's folders where a file it made on one computer is the same file on
 * another (relink.ts appFolderRebased): the libraries, the emoji rasters, the
 * voice-overs, the downloads and the URL tile's files, the split songs, the
 * spoken lines and the printed pictures. Not `titles` (a card drawn there may be an older text of
 * the same clip) and not `converted` (a converted still is looked for by the
 * file it was made from).
 */
function appFolders(): string[] {
  const userData = app.getPath('userData')
  const inUserData = ['assets', 'raster', 'voiceover', 'downloads', 'url', 'stems', 'voice', PRINTS_FOLDER].map((name) => join(userData, name))
  return [...new Set([assetsRoot(), bundledAssetsRoot(), ...inUserData])]
}

/** Abort every link read, for a quit: yt-dlp runs detached and would outlive the app. */
export function abortLinkRuns(): void {
  linkRuns.abortAll()
}

/** The reframe's analyses, once registerIpc has made them. */
let analyses: ReframeJobs | null = null

/**
 * Cancel every analysis, for a quit: a running scene pass is main's own
 * ffmpeg, and without this it read the rest of its file after the app had
 * gone (read-only and bounded, but a 30-minute file is about 90 s of it,
 * docs/CLIPS.md §4.2). The faces stage is the helper's, which `stopSidecar`
 * ends. Queued ones are marked cancelled and never start.
 */
export function cancelAnalyses(): void {
  analyses?.queue.cancelAll()
}

/** The exports and the downloads, once registerIpc has made them: what a quit asks about and stops. */
let exportQueue: JobQueue | null = null
let downloadQueue: JobQueue | null = null
const workQueues = (): JobQueue[] => [exportQueue, downloadQueue].filter((q): q is JobQueue => q !== null)

/** Split vocals and music, once registerIpc has made it. */
let split: Split | null = null

/** Cutting out and printing pictures, once registerIpc has made it. */
let cutouts: Cutouts | null = null

/** Reading how loud a sound is. */
const levels = createLevels()

/** Looking for a video's own cuts, once registerIpc has made it. */
let videoCuts: VideoCuts | null = null

/** For a page that closed or was loaded again: its split, its cut-outs, the sound it listens to and the video it looks through have nobody to land in, and a split would refuse the next page's press. */
export function cancelSplit(): void {
  split?.stop()
  cutouts?.stop()
  levels.stop()
  videoCuts?.stop()
}

/** An export or a download is queued or running, or a clip is being split (the quit's busy question, src/main/leaving.ts). */
export function busyWork(): boolean {
  return queuesBusy(workQueues()) || split?.busy() === true
}

/**
 * For a quit that goes ahead: cancel every export and download and the split,
 * and wait for their clean-up (the unfinished files removed), at most `limitMs`.
 *
 * The split's files are the AI helper's to remove, and its exit is what says
 * they are gone. Waited for here because Windows may end the helper with the
 * app that started it, before it has removed them (not measured; on a Mac it
 * clears up whether or not the app is still there).
 */
export async function stopRunningWork(limitMs = STOP_WORK_LIMIT_MS): Promise<void> {
  const splitting = split?.busy() === true
  cancelSplit()
  await Promise.all([
    stopQueues(workQueues(), limitMs),
    splitting ? Promise.race([stopSidecar(), new Promise<void>((resolve) => setTimeout(resolve, limitMs))]) : undefined
  ])
}

const autosaveDir = (): string => join(app.getPath('userData'), 'autosave')

/** The autosave name not written again until a window is made: the copy Don't Save deleted. */
let refusedAutosave: string | null = null

/**
 * The close question's Don't Save (src/main/leaving.ts): delete the project's
 * autosave copy, so the next launch does not offer it back, and refuse an
 * autosave of it still on its way from the closing page. The id reaches the
 * file name only through autosaveName.
 */
export async function discardAutosave(projectId: string): Promise<void> {
  const name = autosaveName(projectId)
  refusedAutosave = name
  await unlink(join(autosaveDir(), name)).catch(() => undefined)
}

/** A window was made: its autosaves are written again. */
export function allowAutosaves(): void {
  refusedAutosave = null
}

/** The AI helper's install, Repair and Update jobs, once registerIpc has made them. */
let helperJobs: HelperPackJobs | null = null

/**
 * For a quit: cancel the helper's job and release `<root>/.lock` at once
 * (docs/CLIPS.md §3a.3 "a quit cancels the job and releases the lock"), so
 * another window, or the next launch, is not refused by a lock whose job is
 * gone. A partial version folder is the next launch sweep's.
 */
export function quitHelperJobs(): void {
  helperJobs?.quit()
}

/**
 * A look file's text, read through one handle and never past
 * LOOK_FILE_MAX_BYTES + 1 bytes, whatever its size says: the handle is
 * opened without blocking (a file swapped for a named pipe after the `stat`
 * would otherwise hang the open), then checked again as a regular file of
 * at most the cap, so a file that grew after the `stat` is still refused.
 */
async function readLookBytes(target: string): Promise<string | 'not-a-file' | 'too-large'> {
  const handle = await open(target, fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK ?? 0))
  try {
    const s = await handle.stat()
    if (!s.isFile()) return 'not-a-file'
    if (lookSizeRefusal(s.size)) return 'too-large'
    const buffer = Buffer.alloc(LOOK_FILE_MAX_BYTES + 1)
    let filled = 0
    while (filled < buffer.length) {
      const { bytesRead } = await handle.read(buffer, filled, buffer.length - filled, filled)
      if (bytesRead === 0) break
      filled += bytesRead
    }
    if (filled > LOOK_FILE_MAX_BYTES) return 'too-large'
    return buffer.subarray(0, filled).toString('utf8')
  } finally {
    await handle.close()
  }
}

export interface IpcOptions {
  /**
   * The install job's workers: the fetcher, the unpacker, the compile, pip and
   * the check, and the retried rename (`installDeps.ts`). Without them a press
   * fails with "not part of this build yet" after its checks.
   */
  helperWorkers?: HelperPackWorkers
  /** `renameWithRetry`, for the `.part` renames and the receipt; plain `fs.rename` otherwise. */
  helperRename?: (from: string, to: string) => Promise<void>
  /** The Notepad's file (src/main/notepad.ts). Without it the page is told that it could not be opened. */
  notepad?: Notepad
  /** The phone (src/main/phone/). Without it the page says that it is not ready. */
  phone?: PhoneDesk
}

/** What the page may ask of the phone (`createPhone`). Its answers are not read: what a press changed is pushed. */
export interface PhoneDesk {
  status(): PhoneStatus
  connect(pasted: string): unknown
  newDigits(): unknown
  cancel(): unknown
  setStay(on: boolean): unknown
  disconnect(): unknown
}

/** The longest message Telegram sends, and so the longest that BotFather's, pasted whole, can be. */
const PASTED_MAX = 4096

/** Every leaf of `value` a finite number or a yes-or-no (a moment's pull request, whose values are written into ffmpeg's filters). */
export function onlyFiniteLeaves(value: unknown): boolean {
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value === 'boolean' || value === undefined) return true
  if (Array.isArray(value)) return value.every(onlyFiniteLeaves)
  if (typeof value === 'object' && value !== null) return Object.values(value).every(onlyFiniteLeaves)
  return false
}

export function registerIpc(getWindow: () => BrowserWindow | null, options: IpcOptions = {}): JobQueue {
  // Render options can't live on the Job (its params are scalars), so they're
  // held alongside and cleared when the queue is cleared.
  const renders = new Map<string, RenderOptions>()
  /** Temp files to remove once a render reaches a terminal state. */
  const cleanups = new Map<string, () => Promise<void>>()
  /** Each queued export's id (job id to export id): its preparation goes when the job ends, however it ends. */
  const preparations = new Map<string, string>()
  /*
   * What failed exports kept — each one's graph script and captions, for the
   * command it logged (renderJob.ts `releasesTemporaries`) — goes after a week.
   * Not awaited: nothing waits on it, and a folder it cannot read is skipped.
   */
  void sweepTemporaries(join(app.getPath('userData'), 'tmp'), 7 * 24 * 60 * 60 * 1000)
  // Preparations a quit left behind, after the same week, and beta.1's shared caption files (render/exportPrep.ts).
  void sweepPreparations(app.getPath('userData'), 7 * 24 * 60 * 60 * 1000)
  /*
   * Caches untouched for 30 days (cacheSweep.ts): steady's motion files, the
   * moments' pulled frames and the stray partial copies. One promise per
   * folder, none awaited here: an export waits only for the steady one before
   * it analyses, a moment's pull only for the moments one, the opening of a
   * project only for the films' (it touches the ones it shows), and nothing
   * waits for the partial copies'.
   */
  const idleCaches = sweepIdleCaches(app.getPath('userData'), IDLE_CACHE_MS)
  // What the AI helper was writing when it was killed: halves of a split, and models half fetched.
  void sweepPartials(app.getPath('userData'))

  /*
   * Every export is one pass now.
   *
   * Styled captions used to take a second one: render the whole video to a
   * temporary file, screenshot an offscreen browser once per frame, then decode
   * that video again and re-encode it with the frames on top. Measured at
   * 1080x1920 it cost about five times the render itself, nearly all of it
   * waiting on a double requestAnimationFrame and a capturePage per frame.
   * Captions are drawn on a canvas now, so they are baked to a handful of
   * pictures and composited by the ordinary graph. See docs/EFFECTS.md §13.
   */
  const queue = new JobQueue(
    // A failed export's words (shared/errorText.ts `exportFailure`): its cause when it names one, else the export's own sentence.
    withExportFailure((job, onProgress) => {
      const options = renders.get(job.id)
      if (!options) throw new Error('This export is missing its render settings')
      return startRender(options, onProgress)
    }),
    1
  )
  exportQueue = queue

  /*
   * Downloads get a queue of their own.
   *
   * The render queue runs one job at a time, because an export is CPU-bound
   * and two at once are slower than two in a row. A download is network-bound:
   * behind a twenty-minute export it would wait for nothing, and in front of
   * one it would hold the export up for nothing. Two queues, one list — the
   * renderer receives a single array and draws the same bar for both, so
   * nothing over there has to learn that a job can be a download.
   */
  /*
   * `clip` is a Clip it job's words and credit (CLIPS.md §3b.4), kept here
   * beside its request so a reload mid-download loses neither: the renderer's
   * own copy goes with the reload, and collect hands this one back.
   * `collected` is the same rule for the clip itself: the renderer's record
   * of what it collected goes with a reload too, so main remembers it, and a
   * second collect of one job lands nothing (shared/ingest/collect.ts).
   */
  const ingests = new Map<string, IngestEntry>()
  /** Stems with a download running, so a second job for one waits rather than races. */
  const inFlightStems = new Map<string, Promise<void>>()
  const downloads = new JobQueue((job, onProgress) => {
    const entry = ingests.get(job.id)
    if (!entry) throw new Error('This download is missing its request')

    // The executor must hand back a handle synchronously, but finding (or
    // fetching) yt-dlp is async. So the handle wraps a promise that does both,
    // and cancel reaches whichever stage is running.
    let inner: IngestHandle | null = null
    let cancelled = false
    const splitting = new AbortController()
    const fetching = new AbortController()
    const split = needsStems(entry.request.kind)

    const promise = (async (): Promise<void> => {
      // The fetch message rides in the speed column, which is free text on
      // screen — "downloading yt-dlp (~30MB, first time only)" is exactly what
      // a user staring at 0% needs to read.
      //
      // The signal matters: without it, cancelling during the first-run fetch
      // only set a flag, and the job sat at "running" for up to five minutes
      // waiting on a transfer nobody wanted.
      //
      // The link tool (ingest/fresh.ts) may fetch a newer yt-dlp first (a copy
      // over two weeks old), or after a failure in yt-dlp itself, and then run
      // the download once more: everything from the stem's wait on is the work.
      let downloaded
      try {
        downloaded = await linkTool.use(
          async (tool) => {
            if (cancelled) throw new CancelledError()

            /*
             * One download per stem at a time.
             *
             * The queue runs two jobs at once, and two jobs for the same video wrote
             * to the same `.part`: yt-dlp resumes by default, so the second appended
             * from wherever the first had reached, one rename won and the other
             * failed — and cancelling either removed the shared partials. Waiting
             * here means the second job finds a finished file and takes the cache
             * path. It cannot be a straight "return the other job", because
             * instrumental and vocal share the audio stem and need different
             * post-processing.
             */
            const stem = outputStem(parseLink(entry.request.url)!, entry.request)
            while (inFlightStems.has(stem)) {
              onProgress(0, 'waiting for the same download to finish')
              await inFlightStems.get(stem)!.catch(() => undefined)
              if (cancelled) throw new CancelledError()
            }

            // With a split to follow, the download is the first 80% of the bar. The
            // split is minutes with Demucs and instant with mid/side, and we do not
            // know which until the sidecar answers, so the last 20% is the honest
            // compromise: the bar never reaches the end before the file exists.
            const scale = split ? 0.8 : 1
            inner = downloadMedia(entry.request, tool, (p, s) => onProgress(p * scale, s))
            const claim = inner.promise.then(
              () => undefined,
              () => undefined
            )
            inFlightStems.set(stem, claim)
            try {
              return await inner.promise
            } finally {
              if (inFlightStems.get(stem) === claim) inFlightStems.delete(stem)
            }
          },
          { signal: fetching.signal, onMessage: (message) => onProgress(0, message) }
        )
      } catch (err) {
        if (cancelled) throw new CancelledError()
        throw err
      }
      if (cancelled) throw new CancelledError()

      if (!split) {
        entry.outcome = { ...downloaded, stems: null }
        return
      }

      const stems = await separateStems(downloaded.path, 'separated', {
        signal: splitting.signal,
        onProgress: (p, message) => onProgress(0.8 + 0.2 * (p ?? 0), message ?? 'separating')
      })
      entry.outcome = {
        ...downloaded,
        path: entry.request.kind === 'vocal' ? stems.voice : stems.instrumental,
        stems: { backend: stems.backend, quality: stems.quality }
      }
    })()

    return {
      promise,
      cancel: () => {
        cancelled = true
        inner?.cancel()
        splitting.abort()
        fetching.abort()
      }
    }
  }, 2)
  downloadQueue = downloads

  /*
   * The reframe's analysis gets a queue of its own too, at one at a time:
   * it competes with an export for CPU, and two analyses at once are two
   * decodes of two files (docs/CLIPS.md §4.7). Its jobs are in the same list
   * (presetId 'reframe'), and the renderer collects a finished one by
   * `reframe:collect`, as it collects a download (reframe/analyse.ts).
   */
  const reframe = createReframeJobs({
    sidecar: getSidecar,
    userData: app.getPath('userData'),
    ffmpeg: FFMPEG_PATH,
    ffprobe: FFPROBE_PATH,
    onFaceModelProgress: (update) => getWindow()?.webContents.send(REFRAME_CHANNELS.faceModelProgress, update)
  })
  analyses = reframe

  /*
   * The AI helper's install, Repair and Update (docs/CLIPS.md §3a.3): a queue
   * of its own at one at a time, in the same list (presetId 'helper'), with
   * the same X and Clear. Its stage reaches the helper's status through the
   * service; once a job ends, however it ended, what is on disk is said again
   * (an `absent` with "· N MB left" after a cancel).
   */
  const helper = createHelperPackJobs({ ...helperPackDeps(options.helperRename), ...(options.helperWorkers ?? unbuiltWorkers()) })
  helperJobs = helper
  let helperRunning = false

  const allJobs = (): Job[] => [...queue.list(), ...downloads.list(), ...reframe.queue.list(), ...helper.queue.list()]
  const broadcast = (): void => {
    getWindow()?.webContents.send('jobs:changed', allJobs())
  }

  queue.on('changed', (jobs: Job[]) => {
    for (const job of jobs) {
      if (job.status === 'done' || job.status === 'failed' || job.status === 'cancelled') {
        const cleanup = cleanups.get(job.id)
        if (cleanup) {
          cleanups.delete(job.id)
          // A failed export keeps its captions beside its graph's script, for
          // the command it logged; the launch sweep takes them (renderJob.ts).
          if (releasesTemporaries(job.status)) void cleanup()
        }
      }
    }
    // Each ended export's cards and caption pictures, on every ending, a failure's too: a paper run's are hundreds of files.
    for (const exportId of takeEnded(jobs, preparations)) void removePreparation(app.getPath('userData'), exportId)
    broadcast()
  })
  downloads.on('changed', broadcast)
  reframe.queue.on('changed', broadcast)
  helper.queue.on('changed', (jobs: Job[]) => {
    broadcast()
    const running = jobs.some((j) => j.status === 'queued' || j.status === 'running')
    if (helperRunning && !running) settleHelperStatus()
    helperRunning = running
  })

  /*
   * The files 3dit made (appFiles.ts): their sizes, and Clear. What a page sends
   * with either is not read. The handlers below that use the folders Clear
   * empties, moments:frames, cutout:films, cutout:print and render:start, are registered
   * through `files`.
   */
  const cutter = createCutouts({
    sidecar: getSidecar,
    userData: app.getPath('userData'),
    ffmpeg: FFMPEG_PATH,
    ffprobe: FFPROBE_PATH,
    onProgress: (update) => getWindow()?.webContents.send(CUTOUT_CHANNELS.progress, update)
  })
  cutouts = cutter
  const files = createAppFiles({ userData: app.getPath('userData'), exportBusy: () => queuesBusy([queue]), printInUse: cutter.isHeld })
  ipcMain.handle(FILES_CHANNELS.measure, () => files.measure())
  ipcMain.handle(FILES_CHANNELS.clear, () => files.clear())

  /* ---------------------------------------------------------------- media */

  ipcMain.handle('media:probe', async (_e, payload: unknown) => {
    const { paths, fps } = (payload ?? {}) as { paths?: unknown; fps?: unknown }
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) {
      throw new Error('Import expects a list of file paths')
    }
    const projectFps = typeof fps === 'number' && fps > 0 ? fps : 30

    // A still ffmpeg cannot read (AVIF, HEIC) is converted first — imports.ts.
    return probeImports(paths as string[], projectFps)
  })

  /*
   * A drop onto the Upload panel, read: each dropped folder as its own name
   * and the media files in it (subfolders' too), the rest handed back as
   * loose files (dropFolder.ts). Reads only.
   */
  ipcMain.handle('media:listDropped', async (_e, paths: unknown) => {
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) {
      throw new Error('A drop expects a list of paths')
    }
    return listDropped(paths as string[])
  })

  ipcMain.handle('dialog:pickMedia', async (_e, options: unknown) => {
    const window = getWindow()
    if (!window) return []
    // The URL tile's Choose: one video or sound file (a picture has no words to clip), its own media listed first.
    const one = typeof options === 'object' && options !== null && (options as { one?: unknown }).one === true
    // Best clips' Music (the clip maker's lane 4): one SOUND file, the song laid under the clips. Sound files only.
    const sound = one && (options as { sound?: unknown }).sound === true
    const result = await dialog.showOpenDialog(window, {
      properties: one ? ['openFile'] : ['openFile', 'multiSelections'],
      filters: sound
        ? [{ name: 'Sound', extensions: [...AUDIO_EXT] }]
        : one
        ? [
            { name: 'Video or sound', extensions: [...VIDEO_EXT, ...AUDIO_EXT] },
            { name: 'All files', extensions: ['*'] }
          ]
        : [
            { name: 'Media', extensions: ALL_EXTENSIONS },
            { name: 'All files', extensions: ['*'] }
          ]
    })
    if (result.canceled) return []
    return one ? result.filePaths.slice(0, 1) : result.filePaths
  })

  /** The looks that ship with the app, generated to disk on first use. */
  ipcMain.handle('looks:list', async () => ensureLooks())

  /**
   * Pick a 3D LUT.
   *
   * `.cube` is the interchange format every grading tool exports and the one
   * ffmpeg reads directly, so a look bought or built anywhere else works here
   * without conversion.
   */
  ipcMain.handle('dialog:pickLut', async () => {
    const window = getWindow()
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose a LUT',
      properties: ['openFile'],
      filters: [
        { name: '3D LUT', extensions: ['cube'] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    // A look on a share is refused now, in its own words, not at the export (B5).
    if (!isLocalAbsolutePath(result.filePaths[0])) throw new Error(NOT_A_LOCAL_FILE)
    return result.filePaths[0]
  })

  /* --------------------------------------------------------------- assets */

  /**
   * Mask-based transitions, derived from the asset library.
   *
   * Built once per catalog load rather than per render: turning 405 catalog
   * entries into transition definitions on every export would be wasted work.
   */
  let maskTransitions: TransitionDef[] | null = null

  /*
   * Which folder the catalog scans depends on whether a pack is installed, and
   * that is a disk check — so it is started once, here, and AWAITED by
   * everything that resolves an asset path.
   *
   * Setting the flag from a floating promise at startup would have been a race
   * against the first scan, lost silently and only on a slow disk: the catalog
   * would be built from the empty bundled folder, cached with that root, and
   * the packs the user downloaded would simply not be there until the next
   * launch. Cheap enough to gate on — one readdir, once.
   */
  let packsPrimed: Promise<unknown> | null = null
  const primePacks = (): Promise<unknown> => (packsPrimed ??= refreshPacksInstalled())

  const getMaskTransitions = async (): Promise<TransitionDef[]> => {
    if (maskTransitions) return maskTransitions

    await primePacks()
    const catalog = await loadCatalog()
    const entries = entriesOfKind(catalog, 'transition').map((entry) => ({
      id: entry.id,
      name: entry.name,
      file: entry.file
    }))

    /*
     * Tags are a nicety; the transitions are the feature.
     *
     * Tagging spawns ffmpeg once per mask to classify it by what it does, and
     * it used to sit directly in this chain — so anything that went wrong in it
     * took all 412 transitions down with it and the picker silently fell back
     * to the eight built-ins. Four families where there had been seven, with no
     * error anywhere, which is indistinguishable from the feature having been
     * removed. The filter row is worth losing; the library is not.
     */
    let tags = new Map<string, MaskTag[]>()
    try {
      tags = await tagMasks(entries.map((e) => ({ id: e.id, file: resolveAssetFile(e.file) })))
    } catch (err) {
      console.warn('Could not tag transition masks; the library still loads untagged', err)
    }

    maskTransitions = transitionsFromMasks(entries.map((e) => ({ ...e, tags: tags.get(e.id) })))
    return maskTransitions
  }

  ipcMain.handle('transitions:library', () => getMaskTransitions())

  ipcMain.handle('titles:text', async (_e, payload: unknown) => {
    const { spec, clipId, width, height } = (payload ?? {}) as {
      spec?: unknown
      clipId?: unknown
      width?: unknown
      height?: unknown
    }
    if (typeof clipId !== 'string' || typeof spec !== 'object' || spec === null) {
      throw new Error('Rendering text needs a clip and a spec')
    }
    return renderText({
      spec: spec as Parameters<typeof renderText>[0]['spec'],
      clipId,
      width: typeof width === 'number' ? width : 1920,
      height: typeof height === 'number' ? height : 1080
    })
  })

  ipcMain.handle('titles:frame', async (_e, payload: unknown) => {
    const { clipId, frame, bytes } = (payload ?? {}) as {
      clipId?: unknown
      frame?: unknown
      bytes?: unknown
    }
    if (typeof clipId !== 'string') throw new Error('Writing a frame needs a clip')
    if (typeof frame !== 'number' || frame < 0) throw new Error('Writing a frame needs its number')
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) {
      throw new Error('Writing a frame needs its pixels')
    }
    return writeTitleFrame(clipId, frame, Buffer.from(bytes as ArrayBuffer))
  })

  ipcMain.handle('titles:clearFrames', async (_e, clipId: unknown) => {
    if (typeof clipId !== 'string') return
    await clearTitleFrames(clipId)
  })

  /* A moment's footage frames, pulled by ffmpeg through the clip's own retime and kept (render/momentFrames.ts). */
  ipcMain.handle('moments:frames', files.pulling(async (_e, payload: unknown) => {
    const req = (payload ?? {}) as Partial<FootageRequest>
    if (typeof req.path !== 'string' || !req.path) throw new Error("Pulling a moment's frames needs the file")
    /*
     * A file of this computer only (B5): the preview asks for a screen card's
     * frames by itself as soon as the playhead is on the card, so a stranger's
     * project naming a share would reach that host with no click.
     */
    if (!isLocalAbsolutePath(req.path)) throw new Error(NOT_A_LOCAL_FILE)
    // Every other value goes into the pull's filters as a number: a finite number or a yes-or-no, nothing else (B3).
    if (!onlyFiniteLeaves({ ...req, path: 0 })) throw new Error(SOMETHING_WENT_WRONG)
    if (typeof req.first !== 'number' || typeof req.count !== 'number' || typeof req.fps !== 'number' || typeof req.inPoint !== 'number') {
      throw new Error("Pulling a moment's frames needs the frames wanted")
    }
    if (!req.size || typeof req.size.width !== 'number' || typeof req.size.height !== 'number') throw new Error("Pulling a moment's frames needs the file's size")
    // Never under the launch sweep's feet: it may be removing an old folder of this cache.
    await idleCaches.moments
    return extractMomentFrames(req as FootageRequest, join(app.getPath('userData'), 'moments'))
  }))

  /* Styled captions, baked in the renderer where the fonts are. */
  // Each names its export (shared/render/exportId.ts): the id is checked where it becomes a folder (captions.ts `captionBakeDir`).
  ipcMain.handle('captions:frame', async (_e, payload: unknown) => {
    const { exportId, index, bytes } = (payload ?? {}) as { exportId?: unknown; index?: unknown; bytes?: unknown }
    if (!isExportId(exportId)) throw new Error(SOMETHING_WENT_WRONG)
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0) {
      throw new Error('A caption frame needs an index')
    }
    if (!(bytes instanceof ArrayBuffer)) throw new Error('A caption frame needs its pixels')
    return writeCaptionFrame(exportId, index, Buffer.from(bytes))
  })

  ipcMain.handle('captions:list', async (_e, payload: unknown) => {
    const { exportId, text } = (payload ?? {}) as { exportId?: unknown; text?: unknown }
    if (!isExportId(exportId)) throw new Error(SOMETHING_WENT_WRONG)
    if (typeof text !== 'string') throw new Error('A caption list needs its contents')
    return writeCaptionList(exportId, text)
  })

  ipcMain.handle('captions:clearFrames', async (_e, exportId: unknown) => {
    if (!isExportId(exportId)) throw new Error(SOMETHING_WENT_WRONG)
    await clearCaptionFrames(exportId)
  })

  ipcMain.handle('titles:write', async (_e, payload: unknown) => {
    const { clipId, bytes } = (payload ?? {}) as { clipId?: unknown; bytes?: unknown }
    if (typeof clipId !== 'string') throw new Error('Writing a title image needs a clip')
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) {
      throw new Error('Writing a title image needs its pixels')
    }
    return writeTitleImage(clipId, Buffer.from(bytes as ArrayBuffer))
  })

  /*
   * A recorded voice-over, from the renderer's MediaRecorder.
   *
   * Written as it arrived and then converted to WAV with the bundled ffmpeg,
   * and the WAV is what is kept — see render/voiceover.ts for why. The WebM is
   * removed after a successful conversion and KEPT after a failed one: it is
   * the only copy of what someone just said, and a failed conversion must not
   * be the thing that deletes it.
   */
  /*
   * May the microphone be opened?
   *
   * On macOS the answer lives with the system, and asking before
   * `getUserMedia` is what turns a refusal into a sentence. Without it a
   * denied microphone does not throw — Chromium hands back a stream of
   * silence, and the first sign is a take with nothing on it.
   */
  ipcMain.handle('voiceover:permission', async () => {
    if (process.platform !== 'darwin') return true
    const status = systemPreferences.getMediaAccessStatus('microphone')
    if (status === 'granted') return true
    if (status === 'denied' || status === 'restricted') return false
    return systemPreferences.askForMediaAccess('microphone')
  })

  ipcMain.handle('voiceover:save', async (_e, payload: unknown) => {
    const { bytes, name, sampleRate } = (payload ?? {}) as {
      bytes?: unknown
      name?: unknown
      sampleRate?: unknown
    }
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) {
      throw new Error('A voice-over needs its recording')
    }
    const dir = join(app.getPath('userData'), 'voiceover')
    await mkdir(dir, { recursive: true })
    // The name comes from the renderer, so it is sanitised HERE as well as
    // there: it reaches a file path. See `safeTakeBase`.
    const base = safeTakeBase(name, `Voice-over ${Date.now()}`)
    const raw = join(dir, `${base}.webm`)
    const wav = join(dir, `${base}.wav`)
    await writeFile(raw, Buffer.from(bytes as ArrayBuffer))

    await new Promise<void>((resolve, reject) => {
      execFile(
        FFMPEG_PATH,
        voiceOverArgs(raw, wav, typeof sampleRate === 'number' ? sampleRate : 48000),
        { windowsHide: true },
        (err, _out, stderr) => {
          if (err) reject(new Error(`The recording could not be converted: ${String(stderr).trim() || err.message}`))
          else resolve()
        }
      )
    })
    await unlink(raw).catch(() => undefined)
    return wav
  })

  ipcMain.handle('titles:solid', async (_e, payload: unknown) => {
    const { color, opacity, gradient, shape, clipId, width, height } = (payload ?? {}) as Record<string, unknown>
    if (typeof clipId !== 'string') throw new Error('A colour card needs a clip')
    // A whole number of pixels that sharp will take, whatever was sent: before, any number was passed on as it came.
    const side = (value: unknown, otherwise: number): number =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(32_767, Math.max(1, Math.round(value))) : otherwise
    return renderSolid({
      color: typeof color === 'string' ? color : '#000000',
      opacity: typeof opacity === 'number' ? opacity : 1,
      gradient: cardGradient(gradient) ?? undefined,
      shape: cardShape(shape) ?? undefined,
      clipId,
      width: side(width, 1920),
      height: side(height, 1080)
    })
  })

  ipcMain.handle('titles:slots', (_e, template: unknown) => {
    if (typeof template !== 'string') throw new Error('A title needs its template path')
    return readTitleSlots(template)
  })

  ipcMain.handle('titles:render', async (_e, payload: unknown) => {
    const { template, texts, clipId, width, height, pin } = (payload ?? {}) as {
      template?: unknown
      texts?: unknown
      clipId?: unknown
      width?: unknown
      height?: unknown
      pin?: unknown
    }
    if (typeof template !== 'string' || typeof clipId !== 'string') {
      throw new Error('Rendering a title needs a template and a clip')
    }
    return renderTitle({
      template,
      texts: Array.isArray(texts) ? texts.map(String) : [],
      clipId,
      width: typeof width === 'number' ? width : 1920,
      height: typeof height === 'number' ? height : 1080,
      // A title placed since Round 5 sits at its edge (Clip.title.pin); only a real true says so.
      pin: pin === true
    })
  })

  /**
   * Turn a library entry into something the timeline can hold.
   *
   * Rasterises SVG if needed, then probes the result so the caller gets a real
   * MediaAsset with dimensions — the same shape an imported file produces, so
   * nothing downstream has to know where a clip came from.
   */
  ipcMain.handle('assets:place', async (_e, payload: unknown) => {
    const { file, fps } = (payload ?? {}) as { file?: unknown; fps?: unknown }
    if (typeof file !== 'string') throw new Error('Placing an asset needs its path')
    // A drop's payload names the file: never a share or an address, which the reads below would reach (B5).
    // A full path must be one of this computer's; a Library path is a plain relative one (no leading
    // separator, no `name:` before it); and what it resolves to must be this computer's as well.
    const plainRelative = !/^[\\/]/.test(file) && !/^[^\\/]*:/.test(file)
    if (!(isLocalAbsolutePath(file) || plainRelative) || !isLocalAbsolutePath(resolveAssetFile(file))) {
      throw new Error(NOT_A_LOCAL_FILE)
    }

    const usable = await preparePlaceableFile(file)
    const projectFps = typeof fps === 'number' && fps > 0 ? fps : 30
    const { ok, failed } = await probeMany([usable])
    if (ok.length === 0) {
      throw new Error(failed[0]?.error ?? `Could not read ${placeableName(file)}`)
    }

    /*
     * A clip sticker brings its alpha with it.
     *
     * The catalog is the only place that knows a `…colour.mp4` has a matte
     * beside it, and main owns the catalog — so the pairing is resolved here
     * rather than trusted from the renderer, which would let any path be passed
     * off as a matte. Its title comes from the same entry: the filename is a
     * safe key like `13-tomorrow-for-sure`, and the words are in the catalog.
     * So does every catalogue file's name since Round 8 (item 5, `placedName`):
     * the pool names it as the Library does.
     */
    const entry = (await loadCatalog()).entries.find((e) => e.file === file)
    const sticker = entry?.kind === 'sticker' && isClipSticker(entry.meta) ? entry : null

    const asset = toAsset(
      { ...ok[0], name: placedName(entry, file) },
      projectFps
    )
    if (sticker) asset.matte = resolveAssetFile((sticker.meta as ClipStickerMeta).matte)
    /*
     * The app brought it: a Library item, or a still the editor rendered (an
     * adjustment layer, a colour card, a title). Never one of the person's
     * pictures for the Director or the photo tools (docs/BETA.md R2 item 2).
     * A voice-over take is placed through here too and is the person's own:
     * the store's placeVoiceOver takes the mark off.
     */
    asset.library = true
    return asset
  })

  ipcMain.handle('assets:catalog', async (_e, force: unknown) => {
    if (force === true) maskTransitions = null
    await primePacks()
    const catalog = await loadCatalog(force === true)
    return {
      catalog,
      root: assetsRoot(),
      exists: await assetsRootExists()
    }
  })

  ipcMain.handle('assets:fileUrl', (_e, relativePath: unknown) => {
    if (typeof relativePath !== 'string') throw new Error('Expected an asset path')
    return `forge-media://local/?p=${encodeURIComponent(resolveAssetFile(relativePath))}`
  })

  /**
   * Font bytes, not a URL.
   *
   * FontFace accepts an ArrayBuffer directly, which sidesteps the entire
   * network path: no CORS preflight (fonts are always fetched in CORS mode),
   * no CSP font-src, no custom-protocol quirks. Fonts are ~200KB and only the
   * visible ones are ever requested, so the transfer is cheap.
   */
  ipcMain.handle('assets:fontData', async (_e, relativePath: unknown) => {
    if (typeof relativePath !== 'string') throw new Error('Expected an asset path')
    const absolute = resolveAssetFile(relativePath)
    const data = await readFile(absolute)
    // Copy into a plain ArrayBuffer: a Node Buffer is a view onto a shared pool,
    // and sending it whole would ship far more bytes than the font.
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  })

  /* ---------------------------------------------------------- asset packs */

  /** Installs in flight, so each has one cancel and a second press is refused. */
  const installs = new Map<string, AbortController>()

  ipcMain.handle('assets:packs', async (_e, refresh: unknown) => {
    await primePacks()
    return listPacks({ refresh: refresh === true })
  })

  /**
   * Fetch and install one pack, by id.
   *
   * The id is the only thing the renderer gets to choose. The URL, checksum and
   * size all come from the built-in list this build ships — a renderer that
   * could pass a URL here would be a renderer that could make the app download
   * and unpack anything at all. A held pack is refused by installPack itself.
   */
  ipcMain.handle('assets:installPack', async (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Installing a pack needs its id')
    if (installs.has(id)) throw new Error('That pack is already downloading')

    const pack = BUILT_IN_MANIFEST.packs.find((entry) => entry.id === id)
    if (!pack) throw new Error(`There is no pack called ${id}`)

    const controller = new AbortController()
    installs.set(id, controller)
    try {
      const listing = await installPack(pack, {
        signal: controller.signal,
        onProgress: (progress, message) => {
          getWindow()?.webContents.send('assets:packProgress', { id, progress, message })
        }
      })

      /*
       * The catalog has to be rebuilt, not just invalidated.
       *
       * Its on-disk cache is keyed by the root it scanned, and installing a
       * SECOND pack does not change that root — so an unforced load would come
       * straight back with a catalog that predates the download. Rescanning
       * here also means `transitions:library` is right the moment the button
       * finishes, rather than on whatever call happens to force it next.
       */
      await refreshPacksInstalled()
      maskTransitions = null
      await loadCatalog(true)
      return listing
    } finally {
      installs.delete(id)
    }
  })

  ipcMain.handle('assets:cancelPack', (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Cancelling a pack needs its id')
    // Cancelling one that is not running is a no-op, the same as a render.
    installs.get(id)?.abort()
  })

  ipcMain.handle('assets:removePack', async (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Removing a pack needs its id')
    installs.get(id)?.abort()
    await removePack(id)
    await refreshPacksInstalled()
    maskTransitions = null
    await loadCatalog(true)
    return listPacks()
  })

  ipcMain.handle('audio:beats', async (_e, payload: unknown) => {
    const { path, startMs, endMs } = (payload ?? {}) as {
      path?: unknown
      startMs?: unknown
      endMs?: unknown
    }
    if (typeof path !== 'string') throw new Error('Beat analysis needs a file path')
    // The AI helper's ffmpeg would fetch an address, and Windows would reach a share's host (B5).
    if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)
    // The sidecar decodes through the same ffmpeg the app ships, so there is
    // one audio-decoding path in the product rather than two.
    return getSidecar().request(
      SIDECAR_METHODS.beats,
      {
        path,
        ffmpeg: FFMPEG_PATH,
        ...(typeof startMs === 'number' ? { startMs: Math.max(0, startMs) } : {}),
        ...(typeof endMs === 'number' ? { endMs: Math.max(0, endMs) } : {})
      },
      { timeoutMs: 300_000 }
    )
  })

  /* -------------------------------------------------------------- parallax */

  // One controller per asset: baking twenty photos for a reel is a minute of
  // work, and the user must be able to stop it.
  const bakes = new Map<string, AbortController>()

  ipcMain.handle('depth:layers', async (_e, payload: unknown) => {
    const { assetId, path, layers, subject } = (payload ?? {}) as {
      assetId?: unknown
      path?: unknown
      layers?: unknown
      subject?: unknown
    }
    if (typeof assetId !== 'string' || typeof path !== 'string') {
      throw new Error('Depth baking needs an asset id and a file path')
    }
    if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)

    const controller = new AbortController()
    bakes.get(assetId)?.abort()
    bakes.set(assetId, controller)

    try {
      return await getSidecar().request<ParallaxBake>(
        SIDECAR_METHODS.depthLayers,
        {
          path,
          // Image decode and encode go through the same binaries as everything
          // else, so there is one media pipeline in the product.
          ffmpeg: FFMPEG_PATH,
          ffprobe: FFPROBE_PATH,
          ...(typeof layers === 'number' ? { layers } : {}),
          ...(typeof subject === 'boolean' ? { subject } : {})
        },
        {
          signal: controller.signal,
          // The first bake downloads a ~27MB model; without a generous ceiling
          // that shows up as a timeout rather than as progress.
          timeoutMs: 600_000,
          onProgress: (progress, message) => {
            getWindow()?.webContents.send('depth:progress', { assetId, progress, message })
          }
        }
      )
    } finally {
      bakes.delete(assetId)
    }
  })

  ipcMain.handle('depth:cancel', (_e, assetId: unknown) => {
    if (typeof assetId !== 'string') return
    bakes.get(assetId)?.abort()
  })

  /* --------------------------------------------------------------- vision */

  /*
   * The Director's objective checks (docs/PLAN.md §4.2): sharpness, exposure
   * and a perceptual hash per photo, from the sidecar, with each file's cache
   * key beside it. A sidecar that cannot measure is not an error — the gate
   * lets every photo through — so it comes back as `unavailable`.
   */
  ipcMain.handle('vision:measure', async (_e, payload: unknown) => {
    const { paths } = (payload ?? {}) as { paths?: unknown }
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) {
      throw new Error('Measuring photos needs a list of file paths')
    }
    // A photo not on this computer is never looked at or handed on: it comes back as its own error (B5).
    const list = (paths as string[]).filter(isLocalAbsolutePath)
    const refused = (paths as string[]).filter((p) => !isLocalAbsolutePath(p)).map((path) => ({ path, error: NOT_A_LOCAL_FILE }))
    const keys = Object.fromEntries(await Promise.all(list.map(async (p) => [p, await fileKey(p)] as const)))
    if (list.length === 0) return { measures: refused, keys }
    try {
      const result = await getSidecar().request<{ measures: ({ path: string; error?: string } & Record<string, unknown>)[] }>(
        SIDECAR_METHODS.visionMeasure,
        { paths: list, ffmpeg: FFMPEG_PATH, ffprobe: FFPROBE_PATH },
        { timeoutMs: 120_000 }
      )
      return { measures: [...result.measures, ...refused], keys }
    } catch (err) {
      return { measures: refused, keys, unavailable: err instanceof Error ? err.message : String(err) }
    }
  })

  ipcMain.handle('media:fileKeys', async (_e, payload: unknown) => {
    const { paths } = (payload ?? {}) as { paths?: unknown }
    if (!Array.isArray(paths) || paths.some((p) => typeof p !== 'string')) throw new Error('File keys need a list of paths')
    // A path not on this computer has no key: it is never looked at (B5).
    return Object.fromEntries(
      await Promise.all((paths as string[]).map(async (p) => [p, isLocalAbsolutePath(p) ? await fileKey(p) : null] as const))
    )
  })

  ipcMain.handle('media:peaks', async (_e, payload: unknown) => {
    const { path, buckets } = (payload ?? {}) as { path?: unknown; buckets?: unknown }
    if (typeof path !== 'string') throw new Error('Peaks need a file path')
    // ffmpeg reads an address as one to fetch, and a share as a host to reach (B5).
    if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)
    return peaksFor(path, typeof buckets === 'number' ? Math.max(64, Math.min(4000, buckets)) : 600)
  })

  /* How loud a sound is all through it (shared/levels.ts is the contract, levels.ts the work). */
  ipcMain.handle(LEVELS_CHANNELS.read, (_e, payload: unknown) => levels.read(payload))
  ipcMain.handle(LEVELS_CHANNELS.cancel, (_e, payload: unknown) => levels.cancel(payload))

  /* Where a video has cuts of its own (shared/videoCuts.ts is the contract, videoCuts.ts the work). */
  const cutFinder = createVideoCuts({ onProgress: (update) => getWindow()?.webContents.send(VIDEO_CUTS_CHANNELS.progress, update) })
  videoCuts = cutFinder
  ipcMain.handle(VIDEO_CUTS_CHANNELS.find, (_e, payload: unknown) => cutFinder.find(payload))
  ipcMain.handle(VIDEO_CUTS_CHANNELS.cancel, (_e, payload: unknown) => cutFinder.cancel(payload))

  /* ---------------------------------------------------------------- stems */

  /*
   * Splitting a song into a voice and an instrumental.
   *
   * In the main process rather than the sidecar because it is arithmetic on two
   * channels and the ffmpeg to do it is already here — asking Python for it
   * would mean decoding the audio a third time to get an answer ffmpeg can give
   * in one pass. See src/main/stems.ts for what the two halves actually are,
   * and for why only one of them deserves the word "separation".
   */
  ipcMain.handle('audio:stems', async (_e, payload: unknown) => {
    const { path, quality } = (payload ?? {}) as { path?: unknown; quality?: unknown }
    if (typeof path !== 'string') throw new Error('Splitting a song needs a file path')
    if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)

    // The policy — ask for the good one, take the cheap one — lives in
    // separate.ts now, shared with the download job. See there for why.
    return separateStems(path, quality === 'separated' ? 'separated' : 'emphasised', {})
  })

  /*
   * Split vocals and music (shared/splitModel.ts is the contract, split.ts the
   * work): the AI helper's real separation, and never the quick one above.
   */
  const splitter = createSplit({
    sidecar: getSidecar,
    userData: app.getPath('userData'),
    ffmpeg: FFMPEG_PATH,
    onProgress: (update) => getWindow()?.webContents.send(SPLIT_CHANNELS.progress, update)
  })
  split = splitter
  ipcMain.handle(SPLIT_CHANNELS.model, (_e, payload: unknown) => splitter.model(payload))
  ipcMain.handle(SPLIT_CHANNELS.run, (_e, payload: unknown) => splitter.run(payload))
  ipcMain.handle(SPLIT_CHANNELS.cancel, (_e, payload: unknown) => splitter.cancel(payload))

  /* What is in a picture, and the picture in printed dots (shared/cutoutCalls.ts is the contract, cutouts.ts the work). */
  ipcMain.handle(CUTOUT_CHANNELS.find, (_e, payload: unknown) => cutter.find(payload))
  ipcMain.handle(CUTOUT_CHANNELS.films, files.pulling((_e: unknown, payload: unknown) => cutter.films(payload)))
  ipcMain.handle(CUTOUT_CHANNELS.print, files.pulling((_e: unknown, payload: unknown) => cutter.print(payload)))
  ipcMain.handle(CUTOUT_CHANNELS.cancel, (_e, payload: unknown) => cutter.cancel(payload))

  /* ---------------------------------------------------------------- voice */

  /*
   * Speech, from whichever engine the user has.
   *
   * Nothing above this learns which one answered — both return a wav on disk
   * and the result says which provider made it. See shared/voice/provider.ts.
   */
  ipcMain.handle('voice:status', () => voiceStatus())

  ipcMain.handle('voice:voices', (_e, payload: unknown) => {
    const { provider } = (payload ?? {}) as { provider?: unknown }
    return voiceOptions(
      provider === 'kokoro' || provider === 'hosted' || provider === 'auto' ? provider : 'auto'
    )
  })

  ipcMain.handle('voice:speak', async (_e, payload: unknown) => {
    const { text, voice, speed, provider } = (payload ?? {}) as {
      text?: unknown
      voice?: unknown
      speed?: unknown
      provider?: unknown
    }
    if (typeof text !== 'string') throw new Error('Speaking needs some words')
    return speak({
      text,
      ...(typeof voice === 'string' ? { voice } : {}),
      ...(typeof speed === 'number' ? { speed } : {}),
      ...(provider === 'kokoro' || provider === 'hosted' || provider === 'auto'
        ? { provider }
        : {})
    })
  })

  /* ------------------------------------------------------------- director */

  /*
   * A language model, from whichever engine the user has.
   *
   * The renderer sends a system prompt, a user prompt and a schema, and gets
   * text back — it never learns which provider answered beyond the stamp on
   * the result. A hosted key goes IN through `director:setSettings` and never
   * comes back out: `director:settings` reports `hasKey`, not the key. See
   * shared/director/provider.ts.
   */
  ipcMain.handle('director:status', () => directorStatus())
  ipcMain.handle('director:models', () => ollamaModels())
  ipcMain.handle('director:settings', () => directorSettings())

  ipcMain.handle('director:setSettings', (_e, payload: unknown) => {
    const { provider, side, ollama, openai } = (payload ?? {}) as {
      provider?: unknown
      side?: unknown
      ollama?: unknown
      openai?: unknown
    }
    const strings = (raw: unknown, keys: string[]): Record<string, string> => {
      if (typeof raw !== 'object' || raw === null) return {}
      const input = raw as Record<string, unknown>
      const out: Record<string, string> = {}
      for (const key of keys) if (typeof input[key] === 'string') out[key] = input[key] as string
      return out
    }
    return setDirectorSettings({
      ...(provider === 'auto' || provider === 'ollama' || provider === 'openai' ? { provider } : {}),
      ...(side === 'lmstudio' || side === 'hosted' ? { side } : {}),
      ollama: strings(ollama, ['baseUrl', 'model']),
      openai: strings(openai, ['baseUrl', 'model', 'apiKey'])
    })
  })

  ipcMain.handle('director:complete', async (_e, payload: unknown) => {
    const { system, user, schema, images, maxTokens, think, provider } = (payload ?? {}) as {
      system?: unknown
      user?: unknown
      schema?: unknown
      images?: unknown
      maxTokens?: unknown
      think?: unknown
      provider?: unknown
    }
    if (typeof system !== 'string' || typeof user !== 'string') {
      throw new Error('Directing needs a system prompt and a user prompt')
    }
    if (typeof schema !== 'object' || schema === null) throw new Error('Directing needs a schema')
    return directorComplete({
      system,
      user,
      schema,
      ...(Array.isArray(images) ? { images: images.filter((i): i is string => typeof i === 'string') } : {}),
      ...(typeof maxTokens === 'number' ? { maxTokens } : {}),
      ...(typeof think === 'boolean' ? { think } : {}),
      ...(provider === 'auto' || provider === 'ollama' || provider === 'openai' ? { provider } : {})
    })
  })

  /* ------------------------------------------------------------------ asr */

  // One abort controller per in-flight transcription, so the UI can cancel.
  const transcriptions = new Map<string, AbortController>()

  ipcMain.handle('asr:transcribe', async (_e, payload: unknown) => {
    // No `model` from the window: the model is the app-wide choice, read here (chosenSpeechModel).
    const { assetId, path, language, initialPrompt } = (payload ?? {}) as {
      assetId?: unknown
      path?: unknown
      language?: unknown
      initialPrompt?: unknown
    }
    if (typeof assetId !== 'string' || typeof path !== 'string') {
      throw new Error('Transcription needs an asset id and a file path')
    }
    if (!isLocalAbsolutePath(path)) throw new Error(NOT_A_LOCAL_FILE)

    const controller = new AbortController()
    transcriptions.set(assetId, controller)

    try {
      const result = await getSidecar().request<{
        language: string
        durationMs: number
        model: string
        words: Word[]
      }>(
        SIDECAR_METHODS.transcribe,
        {
          path,
          language: typeof language === 'string' ? language : undefined,
          model: chosenSpeechModel(),
          // The project's vocabulary, as Whisper's prompt — bounded here too,
          // since this is the edge the renderer's data crosses.
          initialPrompt:
            typeof initialPrompt === 'string' && initialPrompt.trim()
              ? initialPrompt.slice(0, VOCABULARY_MAX_CHARS)
              : undefined
        },
        {
          signal: controller.signal,
          onProgress: (progress, message) => {
            getWindow()?.webContents.send('asr:progress', { assetId, progress, message })
          }
        }
      )

      // Segmentation happens here rather than in Python: it is pure, shared with
      // the renderer, and unit-tested without a model in the loop. The number
      // words the transcriber split ("$2" ",500.", "40" "%") are joined first,
      // so the segments, the captions and the graphics all read one word.
      const words = joinSplitNumbers(result.words)
      const transcript: Transcript = {
        assetId,
        language: result.language,
        model: result.model,
        durationMs: result.durationMs,
        words,
        segments: segmentIntoSentences(words)
      }
      return transcript
    } finally {
      transcriptions.delete(assetId)
    }
  })

  ipcMain.handle('asr:cancel', (_e, assetId: unknown) => {
    if (typeof assetId !== 'string') return
    transcriptions.get(assetId)?.abort()
  })

  /*
   * The speech model's own press (docs/CLIPS.md §3a.4, §16.49): a model's
   * status for the button's label, or its fetch on `download: true` exactly,
   * which only the press that showed the size sends. The model is the one the
   * payload names (the Settings row asks after all three), else the chosen
   * one. One fetch at a time, for one model: a press for another while it
   * runs is refused (SPEECH_MODEL_BUSY). Up to 3 GB, so no timeout
   * of main's on the fetch: huggingface_hub 1.31.0 reads each response with
   * its own HF_HUB_DOWNLOAD_TIMEOUT (10 s), which ends a stalled one. Two
   * presses at once share one fetch. With no helper to ask, getSidecar's
   * sentence is the rejection and nothing is spawned. The press's X
   * (`SPEECH_MODEL_CHANNELS.cancel`) aborts the shared fetch: the client sends
   * the helper a cancel, which media.download honours at its next chunk, and
   * every press waiting on it rejects with "Cancelled".
   */
  let speechFetch: { model: SpeechModelName; done: Promise<SpeechModelStatus> } | null = null
  let speechCancel: AbortController | null = null
  ipcMain.handle(SPEECH_MODEL_CHANNELS.model, async (_e, payload: unknown) => {
    const request = speechModelRequest(payload)
    const model = request.model ?? chosenSpeechModel()
    const helper = getSidecar()
    if (!request.download) return helper.request<SpeechModelStatus>(SIDECAR_METHODS.asrModel, { model }, { timeoutMs: 30_000 })
    if (speechFetch && speechFetch.model !== model) throw new Error(SPEECH_MODEL_BUSY)
    if (!speechFetch) {
      const controller = new AbortController()
      speechCancel = controller
      const done = helper
        .request<SpeechModelStatus>(SIDECAR_METHODS.asrModel, { model, download: true }, {
          signal: controller.signal,
          onProgress: (progress, message) => {
            const update: SpeechModelProgress = { progress, ...(message !== undefined ? { message } : {}), model }
            getWindow()?.webContents.send(SPEECH_MODEL_CHANNELS.progress, update)
          }
        })
        .finally(() => {
          if (speechFetch?.done === done) speechFetch = null
          if (speechCancel === controller) speechCancel = null
        })
      speechFetch = { model, done }
    }
    return speechFetch.done
  })
  ipcMain.handle(SPEECH_MODEL_CHANNELS.cancel, () => {
    speechCancel?.abort()
  })

  /*
   * The subject finder's own press (shared/subjectModel.ts, the first-run
   * setup card's fifth row), shaped exactly as the speech model's above: its
   * status for the button's label, or its fetch on `download: true` exactly,
   * which only the press that showed the size sends. The page chooses nothing
   * else (subjectModelRequest refuses any other key). One fetch at a time: two
   * presses share it. About 115 MB, so no timeout of main's on the fetch, as
   * the speech model's: huggingface_hub's own read timeout ends a stalled one.
   * The press's X (`SUBJECT_MODEL_CHANNELS.cancel`) aborts it: the client sends
   * the helper a cancel, which media.download honours at its next chunk.
   * With no helper to ask, getSidecar's sentence is the rejection.
   */
  let subjectFetch: Promise<ModelStatus> | null = null
  let subjectCancel: AbortController | null = null
  ipcMain.handle(SUBJECT_MODEL_CHANNELS.model, async (_e, payload: unknown) => {
    const request = subjectModelRequest(payload)
    const helper = getSidecar()
    if (!request.download) return helper.request<ModelStatus>(SIDECAR_METHODS.salientModel, {}, { timeoutMs: 30_000 })
    if (!subjectFetch) {
      const controller = new AbortController()
      subjectCancel = controller
      const done = helper
        .request<ModelStatus>(SIDECAR_METHODS.salientModel, { download: true }, {
          signal: controller.signal,
          onProgress: (progress, message) => {
            const update: SubjectModelProgress = { progress, ...(message !== undefined ? { message } : {}) }
            getWindow()?.webContents.send(SUBJECT_MODEL_CHANNELS.progress, update)
          }
        })
        .finally(() => {
          if (subjectFetch === done) subjectFetch = null
          if (subjectCancel === controller) subjectCancel = null
        })
      subjectFetch = done
    }
    return subjectFetch
  })
  ipcMain.handle(SUBJECT_MODEL_CHANNELS.cancel, () => {
    subjectCancel?.abort()
  })

  /* The person finder's own press, of a quarter of a megabyte (shared/peopleModel.ts, peopleModel.ts). */
  const people = createPeopleModel({ sidecar: getSidecar, onProgress: (update) => getWindow()?.webContents.send(PEOPLE_MODEL_CHANNELS.progress, update) })
  ipcMain.handle(PEOPLE_MODEL_CHANNELS.model, (_e, payload: unknown) => people.model(payload))
  ipcMain.handle(PEOPLE_MODEL_CHANNELS.cancel, () => people.cancel())

  /*
   * The window's ask, answered from the service's last broadcast. It never
   * starts anything: it used to call start(), which while the first hello was
   * still out spawned a second helper (two pids, measured), and on a machine
   * with no pack ran a PATH Python (docs/CLIPS.md §3a.2).
   */
  ipcMain.handle('sidecar:status', () => sidecarStatus())

  /*
   * The AI helper's own presses (docs/CLIPS.md §3a.3, §3a.4): Install,
   * Repair and Update are one job in EXPORT's list; Remove and Check again
   * resolve when done. Each payload is re-validated here.
   */
  ipcMain.handle(HELPER_CHANNELS.install, (_e, payload: unknown) => helper.install(helperInstallRequest(payload)))
  ipcMain.handle(HELPER_CHANNELS.remove, (_e, payload: unknown) => helper.remove(helperRemoveRequest(payload)))
  ipcMain.handle(HELPER_CHANNELS.checkAgain, () => helper.checkAgain())
  ipcMain.handle(HELPER_CHANNELS.modelsBytes, () => helper.modelsBytes())

  /* --------------------------------------------------------------- export */

  ipcMain.handle('render:start', files.exporting(async (_e, payload: unknown) => {
    const request = payload as ExportRequest
    if (!request?.project || typeof request.outputPath !== 'string') {
      throw new Error('Export is missing a project or an output path')
    }
    // Main moves the finished file over this name and removes its temporary beside it: a file of this computer only (SECURITY.md §13 rule 1).
    if (!isLocalAbsolutePath(request.outputPath)) throw new Error(NOT_A_LOCAL_FILE)
    // Its files are named by it: the shape, before anything else uses it (SECURITY.md §13 rule 3).
    if (!isExportId(request.exportId)) throw new Error(SOMETHING_WENT_WRONG)
    // The caption list ffmpeg reads with `-safe 0` is only the one main wrote for this export (SECURITY.md §11).
    if (request.captionOverlay && request.captionOverlay.listPath !== captionListPath(request.exportId)) throw new Error(SOMETHING_WENT_WRONG)
    /*
     * A preparation no export holds goes now: one the person stopped, or one
     * whose start failed. The page prepares one export at a time, so nothing
     * but this export's own and the queued or running ones' is being written
     * or read (render/exportPrep.ts).
     */
    await removeOtherPreparations(app.getPath('userData'), heldPreparations(request.exportId, queue.list(), preparations))

    // Steady's motion files are read by the analysis below: never while the launch sweep may be removing an old one.
    await idleCaches.steady

    const canvas = request.canvas ?? {
      width: request.project.settings.width,
      height: request.project.settings.height
    }

    /*
     * Captions take one path or the other, never both.
     *
     * A track the renderer's route sent to the canvas (a look libass cannot
     * draw, caption looks in turn, or a shaped script) arrives already baked, and burning the same
     * words in again with libass would render every caption twice, on top of
     * itself. No overlay is libass: a plain track, or a bake that failed or
     * drew nothing (captions.ts `captionsForExport`, where a test reaches it).
     */
    const captions = await captionsForExport(request.project, canvas, request.captionOverlay)

    // Everything the executor needs is resolved BEFORE the job is queued: the
    // queue pumps synchronously, so anything still being awaited here would not
    // exist by the time the render starts.
    const options: RenderOptions = {
      project: request.project,
      outputPath: request.outputPath,
      canvas: request.canvas,
      crf: request.crf,
      preset: request.preset,
      encode: request.encode,
      range: request.range,
      // Asked only when something is keyed: the probe is one tiny encode, but
      // an export with no key has no reason to wait for it.
      keyScale: request.project.clips.some((c) => c.key) ? await keyDistanceScale() : undefined,
      // Steady clips' motion analysis, kept between exports (render/steady.ts).
      steadyDir: join(app.getPath('userData'), 'steady'),
      subtitlesPath: captions?.subtitlesPath,
      fontsDir: captions?.fontsDir,
      captionOverlay: request.captionOverlay,
      resolveAsset: resolveAssetFile,
      extraTransitions: await getMaskTransitions(),
      // The graph's script goes beside the captions' .ass (captions.ts).
      tempDir: join(app.getPath('userData'), 'tmp')
    }

    /*
     * Asked here, right before the job is queued, with no await between: an
     * export writes a temporary and moves it over its name at the end, so the
     * save dialog cannot see a name another export is still writing
     * (renderJob.ts `outputInUse`).
     */
    if (outputInUse(request.outputPath, queue.list())) {
      await captions?.cleanup()
      await removePreparation(app.getPath('userData'), request.exportId)
      throw new Error(PLAIN_EXPORT_NAME_IN_USE)
    }

    return queue.add(
      {
        presetId: 'render',
        input: request.project.name,
        inputName: basename(request.outputPath),
        output: request.outputPath,
        params: {}
      },
      (id) => {
        renders.set(id, options)
        if (captions) cleanups.set(id, captions.cleanup)
        preparations.set(id, request.exportId)
      }
    )
  }))

  /*
   * Which encoders work HERE, probed with the export's own arguments.
   *
   * Listed is not working: on the bundled macOS build `h264_videotoolbox` is in
   * `-encoders` and then fails to open a session. And the Windows binary is a
   * different build that cannot be measured from anywhere but itself. So each
   * candidate encodes ten real frames, once per launch — see render/encoders.ts.
   */
  ipcMain.handle('render:encoders', () => probeEncoders())

  ipcMain.handle('render:cancel', (_e, id: unknown) => {
    if (typeof id !== 'string') throw new Error('Cancel expects a job id')
    // One X button for both kinds of job. Cancelling an id a queue does not
    // hold is a no-op, so both can simply be asked.
    queue.cancel(id)
    downloads.cancel(id)
    reframe.cancel(id)
    helper.cancel(id)
  })

  ipcMain.handle('graphics:selftest', () => runGraphicsSelfTest())

  ipcMain.handle('jobs:list', () => allJobs())
  ipcMain.handle('jobs:clearFinished', () => {
    queue.clearFinished()
    downloads.clearFinished()
    // Its queue's finished jobs, and the requests and tracks kept beside them.
    reframe.clearFinished()
    helper.clearFinished()
    for (const id of renders.keys()) {
      if (!queue.list().some((j) => j.id === id)) renders.delete(id)
    }
    for (const id of ingests.keys()) {
      if (!downloads.list().some((j) => j.id === id)) ingests.delete(id)
    }
  })

  /* --------------------------------------------------------------- ingest */

  ipcMain.handle('ingest:status', () => ytDlpStatus())

  ipcMain.handle('ingest:start', (_e, payload: unknown) => {
    // Everything is re-validated (ingest/start.ts): the renderer proposes,
    // main decides what is actually spawned — and a Clip it job's words and
    // credit are checked field by field, never a path.
    const { link, request, clip } = startRequest(payload)

    return downloads.add(
      {
        presetId: 'ingest',
        input: link.url,
        inputName: link.kind === 'youtube' ? `YouTube · ${link.videoId}` : link.url,
        // The final path is unknown until yt-dlp says; the folder is what the
        // "reveal" button can honestly point at meanwhile.
        output: downloadsDir(),
        params: {}
      },
      (id) => ingests.set(id, { request, outcome: null, clip })
    )
  })

  /*
   * A link's metadata and its caption tracks, without the media (CLIPS.md
   * §3b.1, §7.1). Plain invokes rather than jobs: a job with presetId
   * 'ingest' is collected by the renderer and placed as media, and neither of
   * these is media. One run per link key and kind at a time (`linkRuns`,
   * above), each with its own AbortController and a time bound; yt-dlp is
   * found or fetched first.
   */
  const linkMeta = metaHandler(linkRuns, linkTool)
  const linkCaptions = captionsHandler(linkRuns, linkTool)

  ipcMain.handle('ingest:meta', (_e, payload: unknown) => linkMeta(payload))
  ipcMain.handle('ingest:captions', (_e, payload: unknown) => linkCaptions(payload))

  /*
   * One caption track a fetch kept, read again — for a Clip it job collected
   * after a reload took the renderer's transcript (CLIPS.md §3b.4). The
   * renderer names the link key and the track key; both are checked against
   * the patterns the fetch wrote the file under, and the path is built here.
   */
  const captionTrack = captionTrackHandler()
  ipcMain.handle('ingest:captionTrack', (_e, payload: unknown) => captionTrack(payload))

  /*
   * "Transcribe with Whisper" for a link (the clip maker's lane 2, piece 3;
   * ingest/listen.ts): the owner's press downloads the link's sound only,
   * the AI helper transcribes it with the speech model chosen in Settings
   * and the project's Listen for words, and the sound is removed however it
   * ends. The gate — the helper able to transcribe, the chosen model on disk
   * — is asked BEFORE anything is downloaded; the model is never fetched
   * here (only the speech model's own sized press does that). A link run, so
   * a quit aborts it with the others (`abortLinkRuns`).
   */
  const listen = listenHandler(linkRuns, {
    findTool: linkTool,
    ready: async (signal) => {
      const helper = getSidecar()
      /** Why the helper cannot transcribe, in its own plain words, or null when it can. */
      const cannot = (): string | null => {
        const status = sidecarStatus()
        return helperCan(status, SIDECAR_METHODS.transcribe) ? null : (helperStatusReason(status) ?? HELPER_NOT_INSTALLED)
      }
      let model: SpeechModelStatus
      try {
        // Under the press's own signal: a Stop while the helper starts or answers ends the ask at once.
        model = await helper.request<SpeechModelStatus>(SIDECAR_METHODS.asrModel, { model: chosenSpeechModel() }, { signal, timeoutMs: 30_000 })
      } catch (err) {
        // A helper whose speech module was withdrawn says why in plain words, not as a raw "method not found".
        const why = signal.aborted ? null : cannot()
        throw why ? new Error(why) : err
      }
      const why = cannot()
      if (why) throw new Error(why)
      if (model.present !== true) throw new Error(SPEECH_MODEL_NOT_DOWNLOADED)
    },
    transcribe: (request, signal, onProgress) =>
      getSidecar().request<HeardWords>(
        SIDECAR_METHODS.transcribe,
        { path: request.path, model: chosenSpeechModel(), initialPrompt: request.initialPrompt },
        { signal, onProgress: (progress) => onProgress(progress) }
      ),
    onProgress: (update) => getWindow()?.webContents.send(LISTEN_CHANNELS.progress, update)
  })
  ipcMain.handle(LISTEN_CHANNELS.listen, (_e, payload: unknown) => listen.listen(payload))
  ipcMain.handle(LISTEN_CHANNELS.cancel, (_e, payload: unknown) => listen.cancel(payload))
  // What a quit mid-press left (no press can be running yet): swept once, now.
  void (async () => sweepAllListen(join(app.getPath('userData'), 'url')))().catch(() => undefined)

  /**
   * The finished download as an asset. Pulled by the renderer once the job
   * reads `done`, rather than pushed, so a reload between the two does not
   * lose it — and handed back ONCE, so a reload after it does not land it
   * again: the second pull answers `{ alreadyCollected: true }`
   * (`collectDownload`, shared/ingest/collect.ts).
   */
  const readDownload = async (path: string, name: string, fps: number): Promise<MediaAsset> => {
    const { ok, failed } = await probeMany([path])
    if (ok.length === 0) throw new Error(failed[0]?.error ?? 'Could not read the downloaded file')
    return toAsset({ ...ok[0], name }, fps)
  }
  ipcMain.handle('ingest:collect', (_e, payload: unknown) => {
    return collectDownload(ingests, payload, readDownload)
  })

  /* -------------------------------------------------------------- reframe */

  /*
   * The reframe's analysis (docs/CLIPS.md §4.7; shared/reframe/job.ts is the
   * contract). `analyse` re-validates and queues; `collect` is PULLED, like
   * ingest:collect, so a reload mid-job loses nothing, and hands a track back
   * once; `faceModel` is the dock's question before any press, and the fetch
   * the press starts — `download: true` exactly, never otherwise.
   */
  ipcMain.handle(REFRAME_CHANNELS.analyse, (_e, payload: unknown) => reframe.analyse(payload))
  ipcMain.handle(REFRAME_CHANNELS.collect, (_e, payload: unknown) => reframe.collect(payload))
  ipcMain.handle(REFRAME_CHANNELS.faceModel, (_e, payload: unknown) => reframe.faceModel(payload))

  ipcMain.handle('dialog:exportPath', async (_e, suggested: unknown) => {
    const window = getWindow()
    if (!window) return null
    const path = typeof suggested === 'string' ? suggested : 'export.mp4'
    // The suggested name's own container first, so the dialog opens on it.
    const mp4 = { name: 'MP4 video', extensions: ['mp4'] }
    const mov = { name: 'QuickTime movie', extensions: ['mov'] }
    const result = await dialog.showSaveDialog(window, {
      title: 'Export video',
      defaultPath: path,
      filters: /\.mov$/i.test(path) ? [mov, mp4] : [mp4, mov]
    })
    return result.canceled ? null : (result.filePath ?? null)
  })

  /* -------------------------------------------------------------- project */

  /**
   * Write, then rename.
   *
   * A partial file where a project used to be is worse than no file: it opens,
   * it parses as far as the truncation, and what it loses is silent. `rename`
   * within one directory is atomic on both platforms, so the project file is
   * either the old one or the new one and never half of either.
   *
   * The temp name carries the process id: two windows autosaving the same
   * project at the same moment would otherwise race on one temp file and each
   * rename the other's half-written bytes into place.
   */
  const writeAtomic = async (target: string, text: string): Promise<void> => {
    const temp = `${target}.${process.pid}.tmp`
    await writeFile(temp, text, 'utf8')
    try {
      await rename(temp, target)
    } catch (err) {
      await unlink(temp).catch(() => undefined)
      throw err
    }
  }

  /* ------------------------------------------------------------ settings */

  /**
   * The person's settings rather than the project's — export presets today,
   * and whatever else outlives a project later.
   *
   * The file is main/store.ts's, and so is the reading and writing of it: one
   * owner, so a Director save cannot drop the presets and a preset save cannot
   * race the Director. The window sees and writes only its own half. The
   * hosted keys are in the other half and never cross here — not even on the
   * way back from a write.
   */
  ipcMain.handle('settings:get', () => rendererSettings())

  ipcMain.handle('settings:set', (_e, payload: unknown) => {
    const { key, value } = (payload ?? {}) as { key?: unknown; value?: unknown }
    if (typeof key !== 'string' || !key) throw new Error('Expected a settings key')
    // The speech model choice is read by main (chosenSpeechModel): only one of the three names is written.
    if (key === SPEECH_MODEL_SETTING && !isSpeechModelName(value)) throw new Error(`There is no speech model ${JSON.stringify(value)}`)
    return setRendererSetting(key, value)
  })

  /* ------------------------------------------------- creator looks (step 7) */

  /**
   * Export a saved look (docs/CLIPS.md §10, shared/look.ts): the user's own
   * Save dialog, then the look's file written atomically. What is written is
   * the payload read as a stranger's look and serialised again, so only a
   * look's own fields reach the disk whatever the window sent. Answers the
   * file's NAME (never its folder), or null when the dialog was cancelled.
   */
  ipcMain.handle(LOOK_CHANNELS.export, async (_e, payload: unknown) => {
    const read = parseLook(payload)
    if (!read.ok) throw new Error(read.reason)
    const window = getWindow()
    if (!window) return null
    const result = await dialog.showSaveDialog(window, {
      title: 'Export look',
      defaultPath: `${lookFileBase(read.look.name)}.${LOOK_EXTENSION}`,
      filters: [{ name: 'Look', extensions: [LOOK_EXTENSION] }]
    })
    if (result.canceled || !result.filePath) return null
    try {
      await writeAtomic(result.filePath, serializeLook(read.look))
    } catch {
      throw new Error(LOOK_EXPORT_FAILED)
    }
    return basename(result.filePath)
  })

  /**
   * Import a look: the user's own Open dialog, the size by `stat` BEFORE any
   * read (a file past LOOK_FILE_MAX_BYTES is never read), then the text read
   * as a stranger's (`readLookText`: parsed inside a guard, then
   * `parseLook`). A cancelled dialog is null, never an error; a refusal is
   * an answer with a plain reason that carries nothing of the file.
   */
  ipcMain.handle(LOOK_CHANNELS.import, async (): Promise<LookRead | null> => {
    const window = getWindow()
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Import look',
      properties: ['openFile'],
      filters: [
        { name: 'Look', extensions: [LOOK_EXTENSION] },
        { name: 'All files', extensions: ['*'] }
      ]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const target = result.filePaths[0]
    let text: string
    try {
      // Only a regular file: a link to /dev/zero or a named pipe reports size
      // 0, and reading one would fill main's memory or never return.
      const s = await stat(target)
      if (!s.isFile()) return { ok: false, reason: LOOK_NOT_A_LOOK }
      const tooLarge = lookSizeRefusal(s.size)
      if (tooLarge) return { ok: false, reason: tooLarge }
      const read = await readLookBytes(target)
      if (read === 'not-a-file') return { ok: false, reason: LOOK_NOT_A_LOOK }
      if (read === 'too-large') return { ok: false, reason: LOOK_TOO_LARGE }
      text = read
    } catch {
      return { ok: false, reason: LOOK_UNREADABLE }
    }
    return readLookText(text)
  })

  /* ------------------------------------------------- autosave & recovery */

  ipcMain.handle('project:autosave', async (_e, payload: unknown) => {
    const { project, path, decisions } = (payload ?? {}) as {
      project?: Project
      path?: unknown
      decisions?: DecisionRecord[]
    }
    if (!project) return null

    const dir = autosaveDir()
    const name = autosaveName(project.id ?? 'untitled')
    // The copy the close question's Don't Save deleted is not written back.
    if (name === refusedAutosave) return null
    await mkdir(dir, { recursive: true })
    const target = join(dir, name)
    const file = serializeProject(project, { appVersion: app.getVersion(), decisions })
    await writeAtomic(
      target,
      JSON.stringify({ ...file, autosave: { projectPath: typeof path === 'string' ? path : null } })
    )
    // Deleted while this one was being written: delete it again.
    if (name === refusedAutosave) {
      await unlink(target).catch(() => undefined)
      return null
    }
    return target
  })

  /**
   * Autosaves that hold work the saved file does not.
   *
   * Read at launch, before anything is opened. A file that cannot be parsed is
   * skipped rather than thrown: one corrupt autosave must not stop the app
   * offering the other three, and it certainly must not stop the app starting.
   */
  ipcMain.handle('project:recoveries', async () => {
    const dir = autosaveDir()
    let names: string[] = []
    try {
      names = await readdir(dir)
    } catch {
      return []
    }

    const records: AutosaveRecord[] = []
    for (const name of names) {
      if (!name.endsWith('.forge.json')) continue
      const file = join(dir, name)
      try {
        const raw = JSON.parse(await readFile(file, 'utf8')) as {
          project?: { id?: string; name?: string }
          autosave?: { projectPath?: string | null }
        }
        const id = raw.project?.id
        if (!id) continue
        const savedAt = (await stat(file)).mtimeMs
        const projectPath = raw.autosave?.projectPath ?? null
        const projectSavedAt = projectPath
          ? await stat(projectPath).then((st) => st.mtimeMs, () => null)
          : null
        records.push({
          projectId: id,
          file,
          savedAt,
          projectPath,
          projectSavedAt,
          name: raw.project?.name || 'Untitled'
        })
      } catch {
        // A half-written or hand-edited autosave is not a reason to offer
        // nothing; it is a reason to skip this one.
      }
    }
    return worthRecovering(records)
  })

  /** Take a recovery: read it back as an ordinary project file. */
  ipcMain.handle('project:recover', async (_e, file: unknown) => {
    if (typeof file !== 'string') throw new Error('Expected an autosave path')
    const raw = JSON.parse(await readFile(file, 'utf8')) as { autosave?: { projectPath?: string } }
    const parsed = deserializeProject(raw)
    // What the app drew for it, made here as on open: an autosave can meet a picture a copy drew over (openCards.ts).
    await primePacks().catch(() => undefined)
    await idleCaches.films
    parsed.project = await withPrintsHere(await drawOwnPictures(parsed.project), cutter)
    // An older autosave's Library items, marked as on open (docs/BETA.md R2 item 2).
    parsed.project = { ...parsed.project, assets: markLibraryAssets(parsed.project.assets, libraryRoots()) }
    return { ...parsed, path: raw.autosave?.projectPath ?? null }
  })

  /** Clear an autosave once its work is safely in the real file. */
  ipcMain.handle('project:clearAutosave', async (_e, projectId: unknown) => {
    if (typeof projectId !== 'string') return
    await unlink(join(autosaveDir(), autosaveName(projectId))).catch(() => undefined)
  })

  /*
   * The close question, asked before the page replaces a project that has
   * changes (File > Open, Open Recent, New Project's Start, Recover): the
   * close guard's own words (shared/leaveWords.ts). It takes nothing from the
   * page and touches no file; the page saves, or not, by the answer.
   */
  ipcMain.handle('project:askSave', async (): Promise<LeaveAnswer> => {
    const window = getWindow()
    if (!window) return 'cancel'
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning',
      buttons: [...SAVE_QUESTION.buttons],
      defaultId: SAVE_QUESTION.defaultId,
      cancelId: SAVE_QUESTION.cancelId,
      message: SAVE_QUESTION.message,
      detail: SAVE_QUESTION.detail
    })
    return leaveAnswer(response)
  })

  ipcMain.handle('project:save', async (_e, payload: unknown) => {
    const { project, path, decisions, forceDialog } = (payload ?? {}) as {
      project?: Project
      path?: unknown
      decisions?: DecisionRecord[]
      forceDialog?: boolean
    }
    if (!project) throw new Error('Nothing to save')

    let target = forceDialog === true ? null : typeof path === 'string' ? path : null
    if (!target) {
      const window = getWindow()
      if (!window) return null
      const result = await dialog.showSaveDialog(window, {
        title: 'Save project',
        defaultPath: `${project.name || 'Untitled'}.forge`,
        filters: [{ name: `${APP_NAME} project`, extensions: ['forge'] }]
      })
      if (result.canceled || !result.filePath) return null
      target = result.filePath
    }

    // A project still at the default name takes the file's (Round 4 item 17); the renderer's markSaved shows the same.
    const file = serializeProject({ ...project, name: nameAfterSave(typeof project.name === 'string' ? project.name : '', target) }, {
      appVersion: app.getVersion(),
      decisions,
      // Told where it is going, so each asset underneath records its own place
      // relative to the project — which is what lets the folder be moved.
      projectDir: dirname(target)
    })
    // Atomic here too: a crash mid-save used to be able to leave a truncated
    // project where a whole one had been.
    await writeAtomic(target, JSON.stringify(file, null, 2))
    app.addRecentDocument(target)
    return target
  })

  ipcMain.handle('project:open', async (_e, path: unknown) => {
    let target = typeof path === 'string' ? path : null
    if (!target) {
      const window = getWindow()
      if (!window) return null
      const result = await dialog.showOpenDialog(window, {
        properties: ['openFile'],
        filters: [{ name: `${APP_NAME} project`, extensions: ['forge'] }]
      })
      if (result.canceled || result.filePaths.length === 0) return null
      target = result.filePaths[0]
    }

    const raw = await readFile(target, 'utf8')
    const file = deserializeProject(JSON.parse(raw))

    /*
     * Drop depth bakes whose plane files are gone.
     *
     * The bakes live in a cache directory, not beside the project, so clearing
     * that cache (or opening the project on another machine) leaves the map
     * pointing at nothing. Left in place the render fails with "No such file";
     * dropped here, the clip quietly falls back to a flat move and the user can
     * re-bake, which is cheap because the cache is keyed by content.
     */
    // Which photos lost their bake, for the one notice the page shows after the open (flatDepth.ts).
    const dropped: string[] = []
    if (file.project.parallax) {
      const surviving: NonNullable<Project['parallax']> = {}
      for (const [assetId, bake] of Object.entries(file.project.parallax)) {
        const present = await Promise.all(
          bake.layers.map((layer) =>
            access(layer.file).then(
              () => true,
              () => false
            )
          )
        )
        if (present.every(Boolean)) surviving[assetId] = bake
        else dropped.push(assetId)
      }
      file.project = { ...file.project, parallax: surviving }
    }

    /*
     * Find every asset, or say which one is missing.
     *
     * Absolute first, then relative to the project file, then the folders this
     * project has already found media in. Whatever still resolves to nothing is
     * marked `offline` — a runtime mark, never saved — so the pool, the preview
     * and the timeline can all show it rather than each quietly rendering
     * black.
     */
    const projectDir = dirname(target)
    const searchFolders = searchFoldersOf(file.project.assets, libraryRoots())

    /*
     * A self-drawn asset (size 0) has no file to find: text cards, colour
     * cards and clippings are baked into the app's own cache and re-baked on
     * demand; marking one offline would put a red card over a caption that
     * draws itself perfectly well. Everything else: found, remade (a converted
     * still whose copy the cache lost), or marked offline — imports.ts.
     */
    const ownFolders = appFolders()
    const propsDir = appPropsDir()
    file.project = {
      ...file.project,
      assets: await Promise.all(
        file.project.assets.map((asset) => locateAsset(asset, projectDir, searchFolders(asset), undefined, ownFolders, propsDir))
      )
    }
    /*
     * What the app itself drew for this project (titles, colour cards,
     * adjustment layers, emoji, the built-in looks), made on this computer
     * from what the project says (openCards.ts; docs/POLISH.md Round 10). The
     * packs first: an open at launch must read the installed Library.
     */
    await primePacks().catch(() => undefined)
    file.project = await drawOwnPictures(file.project)
    // And its printed pictures, from the photos found above (openPrints.ts).
    await idleCaches.films
    file.project = await withPrintsHere(file.project, cutter)
    // An older project's Library items, marked as 'assets:place' marks them now (docs/BETA.md R2 item 2).
    file.project = { ...file.project, assets: markLibraryAssets(file.project.assets, libraryRoots()) }

    app.addRecentDocument(target)
    const { flatDepth, behindLost } = countFlatDepth(file.project, dropped)
    return { path: target, ...file, ...(flatDepth > 0 ? { flatDepth, behindLost } : {}) }
  })

  /**
   * Relink: point a project's missing media at files that exist.
   *
   * One file for one asset, or a folder for all of them — the folder case is
   * what matters, because a project arrives with a hundred clips missing and
   * relinking them one at a time is not a feature anyone would use.
   */
  ipcMain.handle('project:relink', async (_e, payload: unknown) => {
    const { assets, assetId, side } = (payload ?? {}) as {
      assets?: { id: string; path: string; size: number }[]
      assetId?: string
      side?: unknown
    }
    if (!Array.isArray(assets) || assets.length === 0) return {}
    const window = getWindow()
    if (!window) return {}

    if (assetId) {
      const asset = assets.find((a) => a.id === assetId)
      const result = await dialog.showOpenDialog(window, {
        title: `Find ${asset ? basename(asset.path) : 'this file'}`,
        properties: ['openFile'],
        filters: [{ name: 'Media', extensions: [...ALL_EXTENSIONS] }]
      })
      if (result.canceled || result.filePaths.length === 0) return {}
      // A share's file is refused in its own words (B5): relinked, it would play and then not export.
      if (!isLocalAbsolutePath(result.filePaths[0])) throw new Error(NOT_A_LOCAL_FILE)
      return withPrintsOf(await relinkable({ [assetId]: result.filePaths[0] }), assets, side, cutter)
    }

    const result = await dialog.showOpenDialog(window, {
      title: 'Find the folder holding this project\u2019s media',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return {}
    const folder = result.filePaths[0]
    if (!isLocalAbsolutePath(folder)) throw new Error(NOT_A_LOCAL_FILE)

    /*
     * One level of subfolders as well as the folder itself.
     *
     * Footage is usually in `clips/` and `audio/` beside the project rather
     * than loose, and asking the user to relink twice for that is asking them
     * to know how the app searches. Not recursive beyond that: a pointed-at
     * home directory would take minutes and find the wrong files.
     */
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    const files: { path: string; size: number }[] = []
    const scan = async (dir: string): Promise<void> => {
      const found = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of found) {
        if (!entry.isFile()) continue
        const full = join(dir, entry.name)
        const size = await stat(full).then((st) => st.size, () => -1)
        if (size >= 0) files.push({ path: full, size })
      }
    }
    await scan(folder)
    for (const entry of entries) {
      if (entry.isDirectory()) await scan(join(folder, entry.name))
    }

    // A still ffmpeg cannot read is converted before it is handed back, as on import.
    return withPrintsOf(await relinkable(matchByName(assets, files)), assets, side, cutter)
  })

  /* ---------------------------------------------------------------- shell */

  ipcMain.handle('shell:reveal', (_e, path: unknown) => {
    // A file on this computer only: showing a share's file reaches out to that host (security review B5).
    if (isLocalAbsolutePath(path)) shell.showItemInFolder(path)
  })

  // No 'open any path' channel: the page never needed one, and a page that got in could have opened anything with it (security review B2).

  /* ---------------------------------------------- Help > Report a Problem */

  /*
   * The card's three calls (src/main/report.ts). The page hands over only its
   * message, its email and the log switch, each read as a stranger's; the
   * address and the log lines are main's own. Opening the card sends nothing.
   */
  ipcMain.handle(REPORT_CHANNELS.preview, () => reportPreview(reportDeps()))
  ipcMain.handle(REPORT_CHANNELS.send, (_e, input: unknown) => sendReport(input, reportDeps()))
  ipcMain.handle(REPORT_CHANNELS.copy, (_e, input: unknown) => copyReport(input, reportDeps()))

  // The contact card's Copy. Nothing the page sends is read: what is copied is this one address.
  ipcMain.handle(CONTACT_COPY, () => clipboard.writeText(CONTACT_ADDRESS))

  /* ----------------------------------------------------------- the Notepad */

  /*
   * What crosses is the pad and a code, never a path and never a cause. A
   * change is read as a stranger's (shared/notepad.ts `changeFrom`), and one
   * that is none throws a fixed sentence: a failed channel's words are logged.
   */
  ipcMain.handle(PAD_CHANNELS.read, (): PadAnswer => options.notepad?.read() ?? { pad: emptyPad(), problem: 'unread', firstDay: 1 })
  ipcMain.handle(PAD_CHANNELS.put, (_e, change: unknown) => options.notepad?.put(change) ?? 'unread')

  /* --------------------------------------------------- the phone, Telegram */

  /*
   * What crosses to the page is a PhoneStatus and nothing else, never the key.
   * A press answers nothing and is pushed as `phone:changed`: a state that came
   * back both ways could land older over newer. One that fails says ONE fixed
   * sentence, whatever was thrown: a failed channel's words are logged, and
   * Telegram's address, which a failed request names, has the key in it.
   */
  const phonePress = (channel: string, run: (phone: PhoneDesk, given: unknown) => unknown): void =>
    ipcMain.handle(channel, async (_e, given: unknown): Promise<void> => {
      try {
        if (options.phone) await run(options.phone, given)
      } catch {
        throw new Error(PHONE_FAILED)
      }
    })
  ipcMain.handle(PHONE_STATUS, (): PhoneStatus => options.phone?.status() ?? { is: 'closed' })
  phonePress(PHONE_CONNECT, (phone, pasted) => phone.connect(typeof pasted === 'string' ? pasted.slice(0, PASTED_MAX) : ''))
  phonePress(PHONE_DIGITS, (phone) => phone.newDigits())
  phonePress(PHONE_CANCEL, (phone) => phone.cancel())
  phonePress(PHONE_STAY, (phone, on) => phone.setStay(on === true))
  phonePress(PHONE_DISCONNECT, (phone) => phone.disconnect())

  /* ------------------------------------------------------ the update notice */

  /*
   * The Settings row's and the bar's calls (src/main/update.ts). The page
   * hands main a switch's on or off and nothing else: never an address and
   * never a version (Later puts off the version main itself offered). Only
   * `check` reaches the network, and only to UPDATE_FILE_ADDRESS.
   */
  ipcMain.handle(UPDATE_CHANNELS.state, (): UpdateState => ({ version: app.getVersion(), notice: updateSettings().notice }))
  ipcMain.handle(UPDATE_CHANNELS.notice, (_e, on: unknown) => {
    if (typeof on !== 'boolean') throw new Error('Expected the switch on or off')
    setSettings({ updates: { ...updateSettings(), notice: on } })
    return on
  })
  ipcMain.handle(UPDATE_CHANNELS.check, () => checkForUpdate(updateDeps()))
  ipcMain.handle(UPDATE_CHANNELS.later, () => {
    const version = laterUpdate()
    if (version !== null) setSettings({ updates: { ...updateSettings(), later: version } })
  })

  return queue
}

/** The update notice's saved switch and Later, as main's store holds them (on, nothing put off, by default). */
export function updateSettings(): { notice: boolean; later: string } {
  const saved = getSettings().updates
  return { notice: saved?.notice !== false, later: saved?.later ?? '' }
}

/** What the update check reads and asks: the app's own version and Node's fetch. */
export function updateDeps(): UpdateDeps {
  return {
    version: () => app.getVersion(),
    fetch: (url, init) => fetch(url, init)
  }
}

/** What the report reads and where it goes: the app's own version and system, main's log, Node's fetch, Electron's clipboard. */
function reportDeps(): ReportDeps {
  return {
    version: () => app.getVersion(),
    // Electron's own (electron.d.ts: the host system's real version, not the kernel's on macOS); Node's release where there is none.
    system: () => systemLabel(process.platform, typeof process.getSystemVersion === 'function' ? process.getSystemVersion() : release(), process.arch),
    lines: (n) => lastLogLines(n),
    fetch: (url, init) => fetch(url, init),
    writeClipboard: (text) => clipboard.writeText(text)
  }
}
