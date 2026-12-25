import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { GRID_RULE } from '@shared/automation/grid'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { REEL_RULE } from '@shared/automation/reel'
import { STRIP_RULE } from '@shared/automation/strips'
import type { SidecarStatus } from '@shared/sidecar/status'
import {
  REEL_BEATS_NO_HELPER,
  REEL_BEATS_UNREAD,
  TILE_BEATS_NONE,
  TILE_BEATS_NO_HELPER,
  TILE_BEATS_UNREAD,
  reelBeatsLine,
  tileBeatsLine,
  useEditor
} from '../../src/renderer/src/store'

/**
 * The tools that ask a song for its beats, when the ask fails (docs/BETA.md
 * R1): a fresh install has no AI helper, and main's 'audio:beats' rejects with
 * Electron's wrapping round its error. Before, each of these showed that text
 * in a red toast and built nothing.
 *
 * - Grid split and Strip flashes do not need beats (a grid on an even cadence
 *   is still the effect): they are built, and the toast says why they are
 *   not on the beat.
 * - Beat sync's reel and One photo cut on nothing but the beats: nothing is
 *   built, and the toast says what to do, in plain words.
 *
 * Either way the error's own text — the channel, "Error", the folder with the
 * person's name in it — never reaches the screen. Direct's case is in
 * directStore.test.ts.
 */

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})

const SONG: MediaAsset = {
  id: 'song', path: '/Users/someone/Music/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 30 * 30, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 10
}

const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const RAW = "Error invoking remote method 'audio:beats': Error: The AI helper is not installed (/Users/someone/Library/forge)"

let asked: string[] = []

beforeEach(() => {
  asked = []
  vi.stubGlobal('window', {
    forge: {
      analyseBeats: async (path: string) => {
        asked.push(path)
        throw new Error(RAW)
      }
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [photo('a'), photo('b'), photo('c'), SONG],
      clips: [clip('clip-a', 'a', 'v1', 0, 150), clip('clip-b', 'b', 'v1', 150, 150), clip('clip-song', 'song', 'a1', 0, 30 * 30)]
    },
    selectedClipId: 'clip-a',
    selectedClipIds: ['clip-a'],
    playhead: 0,
    past: [],
    future: [],
    notices: [],
    reelBuilding: false,
    gridBuilding: false,
    stripsBuilding: false,
    onePhotoCaption: '',
    bakeParallax: async () => null,
    rebakeCarousel: async () => undefined,
    rebakeGraphic: async () => undefined
  })
})

afterEach(() => vi.unstubAllGlobals())

const made = (rule: string): Clip[] => useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === rule)
const notices = (): { text: string; tone: string }[] => useEditor.getState().notices.map((n) => ({ text: n.text, tone: n.tone }))

/**
 * No toast carries the error: not the channel, not "Error", not the folder with the person's name.
 * Its tone: built on an even pace is a result; nothing built is a failure, which stays (noticeTones.test.ts).
 */
function nothingRaw(tone: 'info' | 'error' = 'info'): void {
  expect(asked, 'the song was asked for its beats').toEqual([SONG.path])
  for (const n of notices()) {
    expect(n.tone, n.text).toBe(tone)
    expect(n.text).not.toMatch(/remote method|audio:beats|Error|not installed|someone/)
  }
}

describe('a song whose beats cannot be read', () => {
  it('Grid split is still built, from the music’s start on an even pace, and the toast says so', async () => {
    await useEditor.getState().buildGrid()
    expect(made(GRID_RULE).length).toBeGreaterThan(1)
    nothingRaw()
    expect(notices().some((n) => n.text.endsWith(`pieces from the music's start — ${TILE_BEATS_UNREAD}`)), JSON.stringify(notices())).toBe(true)
  })

  it('Strip flashes are still built on an even pace, and the toast says so', async () => {
    await useEditor.getState().buildStrips()
    expect(made(STRIP_RULE).length).toBeGreaterThan(0)
    nothingRaw()
    expect(notices().some((n) => n.text.endsWith(`flashes — ${TILE_BEATS_UNREAD}`)), JSON.stringify(notices())).toBe(true)
  })

  it('Beat sync builds nothing, and says what to do in plain words', async () => {
    const before = useEditor.getState().project
    await useEditor.getState().buildReel()
    expect(made(REEL_RULE)).toEqual([])
    expect(useEditor.getState().project).toBe(before)
    nothingRaw('error')
    expect(notices().map((n) => n.text)).toContain(REEL_BEATS_UNREAD)
    expect(useEditor.getState().reelBuilding).toBe(false)
  })

  it('One photo builds nothing, and says the same', async () => {
    const before = useEditor.getState().project
    await useEditor.getState().buildOnePhotoReel()
    expect(made(ONE_PHOTO_RULE)).toEqual([])
    expect(useEditor.getState().project).toBe(before)
    nothingRaw('error')
    expect(notices().map((n) => n.text)).toContain(REEL_BEATS_UNREAD)
  })

  it('a bridge that throws before it answers is the same as one that rejects', async () => {
    ;(window as unknown as { forge: Record<string, unknown> }).forge.analyseBeats = (path: string) => {
      asked.push(path)
      throw new Error(RAW)
    }
    await useEditor.getState().buildGrid()
    expect(made(GRID_RULE).length).toBeGreaterThan(1)
    nothingRaw()
  })
})

describe('the reel’s line says install only when the AI helper is not installed', () => {
  // Built as main sends them; only the state is read.
  const absent = { state: 'absent', offer: {} } as unknown as SidecarStatus
  const failed = { state: 'failed', error: 'x' } as unknown as SidecarStatus
  const ready = { state: 'ready', hello: { capabilities: [] } } as unknown as SidecarStatus

  it('by the status: absent says install; installed, failed or not yet known does not', () => {
    expect(reelBeatsLine(absent)).toBe(REEL_BEATS_NO_HELPER)
    expect(reelBeatsLine(failed)).toBe(REEL_BEATS_UNREAD)
    expect(reelBeatsLine(ready)).toBe(REEL_BEATS_UNREAD)
    expect(reelBeatsLine(null)).toBe(REEL_BEATS_UNREAD)
    expect(REEL_BEATS_UNREAD).not.toMatch(/install/i)
    expect(REEL_BEATS_NO_HELPER).toMatch(/Install it in Settings/)
  })

  it('Beat sync and One photo with no helper installed: the install line', async () => {
    useEditor.setState({ helperStatus: absent })
    try {
      await useEditor.getState().buildReel()
      expect(notices().map((n) => n.text)).toContain(REEL_BEATS_NO_HELPER)
      useEditor.setState({ notices: [] })
      await useEditor.getState().buildOnePhotoReel()
      expect(notices().map((n) => n.text)).toContain(REEL_BEATS_NO_HELPER)
    } finally {
      useEditor.setState({ helperStatus: null })
    }
  })

  it('a helper that is installed but read nothing: not told to install it', async () => {
    useEditor.setState({ helperStatus: failed })
    try {
      await useEditor.getState().buildReel()
      expect(notices().map((n) => n.text)).toContain(REEL_BEATS_UNREAD)
      expect(notices().map((n) => n.text)).not.toContain(REEL_BEATS_NO_HELPER)
    } finally {
      useEditor.setState({ helperStatus: null })
    }
  })
})

/*
 * The whole-group review: a song that was never read must not be said to have
 * no beats. The tiles' line is by what happened: read with too few beats
 * (NONE), not read (UNREAD), not read because the helper is not installed
 * (NO_HELPER). The tests above run with no status known (UNREAD).
 */
describe('the tiles’ line is true of the song', () => {
  const absent = { state: 'absent', offer: {} } as unknown as SidecarStatus

  it('tileBeatsLine: read means none found; unread says the helper, install only when absent', () => {
    expect(tileBeatsLine(false, absent)).toBe(TILE_BEATS_NONE)
    expect(tileBeatsLine(true, null)).toBe(TILE_BEATS_UNREAD)
    expect(tileBeatsLine(true, absent)).toBe(TILE_BEATS_NO_HELPER)
    expect(TILE_BEATS_UNREAD).not.toMatch(/install/i)
    expect(TILE_BEATS_NO_HELPER).toMatch(/Install it in Settings/)
    expect(new Set([TILE_BEATS_NONE, TILE_BEATS_UNREAD, TILE_BEATS_NO_HELPER]).size).toBe(3)
  })

  it('a song read with no beats: Grid split and Strip flashes say none were found', async () => {
    ;(window as unknown as { forge: Record<string, unknown> }).forge.analyseBeats = async (path: string) => {
      asked.push(path)
      return { bpm: 0, beats: [], downbeats: [], tiers: [], drops: [], buildups: [], sections: [], durationMs: 30_000 }
    }
    await useEditor.getState().buildGrid()
    expect(notices().some((n) => n.text.endsWith(`pieces from the music's start — ${TILE_BEATS_NONE}`)), JSON.stringify(notices())).toBe(true)
    useEditor.setState({ notices: [] })
    await useEditor.getState().buildStrips()
    expect(notices().some((n) => n.text.endsWith(`flashes — ${TILE_BEATS_NONE}`)), JSON.stringify(notices())).toBe(true)
  })

  it('with the AI helper not installed: the install line on both', async () => {
    useEditor.setState({ helperStatus: absent })
    try {
      await useEditor.getState().buildGrid()
      expect(notices().some((n) => n.text.endsWith(`pieces from the music's start — ${TILE_BEATS_NO_HELPER}`)), JSON.stringify(notices())).toBe(true)
      useEditor.setState({ notices: [] })
      await useEditor.getState().buildStrips()
      expect(notices().some((n) => n.text.endsWith(`flashes — ${TILE_BEATS_NO_HELPER}`)), JSON.stringify(notices())).toBe(true)
    } finally {
      useEditor.setState({ helperStatus: null })
    }
  })
})

describe('only the beats are caught: a later step that fails still says so', () => {
  it('One photo with beats read and a bake that breaks: the failure is shown, not the beats line', async () => {
    const beatMs = 500
    const beats = Array.from({ length: 60 }, (_, i) => i * beatMs)
    ;(window as unknown as { forge: Record<string, unknown> }).forge.analyseBeats = async () => ({
      bpm: 120, beats, downbeats: beats.filter((_, i) => i % 4 === 0), tiers: beats.map(() => 2), drops: [], buildups: [], sections: [], durationMs: 30_000
    })
    useEditor.setState({ bakeParallax: async () => { throw new Error('the bake broke') } })
    await useEditor.getState().buildOnePhotoReel()
    const shown = notices()
    expect(shown.some((n) => n.text.includes('the bake broke') && n.tone === 'error'), JSON.stringify(shown)).toBe(true)
    expect(shown.map((n) => n.text)).not.toContain(REEL_BEATS_UNREAD)
    expect(shown.map((n) => n.text)).not.toContain(REEL_BEATS_NO_HELPER)
  })
})

describe('the on-screen words', () => {
  it('say none of what a person should not have to read', () => {
    for (const text of [REEL_BEATS_UNREAD, REEL_BEATS_NO_HELPER, TILE_BEATS_NONE, TILE_BEATS_UNREAD, TILE_BEATS_NO_HELPER]) {
      expect(text).not.toMatch(/sidecar|grid|IPC|invoke|exit code|null|undefined|JSON|slot|fallback/i)
    }
  })
})
