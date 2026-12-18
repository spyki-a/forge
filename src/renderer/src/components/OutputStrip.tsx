import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, Sparkles, X } from 'lucide-react'
import type { TextSpec } from '@shared/timeline'
import { CAPTION_STYLES, resolveStyle, styleById, type StyleOverrides } from '@shared/captions/style'
import { REFERENCE_HEIGHT } from '@shared/captions/ass'
import { CAPTION_SIZE_PERCENT, fontSizeOfPercent, sizePercentOf } from '@shared/bestclips/captionChoice'
import { captionSpec } from '@shared/captions/line'
import { captionRoute } from '@shared/graphics/fromTimeline'
import { LOUDNESS_TARGETS } from '@shared/render/loudness'
import { FRAME_RATES } from '@shared/project/frameRate'
import { outputSummary } from '@shared/project/outputSummary'
import { smartPlacementState } from '@shared/captions/smart'
import type { CaptionLooks } from '@shared/captions/looks'
import { lookFamilies } from '@shared/captions/libraryFonts'
import { GRAPHIC_STYLES, GRAPHIC_TEXT_STYLES, graphicStyleOf, resolveGraphicStyle, type GraphicStyle } from '@shared/graphics/style'
import type { GraphicSpec } from '@shared/graphics/template'
import { textSpecOf, type DrawList, type TextMeasure } from '@shared/graphics/items'
import { drawListAt } from '@shared/graphics/drawList'
import { graphicMovingFrames } from '@shared/graphics/frame'
import { paintDrawList2d } from '@shared/graphics/paint'
import { LOOK_AUTHOR_MAX, LOOK_LICENCE_MAX, LOOK_NAME_MAX, LOOK_SECTION_LABEL, lookIsApplied } from '@shared/look'
import { graphicMeasure } from '../graphicCanvas'
import { useEditor } from '../store'
import { HelperPointer } from './SettingsPanel'
import { catalogFamilies, useCatalog } from '../catalog'
import { FontPicker } from './FontPicker'
import { LibraryFontLine } from './LibraryFontLine'
import { TextStylePicker } from './TextStylePicker'
import { TextAnimationPicker } from './TextAnimationPicker'
import { Slider } from './Slider'
import { stepStarts, writeInStep } from '../oneStep'
import { Strip } from './ui/Strip'
import { lit } from './ui/lit'

/**
 * OUTPUT: what the file will be — its frame rate, its loudness, and the
 * burned-in captions (docs/WINDOW.md §3.16; the user's sheet 19 and §7 answer
 * 8: "burned-in captions stay in OUTPUT").
 *
 * A collapsible strip under the left panel. Closed, its header still says what
 * the file will be in one line ("30 fps · -14 LUFS · captions on",
 * shared/project/outputSummary.ts); open, it is the Inspector's Output block,
 * moved here unchanged — the same store reads and writes, the same caption
 * sample, the same caption font picker.
 *
 * The font picker and the style gallery inside it are `fixed inset-0`
 * overlays: nothing between them and the window may carry a transform, a
 * filter or a backdrop-filter (ui/Strip.tsx), or the overlay would be trapped
 * inside the strip.
 */
/** The toggle's words (docs/CLIPS.md §5.4); the census rows match them, so they stay as they are. */
export const SMART_PLACEMENT = 'Smart placement'
export const SMART_PLACEMENT_TIP = 'keeps captions off faces, one position per shot'
export const SMART_PLACEMENT_NO_TRACK = 'reframe a clip first'
export const HELPER_STARTING = 'the AI helper is starting'

/**
 * Smart placement (docs/CLIPS.md §5.4, the user's sheet 13 "dead space"):
 * the captions take, per shot, the third the subject's face is not in.
 *
 * It reads the clips' subject tracks, so it is greyed when there is none and
 * nothing on this machine can make one — "needs the AI helper", a pointer to
 * the one Install in Settings (§3a.4, §16.41), as Follow the subject's is —
 * rather than a switch that changes nothing. With the helper but no track
 * yet it works and says "reframe a clip first": the thirds are the style's
 * until a clip is reframed. While the helper has not answered, it says so.
 * Greyed, it can still be turned OFF, so a project saved with it on is never
 * stuck that way.
 *
 * Its own component, with no state of its own, so a test can call it.
 */
export function SmartPlacementToggle(): ReactNode {
  const project = useEditor((s) => s.project)
  const helper = useEditor((s) => s.helperStatus)
  const setCaptionPlacement = useEditor((s) => s.setCaptionPlacement)
  const state = smartPlacementState(project, helper)
  const on = project.captions.placement === 'smart'
  const greyed = state === 'needs-helper' || state === 'helper-starting'
  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        data-smart-placement=""
        onClick={() => setCaptionPlacement(on ? 'style' : 'smart')}
        disabled={greyed && !on}
        title={state === 'no-track' ? `${SMART_PLACEMENT_TIP} — ${SMART_PLACEMENT_NO_TRACK}` : SMART_PLACEMENT_TIP}
        className="flex w-full items-center justify-between rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40 disabled:hover:bg-ink-800 disabled:hover:text-ink-300"
      >
        <span>{SMART_PLACEMENT}</span>
        <span
          aria-hidden
          className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${on ? 'bg-accent-500' : 'bg-ink-600'}`}
        >
          <span
            className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${on ? 'left-3.5' : 'left-0.5'}`}
          />
        </span>
      </button>
      {greyed && (
        <p className="mt-0.5 text-[9.5px] leading-snug text-ink-600">
          {/* No helper: a pointer to the one Install, in Settings (§3a.4, §16.41). Starting is said as starting. */}
          {state === 'needs-helper' ? <HelperPointer /> : HELPER_STARTING}
        </p>
      )}
    </div>
  )
}

/* ------------------------------------------------------------ caption looks */

/**
 * The caption note's sentence for a track drawn because libass cannot find
 * its face by name (captionRoute's `face`, captions/libassFaces.ts, docs/CLIPS.md
 * §16.131: the Clean preset's Montserrat). Not for a Hindi or Telugu track,
 * whose letters keep their own face and whose sentence says why it is drawn.
 */
export const CAPTIONS_DRAWN_FACE = 'Burned in, these captions would come out in another font.'

/**
 * The caption note's second sentence: what drawing them costs (fine-tuning
 * Round 5, item 12). Measured on light footage at about four times the
 * ffmpeg time of burning them in (docs/EFFECTS.md §66), so "a little more"
 * was not true; the number is not on screen, real footage was not measured.
 */
export const CAPTIONS_DRAWN_COST = 'The export takes longer than with burned-in captions.'

/**
 * The caption font picker's choice as the override it writes (fine-tuning
 * Round 5, item 5): the preset's own face (the picker's "default" row) is no
 * override at all, so it is taken away (`setCaptionOverride` removes a key
 * given undefined) and the preset's font comes back with every other caption
 * edit kept, where Reset edits would have thrown them all away.
 */
export function captionFontOverride(styleId: string, family: string): string | undefined {
  return family === styleById(styleId).fontFamily ? undefined : family
}

/**
 * The caption block's "Looks" row (the clip maker's lane 3, piece 2; the
 * owner's sheet 30: "smart - 2", "smart - 3"): the captions in one look, or
 * changing look every LOOK_EVERY lines through two or three looks made from
 * the style above (captions/looks.ts). The census rows match these words.
 */
export const LOOKS_LABEL = 'Looks'
export const LOOKS_ONE = 'One look'
export const LOOKS_SMART2 = 'Smart 2'
export const LOOKS_SMART3 = 'Smart 3'
/** The three choices, in order; null is one look (no key in the project). */
export const LOOKS_CHOICES: readonly { id: CaptionLooks | null; label: string }[] = Object.freeze([
  { id: null, label: LOOKS_ONE },
  { id: 'smart2', label: LOOKS_SMART2 },
  { id: 'smart3', label: LOOKS_SMART3 }
])

/*
 * The one line under the row while two or three looks are on, true for the
 * track: looks 2 and 3 change the family, the size and the two colours
 * (LOOK_CHANGES); a text style draws its own fill for the other words, but
 * the spoken word is painted in the look's colour on top of it
 * (render/textPaint.ts), so there the font, the size and the spoken word's
 * colour change; a Hindi or Telugu word is drawn in the app's Noto face whatever
 * family a look names (indicFontsFor), so there the font does not show.
 * The number is LOOK_EVERY's, written out so the census finds each line
 * whole (tests/renderer/captionLooksRow.test.tsx holds the two equal).
 */
export const LOOKS_LINE_PLAIN = 'The captions change look every 5 lines: font, size and colour.'
export const LOOKS_LINE_TEXT_STYLE = 'The captions change look every 5 lines: font, size and the spoken word’s colour.'
export const LOOKS_LINE_INDIC = 'The captions change look every 5 lines: size and colour. Hindi and Telugu letters keep their own font.'
export const LOOKS_LINE_INDIC_TEXT_STYLE =
  'The captions change look every 5 lines: size and the spoken word’s colour. Hindi and Telugu letters keep their own font.'

/**
 * Which line is true: `indic` is `captionRoute`'s answer for the track (never
 * the transcript's language), `textStyle` whether the style draws a text
 * style's fill.
 */
export function looksLine(indic: boolean, textStyle: boolean): string {
  if (indic) return textStyle ? LOOKS_LINE_INDIC_TEXT_STYLE : LOOKS_LINE_INDIC
  return textStyle ? LOOKS_LINE_TEXT_STYLE : LOOKS_LINE_PLAIN
}

/**
 * The row: three choices lit as the clip maker's are (ui/lit.ts), calling
 * `setCaptionLooks` (one undo step; the same choice again writes nothing).
 * Greyed with the style tiles while captions are off; its line shows only
 * while captions are on and two or three looks are chosen. `indic` and
 * `textStyle` come from the strip, which already asks `captionRoute` once
 * per edit. Works with nothing transcribed: it is a setting, kept for when
 * there are words. No state of its own, so a test can call it.
 */
/** The heading's id, naming the row's group for a screen reader (one row in the window, so a fixed id). */
const LOOKS_LABEL_ID = 'caption-looks-label'

export function CaptionLooksRow({ indic, textStyle }: { indic: boolean; textStyle: boolean }): ReactNode {
  const enabled = useEditor((s) => s.project.captions.enabled)
  const looks = useEditor((s) => s.project.captions.looks)
  const setCaptionLooks = useEditor((s) => s.setCaptionLooks)
  const chosen = looks === 'smart2' || looks === 'smart3' ? looks : null
  return (
    <div data-caption-looks="" role="group" aria-labelledby={LOOKS_LABEL_ID} className="mt-1.5">
      <div id={LOOKS_LABEL_ID} className="mb-1 text-[10.5px] text-ink-400">{LOOKS_LABEL}</div>
      <div className="grid grid-cols-3 gap-1">
        {LOOKS_CHOICES.map((choice) => {
          const on = chosen === choice.id
          return (
            <button
              key={choice.label}
              type="button"
              data-caption-looks-choice={choice.id ?? 'one'}
              aria-pressed={on}
              disabled={!enabled}
              onClick={() => setCaptionLooks(choice.id)}
              className={`whitespace-nowrap rounded px-1.5 py-1 text-[10px] transition-colors disabled:opacity-40 ${lit(on)}`}
            >
              {choice.label}
            </button>
          )
        })}
      </div>
      {enabled && chosen !== null && (
        <p data-caption-looks-line="" className="mt-1 text-[10px] leading-snug text-ink-600">
          {looksLine(indic, textStyle)}
        </p>
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- graphics */

/** The section's words (docs/CLIPS.md §6.5's UI); the census rows match them. */
export const GRAPHICS = 'Graphics'
export const ACCENT_COLOUR = 'Accent colour'
/** The switch's words (docs/CLIPS.md §6.14, "Off per project"). */
export const GRAPHIC_SOUNDS = 'Graphic sounds'

/**
 * The Graphics section's "Graphic sounds" switch (docs/CLIPS.md §6.14, "Off
 * per project"), beside the style tiles: `Project.graphics.sound`, on when
 * absent; a press calls `setGraphicSounds` with the other value. The same
 * switch markup as Smart placement's. No state of its own, so a test can
 * call it.
 */
export function GraphicSoundsToggle(): ReactNode {
  const on = useEditor((s) => s.project.graphics?.sound !== false)
  const setGraphicSounds = useEditor((s) => s.setGraphicSounds)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-graphic-sounds=""
      onClick={() => setGraphicSounds(!on)}
      className="flex w-full items-center justify-between rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-300 transition-colors hover:bg-ink-700 hover:text-ink-100"
    >
      <span>{GRAPHIC_SOUNDS}</span>
      <span
        aria-hidden
        className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${on ? 'bg-accent-500' : 'bg-ink-600'}`}
      >
        <span
          className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${on ? 'left-3.5' : 'left-0.5'}`}
        />
      </span>
    </button>
  )
}

/**
 * The sample the Graphics section's tile draws (§6.5's UI: "a fixed
 * `counter` sample at its settled frame (a UI sample, not a claim)"): a
 * number as said, through the counter's own drawer. Placed by a box nearly
 * the tile's whole, not a third of the frame, since a tile is not a frame,
 * as the caption sample is centred and enlarged (`captionSample`).
 */
const SAMPLE_VALUE = '10,00,000'
export const GRAPHIC_SAMPLE: GraphicSpec = Object.freeze({
  data: { template: 'counter', value: SAMPLE_VALUE, label: 'views' },
  seconds: 2.5,
  beats: [0.5],
  place: { auto: false, box: { x: 0.04, y: 0.04, width: 0.92, height: 0.92 } },
  seed: 1,
  version: 0
}) as GraphicSpec

/** The rate the sample is timed at; it only picks which frame is the settled one. */
const SAMPLE_FPS = 30

/**
 * The sample's draw list at its settled frame, the last moving frame
 * (`graphicMovingFrames` − 1, what the Preview holds past it), at a tile's
 * size in device pixels: what the tile paints with `paintDrawList2d`.
 */
export function graphicSampleList(style: GraphicStyle, width: number, height: number, measure: TextMeasure): DrawList {
  const total = Math.round(GRAPHIC_SAMPLE.seconds * SAMPLE_FPS)
  const settled = Math.max(0, graphicMovingFrames(GRAPHIC_SAMPLE, style, SAMPLE_FPS, total) - 1)
  return drawListAt(GRAPHIC_SAMPLE, style, settled, SAMPLE_FPS, { width, height }, measure)
}

/** The ids the Graphics section's text style picker may show (§6.3's `GRAPHIC_TEXT_STYLES`), one array so the picker's memo holds. */
export const GRAPHIC_TEXT_STYLE_IDS: readonly string[] = Object.freeze(GRAPHIC_TEXT_STYLES.map((t) => t.id))

/** The picker's TextSpec for a style's text style and face, kept while they hold so its tiles are not redrawn on every edit. */
let pickerSpec: { key: string; spec: TextSpec } | null = null
function graphicPickerSpec(style: GraphicStyle): TextSpec {
  const key = `${style.textStyleId}|${style.font}`
  if (pickerSpec?.key !== key) {
    const spec = textSpecOf(SAMPLE_VALUE, { textStyleId: style.textStyleId, font: style.font, px: 100, align: 'center' }, { x: 0, y: 0, width: 0, height: 500 })
    pickerSpec = { key, spec }
  }
  return pickerSpec.spec
}

/** A colour as `<input type="color">` takes it: `#rrggbb`, lower case; a 3-digit hex widened, anything else the 3dit blue. */
function colourInputValue(colour: string): string {
  if (/^#[0-9a-f]{6}$/i.test(colour)) return colour.toLowerCase()
  if (/^#[0-9a-f]{3}$/i.test(colour)) return `#${[...colour.slice(1)].map((c) => c + c).join('')}`.toLowerCase()
  if (/^#[0-9a-f]{8}$/i.test(colour)) return colour.slice(0, 7).toLowerCase()
  return '#2563eb'
}

/** The tile: the sample painted by `paintDrawList2d` in this style, redrawn when the style or a face changes. */
function GraphicSample({ style }: { style: GraphicStyle }): ReactNode {
  const ref = useRef<HTMLCanvasElement | null>(null)
  const ensureFont = useCatalog((s) => s.ensureFont)
  const loadedFonts = useCatalog((s) => s.loadedFonts)
  const key = JSON.stringify(style)

  useEffect(() => {
    void ensureFont(style.font)
  }, [style.font, ensureFont])

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    // Sized from the element, as the style tiles are (TextStylePicker's Tile).
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(canvas.clientWidth * dpr)
    const h = Math.round(canvas.clientHeight * dpr)
    if (w < 8 || h < 8) return
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    try {
      paintDrawList2d(ctx, graphicSampleList(JSON.parse(key) as GraphicStyle, w, h, graphicMeasure()))
    } catch {
      // A sample that cannot draw must not take the strip down.
    }
  }, [key, loadedFonts])

  return (
    <div className="relative h-16 w-full overflow-hidden rounded-md border border-ink-850 bg-stage">
      <canvas ref={ref} className="pointer-events-none absolute inset-0 size-full" />
    </div>
  )
}

/**
 * OUTPUT's Graphics section (docs/CLIPS.md §6.5's UI), under the captions:
 * the seven presets as rows in the captions' manner (name and face, the
 * chosen one lit), a sample tile, the text style picker limited to
 * `GRAPHIC_TEXT_STYLES`, and the accent colour beside the `accent` preset.
 * Picking a preset keeps the text style and the accent (`setGraphicsStyle`);
 * either action rebakes every graphic clip (store.ts). No state of its own,
 * so a test can call it.
 */
export function GraphicsSection(): ReactNode {
  const project = useEditor((s) => s.project)
  const setGraphicsStyle = useEditor((s) => s.setGraphicsStyle)
  const setGraphicsOverride = useEditor((s) => s.setGraphicsOverride)
  const style = graphicStyleOf(project, {})
  const accent = resolveGraphicStyle('accent', project.graphics?.overrides).palette.accent
  return (
    <div data-graphics-section="">
      <div className="mb-1 text-[11px] text-ink-400">{GRAPHICS}</div>
      <div className="grid gap-1">
        {GRAPHIC_STYLES.map((preset) => (
          <div key={preset.id} className="grid gap-1">
            <button
              data-graphic-style={preset.id}
              onClick={() => setGraphicsStyle(preset.id)}
              className={`flex items-center justify-between rounded px-2 py-1.5 text-[11px] transition-colors ${
                style.id === preset.id ? 'bg-ink-700 text-ink-200' : 'bg-ink-800 text-ink-400 hover:bg-ink-700'
              }`}
            >
              <span>{preset.name}</span>
              <span className="text-[10px] text-ink-600">{preset.font}</span>
            </button>
            {preset.id === 'accent' && (
              <label className="flex items-center gap-2 px-2">
                <span className="text-[10.5px] text-ink-400">{ACCENT_COLOUR}</span>
                <input
                  type="color"
                  data-graphic-accent=""
                  value={colourInputValue(accent)}
                  {...stepStarts}
                  onChange={(e) => writeInStep(e, () => setGraphicsOverride('palette.accent', e.target.value))}
                  className="h-5 w-8 shrink-0 cursor-pointer rounded border border-ink-700 bg-transparent"
                />
              </label>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1">
        <GraphicSoundsToggle />
      </div>
      <div className="mt-1.5">
        <GraphicSample style={style} />
      </div>
      <div className="mt-1.5">
        <TextStylePicker
          spec={graphicPickerSpec(style)}
          ids={GRAPHIC_TEXT_STYLE_IDS}
          onPick={(id) => setGraphicsOverride('textStyleId', id)}
        />
      </div>
    </div>
  )
}

/* ----------------------------------------------------------------- my look */

/** "My look"'s words (docs/CLIPS.md §10, step 7's first bullet); the census rows match them. The refusals and notes are shared/look.ts's. */
export const LOOK_EMPTY =
  'A look is your caption style and graphic style kept together, to use again on any project. Set both above, then save them here.'
export const LOOK_HINT = 'Click a look to use it on this project.'
export const LOOK_SAVE_OPEN = 'Save this look'
export const LOOK_IMPORT = 'Import a look'
export const LOOK_NAME_PLACEHOLDER = 'Name this look'
export const LOOK_AUTHOR_PLACEHOLDER = 'Made by (optional)'
export const LOOK_LICENCE_PLACEHOLDER = 'Licence line (optional)'
export const LOOK_SAVE = 'Save'
export const LOOK_CANCEL = 'Cancel'
export const LOOK_EXPORT_TITLE = 'Export this look to a file you can share'
/** Remove asks nothing, as forgetting an export preset asks nothing; the title says how to have it back. */
export const LOOK_REMOVE_TITLE = 'Remove this look from the list. To have it back, save it again or import its file.'

/**
 * OUTPUT's "My look" section (docs/CLIPS.md §10; creator style, piece 2),
 * after Graphics: the saved looks as rows (a click applies one, in ONE undo
 * step for both styles, `applySavedLook`; the row whose resolved styles are
 * the project's is lit, `lookIsApplied`, a comparison, never a stored flag),
 * each with Export and Remove; "Save this look" opens a form of three boxes
 * (the name, and the header's two optional lines; Enter saves, Escape
 * leaves; an empty name stays open and says why); "Import a look". What
 * the last look action had to say (`lookNotes`: a refused file's reason, a
 * changed file's notes, an export's file name) is shown under it, inline,
 * as the Upload panel's folder name says its problem. A long name is cut
 * with an ellipsis and whole in the row's title. No state of its own (the
 * form's is the store's `lookDraft`), so a test can call it.
 */
export function LookSection(): ReactNode {
  const project = useEditor((s) => s.project)
  const looks = useEditor((s) => s.savedLooks)
  const notes = useEditor((s) => s.lookNotes)
  const draft = useEditor((s) => s.lookDraft)
  const applySavedLook = useEditor((s) => s.applySavedLook)
  const exportSavedLook = useEditor((s) => s.exportSavedLook)
  const removeSavedLook = useEditor((s) => s.removeSavedLook)
  const importLookFile = useEditor((s) => s.importLookFile)
  const startLookSave = useEditor((s) => s.startLookSave)
  const setLookDraft = useEditor((s) => s.setLookDraft)
  const commitLookDraft = useEditor((s) => s.commitLookDraft)
  const cancelLookSave = useEditor((s) => s.cancelLookSave)

  const keys = (e: { key: string; nativeEvent?: { isComposing?: boolean }; preventDefault: () => void; stopPropagation: () => void }): void => {
    // The Enter that confirms a word in an input method (a script typed by
    // transliteration) is not the person's Enter: the name is half typed.
    if (e.nativeEvent?.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      void commitLookDraft()
    } else if (e.key === 'Escape') {
      // Handled: leaving the form must not also leave full screen.
      e.preventDefault()
      e.stopPropagation()
      cancelLookSave()
    }
  }
  const box = 'w-full min-w-0 rounded border border-ink-600 bg-ink-900 px-1.5 py-1 text-[11px] text-ink-100 outline-none placeholder:text-ink-600 focus:border-accent-500'
  const small = 'rounded px-2 py-1.5 text-[11px] transition-colors'

  return (
    <div data-look-section="" className="min-w-0">
      <div className="mb-1 text-[11px] text-ink-400">{LOOK_SECTION_LABEL}</div>
      <p className="mb-1.5 text-[10px] leading-snug text-ink-600">{looks.length === 0 ? LOOK_EMPTY : LOOK_HINT}</p>
      {looks.length > 0 && (
        <div className="mb-1 grid gap-1">
          {looks.map((look) => {
            const chosen = lookIsApplied(project, look)
            return (
              <div key={look.name} className="flex min-w-0 items-center gap-1">
                <button
                  type="button"
                  data-look-row={look.name}
                  aria-pressed={chosen}
                  title={look.name}
                  onClick={() => applySavedLook(look.name)}
                  className={`flex min-w-0 flex-1 items-center ${small} text-left ${
                    chosen ? 'bg-ink-700 text-ink-200' : 'bg-ink-800 text-ink-400 hover:bg-ink-700'
                  }`}
                >
                  <span className="truncate">{look.name}</span>
                </button>
                <button
                  type="button"
                  data-look-export={look.name}
                  title={LOOK_EXPORT_TITLE}
                  onClick={() => void exportSavedLook(look.name)}
                  className="shrink-0 rounded p-1 text-ink-600 hover:bg-ink-800 hover:text-ink-200"
                >
                  <Download size={11} />
                </button>
                <button
                  type="button"
                  data-look-remove={look.name}
                  title={LOOK_REMOVE_TITLE}
                  onClick={() => void removeSavedLook(look.name)}
                  className="shrink-0 rounded p-1 text-ink-600 hover:bg-ink-800 hover:text-red-800"
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>
      )}
      {draft !== null && (
        <div data-look-form="" className="mb-1 grid gap-1 rounded bg-ink-850 p-1.5">
          <input
            data-look-name=""
            autoFocus
            value={draft.name}
            maxLength={LOOK_NAME_MAX}
            placeholder={LOOK_NAME_PLACEHOLDER}
            onChange={(e) => setLookDraft({ name: e.target.value })}
            onKeyDown={keys}
            className={box}
          />
          <input
            data-look-author=""
            value={draft.author}
            maxLength={LOOK_AUTHOR_MAX}
            placeholder={LOOK_AUTHOR_PLACEHOLDER}
            onChange={(e) => setLookDraft({ author: e.target.value })}
            onKeyDown={keys}
            className={box}
          />
          <input
            data-look-licence=""
            value={draft.licence}
            maxLength={LOOK_LICENCE_MAX}
            placeholder={LOOK_LICENCE_PLACEHOLDER}
            onChange={(e) => setLookDraft({ licence: e.target.value })}
            onKeyDown={keys}
            className={box}
          />
          <div className="flex gap-1">
            <button
              type="button"
              data-look-save=""
              onClick={() => void commitLookDraft()}
              className={`flex-1 ${small} bg-accent-500 text-ink-950 hover:bg-accent-400`}
            >
              {LOOK_SAVE}
            </button>
            <button
              type="button"
              data-look-cancel=""
              onClick={cancelLookSave}
              className={`flex-1 ${small} bg-ink-800 text-ink-400 hover:bg-ink-700 hover:text-ink-200`}
            >
              {LOOK_CANCEL}
            </button>
          </div>
        </div>
      )}
      <div className="flex gap-1">
        {draft === null && (
          <button
            type="button"
            data-look-save-open=""
            onClick={startLookSave}
            className={`min-w-0 flex-1 truncate ${small} bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-ink-100`}
          >
            {LOOK_SAVE_OPEN}
          </button>
        )}
        <button
          type="button"
          data-look-import=""
          onClick={() => void importLookFile()}
          className={`min-w-0 flex-1 truncate ${small} bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-ink-100`}
        >
          {LOOK_IMPORT}
        </button>
      </div>
      {notes.length > 0 && (
        <div data-look-notes="" className="mt-1.5 space-y-0.5">
          {notes.map((note, i) => (
            <p key={i} className="break-words text-[10.5px] leading-snug text-ink-400">
              {note}
            </p>
          ))}
        </div>
      )}
    </div>
  )
}

export function OutputStrip(): ReactNode {
  const project = useEditor((s) => s.project)
  const open = useEditor((s) => s.outputOpen)
  const setOutputOpen = useEditor((s) => s.setOutputOpen)
  const setFrameRate = useEditor((s) => s.setFrameRate)
  const setLoudness = useEditor((s) => s.setLoudness)
  const setCaptionStyle = useEditor((s) => s.setCaptionStyle)
  const setCaptionsEnabled = useEditor((s) => s.setCaptionsEnabled)
  const transcriptCount = Object.keys(project.transcripts).length
  const setCaptionOverride = useEditor((s) => s.setCaptionOverride)
  const clearCaptionOverrides = useEditor((s) => s.clearCaptionOverrides)
  const [pickingFont, setPickingFont] = useState(false)
  const loadedFonts = useCatalog((s) => s.loadedFonts)
  const catalog = useCatalog((s) => s.catalog)

  const style = resolveStyle(
    project.captions.styleId,
    project.captions.overrides as StyleOverrides | undefined
  )
  const hasOverrides = Object.keys(project.captions.overrides ?? {}).length > 0
  /*
   * The route the export will take for these captions (`captionRoute`, the
   * one the export and the preview ask, with the same catalogue families), once
   * per edit: a transcript's words are not joined on every render of the strip.
   */
  const captionRouting = useMemo(() => captionRoute(project, catalogFamilies(catalog)), [project, catalog])
  const fontReady = loadedFonts.has(style.fontFamily)

  /*
   * A caption the style pickers can draw.
   *
   * Both pickers preview a TextSpec, so a caption becomes one — built by the
   * same function the export uses, with a word lit, so what a tile shows is
   * genuinely this style with this highlight rather than an impression of it.
   * Centred and enlarged only because a tile is not a frame: at a caption's real
   * size and position it would be four pixels tall in the corner of the tile.
   *
   * Two short words, and no more. A tile is 38 pixels tall and the picker draws
   * into it at nearly half that in type, so a line long enough to wrap fills the
   * tile edge to edge — measured: "YOUR WORDS HERE" came out clipped top and
   * bottom, and "YOUR WORDS" still touched both. Two words is the minimum that
   * shows a highlight against a base, and short ones stay on one row.
   */
  const captionSample = useMemo<TextSpec>(() => {
    const words = 'GO BIG'.split(' ').map((text, index) => ({
      index,
      text,
      startMs: index * 300,
      endMs: index * 300 + 300,
      confidence: 1
    }))
    return {
      ...captionSpec(style, words, 1),
      position: 'center',
      offsetY: 0,
      size: 0.2
    }
  }, [style])

  return (
    <Strip
      id="output"
      name="OUTPUT"
      open={open}
      onToggle={() => setOutputOpen(!open)}
      showTitle="Show the output settings: frame rate, loudness, captions"
      hideTitle="Hide the output settings"
      summary={outputSummary(project)}
    >
      <div className="space-y-3 p-3">
        {/*
          The project's frame rate, changeable with work in it: frames are the
          model's unit, so every clip is converted by the ratio and no cut
          moves by more than half a frame (shared/project/frameRate.ts).
        */}
        <div>
          <div className="mb-1.5 text-[11px] text-ink-400">Frame rate</div>
          <div className="grid grid-cols-5 gap-1">
            {FRAME_RATES.map((rate) => (
              <button
                key={rate}
                onClick={() => setFrameRate(rate)}
                title={
                  rate === 25 || rate === 50
                    ? `${rate} fps — PAL, what cameras set up for Europe and India shoot`
                    : `${rate} fps`
                }
                className={`rounded px-1 py-1.5 text-[11px] tabular-nums transition-colors ${
                  project.settings.fps === rate
                    ? 'bg-accent-500 text-ink-950'
                    : 'bg-ink-800 text-ink-400 hover:bg-ink-700 hover:text-ink-200'
                }`}
              >
                {rate}
              </button>
            ))}
          </div>
          <div className="mt-1.5 text-[10.5px] leading-snug text-ink-600">
            Match the camera: footage at 25 in a 30 project repeats a frame in every five.
          </div>
        </div>

        {/*
          Loudness sits with the other things that describe the FILE, not with
          the clip's own Sound row. It is a property of the export: every clip,
          every track and the music all measured together after the mix.
        */}
        <div>
          <div className="mb-1.5 text-[11px] text-ink-400">Loudness</div>
          {/*
            Two columns, not four. The panel is narrow enough at its default
            width that four turned "Broadcast" into "Broad" — and a row of
            clipped words is worse than a row half as wide, because the one
            thing a preset button has to do is say what it is.
          */}
          <div className="grid grid-cols-2 gap-1">
            {([['Off', undefined] as const] as readonly (readonly [string, number | undefined])[])
              .concat(LOUDNESS_TARGETS.map((t) => [t.label, t.lufs] as const))
              .map(([label, lufs]) => {
                const active = (project.settings.loudness ?? undefined) === lufs
                return (
                  <button
                    key={label}
                    onClick={() => setLoudness(lufs)}
                    title={
                      lufs === undefined
                        ? 'Export at whatever level the sources happen to be'
                        : `${lufs} LUFS — ${LOUDNESS_TARGETS.find((t) => t.lufs === lufs)?.hint}`
                    }
                    className={`flex items-baseline justify-center gap-1 rounded px-2 py-1.5 text-[11px] transition-colors ${
                      active
                        ? 'bg-accent-500 text-ink-950'
                        : 'bg-ink-800 text-ink-400 hover:bg-ink-700 hover:text-ink-200'
                    }`}
                  >
                    {label}
                    {lufs !== undefined && (
                      <span className={`text-[9px] tabular-nums ${active ? 'text-ink-950' : 'text-ink-600'}`}>
                        {lufs}
                      </span>
                    )}
                  </button>
                )
              })}
          </div>
          <div className="mt-1.5 text-[10.5px] leading-snug text-ink-600">
            {project.settings.loudness === undefined
              ? 'Two exports can land at noticeably different levels.'
              : `Every export measured to ${project.settings.loudness} LUFS, so one is as loud as the next.`}
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <span className="text-[11px] text-ink-400">Captions</span>
            <div className="flex items-center gap-1">
              {/*
                Reset lived inside the Highlight colour row, pushed right with
                ml-auto — so a button that wipes the font, the size, the words
                per line, the style and the animation read as if it belonged to
                the colour beside it.
              */}
              <button
                onClick={clearCaptionOverrides}
                disabled={!hasOverrides}
                className="rounded px-1.5 py-0.5 text-[10px] text-ink-600 hover:bg-ink-800 hover:text-ink-200 disabled:opacity-30"
              >
                Reset edits
              </button>
              <button
                onClick={() => setCaptionsEnabled(!project.captions.enabled)}
                className={`rounded px-1.5 py-0.5 text-[10px] transition-colors ${
                  project.captions.enabled
                    ? 'bg-accent-500 text-ink-950'
                    : 'bg-ink-800 text-ink-400 hover:bg-ink-700'
                }`}
              >
                {project.captions.enabled ? 'On' : 'Off'}
              </button>
            </div>
          </div>

          {/*
            What this is, in one line.

            Captions and text cards share a painter, a style library and an
            animation library, so on screen they can look identical — and the
            panels gave no clue which to reach for. The difference is where the
            words come from and how many there are: captions are spoken words,
            timed automatically, for the whole project; a text card is one line
            you type and place yourself.
          */}
          <p className="mb-1.5 text-[10px] leading-snug text-ink-600">
            Spoken words from the transcript, timed automatically across the whole project.
            To type one line yourself, use <span className="text-ink-400">+ Text</span>.
          </p>
          <div className="grid gap-1">
            {CAPTION_STYLES.map((preset) => (
              <button
                key={preset.id}
                onClick={() => setCaptionStyle(preset.id)}
                disabled={!project.captions.enabled}
                className={`flex items-center justify-between rounded px-2 py-1.5 text-[11px] transition-colors disabled:opacity-40 ${
                  project.captions.styleId === preset.id
                    ? 'bg-ink-700 text-ink-200'
                    : 'bg-ink-800 text-ink-400 hover:bg-ink-700'
                }`}
              >
                <span className="flex items-center gap-1">
                  {preset.label}
                  {preset.animated && (
                    <Sparkles
                      size={9}
                      className="text-accent-400"
                    />
                  )}
                </span>
                <span className="text-[10px] text-ink-600">{preset.fontFamily}</span>
              </button>
            ))}
          </div>
          {/*
            Looks in turn, under the presets they are made from: what look the
            captions take, before the controls that edit look 1. Always drawn,
            greyed with the presets while captions are off, so a project saved
            with two or three looks can always be set back to one.
          */}
          <CaptionLooksRow indic={captionRouting.indic} textStyle={style.textStyleId !== undefined} />
          {/* Under the look chosen: its font comes with the asset library and is not here (LibraryFontLine). */}
          {project.captions.enabled && (
            <LibraryFontLine families={lookFamilies(style, project.captions.looks)} className="mt-1 text-[10px] leading-snug text-ink-600" />
          )}
          {project.captions.enabled && (
            <div className="mt-1.5">
              {/*
                The same two libraries the text clips use.

                Captions were the one place that could not reach them, which is
                backwards: a caption is the most-seen type in a short video, and
                the looks the reference packs are built from are all here. A
                style or an animation moves the captions onto the drawn path —
                libass can burn in a flat caption for free, but it has no
                gradient, no glow and no per-word easing to give.
              */}
              <TextStylePicker
                spec={captionSample}
                onPick={(id) => setCaptionOverride('textStyleId', id)}
              />
              <div className="mt-1.5">
                <TextAnimationPicker
                  spec={captionSample}
                  onPick={(id) => setCaptionOverride('animationId', id)}
                />
              </div>

              <button
                onClick={() => setPickingFont((v) => !v)}
                className="mt-1.5 flex w-full items-center justify-between rounded bg-ink-800 px-2 py-1.5 text-[11px] text-ink-400 hover:bg-ink-700 hover:text-ink-200"
              >
                <span>Font</span>
                <span
                  className="max-w-[60%] truncate text-ink-200"
                  style={fontReady ? { fontFamily: `"${style.fontFamily}", sans-serif` } : undefined}
                >
                  {style.fontFamily}
                </span>
              </button>

              {pickingFont && (
                // A full-height overlay rather than an inline box: 81 families in
                // a 224px scroller reads as "there are only four fonts".
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/70 p-10">
                  <div
                    className="flex h-full max-h-[680px] w-full max-w-md flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900 shadow-2xl"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <FontPicker
                      value={style.fontFamily}
                      defaultFamily={styleById(project.captions.styleId).fontFamily}
                      onChange={(family) => {
                        setCaptionOverride('fontFamily', captionFontOverride(project.captions.styleId, family))
                        setPickingFont(false)
                      }}
                      onClose={() => setPickingFont(false)}
                    />
                  </div>
                </div>
              )}

              {/*
                The same control, in the same units, as the text card's.

                This was a hand-rolled range in POINTS against a 1080-tall
                reference while the text card's Size was the shared Slider in
                PER CENT — two sliders with the same label, different widgets
                and different numbers for the same idea. Captions are authored
                against the reference frame, so the conversion happens here and
                the panel reads the way its neighbour does.
              */}
              <div className="mt-1.5 space-y-1.5">
                {/* Its range and step are Best clips' Custom size's too (captionChoice.ts CAPTION_SIZE_PERCENT). */}
                <Slider
                  label="Size"
                  value={sizePercentOf(style.fontSize)}
                  min={CAPTION_SIZE_PERCENT.min}
                  max={CAPTION_SIZE_PERCENT.max}
                  step={CAPTION_SIZE_PERCENT.step}
                  suffix="%"
                  onChange={(v) => setCaptionOverride('fontSize', fontSizeOfPercent(v))}
                />
                <Slider
                  label="Words"
                  value={style.wordsPerLine}
                  min={1}
                  max={8}
                  suffix=""
                  onChange={(v) => setCaptionOverride('wordsPerLine', v)}
                />

                {/*
                  Position, which captions always supported and never exposed.

                  `CaptionStyle.position` and `marginV` were both honoured all
                  the way through resolve, layout and render — there was simply
                  no control, so the only way to move a caption was to give up
                  and use a text card instead. That is a large part of why text
                  cards looked like the better captions.
                */}
                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[10.5px] text-ink-400">Place</span>
                  <div className="grid flex-1 grid-cols-3 gap-1">
                    {(['top', 'center', 'bottom'] as const).map((place) => (
                      <button
                        key={place}
                        onClick={() => setCaptionOverride('position', place)}
                        className={`rounded px-1.5 py-1 text-[10px] capitalize transition-colors ${
                          style.position === place
                            ? 'bg-accent-500 text-ink-950'
                            : 'bg-ink-800 text-ink-300 hover:bg-ink-700 hover:text-ink-100'
                        }`}
                      >
                        {place === 'center' ? 'Middle' : place}
                      </button>
                    ))}
                  </div>
                </div>

                {style.position !== 'center' && (
                  <Slider
                    label="Margin"
                    value={Math.round((style.marginV / REFERENCE_HEIGHT) * 100)}
                    min={0}
                    max={40}
                    suffix="%"
                    onChange={(v) =>
                      setCaptionOverride('marginV', Math.round((v / 100) * REFERENCE_HEIGHT))
                    }
                  />
                )}

                <SmartPlacementToggle />

                <div className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-[10.5px] text-ink-400">Colour</span>
                  <input
                    type="color"
                    value={style.primaryColor}
                    {...stepStarts}
                    onChange={(e) => writeInStep(e, () => setCaptionOverride('primaryColor', e.target.value))}
                    title="The words"
                    className="h-5 w-8 shrink-0 cursor-pointer rounded border border-ink-700 bg-transparent"
                  />
                  <input
                    type="color"
                    value={style.highlightColor}
                    {...stepStarts}
                    onChange={(e) => writeInStep(e, () => setCaptionOverride('highlightColor', e.target.value))}
                    title="The word being spoken"
                    className="h-5 w-8 shrink-0 cursor-pointer rounded border border-ink-700 bg-transparent"
                  />
                  <span className="text-[10px] text-ink-600">words · spoken</span>
                </div>
              </div>
            </div>
          )}

          {captionRouting.route === 'canvas' && project.captions.enabled && (
            <div className="mt-1.5 rounded border border-accent-500/40 bg-accent-500/10 px-2 py-1.5">
              <div className="text-[10.5px] leading-snug text-accent-300">
                {/*
                  Which path these captions take, said plainly and accurately.

                  This used to warn that the export ran a second pass, which it
                  did — and which cost about five times the render. It does not
                  any more: the captions are drawn to a few pictures first and
                  composited by the ordinary graph.

                  It shows for a plain style on a Hindi or Telugu track too
                  (docs/CLIPS.md §16.66 (a)), so the cost is against burning
                  them in, not against a plain style, and the third sentence
                  says why such a track is drawn. It shows for any track with
                  looks in turn as well (captionRoute sends such a track to the
                  canvas whole), where the first two sentences hold as written.
                  And for a one-look track in a face libass cannot find by its
                  name (captionRoute's `face`, only when the catalogue has the
                  face): its own sentence says why.

                  The second sentence says only that the export is slower
                  (CAPTIONS_DRAWN_COST, fine-tuning Round 5, item 12).
                */}
                These captions are drawn rather than burned in. {CAPTIONS_DRAWN_COST}
                {captionRouting.indic &&
                  ' Their letters join, which burned-in captions cannot do on Windows, so they are drawn on every computer.'}
                {captionRouting.face && !captionRouting.indic && (
                  <>
                    {' '}
                    {CAPTIONS_DRAWN_FACE}
                  </>
                )}
              </div>
            </div>
          )}

          {transcriptCount === 0 && project.captions.enabled && (
            <div className="mt-1.5 text-[10.5px] leading-snug text-ink-600">
              Nothing transcribed yet — captions will be skipped on export.
            </div>
          )}
        </div>

        <GraphicsSection />

        <LookSection />
      </div>
    </Strip>
  )
}
