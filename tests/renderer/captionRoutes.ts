import { expect } from 'vitest'
import { buildTimelineCaptions, captionEndOf, captionSourceClip } from '@shared/captions/timeline'
import { activeWordOf } from '@shared/captions/bake'
import { resolveStyle, type StyleOverrides } from '@shared/captions/style'
import { buildCaptionLayers } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import type { Project } from '@shared/timeline'
import { captionAt } from '../../src/renderer/src/captionPreview'

/*
 * What each caption route shows on every frame, for the tests that hold the
 * three to one answer (fine-tuning Round 5: captionSpeed, captionCutLine,
 * captionTokens): the preview (`captionAt`), the drawn export
 * (`buildCaptionLayers`, read as captions/bake.ts reads it) and the burned-in
 * one (`buildTimelineCaptions`, each cue read back to the frames libass draws
 * it on: from its time rounded UP to a frame, measured, captions/placement.ts
 * `libassLineFrame`). The projects run at 30 fps on a 1080x1920 canvas.
 */

export const ROUTE_FPS = 30
export const ROUTE_CANVAS = { width: 1080, height: 1920 }

export const styleOf = (p: Project) => resolveStyle(p.captions.styleId, p.captions.overrides as StyleOverrides)

/** What one route shows on a frame: the words on screen and the one lit, lower-cased; null for nothing. */
export type Shown = { words: string; lit: string } | null

export function previewAt(p: Project, frame: number): Shown {
  const source = captionSourceClip(p, frame)
  // As Preview.tsx asks: held to where the clip's captions end (the next clip takes them over in an overlap).
  const caption = source ? captionAt(p, source, frame, styleOf(p), captionEndOf(p, source)) : null
  if (!caption) return null
  return { words: caption.words.map((w) => w.text.toLowerCase()).join(' '), lit: caption.words[caption.activeIndex].text.toLowerCase() }
}

export function drawnAt(layers: CaptionLayer[], frame: number): Shown {
  // The bake's own choice (captions/bake.ts planCaptionBake): the last line to have started wins.
  let chosen: CaptionLayer | null = null
  for (const l of layers) if (frame >= l.startFrame && frame < l.endFrame) chosen = l
  if (!chosen) return null
  const words = chosen.spec.content.toLowerCase().split(/\s+/)
  const lit = activeWordOf(chosen, frame)
  return { words: words.join(' '), lit: lit >= 0 ? words[lit] : '' }
}

/** A cue's time in ms, as libass reads the H:MM:SS.cc the file holds. */
export function assMs(t: string): number {
  const [h, m, s] = t.split(':')
  return Math.round((Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000)
}

/** The frame libass first draws a cue on: its time rounded UP to a frame (measured, captions/placement.ts libassLineFrame). */
export const assFrame = (ms: number): number => Math.ceil((ms * ROUTE_FPS) / 1000 - 1e-6)

export interface Cue {
  from: number
  to: number
  words: string
  lit: string
}

export function cues(ass: string | null): Cue[] {
  return (ass ?? '')
    .split('\n')
    .filter((l) => l.startsWith('Dialogue:'))
    .map((line) => {
      const [, start, end] = line.split(',')
      const text = line.split(',,').slice(-1)[0].replace(/^\{\\an\d\}/, '')
      const pieces = [...text.matchAll(/\{([^}]*)\}([^{]*)/g)].map((m) => ({ tags: m[1], word: m[2].trim().toLowerCase() }))
      return {
        from: assFrame(assMs(start)),
        to: assFrame(assMs(end)),
        words: pieces.map((p) => p.word).join(' '),
        // The lit word is the one scaled up (\fscx above 100): read so for a look whose highlight scale is above 1.
        lit: pieces.find((p) => !p.tags.includes('fscx100'))?.word ?? ''
      }
    })
}

export function burnedAt(list: Cue[], frame: number): Shown {
  const live = list.filter((c) => frame >= c.from && frame < c.to)
  if (live.length === 0) return null
  // One cue a frame: two at once would be two lines over each other.
  expect(live.length, `frame ${frame}: cues at once`).toBe(1)
  return { words: live[0].words, lit: live[0].lit }
}

/** Every frame of the project, on the three routes. */
export function threeRoutes(p: Project, frames: number): { preview: Shown[]; drawn: Shown[]; burned: Shown[] } {
  const layers = (buildCaptionLayers(p, ROUTE_CANVAS)?.layers ?? []) as CaptionLayer[]
  const list = cues(buildTimelineCaptions(p, styleOf(p), ROUTE_CANVAS))
  const preview: Shown[] = []
  const drawn: Shown[] = []
  const burned: Shown[] = []
  for (let f = 0; f < frames; f++) {
    preview.push(previewAt(p, f))
    drawn.push(drawnAt(layers, f))
    burned.push(burnedAt(list, f))
  }
  return { preview, drawn, burned }
}

