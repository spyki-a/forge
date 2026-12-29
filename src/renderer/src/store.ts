import { create } from 'zustand'
import type { Job } from '@shared/types'
import type { ExportPreparing } from '@shared/render/exportHeadline'
import { samePath } from '@shared/assetPath'
import { songOf, songPlacement, songTrack, type AddMusicNoteState } from '@shared/edit/addMusic'
import { linkCacheKey, linkProblem, LINK_PROBLEM_TEXT, parseLink } from '@shared/ingest/url'
import { offsetIntoDownload, trimToRequestedRange, type Range } from '@shared/ingest/section'
import { captionKeys, type IngestRequest, type IngestWant, type AudioFormat, type LinkMeta } from '@shared/ingest/args'
import { shiftTranscript, transcriptFromTracks, type WordRun } from '@shared/ingest/captions'
import { clampRun, runRange } from '@shared/ingest/wordRun'
import { clipSourceWindow, clipToRange, clipWords, outsideWindow } from '@shared/edit/clipIt'
import {
  languageOfKeys,
  linkCredit,
  runIn,
  runWords,
  transcriptFits,
  type LinkClip,
  type TranscriptFrom
} from '@shared/ingest/linkClip'
import type { Quality } from '@shared/ingest/format'
import { wasCollected } from '@shared/ingest/collect'
import type {
  AssetCredit,
  CardGradient,
  CardShape,
  Clip,
  ColorAdjust,
  CropRect,
  MediaAsset,
  Motion,
  ParallaxBake,
  PathPoint,
  Project,
  ReelPace,
  SolidSpec,
  TextSpec
} from '@shared/timeline'
import { DEFAULT_COLOR, DEFAULT_TEXT, clipCoversFrame, hasSound } from '@shared/timeline'
import { unplayableKey } from './previewPlayable'
import { saveOpenProject } from './projectRoutes'
import { CLEAN_GRAPHIC_STYLE, graphicStyleOf } from '@shared/graphics/style'
import type { GraphicDrop, GraphicSpec } from '@shared/graphics/template'
import { graphicClipAsset, graphicExitKeys } from '@shared/graphics/frame'
import {
  CLEAR_GRAPHICS_NOTE,
  CLIPS_GRAPHIC_RULE,
  applyGraphics,
  clearGraphics as clearGraphicsOf,
  followGraphicMoves,
  followRipple,
  addDropped,
  graphicDropsOf,
  keepProposal,
  placeAgain,
  removeWithFollowers,
  replaceClipGraphics,
  resoundAfterClear,
  resoundGraphic,
  silenceGraphics,
  soundAllGraphics,
  withSpeaker,
  withoutGraphic,
  LIBRARY_GRAPHIC_RULE
} from '@shared/graphics/apply'
import { assetClipCount, removeAssets } from '@shared/edit/removeAssets'
import {
  addDroppedMedia,
  cleanFolderName,
  folderList,
  makeFolder as makeProjectFolder,
  moveToFolder,
  removeFolder as removeProjectFolder,
  renameFolder as renameProjectFolder,
  withoutFolder
} from '@shared/edit/folders'
import { droppedNotices } from '@shared/dropped'
import { importFailedText } from '@shared/importFailed'
import { footageOf } from '@shared/graphics/sound'
import { libraryGraphicAt } from '@shared/graphics/library'
import { graphicTargetsAt } from '@shared/graphics/targets'
import type { GraphicTargets } from '@shared/graphics/items'
import { isScreenCard, realignScreenCards, screenCardFootage, screenCardPulledFrames, screenCardRefusal, screenCardSpec } from '@shared/graphics/screenCard'
import type { ScreenCardMove } from '@shared/graphics/templates/screenCard'
import { captionSourceClip } from '@shared/captions/timeline'
import { withMotion, withoutMotionForZoom } from '@shared/edit/camera'
import {
  withMaskAnimation,
  withMaskEdit,
  withoutMaskKeys,
  type Mask,
  type MaskShape
} from '@shared/render/mask'
import { saneKey, type ChromaKey } from '@shared/render/chromaKey'
import { saneShadow, type ClipShadow } from '@shared/render/shadow'
import { clipSpeed, durationForSource, maxDurationAtSpeed, sourceFramesFor, withClipSpeed } from '@shared/render/speed'
import type { VoiceId } from '@shared/render/voice'
import { clampGain, clipMuted } from '@shared/render/audibility'
import { WHOLE_LINE, loudestIn, moveStretch, ownAfterLevel, sameStretchOfSound, volumeEdge, type VolumePart, type VolumeStretch } from '@shared/render/volumeStretch'
import type { EncoderId } from '@shared/render/encode'
import type { ClipKind } from '@shared/edit/clipKind'
import { applyRelink } from '@shared/project/relink'
import { NEW_PROJECT_DEFAULT, nameAfterSave, projectFromChoice, type NewProjectChoice } from '@shared/project/newProject'
import { convertFrame, convertFrameRate } from '@shared/project/frameRate'
import {
  BUILT_IN_PRESETS,
  isBuiltIn,
  sanePreset,
  saneChoice,
  DEFAULT_CHOICE,
  type EncodeChoice,
  type ExportPreset
} from '@shared/render/presets'
import { defaultFadeFrames } from '@shared/render/audioFade'
import { playFrom } from '@shared/render/clock'
import { isPhoto } from '@shared/edit/photos'
import {
  clearHandTransition,
  closeGap,
  gapAt,
  handTransition,
  moveMany,
  removeMany,
  rippleDelete,
  copySelection as clipsToClipboard,
  detachAudio as detachAudioFrom,
  detachRefusalMessage,
  drawsItself,
  cardSlot,
  ownAssetFor,
  reattachAudio as reattachAudioTo,
  placeTake as placeTakeOn,
  notPastedText,
  pasteClipboard as placeClipboard,
  freshId,
  type Clipboard,
  type PasteResult
} from '@shared/edit/recipes'
import { setPropSounds, settlePropSounds, withPropSounds, withSoundsLeft } from '@shared/edit/propSounds'
import { postersFollow, talkStays } from '@shared/posters/follow'
import { SONG_MUTED, songClip, songMuted, vocalsOf } from '@shared/edit/song'
import { SPLIT_LANDED, SPLIT_LANDED_AGAIN, correctWord, landSplit, playingTooLine, quietBySplit, splitOffer, type SplitAsk, type SplitFiles } from '@shared/edit/splitVocals'
import { SPLIT_BUSY, SPLIT_NOT_FETCHED, type SplitProgress } from '@shared/splitModel'
import { isLoudnessTarget } from '@shared/render/loudness'
import { normalisePath, pathAt } from '@shared/render/path'
import { normaliseKeys, type Ease, type Keyframe, type KeyedProperty } from '@shared/render/keyframes'
import { transitionById } from '@shared/transitions/registry'
import { SYSTEM_FONT_FAMILIES, entriesOfKind, fontFamilies, type FontMeta } from '@shared/assets/catalog'
import {
  LOOKS_SETTING,
  LOOK_EXPORT_FAILED,
  LOOK_LIST_FULL,
  LOOK_NAME_NEEDED,
  LOOK_NOTE_RENAMED,
  LOOK_UNREADABLE,
  LOOK_VERSION_MAX,
  SAVED_LOOKS_MAX,
  applyLook,
  fileNameOf,
  graphicsStyleChanged,
  isCaptionColour,
  lookExportedNote,
  lookFontNotes,
  lookFromProject,
  saneSavedLooks,
  sameLookName,
  uniqueLookName,
  type Look
} from '@shared/look'
import { DEFAULT_TRIGGER_OPTIONS, tagsForProp } from '@shared/automation/keywords'
import { solveCrop as solveCropFor } from '@shared/render/crop'
import { SPOKEN_PROP_TRANSFORM, dropPatch, libraryTransform, type DropIntent, type DropPlace } from '@shared/render/dropIntent'
import { isLibrarySticker } from '@shared/assets/librarySticker'
import { ASPECTS, aspectOf, type AspectKey } from '@shared/render/aspect'
import {
  PROPS_MISSING,
  PROPS_NEED_WORDS,
  PROPS_NO_ROOM,
  generatedCount,
  propLength,
  PROP_RULE,
  clearGenerated,
  clearProps,
  freeVideoLane,
  hasPropWord,
  hasTranscribedClip,
  makeGeneratedClip,
  overlayTrackFor,
  planPropClips
} from '@shared/automation/apply'
import {
  ONE_PHOTO_RULE,
  ONE_PHOTO_CAPTION_RULE,
  onePhotoClips,
  planOnePhotoReel
} from '@shared/automation/onePhoto'
import {
  REEL_RULE,
  DEFAULT_MOTION_AMOUNT,
  DEFAULT_REEL_TRANSITION_RATE,
  planReel,
  reelClips,
  reelPhotos,
  videoReelClips
} from '@shared/automation/reel'
import { planPieces } from '@shared/automation/beatCuts'
import { fillPieces, longestPiece, tooShortFor } from '@shared/automation/reelMoments'
import { cutsKey, isLongVideo, reelFiles, reelItems, toLookThrough, withAllIn, withChoiceOf, withNoneIn, withPressed, withReelChoice, withRoom, withUnderMuted, type KnownCuts } from '@shared/automation/reelItems'
import { linesAfter, linesBefore, reelNotice, type BuiltReel, type ReelTold } from '@shared/automation/reelLines'
import { atSpeed, pickTransition, type MusicAnalysis, type TransitionTier } from '@shared/automation/cutPlan'
import { accentsFrom } from '@shared/automation/lyrics'
import { sandwich, unsandwich } from '@shared/automation/sandwich'
import {
  DEFAULT_VISIBLE,
  FILMSTRIP_RULE,
  filmstripClips,
  planFilmstrip
} from '@shared/automation/filmstrip'
import {
  GRID_RULE,
  gridClips,
  planGridSplit,
  type Arrival
} from '@shared/automation/grid'
import {
  DEFAULT_GRID,
  gridFor,
  type CellShape,
  type RevealOrder
} from '@shared/render/grid'
import {
  DEFAULT_BEATS_PER_HIT,
  DEFAULT_BURST_RATE,
  DEFAULT_STRIP_COUNT,
  STRIP_RULE,
  planStrips,
  stripClips,
  type StripLook
} from '@shared/automation/strips'
import type { StripLayout } from '@shared/render/strips'
import {
  anchorTransition as anchorTransitionOn,
  addTrack as addTrackTo,
  clipBefore,
  buildTrack,
  isPropSoundLane,
  clipEnd,
  clipsOnTrack,
  crossfadeAt,
  emptyProject,
  maxCrossfadeFrames,
  findFreeSlot,
  overlapsOn,
  stackedSlot,
  trackLimitReached,
  transitionBase,
  framesToSeconds,
  secondsToFrames,
  projectDuration,
  removeTrack as removeTrackFrom,
  roomAround,
  splitClip,
  trimEnd,
  trimStart
} from '@shared/timeline'
import { useCatalog } from './catalog'
import { createPictures } from './posterPictures'
import { createPosters, LINES_TAKEN_BACK, type PostersState } from './posters'
import { createPersonFinder, type PersonFinderState } from './personFinder'
import { createTalk, type TalkState } from './talk'
import { DIVIDE_WITHIN_MS, divideAsk, PHOTO_WITHIN_MS, readDivision, readTold, tellAsk, UNREAD_AT_FIRST, type Told } from '@shared/posters/ask'
import { createPrinting, type PrintingState } from './printing'
import { sweepPosters } from '@shared/posters/lay'
import { isAgain, songOf as songOfTime, songsWhole, timesOf } from '@shared/posters/songWhole'
import { linesLost } from '@shared/posters/talk'
import { picturesFollow, talkFollows } from '@shared/posters/talkFollow'
import { atTheirLevel } from './propLevels'
import { isNotMade } from '@shared/edit/print'
import { slideMoment } from '@shared/edit/slide'
import { bakeText, bakeTextSequence } from './textCanvas'
import { bakePaperSequence, paperDuration } from './paperCanvas'
import { bakeCarouselSequence } from './carouselCanvas'
import { bakeMomentSequence } from './momentCanvas'
import { bakeGraphicSequence, screenTargetsAt } from './graphicCanvas'
import { momentTextures } from '@shared/render/momentTextures'
import type { TexturePlan } from '@shared/render/moment'
import {
  DEFAULT_CAROUSEL,
  carouselTurnSeconds,
  type CarouselClipSpec
} from '@shared/render/carousel'
import { isBaking } from '@shared/bakeGuard'
import {
  FOLDOUT_START,
  foldoutClosed,
  foldoutOpened,
  foldoutToggled,
  foldoutToggledWords,
  type FoldoutState,
  type FoldoutTab,
  type FoldoutWords
} from '@shared/foldout'
import { wordsClipOf } from '@shared/wordsClip'
import { LOOK_STRENGTH } from '@shared/render/looks'
import { DEFAULT_PAPER, paperLookById, type PaperSpec } from '@shared/render/paper'
import { textForStyle } from '@shared/render/textCards'
import { cardGradient, sameLook } from '@shared/render/cardColour'
import { CARD_SHAPES, cardShape, dotsAgain, shapeInto, shapeSize } from '@shared/render/cardShape'
import { retyped, typeOn, type TypingRun } from '@shared/render/wordColour'
import {
  DEFAULT_PIP,
  pipTransform,
  splitTransform,
  type PipOptions,
  type SplitLayout
} from '@shared/render/layout'
import type { DecisionRecord } from '@shared/project'
import { GRAPHIC_RULE, clearDirector, occupiedBy } from '@shared/director/apply'
import { applyRecipe, decisionFor2 } from '@shared/director/apply2'
import { soundPackFor } from '@shared/director/soundRoles'
import { BASELINE_MODEL } from '@shared/director/baseline'
import type { Problem } from '@shared/director/conforms'
import { buildSlots, poolOf } from '@shared/director/menu'
import {
  adSeconds,
  beatsFor,
  briefFor,
  decisionForGraphics,
  expectedRecipe,
  graphicsMenuFor,
  gridsFor,
  menu2For,
  musicFor,
  runGraphicsPass,
  settle2,
  untilStopped,
  WaitStopped,
  type GraphicsPassOptions
} from '@shared/director/run'
import { baselineGraphics } from '@shared/director/baselineGraphics'
import { FROM_WORDS_LISTED_NOTE, FROM_WORDS_NOT_ADDED_NOTE, fromWordsListedToast, graphicFromWords, pickForGraphic, type WordsPick } from '@shared/director/fromWords'
import { maxTokensFor2, spine2Prompt } from '@shared/director/prompt2'
import { spine2Schema } from '@shared/director/schema2'
import { recipeById, type RecipeId } from '@shared/director/recipes'
import { answerOf, askStructured, type RetryReason } from '@shared/director/ask'
import { bestClips } from '@shared/bestclips/run'
import {
  analyseRefusal,
  BEST_CLIPS_BUSY,
  BEST_CLIPS_FAILED,
  BEST_CLIPS_TIMEOUT_MS,
  bestClipsAskOver,
  bestClipsBelongs,
  initialBestClips,
  modelReady,
  withLength,
  withPicks,
  type BestClipsAsked,
  type BestClipsState
} from '@shared/bestclips/session'
import { shownBestClips } from '@shared/bestclips/session'
import type { BestClipCard, BestClipsResult } from '@shared/bestclips/run'
import {
  applyCaptionsChange,
  isCardCaptionChoice,
  ONE_LOOK,
  withCustom,
  type CardCaptionChoice,
  type CardCaptionCustomPatch,
  type CardCaptions
} from '@shared/bestclips/captionChoice'
import {
  CARD_GONE_NOTE,
  captionsStep,
  cardClipPlan,
  cardClippable,
  cardDownloadsIn,
  cardGraphicsCount,
  cardKey,
  cardRun,
  beatsMayStart,
  graphicsMayStart,
  graphicsResultText,
  musicBeatLine,
  musicStepLine,
  narrowerThan,
  transitionsStepLine,
  newCardRecord,
  NOT_SAVED_NOTE,
  notLanded,
  QUESTION_OPEN_NOTE,
  reframeMayStart,
  SAVE_FAILED_NOTE,
  START_NEW_WAITS,
  STEP_TEXT,
  stepOf,
  unsavedWork,
  withStep,
  type CardClipChoice,
  type CardClipPlan,
  type CardClipRecord,
  type CardStepName,
  type BeatMiss,
  type CardStepState,
  type CardWorld
} from '@shared/bestclips/cardClip'
import { joinCard, laneJoins, transitionsApply } from '@shared/bestclips/transitions'
import { fitBeats, type SongBeats } from '@shared/bestclips/beatFit'
import { bedSignature, layMusic, MUSIC_OFF, musicClips, songAsset, songUsable, type BedSignature, type CardMusic } from '@shared/bestclips/music'
import { captionsHaveSubjects } from '@shared/captions/smart'
import { isCaptionLooks, type CaptionLooks } from '@shared/captions/looks'
import { styleById } from '@shared/captions/style'
import { eyesOf, needsLook, needsMeasure, withVision } from '@shared/director/eyes'
import { gate, type Measure } from '@shared/director/gate'
import { LOOK_MAX_TOKENS, lookPrompt, lookSchema, readLook } from '@shared/director/look'
import type { Slot } from '@shared/director/menu'
import {
  modelNow,
  PICTURE_NOT_OPENED,
  type CompletionRequest,
  type CompletionResult,
  type LlmProviderChoice,
  type LlmStatus,
  type OllamaConfig,
  type OpenAiConfig,
  type PublicDirectorConfig,
  type ServerSide
} from '@shared/director/provider'
import type { Brief, Tone } from '@shared/director/schema'
import { vocabularyPrompt, type Transcript } from '@shared/transcript'
import { FILE_STRETCH_OUTSIDE, fileOfSourceKey, fileRunStretch, fileSourceKey, tileSourceRefusal } from '@shared/tileSource'
import {
  REFRAME_FAILURES,
  REFRAME_PRESET,
  type FaceModelProgress,
  type ModelStatus,
  type ReframeAnalyseRequest,
  type ReframeFailureReason,
  type ReframeHelper,
  type ReframeStatus
} from '@shared/reframe/job'
import { SUBJECT_TRACK_VERSION, type SubjectTrack } from '@shared/reframe/types'
import {
  followCandidates,
  followWithTrack,
  storedFollowCrop,
  unfollowClip,
  withFollowOffset,
  withFollowTwoUp
} from '@shared/reframe/follow'
import { clipFrameAtPlayhead } from '@shared/reframe/playback'
import { cropAt } from '@shared/render/crop'
import { KEYED_PROPERTIES, MASK_PROPERTIES } from '@shared/render/keyframes'
import type { SidecarStatus } from '@shared/sidecar/status'
import type { PhoneStatus } from '@shared/phone'
import { helperCan } from '@shared/sidecar/helperCan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { SETUP_SETTING, SETUP_VERSION, setupSeen } from '@shared/setup'
import type { SettingsPageId } from '@shared/settingsPages'
import { SUBJECT_MODEL_NOT_DOWNLOADED, type SubjectModelProgress } from '@shared/subjectModel'
import { caughtError, plainError, unwrapError, SOMETHING_WENT_WRONG } from '@shared/errorText'
import { UPDATE_NOT_CHECKED, readUpdateFound, type UpdateFound, type UpdateState } from '@shared/update'
import { helperJobFrom, transcribeGate, type HelperActionKind, type HelperJob } from '@shared/sidecar/row'
import { HEARD_WORDS_GONE, LISTEN_BUSY, LISTEN_NOT_KEPT, LISTEN_NO_WORDS, type ListenProgress, type ListenStage } from '@shared/ingest/listen'
import {
  SPEECH_MODEL_LABEL,
  SPEECH_MODEL_NAMES,
  SPEECH_MODEL_NOT_DOWNLOADED,
  SPEECH_MODEL_SETTING,
  speechModelName,
  type SpeechModelName,
  type SpeechModelProgress,
  type SpeechModelStatus
} from '@shared/asr/speechModel'

/*
 * Re-exported so every existing import keeps working; the table itself moved to
 * shared, where the render plan and the crop solver can reach it too.
 */
export { ASPECTS, aspectOf, type AspectKey } from '@shared/render/aspect'

/** What dragging on the preview does. */
export type PreviewTool = 'select' | 'crop' | 'mask' | 'key'

/**
 * The Shelf's tiles, in the sketch's order (docs/WINDOW.md §3.2, §6 Step 9).
 *
 * `shelfTool` holds one of these while that tool's panel is open, and null
 * while the Shelf shows its home grid. The registry that gives each its label,
 * icon and panel is components/shelf/tools.ts.
 *
 * Where material comes from is three of these tiles — Upload, URL and
 * Narration — and no longer a mode of its own: the `sourceMode` that picked
 * between them went with the source row (SourceBar) in step 9.
 */
export type ShelfToolId =
  | 'upload'
  | 'url'
  | 'narration'
  | 'library'
  | 'transcript'
  | 'director'
  | 'depth-parallax'
  | 'beat-sync'
  | 'transitions'
  | 'one-photo'
  | 'grid-split'
  | 'strip-flashes'
  | 'film-strip'
  | 'props-3d'
  | 'text'
  | 'colour-cards'
  | 'grade'
  | 'newspaper'
  | 'card-ring'

/** The Curve tray's two tabs: the keyframe rows, and the curves. */
export type TrayTab = 'keys' | 'curves'

/** Everything the URL tile's panel (IngestPanel.tsx) holds between opening it and pressing Get. */
export interface IngestForm {
  url: string
  kind: IngestWant
  quality: Quality
  audioFormat: AudioFormat
  /** Whether the range handles apply at all. */
  useRange: boolean
  startMs: number
  endMs: number
  /** Re-encode at the marks. Slower, and exact. */
  exact: boolean
  busy: boolean
}

/**
 * Where the URL tile's transcript of a link has got to (docs/CLIPS.md §3b.1,
 * §3b.5): reading the details, fetching the captions, rows to pick from, no
 * captions at all, a language to choose, or failed.
 */
export type UrlSourceStatus = 'meta' | 'captions' | 'ready' | 'none' | 'language' | 'failed'

/** A Clip download's job and how it ended (`UrlSource.clipJob`). */
export interface LinkClipJob {
  id: string
  state: 'running' | 'landed' | 'failed' | 'stopped' | 'other-project'
  /** The clip it placed, when it landed. */
  clipId?: string
  /** Why it failed, already in plain words; null when the job said nothing. */
  error?: string | null
}

/**
 * Which line the panel draws under a link's run for its Clip download
 * (fine-tuning Round 6, item 6). 'none' draws the Clip download button: no
 * Clip download yet, or the clip it landed is no longer on the timeline (an
 * undo took it off), so it can be clipped again.
 */
export type LinkClipView = 'none' | 'running' | 'landed' | 'failed' | 'stopped' | 'other-project'

export function linkClipView(source: Pick<UrlSource, 'clipped' | 'clipJob'>, clips: readonly { id: string }[]): LinkClipView {
  const job = source.clipJob ?? null
  if (job?.state === 'failed' || job?.state === 'stopped') return job.state
  if (!source.clipped) return 'none'
  if (job?.state === 'landed') return job.clipId !== undefined && clips.some((c) => c.id === job.clipId) ? 'landed' : 'none'
  if (job?.state === 'other-project') return 'other-project'
  return 'running'
}

/** A Clip download stands (running, landed and still placed, or finished elsewhere): Clip download is not offered again. */
export function linkClipStands(source: Pick<UrlSource, 'clipped' | 'clipJob'>, clips: readonly { id: string }[]): boolean {
  const view = linkClipView(source, clips)
  return view === 'running' || view === 'landed' || view === 'other-project'
}

/**
 * A link's details and its transcript, before anything is downloaded.
 *
 * There is no asset to key the transcript on yet, so it lives here, never in
 * `project.transcripts`; it joins the project only through `shiftTranscript`,
 * when a clip of it is collected (§7.2). One link at a time, named by
 * `linkKey` — the panel shows it only while the box holds that link. Main
 * keeps the caption files under `userData/url/<linkKey>/` as the reload cache.
 */
export interface UrlSource {
  linkKey: string
  /** The canonical link. */
  url: string
  meta: LinkMeta | null
  /** When `meta` was read: the credit's `fetchedAt`. */
  fetchedAt: string | null
  transcript: Transcript | null
  /** The tracks the transcript was made from, by key — never a path (INGEST.md). */
  tracks: { key: string; kind: 'asr' | 'lines' }[]
  /** The language the captions were asked in: the video's, or the one chosen. */
  language: string | null
  status: UrlSourceStatus
  error: string | null
  /** The words picked, by index into `transcript`. */
  run: WordRun | null
  /** The row a shift-click on another row extends from: the row last clicked, null once the run was moved another way. */
  anchorRow: number | null
  /** Clip it has sent this run; Add another clip clears it. */
  clipped: boolean
  /**
   * The latest Clip download of this link and how it ended (fine-tuning
   * Round 6, item 6), so the panel's line follows it: set ONLY by
   * `clipItFromLink` (a Full download with the words shown is not a Clip
   * download), moved by `settleLinkClip` when its job ends, cleared by Add
   * another clip. Session state like the rest of the record: never saved,
   * never in undo. `error` is already plain.
   */
  clipJob?: LinkClipJob | null
  /**
   * Set only on the view `urlSourceFor` builds while the tile's source is the
   * person's own video (`TileFile`): the file's asset, its name and its kind.
   * Never on the link's record in the store. Then `linkKey` is the file's
   * source key (shared/tileSource.ts `fileSourceKey`), `url` is empty, there is
   * no `meta`, no `tracks`, and `transcript` is the project's transcript of the
   * file (`project.transcripts[assetId]`), never a copy.
   */
  file?: { assetId: string; name: string; kind: MediaAsset['kind'] }
  /**
   * The words were made by the app's own speech model from the link's sound
   * ("Transcribe with Whisper", the clip maker's lane 2, piece 3), not read
   * from a site's caption track: `tracks` is then empty and `transcript.model`
   * is the speech model's own name, so the graphics pass trusts them as it
   * trusts a file's Whisper words (director/run.ts `wordSourceOf`). Absent for
   * captions' words.
   */
  bySpeechModel?: true
}

/**
 * "Transcribe with Whisper" running for a link (piece 3): which link, and how
 * far — reading its details first when Get transcript has not, then main's
 * two stages, the sound and the words (shared/ingest/listen.ts). One at a
 * time, for any link. Session state, like `urlSource`: no undo, never dirty,
 * and New Project or Open leave it running (its words are the link's, not
 * the project's).
 */
export interface LinkListen {
  linkKey: string
  /** The canonical link: what its X stops. */
  url: string
  stage: 'meta' | ListenStage
  /** 0–1 where main says how far, else null. */
  progress: number | null
}

/** The last "Transcribe with Whisper" for a link that failed: which link, and the reason in its own words. */
export interface LinkListenFailed {
  linkKey: string
  error: string
}

/**
 * Whether words heard for `linkKey` land as the link's record: the record is
 * that link's or there is none, or the box's link has no words of its own on
 * screen. Never over another link's words the box shows (urlSource holds one
 * link at a time): those are the ones the owner is looking at.
 */
export function heardWordsLand(s: Pick<TileSourceState, 'urlSource' | 'ingest'>, linkKey: string): boolean {
  if (!s.urlSource || s.urlSource.linkKey === linkKey) return true
  const shown = linkSourceFor(s)
  // Only another link's WORDS on screen, or its captions being read, hold the finished ones back:
  // a line that it has no captions, a failure or a language to choose is not worth an hour's press.
  if (!shown) return true
  return !((shown.status === 'ready' && shown.transcript !== null) || shown.status === 'meta' || shown.status === 'captions')
}

/**
 * The URL tile's source when it is the person's own video (the clip maker's
 * lane 2, piece 2; design 6): a video or sound file of the project, chosen
 * with Choose. Session state, like `urlSource`: not in the project, no undo
 * step, never dirty; New Project and Open clear it, and so does the file
 * leaving the project (Remove from project, an undo of its import).
 *
 * Its words are the project's own transcript of the file — "Transcribe with
 * Whisper" is `transcribeAsset` on it, one undo step as anywhere — so this
 * holds only what is picked from them: the run, with the transcript it was
 * picked over (`words`, by identity, as the Transcript tile's `ClipRun`
 * does). Words made again (a second transcription, an undo, a corrected word)
 * are another transcript: the run is then not shown and the rows start clean.
 */
export interface TileFile {
  assetId: string
  /** The transcript `run` indexes, or null when nothing is picked. */
  words: Transcript | null
  run: WordRun | null
  anchorRow: number | null
  /** Clip it placed this run; Add another clip (or a new pick) clears it. */
  clipped: boolean
  /** The clip Clip it placed: "It is on the timeline" only while it is (an undo takes it off). */
  clipId?: string | null
  /** The last "Transcribe with Whisper" of this file failed (its own words were a notice); a new press clears it. */
  failed: boolean
}

/** What `transcribeAsset` came to. */
export type TranscribeOutcome = 'done' | 'cancelled' | 'failed' | 'refused'

/**
 * Clip it's request override (§3b.4): the link, the run's range, the cut, and
 * the words and credit the clip lands with. A plain Get takes the form as it is.
 */
export interface IngestOverride {
  url: string
  range: Range
  exact: boolean
  clip: LinkClip
}

/**
 * What a link download carries so its words land with it: the run's words by
 * the tracks they came from (or the speech model's), the range downloaded and
 * the link's credit (§3b.4). One builder for Clip it and for a Full download
 * with the words shown (fine-tuning Round 6, item 7: the whole transcript,
 * run 0 to the last word, range 0 to the end, no head), so the two cannot
 * drift. Null when the words cannot be read again: no track and not the
 * speech model's.
 */
export function linkClipFor(source: UrlSource, t: Transcript, run: WordRun, range: Range, headOffsetMs: number, now = new Date().toISOString()): LinkClip | null {
  if (source.tracks.length === 0 && !source.bySpeechModel) return null
  const transcriptFrom: TranscriptFrom = {
    linkKey: source.linkKey,
    keys: source.bySpeechModel ? [] : source.tracks.map((track) => track.key),
    ...(source.bySpeechModel ? { bySpeechModel: true as const } : {}),
    range,
    run,
    headOffsetMs,
    words: runWords(t, run)
  }
  return { transcriptFrom, credit: linkCredit(source.meta, source.url, source.fetchedAt ?? now) }
}

/** A Full download's words: every word of the transcript, over the whole video (`linkClipFor`). Null with no words. */
export function wholeLinkClip(source: UrlSource): LinkClip | null {
  const t = source.transcript
  if (!t || t.words.length === 0) return null
  const end = Math.max(t.durationMs, t.words[t.words.length - 1].endMs, 1)
  return linkClipFor(source, t, { from: 0, to: t.words.length - 1 }, { startMs: 0, endMs: end }, 0)
}

/** Step 0's question, open on one card (§7.5): what it asks about, and the words it was asked over. */
export interface BestClipsQuestion {
  key: string
  card: BestClipCard
  linkKey: string
  transcript: Transcript
}

/**
 * The question still open over the words on screen: the same source and the
 * same words it was asked over. Once the source's words change (Whisper's words
 * over captions, a file transcribed again, an undo of the words), the cards it
 * was asked on are gone, so it blocks nothing and is shown on no card.
 */
export function questionLive(
  question: BestClipsQuestion | null,
  source: { linkKey: string; transcript: Transcript | null } | null
): question is BestClipsQuestion {
  return question !== null && source !== null && question.linkKey === source.linkKey && question.transcript === source.transcript
}

/** A download this window started, waiting to be collected. */
export interface PendingIngest {
  projectPath: string | null
  /**
   * The project it was asked in (`project.id`, which newProject renews and a
   * save keeps). An untitled project's path is null, so two untitled projects
   * would match by path alone. Absent in a record made before it existed.
   */
  projectId?: string | null
  /** Clip it's: where the clip's words come from (main keeps a copy, for a reload). */
  transcriptFrom?: TranscriptFrom
  credit?: AssetCredit | null
}

/**
 * Clip it cuts exactly at the run (§16.13's lean, OPEN until the exact cut is
 * cross-correlated against its source): `--force-keyframes-at-cuts`, so the
 * file starts at the run's first word and the words shift by the range's
 * start alone. Were it fast, the head would be `offsetIntoDownload(range)`.
 */
export const CLIP_IT_EXACT = true

/**
 * What Clip it downloads, from the form's choice: the video, or just its
 * sound. Clip it lands speech with its words, so a song's split — the
 * instrumental (the voice removed) or the vocal stem — is never what it
 * takes; a choice left over from a song's download reads as the video.
 */
export function clipItKind(kind: IngestWant): 'video' | 'audio' {
  return kind === 'audio' ? 'audio' : 'video'
}

/** What `urlSourceFor` reads: the link's record and the box, and the file source with the project it is a file of. */
export interface TileSourceState {
  urlSource: UrlSource | null
  ingest: { url: string }
  tileFile: TileFile | null
  project: Pick<Project, 'assets' | 'transcripts' | 'clips'>
}

/**
 * The file source as the tile's readers read a link's (`UrlSource`'s shape,
 * `file` set): null when its file has left the project. Its words are the
 * project's transcript of the file when it has any; status 'ready' then, and
 * 'none' with none yet (a reader that says "no captions" for 'none' checks
 * `file` first: a file has no captions to have).
 */
export function fileSourceView(file: TileFile, project: Pick<Project, 'assets' | 'transcripts' | 'clips'>): UrlSource | null {
  const asset = project.assets.find((a) => a.id === file.assetId)
  if (!asset) return null
  const t = project.transcripts[asset.id] ?? null
  const words = t && t.words.length > 0 ? t : null
  // The run only over the words it was picked in.
  const picked = words !== null && file.words === words
  return {
    linkKey: fileSourceKey(asset.id),
    url: '',
    meta: null,
    fetchedAt: null,
    transcript: words,
    tracks: [],
    language: words?.language ?? null,
    status: words ? 'ready' : 'none',
    error: null,
    run: picked ? file.run : null,
    anchorRow: picked ? file.anchorRow : null,
    // Placed, and still on the timeline: an undo of Clip it offers Clip it again.
    clipped: picked && file.clipped && (file.clipId == null || project.clips.some((c) => c.id === file.clipId)),
    file: { assetId: asset.id, name: asset.name, kind: asset.kind }
  }
}

/**
 * The URL tile's source, as its readers read it: the person's own video when
 * one is chosen (`fileSourceView`), else the link in the box's transcript, or
 * null when there is none or it belongs to another link. A link's record is
 * returned as it is in the store, exactly as before files could be a source.
 *
 * A new object for a file each call: read it OUTSIDE a store selector (a
 * selector returning a new object every time re-renders for ever).
 */
export function urlSourceFor(s: TileSourceState): UrlSource | null {
  if (s.tileFile) return fileSourceView(s.tileFile, s.project)
  return linkSourceFor(s)
}

/** The link in the box's transcript only, whatever file may be the source: what was `urlSourceFor` before files could be one. */
export function linkSourceFor(s: Pick<TileSourceState, 'urlSource' | 'ingest'>): UrlSource | null {
  const link = parseLink(s.ingest.url)
  if (!link || !s.urlSource || s.urlSource.linkKey !== linkCacheKey(link)) return null
  return s.urlSource
}

/** Whether the tile's source is the person's own video, still in the project. */
export function sourceIsFile(s: Pick<TileSourceState, 'tileFile' | 'project'>): boolean {
  return s.tileFile !== null && s.project.assets.some((a) => a.id === s.tileFile?.assetId)
}

/**
 * Whether the tile's source has rows to pick from: the box's link, or the
 * person's own video. For a link, the From and To fields then mirror the run
 * instead of being typed (§3b.5), and a plain Get — labelled "Full download"
 * then — takes the whole video; the run is Clip it's (its button: "Clip
 * download").
 */
export function wordsShown(s: TileSourceState): boolean {
  const source = urlSourceFor(s)
  return source !== null && source.status === 'ready' && source.transcript !== null
}

/**
 * Whether a clip is selected that is still on the timeline: the fold-out's
 * Transcript tab has the selected clip's words to show (shared/foldout.ts
 * `foldoutTranscript`). A selection can outlive its clip (dock.ts's reason),
 * so the id alone is not enough.
 */
export function clipSelected(s: { selectedClipId: string | null; project: { clips: readonly { id: string }[] } }): boolean {
  return s.selectedClipId !== null && s.project.clips.some((c) => c.id === s.selectedClipId)
}

/**
 * The Transcript tile's pick (docs/CLIPS.md §3b.6): a run of the words a
 * timeline clip plays, to cut the clip to. View state, like the URL tile's
 * run — picking is not an edit, so it has no undo step; the cut is one.
 *
 * `words` is the transcript the run indexes — the clip's own words
 * (`clipWords`), cached per transcript — so a pick made over other words (the
 * clip trimmed since, a word corrected, another clip) is simply not the
 * tile's any more and is not shown.
 */
export interface ClipRun {
  clipId: string
  words: Transcript
  run: WordRun | null
  /** The row a later row shift-click extends from, as the URL tile's `anchorRow`. */
  anchorRow: number | null
}

/**
 * Text edits in flight, coalesced per clip.
 *
 * Redrawing the PNG is an IPC round trip through a rasteriser, so a keystroke
 * or a mouse-move each doing one is far more work than anybody can see.
 */
const TEXT_COALESCE_MS = 160
/**
 * Text bursts in flight: each clip's run key (`inOneStep`), alive until
 * TEXT_COALESCE_MS after its last keystroke. The run itself is what makes a
 * burst END when something else is edited: moving a clip between two
 * keystrokes writes the history, so the next keystroke starts a new step.
 */
const textBursts = new Map<string, { key: object; timer: ReturnType<typeof setTimeout> }>()

/** The words being typed into a card, and its text as their last key left it: any other writer leaves another object there, and the next key begins a new run (`typeOn`). */
let typed: { clipId: string; run: TypingRun; last: TextSpec } | null = null

/** The run key of the typing burst named `id` (a caption's clip, or a title's `clip:line`), kept alive TEXT_COALESCE_MS more. */
function burstKey(id: string): object {
  const pending = textBursts.get(id)
  if (pending) clearTimeout(pending.timer)
  const key = pending?.key ?? {}
  textBursts.set(id, { key, timer: setTimeout(() => textBursts.delete(id), TEXT_COALESCE_MS) })
  return key
}

/** The placeholder auto-reframe for a project aspect (shared/render/crop.ts `solveCrop`). */
export function solveCrop(asset: MediaAsset, aspect: AspectKey): CropRect | undefined {
  return solveCropFor(asset, ASPECTS[aspect])
}

/**
 * After an Instrumental or a Vocal download that landed as a mid/side split
 * (the AI helper's download has no stem separator): says what the person will
 * hear, naming no tool they cannot get (fine-tuning Round 6, item 13).
 */
export const QUICK_SPLIT_NOTICE = 'Instrumental and Vocal use a quick split, so a little of the other part may still be heard.'
/** Transcribe pressed for a picture or a video with no sound (fine-tuning Round 6, item 12). */
export const NO_SOUND_NOTICE = 'That file has no sound to transcribe'

/** A graphic asked for on no track, a locked one or an audio one (the store's `addGraphicClip`, the Library's tiles). */
export const LIBRARY_GRAPHIC_TRACK_NOTE = 'A graphic goes on a video track'

/** The `generatedBy` reason of a graphic placed from the Library's Graphics drawer (`LIBRARY_GRAPHIC_RULE`). */
export const LIBRARY_GRAPHIC_REASON = 'placed from the Library'

/**
 * Refused when every video track is busy at that time and the track ceiling
 * is reached: stackOverlay would then slide the graphic later, to frames its
 * third and the on-screen rule (byHandRefusal) were never read for, where it
 * could draw over another graphic (try-out 1 piece 6's fixes).
 */
export const GRAPHIC_NO_TRACK_NOTE = 'No free video track at that time'

/** True when stackOverlay would land a clip later than asked rather than at its frame (at the track ceiling). */
function overlaySlides(project: Project, trackId: string, startFrame: number, duration: number): boolean {
  return stackOverlay(project, trackId, startFrame, duration).start !== Math.max(0, startFrame)
}

/**
 * Room for an overlay at a moment, found by going UP rather than along.
 *
 * Two clips on one track are a sequence — that is what a track IS — so
 * `findFreeSlot` slides a colliding clip later until it fits, which is right for
 * a cut and wrong for anything meant to sit ON something. A second line of text,
 * a sticker over a face, a colour wash: those are layers, and a layer that
 * silently jumped three seconds into the future is a layer nobody asked for.
 *
 * So the time stays put and the track climbs, adding one at the top when every
 * existing track is busy. At the track ceiling it gives up and slides, because
 * landing somewhere odd still beats refusing to add the clip at all.
 */
function stackOverlay(
  project: Project,
  trackId: string,
  startFrame: number,
  duration: number
): { project: Project; trackId: string; start: number } {
  const desired = Math.max(0, startFrame)

  const found = stackedSlot(project, trackId, desired, duration)
  if (found) return { project, trackId: found.trackId, start: found.start }

  const kind = project.tracks.find((t) => t.id === trackId)?.kind ?? 'video'
  if (!trackLimitReached(project)) {
    const grown = addTrackTo(project, kind)
    const lanes = grown.tracks.filter((t) => t.kind === kind)
    const added = lanes[lanes.length - 1]
    if (added && added.id !== trackId) {
      return { project: grown, trackId: added.id, start: desired }
    }
  }

  return { project, trackId, start: findFreeSlot(project, trackId, desired, duration) }
}

/**
 * A graphic clip after a trim (docs/CLIPS.md §6.3, the store): `spec.seconds`
 * follows the clip's new length and the exit fade is rewritten onto its last
 * 0.3 s (`graphicExitKeys`); a head trim takes the trimmed seconds off every
 * beat (a beat before 0 becomes 0) and leaves `inPoint` at 0, since a
 * graphic's frames start at its own first frame, whatever `trimStart` moved
 * it to. The version is bumped as every edit bumps it. Any other clip comes
 * back as trimmed.
 */
function graphicTrimmed(trimmed: Clip, before: Clip, fps: number): Clip {
  if (!trimmed.graphic) return trimmed
  const cut = (trimmed.start - before.start) / fps
  const spec = trimmed.graphic
  const graphic: GraphicSpec = {
    ...spec,
    seconds: trimmed.duration / fps,
    beats: cut !== 0 ? spec.beats.map((beat) => Math.max(0, beat - cut)) : spec.beats,
    version: spec.version + 1
  }
  return { ...trimmed, inPoint: 0, graphic, keyframes: { ...trimmed.keyframes, ...graphicExitKeys(trimmed.duration, fps) } }
}

/**
 * How long a trimmed graphic's rebake waits for the edge to rest. Timeline's
 * drag trims on every pointer move, and `bakeGraphicSequence` builds every
 * moving frame's draw list on the main thread before it claims the clip, so
 * a drag of a hundred moves must cost one bake, not a hundred starts; the
 * spec and the exit keys are still rewritten per move, so the live preview
 * follows the edge.
 */
export const GRAPHIC_TRIM_REBAKE_MS = 150
const trimRebakes = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Every graphic clip rebaked through `rebakeGraphic`, one after the other, as
 * the canvas-size change does (docs/CLIPS.md §6.5's UI: "A change rebakes
 * every graphic clip through `rebakeGraphic`, not `rebakeGenerated`"). In the
 * background: a bake is a file, not an edit, and each bake's own supersede
 * guard drops a stale one when a newer style change starts another.
 */
function rebakeGraphicClips(get: () => EditorState): void {
  const ids = get().project.clips.filter((c) => c.graphic).map((c) => c.id)
  if (ids.length === 0) return
  void (async () => {
    for (const id of ids) await get().rebakeGraphic(id)
  })()
}

/**
 * The footage clip whose words are on screen THROUGH a selected graphic
 * (shared/wordsClip.ts), or null when the selection is not a graphic over
 * footage. Read before an action that can take the selected graphic away.
 */
function footageShownThroughGraphic(s: Pick<EditorState, 'project' | 'selectedClipId'>): string | null {
  const shown = wordsClipOf(s.project, s.selectedClipId)
  return shown !== null && shown.id !== s.selectedClipId ? shown.id : null
}

/**
 * Keep the words on screen after an action taken from the Transcript tab
 * while a graphic was selected.
 *
 * With a graphic selected the tab shows the footage clip under it — and so
 * offers Find graphics, Clear graphics, Drop and Cut to these words, each of
 * which can take that very graphic away (Find again replaces the clip's
 * graphics; Clear and Drop remove it) or leave it over no footage (a cut that
 * ends before it). The selection then names a clip that is gone, or a graphic
 * with nothing under it, and the tab would drop to "Select a clip…" or "No
 * transcript yet" with the run's new list out of sight — the jump the footage
 * rule exists to remove (the whole-change review, 2026-11-27). So: if the
 * selection no longer shows `footage`'s words and that clip is still there,
 * the footage clip is selected. A graphic that survives, still over it, stays
 * selected.
 */
function keepWordsOn(get: () => EditorState, footage: string | null): void {
  if (footage === null) return
  const s = get()
  if (!s.project.clips.some((c) => c.id === footage)) return
  if (wordsClipOf(s.project, s.selectedClipId)?.id === footage) return
  s.select(footage)
}

/**
 * §6.9's `place.auto` recompute on one graphic (graphics/apply.ts
 * `placeAgain`), written history-neutral, as `fillAssetPath` writes a bake:
 * the aspect change or the reframe that asked is the undo step. Its note
 * (the old place kept, no third left) is shown. True when the place changed.
 */
function placeAgainQuietly(get: () => EditorState, set: (partial: Partial<EditorState>) => void, clipId: string): boolean {
  const before = get().project
  const again = placeAgain(before, clipId)
  if (again.note) get().notify(again.note, 'info')
  if (again.project === before) return false
  set({ project: again.project, dirty: true })
  return true
}

/**
 * §6.9's `place.auto` recompute over every graphic, on the aspect change
 * (graphics/apply.ts placeAgain; a dragged box is kept), inside setAspect's
 * own update so its one undo step holds the old places. Not in
 * rebakeGenerated, which setFrameRate also calls: a rate change moves no
 * third. Each kept-old-place note goes into `notes`.
 */
function withPlacesAgain(project: Project, notes: string[]): Project {
  let next = project
  for (const c of project.clips) {
    if (!c.graphic) continue
    const again = placeAgain(next, c.id)
    if (again.note) notes.push(again.note)
    next = again.project
  }
  return next
}

/**
 * What a background drawing was drawn for: the project open then, its canvas
 * (none for a depth bake, which does not depend on it), the asset it lands
 * on, and for text, solid and title the clip's spec object that was drawn.
 */
interface DrawnFor {
  generation: number
  canvas: { width: number; height: number; fps: number } | null
  assetId: string
  spec?: { clipId: string; field: 'text' | 'solid' | 'title'; drawn: unknown }
}

/**
 * The one door for a background result (a redraw at a new canvas, a Card
 * ring's frames, a depth bake): written WITHOUT an undo step, without
 * clearing Redo and without ending a run, as `fillAssetPath` and
 * `rebakeFollowed` write. Each of these used to land through update(): an
 * invisible undo step the first presses of Cmd+Z took back, and a landing
 * after an undo wiped Redo. Written only if it still applies — the same
 * project, the asset still there, the canvas it was drawn at, and the very
 * spec that was drawn; otherwise skipped (a newer draw is coming, or the
 * change was undone). True when it landed.
 */
function landDrawing(drawn: DrawnFor, write: (project: Project) => Project): boolean {
  const s = useEditor.getState()
  if (s.projectGeneration !== drawn.generation) return false
  const p = s.project
  if (!drawingApplies(drawn, p)) return false
  const next = write(p)
  if (next === p) return false
  useEditor.setState({ project: next, dirty: true })
  landInRunStep((top) => drawingApplies(drawn, top), write)
  return true
}

/** The canvas it was drawn at, its asset, and the very spec drawn, all still in `p`. */
function drawingApplies(drawn: DrawnFor, p: Project): boolean {
  const { canvas, spec } = drawn
  if (canvas && (p.settings.width !== canvas.width || p.settings.height !== canvas.height || p.settings.fps !== canvas.fps)) return false
  if (!p.assets.some((a) => a.id === drawn.assetId)) return false
  if (spec && p.clips.find((c) => c.id === spec.clipId)?.[spec.field] !== spec.drawn) return false
  return true
}

/**
 * A history-less landing made while a run's step is the newest on the
 * history (a slider dragged for seconds while a Card ring's frames or a depth
 * bake came in) is written into that step's snapshot too, when it applies
 * there: undoing the run restores that snapshot, and without this the landing
 * went with it — an asset back at the old canvas size over files on disk in
 * the new one. The run goes on (`lastRun.past` follows the new array).
 */
function landInRunStep(applies: (top: Project) => boolean, write: (project: Project) => Project): void {
  const { past } = useEditor.getState()
  if (lastRun === null || lastRun.past !== past || lastRun.epoch !== historyEpoch || past.length === 0) return
  const top = past[past.length - 1]
  if (!applies(top)) return
  const patched = write(top)
  if (patched === top) return
  const next = [...past.slice(0, -1), patched]
  lastRun = { ...lastRun, past: next }
  useEditor.setState({ past: next })
}

/** The newest picture version issued per clip this session (solid and title). */
const issuedVersions = new Map<string, number>()

/**
 * A solid's or a title's next picture version: one past both its spec's and
 * the highest this session ever issued for the clip, so two different
 * pictures never share a version (the preview keys its element and its URL
 * by it) — `spec.version + 1` re-issued an undone state's number after an undo.
 */
function nextPictureVersion(clipId: string, specVersion: number): number {
  // A card a file gave no version would be NaN for ever, the same picture to the preview after every redraw.
  const next = Math.max(Number.isFinite(specVersion) ? specVersion : 0, issuedVersions.get(clipId) ?? 0) + 1
  issuedVersions.set(clipId, next)
  return next
}

/** A clip set to `frames` long, clamped as setClipDuration clamps (setPaper's retime uses the same). */
function withClipDuration(p: Project, clipId: string, frames: number): Project {
  return {
    ...p,
    clips: p.clips.map((c) => {
      if (c.id !== clipId) return c
      const asset = p.assets.find((a) => a.id === c.assetId)
      // A still can be held as long as you like; a video or a sound cannot be
      // stretched past what is left of it after its in-point.
      // Divided by speed: at half speed a second of footage covers two
      // seconds of timeline, so the ceiling is twice as far away.
      const ceiling = maxDurationAtSpeed(c, asset, clipSpeed(c))
      return { ...c, duration: Math.max(1, Math.min(ceiling, Math.round(frames))) }
    })
  }
}

/** The one bake a run of trims costs, `GRAPHIC_TRIM_REBAKE_MS` after the last of them. */
function rebakeWhenTrimRests(clipId: string, rebake: () => Promise<void>): void {
  const pending = trimRebakes.get(clipId)
  if (pending !== undefined) clearTimeout(pending)
  trimRebakes.set(
    clipId,
    setTimeout(() => {
      trimRebakes.delete(clipId)
      void rebake()
    }, GRAPHIC_TRIM_REBAKE_MS)
  )
}

export const HELD_UNTIL_BUILD = 'Its last picture stays to the end. Press Build in Narration to print the rest.'
/** Said as a poster's moving picture gets longer than its print. At another speed it is the person's own, and a Build leaves it alone (posters/films.ts `typedUnder`). */
function sayHeld(before: Project, clipId: string): void {
  const heldIn = (project: Project): boolean => {
    const clip = project.clips.find((c) => c.id === clipId)
    const print = project.assets.find((a) => a.id === clip?.assetId)
    return clip?.poster?.part === 'picture' && print?.cutout?.film !== undefined && clip.speed === undefined && !clip.ramp && !clip.hold && clip.inPoint + clip.duration > print.durationFrames
  }
  const { project, notices, notify } = useEditor.getState()
  if (heldIn(project) && !heldIn(before) && !notices.some((n) => n.text === HELD_UNTIL_BUILD)) notify(HELD_UNTIL_BUILD, 'info')
}

/**
 * Where a card cut to a shape stood as a whole card, this session, for the
 * way back (`setCardShape`), and the scale its shape was given then: while
 * that is still its scale, the next shape is fitted to the card again and not
 * to the shape before it, which would make it smaller with every press.
 *
 * By the shape's own object and not by the clip: an undo puts that very object
 * back on the clip, and with it the card THAT cut was made from. By the clip,
 * the last cut's answer stood for all of them: a bar undone and pressed again
 * came out smaller than it was, and Card could put the block back where it had
 * stood in a part of the history that was undone.
 */
const shapedCards = new WeakMap<CardShape, { card: Clip['transform']; scale: number | null }>()

/** A clip after `dotsAgain`, whose dots are another object now, with the way back they had. */
function withItsCard(was: Clip, now: Clip): Clip {
  const kept = was.solid?.shape && shapedCards.get(was.solid.shape)
  if (!kept || now === was) return now
  const untouched = kept.scale === was.transform.scale && was.transform.scaleY === undefined
  shapedCards.set(now.solid!.shape!, { card: kept.card, scale: untouched ? now.transform.scale : null })
  return now
}

/** Each colour card's or title's picture being drawn, per clip: the next draw starts when it is over. */
const cardDraws = new Map<string, Promise<void>>()

/**
 * A colour card's or a title's picture drawn again, from its spec as it is
 * when the draw STARTS, at the canvas as it is then, landed history-less
 * through `landDrawing` with a fresh version (`nextPictureVersion`) — and
 * only if that spec, that canvas and that project are still the ones open.
 * Serialised per clip: main writes ONE file per clip (titles.ts), so two
 * draws of one card running at once could leave the older picture on disk
 * under the newer version. Nothing for a project other than `generation`.
 * Rejects when the render fails; the caller says so or not.
 */
function drawCard(clipId: string, generation: number): Promise<void> {
  const drawing = (cardDraws.get(clipId) ?? Promise.resolve()).then(() => drawCardNow(clipId, generation))
  const over = drawing.catch(() => undefined)
  cardDraws.set(clipId, over)
  void over.then(() => {
    if (cardDraws.get(clipId) === over) cardDraws.delete(clipId)
  })
  return drawing
}

async function drawCardNow(clipId: string, generation: number): Promise<void> {
  const s = useEditor.getState()
  if (s.projectGeneration !== generation) return
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (!clip) return
  const { width, height, fps } = s.project.settings
  const at = (field: 'solid' | 'title', drawn: unknown): DrawnFor => ({
    generation,
    canvas: { width, height, fps },
    assetId: clip.assetId,
    spec: { clipId, field, drawn }
  })
  /*
   * The new path AND the new size.
   *
   * A generated card is redrawn at the current canvas size, but the asset
   * kept whatever dimensions it was probed with when it was created. So
   * after an aspect change the file was 1080x1920 and the project still
   * believed 1920x1080 — and everything measured against an asset's size
   * (the crop solver, the camera move's pre-scale) worked from the wrong
   * number for the rest of the session. The file is overwritten in place,
   * so the version is what tells the preview to reload it.
   */
  /*
   * A record another clip also uses (an old project's split card, both halves
   * on one record) is not repointed: that moved the other half's picture too,
   * while the export now draws each half its own (Round 4 item 3). The draw
   * lands on a record of this clip's own, its id made once so the run's step
   * gets the same one.
   */
  const ownId = s.project.clips.some((c) => c.id !== clipId && c.assetId === clip.assetId)
    ? ownAssetFor(s.project, clip)?.id
    : undefined
  const repoint = (path: string) => (p: Project): Project => {
    const shared = ownId !== undefined && p.clips.some((c) => c.id !== clipId && c.assetId === clip.assetId)
    if (!shared) {
      return { ...p, assets: p.assets.map((a) => (a.id === clip.assetId ? { ...a, path, width, height } : a)) }
    }
    const source = p.assets.find((a) => a.id === clip.assetId)
    if (!source) return p
    return {
      ...p,
      assets: [...p.assets, { ...source, id: ownId, path, width, height }],
      clips: p.clips.map((c) => (c.id === clipId ? { ...c, assetId: ownId } : c))
    }
  }
  if (clip.solid) {
    const spec = clip.solid
    const drawn = { ...spec, version: nextPictureVersion(clipId, spec.version) }
    const path = await window.forge.renderSolid({ ...drawn, clipId, width, height })
    landDrawing(at('solid', spec), (p) => {
      const q = repoint(path)(p)
      return { ...q, clips: q.clips.map((c) => (c.id === clipId ? { ...c, solid: drawn } : c)) }
    })
  } else if (clip.title) {
    const spec = clip.title
    const drawn = { ...spec, version: nextPictureVersion(clipId, spec.version) }
    const path = await window.forge.renderTitle({ template: drawn.template, texts: drawn.texts, clipId, width, height, pin: drawn.pin === true })
    landDrawing(at('title', spec), (p) => {
      const q = repoint(path)(p)
      return { ...q, clips: q.clips.map((c) => (c.id === clipId ? { ...c, title: drawn } : c)) }
    })
  }
}

/**
 * The colour cards and the words of posters that were just laid, or that wear
 * another look: drawn one after the other in the background and landed with no
 * undo step. The preview draws words live but shows a card from its picture,
 * so the cards come first; the export draws all of them again (exportBake.ts).
 */
async function drawLaid(solidClipIds: readonly string[], textClipIds: readonly string[]): Promise<void> {
  const { projectGeneration: generation } = useEditor.getState()
  let failed: unknown = null
  for (const clipId of solidClipIds) await drawCard(clipId, generation).catch((err) => (failed ??= err))
  if (failed !== null) useEditor.getState().notify(caughtError(failed))
  for (const clipId of textClipIds) {
    const { project, projectGeneration } = useEditor.getState()
    if (projectGeneration !== generation) return
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.text) continue
    const { width, height, fps } = project.settings
    const path = await bakeText(clip.text, clipId, width, height).catch(() => null)
    if (path) landDrawing({ generation, canvas: { width, height, fps }, assetId: clip.assetId, spec: { clipId, field: 'text', drawn: clip.text } }, (p) => ({ ...p, assets: p.assets.map((a) => (a.id === clip.assetId ? { ...a, path, width, height } : a)) }))
  }
}

/** `drawCard`, with a failure said on screen as the old setSolid and setTitleText said it. */
function drawCardSaying(clipId: string, generation: number): Promise<void> {
  return drawCard(clipId, generation).catch((err) => useEditor.getState().notify(caughtError(err)))
}

/**
 * The one redraw a run of edits to a colour card or a title costs: after the
 * control rests (`rebakeWhenTrimRests`, the per-clip timer), from the latest
 * spec. The timer is the store's, so closing the control or changing the
 * selection mid-drag loses nothing.
 */
function drawCardWhenRests(clipId: string): void {
  const generation = useEditor.getState().projectGeneration
  rebakeWhenTrimRests(clipId, () => drawCardSaying(clipId, generation))
}

/**
 * After an undo or a redo: the colour cards and titles whose picture on disk
 * may no longer be the restored one's — their spec differs between the
 * project left and the one restored, or the canvas does, or the card was not
 * in the project left at all (an undone delete, a redone paste: a pasted card
 * undone before its own picture landed came back pointing at its source's
 * file) — drawn again. Nothing else: every other drawn kind is drawn from its
 * spec in the preview and again on the way to an export.
 */
function redrawRestoredCards(left: Project, restored: Project): void {
  const canvasMoved = left.settings.width !== restored.settings.width || left.settings.height !== restored.settings.height
  const generation = useEditor.getState().projectGeneration
  for (const clip of restored.clips) {
    const field = clip.solid ? 'solid' : clip.title ? 'title' : null
    if (!field) continue
    const was = left.clips.find((c) => c.id === clip.id)
    if (canvasMoved || was === undefined || was[field] !== clip[field]) void drawCardSaying(clip.id, generation)
  }
  // The moving prints that were made since: the project it goes back to says they are not here.
  void useEditor.getState().makeFilmsAgain(false)
}

/** A style change's graphic redraw, waiting for the control to rest (the accent colour well fires per move). */
let graphicStyleRebake: ReturnType<typeof setTimeout> | undefined
function rebakeGraphicClipsWhenRest(get: () => EditorState): void {
  if (graphicStyleRebake !== undefined) clearTimeout(graphicStyleRebake)
  graphicStyleRebake = setTimeout(() => {
    graphicStyleRebake = undefined
    rebakeGraphicClips(get)
  }, GRAPHIC_TRIM_REBAKE_MS)
}

/** Said when Find graphics is pressed while a Find is still asking (docs/CLIPS.md §6.6; not the plan's words). */
/**
 * Why Remove from project waits: a build is running that read the pool
 * before it awaited something (the beats, the depth, the model) and will
 * place clips of the files it read. A file taken out meanwhile would come back
 * as clips pointing at an asset that is gone, which no export can draw.
 */
export const REMOVE_WAITS = 'Wait for the build that is running to finish'

/** REMOVE_WAITS while a build that places pool files runs (a reel, the grid, the Director), else null. */
export function removeWaits(s: Pick<EditorState, 'reelBuilding' | 'gridBuilding' | 'directing' | 'postersBuilding'>): string | null {
  return s.reelBuilding || s.gridBuilding || s.directing || s.postersBuilding ? REMOVE_WAITS : null
}

/** The two tiles that build a reel on the reel's own state (reelBuilding), by their on-screen names. */
export type ReelMaker = 'Beat sync' | 'One photo'

/** The tiles whose builds hold each other back (Round 7, item 2): one id per TILE, so the two reel tiles differ. */
export type BuildSelf = 'director' | 'beat-sync' | 'one-photo' | 'grid' | 'film-strip' | 'strips' | 'narration'

/**
 * The on-screen name of a build that is running and is not `self`'s own, or null (Round 7, item 2). Two makers
 * at once each read the project before they awaited and wrote it after, so whichever landed second wiped the
 * other's work or slid past it. Film strip is synchronous and never runs; `self` null (Place props) waits on any.
 */
export function buildRunning(
  s: Pick<EditorState, 'directing' | 'reelBuilding' | 'reelMaker' | 'gridBuilding' | 'stripsBuilding' | 'postersBuilding'>,
  self: BuildSelf | null
): string | null {
  if (s.directing && self !== 'director') return 'the Director'
  if (s.reelBuilding) {
    const maker = s.reelMaker ?? 'Beat sync'
    const own = (maker === 'Beat sync' && self === 'beat-sync') || (maker === 'One photo' && self === 'one-photo')
    if (!own) return maker
  }
  if (s.gridBuilding && self !== 'grid') return 'Grid split'
  if (s.stripsBuilding && self !== 'strips') return 'Strip flashes'
  if (s.postersBuilding && self !== 'narration') return 'Narration'
  return null
}

/** The page of Narration that is printing and is not `self`, or another build, by its name; or null. The two pages print by one printer. */
export function narrationWaits(s: Parameters<typeof buildRunning>[0] & Pick<EditorState, 'talkWork' | 'posterWork' | 'posterLook' | 'posterMatching'>, self: 'words' | 'video'): string | null {
  const other = buildRunning(s, 'narration')
  if (other !== null || self === 'words') return other ?? (s.talkWork ? 'My video' : null)
  return !s.talkWork && (s.postersBuilding || s.posterWork || s.posterLook || s.posterMatching !== null) ? 'My words, my photos' : null
}

/** Said under a build button, and by the build itself when pressed, while another build runs (Round 7, item 2). */
export function buildWaitsLine(name: string): string {
  return `Wait for ${name} to finish`
}

/** Where a pool tile's right-click menu was opened, and on which file (MediaPool.tsx PoolMenu). */
export interface PoolMenuTarget {
  assetId: string
  x: number
  y: number
}

/** Where a folder header's menu was opened, and on which folder (MediaPool.tsx FolderMenu). */
export interface FolderMenuTarget {
  folder: string
  x: number
  y: number
}

/** The "save this look" form's three boxes, as typed (OUTPUT's "My look"). */
export interface LookDraft {
  name: string
  /** Who made it: the header's author line; may be empty. */
  author: string
  /** The header's licence line, in the maker's words; may be empty. */
  licence: string
}

/**
 * A folder's name being typed in the Upload panel, in place: a new folder
 * (`from` null; `moving` are the files its making also moves in, from a
 * tile's "New folder…") or a folder being renamed (`from` its name).
 * Window state, never saved.
 */
export interface FolderEdit {
  from: string | null
  draft: string
  moving?: string[]
}

export const GRAPHICS_BUSY_NOTE = 'Graphics are still being found — wait for that run to finish'
/**
 * Said when Find graphics is pressed on a clip with no transcript, or whose
 * span shows no transcribed word (not the plan's words): nothing is asked,
 * cleared or recorded.
 */
export const GRAPHICS_NO_SPEECH_NOTE = 'This clip shows no transcribed speech — no graphics were looked for, and nothing changed'
/**
 * Whether a footage clip holds speech for the graphics pass (§6.6 "Where it
 * runs": "whose span holds speech"): its asset has a transcript and its span
 * shows at least one of its words, i.e. `graphicsMenuFor` gives a menu.
 */
function holdsSpeech(project: Project, clip: Clip): boolean {
  const transcript = project.transcripts[clip.assetId]
  return transcript !== undefined && graphicsMenuFor(project, clip, transcript).length > 0
}
/** Said when the clip was removed while its graphics were being found (not the plan's words). */
export const GRAPHICS_CLIP_GONE_NOTE = 'The clip was removed while its graphics were being found — nothing was placed'

/**
 * A row of the Transcript tile's dropped graphics (try-out 1, 2026-11-15): the
 * drop as Find recorded it (or as Add graphic from these words listed it,
 * piece 5), the reason Add was last refused (for a by-hand row, first the
 * note that it was not added: `FROM_WORDS_LISTED_NOTE`), and the graphic
 * clip Add placed (the row is not listed while that clip is on the timeline,
 * so an undo of the Add, or Drop on the graphic, lists it again).
 */
export type ShownDrop = GraphicDrop & { refused?: string; addedAs?: string }

/**
 * The `lastGraphics.model` of a list started by **Add graphic from these
 * words** on a clip with no Find of its own listed (not a model's id, and not
 * 'baseline', so the tile does not say that no model's answer was used in a
 * run that never ran). On a clip whose Find is listed, a by-hand row joins
 * that list. Either way a later Find on the clip replaces the list, by-hand
 * rows included (the button is greyed while a Find runs, so only on purpose).
 */
export const BY_HAND_MODEL = 'by-hand'

/**
 * The Transcript tile's pick as **Add graphic from these words** reads it
 * (`pickForGraphic`), or null: no pick on `clipId`, a pick made over other
 * words than the clip plays now (the rows do not show it either), a hold or
 * a lifted sound (no rows), no transcript.
 */
export function wordsPickOf(project: Project, clipRun: ClipRun | null, clipId: string): WordsPick | null {
  if (!clipRun || clipRun.clipId !== clipId || !clipRun.run) return null
  const clip = project.clips.find((c) => c.id === clipId)
  const transcript = clip ? project.transcripts[clip.assetId] : undefined
  if (!clip || !transcript || clip.hold || clip.audioDetached || clip.graphic !== undefined) return null
  const words = clipWords(transcript, clipSourceWindow(clip, project.settings.fps))
  if (!words || words.transcript !== clipRun.words) return null
  return pickForGraphic(transcript, words, clipRun.run)
}

/** The head every dropped graphic's note carries (the validator's and applyGraphics'): such a note is a row, not a note. */
const DROPPED_GRAPHIC_HEAD = 'graphic dropped: '

/**
 * A Find run's one line (not the plan's words): how many graphics landed, how
 * many wait to have their number checked, how many notes. True whether a
 * model answered, none did, or (lane T4) the baseline's graphics were used.
 */
export function graphicsRunNote(placed: number, waiting: number, notes: number): string {
  const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
  return `Graphics: ${placed} placed${waiting > 0 ? `, ${waiting} to check` : ''}${notes > 0 ? ` — ${count(notes, 'note')}` : ''}`
}

/** Direct's notice when the pictures are all left out of the ad (docs/BETA.md R2 item 3): a toast, not rowed. */
export const ALL_LEFT_OUT = 'Everything in the Director’s list is left out of the ad. Put one back first.'

/** Direct's button while it asks again because the first answer ran out of room (askStructured's 'no-room' retry). */
export const DIRECT_STAGE_MORE_ROOM = 'asking again with more room'

/**
 * Grid split's and Strip flashes' toast, after the count, when their song is on the timeline but gave no beats
 * (docs/BETA.md R1): they are built anyway, on their own even pace, as with no song at all. Which line is by what
 * happened (`tileBeatsLine`), so it is true of the song: read and with too few beats (NONE), or not read at all
 * (UNREAD, or NO_HELPER when the AI helper is not installed — the whole-group review).
 */
export const TILE_BEATS_NONE = "no beats to land on were found in the song, so they keep an even pace"
export const TILE_BEATS_UNREAD = "the song's beats could not be read, so they keep an even pace. To land on the beats, see the AI helper in Settings."
export const TILE_BEATS_NO_HELPER = "landing on the song's beats needs the AI helper, so they keep an even pace. Install it in Settings, then try again."

/** The tile's line for a song with no beats to land on: whether it was read, and if not, whether the helper is installed. */
export function tileBeatsLine(unread: boolean, status: SidecarStatus | null): string {
  if (!unread) return TILE_BEATS_NONE
  return status?.state === 'absent' ? TILE_BEATS_NO_HELPER : TILE_BEATS_UNREAD
}

/**
 * Beat sync's and One photo's toast when the song's beats could not be read (docs/BETA.md R1). These two cut on
 * nothing but the beats, so nothing is built; never the error's own text, which can name a folder. Which of the
 * two lines is by the AI helper's status (`reelBeatsLine`): "install it" only when it is not installed.
 */
export const REEL_BEATS_NO_HELPER = "This tool cuts on the song's beats, and reading them needs the AI helper. Install it in Settings, then try again."
export const REEL_BEATS_UNREAD = "The song's beats could not be read, and this tool cuts on them. Try another song, or see the AI helper in Settings."

/**
 * A reel maker's Stop that placed nothing (Beat sync, One photo; Round 7 item 7): said once, from the build's
 * `finally`, only when it was stopped, nothing was placed and the project is still the one it started in. The
 * Director's Stop says the same sentence.
 */
export const REEL_STOPPED = 'Stopped. Nothing was placed.'
/** Its cuts are on another part of the song by then, or on another song. */
export const REEL_SONG_CHANGED = 'The song was changed while the reel was being made, so nothing was placed. Build it again.'

/** Beat sync and One photo at the track ceiling, with every video track busy under the song (Round 7, item 1). */
export const REEL_NO_LANE =
  'Every video track has clips under the song, and no more tracks can be added. Move some, then build again.'

/** Film strip at the track ceiling, with every video track busy at the playhead (Round 7, item 3). */
export const FILMSTRIP_NO_LANE =
  'Every video track has clips at the playhead, and no more tracks can be added. Move some, then build again.'

/** Cut to words could not read the song's words: the reel is built on the beats, and the plain reason follows. */
export const LYRICS_FAILED = 'Could not read the words, so the reel is cut on the beats alone.'

/** The reel's depth loop stopped at a bake's failure: one notice for the build, the plain reason after it (Round 7, item 9). */
export const DEPTH_FAILED = 'Depth could not be baked, so the photos keep the ordinary move.'

/** The reel's one notice for the photos that came back too flat to separate (Round 7, item 9). */
export function depthFlatLine(flat: number, baked: number): string {
  return `${flat} of ${baked} photos are too flat to separate, so they keep the ordinary move.`
}

/** The reel's line for an unread song: the install line only when the helper is not installed. */
export function reelBeatsLine(status: SidecarStatus | null): string {
  return status?.state === 'absent' ? REEL_BEATS_NO_HELPER : REEL_BEATS_UNREAD
}

/**
 * A tool's song, read for its beats: the analysis, or null when the ask failed (no AI helper, a helper that
 * stopped). Never thrown, so the tool's own catch never shows the bridge's text for it. Direct asks through
 * `beatsFor` (shared/director/run.ts) instead, which also says when an answer has too few beats to cut on.
 */
async function readBeats(path: string, range: { startMs: number; endMs: number }): Promise<MusicAnalysis | null> {
  return Promise.resolve()
    .then(() => window.forge.analyseBeats(path, range))
    .catch((err: unknown) => {
      console.warn('The beats could not be read', err)
      return null
    })
}

/** The part of its file a song plays, in ms: made faster, it is through more of it in the same time. */
function playedOf(song: Clip, fps: number): { startMs: number; endMs: number; speed: number } {
  const at = (frame: number): number => framesToSeconds(frame, fps) * 1000
  return { startMs: at(song.inPoint), endMs: at(song.inPoint + sourceFramesFor(song)), speed: clipSpeed(song) }
}

/** A reel's first picture is there when its song begins, not at the song's first beat: until then the screen was black. */
function openWithSong(first: { startFrame: number; durationFrames: number }, song: Clip): void {
  if (first.startFrame <= song.start) return
  first.durationFrames += first.startFrame - song.start
  first.startFrame = song.start
}

/** The transitions a reel's plan called for, once its clips are there: each has the one before it to blend from. */
function withReelTransitions(project: Project, clips: readonly Clip[], tiers: readonly (TransitionTier | null)[]): Project {
  const catalogue = useCatalog.getState().transitions
  return tiers.reduce<Project>((next, tier, index) => {
    const id = tier === null || index === 0 ? null : pickTransition(tier, index, catalogue)
    if (!id) return next
    // Short: a long dissolve between stills reads as a screensaver.
    const frames = Math.round(project.settings.fps * (tier === 1 ? 0.32 : 0.22))
    // Anchored, never rippled: every one of these starts on a beat, a drop
    // or a sung word, and `addTransition` would drag them all off it.
    return anchorTransitionOn(next, clips[index].id, id, frames)
  }, project)
}

/** The choice of a reel's files is no edit of the film: it is written with no step of undo, and an undo leaves it (withChoiceOf). */
function chooseForReel(change: (project: Project) => Project): void {
  useEditor.setState((s) => {
    const project = change(s.project)
    return project === s.project ? s : { project, dirty: true }
  })
}

const stopLook = (id: string): void => void window.forge.cancelVideoCuts(id).catch(() => undefined)

/**
 * The song a reel was read from, where it stands now: it can be moved while the
 * videos are looked through or depth is made. Null where another part of it, or
 * another song, would be heard under the reel.
 */
function songStill(read: Clip, fps: number): Clip | null {
  const project = songsWhole(editor().project)
  const now = songClip(project)
  const same = now?.assetId === read.assetId && now.inPoint === read.inPoint && now.duration === read.duration && clipSpeed(now) === clipSpeed(read)
  return same && project.settings.fps === fps ? now : null
}

/**
 * Looks through a reel's videos for cuts of their own and for where their
 * pictures end, one at a time, each file once while the app is open. The ids of
 * those that could not be: they are one take each, and nothing stops for them. A
 * Stop ends it at once (WaitStopped).
 */
async function lookThrough(files: readonly MediaAsset[], fps: number, signal: AbortSignal, left: () => boolean): Promise<string[]> {
  const asks = toLookThrough(files, editor().videoCuts)
  // A long one is only asked where it ends: nobody waits for that.
  const long = asks.filter((asset) => isLongVideo(asset, fps))
  const looks = asks.filter((asset) => !long.includes(asset))
  const unread: string[] = []
  const heard = window.forge.onVideoCutsProgress(({ id, done }) => {
    if (id === reelLook) useEditor.setState({ reelProgress: done })
  })
  try {
    for (const asset of [...long, ...looks]) {
      const i = looks.indexOf(asset)
      if (i >= 0) useEditor.setState({ reelStage: looks.length === 1 ? 'looking through the video' : `looking through video ${i + 1} of ${looks.length}`, reelProgress: 0 })
      const id = (reelLook = crypto.randomUUID())
      try {
        const found = await untilStopped(window.forge.findVideoCuts({ id, path: asset.path, durationMs: framesToSeconds(asset.durationFrames, fps) * 1000, fps: asset.fps ?? fps }), signal)
        useEditor.setState((s) => ({ videoCuts: { ...s.videoCuts, [cutsKey(asset)]: found } }))
      } catch (err) {
        if (err instanceof WaitStopped) throw err
        // Without the reason: what a program says of a file names it.
        console.warn('A video could not be looked through')
        unread.push(asset.id)
      }
      if (left()) return unread
    }
    return unread
  } finally {
    reelLook = null
    heard()
    if (!left()) useEditor.setState({ reelStage: null, reelProgress: null })
  }
}

/** Direct's note when its graphics pass failed: the spine stands (docs/CLIPS.md §6.6, "Where it runs"; not the plan's words). */
export function graphicsSkippedNote(why: string): string {
  return `graphics were skipped — ${why}`
}

/**
 * The graphics pass over footage clips (docs/CLIPS.md §6.6, §6.10), shared by
 * Find and Direct: `runGraphicsPass` (director/run.ts, the loop the eval runs
 * too) with each window asked once through the spine's own route
 * (`askStructured` over the bridge's `directorComplete`; the key never leaves
 * the main process), and §6.10's `baselineGraphics` for every window whose
 * answer is rejected or that no model answered, and only those. `model` is
 * the last model that answered, null when none did. Never throws for a
 * failed ask or a failed baseline.
 */
function askGraphicsPass(
  project: Project,
  clips: readonly Clip[],
  onRetry?: (why: RetryReason) => void,
  options: Pick<GraphicsPassOptions, 'signal' | 'onPart'> = {}
): ReturnType<typeof runGraphicsPass> {
  return runGraphicsPass(
    project,
    clips,
    async (request) => {
      const asked = await askStructured(stoppableComplete(options.signal), request, onRetry)
      return {
        answer: answerOf(asked),
        model: { id: asked.result.model, runtime: asked.result.provider },
        notes: asked.notes
      }
    },
    { baseline: baselineGraphics, ...options }
  )
}

/**
 * The bridge's `directorComplete`, stopped by `signal` (fine-tuning Round 7,
 * items 11 and 12): once it aborts, the wait ends at once with `WaitStopped`
 * and every later ask is refused before it is sent, so `askStructured`'s
 * "asking again" never goes out after a Stop. Main is not told (no channel):
 * a request already sent runs to its own end there and its answer is dropped.
 * Without a signal, the bridge's own call.
 */
export function stoppableComplete(signal?: AbortSignal): (request: CompletionRequest) => Promise<CompletionResult> {
  return (request) => {
    if (signal?.aborted) return Promise.reject(new WaitStopped())
    return untilStopped(window.forge.directorComplete(request), signal)
  }
}

/** Find graphics stopped: nothing lands, the clip's earlier graphics stay (Round 7, item 12). */
export const GRAPHICS_STOPPED = 'Stopped. No graphics were placed.'

/** Said when the Director's graphics pass was stopped: the ad stands (fine-tuning Round 7, item 11). */
export const DIRECT_GRAPHICS_STOPPED = 'The graphics were skipped: you stopped waiting for the model.'

/** The Direct button's Stop, its title and its label (fine-tuning Round 7, item 11). */
export const STOP_DIRECTING = 'Stop directing'

/**
 * The Director's refusal when the person's own clips sit where the ad would go
 * (fine-tuning Round 7, item 23): no lock is offered (no control sets one).
 */
export function adInTheWayLine(trackName: string, clips: number): string {
  return clips === 1
    ? `${trackName} has 1 clip where the ad would go. Move it out of that stretch or onto another video track, then direct again.`
    : `${trackName} has ${clips} clips where the ad would go. Move them out of that stretch or onto another video track, then direct again.`
}

/**
 * The beat period, in seconds, where an ad ending at `endFrame` stops on its
 * grid: the gap from the last beat at or before the end to the next one, or
 * the gap before it when the grid ends there. Null with fewer than two beats.
 */
export function beatSecondsAtEnd(grid: { fps: number; beats: readonly number[] }, endFrame: number): number | null {
  const { beats } = grid
  if (beats.length < 2) return null
  let at = 0
  for (let i = 0; i < beats.length; i++) if (beats[i] <= endFrame) at = i
  const gap = at + 1 < beats.length ? beats[at + 1] - beats[at] : beats[at] - beats[at - 1]
  return gap > 0 ? gap / grid.fps : null
}

/**
 * Direct's result notice (fine-tuning Round 7, item 19): what was made, the
 * notes, and, when the ad is shorter than the Length typed, how long it really
 * is and, when the song is the reason, the song's length. Whole seconds.
 *
 * The ad ends on the last beat at or before the Length (rhythm.ts rhythmGrid),
 * so up to one beat short is the Length kept, not missed: the clause is said
 * only when the ad is short by more than `beatSeconds` (the grid's beat period
 * at the ad's end), or by more than a second when there is no grid.
 */
export function directResultLine(o: {
  head: string
  shots: number
  cards: number
  notes: number
  asked: number | null
  real: number
  songSeconds: number | null
  beatSeconds?: number | null
}): string {
  const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
  const real = Math.round(o.real)
  const shorter =
    o.asked !== null && real < o.asked && o.asked - o.real > (o.beatSeconds ?? 1) + 1e-6
      ? `, ${real} s long, not the ${o.asked} s asked for${
          o.songSeconds !== null && o.songSeconds < o.asked ? `: the song is ${Math.round(o.songSeconds)} s long` : ''
        }`
      : ''
  return `${o.head}: ${count(o.shots, 'shot')}, ${count(o.cards, 'card')}${o.notes > 0 ? `, ${count(o.notes, 'note')}` : ''}${shorter}`
}

/**
 * Dragging a slider over an existing key must not silently reset its easing —
 * the value is what changed, not the shape of the curve leaving it.
 */
/** Said when zoom keys take a camera move off a clip. */
const MOVE_TAKEN_OFF = 'Camera move taken off — zoom keys and a camera move both scale the picture'

function keepEase(existing: Keyframe[], frame: number): { ease?: Ease } {
  const previous = existing.find((k) => k.frame === frame)
  return previous?.ease ? { ease: previous.ease } : {}
}

export interface Notice {
  id: number
  text: string
  tone: 'error' | 'info'
  /** What it says by now, of something that changes or passes while it stands. Null: it is over, and the message goes. */
  now?: (s: EditorState) => string | null
}

/**
 * The brief the Director panel edits.
 *
 * `seconds: null` means "the default" — thirty seconds or the music,
 * whichever is shorter — so the field can be left blank. Only `product` is
 * required; the rest is filled in from it when it is empty.
 */
export interface DirectBrief {
  product: string
  benefit: string
  audience: string
  tone: Tone
  cta: string
  seconds: number | null
  language: string
}

/** A problem as the Director's notes show it: where, then what — or only what, for a note about the whole ad (path '$'). */
export const describeProblem = (p: Problem): string => {
  const where = p.path.replace(/^\$\.?/, '')
  return where ? `${where}: ${p.message}` : p.message
}

/**
 * Direct's note when the model's plan could not be used: what was built first,
 * then why, in plain words (R2 item 5). The why is a whole sentence of its own
 * ("…, then try again." asks for another press of Direct, not of the ad).
 */
export const modelPlanUnusedNote = (plain: string): string =>
  `The model's plan could not be used, so the standard cut was built. ${/[.!?]$/.test(plain) ? plain : `${plain}.`}`

/**
 * The gate's note for a near-copy it did not use, by the pictures' names: a
 * slot's id never reaches the screen (rule B). Not "left out": that is the
 * person's own switch in the Director's list.
 */
export function gateNote(l: { slot: string; why: string }, slots: readonly Slot[]): string {
  const name = (id: string): string => slots.find((s) => s.id === id)?.label ?? 'a picture'
  return `${name(l.slot)} not used: ${l.why.replace(/\bslot_\d+\b/g, name)}`
}

/** Every slot code in a text as its picture's name, as the Director panel names it; 'a picture' when unknown. */
export function namedSlots(text: string, slots: readonly Slot[]): string {
  return text.replace(/\bslot_\d+\b/g, (id) => slots.find((s) => s.id === id)?.label ?? 'a picture')
}

/**
 * A spine problem as the Director's notes show it (fine-tuning Round 7, item
 * 15): its words alone, never the field path ('shots[3].move: '), and every
 * picture by its name, never its code. At display time only: the validators'
 * own messages keep the codes, and a note never reaches a console line or the log.
 */
export function noteFor(p: Problem, slots: readonly Slot[]): string {
  return namedSlots(p.message, slots)
}

interface EditorState extends PrintingState, PostersState, PersonFinderState, TalkState {
  project: Project
  projectPath: string | null
  decisions: DecisionRecord[]
  dirty: boolean

  playhead: number
  playing: boolean
  /**
   * Everything selected, in the order it was chosen.
   *
   * `selectedClipId` below is the FIRST of these, kept in step on every change
   * so the two can never disagree. It stays because a dozen places ask "which
   * one clip is selected" and mean it — the Inspector edits one clip, the
   * curve panel draws one envelope — and converting all of them at once would
   * be a much larger change than the feature is.
   */
  selectedClipIds: string[]
  selectedClipId: string | null
  /** Cut or copied clips, waiting to be pasted. Not part of the project. */
  clipboard: Clipboard | null
  /**
   * A selected gap, which is not a clip and so cannot live in the selection.
   * Clicking an empty run between two clips picks it; Delete closes it.
   */
  selectedGap: { trackId: string; start: number; duration: number } | null
  /** Timeline horizontal scale, in pixels per frame. */
  zoom: number
  aspect: AspectKey

  /**
   * What the pointer does on the picture.
   *
   * `select` moves and scales the clip; `crop` drags the reframe rectangle,
   * which was previously reachable only by opening the split view — an odd
   * place for it, since reframing has nothing to do with comparing.
   */
  previewTool: PreviewTool
  setPreviewTool: (tool: PreviewTool) => void
  /** Rule-of-thirds guides over the picture. */
  showThirds: boolean
  /** Title-safe and action-safe rectangles, per SMPTE ST 2046-1. */
  showSafe: boolean
  toggleGuide: (guide: 'thirds' | 'safe') => void

  /*
   * The window's layout (docs/WINDOW.md §2, §3.22).
   *
   * View state, like `zoom`: what the window shows, not what the project is.
   * So newProject and loadProject leave all of it alone — opening a file does
   * not close the panel you were working in — and none of it is saved.
   */
  /** The Shelf tool whose panel is open; null is the home grid of tiles. */
  shelfTool: ShelfToolId | null
  setShelfTool: (tool: ShelfToolId | null) => void
  /** The OUTPUT strip in the left column, expanded. */
  outputOpen: boolean
  setOutputOpen: (open: boolean) => void
  /** The EXPORT strip in the left column, expanded. Its listener runs either way. */
  exportOpen: boolean
  setExportOpen: (open: boolean) => void
  /** The export being prepared before it is queued: the Exports list's first row (shared/render/exportHeadline.ts). */
  exportPreparing: ExportPreparing | null
  setExportPreparing: (preparing: ExportPreparing | null) => void
  /** How far preparation `id` has got; nothing once it was stopped, or another began. */
  advanceExportPreparing: (id: string, stage: ExportPreparing['stage'], done: number, total: number) => void
  /** The row's X: the preparation stops after the card or picture being drawn, and no export starts (ExportStrip.tsx). */
  stopExportPreparing: () => void
  /** The Curve tray beside the timeline, open past its rail. */
  trayOpen: boolean
  setTrayOpen: (open: boolean) => void
  trayTab: TrayTab
  setTrayTab: (tab: TrayTab) => void
  /**
   * The fold-out panel beside the picture (components/Foldout.tsx,
   * shared/foldout.ts): open or shut, on Clips or Transcript, and which
   * transcript that tab was asked for. View state like the rest of this
   * block: no undo step, never dirty, not saved, not kept across launches.
   */
  foldout: FoldoutState
  /** Open it on `tab` (and, given, on those words). */
  openFoldout: (tab: FoldoutTab, words?: FoldoutWords) => void
  closeFoldout: () => void
  /** On what is already showing it closes; on anything else it opens there (shared/foldout.ts `foldoutToggled`). */
  toggleFoldout: (tab: FoldoutTab, words?: FoldoutWords) => void
  /**
   * A Transcript toggle (the URL tile's for the link's words, the Transcript
   * tile's for the selected clip's): decided on the words the tab SHOWS, not
   * the ones it was asked for (shared/foldout.ts `foldoutToggledWords`).
   */
  toggleTranscript: (words: FoldoutWords) => void
  /**
   * The fold-down list that is open (components/ui/FoldDown.tsx), by its id,
   * or none: one at a time, so opening one folds the last. Held here so the
   * components that own a list keep no hook of their own. View state.
   */
  foldDownOpen: string | null
  setFoldDownOpen: (id: string | null) => void
  /** The settings window (components/SettingsWindow.tsx). Opened by the header's gear, always on its six cards. */
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  /** The page it shows, or null: its six cards. */
  settingsPage: SettingsPageId | null
  setSettingsPage: (page: SettingsPageId | null) => void
  /** Open Settings at a page: every "needs the AI helper" at the AI helper (docs/CLIPS.md §3a.4), the Director's gear at AI models. */
  openSettingsAt: (page: SettingsPageId) => void
  /**
   * The first-run setup card (components/SetupScreen.tsx, shared/setup.ts):
   * open at a window's start when the settings file has not seen it, and
   * from Help > Set Up… or Settings > About 3dit. Opening it closes Settings.
   */
  setupOpen: boolean
  setSetupOpen: (open: boolean) => void
  /** Asked once by App at the start: opens the card when the window's settings have not seen it. A failed read keeps it shut. */
  checkSetup: () => Promise<void>
  /**
   * Every way the card closes (Later, its X, Escape): shut, and seen written.
   * Cancels nothing. It forgets the subject finder's status and the card's
   * failure line, so the next opening asks again and starts clean.
   */
  closeSetup: () => void
  /**
   * The newest failure raised while the card is open (every `notify` of tone
   * error), drawn on the card's own line above its foot: the toasts sit under
   * the card's scrim. Cleared as the card opens and closes.
   */
  setupNotice: string | null

  /**
   * An autosave holding work its saved file does not, offered once at launch
   * (App.tsx's recovery bar): asked of main once, at the window's start.
   * View state, in the store so the bar's every face can be stood up the way
   * the rest of the window's are.
   */
  recoveryOffer: { file: string; name: string; savedAt: number; projectId: string | null } | null
  setRecoveryOffer: (offer: { file: string; name: string; savedAt: number; projectId: string | null } | null) => void
  /**
   * The update bar (components/UpdateBar.tsx): a newer version main's launch
   * check found, read as a stranger's (readUpdateFound), or none.
   */
  updateOffer: UpdateFound | null
  /** The bar's notice, from main's `update:available`; anything unreadable shows nothing. */
  offerUpdate: (raw: unknown) => void
  /** Later: the bar goes, and main remembers the version it offered. */
  updateLater: () => Promise<void>
  /** The Settings row's version and switch, asked of main when the row is drawn. */
  updateInfo: UpdateState | null
  refreshUpdateInfo: () => Promise<void>
  setUpdateNotice: (on: boolean) => Promise<void>
  /** "Check now" and its result line. */
  updateCheck:
    | { kind: 'idle' }
    | { kind: 'checking' }
    | { kind: 'newest' }
    | { kind: 'newer'; found: UpdateFound }
    | { kind: 'failed'; message: string }
  checkForUpdate: () => Promise<void>

  /** What the URL tile's panel has in it, kept while other tools are open. */
  ingest: IngestForm
  setIngest: (patch: Partial<IngestForm>) => void
  /**
   * Start a download. Returns once the job is QUEUED, not once it is done —
   * the clip arrives later, when `setJobs` sees the job reach `done`. With an
   * override (Clip it), its link, range and cut instead of the form's, and
   * the words and credit the clip lands with. The job's id, or null.
   */
  startIngest: (override?: IngestOverride) => Promise<string | null>

  /** The URL tile's transcript of the link in the box (§3b.1). */
  urlSource: UrlSource | null
  /**
   * Get transcript: the link's details, then its captions in the video's
   * language — or in `language`, chosen when the details name none.
   */
  /** Resolves true when this press's answer is the one kept (false after its Stop, a later press, or none sent). */
  getTranscript: (language?: string) => Promise<boolean>
  /**
   * Get transcript's Stop (fine-tuning Round 6, item 8), beside its reading
   * and fetching-captions lines: the late answer is dropped and the record
   * that was there before the press is put back (the words the person had;
   * none: the empty state). Nothing in main is aborted: a first fetch of
   * yt-dlp goes on and lands for the next press.
   */
  stopTranscript: () => void
  /**
   * yt-dlp as main last said it stands: `{ ready }`, or null while not known
   * (never asked, or the ask failed). Session only. Read by `readLinkTool`,
   * which never fetches anything ('ingest:status' runs `--version` at most).
   */
  linkTool: { ready: boolean } | null
  /**
   * Asks main whether yt-dlp is there (the URL tile's mount; the end of Get
   * transcript, Whisper for a link and a download): ONLY while it is not
   * known to be ready, so `--version` is not started after every press.
   */
  readLinkTool: () => Promise<void>
  /**
   * Pick a run of words (click, shift-click, a handle, a chapter); null clears
   * it. `anchorRow` is the row a later row shift-click extends from — the row
   * a click picked — and is null (the default) for every other way, so that
   * shift-click extends the run on screen instead.
   */
  setUrlRun: (run: WordRun | null, anchorRow?: number | null) => void
  /** Clip it: download exactly the run's span, to land with its words and the link's credit. */
  clipItFromLink: () => Promise<void>
  /** Add another clip: the rows stay, the run is cleared. Starts nothing. */
  addAnotherClip: () => void

  /** "Transcribe with Whisper" running for a link, or null (piece 3). */
  linkListen: LinkListen | null
  /** The last one that failed, or null: cleared by the next press. */
  linkListenFailed: LinkListenFailed | null
  /**
   * "Transcribe with Whisper" for the link in the box (design 7): ONLY from
   * the owner's press, which is the download's consent. Refused before
   * anything is fetched unless the AI helper can transcribe and the chosen
   * speech model is on disk (`transcribeGate`), while a press runs for any
   * link, and while the link's captions are being read. Reads the link's
   * details first when Get transcript has not (the credit, the chapters, the
   * heatmap), then main downloads the sound and the helper transcribes it with
   * the project's Listen for words. The words land as the link's, exactly as
   * captions' words do (`heardWordsLand`), marked `bySpeechModel`; a second
   * press replaces them, and with them the run and any Best clips result made
   * on the old ones.
   */
  transcribeLink: () => Promise<TranscribeOutcome>
  /** Its X: stops the press at whichever stage it is in; a stop is not a failure. */
  cancelListen: () => void
  /** Main's progress for the press running (`onListenProgress`); another link's is ignored. */
  setListenProgress: (update: ListenProgress) => void

  /** The URL tile's source when it is the person's own video (design 6), or null for a link. */
  tileFile: TileFile | null
  /**
   * Choose: the app's own file picker for ONE video or sound file, imported
   * into the project as the Upload tile imports one (one undo step; a file
   * already in the project is used as it is), and made the tile's source. The
   * box's link is cleared (its words, if fetched, come back with the link). A
   * picture, a file the importer refuses, or a closed picker changes nothing
   * but a notice.
   */
  chooseSourceFile: () => Promise<void>
  /** Back to a link: the tile's source is the empty link box again. The file stays in the project. */
  leaveSourceFile: () => void
  /**
   * "Transcribe with Whisper" on the person's own video: `transcribeAsset` on
   * its file (progress, cancel and failure as that action has them); the
   * words are the project's transcript of it, one undo step. Gated by the
   * caller as every transcription is (`transcribeGate`).
   */
  transcribeSourceFile: () => Promise<TranscribeOutcome>
  /**
   * Clip it on the person's own video's words: the picked run's stretch of the
   * file put on the timeline (`placeAssetRange`: placed where a link's clip
   * lands, `addAssetToTimeline`'s rule, and cut to the run) in ONE undo step.
   * Nothing is downloaded or copied.
   */
  clipItFromFile: () => void

  /**
   * Best clips for the link in the box (docs/CLIPS.md §7.5, sheet 27): the
   * length picked, the Analyse in flight, the last answer and what it was
   * asked for. Session state, like `urlSource`: newProject and loadProject
   * leave it alone. The rules are shared/bestclips/session.ts'.
   */
  bestClips: BestClipsState
  /** Pick a length (1, 2, 3 or 4 min); a different one clears the cards. */
  setBestClipsLength: (targetMs: number) => void
  /** Pick how many clips to find (1 to 10, `validPicks`); a different count clears the cards, as a length does. */
  setBestClipsPicks: (picks: number) => void
  /**
   * The "How many" list's Custom box, while it is open: the text typed so far
   * (refused in place until it is a whole number from 1 to 10), or null when
   * the box is not open. Session state; never in the project.
   */
  bestClipsPicksText: string | null
  setBestClipsPicksText: (text: string | null) => void
  /**
   * Analyse: the link's transcript, already fetched, through `bestClips` —
   * the model when one would answer, else the talk's own signals. Downloads
   * nothing. One at a time; an answer for a link, length or transcript no
   * longer the store's is dropped.
   */
  analyseBestClips: () => Promise<void>
  /**
   * The Clips tab's Stop on the running line (fine-tuning Round 6, item 10):
   * ends the wait of the Analyse in flight, here or for another link, at
   * once. Its cards land from the talk's own signals through the same
   * belongs check, and the next Analyse is free. Only the waiting stops: the
   * request in main runs to its own end and its answer is dropped, as with
   * the timeout.
   */
  stopBestClips: () => void
  /**
   * The size each card's clip is made (§7.5 step 0, Best clips' "Size" chip):
   * 16:9, 9:16 or 1:1. An empty timeline's project is set to it; a project
   * already that shape takes the clip with nothing asked; another shape with
   * clips on it asks first (`cardClipPlan`). Session state, 9:16 by default
   * (what "Make it vertical" on was); never in the project or a saved look.
   */
  bestClipsSize: AspectKey
  setBestClipsSize: (size: AspectKey) => void
  /**
   * How the captions look when Clip it's step 4 turns them on (the clip
   * maker's lane 3, Best clips' "Captions" chip): One look, Smart 2, Smart 3
   * or Custom, and Custom's font, size and place, each kept only once the
   * owner changes it (shared/bestclips/captionChoice.ts). Session state with
   * the Size's lifetime: never in the project or a saved look, no undo, not
   * dirty, and New Project and Open leave it alone. Not part of what Analyse
   * asks: read when a card's record is made.
   */
  bestClipsCaptions: CardCaptions
  setBestClipsCaptionChoice: (choice: CardCaptionChoice) => void
  /** One of Custom's values changed, or `null` to show the style's again. */
  setBestClipsCaptionCustom: (patch: CardCaptionCustomPatch) => void
  /**
   * The song Clip it lays under the clips it places (the clip maker's lane 4,
   * Best clips' "Music" chip; shared/bestclips/music.ts): Off, or a song of
   * the owner's own, by its PATH, name and length (never an asset id, so it
   * survives New Project and Open), and the last one chosen, so Off and back
   * is one press. Session state with the captions choice's lifetime: never
   * in the project, no undo, not dirty, not part of what Analyse asks: read
   * when a card's record is made.
   */
  bestClipsMusic: CardMusic
  /** A file chosen as a song was refused (no sound we can use): the Music list says so until its next choice or fold. */
  bestClipsMusicRefused: boolean
  /** "Choose a song…": a sound file from the computer, probed (nothing imported or copied); a file with no usable sound is refused and the choice left as it was. */
  chooseBestClipsSong: () => Promise<void>
  /** Off (false), or the last song chosen back on (true; nothing when none was ever chosen). */
  setBestClipsMusicOn: (on: boolean) => void
  /** The refusal line taken away (the Music list folded). */
  clearBestClipsMusicRefused: () => void
  /**
   * Whether Clip it blends a card's clip into the card clip before it (the
   * clip maker's lane 4, piece 2, Best clips' "Transitions" chip;
   * shared/bestclips/transitions.ts). Session state as the Music choice is:
   * never in the project, no undo, not dirty, not part of what Analyse asks,
   * survives New Project and Open: read when a card's record is made. Only a
   * card of the owner's own video uses it; for a link it counts as Off.
   */
  bestClipsTransitions: boolean
  setBestClipsTransitions: (on: boolean) => void
  /** The question step 0 asks when the timeline already has clips; null when none is open. One at a time. */
  bestClipsQuestion: BestClipsQuestion | null
  /** What Clip it did for each card, by `cardKey` (the link and the stretch): shared/bestclips/cardClip.ts. Session state. */
  bestClipsClipped: Record<string, CardClipRecord>
  /**
   * Clip it on a card (§7.5 steps 0 to 5): the card's window as the run, then
   * M0's path (`startIngest`, exact), then — once the clip lands — follow the
   * subject, captions, graphics and the music (the clip maker's lane 4),
   * each its own undo step. Asks first when
   * the timeline already has clips and the project is not the size chosen.
   */
  clipItFromCard: (card: BestClipCard) => Promise<void>
  /** The question's answer: a new project of the size chosen (this one saved first), add to this one, or null to close it. */
  answerBestClipsQuestion: (choice: CardClipChoice | null) => Promise<void>

  /** The Transcript tile's pick of a clip's words (§3b.6). */
  clipRun: ClipRun | null
  /** Pick a run of a clip's words — `words` is `clipWords`' transcript; null clears it. */
  setClipRun: (clipId: string, words: Transcript, run: WordRun | null, anchorRow?: number | null) => void
  /**
   * Cut to these words: the picked clip trimmed to the run (`clipToRange`), in
   * ONE `update()` — one undo. The pick is cleared; the clip now is the run.
   */
  cutToWords: () => void

  jobs: Job[]
  /**
   * Downloads waiting to be collected, and which project each belongs to.
   *
   * The project matters: a 4K download takes minutes, and opening a different
   * one meanwhile used to land the clip in whichever happened to be open when
   * it finished.
   */
  pendingIngests: Record<string, PendingIngest>
  collectIngest: (jobId: string) => Promise<void>

  /*
   * The reframe — following the subject (docs/CLIPS.md §4.7, §4.8). The
   * contract is shared/reframe/job.ts; the bodies are slice B's (S), and each
   * stub below says so. View-and-machine state, not the project: the helper,
   * the face finder's presence and the jobs in flight are not saved, and
   * newProject/loadProject leave `helper` and `model` alone.
   */
  reframe: ReframeStatus
  /** From the AI helper's status broadcast (App.tsx, `reframeHelperFrom`). */
  setReframeHelper: (helper: ReframeHelper) => void
  /** `faceModel({})`'s answer, or null to forget it (asked again on the dock's next mount). */
  setReframeModel: (model: ModelStatus | null) => void
  /** Ask main for the face finder's status, for Settings > AI helper. Never downloads; a failed ask leaves it unknown. */
  refreshReframeModel: () => Promise<void>
  /**
   * Follow the subject on one clip: fetches the face finder first when it is
   * not on disk (the press named its size), then starts the analysis — or
   * skips it when `project.subjects[assetId]` is this file's key and version.
   * When the job lands, ONE `update()` (one undo) writes the track, the clip's
   * `follow` and its stored crop, then `rebakeFollowed` re-pulls the moments
   * over that file's clips without an undo step of its own. Resolves once
   * the job is QUEUED (or the skip has landed), not once it is done.
   */
  reframeClip: (clipId: string, options?: { phrase?: string }) => Promise<void>
  /** `reframeClip` for every unfollowed landscape video clip on the timeline: one job per file. The canvas chip's press. Never calls `setAspect`. */
  reframeAll: () => Promise<void>
  /** Stop following: removes `follow`; the crop stays where it is at the playhead (a two-up frame: the top half's position at `size`). One undo. */
  unfollow: (clipId: string) => void
  /** Stack two people (on by default): off writes `follow.twoUp: false`, and a two-up shot frames the larger face. One undo. */
  setFollowTwoUp: (clipId: string, on: boolean) => void
  /**
   * A CropOverlay drag on a followed clip, inside the overlay's begin/commit
   * (one undo per drag). `shotIndex` is `FollowShot.index` from
   * `followKeys(…).shots`; the offset is written under that shot's
   * `startMs` exactly as followKeys returns it. SETS the offset (the drag's
   * total from where it started), never adds to it. A number is a share of
   * the crop's free-axis length (`follow.offsets`); `{ half, x, y }` is a
   * two-up half's, shares of `half` on each axis (`follow.halfOffsets`).
   */
  dragFollowOffset: (
    clipId: string,
    shotIndex: number,
    share: number | { half: 'top' | 'bottom'; x: number; y: number }
  ) => void

  notices: Notice[]

  /**
   * Files being imported now, summed over the imports in flight (Upload's and a
   * drop's): the pool's "Importing 300 files…" line (POLISH.md Round 6 item 5).
   * Session-only: never saved, never in undo.
   */
  importing: number
  /**
   * The videos this computer's preview cannot show, by `unplayableKey` (the
   * asset's id and path, so a relink drops the mark): the preview's card and
   * the pool's "No preview" badge (previewPlayable.ts; Round 6 item 1).
   * Session-only: it is this computer's decoder, never saved, never in undo.
   */
  unplayable: Record<string, true>
  /**
   * The keys `markUnplayable` has already asked the probe about, whatever it
   * answered: one probe per file per session. Session-only, like the mark.
   */
  unplayableAsked: Record<string, true>
  /**
   * Marks one, from the preview's or the thumbnail's own `<video>`: never an
   * offline file, and only once the probe has read the file (a file that went
   * missing, or that cannot be read, is never marked). Resolves whether it marked.
   */
  markUnplayable: (asset: Pick<MediaAsset, 'id' | 'path' | 'offline'>) => Promise<boolean>

  /** Per-asset transcription progress; presence means "in flight". */
  transcribing: Record<string, { progress: number | null; message?: string }>
  /** Per-asset depth-bake progress; presence means "in flight". */
  baking: Record<string, { progress: number | null; message?: string }>
  /**
   * The AI helper's status as main broadcasts it (App.tsx
   * `applyHelperStatus`), null until it has answered: the Settings row, the
   * header's dot (`helperRow`) and every control's grey (`helperCan`) read it.
   */
  helperStatus: SidecarStatus | null
  setHelperStatus: (status: SidecarStatus | null) => void
  /** The phone (Settings > Telegram) as main last said it (App.tsx); null until it has, which reads as an app that has none. */
  phoneStatus: PhoneStatus | null
  setPhoneStatus: (status: PhoneStatus) => void
  /** The helper job in the job list (`helperJobFrom`), kept by `setJobs`: the row's "Installing · <stage>". */
  helperJob: HelperJob | null
  /** The Settings row's presses: the one in flight, the last refusal, and Remove's confirm with its box. */
  helperUi: HelperUi
  /** Install, Repair, Update or Check again; Remove opens its confirm. A refusal's sentence lands in `helperUi.error`. */
  pressHelper: (kind: HelperActionKind) => Promise<void>
  /** Remove's box, "also remove the downloaded models": off by default (§16.47). */
  setRemoveModels: (models: boolean) => void
  cancelRemove: () => void
  confirmRemove: () => Promise<void>
  /**
   * The CHOSEN speech model's status (docs/CLIPS.md §16.49): what every
   * Transcribe is gated on. null until asked, when the ask failed, or right
   * after a choice of a model nobody has asked about (the panels then ask).
   */
  speechModel: SpeechModelStatus | null
  /** The app-wide choice as main read it (the settings file's `speechModel`); null until main has answered. */
  speechChoice: SpeechModelName | null
  /** Each model's status as main last answered it: the Settings row's three lines. */
  speechModels: Partial<Record<SpeechModelName, SpeechModelStatus>>
  /** The one fetch in flight and the model it is OF (the model of the line pressed, whatever is chosen since); null otherwise. */
  speechFetch: (SpeechModelProgress & { model: SpeechModelName }) | null
  /** Ask whether the chosen speech model is on disk (and which it is). Never downloads. */
  refreshSpeechModel: () => Promise<void>
  /** Ask after all three models and the choice, for the Settings row. Never downloads. */
  refreshSpeechModels: () => Promise<void>
  /** Choose the model Transcribe uses: writes the setting, then asks that model's status. NEVER downloads. */
  chooseSpeechModel: (name: SpeechModelName) => Promise<void>
  /** The sized press for one model (the chosen one when none is named): fetch it, its progress in `speechFetch`. */
  getSpeechModel: (name?: SpeechModelName) => Promise<void>
  /** The press's X while it fetches: main cancels the fetch, and the press ends without a notice. */
  cancelSpeechModel: () => void
  /**
   * The subject finder (shared/subjectModel.ts): its status as main last
   * answered it, null until asked; the setup card's fifth row.
   */
  subjectModel: ModelStatus | null
  /** Its one fetch in flight, null otherwise. */
  subjectFetch: SubjectModelProgress | null
  /** The status ask failed (the card says so, and asks again only when reopened). */
  subjectAskFailed: boolean
  /** Ask whether it is on disk. Never downloads. */
  refreshSubjectModel: () => Promise<void>
  /** The sized press: fetch it, its progress in `subjectFetch`. */
  getSubjectModel: () => Promise<void>
  /** The press's X while it fetches. */
  cancelSubjectModel: () => void
  /** The voice splitter (shared/splitModel.ts): its status as main last answered it, null until asked. The menu's second line is made from it. */
  splitModel: ModelStatus | null
  /** Ask whether it is on disk. Never downloads. */
  refreshSplitModel: () => Promise<void>

  past: Project[]
  future: Project[]

  notify: (text: string, tone?: Notice['tone'], now?: Notice['now']) => void
  dismissNotice: (id: number) => void

  /**
   * Opens a group (a timeline drag's one undo step). False, and nothing
   * changed, when a group is already open: only the caller that got true
   * calls commit().
   */
  begin: () => boolean
  commit: () => void
  /** `settle`: what is still to be done once the posters of a talk stand on their words again (`push`). It hands back the project it was before when nothing came of the edit. */
  update: (recipe: (project: Project) => Project, settle?: (before: Project, after: Project) => Project) => void
  undo: () => void
  redo: () => void

  importAssets: (paths: string[]) => Promise<void>
  /** At the end of the first track of its kind, or of the track `on`. */
  addAssetToTimeline: (assetId: string, on?: string) => void
  /**
   * Beat sync's Add music (docs/PRODUCT.md 4.8, §7 item 3; shared/edit/addMusic.ts):
   * the file picker, the import, then the song onto the timeline as
   * `addAssetToTimeline` places a file, in an undo step of its own, when no
   * audio track holds a clip. A closed picker changes nothing.
   */
  addMusic: () => Promise<void>
  /**
   * Why Add music's last song was imported only, and which song, for Beat sync's line
   * (drawn only while still true: `addMusicLineFor`); null when it was placed or nothing
   * was asked. Window state, never saved.
   */
  addMusicNote: AddMusicNoteState | null
  /**
   * The Upload panel's "Remove from project" question (MediaPool.tsx): the
   * file whose clips it is asking about, or null. Asked in place, in the
   * tile's menu, never in a system dialog; the number is read from the
   * project as it is drawn (`assetClipCount`), so it cannot go stale.
   */
  removingAsset: string | null
  /** The Upload panel's open tile menu, or null. Window state, never saved; one menu at a time. */
  poolMenu: PoolMenuTarget | null
  openPoolMenu: (target: PoolMenuTarget) => void
  /** Closes the tile menu by any route, and ends its question: walking away is "Keep it". */
  closePoolMenu: () => void
  /**
   * Remove from project (shared/edit/removeAssets.ts): a file no clip plays
   * goes at once, with no question; one that clips play opens the question
   * (`removingAsset`). Never touches a file on disk.
   */
  removeAsset: (assetId: string) => void
  /** The question's "Remove it and its N clips": the file, its clips and their followers, in one undo step. */
  confirmRemoveAsset: () => void
  /** The question's "Keep it", and the menu closing: nothing changes. */
  keepAsset: () => void
  /**
   * The Upload panel's folders (shared/edit/folders.ts): one level, in the
   * project, never on disk. Each act below is ONE undo step, and a no-op is
   * none. The ones that take a typed name return why it was refused (a plain
   * sentence) or null.
   */
  makeFolder: (name: string, moving?: string[]) => string | null
  renameFolder: (from: string, to: string) => string | null
  /** Files into a folder of the project, or out to none (null). */
  moveAssetsToFolder: (assetIds: string[], folder: string | null) => void
  /** The folder goes; its files go back to no folder, never out of the project. */
  removeFolder: (folder: string) => void
  /** The folders folded shut in the panel, by name. Window state, never saved. */
  foldedFolders: string[]
  toggleFolder: (folder: string) => void
  /** The name being typed in place (a new folder or a rename), or null. */
  folderEdit: FolderEdit | null
  startNewFolder: (moving?: string[]) => void
  startRenameFolder: (folder: string) => void
  setFolderDraft: (draft: string) => void
  /** The typed name made or renamed: null when done, else why not (the edit stays open). */
  commitFolderEdit: () => string | null
  cancelFolderEdit: () => void
  /** A folder header's open menu ("Rename", "Remove folder"), or null. One menu at a time with the tile's. */
  folderMenu: FolderMenuTarget | null
  openFolderMenu: (target: FolderMenuTarget) => void
  closeFolderMenu: () => void
  /**
   * A drop from Finder or Explorer onto the Upload panel: each dropped folder
   * becomes a folder of the same name holding the media files found in it
   * (main reads it: the bridge's `listDropped`), loose files go to no folder
   * as before, all in one undo step.
   */
  importDropped: (paths: string[], step?: object) => Promise<void>
  /**
   * An asset not yet on the timeline, placed as `addAssetToTimeline` places it
   * and cut to `[startMs, endMs)` of its source (§3b.6) — in one begin/commit,
   * so one undo. The clip's id, or null — nothing placed, no undo step — for an
   * asset that is not there, a still (it has no time to cut), or a range wholly
   * outside the asset (past a short download's end): placing the whole uncut
   * asset there would look like success to the caller.
   */
  placeAssetRange: (assetId: string, startMs: number, endMs: number) => string | null
  removeClip: (clipId: string) => void
  moveClip: (clipId: string, start: number, trackId?: string) => void
  trimClipStart: (clipId: string, start: number) => void
  trimClipEnd: (clipId: string, end: number) => void
  /** S and the transport's scissors: `splitAt(playhead, selectedClipId)`. */
  splitAtPlayhead: () => void
  /**
   * Split at `frame` every clip under it, or only `onlyClipId` when given (the
   * clip menu's "Split here": the clicked clip at the pointer's frame). One
   * undo step; the playhead does not move. A right half that draws itself
   * gets an asset record of its own in the same step, and a colour card's or
   * a title's right half is drawn under its own id, history-less.
   */
  splitAt: (frame: number, onlyClipId: string | null) => void
  setCrop: (clipId: string, crop: CropRect) => void
  setAspect: (aspect: AspectKey) => void
  /**
   * Change the frame rate, converting everything already on the timeline —
   * one undo. See src/shared/project/frameRate.ts.
   */
  setFrameRate: (fps: number) => void
  /** Redraw text, colour cards and titles at the current canvas size. */
  rebakeGenerated: () => Promise<void>
  /**
   * Pull again the moments whose footage is a clip of one of `assetIds` —
   * after a reframe edit (a track landing, Unfollow, Stack two people), whose
   * followed crop their frames were cut with (docs/CLIPS.md §4.7). Nothing
   * else: text, titles, cards and photos do not read the follow. The repoint
   * is history-neutral — the same per-clip frames, drawn again — so the edit
   * that asked stays ONE undo step; `rebakeGenerated` pushed one per clip.
   */
  rebakeFollowed: (assetIds: readonly string[]) => Promise<void>
  /**
   * An asset being auditioned from the library, independent of the timeline.
   * The waveform shows this when no clip is selected, so an SFX can be heard and
   * trimmed before it is ever placed.
   */
  audition: { path: string; name: string; inMs: number; outMs: number } | null
  setAudition: (audition: { path: string; name: string } | null) => void
  setAuditionRange: (inMs: number, outMs: number) => void
  /** Import the auditioned file and place its trimmed range at the playhead. */
  addAuditionToTimeline: () => Promise<void>
  /** Beat-synced reel from stills. */
  reelBuilding: boolean
  /**
   * Which tile's reel is building, set beside reelBuilding and reset in each reel build's `finally`, so the
   * other reel tile can name the one that runs (Round 7, item 2). Session state only: never saved, never in undo.
   */
  reelMaker: ReelMaker | null
  reelMotion: number
  setReelMotion: (amount: number) => void
  /** 0 = every cut hard, 1 = every cut treated. */
  reelTransitions: number
  setReelTransitions: (rate: number) => void
  /** Bake depth planes so photos move with parallax rather than flat. */
  reelParallax: boolean
  setReelParallax: (on: boolean) => void
  /**
   * Cut to the sung word as well as to the beat.
   *
   * Splits the song, reads the vocal, and hands the hard-landing words to the
   * planner alongside the grid. See shared/automation/lyrics.ts.
   */
  reelLyrics: boolean
  setReelLyrics: (on: boolean) => void
  /** What a long build is doing right now, e.g. "depth 4/18". */
  reelStage: string | null
  /**
   * How far the reel's own reading of the sung words is (0 to 1), or null: the helper's progress for the build's
   * lyrics key only, while the reel builds (Round 7, item 10). Beat sync's bar shows it when no bake reports one.
   * Session only, never saved.
   */
  reelProgress: number | null
  reelCancelled: boolean
  /** Where the videos have cuts of their own, for as long as the app is open: Beat sync looks through each file once. */
  videoCuts: KnownCuts
  /** What the last build of a reel with videos found, for the tile. Session only. */
  reelTold: ReelTold | null
  /** The choice of the reel's files, its pace and its frame (Project.beatReel). Saved with the project, and no step of undo. */
  pressReelFile: (assetId: string) => void
  takeReelFilesOut: () => void
  putReelFilesIn: () => void
  setReelPace: (pace: ReelPace) => void
  setReelWhole: (whole: boolean) => void
  /** Mutes the clips that Beat sync's tile says are heard under the reel, and no other: one edit, one undo step. */
  muteUnderReel: () => void
  cancelReel: () => void
  buildReel: () => Promise<void>
  clearReel: () => void

  /**
   * The director: an ad from the brief, the pictures and the music.
   *
   * The model picks from a menu and writes the copy; the app validates the
   * plan whole and applies it as ONE update, so it is one undo. When the
   * model's plan cannot be used, the standard cut lands instead and the panel
   * says so. See docs/LLM.md and shared/director/.
   */
  directBrief: DirectBrief
  setDirectBrief: (patch: Partial<DirectBrief>) => void
  /** A line about each picture, by asset id — what the model reads instead of a filename. */
  slotNotes: Record<string, string>
  setSlotNote: (assetId: string, note: string) => void
  /**
   * Leave a picture or clip out of the Director's ad, or put it back
   * (docs/BETA.md R2 item 3): `leaveOut` on the asset, so it is saved with the
   * project and is one undo step. The file stays in the project.
   */
  setAssetLeftOut: (assetId: string, leftOut: boolean) => void
  /** The recipe the user pinned, or 'auto' — the model chooses among them all (docs/PLAN.md §5.6). */
  directRecipe: RecipeId | 'auto'
  setDirectRecipe: (recipe: RecipeId | 'auto') => void
  directing: boolean
  /** What the run is doing right now, e.g. "asking the model". */
  directStage: string | null
  direct: () => Promise<void>
  /**
   * Stop waiting for the running Direct (fine-tuning Round 7, item 11): before
   * the ad is placed nothing is placed; during the graphics pass the ad stays
   * and the graphics are skipped. Main is not told; its answer is dropped.
   */
  stopDirect: () => void
  /**
   * Measure the stills and show each to the model, caching both on the
   * project (`vision`) without an undo step. Returns notes for the panel.
   * `signal`, when it aborts, ends the wait at once with `WaitStopped`.
   * `other`: somebody else than the Director wants the looks alone. It says
   * how far they are itself (`directStage` is the Director's), and is handed
   * what ended them early. What another model than `model` wrote is written
   * anew (`needsLook`).
   */
  seeSlots: (slots: Slot[], brief: Pick<Brief, 'product' | 'language'>, signal?: AbortSignal, other?: { model: string; told: Told; looking: (at: number, of: number) => void; failed: (err: unknown) => void }) => Promise<string[]>
  clearDirectorOutput: () => void
  /** What the last run did: who answered, its reasoning, the recipe and hero it chose, every note. */
  lastDirection: {
    model: string
    reasoning: string
    problems: string[]
    baseline: boolean
    /** The recipe that directed it and the picture it was built around (spine@2). */
    recipe?: { id: RecipeId; name: string; intent: string }
    hero?: string
  } | null
  directorStatus: LlmStatus[] | null
  directorConfig: PublicDirectorConfig | null
  refreshDirector: () => Promise<void>
  /** The saved choice alone, asking no AI anything: for the page that says where its words go. */
  readDirectorConfig: () => Promise<void>
  setDirectorProvider: (patch: {
    provider?: LlmProviderChoice
    side?: ServerSide
    ollama?: Partial<OllamaConfig>
    openai?: Partial<OpenAiConfig>
  }) => Promise<void>
  /**
   * Fill in an asset's fields WITHOUT a history entry.
   *
   * A baked PNG landing is not a gesture of the user's. Recorded as one, a
   * plan that placed five cards took six presses of Undo, five of which
   * visibly did nothing. No-op when the asset has gone — the user may already
   * have undone the clip it belonged to.
   */
  fillAssetPath: (assetId: string, patch: Partial<MediaAsset>) => void

  /**
   * One photograph, one song, one caption.
   *
   * A separate product from the multi-photo reel because the constraint is
   * different: with nothing to cut *to*, the framing, the camera and the words
   * have to manufacture every change.
   */
  onePhotoCaption: string
  setOnePhotoCaption: (caption: string) => void
  buildOnePhotoReel: (assetId?: string) => Promise<void>
  clearOnePhotoReel: () => void
  /**
   * The photo picked with Choose from media, per tool (One photo, Grid split): kept here rather than in the
   * panel, so it survives the tile closing (Round 7, item 20). Forgotten when its file is taken out of the
   * project and on New / Open; session only, never saved, never in undo.
   */
  chosenPhoto: { 'one-photo'?: string; 'grid-split'?: string }
  setChosenPhoto: (tool: 'one-photo' | 'grid-split', assetId: string | undefined) => void

  /**
   * Automation rule settings, persisted with nothing — they drive generation.
   * (The props' On/Off switch and its `propsEnabled` went on 2026-12-09: it
   * turned nothing on, docs/PRODUCT.md 4.14.)
   */
  propsPerMinute: number
  setPropsPerMinute: (rate: number) => void
  applyPropRule: () => Promise<void>
  clearPropRule: () => void

  /**
   * Write plain text — no template needed. Returns the new clip's id. With a
   * text style's id (a card of the Text tile), the clip is in that style from
   * the start, one undo step, its words laid out so the style shows
   * (shared/render/textCards.ts).
   */
  addTextClip: (trackId: string, startFrame: number, styleId?: string) => Promise<string | null>
  setText: (clipId: string, patch: Partial<Omit<TextSpec, 'version'>>) => Promise<void>
  /**
   * A card of colour, for text to sit on or as a wash between shots: flat
   * black, or in `look`'s colours from the start (a card of the Colour cards
   * tile), one undo step. A look whose colour is not #rrggbb counts as none,
   * and a gradient that is not one leaves the card flat.
   */
  addSolidClip: (trackId: string, startFrame: number, look?: { color: string; gradient?: CardGradient }) => Promise<string | null>
  /**
   * A run of newspaper clippings with a word highlighted across them, in the
   * default paper or in `lookId`'s from the start (a card of the Newspaper
   * clipping tile), one undo step. A look it does not know counts as none.
   */
  addPaperClip: (trackId: string, startFrame: number, keyword?: string, lookId?: string) => Promise<string | null>
  /** Change a paper run. Re-bakes in the background; the preview is live. */
  setPaper: (clipId: string, patch: Partial<PaperSpec>) => void
  /** Write the run's frames to disk. Nothing waits on it; the preview is live. */
  rebakePaper: (clipId: string) => Promise<void>
  /**
   * A graphic over the footage (docs/CLIPS.md §6.3): drawn live in the
   * preview from its spec, its moving frames baked in the background. The id
   * is minted here (§6.1), never taken from a model or a transcript. The
   * Director's graphics are built by §6.6's pure apply, not through this.
   */
  addGraphicClip: (
    trackId: string,
    startFrame: number,
    spec: GraphicSpec,
    how?: { generatedBy?: { rule: string; reason: string }; sounds?: boolean }
  ) => Promise<string | null>
  /**
   * The dock's Screen card (docs/CLIPS.md §6.16, phase 3's piece 4): the
   * video clip `clipId` framed as a screen card with `move`, through
   * `addGraphicClip` spanning the clip exactly, no exit fade, no
   * `generatedBy` (the card is your edit); its two opacity keys on the clip
   * (`screenCardKeys`) are written by the same update's realign
   * (`realignScreenCards`), so card and keys are one undo step. Refused, with
   * the reason as a note and nothing changed, when `screenCardRefusal` gives
   * one. The card's id, or null.
   */
  addScreenCard: (clipId: string, move: ScreenCardMove) => Promise<string | null>
  /**
   * A tile of the Library's Graphics drawer placed (try-out 1 piece 6,
   * graphics/library.ts): `libraryGraphicAt` decides its spec, third and
   * refusal at `frame` (the playhead when left out), and `addGraphicClip`
   * lands it on `trackId` (the top unlocked video track when left out) as ONE
   * undo step, selected, so the dock opens on its Graphic panel; under
   * `LIBRARY_GRAPHIC_RULE`, with its sounds when "Graphic sounds" is on and
   * the library holds them. A refusal is a notice and is returned; null when
   * it landed.
   */
  placeLibraryGraphic: (templateId: string, trackId?: string, frame?: number) => string | null
  /** Change a graphic's spec: `update()`, then a rebake. A new `seconds` moves the clip's length and its exit fade with it. */
  setGraphic: (clipId: string, patch: Partial<Omit<GraphicSpec, 'version'>>) => Promise<void>
  /** Write a graphic's moving frames to disk, at the project's canvas. Nothing waits on it; the preview is live. */
  rebakeGraphic: (clipId: string) => Promise<void>
  /** Photographs on a ring, in 3D. Needs at least one image in the project. */
  addCarouselClip: (trackId: string, startFrame: number) => Promise<string | null>
  setCarousel: (clipId: string, patch: Partial<CarouselClipSpec>) => void
  rebakeCarousel: (clipId: string) => Promise<void>
  /**
   * A grade over everything on the tracks below, for as long as it runs: with
   * nothing set on it, or with `look` on it from the start (a card of the
   * Looks tile), one undo step, as the Trimmer's own list writes one.
   */
  addAdjustmentLayer: (trackId: string, startFrame: number, look?: { file: string; name: string }) => Promise<string | null>
  /** Change a colour card. `gradient: undefined` takes the mix away: the card is flat again, in its first colour. */
  setSolid: (clipId: string, patch: Partial<Omit<SolidSpec, 'version'>>) => void
  /**
   * Cut a colour card to a shape, as large as its place on the picture holds,
   * or (null) make it the whole card again, back where it was. The shape it
   * has already is nothing: a poster's stroke keeps its own numbers.
   */
  setCardShape: (clipId: string, kind: CardShape['kind'] | null) => void
  /** Drop a title template onto a track, rendered from its own placeholders. */
  placeTitle: (template: string, name: string, trackId: string, startFrame: number) => Promise<void>
  setTitleText: (clipId: string, index: number, text: string) => void
  /** Drop a library asset onto a track at a frame; `at` is its place on the picture, the middle without one. */
  placeLibraryAsset: (
    file: string,
    name: string,
    trackId: string,
    startFrame: number,
    at?: DropPlace | null
  ) => Promise<void>
  /**
   * Put an asset that is ALREADY imported onto a track at a frame.
   *
   * Dragging out of the media pool, as opposed to `addAssetToTimeline`, which
   * appends to the first track of the right kind. Dragging is how you say
   * WHICH track and WHEN, so neither is guessed here. `at` is a Library
   * sticker's place on the picture; nothing else takes one.
   */
  placePoolAsset: (assetId: string, trackId: string, startFrame: number, at?: DropPlace | null) => void
  /**
   * Put a clip underneath everything else.
   *
   * Index 0 is the bottom layer, so this is the lowest video track that is free
   * where the clip sits — and a new one below all of them when none is. Only a
   * backdrop wants it, and a backdrop drawn on top hides the very thing it was
   * meant to set off.
   */
  sendToBack: (clipId: string) => void
  /** The mirror of `sendToBack`: onto the topmost video track, or a new one. */
  bringToFront: (clipId: string) => void
  /** Turn a freshly dropped clip into what the chip says it should be. */
  applyDropIntent: (clipId: string, intent: DropIntent) => void

  /** Trim in SOURCE frames — what the waveform trimmer manipulates. */
  setSourceRange: (clipId: string, inPoint: number, outPoint: number, handle?: 'in' | 'out') => void
  /** Another moment of its video in the same place, as long and as fast: what the Trimmer's Moment strip moves (shared/edit/slide.ts). */
  slideMoment: (clipId: string, inPoint: number) => void
  /** Size, position and opacity of a clip within the frame. */
  setTransform: (clipId: string, patch: Partial<Clip['transform']>) => void
  /** Brightness, contrast, saturation and the LUT on top of them. */
  setColor: (clipId: string, patch: Partial<ColorAdjust>) => void
  /**
   * The shape on the picture, and what happens inside it.
   *
   * `undefined` removes it — a mask nobody can see the edges of is worse than
   * no mask, so the way out has to be as plain as the way in.
   */
  splitWithClipBelow: (clipId: string, layout: SplitLayout) => void
  makePip: (
    clipId: string,
    options: Partial<Omit<PipOptions, 'canvas'>> & { radius?: number }
  ) => void
  setMask: (clipId: string, mask: Mask | undefined) => void
  /**
   * Key this clip's screen out, change the key, or (undefined) take it off.
   * One history entry, whatever changed.
   */
  setKey: (clipId: string, key: ChromaKey | undefined) => void
  /** A shadow under the clip or a glow round it (render/shadow.ts), or neither. */
  setShadow: (clipId: string, shadow: ClipShadow | undefined) => void
  /** Change part of a mask's shape without restating the rest of it. */
  setMaskShape: (clipId: string, patch: Partial<MaskShape>) => void
  /**
   * Animate the mask's centre and size, or stop. On sets a key for each where
   * the shape is, at the playhead; off keeps what is on screen there.
   */
  animateMask: (clipId: string, on: boolean) => void
  /**
   * The clip's camera move, or none. Takes zoom keyframes off — a move and zoom
   * keys both scale the picture (shared/edit/camera.ts) — and says so.
   */
  setMotion: (clipId: string, motion: Motion | undefined) => void
  /** Stabilise this clip in the export, or stop (render/steady.ts). */
  setSteady: (clipId: string, on: boolean) => void
  /** Open the file dialog and put the chosen .cube on this clip. */
  chooseLut: (clipId: string) => Promise<void>
  /** How long a clip stays on screen, in frames. */
  setClipDuration: (clipId: string, frames: number) => void
  /**
   * How loud this clip's own audio is, 0 to 1.
   *
   * The render has always honoured `clip.volume` and nothing could set it, so
   * every clip played its source at full volume with no way to say otherwise.
   * That became a real problem with clip stickers, which carry loud speech and
   * land muted — with no control, "muted by default" would have meant "silent
   * forever".
   */
  setClipVolume: (clipId: string, volume: number) => void
  /**
   * What Level does on a clip with a volume line, which sets its level instead
   * of `volume`: moves the whole line by `travel` heights of the fader, from
   * the clip as it was when the slide began. `volume` stays as it is, for when
   * the line is cleared.
   */
  moveVolumeLine: (was: Clip, travel: number) => void
  /**
   * The Sound row's Mute button: one edit, one undo step, either way.
   *
   * Mute sets `Clip.muted`, which wins over the fader and a drawn volume line
   * (audibility.ts playsOwnSound). Unmute clears it, and a clip that reads as
   * muted only because its fader is at 0 with no line (a sticker as it lands)
   * is turned up to 1, as the button always did.
   */
  toggleClipMute: (clipId: string) => void
  /**
   * Fade the clip's sound in or out over `frames`.
   *
   * Zero removes the fade. Clamped so the two fades cannot pass each other.
   */
  setFade: (clipId: string, edge: 'in' | 'out', frames: number) => void
  /**
   * Overlap this clip with the one before it on its track, so they cross over.
   *
   * Zero frames undoes it. Everything later on the track closes up behind.
   */
  crossfadeWithPrevious: (clipId: string, frames?: number) => void
  /** Integrated loudness target for the export, in LUFS. Undefined turns it off. */
  setLoudness: (lufs: number | undefined) => void
  /**
   * Slow motion and fast motion.
   *
   * Keeps the same footage and changes how long the clip sits on the timeline,
   * rippling whatever follows it on that track so nothing silently collides.
   */
  setClipSpeed: (clipId: string, speed: number, smoothSlow?: boolean) => void
  /** A voice effect on a clip's sound, or null to take it off. */
  setVoice: (clipId: string, voice: VoiceId | null) => void
  /** Animated position. Undefined clears it. */
  setPath: (clipId: string, path: PathPoint[] | undefined) => void
  /** Write a key at a frame, replacing one already there. */
  setKeyframe: (
    clipId: string,
    property: KeyedProperty,
    frame: number,
    value: number,
    ease?: Ease
  ) => void
  removeKeyframe: (clipId: string, property: KeyedProperty, frame: number) => void
  /** Replace a whole track at once — what the curve editor writes. */
  setKeyframes: (clipId: string, property: KeyedProperty, keys: Keyframe[]) => void
  clearKeyframes: (clipId: string, property: KeyedProperty) => void
  /** Put this clip behind the subject of the photo beneath it. */
  putBehindSubject: (clipId: string) => void
  /** Show the clip underneath through the shape of this one. */
  fillWithClipBelow: (clipId: string) => void
  /** Undo that: both clips go back to being ordinary. */
  releaseMatte: (clipId: string) => void
  /** Lay the photos out as a sliding row of panels at the playhead. */
  buildFilmstrip: () => void
  clearFilmstrip: () => void
  filmstripPanels: number
  setFilmstripPanels: (n: number) => void
  filmstripSeconds: number
  setFilmstripSeconds: (s: number) => void

  /**
   * Cut one photograph into pieces that arrive on the beat.
   *
   * Takes the music on the timeline when there is any, and an even cadence when
   * there is not. Sheet ① — see shared/render/grid.ts.
   */
  buildGrid: (assetId?: string) => Promise<void>
  clearGrid: () => void
  gridPieces: number
  setGridPieces: (n: number) => void
  gridShape: CellShape
  setGridShape: (shape: CellShape) => void
  gridOrder: RevealOrder
  setGridOrder: (order: RevealOrder) => void
  gridArrival: Arrival
  setGridArrival: (arrival: Arrival) => void
  gridGap: number
  setGridGap: (gap: number) => void
  gridTilt: number
  setGridTilt: (tilt: number) => void
  gridBeatsPerCell: number
  setGridBeatsPerCell: (beats: number) => void
  gridBuilding: boolean

  /**
   * Slices of a brightened copy flashing over the shot that is already there.
   *
   * The other half of the reference template — see shared/automation/strips.ts.
   * Writes only the flashes; the footage underneath is untouched.
   */
  buildStrips: () => Promise<void>
  clearStrips: () => void
  stripLayout: StripLayout
  setStripLayout: (layout: StripLayout) => void
  stripCount: number
  setStripCount: (n: number) => void
  stripPerHit: number
  setStripPerHit: (n: number) => void
  stripLook: StripLook
  setStripLook: (look: StripLook) => void
  stripBeatsPerHit: number
  setStripBeatsPerHit: (beats: number) => void
  stripBursts: number
  setStripBursts: (rate: number) => void
  stripsBuilding: boolean
  removeSandwich: (frontClipId: string) => void
  /** Capture the clip's current resting position as a waypoint at the playhead. */
  addWaypoint: (clipId: string) => void
  setTransition: (clipId: string, transitionId: string, durationFrames?: number) => void
  clearTransition: (clipId: string) => void
  addTrack: (kind: 'video' | 'audio') => void
  removeTrack: (trackId: string) => void
  toggleTrackMuted: (trackId: string) => void
  /** Hear only soloed tracks while any is soloed. See render/audibility.ts. */
  toggleTrackSolo: (trackId: string) => void
  /** Mark an audio track as speech, so music ducks under it. */
  toggleTrackDialogue: (trackId: string) => void
  /**
   * A voice-over in progress, for the interface to draw: the armed track, and
   * whether it is counting in, recording or saving. The microphone itself lives
   * in recorder.ts, because a MediaStream is not state an editor can own.
   */
  recording: { trackId: string; phase: 'counting' | 'recording' | 'saving'; count: number } | null
  setRecording: (
    recording: { trackId: string; phase: 'counting' | 'recording' | 'saving'; count: number } | null
  ) => void
  /** A finished take onto the timeline where it was spoken. One undo. */
  placeVoiceOver: (trackId: string, path: string, startFrame: number) => Promise<void>
  /** Lift a video clip's sound onto an audio track of its own. One undo. */
  detachAudio: (clipId: string) => void
  /** Give a detached clip its own sound back; the lifted audio clip stays. */
  reattachAudio: (clipId: string) => void
  /** Split vocals and music under way, for the strip above the tracks; null when none is. */
  splitting: Pick<SplitProgress, 'stage' | 'progress'> | null
  /**
   * The menu's Split vocals and music (shared/edit/splitVocals.ts): the voice
   * splitter fetched first when it is not on disk (the item's second line said
   * its size), then the split, then both lanes as one undo step, on the project
   * as it is by then. Without the AI helper it opens Settings there.
   */
  splitVocals: (clipId: string) => Promise<void>
  /** The strip's X. New and Open call it too: nothing of it lands, nothing is said. */
  stopSplit: () => void
  toggleTrackHidden: (trackId: string) => void
  setCaptionStyle: (styleId: string) => void
  setCaptionsEnabled: (enabled: boolean) => void
  /** Smart placement (docs/CLIPS.md §5.4): 'smart' keeps the captions off faces, one third per shot; 'style' is the style's own place. */
  setCaptionPlacement: (placement: 'style' | 'smart') => void
  /** Caption looks in turn (captions/looks.ts): 'smart2' or 'smart3', or null for one look (the key removed). One undo; nothing when unchanged. */
  setCaptionLooks: (looks: CaptionLooks | null) => void
  setCaptionOverride: (key: string, value: unknown) => void
  clearCaptionOverrides: () => void
  /** The project's graphic style (docs/CLIPS.md §6.5): keeps the text style and the accent colour, as `setCaptionStyle` keeps the look. One undo. */
  setGraphicsStyle: (styleId: string) => void
  /** One key of the graphic style's overrides (a `GRAPHIC_OVERRIDE_KEYS` key, guarded on read by `resolveGraphicStyle`); undefined removes it. One undo. */
  setGraphicsOverride: (key: string, value: unknown) => void
  /**
   * The OUTPUT strip's "Graphic sounds" switch (docs/CLIPS.md §6.14, "Off per
   * project"): false takes every graphic's sound and its brought file; true
   * places them again for every graphic, from the library as the Director
   * reads it (`soundPackFor`). One undo.
   */
  setGraphicSounds: (on: boolean) => void
  /** The "Prop sounds" switch in Library > Props (edit/propSounds.ts): false takes every prop's sound, true gives each prop that has none its own again. One undo. */
  setPropSounds: (on: boolean) => void
  /**
   * The footage clip whose graphics are being found right now (docs/CLIPS.md
   * §6.6), or null. A second press while one runs is refused with
   * `GRAPHICS_BUSY_NOTE`, never queued.
   */
  findingGraphics: string | null
  /**
   * Which of the running Find's windows is being asked, 1-based, and of how many
   * (Round 7, item 12): the button counts them when there is more than one.
   * Session state only, cleared with findingGraphics.
   */
  findingGraphicsPart: { at: number; of: number } | null
  /**
   * Stop waiting for the running Find (Round 7, item 12): no further window or
   * retry is asked, the late answers are dropped and NOTHING lands (the clip's
   * earlier graphics stay); one notice says so. Main is not told (no channel).
   */
  stopFindGraphics: () => void
  /**
   * What the last Find did, for the Transcript tile: its clip, its notes (every
   * note that is not a dropped graphic: a rejection, a repair, a sound note),
   * its dropped graphics (each with its reason, what Add places, the reason
   * Add was last refused, and the graphic clip Add placed, while that clip is
   * on the timeline the row is not listed), and who answered. Session state,
   * not saved in the project.
   */
  lastGraphics: { clipId: string; notes: string[]; drops: ShownDrop[]; model: string } | null
  /**
   * Find graphics in this clip (§6.6): the graphics pass over the clip's
   * menus, each window asked once through the spine's route, settled,
   * paired and landed under `CLIPS_GRAPHIC_RULE`, replacing the clip's own
   * `'clips.graphic'` graphics, sounds and proposals: ONE undo step and ONE
   * decision record. With no model, or a window's answer rejected, that
   * window's graphics are the baseline's (§6.10), and the lower third still
   * lands when the asset has a Speaker. A clip removed while the ask was out
   * gets nothing. Resolves to 'stopped' only when THIS run ended on its own
   * Stop, for a Clip it card's chain to tell a Stop from a failure.
   */
  findGraphics: (clipId: string) => Promise<'stopped' | undefined>
  /**
   * Cancel the running or queued "Follow the subject" analysis of this file
   * (Round 7, item 13): the same job, through the same bridge call, as the
   * EXPORT list's X. Nothing pending: nothing is asked.
   */
  cancelReframe: (assetId: string) => void
  /** Keep a proposal (§6.6): placed through the budget and §6.9 now; refused, the reason is shown and returned, and it stays listed. One undo. */
  keepGraphic: (proposalId: string) => string | null
  /**
   * Add a graphic the last Find dropped (try-out 1, 2026-11-15): the row
   * `index` of `lastGraphics.drops` placed on its own time through Keep's steps
   * (`addDropped`), the room rules not read. Refused, the reason is shown,
   * set on the row and returned, and the row stays. One undo.
   */
  addDroppedGraphic: (index: number) => string | null
  /**
   * **Add graphic from these words** (try-out 1, 2026-11-15, piece 5): the
   * Transcript tile's pick on `clipId` (`wordsPickOf`) read as the baseline
   * reads one sentence, or the picked words as a keyword (`graphicFromWords`;
   * no model is asked), validated, and landed through Add's path. One undo.
   * Refused by the validator, it is listed among the Graphics section's
   * dropped rows (with Add when it can be drawn) and its row and a note say
   * so; refused at placement, or nothing to draw, a note says why. Returns
   * the note, null when it landed or nothing was picked.
   */
  addGraphicFromWords: (clipId: string) => string | null
  /** Drop a graphic (its drawn asset when unused, its sounds) or a proposal (§6.6, §6.14). One undo. */
  dropGraphic: (id: string) => void
  /** Clear graphics (§6.6): every `'clips.graphic'` graphic, sound, file and proposal; Direct's stay, and the note says so. One undo. */
  clearGraphics: () => void
  /** The Transcript tile's Speaker (§6.6, §16.31): writes `MediaAsset.speaker` and redraws every graphic that drew the old name. One undo. */
  setSpeaker: (assetId: string, name: string) => void
  /** 0 = all output, 1 = all source, anything between splits the preview. */
  splitRatio: number
  setSplitRatio: (ratio: number) => void

  setPlayhead: (frame: number) => void
  setPlaying: (playing: boolean) => void
  /**
   * Space and the Transport's Play button (Round 4 item 14): pauses while
   * playing; otherwise plays, from the in mark or 0 when the playhead rests at
   * or past the end (`playFrom`). `setPlaying` stays the plain switch for the
   * recorder, the Preview's stop and the harness.
   */
  togglePlay: () => void
  loop: boolean
  setLoop: (loop: boolean) => void
  /**
   * The in and out points — the stretch being worked on.
   *
   * Premiere's I and O, CapCut's trim bar. Null means the whole project. It is
   * a VIEW of the timeline, not part of it: playback loops inside it and the
   * export offers it, but nothing about the clips changes, so it is not saved
   * with the project and undo has nothing to do with it.
   */
  rangeIn: number | null
  rangeOut: number | null
  setRangeIn: (frame: number | null) => void
  setRangeOut: (frame: number | null) => void
  clearRange: () => void
  /**
   * The part of one clip whose volume is being changed (shared/render/
   * volumeStretch.ts), in the clip's own frames. The first change made with
   * the marks turns them into it and clears them: left on, they would have
   * Export write only that stretch and Play stop at its end. Nothing but the
   * band on the clip and the dock's slider reads it; not saved, not undone.
   * It ends with Done, with new marks, and by itself (the subscription below).
   */
  volumePart: VolumePart | null
  /** Moves a stretch's level by `travel` heights of the fader, from the clip as it was when the pull began. */
  pullPart: (was: Clip, stretch: VolumeStretch, travel: number) => void
  endPart: () => void
  /**
   * Kinds hidden from view — the coloured toggles above the tracks.
   *
   * A view filter and nothing more: a hidden kind is still exported, still
   * plays, still occupies its frames. It is for finding things on a busy
   * timeline, which is why it is not saved and not undoable.
   */
  hiddenKinds: ClipKind[]
  toggleKind: (kind: ClipKind) => void
  /**
   * Hear the sound while dragging the playhead. On by default.
   *
   * A toggle rather than always-on because it is the one preview behaviour
   * people genuinely differ about — it is how you find a beat, and it is also
   * the thing you turn off while someone is talking to you.
   */
  scrubAudio: boolean
  setScrubAudio: (on: boolean) => void
  /**
   * A request to export, from the menu.
   *
   * A counter rather than a boolean: exporting is an ACTION, and a boolean
   * would have to be set and then cleared, with whoever forgets to clear it
   * leaving the app permanently mid-export. Each increment is one request, and
   * the panel that owns the export flow reacts to the change.
   */
  exportRequests: number
  requestExport: () => void
  /**
   * Saved export settings — the person's, not the project's.
   *
   * Loaded once at startup and written back whenever one changes. The built-in
   * three are always present and cannot be deleted, so the picker is never
   * empty and never needs an explanation of what a preset is.
   */
  /**
   * Find media the project has lost.
   *
   * With an id, asks for that one file; without, asks for a folder and matches
   * everything it can. One `update()` either way, so a hundred relinked clips
   * are one undo entry.
   */
  relinkMedia: (assetId?: string) => Promise<void>
  /**
   * Files dropped from outside, onto the picture or onto a lane.
   *
   * Imports them and puts them straight on the timeline, because that is what
   * the gesture means: dropping a clip on the preview is "put this in the
   * edit", not "file this away". A file the project already holds is placed too.
   */
  dropExternal: (paths: string[], trackId: string | null, frame: number) => Promise<void>
  /**
   * The creator's saved looks (docs/CLIPS.md §10, shared/look.ts): app-level,
   * in settings under LOOKS_SETTING, read sane on start. Not in a project.
   */
  savedLooks: Look[]
  /** What the last look action has to say: a refusal's reason, or the notes of a look read or applied. Empty when there is nothing. */
  lookNotes: string[]
  /** The saved looks, read once at startup beside the export presets; a bad value in settings reads as what it sanely holds. */
  loadSavedLooks: () => Promise<void>
  /**
   * The project's two styles saved as a look under `name`, with the header's
   * two optional lines. Saving over a name (any case) replaces that look and
   * adds 1 to its version. False, with the reason in `lookNotes`, for no name
   * or a full list.
   */
  saveLook: (made: { name: string; author?: string; licence?: string }) => Promise<boolean>
  /**
   * The saved look's two styles on the project: ONE undo step for both, the
   * graphic clips rebaked once (only when the graphic style changed); captions
   * on or off and the sounds switch untouched. A font the look names that this
   * computer lacks gets its note.
   */
  applySavedLook: (name: string) => void
  removeSavedLook: (name: string) => Promise<void>
  /** The saved look written to a file through the user's Save dialog. */
  exportSavedLook: (name: string) => Promise<void>
  /** A look read from a file through the user's Open dialog and added to the list (a taken name gets a number); not applied. */
  importLookFile: () => Promise<void>
  /**
   * The OUTPUT strip's "save this look" form while it is open (creator style,
   * piece 2): the name and the header's two optional lines as typed. Kept
   * here, as a folder's name being typed is (`folderEdit`), so the section has
   * no state of its own and the census opens it through the store.
   */
  lookDraft: LookDraft | null
  /** Opens the form, empty, and clears the last notes. */
  startLookSave: () => void
  setLookDraft: (patch: Partial<LookDraft>) => void
  /** Saves the draft through `saveLook`; the form closes only when it saved. */
  commitLookDraft: () => Promise<boolean>
  cancelLookSave: () => void
  exportPresets: ExportPreset[]
  loadPresets: () => Promise<void>
  savePreset: (preset: ExportPreset) => Promise<void>
  removePreset: (id: string) => Promise<void>
  /**
   * The Output panel's delivery settings — size, codec, quality, audio,
   * container — kept between exports and between launches. The person's, not
   * the project's, like the presets: a template bought from someone else must
   * not arrive carrying their codec.
   */
  exportChoice: EncodeChoice
  setExportChoice: (patch: Partial<EncodeChoice>) => void
  /** Which encoders work on this machine; null until the probe has answered. */
  encoders: { id: EncoderId; ok: boolean; reason?: string }[] | null
  loadEncoders: () => Promise<void>
  select: (clipId: string | null) => void
  /**
   * Add to, remove from, or extend the selection — shift/cmd-click.
   *
   * `toggle` is cmd-click: this clip joins or leaves, and everything else
   * stays. `range` is shift-click: everything on the same track between the
   * primary selection and this one comes too, which is how a run of shots is
   * picked without dragging a marquee across them.
   */
  selectMore: (clipId: string, how: 'toggle' | 'range') => void
  /** Replace the whole selection, e.g. from a marquee. */
  selectMany: (clipIds: string[]) => void
  selectAll: () => void
  /** Pick the empty run at this point on a track, if there is one. */
  selectGapAt: (trackId: string, frame: number) => void

  /** Move every selected clip together, as one undo entry. */
  nudgeSelection: (deltaFrames: number) => void
  /** Delete the selection. Gaps stay — see rippleDeleteSelection. */
  deleteSelection: () => void
  /** Delete and close the hole on each clip's own track (shift-Delete). */
  rippleDeleteSelection: () => void
  copySelection: () => void
  cutSelection: () => void
  /** Paste at the playhead, keeping the arrangement. */
  pasteClipboard: () => Promise<void>
  /** One more of each selected clip, directly after it. */
  duplicateSelection: () => Promise<void>
  /** Shared by paste and duplicate; not called directly from the interface. */
  placeCopies: (board: Clipboard, frame: number) => Promise<void>
  /**
   * Put a group of clips at `origin + shift`, for a multi-clip drag.
   *
   * Takes the ORIGINS rather than a delta so every intermediate frame of the
   * drag is computed from where the clips started — accumulating a delta lets
   * rounding drift, and a group that drifts stops holding its shape.
   */
  moveSelectionTo: (origins: Map<string, number>, shift: number) => void

  /**
   * Select a clip AND make sure it is on screen.
   *
   * What every "add" should call. Selecting alone is not enough: a clip that
   * does not sit under the playhead is not drawn, so it has no handles to grab.
   */
  revealClip: (clipId: string) => void
  setZoom: (zoom: number) => void

  setJobs: (jobs: Job[]) => void
  /**
   * Transcribe one file with the AI helper's speech model. Resolves with what
   * became of it: 'done' (the words landed, one undo step), 'cancelled',
   * 'failed' (said in a notice), or 'refused' (no such file, a picture, or one
   * already running): callers that only start it may ignore the answer.
   */
  /** `into`: who takes the words, beside the page that asked for them: they are written by it, and no notice says that they came. */
  transcribeAsset: (assetId: string, into?: (write: (project: Project) => Project) => void) => Promise<TranscribeOutcome>
  /** Correct one word of an asset's transcript; empty text takes it out. */
  editTranscriptWord: (assetId: string, index: number, text: string) => void
  /** The names and words the transcriber is told to listen for. */
  setVocabulary: (vocabulary: string) => void
  /**
   * Cut a photo into depth planes for parallax. Returns null on failure.
   *
   * With `report` (the reel's depth loop, Round 7 item 9) it sends no notice of its own: a photo too flat to
   * separate is the caller's to count, and a failure's plain sentence goes to `report.failed`. Without it
   * (One photo) it says each itself, as it always did.
   */
  bakeParallax: (assetId: string, report?: { failed: (plain: string) => void }) => Promise<ParallaxBake | null>
  cancelBake: (assetId: string) => void
  setBakeProgress: (assetId: string, progress: number | null, message?: string) => void
  cancelTranscribe: (assetId: string) => void
  setTranscribeProgress: (assetId: string, progress: number | null, message?: string) => void
  newProject: (choice?: NewProjectChoice) => void
  /**
   * Open a project into the window. Clean, as a file just read is; Recover
   * passes `unsaved`, since an autosave holds work no file has yet.
   */
  loadProject: (project: Project, path: string, decisions: DecisionRecord[], opts?: { unsaved?: boolean }) => void
  /**
   * Raised by newProject and loadProject. A long run (Direct, Beat sync,
   * one-photo reel, props) reads it before its first wait and stops quietly
   * after any wait that finds it changed: what it was building belongs to a
   * project no longer open. Not the project's id: reopening the same file, or
   * recovering the open project, keeps the id.
   */
  projectGeneration: number
  /**
   * The project is in the file at `path`. `saved` is the project that was
   * written: when the one open is no longer that one, work landed during the
   * write, and it stays marked as changed (Round 10, 10.2).
   */
  markSaved: (path: string, saved?: Project) => void
}

/** The Settings row's presses (SettingsPanel.tsx `HelperStatusSection`). */
export interface HelperUi {
  /** The press in flight: every button waits for it. */
  busy: HelperActionKind | null
  /** The last refusal in plain words (caughtError): main's own sentence when it is one (HELPER_WORKING, HELPER_BUSY, HELPER_IN_USE_ELSEWHERE…). */
  error: string | null
  /**
   * Remove's confirm, open, with its box, and what the downloaded models take
   * on disk beside it (§16.47 "both sizes shown"): undefined until main has
   * answered, null when it could not say.
   */
  removing: { models: boolean; modelsBytes?: number | null } | null
}

const HISTORY_LIMIT = 100
let noticeId = 0

/** The Director's brief as a new window has it, and as New and Open put it back (the brief is not saved with a project). */
const DIRECT_BRIEF_DEFAULT: DirectBrief = {
  product: '',
  benefit: '',
  audience: '',
  tone: 'energetic',
  cta: '',
  seconds: null,
  language: 'English'
}

/**
 * What New and Open leave with the project being closed: the Director's brief,
 * its notes on that project's pictures and its last result (they are about
 * that project's ad), and the copied clips (their files are that project's,
 * so pasted into another they would be missing). And the playing: the next
 * project does not start by itself (Round 10, 10.5). And the count of files
 * being imported: they land nowhere once it is closed (10.16).
 */
function leftWithTheProject(): {
  playing: false
  importing: 0
  splitting: null
  printedWhole: Record<string, never>
  printBefore: Record<string, never>
  volumePart: null
  directBrief: DirectBrief
  slotNotes: Record<string, string>
  lastDirection: null
  clipboard: null
  chosenPhoto: Record<string, never>
  posterDraft: null
  posterOpen: null
  posterNote: null
  posterDropNote: null
  posterDividing: readonly string[]
} {
  // The photos picked in One photo and Grid split are files of the project being closed (Round 7, item 20).
  return { playing: false, importing: 0, splitting: null, printedWhole: {}, printBefore: {}, volumePart: null, directBrief: DIRECT_BRIEF_DEFAULT, slotNotes: {}, lastDirection: null, clipboard: null, chosenPhoto: {}, posterDraft: null, posterOpen: null, posterNote: null, posterDropNote: null, posterDividing: [] }
}

/**
 * Downloads being collected right now, and failures already reported.
 *
 * Module-level rather than store state: `setJobs` runs on every
 * `jobs:changed` — several times a second during an export — and these are
 * re-entry guards, not anything the interface draws. A reload empties them,
 * so they are not what stops a job landing twice: main is
 * (`alreadyCollected`, shared/ingest/collect.ts).
 */
const collecting = new Set<string>()
const reported = new Set<string>()
/** Ingest jobs that ended without a collect and have had yt-dlp's status asked after them: once each, not once per broadcast (Round 6, item 8). */
const toolAskedAfter = new Set<string>()
/** The probes `markUnplayable` asks, one at a time in the order asked (Round 6 item 1). */
let unplayableTurn: Promise<unknown> = Promise.resolve()
/** Each Get transcript's turn: an answer that arrives after a newer ask is dropped. */
let urlFetchSeq = 0
/**
 * The record Get transcript replaced, by its turn: its Stop (Round 6, item 8)
 * puts it back, so words the person had come back. Session only, as
 * `urlSource` is.
 */
let transcriptBefore: { seq: number; record: UrlSource | null } | null = null
/** The Analyse in flight's Stop (Round 6, item 10): aborting it ends the wait, never the request in main. */
let analyseStop: AbortController | null = null
/**
 * The depth bakes a reel build started itself (Beat sync's loop, One photo's subject): its Stop cancels these
 * and no other, so a bake it did not start runs on (Round 7, item 7).
 */
const reelBakes = new Set<string>()
/**
 * The key Beat sync's Cut to words reads the song's words under (`lyrics:<asset id>`), while it reads them:
 * Stop cancels that transcription through the existing cancel, and its progress feeds `reelProgress`
 * (Round 7, item 10). Null outside that wait.
 */
let reelLyricsKey: string | null = null
/** The video Beat sync looks through now, by the id main knows it by. */
let reelLook: string | null = null
/**
 * The running Direct's own stop (fine-tuning Round 7, item 11): each Direct
 * makes its own controller and points this at it; its finally clears it only
 * while it is still its own, so a Direct started right after a Stop is never
 * stopped, or left without a stop, by the first one's ending.
 */
let directStop: AbortController | null = null
/** The running reel build's own stop (Round 10, item 10.21), Beat sync's or One photo's: kept as `directStop` is. */
let reelStop: AbortController | null = null
/** The running Find graphics' own Stop (Round 7, item 12); one Find runs at a time (GRAPHICS_BUSY_NOTE). */
let graphicsStop: AbortController | null = null
/**
 * The press of Split vocals and music whose answer still counts, by the id
 * main knows it by; null once it has landed, failed or been stopped. What
 * main still sends for another id is dropped (shared/splitModel.ts).
 */
let splitRun: string | null = null
/** Which "Transcribe with Whisper" press for a link is the one on screen: a stop during its details' read, or a later press, makes an earlier answer late. */
let listenSeq = 0
/** Each choice of speech model's turn: a status ask of the chosen model begun before a choice does not set the choice back. */
let speechChoiceSeq = 0
/** The number of the latest `refreshDirector`: an earlier one that ends after it is dropped. */
let directorAsks = 0

/**
 * One speech model's status as main answered it: its line in the Settings
 * row, and, when it is of the chosen model, the status every Transcribe is
 * gated on. The two kept in step here only.
 */
function speechStatusIs(set: (fn: (s: EditorState) => Partial<EditorState>) => void, status: SpeechModelStatus): void {
  const name = speechModelName(status.model)
  set((s) => ({
    speechModels: { ...s.speechModels, [name]: status },
    ...(s.speechChoice === name ? { speechModel: status } : {})
  }))
}

/**
 * The transcript a Clip it job's run was picked from.
 *
 * The words on screen when they are that link's, from those tracks, and the
 * same transcript (`transcriptFits`). Otherwise — a reload took them, or
 * another link is on screen — the tracks main kept are read again by their
 * keys (`ingest:captionTrack`, which builds the path itself) and merged
 * exactly as the fetch merged them, so the run's indices mean the same words.
 */
async function linkTranscript(from: TranscriptFrom, source: UrlSource | null): Promise<Transcript> {
  /*
   * Words the speech model made from the link's sound have no caption track
   * to read again: the link's words on screen, when they are still the
   * speech model's of that link (`runIn` finds the run in them, as after a
   * re-fetch of a track), and otherwise none.
   */
  if (from.bySpeechModel) {
    if (source && source.linkKey === from.linkKey && source.bySpeechModel && source.transcript) return source.transcript
    throw new Error(HEARD_WORDS_GONE)
  }
  const sameTracks =
    source !== null &&
    source.tracks.length === from.keys.length &&
    from.keys.every((key) => source.tracks.some((track) => track.key === key))
  if (source && source.linkKey === from.linkKey && source.transcript && sameTracks && transcriptFits(source.transcript, from)) {
    return source.transcript
  }
  const tracks = await Promise.all(from.keys.map((key) => window.forge.ingestCaptionTrack(from.linkKey, key)))
  const read = transcriptFromTracks(tracks, `url:${from.linkKey}`, languageOfKeys(from.keys))
  if (!read) throw new Error('its captions have no words')
  return read
}

/**
 * Asset ids to file paths, keeping the ring's order and dropping what is gone.
 *
 * An asset deleted from the pool must not leave a hole in the ring — the cards
 * repeat what is left, which is what already happens with fewer photographs
 * than cards.
 */
/** Whether the encoder probe has ANSWERED — a failure leaves it false, to be asked again. */
let encodersProbed = false

function assetPathsFor(project: Project, ids: string[]): string[] {
  return ids
    .map((id) => project.assets.find((a) => a.id === id)?.path)
    .filter((path): path is string => typeof path === 'string' && path.length > 0)
}

/** What is known of the posters' pictures, and their prints: one for both pages of Narration. */
const posterPictures = createPictures({ get: () => useEditor.getState() })

export const useEditor = create<EditorState>((set, get) => ({
  project: emptyProject(),
  projectPath: null,
  decisions: [],
  dirty: false,

  playhead: 0,
  playing: false,
  loop: false,
  scrubAudio: true,
  exportRequests: 0,
  recording: null,
  savedLooks: [],
  lookNotes: [],
  lookDraft: null,
  exportPresets: BUILT_IN_PRESETS,
  exportChoice: DEFAULT_CHOICE,
  encoders: null,
  rangeIn: null,
  rangeOut: null,
  volumePart: null,
  hiddenKinds: [],
  selectedClipIds: [],
  selectedClipId: null,
  clipboard: null,
  selectedGap: null,
  zoom: 0.6,
  aspect: '16:9',
  previewTool: 'select',
  setPreviewTool: (previewTool) => set({ previewTool }),
  showThirds: false,
  showSafe: false,
  toggleGuide: (guide) =>
    set((state) => (guide === 'thirds' ? { showThirds: !state.showThirds } : { showSafe: !state.showSafe })),

  shelfTool: null,
  setShelfTool: (shelfTool) => set({ shelfTool }),
  outputOpen: false,
  setOutputOpen: (outputOpen) => set({ outputOpen }),
  exportOpen: false,
  setExportOpen: (exportOpen) => set({ exportOpen }),
  exportPreparing: null,
  setExportPreparing: (exportPreparing) => set({ exportPreparing }),
  advanceExportPreparing: (id, stage, done, total) =>
    set((s) => (s.exportPreparing?.id === id ? { exportPreparing: { ...s.exportPreparing, stage, done, total } } : {})),
  stopExportPreparing: () => set({ exportPreparing: null }),
  trayOpen: false,
  setTrayOpen: (trayOpen) => set({ trayOpen }),
  trayTab: 'keys',
  setTrayTab: (trayTab) => set({ trayTab }),
  foldout: FOLDOUT_START,
  openFoldout: (tab, words) => set((s) => ({ foldout: foldoutOpened(s.foldout, tab, words) })),
  closeFoldout: () => set((s) => ({ foldout: foldoutClosed(s.foldout) })),
  toggleFoldout: (tab, words) => set((s) => ({ foldout: foldoutToggled(s.foldout, tab, words) })),
  toggleTranscript: (words) =>
    set((s) => ({ foldout: foldoutToggledWords(s.foldout, words, { link: wordsShown(s), clip: clipSelected(s) }) })),
  foldDownOpen: null,
  setFoldDownOpen: (foldDownOpen) => set({ foldDownOpen }),
  settingsOpen: false,
  // One card at a time: Settings opening closes the setup card (as a close, so seen is written), and the other way round.
  setSettingsOpen: (settingsOpen) => {
    if (settingsOpen && get().setupOpen) get().closeSetup()
    set({ settingsOpen, settingsPage: null })
  },
  settingsPage: null,
  setSettingsPage: (settingsPage) => set({ settingsPage }),
  openSettingsAt: (settingsPage) => {
    if (get().setupOpen) get().closeSetup()
    set({ settingsOpen: true, settingsPage })
  },
  setupOpen: false,
  setupNotice: null,
  setSetupOpen: (setupOpen) => set(setupOpen ? { setupOpen, settingsOpen: false, setupNotice: null } : { setupOpen }),
  checkSetup: async () => {
    let settings: unknown
    try {
      settings = await window.forge.getSettings()
    } catch {
      // Unread: the card stays shut rather than opening on every start.
      return
    }
    if (!setupSeen(settings)) get().setSetupOpen(true)
  },
  closeSetup: () => {
    // A fetch still running keeps its own state (subjectFetch); only the answers are forgotten, to be asked again.
    set({ setupOpen: false, setupNotice: null, subjectModel: null, subjectAskFailed: false })
    // Seen, whichever way it closed. Nothing else: a download pressed on the card keeps going.
    void window.forge.setSetting(SETUP_SETTING, SETUP_VERSION).catch(() => undefined)
  },

  recoveryOffer: null,
  projectGeneration: 0,
  setRecoveryOffer: (recoveryOffer) => set({ recoveryOffer }),
  updateOffer: null,
  offerUpdate: (raw) => set({ updateOffer: readUpdateFound(raw) }),
  /*
   * The three calls below swallow a failure: main's channel wrapper has
   * already written it to the log (src/main/log.ts), and there is nothing for
   * the person to do about it but what the row already offers.
   */
  updateLater: async () => {
    // The bar goes either way.
    set({ updateOffer: null })
    try {
      await window.forge.updateLater()
    } catch {
      // In the log already (main's channel wrapper).
    }
  },
  updateInfo: null,
  refreshUpdateInfo: async () => {
    try {
      const info = await window.forge.updateState()
      set({ updateInfo: { version: String(info.version), notice: info.notice !== false } })
    } catch {
      // In the log already; the row shows no version until main answers.
    }
  },
  setUpdateNotice: async (on) => {
    const was = get().updateInfo
    if (was) set({ updateInfo: { ...was, notice: on } })
    try {
      await window.forge.setUpdateNotice(on)
    } catch {
      // Not saved: the switch goes back to what main holds.
      if (was) set({ updateInfo: was })
      return
    }
    // Pressed before main's first answer: nothing on screen changed, so read what main now holds.
    if (!was) await get().refreshUpdateInfo()
  },
  updateCheck: { kind: 'idle' },
  checkForUpdate: async () => {
    if (get().updateCheck.kind === 'checking') return
    set({ updateCheck: { kind: 'checking' } })
    try {
      const answer = await window.forge.checkUpdate()
      if (answer.kind !== 'newer') {
        set({ updateCheck: { kind: 'newest' } })
        return
      }
      const found = readUpdateFound(answer)
      set({ updateCheck: found ? { kind: 'newer', found } : { kind: 'failed', message: UPDATE_NOT_CHECKED } })
    } catch (err) {
      set({ updateCheck: { kind: 'failed', message: caughtError(err) } })
    }
  },

  ingest: {
    url: '',
    kind: 'video',
    quality: '1080p',
    audioFormat: 'm4a',
    useRange: false,
    startMs: 0,
    endMs: 30_000,
    exact: false,
    busy: false
  },
  setIngest: (patch) => set((s) => ({ ingest: { ...s.ingest, ...patch } })),

  startIngest: async (override) => {
    const { ingest, notify } = get()
    const typed = override?.url ?? ingest.url
    const link = parseLink(typed)
    if (!link) {
      // One diagnosis, shared with the panel's inline hint, so the two can
      // never give contradictory answers about the same text.
      notify(LINK_PROBLEM_TEXT[linkProblem(typed) ?? 'not-a-link'])
      return null
    }

    /*
     * The range: Clip it's own, exact by default (§16.13's lean), through the
     * override — or the typed one, with the form's cut, which stays fast by
     * default. While a link's words are on screen the typed fields are not
     * (From and To mirror the run instead, §3b.5), and a plain Get takes the
     * whole video — which the panel's button then says, as "Full download":
     * the run's range is Clip it's ("Clip download") to take, not Get's.
     */
    // The LINK's words: a download is only ever of a link, whatever file was the source before.
    const linkWords = wordsShown({ ...get(), tileFile: null })
    const typedRange = ingest.useRange && !linkWords ? { startMs: ingest.startMs, endMs: ingest.endMs } : null
    const request: IngestRequest = {
      url: link.url,
      kind: override ? clipItKind(ingest.kind) : ingest.kind,
      quality: ingest.quality,
      audioFormat: ingest.audioFormat,
      range: override ? override.range : typedRange,
      exact: override ? override.exact : ingest.exact
    }

    /*
     * A Full download while the link's words are shown (fine-tuning Round 6,
     * item 7) lands with the whole transcript, as Clip it lands with its run's
     * (`wholeLinkClip`, the same builder), and keeps the box filled so the rows
     * stay. Not an Instrumental: the voice is taken out, so the words would
     * not match what is heard. A link with no words shown sends none.
     */
    const fullWords = !override && linkWords && request.kind !== 'instrumental'
    const whole = fullWords ? linkSourceFor(get()) : null
    const clip = override ? override.clip : whole ? wholeLinkClip(whole) : null
    const keepBox = Boolean(override) || linkWords

    set((s) => ({ ingest: { ...s.ingest, busy: true } }))
    try {
      const job = await window.forge.startIngest(request, clip)
      // Remember the job so `setJobs` knows this one is ours to collect. A
      // plain Get with no words shown clears the box so a second link can be
      // pasted while this one runs; Clip it, and a Full download with the
      // words shown, keep it, because the rows stay.
      set((s) => ({
        pendingIngests: {
          ...s.pendingIngests,
          [job.id]: clip
            ? { projectPath: s.projectPath, projectId: s.project.id ?? null, transcriptFrom: clip.transcriptFrom, credit: clip.credit }
            : { projectPath: s.projectPath, projectId: s.project.id ?? null }
        },
        ingest: { ...s.ingest, url: keepBox ? s.ingest.url : '', busy: false }
      }))
      return job.id
    } catch (err) {
      set((s) => ({ ingest: { ...s.ingest, busy: false } }))
      notify(caughtError(err))
      return null
    }
  },

  urlSource: null,

  bestClips: initialBestClips(),

  /*
   * A length or count changed clears the cards, and with them a card's open
   * question: left open, it would be drawn on no card while every Clip it press
   * said "Answer the question on the card first." (Not while an answer is being
   * carried out: that one closes the question itself.)
   */
  setBestClipsLength: (targetMs) =>
    set((s) => {
      const bestClips = withLength(s.bestClips, targetMs)
      return bestClips === s.bestClips ? {} : { bestClips, ...(answeringQuestion ? {} : { bestClipsQuestion: null }) }
    }),

  setBestClipsPicks: (picks) =>
    set((s) => {
      const bestClips = withPicks(s.bestClips, picks)
      return bestClips === s.bestClips ? {} : { bestClips, ...(answeringQuestion ? {} : { bestClipsQuestion: null }) }
    }),

  bestClipsPicksText: null,
  setBestClipsPicksText: (bestClipsPicksText) => set({ bestClipsPicksText }),

  analyseBestClips: async () => {
    const { notify } = get()
    const source = urlSourceFor(get())
    const refusal = analyseRefusal(get().bestClips, source)
    if (refusal === 'running') {
      notify(BEST_CLIPS_BUSY, 'info')
      return
    }
    // No words yet: the panel says to press Get transcript; nothing is fetched here.
    if (refusal !== null || !source || !source.transcript) return
    const asked: BestClipsAsked = { linkKey: source.linkKey, targetMs: get().bestClips.targetMs, picks: get().bestClips.picks, transcript: source.transcript }
    set((s) => ({ bestClips: { ...s.bestClips, running: asked } }))
    // Its Stop (`stopBestClips`): ends the status wait and the ask's, never main's request.
    const stopper = new AbortController()
    analyseStop = stopper
    try {
      /*
       * The same test main's complete makes (chooseProvider over the status
       * and the chosen provider): no model, no ask, and the signals' three
       * say so. A status that cannot be read is no reason not to ask: the
       * ask then fails, and bestClips says the model did not answer.
       */
      /*
       * One deadline for the whole press: the status check counts against
       * BEST_CLIPS_TIMEOUT_MS too, so a server that sends its headers and then
       * stalls cannot hold the panel (and refuse every later Analyse) past it.
       * A status check that runs out the clock sends no ask at all: the model
       * took too long (MODEL_SLOW_NOTE), and nothing more queues at a stalled
       * server.
       */
      const deadline = Date.now() + BEST_CLIPS_TIMEOUT_MS
      let ready = true
      let outOfTime = false
      let statusTimer: ReturnType<typeof setTimeout> | undefined
      let onStop: (() => void) | undefined
      try {
        const [status, config] = await Promise.race([
          Promise.all([window.forge.directorStatus(), window.forge.directorSettings()]),
          new Promise<never>((_, reject) => {
            statusTimer = setTimeout(() => {
              outOfTime = true
              reject(new Error('status timed out'))
            }, BEST_CLIPS_TIMEOUT_MS)
          }),
          // Stopped while the status is asked: bestClips is then handed the aborted signal and asks nothing.
          new Promise<never>((_, reject) => {
            onStop = () => reject(new Error('stopped'))
            stopper.signal.addEventListener('abort', onStop, { once: true })
          })
        ])
        ready = modelReady(status, config.provider)
      } catch {
        ready = true
      } finally {
        clearTimeout(statusTimer)
        if (onStop) stopper.signal.removeEventListener('abort', onStop)
      }
      const ask = outOfTime
        ? () => new Promise<never>(() => undefined)
        : ready
          ? bestClipsAskOver((request) => window.forge.directorComplete(request))
          : undefined
      const result = await bestClips(asked.transcript, source.meta, asked.targetMs, ask, {
        timeoutMs: Math.max(1, deadline - Date.now()),
        picks: asked.picks,
        signal: stopper.signal
      })
      // Kept only while it is still about the store's link (or the file asked of, with its words now), length, count and words.
      const now = sourceAsked(asked.linkKey)
      const { targetMs, picks } = get().bestClips
      if (!bestClipsBelongs(asked, now ? { linkKey: now.linkKey, transcript: now.transcript, targetMs, picks } : null)) return
      // New cards: a question asked on the old ones is closed with them.
      set((s) => ({ bestClips: { ...s.bestClips, last: { ...asked, result } }, ...(answeringQuestion ? {} : { bestClipsQuestion: null }) }))
    } catch {
      // Never the error's text: it could name a server or carry a key.
      notify(BEST_CLIPS_FAILED)
    } finally {
      if (analyseStop === stopper) analyseStop = null
      set((s) => (s.bestClips.running === asked ? { bestClips: { ...s.bestClips, running: null } } : {}))
    }
  },

  stopBestClips: () => {
    analyseStop?.abort()
  },

  bestClipsSize: '9:16',
  setBestClipsSize: (size) => {
    if (size in ASPECTS) set({ bestClipsSize: size })
  },
  bestClipsCaptions: ONE_LOOK,
  setBestClipsCaptionChoice: (choice) => {
    if (!isCardCaptionChoice(choice) || get().bestClipsCaptions.choice === choice) return
    set((s) => ({ bestClipsCaptions: { ...s.bestClipsCaptions, choice } }))
  },
  setBestClipsCaptionCustom: (patch) => set((s) => ({ bestClipsCaptions: { ...s.bestClipsCaptions, custom: withCustom(s.bestClipsCaptions.custom, patch) } })),
  bestClipsMusic: MUSIC_OFF,
  bestClipsMusicRefused: false,
  chooseBestClipsSong: async () => {
    set({ bestClipsMusicRefused: false })
    let paths: string[]
    try {
      paths = await window.forge.pickMedia({ one: true, sound: true })
    } catch {
      return
    }
    const path = paths[0]
    if (!path) return
    const fps = get().project.settings.fps
    // A song already in this project is used as it is; otherwise the file is only read (probed), never imported or copied here.
    let asset = songAsset(get().project, path)
    if (!asset) {
      try {
        const { assets } = await window.forge.probe([path], fps)
        asset = assets[0]
      } catch {
        asset = undefined
      }
    }
    if (!songUsable(asset)) {
      set({ bestClipsMusicRefused: true })
      return
    }
    const song = { path, name: asset!.name, durationMs: Math.round((asset!.durationFrames / fps) * 1000) }
    set({ bestClipsMusic: { song, known: song }, bestClipsMusicRefused: false })
  },
  setBestClipsMusicOn: (on) =>
    set((s) => {
      const song = on ? s.bestClipsMusic.known : null
      if (on && !song) return {}
      if (s.bestClipsMusic.song === song && !s.bestClipsMusicRefused) return {}
      return { bestClipsMusic: { ...s.bestClipsMusic, song }, bestClipsMusicRefused: false }
    }),
  clearBestClipsMusicRefused: () => set((s) => (s.bestClipsMusicRefused ? { bestClipsMusicRefused: false } : {})),
  bestClipsTransitions: false,
  setBestClipsTransitions: (on) => set((s) => (s.bestClipsTransitions === (on === true) ? {} : { bestClipsTransitions: on === true })),
  bestClipsQuestion: null,
  bestClipsClipped: {},

  clipItFromCard: async (card) => {
    const { notify } = get()
    const source = urlSourceFor(get())
    // A card of the cards on screen only: their link, length and words.
    const shown = shownBestClips(get().bestClips, source)
    if (!source || !source.transcript || !shown || !shown.cards.some((c) => c.windowId === card.windowId && c.startMs === card.startMs && c.endMs === card.endMs)) {
      notify(CARD_GONE_NOTE, 'info')
      return
    }
    const key = cardKey(source.linkKey, card)
    // Clipped already (and still on this timeline): the card shows what it did. The other cards stay pressable (three separate shorts).
    if (!cardClippable(get().bestClipsClipped[key], get().project.clips)) return
    const open = get().bestClipsQuestion
    if (questionLive(open, source) || (open !== null && answeringQuestion)) {
      notify(QUESTION_OPEN_NOTE, 'info')
      return
    }
    // A question over words no longer shown is closed (its cards are gone).
    if (open !== null) set({ bestClipsQuestion: null })
    // A link's card waits while a download is being asked for; a file's downloads nothing.
    if (!source.file && get().ingest.busy) return
    const pendingHere = cardDownloadsIn(get().bestClipsClipped, get().project.id ?? null)
    const plan = cardClipPlan(get().project, get().bestClipsSize, null, pendingHere)
    if (plan.kind === 'ask') {
      set({ bestClipsQuestion: { key, card, linkKey: source.linkKey, transcript: source.transcript } })
      return
    }
    if (source.file) placeFileCard(card, source, shown, plan)
    else await sendCard(card, source, shown, plan)
  },

  answerBestClipsQuestion: async (choice) => {
    const question = get().bestClipsQuestion
    if (!question) return
    if (choice === null) {
      if (!answeringQuestion) set({ bestClipsQuestion: null })
      return
    }
    // One answer at a time: a second press while the Save dialog is up would save twice and send the card twice.
    if (answeringQuestion) return
    const { notify } = get()
    const source = urlSourceFor(get())
    if (!source?.file && get().ingest.busy) return
    const shown = shownBestClips(get().bestClips, source)
    if (!source || source.linkKey !== question.linkKey || source.transcript !== question.transcript || !shown) {
      set({ bestClipsQuestion: null })
      notify(CARD_GONE_NOTE, 'info')
      return
    }
    const pendingHere = cardDownloadsIn(get().bestClipsClipped, get().project.id ?? null)
    const plan = cardClipPlan(get().project, get().bestClipsSize, choice, pendingHere)
    if (plan.kind !== 'go') return
    answeringQuestion = true
    try {
      if (plan.newProject) {
        // A card's clip still downloading into this project would land nowhere once another is open.
        if (pendingHere > 0) {
          notify(START_NEW_WAITS, 'info')
          return
        }
        /*
         * The File > New Project route (App.tsx → newProject), which does not
         * check for unsaved work itself: so this saves first, the way Save does
         * (a saved project's own file; an untitled one through the Save dialog).
         * Unsaved means changed OR never written to a file of its own (a
         * project recovered from autosave opens marked changed). A closed
         * dialog starts nothing and keeps the question open: the work is never
         * dropped.
         */
        if (unsavedWork(get())) {
          try {
            // Anything but 'saved' leaves work here that no file holds.
            if ((await saveTheOpen()) !== 'saved') {
              notify(NOT_SAVED_NOTE, 'info')
              return
            }
          } catch {
            notify(SAVE_FAILED_NOTE)
            return
          }
        }
        // The question may have been closed, or the cards changed, while the Save dialog was up.
        if (get().bestClipsQuestion !== question) return
        /*
         * The person's own video goes with its clip: the new project gets the
         * file and its words (the same transcript, so the cards on screen stay
         * theirs), as its first undo-less state, and the tile keeps it as its
         * source. New Project clears the source; this is not that menu's
         * New Project but the card's, whose clip is of that file.
         */
        const found = source.file ? get().project.assets.find((a) => a.id === source.file?.assetId) : undefined
        const carriedWords = found ? get().project.transcripts[found.id] : undefined
        // Whatever the tile holds now (the way back may have been pressed during the Save dialog): the clip still needs its file.
        const carriedFile = found && get().tileFile?.assetId === found.id ? get().tileFile : null
        get().newProject({ name: NEW_PROJECT_DEFAULT.name, aspect: plan.size, fps: get().project.settings.fps })
        if (found) {
          // Loose in the new project (it has no folders), and with no path relative to the old project's folder.
          const { relativeTo: _old, ...carried } = withoutFolder(found)
          set((s) => ({
            project: {
              ...s.project,
              assets: [...s.project.assets, carried],
              transcripts: carriedWords ? { ...s.project.transcripts, [carried.id]: carriedWords } : s.project.transcripts
            },
            ...(carriedFile ? { tileFile: { ...carriedFile, run: null, anchorRow: null, clipped: false, clipId: null, words: null } } : {})
          }))
        }
      }
      set({ bestClipsQuestion: null })
      if (!cardClippable(get().bestClipsClipped[question.key], get().project.clips)) return
      if (source.file) placeFileCard(question.card, source, shown, plan)
      else await sendCard(question.card, source, shown, plan)
    } finally {
      answeringQuestion = false
    }
  },

  linkTool: null,
  readLinkTool: async () => {
    if (get().linkTool?.ready) return
    try {
      const status = await window.forge.ingestStatus()
      set({ linkTool: { ready: status.ready } })
    } catch {
      set({ linkTool: null })
    }
  },

  stopTranscript: () => {
    const source = get().urlSource
    if (!source || (source.status !== 'meta' && source.status !== 'captions')) return
    const kept = transcriptBefore !== null && transcriptBefore.seq === urlFetchSeq ? transcriptBefore.record : null
    // A record that was itself still reading (another link's press, now orphaned by this turn) is not put back: the empty state is.
    const before = kept && kept.status !== 'meta' && kept.status !== 'captions' ? kept : null
    // A new turn: the answer on its way is late, and dropped by `current()`.
    urlFetchSeq++
    transcriptBefore = null
    set({ urlSource: before })
  },

  getTranscript: async (language) => {
    const { ingest, notify } = get()
    const link = parseLink(ingest.url)
    if (!link) {
      notify(LINK_PROBLEM_TEXT[linkProblem(ingest.url) ?? 'not-a-link'])
      return false
    }
    const linkKey = linkCacheKey(link)
    // Whisper is making this link's words: they land in the same record, so not both at once.
    if (get().linkListen?.linkKey === linkKey) return false
    const seq = ++urlFetchSeq
    /** Still the ask on screen: a later Get transcript, or another link's, wins. */
    const current = (): boolean => seq === urlFetchSeq && get().urlSource?.linkKey === linkKey
    const patch = (next: Partial<UrlSource>): void =>
      set((s) => (s.urlSource && s.urlSource.linkKey === linkKey ? { urlSource: { ...s.urlSource, ...next } } : {}))

    // The details are read once per link: a language chosen afterwards, or a
    // second try at the captions, reuses them.
    const prior = get().urlSource
    transcriptBefore = { seq, record: prior }
    const known = prior && prior.linkKey === linkKey && prior.meta ? prior : null
    set({
      urlSource: {
        linkKey,
        url: link.url,
        meta: known?.meta ?? null,
        fetchedAt: known?.fetchedAt ?? null,
        transcript: null,
        tracks: [],
        language: null,
        status: known ? 'captions' : 'meta',
        error: null,
        run: null,
        anchorRow: null,
        clipped: false
      }
    })

    try {
      let meta = known?.meta ?? null
      if (!known) {
        meta = await window.forge.ingestMeta(link.url)
        if (!current()) return false
        patch({ meta, fetchedAt: new Date().toISOString() })
      }
      // The video's language, or the one chosen. Main makes the track keys
      // from it (`<l>`, `<l>-orig`); with none readable, the user picks.
      const asked = language ?? meta?.language ?? null
      if (!captionKeys(asked)) {
        // A video with no caption track of any kind has none in any language:
        // said at once, not after a language is picked (CLIPS.md §3b.9).
        patch({ status: meta?.hasCaptions === false ? 'none' : 'language' })
        return true
      }
      patch({ status: 'captions', language: asked })
      const fetched = await window.forge.ingestCaptions(link.url, asked as string)
      if (!current()) return false
      const words = fetched.transcript && fetched.transcript.words.length > 0 ? fetched.transcript : null
      patch({
        transcript: words,
        tracks: fetched.tracks.map(({ key, kind }) => ({ key, kind })),
        status: words ? 'ready' : 'none'
      })
    } catch (err) {
      if (!current()) return false
      // Said in the panel, where the From and To fields stay as they were.
      patch({ status: 'failed', error: caughtError(err) })
    } finally {
      // The press may have fetched yt-dlp: asked again while it is not known to be there (Round 6, item 8).
      void get().readLinkTool()
    }
    // Whether this press's answer is the one on screen: not after its Stop, or a later press.
    return current()
  },

  setUrlRun: (run, anchorRow) =>
    set((s) => {
      // The person's own video: the run over the project's words of it, held with those words.
      if (s.tileFile) {
        const view = fileSourceView(s.tileFile, s.project)
        if (!view || !view.transcript) return {}
        if (!run) return { tileFile: { ...s.tileFile, words: null, run: null, anchorRow: null, clipped: false } }
        return { tileFile: { ...s.tileFile, words: view.transcript, run: clampRun(view.transcript, run), anchorRow: anchorRow ?? null, clipped: false } }
      }
      const source = s.urlSource
      if (!source || !source.transcript) return {}
      if (!run) return { urlSource: { ...source, run: null, anchorRow: null, clipped: false } }
      const next = clampRun(source.transcript, run)
      return {
        urlSource: {
          ...source,
          run: next,
          anchorRow: anchorRow ?? null,
          // A new pick is a new clip: Clip it is offered again.
          clipped: false
        }
      }
    }),

  clipItFromLink: async () => {
    const source = urlSourceFor(get())
    if (!source || source.status !== 'ready' || !source.transcript || !source.run || linkClipStands(source, get().project.clips)) return
    // A link's words come from its caption tracks, or from the speech model (no track to re-read).
    if ((source.tracks.length === 0 && !source.bySpeechModel) || get().ingest.busy) return
    const t = source.transcript
    const run = clampRun(t, source.run)
    const range = runRange(t, run)
    const clip = linkClipFor(source, t, run, range, CLIP_IT_EXACT ? 0 : offsetIntoDownload(range))
    if (!clip) return
    // One job per range: several `--download-sections` in one job all write
    // one `<stem>.%(ext)s` and only the last mark is read (CLIPS.md §7.1).
    const id = await get().startIngest({ url: source.url, range, exact: CLIP_IT_EXACT, clip })
    if (id) {
      set((s) =>
        // Its line follows this job (`settleLinkClip`): only the latest Clip download of the link.
        s.urlSource && s.urlSource.linkKey === source.linkKey ? { urlSource: { ...s.urlSource, clipped: true, clipJob: { id, state: 'running' } } } : {}
      )
    }
  },

  addAnotherClip: () =>
    set((s) =>
      s.tileFile
        ? { tileFile: { ...s.tileFile, words: null, run: null, anchorRow: null, clipped: false } }
        : s.urlSource
          ? { urlSource: { ...s.urlSource, run: null, anchorRow: null, clipped: false, clipJob: null } }
          : {}
    ),

  linkListen: null,
  linkListenFailed: null,

  transcribeLink: async () => {
    const { ingest, notify } = get()
    const link = parseLink(ingest.url)
    if (!link || get().tileFile) return 'refused'
    const linkKey = linkCacheKey(link)
    // The gate, before anything is fetched: the AI helper able to transcribe and the chosen speech model on disk.
    if (transcribeGate(get().helperStatus, get().speechModel) !== 'ready') return 'refused'
    const running = get().linkListen
    if (running) {
      // One at a time: a press for another link is refused in plain words (its own line says it runs).
      if (running.linkKey !== linkKey) notify(LISTEN_BUSY, 'info')
      return 'refused'
    }
    // The link's captions being read write the same record: one or the other.
    const prior = get().urlSource?.linkKey === linkKey ? get().urlSource : null
    if (prior?.status === 'meta' || prior?.status === 'captions') return 'refused'

    const press = ++listenSeq
    const ours = (): boolean => press === listenSeq
    set({
      linkListen: { linkKey, url: link.url, stage: prior?.meta ? 'sound' : 'meta', progress: null },
      linkListenFailed: null
    })
    try {
      // The details once per link, as Get transcript reads them: the credit, the chapters and the heatmap.
      let meta = prior?.meta ?? null
      let fetchedAt = prior?.fetchedAt ?? null
      if (!meta) {
        meta = await window.forge.ingestMeta(link.url)
        fetchedAt = new Date().toISOString()
        if (!ours()) return 'cancelled'
        set((s) => (s.linkListen && ours() ? { linkListen: { ...s.linkListen, stage: 'sound', progress: null } } : {}))
      }
      const heard = await window.forge.ingestListen({ url: link.url, initialPrompt: vocabularyPrompt(get().project.vocabulary) })
      if (!ours()) return 'cancelled'
      if (heard.words.length === 0) {
        set({ linkListenFailed: { linkKey, error: LISTEN_NO_WORDS } })
        return 'failed'
      }
      if (!heardWordsLand(get(), linkKey)) {
        notify(LISTEN_NOT_KEPT)
        return 'cancelled'
      }
      // Exactly as captions' words land (getTranscript): the link's record, rows to pick from, no run yet.
      set({
        urlSource: {
          linkKey,
          url: link.url,
          meta,
          fetchedAt,
          transcript: heard,
          tracks: [],
          language: heard.language,
          status: 'ready',
          error: null,
          run: null,
          anchorRow: null,
          clipped: false,
          bySpeechModel: true
        },
        // New words: a card question asked over the old ones is closed.
        ...(answeringQuestion ? {} : { bestClipsQuestion: null })
      })
      return 'done'
    } catch (err) {
      if (!ours()) return 'cancelled'
      // Main's own words, Electron's wrapping gone, for matching only (R2 item 5: shown only through caughtError).
      const raw = unwrapError(err)
      // A Stop, at whichever stage (main's CancelledError, the helper's own cancel): exactly its word, so a failure that merely mentions cancelling is still said.
      if (raw === 'Cancelled') return 'cancelled'
      // The model went from disk since it was asked: ask again, and its sized press comes back (as transcribeAsset does).
      if (raw.includes(SPEECH_MODEL_NOT_DOWNLOADED)) {
        set((s) => {
          const speechModels = { ...s.speechModels }
          if (s.speechChoice) delete speechModels[s.speechChoice]
          return { speechModel: null, speechModels }
        })
      }
      set({ linkListenFailed: { linkKey, error: caughtError(err, 'link words') } })
      return 'failed'
    } finally {
      if (ours()) set({ linkListen: null })
      // The press may have fetched yt-dlp: asked again while it is not known to be there (Round 6, item 8).
      void get().readLinkTool()
    }
  },

  cancelListen: () => {
    const running = get().linkListen
    if (!running) return
    if (running.stage === 'meta') {
      // Nothing of main's has started: the details' read is let finish and its answer dropped.
      listenSeq++
      set({ linkListen: null })
      return
    }
    void window.forge.cancelListen(running.url)
  },

  setListenProgress: (update) =>
    set((s) =>
      s.linkListen && s.linkListen.linkKey === update.linkKey
        ? { linkListen: { ...s.linkListen, stage: update.stage, progress: update.progress } }
        : {}
    ),

  tileFile: null,

  chooseSourceFile: async () => {
    const { notify } = get()
    let paths: string[]
    try {
      paths = await window.forge.pickMedia({ one: true })
    } catch (err) {
      notify(caughtError(err))
      return
    }
    const path = paths[0]
    if (!path) return
    // Another project opened while the file is read: this choice was made in the one closed (Round 10, 10.16).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    // A file already in the project is used as it is (a converted still is known by the file the person chose).
    let asset = get().project.assets.find((a) => samePath(a.source ?? a.path, path))
    if (!asset) {
      try {
        const { assets, failed } = await window.forge.probe([path], get().project.settings.fps)
        if (left()) return
        if (failed.length) notify(importFailedText(failed.map((f) => ({ path: f.path, reason: plainError(f.error) })))!)
        asset = assets[0]
      } catch (err) {
        if (!left()) notify(caughtError(err))
        return
      }
      if (!asset) return
      const refused = tileSourceRefusal(asset)
      if (refused !== null) {
        notify(refused, 'info')
        return
      }
      // Another import may have brought the same file in during the read (Round 10, 10.15): that one is used.
      const landed = get().project.assets.find((a) => samePath(a.source ?? a.path, path))
      if (landed) {
        asset = landed
      } else {
        const fresh = asset
        // As the Upload tile imports it: one undo step, an ordinary file of the project.
        get().update((p) => ({ ...p, assets: [...p.assets, fresh] }))
      }
    } else if (tileSourceRefusal(asset) !== null) {
      notify(tileSourceRefusal(asset) as string, 'info')
      return
    }
    const chosen = asset
    set((s) => ({
      tileFile: { assetId: chosen.id, words: null, run: null, anchorRow: null, clipped: false, failed: false },
      // The box holds the file's name now; the link it held comes back with its words when pasted again.
      ingest: { ...s.ingest, url: '', useRange: false },
      // Another source's cards are shown now: an open question about the old one's card would grey them all with nothing to answer.
      ...(answeringQuestion ? {} : { bestClipsQuestion: null })
    }))
  },

  leaveSourceFile: () => set((s) => (s.tileFile ? { tileFile: null, ...(answeringQuestion ? {} : { bestClipsQuestion: null }) } : {})),

  transcribeSourceFile: async () => {
    const file = get().tileFile
    if (!file || !get().project.assets.some((a) => a.id === file.assetId)) return 'refused'
    // One press at a time on the one AI helper: a link's Whisper press still running is said, and this one waits for it.
    if (get().linkListen) {
      get().notify(LISTEN_BUSY, 'info')
      return 'refused'
    }
    set((s) => (s.tileFile && s.tileFile.assetId === file.assetId ? { tileFile: { ...s.tileFile, failed: false } } : {}))
    const outcome = await get().transcribeAsset(file.assetId)
    if (outcome === 'failed') set((s) => (s.tileFile && s.tileFile.assetId === file.assetId ? { tileFile: { ...s.tileFile, failed: true } } : {}))
    return outcome
  },

  clipItFromFile: () => {
    const s = get()
    if (!s.tileFile) return
    const view = fileSourceView(s.tileFile, s.project)
    if (!view?.file || !view.transcript || !view.run || view.clipped) return
    const stretch = fileRunStretch(view.transcript, clampRun(view.transcript, view.run))
    if (!stretch) return
    // The asset, the clip and the cut: one action, one undo step (placeAssetRange's begin and commit).
    const placed = get().placeAssetRange(view.file.assetId, stretch.startMs, stretch.endMs)
    if (placed === null) {
      s.notify(FILE_STRETCH_OUTSIDE, 'info')
      return
    }
    const assetId = view.file.assetId
    set((now) => (now.tileFile && now.tileFile.assetId === assetId ? { tileFile: { ...now.tileFile, clipped: true, clipId: placed } } : {}))
  },

  clipRun: null,
  setClipRun: (clipId, words, run, anchorRow) =>
    set({
      clipRun: { clipId, words, run: run ? clampRun(words, run) : null, anchorRow: run ? (anchorRow ?? null) : null }
    }),

  cutToWords: () => {
    const pick = get().clipRun
    if (!pick || !pick.run || pick.words.words.length === 0) return
    const run = clampRun(pick.words, pick.run)
    // The run's own span, first word's start to last word's end: no second added, nothing is downloaded.
    const startMs = pick.words.words[run.from].startMs
    const endMs = pick.words.words[run.to].endMs
    const through = footageShownThroughGraphic(get())
    get().update((p) => clipToRange(p, pick.clipId, startMs, endMs).project)
    set({ clipRun: null })
    // Cut through a selected graphic that the cut left over nothing: the clip just cut stays on screen.
    if (through === pick.clipId) keepWordsOn(get, through)
  },
  /*
   * The preview shows the OUTPUT by default.
   *
   * It used to open on the source view, where motion, crop and transitions are
   * all deliberately absent — so a reel full of camera moves sat perfectly
   * still and looked broken. The source view is a correction surface you pull
   * in when something is wrong, not the thing you watch.
   */
  splitRatio: 0,

  jobs: [],
  pendingIngests: {},

  reframe: { helper: 'unknown', model: null, fetching: null, pending: {} },
  setReframeHelper: (helper) => set((s) => ({ reframe: { ...s.reframe, helper } })),
  setReframeModel: (model) => set((s) => ({ reframe: { ...s.reframe, model } })),
  refreshReframeModel: async () => {
    try {
      get().setReframeModel(await window.forge.faceModel({}))
    } catch {
      // Unknown stays unknown: its line on the page is left out.
    }
  },

  /*
   * The reframe's actions (docs/CLIPS.md §4.7). The edits themselves are
   * shared/reframe/follow.ts — pure, each one `update()`, one undo — and the
   * job's plumbing (the face finder, the analysis, the collect) is the
   * module-level `startReframe` and `collectReframe` below the store.
   */
  reframeClip: async (clipId, options = {}) => {
    const clip = get().project.clips.find((c) => c.id === clipId)
    if (!clip) return
    await startReframe(clip.assetId, [clipId], options.phrase)
  },

  reframeAll: async () => {
    const { project, notify, reframe } = get()
    const candidates = followCandidates(project)
    if (candidates.length === 0) {
      notify('There is no landscape video on the timeline to follow', 'info')
      return
    }
    if (reframe.helper === 'missing') {
      notify(REFRAME_FAILURES['no-helper'], 'info')
      return
    }
    // One analysis per FILE, however many clips of it are on the timeline: the track is the file's.
    const byAsset = new Map<string, string[]>()
    for (const clip of candidates) byAsset.set(clip.assetId, [...(byAsset.get(clip.assetId) ?? []), clip.id])
    // In turn, so the face finder is fetched once, by the first, before any job is asked for.
    for (const [assetId, clipIds] of byAsset) await startReframe(assetId, clipIds)
  },

  unfollow: (clipId) => {
    const { project, playhead } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.follow) return
    // Where it is at the playhead — the frame the user is looking at — static from here on.
    const frame = clipFrameAtPlayhead(clip, playhead)
    const before = get().project
    get().update((p) => unfollowClip(p, clipId, frame))
    // The moments over this file's clips were pulled with the followed crop: drawn again, inside this one undo step.
    if (get().project !== before) void get().rebakeFollowed([clip.assetId])
  },

  setFollowTwoUp: (clipId, on) => {
    const before = get().project
    get().update((p) => withFollowTwoUp(p, clipId, on, p.settings.fps))
    const clip = get().project.clips.find((c) => c.id === clipId)
    if (clip && get().project !== before) void get().rebakeFollowed([clip.assetId])
  },

  // Inside CropOverlay's begin/commit: every move of one drag SETS the drag's total, one undo for the gesture.
  dragFollowOffset: (clipId, shotIndex, share) => {
    get().update((p) => withFollowOffset(p, clipId, shotIndex, share, p.settings.fps))
  },

  notices: [],
  importing: 0,
  unplayable: {},
  unplayableAsked: {},
  markUnplayable: (asset) => {
    if (asset.offline) return Promise.resolve(false)
    const key = unplayableKey(asset)
    if (get().unplayable[key] || get().unplayableAsked[key]) return Promise.resolve(false)
    set((s) => ({ unplayableAsked: { ...s.unplayableAsked, [key]: true } }))
    /*
     * A file that went missing in the session errors like one the decoder
     * refuses, so the mark waits for the probe to read the file: exactly that
     * one file as an asset, no failure. One probe at a time, in the order asked
     * (a pool of 300 missing files starts one ffprobe, not 300). A failure, an
     * empty answer or a refusal marks nothing and shows nothing.
     */
    const turn = unplayableTurn.then(async (): Promise<boolean> => {
      let answer: Awaited<ReturnType<typeof window.forge.probe>>
      try {
        answer = await window.forge.probe([asset.path], get().project.settings.fps)
      } catch {
        return false
      }
      if (answer.failed.length !== 0 || answer.assets.length !== 1 || answer.assets[0].path !== asset.path) return false
      // A relink, a removal or the file going offline meanwhile drops the answer.
      const now = get().project.assets.find((a) => a.id === asset.id)
      if (!now || now.path !== asset.path || now.offline) return false
      if (get().unplayable[key]) return false
      set((s) => ({ unplayable: { ...s.unplayable, [key]: true } }))
      return true
    })
    unplayableTurn = turn.catch(() => false)
    return turn
  },

  transcribing: {},
  baking: {},
  helperStatus: null,
  setHelperStatus: (helperStatus) => set({ helperStatus }),
  phoneStatus: null,
  setPhoneStatus: (phoneStatus) => set({ phoneStatus }),
  helperJob: null,
  helperUi: { busy: null, error: null, removing: null },

  pressHelper: async (kind) => {
    if (get().helperUi.busy) return
    if (kind === 'remove') {
      const asked = { models: false }
      set((s) => ({ helperUi: { ...s.helperUi, error: null, removing: asked } }))
      // The models' size beside the box, once main has measured it; the box keeps whatever was ticked meanwhile.
      let modelsBytes: number | null = null
      try {
        modelsBytes = await window.forge.helperModelsBytes()
      } catch {
        // Unknown: the box is shown without a size.
      }
      set((s) => (s.helperUi.removing ? { helperUi: { ...s.helperUi, removing: { ...s.helperUi.removing, modelsBytes } } } : {}))
      return
    }
    set((s) => ({ helperUi: { ...s.helperUi, busy: kind, error: null } }))
    let error: string | null = null
    try {
      if (kind === 'checkAgain') await window.forge.checkHelperAgain()
      else await window.forge.installHelper(kind === 'repair' ? { repair: true } : kind === 'update' ? { update: true } : {})
    } catch (err) {
      error = caughtError(err, 'helper')
    }
    set((s) => ({ helperUi: { ...s.helperUi, busy: null, error } }))
  },
  setRemoveModels: (models) =>
    set((s) => (s.helperUi.removing ? { helperUi: { ...s.helperUi, removing: { ...s.helperUi.removing, models } } } : {})),
  cancelRemove: () => set((s) => ({ helperUi: { ...s.helperUi, removing: null } })),
  confirmRemove: async () => {
    const asked = get().helperUi.removing
    if (!asked || get().helperUi.busy) return
    set((s) => ({ helperUi: { ...s.helperUi, busy: 'remove', error: null } }))
    let error: string | null = null
    try {
      // `models` exactly as the box was left: off unless it was ticked.
      await window.forge.removeHelper({ models: asked.models === true })
      // The models folder went with it: Transcribe asks again, and so does Follow the subject for the face finder.
      if (asked.models === true)
        set((s) => ({ speechModel: null, speechModels: {}, subjectModel: null, splitModel: null, personModel: null, reframe: { ...s.reframe, model: null } }))
    } catch (err) {
      error = caughtError(err, 'helper remove')
    }
    set({ helperUi: { busy: null, error, removing: error === null ? null : asked } })
  },

  speechModel: null,
  speechChoice: null,
  speechModels: {},
  speechFetch: null,
  refreshSpeechModel: async () => {
    const asked = speechChoiceSeq
    try {
      const status = await window.forge.speechModel({})
      const name = speechModelName(status.model)
      set((s) => {
        const speechModels = { ...s.speechModels, [name]: status }
        // A choice made while this was asked wins: the answer is still that model's status.
        if (asked !== speechChoiceSeq) return { speechModels }
        return { speechModels, speechChoice: name, speechModel: status }
      })
    } catch {
      // Unknown stays unknown: Transcribe stays greyed, and the press is not offered without its size.
    }
  },
  refreshSpeechModels: async () => {
    await Promise.all([
      get().refreshSpeechModel(),
      ...SPEECH_MODEL_NAMES.map(async (name) => {
        try {
          speechStatusIs(set, await window.forge.speechModel({ model: name }))
        } catch {
          // That line stays unknown: no press without main's size.
        }
      })
    ])
  },
  chooseSpeechModel: async (name) => {
    try {
      await window.forge.setSetting(SPEECH_MODEL_SETTING, name)
    } catch (err) {
      // Refused (main names what it refused): the choice stays as it was.
      get().notify(caughtError(err, 'speech model choice'))
      return
    }
    speechChoiceSeq++
    // The gate moves at once: the known status of the new choice, or none, which the panels ask after.
    set((s) => ({ speechChoice: name, speechModel: s.speechModels[name] ?? null }))
    try {
      // A status ask, never `download`: choosing never fetches (§0's click rule).
      speechStatusIs(set, await window.forge.speechModel({ model: name }))
    } catch {
      // Unknown stays unknown.
    }
  },
  getSpeechModel: async (name) => {
    // One fetch at a time (main refuses another); the row greys the other presses meanwhile.
    if (get().speechFetch) return
    const model = name ?? get().speechChoice ?? get().speechModel?.model ?? null
    if (model === null) return
    set({ speechFetch: { progress: 0, message: `Getting ${SPEECH_MODEL_LABEL}`, model } })
    // Only this fetch's updates: each names its model.
    const stop = window.forge.onSpeechModelProgress((update) => {
      if (update.model === undefined || update.model === model) set({ speechFetch: { ...update, model } })
    })
    try {
      // `download: true` only here: the press that showed the size (§16.49), for the model of its own line.
      const status = await window.forge.speechModel({ download: true, model })
      speechStatusIs(set, status)
      if (!status.present) get().notify(`${SPEECH_MODEL_LABEL[0].toUpperCase()}${SPEECH_MODEL_LABEL.slice(1)} could not be downloaded`)
    } catch (err) {
      // Its own X: nothing to tell (matched on main's words, shown only through caughtError).
      if (!/cancel/i.test(unwrapError(err))) get().notify(caughtError(err, 'speech model'))
    } finally {
      stop()
      set({ speechFetch: null })
    }
  },
  cancelSpeechModel: () => {
    if (get().speechFetch) void window.forge.cancelSpeechModel().catch(() => undefined)
  },

  subjectModel: null,
  subjectFetch: null,
  subjectAskFailed: false,
  refreshSubjectModel: async () => {
    try {
      set({ subjectModel: await window.forge.subjectModel({}), subjectAskFailed: false })
    } catch {
      // Unknown stays unknown: no press without main's size. The card says it could not check.
      set({ subjectAskFailed: true })
    }
  },
  getSubjectModel: async () => {
    // One fetch at a time; main shares a second press with the first anyway.
    if (get().subjectFetch) return
    set({ subjectFetch: { progress: 0 } })
    const stop = window.forge.onSubjectModelProgress((update) => set({ subjectFetch: update }))
    try {
      // `download: true` only here: the press that showed the size.
      const status = await window.forge.subjectModel({ download: true })
      set({ subjectModel: status })
      if (!status.present) get().notify(SUBJECT_MODEL_NOT_DOWNLOADED)
    } catch (err) {
      // Its own X: nothing to tell (matched on main's words, shown only through caughtError).
      if (!/cancel/i.test(unwrapError(err))) get().notify(caughtError(err, 'subject finder'))
    } finally {
      stop()
      set({ subjectFetch: null })
    }
  },
  cancelSubjectModel: () => {
    if (get().subjectFetch) void window.forge.cancelSubjectModel().catch(() => undefined)
  },

  splitModel: null,
  refreshSplitModel: async () => {
    try {
      set({ splitModel: await window.forge.splitModel({}) })
    } catch {
      // Unknown stays unknown: the item stays greyed, since a press without main's size may not fetch.
    }
  },

  past: [],
  future: [],

  notify: (text, tone = 'error', now) =>
    set((s) => ({
      notices: [...s.notices, { id: ++noticeId, text, tone, ...(now ? { now } : {}) }],
      // The setup card covers the toasts: its own line carries the newest failure while it is open.
      ...(s.setupOpen && tone === 'error' ? { setupNotice: text } : {})
    })),
  dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),

  /**
   * Transactions exist so a pointer drag is one undo step. begin() snapshots,
   * update() mutates freely, commit() pushes the snapshot onto the history.
   *
   * A begin() while a group is open changes nothing and says so (false): the
   * second one used to overwrite the first's snapshot, so the state at the
   * first could never be reached by undo again. Only the opener commits.
   */
  begin: () => openGroup() !== null,
  commit: () => {
    closeGroup()
    // What arrived during the gesture and waited for it (a reframe's track landing): its own undo step, after it.
    for (const run of afterCommit.splice(0)) run()
  },

  update: (recipe, settle = (_, after) => after) => {
    const before = get().project
    const made = recipe(before)
    if (made === before) return
    /*
     * Every screen card spans its recording, which carries exactly its two
     * keys, after every edit (docs/CLIPS.md §6.16, graphics/screenCard.ts
     * `realignScreenCards`): a move, a trim, a retime, a frame-rate change, a
     * delete, a split, a Drop. In the edit's own history step. The same
     * project back when no card is involved. And what the edit did to a prop
     * is done to its sound, by the same rule; one that has just landed gets
     * its level (`atTheirLevel`), and one whose voice has gone gives it back.
     * And a poster's clip that has gone takes what was made for it along.
     * The posters of a talk go with its words, and the person on them says
     * what is heard (shared/posters/talkFollow.ts).
     */
    const found = gestureFound() ?? before
    const follow = (after: Project): Project => picturesFollow(before, talkFollows(before, after, found), found)
    const settled = settle(before, follow(realignScreenCards(before, made)))
    if (settled === before) return
    const after = withSoundLevels(settlePropSounds(before, sweepPosters(before, settled)), found)
    // A card realigned (its version moved) draws its moving frames again once the edit rests.
    for (const c of after.clips) {
      if (!isScreenCard(c)) continue
      const was = before.clips.find((b) => b.id === c.id)
      if (was && was !== c && was.graphic?.version !== c.graphic?.version) rebakeWhenTrimRests(c.id, () => get().rebakeGraphic(c.id))
    }

    // Inside a transaction (an open group wins over a run) nothing is pushed: the group's commit is the step.
    if (pendingSnapshot !== null || joinsRun(get().past)) {
      set({ project: after, dirty: true })
      return
    }
    // Outside one every change is its own history entry — or the first of a run's (`inOneStep`).
    set((s) => ({
      project: after,
      past: [...s.past, before].slice(-HISTORY_LIMIT),
      future: [],
      dirty: true
    }))
    startedStep(get().past)
  },

  /*
   * Undo and redo carry the aspect with the project.
   *
   * `aspect` is a slice of its own, and every reframe decision in the renderer
   * reads `ASPECTS[aspect]` rather than `project.settings` — the trap
   * newProject and loadProject already document. Restoring the project alone
   * left a 9:16 switch undone with the settings back at 1920x1080 and the
   * picture still portrait, and the next clip cropped for the wrong shape.
   */
  /*
   * With a group open (Cmd+Z while a drag is still held): the group so far is
   * closed as its own step, the undo acts, and the group opens again from the
   * project undo restored, so the rest of the drag is ONE more step that the
   * drag's own release closes. Acting inside the group used to pop the step
   * BEFORE the drag, and the drag's commit then pushed a snapshot holding it
   * again and cleared Redo. What waits on the group's commit keeps waiting.
   */
  undo: () => {
    get().settlePosters(true)
    // While posters are printed, the press that began them is the last thing done, and it is what this takes back.
    if (get().interruptPosters() || get().interruptTalk()) return
    const held = closeGroup()
    const { past, project, future } = get()
    if (past.length > 0) {
      const snapshot = past[past.length - 1]
      // The name a save gave the project is not undone (Round 4 item 17); the very snapshot when the names agree.
      const restored = withSoundLevels(withChoiceOf(snapshot.name === project.name ? snapshot : { ...snapshot, name: project.name }, project))
      historyEpoch++
      set({
        project: restored,
        past: past.slice(0, -1),
        future: [project, ...future].slice(0, HISTORY_LIMIT),
        aspect: aspectOf(restored.settings),
        dirty: true
      })
      redrawRestoredCards(project, restored)
      // Lines that nobody sees go, or change, would be missed only when it is too late to bring them back.
      if (get().shelfTool !== 'narration' && ((project.posters?.words && project.posters.words !== restored.posters?.words) || linesLost(project, restored))) get().notify(LINES_TAKEN_BACK, 'info')
    }
    if (held) reopenGroup(held)
  },

  redo: () => {
    get().settlePosters(true)
    get().interruptPosters()
    get().interruptTalk()
    const held = closeGroup()
    const { future, project, past } = get()
    if (future.length > 0) {
      const snapshot = future[0]
      // The name a save gave the project is not undone (Round 4 item 17); the very snapshot when the names agree.
      const restored = withSoundLevels(withChoiceOf(snapshot.name === project.name ? snapshot : { ...snapshot, name: project.name }, project))
      historyEpoch++
      set({
        project: restored,
        future: future.slice(1),
        past: [...past, project].slice(-HISTORY_LIMIT),
        aspect: aspectOf(restored.settings),
        dirty: true
      })
      redrawRestoredCards(project, restored)
    }
    if (held) reopenGroup(held)
  },

  importAssets: async (paths) => {
    if (paths.length === 0) return
    const { project, notify } = get()
    // Another project opened while main reads the files: they were for the one closed, and are dropped (Round 10, 10.16).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    // A converted still is known by the file the user imported, not by its copy in the cache.
    const known = new Set(project.assets.map((a) => a.source ?? a.path))
    const fresh = paths.filter((p) => !known.has(p))
    if (fresh.length === 0) return

    // Session-only (POLISH.md Round 6 item 5): the pool's "Importing 300 files…" while main probes them.
    set((s) => ({ importing: s.importing + fresh.length }))
    try {
      const { assets, failed } = await window.forge.probe(fresh, project.settings.fps)
      if (left()) return
      // Looked at again as they land: the same files may have come in through another import meanwhile (Round 10, 10.15).
      if (assets.length > 0) get().update((p) => addDroppedMedia(p, assets, []))
      // One notice for the whole import, each name once (Round 6 item 3).
      if (failed.length) notify(importFailedText(failed.map((f) => ({ path: f.path, reason: plainError(f.error) })))!)
    } catch (err) {
      if (!left()) notify(caughtError(err))
    } finally {
      // New and Open put the count back to 0 themselves (leftWithTheProject).
      if (!left()) set((s) => ({ importing: s.importing - fresh.length }))
    }
  },

  addAssetToTimeline: (assetId, on) => {
    const { project, aspect } = get()
    const asset = project.assets.find((a) => a.id === assetId)
    if (!asset) return

    // First track of the right kind with room, rather than a hardcoded id —
    // track ids are generated now, and v1/a1 may not exist.
    const kind = asset.kind === 'audio' ? 'audio' : 'video'
    const track = project.tracks.find((t) => t.id === on) ?? buildTrack(project, kind) ?? project.tracks.find((t) => t.kind === kind)
    if (!track) return
    const trackId = track.id

    const existing = clipsOnTrack(project, trackId)
    const start = existing.length > 0 ? Math.max(...existing.map(clipEnd)) : 0

    // A Library sticker lands as the Library lands it: small, whole, a clip sticker muted (Round 10, 10.11).
    const sticker = isLibrarySticker(asset)
    const clip: Clip = {
      id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      assetId,
      trackId,
      start,
      duration: asset.durationFrames,
      inPoint: 0,
      volume: sticker && asset.matte ? 0 : 1,
      transform: sticker ? libraryTransform() : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      crop: asset.kind === 'audio' || sticker ? undefined : solveCrop(asset, aspect)
    }

    const step = {}
    inOneStep(step, () => get().update((p) => withPropSounds({ ...p, clips: [...p.clips, clip] }, [clip.id])))
    get().revealClip(clip.id)
    printPlaced(clip.id, step)
  },

  addMusicNote: null,

  addMusic: async () => {
    const paths = await window.forge.pickMedia()
    // A closed picker: nothing imported, nothing placed, the line as it was.
    if (paths.length === 0) return
    // A new choice: the earlier song's line is not about it (and stays gone if this import fails).
    set({ addMusicNote: null })
    const generation = get().projectGeneration
    await get().importAssets(paths)
    // Another project is open now, and may hold this very song: it is not placed there (Round 10, 10.16).
    if (get().projectGeneration !== generation) return
    const song = songOf(get().project, paths)
    if (!song) return
    const where = songPlacement(get().project)
    if (where !== 'place') {
      set({ addMusicNote: { reason: where, assetId: song.id } })
      return
    }
    const add = {}
    inOneStep(add, () => {
      if (!songTrack(get().project)) get().update((p) => addTrackTo(p, 'audio'))
      get().addAssetToTimeline(song.id, songTrack(get().project)?.id)
    })
    set({ addMusicNote: null })
  },

  placeAssetRange: (assetId, startMs, endMs) => {
    const asset = get().project.assets.find((a) => a.id === assetId)
    if (!asset || asset.kind === 'image') return null
    // What the placed clip will play — the whole asset from its first frame, as addAssetToTimeline places it.
    const whole = clipSourceWindow({ start: 0, inPoint: 0, duration: asset.durationFrames }, get().project.settings.fps)
    if (outsideWindow(whole, startMs, endMs)) return null
    // The asset, the clip and the cut: one action, one undo — as Clip it's collect is (`trimToRequestedRange` beside it).
    // Inside a group already open (a caller's own), it joins that one and leaves the closing to its opener.
    const opened = get().begin()
    const before = new Set(get().project.clips.map((c) => c.id))
    get().addAssetToTimeline(assetId)
    const placed = get().project.clips.find((c) => !before.has(c.id)) ?? null
    if (placed) get().update((p) => clipToRange(p, placed.id, startMs, endMs).project)
    if (opened) get().commit()
    return placed?.id ?? null
  },

  removingAsset: null,
  poolMenu: null,

  openPoolMenu: (target) => set({ poolMenu: target, removingAsset: null, folderMenu: null }),

  closePoolMenu: () => {
    if (get().poolMenu !== null || get().removingAsset !== null) set({ poolMenu: null, removingAsset: null })
  },

  removeAsset: (assetId) => {
    const { project } = get()
    if (!project.assets.some((a) => a.id === assetId)) return
    const waits = removeWaits(get())
    if (waits !== null) {
      get().notify(waits, 'info')
      return
    }
    if (assetClipCount(project, assetId) === 0) takeAssetOut(assetId)
    else set({ removingAsset: assetId })
  },

  confirmRemoveAsset: () => {
    const assetId = get().removingAsset
    set({ removingAsset: null })
    if (assetId === null) return
    // A build that started while the question was open (a keyboard shortcut can start one): it waits too.
    const waits = removeWaits(get())
    if (waits !== null) {
      get().notify(waits, 'info')
      return
    }
    takeAssetOut(assetId)
  },

  keepAsset: () => {
    if (get().removingAsset !== null) set({ removingAsset: null })
  },

  makeFolder: (name, moving = []) => {
    const made = makeProjectFolder(get().project, name)
    if (!made.ok) return made.problem
    // The folder and the files a tile's "New folder…" moves into it: one step.
    get().update(() => moveToFolder(made.project, moving, made.name))
    return null
  },

  renameFolder: (from, to) => {
    const renamed = renameProjectFolder(get().project, from, to)
    if (!renamed.ok) return renamed.problem
    get().update(() => renamed.project)
    // Folded or not follows the folder to its new name.
    set((s) => (s.foldedFolders.includes(from) ? { foldedFolders: s.foldedFolders.map((f) => (f === from ? renamed.name : f)) } : s))
    return null
  },

  moveAssetsToFolder: (assetIds, folder) => get().update((p) => moveToFolder(p, assetIds, folder)),

  removeFolder: (folder) => {
    get().update((p) => removeProjectFolder(p, folder))
    set((s) => ({ folderMenu: null, ...(s.foldedFolders.includes(folder) ? { foldedFolders: s.foldedFolders.filter((f) => f !== folder) } : {}) }))
  },

  foldedFolders: [],
  toggleFolder: (folder) =>
    set((s) => ({
      foldedFolders: s.foldedFolders.includes(folder) ? s.foldedFolders.filter((f) => f !== folder) : [...s.foldedFolders, folder]
    })),

  folderEdit: null,
  startNewFolder: (moving) => set({ folderEdit: { from: null, draft: '', ...(moving && moving.length > 0 ? { moving } : {}) }, poolMenu: null, removingAsset: null, folderMenu: null }),
  startRenameFolder: (folder) => {
    if (!folderList(get().project).includes(folder)) return
    set({ folderEdit: { from: folder, draft: folder }, poolMenu: null, removingAsset: null, folderMenu: null })
  },
  setFolderDraft: (draft) => set((s) => (s.folderEdit ? { folderEdit: { ...s.folderEdit, draft } } : s)),
  commitFolderEdit: () => {
    const edit = get().folderEdit
    if (!edit) return null
    // Nothing typed, or the name unchanged: there is nothing to make.
    if (cleanFolderName(edit.draft) === '' || (edit.from !== null && cleanFolderName(edit.draft) === edit.from)) {
      set({ folderEdit: null })
      return null
    }
    const problem = edit.from === null ? get().makeFolder(edit.draft, edit.moving) : get().renameFolder(edit.from, edit.draft)
    if (problem === null) set({ folderEdit: null })
    return problem
  },
  cancelFolderEdit: () => {
    if (get().folderEdit !== null) set({ folderEdit: null })
  },

  folderMenu: null,
  openFolderMenu: (target) => set({ folderMenu: target, poolMenu: null, removingAsset: null }),
  closeFolderMenu: () => {
    if (get().folderMenu !== null) set({ folderMenu: null })
  },

  importDropped: async (paths, step = {}) => {
    if (paths.length === 0) return
    const { notify } = get()
    // Another project opened while the drop is listed or read: it was for the one closed (Round 10, 10.16).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    try {
      const { loose, folders } = await window.forge.listDropped(paths)
      if (left()) return
      for (const folder of folders) for (const text of droppedNotices(folder)) notify(text)
      // A folder that could not be read is not made: nothing says it holds what the disk holds.
      const filled = folders.filter((f) => f.files.length > 0)
      const project = get().project
      // A converted still is known by the file the user imported, not by its copy in the cache.
      const known = new Set(project.assets.map((a) => a.source ?? a.path))
      const fresh = [...new Set([...loose, ...filled.flatMap((f) => f.files)])].filter((p) => !known.has(p))
      // The count is known only once the drop is listed (Round 6 item 5): from here until the probe ends.
      set((s) => ({ importing: s.importing + fresh.length }))
      let probed: Awaited<ReturnType<typeof window.forge.probe>>
      try {
        probed = fresh.length > 0 ? await window.forge.probe(fresh, project.settings.fps) : { assets: [], failed: [] }
      } finally {
        if (!left()) set((s) => ({ importing: s.importing - fresh.length }))
      }
      if (left()) return
      // The new files, their folders and any known loose file a dropped folder holds: one undo step.
      inOneStep(step, () => get().update((p) => addDroppedMedia(p, probed.assets, filled)))
      // One notice for the whole drop, each name once (Round 6 item 3).
      if (probed.failed.length) notify(importFailedText(probed.failed.map((f) => ({ path: f.path, reason: plainError(f.error) })))!)
    } catch (err) {
      if (!left()) notify(caughtError(err))
    }
  },

  removeClip: (clipId) => {
    // A graphic's sounds go with it, with their brought files when unused (§6.14), in the same undo step.
    get().update((p) => removeWithFollowers(p, [clipId]))
    set((s) => ({ selectedClipId: s.selectedClipId === clipId ? null : s.selectedClipId }))
  },

  moveClip: (clipId, start, trackId) => {
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      const targetTrack = trackId ?? clip.trackId
      const snapped = Math.max(0, Math.round(start))

      /*
       * A clip that already shares its frames with others is a LAYER, not a
       * link in a sequence, and must not be slid out of the pile.
       *
       * `findFreeSlot` walks forward to the end of everything it collides with,
       * which is right for a queue of shots and catastrophic for a stack. A
       * grid piece overlaps every other piece by design and they all end on the
       * same frame, so nudging one by a single frame threw it past the entire
       * assembled picture — in either direction — and left it playing alone
       * over black. The filmstrip stacks the same way and had the same hazard.
       *
       * Tested against where the clip currently IS rather than where it is
       * going, so an ordinary clip dragged into a crowd is still sequenced and
       * only a deliberate stack is exempt.
       */
      // The times of a song that is played again under the posters cross one another and are no pile; and they come with it, so there has to be room for them.
      const song = isAgain(clip) ? songOfTime(p, clip) : clip
      const times = song ? timesOf(p, song) : []
      const others = times.length > 0 ? { ...p, clips: p.clips.filter((c) => c !== song && !times.includes(c)) } : p
      const long = song === clip ? Math.max(clip.duration, ...times.map((c) => clipEnd(c) - clip.start)) : clip.duration
      const stacked = overlapsOn(others, clip.trackId, clip.start, clip.duration, clipId).length > 0
      const landing = stacked
        ? snapped
        : findFreeSlot(others, targetTrack, snapped, long, clipId)

      const moved = {
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId ? { ...c, start: landing, trackId: targetTrack } : c
        )
      }
      // A graphic's sounds shift by its own shift, in the same undo step (§6.14).
      return followGraphicMoves(p, moved, [clipId])
    })
  },

  trimClipStart: (clipId, start) => {
    const { fps } = get().project.settings
    const before = get().project
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      // A photo, or a clip that draws itself, has no footage before its first frame: its head reaches frame 0 (Round 4 item 1).
      const still = p.assets.find((a) => a.id === clip.assetId)?.kind === 'image'
      // Applied last: the head stops at the clip before it on its track (Round 4 item 4).
      const wanted = Math.max(Math.round(start), clip.start - roomAround(p, [clipId]).before)
      const trimmed = trimStart(clip, wanted, still)
      // A drag trims on every pointer move: an edge that did not move is no edit (no history entry, no version, no bake).
      if (trimmed.start === clip.start && trimmed.duration === clip.duration) return p
      return { ...p, clips: p.clips.map((c) => (c.id === clipId ? graphicTrimmed(trimmed, c, fps) : c)) }
    })
    // The frames, numbered from the clip's own first frame, start on a different beat now: baked once the edge rests.
    const after = get().project
    if (after !== before && after.clips.find((c) => c.id === clipId)?.graphic) rebakeWhenTrimRests(clipId, () => get().rebakeGraphic(clipId))
  },

  trimClipEnd: (clipId, end) => {
    const { fps } = get().project.settings
    const before = get().project
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      const asset = p.assets.find((a) => a.id === clip.assetId)
      if (!asset) return p
      // A photo, or a clip that draws itself, holds as long as anyone likes; a video or a sound stops at its footage (Round 4 item 1).
      const source = asset.kind === 'image' || asset.cutout?.film ? Number.MAX_SAFE_INTEGER : asset.durationFrames
      // Applied last: the tail stops at the clip after it on its track (Round 4 item 4).
      const wanted = Math.min(Math.round(end), clipEnd(clip) + roomAround(p, [clipId]).after)
      const trimmed = trimEnd(clip, wanted, source)
      if (trimmed.duration === clip.duration) return p
      return { ...p, clips: p.clips.map((c) => (c.id === clipId ? graphicTrimmed(trimmed, c, fps) : c)) }
    })
    const after = get().project
    if (after !== before) sayHeld(before, clipId)
    if (after !== before && after.clips.find((c) => c.id === clipId)?.graphic) rebakeWhenTrimRests(clipId, () => get().rebakeGraphic(clipId))
  },

  splitAtPlayhead: () => {
    const { playhead, selectedClipId } = get()
    get().splitAt(playhead, selectedClipId)
  },

  splitAt: (frame, onlyClipId) => {
    const { project, notify } = get()
    const under = project.clips.filter(
      (c) => frame > c.start && frame < clipEnd(c) && (!onlyClipId || c.id === onlyClipId)
    )
    /*
     * A graphic is trimmed, not split (docs/CLIPS.md §6.3): its frames start
     * at its own first frame, so the right half would draw the entrance
     * again. It is left whole among the candidates, and said.
     */
    if (under.some((c) => c.graphic)) notify('A graphic is trimmed, not split', 'info')
    const candidates = under.filter((c) => !c.graphic)
    if (candidates.length === 0) {
      if (under.length === 0) notify('Put the playhead inside a clip to split it', 'info')
      return
    }
    /** Right halves that are colour cards or titles: drawn under their own ids once the split is in. */
    const toDraw: string[] = []
    get().update((p) => {
      let clips = p.clips
      let assets = p.assets
      toDraw.length = 0
      for (const target of candidates) {
        const halves = splitClip(target, frame)
        if (!halves) continue
        const [left, right] = halves
        /*
         * A right half that draws itself gets a record of its own, in this
         * same update (a split is one undo step). Sharing the left's, the
         * picture drawn last for either half was both halves' picture, in the
         * preview and in the export: recolour one half, and the other changed.
         */
        const own = ownAssetFor(p, target)
        if (own) assets = [...assets, own]
        const half: Clip = { ...right, id: `${right.id}-${Date.now().toString(36)}`, ...(own ? { assetId: own.id } : {}) }
        if (half.solid || half.title) toDraw.push(half.id)
        clips = clips.flatMap((c) => (c.id === target.id ? [left, half] : [c]))
      }
      return { ...p, clips, assets }
    })
    // Until it lands the right half shows the left's file, the same picture; landed history-less (`landDrawing`).
    const generation = get().projectGeneration
    for (const clipId of toDraw) void drawCardSaying(clipId, generation)
  },

  setCrop: (clipId, crop) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => (c.id === clipId ? { ...c, crop } : c))
    }))
  },

  /**
   * Switching aspect re-solves every video clip's crop. This is the operation the
   * whole NLE exists to make correctable — the solve is a guess, and the user
   * fixes it by dragging.
   */
  setFrameRate: (fps) => {
    const { project, playhead, rangeIn, rangeOut, volumePart, zoom, notify } = get()
    const from = project.settings.fps
    const next = convertFrameRate(project, fps)
    if (next === project) return
    const at = (frame: number): number => convertFrame(frame, from, fps)
    get().update(() => next)
    set({
      // Everything the editor holds in frames moves with the project: the
      // playhead stays on the same moment, the marks on the same stretch.
      playhead: at(playhead),
      rangeIn: rangeIn === null ? null : at(rangeIn),
      rangeOut: rangeOut === null ? null : at(rangeOut),
      // The update above ended the part, its clip having another length: it goes with its points.
      volumePart: volumePart && {
        ...volumePart,
        from: volumePart.from === null ? null : at(volumePart.from),
        to: volumePart.to === null ? null : at(volumePart.to)
      },
      // A gap and a clipboard are in the old frames; dropped rather than
      // converted, since neither is worth a second place for this to go wrong.
      selectedGap: null,
      clipboard: null
    })
    // The same seconds per pixel, so the timeline does not jump in scale.
    get().setZoom((zoom * from) / fps)
    // Captions that animate, paper runs and the photo ring are drawn a picture
    // per frame — at the old rate until they are drawn again.
    void get().rebakeGenerated()
    if (project.clips.length > 0) {
      notify(`Now ${fps} fps. Every clip was converted — no cut moved by more than half a frame.`, 'info')
    }
  },

  setAspect: (aspect) => {
    const { width, height } = ASPECTS[aspect]
    /*
     * The lit shape pressed again is nothing: no undo step, not unsaved, and
     * no hand reframe re-solved. Both the slice AND the project's own size
     * must already match: a project whose size differs from the slice (a
     * 1280x720 one, a slice left behind) is still changed by the press.
     */
    const now = get()
    if (now.aspect === aspect && now.project.settings.width === width && now.project.settings.height === height) return
    set({ aspect })
    get().settlePosters(true)
    const placeNotes: string[] = []
    get().update((p) => get().posterRefilled(withPlacesAgain({
      ...p,
      settings: { ...p.settings, width, height },
      clips: p.clips.map((clip) => {
        const c = withItsCard(clip, dotsAgain(clip, p.settings, { width, height }))
        const asset = p.assets.find((a) => a.id === c.assetId)
        if (!asset || asset.kind === 'audio') return c
        /*
         * Generated artwork is authored AT the canvas size, so auto-reframing it
         * is always wrong.
         *
         * This used to crop text, colour cards and titles like any photograph:
         * the PNG was still the old aspect, and a crop solved against the new
         * one took a sub-rectangle of it. The words ended up cut off and shoved
         * out of frame. They get redrawn at the new size instead, below.
         */
        // Clippings belonged on this list for the same reason, and were left
        // off it: a page drawn at 1920x1080 then cropped to a 9:16
        // sub-rectangle shows one corner of itself. The comment above
        // described the bug two years before the effect existed to have it —
        // so the list is now the one every self-drawing kind joins (recipes.ts).
        if (drawsItself(c)) return { ...c, crop: undefined }
        /*
         * A followed clip keeps following (docs/CLIPS.md §4.7). Its crop is
         * compiled from the file's track at whatever shape the canvas is, so
         * `follow` survives as it is, and the stored crop becomes the followed
         * crop's size at the NEW shape — a copy, never followKeys' own object.
         * Re-solved centred instead, a 9:16 → 16:9 → 9:16 round trip wiped
         * every reframe; with no usable track, it is `solveCrop` as for any clip.
         */
        if (c.follow) return { ...c, crop: storedFollowCrop({ ...p, settings: { ...p.settings, width, height } }, c, p.settings.fps) }
        // A Library sticker or prop is placed whole: no crop means whole, not "not solved yet" (Round 10, 10.1). One cropped by hand is re-solved below.
        // So is a printed picture: a crop would cut the person it was cut out for.
        if (c.crop === undefined && (asset.cutout || isLibrarySticker(asset))) return c
        return { ...c, crop: solveCrop(asset, aspect) }
      })
    }, placeNotes)))
    for (const note of placeNotes) get().notify(note, 'info')
    void get().rebakeGenerated()
  },

  /**
   * Redraw text, colour cards, titles and clippings at the current canvas size.
   *
   * Their PNGs are canvas-sized by construction, so a change of aspect leaves
   * every one of them the wrong shape until it is drawn again.
   *
   * Clippings were missing from this list, and it cost three separate bugs
   * that looked unrelated: switching 16:9 to 9:16 showed a cropped corner of
   * the old page, each page's timing drifted between the preview and the
   * file, and the export failed outright with "no such file or directory"
   * whenever the cached frames were stale or gone. All one cause — a drawn
   * clip that is never redrawn.
   */
  rebakeGenerated: async () => {
    const { project } = get()
    const { width, height, fps } = project.settings
    const targets = project.clips.filter(drawsItself)
    if (targets.length === 0) return
    // Every landing below is history-less and only if it still applies (`landDrawing`): this project, this canvas.
    const generation = get().projectGeneration
    const at = (assetId: string, spec?: DrawnFor['spec']): DrawnFor => ({ generation, canvas: { width, height, fps }, assetId, spec })

    for (const target of targets) {
      // As it is now: an earlier card's wait may have seen it edited, and its spec is what is drawn (and must still be there to land).
      const clip = get().project.clips.find((c) => c.id === target.id)
      if (!clip) continue
      try {
        if (clip.moment) {
          // From the shots as they are NOW — their crops were just re-solved for the new shape.
          const textures = momentTextures(get().project, clip.moment, clip.start)
          const sequence = textures
            ? await bakeMomentSequence(clip.moment, clip.id, textures, width, height, clip.duration, fps)
            : null
          if (sequence) landDrawing(at(clip.assetId), (p) => withMomentFrames(p, clip.assetId, sequence, width, height))
          continue
        }

        if (clip.carousel) {
          const sequence = await bakeCarouselSequence(
            clip.carousel, clip.id, assetPathsFor(get().project, clip.carousel.assetIds),
            width, height, clip.duration, fps
          )
          if (sequence) {
            landDrawing(at(clip.assetId), (p) => ({
              ...p,
              assets: p.assets.map((a) =>
                a.id === clip.assetId
                  ? {
                      ...a,
                      path: sequence.pattern.replace('%05d', '00000'),
                      width,
                      height,
                      frames: { pattern: sequence.pattern, count: sequence.frames }
                    }
                  : a
              )
            }))
          }
          continue
        }

        if (clip.paper) {
          /*
           * Bounded by the clip, not by a fixed ceiling.
           *
           * The run cannot need more frames than the clip is long, and baking
           * to `clip.duration` is what makes the preview and the file agree
           * about when each page cuts — the preview draws `playhead - start`
           * directly, so a sequence of any other length drifts against it.
           */
          const sequence = await bakePaperSequence(
            clip.paper,
            clip.id,
            width,
            height,
            clip.duration
          )
          if (sequence) {
            landDrawing(at(clip.assetId), (p) => ({
              ...p,
              assets: p.assets.map((a) =>
                a.id === clip.assetId
                  ? {
                      ...a,
                      path: sequence.pattern.replace('%05d', '00000'),
                      width,
                      height,
                      frames: { pattern: sequence.pattern, count: sequence.frames }
                    }
                  : a
              )
            }))
          }
          continue
        }

        if (clip.graphic) {
          // §6.9's `place.auto` recompute is setAspect's (in its own update), not this arm's: setFrameRate calls
          // here too, and a rate change moves no third. §6.16's screen-card realign is every update's
          // (`realignScreenCards` in `update`): setFrameRate's own update realigned the card and its keys
          // before this runs, so this arm only draws the card again at the new rate.
          // At the new canvas, through the one bake (docs/CLIPS.md §6.4's arm).
          await get().rebakeGraphic(clip.id)
          continue
        }

        if (clip.text) {
          const drawn = { ...clip.text, version: clip.text.version + 1 }
          const path = await bakeText(drawn, clip.id, width, height)
          /*
           * An animated caption is drawn twice, and neither one is wasted.
           *
           * The still is what `path` points at, so everything that wants ONE
           * picture of this clip — a thumbnail, a project opened by an older
           * build — still finds the settled words. The sequence is what the
           * export reads. A clip whose animation was turned off has to have its
           * old frames taken away as well, or the render would keep replaying a
           * move the editor no longer shows.
           */
          const sequence = await bakeTextSequence(
            drawn,
            clip.id,
            width,
            height,
            fps,
            clip.duration
          ).catch(() => null)
          /*
           * Only when the bake actually failed.
           *
           * A superseded bake also reports nothing, and clearing on that would
           * throw away the frames of the bake that replaced it — turning a
           * harmless overlap into an empty sequence. `isBaking` is the
           * difference between "there is no animation" and "someone else is
           * drawing it right now".
           */
          if (!sequence && !isBaking(clip.id)) {
            await window.forge.clearTitleFrames(clip.id).catch(() => undefined)
          }

          // Only over the words that were drawn: typed meanwhile, the newer words stay (and the export draws them).
          landDrawing(at(clip.assetId, { clipId: clip.id, field: 'text', drawn: clip.text }), (p) => ({
            ...p,
            assets: p.assets.map((a) =>
              a.id === clip.assetId
                ? {
                    ...a,
                    path,
                    // Redrawn at the current canvas, so the recorded size has to
                    // move with it — see the note on `repoint` in drawCardNow.
                    width,
                    height,
                    frames: sequence
                      ? { pattern: sequence.pattern, count: sequence.frames }
                      : undefined
                  }
                : a
            ),
            clips: p.clips.map((c) => (c.id === clip.id ? { ...c, text: drawn } : c))
          }))
        } else if (clip.solid) {
          // Through the card's own queue (`drawCard`): one draw at a time per clip, from its spec and canvas as they are then.
          await drawCard(clip.id, generation)
        } else if (clip.title) {
          await drawCard(clip.id, generation)
        }
      } catch {
        // One card that will not redraw must not stop the rest of them.
      }
    }
  },

  rebakeFollowed: async (assetIds) => {
    const { project } = get()
    const { width, height, fps } = project.settings
    const paths = new Set(project.assets.filter((a) => assetIds.includes(a.id) && a.path).map((a) => a.path))
    if (paths.size === 0) return
    const reads = (plan: TexturePlan | null | undefined): boolean => !!plan?.footage && paths.has(plan.footage.path)
    for (const clip of project.clips) {
      if (clip.graphic) {
        /*
         * A graphic whose onset target sits on a re-followed clip (docs/CLIPS.md
         * §6.4, `rebakeFollowed`'s arm): the clip `spec.subject` names, or
         * the caption track's clip under the graphic's first frame, the one
         * graphics/targets.ts reads. A callout's target moves when Follow
         * re-solves the crop beneath it.
         */
        // `subject: null` is §6.9's "not taken": no target to move, so nothing beneath to re-follow.
        const subject = clip.graphic.subject
        const under =
          subject === null ? null : subject ? (project.clips.find((c) => c.id === subject.clipId) ?? null) : captionSourceClip(project, clip.start)
        /*
         * §6.9's `place.auto` recompute on a reframe: the free third over a re-followed footage clip (footageOf,
         * the sounds' reading) is read again, history-neutral as the moments' repoint below; a dragged box is kept.
         */
        const footage = footageOf(project, clip, clip.graphic)
        const footageClip = footage === null ? undefined : project.clips.find((c) => c.id === footage)
        const moved = footageClip !== undefined && assetIds.includes(footageClip.assetId) && placeAgainQuietly(get, set, clip.id)
        if ((under && assetIds.includes(under.assetId)) || moved) await get().rebakeGraphic(clip.id)
        continue
      }
      if (!clip.moment) continue
      try {
        // From the shots as they are NOW: the followed crop just changed.
        const textures = momentTextures(get().project, clip.moment, clip.start)
        if (!textures || !(reads(textures.from) || reads(textures.to))) continue
        const sequence = await bakeMomentSequence(clip.moment, clip.id, textures, width, height, clip.duration, fps)
        if (!sequence) continue
        /*
         * History-neutral: the same clip's frames, drawn again under the crop
         * the edit that asked already put on the history. As an entry of its
         * own, the first Cmd+Z after Follow took back an invisible repoint, and
         * undoing it left a followed clip's moment on the centred pull's frames.
         */
        set((s) => {
          const next = withMomentFrames(s.project, clip.assetId, sequence, width, height)
          return next === s.project ? {} : { project: next, dirty: true }
        })
      } catch {
        // One moment that will not redraw must not stop the rest.
      }
    }
  },

  audition: null,
  setAudition: (audition) =>
    set({ audition: audition ? { ...audition, inMs: 0, outMs: 0 } : null }),

  setAuditionRange: (inMs, outMs) =>
    set((s) => (s.audition ? { audition: { ...s.audition, inMs, outMs } } : {})),

  addAuditionToTimeline: async () => {
    const { audition, project, playhead, notify } = get()
    if (!audition) return

    try {
      const existing = project.assets.find((a) => samePath(a.path, audition.path))
      let asset = existing
      if (!asset) {
        const { assets, failed } = await window.forge.probe([audition.path], project.settings.fps)
        if (failed.length > 0 || assets.length === 0) {
          notify(failed[0] ? `${audition.name}: ${plainError(failed[0].error)}` : `Could not read ${audition.name}`)
          return
        }
        asset = assets[0]
        get().update((p) => ({ ...p, assets: [...p.assets, asset!] }))
      }

      const fps = get().project.settings.fps
      const toFrames = (ms: number): number => Math.round((ms / 1000) * fps)
      const inPoint = Math.max(0, toFrames(audition.inMs))
      const outPoint =
        audition.outMs > audition.inMs ? toFrames(audition.outMs) : asset.durationFrames
      const duration = Math.max(1, Math.min(outPoint - inPoint, asset.durationFrames - inPoint))

      const track =
        get().project.tracks.find((t) => t.kind === 'audio' && !t.locked && !isPropSoundLane(t)) ??
        get().project.tracks.find((t) => t.kind === 'audio')
      if (!track) {
        notify('There is no audio track to place this on', 'info')
        return
      }

      const clipId = `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      get().update((p) => {
        /*
         * Land where the playhead is, and layer if that spot is taken.
         *
         * Placing a sound is almost always "here", not "at the end" — and two
         * pieces of music at once is a mix rather than a queue, which is what
         * the sketch meant by adding music on top of each other.
         */
        const slot = stackOverlay(p, track.id, playhead, duration)
        return {
          ...slot.project,
          clips: [
            ...slot.project.clips,
            {
              id: clipId,
              assetId: asset!.id,
              trackId: slot.trackId,
              start: slot.start,
              duration,
              inPoint,
              volume: 1,
              transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
              color: { brightness: 0, contrast: 1, saturation: 1 }
            }
          ]
        }
      })
      get().revealClip(clipId)
    } catch (err) {
      notify(caughtError(err))
    }
  },

  reelBuilding: false,
  reelMaker: null,
  reelMotion: DEFAULT_MOTION_AMOUNT,
  setReelMotion: (reelMotion) => set({ reelMotion: Math.max(0, Math.min(0.4, reelMotion)) }),
  reelTransitions: DEFAULT_REEL_TRANSITION_RATE,
  setReelTransitions: (reelTransitions) =>
    set({ reelTransitions: Math.max(0, Math.min(1, reelTransitions)) }),
  reelLyrics: false,
  setReelLyrics: (reelLyrics) => set({ reelLyrics }),
  reelParallax: false,
  setReelParallax: (reelParallax) => set({ reelParallax }),
  reelStage: null,
  reelProgress: null,
  reelCancelled: false,
  videoCuts: {},
  reelTold: null,
  pressReelFile: (assetId) => chooseForReel((p) => withPressed(p, assetId)),
  takeReelFilesOut: () => chooseForReel(withNoneIn),
  putReelFilesIn: () => chooseForReel(withAllIn),
  setReelPace: (pace) => chooseForReel((p) => withReelChoice(p, 'pace', pace)),
  setReelWhole: (whole) => chooseForReel((p) => withReelChoice(p, 'whole', whole ? true : undefined)),
  muteUnderReel: () => get().update(withUnderMuted),

  cancelReel: () => {
    set({ reelCancelled: true })
    // The reading of the beats and the split end here at once; main finishes that step unheard (no channel stops it).
    reelStop?.abort()
    // Stop the bake this build started (the loop checks the flag after it), never one that was already running.
    for (const assetId of reelBakes) get().cancelBake(assetId)
    // And the song's words, if that is what it waits for: the existing cancel, under the build's own key.
    if (reelLyricsKey !== null) get().cancelTranscribe(reelLyricsKey)
    if (reelLook !== null) stopLook(reelLook)
  },

  clearReel: () => get().update((p) => clearGenerated(p, REEL_RULE)),

  /* ------------------------------------------------------------ director */

  directBrief: DIRECT_BRIEF_DEFAULT,
  setDirectBrief: (patch) => set((s) => ({ directBrief: { ...s.directBrief, ...patch } })),
  slotNotes: {},
  setSlotNote: (assetId, note) => set((s) => ({ slotNotes: { ...s.slotNotes, [assetId]: note } })),
  setAssetLeftOut: (assetId, leftOut) => {
    const asset = get().project.assets.find((a) => a.id === assetId)
    // Already as asked: no undo step for nothing.
    if (!asset || (asset.leaveOut === true) === leftOut) return
    get().update((p) => ({
      ...p,
      assets: p.assets.map((a) => {
        if (a.id !== assetId) return a
        if (leftOut) return { ...a, leaveOut: true as const }
        const { leaveOut: _in, ...rest } = a
        return rest
      })
    }))
  },
  directRecipe: 'auto',
  setDirectRecipe: (recipe) => set({ directRecipe: recipe }),
  directing: false,
  directStage: null,
  lastDirection: null,
  directorStatus: null,
  directorConfig: null,

  refreshDirector: async () => {
    // A press of another choice asks again while the first ask is still out: only the last one's answer is about the servers as they are now.
    const ask = ++directorAsks
    try {
      // The status first, the settings second (fine-tuning Round 7, item 4): a status may save a server's one
      // model (main/director.ts adoptOnlyModel), and the line then names the model it saved.
      const directorStatus = await window.forge.directorStatus()
      const directorConfig = await window.forge.directorSettings()
      if (ask !== directorAsks) return
      set({ directorStatus, directorConfig })
    } catch (err) {
      // The panel keeps saying it is looking; there is nothing to show yet.
      console.warn('director status', err)
    }
  },

  readDirectorConfig: async () => {
    try {
      set({ directorConfig: await window.forge.directorSettings() })
    } catch (err) {
      console.warn('director settings', err)
    }
  },

  setDirectorProvider: async (patch) => {
    try {
      const directorConfig = await window.forge.setDirectorSettings(patch)
      // LM Studio or Hosted pressed: what the other server answered (its models, its reason) is not this one's.
      set(patch.side ? { directorConfig, directorStatus: null } : { directorConfig })
      await get().refreshDirector()
    } catch (err) {
      get().notify(caughtError(err))
    }
  },

  fillAssetPath: (assetId, patch) => {
    const has = (p: Project): boolean => p.assets.some((a) => a.id === assetId)
    const fill = (p: Project): Project => ({ ...p, assets: p.assets.map((a) => (a.id === assetId ? { ...a, ...patch } : a)) })
    if (!has(get().project)) return
    set((s) => ({ project: fill(s.project), dirty: true }))
    // Written into a live run's step too, as `landDrawing` writes (an undo of the run keeps it).
    landInRunStep(has, fill)
  },

  clearDirectorOutput: () => {
    const { catalog, root } = useCatalog.getState()
    // One update: Direct's Clear (its graphics, their sounds and files, its proposals among it), then the
    // sounds of another rule's graphics it left out of place put back (graphics/apply.ts resoundAfterClear).
    get().update((p) => resoundAfterClear(p, clearDirector(p), soundPackFor(catalog, root)).project)
    set({ lastDirection: null })
  },

  seeSlots: async (slots, brief, signal, other) => {
    const notes: string[] = []
    const remember = (assetId: string, key: string, patch: Parameters<typeof withVision>[3]): void =>
      // A cache, not an edit: no undo step, but the project is changed and saves with it.
      // Not for a file removed from the project while it was looked at (Remove from project).
      set((s) => (s.project.assets.some((a) => a.id === assetId) ? { project: withVision(s.project, assetId, key, patch), dirty: true } : s))

    const stills = slots
      .filter((s) => s.kind === 'image')
      .map((slot) => ({ slot, path: get().project.assets.find((a) => a.id === slot.assetId)?.path ?? '' }))
      .filter((x) => x.path)
    if (stills.length === 0) return notes
    // Each wait ends at once on a Stop (WaitStopped), and its late answer is dropped (fine-tuning Round 7, item 11).
    const keys = await untilStopped(window.forge.fileKeys(stills.map((x) => x.path)), signal)

    const toMeasure = other ? [] : stills.filter((x) => needsMeasure(get().project.vision?.[x.slot.assetId], keys[x.path] ?? null))
    if (toMeasure.length > 0) {
      set({ directStage: 'measuring the pictures' })
      const out = await untilStopped(window.forge.measurePhotos(toMeasure.map((x) => x.path)), signal)
      if (out.unavailable) notes.push(`the pictures were not measured — ${plainError(out.unavailable)}`)
      for (const m of out.measures) {
        const x = toMeasure.find((t) => t.path === m.path)
        const key = out.keys[m.path]
        if (!x || !key || m.error || typeof m.sharpness !== 'number') continue
        remember(x.slot.assetId, key, { measure: m as Measure })
      }
    }

    const unseen = (x: (typeof stills)[number]): boolean => needsLook(get().project.vision?.[x.slot.assetId], keys[x.path] ?? null, other?.model)
    const untold = ({ slot, path }: (typeof stills)[number]): boolean => {
      const had = other?.told.get(slot.assetId)
      return other !== undefined && Boolean(keys[path]) && !(had && had.key === keys[path] && (other.model === '' || had.model === other.model))
    }
    const toLook = stills.filter((x) => unseen(x) || untold(x))
    const { system, user } = lookPrompt(brief)
    /** Of how many photos it told nothing that can be read, while it told of none. An AI that answers that ask in prose, or not at all, is not asked it for each photo there is: the looks alone will do. */
    let untellable = 0
    for (let i = 0; i < toLook.length; i++) {
      if (signal?.aborted) throw new WaitStopped()
      const x = toLook[i]
      if (other) other.looking(i + 1, toLook.length)
      else set({ directStage: `looking at picture ${i + 1} of ${toLook.length}` })
      try {
        if (unseen(x)) {
          const asked = await askStructured(stoppableComplete(signal), {
            system,
            user,
            schema: lookSchema(),
            images: [x.path],
            maxTokens: LOOK_MAX_TOKENS
          })
          if (signal?.aborted) throw new WaitStopped()
          const look = 'error' in asked.parsed ? null : readLook(asked.parsed.value)
          if (!look) {
            notes.push(`${x.slot.label}: the model's description could not be read`)
            continue
          }
          remember(x.slot.assetId, keys[x.path]!, { look: { ...look, key: keys[x.path]!, model: asked.result.model, at: new Date().toISOString() } })
        }
        if (other && untellable < UNREAD_AT_FIRST && untold(x)) {
          try {
            const { result, parsed } = await askStructured(stoppableComplete(signal), tellAsk(x.path))
            if (signal?.aborted) throw new WaitStopped()
            const words = 'value' in parsed ? readTold(parsed.value) : null
            untellable = words ? -Infinity : untellable + 1
            other.told.set(x.slot.assetId, { key: keys[x.path]!, model: result.model, words: words ?? '' })
          } catch (err) {
            const raw = unwrapError(err)
            if (signal?.aborted || raw === PICTURE_NOT_OPENED) throw err
            // A server that is gone is found out at the next look.
            untellable = Infinity
          }
        }
      } catch (err) {
        // A Stop is not a failure: no note and nothing logged; Direct says it stopped.
        if (signal?.aborted) throw err instanceof WaitStopped ? err : new WaitStopped()
        const raw = unwrapError(err)
        if (raw === PICTURE_NOT_OPENED) {
          notes.push(`${x.slot.label}: this photo could not be opened`)
          continue
        }
        /*
         * No model, or one that cannot see: stop, rather than failing once
         * per photo. The Director still runs — on the measurements and the
         * names, as it did before it had eyes.
         */
        other?.failed(err)
        notes.push(`the pictures were not looked at — ${caughtError(err)}`)
        break
      }
    }
    return notes
  },

  direct: async () => {
    // One build at a time (Round 7, item 2): another maker's result would be wiped or slid past.
    const waits = buildRunning(get(), 'director')
    if (waits !== null) {
      get().notify(buildWaitsLine(waits), 'info')
      return
    }
    // The line saying who answers is asked again at the press, unawaited (fine-tuning Round 7, item 4):
    // main's complete() asks the status itself, so the run never waits for this.
    void get().refreshDirector()
    const { notify, directBrief, slotNotes, directRecipe } = get()
    const product = directBrief.product.trim()
    if (!product) {
      notify('Name the product first — everything else can stay blank', 'info')
      return
    }

    const startProject = get().project
    const fps = startProject.settings.fps
    // Never the lane the last ad's backdrops sat on: that goes with the ad (clearDirector).
    const videoTrack = buildTrack(startProject, 'video')
    if (!videoTrack) {
      notify('There is no video track to build onto', 'info')
      return
    }

    /*
     * Work from a copy with the previous run cleared, so the music window is
     * the clip the user placed and not the one the last run trimmed — without
     * this the ad could only ever get shorter.
     */
    const cleared = clearDirector(songsWhole(startProject))
    const slots = buildSlots(cleared, slotNotes)
    if (slots.length === 0) {
      // Pictures there, every one left out (R2 item 3): say so, rather than ask for an import the pool already has.
      notify(poolOf(cleared).length > 0 ? ALL_LEFT_OUT : 'Import a picture or a clip first', 'info')
      return
    }

    // What the music is and how long the ad is — shared/director/run.ts, so
    // the Director eval builds exactly the same menu from exactly the same rules.
    const music = musicFor(cleared)
    const musicClip = music?.clip
    const pinned = directRecipe === 'auto' ? null : recipeById(directRecipe)
    const seconds = adSeconds(directBrief, music, expectedRecipe(directBrief, pinned))
    const offsetFrames = musicClip?.start ?? 0

    // The ad is footage, so it wants the bottom layer — and the user's own
    // clips must not be built over.
    const blocking = occupiedBy(cleared, videoTrack.id, offsetFrames, offsetFrames + secondsToFrames(seconds, fps))
    if (blocking.length > 0) {
      notify(adInTheWayLine(videoTrack.name, blocking.length), 'info')
      return
    }

    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    /*
     * This run's own Stop (fine-tuning Round 7, item 11). Every wait below ends at once when it aborts
     * (untilStopped, stoppableComplete), and the last check sits right before the ad is placed: stopped
     * before that, NOTHING is placed (no undo step; the earlier ad and lastDirection untouched).
     */
    const stop = new AbortController()
    directStop = stop
    const { signal } = stop
    let placed = false
    set({ directing: true, directStage: musicClip ? 'reading the music' : 'laying out the beats' })
    try {
      // Only the part of the song the clip actually keeps, as the reel does. No beats is not no ad (docs/BETA.md R1):
      // a failed ask, or an answer with no beats, cuts at the recipe's tempo and says so — never the error's text.
      // Which note is by the AI helper's state, as the reel's line: "install it" only when it is not installed.
      const beats = await untilStopped(
        beatsFor(music, (path, range) => window.forge.analyseBeats(path, range), {
          helperAbsent: get().helperStatus?.state === 'absent'
        }),
        signal
      )
      if (left()) return
      const analysis = beats.analysis
      const brief = briefFor(directBrief, seconds)
      const notes: string[] = beats.note ? [beats.note] : []

      /*
       * The eyes (docs/PLAN.md §4): measure the stills, show each to the
       * model, and gate — near-copies left out, a soft, dark or blown photo
       * flagged so it is never the product shot. Cached on the project by
       * file, so this costs time once per photo, not once per run.
       */
      const seen = await get().seeSlots(slots, brief, signal)
      if (left()) return
      notes.push(...seen)
      const { looks, measures } = eyesOf(get().project, slots)
      const gated = gate(slots, looks, measures, { wantsPeople: false })
      notes.push(...gated.leftOut.map((l) => gateNote(l, slots)), ...gated.loosened)

      /*
       * The spine@2 menu (docs/PLAN.md §5.2): the recipes on offer — all of
       * them, or the one the user pinned — and the music in a sentence. The
       * model chooses; the rhythm engine times every frame (shared/director/run.ts,
       * the same code the Director eval runs).
       */
      const catalogue = useCatalog.getState().transitions
      const grids = gridsFor(cleared, music, analysis, seconds)
      const menu = menu2For(cleared, gated, grids, brief, { pinned })

      /* Ask — once with thinking off, and once more with it on if prose came back. */
      set({ directStage: 'asking the model' })
      const { system, user } = spine2Prompt(brief, menu)
      let answer: Parameters<typeof settle2>[0]
      let model = BASELINE_MODEL
      let runtime = 'baseline'
      try {
        // Thinking off, then once more with it on if prose came back — the
        // Ollama bug askStructured (shared/director/ask.ts) explains — or
        // with more room if the answer was cut off.
        const asked = await askStructured(
          stoppableComplete(signal),
          { system, user, schema: spine2Schema(menu), maxTokens: maxTokensFor2(menu) },
          (why) => set({ directStage: why === 'no-room' ? DIRECT_STAGE_MORE_ROOM : 'asking again, thinking on' })
        )
        const { result } = asked
        notes.push(...asked.notes)
        model = result.model
        runtime = result.provider
        answer = answerOf(asked)
      } catch (err) {
        // A Stop is not the model's failure: nothing logged, nothing placed (the outer catch).
        if (signal.aborted) throw err
        answer = { error: caughtError(err) }
      }
      if (left()) return
      if (signal.aborted) throw new WaitStopped()

      /* Validated and timed — or, when the plan cannot be used, the standard cut. Never nothing. */
      const current = get().project
      const parallaxAssets = new Set(
        Object.entries(current.parallax ?? {})
          .filter(([, bake]) => bake.separated)
          .map(([id]) => id)
      )
      const settled = settle2(answer, menu, brief, grids, {
        measures,
        subjects: parallaxAssets,
        installed: new Set(catalogue.map((c) => c.family))
      })
      const { composed, baseline } = settled
      if (baseline) {
        notes.unshift(modelPlanUnusedNote(plainError(settled.rejected)))
        model = BASELINE_MODEL
        runtime = 'baseline'
      }
      notes.push(...settled.problems.map((p) => noteFor(p, slots)))
      set({ directStage: `laying out the ${composed.recipe.name}` })

      // The recipe's grade, when the look library has it installed. A library that
      // will not list is "not installed" — the ad lands ungraded, with a note (apply2).
      let look: { file: string; name: string } | null = null
      if (composed.recipe.look !== 'none') {
        try {
          look = (await untilStopped(window.forge.builtInLooks(), signal)).find((l) => l.id === composed.recipe.look) ?? null
        } catch (err) {
          if (signal.aborted) throw err
          console.warn('The looks could not be listed', err)
        }
        if (left()) return
      }

      // The last check: past here the ad is placed, as one undo step.
      if (signal.aborted) throw new WaitStopped()

      /* Apply, as ONE update: the whole plan is one undo. */
      set({ directStage: 'placing the shots' })
      const pack = soundPackFor(useCatalog.getState().catalog, useCatalog.getState().root)
      const applied = applyRecipe(get().project, composed, menu, {
        fps,
        videoTrackId: videoTrack.id,
        brief,
        model,
        catalogue,
        ...(musicClip ? { musicClipId: musicClip.id } : {}),
        parallaxAssets,
        lookFile: look,
        // The library's sounds the Director may fire (soundRoles.ts); none installed, and the ad says so.
        sounds: pack
      })
      notes.push(...applied.problems.map((p) => noteFor(p, slots)))
      // Direct again cleared the last run's graphics with its spine: the sounds of the graphics left on a footage
      // clip go back under the cap, in the same update (resoundAfterClear, as Direct's Clear does).
      get().update((p) => resoundAfterClear(p, applied.project, pack).project)
      placed = true
      const spineProject = get().project
      const spineStep = get().past
      const heroSlot = menu.slots.find((s) => s.id === composed.plan.hero)
      set((s) => ({
        decisions: [...s.decisions, decisionFor2(composed, { id: model, runtime })],
        lastDirection: {
          model,
          // Every picture by its name, never its code (fine-tuning Round 7, item 15), the model's reasoning and the standard cut's.
          reasoning: namedSlots(composed.plan.reasoning, slots),
          // A copy: the graphics pass below adds to `notes`, and lastDirection is replaced then, never written in place.
          problems: [...notes],
          baseline,
          recipe: { id: composed.recipe.id, name: composed.recipe.name, intent: composed.recipe.intent },
          ...(heroSlot ? { hero: heroSlot.label } : {})
        }
      }))

      /*
       * The drawn pictures, in the background and history-less: the headline
       * cards, the black and the end card's colour card, and the look layer's
       * own picture — the transparent square every adjustment layer carries,
       * as addAdjustmentLayer draws it. The preview draws type live but shows
       * a colour card from this picture; the export redraws every generated
       * card (exportBake.ts), so a missed write cannot put a wrong frame in
       * the file — and an undo step per
       * landing PNG would mean pressing Undo once per card before the plan
       * itself went.
       */
      const { width, height } = applied.project.settings
      for (const clipId of applied.cardClipIds) {
        const card = applied.project.clips.find((c) => c.id === clipId)
        if (!card?.text) continue
        bakeText(card.text, clipId, width, height)
          .then((path) => {
            if (!left()) get().fillAssetPath(card.assetId, { path })
          })
          .catch((err) => console.warn('A headline card did not bake', err))
      }
      for (const clipId of applied.solidClipIds) {
        const clip = applied.project.clips.find((c) => c.id === clipId)
        if (!clip) continue
        const picture = clip.solid
          ? { color: clip.solid.color, opacity: clip.solid.opacity, width, height }
          : { color: '#000000', opacity: 0, width: 16, height: 16 }
        Promise.resolve()
          .then(() => window.forge.renderSolid({ ...picture, clipId }))
          .then((path) => {
            if (!left()) get().fillAssetPath(clip.assetId, { path, width: picture.width, height: picture.height })
          })
          .catch((err) => console.warn('A colour card did not draw', err))
      }
      /*
       * The moments' frames, one bake after another: they share the one WebGL
       * renderer, and the preview draws each live from the same textures in
       * the meantime (momentCanvas.ts). The export redraws them at its own
       * shape (exportBake.ts), so a bake that has not landed cannot cost a frame.
       */
      void (async () => {
        for (const clipId of applied.momentClipIds) {
          const clip = applied.project.clips.find((c) => c.id === clipId)
          if (!clip?.moment) continue
          const textures = momentTextures(applied.project, clip.moment, clip.start)
          if (!textures) continue
          try {
            const baked = await bakeMomentSequence(clip.moment, clipId, textures, width, height, clip.duration, fps)
            if (baked && !left()) {
              get().fillAssetPath(clip.assetId, {
                path: baked.pattern.replace('%05d', '00000'),
                width,
                height,
                frames: { pattern: baked.pattern, count: baked.frames }
              })
            }
          } catch (err) {
            console.warn('A moment did not bake', err)
          }
        }
      })()

      /*
       * The graphics pass (docs/CLIPS.md §6.6, "Where it runs"), after the
       * spine, the look and the bakes: every shot on the video track whose
       * asset has a transcript and whose span holds speech, through the pure functions Find uses, under
       * GRAPHIC_RULE, so Direct again and Direct's Clear take them. It lands
       * on the project as it is then (an edit made while the model was asked
       * is never overwritten), in the spine's own undo step when no step was
       * taken since (else a step of its own). A failure of the pass
       * never fails Direct: the spine stands, and the note says why.
       */
      const shots = spineProject.clips.filter((c) => c.trackId === videoTrack.id && holdsSpeech(spineProject, c))
      if (shots.length > 0) {
        try {
          set({ directStage: 'finding graphics' })
          const run = await askGraphicsPass(spineProject, shots, undefined, { signal })
          if (left()) return
          const current = get().project
          const covered = shots.map((c) => c.id)
          const landed = applyGraphics(current, run.pair.kept, covered, GRAPHIC_RULE, { fps: current.settings.fps, sounds: pack })
          if (landed.project !== current) {
            // No undo step since the spine's (a bake landing is history-less): the graphics join the spine's step.
            if (get().past === spineStep) set({ project: landed.project, dirty: true })
            else get().update(() => landed.project)
          }
          const drops = [...run.pair.settled.drops, ...graphicDropsOf(current, run.pair.kept, covered, landed.problems)]
          const record = decisionForGraphics({ ...run.pair.settled, drops }, run.model)
          set((s) => ({ decisions: [...s.decisions, record] }))
          notes.push(...run.notes, ...run.pair.settled.dropped.map(describeProblem), ...landed.problems.map(describeProblem))
          for (const id of landed.clipIds) void get().rebakeGraphic(id)
        } catch (err) {
          // Stopped: the ad stays as placed, the graphics are skipped, and nothing is logged (item 11).
          notes.push(signal.aborted ? DIRECT_GRAPHICS_STOPPED : graphicsSkippedNote(caughtError(err)))
        }
        set((s) => (s.lastDirection ? { lastDirection: { ...s.lastDirection, problems: [...notes] } } : {}))
      }

      notify(
        directResultLine({
          head: baseline ? `Standard cut, ${composed.recipe.name}` : `${composed.recipe.name}, directed by ${model}`,
          shots: applied.clipIds.length,
          cards: applied.cardClipIds.length,
          notes: notes.length,
          // The ad's real length against the Length typed (item 19): the layout's end includes the end card.
          asked: directBrief.seconds,
          real: (composed.layout.endFrame - offsetFrames) / fps,
          songSeconds: music ? music.windowMs / 1000 : null,
          // Up to one beat short is the Length kept: the ad ends on the last beat before it (rhythm.ts).
          beatSeconds: beatSecondsAtEnd(grids(composed.recipe), composed.layout.endFrame)
        }),
        'info'
      )
    } catch (err) {
      // A Stop is not a failure: the finally says it once.
      if (!signal.aborted) notify(caughtError(err))
    } finally {
      // Only while it is still this run's own: a Direct pressed right after a Stop keeps its stop and its "directing".
      if (directStop === stop) {
        directStop = null
        set({ directing: false, directStage: null })
      }
      if (signal.aborted && !placed && !left()) notify(REEL_STOPPED, 'info')
    }
  },

  stopDirect: () => {
    directStop?.abort()
  },

  buildReel: async () => {
    const { project: open, notify, reelMotion, reelTransitions, reelLyrics } = get()
    // One build at a time (Round 7, item 2).
    const waits = buildRunning(get(), 'beat-sync')
    if (waits !== null) {
      notify(buildWaitsLine(waits), 'info')
      return
    }

    // A song that posters have ended is cut to where it went before them, as the Director does.
    const project = songsWhole(open)
    const musicClip = songClip(project)
    if (!musicClip) {
      notify(songMuted(project) ? SONG_MUTED : 'Add a music track first — the reel is built from its beats', 'info')
      return
    }

    const { all, on: files } = reelFiles(project)
    if (files.length === 0) {
      notify(all.length === 0 ? 'Import some photos or videos first' : 'Nothing is in your reel', 'info')
      return
    }
    // With a video in it every cut is planned from the song's hits (beatCuts.ts); a reel of photos goes its own road (cutPlan.ts).
    const withVideo = files.some((file) => file.kind === 'video')
    const images = withVideo ? [] : files
    const reelParallax = get().reelParallax && !withVideo

    const videoTrack = buildTrack(project, 'video')
    if (!videoTrack) {
      notify('There is no video track to build onto', 'info')
      return
    }

    const musicAsset = project.assets.find((a) => a.id === musicClip.assetId)!
    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    set({ reelBuilding: true, reelMaker: 'Beat sync', reelCancelled: false, reelStage: null, reelProgress: null })
    // This build's own stop: cancelReel ends its waits through it (untilStopped).
    const stop = new AbortController()
    reelStop = stop
    // Whether anything was written: a Stop that wrote nothing says so once, from `finally` (Round 7, item 7).
    let placed = false
    try {
      const fps = project.settings.fps

      /*
       * Analyse only the part of the song the clip actually keeps.
       *
       * Analysing the whole file laid a four-minute reel out of a thirty-second
       * selection — the photos were spread across audio the render would never
       * reach. The timeline already says which part is wanted; this just asks
       * the right question.
       */
      const { startMs, endMs, speed } = playedOf(musicClip, fps)
      const read = await untilStopped(readBeats(musicAsset.path, { startMs, endMs }), stop.signal)
      if (get().reelCancelled || left()) return
      if (!read) {
        notify(reelBeatsLine(get().helperStatus))
        return
      }
      const analysis = atSpeed(read, speed)

      if (withVideo) {
        // The song first: it takes seconds, and without it there is nothing to look through the videos for.
        const { pace = 'normal', whole = false } = project.beatReel ?? {}
        const o = { fps, pace }
        const unread = new Set<string>()
        // One that is taken out of the project meanwhile is not in it.
        const still = (some: readonly MediaAsset[]): MediaAsset[] => some.filter((file) => get().project.assets.some((asset) => asset.id === file.id))
        const cut = (some: readonly MediaAsset[]): Pick<BuiltReel, 'plan' | 'filled'> => {
          const items = reelItems(some, get().videoCuts, fps)
          const plan = planPieces(read, { ...o, frames: musicClip.duration, speed, longest: longestPiece(items, o) })
          return { plan, filled: fillPieces(items, plan, o) }
        }
        const room = (): MediaAsset[] => withRoom(still(files), get().videoCuts, musicClip.duration, o)
        // Of more videos than the song has room for, no more than that. One that is all cuts turns out to be too short: another takes its place, and is looked through too.
        let some = room()
        for (let ahead = some; ahead.length > 0; ahead = toLookThrough(some, get().videoCuts).filter((file) => !unread.has(file.id))) {
          for (const id of await lookThrough(ahead, fps, stop.signal, left)) unread.add(id)
          if (get().reelCancelled || left()) return
          some = room()
        }
        let made = cut(some)
        // They had less to show than it seemed, and there are others.
        if (some.length < files.length && (made.filled.again > 0 || made.filled.moments.length === 0)) {
          for (const id of await lookThrough(files, fps, stop.signal, left)) unread.add(id)
          if (get().reelCancelled || left()) return
          made = cut(still(files))
        }
        const song = songStill(musicClip, fps)
        if (!song) {
          notify(REEL_SONG_CHANGED, 'info')
          return
        }
        const now = clearGenerated(songsWhole(get().project), REEL_RULE)
        const there = still(files)
        if (made.filled.moments.length === 0) {
          notify(linesBefore({ on: there }, { known: get().videoCuts, fps, pace, song: null })[0] ?? 'Nothing is in your reel', 'info')
          return
        }
        // All the files are counted, those too that were not looked through.
        const filled = { ...made.filled, tooShort: tooShortFor(reelItems(there, get().videoCuts, fps), o).files }
        const built: BuiltReel = { plan: made.plan, filled, files: there, pace, unread: unread.size }
        const lane = freeVideoLane(now, song.start, clipEnd(song), videoTrack)
        if (!lane) {
          notify(REEL_NO_LANE)
          return
        }
        const { clips, tiers } = videoReelClips(lane.project, filled.moments, lane.track.id, { offset: song.start, whole, motionAmount: reelMotion, transitionRate: reelTransitions })
        get().update(() => withReelTransitions({ ...lane.project, clips: [...lane.project.clips, ...clips] }, clips, tiers))
        placed = true
        set({ reelTold: { clip: clips[0].id, lines: linesAfter(built) } })
        const where = lane.track.id === videoTrack.id ? '' : ` on ${lane.track.name}`
        const transitions = tiers.filter((tier) => tier !== null).length
        notify(reelNotice(built, { where, seconds: framesToSeconds(musicClip.duration, fps), transitions, bpm: analysis.bpm }), 'info')
        return
      }

      /*
       * The vocal, when the user asked for it.
       *
       * Three steps and each one is worth doing separately. The song is split
       * so speech recognition hears words rather than a mix; the words come
       * back with their own timings; the openings become accents weighted by
       * how hard they land. Then they go to the planner as a third source
       * beside the grid and the structure — not instead of them.
       *
       * Failure here is not failure of the reel. A track with no words in it,
       * a model that is not installed, a transcription that comes back empty:
       * all of those mean the reel is built on beats alone, which is what it
       * did before any of this existed.
       */
      let lyrics: { ms: number; punch: number; text: string }[] = []
      if (reelLyrics) {
        try {
          let voice = vocalsOf(project, musicAsset)?.path
          if (voice === undefined) {
            set({ reelStage: 'splitting the song' })
            voice = (await untilStopped(window.forge.splitStems(musicAsset.path), stop.signal)).voice
            if (get().reelCancelled || left()) return
          }

          set({ reelStage: 'reading the words' })
          // Under this key while it reads: Stop cancels it, and its progress feeds the bar (Round 7, item 10).
          reelLyricsKey = `lyrics:${musicAsset.id}`
          const heard = await window.forge.transcribe({
            assetId: reelLyricsKey,
            path: voice
          })
          if (get().reelCancelled || left()) return

          /*
           * Transcript times are relative to the FILE, and the reel is built
           * from a window into it. Shifting them by the clip's in-point is what
           * puts a word on the frame it is sung on rather than a verse away.
           */
          const inWindow = heard.words
            .filter((w) => w.startMs >= startMs && w.startMs < endMs)
            .map((w) => ({ ...w, startMs: (w.startMs - startMs) / speed, endMs: (w.endMs - startMs) / speed }))

          lyrics = accentsFrom(inWindow, { syllables: true }).map((a) => ({
            ms: a.ms,
            punch: a.punch,
            text: a.text
          }))
          set({ reelStage: null })
        } catch (err) {
          // Stopped (the cancel lands here) or another project opened: nothing more is built, and `finally` speaks.
          if (get().reelCancelled || left()) return
          notify(`${LYRICS_FAILED} ${caughtError(err, 'lyrics')}`)
          lyrics = []
          set({ reelStage: null })
        } finally {
          reelLyricsKey = null
          set({ reelProgress: null })
        }
      }

      const reelOptions = { fps, motionAmount: reelMotion, transitionRate: reelTransitions, lyrics }
      // The photos the plan will use (the words change the cuts, so after them): only these are baked (Round 7, item 8).
      const usedIds = reelPhotos(images, analysis, reelOptions)
      const toBake = usedIds.flatMap((id) => images.filter((image) => image.id === id))

      /*
       * Bake depth before planning, so the planner knows which photos can carry
       * parallax and which get the flat move instead.
       *
       * Sequential on purpose: each bake is a few seconds of CPU, and running
       * twenty at once would take the machine away from the user for no gain.
       */
      /*
       * One notice for the loop, not one per photo (Round 7, item 9): the bakes
       * are asked to report rather than speak, the loop stops at the first real
       * failure (no helper fails every photo the same way), and the reel is
       * built with the ordinary move. A bake that gave nothing back without
       * failing (the photo already baking, or taken out) is
       * not baked, which is not the same as flat.
       */
      const parallaxAssets = new Set<string>()
      // Written by the bake's report (a callback), so declared wide: not narrowed to null here.
      let depthFailure = null as string | null
      let flat = 0
      let unbaked = 0
      if (reelParallax) {
        for (const [index, image] of toBake.entries()) {
          // Stopped: the old reel stays and nothing is written (`finally` says so).
          if (get().reelCancelled) return
          // The count is set BEFORE the bake, so it reads 1 of n while the first one bakes (Round 7, item 16).
          set({ reelStage: `depth ${index + 1}/${toBake.length}` })
          const existing = get().project.parallax?.[image.id]
          const own = !existing && !get().baking[image.id]
          if (own) reelBakes.add(image.id)
          const bake =
            existing ??
            (await get()
              .bakeParallax(image.id, { failed: (plain) => (depthFailure = plain) })
              .finally(() => reelBakes.delete(image.id)))
          if (get().reelCancelled || left()) return
          if (bake?.separated) parallaxAssets.add(image.id)
          else if (bake) flat++
          else unbaked++
          if (depthFailure !== null) break
        }
        set({ reelStage: null })
        if (depthFailure !== null) notify(`${DEPTH_FAILED} ${depthFailure}`)
        else if (flat > 0) notify(depthFlatLine(flat, toBake.length), 'info')
      }

      // Start from a clean slate so re-running replaces rather than stacks. Read
      // it back from the store: the bakes above wrote to the project.
      const song = songStill(musicClip, fps)
      if (!song) {
        notify(REEL_SONG_CHANGED, 'info')
        return
      }
      const cleared = clearGenerated(songsWhole(get().project), REEL_RULE)
      const shots = planReel(images, analysis, { ...reelOptions, parallaxAssets })
      if (shots.length === 0) {
        get().update(() => cleared)
        placed = true
        notify('No beats found in that track')
        return
      }

      // Analysis times are relative to the window; the reel sits where the music
      // sits on the timeline.
      const offset = song.start
      const placedShots = shots.map((shot) => ({
        ...shot,
        startFrame: shot.startFrame + offset
      }))
      openWithSong(placedShots[0], song)

      /*
       * Hold the last shot to the end of the music clip.
       *
       * The planner covers the window it was given, but the window is however
       * much audio actually decoded — which can come back shorter than the clip
       * on the timeline. A rendered 36s export ended with 4.4 seconds of music
       * over black because of exactly that. The timeline is the authority on how
       * long the reel should be, so the last shot is stretched to meet it.
       */
      const musicEnd = clipEnd(song)
      const tail = placedShots[placedShots.length - 1]
      if (tail && tail.startFrame + tail.durationFrames < musicEnd) {
        tail.durationFrames = musicEnd - tail.startFrame
      }

      /*
       * The lane, chosen on the cleared project (Round 7, item 1): the first
       * video track from the build track up with nothing under the song, or one
       * added at the top. The shots then sit on their beats; on a busy lane
       * findFreeSlot walked them all later, off the beat.
       */
      const lane = freeVideoLane(cleared, song.start, musicEnd, videoTrack)
      if (!lane) {
        notify(REEL_NO_LANE)
        return
      }
      const clips = reelClips(lane.project, placedShots, lane.track.id)

      get().update(() => withReelTransitions({ ...lane.project, clips: [...lane.project.clips, ...clips] }, clips, placedShots.map((shot) => shot.transitionTier)))
      placed = true
      const withTransitions = placedShots.filter((s) => s.transitionTier !== null).length
      const withDepth = placedShots.filter((s) => s.motion?.kind === 'parallax').length
      const used = new Set(placedShots.map((s) => s.assetId)).size

      const seconds = framesToSeconds(musicClip.duration, fps).toFixed(1)
      // Say whether depth actually happened. Without this the only way to know
      // was to squint at the preview and guess. "No photo had enough depth"
      // only when every photo used really came back flat (Round 7, item 9).
      // Every bake ran and some photo separated, but no shot moves with depth (Motion at 0, or that photo only
      // on a drop): nothing is said of depth, since ', without depth' is for a bake that failed or did not run.
      const depthNote = reelParallax
        ? withDepth > 0
          ? `, ${withDepth} with depth`
          : depthFailure === null && unbaked === 0 && flat === toBake.length
            ? ', no photo had enough depth to separate'
            : depthFailure === null && unbaked === 0
              ? ''
              : ', without depth'
        : ''
      // Where the reel went, only when it is not the build track (Round 7, item 1).
      const onLane = lane.track.id === videoTrack.id ? '' : ` on ${lane.track.name}`
      notify(
        `Built ${clips.length} shots${onLane} over ${seconds}s, ${used} of ${images.length} photos used, ${withTransitions} with transitions${depthNote}, ${analysis.bpm} BPM`,
        'info'
      )
    } catch (err) {
      // A Stop is not a failure: the finally says it once.
      if (!(err instanceof WaitStopped)) notify(caughtError(err))
    } finally {
      if (reelStop === stop) reelStop = null
      // Stopped before anything was written, in the project it started in: said once (Round 7, item 7).
      if (get().reelCancelled && !placed && !left()) notify(REEL_STOPPED, 'info')
      // One reel build runs at a time: none of its bakes is in flight any more, even one that threw.
      reelBakes.clear()
      set({ reelBuilding: false, reelMaker: null, reelStage: null, reelProgress: null, reelCancelled: false })
    }
  },

  onePhotoCaption: '',
  setOnePhotoCaption: (onePhotoCaption) => set({ onePhotoCaption }),
  chosenPhoto: {},
  setChosenPhoto: (tool, assetId) => set((s) => ({ chosenPhoto: { ...s.chosenPhoto, [tool]: assetId } })),

  clearOnePhotoReel: () =>
    get().update((p) => clearGenerated(clearGenerated(p, ONE_PHOTO_RULE), ONE_PHOTO_CAPTION_RULE)),

  buildOnePhotoReel: async (assetId) => {
    const { project, notify, reelMotion, reelTransitions, onePhotoCaption } = get()
    // One build at a time (Round 7, item 2).
    const waits = buildRunning(get(), 'one-photo')
    if (waits !== null) {
      notify(buildWaitsLine(waits), 'info')
      return
    }

    const musicClip = songClip(project)
    if (!musicClip) {
      notify(songMuted(project) ? SONG_MUTED : 'Add a music track first — the reel is built from its beats', 'info')
      return
    }

    // Whichever photo they meant: the one they asked for, the one selected, or
    // the only one there is.
    const images = project.assets.filter(isPhoto)
    const selectedAsset = project.clips.find((c) => c.id === get().selectedClipId)?.assetId
    const photo =
      images.find((a) => a.id === assetId) ??
      images.find((a) => a.id === selectedAsset) ??
      images[0]
    if (!photo) {
      notify('Import a photo first', 'info')
      return
    }
    if (!photo.width || !photo.height) {
      notify('That photo has no size on it — try re-importing it', 'info')
      return
    }

    const videoTrack = buildTrack(project, 'video')
    if (!videoTrack) {
      notify('There is no video track to build onto', 'info')
      return
    }

    const musicAsset = project.assets.find((a) => a.id === musicClip.assetId)!
    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    set({ reelBuilding: true, reelMaker: 'One photo', reelCancelled: false, reelStage: null, reelProgress: null })
    // This build's own stop: cancelReel ends its waits through it (untilStopped).
    const stop = new AbortController()
    reelStop = stop
    // The build's own undo group, and whether it finished: committed then, rolled back otherwise (in `finally`).
    let group: { dirty: boolean } | null = null
    let built = false
    try {
      const fps = project.settings.fps
      const { startMs, endMs, speed } = playedOf(musicClip, fps)
      const read = await untilStopped(readBeats(musicAsset.path, { startMs, endMs }), stop.signal)
      // Stop is read here, not only after the subject is found: no depth bake starts after a Stop.
      if (get().reelCancelled || left()) return
      if (!read) {
        notify(reelBeatsLine(get().helperStatus))
        return
      }
      const analysis = atSpeed(read, speed)

      /*
       * The bake is not optional here the way it is for a multi-photo reel.
       *
       * It carries the subject box, and without that every crop is a guess: a
       * close-up framed on the middle of the picture lands on the subject's
       * waist. Depth planes are the second prize.
       */
      set({ reelStage: 'finding the subject' })
      // A bake this build starts is the one its Stop cancels (Round 7, item 7): not one already running.
      if (!get().project.parallax?.[photo.id] && !get().baking[photo.id]) reelBakes.add(photo.id)
      const bake = get().project.parallax?.[photo.id] ?? (await get().bakeParallax(photo.id))
      reelBakes.delete(photo.id)
      set({ reelStage: null })
      if (get().reelCancelled || left()) return

      /*
       * Everything the build writes from here is ONE undo step: the shots,
       * the transitions and every caption card with its words. Written as it
       * was, it took about ten presses of Undo through half-made states. A
       * group of its own, opened when the waits are over — or, if the person
       * is holding a drag at that moment, after its release (the drag keeps
       * its own step), and only if the project is still this one and Stop was
       * not pressed meanwhile. A stopped or failed build is rolled back.
       *
       * Nothing else writes while it is open: every wait after this point
       * (addTextClip, setText) settles in the same task, so no click or key
       * runs in between. A wait that gave the page a turn here would let the
       * person's own edits into the group, and a rollback would take them too.
       */
      const still = (): boolean => !get().reelCancelled && !left()
      group = openGroup() ?? (await groupWhenFree(still))
      if (!group) return

      const box = bake?.subjectBox
      const subject = box
        ? {
            x: box.x * photo.width,
            y: box.y * photo.height,
            width: box.width * photo.width,
            height: box.height * photo.height
          }
        : null

      const cleared = clearGenerated(
        clearGenerated(get().project, ONE_PHOTO_RULE),
        ONE_PHOTO_CAPTION_RULE
      )
      const { shots, cards, ladder } = planOnePhotoReel({
        analysis,
        fps,
        source: { width: photo.width, height: photo.height },
        aspectRatio: project.settings.width / project.settings.height,
        outputHeight: project.settings.height,
        subject,
        caption: onePhotoCaption,
        hasDepth: bake?.separated === true,
        motionAmount: reelMotion,
        transitionRate: reelTransitions
      })
      if (shots.length === 0) {
        get().update(() => cleared)
        built = true
        notify('No beats found in that track')
        return
      }

      // Analysis times are relative to the window; the reel sits where the music
      // sits on the timeline.
      const offset = musicClip.start
      const placed = shots.map((shot) => ({ ...shot, startFrame: shot.startFrame + offset }))
      openWithSong(placed[0], musicClip)

      // The timeline is the authority on how long the reel runs — decoded audio
      // can come back shorter than the clip and leave the tail over black.
      const musicEnd = musicClip.start + musicClip.duration
      const tail = placed[placed.length - 1]
      if (tail && tail.startFrame + tail.durationFrames < musicEnd) {
        tail.durationFrames = musicEnd - tail.startFrame
      }

      /*
       * The lane, chosen on the cleared project inside the group (Round 7,
       * item 1): a track added here is part of the one undo step, and a Stop
       * rolls it back with the rest.
       */
      const lane = freeVideoLane(cleared, musicClip.start, musicEnd, videoTrack)
      if (!lane) {
        notify(REEL_NO_LANE)
        return
      }
      const clips = onePhotoClips(lane.project, placed, lane.track.id, photo.id)
      const catalogue = useCatalog.getState().transitions
      let next: Project = { ...lane.project, clips: [...lane.project.clips, ...clips] }
      placed.forEach((shot, index) => {
        if (shot.transitionTier === null || index === 0) return
        const id = pickTransition(shot.transitionTier, index, catalogue)
        if (!id) return
        const frames = Math.round(fps * (shot.transitionTier === 1 ? 0.32 : 0.22))
        // Anchored, never rippled: every one of these starts on a beat, a drop
        // or a sung word, and `addTransition` would drag them all off it.
        next = anchorTransitionOn(next, clips[index].id, id, frames)
      })
      get().update(() => next)

      // Caption cards go on a layer above the picture, so they survive the cuts
      // underneath them rather than being one of them.
      let written = 0
      if (cards.length > 0) {
        // The topmost lane: at or above the reel's, and addTextClip climbs off a busy one (stackOverlay).
        const overlay = overlayTrackFor(get().project) ?? lane.track
        for (const card of cards) {
          // Stopped while the cards are made: rolled back with the rest (`finally`).
          if (get().reelCancelled) return
          const made = await get().addTextClip(overlay.id, card.startFrame + offset)
          if (left()) return
          if (!made) continue
          written++
          get().update((p) => ({
            ...p,
            clips: p.clips.map((c) =>
              c.id === made
                ? {
                    ...c,
                    duration: card.durationFrames,
                    generatedBy: { rule: ONE_PHOTO_CAPTION_RULE, reason: card.reason }
                  }
                : c
            )
          }))
          await get().setText(made, { content: card.text })
          if (left()) return
        }
      }

      built = true
      // Where the reel went, only when it is not the build track, as Beat sync says it (Round 7, item 1).
      const onLane = lane.track.id === videoTrack.id ? '' : ` on ${lane.track.name}`
      const shotWord = `${clips.length} shots from one photo${onLane}`
      const framings = new Set(placed.map((s) => s.framing)).size
      const depthNote = placed.some((s) => s.motion?.kind === 'parallax') ? ', depth on the wides' : ''
      const cardNote = written > 0 ? `, ${written} caption cards on the bar` : ''
      notify(
        `${shotWord}, ${framings} framings${depthNote}${cardNote}, ${analysis.bpm} BPM`,
        'info'
      )
      if (!box) {
        notify('No subject found in that photo — framings are centred guesses', 'info')
      }
      if (ladder.length < 3) {
        notify('That photo has little room to punch in — the camera carries more of it', 'info')
      }
    } catch (err) {
      // A Stop is not a failure: the finally says it once.
      if (!(err instanceof WaitStopped)) notify(caughtError(err))
    } finally {
      if (reelStop === stop) reelStop = null
      // Its own group only: a project swap ended it already, and then neither touches the project now open.
      if (group) {
        if (built) commitGroup(group)
        else rollBackGroup(group)
      }
      // Stopped with nothing built, in the project it started in: said once (Round 7, item 7).
      if (get().reelCancelled && !built && !left()) notify(REEL_STOPPED, 'info')
      // One reel build runs at a time: none of its bakes is in flight any more, even one that threw.
      reelBakes.clear()
      set({ reelBuilding: false, reelMaker: null, reelStage: null, reelProgress: null, reelCancelled: false })
    }
  },

  propsPerMinute: DEFAULT_TRIGGER_OPTIONS.perMinute,
  setPropsPerMinute: (propsPerMinute) => set({ propsPerMinute: Math.max(1, Math.min(30, propsPerMinute)) }),

  clearPropRule: () => get().update(clearProps),

  applyPropRule: async () => {
    const { project, propsPerMinute, notify } = get()
    // A transcript of a file that is not on the timeline gives props nothing to fire on (Round 7, item 21).
    if (!hasTranscribedClip(project)) {
      notify(PROPS_NEED_WORDS, 'info')
      return
    }

    const track = overlayTrackFor(project)
    if (!track) {
      notify('There is no video track to place props on', 'info')
      return
    }

    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    try {
      const { catalog } = await window.forge.assetCatalog()
      if (left()) return
      const props = entriesOfKind(catalog, 'prop').map((entry) => ({
        assetId: entry.id,
        file: entry.file,
        name: entry.name,
        tags: tagsForProp(entry.name)
      }))
      if (props.length === 0) {
        notify(PROPS_MISSING, 'info')
        return
      }

      /*
       * From the project as it is NOW, after the wait (Round 7, item 2): a build that landed while the
       * catalogue was asked for is kept, not overwritten by the project read at the press.
       */
      const fps = get().project.settings.fps
      // Start from a clean slate so re-running replaces rather than stacks.
      const cleared = clearGenerated(get().project, PROP_RULE)
      const planned = planPropClips(
        cleared,
        props,
        { perMinute: propsPerMinute, cooldownMs: DEFAULT_TRIGGER_OPTIONS.cooldownMs, fps },
        Math.round(fps * 1.5)
      )

      if (planned.length === 0) {
        // Nothing placed and nothing to clear is no change: no Undo step, and the project not marked as changed.
        if (generatedCount(get().project, PROP_RULE) > 0) get().update(clearProps)
        // A word that matched with no room left to show its prop is not "no keyword".
        notify(hasPropWord(cleared, props) ? PROPS_NO_ROOM : 'No keywords matched — nothing to place', 'info')
        return
      }

      // Main is asked once for each distinct file, however many times it fires. Kept aside, never pushed into
      // a project's own array: that array may be the live one (Round 7, item 2).
      const answers = new Map<string, MediaAsset>()
      for (const { file } of planned) {
        if (answers.has(file)) continue
        const asset = await window.forge.placeAsset(file, fps)
        if (left()) return
        answers.set(file, asset)
      }

      // Rebuilt from the project as it is after those waits, for the same reason: what landed meanwhile stays.
      const now = clearGenerated(get().project, PROP_RULE)
      const lane = overlayTrackFor(now)
      if (!lane) {
        notify('There is no video track to place props on', 'info')
        return
      }

      /*
       * One pool item per file, matched as placeLibraryAsset matches (UI round 1,
       * decision U31): the Library's item of the same kind at the same path, and
       * never by name. The props are called heart, bell and camera, and a
       * person's own photo with that name was placed as the prop; an old
       * project's "fire" kept the pack's old picture on Regenerate.
       */
      const assetByFile = new Map<string, string>()
      const added: MediaAsset[] = []
      for (const [file, asset] of answers) {
        const known = [...now.assets, ...added].find((a) => a.library === true && a.kind === asset.kind && samePath(a.path, asset.path))
        assetByFile.set(file, (known ?? asset).id)
        if (!known) added.push(asset)
      }

      /*
       * A prop climbs a track rather than landing on what the person already
       * has on the overlay track. Two props never meet: the plan keeps them
       * further apart than one lasts (`planPropClips`).
       *
       * The working project is threaded through the fold, because climbing can
       * add a track that the next prop has to see.
       *
       * At the track ceiling there is none to add and a prop slides later, so
       * its length is asked again where it lands: it still ends with the video,
       * and with no room there it is left out (decision U36). The end is the
       * video's as it is now, which the wait above may have moved.
       */
      const end = projectDuration(now)
      let working: Project = now
      planned.forEach((plan, index) => {
        const slot = stackOverlay(working, lane.id, plan.startFrame, plan.durationFrames)
        const length = propLength(slot.start, plan.durationFrames, end, fps)
        if (length === 0) return
        working = {
          ...slot.project,
          clips: [
            ...slot.project.clips,
            makeGeneratedClip({
              id: `auto-${PROP_RULE}-${index}-${Date.now().toString(36)}`,
              assetId: assetByFile.get(plan.file)!,
              trackId: slot.trackId,
              startFrame: slot.start,
              durationFrames: length,
              rule: PROP_RULE,
              reason: plan.reason,
              transform: SPOKEN_PROP_TRANSFORM
            })
          ]
        }
      })

      const clips = working.clips.filter((c) => c.generatedBy?.rule === PROP_RULE)
      if (clips.length === 0) {
        if (generatedCount(get().project, PROP_RULE) > 0) get().update(clearProps)
        notify(GRAPHIC_NO_TRACK_NOTE, 'info')
        return
      }
      // Only the pictures that were placed join the pool.
      const used = new Set(clips.map((c) => c.assetId))
      get().update(() => withPropSounds({ ...working, assets: [...now.assets, ...added.filter((a) => used.has(a.id))] }, clips.map((c) => c.id)))
      notify(`Placed ${clips.length} prop${clips.length === 1 ? '' : 's'}`, 'info')
    } catch (err) {
      if (!left()) notify(caughtError(err))
    }
  },

  addTextClip: async (trackId, startFrame, styleId) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify('Pick a video track for text', 'info')
      return null
    }

    const clipId = `text-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const { width, height, fps } = project.settings
    const spec: TextSpec = { ...DEFAULT_TEXT, version: 1, ...textForStyle(styleId, width, height) }
    const duration = Math.round(fps * 3)
    const assetId = `text-asset-${clipId}`

    /*
     * The clip appears immediately.
     *
     * Adding text used to mean waiting through a full-canvas PNG encode, an IPC
     * transfer, a disk write and then an ffprobe PROCESS SPAWN to ask the file
     * how big it was — before a single pixel showed. Every one of those answers
     * was already known here: a text card is exactly the size of the canvas.
     * So the asset is written out directly and the clip is on the timeline in
     * the same tick as the click.
     *
     * The PNG is still written, in the background and with nobody waiting on
     * it, so the file is warm long before an export asks for it — and the
     * export rebakes every generated card anyway, so a missed write cannot
     * produce a wrong frame.
     */
    get().update((p) => {
      // Text on text is a layer, not a sequence — so this climbs a track rather
      // than sliding the new line later in time.
      const slot = stackOverlay(p, trackId, startFrame, duration)
      return {
        ...slot.project,
        assets: [
          ...slot.project.assets,
          {
            id: assetId,
            // Filled in when the background bake lands. The preview draws the
            // type live and never reads this.
            path: '',
            // On one line: a two-line style's words have a line break in them.
            name: spec.content.replace(/\s*\n\s*/g, ' '),
            kind: 'image',
            durationFrames: Math.max(duration, Math.round(fps * 10)),
            width,
            height,
            fps: null,
            hasVideo: true,
            hasAudio: false,
            size: 0
          }
        ],
        clips: [
          ...slot.project.clips,
          {
            id: clipId,
            assetId,
            trackId: slot.trackId,
            start: slot.start,
            duration,
            inPoint: 0,
            volume: 1,
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            color: { brightness: 0, contrast: 1, saturation: 1 },
            text: spec
          }
        ]
      }
    })
    get().revealClip(clipId)

    bakeText(spec, clipId, width, height)
      // History-less: the PNG landing is not a gesture, and an undo step for
      // it is a press of Undo that visibly does nothing.
      .then((path) => get().fillAssetPath(assetId, { path }))
      .catch((err) => notify(caughtError(err)))

    return clipId
  },

  addPaperClip: async (trackId, startFrame, keyword, lookId) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify('Clippings go on a video track', 'info')
      return null
    }

    const clipId = `paper-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const spec: PaperSpec = {
      ...DEFAULT_PAPER,
      lookId: paperLookById(lookId ?? DEFAULT_PAPER.lookId).id,
      keyword: (keyword ?? 'BREAKING').toUpperCase(),
      // A fresh seed per clip, so two runs in one edit are two different
      // stacks of paper rather than the same twenty pages twice.
      seed: Math.floor(Math.random() * 100000) + 1
    }
    const { width, height, fps } = project.settings
    const duration = paperDuration(spec, fps)
    const assetId = `paper-asset-${clipId}`

    /*
     * On the timeline in the same tick as the click, exactly as text is.
     *
     * The bake writes twenty full-canvas PNGs, which is far too long to hold a
     * click for — and none of it is needed to show the clip, because the
     * preview draws the pages itself from this same spec.
     */
    get().update((p) => {
      // Clippings go OVER footage; that is the whole point of the alpha. So
      // this climbs a track rather than queueing after what is already there.
      const slot = stackOverlay(p, trackId, startFrame, duration)
      return {
        ...slot.project,
        assets: [
          ...slot.project.assets,
          {
            id: assetId,
            path: '',
            name: `${spec.keyword} — clippings`,
            kind: 'image',
            durationFrames: Math.max(duration, Math.round(fps * 10)),
            width,
            height,
            fps: null,
            hasVideo: true,
            hasAudio: false,
            size: 0
          }
        ],
        clips: [
          ...slot.project.clips,
          {
            id: clipId,
            assetId,
            trackId: slot.trackId,
            start: slot.start,
            duration,
            inPoint: 0,
            volume: 1,
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            color: { brightness: 0, contrast: 1, saturation: 1 },
            paper: spec
          }
        ]
      }
    })
    get().revealClip(clipId)
    void get().rebakePaper(clipId)
    return clipId
  },

  setPaper: (clipId, patch) => {
    get().update((p) => {
      const paged: Project = {
        ...p,
        clips: p.clips.map((c) =>
          c.id === clipId && c.paper ? { ...c, paper: { ...c.paper, ...patch } } : c
        )
      }
      /*
       * Pages and Each page change how long the run lasts, so the clip's
       * length follows IN THE SAME STEP: written as two, one Undo put the old
       * length back with the new page count and the run stopped partway.
       * From the clip as it is here, through `paperDuration` and
       * setClipDuration's own clamp. No other field retimes: a style change
       * must not undo a hand-trimmed length.
       */
      if (patch.clippings === undefined && patch.holdFrames === undefined) return paged
      const paper = paged.clips.find((c) => c.id === clipId)?.paper
      return paper ? withClipDuration(paged, clipId, paperDuration(paper, p.settings.fps)) : paged
    })
    /*
     * The preview is live, so nothing waits on this. It exists so the file on
     * disk is warm before an export asks — and the export rebakes every
     * generated clip anyway, so a missed write cannot produce a wrong frame.
     * Once the control rests (a slider drag is many writes), from the latest spec.
     */
    rebakeWhenTrimRests(clipId, () => get().rebakePaper(clipId))
  },

  rebakePaper: async (clipId) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.paper) return
    const { width, height, fps } = project.settings
    try {
      const baked = await bakePaperSequence(clip.paper, clipId, width, height, Math.round(fps * 20))
      if (!baked) return
      // The new SIZE as well as the new frames, exactly as `rebakeGenerated`
      // does. Leaving it out is what made a clipping right when it was made
      // and small ever after an aspect change — see the note there, and the
      // test that now checks both paths. History-less: the frames landing is
      // not a gesture of the user's, and an undo step for it undoes nothing.
      get().fillAssetPath(clip.assetId, {
        path: baked.pattern.replace('%05d', '00000'),
        width,
        height,
        frames: { pattern: baked.pattern, count: baked.frames }
      })
    } catch (err) {
      notify(caughtError(err))
    }
  },

  addGraphicClip: async (trackId, startFrame, spec, how) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify(LIBRARY_GRAPHIC_TRACK_NOTE, 'info')
      return null
    }
    // A length that is not a positive number (a cleared field reads NaN) would make a clip of duration NaN.
    if (!(Number.isFinite(spec.seconds) && spec.seconds > 0)) {
      notify('A graphic needs a length in seconds', 'info')
      return null
    }

    /*
     * App-minted (docs/CLIPS.md §6.1), as the card ring's id is: a clip id
     * becomes a frame-cache path unsanitised (main/titles.ts `writeTitleFrame`),
     * so it is never a string from a model or a transcript.
     */
    const clipId = `graphic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const { fps } = project.settings
    const duration = Math.max(1, Math.round(spec.seconds * fps))
    // The one asset shape (graphics/frame.ts), long enough for a trim to lengthen the clip, as the paper asset
    // is; applyGraphics (graphics/apply.ts) makes its assets through the same call.
    // A graphic's third, beats and room were read for THIS frame: one slid later is refused, not landed elsewhere.
    if (overlaySlides(project, trackId, startFrame, duration)) {
      notify(GRAPHIC_NO_TRACK_NOTE, 'info')
      return null
    }
    const asset = graphicClipAsset(clipId, spec.data.template, duration, project.settings)

    /*
     * On the timeline in the same tick as the click, as text and clippings
     * are: the preview draws the graphic itself from this spec, and the bake
     * lands in the background.
     */
    get().update((p) => {
      // A graphic goes OVER footage, so this climbs a track rather than queueing after what is there.
      const slot = stackOverlay(p, trackId, startFrame, duration)
      const landed: Project = {
        ...slot.project,
        assets: [...slot.project.assets, asset],
        clips: [
          ...slot.project.clips,
          {
            id: clipId,
            assetId: asset.id,
            trackId: slot.trackId,
            start: slot.start,
            duration,
            inPoint: 0,
            volume: 1,
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            color: { brightness: 0, contrast: 1, saturation: 1 },
            // The exit is opacity keys over the clip's last 0.3 s (graphics/frame.ts): held frames are never baked to fade.
            // A screen card has none: it ends as its recording ends (§6.16).
            keyframes: spec.data.template === 'screen-card' ? undefined : graphicExitKeys(duration, fps),
            graphic: spec,
            ...(how?.generatedBy ? { generatedBy: { ...how.generatedBy } } : {})
          }
        ]
      }
      if (!how?.sounds) return landed
      /*
       * Its sounds on its beats, in the same update so the same undo step, as
       * Keep and Add place them (resoundGraphic, under the graphic's own rule;
       * nothing with "Graphic sounds" off, nothing and no note shown with no
       * library, as Add shows none).
       */
      const { catalog, root } = useCatalog.getState()
      return resoundGraphic(landed, clipId, soundPackFor(catalog, root)).project
    })
    get().revealClip(clipId)
    void get().rebakeGraphic(clipId)
    return clipId
  },

  addScreenCard: async (clipId, move) => {
    const { project, notify } = get()
    const refused = screenCardRefusal(project, clipId)
    if (refused !== null) {
      notify(refused, 'info')
      return null
    }
    const recording = project.clips.find((c) => c.id === clipId)!
    // From the recording's own track, climbing to the first free lane above it (stackOverlay), so the card sits over it.
    return get().addGraphicClip(recording.trackId, recording.start, screenCardSpec(recording, move, project.settings.fps))
  },

  placeLibraryGraphic: (templateId, trackId, frame) => {
    const { project, playhead, notify } = get()
    const video = project.tracks.filter((t) => t.kind === 'video' && !t.locked)
    // The top unlocked video track, as the Shelf's one-click tools and a drop on the picture use (shelf/panels.tsx).
    const lane = project.tracks.find((t) => t.id === (trackId ?? video[video.length - 1]?.id))
    if (!lane || lane.locked || lane.kind !== 'video') {
      notify(LIBRARY_GRAPHIC_TRACK_NOTE, 'info')
      return LIBRARY_GRAPHIC_TRACK_NOTE
    }
    const at = Math.max(0, Math.round(frame ?? playhead))
    const ready = libraryGraphicAt(project, templateId, at)
    if ('refused' in ready) {
      notify(ready.refused, 'info')
      return ready.refused
    }
    if (overlaySlides(project, lane.id, at, ready.duration)) {
      notify(GRAPHIC_NO_TRACK_NOTE, 'info')
      return GRAPHIC_NO_TRACK_NOTE
    }
    void get().addGraphicClip(lane.id, at, ready.spec, {
      generatedBy: { rule: LIBRARY_GRAPHIC_RULE, reason: LIBRARY_GRAPHIC_REASON },
      sounds: true
    })
    return null
  },

  setGraphic: async (clipId, patch) => {
    const { fps } = get().project.settings
    // A length that is not a positive number (a cleared field reads NaN) is no length; the rest of the patch still lands.
    const { seconds, ...rest } = patch
    const wanted: typeof patch = seconds !== undefined && Number.isFinite(seconds) && seconds > 0 ? { ...rest, seconds } : rest
    if (Object.keys(wanted).length === 0) return
    const { catalog, root } = useCatalog.getState()
    get().update((p) => {
      const edited: Project = {
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId || !c.graphic) return c
          const graphic: GraphicSpec = { ...c.graphic, ...wanted, version: c.graphic.version + 1 }
          // A field patched to undefined is taken off, not kept as an undefined key: the Depth choice clears `hero` (§6.16).
          for (const [key, value] of Object.entries(wanted)) if (value === undefined) delete (graphic as unknown as Record<string, unknown>)[key]
          if (wanted.seconds === undefined || wanted.seconds === c.graphic.seconds) return { ...c, graphic }
          // A new length: the clip follows it, and the exit fade moves to its last 0.3 s.
          const duration = Math.max(1, Math.round(graphic.seconds * fps))
          return { ...c, graphic, duration, keyframes: { ...c.keyframes, ...graphicExitKeys(duration, fps) } }
        })
      }
      /*
       * Its sounds re-placed on its new beats and length (§6.14: "setGraphic
       * and keepGraphic re-place them"), in the same update, so the same undo
       * step. Their notes are not shown: an edit from the panel would say
       * them on every change.
       */
      return resoundGraphic(edited, clipId, soundPackFor(catalog, root)).project
    })
    await get().rebakeGraphic(clipId)
  },

  rebakeGraphic: async (clipId) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.graphic) return
    const spec = clip.graphic
    const { width, height, fps } = project.settings
    try {
      /*
       * The canvas region at the project's size (docs/CLIPS.md §6.3): only
       * the export's bake takes the box, so the edit's asset never carries
       * one. The targets on the project as it is, the subject at the clip's
       * first frame (graphics/targets.ts); phases 3 and 4's per-frame targets
       * read project frame `clip.start + f`.
       */
      const targetsAt = (f: number): GraphicTargets => graphicTargetsAt(project, clip, spec, clip.start + f, { width, height })
      /*
       * A screen card's frames are pulled first through the moments' pre-pass
       * (docs/CLIPS.md §6.16, `screenTargetsAt`); a card whose request cannot
       * be built (its recording gone or steadied) keeps the frames it had.
       */
      const footage = spec.data.template === 'screen-card' ? screenCardFootage(project, spec, clip.start, screenCardPulledFrames(fps), fps) : undefined
      if (footage === null) return
      const baked = await bakeGraphicSequence(
        spec,
        graphicStyleOf(project, spec),
        clipId,
        width,
        height,
        clip.duration,
        fps,
        footage ? await screenTargetsAt(footage, targetsAt) : targetsAt,
        false
      )
      // Superseded, or nothing drawn: the newer bake's frames, or the old ones, stay.
      if (!baked) return
      // History-less, as `rebakePaper`: a bake is a file, not an edit. The new size with the frames.
      get().fillAssetPath(clip.assetId, {
        path: baked.pattern.replace('%05d', '00000'),
        width,
        height,
        frames: { pattern: baked.pattern, count: baked.frames }
      })
    } catch (err) {
      notify(caughtError(err))
    }
  },

  addCarouselClip: async (trackId, startFrame) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify('A card ring goes on a video track', 'info')
      return null
    }
    /*
     * The ring is made OF the project's photographs, so there has to be one.
     * Refusing by name beats creating an empty ring that renders nothing and
     * reads as the feature being broken.
     */
    const images = project.assets.filter((a) => isPhoto(a) && a.path)
    if (images.length === 0) {
      notify('Import a photograph first — a card ring is made of your pictures', 'info')
      return null
    }

    const clipId = `ring-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const { width, height, fps } = project.settings
    const spec: CarouselClipSpec = {
      ...DEFAULT_CAROUSEL,
      assetIds: images.slice(0, 12).map((a) => a.id),
      cards: Math.max(3, Math.min(12, images.length))
    }
    // Long enough for one full turn, so what lands is the whole move.
    const turn = carouselTurnSeconds(spec)
    const duration = Math.max(Math.round(fps * 2), Math.round((turn || 4) * fps))
    const assetId = `ring-asset-${clipId}`

    get().update((p) => {
      const slot = stackOverlay(p, trackId, startFrame, duration)
      return {
        ...slot.project,
        assets: [
          ...slot.project.assets,
          {
            id: assetId, path: '', name: 'card ring', kind: 'image' as const,
            durationFrames: Math.max(duration, Math.round(fps * 10)),
            width, height, fps: null, hasVideo: true, hasAudio: false, size: 0
          }
        ],
        clips: [
          ...slot.project.clips,
          {
            id: clipId, assetId, trackId: slot.trackId, start: slot.start, duration,
            inPoint: 0, volume: 1,
            transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            color: { brightness: 0, contrast: 1, saturation: 1 },
            carousel: spec
          }
        ]
      }
    })
    get().revealClip(clipId)
    void get().rebakeCarousel(clipId)
    return clipId
  },

  setCarousel: (clipId, patch) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId && c.carousel ? { ...c, carousel: { ...c.carousel, ...patch } } : c
      )
    }))
    // Once the control rests (a slider drag is many writes), from the latest spec: one bake, not one per move.
    rebakeWhenTrimRests(clipId, () => get().rebakeCarousel(clipId))
  },

  rebakeCarousel: async (clipId) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.carousel) return
    const { width, height, fps } = project.settings
    const drawn: DrawnFor = { generation: get().projectGeneration, canvas: { width, height, fps }, assetId: clip.assetId }
    try {
      const baked = await bakeCarouselSequence(
        clip.carousel, clipId, assetPathsFor(project, clip.carousel.assetIds),
        width, height, clip.duration, fps
      )
      if (!baked) return
      // History-less (`landDrawing`): the frames landing is not an edit, so adding a Card ring is one undo step, not two.
      landDrawing(drawn, (p) => ({
        ...p,
        assets: p.assets.map((a) =>
          a.id === clip.assetId
            ? { ...a, path: baked.pattern.replace('%05d', '00000'), width, height,
                frames: { pattern: baked.pattern, count: baked.frames } }
            : a
        )
      }))
    } catch (err) {
      notify(caughtError(err))
    }
  },

  setText: async (clipId, patch) => {
    const clip = get().project.clips.find((c) => c.id === clipId)
    if (!clip?.text) return

    /*
     * Typing is a store write and nothing else.
     *
     * This used to schedule a PNG bake behind every burst of typing: a
     * full-canvas encode, an IPC transfer, a disk write and a re-decode, all so
     * the preview could load a file to show letters it already knew. The
     * preview now draws the type itself, from this very spec, and the file is
     * written once on the way to an export — where it is the only place it has
     * ever actually been needed.
     *
     * `version` names the bytes on disk and is deliberately untouched here.
     * Nothing has been written, so claiming otherwise would send the preview to
     * re-fetch a file holding the previous picture and never ask again.
     *
     * The burst is still one undo entry: a transaction opens on the first
     * keystroke and closes when the typing stops.
     */
    /*
     * Coalesced as a RUN (`inOneStep`), not by holding a transaction open.
     *
     * It used to call `begin()` on the first keystroke and `commit()` from a
     * timer — and `pendingSnapshot` is one module-level variable, so for those
     * 160ms every OTHER edit in the app silently joined the same transaction
     * and got no history entry of its own. Type a caption and drag a clip
     * straight afterwards and one undo took back both; type into two clips in
     * a row and the second `begin()` overwrote the first's snapshot, so undo
     * jumped back past work it had no business touching. Found by nudging a
     * selection right after setting some text and watching a clip disappear.
     *
     * Then every keystroke pushed its own entry and a continuing burst popped
     * it again (shared/edit/coalesce.ts) — but at a full history the push had
     * already evicted the oldest step before the pop, so each keystroke still
     * cost one. Now the decision is made BEFORE pushing: the burst is one key
     * per clip, alive TEXT_COALESCE_MS after the last keystroke, and an
     * unrelated edit landing mid-burst keeps its own entry and ENDS the run.
     */
    const key = burstKey(clipId)
    let spec: TextSpec = { ...clip.text, ...patch }
    if (patch.content === undefined || 'wordColors' in patch) {
      typed = null
    } else {
      // New words: each colour stays on the word it was on (shared/render/wordColour.ts).
      const run = typeOn(typed?.clipId === clipId && typed.last === clip.text ? typed.run : null, clip.text, patch.content, Date.now())
      spec = { ...spec, ...retyped(run.from, patch.content, run.touched) }
      typed = { clipId, run, last: spec }
    }
    inOneStep(key, () =>
      get().update((p) => ({
        ...p,
        clips: p.clips.map((c) => (c.id === clipId ? { ...c, text: spec } : c))
      }))
    )
  },

  /**
   * An adjustment layer.
   *
   * Backed by a transparent card so it is an ordinary clip — draggable,
   * trimmable, selectable — rather than a special case the timeline has to know
   * about. Nothing of the card is ever drawn; `adjustment` makes the renderer
   * grade the stream underneath instead of compositing it.
   */
  addAdjustmentLayer: async (trackId, startFrame, look) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify('Pick a video track for an adjustment layer', 'info')
      return null
    }
    // Another project opened while this one waits: the layer was for the project that was open (as addSolidClip).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation

    const clipId = `adjust-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    try {
      const path = await window.forge.renderSolid({
        color: '#000000',
        opacity: 0,
        clipId,
        width: 16,
        height: 16
      })
      if (left()) return null
      const asset = await window.forge.placeAsset(path, project.settings.fps)
      if (left()) return null
      const duration = Math.round(project.settings.fps * 3)

      get().update((p) => {
        const slot = stackOverlay(p, trackId, startFrame, duration)
        return {
          ...slot.project,
          assets: [...slot.project.assets, { ...asset, name: 'Adjustment' }],
          clips: [
            ...slot.project.clips,
            {
              id: clipId,
              assetId: asset.id,
              trackId: slot.trackId,
              start: slot.start,
              duration,
              inPoint: 0,
              volume: 1,
              transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
              color: { ...DEFAULT_COLOR, ...(look ? { lut: { file: look.file, name: look.name, intensity: LOOK_STRENGTH } } : {}) },
              adjustment: true
            }
          ]
        }
      })
      get().revealClip(clipId)
      notify('Grading everything on the tracks below it', 'info')
      return clipId
    } catch (err) {
      if (!left()) notify(caughtError(err))
      return null
    }
  },

  addSolidClip: async (trackId, startFrame, look) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked || track.kind !== 'video') {
      notify('Pick a video track for a colour card', 'info')
      return null
    }
    // Another project opened while this one waits: the card was for the project that was open (as placeTitle).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation

    const clipId = `solid-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    const wanted = look && isCaptionColour(look.color) ? look : null
    const gradient = cardGradient(wanted?.gradient)
    const spec: SolidSpec = { color: wanted?.color ?? '#000000', opacity: 1, version: 1, ...(gradient ? { gradient } : {}) }
    try {
      const path = await window.forge.renderSolid({
        ...spec,
        clipId,
        width: project.settings.width,
        height: project.settings.height
      })
      if (left()) return null
      const asset = await window.forge.placeAsset(path, project.settings.fps)
      if (left()) return null
      const duration = Math.round(project.settings.fps * 3)

      get().update((p) => {
        // Under the words already there, for them to sit on (Round 5 item 4); else on top, as before.
        const slot = cardSlot(p, startFrame, duration) ?? stackOverlay(p, trackId, startFrame, duration)
        return {
          ...slot.project,
          assets: [...slot.project.assets, { ...asset, name: 'Colour' }],
          clips: [
            ...slot.project.clips,
            {
              id: clipId,
              assetId: asset.id,
              trackId: slot.trackId,
              start: slot.start,
              duration,
              inPoint: 0,
              volume: 1,
              transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
              color: { brightness: 0, contrast: 1, saturation: 1 },
              solid: spec
            }
          ]
        }
      })
      get().revealClip(clipId)
      return clipId
    } catch (err) {
      if (!left()) notify(caughtError(err))
      return null
    }
  },

  /*
   * A store write first, the picture after (docs/POLISH.md Round 3, item 11).
   *
   * It used to render the picture and only THEN write the spec: until the
   * render came back the store held the old colour, so the well and the
   * slider snapped back under the pointer; every step was an undo step of its
   * own; and renders finishing out of order left an older colour on screen.
   * Now the value is in the store at once (joining the control's run,
   * `inOneStep`), the version is left alone (it names the bytes on disk), and
   * the picture is drawn once the control rests, from the latest spec
   * (`drawCardWhenRests`). A patch that changes nothing writes nothing; a
   * gradient and a shape are compared by their contents, for the same mix is a
   * new object each time. `gradient: undefined` removes the key, so a card
   * turned back to one colour is saved as a card that never had two; and so
   * does `shape: undefined`.
   */
  setSolid: (clipId, patch) => {
    const clip = get().project.clips.find((c) => c.id === clipId)
    if (!clip?.solid) return
    const was = clip.solid
    const same = (k: keyof typeof patch): boolean =>
      k === 'gradient' || k === 'shape' ? sameLook(was, { ...was, [k]: patch[k] }) : Object.is(was[k], patch[k])
    if ((Object.keys(patch) as (keyof typeof patch)[]).every(same)) return
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId || !c.solid) return c
        const solid = { ...c.solid, ...patch }
        if (!cardGradient(solid.gradient)) delete solid.gradient
        // Only when it is what was changed: one a newer build knows stays on the card.
        if ('shape' in patch && !cardShape(solid.shape)) delete solid.shape
        return { ...c, solid }
      })
    }))
    drawCardWhenRests(clipId)
  },

  setCardShape: (clipId, kind) => {
    const { project, projectGeneration } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip?.solid) return
    const was = cardShape(clip.solid.shape)
    if ((was?.kind ?? null) === kind) return
    const canvas = project.settings
    const { shape: worn, ...solid } = clip.solid
    const { scaleY, ...at } = clip.transform
    const kept = worn && shapedCards.get(worn)
    let next: Pick<Clip, 'transform' | 'solid'>
    if (kind === null) {
      next = { transform: { ...(kept?.card ?? { x: 0, y: 0, scale: 1, rotation: 0 }), opacity: at.opacity }, solid }
    } else {
      const card = was ? kept?.card : clip.transform
      const untouched = !was || (kept?.scale === at.scale && scaleY === undefined)
      let place: { width: number; height: number }
      if (card && untouched) {
        const [w, h] = [card.scale, card.scaleY ?? card.scale]
        // One that is not filled stands inside its box, in the canvas's own shape.
        const [across, down] = card.fit === 'cover' ? [w, h] : [Math.min(w, h), Math.min(w, h)]
        place = { width: canvas.width * across, height: canvas.height * down }
      } else {
        // Made larger or smaller since, or opened as a shape: as long as the one it was, so that a look at all six ends where it began.
        const size = shapeSize(was!, canvas, Math.min(at.scale, scaleY ?? at.scale))
        const whole = shapeSize(CARD_SHAPES[kind], canvas, 1)
        const k = Math.max(size.width, size.height) / Math.max(whole.width, whole.height)
        place = kind === 'fade' ? size : { width: whole.width * k, height: whole.height * k }
      }
      const { shape: fitted, scale } = shapeInto(CARD_SHAPES[kind], place, canvas)
      // An object of this press alone, for `shapedCards`.
      const shape = { ...fitted }
      next = { transform: { ...at, scale, fit: 'contain' }, solid: { ...solid, shape } }
      if (card) shapedCards.set(shape, { card, scale: untouched ? scale : null })
    }
    get().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...next } : c)) }))
    // At once: a press is one change, not a drag of them.
    void drawCardSaying(clipId, projectGeneration)
  },

  placeTitle: async (template, name, trackId, startFrame) => {
    const { project, notify } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked) return
    // Another project opened while this one waits: the title was for the project that was open (as placeLibraryAsset, Round 10).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation

    try {
      const slots = await window.forge.titleSlots(template)
      if (left()) return
      const texts = slots.map((slot) => slot.placeholder)
      const clipId = `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

      // A title placed now sits at the edge its template draws at (Round 5 item 8).
      const path = await window.forge.renderTitle({
        template,
        texts,
        clipId,
        width: project.settings.width,
        height: project.settings.height,
        pin: true
      })
      if (left()) return

      const asset = await window.forge.placeAsset(path, project.settings.fps)
      if (left()) return
      const fps = project.settings.fps
      const duration = Math.round(fps * 3)

      get().update((p) => {
        const slot = stackOverlay(p, trackId, startFrame, duration)
        return {
          ...slot.project,
          assets: [...slot.project.assets, { ...asset, name }],
          clips: [
            ...slot.project.clips,
            {
              id: clipId,
              assetId: asset.id,
              trackId: slot.trackId,
              start: slot.start,
              duration,
              inPoint: 0,
              volume: 1,
              transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
              color: { brightness: 0, contrast: 1, saturation: 1 },
              title: { template, texts, version: 1, pin: true }
            }
          ]
        }
      })
      get().revealClip(clipId)
    } catch (err) {
      if (!left()) notify(caughtError(err))
    }
  },

  /*
   * A store write first, the picture after (docs/POLISH.md Round 3, item 12),
   * as setSolid. It used to render with the words copied from the clip at the
   * call and write them only when the render came back: the box was put back
   * to the old words after every key (a letter lost, the caret at the end),
   * every key was an undo step, and a key in one line could write another
   * line's old words back. Now the line is written at once, from the clip as
   * it is in the recipe, and a run of typing in ONE line is one undo step (a
   * key per clip and line, alive TEXT_COALESCE_MS after the last key, as
   * setText's); the picture is drawn once the typing rests, from the latest
   * words.
   */
  setTitleText: (clipId, index, text) => {
    const clip = get().project.clips.find((c) => c.id === clipId)
    if (!clip?.title || clip.title.texts[index] === text) return
    const key = burstKey(`${clipId}:${index}`)
    inOneStep(key, () =>
      get().update((p) => ({
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId || !c.title) return c
          const texts = [...c.title.texts]
          texts[index] = text
          return { ...c, title: { ...c.title, texts } }
        })
      }))
    )
    drawCardWhenRests(clipId)
  },

  placeLibraryAsset: async (file, _name, trackId, startFrame, at) => {
    const { project, notify, projectGeneration: generation } = get()
    const track = project.tracks.find((t) => t.id === trackId)
    if (!track || track.locked) return

    try {
      /*
       * One pool item per Library file (fine-tuning Round 8 item 5).
       *
       * Main is always asked (it rasterises an SVG once and reuses that), and
       * what it answers is matched by PATH against the Library items already
       * in the pool: same kind, marked library, same file. The name is not
       * matched: an emoji's pool name never equalled the Library's, so every
       * drop added another copy, and a person's own file that shared a name
       * was placed instead. An older project's item named by a code is found
       * by its path and keeps its name. The name argument stays in the
       * signature for the drop handlers.
       *
       * The file and the clip go in with ONE update, so a first drop is one
       * undo step (Round 10, 10.12); the match is made inside it, so two quick
       * first drops still share one pool item.
       */
      const placed = await window.forge.placeAsset(file, project.settings.fps)
      // Another project opened while this one waited: the drop was for the project that was open.
      if (get().projectGeneration !== generation) return

      const clipId = `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
      get().update((p) => {
        const existing = p.assets.find((a) => a.library === true && a.kind === placed.kind && samePath(a.path, placed.path))
        const asset = existing ?? placed
        // A still has no natural length; three seconds reads as deliberate.
        const duration = asset.kind === 'image' ? Math.round(p.settings.fps * 3) : asset.durationFrames
        /*
         * A sticker or a prop is dropped ONTO something.
         *
         * Sliding it later would put the sticker on a different shot from the
         * one it was aimed at — the moment is the whole point of the gesture.
         */
        const slot = stackOverlay(p, trackId, startFrame, duration)
        return withPropSounds({
          ...slot.project,
          assets: existing ? slot.project.assets : [...slot.project.assets, placed],
          clips: [
            ...slot.project.clips,
            {
              id: clipId,
              assetId: asset.id,
              trackId: slot.trackId,
              start: slot.start,
              duration,
              inPoint: 0,
              /*
               * A clip sticker lands MUTED.
               *
               * 92% of the meme vault is at conversational loudness or louder,
               * and the sound is often the joke — so it ships (docs/STICKERS.md)
               * — but six stickers dropped onto a timeline is six people
               * talking at once, which is nobody's intent. The Sound row in the
               * inspector turns it up, and unmuting is one drag where muting
               * six would be six.
               */
              volume: asset.matte ? 0 : 1,
              // Small enough that its resizing box shows; a sound has no size.
              transform: asset.kind === 'audio' ? { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } : libraryTransform(at),
              color: { brightness: 0, contrast: 1, saturation: 1 }
            }
          ]
        }, [clipId])
      })
      // Stickers and props are adjusted the moment they land, so the thing
      // just dropped has to be the thing on screen.
      get().revealClip(clipId)
    } catch (err) {
      // A refusal is about the project the drop was made in, too.
      if (get().projectGeneration === generation) notify(caughtError(err))
    }
  },

  placePoolAsset: (assetId, trackId, startFrame, at) => {
    const { project, notify, aspect } = get()
    const asset = project.assets.find((a) => a.id === assetId)
    const track = project.tracks.find((t) => t.id === trackId)
    if (!asset || !track || track.locked) return
    if ((asset.kind === 'audio') !== (track.kind === 'audio')) {
      notify(asset.kind === 'audio' ? 'Sounds go on an audio track' : 'That belongs on a video track', 'info')
      return
    }

    const fps = project.settings.fps
    // A still has no natural length; three seconds reads as deliberate — the
    // same figure `placeLibraryAsset` uses, so a photo behaves the same
    // wherever it was dragged from.
    const duration = asset.kind === 'image' ? Math.round(fps * 3) : asset.durationFrames
    const clipId = `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

    // A Library sticker lands as the Library lands it: small, whole, a clip sticker muted (Round 10, 10.11).
    const sticker = isLibrarySticker(asset)

    const step = {}
    inOneStep(step, () => get().update((p) => {
      /*
       * Dropped ONTO a moment, so the time stays and the track climbs.
       *
       * Sliding it later would put it on a different shot from the one it was
       * aimed at, and the aim is the whole gesture.
       */
      const slot = stackOverlay(p, trackId, startFrame, duration)
      return withPropSounds({
        ...slot.project,
        clips: [
          ...slot.project.clips,
          {
            id: clipId,
            assetId,
            trackId: slot.trackId,
            start: slot.start,
            duration,
            inPoint: 0,
            volume: sticker && asset.matte ? 0 : 1,
            transform: sticker ? libraryTransform(at) : { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
            color: { brightness: 0, contrast: 1, saturation: 1 },
            crop: asset.kind === 'audio' || sticker ? undefined : solveCrop(asset, aspect)
          }
        ]
      }, [clipId])
    }))
    get().revealClip(clipId)
    printPlaced(clipId, step)
  },

  sendToBack: (clipId) => {
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      const video = p.tracks.filter((t) => t.kind === 'video')
      const bottom = video[0]
      if (!bottom) return p

      // Already there, or the floor is free at this moment: nothing to build.
      if (bottom.id === clip.trackId) return p
      const free = overlapsOn(p, bottom.id, clip.start, clip.duration, clipId).length === 0
      if (free && !bottom.locked) {
        return { ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, trackId: bottom.id } : c)) }
      }

      /*
       * The floor is taken, so build a new one under it.
       *
       * At the track ceiling there is nowhere to go, and shoving the clip onto
       * an occupied bottom track would hide whatever is already there — the
       * exact failure this is avoiding. Leaving it where it is at least keeps
       * both visible.
       */
      if (trackLimitReached(p)) return p
      const grown = addTrackTo(p, 'video', 'bottom')
      const floor = grown.tracks.filter((t) => t.kind === 'video')[0]
      if (!floor) return p
      return { ...grown, clips: grown.clips.map((c) => (c.id === clipId ? { ...c, trackId: floor.id } : c)) }
    })
  },

  bringToFront: (clipId) => {
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      const video = p.tracks.filter((t) => t.kind === 'video')
      const top = video[video.length - 1]
      if (!top || top.id === clip.trackId) return p

      const free = overlapsOn(p, top.id, clip.start, clip.duration, clipId).length === 0
      if (free && !top.locked) {
        return { ...p, clips: p.clips.map((c) => (c.id === clipId ? { ...c, trackId: top.id } : c)) }
      }
      if (trackLimitReached(p)) return p
      const grown = addTrackTo(p, 'video', 'top')
      const lanes = grown.tracks.filter((t) => t.kind === 'video')
      const ceiling = lanes[lanes.length - 1]
      if (!ceiling) return p
      return { ...grown, clips: grown.clips.map((c) => (c.id === clipId ? { ...c, trackId: ceiling.id } : c)) }
    })
  },

  applyDropIntent: (clipId, intent) => {
    const canvas = ASPECTS[get().aspect]
    const patch = dropPatch(intent, canvas)
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId
          ? {
              ...c,
              transform: patch.transform,
              mask: patch.mask ?? undefined,
              // Whatever mask this leaves is a new one; the old keys go with the old.
              keyframes: withoutMaskKeys(c.keyframes)
            }
          : c
      )
    }))
    if (patch.layer === 'back') get().sendToBack(clipId)
    else get().bringToFront(clipId)
  },

  setKeyframe: (clipId, property, frame, value, ease) => {
    // A followed crop's x and y are compiled, never stored (`storableKey`).
    if (!storableKey(property)) return
    let droppedMotion = false
    get().update((p) => ({
      ...p,
      clips: p.clips.map((original) => {
        if (original.id !== clipId) return original
        // Zoom keys and a camera move both scale the picture: the keys win here,
        // in the same history entry (shared/edit/camera.ts).
        const cleared = property === 'zoom' ? withoutMotionForZoom(original) : { clip: original, droppedMotion: false }
        droppedMotion = cleared.droppedMotion
        const c = cleared.clip
        const at = Math.max(0, Math.min(c.duration, Math.round(frame)))
        const existing = c.keyframes?.[property] ?? []
        // normaliseKeys keeps the later of two keys at one frame, so appending
        // is how a key is replaced.
        const next = normaliseKeys(
          [...existing, { frame: at, value, ...(ease ? { ease } : keepEase(existing, at)) }],
          c.duration
        )
        return { ...c, keyframes: { ...c.keyframes, [property]: next } }
      })
    }))
    if (droppedMotion) get().notify(MOVE_TAKEN_OFF, 'info')
  },

  setKeyframes: (clipId, property, keys) => {
    if (!storableKey(property)) return
    let droppedMotion = false
    get().update((p) => ({
      ...p,
      clips: p.clips.map((original) => {
        if (original.id !== clipId) return original
        const cleared =
          property === 'zoom' && keys.length > 0 ? withoutMotionForZoom(original) : { clip: original, droppedMotion: false }
        droppedMotion = cleared.droppedMotion
        const c = cleared.clip
        const next = normaliseKeys(keys, c.duration)
        const tracks = { ...c.keyframes, [property]: next }
        if (next.length === 0) delete tracks[property]
        return { ...c, keyframes: Object.keys(tracks).length > 0 ? tracks : undefined }
      })
    }))
    if (droppedMotion) get().notify(MOVE_TAKEN_OFF, 'info')
  },

  removeKeyframe: (clipId, property, frame) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        const kept = (c.keyframes?.[property] ?? []).filter((k) => k.frame !== Math.round(frame))
        const tracks = { ...c.keyframes, [property]: kept }
        if (kept.length === 0) delete tracks[property]
        return { ...c, keyframes: Object.keys(tracks).length > 0 ? tracks : undefined }
      })
    }))
  },

  clearKeyframes: (clipId, property) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        const tracks = { ...c.keyframes }
        delete tracks[property]
        return { ...c, keyframes: Object.keys(tracks).length > 0 ? tracks : undefined }
      })
    }))
  },

  /**
   * Text as a window onto the picture beneath it.
   *
   * The clip stays exactly where it is and keeps being editable — retype the
   * word and the fill follows it — but stops being drawn in its own right. The
   * picture underneath takes its shape instead.
   */
  fillWithClipBelow: (clipId) => {
    const { project, notify } = get()
    const shape = project.clips.find((c) => c.id === clipId)
    if (!shape) return

    const under = transitionBase(project, shape)
    if (!under || under.kind !== 'layer') {
      notify('Put this on a track above the picture you want showing through', 'info')
      return
    }

    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id === shape.id) return { ...c, matteOnly: true }
        if (c.id === under.clip.id) return { ...c, matte: { clipId: shape.id } }
        return c
      })
    }))
    notify('The picture below is showing through this shape', 'info')
  },

  releaseMatte: (clipId) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id === clipId) {
          const { matteOnly: _drop, ...rest } = c
          return rest
        }
        if (c.matte?.clipId === clipId) {
          const { matte: _also, ...rest } = c
          return rest
        }
        return c
      })
    }))
  },

  setTransform: (clipId, patch) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId ? { ...c, transform: { ...c.transform, ...patch } } : c
      )
    }))
  },

  setColor: (clipId, patch) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId
          ? { ...c, color: { ...DEFAULT_COLOR, ...c.color, ...patch } }
          : c
      )
    }))
  },

  /**
   * Lay this clip and the one under it out as a split screen.
   *
   * Both clips stay exactly where they are on the timeline and stay entirely
   * editable — all that changes is each one's box. Nothing is hidden and there
   * is no split-screen mode to leave: drag a panel, resize it, or set its
   * transform back to full frame and the split is gone.
   */
  splitWithClipBelow: (clipId, layout) => {
    const { project, notify } = get()
    const top = project.clips.find((c) => c.id === clipId)
    if (!top) return

    const under = transitionBase(project, top)
    if (!under || under.kind !== 'layer') {
      notify('Put this on a track above the clip you want beside it', 'info')
      return
    }

    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id === top.id) {
          return { ...c, transform: { ...c.transform, ...splitTransform(layout, 0) } }
        }
        if (c.id === under.clip.id) {
          return { ...c, transform: { ...c.transform, ...splitTransform(layout, 1) } }
        }
        return c
      })
    }))
    notify(
      layout === 'rows' ? 'Split — this one on top' : 'Split — this one on the left',
      'info'
    )
  },

  /**
   * Shrink this clip into a corner, over whatever is underneath.
   *
   * The reaction layout. `shape` picks the box and, for a circle or a rounded
   * frame, the mask that trims it — a mask is sized against the clip's own
   * stream rather than the canvas, so it travels with the inset when the inset
   * is moved.
   */
  makePip: (clipId, options) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip) return

    const canvas = ASPECTS[get().aspect]
    const settings = { ...DEFAULT_PIP, ...options }
    const transform = pipTransform({ ...settings, canvas })

    /*
     * The frame treatment, as a mask over the whole box.
     *
     * Half-extents of 0.5 cover the stream exactly, so the only thing the shape
     * does is round or oval the edges. A hard-cornered inset gets no mask at
     * all rather than a square one — a filter that changes nothing is a filter
     * paid for on every frame.
     */
    const mask: Mask | undefined =
      settings.shape === 'circle'
        ? {
            mode: 'reveal',
            blur: 0,
            shape: {
              kind: 'ellipse',
              x: 0.5,
              y: 0.5,
              width: 0.5,
              height: 0.5,
              rotation: 0,
              feather: 0.02,
              invert: false
            }
          }
        : settings.radius && settings.radius > 0
          ? {
              mode: 'reveal',
              blur: 0,
              shape: {
                kind: 'rectangle',
                x: 0.5,
                y: 0.5,
                width: 0.5,
                height: 0.5,
                rotation: 0,
                radius: settings.radius,
                feather: 0.01,
                invert: false
              }
            }
          : undefined

    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId
          ? // A new mask: the old one's keys would steer it.
            { ...c, transform: { ...c.transform, ...transform }, mask, keyframes: withoutMaskKeys(c.keyframes) }
          : c
      )
    }))
    notify('Picture in picture — drag it anywhere on the preview', 'info')
  },

  setMask: (clipId, mask) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        /*
         * Changing the mode or the kind keeps the animation — it is the same
         * mask. Removing it, or putting one on where there was none, does not:
         * leftover keys would steer whatever mask came next.
         */
        if (mask && c.mask) return { ...c, mask }
        return { ...c, mask, keyframes: withoutMaskKeys(c.keyframes) }
      })
    }))
  },

  setKey: (clipId, key) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        if (key) return { ...c, key: saneKey(key) }
        // Off means gone, not a key at zero: a stored key nobody sees would
        // still cost a split and a chromakey on every frame of the export.
        const { key: _off, ...rest } = c
        return rest
      })
    }))
  },

  setShadow: (clipId, shadow) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        const { shadow: _off, ...rest } = c
        const sane = shadow && saneShadow(shadow)
        return sane ? { ...c, shadow: sane } : rest
      })
    }))
  },

  setMaskShape: (clipId, patch) => {
    const playhead = get().playhead
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        // A shape patch on a clip with no mask yet would otherwise write a
        // half-built mask with no mode on it — withMaskEdit leaves it alone.
        // A number that is animated takes a key at the playhead instead.
        c.id === clipId ? withMaskEdit(c, patch, playhead - c.start) : c
      )
    }))
  },

  setMotion: (clipId, motion) => {
    let dropped = false
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        const result = withMotion(c, motion)
        dropped = result.droppedZoom
        return result.clip
      })
    }))
    if (dropped) get().notify('Zoom keyframes taken off — a camera move and zoom keys both scale the picture', 'info')
  },

  setSteady: (clipId, on) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        if (on) return { ...c, steady: true }
        // Off means gone, so a project that never used it saves as it did.
        const { steady: _off, ...rest } = c
        return rest
      })
    }))
  },

  animateMask: (clipId, on) => {
    const playhead = get().playhead
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => (c.id === clipId ? withMaskAnimation(c, on, playhead - c.start) : c))
    }))
  },

  chooseLut: async (clipId) => {
    const { notify } = get()
    try {
      const file = await window.forge.pickLut()
      if (!file) return
      const name = file.split(/[\\/]/).pop()?.replace(/\.cube$/i, '') ?? 'LUT'
      /*
       * 0.8 rather than 1.
       *
       * A look at full strength is the most common way a grade goes wrong, and
       * every tool that ships an intensity control defaults below the top of it.
       */
      get().setColor(clipId, { lut: { file, name, intensity: LOOK_STRENGTH } })
      notify(`${name} applied`, 'info')
    } catch (err) {
      notify(caughtError(err))
    }
  },

  filmstripPanels: DEFAULT_VISIBLE,
  setFilmstripPanels: (n) => set({ filmstripPanels: Math.max(2, Math.min(8, Math.round(n))) }),
  filmstripSeconds: 4,
  setFilmstripSeconds: (v) => set({ filmstripSeconds: Math.max(1, Math.min(15, v)) }),

  buildFilmstrip: () => {
    const { project, playhead, notify, filmstripPanels, filmstripSeconds } = get()
    // Synchronous, but another maker's await may be open: its result would wipe this strip (Round 7, item 2).
    const waits = buildRunning(get(), 'film-strip')
    if (waits !== null) {
      notify(buildWaitsLine(waits), 'info')
      return
    }
    const images = project.assets.filter(isPhoto)
    if (images.length === 0) {
      notify('Import some photos first', 'info')
      return
    }
    const track = buildTrack(project, 'video')
    if (!track) {
      notify('There is no video track to build onto', 'info')
      return
    }

    const duration = secondsToFrames(filmstripSeconds, project.settings.fps)
    const cleared = clearGenerated(project, FILMSTRIP_RULE)
    /*
     * The whole strip is one block over [playhead, playhead + its length), on
     * the first lane from the build track up with nothing there, or one added
     * at the top (Round 7, item 3): every panel starts at the playhead, so on a
     * busy lane they all sat on top of the person's footage.
     */
    const lane = freeVideoLane(cleared, playhead, playhead + duration, track)
    if (!lane) {
      notify(FILMSTRIP_NO_LANE, 'info')
      return
    }
    const panels = planFilmstrip(images, duration, { visible: filmstripPanels })
    const clips = filmstripClips(panels, lane.track.id, playhead, duration)
    get().update(() => ({ ...lane.project, clips: [...lane.project.clips, ...clips] }))
    notify(`${clips.length} panels sliding across ${filmstripSeconds}s`, 'info')
  },

  clearFilmstrip: () => get().update((p) => clearGenerated(p, FILMSTRIP_RULE)),

  /* ------------------------------------------------------- the grid split */

  gridPieces: 4,
  setGridPieces: (n) => set({ gridPieces: Math.max(2, Math.min(36, Math.round(n))) }),
  gridShape: 'square',
  setGridShape: (gridShape) => set({ gridShape }),
  gridOrder: 'random',
  setGridOrder: (gridOrder) => set({ gridOrder }),
  gridArrival: 'pop',
  setGridArrival: (gridArrival) => set({ gridArrival }),
  gridGap: 0,
  setGridGap: (gap) => set({ gridGap: Math.max(0, Math.min(0.3, gap)) }),
  gridTilt: 0,
  setGridTilt: (tilt) => set({ gridTilt: Math.max(0, Math.min(25, tilt)) }),
  // An eighth note, which is what the reference templates actually move at.
  // A whole beat looks right on paper and plays at half the speed.
  gridBeatsPerCell: 0.5,
  setGridBeatsPerCell: (beats) =>
    set({ gridBeatsPerCell: Math.max(0.25, Math.min(8, beats)) }),
  gridBuilding: false,

  clearGrid: () => get().update((p) => clearGenerated(p, GRID_RULE)),

  buildGrid: async (assetId) => {
    const {
      project,
      notify,
      playhead,
      gridPieces,
      gridShape,
      gridOrder,
      gridArrival,
      gridGap,
      gridTilt,
      gridBeatsPerCell
    } = get()

    // A second press while the first build is still analysing would clear the
    // first one's output halfway through writing it. The disabled button is not
    // enough on its own — the action is reachable from elsewhere.
    if (get().gridBuilding) return
    // Nor while another maker builds (Round 7, item 2).
    const waits = buildRunning(get(), 'grid')
    if (waits !== null) {
      notify(buildWaitsLine(waits), 'info')
      return
    }

    // Whichever photo they meant: the one asked for, the one selected, or the
    // only one there is. Same rule as the one-photo reel.
    const images = project.assets.filter(isPhoto)
    const selected = project.clips.find((c) => c.id === get().selectedClipId)?.assetId
    const photo =
      images.find((a) => a.id === assetId) ?? images.find((a) => a.id === selected) ?? images[0]
    if (!photo) {
      notify('Import a photo first — the grid is cut out of one picture', 'info')
      return
    }
    if (!photo.width || !photo.height) {
      notify('That photo has no size on it — try re-importing it', 'info')
      return
    }

    /*
     * The topmost lane, not the footage lane.
     *
     * The grid's pieces all overlap in time by design and are anchored where
     * the music starts — which is exactly where the beat-synced reel wants to
     * put its first shot. Sharing a lane, the reel's `findFreeSlot` walked past
     * the whole grid and displaced every shot several seconds late, off the
     * music it had just been cut to. On a single-track project this resolves to
     * the same lane and nothing changes.
     */
    const track =
      overlayTrackFor(project) ?? buildTrack(project, 'video')
    if (!track) {
      notify('There is no video track to build onto', 'info')
      return
    }

    const { width, height, fps } = project.settings
    const musicClip = songClip(project)

    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    set({ gridBuilding: true })
    try {
      /*
       * The music, when there is some.
       *
       * Unlike the reel, this rule does not require it. A grid on an even
       * cadence is still the effect — the beats make it land, they are not what
       * makes it exist — and refusing to build without a song would put a
       * feature behind a step nobody has taken yet.
       */
      let analysis = null
      let unread = false
      let startFrame = playhead
      let fromMusic = false
      if (musicClip) {
        const musicAsset = project.assets.find((a) => a.id === musicClip.assetId)
        if (musicAsset) {
          const startMs = framesToSeconds(musicClip.inPoint, fps) * 1000
          const endMs = framesToSeconds(musicClip.inPoint + musicClip.duration, fps) * 1000
          // Unread beats (no AI helper) are no beats: the even cadence, from where the music starts (R1).
          analysis = await readBeats(musicAsset.path, { startMs, endMs })
          if (left()) return
          unread = analysis === null
          // Beat times are relative to the analysed window, so the grid starts
          // where the music does rather than where the playhead happens to be.
          startFrame = musicClip.start
          fromMusic = true
        }
      }

      const { rows, cols } = gridFor(gridPieces, width / height)
      const pieces = planGridSplit({
        fps,
        source: { width: photo.width, height: photo.height },
        canvas: { width, height },
        spec: {
          ...DEFAULT_GRID,
          rows,
          cols,
          shape: gridShape,
          gap: gridGap,
          tilt: gridTilt
        },
        order: gridOrder,
        analysis,
        beatsPerCell: gridBeatsPerCell,
        startFrame
      })
      if (pieces.length === 0) {
        notify('Nothing to build — the grid came out empty', 'info')
        return
      }

      /*
       * The photograph and the lane are re-checked after the await.
       *
       * Analysing a track goes to the Python sidecar and can take seconds, and
       * nothing stops the user opening a different project while it runs. The
       * clear below already re-reads the current project — but the clips were
       * still being stamped with the asset id captured before the wait, so a
       * project swap wrote twenty clips pointing at an asset that project has
       * never heard of. It would not have failed loudly: saving is silent when
       * the file already has a path, and re-opening a project whose clips name
       * a missing asset throws rather than offering to relink.
       */
      const current = get().project
      if (
        !current.assets.some((a) => a.id === photo.id) ||
        !current.tracks.some((t) => t.id === track.id)
      ) {
        notify('The project changed while the music was being analysed — build it again')
        return
      }

      const cleared = clearGenerated(current, GRID_RULE)
      const clips = gridClips(pieces, track.id, photo.id, fps, gridArrival)
      get().update(() => ({ ...cleared, clips: [...cleared.clips, ...clips] }))
      // On the beat only when the planner had beats to land on (grid.ts: two or more).
      notify(
        analysis && analysis.beats.length >= 2
          ? `${clips.length} pieces, landing on the beat`
          : fromMusic
            ? `${clips.length} pieces from the music's start — ${tileBeatsLine(unread, get().helperStatus)}`
            : `${clips.length} pieces at the playhead`,
        'info'
      )
    } catch (err) {
      notify(caughtError(err))
    } finally {
      set({ gridBuilding: false })
    }
  },

  /* ------------------------------------------------------------- strips */

  stripLayout: 'vertical',
  setStripLayout: (stripLayout) => set({ stripLayout }),
  stripCount: DEFAULT_STRIP_COUNT,
  setStripCount: (n) => set({ stripCount: Math.max(2, Math.min(12, Math.round(n))) }),
  stripPerHit: 2,
  setStripPerHit: (n) => set({ stripPerHit: Math.max(1, Math.min(6, Math.round(n))) }),
  stripLook: 'flash',
  setStripLook: (stripLook) => set({ stripLook }),
  stripBeatsPerHit: DEFAULT_BEATS_PER_HIT,
  setStripBeatsPerHit: (beats) =>
    set({ stripBeatsPerHit: Math.max(0.25, Math.min(4, beats)) }),
  stripBursts: DEFAULT_BURST_RATE,
  setStripBursts: (rate) => set({ stripBursts: Math.max(0, Math.min(1, rate)) }),
  stripsBuilding: false,

  clearStrips: () => get().update((p) => clearGenerated(p, STRIP_RULE)),

  buildStrips: async () => {
    const {
      project,
      notify,
      playhead,
      stripLayout,
      stripCount,
      stripPerHit,
      stripLook,
      stripBeatsPerHit,
      stripBursts
    } = get()
    if (get().stripsBuilding) return
    // Nor while another maker builds (Round 7, item 2): its tile is hidden for 0.1, the rule is the same.
    const waits = buildRunning(get(), 'strips')
    if (waits !== null) {
      notify(buildWaitsLine(waits), 'info')
      return
    }

    /*
     * The shot the strips interrupt.
     *
     * Whatever is under the playhead, or failing that the first picture on the
     * timeline. The strips take that clip's OWN asset, so what flashes is a
     * treated copy of the shot rather than something unrelated cutting in — the
     * whole effect depends on the viewer recognising it as the same picture.
     *
     * So nothing the editor DREW is the shot (`drawsItself`, every self-drawn
     * kind at once, docs/CLIPS.md §6.4): a card's baked PNG is not a picture
     * the viewer recognises, and a graphic's asset has no file at all until
     * its bake lands, so strips cut from it would reach the export as thirty
     * clips of an empty path. tools/SourceLine.tsx `stripShotOf` states this
     * same rule on the panel's "Uses:" line; the two change together.
     */
    const videoTracks = project.tracks.filter((t) => t.kind === 'video')
    const candidates = project.clips.filter(
      (c) =>
        videoTracks.some((t) => t.id === c.trackId) &&
        !c.generatedBy &&
        !drawsItself(c) &&
        !c.adjustment
    )
    const base =
      candidates.find((c) => playhead >= c.start && playhead < c.start + c.duration) ??
      candidates.sort((a, b) => b.duration - a.duration)[0]
    if (!base) {
      notify('Put a shot on the timeline first — the strips flash over it', 'info')
      return
    }

    const asset = project.assets.find((a) => a.id === base.assetId)
    if (!asset?.width || !asset.height) {
      notify('That clip has no size on it — try re-importing the media', 'info')
      return
    }

    const overlay = overlayTrackFor(project)
    if (!overlay || overlay.id === base.trackId) {
      notify('Add a video track above the shot — the strips need a layer of their own', 'info')
      return
    }

    /*
     * The strips are cut out of what the shot is SHOWING, not out of the whole
     * file. A clip that has been reframed shows a rectangle of its source, and
     * strips measured against the file would be slices of pixels nobody can see.
     *
     * Read through `cropAt`, the one reader (render/crop.ts): the rectangle
     * the export really cuts, and on a clip that FOLLOWS its subject, the
     * crop on each flash's own frame — the followed crop moves shot by shot,
     * one size throughout. On a stacked two-up frame that is `cropAt`'s one
     * rectangle, the top half's position at the clip's full size (the
     * left-hand person), not the stacked picture: a strip is one rectangle of
     * the file and cannot be two.
     */
    const sourceSize = { width: asset.width, height: asset.height }
    const regionAt = (frame: number): CropRect =>
      base.crop || base.follow
        ? cropAt(project, base, sourceSize, frame - base.start).crop
        : { x: 0, y: 0, width: asset.width!, height: asset.height! }
    const region = regionAt(base.start)
    const { width, height, fps } = project.settings

    const musicClip = songClip(project)

    // Another project opened while this one waits: what follows was for the project that was open (projectGeneration).
    const generation = get().projectGeneration
    const left = (): boolean => get().projectGeneration !== generation
    set({ stripsBuilding: true })
    try {
      let analysis = null
      let unread = false
      if (musicClip) {
        const musicAsset = project.assets.find((a) => a.id === musicClip.assetId)
        if (musicAsset) {
          const startMs = framesToSeconds(musicClip.inPoint, fps) * 1000
          const endMs = framesToSeconds(musicClip.inPoint + musicClip.duration, fps) * 1000
          // Unread beats (no AI helper) are no beats: the even pace (R1).
          analysis = await readBeats(musicAsset.path, { startMs, endMs })
          if (left()) return
          unread = analysis === null
        }
      }

      const current = get().project
      if (
        !current.clips.some((c) => c.id === base.id) ||
        !current.tracks.some((t) => t.id === overlay.id)
      ) {
        notify('The timeline changed while the music was being analysed — build it again')
        return
      }

      /*
       * Beat times are measured from the music's own start, so the run is
       * anchored there and clipped to the shot: flashes over black after the
       * picture has ended are not an effect, they are a bug with a rhythm.
       */
      const anchor = musicClip ? musicClip.start : base.start
      const options = {
        fps,
        source: { width: region.width, height: region.height },
        canvas: { width, height },
        layout: stripLayout,
        count: stripCount,
        perHit: stripPerHit,
        look: stripLook,
        beatsPerHit: stripBeatsPerHit,
        burstRate: stripBursts,
        analysis,
        startFrame: anchor,
        durationFrames: Math.max(1, base.start + base.duration - anchor)
      }

      const flashes = planStrips(options).filter(
        (f) => f.startFrame >= base.start && f.startFrame < base.start + base.duration
      )
      if (flashes.length === 0) {
        notify('No room for any flashes over that shot', 'info')
        return
      }

      const cleared = clearGenerated(current, STRIP_RULE)
      const clips = stripClips(flashes, options, overlay.id, base.assetId).map((clip) => {
        // Back into the file's own coordinates, since the strips were measured
        // inside the shot's visible rectangle — the one on the flash's frame.
        const shown = regionAt(clip.start)
        return {
          ...clip,
          crop: {
            ...clip.crop!,
            x: clip.crop!.x + shown.x,
            y: clip.crop!.y + shown.y
          }
        }
      })
      get().update(() => ({ ...cleared, clips: [...cleared.clips, ...clips] }))
      // On the beat only when the planner had beats to flash on (strips.ts: two or more).
      notify(
        analysis && analysis.beats.length >= 2
          ? `${clips.length} flashes on the beat grid`
          : musicClip
            ? `${clips.length} flashes — ${tileBeatsLine(unread, get().helperStatus)}`
            : `${clips.length} flashes`,
        'info'
      )
    } catch (err) {
      notify(caughtError(err))
    } finally {
      set({ stripsBuilding: false })
    }
  },

  putBehindSubject: (clipId) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip) return
    const result = sandwich(project, clip)
    if (!result.frontClipId) {
      notify(result.reason ?? 'Could not put that behind the subject', 'info')
      return
    }
    get().update(() => result.project)
    notify('The photo is now two clips — its subject sits above the text', 'info')
  },

  removeSandwich: (frontClipId) => get().update((p) => unsandwich(p, frontClipId)),

  setVoice: (clipId, voice) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === clipId ? { ...c, ...(voice ? { voice: { id: voice } } : { voice: undefined }) } : c
      )
    }))
  },

  setClipSpeed: (clipId, speed, smoothSlow) => {
    // The rule itself lives in the shared layer, where it can be tested; this
    // is only the wiring.
    push((p) => withClipSpeed(p, clipId, speed, smoothSlow))
  },

  setClipDuration: (clipId, frames) => {
    const { fps } = get().project.settings
    const before = get().project
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      /*
       * A hand edit stops at the clip after it on its track (Round 4 item 4).
       * Here and not in withClipDuration, which setPaper's retime shares: a
       * clippings run is never cut short of its pages.
       */
      const next = withClipDuration(p, clipId, Math.min(Math.round(frames), clip.duration + roomAround(p, [clipId]).after))
      const resized = next.clips.find((c) => c.id === clipId)
      // A write that changes nothing is no edit: no undo step.
      if (!resized || resized.duration === clip.duration) return p
      if (!clip.graphic) return next
      // A graphic's seconds and exit fade follow its length, as when its edge is dragged (trimClipEnd; Round 10, 10.4).
      return { ...next, clips: next.clips.map((c) => (c.id === clipId ? graphicTrimmed(resized, clip, fps) : c)) }
    })
    const after = get().project
    if (after !== before) sayHeld(before, clipId)
    if (after !== before && after.clips.find((c) => c.id === clipId)?.graphic) rebakeWhenTrimRests(clipId, () => get().rebakeGraphic(clipId))
  },

  setClipVolume: (clipId, volume) => {
    // The one ceiling, shared with the export and the preview's mixer.
    const clamped = clampGain(volume)
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        // Moving the fader up is unmuting, as it was when Mute wrote 0; but not of a sound its Vocals and Music are playing.
        if (clamped > 0 && c.muted && !quietBySplit(p, clipId)) {
          const { muted: _unmuted, ...rest } = c
          return { ...rest, volume: clamped }
        }
        return { ...c, volume: clamped }
      })
    }))
  },

  moveVolumeLine: (was, travel) => {
    const { project, volumePart } = get()
    const now = project.clips.find((c) => c.id === was.id)
    const line = was.keyframes?.volume
    // As in pullPart: the line worked out from `was` may not be this clip's any more.
    if (!now || !line || !sameStretchOfSound(was, now)) return
    const moved = moveStretch(was, WHOLE_LINE, travel, 0)
    const heard = travel !== 0 && moved.some((k) => k.value > 0)
    if (volumePart?.clipId === was.id) {
      set({ volumePart: { ...volumePart, own: ownAfterLevel(was, travel, ownOn(line, volumePart.own)) } })
    }
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== was.id) return c
        const { muted: _muted, ...rest } = c
        // Unmuted as the fader does it (above); slid back to where it began, the clip is muted again.
        const quiet = was.muted && (!heard || quietBySplit(p, was.id))
        return { ...rest, ...(quiet ? { muted: true } : {}), keyframes: { ...c.keyframes, volume: moved } }
      })
    }))
  },

  toggleClipMute: (clipId) => {
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      return {
        ...p,
        clips: p.clips.map((c) => {
          if (c.id !== clipId) return c
          if (!clipMuted(c)) return { ...c, muted: true }
          const { muted: _unmuted, ...rest } = c
          const flatZero = (c.volume ?? 1) === 0 && (c.keyframes?.volume?.length ?? 0) === 0
          return flatZero ? { ...rest, volume: 1 } : rest
        })
      }
    })
    sayPlayingToo(clipId)
  },

  setFade: (clipId, edge, frames) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        const key = edge === 'in' ? 'fadeIn' : 'fadeOut'
        const other = edge === 'in' ? c.fadeOut ?? 0 : c.fadeIn ?? 0
        /*
         * A fade stops where the other one starts.
         *
         * Clamping here rather than only in `clipFades` means the drag itself
         * stops at the right place: without it the handle keeps following the
         * pointer while the sound stops changing, which reads as the control
         * having broken.
         */
        const room = Math.max(0, c.duration - other)
        const value = Math.max(0, Math.min(room, Math.round(frames)))
        if (value === 0) {
          const { [key]: _cleared, ...rest } = c
          return rest as typeof c
        }
        return { ...c, [key]: value }
      })
    }))
  },

  setLoudness: (lufs) => {
    get().update((p) => {
      if (lufs === undefined) {
        const { loudness: _off, ...settings } = p.settings
        return { ...p, settings }
      }
      /*
       * Rejected rather than clamped. A target outside the sane band is not a
       * loudness the user meant and quietly moving it to the nearest one that
       * is would leave the panel showing a number the export does not use.
       */
      if (!isLoudnessTarget(lufs)) return p
      return { ...p, settings: { ...p.settings, loudness: lufs } }
    })
  },

  crossfadeWithPrevious: (clipId, frames) => {
    const { project, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip) return
    const room = maxCrossfadeFrames(project, clip)
    if (room <= 0) {
      /*
       * Silently doing nothing is how the transition drop used to fail, and it
       * read as the whole feature being broken rather than as this particular
       * clip having nothing to cross into.
       */
      notify(
        clipBefore(project, clip)
          ? 'These two clips are too short to cross over'
          : 'A crossfade needs a clip before it on the same track',
        'info'
      )
      return
    }
    const want = frames ?? defaultFadeFrames(project.settings.fps)
    push((p) => crossfadeAt(p, clipId, Math.min(want, room)), clipId)
  },

  setPath: (clipId, path) => {
    get().update((p) => ({
      ...p,
      clips: p.clips.map((c) => {
        if (c.id !== clipId) return c
        if (!path || path.length === 0) {
          const { path: _dropped, ...rest } = c
          return rest
        }
        return { ...c, path }
      })
    }))
  },

  addWaypoint: (clipId) => {
    const { project, playhead, notify } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip) return
    const frame = playhead - clip.start
    if (frame < 0 || frame > clip.duration) {
      notify('Move the playhead over the clip first', 'info')
      return
    }
    // Whatever the clip is doing right now becomes the waypoint: its path
    // position if it has one, otherwise its resting offset.
    const at = clip.path ? pathAt(clip.path, frame, clip.duration) : null
    const point = {
      frame,
      x: at?.x ?? clip.transform?.x ?? 0,
      y: at?.y ?? clip.transform?.y ?? 0
    }
    get().setPath(clipId, normalisePath([...(clip.path ?? []), point], clip.duration))
  },

  setSourceRange: (clipId, inPoint, outPoint, handle) => {
    get().update((p) => {
      const clip = p.clips.find((c) => c.id === clipId)
      if (!clip) return p
      const asset = p.assets.find((a) => a.id === clip.assetId)
      if (!asset) return p

      // A held frame shows one frame of footage however long it is held: no range to pick.
      if (clip.hold) return p
      let start = Math.max(0, Math.min(Math.round(inPoint), asset.durationFrames - 1))
      const end = Math.max(start + 1, Math.min(Math.round(outPoint), asset.durationFrames))
      // The range is source frames; the clip's length is that range at its own speed or ramp (Round 4 item 7).
      let duration = durationForSource({ ...clip, inPoint: start }, end - start, asset)
      /*
       * Applied last, in timeline frames: the clip stops at the clip after it
       * on its track (Round 4 item 4). The out handle lowers the out point;
       * the in handle (named by its caller, which holds the range's end
       * from the press) raises the in point.
       */
      const most = clip.duration + roomAround(p, [clipId]).after
      if (duration > most) {
        const inHandle = handle === 'in'
        duration = most
        if (inHandle) start = Math.max(0, end - sourceFramesFor({ ...clip, duration }))
      }
      if (start === clip.inPoint && duration === clip.duration) return p
      return {
        ...p,
        // The clip keeps its timeline position; only which part of the source it
        // shows changes.
        clips: p.clips.map((c) =>
          c.id === clipId ? { ...c, inPoint: start, duration } : c
        )
      }
    })
  },

  slideMoment: (clipId, inPoint) =>
    get().update((p) => {
      const asset = p.assets.find((a) => a.id === p.clips.find((c) => c.id === clipId)?.assetId)
      return slideMoment(p, clipId, inPoint, asset && get().videoCuts[cutsKey(asset)]?.ends)
    }),

  setTransition: (clipId, transitionId, durationFrames) => {
    // Mask wipes come from the asset library and are not in the built-in table,
    // so a missing definition is not a reason to refuse.
    const definition = transitionById(transitionId)
    // By hand: the clip before plays longer and nothing moves where it can
    // (Round 4 item 11, `handTransition`); the automations anchor their own.
    push((p) => handTransition(p, clipId, transitionId, durationFrames ?? definition?.defaultFrames ?? 14), clipId)
  },

  clearTransition: (clipId) => push((p) => clearHandTransition(p, clipId), clipId),

  addTrack: (kind) => get().update((p) => addTrackTo(p, kind)),

  removeTrack: (trackId) => {
    get().update((p) => removeTrackFrom(p, trackId))
    set((s) => ({
      selectedClipId:
        s.project.clips.some((c) => c.id === s.selectedClipId) ? s.selectedClipId : null
    }))
  },

  toggleTrackMuted: (trackId) =>
    get().update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t))
    })),

  toggleTrackSolo: (trackId) =>
    get().update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        if (t.id !== trackId) return t
        // Absent rather than false when off, so an untouched project
        // serialises exactly as it did before solo existed.
        if (t.solo) {
          const { solo: _off, ...rest } = t
          return rest
        }
        return { ...t, solo: true }
      })
    })),

  toggleTrackDialogue: (trackId) =>
    get().update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => {
        if (t.id !== trackId || t.kind !== 'audio') return t
        if (t.dialogue) {
          const { dialogue: _off, ...rest } = t
          return rest
        }
        return { ...t, dialogue: true }
      })
    })),

  detachAudio: (clipId) => {
    const result = detachAudioFrom(get().project, clipId)
    if (!result.ok) {
      get().notify(detachRefusalMessage(result.reason), 'info')
      return
    }
    get().update(() => result.project)
    // Selected, so the next thing done — dragging it, trimming it — is to the
    // sound that was just made rather than to the picture it came off.
    get().select(result.audioClipId)
  },

  reattachAudio: (clipId) => {
    get().update((p) => reattachAudioTo(p, clipId))
    sayPlayingToo(clipId)
  },

  // Printed dots (printing.ts).
  ...createPrinting({ get, set, inOneStep, stepNow: () => activeRunKey, whenFree: () => new Promise((resolve) => whenNoGroup(() => resolve())), land: (write, changed) => set((s) => ({ project: write(s.project), ...(changed ? { dirty: true } : {}) })) }),

  // The person finder's own press (personFinder.ts).
  ...createPersonFinder({
    get, set,
    ended: (here) => {
      if (here) get().cutPosterVideosAgain()
      posterPictures.resume()
    }
  }),
  // My video (talk.ts).
  ...createTalk({
    get, set, inOneStep,
    stepNow: () => activeRunKey,
    whenFree: () => new Promise((resolve) => whenNoGroup(() => resolve())),
    held: () => pendingSnapshot !== null,
    closeUp: (edit) => {
      const { project } = get()
      let all = project
      push((p) => {
        const closed = edit(p)
        all = closed.all
        return closed.after
      }, undefined, () => all)
      const was = new Map(project.clips.map((c) => [c.id, c.graphic?.version]))
      for (const c of get().project.clips) if (c.graphic && was.get(c.id) !== c.graphic.version) rebakeWhenTrimRests(c.id, () => get().rebakeGraphic(c.id))
    },
    land: (write) => set({ project: write(get().project), dirty: true }),
    waits: () => {
      const other = narrationWaits(get(), 'video')
      return other === null ? null : buildWaitsLine(other)
    },
    draw: (solidClipIds, textClipIds) => void drawLaid(solidClipIds, textClipIds)
  }, posterPictures),
  // My words, my photos (posters.ts).
  ...createPosters({
    pictures: posterPictures,
    get, set, inOneStep,
    stepNow: () => activeRunKey,
    whenFree: () => new Promise((resolve) => whenNoGroup(() => resolve())),
    land: (write) => set({ project: write(get().project), dirty: true }),
    landSound: (write) => set((s) => ({ project: withSoundLevels(write(s.project), s.project), dirty: true })),
    waits: () => {
      const other = narrationWaits(get(), 'words')
      return other === null ? null : buildWaitsLine(other)
    },
    draw: (solidClipIds, textClipIds) => void drawLaid(solidClipIds, textClipIds),
    askDivision: async (line) => {
      const request = divideAsk(line)
      if (!request) return null
      const late = new AbortController()
      const timer = setTimeout(() => late.abort(), DIVIDE_WITHIN_MS)
      try {
        const answer = answerOf(await askStructured(stoppableComplete(late.signal), request))
        return 'value' in answer ? readDivision(line, answer.value) : null
      } finally {
        clearTimeout(timer)
      }
    },
    lookAtPhotos: async (photos, told, looking, signal) => {
      let failed: { err: unknown } | null = null
      const slots = photos.map((assetId): Slot => ({ id: assetId, assetId, kind: 'image', label: '', note: '', speech: '', seconds: null, frames: null }))
      // The looks are the Director's too, and no product is known here.
      await get().seeSlots(slots, { product: 'not named', language: 'English' }, signal, { model: modelNow(get().directorStatus, get().directorConfig), told, looking, failed: (err) => (failed = { err }) })
      if (failed) throw (failed as { err: unknown }).err
    },
    askModel: async (request, signal) => {
      const late = new AbortController()
      const timer = setTimeout(() => late.abort(), PHOTO_WITHIN_MS)
      try {
        const answer = answerOf(await askStructured(stoppableComplete(AbortSignal.any([signal, late.signal])), request))
        return 'value' in answer ? answer.value : null
      } finally {
        clearTimeout(timer)
      }
    }
  }),

  splitting: null,
  splitVocals: async (clipId) => {
    const { project, notify, splitModel: model, selectedClipIds: selected } = get()
    if (get().splitting) {
      notify(SPLIT_BUSY, 'info')
      return
    }
    const offer = splitOffer(project, clipId)
    if (!offer) return
    if (!offer.ok) {
      notify(offer.why, 'info')
      return
    }
    if (!helperCan(get().helperStatus, SIDECAR_METHODS.split)) {
      get().openSettingsAt('helper')
      return
    }
    // Not known yet, so no size was shown: nothing may be fetched on this press.
    if (!model) return

    const { ask } = offer
    const id = freshId('split')
    const mine = (): boolean => splitRun === id
    splitRun = id
    set({ splitting: { stage: model.present ? 'split' : 'model', progress: null } })
    const stopListening = window.forge.onSplitProgress((update) => {
      if (update.id === id && mine()) set({ splitting: { stage: update.stage, progress: update.progress } })
    })
    try {
      if (!model.present) {
        const got = await window.forge.splitModel({ download: true, id })
        set({ splitModel: got })
        if (!mine()) return
        if (!got.present) {
          notify(SPLIT_NOT_FETCHED)
          return
        }
        set({ splitting: { stage: 'split', progress: null } })
      }
      const files = await window.forge.splitVocals({ id, path: ask.path, startMs: ask.startMs, endMs: ask.endMs })
      // After a drag that is held, as its own undo step; the strip and its X stay until then. In a project
      // opened meanwhile the run is over (New and Open stop it), so nothing lands there either.
      await new Promise<void>((resolve) =>
        whenNoGroup(() => {
          if (mine()) landVocals(clipId, ask, files, selected)
          resolve()
        })
      )
    } catch (err) {
      if (!mine()) return
      notify(caughtError(err, 'split vocals'))
      // Its file may have been damaged and removed: asked again, so the next press says the size and gets it.
      void get().refreshSplitModel()
    } finally {
      stopListening()
      if (mine()) {
        splitRun = null
        set({ splitting: null })
      }
    }
  },

  stopSplit: () => {
    const id = splitRun
    if (id === null) return
    splitRun = null
    set({ splitting: null })
    void window.forge.cancelSplit({ id }).catch(() => undefined)
  },

  setRecording: (recording) => set({ recording }),

  placeVoiceOver: async (trackId, path, startFrame) => {
    const { project, notify } = get()
    // A take is the person's own recording, not something the app brought: placeAsset marks all it places (docs/BETA.md R2 item 2).
    const { library: _placed, ...asset } = await window.forge.placeAsset(path, project.settings.fps)
    const result = placeTakeOn(get().project, trackId, asset, startFrame)
    if (!result) {
      notify('There is no room for another audio track — the take is saved in the media pool')
      get().update((p) => ({ ...p, assets: [...p.assets, asset] }))
      return
    }
    get().update(() => result.project)
    get().select(result.clipId)
  },

  toggleTrackHidden: (trackId) =>
    get().update((p) => ({
      ...p,
      tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, hidden: !t.hidden } : t))
    })),

  setCaptionStyle: (styleId) =>
    get().update((p) => {
      /*
       * A preset resets the typography and keeps the look.
       *
       * Overrides mostly belong to the preset they were made against — a font
       * size chosen for Bold Centre means nothing on Clean — so carrying them
       * across produces styles nobody chose. The look and the animation are the
       * exception, and deliberately so: a style is a recipe and a preset is a
       * layout, kept independent everywhere else in the app. Wiping them made
       * picking a preset silently throw away the two choices most likely to
       * have been made on purpose.
       */
      const { textStyleId, animationId } = (p.captions.overrides ?? {}) as {
        textStyleId?: string
        animationId?: string
      }
      const kept: Record<string, unknown> = {}
      if (textStyleId !== undefined) kept.textStyleId = textStyleId
      if (animationId !== undefined) kept.animationId = animationId
      return { ...p, captions: { ...p.captions, styleId, overrides: kept } }
    }),

  setCaptionOverride: (key, value) =>
    get().update((p) => {
      /*
       * Choosing "None" removes the override rather than storing undefined.
       *
       * Both style pickers report "None" as undefined, and writing that under
       * the key left it present-but-empty — so `hasOverrides` stayed true and
       * the Reset button sat permanently lit for a caption that had been reset
       * back to its preset already.
       */
      const next = { ...(p.captions.overrides ?? {}) }
      if (value === undefined) delete next[key]
      else next[key] = value
      /*
       * The animation's "None" on a preset that moves by itself (fine-tuning
       * Round 5, item 9): Kinetic is `animated`, and with no animationId
       * line.ts gives it the word pop, so removing the key changed nothing.
       * There None writes `animated: false`, which still Kinetic keeps; on a
       * preset that is still already (Pop, Clean, Bold centre) it writes
       * nothing new, so Reset is not lit by it. A picked animation removes
       * that key again, so the pick is what moves. Not carried to another
       * preset (`setCaptionStyle`): picking Kinetic again brings its motion back.
       */
      if (key === 'animationId') {
        if (value !== undefined) delete next.animated
        else if (styleById(p.captions.styleId).animated) next.animated = false
      }
      return { ...p, captions: { ...p.captions, overrides: next } }
    }),

  clearCaptionOverrides: () =>
    get().update((p) => ({ ...p, captions: { ...p.captions, overrides: {} } })),

  setCaptionsEnabled: (enabled) =>
    get().update((p) => ({ ...p, captions: { ...p.captions, enabled } })),

  /*
   * 'style' is written as no field at all, so turning Smart placement off
   * leaves the project as one saved before it existed (shared/timeline.ts
   * CaptionSettings: absent is the style's).
   */
  setCaptionPlacement: (placement) =>
    get().update((p) => {
      const { placement: _was, ...captions } = p.captions
      return { ...p, captions: placement === 'smart' ? { ...captions, placement } : captions }
    }),

  /*
   * Smart placement's twin: one look is written as no field at all, so
   * turning looks off leaves the project as one saved before they existed
   * (shared/timeline.ts CaptionSettings: absent is one look). A value that is
   * not one of the two is one look too. Unchanged writes nothing, so it costs
   * no undo step and does not dirty the project.
   */
  setCaptionLooks: (looks) => {
    const next = isCaptionLooks(looks) ? looks : undefined
    if (get().project.captions.looks === next) return
    get().update((p) => {
      const { looks: _was, ...captions } = p.captions
      return { ...p, captions: next ? { ...captions, looks: next } : captions }
    })
  },

  /*
   * The graphic style's two setters (docs/CLIPS.md §6.5), the captions' twins.
   * A project with no `graphics` is 'clean' with sounds on (timeline.ts), so
   * the first write spells that out and changes nothing else. Values are
   * stored as given and guarded on read, by `resolveGraphicStyle`, as the
   * caption overrides are by `resolveStyle`. A change rebakes every graphic
   * clip through `rebakeGraphic` (§6.5's UI, `rebakeGraphicClips`).
   */
  setGraphicsStyle: (styleId) => {
    const before = get().project
    get().update((p) => {
      /*
       * A preset resets the rest and keeps the text style and the accent
       * colour (§6.5's UI: "Picking a preset keeps `textStyleId` and the
       * accent"), for setCaptionStyle's reason above: the two choices most
       * likely made on purpose.
       */
      const was = p.graphics?.overrides ?? {}
      const kept: Record<string, unknown> = {}
      if (was.textStyleId !== undefined) kept.textStyleId = was.textStyleId
      if (was['palette.accent'] !== undefined) kept['palette.accent'] = was['palette.accent']
      // The same preset again with nothing to reset is no change: no undo step, no rebake.
      if (p.graphics?.styleId === styleId && Object.keys(was).length === Object.keys(kept).length) return p
      return { ...p, graphics: { sound: true, ...p.graphics, styleId, overrides: kept } }
    })
    if (get().project !== before) rebakeGraphicClips(get)
  },

  setGraphicsOverride: (key, value) => {
    const before = get().project
    get().update((p) => {
      // Undefined removes the key, as setCaptionOverride does, so a reset leaves no empty override behind.
      const was = p.graphics?.overrides ?? {}
      // Removing a key that is not there, or setting the value it has, is no change: no undo step, no rebake.
      if (value === undefined ? !(key in was) : Object.is(was[key], value)) return p
      const next = { ...was }
      if (value === undefined) delete next[key]
      else next[key] = value
      return {
        ...p,
        graphics: { styleId: CLEAN_GRAPHIC_STYLE.id, sound: true, ...p.graphics, overrides: next }
      }
    })
    // After the control rests: the accent colour's well writes on every move of the picker.
    if (get().project !== before) rebakeGraphicClipsWhenRest(get)
  },

  setPropSounds: (on) => get().update((p) => setPropSounds(p, on)),

  setGraphicSounds: (on) => {
    // The library as the Director reads it (soundPackFor): with none installed, true places nothing, with the one note.
    const { catalog, root } = useCatalog.getState()
    const notes: string[] = []
    // One update, so one undo step, whichever way.
    get().update((p) => {
      if (!on) return silenceGraphics(p)
      const out = soundAllGraphics(p, soundPackFor(catalog, root))
      notes.push(...out.notes)
      return out.project
    })
    for (const note of notes) get().notify(note, 'info')
  },

  findingGraphics: null,
  findingGraphicsPart: null,
  lastGraphics: null,

  stopFindGraphics: () => {
    graphicsStop?.abort()
  },

  cancelReframe: (assetId) => {
    const id = get().reframe.pending[assetId]
    if (id) void window.forge.cancelRender(id)
  },

  findGraphics: async (clipId) => {
    const { notify } = get()
    // One run at a time: the second press is refused, not queued (its answer would land over the first's).
    if (get().findingGraphics !== null) {
      notify(GRAPHICS_BUSY_NOTE, 'info')
      return
    }
    const asked = get().project
    const clip = asked.clips.find((c) => c.id === clipId)
    if (!clip) return
    // No transcript, or no word of it shown: nothing to ask, so nothing is cleared and no run is recorded.
    if (!holdsSpeech(asked, clip)) {
      notify(GRAPHICS_NO_SPEECH_NOTE, 'info')
      return
    }
    // This run's own Stop (Round 7, item 12): every wait ends at once, and nothing lands.
    const stop = new AbortController()
    graphicsStop = stop
    const { signal } = stop
    set({ findingGraphics: clipId, findingGraphicsPart: null })
    try {
      const run = await askGraphicsPass(asked, [clip], undefined, {
        signal,
        onPart: (at, of) => {
          if (!signal.aborted) set({ findingGraphicsPart: { at, of } })
        }
      })
      // Stopped as the last answer came in: dropped all the same.
      if (signal.aborted) {
        notify(GRAPHICS_STOPPED, 'info')
        return 'stopped'
      }
      // Removed while the ask was out: nothing lands, nothing is recorded.
      if (!get().project.clips.some((c) => c.id === clipId)) {
        notify(GRAPHICS_CLIP_GONE_NOTE)
        return
      }
      const { catalog, root } = useCatalog.getState()
      const sounds = soundPackFor(catalog, root)
      let landed: ReturnType<typeof replaceClipGraphics> | null = null
      const through = footageShownThroughGraphic(get())
      // ONE update: the clip's old Clip-it graphics, their sounds and proposals out, the run's in.
      get().update((p) => {
        landed = replaceClipGraphics(p, clipId, run.pair.kept, { fps: p.settings.fps, sounds })
        return landed.project
      })
      // Found again through one of this clip's own graphics, which the run replaced: its words and the new list stay on screen.
      if (through === clipId) keepWordsOn(get, through)
      const done = landed as ReturnType<typeof replaceClipGraphics> | null
      if (!done) return
      const drops = [...run.pair.settled.drops, ...graphicDropsOf(done.cleared, run.pair.kept, [clipId], done.problems)]
      const record = decisionForGraphics({ ...run.pair.settled, drops }, run.model)
      const all = [...run.notes, ...run.pair.settled.dropped.map((p) => p.message), ...done.problems.map((p) => p.message)]
      // A dropped graphic is its own row (with Add), not a note as well: the rows are `drops`, each with its reason.
      const notes = all.filter((m) => !m.startsWith(DROPPED_GRAPHIC_HEAD))
      set((s) => ({
        decisions: [...s.decisions, record],
        lastGraphics: { clipId, notes, drops, model: record.model?.id ?? 'baseline' }
      }))
      for (const id of done.clipIds) void get().rebakeGraphic(id)
      const waiting = (done.project.graphicProposals ?? []).filter((g) => g.clipId === clipId && g.rule === CLIPS_GRAPHIC_RULE).length
      notify(graphicsRunNote(done.clipIds.length, waiting, all.length), 'info')
    } catch (err) {
      // A Stop is no failure: said once, nothing logged.
      if (signal.aborted) {
        notify(GRAPHICS_STOPPED, 'info')
        return 'stopped'
      }
      notify(caughtError(err))
    } finally {
      if (graphicsStop === stop) graphicsStop = null
      set({ findingGraphics: null, findingGraphicsPart: null })
    }
  },

  keepGraphic: (proposalId) => {
    const { catalog, root } = useCatalog.getState()
    const sounds = soundPackFor(catalog, root)
    let kept: ReturnType<typeof keepProposal> | null = null
    get().update((p) => {
      kept = keepProposal(p, proposalId, { fps: p.settings.fps, sounds })
      return kept.project
    })
    const out = kept as ReturnType<typeof keepProposal> | null
    if (!out) return null
    if (out.refused !== null) {
      get().notify(out.refused, 'info')
      return out.refused
    }
    for (const id of out.clipIds) void get().rebakeGraphic(id)
    return null
  },

  addDroppedGraphic: (index) => {
    const last = get().lastGraphics
    const drop = last?.drops[index]
    if (!last || !drop) return null
    const { catalog, root } = useCatalog.getState()
    const sounds = soundPackFor(catalog, root)
    let added: ReturnType<typeof addDropped> | null = null
    get().update((p) => {
      added = addDropped(p, drop, { fps: p.settings.fps, sounds })
      return added.project
    })
    const out = added as ReturnType<typeof addDropped> | null
    if (!out) return null
    const mark = (patch: Partial<ShownDrop>): void =>
      set((s) =>
        s.lastGraphics === last
          ? { lastGraphics: { ...last, drops: last.drops.map((d, i) => (i === index ? { ...d, ...patch } : d)) } }
          : {}
      )
    if (out.refused !== null) {
      mark({ refused: out.refused })
      get().notify(out.refused, 'info')
      return out.refused
    }
    const { refused: _gone, ...rest } = drop
    set((s) =>
      s.lastGraphics === last
        ? { lastGraphics: { ...last, drops: last.drops.map((d, i) => (i === index ? { ...rest, addedAs: out.clipIds[0] } : d)) } }
        : {}
    )
    for (const id of out.clipIds) void get().rebakeGraphic(id)
    return null
  },

  addGraphicFromWords: (clipId) => {
    const pick = wordsPickOf(get().project, get().clipRun, clipId)
    if (!pick) return null
    const { catalog, root } = useCatalog.getState()
    const sounds = soundPackFor(catalog, root)
    let result: ReturnType<typeof graphicFromWords> | null = null
    get().update((p) => {
      result = graphicFromWords(p, clipId, pick, { fps: p.settings.fps, sounds })
      return result.outcome === 'added' ? result.project : p
    })
    const out = result as ReturnType<typeof graphicFromWords> | null
    if (!out) return null
    if (out.outcome === 'added') {
      for (const id of out.clipIds) void get().rebakeGraphic(id)
      return null
    }
    if (out.outcome === 'listed') {
      const note = out.drop.add ? FROM_WORDS_LISTED_NOTE : FROM_WORDS_NOT_ADDED_NOTE
      const row: ShownDrop = { ...out.drop, refused: note }
      set((s) => {
        const last = s.lastGraphics !== null && s.lastGraphics.clipId === clipId ? s.lastGraphics : { clipId, notes: [], drops: [], model: BY_HAND_MODEL }
        // Pressed again on the same refused words: the row already listed (and not placed) is marked again, not listed twice.
        // "Not placed" as the tile reads it (TranscriptGraphics.tsx): never added, or added and its clip since gone (an
        // undo, a Drop), which is the row the tile shows again. Read as `addedAs === undefined` alone, Add, Undo and a
        // second press listed the same refusal twice (seen on the harness page, 2026-11-15).
        const clips = s.project.clips
        const listed = (d: ShownDrop): boolean => d.addedAs === undefined || !clips.some((c) => c.id === d.addedAs)
        const same = last.drops.findIndex(
          (d) => listed(d) && d.clipId === row.clipId && d.template === row.template && d.text === row.text && d.reason === row.reason
        )
        const drops = same >= 0 ? last.drops.map((d, i) => (i === same ? { ...d, refused: note } : d)) : [...last.drops, row]
        return { lastGraphics: { ...last, drops } }
      })
      get().notify(fromWordsListedToast(out.drop.reason), 'info')
      return note
    }
    const note = out.outcome === 'refused' ? out.reason : out.note
    get().notify(note, 'info')
    return note
  },

  dropGraphic: (id) => {
    const { catalog, root } = useCatalog.getState()
    const sounds = soundPackFor(catalog, root)
    const through = footageShownThroughGraphic(get())
    get().update((p) => withoutGraphic(p, id, sounds).project)
    set((s) => ({
      selectedClipId: s.selectedClipId === id ? null : s.selectedClipId,
      selectedClipIds: s.selectedClipIds.filter((c) => c !== id)
    }))
    // The selected graphic dropped from its own row in the list: the footage clip it was over is selected, so the list stays.
    keepWordsOn(get, through)
  },

  clearGraphics: () => {
    const { catalog, root } = useCatalog.getState()
    const sounds = soundPackFor(catalog, root)
    // One update: the Clear, then the sounds it leaves out of place put back (resoundAfterClear).
    const through = footageShownThroughGraphic(get())
    get().update((p) => {
      const after = clearGraphicsOf(p)
      return after === p ? p : resoundAfterClear(p, after, sounds).project
    })
    keepWordsOn(get, through)
    get().notify(CLEAR_GRAPHICS_NOTE, 'info')
  },

  setSpeaker: (assetId, name) => {
    let changed: string[] = []
    get().update((p) => {
      const out = withSpeaker(p, assetId, name)
      changed = out.changed
      return out.project
    })
    for (const id of changed) void get().rebakeGraphic(id)
  },

  setPlayhead: (frame) => {
    const max = Math.max(0, projectDuration(get().project))
    set({ playhead: Math.max(0, Math.min(Math.round(frame), max)) })
  },
  setPlaying: (playing) => set({ playing }),
  togglePlay: () => {
    const { playing, playhead, project, rangeIn, rangeOut } = get()
    if (playing) {
      set({ playing: false })
      return
    }
    // The end the Preview's clock stops at (Preview.tsx clockStep), never past the last frame.
    const last = projectDuration(project)
    const from = playFrom(playhead, Math.min(rangeOut ?? last, last), rangeIn ?? 0)
    if (from !== playhead) get().setPlayhead(from)
    set({ playing: true })
  },
  setLoop: (loop) => set({ loop }),
  setScrubAudio: (scrubAudio) => set({ scrubAudio }),
  requestExport: () => set((s) => ({ exportRequests: s.exportRequests + 1 })),

  dropExternal: async (paths, trackId, frame) => {
    if (paths.length === 0) return
    const generation = get().projectGeneration
    await get().importAssets(paths)
    // The project now open may hold one of these files too: nothing is placed there (Round 10, 10.16).
    if (get().projectGeneration !== generation) return

    // The files dropped, in the order dropped, new or already in the project; one that would not come in was said by the import.
    const files = [...new Set(paths)]
      .map((path) => get().project.assets.find((a) => samePath(a.source ?? a.path, path)))
      .filter((a): a is MediaAsset => a !== undefined)
    if (files.length === 0) return

    /*
     * Placed end to end from where they landed, on the lane they were dropped
     * on. One `update()` per clip through `placePoolAsset`, which is already
     * how a drag out of the pool works — so a multi-file drop is several undo
     * steps, matching what dragging them in one at a time would have been.
     */
    const lane =
      trackId ?? buildTrack(get().project, 'video')?.id
    if (!lane) return

    let at = Math.max(0, Math.round(frame))
    for (const asset of files) {
      const kind = get().project.tracks.find((t) => t.id === lane)?.kind
      // A sound dropped on a video lane goes to an audio lane rather than
      // being refused: the drop said WHEN, and the kind decides where.
      const target =
        asset.kind === 'audio' && kind !== 'audio'
          ? (get().project.tracks.find((t) => t.kind === 'audio' && !t.locked && !isPropSoundLane(t))?.id ?? lane)
          : lane
      const held = new Set(get().project.clips.map((c) => c.id))
      get().placePoolAsset(asset.id, target, at)
      // The next one starts where the clip really ends (a photo lands shorter than its file says); a refused file takes no room.
      const placed = get().project.clips.find((c) => !held.has(c.id))
      if (placed) at = clipEnd(placed)
    }
  },

  relinkMedia: async (assetId) => {
    const { project, notify } = get()
    const missing = project.assets.filter((a) => a.offline)
    if (missing.length === 0) {
      notify('Nothing is missing', 'info')
      return
    }
    try {
      // The prints a clip shows are made with their photo; the others when they are placed.
      const shown = new Set(project.clips.map((c) => c.assetId))
      const found = await window.forge.relinkAssets(
        missing.map((a) => ({ id: a.id, path: a.path, size: a.size, ...(a.source ? { source: a.source } : {}), ...(a.cutout && shown.has(a.id) ? { width: a.width, height: a.height, cutout: a.cutout } : {}) })),
        assetId,
        Math.min(project.settings.width, project.settings.height)
      )
      // A printed picture comes back with its photo, and is not a file they found.
      const count = missing.filter((a) => found[a.id] && !(a.cutout && found[a.cutout.of])).length
      if (count === 0) {
        notify('Nothing in there matched the missing files', 'info')
        return
      }
      get().update((p) => applyRelink(p, found))
      notify(`Relinked ${count} file${count === 1 ? '' : 's'}`, 'info')
      // Those of a film that was found are seconds of work each.
      void get().makeFilmsAgain(false)
    } catch (err) {
      notify(caughtError(err))
    }
  },

  loadSavedLooks: async () => {
    try {
      const settings = await window.forge.getSettings()
      set({ savedLooks: saneSavedLooks(settings[LOOKS_SETTING]) })
    } catch {
      // As loadPresets: a settings file that cannot be read is no saved looks, not a message.
    }
  },

  saveLook: async (made) => {
    // The name as it will be kept (cleaned and capped), so saving over a long name finds it.
    const made1 = lookFromProject(get().project, made)
    if (made1.name === '') {
      set({ lookNotes: [LOOK_NAME_NEEDED] })
      return false
    }
    const list = get().savedLooks
    const was = list.find((l) => sameLookName(l.name, made1.name))
    if (!was && list.length >= SAVED_LOOKS_MAX) {
      set({ lookNotes: [LOOK_LIST_FULL] })
      return false
    }
    const look: Look = { ...made1, version: was ? Math.min(was.version + 1, LOOK_VERSION_MAX) : 1 }
    // In the old one's place when saving over it, else last.
    const next = was ? list.map((l) => (l === was ? look : l)) : [...list, look]
    set({ savedLooks: next, lookNotes: [] })
    await window.forge.setSetting(LOOKS_SETTING, next).catch(() => undefined)
    return true
  },

  applySavedLook: (name) => {
    const look = get().savedLooks.find((l) => sameLookName(l.name, name))
    if (!look) return
    const before = get().project
    // One update: one undo step holds both styles.
    get().update((p) => applyLook(p, look))
    const after = get().project
    const { catalog } = useCatalog.getState()
    const installed = catalog
      ? [...SYSTEM_FONT_FAMILIES, ...fontFamilies(catalog).map((e) => (e.meta as FontMeta).family)]
      : null
    set({ lookNotes: lookFontNotes(look, installed) })
    // The graphic clips rebaked once, as setGraphicsStyle does, and only when their style changed.
    if (after !== before && graphicsStyleChanged(before, after)) rebakeGraphicClips(get)
  },

  removeSavedLook: async (name) => {
    const next = get().savedLooks.filter((l) => !sameLookName(l.name, name))
    if (next.length === get().savedLooks.length) return
    set({ savedLooks: next, lookNotes: [] })
    await window.forge.setSetting(LOOKS_SETTING, next).catch(() => undefined)
  },

  exportSavedLook: async (name) => {
    const look = get().savedLooks.find((l) => sameLookName(l.name, name))
    if (!look) return
    try {
      const written = await window.forge.exportLook(look)
      set({ lookNotes: written === null ? [] : [lookExportedNote(fileNameOf(written))] })
    } catch (err) {
      // Main's sentence in plain words (R2 item 5), or this note's own when it has none.
      const plain = caughtError(err, 'look export')
      set({ lookNotes: [plain === SOMETHING_WENT_WRONG ? LOOK_EXPORT_FAILED : plain] })
    }
  },

  importLookFile: async () => {
    // A full list refuses any import (an import never saves over a name), so
    // say so before the Open dialog asks for a file that could not be added.
    if (get().savedLooks.length >= SAVED_LOOKS_MAX) {
      set({ lookNotes: [LOOK_LIST_FULL] })
      return
    }
    let read: Awaited<ReturnType<typeof window.forge.importLook>>
    try {
      read = await window.forge.importLook()
    } catch (err) {
      const plain = caughtError(err, 'look import')
      set({ lookNotes: [plain === SOMETHING_WENT_WRONG ? LOOK_UNREADABLE : plain] })
      return
    }
    // Cancelled: nothing happened, so nothing is said.
    if (read === null) return
    if (!read.ok) {
      set({ lookNotes: [read.reason] })
      return
    }
    const list = get().savedLooks
    if (list.length >= SAVED_LOOKS_MAX) {
      set({ lookNotes: [LOOK_LIST_FULL] })
      return
    }
    const name = uniqueLookName(read.look.name, list.map((l) => l.name))
    const notes = [...read.notes]
    if (name !== read.look.name && read.look.name.trim() !== '') notes.push(LOOK_NOTE_RENAMED)
    const next = [...list, { ...read.look, name }]
    set({ savedLooks: next, lookNotes: notes })
    await window.forge.setSetting(LOOKS_SETTING, next).catch(() => undefined)
  },

  startLookSave: () => set({ lookDraft: { name: '', author: '', licence: '' }, lookNotes: [] }),
  setLookDraft: (patch) => set((st) => (st.lookDraft ? { lookDraft: { ...st.lookDraft, ...patch } } : st)),
  commitLookDraft: async () => {
    const draft = get().lookDraft
    if (!draft) return false
    const saved = await get().saveLook(draft)
    if (saved) set({ lookDraft: null })
    return saved
  },
  cancelLookSave: () => {
    if (get().lookDraft !== null) set({ lookDraft: null })
  },

  loadPresets: async () => {
    try {
      const settings = await window.forge.getSettings()
      const saved = Array.isArray(settings.exportPresets) ? settings.exportPresets : []
      /*
       * Built-ins first and always, then whatever was saved — sanitised
       * against the matching built-in so a hand-edited settings file cannot
       * put a CRF of 900 or a dead aspect in front of ffmpeg.
       */
      const mine = saved.map((raw) =>
        sanePreset(raw as Partial<ExportPreset>, BUILT_IN_PRESETS[0])
      )
      set({ exportPresets: [...BUILT_IN_PRESETS, ...mine.filter((p) => !isBuiltIn(p))] })
      if (settings.exportChoice && typeof settings.exportChoice === 'object') {
        set({ exportChoice: saneChoice(settings.exportChoice as Partial<EncodeChoice>) })
      }
    } catch {
      // A settings file that cannot be read is a reason to use the built-ins,
      // not a reason to say so: nothing the user can act on has happened.
    }
  },

  savePreset: async (preset) => {
    const clean = sanePreset(preset, BUILT_IN_PRESETS[0])
    const next = [
      ...get().exportPresets.filter((p) => p.id !== clean.id && !isBuiltIn(p)),
      clean
    ]
    set({ exportPresets: [...BUILT_IN_PRESETS, ...next] })
    await window.forge.setSetting('exportPresets', next).catch(() => undefined)
  },

  setExportChoice: (patch) => {
    const next = saneChoice({ ...get().exportChoice, ...patch })
    set({ exportChoice: next })
    void window.forge.setSetting('exportChoice', next).catch(() => undefined)
  },

  loadEncoders: async () => {
    // Once per launch in the main process; asking again only reads the cache.
    if (encodersProbed) return
    try {
      set({ encoders: await window.forge.encoders() })
      encodersProbed = true
    } catch {
      /*
       * No probe is not no export: software H.264 is always there. But a
       * failure is not an answer, so the next ask — the Export button calls
       * this again — tries once more rather than settling on H.264 for good.
       */
      set({ encoders: [{ id: 'libx264', ok: true }] })
    }
  },

  removePreset: async (id) => {
    // A built-in is not the user's to delete; it is what the picker falls back
    // to, and an empty picker teaches nothing.
    if (isBuiltIn({ id })) return
    const next = get().exportPresets.filter((p) => p.id !== id && !isBuiltIn(p))
    set({ exportPresets: [...BUILT_IN_PRESETS, ...next] })
    await window.forge.setSetting('exportPresets', next).catch(() => undefined)
  },

  setRangeIn: (frame) =>
    set((s) => {
      if (frame === null) return { rangeIn: null }
      const at = Math.max(0, Math.round(frame))
      // An in past the out is a range that cannot exist. Pushing the out
      // rather than refusing keeps the gesture working: someone setting in
      // beyond out means "the range starts here now".
      return { rangeIn: at, rangeOut: s.rangeOut !== null && s.rangeOut <= at ? null : s.rangeOut, volumePart: null }
    }),

  setRangeOut: (frame) =>
    set((s) => {
      if (frame === null) return { rangeOut: null }
      const at = Math.max(0, Math.round(frame))
      return { rangeOut: at, rangeIn: s.rangeIn !== null && s.rangeIn >= at ? null : s.rangeIn, volumePart: null }
    }),

  clearRange: () => set({ rangeIn: null, rangeOut: null }),

  pullPart: (was, stretch, travel) => {
    const { project, volumePart } = get()
    // Deleted or trimmed while it was being pulled: the line worked out from `was` is not this clip's any more.
    const now = project.clips.find((c) => c.id === was.id)
    if (!now || !sameStretchOfSound(was, now)) return
    const edge = volumeEdge(project.settings.fps)
    const going = volumePart?.clipId === was.id
    if (!going) ownByLine = new WeakMap()
    const own = going ? volumePart.own : loudestIn(was, stretch, edge)
    set({ volumePart: { clipId: was.id, from: stretch.from, to: stretch.to, own }, rangeIn: null, rangeOut: null })
    get().setKeyframes(was.id, 'volume', moveStretch(was, stretch, travel, edge))
  },

  endPart: () => set({ volumePart: null }),

  toggleKind: (kind) =>
    set((s) => ({
      hiddenKinds: s.hiddenKinds.includes(kind)
        ? s.hiddenKinds.filter((k) => k !== kind)
        : [...s.hiddenKinds, kind]
    })),
  select: (clipId) =>
    set({
      selectedClipIds: clipId ? [clipId] : [],
      selectedClipId: clipId,
      selectedGap: null
    }),

  selectMore: (clipId, how) => {
    const { project, selectedClipIds } = get()
    if (how === 'toggle') {
      const next = selectedClipIds.includes(clipId)
        ? selectedClipIds.filter((id) => id !== clipId)
        : [...selectedClipIds, clipId]
      set({ selectedClipIds: next, selectedClipId: next[0] ?? null, selectedGap: null })
      return
    }

    /*
     * Shift-click: everything between, on the same track.
     *
     * Anchored on the PRIMARY selection rather than the most recent, so
     * extending twice grows one range from a fixed end instead of walking the
     * anchor along behind the pointer.
     */
    const anchor = project.clips.find((c) => c.id === selectedClipIds[0])
    const target = project.clips.find((c) => c.id === clipId)
    if (!anchor || !target || anchor.trackId !== target.trackId) {
      get().selectMore(clipId, 'toggle')
      return
    }
    const from = Math.min(anchor.start, target.start)
    const to = Math.max(clipEnd(anchor), clipEnd(target))
    const covered = project.clips
      .filter((c) => c.trackId === anchor.trackId && c.start >= from && clipEnd(c) <= to)
      .sort((a, b) => a.start - b.start)
      .map((c) => c.id)
    // The anchor stays first, so the primary selection does not jump.
    const next = [anchor.id, ...covered.filter((id) => id !== anchor.id)]
    set({ selectedClipIds: next, selectedClipId: next[0] ?? null, selectedGap: null })
  },

  selectMany: (clipIds) =>
    set({
      selectedClipIds: clipIds,
      selectedClipId: clipIds[0] ?? null,
      selectedGap: null
    }),

  selectAll: () => {
    const ids = get()
      .project.clips.filter(
        (c) => !get().project.tracks.find((t) => t.id === c.trackId)?.locked
      )
      .map((c) => c.id)
    get().selectMany(ids)
  },

  selectGapAt: (trackId, frame) => {
    const gap = gapAt(get().project, trackId, Math.round(frame))
    set({
      selectedGap: gap,
      ...(gap ? { selectedClipIds: [], selectedClipId: null } : {})
    })
  },

  moveSelectionTo: (origins, shift) => {
    get().update((p) => {
      /*
       * The group stops at a clip in its way on any member's track (Round 4
       * item 4): the room is measured with the members back where the drag
       * began, so a step back from the stop still works and an overlap that
       * was there at the start never blocks.
       */
      const home = { ...p, clips: p.clips.map((c) => (origins.has(c.id) ? { ...c, start: origins.get(c.id)! } : c)) }
      const room = roomAround(home, [...origins.keys()])
      const held = Math.min(Math.max(shift, -room.before), room.after)
      // A step that moves nobody is no edit: no undo step.
      if (!p.clips.some((c) => origins.has(c.id) && c.start !== Math.max(0, origins.get(c.id)! + held))) return p
      // A moved graphic's sounds that are not in the move shift by its own shift (§6.14), in the same update.
      return followGraphicMoves(
        p,
        {
          ...p,
          clips: p.clips.map((c) => {
            const from = origins.get(c.id)
            return from === undefined ? c : { ...c, start: Math.max(0, from + held) }
          })
        },
        origins.keys()
      )
    })
  },

  nudgeSelection: (deltaFrames) => {
    const { selectedClipIds } = get()
    if (selectedClipIds.length === 0) return
    get().update((p) => {
      // The selection stops at a clip in its way (Round 4 item 4); fully blocked, moveMany returns p: no undo step.
      const room = roomAround(p, selectedClipIds)
      const delta = Math.min(Math.max(Math.round(deltaFrames), -room.before), room.after)
      return followGraphicMoves(p, moveMany(p, selectedClipIds, delta), selectedClipIds)
    })
  },

  deleteSelection: () => {
    const { selectedClipIds, selectedGap } = get()
    // A selected gap is the thing to remove when there is one: clicking a hole
    // and pressing Delete means close the hole.
    if (selectedGap) {
      // The sounds of the graphics that move up go with them (Round 10, 10.3).
      if (!push((p) => followRipple(p, closeGap(p, selectedGap)))) get().notify(gapStays(get().project, selectedGap.trackId), 'info')
      set({ selectedGap: null })
      return
    }
    if (selectedClipIds.length === 0) return
    get().update((p) => removeWithFollowers(p, selectedClipIds, removeMany))
    set({ selectedClipIds: [], selectedClipId: null })
  },

  rippleDeleteSelection: () => {
    const { selectedClipIds, selectedGap } = get()
    if (selectedGap) {
      // The sounds of the graphics that move up go with them (Round 10, 10.3).
      if (!push((p) => followRipple(p, closeGap(p, selectedGap)))) get().notify(gapStays(get().project, selectedGap.trackId), 'info')
      set({ selectedGap: null })
      return
    }
    if (selectedClipIds.length === 0) return
    // A graphic's sounds go with it, as Delete takes them, and those of the graphics after it move with them (Round 10, 10.3).
    push((p) => followRipple(p, removeWithFollowers(p, selectedClipIds, rippleDelete)))
    set({ selectedClipIds: [], selectedClipId: null })
  },

  copySelection: () => {
    const { project, selectedClipIds, notify } = get()
    const board = clipsToClipboard(project, selectedClipIds)
    if (!board) return
    set({ clipboard: board })
    notify(`Copied ${board.clips.length} clip${board.clips.length === 1 ? '' : 's'}`, 'info')
  },

  cutSelection: () => {
    const { project, selectedClipIds } = get()
    const board = clipsToClipboard(project, selectedClipIds)
    if (!board) return
    set({ clipboard: board })
    get().update((p) => removeWithFollowers(p, selectedClipIds, removeMany))
    set({ selectedClipIds: [], selectedClipId: null })
  },

  pasteClipboard: async () => {
    const { clipboard, playhead } = get()
    if (!clipboard) return
    await get().placeCopies(clipboard, playhead)
  },

  duplicateSelection: async () => {
    const { project, selectedClipIds } = get()
    const board = clipsToClipboard(project, selectedClipIds)
    if (!board) return
    const after = Math.max(...board.clips.map((c) => c.start + c.duration))
    await get().placeCopies(board, after)
  },

  /**
   * The shared half of paste and duplicate.
   *
   * One `update()` puts every copy on the timeline, so the whole gesture is one
   * undo entry however many clips it moved. The self-drawing ones then get
   * their own asset written in the BACKGROUND, through the history-less setter
   * — a bake is a file, not an edit, and one undo must not be needed per baked
   * card. Until each file exists the clip still draws, because text, clippings
   * and rings all paint from their spec in the preview.
   */
  placeCopies: async (board, frame) => {
    let result: PasteResult | null = null
    get().update((p) => {
      result = placeClipboard(p, board, frame)
      return result.project
    })
    if (!result) return
    const { ids, toBake, left } = result as PasteResult
    if (left > 0) get().notify(notPastedText(left))
    if (ids.length === 0) return
    get().selectMany(ids)

    for (const { clipId, from } of toBake) {
      // A caption is drawn from its spec (the preview, the export): nothing to draw, and no second undo step.
      if (from.text) continue
      // The copy's own picture, under the copy's id, landed history-less: a paste is one undo step.
      else if (from.solid || from.title) await drawCardSaying(clipId, get().projectGeneration)
      else if (from.paper) await get().rebakePaper(clipId)
      else if (from.carousel) await get().rebakeCarousel(clipId)
      else if (from.graphic) await get().rebakeGraphic(clipId)
    }
  },

  revealClip: (clipId) => {
    const { project, playhead } = get()
    const clip = project.clips.find((c) => c.id === clipId)
    if (!clip) return
    // Both halves of the selection: `selectedClipId` alone left the list — the
    // one the timeline highlights and Delete removes — on whatever was before.
    // And the gap goes, as in select(): Delete closes a selected gap before it
    // looks at the clips, so a gap left behind would be what Delete removed
    // while the new clip sat highlighted.
    set({ selectedClipIds: [clipId], selectedClipId: clipId, selectedGap: null })
    /*
     * Move the playhead onto it, if it is not already.
     *
     * A clip is only drawn while the playhead is over it, and the on-picture
     * handles can only exist over a frame that is actually being drawn. So
     * adding a sticker anywhere other than the current time selected something
     * with no visible box, no corner handles and nothing to drag — while the
     * Inspector's brightness and LUT kept working, because those read the
     * selection directly. That combination reads exactly like "sizing is
     * broken", and it was reported as such.
     *
     * Nothing moves when the playhead is already over the clip, which is the
     * common case.
     */
    if (!clipCoversFrame(clip, playhead)) get().setPlayhead(clip.start)
  },
  setZoom: (zoom) => set({ zoom: Math.max(0.05, Math.min(12, zoom)) }),
  setSplitRatio: (ratio) => {
    // Snap to the ends and the exact middle: a half-and-half compare is the
    // whole point, and hitting 0.500 by hand is fiddly.
    const clamped = Math.max(0, Math.min(1, ratio))
    const snapped = [0, 0.5, 1].find((target) => Math.abs(clamped - target) < 0.035)
    set({ splitRatio: snapped ?? clamped })
  },

  setJobs: (jobs) => {
    set({ jobs, helperJob: helperJobFrom(jobs) })
    // The reframe's analyses: collected the way downloads are, below (`syncReframeJobs`).
    syncReframeJobs(jobs)

    /*
     * A finished download becomes a clip here.
     *
     * Pulled on the job reaching `done` rather than pushed from main, because
     * the renderer can be reloaded between the two and a pushed result would
     * simply be lost. `collecting` stops it firing twice for one job in this
     * window; after a reload, main does — it keeps the finished job in its
     * list, and answers a second collect with `alreadyCollected`.
     */
    for (const job of jobs) {
      /*
       * Anything MAIN stamped as an ingest, not only what this window started.
       *
       * Gating on `pendingIngests` alone meant a reload — Cmd+R, which the app
       * allows — threw the claim away while the download carried on, so the
       * finished file was silently never collected and nothing said so.
       * `presetId` comes from main and survives anything the renderer does.
       */
      if (job.presetId !== 'ingest') continue
      if (job.status === 'running' || job.status === 'queued') continue
      if (collecting.has(job.id)) continue

      if (job.status !== 'done') {
        // `cancelled` is the user's own doing and needs no message; a failure
        // carries yt-dlp's or ffmpeg's words, shown in plain words (R2 item 5;
        // main's queue logs them as they are). Said once, not once per broadcast
        // — `setJobs` runs several times a second during an export.
        // Put in plain words once, for the notice and for the Clip download's line, which stores it already plain.
        const plain = job.status === 'failed' && job.error ? plainError(job.error) : null
        if (plain !== null && !reported.has(job.id)) {
          reported.add(job.id)
          get().notify(plain)
        }
        // A Best clips card waiting on this download says it did not finish (nothing for any other download).
        settleCardDownload(job.id, { kind: 'failed' })
        // The link's Clip download line, when this is its job: stopped, or failed with the reason.
        settleLinkClip(job.id, job.status === 'cancelled' ? { kind: 'stopped' } : { kind: 'failed', error: plain })
        // A first download fetches yt-dlp before it fails or is stopped: asked again, once per job, while not known to be there.
        if (!toolAskedAfter.has(job.id)) {
          toolAskedAfter.add(job.id)
          void get().readLinkTool()
        }
        continue
      }

      // Claimed synchronously, before any await, so a second `jobs:changed` in
      // the same tick cannot collect it as well.
      collecting.add(job.id)
      void get().collectIngest(job.id)
    }
  },

  collectIngest: async (jobId) => {
    const { notify } = get()
    // Which project this belongs to. Absent after a reload, in which case the
    // download is adopted by whatever is open — the best available answer, and
    // better than dropping a file the user waited for.
    const owner = get().pendingIngests[jobId]
    let repeat = false

    try {
      const result = await window.forge.collectIngest(jobId, get().project.settings.fps)

      /*
       * Collected before — by this window before a reload (Cmd+R), which took
       * `collecting` with it while main kept the job in its list. The clip is
       * wherever that first answer put it, so nothing here is touched: not the
       * project, not the undo stack, not `pendingIngests`. The claim is KEPT,
       * so the next `jobs:changed` does not ask again. Main remembers this,
       * not the renderer (`collectDownload`, shared/ingest/collect.ts).
       */
      if (wasCollected(result)) {
        repeat = true
        return
      }

      /*
       * A Clip it job's words and credit: this window's own record, or main's
       * copy when a reload took that (CLIPS.md §3b.4). The words are read
       * BEFORE the undo step opens — an await inside it would let anything
       * else that lands meanwhile join this one step.
       */
      const from = owner?.transcriptFrom ?? result.link?.transcriptFrom ?? null
      const credit = owner?.credit ?? result.link?.credit ?? null
      let picked: Transcript | null = null
      // Said once the clip has landed, and only then: before that, nothing has.
      let wordsLost: string | null = null
      if (from) {
        try {
          picked = await linkTranscript(from, get().urlSource)
        } catch (err) {
          wordsLost = caughtError(err)
        }
      }

      /*
       * A drag holding a group when the download lands: it waits for the
       * release and lands after it, as its own undo step, rather than
       * riding in the drag's (or, before, overwriting the drag's snapshot).
       * Looped: a group opened again before this resumed is waited out too.
       */
      while (pendingSnapshot !== null) await new Promise<void>((resolve) => whenNoGroup(() => resolve()))

      /*
       * Refuse to land it in the wrong project.
       *
       * A 4K download is minutes; opening another project meanwhile used to
       * append the asset, the clip and the trim to THAT one, mark it dirty and
       * move its playhead. The file is on disk and the message says where, so
       * only the automatic placement is lost.
       */
      // By the project's id when it was recorded (untitled projects all have a null path), else by path.
      const elsewhere =
        owner &&
        (owner.projectId != null ? owner.projectId !== (get().project.id ?? null) : owner.projectPath !== get().projectPath)
      if (elsewhere) {
        notify(`That download finished under a different project. It is saved at ${result.path}`)
        settleCardDownload(jobId, { kind: 'other-project' })
        settleLinkClip(jobId, { kind: 'other-project' })
        return
      }

      // One user action, one undo step: the asset, the clip, the trim and — for
      // Clip it — the words and the credit. Without this the first three were
      // three, so a single Cmd+Z left the untrimmed padded clip behind — which
      // reads as the trim having failed rather than undo working.
      const opened = get().begin()

      // The same guard `importAssets` uses, for the same reason: a second
      // download of one video must not add the asset twice.
      const known = get().project.assets.find((a) => samePath(a.path, result.asset.path))
      const asset = known ?? (credit ? { ...result.asset, credit } : result.asset)
      if (!known) get().update((p) => ({ ...p, assets: [...p.assets, asset] }))
      else if (credit) {
        get().update((p) => ({ ...p, assets: p.assets.map((a) => (a.id === known.id ? { ...a, credit } : a)) }))
      }

      get().addAssetToTimeline(asset.id)
      // The clip just placed: a Best clips card's steps follow it (`settleCardDownload`; nothing for any other download).
      const placedId = [...get().project.clips].reverse().find((c) => c.assetId === asset.id)?.id ?? null

      /*
       * Trim to what was actually asked for.
       *
       * The fast range path pads outward by ten seconds so nothing marked is
       * missing, which means the clip that lands is longer at both ends than
       * the handles were. The exact frames are known, so the clip is trimmed
       * to them here — the padding buys speed without the user ever seeing it.
       */
      if (result.approximateRange && result.requestedRange) {
        const placed = [...get().project.clips].reverse().find((c) => c.assetId === asset.id)
        if (placed) {
          const { inPoint, duration } = trimToRequestedRange(
            result.requestedRange,
            asset.durationFrames,
            get().project.settings.fps
          )
          get().update((p) => ({
            ...p,
            clips: p.clips.map((c) => (c.id === placed.id ? { ...c, inPoint, duration } : c))
          }))
        }
      }

      /*
       * The run's words, on the file's clock (§7.2): moved by the range's
       * start less the head the file begins with, and EXACTLY the run's words —
       * a run under a second is fetched a second long, and the neighbour that
       * reaches is not one that was picked. A transcript that is no longer the
       * one the run was picked in (a later fetch replaced its tracks) has the
       * run found again in it (`runIn`); only when it cannot be do the words
       * that start inside the range stand in.
       */
      if (from && picked) {
        const words = shiftTranscript(picked, from.range, from.headOffsetMs, asset.id, runIn(picked, from) ?? undefined)
        get().update((p) => ({ ...p, transcripts: { ...p.transcripts, [asset.id]: words } }))
      }
      if (opened) get().commit()
      if (wordsLost !== null) notify(`That clip landed without its words: ${wordsLost}`)
      settleCardDownload(jobId, placedId !== null ? { kind: 'landed', clipId: placedId } : { kind: 'failed' })
      settleLinkClip(jobId, placedId !== null ? { kind: 'landed', clipId: placedId } : { kind: 'failed', error: null })

      if (result.stems && result.stems.quality === 'emphasised') {
        // Not an error, and worth saying once: mid/side is an emphasis, and the
        // asset's name says so too. Silence here would let it pass as a stem.
        notify(QUICK_SPLIT_NOTICE, 'info')
      }
    } catch (err) {
      /*
       * A failed collect must stay collectable.
       *
       * The file is downloaded — the failure is in probing or placing it —
       * so dropping the claim here would strand a finished download with no
       * way to reach it. Releasing it lets the next `jobs:changed` retry.
       * Main marks a job collected only once it has read the file, so a
       * failed probe is retried; a failure after that answer is not — the
       * retry is told `alreadyCollected`, and the file stays in the folder.
       */
      collecting.delete(jobId)
      notify(caughtError(err))
    } finally {
      if (!repeat) {
        set((st) => {
          const rest = { ...st.pendingIngests }
          delete rest[jobId]
          return { pendingIngests: rest }
        })
      }
      // A download fetches yt-dlp first when it is not there: asked again while that is not known (Round 6, item 8).
      void get().readLinkTool()
    }
  },

  // Only while that file's job runs: a progress arriving after transcribeAsset's end must not bring a finished job back.
  setTranscribeProgress: (assetId, progress, message) => {
    // The reel's own reading of the song's words, while it builds: its bar's progress (Round 7, item 10).
    if (assetId === reelLyricsKey && get().reelBuilding) {
      set({ reelProgress: progress })
      return
    }
    set((s) => (s.transcribing[assetId] ? { transcribing: { ...s.transcribing, [assetId]: { progress, message } } } : {}))
  },


  /**
   * Cut a photo into depth planes.
   *
   * The bake lives on the project keyed by asset, so two clips of the same photo
   * share it and a save/load keeps it. A photo that will not separate is stored
   * too — that is a real answer, and storing it stops us re-baking a flat-lay
   * every time the reel is rebuilt.
   */
  bakeParallax: async (assetId, report) => {
    const { project, notify } = get()
    const asset = project.assets.find((a) => a.id === assetId)
    if (!asset || asset.kind !== 'image') {
      // The reel's own bakes (with a report) say nothing here: it counts the photo as not baked (Round 7 follow-up).
      if (!report) notify('Parallax works on photos', 'info')
      return null
    }
    if (get().baking[assetId]) return null

    set((s) => ({ baking: { ...s.baking, [assetId]: { progress: null } } }))
    const drawn: DrawnFor = { generation: get().projectGeneration, canvas: null, assetId }
    try {
      const bake = await window.forge.bakeParallax({ assetId, path: asset.path })
      // Removed from the project while it baked: no record for a file that is not there.
      if (!get().project.assets.some((a) => a.id === assetId)) return null
      /*
       * History-less (`landDrawing`): a depth bake is a cache of the photo, not
       * an edit. Through update() it was an invisible undo step (one per photo
       * of a Beat sync build) and, landing after an undo, it wiped Redo.
       */
      landDrawing(drawn, (p) => ({
        ...p,
        parallax: { ...(p.parallax ?? {}), [assetId]: bake }
      }))
      // The reel's loop counts the flat photos and says it once (Round 7, item 9).
      if (!bake.separated && !report) {
        notify(bake.reason ?? `${asset.name} is too flat to separate`, 'info')
      }
      return bake
    } catch (err) {
      if (!/cancel/i.test(unwrapError(err))) {
        const plain = caughtError(err, 'depth')
        if (report) report.failed(plain)
        else notify(plain)
      }
      return null
    } finally {
      set((s) => {
        const next = { ...s.baking }
        delete next[assetId]
        return { baking: next }
      })
    }
  },

  cancelBake: (assetId) => {
    void window.forge.cancelParallax(assetId)
  },

  setBakeProgress: (assetId, progress, message) =>
    set((s) =>
      s.baking[assetId]
        ? { baking: { ...s.baking, [assetId]: { progress, message } } }
        : s
    ),

  transcribeAsset: async (assetId, into) => {
    const { project, notify } = get()
    const asset = project.assets.find((a) => a.id === assetId)
    if (!asset) return 'refused'
    // A picture, or a video with no sound: nothing to transcribe (Round 6, item 12; shared/timeline.ts hasSound).
    if (!hasSound(asset)) {
      notify(NO_SOUND_NOTICE, 'info')
      return 'refused'
    }
    if (get().transcribing[assetId]) return 'refused'

    let outcome: TranscribeOutcome = 'failed'
    set((s) => ({ transcribing: { ...s.transcribing, [assetId]: { progress: null } } }))
    try {
      const transcript: Transcript = await window.forge.transcribe({
        assetId,
        path: asset.path,
        // The couple's names, the venue, a product — spelled for the model.
        initialPrompt: vocabularyPrompt(project.vocabulary)
      })
      // Removed from the project while it ran (its cancel arriving too late): no record for a file that is not there.
      if (!get().project.assets.some((a) => a.id === assetId)) {
        outcome = 'cancelled'
        return outcome
      }
      const write = (p: Project): Project => ({
        ...p,
        transcripts: { ...p.transcripts, [assetId]: transcript }
      })
      if (into) into(write)
      else {
        get().update(write)
        notify(`Transcribed ${asset.name} — ${transcript.segments.length} segments`, 'info')
      }
      outcome = 'done'
    } catch (err) {
      const raw = unwrapError(err)
      // The model went from disk since it was asked (Remove with its box ticked, a cleaned folder): the helper's own
      // sentence for it (asr.py NOT_DOWNLOADED), so ask again and the press comes back.
      if (raw.includes(SPEECH_MODEL_NOT_DOWNLOADED)) {
        set((s) => {
          const speechModels = { ...s.speechModels }
          if (s.speechChoice) delete speechModels[s.speechChoice]
          return { speechModel: null, speechModels }
        })
      }
      if (/cancel/i.test(raw)) outcome = 'cancelled'
      else notify(caughtError(err, 'transcribe'))
    } finally {
      set((s) => {
        const next = { ...s.transcribing }
        delete next[assetId]
        return { transcribing: next }
      })
    }
    return outcome
  },

  editTranscriptWord: (assetId, index, text) => {
    // Unchanged is no edit — and no history entry for a word left as it was.
    get().update((p) => correctWord(p, assetId, index, text))
  },

  setVocabulary: (vocabulary) => {
    get().update((p) => {
      const clean = vocabulary.slice(0, 2000)
      if ((p.vocabulary ?? '') === clean) return p
      if (clean.trim() === '') {
        const { vocabulary: _none, ...rest } = p
        return rest
      }
      return { ...p, vocabulary: clean }
    })
  },

  cancelTranscribe: (assetId) => {
    void window.forge.cancelTranscribe(assetId)
  },

  newProject: (choice) => {
    /*
     * The aspect has to move with the project.
     *
     * `aspect` is a slice of its own, and every reframe decision in the
     * renderer reads `ASPECTS[aspect]` rather than `project.settings` — the
     * same trap `loadProject` already documents. A new 9:16 project into a
     * session that was showing 16:9 would look vertical and crop horizontal.
     */
    const project = choice ? projectFromChoice(choice) : emptyProject()
    // A drag begun in the project being closed must not push it onto the new one's history.
    historyReplaced()
    get().stopSplit()
    get().stopPrinting()
    get().stopPosters()
    get().stopTalk()
    if (reelLook !== null) get().cancelReel()
    set((s) => ({
      project,
      projectPath: null,
      decisions: [],
      dirty: false,
      projectGeneration: s.projectGeneration + 1,
      ...leftWithTheProject(),
      playhead: 0,
      selectedClipIds: [],
      selectedClipId: null,
      selectedGap: null,
      rangeIn: null,
      rangeOut: null,
      clipRun: null,
      // The URL tile's own video is a file of the project being closed.
      tileFile: null,
      // The Upload panel's tile menu and its question name a file of the project being closed.
      poolMenu: null,
      removingAsset: null,
      // Its folder menu, a name being typed and what is folded name folders of that project too.
      folderMenu: null,
      folderEdit: null,
      foldedFolders: [],
      // What "My look" last said was about the project being closed (an export, a refused file).
      lookNotes: [],
      // Beat sync's Add music line was about a song of the project being closed.
      addMusicNote: null,
      aspect: aspectOf(project.settings),
      past: [],
      future: []
    }))
    runLeftLandings()
  },

  loadProject: (project, path, decisions, opts) => {
    historyReplaced()
    get().stopSplit()
    get().stopPrinting()
    get().stopPosters()
    get().stopTalk()
    if (reelLook !== null) get().cancelReel()
    set((s) => ({
      project,
      projectPath: path,
      decisions,
      // A recovered autosave is work no file holds yet: the dot, the autosave and the close question all follow `dirty`.
      dirty: opts?.unsaved === true,
      projectGeneration: s.projectGeneration + 1,
      ...leftWithTheProject(),
      playhead: 0,
      // The selection and the marks belong to the project being closed, as in
      // newProject: ids that are not in the new file, and frames on its timeline.
      selectedClipIds: [],
      selectedClipId: null,
      selectedGap: null,
      rangeIn: null,
      rangeOut: null,
      clipRun: null,
      // The URL tile's own video is a file of the project being closed.
      tileFile: null,
      poolMenu: null,
      removingAsset: null,
      folderMenu: null,
      folderEdit: null,
      foldedFolders: [],
      // What "My look" last said was about the project being closed (an export, a refused file).
      lookNotes: [],
      // Beat sync's Add music line was about a song of the project being closed.
      addMusicNote: null,
      /*
       * The aspect comes back with the project.
       *
       * `aspect` is a slice of its own, initialised to 16:9, and opening a file
       * never touched it — while every reframe decision in the renderer reads
       * ASPECTS[aspect] rather than project.settings. So a saved 9:16 project
       * reopened into a fresh session looked right, and then the next clip
       * dropped onto it was cropped to a horizontal rectangle inside a vertical
       * frame, for no reason the user could see.
       */
      aspect: aspectOf(project.settings),
      past: [],
      future: []
    }))
    runLeftLandings()
    void get().makeFilmsAgain(false)
  },

  /*
   * A project still at the default name takes the file's (Round 4 item 17),
   * the same rule main's project:save wrote into the file (newProject.ts
   * `nameAfterSave`). Not an edit: no undo step, and saved.
   */
  markSaved: (path, saved) => {
    const { project } = get()
    const dirty = saved !== undefined && project !== saved
    const name = nameAfterSave(project.name, path)
    set(name === project.name ? { projectPath: path, dirty } : { project: { ...project, name }, projectPath: path, dirty })
  }
}))

/** The project in the window saved (projectRoutes.ts `saveOpenProject`): App's saveNow and Best clips' new project. */
export function saveTheOpen(forceDialog = false): ReturnType<typeof saveOpenProject> {
  return saveOpenProject(
    {
      current: () => {
        useEditor.getState().settlePosters()
        const { project, projectPath, decisions, dirty, projectGeneration } = useEditor.getState()
        return { project, projectPath, decisions, dirty, generation: projectGeneration }
      },
      saveProject: (project, projectPath, decisions, force) => window.forge.saveProject(project, projectPath, decisions, force),
      markSaved: (path, saved) => useEditor.getState().markSaved(path, saved),
      rememberRecent: (path) => window.forge.rememberRecent(path),
      clearAutosave: (projectId) => window.forge.clearAutosave(projectId)
    },
    forceDialog
  )
}

/*
 * The URL tile's own video leaves with its file (design 6): Remove from
 * project, an undo of its import, anything that takes the asset out. The
 * tile goes back to the empty link box; an undo that brings the file back
 * does not make it the source again (Choose does).
 */
useEditor.subscribe((s) => {
  if (s.tileFile && !s.project.assets.some((a) => a.id === s.tileFile?.assetId)) useEditor.setState({ tileFile: null })
})

/** Finding a person is ten seconds of the whole computer (main/cutouts.ts): a clip that is gone, by any door, no longer needs it. */
useEditor.subscribe((s) => {
  for (const clipId of Object.keys(s.printing)) if (!s.project.clips.some((c) => c.id === clipId)) s.stopPrinting(clipId)
})

/**
 * What the part is read against, by the volume line it was read on. Level moves
 * it with the line, and an undo brings back the line but nothing of the part,
 * which is not in the history: without this a part of -12 dB read -6 after
 * Level was lowered by 6 and that was undone. Made anew with each part.
 */
let ownByLine = new WeakMap<Keyframe[], number>()

/** That level on this line; `first` when the part meets it for the first time. */
function ownOn(line: Keyframe[], first: number): number {
  const own = ownByLine.get(line) ?? first
  ownByLine.set(line, own)
  return own
}

/*
 * The part ends with what it was about: another clip selected, or its own
 * clip gone, trimmed, split, slipped or at another speed, by any door, an
 * undo's among them. Its frames would then be about another stretch of sound.
 * Moved along the timeline, or its line changed, it stays.
 *
 * With no line drawn (the pull was undone, or the line cleared) nothing of it
 * is changed, so what its next change is read against goes with the fader until
 * there is one. The same on a line from before the part, which an undo goes
 * back to.
 */
useEditor.subscribe((s, prev) => {
  const part = s.volumePart
  if (!part || (s.project === prev.project && s.selectedClipId === prev.selectedClipId)) return
  const clipIn = (project: Project): Clip | undefined => project.clips.find((c) => c.id === part.clipId)
  const now = clipIn(s.project)
  const was = clipIn(prev.project)
  const another = s.selectedClipId !== null && s.selectedClipId !== part.clipId
  if (another || !now || !was || !sameStretchOfSound(was, now)) useEditor.setState({ volumePart: null })
  else {
    const line = now.keyframes?.volume
    const unchanged = loudestIn(now, part, volumeEdge(s.project.settings.fps))
    const undone = s.future[0] === prev.project
    const own = line?.length ? ownOn(line, undone ? unchanged : part.own) : unchanged
    if (own !== part.own) useEditor.setState({ volumePart: { ...part, own } })
  }
})

/** The source an Analyse was asked of, as it is now: the link's record, or the file (still in the project) with its words now. */
function sourceAsked(key: string): { linkKey: string; transcript: Transcript | null } | null {
  const s = useEditor.getState()
  const assetId = fileOfSourceKey(key)
  if (assetId === null) return s.urlSource
  if (!s.project.assets.some((a) => a.id === assetId)) return null
  const t = s.project.transcripts[assetId] ?? null
  return { linkKey: key, transcript: t && t.words.length > 0 ? t : null }
}

/**
 * A moment's asset pointed at its frames drawn again: the sequence's first
 * file, the canvas size, the pattern and count. The same project when nothing
 * differs — the bake writes into the clip's own folder, so a redraw usually
 * names the same files.
 */
function withMomentFrames(
  p: Project,
  assetId: string,
  sequence: { pattern: string; frames: number },
  width: number,
  height: number
): Project {
  const path = sequence.pattern.replace('%05d', '00000')
  const asset = p.assets.find((a) => a.id === assetId)
  if (!asset) return p
  if (asset.path === path && asset.width === width && asset.height === height && asset.frames?.pattern === sequence.pattern && asset.frames.count === sequence.frames) return p
  return {
    ...p,
    assets: p.assets.map((a) =>
      a.id === assetId ? { ...a, path, width, height, frames: { pattern: sequence.pattern, count: sequence.frames } } : a
    )
  }
}

/** Snapshot held between begin() and commit(); null when no transaction is open. */
let pendingSnapshot: Project | null = null
/**
 * Who opened the group that is open, so only its opener closes or rolls it
 * back: a build whose group a project swap ended must not close a group a
 * later drag opened in the project now open.
 */
let groupOwner: { dirty: boolean } | null = null
/**
 * Edits that arrived while a transaction was open and must not join it, run
 * by commit() once the gesture's own entry is on the history. update() writes
 * without history inside a transaction, so an analysis landing mid-drag would
 * otherwise ride in the drag's entry, and one Cmd+Z took back both. Each one
 * re-checks that its project is still open: newProject and loadProject run
 * them at once, in the project that replaced theirs (`whenNoGroup`).
 */
const afterCommit: (() => void)[] = []

/**
 * Bumped by every write to the history (`past`/`future`): an update's push,
 * a commit's, undo, redo, newProject, loadProject. Never by a landing that
 * writes no history (fillAssetPath, `landDrawing`, the vision cache): those
 * must not end a run.
 */
let historyEpoch = 0
/** The run in progress (`inOneStep`): its key, and the history as its step left it. */
let lastRun: { key: object; epoch: number; past: Project[] } | null = null
/** The key `inOneStep` is running a write under (the outermost run's), or null. */
let activeRunKey: object | null = null

/**
 * Runs `write` (synchronously) as part of the run named by `key`: its
 * update()s push one undo step for the whole run, however many writes it
 * takes, as long as nothing else wrote to the history since the run's step
 * (another key, an unrelated edit, an undo or redo, a commit, a project
 * swap). Nothing is ever held open — the decision is made before each push —
 * so a lost pointerup, an unmount or a window blur loses nothing, an
 * unrelated edit is never swallowed (the lesson in shared/edit/coalesce.ts),
 * and at a full history a run evicts no more than its one step. An open
 * begin()/commit() group still wins: inside one, nothing is pushed at all.
 */
export function inOneStep(key: object, write: () => void): void {
  /*
   * Inside a run already writing, the OUTER run owns the step: a control's
   * drag over a caption's size or colour calls setText, whose own burst key
   * would otherwise split the drag at every pause of 160ms.
   */
  if (activeRunKey !== null) {
    write()
    return
  }
  activeRunKey = key
  try {
    write()
  } finally {
    activeRunKey = null
  }
}

/** True when this update belongs to the run whose step is already on the history. */
function joinsRun(past: Project[]): boolean {
  return (
    activeRunKey !== null &&
    lastRun !== null &&
    lastRun.key === activeRunKey &&
    lastRun.epoch === historyEpoch &&
    lastRun.past === past
  )
}

/** The project as the gesture found it whose next step this update is: a drag's or a slider's. Null for an edit by itself. */
const gestureFound = (): Project | null => {
  const { past } = useEditor.getState()
  return pendingSnapshot ?? (joinsRun(past) ? past[past.length - 1] : null)
}

/**
 * An edit that pushes what comes after it along one track (a speed, Ripple
 * delete, Close gap, a transition, a crossfade), in one undo step: a poster
 * goes whole to where its ground went (posters/follow.ts). Every such edit goes
 * through here, and no move by hand does. In a slider's drag each step is
 * worked out from where the drag found the posters: what stood in a part's way
 * halfway leaves no trace of itself. And the props' sounds on that track stay
 * with their props, but for the clip the edit is `about`. The posters of a talk
 * go first, where their words went: the others found them in their way where
 * they had stood, and with the most tracks there can be were torn apart.
 *
 * One that closes every track up at once takes the posters along itself:
 * `moved` is the project with all of them where they belong, and what is left
 * to do is to make room.
 *
 * False when everything it pushed stayed with its poster or its prop: that is
 * no edit, and no undo step.
 */
function push(edit: (project: Project) => Project, about?: string, moved?: () => Project): boolean {
  const { past, project, update } = useEditor.getState()
  const found = pendingSnapshot === null && joinsRun(past) ? past[past.length - 1] : null
  update(
    (p) => {
      const pushed = edit(p)
      return pushed === p ? p : talkStays(p, withSoundsLeft(p, pushed, about))
    },
    (p, pushed) => {
      const settled = postersFollow(moved?.() ?? found ?? p, pushed)
      return settled.tracks === p.tracks && settled.clips.length === p.clips.length && settled.clips.every((c, i) => sameFields(c, p.clips[i])) ? p : settled
    }
  )
  return useEditor.getState().project !== project
}

/** Whether two records hold the very same things. */
const sameFields = <T extends object>(a: T, b: T): boolean =>
  a === b || (Object.keys(a).length === Object.keys(b).length && (Object.keys(a) as (keyof T)[]).every((key) => key in b && a[key] === b[key]))

/** Said when a gap on this track does not close, because all that comes after it belongs to a poster or a prop. */
const gapStays = (project: Project, trackId: string): string =>
  project.tracks.some((t) => t.id === trackId && isPropSoundLane(t))
    ? 'The sound of a prop stays with its prop. Drag it to move it by itself.'
    : 'The parts of a poster stay with their poster. Drag one to move it by itself.'

/** An update just pushed a step: the history moved, and a run (if one is writing) now owns that step. */
function startedStep(past: Project[]): void {
  historyEpoch++
  lastRun = activeRunKey === null ? null : { key: activeRunKey, epoch: historyEpoch, past }
}

/** Opens a group if none is open: its owner, or null (and nothing changed) when one already is. */
function openGroup(): { dirty: boolean } | null {
  if (pendingSnapshot !== null) return null
  const s = useEditor.getState()
  pendingSnapshot = s.project
  groupOwner = { dirty: s.dirty }
  return groupOwner
}

/**
 * Closes the open group, pushing its snapshot when the project changed;
 * afterCommit is NOT run here (commit() runs it). Returns the owner of the
 * group it closed, or null when none was open.
 */
function closeGroup(): { dirty: boolean } | null {
  const snapshot = pendingSnapshot
  const owner = groupOwner
  pendingSnapshot = null
  groupOwner = null
  if (snapshot && snapshot !== useEditor.getState().project) {
    historyEpoch++
    useEditor.setState((s) => ({
      past: [...s.past, snapshot].slice(-HISTORY_LIMIT),
      future: [],
      dirty: true
    }))
  }
  return snapshot ? owner : null
}

/** Opens the group again for the same owner, from the project as it is now (undo/redo mid-drag). */
function reopenGroup(owner: { dirty: boolean }): void {
  pendingSnapshot = useEditor.getState().project
  groupOwner = owner
}

/** The opener's commit: closes its group (and runs what waited on it) only if that group is still the one open. */
function commitGroup(owner: { dirty: boolean }): void {
  if (groupOwner !== owner) return
  useEditor.getState().commit()
}

/**
 * The opener's way back: the project as it was when its group opened, with
 * no step and Redo untouched. Nothing if its group is no longer the one open
 * (a project swap ended it).
 */
function rollBackGroup(owner: { dirty: boolean }): void {
  if (groupOwner !== owner || pendingSnapshot === null) return
  const snapshot = pendingSnapshot
  pendingSnapshot = null
  groupOwner = null
  useEditor.setState({ project: snapshot, dirty: owner.dirty })
  for (const run of afterCommit.splice(0)) run()
}

/**
 * Runs `land` now when no group is open, or after the open one's commit
 * (its own undo step, after the gesture's). `left` is true when the project
 * it was for has been replaced meanwhile.
 */
function whenNoGroup(land: (left: boolean) => void): void {
  if (pendingSnapshot === null) {
    land(false)
    return
  }
  const generation = useEditor.getState().projectGeneration
  afterCommit.push(() => {
    const left = useEditor.getState().projectGeneration !== generation
    // Another group opened in the same commit's queue (a build's): wait for that one too.
    if (!left && pendingSnapshot !== null) whenNoGroup(land)
    else land(left)
  })
}

/**
 * A group of its own for a build whose waits are over, opened after the open
 * one's commit (a drag held when the waits ended keeps its own step), if
 * `still()` says the build should go on; null otherwise or if the project was
 * replaced meanwhile.
 */
function groupWhenFree(still: () => boolean): Promise<{ dirty: boolean } | null> {
  return new Promise((resolve) => whenNoGroup((left) => resolve(left || !still() ? null : openGroup())))
}

/**
 * A split's two files on the project as it is now, one undo step: the lanes,
 * or the files its halves were missing (shared/edit/splitVocals.ts `landSplit`,
 * which asks again whether it still can). The Vocals are selected only while
 * the selection is what it was at the press: a split takes minutes on a small
 * computer, and by then a Delete or a slider may be meant for another clip.
 */
function landVocals(clipId: string, ask: SplitAsk, files: SplitFiles, selected: readonly string[]): void {
  const state = useEditor.getState()
  const landing = landSplit(state.project, clipId, ask, files)
  if (!landing.ok) {
    state.notify(landing.why)
    return
  }
  state.update(() => landing.project)
  state.notify(ask.again ? SPLIT_LANDED_AGAIN : SPLIT_LANDED, 'info')
  const now = state.selectedClipIds
  const untouched = now.length === selected.length && now.every((id, i) => id === selected[i])
  if (landing.vocalsClipId !== null && untouched) state.select(landing.vocalsClipId)
}

/** After Unmute, or Restore its own sound: a clip whose Vocals and Music are heard now plays twice, and that is said. */
function sayPlayingToo(clipId: string): void {
  const { project, notify } = useEditor.getState()
  const line = playingTooLine(project, clipId)
  if (line !== null) notify(line, 'info')
}

/** A project swap: the group, the run and what waited on the group end with the project they were in. */
function historyReplaced(): void {
  pendingSnapshot = null
  groupOwner = null
  historyEpoch++
  lastRun = null
}

/** After the swap's set(): each waiting landing is told its project was replaced. */
function runLeftLandings(): void {
  for (const run of afterCommit.splice(0)) run()
}

/**
 * Keyframes the store may write: a clip's own and its mask's. Never a
 * followed crop's x or y (`cropX`/`cropY`): those are in `KeyedProperty` for
 * the compiler's type only, and are compiled from the file's subject track
 * every time they are read (reframe/keys.ts) — stored, a speed change or a
 * frame-rate change would leave them stale (docs/CLIPS.md §4.7).
 */
function storableKey(property: KeyedProperty): boolean {
  return KEYED_PROPERTIES.includes(property) || MASK_PROPERTIES.includes(property)
}

/* --------------------------------------------------------------- reframe */

/*
 * The reframe's analyses (docs/CLIPS.md §4.7), plumbed the way downloads are
 * (`collecting` above): main runs the job, `setJobs` sees it finish and PULLS
 * the track, so a reload (Cmd+R) between the two loses nothing; main hands a
 * track back once and answers every later collect `already`, so a reload
 * after it does not follow again. These are module-level re-entry guards and
 * this window's own notes, not state anything draws: a reload empties them.
 */
const reframeCollecting = new Set<string>()
const reframeReported = new Set<string>()
/** Jobs seen finished in a broadcast: `pending` is never set back to one of them. */
const reframeFinished = new Set<string>()
/** asset id → clips asked to follow while its analysis was being started: they ride on the request. */
const reframeStarting = new Map<string, Set<string>>()
/** job id → clips asked to follow that file once its job was already running: they follow when it lands. */
const reframeAlso = new Map<string, Set<string>>()
/**
 * job id → the project it was asked in, by the project's own id: a save (the
 * first Cmd+S of an untitled project, Save As) changes the path but not the
 * work, and the path refused a track the user was still waiting for. Absent
 * after a reload: the track is then adopted by its asset id, as a download is.
 */
const reframeAskedIn = new Map<string, string | null>()

const editor = (): EditorState => useEditor.getState()

function setReframe(patch: (r: ReframeStatus) => Partial<ReframeStatus>): void {
  useEditor.setState((s) => ({ reframe: { ...s.reframe, ...patch(s.reframe) } }))
}

function rememberAlso(jobId: string, clipIds: Iterable<string>): void {
  const set = reframeAlso.get(jobId) ?? new Set<string>()
  for (const id of clipIds) set.add(id)
  reframeAlso.set(jobId, set)
}

/** The file's `size:mtime` key as main computes it, or null when it cannot be read. */
async function fileKeyOf(path: string): Promise<string | null> {
  try {
    return (await window.forge.fileKeys([path]))[path] ?? null
  } catch {
    return null
  }
}

/**
 * The face finder on disk before any analysis: asked when the last answer was
 * not "present", and fetched when it is not — the press that got here named
 * its size ("gets the face finder, 1.1 MB, first time", the dock's label), so
 * the fetch is what was asked for. Its progress rides in `reframe.fetching`.
 */
async function ensureFaceModel(): Promise<boolean> {
  try {
    // Asked again unless it was on disk at the last answer: a fetch elsewhere changes it.
    const known = editor().reframe.model
    let model: ModelStatus = known?.present ? known : await window.forge.faceModel({})
    if (!model.present) {
      setReframe(() => ({ fetching: { progress: 0, message: `Getting ${model.label}` } }))
      const stop = window.forge.onFaceModelProgress((update: FaceModelProgress) => setReframe(() => ({ fetching: update })))
      try {
        model = await window.forge.faceModel({ download: true })
      } finally {
        stop()
        setReframe(() => ({ fetching: null }))
      }
    }
    editor().setReframeModel(model)
    if (!model.present) {
      editor().notify(REFRAME_FAILURES['model-missing'])
      return false
    }
    return true
  } catch (err) {
    setReframe(() => ({ fetching: null }))
    editor().notify(caughtError(err))
    return false
  }
}

/**
 * Follow the subject on `clipIds`, all clips of one file: the track already
 * here for this file's key and version is followed at once; otherwise the face
 * finder is made sure of and the analysis is asked for. Resolves once the job
 * is QUEUED, or the follow has landed.
 */
async function startReframe(assetId: string, clipIds: string[], phrase?: string): Promise<ReframeStarted> {
  const { project, notify, reframe } = editor()
  const asset = project.assets.find((a) => a.id === assetId)
  if (!asset || asset.kind !== 'video') {
    notify('Follow the subject works on video clips', 'info')
    return { kind: 'refused' }
  }
  // 1g is not built (§4.5): a phrase is refused here, before any job, with its reason. The dock greys the field.
  if (phrase !== undefined && phrase.trim() !== '') {
    notify(REFRAME_FAILURES['phrase-needs-ground'], 'info')
    return { kind: 'refused' }
  }
  // Decided from the helper's capabilities (App.tsx, reframeHelperFrom), never from its prose.
  if (reframe.helper === 'missing') {
    notify(REFRAME_FAILURES['no-helper'], 'info')
    return { kind: 'refused' }
  }
  // This file is being found already: these clips follow when it lands. One job per file.
  const running = reframe.pending[assetId]
  if (running) {
    rememberAlso(running, clipIds)
    return { kind: 'job', jobId: running }
  }
  const starting = reframeStarting.get(assetId)
  if (starting) {
    for (const id of clipIds) starting.add(id)
    return { kind: 'refused' }
  }
  const asking = new Set(clipIds)
  reframeStarting.set(assetId, asking)
  try {
    /*
     * The track for THIS file, at this version, is already the project's —
     * the clip was unfollowed, or another clip of the file follows: no job.
     * The key is main's own (`fileKey`, size and mtime), so a file replaced
     * under the same name is analysed again.
     */
    const existing = project.subjects?.[assetId]
    if (existing && existing.version === SUBJECT_TRACK_VERSION) {
      const key = await fileKeyOf(asset.path)
      if (key !== null && key === existing.key) {
        landTrack(assetId, editor().project.subjects?.[assetId] ?? existing, [...asking])
        return { kind: 'landed' }
      }
    }
    if (!(await ensureFaceModel())) return { kind: 'refused' }
    if (!asset.width || !asset.height) {
      notify(`${asset.name} has no size on it — import it again`)
      return { kind: 'refused' }
    }
    const request: ReframeAnalyseRequest = {
      assetId,
      path: asset.path,
      width: asset.width,
      height: asset.height,
      name: asset.name,
      clipIds: [...asking]
    }
    const job = await window.forge.analyseSubjects(request)
    reframeAskedIn.set(job.id, editor().project.id ?? null)
    // Clips asked for while the request was on its way.
    const late = [...asking].filter((id) => !request.clipIds.includes(id))
    if (late.length > 0) rememberAlso(job.id, late)
    // Busy until a broadcast says otherwise — unless one already has.
    if (!reframeFinished.has(job.id)) setReframe((r) => ({ pending: { ...r.pending, [assetId]: job.id } }))
    return { kind: 'job', jobId: job.id }
  } catch (err) {
    notify(caughtError(err))
    return { kind: 'refused' }
  } finally {
    reframeStarting.delete(assetId)
  }
}

/**
 * Remove from project's body (`removeAsset`, `confirmRemoveAsset`): ONE
 * `update()`, so one undo step brings the file, its clips, their followers
 * and its records back exactly, and redo takes them again. A transcription
 * or a depth bake of the file in flight is cancelled (each lander also
 * refuses a file no longer in the project, should it finish first), and the
 * selection — and with it the Trimmer dock — lets go of every clip that went.
 * No bridge call reads or writes the file: nothing on disk changes.
 */
function takeAssetOut(assetId: string): void {
  const state = editor()
  if (state.transcribing[assetId]) state.cancelTranscribe(assetId)
  if (state.baking[assetId]) state.cancelBake(assetId)
  state.update((p) => removeAssets(p, [assetId]))
  // A photo picked in One photo or Grid split is forgotten with its file (Round 7, item 20).
  const chosen = state.chosenPhoto
  if (Object.values(chosen).includes(assetId)) {
    useEditor.setState({
      chosenPhoto: Object.fromEntries(Object.entries(chosen).filter(([, id]) => id !== assetId))
    })
  }
  const left = new Set(editor().project.clips.map((c) => c.id))
  useEditor.setState((s) => {
    const selectedClipIds = s.selectedClipIds.filter((id) => left.has(id))
    const selectedClipId = s.selectedClipId !== null && left.has(s.selectedClipId) ? s.selectedClipId : null
    return selectedClipIds.length === s.selectedClipIds.length && selectedClipId === s.selectedClipId
      ? s
      : { selectedClipIds, selectedClipId }
  })
}

/**
 * Props' sounds at their level (propLevels.ts). One that landed before its
 * voice was read gets it when that is: history-neutral, as `fillAssetPath`
 * writes a bake, so it is no step of its own; an undo or a redo that brings
 * one back from before the reading gives it again. `found`: the project before
 * the edit, or before the gesture it is a step of.
 */
function withSoundLevels(project: Project, found?: Project): Project {
  const later = (): void => {
    const now = editor().project
    const levelled = withSoundLevels(now)
    if (levelled !== now) useEditor.setState({ project: levelled, dirty: true })
  }
  return atTheirLevel(project, later, found)
}

/** A printed picture that was not made when its project opened (edit/print.ts isNotMade) is made now that a clip shows it, in the undo step that placed it. */
function printPlaced(clipId: string, step: object): void {
  const { project, setPrintedDots } = editor()
  const clip = project.clips.find((c) => c.id === clipId)
  const asset = project.assets.find((a) => a.id === clip?.assetId)
  if (!asset || !isNotMade(project, asset)) return
  if (asset.cutout?.film) void editor().makeFilmsAgain(true)
  else inOneStep(step, () => void setPrintedDots(clipId, {}))
}

/**
 * A track landing — ONE `update()`, one undo: `Project.subjects[assetId]`,
 * each asked clip's `follow`, and every followed clip's stored crop (a copy
 * of the followed crop's first frame; follow.ts). Then the moments over that
 * file's clips are pulled again with the followed crop (`rebakeFollowed`, with
 * no history entry of its own, §4.7: they were pulled with the centred one).
 */
function landTrack(assetId: string, track: SubjectTrack, clipIds: readonly string[]): void {
  // A gesture is open (a drag's begin() without its commit()): land after it, as an undo step of its own.
  if (pendingSnapshot !== null) {
    // Not into a project opened meanwhile, even one with an asset of the same id (the same file reopened).
    whenNoGroup((left) => {
      if (!left) landTrack(assetId, track, clipIds)
    })
    return
  }
  const state = editor()
  // Its file is not in the project that is open now: there is nothing here to follow.
  if (!state.project.assets.some((a) => a.id === assetId)) return
  const before = state.project
  let dropped = 0
  state.update((p) => {
    const landed = followWithTrack(p, assetId, track, clipIds, p.settings.fps)
    dropped = landed.dropped
    return landed.project
  })
  if (dropped > 0) {
    state.notify(
      `${dropped} framing adjustment${dropped === 1 ? '' : 's'} no longer matched a shot once the file was analysed again, so ${dropped === 1 ? 'it was' : 'they were'} dropped`
    )
  }
  if (editor().project !== before) void editor().rebakeFollowed([assetId])
}

/**
 * Main's reframe jobs, from every `jobs:changed`: `pending` rebuilt from
 * them (`params.assetId`, so a reload still knows which file is busy), and a
 * finished one — done, failed or cancelled — collected once per window.
 * Failed ones are collected too: the collect carries the TYPED reason, where
 * the job's `error` is prose.
 */
function syncReframeJobs(jobs: Job[]): void {
  const ours = jobs.filter((j) => j.presetId === REFRAME_PRESET)
  if (ours.length === 0) return
  const pending = editor().reframe.pending
  let next: Record<string, string> | null = null
  for (const job of ours) {
    const live = job.status === 'queued' || job.status === 'running'
    if (!live) reframeFinished.add(job.id)
    const assetId = typeof job.params?.assetId === 'string' ? job.params.assetId : null
    if (!assetId) continue
    const now: Record<string, string> = next ?? pending
    if (live && now[assetId] !== job.id) next = { ...now, [assetId]: job.id }
    else if (!live && now[assetId] === job.id) {
      const rest = { ...now }
      delete rest[assetId]
      next = rest
    }
  }
  if (next) {
    const settled = next
    setReframe(() => ({ pending: settled }))
  }
  for (const job of ours) {
    if (job.status === 'queued' || job.status === 'running') continue
    // Claimed synchronously, before any await, as a download is.
    if (reframeCollecting.has(job.id)) continue
    reframeCollecting.add(job.id)
    void collectReframe(job.id)
  }
}

async function collectReframe(jobId: string): Promise<void> {
  try {
    const result = await window.forge.collectSubjects(jobId)
    // Handed back before — to this window before a reload: wherever that put it stands. Nothing is touched.
    if (result.kind === 'already') {
      reframeSettledAs(jobId, 'landed')
      return
    }
    if (result.kind === 'failed') {
      reportReframeFailure(jobId, result.reason, result.message)
      reframeSettledAs(jobId, 'failed')
      return
    }
    const askedIn = reframeAskedIn.get(jobId)
    const also = reframeAlso.get(jobId) ?? []
    reframeAlso.delete(jobId)
    if (askedIn !== undefined && askedIn !== (editor().project.id ?? null)) {
      editor().notify('That clip’s subject was found after another project was opened: follow it again there')
      reframeSettledAs(jobId, 'elsewhere')
      return
    }
    landTrack(result.assetId, result.track, [...result.clipIds, ...also])
    reframeSettledAs(jobId, 'landed')
  } catch (err) {
    // Released, so the next broadcast asks again; said once.
    reframeCollecting.delete(jobId)
    if (!reframeReported.has(jobId)) {
      reframeReported.add(jobId)
      editor().notify(caughtError(err))
    }
    // The job itself has ended in main (only an ended job is collected): what waits on it may go on.
    reframeSettledAs(jobId, 'failed')
  }
}

/**
 * A job that ended without a track, in §4.8's words (job.ts
 * `REFRAME_FAILURES`), said once per window. Cancelled is the user's own
 * doing and says nothing. A missing face finder also clears the dock's
 * "present", so its button names the fetch again.
 */
function reportReframeFailure(jobId: string, reason: ReframeFailureReason, message: string): void {
  reframeAlso.delete(jobId)
  if (reason === 'cancelled' || reframeReported.has(jobId)) return
  reframeReported.add(jobId)
  const { notify, reframe, setReframeModel, setReframeHelper } = editor()
  if (reason === 'model-missing' && reframe.model) setReframeModel({ ...reframe.model, present: false })
  if (reason === 'no-helper') setReframeHelper('missing')
  const words = reason === 'failed' ? (message ? plainError(message) : REFRAME_FAILURES.failed) : REFRAME_FAILURES[reason]
  notify(words, reason === 'failed' || reason === 'size-mismatch' ? 'error' : 'info')
}

/* ------------------------------------------------- Best clips: Clip it from a card */

/** What `startReframe` set going: a job (asked now, or already running for the file), a track landed at once, or nothing. */
type ReframeStarted = { kind: 'job'; jobId: string } | { kind: 'landed' } | { kind: 'refused' }

/** How a reframe job ended, as Clip it from a card reads it. */
type ReframeOutcome = 'landed' | 'failed' | 'elsewhere'

/*
 * A reframe job's end, for Clip it from a card's next step (§7.5, §12.1):
 * `collectReframe` says how each job ended, once; whatever waits on a job id
 * is told then, and a job that ended before anyone waited is remembered.
 * Observation only: Reframe does what it did for everyone else.
 */
const reframeOutcomes = new Map<string, ReframeOutcome>()
// Several waiters per job: two cards' clips of one file share its one job (startReframe's "already running").
const reframeWaiters = new Map<string, ((outcome: ReframeOutcome) => void)[]>()

function reframeSettledAs(jobId: string, outcome: ReframeOutcome): void {
  if (reframeOutcomes.has(jobId)) return
  reframeOutcomes.set(jobId, outcome)
  const waiters = reframeWaiters.get(jobId) ?? []
  reframeWaiters.delete(jobId)
  for (const waiter of waiters) waiter(outcome)
}

function reframeSettled(jobId: string): Promise<ReframeOutcome> {
  const known = reframeOutcomes.get(jobId)
  if (known) return Promise.resolve(known)
  return new Promise((resolve) => reframeWaiters.set(jobId, [...(reframeWaiters.get(jobId) ?? []), resolve]))
}

const cardRecord = (key: string): CardClipRecord | undefined => editor().bestClipsClipped[key]

function putCardRecord(record: CardClipRecord): void {
  useEditor.setState((s) => ({ bestClipsClipped: { ...s.bestClipsClipped, [record.key]: record } }))
}

/** One answer to step 0's question at a time (the Save dialog is awaited inside it). */
let answeringQuestion = false

/**
 * Card steps between passing `reframeMayStart` and their job showing in
 * `reframe.pending`: the face finder asked about, the file keyed, the job
 * queued — several awaits, during which no graphics may start (§12.1). Counted
 * as reframes running by `cardWorld`.
 */
let cardReframesStarting = 0

function cardWorld(): CardWorld {
  const s = editor()
  return {
    reframesRunning: Object.keys(s.reframe.pending).length + cardReframesStarting,
    graphicsRunning: s.findingGraphics !== null,
    beatsRunning: cardBeatsRunning
  }
}

/** Resolves once `test` holds, read again after every store change. Re-check after it: another waiter may have gone first. */
function storeUntil(test: () => boolean): Promise<void> {
  if (test()) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = useEditor.subscribe(() => {
      if (!test()) return
      stop()
      resolve()
    })
  })
}

/**
 * One card's chain of steps: its record by key, but only while the record is
 * still the one this chain started for (`jobId`). The same card clipped again
 * after its clip was undone gets a new record under the same key; the old
 * chain then writes nothing into it.
 */
interface CardChain {
  key: string
  jobId: string
}

const chainRecord = (chain: CardChain): CardClipRecord | undefined => {
  const record = cardRecord(chain.key)
  return record && record.jobId === chain.jobId ? record : undefined
}

function markCardStep(chain: CardChain, name: CardStepName, state: CardStepState, text: string): void {
  const record = chainRecord(chain)
  if (record) putCardRecord(withStep(record, name, state, text))
}

/** A waiting step's line, changed only when it says something else. */
function waitLine(chain: CardChain, name: CardStepName, text: string): void {
  const step = chainRecord(chain) && stepOf(chainRecord(chain)!, name)
  if (step && step.state === 'waiting' && step.text !== text) markCardStep(chain, name, 'waiting', text)
}

/**
 * Step 0's answer carried out (§7.5): the card's window as the run, then
 * M0's path — `startIngest`, exact, with the run's words and the link's
 * credit — and the card's record, which the download's end picks up
 * (`settleCardDownload`). The aspect is set only when `cardClipPlan` says (an
 * empty timeline), and only once the download is queued: a refused download
 * changes nothing.
 */
async function sendCard(card: BestClipCard, source: UrlSource, shown: BestClipsResult, plan: Extract<CardClipPlan, { kind: 'go' }>): Promise<void> {
  const t = source.transcript
  const stretch = shown.candidates.windows.find((w) => w.id === card.windowId)
  const run = t && stretch ? cardRun(t, stretch) : null
  if (!t || !run) {
    editor().notify(CARD_GONE_NOTE, 'info')
    return
  }
  const range = runRange(t, run)
  const transcriptFrom: TranscriptFrom = {
    linkKey: source.linkKey,
    keys: source.bySpeechModel ? [] : source.tracks.map((track) => track.key),
    ...(source.bySpeechModel ? { bySpeechModel: true as const } : {}),
    range,
    run,
    headOffsetMs: CLIP_IT_EXACT ? 0 : offsetIntoDownload(range),
    words: runWords(t, run)
  }
  const credit = linkCredit(source.meta, source.url, source.fetchedAt ?? new Date().toISOString())
  const key = cardKey(source.linkKey, card)
  const projectId = editor().project.id ?? null
  putCardRecord(newCardRecord(key, source.linkKey, card, { ...plan, projectId, captionChoice: editor().bestClipsCaptions, musicChoice: editor().bestClipsMusic.song, transitionsChoice: editor().bestClipsTransitions }))
  const id = await editor().startIngest({ url: source.url, range, exact: CLIP_IT_EXACT, clip: { transcriptFrom, credit } })
  if (!id) {
    // Refused or failed to queue (startIngest said why): nothing was sent, nothing changed, and the card can be pressed again.
    useEditor.setState((s) => {
      const rest = { ...s.bestClipsClipped }
      delete rest[key]
      return { bestClipsClipped: rest }
    })
    return
  }
  const record = cardRecord(key)
  if (record) putCardRecord({ ...record, jobId: id })
  // Only ever on an empty timeline of the project it was asked in (cardClipPlan): no clip's crop can change.
  if (plan.aspect !== null && (editor().project.id ?? null) === projectId && editor().project.clips.length === 0) editor().setAspect(plan.aspect)
}

/** A file card's chain id: there is no download job, but a chain is told apart from a later one by its id (`CardChain`). */
let fileCardPlacings = 0

/**
 * Step 0's answer carried out for a card of the person's OWN video (design
 * 9): no download. The aspect is set first, only when `cardClipPlan` says (an
 * empty timeline), so the clip is cropped for the canvas it lands on; then
 * the card's stretch of the file is placed as Clip it on the file's words
 * places one (`placeAssetRange`: where a link's clip lands, cut to the
 * stretch, one undo step), and steps 3 to 5 and the music follow it
 * through the same record. The record's download step says it was not needed.
 */
function placeFileCard(card: BestClipCard, source: UrlSource, shown: BestClipsResult, plan: Extract<CardClipPlan, { kind: 'go' }>): void {
  const t = source.transcript
  const stretch = shown.candidates.windows.find((w) => w.id === card.windowId)
  const run = t && stretch ? cardRun(t, stretch) : null
  const range = t && run ? fileRunStretch(t, run) : null
  if (!source.file || !t || !run || !range) {
    editor().notify(CARD_GONE_NOTE, 'info')
    return
  }
  const key = cardKey(source.linkKey, card)
  const projectId = editor().project.id ?? null
  const jobId = `file-card-${++fileCardPlacings}`
  const record = { ...newCardRecord(key, source.linkKey, card, { ...plan, projectId, captionChoice: editor().bestClipsCaptions, musicChoice: editor().bestClipsMusic.song, transitionsChoice: editor().bestClipsTransitions }), jobId }
  if (plan.aspect !== null && editor().project.clips.length === 0) editor().setAspect(plan.aspect)
  const clipId = editor().placeAssetRange(source.file.assetId, range.startMs, range.endMs)
  if (clipId === null) {
    putCardRecord(notLanded(record, STEP_TEXT.placeFailed))
    return
  }
  putCardRecord({ ...withStep(record, 'download', 'done', STEP_TEXT.notNeeded), clipId })
  void runCardSteps({ key, jobId })
}

/**
 * A download ended: when it is a card's, its record says so, and a landed
 * clip's steps start. Every other download (M0's Clip it, a plain Get) has no
 * record and nothing happens.
 */
function settleCardDownload(
  jobId: string,
  outcome: { kind: 'landed'; clipId: string } | { kind: 'other-project' } | { kind: 'failed' }
): void {
  const record = Object.values(editor().bestClipsClipped).find((r) => r.jobId === jobId)
  if (!record || stepOf(record, 'download')?.state !== 'running') return
  if (outcome.kind !== 'landed') {
    putCardRecord(notLanded(record, outcome.kind === 'other-project' ? STEP_TEXT.otherProject : STEP_TEXT.downloadFailed))
    return
  }
  putCardRecord({ ...withStep(record, 'download', 'done', STEP_TEXT.landed), clipId: outcome.clipId })
  void runCardSteps({ key: record.key, jobId })
}

/**
 * A download ended: when it is the link's latest Clip download
 * (`UrlSource.clipJob`, set only by `clipItFromLink`), its line says how
 * (fine-tuning Round 6, item 6). Only a 'running' record with the same job id
 * moves, so the many `setJobs` broadcasts a second change nothing more, and a
 * job whose record Add another clip cleared changes nothing. A failure or a
 * stop gives the Clip download button back; a landing keeps the clip's id,
 * so an undo that takes it off gives the button back too (`linkClipView`).
 */
function settleLinkClip(
  jobId: string,
  outcome: { kind: 'landed'; clipId: string } | { kind: 'other-project' } | { kind: 'failed'; error: string | null } | { kind: 'stopped' }
): void {
  /*
   * The record Get transcript's Stop would put back moves too: a Clip download
   * that ends while Get transcript is reading again would otherwise come back
   * "running" for good (a landed job is never broadcast again).
   */
  if (transcriptBefore?.record) {
    const moved = settledLinkRecord(transcriptBefore.record, jobId, outcome)
    if (moved) transcriptBefore = { ...transcriptBefore, record: moved }
  }
  const job = editor().urlSource?.clipJob
  if (!job || job.id !== jobId || job.state !== 'running') return
  useEditor.setState((s) => {
    const moved = s.urlSource ? settledLinkRecord(s.urlSource, jobId, outcome) : null
    return moved ? { urlSource: moved } : {}
  })
}

/** A link's record with its running Clip download (`jobId`) ended as `outcome`; null when it is not that job's, or not running. */
function settledLinkRecord(
  now: UrlSource,
  jobId: string,
  outcome: { kind: 'landed'; clipId: string } | { kind: 'other-project' } | { kind: 'failed'; error: string | null } | { kind: 'stopped' }
): UrlSource | null {
  if (now.clipJob?.id !== jobId || now.clipJob.state !== 'running') return null
  const clipJob: LinkClipJob =
    outcome.kind === 'landed'
      ? { id: jobId, state: 'landed', clipId: outcome.clipId }
      : outcome.kind === 'failed'
        ? { id: jobId, state: 'failed', error: outcome.error }
        : { id: jobId, state: outcome.kind }
  const back = outcome.kind === 'failed' || outcome.kind === 'stopped'
  return { ...now, clipJob, ...(back ? { clipped: false } : {}) }
}

/** Steps 3, 4 and 5 in turn (§7.5), then the music and the transitions (the clip maker's lane 4). Each ends its own line whatever happens, so the next one still runs. */
async function runCardSteps(chain: CardChain): Promise<void> {
  try {
    await cardReframeStep(chain)
  } catch {
    markCardStep(chain, 'reframe', 'failed', STEP_TEXT.reframeFailed)
  }
  try {
    cardCaptionsStep(chain)
  } catch {
    markCardStep(chain, 'captions', 'skipped', STEP_TEXT.clipGone)
  }
  try {
    await cardGraphicsStep(chain)
  } catch {
    markCardStep(chain, 'graphics', 'failed', STEP_TEXT.graphicsFailed)
  }
  try {
    await cardMusicStep(chain)
  } catch {
    markCardStep(chain, 'music', 'failed', STEP_TEXT.musicFailed)
  }
  try {
    cardTransitionsStep(chain)
  } catch {
    markCardStep(chain, 'transitions', 'failed', STEP_TEXT.transitionsFailed)
  }
}

/**
 * The transitions step (the clip maker's lane 4, piece 2; transitions.ts
 * `joinCard`), after the music: with Transitions On at the press and a card of
 * the owner's own video, the built-in dissolve anchored at the join with the
 * card clip before it — nothing moves, nothing gets longer, one undo step —
 * when that clip has the footage for it. Off, or a link's card: skipped, said.
 * No AI helper or model call, so it has no place in the order rule (§12.1).
 */
function cardTransitionsStep(chain: CardChain): void {
  const record = chainRecord(chain)
  if (!record) return
  if (!record.transitionsChoice) return markCardStep(chain, 'transitions', 'skipped', STEP_TEXT.transitionsOff)
  if (!transitionsApply(record.linkKey)) return markCardStep(chain, 'transitions', 'skipped', STEP_TEXT.transitionsLink)
  const clip = cardClip(chain)
  if (!clip) return markCardStep(chain, 'transitions', 'skipped', STEP_TEXT.clipGone)
  const out = joinCard(editor().project, { clipId: clip.id, placed: cardClipsHere() })
  if (out.kind === 'joined') {
    const next = out.project
    editor().update(() => next)
  }
  const line = transitionsStepLine(out.kind)
  markCardStep(chain, 'transitions', line.state, line.text)
}

/**
 * The music this session laid into each project (by project id), every
 * version, as `bedSignature`s: the music step tells music it laid (an undo
 * back to an earlier version included) from music changed by hand
 * (music.ts `bedState`).
 */
const musicLaid = new Map<string, BedSignature[]>()

/** The clips a card placed in the project open now: its records' clips that are on this timeline. */
function cardClipsHere(): string[] {
  const p = editor().project
  const here = p.id ?? null
  const ids = new Set(p.clips.map((c) => c.id))
  return Object.values(editor().bestClipsClipped)
    .filter((r) => r.projectId === here && r.clipId !== null && ids.has(r.clipId))
    .map((r) => r.clipId as string)
}

/**
 * The music step (the clip maker's lane 4, design 2; music.ts `layMusic`):
 * with a song chosen at the press, ONE song under every clip a card placed in
 * this project, on a lane of its own the export and the preview duck under
 * speech, laid again to the new end by a later card — the song imported
 * into the project (when it is not there) in the SAME update, one undo step.
 * Off: skipped, nothing touched. A project with music of its own, or music
 * this step laid and the owner changed: left exactly as it is, said.
 */
async function cardMusicStep(chain: CardChain): Promise<void> {
  const record = chainRecord(chain)
  if (!record) return
  const song = record.musicChoice
  if (!song) return markCardStep(chain, 'music', 'skipped', STEP_TEXT.musicOff)
  if (!cardClip(chain)) return markCardStep(chain, 'music', 'skipped', STEP_TEXT.clipGone)
  let asset = songAsset(editor().project, song.path)
  let fresh = false
  if (!asset) {
    try {
      const { assets } = await window.forge.probe([song.path], editor().project.settings.fps)
      asset = assets[0]
    } catch {
      asset = undefined
    }
    if (!songUsable(asset)) return markCardStep(chain, 'music', 'failed', STEP_TEXT.musicUnreadable)
    fresh = true
  }
  /*
   * The sync (lane 4, piece 3): wanted when Transitions was On at the press for
   * a card of the owner's own video and the project (with this card's join,
   * which the next step lays, foreseen) has a blended join of this lane, and
   * only when the song is going to be laid. The beats are asked between the
   * probe and the lay, so everything below is read again after them.
   */
  let fit: { slide: number; worstMs: number } | { miss: BeatMiss } | null = null
  const wanted = beatsWanted(chain, record, asset!)
  if (wanted) {
    const beats = await songBeats(chain, song.path, asset!)
    if (beats.kind === 'miss') fit = { miss: beats.miss }
    else {
      const now = musicPlan(chain, asset!)
      // The plan moved on while the beats were read (a blend or a clip gone): nothing to fit, so the plain line, not a miss.
      const joins = now ? now.joins.filter((j) => j >= now.start && j < now.end) : []
      const found = now && joins.length > 0 ? fitBeats({ beats: beats.beats, joins, fps: now.fps, songFrames: asset!.durationFrames, start: now.start, end: now.end }) : null
      fit = found ? { slide: found.slide, worstMs: found.worstMs } : joins.length > 0 ? { miss: 'unread' } : null
    }
  }
  // Read again after the probe and the beats: the chain, the clip and the project may have moved on.
  if (!chainRecord(chain)) return
  if (!cardClip(chain)) return markCardStep(chain, 'music', 'skipped', STEP_TEXT.clipGone)
  const project = editor().project
  const known = fresh ? songAsset(project, song.path) : project.assets.find((a) => a.id === asset!.id)
  const use = known ?? asset!
  const withSong = known ? project : { ...project, assets: [...project.assets, use] }
  const key = project.id ?? ''
  // No fit (not wanted, or not to be had): the slide the music already has is kept, so an earlier card's fit stays —
  // but only when it is this song's: another song chosen since starts from its own start, not from the old one's fit.
  const before = musicClips(withSong)[0]
  const slide = fit && 'slide' in fit ? fit.slide : before && before.assetId === use.id ? before.inPoint : 0
  const out = layMusic(withSong, { asset: use, placed: cardClipsHere(), laid: musicLaid.get(key) ?? [], slide })
  const plain = musicStepLine(out.kind)
  const laidNow = out.kind === 'laid' || out.kind === 'again'
  const text = laidNow && fit ? musicBeatLine(out.kind === 'again', 'slide' in fit ? { worstMs: fit.worstMs, fps: withSong.settings.fps } : fit) : plain.text
  if (laidNow && out.project !== withSong) {
    const next = out.project
    editor().update(() => next)
    musicLaid.set(key, [...(musicLaid.get(key) ?? []), bedSignature(musicClips(next))])
  } else if (laidNow) {
    // Unchanged: remembered all the same (a bed laid in an earlier session is now this session's).
    const signature = bedSignature(musicClips(withSong))
    if (!(musicLaid.get(key) ?? []).includes(signature)) musicLaid.set(key, [...(musicLaid.get(key) ?? []), signature])
  }
  markCardStep(chain, 'music', plain.state, text)
}

/**
 * What the music step would lay now, for the sync: the song's span under the
 * cards' clips and the joins of this lane it is fitted to (`laneJoins`, plus
 * this card's own join when the transitions step after this one will blend it:
 * `joinCard` asked of the project as it stands, which is what that step will
 * ask, since laying the song moves no picture). Null when the song would not
 * be laid (music of the project's own, changed by hand, no card clip).
 */
function musicPlan(chain: CardChain, asset: MediaAsset): { start: number; end: number; fps: number; joins: number[] } | null {
  const record = chainRecord(chain)
  const clip = cardClip(chain)
  if (!record || !clip) return null
  const p = editor().project
  const project = p.assets.some((a) => a.id === asset.id) ? p : { ...p, assets: [...p.assets, asset] }
  const placed = cardClipsHere()
  const dry = layMusic(project, { asset, placed, laid: musicLaid.get(project.id ?? '') ?? [], newId: () => 'dry' })
  if ((dry.kind !== 'laid' && dry.kind !== 'again') || dry.pieces.length === 0) return null
  const joins = laneJoins(project, placed)
  if (record.transitionsChoice && transitionsApply(record.linkKey)) {
    const own = joinCard(project, { clipId: clip.id, placed })
    if (own.kind === 'joined') joins.push(clip.start + Math.floor(own.frames / 2))
  }
  const first = dry.pieces[0]
  const last = dry.pieces[dry.pieces.length - 1]
  return { start: first.start, end: last.start + last.duration, fps: project.settings.fps, joins: joins.sort((a, b) => a - b) }
}

/** The sync is wanted for this card: Transitions On for the owner's own video, the song to be laid, and a blended join to fit. */
function beatsWanted(chain: CardChain, record: CardClipRecord, asset: MediaAsset): boolean {
  if (!record.transitionsChoice || !transitionsApply(record.linkKey)) return false
  return (musicPlan(chain, asset)?.joins.length ?? 0) > 0
}

/** How long the music step waits for the helper's beats before it lays the song without them (the analysis of a song takes seconds). */
export const BEATS_WAIT_MS = 120_000

/**
 * The beats of each song this session (by its path and the window asked: the
 * whole song), kept once read: the analysis takes seconds, and every later
 * card fits the same song again. Only a reading is kept (one with no beats in
 * it included); a failure is not, so a later card asks again.
 */
const songBeatsRead = new Map<string, SongBeats>()

/** Beat analyses the music step asked for and the helper has not yet answered: they hold every card's graphics back (§12.1). */
let cardBeatsRunning = 0

/**
 * The song's beats for the sync, from the AI helper (`audio.beats`), or why
 * not: the helper cannot read beats here (absent, starting, the method missing
 * or degraded: `helperCan`), or it failed, took longer than `BEATS_WAIT_MS`,
 * or found none. Never an error's text (it could name a path). The ORDER
 * (§12.1): asked only while no graphics run is out (`beatsMayStart`), and
 * counted as running from the same synchronous turn as that check until the
 * helper answers (even after the step stopped waiting), so no card's graphics
 * start meanwhile.
 */
async function songBeats(chain: CardChain, path: string, asset: MediaAsset): Promise<{ kind: 'beats'; beats: SongBeats } | { kind: 'miss'; miss: BeatMiss }> {
  const endMs = Math.round((asset.durationFrames / editor().project.settings.fps) * 1000)
  const key = `${path}|0-${endMs}`
  const kept = songBeatsRead.get(key)
  if (kept) return kept.beats.length > 0 ? { kind: 'beats', beats: kept } : { kind: 'miss', miss: 'unread' }
  if (!helperCan(editor().helperStatus, SIDECAR_METHODS.beats)) return { kind: 'miss', miss: 'no-helper' }
  // A chain whose record or clip is gone (undone, New Project, Open) asks the helper for nothing.
  const alive = (): boolean => Boolean(chainRecord(chain) && cardClip(chain))
  while (!beatsMayStart(cardWorld())) {
    if (!alive()) return { kind: 'miss', miss: 'unread' }
    waitLine(chain, 'music', STEP_TEXT.waitingOther)
    await storeUntil(() => beatsMayStart(cardWorld()) || !alive())
  }
  if (!alive()) return { kind: 'miss', miss: 'unread' }
  // Asked again after the wait: the helper may have stopped or restarted meanwhile.
  if (!helperCan(editor().helperStatus, SIDECAR_METHODS.beats)) return { kind: 'miss', miss: 'no-helper' }
  // The check passed in this synchronous turn: claim it now, before any await.
  cardBeatsRunning++
  markCardStep(chain, 'music', 'running', STEP_TEXT.musicBeatReading)
  let released = false
  const release = (): void => {
    if (released) return
    released = true
    cardBeatsRunning--
    // A store change, so a card's graphics waiting on `graphicsMayStart` reads the world again.
    useEditor.setState({})
  }
  // Through a resolved promise, so a bridge that throws at once still ends in the catch and the release below.
  const asked = Promise.resolve()
    .then(() => window.forge.analyseBeats(path, { startMs: 0, endMs }))
    .then((analysis): SongBeats | null => {
      const beats: SongBeats = {
        bpm: Number(analysis?.bpm) || 0,
        beats: Array.isArray(analysis?.beats) ? analysis.beats.filter((t) => Number.isFinite(t)) : [],
        downbeats: Array.isArray(analysis?.downbeats) ? analysis.downbeats.filter((t) => Number.isFinite(t)) : []
      }
      songBeatsRead.set(key, beats)
      return beats
    })
    .catch(() => null)
    .finally(release)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), BEATS_WAIT_MS)
  })
  const answer = await Promise.race([asked, late])
  clearTimeout(timer)
  if (answer === 'late' || answer === null || answer.beats.length === 0) return { kind: 'miss', miss: 'unread' }
  return { kind: 'beats', beats: answer }
}

function cardClip(chain: CardChain): Clip | null {
  const id = chainRecord(chain)?.clipId
  return id ? (editor().project.clips.find((c) => c.id === id) ?? null) : null
}

/**
 * Step 3: follow the subject, when the canvas is narrower than the clip's own picture (9:16 or 1:1 over a landscape video), the AI helper is
 * there and the face finder is ON DISK — asked of main without fetching it;
 * a missing one is named, never fetched (the Trimmer's Follow the subject is
 * the press that gets it, with its size). Else the crop stays centred, said.
 *
 * The order (§12.1): it waits while a graphics run is out, and it CLAIMS the
 * reframe in the same synchronous turn as that check (`cardReframesStarting`),
 * before its first await, so no card's graphics can start between the check
 * and the job showing in `reframe.pending`. The claim is held until the job
 * has ended.
 */
async function cardReframeStep(chain: CardChain): Promise<void> {
  const record = chainRecord(chain)
  const clip = cardClip(chain)
  if (!record) return
  if (!clip) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.clipGone)
  if (!record.reframe) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeNotNarrower)
  if (!followCandidates(editor().project).some((c) => c.id === clip.id)) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeNothing)
  // A canvas narrower than the clip's own picture (a landscape video on 9:16 or 1:1): the crop has room to follow (reframe/path.ts, x axis).
  const asset = editor().project.assets.find((a) => a.id === clip.assetId)
  if (!asset || !narrowerThan(editor().project.settings, { width: asset.width ?? 0, height: asset.height ?? 0 })) {
    return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeNotNarrower)
  }
  const helper = editor().reframe.helper
  if (helper === 'missing') return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeNoHelper)
  if (helper !== 'ready') return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeStarting)
  while (!reframeMayStart(cardWorld())) {
    waitLine(chain, 'reframe', STEP_TEXT.waitingOther)
    await storeUntil(() => reframeMayStart(cardWorld()))
  }
  // The check passed in this synchronous turn: claim it now, before any await.
  cardReframesStarting++
  try {
    if (!cardClip(chain)) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.clipGone)
    markCardStep(chain, 'reframe', 'running', STEP_TEXT.reframeRunning)
    waitLine(chain, 'graphics', STEP_TEXT.graphicsWaiting)
    let model = editor().reframe.model
    if (!model?.present) {
      model = await window.forge.faceModel({})
      editor().setReframeModel(model)
    }
    if (!model.present) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeNoModel)
    // A Find graphics the user pressed while that was asked: let it finish first (the claim holds every card's graphics back).
    while (!reframeMayStart(cardWorld())) await storeUntil(() => reframeMayStart(cardWorld()))
    const now = cardClip(chain)
    if (!now) return markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.clipGone)
    const started = await startReframe(now.assetId, [now.id])
    const landedText = (): string => (cardClip(chain) ? STEP_TEXT.reframeDone : STEP_TEXT.clipGone)
    if (started.kind === 'landed') return markCardStep(chain, 'reframe', cardClip(chain) ? 'done' : 'skipped', landedText())
    if (started.kind === 'refused') return markCardStep(chain, 'reframe', 'failed', STEP_TEXT.reframeFailed)
    const r = chainRecord(chain)
    if (r) putCardRecord({ ...r, reframeJobId: started.jobId })
    const outcome = await reframeSettled(started.jobId)
    const after = chainRecord(chain)
    if (after) putCardRecord({ ...after, reframeJobId: null })
    if (outcome === 'landed') markCardStep(chain, 'reframe', cardClip(chain) ? 'done' : 'skipped', landedText())
    else if (outcome === 'elsewhere') markCardStep(chain, 'reframe', 'skipped', STEP_TEXT.reframeElsewhere)
    else markCardStep(chain, 'reframe', 'failed', STEP_TEXT.reframeFailed)
  } finally {
    cardReframesStarting--
  }
}

/**
 * Step 4 (`captionsStep`): into a new project or onto an empty timeline,
 * captions on in ONE update (one undo step), with Smart placement when a clip
 * the captions come from has a subject track (§5.4, `captionsHaveSubjects`)
 * and the captions choice the card's record took at the press (Smart 2 or 3,
 * or Custom's font, size and place: captionChoice.ts) in that same update;
 * already so, no step at all. Into an existing edit, the project's captions
 * are left exactly as they are.
 */
function cardCaptionsStep(chain: CardChain): void {
  const record = chainRecord(chain)
  const clip = cardClip(chain)
  if (!record) return
  if (!clip) return markCardStep(chain, 'captions', 'skipped', STEP_TEXT.clipGone)
  if (!editor().project.transcripts[clip.assetId]) return markCardStep(chain, 'captions', 'skipped', STEP_TEXT.captionsNoWords)
  const p = editor().project
  const step = captionsStep(record.captions, p.captions, captionsHaveSubjects({ ...p, captions: { ...p.captions, enabled: true } }), record.captionChoice)
  if (step.change) {
    const change = step.change
    editor().update((q) => ({ ...q, captions: applyCaptionsChange(q.captions, change) }))
  }
  markCardStep(chain, 'captions', step.state, step.text)
}

/**
 * Step 5: Find graphics over the clip (`findGraphics`: the model when one
 * answers, else the baseline; its own undo step), ONLY once this clip's
 * reframe has ended or never started, no reframe analysis runs or is being
 * started at all (`graphicsMayStart`, §12.1), and no other graphics run is
 * out. The rule is read again in the very turn findGraphics is called: every
 * waiting chain is released by the same store change, and only the first
 * may go.
 */
async function cardGraphicsStep(chain: CardChain): Promise<void> {
  const ready = (): boolean => {
    const record = chainRecord(chain)
    return !record || !cardClip(chain) || graphicsMayStart(record, cardWorld())
  }
  while (!ready()) {
    waitLine(chain, 'graphics', STEP_TEXT.waitingOther)
    await storeUntil(ready)
  }
  const clip = cardClip(chain)
  if (!chainRecord(chain)) return
  if (!clip) return markCardStep(chain, 'graphics', 'skipped', STEP_TEXT.clipGone)
  if (!holdsSpeech(editor().project, clip)) return markCardStep(chain, 'graphics', 'skipped', STEP_TEXT.graphicsNoWords)
  markCardStep(chain, 'graphics', 'running', STEP_TEXT.graphicsRunning)
  const before = editor().lastGraphics
  // 'stopped' only when this call's own run ended on the person's Stop: no failure (Round 7 follow-up).
  const outcome = await editor().findGraphics(clip.id)
  const after = editor().lastGraphics
  if (after !== before && after?.clipId === clip.id) {
    const { placed, waiting } = cardGraphicsCount(editor().project, clip.id)
    markCardStep(chain, 'graphics', 'done', graphicsResultText(placed, waiting))
  } else if (outcome === 'stopped') markCardStep(chain, 'graphics', 'skipped', STEP_TEXT.graphicsStopped)
  else markCardStep(chain, 'graphics', 'failed', STEP_TEXT.graphicsFailed)
}
