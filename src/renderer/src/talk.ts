import type { PlacedPart } from '@shared/posters/place'
import type { Offer, RowPoster } from '@shared/posters/pick'
import { FIRST_LOOK } from '@shared/posters/looks'
import type { BigWords, Gets, PosterLook, PosterPicture, TalkPick } from '@shared/posters/types'
import type { Frames } from '@shared/timeline'
import type { PosterWork, StandingPoster } from './posters'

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
  text: string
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
  posters: number
  labels: number
  /** Why there is nothing to press, or null. */
  problem: string | null
  notes: readonly string[]
  /** Posters or labels of the talk are on the timeline. */
  stands: boolean
}

/** A label where it will stand, or why it has no place. */
export type TalkLabel = { ok: true; design: string; parts: readonly PlacedPart[] } | { ok: false; why: string; waits?: true }

/** "My video" in the Narration tile. Every getter hands back the same object while nothing changed. */
export interface TalkState {
  /** 0 to 1 while its words are heard, or null. */
  talkShare: number | null
  /** Which stretch of the video is looked at, or null. */
  talkFinding: { at: number; of: number } | null
  /** The Build that runs, or null. `postersBuilding` is true with it, as with the other page's. */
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
  /** Nothing of the video is heard on the timeline. Its lines and posters stay: they are where it is seen. */
  talkQuiet: () => boolean
  /** No person is in any stretch that was looked at. */
  talkNobody: () => boolean
  /** The line under the playhead. */
  talkHere: () => string | null
  talkPoster: (line: string) => RowPoster
  talkLabel: (line: string) => TalkLabel
  /** Chosen with `setTalkDesign`. */
  talkPlaces: (line: string) => readonly TalkPlace[]
  talkOffers: (line: string) => readonly Offer[]
  talkIn: (line: string, design: string) => RowPoster
  /** A row's small picture of the video as it is, or null: then the row shows the file at `TalkRow.at`. */
  talkStill: (line: string) => string | null
  talkStanding: (line: string) => StandingPoster | null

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
  stopHearing: () => void
  setGets: (line: string, gets: Gets) => void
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
}

const NONE: readonly never[] = []
const NO_PLAN: TalkPlan = { posters: 0, labels: 0, problem: null, notes: NONE, stands: false }
const NOT_THERE = { ok: false, why: '', waits: true } as const
const nothing = (): void => undefined
/** Nothing there yet: Build 2 puts `createTalk` in its place. */
export const NO_TALK: TalkState = {
  talkShare: null, talkFinding: null, talkWork: null, talkOpen: null, talkNews: 0,
  talkAt: () => 'no-video', talkFiles: () => NONE, talkLines: () => NONE, talkLook: () => FIRST_LOOK, talkPlan: () => NO_PLAN,
  talkSaid: () => null, talkNobody: () => false, talkHere: () => null, talkPoster: () => NOT_THERE, talkLabel: () => NOT_THERE,
  talkPlaces: () => NONE, talkQuiet: () => false, talkOffers: () => NONE, talkIn: () => NOT_THERE, talkStill: () => null, talkStanding: () => null,
  refreshTalk: nothing, addTalkVideo: async () => undefined, useTalkFile: nothing, setTalkFile: nothing, hearTalk: async () => undefined, hearAgain: async () => undefined, turnTalkSoundOn: nothing,
  stopHearing: nothing, setGets: nothing, setTalkWords: nothing, setTalkBig: nothing, setTalkPictures: nothing, setTalkDesign: nothing,
  setTalkLook: nothing, openTalkRow: nothing, goToTalkLine: nothing, buildTalk: async () => undefined, remakeTalk: async () => undefined,
  cancelTalk: nothing, clearTalk: nothing
}
