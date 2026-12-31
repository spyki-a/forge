import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildRenderPlan, stillInputArgs } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * A still's input arguments (Round 2 item 1): a GIF goes through image2 with
 * the gif decoder named, because the gif demuxer has no `-loop`; every other
 * still keeps exactly the arguments it had. The render of a real GIF on both
 * builds is tests/integration/importGif.int.test.ts.
 */

function stillProject(path: string): Project {
  const asset: MediaAsset = {
    id: 's', path, name: 'x', kind: 'image', durationFrames: 60, width: 64, height: 64, fps: 30,
    hasVideo: true, hasAudio: false, size: 0
  }
  const clip: Clip = {
    id: 'c', assetId: 's', trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }
  }
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, width: 64, height: 64, fps: 30 }, assets: [asset], clips: [clip] }
}

/** The arguments of the input that reads `path`: from after the previous input (or the globals) to its `-i`. */
function inputOf(args: string[], path: string): string[] {
  const at = args.findIndex((a, k) => a === path && args[k - 1] === '-i')
  expect(at, `an input reads ${path}`).toBeGreaterThan(0)
  let from = at - 1
  while (from > 0 && args[from - 1] !== '-y' && !(args[from - 2] === '-i')) from--
  return args.slice(from, at + 1)
}

describe('a still’s input', () => {
  it('every still that is not a GIF keeps exactly today’s arguments, at both sites', () => {
    for (const path of ['/m/p.jpg', '/m/p.png', '/m/p.webp', '/m/no extension', 'C:\\m\\gif.png', '/m/a.gif.png']) {
      expect(stillInputArgs(path, ['-loop', '1', '-t', '2.000000'], 30), path).toEqual(['-loop', '1', '-t', '2.000000', '-i', path])
      expect(stillInputArgs(path, ['-loop', '1', '-framerate', '30', '-t', '2.000000'], 30), path).toEqual([
        '-loop', '1', '-framerate', '30', '-t', '2.000000', '-i', path
      ])
    }
    // Through the plan: the timeline still's own input, for one picture of 25 a second more (lastFrame in filmEnd.int).
    const args = buildRenderPlan({ project: stillProject('/m/p.jpg'), outputPath: '/o.mp4' }).args
    expect(inputOf(args, '/m/p.jpg')).toEqual(['-loop', '1', '-t', '2.040000', '-i', '/m/p.jpg'])
  })

  it('a GIF is read by image2 with the gif decoder, held at the export’s rate, at either site', () => {
    for (const path of ['/m/a.gif', 'C:\\m\\Bride.GIF']) {
      expect(stillInputArgs(path, ['-loop', '1', '-t', '2.000000'], 30), path).toEqual([
        '-f', 'image2', '-pattern_type', 'none', '-c:v', 'gif', '-loop', '1', '-t', '2.000000', '-framerate', '30', '-i', path
      ])
      // The mask's site gives its own rate; it is not given twice.
      const mask = stillInputArgs(path, ['-loop', '1', '-framerate', '25', '-t', '2.000000'], 30)
      expect(mask).toEqual(['-f', 'image2', '-pattern_type', 'none', '-c:v', 'gif', '-loop', '1', '-framerate', '25', '-t', '2.000000', '-i', path])
    }
    const args = buildRenderPlan({ project: stillProject('/m/a.gif'), outputPath: '/o.mp4' }).args
    expect(inputOf(args, '/m/a.gif')).toEqual(['-f', 'image2', '-pattern_type', 'none', '-c:v', 'gif', '-loop', '1', '-t', '2.040000', '-framerate', '30', '-i', '/m/a.gif'])
  })

  it('both sites that can meet a GIF take their input from it, and the parallax planes (always PNG) keep theirs', () => {
    const plan = readFileSync(resolve(__dirname, '..', 'src/shared/render/plan.ts'), 'utf8')
    const calls = [...plan.matchAll(/\.\.\.stillInputArgs\(/g)]
    expect(calls, 'the timeline still and the transition mask').toHaveLength(2)
    expect(plan).toContain("args.push(...stillInputArgs(localInput(asset.path), [...later(left, fps), '-loop', '1', '-t', stillFor(clip.duration - left, fps)], fps))")
    expect(plan).toMatch(/\.\.\.stillInputArgs\(\s*request\.resolveAsset\(definition\.mask\),\s*\['-loop', '1', '-framerate', String\(fps\), '-t', seconds\(clip\.duration, fps\)\],\s*fps\s*\)/)
    // The one other `-loop 1` in the plan is the depth planes', which the helper writes as PNG (sidecar depth.py).
    const loops = [...plan.matchAll(/'-loop', '1'/g)]
    expect(loops).toHaveLength(3)
    expect(plan).toContain("args.push('-loop', '1', '-t', stillFor(clip.duration, fps), '-i', localInput(layer.file))")
  })
})
