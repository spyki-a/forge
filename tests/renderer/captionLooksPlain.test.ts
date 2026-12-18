import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CASES, plainOutputs, type PlainOutputs } from './captionLooksProjects'

/*
 * Caption looks in turn (captions/looks.ts) leave the plain path alone: with
 * `captions.looks` absent, every route draws EXACTLY what it drew at 880f9f9,
 * the tree before looks existed — the libass file byte for byte (through
 * buildTimelineCaptions, as main's prepareCaptions builds it, and buildAss
 * directly with a range, an offset and Smart placement's thirds), the canvas
 * bake's layers deeply equal (their JSON), and the preview's spec frame by
 * frame. The baseline (tests/fixtures/captionLooksBaseline.json) is the sha256
 * of each output as the OLD code built it for the same projects
 * (captionLooksProjects.ts), never a copy of today's.
 *
 * RE-TAKEN ONCE, in fine-tuning Round 5 (item 11: a line a trim cuts shows
 * only the words the clip plays, lit among those, and no burned-in cue of a
 * clip starts before it or runs past it). The fixture's clips cut lines at
 * three edges (c1's out at 8 s, c2's in at 2 s and its out at 12 s of file
 * a), and the direct buildAss call with a range cuts two more, so all eight
 * cases changed there: the .ass (both canvases, and the direct call with a
 * range) drops the words outside the clip from those lines, lights among
 * the words left, and ends the cue held past c1's out at 7.98 (its word's
 * end), c2's at 19.00 and the direct file's at 8.00; the preview's samples on
 * those lines show the words left (frames 210-238, 273-308, 546-567 at most)
 * and count the line's animation from its first shown word. Nothing else
 * moved: before re-taking, the full outputs at 88d8f1a and after were dumped
 * and diffed (every header, every other event and every other preview frame
 * identical), and the layers' hashes and the direct call without a range are
 * still the 880f9f9 ones. Items 2 (a retimed clip) and 6 (a word corrected
 * into two) change nothing here: the fixture is at normal speed and holds no
 * such word.
 *
 * And a value that is not one of the two choices is one look too: the
 * routes ask `captionLookStyles`, which takes nothing else.
 */

interface Baseline {
  tree: string
  retaken: string
  cases: Record<string, { ass: (string | null)[]; assDirect: string[]; layers: string[]; preview: string; previewCount: number }>
}

const BASELINE = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/captionLooksBaseline.json'), 'utf8')) as Baseline
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

function hashes(out: PlainOutputs): Baseline['cases'][string] {
  return {
    ass: out.ass.map((a) => (a === null ? null : sha(a))),
    assDirect: out.assDirect.map(sha),
    layers: out.layers.map((l) => sha(JSON.stringify(l))),
    preview: sha(JSON.stringify(out.preview)),
    previewCount: out.preview.length
  }
}

describe('caption looks: one look draws what 880f9f9 drew, on every route', () => {
  it('the baseline was taken at 880f9f9, its cut edges re-taken once in Round 5, and covers every case', () => {
    expect(BASELINE.tree).toBe('880f9f9')
    expect(BASELINE.retaken).toBe('round5-cut-edges')
    for (const c of CASES) expect(Object.keys(BASELINE.cases), c.name).toContain(c.name)
  })

  for (const c of CASES) {
    it(`${c.name}: the .ass, the layers and the preview's spec are the old ones`, () => {
      const now = hashes(plainOutputs(c))
      const was = BASELINE.cases[c.name]
      expect(now.ass, 'the libass file (buildTimelineCaptions), byte for byte').toEqual(was.ass)
      expect(now.assDirect, 'the libass file (buildAss with a range and thirds), byte for byte').toEqual(was.assDirect)
      expect(now.layers, "the canvas bake's layers").toEqual(was.layers)
      expect(now.previewCount, 'lines the preview draws').toBe(was.previewCount)
      expect(now.preview, "the preview's spec, frame by frame").toEqual(was.preview)
    })
  }

  it('a looks value that is not one of the two choices is one look on every route', () => {
    for (const looks of ['smart4', 'Smart2', 2, null, true]) {
      const now = hashes(plainOutputs(CASES[0], { looks: looks as 'smart2' }))
      expect(now, JSON.stringify(looks)).toEqual(BASELINE.cases[CASES[0].name])
    }
  })
})
