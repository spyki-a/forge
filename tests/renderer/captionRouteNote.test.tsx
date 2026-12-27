import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type CaptionSettings, type Clip, type MediaAsset } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { APP_FONT_FILES, fontFamilyFromFilename, type AssetCatalog, type CatalogEntry } from '@shared/assets/catalog'
import { LIBRARY_PACK_FAMILIES, LOOK_FONT_NEEDS_LIBRARY } from '@shared/captions/libraryFonts'

/*
 * The OUTPUT strip's note on drawn captions (docs/CLIPS.md §6.20, "The OUTPUT
 * strip's note"), rendered open as tests/renderer/smartPlacement.test.tsx
 * renders it: the store mocked to a plain selector over the real store's state.
 *
 * It shows when the captions' route is the canvas (`captionRoute`): a look
 * libass cannot draw, or a plain style on a Hindi or Telugu track, which is
 * why its cost is against burning them in rather than against a plain style;
 * and for a Hindi or Telugu track a third sentence says why they are drawn.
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
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = real.useCatalog
  const useCatalog = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useCatalog }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { OutputStrip, CAPTIONS_DRAWN_COST, CAPTIONS_DRAWN_FACE } = await import('../../src/renderer/src/components/OutputStrip')

const FIRST = 'These captions are drawn rather than burned in.'
// Fine-tuning Round 5, item 12: the second sentence says only that the export is slower (it was "a little more ... not a second render").
const COST = CAPTIONS_DRAWN_COST
const JOIN = 'Their letters join, which burned-in captions cannot do on Windows, so they are drawn on every computer.'

const TALK: MediaAsset = {
  id: 'talk', path: '/media/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 180,
  width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 1
}

function words(list: string[]): Word[] {
  return list.map((text, index) => ({ index, text, startMs: index * 500, endMs: index * 500 + 450, confidence: 1 }))
}

/** The talk on the bottom video track, its transcript these words, the captions as given; OUTPUT open. */
function scene(said: string[], captions: Partial<CaptionSettings>): string {
  const base = emptyProject()
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const clip: Clip = {
    id: 'c-talk', assetId: TALK.id, trackId, start: 0, duration: 180, inPoint: 0, volume: 1,
    transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
  }
  const list = words(said)
  useEditor.setState({
    ...useEditor.getInitialState(),
    outputOpen: true,
    project: {
      ...base,
      assets: [TALK],
      clips: [clip],
      transcripts: {
        [TALK.id]: { assetId: TALK.id, language: 'hi', model: 'test', durationMs: 6000, words: list, segments: segmentIntoSentences(list) }
      },
      captions: { ...base.captions, enabled: true, ...captions }
    }
  })
  // One space between words, whatever the markup's line breaks.
  return renderToStaticMarkup(createElement(OutputStrip)).replace(/\s+/g, ' ')
}

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState())
  useCatalog.setState(useCatalog.getInitialState())
})

describe('the OUTPUT strip’s note on drawn captions', () => {
  it('shows for a plain style on a Hindi track, its cost against burning them in, and says why it is drawn', () => {
    const html = scene(['यह', 'किताब', 'है।'], { styleId: 'pop' })
    expect(html).toContain(FIRST)
    expect(html).toContain(COST)
    expect(html).toContain(JOIN)
    // The old cost sentence's words are gone.
    expect(html).not.toContain('a little more')
    expect(html).not.toContain('not a second render')
  })

  it('says the same for a Telugu track', () => {
    const html = scene(['ఇది', 'పుస్తకం.'], { styleId: 'pop' })
    expect(html).toContain(COST)
    expect(html).toContain(JOIN)
  })

  it('shows for a look libass cannot draw on a Latin track, without the third sentence', () => {
    const html = scene(['Shop', 'the', 'sale.'], { styleId: 'kinetic' })
    expect(html).toContain(FIRST)
    expect(html).toContain(COST)
    expect(html).not.toContain(JOIN)
  })

  it('shows for a Tamil track, a shaped script, without the third sentence, which is for the two measured', () => {
    // Should Tamil be measured on Windows and join indicFontsFor, this case changes deliberately.
    const html = scene(['இது', 'புத்தகம்.'], { styleId: 'pop' })
    expect(html).toContain(FIRST)
    expect(html).not.toContain(JOIN)
  })

  it('shows for a plain style with looks in turn on a Latin track, which the canvas draws, without the third sentence', () => {
    for (const looks of ['smart2', 'smart3'] as const) {
      const html = scene(['Shop', 'the', 'sale.'], { styleId: 'pop', looks })
      expect(html, looks).toContain(FIRST)
      expect(html, looks).toContain(COST)
      expect(html, looks).not.toContain(JOIN)
    }
  })

  it('is not there for a plain style on a Latin track, which libass burns in', () => {
    const html = scene(['Shop', 'the', 'sale.'], { styleId: 'pop' })
    expect(html).not.toContain(FIRST)
  })
})

/* ------------------------------------------------- the face note and the library (Round 5, items 12 and 13) */

const fontEntry = (family: string, file: string): CatalogEntry =>
  ({ id: `font-${family}`, kind: 'font', name: family, file, tags: [], meta: { family, source: 'bundled' } }) as unknown as CatalogEntry

/** What a fresh install's catalogue lists: the app's own faces (APP_FONT_FILES), no library. */
const NO_LIBRARY: CatalogEntry[] = APP_FONT_FILES.map((file) => fontEntry(fontFamilyFromFilename(file), `fonts/${file}`))
/** And with the asset library: every family the pack carries. */
const LIBRARY: CatalogEntry[] = [...NO_LIBRARY, ...LIBRARY_PACK_FAMILIES.map((family) => fontEntry(family, `fonts/${family}.ttf`))]

function withCatalog(entries: CatalogEntry[]): void {
  useCatalog.setState({ catalog: { version: 2, generatedAt: '', scannedFrom: '', entries } as unknown as AssetCatalog, root: '', exists: true })
}

describe('the notes under the looks, with and without the asset library (fine-tuning Round 5, items 12 and 13)', () => {
  const latin = ['Shop', 'the', 'sale.']

  it('Clean with the library: drawn, the new cost sentence, and the face sentence; no library line', () => {
    withCatalog(LIBRARY)
    const html = scene(latin, { styleId: 'clean' })
    expect(html).toContain(FIRST)
    expect(html).toContain(COST)
    expect(html).toContain(CAPTIONS_DRAWN_FACE)
    expect(html).not.toContain(LOOK_FONT_NEEDS_LIBRARY)
  })

  it('Clean without the library: burned in, so only the library line; no drawn note and no face sentence', () => {
    withCatalog(NO_LIBRARY)
    const html = scene(latin, { styleId: 'clean' })
    expect(html).toContain(LOOK_FONT_NEEDS_LIBRARY)
    expect(html).not.toContain(FIRST)
    expect(html).not.toContain(COST)
    expect(html).not.toContain(CAPTIONS_DRAWN_FACE)
  })

  it('Pop, whose Anton the app carries itself: no note at all, with the library or without', () => {
    for (const entries of [LIBRARY, NO_LIBRARY]) {
      withCatalog(entries)
      const html = scene(latin, { styleId: 'pop' })
      expect(html).not.toContain(FIRST)
      expect(html).not.toContain(CAPTIONS_DRAWN_FACE)
      expect(html).not.toContain(LOOK_FONT_NEEDS_LIBRARY)
    }
  })

  it('Bold centre without the library: only the library line', () => {
    withCatalog(NO_LIBRARY)
    const html = scene(latin, { styleId: 'bold-center' })
    expect(html).toContain(LOOK_FONT_NEEDS_LIBRARY)
    expect(html).not.toContain(FIRST)
    expect(html).not.toContain(CAPTIONS_DRAWN_FACE)
  })

  it('Kinetic, in Anton too: drawn for its motion, so the drawn note, no face sentence and no library line', () => {
    withCatalog(NO_LIBRARY)
    const html = scene(latin, { styleId: 'kinetic' })
    expect(html).toContain(FIRST)
    expect(html).toContain(COST)
    expect(html).not.toContain(CAPTIONS_DRAWN_FACE)
    expect(html).not.toContain(LOOK_FONT_NEEDS_LIBRARY)
  })

  it('Clean with the catalogue not read yet: today’s answer (drawn, with the face sentence), and no library line', () => {
    const html = scene(latin, { styleId: 'clean' })
    expect(useCatalog.getState().catalog).toBeNull()
    expect(html).toContain(FIRST)
    expect(html).toContain(CAPTIONS_DRAWN_FACE)
    expect(html).not.toContain(LOOK_FONT_NEEDS_LIBRARY)
  })
})

describe('the cost sentence’s census row (Round 5, item 12)', () => {
  it('is the exported sentence, held on screen in the drawn state', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const rows: { label: string; needs: string; home: string; match: string; part?: true }[] = JSON.parse(
      readFileSync(join(__dirname, '..', 'fixtures', 'ui-census.json'), 'utf8')
    )
    expect(rows.filter((row) => row.label === CAPTIONS_DRAWN_COST && row.needs === 'captions-drawn' && row.home === 'output' && !row.part)).toHaveLength(1)
    expect(rows.some((row) => row.label.includes('a little more'))).toBe(false)
  })
})

describe('the harness’s face state seeds the face and puts the catalogue back (Round 5, item 13)', () => {
  it('the census recipe captions-drawn-face puts one Montserrat entry in the empty catalogue, asks the route with it, and restores the catalogue on close', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const census = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'harness', 'census.ts'), 'utf8')
    const starts = [...census.matchAll(/^ {2}'captions-drawn-face': async \(\) => \{$/gm)]
    expect(starts).toHaveLength(1)
    const block = census.slice(starts[0].index, census.indexOf('\n  },\n', starts[0].index))
    const shape = new RegExp(
      [
        'const \\{ catalog, root, exists, loadedFonts, failedFonts \\} = useCatalog\\.getState\\(\\)',
        'catalogWith\\(\\[',
        "meta: \\{ family: 'Montserrat'",
        "editor\\(\\)\\.setCaptionStyle\\('clean'\\)",
        'const routing = captionRoute\\(editor\\(\\)\\.project, catalogFamilies\\(useCatalog\\.getState\\(\\)\\.catalog\\)\\)',
        'return \\{ close: async \\(\\) => useCatalog\\.setState\\(\\{ catalog, root, exists, loadedFonts, failedFonts \\}\\) \\}'
      ].join('[\\s\\S]*?')
    )
    expect(block).toMatch(shape)
  })
})
