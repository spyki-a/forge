import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addTrack, emptyProject, trackLimitReached, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { MUSIC_HELD_LINE, MUSIC_NO_TRACK_LINE, addMusicLine, addMusicLineFor, songOf, songPlacement, type AddMusicNote } from '@shared/edit/addMusic'
import { musicOf } from '../../src/renderer/src/components/tools/shared'

/*
 * Beat sync's Add music puts the song on the timeline (the owner, 2026-12-09;
 * docs/PRODUCT.md 4.8, §7 item 3): the picker, the import, then the song on
 * the first audio track as the store's own "add to the timeline" places a
 * file, one undo step of its own, so the sync button (which needs a song on an
 * audio track, `musicOf`) is ready on the first try. With an audio track that
 * already holds a clip, or none at all, the song is imported only and the
 * panel's line says so. A closed picker changes nothing.
 *
 * The real store, with a picker and a probe of the test's own as window.forge.
 */

const FPS = 30
const SONG = '/media/first dance.mp3'
const SONG_2 = '/media/second song.wav'
const VIDEO = '/media/speech.mp4'
const PHOTO = '/media/bride.jpg'

type Editor = (typeof import('../../src/renderer/src/store'))['useEditor']
let editor: Editor
let pickAnswer: string[] = []
let probed: string[][] = []

const state = () => editor.getState()

const asset = (path: string): MediaAsset => {
  const name = path.split('/').pop() as string
  const base = { id: `asset-${name}`, path, name, durationFrames: 90 * FPS, fps: FPS, size: 1 }
  if (path === VIDEO) return { ...base, kind: 'video', width: 1920, height: 1080, hasVideo: true, hasAudio: true }
  if (path === PHOTO) return { ...base, kind: 'image', durationFrames: 5 * FPS, fps: null, width: 1200, height: 800, hasVideo: true, hasAudio: false }
  return { ...base, kind: 'audio', width: null, height: null, hasVideo: false, hasAudio: true }
}

const clip = (id: string, assetId: string, trackId: string): Clip => ({
  id, assetId, trackId, start: 0, duration: 60, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

function project(change: (p: Project) => Project = (p) => p): Project {
  const base = emptyProject()
  return change({ ...base, settings: { ...base.settings, fps: FPS } })
}

beforeEach(async () => {
  pickAnswer = [SONG]
  probed = []
  vi.resetModules()
  vi.stubGlobal('window', {
    forge: {
      pickMedia: async () => pickAnswer,
      probe: async (paths: string[]) => {
        probed.push(paths)
        return { assets: paths.map(asset), failed: [] }
      }
    }
  })
  editor = (await import('../../src/renderer/src/store')).useEditor
  state().loadProject(project(), '/projects/a.forge', [])
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const songClips = (): Clip[] => state().project.clips.filter((c) => c.assetId === `asset-${SONG.split('/').pop()}`)

describe('Add music, with no audio track holding a clip', () => {
  it('imports the song and puts it at the start of the first audio track: the song the sync then reads', async () => {
    const depth = state().past.length
    await state().addMusic()
    expect(state().project.assets.map((a) => a.path)).toEqual([SONG])
    const placed = songClips()
    expect(placed).toHaveLength(1)
    expect(placed[0].trackId).toBe('a1')
    expect(placed[0].start).toBe(0)
    expect(placed[0].duration).toBe(90 * FPS)
    expect(placed[0].inPoint).toBe(0)
    // The sync button's own rule now finds it.
    expect(musicOf(state().project).musicClip?.id).toBe(placed[0].id)
    expect(state().addMusicNote).toBeNull()
    // The import's step and the placement's: the placement is one step of its own.
    expect(state().past.length).toBe(depth + 2)
    state().undo()
    expect(songClips()).toEqual([])
    expect(state().project.assets.map((a) => a.path)).toEqual([SONG])
  })

  it('is placed exactly as the store’s own add to the timeline places it', async () => {
    await state().addMusic()
    const mine = state().project
    state().loadProject(project(), '/projects/a.forge', [])
    state().update((p) => ({ ...p, assets: [...p.assets, asset(SONG)] }))
    state().addAssetToTimeline(asset(SONG).id)
    const theirs = state().project
    const strip = (p: Project): unknown => p.clips.map(({ id: _id, ...rest }) => rest)
    expect(strip(mine)).toEqual(strip(theirs))
  })

  it('places the first song chosen, and never a video or a photo chosen with it', async () => {
    pickAnswer = [PHOTO, VIDEO, SONG_2, SONG]
    await state().addMusic()
    const audio = state().project.clips.filter((c) => c.trackId === 'a1' || c.trackId === 'a2')
    expect(audio.map((c) => c.assetId)).toEqual(['asset-second song.wav'])
    expect(state().project.clips).toHaveLength(1)
  })

  it('a song already in the media is placed, with no second import', async () => {
    state().update((p) => ({ ...p, assets: [...p.assets, asset(SONG)] }))
    await state().addMusic()
    expect(probed).toEqual([])
    expect(songClips()).toHaveLength(1)
  })

  it('a video alone is imported as before, and nothing is placed or said', async () => {
    pickAnswer = [VIDEO]
    await state().addMusic()
    expect(state().project.assets.map((a) => a.path)).toEqual([VIDEO])
    expect(state().project.clips).toEqual([])
    expect(state().addMusicNote).toBeNull()
  })

  it('goes to the first audio track that is not locked, as the store’s add does', async () => {
    state().loadProject(project((p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === 'a1' ? { ...t, locked: true } : t)) })), '/p.forge', [])
    await state().addMusic()
    expect(songClips().map((c) => c.trackId)).toEqual(['a2'])
  })
})

describe('Add music, with a sound on the audio tracks that came with a picture', () => {
  const PROP_LANE = { id: 'ours', kind: 'audio' as const, name: 'Prop sounds', muted: false, hidden: false, locked: false }
  /** The shutter of a camera placed at frame 300, moved to this track by hand. */
  const shutter = (trackId: string, over: Partial<Clip> = {}): Clip => ({ ...clip('shutter', 'asset-shutter.wav', trackId), start: 300, duration: 9, forGraphic: 'camera', generatedBy: { rule: 'prop.sound', reason: 'comes with the camera' }, ...over })
  const open = (change: (p: Project) => Project): void => state().loadProject(project((p) => {
      const made = change({ ...p, assets: [asset('/app_sounds/shutter.wav'), asset(PHOTO)] })
      return { ...made, clips: [{ ...clip('camera', asset(PHOTO).id, 'v2'), start: 300 }, ...made.clips] }
    }), '/p.forge', [])

  it.each<[string, (p: Project) => Project, string]>([
    ['on the first of them: on the next', (p) => ({ ...p, clips: [shutter('a1')] }), 'A2'],
    ['on the second: on the first, as ever', (p) => ({ ...p, clips: [shutter('a2')] }), 'A1'],
    ['on each: on a new one', (p) => ({ ...p, clips: [shutter('a1'), { ...shutter('a2'), id: 'tick', generatedBy: { rule: 'clips.graphic', reason: 'tick' } }] }), 'A3'],
    ['and only the props’ own track left: on a new one', (p) => ({ ...p, tracks: [...p.tracks.filter((t) => t.kind === 'video'), PROP_LANE], clips: [shutter('ours')] }), 'A2'],
    ['and only that track left, with nothing on it any more', (p) => ({ ...p, tracks: [...p.tracks.filter((t) => t.kind === 'video'), { ...PROP_LANE, muted: true }] }), 'A2'],
    ['copied alone: it is the shutter still, and not a song', (p) => ({ ...p, clips: [shutter('a1', { forGraphic: undefined })] }), 'A2']
  ])('%s, and from the start', async (_what, change, on) => {
    open(change)
    const depth = state().past.length
    await state().addMusic()
    expect(songClips().map((c) => [c.start, state().project.tracks.find((t) => t.id === c.trackId)!.name])).toEqual([[0, on]])
    expect(musicOf(state().project).musicClip?.id).toBe(songClips()[0].id)
    expect([state().addMusicNote, state().past.length - depth]).toEqual([null, 2])
  })

  it('and no track free nor room for one: it is imported only, and the line says so', async () => {
    open((p) => {
      while (!trackLimitReached(p)) p = addTrack(p, 'video')
      return { ...p, clips: [shutter('a1'), { ...shutter('a2'), id: 'second' }] }
    })
    await state().addMusic()
    expect(songClips()).toEqual([])
    expect(addMusicLineFor(state().project, state().addMusicNote)).toBe(MUSIC_HELD_LINE)
  })
})

describe('Add music, imported only', () => {
  it('with an audio track already holding a clip: the song is imported, not placed, and the line says so', async () => {
    const silent: MediaAsset = { ...asset('/media/room tone.wav'), hasAudio: false }
    state().loadProject(project((p) => ({ ...p, assets: [silent], clips: [clip('held', silent.id, 'a2')] })), '/p.forge', [])
    const depth = state().past.length
    await state().addMusic()
    expect(state().project.assets.map((a) => a.path)).toEqual(['/media/room tone.wav', SONG])
    expect(songClips()).toEqual([])
    expect(state().addMusicNote).toEqual({ reason: 'held', assetId: 'asset-first dance.mp3' })
    expect(addMusicLine('held')).toBe(MUSIC_HELD_LINE)
    expect(addMusicLineFor(state().project, state().addMusicNote)).toBe(MUSIC_HELD_LINE)
    // The import's one step, as before.
    expect(state().past.length).toBe(depth + 1)
  })

  it('with no audio track: imported only, and the line says there is none (the store’s own add places nothing there)', async () => {
    state().loadProject(project((p) => ({ ...p, tracks: p.tracks.filter((t) => t.kind !== 'audio') })), '/p.forge', [])
    await state().addMusic()
    expect(state().project.assets.map((a) => a.path)).toEqual([SONG])
    expect(state().project.clips).toEqual([])
    expect(state().addMusicNote).toEqual({ reason: 'no-track', assetId: 'asset-first dance.mp3' })
    expect(addMusicLine('no-track')).toBe(MUSIC_NO_TRACK_LINE)
    expect(addMusicLineFor(state().project, state().addMusicNote)).toBe(MUSIC_NO_TRACK_LINE)
  })

  it('a later song that is placed clears the line; a new or opened project starts without it', async () => {
    useNote('held')
    await state().addMusic()
    expect(state().addMusicNote).toBeNull()
    useNote('no-track')
    state().newProject()
    expect(state().addMusicNote).toBeNull()
    useNote('held')
    state().loadProject(project(), '/p.forge', [])
    expect(state().addMusicNote).toBeNull()
  })
})

function useNote(reason: AddMusicNote, assetId = 'asset-earlier.mp3'): void {
  editor.setState({ addMusicNote: { reason, assetId } })
}

describe('the line is drawn only while it is still true (the critics, 2026-12-09)', () => {
  const silent: MediaAsset = { ...asset('/media/room tone.wav'), hasAudio: false }
  const line = (): string | null => addMusicLineFor(state().project, state().addMusicNote)

  it('no-track, then an audio track is added: the line goes', async () => {
    state().loadProject(project((p) => ({ ...p, tracks: p.tracks.filter((t) => t.kind !== 'audio') })), '/p.forge', [])
    await state().addMusic()
    expect(line()).toBe(MUSIC_NO_TRACK_LINE)
    state().addTrack('audio')
    expect(state().project.tracks.some((t) => t.kind === 'audio')).toBe(true)
    expect(line()).toBeNull()
  })

  it('held, then the holding clip is deleted: the line goes', async () => {
    state().loadProject(project((p) => ({ ...p, assets: [silent], clips: [clip('held', silent.id, 'a2')] })), '/p.forge', [])
    await state().addMusic()
    expect(line()).toBe(MUSIC_HELD_LINE)
    state().update((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== 'held') }))
    expect(line()).toBeNull()
  })

  it('held, then one undo takes the import back: the song is not in the media, and the line goes', async () => {
    state().loadProject(project((p) => ({ ...p, assets: [silent], clips: [clip('held', silent.id, 'a2')] })), '/p.forge', [])
    await state().addMusic()
    expect(line()).toBe(MUSIC_HELD_LINE)
    state().undo()
    expect(state().project.assets.map((a) => a.path)).toEqual(['/media/room tone.wav'])
    expect(line()).toBeNull()
  })

  it('held, then the song is dragged onto an audio track: the line goes', async () => {
    state().loadProject(project((p) => ({ ...p, assets: [silent], clips: [clip('held', silent.id, 'a2')] })), '/p.forge', [])
    await state().addMusic()
    expect(line()).toBe(MUSIC_HELD_LINE)
    state().update((p) => ({ ...p, clips: [...p.clips, clip('song', 'asset-first dance.mp3', 'a1')] }))
    // Still 'held' by songPlacement, so only the song's own clip can say the line is false.
    expect(songPlacement(state().project)).toBe('held')
    expect(line()).toBeNull()
  })

  it('a pick whose import brings no song clears the earlier song’s line', async () => {
    useNote('held')
    pickAnswer = [VIDEO]
    await state().addMusic()
    expect(state().addMusicNote).toBeNull()
  })
})

describe('a closed picker', () => {
  it('changes nothing: no import, no clip, no undo step, the line as it was', async () => {
    useNote('held')
    pickAnswer = []
    const before = state().project
    const depth = state().past.length
    await state().addMusic()
    expect(state().project).toBe(before)
    expect(state().past.length).toBe(depth)
    expect(probed).toEqual([])
    expect(state().addMusicNote).toEqual({ reason: 'held', assetId: 'asset-earlier.mp3' })
  })
})

describe('the pure rules', () => {
  it('songOf finds the chosen file by the file chosen, a sound file with sound only', () => {
    const p = project((q) => ({ ...q, assets: [asset(VIDEO), { ...asset(SONG_2), hasAudio: false }, { ...asset('/cache/x.wav'), source: SONG }] }))
    expect(songOf(p, [VIDEO, SONG_2, SONG])?.path).toBe('/cache/x.wav')
    expect(songOf(p, [VIDEO, SONG_2])).toBeNull()
  })

  it('songPlacement: place, held or no-track', () => {
    expect(songPlacement(project())).toBe('place')
    expect(songPlacement(project((p) => ({ ...p, clips: [clip('c', 'x', 'a1')] })))).toBe('held')
    // A clip on a video track is not an audio track's.
    expect(songPlacement(project((p) => ({ ...p, clips: [clip('c', 'x', 'v1')] })))).toBe('place')
    // The sound of a graphic or of a prop is on its own track, and is not in the song's way.
    expect(songPlacement(project((p) => ({ ...p, clips: [{ ...clip('c', 'x', 'a2'), forGraphic: 'prop' }] })))).toBe('place')
    expect(songPlacement(project((p) => ({ ...p, tracks: p.tracks.filter((t) => t.kind !== 'audio') })))).toBe('no-track')
  })
})

describe('the panel', () => {
  const panel = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'components', 'tools', 'BeatSync.tsx'), 'utf8')

  it('Add music calls the store’s addMusic, and shows the line only with no song on an audio track', () => {
    expect([...panel.matchAll(/useEditor\(\(s\) => s\.addMusic\)/g)]).toHaveLength(1)
    expect([...panel.matchAll(/await addMusicToTimeline\(\)/g)]).toHaveLength(1)
    expect(panel).not.toMatch(/importAssets/)
    expect([...panel.matchAll(/const addMusicText = addMusicLineFor\(project, addMusicNote\)/g)]).toHaveLength(1)
    expect([...panel.matchAll(/\{!musicClip && addMusicText !== null && \(/g)]).toHaveLength(1)
    expect([...panel.matchAll(/\{addMusicText\}/g)]).toHaveLength(1)
  })
})
