import { describe, expect, it } from 'vitest'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * Where the plan converts a PNG itself (render/plan.ts `keepClearParts`):
 * ahead of the filters in front of which ffmpeg would convert a palette PNG
 * and drop its clear part, and nowhere else. What main read of the file
 * decides (`clearPalette`, main/render/stillFacts.ts), and its name when there
 * is no answer. The pixels are in tests/integration/palettePng.int.test.ts.
 */

const SHAKE: Clip['motion'] = { kind: 'shake', amount: 0.41, hz: 17, decay: 0.46 }

type Facts = RenderRequest['clearPalette']

function planOf(asset: Partial<MediaAsset>, clip: Partial<Clip>, clearPalette?: Facts): ReturnType<typeof buildRenderPlan> {
  const base = emptyProject()
  const project: Project = {
    ...base,
    assets: [{
      id: 'a', path: '/m/a.png', name: 'a', kind: 'image', durationFrames: 60, width: 4000, height: 3000, fps: null,
      hasVideo: true, hasAudio: false, size: 0, ...asset
    }],
    clips: [{
      id: 'c', assetId: 'a', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...clip
    }]
  }
  return buildRenderPlan({ project, outputPath: '/o.mp4', clearPalette })
}

/** The filters on the clip's own input, in order. */
function chain(asset: Partial<MediaAsset>, clip: Partial<Clip>, clearPalette?: Facts): string[] {
  const plan = planOf(asset, clip, clearPalette)
  const label = `[${plan.clips.find((c) => c.clip.id === 'c')!.inputIndex}:v]`
  const own = plan.args[plan.args.indexOf('-filter_complex') + 1].split(';').filter((f) => f.startsWith(label))
  expect(own, 'one chain reads the clip').toHaveLength(1)
  // A comma inside quotes is an expression's, not the next filter.
  return own[0].slice(label.length).match(/(?:'[^']*'|[^,'])+/g)!
}

const converts = (filters: string[]): number[] => filters.flatMap((f, i) => (f === 'format=rgba' ? [i] : []))
const first = (filters: string[], name: string): number => filters.findIndex((f) => f.startsWith(`${name}=`))

const LOSING: [string, string, Partial<Clip>][] = [
  ['shake', 'zoompan', { motion: SHAKE }],
  ['a camera move', 'zoompan', { motion: { kind: 'kenburns', direction: 'in', amount: 0.2 } }],
  ['zoom keyframes', 'zoompan', { keyframes: { zoom: [{ frame: 0, value: 1 }, { frame: 59, value: 1.4 }] } }],
  ['one zoom key', 'zoompan', { keyframes: { zoom: [{ frame: 0, value: 1.2 }] } }],
  ['a hold', 'loop', { hold: true }]
]

describe('a PNG still is converted before the filters that would lose its clear part', () => {
  it.each(LOSING)('%s: format=rgba is ahead of %s and of any scale', (_, filter, clip) => {
    for (const path of ['/m/a.png', '/m/A.PNG', 'C:\\m\\two words.v2.Png']) {
      const filters = chain({ path }, clip)
      const at = converts(filters)
      expect(at, path).toHaveLength(1)
      expect(first(filters, filter), `${filter} is there`).toBeGreaterThan(at[0])
      // The move's own scale-down converts the picture too, so it must not come first.
      expect(first(filters, 'scale')).toBeGreaterThan(at[0])
    }
  })

  it('a hold and a shake together: once, ahead of both', () => {
    const filters = chain({}, { hold: true, motion: SHAKE })
    expect(converts(filters)).toHaveLength(1)
    expect(first(filters, 'loop')).toBeGreaterThan(converts(filters)[0])
    expect(first(filters, 'zoompan')).toBeGreaterThan(first(filters, 'loop'))
  })

  it('a PNG with none of them is not converted: it costs time and changes nothing', () => {
    expect(converts(chain({}, {}))).toEqual([])
    expect(converts(chain({}, { crop: { x: 0, y: 0, width: 2000, height: 1500 } }))).toEqual([])
    // One zoom key of 1 is no zoom.
    expect(converts(chain({}, { keyframes: { zoom: [{ frame: 0, value: 1 }] } }))).toEqual([])
  })

  it.each(LOSING)('%s: nothing else gets it', (_, filter, clip) => {
    const others: Partial<MediaAsset>[] = [
      { path: '/m/a.jpg' },
      // Only the name's own extension counts, not the folder's.
      { path: '/m/logos.png/a.jpg' },
      { path: '/m/a.png.jpeg' },
      { path: '/m/a.mov', kind: 'video', fps: 30 },
      { path: '/m/0.png', frames: { pattern: '/m/%d.png', count: 4 } }
    ]
    for (const asset of others) {
      const filters = chain(asset, clip)
      // A drawn animation is held by `tpad`.
      const runs = asset.frames && filter === 'loop' ? 'tpad' : filter
      expect(first(filters, runs), `${asset.path} still runs ${runs}`).toBeGreaterThanOrEqual(0)
      expect(converts(filters), asset.path).toEqual([])
    }
  })
})

describe('what main read of the file goes ahead of its name', () => {
  it.each(LOSING)('%s: a palette with clear entries is converted whatever it is called', (_, filter, clip) => {
    for (const path of ['/m/logo.jpg', '/m/logo.webp', '/m/logo.tif', '/m/logo', '/m/logo.png']) {
      const filters = chain({ path }, clip, { a: true })
      const at = converts(filters)
      expect(at, path).toHaveLength(1)
      expect(first(filters, filter), `${filter} is there`).toBeGreaterThan(at[0])
      expect(first(filters, 'scale')).toBeGreaterThan(at[0])
    }
  })

  it.each(LOSING)('%s: any other picture is not, though it is a .png, and nothing else in the command changes', (_, filter, clip) => {
    const filters = chain({}, clip, { a: false })
    expect(first(filters, filter), `${filter} is there`).toBeGreaterThanOrEqual(0)
    expect(converts(filters)).toEqual([])
    const converted = planOf({}, clip, { a: true }).args
    expect(converted.join('\n').split('format=rgba,'), 'the conversion is there once').toHaveLength(2)
    expect(planOf({}, clip, { a: false }).args).toEqual(converted.map((arg) => arg.replace('format=rgba,', '')))
  })

  it('no answer for this picture: its name decides, whatever is known of another', () => {
    const none: Facts[] = [undefined, {}, { other: false }, { other: true }]
    for (const facts of none) {
      expect(converts(chain({}, { motion: SHAKE }, facts)), JSON.stringify(facts)).toHaveLength(1)
      expect(converts(chain({ path: '/m/a.jpg' }, { motion: SHAKE }, facts)), JSON.stringify(facts)).toEqual([])
    }
    // An id every object answers to is not an answer.
    const odd = { id: 'constructor', path: '/m/a.jpg' }
    expect(converts(chain(odd, { assetId: 'constructor', motion: SHAKE }, {}))).toEqual([])
  })

  it('a palette with clear entries and no move or hold is not converted', () => {
    expect(converts(chain({}, {}, { a: true }))).toEqual([])
    expect(converts(chain({ path: '/m/a.jpg' }, { crop: { x: 0, y: 0, width: 2000, height: 1500 } }, { a: true }))).toEqual([])
  })

  it.each(LOSING)('%s: a video and drawn frames are never converted', (_, filter, clip) => {
    const others: Partial<MediaAsset>[] = [
      { path: '/m/a.mov', kind: 'video', fps: 30 },
      { path: '/m/0.png', frames: { pattern: '/m/%d.png', count: 4 } }
    ]
    for (const asset of others) {
      const filters = chain(asset, clip, { a: true })
      // A drawn animation is held by `tpad`.
      const runs = asset.frames && filter === 'loop' ? 'tpad' : filter
      expect(first(filters, runs), `${asset.path} still runs ${runs}`).toBeGreaterThanOrEqual(0)
      expect(converts(filters), asset.path).toEqual([])
    }
  })
})
