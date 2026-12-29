import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildRenderPlan } from '@shared/render/plan'
import { clipLevelAt, clipMuted, playsOwnSound } from '@shared/render/audibility'
import { valueAt } from '@shared/render/keyframes'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { richProject } from './fixtures/richProject'

/*
 * What is heard: Round 4 of the fine-tuning, items 10 and 13 (docs/POLISH.md).
 *
 *  10. A ramped clip's own sound is left out of the file (atempo cannot follow
 *      a curve, docs/EFFECTS.md §18) and the preview played it anyway.
 *  13. Mute wrote `volume: 0`, and a drawn volume line is heard over a zero
 *      fader (a sticker is brought back that way), so a clip with a line said
 *      "Muted" and played, in the preview and the file.
 *
 * Both are one rule now, audibility.ts playsOwnSound, asked by the export and
 * by the preview's mixer and its two element-volume fallbacks; and Mute is a
 * flag (Clip.muted) that wins over the fader and the line.
 */

const line = [{ frame: 0, value: 1 }, { frame: 30, value: 0.5 }]

describe('playsOwnSound: whether a clip’s own sound is in the mix at all', () => {
  const flags = ['audioDetached', 'ramp', 'hold', 'muted'] as const
  // Every combination of the four, as a truth table: heard only when none is set.
  for (let bits = 0; bits < 16; bits++) {
    const on = flags.filter((_, i) => (bits >> i) & 1)
    it(`${on.length === 0 ? 'nothing set' : on.join(' + ')}: ${on.length === 0 ? 'heard' : 'silent'}`, () => {
      const clip: Partial<Clip> = {}
      if (on.includes('audioDetached')) clip.audioDetached = true
      if (on.includes('ramp')) clip.ramp = { from: 1, to: 0.4 }
      if (on.includes('hold')) clip.hold = true
      if (on.includes('muted')) clip.muted = true
      expect(playsOwnSound(clip)).toBe(on.length === 0)
    })
  }

  it('a ramp that is no ramp (a zero end) is not one, as clipRamp says', () => {
    expect(playsOwnSound({ ramp: { from: 0, to: 1 } })).toBe(true)
  })
})

describe('clipLevelAt: a muted clip is silent whatever its line says', () => {
  const evaluate = (keys: { frame: number; value: number }[], f: number, d: number): number => valueAt(keys, f, d, 1)

  it('the line is heard when the clip is not muted, and nothing when it is', () => {
    const clip = { volume: 1, duration: 60, keyframes: { volume: line } }
    expect(clipLevelAt(clip, 0, evaluate)).toBe(1)
    expect(clipLevelAt({ ...clip, muted: true }, 0, evaluate)).toBe(0)
    expect(clipLevelAt({ ...clip, muted: true, keyframes: undefined }, 0, evaluate)).toBe(0)
  })
})

describe('clipMuted: what the Mute button shows', () => {
  it('the flag, or a flat zero with no line (a sticker as it lands)', () => {
    expect(clipMuted({ muted: true, volume: 1 })).toBe(true)
    expect(clipMuted({ muted: true, volume: 0, keyframes: { volume: line } })).toBe(true)
    expect(clipMuted({ volume: 0 })).toBe(true)
    expect(clipMuted({ volume: 0, keyframes: { volume: [] } })).toBe(true)
    // A zero fader brought back by a drawn line is heard, so it is not "Muted".
    expect(clipMuted({ volume: 0, keyframes: { volume: line } })).toBe(false)
    expect(clipMuted({ volume: 0.5 })).toBe(false)
    expect(clipMuted({})).toBe(false)
  })
})

/* ------------------------------------------------------------- the export */

const asset = (over: Partial<MediaAsset> = {}): MediaAsset => ({
  id: 'film', path: '/m/film.mp4', name: 'film', kind: 'video', durationFrames: 900,
  width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1, ...over
})
const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'v', assetId: 'film', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})
const project = (clips: Clip[]): Project => ({
  ...emptyProject(),
  assets: [asset(), asset({ id: 'song', path: '/m/song.mp3', kind: 'audio', hasVideo: false, width: null, height: null })],
  clips
})
const graphOf = (p: Project): string => {
  const args = buildRenderPlan({ project: p, outputPath: '/o.mp4' }).args
  return args[args.indexOf('-filter_complex') + 1]
}
/** The label of every clip's own sound chain: `[N:a]…[vaK]` or `[N:a]…[aaK]`. */
const soundChains = (graph: string): string[] =>
  [...graph.matchAll(/\[\d+:a\][^;]*\[((?:va|aa)\d+)\]/g)].map((m) => m[1])

describe('the export leaves a muted clip’s sound out, line or no line', () => {
  it('a picture’s own sound, muted with a volume line drawn: no chain, no envelope', () => {
    const heard = graphOf(project([clip({ keyframes: { volume: line } })]))
    expect(soundChains(heard)).toEqual(['va0'])
    expect(heard).toContain('eval=frame')
    const muted = graphOf(project([clip({ keyframes: { volume: line }, muted: true })]))
    expect(soundChains(muted)).toEqual([])
    expect(muted).not.toContain('eval=frame')
  })

  it('a sound on an audio track, muted with a volume line drawn: no chain, and the picture’s sound stays', () => {
    const song = clip({ id: 's', assetId: 'song', trackId: 'a1', volume: 0, keyframes: { volume: line } })
    // A zero fader brought back by a line is heard (render.test.ts, e600d3f) ...
    expect(soundChains(graphOf(project([clip(), song])))).toEqual(['va0', 'aa0'])
    // ... and Mute wins over it.
    expect(soundChains(graphOf(project([clip(), { ...song, muted: true }])))).toEqual(['va0'])
  })

  it('a ramped clip’s own sound is still left out (the rule the export always had)', () => {
    expect(soundChains(graphOf(project([clip({ ramp: { from: 1, to: 0.4 } })])))).toEqual([])
  })

  /*
   * A project with no `muted` anywhere plans its sound as it did.
   *
   * The richProject fixture sets every field, including two states the app
   * cannot make: a ramped picture (its sound left out, as always) and a music
   * clip on an audio track with `audioDetached` set. The export has always
   * played the second; the whole of playsOwnSound applied inside addAudio
   * would have dropped it. Measured against the plan of eff991d on a scratch
   * copy: every sound chain of richProject and boundaryProject is the same
   * text, and only the keyed opacity's alpha changed (item 9).
   */
  it('a project with no muted field keeps every sound chain it had', () => {
    const chains = soundChains(graphOf(richProject()))
    expect(chains).toHaveLength(4)
    for (const label of ['va0', 'va7', 'aa0', 'aa1']) expect(chains).toContain(label)
  })
})

/* ------------------------------------------------------------ the preview */

const source = (path: string): string => readFileSync(resolve(__dirname, '..', path), 'utf8')

/** The text of the first `{ … }` block after an anchor that must match once. */
function blockAfter(text: string, anchor: string): string {
  expect(text.split(anchor).length - 1, `anchor "${anchor}"`).toBe(1)
  const from = text.indexOf(anchor)
  const open = text.indexOf('{', from)
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    if (text[i] === '}' && --depth === 0) return text.slice(from, i + 1)
  }
  throw new Error(`unbalanced block after "${anchor}"`)
}

describe('the preview asks the same rule', () => {
  const preview = source('src/renderer/src/components/Preview.tsx')

  it('the mixer’s gain is 0 for a clip whose own sound is not played (ramped, held, detached, muted)', () => {
    const gain = blockAfter(preview, 'const clipGainAt = useCallback(')
    expect(gain).toContain('if (!playsOwnSound(clip)) return 0')
    // And still through clipLevelAt, never the fader (tests/audioSurface.test.ts).
    expect(gain).not.toMatch(/clip\.volume/)
  })

  it('both element-volume fallbacks (no graph) ask it too', () => {
    const sites = [...preview.matchAll(/playsOwnSound\(clip\)/g)]
    // The gain, the audio pool's fallback, the video's fallback, and which video a scrub sends to its place at once.
    expect(sites).toHaveLength(4)
    expect(preview).toMatch(/element\.volume = isAudible\(track, project\.tracks\) && playsOwnSound\(clip\)/)
    expect(preview).toMatch(/video\.volume =\s*!playsOwnSound\(clip\) \|\|/)
  })
})
