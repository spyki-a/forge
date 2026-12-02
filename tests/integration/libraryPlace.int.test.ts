import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { emptyProject, type MediaAsset } from '../../src/shared/timeline'
import { serializeProject } from '../../src/shared/project'
import { FFMPEG, run } from './output'

/*
 * Main marks what the app brought (docs/BETA.md R2 item 2): every asset
 * 'assets:place' hands back carries `library`, a Library sticker and a still
 * the editor rendered alike; and 'project:open' marks an older project's
 * files that sit in the app's own folders, never the person's. Run through
 * registerIpc against an electron stand-in, as tests/lookIpc.test.ts runs
 * main; the pictures are real PNGs from the bundled ffmpeg's lavfi `color`
 * (older than the floor, tests/oldestFfmpeg.test.ts), probed for real.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0',
    addRecentDocument: () => undefined
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler),
    on: () => undefined,
    removeHandler: () => undefined
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showSaveDialog: async () => null, showOpenDialog: async () => null },
  shell: {},
  systemPreferences: {}
}))

const scratch: string[] = []

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-library-ipc-'))
  scratch.push(electron.userData)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function handler(channel: string): Promise<(payload?: unknown) => Promise<unknown>> {
  const { registerIpc } = await import('../../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const handle = electron.handlers.get(channel)
  if (!handle) throw new Error(`no handler for ${channel}`)
  return async (payload?: unknown) => handle({}, payload)
}

async function png(file: string, colour: string): Promise<void> {
  mkdirSync(join(file, '..'), { recursive: true })
  await run(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=${colour}:s=32x32:d=1`, '-frames:v', '1', file])
}

describe("main's 'assets:place'", () => {
  it('marks a Library sticker and a rendered still as the app’s, each with a real size', async () => {
    // The dev assets root is <app path>/assets: the stand-in's app path is userData.
    await png(join(electron.userData, 'assets', 'stickers', 'dot.png'), 'red')
    await png(join(electron.userData, 'titles', 'solid-x.png'), 'blue')
    const place = await handler('assets:place')
    const sticker = (await place({ file: 'stickers/dot.png', fps: 30 })) as MediaAsset
    const solid = (await place({ file: join(electron.userData, 'titles', 'solid-x.png'), fps: 30 })) as MediaAsset
    for (const asset of [sticker, solid]) {
      expect(asset.size).toBeGreaterThan(0)
      expect(asset.library).toBe(true)
    }
  }, 30_000)
})

describe("main's 'project:open'", () => {
  it('marks an older project’s files in the app’s folders, and not the person’s', async () => {
    const own = join(electron.userData, 'Weddings', 'Bride.png')
    const raster = join(electron.userData, 'raster', '0123abcd.png')
    const title = join(electron.userData, 'titles', 'clip-1.png')
    for (const file of [own, raster, title]) await png(file, 'green')
    const asset = (id: string, path: string): MediaAsset => ({
      id, path, name: basename(path), kind: 'image', durationFrames: 90, width: 32, height: 32, fps: null, hasVideo: true, hasAudio: false, size: 100
    })
    const file = join(electron.userData, 'old.forge')
    writeFileSync(file, JSON.stringify(serializeProject({ ...emptyProject(), assets: [asset('own', own), asset('raster', raster), asset('title', title)] })))
    const opened = (await (await handler('project:open'))(file)) as { project: { assets: MediaAsset[] } }
    const library = Object.fromEntries(opened.project.assets.map((a) => [a.id, a.library === true]))
    expect(library).toEqual({ own: false, raster: true, title: true })
  }, 30_000)
})
