import { describe, expect, it } from 'vitest'
import { posix, win32 } from 'node:path'
import { buildSlots, isLeftOut, poolOf } from '@shared/director/menu'
import { isPhoto } from '@shared/edit/photos'
import { emptyProject, type MediaAsset, type Project } from '@shared/timeline'
import { markLibraryAssets } from '../src/main/assets/libraryMark'

/*
 * What the Director casts from (docs/BETA.md R2 items 2 and 3): the person's
 * own pictures and clips, never what the app brought (`library`: a Library
 * sticker or prop, an adjustment layer, a colour card, a title — each a PNG
 * main placed and measured, so its size is real), and never one the person
 * left out (`leaveOut`), which stays in the pool's list so its switch can put
 * it back. And an older project's Library items, marked on open by where
 * they sit (main/assets/libraryMark.ts).
 */

const fps = 30

function asset(over: Partial<MediaAsset> & { id: string }): MediaAsset {
  return {
    path: `/p/${over.id}.jpg`,
    name: `${over.id}.jpg`,
    kind: 'image',
    durationFrames: fps * 5,
    width: 1600,
    height: 1067,
    fps: null,
    hasVideo: true,
    hasAudio: false,
    size: 12_345,
    ...over
  }
}

const withAssets = (assets: MediaAsset[]): Project => ({ ...emptyProject(), assets })

describe('the Library is never cast (R2 item 2)', () => {
  // The reader's case: two photos, a dropped sticker, a colour card, an adjustment layer and a title, all with real sizes.
  const project = withAssets([
    asset({ id: 'mine1' }),
    asset({ id: 'sticker', name: 'heart', path: '/lib/stickers/heart.png', library: true }),
    asset({ id: 'colour', name: 'Colour', path: '/ud/titles/solid-1.png', library: true }),
    asset({ id: 'adjust', name: 'Adjustment', path: '/ud/titles/adjust-1.png', size: 90, library: true }),
    asset({ id: 'mine2', kind: 'video', durationFrames: 90, fps }),
    asset({ id: 'title', name: 'Lower third', path: '/ud/titles/clip-1.png', library: true })
  ])

  it('buildSlots takes the person’s own two and none of the four the app brought', () => {
    const cast = buildSlots(project).map((s) => s.assetId)
    expect(cast).toEqual(['mine1', 'mine2'])
    for (const id of ['sticker', 'colour', 'adjust', 'title']) expect(cast, id).not.toContain(id)
  })

  it('the pool list leaves them out too: they are no picture of the person’s to switch', () => {
    const pool = poolOf(project).map((a) => a.id)
    expect(pool).toContain('mine1')
    expect(pool).toContain('mine2')
    for (const id of ['sticker', 'colour', 'adjust', 'title']) expect(pool, id).not.toContain(id)
  })

  it('isPhoto (the reel, One photo, the ring, Film strip, Grid split and their counts) takes no Library still', () => {
    expect(isPhoto(asset({ id: 'mine' }))).toBe(true)
    expect(isPhoto(asset({ id: 'sticker', library: true }))).toBe(false)
    // Still not a drawn card's, nor sound's.
    expect(isPhoto(asset({ id: 'card', size: 0 }))).toBe(false)
  })
})

describe('leave out (R2 item 3)', () => {
  const project = withAssets([asset({ id: 'a' }), asset({ id: 'b', leaveOut: true }), asset({ id: 'c' })])

  it('buildSlots casts the rest, numbered in order with no gap', () => {
    const slots = buildSlots(project)
    expect(slots.map((s) => s.assetId)).toEqual(['a', 'c'])
    expect(slots.map((s) => s.id)).toEqual(['slot_01', 'slot_02'])
  })

  it('the pool still lists the item left out, so its switch can put it back', () => {
    expect(poolOf(project).map((a) => a.id)).toEqual(['a', 'b', 'c'])
    expect(isLeftOut(project.assets[1])).toBe(true)
    expect(isLeftOut(project.assets[0])).toBe(false)
  })

  it('only `true` leaves out: an older file without the field, or a stray value, is in', () => {
    const stray = { ...asset({ id: 'x' }), leaveOut: 'yes' } as unknown as MediaAsset
    expect(buildSlots(withAssets([asset({ id: 'old' }), stray])).map((s) => s.assetId)).toEqual(['old', 'x'])
  })

  it('a note on an item left out is not sent, and comes back with it', () => {
    const notes = { b: 'the bottle, close' }
    expect(buildSlots(project, notes).some((s) => s.note === 'the bottle, close')).toBe(false)
    const back = withAssets(project.assets.map(({ leaveOut: _l, ...a }) => a))
    expect(buildSlots(back, notes).find((s) => s.assetId === 'b')?.note).toBe('the bottle, close')
  })
})

describe('an older project’s Library items, marked on open (main/assets/libraryMark.ts)', () => {
  const roots = ['/app/assets', '/ud/raster', '/ud/titles']

  it('marks what sits under the app’s folders, or carries a matte, and nothing of the person’s', () => {
    const marked = markLibraryAssets(
      [
        asset({ id: 'sticker', path: '/app/assets/stickers/heart.png' }),
        asset({ id: 'raster', path: '/ud/raster/0123abcd.png' }),
        asset({ id: 'solid', path: '/ud/titles/solid-x.png' }),
        asset({ id: 'clipSticker', path: '/elsewhere/13-tomorrow.mp4', kind: 'video', matte: '/elsewhere/13-matte.mp4' }),
        asset({ id: 'mine', path: '/Users/someone/Pictures/Bride 5:30pm.jpg' }),
        // A sibling folder whose name merely starts with a root's: not under it.
        asset({ id: 'sibling', path: '/ud/titles-old/mine.png' })
      ],
      roots,
      posix
    )
    const byId = Object.fromEntries(marked.map((a) => [a.id, a.library === true]))
    expect(byId).toMatchObject({ sticker: true, raster: true, solid: true, clipSticker: true, mine: false, sibling: false })
  })

  it('reads a Windows project, ignoring case as Windows does', () => {
    const marked = markLibraryAssets(
      [
        asset({ id: 'sticker', path: 'C:\\Users\\someone\\AppData\\Roaming\\forge\\Raster\\a.png' }),
        asset({ id: 'mine', path: 'D:\\Weddings\\Bride.jpg' })
      ],
      ['C:\\Users\\someone\\AppData\\Roaming\\forge\\raster'],
      win32
    )
    expect(marked.find((a) => a.id === 'sticker')?.library).toBe(true)
    expect(marked.find((a) => a.id === 'mine')?.library).toBeUndefined()
  })

  it('leaves an asset already marked, and every other field, as it was', () => {
    const before = asset({ id: 'x', path: '/ud/raster/x.png', folder: 'Day one', leaveOut: true })
    const [after] = markLibraryAssets([before], roots, posix)
    expect(after).toEqual({ ...before, library: true })
  })
})
