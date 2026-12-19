import type { WordRun } from '../ingest/captions'
import type { Clip, Project, ProjectSettings } from '../timeline'
import type { Transcript } from '../transcript'
import { CLIPS_GRAPHIC_RULE } from '../graphics/apply'
import { ASPECTS, type AspectKey } from '../render/aspect'
import { footageOf } from '../graphics/sound'
import { clipSegments, type ClipWindow } from './windows'
import { choiceEffect, frozenChoice, ONE_LOOK, type CaptionsChange, type CardCaptions } from './captionChoice'
import { frozenSong, type MusicOutcome, type MusicSong } from './music'
import type { TransitionOutcome } from './transitions'

/**
 * Clip it from a Best clips card (docs/CLIPS.md §7.5 steps 0 to 5): the
 * rules the store follows, kept pure so a test can hold them. No `window`,
 * no clock, no `node:`.
 *
 * STEP 0, WHERE THE CLIP GOES (`cardClipPlan`). The cards are separate
 * shorts, each made the SIZE chosen in Best clips' row (16:9, 9:16 or 1:1,
 * the canvas bar's three; 9:16 by default). The first draft's "Make it
 * vertical" called `setAspect`, which re-solves EVERY clip's crop, so a Clip
 * it into an existing 16:9 edit would have flipped and re-cropped that whole
 * edit. So:
 *
 *   - with nothing on the timeline, the clip goes into this project, which is
 *     set to the size if it is not already that shape (setting the aspect then
 *     touches no clip: there is none);
 *   - with clips on the timeline and the project ALREADY that shape, the clip
 *     is added and nothing is asked (what "Make it vertical" off did: choosing
 *     the project's own shape adds the clip as M0's Clip it adds one);
 *   - with clips on the timeline and another shape, it ASKS, naming what each
 *     answer does: "Start a new <size> project for this clip" (the File > New
 *     Project route, after saving this one) or "Add it to this project" (the
 *     aspect unchanged; the clip followed only if the canvas is narrower than
 *     a landscape video).
 *
 * So the size never changes an existing project's aspect without asking: the
 * only aspect it sets unasked is an empty timeline's. A timeline another
 * card's clip is still downloading into is not empty (separate shorts), and
 * Start new waits until that clip has landed. Nor does
 * a card change an existing edit's CAPTIONS: step 4 switches them on only in
 * a new project or on an empty timeline (`CardClipPlan.captions`).
 *
 * THE RUN (`cardRun`): the card's window as a run of words, by the window's
 * first and last capped segment over the same `clipSegments` the window was
 * built from. Its first word is the first word of `segFrom`, its last the
 * last word of `segTo`.
 *
 * STEPS 3 TO 5 AFTER THE CLIP LANDS (`CardClipRecord`): follow the subject,
 * captions, graphics, then the clip maker's later steps (lane 4: music,
 * music.ts, then transitions, transitions.ts), each its own undo step, each
 * listed with what it did or why it was skipped. The ORDER is a rule (§12.1: the local model and the AI
 * helper's models are never resident together on the 8 GB machine):
 * graphics starts only once this clip's reframe has ended or was never
 * started, and no reframe analysis or beat analysis is running for any clip
 * (`graphicsMayStart`); a reframe, and the music step's beat analysis (its
 * sync, lane 4's piece 3), start only while no graphics run is out
 * (`reframeMayStart`, `beatsMayStart`). A step that is skipped or fails never undoes the clip
 * and never stops the next one that can run.
 */

/* ------------------------------------------------------------- the run */

/**
 * The card's window as a run of words (array positions in `t.words`, as
 * M0's picked runs are): from the first word of the window's first capped
 * segment to the last word of its last. Null when either segment is not in
 * `t`'s capped segments (a window of another transcript).
 */
export function cardRun(t: Transcript, window: Pick<ClipWindow, 'segFrom' | 'segTo'>): WordRun | null {
  const segs = clipSegments(t)
  const first = segs.find((s) => s.id === window.segFrom)
  const last = segs.find((s) => s.id === window.segTo)
  if (!first || !last) return null
  const position = new Map<number, number>()
  t.words.forEach((w, i) => position.set(w.index, i))
  const from = position.get(first.wordStart)
  const to = position.get(last.wordEnd)
  if (from === undefined || to === undefined || to < from) return null
  return { from, to }
}

/* ------------------------------------------------- step 0: where it goes */

/** The question's two answers. */
export type CardClipChoice = 'new' | 'add'

/** What happened to the project's shape, said on the card. */
export type CardShape = 'set' | 'already' | 'new' | 'kept'

/** Step 0's answer: ask, or go with what the answer means. */
export type CardClipPlan =
  | { kind: 'ask' }
  | {
      kind: 'go'
      /** The size chosen in Best clips' row: a new project's shape, and what the card's shape line names. */
      size: AspectKey
      /** Start a new project of `size` first (the File > New Project route). */
      newProject: boolean
      /** Set this aspect on THIS project before the clip lands: only ever with nothing on its timeline. */
      aspect: AspectKey | null
      /**
       * Try to follow the subject once the clip lands: the canvas it lands on
       * is narrower than a landscape (16:9) video, 9:16 or 1:1. Step 3 then
       * checks the clip's own picture (`narrowerThan`) before it follows.
       */
      reframe: boolean
      /**
       * Step 4 may switch the project's captions on (and to Smart placement):
       * only when the clip goes into a new project or onto an empty timeline,
       * where there is no edit of the user's whose captions it would change.
       * Into an existing edit, the project's captions are left as they are.
       */
      captions: boolean
      shape: CardShape
    }

/**
 * A canvas of exactly this size's shape, by its ratio (so a 720×1280 project
 * is 9:16). Exact, not `aspectOf`'s nearest: a 4:3 project is not 16:9 here,
 * so choosing 16:9 over it asks before anything is added.
 */
export function isShape(settings: Pick<ProjectSettings, 'width' | 'height'>, size: AspectKey): boolean {
  const a = ASPECTS[size]
  return settings.width * a.height === settings.height * a.width
}

/** A canvas narrower (width over height) than a picture: a crop of the picture has room to follow on x. */
export function narrowerThan(canvas: { width: number; height: number }, picture: { width: number; height: number }): boolean {
  return canvas.width > 0 && canvas.height > 0 && picture.width > 0 && picture.height > 0 && canvas.width * picture.height < picture.width * canvas.height
}

/** The canvas is narrower than a landscape (16:9) video: 9:16 and 1:1 are, 16:9 is not. Step 0's guess before the clip's picture is known. */
export function narrowerThanLandscape(canvas: { width: number; height: number }): boolean {
  return narrowerThan(canvas, ASPECTS['16:9'])
}

/**
 * Step 0 (§7.5) for the size chosen (`size`). `choice` is the question's
 * answer, or null before it is asked. Any clip on the timeline, sound
 * included, makes the timeline not empty: it is somebody’s edit. So does a
 * card's download still on its way into this project (`pendingHere`,
 * `cardDownloadsIn`): the cards are separate shorts, and a second card
 * pressed while the first downloads would otherwise land on the same
 * timeline unasked — unless the project is already the size's shape, where
 * adding is what was chosen.
 */
export function cardClipPlan(
  project: { clips: readonly Pick<Clip, 'id'>[]; settings: Pick<ProjectSettings, 'width' | 'height'> },
  size: AspectKey,
  choice: CardClipChoice | null,
  pendingHere = 0
): CardClipPlan {
  const narrowHere = narrowerThanLandscape(project.settings)
  const narrowNew = narrowerThanLandscape(ASPECTS[size])
  const noEdit = project.clips.length === 0
  const same = isShape(project.settings, size)
  if (noEdit && pendingHere === 0) {
    return { kind: 'go', size, newProject: false, aspect: same ? null : size, reframe: narrowNew, captions: true, shape: same ? 'already' : 'set' }
  }
  /*
   * An answer given is honoured before the shape is read: Size stays live while
   * the question is open, so it can be changed to the project's own shape
   * between the question and the answer, and "Start a new … project" must then
   * still start one (it said so on the card when pressed).
   */
  if (same && choice === null) return { kind: 'go', size, newProject: false, aspect: null, reframe: narrowHere, captions: noEdit, shape: 'already' }
  if (choice === 'new') return { kind: 'go', size, newProject: true, aspect: null, reframe: narrowNew, captions: true, shape: 'new' }
  if (choice === 'add') return { kind: 'go', size, newProject: false, aspect: null, reframe: narrowHere, captions: noEdit, shape: 'kept' }
  return { kind: 'ask' }
}

/**
 * Whether "Start a new … project" must save this one first: unsaved
 * changes, or a project that has never been written to a file of its own (one
 * recovered from autosave opens clean but with no path: newProject would
 * leave it only in the autosave folder).
 */
export function unsavedWork(state: { dirty: boolean; projectPath: string | null }): boolean {
  return state.dirty || state.projectPath === null
}

/** Card downloads still on their way into the project `projectId`. */
export function cardDownloadsIn(records: Readonly<Record<string, CardClipRecord>>, projectId: string | null): number {
  return Object.values(records).filter((r) => r.projectId === projectId && stepOf(r, 'download')?.state === 'running').length
}

/* --------------------------------------------- the question's words */

export const CLIP_IT_CARD = 'Clip it'
export const CLIP_IT_CARD_TITLE = 'Download just this stretch and put it on the timeline, with its words and the link’s credit'
/** A card of the person's own video (the clip maker's lane 2, design 9): nothing is downloaded, and there is no link to credit. */
export const CLIP_IT_CARD_FILE_TITLE = 'Put just this stretch of your video on the timeline, with its words — nothing is downloaded'
export const QUESTION_HEAD = 'This project already has clips on its timeline.'
/** The question's first answer, for the size chosen: "Start a new 9:16 project for this clip". */
export const startNewProject = (size: AspectKey): string => `Start a new ${size} project for this clip`
/** Under Start new, when this project has unsaved changes. */
export const startNewSaves = (size: AspectKey): string => `Saves this project first, then opens a new ${size} project with just this clip.`
/** Under Start new, when this project is saved. */
export const startNewSaved = (size: AspectKey): string => `This project is saved and stays as it is; a new ${size} project opens with just this clip.`
/** Under Start new (greyed), while a card's clip is still downloading into this project: it would land nowhere. */
export const START_NEW_WAITS = 'Waits until the clip downloading now has landed in this project.'
export const ADD_TO_PROJECT = 'Add it to this project'
/** Under Add, on a canvas narrower than a landscape video (9:16 or 1:1): the clip's faces are followed. */
export const ADD_FOLLOWS = 'Adds it to this timeline and follows faces. The project keeps its shape.'
/** Under Add, on a landscape (or wider) canvas. */
export const ADD_KEEPS_SHAPE = 'Adds it to this timeline as it is. The project keeps its shape, so nothing is reframed.'
export const NOT_NOW = 'Not now'
/** The Save dialog was closed: nothing was dropped and nothing started. */
export const NOT_SAVED_NOTE = 'This project was not saved, so no new project was started.'
/** Saving failed (its reason is not shown: Best clips shows fixed lines only). */
export const SAVE_FAILED_NOTE = 'This project could not be saved, so no new project was started.'
/** The card no longer belongs to the cards on screen (another link, another length, captions fetched again). */
export const CARD_GONE_NOTE = 'Those cards are gone: press Analyse again.'
/** One question at a time. */
export const QUESTION_OPEN_NOTE = 'Answer the question on the card first.'

/* --------------------------------------------------- the per-card record */

export type CardStepName = 'download' | 'shape' | 'reframe' | 'captions' | 'graphics' | 'music' | 'transitions'
export type CardStepState = 'waiting' | 'running' | 'done' | 'skipped' | 'failed'

export interface CardStep {
  name: CardStepName
  state: CardStepState
  /** One of the fixed lines below: never an error's text. */
  text: string
}

/** What Clip it did for one card, in the store (session state, like the cards). */
export interface CardClipRecord {
  /** `cardKey`: the link and the stretch. */
  key: string
  windowId: string
  linkKey: string
  startMs: number
  endMs: number
  /** The download's job, once queued. */
  jobId: string | null
  /** The clip, once it has landed. */
  clipId: string | null
  /** The project the clip was sent into (`project.id`): which downloads are this project's, for step 0. */
  projectId: string | null
  /** Step 0's answer: follow the subject after landing. */
  reframe: boolean
  /** Step 0's answer: step 4 may switch the project's captions on (`CardClipPlan.captions`). */
  captions: boolean
  /**
   * Best clips' captions choice as it was when this card's record was made
   * (the Clip it press, or the question's answer): step 4 writes it, so the
   * chip changed while the card is being clipped does not change this card.
   */
  captionChoice: CardCaptions
  /**
   * Best clips' Music choice as it was at the press (the clip maker's lane 4,
   * music.ts): the owner's song, or null for Off. The music step lays it.
   */
  musicChoice: MusicSong | null
  /**
   * Best clips' Transitions choice as it was at the press (lane 4, piece 2,
   * transitions.ts): On or Off. The step reads it only for a card of the
   * owner's own video; a link's card counts as Off whatever it says.
   */
  transitionsChoice: boolean
  /** The reframe's analysis job, while it runs. */
  reframeJobId: string | null
  /** In order: download, shape, reframe, captions, graphics, music, transitions. */
  steps: CardStep[]
}

/** The words each step is listed under. */
export const STEP_LABEL: Readonly<Record<CardStepName, string>> = {
  download: 'Download',
  shape: 'Shape',
  reframe: 'Follow the subject',
  captions: 'Captions',
  graphics: 'Graphics',
  music: 'Music',
  transitions: 'Transitions'
}

export const STEP_TEXT = {
  downloading: 'downloading this stretch…',
  landed: 'on the timeline.',
  /** A card of the person's own video: the download step, which has nothing to fetch (design 9). */
  notNeeded: 'not needed: placed from your own video.',
  /** A card of the person's own video whose stretch could not be placed from the file. */
  placeFailed: 'the stretch is not in your video, so nothing was placed.',
  otherProject: 'it finished under another project, so it was not placed there.',
  downloadFailed: 'the download did not finish.',
  notLanded: 'skipped: the clip did not land.',
  waiting: 'waits for the one before.',
  waitingOther: 'waits for other work to finish first.',
  shapeKept: 'kept as it is, as you chose.',
  reframeRunning: 'finding the faces…',
  reframeDone: 'the crop follows the faces.',
  reframeNotNarrower: 'skipped: the canvas is not narrower than the clip, so the clip keeps its frame.',
  reframeNothing: 'skipped: the clip is not a landscape video, so there is nothing to follow.',
  reframeNoHelper: 'skipped: the AI helper is not installed, so the crop is centred.',
  reframeStarting: 'skipped: the AI helper was still starting, so the crop is centred.',
  reframeNoModel: 'skipped: the face finder is not downloaded, so the crop is centred. Follow the subject, in the Trimmer, gets it.',
  reframeFailed: 'the faces could not be found, so the crop is centred.',
  reframeElsewhere: 'skipped: another project was opened before the faces were found.',
  clipGone: 'skipped: the clip is no longer on the timeline.',
  captionsOn: 'on.',
  captionsSmart: 'on, kept off the faces.',
  captionsNoWords: 'skipped: the clip landed without its words.',
  captionsAlready: 'already on in this project, left as they are.',
  captionsLeftOff: 'skipped: this project has captions off, and they are left off.',
  /** Smart 2 chosen in Best clips' row (the clip maker's lane 3): two looks, changing every 5 lines. */
  captionsLooks2: 'on, 2 looks in turn.',
  captionsLooks2Smart: 'on, 2 looks in turn, kept off the faces.',
  /** Smart 3 chosen. */
  captionsLooks3: 'on, 3 looks in turn.',
  captionsLooks3Smart: 'on, 3 looks in turn, kept off the faces.',
  /** Custom chosen with a font, a size or a place changed: one look of the owner's own. */
  captionsCustom: 'on, in your own look.',
  /** Custom with no place chosen, over a clip with a subject track. */
  captionsCustomSmart: 'on, in your own look, kept off the faces.',
  graphicsWaiting: 'waits for the faces to be found.',
  graphicsRunning: 'finding graphics…',
  /** The run ended and placed nothing and proposed nothing (`graphicsResultText(0, 0)`). */
  graphicsNone: 'none found in this stretch.',
  /** After the counts (`graphicsResultText`): where the graphics placed or waiting for Keep are listed. */
  graphicsListed: ': listed under the clip’s words, beside the picture.',
  graphicsNoWords: 'skipped: the clip has no words to read.',
  graphicsFailed: 'could not be found.',
  /** The person pressed Stop on the Find graphics this card's chain started: no failure (Round 7 follow-up). */
  graphicsStopped: 'stopped: none were placed.',
  /** The music step (the clip maker's lane 4, music.ts): Music was Off at the press. */
  musicOff: 'skipped: Music is off.',
  /** The owner's song laid under the clip, the first time in this project. */
  musicLaid: 'your song plays under the clip, softer while anyone speaks.',
  /** Laid again over the music an earlier card laid, to the new last clip's end. */
  musicAgain: 'your song now runs under every clip, to the new end.',
  /** The project already has music that is not this step's: its sound is left alone. */
  musicOwn: 'skipped: this project has music of its own, left as it is.',
  /** The music an earlier card laid was changed on the timeline. */
  musicChanged: 'skipped: the song on the timeline has changed since it was laid, so it is left as it is.',
  musicNoRoom: 'could not be added: there is no room for another track.',
  musicUnreadable: 'could not be added: the song could not be read.',
  musicFailed: 'could not be added.',
  /**
   * The song laid with its beat fitted to the cuts (lane 4, piece 3, beatFit.ts:
   * the song slid by up to a bar). `musicBeatLine` follows it with how close
   * the farthest cut is.
   */
  musicBeatLaid: 'your song plays under the clips, softer while anyone speaks, slid so its beat falls on your blends:',
  /** The same, laid again to the new end by a later card. */
  musicBeatAgain: 'your song now runs under every clip, to the new end, slid so its beat falls on your blends:',
  /** Every blend within half a frame of a beat. Only blends are fitted (a join left a cut is not), so the line speaks of blends. */
  musicBeatExact: 'every blend is on a beat.',
  /** Before the farthest cut's distance in seconds ("… the farthest blend is 0.12 s from a beat."). */
  musicBeatFarthest: 'the farthest blend is',
  /** After it. */
  musicBeatFrom: 's from a beat.',
  /** While the AI helper reads the song's beat for the sync (up to BEATS_WAIT_MS). */
  musicBeatReading: 'reading your song’s beat…',
  /** After the laid line, when the beat could not be fitted for want of the AI helper (absent, starting, or unable to read beats here). */
  musicBeatNoHelper: 'Its beat is not fitted to your blends: that needs the AI helper.',
  /** After the laid line, when the helper could not read the song's beats (it failed, took too long, or found none). */
  musicBeatUnread: 'Its beat is not fitted to your blends: the beats could not be read.',
  /** The transitions step (lane 4, piece 2, transitions.ts): Transitions was Off at the press. */
  transitionsOff: 'skipped: Transitions is off.',
  /** A link's card: its clip is one continuous shot, and the choice is for the owner's own videos. */
  transitionsLink: 'skipped: a clip from a link is one shot, so it needs none.',
  /** The dissolve laid over the join with the clip before. */
  transitionsJoined: 'blends into the clip before it.',
  /** The first clip of the project: nothing before it on its track. */
  transitionsFirst: 'skipped: there is no clip before this one to blend from yet.',
  /** The clip before has too little of its video past its end for the whole blend. */
  transitionsNoFootage: 'skipped: the clip before has no more of its video to blend with, so it stays a cut.',
  /** The clip before has a speed ramp: lengthening it would re-time all of it. */
  transitionsRamped: 'skipped: the clip before changes speed as it plays, so it stays a cut.',
  /** The clip before is the owner's own edit, never lengthened. */
  transitionsNotOurs: 'skipped: the clip before is not one Clip it made, so the cut is left as it is.',
  /** The clip before does not end where this one starts. */
  transitionsApart: 'skipped: the clip before does not end where this one starts, so nothing is blended.',
  /** The clip already has a transition in. */
  transitionsAlready: 'skipped: this cut already has a transition, left as it is.',
  /** A card of a sound file, or a clip before with no picture. */
  transitionsNoPicture: 'skipped: a sound has no picture to blend.',
  transitionsFailed: 'could not be blended.'
} as const

/** The transitions step's state and line for what `joinCard` did. */
export function transitionsStepLine(outcome: TransitionOutcome): { state: CardStepState; text: string } {
  switch (outcome) {
    case 'joined':
      return { state: 'done', text: STEP_TEXT.transitionsJoined }
    case 'first':
      return { state: 'skipped', text: STEP_TEXT.transitionsFirst }
    case 'no-footage':
      return { state: 'skipped', text: STEP_TEXT.transitionsNoFootage }
    case 'ramped':
      return { state: 'skipped', text: STEP_TEXT.transitionsRamped }
    case 'not-ours':
      return { state: 'skipped', text: STEP_TEXT.transitionsNotOurs }
    case 'apart':
      return { state: 'skipped', text: STEP_TEXT.transitionsApart }
    case 'already':
      return { state: 'skipped', text: STEP_TEXT.transitionsAlready }
    case 'no-picture':
      return { state: 'skipped', text: STEP_TEXT.transitionsNoPicture }
    case 'nothing':
      return { state: 'skipped', text: STEP_TEXT.clipGone }
  }
}

/** Why the beat was not fitted, when it was wanted (`musicBeatLine`). */
export type BeatMiss = 'no-helper' | 'unread'

/**
 * The music step's line when the beat was WANTED (a song, Transitions On for
 * the owner's own video, a blended join of this lane): laid or laid again
 * (`again`), with how close the farthest cut is to a beat (`worstMs`), or with
 * why the beat is not fitted (`miss`: everything else was done as without it).
 * `fps` says what "on a beat" means: within half a frame.
 */
export function musicBeatLine(again: boolean, fit: { worstMs: number; fps: number } | { miss: BeatMiss }): string {
  if ('miss' in fit) {
    const base = again ? STEP_TEXT.musicAgain : STEP_TEXT.musicLaid
    return `${base} ${fit.miss === 'no-helper' ? STEP_TEXT.musicBeatNoHelper : STEP_TEXT.musicBeatUnread}`
  }
  const head = again ? STEP_TEXT.musicBeatAgain : STEP_TEXT.musicBeatLaid
  if (fit.worstMs <= 500 / fit.fps) return `${head} ${STEP_TEXT.musicBeatExact}`
  return [head, STEP_TEXT.musicBeatFarthest, (fit.worstMs / 1000).toFixed(2), STEP_TEXT.musicBeatFrom].join(' ')
}

/** The music step's state and line for what `layMusic` did. */
export function musicStepLine(outcome: MusicOutcome): { state: CardStepState; text: string } {
  switch (outcome) {
    case 'laid':
      return { state: 'done', text: STEP_TEXT.musicLaid }
    case 'again':
      return { state: 'done', text: STEP_TEXT.musicAgain }
    case 'own':
      return { state: 'skipped', text: STEP_TEXT.musicOwn }
    case 'changed':
      return { state: 'skipped', text: STEP_TEXT.musicChanged }
    case 'no-room':
      return { state: 'failed', text: STEP_TEXT.musicNoRoom }
    case 'nothing':
      return { state: 'skipped', text: STEP_TEXT.clipGone }
  }
}

/**
 * Step 5's line once Find graphics ended over the card's clip: what is THERE,
 * not that it ran. `placed` graphics on the timeline for the clip, `waiting`
 * proposals for it (a number read off a YouTube track waits for Keep, §6.6),
 * both counted off the project after the run (`cardGraphicsCount`). A run that
 * found nothing says so; it never claims graphics that are not there.
 */
export function graphicsResultText(placed: number, waiting: number): string {
  const parts = [...(placed > 0 ? [`${placed} placed`] : []), ...(waiting > 0 ? [`${waiting} waiting for Keep`] : [])]
  return parts.length === 0 ? STEP_TEXT.graphicsNone : `${parts.join(' and ')}${STEP_TEXT.graphicsListed}`
}

/**
 * The graphics Find graphics left for a footage clip, counted as Find
 * graphics' own clear finds them (`clearClipGraphics`): graphic clips under
 * CLIPS_GRAPHIC_RULE over that clip, and its proposals under the same rule.
 */
export function cardGraphicsCount(project: Pick<Project, 'clips' | 'tracks' | 'graphicProposals'>, clipId: string): { placed: number; waiting: number } {
  const placed = project.clips.filter(
    (c) => c.graphic !== undefined && c.generatedBy?.rule === CLIPS_GRAPHIC_RULE && footageOf(project, c, c.graphic) === clipId
  ).length
  const waiting = (project.graphicProposals ?? []).filter((g) => g.rule === CLIPS_GRAPHIC_RULE && g.clipId === clipId).length
  return { placed, waiting }
}

/** A card's key in the record: the link and the stretch, so a card asked again for the same words shows what it did. */
export function cardKey(linkKey: string, card: { startMs: number; endMs: number }): string {
  return `${linkKey}|${card.startMs}-${card.endMs}`
}

/** The shape step's line for what step 0 did, naming the size chosen: "this project set to 1:1.", "already 9:16.", "a new 16:9 project.". */
export function shapeLine(shape: CardShape, size: AspectKey): string {
  switch (shape) {
    case 'set':
      return `this project set to ${size}.`
    case 'already':
      return `already ${size}.`
    case 'new':
      return `a new ${size} project.`
    case 'kept':
      return STEP_TEXT.shapeKept
  }
}

/** A record as the download is asked for: the shape said, every later step waiting. */
export function newCardRecord(
  key: string,
  linkKey: string,
  card: { windowId: string; startMs: number; endMs: number },
  /** `size` names the shape in the shape step's line; 9:16 when not given (the size chosen by default). */
  plan: { reframe: boolean; shape: CardShape; size?: AspectKey; captions?: boolean; projectId?: string | null; captionChoice?: CardCaptions; musicChoice?: MusicSong | null; transitionsChoice?: boolean }
): CardClipRecord {
  return {
    key,
    windowId: card.windowId,
    linkKey,
    startMs: card.startMs,
    endMs: card.endMs,
    jobId: null,
    clipId: null,
    projectId: plan.projectId ?? null,
    reframe: plan.reframe,
    captions: plan.captions ?? false,
    captionChoice: frozenChoice(plan.captionChoice),
    musicChoice: frozenSong(plan.musicChoice),
    transitionsChoice: plan.transitionsChoice === true,
    reframeJobId: null,
    steps: [
      { name: 'download', state: 'running', text: STEP_TEXT.downloading },
      { name: 'shape', state: 'done', text: shapeLine(plan.shape, plan.size ?? '9:16') },
      { name: 'reframe', state: 'waiting', text: STEP_TEXT.waiting },
      { name: 'captions', state: 'waiting', text: STEP_TEXT.waiting },
      // Not "waits for the faces": no face may ever be looked for (the line changes when the follow starts).
      { name: 'graphics', state: 'waiting', text: STEP_TEXT.waiting },
      { name: 'music', state: 'waiting', text: STEP_TEXT.waiting },
      { name: 'transitions', state: 'waiting', text: STEP_TEXT.waiting }
    ]
  }
}

/** The record with one step's state and line replaced. */
export function withStep(record: CardClipRecord, name: CardStepName, state: CardStepState, text: string): CardClipRecord {
  return { ...record, steps: record.steps.map((s) => (s.name === name ? { name, state, text } : s)) }
}

/** The record once the download did not land: that step's line, and every later waiting step skipped. */
export function notLanded(record: CardClipRecord, text: string): CardClipRecord {
  return {
    ...record,
    steps: record.steps.map((s) =>
      s.name === 'download' ? { ...s, state: 'failed', text } : s.state === 'waiting' ? { ...s, state: 'skipped', text: STEP_TEXT.notLanded } : s
    )
  }
}

export function stepOf(record: CardClipRecord, name: CardStepName): CardStep | undefined {
  return record.steps.find((s) => s.name === name)
}

/** A step that will not change again. */
export function stepEnded(step: CardStep | undefined): boolean {
  return step !== undefined && (step.state === 'done' || step.state === 'skipped' || step.state === 'failed')
}

/** What the rest of the app is doing, as the order rules read it. */
export interface CardWorld {
  /** Reframe analyses in flight, for any clip (`reframe.pending`). */
  reframesRunning: number
  /** A Find graphics run is out (`findingGraphics`). */
  graphicsRunning: boolean
  /** The AI helper's beat analyses asked by the music step and not yet ended (lane 4, piece 3's sync). */
  beatsRunning: number
}

/**
 * Graphics may start for this card's clip (§12.1): the clip has landed, its
 * own follow step has ended (done, skipped or failed: never 'waiting' or
 * 'running'), its captions step has ended, no reframe analysis runs for any
 * clip (so the helper has released its sessions before the local model
 * loads), and no other graphics run is out (Find graphics is one at a time).
 */
export function graphicsMayStart(record: CardClipRecord, world: CardWorld): boolean {
  return (
    record.clipId !== null &&
    stepOf(record, 'graphics')?.state === 'waiting' &&
    stepEnded(stepOf(record, 'reframe')) &&
    stepEnded(stepOf(record, 'captions')) &&
    world.reframesRunning === 0 &&
    world.beatsRunning === 0 &&
    !world.graphicsRunning
  )
}

/** A reframe may start: no graphics run is out, so the local model is not resident while the helper's models load (§12.1). */
export function reframeMayStart(world: CardWorld): boolean {
  return !world.graphicsRunning
}

/**
 * The music step may ask the AI helper for a song's beats (lane 4, piece 3):
 * as a reframe, only while no graphics run is out, so the local model and the
 * helper are never at work together (§12.1). A beat analysis asked and not yet
 * ended counts in `beatsRunning`, which holds every card's graphics back
 * (`graphicsMayStart`) until it has.
 */
export function beatsMayStart(world: CardWorld): boolean {
  return !world.graphicsRunning
}

/**
 * The card's clip landed but is not on this timeline: undone, deleted, or
 * another project open. What the record says no longer holds here.
 */
export function cardClipGone(record: CardClipRecord, clips: readonly Pick<Clip, 'id'>[]): boolean {
  return stepOf(record, 'download')?.state === 'done' && !clips.some((c) => c.id === record.clipId)
}

/**
 * Whether a card's Clip it can be pressed (again): never clipped, its
 * download did not land, or the clip it landed is no longer on this timeline.
 */
export function cardClippable(record: CardClipRecord | undefined, clips: readonly Pick<Clip, 'id'>[]): boolean {
  return record === undefined || stepOf(record, 'download')?.state === 'failed' || cardClipGone(record, clips)
}

/** Step 4's line for what was written for a choice other than One look (whose lines are captionsOn and captionsSmart), and whether the captions are kept off the faces. */
const CAPTIONS_LINE = {
  smart2: { plain: STEP_TEXT.captionsLooks2, smart: STEP_TEXT.captionsLooks2Smart },
  smart3: { plain: STEP_TEXT.captionsLooks3, smart: STEP_TEXT.captionsLooks3Smart },
  custom: { plain: STEP_TEXT.captionsCustom, smart: STEP_TEXT.captionsCustomSmart }
} as const

/**
 * Step 4's change to the project's captions (§7.5), or none. Into a new
 * project or onto an empty timeline (`mayChange`), captions go on, with Smart
 * placement when a subject track exists to keep them off, and with Best
 * clips' captions choice (`choice`, captionChoice.ts) in the SAME change, so
 * one update and one undo step:
 *
 *   - One look (and Custom with nothing changed): exactly the change step 4
 *     wrote before the choice existed; a project's looks in turn already
 *     there are left as they are (One look is the chip's first reading, so it
 *     is not a choice to undo the project's own);
 *   - Smart 2 / Smart 3: the looks in turn written, whatever the project had;
 *   - Custom: the looks in turn cleared, the changed font, size and place
 *     merged into the overrides; with a place chosen, Smart placement is not
 *     switched on, and a project's Smart placement is set back to the style's
 *     place (the owner said where the captions go, and Smart placement would
 *     move them).
 *
 * Already as the choice wants: no change, so no undo step. Into an existing
 * edit, the project's captions are its own: left exactly as they are, on or
 * off, placement, looks and overrides included, whatever was chosen.
 */
export function captionsStep(
  mayChange: boolean,
  captions: Pick<Project['captions'], 'enabled' | 'placement' | 'looks' | 'overrides'>,
  smart: boolean,
  choice: CardCaptions = ONE_LOOK
): { change: CaptionsChange | null; state: CardStepState; text: string } {
  if (!mayChange) {
    return captions.enabled
      ? { change: null, state: 'done', text: STEP_TEXT.captionsAlready }
      : { change: null, state: 'skipped', text: STEP_TEXT.captionsLeftOff }
  }
  const effect = choiceEffect(choice)
  if (effect.kind === 'one') {
    const text = smart ? STEP_TEXT.captionsSmart : STEP_TEXT.captionsOn
    if (captions.enabled && (!smart || captions.placement === 'smart')) return { change: null, state: 'done', text }
    return { change: smart ? { enabled: true, placement: 'smart' } : { enabled: true }, state: 'done', text }
  }
  const placed = effect.kind === 'custom' && effect.overrides.position !== undefined
  const offFaces = smart && !placed
  const placement: CaptionsChange['placement'] = offFaces ? (captions.placement === 'smart' ? undefined : 'smart') : placed && captions.placement === 'smart' ? 'style' : undefined
  const line = CAPTIONS_LINE[effect.kind === 'looks' ? effect.looks : 'custom']
  const text = offFaces ? line.smart : line.plain
  const overrides = captions.overrides ?? {}
  const sameLooks = effect.kind === 'looks' ? captions.looks === effect.looks : captions.looks === undefined
  const sameOverrides = effect.kind !== 'custom' || (Object.keys(effect.overrides) as (keyof typeof effect.overrides)[]).every((k) => overrides[k] === effect.overrides[k])
  if (captions.enabled && placement === undefined && sameLooks && sameOverrides) return { change: null, state: 'done', text }
  const change: CaptionsChange = {
    enabled: true,
    ...(placement !== undefined ? { placement } : {}),
    ...(sameLooks ? {} : { looks: effect.kind === 'looks' ? effect.looks : null }),
    ...(effect.kind === 'custom' && !sameOverrides ? { overrides: effect.overrides } : {})
  }
  return { change, state: 'done', text }
}
