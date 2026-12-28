import { choicesOf } from './saved'
import type { BigWords, PosterPick, PosterPicture } from './types'
import { bigWord, wordCount } from './words'

/**
 * What a poster is made from, as one string: it is kept on its clips
 * (`PosterPart.of`) and on its line (`PosterPick.built`), and by it a Build
 * knows which posters stay, and a line that its poster is still its own.
 */

/** The big words a row has: its own while they are still inside its line, else the rule's. */
export function bigOf(line: string, pick: Pick<PosterPick, 'big'>): BigWords | null {
  const { big } = pick
  return big && big.from + big.count <= wordCount(line) ? big : bigWord(line)
}

export interface PosterInputs {
  line: string
  pick: Omit<PosterPick, 'id' | 'own' | 'built'>
  /** Width by height of the video it was laid in. */
  shape: number
}

/** A video's shape: its size alone changes nothing on a poster, whose places are shares of the frame. */
export const shapeOf = ({ width, height }: { width: number; height: number }): number => Math.round((width / height) * 1000) / 1000

/** With where a video begins: another place in it is another picture. */
const pictureOf = (picture: PosterPicture): PosterPicture =>
  'prop' in picture ? { prop: picture.prop } : { asset: picture.asset, ...(picture.from === undefined ? {} : { from: picture.from }) }

/** A line's inputs as one string: the same string, the same poster. The look is none of them: it is changed on the clips themselves (dress.ts). */
export function inputsOf(line: string, pick: PosterPick, canvas: { width: number; height: number }): string {
  const { pictures, design, seconds } = pick
  return JSON.stringify([line, bigOf(line, pick), pictures?.map(pictureOf) ?? null, design ?? null, seconds ?? null, shapeOf(canvas)])
}

const AT = { line: 0, big: 1, pictures: 2, design: 3, seconds: 4, shape: 5 } as const

function listOf(of: string | undefined): unknown[] | null {
  try {
    const list: unknown = JSON.parse(of ?? '')
    return Array.isArray(list) && list.length === 6 ? list : null
  } catch {
    return null
  }
}

/** The inputs a poster was laid from, read back off its clips; null for a string that is none of ours. */
export function readInputs(of: string | undefined): PosterInputs | null {
  const list = listOf(of)
  if (!list || typeof list[AT.line] !== 'string' || typeof list[AT.shape] !== 'number') return null
  const [line, big, pictures, design, seconds, shape] = list as [string, unknown, unknown, unknown, unknown, number]
  // It came with a project, so its choices are read as a project's are.
  return { line, pick: choicesOf({ big, pictures, design, seconds }, line), shape }
}

/** The shape of video a poster was laid in. */
export const shapeIn = (of: string | undefined): unknown => listOf(of)?.[AT.shape]

/** Whether two sets of inputs are alike but for those named. */
export function alikeBut(a: string | undefined, b: string | undefined, ...but: (keyof typeof AT)[]): boolean {
  const [x, y] = [listOf(a), listOf(b)]
  const rest = (list: unknown[]): string => JSON.stringify(list.map((v, i) => (but.some((name) => AT[name] === i) ? null : v)))
  return !!x && !!y && rest(x) === rest(y)
}

/** Whether a line's poster was built from the choices the line has now, whatever its time: then it stays as it is. */
export const standsAsBuilt = (line: string, pick: PosterPick, canvas: { width: number; height: number }): boolean => alikeBut(pick.built, inputsOf(line, pick, canvas), 'seconds')
