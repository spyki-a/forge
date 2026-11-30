import { describe, expect, it } from 'vitest'
import { emptyProject, MAX_TRACKS, projectDuration, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { clipFades, fadesWithNeighbours } from '@shared/render/audioFade'
import { audioRole } from '@shared/render/audibility'
import { MUSIC_FADE_SECONDS } from '@shared/director/apply'
import {
  bedPieces,
  bedSignature,
  bedState,
  chipName,
  frozenSong,
  hasOwnMusic,
  layMusic,
  MUSIC_FADE_IN_SECONDS,
  MUSIC_LANE_NAME,
  MUSIC_LEVEL,
  MUSIC_NAME_MAX,
  MUSIC_OFF,
  MUSIC_REPEAT_OVERLAP_SECONDS,
  MUSIC_RULE,
  musicClips,
  songAsset,
  songUsable
} from '@shared/bestclips/music'
import { musicStepLine, STEP_TEXT } from '@shared/bestclips/cardClip'

/*
 * The clip maker's lane 4, piece 1, its pure half (shared/bestclips/music.ts):
 * the song's clips under what Clip it placed, the rules of when, and telling
 * music this step laid from music the owner changed. No ffmpeg here: the
 * levels, by ear and by number, are tests/integration/clipMusic.int.test.ts.
 * Every file is made up.
 */

const FPS = 30
const OVERLAP = MUSIC_REPEAT_OVERLAP_SECONDS * FPS
const FADE_IN = Math.round(MUSIC_FADE_IN_SECONDS * FPS)
const FADE_OUT = Math.round(MUSIC_FADE_SECONDS * FPS)

const video = (id: string, seconds: number): MediaAsset => ({
  id, path: `/media/${id}.mp4`, name: id, kind: 'video', durationFrames: seconds * FPS, width: 1920, height: 1080, fps: FPS, hasVideo: true, hasAudio: true, size: 1
})
const song = (id: string, seconds: number, path = `/music/${id}.mp3`): MediaAsset => ({
  id, path, name: `${id}.mp3`, kind: 'audio', durationFrames: seconds * FPS, width: null, height: null, fps: FPS, hasVideo: false, hasAudio: true, size: 1
})

function clip(over: Partial<Clip> & Pick<Clip, 'id'>): Clip {
  return {
    assetId: 'talk', trackId: 'v1', start: 0, duration: 300, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

/** A 30 fps project with the talk and a 20 s song, and these clips on it. */
function project(clips: Clip[], extra: Partial<Project> = {}): Project {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, fps: FPS }, assets: [video('talk', 600), song('song', 20)], clips, ...extra }
}

let ids = 0
const newId = (): string => `m${++ids}`
const SONG = song('song', 20)

describe('the song’s clips (bedPieces)', () => {
  it('a song longer than the clips: one clip from the song’s start, the short fade in at its head and the Director’s fade out at its tail', () => {
    const pieces = bedPieces({ songFrames: 60 * FPS, start: 90, end: 90 + 40 * FPS, fps: FPS })
    expect(pieces).toEqual([{ start: 90, duration: 40 * FPS, inPoint: 0, fadeIn: FADE_IN, fadeOut: FADE_OUT }])
    // The fade out is the Director's constant, not a second copy of the number.
    expect(FADE_OUT).toBe(18)
  })

  it('a song shorter than the clips is REPEATED from its start, each repeat crossing into the one before by the overlap, until the end', () => {
    const end = 50 * FPS
    const pieces = bedPieces({ songFrames: 20 * FPS, start: 0, end, fps: FPS })
    expect(pieces.map((p) => [p.start, p.duration, p.inPoint])).toEqual([
      [0, 600, 0],
      [570, 600, 0],
      [1140, 360, 0]
    ])
    // Covered with no gap: each starts inside the one before, by exactly the overlap, and the last ends at the end.
    for (let i = 1; i < pieces.length; i++) expect(pieces[i - 1].start + pieces[i - 1].duration - pieces[i].start).toBe(OVERLAP)
    expect(pieces[pieces.length - 1].start + pieces[pieces.length - 1].duration).toBe(end)
    // Fades: the head's and the tail's are set; every join is left to the overlap, so each is an equal-power crossfade.
    expect(pieces.map((p) => [p.fadeIn, p.fadeOut])).toEqual([
      [FADE_IN, undefined],
      [undefined, undefined],
      [undefined, FADE_OUT]
    ])
    const asClips = pieces.map((p, i) => clip({ id: `p${i}`, trackId: 'a', ...p }))
    expect(fadesWithNeighbours(asClips[0], null, asClips[1])).toMatchObject({ fadeIn: FADE_IN, fadeOut: OVERLAP })
    expect(fadesWithNeighbours(asClips[1], asClips[0], asClips[2])).toMatchObject({ fadeIn: OVERLAP, fadeOut: OVERLAP })
    expect(fadesWithNeighbours(asClips[2], asClips[1], null)).toMatchObject({ fadeIn: OVERLAP, fadeOut: FADE_OUT })
  })

  it('a slide (piece 3’s) moves the first clip’s start in the song; the repeats start from the song’s start', () => {
    const pieces = bedPieces({ songFrames: 600, start: 30, end: 1230, fps: FPS, slide: 45 })
    expect(pieces[0]).toMatchObject({ start: 30, inPoint: 45, duration: 555 })
    expect(pieces.slice(1).every((p) => p.inPoint === 0)).toBe(true)
    expect(pieces[pieces.length - 1].start + pieces[pieces.length - 1].duration).toBe(1230)
    // No slide is the song's start.
    expect(bedPieces({ songFrames: 600, start: 30, end: 300, fps: FPS })[0].inPoint).toBe(0)
  })

  it('a song too short to cross into itself plays once and ends; nothing to cover is nothing', () => {
    expect(bedPieces({ songFrames: 2 * OVERLAP, start: 0, end: 900, fps: FPS })).toEqual([{ start: 0, duration: 2 * OVERLAP, inPoint: 0, fadeIn: FADE_IN, fadeOut: FADE_OUT }])
    expect(bedPieces({ songFrames: 600, start: 100, end: 100, fps: FPS })).toEqual([])
    expect(bedPieces({ songFrames: 0, start: 0, end: 100, fps: FPS })).toEqual([])
  })

  it('a short tail after a whole song: the last repeat starts earlier, so it holds its whole crossfade in AND its fade out, untouched', () => {
    // A song of 300 frames under 301: laid naively the last repeat would be 31 frames, too short for a 30-frame crossfade in plus an 18-frame fade out.
    const pieces = bedPieces({ songFrames: 300, start: 0, end: 301, fps: FPS })
    expect(pieces).toHaveLength(2)
    const [before, last] = pieces
    // Still covered with no gap, the overlap still exactly the repeat overlap, the end still the end, no piece longer than the song.
    expect(before.start + before.duration - last.start).toBe(OVERLAP)
    expect(last.start + last.duration).toBe(301)
    expect(pieces.every((p) => p.inPoint + p.duration <= 300)).toBe(true)
    expect(last.duration).toBeGreaterThanOrEqual(OVERLAP + FADE_OUT + 1)
    // So audioFade's clipFades shrinks neither fade: the join is the matched crossfade, the tail the Director's fade out.
    const asClips = pieces.map((p, i) => clip({ id: `p${i}`, trackId: 'a', ...p }))
    const lastFades = fadesWithNeighbours(asClips[1], asClips[0], null)
    expect(clipFades({ ...asClips[1], ...lastFades })).toEqual({ in: OVERLAP, out: FADE_OUT })
    expect(clipFades({ ...asClips[0], ...fadesWithNeighbours(asClips[0], null, asClips[1]) }).out).toBe(OVERLAP)
  })

  it('fades never take the whole of a short clip', () => {
    const [only] = bedPieces({ songFrames: 600, start: 0, end: 10, fps: FPS })
    expect(only).toMatchObject({ duration: 10, fadeIn: 9, fadeOut: 9 })
    expect(clipFades(only)).toEqual({ in: 5, out: 5 })
  })
})

describe('music of the project’s own (hasOwnMusic)', () => {
  const audio = (id: string, over: Partial<Track> = {}): Track => ({ id, kind: 'audio', name: id, muted: false, hidden: false, locked: false, ...over })
  const withTracks = (clips: Clip[], tracks: Track[]): Project => {
    const p = project(clips)
    return { ...p, tracks: [...p.tracks.filter((t) => t.kind === 'video'), ...tracks] }
  }

  it('any clip on a track marked to duck, whatever its length', () => {
    expect(hasOwnMusic(withTracks([clip({ id: 's', assetId: 'song', trackId: 'x', duration: 30 })], [audio('x', { duck: true })]))).toBe(true)
  })

  it('a clip longer than four seconds on a plain audio track; not a sound effect, not speech, not a video’s own sound, not this step’s own', () => {
    const tracks = [audio('a1'), audio('vo', { dialogue: true })]
    expect(hasOwnMusic(withTracks([clip({ id: 'long', assetId: 'song', trackId: 'a1', duration: 5 * FPS })], tracks))).toBe(true)
    expect(hasOwnMusic(withTracks([clip({ id: 'hit', assetId: 'song', trackId: 'a1', duration: 4 * FPS })], tracks))).toBe(false)
    expect(hasOwnMusic(withTracks([clip({ id: 'said', assetId: 'song', trackId: 'vo', duration: 60 * FPS })], tracks))).toBe(false)
    expect(hasOwnMusic(withTracks([clip({ id: 'talk', duration: 60 * FPS })], tracks))).toBe(false)
    expect(
      hasOwnMusic(withTracks([clip({ id: 'ours', assetId: 'song', trackId: 'x', duration: 60 * FPS, generatedBy: { rule: MUSIC_RULE, reason: 'r' } })], [audio('x', { duck: true })]))
    ).toBe(false)
  })

  it('a graphic’s own sound is not music, however long (a pack’s whoosh past four seconds)', () => {
    const p = withTracks([clip({ id: 'whoosh', assetId: 'song', trackId: 'a1', duration: 6 * FPS, forGraphic: 'g1' })], [audio('a1')])
    // MUTATION (the forGraphic clause removed): card 1's own graphics step would turn its music step into 'own'.
    expect(hasOwnMusic(p)).toBe(false)
    // The same clip with no graphic behind it is still the owner's music.
    expect(hasOwnMusic(withTracks([clip({ id: 'whoosh', assetId: 'song', trackId: 'a1', duration: 6 * FPS })], [audio('a1')]))).toBe(true)
  })

  it('a clip a card placed is not music of the owner’s, though it is a long sound on a plain audio track (a talk saved as a sound file)', () => {
    const p = withTracks([clip({ id: 'card', assetId: 'song', trackId: 'a1', duration: 30 * FPS })], [audio('a1')])
    expect(hasOwnMusic(p, ['card'])).toBe(false)
    // The same clip NOT placed by a card is still the owner's music.
    expect(hasOwnMusic(p)).toBe(true)
    expect(hasOwnMusic(p, ['another'])).toBe(true)
  })
})

describe('laying the song (layMusic)', () => {
  it('lays the song under the card’s clip on a new lane of its own, marked to duck, at the music level, the project no longer', () => {
    const p = project([clip({ id: 'card1', start: 0, duration: 900 })])
    const out = layMusic(p, { asset: SONG, placed: ['card1'], newId })
    expect(out.kind).toBe('laid')
    const lane = out.project.tracks.find((t) => t.name === MUSIC_LANE_NAME)!
    expect(lane).toMatchObject({ kind: 'audio', duck: true })
    // A new track: the empty project's a1 and a2 are not taken, and are still there unmarked.
    expect(p.tracks.some((t) => t.id === lane.id)).toBe(false)
    expect(out.project.tracks.filter((t) => t.kind === 'audio' && t.id !== lane.id).every((t) => !t.duck)).toBe(true)
    // The export and the preview both read the lane as music, so both duck it.
    expect(audioRole(lane)).toBe('music')
    const ours = musicClips(out.project)
    expect(ours.map((c) => [c.start, c.duration, c.inPoint])).toEqual([[0, 600, 0], [570, 330, 0]])
    for (const c of ours) {
      expect(c).toMatchObject({ trackId: lane.id, assetId: 'song', volume: MUSIC_LEVEL, generatedBy: { rule: MUSIC_RULE } })
    }
    expect(projectDuration(out.project)).toBe(projectDuration(p))
    // Nothing else moved.
    expect(out.project.clips.filter((c) => c.generatedBy?.rule !== MUSIC_RULE)).toEqual(p.clips)
  })

  it('runs from the first card clip to the last, never under the owner’s other clips', () => {
    const p = project([clip({ id: 'own', start: 0, duration: 300 }), clip({ id: 'card1', start: 300, duration: 300 }), clip({ id: 'tail', start: 600, duration: 150 })])
    const out = layMusic(p, { asset: SONG, placed: ['card1'], newId })
    const ours = musicClips(out.project)
    expect(ours[0].start).toBe(300)
    expect(Math.max(...ours.map((c) => c.start + c.duration))).toBe(600)
  })

  it('a second card: cleared and laid again to the new end, on the same lane, in one change', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 450 })]), { asset: SONG, placed: ['card1'], newId })
    const laid = [bedSignature(musicClips(one.project))]
    const p = { ...one.project, clips: [...one.project.clips, clip({ id: 'card2', start: 450, duration: 900 })] }
    const two = layMusic(p, { asset: SONG, placed: ['card1', 'card2'], laid, newId })
    expect(two.kind).toBe('again')
    const ours = musicClips(two.project)
    expect(ours[0].start).toBe(0)
    expect(Math.max(...ours.map((c) => c.start + c.duration))).toBe(1350)
    // The first card's music is gone, not stacked under the new: one lane, one set.
    expect(new Set(ours.map((c) => c.trackId)).size).toBe(1)
    expect(ours.map((c) => c.id).some((id) => musicClips(one.project).some((o) => o.id === id))).toBe(false)
    expect(two.project.tracks.filter((t) => t.name === MUSIC_LANE_NAME)).toHaveLength(1)
    expect(projectDuration(two.project)).toBe(1350)
  })

  it('laid again with nothing to change (the clips it covers are the same) is the same project: no undo step', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 450 })]), { asset: SONG, placed: ['card1'], newId })
    const again = layMusic(one.project, { asset: SONG, placed: ['card1'], laid: [bedSignature(musicClips(one.project))], newId })
    expect(again.kind).toBe('again')
    expect(again.project).toBe(one.project)
  })

  it('a project with music of its own keeps its sound exactly as it is', () => {
    const p = project([clip({ id: 'card1', start: 0, duration: 450 }), clip({ id: 'theirs', assetId: 'song', trackId: 'a1', start: 0, duration: 300 })])
    const out = layMusic(p, { asset: SONG, placed: ['card1'], newId })
    expect(out.kind).toBe('own')
    expect(out.project).toBe(p)
  })

  it('music this step laid and the owner changed — its level, a trim, a move — is left as they made it', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 900 })]), { asset: SONG, placed: ['card1'], newId })
    const laid = [bedSignature(musicClips(one.project))]
    const first = musicClips(one.project)[0]
    const changes: ((c: Clip) => Clip)[] = [
      (c) => ({ ...c, volume: 0.6 }),
      (c) => ({ ...c, duration: c.duration - 15 }),
      (c) => ({ ...c, start: c.start + 15, inPoint: c.inPoint + 15, duration: c.duration - 15 }),
      (c) => ({ ...c, keyframes: { volume: [{ frame: 0, value: 1 }] } }) as unknown as Clip
    ]
    for (const change of changes) {
      const p = { ...one.project, clips: [...one.project.clips.map((c) => (c.id === first.id ? change(c) : c)), clip({ id: 'card2', start: 900, duration: 300 })] }
      const out = layMusic(p, { asset: SONG, placed: ['card1', 'card2'], laid, newId })
      expect(out.kind, String(change)).toBe('changed')
      expect(out.project).toBe(p)
    }
    // Moved as a whole: still the shape this step lays, but not what it laid.
    const moved = { ...one.project, clips: one.project.clips.map((c) => (c.generatedBy?.rule === MUSIC_RULE ? { ...c, start: c.start + 30 } : c)) }
    expect(bedState(moved, laid).kind).toBe('changed')
    // With no memory of what was laid (another session), a changed level is still told apart by the shape alone.
    expect(bedState({ ...one.project, clips: one.project.clips.map((c) => (c.id === first.id ? { ...c, volume: 0.6 } : c)) }).kind).toBe('changed')
  })

  it('music on a lane the owner LOCKED is left as it is: nothing cleared from the locked lane, no second lane added', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 450 })]), { asset: SONG, placed: ['card1'], newId })
    const laid = [bedSignature(musicClips(one.project))]
    const lane = musicClips(one.project)[0].trackId
    const locked = { ...one.project, tracks: one.project.tracks.map((t) => (t.id === lane ? { ...t, locked: true } : t)) }
    // Remembered or not (this session's memory, or another session's bed), a locked lane is the owner's.
    expect(bedState(locked, laid).kind).toBe('changed')
    expect(bedState(locked).kind).toBe('changed')
    const p = { ...locked, clips: [...locked.clips, clip({ id: 'card2', start: 450, duration: 300 })] }
    const two = layMusic(p, { asset: SONG, placed: ['card1', 'card2'], laid, newId })
    expect(two.kind).toBe('changed')
    expect(two.project).toBe(p)
    expect(two.project.tracks.filter((t) => t.name === MUSIC_LANE_NAME)).toHaveLength(1)
    // Unlocked again, the same bed is this step's own once more (the lock alone made it the owner's).
    expect(bedState(one.project, laid).kind).toBe('ours')
  })

  it('an undo back to an earlier version this step laid still counts as its own', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 450 })]), { asset: SONG, placed: ['card1'], newId })
    const p2 = { ...one.project, clips: [...one.project.clips, clip({ id: 'card2', start: 450, duration: 300 })] }
    const two = layMusic(p2, { asset: SONG, placed: ['card1', 'card2'], laid: [bedSignature(musicClips(one.project))], newId })
    const laid = [bedSignature(musicClips(one.project)), bedSignature(musicClips(two.project))]
    expect(bedState(one.project, laid)).toMatchObject({ kind: 'ours', remembered: true })
  })

  it('music this step laid in an earlier session (nothing remembered) that starts earlier keeps its start, and runs to the new end', () => {
    const one = layMusic(project([clip({ id: 'old', start: 0, duration: 450 })]), { asset: SONG, placed: ['old'], newId })
    const p = { ...one.project, clips: [...one.project.clips, clip({ id: 'card2', start: 450, duration: 300 })] }
    // Only the new card's record: the old card's is gone with the session.
    const out = layMusic(p, { asset: SONG, placed: ['card2'], newId })
    expect(out.kind).toBe('again')
    const ours = musicClips(out.project)
    expect(ours[0].start).toBe(0)
    expect(Math.max(...ours.map((c) => c.start + c.duration))).toBe(750)
  })

  it('no free lane and no room for another track: nothing changes', () => {
    const base = project([clip({ id: 'card1', start: 0, duration: 450 })])
    const tracks: Track[] = [...base.tracks]
    while (tracks.length < MAX_TRACKS) tracks.push({ id: `v${tracks.length + 10}`, kind: 'video', name: 'V', muted: false, hidden: false, locked: false })
    const full = { ...base, tracks }
    const out = layMusic(full, { asset: SONG, placed: ['card1'], newId })
    expect(out.kind).toBe('no-room')
    expect(out.project).toBe(full)
  })

  it('a lane named for the music, free, is used rather than a new one; a locked one is not', () => {
    const base = project([clip({ id: 'card1', start: 0, duration: 450 })])
    const named: Track = { id: 'mine', kind: 'audio', name: MUSIC_LANE_NAME, muted: false, hidden: false, locked: false }
    const out = layMusic({ ...base, tracks: [...base.tracks, named] }, { asset: SONG, placed: ['card1'], newId })
    expect(musicClips(out.project).every((c) => c.trackId === 'mine')).toBe(true)
    expect(out.project.tracks.find((t) => t.id === 'mine')?.duck).toBe(true)
    const locked = layMusic({ ...base, tracks: [...base.tracks, { ...named, locked: true }] }, { asset: SONG, placed: ['card1'], newId })
    expect(musicClips(locked.project).every((c) => c.trackId !== 'mine')).toBe(true)
  })

  it('a card of the owner’s SOUND file into a new project: the song is laid, and the card’s track is marked as speech so the song steps back under the talk', () => {
    // A recorded talk (a sound file) lands on the empty project's first audio track (store: placeAssetRange -> buildTrack 'audio').
    const talk = song('talk-mp3', 120, '/media/talk.mp3')
    const base = project([clip({ id: 'card', assetId: talk.id, trackId: 'a1', start: 0, duration: 30 * FPS })])
    const p = { ...base, assets: [...base.assets, talk] }
    expect(audioRole(p.tracks.find((t) => t.id === 'a1')!)).toBe('other')
    const out = layMusic(p, { asset: SONG, placed: ['card'], newId })
    expect(out.kind).toBe('laid')
    const a1 = out.project.tracks.find((t) => t.id === 'a1')!
    expect(a1.dialogue).toBe(true)
    expect(audioRole(a1)).toBe('dialogue')
    // The song is on a lane of its own, not the talk's, and that lane is the music.
    const ours = musicClips(out.project)
    expect(ours.length).toBeGreaterThan(0)
    expect(ours.every((c) => c.trackId !== 'a1')).toBe(true)
    expect(audioRole(out.project.tracks.find((t) => t.id === ours[0].trackId)!)).toBe('music')
    // Nothing else changed on the other tracks.
    expect(out.project.tracks.filter((t) => t.id !== 'a1' && t.id !== ours[0].trackId)).toEqual(p.tracks.filter((t) => t.id !== 'a1'))
    // A second card of it, after: laid again, the talk still speech, its line not 'own'.
    const p2 = { ...out.project, clips: [...out.project.clips, clip({ id: 'card2', assetId: talk.id, trackId: 'a1', start: 30 * FPS, duration: 20 * FPS })] }
    const two = layMusic(p2, { asset: SONG, placed: ['card', 'card2'], laid: [bedSignature(musicClips(out.project))], newId })
    expect(two.kind).toBe('again')
    expect(Math.max(...musicClips(two.project).map((c) => c.start + c.duration))).toBe(50 * FPS)
  })

  it('music that is not laid leaves the card’s track as it is (own music: nothing marked)', () => {
    const talk = song('talk-mp3', 120, '/media/talk.mp3')
    const base = project([clip({ id: 'card', assetId: talk.id, trackId: 'a1', duration: 30 * FPS }), clip({ id: 'theirs', assetId: 'song', trackId: 'a2', duration: 30 * FPS })])
    const out = layMusic({ ...base, assets: [...base.assets, talk] }, { asset: SONG, placed: ['card'], newId })
    expect(out.kind).toBe('own')
    expect(out.project.tracks.find((t) => t.id === 'a1')?.dialogue).toBeUndefined()
  })

  it('a track named for the music that holds clips of the owner’s is not taken (marking it to duck would make them music)', () => {
    const base = project([clip({ id: 'card1', start: 300, duration: 450 }), clip({ id: 'hit', assetId: 'song', trackId: 'mine', start: 0, duration: 2 * FPS })])
    const named: Track = { id: 'mine', kind: 'audio', name: MUSIC_LANE_NAME, muted: false, hidden: false, locked: false }
    const out = layMusic({ ...base, tracks: [...base.tracks, named] }, { asset: SONG, placed: ['card1'], newId })
    expect(out.kind).toBe('laid')
    expect(musicClips(out.project).every((c) => c.trackId !== 'mine')).toBe(true)
    expect(out.project.tracks.find((t) => t.id === 'mine')?.duck).toBeUndefined()
  })

  it('a change to ANY field of a laid clip — even one this step never writes, such as a voice — counts as changed by hand', () => {
    const one = layMusic(project([clip({ id: 'card1', start: 0, duration: 450 })]), { asset: SONG, placed: ['card1'], newId })
    const laid = [bedSignature(musicClips(one.project))]
    const first = musicClips(one.project)[0]
    const voiced = { ...one.project, clips: one.project.clips.map((c) => (c.id === first.id ? { ...c, voice: { id: 'radio' as const } } : c)) }
    expect(bedState(voiced, laid).kind).toBe('changed')
    // The signature does not depend on key order or on the ids.
    const reordered = musicClips(one.project).map((c) => Object.fromEntries(Object.entries(c).reverse()) as unknown as Clip).map((c) => ({ ...c, id: `${c.id}x` }))
    expect(bedSignature(reordered)).toBe(laid[0])
  })

  it('no placed clip on the timeline: nothing', () => {
    const p = project([clip({ id: 'own', start: 0, duration: 450 })])
    expect(layMusic(p, { asset: SONG, placed: ['gone'], newId })).toMatchObject({ kind: 'nothing', project: p })
  })
})

describe('the choice', () => {
  it('starts Off; a record keeps a copy of the song, or null', () => {
    expect(MUSIC_OFF).toEqual({ song: null, known: null })
    const s = { path: '/music/a.mp3', name: 'a.mp3', durationMs: 20_000 }
    const kept = frozenSong(s)
    expect(kept).toEqual(s)
    expect(kept).not.toBe(s)
    expect(frozenSong(null)).toBeNull()
    expect(frozenSong(undefined)).toBeNull()
  })

  it('only a sound file with sound in it and a length is a song', () => {
    expect(songUsable(song('s', 3))).toBe(true)
    expect(songUsable(video('v', 3))).toBe(false)
    expect(songUsable({ ...song('s', 3), hasAudio: false })).toBe(false)
    expect(songUsable({ ...song('s', 3), durationFrames: 0 })).toBe(false)
    expect(songUsable(undefined)).toBe(false)
  })

  it('finds the song already in the project by the path the owner chose, either slash', () => {
    const p = project([], { assets: [song('s', 3, 'C:\\Music\\Bride 5:30pm.mp3')] })
    expect(songAsset(p, 'C:/Music/Bride 5:30pm.mp3')?.id).toBe('s')
    expect(songAsset(p, '/elsewhere.mp3')).toBeUndefined()
  })

  it('the chip’s name: whole when short, cut in the middle when long, never splitting a letter from its accent', () => {
    expect(chipName('song.mp3')).toBe('song.mp3')
    const cut = chipName('our first dance at the lake, final mix.mp3')
    expect(cut).toContain('…')
    expect(Array.from(cut)).toHaveLength(MUSIC_NAME_MAX)
    expect(cut.startsWith('our fir')).toBe(true)
    expect(cut.endsWith('ix.mp3')).toBe(true)
    // "e" + a combining acute is one character as a person counts it.
    const accented = `cafe\u0301 ${'x'.repeat(20)}`
    const head = chipName(accented).split('…')[0]
    expect(head).toBe('cafe\u0301 xx')
  })
})

describe('the step’s lines', () => {
  it('each outcome its own fixed line, never an error’s text', () => {
    expect(musicStepLine('laid')).toEqual({ state: 'done', text: STEP_TEXT.musicLaid })
    expect(musicStepLine('again')).toEqual({ state: 'done', text: STEP_TEXT.musicAgain })
    expect(musicStepLine('own')).toEqual({ state: 'skipped', text: STEP_TEXT.musicOwn })
    expect(musicStepLine('changed')).toEqual({ state: 'skipped', text: STEP_TEXT.musicChanged })
    expect(musicStepLine('no-room')).toEqual({ state: 'failed', text: STEP_TEXT.musicNoRoom })
    expect(musicStepLine('nothing')).toEqual({ state: 'skipped', text: STEP_TEXT.clipGone })
    // Plain words: none of the trade's.
    for (const text of [STEP_TEXT.musicOff, STEP_TEXT.musicLaid, STEP_TEXT.musicAgain, STEP_TEXT.musicOwn, STEP_TEXT.musicChanged, STEP_TEXT.musicNoRoom, STEP_TEXT.musicUnreadable, STEP_TEXT.musicFailed]) {
      expect(text).not.toMatch(/\b(bed|duck|sidechain|anchor|ripple|override|foldout|JSON|sidecar)\b/i)
    }
  })
})
