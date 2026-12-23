import { carouselCameraZ, carouselCards, carouselTilt, type CarouselSpec } from './carousel'

/**
 * The card ring as flat outlines, for a small sketch of it.
 *
 * A preview card in the Shelf shows what the ring looks like, and it must not
 * wake the real renderer for that: there is one WebGL context, the size of the
 * preview's own ring. So this does the same sums in plain numbers: the cards
 * from `carousel.ts`, the group's tilt, the same camera. It imports no
 * three.js; tests/carouselSketch.test.ts holds every corner to three.js's.
 */

/** The field of view carouselCanvas.ts gives its camera, in degrees. Vertical. */
const FOV = 45

export interface RingOutline {
  /** The card's corners in pixels from the frame's top left: its top left, top right, bottom right, bottom left. */
  points: [number, number][]
  /** Which card of the ring, as `Card.index`. */
  index: number
  /** 0 at the back of the ring, 1 at its front, as `Card.facing`. */
  facing: number
}

/** Where every card of the ring falls in a frame of this size at a moment, far to near: drawn in this order they overlap as the ring does. */
export function ringOutlines(spec: Partial<CarouselSpec>, seconds: number, width: number, height: number): RingOutline[] {
  const aspect = width / height
  const cameraZ = carouselCameraZ(spec, FOV, aspect)
  // Half the frame's height at one unit from the camera, and the pixels it takes.
  const half = Math.tan((FOV / 2) * (Math.PI / 180))
  const tilt = carouselTilt(spec)

  return carouselCards(spec, seconds).map((card) => ({
    index: card.index,
    facing: card.facing,
    points: ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([side, up]): [number, number] => {
      // The corner on the card, turned with the card and put on the ring.
      const across = (side * card.width) / 2
      const x = card.position.x + across * Math.cos(card.rotation.y)
      const y = card.position.y + (up * card.height) / 2
      const z = card.position.z - across * Math.sin(card.rotation.y)
      // The whole ring's turn: roll first, then tilt, which is what three.js's 'XYZ' does to a point.
      const rolledX = x * Math.cos(tilt.z) - y * Math.sin(tilt.z)
      const rolledY = x * Math.sin(tilt.z) + y * Math.cos(tilt.z)
      const tiltedY = rolledY * Math.cos(tilt.x) - z * Math.sin(tilt.x)
      const tiltedZ = rolledY * Math.sin(tilt.x) + z * Math.cos(tilt.x)
      // The camera is on the ring's axis, looking at its middle; y runs down in a picture.
      const perUnit = height / 2 / (half * (cameraZ - tiltedZ))
      return [width / 2 + rolledX * perUnit, height / 2 - tiltedY * perUnit]
    })
  }))
}
