import { readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEditor } from '../../src/renderer/src/store'
import { liveBakers } from '../../src/renderer/src/exportBakers'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, type Clip } from '@shared/timeline'

/*
 * Round 5 item 8 in the page: a title PLACED now carries `pin: true` and asks
 * main for a pinned picture; every redraw of a title (drawCard, after a canvas
 * change) and the export's own bake ask with the clip's OWN pin, so a title
 * from a saved project (no pin) is drawn where it always was. The real store
 * with a fake bridge (pasteAssets.test.ts).
 */

const asked: Record<string, unknown>[] = []

beforeEach(() => {
  asked.length = 0
  vi.stubGlobal('window', {
    forge: {
      titleSlots: async () => [{ index: 0, placeholder: 'The Title' }],
      renderTitle: async (o: Record<string, unknown>) => {
        asked.push(o)
        return `/drawn/${String(o.clipId)}-${String(o.width)}.png`
      },
      placeAsset: async (file: string) => ({
        id: `asset-${file.split('/').pop()!.replace('.png', '')}`,
        path: file,
        name: 'Title',
        kind: 'image' as const,
        durationFrames: 90,
        width: 1920,
        height: 1080,
        fps: null,
        hasVideo: true,
        hasAudio: false,
        size: 0,
        library: true as const
      })
    }
  })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()

async function settle(test: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !test(); i++) await new Promise((r) => setTimeout(r, 0))
}

describe('a Library title’s pin', () => {
  it('is stored by a new placement and asked of main', async () => {
    await state().placeTitle('titles/Header_1.svg', 'Header_1', 'v2', 0)
    const placed = state().project.clips.find((c) => c.title)!
    expect(placed.title).toEqual({ template: 'titles/Header_1.svg', texts: ['The Title'], version: 1, pin: true })
    // A title lands whole: the smaller landing is a Library sticker's alone.
    expect(placed.transform.scale).toBe(1)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ template: 'titles/Header_1.svg', pin: true })
  })

  it('is passed by a redraw from the clip’s own title: an older title redraws unpinned', async () => {
    const card = (id: string, title: Clip['title']): Clip => ({
      id,
      assetId: `${id}-asset`,
      trackId: 'v2',
      start: id === 'old' ? 0 : 100,
      duration: 90,
      inPoint: 0,
      volume: 1,
      transform: { ...DEFAULT_TRANSFORM },
      color: { ...DEFAULT_COLOR },
      title
    })
    const p = state().project
    useEditor.setState({
      project: {
        ...p,
        assets: ['old', 'new'].map((id) => ({ id: `${id}-asset`, path: `/drawn/${id}.png`, name: id, kind: 'image' as const, durationFrames: 90, width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 0 })),
        clips: [card('old', { template: 'titles/Header_1.svg', texts: ['A'], version: 1 }), card('new', { template: 'titles/Header_1.svg', texts: ['B'], version: 1, pin: true })]
      }
    })
    state().setAspect('9:16')
    await settle(() => asked.length >= 2)
    expect(asked.find((o) => o.clipId === 'old')).toMatchObject({ width: 1080, height: 1920, pin: false })
    expect(asked.find((o) => o.clipId === 'new')).toMatchObject({ width: 1080, height: 1920, pin: true })
  })

  it('is passed by the export’s own bake from the clip’s title', async () => {
    await liveBakers.title({ template: 'titles/Footer_1.svg', texts: [], version: 1, pin: true }, 'clip-x-export', 1080, 1920)
    await liveBakers.title({ template: 'titles/Footer_1.svg', texts: [], version: 1 }, 'clip-y-export', 1080, 1920)
    expect(asked.map((o) => [o.clipId, o.pin])).toEqual([['clip-x-export', true], ['clip-y-export', false]])
  })

  it('every call of renderTitle in the page names a pin, from the right place (three sites)', () => {
    const root = join(__dirname, '..', '..', 'src', 'renderer', 'src')
    const sites: string[] = []
    for (const file of ['store.ts', 'exportBakers.ts']) {
      const text = readFileSync(join(root, file), 'utf8')
      for (const m of text.matchAll(/window\.forge\.renderTitle\(\{[\s\S]*?\}\)/g)) sites.push(`${file.split(sep).join('/')}: ${m[0].replace(/\s+/g, ' ')}`)
    }
    expect(sites).toHaveLength(3)
    expect(sites.filter((s) => s.includes('pin: true'))).toHaveLength(1)
    expect(sites.filter((s) => s.includes('pin: drawn.pin === true'))).toHaveLength(1)
    expect(sites.filter((s) => s.includes('pin: spec.pin === true'))).toHaveLength(1)
    expect(sites.find((s) => s.includes('pin: true'))).toContain('store.ts')
    expect(sites.find((s) => s.includes('pin: spec.pin'))).toContain('exportBakers.ts')
  })
})
