import { describe, it, expect } from 'vitest'
import { bakeForExport, exportBakeSizes, exportKey, type Bakers } from '@shared/render/exportBake'
import { buildRenderPlan } from '@shared/render/plan'
import { ExportStopped } from '@shared/render/exportId'
import { emptyProject, type CardShape, type Clip, type MediaAsset, type Project, type SolidSpec } from '@shared/timeline'
import { CARD_SHAPES, shapeBox, shapeSize } from '@shared/render/cardShape'
import type { GraphicSpec } from '@shared/graphics/template'
import type { GraphicTargets } from '@shared/graphics/items'
import { graphicStyleOf } from '@shared/graphics/style'
import { defaultMask } from '@shared/render/mask'

/*
 * An export draws its own cards, at its own canvas, into a copy.
 *
 * The editor's rebake drew at the PROJECT's canvas and wrote into the edit, so
 * a 16:9 project through the 9:16 preset got its titles letterboxed, and every
 * export added undo entries and marked the project unsaved. Found by the B2
 * review. The drawing itself is canvas code; here it is faked, recording what
 * it was asked for, because what is under test is what gets ASKED.
 */

interface Call { kind: string; key: string; width: number; height: number; asShape?: boolean }

function fakeBakers(fail: string[] = []): { bakers: Bakers; calls: Call[] } {
  const calls: Call[] = []
  const record = (kind: string, key: string, width: number, height: number, asShape?: boolean): void => {
    calls.push({ kind, key, width, height, ...(asShape === undefined ? {} : { asShape }) })
    if (fail.includes(key)) throw new Error(`could not draw ${key}`)
  }
  const bakers: Bakers = {
    text: async (_s, key, w, h, asShape) => { record('text', key, w, h, asShape || undefined); return `/cache/${key}.png` },
    textSequence: async (spec, key, w, h, _fps, _most, asShape) => {
      record('textSequence', key, w, h, asShape || undefined)
      return spec.animationId ? { pattern: `/cache/${key}.seq/%05d.png`, frames: 30 } : null
    },
    solid: async (_s, key, w, h) => { record('solid', key, w, h); return `/cache/${key}.png` },
    title: async (_s, key, w, h) => { record('title', key, w, h); return `/cache/${key}.png` },
    paper: async (_s, key, w, h, frames) => {
      record('paper', key, w, h)
      return { pattern: `/cache/${key}.seq/%05d.png`, frames }
    },
    carousel: async (_s, key, _p, w, h, frames) => {
      record('carousel', key, w, h)
      return { pattern: `/cache/${key}.seq/%05d.png`, frames }
    },
    moment: async (_s, key, _t, w, h, frames) => {
      record('moment', key, w, h)
      return { pattern: `/cache/${key}.seq/%05d.png`, frames }
    },
    graphic: async (_s, _style, key, w, h, frames) => {
      record('graphic', key, w, h)
      return { pattern: `/cache/${key}.seq/%05d.png`, frames }
    }
  }
  return { bakers, calls }
}

const asset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/edit/${id}.png`, name: id, kind: 'image', durationFrames: 90,
  width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 0, ...over
})
const clip = (over: Partial<Clip> & { id: string; assetId: string }): Clip => ({
  trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})

/** A 16:9 project with one of each generated card and a real video clip. */
function landscape(): Project {
  return {
    ...emptyProject(),
    settings: { ...emptyProject().settings, width: 1920, height: 1080, fps: 30 },
    assets: [
      asset('video', { kind: 'video', path: '/media/shot.mp4', hasAudio: true, fps: 30 }),
      // The text asset still carries frames from when the caption was animated;
      // it is not any more, and the export must not replay them.
      asset('t', { frames: { pattern: '/edit/t.seq/%05d.png', count: 12 } }),
      asset('s'), asset('ti'), asset('p'), asset('photo', { path: '/media/photo.jpg' }), asset('r')
    ],
    clips: [
      clip({ id: 'shot', assetId: 'video' }),
      clip({ id: 'words', assetId: 't', text: { content: 'Hello', version: 3 } as NonNullable<Clip['text']> }),
      clip({ id: 'card', assetId: 's', solid: { color: '#ff0000', opacity: 1, version: 1 } }),
      clip({ id: 'name', assetId: 'ti', title: { template: '/t/lower.svg', texts: {}, version: 2 } as NonNullable<Clip['title']> }),
      clip({ id: 'news', assetId: 'p', paper: { holdFrames: 10 } as NonNullable<Clip['paper']> }),
      clip({ id: 'ring', assetId: 'r', carousel: { assetIds: ['photo'] } as NonNullable<Clip['carousel']> })
    ]
  }
}

/** One export's id, so the keys it draws under can be written down (render/exportId.ts). */
const ID = '0123456789ab'
/** The key the export draws clip `clipId` of `project` under: `e-<id>-<its place in the clips>`. */
const keyOf = (project: Project, clipId: string): string => exportKey(ID, project.clips.findIndex((c) => c.id === clipId))

const sizeOf = (calls: Call[], kind: string): { width: number; height: number } => {
  const call = calls.find((c) => c.kind === kind)!
  return { width: call.width, height: call.height }
}

describe('the sizes an export draws its cards at', () => {
  it('draws in the EXPORT’s shape when it differs, though the pixel count is the same', () => {
    // 1920×1080 and 1080×1920 are the same area — which is why an area test missed it.
    const { stills, runs } = exportBakeSizes({ width: 1920, height: 1080 }, { width: 1080, height: 1920 })
    expect(stills).toEqual({ width: 1080, height: 1920 })
    expect(runs).toEqual({ width: 1080, height: 1920 })
  })

  it('draws stills at 4K for a 4K export, and keeps picture runs to the canvas’s pixels', () => {
    const { stills, runs } = exportBakeSizes({ width: 1920, height: 1080 }, { width: 3840, height: 2160 })
    expect(stills).toEqual({ width: 3840, height: 2160 })
    expect(runs).toEqual({ width: 1920, height: 1080 })
  })

  it('draws smaller for a smaller export', () => {
    const { stills, runs } = exportBakeSizes({ width: 1920, height: 1080 }, { width: 1280, height: 720 })
    expect(stills).toEqual({ width: 1280, height: 720 })
    expect(runs).toEqual({ width: 1280, height: 720 })
  })

  it('keeps a portrait 4K run portrait while bringing it down to the canvas’s pixels', () => {
    const { runs } = exportBakeSizes({ width: 1920, height: 1080 }, { width: 2160, height: 3840 })
    expect(runs.height).toBeGreaterThan(runs.width)
    expect(runs.width * runs.height).toBeLessThanOrEqual(1920 * 1080 + 4000)
    expect(runs.width % 2 + (runs.height % 2)).toBe(0)
  })
})

describe('baking for one export', () => {
  it('draws every card at the export’s canvas — a 16:9 edit through the 9:16 preset', async () => {
    const { bakers, calls } = fakeBakers()
    await bakeForExport(landscape(), { width: 1080, height: 1920 }, bakers)
    for (const kind of ['text', 'solid', 'title', 'paper', 'carousel']) {
      expect(sizeOf(calls, kind), kind).toEqual({ width: 1080, height: 1920 })
    }
  })

  it('draws a word that is another clip’s shape as its letters alone, still and moving', async () => {
    const { bakers, calls } = fakeBakers()
    const edit = landscape()
    const words = edit.clips.filter((c) => c.text)
    expect(words.length).toBeGreaterThan(0)
    await bakeForExport({ ...edit, clips: edit.clips.map((c) => (c.id === words[0].id ? { ...c, matteOnly: true } : c)) }, { width: 1080, height: 1920 }, bakers)
    const drawn = calls.filter((c) => c.kind === 'text' || c.kind === 'textSequence')
    const shapes = drawn.filter((c) => c.asShape)
    expect(shapes.map((c) => c.kind).sort()).toEqual(['text', 'textSequence'])
    expect(new Set(shapes.map((c) => c.key)).size).toBe(1)
    // Every other word keeps its shadow.
    const plain = fakeBakers()
    await bakeForExport(edit, { width: 1080, height: 1920 }, plain.bakers)
    expect(plain.calls.filter((c) => c.asShape)).toEqual([])
  })

  it('points the copy at the export’s files, with their real sizes', async () => {
    const { bakers } = fakeBakers()
    const out = await bakeForExport(landscape(), { width: 1080, height: 1920 }, bakers, undefined, ID)
    const card = out.assets.find((a) => a.id === 's')!
    expect(card.path).toBe(`/cache/${keyOf(landscape(), 'card')}.png`)
    expect({ width: card.width, height: card.height }).toEqual({ width: 1080, height: 1920 })
    const news = out.assets.find((a) => a.id === 'p')!
    expect(news.frames).toEqual({ pattern: `/cache/${keyOf(landscape(), 'news')}.seq/%05d.png`, count: 60 })
    // A still caption has no frames — it must not inherit the edit's old ones.
    const words = out.assets.find((a) => a.id === 't')!
    expect(words.frames).toBeUndefined()
  })

  it('draws a card cut to a shape as large as it is shown and without the clear part round it, and says that size', async () => {
    const bake = async (shape: CardShape, more: Partial<Clip>): Promise<{ asked: SolidSpec; size: [number, number]; said: (number | null)[] }> => {
      const { bakers } = fakeBakers()
      let asked: SolidSpec | null = null
      let size: [number, number] = [0, 0]
      bakers.solid = async (spec, key, w, h) => {
        ;[asked, size] = [spec, [w, h]]
        return `/cache/${key}.png`
      }
      const edit = { ...landscape(), clips: [clip({ id: 'card', assetId: 's', solid: { color: '#ff0000', opacity: 1, version: 1, shape }, ...more })] }
      const out = await bakeForExport(edit, { width: 1080, height: 1920 }, bakers, undefined, ID)
      const { width, height } = out.assets.find((a) => a.id === 's')!
      return { asked: asked!, size, said: [width, height] }
    }
    const placed = (scale: number, more: Partial<Clip['transform']> = {}): Partial<Clip> => ({ transform: { x: 0, y: 0, scale, rotation: 0, opacity: 1, ...more } })
    // The star of the posters, 1.3 times the frame wide: its own pixels, and a little clear above and below.
    for (const [scale, width] of [[1.3, 1404], [0.5, 540]]) {
      const { asked, size, said } = await bake(CARD_SHAPES.burst, placed(scale))
      expect(size[0], `${scale}`).toBe(width)
      expect(size[1] - width).toBeGreaterThan(0)
      expect(size[1] - width).toBeLessThanOrEqual(12)
      expect(said).toEqual(size)
      expect(asked).toEqual({ color: '#ff0000', opacity: 1, version: 1, shape: CARD_SHAPES.burst })
    }
    // As good as one scale is one: the Size slider writes both, the second through a division (1.2999999999999998 beside 1.3).
    expect((await bake(CARD_SHAPES.burst, placed(1.3, { scaleY: (0.62 * 130) / 100 / 0.62 }))).size[0]).toBe(1404)
    // Dots keep their step, which is a share of the picture's shorter side.
    const dots = await bake({ ...CARD_SHAPES.fade, ratio: 6, cell: 0.03 }, placed(1.6))
    expect((dots.asked.shape as { cell: number }).cell * Math.min(...dots.size)).toBeCloseTo(0.03 * 1080 * 1.6, 6)
    // What is measured in the canvas-sized picture keeps it.
    for (const more of [
      { ...placed(0.5), crop: { x: 0, y: 0, width: 200, height: 200 } },
      { ...placed(0.5), matteOnly: true },
      { ...placed(0.5), motion: { kind: 'zoom', direction: 'in', amount: 0.1 } as unknown as Clip['motion'] },
      { ...placed(0.5), keyframes: { zoom: [{ frame: 0, value: 1, ease: 'linear' }] } } as Partial<Clip>,
      placed(0.5, { scaleY: 0.2, fit: 'cover' }),
      // A side of its box pulled on the picture: the window fits that picture into the box, by the shorter of the two.
      placed(0.9, { scaleY: 0.6, fit: 'contain' }),
      placed(0.6, { scaleY: 0.9, fit: 'contain' }),
      // A blur reaches for the colour round the shape.
      { ...placed(0.5), mask: defaultMask('blur') }
    ]) {
      const { size, said, asked } = await bake(CARD_SHAPES.circle, more)
      expect([size, said], JSON.stringify(more)).toEqual([[1080, 1920], [1080, 1920]])
      expect(asked.shape).toEqual(CARD_SHAPES.circle)
    }
  })

  it('dots that fill the edit’s frame fill an export of another shape, and every other clip is the edit’s own', async () => {
    const { bakers } = fakeBakers()
    let asked: SolidSpec | undefined
    bakers.solid = async (spec, key) => ((asked = spec), `/cache/${key}.png`)
    const edit = landscape()
    const dots = { ...CARD_SHAPES.fade, ratio: 16 / 9 }
    edit.clips = edit.clips.map((c) => (c.id === 'card' ? { ...c, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'contain' }, solid: { ...c.solid!, shape: dots } } : c))
    const bakedAt = async (width: number, height: number): Promise<Clip[]> => (await bakeForExport(edit, { width, height }, bakers, undefined, ID)).clips
    const tall = await bakedAt(1080, 1920)
    const card = tall.find((c) => c.id === 'card')!
    const seen = shapeSize(card.solid!.shape!, { width: 1080, height: 1920 }, card.transform.scale)
    expect([seen.width, seen.height]).toEqual([expect.closeTo(1080, 6), expect.closeTo(1920, 6)])
    // Drawn as it is then placed.
    expect(shapeBox(asked!.shape!, 1080, 1920)).toEqual({ x: 0, y: 0, width: 1080, height: 1920 })
    expect((asked!.shape as { cell: number }).cell).toBeCloseTo(dots.cell, 9)
    for (const c of tall) if (c.id !== 'card') expect(c, c.id).toBe(edit.clips.find((e) => e.id === c.id))
    // Ones pulled by a side come out in one scale, the one they were seen at.
    edit.clips = edit.clips.map((c) => (c.id === 'card' ? { ...c, transform: { ...c.transform, scale: 0.8, scaleY: 0.4 } } : c))
    const pulled = (await bakedAt(1080, 1920)).find((c) => c.id === 'card')!
    expect([pulled.transform.scale, 'scaleY' in pulled.transform]).toEqual([expect.closeTo(0.4, 9), false])
    // The edit's own shape at another size changes no clip.
    expect(await bakedAt(1280, 720)).toBe(edit.clips)
  })

  it('never writes to the edit: the project handed in is unchanged, and its files untouched', async () => {
    const { bakers, calls } = fakeBakers()
    const edit = landscape()
    const before = structuredClone(edit)
    await bakeForExport(edit, { width: 1080, height: 1920 }, bakers)
    expect(edit).toEqual(before)
    // Every file drawn is the export's own, never a name the edit points at (an edit's card is named by its clip's id).
    for (const call of calls) {
      expect(call.key, call.key).toMatch(/^e-[0-9a-f]{12}-\d+$/)
      expect(edit.clips.map((c) => c.id)).not.toContain(call.key)
    }
  })

  it('leaves footage alone', async () => {
    const { bakers } = fakeBakers()
    const edit = landscape()
    const out = await bakeForExport(edit, { width: 1080, height: 1920 }, bakers)
    expect(out.assets.find((a) => a.id === 'video')).toBe(edit.assets.find((a) => a.id === 'video'))
    expect(out.clips).toBe(edit.clips)
  })

  it('uses a card’s last picture when it will not redraw, and says so', async () => {
    const { bakers } = fakeBakers([keyOf(landscape(), 'card')])
    const heard: string[] = []
    const edit = landscape()
    const out = await bakeForExport(edit, { width: 1080, height: 1920 }, bakers, (c) => heard.push(c.id), ID)
    expect(heard).toEqual(['card'])
    expect(out.assets.find((a) => a.id === 's')).toEqual(edit.assets.find((a) => a.id === 's'))
    // And the rest were still drawn.
    expect(out.assets.find((a) => a.id === 't')!.path).toBe(`/cache/${keyOf(edit, 'words')}.png`)
  })
})

/*
 * Round 2, items 2 and 9: each export's cards under keys of its own, how far
 * the drawing has got, and the Preparing row's X.
 */
describe('one export’s own cards, counted, and stoppable between them', () => {
  it('two exports draw under disjoint keys of the export shape, so the second never rewrites the first’s', async () => {
    const first = fakeBakers()
    const second = fakeBakers()
    await bakeForExport(landscape(), { width: 1080, height: 1920 }, first.bakers, undefined, ID)
    await bakeForExport(landscape(), { width: 1920, height: 1080 }, second.bakers, undefined, 'ba9876543210')
    const keys = (calls: Call[]): Set<string> => new Set(calls.map((c) => c.key))
    expect(first.calls.length).toBeGreaterThan(0)
    for (const key of keys(first.calls)) {
      expect(key).toMatch(/^e-0123456789ab-\d+$/)
      expect(keys(second.calls).has(key), key).toBe(false)
    }
    for (const key of keys(second.calls)) expect(key).toMatch(/^e-ba9876543210-\d+$/)
  })

  it('makes an id of its own when none is given, and refuses one that is not of the shape before drawing', async () => {
    const { bakers, calls } = fakeBakers()
    await bakeForExport(landscape(), { width: 1080, height: 1920 }, bakers)
    expect(calls.every((c) => /^e-[0-9a-f]{12}-\d+$/.test(c.key))).toBe(true)
    for (const bad of ['../x', 'CON', '0123456789AB', '0123456789a']) {
      const refused = fakeBakers()
      await expect(bakeForExport(landscape(), { width: 1080, height: 1920 }, refused.bakers, undefined, bad), bad).rejects.toThrow()
      expect(refused.calls, bad).toEqual([])
    }
  })

  it('reports each card drawn against the cards that draw themselves, a card that failed included', async () => {
    // landscape(): a video clip and five cards; the colour card will not draw.
    const { bakers } = fakeBakers([keyOf(landscape(), 'card')])
    const heard: [number, number][] = []
    await bakeForExport(landscape(), { width: 1080, height: 1920 }, bakers, () => undefined, ID, { progress: (done, total) => heard.push([done, total]) })
    expect(heard).toEqual([[0, 5], [1, 5], [2, 5], [3, 5], [4, 5], [5, 5]])
  })

  it('stops between cards when asked, drawing no further card, and says so by ExportStopped', async () => {
    const { bakers, calls } = fakeBakers()
    let drawn = 0
    const run = bakeForExport(landscape(), { width: 1080, height: 1920 }, bakers, () => undefined, ID, {
      stopped: () => drawn >= 2,
      progress: (done) => {
        drawn = done
      }
    })
    await expect(run).rejects.toBeInstanceOf(ExportStopped)
    // The words (text and its sequence) and the colour card, then nothing: the title, the clipping and the ring never drawn.
    expect(calls.map((c) => c.kind)).toEqual(['text', 'textSequence', 'solid'])
  })
})

/* -------------------------------------------------------------- graphics */

/*
 * The graphic's branch (docs/CLIPS.md §6.3, "The export, the store, the
 * preview"): baked at the STILLS' size with the style `graphicStyleOf`
 * resolves, its targets read on the export's canvas at the clip's first
 * frame, the box allowed only at the identity placement, and the export's
 * copy of the asset carrying the box when the bake took it. The drop of a
 * graphic that will not draw is tests/graphicGuards.test.ts's (lane C's half).
 */
describe('a graphic', () => {
  const BOX = { x: 120, y: 1400, width: 840, height: 300 }
  const spec = (over: Partial<GraphicSpec> = {}): GraphicSpec => ({
    data: { template: 'counter', value: '40', label: 'forty' },
    seconds: 2,
    beats: [0.5],
    place: { auto: true, third: 'bottom' },
    // On the shot, in source units: the targets' spec route (graphics/targets.ts).
    subject: { clipId: 'shot', box: { x: 0.1, y: 0.2, width: 0.2, height: 0.3 }, ms: 0 },
    seed: 1,
    version: 3,
    ...over
  })
  interface Ask { key: string; width: number; height: number; frames: number; fps: number; boxAllowed: boolean; styleId: string; accent: string; at: (GraphicTargets | null)[] }
  /** Fake bakers recording what the graphic was asked for, answering `give`. */
  const bakers = (give: { pattern: string; frames: number; box?: typeof BOX } | null): { bakers: Bakers; asks: Ask[] } => {
    const asks: Ask[] = []
    const unused = async (): Promise<never> => { throw new Error('not this one') }
    return {
      asks,
      bakers: {
        text: unused, textSequence: async () => null, solid: unused, title: unused, paper: unused, carousel: unused, moment: unused,
        graphic: async (_spec, style, key, width, height, frames, fps, targetsAt, boxAllowed) => {
          asks.push({ key, width, height, frames, fps, boxAllowed, styleId: style.id, accent: style.palette.accent, at: [targetsAt(0), targetsAt(20)] })
          return give
        }
      }
    }
  }
  /** The project's one style, with an override only the project carries: what tells the project's style from a default. */
  const GRAPHICS = { styleId: 'clean', overrides: { 'palette.accent': '#2563EB' }, sound: true }
  /** A 9:16 project: a 1080×1920 shot on v1 (`shotFrames` long), a graphic over it on v2 from frame 30, at the identity unless `over` says otherwise. */
  const edit = (over: Partial<Clip> = {}, shotFrames = 300): Project => ({
    ...emptyProject(),
    settings: { ...emptyProject().settings, width: 1080, height: 1920, fps: 30 },
    graphics: GRAPHICS,
    assets: [
      asset('video', { kind: 'video', path: '/media/shot.mp4', width: 1080, height: 1920, fps: 30, durationFrames: 300 }),
      asset('g', { path: '', width: 1080, height: 1920, durationFrames: 300 })
    ],
    clips: [
      clip({ id: 'shot', assetId: 'video', duration: shotFrames }),
      clip({ id: 'g', assetId: 'g', trackId: 'v2', start: 30, duration: 60, graphic: spec(), keyframes: { opacity: [{ frame: 51, value: 1, ease: 'smooth' }, { frame: 59, value: 0 }] }, ...over })
    ]
  })

  it('is baked at the stills’ size, the export canvas exactly, under the export’s own key, with the project’s style, for the clip’s frames at its rate', async () => {
    const { bakers: b, asks } = bakers({ pattern: '/cache/g-export.seq/%05d.png', frames: 31 })
    await bakeForExport(edit(), { width: 1080, height: 1920 }, b, undefined, ID)
    expect(asks).toHaveLength(1)
    // The project's style with its override, as `graphicStyleOf` resolves it (the one call the store and the preview make too).
    expect(asks[0]).toMatchObject({ key: keyOf(edit(), 'g'), width: 1080, height: 1920, frames: 60, fps: 30, boxAllowed: true, styleId: 'clean', accent: '#2563EB' })
    expect(asks[0].accent).toBe(graphicStyleOf({ graphics: GRAPHICS }, spec()).palette.accent)
    // At 4K, the stills' size is the export canvas: 4K lines and type, not 1080's blown up.
    asks.length = 0
    await bakeForExport(edit(), { width: 2160, height: 3840 }, b)
    expect(asks[0]).toMatchObject({ width: 2160, height: 3840 })
  })

  it('hands targets read on the export’s canvas at the stills’ size: the subject the clip’s first frame sees, for every frame of it', async () => {
    const { bakers: b, asks } = bakers(null)
    await bakeForExport(edit(), { width: 1080, height: 1920 }, b)
    // The 0.1/0.2 box of the 1080×1920 shot, on a 1080×1920 frame: x 108, y 384, 216×576 (graphics/targets.ts, the frames' Built note).
    expect(asks[0].at[0]?.subject).toMatchObject({ x: 108, y: 384, width: 216, height: 576 })
    expect(asks[0].at[1]).toEqual(asks[0].at[0])
    // Half the size, half the pixels: the targets are in the STILLS' pixels, not the project's.
    asks.length = 0
    await bakeForExport(edit(), { width: 540, height: 960 }, b)
    expect(asks[0].at[0]?.subject).toMatchObject({ x: 54, y: 192, width: 108, height: 288 })
    // The onset's, though the shot ends under the graphic: frame 20 of the clip is past the shot, and still sees the box.
    asks.length = 0
    await bakeForExport(edit({}, 45), { width: 1080, height: 1920 }, b)
    expect(asks[0].at[0]?.subject).toMatchObject({ x: 108, y: 384, width: 216, height: 576 })
    expect(asks[0].at[1]).toEqual(asks[0].at[0])
  })

  it('allows the box only at the identity placement: not turned, keyed, masked, cropped, matted or wiped on', async () => {
    const { bakers: b, asks } = bakers(null)
    const refused: Partial<Clip>[] = [
      { transform: { x: 0, y: 0, scale: 1, rotation: 10, opacity: 1 } },
      { keyframes: { zoom: [{ frame: 0, value: 1 }, { frame: 30, value: 1.4 }] } },
      // Sized against the stream, which on the box route would be the box, not the canvas the preview draws them on.
      { mask: defaultMask('reveal') },
      { crop: { x: 0, y: 0, width: 540, height: 1920 } },
      { matte: { clipId: 'shot' } },
      { transitionIn: { id: 'dissolve', durationFrames: 14 } }
    ]
    for (const over of refused) {
      asks.length = 0
      await bakeForExport(edit(over), { width: 1080, height: 1920 }, b)
      expect(asks[0].boxAllowed, JSON.stringify(over)).toBe(false)
    }
    // A mask that masks nothing is no mask.
    asks.length = 0
    await bakeForExport(edit({ mask: { ...defaultMask('blur'), blur: 0 } }), { width: 1080, height: 1920 }, b)
    expect(asks[0].boxAllowed).toBe(true)
  })

  it('points the copy at the frames: at the box’s size with frames.box when the bake took the box, at the stills’ size without one; never the edit', async () => {
    const boxed = bakers({ pattern: '/cache/g-export.seq/%05d.png', frames: 31, box: BOX })
    const source = edit()
    const out = await bakeForExport(source, { width: 1080, height: 1920 }, boxed.bakers)
    const drawn = out.assets.find((a) => a.id === 'g')!
    expect(drawn.path).toBe('/cache/g-export.seq/00000.png')
    expect({ width: drawn.width, height: drawn.height }).toEqual({ width: 840, height: 300 })
    expect(drawn.frames).toEqual({ pattern: '/cache/g-export.seq/%05d.png', count: 31, box: BOX })
    // Nothing of the box's x and y lands on the asset itself.
    expect('x' in drawn).toBe(false)
    expect(out.clips.map((c) => c.id)).toEqual(['shot', 'g'])
    expect(source.assets.find((a) => a.id === 'g')!.path).toBe('')
    expect(source.assets.find((a) => a.id === 'g')!.frames).toBeUndefined()

    const whole = bakers({ pattern: '/cache/g-export.seq/%05d.png', frames: 31 })
    const canvas = (await bakeForExport(source, { width: 1080, height: 1920 }, whole.bakers)).assets.find((a) => a.id === 'g')!
    expect({ width: canvas.width, height: canvas.height }).toEqual({ width: 1080, height: 1920 })
    expect(canvas.frames).toEqual({ pattern: '/cache/g-export.seq/%05d.png', count: 31 })
  })
})

/*
 * Round 4, item 3: two clips over ONE generated record (the halves of a card
 * split before splits gave the right half its own, a caption cut in two) are
 * two drawings in the export. Repointing the shared record gave both clips the
 * drawing of whichever came later in the clips.
 */
describe('two drawn clips that share one record', () => {
  /** A 16:9 project whose clips `a` and `b` share asset `shared`, with a video between them. */
  function sharing(a: Partial<Clip>, b: Partial<Clip>): Project {
    return {
      ...emptyProject(),
      settings: { ...emptyProject().settings, width: 1920, height: 1080, fps: 30 },
      assets: [asset('shared'), asset('video', { kind: 'video', path: '/media/shot.mp4', hasAudio: true, fps: 30 })],
      clips: [
        clip({ id: 'left', assetId: 'shared', start: 0, duration: 60, ...a }),
        clip({ id: 'shot', assetId: 'video', start: 60, duration: 30 }),
        clip({ id: 'right', assetId: 'shared', start: 90, duration: 30, ...b })
      ]
    }
  }
  const assetOf = (out: Project, clipId: string): MediaAsset => {
    const id = out.clips.find((c) => c.id === clipId)!.assetId
    const found = out.assets.filter((x) => x.id === id)
    expect(found, clipId).toHaveLength(1)
    return found[0]
  }

  it('gives each colour card its own asset, drawn under its own key', async () => {
    const edit = sharing(
      { solid: { color: '#ff0000', opacity: 1, version: 1 } },
      { solid: { color: '#0000ff', opacity: 1, version: 2 } }
    )
    const { bakers } = fakeBakers()
    const out = await bakeForExport(edit, { width: 1920, height: 1080 }, bakers, undefined, ID)
    const left = assetOf(out, 'left')
    const right = assetOf(out, 'right')
    expect(left.id).not.toBe(right.id)
    expect(left.path).toBe(`/cache/${keyOf(edit, 'left')}.png`)
    expect(right.path).toBe(`/cache/${keyOf(edit, 'right')}.png`)
    // Every asset id in the copy is unique, and of the characters asset ids already use.
    const ids = out.assets.map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+$/)
    // The edit is not written to.
    expect(edit.clips.map((c) => c.assetId)).toEqual(['shared', 'video', 'shared'])
    expect(edit.assets.map((x) => x.id)).toEqual(['shared', 'video'])
  })

  it('a caption cut in two whose halves say different words: each half exports its own words', async () => {
    const edit = sharing(
      { text: { content: 'First', version: 1 } as NonNullable<Clip['text']> },
      { text: { content: 'Second', version: 1 } as NonNullable<Clip['text']> }
    )
    const asked: { content: string; key: string }[] = []
    const { bakers } = fakeBakers()
    const out = await bakeForExport(edit, { width: 1920, height: 1080 }, {
      ...bakers,
      text: async (spec, key) => { asked.push({ content: spec.content, key }); return `/cache/${key}.png` }
    }, undefined, ID)
    expect(asked).toEqual([{ content: 'First', key: keyOf(edit, 'left') }, { content: 'Second', key: keyOf(edit, 'right') }])
    expect(assetOf(out, 'left').path).toBe(`/cache/${keyOf(edit, 'left')}.png`)
    expect(assetOf(out, 'right').path).toBe(`/cache/${keyOf(edit, 'right')}.png`)
  })

  it('clippings of two lengths: each half reads a run of its own length', async () => {
    const paper = { holdFrames: 10 } as NonNullable<Clip['paper']>
    const edit = sharing({ paper }, { paper })
    const { bakers } = fakeBakers()
    const out = await bakeForExport(edit, { width: 1920, height: 1080 }, bakers, undefined, ID)
    expect(assetOf(out, 'left').frames).toEqual({ pattern: `/cache/${keyOf(edit, 'left')}.seq/%05d.png`, count: 60 })
    expect(assetOf(out, 'right').frames).toEqual({ pattern: `/cache/${keyOf(edit, 'right')}.seq/%05d.png`, count: 30 })
  })

  it('the export’s copy still builds its graph, each half reading its own file', async () => {
    const edit = sharing(
      { solid: { color: '#ff0000', opacity: 1, version: 1 } },
      { solid: { color: '#0000ff', opacity: 1, version: 2 } }
    )
    const { bakers } = fakeBakers()
    const out = await bakeForExport(edit, { width: 1920, height: 1080 }, bakers, undefined, ID)
    const args = buildRenderPlan({ project: out, outputPath: '/tmp/x.mp4' }).args
    const inputs = args.filter((_, i) => args[i - 1] === '-i')
    expect(inputs.filter((i) => i === `/cache/${keyOf(edit, 'left')}.png`)).toHaveLength(1)
    expect(inputs.filter((i) => i === `/cache/${keyOf(edit, 'right')}.png`)).toHaveLength(1)
  })

  it('a card that will not redraw keeps the edit’s record; its sister still gets its own drawing', async () => {
    const edit = sharing(
      { solid: { color: '#ff0000', opacity: 1, version: 1 } },
      { solid: { color: '#0000ff', opacity: 1, version: 2 } }
    )
    const { bakers } = fakeBakers([keyOf(edit, 'left')])
    const out = await bakeForExport(edit, { width: 1920, height: 1080 }, bakers, undefined, ID)
    expect(assetOf(out, 'left')).toEqual(edit.assets[0])
    expect(assetOf(out, 'right').path).toBe(`/cache/${keyOf(edit, 'right')}.png`)
  })

  it('a project where no record is shared exports exactly as before: every record replaced where it is, no clip repointed', async () => {
    const edit = landscape()
    const { bakers } = fakeBakers()
    const out = await bakeForExport(edit, { width: 1080, height: 1920 }, bakers, undefined, ID)
    expect(out.assets.map((x) => x.id)).toEqual(edit.assets.map((x) => x.id))
    expect(out.clips).toBe(edit.clips)
  })
})
