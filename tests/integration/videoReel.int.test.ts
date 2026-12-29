import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { planPieces } from '@shared/automation/beatCuts'
import { videoReelClips } from '@shared/automation/reel'
import { reelItems } from '@shared/automation/reelItems'
import { fillPieces, longestPiece } from '@shared/automation/reelMoments'
import { buildRenderPlan } from '@shared/render/plan'
import { anchorTransition, emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { madeSong } from '../madeReels'
import { FFMPEG, outputDir, run, saveFrame } from './output'

/*
 * A small reel of videos and photos, exported for real and read back frame by
 * frame: every piece shows the frame of its file that was chosen, every cut is
 * on its frame, nothing at the sides is black, and only the song is heard.
 *
 * Every film is one flat colour a frame, and the colour is the frame's number:
 * its light and its blue, sixteen steps each. Its red is the file. So a crop
 * from any part of the picture says which frame of which file it is.
 */

const FPS = 30
const SECONDS = 14
const FILMS = [
  { id: 'wide30', fps: '30', seconds: 8, size: [160, 90], cuts: [2000, 4100, 6000] },
  { id: 'tall24', fps: '24', seconds: 8, size: [90, 160], cuts: [] },
  { id: 'wide25', fps: '25', seconds: 8, size: [160, 90], cuts: [] },
  { id: 'wide50', fps: '50', seconds: 5, size: [192, 80], cuts: [] },
  { id: 'wide2997', fps: '30000/1001', seconds: 8, size: [160, 90], cuts: [] }
] as const
const red = (file: number): number => 60 + 28 * file
const LIGHT = { from: 48, step: 12 }
const BLUE = { from: 40, step: 11 }

let dir = ''
const ffmpeg = (args: string[]): Promise<unknown> => run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 64 * 1024 * 1024 })

const asset = (id: string, kind: MediaAsset['kind'], path: string, seconds: number, fps: number | null, [width, height]: readonly [number, number] | [null, null]): MediaAsset => ({
  id, path, name: id, kind, durationFrames: Math.round(seconds * FPS), width, height, fps, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 10
})

let assets: MediaAsset[] = []

beforeAll(async () => {
  dir = await outputDir('video-reel')
  const films: MediaAsset[] = []
  for (const [i, film] of FILMS.entries()) {
    const path = join(dir, `${film.id}.mp4`)
    const numbered = `geq=lum='${LIGHT.from}+${LIGHT.step}*mod(N,16)':cb='${BLUE.from}+${BLUE.step}*mod(floor(N/16),16)':cr=${red(i)}`
    await ffmpeg([
      '-f', 'lavfi', '-i', `color=c=gray:size=${film.size.join('x')}:rate=${film.fps}:duration=${film.seconds},format=yuv420p,${numbered}`,
      '-f', 'lavfi', '-i', `sine=frequency=3000:sample_rate=48000:duration=${film.seconds}`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '8', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path
    ])
    const [over, under = '1'] = film.fps.split('/')
    films.push(asset(film.id, 'video', path, film.seconds, Number(over) / Number(under), film.size))
  }
  const photos: MediaAsset[] = []
  for (const [id, size, color] of [['photo-a', [160, 90], '#c8c820'], ['photo-b', [90, 160], '#20c8c8']] as const) {
    const path = join(dir, `${id}.png`)
    await ffmpeg(['-f', 'lavfi', '-i', `color=c=${color}:size=${size.join('x')}`, '-frames:v', '1', path])
    photos.push(asset(id, 'image', path, 5, null, size))
  }
  const song = join(dir, 'song.wav')
  await ffmpeg(['-f', 'lavfi', '-i', `sine=frequency=300:sample_rate=48000:duration=${SECONDS}`, song])
  assets = [films[0], photos[0], photos[1], ...films.slice(1), asset('song', 'audio', song, SECONDS, null, [null, null])]
}, 300_000)

afterAll(async () => {
  for (const file of [...FILMS.map((f) => `${f.id}.mp4`), 'song.wav', 'photo-a.png', 'photo-b.png', 'tall.mp4', 'wide.mp4', 'whole.mp4']) await rm(join(dir, file), { force: true })
})

/** The reel as Build lays it, over a song that has hits. */
function reelIn(width: number, height: number, whole = false): { project: Project; pieces: Clip[] } {
  const base: Project = { ...emptyProject(), settings: { ...emptyProject().settings, width, height, fps: FPS }, assets }
  const files = assets.filter((a) => a.kind !== 'audio')
  const known = Object.fromEntries(FILMS.map((film) => [`10:${files.find((f) => f.id === film.id)!.path}`, { cuts: [...film.cuts], ends: film.seconds * 1000 }]))
  const items = reelItems(files, known, FPS)
  const o = { fps: FPS, pace: 'fast' as const }
  const plan = planPieces(madeSong({ seconds: SECONDS, bpm: 120, seed: 4 }), { ...o, frames: SECONDS * FPS, speed: 1, longest: longestPiece(items, o) })
  const { moments } = fillPieces(items, plan, o)
  const { clips, tiers } = videoReelClips(base, moments, 'v1', { offset: 0, whole, motionAmount: 0.14, transitionRate: 1 })
  const song: Clip = { ...clips[0], id: 'song', assetId: 'song', trackId: 'a1', start: 0, duration: SECONDS * FPS, inPoint: 0, muted: undefined, crop: undefined, motion: undefined, generatedBy: undefined }
  const laid: Project = { ...base, clips: [...clips, song] }
  const project = tiers.reduce((p, tier, i) => (tier === null ? p : anchorTransition(p, clips[i].id, 'dissolve', 6)), laid)
  return { project, pieces: project.clips.filter((c) => c.trackId === 'v1') }
}

interface Look {
  light: number
  blue: number
  red: number
}

/** The export's frames, each at its middle and at eight places along its sides. */
async function framesOf(path: string, width: number, height: number): Promise<Look[][]> {
  const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', path, '-map', '0:v:0', '-vsync', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', 'pipe:1'], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 })
  const buf = stdout as unknown as Buffer
  const whole = (width * height * 3) / 2
  const [right, foot] = [width - 1, height - 1]
  const places = [[width >> 1, height >> 1], [0, 0], [right, 0], [0, foot], [right, foot], [width >> 1, 0], [width >> 1, foot], [0, height >> 1], [right, height >> 1]]
  return Array.from({ length: Math.floor(buf.length / whole) }, (_, f) =>
    places.map(([x, y]) => {
      const chroma = f * whole + width * height + (y >> 1) * (width >> 1) + (x >> 1)
      return { light: buf[f * whole + y * width + x], blue: buf[chroma], red: buf[chroma + (width * height) / 4] }
    })
  )
}

const numberOf = ({ light, blue }: Look): number => Math.round((light - LIGHT.from) / LIGHT.step) + 16 * Math.round((blue - BLUE.from) / BLUE.step)
const fileOf = ({ red: r }: Look): number => Math.round((r - red(0)) / 28)

/** How loud one tone is in a sound, 0 to 1. */
function tone(x: Float32Array, hz: number): number {
  let [re, im] = [0, 0]
  for (let i = 0; i < x.length; i++) {
    re += x[i] * Math.cos((2 * Math.PI * hz * i) / 48000)
    im += x[i] * Math.sin((2 * Math.PI * hz * i) / 48000)
  }
  return (2 * Math.hypot(re, im)) / x.length
}

for (const [name, width, height] of [['tall', 180, 320], ['wide', 320, 180]] as const) {
  describe(`a ${name} reel, exported`, () => {
    let looks: Look[][] = []
    let pieces: Clip[] = []
    let project: Project

    beforeAll(async () => {
      ;({ project, pieces } = reelIn(width, height))
      const path = join(dir, `${name}.mp4`)
      await run(FFMPEG, buildRenderPlan({ project, outputPath: path }).args, { maxBuffer: 64 * 1024 * 1024 })
      looks = await framesOf(path, width, height)
      for (const second of [1, 4, 7, 10]) await saveFrame(path, second, join(dir, `${name}-${second}s.png`))
    }, 600_000)

    it('is as long as the song, and has every file in it', () => {
      expect(projectDuration(project)).toBe(SECONDS * FPS)
      expect(looks).toHaveLength(SECONDS * FPS)
      expect(new Set(pieces.map((c) => c.assetId)).size).toBe(FILMS.length + 2)
      expect(pieces.length).toBeGreaterThan(10)
    })

    it('every piece shows its own moment from its first frame to its last, and changes on its frame', () => {
      const wrong: string[] = []
      let read = 0
      for (const [i, clip] of pieces.entries()) {
        const file = FILMS.findIndex((film) => film.id === clip.assetId)
        const rate = assets.find((a) => a.id === clip.assetId)!.fps
        const end = i + 1 < pieces.length ? pieces[i + 1].start : SECONDS * FPS
        for (let f = clip.start; f < end; f++) {
          const seen = looks[f][0]
          if (file < 0) {
            // A photo is none of the films' colours: its red or its blue is out of their steps.
            if (fileOf(seen) >= 0 && fileOf(seen) < FILMS.length && Math.abs(seen.red - red(fileOf(seen))) <= 2 && f >= clip.start + 6) wrong.push(`frame ${f}: a film where a photo is`)
            continue
          }
          read++
          const due = ((clip.inPoint + f - clip.start) / FPS) * rate!
          const [own, number] = [fileOf(seen), numberOf(seen)]
          if (own !== file) wrong.push(`frame ${f}: file ${own}, not ${clip.assetId}`)
          // Its first is the very frame where a frame of the file begins there; between two frames of a file it is one or the other.
          else if (Math.abs(number - due) > (f === clip.start && clip.assetId !== 'wide2997' ? 0.01 : clip.assetId === 'wide30' ? 0.01 : 1.01)) wrong.push(`frame ${f}: ${clip.assetId} at ${number}, not ${due.toFixed(2)}`)
        }
      }
      expect(wrong).toEqual([])
      expect(read).toBeGreaterThan(SECONDS * FPS * 0.6)
    })

    it('no piece holds one of the cuts that the first video has', () => {
      const own = pieces.filter((c) => c.assetId === 'wide30')
      expect(own.length).toBeGreaterThan(1)
      for (const clip of own) for (const cut of [60, 123, 180]) expect(cut <= clip.inPoint || cut >= clip.inPoint + clip.duration, String(clip.inPoint)).toBe(true)
    })

    it('nothing is black, nor another picture at the sides', () => {
      const wrong = looks.flatMap((look, f) => (look.some((at) => at.light < 40 || Math.abs(at.light - look[0].light) > 6) ? [f] : []))
      expect(wrong).toEqual([])
    })

    it('only the song is heard', async () => {
      const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', join(dir, `${name}.mp4`), '-map', '0:a:0', '-ac', '1', '-ar', '48000', '-f', 'f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 })
      const buf = stdout as unknown as Buffer
      const sound = new Float32Array(buf.buffer, buf.byteOffset, buf.length >> 2)
      expect(tone(sound, 300)).toBeGreaterThan(0.02)
      expect(tone(sound, 3000) / tone(sound, 300)).toBeLessThan(0.001)
    })
  })
}

describe('the whole picture, with "Fill the frame" off', () => {
  it('is there with black beside it: what the test above would see', async () => {
    const { project, pieces } = reelIn(180, 320, true)
    const path = join(dir, 'whole.mp4')
    await run(FFMPEG, buildRenderPlan({ project, outputPath: path }).args, { maxBuffer: 64 * 1024 * 1024 })
    const looks = await framesOf(path, 180, 320)
    const wide = pieces.find((c) => c.assetId === 'wide25')!
    const [middle, top] = [looks[wide.start + 3][0], looks[wide.start + 3][5]]
    expect(fileOf(middle)).toBe(2)
    expect(top.light).toBeLessThan(24)
  }, 600_000)
})
