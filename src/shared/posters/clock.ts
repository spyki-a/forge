import { clipEnd, type Clip, type Frames, type Project } from '../timeline'
import { blocksOf, leadIn, postersBegin, sameCut, type Block } from './arrange'
import type { PosterRow, RowPlan } from './build'
import { wordsHeard, type HeardWord } from './heard'
import { bigOf } from './inputs'
import { heardFor, LACKS_SECONDS, overBefore, songAgain, standsBehind, timesAgain, type SongAgain, type SongRead } from './songAgain'
import { beatsInTurn, beatsUnder, onBeat, songSpan, type SongBeats } from './songTimes'
import { songsWhole } from './songWhole'
import { songsFor, timingOf, voicesOf } from './sounds'
import { MOST_SECONDS, type PosterSpan, type TimedLine } from './times'
import { voiceTimes } from './voiceTimes'
import { wordsOf } from './words'

/**
 * What sets the times of the posters: a recording of somebody saying the
 * lines, a song, or how long each line takes to read. And what of the posters
 * that stand is to get another time for it: not one that a hand has moved.
 */

/** What the times are worked out from. A song without a beat, or a recording in which not one line is heard, sets none, and the posters go by length. */
export type Clock = (
  | { by: 'length'; /** A song or a voice was to set them. */ soundStays?: true }
  /** `ends`: where the song is over. `longer`: its beats when it is played again after that, where the posters could be there longer; `until`: there is another sound on its track then, and it is not played again under posters that go on past that. */
  | { by: 'song'; beats: SongBeats; ends: Frames; longer?: SongBeats; until?: Frames }
  | { by: 'voice'; words: readonly HeardWord[]; takes: readonly { start: Frames; end: Frames }[] }
  /** "My video": each line stands where its own words are (talkTimes.ts), and `shown` are those whose poster has the talk's own person in it. */
  | { by: 'talk'; spans: readonly PosterSpan[]; shown: ReadonlySet<string> }
) & {
  /** How the song under them is played again when it is over before they are. 'unread': nobody has listened to it yet. */
  again?: SongAgain | 'unread'
}

/** The clock as it can be read now. */
export function clockOf(project: Project, read: SongRead = () => null): Clock {
  const { fps } = project.settings
  const timing = timingOf(project)
  const goes = songAgain(project, read)
  const again = goes ? { again: goes } : {}
  if (timing === 'song') {
    // As the person put it there: the beats past the end that the last Build gave it are the song's still.
    const pieces = songsFor(songsWhole(project))
    // Cut with S, or with a verse taken out: each piece has its beats where it stands.
    const beatsOf = (all: readonly Clip[]): SongBeats | null => beatsInTurn(all.flatMap((piece) => {
      const got = read(piece)
      return (got && beatsUnder(piece, got.of, fps, got.fromMs)) ?? []
    }))
    const beats = beatsOf(pieces)
    if (!beats) return { by: 'length', soundStays: true, ...again }
    const nth = goes && goes !== 'unread' ? pieces.findIndex((c) => c.id === goes.clip) : pieces.length - 1
    const last = pieces[nth]
    const ends = goes && goes !== 'unread' ? last.start + heardFor(goes) : clipEnd(last)
    if (!goes || goes === 'unread' || goes.once) return { by: 'song', beats, ends, ...again }
    // As long as the posters could be there at the most.
    const from = postersBegin(project)
    const most = from + (project.posters?.lines.length ?? 0) * (MOST_SECONDS + 2) * fps
    const longer = most <= ends || overBefore(ends, from, fps) ? null : beatsOf([...pieces.slice(0, nth), { ...last, duration: goes.leaves }, ...timesAgain(last, goes, most).map((time) => ({ ...last, ...time }))])
    const until = Math.min(...standsBehind(project, last, goes).map((c) => c.start))
    return { by: 'song', beats, ends, ...(longer ? { longer, ...(Number.isFinite(until) ? { until } : {}) } : {}), ...again }
  }
  if (timing === 'voice') {
    const takes = voicesOf(project)
    const words = wordsHeard(takes, project.transcripts, fps, project.talk?.pauses)
    if (words.length > 0) return { by: 'voice', words, takes: takes.map((c) => ({ start: c.start, end: clipEnd(c) })), ...again }
    return { by: 'length', soundStays: true, ...again }
  }
  return { by: 'length', ...again }
}

/* ------------------------------------------------------------------- who gets another time */

export interface OnClock {
  rows: RowPlan[]
  /** Where each poster that is made or gets another time stands. Absent: one after the other, by length. */
  spans?: (PosterSpan | null)[]
  /** By length, though a song or a voice was to set the times: that is not moved. */
  soundStays?: true
  /** Whether each line is in the recording, and which of those that are not is said somewhere else in it. */
  heard?: boolean[]
  elsewhere?: boolean[]
  /** How many of the last posters are there after the song has ended. */
  short?: number
  /** How long each poster is there, in seconds, as the song or the voice has it. */
  stays?: (number | null)[]
  /** From one beat of the song to the next, in seconds. */
  beat?: number
}

/** Two times are one: a frame, or what rounding to another frame rate makes of it. */
const near = (a: Frames, b: Frames, fps: number): boolean => Math.abs(a - b) <= Math.max(1.01, 0.035 * fps)

/** The rows' plan with the times of this clock. */
export function onClock(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], clock: Clock): OnClock {
  if (clock.by === 'song') {
    const own = onSong(project, rows, plan, clock)
    const longer = clock.longer && onSong(project, rows, plan, { ...clock, beats: clock.longer })
    // While the posters are over with the song, its own beats; those that stand on the longer one stay there.
    const stands = (one: ReturnType<typeof onSong>): boolean => one.rows.every((p) => p === 'keep' || p === 'away')
    const { over: _, to: __, ...got } = longer && longer.over && longer.to <= (clock.until ?? Infinity) && (own.over || (stands(longer) && !stands(own))) ? longer : own
    return got
  }
  if (clock.by === 'talk') return inTheirPlace(project, rows, plan, clock.spans)
  if (clock.by === 'voice') {
    const got = onVoice(project, rows, plan, clock)
    if (got) return got
  }
  // Those that a song or a voice had put somewhere go by their length again.
  return { rows: plan.map((p, i) => (p === 'keep' && rows[i].pick.at ? 'time' : p)), ...(clock.by === 'voice' ? { soundStays: true, heard: rows.map(() => false) } : clock.soundStays ? { soundStays: true } : {}) }
}

function timedLine({ line, pick, poster }: PosterRow, own: readonly Clip[]): TimedLine {
  const first = poster?.parts.filter((p) => p.when === 'first')
  const read = first ? { lead: first.flatMap((p) => (p.part === 'lead' && p.text ? [p.text.content] : [])).join(' '), alone: !first.some((p) => p.text || p.print) } : leadIn(own)
  const big = bigOf(line, pick)
  // The second of two halves comes whole, with its first word and not with the big one in it.
  const opens = read.lead ? wordsOf(read.lead).length : Infinity
  return { line, pick, big: big && opens < big.from ? { from: opens, count: big.from + big.count - opens } : big, ...read }
}

function onSong(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], { beats, ends }: Extract<Clock, { by: 'song' }>): OnClock & { over: boolean; to: Frames } {
  const { fps } = project.settings
  const old = blocksOf(project.clips, fps)
  const place = new Map(old.map((b, i) => [b.line, i]))
  const last = plan.reduce((at, p, i) => (p === 'away' ? at : i), -1)
  let at = postersBegin(project)
  let before = -1
  const spans: (PosterSpan | null)[] = []
  const stays: (number | null)[] = []
  const out = plan.map((p, i): RowPlan => {
    spans.push(null)
    stays.push(null)
    if (p === 'away') return p
    const nth = place.get(rows[i].pick.id)
    const had: Block | undefined = nth === undefined ? undefined : old[nth]
    // What a hand left open before it stays open.
    const gap = had && nth! > 0 && before === nth! - 1 ? had.from - old[nth! - 1].to : 0
    const from = at + (gap > 1 ? gap : 0)
    if (nth !== undefined) before = nth
    const line = timedLine(rows[i], project.clips.filter((c) => c.poster?.line === rows[i].pick.id))
    const span = (hand?: number): PosterSpan => songSpan(hand === undefined ? line : { ...line, pick: { seconds: hand } }, from, i === last, beats)
    const lay = (one: PosterSpan, as: RowPlan): RowPlan => {
      spans[i] = one
      stays[i] = one.duration / fps
      at = one.start + one.duration
      return as
    }
    const was = rows[i].pick.at
    if (p !== 'keep' || !had || was?.by !== 'song') return lay(span(), p === 'keep' ? 'time' : p)
    const stands = sameCut(from, had.from, fps)
    const long = had.to - had.from
    /** A hand gave it another end, and the song is the one it was given it on. */
    const byHand = !near(long, (was.to - was.from) * fps, fps)
    const sameSong = onBeat(beats, was.to * fps)
    if (stands && (onBeat(beats, had.to) || (byHand && sameSong))) {
      at = had.to
      stays[i] = long / fps
      return 'keep'
    }
    return lay(byHand ? (sameSong ? { start: from, duration: long, asked: span().duration } : span(long / fps)) : span(), 'time')
  })
  // Of a beat more than the song has nobody says that it ended too soon.
  const short = spans.filter((s, i) => {
    const block = s ? { to: s.start + s.duration } : out[i] === 'keep' ? old[place.get(rows[i].pick.id)!] : undefined
    return block !== undefined && block.to > ends + beats.steps[beats.steps.length - 1]
  }).length
  return { rows: out, spans, stays, beat: Math.max(beats.steps[0], beats.steps[beats.steps.length - 1]) / fps, ...(short > 0 ? { short } : {}), over: at > ends + LACKS_SECONDS * fps, to: at }
}

function onVoice(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], { words, takes }: Extract<Clock, { by: 'voice' }>): OnClock | null {
  const { fps } = project.settings
  const got = voiceTimes(rows.map((row) => timedLine(row, project.clips.filter((c) => c.poster?.line === row.pick.id))), words, takes, fps)
  if (!got) return null
  return { ...inTheirPlace(project, rows, plan, got.spans), heard: got.heard, elsewhere: got.elsewhere }
}

/** The rows' plan where a voice says the places: each poster that is not where its line is said gets another time, but one that a hand has moved. */
function inTheirPlace(project: Project, rows: readonly PosterRow[], plan: readonly RowPlan[], spans: readonly PosterSpan[]): OnClock {
  const { fps } = project.settings
  const old = new Map(blocksOf(project.clips, fps).map((b) => [b.line, b]))
  const out = plan.map((p, i): RowPlan => {
    const { at, id } = rows[i].pick
    if (p !== 'keep') return p
    const [from, to] = [spans[i].start, spans[i].start + spans[i].duration]
    const had = old.get(id)
    const there = (a: Frames, b: Frames): boolean => near(a, from, fps) && near(b, to, fps)
    // Where it was put is where it belongs: what was moved since, a hand has moved.
    return at?.by === 'voice' && (there(at.from * fps, at.to * fps) || (had !== undefined && there(had.from, had.to))) ? 'keep' : 'time'
  })
  return { rows: out, spans: out.map((p, i) => (p === 'time' || p === 'make' ? spans[i] : null)), stays: spans.map((s) => s.duration / fps) }
}
