import { useEffect, useMemo, type ReactNode } from 'react'
import { Contrast, Newspaper, Orbit, Palette, Type } from 'lucide-react'
import type { CardGradient } from '@shared/timeline'
import { DEFAULT_CAROUSEL } from '@shared/render/carousel'
import { ringOutlines } from '@shared/render/carouselSketch'
import { FLAT_COLOURS, GLOW_COLOURS, MIXED_COLOURS, cardColourById } from '@shared/render/cardColours'
import { lookCard, lookSample, type LookSample } from '@shared/render/lookSample'
import { LOOKS, lookById } from '@shared/render/looks'
import { PAPER_CARD_CROP, PAPER_LOOKS } from '@shared/render/paper'
import { buildSolidSvg } from '@shared/render/text'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { PLAIN_TEXT_CARD, textCardSpec } from '@shared/render/textCards'
import { useCatalog, type BuiltInLook } from '../../catalog'
import { ensureFaces, paperCard, paperFacesKey } from '../../paperCanvas'
import { useEditor } from '../../store'
import { drawTextOnto } from '../../textCanvas'
import { Library } from '../Library'
import { SourceLine } from '../tools/SourceLine'
import { CardCanvas } from '../ui/CardCanvas'
import type { CardGroup } from '../ui/CardGrid'
import { CardPanel, type CardPanelProps } from './CardPanel'

/**
 * The Shelf's smaller panels — the ones that are not a whole component of
 * their own already (docs/WINDOW.md §3.5, §3.6, §3.14).
 *
 * Step 9 gives every tile somewhere to open, so that nothing the left panel
 * and the source row held is lost when they go: the Narration tile its
 * coming-soon words, the Library and Transitions tiles the Library on the
 * right drawer, and each one-click tool the Add button that sat above the
 * media grid. Since UI round 1 (2026-12-23) those five open on cards to choose
 * from under that button (CardPanel.tsx). The automation tools' panels are
 * components of their own (components/tools/, step 10), and the Director tile
 * opens Director itself.
 */

/**
 * What Narration will do, said rather than pretended: an entry point that
 * quietly does nothing is the thing that made half this app feel broken.
 * It used to end "The only part of the app that needs paid services" — not
 * true once its keys live in Settings like the rest.
 */
export const NARRATION_SOON =
  'Topic and length in, narration and a cut out. The keys it will use, for a hosted voice and for Pexels, will be in Settings > Voice models and Settings > AI models.'

export function NarrationPanel(): ReactNode {
  return (
    <div className="space-y-2 p-3">
      <p className="text-[11px] leading-snug text-ink-400">{NARRATION_SOON}</p>
      <span className="inline-block rounded bg-ink-850 px-1.5 py-0.5 text-[10px] text-ink-600">not built yet</span>
    </div>
  )
}

/** The Library tile: the whole library, opening on Stickers. */
export function LibraryPanel(): ReactNode {
  return <Library initialKind="sticker" />
}

/**
 * The Transitions tile: the Library, opened on its Transitions drawer. The
 * chip stays in the Library too; a transition is applied by dragging it onto
 * a clip, and its length and family are in the Trimmer once that clip is
 * selected (Transition in). The drawer begins with the built-in transitions
 * (since 2026-12-09, shared/transitions/builtIn.ts), which a click also
 * applies to the selected clip, library or none.
 */
export function TransitionsPanel(): ReactNode {
  return <Library initialKind="transition" />
}

/* ------------------------------------------------- the tiles with cards */

/**
 * A text card's picture: the words its clip will have, by the painter that
 * draws the clip. On the stage's dark ground, as in the style picker: white
 * words do not read on the cream. The default words ask for no font file, so
 * the style is all that can change it.
 */
function TextFace({ card }: { card: string }): ReactNode {
  return <CardCanvas className="bg-stage" drawKey={card} draw={(ctx, w, h) => drawTextOnto(ctx, textCardSpec(card, w, h), w, h)} />
}

/** Plain, which is what `+ Text` has always made, then every text style, in the order and the words of the Trimmer's own picker. */
const TEXT_CARDS: readonly CardGroup[] = [
  {
    shape: 'wide',
    cards: [
      { id: PLAIN_TEXT_CARD, name: 'Plain', hint: 'White capitals with a soft shadow', face: <TextFace card={PLAIN_TEXT_CARD} /> },
      ...TEXT_STYLES.map(({ id, name, description }) => ({ id, name, hint: description, face: <TextFace card={id} /> }))
    ]
  }
]

const addText: CardPanelProps['add'] = (card, trackId, startFrame) =>
  useEditor.getState().addTextClip(trackId, startFrame, card === PLAIN_TEXT_CARD ? undefined : card)

/*
 * Creating text was impossible before `+ Text`: titles needed an SVG template
 * with placeholders in it, so there was nothing to write a word with — and
 * therefore nothing to put behind a subject.
 */
export function TextPanel(): ReactNode {
  return (
    <CardPanel
      id="text"
      icon={Type}
      button="+ Text"
      label="Text styles"
      groups={TEXT_CARDS}
      add={addText}
      foot="It lands at the playhead, over the picture. Change its words, font, style and movement in the Trimmer below. Title templates are in the Library, under Titles."
    />
  )
}

/**
 * A colour's picture: the SVG its card is drawn from (main's renderSolid), so
 * a sample and its clip are one drawing. A mix is stretched with its box, so
 * it is the same picture here as on a wide or a tall card. A glow is not: it is
 * drawn in the box's own 4:3, or its circle would be an ellipse. Main's glow
 * has a grain too (render/cardPixels.ts), which is not seen at this size.
 */
function ColourFace({ color, gradient }: { color: string; gradient?: CardGradient }): ReactNode {
  return (
    <img
      src={`data:image/svg+xml,${encodeURIComponent(buildSolidSvg(color, 1, 120, 90, gradient))}`}
      alt=""
      draggable={false}
      className="absolute inset-0 size-full"
    />
  )
}

/** Black, which is what `+ Colour` has always made, is the first of them. */
const COLOUR_CARDS: readonly CardGroup[] = [
  {
    heading: 'Colours',
    shape: 'swatch',
    cards: FLAT_COLOURS.map(({ id, name, color }) => ({ id, name, face: <ColourFace color={color} /> }))
  },
  {
    heading: 'Mixed shades',
    shape: 'picture',
    cards: MIXED_COLOURS.map(({ id, name, color, gradient }) => ({ id, name, face: <ColourFace color={color} gradient={gradient} /> }))
  },
  {
    heading: 'Glows',
    shape: 'picture',
    cards: GLOW_COLOURS.map(({ id, name, color, gradient }) => ({ id, name, face: <ColourFace color={color} gradient={gradient} /> }))
  }
]

const addColour: CardPanelProps['add'] = (card, trackId, startFrame) =>
  useEditor.getState().addSolidClip(trackId, startFrame, cardColourById(card))

export function ColourCardsPanel(): ReactNode {
  return (
    <CardPanel
      id="colour-cards"
      icon={Palette}
      button="+ Colour"
      label="Colours, mixed shades and glows"
      groups={COLOUR_CARDS}
      add={addColour}
      foot="It lands at the playhead, over your footage and under any words. To put footage on top of it, drag the footage to a track above: +V beside the timeline adds one."
    />
  )
}

/** The first card of the Looks tile: a layer with nothing on it. No look has this id. */
const NO_LOOK = 'none'

/** A card's picture, off screen: twice a card's 100 px, for a sharp screen, in its 4:3. */
const LOOK_CARD = { width: 200, height: 150 }
let sample: LookSample | null = null
const lookPictures = new Map<string, HTMLCanvasElement>()

/** Card `id`'s picture, made once a session: nothing in it can change. Null where there is no canvas to draw on. */
function lookPicture(id: string): HTMLCanvasElement | null {
  const made = lookPictures.get(id)
  if (made) return made
  const { width, height } = LOOK_CARD
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  sample ??= lookSample(width, height)
  const pixels = ctx.createImageData(width, height)
  pixels.data.set(lookCard(lookById(id) ?? null, sample))
  ctx.putImageData(pixels, 0, 0)
  lookPictures.set(id, canvas)
  return canvas
}

/** A look's picture: one drawn scene in that look, at the strength its layer lands at (shared/render/lookSample.ts). */
function LookFace({ look }: { look: string }): ReactNode {
  return (
    <CardCanvas
      drawKey={look}
      draw={(ctx, width, height) => {
        // Through a canvas of its own: putImageData knows nothing of this one's size or its density.
        const picture = lookPicture(look)
        if (!picture) return
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(picture, 0, 0, width, height)
      }}
    />
  )
}

/** Main's file for a look, or undefined where it could not write one. */
const lookFile = (looks: readonly BuiltInLook[], id: string): BuiltInLook | undefined => looks.find((look) => look.id === id && look.file)

/**
 * No look, which is what this tile's button has always made, then every look
 * main has a file for, in the names and the words of the Trimmer's list. One
 * with no file has no card: it could add nothing.
 */
const lookCards = (looks: readonly BuiltInLook[]): readonly CardGroup[] => [
  {
    shape: 'picture',
    cards: [
      { id: NO_LOOK, name: 'No look', hint: 'An empty layer, for your own colour or .cube file', face: <LookFace look={NO_LOOK} /> },
      ...LOOKS.filter(({ id }) => lookFile(looks, id)).map(({ id, name, description }) => ({ id, name, hint: description, face: <LookFace look={id} /> }))
    ]
  }
]

const addLook: CardPanelProps['add'] = (card, trackId, startFrame) => {
  const look = lookFile(useCatalog.getState().looks, card)
  const { addAdjustmentLayer } = useEditor.getState()
  return look ? addAdjustmentLayer(trackId, startFrame, { file: look.file, name: look.name }) : addAdjustmentLayer(trackId, startFrame)
}

/** The Looks tile. It was Grade, and its id still is. */
export function GradePanel(): ReactNode {
  const looks = useCatalog((s) => s.looks)
  // Before main has answered there are no looks yet, which is not the same as none that could be made.
  const answered = useCatalog((s) => s.looksAnswered)
  const groups = useMemo(() => lookCards(looks), [looks])
  return (
    <CardPanel
      id="grade"
      icon={Contrast}
      button="+ Look"
      label="Colour looks"
      groups={groups}
      add={addLook}
      note={!answered || groups[0].cards.length > 1 ? undefined : 'The looks could not be made on this computer. Close the app, open it again and try once more.'}
      foot="It covers everything on the tracks below it, for as long as the layer runs. For one clip only, select the clip and use Looks under Colour in the Trimmer."
    />
  )
}

/**
 * A paper's picture: the corner of a page in that look, drawn large off screen
 * by the painter that draws the clip and put here smaller. On the dark stage,
 * or the cream papers' torn edge would not show on the cream panel.
 *
 * It asks for the clippings' faces itself, again once there is a catalogue to
 * ask or a new one, and is drawn again once when they are all in.
 */
function PaperFace({ look }: { look: string }): ReactNode {
  const facesKey = useCatalog(paperFacesKey)
  const catalogue = useCatalog((s) => s.catalog !== null)
  const fontsEpoch = useCatalog((s) => s.fontsEpoch)
  useEffect(() => void ensureFaces(), [catalogue, fontsEpoch])
  return (
    <CardCanvas
      className="bg-stage"
      drawKey={`${look}|${facesKey}`}
      draw={(ctx, width, height) => {
        const page = paperCard(look)
        if (!page) return
        const { x, y, w, h } = PAPER_CARD_CROP
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(page, x, y, w, h, 0, 0, width, height)
      }}
    />
  )
}

/** Newsprint, which is what `+ Newspaper clippings` has always made, is the first of them. The names are the Trimmer's. */
const NEWSPAPER_CARDS: readonly CardGroup[] = [
  {
    shape: 'picture',
    cards: PAPER_LOOKS.map(({ id, label }) => ({ id, name: label, face: <PaperFace look={id} /> }))
  }
]

const addPaper: CardPanelProps['add'] = (card, trackId, startFrame) =>
  useEditor.getState().addPaperClip(trackId, startFrame, undefined, card)

export function NewspaperPanel(): ReactNode {
  return (
    <CardPanel
      id="newspaper"
      icon={Newspaper}
      button="+ Newspaper clippings"
      label="Papers"
      groups={NEWSPAPER_CARDS}
      add={addPaper}
      foot="A word highlighted across a run of torn newspaper clippings, over your footage. Put in your own word in the Trimmer below."
    />
  )
}

/** Plain cards in place of photographs, by the card's place on the ring. */
const RING_COLOURS = ['#b8725a', '#7f9a78', '#c2a566', '#6f8fae', '#9b7a9e', '#a9a39a']

/**
 * How much larger than life the sketch is. The camera stands back far enough
 * for a turning ring, so in a 4:3 frame the ring is 58% of the width; at 1.6
 * it is 92%, and still whole.
 */
const RING_ZOOM = 1.6

/**
 * The ring's picture: the ring `+ Card ring` makes, where its cards stand at
 * the start of the clip, in plain colours. A sketch, not the ring's own
 * renderer (that is one WebGL context, sized for the preview), and never the
 * person's photographs. Faded to the back as the ring fades them.
 */
function RingFace(): ReactNode {
  return (
    <CardCanvas
      className="bg-stage"
      drawKey="ring"
      draw={(ctx, width, height) => {
        const zoomed = (at: number, size: number): number => size / 2 + (at - size / 2) * RING_ZOOM
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1
        for (const { points, index, facing } of ringOutlines(DEFAULT_CAROUSEL, 0, width, height)) {
          ctx.globalAlpha = 0.25 + facing * 0.75
          ctx.fillStyle = RING_COLOURS[index % RING_COLOURS.length]
          ctx.beginPath()
          for (const [x, y] of points) ctx.lineTo(zoomed(x, width), zoomed(y, height))
          ctx.closePath()
          ctx.fill()
          ctx.stroke()
        }
      }}
    />
  )
}

/** One design so far. */
const RING_CARDS: readonly CardGroup[] = [
  { shape: 'picture', cards: [{ id: 'ring', name: 'Card ring', face: <RingFace /> }] }
]

/** With one design there is nothing for the card to say. */
const addRing: CardPanelProps['add'] = (_card, trackId, startFrame) => useEditor.getState().addCarouselClip(trackId, startFrame)

/*
 * The one card tile that takes media: the ring is made of the pool's photos,
 * so it opens on where they come from and how many it will take
 * (tools/SourceLine.tsx, step 12), over the Add button, as every media tool's
 * panel starts. It has no header of its own to sit under; the strip's pressed
 * tile names it.
 */
export function CardRingPanel(): ReactNode {
  return (
    <CardPanel
      id="card-ring"
      icon={Orbit}
      button="+ Card ring"
      label="Ring designs"
      groups={RING_CARDS}
      add={addRing}
      top={<SourceLine tool="card-ring" />}
      foot="Your photographs on a rotating ring, in 3D. It uses the first twelve photos in Upload."
    />
  )
}
