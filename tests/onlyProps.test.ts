import { describe, expect, it } from 'vitest'
import { withPropSounds } from '@shared/edit/propSounds'
import { loudnessLine, outputSummary } from '@shared/project/outputSummary'
import { hearsOnlyProps } from '@shared/render/audibility'
import { buildRenderPlan, type RenderPlan, type RenderRequest } from '@shared/render/plan'
import { emptyProject, isPropSound, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'

/*
 * A film in which only the sounds of props are heard (render/audibility.ts
 * `onlyPropsHeard`) is made louder up to the project's loudness only as far as
 * nothing squashes them: they are short and far apart, and brought all the way
 * there the limiter held them down by 8 dB and more. What is heard in
 * the file is tests/integration/propSounds.int.test.ts, what the job runs is
 * tests/mixLoudness.test.ts.
 */

const APP = '/Applications/3dit.app/Contents/Resources/assets'
const asset = (id: string, over: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: `/v/${id}.mov`, name: id, kind: 'video', durationFrames: 3000, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10, ...over
})
const clip = (id: string, trackId: string, start: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId: id, trackId, start, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})
const ASSETS = [
  asset('camera', { path: `${APP}/app_props/camera.png`, kind: 'image', fps: null, hasAudio: false, library: true }),
  asset('talk'),
  asset('song', { path: '/m/song.mp3', kind: 'audio', hasVideo: false }),
  asset('meme', { path: `${APP}/sfx/boing.wav`, kind: 'audio', hasVideo: false, library: true }),
  asset('sticker', { path: `${APP}/stickers/clap.mp4`, library: true, matte: `${APP}/stickers/clap-matte.mp4` })
]
/** Two cameras with their sounds, at 30 and 200, and whatever else a case has. */
const film = (more: Clip[] = [], change: (p: Project) => Project = (p) => p): Project => {
  const empty = emptyProject()
  const props = [clip('c1', 'v1', 30, { assetId: 'camera' }), clip('c2', 'v1', 200, { assetId: 'camera' })]
  const p = withPropSounds({ ...empty, assets: ASSETS, clips: [...props, ...more] }, ['c1', 'c2'])
  expect(p.clips.filter(isPropSound)).toHaveLength(2)
  return change(p)
}
const plan = (project: Project, over: Partial<RenderRequest> = {}): RenderPlan => buildRenderPlan({ project, outputPath: '/out.mp4', ...over })
/** What stands on the finished mix, after the clips are put together. */
const onTheMix = ({ args }: RenderPlan): string => args[args.indexOf('-filter_complex') + 1].split(';').at(-1)!
const LIFTS = /loudnorm|alimiter|dB/

describe('the export of a film with nothing but props’ sounds in it', () => {
  it('is listened to and takes the gain main found; and with none it is left as it is, for a single pass would flatten them', () => {
    const measured = plan(film(), { mixGain: 6 })
    expect([measured.onlyProps, measured.measure === null]).toEqual([true, false])
    expect(onTheMix(measured)).toContain('volume=6.00dB')
    for (const mixGain of [undefined, null]) expect(onTheMix(plan(film(), { mixGain }))).not.toMatch(LIFTS)
    // Its sounds are in it all the same.
    expect(plan(film()).args.filter((a) => a.endsWith('shutter.wav'))).toHaveLength(2)
  })

  it.each<[string, Clip[]]>([
    ['a talk', [clip('talk', 'v1', 400)]],
    ['a song', [clip('song', 'a1', 0)]],
    ['a sound of the Library’s', [clip('meme', 'a1', 0)]],
    ['a sticker’s own sound', [clip('sticker', 'v2', 0)]],
    ['a graphic’s sound', [clip('meme', 'a1', 0, { forGraphic: 'c1', generatedBy: { rule: 'clips.graphic', reason: 'tick' } })]]
  ])('with %s heard as well it is put on its loudness, as ever', (_what, more) => {
    const measured = plan(film(more), { mixGain: 6 })
    expect([measured.onlyProps, measured.measure === null]).toEqual([false, false])
    expect(onTheMix(measured)).toContain('volume=6.00dB')
    // Not measured, the single pass; measured and silent, nothing.
    expect(onTheMix(plan(film(more)))).toContain('loudnorm=')
    expect(onTheMix(plan(film(more), { mixGain: null }))).not.toMatch(LIFTS)
  })

  it('a part of a film with nothing else in it takes the gain main found, and no other', () => {
    const part = film([clip('talk', 'v1', 400)])
    const range = { start: 0, end: 290 }
    expect(plan(part, { range }).onlyProps).toBe(true)
    expect(onTheMix(plan(part, { range }))).not.toMatch(LIFTS)
    expect(onTheMix(plan(part, { range, mixGain: 6 }))).toContain('volume=6.00dB')
  })
})

describe('what the window says of its loudness', () => {
  const on = (trackId: string, over: Partial<Track>) => (p: Project): Project => ({ ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, ...over } : t)) })
  const lane = (p: Project): string => p.clips.find(isPropSound)!.trackId
  const alone = { ...film().clips.find(isPropSound)!, id: 'copied', start: 500, forGraphic: undefined }
  const FILMS: [what: string, project: Project, onlyProps: boolean][] = [
    ['only props', film(), true],
    ['one of them copied alone', film([{ ...alone, trackId: 'a1', assetId: 'song' }]), true],
    ['a talk', film([clip('talk', 'v1', 400)]), false],
    ['a muted talk', film([clip('talk', 'v1', 400, { muted: true })]), true],
    ['a talk whose sound was lifted off', film([clip('talk', 'v1', 400, { audioDetached: true })]), true],
    ['a talk on a ramp', film([clip('talk', 'v1', 400, { ramp: { from: 1, to: 2 } })]), true],
    ['a talk turned all the way down', film([clip('talk', 'v1', 400, { volume: 0 })]), true],
    ['a talk brought up by a drawn line', film([clip('talk', 'v1', 400, { volume: 0, keyframes: { volume: [{ frame: 0, value: 1 }] } })]), false],
    ['a talk on a muted track', film([clip('talk', 'v2', 400)], on('v2', { muted: true })), true],
    ['a talk on a hidden track', film([clip('talk', 'v2', 400)], on('v2', { hidden: true })), true],
    ['a song', film([clip('song', 'a1', 0)]), false],
    ['a muted song', film([clip('song', 'a1', 0, { muted: true })]), true],
    ['a song, and the props’ track soloed', film([clip('song', 'a1', 0)], (p) => on(lane(p), { solo: true })(p)), true],
    ['a song, and its own track soloed', film([clip('song', 'a1', 0)], on('a1', { solo: true })), false],
    ['nothing heard at all', film([], (p) => on(lane(p), { muted: true })(p)), false],
    ['no prop at all', { ...film(), clips: [clip('talk', 'v1', 400)] }, false]
  ]

  it.each(FILMS)('goes by what the export hears: %s', (_what, project, onlyProps) => {
    expect([hearsOnlyProps(project), plan(project).onlyProps]).toEqual([onlyProps, onlyProps])
  })

  it('and promises no number the file may not have', () => {
    const talk = film([clip('talk', 'v1', 400)])
    expect([outputSummary(talk), loudnessLine(talk)]).toEqual(['30 fps · -14 LUFS · captions on', 'Every export measured to -14 LUFS, so one is as loud as the next.'])
    for (const line of [outputSummary(film()), loudnessLine(film())]) expect(line).toMatch(/up to -14 LUFS/)
    expect(loudnessLine(film())).not.toMatch(/as loud as the next/)
    const off = (p: Project): Project => ({ ...p, settings: { ...p.settings, loudness: undefined } })
    for (const say of [outputSummary, loudnessLine]) expect(say(off(film()))).toBe(say(off(talk)))
  })
})
