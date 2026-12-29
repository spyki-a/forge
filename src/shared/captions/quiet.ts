import { clipEnd, splitClip, spokenOnTrack, type Clip, type Frames, type Project } from '../timeline'
import type { Said, TalkPick } from '../posters/types'
import type { Transcript, Word } from '../transcript'
import { captionFrameAt, captionPlayedWindowMs } from './placement'

/**
 * Captions rest while a poster or a label has the words: the same words are
 * never on the screen twice (R78). Asked of the clips as they stand, so a
 * poster that was moved, made shorter or deleted by hand has its captions back
 * by itself.
 */

/** From when to when a poster or a label shows words, and of which line. */
export interface Shown {
  line: string
  from: Frames
  to: Frames
}
/** From when to when each poster or label shows words. A hidden track shows none. */
export function wordsShown(project: Pick<Project, 'clips' | 'tracks'>): Shown[] {
  const seen = new Set(project.tracks.filter((t) => t.kind === 'video' && !t.hidden).map((t) => t.id))
  const lines = new Map<string, { from: Frames; to: Frames; text: boolean }>()
  for (const c of project.clips) {
    if (!c.poster || !seen.has(c.trackId)) continue
    const had = lines.get(c.poster.line)
    // A ground runs on under the next poster: where the words end, that line is over.
    const to = c.poster.part === 'ground' ? c.start : clipEnd(c)
    lines.set(c.poster.line, { from: Math.min(had?.from ?? c.start, c.start), to: Math.max(had?.to ?? to, to), text: (had?.text ?? false) || c.text !== undefined })
  }
  return [...lines].filter(([, l]) => l.text && l.to > l.from).map(([line, { from, to }]) => ({ line, from, to })).sort((a, b) => a.from - b.from)
}

/** So much of a word is still that word. */
export const HEARD_MS = 150
/** Whether this moment of a file, in milliseconds, is in a long pause that was cut out by the press for it: nobody spoke there, and a word that has its middle there is said beside it. At a cut by hand it is a word that was cut. */
export const inPause = (pauses: readonly Said[] | undefined, asset: string, ms: number): boolean => pauses?.some((p) => p.asset === asset && ms >= p.from && ms < p.to) ?? false

const inOrder = new WeakMap<Transcript, boolean>()
/** The words that may be heard between these two moments of a file: of a long recording in three hundred pieces each was held against every word, at every step of a drag (25 ms for 25 minutes). A transcript whose words are out of order is read whole. */
export function wordsBetween(transcript: Transcript, fromMs: number, toMs: number): readonly Word[] {
  const { words } = transcript
  if (!inOrder.has(transcript)) inOrder.set(transcript, words.every((w, i) => w.startMs <= w.endMs && (i === 0 || (words[i - 1].startMs <= w.startMs && words[i - 1].endMs <= w.endMs))))
  if (!inOrder.get(transcript)) return words
  const first = (is: (w: Word) => boolean): number => {
    let [a, b] = [0, words.length]
    while (a < b) {
      const mid = (a + b) >> 1
      if (is(words[mid])) b = mid
      else a = mid + 1
    }
    return a
  }
  return words.slice(first((w) => w.endMs >= fromMs), first((w) => w.startMs > toMs))
}

/** One stretch of a clip. Always cut out of the clip itself: cut out of what the last cut left, a clip at another speed was a part of a frame further off at each. */
export function partOf(clip: Clip, from: Frames, to: Frames): Clip | null {
  const right = from > clip.start ? splitClip(clip, from)?.[1] : clip
  return right ? (to < clipEnd(right) ? (splitClip(right, to)?.[0] ?? null) : right) : null
}

/** As far from where it was put a poster still stands there: what slides in begins a frame before its cut, and another frame rate rounds each end by itself. */
const STANDS_SECONDS = 2 / 30

/** From when to when a line of the talk is said, each time it is: a clip that was pasted again says it twice. */
function saidAt({ said }: TalkPick, project: Project, plays: readonly { clip: Clip; startMs: number; endMs: number }[]): { from: Frames; to: Frames }[] {
  const { transcripts, talk, settings: { fps } } = project
  const own = transcripts[said.asset]
  if (!own) return []
  const words = wordsBetween(own, said.from, said.to).filter(({ startMs, endMs }) => (startMs + endMs) / 2 >= said.from && (startMs + endMs) / 2 < said.to)
  const out: { from: Frames; to: Frames; piece: number; ms: number }[] = []
  plays.forEach(({ clip, startMs, endMs }, piece) => {
    if (clip.assetId !== said.asset || endMs <= said.from || startMs >= said.to) return
    for (const w of words) {
      const ms = (w.startMs + w.endMs) / 2
      const middle = captionFrameAt(clip, ms, fps)
      // One that the transcriber lets begin or end in a pause that was cut out (heard.ts) was a caption beside its poster.
      const part = inPause(talk?.pauses, said.asset, ms) && Math.min(w.endMs, endMs) - Math.max(w.startMs, startMs) >= HEARD_MS
      if (!part && (middle === null || middle <= clip.start || middle >= clipEnd(clip))) continue
      const [from, to, now] = [captionFrameAt(clip, w.startMs, fps)!, captionFrameAt(clip, w.endMs, fps)!, out[out.length - 1]]
      if (now && piece - now.piece <= 1 && w.startMs >= now.ms) Object.assign(now, { to, piece, ms: w.startMs })
      else out.push({ from, to, piece, ms: w.startMs })
    }
  })
  return out
}

/**
 * From when to when captions rest for them. A poster may leave before its line
 * is said to its end, and the rest of a line that had just been read whole came
 * after it as captions (R95). So the whole line rests, on each side where its
 * poster stands as it was put. Where a hand gave it another end the captions
 * are back there.
 */
export function wordsRest(project: Project, onTrack: readonly Clip[]): Shown[] {
  const shown = wordsShown(project)
  const { talk, settings: { fps } } = project
  if (!talk || shown.length === 0) return shown
  const picks = new Map(talk.lines.map((pick) => [pick.id, pick]))
  const plays = onTrack.filter((clip) => !clip.hold).map((clip) => ({ clip, ...captionPlayedWindowMs(clip, fps) }))
  const near = (frame: Frames, seconds: number): boolean => Math.abs(frame / fps - seconds) <= STANDS_SECONDS + 1e-6
  return shown.map((one) => {
    const pick = picks.get(one.line)
    if (!pick?.at) return one
    const said = saidAt(pick, project, plays).filter((s) => s.from < one.to && s.to > one.from)
    return {
      line: one.line,
      from: near(one.from, pick.at.from) ? Math.min(one.from, ...said.map((s) => s.from)) : one.from,
      to: near(one.to, pick.at.to) ? Math.max(one.to, ...said.map((s) => s.to)) : one.to
    }
  }).sort((a, b) => a.from - b.from)
}

/** Between two posters captions are there for so long at the least: less is a word that flashes, and nobody has read it. */
export const LEAST_SECONDS = 0.4

/**
 * The clips of the caption track as every caption route reads them: each with
 * the stretches cut out in which a poster has its words (`wordsRest`). Cut as S cuts, so a
 * speed and a ramp stay what they are, and in whole words: the half of one
 * that looks out beside a poster would flash there for three frames. The very
 * clips themselves while there is no poster, and the same answer for the same
 * clips: the preview asks at every frame it plays.
 */
export function captionClips(project: Project, trackId: string): readonly Clip[] {
  const by = [project.tracks, project.transcripts, project.talk, project.settings.fps, trackId]
  const known = rested.get(project.clips)
  if (known && by.every((one, i) => one === known.by[i])) return known.clips
  const clips = restedClips(project, trackId)
  rested.set(project.clips, { by, clips })
  return clips
}
const rested = new WeakMap<readonly Clip[], { by: readonly unknown[]; clips: readonly Clip[] }>()

function restedClips(project: Project, trackId: string): Clip[] {
  const onTrack = spokenOnTrack(project, trackId)
  const shown = wordsRest(project, onTrack)
  if (shown.length === 0) return onTrack
  const { fps } = project.settings
  /** Where captions stop for a poster, and where they are back. */
  const [stops, goesOn] = [new Set<Frames>(), new Set<Frames>()]
  const pieces = onTrack.flatMap((clip): Clip[] => {
    const mine = shown.filter((s) => s.from < clipEnd(clip) && s.to > clip.start)
    const transcript = clip.hold ? undefined : project.transcripts[clip.assetId]
    if (mine.length === 0 || !transcript) return [clip]
    const plays = captionPlayedWindowMs(clip, fps)
    const spans = mine.map((s) => ({ ...s }))
    for (const { startMs, endMs } of wordsBetween(transcript, plays.startMs, plays.endMs)) {
      const middle = captionFrameAt(clip, (startMs + endMs) / 2, fps)
      if (middle === null || middle <= clip.start || middle >= clipEnd(clip)) continue
      const span = spans.find((_, i) => middle >= mine[i].from && middle < mine[i].to)
      if (!span) continue
      // The last frame before it begins: a word that begins inside a frame is drawn from that one on in an export (ass.ts).
      span.from = Math.min(span.from, Math.max(clip.start, captionFrameAt(clip, startMs + 0.001, fps)! - 1))
      span.to = Math.max(span.to, captionFrameAt(clip, endMs, fps)!)
    }
    const out: Clip[] = []
    let from = clip.start
    for (const span of [...spans, { from: clipEnd(clip), to: clipEnd(clip) }]) {
      const piece = span.from > from ? partOf(clip, from, span.from) : null
      if (piece) out.push({ ...piece, id: clip.id })
      from = Math.max(from, span.to)
    }
    for (const span of spans) {
      stops.add(span.from)
      goesOn.add(span.to)
    }
    return out
  })
  return pieces.filter((piece, i) => {
    // A cut in the talk is no end of it: what goes on behind it is read on.
    let [from, to] = [i, i]
    while (from > 0 && !goesOn.has(pieces[from].start) && clipEnd(pieces[from - 1]) >= pieces[from].start) from--
    while (to < pieces.length - 1 && !stops.has(clipEnd(pieces[to])) && clipEnd(pieces[to]) >= pieces[to + 1].start) to++
    return !goesOn.has(pieces[from].start) || !stops.has(clipEnd(pieces[to])) || clipEnd(pieces[to]) - pieces[from].start >= LEAST_SECONDS * fps
  })
}
