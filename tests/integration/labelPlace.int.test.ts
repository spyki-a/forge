import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { faceOf, seenBox } from '@shared/posters/label'
import { SUBJECT_TRACK_VERSION, type SubjectTrack } from '@shared/reframe/types'
import { solveCrop } from '@shared/render/crop'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * No word of a label lies on a face. Which means knowing where the face is in
 * the FILE that is exported, whatever was done to the video: here the face is a
 * white block on black, and where the export has it is laid beside where the
 * rule takes it to be.
 */
const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const FPS = 10
const FRAMES = 30
/** From the hair to the chin, in shares of the picture. */
const HEAD = { x: 0.22, y: 0.2, width: 0.12, height: 0.36 }
const WIDE = { width: 640, height: 360 }
const TALL = { width: 270, height: 480 }

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-label-place-'))
  for (const [name, { width: w, height: h }] of [['wide', WIDE], ['tall', TALL]] as const) {
    const face = faceOf(HEAD)
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=black:size=${w}x${h}:rate=${FPS}:duration=${FRAMES / FPS}`,
      '-vf', `drawbox=x=${Math.round(face.x * w)}:y=${Math.round(face.y * h)}:w=${Math.round(face.width * w)}:h=${Math.round(face.height * h)}:color=white:t=fill`, '-pix_fmt', 'yuv420p', '-crf', '4', join(dir, `${name}.mp4`)])
  }
}, 60_000)
afterAll(async () => rm(dir, { recursive: true, force: true }).catch(() => undefined))

function projectOf(name: 'wide' | 'tall', canvas: { width: number; height: number }, more: Partial<Clip>, follows = false): { project: Project; clip: Clip; asset: MediaAsset } {
  const size = name === 'wide' ? WIDE : TALL
  const asset: MediaAsset = { id: 'v', path: join(dir, `${name}.mp4`), name, kind: 'video', durationFrames: FRAMES, ...size, fps: FPS, hasVideo: true, hasAudio: false, size: 0 }
  const clip: Clip = { id: 'c', assetId: 'v', trackId: 'v1', start: 0, duration: FRAMES, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more }
  const track: SubjectTrack = {
    key: '1', version: SUBJECT_TRACK_VERSION, ...size, durationMs: 3000, shots: [{ startMs: 0, endMs: 3000, score: 0 }],
    // Whoever is looked at walks across, so the crop goes with them.
    samples: Array.from({ length: 6 }, (_, i) => ({ ms: i * 500, faces: [{ ...HEAD, x: 0.1 + 0.1 * i, score: 0.9 }] })), perShot: [{}], detector: 't', scene: { threshold: 0.3, minShotMs: 500, backend: 'ffmpeg-select-rgb24' }, at: ''
  }
  const empty = emptyProject()
  return { asset, clip, project: { ...empty, settings: { ...canvas, fps: FPS, sampleRate: 48000 }, tracks: [{ id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false }], assets: [asset], clips: [clip], captions: { ...empty.captions, enabled: false }, ...(follows ? { subjects: { v: track } } : {}) } }
}

/** The box round what is white on a frame of the export. */
async function seenIn(file: string, { width, height }: { width: number; height: number }, frame: number): Promise<{ x0: number; y0: number; x1: number; y1: number } | null> {
  const { stdout } = await run(FFMPEG, ['-v', 'error', '-i', file, '-vf', `select='eq(n,${frame})'`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 24 })
  const pixels = stdout as unknown as Buffer
  expect(pixels.length).toBe(width * height)
  const box = { x0: width, y0: height, x1: 0, y1: 0 }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (pixels[y * width + x] > 128) Object.assign(box, { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x + 1), y1: Math.max(box.y1, y + 1) })
  return box.x1 > 0 ? box : null
}

const PORTRAIT = { width: 270, height: 480 }
const SQUARE = { width: 360, height: 360 }
const LANDSCAPE = { width: 640, height: 360 }
const at = (transform: Partial<Clip['transform']>): Partial<Clip> => ({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...transform } })
const CASES: [string, 'wide' | 'tall', { width: number; height: number }, Partial<Clip>, boolean?][] = [
  ['an upright video, whole', 'tall', PORTRAIT, {}],
  ['a wide one in an upright frame, with bars', 'wide', PORTRAIT, {}],
  ['a wide one that fills an upright frame', 'wide', PORTRAIT, at({ fit: 'cover', x: 0.2 })],
  ['cropped', 'wide', PORTRAIT, { crop: { ...solveCrop(WIDE, PORTRAIT)!, x: 120 } }],
  ['cropped to a square', 'wide', SQUARE, { crop: { ...solveCrop(WIDE, SQUARE)!, x: 60 } }],
  ['an upright one in a wide frame', 'tall', LANDSCAPE, {}],
  ['a wide one in a wide frame', 'wide', LANDSCAPE, {}],
  ['small and at the side', 'wide', LANDSCAPE, at({ scale: 0.5, x: 0.2, y: -0.15 })],
  ['zoomed in', 'tall', PORTRAIT, { keyframes: { zoom: [{ t: 0, value: 1.6 }] } as unknown as Clip['keyframes'] }],
  ['turned', 'wide', LANDSCAPE, at({ rotation: 20 })],
  ['with a crop that follows who is looked at', 'wide', PORTRAIT, { follow: { version: 1 } as Clip['follow'], crop: solveCrop(WIDE, PORTRAIT) }, true]
]

describe('the face is where the file has it', () => {
  it.each(CASES)('%s', async (name, source, canvas, more, follows) => {
    const { project, clip, asset } = projectOf(source, canvas, more, follows)
    const out = join(dir, `${name.replace(/\W/g, '')}.mp4`)
    await run(FFMPEG, buildRenderPlan({ project, outputPath: out }).args, { maxBuffer: 1 << 25 })
    let there = 0
    for (const frame of follows ? [0, 8, 16, 28] : [0, 25]) {
      const [box, seen] = [seenBox(project, clip, asset, canvas, frame, faceOf(HEAD)), await seenIn(out, canvas, frame)]
      if (!seen) {
        // Out of the picture: then the rule may think it at the very edge, and no further in.
        if (box) expect(Math.min(box.width * canvas.width, box.height * canvas.height), `frame ${frame}`).toBeLessThan(3)
        continue
      }
      there++
      expect(box, `frame ${frame}`).not.toBeNull()
      const got = { x0: Math.max(0, box!.x * canvas.width), y0: Math.max(0, box!.y * canvas.height), x1: Math.min(canvas.width, (box!.x + box!.width) * canvas.width), y1: Math.min(canvas.height, (box!.y + box!.height) * canvas.height) }
      for (const side of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs(got[side] - seen[side]), `frame ${frame} ${side}: ${got[side].toFixed(1)} for ${seen[side]}`).toBeLessThanOrEqual(3)
    }
    expect(there).toBeGreaterThan(0)
  }, 60_000)
})
