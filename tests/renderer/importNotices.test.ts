import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type MediaAsset } from '@shared/timeline'
import { PLAIN_FILE_UNREADABLE } from '@shared/errorText'
import type { DroppedMedia } from '@shared/dropped'

/*
 * An import's failures and its running count, through the REAL store
 * (POLISH.md Round 6 items 3 and 5): Choose (the URL tile's own file), Upload
 * (importAssets) and a drop (importDropped) each give ONE notice for all the
 * files that would not come in, the reason through plainError; and the pool's
 * "Importing N files…" reads `importing`, raised while main probes and
 * lowered however the probe ends. window.forge is the test's own.
 */

const { useEditor } = await import('../../src/renderer/src/store')
const state = () => useEditor.getState()

const video = (path: string): MediaAsset => ({
  id: `a-${path}`, path, name: path.split('/').pop()!, kind: 'video', durationFrames: 300,
  width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10
})

/** A helper-style failure as main sends it: a path and ffprobe's words. plainError makes it the file sentence. */
const RAW = (path: string): string => `${path}: Invalid data found when processing input`

let probe: (paths: string[]) => Promise<{ assets: MediaAsset[]; failed: { path: string; error: string }[] }>
let listed: DroppedMedia = { loose: [], folders: [] }
let pickAnswer: string[] = []

beforeEach(() => {
  probe = async (paths) => ({ assets: [], failed: paths.map((path) => ({ path, error: RAW(path) })) })
  listed = { loose: [], folders: [] }
  pickAnswer = []
  vi.stubGlobal('window', {
    forge: {
      probe: (paths: string[]) => probe(paths),
      listDropped: async () => listed,
      pickMedia: async () => pickAnswer
    }
  })
  useEditor.setState({ ...useEditor.getInitialState(), project: emptyProject(), past: [], future: [], notices: [] })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const texts = (): string[] => state().notices.map((n) => n.text)
const shoot = (n: number): string[] => Array.from({ length: n }, (_, i) => `/Volumes/CARD/DCIM/clip ${i + 1}.mp4`)

/** A probe held until `release`: the count is read while it waits. */
function held(): { release: () => void; fail: () => void } {
  let release = (): void => undefined
  let fail = (): void => undefined
  probe = (paths) =>
    new Promise((resolve, reject) => {
      release = () => resolve({ assets: paths.map(video), failed: [] })
      fail = () => reject(new Error('Error invoking remote method \'media:probe\': boom'))
    })
  return { release: () => release(), fail: () => fail() }
}
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('one notice for the files an import could not take in (Round 6 item 3)', () => {
  it('Upload: twelve failures are one notice, each shown name once, the reason in plain words once', async () => {
    await state().importAssets(shoot(12))
    expect(texts()).toEqual([`12 files could not be imported: clip 1.mp4, clip 2.mp4, clip 3.mp4 and 9 more. ${PLAIN_FILE_UNREADABLE}`])
    const [text] = texts()
    expect([...text.matchAll(/clip 1\.mp4/g)]).toHaveLength(1)
    expect(text).not.toContain('Invalid data')
    expect(text).not.toContain('DCIM')
  })

  it('Upload: one failure keeps "<name>: <reason>", the reason through plainError', async () => {
    await state().importAssets(shoot(1))
    expect(texts()).toEqual([`clip 1.mp4: ${PLAIN_FILE_UNREADABLE}`])
  })

  it('a drop: one notice for a folder’s failures and a loose file’s together, beside the files that came in', async () => {
    listed = { loose: ['/Volumes/CARD/loose.mp4'], folders: [{ name: 'Day 1', files: ['/d/Day 1/good.mp4', '/d/Day 1/bad.mp4', '/d/Day 1/worse.mp4'], capped: false }] }
    probe = async (paths) => ({
      assets: paths.filter((p) => p.endsWith('good.mp4')).map(video),
      failed: paths.filter((p) => !p.endsWith('good.mp4')).map((path) => ({ path, error: RAW(path) }))
    })
    await state().importDropped(['/Volumes/CARD/loose.mp4', '/d/Day 1'])
    expect(texts()).toEqual([`3 files could not be imported: loose.mp4, bad.mp4 and worse.mp4. ${PLAIN_FILE_UNREADABLE}`])
    expect(state().project.assets.map((a) => a.name)).toEqual(['good.mp4'])
  })

  it('a drop: one failure keeps "<name>: <reason>"', async () => {
    listed = { loose: ['/Volumes/CARD/loose.mp4'], folders: [] }
    await state().importDropped(['/Volumes/CARD/loose.mp4'])
    expect(texts()).toEqual([`loose.mp4: ${PLAIN_FILE_UNREADABLE}`])
  })

  it('Choose: one notice, "<name>: <reason>" in plain words; and one even if main answered twice', async () => {
    pickAnswer = ['/Volumes/CARD/talk.mp4']
    await state().chooseSourceFile()
    expect(texts()).toEqual([`talk.mp4: ${PLAIN_FILE_UNREADABLE}`])
    useEditor.setState({ notices: [] })
    probe = async (paths) => ({ assets: [], failed: [...paths, '/Volumes/CARD/other.mp4'].map((path) => ({ path, error: RAW(path) })) })
    await state().chooseSourceFile()
    expect(texts()).toEqual([`2 files could not be imported: talk.mp4 and other.mp4. ${PLAIN_FILE_UNREADABLE}`])
  })
})

describe('the pool’s count of the files being imported (Round 6 item 5)', () => {
  it('rises by an Upload’s new files while main probes them, and falls when it is done', async () => {
    expect(state().importing).toBe(0)
    const probing = held()
    const upload = state().importAssets(shoot(300))
    await tick()
    expect(state().importing).toBe(300)
    probing.release()
    await upload
    expect(state().importing).toBe(0)
    expect(state().project.assets).toHaveLength(300)
  })

  it('rises by a drop’s files once it is listed, and falls when it is done', async () => {
    listed = { loose: ['/a/one.mp4', '/a/two.mp4'], folders: [{ name: 'F', files: ['/a/F/three.mp4'], capped: false }] }
    const probing = held()
    const drop = state().importDropped(['/a/one.mp4', '/a/two.mp4', '/a/F'])
    await tick()
    expect(state().importing).toBe(3)
    probing.release()
    await drop
    expect(state().importing).toBe(0)
  })

  it('falls when the probe throws, for an Upload and for a drop', async () => {
    let probing = held()
    const upload = state().importAssets(shoot(4))
    await tick()
    expect(state().importing).toBe(4)
    probing.fail()
    await upload
    expect(state().importing).toBe(0)

    listed = { loose: ['/a/one.mp4'], folders: [] }
    probing = held()
    const drop = state().importDropped(['/a/one.mp4'])
    await tick()
    expect(state().importing).toBe(1)
    probing.fail()
    await drop
    expect(state().importing).toBe(0)
    // Each said once, in plain words.
    expect(texts()).toHaveLength(2)
  })

  it('sums imports in flight, whichever starts first, and each takes off only its own', async () => {
    const first = held()
    const upload = state().importAssets(shoot(5))
    await tick()
    listed = { loose: ['/b/x.mp4', '/b/y.mp4'], folders: [] }
    const second = held()
    const drop = state().importDropped(['/b/x.mp4', '/b/y.mp4'])
    await tick()
    expect(state().importing).toBe(7)
    first.release()
    await upload
    expect(state().importing).toBe(2)
    // An Upload while the drop still runs adds to it.
    const third = held()
    const again = state().importAssets(['/c/z.mp4'])
    await tick()
    expect(state().importing).toBe(3)
    second.release()
    await drop
    expect(state().importing).toBe(1)
    third.release()
    await again
    expect(state().importing).toBe(0)
  })

  it('is never saved or undone: it is not in the project', async () => {
    const probing = held()
    const upload = state().importAssets(shoot(2))
    await tick()
    expect(JSON.stringify(state().project)).not.toContain('importing')
    probing.release()
    await upload
    expect(state().past.every((p) => !JSON.stringify(p).includes('importing'))).toBe(true)
  })

  it('New while files are read: the project now open has no line about them, and only its own imports count (Round 10, 10.16)', async () => {
    for (const first of [
      () => state().importAssets(shoot(5)),
      () => {
        listed = { loose: shoot(5), folders: [] }
        return state().importDropped(['/drop'])
      }
    ]) {
      useEditor.setState({ ...useEditor.getInitialState(), project: emptyProject(), past: [], future: [], notices: [] })
      const closed = held()
      const old = first()
      await tick()
      expect(state().importing).toBe(5)
      state().newProject()
      expect(state().importing).toBe(0)
      const open = held()
      const own = state().importAssets(['/c/one.mp4', '/c/two.mp4'])
      await tick()
      expect(state().importing).toBe(2)
      closed.release()
      await old
      expect(state().importing).toBe(2)
      open.release()
      await own
      expect(state().importing).toBe(0)
      expect(state().project.assets.map((a) => a.path)).toEqual(['/c/one.mp4', '/c/two.mp4'])
    }
  })
})

/*
 * Fine-tuning Round 10, 10.15: the same files asked for again while the first
 * import is still being read. Each file is in the project once, in one undo step.
 */
describe('the same files imported twice at once', () => {
  const FILES = ['/d/Day 1/a.mp4', '/d/Day 1/b.mp4']
  const paths = (): string[] => state().project.assets.map((a) => a.path)

  it('a folder dropped twice: each file once, in the folder, one undo step', async () => {
    listed = { loose: [], folders: [{ name: 'Day 1', files: FILES, capped: false }] }
    const first = held()
    const one = state().importDropped(['/d/Day 1'])
    await tick()
    const second = held()
    const two = state().importDropped(['/d/Day 1'])
    await tick()
    first.release()
    second.release()
    await Promise.all([one, two])
    expect(paths()).toEqual(FILES)
    expect(state().project.assets.map((a) => a.folder)).toEqual(['Day 1', 'Day 1'])
    expect(state().project.folders).toEqual(['Day 1'])
    expect(state().past).toHaveLength(1)
    expect(state().importing).toBe(0)
  })

  it('Upload pressed twice: one asset for each file, one undo step', async () => {
    const first = held()
    const one = state().importAssets(FILES)
    await tick()
    const second = held()
    const two = state().importAssets(FILES)
    await tick()
    first.release()
    second.release()
    await Promise.all([one, two])
    expect(paths()).toEqual(FILES)
    expect(state().past).toHaveLength(1)
  })

  it('a folder dropped while Upload still reads one of its files: that file is there once, and in the folder', async () => {
    listed = { loose: [], folders: [{ name: 'Day 1', files: FILES, capped: false }] }
    const first = held()
    const one = state().importAssets([FILES[1]])
    await tick()
    const second = held()
    const two = state().importDropped(['/d/Day 1'])
    await tick()
    first.release()
    await one
    second.release()
    await two
    expect(paths()).toEqual([FILES[1], FILES[0]])
    expect(state().project.assets.map((a) => a.folder)).toEqual(['Day 1', 'Day 1'])
  })
})
