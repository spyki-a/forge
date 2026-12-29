/**
 * "My words, my photos" (the Narration tile): lines the person typed, a poster
 * for each. A poster is ordinary clips; these are the few facts the project
 * keeps so a poster can be laid again. Imports nothing: timeline.ts reads it.
 */

/** A colour of the look, by what it is for. A layout names roles, never colours. */
export type PosterRole = 'paper' | 'accent' | 'ink' | 'light'

/** What a clip is in its poster. */
export type PosterPartName = 'ground' | 'shape' | 'picture' | 'over' | 'lead' | 'big' | 'tail'

/** The big words of a line, counted at its spaces as the text painter counts them. */
export interface BigWords {
  from: number
  count: 1 | 2 | 3
}

/**
 * A picture for a line: one of the project's, or one of the app's own props by
 * its name. `from` is a video's, and every video has it: where in the file the
 * poster begins to show it, in seconds. In a talk that is where the line is said.
 */
export type PosterPicture = { asset: string; from?: number } | { prop: string }
export const isFilm = (picture: PosterPicture): picture is { asset: string; from: number } => 'asset' in picture && picture.from !== undefined

/** What can be chosen for a line, by 3dit or by the person. */
export type PosterChoice = 'big' | 'pictures' | 'design' | 'seconds'

/**
 * One line's choices. They are made once, when the line first gets them, and
 * stay: a line put in above it, or one more photo, never changes this one.
 */
export interface PosterPick {
  id: string
  big?: BigWords
  /** Absent: not chosen yet. Empty: words only. */
  pictures?: PosterPicture[]
  /** A row of the table (posters/layouts.ts) and, after a dot, one of its colourings. */
  design?: string
  /** How long it stays. Absent: by the length of the line, the song or the voice. */
  seconds?: number
  /** What the person chose, the last of it last. The rest is 3dit's suggestion, and only that may be replaced by itself. */
  own?: PosterChoice[]
  /** What its poster was last laid from (`Clip.poster.of`). A line that has it and no clips had them deleted by hand. */
  built?: string
  /** Where the last Build put its poster when a song or a voice set the time, in seconds of the timeline: by it the next one knows what a hand moved since. Of one whose end a hand gave it, `to` is where the song would have ended it. Absent: it stands by its length. */
  at?: { by: 'song' | 'voice'; from: number; to: number }
}

/** What a line of a talk gets: a poster, a label over the live video, or nothing. */
export type Gets = 'poster' | 'label' | 'nothing'

/** Where a line of a talk is said: the file, and from when to when in it, in milliseconds. By it the line is found again after a cut, a move, another speed or a second reading of the file: never by its words. */
export interface Said {
  asset: string
  from: number
  to: number
}

/** One line of the person's video (`Project.talk`). */
export interface TalkPick extends PosterPick {
  said: Said
  /** Absent: not chosen yet. */
  gets?: Gets
  /** The person chose that: no other choice of 3dit's replaces it. */
  getsOwn?: true
  /** It gets nothing for its words alone, which were not heard clearly: once they are sure 3dit gives it what it would have had. */
  held?: true
  /** The words as the person put them right. Absent: as they were heard. */
  words?: string
  /** The heads that were seen while it is said, each as the room it moves in, in shares of the upright picture: the captions of the talk stand under them (captions/chin.ts). Absent: nobody has looked. */
  heads?: { x: number; y: number; width: number; height: number }[]
  /** The person has looked at its words: none of them is doubted any more. */
  sure?: true
}

/** "My video": the lines of a talk on the timeline, with a poster or a label on some. A list of its own beside `PosterList`, whose lines were typed. */
export interface TalkList {
  /** The lines that are said, in their order, and behind them those that are not at the moment: an end pulled in and out again brings a line back with what was chosen for it. */
  lines: TalkPick[]
  /** The videos somebody talks in, by their assets, once a person has ticked or unticked one. Absent: every one on the talk's track. */
  of?: string[]
  /** Where the press that cuts the long pauses cut these files. The transcriber lets a word last into a silence or begin in one: only where that silence was taken out here is such a word said still (captions/quiet.ts `inPause`). */
  pauses?: Said[]
  look: PosterLook
}

/** The look all the posters share. */
export interface PosterLook {
  id: 'dots'
  /** '#rrggbb' each; the light one is made from `paper` when it is absent. */
  paper: string
  accent: string
  ink: string
  light?: string
  /** The dot's step, as a share of the canvas's shorter side. */
  dot: number
  /** The big word in tall capitals, or in letters as typed. What is stored is always what was typed. */
  letters: 'capitals' | 'typed'
}

export interface PosterList {
  /** Exactly what was typed; one line is one poster. */
  words: string
  lines: PosterPick[]
  look: PosterLook
  /** The photos that were added in the tile, by their assets, in the order dropped: they are dealt first, and the project's others not at all (`photosToDeal`). */
  photos?: string[]
  /** What sets the times. Absent: the voice, else the song, else the length of each line. */
  timing?: 'song' | 'voice' | 'length'
  /** The files the person has said are songs, by their assets: only such a one is ended with the last poster. */
  songs?: string[]
  /** A song that is over before the posters are is not played again. */
  songOnce?: true
}

/** The mark on each clip a poster is made of. */
export interface PosterPart {
  /** The line's id. */
  line: string
  part: PosterPartName
  design: string
  /** The line's inputs as one string: words, big words, pictures, design, seconds, the video's shape. The same string: the poster is kept. */
  of: string
  /** Its colour's role, so a change of the look finds it. */
  role?: PosterRole
  /** The role of the line round its letters. */
  edge?: PosterRole
  /** Of the talk's list, not of the typed one: each Build and each Clear takes only its own. */
  talk?: true
  /** Seconds after its poster's cut where it was put, when it comes later than the rest: one that is somewhere else was moved by hand. */
  later?: number
}
