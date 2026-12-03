import { describe, expect, it } from 'vitest'
import { buildAss, groupWords } from '@shared/captions/ass'
import {
  CAPTION_LOOKS,
  FAMILY_WIDTH,
  LOOK_ASS_NAMES,
  LOOK_CHANGES,
  LOOK_EVERY,
  LOOK_FAMILIES,
  OTHER_FAMILY_WIDTH,
  captionLookStyles,
  familyWidth,
  isCaptionLooks,
  lookIndexOf,
  lookOfLine,
  lookStyles
} from '@shared/captions/looks'
import { CAPTION_STYLES, resolveStyle, styleById, type CaptionStyle } from '@shared/captions/style'
import { buildTimelineCaptions } from '@shared/captions/timeline'
import { buildCaptionLayers, captionNeedsCanvas, captionRoute, captionsNeedBaking } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { deserializeProject, serializeProject } from '@shared/project'
import { DEFAULT_COLOR, DEFAULT_TRANSFORM, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { Segment, Word } from '@shared/transcript'

/*
 * Caption looks in turn (the clip maker's lane 3, captions/looks.ts): two or
 * three looks made from the project's style, changing every LOOK_EVERY lines,
 * a line's look fixed by its number among every line of its file's
 * transcript — on the libass route and the canvas bake alike. The preview's
 * half is tests/renderer/captionLooksPreview.test.ts; the plain path's
 * byte-for-byte guard is tests/renderer/captionLooksPlain.test.ts; the
 * render checks are tests/integration/captionLooks.int.test.ts.
 */

const FPS = 30

/** `count` made-up words, 300 ms apart, ONE segment: so with three words a line, line n is words 3n..3n+2. */
function madeUp(count: number, prefix = 'w'): { words: Word[]; segments: Segment[] } {
  const words: Word[] = Array.from({ length: count }, (_, i) => ({ index: i, text: `${prefix}${i}`, startMs: 100 + i * 300, endMs: 100 + i * 300 + 280, confidence: 1 }))
  return { words, segments: [{ id: 's0', text: words.map((w) => w.text).join(' '), startMs: words[0].startMs, endMs: words[count - 1].endMs, wordStart: 0, wordEnd: count - 1 }] }
}

const without = (s: CaptionStyle): Record<string, unknown> => {
  const { fontFamily: _f, fontSize: _s, primaryColor: _p, highlightColor: _h, ...rest } = s
  return rest
}

describe('the looks of a set, from the style', () => {
  it('reads only the two choices', () => {
    expect(CAPTION_LOOKS).toEqual(['smart2', 'smart3'])
    expect(isCaptionLooks('smart2')).toBe(true)
    expect(isCaptionLooks('smart3')).toBe(true)
    for (const odd of ['smart', 'Smart2', 'smart4', 2, null, undefined, {}]) expect(isCaptionLooks(odd), JSON.stringify(odd)).toBe(false)
  })

  it('one look is the style itself, the same object, for absent and anything else', () => {
    const style = resolveStyle('pop', {})
    for (const looks of [undefined, 'smart4', 3, null]) {
      const out = lookStyles(style, looks)
      expect(out).toHaveLength(1)
      expect(out[0]).toBe(style)
    }
    expect(captionLookStyles({ looks: 'nope' }, style)[0]).toBe(style)
    expect(captionLookStyles(undefined, style)).toHaveLength(1)
  })

  it('Smart 2 is two looks and Smart 3 three, look 1 the style untouched', () => {
    const style = resolveStyle('pop', {})
    expect(lookStyles(style, 'smart2')).toHaveLength(2)
    expect(lookStyles(style, 'smart3')).toHaveLength(3)
    expect(lookStyles(style, 'smart3')[0]).toBe(style)
    expect(captionLookStyles({ looks: 'smart3' }, style)).toEqual(lookStyles(style, 'smart3'))
  })

  it('looks 2 and 3 change the family, the size and the two colours, and nothing else', () => {
    for (const preset of [...CAPTION_STYLES.map((s) => resolveStyle(s.id, {})), resolveStyle('pop', { textStyleId: 'chrome', animationId: 'wave' })]) {
      const [one, two, three] = lookStyles(preset, 'smart3')
      expect(without(two), `${preset.id} look 2`).toEqual(without(one))
      expect(without(three), `${preset.id} look 3`).toEqual(without(one))
      // A look never changes the STYLE's half of the route (captionNeedsCanvas): the same answer for every look.
      // The track's route with looks on is the canvas, whole ("a track with looks is drawn by the canvas" below).
      expect(captionNeedsCanvas(two), preset.id).toBe(captionNeedsCanvas(one))
      expect(captionNeedsCanvas(three), preset.id).toBe(captionNeedsCanvas(one))
    }
  })

  /*
   * The table, worked by hand from LOOK_CHANGES and FAMILY_WIDTH (W) for each preset:
   * the next family after the style's in Anton, Paytone One, Bebas Neue (a style in none of them, as Clean's
   * Montserrat, starts at the first); the size the style's times min(wide × W(style) / W(look), most), look 2
   * wide 1 most 0.9, look 3 wide 0.9 most 0.92, rounded by hand. W: Anton 1, Paytone One 1.4, Bebas Neue 0.84,
   * Montserrat 1.53.
   *   pop (Anton 84)          look 2 Paytone One 84 × min(1/1.4 = 0.714, 0.9) = 60.0 → 60
   *                           look 3 Bebas Neue  84 × min(0.9/0.84 = 1.071, 0.92) = 77.28 → 77
   *   kinetic (Anton 90)      look 2 90 × 0.714 = 64.29 → 64; look 3 90 × 0.92 = 82.8 → 83
   *   clean (Montserrat 62)   look 2 Anton       62 × min(1.53, 0.9) = 55.8 → 56
   *                           look 3 Paytone One 62 × min(0.9 × 1.53 / 1.4 = 0.984, 0.92) = 57.04 → 57
   *   bold-center (Bebas 110) look 2 Anton       110 × min(0.84, 0.9) = 92.4 → 92
   *                           look 3 Paytone One 110 × min(0.9 × 0.84 / 1.4 = 0.54, 0.92) = 59.4 → 59
   * Look 2 the colours swapped (#FFD400 for the spoken word when both are one colour); look 3 white with
   * #FF4D2E spoken (#35C2FF when the style's own spoken colour is #FF4D2E).
   */
  const TABLE: Record<string, [string, number, string, string][]> = {
    pop: [['Anton', 84, '#FFFFFF', '#FFD400'], ['Paytone One', 60, '#FFD400', '#FFFFFF'], ['Bebas Neue', 77, '#FFFFFF', '#FF4D2E']],
    kinetic: [['Anton', 90, '#FFFFFF', '#FFD400'], ['Paytone One', 64, '#FFD400', '#FFFFFF'], ['Bebas Neue', 83, '#FFFFFF', '#FF4D2E']],
    clean: [['Montserrat', 62, '#FFFFFF', '#FFFFFF'], ['Anton', 56, '#FFFFFF', '#FFD400'], ['Paytone One', 57, '#FFFFFF', '#FF4D2E']],
    'bold-center': [['Bebas Neue', 110, '#FFFFFF', '#FF4D2E'], ['Anton', 92, '#FF4D2E', '#FFFFFF'], ['Paytone One', 59, '#FFFFFF', '#35C2FF']]
  }
  for (const [id, rows] of Object.entries(TABLE)) {
    it(`${id}: each look's family, size and colours`, () => {
      const looks = lookStyles(resolveStyle(id, {}), 'smart3')
      expect(looks.map((l) => [l.fontFamily, l.fontSize, l.primaryColor, l.highlightColor])).toEqual(rows)
    })
  }

  it('walks the three families written in looks.ts, in order; a family that is none of them starts at the first', () => {
    expect(LOOK_FAMILIES).toEqual(['Anton', 'Paytone One', 'Bebas Neue'])
    const looks = lookStyles(resolveStyle('clean', { fontFamily: 'Georgia' }), 'smart3')
    expect(looks.map((l) => l.fontFamily)).toEqual(['Georgia', 'Anton', 'Paytone One'])
  })

  it('a family outside the width table takes the middle width: Clean in a made-up family at 62 gives Anton 56 and Paytone One 56', () => {
    // W 1.4 for the made-up family: look 2 Anton 62 × min(1.4 / 1, 0.9) = 55.8 → 56; look 3 Paytone One 62 × min(0.9 × 1.4 / 1.4, 0.92) = 55.8 → 56.
    expect(OTHER_FAMILY_WIDTH).toBe(1.4)
    expect(familyWidth('Made Up Face')).toBe(OTHER_FAMILY_WIDTH)
    const looks = lookStyles(resolveStyle('clean', { fontFamily: 'Made Up Face' }), 'smart3')
    expect(looks.map((l) => [l.fontFamily, l.fontSize])).toEqual([['Made Up Face', 62], ['Anton', 56], ['Paytone One', 56]])
  })

  it('the width table is looked up as the file compares names: case and edge spaces aside', () => {
    expect(familyWidth('Bebas Neue')).toBe(0.84)
    expect(familyWidth('  bebas neue ')).toBe(0.84)
    expect(familyWidth('PAYTONE ONE')).toBe(1.4)
    expect(familyWidth('Anton')).toBe(1)
    // The three families looks walk through are each in the table, not the middle width by default.
    for (const family of LOOK_FAMILIES) expect(Object.keys(FAMILY_WIDTH), family).toContain(family)
  })

  /** The widths measured 2026-11-29 in Chromium's canvas (the brief's M4), as read: 79 families. */
  const M4_WIDTHS: Record<string, number> = {"Teko":0.81,"Chalcker":0.83,"Emoria Brush":0.84,"Bebas Neue":0.84,"Bangers":0.9,"Staatliches":0.95,"Squada One":0.96,"Koulen":0.98,"Anton":1,"Oswald":1.05,"Impact":1.08,"Kids Rainy":1.11,"Cinbrows":1.11,"Super Bouncer":1.14,"Passion One":1.15,"Super Stamped":1.22,"Changa One":1.23,"League Spartan":1.24,"Bricolage Grotesque":1.24,"Taste Bread":1.27,"Lilita One":1.28,"Impact Label SWL":1.31,"Impact Label SWL Reversed":1.31,"Secular One":1.34,"Syne":1.35,"Trebuchet MS":1.36,"Righteous":1.37,"Kanit":1.37,"Rubik":1.38,"Playfair Display":1.38,"Fugaz One":1.38,"Faster Break":1.38,"Anak Cakep":1.38,"Paytone One":1.4,"Fredoka":1.4,"Courier New":1.41,"Abril Fatface":1.41,"Poppins":1.44,"Yeseva One":1.46,"Titan One":1.46,"Cinzel":1.46,"Brew Today":1.46,"Permanent Marker":1.47,"Russo One":1.48,"Taste Bread HD":1.49,"Tahoma":1.49,"Bungee Inline":1.49,"Bungee":1.49,"Rubik Wet Paint":1.5,"Rubik Glitch":1.5,"Fruity Kiwi":1.51,"Dunker":1.51,"Brew Today HW":1.52,"Black Ops One":1.52,"Shrikhand":1.53,"Salted Fries":1.53,"Montserrat":1.53,"Loop Line":1.54,"Comic Sans MS":1.55,"Matcha Mint":1.56,"Prata":1.59,"Rowdies":1.6,"Georgia":1.63,"Verdana":1.66,"Snasm Lt":1.66,"Snasm Lt It":1.66,"Arial":1.66,"Alfa Slab One":1.66,"Pacifico":1.69,"ERFNeot":1.72,"Bungee Shade":1.72,"Unbounded":1.77,"Robocode":1.78,"Gridbox":1.83,"Dela Gothic One":1.89,"Mooligat Demo":1.91,"Blize":1.91,"First Encounter":2.07,"Blade Knight":2.66}

  /*
   * THE GUARANTEE of sizing to fit (looks.ts lookSize), over the four presets with every family of the width
   * table as the style's own: (a) look k's line in its own face is never wider than wide_k times look 1's line
   * in look 1's face, by the table — size_k × W(look k) ≤ size_1 × W(style) × wide_k, plus what rounding to a
   * whole point can add (half a point, × W(look k)); (b) no look is larger than look 1. W is read here straight
   * from FAMILY_WIDTH by the exact name, not through familyWidth, so a lookup that misses is caught.
   */
  it('no look is wider than wide_k times look 1 by the width table, and none is larger than look 1, for every family', () => {
    const W = (family: string): number => {
      const w = (FAMILY_WIDTH as Record<string, number>)[family]
      if (w === undefined) throw new Error(`${family} is not in the width table`)
      return w
    }
    const families = Object.keys(FAMILY_WIDTH)
    // Membership, not the table's size: every family measured 2026-11-29 (M4) is in it at its reading, so a
    // family measured later and added is no failure.
    for (const [family, width] of Object.entries(M4_WIDTHS)) expect(FAMILY_WIDTH[family], family).toBe(width)
    expect(families.length).toBeGreaterThanOrEqual(Object.keys(M4_WIDTHS).length)
    let checked = 0
    for (const preset of CAPTION_STYLES) {
      for (const family of families) {
        const style = resolveStyle(preset.id, { fontFamily: family })
        const looks = lookStyles(style, 'smart3')
        expect(looks[0], `${preset.id} ${family}: look 1 is the style itself`).toBe(style)
        for (const [k, change] of [[1, LOOK_CHANGES.two], [2, LOOK_CHANGES.three]] as const) {
          const look = looks[k]
          const at = `${preset.id} in ${family} (${style.fontSize}): look ${k + 1} ${look.fontFamily} ${look.fontSize}`
          expect(look.fontSize * W(look.fontFamily), `${at}: wider than ${change.wide} × look 1`).toBeLessThanOrEqual(
            style.fontSize * W(family) * change.wide + 0.5 * W(look.fontFamily) + 1e-9
          )
          expect(look.fontSize, `${at}: larger than look 1`).toBeLessThanOrEqual(style.fontSize)
          checked++
        }
      }
    }
    expect(checked).toBe(CAPTION_STYLES.length * families.length * 2)
    // Under 1, both: the size changes on EVERY look, whatever its face (the OUTPUT strip's lines say "size").
    expect(LOOK_CHANGES.two.most).toBeLessThan(1)
    expect(LOOK_CHANGES.three.most).toBeLessThan(1)
  })

  it('one colour twice: the spoken word takes #FFD400 on look 2, or #FFFFFF when the words are #FFD400', () => {
    expect(lookStyles(resolveStyle('pop', { primaryColor: '#00FF00', highlightColor: '#00ff00' }), 'smart2')[1]).toMatchObject({ primaryColor: '#00FF00', highlightColor: LOOK_CHANGES.two.sameSpoken })
    expect(lookStyles(resolveStyle('pop', { primaryColor: '#FFD400', highlightColor: '#FFD400' }), 'smart2')[1]).toMatchObject({ primaryColor: '#FFD400', highlightColor: LOOK_CHANGES.two.sameSpokenElse })
  })

  it("sizes pass resolveStyle's floor", () => {
    const tiny = lookStyles(resolveStyle('pop', { fontSize: 8 }), 'smart3')
    for (const l of tiny) expect(l.fontSize).toBeGreaterThanOrEqual(8)
    for (const l of tiny) expect(Number.isInteger(l.fontSize)).toBe(true)
  })
})

describe("a line's look, from its number", () => {
  it('changes every LOOK_EVERY lines, in turn', () => {
    expect(LOOK_EVERY).toBe(5)
    expect([0, 4, 5, 9, 10, 14, 15, 29, 30].map((n) => lookIndexOf(n, 3))).toEqual([0, 0, 1, 1, 2, 2, 0, 2, 0])
    expect([0, 4, 5, 9, 10, 15].map((n) => lookIndexOf(n, 2))).toEqual([0, 0, 1, 1, 0, 1])
    expect([0, 5, 10, 99].map((n) => lookIndexOf(n, 1))).toEqual([0, 0, 0, 0])
  })

  it('lookOfLine picks that look', () => {
    const looks = lookStyles(styleById('pop'), 'smart3')
    expect(lookOfLine(looks, 0)).toBe(looks[0])
    expect(lookOfLine(looks, 5)).toBe(looks[1])
    expect(lookOfLine(looks, 12)).toBe(looks[2])
  })
})

/* ------------------------------------------------------------------ libass */

const STYLE = resolveStyle('pop', {})
const T = madeUp(48) // 16 lines of three words

/** Each Dialogue event's style name and its text, in order. */
function events(ass: string): { style: string; text: string; marginV: string }[] {
  return ass
    .split('\n')
    .filter((l) => l.startsWith('Dialogue:'))
    .map((l) => {
      const f = l.slice('Dialogue: '.length).split(',')
      return { style: f[3], marginV: f[7], text: f.slice(9).join(',') }
    })
}

/** The line an event of file `a` belongs to: its first word's number over three words a line (Pop upper-cases the words). */
const lineOf = (text: string): number => Math.floor(Number(/\bw(\d+)/i.exec(text)![1]) / 3)
/** An event of file `b`. */
const isB = (text: string): boolean => /\bb\d+/i.test(text)

describe('libass: one Style line per look, each event naming its line', () => {
  it('the header carries Default, Look2 and Look3 with each look\'s family and size', () => {
    const looks = lookStyles(STYLE, 'smart3')
    const ass = buildAss(T.segments, T.words, { width: 1080, height: 1920, style: STYLE, looks })
    const styles = ass.split('\n').filter((l) => l.startsWith('Style: '))
    expect(styles.map((l) => l.split(',')[0])).toEqual(['Style: Default', 'Style: Look2', 'Style: Look3'])
    const scale = 1920 / 1080
    expect(styles.map((l) => l.split(',').slice(1, 3))).toEqual(looks.map((l) => [l.fontFamily, String(Math.round(l.fontSize * scale))]))
    expect(LOOK_ASS_NAMES.every((n) => /^[A-Za-z0-9]+$/.test(n))).toBe(true)
    expect(new Set(LOOK_ASS_NAMES).size).toBe(LOOK_ASS_NAMES.length)
  })

  it("each event names its line's look and carries that look's colours", () => {
    const looks = lookStyles(STYLE, 'smart3')
    const ass = buildAss(T.segments, T.words, { width: 1080, height: 1920, style: STYLE, looks })
    const evs = events(ass)
    expect(evs).toHaveLength(48)
    const colour = (hex: string): string => `&H00${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase()
    for (const e of evs) {
      const n = lineOf(e.text)
      const look = looks[lookIndexOf(n, 3)]
      expect(e.style, `line ${n}`).toBe(LOOK_ASS_NAMES[lookIndexOf(n, 3)])
      expect(e.text, `line ${n} words`).toContain(`\\c${colour(look.primaryColor)}\\fscx100`)
      expect(e.text, `line ${n} spoken`).toContain(`\\c${colour(look.highlightColor)}\\fscx${Math.round(look.highlightScale * 100)}`)
    }
    // Lines 0, 5 and 10 each in a different look.
    const styleOfLine = (n: number): string => evs.find((e) => lineOf(e.text) === n)!.style
    expect([styleOfLine(0), styleOfLine(5), styleOfLine(10), styleOfLine(15)]).toEqual(['Default', 'Look2', 'Look3', 'Default'])
  })

  it('Smart 2 has two Style lines, and line 10 is look 1 again', () => {
    const ass = buildAss(T.segments, T.words, { width: 1080, height: 1920, style: STYLE, looks: lookStyles(STYLE, 'smart2') })
    expect(ass.split('\n').filter((l) => l.startsWith('Style: '))).toHaveLength(2)
    const evs = events(ass)
    expect(evs.find((e) => lineOf(e.text) === 10)!.style).toBe('Default')
    expect(evs.find((e) => lineOf(e.text) === 5)!.style).toBe('Look2')
  })

  it("Smart placement's tag and MarginV come from the line's look", () => {
    // Looks keep the style's position and marginV (the "nothing else" test above), so this holds the tag and
    // the margin on every event through that invariant: it would pass as well with placedStyle(style), and
    // is not a guard of placedStyle(look) over placedStyle(style).
    const looks = lookStyles(STYLE, 'smart3')
    const ass = buildAss(T.segments, T.words, { width: 1080, height: 1920, style: STYLE, looks, thirdAt: () => 'top' })
    for (const e of events(ass)) {
      expect(e.text.startsWith('{\\an8}'), e.text).toBe(true)
      expect(e.marginV).toBe(String(Math.round(looks[lookIndexOf(lineOf(e.text), 3)].marginV * (1920 / 1080))))
    }
  })
})

/* ------------------------------------------------------------- the timeline */

function asset(id: string): MediaAsset {
  return { id, path: `/m/${id}.mp4`, name: `${id}.mp4`, kind: 'video', durationFrames: 900, width: 1080, height: 1920, fps: FPS, hasVideo: true, hasAudio: true, size: 1 }
}

/**
 * File `a` (48 words, 16 lines) twice — c1 from 0, and c2 trimmed to start at
 * word 21 (line 7: 100 + 21×300 = 6400 ms, in-point frame 192) — and file `b`
 * (12 words, 4 lines) after them.
 */
function timeline(looks?: 'smart2' | 'smart3', styleId = 'pop'): Project {
  const base = emptyProject('looks')
  const trackId = base.tracks.find((t) => t.kind === 'video')!.id
  const clip = (id: string, assetId: string, start: number, inPoint: number, duration: number): Clip => ({
    id, assetId, trackId, start, duration, inPoint, volume: 1, transform: { ...DEFAULT_TRANSFORM }, color: { ...DEFAULT_COLOR }
  })
  const a = madeUp(48)
  const b = madeUp(12, 'b')
  return {
    ...base,
    settings: { ...base.settings, width: 1080, height: 1920, fps: FPS },
    assets: [asset('a'), asset('b')],
    clips: [clip('c1', 'a', 0, 0, 150), clip('c2', 'a', 200, 192, 150), clip('c3', 'b', 400, 0, 120)],
    transcripts: {
      a: { assetId: 'a', language: 'en', model: 'test', durationMs: 15000, ...a },
      b: { assetId: 'b', language: 'en', model: 'test', durationMs: 4000, ...b }
    },
    captions: { enabled: true, styleId, overrides: {}, ...(looks ? { looks } : {}) }
  }
}

const CANVAS = { width: 1080, height: 1920 }

describe('the timeline: a line keeps its look however the clip is cut', () => {
  it('libass: the trimmed clip whose first shown line is line 7 draws it in look 2, as the whole file numbers it', () => {
    const ass = buildTimelineCaptions(timeline('smart3'), STYLE, CANVAS)!
    const evs = events(ass)
    // c1 shows 0–5 s (lines 0–5); c2 starts at word 21, so line 7 is drawn by c2 alone: look 2 (7 → 7 / 5 = 1).
    const line7 = evs.filter((e) => !isB(e.text) && lineOf(e.text) === 7)
    expect(line7).toHaveLength(3)
    expect(new Set(line7.map((e) => e.style))).toEqual(new Set(['Look2']))
    // And c2's line 10 is look 3, as the whole file numbers it.
    expect(new Set(evs.filter((e) => !isB(e.text) && lineOf(e.text) === 10).map((e) => e.style))).toEqual(new Set(['Look3']))
    // One header, three looks.
    expect(ass.split('\n').filter((l) => l.startsWith('Style: '))).toHaveLength(3)
  })

  it('libass: the same line in two clips of one file takes the same look', () => {
    // Line 3 (words 9–11, 2.8–3.6 s) is in c1 (0–5 s) only; widen c2 back to show it too.
    const p = timeline('smart3')
    const two: Project = { ...p, clips: p.clips.map((c) => (c.id === 'c2' ? { ...c, inPoint: 60 } : c)) }
    const evs = events(buildTimelineCaptions(two, STYLE, CANVAS)!)
    const line3 = evs.filter((e) => !isB(e.text) && lineOf(e.text) === 3)
    expect(line3.length).toBeGreaterThanOrEqual(6) // three words, both clips
    expect(new Set(line3.map((e) => e.style))).toEqual(new Set(['Default']))
    const line5 = evs.filter((e) => !isB(e.text) && lineOf(e.text) === 5)
    // Line 5 (words 15–17, 4.6–5.38 s): two words in c1 (it ends at 5 s), all three in c2.
    expect(line5).toHaveLength(5)
    expect(new Set(line5.map((e) => e.style))).toEqual(new Set(['Look2']))
  })

  it("libass: a second file's lines start at look 1", () => {
    const evs = events(buildTimelineCaptions(timeline('smart3'), STYLE, CANVAS)!)
    const b = evs.filter((e) => isB(e.text))
    expect(b).toHaveLength(12)
    // Its lines 0–3: all look 1, though file a's line count is past 10 by then.
    expect(new Set(b.map((e) => e.style))).toEqual(new Set(['Default']))
  })

  it("the canvas bake: each layer's spec and highlight are its line's look", () => {
    const p = timeline('smart3')
    const layers = buildCaptionLayers(p, CANVAS)!.layers.filter((l): l is CaptionLayer => l.kind === 'caption')
    const looks = lookStyles(STYLE, 'smart3')
    const groupsA = groupWords(p.transcripts.a.segments, p.transcripts.a.words, STYLE.wordsPerLine)
    const groupsB = groupWords(p.transcripts.b.segments, p.transcripts.b.words, STYLE.wordsPerLine)
    for (const layer of layers) {
      const [, clipId, firstIndex] = /^cap-(c\d)-(\d+)$/.exec(layer.id)!
      const groups = clipId === 'c3' ? groupsB : groupsA
      const n = groups.findIndex((g) => g.some((w) => w.index === Number(firstIndex)))
      const look = looks[lookIndexOf(n, 3)]
      expect(layer.spec.font, layer.id).toBe(look.fontFamily)
      expect(layer.spec.size, layer.id).toBeCloseTo(look.fontSize / 1080, 9)
      expect(layer.spec.color, layer.id).toBe(look.primaryColor)
      expect(layer.highlight, layer.id).toEqual({ color: look.highlightColor, scale: look.highlightScale })
    }
    // c2's first layer is line 7: look 2.
    const c2first = layers.find((l) => l.id.startsWith('cap-c2-'))!
    expect(c2first.id).toBe('cap-c2-21')
    expect(c2first.spec.font).toBe(looks[1].fontFamily)
    // c3's first is line 0 of its own file: look 1.
    expect(layers.find((l) => l.id.startsWith('cap-c3-'))!.spec.font).toBe(looks[0].fontFamily)
  })

  it('a set keeps the lines: the same layers, the same frames, the same words', () => {
    const plain = buildCaptionLayers(timeline(), CANVAS)!.layers
    const set = buildCaptionLayers(timeline('smart3'), CANVAS)!.layers
    expect(set.map((l) => [l.id, l.startFrame, l.endFrame, l.kind === 'caption' ? l.spec.content : ''])).toEqual(
      plain.map((l) => [l.id, l.startFrame, l.endFrame, l.kind === 'caption' ? l.spec.content : ''])
    )
  })

  it('a track with looks is drawn by the canvas, whole, never split, on every preset and a text-style look; one look keeps its route', () => {
    /*
     * Looks in turn send the whole track to the bake (fromTimeline.ts captionRoute): only the painter draws every
     * look in the face and at the size the preview shows (libass finds a fonts-folder face only by its file's
     * own name, and sizes each family against the painter by a different amount). Whole: every line of the
     * track is a layer of the bake ("a set keeps the lines" above holds the same layers as one look's). The
     * script fields are the track's words', unchanged by looks. One look's route is what it always was: libass
     * for Pop and Bold centre, the canvas for Kinetic and a text style; and, since beta piece 4 (docs/CLIPS.md
     * §16.131), the canvas for Clean too, whose Montserrat libass cannot find by that name (captions/libassFaces.ts;
     * tests/libassFaces.test.ts holds that route and why).
     */
    const ONE_LOOK: Record<string, 'libass' | 'canvas'> = { pop: 'libass', kinetic: 'canvas', clean: 'canvas', 'bold-center': 'libass', 'pop + chrome': 'canvas' }
    for (const [styleId, overrides, name] of [['pop', {}, 'pop'], ['kinetic', {}, 'kinetic'], ['clean', {}, 'clean'], ['bold-center', {}, 'bold-center'], ['pop', { textStyleId: 'chrome' }, 'pop + chrome']] as const) {
      const withOver = (p: Project): Project => ({ ...p, captions: { ...p.captions, overrides: { ...overrides } } })
      const one = withOver(timeline(undefined, styleId))
      expect(captionRoute(one).route, `${name}, one look`).toBe(ONE_LOOK[name])
      for (const looks of ['smart2', 'smart3'] as const) {
        const set = withOver(timeline(looks, styleId))
        expect(captionRoute(set), `${name} ${looks}`).toEqual({ ...captionRoute(one), route: 'canvas' })
        expect(captionsNeedBaking(set), `${name} ${looks}: sent to the bake`).toBe(true)
        const layers = buildCaptionLayers(set, CANVAS)!.layers
        expect(layers.length, `${name} ${looks}: the bake holds every line`).toBe(buildCaptionLayers(one, CANVAS)!.layers.length)
      }
    }
    // A value that is not one of the two choices is one look: its route too.
    const odd = { ...timeline(), captions: { ...timeline().captions, looks: 'smart4' } } as unknown as Project
    expect(captionRoute(odd).route).toBe('libass')
  })
})

/* ------------------------------------------------------------- the project file */

describe('the project file keeps the set, and drops what is not one', () => {
  const load = (captions: Record<string, unknown>): Project['captions'] => {
    const file = serializeProject(timeline())
    return deserializeProject(JSON.parse(JSON.stringify({ ...file, project: { ...file.project, captions } }))).project.captions
  }
  it('keeps smart2 and smart3 through a save', () => {
    expect(load({ enabled: true, styleId: 'pop', looks: 'smart2' })).toEqual({ enabled: true, styleId: 'pop', looks: 'smart2' })
    expect(load({ enabled: true, styleId: 'pop', looks: 'smart3' })).toEqual({ enabled: true, styleId: 'pop', looks: 'smart3' })
    expect('looks' in load({ enabled: true, styleId: 'pop' })).toBe(false)
  })
  it('drops any other value without throwing, and keeps the rest', () => {
    for (const looks of ['smart4', 'Smart2', 3, null, { smart: 2 }, '']) {
      expect(load({ enabled: true, styleId: 'pop', placement: 'smart', looks }), JSON.stringify(looks)).toEqual({ enabled: true, styleId: 'pop', placement: 'smart' })
    }
  })
})
