/**
 * The graphics pass's validator (docs/CLIPS.md §6.7): `validateGraphics`, the
 * answer as a whole, and `checkGraphicData`, the per-graphic core it calls for
 * each graphic and the dock calls on each edit (§6.6), so the two cannot check
 * differently. Rules 1-8's normaliser, claims and binding are `claims.ts`';
 * this file holds the stretch, rule 8's `fixed`, `speaker` and `index` modes,
 * rule 9's template rules over the bound result, and the per-graphic repairs.
 * Rule 10's spacing is the budget's (`graphics/budget.ts` `applyBudget`), at
 * apply time, with the lower third and the placed graphics in view. Rule
 * 11 (a callout's `anchor`, phase 4, §6.18) is not checked here: no graphic
 * this file keeps carries an `anchor`, and the seam is `GraphicSpec.anchor`.
 *
 * When in doubt it drops. Pure and node-runnable.
 */

import { capSegments, type Segment, type Transcript, type Word } from '../transcript'
import { SEGMENT_MAX_MS, SEGMENT_MAX_WORDS, graphemeCount } from '../ingest/captions'
import {
  CLAUSE_BREAK,
  FUNCTION_WORDS_EN,
  bind,
  isNegator,
  claimTokens,
  claimTokensOf,
  claimsOf,
  marksOf,
  marksUnsaid,
  numberSpans,
  numberSpansHeld,
  type Claim,
  type ClaimStretch
} from './claims'
import { conforms, type Problem } from './conforms'
import { graphicsSchema, type AnswerGraphic, type GraphicsAnswer } from './schemaGraphics'
import { parentsValid, treeParents, connectorFor } from '../graphics/tree'
import {
  GRAPHIC_SIDES,
  GRAPHIC_TEMPLATES,
  graphicFieldText,
  graphicName,
  type GraphicCandidate,
  type GraphicData,
  type GraphicSpec,
  type GraphicTemplateId,
  type TemplateDef
} from '../graphics/template'
import type { GraphicsMenu } from './run'
// The module's own exports, so `validateGraphics` calls `checkGraphicData` through
// the export a test (and the dock's test, §6.6) spies on, never a private copy.
import * as self from './validateGraphics'

// ---------------------------------------------------------------------------
// The answer: its types and its one shape are `schemaGraphics.ts`' (§6.6).
// Re-exported here, where T2a's callers import them from.

export { MAX_ANSWER_ITEMS, MAX_GRAPHICS } from './schemaGraphics'
export type { AnswerGraphic, GraphicsAnswer } from './schemaGraphics'

// ---------------------------------------------------------------------------
// The stretch.

/** The sentences either side of the cited one a graphic's facts may come from (§6.7, "The stretch"). */
export const STRETCH_SENTENCES = 1

/**
 * The words a graphic's facts may come from (§6.7, "The stretch"): the cited
 * sentence and one either side, over the transcript's segments CAPPED at 30
 * words or 15 s (§7.2, `SEGMENT_MAX_WORDS`, `SEGMENT_MAX_MS`), so an
 * unpunctuated track does not make the stretch the whole talk. `sentence` is a
 * capped segment's id, as the menu shows it ('s07', 's07.2'). Null when no
 * capped segment has that id.
 */
export function stretchFor(transcript: Transcript, sentence: string): ClaimStretch | null {
  const capped = capSegments(transcript, SEGMENT_MAX_WORDS, SEGMENT_MAX_MS)
  const at = capped.findIndex((s) => s.id === sentence)
  if (at < 0) return null
  const sentences: Segment[] = capped.slice(Math.max(0, at - STRETCH_SENTENCES), at + STRETCH_SENTENCES + 1)
  const lo = sentences[0].wordStart
  const hi = sentences[sentences.length - 1].wordEnd
  const words: Word[] = transcript.words.filter((w) => w.index >= lo && w.index <= hi)
  return { words, sentences }
}

// ---------------------------------------------------------------------------
// Rule 8's speaker mode.

/** The reporting verbs that make a run directly after them a reported quote (rule 8; read wide, the safe direction). */
const REPORTING_VERBS: readonly string[] = ['say', 'says', 'said', 'saying', 'tell', 'tells', 'told', 'telling', 'ask', 'asks', 'asked', 'wrote', 'writes']

/** The verbs whose subject may be named as a quote's speaker: "<name> said / says / told" (rule 8, exactly). */
const NAMING_VERBS: readonly string[] = ['said', 'says', 'told']

/** The object a reporting verb may take before the quoted run ("told me: …"). */
const OBJECT_PRONOUNS: readonly string[] = ['me', 'us', 'him', 'her', 'them', 'you']

/** Words that are never a name, though written with a capital. */
const NOT_NAMES: readonly string[] = ['i', 'he', 'she', 'we', 'they', 'you', 'it', 'someone', 'somebody', 'everyone', 'everybody', 'people', 'who', 'one']

/** The object a reporting verb may take that points at the run after it ("said this: …", "told me that …"). */
const DEMONSTRATIVES: readonly string[] = ['that', 'this', 'it']

/** A word whose own punctuation ends a sentence, inside a segment ('great.', 'really?'). */
const SENTENCE_END = /[.!?।॥…]["'”’)\]]*$/u

/** A word's letters, its edges trimmed, as it was written (the case kept). */
function bare(text: string): string {
  return text.normalize('NFC').replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, '')
}

/**
 * Who a quote's run is reported as said by (rule 8's `speaker`): the spoken
 * words directly before the run's first word (`first`, a word index), read
 * back across clause and sentence marks, past an object pronoun after the verb
 * and a 'that', 'this' or 'it'. When they end in a reporting verb the run is a
 * REPORTED quote: `{ reported: true, name }`, else `{ reported: false }`.
 *
 * `name` is the verb's subject only when the verb DIRECTLY GOVERNS the run
 * (rule 8, "<name> said / says / told"), and null otherwise, so the quote is
 * refused: the verb is one of "said / says / told"; the subject, the verb and
 * the run are in one sentence (a segment, and no sentence mark between them);
 * no negator stands in that sentence from its start to the verb ('Never has
 * Elon said: …', 'That is not what Elon said. Fail fast.'); and the subject is
 * a name: written with a capital, not a pronoun or a function word (a
 * negator subject, 'Nobody said: …', is the scan's above), and either not the first word of its sentence or written
 * with a capital again in the stretch where no sentence starts ('Mentors said:
 * …' and 'Then said: …' name no one). When in doubt, no name. Hindi and Telugu
 * reporting verbs are not listed, so a reported quote there reads as not
 * reported (its speaker stays the app's); their scripts have no capitals, so
 * no name is ever read from them.
 */
export function reportedBy(stretch: ClaimStretch, first: number): { reported: false } | { reported: true; name: string | null } {
  const ordered = [...stretch.words].sort((a, b) => a.index - b.index)
  const before = ordered.filter((w) => w.index < first)
  // The spoken words before the run, nearest first, each with its main token.
  const spoken: { word: Word; t: string }[] = []
  for (let k = before.length - 1; k >= 0; k--) {
    const t = claimTokens(before[k].text).filter((x) => x !== CLAUSE_BREAK)
    if (t.length > 0) spoken.push({ word: before[k], t: t[t.length - 1] })
  }
  let k = 0
  if (spoken[k] && DEMONSTRATIVES.includes(spoken[k].t)) k += 1
  if (spoken[k] && OBJECT_PRONOUNS.includes(spoken[k].t) && spoken[k + 1] && REPORTING_VERBS.includes(spoken[k + 1].t)) k += 1
  const verb = spoken[k]
  if (!verb || !REPORTING_VERBS.includes(verb.t)) return { reported: false }
  const subject = spoken[k + 1]
  if (!NAMING_VERBS.includes(verb.t) || !subject) return { reported: true, name: null }
  const unnamed = { reported: true as const, name: null }

  // One sentence: one segment, and no sentence mark from the subject to the run.
  const segmentOf = (i: number): number => stretch.sentences.findIndex((s) => i >= s.wordStart && i <= s.wordEnd)
  if (segmentOf(subject.word.index) !== segmentOf(first) || segmentOf(first) < 0) return unnamed
  if (ordered.some((w) => w.index >= subject.word.index && w.index < first && SENTENCE_END.test(w.text))) return unnamed
  // That sentence's words up to the verb: from the segment's start or the last sentence mark before the subject.
  const segment = stretch.sentences[segmentOf(first)]
  const lead = ordered.filter((w) => w.index >= segment.wordStart && w.index < subject.word.index)
  let from = segment.wordStart
  for (const w of lead) if (SENTENCE_END.test(w.text)) from = w.index + 1
  const upToVerb = ordered.filter((w) => w.index >= from && w.index <= verb.word.index)
  if (upToVerb.some((w) => claimTokens(w.text).some(isNegator))) return unnamed

  // A name.
  const raw = bare(subject.word.text)
  const t = subject.t
  if (!/^\p{Lu}/u.test(raw) || NOT_NAMES.includes(t) || FUNCTION_WORDS_EN.includes(t)) return unnamed
  const startsSentence = (w: Word): boolean => {
    const seg = stretch.sentences[segmentOf(w.index)]
    if (!seg || w.index === seg.wordStart) return true
    const prev = ordered.filter((x) => x.index < w.index && x.index >= seg.wordStart).pop()
    return !prev || SENTENCE_END.test(prev.text)
  }
  if (startsSentence(subject.word)) {
    const again = ordered.some((w) => w.index !== subject.word.index && bare(w.text) === raw && !startsSentence(w))
    if (!again) return unnamed
  }
  return { reported: true, name: raw }
}

// ---------------------------------------------------------------------------
// The per-graphic core.

/** The most words a quote holds (rule 9). */
export const QUOTE_MAX_WORDS = 16

/** A keyword's words: one to four (rule 9). */
export const KEYWORD_MAX_WORDS = 4

/** Rule 6's English test, as `bind` reads `lang`. */
function isEnglish(lang: string): boolean {
  return /^en(?:$|[-_])/iu.test(lang)
}

/** A phrase's spoken tokens as one key, as `claimsOf` compares a title with the fixed titles. */
function spokenKey(text: string): string {
  return claimTokensOf(text).filter((t) => t !== CLAUSE_BREAK).join(' ')
}

function wordsOf(text: string): string[] {
  return text.split(/\s+/u).filter(Boolean)
}

/** The string at a claim's path in the data ('items[1].value', 'before.value'): `graphicFieldText`, the dock's and the claims' reader. */
function fieldText(data: GraphicData, path: string): string {
  return graphicFieldText(data, path)
}

/** What `checkGraphicData` found, and what a kept graphic is built from. */
interface Checked {
  problems: Problem[]
  claims: Claim[]
  bound: number[]
  stretch: ClaimStretch | null
}

function reasonText(reason: 'absent' | 'unpaired' | 'order' | 'negated' | 'whatif' | 'unit', text: string, sentence: string): string {
  switch (reason) {
    case 'absent':
      return `'${text}' is not said in ${sentence}`
    case 'unit':
      return `'${text}' is said in ${sentence} in another unit`
    case 'unpaired':
      return `'${text}' is not said with what it is paired with, in one sentence of ${sentence}`
    case 'order':
      return `'${text}' is not said in the order of its value in ${sentence}`
    case 'negated':
      return `'${text}' is said negated in ${sentence}`
    case 'whatif':
      return `'${text}' is said as a what-if in ${sentence}`
  }
}

/** A timeline item's `when` path ('items[2].when'). */
const TIMELINE_WHEN = /^items\[\d+\]\.when$/u

/** The earliest and latest year a timeline's when may be (step 6, docs/CLIPS.md §9). */
export const TIMELINE_YEARS = { from: 1000, to: 2999 } as const

/**
 * A timeline's `when` (step 6, docs/CLIPS.md §9; beyond its words): a YEAR as
 * said, four digits of any script and nothing else ('2019', native digits
 * mapped by rule 3), between `TIMELINE_YEARS`. Its row makes it the pair's
 * value, so rule 5 binds it as one number; a month, a date, 'last week',
 * 'day 3' or a range is not one year and is refused (when in doubt, drop):
 * the app never turns 'last year' into a year.
 */
function isYearClaim(c: Claim): boolean {
  const v = c.value
  if (c.kind !== 'number' || !v || v.unit !== '' || v.currency !== undefined) return false
  if (!Number.isInteger(v.n) || v.n < TIMELINE_YEARS.from || v.n > TIMELINE_YEARS.to) return false
  return /^\p{Nd}{4}$/u.test(c.text.normalize('NFC').trim())
}

/** The note a timeline's when that is not a year is refused with. */
export function notAYear(text: string): string {
  return `'${text}' is not a year: a timeline's when is one year as said, such as 2019`
}

/** The note a when is refused with when the speaker's own word for it is not a year said as a date ('1,500 guests', 'we had 2015 photos'). */
export function notSaidAsAYear(text: string, sentence: string): string {
  return `'${text}' is not said as a year in ${sentence}: a timeline's when is a year said as a date, such as 'in 2019'`
}

/**
 * The English words a year said as a date may stand after ('in 2015', 'since
 * 2018', 'back 2015' is not English but costs nothing): a heuristic, beyond
 * §9's words, so a count said as four digits ('we had 1500 guests', 'we shot
 * 2015 photos') is never drawn as a date. A year may also open its clause
 * ('2015 was the year'). `claimTokens`' form (lower case).
 */
export const YEAR_LEADS_EN: readonly string[] = Object.freeze([
  'in', 'since', 'by', 'until', 'till', 'from', 'to', 'of', 'back', 'year', 'around', 'during', 'after', 'before',
  'early', 'late', 'mid', 'circa', 'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december'
])

/** English words of four letters or more ending in s that are no plural noun, so a year before them is not read as a count. */
const NOT_PLURAL_EN: readonly string[] = [
  'this', 'thus', 'plus', 'less', 'unless', 'across', 'always', 'perhaps', 'whereas', 'besides', 'towards',
  'afterwards', 'sometimes', 'does', 'goes', 'ours', 'yours', 'theirs'
]

/**
 * Whether the spoken token `tokens[at]` (a sentence's `claimTokens`, clause
 * breaks included) is a year said as a date: four digits as said ('1,500'
 * and 'two thousand fifteen' are not, whatever the answer writes), and, in
 * English, after one of `YEAR_LEADS_EN` or at its clause's start, and not
 * directly before a plural noun ('2015 photos' is a count). Hindi and Telugu
 * take the four digits alone until the owner gives their postpositions. The
 * menu (menuGraphics.ts) asks the same, so it never offers a timeline the
 * validator would refuse for this. Pure.
 */
export function saidAsYear(tokens: readonly string[], at: number, english: boolean): boolean {
  if (!/^\p{Nd}{4}$/u.test(tokens[at] ?? '')) return false
  if (!english) return true
  const before = tokens[at - 1]
  const after = tokens[at + 1]
  const leads = before === undefined || before === CLAUSE_BREAK || YEAR_LEADS_EN.includes(before)
  const count = after !== undefined && /^\p{L}{4,}$/u.test(after) && after.endsWith('s') && !NOT_PLURAL_EN.includes(after)
  return leads && !count
}

/** The spoken tokens of the stretch sentence holding word `word`, and where in them that word's first digit-bearing token is. */
function spokenNumberAt(stretch: ClaimStretch, word: number): { tokens: string[]; at: number } | null {
  const s = stretch.sentences.find((x) => x.wordStart <= word && word <= x.wordEnd)
  if (!s) return null
  const tokens: string[] = []
  let at = -1
  for (const w of [...stretch.words].sort((a, b) => a.index - b.index)) {
    if (w.index < s.wordStart || w.index > s.wordEnd) continue
    for (const t of claimTokens(w.text)) {
      if (at < 0 && w.index === word && /\p{Nd}/u.test(t)) at = tokens.length
      tokens.push(t)
    }
  }
  return at < 0 ? null : { tokens, at }
}

/**
 * Whether `n` is said in the stretch only as part of a range or a ratio
 * ('from 10 to 20', '1 in 4'), which `numberSpans` reads as no number: the
 * note then says so, rather than "not said" of a number the speaker did say.
 */
function heldInRange(stretch: ClaimStretch, n: number): boolean {
  const byIndex = new Map(stretch.words.map((w) => [w.index, w]))
  return stretch.sentences.some((s) => {
    const tokens: string[] = []
    for (let i = s.wordStart; i <= s.wordEnd; i++) {
      const w = byIndex.get(i)
      if (w) tokens.push(...claimTokens(w.text))
    }
    return numberSpansHeld(tokens).some((x) => x.held === 'range' && Math.abs(x.value.n - n) <= 1e-9 * Math.max(1, Math.abs(n)))
  })
}

/** The per-graphic core, which `checkGraphicData` returns the problems of and `validateGraphics` keeps the binding of. */
function check(
  data: GraphicData,
  def: TemplateDef,
  grounding: GraphicSpec['grounding'],
  transcript: Transcript,
  speakers: readonly string[]
): Checked {
  const problems: Problem[] = []
  const out = (stretch: ClaimStretch | null, claims: Claim[] = [], bound: number[] = []): Checked => ({ problems, claims, bound, stretch })
  if (!grounding) {
    problems.push({ path: '$', message: 'has no sentence to ground it' })
    return out(null)
  }
  const sentence = grounding.sentence
  const stretch = stretchFor(transcript, sentence)
  if (!stretch) {
    problems.push({ path: '$.sentence', message: `'${sentence}' is not a sentence of the transcript` })
    return out(null)
  }
  const english = isEnglish(transcript.language)
  const record = data as unknown as Record<string, unknown>

  // Rule 9, what the template holds before anything binds.
  const items = Array.isArray(record.items) ? (record.items as unknown[]) : null
  if (items) {
    if (def.minItems !== undefined && items.length < def.minItems) {
      problems.push({ path: '$.items', message: `a ${def.id} needs at least ${def.minItems} items, has ${items.length}` })
    }
    if (def.maxItems !== undefined && items.length > def.maxItems) {
      problems.push({ path: '$.items', message: `a ${def.id} holds at most ${def.maxItems} items, has ${items.length}` })
    }
  }
  // Step 6's two-sided templates (§9): each side a { label, value } of strings, or nothing is drawn or bound for it.
  const sides = GRAPHIC_SIDES[data.template]
  if (sides) {
    const missing = sides.filter((side) => {
      const v = record[side] as Record<string, unknown> | null | undefined
      return v === null || typeof v !== 'object' || typeof v.label !== 'string' || typeof v.value !== 'string'
    })
    for (const side of missing) problems.push({ path: `$.${side}`, message: `a ${graphicName(def.id)} needs its ${side} side: a label and a value` })
    if (missing.length > 0) return out(stretch)
  }
  if (data.template === 'quote' && data.kind !== 'social' && wordsOf(data.text).length > QUOTE_MAX_WORDS) {
    problems.push({ path: '$.text', message: `a quote is at most ${QUOTE_MAX_WORDS} words, this is ${wordsOf(data.text).length}` })
  }
  if (data.template === 'keyword') {
    const n = wordsOf(data.words).length
    if (n < 1 || n > KEYWORD_MAX_WORDS) {
      problems.push({ path: '$.words', message: `a keyword is 1 to ${KEYWORD_MAX_WORDS} said words, this is ${n}` })
    }
    // Rule 8's index mode: a range check is all the validator can do.
    if (!Number.isInteger(data.lit) || data.lit < 0 || data.lit >= n) {
      problems.push({ path: '$.lit', message: `lit ${data.lit} is not one of the keyword's ${n} words` })
    }
    // Rule 9: in English, at least one token outside the function words.
    if (english && n > 0 && claimTokensOf(data.words).filter((t) => t !== CLAUSE_BREAK).every((t) => FUNCTION_WORDS_EN.includes(t))) {
      problems.push({ path: '$.words', message: `'${data.words}' holds no word that says anything` })
    }
  }

  const claims = claimsOf(data, def)
  // A value field must be one number (rule 9: a counter must contain a number); a timeline's when, one year.
  for (const c of claims) {
    if (data.template === 'timeline' && TIMELINE_WHEN.test(c.path)) {
      if (!isYearClaim(c)) problems.push({ path: `$.${c.path}`, message: notAYear(c.text) })
    } else if (c.kind === 'number' && c.value === undefined) {
      problems.push({ path: `$.${c.path}`, message: `'${c.text}' is not one number` })
    }
  }
  // A grounded field with words but no content word grounds nothing (its words would be drawn unchecked);
  // a steps row and a callout's label must say something, for each is a beat.
  const fixedTitles = new Set((def.fixedTitles ?? []).map(spokenKey))
  const hasClaim = new Set(claims.map((c) => c.path))
  const fields: string[] = []
  for (const key of Object.keys(def.fields)) {
    if (def.fields[key] !== 'grounded') continue
    if (!key.startsWith('items.')) fields.push(key)
    else if (items) items.forEach((_, j) => fields.push(`items[${j}].${key.slice('items.'.length)}`))
  }
  // Rule 8: no mark lands in the picture that the binding trimmed away ('-bride', 'clients?', '¬easy').
  const kind = typeof record.kind === 'string' ? record.kind : undefined
  const modes = { ...def.fields, ...((kind && def.kindFields?.[kind]) || {}) }
  const valuePaths = new Set(claims.filter((c) => c.kind === 'number').map((c) => c.path))
  for (const key of Object.keys(modes)) {
    const mode = modes[key]
    if (mode !== 'grounded' && mode !== 'verbatim') continue
    const paths = !key.startsWith('items.') ? [key] : items ? items.map((_, j) => `items[${j}].${key.slice('items.'.length)}`) : []
    for (const path of paths) {
      if (valuePaths.has(path)) continue
      const text = fieldText(data, path)
      const marks = marksOf(text, mode === 'verbatim' ? 'verbatim' : 'words')
      if (marks.length > 0) problems.push({ path: `$.${path}`, message: `'${text}' draws '${marks.join("', '")}', which the transcript cannot ground` })
    }
  }
  for (const path of fields) {
    if (hasClaim.has(path)) continue
    const text = fieldText(data, path)
    // A steps row, a timeline row and a callout's label must say something: each is drawn as a beat's words.
    const mustSay = ((data.template === 'steps' || data.template === 'timeline') && path.endsWith('.label')) || (data.template === 'callout' && path === 'label')
    if (path === 'title' && fixedTitles.has(spokenKey(text))) continue
    if (text.trim() !== '' || mustSay) {
      problems.push({ path: `$.${path}`, message: `'${text}' holds no word the transcript can ground` })
    }
  }
  if (problems.length > 0) return out(stretch, claims)

  // Rules 5-8: one occurrence per claim, pairs together, spoken order, negation, runs.
  const r = bind(claims, stretch, transcript.language)
  if (!r.ok) {
    const seen = new Set<string>()
    for (const c of r.missing) {
      if (seen.has(c.path)) continue
      seen.add(c.path)
      const row = r.reason === 'order' && c.kind === 'token' && c.pair === undefined
      // Step 6's pairs are drawn in spoken order (`pairsInOrder`): a before said after its after is out of the drawn order.
      const drawnOrder = r.reason === 'order' && def.pairsInOrder === true
      // A number the speaker said only inside a range ('from 10 to 20') is said, but not as one number.
      const ranged = r.reason === 'absent' && c.kind === 'number' && c.value !== undefined && heldInRange(stretch, c.value.n)
      const message = row
        ? `'${fieldText(data, c.path)}' is not said in the order the list draws it in ${sentence}`
        : ranged
          ? `'${fieldText(data, c.path)}' is said as part of a range or a ratio in ${sentence}, not as one number`
          : drawnOrder
          ? `'${fieldText(data, c.path)}' is not said in the order the ${graphicName(def.id)} draws it in ${sentence}`
          : reasonText(r.reason, fieldText(data, c.path), sentence)
      problems.push({ path: `$.${c.path}`, message })
    }
    return out(stretch, claims)
  }
  // A verbatim field's '?' and '!' only where the speaker's own word carries them.
  claims.forEach((c, i) => {
    if (c.kind !== 'run') return
    const unsaid = marksUnsaid(c.text, stretch, r.at[i])
    if (unsaid.length > 0) problems.push({ path: `$.${c.path}`, message: `'${c.text}' draws '${unsaid.join("', '")}', which is not said in ${sentence}` })
  })

  // Rule 9 on the MATCHED stretch numbers (rule 5: the template decides).
  if (data.template === 'ring') {
    const i = claims.findIndex((c) => c.kind === 'number')
    const m = r.matched[i]
    if (!m || m.unit !== '%') problems.push({ path: '$.value', message: `'${data.value}' is not said as a percentage in ${sentence}` })
    else if (m.n < 0 || m.n > 100) problems.push({ path: '$.value', message: `'${data.value}' is not a share of a whole (0 to 100%)` })
  }
  // A timeline's when is a year as said: a bare spec year never binds to an amount ('$2019'), nor to a
  // word the speaker did not say as a year ('1,500', 'we had 1500 guests'); and its years rise down the rail.
  if (data.template === 'timeline') {
    const years: number[] = []
    claims.forEach((c, i) => {
      const m = r.matched[i]
      if (!TIMELINE_WHEN.test(c.path) || !m) return
      if (m.unit !== '' || m.currency !== undefined) {
        problems.push({ path: `$.${c.path}`, message: reasonText('unit', c.text, sentence) })
        return
      }
      const said = spokenNumberAt(stretch, r.at[i])
      if (!said || !saidAsYear(said.tokens, said.at, english)) {
        problems.push({ path: `$.${c.path}`, message: notSaidAsAYear(c.text, sentence) })
        return
      }
      years.push(m.n)
    })
    if (problems.length === 0 && years.some((y, k) => k > 0 && !(years[k - 1] < y))) {
      problems.push({ path: '$.items', message: `the timeline's years are not said in date order in ${sentence}` })
    }
  }
  // One unit across a list's values, and across the two sides of a before-and-after or a versus ($1,500 against 40% is no comparison).
  if (data.template === 'bars' || data.template === 'before-after' || data.template === 'versus') {
    const units = claims.flatMap((c, i) => (c.kind === 'number' && r.matched[i] ? [`${r.matched[i]!.unit}${r.matched[i]!.currency ?? ''}`] : []))
    if (new Set(units).size > 1) {
      const bars = data.template === 'bars'
      const what = bars ? 'the bars are' : `the two sides of the ${graphicName(def.id)} are`
      problems.push({ path: bars ? '$.items' : '$', message: `${what} said in ${sentence} in more than one unit` })
    }
  }
  // Rule 8's speaker mode, a said quote's.
  if (data.template === 'quote' && data.kind !== 'social') {
    const allowed = speakerFor(stretch, r.at[0])
    const said = data.speaker.normalize('NFC').toLowerCase()
    const ok =
      'refused' in allowed
        ? false
        : allowed.reported
          ? said === allowed.speaker.normalize('NFC').toLowerCase()
          : said === '' || speakers.some((s) => s.normalize('NFC').toLowerCase() === said)
    if (!ok) {
      const why = 'refused' in allowed ? allowed.refused : allowed.reported ? `the stretch says ${allowed.speaker} said it` : 'no one is named saying it'
      problems.push({ path: '$.speaker', message: `'${data.speaker}' is not who said it: ${why}` })
    }
  }
  // Steps' parents are the app's (rule 9): a tree that is not one is never drawn.
  if (data.template === 'steps' && data.items.some((it) => it.parent !== undefined)) {
    if (!parentsValid(data.items.map((it) => it.parent ?? -1))) problems.push({ path: '$.items', message: 'the steps are not a valid tree' })
  }
  return out(stretch, claims, r.at)
}

/** The speaker a said quote's run allows (rule 8): the reporting verb's named subject, or the app's ('' or the asset's), or refused. */
function speakerFor(stretch: ClaimStretch, first: number): { reported: true; speaker: string } | { reported: false } | { refused: string } {
  const r = reportedBy(stretch, first)
  if (!r.reported) return { reported: false }
  if (r.name === null) return { refused: 'it is reported speech and the transcript does not name who said it' }
  return { reported: true, speaker: r.name }
}

/**
 * The per-graphic core (§6.7): rules 4-9 over one graphic's data against its
 * stretch (`grounding.sentence` and one sentence either side, over capped
 * segments; binding within one sentence). Empty means it grounds. Each
 * problem's path is the field's, rooted at the data ('$.items[1].value'), and
 * its message says why without "dropped": the dock shows it as a warning under
 * the field (§6.6), and `validateGraphics` drops the graphic with it.
 *
 * `speakers` (beyond §6.7's signature, optional): the names the app may set as
 * a said quote's speaker, the asset's Speaker and a link's channel. The
 * validator has no project: its caller passes the one name the app would set
 * (`validateGraphics`' `options.speaker`, `quoteSpeakerFor` in run.ts), so a
 * model's quote takes that name, '' without one, or the name the stretch says
 * said it ("<name> said / says / told"), never another.
 * `user`, `fixed` and app fields are never checked; a lower third's `name` is
 * the app's and is not checked here.
 */
export function checkGraphicData(
  data: GraphicData,
  def: TemplateDef,
  grounding: GraphicSpec['grounding'],
  transcript: Transcript,
  speakers: readonly string[] = []
): Problem[] {
  return check(data, def, grounding, transcript, speakers).problems
}

// ---------------------------------------------------------------------------
// The answer as a whole.

/** Templates no model ever fills, whatever a menu offers (rule 9; §6.6). */
const NEVER_FROM_A_MODEL: readonly string[] = ['lower-third', 'screen-card']

/** What the panel keeps of each drawn field, in grapheme clusters (§6.6's "kept to"); `why` is cut, the rest drop. */
export const GRAPHIC_KEPT_CHARS = { title: 40, value: 16, label: 40, itemLabel: 32, itemValue: 16, quote: 120, words: 40, why: 60 } as const

/** A graphic's data from one answer graphic's flat fields: the template's own fields, the app's at their defaults (§6.6). */
function dataOf(g: AnswerGraphic, id: GraphicTemplateId): GraphicData | null {
  switch (id) {
    case 'counter':
    case 'ring':
      return { template: id, value: g.value, label: g.label }
    case 'bars':
      return { template: 'bars', title: g.title, items: g.items.map((i) => ({ label: i.label, value: i.value })) }
    case 'steps':
      return { template: 'steps', title: g.title, items: g.items.map((i) => ({ label: i.label })), connector: 'none' }
    case 'quote':
      return { template: 'quote', kind: 'said', text: g.quote, speaker: '' }
    case 'callout':
      // `shape` is the app's, set at placement (§6.2); arrow until then.
      return { template: 'callout', label: g.label, shape: 'arrow' }
    case 'keyword':
      return { template: 'keyword', words: g.words, lit: g.lit }
    case 'lower-third':
      // Built so that it is rule 9's "not offered", not a missing arm, that drops a model's lower third.
      return { template: 'lower-third', name: '', role: '' }
    // Step 6's three (§9) take the answer's `items`, so the one flat object gains no key (each would cost every graphic's answer tokens):
    // a timeline's rows, each `value` its when; a before-and-after's and a versus' two rows, its sides in drawn order.
    case 'timeline':
      return { template: 'timeline', items: g.items.map((i) => ({ when: i.value, label: i.label })) }
    case 'before-after':
    case 'versus': {
      if (g.items.length !== 2) return null
      const [a, b] = g.items.map((i) => ({ label: i.label, value: i.value }))
      return id === 'before-after' ? { template: 'before-after', before: a, after: b } : { template: 'versus', left: a, right: b }
    }
    default:
      return null
  }
}

/** Step 6's two-sided templates: their answer `items` are exactly two rows, the sides in drawn order. */
export const SIDE_ROWS = 2

/** The note a two-sided graphic whose answer holds other than two rows is dropped with. */
export function sideRowsNote(template: string, rows: number): string {
  const [first, second] = GRAPHIC_SIDES[template as GraphicTemplateId] ?? ['first', 'second']
  return `a ${graphicName(template)} is ${SIDE_ROWS} items, the ${first} and then the ${second}; this has ${rows}`
}

/**
 * The answer's path of a data path: a quote's `text` is the answer's `quote`;
 * a timeline row's `when` its item's `value`; a side ('$.after.value',
 * '$.left') its answer item ('.items[1].value', '.items[0]').
 */
function answerPath(root: string, dataPath: string, template: string): string {
  const rest = dataPath.replace(/^\$/u, '')
  if (template === 'quote') return `${root}${rest.replace(/^\.text\b/u, '.quote')}`
  if (template === 'timeline') return `${root}${rest.replace(/^(\.items\[\d+\])\.when\b/u, '$1.value')}`
  const sides = GRAPHIC_SIDES[template as GraphicTemplateId]
  if (sides) {
    const m = /^\.(\w+)(\..*)?$/u.exec(rest)
    const k = m ? sides.indexOf(m[1]) : -1
    if (m && k >= 0) return `${root}.items[${k}]${m[2] ?? ''}`
  }
  return `${root}${rest}`
}

function cutGraphemes(text: string, max: number): string {
  if (graphemeCount(text) <= max) return text
  const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: { granularity: string }) => { segment(t: string): Iterable<{ segment: string }> } }).Segmenter
  const parts = S ? Array.from(new S(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment) : Array.from(text)
  return `${parts.slice(0, max - 1).join('')}…`
}

/** Over its kept length (§6.6), each drawn field of the answer graphic, as problems on the answer's paths. */
function overLength(g: AnswerGraphic, def: TemplateDef, root: string): Problem[] {
  const k = GRAPHIC_KEPT_CHARS
  const out: Problem[] = []
  const over = (path: string, text: string, max: number): void => {
    const n = graphemeCount(text)
    if (n > max) out.push({ path: `${root}.${path}`, message: `is ${n} characters, at most ${max} are drawn` })
  }
  const f = def.fields
  if (f.title) over('title', g.title, k.title)
  if (f.value) over('value', g.value, k.value)
  if (f.label) over('label', g.label, k.label)
  if (f.text) over('quote', g.quote, k.quote)
  if (f.words) over('words', g.words, k.words)
  // Step 6's three hold their fields in `items` (`dataOf`): each row's label and value (a when, a side's value).
  const rows = f['items.value'] || f['items.when'] || GRAPHIC_SIDES[def.id] !== undefined
  g.items.forEach((it, j) => {
    if (f['items.label'] || GRAPHIC_SIDES[def.id]) over(`items[${j}].label`, it.label, k.itemLabel)
    if (rows) over(`items[${j}].value`, it.value, k.itemValue)
  })
  return out
}

/**
 * The word index of each beat (§6.8, §6.2's table), from the bound claims:
 * `counter` and `ring` their value's word; `bars` each item's value's word, in
 * item order; `steps` each item's label's first bound word; `callout` its
 * label's first bound word; `keyword` its run's first word; `quote` one per
 * word of the run, from its first word (§6.8: "A quote's are its words"). How
 * those words become times, spread and lead included, is `graphicBeats`'
 * (T3's).
 */
function beatWordsOf(data: GraphicData, claims: readonly Claim[], bound: readonly number[], stretch: ClaimStretch): number[] {
  const at = (pred: (c: Claim) => boolean): number[] => claims.flatMap((c, i) => (pred(c) ? [bound[i]] : []))
  switch (data.template) {
    case 'counter':
    case 'ring':
      return at((c) => c.kind === 'number').slice(0, 1)
    case 'bars':
    // Step 6's three (§9): each element on its value's word, in drawn order (a timeline row on its when).
    case 'timeline':
    case 'before-after':
    case 'versus':
      return at((c) => c.kind === 'number')
    case 'steps':
      return data.items.flatMap((_, j) => {
        const mine = at((c) => c.path === `items[${j}].label`)
        return mine.length > 0 ? [Math.min(...mine)] : []
      })
    case 'callout': {
      const mine = at((c) => c.path === 'label')
      return mine.length > 0 ? [Math.min(...mine)] : []
    }
    case 'keyword':
      return bound.slice(0, 1)
    case 'quote': {
      if (bound.length === 0) return []
      const want = claimTokensOf(data.text).filter((t) => t !== CLAUSE_BREAK).length
      const ordered = [...stretch.words].sort((a, b) => a.index - b.index).filter((w) => w.index >= bound[0])
      const out: number[] = []
      let got = 0
      for (const w of ordered) {
        if (got >= want) break
        const n = claimTokens(w.text).filter((t) => t !== CLAUSE_BREAK).length
        if (n === 0) continue
        out.push(w.index)
        got += n
      }
      return out
    }
    default:
      return []
  }
}

/**
 * Every word a bound number is said over: the words of each number span of
 * its sentence in the stretch (tokenised as `bind` tokenises it, a currency,
 * a scale word and a unit included) whose value token is word `at`, the one
 * `bind` records. `[at]` when no span is found there.
 */
function numberWordsAt(stretch: ClaimStretch, at: number): number[] {
  const byIndex = new Map(stretch.words.map((w) => [w.index, w]))
  for (const s of stretch.sentences) {
    if (at < s.wordStart || at > s.wordEnd) continue
    const toks: { t: string; word: number }[] = []
    for (let w = s.wordStart; w <= s.wordEnd; w++) {
      const word = byIndex.get(w)
      if (word) for (const t of claimTokens(word.text)) toks.push({ t, word: w })
    }
    const words = numberSpans(toks.map((x) => x.t))
      .filter((n) => toks[n.at].word === at)
      .flatMap((n) => toks.slice(n.from, n.end).map((x) => x.word))
    if (words.length > 0) return [...new Set(words)]
  }
  return [at]
}

/** §6.6: a graphic whose number claims bound to a YouTube word or an unsure Whisper word (any word the number is said over) is a proposal only. */
function proposalOf(claims: readonly Claim[], bound: readonly number[], menu: GraphicsMenu, transcript: Transcript, stretch: ClaimStretch): GraphicSpec['proposal'] {
  const numbers = claims.flatMap((c, i) => (c.kind === 'number' ? [bound[i]] : []))
  if (numbers.length === 0) return undefined
  if (menu.wordSource !== 'whisper') return { reason: 'check-the-number', wordSource: menu.wordSource }
  const byIndex = new Map(transcript.words.map((w) => [w.index, w]))
  const unsure = numbers.flatMap((at) => numberWordsAt(stretch, at)).some((i) => {
    const c = byIndex.get(i)?.confidence
    return c !== null && c !== undefined && c < 0.5
  })
  return unsure ? { reason: 'check-the-number', wordSource: 'whisper-unsure' } : undefined
}

/**
 * One graphic, repaired and checked, or the problems that drop it (§6.7:
 * "Everything else is one graphic at a time"). `root` is its path in the
 * answer ('$.graphics[2]'). Repairs, each with a note: a keyword's `lit` out of
 * range to its last word (rule 8's index mode); a bars or steps title that
 * does not ground to the template's first fixed title (§6.6); a steps list's
 * connector and every parent set by the app (`treeParents`), flat with a
 * `line` when `parentsValid` fails (rule 9); a said quote's speaker set by the
 * app (rule 8). Everything else that fails drops the graphic.
 */
function settleOne(
  input: GraphicData,
  sentence: string,
  why: string,
  source: GraphicCandidate['source'],
  root: string,
  menu: GraphicsMenu,
  transcript: Transcript,
  speaker = ''
): { kept: GraphicCandidate; notes: Problem[] } | { dropped: Problem[] } {
  const notes: Problem[] = []
  const def = GRAPHIC_TEMPLATES[input.template]
  if (!def) return { dropped: [{ path: `${root}.template`, message: `graphic dropped: '${input.template}' is not offered` }] }
  const data = structuredClone(input) as GraphicData
  const drop = (problems: Problem[]): { dropped: Problem[] } => ({
    dropped: problems.map((p) => ({ path: answerPath(root, p.path, data.template), message: `graphic dropped: ${p.message}` }))
  })

  if (data.template === 'keyword') {
    const n = wordsOf(data.words).length
    if (n > 0 && (!Number.isInteger(data.lit) || data.lit < 0 || data.lit >= n)) {
      notes.push({ path: `${root}.lit`, message: `graphic repaired: lit ${data.lit} is not one of the ${n} words — the last one is lit` })
      data.lit = n - 1
    }
  }
  if (data.template === 'steps') {
    // A parent from anywhere but tree.ts is never trusted.
    data.items = data.items.map((it) => ({ label: it.label }))
    data.connector = 'none'
  }
  if (data.template === 'quote' && data.kind !== 'social') data.speaker = speaker

  const grounding = { assetId: menu.assetId, sentence, words: [] as number[] }
  if (data.template === 'quote' && data.kind !== 'social') {
    // The app's speaker (rule 8): the name the stretch says said a reported quote, else the asset's (`speaker`, '' without one).
    const c0 = check(data, def, grounding, transcript, [])
    if (c0.stretch && c0.bound.length > 0) {
      const allowed = speakerFor(c0.stretch, c0.bound[0])
      if ('refused' in allowed) return drop([{ path: '$.text', message: `'${data.text}': ${allowed.refused}` }])
      if (allowed.reported) data.speaker = allowed.speaker
    }
  }
  const speakers = speaker === '' ? [] : [speaker]
  let problems = self.checkGraphicData(data, def, grounding, transcript, speakers)
  if ((data.template === 'bars' || data.template === 'steps') && def.fixedTitles?.length && problems.some((p) => p.path === '$.title')) {
    const fixed = def.fixedTitles[0]
    notes.push({ path: `${root}.title`, message: `graphic repaired: the title '${data.title}' is not said in ${sentence} — '${fixed}'` })
    data.title = fixed
    problems = self.checkGraphicData(data, def, grounding, transcript, speakers)
  }
  if (problems.length > 0) return drop(problems)

  const c = check(data, def, grounding, transcript, [])
  const stretch = c.stretch!
  if (data.template === 'steps') {
    const items = c.claims.flatMap((cl, i) => (cl.path.startsWith('items[') ? [c.bound[i]] : []))
    const lo = Math.min(...items)
    const hi = Math.max(...items)
    const words = transcript.words.filter((w) => w.index >= lo && w.index <= hi)
    const parents = treeParents(data.items, data.title, words)
    if (parentsValid(parents)) {
      data.items = data.items.map((it, j) => ({ label: it.label, parent: parents[j] }))
      data.connector = connectorFor(parents)
    } else {
      notes.push({ path: `${root}.items`, message: 'graphic repaired: the steps do not make a valid tree — drawn as a list with a line' })
      data.items = data.items.map((it) => ({ label: it.label, parent: -1 }))
      data.connector = 'line'
    }
  }
  const proposal = proposalOf(c.claims, c.bound, menu, transcript, stretch)
  const kept: GraphicCandidate = {
    sentence,
    data,
    bound: c.bound,
    beatWords: beatWordsOf(data, c.claims, c.bound, stretch),
    why: cutGraphemes(why, GRAPHIC_KEPT_CHARS.why),
    source,
    ...(proposal ? { proposal } : {})
  }
  return { kept, notes }
}

/**
 * A graphic the validator DROPPED, as it would have been drawn, for the
 * Transcript tile's **Add** (try-out 1, 2026-11-15: "even the ones that did
 * not trigger, add them too"; `GraphicDrop.add`). The owner's click is the
 * review, as Keep is for a proposal, so nothing here judges truth; it only
 * makes the graphic whole enough to place:
 *
 * - Null when it cannot be drawn: a template with no row in
 *   `GRAPHIC_TEMPLATES`, a lower third or screen card (never a model's), a
 *   sentence that is not the menu's (nothing to time it by), or nothing to
 *   draw (every drawn string empty).
 * - The validator's repairs that make it drawable: a keyword's `lit` brought
 *   into range, a steps list drawn flat with a line (its parents are the
 *   app's and are not read from a graphic that did not bind), a said quote's
 *   speaker the app's (`speaker`).
 * - Its words: `bind` as far as it came. A negated, what-if, out-of-order or
 *   unpaired graphic carries the assignment `bind` judged (`at`), so its beat
 *   words are the ones it would have had (`beatWordsOf`), on the words it
 *   was refused for. One `bind` could not place at all (not said, another
 *   unit, a field that grounds nothing) has no words of its own: it is timed
 *   on its sentence's first word on the menu, one beat (a template's later
 *   beats fall back to its last, templates/layout.ts), so it lands on its
 *   sentence.
 * - No `proposal`: the click is the check.
 *
 * Pure.
 */
export function droppedCandidate(
  input: GraphicData,
  sentence: string,
  why: string,
  source: GraphicCandidate['source'],
  menu: GraphicsMenu,
  transcript: Transcript,
  speaker = ''
): GraphicCandidate | null {
  const def = GRAPHIC_TEMPLATES[input.template]
  if (!def) return null
  const onMenu = menu.sentences.find((s) => s.id === sentence)
  if (!onMenu) return null
  const data = structuredClone(input) as GraphicData
  if (data.template === 'keyword') {
    const n = wordsOf(data.words).length
    if (n > 0 && (!Number.isInteger(data.lit) || data.lit < 0 || data.lit >= n)) data.lit = n - 1
  }
  if (data.template === 'steps') {
    data.items = data.items.map((it) => ({ label: it.label, parent: -1 }))
    data.connector = 'line'
  }
  if (data.template === 'quote' && data.kind !== 'social') data.speaker = speaker
  const drawn = (() => {
    switch (data.template) {
      case 'counter':
      case 'ring':
        return [data.value, data.label]
      case 'bars':
        return [data.title, ...data.items.flatMap((i) => [i.label, i.value])]
      case 'steps':
        return [data.title, ...data.items.map((i) => i.label)]
      case 'quote':
        return [data.text]
      case 'callout':
        return [data.label]
      case 'keyword':
        return [data.words]
      case 'timeline':
        return data.items.flatMap((i) => [i.when, i.label])
      case 'before-after':
        return [data.before.label, data.before.value, data.after.label, data.after.value]
      case 'versus':
        return [data.left.label, data.left.value, data.right.label, data.right.value]
      default:
        // A lower third and a screen card are the app's, never a dropped graphic's: no arm, so nothing to draw, so no Add.
        return []
    }
  })()
  if (drawn.every((s) => s.trim() === '')) return null

  let bound: number[] = []
  let beatWords: number[] = []
  const stretch = stretchFor(transcript, sentence)
  if (stretch) {
    const claims = claimsOf(data, def)
    // A value field that is not one number cannot bind: no words of its own.
    if (claims.length > 0 && claims.every((c) => c.kind !== 'number' || c.value !== undefined)) {
      const r = bind(claims, stretch, transcript.language)
      // Bind's judged assignment, read whether it passed or not: a refused one (negated, what-if, order) still says which words.
      const at = r.at
      if (at && at.length === claims.length) {
        bound = [...at]
        beatWords = beatWordsOf(data, claims, at, stretch)
      }
    }
  }
  if (beatWords.length === 0) {
    bound = []
    beatWords = [onMenu.wordStart]
  }
  return { sentence, data, bound, beatWords, why: cutGraphemes(why, GRAPHIC_KEPT_CHARS.why), source }
}

/**
 * One answer graphic's data for `droppedCandidate`, or null when it cannot be
 * drawn as answered: a template with no row in `GRAPHIC_TEMPLATES`, or a
 * drawn field over its kept length (§6.6: the painter is sized for those).
 */
export function answerDataForAdd(g: AnswerGraphic): GraphicData | null {
  // A lower third or screen card is refused by `droppedCandidate` itself.
  const def = GRAPHIC_TEMPLATES[g.template as GraphicTemplateId]
  if (!def) return null
  if (overLength(g, def, '$').length > 0) return null
  return dataOf(g, g.template as GraphicTemplateId)
}

/**
 * The answer fields one graphic filled that its template does not hold (§6.6:
 * "unused ones left as ''"): a string field not '' after trimming, an `items`
 * row with a label or a value, a steps row's `value`, a `lit` not 0. Each is
 * left out of the graphic's data (`dataOf` reads only its template's), so a
 * graphic is repaired, never dropped, for them; the note names the field.
 */
function strayFields(g: AnswerGraphic, template: GraphicTemplateId): string[] {
  const holds: Record<string, readonly string[]> = {
    counter: ['value', 'label'],
    ring: ['value', 'label'],
    bars: ['title', 'items'],
    steps: ['title', 'items'],
    quote: ['quote'],
    callout: ['label'],
    keyword: ['words', 'lit'],
    timeline: ['items'],
    'before-after': ['items'],
    versus: ['items']
  }
  const own = holds[template] ?? []
  const out: string[] = []
  for (const f of ['title', 'value', 'label', 'quote', 'words'] as const) {
    if (!own.includes(f) && g[f].trim() !== '') out.push(f)
  }
  if (!own.includes('items') && g.items.some((it) => it.label.trim() !== '' || it.value.trim() !== '')) out.push('items')
  if (template === 'steps') g.items.forEach((it, j) => (it.value.trim() !== '' ? out.push(`items[${j}].value`) : undefined))
  if (!own.includes('lit') && g.lit !== 0) out.push('lit')
  return out
}

/**
 * Rule 9's "not offered" and the menu's sentences: a template the menu did not
 * offer (a `callout` without a subject track, §6.6), or `lower-third` or
 * `screen-card` whatever the menu says, or a sentence not on the menu, drops
 * the graphic. Null when it may go on.
 */
function offered(template: string, sentence: string, menu: GraphicsMenu, root: string): Problem | null {
  if (NEVER_FROM_A_MODEL.includes(template) || !(menu.templates as string[]).includes(template)) {
    return { path: `${root}.template`, message: `graphic dropped: '${template}' is not offered` }
  }
  if (!menu.sentences.some((s) => s.id === sentence)) {
    return { path: `${root}.sentence`, message: `graphic dropped: '${sentence}' is not a sentence on the menu` }
  }
  return null
}

/**
 * Why graphics cut off at their token cap are not used: `validateGraphics`'
 * sentence for a parsed answer that was truncated, and `settleGraphics`' for
 * one too cut off to parse (run.ts). One constant, never two copies.
 */
export const GRAPHICS_OUT_OF_ROOM = "The model's graphics ran out of room before it finished"

/**
 * Does a `graphics@1` answer make sense against its menu (§6.7). Rejects only
 * what `validate2.ts` rejects: an answer cut off at the token cap and the wrong
 * shape (checked by `conforms` against `graphicsSchema(menu, { constrained:
 * false })`, the decoder's schema without its enums, lengths and ranges, so
 * there is one shape). Everything else
 * is one graphic at a time: repaired with a note, or dropped with problems
 * whose paths are the answer's ('$.graphics[1].items[0].value') and whose
 * messages the panel shows ("graphic dropped: '45%' is not said in s07").
 * `dropped` holds every note, the repairs' included ("graphic repaired: …").
 *
 * Per graphic: its sentence must be one of the menu's; its template one the
 * menu offers, and never `lower-third` or `screen-card`, whatever the menu
 * says ("not offered"); each drawn field within its kept length (§6.6); then
 * `checkGraphicData`, the one the dock calls. A field another template holds,
 * filled, is left out with a note (`strayFields`).
 *
 * `options.speaker` (beyond §6.7's signature): the app's speaker for a said
 * quote that is not reported speech, the asset's Speaker or a link's channel
 * (`quoteSpeakerFor`, run.ts; §6.6, §16.31); '' when absent.
 */
export function validateGraphics(
  answer: unknown,
  menu: GraphicsMenu,
  transcript: Transcript,
  options: { truncated?: boolean; speaker?: string } = {}
): { kept: GraphicCandidate[]; dropped: Problem[] } | { rejected: string } {
  if (options.truncated) return { rejected: GRAPHICS_OUT_OF_ROOM }
  const shape = conforms(graphicsSchema(menu, { constrained: false }), answer)
  if (shape.length > 0) return { rejected: `The graphics are not the shape asked for — ${shape[0].path} ${shape[0].message}` }
  const graphics = (answer as GraphicsAnswer).graphics
  const kept: GraphicCandidate[] = []
  const dropped: Problem[] = []
  graphics.forEach((g, i) => {
    const root = `$.graphics[${i}]`
    const off = offered(g.template, g.sentence, menu, root)
    if (off) {
      dropped.push(off)
      return
    }
    if (GRAPHIC_SIDES[g.template as GraphicTemplateId] && g.items.length !== SIDE_ROWS) {
      dropped.push({ path: `${root}.items`, message: `graphic dropped: ${sideRowsNote(g.template, g.items.length)}` })
      return
    }
    const data = dataOf(g, g.template as GraphicTemplateId)
    const def = GRAPHIC_TEMPLATES[g.template as GraphicTemplateId]
    if (!data || !def) {
      dropped.push({ path: `${root}.template`, message: `graphic dropped: '${g.template}' is not offered` })
      return
    }
    const long = overLength(g, def, root)
    if (long.length > 0) {
      dropped.push(...long.map((p) => ({ path: p.path, message: `graphic dropped: ${p.message}` })))
      return
    }
    const r = settleOne(data, g.sentence, g.why, 'model', root, menu, transcript, options.speaker ?? '')
    if ('dropped' in r) dropped.push(...r.dropped)
    else {
      kept.push(r.kept)
      const stray = strayFields(g, g.template as GraphicTemplateId)
      dropped.push(
        ...stray.map((f) => ({ path: `${root}.${f}`, message: `graphic repaired: '${f}' is not a field of a ${g.template} — left out` })),
        ...r.notes
      )
    }
  })
  return { kept, dropped }
}

/**
 * The baseline's candidates (§6.10, lane T4's `baselineGraphics`), validated
 * the same way as a model's graphics (§6.7): each one's data through the same
 * repairs and `checkGraphicData`, its `bound`, `beatWords` and proposal
 * recomputed, never taken from the candidate; paths '$.baseline[i]'.
 */
export function validateBaseline(
  candidates: readonly GraphicCandidate[],
  menu: GraphicsMenu,
  transcript: Transcript,
  options: { speaker?: string } = {}
): { kept: GraphicCandidate[]; dropped: Problem[] } {
  const kept: GraphicCandidate[] = []
  const dropped: Problem[] = []
  candidates.forEach((cand, i) => {
    const root = `$.baseline[${i}]`
    const off = offered(cand.data.template, cand.sentence, menu, root)
    if (off) {
      dropped.push(off)
      return
    }
    const r = settleOne(cand.data, cand.sentence, cand.why, 'baseline', root, menu, transcript, options.speaker ?? '')
    if ('dropped' in r) dropped.push(...r.dropped)
    else {
      kept.push(r.kept)
      dropped.push(...r.notes)
    }
  })
  return { kept, dropped }
}

