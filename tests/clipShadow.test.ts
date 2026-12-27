import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject } from '@shared/project'
import { LIVE_DRAWN_FIELDS } from '@shared/edit/recipes'
import { defaultMask, type Mask } from '@shared/render/mask'
import { buildRenderPlan } from '@shared/render/plan'
import {
  GLOW,
  SHADOW,
  canCast,
  castShare,
  fades,
  saneShadow,
  shadowFilters,
  shadowOf,
  type ClipShadow
} from '@shared/render/shadow'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { TRANSITIONS, previewAt, transitionById, type TransitionDef } from '@shared/transitions/registry'

/*
 * A shadow under a clip and a glow round it (render/shadow.ts): the numbers,
 * who casts, and what the export's graph becomes. What it looks like in the
 * file is tests/integration/clipShadow.int.test.ts, on the page
 * tests/renderer/shadowPreview.test.ts.
 */

const MARK = '0,metadata=mode=print:file=PWNED,rotate=0'

const photo: MediaAsset = { id: 'photo', path: '/in/photo.png', name: 'photo', kind: 'image', durationFrames: 60, width: 1600, height: 1000, fps: null, hasVideo: true, hasAudio: false, size: 1 }
const film: MediaAsset = { ...photo, id: 'film', path: '/in/film.mp4', kind: 'video', durationFrames: 600, fps: 30 }
const sticker: MediaAsset = { ...film, id: 'sticker', path: '/in/sticker.mp4', matte: '/in/sticker.matte.mp4', width: 600, height: 600 }
const WIPE: TransitionDef = { id: 'sweep', label: 'Sweep', family: 'smooth', tier: 1, defaultFrames: 14, mask: 'sweep.png' }

const clip = (id: string, more: Partial<Clip> = {}, place: Partial<Clip['transform']> = {}): Clip => ({
  id,
  assetId: 'photo',
  trackId: 'v2',
  start: 0,
  duration: 60,
  inPoint: 0,
  volume: 1,
  transform: { x: 0, y: 0, scale: 0.6, scaleY: 0.4, fit: 'cover', rotation: 0, opacity: 1, ...place },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...more
})
const project = (...clips: Clip[]): Project => {
  const empty = emptyProject('cast')
  const track = (id: string): Project['tracks'][number] => ({ id, kind: 'video', name: id, muted: false, hidden: false, locked: false })
  return { ...empty, settings: { ...empty.settings, width: 1080, height: 1920 }, tracks: ['v1', 'v2', 'v3'].map(track), assets: [photo, film, sticker], clips: [clip('back', { trackId: 'v1' }, { scale: 1, scaleY: 1 }), ...clips] }
}
const graph = (p: Project, more: Partial<Parameters<typeof buildRenderPlan>[0]> = {}): string => {
  const { args } = buildRenderPlan({ project: p, outputPath: '/out.mp4', resolveAsset: (f) => `/packs/${f}`, extraTransitions: [WIPE], ...more })
  return args[args.indexOf('-filter_complex') + 1]
}
const reveal: Mask = { ...defaultMask('reveal'), shape: { ...defaultMask().shape, kind: 'rectangle', width: 0.5, height: 0.5, radius: 0.2, feather: 0 } }
const word: Clip = clip('word', { trackId: 'v3', matteOnly: true, text: { content: 'x' } as Clip['text'] }, { scale: 1, scaleY: 1 })

describe('a shadow’s numbers', () => {
  it('are held in their bounds, whatever is there', () => {
    expect(saneShadow({ kind: 'shadow', color: '#12AB34', opacity: 0.3, blur: 0.02, y: 0.01 })).toEqual({ kind: 'shadow', color: '#12AB34', opacity: 0.3, blur: 0.02, y: 0.01 })
    expect(saneShadow({ kind: 'glow', color: '#ffffff', opacity: 9, blur: 7, y: 0.05 })).toEqual({ kind: 'glow', color: '#ffffff', opacity: 1, blur: 0.1, y: 0 })
    expect(saneShadow({ kind: 'shadow', color: '#fff', opacity: -1, blur: -2, y: 5 })).toEqual({ ...SHADOW, opacity: 0, blur: 0, y: 0.1 })
    expect(saneShadow({ kind: MARK, color: MARK, opacity: MARK, blur: MARK, y: MARK })).toEqual(SHADOW)
    expect(saneShadow({ kind: 'glow', color: '#4f8cffff', opacity: Infinity, blur: NaN })).toEqual(GLOW)
    for (const none of [null, undefined, 'shadow', 3, [], [SHADOW]]) expect(saneShadow(none)).toBeNull()
  })

  it('come back from a file as they went in, or sane, or not at all', () => {
    const opened = (shadow: unknown): unknown => {
      const file = JSON.parse(JSON.stringify(serializeProject(project(clip('c')), { appVersion: '0.1.0', now: new Date(0) })))
      file.project.clips[1].shadow = shadow
      return deserializeProject(file).project.clips[1].shadow
    }
    const kept = { kind: 'glow', color: '#ABCDEF', opacity: 0.25, blur: 0.031, y: 0, later: 'a newer build’s' }
    expect(JSON.stringify(opened(kept))).toBe(JSON.stringify(kept))
    expect(opened({ kind: 'shadow', color: MARK, opacity: '1', blur: 40, y: 0.02 })).toEqual({ ...SHADOW, blur: 0.1 })
    expect(opened(MARK)).toBeUndefined()
    expect(opened([SHADOW])).toBeUndefined()
  })
})

describe('which clips cast', () => {
  const track = { kind: 'video' as const }

  it('photos, videos, stickers, Library titles and colour cards do', () => {
    for (const more of [{}, { assetId: 'film' }, { assetId: 'sticker' }, { title: { template: 't.svg', texts: [], version: 1 } }, { solid: { color: '#123456', opacity: 1, version: 1 } }, { planes: 'background' as const }]) {
      expect(shadowOf(clip('c', { shadow: SHADOW, ...more })), JSON.stringify(more)).toEqual(SHADOW)
    }
  })

  it('what the app draws live, a grade, a shape and the front half of a pair do not', () => {
    expect(LIVE_DRAWN_FIELDS.length).toBeGreaterThan(3)
    const refused: Partial<Clip>[] = [...LIVE_DRAWN_FIELDS.map((field) => ({ [field]: {} })), { adjustment: true }, { matteOnly: true }, { planes: 'front' }]
    for (const more of refused) {
      expect(shadowOf(clip('c', { shadow: SHADOW, ...more })), JSON.stringify(more)).toBeNull()
      for (const field of [{}, { shadow: SHADOW }]) expect(canCast(clip('c', { ...field, ...more }), photo, track), JSON.stringify(more)).toBe(false)
    }
  })

  it('and one with nothing to show has none', () => {
    expect(shadowOf(clip('c'))).toBeNull()
    expect(shadowOf(clip('c', { shadow: { ...SHADOW, opacity: 0 } }))).toBeNull()
    expect(shadowOf(clip('c', { shadow: { ...SHADOW, blur: 0, y: 0 } }))).toBeNull()
    expect(shadowOf(clip('c', { shadow: { ...SHADOW, blur: 0 } }))).not.toBeNull()
  })

  it('the row is offered on a picture on a video track, and on a colour card with room round it', () => {
    expect(canCast(clip('c'), photo, track)).toBe(true)
    expect(canCast(clip('c', {}, { scale: 1, scaleY: 1 }), film, track)).toBe(true)
    expect(canCast(clip('c'), { kind: 'audio' }, track)).toBe(false)
    expect(canCast(clip('c'), photo, { kind: 'audio' })).toBe(false)
    expect(canCast(clip('c'), null, track)).toBe(false)
    expect(canCast(clip('c'), photo, null)).toBe(false)
    const card = (place: Partial<Clip['transform']>, mask?: Mask, shadow?: ClipShadow): boolean =>
      canCast(clip('c', { solid: { color: '#123456', opacity: 1, version: 1 }, ...(mask ? { mask } : {}), ...(shadow ? { shadow } : {}) }, { scaleY: undefined, ...place }), photo, track)
    expect(card({ scale: 1 })).toBe(false)
    expect(card({ scale: 1.2 })).toBe(false)
    expect(card({ scale: 0.8 })).toBe(true)
    expect(card({ scale: 1, scaleY: 0.5 })).toBe(true)
    expect(card({ scale: 1 }, reveal)).toBe(true)
    expect(card({ scale: 1 }, defaultMask('blur'))).toBe(false)
    // A circle has room round it at any size.
    expect(canCast(clip('c', { solid: { color: '#123456', opacity: 1, version: 1, shape: { kind: 'circle' } } }, { scale: 1, scaleY: undefined }), photo, track)).toBe(true)
    // One this build does not know is drawn as the whole card.
    expect(canCast(clip('c', { solid: { color: '#123456', opacity: 1, version: 1, shape: { kind: 'heart' } as never } }, { scale: 1, scaleY: undefined }), photo, track)).toBe(false)
    // One that has a look keeps the row at any size, its strength at nought too: the look is drawn, and nowhere else changes it or takes it off.
    for (const look of [SHADOW, GLOW, { ...GLOW, opacity: 0 }]) expect(card({ scale: 1, x: 0.5 }, undefined, look)).toBe(true)
  })
})

describe('what fades a clip', () => {
  it('is its opacity, its keys, and a transition that fades or wipes it in: not one that only moves it', () => {
    expect(fades(clip('c'))).toBe(false)
    expect(fades(clip('c', {}, { opacity: 0.99 }))).toBe(true)
    expect(fades(clip('c', { keyframes: { opacity: [{ frame: 0, value: 1 }] } }))).toBe(true)
    expect(fades(clip('c', { keyframes: { opacity: [], zoom: [{ frame: 0, value: 2 }] } }))).toBe(false)
    for (const t of TRANSITIONS) {
      const filters = t.incoming?.({ duration: 0.5, canvasWidth: 1080, canvasHeight: 1920 }) ?? []
      expect(fades(clip('c', { transitionIn: { id: t.id, durationFrames: 10 } })), t.id).toBe(filters.some((f) => f.startsWith('fade=')))
    }
    // A wipe comes from the packs, which this list does not know.
    expect(fades(clip('c', { transitionIn: { id: 'some-pack-wipe', durationFrames: 10 } }))).toBe(true)
  })

  it('a transition brings only a fade, or a punch-in’s scale and crop: another kind of filter would have to be told to the shadow', () => {
    // plan.ts takes a scale or a crop for the clip's shape, and all else for what fades it.
    const brought = TRANSITIONS.flatMap((t) => (t.incoming?.({ duration: 0.5, canvasWidth: 1080, canvasHeight: 1920 }) ?? []).map((f) => f.split('=')[0]))
    expect(brought.length).toBeGreaterThan(4)
    expect([...new Set(brought)].sort()).toEqual(['crop', 'fade', 'scale'])
  })
})

describe('the clip’s share of its cast', () => {
  const pair = (next: Partial<Clip>): [Project, Clip] => {
    const first = clip('a', { duration: 40, shadow: SHADOW })
    return [project(first, clip('b', { start: 30, ...next })), first]
  }

  it('goes as the next clip on the track arrives, by the number that one fades in by', () => {
    const [p, first] = pair({ transitionIn: { id: 'dissolve', durationFrames: 10 } })
    const ctx = { duration: 1, canvasWidth: 1, canvasHeight: 1 }
    for (let frame = 0; frame < 40; frame++) {
      expect(castShare(p, first, frame), `${frame}`).toBeCloseTo(1 - previewAt(transitionById('dissolve'), (frame - 30) / 10, ctx).alpha, 9)
    }
    expect(castShare(p, first, 35)).toBe(0.5)
    expect(castShare(p, first, 60)).toBe(0)
  })

  it('and stays whole for a cut, for a clip on another track, and for one that does not reach it', () => {
    const transitionIn = { id: 'slide-left', durationFrames: 10 }
    expect(castShare(...pair({ transitionIn }), 35)).toBe(0.5)
    expect(castShare(...pair({}), 35)).toBe(1)
    expect(castShare(...pair({ transitionIn, trackId: 'v3' }), 35)).toBe(1)
    expect(castShare(...pair({ transitionIn, matteOnly: true }), 35)).toBe(1)
    expect(castShare(...pair({ transitionIn, start: 40 }), 45)).toBe(1)
    // The NEXT clip decides, not one after it.
    const [p, first] = pair({})
    expect(castShare({ ...p, clips: [...p.clips, clip('d', { start: 34, transitionIn })] }, first, 36)).toBe(1)
  })
})

describe('the export’s chain', () => {
  const HD = { width: 1080, height: 1920 }
  const box = { width: 600, height: 500 }

  it('is the measured one for the two as they start', () => {
    expect(shadowFilters(SHADOW, HD, box, null)).toEqual({
      cast:
        "pad=796:696:98:98:color=black@0,scale=100:88:flags=area,gblur=sigma=4.236:steps=6:planes=8,lutyuv=y=16:u=128:v=128:a='(val+0.5)*0.450',scale=796:696:flags=bilinear",
      cut: null,
      x: -98,
      y: -76
    })
    expect(shadowFilters(GLOW, HD, box, ['fade=x'])).toEqual({
      cast:
        "pad=924:824:162:162:color=black@0,scale=58:52:flags=area,gblur=sigma=3.518:steps=6:planes=8,lutyuv=y=132:u=188:v=93:a='255*0.900*(1-pow(1-(val+0.5)/255,2))',fade=x,scale=924:824:flags=bilinear",
      cut: "pad=924:824:162:162:color=black@0,lutyuv=a='255*(1-pow(val/255,4))'",
      x: -162,
      y: -162
    })
  })

  it('blurs on a smaller copy the softer it is, and only the alpha', () => {
    const chain = (blur: number): string => shadowFilters({ ...SHADOW, blur }, { width: 1000, height: 1000 }, box, null)!.cast
    const small = (blur: number): number => {
      const m = /^pad=(\d+):\d+:.*?scale=(\d+):/.exec(chain(blur))
      return m ? Math.round(Number(m[1]) / Number(m[2])) : 1
    }
    expect([0.002, 0.0029, 0.003, 0.006, 0.012, 0.024, 0.048, 0.1].map(small)).toEqual([1, 1, 2, 2, 4, 8, 16, 16])
    for (const blur of [0.001, 0.004, 0.03]) expect(chain(blur)).toMatch(/gblur=sigma=[\d.]+:steps=6:planes=8/)
    // Under half a pixel there is nothing to blur, and no room to make for it.
    expect(chain(0.0004)).toBe("lutyuv=y=16:u=128:v=128:a='(val+0.5)*0.450'")
  })

  it('makes room for the whole way down when the clip’s shape is laid back over its cast', () => {
    // A hard shadow, 108 pixels down: with no blur there is no margin, and `pad` cannot lay the shape above its own frame.
    const far: ClipShadow = { ...SHADOW, blur: 0, y: 0.1 }
    expect(shadowFilters(far, HD, box, null)).toMatchObject({ x: -0, y: 108, cut: null })
    const { cut, cast, x, y } = shadowFilters(far, HD, box, [])!
    expect(cut).toBe("pad=816:716:108:0:color=black@0,lutyuv=a='255*(1-pow(val/255,4))'")
    expect(cast).toBe("pad=816:716:108:108:color=black@0,lutyuv=y=16:u=128:v=128:a='(val+0.5)*0.450'")
    expect([x, y]).toEqual([-108, 0])
  })

  it('lies on even pixels, or the overlay puts it a pixel off its clip', () => {
    for (const side of [240, 338, 540, 721, 1080, 2160]) {
      for (const [blur, y] of [[0.03, 0.02], [0.05, 0], [0.004, 0.1], [0.1, 0.033], [0, 0.07]]) {
        for (const fade of [null, []]) {
          const made = shadowFilters({ ...SHADOW, blur, y }, { width: side, height: side * 2 }, box, fade)!
          expect([Math.abs(made.x % 2), Math.abs(made.y % 2)], `${side} ${blur} ${y}`).toEqual([0, 0])
          expect(made.cut ?? '').not.toMatch(/:-/)
        }
      }
    }
  })
})

describe('a clip bigger than one picture can be', () => {
  it('casts nothing, or ffmpeg refuses the whole export for its margin', () => {
    const uhd = { width: 2160, height: 3840 }
    expect(shadowFilters(GLOW, uhd, { width: 8640, height: 15360 }, null)).not.toBeNull()
    // Its own frame is still one ffmpeg takes: 16254 by 16254 ran, 16256 did not.
    expect(shadowFilters(GLOW, uhd, { width: 15600, height: 16400 }, null)).toBeNull()
    const huge = project(clip('c', dissolve, { scale: 4, scaleY: 4, rotation: 28 }))
    const shadowed = { ...huge, clips: huge.clips.map((c) => (c.id === 'c' ? { ...c, shadow: GLOW } : c)) }
    expect(graph(shadowed, { canvas: uhd })).toBe(graph(huge, { canvas: uhd }))
  })
})

/* ---------------------------------------------------------------- the graph */

const CAST = { 'as it is': {}, 'on footage': { assetId: 'film' }, 'a slide': { transitionIn: { id: 'slide-left', durationFrames: 10 } } }
const dissolve = { transitionIn: { id: 'dissolve', durationFrames: 10 } }
const wipe = { transitionIn: { id: 'sweep', durationFrames: 10 } }
const zoom = { transitionIn: { id: 'zoom-in', durationFrames: 10 } }
const keys = { keyframes: { opacity: [{ frame: 0, value: 0 }, { frame: 20, value: 1 }] } }
/** Every way a clip's shape goes to its cast, by the shapes and the fades it can have together. */
const KINDS: [string, Clip[]][] = [
  ...Object.entries(CAST).map(([name, more]): [string, Clip[]] => [name, [clip('c', more)]]),
  ['turned', [clip('c', {}, { rotation: 25 })]],
  ['rounded', [clip('c', { mask: reveal })]],
  ['a sticker', [clip('c', { assetId: 'sticker' })]],
  ['filled into a word', [clip('c', { matte: { clipId: 'word' } }), word]],
  ...(['dissolve', 'wipe', 'zoom', 'keys'] as const).flatMap((fade): [string, Clip[]][] => {
    const how = { dissolve, wipe, zoom, keys }[fade]
    return [
      [`${fade}`, [clip('c', how)]],
      [`${fade}, turned, 80 %`, [clip('c', how, { rotation: 25, opacity: 0.8 })]],
      [`${fade}, rounded`, [clip('c', { ...how, mask: reveal }, { rotation: 25 })]],
      [`${fade}, a blurred patch`, [clip('c', { ...how, mask: defaultMask('blur') })]],
      [`${fade}, a sticker`, [clip('c', { ...how, assetId: 'sticker' }, { rotation: 25 })]],
      [`${fade}, a sticker, rounded`, [clip('c', { ...how, assetId: 'sticker', mask: reveal })]],
      [`${fade}, filled into a word`, [clip('c', { ...how, matte: { clipId: 'word' } }), word]]
    ]
  })
]
const casting = (clips: Clip[], shadow: ClipShadow): Clip[] => clips.map((c) => (c.id === 'c' ? { ...c, shadow } : c))

/** The labels a graph makes and reads, an input's own (`[3:v]`) left out. Text in quotes holds none and may hold a `;`. */
function labels(text: string): { made: string[]; read: string[] } {
  const made: string[] = []
  const read: string[] = []
  for (const line of text.replace(/'[^']*'/g, 'q').split(';')) {
    const m = /^((?:\[[^\]]+\])*)(.*?)((?:\[[^\]]+\])*)$/.exec(line)!
    read.push(...(m[1].match(/[^[\]]+/g) ?? []).filter((l) => !/^\d+:/.test(l)))
    made.push(...(m[3].match(/[^[\]]+/g) ?? []))
  }
  return { made, read }
}

/** The graph with everything of the cast taken out of it again: its own lines, and the splits that fed them. */
function without(text: string): string {
  const quotes: string[] = []
  const lines = text.replace(/'[^']*'/g, (q) => `'${quotes.push(q) - 1}'`).split(';')
  let out: string[] = []
  let under: [string, string] | null = null
  for (const line of lines) {
    if (/\[u[abdek]\d+\]$/.test(line) && !/\[v\d+\]\[ua\d+\]$/.test(line)) continue
    // The shape's own way: what `cutTo` made for it, its labels ending in c.
    if (/\[(?:m[abom]|cs)\d+c(?:_\d+)?\]$/.test(line)) continue
    const laid = /^(\[[^\]]+\])\[ub\d+\].*(\[uc\d+\])$/.exec(line)
    if (laid) {
      under = [laid[2], laid[1]]
      continue
    }
    if (/^\[(mt|sh|ms)\d+\]split\[\1\d+a\]\[\1\d+b\]$/.test(line)) continue
    out.push(under ? line.replace(under[0], under[1]) : line)
  }
  out = out.map((line) => line.replace(/^(.*),split(\[v\d+\])\[ua\d+\]$/, '$1$2').replace(/\[(mt|sh|ms)(\d+)a\]/g, '[$1$2]'))
  let joined = out.join(';')
  // `…,split[cp1][cq1];[cp1]fade=…` was `…,fade=…`; with nothing to follow it, a null.
  joined = joined.replace(/split\[cp(\d+)\]\[cq\1\];\[cp\1\]/g, '')
  return joined.replace(/'(\d+)'/g, (_m, n) => quotes[Number(n)])
}

describe('the export’s graph', () => {
  it('with no shadow, or on a clip that casts none, is the same text', () => {
    const plain = graph(project(clip('c', dissolve), clip('t', { start: 60, adjustment: true })))
    expect(plain).not.toContain('gblur')
    expect(graph(project(clip('c', { ...dissolve, shadow: { ...SHADOW, opacity: 0 } }), clip('t', { start: 60, adjustment: true, shadow: GLOW })))).toBe(plain)
    expect(graph(project(clip('c', { ...dissolve, shadow: MARK as unknown as ClipShadow }), clip('t', { start: 60, adjustment: true })))).toBe(plain)
  })

  it.each(KINDS)('%s: the clip’s own picture is drawn by the very filters it is without one', (_name, clips) => {
    const plain = graph(project(...clips))
    for (const look of [SHADOW, GLOW]) {
      const text = graph(project(...casting(clips, look)))
      expect(text).not.toBe(plain)
      // A pass-through where a chain would have been empty is the one word that may stand there besides.
      expect(without(text).replace(/,null(?=[,[])/g, '').replace(/\]null,/g, ']')).toBe(plain.replace(/,null(?=[,[])/g, '').replace(/\]null,/g, ']'))
    }
  })

  it.each(KINDS)('%s: every label is made once and read once, a split shot’s too', (_name, clips) => {
    const [c, ...others] = casting(clips, GLOW)
    const halves = splitClip(c, 30)!
    for (const drawn of [[c], [halves[0], { ...halves[1], id: 'c2' }]]) {
      const { made, read } = labels(graph(project(...drawn, ...others)))
      expect(new Set(made).size).toBe(made.length)
      expect([...read, 'vout'].sort()).toEqual(made.filter((l) => l !== 'aout').sort())
    }
  })

  it('takes the shadow of a clip that is never seen through from its finished stream, and cuts nothing out of it', () => {
    for (const [name, more] of Object.entries(CAST)) {
      const text = graph(project(clip('c', { ...more, shadow: SHADOW })))
      expect(text, name).toMatch(/setpts=PTS-STARTPTS\+floor\([\d.]+\/TB\+0\.5\),split\[v1\]\[ua1\];/)
      expect(text, name).not.toContain('pow(val/255,4)')
    }
  })

  it('takes a fading clip’s before the fade, cuts its shape out, and fades what is left by the same filters', () => {
    const text = graph(project(clip('c', { ...dissolve, ...keys, shadow: GLOW }, { opacity: 0.5 })))
    const cast = /\[ua1\](.*?)\[ue1\]/.exec(text)![1]
    const picture = /\[cp1\](.*?)\[v1\]/.exec(text)![1]
    for (const by of ["geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(0.500*(", 'fade=t=in:st=0:d=0.3333:alpha=1']) {
      expect(cast).toContain(by)
      expect(picture).toContain(by)
    }
    // On its way to the shadow the shape goes through nothing at all.
    expect(text).toContain(';[cq1]split[ua1][uk1];')
    // The small copy is what fades: the enlarging comes after.
    expect(cast.lastIndexOf('flags=bilinear')).toBeGreaterThan(cast.lastIndexOf('fade='))
    expect(text).toMatch(/\[ue1\]\[ud1\]blend=c3_mode=multiply,setpts=[^;]*\[ub1\]/)
  })

  it.each([
    ['as it is', {}, []],
    ['a sticker', { assetId: 'sticker' }, []],
    ['rounded', { mask: reveal }, []],
    ['filled into a word', { matte: { clipId: 'word' } }, [word]]
  ] as [string, Partial<Clip>, Clip[]][])('takes the punch-in of a clip that zooms in along with its shape: %s', (_name, more, others) => {
    // A letterboxed picture grows over its bars: with the shape left small, its shadow showed through the rim.
    const text = graph(project(clip('c', { ...zoom, ...more, shadow: GLOW }, { fit: 'contain' }), ...others))
    const punch = transitionById('zoom-in')!.incoming!({ duration: 10 / 30, canvasWidth: 1080, canvasHeight: 1920 }).filter((f) => /^(scale|crop)=/.test(f))
    expect(punch.length).toBeGreaterThan(1)
    expect(text.split(punch.join(','))).toHaveLength(3)
  })

  it('takes a wiped clip’s before the wipe, and brings the shadow up over the wipe’s length', () => {
    const text = graph(project(clip('c', { ...wipe, mask: reveal, shadow: SHADOW }, { rotation: 20 })))
    const { made } = labels(text)
    expect(made).toContain('mk1')
    // The wipe cuts the picture alone; the mask cuts both, and the turn is on both.
    expect(text.match(/\[mk1\]blend/g)).toHaveLength(1)
    expect(text.match(/\[ms1[ab]\]blend/g)).toHaveLength(2)
    expect(text.match(/rotate=20\*PI/g)).toHaveLength(2)
    expect(/\[ua1\](.*?)\[ue1\]/.exec(text)![1]).toContain('fade=t=in:st=0:d=0.3333:alpha=1')
    expect(text.match(/fade=t=in/g)).toHaveLength(1)
  })

  it('takes the cast of the clip before away over the dissolve that comes in over it', () => {
    const text = graph(project(clip('c', { duration: 40, shadow: SHADOW }), clip('d', { start: 30, ...dissolve })))
    expect(text).toMatch(/flags=bilinear,fade=t=out:st=1\.000000:d=0\.333333:alpha=1\[ub1\]/)
    expect(text.match(/fade=t=out/g)).toHaveLength(1)
    // The clip itself stays whole.
    expect(text).toMatch(/split\[v1\]\[ua1\]/)
  })

  it('is laid under its clip and nothing else, at the clip’s own place', () => {
    const text = graph(project(clip('c', { shadow: SHADOW }, { x: 0.2 }), clip('d', { trackId: 'v3' })))
    const order = ['[ub1]overlay=', '[v1]overlay=', '[v2]overlay=']
    const at = order.map((o) => text.indexOf(o))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    const place = (label: string): number[] => /overlay=x='(.*?)':y='(.*?)'/.exec(text.slice(text.indexOf(`[${label}]overlay`)))!.slice(1, 3).map((e) => Number(new Function(`return ${e}`)()))
    const [x, y] = place('v1')
    const made = shadowFilters(SHADOW, { width: 1080, height: 1920 }, { width: 648, height: 768 }, null)!
    expect(place('ub1')).toEqual([x + made.x, y + made.y])
  })

  it('goes with a clip on the move, on the pixels that one is on', () => {
    const path = [{ frame: 0, x: -0.5, y: 0 }, { frame: 59, x: 0.5, y: 0.3 }]
    for (const more of [{ path }, { transitionIn: { id: 'slide-left', durationFrames: 10 } }]) {
      const text = graph(project(clip('c', { ...more, shadow: SHADOW })))
      const own = /\[v1\]overlay=x='([^']*)':y='([^']*)'/.exec(text)!
      const under = /\[ub1\]overlay=x='([^']*)':y='([^']*)'/.exec(text)!
      expect(under[1]).toBe(`st(0,${own[1]});2*floor(trunc(ld(0))/2)-98`)
      expect(under[2]).toBe(`st(0,${own[2]});2*floor(trunc(ld(0))/2)-76`)
    }
    // Not past the depth ffmpeg reads: a path of 90 points is nested 90 deep already.
    const long = Array.from({ length: 90 }, (_, i) => ({ frame: i, x: i / 90, y: 0 }))
    expect(graph(project(clip('c', { path: long, shadow: SHADOW })))).not.toContain('ld(0)')
  })

  it('is sized by the turned clip’s frame, and by the export’s canvas', () => {
    expect(graph(project(clip('c', { shadow: SHADOW }, { rotation: 90 })))).toContain('pad=964:844:98:98')
    expect(graph(project(clip('c', { shadow: SHADOW })), { canvas: { width: 540, height: 960 } })).toMatch(/pad=\d+:\d+:50:50:.*gblur=sigma=4\.236/)
  })

  it('holds no text of the project’s: a field full of filters is a number or a colour, or its start', () => {
    const hostile = { kind: 'glow', color: MARK, opacity: MARK, blur: MARK, y: MARK } as unknown as ClipShadow
    const text = graph(project(clip('c', { ...dissolve, shadow: hostile })))
    expect(text).not.toContain('PWNED')
    expect(text).toBe(graph(project(clip('c', { ...dissolve, shadow: GLOW }))))
  })
})
