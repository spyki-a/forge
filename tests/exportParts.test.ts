import { describe, expect, it } from 'vitest'
import { DEEP_FILM, exportBytes, exportParts, mayNeedParts, pixelBytes, type Computer } from '@shared/render/parts'
import { buildRenderPlan, type RenderRequest } from '@shared/render/plan'
import type { FrameRange } from '@shared/render/exportShape'
import { clipEnd, emptyProject, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'

/*
 * When an export is made in parts, and where each ends (shared/render/parts.ts).
 *
 * The numbers it is held to are ffmpeg's own peaks, measured with the bundled
 * build on 2026-12-28 and 29: `phys_footprint` of runs of made-up films and
 * pictures, two pieces and eight, at 1080x1920 unless a line says otherwise.
 */

const GB = 1e9
/** Nine threads for each file, as measured. */
const MAC: Computer = { memory: 17.2 * GB, cores: 8, platform: 'darwin' }
const WINDOWS: Computer = { memory: 34.4 * GB, cores: 8, platform: 'win32' }

const asset = (id: string, width: number, height: number, name: string, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/films/${name}`, name, kind: /\.(?:mp4|mov)$/.test(name) ? 'video' : 'image', durationFrames: 90_000, width, height, fps: 30, hasVideo: true, hasAudio: true, size: 0, ...more
})
const ASSETS = [
  asset('hd', 1080, 1920, 'hd.mp4'), asset('uhd', 3840, 2160, 'uhd.mov'), asset('small', 640, 360, 'small.mp4'),
  asset('jpg', 4000, 3000, 'photo.jpg', { size: 1_170_000 }), asset('png', 4000, 3000, 'photo.png', { size: 31_675_000 }),
  asset('card', 1080, 1920, 'card.png', { size: 160_000 }), asset('noisy', 1080, 1920, 'noisy.png', { size: 6_027_000 })
]
const clip = (assetId: string, start: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id: `${assetId}@${start}-${more.trackId ?? 'v1'}`, assetId, trackId: 'v1', start, duration, inPoint: 20, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
const row = (assetId: string, n: number, length = 60): Clip[] => Array.from({ length: n }, (_, i) => clip(assetId, i * length, length))
const project = (clips: Clip[], more: Partial<Project> = {}, canvas = { width: 1080, height: 1920 }): Project => {
  const empty = emptyProject()
  const track = (id: string, kind: Track['kind'] = 'video'): Track => ({ id, kind, name: id, muted: false, hidden: false, locked: false })
  return { ...empty, settings: { ...empty.settings, ...canvas, fps: 30 }, tracks: [...['v1', 'v2', 'v3'].map((id) => track(id)), track('a1', 'audio')], assets: ASSETS, clips, ...more }
}
const asked = (p: Project, more: Partial<RenderRequest> = {}): RenderRequest => ({ project: p, outputPath: '/x.mp4', ...more })
const lengths = (parts: FrameRange[] | null): number[] => parts!.map((part) => part.end - part.start)
/** What each part asks for by itself. */
const each = (request: RenderRequest, computer: Computer, parts: FrameRange[] | null): number[] => parts!.map((range) => exportBytes({ ...request, range }, computer))
/** Back to back, over all of it. */
function whole(parts: FrameRange[] | null, start: number, end: number): void {
  expect(parts).not.toBeNull()
  expect(parts![0].start).toBe(start)
  expect(parts!.at(-1)!.end).toBe(end)
  parts!.slice(1).forEach((part, i) => expect(part.start).toBe(parts![i].end))
  for (const part of parts!) expect(part.end).toBeGreaterThan(part.start)
}

describe('what an export takes', () => {
  /** Bytes of one more piece of it. */
  const piece = (assetId: string, cores = 8, canvas = { width: 1080, height: 1920 }): number =>
    (exportBytes(asked(project(row(assetId, 8), {}, canvas)), { ...MAC, cores }) - exportBytes(asked(project(row(assetId, 2), {}, canvas)), { ...MAC, cores })) / 6 / 1e6

  it('is a piece’s measured share, within a quarter: a film by its size and the computer’s cores, a picture by its kind', () => {
    // MB, as measured. Cores: ffmpeg takes one thread more.
    const measured: [string, number, number][] = [
      ['hd', 8, 95], ['small', 8, 30], ['uhd', 8, 313],
      ['hd', 3, 66], ['hd', 12, 125], ['hd', 24, 145], ['uhd', 3, 197], ['uhd', 12, 413], ['uhd', 24, 485],
      ['card', 8, 108], ['noisy', 8, 245], ['card', 3, 56], ['card', 12, 137], ['card', 15, 159], ['noisy', 3, 149], ['noisy', 12, 288], ['noisy', 15, 345],
      ['jpg', 8, 72], ['png', 8, 1014]
    ]
    for (const [id, cores, mb] of measured) {
      expect(piece(id, cores) / mb, `${id} on ${cores} cores: ${piece(id, cores).toFixed(0)} for ${mb}`).toBeGreaterThan(0.75)
      expect(piece(id, cores) / mb, `${id} on ${cores} cores: ${piece(id, cores).toFixed(0)} for ${mb}`).toBeLessThan(1.25)
    }
  })

  it('is more for a clip that runs on behind its film’s last picture: that is held in three places', () => {
    const request = asked(project(row('hd', 40)))
    const all = exportBytes(request, MAC)
    // 40 more pictures of 1080x1920, three times: 17 MB each, measured.
    expect((exportBytes({ ...request, filmEnds: { hd: { last: 1 } } }, MAC) - all) / 40 / 1e6).toBeCloseTo(15.6, 0)
    expect(exportBytes({ ...request, filmEnds: { hd: { last: 1000 } } }, MAC)).toBe(all)
    // A photo has no last picture.
    const photos = asked(project(row('jpg', 40)))
    expect(exportBytes({ ...photos, filmEnds: {} }, MAC)).toBe(exportBytes(photos, MAC))
  })

  it('is the encoder’s too, by the frame’s size', () => {
    const run = (width: number, height: number, encode?: RenderRequest['encode']): number => exportBytes(asked(project([clip('small', 0, 60)], {}, { width, height }), { encode }), MAC) / 1e6
    for (const [width, height, mb] of [[720, 1280, 320], [1080, 1920, 649], [2160, 3840, 2339]] as const) {
      expect(run(width, height) / mb).toBeGreaterThan(0.75)
      expect(run(width, height) / mb).toBeLessThan(1.25)
    }
    expect(run(1080, 1920, { encoder: 'prores_ks', quality: { mode: 'crf', crf: 20 }, audioKbps: 192, container: 'mov' })).toBeLessThan(200)
  })

  it('counts a film of ten bits a colour twice, and only what is seen between the marks', () => {
    const p = asked(project(row('uhd', 10)))
    const base = exportBytes(asked(project([clip('uhd', 0, 60)])), MAC)
    expect(exportBytes(p, MAC, { uhd: DEEP_FILM }) - exportBytes(p, MAC)).toBeCloseTo(10 * 3840 * 2160 * 1.5 * 23, -3)
    expect(exportBytes({ ...p, range: { start: 60, end: 120 } }, MAC)).toBeCloseTo(base, -3)
    const hidden = project([...row('uhd', 1), clip('uhd', 0, 60, { trackId: 'v2' })])
    hidden.tracks[1] = { ...hidden.tracks[1], hidden: true }
    expect(exportBytes(asked(hidden), MAC)).toBeCloseTo(base, -3)
  })

  it('takes a picture 3dit drew by what is on it, not by the size of the file it was drawn from', () => {
    const drawn = (more: Partial<Clip>, size: number): number => {
      const p = project([clip('drawn', 0, 60, more)], { assets: [asset('drawn', 1080, 1920, 'drawn.png', { size })] })
      return exportBytes(asked(p), MAC)
    }
    const words = { text: { text: 'She said yes' } } as unknown as Partial<Clip>
    const paper = { paper: { kind: 'strip' } } as unknown as Partial<Clip>
    expect(drawn(words, 9e6)).toBe(drawn(words, 0))
    expect(drawn(paper, 9e6)).toBe(drawn(paper, 0))
    expect(drawn(paper, 0)).toBeGreaterThan(drawn(words, 0) + 50e6)
  })

  it('reads a pixel format’s name', () => {
    expect(['yuv420p', 'yuvj420p', 'nv12', undefined, 'yuv422p', 'yuv444p', 'yuva420p'].map(pixelBytes)).toEqual([1.5, 1.5, 1.5, 1.5, 2, 3, 2.5])
    expect(['yuv420p10le', 'p010le', 'yuv422p10le', 'yuva444p12le', 'yuv420p10be'].map(pixelBytes)).toEqual([3, 3, 4, 8, 3])
  })
})

describe('whether an export is made in parts', () => {
  it('not a small one, nor one that fits in a third of the memory', () => {
    for (const [clips, computer] of [[row('hd', 20), MAC], [row('hd', 50), MAC], [row('uhd', 15), MAC], [row('uhd', 10), WINDOWS]] as const) {
      expect(exportParts(asked(project(clips)), computer)).toBeNull()
    }
    expect(mayNeedParts(asked(project(row('hd', 20))), MAC), 'and no film is asked anything').toBe(false)
    expect(mayNeedParts(asked(project([])), MAC)).toBe(false)
  })

  it('past it, each part a fifth of the memory and every part about as long', () => {
    for (const [id, n, parts] of [['hd', 60, 3], ['uhd', 30, 4], ['png', 12, 6]] as const) {
      const request = asked(project(row(id, n)))
      expect(mayNeedParts(request, MAC)).toBe(true)
      const made = exportParts(request, MAC)
      whole(made, 0, n * 60)
      expect(made!.length, id).toBeLessThanOrEqual(parts)
      expect(Math.max(...each(request, MAC, made)), id).toBeLessThanOrEqual(MAC.memory / 5)
      for (const at of made!) expect(at.start % 60, 'at a cut').toBe(0)
    }
  })

  it('a phone’s HDR films sooner than others of their size, once main has asked them', () => {
    const request = asked(project(row('uhd', 14)))
    expect(mayNeedParts(request, MAC)).toBe(true)
    expect(exportParts(request, MAC, { uhd: 1.5 })).toBeNull()
    expect(exportParts(request, MAC, { uhd: DEEP_FILM })!.length).toBeGreaterThan(1)
  })

  it('not for its encoder’s share alone, which parts do not make smaller', () => {
    // 4K out on a computer of 8 GB: the encoder alone is near a third.
    const small = { ...MAC, memory: 8 * GB }
    const request = asked(project(row('hd', 4), {}, { width: 2160, height: 3840 }))
    expect(exportBytes(request, small)).toBeGreaterThan(small.memory / 3)
    expect(exportParts(request, small)).toBeNull()
    expect(mayNeedParts(request, small), 'nor is a film asked').toBe(false)
  })

  it('not where the pieces are all up at once: a part of it would hold as many', () => {
    const grid = Array.from({ length: 20 }, (_, i) => clip('png', i, 300 - 2 * i, { trackId: 'v2' }))
    expect(exportParts(asked(project(grid)), MAC)).toBeNull()
    // Up at once for a moment only: the rest is still made smaller.
    expect(exportParts(asked(project([...grid.slice(0, 5).map((c) => ({ ...c, duration: 30 })), ...row('uhd', 30).map((c) => ({ ...c, start: c.start + 60 }))])), MAC)).not.toBeNull()
  })
})

describe('where a part ends', () => {
  it('at a plain cut where there is one near, not inside a dissolve or a poster', () => {
    // Pairs that dissolve into each other, and between the pairs a plain cut.
    const pairs = Array.from({ length: 40 }, (_, i) => [
      clip('uhd', i * 100, 60),
      clip('uhd', i * 100 + 45, 55, { trackId: 'v1', transitionIn: { id: 'dissolve', durationFrames: 15 } })
    ]).flat()
    const made = exportParts(asked(project(pairs)), MAC)
    whole(made, 0, 4000)
    for (const { start } of made!) expect(start % 100, 'between two pairs').toBe(0)
  })

  it('inside a long clip where it must, and then where nothing else is up', () => {
    // A talk under posters of three pictures each, one a second and a half after the other ends.
    const talk = clip('hd', 0, 9000)
    const posters = Array.from({ length: 60 }, (_, i) => ['v2', 'v3'].map((trackId, k) => clip('noisy', i * 150 + 20 + 5 * k, 90 - 5 * k, { trackId }))).flat()
    const made = exportParts(asked(project([talk, ...posters])), MAC)
    whole(made, 0, 9000)
    expect(made!.length).toBeGreaterThan(3)
    for (const { start } of made!.slice(1)) expect(posters.some((c) => c.start < start && clipEnd(c) > start), `frame ${start}`).toBe(false)
  })

  it('between the marks only, both of them inside a clip', () => {
    const request = asked(project(row('uhd', 60)), { range: { start: 95, end: 3001 } })
    const made = exportParts(request, MAC)
    whole(made, 95, 3001)
    // The marks may be the wrong way round, or past the end: then it is the whole edit, or its end, as in one go.
    expect(exportParts({ ...request, range: { start: 900, end: 900 } }, MAC)).toEqual(exportParts(asked(request.project), MAC))
    whole(exportParts({ ...request, range: { start: 95, end: 99_999 } }, MAC), 95, 3600)
  })

  it('never so that a part shows nothing: an empty stretch goes with a clip', () => {
    // Four seconds of nothing between every two clips, and at the start; a song under all of it.
    const clips = row('uhd', 40).map((c, i) => ({ ...c, start: 120 + i * 180 }))
    const p = project([...clips, clip('hd', 0, 40 * 180 + 60, { trackId: 'a1' })])
    const made = exportParts(asked(p), MAC)
    whole(made, 0, 40 * 180 + 60)
    for (const range of made!) {
      expect(clips.some((c) => c.start < range.end && clipEnd(c) > range.start), `frames ${range.start} to ${range.end}`).toBe(true)
      expect(() => buildRenderPlan({ ...asked(p), only: 'picture', range })).not.toThrow()
    }
  })

  it('and a clip cut out by another’s shape brings that shape along, which nothing shows by itself', () => {
    const shape = { ...clip('noisy', 0, 30, { trackId: 'v2', matteOnly: true }), id: 'shape' }
    const p = project([shape, ...row('uhd', 40).map((c, i) => ({ ...c, start: 60 + 60 * i, matte: { clipId: 'shape' } }))])
    const made = exportParts(asked(p), MAC)
    whole(made, 0, 41 * 60)
    for (const range of made!) expect(() => buildRenderPlan({ ...asked(p), only: 'picture', range })).not.toThrow()
    expect(Math.max(...each(asked(p), MAC, made))).toBeLessThanOrEqual(MAC.memory / 5)
  })

  it('later, and then less often, where every part has to make a long clip’s frames again', () => {
    // A talk of ten minutes under sixty pieces of 4K. One that only plays is begun anywhere; one that moves from its first frame on, in each part.
    const pieces = Array.from({ length: 60 }, (_, i) => clip('uhd', i * 300, 300, { trackId: 'v2' }))
    const talk = (more: Partial<Clip> = {}): RenderRequest => asked(project([clip('hd', 0, 18_000, more), ...pieces]))
    const zoom = { keyframes: { zoom: [{ frame: 0, value: 1, ease: 'linear' }, { frame: 17_000, value: 1.2, ease: 'linear' }] } } as Partial<Clip>
    for (const memory of [8 * GB, 16 * GB]) {
      const computer = { ...MAC, memory }
      const [plays, moves] = [talk(), talk(zoom)].map((request) => ({ request, made: exportParts(request, computer) }))
      whole(plays.made, 0, 18_000)
      whole(moves.made, 0, 18_000)
      expect(Math.max(...each(plays.request, computer, plays.made)), 'a fifth, or a tenth for its clips, as ever').toBeLessThanOrEqual(Math.max(memory / 5, 720e6 + memory / 10))
      expect(moves.made!.length).toBeLessThan(0.7 * plays.made!.length)
      expect(Math.max(...each(moves.request, computer, moves.made)), 'no more than one go may take').toBeLessThanOrEqual(memory / 3)
    }
  })

  it('takes the room of what is on both sides: the longest edits are looked through in a moment', () => {
    const p = project(Array.from({ length: 1500 }, (_, i) => [clip('hd', i * 20, 20), clip('card', i * 20 + 7, 9, { trackId: 'v2' })]).flat())
    const from = performance.now()
    whole(exportParts(asked(p), MAC), 0, 30_000)
    expect(performance.now() - from).toBeLessThan(3000)
  })
})

describe('what ffmpeg can be told, and can open', () => {
  /** Small films, so the memory is no reason; `letters` in each one's path. */
  const cuts = (n: number, letters: number): Project =>
    project(row('tiny', n, 10), { assets: [asset('tiny', 64, 36, 'tiny.mp4', { path: `C:\\${'x'.repeat(letters - 3)}` })] })
  const ROOMY = { ...WINDOWS, memory: 256 * GB }
  /** The letters of a part's command line, with a quote on each side of each path. */
  const lineOf = (request: RenderRequest, range: FrameRange): number => {
    const { args } = buildRenderPlan({ ...request, only: 'picture', range })
    const graph = args.indexOf('-filter_complex')
    // The graph goes in a file (render/graphFile.ts).
    return [...args.slice(0, graph), ...args.slice(graph + 2)].join(' ').length + 2 * args.filter((a) => a === '-i').length
  }

  it('Windows’ longest command line, where the paths are long', () => {
    // Each stands on it twice: a film's sound is opened by itself.
    const p = cuts(90, 200)
    expect(exportParts(asked(p), { ...ROOMY, platform: 'darwin' })).toBeNull()
    expect(mayNeedParts(asked(p), ROOMY)).toBe(true)
    const made = exportParts(asked(p), ROOMY)
    whole(made, 0, 900)
    for (const range of made!) expect(lineOf(asked(p), range)).toBeLessThan(32_767)
    expect(exportParts(asked(cuts(100, 60)), ROOMY)).toBeNull()
    // Of clips nobody hears there is one.
    const muted = { ...p, clips: p.clips.map((c) => ({ ...c, muted: true })) }
    expect(exportParts(asked(muted), ROOMY)).toBeNull()
  })

  it('and a GIF takes more of it: its reader is named each time', () => {
    const gif = asset('tiny', 64, 36, 'tiny.gif', { path: `C:\\${'x'.repeat(93)}.gif` })
    const p = project(row('tiny', 190, 10), { assets: [gif] })
    const made = exportParts(asked(p), ROOMY)
    whole(made, 0, 1900)
    for (const range of made!) expect(lineOf(asked(p), range)).toBeLessThan(32_767)
  })

  it('a Mac’s 256 open files, the song’s among them', () => {
    const mac = { ...ROOMY, platform: 'darwin' }
    // 95 films and their 95 sounds.
    const p = cuts(95, 40)
    expect(exportParts(asked(p), mac)).toBeNull()
    const beats = Array.from({ length: 12 }, (_, i) => clip('tiny', i * 10, 10, { trackId: 'a1' }))
    const made = exportParts(asked({ ...p, clips: [...p.clips, ...beats] }), mac)
    // The pictures alone are few enough for one part: what was too many is the sound beside them.
    whole(made, 0, 950)
    expect(made).toHaveLength(1)
    const many = exportParts(asked(cuts(500, 40)), mac)
    whole(many, 0, 5000)
    for (const part of lengths(many)) expect(part / 10).toBeLessThanOrEqual(200)
  })
})

describe('a half of an export', () => {
  const p = project([clip('noisy', 0, 150, { trackId: 'v2' }), clip('hd', 0, 90), clip('uhd', 90, 60, { volume: 0.5 }), clip('hd', 0, 150, { trackId: 'a1' }), clip('small', 100, 50, { trackId: 'v3', muted: true })])
  const args = (more: Partial<RenderRequest> = {}): string[] => buildRenderPlan({ ...asked(p), ...more }).args
  const inputs = (list: string[]): string[] => list.filter((_, i) => list[i - 1] === '-i')

  it('is nothing to an export in one go: not a letter of its arguments', () => {
    expect(args({ only: undefined })).toEqual(args())
    expect(args().filter((a) => a === '-map')).toHaveLength(2)
    expect(args().join(' ')).toContain('-movflags +faststart')
  })

  it('the picture has no sound in it: no file for it, no chain, no encoder', () => {
    const picture = args({ only: 'picture', range: { start: 90, end: 150 } })
    // Two of the films are heard, and opened once more for that.
    expect(inputs(args())).toHaveLength(7)
    expect(inputs(picture).map((path) => path.split('/').at(-1)).sort()).toEqual(['noisy.png', 'small.mp4', 'uhd.mov'])
    expect(picture.filter((a) => a === '-map')).toHaveLength(1)
    expect(picture.join(' ')).not.toMatch(/aout|\[\d+:a\]|-c:a|faststart/)
    expect(picture.join(' ')).toContain('-c:v libx264')
    expect(picture.at(-1)).toBe('/x.mp4')
  })

  it('the sound is all of it, with no picture opened', () => {
    const sound = args({ only: 'sound' })
    const graph = sound[sound.indexOf('-filter_complex') + 1]
    expect(inputs(sound).map((path) => path.split('/').at(-1)).sort()).toEqual(['hd.mp4', 'hd.mp4', 'uhd.mov'])
    expect(graph).not.toMatch(/\[\d+:v\]|vout|overlay|color=/)
    // Counted from nought, each one opened, and every chain the one that one go has.
    expect([...graph.matchAll(/\[(\d+):a\]/g)].map((m) => Number(m[1]))).toEqual([0, 1, 2])
    const all = args()[args().indexOf('-filter_complex') + 1]
    const chains = (text: string): string[] => text.split(';').filter((c) => /\[\d+:a\]/.test(c)).map((c) => c.replace(/^\[\d+:a\]/, ''))
    expect(chains(graph)).toEqual(chains(all))
    expect(graph.split(';').slice(3)).toEqual(all.split(';').slice(-graph.split(';').length + 3))
    expect(sound.join(' ')).not.toMatch(/-c:v|libx264|faststart/)
  })

  it('gives a film with no index its own beginning, where both its streams are read from the first frame', () => {
    const told = (path: string, more: Partial<Clip> = {}, made: 'picture' | 'sound' | 'one go' = 'picture'): boolean => {
      const one = project([clip('hd', 0, 90, { inPoint: 0, ...more })], { assets: [{ ...ASSETS.find((a) => a.id === 'hd')!, path }] })
      return buildRenderPlan({ ...asked(one), ...(made === 'one go' ? {} : { only: made }) }).args.join(' ').includes('-itsoffset 0.000001 ')
    }
    for (const path of ['/films/a.ts', '/films/a.mpg', '/films/A.MPEG']) expect([told(path), told(path, {}, 'sound'), told(path, {}, 'one go')], path).toEqual([true, true, true])
    // From inside it the seek decides, and of a clip that is not heard the picture alone is read, however it is made.
    expect([told('/films/a.ts', { inPoint: 1 }), told('/films/a.ts', { muted: true }), told('/films/a.ts', { volume: 0 }), told('/films/a.mp4'), told('/films/a.mp4', {}, 'sound')]).toEqual([false, false, false, false, false])
  })

  it('leaves out the front of a clip that only plays, and of no other', () => {
    const late = (more: Partial<Clip>, asset = 'hd'): boolean => {
      const web = ['webm', 'mkv', 'ts'].map((ext) => ({ ...ASSETS[0], id: ext, path: `/films/a.${ext}` }))
      const one = project([clip(asset, 0, 900, more)], { assets: [...ASSETS, ...web] })
      return buildRenderPlan({ ...asked(one), only: 'picture', range: { start: 600, end: 900 } }).args.includes('-noaccurate_seek')
    }
    expect(late({})).toBe(true)
    // A marked range is made as it always was.
    expect(buildRenderPlan({ ...asked(project([clip('hd', 0, 900)])), range: { start: 600, end: 900 } }).args).not.toContain('-noaccurate_seek')
    for (const more of [
      { speed: 2 }, { ramp: { from: 1, to: 2 } }, { hold: true }, { steady: true }, { follow: {} }, { motion: { kind: 'shake', amount: 0.05 } },
      { keyframes: { opacity: [{ frame: 0, value: 0, ease: 'linear' }, { frame: 50, value: 1, ease: 'linear' }] } }, { path: [{ frame: 0, x: 0, y: 0 }, { frame: 20, x: 0.2, y: 0 }] }
    ] as Partial<Clip>[]) expect(late(more), JSON.stringify(more)).toBe(false)
    // A seek in one of these lands elsewhere, or its picture may change size on the way: each is opened with an option this opening has not.
    for (const kind of ['webm', 'mkv', 'ts']) expect(late({}, kind), kind).toBe(false)
  })
})
