import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { serializeProject } from '@shared/project'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import { withPropSounds } from '@shared/edit/propSounds'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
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
  /** The app's own folder, when it is not the same as userData. */
  appPath: null as string | null,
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
    getAppPath: () => electron.appPath ?? electron.userData,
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
  electron.appPath = null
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

  it('nor is a talk listened to on one', async () => {
    const levels = await handler('levels:read')
    for (const path of [`\\\\${HOST}\\s\\a.mp4`, `https://${HOST}/a.mp4`, `tcp://${HOST}:9`]) {
      await expect(levels({ id: 'a', path }), path).rejects.toThrow(NOT_A_LOCAL_FILE)
    }
    await expect(levels({ path: join(dir, 'a.mp4') })).rejects.toThrow('expects an id')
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
 * The app's own props are called heart.png, camera.png and phone.png (UI round
 * 1, Build 5), and a missing file is looked for by name in the folders the
 * project's other files are in. One prop in a project made the app's folder
 * one of those: a person's missing heart.png was drawn as the prop, unsaid,
 * and the next Save wrote the prop's path over the photo's.
 */
describe('a person’s missing file is never answered with one of the app’s own', () => {
  async function openWith(assets: Partial<MediaAsset>[]): Promise<MediaAsset[]> {
    electron.userData = join(dir, '3dit')
    electron.appPath = join(dir, 'app')
    const project = richProject(dir)
    const base = project.assets.find((a) => a.id === 'asset-photo')!
    project.assets = assets.map((over) => ({ ...base, relativeTo: undefined, source: undefined, size: 9_999_999, ...over }))
    project.clips = []
    project.parallax = {}
    const file = join(dir, 'p.forge')
    writeFileSync(file, JSON.stringify(serializeProject(project, { appVersion: '0.1.0' })))
    return ((await (await handler('project:open'))(file)) as { project: Project }).project.assets
  }
  const put = (...rest: string[]): string => {
    const at = join(dir, ...rest)
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, 'x')
    return at
  }

  // Marked, as Place props and a drop leave it, and unmarked, as one is that was dragged in from the app's own folder.
  it.each<[string, true | undefined]>([['marked as the Library’s', true], ['not marked', undefined]])('beside one of the app’s props, %s, it stays missing with its own path', async (_name, library) => {
    const fire = put('app', 'assets', 'app_props', 'fire.png')
    put('app', 'assets', 'app_props', 'heart.png')
    const gone = join(dir, 'unplugged', 'heart.png')
    const [mine, prop] = await openWith([{ id: 'mine', path: gone }, { id: 'prop', path: fire, library }])
    expect([mine.path, mine.offline, mine.library]).toEqual([gone, true, undefined])
    expect([prop.path, prop.offline, prop.library]).toEqual([fire, undefined, true])
  })

  it('it is still found by name beside the person’s other files, and an app file still in every folder', async () => {
    const other = put('moved', 'bride.png')
    const heart = put('moved', 'heart.png')
    const fire = put('app', 'assets', 'app_props', 'fire.png')
    const rocket = put('app', 'assets', 'app_props', 'rocket.png')
    const found = await openWith([
      { id: 'mine', path: join(dir, 'unplugged', 'heart.png') },
      { id: 'other', path: other },
      { id: 'prop', path: fire, library: true },
      { id: 'lost', path: join(dir, 'old-library', 'rocket.png'), library: true }
    ])
    expect(found.map((a) => [a.id, a.path, a.offline])).toEqual([
      ['mine', heart, undefined], ['other', other, undefined], ['prop', fire, undefined], ['lost', rocket, undefined]
    ])
  })

  it('with the library installed, so that the asset folder is another one, a prop not marked is still the app’s', async () => {
    const fire = put('app', 'assets', 'app_props', 'fire.png')
    put('app', 'assets', 'app_props', 'heart.png')
    put('3dit', 'assets', 'library', 'props_3d', 'fire_3d.png')
    const { assetsRoot, bundledAssetsRoot, setPacksInstalled } = await import('../src/main/assets/scan')
    setPacksInstalled(true)
    const gone = join(dir, 'unplugged', 'heart.png')
    const [mine, prop] = await openWith([{ id: 'mine', path: gone }, { id: 'prop', path: fire }])
    expect([assetsRoot(), bundledAssetsRoot()]).toEqual([join(dir, '3dit', 'assets'), join(dir, 'app', 'assets')])
    expect([mine.path, mine.offline, mine.library]).toEqual([gone, true, undefined])
    expect([prop.path, prop.offline, prop.library]).toEqual([fire, undefined, true])
  })

  /*
   * And the other way round (decision U40): one of the app's props is found
   * again by its name in this copy's own folder, and nowhere else. Here that
   * folder is app/assets, as a checkout's is not resources/assets, so the
   * rebasing of an installed app's path finds nothing.
   */
  describe('one of the app’s props, from a copy of the app somewhere else', () => {
    const WIN = 'C:\\Users\\R\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_props\\'
    const MAC = '/Applications/3dit.app/Contents/Resources/assets/app_props/'
    const both = [['Windows', WIN], ['a Mac', MAC]] as const

    it.each(both.flatMap(([from, folder]) => [[from, 'marked', folder, true], [from, 'not marked', folder, undefined]] as [string, string, string, true | undefined][]))(
      'from %s, %s: it opens on this copy’s picture, not on the person’s of that name',
      async (_from, _mark, folder, library) => {
        const here = put('app', 'assets', 'app_props', 'heart.png')
        const other = put('wed', 'bride.png')
        const heart = put('wed', 'heart.png')
        const opened = await openWith([{ id: 'prop', path: `${folder}heart.png`, library }, { id: 'other', path: other }, { id: 'mine', path: heart }])
        expect(opened.map((a) => [a.id, a.path, a.offline, a.library])).toEqual([
          ['prop', here, undefined, true], ['other', other, undefined, undefined], ['mine', heart, undefined, undefined]
        ])
      }
    )

    it.each(both)('from %s, a picture this copy lacks: missing with its own path, and never the person’s', async (_from, folder) => {
      put('app', 'assets', 'app_props', 'fire.png')
      const other = put('wed', 'bride.png')
      put('wed', 'heart.png')
      const [prop] = await openWith([{ id: 'prop', path: `${folder}heart.png`, library: true }, { id: 'other', path: other }])
      expect([prop.path, prop.offline]).toEqual([`${folder}heart.png`, true])
    })

    it.each(both)('from %s, a name the app does not ship is looked for as any Library item is, and never in the app’s folder', async (_from, folder) => {
      // It is there, but it is not one of the app's.
      put('app', 'assets', 'app_props', 'zebra.png')
      put('app', 'assets', 'app_props', 'heart.png')
      const other = put('wed', 'bride.png')
      const zebra = put('wed', 'zebra.png')
      const [prop, , shouted] = await openWith([
        { id: 'prop', path: `${folder}zebra.png`, library: true }, { id: 'other', path: other }, { id: 'shouted', path: `${folder}HEART.PNG`, library: true }
      ])
      expect([prop.path, prop.offline]).toEqual([zebra, undefined])
      // The list's names are in small letters, and it is the list that is asked.
      expect([shouted.path, shouted.offline]).toEqual([`${folder}HEART.PNG`, true])
    })

    it.each(both)('from %s, a path that only passes through the folder is not one', async (_from, folder) => {
      put('app', 'assets', 'app_props', 'heart.png')
      const sep = folder.at(-1)!
      const paths = [['..', '..', 'secret', 'heart.png'], ['sub', 'heart.png']].map((rest) => folder + rest.join(sep))
      const opened = await openWith(paths.map((path, i) => ({ id: `p${i}`, path, library: true })))
      expect(opened.map((a) => [a.path, a.offline])).toEqual(paths.map((path) => [path, true]))
    })

    it.each([['Windows', 'C:\\Users\\R\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_sounds\\'], ['a Mac', '/Applications/3dit.app/Contents/Resources/assets/app_sounds/']])(
      'from %s, the sound it brought: this copy’s own, and a person’s missing dog.wav stays missing',
      async (_from, folder) => {
        const here = put('app', 'assets', 'app_sounds', 'dog.wav')
        const other = put('wed', 'song.wav')
        put('wed', 'dog.wav')
        const sound = { kind: 'audio', hasVideo: false, hasAudio: true } as const
        // As the app makes it when the dog is placed there.
        const dog = { ...richProject(dir).assets.find((a) => a.id === 'asset-photo')!, id: 'dog', path: `${folder.replace('app_sounds', 'app_props')}dog.png`, library: true as const }
        const at = { ...richProject(dir).clips[0], id: 'dog', assetId: 'dog' }
        const made = withPropSounds({ ...emptyProject(), assets: [dog], clips: [at] }, ['dog']).assets[1]
        expect(made.path).toBe(`${folder}dog.wav`)
        const [brought] = await openWith([made, { id: 'other', path: other, ...sound }])
        expect([brought.path, brought.offline, brought.library]).toEqual([here, undefined, true])
        const gone = join(dir, 'unplugged', 'dog.wav')
        const [mine] = await openWith([{ id: 'mine', path: gone, ...sound }, { id: 'sound', path: here, library: true, ...sound }])
        expect([mine.path, mine.offline, mine.library]).toEqual([gone, true, undefined])
      }
    )

    it('from a share it is this copy’s own picture, and the host is never asked', async () => {
      const here = put('app', 'assets', 'app_props', 'heart.png')
      const [prop] = await openWith([{ id: 'prop', path: `\\\\${HOST}\\3dit\\assets\\app_props\\heart.png`, library: true }])
      expect([prop.path, prop.offline]).toEqual([here, undefined])
      expect(reachedHost()).toEqual([])
    })
  })
})

/*
 * Fine-tuning Round 10, items 6 to 8: what the app DREW for a project (a
 * designed title, a colour card, an adjustment layer's clear square, an
 * emoji's picture, a built-in look) is made here when the project opens, from
 * what the project file says (src/main/openCards.ts), through the real
 * project:open. A name made from the contents, so no project's picture is
 * another's, and no file that was there is written over.
 */
describe('what the app drew is made here when a project opens (Round 10, items 6 to 8)', () => {
  const FOREIGN = {
    windows: 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit',
    mac: '/Users/Ravi Kumar/Library/Application Support/3dit'
  }
  const foreign = (shape: 'windows' | 'mac', ...rest: string[]): string =>
    shape === 'windows' ? [FOREIGN.windows, ...rest].join('\\') : [FOREIGN.mac, ...rest].join('/')
  const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="60" fill="#00f"/>' +
    '<text x="10" y="120" font-size="40" fill="#fff"><tspan>The Title</tspan></text></svg>'
  const EMOJI = 'color/1F525.svg'
  const RASTER = `${createHash('sha1').update(EMOJI).digest('hex').slice(0, 16)}.png`
  const inApp = (...rest: string[]): string => join(dir, '3dit', ...rest)
  const put = (at: string, text: string): string => {
    mkdirSync(dirname(at), { recursive: true })
    writeFileSync(at, text)
    return at
  }

  beforeEach(() => {
    electron.userData = join(dir, '3dit')
    put(inApp('assets', 'titles', 't.svg'), SVG)
  })

  const asset = (id: string, path: string, more: Partial<MediaAsset> = {}): MediaAsset => ({
    id, path, name: id, kind: 'image', durationFrames: 90, width: 320, height: 180, fps: null, hasVideo: true, hasAudio: false, size: 100, library: true, ...more
  })
  const clip = (id: string, assetId: string, start: number, more: Partial<Clip>): Clip => ({
    id, assetId, trackId: 'v1', start, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
  })
  const lookOf = (file: string): Pick<Clip, 'color'> => ({ color: { brightness: 0, contrast: 1, saturation: 1, lut: { file, name: 'L', intensity: 0.8 } } })
  const title = (words: string, template = 'titles/t.svg'): Partial<Clip> => ({ title: { template, texts: [words], version: 1 } })
  const make = (assets: MediaAsset[], clips: Clip[]): Project => {
    const rich = richProject(dir)
    return { ...rich, settings: { ...rich.settings, width: 320, height: 180 }, assets, clips, parallax: {}, transcripts: {}, graphicProposals: [] }
  }
  const write = (project: Project, name = 'p.forge'): string => {
    const file = join(dir, name)
    writeFileSync(file, JSON.stringify(serializeProject(project, { appVersion: '0.1.0' })))
    return file
  }
  const openFile = async (file: string): Promise<Record<string, unknown> & { project: Project }> =>
    (await (await handler('project:open'))(file)) as Record<string, unknown> & { project: Project }
  const open = async (project: Project): Promise<Project> => (await openFile(write(project))).project
  const byId = (p: Project, id: string): MediaAsset => p.assets.find((a) => a.id === id)!
  /** A picture drawn now, straight from the words, to compare with. */
  const fresh = async (words: string, clipId: string): Promise<string> => {
    const { renderTitle } = await import('../src/main/titles')
    return renderTitle({ template: 'titles/t.svg', texts: [words], clipId, width: 320, height: 180, pin: false })
  }

  for (const shape of ['windows', 'mac'] as const) {
    it(`a title, a colour card and an adjustment layer split in two, drawn in a ${shape} app folder, are drawn here`, async () => {
      const opened = await open(
        make(
          [
            asset('sol', foreign(shape, 'titles', 'solid-1.png')),
            asset('tit', foreign(shape, 'titles', 'title-1.png')),
            asset('adj', foreign(shape, 'titles', 'adjust-1.png'), { width: 16, height: 16, name: 'Adjustment' })
          ],
          [
            clip('solid-1', 'sol', 0, { solid: { color: '#ff0000', opacity: 1, version: 3 } }),
            clip('title-1', 'tit', 30, title('Priya')),
            clip('adjust-1', 'adj', 60, { adjustment: true }),
            clip('adjust-1b', 'adj', 90, { adjustment: true })
          ]
        )
      )
      for (const id of ['sol', 'tit', 'adj']) {
        const a = byId(opened, id)
        expect(a.offline, id).toBeUndefined()
        expect(existsSync(a.path), id).toBe(true)
        expect(dirname(a.path), id).toBe(inApp('titles', 'kept'))
        expect(basename(a.path), id).toMatch(/^[0-9a-f]{40}\.png$/)
        expect([a.size, a.library, a.name, a.durationFrames], id).toEqual([100, true, id === 'adj' ? 'Adjustment' : id, 90])
      }
      expect(opened.assets).toHaveLength(3)
      expect([byId(opened, 'adj').width, byId(opened, 'adj').height]).toEqual([16, 16])
      expect(opened.clips.filter((c) => c.adjustment).map((c) => c.assetId)).toEqual(['adj', 'adj'])
      expect(readFileSync(byId(opened, 'tit').path).equals(readFileSync(await fresh('Priya', 'want')))).toBe(true)
    })

    it(`an emoji whose picture was made in a ${shape} app folder is made here from this computer’s Library`, async () => {
      put(inApp('assets', ...EMOJI.split('/')), SVG)
      const opened = await open(make([asset('emo', foreign(shape, 'raster', RASTER))], [clip('e1', 'emo', 0, {})]))
      expect(byId(opened, 'emo').offline).toBeUndefined()
      expect(byId(opened, 'emo').path).toBe(inApp('raster', RASTER))
      expect(existsSync(inApp('raster', RASTER))).toBe(true)
      expect([byId(opened, 'emo').width, byId(opened, 'emo').size]).toEqual([320, 100])
    })

    it(`a built-in look named in a ${shape} app folder is this computer’s own, on a photo and on an adjustment layer; a person’s own look is left`, async () => {
      const photo = put(join(dir, 'bride.png'), 'x')
      const { LOOKS } = await import('@shared/render/looks')
      const cube = `${LOOKS[0].id}.cube`
      const own = foreign(shape, 'LUTs', 'mine.cube')
      const opened = await open(
        make(
          [asset('pho', photo, { library: undefined }), asset('adj', foreign(shape, 'titles', 'adjust-1.png'), { width: 16, height: 16 })],
          [
            clip('photo-1', 'pho', 0, lookOf(foreign(shape, 'looks', 'v1', cube))),
            clip('photo-2', 'pho', 30, lookOf(own)),
            clip('adjust-1', 'adj', 0, { adjustment: true, ...lookOf(foreign(shape, 'looks', 'v1', cube)) })
          ]
        )
      )
      const lut = (id: string) => opened.clips.find((c) => c.id === id)!.color.lut!
      for (const id of ['photo-1', 'adjust-1']) expect(lut(id), id).toEqual({ file: inApp('looks', 'v1', cube), name: 'L', intensity: 0.8 })
      expect(existsSync(inApp('looks', 'v1', cube))).toBe(true)
      expect(lut('photo-2').file).toBe(own)
      expect(byId(opened, 'adj').offline).toBeUndefined()
    })

    it(`a look in a ${shape} app folder that this version does not make is left as written`, async () => {
      const newer = foreign(shape, 'looks', 'v9', 'newer.cube')
      const opened = await open(make([asset('pho', put(join(dir, 'bride.png'), 'x'), { library: undefined })], [clip('photo-1', 'pho', 0, lookOf(newer))]))
      expect(opened.clips[0].color.lut!.file).toBe(newer)
    })
  }

  it('a look whose file is there is left as written, though it stands in another app folder', async () => {
    const { LOOKS } = await import('@shared/render/looks')
    const there = put(join(dir, 'old', '3dit', 'looks', 'v1', `${LOOKS[0].id}.cube`), 'another look')
    const opened = await open(make([asset('pho', put(join(dir, 'bride.png'), 'x'), { library: undefined })], [clip('photo-1', 'pho', 0, lookOf(there))]))
    expect(opened.clips[0].color.lut!.file).toBe(there)
  })

  // Nothing has asked for the Library yet at launch: without the wait before the drawing, the open would read the app's own empty folder.
  for (const channel of ['project:open', 'project:recover'] as const) {
    it(`${channel} as the first thing asked draws from the INSTALLED Library`, async () => {
      electron.appPath = join(dir, 'app')
      mkdirSync(electron.appPath)
      const project = make([asset('tit', foreign('mac', 'titles', 'title-1.png'), { offline: true })], [clip('title-1', 'tit', 0, title('Priya'))])
      const file = join(dir, 'first.json')
      writeFileSync(file, JSON.stringify({ ...serializeProject(project, { appVersion: '0.1.0' }), autosave: { projectPath: null } }))
      const opened = ((await (await handler(channel))(file)) as { project: Project }).project
      expect(byId(opened, 'tit').offline).toBeUndefined()
      expect(existsSync(byId(opened, 'tit').path)).toBe(true)
    })
  }

  it('a title whose template is not in this Library stays missing with its path as written; the others are drawn, and nothing half made is left', async () => {
    const gone = foreign('mac', 'titles', 'title-2.png')
    const opened = await open(
      make(
        [asset('sol', foreign('mac', 'titles', 'solid-1.png')), asset('tit', gone)],
        [clip('solid-1', 'sol', 0, { solid: { color: '#ff0000', opacity: 1, version: 1 } }), clip('title-2', 'tit', 30, title('Priya', 'titles/none.svg'))]
      )
    )
    expect(byId(opened, 'tit').offline).toBe(true)
    expect(byId(opened, 'tit').path).toBe(gone)
    expect(byId(opened, 'sol').offline).toBeUndefined()
    expect(readdirSync(inApp('titles'))).toEqual(['kept'])
    expect(readdirSync(inApp('titles', 'kept'))).toHaveLength(1)
  })

  it('an emoji this Library does not have stays missing with its path as written', async () => {
    const path = foreign('mac', 'raster', RASTER)
    const opened = await open(make([asset('emo', path)], [clip('e1', 'emo', 0, {})]))
    expect([byId(opened, 'emo').offline, byId(opened, 'emo').path]).toEqual([true, path])
  })

  it('a card, an adjustment layer or an emoji whose record names a share stays missing as written, and nothing is asked of the host (B5)', async () => {
    put(inApp('assets', ...EMOJI.split('/')), SVG)
    const paths: Record<string, string> = {
      sol: `\\\\${HOST}\\s\\3dit\\titles\\solid-1.png`,
      tit: `//${HOST}/s/title-1.png`,
      adj: `https://${HOST}/adjust-1.png`,
      emo: `\\\\${HOST}\\3dit\\raster\\${RASTER}`
    }
    const opened = await open(
      make(
        Object.entries(paths).map(([id, path]) => asset(id, path)),
        [
          clip('solid-1', 'sol', 0, { solid: { color: '#ff0000', opacity: 1, version: 1 } }),
          clip('title-1', 'tit', 30, title('Priya')),
          clip('adjust-1', 'adj', 60, { adjustment: true }),
          clip('e1', 'emo', 90, {})
        ]
      )
    )
    for (const [id, path] of Object.entries(paths)) expect([byId(opened, id).offline, byId(opened, id).path], id).toEqual([true, path])
    expect(opened.assets).toHaveLength(4)
    expect(reachedHost()).toEqual([])
  })

  it('a card whose record names a share only beside its picture (its source, its matte) is left as written too', async () => {
    const at = { sol: foreign('mac', 'titles', 'solid-1.png'), mat: foreign('mac', 'titles', 'solid-2.png') }
    const share = `//${HOST}/s/a.png`
    const opened = await open(
      make(
        [asset('sol', at.sol, { source: share }), asset('mat', at.mat, { matte: share })],
        [clip('solid-1', 'sol', 0, { solid: { color: '#ff0000', opacity: 1, version: 1 } }), clip('solid-2', 'mat', 30, { solid: { color: '#00ff00', opacity: 1, version: 1 } })]
      )
    )
    expect([byId(opened, 'sol').path, byId(opened, 'sol').source, byId(opened, 'sol').offline]).toEqual([at.sol, share, true])
    expect([byId(opened, 'mat').path, byId(opened, 'mat').matte, byId(opened, 'mat').offline]).toEqual([at.mat, share, true])
    expect(reachedHost()).toEqual([])
  })

  it('a title shows its own project’s words though a copy drew over the shared picture, and that picture is left as it is', async () => {
    const shared = await fresh('Anna', 'title-1')
    const before = readFileSync(shared)
    const priya = make([asset('tit', shared)], [clip('title-1', 'tit', 0, title('Priya'))])
    const opened = await open(priya)
    expect(readFileSync(byId(opened, 'tit').path).equals(readFileSync(await fresh('Priya', 'want')))).toBe(true)
    expect(basename(shared)).toBe('title-1.png')
    expect(readFileSync(shared).equals(before)).toBe(true)
  })

  it('a project and its copy, opened one after the other and back: a picture each, drawn once', async () => {
    const shared = await fresh('Anna', 'title-1')
    const copyOf = (words: string): Project => make([asset('tit', shared)], [clip('title-1', 'tit', 0, title(words))])
    const [priya, anna] = [write(copyOf('Priya'), 'priya.forge'), write(copyOf('Anna'), 'anna.forge')]
    const pathOf = async (file: string): Promise<string> => byId((await openFile(file)).project, 'tit').path
    const first = await pathOf(priya)
    const drawnAt = statSync(first).mtimeMs
    const second = await pathOf(anna)
    expect(second).not.toBe(first)
    expect(await pathOf(priya)).toBe(first)
    expect(statSync(first).mtimeMs).toBe(drawnAt)
    expect(readdirSync(inApp('titles', 'kept'))).toHaveLength(2)
  })

  it('opening writes nothing to the project file and says nothing more to the page; a project saved after it opens as it stands', async () => {
    const shared = await fresh('Anna', 'title-1')
    const file = write(make([asset('tit', shared)], [clip('title-1', 'tit', 0, title('Priya'))]))
    const [bytes, at] = [readFileSync(file), statSync(file).mtimeMs]
    const opened = await openFile(file)
    expect(readFileSync(file).equals(bytes)).toBe(true)
    expect(statSync(file).mtimeMs).toBe(at)
    for (const said of ['flatDepth', 'behindLost', 'dirty']) expect(said in opened, said).toBe(false)
    // Only the picture's address differs from what was saved: the clip, its words and its version are as written.
    expect(opened.project.clips[0]).toEqual({ ...clip('title-1', 'tit', 0, title('Priya')) })
    const again = await open(opened.project)
    expect(again.assets).toEqual(opened.project.assets)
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
