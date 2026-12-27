import { describe, expect, it } from 'vitest'
import { designOf, LAYOUTS, frameShape, type Layout } from '@shared/posters/layouts'
import { lightOf, contrast, cutsShown, placePoster, TOO_LONG, WHY, type PlacedPart, type PlacedPoster, type Placing } from '@shared/posters/place'
import { SMALL_FACE } from '@shared/posters/letters'
import type { CutFacts } from '@shared/cutout'
import type { BigWords, PosterLook } from '@shared/posters/types'
import { bigWord, wordsOf } from '@shared/posters/words'
import { fontPxOf, layoutText } from '@shared/render/textLayout'
import { clipBox } from '@shared/render/plan'
import type { Clip } from '@shared/timeline'
import { known, LOOK, LOOKS, measure, PICTURES, SQUARE, TALL, WIDE, type PictureName } from './fixtures/posters'

/*
 * One poster, placed (src/shared/posters/place.ts): every layout, at every
 * shape of video, with pictures of the kinds real people bring, checked by
 * arithmetic of this file's own.
 */
const CANVASES = [TALL, SQUARE, WIDE, { width: 720, height: 1280 }, { width: 1080, height: 1350 }]
const DESIGNS = LAYOUTS.flatMap((l) => l.colours.map((_, i) => `${l.id}.${i}`))
const NAMES = Object.keys(PICTURES) as PictureName[]

/** Lines of 1 to 11 words, with the big one first, in the middle and last, and one of each kind. */
const LINES: [string, BigWords?][] = [
  ['Stop'],
  ['3dit', { from: 0, count: 1 }],
  ['Slow down'],
  ['Nobody waits for slow', { from: 3, count: 1 }],
  ['Free shipping on every order'],
  ['Your first three seconds decide everything', { from: 3, count: 1 }],
  ['i was working on this cool project'],
  ['Do not post another reel before you have watched this one', { from: 3, count: 2 }],
  ['Is your first cut too long?'],
  ['“He cried before she did”'],
  ['No making charges this whole week'],
  ['50% off till Sunday'],
  ['We shot 1,999 weddings last year', { from: 2, count: 1 }],
  ['Weddings end. Photos stay.'],
  ['No machines, no mirrors, no nonsense', { from: 1, count: 3 }],
  ['Good evening Jaipur, Quiet please', { from: 2, count: 3 }],
  ['Flour, water, salt and time'],
  ['Flour, water, butter, salt', { from: 0, count: 2 }],
  ['Book your date before June'],
  ['ఈ వారం మాత్రమే ఉచితం'],
  ['आपकी शादी की हर याद']
]

const placed = (line: string, design: string, names: PictureName[], canvas = TALL, big?: BigWords, look: PosterLook = LOOK): Placing =>
  placePoster({ line, big: big ?? bigWord(line)!, design, pictures: names.map(known), look, canvas, measure })
const picturesFor = (layout: Layout): PictureName[][] => (layout.pictures === 0 ? [[]] : layout.pictures === 1 ? NAMES.map((n) => [n]) : NAMES.map((n) => [n, 'bust', 'figure']))

interface Made {
  what: string
  line: string
  poster: PlacedPoster
  names: PictureName[]
  W: number
  H: number
}
const all: Made[] = []
for (const canvas of CANVASES) {
  for (const [line, big] of LINES) {
    for (const design of DESIGNS) {
      for (const names of picturesFor(designOf(design)!.layout)) {
        const got = placed(line, design, names, canvas, big)
        if (got.ok) all.push({ what: `${design} ${names.join('+')} ${canvas.width}x${canvas.height} "${line}"`, line, poster: got.poster, names, W: canvas.width, H: canvas.height })
      }
    }
  }
}
const layoutOf = (m: Made): string => m.poster.layout.id
const texts = (m: Made): PlacedPart[] => m.poster.parts.filter((p) => p.text)
/** The corners of a part's box, turned. */
const corners = ({ box, turn }: PlacedPart): [number, number][] => {
  const a = (turn * Math.PI) / 180
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2]
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const [x, y] = [(i * box.w) / 2, (j * box.h) / 2]
    return [cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]
  })
}
/** What is wrong in the posters `check` is given, by name; the first few are enough to read. */
const wrong = (check: (m: Made) => string | null): string[] => all.flatMap((m) => check(m) ?? []).slice(0, 8)

describe('every layout, at every shape, with real people\'s pictures', () => {
  it('is asked of thousands of posters, and each layout is among them at each shape', () => {
    expect(all.length).toBeGreaterThan(5000)
    for (const layout of LAYOUTS) for (const { width: W, height: H } of [TALL, SQUARE, WIDE]) expect(all.some((m) => layoutOf(m) === layout.id && m.W === W && m.H === H), `${layout.id} at ${W}x${H}`).toBe(true)
  })

  it('every typed word is on the poster, once and in order', () => {
    const letters = (text: string): string => wordsOf(text).join('').replace(/["“‘']/g, '“')
    expect(wrong((m) => {
      const order = ['mark', 'lead', 'big', 'tail']
      const said = texts(m).map((p) => ({ at: order.indexOf(p.part === 'shape' ? 'mark' : p.part), text: p.text!.content }))
      const mark = said.find((s) => s.at === 0)?.text ?? ''
      const rest = said.filter((s) => s.at > 0).sort((a, b) => a.at - b.at).map((s) => s.text).join(' ')
      const line = letters(m.line)
      const drawn = letters(rest)
      // A ? leaves the end of the line, a quote mark its beginning.
      const got = mark === '?' ? drawn.replace(/(“*)$/, '?$1') : mark + drawn
      return got === line ? null : `${m.what}: ${got}`
    })).toEqual([])
  })

  it('the big words are at least two and a half times the small ones, by the letters as they will be drawn', () => {
    const capital = (p: PlacedPart, H: number): number => measure('H', p.text!).up * fontPxOf(p.text!, H)
    expect(wrong((m) => {
      if (m.poster.layout.tall.words.kind === 'halves') return null
      const big = texts(m).filter((p) => p.part === 'big')
      const small = texts(m).filter((p) => p.part === 'lead' || p.part === 'tail')
      const ratio = Math.min(...big.map((p) => capital(p, m.H))) / Math.max(0.001, ...small.map((p) => capital(p, m.H)))
      return ratio >= 2.499 ? null : `${m.what}: ${ratio.toFixed(2)}`
    })).toEqual([])
  })

  it('no letter leaves the frame, and no two lines of words touch', () => {
    expect(wrong((m) => {
      const words = texts(m).filter((p) => p.part !== 'shape')
      for (const p of words) for (const [x, y] of corners(p)) if (x < 0.02 * m.W || x > 0.985 * m.W || y < 0.03 * m.H || y > 0.975 * m.H) return `${m.what}: ${p.part} at ${Math.round(x)},${Math.round(y)}`
      for (const [i, a] of words.entries()) {
        for (const b of words.slice(i + 1)) {
          // Turned words are turned together: their upright distance is what was laid.
          const [cx, cy] = [a.box.x + a.box.w / 2 - b.box.x - b.box.w / 2, a.box.y + a.box.h / 2 - b.box.y - b.box.h / 2]
          const t = (-a.turn * Math.PI) / 180
          const [dx, dy] = [Math.abs(cx * Math.cos(t) - cy * Math.sin(t)), Math.abs(cx * Math.sin(t) + cy * Math.cos(t))]
          if (dx < (a.box.w + b.box.w) / 2 - 1 && dy < (a.box.h + b.box.h) / 2 - 1) return `${m.what}: ${a.part} on ${b.part}`
        }
      }
      return null
    })).toEqual([])
  })

  it('the painter sets the letters where they were measured to stand, and breaks no row by itself', () => {
    expect(wrong((m) => {
      for (const p of texts(m)) {
        const spec = { ...p.text!, version: 1 }
        const at = layoutText(spec, m.W, m.H)
        const face = p.text!
        const rows = face.content.split('\n').map((row) => measure(row, face))
        const wide = Math.max(...rows.map((r) => r.width)) * at.fontPx
        if (wide > m.W - 2 * at.marginX + 1) return `${m.what}: ${p.part} is ${Math.round(wide)} wide in ${m.W - 2 * at.marginX}`
        // The box is the ink's: its left side, and the top of the first row of the big letters.
        const left = at.anchor === 'middle' ? at.x - ((rows[0].width - face.tracking) * at.fontPx) / 2 : at.x + Math.min(...rows.map((r) => r.left)) * at.fontPx
        const top = at.firstBaseline - rows[0].up * at.fontPx
        const box = unturned(p, m)
        if (at.anchor !== 'middle' && Math.abs(left - box.x) > 0.02 * m.W) return `${m.what}: ${p.part} begins at ${Math.round(left)}, not ${Math.round(box.x)}`
        if (p.part === 'big' && Math.abs(top - box.y) > 3) return `${m.what}: the big word's top is at ${Math.round(top)}, not ${Math.round(box.y)}`
      }
      return null
    })).toEqual([])
  })

  it('small words are drawn as wide as their place says, and never too small for a phone', () => {
    expect(wrong((m) => {
      for (const p of texts(m)) {
        if (!(p.part === 'lead' || p.part === 'tail') || p.text!.font !== SMALL_FACE.font) continue
        const px = fontPxOf(p.text!, m.H)
        if (px < 0.034 * Math.min(m.W, m.H) - 1) return `${m.what}: ${p.part} at ${px}`
        // the canvas draws small letters wider than large ones
        const drawn = Math.max(...p.text!.content.split('\n').map((row) => measure(row, p.text!, (px * 1080) / Math.min(m.W, m.H)).width)) * px
        if (Math.abs(drawn - p.box.w) > 0.004 * m.W) return `${m.what}: ${p.part} is ${Math.round(drawn)} wide in a place of ${Math.round(p.box.w)}`
      }
      return null
    })).toEqual([])
  })

  it('no comma and no tail of a Q hangs into the row under it', () => {
    const deep = (text: string): boolean => wrong((m) => {
      for (const p of texts(m)) {
        const rows = p.text!.content.split('\n')
        if (!p.text!.uppercase || rows.length < 2 || !rows.some((row) => row.includes(text))) continue
        const px = fontPxOf(p.text!, m.H)
        rows.slice(1).forEach((row, i) => {
          const gap = p.text!.leading! * px - (measure(rows[i], p.text!).down + measure(row, p.text!).up) * px
          if (gap < 0.05 * px) throw new Error(`${m.what}: ${rows[i]} hangs ${Math.round(-gap)} into ${row}`)
        })
      }
      // and where each row is a card of its own
      const cards = texts(m).filter((p) => p.text!.uppercase && p.part !== 'shape').sort((a, b) => a.box.y - b.box.y)
      if (m.poster.layout.tall.words.kind === 'wall') {
        cards.slice(1).forEach((p, i) => {
          const above = cards[i]
          const px = fontPxOf(above.text!, m.H)
          const row = above.text!.content.split('\n').at(-1)!
          if (row.includes(text) && above.box.y + above.box.h + (measure(row, above.text!).down + 0.05) * px > p.box.y) throw new Error(`${m.what}: ${row} hangs into ${p.text!.content}`)
        })
      }
      return null
    }).length === 0
    expect(measure(',', { font: 'Anton', weight: 400, tracking: 0, uppercase: true }).down).toBeGreaterThan(0.1)
    expect(deep(',')).toBe(true)
  })

  it('the words it says are big are the ones that are set big', () => {
    expect(wrong((m) => {
      if (m.poster.layout.tall.words.kind === 'halves') return null
      const { from, count } = m.poster.big
      const bare = (text: string): string => text.replace(/[?“”"]/g, '').replace(/[.,;:]+$/, '')
      const set = texts(m).filter((p) => p.part === 'big').map((p) => p.text!.content.replaceAll('\n', ' ')).join(' ')
      return bare(set) === bare(wordsOf(m.line).slice(from, from + count).join(' ')) ? null : `${m.what}: ${set}`
    })).toEqual([])
  })

  it('a poster is never more than nine clips, one on a lane', () => {
    expect(Math.max(...all.map((m) => m.poster.parts.length))).toBe(9)
  })
})

/** A text's box before its card was turned about the big words' middle. */
function unturned(p: PlacedPart, m: Made): PlacedPart['box'] {
  if (!p.turn) return p.box
  const { transform: t, box } = p
  // The card turned about its own middle and moved: taken back.
  const [mx, my] = [m.W / 2 + (t.x * m.W) / 2, m.H / 2 + (t.y * m.H) / 2]
  const a = (-p.turn * Math.PI) / 180
  const [dx, dy] = [box.x + box.w / 2 - mx, box.y + box.h / 2 - my]
  return { ...box, x: m.W / 2 + dx * Math.cos(a) - dy * Math.sin(a) - box.w / 2, y: m.H / 2 + dx * Math.sin(a) + dy * Math.cos(a) - box.h / 2 }
}

/* ------------------------------------------------- pictures of real people */

interface Edge {
  x0: number
  y0: number
  x1: number
  y1: number
}
/** Where the picture's own sides cut what is in it, on the canvas: from the facts and the printed part alone, not from what the code says of itself. */
function cutEdges(p: PlacedPart, name: PictureName): Edge[] {
  const f: CutFacts = PICTURES[name]
  const { box } = p.print!
  const { x, y, w, h } = p.box
  const atX = (v: number): number => x + ((v - box.x) / box.width) * w
  const out: Edge[] = []
  const near = 0.01
  if (f.edges.left && box.x < near) out.push({ x0: x, y0: y, x1: x, y1: y + h })
  if (f.edges.right && box.x + box.width > 1 - near) out.push({ x0: x + w, y0: y, x1: x + w, y1: y + h })
  if (f.edges.foot && box.y + box.height > 1 - near) out.push({ x0: x, y0: y + h, x1: x + w, y1: y + h })
  if (f.edges.top && box.y < near && f.topSpan) out.push({ x0: Math.max(x, atX(f.topSpan[0])), y0: y, x1: Math.min(x + w, atX(f.topSpan[1])), y1: y })
  // Printing less than the subject cuts it too.
  if (box.x > f.box.x + near) out.push({ x0: x, y0: y, x1: x, y1: y + h })
  if (box.x + box.width < f.box.x + f.box.width - near) out.push({ x0: x + w, y0: y, x1: x + w, y1: y + h })
  if (box.y > f.box.y + near) out.push({ x0: x, y0: y, x1: x + w, y1: y })
  if (box.y + box.height < f.box.y + f.box.height - near) out.push({ x0: x, y0: y + h, x1: x + w, y1: y + h })
  return out
}

/** Where each way in has a part `f` frames after it began, out of eight: the slides' own curve. */
const away = (comes: PlacedPart['comes'], f: number, sheet: 'left' | 'up', m: Made): [number, number] => {
  const rest = (1 - Math.min(1, f / 8)) ** 2
  const to = comes === 'sheet' ? { left: [1, 0], up: [0, 1] }[sheet] : { below: [0, 1], above: [0, -1], cut: [0, 0] }[comes]
  return [to[0] * rest * m.W, to[1] * rest * m.H]
}
const hides = (over: PlacedPart, x: number, y: number): boolean => {
  if (over.card?.shape) return false
  const { box } = over
  return x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h
}

describe('pictures of real people', () => {
  /** The ones cut out; a picture printed whole has four straight sides on purpose. */
  const cut = all.filter((m) => m.poster.layout.pictures === 1 && m.poster.prints[0].cut !== 'whole')

  it('are among the posters: a couple, a close selfie, a figure from head to shoes, a side cut, a head the photo cut', () => {
    for (const name of ['couple', 'pair', 'selfie', 'hung', 'figure', 'side', 'sideRight', 'across'] as const) expect(cut.filter((m) => m.names[0] === name).length, name).toBeGreaterThan(40)
    expect(all.some((m) => m.names[0] === 'close' && m.poster.layout.pictures === 1)).toBe(true)
  })

  it('a straight cut is never free in the frame: not at rest, and on no frame of its way in', () => {
    const seen: string[] = []
    for (const m of cut) {
      const at = m.poster.parts.findIndex((p) => p.print)
      const picture = m.poster.parts[at]
      for (const edge of cutEdges(picture, m.names[0])) {
        for (const sheet of ['left', 'up'] as const) {
          for (let f = 0; f <= 8; f++) {
            const [dx, dy] = away(picture.comes, f, sheet, m)
            for (let k = 0; k <= 10; k++) {
              const x = edge.x0 + ((edge.x1 - edge.x0) * k) / 10 + dx
              const y = edge.y0 + ((edge.y1 - edge.y0) * k) / 10 + dy
              if (x <= 1 || x >= m.W - 1 || y <= 1 || y >= m.H - 1) continue
              const over = (part: PlacedPart): boolean => {
                const [ox, oy] = away(part.comes, f, sheet, m)
                return hides(part, x - ox, y - oy)
              }
              // Letters are no card: between two of them the edge shows, unless what stands behind it is as dark as the print.
              const dark = m.poster.parts.slice(0, at).filter((part) => {
                const [ox, oy] = away(part.comes, f, sheet, m)
                const { box: b, card } = part
                if (card?.shape && card.shape.kind !== 'circle') return false
                return card?.shape ? Math.hypot(x - ox - b.x - b.w / 2, y - oy - b.y - b.h / 2) <= b.w / 2 : x - ox >= b.x && x - ox <= b.x + b.w && y - oy >= b.y && y - oy <= b.y + b.h
              }).at(-1)?.card?.color === LOOK.ink
              // The big words come later than the rest, unless they are said to be there from the first frame.
              const covered = m.poster.parts.slice(at + 1).some((part) => over(part) && (!!part.card || (part.part === 'big' && part.when === 'first' && dark)))
              if (!covered) seen.push(`${m.what}, frame ${f}, ${sheet}: at ${Math.round(x)},${Math.round(y)}`)
            }
          }
        }
      }
    }
    expect([...new Set(seen.map((s) => s.split(',')[0]))].slice(0, 8)).toEqual([])
  })

  it('no head is cut or covered, and two people are both there', () => {
    const seen: string[] = []
    for (const m of all) {
      m.poster.parts.forEach((p, i) => {
        if (!p.print || !('asset' in p.print.picture)) return
        const f = PICTURES[p.print.picture.asset.slice(6) as PictureName]
        for (const h of f.heads) {
          const { box } = p.print!
          const X = (v: number): number => p.box.x + ((v - box.x) / box.width) * p.box.w
          const Y = (v: number): number => p.box.y + ((v - box.y) / box.height) * p.box.h
          const [x0, x1, y0, y1] = [X(h.x - h.width / 2), X(h.x + h.width / 2), Y(h.top), Y(h.foot)]
          const [w, tall] = [x1 - x0, y1 - y0]
          const inside = box.x <= h.x - h.width / 2 + 0.02 && box.x + box.width >= h.x + h.width / 2 - 0.02 && box.y <= h.top + 0.02 && box.y + box.height >= h.foot - 0.02
          const onFrame = x0 > -0.05 * w && x1 < m.W + 0.05 * w && y1 < m.H + 2 && (f.edges.top || y0 > -2)
          if (!inside || !onFrame) seen.push(`${m.what}: cut`)
          for (const over of m.poster.parts.slice(i + 1)) {
            const word = over.part === 'big'
            if (!(over.part === 'over' || word) || over.box.x >= x1 || over.box.x + over.box.w <= x0) continue
            const lies = Math.min(y1, over.box.y + over.box.h) - Math.max(y0, over.box.y)
            // The big word may lie on the hair. Nothing lies on a face.
            if (lies > (word ? 0.35 : 0.02) * tall && over.box.y < y1) seen.push(`${m.what}: ${over.part} covers ${(lies / tall).toFixed(2)}`)
          }
        }
      })
    }
    expect(seen.slice(0, 8)).toEqual([])
  })

  it('the circle behind a head is behind it, wherever in the photo the person is, and the big word at one', () => {
    const rounds = cut.filter((m) => layoutOf(m) === 'front' && PICTURES[m.names[0]].heads.length > 0)
    for (const name of ['aside', 'apart', 'couple', 'child'] as const) expect(rounds.some((m) => m.names[0] === name), name).toBe(true)
    expect(rounds.flatMap((m) => {
      const disc = m.poster.parts.find((p) => p.card?.shape?.kind === 'circle')!
      const picture = m.poster.parts.find((p) => p.print)!
      const { box } = picture.print!
      const heads = PICTURES[m.names[0]].heads.map((h) => ({ x: picture.box.x + ((h.x - box.x) / box.width) * picture.box.w, w: (h.width / box.width) * picture.box.w }))
      const middle = disc.box.x + disc.box.w / 2
      const big = m.poster.parts.find((p) => p.part === 'big')!
      const behind = heads.filter((h) => Math.abs(h.x - middle) + h.w / 2 <= disc.box.w / 2)
      const near = Math.min(...heads.map((h) => Math.abs(h.x - middle)))
      if (behind.length === 0 || (behind.length < heads.length && near > 0.21 * disc.box.w)) return [`${m.what}: the nearest head is ${Math.round(near)} from its middle`]
      return heads.some((h) => h.x + h.w / 2 > big.box.x && h.x - h.w / 2 < big.box.x + big.box.w) ? [] : [`${m.what}: the word is at no head`]
    }).slice(0, 8)).toEqual([])
  })

  it('a dot beside the small words is left out where the big word would touch it', () => {
    expect(wrong((m) => {
      if (layoutOf(m) !== 'disc') return null
      const dots = m.poster.parts.filter((p) => p.card?.shape?.kind === 'circle' && p.box.w < 0.2 * m.W)
      const hit = texts(m).find((t) => dots.some((d) => d.box.x < t.box.x + t.box.w && t.box.x < d.box.x + d.box.w && d.box.y < t.box.y + t.box.h && t.box.y < d.box.y + d.box.h))
      return hit ? `${m.what}: ${hit.part}` : null
    })).toEqual([])
    expect(all.some((m) => layoutOf(m) === 'disc' && m.poster.parts.some((p) => p.card?.shape?.kind === 'circle' && p.box.w < 0.2 * m.W))).toBe(true)
  })

  it('a thing one side of the photo cut stands against that side of the frame, and one cut on both reaches across', () => {
    for (const m of cut) {
      const picture = m.poster.parts.find((p) => p.print)!
      const { x, w } = picture.box
      const block = m.poster.parts.find((p) => p.part === 'over')
      const right = block && block.box.x > 0 ? block.box.x : m.W
      if (m.names[0] === 'side' || m.names[0] === 'across') expect(x, m.what).toBeLessThanOrEqual(0)
      if (m.names[0] === 'sideRight' || m.names[0] === 'across') expect(x + w, m.what).toBeGreaterThanOrEqual(right)
    }
  })

  it('a head the photo cut is under the big word on every frame, or at the frame\'s own top', () => {
    const under = cut.filter((m) => m.names[0] === 'hung' && layoutOf(m) === 'front')
    expect(under.length).toBeGreaterThan(5)
    // in each of its colours, on each shape
    for (const design of ['front.0', 'front.1', 'front.2']) for (const canvas of [TALL, SQUARE, WIDE]) expect(placed('called 3dit', design, ['hung'], canvas).ok, `${design} ${canvas.width}x${canvas.height}`).toBe(true)
    for (const m of under) {
      const big = m.poster.parts.find((p) => p.part === 'big')!
      const picture = m.poster.parts.find((p) => p.print)!
      expect([big.comes, big.when], m.what).toEqual([picture.comes, 'first'])
      expect(big.box.h / m.H, m.what).toBeGreaterThanOrEqual(0.15)
    }
    // between two letters it is only hidden by a dark circle behind it
    const got = placed('called 3dit', 'front.0', ['hung'])
    if (!got.ok) throw new Error(got.why)
    expect(cutsShown(got.poster.parts, TALL.width, TALL.height)).toEqual([])
    expect(cutsShown(got.poster.parts.filter((p) => p.card?.shape?.kind !== 'circle'), TALL.width, TALL.height).map((c) => c.side)).toEqual(['top'])
    // one letter is too narrow to hide the flat top of a head
    expect(placed('l', 'front.0', ['hung'], TALL, { from: 0, count: 1 })).toEqual({ ok: false, why: WHY.edge })
  })

  it('a picture runs four pixels under a block that covers its foot, at every shape', () => {
    // beside a block, and not above it, only what runs into it is under it
    const over = cut.filter((m) => layoutOf(m) === 'over' && PICTURES[m.names[0]].edges.foot && (m.W <= m.H || PICTURES[m.names[0]].edges.right))
    expect(over.length).toBeGreaterThan(30)
    for (const m of over) {
      const at = m.poster.parts.findIndex((p) => p.print)
      const picture = clipBox({ transform: m.poster.parts[at].transform } as Clip, { width: m.W, height: m.H })
      const block = clipBox({ transform: m.poster.parts[at + 1].transform } as Clip, { width: m.W, height: m.H })
      const under = block.y > 0 ? picture.y + picture.height - block.y : picture.x + picture.width - block.x
      expect(under, m.what).toBeGreaterThanOrEqual(3)
      expect(under, m.what).toBeLessThanOrEqual(8)
    }
  })

  it('at 16:9 a photo cut above and below does not slide: its poster cuts in whole', () => {
    const wide = cut.filter((m) => layoutOf(m) === 'over' && m.names[0] === 'hung' && m.W > m.H)
    expect(wide.length).toBeGreaterThan(5)
    for (const m of wide) expect(new Set(m.poster.parts.map((p) => p.comes))).toEqual(new Set(['cut']))
    const tall = cut.filter((m) => layoutOf(m) === 'over' && m.names[0] === 'hung' && m.W < m.H)
    for (const m of tall) expect(m.poster.parts.find((p) => p.print)!.comes).toBe('above')
  })

  it('an upright photo printed whole begins near its top, not at its middle', () => {
    const got = placed('It starts with one good shot', 'print.0', ['whole'])
    if (!got.ok) throw new Error(got.why)
    const { box, cut: how } = got.poster.prints[0]
    expect(how).toBe('whole')
    expect(box.y).toBeCloseTo(0.06, 2)
    expect(box.height).toBeGreaterThan(0.55)
  })
})

describe('what is offered, and why not', () => {
  it('a design of one kind of line is refused for another in words', () => {
    const why = (line: string, design: string, names: PictureName[] = []): string => {
      const got = placed(line, design, names)
      return got.ok ? 'ok' : got.why
    }
    expect(why('Handmade in Jaipur', 'sign.0')).toBe(WHY.mark)
    expect(why('Handmade in Jaipur', 'number.0')).toBe(WHY.number)
    expect(why('Handmade in Jaipur', 'cross.0')).toBe(WHY.without)
    expect(why('Handmade in Jaipur', 'halves.0')).toBe(WHY.halves)
    expect(why('Handmade in Jaipur', 'disc.0')).toBe(WHY.picture)
    expect(why('Handmade in Jaipur', 'three.0', ['bust'])).toBe(WHY.several)
    expect(why('Free shipping today', 'foot.0', ['thing'])).toBe(WHY.bigLast)
    expect(why('Handmade in Jaipur', 'disc.0', ['whole'])).toBe(WHY.whole)
    expect(why('Handmade in Jaipur', 'print.0', ['thing'])).toBe(WHY.drawn)
    expect(why('Handmade in Jaipur', 'over.0', ['close'])).toBe(WHY.face)
    for (const none of ['nothing.0', 'disc.9', 'disc', 'disc.0.0', 'disc.-1', '']) expect(why('Handmade in Jaipur', none, ['bust'])).toBe(WHY.none)
  })

  it('big means big: the lines that came out at 1.0 to 1.3 times reach two and a half, or are not offered', () => {
    for (const line of ['comment WEDDING and I will send you the price list', 'so i spent three years building an app and nobody downloaded it']) {
      for (const design of DESIGNS) {
        const got = placed(line, design, ['bust', 'selfie', 'couple'])
        if (got.ok) expect(got.poster.ratio, `${design} ${line}`).toBeGreaterThanOrEqual(2.5)
      }
    }
    const nowhere = 'when somebody asks me what I do for a living I never know which of my seven jobs they mean to hear about'
    for (const design of DESIGNS) expect(placed(nowhere, design, ['bust']).ok, design).toBe(false)
    expect(TOO_LONG).toBe('Too long for one poster')
  })

  it('a line of one long word is not too long: there is nothing to divide, and nothing beside it to be larger than', () => {
    const typed: PosterLook = { ...LOOK, letters: 'typed' }
    for (const line of ['Congratulations', 'Unforgettable', '@studiolumen', 'www.studiolumen.co', 'hello@studiolumen.co', '#weddingphotography', 'I love photography', 'Meet the photographer', 'It is complicated', 'Our transformation', 'My favourite photographs']) {
      for (const look of [LOOK, typed]) {
        for (const canvas of [TALL, SQUARE, WIDE]) {
          const got = placed(line, 'wall.0', [], canvas, undefined, look)
          expect(got.ok, `${line} ${look.letters} ${canvas.width}x${canvas.height}`).toBe(true)
          // where there is a small word the big one is still two and a half times it
          if (got.ok && wordsOf(line).length > got.poster.big.count) expect(got.poster.ratio).toBeGreaterThanOrEqual(2.5)
        }
      }
    }
    // but never smaller than small words are
    expect(placed('x'.repeat(70), 'wall.0', [])).toEqual({ ok: false, why: WHY.long })
    // and typed letters that come out small are as wide as their place says: they are drawn wider than large ones
    let small = 0
    for (const line of ['www.studiolumen.co', 'hello@studiolumen.co', 'Congratulations']) {
      for (const design of ['disc.0', 'burst.0']) {
        for (const canvas of [SQUARE, WIDE]) {
          const got = placed(line, design, design === 'disc.0' ? ['bust'] : [], canvas, undefined, typed)
          if (!got.ok) continue
          const big = got.poster.parts.find((p) => p.part === 'big')!
          const px = fontPxOf(big.text!, canvas.height)
          if (px < 90) small++
          expect(Math.abs(measure(line, big.text!, px).width * px - big.box.w), `${line} ${design}`).toBeLessThan(0.004 * canvas.width)
        }
      }
    }
    expect(small).toBeGreaterThan(0)
  })

  it('small words give way until the big one is big, and no further than a phone shows them', () => {
    // two and a half times what is left of them at 0.7, 0.62 and 0.55 of their size
    for (const [design, names, canvas] of [['last.0', [], TALL], ['last.0', [], SQUARE], ['burst.0', [], TALL], ['disc.0', ['bust'], SQUARE]] as [string, PictureName[], typeof TALL][]) {
      expect(placed('Meet the photographer', design, names, canvas).ok, `${design} ${canvas.width}x${canvas.height}`).toBe(true)
    }
    // at the last of these they would be 33 px of 1080
    expect(placed('Bookings open for photographers', 'print.0', ['bust'], SQUARE)).toEqual({ ok: false, why: WHY.long })
  })

  it('the dot beside the small words is not drawn where the words come up to it', () => {
    const typed: PosterLook = { ...LOOK, letters: 'typed' }
    const dots = (line: string, look: PosterLook): number => {
      const got = placed(line, 'disc.0', ['bust'], TALL, undefined, look)
      if (!got.ok) throw new Error(got.why)
      return got.poster.parts.filter((p) => p.card?.shape?.kind === 'circle' && p.box.w < 0.2 * TALL.width).length
    }
    expect([dots('Meet the photographer', typed), dots('Taste it warm', LOOK)]).toEqual([0, 1])
  })

  it('a row of big words ends where a sentence does, though more letters would fit another way', () => {
    const rows = (line: string, canvas = WIDE): string[] | undefined => {
      const got = placed(line, 'halves.0', [], canvas, undefined, { ...LOOK, letters: 'typed' })
      return got.ok ? got.poster.parts.find((p) => p.part === 'big')!.text!.content.split('\n') : undefined
    }
    expect(rows('Two cameras. One backup. No excuses.')).toEqual(['One backup.', 'No excuses.'])
  })

  it('a number stands on its floor by its digits, without a comma after it, and only where words follow it', () => {
    const number = (line: string, canvas = TALL): { big: PlacedPart; floor: PlacedPart; base: number } => {
      const got = placed(line, 'number.0', [], canvas)
      if (!got.ok) throw new Error(`${line}: ${got.why}`)
      const big = got.poster.parts.find((p) => p.part === 'big')!
      return { big, floor: got.poster.parts.filter((p) => p.part === 'over').at(-1)!, base: layoutText({ ...big.text!, version: 1 }, canvas.width, canvas.height).firstBaseline }
    }
    const price = number('One loaf ₹180, two for ₹320')
    expect(price.big.text!.content).toBe('₹180')
    expect(Math.abs(price.base - price.floor.box.y)).toBeLessThan(10)
    const dollars = number('A latte is $4.99 till noon')
    expect(Math.abs(dollars.base - dollars.floor.box.y)).toBeLessThan(10)
    // the comma inside a number stands on the floor, or it would be a point
    const comma = number('We shot 1,999 weddings last year')
    expect(comma.floor.box.y - comma.base).toBeGreaterThan(20)
    expect(number('Stop at 3 am every night').big.text!.content).toBe('3 am')
    for (const line of ['We open at 7:30', 'Since 2027', 'Only 40.']) for (const canvas of [TALL, SQUARE, WIDE]) expect(placed(line, 'number.0', [], canvas), line).toEqual({ ok: false, why: WHY.after })
  })

  it('a mark between two things is not left at the end of a row', () => {
    const got = placed('Cut ₹99 · Beard ₹150 · Both ₹350', 'burst.0', [], TALL, { from: 1, count: 1 })
    if (!got.ok) throw new Error(got.why)
    expect(got.poster.parts.filter((p) => p.text).map((p) => p.text!.content)).toEqual(['Cut', '₹99', 'Beard ₹150\nBoth ₹350'])
    const two = placed('Cut ₹99 · Beard ₹150 · Both ₹350', 'number.0', [], WIDE)
    if (!two.ok) throw new Error(two.why)
    expect(two.poster.parts.find((p) => p.part === 'tail')!.text!.content).toBe('Beard ₹150\nBoth ₹350')
  })

  it('each layout has an id of its own, and no name says photo', () => {
    for (const { name } of LAYOUTS) expect(name).not.toMatch(/photo/i)
    expect(new Set(LAYOUTS.map((l) => l.id)).size).toBe(LAYOUTS.length)
  })

  it('takes a video\'s shape from its ratio', () => {
    expect([TALL, { width: 1080, height: 1350 }, SQUARE, WIDE].map(frameShape)).toEqual(['tall', 'square', 'square', 'wide'])
  })
})

describe('colours', () => {
  it('the words can be read in all three sets, no ink stands on the accent, and no number is the accent on ink', () => {
    const seen: string[] = []
    for (const look of LOOKS) {
      for (const [line, big] of LINES) {
        for (const design of DESIGNS) {
          const names = picturesFor(designOf(design)!.layout)[0]
          for (const set of names.length ? [['bust', 'selfie', 'couple'], ['thing', 'bust']] as PictureName[][] : [[]]) {
            const got = placed(line, design, set, TALL, big, look)
            if (!got.ok) continue
            got.poster.parts.forEach((p, i) => {
              if (!p.text || p.part === 'shape' || p.edge) return
              const on = groundOf(got.poster.parts.slice(0, i), p)
              if (contrast(p.text.color, on.card!.color) < 3) seen.push(`${design} ${look.accent}: ${p.role} on ${on.role}`)
              if (p.role === 'ink' && on.role === 'accent') seen.push(`${design}: ink on the accent`)
              if (p.role === 'accent' && on.role === 'ink' && /\p{N}/u.test(p.text.content)) seen.push(`${design}: a number in the accent on ink`)
            })
          }
        }
      }
    }
    expect([...new Set(seen)]).toEqual([])
  })

  it('a word that lies on two colours can be read on both, or has a line round it that tells it from the one', () => {
    const seen = new Set<string>()
    let lines = 0
    for (const look of LOOKS) {
      for (const [line, big] of LINES) {
        for (const design of DESIGNS) {
          for (const canvas of [TALL, SQUARE, WIDE]) {
            const names = picturesFor(designOf(design)!.layout)[0].length === 0 ? [] : (['bust', 'selfie', 'couple'] as PictureName[])
            const got = placed(line, design, names, canvas, big, look)
            if (!got.ok) continue
            const { parts } = got.poster
            parts.forEach((p, i) => {
              if (!p.text) return
              const under = parts.slice(0, i).filter((c) => c.card && c.card.shape?.kind !== 'fade' && share(c, p.box) > 0.12)
              const lost = under.filter((c) => contrast(p.text!.color, c.card!.color) < 3 && !under.some((d) => parts.indexOf(d) > parts.indexOf(c) && share(d, p.box) > 0.95))
              if (lost.length === 0) return
              // letters in a brush, or half on a circle
              lines++
              if (contrast(p.text.strokeColor, lost[0].card!.color) < 2.6 || p.text.stroke < (p.part === 'big' ? 0.08 : 0.1)) seen.add(`${design} ${look.accent}: ${p.part} on ${lost[0].role}`)
            })
            // the one look that needs none of it is drawn as it was
            const word = parts.find((p) => p.part === 'big')!
            if (look === LOOK && word.text!.stroke > 0.05) seen.add(`${design}: a wide line in the first look`)
          }
        }
      }
    }
    expect([...seen]).toEqual([])
    expect(lines).toBeGreaterThan(20)
  })

  it('a card, a text and a print each say their role, so a change of the look can find them', () => {
    for (const m of all) for (const p of m.poster.parts) if (!p.print || p.print.look.ground) expect(p.role, `${m.what} ${p.part}`).toBeDefined()
  })

  it('without a light colour of its own the paper gives one, more than half way to white', () => {
    expect(lightOf({ paper: '#000000' })).toBe('#8c8c8c')
    expect(lightOf({ paper: '#f2e6c8', light: '#faf4e2' })).toBe('#faf4e2')
  })
})

/** How much of a box lies on a card, by where the card is drawn: a circle has no corners. */
function share({ box, card }: PlacedPart, on: PlacedPart['box']): number {
  let n = 0
  for (let i = 0; i < 400; i++) {
    const [x, y] = [on.x + (((i % 40) + 0.5) / 40) * on.w, on.y + ((Math.floor(i / 40) + 0.5) / 10) * on.h]
    const round = card?.shape?.kind === 'circle' || card?.shape?.kind === 'burst'
    if (round ? Math.hypot(x - box.x - box.w / 2, y - box.y - box.h / 2) < (card.shape!.kind === 'circle' ? 0.5 : 0.41) * box.w : x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h) n++
  }
  return n / 400
}

/** The last whole, round or star card under the middle of a text. */
function groundOf(under: PlacedPart[], text: PlacedPart): PlacedPart {
  const [x, y] = [text.box.x + text.box.w / 2, text.box.y + text.box.h / 2]
  return under.filter((p) => {
    if (!p.card || p.card.shape?.kind === 'fade' || p.card.shape?.kind === 'brush') return false
    const { box, turn } = p
    const a = (-turn * Math.PI) / 180
    const [dx, dy] = [x - box.x - box.w / 2, y - box.y - box.h / 2]
    const [u, v] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]
    return p.card.shape?.kind === 'circle' || p.card.shape?.kind === 'burst' ? Math.hypot(u, v) < box.w * 0.41 : Math.abs(u) <= box.w / 2 && Math.abs(v) <= box.h / 2
  }).at(-1)!
}

describe('the clips a poster is made of', () => {
  it('a shape is as large as its card says and keeps itself; a plain card is pulled to its box', () => {
    expect(wrong((m) => {
      for (const p of m.poster.parts) {
        if (!p.card) continue
        const at = clipBox({ transform: p.transform } as Clip, { width: m.W, height: m.H })
        const ratio = p.card.shape && ('ratio' in p.card.shape ? p.card.shape.ratio : 1)
        const w = ratio === undefined ? at.width : Math.min(at.width, at.height * ratio)
        const h = ratio === undefined ? at.height : w / ratio
        if (at.fit !== (ratio === undefined ? 'cover' : 'contain')) return `${m.what}: ${p.part} is ${at.fit}`
        if (Math.abs(w - p.box.w) > 4 || Math.abs(h - p.box.h) > 4) return `${m.what}: ${p.card.shape?.kind ?? 'card'} is ${Math.round(w)}x${Math.round(h)}, not ${Math.round(p.box.w)}x${Math.round(p.box.h)}`
        if (Math.abs(at.x + at.width / 2 - p.box.x - p.box.w / 2) > 3 || Math.abs(at.y + at.height / 2 - p.box.y - p.box.h / 2) > 3) return `${m.what}: ${p.part} stands elsewhere`
      }
      return null
    })).toEqual([])
  })

  it('a print is of the picture\'s own shape, not over 2048 long, inside its picture, and told how wide it stands', () => {
    expect(wrong((m) => {
      for (const p of m.poster.parts) {
        const want = p.print
        if (!want) continue
        const f = 'asset' in want.picture ? PICTURES[want.picture.asset.slice(6) as PictureName] : known((want.picture.prop === 'slim' ? 'slim' : 'thing')).facts
        const { box } = want
        if (box.x < 0 || box.y < 0 || box.x + box.width > 1.00001 || box.y + box.height > 1.00001) return `${m.what}: the box leaves the picture`
        const drawn = p.box.w / p.box.h
        if (Math.abs(want.width / want.height / drawn - 1) > 0.02) return `${m.what}: pulled out of shape`
        if (want.picture !== undefined && 'asset' in want.picture && Math.abs((box.width * f.width) / (box.height * f.height) / drawn - 1) > 0.01) return `${m.what}: the part printed has another shape`
        if (Math.max(want.width, want.height) > 2048 || want.width % 2 || want.height % 2) return `${m.what}: ${want.width}x${want.height}`
        if (Math.abs(want.shown - p.box.w) > 1 || want.look.dot < 0.004 || want.look.dot > 0.04) return `${m.what}: dot ${want.look.dot}`
      }
      return null
    })).toEqual([])
  })

  it('several pictures are each one print on its card\'s colour, side by side with no line between', () => {
    const got = placed('We only keep the best', 'three.0', ['bust', 'figure', 'bust'])
    if (!got.ok) throw new Error(got.why)
    const cards = got.poster.parts.filter((p) => p.print)
    expect(cards).toHaveLength(3)
    expect(cards.map((p) => p.print!.look.ground)).toEqual([LOOK.accent, LOOK.ink, LOOK.accent])
    expect(cards.map((p) => p.role)).toEqual(['accent', 'ink', 'accent'])
    const across = cards[1].box.y === cards[0].box.y
    for (const i of [0, 1]) expect(across ? cards[i].box.x + cards[i].box.w : cards[i].box.y + cards[i].box.h).toBeCloseTo(across ? cards[i + 1].box.x : cards[i + 1].box.y, 5)
  })

  it('the letters are the look\'s, and what is stored is what was typed', () => {
    const big = (letters: PosterLook['letters'], line = 'hi im priya'): PlacedPart['text'] => {
      const got = placed(line, 'over.0', ['bust'], TALL, undefined, { ...LOOK, letters })
      if (!got.ok) throw new Error(got.why)
      return got.poster.parts.find((p) => p.part === 'big')!.text
    }
    expect(big('capitals')).toMatchObject({ content: 'priya', font: 'Anton', weight: 400, uppercase: true, tracking: -0.005 })
    expect(big('typed')).toMatchObject({ content: 'priya', font: 'Bricolage Grotesque', weight: 700, uppercase: false, tracking: -0.028 })
    // letters that join are never tracked, and are made as heavy as the big words
    expect(big('capitals', 'మన పెళ్లి')).toMatchObject({ tracking: 0, stroke: 0.05 })
    expect(SMALL_FACE).toMatchObject({ font: 'Bricolage Grotesque', weight: 400, tracking: -0.02 })
  })
})
