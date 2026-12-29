import { REEL_RULE, type Clip, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../store'
import { harnessBeats, harnessVideoCuts } from './bridge'

/**
 * The Beat sync tile with videos in it, in each of its states, over files that
 * are drawn here: the build itself is the app's own, with the bridge's
 * stand-ins for the song's beats and the videos' cuts.
 */

/** A hill, a sky and a sun that moves: another colour and another height each, so that no two look alike. */
function drawScene(ctx: CanvasRenderingContext2D, width: number, height: number, n: number, at: number): void {
  const hue = (n * 67 + 20) % 360
  const sky = ctx.createLinearGradient(0, 0, 0, height)
  sky.addColorStop(0, `hsl(${hue} 55% 42%)`)
  sky.addColorStop(1, `hsl(${(hue + 40) % 360} 65% 78%)`)
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = `hsl(${(hue + 50) % 360} 90% 88%)`
  ctx.beginPath()
  ctx.arc(width * (0.2 + 0.6 * ((n * 0.37 + at * 0.25) % 1)), height * (0.25 + 0.05 * (n % 3)), Math.min(width, height) * 0.11, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = `hsl(${(hue + 190) % 360} 38% 26%)`
  ctx.beginPath()
  ctx.moveTo(0, height)
  for (let x = 0; x <= width; x += width / 24) ctx.lineTo(x, height * (0.66 + 0.12 * Math.sin(n * 1.7 + (x / width) * (3 + (n % 4)))))
  ctx.lineTo(width, height)
  ctx.fill()
}

const drawn = new Map<string, Promise<string>>()
const kept = (key: string, make: () => Promise<Blob>): Promise<string> => {
  const had = drawn.get(key) ?? make().then((blob) => URL.createObjectURL(blob))
  drawn.set(key, had)
  return had
}

const sizeOf = (upright: boolean): [number, number] => (upright ? [180, 320] : [320, 180])

function page(n: number, upright: boolean): { canvas: HTMLCanvasElement; draw: (at: number) => void } {
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = sizeOf(upright)
  const ctx = canvas.getContext('2d')!
  return { canvas, draw: (at) => drawScene(ctx, canvas.width, canvas.height, n, at) }
}

const still = (n: number, upright: boolean): Promise<string> =>
  kept(`p${n}${upright}`, () => {
    const { canvas, draw } = page(n, upright)
    draw(0)
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob!), 'image/png'))
  })

/** A second of it, whatever length the project says it has. */
const film = (n: number, upright: boolean): Promise<string> =>
  kept(`v${n}${upright}`, async () => {
    const { canvas, draw } = page(n, upright)
    draw(0)
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' })
    const chunks: BlobPart[] = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const done = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (let at = 0; at < 30; at++) {
      draw(at / 30)
      await new Promise((resolve) => requestAnimationFrame(resolve))
    }
    recorder.stop()
    await done
    return new Blob(chunks, { type: 'video/webm' })
  })

export interface ReelFace {
  /** The videos, by their seconds; `4K` for a big one, `tall` for one filmed upright. */
  videos?: readonly { seconds: number; big?: true; tall?: true }[]
  photos?: number
  /** How many videos somebody talks in, from the first. */
  talks?: number
  /** The files that were pressed, by their places: out, or the last. */
  press?: readonly number[]
  out?: true
  /** So many of the videos lie on the timeline already, and are heard under the reel. */
  under?: number
  song?: number
  /** How the song is read: with its hits, or with no beat in it. */
  beat?: (typeof harnessBeats)['song']
  look?: (typeof harnessVideoCuts)['does']
  pace?: 'calm' | 'fast'
  /** Build is pressed: until it is done, or until it looks through the videos. */
  build?: 'done' | 'looking'
  /** Then the third piece is selected: the Trimmer opens with its Moment bar. */
  piece?: true
}

const plain = { volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 } }

/** Puts the page into one of them. The song has to be there: `song` is its asset. */
export async function setReel(face: ReelFace, song: MediaAsset): Promise<void> {
  const { fps } = useEditor.getState().project.settings
  const frames = (seconds: number): number => Math.round(seconds * fps)
  const videos = await Promise.all(
    (face.videos ?? []).map(async ({ seconds, big, tall }, i): Promise<MediaAsset> => {
      const long = big ? [3840, 2160] : [1920, 1080]
      const [width, height] = tall ? long.reverse() : long
      return { id: `reel-video-${i}`, path: await film(i, tall === true), name: `clip ${i + 1}.mov`, kind: 'video', width, height, fps: 30, durationFrames: frames(seconds), hasVideo: true, hasAudio: true, size: 1000 + i }
    })
  )
  const photos = await Promise.all(
    Array.from({ length: face.photos ?? 0 }, async (_, i): Promise<MediaAsset> => {
      const tall = i % 3 === 1
      const [width, height] = tall ? [1080, 1920] : [1920, 1080]
      // Of a hundred photos every ninth is the same picture.
      return { id: `reel-photo-${i}`, path: await still(20 + (i % 9), tall), name: `photo ${i + 1}.jpg`, kind: 'image', width, height, fps: null, durationFrames: frames(5), hasVideo: true, hasAudio: false, size: 1000 + i }
    })
  )
  // By turns, as somebody has them: a photo after each video while there are both.
  const files = Array.from({ length: Math.max(videos.length, photos.length) }, (_, i) => [videos[i], photos[i]].filter((file) => file !== undefined)).flat()
  const music: Clip = { ...plain, id: 'reel-song', assetId: song.id, trackId: useEditor.getState().project.tracks.find((t) => t.kind === 'audio')!.id, start: 0, duration: frames(face.song ?? 48), inPoint: 0 }
  const below = videos.slice(0, face.under ?? 0).map((v, i): Clip => ({ ...plain, id: `reel-under-${i}`, assetId: v.id, trackId: useEditor.getState().project.tracks.find((t) => t.kind === 'video')!.id, start: frames(5 * i), duration: frames(5), inPoint: 0 }))
  const words = { language: 'en', model: 'made up', durationMs: 1000, segments: [], words: [{ index: 0, text: 'hello', startMs: 0, endMs: 400, confidence: 1 }] }
  useEditor.getState().update((p) => ({
    ...p,
    assets: [...p.assets, ...files, { ...song, durationFrames: music.duration }],
    clips: [...p.clips, ...below, music],
    transcripts: { ...p.transcripts, ...Object.fromEntries(videos.slice(0, face.talks ?? 0).map((v) => [v.id, { ...words, assetId: v.id }])) }
  }))
  harnessBeats.song = face.beat ?? 'hits'
  harnessVideoCuts.does = face.look ?? 'find'
  const store = useEditor.getState()
  if (face.out) store.takeReelFilesOut()
  for (const at of face.press ?? []) store.pressReelFile(files[at].id)
  if (face.pace) store.setReelPace(face.pace)
  if (!face.build) return
  const built = store.buildReel()
  if (face.build === 'done') {
    await built
    const third = useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === REEL_RULE)[2]
    if (face.piece) useEditor.getState().revealClip(third.id)
    return
  }
  while (!useEditor.getState().reelStage) await new Promise((resolve) => setTimeout(resolve, 20))
}

/** Ends what a state left running, and the stand-ins are as they were. */
export async function endReel(): Promise<void> {
  if (useEditor.getState().reelBuilding) useEditor.getState().cancelReel()
  while (useEditor.getState().reelBuilding) await new Promise((resolve) => setTimeout(resolve, 20))
  harnessBeats.song = 'plain'
  harnessVideoCuts.reset()
}
