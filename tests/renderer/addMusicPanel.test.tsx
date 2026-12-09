import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { MUSIC_HELD_LINE, MUSIC_NO_TRACK_LINE } from '@shared/edit/addMusic'

/*
 * Beat sync's line under Add music (shared/edit/addMusic.ts): drawn while the
 * last song Add music chose is in the media only, and gone with the button
 * once a song is on an audio track (the range is shown there then).
 *
 * Rendered to static markup over the REAL store's state (the store mocked to
 * a plain selector, as tests/renderer/mediaPool.test.tsx does).
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { BeatSync } = await import('../../src/renderer/src/components/tools/BeatSync')

const html = (): string => renderToStaticMarkup(createElement(BeatSync))

const SONG: MediaAsset = {
  id: 'song', path: '/media/song.mp3', name: 'song.mp3', kind: 'audio', durationFrames: 900,
  width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 1
}
const ROOM_TONE: MediaAsset = { ...SONG, id: 'tone', path: '/media/tone.wav', name: 'tone.wav', hasAudio: false }
const onA1: Clip = {
  id: 'c', assetId: 'song', trackId: 'a1', start: 0, duration: 900, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}

describe('Beat sync’s Add music line', () => {
  it('is drawn under Add music for each reason, and not with nothing to say', () => {
    useEditor.setState({ ...useEditor.getInitialState(), project: emptyProject(), addMusicNote: null })
    expect(html()).not.toContain('data-add-music-note')
    // The timeline Add music met: a clip with no sound on A1, the song in the media.
    useEditor.setState({ project: { ...emptyProject(), assets: [SONG, ROOM_TONE], clips: [{ ...onA1, assetId: 'tone' }] }, addMusicNote: { reason: 'held', assetId: 'song' } })
    const held = html()
    expect(held).toContain(`<p data-add-music-note="" class="text-[10.5px] leading-snug text-ink-600">${MUSIC_HELD_LINE}</p>`)
    // Under the button it is about.
    expect(held.indexOf('Add music</button>')).toBeLessThan(held.indexOf(MUSIC_HELD_LINE))
    const bare = emptyProject()
    useEditor.setState({ project: { ...bare, tracks: bare.tracks.filter((t) => t.kind !== 'audio'), assets: [SONG] }, addMusicNote: { reason: 'no-track', assetId: 'song' } })
    expect(html()).toContain(MUSIC_NO_TRACK_LINE)
  })

  it('is not drawn once its reason no longer holds: an audio track added after "no audio track"', () => {
    useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets: [SONG] }, addMusicNote: { reason: 'no-track', assetId: 'song' } })
    expect(html()).not.toContain('data-add-music-note')
    expect(html()).toContain('Add music</button>')
  })

  it('goes with the button once a song is on an audio track', () => {
    useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets: [SONG], clips: [onA1] }, addMusicNote: { reason: 'held', assetId: 'song' } })
    const shown = html()
    expect(shown).not.toContain('Add music</button>')
    expect(shown).not.toContain(MUSIC_HELD_LINE)
  })
})
