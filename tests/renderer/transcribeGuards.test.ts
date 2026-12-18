import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditor, NO_SOUND_NOTICE } from '../../src/renderer/src/store'
import { emptyProject, hasSound, type MediaAsset } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'

/*
 * The store's half of two fine-tuning Round 6 fixes.
 *
 * Item 12: Transcribe for a file with no sound (a picture, a silent screen
 * recording) is refused with one plain info notice, before anything is sent
 * to the AI helper; `hasSound` is the one rule, shared with the pool and the
 * Transcript tile.
 *
 * Item 9: a progress message for a file arrives only while its job runs; one
 * that arrives after `transcribeAsset` ended (main's 'asr:progress' racing the
 * answer) must not bring the job back, or the tile would show a spinning
 * "Transcribing…" with a Stop that stops nothing.
 *
 * window.forge is a stub; every file is made up.
 */

const VIDEO: MediaAsset = {
  id: 'v',
  path: '/made-up/talk.mp4',
  name: 'talk.mp4',
  kind: 'video',
  durationFrames: 300,
  width: 1920,
  height: 1080,
  fps: 30,
  hasVideo: true,
  hasAudio: true,
  size: 1
}
const SILENT: MediaAsset = { ...VIDEO, id: 'silent', path: '/made-up/screen.mov', name: 'screen.mov', hasAudio: false }
const PHOTO: MediaAsset = { ...VIDEO, id: 'photo', path: '/made-up/p.jpg', name: 'p.jpg', kind: 'image', fps: null, hasAudio: false }
const MUSIC: MediaAsset = { ...VIDEO, id: 'song', path: '/made-up/song.mp3', name: 'song.mp3', kind: 'audio', hasVideo: false, width: null, height: null }

const WORDS: Transcript = {
  assetId: 'v',
  language: 'en',
  model: 'test',
  durationMs: 500,
  words: [{ index: 0, text: 'zor', startMs: 0, endMs: 500, confidence: 0.9 }],
  segments: [{ id: 's0', startMs: 0, endMs: 500, text: 'zor', wordStart: 0, wordEnd: 0 }]
}

let sent: string[] = []
let answer: { promise: Promise<Transcript>; resolve: (t: Transcript) => void }

function held(): { promise: Promise<Transcript>; resolve: (t: Transcript) => void } {
  let resolve!: (t: Transcript) => void
  const promise = new Promise<Transcript>((r) => (resolve = r))
  return { promise, resolve }
}

const state = () => useEditor.getState()

beforeEach(() => {
  sent = []
  answer = held()
  vi.stubGlobal('window', {
    forge: {
      transcribe: (request: { assetId: string }) => {
        sent.push(request.assetId)
        return answer.promise
      },
      cancelTranscribe: async () => undefined
    }
  })
  useEditor.setState({ ...useEditor.getInitialState(), notices: [], project: { ...emptyProject(), assets: [VIDEO, SILENT, PHOTO, MUSIC] } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('hasSound', () => {
  it('is true for a video with sound and for music, false for a photo and a silent video', () => {
    // MUTATION (`asset.kind !== 'image'` alone, as the pool's caption button read): the silent video fails.
    expect([PHOTO, SILENT, VIDEO, MUSIC].map((a) => [a.id, hasSound(a)])).toEqual([
      ['photo', false],
      ['silent', false],
      ['v', true],
      ['song', true]
    ])
    // A picture is never "with sound", whatever its record says.
    expect(hasSound({ kind: 'image', hasAudio: true })).toBe(false)
  })
})

describe('Transcribe for a file with no sound', () => {
  it('a silent video: one plain info notice, and nothing is sent to the AI helper', async () => {
    // MUTATION (the guard back to `asset.kind === 'image'`): the silent video is sent, and this fails.
    expect(await state().transcribeAsset('silent')).toBe('refused')
    expect(sent).toEqual([])
    expect(state().transcribing).toEqual({})
    expect(state().notices.map((n) => [n.text, n.tone])).toEqual([[NO_SOUND_NOTICE, 'info']])
  })

  it('a photo: the same notice, the same nothing', async () => {
    expect(await state().transcribeAsset('photo')).toBe('refused')
    expect(sent).toEqual([])
    expect(state().notices.map((n) => n.text)).toEqual([NO_SOUND_NOTICE])
  })

  it('a video with sound and music are sent as before', async () => {
    const one = state().transcribeAsset('v')
    expect(sent).toEqual(['v'])
    answer.resolve(WORDS)
    expect(await one).toBe('done')
    answer = held()
    const two = state().transcribeAsset('song')
    expect(sent).toEqual(['v', 'song'])
    answer.resolve({ ...WORDS, assetId: 'song' })
    expect(await two).toBe('done')
    expect(state().notices.map((n) => n.text)).not.toContain(NO_SOUND_NOTICE)
  })
})

describe('a progress message after the job ended', () => {
  it('updates the job while it runs, and adds nothing once it has ended', async () => {
    const run = state().transcribeAsset('v')
    expect(state().transcribing.v).toEqual({ progress: null })
    state().setTranscribeProgress('v', 0.25, 'made-up message')
    expect(state().transcribing.v).toEqual({ progress: 0.25, message: 'made-up message' })
    answer.resolve(WORDS)
    await run
    expect(state().transcribing).toEqual({})
    // MUTATION (setTranscribeProgress writes whether or not the job is there, as before): fails here.
    state().setTranscribeProgress('v', 0.9)
    expect(state().transcribing).toEqual({})
    // Nor for a file that never ran.
    state().setTranscribeProgress('song', 0.5)
    expect(state().transcribing).toEqual({})
  })
})
