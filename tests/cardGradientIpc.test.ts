import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/*
 * 'titles:solid' (src/main/ipc.ts) takes one more field, `gradient`, and hands
 * renderSolid only what the checking door built from it (cardColour.ts); a
 * flat card is asked for as before (docs/SECURITY.md §13). renderSolid is
 * stood in, recording what it was asked, as in titlesPinIpc.test.ts.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  asked: [] as Record<string, unknown>[]
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0-beta.2',
    addRecentDocument: () => undefined
  },
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, handler),
    on: () => undefined,
    removeHandler: () => undefined
  },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: {},
  shell: {},
  systemPreferences: {},
  clipboard: { writeText: async () => undefined }
}))

vi.mock('../src/main/titles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/titles')>()
  return {
    ...real,
    renderSolid: async (options: Record<string, unknown>) => {
      electron.asked.push(options)
      return '/drawn/solid.png'
    }
  }
})

const scratch: string[] = []

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.asked = []
  electron.userData = mkdtempSync(join(tmpdir(), 'forge-solid-ipc-'))
  scratch.push(electron.userData)
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function channel(): Promise<(payload: unknown) => Promise<unknown>> {
  const log = await import('../src/main/log')
  log.initLog({ dir: join(electron.userData, 'logs'), home: '/Users/nobody', secrets: () => [] })
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const handle = electron.handlers.get('titles:solid')
  if (!handle) throw new Error('no titles:solid')
  return async (payload) => handle({}, payload)
}

const FLAT = { color: '#ff0000', opacity: 0.5, clipId: 'solid-1', width: 1080, height: 1920 }

describe("'titles:solid' and a card's gradient", () => {
  it('passes a good one on, as the three things a gradient is', async () => {
    const call = await channel()
    await call({ ...FLAT, gradient: { to: '#0000ff', via: '#00ff00', angle: 405, href: 'http://x' } })
    expect(electron.asked).toEqual([{ ...FLAT, gradient: { to: '#0000ff', via: '#00ff00', angle: 45 } }])
  })

  it('and a glow, as its four things, each held inside its bounds', async () => {
    const call = await channel()
    await call({ ...FLAT, gradient: { to: '#0000ff', angle: 45, round: { x: 0.25, y: '"/>', size: 40, centre: 'from', href: 'http://x' } } })
    expect(electron.asked).toEqual([{ ...FLAT, gradient: { to: '#0000ff', angle: 45, round: { x: 0.25, y: 0.5, size: 2, centre: 'from' } } }])
  })

  it('and a shape, as the numbers it has, each held inside its bounds; one that is none is the whole card', async () => {
    const call = await channel()
    await call({ ...FLAT, shape: { kind: 'burst', points: 1e9, deep: '"/>', href: 'http://x' } })
    await call({ ...FLAT, shape: { kind: 'heart' } })
    await call({ ...FLAT, shape: 'circle' })
    expect(electron.asked).toEqual([{ ...FLAT, shape: { kind: 'burst', points: 60, deep: 0.82 } }, FLAT, FLAT])
  })

  it('is drawn at a whole number of pixels that a picture can have, whatever size was sent', async () => {
    const call = await channel()
    const sizes: [unknown, unknown, number, number][] = [
      [1080, 1920, 1080, 1920],
      [1080.4, 1919.5, 1080, 1920],
      [-5, 0, 1, 1],
      [1e12, 32_768, 32_767, 32_767],
      [NaN, Infinity, 1920, 1080],
      ['1080', null, 1920, 1080],
      [undefined, [1080], 1920, 1080]
    ]
    for (const [width, height] of sizes) await call({ ...FLAT, width, height })
    expect(electron.asked.map((o) => [o.width, o.height])).toEqual(sizes.map(([, , w, h]) => [w, h]))
  })

  it('draws a flat card for none and for a bad one, and writes nothing of it in the log', async () => {
    const said = vi.fn()
    for (const way of ['log', 'info', 'warn', 'error'] as const) vi.spyOn(console, way).mockImplementation(said)
    const call = await channel()
    const bad = [undefined, null, 'x', 7, [], {}, { to: 'url(http://bad-stop)', angle: 0 }, { to: '"/><image href="http://bad-stop"/>', angle: 0 }]
    for (const gradient of bad) await call({ ...FLAT, gradient })
    await call(FLAT)
    expect(electron.asked).toHaveLength(bad.length + 1)
    for (const asked of electron.asked) {
      expect(asked).toEqual(FLAT)
      expect(asked.gradient).toBeUndefined()
    }
    expect(said.mock.calls.flat().join(' ')).not.toContain('bad-stop')
    const logs = join(electron.userData, 'logs')
    // No line at all makes no folder.
    for (const name of existsSync(logs) ? readdirSync(logs) : []) expect(readFileSync(join(logs, name), 'utf8')).not.toContain('bad-stop')
  })
})
