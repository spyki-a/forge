import type { FilmStretch } from '@shared/cutout'
import type { WholeBecause } from '@shared/cutoutCalls'
import type { PosterFiles } from '@shared/posters/lay'
import type { KnownPicture, PrintWant } from '@shared/posters/place'
import type { PosterPicture } from '@shared/posters/types'
import type { Project } from '@shared/timeline'

/** A picture a line shows. `film`: the frames of a video that are looked at. */
export interface Shown {
  picture: PosterPicture
  film?: FilmStretch
}

/**
 * What is known of the pictures of posters, their small prints and their large
 * ones: one for the app, so what was found for one page of Narration is there
 * for the other. A value handed out is the same object while nothing changed.
 */
export interface PosterPictures {
  /** Null: not known yet. `filling`: a photo whose disk is not here now is not one that has left. */
  known(project: Project, shown: Shown, filling?: boolean): KnownPicture | null | 'gone'
  /** Null: not there. Undefined: the app's pictures are not listed yet. */
  path(project: Project, picture: PosterPicture): string | null | undefined
  /** The small picture of a video's stretch, all of its frame; null until it is found. */
  still(project: Project, shown: Shown): string | null
  /** Why it is printed whole, or null. */
  whole(project: Project, picture: Shown): WholeBecause | null
  /**
   * Looks for what is not known yet: the app's own pictures at once, photos one
   * at a time, then videos one at a time. `about` is who asks: its newer call
   * takes the place of its older one. Resolves when all of it is known, or on
   * the signal.
   */
  find(project: Project, wanted: readonly Shown[], about: 'words' | 'talk', said: (at: number, of: number, film: boolean) => void, signal: AbortSignal): Promise<void>
  /** Those that lacked a finder, or failed, are not known any more. True when there were some. */
  forget(because: readonly WholeBecause[]): boolean
  /** The small print of a row or a card, or null while there is none. A video's is a still one. */
  face(want: PrintWant): string | null
  /** Makes those that are not there, four at a time, and waits while a Build prints. */
  faces(project: Project, wants: readonly PrintWant[]): void
  /** The large prints of a Build, each once; null when it was stopped. Rejects when one could not be made. */
  print(project: Project, wants: readonly PrintWant[], said: (line: string, at: number, of: number) => void, signal: AbortSignal): Promise<PosterFiles | null>
  /** Called after each thing that was found out or printed small. Hands back the way out. */
  onNews(run: () => void): () => void
}
