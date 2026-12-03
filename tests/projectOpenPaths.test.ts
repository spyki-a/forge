import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serializeProject } from '@shared/project'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import { richProject } from './fixtures/richProject'

/*
 * Security review B5, from the side of a stranger's project, through main's
 * real handlers (registerIpc, as tests/lookIpc.test.ts runs it): a project
 * whose files name a network share or an address. On Windows, merely asking
 * whether `\\host\share\a.jpg` exists reaches out to that host (and hands it
 * the person's sign-in hash); an address handed to ffmpeg is fetched.
 *
 * Every file-system and child-process call main makes is RECORDED here, and
 * any call naming the made-up host is answered with a fake failure instead of
 * being passed on, so nothing leaves this computer even if the guard is
 * missing. Opening the project must make no such call at all, and its files
 * come back marked missing — the state the app already shows for a file it
 * cannot find — never dropped and never repointed.
 */

const HOST = 'attacker.example'

const electron = vi.hoisted(() => ({
  userData: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(),
  revealed: [] as string[]
}))

const touched = vi.hoisted(() => [] as string[])

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  const recorded = <F extends (...a: never[]) => unknown>(name: string, fn: F): F =>
    ((path: unknown, ...rest: unknown[]) => {
      touched.push(`${name} ${String(path)}`)
      if (String(path).includes('attacker.example')) return Promise.reject(new Error('ENOENT (not passed on)'))
      return (fn as unknown as (...a: unknown[]) => unknown)(path, ...rest)
    }) as unknown as F
  return {
    ...real,
    access: recorded('access', real.access),
    stat: recorded('stat', real.stat),
    open: recorded('open', real.open),
    readFile: recorded('readFile', real.readFile),
    readdir: recorded('readdir', real.readdir)
  }
})

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  return {
    ...real,
    spawn: ((cmd: string, args: string[], ...rest: unknown[]) => {
      touched.push(`spawn ${cmd} ${args.join(' ')}`)
      if (args.join(' ').includes('attacker.example')) throw new Error('not passed on')
      return (real.spawn as (...a: unknown[]) => unknown)(cmd, args, ...rest)
    }) as typeof real.spawn,
    execFile: ((cmd: string, args: string[], ...rest: unknown[]) => {
      touched.push(`execFile ${cmd} ${(args ?? []).join(' ')}`)
      if ((args ?? []).join(' ').includes('attacker.example')) throw new Error('not passed on')
      return (real.execFile as (...a: unknown[]) => unknown)(cmd, args, ...rest)
    }) as typeof real.execFile
  }
})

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
  dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { showItemInFolder: (path: string) => electron.revealed.push(path) },
  systemPreferences: {}
}))

const scratch: string[] = []
let dir = ''

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.revealed.length = 0
  touched.length = 0
  dir = mkdtempSync(join(tmpdir(), 'forge-b5-'))
  electron.userData = dir
  scratch.push(dir)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

async function handler(channel: string): Promise<(payload?: unknown) => Promise<unknown>> {
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
  const handle = electron.handlers.get(channel)
  if (!handle) throw new Error(`no handler for ${channel}`)
  return async (payload?: unknown) => handle({}, payload)
}

const reachedHost = (): string[] => touched.filter((t) => t.includes(HOST))

describe('opening a stranger’s project that names a share or an address (B5)', () => {
  it('looks for none of its files anywhere but this computer, and marks them missing', async () => {
    const project = richProject(dir)
    // One file of this computer that is there, to show finding still works.
    writeFileSync(project.assets[0].path, 'not really a video')
    const hostile: [number, string][] = [
      [1, `\\\\${HOST}\\s\\bride.png`],
      [2, `https://${HOST}/song.mp3`],
      [5, `//${HOST}/s/card.png`]
    ]
    for (const [i, path] of hostile) {
      project.assets[i].path = path
      project.assets[i].relativeTo = undefined
      if (i !== 5) project.assets[i].source = undefined
    }
    project.assets[3].frames!.pattern = `\\\\${HOST}\\s\\%05d.png`
    project.assets[4].matte = `smb://${HOST}/s/matte.png`
    project.parallax!['asset-photo'].layers[0].file = `\\\\${HOST}\\s\\plane.png`
    project.clips[0].color.lut = { file: `\\\\${HOST}\\s\\look.cube`, intensity: 1 }
    const file = join(dir, 'hostile.forge')
    writeFileSync(file, JSON.stringify(serializeProject(project, { appVersion: '0.1.0' })))

    const opened = (await (await handler('project:open'))(file)) as { project: typeof project }

    expect(reachedHost()).toEqual([])
    expect(opened.project.assets[0].offline).toBeUndefined()
    for (const i of [1, 2, 3, 4, 5]) expect(opened.project.assets[i].offline, String(i)).toBe(true)
    // Kept as written, so the person can see what was named and relink it.
    for (const [i, path] of hostile) expect(opened.project.assets[i].path).toBe(path)
    expect(opened.project.parallax?.['asset-photo']).toBeUndefined()
    expect(opened.project.clips[0].color.lut).toBeUndefined()
    // The local ones were still looked for.
    expect(touched).toContain(`access ${project.assets[0].path}`)
  })

  it('finds the footage beside a project kept on a network drive, and only there', async () => {
    const { locateAsset } = await import('../src/main/imports')
    const asset = { ...richProject(dir).assets[0], path: `\\\\${HOST}\\elsewhere\\a.mp4`, relativeTo: 'clips/a.mp4' }
    const found = await locateAsset(asset, `\\\\${HOST}\\proj`, [`\\\\${HOST}\\other`])
    expect(found.offline).toBe(true)
    // The one place looked in on the share is the folder the person opened the project from.
    expect(reachedHost()).toEqual([`access \\\\${HOST}\\proj\\clips\\a.mp4`])
  })

  it('a self-drawn file (size 0) naming an address is missing, not handed on', async () => {
    const { locateAsset } = await import('../src/main/imports')
    const card = richProject(dir).assets[5]
    expect(card.size).toBe(0)
    expect((await locateAsset({ ...card, path: `concat:/etc/hosts|/etc/hosts` }, dir, [])).offline).toBe(true)
    expect((await locateAsset({ ...card, path: '' }, dir, [])).offline).toBeUndefined()
    expect((await locateAsset(card, dir, [])).offline).toBeUndefined()
  })
})

describe('the window’s file requests that reach outside on their own (B5)', () => {
  it('Show in Finder shows a file of this computer, never a share’s', async () => {
    const reveal = await handler('shell:reveal')
    await reveal(`\\\\${HOST}\\s\\a.mp4`)
    await reveal(`//${HOST}/s/a.mp4`)
    expect(electron.revealed).toEqual([])
    await reveal(join(dir, 'a.mp4'))
    expect(electron.revealed).toEqual([join(dir, 'a.mp4')])
  })

  it('a waveform is never drawn from a share or an address', async () => {
    const peaks = await handler('media:peaks')
    for (const path of [`\\\\${HOST}\\s\\a.mp3`, `https://${HOST}/a.mp3`, `tcp://${HOST}:9`]) {
      await expect(peaks({ path }), path).rejects.toThrow(NOT_A_LOCAL_FILE)
    }
    expect(reachedHost()).toEqual([])
  })

  it('a file’s key is not looked up on a share; a local one still is', async () => {
    const keys = await handler('media:fileKeys')
    const local = join(dir, 'k.mp4')
    writeFileSync(local, 'x')
    const answer = (await keys({ paths: [`\\\\${HOST}\\s\\a.mp4`, local] })) as Record<string, string | null>
    expect(answer[`\\\\${HOST}\\s\\a.mp4`]).toBeNull()
    expect(answer[local]).toMatch(/^1:\d+$/)
    expect(reachedHost()).toEqual([])
  })
})
