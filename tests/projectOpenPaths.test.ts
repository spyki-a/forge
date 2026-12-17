import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
  revealed: [] as string[],
  /** What the next open dialog answers: the person's pick. */
  picked: null as string[] | null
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
  dialog: {
    showSaveDialog: async () => ({ canceled: true }),
    showOpenDialog: async () => (electron.picked ? { canceled: false, filePaths: electron.picked } : { canceled: true, filePaths: [] })
  },
  shell: { showItemInFolder: (path: string) => electron.revealed.push(path) },
  systemPreferences: {}
}))

const scratch: string[] = []
let dir = ''

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.revealed.length = 0
  electron.picked = null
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

  it('looks for nothing on a share, even beside a project kept on one: a share’s file would not export', async () => {
    const { locateAsset } = await import('../src/main/imports')
    const asset = { ...richProject(dir).assets[0], path: `\\\\${HOST}\\elsewhere\\a.mp4`, relativeTo: 'clips/a.mp4' }
    const found = await locateAsset(asset, `\\\\${HOST}\\proj`, [`\\\\${HOST}\\other`])
    expect(found.offline).toBe(true)
    expect(reachedHost()).toEqual([])
    // Beside a project on this computer (a share mapped to a drive letter is one), it is still found.
    const local = join(dir, 'clips')
    mkdirSync(local, { recursive: true })
    writeFileSync(join(local, 'a.mp4'), 'x')
    expect((await locateAsset(asset, dir, [])).offline).toBeUndefined()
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

describe('a file the person picks from a network share (B5): refused in its own words where it comes in', () => {
  const share = `\\\\${HOST}\\wedding\\ceremony.mp4`

  it('an import of a share’s file is refused with the share’s sentence, and the file is never looked at', async () => {
    const probe = await handler('media:probe')
    const local = join(dir, 'not-a-video.mp4')
    writeFileSync(local, 'x')
    const answer = (await probe({ paths: [share, `//${HOST}/w/a.mp4`, `https://${HOST}/a.mp4`, local], fps: 30 })) as {
      assets: unknown[]
      failed: { path: string; error: string }[]
    }
    const refused = answer.failed.filter((f) => f.error === NOT_A_LOCAL_FILE).map((f) => f.path)
    expect(refused).toEqual([share, `//${HOST}/w/a.mp4`, `https://${HOST}/a.mp4`])
    expect(NOT_A_LOCAL_FILE).not.toMatch(/no longer where/)
    expect(reachedHost()).toEqual([])
    // A file of this computer is still probed (it fails as not a video, for its own reason).
    expect(answer.failed.find((f) => f.path === local)?.error).not.toBe(NOT_A_LOCAL_FILE)
  })

  it('a relink to a share’s file or folder is refused, and nothing on it is read', async () => {
    const relink = await handler('project:relink')
    const assets = [{ id: 'a1', path: join(dir, 'gone.mp4'), size: 1 }]
    electron.picked = [share]
    await expect(relink({ assets, assetId: 'a1' })).rejects.toThrow(NOT_A_LOCAL_FILE)
    electron.picked = [`\\\\${HOST}\\wedding`]
    await expect(relink({ assets })).rejects.toThrow(NOT_A_LOCAL_FILE)
    expect(reachedHost()).toEqual([])
    // A folder of this computer is still searched.
    electron.picked = [dir]
    await expect(relink({ assets })).resolves.toEqual({})
    expect(touched).toContain(`readdir ${dir}`)
  })

  it('a look on a share is refused when it is picked', async () => {
    const pick = await handler('dialog:pickLut')
    electron.picked = [`\\\\${HOST}\\looks\\warm.cube`]
    await expect(pick()).rejects.toThrow(NOT_A_LOCAL_FILE)
    electron.picked = [join(dir, 'warm.cube')]
    await expect(pick()).resolves.toBe(join(dir, 'warm.cube'))
  })
})

describe('the preview’s own requests for a stranger’s project (B5)', () => {
  const request = (path: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    path, inPoint: 0, duration: 30, first: 0, count: 4, fps: 30, size: { width: 160, height: 90 }, maxEdge: 960, ...extra
  })

  it('a screen card’s or a moment’s frames are never pulled from a share or an address', async () => {
    const frames = await handler('moments:frames')
    for (const path of [`\\\\${HOST}\\s\\rec.mp4`, `//${HOST}/s/rec.mp4`, `https://${HOST}/rec.mp4`, `concat:/a|/b`]) {
      await expect(frames(request(path)), path).rejects.toThrow(NOT_A_LOCAL_FILE)
    }
    expect(reachedHost()).toEqual([])
    expect(touched.filter((t) => t.startsWith('stat ') || t.startsWith('execFile '))).toEqual([])
  })

  it('a pull whose numbers are not numbers is refused before anything is read', async () => {
    const frames = await handler('moments:frames')
    const local = join(dir, 'rec.mp4')
    for (const extra of [{ fps: Number.NaN }, { first: Infinity }, { crop: { x: '0,metadata=mode=print', y: 0, width: 10, height: 10 } }, { speed: '2' }]) {
      await expect(frames(request(local, extra)), JSON.stringify(extra)).rejects.toThrow()
    }
    expect(touched.filter((t) => t.includes(local))).toEqual([])
  })

  it('a missing recording is never asked for: the card and the moment build no request for it', async () => {
    const { screenCardFootage } = await import('@shared/graphics/screenCard')
    const { momentTextures } = await import('@shared/render/momentTextures')
    const project = richProject(dir)
    const footage = project.clips.find((c) => c.id === 'clip-footage-1')!
    const asset = project.assets.find((a) => a.id === footage.assetId)!
    const card = { data: { template: 'screen-card', clipId: footage.id } } as never
    expect(screenCardFootage(project, card, footage.start, 4, 30)).not.toBeNull()
    const missing = { ...project, assets: project.assets.map((a) => (a.id === asset.id ? { ...a, path: `\\\\${HOST}\\s\\rec.mp4`, offline: true } : a)) }
    expect(screenCardFootage(missing, card, footage.start, 4, 30)).toBeNull()
    // A whip over the cut between two shots of the same footage.
    const second = project.clips.find((c) => c.id === 'clip-footage-2')!
    const cut = (p: typeof project): typeof project => ({
      ...p,
      clips: [{ ...footage, start: 0, duration: 60, steady: undefined }, { ...second, trackId: footage.trackId, assetId: footage.assetId, start: 60, duration: 60, steady: undefined }]
    })
    const whip = { kind: 'whip-blur', from: { clipId: footage.id }, to: { clipId: second.id }, seconds: 0.4, intensity: 0.5, seed: 1 } as never
    const before = momentTextures(cut(project), whip, 54)
    expect(before?.from?.footage?.path).toBe(asset.path)
    expect(before?.to.footage?.path).toBe(asset.path)
    expect(momentTextures(cut(missing), whip, 54)).toBeNull()
  })

  it('a title’s template on a share is never read, by the bake or by its slots', async () => {
    const render = await handler('titles:render')
    const slots = await handler('titles:slots')
    for (const template of [`\\\\${HOST}\\s\\t.svg`, `//${HOST}/s/t.svg`]) {
      await expect(render({ template, texts: [], clipId: 'title-1', width: 16, height: 16 }), template).rejects.toThrow()
      await expect(slots(template), template).rejects.toThrow()
    }
    expect(reachedHost()).toEqual([])
  })
})

/*
 * Round 1, item 6: a project from the other computer names the files the app
 * made there by that computer's app folder. Opened here, through the real
 * project:open, they are found in this computer's same folder. userData is a
 * folder named `3dit`, as the installed app's is. Both shapes of path are
 * tried on every system: both are accepted on both (localPath.ts).
 */
describe('a project from the other computer: what the app made there is found in this computer’s app folder (item 6)', () => {
  const FOREIGN = {
    windows: 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit',
    mac: '/Users/Ravi Kumar/Library/Application Support/3dit'
  }
  const foreign = (shape: 'windows' | 'mac', ...rest: string[]): string =>
    shape === 'windows' ? [FOREIGN.windows, ...rest].join('\\') : [FOREIGN.mac, ...rest].join('/')

  async function openWith(edit: (project: ReturnType<typeof richProject>) => void): Promise<ReturnType<typeof richProject>> {
    electron.userData = join(dir, '3dit')
    const project = richProject(dir)
    edit(project)
    const file = join(dir, 'from-the-other-computer.forge')
    writeFileSync(file, JSON.stringify(serializeProject(project, { appVersion: '0.1.0' })))
    const opened = (await (await handler('project:open'))(file)) as { project: typeof project }
    return opened.project
  }
  const place = (...rest: string[]): string => {
    const at = join(dir, '3dit', ...rest)
    mkdirSync(join(at, '..'), { recursive: true })
    writeFileSync(at, 'x')
    return at
  }
  const sticker = (p: ReturnType<typeof richProject>) => p.assets.find((a) => a.id === 'asset-sticker')!
  const song = (p: ReturnType<typeof richProject>) => p.assets.find((a) => a.id === 'asset-song')!

  for (const shape of ['windows', 'mac'] as const) {
    it(`a Library sticker and its matte, named in a ${shape} app folder, come back here`, async () => {
      const colour = place('assets', 'library', 'stickers', 'heart.mp4')
      const matte = place('assets', 'library', 'stickers', 'heart.matte.mp4')
      const opened = await openWith((p) => {
        Object.assign(sticker(p), {
          path: foreign(shape, 'assets', 'library', 'stickers', 'heart.mp4'),
          matte: foreign(shape, 'assets', 'library', 'stickers', 'heart.matte.mp4'),
          relativeTo: undefined
        })
      })
      expect(sticker(opened).offline).toBeUndefined()
      expect(sticker(opened).path).toBe(colour)
      expect(sticker(opened).matte).toBe(matte)
    })

    it(`a ${shape} voice-over copied into this computer’s voiceover folder is found; one not copied stays missing`, async () => {
      const take = place('voiceover', 'Voice-over take 1 mj0k3x2.wav')
      const found = await openWith((p) => {
        Object.assign(song(p), { path: foreign(shape, 'voiceover', 'Voice-over take 1 mj0k3x2.wav'), relativeTo: undefined })
      })
      expect(song(found).offline).toBeUndefined()
      expect(song(found).path).toBe(take)
      const gone = foreign(shape, 'voiceover', 'Voice-over take 2 mj0k3x9.wav')
      const missing = await openWith((p) => {
        Object.assign(song(p), { path: gone, relativeTo: undefined })
      })
      expect(song(missing).offline).toBe(true)
      expect(song(missing).path).toBe(gone)
    })
  }

  it('a sticker found here whose matte is not keeps its old matte and is not marked missing (as before)', async () => {
    const colour = place('assets', 'library', 'stickers', 'heart.mp4')
    const oldMatte = foreign('mac', 'assets', 'library', 'stickers', 'heart.matte.mp4')
    const opened = await openWith((p) => {
      Object.assign(sticker(p), { path: foreign('mac', 'assets', 'library', 'stickers', 'heart.mp4'), matte: oldMatte, relativeTo: undefined })
    })
    expect(sticker(opened).offline).toBeUndefined()
    expect(sticker(opened).path).toBe(colour)
    expect(sticker(opened).matte).toBe(oldMatte)
  })

  it('a path that climbs out of the app folder finds nothing outside it', async () => {
    // A file that IS there, beside the app folder (in no folder the project knows): the .. must not reach it.
    mkdirSync(join(dir, 'elsewhere'), { recursive: true })
    const outside = join(dir, 'elsewhere', 'secret.wav')
    writeFileSync(outside, 'x')
    const climbing = foreign('mac', 'voiceover', '..', '..', 'elsewhere', 'secret.wav')
    const opened = await openWith((p) => {
      Object.assign(song(p), { path: climbing, relativeTo: undefined })
    })
    expect(song(opened).offline).toBe(true)
    expect(touched).not.toContain(`access ${outside}`)
  })

  it('a share naming an app folder is never looked at, here or there', async () => {
    place('assets', 'library', 'stickers', 'heart.mp4')
    const share = `\\\\${HOST}\\s\\3dit\\assets\\library\\stickers\\heart.mp4`
    const opened = await openWith((p) => {
      Object.assign(sticker(p), { path: share, matte: undefined, relativeTo: undefined })
    })
    expect(sticker(opened).offline).toBe(true)
    expect(sticker(opened).path).toBe(share)
    expect(reachedHost()).toEqual([])
  })
})

/*
 * Round 1, item 13: depth layers are kept on the computer that baked them.
 * The real project:open says how many photos' depth moves turned flat, so the
 * page can say it once.
 */
describe('depth layers that are not on this computer (item 13)', () => {
  async function open(edit: (project: ReturnType<typeof richProject>) => void = () => undefined): Promise<Record<string, unknown> & { project: ReturnType<typeof richProject> }> {
    const project = richProject(dir)
    edit(project)
    const file = join(dir, 'depth.forge')
    writeFileSync(file, JSON.stringify(serializeProject(project, { appVersion: '0.1.0' })))
    return (await (await handler('project:open'))(file)) as Record<string, unknown> & { project: typeof project }
  }

  it('a bake whose layers are gone, under a depth move and the front of a text-behind pair: 1 photo, and the text is covered', async () => {
    const opened = await open()
    expect(opened.project.parallax?.['asset-photo']).toBeUndefined()
    expect(opened.flatDepth).toBe(1)
    expect(opened.behindLost).toBe(true)
  })

  it('a dropped bake that no clip draws as depth says nothing', async () => {
    const opened = await open((p) => {
      for (const c of p.clips) {
        if (c.assetId !== 'asset-photo') continue
        c.motion = { kind: 'kenburns', direction: 'inLeft', amount: 0.1 } as typeof c.motion
        delete c.planes
      }
    })
    expect(opened.project.parallax?.['asset-photo']).toBeUndefined()
    expect('flatDepth' in opened).toBe(false)
  })

  it('a bake whose layers are here says nothing', async () => {
    const opened = await open((p) => {
      for (const layer of p.parallax!['asset-photo'].layers) {
        mkdirSync(join(layer.file, '..'), { recursive: true })
        writeFileSync(layer.file, 'x')
      }
    })
    expect(opened.project.parallax?.['asset-photo']).toBeDefined()
    expect('flatDepth' in opened).toBe(false)
  })
})
