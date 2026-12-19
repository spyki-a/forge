import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import type { SidecarStatus } from '@shared/sidecar/status'

/*
 * Beat sync's, One photo's and Grid split's tiles (POLISH.md Round 7, items 16
 * and 20), rendered to static markup over the REAL store's state (the store
 * mocked to a plain selector, as tests/renderer/addMusicPanel.test.tsx does).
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
const { OnePhoto } = await import('../../src/renderer/src/components/tools/OnePhoto')
const { GridSplit } = await import('../../src/renderer/src/components/tools/GridSplit')

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const SONG: MediaAsset = {
  id: 'song', path: '/media/song.mp3', name: 'song.mp3', kind: 'audio', durationFrames: 900,
  width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 1
}
const onA1: Clip = {
  id: 'c', assetId: 'song', trackId: 'a1', start: 0, duration: 900, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}

const count = (html: string, text: string): number => html.split(text).length - 1

function fresh(over: Record<string, unknown> = {}): void {
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: { ...emptyProject(), assets: [photo('a'), photo('b'), SONG], clips: [onA1] },
    ...over
  })
}

describe('the reel’s words while it builds (item 16)', () => {
  for (const [name, Tile, maker] of [['BeatSync', BeatSync, 'Beat sync'], ['OnePhoto', OnePhoto, 'One photo']] as const) {
    it(`${name}: the button reads Building, and the stage shows once`, () => {
      fresh({ reelBuilding: true, reelMaker: maker, reelStage: 'reading the words' })
      const html = renderToStaticMarkup(createElement(Tile))
      expect(html).toMatch(/Building<\/button>/)
      expect(count(html, 'reading the words')).toBe(1)
      // During a bake the helper's own message is the line, and the count stands beside it, once.
      fresh({ reelBuilding: true, reelMaker: maker, reelStage: 'depth 2/5', baking: { a: { progress: 0.5, message: 'estimating depth' } } })
      const baking = renderToStaticMarkup(createElement(Tile))
      expect(count(baking, 'depth 2/5')).toBe(1)
      expect(count(baking, 'estimating depth')).toBe(1)
    })
  }

  // The other reel tile waits (Round 7, item 2): it says so once, and shows no Building, Stop or progress of its own.
  for (const [name, Tile, other] of [['BeatSync', BeatSync, 'One photo'], ['OnePhoto', OnePhoto, 'Beat sync']] as const) {
    it(`${name}: while ${other} builds, the tile is idle and greyed, with only the wait line`, () => {
      fresh({ reelBuilding: true, reelMaker: other, reelStage: 'reading the words' })
      const html = renderToStaticMarkup(createElement(Tile))
      expect(html).not.toContain('Building')
      expect(html).not.toMatch(/>Stop</)
      expect(html).not.toContain('reading the words')
      expect(html).not.toContain('animate-spin')
      expect(html).toContain(`Wait for ${other} to finish`)
    })
  }

  it('BeatSync: the bar shows the words’ progress when no bake reports one', () => {
    fresh({ reelBuilding: true, reelStage: 'reading the words', reelProgress: 0.4 })
    expect(renderToStaticMarkup(createElement(BeatSync))).toContain('width:40%')
    fresh({ reelBuilding: true, reelStage: 'reading the words', reelProgress: null })
    expect(renderToStaticMarkup(createElement(BeatSync))).not.toContain('width:40%')
  })
})

const ABSENT: SidecarStatus = { state: 'absent', offer: { supported: false, reason: 'no pack here' } }
const FAILED = { state: 'failed', error: 'it stopped', source: 'dev' } as unknown as SidecarStatus
const NEEDS = 'Landing on the song’s beats needs the AI helper, so the pieces will keep an even pace. Install it in Settings.'
const LANDS = 'The pieces land on the track’s beats.'
const NO_SONG = 'No music on the timeline — the pieces will arrive on an even cadence instead.'

describe('Grid split’s line under Build grid (item 20)', () => {
  it('says the AI helper is needed only when it is known to be not installed and there is a song', () => {
    fresh({ helperStatus: ABSENT })
    const absent = renderToStaticMarkup(createElement(GridSplit))
    expect(absent).toContain(NEEDS)
    expect(absent).not.toContain(LANDS)
    // Any other state, or none known yet, keeps the old line: a helper that failed once may start again.
    for (const helperStatus of [null, FAILED, { state: 'starting', source: 'dev' } as unknown as SidecarStatus]) {
      fresh({ helperStatus })
      const html = renderToStaticMarkup(createElement(GridSplit))
      expect(html).toContain(LANDS)
      expect(html).not.toContain(NEEDS)
    }
    // No song: the no-music line, whatever the helper.
    fresh({ helperStatus: ABSENT, project: { ...emptyProject(), assets: [photo('a')] } })
    const bare = renderToStaticMarkup(createElement(GridSplit))
    expect(bare).toContain(NO_SONG)
    expect(bare).not.toContain(NEEDS)
  })
})

describe('the chosen photo outlives the panel (item 20)', () => {
  for (const [name, Tile, tool] of [['GridSplit', GridSplit, 'grid-split'], ['OnePhoto', OnePhoto, 'one-photo']] as const) {
    it(`${name}: a photo chosen, the panel closed and opened again, is still the one it uses`, () => {
      fresh()
      const uses = (html: string): string | undefined => /Uses:<\/span><span[^>]*>([^<]*)</.exec(html)?.[1]
      // Nothing chosen: the first photo.
      expect(uses(renderToStaticMarkup(createElement(Tile)))).toMatch(/^a\.jpg/)
      useEditor.getState().setChosenPhoto(tool, 'b')
      // A new mount is a new panel: the choice is read again from the store.
      const html = renderToStaticMarkup(createElement(Tile))
      expect(uses(html)).toMatch(/^b\.jpg/)
      expect(html).toContain('data-source-choice="b" aria-pressed="true"')
      // The other tool's choice is not this one's.
      useEditor.getState().setChosenPhoto(tool, undefined)
      useEditor.getState().setChosenPhoto(tool === 'grid-split' ? 'one-photo' : 'grid-split', 'b')
      expect(uses(renderToStaticMarkup(createElement(Tile)))).toMatch(/^a\.jpg/)
    })
  }
})
