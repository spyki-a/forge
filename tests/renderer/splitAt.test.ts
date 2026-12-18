import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Round 4, items 15 and 3, through the real store with a fake bridge.
 *
 * Item 15: the clip menu's "Split here" split at the PLAYHEAD (splitAtPlayhead),
 * and with several clips selected it split the primary one, not the one that
 * was right-clicked. It now calls splitAt(the frame under the pointer, the
 * clicked clip); S and the scissors are splitAt(playhead, selectedClipId).
 *
 * Item 3: a split's right half kept the left's asset record. A draw lands by
 * repointing the record, so recolouring one half of a split colour card (or
 * retyping a title's) changed the other's picture too.
 */

const renders: { clipId: string; what: string }[] = []

const drawnAsset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/drawn/${id}.png`, name: id, kind: 'image', durationFrames: 300, width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 0, ...over
})

const base = (id: string, assetId: string, start: number, trackId = 'v1'): Clip => ({
  id, assetId, trackId, start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const state = useEditor.getState
const clipNow = (id: string): Clip | undefined => state().project.clips.find((c) => c.id === id)
const assetNow = (id: string): MediaAsset | undefined => state().project.assets.find((a) => a.id === id)
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

beforeEach(() => {
  renders.length = 0
  vi.stubGlobal('window', {
    forge: {
      renderSolid: async (o: { clipId: string; color: string }) => {
        renders.push({ clipId: o.clipId, what: o.color })
        return `/drawn/${o.clipId}.png`
      },
      renderTitle: async (o: { clipId: string; texts: string[] }) => {
        renders.push({ clipId: o.clipId, what: o.texts.join('|') })
        return `/drawn/${o.clipId}.png`
      }
    }
  })
  useEditor.setState({
    ...useEditor.getInitialState(),
    project: {
      ...emptyProject(),
      assets: [
        drawnAsset('solid-asset'),
        drawnAsset('title-asset'),
        drawnAsset('text-asset'),
        drawnAsset('paper-asset', { frames: { pattern: '/drawn/paper.seq/%05d.png', count: 90 } }),
        drawnAsset('video-asset', { kind: 'video', path: '/media/shot.mp4', fps: 30 })
      ],
      clips: [
        { ...base('s', 'solid-asset', 0), solid: { color: '#000000', opacity: 1, version: 1 } },
        { ...base('ti', 'title-asset', 90), title: { template: 'lower-third', texts: ['A', 'B'], version: 1 } },
        { ...base('t', 'text-asset', 0, 'v2'), text: { content: 'Hello', version: 1 } as NonNullable<Clip['text']> },
        { ...base('p', 'paper-asset', 180), paper: { holdFrames: 10 } as NonNullable<Clip['paper']> },
        base('v', 'video-asset', 270)
      ]
    },
    playhead: 500,
    past: [],
    future: [],
    dirty: false,
    notices: []
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('splitAt: a frame and, when given, one clip (item 15)', () => {
  it('splits only the named clip, at that frame, whatever is selected; the playhead stays', () => {
    // Two clips selected, the primary being the colour card; the right-click was on the video.
    state().selectMany(['s', 'v'])
    expect(state().selectedClipId).toBe('s')
    const steps = state().past.length
    state().splitAt(300, 'v')
    const halves = state().project.clips.filter((c) => c.assetId === 'video-asset')
    expect(halves.map((c) => [c.start, c.duration])).toEqual([[270, 30], [300, 60]])
    expect(clipNow('s')!.duration).toBe(90)
    expect(state().playhead).toBe(500)
    expect(state().notices).toHaveLength(0)
    expect(state().past.length).toBe(steps + 1)
    // Under frame 45 are the colour card (selected, primary) and the caption: only the caption is named.
    state().splitAt(45, 't')
    expect(state().project.clips.filter((c) => c.text)).toHaveLength(2)
    expect(state().project.clips.filter((c) => c.solid)).toHaveLength(1)
  })

  it('without a clip, splits every clip under the frame', () => {
    state().splitAt(45, null)
    expect(state().project.clips.filter((c) => c.solid).map((c) => [c.start, c.duration])).toEqual([[0, 45], [45, 45]])
    expect(state().project.clips.filter((c) => c.text).map((c) => [c.start, c.duration])).toEqual([[0, 45], [45, 45]])
    expect(state().project.clips.filter((c) => c.title)).toHaveLength(1)
  })

  it('splitAtPlayhead is splitAt(playhead, the selected clip): S and the scissors are unchanged', () => {
    state().setPlayhead(45)
    state().select('t')
    state().splitAtPlayhead()
    expect(state().project.clips.filter((c) => c.text).map((c) => [c.start, c.duration])).toEqual([[0, 45], [45, 45]])
    expect(state().project.clips.filter((c) => c.solid)).toHaveLength(1)
    // Outside every clip it says so, as it did.
    state().select(null)
    state().setPlayhead(2000)
    state().splitAtPlayhead()
    expect(state().notices.map((n) => n.text)).toContain('Put the playhead inside a clip to split it')
  })

  it('the clip menu calls splitAt with the pointer’s frame and the clicked clip, and Timeline hands it that frame', () => {
    const root = resolve(__dirname, '..', '..', 'src/renderer/src/components')
    const menu = readFileSync(resolve(root, 'ClipMenu.tsx'), 'utf8')
    expect([...menu.matchAll(/splitAtPlayhead\(/g)]).toHaveLength(0)
    expect([...menu.matchAll(/store\.getState\(\)\.splitAt\(target\.frame, target\.clipId\)/g)]).toHaveLength(1)
    expect([...menu.matchAll(/\{clip\.duration >= 2 && \(\s*<Item label="Split here"/g)]).toHaveLength(1)
    const timeline = readFileSync(resolve(root, 'Timeline.tsx'), 'utf8')
    expect([...timeline.matchAll(/const frame = splitFrameAt\(clip, e\.clientX - e\.currentTarget\.getBoundingClientRect\(\)\.left, zoom\)/g)]).toHaveLength(1)
    expect([...timeline.matchAll(/setClipMenu\(\{ clipId: clip\.id, x: e\.clientX, y: e\.clientY, frame \}\)/g)]).toHaveLength(1)
  })
})

describe('a split clip that draws itself: the right half has its own record (item 3)', () => {
  it('a colour card: own record, one undo step, drawn under the right half’s id; recolouring it leaves the left alone', async () => {
    const leftRecord = assetNow('solid-asset')!
    const steps = state().past.length
    state().splitAt(30, 's')
    const [left, right] = state().project.clips.filter((c) => c.solid)
    expect(left.id).toBe('s')
    expect(right.assetId).not.toBe(left.assetId)
    expect(assetNow(right.assetId)).toBeTruthy()
    expect(state().past.length).toBe(steps + 1)
    await settle()
    // Drawn under its own id and landed history-less on its own record.
    expect(renders.map((r) => r.clipId)).toEqual([right.id])
    expect(assetNow(right.assetId)!.path).toBe(`/drawn/${right.id}.png`)
    expect(state().past.length).toBe(steps + 1)
    expect(assetNow('solid-asset')).toEqual(leftRecord)

    renders.length = 0
    state().setSolid(right.id, { color: '#ff0000' })
    await vi.waitFor(() => expect(renders).toHaveLength(1))
    expect(renders).toEqual([{ clipId: right.id, what: '#ff0000' }])
    expect(assetNow('solid-asset')).toEqual(leftRecord)
    expect(clipNow('s')!.solid!.color).toBe('#000000')
    // One undo takes the split away whole.
    state().undo()
    state().undo()
    expect(state().project.clips.filter((c) => c.solid)).toHaveLength(1)
  })

  it('an OLD project’s split card (both halves on one record): a recolour lands on a record of that half’s own, the other half’s picture kept', async () => {
    // A split made before this round: the right half on the left’s record.
    const old = { ...base('s2', 'solid-asset', 90, 'v3'), solid: { color: '#000000', opacity: 1, version: 1 } }
    useEditor.setState({ project: { ...state().project, clips: [...state().project.clips, old] } })
    const leftRecord = assetNow('solid-asset')!
    const steps = state().past.length
    state().setSolid('s2', { color: '#ff0000' })
    await vi.waitFor(() => expect(renders).toHaveLength(1))
    await vi.waitFor(() => expect(clipNow('s2')!.assetId).not.toBe('solid-asset'))
    // The shared record is the left half’s still, as it was; the right half has its own, at its own picture.
    expect(assetNow('solid-asset')).toEqual(leftRecord)
    expect(clipNow('s')!.assetId).toBe('solid-asset')
    expect(assetNow(clipNow('s2')!.assetId)!.path).toBe('/drawn/s2.png')
    // The draw is history-less, as every landing is: one step, the recolour's.
    expect(state().past.length).toBe(steps + 1)
    // A card on a record of its own is still repointed in place.
    renders.length = 0
    state().setSolid('s', { color: '#00ff00' })
    await vi.waitFor(() => expect(renders).toHaveLength(1))
    await vi.waitFor(() => expect(assetNow('solid-asset')!.path).toBe('/drawn/s.png'))
    expect(clipNow('s')!.assetId).toBe('solid-asset')
  })

  it('a title: own record, drawn under the right half’s id', async () => {
    const leftRecord = assetNow('title-asset')!
    const steps = state().past.length
    state().splitAt(120, 'ti')
    const [left, right] = state().project.clips.filter((c) => c.title)
    expect(right.assetId).not.toBe(left.assetId)
    expect(state().past.length).toBe(steps + 1)
    await settle()
    expect(renders.map((r) => r.clipId)).toEqual([right.id])
    expect(assetNow(right.assetId)!.path).toBe(`/drawn/${right.id}.png`)
    expect(assetNow('title-asset')).toEqual(leftRecord)
  })

  it('a caption and clippings: own records, nothing drawn (both are drawn from their spec)', async () => {
    state().splitAt(45, 't')
    state().splitAt(200, 'p')
    await settle()
    expect(renders).toHaveLength(0)
    for (const field of ['text', 'paper'] as const) {
      const ids = [...state().project.clips.filter((c) => c[field])].map((c) => c.assetId)
      expect(ids, field).toHaveLength(2)
      expect(new Set(ids).size, field).toBe(2)
      for (const id of ids) expect(assetNow(id), id).toBeTruthy()
    }
    // A clip over real media keeps sharing its file.
    state().splitAt(300, 'v')
    expect(state().project.clips.filter((c) => c.assetId === 'video-asset')).toHaveLength(2)
  })
})

describe('a pasted title is drawn under its own id (item 3)', () => {
  it('the copy’s record is the copy’s own drawing, and the paste is one undo step', async () => {
    state().select('ti')
    const steps = state().past.length
    await state().duplicateSelection()
    const copy = state().project.clips.find((c) => c.title && c.id !== 'ti')!
    expect(copy.assetId).not.toBe('title-asset')
    expect(renders.map((r) => r.clipId)).toEqual([copy.id])
    expect(assetNow(copy.assetId)!.path).toBe(`/drawn/${copy.id}.png`)
    expect(state().past.length).toBe(steps + 1)
  })
})
