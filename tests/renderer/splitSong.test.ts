import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { landSplit, splitOffer } from '@shared/edit/splitVocals'
import { SONG_MUTED, vocalsOf } from '@shared/edit/song'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { useEditor } from '../../src/renderer/src/store'
import { musicOf } from '../../src/renderer/src/components/tools/shared'
import { MUSIC_MUTED, NO_MUSIC, musicLineOf } from '../../src/renderer/src/components/tools/SourceLine'

/*
 * The four makers with a song that Split vocals and music took apart (ruling
 * M24), through the real store: each reads its beats from the Music, never
 * from the quiet original, which comes first in the project, nor from the
 * singer alone. Which clip is the song is tests/songClip.test.ts; this is that
 * every maker and every panel asks it.
 */

const FPS = 30
const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const SONG: MediaAsset = {
  id: 'song', path: '/m/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * FPS, width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 10
}
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})
const VOCALS = { path: '/stems/1111111111111111.vocals.wav', size: 1 }
const MUSIC = { path: '/stems/1111111111111111.music.wav', size: 1 }

const whole = (): Project => ({
  ...emptyProject(),
  assets: [photo('a'), photo('b'), photo('c'), SONG],
  clips: [clip('shot', 'a', 'v1', 0, 150), clip('song-clip', 'song', 'a1', 0, 30 * FPS)]
})
/** The same project with its song split, as the press leaves it. */
function split(): Project {
  const p = whole()
  const offer = splitOffer(p, 'song-clip')
  if (!offer?.ok) throw new Error('not offered')
  const landing = landSplit(p, 'song-clip', offer.ask, { vocals: VOCALS, music: MUSIC })
  if (!landing.ok) throw new Error(landing.why)
  return landing.project
}
const without = (p: Project, part: 'vocals' | 'music'): Project => {
  const gone = p.assets.find((a) => a.half?.part === part)!.id
  return { ...p, clips: p.clips.filter((c) => c.assetId !== gone) }
}

const state = useEditor.getState
const notices = (): string[] => state().notices.map((n) => n.text)
let heard: string[]
let forge: Record<string, unknown>

beforeEach(() => {
  heard = []
  forge = {
    analyseBeats: async (path: string, range?: { startMs?: number; endMs?: number }) => {
      heard.push(path)
      const durationMs = (range?.endMs ?? 30_000) - (range?.startMs ?? 0)
      const beats = Array.from({ length: Math.floor(durationMs / 500) }, (_, i) => i * 500)
      return {
        bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map((_, i) => (i % 16 >= 12 ? 3 : 2)),
        drops: [], buildups: [], sections: [0], durationMs, onsets: beats, windowStartMs: 0
      }
    }
  }
  vi.stubGlobal('window', { forge })
})
afterEach(() => vi.unstubAllGlobals())

function open(project: Project): void {
  useEditor.setState({
    ...useEditor.getInitialState(),
    project,
    selectedClipId: 'shot',
    selectedClipIds: ['shot'],
    reelParallax: false,
    reelLyrics: false,
    bakeParallax: async () => null
  })
}

const MAKERS: [string, () => Promise<void>][] = [
  ['Beat sync', () => state().buildReel()],
  ['One photo', () => state().buildOnePhotoReel('a')],
  ['Grid split', () => state().buildGrid('a')],
  ['Strip flashes', () => state().buildStrips()]
]

describe.each(MAKERS)('%s', (_maker, build) => {
  it('keeps time to the song, and to its Music once it is split', async () => {
    open(whole())
    await build()
    expect(heard).toEqual([SONG.path])
    open(split())
    // Not vacuous: the quiet original is still the first clip with sound on an audio track, and the singer is there.
    expect(state().project.clips.find((c) => c.trackId === 'a1')?.muted).toBe(true)
    await build()
    expect(heard).toEqual([SONG.path, MUSIC.path])
  })

  it('never to the singer alone', async () => {
    open(without(split(), 'music'))
    await build()
    expect(heard).toEqual([])
  })
})

describe('what a maker says when the only song is muted', () => {
  it.each([MAKERS[0], MAKERS[1]])('%s asks for it to be unmuted, not for a song', async (_maker, build) => {
    open(without(split(), 'music'))
    await build()
    expect(notices()).toEqual([SONG_MUTED])
    open({ ...whole(), clips: [clip('shot', 'a', 'v1', 0, 150)] })
    await build()
    expect(notices()).toEqual(['Add a music track first — the reel is built from its beats'])
  })
})

describe('the panels name the song the makers use', () => {
  it('the Music of a split song, on its lane; muted when that is all there is; none when there is none', () => {
    const p = split()
    expect(musicOf(p).musicAsset?.path).toBe(MUSIC.path)
    expect(musicLineOf(p)).toBe('song (music) on Music')
    expect(musicLineOf(whole())).toBe('song.wav on A1')
    expect(musicLineOf(without(p, 'music'))).toBe(MUSIC_MUTED)
    expect(musicLineOf({ ...p, clips: [] })).toBe(NO_MUSIC)
  })
})

describe('Cut to words with a split song', () => {
  const words: Transcript = { assetId: 'x', language: 'en', model: 'm', durationMs: 30_000, words: [], segments: [] } as unknown as Transcript
  const listen = async (p: Project): Promise<string[]> => {
    const asked: string[] = []
    forge.splitStems = async (path: string) => {
      asked.push(`split ${path}`)
      return { instrumental: `${path}.i`, voice: `${path}.v`, backend: 'midside', quality: 'emphasised' }
    }
    forge.transcribe = async (request: { path: string }) => {
      asked.push(`hear ${request.path}`)
      return words
    }
    open(p)
    useEditor.setState({ reelLyrics: true })
    await state().buildReel()
    return asked
  }

  it('hears the words on the Vocals; the Music has none, and nothing is split again', async () => {
    expect(await listen(split())).toEqual([`hear ${VOCALS.path}`])
    // A song that was not split goes the old way.
    expect(await listen(whole())).toEqual([`split ${SONG.path}`, `hear ${SONG.path}.v`])
  })

  it('a Vocals file that is missing, or of another stretch, is not used', () => {
    const p = split()
    const music = p.assets.find((a) => a.half?.part === 'music')!
    const changed = (over: Partial<MediaAsset>): Project => ({ ...p, assets: p.assets.map((a) => (a.half?.part === 'vocals' ? { ...a, ...over } : a)) })
    expect(vocalsOf(p, music)?.path).toBe(VOCALS.path)
    expect(vocalsOf(changed({ offline: true }), music)).toBeUndefined()
    expect(vocalsOf(changed({ half: { of: 'song', part: 'vocals', fromMs: 5000 } }), music)).toBeUndefined()
    expect(vocalsOf(changed({ half: { of: 'another', part: 'vocals', fromMs: 0 } }), music)).toBeUndefined()
    expect(vocalsOf(changed({ durationFrames: 90 }), music)).toBeUndefined()
    expect(vocalsOf(p, SONG)).toBeUndefined()
  })
})
