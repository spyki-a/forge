import { describe, it, expect } from 'vitest'
import { posix, win32 } from 'node:path'
import {
  RESOLUTIONS,
  exportCanvas,
  exportRange,
  formatRemaining,
  isResolution,
  timeRemainingMs,
  exportFileName,
  barsNotice
} from '@shared/render/exportShape'
import { ASPECTS, aspectOf } from '@shared/render/aspect'

describe('export resolution', () => {
  it('is a multiplier on the aspect, giving the canvases FIX.md B2 asks for', () => {
    expect(exportCanvas('16:9', '4k')).toEqual({ width: 3840, height: 2160 })
    expect(exportCanvas('9:16', '4k')).toEqual({ width: 2160, height: 3840 })
    expect(exportCanvas('1:1', '4k')).toEqual({ width: 2160, height: 2160 })
    expect(exportCanvas('16:9', '720p')).toEqual({ width: 1280, height: 720 })
    expect(exportCanvas('9:16', '720p')).toEqual({ width: 720, height: 1280 })
    expect(exportCanvas('16:9', '1080p')).toEqual({ width: 1920, height: 1080 })
  })

  it('keeps the shape: every size of an aspect still reads as that aspect', () => {
    // Why sizes are not new ASPECTS entries: aspectOf matches on the ratio.
    for (const key of Object.keys(ASPECTS) as (keyof typeof ASPECTS)[]) {
      for (const r of RESOLUTIONS) {
        expect(aspectOf(exportCanvas(key, r.id)), `${key} ${r.id}`).toBe(key)
      }
    }
  })

  it('is always even, which 4:2:0 chroma requires', () => {
    for (const key of Object.keys(ASPECTS) as (keyof typeof ASPECTS)[]) {
      for (const r of RESOLUTIONS) {
        const { width, height } = exportCanvas(key, r.id)
        expect(width % 2, `${key} ${r.id}`).toBe(0)
        expect(height % 2, `${key} ${r.id}`).toBe(0)
      }
    }
  })

  it('knows its own ids and nothing else', () => {
    expect(isResolution('4k')).toBe(true)
    expect(isResolution('8k')).toBe(false)
    expect(isResolution(undefined)).toBe(false)
  })
})

describe('export range', () => {
  it('is the whole edit when nothing is marked, or the marks cover it all', () => {
    expect(exportRange(null, null, 300)).toBeNull()
    expect(exportRange(0, 300, 300)).toBeNull()
    expect(exportRange(0, 900, 300)).toBeNull()
  })

  it('takes the marks as [in, out), and either alone runs to the edge', () => {
    expect(exportRange(30, 90, 300)).toEqual({ start: 30, end: 90 })
    expect(exportRange(30, null, 300)).toEqual({ start: 30, end: 300 })
    expect(exportRange(null, 90, 300)).toEqual({ start: 0, end: 90 })
  })

  it('clamps an out point left past the end, and rounds to whole frames', () => {
    expect(exportRange(30, 500, 300)).toEqual({ start: 30, end: 300 })
    expect(exportRange(29.6, 90.4, 300)).toEqual({ start: 30, end: 90 })
  })

  it('calls an empty range empty, rather than quietly exporting everything', () => {
    expect(exportRange(300, null, 300)).toBe('empty')
    expect(exportRange(120, 120.2, 300)).toBe('empty')
  })
})

describe('the exported file’s name (Round 2, items 6 and 14)', () => {
  /** A suggested name is a NAME: both platforms' basename give it back whole, so no separator is left in it. */
  const named = (name: string): string => {
    expect(posix.basename(name), name).toBe(name)
    expect(win32.basename(name), name).toBe(name)
    return name
  }
  /** Windows' rules for a name, checked on the part before the ending. */
  const windowsSafe = (name: string, ending: string): void => {
    const base = named(name).slice(0, name.length - ending.length)
    expect(base, name).not.toMatch(/[<>:"|?*\\/\u0000-\u001f]/)
    expect(base, name).not.toMatch(/^(con|prn|aux|nul|com[0-9]|lpt[0-9]) *(\..*)?$/i)
    expect(base, name).not.toMatch(/[. ]$/)
    expect(base, name).not.toMatch(/^[. ]/)
    expect(base.length, name).toBeGreaterThan(0)
  }

  it('is the name, the ending once, -range when marked, then the container', () => {
    expect(exportFileName('Wedding', '-9x16', false, 'mp4')).toBe('Wedding-9x16.mp4')
    expect(exportFileName('Wedding', '-9x16', true, 'mp4')).toBe('Wedding-9x16-range.mp4')
    expect(exportFileName('Wedding', '-16x9-1080p', false, 'mov')).toBe('Wedding-16x9-1080p.mov')
    // A setting saved with no suffix ends at the name.
    expect(exportFileName('Wedding', '', false, 'mp4')).toBe('Wedding.mp4')
    expect([...exportFileName('Reel', '-9x16', false, 'mp4').matchAll(/-9x16/g)]).toHaveLength(1)
  })

  it('holds a project’s title to the Windows filename rules (reader 0’s worked examples)', () => {
    const cases: [string, string][] = [
      ['Bride 5:30pm', 'Bride 530pm-9x16.mp4'],
      ['Bride 5/30', 'Bride 5-30-9x16.mp4'],
      ['a\\b', 'a-b-9x16.mp4'],
      ['x"y|z?*<>', 'xyz-9x16.mp4'],
      ['CON', '_CON-9x16.mp4'],
      ['con.final', '_con.final-9x16.mp4'],
      ['NUL ', '_NUL-9x16.mp4'],
      ['...', 'Untitled-9x16.mp4'],
      [' Wedding. ', 'Wedding-9x16.mp4'],
      ['', 'Untitled-9x16.mp4']
    ]
    for (const [title, want] of cases) {
      const name = exportFileName(title, '-9x16', false, 'mp4')
      expect(name, JSON.stringify(title)).toBe(want)
      windowsSafe(name, '-9x16.mp4')
    }
  })

  it('shortens a long title, and still ends in the ending and the container', () => {
    const name = exportFileName(`${'Sunset on the beach '.repeat(10)}`, '-9x16', true, 'mp4')
    windowsSafe(name, '-9x16-range.mp4')
    expect(name.endsWith('-9x16-range.mp4')).toBe(true)
    expect(name.length).toBeLessThanOrEqual(80 + '-9x16-range.mp4'.length)
  })
})

describe('the bars note after the dialog (Round 2, item 12)', () => {
  const tracks = [
    { id: 'v1', kind: 'video', hidden: false },
    { id: 'v2', kind: 'video', hidden: true },
    { id: 'a1', kind: 'audio', hidden: false }
  ]
  const asset = (id: string, kind: 'video' | 'image' | 'audio', width: number | null, height: number | null) => ({ id, kind, width, height })
  const clip = (assetId: string, over: Record<string, unknown> = {}) => ({ id: `c-${assetId}`, assetId, trackId: 'v1', transform: {}, ...over })
  const edit = (clips: unknown[], assets: unknown[]) => ({ clips, assets, tracks }) as never

  const wide = asset('wide', 'video', 1920, 1080)

  it('names both shapes and the switch over the preview, when landscape footage goes into a 9:16 frame', () => {
    const note = barsNotice(edit([clip('wide')], [wide]), '16:9', '9:16')
    expect(note).toBe('This edit is 16:9, so clips that do not fill a 9:16 frame get bars. To fill it, pick 9:16 above the preview first.')
    // Plain words: at most two sentences, at most 147 characters, no em dash.
    expect(note!.length).toBeLessThanOrEqual(147)
    expect(note).not.toMatch(/—|Forge/)
    // A photo too.
    expect(barsNotice(edit([clip('p')], [asset('p', 'image', 4000, 3000)]), '16:9', '1:1')).toContain('1:1 frame')
  })

  it('says nothing when the shapes agree, or when nothing would get bars', () => {
    expect(barsNotice(edit([clip('wide')], [wide]), '16:9', '16:9')).toBeNull()
    // The plain Export, at the edit's own shape: a phone video in a 16:9 edit has its bars in the preview already, so nothing is said.
    expect(barsNotice(edit([clip('tall')], [asset('tall', 'video', 1080, 1920)]), '16:9', '16:9')).toBeNull()
    // Set to fill the frame.
    expect(barsNotice(edit([clip('wide', { transform: { fit: 'cover' } })], [wide]), '16:9', '9:16')).toBeNull()
    // A card the export redraws at its own shape.
    expect(barsNotice(edit([clip('wide', { text: { content: 'Hi' } })], [wide]), '16:9', '9:16')).toBeNull()
    // A phone video already the frame's shape.
    expect(barsNotice(edit([clip('tall')], [asset('tall', 'video', 1080, 1920)]), '16:9', '9:16')).toBeNull()
    // Cropped to the frame's shape.
    expect(barsNotice(edit([clip('wide', { crop: { x: 656, y: 0, width: 608, height: 1080 } })], [wide]), '16:9', '9:16')).toBeNull()
    // On a hidden track, or audio only.
    expect(barsNotice(edit([clip('wide', { trackId: 'v2' })], [wide]), '16:9', '9:16')).toBeNull()
    expect(barsNotice(edit([clip('s', { trackId: 'a1' })], [asset('s', 'audio', null, null)]), '16:9', '9:16')).toBeNull()
    expect(barsNotice(edit([], []), '16:9', '9:16')).toBeNull()
  })
})

describe('time remaining', () => {
  it('extrapolates from the rate so far', () => {
    // A quarter done in 30 s: three quarters to go at the same rate is 90 s.
    expect(timeRemainingMs(0.25, 0, 30_000)).toBeCloseTo(90_000, 6)
    expect(timeRemainingMs(0.5, 1_000, 61_000)).toBeCloseTo(60_000, 6)
  })

  it('says nothing until the estimate means something', () => {
    expect(timeRemainingMs(0.25, null, 30_000)).toBeNull()
    // The first seconds are spent opening files and building the graph.
    expect(timeRemainingMs(0.25, 0, 2_000)).toBeNull()
    expect(timeRemainingMs(0.01, 0, 30_000)).toBeNull()
    expect(timeRemainingMs(1, 0, 30_000)).toBeNull()
    expect(timeRemainingMs(Number.NaN, 0, 30_000)).toBeNull()
  })

  it('reads the way someone waiting reads it', () => {
    expect(formatRemaining(38_000)).toBe('40 s left')
    expect(formatRemaining(1_000)).toBe('5 s left')
    expect(formatRemaining(4 * 60_000 + 10_000)).toBe('about 4 min left')
    expect(formatRemaining(95 * 60_000)).toBe('about 1 h 35 min left')
  })
})
