import { afterEach, expect, it, vi } from 'vitest'
import type { Clip, MediaAsset } from '@shared/timeline'
import { SHADOW } from '@shared/render/shadow'
import { drawnFrame, FRAME, PANE } from './previewLayer'

/*
 * The preview ends where the file ends: a circle that hangs over the frame lay
 * on the grey beside it, and the picture looked wider than the video is.
 */

afterEach(() => vi.unstubAllGlobals())

const photo = (id: string): MediaAsset => ({ id, path: id, name: id, kind: 'image', durationFrames: 90, width: 900, height: 900, fps: null, hasVideo: true, hasAudio: false, size: 1 })
const clip = (id: string, x: number, more: Partial<Clip> = {}): Clip =>
  ({ id, assetId: id, trackId: id, start: 0, duration: 90, sourceIn: 0, volume: 1, transform: { x, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more }) as Clip
const rect = ({ x, y, width, height }: typeof FRAME): number[] => [x, y, width, height]

it('a clip that hangs over the frame is cut at it, with its shadow, but for the one that is selected', async () => {
  const clips = [clip('under', 0.8), clip('held', -0.8), clip('cast', 0.5, { shadow: SHADOW }), clip('over', 0)]
  const cuts = async (selected?: string): Promise<[string, number[] | null][]> =>
    (await drawnFrame({ clips, assets: clips.map(({ id }) => photo(id)), playhead: 10, selected })).picture.map(({ what, cut }) => [what.replace(/^graded /, '').replace(/^scratch.*/, 'shadow'), cut])
  expect(await cuts()).toEqual(['under', 'held', 'shadow', 'cast', 'over'].map((what) => [what, rect(FRAME)]))
  // Whoever moves it sees all of it, and the others stay cut. A shadow never went past the frame.
  expect(await cuts('held')).toEqual(['under', 'held', 'shadow', 'cast', 'over'].map((what) => [what, rect(what === 'held' ? PANE : FRAME)]))
  expect(await cuts('cast')).toEqual(['under', 'held', 'shadow', 'cast', 'over'].map((what) => [what, rect(what === 'cast' ? PANE : FRAME)]))
})
