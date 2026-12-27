/**
 * A person or a thing cut out of a picture and printed: its record in the
 * project, and what is known of a cut-out. Types only for now; the subject
 * finder that makes the cut is the AI helper's (`vision.salient`).
 */

/** A part of a picture, in shares of its width and height. */
export interface PictureBox {
  x: number
  y: number
  width: number
  height: number
}

/** How a printed picture looks. A later look is another `kind`. */
export interface PrintLook {
  kind: 'dots'
  /** The dot's step, as a share of the canvas's shorter side. */
  dot: number
  /** '#rrggbb': the dots. */
  ink: string
  /** '#rrggbb': what is between them. */
  paper: string
  /** '#rrggbb': fills the part that was cut away. Absent: it is clear. */
  ground?: string
}

/** A run of a film's own frames, as they stand on the timeline. */
export interface FilmRun {
  /** Where it begins in the file, in seconds. */
  at: number
  /** How many frames of the timeline it is. Past the film's end its last picture stays. */
  frames: number
  /** Absent: 1. */
  speed?: number
  /** The speed it ends at, when that is another (`Clip.ramp`). */
  to?: number
}

/** So much of a film one print may be, wherever a record of one is read or written. */
export const FILM_MOST = { seconds: 30, runs: 120 } as const

/** Some frames of one film, one after the other: a stretch of it, or what is left of one where it was cut. */
export interface FilmStretch {
  /** The timeline's. */
  fps: number
  runs: FilmRun[]
}

/**
 * What a printed picture was made from, so it can be made again: when a dot or
 * a colour changes, and when a project opens on a computer that has not got it.
 */
export interface Cutout {
  /** The asset it was printed from. It counts as used while this print is. */
  of: string
  /** The frames of it, when it is a film: then the print is a film too, with its matte beside it (`MediaAsset.matte`) unless it is whole. */
  film?: FilmStretch
  /** `subject`: cut by the finder's matte. `clear`: by the picture's own clear parts. `whole`: not cut. */
  cut: 'subject' | 'clear' | 'whole'
  /** The part of that picture which was printed. */
  box: PictureBox
  look: PrintLook
}

/** One head in a cut-out, in shares of the picture. */
export interface CutHead {
  /** Its middle, across. */
  x: number
  top: number
  /** Where the neck begins, or the widest part's own half again when there is none to see. */
  foot: number
  width: number
}

/**
 * What a poster has to know of a picture before it can place it: everything in
 * shares of the picture, so a still and a video's stretch answer alike.
 */
export interface CutFacts {
  /** The picture's own size, upright, in pixels. */
  width: number
  height: number
  /** False: nothing clear was found, or nearly all of it, and the picture is used whole. */
  found: boolean
  /** The subject's box; the whole picture when nothing was found. */
  box: PictureBox
  /** Which of the picture's own edges cut the subject. A straight cut must never stand free in the frame. */
  edges: { top: boolean; foot: boolean; left: boolean; right: boolean }
  /** The stretch of the top edge that cuts the subject, from and to; absent when it does not. */
  topSpan?: [number, number]
  /** The heads in the top band, left to right. Empty for a thing. */
  heads: CutHead[]
}
