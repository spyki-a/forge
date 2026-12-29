import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { MediaAsset } from '@shared/timeline'
import { TRANSITIONS } from '@shared/transitions/registry'

/*
 * The harness page's states of the Beat sync tile with videos in it: each is
 * reached through the page's own bridge and the app's own build, and shows the
 * line it is there for. What the page draws its files with (a canvas and its
 * recorder) is a stand-in: this suite has no page.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  return { ...real, useEditor: Object.assign((select: (s: unknown) => unknown) => select(store.getState()), { ...store }) }
})
vi.mock('../../src/renderer/src/components/MusicRange', () => ({ MusicRange: () => null }))

const canvas = { width: 0, height: 0, getContext: () => new Proxy({ createLinearGradient: () => ({ addColorStop: () => undefined }) }, { get: (had, key) => (key in had ? had[key as never] : () => undefined), set: () => true }), toBlob: (done: (b: Blob) => void) => done(new Blob(['x'])), captureStream: () => ({}) }
class Recorder {
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start(): void {}
  stop(): void {
    this.ondataavailable?.({ data: new Blob(['x']) })
    this.onstop?.()
  }
}

let shown: () => string
let states: typeof import('../../src/renderer/src/harness/reelStates')
let editor: typeof import('../../src/renderer/src/store')['useEditor']

beforeEach(async () => {
  vi.stubGlobal('document', { createElement: () => ({ ...canvas }), addEventListener: () => undefined })
  vi.stubGlobal('MediaRecorder', Recorder)
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined, location: { href: 'http://localhost/', search: '' } })
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const bridge = await import('../../src/renderer/src/harness/bridge')
  bridge.installHarnessBridge()
  states = await import('../../src/renderer/src/harness/reelStates')
  editor = (await import('../../src/renderer/src/store')).useEditor
  const { useCatalog } = await import('../../src/renderer/src/catalog')
  useCatalog.setState({ transitions: TRANSITIONS } as never)
  const { BeatSync } = await import('../../src/renderer/src/components/tools/BeatSync')
  editor.setState(editor.getInitialState(), true)
  shown = () => renderToStaticMarkup(createElement(BeatSync)).replace(/<[^>]+>/g, '\n').replace(/&#x27;/g, "'").replace(/\n+/g, '\n')
})
afterEach(async () => {
  await states.endReel()
  editor.setState(editor.getInitialState(), true)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const SONG: MediaAsset = { id: 'census-song', path: 'blob:song', name: 'census song', kind: 'audio', durationFrames: 900, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 1 }

describe('the states of the harness page', () => {
  it.each<[string, import('../../src/renderer/src/harness/reelStates').ReelFace, RegExp[]]>([
    ['videos', { videos: [{ seconds: 14 }, { seconds: 32, tall: true }, { seconds: 9 }, { seconds: 61 }] }, [/all 4 videos in Upload/, /About 2 seconds a piece/, /0:14/]],
    ['mixed', { videos: [{ seconds: 95 }, { seconds: 14 }, { seconds: 32, tall: true }], photos: 9, talks: 1, press: [2, 3, 3] }, [/9 photos and 1 video, in the order of their numbers/, /Somebody talks in 1 of your videos/]],
    ['out', { videos: [{ seconds: 14 }, { seconds: 32 }], photos: 3, out: true }, [/Nothing is in your reel/, /every picture is taken out/]],
    ['heard', { videos: [{ seconds: 14 }, { seconds: 32 }, { seconds: 9 }], under: 2 }, [/2 clips on your timeline are heard under the reel\. Mute them to hear only the song\.\nMute them/]],
    ['short', { videos: [{ seconds: 9 }, { seconds: 0.5 }], photos: 1 }, [/1 video is too short to use/, /so some pictures come again/]],
    ['long', { videos: [{ seconds: 260 }, { seconds: 100, big: true }, { seconds: 120, big: true }], pace: 'calm' }, [/longer than 3 minutes/, /Looking through 2 of your 3 videos takes about 1 minute, once each time you open 3dit/]],
    ['looking', { videos: [{ seconds: 14 }, { seconds: 32 }, { seconds: 9 }], look: 'wait', build: 'looking' }, [/Building\nStop/, /looking through video \d of 3/]],
    ['built', { videos: [{ seconds: 14 }, { seconds: 32, tall: true }, { seconds: 25 }], photos: 3, build: 'done' }, [/shots placed/, /The biggest hit is at\s+0:2[34]/, /To show another moment/, /Rebuild\nClear/]],
    ['no-beat', { videos: [{ seconds: 40 }, { seconds: 32 }], beat: 'no-beat', look: 'fail', build: 'done' }, [/no steady beat/, /2 videos could not be looked through/]],
    ['many', { videos: [{ seconds: 20 }, { seconds: 30 }, { seconds: 15 }], photos: 100, build: 'done' }, [/3 of 3 videos and \d+ of 100 photos are in it\. Choose Fast to fit more\./]]
  ])('%s', async (_name, face, lines) => {
    await states.setReel(face, SONG)
    const text = shown()
    for (const line of lines) expect(text).toMatch(line)
  })
})
