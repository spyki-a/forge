import { describe, expect, it } from 'vitest'
import { emptyProject, projectDuration, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { transitionById } from '@shared/transitions/registry'
import { fadesWithNeighbours } from '@shared/render/audioFade'
import { fileSourceKey } from '@shared/tileSource'
import {
  CARD_TRANSITION_FRAMES_AT_30,
  CARD_TRANSITION_ID,
  cardTransitionFrames,
  hasHeadroom,
  joinCard,
  transitionsApply,
  type TransitionOutcome
} from '@shared/bestclips/transitions'
import { layMusic, musicClips } from '@shared/bestclips/music'
import { newCardRecord, STEP_LABEL, STEP_TEXT, transitionsStepLine } from '@shared/bestclips/cardClip'

/*
 * The clip maker's lane 4, piece 2, its pure half (shared/bestclips/
 * transitions.ts): the built-in dissolve anchored at the join between two
 * card clips of the owner's own video, only with footage to spare, and never
 * moving a thing. The rendered blend is tests/integration/clipTransitions.int;
 * the captions over the overlap are tests/captionOverlap.test.ts. Every file
 * is made up.
 */

const FPS = 30

const video = (id: string, seconds: number): MediaAsset => ({
  id, path: `/media/${id}.mp4`, name: id, kind: 'video', durationFrames: seconds * FPS, width: 1920, height: 1080, fps: FPS, hasVideo: true, hasAudio: true, size: 1
})
const sound = (id: string, seconds: number): MediaAsset => ({
  id, path: `/media/${id}.mp3`, name: id, kind: 'audio', durationFrames: seconds * FPS, width: null, height: null, fps: FPS, hasVideo: false, hasAudio: true, size: 1
})

function clip(over: Partial<Clip> & Pick<Clip, 'id'>): Clip {
  return {
    assetId: 'talk', trackId: 'v1', start: 0, duration: 300, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

/** A 30 fps project with a 60 s talk (and a song), and these clips on it. */
function project(clips: Clip[], extra: Partial<Project> = {}): Project {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, fps: FPS }, assets: [video('talk', 60), sound('song', 20), sound('voice', 60)], clips, ...extra }
}

/** Two cards of the talk, butted: 10–20 s of it at 0, then 30–40 s at 300. */
const two = (): Project => project([clip({ id: 'a', start: 0, inPoint: 300, duration: 300 }), clip({ id: 'b', start: 300, inPoint: 900, duration: 300 })])

describe('the transitions step (joinCard)', () => {
  it('the built-in dissolve, a third of a second at the project’s rate, needs no asset pack', () => {
    expect(CARD_TRANSITION_ID).toBe('dissolve')
    expect(transitionById(CARD_TRANSITION_ID)?.mask).toBeUndefined()
    expect(CARD_TRANSITION_FRAMES_AT_30).toBe(10)
    expect([24, 25, 30, 50, 60].map(cardTransitionFrames)).toEqual([8, 8, 10, 17, 20])
    expect(cardTransitionFrames(1)).toBe(1)
  })

  it('anchors it at the join: the clip before plays longer by the blend, the card’s clip keeps its start, and NOTHING moves or gets longer', () => {
    const before = two()
    const out = joinCard(before, { clipId: 'b', placed: ['a', 'b'] })
    expect(out.kind).toBe<TransitionOutcome>('joined')
    expect(out.frames).toBe(10)
    const a = out.project.clips.find((c) => c.id === 'a')!
    const b = out.project.clips.find((c) => c.id === 'b')!
    expect(b.transitionIn).toEqual({ id: CARD_TRANSITION_ID, durationFrames: 10 })
    expect(b.start).toBe(300)
    expect(b.inPoint).toBe(900)
    expect(b.duration).toBe(300)
    expect(a.start).toBe(0)
    expect(a.duration).toBe(310)
    expect(a.inPoint).toBe(300)
    expect(projectDuration(out.project)).toBe(projectDuration(before))
    // The sound over the overlap is the crossfade every overlap gets: no fade written.
    expect(a.fadeOut).toBeUndefined()
    expect(b.fadeIn).toBeUndefined()
    expect(fadesWithNeighbours(b, a, null)).toMatchObject({ fadeIn: 10 })
  })

  it('a later clip on the track and every other track stay exactly where they were (an anchor, never a ripple)', () => {
    const later = clip({ id: 'c', start: 600, inPoint: 1200, duration: 300 })
    const text = clip({ id: 't', trackId: 'v2', start: 280, duration: 60 })
    const before = project([...two().clips, later, text])
    const out = joinCard(before, { clipId: 'b', placed: ['a', 'b', 'c'] })
    expect(out.kind).toBe('joined')
    for (const id of ['b', 'c', 't']) expect(out.project.clips.find((c) => c.id === id)!.start).toBe(before.clips.find((c) => c.id === id)!.start)
    expect(out.project.clips.find((c) => c.id === 'c')).toEqual(later)
    expect(out.project.clips.find((c) => c.id === 't')).toEqual(text)
  })

  it('only with footage for the WHOLE blend past the clip before’s out point: one frame short stays a cut, said', () => {
    // a ends 10 frames before the file's end: exactly enough.
    const enough = project([clip({ id: 'a', start: 0, inPoint: 1490, duration: 300 }), clip({ id: 'b', start: 300, inPoint: 0, duration: 300 })])
    expect(joinCard(enough, { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('joined')
    const short = project([clip({ id: 'a', start: 0, inPoint: 1491, duration: 300 }), clip({ id: 'b', start: 300, inPoint: 0, duration: 300 })])
    const out = joinCard(short, { clipId: 'b', placed: ['a', 'b'] })
    expect(out.kind).toBe('no-footage')
    expect(out.project).toBe(short)
  })

  it('the clip before’s speed counts: at 2× it eats two frames of footage a frame (the Director’s sourceFramesFor)', () => {
    const fast = (inPoint: number): Project =>
      project([clip({ id: 'a', start: 0, inPoint, duration: 300, speed: 2 }), clip({ id: 'b', start: 300, inPoint: 0, duration: 300 })])
    // 300 frames at 2× is 600 of footage; the blend's 10 more need 20.
    expect(joinCard(fast(1800 - 620), { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('joined')
    expect(joinCard(fast(1800 - 619), { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('no-footage')
    expect(hasHeadroom(clip({ id: 'x', inPoint: 0, duration: 100, speed: 2 }), { durationFrames: 220 }, 10)).toBe(true)
    expect(hasHeadroom(clip({ id: 'x', inPoint: 0, duration: 100, speed: 2 }), { durationFrames: 219 }, 10)).toBe(false)
  })

  it('and at half speed: 300 frames eat 150 of footage, 310 eat 155, so the last 5 frames of the file are enough', () => {
    const slow = (inPoint: number): Project =>
      project([clip({ id: 'a', start: 0, inPoint, duration: 300, speed: 0.5 }), clip({ id: 'b', start: 300, inPoint: 0, duration: 300 })])
    expect(joinCard(slow(1800 - 155), { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('joined')
    expect(joinCard(slow(1800 - 154), { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('no-footage')
  })

  it('a clip before with a speed ramp is never lengthened (it would be re-timed all through); a hold is', () => {
    // Footage to spare either way: 300 of 1800 frames from 300.
    const ramped = project([clip({ id: 'a', start: 0, inPoint: 300, duration: 300, ramp: { from: 1, to: 0.3 } }), clip({ id: 'b', start: 300, inPoint: 900, duration: 300 })])
    const out = joinCard(ramped, { clipId: 'b', placed: ['a', 'b'] })
    expect(out.kind).toBe<TransitionOutcome>('ramped')
    expect(out.project).toBe(ramped)
    expect(transitionsStepLine('ramped')).toEqual({ state: 'skipped', text: STEP_TEXT.transitionsRamped })
    const held = project([clip({ id: 'a', start: 0, inPoint: 300, duration: 300, hold: true }), clip({ id: 'b', start: 300, inPoint: 900, duration: 300 })])
    expect(joinCard(held, { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('joined')
  })

  it('the first clip of a project has nothing before it to join', () => {
    const first = project([clip({ id: 'a', start: 0, inPoint: 300 })])
    expect(joinCard(first, { clipId: 'a', placed: ['a'] })).toEqual({ kind: 'first', project: first, frames: 0 })
  })

  it('a clip before that no card placed (the owner’s own edit) is never lengthened', () => {
    const p = two()
    const out = joinCard(p, { clipId: 'b', placed: ['b'] })
    expect(out.kind).toBe('not-ours')
    expect(out.project).toBe(p)
  })

  it('a gap before the card’s clip, or a blend already there, is left as it is', () => {
    const gap = project([clip({ id: 'a', start: 0, inPoint: 300, duration: 290 }), clip({ id: 'b', start: 300, inPoint: 900 })])
    expect(joinCard(gap, { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('apart')
    const set = project([clip({ id: 'a', start: 0, inPoint: 300, duration: 305 }), clip({ id: 'b', start: 300, inPoint: 900, transitionIn: { id: 'slide-left', durationFrames: 5 } })])
    const out = joinCard(set, { clipId: 'b', placed: ['a', 'b'] })
    expect(out.kind).toBe('already')
    expect(out.project).toBe(set)
  })

  it('a sound file’s card has no picture to blend; a clip not on the timeline is nothing', () => {
    const voice = project([clip({ id: 'a', assetId: 'voice', trackId: 'a1', start: 0 }), clip({ id: 'b', assetId: 'voice', trackId: 'a1', start: 300, inPoint: 600 })])
    expect(joinCard(voice, { clipId: 'b', placed: ['a', 'b'] }).kind).toBe('no-picture')
    expect(joinCard(two(), { clipId: 'gone', placed: ['a', 'b'] }).kind).toBe('nothing')
  })

  it('the song laid under the two cards is right after the blend: the same clips, the same end, and laid again it changes nothing', () => {
    const song = sound('song', 20)
    let n = 0
    const laid = layMusic(two(), { asset: song, placed: ['a', 'b'], newId: () => `m${++n}` })
    expect(laid.kind).toBe('laid')
    const music = musicClips(laid.project)
    const joined = joinCard(laid.project, { clipId: 'b', placed: ['a', 'b'] })
    expect(joined.kind).toBe('joined')
    expect(musicClips(joined.project)).toEqual(music)
    expect(projectDuration(joined.project)).toBe(projectDuration(laid.project))
    // The next card's music step finds its own song exactly as the span now asks: no change, no undo step.
    const again = layMusic(joined.project, { asset: song, placed: ['a', 'b'], newId: () => `m${++n}` })
    expect(again.kind).toBe('again')
    expect(again.project).toBe(joined.project)
  })
})

describe('the transitions step’s record and lines', () => {
  it('a card’s record keeps the choice as it was at the press, and the step comes last, after the music', () => {
    const on = newCardRecord('k', 'file:talk', { windowId: 'w', startMs: 0, endMs: 1000 }, { reframe: false, shape: 'set', transitionsChoice: true })
    expect(on.transitionsChoice).toBe(true)
    expect(newCardRecord('k', 'file:talk', { windowId: 'w', startMs: 0, endMs: 1000 }, { reframe: false, shape: 'set' }).transitionsChoice).toBe(false)
    const names = on.steps.map((s) => s.name)
    expect(names).toContain('transitions')
    expect(names.indexOf('transitions')).toBe(names.indexOf('music') + 1)
    expect(on.steps.find((s) => s.name === 'transitions')).toEqual({ name: 'transitions', state: 'waiting', text: STEP_TEXT.waiting })
    expect(STEP_LABEL.transitions).toBe('Transitions')
  })

  it('it applies to a card of the owner’s own file, never to a link’s', () => {
    expect(transitionsApply(fileSourceKey('talk'))).toBe(true)
    expect(transitionsApply('youtube-abc123')).toBe(false)
  })

  it('every outcome has its own plain line, none of them a word the owner should not see', () => {
    const outcomes: TransitionOutcome[] = ['joined', 'first', 'not-ours', 'apart', 'no-footage', 'ramped', 'already', 'no-picture', 'nothing']
    const lines = outcomes.map(transitionsStepLine)
    expect(lines[0]).toEqual({ state: 'done', text: STEP_TEXT.transitionsJoined })
    expect(lines.slice(1).every((l) => l.state === 'skipped')).toBe(true)
    expect(new Set(lines.map((l) => l.text)).size).toBe(outcomes.length)
    const all = [...lines.map((l) => l.text), STEP_TEXT.transitionsOff, STEP_TEXT.transitionsLink, STEP_TEXT.transitionsFailed]
    for (const text of all) expect(text).not.toMatch(/\b(anchor|ripple|overlap|headroom|dissolve|bed|duck)\b/i)
  })
})
