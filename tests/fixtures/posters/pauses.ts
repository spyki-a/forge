import { joined } from '@shared/edit/joined'
import { LEVELS_A_SECOND } from '@shared/levels'
import { early } from '@shared/posters/arrange'
import { sourceFrameAt } from '@shared/render/speed'
import { clipEnd, isPropSound, type Clip, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { filmed } from './talk'

/* A made-up talk with long pauses in it: what is really said when, and what a transcriber makes of it. */

/** "|" is a pause of this many seconds before the next word: "… last year. |1.2 Everything was …". */
export const WITH_PAUSES =
  '|1.8 I shot a wedding in Goa last year. |1.2 Everything was perfect. And then the card |0.9 was dead. Eleven hundred photos were gone. |1.6 I called the couple that night. So here is what I do now. |0.8 First, I shoot on two cards. |1.4 Second, I copy everything the same night. |0.5 Third, I never delete |1.1 the photos. It costs me $40 a month. |1.3 That is nothing beside a lost wedding. Buy a second card today. |1.0'

export interface Said {
  transcript: Transcript
  levels: Uint8Array
  /** From when to when each word sounds, in milliseconds. */
  voice: { text: string; from: number; to: number }[]
  seconds: number
}

/** The words with their real times, and the transcript that is wrong about every one round a pause: it lets the last word run on into it, or the next one begin in it, by turns. */
export function saidWithPauses(asset: string, script = WITH_PAUSES, doubted: readonly string[] = []): Said {
  const voice: Said['voice'] = []
  const words: Transcript['words'] = []
  let [t, pause, turn] = [0, 0, 0]
  for (const part of script.split(' ')) {
    if (part.startsWith('|')) {
      pause = Number(part.slice(1)) * 1000
      t = (voice[voice.length - 1]?.to ?? 0) + pause
      continue
    }
    const from = t
    t += 120 + 55 * part.length
    const [before, word] = [words[words.length - 1], { index: words.length, text: part, startMs: from, endMs: t, confidence: doubted.includes(part) ? 0.2 : 0.9 }]
    if (pause > 0) {
      if (before && turn++ % 2 === 0) before.endMs = from - 40
      else word.startMs = Math.max(before?.endMs ?? 0, from - Math.min(1300, pause * 0.7))
    }
    pause = 0
    voice.push({ text: part, from, to: t })
    words.push(word)
    t += /[.?!]$/.test(part) ? 250 : 20
  }
  const levels = new Uint8Array(Math.ceil((t / 1000) * LEVELS_A_SECOND)).fill(132)
  for (const { from, to } of voice) levels.fill(80, Math.floor(from / 10), Math.ceil(to / 10))
  return { transcript: { assetId: asset, language: 'en', model: 'base.en', durationMs: t, words, segments: segmentIntoSentences(words) }, levels, voice, seconds: t / 1000 }
}

/** Any text with such pauses between its sentences, and one in the middle of one now and then. */
export const pausedAt = (text: string, r: () => number): string =>
  text.split(' ').flatMap((word, i, all) => (i === 0 || (/[.?!]$/.test(all[i - 1]) ? r() < 0.6 : r() < 0.04) ? [`|${(0.4 + 1.8 * r()).toFixed(1)}`, word] : [word])).join(' ')

/** It as a video on the lowest track, whole, and its levels. */
export function filmedWithPauses({ fps = 30, script = WITH_PAUSES, more = {} as Partial<Clip> } = {}): { p: Project; said: Said; levels: Map<string, Uint8Array> } {
  const said = saidWithPauses('film', script)
  const p = filmed('', undefined, more, fps)
  const duration = Math.floor(said.seconds * fps)
  return { p: { ...p, transcripts: { film: said.transcript }, clips: p.clips.map((c) => ({ ...c, duration })) }, said, levels: new Map([['film', said.levels]]) }
}

/** The clips that play this file, and not a poster of it. */
export const plays = (p: Project, asset = 'film', trackId?: string): Clip[] => p.clips.filter((c) => c.assetId === asset && !c.poster && !c.hold && (!trackId || c.trackId === trackId)).sort((a, b) => a.start - b.start)

/** The words of which something is not heard any more, though it was before. */
export function wordsLost(before: Project, after: Project, said: Said, asset = 'film'): string[] {
  const { fps } = before.settings
  const heard = (p: Project): ReadonlySet<number> => new Set(plays(p, asset).flatMap((c) => Array.from({ length: c.duration }, (_, i) => sourceFrameAt(c, c.start + i))))
  const [was, is] = [heard(before), heard(after)]
  return said.voice.flatMap(({ text, from, to }) => {
    // At another speed not every frame of the file has one of the timeline.
    const frames = Array.from({ length: Math.ceil((to / 1000) * fps) - Math.floor((from / 1000) * fps) }, (_, i) => Math.floor((from / 1000) * fps) + i)
    return frames.some((f) => was.has(f) && ![f - 1, f, f + 1].some((near) => is.has(near))) ? [`${text} at ${(from / 1000).toFixed(1)}`] : []
  })
}

/**
 * Clips of one track that lie on each other and did not before. What comes in
 * over the one before it, and a prop's sound, may. So may the last frame of a
 * poster under the first of the next, which is all outside the picture then:
 * where a cut falls there it is a piece by itself, and exported it is right.
 */
export function laidOnEachOther(before: Project, after: Project): string[] {
  const slidesOver = (a: Clip, b: Clip): boolean => joined(a, b) || ([a, b].every((c) => c.poster) && b.transitionIn !== undefined && clipEnd(a) - b.start <= early(after.settings.fps))
  const pairs = (p: Project): string[] => p.tracks.flatMap((t) => {
    const own = p.clips.filter((c) => c.trackId === t.id && !isPropSound(c)).sort((a, b) => a.start - b.start)
    return own.flatMap((a, i) => own.slice(i + 1).filter((b) => b.start < clipEnd(a) && !slidesOver(a, b) && !slidesOver(b, a)).map((b) => `${a.id} and ${b.id} on ${t.name}`))
  })
  const [had, were] = [new Set(pairs(before)), new Set(before.clips.map((c) => c.id))]
  // A picture that was cut in pieces lies where it lay.
  const whole = (pair: string): string => pair.split(' ').map((id) => (were.has(id) ? id : id.replace(/-p?\d+$/, ''))).join(' ')
  return pairs(after).filter((one) => !had.has(whole(one)))
}
