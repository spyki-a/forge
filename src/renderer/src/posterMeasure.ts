import { BIG_FACES, measureWith, SMALL_FACE, type Measure } from '@shared/posters/letters'
import { facesFor } from '@shared/render/textPaint'
import { faceSettled, useCatalog } from './catalog'

/**
 * The page's measure for some words, once every face they need is there: until
 * then what is measured would be another letter's. `ready` is called when a
 * face that was waited for has come.
 */
export function createMeasure(ready: () => void): (words: string) => Measure | null {
  let last: { words: string; epoch: number; measure: Measure } | null = null
  let asked = ''
  return (words) => {
    const { fontsEpoch: epoch } = useCatalog.getState()
    if (last?.words === words && last.epoch === epoch) return last.measure
    const waiting = [...new Set([BIG_FACES.capitals.font, SMALL_FACE.font].flatMap((font) => facesFor(font, words)))].filter((face) => !faceSettled(face))
    if (waiting.length > 0) {
      if (asked !== waiting.join()) {
        asked = waiting.join()
        void Promise.all(waiting.map((face) => useCatalog.getState().ensureFont(face))).then(() => {
          asked = ''
          // Before the app's files are listed no face is found, and the page asks again when they are.
          if (waiting.every((face) => faceSettled(face))) ready()
        })
      }
      return null
    }
    const context = last?.epoch === epoch ? null : document.createElement('canvas').getContext('2d')
    if (!context && last?.epoch !== epoch) return null
    // The same one for other words: what was placed is kept by it.
    last = { words, epoch, measure: context ? measureWith(context) : last!.measure }
    return last.measure
  }
}
