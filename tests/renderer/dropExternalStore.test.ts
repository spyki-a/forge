import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clipEnd, emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Files dropped from Finder or Explorer onto the timeline or the picture
 * (fine-tuning Round 10, 10.17), through the real store with a fake probe:
 * each stands where the one before it really ends, and a file the project
 * already holds is placed too. A photo's asset says 5 seconds, as main's
 * toAsset makes it, and is placed at 3, which left a hole after each one.
 */

const FPS = 30
const PHOTO_LENGTH = 3 * FPS

const still = (path: string): MediaAsset => ({
  id: `a-${path}`, path, name: path.split('/').pop()!, kind: 'image', durationFrames: 5 * FPS, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const footage = (path: string, frames: number): MediaAsset => ({ ...still(path), kind: 'video', durationFrames: frames, fps: FPS, hasAudio: true })
const sound = (path: string, frames: number): MediaAsset => ({ ...footage(path, frames), kind: 'audio', width: null, height: null, hasVideo: false })

const [A, B, C] = ['/finder/a.jpg', '/finder/b.jpg', '/finder/c.jpg']
const VIDEO = '/finder/talk.mp4'
const SOUND = '/finder/song.wav'
/** What main makes of each path; anything else is a still. */
const MADE: Record<string, MediaAsset> = { [VIDEO]: footage(VIDEO, 200), [SOUND]: sound(SOUND, 400) }

let probe: (paths: string[]) => Promise<{ assets: MediaAsset[]; failed: { path: string; error: string }[] }>
const state = useEditor.getState
const clips = (): Clip[] => state().project.clips
/** Each clip as [file name, track, start, length], in the order placed. */
const placed = (): [string, string, number, number][] =>
  clips().map((c) => [state().project.assets.find((a) => a.id === c.assetId)!.name, c.trackId, c.start, c.duration])

beforeEach(() => {
  probe = async (paths) => ({ assets: paths.map((p) => MADE[p] ?? still(p)), failed: [] })
  vi.stubGlobal('window', { forge: { probe: (paths: string[]) => probe(paths) } })
  const base = emptyProject()
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...base, settings: { ...base.settings, fps: FPS } }, past: [], future: [], notices: [] })
})
afterEach(() => vi.unstubAllGlobals())

describe('files dropped on the timeline stand end to end', () => {
  it('three photos from the frame of the drop, in the order dropped, whatever order the probe answers in', async () => {
    probe = async (paths) => ({ assets: [...paths].reverse().map(still), failed: [] })
    await state().dropExternal([A, B, C], 'v1', 10)
    expect(placed()).toEqual([
      ['a.jpg', 'v1', 10, PHOTO_LENGTH],
      ['b.jpg', 'v1', 100, PHOTO_LENGTH],
      ['c.jpg', 'v1', 190, PHOTO_LENGTH]
    ])
  })

  it('a photo, a video and a photo: each starts where the one before really ends', async () => {
    await state().dropExternal([A, VIDEO, B], 'v1', 0)
    expect(placed()).toEqual([
      ['a.jpg', 'v1', 0, PHOTO_LENGTH],
      ['talk.mp4', 'v1', 90, 200],
      ['b.jpg', 'v1', 290, PHOTO_LENGTH]
    ])
  })

  it('a sound among them goes to the audio track, and the next file starts at its end', async () => {
    await state().dropExternal([SOUND, A], 'v1', 5)
    expect(placed()).toEqual([
      ['song.wav', 'a1', 5, 400],
      ['a.jpg', 'v1', 405, PHOTO_LENGTH]
    ])
  })

  it('a file the track refuses leaves no hole: a photo then a sound on a sound track', async () => {
    await state().dropExternal([A, SOUND], 'a1', 30)
    expect(placed()).toEqual([['song.wav', 'a1', 30, 400]])
    expect(state().notices.map((n) => n.text)).toEqual(['That belongs on a video track'])
  })
})

describe('a file already in Upload, dropped again', () => {
  it('is placed, with no second asset', async () => {
    await state().dropExternal([A, B], 'v1', 0)
    const assets = state().project.assets
    await state().dropExternal([A], 'v1', 900)
    expect(clips()).toHaveLength(3)
    expect(placed()[2]).toEqual(['a.jpg', 'v1', 900, PHOTO_LENGTH])
    expect(state().project.assets).toBe(assets)
  })

  it('and a new one with it: both are placed, in the order dropped', async () => {
    await state().importAssets([B])
    await state().dropExternal([A, B], 'v1', 0)
    expect(placed()).toEqual([
      ['a.jpg', 'v1', 0, PHOTO_LENGTH],
      ['b.jpg', 'v1', 90, PHOTO_LENGTH]
    ])
    expect(state().project.assets).toHaveLength(2)
  })

  it('a converted photo is known by the file the person has', async () => {
    const heic = '/finder/IMG_1.heic'
    probe = async () => ({ assets: [{ ...still('/cache/IMG_1.png'), source: heic }], failed: [] })
    await state().dropExternal([heic], 'v1', 0)
    await state().dropExternal([heic], 'v1', 90)
    expect(clips().map((c) => c.start)).toEqual([0, 90])
    expect(state().project.assets).toHaveLength(1)
  })

  it('one file named twice in a drop is one clip', async () => {
    await state().dropExternal([A, A], 'v1', 0)
    expect(clips()).toHaveLength(1)
  })
})

it('a file another import brings in during the wait is not placed', async () => {
  let release: () => void = () => undefined
  const held = new Promise<void>((r) => (release = r))
  probe = async (paths) => {
    if (paths.includes(A)) await held
    return { assets: paths.map(still), failed: [] }
  }
  const drop = state().dropExternal([A], 'v1', 0)
  await state().importAssets([B])
  release()
  await drop
  expect(state().project.assets).toHaveLength(2)
  expect(placed()).toEqual([['a.jpg', 'v1', 0, PHOTO_LENGTH]])
})

it('a drop in the middle of a clip stands on the track above, and the next follows it there', async () => {
  await state().dropExternal([VIDEO], 'v1', 0)
  await state().dropExternal([A, B], 'v1', 20)
  const [, first, second] = clips()
  expect(first.start).toBe(20)
  expect(second.start).toBe(clipEnd(first))
})
