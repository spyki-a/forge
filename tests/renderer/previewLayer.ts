import { vi } from 'vitest'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Clip, MediaAsset, Project } from '@shared/timeline'
import { clipEnd, emptyProject } from '@shared/timeline'
import { ASPECTS } from '@shared/render/aspect'
import { previewAt, type TransitionDef } from '@shared/transitions/registry'
import { valueAt } from '@shared/render/keyframes'

/*
 * The preview's draw of a frame's layers, run: the loop is cut out of
 * Preview.tsx by its text and called with the real modules it reads, on
 * canvases that write down what is drawn on them. The component itself needs a
 * window, and a check of its text cannot say in what order things land on the
 * picture, or how strong.
 */

/** One thing drawn, as it lands: `at` in the canvas's own pixels, before any turn. */
export interface Drawn {
  on: string
  what: string
  at: number[]
  /** The part of the picture it was taken from, when a part was named. */
  from: number[] | null
  alpha: number
  op: string
  filter: string
  /** Degrees the canvas is turned by. */
  turn: number
  /** The rectangle it is cut to, on the canvas: the last one set. */
  cut: number[] | null
}

/** One emptying of a canvas: which part, how big the canvas was, and how many draws of the list came before it. */
export interface Emptied {
  on: string
  at: number[]
  size: [number, number]
  after: number
}

const tidy = (v: number[]): number[] => v.map((n) => Number(n.toFixed(3)) + 0)

/** A page of recording canvases. `named` gives a canvas a name for the reports; the rest are numbered as they are made. */
export function recorder(): { drawn: Drawn[]; emptied: Emptied[]; canvas: (name?: string, width?: number, height?: number) => HTMLCanvasElement } {
  const drawn: Drawn[] = []
  const emptied: Emptied[] = []
  let made = 0
  const canvas = (name = `scratch-${made++}`, width = 0, height = 0): HTMLCanvasElement => {
    const self = { name, width, height } as { name: string; width: number; height: number; getContext?: unknown }
    let state = { scale: 1, x: 0, y: 0, turn: 0, cut: null as number[] | null, globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', fillStyle: '' }
    const saved: (typeof state)[] = []
    let path: number[] | null = null
    const place = (r: number[]): number[] => tidy([r[0] * state.scale + state.x, r[1] * state.scale + state.y, r[2] * state.scale, r[3] * state.scale])
    const add = (what: string, r: number[], from: number[] | null = null): void => {
      drawn.push({ on: name, what, at: place(r), from, alpha: Number(state.globalAlpha.toFixed(4)), op: state.globalCompositeOperation, filter: state.filter, turn: Number(((state.turn * 180) / Math.PI).toFixed(3)), cut: state.cut })
    }
    const ctx = {
      canvas: self,
      save: () => void saved.push({ ...state }),
      restore: () => void (state = saved.pop()!),
      setTransform: (a: number, _b: number, _c: number, _d: number, e: number, f: number) => void Object.assign(state, { scale: a, x: e, y: f, turn: 0 }),
      translate: (x: number, y: number) => void Object.assign(state, { x: state.x + x * state.scale, y: state.y + y * state.scale }),
      rotate: (by: number) => void (state.turn += by),
      beginPath: () => void (path = null),
      rect: (...r: number[]) => void (path = place(r)),
      roundRect: (...r: number[]) => void (path = place(r)),
      ellipse: (x: number, y: number, rx: number, ry: number) => void (path = place([x - rx, y - ry, rx * 2, ry * 2])),
      clip: () => void (state.cut = path),
      fill: () => void drawn.push({ on: name, what: 'shape', at: path!, from: null, alpha: state.globalAlpha, op: state.globalCompositeOperation, filter: state.filter, turn: 0, cut: state.cut }),
      clearRect: (...r: number[]) => void emptied.push({ on: name, at: place(r), size: [self.width, self.height], after: drawn.length }),
      fillRect: (...r: number[]) => add(`fill ${state.fillStyle}`, r),
      fillText: () => undefined,
      strokeRect: () => undefined,
      drawImage: (image: { name: string }, ...r: number[]) => add(image.name, r.length === 8 ? r.slice(4) : r.length === 4 ? r : [r[0], r[1], 0, 0], r.length === 8 ? tidy(r.slice(0, 4)) : null)
    }
    for (const key of ['globalAlpha', 'globalCompositeOperation', 'filter', 'fillStyle'] as const) {
      Object.defineProperty(ctx, key, { get: () => state[key], set: (v) => void Object.assign(state, { [key]: v }) })
    }
    self.getContext = () => ctx
    return self as unknown as HTMLCanvasElement
  }
  vi.stubGlobal('document', {
    createElement: () => canvas(),
    getElementById: () => ({ isConnected: true, setAttribute: () => undefined }),
    createElementNS: () => ({ setAttribute: () => undefined, style: {} }),
    body: { appendChild: () => undefined }
  })
  vi.stubGlobal('HTMLVideoElement', class {})
  return { drawn, emptied, canvas }
}

const source = readFileSync(join(process.cwd(), 'src/renderer/src/components/Preview.tsx'), 'utf8').replace(/\r\n/g, '\n')

/** The text from `start` up to `end`, both met exactly once from there. */
function slice(start: string, end: string): string {
  const parts = source.split(start)
  if (parts.length !== 2) throw new Error(`${parts.length - 1} of ${start}`)
  const stop = parts[1].indexOf(end)
  if (stop < 0) throw new Error(`no ${end}`)
  return start + parts[1].slice(0, stop)
}

const helper = (name: string): string => slice(`function ${name}(`, '\n}\n') + '\n}\n'

const LOOP = ts.transpileModule(
  ['fitTransform', 'coverTransform', 'insetRect', 'zoomedRect'].map(helper).join('') +
    'for (const layer of drawn) ' +
    slice('{\n        flushGradesBelow(', '      // Anything above every picture still applies.'),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }
).outputText

/** The names the loop reads from Preview.tsx's imports: every module it takes them from, whole. */
async function modules(): Promise<Record<string, unknown>> {
  const all = await Promise.all([
    import('@shared/render/plan'),
    import('@shared/render/path'),
    import('@shared/render/motion'),
    import('@shared/render/mask'),
    import('@shared/render/crop'),
    import('@shared/render/shadow'),
    import('../../src/renderer/src/wipe'),
    import('../../src/renderer/src/matte'),
    import('../../src/renderer/src/maskPreview'),
    import('../../src/renderer/src/stackedCrop'),
    import('../../src/renderer/src/shadowPreview')
  ])
  return Object.assign({}, ...all)
}

export const FRAME = { x: 10, y: 20, width: 270, height: 480 }
/** The part of the window the frame stands in. */
export const PANE = { x: 0, y: 0, width: 600, height: 520 }

export interface Scene {
  clips: Clip[]
  assets: MediaAsset[]
  playhead: number
  dpr?: number
  raw?: boolean
  parallax?: Project['parallax']
  transitions?: TransitionDef[]
  /** Files the page has not read yet. */
  unread?: string[]
  selected?: string
}

/** The frame at `playhead`, drawn; what landed on the picture and on every scratch canvas, in order. */
export async function drawnFrame({ clips, assets, playhead, dpr = 1, raw = false, parallax, transitions = [], unread = [], selected }: Scene): Promise<{ all: Drawn[]; picture: Drawn[]; emptied: Emptied[] }> {
  vi.resetModules()
  const { drawn: all, emptied, canvas } = recorder()
  const found = await modules()
  const project: Project = { ...emptyProject('Draw'), assets, clips, ...(parallax ? { parallax } : {}) }
  const { transitionById } = await import('@shared/transitions/registry')
  const main = canvas('picture', 1000, 1000)
  const ctx = main.getContext('2d') as unknown as { setTransform: (...v: number[]) => void; save: () => void }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.save()
  const file = (name: string): unknown => ({ name, complete: true, naturalWidth: 1 })
  const target = ASPECTS['9:16']
  const fps = project.settings.fps

  // As `layersAtFrame` gives them, off the same shared functions.
  const layers = clips
    .filter((c) => !c.matteOnly && playhead >= c.start && playhead < clipEnd(c))
    .map((clip) => {
      const asset = assets.find((a) => a.id === clip.assetId)!
      const into = playhead - clip.start
      const length = clip.transitionIn?.durationFrames ?? 0
      const def = clip.transitionIn ? (transitions.find((t) => t.id === clip.transitionIn!.id) ?? transitionById(clip.transitionIn.id)) : undefined
      const swept = length > 0 ? Math.max(0, Math.min(1, into / length)) : 1
      const shape = clip.matte ? clips.find((c) => c.id === clip.matte!.clipId) : undefined
      const bake = (found.parallaxBakeFor as (p: Project, c: Clip) => { layers: { file: string; depth: number }[]; width: number; height: number } | null)(project, clip)
      return {
        clip,
        asset,
        element: file(asset.path),
        transition: previewAt(def, swept, { duration: length / fps, canvasWidth: target.width, canvasHeight: target.height }),
        progress: into / clip.duration,
        elapsed: into / fps,
        keyed: {
          zoom: valueAt(clip.keyframes?.zoom ?? [], into, clip.duration, 1),
          rotation: valueAt(clip.keyframes?.rotation ?? [], into, clip.duration, 0),
          opacity: valueAt(clip.keyframes?.opacity ?? [], into, clip.duration, 1)
        },
        ...(bake ? { planes: bake.layers.map((l) => ({ element: file(l.file), depth: l.depth, width: bake.width, height: bake.height })) } : {}),
        ...(shape ? { matteClip: shape, matteElement: file('word') } : {}),
        ...(def?.mask && into < length ? { wipe: { mask: file(def.mask), progress: swept } } : {})
      }
    })

  const names = {
    ...found,
    ctx,
    project,
    drawn: layers,
    raw,
    dpr,
    frame: FRAME,
    rightBox: PANE,
    selectedClipId: selected ?? null,
    aspect: '9:16',
    ASPECTS,
    playhead,
    fps,
    naturalW: 16,
    naturalH: 9,
    trackOrder: new Map(),
    flushGradesBelow: () => undefined,
    repaint: () => undefined,
    unplayable: {},
    elementReady: () => true,
    ready: (layer: { element: { name: string } }) => !unread.includes(layer.element.name),
    coversClip: () => false,
    unplayableKey: () => '',
    CANNOT_PREVIEW: '',
    textPreviewCanvas: () => file('word'),
    // A grade is the grade's own tests' business (chromaKey.test.ts): here a graded picture is named as one.
    gradedSource: (element: { name: string }) => ({ ...element, name: `graded ${element.name}` }),
    picture: (layer: { element: { name: string } }) => (raw ? layer.element : { ...layer.element, name: `graded ${layer.element.name}` }),
    cutOf: (layer: { clip: Clip }, size: { width: number; height: number }) => ({ crop: layer.clip.crop ?? { x: 0, y: 0, ...size } })
  }
  // Strict, so a name the loop reads and this does not hand it stops the test by name.
  new Function(...Object.keys(names), `'use strict';\n${LOOP}`)(...Object.values(names))
  return { all, picture: all.filter((d) => d.on === 'picture'), emptied }
}
