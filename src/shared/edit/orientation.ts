import type { MediaAsset, ProjectSettings } from '../timeline'
import { isPhoto } from './photos'

/**
 * Is the canvas the wrong way round for the photos and videos in the pool?
 *
 * The answer is the shape to switch to — '9:16' when most of them stand up and
 * the canvas does not, '16:9' when most photos lie down and the canvas stands
 * up — or null when the two agree, or when there is nothing to judge by.
 *
 * Why it exists at all: a portrait photo on a landscape canvas sits in a narrow
 * strip with black either side, and the reverse in a band with black above and
 * below. This was a toast once, and a toast is gone in a few seconds — two
 * rendered reels came back using a third of the frame because the warning had
 * vanished before the reel was built. Then it was a standing banner in the
 * Create tab's reel section, which only the reel could see. Now it is a chip on
 * the canvas bar (components/CanvasBar.tsx), above the picture every photo tool
 * draws on, and this function is the rule, lifted unchanged so it can be tested.
 *
 * The rule, but for the videos as the banner had it (tests/orientation.test.ts
 * pins each edge):
 * - Only the person's own photos (`isPhoto`) and videos count. Since
 *   2026-12-27 what the app draws does not: text, cards and printed
 *   pictures have the canvas's shape, and with 24 of them beside four lying
 *   photos the chip said that most photos are portrait.
 * - A video that stands up counts as a photo does. It did not, and a phone
 *   video laid beside posters in a new project, which is 16:9, was cut from
 *   the hair to the mouth with no word of it. One that lies down keeps 9:16
 *   from being offered, and never asks for 16:9: on an upright canvas it is
 *   the clip that is to follow its subject (reframeOffer.ts).
 * - A photo is portrait when its height is greater than its width. A square
 *   photo is not portrait, and neither is one with no size (`null` height reads
 *   as 0, `null` width as 1).
 * - The canvas is portrait when its height is greater than its width, so a
 *   square canvas counts as landscape: a portrait majority on 1:1 suggests
 *   9:16, and a landscape majority on 1:1 suggests nothing.
 * - "Most" is strictly more than half for portrait, and for landscape strictly
 *   more lying photos than all that stands up. Exactly half — one of each — is
 *   not a mismatch either way.
 */
export function orientationMismatch(assets: readonly Counted[], settings: Pick<ProjectSettings, 'width' | 'height'>): '9:16' | '16:9' | null {
  const photos = assets.filter(isPhoto)
  const videos = assets.filter(isTheirVideo)
  const portrait = [...photos, ...videos].filter(standsUp).length
  const canvasPortrait = settings.height > settings.width
  if (portrait > (photos.length + videos.length) / 2 && !canvasPortrait) return '9:16'
  if (portrait < photos.filter((a) => !standsUp(a)).length && canvasPortrait) return '16:9'
  return null
}

type Counted = Pick<MediaAsset, 'kind' | 'width' | 'height' | 'size' | 'library'>

const isTheirVideo = (asset: Counted): boolean => asset.kind === 'video' && asset.size > 0 && asset.library !== true

export const standsUp = (asset: Pick<MediaAsset, 'width' | 'height'>): boolean => (asset.height ?? 0) > (asset.width ?? 1)

/** Whose shape it is that 9:16 is offered for, for the chip's words: one video that lies beside three upright photos is not upright, and they lose nothing at the top. */
export function whatStandsUp(assets: readonly Counted[]): 'photos' | 'video' | 'videos' | 'both' {
  const up = assets.filter(standsUp)
  const videos = up.filter(isTheirVideo).length
  if (videos === 0) return 'photos'
  return up.some(isPhoto) ? 'both' : videos === 1 ? 'video' : 'videos'
}
