import { describe, it, expect, beforeAll } from 'vitest'
import { join } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { layMusic, musicClips, MUSIC_REPEAT_OVERLAP_SECONDS } from '@shared/bestclips/music'
import { FFMPEG, run, outputDir, makeColour, meanVolumeDb, bandVolumeDb, writeNote } from './output'

/*
 * The clip maker's music (lane 4, piece 1), rendered and measured by its
 * DECODED LEVELS, never by its filter string (docs/FIX.md 199-216: the duck
 * shipped broken because it was only ever checked as a string).
 *
 * A made-up card clip — a picture with a 150 Hz tone for its first four
 * seconds and silence after, standing in for speech — and a made-up four
 * second "song" (white noise above 2 kHz: noise, so a repeat crossing into
 * itself is two unrelated sounds, as two parts of a real song are, and an
 * equal-power crossfade holds its level). The song is laid by the lane's own
 * function (`layMusic`), so what is rendered is exactly what Clip it lays:
 * three clips of the song, each crossing into the one before, on a lane
 * marked to duck, at the music level, faded in and out. After the card a
 * silent clip of the owner's, which the song must not reach.
 *
 * The music is read apart from the "speech" by a high band (two 1500 Hz
 * highpasses take the 150 Hz tone some eighty decibels down). A WIDE band, so
 * a window of noise reads steadily (the first version read pink noise under
 * 500 Hz, whose windows wandered by a decibel and a half and failed a join
 * check under load). Runs on both CI
 * runners: the 2018 Windows build is where it counts.
 */

const W = 320
const H = 240
const FPS = 30
const CARD_SECONDS = 10
const TALK_SECONDS = 4
const SONG_SECONDS = 4
const TAIL_SECONDS = 2
const BAND = 'highpass=f=1500,highpass=f=1500'

let dir = ''
let card = ''
let song = ''
let tail = ''
let rendered = ''
let pieces: Clip[] = []

function asset(id: string, path: string, kind: MediaAsset['kind'], seconds: number, hasAudio: boolean): MediaAsset {
  return { id, path, name: id, kind, durationFrames: seconds * FPS, width: kind === 'audio' ? null : W, height: kind === 'audio' ? null : H, fps: FPS, hasVideo: kind === 'video', hasAudio, size: 0 }
}

function clip(over: Partial<Clip> & Pick<Clip, 'id' | 'assetId'>): Clip {
  return {
    trackId: 'v1', start: 0, duration: FPS, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

beforeAll(async () => {
  dir = await outputDir('clip-music')
  card = join(dir, 'source-card.mp4')
  // The "speech": a 150 Hz tone for the first four seconds, then silence (volume's eval=frame, EFFECTS.md §1, on the 2018 build).
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=red:size=${W}x${H}:rate=${FPS}:duration=${CARD_SECONDS}`,
    '-f', 'lavfi', '-i', `sine=frequency=150:duration=${CARD_SECONDS}:sample_rate=48000`,
    '-af', `volume='if(lt(t,${TALK_SECONDS}),1,0)':eval=frame`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', card
  ])
  song = join(dir, 'source-song.m4a')
  // anoisesrc d/c/r/a: as loudness.int and soundDesign.int already render it in Windows CI.
  await run(FFMPEG, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `anoisesrc=d=${SONG_SECONDS}:c=white:r=48000:a=0.5`,
    '-af', 'highpass=f=2000', '-c:a', 'aac', '-b:a', '192k', song
  ])
  tail = await makeColour(join(dir, 'source-tail.mp4'), 'blue', { width: W, height: H }, TAIL_SECONDS, FPS)

  const base = emptyProject()
  const project: Project = {
    ...base,
    // No loudness target: a loudnorm over the mix would move the levels this reads.
    settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
    assets: [asset('card', card, 'video', CARD_SECONDS, true), asset('song', song, 'audio', SONG_SECONDS, true), asset('tail', tail, 'video', TAIL_SECONDS, false)],
    clips: [
      clip({ id: 'card', assetId: 'card', start: 0, duration: CARD_SECONDS * FPS }),
      clip({ id: 'tail', assetId: 'tail', start: CARD_SECONDS * FPS, duration: TAIL_SECONDS * FPS })
    ]
  }
  let n = 0
  const laid = layMusic(project, { asset: project.assets[1], placed: ['card'], newId: () => `music-${++n}` })
  expect(laid.kind).toBe('laid')
  pieces = musicClips(laid.project)
  rendered = join(dir, 'music.mp4')
  await run(FFMPEG, buildRenderPlan({ project: laid.project, outputPath: rendered }).args, { maxBuffer: 32 * 1024 * 1024 })
  await writeNote(dir, [
    'The clip maker\'s music (lane 4, piece 1), rendered.',
    '',
    'source-card.mp4   a red picture with a 150 Hz tone for 4 s, then silence (the "speech")',
    'source-song.m4a   4 s of white noise above 2 kHz (the "song")',
    'source-tail.mp4   2 s of a silent blue picture after the card',
    'music.mp4         the song laid by layMusic: three clips crossing at 3-4 s and 6-7 s,',
    '                  lower while the tone runs, back up after it, faded out at 10 s, silent after',
    '',
    'Measured with volumedetect over windows, the song read through two 1500 Hz highpasses.'
  ])
}, 300_000)

const music = (from: number, seconds: number): Promise<number> => bandVolumeDb(rendered, from, seconds, BAND)

describe('the clip maker’s music, rendered', () => {
  it('is laid as the arithmetic says: three clips of the song, crossing by the overlap, to the card’s end', () => {
    expect(pieces.map((c) => [c.start, c.duration])).toEqual([
      [0, 120],
      [90, 120],
      [180, 120]
    ])
    expect(MUSIC_REPEAT_OVERLAP_SECONDS * FPS).toBe(30)
  })

  it('is measurably lower while the clip’s sound runs than after it stops', async () => {
    const whileTalking = await music(1.0, 1.8)
    const afterTalking = await music(4.8, 1.0)
    // The song is there at all.
    expect(afterTalking).toBeGreaterThan(-60)
    // MUTATION (the lane not marked to duck): the two read within a decibel of each other.
    expect(afterTalking - whileTalking).toBeGreaterThan(4)
  }, 300_000)

  it('crosses into its repeat with no gap and no doubling: the level holds through the join', async () => {
    const before = await music(4.8, 1.0)
    // Nowhere after the speech does it drop out: every 0.4 s from 4.6 s to the fade within 1.5 dB of the steady level
    // (the wide band reads within a tenth of a decibel from window to window; measured on the Mac).
    // MUTATION (repeats laid apart instead of crossing): a gap reads tens of decibels down.
    for (let t = 4.6; t < 9.0; t += 0.4) {
      const level = await music(t, 0.4)
      expect(Math.abs(level - before), `at ${t.toFixed(1)} s`).toBeLessThan(1.5)
    }
    const join = await music(6.2, 0.6)
    const after = await music(7.4, 1.0)
    // MUTATION (a join with no crossfade, both at full): the overlap reads about 3 dB hot.
    expect(Math.abs(join - before)).toBeLessThan(1)
    expect(Math.abs(join - after)).toBeLessThan(1)
  }, 300_000)

  it('fades out to silence at the card’s end, and is silent under the owner’s clip after it', async () => {
    const steady = await meanVolumeDb(rendered, 7.4, 1.0)
    const lastTenth = await meanVolumeDb(rendered, CARD_SECONDS - 0.12, 0.1)
    // MUTATION (no fade out): the last tenth reads as loud as the middle.
    expect(steady - lastTenth).toBeGreaterThan(12)
    const after = await meanVolumeDb(rendered, CARD_SECONDS + 0.2, TAIL_SECONDS - 0.4)
    expect(after).toBeLessThan(-60)
  }, 300_000)
})
