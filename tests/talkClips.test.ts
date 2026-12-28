import { describe, expect, it } from 'vitest'
import { captionClips, wordsRest, wordsShown } from '@shared/captions/quiet'
import { captionFrameAt } from '@shared/captions/placement'
import { CAPTION_STYLES } from '@shared/captions/style'
import { buildTimelineCaptions, captionTrack } from '@shared/captions/timeline'
import { hearLines, keptPicks, talkClips, talkFiles, talkHeard, withTalkSound } from '@shared/posters/talk'
import { landSplit, splitOffer } from '@shared/edit/splitVocals'
import { clipsHeard } from '@shared/render/audibility'
import { addTrack, clipEnd, clipsOnTrack, splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { frozen } from './fixtures/posters/laid'
import { builtTalk, filmed, heard, SAID, takeOut } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * Which clips a talk is read from, and what is left of its lines and its
 * captions after a hand has been there. A line is where its picture is:
 * switching a sound off takes no poster away.
 */
const base = frozen(builtTalk(filmed()))
const texts = (p: Project): string[] => hearLines(p, p.talk?.lines ?? [], () => 'new').lines.map((l) => `${l.pick.id} ${l.text}`)
const audio = (p: Project): string => p.tracks.find((t) => t.kind === 'audio')!.id
const talkOf = (p: Project): Clip => p.clips.find((c) => c.id === 'talk')!
const withTalk = (p: Project, more: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c.id === 'talk' ? { ...c, ...more } : c)) })
/** Split vocals and music, pressed on a clip. */
const split = (p: Project, id = 'talk'): Project => {
  const offer = splitOffer(p, id)
  const made = offer?.ok ? landSplit(p, id, offer.ask, { vocals: { path: '/s/v.wav', size: 1 }, music: { path: '/s/m.wav', size: 1 } }) : null
  if (!made?.ok) throw new Error('not split')
  return made.project
}
const half = (p: Project, c: Clip): string | undefined => p.assets.find((a) => a.id === c.assetId)?.half?.part
/** How often the voice is heard at once. */
const voices = (p: Project): number => clipsHeard(p).filter((c) => c.assetId === 'film' || half(p, c) === 'vocals').length
const lifted = (p: Project): Clip => ({ ...talkOf(p), id: 'lifted', trackId: audio(p) })

describe('the sound of a talk', () => {
  const recording: MediaAsset = { ...base.assets.find((a) => a.id === 'film')!, id: 'better', kind: 'audio', hasVideo: false, path: '/s/better.wav', name: 'better.wav' }
  const ways: Record<string, Project> = {
    muted: withTalk(base, { muted: true }),
    'turned to 0': withTalk(base, { volume: 0 }),
    'lifted off': { ...withTalk(base, { audioDetached: true }), clips: [...withTalk(base, { audioDetached: true }).clips, lifted(base)] },
    'lifted off and deleted': withTalk(base, { audioDetached: true }),
    'its track muted': { ...base, tracks: base.tracks.map((t) => (t.id === talkOf(base).trackId ? { ...t, muted: true } : t)) },
    'its track hidden': { ...base, tracks: base.tracks.map((t) => (t.id === talkOf(base).trackId ? { ...t, hidden: true } : t)) },
    'another track alone': { ...base, tracks: base.tracks.map((t) => (t.id === audio(base) ? { ...t, solo: true } : t)) },
    'a better recording under it': { ...withTalk(base, { muted: true }), assets: [...base.assets, recording], clips: [...withTalk(base, { muted: true }).clips, { ...lifted(base), assetId: 'better' }], transcripts: { ...base.transcripts, better: heard('better') } },
    'split into voice and music': split(base),
    'lifted off and split there': split({ ...withTalk(base, { audioDetached: true }), clips: [...withTalk(base, { audioDetached: true }).clips, lifted(base)] }, 'lifted'),
    'split, and its voice deleted': ((p) => ({ ...p, clips: p.clips.filter((c) => half(p, c) !== 'vocals') }))(split(base)),
    'split, and its voice muted': ((p) => ({ ...p, clips: p.clips.map((c) => (half(p, c) === 'vocals' ? { ...c, muted: true } : c)) }))(split(base))
  }
  const HEARD = ['lifted off', 'split into voice and music', 'lifted off and split there']
  it.each(Object.entries(ways))('%s: the same lines and the same posters, none anew', (_, p) => {
    expect(texts(p)).toEqual(texts(base))
    const again = builtTalk(p)
    expect(again.clips.filter((c) => c.poster)).toEqual(base.clips.filter((c) => c.poster))
  })
  it('is told to be off where nothing of it is heard, and is on again after the press', () => {
    for (const [name, p] of Object.entries(ways)) {
      expect(talkHeard(p), name).toBe(HEARD.includes(name))
      const on = withTalkSound(p)
      expect([talkHeard(on), voices(on)], name).toEqual([true, 1])
      expect(on.clips.map((c) => [c.id, c.start, c.duration, c.inPoint]), name).toEqual(p.clips.map((c) => [c.id, c.start, c.duration, c.inPoint]))
    }
  })
  it('that was lifted off and muted there is on again there, and not twice', () => {
    const p = ways['lifted off']
    const on = withTalkSound({ ...p, clips: p.clips.map((c) => (c.id === 'lifted' ? { ...c, muted: true } : c)) })
    expect(on.clips.find((c) => c.id === 'lifted')!.muted).toBeUndefined()
    expect(talkOf(on).audioDetached).toBe(true)
  })
})

describe('of two videos', () => {
  const film = base.assets.find((a) => a.id === 'film')!
  const two = ((): Project => {
    const p = addTrack(filmed(), 'video', 'top')
    const above = p.tracks.filter((t) => t.kind === 'video').at(-1)!.id
    return {
      ...p, assets: [...p.assets, { ...film, id: 'song', name: 'song.mp4', path: '/v/song.mp4' }], transcripts: { ...p.transcripts, song: heard('song', 'La la love you. Oh my love.') },
      clips: [...p.clips, { ...talkOf(p), id: 'over', assetId: 'song', trackId: above, start: 60, duration: 90 }]
    }
  })()
  it('one on another track is not heard: the words of a song are no lines', () => {
    expect([...talkFiles(two)]).toEqual(['film'])
    expect(texts(two).join()).not.toMatch(/love/)
  })
  it('hidden for a moment it is the talk still, though the words of the other one are the captions then', () => {
    const talk = { ...two, talk: base.talk! }
    const hidden = { ...talk, tracks: talk.tracks.map((t) => (t.id === talkOf(talk).trackId ? { ...t, hidden: true } : t)) }
    expect(captionTrack(hidden)!.id).toBe(two.clips.find((c) => c.id === 'over')!.trackId)
    expect([...talkFiles(hidden)]).toEqual(['film'])
    expect(texts(hidden)).toEqual(texts(base))
    // Taken off the timeline it is no talk any more, and the other one is.
    const gone = { ...talk, clips: talk.clips.filter((c) => c.id !== 'talk') }
    expect([...talkFiles(gone)]).toEqual(['song'])
  })
  it('one that is ticked is, and of one that is unticked no word', () => {
    const only = { ...two, talk: { lines: [], look: base.talk!.look, of: ['song'] } }
    expect(talkClips(only).map((c) => c.id)).toEqual(['over'])
    const both = { ...two, talk: { lines: [], look: base.talk!.look, of: ['song', 'film'] } }
    // Of two that lie over each other the lower one is read.
    expect(talkClips(both).map((c) => c.id)).toEqual(['talk'])
    expect(texts({ ...both, clips: both.clips.map((c) => (c.id === 'over' ? { ...c, start: clipEnd(talkOf(both)) } : c)) }).join()).toMatch(/love/)
  })
})

describe('a line that is not said at the moment', () => {
  const [first] = base.talk!.lines
  const mended: Project = { ...base, talk: { ...base.talk!, lines: base.talk!.lines.map((l, i) => (i === base.talk!.lines.length - 1 ? { ...l, words: 'Buy two cards today.', getsOwn: true as const, gets: 'poster' as const } : l)) } }
  const last = mended.talk!.lines.at(-1)!
  it('keeps what was chosen for it, behind the others, and is in its place again when it is said', () => {
    const short = withTalk(mended, { duration: 300 })
    const now = hearLines(short, short.talk!.lines, () => 'new')
    expect(now.lines.length).toBeLessThan(mended.talk!.lines.length)
    const kept = keptPicks(short.talk!.lines, now.lines)
    expect(kept).toHaveLength(mended.talk!.lines.length)
    expect(kept.at(-1)).toBe(last)
    const back = hearLines({ ...mended, talk: { ...mended.talk!, lines: kept } }, kept, () => 'new')
    expect(back.lines.map((l) => l.pick)).toEqual(mended.talk!.lines)
    expect(back.lines.at(-1)!.text).toBe('Buy two cards today.')
  })
  it('of one whose beginning was cut away the rest is that line still', () => {
    const gone = hearLines(takeOut(mended, 0, 40), mended.talk!.lines, () => 'new')
    expect(gone.lines[0].pick).toBe(first)
    expect(gone.lines[0].text.length).toBeLessThan(hearLines(mended, mended.talk!.lines, () => 'new').lines[0].text.length)
  })
})

describe('the captions beside the posters', () => {
  /** Every word of the talk: in a line that a poster or a label shows, or in a caption. */
  const read = (p: Project): { text: string; middle: number; poster: boolean; captions: number }[] => {
    const { fps } = p.settings
    const track = captionTrack(p)!.id
    const [shown, pieces] = [wordsRest(p, clipsOnTrack(p, track)), captionClips(p, track)]
    return p.transcripts.film.words.map(({ text, startMs, endMs }) => {
      const frame = (ms: number): number => captionFrameAt(talkOf(p), ms, fps)!
      const middle = frame((startMs + endMs) / 2)
      return { text, middle, poster: shown.some((w) => middle >= w.from && middle < w.to), captions: pieces.filter((c) => c.start <= middle && clipEnd(c) > middle).length }
    })
  }
  it.each([24, 25, 30, 50, 60])('at %i frames a second no word is there twice, and none is lost', (fps) => {
    const p = builtTalk(filmed('', SAID, {}, fps))
    const all = read(p)
    expect(all.filter((w) => w.poster).length).toBeGreaterThan(10)
    expect(all.filter((w) => !w.poster).length).toBeGreaterThan(10)
    for (const w of all) expect(w.captions, `${w.text} at ${w.middle}`).toBe(w.poster ? 0 : 1)
    // Nor half of one, looking out beside a poster for three frames: as it was laid, and moved by hand onto the middle of a word.
    for (const by of [0, 0.1, 0.2, 0.3]) {
      const q = { ...p, clips: p.clips.map((c) => (c.poster ? { ...c, start: c.start + Math.round(by * fps) } : c)) }
      const [shown, pieces] = [wordsShown(q), captionClips(q, captionTrack(q)!.id)]
      for (const { startMs, endMs, text } of p.transcripts.film.words) {
        const [from, to, middle] = [startMs, endMs, (startMs + endMs) / 2].map((ms) => captionFrameAt(talkOf(p), ms, fps)!)
        if (shown.some((s) => middle >= s.from && middle < s.to)) expect(pieces.some((c) => c.start < to && clipEnd(c) > from), `${text} ${by}`).toBe(false)
      }
    }
    // A ground runs on under the next poster, and its own words are over by then.
    const ends = [...new Set(p.clips.flatMap((c) => (c.poster ? [c.poster.line] : [])))].map((id) => Math.max(...p.clips.filter((c) => c.poster?.line === id && c.poster.part !== 'ground').map(clipEnd)))
    expect(wordsShown(p).map((s) => s.to)).toEqual(ends.sort((a, b) => a - b))
  })
  /** Each poster and label that meets the next one ends so many frames sooner, as somebody who pulled at their ends left them. */
  const endedSooner = (p: Project, frames: (nth: number) => number): Project => {
    const shown = wordsShown(p)
    const ends = new Map(shown.map((s, i) => [s.line, shown[i + 1] && shown[i + 1].from - s.to < 5 ? s.to - frames(i) : Infinity]))
    return { ...p, clips: p.clips.flatMap((c) => {
      const end = c.poster ? ends.get(c.poster.line)! : Infinity
      return clipEnd(c) <= end ? [c] : c.start >= end ? [] : [{ ...c, duration: end - c.start }]
    }) }
  }
  it('none flashes between a poster and the next one: neither the first frame of a word that is the label\'s, nor a word or two nobody can read', () => {
    let gaps = 0
    for (const [name, text] of Object.entries(TALKS)) for (const fps of [24, 30, 60]) {
      const p = endedSooner(builtTalk(filmed('', text, {}, fps)), (nth) => Math.round((0.2 + 0.15 * (nth % 5)) * fps))
      const shown = wordsShown(p)
      const pieces = captionClips(p, captionTrack(p)!.id)
      // What an export writes begins with no word that stands on one of them.
      const cues = (buildTimelineCaptions(p, CAPTION_STYLES[0], { width: 1080, height: 1920 }) ?? '').split('\n').filter((l) => l.startsWith('Dialogue')).map((l) => l.split(',').slice(1, 3).map((at) => at.split(':').reduce((sum, v) => sum * 60 + Number(v), 0) * 1000))
        // On no frame at all: a time of nothing.
        .filter(([from, to]) => Math.ceil((from * fps) / 1000 - 1e-6) < Math.ceil((to * fps) / 1000 - 1e-6))
      for (const { startMs, endMs, text } of p.transcripts.film.words) {
        const middle = captionFrameAt(talkOf(p), (startMs + endMs) / 2, fps)!
        if (shown.some((s) => middle >= s.from && middle < s.to)) expect(cues.some(([at]) => Math.abs(at - startMs) < 12), `${name}: ${text} at ${startMs}, ${fps}`).toBe(false)
      }
      for (const [i, s] of shown.entries()) {
        const next = shown[i + 1]
        if (!next || next.from - s.to > fps || next.from <= s.to) continue
        gaps++
        const between = pieces.filter((c) => c.start < next.from && clipEnd(c) > s.to)
        for (const c of between) expect(c.duration, `${name} at ${s.to}, ${fps}`).toBeGreaterThanOrEqual(0.4 * fps)
      }
    }
    expect(gaps).toBeGreaterThan(6)
  })
  it('nor with a cut of the talk in between, and what is long enough to be read stays, cut or not', () => {
    const cutAt = (p: Project, at: number): Project => ({ ...p, clips: p.clips.flatMap((c) => (c.id === 'talk' ? splitClip(c, at)!.map((half, i) => ({ ...half, id: `talk-${i}` })) : [c])) })
    const read = (p: Project): [number, number][] => captionClips(p, captionTrack(p)!.id).map((c) => [c.start, clipEnd(c)])
    const p = endedSooner(builtTalk(filmed('', TALKS.photographer)), (nth) => (nth % 4 ? 38 : 9))
    const shown = wordsShown(p)
    const [short, long] = [(n: number) => n < 14, (n: number) => n > 30].map((is) => shown.findIndex((s, i) => i > 0 && is(s.from - shown[i - 1].to) && s.from - shown[i - 1].to > 5))
    expect(read(cutAt(p, shown[short].from - 4))).toEqual(read(p))
    const at = shown[long].from - 4
    expect(read(cutAt(p, at))).toEqual(read(p).flatMap(([from, to]) => (from < at && to > at ? [[from, at], [at, to]] : [[from, to]])))
  })
  const line = base.clips.find((c) => c.poster?.part === 'big' && c.start > 200)!.poster!.line
  const mine = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.line === line)
  const during = (p: Project, from: Project = base): { text: string; captions: number }[] => {
    const [a, b] = [Math.min(...mine(from).map((c) => c.start)), Math.max(...mine(from).filter((c) => c.poster!.part !== 'ground').map(clipEnd))]
    return read(p).filter((w) => w.middle >= a && w.middle < b)
  }
  it('they are back where a poster is deleted, hidden, moved away or made shorter, and stay away over one of the typed list', () => {
    expect(during(base).length).toBeGreaterThan(3)
    expect(during(base).every((w) => w.captions === 0)).toBe(true)
    const gone = { ...base, clips: base.clips.filter((c) => c.poster?.line !== line) }
    expect(during(gone).every((w) => w.captions === 1)).toBe(true)
    const on = new Set(base.clips.filter((c) => c.poster).map((c) => c.trackId))
    const hidden = { ...base, tracks: base.tracks.map((t) => (on.has(t.id) && t.id !== talkOf(base).trackId ? { ...t, hidden: true } : t)), clips: base.clips.map((c) => (c.poster?.part === 'ground' ? { ...c, trackId: [...on].find((id) => id !== talkOf(base).trackId)! } : c)) }
    expect(read(hidden).every((w) => w.captions === 1)).toBe(true)
    const moved = { ...base, clips: base.clips.map((c) => (c.poster?.line === line ? { ...c, start: c.start + 3000 } : c)) }
    expect(during(moved).every((w) => w.captions === 1)).toBe(true)
    const half = Math.min(...mine(base).map((c) => c.start)) + 20
    const shorter = { ...base, clips: base.clips.flatMap((c) => (c.poster?.line !== line || clipEnd(c) <= half ? [c] : c.start >= half ? [] : [splitClip(c, half)![0]])) }
    for (const w of read(shorter).filter((v) => v.middle > half && during(base).some((d) => d.text === v.text))) expect(w.captions, w.text).toBe(1)
    const typed = { ...base, clips: base.clips.map((c) => (c.poster ? { ...c, poster: { ...c.poster, talk: undefined } } : c)) }
    expect(read(typed)).toEqual(read(base))
  })
})
