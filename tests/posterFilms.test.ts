import { describe, expect, it } from 'vitest'
import type { FilmStretch } from '@shared/cutout'
import type { PrintedFile } from '@shared/cutoutCalls'
import { momentsOf } from '@shared/cutoutFilm'
import { planPosters, readyRows, type MadeRow } from '@shared/posters/build'
import { withBegin } from '@shared/posters/change'
import { dressPosters, dressPrints, type DressSetting } from '@shared/posters/dress'
import { filmsNeeded, sameFrames, typedUnder, withFilms, type FilmNeed } from '@shared/posters/films'
import { inputsOf } from '@shared/posters/inputs'
import { layPosters, NOT_PRINTED } from '@shared/posters/lay'
import { fillPicks, placeRow, type PosterSetting } from '@shared/posters/pick'
import { stretchOf, withBegins } from '@shared/posters/pictures'
import { savedPosters } from '@shared/posters/saved'
import type { PosterPick } from '@shared/posters/types'
import { linesOf } from '@shared/posters/words'
import { splitClip, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { LOOKS, measure, SQUARE, TALL, WIDE } from './fixtures/posters'
import { filesFor, frozen, newId, of, part, printed, project, settingFor } from './fixtures/posters/laid'

/*
 * Videos as the pictures of posters: laid first, then asked which frames of
 * them are seen, then printed (posters/films.ts). The person is the made-up
 * bust of the fixtures; no file is read here.
 */
const LINES = ['The light was perfect', 'She said yes', 'We opened our cafe in March']
const TALK: MediaAsset = { id: 'bust-talk', path: '/films/talk.mp4', name: 'talk.mp4', kind: 'video', durationFrames: 1800, width: 1200, height: 1500, fps: 30, hasVideo: true, hasAudio: true, size: 9000 }
const pick = (i: number, design: string, from: number, more: Partial<PosterPick> = {}): PosterPick => ({ id: `l${i}`, design, pictures: [{ asset: TALK.id, from }], own: ['pictures', 'design'], ...more })

const film = (more: Parameters<typeof project>[1] & { picks?: PosterPick[] } = {}): Project => {
  const p = project(LINES.join('\n'), { photos: [], ...more })
  return { ...p, assets: [...p.assets, TALK], posters: { ...p.posters!, lines: more.picks ?? [pick(0, 'disc.0', 2), pick(1, 'over.1', 7.5), pick(2, 'behind.0', 12)] } }
}
const setting = (p: Project): PosterSetting => settingFor(p)
const rows = (p: Project): MadeRow[] => {
  const got = readyRows(linesOf(p.posters!.words), p.posters!.lines, setting(p), undefined, { project: p })
  expect(got.problem).toBeNull()
  return got.rows as MadeRow[]
}
/** Main's answer: every print there is, named by what it is asked for. */
const filmed = (needs: readonly FilmNeed[]): Map<string, PrintedFile> =>
  new Map(needs.map(({ want }) => {
    const { path, width, height } = [...printed([want]).values()][0]
    const name = path.replace('.png', '')
    return [want.key, { path: `${name}.mp4`, matte: `${name}.matte.mp4`, width, height, size: 700, frames: want.film.runs[0].frames }]
  }))
const build = (p: Project): { project: Project; needs: FilmNeed[]; laid: Project } => {
  const all = rows(p)
  const laid = layPosters(frozen(p), all, filesFor(all.map((row) => ({ ...row, poster: { ...row.poster, prints: row.poster.prints.filter((want) => 'prop' in want.picture) } }))), { newId })
  expect(laid.done, laid.note).toBe(true)
  const needs = filmsNeeded(laid.project, typedUnder(laid.project))
  return { project: withFilms(frozen(laid.project), needs, filmed(needs), newId), needs, laid: laid.project }
}
const picture = (p: Project, line: string): Clip => part(p, line, 'picture')
const assetOf = (p: Project, c: Clip): MediaAsset => p.assets.find((a) => a.id === c.assetId)!
const moments = (p: Project, c: Clip): number[] => momentsOf(assetOf(p, c).cutout!.film!).slice(c.inPoint, c.inPoint + c.duration)
const changed = (p: Project, c: Clip, to: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((one) => (one.id === c.id ? { ...one, ...to } : one)) })
const again = (p: Project): FilmNeed[] => filmsNeeded(p, typedUnder(p))

describe('a Build with videos', () => {
  it('is laid without them, and then asks for the frames each poster shows: from where its picture begins, for as long as it stands', () => {
    const { project: p, needs, laid } = build(film())
    // Until then its place has no file, and nothing is refused for it.
    expect(assetOf(laid, picture(laid, 'l0'))).toMatchObject({ path: '', kind: 'video', library: true, cutout: { of: TALK.id, cut: 'subject' } })
    expect(needs).toHaveLength(3)
    for (const [i, from] of [2, 7.5, 12].entries()) {
      const clip = picture(p, `l${i}`)
      expect(needs[i].want).toMatchObject({ picture: { asset: TALK.id }, film: { fps: 30, runs: [{ at: from, frames: clip.duration }] } })
      const asset = assetOf(p, clip)
      expect(asset).toMatchObject({ kind: 'video', fps: 30, hasVideo: true, hasAudio: false, durationFrames: clip.duration, name: 'talk.mp4 (printed dots)' })
      expect([asset.path.endsWith('.mp4'), asset.matte?.endsWith('.matte.mp4'), clip.inPoint]).toEqual([true, true, 0])
      expect(moments(p, clip)[0]).toBe(from)
    }
    // Of what stood for them meanwhile nothing is left, and one who asks again is answered with nothing.
    expect(p.assets.filter((a) => a.path === '' && a.kind === 'video')).toEqual([])
    expect(again(p)).toEqual([])
  })

  it('each film is as large as it stands and even on both sides, in every shape of video', () => {
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const { want } of build(film({ canvas })).needs) {
        expect([want.width % 2, want.height % 2, Math.max(want.width, want.height) <= 2048]).toEqual([0, 0, true])
        expect(Math.abs(want.width - want.shown)).toBeLessThanOrEqual(2)
        expect(want.side).toBe(1080)
      }
    }
  })

  it('a second Build has nothing to do and nothing to print; one line changed makes that one', () => {
    const { project: p } = build(film())
    expect(planPosters(p, rows(p)).problem).toBe('Nothing has changed since the last Build.')
    const next: Project = { ...p, posters: { ...p.posters!, lines: p.posters!.lines.map((one) => (one.id === 'l1' ? withBegin(one, TALK.id, 20) : one)) } }
    const plan = planPosters(next, rows(next))
    expect([plan.problem, plan.rows]).toEqual([null, ['keep', 'make', 'keep']])
    const made = build(next)
    expect(made.needs.map(({ want }) => want.film.runs[0].at)).toEqual([20])
    for (const line of ['l0', 'l2']) expect(assetOf(made.project, picture(made.project, line)), line).toEqual(assetOf(p, picture(p, line)))
  })

  it('a photo that is not printed still stops it: only of a video there is none yet', () => {
    const p = film({ photos: ['bust'], picks: [{ id: 'l0', design: 'disc.0', pictures: [{ asset: 'bust' }], own: ['pictures', 'design'] }, pick(1, 'over.1', 7.5), pick(2, 'behind.0', 12)] })
    expect(layPosters(p, rows(p), { prints: new Map(), props: new Map() }, { newId })).toMatchObject({ done: false, note: NOT_PRINTED })
  })

  it('the picture and its outline are of one part of the video whatever the design, and three at once are three', () => {
    const p = film({ picks: [pick(0, 'three.0', 2, { pictures: [{ asset: TALK.id, from: 2 }, { asset: 'bust', from: undefined as never }] }), pick(1, 'over.1', 3), pick(2, 'behind.0', 4)] })
    const with_ = { ...p, assets: [...p.assets, { ...TALK, id: 'bust', kind: 'image' as const, fps: null, path: '/photos/bust.jpg' }] }
    const lines = with_.posters!.lines.map((one) => (one.id === 'l0' ? { ...one, pictures: [{ asset: TALK.id, from: 2 }, { asset: 'bust' }] } : one))
    const ready: Project = { ...with_, posters: { ...with_.posters!, lines } }
    const all = rows(ready)
    const laid = layPosters(ready, all, { prints: printed(all.flatMap((r) => r.poster.prints).filter((w) => 'asset' in w.picture && w.picture.asset === 'bust')), props: new Map() }, { newId })
    expect(laid.done, laid.note).toBe(true)
    expect(of(laid.project, 'l0').filter((c) => c.poster!.part === 'picture').map((c) => assetOf(laid.project, c).kind)).toEqual(['video', 'image'])
    expect(filmsNeeded(laid.project, typedUnder(laid.project)).filter(({ clip }) => laid.project.clips.find((c) => c.id === clip)!.poster!.line === 'l0')).toHaveLength(1)
  })
})

describe('what a hand did to one', () => {
  const { project: p } = build(film())
  const was = picture(p, 'l0')

  it('a crop, a move, a cut in two and a trim ask for nothing', () => {
    expect(again(changed(p, was, { start: was.start + 9, crop: { x: 100, y: 0, width: 400, height: 500 } }))).toEqual([])
    expect(again(changed(p, was, { start: was.start + 9, inPoint: 9, duration: was.duration - 9 }))).toEqual([])
    const [left, right] = splitClip(was, was.start + 20)!
    expect(again({ ...p, clips: p.clips.flatMap((c) => (c === was ? [left, right] : [c])) })).toEqual([])
  })

  it('made longer and cut in two behind the end of its print, the second half goes on from there', () => {
    const long = { ...was, duration: was.duration + 60 }
    const [left, right] = splitClip(long, was.start + was.duration + 15)!
    const needs = again({ ...p, clips: p.clips.flatMap((c) => (c === was ? [left, right] : [c])) })
    const [first] = momentsOf(assetOf(p, was).cutout!.film!)
    expect(needs.map(({ want }) => [Math.round((want.film.runs[0].at - first) * 30), want.film.runs[0].frames])).toEqual([[0, was.duration + 15], [was.duration + 15, 45]])
  })

  it('made longer it is printed for all of it, from what it began with, and keeps its crop and its place', () => {
    // A little was cut off its front first.
    const q = changed(p, was, { inPoint: 6, duration: was.duration + 40, crop: { x: 100, y: 50, width: 400, height: 500 }, transform: { ...was.transform, x: 0.3 } })
    const needs = again(q)
    expect(needs).toHaveLength(1)
    const [run] = needs[0].want.film.runs
    expect([run.at, run.frames]).toEqual([momentsOf(assetOf(p, was).cutout!.film!)[6], was.duration + 40])
    const next = withFilms(q, needs, filmed(needs), newId)
    const now = picture(next, 'l0')
    expect(now).toMatchObject({ inPoint: 0, duration: was.duration + 40, transform: { x: 0.3 } })
    // Cropped it stands larger, so it is made larger; the crop is the same part of it.
    const by = needs[0].want.width / assetOf(p, was).width!
    expect(by).toBeGreaterThan(1.5)
    for (const [key, had] of [['x', 100], ['y', 50], ['width', 400], ['height', 500]] as const) expect(Math.abs(now.crop![key] - had * by), key).toBeLessThan(1.5)
    expect(moments(next, now)).toHaveLength(was.duration + 40)
    expect(next.assets.some((a) => a.id === was.assetId)).toBe(false)
    expect(again(next)).toEqual([])
  })

  it('one that a hand made slower, faster or froze is left alone, and so is one whose video is not here', () => {
    const long = { duration: was.duration + 40 }
    for (const by of [{ speed: 0.5 }, { ramp: { from: 1, to: 2 } }, { hold: true as const }]) expect(again(changed(p, was, { ...long, ...by }))).toEqual([])
    const away = changed({ ...p, assets: p.assets.map((a) => (a.id === TALK.id ? { ...a, offline: true } : a)) }, was, long)
    expect(again(away)).toEqual([])
  })

  it('and no print is longer than one may be', () => {
    const [need] = again(changed(p, was, { duration: 40 * 30 }))
    expect(need.want.film.runs[0].frames).toBe(900)
    const next = withFilms(changed(p, was, { duration: 40 * 30 }), [need], filmed([need]), newId)
    expect(again(next)).toEqual([])
  })
})

describe('another look on a film', () => {
  it('is the same frames in other colours, with its outline, and the hand’s crop on it', () => {
    const { project: built } = build(film())
    const was = picture(built, 'l0')
    const p = changed(built, was, { crop: { x: 100, y: 0, width: 400, height: 500 } })
    const how: DressSetting = { canvas: p.settings, measure, known: setting(p).known }
    const wants = dressPrints(p, LOOKS[1], how)
    expect(wants.map((want) => want.film?.runs[0].at)).toEqual([2, 7.5, 12])
    expect(wants[0].look.ink).toBe(LOOKS[1].ink)
    const files = filmed(wants.map((want) => ({ clip: '', want: { ...want, film: want.film! } })))
    const got = dressPosters(p, LOOKS[1], how, files, newId)!
    const now = picture(got.project, 'l0')
    expect(assetOf(got.project, now)).toMatchObject({ kind: 'video', matte: expect.stringMatching(/\.matte\.mp4$/), cutout: { of: TALK.id, film: assetOf(p, was).cutout!.film, look: { ink: LOOKS[1].ink } } })
    expect(now.crop).toEqual({ x: 100, y: 0, width: 400, height: 500 })
    expect(again(got.project)).toEqual([])
    // One that is not printed yet keeps all of them as they are.
    expect(dressPosters(p, LOOKS[1], how, new Map([...files].slice(1)), newId)).toBeNull()
  })
})

describe('which frames are the same', () => {
  const of30 = (...runs: FilmStretch['runs']): FilmStretch => ({ fps: 30, runs })
  it('does not ask how they are cut into runs, and takes half a frame for none', () => {
    const whole = of30({ at: 2, frames: 90 })
    expect(sameFrames(whole, of30({ at: 2, frames: 40 }, { at: 2 + 40 / 30, frames: 50 }))).toBe(true)
    expect(sameFrames(whole, of30({ at: 2 + 0.4 / 30, frames: 90 }))).toBe(true)
    expect(sameFrames(whole, of30({ at: 2 + 0.6 / 30, frames: 90 }))).toBe(false)
    expect(sameFrames(whole, of30({ at: 2, frames: 89 }))).toBe(false)
    expect(sameFrames(whole, of30({ at: 2, frames: 90, speed: 1.1 }))).toBe(false)
    expect(sameFrames(whole, { fps: 60, runs: whole.runs })).toBe(false)
  })
})

describe('where a video begins', () => {
  const twelve = (asset: string): number | null => (asset === 'talk' ? 12 : null)
  const lines = (...pictures: PosterPick['pictures'][]): PosterPick[] => pictures.map((p, i) => ({ id: `l${i}`, ...(p ? { pictures: p } : {}) }))
  const begins = (picks: readonly PosterPick[]): unknown[] => picks.flatMap((p) => (p.pictures ?? []).map((one) => ('asset' in one ? one.from : 'prop')))

  it('goes on where the last line that shows it ended, and never so late that the video is over first', () => {
    const talk = [{ asset: 'talk' }]
    const picks = withBegins(lines(talk, [{ asset: 'photo' }], talk, [{ prop: 'ring' }], talk, talk), twelve, () => 3.5)
    expect(begins(picks)).toEqual([0, undefined, 3.5, 'prop', 7, 8.5])
    // Shorter than its poster: from its first picture on.
    expect(begins(withBegins(lines(talk), () => 2, () => 3.5))).toEqual([0])
  })

  it('leaves what is said as it is, goes on from there, and hands back the very same picks when nothing lacked it', () => {
    const picks = lines([{ asset: 'talk', from: 5 }], [{ asset: 'talk' }])
    const got = withBegins(picks, twelve, () => 3)
    expect(begins(got)).toEqual([5, 8])
    expect(got[0]).toBe(picks[0])
    expect(withBegins(got, twelve, () => 3)).toBe(got)
    expect(withBegins(lines([{ asset: 'photo' }]), twelve, () => 3)[0].pictures).toEqual([{ asset: 'photo' }])
  })

  it('is one of a poster’s inputs, is saved with the project, and a photo’s string is what it always was', () => {
    const at = (from?: number): PosterPick => ({ id: 'l0', pictures: [from === undefined ? { asset: 'talk' } : { asset: 'talk', from }] })
    expect(inputsOf('She said yes', at(2), TALL)).not.toBe(inputsOf('She said yes', at(3), TALL))
    expect(inputsOf('She said yes', at(), TALL)).toBe('["She said yes",{"from":2,"count":1},[{"asset":"talk"}],null,null,0.563]')
    // Whatever order a file has it in.
    expect(inputsOf('She said yes', { id: 'l0', pictures: [{ from: 2, asset: 'talk' }] }, TALL)).toBe(inputsOf('She said yes', at(2), TALL))
    const saved = (from: unknown): unknown => savedPosters({ words: 'She said yes', lines: [{ id: 'l0', pictures: [{ asset: 'talk', from }] }] }, (id): id is string => typeof id === 'string')!.lines[0].pictures
    expect([saved(2.5), saved(-1), saved('2'), saved(Infinity), saved(90_000)]).toEqual([[{ asset: 'talk', from: 2.5 }], ...Array(4).fill([{ asset: 'talk' }])])
  })

  it('by hand it is a choice of the person’s own, and no picture of another line is touched', () => {
    const one: PosterPick = { id: 'l0', design: 'disc.0', pictures: [{ asset: 'talk', from: 0 }] }
    expect(withBegin(one, 'talk', 4.00049)).toEqual({ ...one, pictures: [{ asset: 'talk', from: 4 }], own: ['pictures'] })
    expect(withBegin(one, 'talk', 0)).toBe(one)
    expect(withBegin(one, 'other', 4)).toBe(one)
    expect(withBegin(one, 'talk', -3)).toBe(one)
    expect(stretchOf({ asset: 'talk', from: 4 }, 30, 45).runs).toEqual([{ at: 4, frames: 900 }])
  })
})

describe('the list it is chosen in', () => {
  it('one video is not on posters beside each other by itself, wherever each begins', () => {
    const p = film({ picks: [pick(0, 'disc.0', 2), { id: 'l1' }, { id: 'l2' }] })
    const picks = fillPicks(LINES, p.posters!.lines, { ...setting(p), photos: [TALK.id] })
    expect(picks.slice(1).flatMap((one) => one.pictures ?? []).some((one) => 'asset' in one && one.asset === TALK.id)).toBe(false)
    expect(placeRow(LINES[0], picks[0], setting(p)).ok).toBe(true)
  })
})
