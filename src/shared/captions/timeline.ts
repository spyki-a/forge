import type { Clip, Project, Track } from '../timeline'
import { framesToSeconds, isSilentPiece, spokenOnTrack } from '../timeline'
import type { CaptionStyle } from './style'
import { buildAss, toAssTime, type AssOptions } from './ass'
import { captionFrameAt, captionPlayedWindowMs, captionRetimed, libassLineFrame, type ThirdLookup } from './placement'
import { captionLookStyles } from './looks'
import { talkCards, type CaptionsTold, type FontMeasure } from './cards'
import { captionClips } from './quiet'
import type { Segment, Word } from '../transcript'

/**
 * Build one ASS file covering the whole timeline.
 *
 * Captions are burned onto the concatenated picture, so every cue has to be in
 * TIMELINE time. A transcript is in SOURCE time, so each clip contributes its
 * words shifted by (inPoint - start) and clipped to the span it actually shows.
 * Trim a clip and its captions move with it — which is the behaviour that breaks
 * first if this mapping is done anywhere else.
 */
/**
 * The track captions are built from.
 *
 * The bottom visible video track — the picture, rather than whatever is stacked
 * over it. This exists so the preview and the export cannot disagree about it,
 * and they did: the preview took the TOPMOST layer at the playhead, so putting a
 * text card on a track above made the captions vanish from the screen while they
 * still burned into the exported file. A caption that is missing only where you
 * can see it is the worst version of that bug.
 *
 * Known limit, unchanged by this: a transcript belonging to a clip on an upper
 * track is still never read.
 */
export function captionTrack(project: Project): Track | null {
  const visible = project.tracks.filter((t) => t.kind === 'video' && !t.hidden)
  if (visible.length === 0) return null

  /*
   * The lowest visible track that actually has something transcribed on it.
   *
   * It used to be simply the lowest, full stop — so a clip that had been
   * transcribed and then moved up a track, which is now the ordinary result of
   * stacking overlays, silently produced no captions at all. Preferring a track
   * with transcripts fixes that without letting two tracks caption at once,
   * which would be two people talking over each other.
   */
  const transcribed = visible.find((track) =>
    project.clips.some((c) => c.trackId === track.id && project.transcripts[c.assetId] && !isSilentPiece(c))
  )
  return transcribed ?? visible[0]
}

/**
 * Where each clip's captions end on the timeline, for the clips of one track
 * in `clipsOnTrack`'s order: the clip's own end, or where the next clip on the
 * track begins when that is sooner.
 *
 * THE RULE (the clip maker's lane 4, piece 2): IN AN OVERLAP ON THE CAPTION
 * TRACK THE INCOMING CLIP OWNS THE CAPTIONS. An overlap is a transition (the
 * dissolve Clip it anchors, one made by hand, the Director's), and before
 * this every route cued both clips' lines over it: two lines at once from
 * libass, the outgoing clip's line in the canvas bake wherever the incoming
 * one had none yet, and — when the overlap was anchored, the outgoing clip
 * lengthened past its out point — words nobody picked. Every route asks this
 * (`buildTimelineCaptions`, graphics/fromTimeline.ts `buildCaptionLayers`,
 * `captionSourceClip` for the preview, reframe/freeSpace.ts `captionThirds`
 * for Smart placement), so they cannot disagree. With no overlap every end is
 * the clip's own and every route's output is what it was.
 */
export function captionEnds(onTrack: readonly Clip[]): number[] {
  return onTrack.map((clip, i) => {
    const end = clip.start + clip.duration
    const next = onTrack[i + 1]
    return next && next.start < end ? Math.max(clip.start, next.start) : end
  })
}

/**
 * The clip as far as its captions go (`captionEnds`): the same object when
 * nothing cuts it, so a route given it builds exactly what it built before.
 */
export function captionedPart(clip: Clip, end: number): Clip {
  return end < clip.start + clip.duration ? { ...clip, duration: end - clip.start } : clip
}

/** The clip captions come from at one frame, matching what the export builds: in an overlap, the incoming one (`captionEnds`). */
export function captionSourceClip(project: Project, frame: number): Clip | null {
  const track = captionTrack(project)
  if (!track) return null
  const onTrack = spokenOnTrack(project, track.id)
  const ends = captionEnds(onTrack)
  return onTrack.find((c, i) => frame >= c.start && frame < ends[i]) ?? null
}

/**
 * What every caption route draws from: the project itself, or, of a talk My
 * video has heard, one in which each card is a sentence and one row
 * (cards.ts). Asked by the window, the drawn export and the burned-in one with
 * the same widths, so a card is the same in all three. The same answer while
 * nothing changed: the window asks at every frame it plays.
 */
export function captionsTold(project: Project, style: CaptionStyle, measure?: FontMeasure): CaptionsTold {
  if (!project.talk) return { project, oneRow: false }
  const by = [project.tracks, project.transcripts, project.talk, project.settings, project.captions?.looks, measure, JSON.stringify(style)]
  const known = told.get(project.clips)
  if (known && by.every((one, i) => one === known.by[i])) return known.told ?? { project, oneRow: false }
  const track = captionTrack(project)
  const onTrack = track ? captionClips(project, track.id) : []
  const cards = track && talkCards(project, track, onTrack, captionEnds, style, measure)
  const own = cards ? { project: cards, oneRow: true } : null
  told.set(project.clips, { by, told: own })
  return own ?? { project, oneRow: false }
}
const told = new WeakMap<Project['clips'], { by: readonly unknown[]; told: CaptionsTold | null }>()

/** What the preview captions at one frame, as both exports do: the clip there without the stretches a poster or a label has the words of (quiet.ts), and where its captions end. */
export function captionedAt(project: Project, frame: number): { clip: Clip; end: number } | null {
  const track = captionTrack(project)
  if (!track) return null
  const onTrack = captionClips(project, track.id)
  const ends = captionEnds(onTrack)
  const i = onTrack.findIndex((c, n) => frame >= c.start && frame < ends[n])
  return i < 0 ? null : { clip: onTrack[i], end: ends[i] }
}

/** Where `clip`'s captions end (`captionEnds`): where the next clip on the caption track takes them over, else its own end. */
export function captionEndOf(project: Project, clip: Clip): number {
  const own = clip.start + clip.duration
  const track = captionTrack(project)
  if (!track) return own
  const onTrack = spokenOnTrack(project, track.id)
  const i = onTrack.findIndex((c) => c.id === clip.id)
  return i < 0 ? own : captionEnds(onTrack)[i]
}

/**
 * `placement` is Smart placement's lookup (captions/smart.ts
 * `smartPlacement`, which the export's caller passes): each line is asked at
 * the project frame libass first draws its cue on — `libassLineFrame`, the
 * cue's own shift and centiseconds, rounded up to a frame as the `ass` filter
 * draws it (measured) — and buildAss writes the third onto its events.
 * Absent or null, every line is where the style puts it.
 *
 * `fontScale` is each face's libass size factor (captions/ass.ts, main's
 * `prepareCaptions` reads it from the font files, Round 5, item 3); absent,
 * every Fontsize is what it always was. `fontMeasure` is each face's advance
 * widths from the same file (buildAss decides a line's rows with it as the
 * canvas does); absent, libass wraps every line itself, as it always did.
 * By it a talk's words are divided into cards too (`captionsTold`).
 *
 * The project's caption looks (captions/looks.ts `captionLookStyles`, the
 * one reader of `captions.looks`) go to buildAss for every clip: each file's
 * lines are numbered over its whole transcript there, so every clip of one
 * file gives a line the same look, and every clip's header is the same.
 */
export function buildTimelineCaptions(
  given: Project,
  style: CaptionStyle,
  canvas: { width: number; height: number },
  placement?: ThirdLookup | null,
  fontScale?: AssOptions['fontScale'],
  fontMeasure?: AssOptions['fontMeasure']
): string | null {
  const { project, oneRow } = captionsTold(given, style, fontMeasure)
  const fps = project.settings.fps
  const videoTrack = captionTrack(project)
  if (!videoTrack) return null

  const blocks: string[] = []
  let header: string | null = null
  const looks = captionLookStyles(project.captions, style)

  const onTrack = captionClips(project, videoTrack.id)
  const ends = captionEnds(onTrack)
  for (const [i, whole] of onTrack.entries()) {
    // In an overlap the incoming clip owns the captions (`captionEnds`): this clip's end there.
    const clip = captionedPart(whole, ends[i])
    const cut = clip !== whole
    // Wholly under the next clip: none of its words are this clip's to show.
    if (cut && !(clip.duration > 0)) continue
    // A hold (a freeze) shows one frame of footage and plays no speech: no captions (Round 5, item 2), as in the preview.
    if (clip.hold) continue
    const transcript = project.transcripts[clip.assetId]

    if (transcript) {
      const inPointMs = framesToSeconds(clip.inPoint, fps) * 1000
      /*
       * Where the clip actually SITS, not where it would sit if nothing moved.
       *
       * This used to accumulate durations into a running cursor, which is the
       * same number as `clip.start` only while every clip is packed against its
       * neighbour from zero. Leave a gap, or drag one clip later, and every
       * caption after it drifts by the size of the gap — timed against a
       * timeline that no longer exists.
       */
      const offsetMs = inPointMs - framesToSeconds(clip.start, fps) * 1000
      /*
       * The source the clip plays (placement.ts `captionPlayedWindowMs`): at
       * normal speed [in-point, in-point + duration), the numbers it always
       * was; at another speed or on a ramp what it really plays, each cue
       * written at the time of the frame the preview lights its word on
       * (`captionFrameAt`, Round 5, item 2). buildAss holds every cue inside
       * the clip (item 11).
       */
      // Through the WHOLE clip, held to its caption end (a ramp's curve is the whole clip's): placement.ts `captionPart`.
      const rangeMs = captionPlayedWindowMs(whole, fps, ends[i])
      const retimed = captionRetimed(clip)

      const ass = buildAss(transcript.segments as Segment[], transcript.words as Word[], {
        width: canvas.width,
        height: canvas.height,
        style,
        ...(looks.length > 1 ? { looks } : {}),
        offsetMs,
        rangeMs,
        // A line cut by the next clip ends at the cut (a retimed clip's clock is held to its cut part already).
        ...(cut && !retimed ? { untilMs: rangeMs.endMs } : {}),
        ...(retimed ? { timeAt: (ms: number) => framesToSeconds(captionFrameAt(whole, ms, fps, ends[i]) ?? clip.start, fps) * 1000 } : {}),
        ...(placement ? { thirdAt: (ms: number) => placement(libassLineFrame(whole, fps, ms, ends[i])) } : {}),
        // Each face's own libass size (Round 5, item 3): main reads it from the font file; absent, every Fontsize as it was.
        ...(fontScale ? { fontScale } : {}),
        // Each face's advance widths (Round 5, the wrap): a line's rows decided once, as the canvas wraps it; absent, libass wraps.
        ...(fontMeasure ? { fontMeasure } : {}),
        ...(oneRow ? { oneRow } : {})
      })

      const lines = ass.split('\n')
      const eventsAt = lines.findIndex((l) => l.startsWith('Format: Layer'))
      if (header === null) header = lines.slice(0, eventsAt + 1).join('\n')
      blocks.push(...lines.slice(eventsAt + 1).filter((l) => l.startsWith('Dialogue:')))
    }
  }

  if (header === null || blocks.length === 0) return null
  return `${header}\n${blocks.join('\n')}\n`
}

/**
 * Escape a path for use inside an ffmpeg filter argument.
 *
 * This is a notorious footgun: the filter graph parser treats ':' as an argument
 * separator and '\' as an escape, so a Windows path like C:\a\b.ass is parsed as
 * three arguments unless both are escaped. Backslashes are normalised to forward
 * slashes first, which ffmpeg accepts on Windows and which removes one whole
 * layer of escaping.
 */
export function escapeFilterPath(path: string): string {
  /*
   * A path inside a filtergraph passes TWO parsers, and they want different
   * amounts of escaping. That is not a guess — every count below was measured
   * against the bundled binary by creating a real file at a path containing the
   * character and seeing which form actually loaded it:
   *
   *     ,  [  ]  ;    one backslash    graph-level separators
   *     :  =          TWO              option separators; the graph parser
   *                                    eats one backslash on the way past
   *     '             THREE            a quote at both levels, and the escape
   *                                    itself is consumed at each
   *     space         none             passes through untouched
   *
   * One backslash on a colon — which is what this used to emit, and what every
   * example on the internet shows — silently loses everything before it. On
   * Windows that is the drive letter, so `C:/Users/…/captions.ass` reached
   * ffmpeg as `/Users/…/captions.ass` and every export that touched a subtitle
   * file, a LUT or a look failed with "No such file or directory". It could not
   * happen on macOS, where no path starts with a drive letter, so the whole
   * class of bug was invisible here until CI ran the suite on Windows.
   *
   * Order matters only in that the backslashes these rules emit must not be
   * re-escaped by a later rule, and none of them match a backslash.
   */
  return path
    .replace(/\\/g, '/')
    .replace(/'/g, "\\\\\\'")
    .replace(/([:=])/g, '\\\\$1')
    .replace(/([,;[\]])/g, '\\$1')
}

/** Total timeline length as an ASS timestamp, for logs and diagnostics. */
export function timelineEndTimecode(project: Project): string {
  const fps = project.settings.fps
  const last = project.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0)
  return toAssTime(framesToSeconds(last, fps) * 1000)
}
