import { describe, expect, it } from 'vitest'
import type { Cutout } from '@shared/cutout'
import { FIRST_LOOK, canPrint, missingFiles, nextLook, printedFrom, shownSize, standIns, withPhoto, withPrint } from '@shared/edit/print'
import { isPhoto } from '@shared/edit/photos'
import { offlineAssets } from '@shared/project/relink'
import { DEFAULT_COLOR, PROP_SOUND_RULE, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * A photo on the timeline as printed dots, and back (shared/edit/print.ts):
 * what changes in the project and what does not. The print itself is
 * tests/integration/dotsRender.int.test.ts; the press, tests/renderer/printPanel.test.tsx.
 */

const photo: MediaAsset = {
  id: 'photo', path: '/x/Bride.jpg', source: '/y/Bride.heic', name: 'Bride.jpg', kind: 'image', durationFrames: 150, width: 3000, height: 4000, fps: null, hasVideo: true, hasAudio: false, size: 2_000_000,
  credit: { source: 'link', title: 'Bride', author: 'Ana', pageUrl: 'https://x.test', line: 'By Ana', attributionRequired: true, fetchedAt: '2026-12-26' } as MediaAsset['credit']
}
const clip = (more: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'photo', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR, ...more
})
const project = (clips: Clip[] = [clip()], assets: MediaAsset[] = [photo]): Project => ({ ...emptyProject('print'), settings: { width: 1080, height: 1920, fps: 30, sampleRate: 48000 }, assets, clips })
const FILE = { path: '/x/prints/0123456789abcdef-1274.png', width: 1080, height: 1440, size: 210_000 }
const cutout = (more: Partial<Cutout> = {}): Cutout => ({ of: 'photo', cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: FIRST_LOOK, ...more })
const showing = (p: Project, id = 'c'): MediaAsset => p.assets.find((a) => a.id === p.clips.find((c) => c.id === id)!.assetId)!

describe('a clip on its print', () => {
  it('shows a picture of the app’s own that knows its photo, and everything of the clip’s own stays', () => {
    const before = clip({ transform: { x: 0.2, y: -0.1, scale: 0.6, rotation: 4, opacity: 0.9 }, shadow: { kind: 'shadow', color: '#000000', opacity: 0.4, blur: 0.02, y: 0.01 } })
    const after = withPrint(project([before]), 'c', 'photo', FILE, cutout())
    const print = showing(after)
    expect(print).toMatchObject({ ...FILE, name: 'Bride.jpg (printed dots)', kind: 'image', library: true, cutout: cutout(), credit: photo.credit })
    // Where the photo was found is the photo's: opened elsewhere, it would put the photo in the print's place.
    expect('source' in print).toBe(false)
    expect(isPhoto(print)).toBe(false)
    expect(after.clips[0]).toEqual({ ...before, assetId: print.id })
    expect(after.assets).toContain(photo)
  })

  it('keeps the same part of the picture in the frame, whatever size the print has', () => {
    const cropped = clip({ crop: { x: 600, y: 400, width: 1500, height: 2000 } })
    const after = withPrint(project([cropped]), 'c', 'photo', FILE, cutout())
    expect(after.clips[0].crop).toEqual({ x: 216, y: 144, width: 540, height: 720 })
    expect(withPhoto(after, 'c').clips[0].crop).toEqual(cropped.crop)
  })

  it('leaves the project with its next print or with the photo, but never one another clip shows, and never the photo', () => {
    const one = withPrint(project([clip(), clip({ id: 'd' })]), 'c', 'photo', FILE, cutout())
    const first = showing(one).id
    const both = { ...one, clips: one.clips.map((c) => ({ ...c, assetId: first })) }
    const two = withPrint(both, 'c', first, { ...FILE, path: '/x/prints/1.png' }, cutout())
    expect(two.assets.map((a) => a.id)).toEqual(['photo', first, showing(two).id])
    const three = withPrint(two, 'd', first, FILE, cutout())
    expect(three.assets.some((a) => a.id === first)).toBe(false)
    const back = withPhoto(withPhoto(three, 'c'), 'd')
    expect(back.assets).toEqual([photo])
    expect(back.clips.map((c) => c.assetId)).toEqual(['photo', 'photo'])
  })

  it('keeps the name and the folder its last print had', () => {
    const p = withPrint(project(), 'c', 'photo', FILE, cutout())
    const print = { ...showing(p), name: 'Poster 1', folder: 'Posters' }
    const next = withPrint({ ...p, assets: [photo, print] }, 'c', print.id, FILE, cutout())
    expect(showing(next)).toMatchObject({ name: 'Poster 1', folder: 'Posters' })
  })

  it('changes nothing once the clip shows something else, is gone, or its photo is', () => {
    const p = project([clip()], [photo, { ...photo, id: 'another' }])
    expect(withPrint(p, 'c', 'another', FILE, cutout())).toBe(p)
    expect(withPrint(p, 'gone', 'photo', FILE, cutout())).toBe(p)
    expect(withPrint(p, 'c', 'photo', FILE, cutout({ of: 'gone' }))).toBe(p)
    expect(withPhoto(p, 'c')).toBe(p)
    const orphan = withPrint(p, 'c', 'photo', FILE, cutout())
    const alone = { ...orphan, assets: orphan.assets.filter((a) => a.cutout) }
    expect(withPhoto(alone, 'c')).toBe(alone)
    expect(printedFrom(alone, showing(alone))).toBeNull()
  })
})

describe('how large it is printed', () => {
  const at = (more: Partial<Clip>, asset = photo): { shown: number; side: number } => shownSize(project([clip(more)], [asset]), clip(more), asset)
  it('is as wide as it stands on the canvas, whole or cropped, and dots go by the canvas’s shorter side', () => {
    // 3:4 in a 9:16 frame: the width meets first.
    expect(at({})).toEqual({ shown: 1080, side: 1080 })
    expect(at({ transform: { ...clip().transform, scale: 0.5 } }).shown).toBeCloseTo(540)
    // The crop's 2250 of 3000 px fill 1080: the whole picture would be 1440 wide.
    expect(at({ crop: { x: 100, y: 0, width: 2250, height: 4000 } }).shown).toBeCloseTo(1440)
    expect(at({ transform: { ...clip().transform, fit: 'cover' } }).shown).toBeCloseTo(1440)
    const wide = { ...project(), settings: { width: 1920, height: 1080, fps: 30, sampleRate: 48000 } }
    expect(shownSize(wide, clip(), photo)).toEqual({ shown: 810, side: 1080 })
  })
})

describe('where it is offered, and with what look', () => {
  it('on a photo, a prop and a print, never on what the app draws, takes apart or cannot open', () => {
    expect(canPrint(clip(), photo)).toBe(true)
    expect(canPrint(clip(), { ...photo, library: true })).toBe(true)
    for (const more of [{ solid: { color: '#fff' } }, { text: {} }, { title: {} }, { carousel: {} }, { graphic: {} }, { adjustment: true }, { planes: 'front' }, { matteOnly: true }]) {
      expect(canPrint(clip(more as unknown as Partial<Clip>), photo), JSON.stringify(more)).toBe(false)
    }
    for (const more of [{ kind: 'video' }, { kind: 'audio' }, { size: 0 }, { width: null }] as Partial<MediaAsset>[]) expect(canPrint(clip(), { ...photo, ...more }), JSON.stringify(more)).toBe(false)
    expect(canPrint(clip(), null)).toBe(false)
  })

  it('a second photo takes the look of the newest print, without a poster’s own ground', () => {
    expect(nextLook(project())).toEqual(FIRST_LOOK)
    const older = { ...photo, id: 'a', cutout: cutout() }
    const look = { kind: 'dots', dot: 0.015, ink: '#0000ff', paper: '#ffffff' } as const
    expect(nextLook(project([], [photo, older, { ...photo, id: 'b', cutout: cutout({ look: { ...look, ground: '#ff0000' } }) }]))).toEqual(look)
  })
})

describe('what Upload says is missing', () => {
  const away = (a: MediaAsset): MediaAsset => ({ ...a, offline: true })
  const print: MediaAsset = { ...photo, ...FILE, id: 'print', name: 'Bride (printed dots)', source: undefined, library: true, cutout: cutout() }
  const prop: MediaAsset = { ...photo, id: 'prop', path: '/app/app_props/camera.png', source: undefined, name: 'camera', library: true }
  const ofProp: MediaAsset = { ...print, id: 'of-prop', cutout: cutout({ of: 'prop', cut: 'clear' }) }
  const sound: MediaAsset = { ...prop, id: 'sound', path: '/app/app_sounds/shutter.wav', kind: 'audio', hasVideo: false, hasAudio: true, broughtBy: PROP_SOUND_RULE }
  const poster: Clip['poster'] = { line: 'a', part: 'picture', design: 'x', of: 'y' }
  const shutter = (more: Partial<Clip> = {}): Clip => clip({ id: 's', assetId: 'sound', trackId: 'a1', forGraphic: 'c', generatedBy: { rule: PROP_SOUND_RULE, reason: '' }, ...more })
  /** What is there, what it shows, and the files that are to be found. */
  const CASES: [string, MediaAsset[], Clip[], string[]][] = [
    ['nothing', [photo, print], [clip({ assetId: 'print' })], []],
    ['a photo on no clip', [away(photo)], [], ['photo']],
    ['a photo and its print', [away(photo), away(print)], [clip({ assetId: 'print' })], ['photo']],
    ['a print alone, which is made again', [photo, away(print)], [clip({ assetId: 'print' })], []],
    ['a print whose photo has left the project', [away(print)], [clip({ assetId: 'print' })], ['print']],
    ['a poster’s photo and print', [away(photo), away(print)], [clip({ assetId: 'print', poster })], ['photo']],
    ['a poster’s print alone', [photo, away(print)], [clip({ assetId: 'print', poster })], []],
    ['a poster’s prop, which this copy of the app does not have, and its print', [away(prop), away(ofProp)], [clip({ assetId: 'of-prop', poster })], ['prop']],
    ['a poster’s prop with Photo pressed', [away(prop)], [clip({ assetId: 'prop', poster })], ['prop']],
    ['a prop’s sound, which the film is whole without', [prop, away(sound)], [clip({ assetId: 'prop' }), shutter()], []],
    ['that sound copied alone', [prop, away(sound)], [clip({ assetId: 'prop' }), shutter({ forGraphic: undefined })], ['sound']]
  ]

  it.each(CASES)('%s', (_what, assets, clips, missing) => {
    const p = project(clips, assets)
    expect(missingFiles(p).map((a) => a.id)).toEqual(missing)
    // Whatever Export refuses over has its way out in Upload: to be found, made from what is to be found, or made again.
    const again = new Set(standIns(p).map((c) => c.assetId))
    for (const a of offlineAssets(p)) expect(missing.includes(a.id) || missing.includes(a.cutout?.of ?? '') || again.has(a.id), a.id).toBe(true)
  })
})
