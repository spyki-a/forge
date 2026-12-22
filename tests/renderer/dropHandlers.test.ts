import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { DragPayload } from '@shared/dragPayload'
import type { DropPlace } from '@shared/render/dropIntent'
import { libraryDragPayload, libraryGraphic } from '@shared/graphics/library'
import { dropOnCanvas, dropOnTrack, type CanvasDropActions, type TrackDropActions } from '../../src/renderer/src/dropHandlers'

/*
 * Try-out 1 (2026-11-15), piece 6's fixes: what a drop on a timeline track
 * and a drop on the picture DO (src/renderer/src/dropHandlers.ts), with the
 * store's actions recorded. A tile of the Library's Graphics drawer reaches
 * placeLibraryGraphic with the dropped track and frame on the timeline, and
 * on the picture with neither (the store's playhead and top track), never
 * reaching applyDropIntent or the fill chip; every other kind behaves as
 * before. And the two components call these, not a copy of their own.
 */

const root = join(__dirname, '..', '..')

const sticker: DragPayload = { kind: 'sticker', file: 'stickers/heart.png', name: 'heart' }
const prop: DragPayload = { kind: 'prop', file: 'props/fire_3d.png', name: 'fire' }
const poolPhoto: DragPayload = { kind: 'media', file: '/pics/beach.jpg', name: 'beach', assetId: 'a-photo', mediaKind: 'image' }
const poolVideo: DragPayload = { kind: 'media', file: '/clips/vows.mp4', name: 'vows', assetId: 'a-video', mediaKind: 'video' }
const title: DragPayload = { kind: 'title', file: 'titles/bold.svg', name: 'Bold' }
const sfx: DragPayload = { kind: 'sfx', file: 'sfx/pop.wav', name: 'pop' }
const transition: DragPayload = { kind: 'transition', file: '', name: 'Wipe', transitionId: 'wipe' }
const graphicOf = (id: 'counter' | 'steps'): DragPayload => libraryDragPayload(libraryGraphic(id)!)

interface Calls { log: string[] }

function base(): { project: Project; calls: Calls } {
  return { project: emptyProject('drops'), calls: { log: [] } }
}

/** A clip appears in the project when an asset is placed, as the store's placing does, so the chip has something to belong to. */
const made = (id: string, trackId: string, start: number): Clip => ({
  id, assetId: id, trackId, start, duration: 30, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
})

/** A call's place on the picture, written only when it was given one. */
const placed = (at?: DropPlace | null): string => (at ? ` at ${at.x},${at.y}` : '')

function canvasActions(): { a: CanvasDropActions; calls: Calls } {
  const s = base()
  const a: CanvasDropActions = {
    project: () => s.project,
    playhead: 75,
    notify: (text) => void s.calls.log.push(`notify ${text}`),
    placePoolAsset: (id, t, f, at) => {
      s.calls.log.push(`pool ${id} ${t} ${f}${placed(at)}`)
      s.project = { ...s.project, clips: [...s.project.clips, made(`new-${id}`, t, f)] }
    },
    placeTitle: async (tpl, _n, t, f) => {
      s.calls.log.push(`title ${tpl} ${t} ${f}`)
      s.project = { ...s.project, clips: [...s.project.clips, made('new-title', t, f)] }
    },
    placeLibraryGraphic: (...args) => {
      s.calls.log.push(`graphic ${JSON.stringify(args)}`)
      return null
    },
    placeLibraryAsset: async (file, _n, t, f, at) => {
      s.calls.log.push(`asset ${file} ${t} ${f}${placed(at)}`)
      s.project = { ...s.project, clips: [...s.project.clips, made('new', t, f)] }
    },
    applyDropIntent: (id, intent) => void s.calls.log.push(`intent ${id} ${intent}`),
    setDropChip: (chip) => void s.calls.log.push(`chip ${chip.clipId} ${chip.intent}`)
  }
  return { a, calls: s.calls }
}

function trackActions(): { a: TrackDropActions; calls: Calls } {
  const s = base()
  const a: TrackDropActions = {
    project: () => s.project,
    notify: (text) => void s.calls.log.push(`notify ${text}`),
    setTransition: (id, t) => void s.calls.log.push(`transition ${id} ${t}`),
    select: (id) => void s.calls.log.push(`select ${id}`),
    placePoolAsset: (id, t, f) => void s.calls.log.push(`pool ${id} ${t} ${f}`),
    placeTitle: async (tpl, _n, t, f) => void s.calls.log.push(`title ${tpl} ${t} ${f}`),
    placeLibraryGraphic: (...args) => {
      s.calls.log.push(`graphic ${JSON.stringify(args)}`)
      return null
    },
    placeLibraryAsset: async (file, _n, t, f) => void s.calls.log.push(`asset ${file} ${t} ${f}`)
  }
  return { a, calls: s.calls }
}

describe('a drop on the picture (dropOnCanvas)', () => {
  it('sends a graphic to placeLibraryGraphic with only its template, and never fills it or offers the chip', async () => {
    const { a, calls } = canvasActions()
    await dropOnCanvas(graphicOf('counter'), a)
    expect(calls.log).toEqual(['graphic ["counter"]'])
  })

  /*
   * Round 8 item 1: a Library sticker or prop dropped on the picture lands as
   * a drop on the timeline lands it (contained, at the store's own
   * LIBRARY_DROP_SCALE, on the top video track at the playhead), with NO fill
   * and NO chip. Filling it cropped
   * a square emoji to the middle of a tall frame. This test used to expect
   * the fill and the chip for a sticker: it pinned that crop.
   */
  it('places a sticker and a prop on the top video track at the playhead, with no fill and no chip', async () => {
    const { a, calls } = canvasActions()
    await dropOnCanvas(sticker, a)
    expect(calls.log).toEqual(['asset stickers/heart.png v2 75'])
    calls.log.length = 0
    await dropOnCanvas(prop, a)
    expect(calls.log).toEqual(['asset props/fire_3d.png v2 75'])
  })

  // Round 10, 10.10: the handler hands on where the pointer was; the store says what takes a place.
  it('hands the pointer’s place on for a sticker, a prop and a pool file, and none when it has none', async () => {
    const at = { x: 0.3, y: -0.2 }
    for (const [payload, line] of [
      [sticker, 'asset stickers/heart.png v2 75'],
      [prop, 'asset props/fire_3d.png v2 75'],
      [poolPhoto, 'pool a-photo v2 75']
    ] as const) {
      const { a, calls } = canvasActions()
      await dropOnCanvas(payload, a, at)
      expect(calls.log[0], payload.name).toBe(`${line} at 0.3,-0.2`)
      calls.log.length = 0
      await dropOnCanvas(payload, a, null)
      expect(calls.log[0], payload.name).toBe(line)
    }
  })

  // Round 10, 10.11: the Library's own sticker, dragged a second time from Upload.
  it('places a Library sticker from the pool with no fill and no chip, and still fills a photo beside it', async () => {
    const pooled = (id: string, library?: true): MediaAsset => ({
      id, path: `/userData/raster/${id}.png`, name: id, kind: 'image', durationFrames: 90, width: 1024, height: 1024, fps: null, hasVideo: true, hasAudio: false, size: 1,
      ...(library ? { library } : {})
    })
    const { a, calls } = canvasActions()
    const project = a.project
    a.project = () => ({ ...project(), assets: [pooled('a-photo'), pooled('a-sticker', true)] })
    await dropOnCanvas({ ...poolPhoto, assetId: 'a-sticker' }, a)
    expect(calls.log).toEqual(['pool a-sticker v2 75'])
    calls.log.length = 0
    await dropOnCanvas(poolPhoto, a)
    expect(calls.log).toEqual(['pool a-photo v2 75', 'intent new-a-photo fill', 'chip new-a-photo fill'])
  })

  it('still fills a pool photo, a pool video and a title and offers the chip, on the top video track at the playhead', async () => {
    for (const [payload, place, clip] of [
      [poolPhoto, 'pool a-photo v2 75', 'new-a-photo'],
      [poolVideo, 'pool a-video v2 75', 'new-a-video'],
      [title, 'title titles/bold.svg v2 75', 'new-title']
    ] as const) {
      const { a, calls } = canvasActions()
      await dropOnCanvas(payload, a)
      expect(calls.log, payload.name).toEqual([place, `intent ${clip} fill`, `chip ${clip} fill`])
    }
  })

  it('refuses a sound and a transition with their notices', async () => {
    const { a, calls } = canvasActions()
    await dropOnCanvas(sfx, a)
    await dropOnCanvas(transition, a)
    await dropOnCanvas(null, a)
    expect(calls.log).toEqual(['notify Sounds go on an audio track, not on the picture', 'notify A transition goes on a cut in the timeline'])
  })
})

describe('a drop on a timeline track (dropOnTrack)', () => {
  it('lands a graphic on the dropped video track at the dropped frame', async () => {
    const { a, calls } = trackActions()
    await dropOnTrack(graphicOf('steps'), 'v1', 'video', 300, a)
    expect(calls.log).toEqual(['graphic ["steps","v1",300]'])
  })

  it('refuses a graphic on an audio track with the existing notice, placing nothing', async () => {
    const { a, calls } = trackActions()
    await dropOnTrack(graphicOf('counter'), 'a1', 'audio', 300, a)
    expect(calls.log).toEqual(['notify That belongs on a video track'])
  })

  it('places a picture and a sound as before, and refuses a sound on a video track', async () => {
    const { a, calls } = trackActions()
    await dropOnTrack(sticker, 'v2', 'video', 40, a)
    await dropOnTrack(sfx, 'a1', 'audio', 50, a)
    await dropOnTrack(sfx, 'v1', 'video', 50, a)
    expect(calls.log).toEqual(['asset stickers/heart.png v2 40', 'asset sfx/pop.wav a1 50', 'notify Sounds go on an audio track'])
  })
})

describe('the two components call these handlers', () => {
  const source = (file: string): string => readFileSync(join(root, 'src/renderer/src/components', file), 'utf8')

  it('Preview’s onCanvasDrop is dropOnCanvas, and no other fill-on-drop is left in it', () => {
    const preview = source('Preview.tsx')
    expect([...preview.matchAll(/const onCanvasDrop = useCallback\(\s*\(payload: DragPayload \| null, at: DropPlace \| null\): Promise<void> =>\s*dropOnCanvas\(payload, \{[^{}]*\}, at\),/g)]).toHaveLength(1)
    expect(preview).not.toMatch(/applyDropIntent\([^)]*'fill'\)/)
  })

  it('Preview gives the place on the finished picture, and none on the split view’s source half (Round 10, 10.10)', () => {
    const preview = source('Preview.tsx')
    // The one place the callback is called, with what it is given.
    expect([...preview.matchAll(/onCanvasDrop\(/g)]).toHaveLength(1)
    expect(preview).toMatch(
      /const rect = e\.currentTarget\.getBoundingClientRect\(\)\s+const point = \{ x: e\.clientX - rect\.left, y: e\.clientY - rect\.top \}\s+const onSource = point\.x < Math\.round\(box\.width \* splitRatio\)\s+void onCanvasDrop\(readDragPayload\(e\), outputRect && !onSource \? dropPlace\(point, outputRect\) : null\)/
    )
    // The same line the picture itself is split at (outputFrame), so the two halves agree.
    expect(preview).toMatch(/const splitX = Math\.round\(box\.width \* splitRatio\)\s+const gutter/)
  })

  it('Timeline’s handleDrop is dropOnTrack', () => {
    const timeline = source('Timeline.tsx')
    expect([...timeline.matchAll(/const handleDrop = useCallback\([^]*?=>\s*dropOnTrack\(payload, trackId, trackKind, frame,/g)]).toHaveLength(1)
    expect(timeline).not.toContain('placeLibraryGraphic(payload.template')
  })
})
