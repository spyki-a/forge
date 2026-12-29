import { beforeEach, describe, expect, it } from 'vitest'
import { handTransition } from '../src/shared/edit/recipes'
import { canSlide, latestMoment, slideMoment } from '../src/shared/edit/slide'
import { rampRate, sourceFrameAt, sourceFramesFor } from '../src/shared/render/speed'
import { REEL_RULE, clipEnd, emptyProject, type Clip, type MediaAsset, type Project } from '../src/shared/timeline'

/* Another moment of a video in the same place (shared/edit/slide.ts): what the Trimmer's Moment strip moves. */

const FILM = 420
const asset = (id: string, kind: MediaAsset['kind'], durationFrames = FILM, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/media/${id}`, name: id, kind, durationFrames, width: 1920, height: 1080, fps: 30, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 1, ...more
})
const clip = (id: string, assetId: string, start: number, duration: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'v1', start, duration, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
let project: Project
const of = (id: string, p = project): Clip => p.clips.find((c) => c.id === id)!
beforeEach(() => {
  const base = emptyProject('moments')
  project = {
    ...base,
    assets: [asset('film', 'video'), asset('other', 'video'), asset('photo', 'image'), asset('song', 'audio')],
    clips: [clip('a', 'film', 0, 60, { inPoint: 90, crop: { x: 656, y: 0, width: 608, height: 1080 }, muted: true }), clip('b', 'other', 60, 45, { inPoint: 10 }), clip('p', 'photo', 105, 60), clip('s', 'song', 0, 200, { trackId: 'a1' })]
  }
})

it('only the moment changes: the place, the length, the crop, the sound and every other clip are what they were', () => {
  const after = slideMoment(project, 'a', 212)
  expect(after).toEqual({ ...project, clips: project.clips.map((c) => (c.id === 'a' ? { ...c, inPoint: 212 } : c)) })
  expect(after.clips.slice(1).every((c, i) => c === project.clips[i + 1])).toBe(true)
})

it('where it stands already, and for a clip that is not there, the project is the same one', () => {
  expect(slideMoment(project, 'a', 90.4)).toBe(project)
  expect(slideMoment(project, 'gone', 5)).toBe(project)
  expect(slideMoment(project, 'a', Number.NaN)).toBe(project)
})

describe('it stops where the film does', () => {
  /** The last frame of its file the clip shows. */
  const lastSeen = (c: Clip): number => sourceFrameAt(c, clipEnd(c) - 1)

  it('at the first frame and at the last ones, whole frames all the way', () => {
    expect(of('a', slideMoment(project, 'a', -40)).inPoint).toBe(0)
    expect(of('a', slideMoment(project, 'a', 9999)).inPoint).toBe(FILM - 60)
    expect(of('a', slideMoment(project, 'a', 100.6)).inPoint).toBe(101)
  })

  it.each([
    ['twice as fast', { speed: 2 }, 120],
    ['half as fast', { speed: 0.5 }, 30],
    ['a ramp', { ramp: { from: 2, to: 0.5 } }, Math.ceil(60 * rampRate(2, 0.5))]
  ])('%s it goes by the frames of the file it uses, not by its length', (_name, more, uses) => {
    project = { ...project, clips: project.clips.map((c) => (c.id === 'a' ? { ...c, ...more } : c)) }
    expect(sourceFramesFor(of('a'))).toBe(uses)
    const at = of('a', slideMoment(project, 'a', 9999))
    expect(at.inPoint).toBe(FILM - uses)
    expect(at.duration).toBe(60)
    // The film's last frame is reached, to a step of the clip's own rate. (Rounded, at half speed, it is one ahead: the preview holds the last picture there.)
    expect(Math.abs(FILM - 1 - lastSeen(at))).toBeLessThanOrEqual(1)
  })

  it('under a transition into the next clip it plays on, and has the frames for that too', () => {
    const joined = handTransition(project, 'b', 'dissolve', 14)
    const under = of('a', joined)
    // The clip before was made longer by it, and nothing else was moved.
    expect([under.duration, of('b', joined).start]).toEqual([74, 60])
    expect(latestMoment(joined, under)).toBe(FILM - 74)
    const at = of('a', slideMoment(joined, 'a', 9999))
    expect(lastSeen(at)).toBe(FILM - 1)
    expect(of('b', slideMoment(joined, 'a', 9999))).toBe(of('b', joined))
  })

  it('where its picture ends, once that is known: its sound goes on for a little behind it, and an export is black there', () => {
    // 13.8 s of picture in a file of 14: 414 frames, and a frame begun is not one that is there.
    expect([latestMoment(project, of('a'), 13_800), latestMoment(project, of('a'), 13_799), latestMoment(project, of('a'), 99_000), latestMoment(project, of('a'), null)]).toEqual([354, 353, FILM - 60, FILM - 60])
    expect(of('a', slideMoment(project, 'a', 9999, 13_800)).inPoint).toBe(354)
    expect(of('a', slideMoment(project, 'a', 100, 13_800)).inPoint).toBe(100)
  })

  it('of a film no longer than the clip there is one moment, and one that stood past the end comes back into it', () => {
    project = { ...project, clips: [clip('a', 'film', 0, FILM), clip('b', 'other', 500, 60, { inPoint: 400 })] }
    expect(latestMoment(project, of('a'))).toBe(0)
    expect(slideMoment(project, 'a', 30)).toBe(project)
    expect(of('b', slideMoment(project, 'b', 401)).inPoint).toBe(FILM - 60)
  })
})

describe('whose moment is chosen by hand', () => {
  const only = (more: Partial<Clip>, assets: Partial<MediaAsset> = {}): boolean => {
    const p: Project = { ...project, assets: [asset('film', 'video', FILM, assets)], clips: [clip('a', 'film', 0, 60, { inPoint: 90, ...more })] }
    // The rule and what it holds back are one.
    expect(slideMoment(p, 'a', 5) !== p).toBe(canSlide(p, p.clips[0]))
    return canSlide(p, p.clips[0])
  }

  it('a video’s, muted or not, whoever placed it', () => {
    expect([only({}), only({ muted: true }), only({ generatedBy: { rule: 'reel.beatsync', reason: 'on the beat' } })]).toEqual([true, true, true])
    expect(canSlide(project, of('p'))).toBe(false)
    expect(canSlide(project, of('s'))).toBe(false)
  })

  it('not a frozen picture’s, not one whose sound stands on its own, nor that sound, and not a moving print’s', () => {
    expect(only({ hold: true })).toBe(false)
    expect(only({ audioDetached: true })).toBe(false)
    expect(only({ trackId: 'a1' })).toBe(false)
    expect(only({}, { cutout: { of: 'other', look: { kind: 'dots', dot: 0.01, ink: '#000000', paper: '#ffffff' } } as MediaAsset['cutout'] })).toBe(false)
  })

  it('not the talk’s of My video while it has lines; a video beside it is free', () => {
    const line = { said: { asset: 'film', from: 0, to: 900 }, layout: 'auto' } as unknown as NonNullable<Project['talk']>['lines'][number]
    const talk = (lines: (typeof line)[]): Project => ({ ...project, clips: [clip('a', 'film', 0, 60, { inPoint: 90 }), clip('b', 'other', 0, 45, { trackId: 'v2' })], talk: { lines, look: {} as never } })
    expect(['a', 'b'].map((id) => canSlide(talk([line]), of(id, talk([line]))))).toEqual([false, true])
    expect(canSlide(talk([]), of('a', talk([])))).toBe(true)
  })

  it('a silent piece of a reel is free, though it is of the talk’s own film and on its track; switched on it is talk', () => {
    const line = { said: { asset: 'film', from: 0, to: 900 }, layout: 'auto' } as unknown as NonNullable<Project['talk']>['lines'][number]
    const free = (more: Partial<Clip>): boolean[] => {
      const piece = clip('piece', 'film', 60, 30, { inPoint: 200, generatedBy: { rule: REEL_RULE, reason: 'on the beat' }, ...more })
      const p: Project = { ...project, clips: [clip('a', 'film', 0, 60, { inPoint: 90 }), piece], talk: { lines: [line], look: {} as never } }
      return p.clips.map((c) => canSlide(p, c))
    }
    expect(free({ muted: true })).toEqual([false, true])
    expect(free({})).toEqual([false, false])
  })
})
