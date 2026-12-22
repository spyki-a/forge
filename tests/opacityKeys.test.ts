import { describe, it, expect } from 'vitest'
import { buildRenderPlan } from '@shared/render/plan'
import { keyframeExpression } from '@shared/render/keyframes'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * The Opacity slider under opacity keys, in the export's graph (docs/POLISH.md
 * Round 4, item 9). The preview multiplies the slider into the keys; the
 * export let the keys replace it. The export multiplies now, written so the
 * alpha keeps the shape tests/keyframes.test.ts reads, and at 100% the text is
 * exactly what it was. Rendered and read back in
 * tests/integration/opacityMute.int.test.ts.
 */

const FPS = 30
const keys = [{ frame: 0, value: 0 }, { frame: 30, value: 1 }]

function alphaOf(opacity: number): string[] {
  const asset: MediaAsset = {
    id: 'p', path: '/m/p.png', name: 'p.png', kind: 'image', durationFrames: 150,
    width: 64, height: 48, fps: null, hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    keyframes: { opacity: keys }
  }
  const project: Project = { ...emptyProject(), settings: { width: 64, height: 48, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [clip] }
  const args = buildRenderPlan({ project, outputPath: '/o.mp4' }).args
  const graph = args[args.indexOf('-filter_complex') + 1]
  return [...graph.matchAll(/a='alpha\(X,Y\)\*\(([^']*)\)\/255'/g)].map((m) => m[1])
}

/** The keys' own expression, as opacityFilter asks for it. */
const keysAlone = keyframeExpression(keys, {
  durationFrames: 60,
  fps: FPS,
  startSeconds: 0,
  fallback: 1,
  transform: (value) => Math.max(0, Math.min(1, value)) * 255,
  precision: 2,
  timeVar: 'T'
})

describe('opacity keys and the Opacity slider in the export', () => {
  it('at 100% the alpha is the keys alone, the text it always was', () => {
    expect(alphaOf(1)).toEqual([keysAlone])
  })

  it('under 100% the slider multiplies the keys', () => {
    expect(alphaOf(0.5)).toEqual([`0.500*(${keysAlone})`])
    expect(alphaOf(0.25)).toEqual([`0.250*(${keysAlone})`])
  })

  /** The whole graph of one still at this opacity under these keys. */
  function graphWith(opacity: number, opacityKeys: { frame: number; value: number }[]): string {
    const asset: MediaAsset = {
      id: 'p', path: '/m/p.png', name: 'p.png', kind: 'image', durationFrames: 150,
      width: 64, height: 48, fps: null, hasVideo: true, hasAudio: false, size: 0
    }
    const clip: Clip = {
      id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity },
      color: { brightness: 0, contrast: 1, saturation: 1 },
      keyframes: { opacity: opacityKeys }
    }
    const project: Project = { ...emptyProject(), settings: { width: 64, height: 48, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [clip] }
    const args = buildRenderPlan({ project, outputPath: '/o.mp4' }).args
    return args[args.indexOf('-filter_complex') + 1]
  }

  it('one key is a value, and the slider multiplies it: the cheap mixer, never geq (Round 10, item 10.20)', () => {
    expect(graphWith(1, [{ frame: 20, value: 0.5 }])).toContain('colorchannelmixer=aa=0.500')
    expect(graphWith(0.5, [{ frame: 0, value: 0.5 }])).toContain('colorchannelmixer=aa=0.250')
    expect(graphWith(0.5, [{ frame: 0, value: 0.5 }])).not.toContain('geq=')
    expect(graphWith(1, [{ frame: 0, value: 0 }])).toContain('colorchannelmixer=aa=0.000')
    // Held to 0..1 before the slider, as many keys are.
    expect(graphWith(0.5, [{ frame: 0, value: 1.5 }])).toContain('colorchannelmixer=aa=0.500')
  })

  it('one key at full, as a one-frame graphic has, adds nothing', () => {
    const none = graphWith(1, [])
    expect(graphWith(1, [{ frame: 0, value: 1 }])).toBe(none)
    expect(none).not.toContain('colorchannelmixer=aa=')
  })

  it('no keys stays the cheap channel mixer', () => {
    const asset: MediaAsset = {
      id: 'p', path: '/m/p.png', name: 'p.png', kind: 'image', durationFrames: 150,
      width: 64, height: 48, fps: null, hasVideo: true, hasAudio: false, size: 0
    }
    const clip: Clip = {
      id: 'c', assetId: 'p', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
      transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 },
      color: { brightness: 0, contrast: 1, saturation: 1 }
    }
    const project: Project = { ...emptyProject(), settings: { width: 64, height: 48, fps: FPS, sampleRate: 48000 }, assets: [asset], clips: [clip] }
    const args = buildRenderPlan({ project, outputPath: '/o.mp4' }).args
    const graph = args[args.indexOf('-filter_complex') + 1]
    expect(graph).toContain('colorchannelmixer=aa=0.500')
    expect(graph).not.toContain('geq=')
  })
})
