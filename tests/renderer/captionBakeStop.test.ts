import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { useCatalog } from '../../src/renderer/src/catalog'
import { bakeCaptions } from '../../src/renderer/src/captionBake'

/*
 * Round 2, items 2 and 9, on the captions' side: the export's caption
 * pictures go to main under the export's own id, the Preparing row hears how
 * many are written, and its X stops the bake between pictures, with no list
 * written (so no export could read a half-made one).
 *
 * The suite has no DOM: the document is stood in for with a canvas whose
 * context answers what the bake asks (ink in a band of rows, so the band is
 * measured; an empty PNG for each picture), and the painting itself is
 * stubbed, since what is under test is the loop around it. window.forge
 * records what main is asked to write.
 */

vi.mock('@shared/render/textPaint', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@shared/render/textPaint')>()),
  drawTextOnto: () => undefined
}))

const ID = '0123456789ab'
const SIZE = { width: 108, height: 192 }

function fakeDocument(): void {
  const context = {
    clearRect: () => undefined,
    save: () => undefined,
    translate: () => undefined,
    restore: () => undefined,
    // Ink across rows 150 to 160, as a caption line low in the frame.
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      const data = new Uint8ClampedArray(w * h * 4)
      for (let y = 150; y <= 160 && y < h; y++) data[(y * w) * 4 + 3] = 255
      return { data }
    }
  }
  vi.stubGlobal('document', {
    createElement: () => ({
      width: 0,
      height: 0,
      dataset: {},
      getContext: () => context,
      toBlob: (done: (blob: Blob | null) => void) => done(new Blob([new Uint8Array([137, 80, 78, 71])]))
    }),
    fonts: { check: () => true }
  })
}

interface Asked { cleared: string[]; frames: [string, number][]; lists: string[] }

function fakeForge(): Asked {
  const asked: Asked = { cleared: [], frames: [], lists: [] }
  vi.stubGlobal('window', {
    forge: {
      clearCaptionFrames: async (exportId: string) => {
        asked.cleared.push(exportId)
      },
      writeCaptionFrame: async (exportId: string, index: number) => {
        // A little later, as an IPC write is.
        await new Promise((resolve) => setTimeout(resolve, 1))
        asked.frames.push([exportId, index])
        return `/u/caption-bake/${exportId}/${String(index).padStart(5, '0')}.png`
      },
      writeCaptionList: async (exportId: string) => {
        asked.lists.push(exportId)
        return `/u/caption-bake/${exportId}/captions.txt`
      }
    }
  })
  return asked
}

const words = (list: string[]): Word[] =>
  list.map((text, index) => ({ index, text, startMs: index * 400, endMs: index * 400 + 380, confidence: 0.9 }))

const asset: MediaAsset = {
  id: 'a1', path: '/m/a1.mp4', name: 'a1.mp4', kind: 'video', durationFrames: 900,
  width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 0
}
const clip: Clip = {
  id: 'c1', assetId: 'a1', trackId: 'v1', start: 0, duration: 300, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
}

/** A caption track of twelve words, highlighted one at a time: a picture or more per word. */
function captioned(): Project {
  const list = words(['Shop', 'now', 'and', 'save', 'on', 'every', 'single', 'thing', 'in', 'the', 'store', 'today'])
  return {
    ...emptyProject(),
    assets: [asset],
    clips: [clip],
    transcripts: { a1: { assetId: 'a1', language: 'en', model: 'test', durationMs: 30000, words: list, segments: segmentIntoSentences(list) } },
    captions: { enabled: true, styleId: 'kinetic' }
  }
}

const real = (({ ensureFont }) => ({ ensureFont }))(useCatalog.getState())

beforeEach(() => {
  useCatalog.setState({ ensureFont: async () => true })
  fakeDocument()
})

afterEach(() => {
  useCatalog.setState(real)
  vi.unstubAllGlobals()
})

describe('the caption bake for one export', () => {
  it('writes every picture and the list under the export’s own id, and reports each picture written', async () => {
    const asked = fakeForge()
    const heard: [number, number][] = []
    const baked = await bakeCaptions(captioned(), SIZE, ID, { progress: (done, total) => heard.push([done, total]) })
    expect(baked).not.toBeNull()
    const total = baked!.pictures
    expect(total).toBeGreaterThan(6)
    expect(asked.cleared).toEqual([ID])
    expect(asked.frames).toHaveLength(total)
    expect(asked.frames.every(([id]) => id === ID)).toBe(true)
    expect(asked.lists).toEqual([ID])
    expect(baked!.listPath).toBe(`/u/caption-bake/${ID}/captions.txt`)
    expect(heard[0]).toEqual([0, total])
    expect(heard[heard.length - 1]).toEqual([total, total])
    expect(heard).toHaveLength(total + 1)
  })

  it('stops between pictures when asked: nothing more is drawn, no list is written, and it gives nothing', async () => {
    const asked = fakeForge()
    let written = 0
    const whole = (await bakeCaptions(captioned(), SIZE, ID))!.pictures
    asked.frames.length = 0
    asked.lists.length = 0
    const baked = await bakeCaptions(captioned(), SIZE, ID, {
      stopped: () => written >= 2,
      progress: (done) => {
        written = done
      }
    })
    expect(baked).toBeNull()
    expect(asked.lists).toEqual([])
    // The pictures already on their way finish (up to four at once); the rest are never drawn.
    expect(asked.frames.length).toBeGreaterThanOrEqual(2)
    expect(asked.frames.length).toBeLessThan(whole)
  })

  it('stopped while the last pictures are written: still no list, and nothing', async () => {
    const asked = fakeForge()
    const whole = (await bakeCaptions(captioned(), SIZE, ID))!.pictures
    asked.lists.length = 0
    let written = 0
    // True only once every picture is on disk, after the loop has drawn them all: the list is what is left.
    const baked = await bakeCaptions(captioned(), SIZE, ID, { stopped: () => written >= whole, progress: (done) => (written = done) })
    expect(written).toBe(whole)
    expect(baked).toBeNull()
    expect(asked.lists).toEqual([])
  })
})
