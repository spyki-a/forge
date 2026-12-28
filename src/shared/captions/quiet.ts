import { clipEnd, clipsOnTrack, splitClip, type Clip, type Frames, type Project } from '../timeline'
import type { Transcript, Word } from '../transcript'
import { captionFrameAt, captionPlayedWindowMs } from './placement'

/**
 * Captions rest while a poster or a label has the words: the same words are
 * never on the screen twice (R78). Asked of the clips as they stand and of
 * nothing that was written down at Build, so a poster that was moved, made
 * shorter or deleted by hand has its captions back by itself.
 */

/** From when to when each poster or label shows words. A hidden track shows none. */
export function wordsShown(project: Pick<Project, 'clips' | 'tracks'>): { from: Frames; to: Frames }[] {
  const seen = new Set(project.tracks.filter((t) => t.kind === 'video' && !t.hidden).map((t) => t.id))
  const lines = new Map<string, { from: Frames; to: Frames; text: boolean }>()
  for (const c of project.clips) {
    if (!c.poster || !seen.has(c.trackId)) continue
    const had = lines.get(c.poster.line)
    // A ground runs on under the next poster: where the words end, that line is over.
    const to = c.poster.part === 'ground' ? c.start : clipEnd(c)
    lines.set(c.poster.line, { from: Math.min(had?.from ?? c.start, c.start), to: Math.max(had?.to ?? to, to), text: (had?.text ?? false) || c.text !== undefined })
  }
  return [...lines.values()].filter((l) => l.text && l.to > l.from).map(({ from, to }) => ({ from, to })).sort((a, b) => a.from - b.from)
}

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
function partOf(clip: Clip, from: Frames, to: Frames): Clip | null {
  const right = from > clip.start ? splitClip(clip, from)?.[1] : clip
  return right ? (to < clipEnd(right) ? (splitClip(right, to)?.[0] ?? null) : right) : null
}

/** Between two posters captions are there for so long at the least: less is a word that flashes, and nobody has read it. */
const LEAST_SECONDS = 0.4

/**
 * The clips of the caption track as every caption route reads them: each with
 * the stretches cut out in which a poster has its words. Cut as S cuts, so a
 * speed and a ramp stay what they are, and in whole words: the half of one
 * that looks out beside a poster would flash there for three frames. The very
 * clips themselves while there is no poster, and the same answer for the same
 * clips: the preview asks at every frame it plays.
 */
export function captionClips(project: Project, trackId: string): readonly Clip[] {
  const by = [project.tracks, project.transcripts, project.settings.fps, trackId]
  const known = rested.get(project.clips)
  if (known && by.every((one, i) => one === known.by[i])) return known.clips
  const clips = restedClips(project, trackId)
  rested.set(project.clips, { by, clips })
  return clips
}
const rested = new WeakMap<readonly Clip[], { by: readonly unknown[]; clips: readonly Clip[] }>()

function restedClips(project: Project, trackId: string): Clip[] {
  const onTrack = clipsOnTrack(project, trackId)
  const shown = wordsShown(project)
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
