import { describe, it, expect } from 'vitest'
import {
  PROP_RULE,
  clearGenerated,
  generatedCount,
  overlayTrackFor,
  planPropClips,
  makeGeneratedClip
} from '@shared/automation/apply'
import { tagsForProp, DEFAULT_TRIGGER_OPTIONS, type PropTrigger } from '@shared/automation/keywords'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

function words(spec: [string, number][]): Word[] {
  return spec.map(([text, startMs], index) => ({ index, text, startMs, endMs: startMs + 300, confidence: 0.9 }))
}

const SPOKEN: [string, number][] = [
  ['we', 0], ['need', 400], ['fire', 1000], ['and', 1400],
  ['a', 1800], ['rocket', 2200], ['to', 2600], ['launch', 3000]
]

function project(clipOver: Partial<Clip> = {}, spoken: [string, number][] = SPOKEN): Project {
  const asset: MediaAsset = {
    id: 'a1', path: '/m/a.mp4', name: 'a.mp4', kind: 'video', durationFrames: 300,
    width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 0
  }
  const clip: Clip = {
    id: 'c1', assetId: 'a1', trackId: 'v1', start: 0, duration: 150, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...clipOver
  }
  const w = words(spoken)
  return {
    ...emptyProject(),
    assets: [asset],
    clips: [clip],
    transcripts: {
      a1: { assetId: 'a1', language: 'en', model: 'test', durationMs: 60_000, words: w, segments: segmentIntoSentences(w) }
    }
  }
}

/** The project with more clips of the same file. */
function withClips(base: Project, ...more: Partial<Clip>[]): Project {
  return { ...base, clips: [...base.clips, ...more.map((over) => ({ ...base.clips[0], ...over }))] }
}

const triggers: PropTrigger[] = ['fire', 'rocket', 'coin', 'bell'].map((name) => ({ assetId: name, file: `${name}.png`, name, tags: tagsForProp(name) }))
const options = { ...DEFAULT_TRIGGER_OPTIONS, fps: 30 }

describe('planPropClips', () => {
  it('places a prop at the frame its word is spoken', () => {
    const planned = planPropClips(project(), triggers, options, 45)
    // "fire" at 1000ms with a clip starting at frame 0 = frame 30.
    expect(planned[0]).toMatchObject({ name: 'fire', startFrame: 30 })
  })

  it('maps through a trimmed clip, not raw source time', () => {
    // Clip reads from 1s of source and sits at frame 60 of the timeline.
    const planned = planPropClips(project({ inPoint: 30, start: 60 }), triggers, options, 45)
    // "fire" at 1000ms is the clip's first frame, so it lands at 60.
    expect(planned[0].startFrame).toBe(60)
  })

  it('ignores hits outside the portion of source the clip shows', () => {
    // Far enough apart that the spacing would keep all three.
    const spec: [string, number][] = [['fire', 1000], ['rocket', 30_000], ['fire', 60_000]]
    const names = (over: Partial<Clip>): string[] => planPropClips(project(over, spec), triggers, options, 45).map((p) => p.name)
    expect(names({ duration: 90 * 30 })).toEqual(['fire', 'rocket', 'fire'])
    // The clip shows from 20 s to 50 s.
    expect(names({ inPoint: 20 * 30, duration: 30 * 30, start: 40 * 30 })).toEqual(['rocket'])
  })

  it('a word after the clip’s last frame brings nothing, though the video goes on and there is room for it', () => {
    // The clip plays five seconds of a talk that says "rocket" at six; a second clip of it on another track runs to 40 s.
    // With the video ending at the first clip, the word would be passed over for want of room and prove nothing.
    const cut = withClips(project({}, [['rocket', 6000]]), { id: 'c2', trackId: 'v2', start: 300, inPoint: 20 * 30, duration: 900 })
    expect(planPropClips(cut, triggers, options, 45)).toEqual([])
    // Heard by the first clip, it is placed: the same scene with the word half a second in.
    const heard = withClips(project({}, [['rocket', 500]]), { id: 'c2', trackId: 'v2', start: 300, inPoint: 20 * 30, duration: 900 })
    expect(planPropClips(heard, triggers, options, 45).map((p) => [p.name, p.startFrame])).toEqual([['rocket', 15]])
  })

  it('reads the words of video tracks only: the same talk on an audio track brings nothing', () => {
    const onVideo = project()
    const audio = onVideo.tracks.find((t) => t.kind === 'audio')!
    const onAudio: Project = { ...onVideo, clips: onVideo.clips.map((c) => ({ ...c, trackId: audio.id })) }
    expect(planPropClips(onVideo, triggers, options, 45).length).toBeGreaterThan(0)
    expect(planPropClips(onAudio, triggers, options, 45)).toEqual([])
  })

  it('records why each one fired', () => {
    const planned = planPropClips(project(), triggers, options, 45)
    expect(planned[0].reason).toMatch(/"fire" matched fire/)
  })

  it('returns clips in timeline order', () => {
    // The track read first holds the later clip, and the two props are a minute apart.
    const two = withClips(project({ start: 1800 }), { id: 'c2', trackId: 'v2', start: 0 })
    expect(planPropClips(two, triggers, options, 45).map((p) => p.startFrame)).toEqual([30, 1830])
  })

  it('does nothing without a transcript', () => {
    expect(planPropClips({ ...project(), transcripts: {} }, triggers, options, 45)).toEqual([])
  })
})

/*
 * "N a minute" (UI round 1, decision U29). It used to be spent on the first
 * words of the whole file, afresh for each clip of it: the props crowded the
 * start, and a clip cut from late in a long file got none.
 */
describe('planPropClips: at most N in any minute, evenly', () => {
  const MINUTE = 60 * 30
  /** A word every second for this many minutes, each of the four props in turn. */
  const talk = (minutes: number): [string, number][] =>
    Array.from({ length: minutes * 60 }, (_, i) => [triggers[i % triggers.length].name, i * 1000])
  const TEN = talk(10)
  const starts = (p: Project, perMinute = 4, length = 45, from = triggers): number[] =>
    planPropClips(p, from, { ...options, perMinute }, length).map((plan) => plan.startFrame)
  const gaps = (at: number[]): number[] => at.slice(1).map((frame, i) => frame - at[i])
  /** The most that start in any 60 seconds: a window that holds the most can always begin at a prop. */
  const most = (at: number[]): number => Math.max(...at.map((from) => at.filter((frame) => frame >= from && frame < from + MINUTE).length))

  it('ten minutes of matching words: never more than the rate in a minute, and still going in the last one', () => {
    const at = starts(project({ duration: 10 * MINUTE }, TEN))
    expect(most(at)).toBe(4)
    expect(at.some((frame) => frame >= 9 * MINUTE)).toBe(true)
    // Every minute has its share: none is crowded and none is empty.
    for (let minute = 0; minute < 10; minute++) {
      expect(at.filter((frame) => Math.floor(frame / MINUTE) === minute), `minute ${minute}`).toHaveLength(4)
    }
  })

  it('a clip that shows only minutes 6 to 7 of the file gets its props, from its first word on', () => {
    const at = starts(project({ inPoint: 6 * MINUTE + 150, duration: MINUTE, start: 0 }, TEN))
    expect(at[0]).toBe(0)
    expect(at).toHaveLength(4)
  })

  it('at the highest rate the store takes, no two are on screen together', () => {
    // setPropsPerMinute holds it to 1 to 30; the slider goes from 1 to 20.
    const at = starts(project({ duration: 10 * MINUTE }, TEN), 30)
    expect(at.length).toBeGreaterThan(20)
    for (const gap of gaps(at)) expect(gap).toBeGreaterThanOrEqual(45)
  })

  it('nor when a prop stays longer than the rate alone would leave between them', () => {
    const at = starts(project({ duration: 10 * MINUTE }, TEN), 30, 100)
    expect(at.length).toBeGreaterThan(20)
    for (const gap of gaps(at)) expect(gap).toBeGreaterThanOrEqual(100)
  })

  it('two clips of one file on two tracks share one limit', () => {
    const one = project({ duration: MINUTE }, TEN)
    // The second shows other words, half a gap away from the first's.
    const at = starts(withClips(one, { id: 'c2', trackId: 'v2', inPoint: 3 * MINUTE, start: 7 * 30 }))
    expect(at.length).toBeGreaterThan(2)
    expect(most(at)).toBeLessThanOrEqual(4)
    for (const gap of gaps(at)) expect(gap).toBeGreaterThanOrEqual(MINUTE / 4)
  })

  it('the same prop waits twelve seconds of the timeline, at the slider’s highest rate too', () => {
    const fireOnly: [string, number][] = Array.from({ length: 60 }, (_, i) => ['fire', i * 1000])
    expect(starts(project({ duration: MINUTE }, fireOnly), 20)).toEqual([0, 360, 720, 1080, 1440])
    // Twenty seconds apart in the file, but cut to stand four apart: it is the timeline that counts.
    const cut = withClips(project({ duration: 120 }, [['fire', 0], ['fire', 20_000]]), { id: 'c2', inPoint: 600, start: 120 })
    expect(starts(cut, 20)).toEqual([0])
  })

  it('a word passed over holds nothing back: a prop of another kind takes the next place', () => {
    // At 20 a minute the gap is 3 s: the second fire is refused for its twelve, and the rocket a second later is not.
    const spec: [string, number][] = [['fire', 0], ['fire', 4000], ['rocket', 5000], ['fire', 12_000]]
    expect(planPropClips(project({ duration: 900 }, spec), triggers, { ...options, perMinute: 20 }, 45).map((p) => [p.name, p.startFrame])).toEqual([
      ['fire', 0], ['rocket', 150], ['fire', 360]
    ])
  })

  it('two different props two seconds apart show only the first', () => {
    // Known and accepted with the even gap: "fire" at 1 s, "rocket" at 2.2 s and "launch" at 3 s.
    expect(planPropClips(project(), triggers, options, 45).map((p) => p.name)).toEqual(['fire'])
  })

  it.each([24, 25, 60])('at %i frames a second and a rate that does not divide the minute, still never more than the rate', (fps) => {
    // Five props in turn, two words a second: the same prop's own wait never decides who is next.
    const five: PropTrigger[] = ['fire', 'rocket', 'coin', 'bell', 'heart'].map((name) => ({ assetId: name, file: `${name}.png`, name, tags: tagsForProp(name) }))
    const spoken: [string, number][] = Array.from({ length: 5 * 60 * 20 }, (_, i) => [five[Math.floor(i / 20) % 5].name, i * 50])
    const at30 = project({ duration: 5 * 60 * fps }, spoken)
    const scene: Project = { ...at30, settings: { ...at30.settings, fps } }
    const at = planPropClips(scene, five, { ...options, fps, perMinute: 7 }, 1).map((p) => p.startFrame)
    const minute = 60 * fps
    expect(Math.max(...at.map((from) => at.filter((f) => f >= from && f < from + minute).length))).toBe(7)
    // A word every twentieth of a second: the gap is the rate's, to within one word.
    for (const gap of gaps(at)) {
      expect(gap).toBeGreaterThanOrEqual(Math.ceil(minute / 7))
      expect(gap).toBeLessThanOrEqual(Math.ceil(minute / 7) + Math.ceil(fps / 20) + 1)
    }
    // And one prop alone waits its twelve seconds, not twelve seconds of some other rate.
    const fireOnly = project({ duration: minute }, Array.from({ length: 60 }, (_, i) => ['fire', i * 1000]))
    const alone = planPropClips({ ...fireOnly, settings: { ...fireOnly.settings, fps } }, five, { ...options, fps, perMinute: 20 }, 1)
    expect(alone.map((p) => p.startFrame)).toEqual([0, 12, 24, 36, 48].map((s) => s * fps))
  })

  it('the gap is rounded up to a whole frame, so the rate is never passed by one', () => {
    // 60 s at 25 fps is 1500 frames, and 1500 / 7 is 214.3: a word on every frame, so the gap itself is what is read.
    const five: PropTrigger[] = ['fire', 'rocket', 'coin', 'bell', 'heart'].map((name) => ({ assetId: name, file: `${name}.png`, name, tags: tagsForProp(name) }))
    const spoken: [string, number][] = Array.from({ length: 65 * 25 }, (_, i) => [five[Math.floor(i / 25) % 5].name, i * 40])
    const at30 = project({ duration: 65 * 25 }, spoken)
    const at = planPropClips({ ...at30, settings: { ...at30.settings, fps: 25 } }, five, { ...options, fps: 25, perMinute: 7 }, 1).map((p) => p.startFrame)
    expect(at.slice(0, 8)).toEqual([0, 215, 430, 645, 860, 1075, 1290, 1505])
  })

  it('a word on a hidden track takes no place: it is in neither the picture nor the sound', () => {
    // The hidden take says "fire" first; the one that is seen says "rocket" two seconds later.
    const both = withClips(project({ duration: 300, start: 60 }, [['rocket', 0], ['fire', 20_000]]), { id: 'c2', trackId: 'v2', inPoint: 600, start: 0 })
    const names = (p: Project): string[] => planPropClips(p, triggers, options, 45).map((plan) => plan.name)
    expect(names(both)).toEqual(['fire'])
    expect(names({ ...both, tracks: both.tracks.map((t) => (t.id === 'v2' ? { ...t, hidden: true } : t)) })).toEqual(['rocket'])
  })

  it('no rate, nothing placed', () => {
    for (const rate of [0, -4, Number.NaN]) expect(starts(project({ duration: MINUTE }, TEN), rate), String(rate)).toEqual([])
  })

  it('is the same whichever way round the tracks and the props are listed', () => {
    // The clip read first starts later, so the order of reading and the order of the timeline differ.
    const scene = withClips(project({ duration: MINUTE, start: 100 }, TEN), { id: 'c2', trackId: 'v2', inPoint: 3 * MINUTE, start: 0 })
    const back: Project = { ...scene, tracks: [...scene.tracks].reverse(), clips: [...scene.clips].reverse() }
    const plan = (p: Project, from: PropTrigger[]): unknown => planPropClips(p, from, options, 45)
    expect(starts(scene).length).toBeGreaterThan(2)
    expect(plan(back, triggers)).toEqual(plan(scene, triggers))
    expect(plan(scene, [...triggers].reverse())).toEqual(plan(scene, triggers))
  })

  it('two words on one frame: the lower track’s is the one placed', () => {
    const scene = withClips(project({ duration: 60 }, [['fire', 0], ['rocket', 10_000]]), { id: 'c2', trackId: 'v2', inPoint: 300, start: 0 })
    expect(planPropClips(scene, triggers, options, 45).map((p) => p.name)).toEqual(['fire'])
    expect(planPropClips({ ...scene, clips: [...scene.clips].reverse() }, triggers, options, 45).map((p) => p.name)).toEqual(['fire'])
  })
})

/*
 * A prop starts inside its clip and never lengthens the video (UI round 1,
 * decision U36). "follow", "subscribe" and "link" are what a short video ends
 * on: the prop ran on past the last clip, and the export grew a second of
 * black with a bell on it.
 */
describe('planPropClips: a word near the end', () => {
  const plan = (p: Project, length = 45, fps = 30): [string, number, number][] =>
    planPropClips({ ...p, settings: { ...p.settings, fps } }, triggers, { ...options, fps }, length).map((x) => [x.name, x.startFrame, x.durationFrames])
  const follow = (ms: number, over: Partial<Clip> = {}): Project => project(over, [['follow', ms]])

  it('with one frame of room it brings nothing', () => {
    expect(plan(follow(4990))).toEqual([])
  })

  it('half a second before the end the prop is cut to the end; in the middle it keeps its length', () => {
    expect(plan(follow(4500))).toEqual([['bell', 135, 15]])
    expect(plan(follow(4533))).toEqual([])
    expect(plan(follow(2000))).toEqual([['bell', 60, 45]])
    // The last start with room for all of it, and the first without.
    expect(plan(follow(3500))).toEqual([['bell', 105, 45]])
    expect(plan(follow(3534))).toEqual([['bell', 106, 44]])
  })

  it.each([['a picture on another shown track', 'v2'], ['a song', 'a1']])('%s that lasts longer is where the video ends: the prop keeps its length, and starts inside its own clip', (_what, trackId) => {
    const longer = (p: Project): Project => withClips(p, { id: 'c2', assetId: 'other', trackId, start: 100, duration: 500 })
    // 4990 ms is frame 149.7: rounded, it was frame 150, the one after the clip.
    expect(plan(longer(follow(4990)))).toEqual([['bell', 149, 45]])
    expect(plan(longer(follow(4500)))).toEqual([['bell', 135, 45]])
    // The clip's own place on the timeline counts, not only its length.
    expect(plan(longer(follow(4990, { start: 50 })))).toEqual([['bell', 199, 45]])
  })

  it.each([[24, 36, 12], [25, 38, 13], [60, 90, 30]])('at %i frames a second the least is half a second, rounded up', (fps, length, least) => {
    const end = 5 * fps
    const at = (frame: number): Project => follow((frame * 1000) / fps, { duration: end })
    expect(plan(at(end - least), length, fps)).toEqual([['bell', end - least, least]])
    expect(plan(at(end - least + 1), length, fps)).toEqual([])
  })

  it('a prop shorter than half a second needs room for itself only', () => {
    expect(plan(follow(4800), 6)).toEqual([['bell', 144, 6]])
    expect(plan(follow(4834), 6)).toEqual([])
  })
})

describe('generated clip bookkeeping', () => {
  const withGenerated = (): Project => {
    const base = project()
    return {
      ...base,
      clips: [
        ...base.clips,
        makeGeneratedClip({
          id: 'g1', assetId: 'a1', trackId: 'v2', startFrame: 30,
          durationFrames: 45, rule: PROP_RULE, reason: 'test'
        })
      ]
    }
  }

  it('counts only its own output', () => {
    expect(generatedCount(withGenerated(), PROP_RULE)).toBe(1)
    expect(generatedCount(withGenerated(), 'other.rule')).toBe(0)
  })

  it('clears its own output and leaves hand-made clips alone', () => {
    const cleared = clearGenerated(withGenerated(), PROP_RULE)
    expect(cleared.clips.map((c) => c.id)).toEqual(['c1'])
  })

  it('leaves another rule untouched', () => {
    const cleared = clearGenerated(withGenerated(), 'other.rule')
    expect(cleared.clips).toHaveLength(2)
  })

  it('marks provenance so the UI can explain itself', () => {
    const clip = withGenerated().clips[1]
    expect(clip.generatedBy).toEqual({ rule: PROP_RULE, reason: 'test' })
  })
})

describe('overlayTrackFor', () => {
  it('uses the topmost video track, so overlays land above the footage', () => {
    expect(overlayTrackFor(emptyProject())?.id).toBe('v2')
  })

  it('skips locked tracks', () => {
    const base = emptyProject()
    const locked = { ...base, tracks: base.tracks.map((t) => (t.id === 'v2' ? { ...t, locked: true } : t)) }
    expect(overlayTrackFor(locked)?.id).toBe('v1')
  })

  it('skips hidden tracks: an overlay there would be in neither the preview nor the export', () => {
    const base = emptyProject()
    const hidden = { ...base, tracks: base.tracks.map((t) => (t.id === 'v2' ? { ...t, hidden: true } : t)) }
    expect(overlayTrackFor(hidden)?.id).toBe('v1')
  })

  it('returns null when there is nowhere to put them', () => {
    expect(overlayTrackFor({ ...emptyProject(), tracks: [] })).toBeNull()
  })
})
