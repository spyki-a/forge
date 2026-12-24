import { afterEach, describe, expect, it, vi } from 'vitest'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import type { AssetCatalog } from '@shared/assets/catalog'

/*
 * The build buttons while ANOTHER maker builds (POLISH.md Round 7, item 2):
 * greyed, with one line under them naming the build that runs, and neither
 * while only the tile's own build runs. And 3D props' button and its lines
 * (item 21): greyed beforehand for no prop in the asset library and for no
 * transcribed clip on the timeline. What it needs of the library it no longer
 * says itself: the Library's Props drawer, where it stands since UI round 1,
 * says it over the block (libraryPlaceProps.test.tsx).
 *
 * Rendered to static markup over the REAL stores' state (the editor and the
 * catalogue mocked to plain selectors, as tests/renderer/reelTiles.test.tsx
 * does it), so a setState is what the tile reads.
 */

const selectorOver = <S,>(store: { getState: () => S; setState: unknown; getInitialState: () => S; subscribe: unknown }) =>
  Object.assign((select: (s: S) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  return { ...real, useEditor: selectorOver(real.useEditor) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  return { ...real, useCatalog: selectorOver(real.useCatalog) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { BeatSync } = await import('../../src/renderer/src/components/tools/BeatSync')
const { OnePhoto } = await import('../../src/renderer/src/components/tools/OnePhoto')
const { GridSplit } = await import('../../src/renderer/src/components/tools/GridSplit')
const { FilmStrip } = await import('../../src/renderer/src/components/tools/FilmStrip')
const { StripFlashes } = await import('../../src/renderer/src/components/tools/StripFlashes')
const { PROPS_MISSING, PROP_RULE } = await import('@shared/automation/apply')
const { Props3d } = await import('../../src/renderer/src/components/tools/Props3d')
const { Director } = await import('../../src/renderer/src/components/Director')

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const SONG: MediaAsset = {
  id: 'song', path: '/media/song.mp3', name: 'song.mp3', kind: 'audio', durationFrames: 900, width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 1
}
const TALK: MediaAsset = {
  id: 'talk', path: '/v/talk.mov', name: 'talk.mov', kind: 'video', durationFrames: 600, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10
}
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})
const TRANSCRIPT: Transcript = {
  assetId: 'talk', language: 'en', model: 'test', durationMs: 20_000,
  words: [{ index: 0, text: 'rocket', startMs: 1000, endMs: 1500, confidence: null }], segments: []
}
const catalogOf = (kinds: string[]): AssetCatalog =>
  ({ version: 3, generatedAt: '', scannedFrom: '', entries: kinds.map((kind, i) => ({ id: `e${i}`, kind, name: `e${i}`, file: `e${i}`, tags: [], meta: {} })) }) as AssetCatalog

/** Photos, a song under them and a transcribed talk on V1: every build button here would be pressable. */
function fresh(over: Record<string, unknown> = {}): void {
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: {
      ...emptyProject(),
      assets: [photo('a'), photo('b'), SONG, TALK],
      clips: [clip('c-song', 'song', 'a1', 0, 900), clip('c-talk', 'talk', 'v1', 0, 600)],
      transcripts: { talk: TRANSCRIPT }
    },
    directBrief: { ...useEditor.getInitialState().directBrief, product: 'the album' },
    ...over
  })
}

afterEach(() => useCatalog.setState(useCatalog.getInitialState()))

const html = (Tile: FunctionComponent): string => renderToStaticMarkup(createElement(Tile))
const plain = (markup: string): string => markup.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
/** Each `<button>` as its open tag and its words. */
const buttonsOf = (markup: string): { tag: string; words: string }[] =>
  [...markup.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((m) => ({ tag: m[1], words: plain(m[2]) }))
function button(markup: string, words: string): { disabled: boolean } {
  const found = buttonsOf(markup).filter((b) => b.words === words)
  expect(found, `the button “${words}”`).toHaveLength(1)
  return { disabled: /\sdisabled=""/.test(found[0].tag) }
}
/** The data-build-waits lines' words. */
const waitLines = (markup: string): string[] =>
  [...markup.matchAll(/<p data-build-waits=""[^>]*>([\s\S]*?)<\/p>/g)].map((m) => plain(m[1]))

const TILES: { name: string; Tile: FunctionComponent; label: string; own: Record<string, unknown> | null; other: Record<string, unknown>; says: string }[] = [
  // `other` is a flag the tile's old guard never read, so the grey is the new operand's alone.
  { name: 'BeatSync', Tile: BeatSync, label: 'Analyse & build', own: { reelBuilding: true, reelMaker: 'Beat sync' }, other: { directing: true }, says: 'Wait for the Director to finish' },
  { name: 'OnePhoto', Tile: OnePhoto, label: 'Build from one photo', own: { reelBuilding: true, reelMaker: 'One photo' }, other: { stripsBuilding: true }, says: 'Wait for Strip flashes to finish' },
  { name: 'GridSplit', Tile: GridSplit, label: 'Build grid', own: { gridBuilding: true }, other: { directing: true }, says: 'Wait for the Director to finish' },
  { name: 'FilmStrip', Tile: FilmStrip, label: 'Build strip', own: null, other: { gridBuilding: true }, says: 'Wait for Grid split to finish' },
  // Hidden for 0.1, and it waits all the same (Round 7 follow-up).
  { name: 'StripFlashes', Tile: StripFlashes, label: 'Add flashes', own: { stripsBuilding: true }, other: { directing: true }, says: 'Wait for the Director to finish' },
  { name: 'Props3d', Tile: Props3d, label: 'Place props', own: null, other: { reelBuilding: true, reelMaker: 'One photo' }, says: 'Wait for One photo to finish' },
  { name: 'Director', Tile: Director, label: 'Direct', own: { directing: true }, other: { gridBuilding: true }, says: 'Wait for Grid split to finish' }
]

describe('a build button while another maker builds (Round 7, item 2)', () => {
  for (const { name, Tile, label, own, other, says } of TILES) {
    it(`${name}: pressable and no line with nothing running; greyed with “${says}” while another builds`, () => {
      useCatalog.setState({ catalog: catalogOf(['prop']) })
      fresh()
      expect(button(html(Tile), label).disabled, 'idle').toBe(false)
      expect(waitLines(html(Tile))).toEqual([])
      fresh(other)
      expect(button(html(Tile), label).disabled, 'another build').toBe(true)
      expect(waitLines(html(Tile))).toEqual([says])
    })
    if (own) {
      it(`${name}: no line while only its own build runs`, () => {
        fresh(own)
        expect(waitLines(html(Tile))).toEqual([])
      })
    }
  }

  it('Props3d: Clear stays pressable while another maker builds', () => {
    const base = useEditor.getInitialState()
    fresh({
      reelBuilding: true,
      reelMaker: 'One photo',
      project: { ...emptyProject(), assets: [TALK], clips: [{ ...clip('p', 'talk', 'v2', 0, 30), generatedBy: { rule: PROP_RULE, reason: 'a word' } }] },
      directBrief: base.directBrief
    })
    expect(waitLines(html(Props3d))).toEqual(['Wait for One photo to finish'])
    expect(button(html(Props3d), 'Clear').disabled).toBe(false)
  })

  it('the two reel tiles name each other', () => {
    fresh({ reelBuilding: true, reelMaker: 'Beat sync' })
    expect(waitLines(html(OnePhoto))).toEqual(['Wait for Beat sync to finish'])
    expect(waitLines(html(BeatSync))).toEqual([])
    fresh({ reelBuilding: true, reelMaker: 'One photo' })
    expect(waitLines(html(BeatSync))).toEqual(['Wait for One photo to finish'])
    expect(waitLines(html(OnePhoto))).toEqual([])
  })
})

/* ------------------------------------------------------------ 3D props */

const WORDS_LINE = 'Transcribe a clip on a video track that is showing: props fire on its spoken words.'

describe('Place props says beforehand what a press would refuse (Round 7, item 21)', () => {
  const table: [string, AssetCatalog | null, boolean, boolean, string[]][] = [
    // what, the catalogue, a transcribed clip on the timeline, greyed, the lines shown
    ['no prop', catalogOf(['font']), true, true, []],
    ['a prop but no transcribed clip', catalogOf(['prop']), false, true, [WORDS_LINE]],
    ['both missing', catalogOf([]), false, true, [WORDS_LINE]],
    ['all there', catalogOf(['prop']), true, false, []],
    ['the catalogue still loading', null, true, false, []],
    ['the catalogue still loading, no transcribed clip', null, false, true, [WORDS_LINE]]
  ]
  for (const [what, catalog, spoken, greyed, lines] of table) {
    it(what, () => {
      useCatalog.setState({ catalog })
      fresh(spoken ? {} : { project: { ...emptyProject(), assets: [TALK], clips: [], transcripts: { talk: TRANSCRIPT } } })
      const markup = html(Props3d)
      expect(button(markup, 'Place props').disabled).toBe(greyed)
      const shown = plain(markup)
      expect(shown.includes(WORDS_LINE)).toBe(lines.includes(WORDS_LINE))
      // Greyed for want of a prop or not, the block never says so: not the store's notice, nor any of its words.
      expect(shown).not.toContain(PROPS_MISSING)
      expect(shown).not.toMatch(/asset library|Library tile|missing from this copy/)
    })
  }

  it('a transcript of a file that is not on the timeline does not count', () => {
    useCatalog.setState({ catalog: catalogOf(['prop']) })
    fresh({ project: { ...emptyProject(), assets: [TALK, photo('a')], clips: [clip('c-a', 'a', 'v1', 0, 30)], transcripts: { talk: TRANSCRIPT } } })
    const markup = html(Props3d)
    expect(button(markup, 'Place props').disabled).toBe(true)
    expect(plain(markup)).toContain(WORDS_LINE)
  })
})
