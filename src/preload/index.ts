import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Job } from '@shared/types'
import type { CardGradient, CardShape, MediaAsset, ParallaxBake, Project, TextSpec } from '@shared/timeline'
import type { DecisionRecord } from '@shared/project'
import type { LeaveAnswer } from '@shared/leaveWords'
import type { DroppedMedia } from '@shared/dropped'
import type { Transcript } from '@shared/transcript'
import type { ModelStatus } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { LOOK_CHANNELS } from '@shared/lookChannels'
import type { Look, LookRead } from '@shared/look'
import { SPEECH_MODEL_CHANNELS, type SpeechModelName, type SpeechModelProgress, type SpeechModelStatus } from '@shared/asr/speechModel'
import { SUBJECT_MODEL_CHANNELS, type SubjectModelProgress } from '@shared/subjectModel'
import { PEOPLE_MODEL_CHANNELS, type PeopleModelProgress, type PeopleModelRequest } from '@shared/peopleModel'
import {
  CUTOUT_CHANNELS,
  type FilmsRequest,
  type FoundFilm,
  type CutoutCancelRequest,
  type CutoutProgress,
  type FindRequest,
  type FoundPicture,
  type PrintRequest,
  type PrintedPicture
} from '@shared/cutoutCalls'
import {
  SPLIT_CHANNELS,
  type SplitCancelRequest,
  type SplitModelRequest,
  type SplitProgress,
  type SplitRunRequest,
  type SplitRunResult
} from '@shared/splitModel'
import { LEVELS_CHANNELS, type LevelsRequest } from '@shared/levels'
import { VIDEO_CUTS_CHANNELS, type VideoCutsProgress, type VideoCutsRequest, type VideoLook } from '@shared/videoCuts'
import type {
  FaceModelProgress,
  FaceModelRequest,
  ReframeAnalyseRequest,
  ReframeCollectResult
} from '@shared/reframe/job'
import type { AssetCatalog } from '@shared/assets/catalog'
import type { PackListing } from '@shared/assets/pack'
import type { TransitionDef } from '@shared/transitions/registry'
import type { EncodeSpec, EncoderId } from '@shared/render/encode'
import type { FrameRange } from '@shared/render/exportShape'
import type { MusicAnalysis } from '@shared/automation/cutPlan'
import type { FootageRequest } from '@shared/render/moment'
import type { Measure } from '@shared/director/gate'
import type { IngestRequest, LinkMeta } from '@shared/ingest/args'
import type { CaptionFetch } from '@shared/ingest/captions'
import type { LinkClip } from '@shared/ingest/linkClip'
import type { CollectResult } from '@shared/ingest/collect'
import { LISTEN_CHANNELS, type ListenProgress } from '@shared/ingest/listen'
import { CONTACT_COPY } from '@shared/contact'
import { REPORT_CHANNELS, type ReportPreview } from '@shared/report'
import { UPDATE_CHANNELS, type UpdateCheck, type UpdateState } from '@shared/update'
import { PAD_CHANNELS, type PadAnswer, type PadChange, type PadProblem } from '@shared/notepad'
import { FILES_CHANNELS, type AppFilesSizes, type ClearAnswer } from '@shared/appFiles'
import {
  PHONE_CANCEL,
  PHONE_CHANGED,
  PHONE_CONNECT,
  PHONE_DIGITS,
  PHONE_DISCONNECT,
  PHONE_STATUS,
  PHONE_STAY,
  type PhoneStatus
} from '@shared/phone'
import type {
  CompletionRequest,
  CompletionResult,
  LlmProviderChoice,
  LlmStatus,
  OllamaConfig,
  OpenAiConfig,
  PublicDirectorConfig,
  ServerSide
} from '@shared/director/provider'

export interface ProbeResult {
  assets: MediaAsset[]
  failed: { path: string; error: string }[]
}

/** The AI helper's status as main broadcasts it (src/shared/sidecar/status.ts). */
export type SidecarStatusMessage = SidecarStatus

export interface OpenedProject {
  path: string
  project: Project
  decisions: DecisionRecord[]
  savedAt: string
  /** project:open only: photos whose depth layers are not on this computer and that a clip draws as depth (shared/project/flatDepth.ts). */
  flatDepth?: number
  /** project:open only: one of those clips is the front of "Put behind the subject". */
  behindLost?: boolean
}

/**
 * The only bridge between renderer and main. Every entry is an explicit, narrow
 * function — no generic invoke(channel, ...) escape hatch, which would hand the
 * renderer the entire IPC surface.
 */
const api = {
  /**
   * Electron 32 removed File.path; webUtils is the supported replacement and it
   * only exists in the preload, so drag-and-drop has to route through here.
   * Returns '' for anything not backed by a real file on disk.
   */
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),

  probe: (paths: string[], fps: number): Promise<ProbeResult> =>
    ipcRenderer.invoke('media:probe', { paths, fps }),
  /**
   * The file picker for media. `one` (the URL tile's Choose): a single file,
   * videos and sounds listed first; with `sound` too (Best clips' Music, the
   * clip maker's lane 4), sound files only; otherwise several files of any
   * media kind (the Upload tile).
   */
  pickMedia: (options?: { one?: boolean; sound?: boolean }): Promise<string[]> => ipcRenderer.invoke('dialog:pickMedia', options ?? {}),
  /** A drop onto the Upload panel, read in main: each dropped folder's name and media files, the rest as loose files (main/dropFolder.ts). */
  listDropped: (paths: string[]): Promise<DroppedMedia> => ipcRenderer.invoke('media:listDropped', paths),
  /** Choose a .cube 3D LUT. Null when the dialog was cancelled. */
  pickLut: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickLut'),
  /** Looks that ship with the app — the same .cube files, already written. */
  builtInLooks: (): Promise<{ id: string; name: string; description: string; file: string }[]> =>
    ipcRenderer.invoke('looks:list'),

  startRender: (request: {
    project: Project
    outputPath: string
    canvas?: { width: number; height: number }
    crf?: number
    preset?: string
    /** Codec, quality, audio and container; absent is H.264 as it always was. */
    encode?: EncodeSpec
    /** Only these frames of the edit — the in and out points. */
    range?: FrameRange
    /** Styled captions the renderer already drew, to composite in the one pass. */
    captionOverlay?: { listPath: string; y: number; height: number }
    /** This export's id, which names its cards and caption pictures (shared/render/exportId.ts). */
    exportId: string
  }): Promise<Job> => ipcRenderer.invoke('render:start', request),
  /** Which encoders work on this machine — probed once per launch, by encoding. */
  encoders: (): Promise<{ id: EncoderId; ok: boolean; reason?: string }[]> =>
    ipcRenderer.invoke('render:encoders'),
  cancelRender: (id: string): Promise<void> => ipcRenderer.invoke('render:cancel', id),
  listJobs: (): Promise<Job[]> => ipcRenderer.invoke('jobs:list'),
  clearFinished: (): Promise<void> => ipcRenderer.invoke('jobs:clearFinished'),
  graphicsSelfTest: (): Promise<{
    ok: boolean
    transparentFraction: number
    opaqueFraction: number
    bytes: number
    message: string
  }> => ipcRenderer.invoke('graphics:selftest'),

  chooseExportPath: (suggested: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:exportPath', suggested),

  saveProject: (
    project: Project,
    path: string | null,
    decisions: DecisionRecord[],
    forceDialog?: boolean
  ): Promise<string | null> =>
    ipcRenderer.invoke('project:save', { project, path, decisions, forceDialog }),
  openProject: (path?: string): Promise<OpenedProject | null> =>
    ipcRenderer.invoke('project:open', path),

  /**
   * Point missing media at files that exist.
   *
   * With `assetId`, asks for one file; without it, asks for a folder and
   * matches everything in it by name — which is the case that matters, because
   * a project arrives with a hundred clips missing.
   */
  relinkAssets: (
    assets: (Pick<MediaAsset, 'id' | 'path' | 'size' | 'source'> & Partial<Pick<MediaAsset, 'width' | 'height' | 'cutout'>>)[],
    assetId?: string,
    /** The canvas's shorter side: a printed picture is made again with its photo, and its dots go by that. */
    side?: number
  ): Promise<Record<string, string | { path: string; source: string }>> =>
    ipcRenderer.invoke('project:relink', { assets, assetId, side }),

  /* ------------------------------------------------------ voice-over */

  /** Whether the microphone may be opened; asks the system on macOS. */
  microphonePermission: (): Promise<boolean> => ipcRenderer.invoke('voiceover:permission'),
  /** A recorded take, converted to WAV by the main process; returns its path. */
  saveVoiceOver: (bytes: ArrayBuffer, name: string, sampleRate: number): Promise<string> =>
    ipcRenderer.invoke('voiceover:save', { bytes, name, sampleRate }),

  /* --------------------------------------------------------- settings */

  /** Everything that is the person's rather than the project's. */
  getSettings: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('settings:get'),
  setSetting: (key: string, value: unknown): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke('settings:set', { key, value }),

  /* -------------------------------------------- creator looks (step 7) */

  /** Export a saved look through the user's Save dialog: the file's name (never its folder), or null when cancelled. */
  exportLook: (look: Look): Promise<string | null> => ipcRenderer.invoke(LOOK_CHANNELS.export, look),
  /** Import a look through the user's Open dialog: the look with its notes, a plain refusal, or null when cancelled. */
  importLook: (): Promise<LookRead | null> => ipcRenderer.invoke(LOOK_CHANNELS.import),

  /* --------------------------------------------- autosave and recovery */

  autosaveProject: (
    project: Project,
    path: string | null,
    decisions: DecisionRecord[]
  ): Promise<string | null> =>
    ipcRenderer.invoke('project:autosave', { project, path, decisions }),
  /** Autosaves holding work their saved file does not, newest first. */
  recoveries: (): Promise<
    { projectId: string; file: string; savedAt: number; projectPath: string | null; name: string }[]
  > => ipcRenderer.invoke('project:recoveries'),
  recoverProject: (file: string): Promise<OpenedProject | null> =>
    ipcRenderer.invoke('project:recover', file),
  clearAutosave: (projectId: string): Promise<void> =>
    ipcRenderer.invoke('project:clearAutosave', projectId),
  /** The close question, asked before a project with changes is replaced in the window (shared/leaveWords.ts). */
  askSave: (): Promise<LeaveAnswer> => ipcRenderer.invoke('project:askSave'),

  /* ------------------------------------------------------------- menu */

  /**
   * What the menu needs to know to enable its items.
   *
   * A send rather than an invoke: it fires on every selection change and every
   * edit, and nothing waits on the answer.
   */
  reportMenuState: (state: {
    canUndo: boolean
    canRedo: boolean
    hasSelection: boolean
    dirty: boolean
    recording: boolean
    textFocus: boolean
    projectId: string | null
  }): void => {
    ipcRenderer.send('menu:state', state)
  },
  rememberRecent: (path: string): void => {
    ipcRenderer.send('menu:recent', path)
  },
  /** The close guard waits on this before letting the window go. */
  reportSaved: (ok: boolean): void => {
    ipcRenderer.send('project:saved', ok)
  },
  onMenuCommand: (cb: (command: string) => void): (() => void) => {
    const listener = (_e: unknown, command: string): void => cb(command)
    ipcRenderer.on('menu:command', listener)
    return () => ipcRenderer.removeListener('menu:command', listener)
  },
  /** Told when the window enters (true) or leaves (false) full screen. */
  onFullScreen: (cb: (on: boolean) => void): (() => void) => {
    const listener = (_e: unknown, on: boolean): void => cb(on === true)
    ipcRenderer.on('window:fullscreen', listener)
    return () => ipcRenderer.removeListener('window:fullscreen', listener)
  },
  exitFullScreen: (): void => {
    ipcRenderer.send('window:exitFullScreen')
  },
  /*
   * Help > Report a Problem (src/main/report.ts). The page hands over its
   * message, its email and the log switch, nothing else: the log lines and
   * the address are main's. Only `sendReport` reaches the network.
   */
  reportPreview: (): Promise<ReportPreview> => ipcRenderer.invoke(REPORT_CHANNELS.preview),
  sendReport: (input: { message: string; email: string; includeLog: boolean }): Promise<{ ok: true }> =>
    ipcRenderer.invoke(REPORT_CHANNELS.send, input),
  copyReport: (input: { message: string; email: string; includeLog: boolean }): Promise<void> =>
    ipcRenderer.invoke(REPORT_CHANNELS.copy, input),
  /** 3dit's own address on the clipboard (shared/contact.ts). */
  copyContact: (): Promise<void> => ipcRenderer.invoke(CONTACT_COPY),
  /** The Notepad (src/main/notepad.ts): what is in it, and each change as it is typed. */
  readPad: (): Promise<PadAnswer> => ipcRenderer.invoke(PAD_CHANNELS.read),
  /** Null once it is on the disk; else why it is not. */
  putPad: (change: PadChange): Promise<PadProblem | null> => ipcRenderer.invoke(PAD_CHANNELS.put, change),
  /*
   * The phone (Settings > Telegram, src/main/phone/). The key goes in with
   * `phoneConnect` and never comes back. Each press is answered with nothing:
   * what it changed comes as every change does, by `onPhoneChanged`.
   */
  phoneStatus: (): Promise<PhoneStatus> => ipcRenderer.invoke(PHONE_STATUS),
  phoneConnect: (pasted: string): Promise<void> => ipcRenderer.invoke(PHONE_CONNECT, pasted),
  phoneDigits: (): Promise<void> => ipcRenderer.invoke(PHONE_DIGITS),
  phoneCancel: (): Promise<void> => ipcRenderer.invoke(PHONE_CANCEL),
  phoneStay: (on: boolean): Promise<void> => ipcRenderer.invoke(PHONE_STAY, on),
  phoneDisconnect: (): Promise<void> => ipcRenderer.invoke(PHONE_DISCONNECT),
  onPhoneChanged: (cb: (status: PhoneStatus) => void): (() => void) => {
    const listener = (_e: unknown, status: PhoneStatus): void => cb(status)
    ipcRenderer.on(PHONE_CHANGED, listener)
    return () => ipcRenderer.removeListener(PHONE_CHANGED, listener)
  },
  /*
   * The update notice (src/main/update.ts). The page hands main a switch's
   * on or off, nothing else: Later names no version, and the download page
   * comes from main. Only `checkUpdate` reaches the network.
   */
  updateState: (): Promise<UpdateState> => ipcRenderer.invoke(UPDATE_CHANNELS.state),
  setUpdateNotice: (on: boolean): Promise<boolean> => ipcRenderer.invoke(UPDATE_CHANNELS.notice, on),
  checkUpdate: (): Promise<UpdateCheck> => ipcRenderer.invoke(UPDATE_CHANNELS.check),
  updateLater: (): Promise<void> => ipcRenderer.invoke(UPDATE_CHANNELS.later),
  /** Told when the launch check found a newer version (main reads it as a stranger's again on the page's side: readUpdateFound). */
  onUpdateAvailable: (cb: (found: unknown) => void): (() => void) => {
    const listener = (_e: unknown, found: unknown): void => cb(found)
    ipcRenderer.on(UPDATE_CHANNELS.available, listener)
    return () => ipcRenderer.removeListener(UPDATE_CHANNELS.available, listener)
  },
  onMenuOpen: (cb: (path: string) => void): (() => void) => {
    const listener = (_e: unknown, path: string): void => cb(path)
    ipcRenderer.on('menu:open', listener)
    return () => ipcRenderer.removeListener('menu:open', listener)
  },

  assetCatalog: (force?: boolean): Promise<{ catalog: AssetCatalog; root: string; exists: boolean }> =>
    ipcRenderer.invoke('assets:catalog', force),
  assetFileUrl: (relativePath: string): Promise<string> =>
    ipcRenderer.invoke('assets:fileUrl', relativePath),
  assetFontData: (relativePath: string): Promise<ArrayBuffer> =>
    ipcRenderer.invoke('assets:fontData', relativePath),

  /**
   * The downloadable asset packs, with what is installed.
   *
   * `refresh` asks main to look for a newer published list first; without it
   * this answers from what the build shipped knowing about, which is instant
   * and is a complete answer on a machine with no network.
   */
  assetPacks: (refresh?: boolean): Promise<PackListing[]> =>
    ipcRenderer.invoke('assets:packs', refresh),
  /**
   * Fetch and install one, by id — the only thing the renderer chooses. Rejects
   * if it was cancelled, so a caller that cancelled should expect that and not
   * show it as a failure.
   */
  installAssetPack: (id: string): Promise<PackListing> =>
    ipcRenderer.invoke('assets:installPack', id),
  cancelAssetPack: (id: string): Promise<void> => ipcRenderer.invoke('assets:cancelPack', id),
  /** Returns the list again, so the caller does not have to ask twice. */
  removeAssetPack: (id: string): Promise<PackListing[]> =>
    ipcRenderer.invoke('assets:removePack', id),

  onPackProgress: (
    cb: (update: { id: string; progress: number | null; message: string }) => void
  ): (() => void) => {
    const listener = (
      _e: unknown,
      update: { id: string; progress: number | null; message: string }
    ): void => cb(update)
    ipcRenderer.on('assets:packProgress', listener)
    return () => ipcRenderer.removeListener('assets:packProgress', listener)
  },
  transitionLibrary: (): Promise<TransitionDef[]> => ipcRenderer.invoke('transitions:library'),
  placeAsset: (file: string, fps: number): Promise<MediaAsset> =>
    ipcRenderer.invoke('assets:place', { file, fps }),
  /** Plain text to a transparent PNG. Returns the file path. */
  renderText: (options: {
    spec: Omit<TextSpec, 'version'>
    clipId: string
    width: number
    height: number
  }): Promise<string> => ipcRenderer.invoke('titles:text', options),

  /** Save a PNG the renderer drew — text, where the fonts actually live. */
  /** One frame of an animated text clip. Returns the ffmpeg image2 pattern. */
  writeTitleFrame: (clipId: string, frame: number, bytes: ArrayBuffer): Promise<string> =>
    ipcRenderer.invoke('titles:frame', { clipId, frame, bytes }),
  clearTitleFrames: (clipId: string): Promise<void> =>
    ipcRenderer.invoke('titles:clearFrames', clipId),
  /** A moment's footage frames, pulled once through the clip's own retime and kept: the files, from the clip's frame `first` on, and their size. */
  momentFrames: (request: FootageRequest): Promise<{ dir: string; files: string[]; width: number; height: number }> =>
    ipcRenderer.invoke('moments:frames', request),

  writeTitleImage: (clipId: string, bytes: ArrayBuffer): Promise<string> =>
    ipcRenderer.invoke('titles:write', { clipId, bytes }),

  /** One distinct picture of a styled caption. Returns the path it was written to. */
  writeCaptionFrame: (exportId: string, index: number, bytes: ArrayBuffer): Promise<string> =>
    ipcRenderer.invoke('captions:frame', { exportId, index, bytes }),
  /** The concat list naming those pictures and how long each holds. */
  writeCaptionList: (exportId: string, text: string): Promise<string> =>
    ipcRenderer.invoke('captions:list', { exportId, text }),
  clearCaptionFrames: (exportId: string): Promise<void> => ipcRenderer.invoke('captions:clearFrames', exportId),

  renderSolid: (options: {
    color: string
    opacity: number
    /** What the colour runs to; absent for a flat card. */
    gradient?: CardGradient
    /** What it is cut to; absent for a card that fills its frame. */
    shape?: CardShape
    clipId: string
    width: number
    height: number
  }): Promise<string> => ipcRenderer.invoke('titles:solid', options),

  titleSlots: (template: string): Promise<{ index: number; placeholder: string }[]> =>
    ipcRenderer.invoke('titles:slots', template),
  renderTitle: (options: {
    template: string
    texts: string[]
    clipId: string
    width: number
    height: number
    /** At the edge its template draws at (Clip.title.pin), not centred. */
    pin?: boolean
  }): Promise<string> => ipcRenderer.invoke('titles:render', options),

  /** Times come back relative to `startMs`, not to the file. */
  analyseBeats: (
    path: string,
    range?: { startMs?: number; endMs?: number }
  ): Promise<MusicAnalysis & { onsets: number[]; windowStartMs: number }> =>
    ipcRenderer.invoke('audio:beats', { path, ...range }),

  peaks: (path: string, buckets?: number): Promise<{ values: number[]; buckets: number; durationMs: number }> =>
    ipcRenderer.invoke('media:peaks', { path, buckets }),

  /** How loud a file is, a level each hundredth of a second (shared/levels.ts). Rejects "Cancelled" once `cancelLevels` named its id. */
  levels: (request: LevelsRequest): Promise<Uint8Array> => ipcRenderer.invoke(LEVELS_CHANNELS.read, request),
  cancelLevels: (id: string): Promise<void> => ipcRenderer.invoke(LEVELS_CHANNELS.cancel, { id }),

  /** Where a video has cuts of its own, and where its picture ends (shared/videoCuts.ts). Rejects "Cancelled" once `cancelVideoCuts` named its id. */
  findVideoCuts: (request: VideoCutsRequest): Promise<VideoLook> => ipcRenderer.invoke(VIDEO_CUTS_CHANNELS.find, request),
  cancelVideoCuts: (id: string): Promise<void> => ipcRenderer.invoke(VIDEO_CUTS_CHANNELS.cancel, { id }),
  onVideoCutsProgress: (cb: (update: VideoCutsProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: VideoCutsProgress): void => cb(update)
    ipcRenderer.on(VIDEO_CUTS_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(VIDEO_CUTS_CHANNELS.progress, listener)
  },

  /** Cut a photo into depth planes. Slow once, then cached on disk. */
  bakeParallax: (request: {
    assetId: string
    path: string
    layers?: number
    /** Cut the subject out properly rather than taking a depth band. */
    subject?: boolean
  }): Promise<ParallaxBake & { cached: boolean; reason?: string }> =>
    ipcRenderer.invoke('depth:layers', request),

  cancelParallax: (assetId: string): Promise<void> =>
    ipcRenderer.invoke('depth:cancel', assetId),

  /**
   * Sharpness, exposure and a perceptual hash per photo (the Director's gate),
   * with each file's `size:mtime` cache key. `unavailable` when the sidecar
   * cannot measure — the gate then lets every photo through.
   */
  measurePhotos: (
    paths: string[]
  ): Promise<{
    measures: ({ path: string; error?: string } & Partial<Measure>)[]
    keys: Record<string, string | null>
    unavailable?: string
  }> => ipcRenderer.invoke('vision:measure', { paths }),

  /** Each file's `size:mtime`, the key the Director's looks are cached under. */
  fileKeys: (paths: string[]): Promise<Record<string, string | null>> =>
    ipcRenderer.invoke('media:fileKeys', { paths }),

  onParallaxProgress: (
    cb: (update: { assetId: string; progress: number | null; message?: string }) => void
  ): (() => void) => {
    const listener = (
      _e: unknown,
      update: { assetId: string; progress: number | null; message?: string }
    ): void => cb(update)
    ipcRenderer.on('depth:progress', listener)
    return () => ipcRenderer.removeListener('depth:progress', listener)
  },

  /**
   * Split a song into a voice track and an instrumental.
   *
   * The instrumental is a real separation — anything mixed dead centre cancels.
   * The voice is an EMPHASIS, and `quality` says so; it exists to be legible to
   * speech recognition, not to be listened to on its own.
   */
  splitStems: (
    path: string,
    /** 'separated' asks the sidecar for a real stem; it falls back on its own. */
    quality?: 'separated' | 'emphasised'
  ): Promise<{
    instrumental: string
    voice: string
    backend: string
    quality: 'separated' | 'emphasised'
  }> => ipcRenderer.invoke('audio:stems', { path, quality }),

  /** Is yt-dlp on this machine — and if not, why not. Never fetches. */
  ingestStatus: (): Promise<{
    ready: boolean
    tool: { path: string; source: 'env' | 'managed' | 'path'; version: string | null } | null
    reason: string | null
  }> => ipcRenderer.invoke('ingest:status'),

  /**
   * Start a download. It appears in the job list beside the exports, with the
   * same bar and the same cancel; watch `onJobsChanged` for it to read `done`,
   * then `collectIngest` it.
   */
  startIngest: (request: IngestRequest, clip?: LinkClip | null): Promise<Job> =>
    ipcRenderer.invoke('ingest:start', clip ? { ...request, clip } : request),

  /**
   * The finished file as an asset, named after the video rather than the file
   * — once. Main remembers a job it has handed back, and every later collect
   * of it (a reload, Cmd+R, asks again) answers `{ alreadyCollected: true }`:
   * the clip is already where the first answer put it.
   */
  collectIngest: (jobId: string, fps: number): Promise<CollectResult> =>
    ipcRenderer.invoke('ingest:collect', { jobId, fps }),

  /**
   * A link's title, length, language, chapters, "most replayed" heatmap and
   * credit fields (channel, uploader, URL). Nothing is downloaded.
   */
  ingestMeta: (url: string): Promise<LinkMeta> => ipcRenderer.invoke('ingest:meta', { url }),

  /**
   * The link's captions as a transcript — YouTube's own tracks, no media and
   * no model. `language` is the video's (from `ingestMeta`) or the user's pick;
   * main turns it into the track keys. `transcript` is null when the video has
   * no captions in that language. The files stay under `userData/url/` for the
   * clip that is collected later.
   */
  ingestCaptions: (url: string, language: string): Promise<CaptionFetch> =>
    ipcRenderer.invoke('ingest:captions', { url, language }),

  /**
   * One caption track an earlier `ingestCaptions` kept, read again by the link
   * key and the track's key — main checks both and builds the path. For a
   * Clip it job collected after a reload took the transcript.
   */
  ingestCaptionTrack: (
    linkKey: string,
    key: string
  ): Promise<{ key: string; kind: 'asr' | 'lines'; json: unknown }> =>
    ipcRenderer.invoke('ingest:captionTrack', { linkKey, key }),

  /**
   * "Transcribe with Whisper" for a link — ONLY from the owner's press of
   * that button, which is the download's consent: main downloads the link's
   * sound (the whole video, m4a), the AI helper transcribes it with the
   * speech model chosen in Settings, and the sound is removed however it
   * ends. The words come back in the link's own time. Progress comes on
   * `onListenProgress`. Channels: shared/ingest/listen.ts LISTEN_CHANNELS.
   */
  ingestListen: (request: { url: string; initialPrompt?: string }): Promise<Transcript> =>
    ipcRenderer.invoke(LISTEN_CHANNELS.listen, request),
  /** Its X: stops that link's press at whichever stage it is in; the press's own call rejects "Cancelled". */
  cancelListen: (url: string): Promise<void> => ipcRenderer.invoke(LISTEN_CHANNELS.cancel, { url }),
  onListenProgress: (cb: (update: ListenProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: ListenProgress): void => cb(update)
    ipcRenderer.on(LISTEN_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(LISTEN_CHANNELS.progress, listener)
  },

  /* ------------------------------------------------- the reframe (§4.7) */

  /**
   * Find the subject through a file: shots, then faces, then the track main
   * keeps under `userData/subjects/`. It appears in the job list beside the
   * exports with presetId 'reframe' and `params.assetId`; watch
   * `onJobsChanged` for it to read `done` (or `failed`), then
   * `collectSubjects` it. Channels: shared/reframe/job.ts REFRAME_CHANNELS.
   */
  analyseSubjects: (request: ReframeAnalyseRequest): Promise<Job> =>
    ipcRenderer.invoke('reframe:analyse', request),

  /**
   * The finished track, ONCE (`kind: 'track'`); every later collect of the
   * job answers `kind: 'already'`. A failed or cancelled job answers
   * `kind: 'failed'` with its typed reason, as often as it is asked.
   */
  collectSubjects: (jobId: string): Promise<ReframeCollectResult> =>
    ipcRenderer.invoke('reframe:collect', { jobId }),

  /**
   * Is the face finder on disk, and what would fetching it cost — the dock's
   * label before any press. `{ download: true }` ONLY from the press of the
   * button that named the size; progress comes on `onFaceModelProgress`.
   */
  faceModel: (request: FaceModelRequest = {}): Promise<ModelStatus> =>
    ipcRenderer.invoke('reframe:faceModel', request),

  onFaceModelProgress: (cb: (update: FaceModelProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: FaceModelProgress): void => cb(update)
    ipcRenderer.on('reframe:faceModelProgress', listener)
    return () => ipcRenderer.removeListener('reframe:faceModelProgress', listener)
  },

  /** Which speech engines are usable, and why not when they are not. */
  voiceStatus: (): Promise<
    { id: 'kokoro' | 'hosted'; label: string; kind: 'local' | 'hosted'; ready: boolean; reason: string | null }[]
  > => ipcRenderer.invoke('voice:status'),

  voiceOptions: (
    provider?: 'auto' | 'kokoro' | 'hosted'
  ): Promise<{ id: string; label: string; language: string }[]> =>
    ipcRenderer.invoke('voice:voices', { provider }),

  /** Speak some words. Comes back as a wav on disk, ready to import. */
  speak: (request: {
    text: string
    voice?: string
    speed?: number
    provider?: 'auto' | 'kokoro' | 'hosted'
  }): Promise<{
    path: string
    durationMs: number
    provider: 'kokoro' | 'hosted'
    voice: string
    cached: boolean
  }> => ipcRenderer.invoke('voice:speak', request),

  /** Which language models are usable, and why not when they are not. */
  directorStatus: (): Promise<LlmStatus[]> => ipcRenderer.invoke('director:status'),
  /** The models the Ollama server has pulled. Rejects when it is not running. */
  directorModels: (): Promise<string[]> => ipcRenderer.invoke('director:models'),
  /** The provider config, with the key replaced by whether there is one. */
  directorSettings: (): Promise<PublicDirectorConfig> => ipcRenderer.invoke('director:settings'),
  /** Change part of it. A field that is absent keeps what is there. `side` is LM Studio or Hosted pressed. */
  setDirectorSettings: (patch: {
    provider?: LlmProviderChoice
    side?: ServerSide
    ollama?: Partial<OllamaConfig>
    openai?: Partial<OpenAiConfig>
  }): Promise<PublicDirectorConfig> => ipcRenderer.invoke('director:setSettings', patch),
  /**
   * One structured completion: prompts and a schema in, the model's text out.
   * Parse and validate it in the renderer — this only carries it.
   */
  directorComplete: (request: CompletionRequest): Promise<CompletionResult> =>
    ipcRenderer.invoke('director:complete', request),

  transcribe: (request: {
    assetId: string
    path: string
    language?: string
    /** Names and words to listen for (transcript.ts vocabularyPrompt). */
    initialPrompt?: string
  }): Promise<Transcript> => ipcRenderer.invoke('asr:transcribe', request),
  cancelTranscribe: (assetId: string): Promise<void> => ipcRenderer.invoke('asr:cancel', assetId),
  sidecarStatus: (): Promise<SidecarStatusMessage> => ipcRenderer.invoke('sidecar:status'),

  /*
   * The AI helper's own presses (docs/CLIPS.md §3a.3). Install, Repair and
   * Update are one job in the EXPORT list, presetId 'helper', `params.kind`
   * naming which; its X is `cancelRender`. Remove and Check again resolve when
   * done, or reject with the sentence ("… in use by another Forge window").
   * Channels: shared/sidecar/install.ts HELPER_CHANNELS.
   */
  installHelper: (options: { repair?: boolean; update?: boolean } = {}): Promise<Job> => ipcRenderer.invoke('helper:install', options),
  /** `models: true` only from the confirm's box, which is off by default (§16.47). */
  removeHelper: (options: { models: boolean }): Promise<void> => ipcRenderer.invoke('helper:remove', options),
  /** The self-test alone on the installed pack, no download: for after the Visual C++ runtime is installed. */
  checkHelperAgain: (): Promise<void> => ipcRenderer.invoke('helper:checkAgain'),
  /** What the downloaded models take on disk, for Remove's box: bytes, 0 for none, null when unreadable (§16.47). */
  helperModelsBytes: (): Promise<number | null> => ipcRenderer.invoke('helper:modelsBytes'),

  /**
   * A speech model's status, or its fetch on `download: true` exactly — only
   * from the press that showed its size (docs/CLIPS.md §3a.4, §16.49). `model`
   * names which of the three; omitted, the one chosen in Settings (the
   * `speechModel` setting, through getSettings/setSetting). Progress comes on
   * `onSpeechModelProgress`, naming its model. Channels: shared/asr/speechModel.ts.
   */
  speechModel: (request: { download?: boolean; model?: SpeechModelName } = {}): Promise<SpeechModelStatus> =>
    ipcRenderer.invoke(SPEECH_MODEL_CHANNELS.model, request),
  /** The press's X: cancels the speech model's fetch in flight; resolves at once, the fetch's own call rejects "Cancelled". */
  cancelSpeechModel: (): Promise<void> => ipcRenderer.invoke(SPEECH_MODEL_CHANNELS.cancel),
  onSpeechModelProgress: (cb: (update: SpeechModelProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: SpeechModelProgress): void => cb(update)
    ipcRenderer.on(SPEECH_MODEL_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(SPEECH_MODEL_CHANNELS.progress, listener)
  },

  /**
   * The subject finder's status, or its fetch on `download: true` exactly —
   * only from the press that showed its size (the first-run setup card's
   * row, shared/subjectModel.ts). Progress comes on `onSubjectModelProgress`.
   */
  subjectModel: (request: { download?: boolean } = {}): Promise<ModelStatus> =>
    ipcRenderer.invoke(SUBJECT_MODEL_CHANNELS.model, request),
  /** The press's X: cancels the subject finder's fetch in flight; the fetch's own call rejects "Cancelled". */
  cancelSubjectModel: (): Promise<void> => ipcRenderer.invoke(SUBJECT_MODEL_CHANNELS.cancel),
  onSubjectModelProgress: (cb: (update: SubjectModelProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: SubjectModelProgress): void => cb(update)
    ipcRenderer.on(SUBJECT_MODEL_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(SUBJECT_MODEL_CHANNELS.progress, listener)
  },

  /** The person finder's status, or its fetch on `download: true` exactly (shared/peopleModel.ts). */
  peopleModel: (request: PeopleModelRequest = {}): Promise<ModelStatus> => ipcRenderer.invoke(PEOPLE_MODEL_CHANNELS.model, request),
  cancelPeopleModel: (): Promise<void> => ipcRenderer.invoke(PEOPLE_MODEL_CHANNELS.cancel),
  onPeopleModelProgress: (cb: (update: PeopleModelProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: PeopleModelProgress): void => cb(update)
    ipcRenderer.on(PEOPLE_MODEL_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(PEOPLE_MODEL_CHANNELS.progress, listener)
  },

  /**
   * Split vocals and music (shared/splitModel.ts). One press is one `id`: the
   * fetch of the voice splitter when it is not on this computer, `{ download:
   * true, id }`, only from the press that showed its size; then the split. Both
   * send their progress on `onSplitProgress` and reject "Cancelled" once
   * `cancelSplit` named their id. One runs at a time; another is refused.
   */
  splitModel: (request: SplitModelRequest = {}): Promise<ModelStatus> => ipcRenderer.invoke(SPLIT_CHANNELS.model, request),
  splitVocals: (request: SplitRunRequest): Promise<SplitRunResult> => ipcRenderer.invoke(SPLIT_CHANNELS.run, request),
  cancelSplit: (request: SplitCancelRequest): Promise<void> => ipcRenderer.invoke(SPLIT_CHANNELS.cancel, request),
  onSplitProgress: (cb: (update: SplitProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: SplitProgress): void => cb(update)
    ipcRenderer.on(SPLIT_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(SPLIT_CHANNELS.progress, listener)
  },

  /**
   * What is in a picture, and the picture in printed dots
   * (shared/cutoutCalls.ts). One press is one `id`, its finding and its
   * printing; a newer call `for` the same thing stops the older, and a stopped
   * one rejects "Cancelled".
   */
  findCutouts: (request: FindRequest): Promise<FoundPicture[]> => ipcRenderer.invoke(CUTOUT_CHANNELS.find, request),
  findFilms: (request: FilmsRequest): Promise<FoundFilm[]> => ipcRenderer.invoke(CUTOUT_CHANNELS.films, request),
  printCutouts: (request: PrintRequest): Promise<PrintedPicture[]> => ipcRenderer.invoke(CUTOUT_CHANNELS.print, request),
  cancelCutouts: (request: CutoutCancelRequest): Promise<void> => ipcRenderer.invoke(CUTOUT_CHANNELS.cancel, request),
  onCutoutProgress: (cb: (update: CutoutProgress) => void): (() => void) => {
    const listener = (_e: unknown, update: CutoutProgress): void => cb(update)
    ipcRenderer.on(CUTOUT_CHANNELS.progress, listener)
    return () => ipcRenderer.removeListener(CUTOUT_CHANNELS.progress, listener)
  },

  onTranscribeProgress: (
    cb: (update: { assetId: string; progress: number | null; message?: string }) => void
  ): (() => void) => {
    const listener = (_e: unknown, update: { assetId: string; progress: number | null; message?: string }): void =>
      cb(update)
    ipcRenderer.on('asr:progress', listener)
    return () => ipcRenderer.removeListener('asr:progress', listener)
  },

  onSidecarStatus: (cb: (status: SidecarStatusMessage) => void): (() => void) => {
    const listener = (_e: unknown, status: SidecarStatusMessage): void => cb(status)
    ipcRenderer.on('sidecar:status', listener)
    return () => ipcRenderer.removeListener('sidecar:status', listener)
  },

  revealPath: (path: string): Promise<void> => ipcRenderer.invoke('shell:reveal', path),

  /** The files 3dit made: how big they are, and Clear for the working ones alone (src/main/appFiles.ts). Nothing goes with either. */
  measureFiles: (): Promise<AppFilesSizes> => ipcRenderer.invoke(FILES_CHANNELS.measure),
  clearFiles: (): Promise<ClearAnswer> => ipcRenderer.invoke(FILES_CHANNELS.clear),

  onJobsChanged: (cb: (jobs: Job[]) => void): (() => void) => {
    const listener = (_e: unknown, jobs: Job[]): void => cb(jobs)
    ipcRenderer.on('jobs:changed', listener)
    return () => ipcRenderer.removeListener('jobs:changed', listener)
  }
}

contextBridge.exposeInMainWorld('forge', api)

export type ForgeBridge = typeof api
