import { expect } from 'vitest'
import { NOTHING_CHANGED, readyRows, type MadeRow } from '@shared/posters/build'
import { wordsHeard } from '@shared/posters/heard'
import { layPosters } from '@shared/posters/lay'
import type { PosterSetting } from '@shared/posters/pick'
import { fromTalkView, hearLines, keptPicks, secondsShown, talkClips, talkClock, talkEnds, talkUnder, talkView, withGets } from '@shared/posters/talk'
import { fillTalk, personIn, spansOf, type TalkEyes } from '@shared/posters/talkFill'
import type { TalkList } from '@shared/posters/types'
import { sourceMsAt } from '@shared/reframe/frameMap'
import type { UnitRect } from '@shared/reframe/types'
import { clipEnd, isPropSound, splitClip, type Clip, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { known, LOOK, settingOf, type PictureName } from './index'
import { clip, filesFor, newId, photo, project } from './laid'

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
      const halves = c.poster || isPropSound(c) || c.start >= frame || clipEnd(c) <= frame ? null : splitClip(c, frame)
      return halves ? halves.map((half, i) => (i === 0 ? half : { ...half, id: `cut-${frame}` })) : [c]
    })
  }
  return { ...p, clips }
}

/** S, S and Ripple delete: these frames are out of the talk, and what is left closes up. The posters stay where they were: following is what is tested. */
export function takeOut(p: Project, from: number, to: number): Project {
  return { ...p, clips: cutAt(p, [from, to]).clips.flatMap((c) => (c.poster || isPropSound(c) ? [c] : c.start >= from && clipEnd(c) <= to ? [] : [c.start >= to ? { ...c, start: c.start - (to - from) } : c])) }
}

/** A head in the middle of the picture, from the hair to the chin. */
export const HEAD: UnitRect = { x: 0.24, y: 0.12, width: 0.52, height: 0.4 }
/** What the person finder says of the talk: a head and shoulders held at arm's length. */
export const talkSetting = (p: Project, looks: PictureName = 'selfie'): PosterSetting => {
  const base = settingOf([], { width: p.settings.width, height: p.settings.height })
  return { ...base, spoken: true, look: p.talk?.look ?? LOOK, known: (picture) => ('asset' in picture && picture.asset === 'film' ? { ...known(looks), picture } : base.known(picture)) }
}
export const talkEyes = (heads: readonly UnitRect[] = [HEAD]): TalkEyes => ({ me: (l) => ({ asset: l.pick.said.asset, from: l.pick.said.from / 1000 }), heads: () => heads })

/** What the press Build does, whole: heard, chosen, filled, laid, and each moving picture printed for the frames it stands on. */
export function builtTalk(p: Project, { again }: { again?: ReadonlySet<string> } = {}): Project {
  const { fps } = p.settings
  const setting = talkSetting(p)
  const had: TalkList = p.talk ?? { lines: [], look: LOOK }
  const first = hearLines(p, had.lines, () => newId('said'))
  const all = fillTalk(p, withGets(first, talkEnds(p), fps), setting, talkEyes())
  const spans = spansOf(p, all)
  const own = all.lines.map((l, i) => ({ l, span: spans[i] })).filter(({ l }) => l.pick.gets === 'poster' || (l.pick.gets === 'label' && l.pick.design))
  const talk: TalkList = { ...had, lines: keptPicks(had.lines, all.lines) }
  const view = talkView(p, talk, own.map(({ l }) => ({ text: l.text, pick: l.pick })))
  const { rows, problem } = readyRows(own.map(({ l }) => l.text), own.map(({ l }) => l.pick), setting, undefined, { project: view, again })
  expect(problem).toBeNull()
  const files = filesFor(rows.filter((r): r is MadeRow => r.poster !== null))
  // A label shows its prop as it is, and so does the last line's button.
  const real = rows.flatMap((r) => r.poster?.parts.flatMap(({ prop }) => (prop ? [[prop, { ...photo(`prop-${prop}`), path: `/props/${prop}.png`, name: prop, library: true as const }] as const] : [])) ?? [])
  const made = layPosters(view, rows, { ...files, props: new Map([...files.props, ...real]) }, { newId, again, clock: talkClock(own.map((o) => o.span), personIn(p, all.lines)) })
  expect(made.done || made.note === NOTHING_CHANGED, made.note).toBe(true)
  return printedFilms(made.done ? fromTalkView(made.project, p, talk) : { ...p, talk })
}
/** Each picture of a video with a print of its own, as `withFilms` leaves it. */
export function printedFilms(p: Project): Project {
  const under = talkUnder(p)
  const assets = [...p.assets]
  const clips = p.clips.map((c) => {
    const film = under(c)
    const cutout = p.assets.find((a) => a.id === c.assetId)?.cutout
    if (!film || !cutout) return c
    const id = newId('print')
    assets.push({ id, path: `/prints/${id}.mp4`, name: id, kind: 'video', library: true, durationFrames: film.runs.reduce((n, r) => n + r.frames, 0), width: 400, height: 600, fps: film.fps, hasVideo: true, hasAudio: false, size: 1, cutout: { ...cutout, film } })
    return { ...c, assetId: id }
  })
  const used = new Set(clips.map((c) => c.assetId))
  return { ...p, clips, assets: assets.filter((a) => used.has(a.id) || !a.cutout) }
}

/** The frames on which a poster's person says other words than the ones that are heard: none, or their lips are wrong. */
export function lipsOff(p: Project): string[] {
  const { fps } = p.settings
  const words = wordsHeard(talkClips(p), p.transcripts, fps)
  const lines = hearLines(p, p.talk?.lines ?? [], () => 'none').lines
  return p.clips.flatMap((c) => {
    const line = lines.find((l) => l.pick.id === c.poster?.line)
    const cutout = c.poster?.talk && c.poster.part === 'picture' ? p.assets.find((a) => a.id === c.assetId)?.cutout : undefined
    const film = cutout?.film
    // One of another video says nothing.
    if (!film || (line && cutout.of !== line.pick.said.asset)) return []
    const said = new Set(line ? words.slice(line.from, line.to + 1).flatMap((w) => Array.from({ length: w.to - w.at }, (_, i) => w.at + i)) : [])
    return secondsShown(c, film).flatMap((shows, i) => {
      const frame = c.start + i
      // In a crossfade two of them are heard, and either is right.
      const under = p.clips.filter((o) => !o.poster && o.assetId === line?.pick.said.asset && o.start <= frame && clipEnd(o) > frame)
      // What still slides in is not read.
      const is = i > (c.transitionIn?.durationFrames ?? -1) && said.has(frame) ? under.map((o) => ({ at: sourceMsAt(o, fps, frame - o.start)! / 1000, speed: o.speed ?? 1 })) : []
      return is.length > 0 && is.every(({ at, speed }) => Math.abs(shows - at) > (1.6 / fps) * Math.max(1, speed)) ? [`${c.poster!.line} at ${frame}: ${shows.toFixed(2)} for ${is[0].at.toFixed(2)}`] : []
    })
  })
}
