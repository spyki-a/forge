import { describe, expect, it } from 'vitest'
import { dressPosters, dressPrints, type DressSetting, type Dressed } from '@shared/posters/dress'
import { LOOKS as SETS } from '@shared/posters/looks'
import { planPosters, readyRows } from '@shared/posters/build'
import { fillPicks, offersFor, placeRow } from '@shared/posters/pick'
import { colourOf } from '@shared/posters/place'
import type { PosterLook } from '@shared/posters/types'
import { layoutText } from '@shared/render/textLayout'
import type { Clip, Project } from '@shared/timeline'
import { LOOK, LOOKS, measure, settingOf, SQUARE, TALL, WIDE } from './fixtures/posters'
import { frozen, IDS, laid, LINES, newId, of, part, printed, project, settingFor, WORDS } from './fixtures/posters/laid'

/*
 * Another look on posters that are on the timeline (dress.ts): the colours, the
 * dots and the big word's letters of all of them at once, and nothing of what
 * was changed by hand.
 */
const setting = (p: Project): DressSetting => ({ canvas: p.settings, measure, known: settingFor(p).known })
const dressed = (p: Project, to: PosterLook): Dressed => dressPosters(frozen(p), to, setting(p), printed(dressPrints(p, to, setting(p))), newId)!
const [PRINT, COBALT, GARDEN] = LOOKS
const typed = { ...PRINT, letters: 'typed' as const }

/** What is seen of a poster's clip: not its id, nor how often it was drawn. */
const seen = (p: Project, line: string): unknown[] =>
  of(p, line).map(({ text, solid, transform, start, duration, transitionIn, assetId, poster }) => ({
    text: text && { ...text, version: 0 }, solid: solid && { ...solid, version: 0 }, transform, start, duration, transitionIn, role: poster!.role, edge: poster!.edge,
    look: p.assets.find((a) => a.id === assetId)!.cutout
  }))
const changed = (p: Project, clip: Clip, to: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c === clip ? { ...c, ...to } : c)) })

describe('another look on every poster', () => {
  it('gives the posters a Build in that look would have laid, at every shape', () => {
    let letters = 0
    for (const canvas of [TALL, SQUARE, WIDE]) {
      const p = laid(project(WORDS, { canvas }))
      for (const to of [COBALT, GARDEN, { ...GARDEN, dot: 0.015 }, typed, { ...COBALT, dot: 0.009, letters: 'typed' as const }]) {
        // the same picks, laid in the other look from the start
        const fresh = laid({ ...project(WORDS, { canvas }), posters: { ...p.posters!, look: to, lines: p.posters!.lines.map(({ built: _, ...pick }) => ({ ...pick, own: ['design', 'pictures'] })) } })
        const { project: q } = dressed(p, to)
        expect(q.posters!.look).toBe(to)
        for (const id of IDS) {
          // letters that are wider may ask for other rows, and then a poster keeps its own
          if (to.letters === 'typed' && of(q, id).length !== of(fresh, id).length) continue
          if (to.letters === 'typed') letters++
          expect(seen(q, id), `${canvas.width}x${canvas.height} ${id}`).toEqual(seen(fresh, id))
        }
      }
    }
    expect(letters).toBeGreaterThan(20)
  })

  it('and back again gives what there was, in a list of every kind of line', () => {
    const words = [...LINES, 'No monthly fee', '50% off till Sunday', '“He cried before she did”', 'Good light is free. Good timing is not.', 'Your whole shop on one screen', 'Book your date before June']
    const p = laid(project(words.join('\n')))
    for (const to of [COBALT, GARDEN, typed]) {
      const there = dressed(p, to).project
      const back = dressed(there, PRINT).project
      for (const [i, line] of words.entries()) expect(seen(back, `l${i}`), line).toEqual(seen(p, `l${i}`))
      expect(back.assets).toHaveLength(p.assets.length)
    }
  })

  it('a word that needs a line round it in one look has it there and in no other, unless it was changed by hand', () => {
    const base = project('We are called 3dit', { photos: ['bust-1'] })
    const p = laid({ ...base, posters: { ...base.posters!, lines: [{ id: 'l0', design: 'front.2', pictures: [{ asset: 'bust-1' }], own: ['design', 'pictures'] }] } })
    const big = (q: Project): Clip => of(q, 'l0').find((c) => c.poster!.part === 'big')!
    expect(big(p).poster!.design).toBe('front.2')
    expect([big(p).text!.stroke, big(p).poster!.edge]).toEqual([0, undefined])
    const blue = dressed(p, COBALT).project
    expect(big(blue).text).toMatchObject({ stroke: 0.09, color: colourOf(COBALT, 'accent'), strokeColor: colourOf(COBALT, 'paper') })
    expect(big(blue).poster).toMatchObject({ edge: 'paper', role: 'accent' })
    const green = dressed(blue, GARDEN).project
    expect(big(green).text!.strokeColor).toBe(colourOf(GARDEN, 'paper'))
    expect(seen(dressed(green, PRINT).project, 'l0')).toEqual(seen(p, 'l0'))
    // made narrower by hand: the width stays, and the line takes the new paper
    const own = dressed(changed(blue, big(blue), { text: { ...big(blue).text!, stroke: 0.05 } }), GARDEN).project
    expect(big(own).text).toMatchObject({ stroke: 0.05, strokeColor: colourOf(GARDEN, 'paper') })
  })

  it('leaves every line its design: one more line typed afterwards changes no other, and Build makes only that one', () => {
    const lines = [...LINES, 'We photograph celebrations', 'The morning preparations', 'Every couple tells me they look awkward in photographs', 'Photographers']
    let held = 0
    for (const canvas of [TALL, SQUARE, WIDE]) {
      for (const [from, to] of [[PRINT, typed], [typed, PRINT]]) {
        const p = laid({ ...project(lines.join('\n'), { canvas }), posters: { ...project(lines.join('\n')).posters!, look: from } })
        const { project: q } = dressed(p, to)
        const words = [...lines, 'See you there']
        const followed = [...q.posters!.lines, { id: 'new' }]
        const picks = fillPicks(words, followed, settingFor(q))
        expect(picks.slice(0, -1).every((pick, i) => pick === followed[i]), `${canvas.width}x${canvas.height} ${to.letters}`).toBe(true)
        const { rows, problem } = readyRows(words, picks, settingFor(q))
        expect(problem).toBeNull()
        expect(planPosters(q, rows).rows).toEqual([...lines.map(() => 'keep'), 'make'])
        // the row shows, and Make this poster again lays, what stands on the timeline
        for (const [i, row] of rows.slice(0, -1).entries()) {
          const fits = placeRow(row.line, { ...row.pick, built: undefined }, settingFor(q))
          if (fits.ok) continue
          held++
          const big = of(q, followed[i].id).find((c) => c.poster!.part === 'big')!
          const shown = row.poster.parts.find((part) => part.part === 'big')!
          expect([shown.transform, shown.text!.font, shown.text!.size]).toEqual([big.transform, big.text!.font, big.text!.size])
          expect(offersFor(row.line, row.pick, settingFor(q)).find((o) => o.design === row.pick.design)!.ok).toBe(true)
          // another time is no other design
          expect(placeRow(row.line, { ...row.pick, seconds: 4 }, settingFor(q)).ok).toBe(true)
        }
      }
    }
    expect(held).toBeGreaterThan(0)
  })

  it('and a big word chosen by hand still gives a poster a design where it is the big one', () => {
    const line = 'Weddings end. Photos stay.'
    const p = laid(project(line, { photos: [] }))
    const [pick] = p.posters!.lines
    expect(pick.design).toMatch(/^halves/)
    // the very word the row marked, pressed: the inputs are the same, and the wish is not
    const [next] = fillPicks([line], [{ ...pick, own: ['big'] }], settingFor(p))
    expect(next.design).not.toMatch(/^halves/)
    expect(placeRow(line, next, settingFor(p)).ok).toBe(true)
  })

  it('names what is to be drawn again, and moves every picture of it to its new number', () => {
    const p = laid(project(WORDS))
    const { project: q, solidClipIds, textClipIds } = dressed(p, GARDEN)
    for (const [i, c] of q.clips.entries()) {
      const was = p.clips[i]
      if (c.solid) expect(solidClipIds.includes(c.id)).toBe(c.solid.version === was.solid!.version + 1)
      if (c.text) expect(textClipIds.includes(c.id)).toBe(c.text.version === was.text!.version + 1)
      if (!solidClipIds.includes(c.id) && !textClipIds.includes(c.id) && c.assetId === was.assetId) expect(c).toBe(was)
    }
    expect(solidClipIds).toHaveLength(p.clips.filter((c) => c.solid).length)
    // the same look changes nothing
    const same = dressed(p, { ...PRINT })
    expect([same.solidClipIds, same.textClipIds, same.project.clips.every((c, i) => c === p.clips[i])]).toEqual([[], [], true])
    expect(dressPrints(p, { ...PRINT }, setting(p))).toEqual([])
  })

  it('prints every picture first, and changes nothing while one of them is missing; the old prints leave, the photos stay', () => {
    const p = laid(project(WORDS))
    const wants = dressPrints(p, GARDEN, setting(p))
    expect(wants).toHaveLength(p.assets.filter((a) => a.cutout).length)
    expect(wants.every((w) => 'asset' in w.picture && w.look.ink === GARDEN.ink && w.side === 1080)).toBe(true)
    expect(dressPosters(p, GARDEN, setting(p), printed(wants.slice(1)), newId)).toBeNull()
    const { project: q } = dressed(p, GARDEN)
    const old = new Set(p.assets.filter((a) => a.cutout).map((a) => a.id))
    expect(q.assets.some((a) => old.has(a.id))).toBe(false)
    expect(q.assets.filter((a) => !a.cutout).map((a) => a.id).sort()).toEqual(p.assets.filter((a) => !a.cutout).map((a) => a.id).sort())
  })
})

describe('what was changed by hand stays', () => {
  it('a colour of their own, on a ground, on a word and in a print; and what they did not change is changed', () => {
    let p = laid(project(WORDS))
    p = changed(p, part(p, 'l1', 'ground'), { solid: { ...part(p, 'l1', 'ground').solid!, color: '#123456' } })
    p = changed(p, part(p, 'l1', 'big'), { text: { ...part(p, 'l1', 'big').text!, color: '#ABCDEF' } })
    const print = p.assets.find((a) => a.id === part(p, 'l1', 'picture').assetId)!
    p = { ...p, assets: p.assets.map((a) => (a === print ? { ...a, cutout: { ...a.cutout!, look: { ...a.cutout!.look, ink: '#00ff00', dot: 0.02 } } } : a)) }
    const { project: q } = dressed(p, { ...GARDEN, dot: 0.009 })
    expect(part(q, 'l1', 'ground').solid!.color).toBe('#123456')
    expect(part(q, 'l1', 'big').text!.color).toBe('#ABCDEF')
    const now = q.assets.find((a) => a.id === part(q, 'l1', 'picture').assetId)!.cutout!.look
    expect(now).toMatchObject({ ink: '#00ff00', dot: 0.02, paper: colourOf(GARDEN, 'light') })
    expect(part(q, 'l1', 'lead').text!.color).toBe(colourOf(GARDEN, part(q, 'l1', 'lead').poster!.role!))
  })

  it('a part moved, turned or made larger keeps its place in the other letters, and a part taken away gives its place to no other', () => {
    let p = laid(project(WORDS))
    const moved = { ...part(p, 'l0', 'big').transform, x: 0.31, rotation: 5 }
    p = changed(p, part(p, 'l0', 'big'), { transform: moved })
    const shapes = of(p, 'l3').filter((c) => c.poster!.part === 'over')
    expect(shapes.length).toBe(2)
    p = { ...p, clips: p.clips.filter((c) => c !== shapes[0]) }
    const { project: q } = dressed(p, typed)
    expect(part(q, 'l0', 'big').transform).toEqual(moved)
    expect(part(q, 'l0', 'big').text).toMatchObject({ font: 'Bricolage Grotesque', weight: 700, uppercase: false })
    const left = of(q, 'l3').filter((c) => c.poster!.part === 'over')
    expect(left.map((c) => c.solid!.shape)).toEqual([shapes[1].solid!.shape])
  })

  it('words corrected by hand stay corrected, and are no wider in the other letters than they were', () => {
    for (const canvas of [TALL, SQUARE, WIDE]) {
      let p = laid(project('its an video edtior', { canvas, photos: [] }))
      const big = part(p, 'l0', 'big')
      const content = big.text!.content.replace('edtior', 'editor')
      p = changed(p, big, { text: { ...big.text!, content } })
      const { project: q } = dressed(p, typed)
      const now = part(q, 'l0', 'big').text!
      expect([now.content, now.font, now.uppercase]).toEqual([content, 'Bricolage Grotesque', false])
      const wide = (text: typeof now): number => Math.max(...content.split('\n').map((row) => measure(row, text).right * text.size * canvas.height))
      expect(wide(now)).toBeLessThanOrEqual(wide(part(p, 'l0', 'big').text!) + 1)
      expect(wide(now)).toBeGreaterThan(0.6 * wide(part(p, 'l0', 'big').text!))
      // the rows as far apart as they were
      const step = (text: typeof now): number => text.size * (text.leading ?? 1.18)
      if (content.includes('\n')) expect(step(now)).toBeCloseTo(step(part(p, 'l0', 'big').text!), 2)
      expect(layoutText(now, canvas.width, canvas.height).fontPx).toBeGreaterThan(20)
    }
  })

  it('two colours of the look that are the same are told apart by what each part is', () => {
    const p = laid(project(WORDS))
    const black = dressed(p, { ...PRINT, paper: PRINT.ink }).project
    const { project: q } = dressed(black, { ...PRINT, paper: '#ffffff' })
    const roles = q.clips.filter((c) => c.solid)
    expect(new Set(roles.map((c) => c.poster!.role)).size).toBeGreaterThan(2)
    for (const c of roles) expect(c.solid!.color, c.poster!.role).toBe(c.poster!.role === 'paper' ? '#ffffff' : colourOf(PRINT, c.poster!.role!))
  })

  it('a picture shown as a photo again, and one whose photo has left the project, are left alone', () => {
    let p = laid(project('She said yes\nThe light was perfect', { photos: ['bust', 'couple'] }))
    p = changed(p, part(p, 'l0', 'picture'), { assetId: 'bust' })
    p = { ...p, assets: p.assets.filter((a) => a.id !== 'couple') }
    expect(dressPrints(p, GARDEN, setting(p))).toEqual([])
    const { project: q } = dressed(p, GARDEN)
    expect(q.clips.filter((c) => c.poster!.part === 'picture').map((c) => c.assetId)).toEqual(p.clips.filter((c) => c.poster!.part === 'picture').map((c) => c.assetId))
    expect(part(q, 'l0', 'ground').solid!.color).toBe(colourOf(GARDEN, part(q, 'l0', 'ground').poster!.role!))
  })

  it('a poster laid for another shape of video is coloured where it stands', () => {
    const p = laid(project(WORDS))
    const wide = { ...p, settings: { ...p.settings, ...WIDE } }
    const { project: q } = dressed(wide, GARDEN)
    expect(q.clips.map((c) => c.transform)).toEqual(p.clips.map((c) => c.transform))
    for (const c of q.clips) if (c.solid) expect(c.solid.color).toBe(colourOf(GARDEN, c.poster!.role!))
  })
})

it('the three sets of colours are ones the tests of the layouts have read', () => {
  expect(SETS.map((s) => s.colours)).toEqual(LOOKS.map(({ paper, accent, ink, light }) => ({ paper, accent, ink, light })))
  expect(settingOf().look).toEqual({ ...LOOK, ...SETS[0].colours })
})
