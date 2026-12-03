import type { Segment, Word } from '../transcript'
import type { CaptionStyle } from './style'
import { assTimeMs, placedStyle, type Third } from './placement'
import { LOOK_ASS_NAMES, lookIndexOf } from './looks'

/**
 * Generate an ASS subtitle file with word-level highlighting.
 *
 * ffmpeg's libass renderer handles this natively, which means captions need no
 * frame server, no compositing step, and no new runtime — and it stays as the
 * deterministic fallback once the Chromium graphics layer exists for the effects
 * ASS genuinely cannot do (3D transforms, masks, kinetic typography).
 */

/** The reference height every style dimension is authored against. */
export const REFERENCE_HEIGHT = 1080

export interface AssOptions {
  width: number
  height: number
  style: CaptionStyle
  /** Shifts every cue, for a clip trimmed away from the source origin. */
  offsetMs?: number
  /** Drop cues outside this window (clip bounds in source time). */
  rangeMs?: { startMs: number; endMs: number }
  /**
   * Source ms no cue may last past: where the next clip on the caption track
   * begins over this one (captions/timeline.ts `captionEnds`, the incoming
   * clip owns an overlap). A line cut there ends there. Absent: a cue holds
   * to the next word's start as it always did.
   */
  untilMs?: number
  /**
   * Smart placement (docs/CLIPS.md §5.4): the third a line takes, asked once
   * per line with the SOURCE ms of its first word in `rangeMs` (§5.2 rule 4:
   * the shot where it starts). Null, or the style's own third, leaves the
   * line as the style places it. buildTimelineCaptions maps the ms onto the
   * project frame libass first draws the cue on (placement.ts `libassLineFrame`).
   */
  thirdAt?: (sourceMs: number) => Third | null
  /**
   * Caption looks in turn (captions/looks.ts `captionLookStyles`): the looks,
   * look 1 being `style` itself. Each gets a Style line (`LOOK_ASS_NAMES`) and
   * each line's events name its look's (`lookIndexOf` over the line's number
   * among the groups of these words). Absent, or one look: the one "Default"
   * style, the file as it always was.
   */
  looks?: readonly CaptionStyle[]
}

/**
 * ASS colours are &HAABBGGRR — byte-reversed from hex, and alpha is INVERTED
 * (00 is fully opaque). Getting either wrong yields silently wrong colours
 * rather than an error.
 */
export function toAssColor(hex: string, alpha = 0): string {
  /*
   * Exactly six hex digits, or white: the colour comes from the project, and
   * six characters of anything else (a comma, a line break, a brace) start a
   * new field, a new section or an override tag in the caption file.
   */
  const given = String(hex).replace('#', '').trim()
  const clean = /^[0-9a-f]{6}$/i.test(given) ? given : 'FFFFFF'
  const r = clean.slice(0, 2)
  const g = clean.slice(2, 4)
  const b = clean.slice(4, 6)
  const a = alpha.toString(16).padStart(2, '0')
  return `&H${a}${b}${g}${r}`.toUpperCase()
}

/**
 * ASS timestamps are H:MM:SS.cc — centiseconds, and the hour is not padded.
 * The time written is placement.ts `assTimeMs`: the rounded ms, its last
 * digit dropped — which libass then draws from (`libassLineFrame`).
 */
export function toAssTime(ms: number): string {
  const total = assTimeMs(ms)
  const centis = Math.floor((total % 1000) / 10)
  const seconds = Math.floor(total / 1000) % 60
  const minutes = Math.floor(total / 60_000) % 60
  const hours = Math.floor(total / 3_600_000)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${hours}:${pad(minutes)}:${pad(seconds)}.${pad(centis)}`
}

/** Alignment values in the numpad layout libass uses. */
function alignment(position: CaptionStyle['position']): number {
  if (position === 'top') return 8
  if (position === 'center') return 5
  return 2
}

/** Braces delimit override tags, so literal ones must not reach the renderer. */
function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\{/g, '\\{').replace(/\}/g, '\\}')
}

/** Split words into on-screen groups, never breaking across a segment. */
export function groupWords(segments: Segment[], words: Word[], perLine: number): Word[][] {
  const groups: Word[][] = []
  const size = Math.max(1, Math.floor(perLine))

  for (const segment of segments) {
    const inSegment = words.filter((w) => w.index >= segment.wordStart && w.index <= segment.wordEnd)
    for (let i = 0; i < inSegment.length; i += size) {
      const group = inSegment.slice(i, i + size)
      if (group.length > 0) groups.push(group)
    }
  }
  return groups
}

/**
 * How much of the frame's width a subtitle keeps clear, each side.
 *
 * Shared with the preview so the wrap point is the same in both. Six percent is
 * comfortably inside the action-safe area and clear of the interface a phone
 * paints over the bottom corners.
 */
export const CAPTION_MARGIN = 0.06

/** A family as the style line may hold it, or null: no control character, no comma, none of a tag's braces or backslash. */
function assFamily(value: unknown): string | null {
  // eslint-disable-next-line no-control-regex
  return typeof value === 'string' && value.trim() !== '' && !/[\u0000-\u001f\u007f,{}\\]/.test(value) ? value : null
}

export function buildAss(segments: Segment[], words: Word[], options: AssOptions): string {
  const { width, height, style } = options
  const offset = options.offsetMs ?? 0

  // One scale factor drives every dimension, so a style holds its proportions
  // whether it renders into 1080x1920 or 1920x1080.
  const scale = height / REFERENCE_HEIGHT
  const marginH = Math.round(width * CAPTION_MARGIN)
  const looks = [style, ...(options.looks ?? []).slice(1, LOOK_ASS_NAMES.length)]

  /** One look's Style line: every dimension through the one scale factor. */
  const styleLine = (name: string, look: CaptionStyle): string => {
    // The family is a field of a comma-separated line: one holding a comma, a line break or a tag's characters is the first style's own, never written.
    const family = assFamily(look.fontFamily) ?? assFamily(style.fontFamily) ?? 'Arial'
    const fontSize = Math.round(look.fontSize * scale)
    const outline = Math.max(0, Math.round(look.outlineWidth * scale))
    const shadow = Math.max(0, Math.round(look.shadowDepth * scale))
    const marginV = Math.round(look.marginV * scale)
    return [
      `Style: ${name}`,
      family,
      String(fontSize),
      toAssColor(look.primaryColor),
      toAssColor(look.highlightColor),
      toAssColor(look.outlineColor),
      toAssColor('#000000', 0x80),
      look.bold ? '-1' : '0',
      '0', '0', '0',
      '100', '100', '0', '0',
      '1',
      String(outline),
      String(shadow),
      String(alignment(look.position)),
      String(marginH),
      String(marginH),
      String(marginV),
      '1'
    ].join(',')
  }

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${Math.round(width)}`,
    `PlayResY: ${Math.round(height)}`,
    /*
     * 0, not 2.
     *
     * WrapStyle 2 tells libass NOT to wrap, so a long subtitle ran past the
     * margins it had just been given and off the edge of the frame. 0 is smart
     * wrapping: lines are broken inside the margins and balanced in length,
     * which is what a subtitle is supposed to do. The preview wraps to the same
     * margin, so the two agree.
     */
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour,' +
      ' Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline,' +
      ' Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...looks.map((look, i) => styleLine(LOOK_ASS_NAMES[i], look)),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
  ]

  const events: string[] = []
  const range = options.rangeMs
  // A word the clip shows: inside `rangeMs` when there is one.
  const shown = (w: Word): boolean => !range || (w.endMs > range.startMs && w.startMs < range.endMs)

  for (const [lineNumber, group] of groupWords(segments, words, style.wordsPerLine).entries()) {
    // The line's look (captions/looks.ts): its number among every line of these words, never of the clip's.
    const lookIndex = lookIndexOf(lineNumber, looks.length)
    const look = looks[lookIndex]
    const styleName = LOOK_ASS_NAMES[lookIndex]
    const highlight = toAssColor(look.highlightColor)
    const primary = toAssColor(look.primaryColor)
    /*
     * Smart placement, one answer per LINE: every event of a group is the
     * same line with another word lit, so they all sit where its first shown
     * word puts it. A line in another third than the style's gets that
     * third's alignment as an override at the head of its text — \an8 top,
     * \an5 middle, \an2 bottom — and its own MarginV, the edge distance
     * libass reads for that alignment: from the top edge under \an8, from
     * the bottom under \an2, ignored under \an5 (so 0 there). A per-event
     * MarginV of 0 means "the style's", which for a centred style is 0: the
     * field is written so a centred style moved to an edge gets the edge
     * distance `placedStyle` gives it rather than none. Measured on the
     * bundled libass (docs/CLIPS.md §5.4's table).
     */
    const ask = options.thirdAt
    const first = ask ? group.find(shown) : undefined
    const placed = placedStyle(look, ask && first ? ask(first.startMs) : null)
    const moved = placed.position !== look.position
    const tag = moved ? `{\\an${alignment(placed.position)}}` : ''
    const eventMarginV = moved && placed.position !== 'center' ? Math.round(placed.marginV * scale) : 0

    for (let i = 0; i < group.length; i++) {
      const active = group[i]

      // One event per word: the whole group stays on screen while the spoken
      // word is recoloured and scaled. A single event with karaoke tags cannot
      // change size per word, which is what makes the "pop" read.
      const startMs = active.startMs - offset
      // Hold the last word of a group until the next begins, so the line does
      // not flicker out between words.
      const held = (group[i + 1]?.startMs ?? active.endMs) - offset
      const endMs = options.untilMs === undefined ? held : Math.min(held, options.untilMs - offset)

      if (!shown(active)) continue
      if (endMs <= 0 || endMs <= startMs) continue

      const text = group
        .map((word, index) => {
          const raw = look.uppercase ? word.text.toUpperCase() : word.text
          const safe = escapeText(raw)
          if (index !== i) return `{\\c${primary}\\fscx100\\fscy100}${safe}`
          const pop = Math.round(look.highlightScale * 100)
          return `{\\c${highlight}\\fscx${pop}\\fscy${pop}}${safe}`
        })
        .join(' ')

      events.push(
        `Dialogue: 0,${toAssTime(Math.max(0, startMs))},${toAssTime(endMs)},${styleName},,0,0,${eventMarginV},,${tag}${text}`
      )
    }
  }

  return `${[...header, ...events].join('\n')}\n`
}
