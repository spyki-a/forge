import { randomUUID } from 'node:crypto'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Cutout } from '@shared/cutout'
import { SMALL, calm, dotsGraph, joinRuns, openRun, screenOf, toneOfFilm } from '@shared/render/dotsFilm'
import { CancelledError, runFfmpeg } from '../ffmpeg/run'
import { renameWithRetry } from '../net/fetchFile'

/**
 * A stretch of a film printed in the still's dots (dotsPrint.ts), in two
 * steps: its frames small, which is what the finder and the tone read, and the
 * print itself, one ffmpeg from the film to two files.
 */
export interface FilmStretch {
  path: string
  /** Upright, in pixels. */
  width: number
  height: number
  film: NonNullable<Cutout['film']>
}
export const countOf = ({ film }: FilmStretch): number => film.runs.reduce((sum, run) => sum + run.frames, 0)

/** The stream as every print writes it: a key frame twice a second for the window, which seeks, and the colours a card's picture gets (BT.601). Said in the file, or a player takes a large film for BT.709 and the paper is not the card's. */
const WRITTEN = [
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-bf', '0', '-g', '15', '-pix_fmt', 'yuv420p', '-threads', '4',
  '-color_primaries', 'bt709', '-color_trc', 'iec61966-2-1', '-colorspace', 'smpte170m', '-color_range', 'tv', '-an', '-f', 'mp4'
]

async function ffmpeg(args: string[], seconds: number, made: string[], signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new CancelledError()
  const run = runFfmpeg({ args, durationMs: seconds * 1000, outputPath: made[0], onProgress: () => undefined })
  signal.addEventListener('abort', run.cancel, { once: true })
  try {
    await run.promise
  } catch (err) {
    // It takes back the first of them itself.
    await Promise.all(made.map((path) => rm(path, { force: true }).catch(() => undefined)))
    throw err
  } finally {
    signal.removeEventListener('abort', run.cancel)
  }
}

/** The stretch's frames, SMALL by SMALL whatever its shape: `rgb` for the finder, three bytes a pixel, and `light`, one. */
export function smallFrames(stretch: FilmStretch, to: { rgb: string; light: string }, signal: AbortSignal): Promise<void> {
  const { film } = stretch
  const opened = film.runs.map((run) => openRun(run, stretch.path, film.fps))
  const graph = `${joinRuns(opened.map((o) => o.picture), `scale=${SMALL}:${SMALL}:flags=area,setsar=1`, film.fps, ',split[a][b]')};[a]format=rgb24[rgb];[b]format=gray[light]`
  return ffmpeg([...opened.flatMap((o) => o.input), '-filter_complex', graph, '-map', '[rgb]', '-f', 'rawvideo', to.rgb, '-map', '[light]', '-f', 'rawvideo', to.light], countOf(stretch) / film.fps, [to.rgb, to.light], signal)
}

/** The picture at one moment of a film, as a file `width` by `height`. Opened as the runs are, so that it is the frame they have there. */
export function pictureOf(stretch: FilmStretch, at: number, size: { width: number; height: number }, to: string, signal: AbortSignal): Promise<void> {
  const { input, picture } = openRun({ at, frames: 1 }, stretch.path, stretch.film.fps)
  return ffmpeg([...input, '-filter_complex', `[0:v]${picture},scale=${size.width}:${size.height}:flags=area,setsar=1,format=rgb24[out]`, '-map', '[out]', '-frames:v', '1', '-c:v', 'png', '-f', 'image2', to], 1, [to], signal)
}

/** A file of SMALL by SMALL planes, one a frame. */
export async function planesOf(path: string): Promise<Uint8Array[]> {
  const all = await readFile(path)
  const size = SMALL * SMALL
  return Array.from({ length: Math.floor(all.length / size) }, (_, i) => new Uint8Array(all.buffer, all.byteOffset + i * size, size))
}

export interface FilmPrint extends Pick<Cutout, 'box' | 'look'> {
  /** `smallFrames`' light, and the finder's masks; null: the picture is printed whole. */
  light: string
  person: string | null
  width: number
  height: number
  cell: number
}

/** Whether a print has a second file, which says what of it is seen: cut out, with nothing printed in the place of what was cut away. */
export const hasMatte = ({ person, look }: Pick<FilmPrint, 'person' | 'look'>): boolean => person !== null && look.ground === undefined

/** The print at `to.colour`, and at `to.matte` what of it is seen when it is cut out (`hasMatte`): both whole or neither. What it writes meanwhile stands in the folder `to.work`, on the same disk. */
export async function printFilm(stretch: FilmStretch, print: FilmPrint, to: { colour: string; matte: string; work: string }, signal: AbortSignal): Promise<void> {
  const { film } = stretch
  const { box, look, width, height, cell, light, person } = print
  const [lights, masks] = [await planesOf(light), person === null ? null : await planesOf(person)]
  const tone = toneOfFilm(lights.map((l, i) => ({ light: l, shape: masks?.[i] ?? null })), box, width, height, masks !== null)
  if (width % 2 || height % 2) throw new Error('A film is printed at an even size')
  // Names of its own: a print that was stopped tidies up after the next one has begun.
  const own = randomUUID()
  const screen = join(to.work, `${own}.screen`)
  const matte = hasMatte(print)
  const parts = [join(to.work, `${own}.part`), ...(matte ? [join(to.work, `${own}.matte.part`)] : [])]
  const count = String(countOf(stretch))
  const opened = film.runs.map((run) => openRun(run, stretch.path, film.fps))
  const raw = (size: string, path: string): string[] => ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', size, '-r', String(film.fps), '-i', path]
  const pixels = { w: Math.max(2, Math.round(box.width * stretch.width)), h: Math.max(2, Math.round(box.height * stretch.height)), x: Math.round(box.x * stretch.width), y: Math.round(box.y * stretch.height) }
  const small = (v: number): string => (v * SMALL).toFixed(3)
  const graph = [
    joinRuns(opened.map((o) => o.picture), `crop=${pixels.w}:${pixels.h}:${pixels.x}:${pixels.y}:exact=1,scale=${width}:${height}:flags=bicubic,setsar=1,format=gray,${calm(film.fps)}`, film.fps, '[film]'),
    `[${opened.length}:v]loop=loop=-1:size=1:start=0,setpts=N/(${film.fps}*TB)[screen]`,
    ...(masks ? [`[${opened.length + 1}:v]crop=w=${small(box.width)}:h=${small(box.height)}:x=${small(box.x)}:y=${small(box.y)}[person]`] : []),
    dotsGraph({ film: '[film]', person: masks ? '[person]' : null, screen: '[screen]', width, height, cell, look, tone })
  ].join(';')
  try {
    await writeFile(screen, screenOf(width, height, cell))
    await ffmpeg([
      ...opened.flatMap((o) => o.input), ...raw(`${width}x${height}`, screen), ...(person === null ? [] : raw(`${SMALL}x${SMALL}`, person)),
      '-filter_complex', graph, '-map', '[colour]', '-frames:v', count, ...WRITTEN, parts[0], ...(matte ? ['-map', '[matte]', '-frames:v', count, ...WRITTEN, parts[1]] : [])
    ], countOf(stretch) / film.fps, parts, signal)
    // The colours last: a print that is there has its matte.
    if (matte) await renameWithRetry(parts[1], to.matte)
    await renameWithRetry(parts[0], to.colour)
  } finally {
    await rm(screen, { force: true }).catch(() => undefined)
  }
}
