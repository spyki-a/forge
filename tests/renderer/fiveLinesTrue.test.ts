import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { SETUP_BUILT_IN } from '@shared/setup'
import { BAKE_DEPTH_FIRST, PHOTO_ONLY, TOO_FLAT, sandwich } from '@shared/automation/sandwich'
import { CADENCE_LABEL, planGridSplit } from '@shared/automation/grid'
import { DEFAULT_GRID } from '@shared/render/grid'
import { BUILT_IN_MANIFEST } from '@shared/assets/pack'
import { DepthParallax } from '../../src/renderer/src/components/tools/DepthParallax'
import { BeatSync } from '../../src/renderer/src/components/tools/BeatSync'
import { GridSplit } from '../../src/renderer/src/components/tools/GridSplit'
import { useEditor } from '../../src/renderer/src/store'

/*
 * Five lines made true (the owner, 2026-12-09; docs/PRODUCT.md §7 item 9).
 * Each is held to what the code does and to the measurement a document
 * records, so the old untrue words cannot come back unnoticed.
 *
 * The panels are rendered to static markup with the real store, which
 * answers from its initial state on the server: a fresh project.
 */

const root = join(__dirname, '..', '..')
const read = (...path: string[]): string => readFileSync(join(root, ...path), 'utf8')
const text = (component: () => unknown): string =>
  renderToStaticMarkup(createElement(component as () => null))
    .replace(/<[^>]*>/g, '\n')
    .replace(/&#x27;/g, "'")
    .replace(/[ \t]+/g, ' ')

describe('(a) the setup card’s foot line', () => {
  it('no longer says titles are built in: the 50 title templates come with the asset library', () => {
    expect(SETUP_BUILT_IN).toBe('Graphics and effects are built in: nothing to download.')
    expect(SETUP_BUILT_IN).not.toMatch(/title/i)
    // Titles are the library's: its listing on the same card says so.
    const library = BUILT_IN_MANIFEST.packs.find((p) => p.id === 'library')
    expect(library?.summary).toMatch(/\btitles\b/)
  })

  it('is quoted by the tester guide as the app now says it', () => {
    const guide = read('docs', 'TESTERS.md').replace(/\s+/g, ' ')
    expect(guide).toContain(`**${SETUP_BUILT_IN}**`)
    expect(guide).not.toContain('titles and effects are built')
  })
})

/** docs/PARALLAX.md §5 records a bake with the subject cut-out at about 11 to 14 seconds a photo. */
const MEASURED = '~11-14s per photo'
const SECONDS = 'about 11 to 14 seconds'

describe('(b) and (c) the depth wait lines', () => {
  it('rest on a recorded measurement, and the first bake fetches both models', () => {
    expect(read('docs', 'PARALLAX.md')).toContain(MEASURED)
    const depth = read('sidecar', 'forge_sidecar', 'capabilities', 'depth.py')
    // The subject cut-out is on unless asked off (the app never asks), and each model is fetched on first use.
    expect(depth).toMatch(/subject = True if subject is None else bool\(subject\)/)
    expect(depth).toContain('"the depth model"')
    expect(depth).toContain('"the subject model"')
  })

  it('the Depth / Parallax tile says it', () => {
    const shown = text(DepthParallax)
    expect(shown).not.toMatch(/few seconds/i)
    expect(shown).toContain(`${SECONDS[0].toUpperCase()}${SECONDS.slice(1)} a photo; the first bake on this computer also downloads the depth model and, unless you have it already, the subject finder.`)
  })

  it('the Depth / Parallax tile says its switch is Beat sync’s and that it builds nothing; no dash before “offered” (Round 7, item 18)', () => {
    const shown = text(DepthParallax)
    expect(shown).toContain('Beat sync’s depth switch: ticking it here ticks it there. This tile builds nothing by itself.')
    expect(shown).toContain('choose Camera → Depth, offered once that photo has been baked into planes.')
    expect(shown).not.toContain('For the beat-synced reel')
    expect(shown).not.toContain('Depth —')
    // One photo always bakes its photo: nothing may say the switch serves it.
    expect(shown).not.toMatch(/switch[^.]*One photo|One photo[^.]*switch/)
  })

  it('Beat sync’s Depth parallax box says it', () => {
    const shown = text(BeatSync)
    expect(shown).not.toMatch(/few seconds/i)
    expect(shown).toContain(`Takes ${SECONDS} per photo the first time, then it is cached; the first photo on this computer also downloads the depth model and, unless you have it already, the subject finder.`)
  })
})

describe('(d) Put behind the subject, with no depth yet', () => {
  const photo: MediaAsset = {
    id: 'img', path: '/p.jpg', name: 'p.jpg', kind: 'image', durationFrames: 90,
    width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 1
  }
  const clip = (id: string, trackId: string): Clip => ({
    id, assetId: 'img', trackId, start: 0, duration: 90, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  })

  it('says where depth is made today: Beat sync with Depth parallax ticked, or One photo', () => {
    const base = emptyProject()
    const [v1, v2] = base.tracks.filter((t) => t.kind === 'video')
    const text = clip('text', v2.id)
    const result = sandwich({ ...base, assets: [photo], clips: [clip('photo', v1.id), text] }, text)
    expect(result.frontClipId).toBeNull()
    expect(result.reason).toBe(BAKE_DEPTH_FIRST)
    expect(BAKE_DEPTH_FIRST).toContain('Beat sync')
    expect(BAKE_DEPTH_FIRST).toContain('Depth parallax')
    expect(BAKE_DEPTH_FIRST).toContain('One photo')
    // Ticking the box bakes nothing by itself: the line names the build, not the tick alone.
    expect(BAKE_DEPTH_FIRST).not.toMatch(/— tick Depth parallax$/)
  })

  it('says something else when that pointer would lead nowhere: a clip that is not a photo, or a photo baked flat', () => {
    const base = emptyProject()
    const [v1, v2] = base.tracks.filter((t) => t.kind === 'video')
    const text = clip('text', v2.id)
    const under = clip('photo', v1.id)
    const reason = (assets: MediaAsset[], parallax?: Project['parallax']): string | undefined =>
      sandwich({ ...base, assets, clips: [under, text], ...(parallax ? { parallax } : {}) }, text).reason
    // A video: the builds bake only photos.
    const video: MediaAsset = { ...photo, kind: 'video', fps: 30, hasAudio: true }
    expect(reason([video])).toBe(PHOTO_ONLY)
    // A Library sticker or a drawn still is no photo either (isPhoto).
    expect(reason([{ ...photo, library: true }])).toBe(PHOTO_ONLY)
    expect(reason([{ ...photo, size: 0 }])).toBe(PHOTO_ONLY)
    // A clip whose file is not in the project.
    expect(reason([])).toBe(PHOTO_ONLY)
    // A photo baked flat: the builds reuse that bake, so building again would change nothing.
    const flat = { width: 1920, height: 1080, separated: false, spread: 0, subject: false, layers: [{ file: '/b.png', index: 0, depth: 0.1, coverage: 1 }] }
    expect(reason([photo], { img: flat })).toBe(TOO_FLAT)
    expect(reason([photo], { img: { ...flat, layers: [] } })).toBe(TOO_FLAT)
    for (const line of [PHOTO_ONLY, TOO_FLAT]) expect(line).not.toContain('Bake depth')
  })

  it('names the two builds that bake, as the store makes them', () => {
    const store = read('src', 'renderer', 'src', 'store.ts')
    // The reel bakes each photo it will use when the box is ticked (Round 7 item 8: `toBake`, from reelPhotos); One photo always bakes its own.
    expect(store).toMatch(/if \(reelParallax\) \{\n\s+for \(const \[index, image\] of toBake\.entries\(\)\) \{/)
    expect(store).toMatch(/const bake = get\(\)\.project\.parallax\?\.\[photo\.id\] \?\? \(await get\(\)\.bakeParallax\(photo\.id\)\)/)
  })
})

describe('(e) Grid split’s line', () => {
  it('says the pieces arrive as often as Cadence says, which starts at twice a beat, not one per beat', () => {
    const shown = text(GridSplit)
    expect(shown).not.toMatch(/one per beat/i)
    expect(shown).toContain('One photo cut into pieces that arrive one after another, as often as Cadence says, until the picture is whole. With a song whose beats can be read, they land on the beat.')
    expect(shown).toContain('Cadence')
    const start = useEditor.getState().gridBeatsPerCell
    expect(start).not.toBe(1)
    expect(CADENCE_LABEL[start]).toBe('Twice a beat')
  })
})

describe('(e) Grid split’s line, with no song (the critics, 2026-12-09)', () => {
  it('does not promise the beat: with no song, or beats that cannot be read, the pieces still arrive, one after another on an even cadence', () => {
    const shown = text(GridSplit)
    // The tile builds with no song (store.ts buildGrid: "this rule does not require it").
    expect(shown).not.toMatch(/pieces that arrive on the beat/)
    expect(shown).toContain('arrive one after another, as often as Cadence says')
    expect(shown).toContain('With a song whose beats can be read, they land on the beat.')
    const store = read('src', 'renderer', 'src', 'store.ts')
    expect(store).toContain('Unlike the reel, this rule does not require it.')
    const pieces = planGridSplit({
      fps: 30,
      source: { width: 4000, height: 3000 },
      canvas: { width: 1080, height: 1920 },
      spec: { ...DEFAULT_GRID, rows: 2, cols: 2 },
      order: 'rows',
      analysis: null,
      beatsPerCell: 0.5
    })
    const starts = pieces.map((p) => p.startFrame)
    expect(starts).toHaveLength(4)
    // One after another, evenly, and faster at a faster Cadence: no beat to land on.
    expect(new Set(starts).size).toBe(4)
    const gaps = starts.slice(1).map((s, i) => s - starts[i])
    expect(new Set(gaps).size).toBe(1)
  })
})
