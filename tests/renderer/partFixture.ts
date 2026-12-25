import { vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import type { El, Mounted } from './cardRunner'

/*
 * What the two tests of a clip's lowered part share: a song and a silent
 * picture on a timeline, the page they stand in, and the pointer. The mocks
 * are each file's own, since vitest reads them there.
 */

export const FPS = 30

export const song: MediaAsset = {
  id: 'song', path: '/Users/x/Music/song.wav', name: 'song.wav', kind: 'audio', durationFrames: 3000,
  width: null, height: null, fps: null, hasVideo: false, hasAudio: true, size: 1
}
export const picture: MediaAsset = { ...song, id: 'picture', path: '/Users/x/a.jpg', name: 'a.jpg', kind: 'image', width: 1920, height: 1080, hasVideo: true, hasAudio: false }

/** On A1 from frame 60 to 360. */
export const clip = (over: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'song', trackId: 'a1', start: 60, duration: 300, inPoint: 90, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

/** A film of 600 frames, its picture under whatever is given. */
export const project = (clips: Clip[]): Project => ({
  ...emptyProject('part'),
  settings: { width: 1920, height: 1080, fps: FPS, sampleRate: 48000 },
  assets: [song, picture],
  clips: [clip({ id: 'p', assetId: 'picture', trackId: 'v1', start: 0, duration: 600, inPoint: 0 }), ...clips]
})

/** Node's EventTarget does not take a listener off by the short `true` for capture, as a browser does. */
class Page extends EventTarget {
  override removeEventListener(type: string, listener: EventListener | null, how?: boolean | EventListenerOptions): void {
    super.removeEventListener(type, listener, typeof how === 'boolean' ? { capture: how } : how)
  }
}
export type TestPage = EventTarget & { forge: Record<string, unknown> }

/** The page the components stand in, on a Mac: `window`, `document` and `navigator`. */
export function openPage(forge: Record<string, unknown> = {}): TestPage {
  const page = Object.assign(new Page(), {
    forge: { builtInLooks: async () => [], peaks: () => Promise.reject(new Error('no such file')), ...forge },
    innerWidth: 1280,
    innerHeight: 800
  })
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { activeElement: null })
  vi.stubGlobal('navigator', { platform: 'MacIntel' })
  return page
}

/** What a ref on a drawn element answers: a box at the page's corner. */
export const box = (): unknown => ({
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 400, right: 1000, bottom: 400 }),
  scrollLeft: 0, scrollTop: 0, clientWidth: 1000, offsetHeight: 400, clientHeight: 400, scrollWidth: 1000, style: {}
})

/** A pointer event as a handler is given it. */
export const pointer = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  button: 0, buttons: 1, pointerId: 1, clientX: 100, clientY: 20, shiftKey: false, metaKey: false, ctrlKey: false,
  target: { setPointerCapture: () => undefined }, currentTarget: { setPointerCapture: () => undefined },
  preventDefault: () => undefined, stopPropagation: () => undefined,
  ...over
})

/** The words of an SVG path's own `<title>`. */
export const titleOf = (el: El): string => {
  const title = (Array.isArray(el.props.children) ? el.props.children : [el.props.children]).find((c) => (c as El | undefined)?.type === 'title') as El | undefined
  return String(title?.props.children ?? '')
}
export const bands = (m: Mounted): El[] => m.all().filter((el) => 'data-volume-part' in el.props)
/** The piece of the line that is pulled, or null. */
export const partLine = (m: Mounted): El | null => {
  const found = m.all().filter((el) => el.type === 'path' && titleOf(el).startsWith('Pull up or down'))
  if (found.length > 1) throw new Error(`${found.length} lines to pull`)
  return found[0] ?? null
}
