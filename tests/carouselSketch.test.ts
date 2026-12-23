import { describe, expect, it } from 'vitest'
import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { DEFAULT_CAROUSEL, carouselCameraZ, carouselCards, carouselTilt, type CarouselSpec } from '../src/shared/render/carousel'
import { ringOutlines } from '../src/shared/render/carouselSketch'

/*
 * The card ring's sketch (UI round 1, Build 3) is the ring: every corner where
 * three.js puts it, for the scene carouselCanvas.ts builds. three.js's sums
 * need no GPU; the sketch's file itself imports none of it.
 */

/** The same corners by three.js: a group with the ring's tilt, a unit plane per card, a 45 degree camera. */
function byThree(spec: Partial<CarouselSpec>, seconds: number, width: number, height: number): Map<number, [number, number][]> {
  const group = new Object3D()
  const tilt = carouselTilt(spec)
  group.rotation.set(tilt.x, tilt.y, tilt.z)
  const camera = new PerspectiveCamera(45, width / height, 0.1, 200)
  camera.position.set(0, 0, carouselCameraZ(spec, 45, width / height))
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)
  const out = new Map<number, [number, number][]>()
  for (const card of carouselCards(spec, seconds)) {
    const mesh = new Object3D()
    mesh.position.set(card.position.x, card.position.y, card.position.z)
    mesh.rotation.set(card.rotation.x, card.rotation.y, card.rotation.z)
    mesh.scale.set(card.width, card.height, 1)
    group.add(mesh)
    group.updateMatrixWorld(true)
    out.set(card.index, [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]].map(([x, y]) => {
      const at = new Vector3(x, y, 0).applyMatrix4(mesh.matrixWorld).project(camera)
      return [((at.x + 1) / 2) * width, ((1 - at.y) / 2) * height]
    }))
  }
  return out
}

const RINGS: [string, Partial<CarouselSpec>][] = [
  ['the ring as it lands', DEFAULT_CAROUSEL],
  ['tilted and rolled', { tilt: 0.11, roll: 0.08 }],
  ['tilted and rolled the other way', { tilt: -0.2, roll: -0.31, cards: 5 }],
  ['a wide card', { aspect: 0.6, cardWidth: 2.4, tilt: 0.05, roll: 0.02 }],
  ['a tall card, facing the camera, on part of the ring', { aspect: 2.2, arc: 0.4, facingCamera: true, tilt: 0.07, roll: 0.05 }]
]

describe('the sketch of the ring', () => {
  for (const [name, spec] of RINGS) {
    it(`${name}: every corner is where three.js puts it`, () => {
      for (const [width, height] of [[160, 90], [90, 160], [100, 75]]) {
        for (const seconds of [0, 0.7, 2.3, 9]) {
          const outlines = ringOutlines(spec, seconds, width, height)
          const real = byThree(spec, seconds, width, height)
          expect(outlines.map((o) => o.index).sort((a, b) => a - b)).toEqual([...real.keys()].sort((a, b) => a - b))
          let worst = 0
          for (const { index, points } of outlines) {
            expect(points).toHaveLength(4)
            points.forEach((point, corner) => {
              const other = real.get(index)![corner]
              worst = Math.max(worst, Math.abs(point[0] - other[0]), Math.abs(point[1] - other[1]))
            })
          }
          expect(worst, `${width}x${height} at ${seconds} s`).toBeLessThan(1e-6)
        }
      }
    })
  }

  it('comes far to near, as the ring is drawn, each card with its own facing: the front one last', () => {
    for (const seconds of [0, 0.7, 2.3]) {
      const outlines = ringOutlines(DEFAULT_CAROUSEL, seconds, 100, 75)
      expect(outlines.map(({ index, facing }) => ({ index, facing }))).toEqual(
        carouselCards(DEFAULT_CAROUSEL, seconds).map(({ index, facing }) => ({ index, facing }))
      )
      // Not vacuous: the order round the ring is another one.
      expect(outlines.map((o) => o.index)).not.toEqual([...outlines.keys()])
    }
    const front = ringOutlines(DEFAULT_CAROUSEL, 0, 100, 75).at(-1)!
    expect(front.facing).toBe(1)
    // Square on: its two sides are upright to within the tilt, and mirror each other.
    const [topLeft, topRight, bottomRight, bottomLeft] = front.points
    expect(topLeft[0] + topRight[0]).toBeCloseTo(100, 6)
    expect(bottomLeft[0] + bottomRight[0]).toBeCloseTo(100, 6)
    expect(topLeft[1]).toBeCloseTo(topRight[1], 6)
    expect(topLeft[1]).toBeLessThan(bottomLeft[1])
  })

  it('has a number for every corner, with one card and with forty', () => {
    for (const cards of [1, 40]) {
      const outlines = ringOutlines({ ...DEFAULT_CAROUSEL, cards }, 0, 100, 75)
      expect(outlines).toHaveLength(cards)
      for (const { points } of outlines) for (const at of points.flat()) expect(Number.isFinite(at)).toBe(true)
    }
  })
})
