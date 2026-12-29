import { appPropFile, entriesOfKind, isAppProp } from '@shared/assets/catalog'
import { samePath } from '@shared/assetPath'
import { captionTrack } from '@shared/captions/timeline'
import type { FilmStretch } from '@shared/cutout'
import { cutoutProgressLine, lookingLine, type PrintedFile, type WholeBecause } from '@shared/cutoutCalls'
import { withPropSounds, withRemadeSounds } from '@shared/edit/propSounds'
import { drawsItself } from '@shared/edit/recipes'
import { caughtError } from '@shared/errorText'
import { clock } from '@shared/phoneWords'
import { filesToHear, goneBefore, pausesLocked, pausesOf, withoutPauses, type TalkPauses } from '@shared/posters/pauses'
import { laidFrom, LOCKED, NOTHING_CHANGED, planPosters, postersLocked, readyRows, rowPlan, type PosterRow } from '@shared/posters/build'
import { givingWay, withBig, withDesign, withLook, withoutDesign, withPictures } from '@shared/posters/change'
import { dressPosters, dressPrints } from '@shared/posters/dress'
import { filmsNeeded, withFilms, type FilmNeed } from '@shared/posters/films'
import { MOST_BOTH } from '@shared/posters/gets'
import { inputsOf, readInputs } from '@shared/posters/inputs'
import type { LabelAt } from '@shared/posters/label'
import { LABELS } from '@shared/posters/layouts'
import { clearPosters, freshId, layPosters } from '@shared/posters/lay'
import type { Measure } from '@shared/posters/letters'
import { FIRST_LOOK } from '@shared/posters/looks'
import { GONE, MOST_POSTERS, NOT_READ, NOT_READY, offersFor, placeRow, without, type Offer, type PosterSetting, type RowPoster } from '@shared/posters/pick'
import { TOO_LONG, type KnownPicture, type PlacedPart, type PrintWant } from '@shared/posters/place'
import {
  byItself, filesOf, filesThere, fromTalkView, hearLines, keepMended, keptPicks, putRight, talkClock, talkEnds, talkFiles, talkFilm, talkHeard, talkTimes, talkTrack, talkUnder, talkView, unsureIn, withGets, withTalkSound,
  type TalkHeard, type TalkLine
} from '@shared/posters/talk'
import { fillTalk, labelIn, labelPicture, labelRoom, personIn, spansOf, withHeads, type TalkEyes } from '@shared/posters/talkFill'
import { behindNote, cutPictures, notBuilt, wholePictures } from '@shared/posters/talkFollow'
import type { PosterSpan } from '@shared/posters/times'
import { isFilm, type BigWords, type Gets, type PosterLook, type PosterPicture, type TalkList, type TalkPick } from '@shared/posters/types'
import { wordsOf } from '@shared/posters/words'
import { foundAgain } from '@shared/project/relink'
import { aspectOf, type AspectKey } from '@shared/render/aspect'
import type { UnitRect } from '@shared/reframe/types'
import type { ModelStatus } from '@shared/sidecar/protocol'
import { transcribeGate } from '@shared/sidecar/row'
import type { SidecarStatus } from '@shared/sidecar/status'
import { framesToSeconds, type Frames, type MediaAsset, type Project } from '@shared/timeline'
import { useCatalog } from './catalog'
import type { PersonFinderState } from './personFinder'
import { createMeasure } from './posterMeasure'
import { NotCut, PictureGone, type PosterPictures, type Shown } from './posterPictures'
import { BUILD_STOPPED, CLEAR_WAITS_MS, LOOK_AS_IT_WAS, LOOK_STOPPED, NOTHING_PLACED, PICTURE_GONE, propName, STAYS_AS_IT_WAS, type PosterWork, type StandingPoster } from './posters'

/** Where the page is, from an empty timeline to the lines. `person` is not here: without it all of this works. */
export type TalkAt =
  | 'no-video' | 'pick' | 'missing' | 'no-sound'
  | 'no-helper' | 'starting' | 'no-model'
  | 'unheard' | 'hearing' | 'wordless' | 'ready'

/** A video somebody may talk in. */
export interface TalkFile {
  asset: string
  name: string
  path: string
  /** So much of it is on the timeline, or, of one that is not there yet, all of it. */
  seconds: number
  /** Its words are lines. */
  on: boolean
}

export interface TalkRow {
  pick: TalkPick
  /** All that is said in it. */
  text: string
  /** Of these the words its poster or label shows: as many as were surely heard, where 3dit chose it by itself. */
  shows: string
  gets: Gets
  /** Where it is said on the timeline. */
  from: Frames
  to: Frames
  /** The same in its file, in seconds: the row's small picture. */
  asset: string
  at: number
  /** The words of `text`, by their places, that may be misheard: underlined, and never the big ones by 3dit's choice. */
  unsure: readonly number[]
}

/** One of the four places a label can stand in. `free`: it touches no face there. */
export interface TalkPlace {
  design: string
  name: string
  free: boolean
}

export interface TalkPlan {
  /** Those that can be made: a label with no room now is not among them, nor a poster 3dit thought of that no design holds. */
  posters: number
  labels: number
  /** Why there is nothing to press, or null. */
  problem: string | null
  notes: readonly string[]
  /** Posters or labels of the talk are on the timeline. */
  stands: boolean
}

/** The long pauses of the talk, as the page tells of them: how many there are and how many seconds go with them. Nothing where there are none, and where there is nothing to hear. */
export type TalkPausesSeen = { at: 'none' | 'listening' | 'loud' } | { at: 'found'; count: number; seconds: number }

/** A label where it will stand, or why it has no place. */
export type TalkLabel = { ok: true; design: string; parts: readonly PlacedPart[] } | { ok: false; why: string; waits?: true }

/** "My video" in the Narration tile. Every getter hands back the same object while nothing changed. */
export interface TalkState {
  /** 0 to 1 while its words are heard, or null. */
  talkShare: number | null
  /** Which stretch of the video is looked at, or null. */
  talkFinding: { at: number; of: number } | null
  /** What Build, or a new look, is doing now, or null. `postersBuilding` is true with a Build, as with the other page's. */
  talkWork: PosterWork | null
  talkOpen: string | null
  /** Goes up when something was found out. */
  talkNews: number

  talkAt: () => TalkAt
  talkFiles: () => readonly TalkFile[]
  talkLines: () => readonly TalkRow[]
  talkLook: () => PosterLook
  talkPlan: () => TalkPlan
  /** What the last press did, while nothing was changed after it. */
  talkSaid: () => string | null
  /** What an Export says of its posters and labels, with this page open or not: that some of them are from before the last change. Null: all are as Build would make them. */
  talkToTell: () => string | null
  /** Nothing of the video is heard on the timeline. Its lines and posters stay: they are where it is seen. */
  talkQuiet: () => boolean
  /** No person is in any stretch that was looked at. */
  talkNobody: () => boolean
  /** The line under the playhead. */
  talkHere: () => string | null
  /** The lines with a word that may be misheard, where anybody sees it: on a poster, on a label, or in the captions; and those that would be on one but for it. */
  talkDoubted: () => readonly string[]
  talkPoster: (line: string) => RowPoster
  talkLabel: (line: string) => TalkLabel
  /** Chosen with `setTalkDesign`. */
  talkPlaces: (line: string) => readonly TalkPlace[]
  talkOffers: (line: string) => readonly Offer[]
  talkIn: (line: string, design: string) => RowPoster
  /** A row's small picture of the video as it is, or null: then the row shows the file at `TalkRow.at`. */
  talkStill: (line: string) => string | null
  talkStanding: (line: string) => StandingPoster | null
  talkPauses: () => TalkPausesSeen

  /** The tile's page is open, or something it needs has changed. */
  refreshTalk: (opened?: boolean) => void
  /** Brings a video in and puts it on the timeline, one undo step. None given: asks for a file. */
  addTalkVideo: (paths?: string[]) => Promise<void>
  /** One that is in Upload: on the timeline with it. */
  useTalkFile: (asset: string) => void
  setTalkFile: (asset: string, on: boolean) => void
  hearTalk: () => Promise<void>
  /** All of it once more, listening for these names (`Project.vocabulary`). What the person put right or chose stays. */
  hearAgain: (names: string) => Promise<void>
  turnTalkSoundOn: () => void
  /** The long pauses out of the talk, one undo step. */
  cutPauses: () => void
  stopHearing: () => void
  setGets: (line: string, gets: Gets) => void
  /** Its words as somebody typed them or left them: either way they were looked at, and none of them is doubted any more. */
  setTalkWords: (line: string, words: string) => void
  setTalkBig: (line: string, big: BigWords) => void
  setTalkPictures: (line: string, pictures: PosterPicture[]) => void
  setTalkDesign: (line: string, design: string | null) => void
  setTalkLook: (patch: Partial<Omit<PosterLook, 'id'>>) => void
  openTalkRow: (line: string | null) => void
  goToTalkLine: (line: string) => void
  buildTalk: () => Promise<void>
  remakeTalk: (line: string) => Promise<void>
  cancelTalk: () => void
  clearTalk: () => void
  /** `interruptPosters` for this page: an Undo or a Redo while a Build runs. */
  interruptTalk: () => boolean
  /** A project is closed: nothing goes on for it. */
  stopTalk: () => void
}

interface Host extends TalkState, Pick<PersonFinderState, 'personModel'> {
  project: Project
  shelfTool: string | null
  projectGeneration: number
  past: Project[]
  playhead: Frames
  postersBuilding: boolean
  helperStatus: SidecarStatus | null
  speechModel: Pick<ModelStatus, 'present'> | null
  transcribing: Record<string, { progress: number | null }>
  setPlayhead: (frame: Frames) => void
  select: (clip: string | null) => void
  update: (recipe: (project: Project) => Project) => void
  notify: (message: string, kind?: 'info' | 'error') => void
  importDropped: (paths: string[], step?: object) => Promise<void>
  addAssetToTimeline: (asset: string, on?: string) => void
  setAspect: (aspect: AspectKey) => void
  transcribeAsset: (asset: string, into?: (write: (project: Project) => Project) => void) => Promise<'done' | 'cancelled' | 'failed' | 'refused'>
  cancelTranscribe: (asset: string) => void
}

export interface TalkStore {
  get: () => Host
  set: (patch: Partial<TalkState> & { postersBuilding?: boolean }) => void
  inOneStep: (key: object, write: () => void) => void
  /** The key the change is being made under (oneStep.ts `writeInStep`), or null. */
  stepNow: () => object | null
  /** Now, or after a drag that is held. */
  whenFree: () => Promise<void>
  /** A drag is held (`begin`), and its `commit` is still to come. */
  held: () => boolean
  /** An edit that closes the timeline up along all its tracks at once: the project after it, but for the posters of the talk, and with those moved as well. */
  closeUp: (edit: (project: Project) => { after: Project; all: Project }) => void
  /** Writes the project with no undo step. */
  land: (write: (project: Project) => Project) => void
  /** Another build is running: its name's sentence, or null. */
  waits: () => string | null
  /** Draws the colour cards and the words that were just laid, one after the other. */
  draw: (solidClipIds: readonly string[], textClipIds: readonly string[]) => void
}

/** On a label's row while that is so: with another shape of the video, or the zoom taken back, it has its place again. */
export const NO_ROOM = 'No room beside your face here'
export const NO_VIDEO = 'My video needs a video. What you dropped is in Upload.'
export const MANY_POSTERS = `${MOST_POSTERS} posters is the most. Give some lines a label or nothing.`
export const MANY_BOTH = `${MOST_BOTH} posters and labels is the most. Give some lines nothing.`
export const WITH_YOUR_WORDS = 'The posters are with your words again.'

/** After the press: how many went, how much shorter the film is, what of the person's own stands under other words now, and what it could not end with the picture. */
export function pausesCut(count: number, seconds: number, stayed: number, playsOn = false): string {
  const went = `${count === 1 ? '1 long pause' : `${count} long pauses`} cut. Your video is ${secondsSaid(seconds)} shorter.${playsOn ? ' A sound on a locked track plays on after it.' : ''}`
  return stayed === 0 ? went : `${went} ${stayed === 1 ? '1 thing you added stayed where it was. Have a look at it.' : `${stayed} things you added stayed where they were. Have a look at them.`}`
}
/** A length as people say it: from a minute and a half on in minutes. */
export function secondsSaid(seconds: number): string {
  const some = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`
  if (seconds < 0.75) return 'half a second'
  const all = Math.round(seconds)
  if (all < 90) return some(Math.max(1, all), 'second')
  return [some(Math.floor(all / 60), 'minute'), ...(all % 60 > 0 ? [some(all % 60, 'second')] : [])].join(' ')
}

const NONE: readonly never[] = []
const NO_PAUSES: TalkPausesSeen = { at: 'none' }
const LISTENING: TalkPausesSeen = { at: 'listening' }
const LOUD: TalkPausesSeen = { at: 'loud' }
const NO_OFFERS: readonly Offer[] = NONE
const NO_PLAN: TalkPlan = { posters: 0, labels: 0, problem: null, notes: NONE, stands: false }
const NOT_THERE = { ok: false, why: '', waits: true } as const
const NOT_LOOKED = { ok: false, why: NOT_READY, waits: true } as const
const LACKS: readonly WholeBecause[] = ['finder', 'helper', 'failed']
/** A head when nobody could look: its face may be anywhere above the lower third. A label then stands under it, or nowhere, and never on a face. */
const SOMEWHERE: readonly UnitRect[] = [{ x: 0.05, y: -0.3, width: 0.9, height: 0.92 }]
/** A picture of another video is looked at for so long: as long as a poster stands without the person of the talk. */
const OTHER_SECONDS = 4.5
/** Goes round so often at the most: a picture that is never ready must not hold a Build for ever. */
const TRIES = 8
/** A colour that may still be moving under the pointer. */
const LOOK_REST_MS = 200
/** The share of what is heard, brought to the page so often. */
const SHARE_MS = 200

/** What a Build has by now: it goes round until nothing is missing. */
interface Has {
  prints: Map<string, PrintedFile>
  props: Map<string, MediaAsset>
}
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The talk of one project, read once: every row asks for its own at every frame that plays. */
interface Reading {
  project: Project
  news: number
  look: PosterLook
  fonts: number
  heard: TalkHeard
  rows: readonly TalkRow[]
  at: ReadonlyMap<string, number>
  spans: readonly PosterSpan[]
  seen: Seen
  setting: PosterSetting | null
  /** A poster waits for its picture: until none does, those without a design have not had their turn (talkFill.ts), and are at no fault. */
  waits: boolean | null
  posters: Map<string, RowPoster>
  offers: Map<string, readonly Offer[]>
  rooms: Map<string, LabelAt[] | null>
  labels: Map<string, TalkLabel>
  places: Map<string, readonly TalkPlace[]>
  made: Map<string, string> | null
  standing: Map<string, StandingPoster | null>
  plan: TalkPlan | null
}
/** The pictures of the lines, and the frames each of them is looked at for. */
interface Seen {
  shown(picture: PosterPicture): Shown
  known(picture: PosterPicture, filling?: boolean): KnownPicture | null | 'gone'
  unread(picture: PosterPicture): 'failed' | 'full' | null
}
/** The lines a Build lays, and what is in its way. */
interface Asked {
  own: { line: TalkLine; span: PosterSpan }[]
  talk: TalkList
  view: Project
  rows: PosterRow[]
  problem: string | null
  waits: boolean
  /** A video of theirs could not be read: a Build looks at it once more before it says so. */
  unread: string | null
}

/** A poster 3dit thought of by itself, none of it standing: it asks nothing of the person and is in nobody's way, and its row says why there is none. */
export const givesWay = (pick: TalkPick, got: RowPoster): boolean => !got.ok && !('waits' in got) && !('again' in got) && got.why !== GONE && byItself(pick) && pick.built === undefined
const mine = ({ pick: { said } }: TalkLine): PosterPicture => ({ asset: said.asset, from: said.from / 1000 })
const headsIn = ({ facts }: KnownPicture): readonly UnitRect[] => facts.heads.map((h) => ({ x: h.x - h.width / 2, y: h.top, width: h.width, height: h.foot - h.top }))
const keyOf = (picture: PosterPicture): string => ('prop' in picture ? `p:${picture.prop}` : `a:${picture.asset}@${picture.from ?? ''}`)
const keyOfShown = (shown: Shown): string => JSON.stringify([shown.picture, shown.film])

/** "My video", the store's half: what is heard, chosen, built and taken off. What a line gets and where it stands is shared/posters/'s (talk.ts, gets.ts, talkFill.ts). The person's own video is never cut, moved, muted or covered but by a poster. */
export function createTalk(store: TalkStore, pictures: PosterPictures): TalkState {
  const { get, set } = store
  /** The last that was known of each picture, for as long as the app is open: after a cut inside a line it is looked at again, and its row waits for nothing meanwhile. */
  const last = new Map<string, KnownPicture>()
  let waiters: (() => void)[] = []
  let run: { stop: AbortController; past: readonly Project[] } | null = null
  let hearing: { files: readonly string[] } | null = null
  let finding: { stop: AbortController; keys: ReadonlySet<string> } | null = null
  /** What was looked for and is not known all the same: not again before something changes. */
  let sought = ''
  let dressing: { to: PosterLook; key: object; version: number } | null = null
  let endedAt = -CLEAR_WAITS_MS
  let said: { past: readonly Project[]; words: string } | null = null
  /** The project the page was opened in: nobody waits for the pictures of one whose page is shut. */
  let openIn = -1
  let resting = false
  /** The video's shape the lines were last filled for: another one is a wish for all of them. */
  let shape = ''

  const news = (): void => {
    set({ talkNews: get().talkNews + 1 })
    for (const go of waiters.splice(0)) go()
  }
  const nextNews = (signal: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve()
      waiters.push(resolve)
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
  const foundOut = (): void => {
    news()
    if (get().projectGeneration === openIn) soon()
  }
  const measureFor = createMeasure(foundOut)
  pictures.onNews((what) => {
    // A small print changes nothing that is chosen: its row reads it by itself.
    if (what === 'found') foundOut()
    else if (what === 'forgotten') forgotten()
  })

  /* ------------------------------------------------------------- what is known */

  function seenIn(project: Project, heard: TalkHeard): Seen {
    const { fps } = project.settings
    const byBegin = new Map(heard.lines.map((line, i) => [keyOf(mine(line)), i]))
    const shownBy = new Map<string, Shown>()
    let film: ReturnType<typeof talkFilm> | null = null
    let spans: PosterSpan[] | null = null
    /** As long as a poster of that line could stand, whatever the lines beside it get: a press on one of those has nobody looked for anew. */
    const during = (i: number): FilmStretch | null => {
      film ??= talkFilm(project)
      spans ??= talkTimes({ ...heard, lines: heard.lines.map((l) => ({ ...l, pick: { ...l.pick, gets: 'poster' as const } })) }, talkEnds(project), fps, new Set(heard.lines.map((l) => l.pick.id)))
      return film.under(heard.lines[i].pick.said.asset, spans[i].start, spans[i].start + spans[i].duration)
    }
    const shown = (picture: PosterPicture): Shown => {
      if (!isFilm(picture)) return { picture }
      const key = keyOf(picture)
      const had = shownBy.get(key)
      if (had) return had
      const i = byBegin.get(key)
      const got = { picture, film: (i === undefined ? null : during(i)) ?? { fps, runs: [{ at: picture.from, frames: Math.round(OTHER_SECONDS * fps) }] } }
      shownBy.set(key, got)
      return got
    }
    const known = (picture: PosterPicture, filling?: boolean): KnownPicture | null | 'gone' => {
      const got = pictures.known(project, shown(picture), filling)
      if (got === 'gone') return got
      if (got) last.set(keyOf(picture), got)
      return got ?? last.get(keyOf(picture)) ?? null
    }
    return { shown, known, unread: (picture) => pictures.unread(project, shown(picture)) }
  }

  function eyesOn(project: Project, heard: TalkHeard, seen: Seen): TalkEyes {
    return {
      me: (line) => (seen.known(mine(line), true) === null ? null : mine(line)),
      heads(line) {
        const got = seen.known(mine(line), true)
        // The thing beside its words is a part of it: placed without it, it would be another label a moment later.
        if (got === null || labelPicture(line.text, line.pick, unsureIn(heard.words, line)).some((p) => seen.known(p, true) === null)) return null
        const heads = got === 'gone' ? NONE : headsIn(got)
        if (heads.length > 0) return heads
        return pictures.whole(project, seen.shown(mine(line))) === 'none' ? NONE : SOMEWHERE
      }
    }
  }

  /** The heads that were found while a line is said, or null while nobody has looked, or nobody could: `SOMEWHERE` is no place of a face. */
  const headsOn = (project: Project, seen: Seen) => (line: TalkLine): readonly UnitRect[] | null => {
    const got = seen.known(mine(line), true)
    return got === null || got === 'gone' || got.facts.heads.length === 0 ? null : headsIn(got)
  }
  const lookOf = (project: Project): PosterLook => project.talk?.look ?? project.posters?.look ?? FIRST_LOOK
  const settingIn = (project: Project, look: PosterLook, measure: Measure, seen: Seen, filling: boolean): PosterSetting => ({
    look, measure, spoken: true, canvas: { width: project.settings.width, height: project.settings.height }, photos: NONE, known: (picture) => seen.known(picture, filling), unread: seen.unread
  })
  const textOf = (heard: TalkHeard): string => heard.lines.map((l) => l.whole).join('\n')

  /**
   * The project with every line that is said now, and with what each lacks: what
   * it gets, its picture, its design, a label's place. The same project when
   * nothing is new, so it can be asked after every edit. `all`: another look or
   * another shape of video, for which a chosen design gives way too.
   */
  function filled(project: Project, all = false): Project {
    const picks = project.talk?.lines ?? NONE
    const first = hearLines(project, picks, () => freshId('said'))
    if (first.lines.length === 0) return project
    const heard = withGets(first, talkEnds(project), project.settings.fps)
    const look = lookOf(project)
    const into = (now: TalkHeard): Project => {
      const lines = keptPicks(picks, now.lines)
      return lines.length === picks.length && lines.every((pick, i) => pick === picks[i]) ? project : { ...project, talk: { ...project.talk, look, lines } }
    }
    const measure = measureFor(textOf(heard))
    // What each gets is known without a letter being measured, and the page shows it.
    if (!measure) return into(heard)
    const seen = seenIn(project, heard)
    const setting = settingIn(project, look, measure, seen, true)
    const posters = heard.lines.filter((l) => l.pick.gets === 'poster')
    const given = givingWay(posters.map((l) => l.text), posters.map((l) => l.pick), setting, all)
    const now = new Map(posters.map((l, i) => [l.pick.id, given[i] as TalkPick]))
    const lines = heard.lines.map((l) => ((now.get(l.pick.id) ?? l.pick) === l.pick ? l : { ...l, pick: now.get(l.pick.id)! }))
    return into(withHeads(fillTalk(project, { ...heard, lines }, setting, eyesOn(project, heard, seen)), headsOn(project, seen)))
  }

  const PARTS = ['clips', 'tracks', 'assets', 'transcripts', 'talk', 'settings'] as const
  let read: Reading | null = null
  function reading(): Reading | null {
    const { project, talkNews } = get()
    const look = dressing?.to ?? lookOf(project)
    const { fontsEpoch: fonts } = useCatalog.getState()
    if (!project.talk) return null
    // While a drag is held the page is as the drag found it, and all of it is read once at its end: at every step it took three times as long as the step.
    if (read && read.look === look && read.news === talkNews && read.fonts === fonts && (store.held() || read.project === project || PARTS.every((part) => project[part] === read!.project[part]))) return read
    const list = new Set(project.talk.lines.map((pick) => pick.id))
    const all = hearLines(project, project.talk.lines, () => '')
    // One that came with the last edit is a line once it is in the list: until then it has no name.
    const heard = { ...all, lines: all.lines.filter((l) => list.has(l.pick.id)) }
    const seen = seenIn(project, heard)
    const measure = measureFor(textOf(heard))
    const had = read?.rows
    const rows = heard.lines.map((line, i): TalkRow => {
      const row: TalkRow = {
        pick: line.pick, text: line.whole, shows: line.text, gets: line.pick.gets ?? 'nothing', from: heard.words[line.from].at, to: heard.words[line.to].to,
        asset: line.pick.said.asset, at: heard.words[line.from].fromMs / 1000, unsure: [...unsureIn(heard.words, line)]
      }
      return had?.[i] && had[i].pick === row.pick && same({ ...had[i], pick: 0 }, { ...row, pick: 0 }) ? had[i] : row
    })
    read = {
      project, news: talkNews, look, fonts, heard, seen,
      rows: had?.length === rows.length && rows.every((row, i) => row === had[i]) ? had : rows,
      at: new Map(heard.lines.map((l, i) => [l.pick.id, i])),
      spans: spansOf(project, heard),
      setting: measure && settingIn(project, look, measure, seen, false),
      waits: null, posters: new Map(), offers: new Map(), rooms: new Map(), labels: new Map(), places: new Map(), made: null, standing: new Map(), plan: null
    }
    return read
  }
  /** The same answer for the same reading: the page asks in a selector. */
  const once = <T,>(all: Map<string, T>, key: string, work: () => T): T => {
    if (!all.has(key)) all.set(key, work())
    return all.get(key)!
  }
  function of(id: string): { r: Reading; line: TalkLine; setting: PosterSetting; span: PosterSpan } | null {
    const r = reading()
    const i = r?.at.get(id)
    return r && i !== undefined && r.setting ? { r, line: r.heard.lines[i], setting: r.setting, span: r.spans[i] } : null
  }

  function talkIn(id: string, design: string | undefined): RowPoster {
    const got = of(id)
    if (!got) return NOT_THERE
    const { r, line, setting } = got
    // Nothing is wrong with a line that has no design yet.
    r.waits ??= r.heard.lines.some((l) => l.pick.gets === 'poster' && !l.pick.design && (l.pick.pictures ?? [mine(l)]).some((p) => r.seen.known(p, true) === null))
    if (!design && r.waits) return once(r.posters, id, () => unreadOf(r, line) ?? NOT_LOOKED)
    return once(r.posters, `${id} ${design}`, () => placeRow(line.text, line.pick, setting, design))
  }
  /** The video could not be read where this line is said. */
  function unreadOf({ seen }: Reading, line: TalkLine): Extract<RowPoster, { again: true }> | null {
    const why = seen.unread(mine(line))
    return why && { ok: false, why: NOT_READ[why], again: true }
  }
  /** Where its words touch no face; null while nobody has looked. */
  function roomFor(id: string): LabelAt[] | null {
    const got = of(id)
    if (!got) return null
    const { r, line, setting, span } = got
    return once(r.rooms, id, () => {
      const heads = eyesOn(r.project, r.heard, r.seen).heads(line)
      return heads && labelRoom(r.project, line, span, setting, heads, unsureIn(r.heard.words, line))
    })
  }
  function talkLabel(id: string): TalkLabel {
    const got = of(id)
    if (!got) return NOT_THERE
    const { r, line, setting } = got
    return once(r.labels, id, () => {
      const room = roomFor(id)
      const { design, pictures } = line.pick
      const at = room?.find((one) => one.design === design)
      if (!room) return unreadOf(r, line) ?? NOT_THERE
      if (!design && room.length > 0) return NOT_THERE
      const unsure = unsureIn(r.heard.words, line)
      const parts = at && labelIn(line, at.bare ? NONE : (pictures ?? labelPicture(line.text, line.pick, unsure)), at.design, setting, unsure)
      return parts ? { ok: true, design: at.design, parts } : { ok: false, why: NO_ROOM }
    })
  }
  function talkPlaces(id: string): readonly TalkPlace[] {
    const [got, room] = [of(id), roomFor(id)]
    if (!got || !room) return NONE
    return once(got.r.places, id, () => LABELS.map((l) => {
      const at = room.find((one) => one.design.split('.')[0] === l.id)
      return { design: at?.design ?? `${l.id}.0`, name: l.name, free: at !== undefined }
    }))
  }
  function talkStanding(id: string): StandingPoster | null {
    const r = reading()
    const i = r?.at.get(id)
    if (!r || i === undefined) return null
    return once(r.standing, id, () => {
      const { project, heard } = r
      const own = project.clips.filter((c) => c.poster?.talk && c.poster.line === id)
      r.made ??= laidFrom({ clips: project.clips.filter((c) => c.poster?.talk) })
      const { text, pick } = heard.lines[i]
      if (own.length === 0 || !['keep', 'time'].includes(rowPlan(r.made, pick, inputsOf(text, pick, project.settings)))) return null
      const height = new Map(project.tracks.map((t, n) => [t.id, n]))
      const parts = own.sort((a, b) => height.get(a.trackId)! - height.get(b.trackId)!).map(({ transform, text: words, solid, assetId }) =>
        words ? { transform, text: words } : solid ? { transform, card: { color: solid.color, ...(solid.shape ? { shape: solid.shape } : {}) } } : { transform, print: { key: project.assets.find((a) => a.id === assetId)?.path ?? '' } })
      return { parts }
    })
  }

  /* ----------------------------------------------------------- where the page is */

  let stood: { by: readonly unknown[]; at: TalkAt; files: readonly TalkFile[]; quiet: boolean } | null = null
  function standing(): NonNullable<typeof stood> {
    const { project, helperStatus, speechModel, transcribing } = get()
    const by = [project.clips, project.tracks, project.assets, project.transcripts, filesOf(project.talk), project.settings.fps, helperStatus, speechModel, transcribing, hearing]
    if (stood && by.every((one, i) => one === stood!.by[i])) return stood
    const { fps } = project.settings
    const files = talkFiles(project)
    const [there, assets] = [filesThere(project), new Map(project.assets.map((a) => [a.id, a]))]
    const fileOf = (id: string, seconds: number, on: boolean): TalkFile => ({ asset: id, name: assets.get(id)!.name, path: assets.get(id)!.path, seconds, on })
    const talking = project.assets.filter((a) => a.kind === 'video' && a.hasAudio && !a.cutout && !a.library)
    const silent = project.clips.some((c) => {
      const asset = assets.get(c.assetId)
      return asset?.kind === 'video' && !asset.hasAudio && !asset.library && !asset.cutout && !c.poster && !drawsItself(c)
    })
    const at = ((): TalkAt => {
      if (there.length === 0) return silent ? 'no-sound' : talking.length > 0 ? 'pick' : 'no-video'
      const own = there.filter((id) => files.has(id))
      if (own.some((id) => assets.get(id)!.offline)) return 'missing'
      if (hearing || own.some((id) => transcribing[id])) return 'hearing'
      if (own.some((id) => !project.transcripts[id])) {
        const gate = transcribeGate(helperStatus, speechModel)
        return gate === 'ready' ? 'unheard' : gate
      }
      return own.length === 0 || own.some((id) => project.transcripts[id].words.length > 0) ? 'ready' : 'wordless'
    })()
    stood = {
      by, at,
      files: there.length === 0 && !silent
        ? talking.map((a) => fileOf(a.id, framesToSeconds(a.durationFrames, fps), false))
        : there.map((id) => fileOf(id, framesToSeconds(project.clips.reduce((n, c) => n + (c.assetId === id && !c.poster ? c.duration : 0), 0), fps), files.has(id))),
      quiet: there.some((id) => files.has(id)) && !talkHeard(project)
    }
    return stood
  }

  let now: { rows: readonly TalkRow[]; playhead: Frames; line: string | null } | null = null
  /** The line that is said, and through the rest after it until the next one begins: a mark that goes and comes at each breath is looked at instead of the words. */
  function talkHere(): string | null {
    const { playhead } = get()
    const rows = reading()?.rows ?? NONE
    if (now?.rows === rows && now.playhead === playhead) return now.line
    const row = rows.findLast((one) => one.from <= playhead)
    now = { rows, playhead, line: row && (row !== rows[rows.length - 1] || playhead < row.to + get().project.settings.fps) ? row.pick.id : null }
    return now.line
  }

  let doubts: { by: readonly unknown[]; lines: readonly string[] } | null = null
  function talkDoubted(): readonly string[] {
    const { project } = get()
    const rows = reading()?.rows ?? NONE
    const by = [rows, project.captions, project.tracks, project.clips]
    if (doubts && by.every((one, i) => one === doubts!.by[i])) return doubts.lines
    const read = project.captions.enabled && captionTrack(project)?.id === talkTrack(project)?.id
    const lines = rows.flatMap((row) => (row.unsure.length > 0 && (read || row.gets !== 'nothing' || row.pick.held) ? [row.pick.id] : []))
    doubts = { by, lines: same(lines, doubts?.lines) ? doubts!.lines : lines }
    return doubts.lines
  }

  /* ------------------------------------------------------------------ pauses */

  /** How loud each file of the talk is, and what lies beside it, by its path: read once, however the talk is cut. Null: it could not be read. */
  const levels = new Map<string, Uint8Array | null>()
  /** Another number whenever something was heard, or forgotten. */
  let told = 0
  let listening: { id: string; path: string } | null = null
  const pathOf = (project: Project, id: string): string | undefined => project.assets.find((a) => a.id === id && !a.offline)?.path

  /** From the moment the video is there, so that its pauses are known when its lines are. */
  async function listen(): Promise<void> {
    const { project, projectGeneration } = get()
    if (listening || projectGeneration !== openIn) return
    const { talk, beside } = filesToHear(project)
    const path = [...talk, ...beside].flatMap((id) => pathOf(project, id) ?? []).find((one) => !levels.has(one))
    if (path === undefined) return
    const job = (listening = { id: freshId('levels'), path })
    const got = await window.forge.levels(job).catch(() => null)
    // Its project is closed.
    if (listening !== job) return
    listening = null
    levels.set(path, got)
    told++
    news()
    void listen()
  }
  function stopListening(): void {
    if (listening) void window.forge.cancelLevels(listening.id).catch(() => undefined)
    listening = null
    levels.clear()
    told++
  }

  let paused: { by: readonly unknown[]; heard: ReadonlyMap<string, Uint8Array>; is: TalkPauses; seen: TalkPausesSeen } | null = null
  /** The very same answer until the talk is another one, and through a drag the one it began with. */
  function pausesNow(): NonNullable<typeof paused> {
    const { project } = get()
    const { fps } = project.settings
    const by = [project.clips, project.tracks, project.assets, project.transcripts, project.talk?.pauses, filesOf(project.talk), fps, told]
    if (paused && (store.held() || by.every((one, i) => one === paused!.by[i]))) return paused
    const { talk, beside } = filesToHear(project)
    const files = new Map([...talk, ...beside].map((id) => {
      const path = pathOf(project, id)
      return [id, path === undefined ? null : levels.get(path)]
    }))
    const heard = new Map([...files].flatMap(([id, one]) => (one ? [[id, one] as const] : [])))
    const is = talk.some((id) => !heard.has(id)) ? { goes: NONE, loud: false } : pausesOf(project, heard)
    const seconds = is.goes.reduce((sum, { from, to }) => sum + to - from, 0) / fps
    // What lies beside the talk may take a pause away and brings none.
    const waits = (ids: readonly string[]): boolean => ids.some((id) => files.get(id) === undefined)
    const seen: TalkPausesSeen = waits(talk) || (is.goes.length > 0 && waits(beside)) ? LISTENING : is.goes.length > 0 ? { at: 'found', count: is.goes.length, seconds } : is.loud ? LOUD : NO_PAUSES
    paused = { by, heard, is, seen: same(seen, paused?.seen) ? paused!.seen : seen }
    return paused
  }

  function cutPauses(): void {
    const { project, playhead } = get()
    const { heard, is, seen } = pausesNow()
    if (run || hearing || store.held() || seen.at !== 'found') return
    const why = store.waits() ?? pausesLocked(project) ?? is.stuck ?? null
    if (why !== null) return get().notify(why, 'info')
    let [stayed, playsOn, at] = [0, false, playhead]
    store.closeUp((p) => {
      // Sped up, a pause that was a frame too short to be long may be long where it has moved to: the line would be back.
      let [after, all] = [p, p]
      for (let now = is; now.goes.length > 0; now = pausesOf(after, heard)) {
        const without = withoutPauses(after, now)
        ;[after, all, stayed, playsOn, at] = [without.project, withoutPauses(all, now, true).project, Math.max(stayed, without.stayed), playsOn || without.playsOn, goneBefore(now.goes, at)]
      }
      return { after, all }
    })
    // The picture that was looked at is looked at still, and what is selected is a piece nobody chose.
    get().setPlayhead(at)
    get().select(null)
    // The video, and not the film: its last poster stays a moment after it.
    say(pausesCut(is.goes.length, framesToSeconds(talkEnds(project) - talkEnds(get().project), project.settings.fps), stayed, playsOn))
    soon()
  }

  /* ----------------------------------------------------------------- looking */

  /** What the lines show: their pictures, and for a label where the head is. */
  const picturesOf = (r: Reading, lines: readonly TalkLine[]): PosterPicture[] =>
    lines.flatMap((line): PosterPicture[] => {
      const { gets, pictures: own } = line.pick
      return gets === 'poster' ? (own ?? [mine(line)]) : gets === 'label' ? [mine(line), ...labelPicture(line.text, line.pick, unsureIn(r.heard.words, line))] : []
    })
  /** And nobody has looked at yet. */
  const wanted = (r: Reading, lines: readonly TalkLine[] = r.heard.lines): Shown[] =>
    [...new Map(picturesOf(r, lines).map((picture) => [keyOf(picture), r.seen.shown(picture)])).values()].filter((shown) => pictures.known(r.project, shown) === null)
  function facesWanted(r: Reading): PrintWant[] {
    const { talkOpen } = get()
    const rows = r.heard.lines.filter((l) => l.pick.gets === 'poster').slice(0, MOST_POSTERS).map((l) => talkIn(l.pick.id, l.pick.design))
    const open = r.heard.lines.find((l) => l.pick.id === talkOpen && l.pick.gets === 'poster')
    const cards = open ? talkOffers(open.pick.id).flatMap(({ ok, design }) => (ok ? [talkIn(open.pick.id, design)] : [])) : []
    return [...rows, ...cards].flatMap((got) => (got.ok ? got.poster.prints : []))
  }
  function lookOn(): void {
    const { projectGeneration, project } = get()
    // While a Build runs it does its own looking, and a newer call would stop it.
    if (projectGeneration !== openIn || run) return
    const r = reading()
    const list = r ? wanted(r) : []
    if (r) pictures.faces(project, facesWanted(r), 'talk')
    const keys = list.map(keyOfShown)
    if (finding && keys.length > 0 && keys.every((key) => finding!.keys.has(key))) return
    const before = finding
    finding = null
    if (get().talkFinding) set({ talkFinding: null })
    if (keys.length === 0 || keys.join() === sought) return before?.stop.abort()
    const search = (finding = { stop: new AbortController(), keys: new Set(keys) })
    void pictures
      .find(project, list, 'talk', (at, count, film) => void (finding === search && film && set({ talkFinding: { at, of: count } })), search.stop.signal)
      .catch(() => undefined)
      .then(() => {
        if (finding !== search) return
        finding = null
        sought = keys.join()
        set({ talkFinding: null })
        foundOut()
      })
    // Only now: what is looked at is wanted by the new one too, and goes on.
    before?.stop.abort()
  }

  /** What is new since the last edit goes into the list, with no undo step: it is no change of the person's. */
  function settle(): void {
    const { project } = get()
    const { width, height } = project.settings
    const is = `${width}x${height}`
    const next = filled(project, shape !== '' && shape !== is)
    shape = is
    if (next !== project) store.land(() => next)
  }
  /** What could not be cut out is looked at once more. The design was found for all of the picture: where nobody chose it and no poster stands, the line gets the one it would have had. */
  function forgotten(): void {
    sought = ''
    const r = reading()
    const again = new Set(r ? r.heard.lines.flatMap((line) => picturesOf(r, [line])).filter((p) => last.get(keyOf(p))?.facts.found === false && pictures.known(r.project, r.seen.shown(p)) === null).map(keyOf) : [])
    for (const key of again) last.delete(key)
    const loose = (pick: TalkPick): boolean => pick.design !== undefined && pick.built === undefined && !pick.own?.includes('design') && (pick.pictures ?? []).some((p) => again.has(keyOf(p)))
    if (get().project.talk?.lines.some(loose)) store.land((p) => ({ ...p, talk: { ...p.talk!, lines: p.talk!.lines.map((pick) => (loose(pick) ? (without(pick, 'design') as TalkPick) : pick)) } }))
    foundOut()
  }
  /** Not in the middle of a drag: what it passes on its way is no line of anybody's. */
  function soon(): void {
    if (resting) return
    resting = true
    void store.whenFree().then(() => {
      resting = false
      if (get().projectGeneration !== openIn) return
      settle()
      lookOn()
      void listen()
    })
  }

  /* ------------------------------------------------------------------ choosing */

  /** A poster that was deleted on the timeline stays away until something is pressed on its row. */
  const askedFor = (pick: TalkPick, p: Project): TalkPick => (pick.built === undefined || p.clips.some((c) => c.poster?.talk && c.poster.line === pick.id) ? pick : notBuilt(pick))
  function change(line: string, to: (pick: TalkPick, project: Project) => TalkPick): void {
    store.inOneStep(store.stepNow() ?? {}, () => get().update((p) => {
      const lines = p.talk?.lines.map((pick) => (pick.id === line ? askedFor(to(pick, p), p) : pick)) ?? []
      return !p.talk || lines.every((pick, i) => pick === p.talk!.lines[i]) ? p : filled({ ...p, talk: { ...p.talk, lines } })
    }))
    sought = ''
    foundOut()
  }
  const withoutBig = (pick: TalkPick): TalkPick => {
    const { own, ...rest } = without(pick, 'big') as TalkPick
    const left = own?.filter((what) => what !== 'big')
    return { ...rest, ...(left?.length ? { own: left } : {}) }
  }
  function setTalkWords(line: string, words: string): void {
    store.inOneStep({}, () => get().update((p) => {
      const heard = p.talk && hearLines(p, p.talk.lines, () => '')
      const at = heard?.lines.find((l) => l.pick.id === line)
      if (!heard || !at) return p
      const { project, words: own } = putRight(p, at, words)
      const { words: had, sure: _, ...bare } = at.pick
      const left = project === p && own === had
      if (left && unsureIn(heard.words, at).size === 0) return p
      // The big words were chosen by their places: with more words or fewer those are others.
      const count = own === undefined ? at.to - at.from + 1 : wordsOf(own).length
      const pick: TalkPick = { ...(count === wordsOf(at.whole).length ? bare : withoutBig(bare)), ...(own === undefined ? {} : { words: own }), ...(wordsOf(words).length > 0 ? { sure: true } : {}) }
      return filled({ ...project, talk: { ...project.talk!, lines: project.talk!.lines.map((one) => (one.id === line ? (left ? pick : askedFor(pick, p)) : one)) } })
    }))
    foundOut()
  }
  function setTalkPictures(line: string, given: PosterPicture[]): void {
    change(line, (pick, project) => {
      const all = given.map((p) => ('asset' in p && p.from === undefined && project.assets.find((a) => a.id === p.asset)?.kind === 'video' ? { ...p, from: 0 } : p))
      if (pick.gets !== 'label') return withPictures(pick, all) as TalkPick
      // A label keeps its place whatever stands beside its words.
      const next = withPictures({ ...pick, design: undefined }, all.slice(0, 1)) as TalkPick
      return { ...next, own: next.own!, ...(pick.design ? { design: pick.design, own: [...new Set([...next.own!, ...(pick.own?.includes('design') ? (['design'] as const) : [])])] } : {}) }
    })
  }

  /* ------------------------------------------------------------------- hearing */

  async function hear(files: readonly string[], again: { key: object } | null): Promise<void> {
    if (hearing || files.length === 0) return
    const job = (hearing = { files })
    /** Neither stopped nor in a project that is closed (`stopTalk`). */
    const still = (): boolean => hearing === job
    set({ talkShare: 0 })
    const seconds = new Map(files.map((id) => [id, get().project.assets.find((a) => a.id === id)?.durationFrames ?? 1]))
    const all = [...seconds.values()].reduce((a, b) => a + b, 0)
    let done = 0
    let at = files[0]
    const tell = setInterval(() => {
      if (still()) set({ talkShare: Math.min(1, (done + (get().transcribing[at]?.progress ?? 0) * seconds.get(at)!) / all) })
    }, SHARE_MS)
    const key = again?.key ?? {}
    try {
      for (at of files) {
        const outcome = await get().transcribeAsset(at, (write) => {
          if (still()) store.inOneStep(key, () => get().update((p) => write(again ? keepMended(p, at) : p)))
        })
        if (!still() || outcome !== 'done') return
        done += seconds.get(at)!
      }
    } finally {
      clearInterval(tell)
      if (hearing === job) {
        hearing = null
        set({ talkShare: null })
        openIn = get().projectGeneration
        soon()
      }
    }
  }
  function stopHearing(): void {
    const { transcribing, project } = get()
    for (const id of new Set([...(hearing?.files ?? []), ...talkFiles(project)])) if (transcribing[id]) get().cancelTranscribe(id)
    hearing = null
    set({ talkShare: null })
  }

  /* -------------------------------------------------------------------- videos */

  /** On the timeline behind the talk that is there; an empty timeline takes the video's shape. Nothing is left selected: the Trimmer of a selected clip takes the lower half of the column, and of twenty lines not one was seen. */
  function putOn(asset: MediaAsset, step: object): void {
    store.inOneStep(step, () => {
      const { project } = get()
      if (project.clips.length === 0 && asset.width && asset.height) get().setAspect(aspectOf({ width: asset.width, height: asset.height }))
      if (!project.clips.some((c) => c.assetId === asset.id && !c.poster)) get().addAssetToTimeline(asset.id, talkTrack(project)?.id)
      get().update((p) => (p.talk?.of && !p.talk.of.includes(asset.id) ? { ...p, talk: { ...p.talk, of: [...p.talk.of, asset.id] } } : p))
    })
    get().select(null)
  }
  async function addTalkVideo(given?: string[]): Promise<void> {
    const { projectGeneration } = get()
    const here = (): boolean => get().projectGeneration === projectGeneration
    try {
      const paths = given ?? (await window.forge.pickMedia({ one: true }))
      if (paths.length === 0 || !here()) return
      const step = {}
      const had = new Set(get().project.assets.map((a) => a.id))
      await get().importDropped(paths, step)
      if (!here()) return
      // The one that is missing, dropped again: it is that one, where it stands, and no second video.
      const healed = foundAgain(get().project, new Set(get().project.assets.flatMap((a) => (had.has(a.id) ? [] : [a.id]))), new Set(paths))
      if (healed !== get().project) {
        // What was found out while the file was away.
        pictures.retry(new Set(healed.assets.map((a) => a.path)))
        store.land(() => healed)
      }
      const from = (a: MediaAsset): boolean => paths.some((path) => samePath(a.source ?? a.path, path))
      const brought = get().project.assets.filter((a) => !had.has(a.id) || from(a))
      const videos = brought.filter((a) => a.kind === 'video')
      // One that could not be read was said already.
      if (videos.length === 0) return void (brought.length > 0 && get().notify(NO_VIDEO, 'info'))
      for (const video of videos) putOn(video, step)
      refreshTalk()
    } catch (err) {
      if (here()) get().notify(caughtError(err))
    }
  }

  /* --------------------------------------------------------------------- build */

  const say = (words: string): void => {
    said = { past: get().past, words }
    news()
  }
  /** The line at `from` as the page tells it: by its time, for the rows of a talk have no numbers. */
  function trouble({ project, heard }: Reading, line: TalkLine, why: string): string {
    const at = clock(heard.words[line.from].at / project.settings.fps)
    return why === TOO_LONG ? `The line at ${at} is too long for one poster.` : `The line at ${at}: ${why[0].toLowerCase()}${why.slice(1)}.`
  }
  function asked(r: Reading, again?: ReadonlySet<string>): Asked {
    const { project, heard, spans } = r
    const talk = project.talk!
    const can = ({ pick }: TalkLine): boolean => (pick.gets === 'poster' ? !givesWay(pick, talkIn(pick.id, pick.design)) : pick.gets === 'label' && talkLabel(pick.id).ok)
    const own = heard.lines.flatMap((line, i) => (can(line) ? [{ line, span: spans[i] }] : []))
    const view = talkView(project, talk, own.map(({ line: { text, pick } }) => ({ text, pick })))
    const count = (gets: Gets): number => own.filter(({ line }) => line.pick.gets === gets).length
    const made = laidFrom(view)
    const wrong = own.flatMap(({ line }) => {
      const got = talkIn(line.pick.id, line.pick.design)
      return got.ok || 'waits' in got || rowPlan(made, line.pick, inputsOf(line.text, line.pick, project.settings), again) !== 'make' ? [] : [{ says: trouble(r, line, got.why), unread: 'again' in got }]
    })
    const many = count('poster') > MOST_POSTERS ? MANY_POSTERS : own.length > MOST_BOTH ? MANY_BOTH : null
    const refused = many ?? wrong.find((one) => !one.unread)?.says ?? null
    // A label is no part of `own` until somebody has looked for its place.
    const unseen = heard.lines.flatMap((line) => (line.pick.gets === 'label' ? [[line, unreadOf(r, line)] as const] : [])).find(([, got]) => got)
    const unread = wrong.find((one) => one.unread)?.says ?? (unseen ? trouble(r, unseen[0], unseen[1]!.why) : null)
    if (refused || own.length === 0) return { own, talk, view, rows: [], problem: refused, waits: false, unread }
    const { rows, problem, waits } = readyRows(own.map(({ line }) => line.text), own.map(({ line }) => line.pick), r.setting!, (_, pick) => talkIn(pick.id, pick.design), { project: view, again })
    return { own, talk, view, rows, problem: waits ? null : problem, waits: waits === true, unread }
  }
  const clockFor = (r: Reading, own: Asked['own']): ReturnType<typeof talkClock> => talkClock(own.map((o) => o.span), personIn(r.project, r.heard.lines))

  function talkPlan(): TalkPlan {
    const r = reading()
    if (!r) return NO_PLAN
    return (r.plan ??= ((): TalkPlan => {
      const { project, rows: lines } = r
      const stands = project.clips.some((c) => c.poster?.talk)
      // One nobody has placed yet is among them.
      const labels = lines.filter((row) => row.gets === 'label').filter((row) => {
        const got = talkLabel(row.pick.id)
        return got.ok || got.waits === true
      }).length
      const counts = { posters: lines.filter(({ gets, pick }) => gets === 'poster' && !givesWay(pick, talkIn(pick.id, pick.design))).length, labels, stands }
      /** The posters that would stay as they are but for this. What becomes of the others is said by itself. */
      const behind = (but?: ReadonlySet<string>): readonly string[] => [behindNote(project, { onPage: true, but })].filter((note) => note !== null)
      if (!r.setting) return { ...counts, problem: null, notes: behind() }
      const { own, view, rows, problem, waits } = asked(r)
      if (problem || waits || (own.length === 0 && !stands)) return { ...counts, problem, notes: problem ? NONE : behind() }
      const plan = planPosters(view, rows, { clock: clockFor(r, own) })
      const stay = new Set(rows.flatMap((row, i) => (plan.rows[i] === 'keep' || plan.rows[i] === 'time' ? [row.pick.id] : [])))
      const notes = behind(new Set(project.talk!.lines.flatMap(({ id }) => (stay.has(id) ? [] : [id]))))
      return { ...counts, problem: plan.problem === NOTHING_CHANGED && notes.length > 0 ? null : plan.problem, notes: [...plan.notes, ...notes] }
    })())
  }

  /** Runs `work` as the one thing the page is doing. Whatever happens, the timeline has all of it or none. */
  async function working(work: (mine: NonNullable<typeof run>, still: () => boolean) => Promise<void>, building: boolean): Promise<void> {
    const job = { stop: new AbortController(), past: get().past }
    run = job
    finding?.stop.abort()
    finding = null
    said = null
    set({ ...(building ? { postersBuilding: true } : {}), talkFinding: null, talkWork: { line: building ? 'Starting…' : 'Changing the look…', at: 0, of: 1 } })
    try {
      await work(job, () => run === job && !job.stop.signal.aborted)
    } catch (err) {
      if (run === job && !job.stop.signal.aborted) get().notify(err instanceof PictureGone ? PICTURE_GONE : err instanceof NotCut ? `${err.says} ${building ? NOTHING_PLACED : LOOK_AS_IT_WAS}` : caughtError(err, 'posters'))
    } finally {
      if (run === job) ended()
    }
  }
  function ended(): void {
    run = null
    endedAt = Date.now()
    set({ postersBuilding: false, talkWork: null })
    sought = ''
    lookOn()
  }

  /** `at`: how many are done. */
  const telling = (job: NonNullable<typeof run>) => (line: string, at: number, count: number): void => void (run === job && set({ talkWork: { line, at, of: count } }))
  /** Looks at what a Build has to know. False: it was stopped. */
  async function lookFor(list: Shown[], job: NonNullable<typeof run>): Promise<boolean> {
    const tell = telling(job)
    await pictures.find(get().project, list, 'talk', (at, count, film) => tell(film ? lookingLine({ at, of: count }, get().personModel?.present === true, true) : cutoutProgressLine({ stage: 'find', at, of: count }), at - 1, count), job.stop.signal)
    news()
    return !job.stop.signal.aborted
  }
  /** Prints what `files` has not. False: stopped, or a picture has to be looked at once more. */
  async function printed(wants: readonly PrintWant[], files: Has, job: NonNullable<typeof run>): Promise<boolean> {
    const got = await pictures.print(get().project, wants, telling(job), job.stop.signal)
    got?.prints.forEach((file, key) => files.prints.set(key, file))
    got?.props.forEach((asset, name) => files.props.set(name, asset))
    return got !== null
  }
  const lacking = (wants: readonly PrintWant[], { prints }: Has): PrintWant[] => [...new Map(wants.map((want) => [want.key, want])).values()].filter(({ key }) => !prints.has(key))
  /** One of the app's own pictures as it is: it stands beside a label's words, and is not printed. */
  async function bringProp(name: string): Promise<MediaAsset | null> {
    const { catalog } = useCatalog.getState()
    const entry = catalog && entriesOfKind(catalog, 'prop').filter(isAppProp).find((one) => propName(appPropFile(one.file) ?? '') === name)
    return entry ? window.forge.placeAsset(entry.file, get().project.settings.fps) : null
  }
  /** The frames that belong on the pictures now: cut to them where their prints have them, and else what has to be printed. */
  function filmsFor(project: Project): { project: Project; needs: FilmNeed[] } {
    const off = (p: Project): ReadonlySet<string> => {
      const under = talkUnder(p)
      return new Set(p.clips.flatMap((c) => (under(c) ? [c.poster!.line] : [])))
    }
    const cut = cutPictures(project, off(project))
    const whole = wholePictures(cut, off(cut))
    const under = talkUnder(whole)
    // A piece may play at the speed the talk has under it. In a film printed for those very frames that is in the film.
    const clips = whole.clips.map((c) => {
      if (c.speed === undefined || !under(c)) return c
      const { speed: _, ...rest } = c
      return rest
    })
    const next = clips.every((c, i) => c === whole.clips[i]) ? whole : { ...whole, clips }
    return { project: next, needs: filmsNeeded(next, talkUnder(next)) }
  }
  /** On the timeline in one step, with the sounds of the props that came. */
  function landed(made: Project, key: object): void {
    const { project } = get()
    const had = new Set(project.clips.map((c) => c.id))
    store.inOneStep(key, () => {
      get().update(() => withRemadeSounds(project, made))
      get().update((p) => withPropSounds(p, made.clips.flatMap((c) => (had.has(c.id) ? [] : [c.id]))))
    })
  }

  async function build(again?: ReadonlySet<string>): Promise<void> {
    if (run || standing().at !== 'ready') return
    const waits = store.waits()
    if (waits !== null) return get().notify(waits, 'info')
    if (saysLocked()) return
    await working(async (job, still) => {
      const files: Has = { prints: new Map(), props: new Map() }
      /** Pictures that stand with the person cut out and cannot be printed again now: they stay as they are, and the rest is built. */
      const left = new Set<string>()
      let lacks: NotCut | null = null
      for (let tries = 0; tries < TRIES; tries++) {
        await store.whenFree()
        if (!still()) return
        // Everything from here to the first `await` is about one and the same project, and so is what lands at the end.
        settle()
        const r = reading()
        if (!r) return
        // What could not be read before may be read now.
        if (tries === 0) pictures.retry(new Set(picturesOf(r, r.heard.lines).flatMap((picture) => pictures.path(r.project, picture) ?? [])))
        if (!r.setting) {
          await nextNews(job.stop.signal)
          continue
        }
        const stays = laidFrom(talkView(r.project, r.project.talk!, []))
        const unknown = wanted(r, r.heard.lines.filter(({ text, pick }) => pick.gets === 'label' || rowPlan(stays, pick, inputsOf(text, pick, r.project.settings), again) === 'make'))
        if (unknown.length > 0) {
          if (!(await lookFor(unknown, job))) return
          continue
        }
        const { own, talk, view, rows, problem, waits: waiting, unread } = asked(r, again)
        if (problem ?? unread) return get().notify((problem ?? unread)!, 'info')
        if (waiting) {
          await nextNews(job.stop.signal)
          continue
        }
        const by = clockFor(r, own)
        const plan = planPosters(view, rows, { again, clock: by })
        const fresh = rows.flatMap((row, i) => (plan.rows[i] === 'make' && row.poster ? [row.poster] : []))
        const stills = lacking(fresh.flatMap((p) => p.prints).filter(({ picture }) => !isFilm(picture)), files)
        if (stills.length > 0) {
          await printed(stills, files, job)
          continue
        }
        const props = fresh.flatMap((p) => p.parts.flatMap(({ prop }) => (prop && !files.props.has(prop) ? [prop] : [])))
        if (props.length > 0) {
          for (const name of new Set(props)) {
            const asset = await bringProp(name)
            if (asset) files.props.set(name, asset)
          }
          continue
        }
        // A picture that a cut left in pieces is one again where its poster gets another length: each piece was given all of it, and one lay on the other.
        const timed = new Set(rows.flatMap((row, i) => (plan.rows[i] === 'time' ? [row.pick.id] : [])))
        const laid = layPosters(wholePictures(view, timed), rows, files, { again, clock: by })
        if (!laid.done && laid.note !== NOTHING_CHANGED) return get().notify(laid.note, 'info')
        const here = new Set(own.map(({ line }) => line.pick.id))
        const back = laid.done ? fromTalkView(laid.project, r.project, talk) : r.project
        // A line whose poster this took off is one without: with the mark of the last Build it would be one that was deleted by hand.
        const lines = back.talk!.lines.map((pick) => (here.has(pick.id) || pick.built === undefined ? pick : notBuilt(pick)))
        const { project: ready, needs: all } = filmsFor(lines.every((pick, i) => pick === back.talk!.lines[i]) ? back : { ...back, talk: { ...back.talk!, lines } })
        const needs = all.filter(({ clip }) => !left.has(clip))
        if (ready === r.project && needs.length === 0) return get().notify(lacks ? `${lacks.says} ${NOTHING_PLACED}` : NOTHING_CHANGED, 'info')
        const films = lacking(needs.map((need) => need.want), files)
        if (films.length > 0) {
          const standing = new Set(r.project.clips.map((c) => c.id))
          const stay = needs.filter(({ clip, want }) => standing.has(clip) && want.cut === 'subject')
          try {
            await printed(films, files, job)
          } catch (err) {
            if (!(err instanceof NotCut) || stay.length === 0) throw err
            for (const { clip } of stay) left.add(clip)
            lacks = err
          }
          continue
        }
        landed(withFilms(ready, needs, files.prints), {})
        if (lacks) get().notify(`${lacks.says} ${STAYS_AS_IT_WAS}`, 'info')
        const nth = again && r.at.get([...again][0])
        say(nth !== undefined ? `Line ${nth + 1} is made again.` : laid.done ? laid.note : WITH_YOUR_WORDS)
        store.draw(laid.solidClipIds, laid.textClipIds)
        return
      }
      if (still()) get().notify(BUILD_STOPPED, 'info')
    }, true)
  }

  /* ----------------------------------------------------- a look on what stands */

  const locked = (): boolean => postersLocked({ clips: get().project.clips.filter((c) => c.poster?.talk), tracks: get().project.tracks })
  const saysLocked = (): boolean => {
    const is = locked()
    if (is) get().notify(LOCKED, 'info')
    return is
  }
  function setTalkLook(patch: Partial<Omit<PosterLook, 'id'>>): void {
    const { project, postersBuilding } = get()
    if (!project.talk || (postersBuilding && !dressing)) return
    const to = withLook(dressing?.to ?? project.talk.look, patch)
    if (same(to, dressing?.to ?? project.talk.look)) return
    const key = store.stepNow() ?? {}
    if (!project.clips.some((c) => c.poster?.talk)) {
      store.inOneStep(key, () => get().update((p) => filled({ ...p, talk: { ...p.talk!, look: to } }, true)))
      foundOut()
      return
    }
    if (saysLocked()) return
    const waits = dressing ? null : store.waits()
    if (waits !== null) return get().notify(waits, 'info')
    dressing = { to, key, version: (dressing?.version ?? 0) + 1 }
    said = null
    news()
    if (!run) void working(dress, false)
  }
  /** The pictures the posters that stand were laid from: a new look places them again. */
  const laidIn = (r: Reading): Shown[] =>
    [...new Map(r.project.clips.flatMap((c) => (c.poster?.talk && c.poster.part === 'ground' ? (readInputs(c.poster.of)?.pick.pictures ?? []) : [])).map((p) => [keyOf(p), r.seen.shown(p)])).values()].filter((shown) => pictures.known(r.project, shown) === null)

  async function dress(job: NonNullable<typeof run>, still: () => boolean): Promise<void> {
    const files: Has = { prints: new Map(), props: new Map() }
    try {
      for (let tries = 0; dressing && tries < TRIES; tries++) {
        const { to, key, version } = dressing
        await new Promise((go) => setTimeout(go, LOOK_REST_MS))
        await store.whenFree()
        if (!still()) return
        // Moved on meanwhile: that is no try.
        if (dressing.version !== version) {
          tries--
          continue
        }
        const r = reading()
        if (!r?.setting) {
          await nextNews(job.stop.signal)
          continue
        }
        if (saysLocked()) return
        const unknown = laidIn(r)
        if (unknown.length > 0) {
          if (!(await lookFor(unknown, job))) return
          continue
        }
        const { project, heard } = r
        const text = new Map(heard.lines.map((l) => [l.pick.id, l.text]))
        const view = talkView(project, project.talk!, project.talk!.lines.map((pick) => ({ text: text.get(pick.id) ?? '', pick })))
        const wants = lacking(dressPrints(view, to, r.setting), files)
        if (wants.length > 0) {
          await printed(wants, files, job)
          continue
        }
        const got = dressPosters(view, to, r.setting, files.prints)
        if (!got) continue
        const { project: ready, needs } = filmsFor(fromTalkView(got.project, project, { ...project.talk!, look: to }))
        const films = lacking(needs.map((need) => need.want), files)
        if (films.length > 0) {
          await printed(films, files, job)
          continue
        }
        store.inOneStep(key, () => get().update(() => filled(withFilms(ready, needs, files.prints), true)))
        store.draw(got.solidClipIds, got.textClipIds)
        return
      }
    } finally {
      // Stopped, it took its wish with it, and the one there is now is another run's.
      if (run === job) {
        dressing = null
        news()
      }
    }
  }

  function cancelTalk(): void {
    if (!run) return
    const { stop } = run
    dressing = null
    stop.abort()
    ended()
    news()
  }

  function refreshTalk(opened = false): void {
    openIn = get().projectGeneration
    if (opened) {
      sought = ''
      // A file that could not be read may be there again, and so may what cuts people out.
      pictures.retry()
      pictures.forget(LACKS, 'videos')
      for (const [path, got] of levels) if (got === null) levels.delete(path)
      told++
    }
    soon()
  }
  function talkOffers(id: string): readonly Offer[] {
    const got = of(id)
    return got ? once(got.r.offers, id, () => offersFor(got.line.text, got.line.pick, got.setting)) : NO_OFFERS
  }

  return {
    talkShare: null, talkFinding: null, talkWork: null, talkOpen: null, talkNews: 0,

    talkAt: () => standing().at,
    talkFiles: () => standing().files,
    talkLines: () => reading()?.rows ?? NONE,
    talkLook: () => dressing?.to ?? lookOf(get().project),
    talkPlan,
    talkSaid: () => (said && said.past === get().past ? said.words : null),
    // A zoom under a label asks for another place for it, and with the page shut nobody has looked for one.
    talkToTell: () => (get().project.clips.some((c) => c.poster?.talk) ? behindNote(filled(get().project)) : null),
    talkQuiet: () => standing().quiet,
    talkNobody: () => {
      const r = reading()
      const own = r?.heard.lines.filter((l) => (l.pick.gets ?? 'nothing') !== 'nothing' && pictures.known(r.project, r.seen.shown(mine(l))) !== null) ?? []
      return own.length > 0 && own.every((l) => pictures.whole(r!.project, r!.seen.shown(mine(l))) === 'none')
    },
    talkHere,
    talkDoubted,
    talkPoster: (line) => talkIn(line, of(line)?.line.pick.design),
    talkLabel,
    talkPlaces,
    talkOffers,
    talkIn,
    talkStill: (line) => {
      const got = of(line)
      return got?.line.pick.gets === 'label' ? pictures.still(got.r.project, got.r.seen.shown(mine(got.line))) : null
    },
    talkStanding,
    talkPauses: () => pausesNow().seen,

    refreshTalk,
    addTalkVideo,
    useTalkFile: (id) => {
      const asset = get().project.assets.find((a) => a.id === id)
      if (!asset) return
      putOn(asset, {})
      refreshTalk()
    },
    setTalkFile: (id, on) => {
      store.inOneStep({}, () => get().update((p) => {
        const files = talkFiles(p)
        if (files.has(id) === on) return p
        const next = filesThere(p).filter((one) => (one === id ? on : files.has(one)))
        return filled({ ...p, talk: { look: lookOf(p), lines: [], ...p.talk, of: next } })
      }))
      foundOut()
    },
    hearTalk: async () => {
      const { project } = get()
      if (standing().at !== 'unheard') return
      // A video they dropped on the timeline themselves is still selected (putOn).
      get().select(null)
      await hear([...talkFiles(project)].filter((id) => !project.transcripts[id]), null)
    },
    hearAgain: async (names) => {
      if (standing().at !== 'ready' || run) return
      const key = {}
      const vocabulary = names.trim().slice(0, 2000)
      store.inOneStep(key, () => get().update((p) => {
        if ((p.vocabulary ?? '') === vocabulary) return p
        const { vocabulary: _, ...rest } = p
        return { ...rest, ...(vocabulary ? { vocabulary } : {}) }
      }))
      const { project } = get()
      await hear([...talkFiles(project)].filter((id) => project.transcripts[id]), { key })
    },
    turnTalkSoundOn: () => get().update((p) => (talkHeard(p) ? p : withTalkSound(p))),
    stopHearing,
    cutPauses,
    setGets: (line, gets) => change(line, (pick) => {
      if (pick.gets === gets && pick.getsOwn) return pick
      const { held: _, ...rest } = pick.gets === gets ? pick : notBuilt(pick)
      return { ...rest, gets, getsOwn: true }
    }),
    setTalkWords,
    setTalkBig: (line, big) => change(line, (pick) => withBig(pick, big) as TalkPick),
    setTalkPictures,
    setTalkDesign: (line, design) => change(line, (pick) => (design === null ? withoutDesign(pick) : withDesign(pick, design)) as TalkPick),
    setTalkLook,
    openTalkRow: (line) => {
      set({ talkOpen: line })
      lookOn()
    },
    goToTalkLine: (line) => {
      const row = reading()?.rows.find((one) => one.pick.id === line)
      if (row) get().setPlayhead(row.from)
    },
    buildTalk: () => build(),
    remakeTalk: (line) => build(new Set([line])),
    cancelTalk,
    clearTalk: () => {
      // Stop stood where Clear comes in. Either way: a computer's clock may be put back.
      if (run || Math.abs(Date.now() - endedAt) < CLEAR_WAITS_MS || saysLocked()) return
      said = null
      get().update((p) => {
        if (!p.talk || !p.clips.some((c) => c.poster?.talk)) return p
        return fromTalkView(clearPosters(talkView(p, p.talk, p.talk.lines.map((pick) => ({ text: '', pick })))), p, p.talk)
      })
      foundOut()
    },
    interruptTalk: () => {
      if (!run) return false
      const alone = run.past === get().past
      // With the tile closed nobody sees it stop.
      if (get().shelfTool !== 'narration') get().notify(dressing ? LOOK_STOPPED : BUILD_STOPPED, 'info')
      cancelTalk()
      return alone
    },
    stopTalk: () => {
      openIn = -1
      cancelTalk()
      if (hearing) stopHearing()
      stopListening()
      finding?.stop.abort()
      finding = null
      dressing = null
      said = null
      read = null
      shape = ''
      paused = null
      last.clear()
      pictures.faces(get().project, [], 'talk')
      set({ talkFinding: null, talkOpen: null })
    }
  }
}
