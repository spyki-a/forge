import type { Matched, MatchLine } from './ask'
import { bigOf, readInputs, shapeOf, standsAsBuilt } from './inputs'
import { TO_CUT_THEM } from '../cutoutCalls'
import { kindsOf, listsIn, SAID_PLACES, type LineKind } from './kinds'
import type { Measure } from './letters'
import { designOf, LAYOUTS, type Layout } from './layouts'
import { KNOWN_BY_ITS_ENDS, photoFor, propAt, samePicture, type DealRow } from './pictures'
import { FIRST_LOOK } from './looks'
import { placePoster, TOO_LONG, WHY, type KnownPicture, type Placing, type PosterInput } from './place'
import { inOtherLetters, resetIn } from './refaced'
import type { BigWords, PosterChoice, PosterLook, PosterPick, PosterPicture, PosterRole } from './types'
import { wordsOf } from './words'

/**
 * What each line gets by itself: its big words, its picture and its design.
 *
 * A PICK STAYS. It is made when a line has none, and neither a line put in
 * above it, nor one taken away, nor one more photo changes it: a person moves
 * things by hand on a poster, and it may not turn into another one under them.
 * So what is chosen here goes round the rows it finds, and never over them.
 */
export interface PosterSetting {
  look: PosterLook
  canvas: { width: number; height: number }
  measure: Measure
  /** The lines are what somebody said (`PosterInput.spoken`). */
  spoken?: boolean
  /** What is known of a picture; null while it is still being cut out, 'gone' when the project has it no more. */
  known(picture: PosterPicture): KnownPicture | null | 'gone'
  /** Of one that is gone: its video is there, and could not be read just now (`full`: for want of room on the disk). Null: it is not there. */
  unread?(picture: PosterPicture): 'failed' | 'full' | null
  /** The project's photos that are dealt by themselves, in their order (`photosToDeal`). */
  photos: readonly string[]
}

/**
 * `waits`: its picture is not known yet. `again`: it could not be read, and a
 * Build asks once more. `lacks`: its design is for somebody who is cut out, and
 * what that takes was not here: nothing about the line itself is in the way.
 */
export type RowPoster = Placing | { ok: false; why: string; waits: true } | { ok: false; why: string; again: true } | { ok: false; why: string; lacks: true }

/** Said of a row whose picture is not known yet. */
export const NOT_READY = 'Its picture is not ready yet'
export const GONE = 'Its picture is missing'
export const NOT_READ = { failed: 'This video could not be read', full: 'There is not enough room on the disk' } as const
export const NO_WORDS = 'There are no words in this line'
/** Said instead of `TOO_LONG` where there is nothing to divide. */
export const LONG_WORD = 'This word is too long for one poster'
export const NO_DESIGN = 'No design fits this line with this picture'

const owns = (pick: PosterPick, what: PosterChoice): boolean => !!pick.own?.includes(what)

/** Placings that are kept, those asked for last. A list of 30 lines asks for up to 700 of them at a letter, and each is some kilobytes. */
const MOST_KEPT = 2000
const kept = new WeakMap<Measure, Map<string, Placing>>()
const ids = new WeakMap<object, number>()
let lastId = 0
const idOf = (thing: object): number => {
  const id = ids.get(thing) ?? (lastId += 1)
  ids.set(thing, id)
  return id
}
/** `placePoster`, asked once of the same: every line of a list is looked at again at each letter that is typed in one of them, and 30 long ones took 20 ms a letter. */
function placed(of: PosterInput): Placing {
  const { line, big, bigByHand, spoken, design, pictures, look, canvas, measure } = of
  const all = kept.get(measure) ?? new Map<string, Placing>()
  kept.set(measure, all)
  const key = `${design}|${big.from}+${big.count}${bigByHand ? '!' : ''}${spoken ? ',' : ''}|${pictures.map(idOf).join()}|${canvas.width}x${canvas.height}|${look.paper}${look.accent}${look.ink}${look.light}|${look.dot}${look.letters}|${line}`
  const had = all.get(key)
  const got = had ?? placePoster(of)
  // Last in the map is asked for last.
  if (had) all.delete(key)
  else if (all.size >= MOST_KEPT) all.delete(all.keys().next().value!)
  all.set(key, got)
  return got
}

/** Which designs fit does not hang on the colours, so while one is dragged nothing is looked for anew. */
const inAnyColour = (setting: PosterSetting): PosterSetting => {
  const { paper, accent, ink, light } = FIRST_LOOK
  return { ...setting, look: { ...setting.look, paper, accent, ink, light } }
}

/** One line set in one design. This is what its row shows and what Build lays. */
export function placeRow(line: string, pick: PosterPick, setting: PosterSetting, design = pick.design): RowPoster {
  const big = bigOf(line, pick)
  if (!big) return { ok: false, why: NO_WORDS }
  const held = (pictures: readonly PosterPicture[]): RowPoster | null => {
    const all = pictures.map(setting.known)
    const unread = all.includes('gone') ? setting.unread?.(pictures[all.indexOf('gone')]) : null
    if (unread) return { ok: false, why: NOT_READ[unread], again: true }
    return all.includes('gone') ? { ok: false, why: GONE } : all.includes(null) ? { ok: false, why: NOT_READY, waits: true } : null
  }
  if (!design) {
    const problem = held(pick.pictures ?? [])
    if (problem) return problem
    return { ok: false, why: pick.pictures?.length && fitsAnywhere(line, { ...pick, pictures: [] }, setting) ? NO_DESIGN : wordsOf(line).length === 1 ? LONG_WORD : TOO_LONG }
  }
  const layout = designOf(design)?.layout
  // A design that shows no picture does not wait for one.
  const shown = layout && layout.pictures > 0 ? (pick.pictures ?? []).slice(0, layout.pictures) : []
  const problem = held(shown)
  if (problem) return problem
  const { look, canvas, measure, spoken } = setting
  const known = shown.map((p) => setting.known(p) as KnownPicture)
  const place = (as: PosterLook): Placing => placed({ line, big, bigByHand: owns(pick, 'big'), spoken, design, pictures: known, look: as, canvas, measure })
  const got = place(look)
  const lacks = !got.ok && got.why === WHY.whole ? known.find((one) => one.lacks)?.lacks : undefined
  if (lacks) return { ok: false, why: TO_CUT_THEM[lacks], lacks: true }
  if (got.ok || design !== pick.design || !standsAsBuilt(line, pick, canvas)) return got
  // It stands on the timeline in this design, which holds its words in the other letters only: they were changed there (dress.ts).
  const other = inOtherLetters(look)
  const there = place(other)
  return there.ok ? { ok: true, poster: { ...there.poster, parts: resetIn(there.poster.parts, other, look, measure, canvas.height) } } : got
}

export interface Offer {
  design: string
  layout: string
  name: string
  ground: PosterRole
  ok: boolean
  /** Why it is not offered, in the words its card says. */
  why?: string
}

/** Every design, and for this line with its pictures whether it fits, or why it does not. */
export function offersFor(line: string, pick: PosterPick, of: PosterSetting): Offer[] {
  const setting = inAnyColour(of)
  return LAYOUTS.flatMap((layout) => {
    // Every colouring stands on the same boxes: what does not fit in one fits in none.
    const got = placeRow(line, pick, setting, `${layout.id}.0`)
    return layout.colours.map((colours, i) => {
      const design = `${layout.id}.${i}`
      const ok = got.ok || (design === pick.design && placeRow(line, pick, setting).ok)
      return { design, layout: layout.id, name: layout.name, ground: colours.ground, ok, ...(got.ok || ok ? {} : { why: got.why }) }
    })
  })
}

/** Whether a line fits in any design at all, with no picture or with the ones it has. A row that does not says `TOO_LONG` and offers Divide it. */
export const fitsAnywhere = (line: string, pick: PosterPick, setting: PosterSetting): boolean =>
  offersFor(line, pick, setting).some((o) => o.ok)

/** Whether some design can show this photo at this shape, with the shortest line there is. Eight people in a row fit in none, and as the first photo dropped they kept every other from being dealt. Asked once of each: a list is filled at every letter typed. */
const showable = new WeakMap<object, Map<number, boolean>>()
function canShow(asset: string, setting: PosterSetting): boolean {
  const known = setting.known({ asset })
  if (known === null || known === 'gone') return true
  const shape = shapeOf(setting.canvas)
  const kept = showable.get(known.facts) ?? new Map<number, boolean>()
  showable.set(known.facts, kept)
  const answer = kept.get(shape) ?? showing(offersFor('Stop', { id: '', pictures: [{ asset }] }, setting), [{ asset }]).some((o) => o.ok)
  kept.set(shape, answer)
  return answer
}

/** The photos that are dealt and that no design can show at this shape of video: they are passed over, and that is said (`notShownNote`). */
export const notShown = (setting: PosterSetting): readonly string[] => setting.photos.filter((asset) => !canShow(asset, setting))

/** The sentence for them, by their names. */
export const notShownNote = (names: readonly string[]): string | null =>
  names.length === 0 ? null : names.length === 1 ? `${names[0]} fits no design in this shape of video, so it is not used.` : `${names.length} photos fit no design in this shape of video, so they are not used.`

/** Names as many as a line holds. */
function named(names: readonly string[]): string {
  if (names.length < 2) return names.join('')
  const [some, last] = names.length > 3 ? [names.slice(0, 2), `${names.length - 2} more`] : [names.slice(0, -1), names[names.length - 1]]
  return `${some.join(', ')} and ${last}`
}
/** Said after Match photos of those that no line got, by their names: how many they are stands above it. */
export const onNoPosterNote = (names: readonly string[]): string | null => (names.length === 0 ? null : `${named(names)} ${names.length === 1 ? 'is' : 'are'} on no poster.`)
/** And of those the AI model could not look at: they are where they were. */
export const notSeenNote = (names: readonly string[]): string | null => (names.length === 0 ? null : `The AI could not look at ${named(names)}.`)

/* ------------------------------------------------------------- a row's design */

interface Row {
  line: string
  pick: PosterPick
  big: BigWords | null
  kinds: LineKind[]
  /** The designs of its own that show no picture: a question's, a number's, an offer's. */
  strong: Offer[]
}

const meets = (a: readonly LineKind[] | undefined, b: readonly LineKind[]): boolean => !!a?.some((kind) => b.includes(kind))
/** A layout for just this kind of line that shows no picture. */
const forItsWords = (layout: Layout, kinds: readonly LineKind[]): boolean => layout.pictures === 0 && (meets(layout.kinds, kinds) || meets(layout.suits, kinds))
const layoutOf = (design: string | undefined): Layout | undefined => (design ? designOf(design)?.layout : undefined)
const groundOf = (design: string | undefined): PosterRole | undefined => (design ? designOf(design)?.colours.ground : undefined)

/** Whether 3dit may take this layout for a line by itself. */
function byItself(layout: Layout, row: Row, rows: readonly Row[]): boolean {
  if (layout.suits && !meets(layout.suits, row.kinds)) return false
  return !(layout.loud && rows.some((other) => other !== row && layoutOf(other.pick.design)?.loud))
}

/**
 * The design whose turn it is. Never the ground of the poster before it or
 * after it, and never the same design twice running: two that follow one
 * another would look like one that jumped. Of what is left the one that was
 * used least, the longest ago; so every design that fits has its turn, and a
 * list is not three designs going round. `cutOut`: its photo is one that
 * could be cut out. `strict`: none, rather than one that breaks those two
 * rules. `like`: a family of lines keeps one
 * design and changes only its ground.
 */
function turnOf(rows: readonly Row[], at: number, offers: readonly Offer[], cutOut: boolean, strict: boolean, like?: string): string | undefined {
  const row = rows[at]
  const fits = offers.filter((o) => o.ok && (like ? o.layout === like : byItself(LAYOUTS.find((l) => l.id === o.layout)!, row, rows)))
  const beside = [rows[at - 1], rows[at + 1]].map((r) => r?.pick.design)
  const grounds = beside.map(groundOf)
  const layouts = beside.map((d) => layoutOf(d)?.id)
  const otherGround = fits.filter((o) => !grounds.includes(o.ground))
  const otherLayout = otherGround.filter((o) => !layouts.includes(o.layout))
  const from = (strict ? [otherLayout] : [otherLayout, otherGround, fits.filter((o) => o.ground !== grounds[0]), fits]).find((list) => list.length > 0)
  if (!from) return undefined
  const uses = (test: (design: string) => boolean): number => rows.filter((r) => r !== row && r.pick.design && test(r.pick.design)).length
  const since = (layout: string): number => {
    for (let i = at - 1; i >= 0; i--) if (layoutOf(rows[i].pick.design)?.id === layout) return at - i
    return rows.length
  }
  // A photo that could be cut out is seen that way first; printed whole it still has its turn.
  const whole = (o: Offer): number => (cutOut && LAYOUTS.find((l) => l.id === o.layout)!.tall.picture?.card !== undefined ? 1 : 0)
  const order = (o: Offer): number[] => [
    uses((d) => layoutOf(d)?.id === o.layout), whole(o), -since(o.layout),
    LAYOUTS.findIndex((l) => l.id === o.layout), uses((d) => d === o.design), uses((d) => groundOf(d) === o.ground)
  ]
  return from.map((o) => ({ o, by: order(o) })).reduce((a, b) => ((a.by.map((v, k) => v - b.by[k]).find((d) => d !== 0) ?? -1) > 0 ? b : a)).o.design
}

/** The designs that show the pictures a row has: its pictures are its own, and one that hid them would look like a fault. */
const showing = (offers: readonly Offer[], pictures: readonly PosterPicture[]): Offer[] => {
  const blind = pictures.some((p) => 'prop' in p && !KNOWN_BY_ITS_ENDS.has(p.prop))
  const shows = (o: Offer): number => {
    const layout = LAYOUTS.find((l) => l.id === o.layout)!
    return layout.hidesMiddle && blind ? -1 : layout.pictures
  }
  if (pictures.length === 0) return offers.filter((o) => shows(o) === 0)
  const all = offers.filter((o) => o.ok && shows(o) === 3)
  return pictures.length > 1 && all.length > 0 ? all : offers.filter((o) => shows(o) === 1)
}

/* --------------------------------------------------------------- the whole list */

const dealt = (rows: readonly Row[]): DealRow[] =>
  rows.map(({ line, big, pick, strong }) => ({ line, big: big ?? { from: 0, count: 1 }, strong: strong.length > 0, ...(pick.pictures ? { pictures: pick.pictures } : {}) }))

/** What a row may be given, one after the other, until one of them has a design: a photo, its own design with no picture, a prop, and words alone. */
function* sources(rows: readonly Row[], at: number, setting: PosterSetting): Generator<{ pictures: PosterPicture[]; offers?: Offer[] }> {
  const row = rows[at]
  const others = rows.map((r, i) => (i === at ? { ...r, pick: { ...r.pick, pictures: undefined } } : r))
  const photo = photoFor(dealt(others), at, setting.photos.filter((asset) => canShow(asset, setting)))
  if (photo) yield { pictures: [photo] }
  const near = [rows[at - 1], rows[at + 1]].map((r) => layoutOf(r?.pick.design)?.id)
  const own = row.strong.filter((o) => !near.includes(o.layout))
  if (own.length > 0) yield { pictures: [], offers: own }
  const prop = propAt(dealt(others), at)
  if (prop) yield { pictures: [prop] }
  yield { pictures: [] }
}

const foundIn = (setting: PosterSetting, picture: PosterPicture): boolean => {
  const known = setting.known(picture)
  return known !== null && known !== 'gone' && known.facts.found
}

/** Whether a line's poster was laid with the pictures and the design it has now, whatever its words and its time. */
function standsWithThem({ built, design, pictures = [] }: PosterPick): boolean {
  const was = readInputs(built)?.pick
  return was?.design === design && was?.pictures?.length === pictures.length && pictures.every((p, i) => samePicture(p, was.pictures![i]))
}

/** One row's picture and design, or its pick as it was when there is nothing to choose. `like`: the design its list has. */
function fillRow(rows: readonly Row[], at: number, setting: PosterSetting, like: string | undefined): PosterPick {
  const { line, big } = rows[at]
  if (!big) return rows[at].pick
  const had = rows[at].pick
  // A picture 3dit suggested and the project has no more: the line gets another one.
  const left = !owns(had, 'pictures') && had.pictures?.some((p) => setting.known(p) === 'gone') ? without(had, 'pictures') : had
  const pick: PosterPick = left.big === big ? left : { ...left, big }
  const waits = (pictures: readonly PosterPicture[]): boolean => pictures.some((p) => setting.known(p) === null)

  if (pick.design && (pick.pictures || owns(pick, 'design'))) {
    if (pick.pictures) {
      const now = placeRow(line, pick, setting)
      // A poster that stands with somebody cut out stays so while nobody can be cut out: made whole it would lose its design for good.
      if (now.ok || 'waits' in now || owns(pick, 'design') || ('lacks' in now && standsWithThem(pick))) return pick
    } else if (layoutOf(pick.design)?.pictures === 0) return { ...pick, pictures: [] }
    else {
      // The person's own design, and a picture for it.
      const next = [...sources(rows, at, setting)].map(({ pictures }) => ({ ...pick, pictures }))
      return next.find((p) => placeRow(line, p, setting).ok) ?? next[0]
    }
  }

  const choose = (next: PosterPick, strict: boolean, only?: Offer[]): PosterPick | null => {
    const offers = only ?? showing(offersFor(line, next, setting), next.pictures!)
    const cutOut = next.pictures!.some((p) => foundIn(setting, p))
    const design = (like && turnOf(rows, at, offers, cutOut, false, like)) || turnOf(rows, at, offers, cutOut, strict)
    return design ? { ...next, design } : null
  }
  const bare = without(pick, 'design')
  // Its pictures stay while there is a design for them. The person's own stay in any case.
  if (pick.pictures) {
    if (waits(pick.pictures)) return bare
    const kept = choose({ ...bare, pictures: pick.pictures }, false)
    if (kept || owns(pick, 'pictures')) return kept ?? bare
  }
  // A photo that only fits the design of the poster beside it leaves this line to a prop, and waits for the next one.
  for (const strict of [true, false]) {
    for (const { pictures, offers } of sources(rows, at, setting)) {
      const next = { ...bare, pictures }
      if (waits(pictures)) return next
      const got = choose(next, strict, offers)
      if (got) return got
    }
  }
  return { ...bare, pictures: [] }
}

/** A pick with a choice taken off: the same object when it had none. */
export function without(pick: PosterPick, ...what: PosterChoice[]): PosterPick {
  if (what.every((key) => pick[key] === undefined)) return pick
  const next = { ...pick }
  for (const key of what) delete next[key]
  return next
}

/** Lines said as a list, First, Second, Third, that have nothing yet: one design for all of them that each can take, with a picture each or with none. */
function fillFamily(rows: readonly Row[], members: readonly number[], setting: PosterSetting): Map<number, PosterPick> | null {
  const unused = setting.photos.filter((asset) => canShow(asset, setting) && !rows.some((r) => r.pick.pictures?.some((p) => 'asset' in p && p.asset === asset)))
  const props = members.map((at) => rows[at].pick.pictures?.[0] ?? propAt(dealt(rows), at))
  const sets: (PosterPicture | null)[][] = [
    ...(unused.length >= members.length ? [members.map((_, i) => ({ asset: unused[i] }))] : []),
    ...(props.every((p, i) => p && props.findIndex((q) => q && 'prop' in q && 'prop' in p && q.prop === p.prop) === i) ? [props] : []),
    members.map(() => null)
  ]
  for (const set of sets) {
    const picks = members.map((at, i): PosterPick => ({ ...rows[at].pick, big: rows[at].big!, pictures: set[i] ? [set[i]!] : [] }))
    if (picks.some((p) => p.pictures!.some((q) => setting.known(q) === null))) return setting.spoken ? new Map(members.map((at, i) => [at, { ...rows[at].pick, pictures: picks[i].pictures }])) : null
    const offers = members.map((at, i) => showing(offersFor(rows[at].line, picks[i], setting), picks[i].pictures!))
    const all = offers[0].filter((o) => offers.every((list) => list.some((p) => p.ok && p.design === o.design)))
    const first = turnOf(rows, members[0], all, true, false)
    if (!first) continue
    const like = layoutOf(first)!.id
    const next = [...rows]
    const out = new Map<number, PosterPick>()
    members.forEach((at, i) => {
      const taken = [...out.values()].map((p) => groundOf(p.design))
      // Each a ground of its own, as long as there are enough of them.
      const fresh = offers[i].filter((o) => !taken.includes(o.ground))
      const pick = { ...picks[i], design: turnOf(next, at, fresh.some((o) => o.ok && o.layout === like) ? fresh : offers[i], true, false, like)! }
      next[at] = { ...next[at], pick }
      out.set(at, pick)
    })
    return out
  }
  return null
}

const empty = (pick: PosterPick): boolean => !pick.pictures && !pick.design && !pick.own?.length
/** One of a spoken list with the thing it was given, which is still to be read: its family is chosen once all of theirs are. */
const waitsForThing = (pick: PosterPick): boolean => !pick.design && !pick.own?.length && pick.pictures?.length === 1 && 'prop' in pick.pictures[0]

/** The most posters of one Build. */
export const MOST_POSTERS = 30
/** Lines past these are kept and get nothing yet: a pasted book has a thousand, at 2.5 ms each, and none of them can be built. */
const MOST_FILLED = 2 * MOST_POSTERS

/**
 * Every line's pick, with what was missing filled in and nothing else touched:
 * a pick that lacks nothing is the very same object, and so is the list when
 * no line lacked anything. What needs a picture that is not known yet
 * waits for the next time. `may`: the lines whose turn it is; the others are
 * gone round and left as they are.
 */
export function fillPicks(all: readonly string[], picks: readonly PosterPick[], of: PosterSetting, may: (at: number) => boolean = () => true): readonly PosterPick[] {
  const setting = inAnyColour(of)
  const lines = all.slice(0, MOST_FILLED)
  const rows: Row[] = lines.map((line, i) => {
    const pick = picks[i]
    const big = bigOf(line, pick)
    const kinds = kindsOf(line)
    const strong = big ? LAYOUTS.filter((l) => forItsWords(l, kinds)) : []
    const bare = { ...pick, ...(big ? { big } : {}) }
    return {
      line, pick, big, kinds,
      strong: strong.flatMap((l) => l.colours.map((c, k): Offer => ({ design: `${l.id}.${k}`, layout: l.id, name: l.name, ground: c.ground, ok: placeRow(line, bare, setting, `${l.id}.0`).ok }))).filter((o) => o.ok)
    }
  })
  const lists = listsIn(lines, setting.spoken ? SAID_PLACES : undefined)
  const put = (at: number, pick: PosterPick): void => {
    // A line that no design holds is looked at each time and gets the same nothing: that is no change.
    if (pick !== rows[at].pick && JSON.stringify(pick) !== JSON.stringify(rows[at].pick)) rows[at] = { ...rows[at], pick }
  }
  const isOpen = ({ pick }: Row): boolean => empty(pick) || (setting.spoken === true && waitsForThing(pick))
  const waiting = new Set<number>()
  for (let at = 0; at < rows.length; at++) {
    if (!may(at)) continue
    const members = lists[at] < 0 ? [] : lists.flatMap((f, i) => (f === lists[at] ? [i] : []))
    // Of somebody who talks one of them has its picture already, and the others are a family without it.
    const open = setting.spoken ? members.filter((i) => may(i) && isOpen(rows[i])) : members
    if (open[0] === at && open.every((i) => isOpen(rows[i]) && rows[i].big)) {
      const family = fillFamily(rows, open, setting)
      if (family) for (const [i, pick] of family) {
        put(i, pick)
        if (!pick.design) waiting.add(i)
      }
    }
    if (waiting.has(at)) continue
    const like = members.map((i) => (i === at ? undefined : layoutOf(rows[i].pick.design)?.id)).find(Boolean)
    put(at, fillRow(rows, at, setting, like))
  }
  return rows.every((row, i) => row.pick === picks[i]) ? picks : picks.map((pick, i) => rows[i]?.pick ?? pick)
}

/**
 * The photos that were just added, for the rows that have none: only a row
 * that never was a poster and whose picture nobody chose. A list is mostly
 * typed first and its photos dropped after, and then every row has a prop.
 */
export function dealNewPhotos(lines: readonly string[], picks: readonly PosterPick[], added: readonly string[], setting: PosterSetting): readonly PosterPick[] {
  const left = added.filter((asset) => canShow(asset, setting) && !picks.some((p) => p.pictures?.some((q) => 'asset' in q && q.asset === asset)))
  const open = lines.flatMap((line, i) => {
    const pick = picks[i]
    const taken = !!pick.built || owns(pick, 'pictures') || owns(pick, 'design') || pick.pictures?.some((p) => 'asset' in p)
    return taken ? [] : [{ i, strong: kindsOf(line).length > 0 }]
  })
  // A question or an offer has a design of its own, so the photos go to the other rows first.
  const get = [...open.filter((o) => !o.strong), ...open.filter((o) => o.strong)].slice(0, left.length).sort((a, b) => a.i - b.i)
  if (get.length === 0) return picks
  const next = [...picks]
  get.forEach(({ i }, k) => (next[i] = { ...without(picks[i], 'design'), pictures: [{ asset: left[k] }] }))
  return fillPicks(lines, next, setting)
}

/* ------------------------------------------------------------- Match photos */

/**
 * Whether the AI model may choose this line's photo. Not where the person has,
 * or chose a design that shows none; nor where it shows a photo the model did
 * not see (`unseen`): that is none it refused. A line with a design made for
 * its words, a number's or an offer's, lets the photos go to the others
 * (`fillPicks`): it is asked about 'last', with those that nobody took.
 */
function openToMatch(line: string, pick: PosterPick, unseen: ReadonlySet<string>): 'yes' | 'last' | 'no' {
  const layout = layoutOf(pick.design)
  if (owns(pick, 'pictures') || (owns(pick, 'design') && layout?.pictures !== 1)) return 'no'
  if (shownOf(pick).some((p) => 'asset' in p && unseen.has(p.asset))) return 'no'
  return layout && forItsWords(layout, kindsOf(line)) ? 'last' : 'yes'
}
/** The pictures its design shows; of a line that has none yet, all it has. */
const shownOf = ({ pictures = [], design }: PosterPick): readonly PosterPicture[] => pictures.slice(0, layoutOf(design)?.pictures ?? 3)
/** The photo of a line, or null for a prop or nothing. */
export const photoOn = ({ pictures = [] }: PosterPick): string | null => pictures.flatMap((p) => ('asset' in p ? [p.asset] : []))[0] ?? null
const NONE: ReadonlySet<string> = new Set()

/** The lines a Build makes, as Match photos asks about them (ask.ts). */
export const matchLines = (lines: readonly string[], picks: readonly PosterPick[], unseen = NONE): MatchLine[] =>
  lines.slice(0, MOST_POSTERS).map((line, i) => {
    const open = openToMatch(line, picks[i], unseen)
    return { line, pictures: shownOf(picks[i]), stays: open !== 'yes', ...(open === 'last' ? { last: true } : {}) }
  })

/**
 * The photos the AI model chose, on the lines they were chosen for. `found` is
 * by the line's id, with the words it had when it was asked about: a line that
 * says something else by now, or whose picture the person has chosen
 * meanwhile, is left alone, and so is one that shows that photo already, or by
 * now one that was dropped after the model had looked (`unseen`). For a line
 * that none of the photos suits it is as if there were none.
 */
export function takeMatched(lines: readonly string[], picks: readonly PosterPick[], found: ReadonlyMap<string, Matched & { line: string }>, setting: PosterSetting, unseen = NONE): readonly PosterPick[] {
  const next = picks.map((pick, i) => {
    const got = found.get(pick.id)
    if (!got || got.line !== lines[i] || (got.photo !== null && !setting.photos.includes(got.photo))) return pick
    const open = openToMatch(lines[i], pick, unseen)
    if (open === 'no' || (open === 'last' && got.photo === null)) return pick
    if (photoOn(pick) === got.photo) return pick
    const bare = owns(pick, 'design') ? pick : without(pick, 'design')
    return got.photo === null ? without(bare, 'pictures') : { ...bare, pictures: [{ asset: got.photo }] }
  })
  if (next.every((pick, i) => pick === picks[i])) return picks
  const filled = fillPicks(lines, next, { ...setting, photos: [] })
  // A design of the person's own that cannot show what came keeps what it had.
  return filled.map((pick, i) => {
    if (pick === picks[i] || !owns(pick, 'design')) return pick
    const got = placeRow(lines[i], pick, setting)
    return got.ok || 'waits' in got ? pick : picks[i]
  })
}
