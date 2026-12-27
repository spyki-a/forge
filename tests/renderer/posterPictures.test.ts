import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/*
 * The pictures of the small posters (posterCanvas.ts), kept small in memory:
 * read once each, and never more of them than a page of thirty rows needs.
 */
vi.mock('../../src/renderer/src/textCanvas', () => ({ drawTextOnto: () => undefined }))

const read: string[] = []
const broken = new Set<string>()
beforeEach(() => {
  read.length = 0
  vi.resetModules()
  vi.stubGlobal('Image', class {
    src = ''
    naturalWidth = 4000
    naturalHeight = 3000
    async decode(): Promise<void> {
      read.push(this.src)
      if ([...broken].some((name) => this.src.includes(name))) throw new Error('no picture')
    }
  })
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ({ drawImage: () => undefined }) }) })
})
afterEach(() => vi.unstubAllGlobals())
const load = (): Promise<typeof import('../../src/renderer/src/posterCanvas')> => import('../../src/renderer/src/posterCanvas')
const read1 = (): Promise<void> => new Promise((go) => setTimeout(go, 0))

it('a picture is read once, small, and whoever waits for it is told; one that cannot be read is asked for again', async () => {
  const { pictureAt, wantPictures } = await load()
  let told = 0
  wantPictures(['/a.jpg', '/b.jpg'], () => (told += 1))
  wantPictures(['/a.jpg'], () => (told += 1))
  const stop = wantPictures(['/a.jpg'], () => (told += 100))
  stop()
  expect(pictureAt('/a.jpg')).toBeNull()
  await read1()
  expect([read.length, told]).toEqual([2, 3])
  expect([pictureAt('/a.jpg')!.width, pictureAt('/a.jpg')!.height]).toEqual([480, 360])
  broken.add('gone')
  wantPictures(['/gone.jpg'], () => undefined)
  await read1()
  expect(pictureAt('/gone.jpg')).toBeNull()
  broken.clear()
  wantPictures(['/gone.jpg'], () => undefined)
  await read1()
  expect(pictureAt('/gone.jpg')).not.toBeNull()
})

it('no more than 240 are kept, and the first to go is what nobody asked for the longest', async () => {
  const { pictureAt, wantPictures } = await load()
  const names = Array.from({ length: 300 }, (_, i) => `/p${i}.jpg`)
  for (const name of names) {
    wantPictures([name], () => undefined)
    await read1()
    // The first row is drawn again and again.
    wantPictures([names[0]], () => undefined)
  }
  const kept = names.filter((name) => pictureAt(name))
  expect(kept).toHaveLength(240)
  expect(kept[0]).toBe(names[0])
  expect(read.filter((src) => src.includes('p0.jpg'))).toHaveLength(1)
  expect(kept[1]).toBe(names[61])
})
