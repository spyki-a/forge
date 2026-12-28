import type { Segment, Transcript, Word } from '../transcript'
import type { CaptionStyle } from './style'
import { assTimeMs, placedStyle, type Third } from './placement'
import { LOOK_ASS_NAMES, lookIndexOf } from './looks'
import { fontPxOf, spokenRoom, wrapRows } from '../render/textLayout'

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
  /**
   * The source the clip plays (clip bounds in source time): a line shows only
   * the words inside it, lit among those, and no cue starts before the
   * window's start or runs past its end (both shifted by `offsetMs`), so a
   * line a trim cuts shows what the preview and the drawn export show
   * (fine-tuning Round 5, item 11).
   */
  rangeMs?: { startMs: number; endMs: number }
  /**
   * A retimed clip's clock (Round 5, item 2): source ms to the TIMELINE ms a
   * cue is written at, in place of `ms - offsetMs`. buildTimelineCaptions
   * gives it only for a clip at another speed or on a ramp, as the time of
   * placement.ts `captionFrameAt`'s frame, already held to the clip. Absent:
   * the offset, the file as it always was.
   */
  timeAt?: (sourceMs: number) => number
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
  /**
   * The factor each Style line's Fontsize is multiplied by, asked with the
   * family that line names and its bold flag (fine-tuning Round 5, item 3):
   * libass sizes a face by its own line height, the canvas by its em, so
   * main's `prepareCaptions` reads each face's factor from the font file
   * libass will use (captions/fontMetrics.ts `libassSizeFactor`). Only the
   * Fontsize changes: outline, shadow and margins are frame pixels on both
   * routes. Absent: every Fontsize as it always was.
   */
  fontScale?: (family: string, bold: boolean) => number
  /**
   * The face's advance widths, asked with the family a line's Style names
   * and its bold flag (fine-tuning Round 5, the wrap): a measurer of a
   * string's advance in ems (captions/fontMetrics.ts `advanceReader`, main
   * reads it from the same file as `fontScale`), or undefined. At the true
   * size a line can reach the wrap width, and libass lays the lit word out at
   * its pop, so it wrapped a line one way with one word lit and another with
   * the next (measured: Anton 'WE ARE DANCING' at 1080x1920, rows 1, 2, 2).
   * With a measure, and only when every word of the line measures, the line's
   * rows are decided ONCE as the canvas decides them (textLayout.ts
   * `wrapRows` on the unpopped words at the canvas's px and wrap width) and
   * every event of it is written with wrapping off (`\q2`) and a hard break
   * (`\N`) at those places; a word wider than the wrap width shrinks the line
   * as the painter shrinks the block (`\fscx`/`\fscy`). Absent, or a word
   * that does not measure: the events as they always were.
   */
  fontMeasure?: (family: string, bold: boolean) => ((text: string) => number | null) | undefined
  /**
   * Each line is one row, whatever libass would make of it: a talk's cards
   * were divided to fit (captions/cards.ts), and by libass's own sum, with the
   * spoken word at its size, one that just fits would wrap. A line too wide
   * all the same is made smaller, with the room its spoken word takes.
   */
  oneRow?: boolean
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

/**
 * A word corrected into several (transcript.ts `withWordText` keeps "going to"
 * one Word), as the tokens the painter lights one at a time (fine-tuning
 * Round 5, item 6): each token takes an even share of the word's time, the
 * first keeps the word's index and token k of n (k above 0) gets index + k/n,
 * derived here and never stored, so a line starting on it has an id of its
 * own (graphics/fromTimeline.ts `cap-<clip>-<index>`). A word whose trimmed
 * text holds no space is passed on as the SAME object, and a list with none
 * as the same array, so every other caption is what it was.
 */
function captionTokens(words: Word[]): Word[] {
  let out: Word[] | null = null
  for (const [i, word] of words.entries()) {
    const tokens = word.text.trim().split(/\s+/)
    if (tokens.length < 2) {
      out?.push(word)
      continue
    }
    out ??= words.slice(0, i)
    const span = word.endMs - word.startMs
    const n = tokens.length
    tokens.forEach((text, k) => {
      out!.push({
        ...word,
        text,
        index: k === 0 ? word.index : word.index + k / n,
        startMs: word.startMs + Math.round((span * k) / n),
        endMs: word.startMs + Math.round((span * (k + 1)) / n)
      })
    })
  }
  return out ?? words
}

/**
 * Split words into on-screen groups, never breaking across a segment. A word
 * corrected into several is its tokens here (`captionTokens`), so the
 * preview, both exports and `captionWords`, which all group through this, light
 * the same token on the same frame.
 */
export function groupWords(segments: Segment[], words: Word[], perLine: number): Word[][] {
  const groups: Word[][] = []
  const size = Math.max(1, Math.floor(perLine))

  for (const segment of segments) {
    // Membership by the stored word's own index, before its tokens get theirs.
    const inSegment = captionTokens(words.filter((w) => w.index >= segment.wordStart && w.index <= segment.wordEnd))
    for (let i = 0; i < inSegment.length; i += size) {
      const group = inSegment.slice(i, i + size)
      if (group.length > 0) groups.push(group)
    }
  }
  return groups
}

const grouped = new WeakMap<Pick<Transcript, 'segments' | 'words'>, Map<number, Word[][]>>()
/** `groupWords`, once for a transcript: the window asks at every frame and after every change, for each piece its recording lies in. For a talk of 34 minutes in 200 pieces that was 1.8 s each time. */
export function groupsOf(transcript: Pick<Transcript, 'segments' | 'words'>, perLine: number): Word[][] {
  const known = grouped.get(transcript) ?? new Map<number, Word[][]>()
  grouped.set(transcript, known)
  const groups = known.get(perLine) ?? groupWords(transcript.segments, transcript.words, perLine)
  known.set(perLine, groups)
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

/**
 * One caption line's rows as the canvas wraps it (textPaint.ts
 * `drawTextOnto`): `wrapRows` over the line's words, unpopped, at the
 * painter's px for the look (`fontPxOf` of its Fontsize over the reference
 * height) against the frame's width less the caption margin each side.
 * `counts` is the words of each row, `starts` each row's first word, `fit` the
 * percentage the painter's shrink leaves (a row still wider than the wrap
 * width, i.e. one word, scales the whole block to fit, rounded to its px;
 * floored here so the burned row is never the wider one). Null when there is
 * no measure for the look's face or any word does not measure.
 */
function lineRows(
  words: readonly string[],
  look: CaptionStyle,
  options: AssOptions,
  width: number,
  height: number,
  marginH: number
): { counts: number[]; starts: number[]; fit: number } | null {
  const family = assFamily(look.fontFamily) ?? assFamily(options.style.fontFamily) ?? 'Arial'
  const measure = options.fontMeasure?.(family, look.bold)
  const { oneRow } = options
  const unknown = oneRow && !words.some((w) => w === '' || /[\s\\]/.test(w)) ? { counts: [words.length], starts: [0], fit: 100 } : null
  if (!measure || words.length === 0) return unknown
  // A word the painter would split or drop (a space in it, or nothing) is not one it wraps as one: not decided.
  // Nor one holding a backslash: libass has no escape for it, and under \q2 a backslash and n is a hard break.
  if (words.some((w) => w === '' || /[\s\\]/.test(w))) return null
  if (measure(' ') === null || words.some((w) => measure(w) === null)) return unknown
  const px = fontPxOf({ size: look.fontSize / REFERENCE_HEIGHT }, height)
  const widthOf = (text: string): number => (measure(text) ?? 0) * px
  const safeWidth = Math.max(1, width - marginH * 2)
  const rows = oneRow ? [[...words]] : wrapRows(words, widthOf, safeWidth)
  const grows = oneRow ? spokenRoom(words.map(widthOf), look.highlightScale) : 0
  let shrink = 1
  for (const row of rows) {
    const w = widthOf(row.join(' ')) + grows
    if (w > safeWidth) shrink = Math.min(shrink, safeWidth / w)
  }
  const drawn = Math.max(6, Math.round(px * shrink))
  const fit = shrink < 1 ? Math.min(100, Math.floor((drawn / px) * 100)) : 100
  const starts: number[] = []
  let at = 0
  for (const row of rows) {
    starts.push(at)
    at += row.length
  }
  return { counts: rows.map((r) => r.length), starts, fit }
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
    const factor = options.fontScale?.(family, look.bold)
    const fontSize = Math.round(look.fontSize * scale * (factor !== undefined && factor > 0 && Number.isFinite(factor) ? factor : 1))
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
  const timeAt = options.timeAt
  // Where a cue may start and end on the timeline: the clip's own span when the range gives it (a retimed clip's `timeAt` holds its times there itself).
  const floorMs = range && !timeAt ? Math.max(0, range.startMs - offset) : 0
  const ceilMs = range && !timeAt ? range.endMs - offset : Infinity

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
    // Only the words the clip plays (`rangeMs`): a line a trim cuts shows the words left, as the other two routes do.
    const visible = group.filter(shown)
    const ask = options.thirdAt
    const first = ask ? visible[0] : undefined
    const placed = placedStyle(look, ask && first ? ask(first.startMs) : null)
    const moved = placed.position !== look.position
    const tag = moved ? `{\\an${alignment(placed.position)}}` : ''
    const eventMarginV = moved && placed.position !== 'center' ? Math.round(placed.marginV * scale) : 0
    const toTimeline = (ms: number): number => (timeAt ? timeAt(ms) : ms - offset)
    const shownText = (word: Word): string => (look.uppercase ? word.text.toUpperCase() : word.text)
    // The line's rows, decided once for every event of it (`fontMeasure`), or null: libass wraps it as it always did.
    const rows = lineRows(visible.map(shownText), look, options, width, height, marginH)

    for (let i = 0; i < visible.length; i++) {
      const active = visible[i]

      // One event per word: the whole group stays on screen while the spoken
      // word is recoloured and scaled. A single event with karaoke tags cannot
      // change size per word, which is what makes the "pop" read.
      const startMs = Math.max(floorMs, toTimeline(active.startMs))
      // Hold the last word of a group until the next begins, so the line does
      // not flicker out between words.
      const held = Math.min(ceilMs, toTimeline(visible[i + 1]?.startMs ?? active.endMs))
      const endMs = options.untilMs === undefined ? held : Math.min(held, toTimeline(options.untilMs))

      if (endMs <= 0 || endMs <= startMs) continue

      // The canvas's shrink for a word wider than the wrap width (100 when none).
      const fit = rows?.fit ?? 100
      const pieces = visible.map((word, index) => {
        const safe = escapeText(shownText(word))
        if (index !== i) return `{\\c${primary}\\fscx${fit}\\fscy${fit}}${safe}`
        const pop = Math.round(look.highlightScale * fit)
        return `{\\c${highlight}\\fscx${pop}\\fscy${pop}}${safe}`
      })
      // Decided rows: wrapping off and a hard break between rows, the same on every event of the line.
      const text = rows
        ? `{\\q2}${rows.counts.map((n, r) => pieces.slice(rows.starts[r], rows.starts[r] + n).join(' ')).join('\\N')}`
        : pieces.join(' ')

      events.push(
        `Dialogue: 0,${toAssTime(startMs)},${toAssTime(endMs)},${styleName},,0,0,${eventMarginV},,${tag}${text}`
      )
    }
  }

  return `${[...header, ...events].join('\n')}\n`
}
