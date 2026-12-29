import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { clipEnd, type Clip, type MediaAsset } from '@shared/timeline'
import { LIVE_DRAWN_FIELDS } from '@shared/edit/recipes'
import {
  PLAYERS_AHEAD_MAX,
  PLAYERS_AHEAD_SECONDS,
  PLAYERS_KEPT_AUDIO,
  PLAYERS_KEPT_VIDEO,
  filmsSeen,
  heldPlayers,
  playerStale,
  playerWeight,
  playersAhead
} from '@shared/render/players'

/*
 * Which clips keep a media player in the preview (fine-tuning Round 9, item 1).
 *
 * The rule is frame arithmetic, so it is held here whole. That a released
 * element frees its memory, and how long a clip takes to come back, only a
 * page can say.
 */

const FPS = 30
/** The step Preview.tsx asks at: half a second. */
const STEP = 15
const near = (frame: number): number => Math.floor(frame / STEP) * STEP

const clip = (id: string, start: number, duration = 45, more: Partial<Clip> = {}): Clip => ({
  id, assetId: 'same-file', trackId: 'v1', start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...more
})
/** `count` clips end to end, `lanes` deep, every one cut from the same file. */
const edit = (count: number, lanes = 1, duration = 45): Clip[] =>
  Array.from({ length: count }, (_, i) =>
    clip(`c${i}`, Math.floor(i / lanes) * duration, duration, { trackId: `v${(i % lanes) + 1}` })
  )
const lastFrame = (clips: Clip[]): number => Math.max(...clips.map(clipEnd))
const covers = (c: Clip, frame: number): boolean => frame >= c.start && frame < clipEnd(c)

describe('a short edit is exactly as it was', () => {
  it.each([
    ['48 video clips', 48, PLAYERS_KEPT_VIDEO],
    ['24 sound clips', 24, PLAYERS_KEPT_AUDIO]
  ])('%s: every one is held at every frame, with and without a loop', (_name, count, kept) => {
    const clips = edit(count)
    for (let frame = 0; frame <= lastFrame(clips); frame++) {
      expect(heldPlayers(clips, frame, FPS, null, kept).size).toBe(count)
      expect(heldPlayers(clips, frame, FPS, 0, kept).size).toBe(count)
    }
  })
})

describe('a long edit', () => {
  const clips = edit(300, 3)

  it('holds what is on screen at every frame, though it is asked only every half second, forwards or back', () => {
    for (let frame = 0; frame < lastFrame(clips); frame++) {
      const held = heldPlayers(clips, near(frame), FPS, null, PLAYERS_KEPT_VIDEO)
      for (const c of clips) if (covers(c, frame)) expect(held.has(c.id), `${c.id} at ${frame}`).toBe(true)
    }
  })

  it('never holds more than the number kept while no more than that start inside the window', () => {
    for (let frame = 0; frame < lastFrame(clips); frame += STEP) {
      expect(heldPlayers(clips, frame, FPS, null, PLAYERS_KEPT_VIDEO).size).toBe(PLAYERS_KEPT_VIDEO)
      expect(heldPlayers(clips, frame, FPS, null, PLAYERS_KEPT_AUDIO).size).toBe(PLAYERS_KEPT_AUDIO)
    }
  })

  it('keeps the nearest, on both sides', () => {
    const held = heldPlayers(clips, 2250, FPS, null, PLAYERS_KEPT_VIDEO)
    const starts = clips.filter((c) => held.has(c.id)).map((c) => c.start)
    expect(Math.min(...starts)).toBeLessThan(2250)
    expect(Math.max(...starts)).toBeGreaterThan(2250)
    expect(Math.max(...starts.map((s) => Math.abs(s - 2250)))).toBeLessThan(10 * 45)
  })

  it('more clips on screen or inside the window than the number kept are all held', () => {
    const stacked = edit(60, 60)
    expect(heldPlayers(stacked, 10, FPS, null, PLAYERS_KEPT_AUDIO).size).toBe(60)
    // Sixty cuts in the next two seconds.
    const fast = Array.from({ length: 60 }, (_, i) => clip(`f${i}`, 100 + i, 1))
    expect(heldPlayers(fast, 95, FPS, null, PLAYERS_KEPT_AUDIO).size).toBe(60)
  })
})

describe('a big picture takes the places of several', () => {
  const size = (width: number | null, height: number | null): { width: number | null; height: number | null } => ({ width, height })

  it('4K those of four, whichever way up; 1920x1080, what is smaller and what has no size known one each', () => {
    expect([size(3840, 2160), size(2160, 3840)].map(playerWeight)).toEqual([4, 4])
    expect([size(1920, 1080), size(1080, 1920), size(640, 360), size(null, null), undefined].map(playerWeight)).toEqual([1, 1, 1, 1, 1])
    expect(playerWeight(size(2704, 1520))).toBeCloseTo(1.98, 2)
  })

  /** An edit played from its start as Preview.tsx plays it: asked each half second. The most players open at once, and in how many steps each clip was opened before its cut. */
  function played(clips: Clip[], weight?: (clip: Clip) => number): { most: number; ahead: number[] } {
    const open = new Map<string, number>()
    let most = 0
    const ahead: number[] = []
    for (let frame = 0; frame < lastFrame(clips); frame++) {
      if (frame % STEP === 0) {
        const held = heldPlayers(clips, frame, FPS, null, PLAYERS_KEPT_VIDEO, weight)
        for (const id of [...open.keys()]) if (!held.has(id)) open.delete(id)
        for (const c of playersAhead(clips, frame, FPS).slice(0, PLAYERS_AHEAD_MAX)) if (!open.has(c.id)) open.set(c.id, frame)
      }
      for (const c of clips) {
        if (!covers(c, frame)) continue
        if (!open.has(c.id)) open.set(c.id, frame)
        if (frame === c.start) ahead.push(c.start - open.get(c.id)!)
      }
      most = Math.max(most, open.size)
    }
    return { most, ahead }
  }

  it('so a reel of forty pieces of 4K has a dozen films open and no more, and each is opened as early as before', () => {
    for (const length of [45, 24]) {
      const reel = edit(40, 1, length)
      const four = played(reel, () => 4)
      expect(four.most, `${length} frames`).toBeLessThanOrEqual(12)
      expect(played(reel).most).toBe(40)
      expect(four.ahead).toEqual(played(reel).ahead)
      // But for those the film begins with, two seconds and more before its cut.
      expect(Math.min(...four.ahead.slice(5))).toBeGreaterThanOrEqual(2 * FPS)
    }
  })

  it('what is on screen and what comes next stays open, however big; and the nearest first, big and small', () => {
    const huge = edit(12)
    const held = heldPlayers(huge, 200, FPS, null, PLAYERS_KEPT_VIDEO, () => 1000)
    expect([...held].sort()).toEqual(['c4', 'c5', 'c6'])
    // c4 is under the playhead: 40 places for c0 to c9, and eight of the others are what is left.
    const mixed = heldPlayers(edit(60), 200, FPS, null, PLAYERS_KEPT_VIDEO, (c) => (Number(c.id.slice(1)) < 10 ? 4 : 1))
    expect([...mixed].map((id) => Number(id.slice(1))).sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i))
  })
})

describe('each clip answers for itself', () => {
  it('two cuts of one file under a transition, and one file on two tracks, are two players', () => {
    const a = clip('a', 0, 60)
    const b = clip('b', 45, 60, { transitionIn: { id: 'dissolve', durationFrames: 15 } })
    const above = clip('above', 30, 60, { trackId: 'v2' })
    const held = heldPlayers([a, b, above, ...edit(100).map((c) => ({ ...c, start: c.start + 9000 }))], 50, FPS, null, 0)
    expect([...held].sort()).toEqual(['a', 'above', 'b'])
  })

  it('the clip a held clip is shaped by is held wherever it stands; one shaping a far clip is not', () => {
    const shape = clip('shape', 90000)
    const shape2 = clip('shape2', 120000)
    const cut = clip('cut', 0, 45, { matte: { clipId: 'shape' } })
    const far = clip('far', 60000, 45, { matte: { clipId: 'shape2' } })
    const held = heldPlayers([cut, far, shape, shape2], 10, FPS, null, 0)
    expect([...held].sort()).toEqual(['cut', 'shape'])
    // The shape may be a clip of another list (a picture shaped by a video): its id is given all the same.
    expect(heldPlayers([cut], 10, FPS, null, 0).has('shape')).toBe(true)
  })

  it('a loop’s start is held from its far end: what covers it, what starts just after it, and the nearest', () => {
    const clips = edit(300)
    const end = lastFrame(clips) - 1
    const loopStart = 46 * 45 + 10
    const without = heldPlayers(clips, end, FPS, null, PLAYERS_KEPT_AUDIO)
    const withLoop = heldPlayers(clips, end, FPS, loopStart, PLAYERS_KEPT_AUDIO)
    expect(without.has('c46')).toBe(false)
    expect(['c46', 'c47', 'c48'].every((id) => withLoop.has(id))).toBe(true)
    expect(withLoop.has('c299')).toBe(true)
    // With none kept beyond what is needed, the window after the loop's start still counts.
    const needed = heldPlayers(clips, end, FPS, loopStart, 0)
    expect([...needed].sort()).toEqual(['c299', 'c46', 'c47', 'c48'])
  })
})

describe('what is opened early', () => {
  it('is what starts inside the window and not yet, nearest first', () => {
    const window = PLAYERS_AHEAD_SECONDS * FPS
    const clips = [clip('late', 100 + window + 1), clip('edge', 100 + window), clip('soon', 101), clip('now', 100), clip('past', 0)]
    expect(playersAhead(clips, 100, FPS).map((c) => c.id)).toEqual(['soon', 'edge'])
  })

  it('is always among what is held, so nothing opened early is released the same moment', () => {
    const clips = edit(300, 3)
    for (let frame = 0; frame < lastFrame(clips); frame += STEP) {
      const held = heldPlayers(clips, frame, FPS, null, 0)
      for (const c of playersAhead(clips, frame, FPS)) expect(held.has(c.id)).toBe(true)
    }
  })

  it('the window is far longer than the half-second step it is asked at, and few are opened in one go', () => {
    expect(PLAYERS_AHEAD_SECONDS * FPS).toBeGreaterThanOrEqual(2 * STEP)
    expect(PLAYERS_AHEAD_MAX).toBeLessThanOrEqual(4)
  })
})

describe('the films the frame is black without, for which the picture before is kept a moment', () => {
  const asset = (path: string, width = 1920, height = 1080, more: Partial<MediaAsset> = {}): MediaAsset => ({
    id: path, path: `/m/${path}`, name: path, kind: /\.mp4$/.test(path) ? 'video' : 'image', durationFrames: 900, width, height, fps: 30, hasVideo: true, hasAudio: true, size: 1, ...more
  })
  const [film, tall, photo, png] = [asset('film.mp4'), asset('tall.mp4', 1080, 1920), asset('photo.jpg', 1080, 1920), asset('words.png', 1080, 1920)]
  const at = (transform: Partial<Clip['transform']>): Partial<Clip> => ({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...transform } })
  type On = [string, MediaAsset, Partial<Clip>?]
  /** Of these clips, the lowest first, at a frame of a tall video. 'a+b': one of the two is enough. */
  const seen = (on: On[], frame = 50): string[] => filmsSeen(on.map(([id, asset, more]) => ({ clip: clip(id, 0, 90, more), asset })), frame, { width: 1080, height: 1920 }).map((films) => films.map(({ clip }) => clip.id).join('+'))

  it('is the one on top, whatever its own shape is, and what is seen round it', () => {
    expect(seen([['a', tall], ['b', tall]])).toEqual(['b'])
    // A wide film in a tall frame does not hide the one below it: that is its blurred copy, as large as the frame.
    expect(seen([['blurred', film, at({ fit: 'cover' })], ['b', film]])).toEqual(['b', 'blurred'])
    // Cut to the frame's own shape it does.
    expect(seen([['a', tall], ['b', film, { crop: { x: 600, y: 0, width: 608, height: 1080 } }]])).toEqual(['b'])
    expect(seen([['a', tall], ['b', film, at({ fit: 'cover' })]])).toEqual(['b'])
    // As good as the whole frame is the frame.
    expect(seen([['a', film, at({ scale: 0.92 })]])).toEqual(['a'])
    expect(seen([['a', film, at({ x: 0.06 })]])).toEqual(['a'])
  })

  const half = (y: number): Partial<Clip> => at({ y, scale: 1, scaleY: 0.5, fit: 'cover' })
  const cut = { ...tall, matte: '/m/tall.matte.mp4' }

  it('is no small one over a whole one, and none that is seen through: the canvas stood still for those as well', () => {
    expect(seen([['talk', tall], ['small', film, at({ x: 0.6, y: 0.6, scale: 0.3 })]])).toEqual(['talk'])
    // Though the one below is wide, and hides nothing over it and under it.
    expect(seen([['wide', film], ['small', film, at({ x: 0.6, y: 0.6, scale: 0.3 })]])).toEqual(['wide'])
    expect(seen([['talk', tall], ['cut out', cut]])).toEqual(['talk'])
    const through: Partial<Clip>[] = [
      at({ opacity: 0.4 }), { matte: { clipId: 'words' } }, { key: { color: '#00ff00', similarity: 0.2, blend: 0.1 } as unknown as NonNullable<Clip['key']> },
      { mask: { mode: 'reveal', blur: 0, shape: { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.2, height: 0.2, feather: 0, rotation: 0, invert: false } } as unknown as NonNullable<Clip['mask']> }
    ]
    for (const more of through) expect(seen([['talk', tall], ['through', tall, more]]), JSON.stringify(more)).toEqual(['talk'])
    // A mask that only blurs a part leaves the whole picture.
    expect(seen([['talk', tall], ['blur', tall, { mask: { ...through[3].mask!, mode: 'blur', blur: 9 } }]])).toEqual(['blur'])
  })

  it('is one that stands alone, though it does not fill the frame: it was black at every click', () => {
    const alone: Record<string, On> = {
      'a little smaller': ['a', film, at({ scale: 0.85 })], 'a little seen through': ['a', tall, at({ opacity: 0.95 })], 'on one half': ['a', film, half(-0.5)], small: ['a', film, at({ x: 0.6, y: 0.6, scale: 0.3 })],
      'in a circle': ['a', tall, { mask: { mode: 'reveal', blur: 0, shape: { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.2, height: 0.2, feather: 0, rotation: 0, invert: false } } as unknown as NonNullable<Clip['mask']> }],
      'without its green': ['a', tall, { key: { color: '#00ff00', similarity: 0.2, blend: 0.1 } as unknown as NonNullable<Clip['key']> }], 'cut out': ['a', cut]
    }
    for (const [how, a] of Object.entries(alone)) {
      expect(seen([a]), how).toEqual(['a'])
      // Under words it is the same, and before a photo or behind one the frame is not black.
      expect(seen([a, ['words', png]]), how).toEqual(['a'])
      expect([seen([['photo', photo], a]), seen([a, ['photo', photo]])], how).toEqual([[], []])
    }
    expect(seen([['words', png]])).toEqual([])
  })

  it('and of two side by side one is enough: neither waits for the other', () => {
    expect(seen([['upper', film, half(-0.5)], ['lower', film, half(0.5)]])).toEqual(['lower+upper'])
    // Over a whole one it is that one alone.
    expect(seen([['whole', tall], ['upper', film, half(-0.5)], ['lower', film, half(0.5)]])).toEqual(['whole'])
  })

  it('is none behind a photo or a colour card that hides it, and is every one behind what may be clear', () => {
    expect(seen([['a', tall], ['photo', photo]])).toEqual([])
    expect(seen([['a', tall], ['phone photo', asset('x.png', 1080, 1920, { source: '/dcim/IMG_1.HEIC' })]])).toEqual([])
    const card = (more: Partial<NonNullable<Clip['solid']>> = {}): Partial<Clip> => ({ solid: { color: '#ff0000', opacity: 1, version: 3, ...more } })
    expect(seen([['a', tall], ['card', png, card()]])).toEqual([])
    const clear: On[] = [
      ['words', png], ['wash', png, card({ opacity: 0.5 })], ['circle', png, card({ shape: { kind: 'circle' } })],
      ['wide photo', asset('wide.jpg')], ['turned', photo, at({ rotation: 4 })], ['moved', photo, at({ x: 0.06 })],
      ['faded in', photo, { keyframes: { opacity: [{ frame: 0, value: 0, ease: 'linear' }, { frame: 30, value: 1, ease: 'linear' }] } }],
      ['turning', photo, { keyframes: { rotation: [{ frame: 0, value: 0, ease: 'linear' }] } }], ['on its way', photo, { path: [{ frame: 0, x: 1, y: 0 }, { frame: 20, x: 0, y: 0 }] }]
    ]
    for (const on of clear) expect(seen([['a', tall], on]), on[0]).toEqual(['a'])
  })

  it('while one goes over into another is both of them', () => {
    const on: On[] = [['a', tall], ['b', tall, { transitionIn: { id: 'dissolve', durationFrames: 15 } }]]
    expect([seen(on, 14), seen(on, 15)]).toEqual([['b', 'a'], ['b']])
  })
})

describe('a player made for a file that is not the clip’s file any more (Round 10, item 10.9)', () => {
  const made = (path: string, offline = false): { path: string; offline: boolean } => ({ path, offline })

  it('another path is stale, whether the file was missing or not', () => {
    expect(playerStale(made('/old/a.mp4', true), '/new/a.mp4', undefined)).toBe(true)
    expect(playerStale(made('/old/a.mp4'), '/new/a.mp4', undefined)).toBe(true)
  })

  it('the same path come back, with only "offline" cleared, is stale', () => {
    expect(playerStale(made('/a.mp4', true), '/a.mp4', undefined)).toBe(true)
    expect(playerStale(made('/a.mp4', true), '/a.mp4', false)).toBe(true)
  })

  it('nothing changed is not stale; nor is a file that went missing at its own path (the red card covers it), nor a player with no record', () => {
    expect(playerStale(made('/a.mp4'), '/a.mp4', undefined)).toBe(false)
    expect(playerStale(made('/a.mp4', true), '/a.mp4', true)).toBe(false)
    expect(playerStale(made('/a.mp4'), '/a.mp4', true)).toBe(false)
    expect(playerStale(undefined, '/a.mp4', undefined)).toBe(false)
  })
})

describe('which clips ask about their file (elementFor’s guard)', () => {
  /** elementFor's own condition, as the source case below holds it. */
  const renewed = (c: Partial<Clip>, path: string): boolean =>
    !LIVE_DRAWN_FIELDS.some((field) => Boolean(c[field])) && playerStale({ path: '/cards/a.png', offline: false }, path, undefined)

  it('a title and a colour card at the same version with another picture get a new player; one with the same picture does not', () => {
    for (const field of ['title', 'solid'] as const) {
      const card = { id: 'card', [field]: { version: 3 } } as unknown as Partial<Clip>
      expect(renewed(card, '/cards/b.png'), field).toBe(true)
      expect(renewed(card, '/cards/a.png'), field).toBe(false)
    }
  })

  it('a clip drawn live never does, whatever its bake is called now', () => {
    for (const field of ['text', 'paper', 'carousel', 'moment', 'graphic'] as const) {
      expect(renewed({ [field]: {} } as unknown as Partial<Clip>, '/cards/b.png'), field).toBe(false)
    }
  })
})

describe('the preview releases by that rule (Preview.tsx, by its source)', () => {
  const preview = readFileSync(resolve(__dirname, '..', 'src/renderer/src/components/Preview.tsx'), 'utf8')
  /** Where the one occurrence is. */
  const at = (text: string): number => {
    expect(preview.split(text), text).toHaveLength(2)
    return preview.indexOf(text)
  }

  it('asks twice a second, with the video number for videos, none for pictures, and the sound number for sounds', () => {
    at('const nearStep = Math.max(1, Math.round(fps / 2))')
    at('const near = Math.floor(playhead / nearStep) * nearStep')
    at('const loopStart = loop ? rangeIn ?? 0 : null')
    at('heldPlayers(videos, near, fps, loopStart, PLAYERS_KEPT_VIDEO, (clip) => playerWeight(assets.get(clip.assetId)))')
    at('heldPlayers(pictures, near, fps, loopStart, 0)')
    at('heldPlayers(sounds, near, fps, loopStart, PLAYERS_KEPT_AUDIO)')
    expect(preview).toContain('project.assets, near, fps, loopStart])')
  })

  it('only a video whose clip is not held is released, through dropPooled', () => {
    const release = preview.slice(at('* Release the videos far from the playhead.'), at('}, [heldVideo, dropPooled])'))
    expect(release).toMatch(
      /if \(!\(element instanceof HTMLVideoElement\)\) continue[\s\S]*if \(heldVideo\.has\(clipId\.split\('#'\)\[0\]\)\) continue\s+dropPooled\(clipId, element\)/
    )
    // The sweep of deleted clips and this, and nowhere else.
    expect([...preview.matchAll(/\bdropPooled\(clipId, element\)/g)]).toHaveLength(2)
  })

  it('a sound is mounted only while it is held, and the effect runs again when that changes', () => {
    expect(preview).toMatch(/if \(!heldAudio\.has\(clip\.id\)\) continue\s+wanted\.add\(clip\.id\)/)
    at('}, [project.clips, project.tracks, project.assets, heldAudio])')
  })

  it('opening early is one effect of its own: only while playing, a few at a time, only what the picture will show, at the in-point', () => {
    const early = preview.slice(at('// Opens the next videos early while playing. May be removed alone'), at('}, [playing, near, fps, project, elementFor, stickerMatteFor])'))
    expect([...early.matchAll(/useEffect\(/g)]).toHaveLength(1)
    expect(early).toMatch(/useEffect\(\(\) => \{\s+if \(!playing\) return\n/)
    // Filtered first, then cut to the few: a hidden track's clips must not use the places up.
    expect(early).toMatch(/track\?\.kind !== 'video' \|\| track\.hidden \|\| clip\.matteOnly \|\| clip\.adjustment \|\| clip\.hold\) return \[\][\s\S]*asset\?\.kind === 'video' \?[\s\S]*next\.slice\(0, PLAYERS_AHEAD_MAX\)/)
    // One already made goes back to its start, but for one that plays: it is on screen. Nor again for one on its way there, which stands there already for who asks.
    expect(early).toMatch(/sourceFrameFor\(clip, clip\.start\)[\s\S]*made\.paused && Math\.abs\(made\.currentTime - inPoint\) > 0\.02\) made\.currentTime = inPoint/)
    // A clip sticker's cut-out is a second player, opened with its clip.
    expect(early).toContain('[elementFor(clip, asset), stickerMatteFor(clip, asset)]')
    // Those that begin after the playhead itself: `near` only says when to ask again (tests/renderer/playersInStep.test.ts).
    expect([...preview.matchAll(/\bplayersAhead\(/g)]).toHaveLength(1)
  })

  /** One callback's own text. */
  const callback = (name: string): string => preview.slice(at(`const ${name} = useCallback(`), preview.indexOf('\n  }, [', preview.indexOf(`const ${name} = useCallback(`)))

  it('a clip whose file was found again gets a new player: elementFor asks before it hands the pooled one back (Round 10, item 10.9)', () => {
    const make = callback('elementFor')
    // Only the kinds drawn live are let off. A title and a colour card are shown from their file, so a changed path at the same version counts.
    expect(make).toContain('const live = LIVE_DRAWN_FIELDS.some((field) => Boolean(clip[field]))')
    expect(make).toMatch(
      /if \(existing && \(live \|\| !playerStale\(madeFrom\.get\(existing\), asset\.path, asset\.offline\)\)\) return existing\s+if \(existing\) dropPooled\(key, existing\)/
    )
    expect(make).not.toMatch(/if \(existing\) return existing/)
    expect(make).not.toContain('drawsItself')
    expect(make).toMatch(/pool\.current\.set\(key, element\)\s+madeFrom\.set\(element, \{ path: asset\.path, offline: asset\.offline === true \}\)/)
  })

  it('and so does a clip sticker’s cut-out', () => {
    const start = at('const stickerMatteFor = useCallback(')
    const make = preview.slice(start, preview.indexOf('const elementFor = useCallback(', start))
    expect(make).toMatch(
      /if \(existing instanceof HTMLVideoElement && !playerStale\(madeFrom\.get\(existing\), asset\.matte, asset\.offline\)\) return existing\s+if \(existing\) dropPooled\(key, existing\)/
    )
    expect(make).toMatch(/pool\.current\.set\(key, video\)\s+madeFrom\.set\(video, \{ path: asset\.matte, offline: asset\.offline === true \}\)/)
  })

  it('those two are the only other places that let a pooled player go, and a sound has its own', () => {
    expect([...preview.matchAll(/\bdropPooled\(key, existing\)/g)]).toHaveLength(2)
    expect([...preview.matchAll(/\bdropPooled\(/g)]).toHaveLength(4)
    expect([...preview.matchAll(/\bplayerStale\(/g)]).toHaveLength(3)
    expect([...preview.matchAll(/\bmadeFrom\.set\(/g)]).toHaveLength(3)
  })

  it('both run before the paused sync, so a jump makes the player before it seeks it', () => {
    const sync = at('}, [playhead, playing, syncMedia])')
    expect(at('}, [heldVideo, dropPooled])')).toBeLessThan(sync)
    expect(at('}, [project.clips, project.tracks, project.assets, heldAudio])')).toBeLessThan(sync)
  })
})
