import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CutFacts, CutHead } from '@shared/cutout'
import type { Ink, Measure } from '@shared/posters/letters'
import type { KnownPicture } from '@shared/posters/place'
import type { PosterSetting } from '@shared/posters/pick'
import type { PosterLook, PosterPicture } from '@shared/posters/types'

/*
 * What the posters' tests share. There is no canvas in node, so words are
 * measured from the letters' own widths and heights as Chromium gave them for
 * the three faces (letters.json: width, ink from, ink to, up, down, in ems);
 * a letter that is not in the table (Hindi, Telugu, emoji) takes the middle
 * size of those scripts. Small letters of Bricolage Grotesque are wider ones,
 * as Chromium draws them: 12.394 em at 60 px for 11.788 at 96. The pictures
 * are made up: facts, no photo.
 */
type Letter = [width: number, from: number, to: number, up: number, down: number]
const LETTERS = JSON.parse(readFileSync(join(__dirname, 'letters.json'), 'utf8')) as Record<string, Record<string, Letter>>
const OTHER: Letter = [0.72, 0.02, 0.7, 0.88, 0.36]
const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export const measure: Measure = (text, face, px = 96) => {
  const wider = face.font === 'Bricolage Grotesque' ? 1 + 0.00143 * Math.max(0, 96 - px) : 1
  const table = LETTERS[`${face.font} ${face.weight}`]
  const ink: Ink = { left: 0, right: 0, up: 0, down: -9, width: 0 }
  let at = 0
  let first = true
  for (const { segment } of segments.segment(face.uppercase ? text.toUpperCase() : text)) {
    const [width, from, to, up, down] = table[segment] ?? OTHER
    if (first) ink.left = from * wider
    first = false
    ink.right = at + to * wider
    ink.up = Math.max(ink.up, up)
    ink.down = Math.max(ink.down, down)
    at += width * wider + face.tracking
  }
  return { ...ink, width: at }
}

export const LOOK: PosterLook = { id: 'dots', paper: '#f2e6c8', accent: '#e5281e', ink: '#14110f', light: '#faf4e2', dot: 0.0118, letters: 'capitals' }
/** The three sets the look is offered in. */
export const LOOKS: PosterLook[] = [LOOK, { ...LOOK, paper: '#ebe7dc', accent: '#2442e6', ink: '#0f1230', light: '#f8f6ef' }, { ...LOOK, paper: '#f6cdd2', accent: '#0f6a4a', ink: '#0f1f19', light: '#fdeef0' }]

export const TALL = { width: 1080, height: 1920 }
export const SQUARE = { width: 1080, height: 1080 }
export const WIDE = { width: 1920, height: 1080 }

const none = { top: false, foot: false, left: false, right: false }
const head = (x: number, top: number, foot: number, width: number): CutHead => ({ x, top, foot, width })
const facts = (width: number, height: number, box: [number, number, number, number], edges: Partial<CutFacts['edges']>, heads: CutHead[] = [], topSpan?: [number, number]): CutFacts => ({
  width, height, found: true, box: { x: box[0], y: box[1], width: box[2], height: box[3] }, edges: { ...none, ...edges }, heads, ...(topSpan ? { topSpan } : {})
})

/** Pictures of the kinds real people bring, most of them the ones the first plan failed on. */
export const PICTURES = {
  /** One person to the chest, the shoulders inside the photo. */
  bust: facts(1200, 1500, [0.12, 0.1, 0.76, 0.9], { foot: true }, [head(0.5, 0.1, 0.5, 0.34)]),
  /** A phone held at arm's length: the photo cuts both shoulders. */
  selfie: facts(1080, 1920, [0, 0.12, 1, 0.88], { foot: true, left: true, right: true }, [head(0.48, 0.12, 0.52, 0.6)]),
  /** A face that fills the photo. */
  close: facts(1080, 1920, [0, 0.04, 1, 0.96], { foot: true, left: true, right: true }, [head(0.5, 0.04, 0.78, 0.88)]),
  /** The photo ends in the hair. */
  hung: facts(1616, 1080, [0, 0, 0.77, 1], { top: true, foot: true, left: true }, [head(0.43, 0, 0.44, 0.24)], [0.35, 0.52]),
  /** Two people, close together, to the waist. */
  couple: facts(1800, 1200, [0.16, 0.08, 0.68, 0.92], { foot: true }, [head(0.38, 0.12, 0.42, 0.13), head(0.6, 0.08, 0.4, 0.14)]),
  /** Two people whose shoulders the upright photo cuts. */
  pair: facts(1080, 1920, [0, 0.2, 1, 0.8], { foot: true, left: true, right: true }, [head(0.28, 0.22, 0.5, 0.36), head(0.72, 0.2, 0.48, 0.36)]),
  /** Four people side by side. */
  family: facts(2400, 1350, [0.05, 0.15, 0.9, 0.85], { foot: true }, [head(0.18, 0.2, 0.4, 0.09), head(0.4, 0.15, 0.36, 0.09), head(0.6, 0.18, 0.38, 0.09), head(0.82, 0.22, 0.42, 0.09)]),
  /** One person at the right of a wide photo. */
  aside: facts(1800, 1200, [0.62, 0.12, 0.36, 0.88], { foot: true }, [head(0.8, 0.12, 0.44, 0.12)]),
  /** Two people at the two sides of one. */
  apart: facts(2400, 1350, [0.04, 0.14, 0.92, 0.86], { foot: true }, [head(0.16, 0.14, 0.42, 0.1), head(0.84, 0.18, 0.45, 0.1)]),
  /** A child beside a parent, half as tall. */
  child: facts(1200, 1500, [0.2, 0.08, 0.66, 0.92], { foot: true }, [head(0.36, 0.08, 0.33, 0.19), head(0.7, 0.42, 0.6, 0.15)]),
  /** From head to shoes. */
  figure: facts(1200, 1800, [0.3, 0.06, 0.4, 0.88], {}, [head(0.5, 0.06, 0.19, 0.14)]),
  /** A car the photo's left side cuts. */
  side: facts(1500, 1000, [0, 0.3, 0.7, 0.45], { left: true }),
  /** The same from the right. */
  sideRight: facts(1500, 1000, [0.3, 0.3, 0.7, 0.45], { right: true }),
  /** A bridge from one side to the other. */
  across: facts(1800, 1200, [0, 0.35, 1, 0.3], { left: true, right: true }),
  /** A thing by itself. */
  thing: facts(1024, 1024, [0.12, 0.14, 0.74, 0.7], {}),
  slim: facts(1024, 1024, [0.42, 0.05, 0.16, 0.9], {}),
  /** Nothing was found in it. */
  whole: { width: 1080, height: 1920, found: false, box: { x: 0, y: 0, width: 1, height: 1 }, edges: { top: true, foot: true, left: true, right: true }, topSpan: [0, 1], heads: [] },
  wholeWide: { width: 1800, height: 1200, found: false, box: { x: 0, y: 0, width: 1, height: 1 }, edges: { top: true, foot: true, left: true, right: true }, topSpan: [0, 1], heads: [] }
} satisfies Record<string, CutFacts>

export type PictureName = keyof typeof PICTURES
/** The things among them stand for props: they have clear parts of their own. */
export const known = (name: PictureName): KnownPicture =>
  name === 'thing' || name === 'slim' ? { picture: { prop: name }, facts: PICTURES[name], clear: true } : { picture: { asset: `asset-${name}` }, facts: PICTURES[name], clear: false }

/** A setting whose photos are named after the pictures above ("bust", or "bust-2" for another like it), and whose props are all plain things. */
export const settingOf = (photos: readonly string[] = [], canvas = TALL, more: Partial<PosterSetting> = {}): PosterSetting => ({
  look: LOOK, canvas, measure, photos,
  known: (picture: PosterPicture) => ('prop' in picture ? { picture, facts: PICTURES.thing, clear: true } : { picture, facts: PICTURES[picture.asset.replace(/-.*/, '') as PictureName], clear: false }),
  ...more
})
