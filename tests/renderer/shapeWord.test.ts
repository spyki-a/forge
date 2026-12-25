import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEXT, type TextSpec } from '@shared/timeline'

/*
 * "This word is only a shape" on its way to the painter (textPaint.ts
 * `drawTextOnto`), which then leaves out the shadow, the glow and the box.
 * Every road there takes it as a last, optional argument, so one that drops it
 * is no type error: the word would be right in the window and hazy in the file.
 */

const drawn: { asShape: unknown; moving: boolean }[] = []

vi.mock('@shared/render/textPaint', async (original) => ({
  ...(await original<typeof import('@shared/render/textPaint')>()),
  drawTextOnto: (...args: unknown[]) => void drawn.push({ asShape: args[5] ?? false, moving: args[4] !== undefined })
}))
vi.mock('../../src/renderer/src/catalog', () => ({
  faceSettled: () => true,
  useCatalog: { getState: () => ({ ensureFont: async () => undefined, fontsEpoch: 0 }) }
}))

const word = (over: Partial<TextSpec> = {}): TextSpec => ({ ...DEFAULT_TEXT, content: 'PLAY', version: 1, ...over })

beforeEach(() => {
  drawn.length = 0
  const canvas = (): unknown => ({
    width: 0,
    height: 0,
    dataset: {},
    getContext: () => ({ clearRect: () => undefined }),
    toBlob: (done: (b: Blob) => void) => done(new Blob(['png']))
  })
  vi.stubGlobal('document', { createElement: canvas })
  vi.stubGlobal('window', {
    forge: {
      writeTitleImage: async () => '/cache/word.png',
      clearTitleFrames: async () => undefined,
      writeTitleFrame: async () => '/cache/word.seq/%05d.png'
    }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('a word that is another clip’s shape', () => {
  it.each([true, false])('an export’s bake tells the painter: %s', async (asShape) => {
    const { liveBakers } = await import('../../src/renderer/src/exportBakers')
    await liveBakers.text(word(), 'still', 320, 240, asShape)
    expect(drawn).toEqual([{ asShape, moving: false }])
    drawn.length = 0
    await liveBakers.textSequence(word({ animationId: 'rise' }), 'moving', 320, 240, 30, 6, asShape)
    expect(drawn.length).toBeGreaterThan(1)
    expect(new Set(drawn.map((d) => JSON.stringify(d)))).toEqual(new Set([JSON.stringify({ asShape, moving: true })]))
  })

  it('the window draws it afresh when it becomes a shape, and when it is one no more', async () => {
    const { textPreviewCanvas } = await import('../../src/renderer/src/textCanvas')
    const spec = word()
    textPreviewCanvas('w', spec, 320, 240)
    textPreviewCanvas('w', spec, 320, 240)
    textPreviewCanvas('w', spec, 320, 240, undefined, true)
    textPreviewCanvas('w', spec, 320, 240, undefined, true)
    textPreviewCanvas('w', spec, 320, 240)
    expect(drawn.map((d) => d.asShape)).toEqual([false, true, false])
  })
})
