import { clipEnd, splitClip, type Clip, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { clip, project } from './laid'

/* A talk nobody ever gave, for the tests of "My video". */
export const SAID =
  'I shot a wedding in Goa last year. Everything was perfect. And then the card was dead. Eleven hundred photos were gone. I called the couple that night. So here is what I do now. First, I shoot on two cards. Second, I copy everything the same night. Third, I never delete the photos. It costs me $40 a month. That is nothing beside a lost wedding. Buy a second card today.'

/** As a transcriber hands it over: each word with its place in the file, a breath after a sentence. `doubted`: the words it was not sure of. */
export function heard(asset: string, text = SAID, doubted: readonly string[] = []): Transcript {
  let t = 300
  const words = text.split(' ').map((word, index) => {
    const startMs = t
    t += 120 + 55 * word.length
    const endMs = t
    t += /[.?!]$/.test(word) ? 450 : /,$/.test(word) ? 180 : 20
    return { index, text: word, startMs, endMs, confidence: doubted.includes(word) ? 0.2 : 0.9 }
  })
  return { assetId: asset, language: 'en', model: 'base.en', durationMs: t, words, segments: segmentIntoSentences(words) }
}

/** The video of it on the lowest track, whole. */
export const filmed = (words = '', text = SAID, more: Partial<Clip> = {}, fps = 30): Project => {
  const p = project(words, { fps })
  const v1 = p.tracks.find((t) => t.kind === 'video')!.id
  return {
    ...p, assets: p.assets.map((a) => (a.id === 'film' ? { ...a, name: 'talk.mp4', fps, width: 1080, height: 1920, hasAudio: true } : a)),
    transcripts: { film: heard('film', text) }, clips: [clip('talk', v1, 0, Math.ceil((heard('film', text).durationMs / 1000 + 1) * fps), more)]
  }
}

/** Cut with S at each of these frames, and nothing taken out. */
export function cutAt(p: Project, frames: readonly number[]): Project {
  let { clips } = p
  for (const frame of frames) {
    clips = clips.flatMap((c) => {
      const halves = c.poster || c.start >= frame || clipEnd(c) <= frame ? null : splitClip(c, frame)
      return halves ? halves.map((half, i) => (i === 0 ? half : { ...half, id: `cut-${frame}` })) : [c]
    })
  }
  return { ...p, clips }
}

/** S, S and Ripple delete: these frames are out of the talk, and what is left closes up. The posters stay where they were: following is what is tested. */
export function takeOut(p: Project, from: number, to: number): Project {
  return { ...p, clips: cutAt(p, [from, to]).clips.flatMap((c) => (c.poster ? [c] : c.start >= from && clipEnd(c) <= to ? [] : [c.start >= to ? { ...c, start: c.start - (to - from) } : c])) }
}
