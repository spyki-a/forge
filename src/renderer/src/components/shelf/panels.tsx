import { type ReactNode } from 'react'
import { Contrast, Newspaper, Orbit, Palette, Type, type LucideIcon } from 'lucide-react'
import type { CardGradient } from '@shared/timeline'
import { FLAT_COLOURS, MIXED_COLOURS, cardColourById } from '@shared/render/cardColours'
import { buildSolidSvg } from '@shared/render/text'
import { TEXT_STYLES } from '@shared/render/textStyle'
import { PLAIN_TEXT_CARD, textCardSpec } from '@shared/render/textCards'
import { useEditor } from '../../store'
import { drawTextOnto } from '../../textCanvas'
import { Library } from '../Library'
import { SourceLine } from '../tools/SourceLine'
import { CardCanvas } from '../ui/CardCanvas'
import type { CardGroup } from '../ui/CardGrid'
import { BigButton } from '../ui/Tile'
import { CardPanel, type CardPanelProps } from './CardPanel'

/**
 * The Shelf's smaller panels — the ones that are not a whole component of
 * their own already (docs/WINDOW.md §3.5, §3.6, §3.14).
 *
 * Step 9 gives every tile somewhere to open, so that nothing the left panel
 * and the source row held is lost when they go: the Narration tile its
 * coming-soon words, the Library and Transitions tiles the Library on the
 * right drawer, and each one-click tool the Add button that sat above the
 * media grid with one line on what it makes. Step 11 fills these out. The
 * automation tools' panels are components of their own (components/tools/,
 * step 10), and the Director tile opens Director itself.
 */

/**
 * What Narration will do, said rather than pretended: an entry point that
 * quietly does nothing is the thing that made half this app feel broken.
 * It used to end "The only part of the app that needs paid services" — not
 * true once its keys live in Settings like the rest.
 */
export const NARRATION_SOON =
  'Topic and length in, narration and a cut out. The keys it will use — a hosted voice, Pexels — are in Settings, top right.'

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

/* ------------------------------------------------------- one-click tools */

/** The highest unlocked video track: text and cards belong on top of the picture. */
function useTopVideoTrack(): string {
  return useEditor((s) => {
    const video = s.project.tracks.filter((t) => t.kind === 'video' && !t.locked)
    return video[video.length - 1]?.id ?? ''
  })
}

type Adder = 'addTextClip' | 'addSolidClip' | 'addAdjustmentLayer' | 'addPaperClip' | 'addCarouselClip'

/**
 * One Add button and what it makes. The labels are the ones the buttons wore
 * above the media grid, so they read the same where they went; the clip lands
 * at the playhead on the top video track, and its editor is in the Trimmer
 * dock, which opens on it.
 */
function OneClick({
  icon,
  add,
  label,
  what
}: {
  icon: LucideIcon
  add: Adder
  label: string
  what: string
}): ReactNode {
  const adder = useEditor((s) => s[add])
  const playhead = useEditor((s) => s.playhead)
  const track = useTopVideoTrack()
  return (
    <div className="space-y-2.5 p-3">
      <BigButton icon={icon} onClick={() => void adder(track, playhead)} className="w-full">
        {label}
      </BigButton>
      <p className="text-[10.5px] leading-snug text-ink-500">{what}</p>
    </div>
  )
}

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
 * it is the same picture here as on a wide or a tall card.
 */
function ColourFace({ color, gradient }: { color: string; gradient?: CardGradient }): ReactNode {
  return (
    <img
      src={`data:image/svg+xml,${encodeURIComponent(buildSolidSvg(color, 1, 90, 90, gradient))}`}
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
      label="Colours and mixed shades"
      groups={COLOUR_CARDS}
      add={addColour}
      foot="It lands at the playhead, under any words already there. Change its colour in the Trimmer below."
    />
  )
}

export function GradePanel(): ReactNode {
  return (
    <OneClick
      icon={Contrast}
      add="addAdjustmentLayer"
      label="+ Grade"
      what="An adjustment layer: it grades everything on the tracks below it, for as long as it runs."
    />
  )
}

export function NewspaperPanel(): ReactNode {
  return (
    <OneClick
      icon={Newspaper}
      add="addPaperClip"
      label="+ Newspaper clippings"
      what="A word highlighted across a run of torn newspaper clippings, over your footage."
    />
  )
}

/*
 * The one one-click tool that takes media: the ring is made of the pool's
 * photos, so it opens on where they come from and how many it will take
 * (tools/SourceLine.tsx, step 12) — over the Add button, as every media
 * tool's panel starts. It has no header of its own to sit under; the strip's
 * pressed tile names it.
 */
export function CardRingPanel(): ReactNode {
  return (
    <>
      <div className="px-3 pt-3">
        <SourceLine tool="card-ring" />
      </div>
      <OneClick
        icon={Orbit}
        add="addCarouselClip"
        label="+ Card ring"
        what="Your photographs on a rotating ring, in 3D — the first twelve photos in Upload."
      />
    </>
  )
}
