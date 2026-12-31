import type { Clip, Frames, MediaAsset, Project } from '../timeline'
import { assetById, clipEnd, projectDuration } from '../timeline'
import { drawsItself, type SelfDrawnField } from '../edit/recipes'
import { extOf } from '../media'
import { transitionById } from '../transitions/registry'
import { clipsHeard } from './audibility'
import { encoderInfo } from './encode'
import type { FrameRange } from './exportShape'
import { clipBox, clipsForRange, encodeSpecFor, endOf, holdsLast, leftOut, parallaxBakeFor, planesFor, type RenderRequest } from './plan'

/*
 * When an export is made in parts, and where each part ends.
 *
 * ffmpeg opens every clip of an edit at the start and holds pictures of all of
 * them to the end: a reel of sixty pieces of 4K asks for 19 GB before its
 * first frame is written. A marked range opens only the clips it shows, so an
 * edit past what the computer has is made as a row of ranges, one after the
 * other, and joined without another encode (main/render/exportParts.ts). It
 * takes no more work than one go: 65.4 s of the processor against 65.6 for
 * forty small pieces.
 *
 * Pure. What the computer is, and what a film's pixels are made of, is asked
 * by main and handed in.
 */

export interface Computer {
  /** All the memory it has, in bytes: not what is free, which changes while an export runs. */
  memory: number
  cores: number
  platform: string
}

/** Bytes of one picture's pixel as ffmpeg holds it, by asset id, for the films main asked (`pixelBytes`). */
export type FilmPixels = Readonly<Record<string, number>>

/** A film of eight bits a colour, as nearly all are. */
const PLAIN_FILM = 1.5
/** The most a camera's film takes: ten bits a colour, which a phone's HDR film is. */
export const DEEP_FILM = 3

/**
 * Bytes a pixel in one of ffmpeg's formats, by its name: `yuv420p` 1.5,
 * `yuv420p10le` 3, `yuva444p12le` 8. A name it does not know is read as the
 * ordinary film's.
 */
export function pixelBytes(format: string | undefined): number {
  const m = /^(?:yuv(a?)j?|p0)(4\d\d|\d\d)/.exec(format ?? '')
  if (!m) return PLAIN_FILM
  const colours = m[2] === '422' ? 2 : m[2] === '444' ? 3 : m[2] === '440' ? 2 : PLAIN_FILM
  const deep = /^p01\d|p(?:9|1\d)(?:le|be)?$/.test(format!)
  return (colours + (m[1] ? 1 : 0)) * (deep ? 2 : 1)
}

/** The threads ffmpeg takes for a file: one for each core and one more, sixteen at most. */
const threadsOf = (cores: number): number => (cores > 1 ? Math.min(16, cores + 1) : 1)

/**
 * How many pictures a film's decoder holds: two for each of its threads, and
 * a few it reads the next ones from. Measured with 4, 9, 13 and 16 threads, a
 * film of 1080x1920 held 11, 22, 29 and 37 pictures and one of 4K 13, 23, 31
 * and 37.
 */
const filmHeld = (cores: number): number => 2 * threadsOf(cores) + 5

/** Kinds of picture that ffmpeg decodes one at a time. A JPEG of 12 million pixels holds 50 MB, the same picture as a PNG a thousand. */
const ONE_AT_A_TIME: ReadonlySet<string> = new Set(['jpg', 'jpeg', 'gif', 'bmp'])

/**
 * Any other picture is read again and again by all the threads at once: each
 * holds it unpacked, four bytes a pixel, and the file itself stands ready
 * fourteen times more. With 4, 9, 13 and 16 threads a PNG of 1080x1920 that is
 * a plain card held 32, 84, 113 and 135 MB, and one that is a photograph of
 * 6 MB held 125, 221, 264 and 321.
 */
const stillHeld = (cores: number, pixels: number, size: number, most: number): number =>
  4 * pixels * Math.min(threadsOf(cores), most) + size * Math.min(threadsOf(cores) + 14, most)

/** Bytes a pixel of a PNG on the disk, where the project does not know its size: 3dit drew it. A photograph in it does not pack, and words do. */
const PACKED = { photo: 1.5, flat: 0.1 } as const
/** What 3dit draws in a few plain colours. In a card ring, a clipping or a moment there may be photographs. */
const FLAT_KINDS: readonly SelfDrawnField[] = ['text', 'solid', 'title']

/** Pixels of a film read again in a ms of the processor: a frame of 4K is 46 ms and one of 1080p 16, with its place in the picture. */
const FILM_PIXELS_A_MS = 1.8e5

/** What one file of an export takes: memory in bytes, a frame of it made again in ms of the processor, and its name's length. */
interface Taken {
  bytes: number
  again: number
  path: string
}

/** The pictures a clip is drawn from, each an input of ffmpeg's. */
function filesOf(project: Project, clip: Clip, asset: MediaAsset, cores: number, film: number): Taken[] {
  const held = filmHeld(cores)
  const still = (path: string, width: number, height: number, size = 0, most = Infinity): Taken => {
    const pixels = width * height
    const alone = ONE_AT_A_TIME.has(extOf(path))
    return { path, bytes: alone ? pixels * 1.5 * 3 : stillHeld(cores, pixels, size > 0 ? size : pixels * PACKED.photo, most), again: (pixels / 1e6) * (alone ? 4 : 30) }
  }
  const bake = parallaxBakeFor(project, clip)
  if (bake) return planesFor(clip, bake).map((layer) => still(layer.file, bake.width, bake.height))
  const width = asset.frames?.box?.width ?? asset.width ?? 1920
  const height = asset.frames?.box?.height ?? asset.height ?? 1080
  const files: Taken[] = []
  // A picture 3dit drew for this export keeps the record of what it was drawn from: that size is another file's.
  const flat = FLAT_KINDS.some((kind) => clip[kind])
  const size = flat ? width * height * PACKED.flat : drawsItself(clip) ? 0 : asset.size
  if (asset.frames) files.push({ ...still(asset.frames.pattern, width, height, size, asset.frames.count), again: 0 })
  else if (asset.kind === 'image') files.push(still(asset.path, width, height, size))
  else files.push({ path: asset.path, bytes: width * height * film * held, again: (width * height) / FILM_PIXELS_A_MS })
  if (asset.matte) files.push({ path: asset.matte, bytes: width * height * PLAIN_FILM * held, again: (width * height) / FILM_PIXELS_A_MS })
  // A wipe's own picture, from one of the packs: its size is not known here.
  if (clip.transitionIn && !transitionById(clip.transitionIn.id)) files.push(still(' '.repeat(120), 1920, 1080))
  return files
}

/** One drawn clip, as the parts are reckoned: what it takes while it is open, and what it costs to begin inside it. */
interface Piece {
  clip: Clip
  bytes: number
  files: number
  /** Characters on the command line. */
  line: number
  /** Milliseconds of the processor for one of its frames, and to make those before `from` once more. */
  again: number
  before: (from: Frames) => number
}

/** Characters an input takes beside its file's name: the seek, the length, `-i`, quotes and spaces. A GIF's reader is named too (plan.ts `stillInputArgs`). */
const lineOf = (path: string): number => path.length + (extOf(path) === 'gif' ? 80 : 50)

/** What the run itself holds, and the encoder for each pixel of the frame: measured at 720p, 1080p and 4K, and at 1080x1920 it comes to 620 MB for H.264. */
const RUN_BYTES = 40e6
const ENCODER_BYTES = { software: 290, prores: 55, hardware: 60 } as const

/** What runs beside any clip. */
function baseBytes(request: RenderRequest, pixels: number): number {
  const info = encoderInfo(encodeSpecFor(request).encoder)
  return RUN_BYTES + pixels * ENCODER_BYTES[info.hardware ? 'hardware' : info.family === 'prores' ? 'prores' : 'software']
}

interface Reckoned {
  range: FrameRange
  base: number
  pieces: Piece[]
  /** The files opened for their sound, which stand on the line of an export in one go beside the pictures'. A part has none. */
  sounds: { files: number; line: number }
}

function reckon(request: RenderRequest, computer: Computer, films: FilmPixels | number): Reckoned {
  const { project } = request
  const { width, height } = request.canvas ?? project.settings
  const fps = project.settings.fps
  const whole = projectDuration(project)
  // As the plan reads the marks.
  const range = request.range && request.range.end > request.range.start
    ? { start: Math.max(0, Math.round(request.range.start)), end: Math.min(whole, Math.round(request.range.end)) }
    : { start: 0, end: whole }
  const drawn = new Set(project.tracks.filter((t) => t.kind === 'video' && !t.hidden).map((t) => t.id))
  const heard = new Set(project.tracks.filter((t) => t.kind === 'audio').map((t) => t.id))
  const pieces: Piece[] = []
  const sounds = { files: 0, line: 0 }
  const clips = clipsForRange(project.clips, range)
  const ownSound = new Set(clipsHeard({ ...project, clips }).filter((clip) => drawn.has(clip.trackId)).map((clip) => clip.id))
  for (const clip of clips) {
    const asset = assetById(project, clip.assetId)
    // A film's own sound is a file more: it is opened by itself (plan.ts `filmSounds`).
    if (asset && (heard.has(clip.trackId) || ownSound.has(clip.id))) {
      sounds.files++
      sounds.line += lineOf(asset.path)
    }
    if (!asset || !drawn.has(clip.trackId)) continue
    const files = filesOf(project, clip, asset, computer.cores, typeof films === 'number' ? films : (films[asset.id] ?? PLAIN_FILM))
    const box = clipBox(clip, { width, height })
    // Three finished pictures wait in front of the overlay, and some room for the file: 30 MB at 1080x1920, 78 at 4K, for a film too small to count.
    const shown = 8e6 + 3 * 2.5 * box.width * box.height
    /*
     * A last picture that is held is held to the end of the export, in three
     * places. Before the films are asked any clip's may be.
     */
    const holds = asset.kind === 'video' && (typeof films === 'number' || (request.filmEnds !== undefined && holdsLast(clip, asset, fps, endOf(asset, request.filmEnds))))
    const again = files.reduce((sum, file) => sum + file.again, 0) + (box.width * box.height) / 1e6
    pieces.push({
      clip,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0) + shown + (holds ? 3 * 2.5 * box.width * box.height : 0),
      files: files.length,
      line: files.reduce((sum, file) => sum + lineOf(file.path), 0),
      again,
      before: (from) => (from <= clip.start ? 0 : (from - clip.start - leftOut(clip, asset, from, fps)) * again)
    })
  }
  return { range, base: baseBytes(request, width * height), pieces, sounds }
}

/** The memory an export asks for in one go, in bytes, reckoned. `films`: what main learned of them, or one number for all. */
export function exportBytes(request: RenderRequest, computer: Computer, films: FilmPixels | number = {}): number {
  const { base, pieces } = reckon(request, computer, films)
  return base + total(pieces, 'bytes')
}

/**
 * How much of the computer's memory an export may take in one go, and how much
 * one part of it aims for. A third leaves the rest of the computer, and this
 * app's own window, their room: 52 pieces of 1080x1920 on a computer of 16 GB,
 * or 16 of 4K. Past it a part takes a fifth, which is 28 or 9: smaller costs
 * nothing much, and is what was measured (1.6 to 2.5 GB, every frame right).
 *
 * The encoder of a 4K film alone is a third of 8 GB, and parts do not make it
 * smaller: what the clips take is asked for by itself too.
 */
const IN_ONE_GO = { all: 1 / 3, clips: 1 / 6 }
const IN_A_PART = { all: 1 / 5, clips: 1 / 10 }

/**
 * Windows ends a command line at 32,767 characters, and every clip's file
 * stands on it. The rest is for the program's own path, the encoder's
 * arguments and what the reckoning is out by.
 */
const LONGEST_LINE = 30_000
/** A Mac gives a program 256 open files unless somebody asks for more: ffmpeg opened 253 and failed at 260. */
const MOST_FILES = 200

/** A film read again and again by its parts for so much of the export's own work is worth larger parts: a talk of ten minutes that zooms was read ten times on a computer of 8 GB. */
const READ_AGAIN = 0.25

/** What a part costs before its first frame, in ms of the processor: ffmpeg starts, opens its files, and an encoder's threads fill. */
const PART_COST = 1500

const total = (pieces: readonly Piece[], of: 'bytes' | 'files' | 'line'): number => pieces.reduce((sum, piece) => sum + piece[of], 0)

/** Whether an export asks for more than is taken in one go: of the memory, or of what ffmpeg can be told and can open. */
function tooMuch({ base, pieces, sounds }: Reckoned, computer: Computer): { memory: boolean; inputs: boolean } {
  const clips = total(pieces, 'bytes')
  return {
    memory: base + clips > computer.memory * IN_ONE_GO.all && clips > computer.memory * IN_ONE_GO.clips,
    inputs: total(pieces, 'files') + sounds.files > MOST_FILES || (computer.platform === 'win32' && total(pieces, 'line') + sounds.line > LONGEST_LINE)
  }
}

/** Whether an export could need parts, were every film in it as deep as they come and the last picture of each clip held: only then are the films asked. */
export function mayNeedParts(request: RenderRequest, computer: Computer): boolean {
  const { memory, inputs } = tooMuch(reckon(request, computer, DEEP_FILM), computer)
  return memory || inputs
}

/** One way to make it in parts: what the largest takes, and what is made more than once, in ms of the processor. */
interface Row {
  parts: FrameRange[]
  largest: number
  again: number
}

/**
 * The parts an export is made in, back to back over all of it, or null when it
 * is made in one go: it fits, or parts would not make it smaller (forty
 * pictures that are all up at once are forty in every part).
 *
 * A part ends only where a clip begins or ends, since between two such places
 * nothing is gained. Of all the ways through, the one that costs least: a part
 * has its own price, and one that begins inside a clip pays for that clip's
 * frames once more, so a plain cut is taken wherever there is one near and a
 * dissolve or a poster is left whole. Where a part does begin inside one it is
 * still right, frame for frame (tests/integration/partBorders.int.test.ts);
 * it is only dearer. Where that would cost much, a part takes as much of the
 * memory as one go may, and there are fewer of them.
 *
 * Every part shows something: ffmpeg is not asked for a stretch with no clip
 * in it, which the plan refuses.
 */
export function exportParts(request: RenderRequest, computer: Computer, films: FilmPixels = {}): FrameRange[] | null {
  const all = reckon(request, computer, films)
  const wanted = tooMuch(all, computer)
  if (!wanted.memory && !wanted.inputs) return null
  const { range, base, pieces } = all
  const roomOf = (share: { all: number; clips: number }): number => Math.max(computer.memory * share.all - base, computer.memory * share.clips)
  const longest = computer.platform === 'win32' ? LONGEST_LINE : Infinity

  const edges = [...new Set([range.start, range.end, ...pieces.flatMap(({ clip }) => [clip.start, clipEnd(clip)])])]
    .filter((at) => at >= range.start && at <= range.end)
    .sort((a, b) => a - b)
  const byStart = [...pieces].sort((a, b) => a.clip.start - b.clip.start)
  // A shape is opened wherever the clip it cuts is, whenever it has its own time.
  const shapes = new Map(pieces.filter(({ clip }) => clip.matteOnly).map((piece) => [piece.clip.id, piece]))

  const cheapest = (room: number): Row | null => {
    /** The cheapest way to have made everything before each edge, and the edge its last part began at. */
    const best = edges.map(() => ({ cost: Infinity, from: -1, bytes: 0 }))
    best[0].cost = 0
    for (let i = 0; i < edges.length - 1; i++) {
      if (best[i].cost === Infinity) continue
      const from = edges[i]
      const sum = { bytes: 0, files: 0, line: 0 }
      const open = new Set<Piece>()
      const add = (piece: Piece): void => {
        if (open.has(piece)) return
        open.add(piece)
        sum.bytes += piece.bytes
        sum.files += piece.files
        sum.line += piece.line
        const shape = piece.clip.matte && shapes.get(piece.clip.matte.clipId)
        if (shape) add(shape)
      }
      let next = 0
      let cost = best[i].cost + PART_COST
      let shows = false
      for (let j = i + 1; j < edges.length; j++) {
        const before = shows ? sum.bytes : -1
        for (; next < byStart.length && byStart[next].clip.start < edges[j]; next++) {
          const piece = byStart[next]
          if (clipEnd(piece.clip) <= from) continue
          add(piece)
          cost += piece.before(from)
          if (!piece.clip.matteOnly) shows = true
        }
        // What is up at one moment is up in any part that shows it, so the first stretch is taken however much it asks for, and an empty one after it asks for nothing.
        if (before >= 0 && sum.bytes > before && (sum.bytes > room || sum.files > MOST_FILES || sum.line > longest)) break
        if (shows && cost < best[j].cost) best[j] = { cost, from: i, bytes: sum.bytes }
      }
    }

    const parts: FrameRange[] = []
    let largest = 0
    for (let j = edges.length - 1; j > 0; j = best[j].from) {
      if (best[j].from < 0) return null
      parts.unshift({ start: edges[best[j].from], end: edges[j] })
      largest = Math.max(largest, best[j].bytes)
    }
    return { parts, largest, again: best[edges.length - 1].cost - parts.length * PART_COST }
  }

  // Nothing won where one moment of the edit holds nearly all of it. One part is something too where the files are too many: the sound's are then opened by themselves.
  const wins = ({ parts, largest }: Row): boolean => wanted.inputs || (parts.length > 1 && base + largest < 0.8 * (base + total(pieces, 'bytes')))
  const small = cheapest(roomOf(IN_A_PART))
  if (!small || !wins(small)) return null
  const work = pieces.reduce((sum, { clip, again }) => sum + clip.duration * again, 0)
  const large = small.again > work * READ_AGAIN ? cheapest(roomOf(IN_ONE_GO)) : null
  return (large && large.again < small.again && wins(large) ? large : small).parts
}
