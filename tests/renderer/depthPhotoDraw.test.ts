import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Clip, MediaAsset, Project } from '@shared/timeline'
import { defaultMask } from '@shared/render/mask'
import { FRAME, drawnFrame } from './previewLayer'

/*
 * A photo with a Depth move, drawn as its planes: with a turn, a window, a
 * mask, a word, a wipe or a punch-in the preview shows what the export makes
 * of it (which does them all to its stack of planes), and with none of them it
 * is drawn as it always was.
 */

afterEach(() => vi.unstubAllGlobals())

const photo: MediaAsset = { id: 'photo', path: 'photo.png', name: 'photo', kind: 'image', durationFrames: 90, width: 900, height: 1200, fps: null, hasVideo: true, hasAudio: false, size: 1 }
const parallax: Project['parallax'] = {
  photo: { width: 900, height: 1200, separated: true, spread: 1, subject: true, layers: [{ file: 'far', index: 0, depth: 0, coverage: 1 }, { file: 'near', index: 1, depth: 1, coverage: 0.4 }] }
}
const clip = (more: Partial<Clip> = {}, place: Partial<Clip['transform']> = {}): Clip => ({
  id: 'c',
  assetId: 'photo',
  trackId: 'v1',
  start: 0,
  duration: 90,
  inPoint: 0,
  volume: 1,
  transform: { x: 0, y: 0, scale: 0.5, rotation: 0, opacity: 1, ...place },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  motion: { kind: 'parallax', direction: 'in', amount: 0.2 },
  ...more
})
const WIPE = { id: 'sweep', label: 'Sweep', family: 'smooth' as const, tier: 1 as const, defaultFrames: 20, mask: 'pattern' }
const draw = (c: Clip, more: Partial<Parameters<typeof drawnFrame>[0]> = {}, others: Clip[] = []): ReturnType<typeof drawnFrame> =>
  drawnFrame({ clips: [c, ...others], assets: [photo], parallax, playhead: 10, transitions: [WIPE], ...more })

/** Where a 3:4 photo at half the size stands in the frame. */
const AT = [FRAME.x + 67.5, FRAME.y + 150, 135, 180]
const word = { ...clip({ id: 'w', matteOnly: true, text: { content: 'x' } as Clip['text'] }), motion: undefined }

describe('a depth photo in the preview', () => {
  it('goes plane by plane onto the frame when nothing but its move is on it', async () => {
    for (const raw of [false, true]) {
      const { all, picture } = await draw(clip({}, raw ? { rotation: 20, fit: 'cover' } : {}), { raw })
      if (!raw) expect(picture.map((d) => [d.what, d.at])).toEqual([['graded far', AT], ['graded near', AT]])
      // While its colour is being picked it stands as it always did: the pick reads the pixels off this canvas.
      else expect(picture.map((d) => [d.what, d.turn, d.cut])).toEqual(['far', 'near'].map((what) => [what, 0, [FRAME.x, FRAME.y, FRAME.width, FRAME.height]]))
      expect(all).toHaveLength(2)
    }
  })

  const cases: [string, Clip, (d: Awaited<ReturnType<typeof draw>>) => void][] = [
    ['turns', clip({}, { rotation: 20 }), ({ picture }) => expect(picture[0].turn).toBe(20)],
    ['stays in its window', clip({}, { fit: 'cover' }), ({ picture }) => expect(picture[0].cut).toEqual([FRAME.x + 67.5, FRAME.y + 120, 135, 240])],
    [
      'is cut by its mask',
      clip({ mask: { ...defaultMask('reveal'), shape: { ...defaultMask().shape, kind: 'rectangle', feather: 0, radius: 0.3 } } }),
      ({ all, picture }) => {
        const shape = all.find((d) => d.what === 'shape')!
        expect(all.some((d) => d.op === 'destination-in' && d.what === shape.on && d.on === picture[0].what)).toBe(true)
      }
    ],
    ['fills the word', clip({ matte: { clipId: 'w' } }), ({ all, picture }) => expect(all.some((d) => d.op === 'destination-in' && d.what === 'word' && d.on === picture[0].what)).toBe(true)],
    ['wipes on', clip({ transitionIn: { id: 'sweep', durationFrames: 20 } }), ({ all, picture }) => expect(all.some((d) => d.op === 'destination-in' && d.what === 'pattern' && d.on === picture[0].what)).toBe(true)],
    // By 15 % for its whole length, as the file has it, and from the middle of its own picture whatever the crop is.
    [
      'punches in',
      clip({ transitionIn: { id: 'zoom-in', durationFrames: 5 }, crop: { x: 300, y: 0, width: 600, height: 800 } }),
      ({ picture }) => expect(picture[0].from!.map((v) => Math.round(v * 10) / 10)).toEqual([8.8, 11.7, 117.4, 156.5])
    ]
  ]
  it.each(cases)('%s, as one picture', async (_name, c, check) => {
    const d = await draw(c, {}, [word])
    // One picture lands on the frame, and both planes, graded, are in it.
    expect(d.picture).toHaveLength(1)
    expect(d.picture[0].what).toMatch(/^scratch/)
    const planes = d.all.filter((p) => /^graded (far|near)$/.test(p.what))
    expect(planes.map((p) => p.what)).toEqual(['graded far', 'graded near'])
    expect(new Set(planes.map((p) => p.on)).size).toBe(1)
    check(d)
  })

  it('is drawn once in the frame’s own pixels, so a turned one is as sharp as an upright one', async () => {
    const { all } = await draw(clip({}, { rotation: 20 }), { dpr: 2 })
    expect(all.filter((d) => d.what.startsWith('graded')).map((d) => d.at)).toEqual([[0, 0, 270, 360], [0, 0, 270, 360]])
  })

  it('has its plain planes under a mask that grades only inside', async () => {
    const { all } = await draw(clip({ mask: defaultMask('grade') }))
    expect(all.filter((d) => /far|near/.test(d.what)).map((d) => d.what).sort()).toEqual(['far', 'graded far', 'graded near', 'near'])
  })

  it('needs no flat photo, one that is gone or one not read yet: its planes are the photo', async () => {
    for (const more of [{ assets: [{ ...photo, offline: true }] }, { unread: ['photo.png'] }]) {
      const { picture } = await draw(clip({}, { rotation: 20 }), more)
      expect(picture.map((d) => d.what)).toEqual([expect.stringMatching(/^scratch/)])
    }
    expect((await draw(clip({ motion: undefined }), { unread: ['photo.png'] })).all).toEqual([])
  })
})
