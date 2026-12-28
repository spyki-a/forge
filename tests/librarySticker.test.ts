import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MediaAsset } from '@shared/timeline'
import { KIND_DIRS, RASTER_FOLDER } from '@shared/assets/catalog'
import { isLibrarySticker } from '@shared/assets/librarySticker'

/*
 * Which pool item is a sticker or a prop from the Library (fine-tuning Round
 * 10, 10.1 and 10.11): what a change of shape leaves whole, and what lands
 * small from Upload. `library` alone is not enough (a title's picture, a
 * colour card's and a sound carry it too), so the folder nearest the file is
 * asked, on a Mac's path and on a Windows one alike.
 */

const asks = (path: string, over: Partial<MediaAsset> = {}): boolean =>
  isLibrarySticker({ library: true, kind: 'image', path, ...over })

const MAC = '/Users/me/Library/Application Support/3dit'
const WIN = 'C:\\Users\\me\\AppData\\Roaming\\3dit'

describe('isLibrarySticker', () => {
  it('an emoji’s picture, a sticker and a prop are, on both systems', () => {
    for (const path of [
      `${MAC}/raster/0123456789abcdef.png`,
      `${WIN}\\raster\\0123456789abcdef.png`,
      `${MAC}/assets/library/props_3d/fire_3d.png`,
      `${WIN}\\assets\\library\\props_3d\\fire_3d.png`,
      // Deeper than its kind's folder, and a folder written in capitals.
      `${MAC}/assets/library/props_3d/food/burger_3d.png`,
      `${WIN}\\assets\\library\\Props_3D\\food\\burger_3d.png`,
      '/repo/assets/stickers/color/heart.png',
      'stickers/party.png'
    ]) expect(asks(path), path).toBe(true)
  })

  it('one of the app’s own props is, in the app’s folder on both systems and in a checkout', () => {
    for (const path of [
      '/Applications/3dit.app/Contents/Resources/assets/app_props/fire.png',
      'C:\\Users\\me\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_props\\fire.png',
      '/repo/assets/app_props/fire.png'
    ]) {
      expect(asks(path), path).toBe(true)
      expect(asks(path, { library: undefined }), `${path}, the person's own`).toBe(false)
    }
  })

  it('a video sticker is, with a cut-out or without one', () => {
    expect(asks('/anywhere/clip.mp4', { kind: 'video', matte: '/anywhere/clip.matte.mp4' })).toBe(true)
    expect(asks(`${MAC}/assets/memes/stickers/clip.mp4`, { kind: 'video' })).toBe(true)
  })

  it('a print is a person’s own picture: not one of a video either, which has a matte too', () => {
    const cutout = { of: 'talk', cut: 'subject' as const, box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots' as const, dot: 0.01, ink: '#000000', paper: '#ffffff' } }
    expect(asks(`${MAC}/prints/0123456789abcdef-1274.mp4`, { kind: 'video', matte: `${MAC}/prints/0123456789abcdef-1274.matte.mp4`, cutout })).toBe(false)
    expect(asks('/Users/stickers/prints/0123456789abcdef-1274.png', { cutout })).toBe(false)
    expect(asks(`${MAC}/assets/other/clip.mp4`, { kind: 'video' })).toBe(false)
  })

  it('a title’s or a colour card’s picture is not, whatever the person’s account is called', () => {
    for (const path of [
      `${MAC}/titles/clip-1.png`,
      `${WIN}\\titles\\clip-1.png`,
      '/Users/stickers/Library/Application Support/3dit/titles/clip-1.png',
      'C:\\Users\\color\\AppData\\Roaming\\3dit\\titles\\clip-1.png'
    ]) expect(asks(path), path).toBe(false)
  })

  it('a sound, a transition and a font are not', () => {
    expect(asks(`${MAC}/assets/library/sfx/pop.wav`, { kind: 'audio' })).toBe(false)
    // A sound kept in a sticker's folder is still a sound.
    expect(asks('/lib/stickers/pop.wav', { kind: 'audio' })).toBe(false)
    expect(asks('/lib/transitions/wipe.jpg')).toBe(false)
    expect(asks('/lib/fonts/sample.png')).toBe(false)
  })

  it('a person’s own file is not, in a folder that happens to be called stickers', () => {
    expect(asks('/Users/me/stickers/heart.png', { library: undefined })).toBe(false)
    expect(asks('/Users/me/stickers/clip.mp4', { library: undefined, kind: 'video', matte: '/x.mp4' })).toBe(false)
  })

  it('the file’s own name and a path with no known folder say nothing', () => {
    for (const path of ['/lib/other/stickers', '/lib/other/raster.png', 'heart.png', '', 'blob:http://127.0.0.1/0123']) expect(asks(path), path).toBe(false)
  })
})

describe('the folder names have one home', () => {
  const source = (file: string): string => readFileSync(join(__dirname, '..', 'src/main/assets', file), 'utf8')

  it('main’s scan and its rasters read them from the shared catalogue', () => {
    expect(source('scan.ts')).toMatch(/import \{[^}]*\bKIND_DIRS\b[^}]*\} from '@shared\/assets\/catalog'/)
    expect(source('scan.ts')).not.toMatch(/(const|let) KIND_DIRS\b/)
    expect(source('place.ts')).toMatch(/import \{[^}]*\bRASTER_FOLDER\b[^}]*\} from '@shared\/assets\/catalog'/)
    expect(source('place.ts')).toContain("join(app.getPath('userData'), RASTER_FOLDER)")
    // The folder every project saved so far has its emoji in.
    expect(RASTER_FOLDER).toBe('raster')
    expect(Object.values(KIND_DIRS).flat()).not.toContain(RASTER_FOLDER)
  })
})
