import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  coversClip,
  marksUnplayable,
  showsPicture,
  unplayableKey,
  watchVideo,
  withoutCorsOnError,
  type LoadingVideo
} from '../../src/renderer/src/previewPlayable'
import { useEditor } from '../../src/renderer/src/store'
import { emptyProject, type MediaAsset } from '@shared/timeline'

/*
 * A video the preview cannot show (fine-tuning Round 6, item 1), decided from
 * the element's own two signals with no DOM: vitest runs in node, so the
 * elements are element-like objects (an EventTarget with a dataset, an error
 * and a size), and the real order of the two 'error' listeners (the watch,
 * then the plain retry) is what is tested.
 */

const VIDEO: MediaAsset = {
  id: 'v',
  path: '/made-up/prores master.mov',
  name: 'prores master.mov',
  kind: 'video',
  durationFrames: 300,
  width: 1920,
  height: 1080,
  fps: 30,
  hasVideo: true,
  hasAudio: true,
  size: 1
}
/** A sound in an .mp4: no picture stream, so a videoWidth of 0 is right for it. */
const SOUND_IN_MP4: MediaAsset = { ...VIDEO, id: 'a', path: '/made-up/voice.mp4', kind: 'video', hasVideo: false, width: null, height: null }

/** An element-like `<video>`: events through a real EventTarget, the attributes the retry changes recorded. */
class FakeVideo extends EventTarget implements LoadingVideo {
  dataset: { forgePlain?: string } = {}
  error: { code: number } | null = null
  videoWidth = 0
  readyState = 0
  src = ''
  removed: string[] = []
  sources: string[] = []
  constructor() {
    super()
  }
  removeAttribute(name: string): void {
    this.removed.push(name)
  }
  fail(code: number): void {
    this.error = { code }
    this.dispatchEvent(new Event('error'))
  }
  metadata(width: number): void {
    this.videoWidth = width
    this.dispatchEvent(new Event('loadedmetadata'))
  }
}

/** A video watched as the preview watches its own: the mark counted. */
function watched(asset: MediaAsset = VIDEO): { video: FakeVideo; marks: () => number } {
  const video = new FakeVideo()
  let marks = 0
  watchVideo(video, 'forge-media://made-up', asset, () => marks++)
  return { video, marks: () => marks }
}

describe('the decision', () => {
  it('the first error never marks: it is the CORS load’s, and the plain retry loads again', () => {
    const { video, marks } = watched()
    video.fail(4)
    // MUTATION (the retry check dropped from marksUnplayable): fails here.
    expect(marks()).toBe(0)
    expect(video.dataset.forgePlain).toBe('1')
    expect(video.removed).toEqual(['crossorigin'])
    expect(video.src).toBe('forge-media://made-up')
  })

  it('a second error with code 4 or 3, after the retry, marks', () => {
    for (const code of [4, 3]) {
      const { video, marks } = watched()
      video.fail(code)
      video.fail(code)
      expect(marks(), `code ${code}`).toBe(1)
    }
  })

  it('codes 1 (aborted) and 2 (network) never mark, even after the retry', () => {
    for (const code of [1, 2]) {
      const { video, marks } = watched()
      video.fail(code)
      video.fail(code)
      expect(marks(), `code ${code}`).toBe(0)
    }
  })

  it('loadedmetadata with no picture marks a file whose probe saw one, and never one with no picture stream', () => {
    const one = watched()
    one.video.metadata(0)
    expect(one.marks()).toBe(1)
    const plays = watched()
    plays.video.metadata(1920)
    expect(plays.marks()).toBe(0)
    // MUTATION (marksUnplayable not reading hasVideo): fails here.
    const sound = watched(SOUND_IN_MP4)
    sound.video.metadata(0)
    sound.video.fail(4)
    sound.video.fail(4)
    expect(sound.marks()).toBe(0)
  })

  it('an offline file is never marked: it says "Media offline" instead', () => {
    const { video, marks } = watched({ ...VIDEO, offline: true })
    video.fail(4)
    video.fail(4)
    video.metadata(0)
    expect(marks()).toBe(0)
    expect(marksUnplayable('error', { dataset: { forgePlain: '1' }, error: { code: 4 }, videoWidth: 0 }, { hasVideo: true, offline: true })).toBe(false)
  })

  it('withoutCorsOnError alone still retries once, as Preview’s images use it', () => {
    const image = new FakeVideo()
    withoutCorsOnError(image, 'forge-media://picture')
    image.fail(4)
    image.fail(4)
    expect(image.removed).toEqual(['crossorigin'])
    expect(image.src).toBe('forge-media://picture')
  })
})

describe('the card over the clip', () => {
  it('is drawn only while the element shows no picture: a marked clip that plays is never covered', () => {
    expect(showsPicture({ readyState: 2, videoWidth: 1920 })).toBe(true)
    expect(showsPicture({ readyState: 1, videoWidth: 1920 })).toBe(false)
    expect(showsPicture({ readyState: 4, videoWidth: 0 })).toBe(false)
    // MUTATION (coversClip = marked, the element not read): fails here.
    expect(coversClip(true, { readyState: 4, videoWidth: 1920 })).toBe(false)
    expect(coversClip(true, { readyState: 0, videoWidth: 0 })).toBe(true)
    expect(coversClip(true, { readyState: 4, videoWidth: 0 })).toBe(true)
    expect(coversClip(false, { readyState: 0, videoWidth: 0 })).toBe(false)
  })
})

/** A probe that reads every path it is given (a file that is there), calls recorded. */
function readsAll(): ReturnType<typeof vi.fn> {
  return vi.fn(async (paths: string[]) => ({ assets: paths.map((path) => ({ ...VIDEO, path })), failed: [] }))
}

describe('the store’s mark', () => {
  let probe: ReturnType<typeof vi.fn>
  beforeEach(() => {
    useEditor.setState({ ...useEditor.getInitialState(), project: { ...emptyProject(), assets: [VIDEO] } })
    probe = readsAll()
    vi.stubGlobal('window', { forge: { probe } })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('is keyed by the asset’s id and path, so a relink drops it', async () => {
    expect(unplayableKey(VIDEO)).toBe('v|/made-up/prores master.mov')
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(true)
    expect(useEditor.getState().unplayable[unplayableKey(VIDEO)]).toBe(true)
    expect(useEditor.getState().unplayable[unplayableKey({ ...VIDEO, path: '/made-up/relinked.mov' })]).toBeUndefined()
  })

  it('is never set for an offline file, and set once', async () => {
    expect(await useEditor.getState().markUnplayable({ ...VIDEO, offline: true })).toBe(false)
    expect(useEditor.getState().unplayable).toEqual({})
    expect(probe).not.toHaveBeenCalled()
    await useEditor.getState().markUnplayable(VIDEO)
    const first = useEditor.getState().unplayable
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(false)
    expect(useEditor.getState().unplayable).toBe(first)
  })

  it('a readable file is marked: the probe is asked for that one path at the project’s rate', async () => {
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(true)
    expect(probe.mock.calls).toEqual([[[VIDEO.path], useEditor.getState().project.settings.fps]])
    expect(useEditor.getState().unplayable).toEqual({ [unplayableKey(VIDEO)]: true })
  })

  it('a file that went missing (the probe answers a failure) is never marked, and nothing is shown', async () => {
    probe.mockImplementation(async (paths: string[]) => ({ assets: [], failed: paths.map((path) => ({ path, error: 'ENOENT' })) }))
    const notices = useEditor.getState().notices
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(false)
    expect(useEditor.getState().unplayable).toEqual({})
    expect(useEditor.getState().notices).toBe(notices)
  })

  it('an answer that is not exactly that one file never marks: empty, another path, or a failure beside it', async () => {
    const answers = [
      { assets: [], failed: [] },
      { assets: [{ ...VIDEO, path: '/made-up/elsewhere.mov' }], failed: [] },
      { assets: [VIDEO], failed: [{ path: VIDEO.path, error: 'x' }] },
      { assets: [VIDEO, VIDEO], failed: [] }
    ]
    for (const [i, answer] of answers.entries()) {
      probe.mockImplementationOnce(async () => answer)
      const asset = { ...VIDEO, id: `v${i}` }
      useEditor.setState({ project: { ...useEditor.getState().project, assets: [asset] } })
      expect(await useEditor.getState().markUnplayable(asset)).toBe(false)
    }
    expect(useEditor.getState().unplayable).toEqual({})
  })

  it('a refused probe never marks, and nothing is shown', async () => {
    probe.mockImplementation(async () => {
      throw new Error('ffprobe exited with code 1: /made-up/prores master.mov')
    })
    const notices = useEditor.getState().notices
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(false)
    expect(useEditor.getState().unplayable).toEqual({})
    expect(useEditor.getState().notices).toBe(notices)
    expect(logged).not.toHaveBeenCalled()
    expect(warned).not.toHaveBeenCalled()
    logged.mockRestore()
    warned.mockRestore()
  })

  it('asks the probe once per file per session, whatever it answered, however many errors fire', async () => {
    probe.mockImplementation(async () => ({ assets: [], failed: [{ path: VIDEO.path, error: 'gone' }] }))
    const asks = Array.from({ length: 20 }, () => useEditor.getState().markUnplayable(VIDEO))
    expect(await Promise.all(asks)).toEqual(Array(20).fill(false))
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(false)
    expect(probe).toHaveBeenCalledTimes(1)
    // A relink is another file: it is asked about once in its turn.
    const relinked = { ...VIDEO, path: '/made-up/relinked.mov' }
    useEditor.setState({ project: { ...useEditor.getState().project, assets: [relinked] } })
    await useEditor.getState().markUnplayable(relinked)
    expect(probe).toHaveBeenCalledTimes(2)
  })

  it('runs the probes one at a time, in the order asked', async () => {
    const many = Array.from({ length: 30 }, (_, i): MediaAsset => ({ ...VIDEO, id: `m${i}`, path: `/made-up/missing ${i}.mov` }))
    useEditor.setState({ project: { ...useEditor.getState().project, assets: many } })
    let running = 0
    let most = 0
    const order: string[] = []
    probe.mockImplementation(async (paths: string[]) => {
      running++
      most = Math.max(most, running)
      order.push(paths[0])
      await new Promise((r) => setTimeout(r, 1))
      running--
      return { assets: [], failed: [{ path: paths[0], error: 'gone' }] }
    })
    await Promise.all(many.map((a) => useEditor.getState().markUnplayable(a)))
    expect(most).toBe(1)
    expect(order).toEqual(many.map((a) => a.path))
    expect(useEditor.getState().unplayable).toEqual({})
  })

  it('a relink, a removal or the file going offline while the probe is out drops the answer', async () => {
    const cases: ((a: MediaAsset) => MediaAsset[])[] = [
      (a) => [{ ...a, path: '/made-up/relinked.mov' }],
      () => [],
      (a) => [{ ...a, offline: true }]
    ]
    for (const [i, change] of cases.entries()) {
      const asset = { ...VIDEO, id: `r${i}` }
      useEditor.setState({ project: { ...useEditor.getState().project, assets: [asset] } })
      let answer: () => void = () => undefined
      probe.mockImplementationOnce(
        (paths: string[]) => new Promise((resolve) => {
          answer = () => resolve({ assets: [{ ...asset, path: paths[0] }], failed: [] })
        })
      )
      const asked = useEditor.getState().markUnplayable(asset)
      await new Promise((r) => setTimeout(r, 0))
      useEditor.setState({ project: { ...useEditor.getState().project, assets: change(asset) } })
      answer()
      expect(await asked).toBe(false)
    }
    expect(useEditor.getState().unplayable).toEqual({})
  })

  it('is never saved in the project (what Save sends main is the project object), and never an undo step', async () => {
    const project = useEditor.getState().project
    const before = JSON.stringify(project)
    const history = { past: useEditor.getState().past.length, future: useEditor.getState().future.length, dirty: useEditor.getState().dirty }
    expect(await useEditor.getState().markUnplayable(VIDEO)).toBe(true)
    expect(useEditor.getState().project).toBe(project)
    expect(JSON.stringify(useEditor.getState().project)).toBe(before)
    expect(JSON.stringify(useEditor.getState().project)).not.toContain('prores master.mov|')
    expect({ past: useEditor.getState().past.length, future: useEditor.getState().future.length, dirty: useEditor.getState().dirty }).toEqual(history)
  })
})

/*
 * The Preview's two sites, read from its source: the pure rules above are
 * worth nothing if the draw stops asking coversClip (a playing clip covered)
 * or the clip's video stops being watched (nothing ever marked).
 */
describe('the Preview uses the rules', () => {
  const source = readFileSync(join(__dirname, '../../src/renderer/src/components/Preview.tsx'), 'utf8').replace(/\r\n/g, '\n')

  it('draws the card only where coversClip says, with the drawn element, after the offline card', () => {
    const covers = [...source.matchAll(/coversClip\(\s*unplayable\[unplayableKey\(layer\.asset\)\] === true,\s*layer\.element\s*\)/g)]
    expect(covers).toHaveLength(1)
    // No other test of the mark decides the card.
    expect([...source.matchAll(/unplayable\[unplayableKey\(/g)]).toHaveLength(1)
    const offline = source.indexOf("ctx.fillText('Media offline'")
    expect(offline).toBeGreaterThan(-1)
    expect(covers[0].index!).toBeGreaterThan(offline)
    expect(source.indexOf('ctx.fillText(CANNOT_PREVIEW', covers[0].index!)).toBeGreaterThan(covers[0].index!)
  })

  it('watches the clip’s own video, and a spent retry marks the asset, then repaints once the mark has landed', () => {
    const watches = [
      ...source.matchAll(
        /watchVideo\(video, url, asset, \(\) => \{\s*void useEditor\.getState\(\)\.markUnplayable\(asset\)\.then\(\(marked\) => \{\s*if \(marked\) repaint\(\)\s*\}\)\s*\}\)/g
      )
    ]
    expect(watches).toHaveLength(1)
  })
})
