/// <reference lib="dom" />
/*
 * A canvas that draws nothing and remembers what it was told, for the tests of
 * the text painter (src/shared/render/textPaint.ts): a canvas with fonts is
 * only in the renderer.
 *
 * Every drawing call is kept WITH what it was drawn with, so two drawings can
 * be compared by what they put on the picture and not by the order in which
 * they set the brush. Type is measured as 0.6 of its size a character, and the
 * letter spacing, as a canvas does it, after every one.
 */

export interface Drawn {
  op: 'fillText' | 'strokeText' | 'fill' | 'stroke'
  /** The words of a text call; the outline of a box or a rule, as numbers. */
  what: string
  /** Where the words begin, whatever the alignment they were drawn with; 0 for a box or a rule. */
  left: number
  y: number
  font: string
  spacing: string
  /** The fill of a fill, the stroke of a stroke; a gradient as its line and its stops. */
  colour: string
  lineWidth: number
  /** The blur's colour, size and drop, or '' when there is none. */
  shadow: string
  alpha: number
  /** Scale and shift, as the canvas would apply them. */
  matrix: string
}

interface Brush {
  font: string
  letterSpacing: string
  textAlign: string
  textBaseline: string
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  lineJoin: string
  lineCap: string
  miterLimit: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  globalAlpha: number
  matrix: [scale: number, x: number, y: number]
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4 + 0

export function recordingCanvas(): { ctx: CanvasRenderingContext2D; drawn: Drawn[] } {
  const drawn: Drawn[] = []
  const kept: Brush[] = []
  const brush: Brush = {
    font: '10px sans-serif', letterSpacing: '0px', textAlign: 'left', textBaseline: 'alphabetic', fillStyle: '#000000', strokeStyle: '#000000',
    lineWidth: 1, lineJoin: 'miter', lineCap: 'butt', miterLimit: 10, shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    globalAlpha: 1, matrix: [1, 0, 0]
  }
  let path: string[] = []
  const widthOf = (text: string): number => [...text].length * (Number(/([\d.]+)px/.exec(brush.font)![1]) * 0.6 + parseFloat(brush.letterSpacing))
  const put = (op: Drawn['op'], what: string, x: number, y: number): void => {
    const w = op.endsWith('Text') ? widthOf(what) : 0
    const paint = op.startsWith('fill') ? brush.fillStyle : brush.strokeStyle
    const blurred = brush.shadowBlur > 0 || brush.shadowOffsetX !== 0 || brush.shadowOffsetY !== 0
    drawn.push({
      op,
      what,
      left: round(brush.textAlign === 'center' ? x - w / 2 : brush.textAlign === 'right' ? x - w : x),
      y: round(y),
      font: brush.font,
      spacing: brush.letterSpacing,
      colour: typeof paint === 'string' ? paint : JSON.stringify(paint),
      lineWidth: op.startsWith('stroke') ? round(brush.lineWidth) : 0,
      shadow: blurred ? `${brush.shadowColor} ${round(brush.shadowBlur)} ${round(brush.shadowOffsetX)} ${round(brush.shadowOffsetY)}` : '',
      alpha: round(brush.globalAlpha),
      matrix: brush.matrix.map(round).join(' ')
    })
  }
  const calls = {
    measureText: (text: string) => ({ width: widthOf(text) }),
    fillText: (text: string, x: number, y: number) => put('fillText', text, x, y),
    strokeText: (text: string, x: number, y: number) => put('strokeText', text, x, y),
    save: () => void kept.push({ ...brush, matrix: [...brush.matrix] }),
    restore: () => void Object.assign(brush, kept.pop()),
    translate: (x: number, y: number) => {
      const [k, tx, ty] = brush.matrix
      brush.matrix = [k, tx + k * x, ty + k * y]
    },
    scale: (x: number, y: number) => {
      if (x !== y) throw new Error('this canvas scales both ways alike')
      brush.matrix = [brush.matrix[0] * x, brush.matrix[1], brush.matrix[2]]
    },
    createLinearGradient: (...line: number[]) => {
      const stops: [number, string][] = []
      return { line: line.map(round), stops, addColorStop: (at: number, color: string) => void stops.push([round(at), color]) }
    },
    beginPath: () => void (path = []),
    roundRect: (...box: number[]) => void path.push(`box ${box.map(round).join(' ')}`),
    moveTo: (x: number, y: number) => void path.push(`from ${round(x)} ${round(y)}`),
    lineTo: (x: number, y: number) => void path.push(`to ${round(x)} ${round(y)}`),
    fill: () => put('fill', path.join(' '), 0, 0),
    stroke: () => put('stroke', path.join(' '), 0, 0)
  }
  const ctx = new Proxy(brush, {
    get: (target, key) => {
      if (key in calls) return calls[key as keyof typeof calls]
      if (key in target) return target[key as keyof Brush]
      throw new Error(`the recording canvas has no ${String(key)}`)
    },
    set: (target, key, value) => {
      if (!(key in target)) throw new Error(`the recording canvas has no ${String(key)}`)
      // A canvas does not take a colour, or a number, that is not one: it keeps the brush it had.
      if (value === undefined || Number.isNaN(value)) return true
      return Reflect.set(target, key, value)
    }
  })
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn }
}
