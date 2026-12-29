import type { Frames } from '../timeline'

/** How long a picture stays, chosen by the person; the song makes it longer or shorter. */
export type Pace = 'calm' | 'normal' | 'fast'

/** What a piece begins on. `even`: nothing is heard there, but a piece had to end. */
export type PieceOn = 'start' | 'biggest' | 'great' | 'hit' | 'bar' | 'beat' | 'attack' | 'even'

/** One picture of the reel. Frame 0 is the song clip's first frame. */
export interface SongPiece {
  from: Frames
  frames: Frames
  on: PieceOn
  /** How loud the song is under it, 0 to 1. */
  loud: number
}

export interface SongPlan {
  pieces: SongPiece[]
  /** Every frame a piece could begin on, for one that has to be cut in two. */
  places: Frames[]
  /** `hits`: the song has no steady beat, and the cuts fall on what comes in. */
  feel: 'beat' | 'hits'
}

export interface PlanPiecesOptions {
  fps: number
  /** How long the song clip is on the timeline. */
  frames: Frames
  pace: Pace
  /** The song clip's own speed. */
  speed: number
  /** The longest stretch any chosen video has without a cut of its own, in seconds: no piece is planned longer. */
  longest?: number
}
