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
 * And a value that is not one of the two choices is one look too: the
 * routes ask `captionLookStyles`, which takes nothing else.
 */

interface Baseline {
  tree: string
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
  it('the baseline was taken at 880f9f9 and covers every case', () => {
    expect(BASELINE.tree).toBe('880f9f9')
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
