import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MediaAsset } from '@shared/timeline'
import { DEFAULT_CAROUSEL } from '@shared/render/carousel'
import { ringOutlines } from '@shared/render/carouselSketch'
import { cardOf, cardsOf, chosenIn, fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The Card ring tile (UI round 1, Build 3), run over cardRunner.ts's hooks and
 * the real store: where the photographs come from, the button, then one card
 * that is a sketch of the ring. The sketch's geometry is held to three.js's in
 * tests/carouselSketch.test.ts; node has no canvas, so its ink is recorded here.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
// SourceLine reads the store with its hook, which is the real React's.
vi.mock('../../src/renderer/src/store', async (original) => {
  const real = await original<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  type State = ReturnType<typeof store.getState>
  return { ...real, useEditor: Object.assign((select: (s: State) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/carouselCanvas', async (original) => ({
  ...(await original<typeof import('../../src/renderer/src/carouselCanvas')>()),
  bakeCarouselSequence: async (_spec: unknown, clipId: string) => ({ pattern: `/drawn/${clipId}/%05d.png`, frames: 167 })
}))

const { useEditor } = await import('../../src/renderer/src/store')
const { CardRingPanel } = await import('../../src/renderer/src/components/shelf/panels')

const photo = (id: string): MediaAsset => ({
  id, path: `/p/${id}.jpg`, name: `${id}.jpg`, kind: 'image', durationFrames: 150, width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
})
const state = () => useEditor.getState()
const withPhotos = (...ids: string[]): void => useEditor.setState((s) => ({ project: { ...s.project, assets: ids.map(photo) } }))
const rings = () => state().project.clips.map((c) => c.carousel)
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const mounted = (): Mounted => mountTree(createElement(CardRingPanel))
const buttonCalled = (m: Mounted, words: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && !('data-card' in el.props) && wordsOf(el.props.children).trim() === words)
  expect(found, words).toHaveLength(1)
  return found[0]
}
const add = (m: Mounted): void => fire(m, buttonCalled(m, '+ Card ring'), 'onClick')

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Card ring tile', () => {
  it('shows where the photographs come from, then the button, then its one card, chosen, and no line on choosing', () => {
    const m = mounted()
    const all = m.all()
    const source = all.filter((el) => el.props['data-source-line'] === 'card-ring')
    expect(source).toHaveLength(1)
    const button = buttonCalled(m, '+ Card ring')
    const card = cardOf(m, 'ring')
    expect(all.indexOf(source[0])).toBeLessThan(all.indexOf(button))
    expect(all.indexOf(button)).toBeLessThan(all.indexOf(card))
    // The source block's own button is over the Add button, too.
    expect(all.indexOf(buttonCalled(m, 'Upload a file'))).toBeLessThan(all.indexOf(button))

    expect(cardsOf(m)).toHaveLength(1)
    expect(chosenIn(m)).toEqual(['ring'])
    expect(wordsOf(card)).toBe('Card ring')
    expect(card.props.title).toBe('Card ring')
    expect(all.filter((el) => el.props.role === 'radiogroup').map((el) => el.props['aria-label'])).toEqual(['Ring designs'])
    expect(all.filter((el) => el.type === 'p').map((el) => wordsOf(el))).toEqual([
      'Your photographs on a rotating ring, in 3D. It uses the first twelve photos in Upload.'
    ])
  })

  it('pressing the card adds nothing; the button then adds one ring of the photographs, at the playhead, in one step', async () => {
    withPhotos('a', 'b', 'c', 'd')
    useEditor.setState({ playhead: 12 })
    const before = state().project
    const steps = state().past.length
    const m = mounted()
    fire(m, cardOf(m, 'ring'), 'onClick')
    await settle()
    expect(chosenIn(m)).toEqual(['ring'])
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(steps)

    const over = (): string => wordsOf(m.all().filter((el) => 'data-source-line' in el.props))
    const line = over()
    expect(line).toContain('all 4 photos in Upload')
    add(m)
    await settle()
    m.render()
    // The ring's own picture is no photograph: what is over the button is as it was, so the button stays under the pointer.
    expect(over()).toBe(line)
    // Today's ring, with nothing about a design in it.
    expect(rings()).toEqual([{ ...DEFAULT_CAROUSEL, assetIds: ['a', 'b', 'c', 'd'], cards: 4 }])
    expect(state().project.clips[0].start).toBe(12)
    expect(state().past).toHaveLength(steps + 1)
  })

  it('a double-click on the card adds the same ring', async () => {
    withPhotos('a', 'b', 'c')
    const m = mounted()
    fire(m, cardOf(m, 'ring'), 'onDoubleClick')
    await settle()
    expect(rings()).toEqual([{ ...DEFAULT_CAROUSEL, assetIds: ['a', 'b', 'c'], cards: 3 }])
  })

  it('gives the store’s action the track and the playhead and nothing more', async () => {
    const asked: unknown[][] = []
    useEditor.setState({
      playhead: 7,
      addCarouselClip: async (...what: unknown[]) => {
        asked.push(what)
        return null
      }
    })
    const m = mounted()
    add(m)
    await settle()
    const video = state().project.tracks.filter((t) => t.kind === 'video' && !t.locked)
    expect(asked).toEqual([[video.at(-1)!.id, 7]])
  })

  it('with no photograph it adds nothing and says today’s notice', async () => {
    const said: unknown[][] = []
    useEditor.setState({ notify: (...what: unknown[]) => void said.push(what) })
    const m = mounted()
    add(m)
    await settle()
    expect(rings()).toEqual([])
    expect(said).toEqual([['Import a photograph first — a card ring is made of your pictures', 'info']])
  })
})

/* -------------------------------------------------------------- the picture */

interface Stroke {
  points: [number, number][]
  alpha: number
  fill: string
  edge: string
}

/** The sketch drawn on a card of this size, card by card. */
function drawnAt(width: number, height: number): { strokes: Stroke[]; canvas: El } {
  const strokes: Stroke[] = []
  vi.stubGlobal('window', { devicePixelRatio: 1, forge: {} })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private readonly tell: (records: unknown[]) => void) {}
    observe(): void {
      this.tell([{ isIntersecting: true }])
    }
    disconnect(): void {}
  })
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    disconnect(): void {}
  })
  const m = mountTree(createElement(CardRingPanel), (el) => {
    if (el.type !== 'canvas') return null
    let path: [number, number][] = []
    let filled = ''
    const ctx = {
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      setTransform: () => undefined,
      clearRect: () => undefined,
      beginPath: () => (path = []),
      moveTo: (x: number, y: number) => path.push([x, y]),
      lineTo: (x: number, y: number) => path.push([x, y]),
      closePath: () => undefined,
      fill: () => (filled = ctx.fillStyle),
      stroke: () => strokes.push({ points: path, alpha: ctx.globalAlpha, fill: filled, edge: ctx.strokeStyle })
    }
    return { clientWidth: width, clientHeight: height, closest: () => null, getContext: () => ctx }
  })
  const canvases = m.all().filter((el) => el.type === 'canvas')
  expect(canvases).toHaveLength(1)
  m.unmount()
  return { strokes, canvas: canvases[0] }
}

describe('the ring’s picture', () => {
  it('is the default ring at its first moment, far to near and faded to the back, in plain colours with a white edge', () => {
    const { strokes, canvas } = drawnAt(100, 75)
    const outlines = ringOutlines(DEFAULT_CAROUSEL, 0, 100, 75)
    expect(strokes).toHaveLength(DEFAULT_CAROUSEL.cards)
    // One enlargement for every corner, about the middle of the card.
    const zoom = (strokes[0].points[0][0] - 50) / (outlines[0].points[0][0] - 50)
    strokes.forEach(({ points, alpha, fill, edge }, i) => {
      expect(alpha, `card ${i}`).toBeCloseTo(0.25 + 0.75 * outlines[i].facing, 9)
      expect(fill).toMatch(/^#[0-9a-f]{6}$/)
      expect(fill).not.toBe('#ffffff')
      expect(edge).toBe('#ffffff')
      expect(points).toHaveLength(4)
      points.forEach(([x, y], corner) => {
        expect(x).toBeCloseTo(50 + (outlines[i].points[corner][0] - 50) * zoom, 9)
        expect(y).toBeCloseTo(37.5 + (outlines[i].points[corner][1] - 37.5) * zoom, 9)
      })
    })
    // The front card is not lost in the ones beside it.
    expect(new Set(strokes.slice(-3).map((s) => s.fill)).size).toBe(3)

    expect(String(canvas.props.className).split(' ')).toEqual(expect.arrayContaining(['bg-stage', 'pointer-events-none']))
    expect(canvas.props.draggable).toBe(false)
  })

  it('fills the card and is not cut off by it', () => {
    for (const [width, height] of [[88, 66], [100, 75], [180, 135]]) {
      const at = drawnAt(width, height).strokes.flatMap((s) => s.points)
      const xs = at.map(([x]) => x)
      const ys = at.map(([, y]) => y)
      // A white edge is drawn half outside its line.
      expect(Math.min(...xs)).toBeGreaterThan(0.5)
      expect(Math.max(...xs)).toBeLessThan(width - 0.5)
      expect(Math.min(...ys)).toBeGreaterThan(0.5)
      expect(Math.max(...ys)).toBeLessThan(height - 0.5)
      expect((Math.max(...xs) - Math.min(...xs)) / width).toBeGreaterThan(0.85)
    }
  })

  it('is drawn with no WebGL: neither the tile nor the sketch imports the ring’s renderer or three.js', () => {
    const root = resolve(__dirname, '../..')
    const importsOf = (path: string): string[] => {
      const text = readFileSync(resolve(root, path), 'utf8')
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
      const from: string[] = []
      const visit = (node: ts.Node): void => {
        const at =
          ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
            ? node.moduleSpecifier
            : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
              ? node.arguments[0]
              : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
                ? node.argument.literal
                : undefined
        if (at) from.push(ts.isStringLiteral(at) ? at.text : at.getText(file))
        ts.forEachChild(node, visit)
      }
      visit(file)
      // Every line that starts an import is one of those read.
      expect(from.length, path).toBeGreaterThanOrEqual([...text.matchAll(/^import\b/gm)].length)
      return from
    }
    const panels = importsOf('src/renderer/src/components/shelf/panels.tsx')
    const sketch = importsOf('src/shared/render/carouselSketch.ts')
    expect(panels).toContain('@shared/render/carouselSketch')
    expect(sketch).toEqual(['./carousel'])
    for (const from of [...panels, ...sketch]) expect(from).not.toMatch(/(^|\/)(carouselCanvas|threeShared|three)(\/|$)/)
  })
})
