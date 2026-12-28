import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import { FILES_CHANNELS } from '@shared/appFiles'
import type { Cutout } from '@shared/cutout'
import { CUTOUT_CHANNELS, MOST_PICTURES, isUncut, madeWithNoPress, type CutoutProgress } from '@shared/cutoutCalls'
import { serializeProject } from '@shared/project'
import { offlineAssets } from '@shared/project/relink'
import { withPrintsHere, withPrintsOf, type Reprinter } from '../src/main/openPrints'
import { DEFAULT_COLOR, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

/*
 * A project with printed pictures, opened where they are not (main/openPrints.ts),
 * through main's real handlers: they are made again from their photos, and
 * nothing is refused while the photo is there. The making itself is
 * tests/cutouts.test.ts.
 */

const electron = vi.hoisted(() => ({ userData: '', told: [] as { channel: string; update: CutoutProgress }[], onTold: null as ((update: CutoutProgress) => void) | null, handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>(), picked: null as string[] | null }))
vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.userData,
    getPath: (name: string) => (name === 'userData' ? electron.userData : join(electron.userData, name)),
    getVersion: () => '0.1.0',
    addRecentDocument: () => undefined
  },
  ipcMain: { handle: (channel: string, run: (event: unknown, payload?: unknown) => unknown) => electron.handlers.set(channel, run), on: () => undefined, removeHandler: () => undefined },
  BrowserWindow: { getAllWindows: () => [] },
  dialog: { showOpenDialog: async () => (electron.picked ? { canceled: false, filePaths: electron.picked } : { canceled: true, filePaths: [] }) },
  shell: {},
  systemPreferences: {}
}))

const root = mkdtempSync(join(tmpdir(), 'forge-open-prints-'))
let made = 0
let wedding = ''
let photo = ''
afterAll(() => rmSync(root, { recursive: true, force: true }))

const MAN = '<ellipse cx="300" cy="260" rx="110" ry="140"/><path d="M60 800L90 560C150 440 220 400 300 400C380 400 450 440 510 560L540 800Z"/>'
const drawn = (body: string): Promise<Buffer> => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">${body}</svg>`)).png().toBuffer()

beforeEach(async () => {
  vi.resetModules()
  electron.handlers.clear()
  electron.picked = null
  electron.told = []
  electron.onTold = null
  const here = join(root, String(made++))
  electron.userData = join(here, 'forge')
  wedding = join(here, 'wedding')
  mkdirSync(electron.userData, { recursive: true })
  mkdirSync(wedding)
  photo = join(wedding, 'Bride 5.30pm.png')
  writeFileSync(photo, await drawn(`<rect width="600" height="800" fill="#2040b0"/><g fill="#b03020">${MAN}</g>`))
  const { registerIpc } = await import('../src/main/ipc')
  registerIpc(() => ({ webContents: { send: (channel: string, update: CutoutProgress) => {
    electron.told.push({ channel, update })
    electron.onTold?.(update)
  } } }) as never)
})
const call = async (channel: string, payload?: unknown): Promise<unknown> => electron.handlers.get(channel)!({}, payload)

const cutout = (more: Partial<Cutout> = {}): Cutout => ({ of: 'photo', cut: 'whole', box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2' }, ...more })
/** As another computer left it: its prints were in that person's app folder. */
const print = (id: string, name: string, more: Partial<Cutout> = {}): MediaAsset => ({
  id, path: join(root, 'another', 'forge', 'prints', name), name: 'Bride (printed dots)', kind: 'image', durationFrames: 90, width: 540, height: 720, fps: null, hasVideo: true, hasAudio: false, size: 3, library: true, cutout: cutout(more)
})
const WHOLE = print('whole', '0123456789abcdef-1274.png')
const CUT = print('cut', 'fedcba9876543210-1274.png', { cut: 'subject' })

function project(...prints: MediaAsset[]): Project {
  const of: MediaAsset = { id: 'photo', path: photo, name: 'Bride 5.30pm.png', kind: 'image', durationFrames: 90, width: 600, height: 800, fps: null, hasVideo: true, hasAudio: false, size: existsSync(photo) ? statSync(photo).size : 9 }
  const clips = prints.map((a, i): Clip => ({
    id: `c${i}`, assetId: a.id, trackId: 'v1', start: i * 90, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR
  }))
  return { ...emptyProject('prints'), settings: { width: 1080, height: 1920, fps: 30, sampleRate: 48000 }, assets: [of, ...prints], clips }
}
async function opened(p: Project, channel: 'project:open' | 'project:recover' = 'project:open'): Promise<Project> {
  const file = join(wedding, 'edit.forge')
  writeFileSync(file, JSON.stringify(serializeProject(p, { appVersion: '0.1.0', projectDir: wedding })))
  return ((await call(channel, file)) as { project: Project }).project
}
const the = (p: Project, id: string): MediaAsset => p.assets.find((a) => a.id === id)!
/** The photo's outline, as an earlier cut kept it: a black and white square. */
async function keepMatte(): Promise<void> {
  const folder = join(electron.userData, 'cutouts')
  mkdirSync(folder, { recursive: true })
  const key = createHash('sha1').update(readFileSync(photo)).digest('hex').slice(0, 16)
  await sharp(await drawn(`<rect width="600" height="800"/><g fill="#fff">${MAN}</g>`)).resize(1024, 1024, { fit: 'fill' }).greyscale().png().toFile(join(folder, `${key}.matte.png`))
}
const cornerIsClear = async (path: string): Promise<boolean> => (await sharp(path).ensureAlpha().raw().toBuffer())[3] < 20

describe('a project opened where its prints are not', () => {
  it.each(['project:open', 'project:recover'] as const)('makes them again from the photo, and nothing is missing (%s)', async (channel) => {
    await keepMatte()
    const p = await opened(project(WHOLE, CUT), channel)
    for (const id of ['whole', 'cut']) {
      const { path, offline, size, width, height } = the(p, id)
      expect(dirname(path), id).toBe(join(electron.userData, 'prints'))
      expect([offline, size, width, height], id).toEqual([undefined, statSync(path).size, 540, 720])
      expect(isUncut(path), id).toBe(false)
    }
    expect(await cornerIsClear(the(p, 'cut').path)).toBe(true)
    expect(await cornerIsClear(the(p, 'whole').path)).toBe(false)
    expect(offlineAssets(p)).toEqual([])
    // Where it was found belongs to the photo alone.
    expect(the(p, 'cut').cutout).toEqual(CUT.cutout)
  })

  it('prints a cut-out whole while its outline is on the other computer, and cuts it out the first time it is here', async () => {
    const p = await opened(project(CUT))
    expect(isUncut(the(p, 'cut').path)).toBe(true)
    expect(await cornerIsClear(the(p, 'cut').path)).toBe(false)
    expect(offlineAssets(p)).toEqual([])
    await keepMatte()
    const again = await opened(p)
    expect(isUncut(the(again, 'cut').path)).toBe(false)
    expect(await cornerIsClear(the(again, 'cut').path)).toBe(true)
  })

  it('makes nothing twice: what is here is left as it is', async () => {
    await keepMatte()
    const p = await opened(project(WHOLE, CUT))
    const files = readdirSync(join(electron.userData, 'prints'))
    const old = new Date(Date.now() - 60_000)
    for (const name of files) utimesSync(join(electron.userData, 'prints', name), old, old)
    const again = await opened(p)
    expect(again.assets).toEqual(p.assets)
    expect(readdirSync(join(electron.userData, 'prints'))).toEqual(files)
    for (const name of files) expect(statSync(join(electron.userData, 'prints', name)).mtimeMs).toBeCloseTo(old.getTime(), -2)
  })

  it('keeps those of the open project from Clear', async () => {
    const p = await opened(project(WHOLE))
    const other = join(electron.userData, 'prints', '0011223344556677-1274.png')
    writeFileSync(other, 'another project’s')
    const old = new Date(Date.now() - 86_400_000)
    for (const file of [the(p, 'whole').path, other]) utimesSync(file, old, old)
    // Opened again where they are here already: it is the opening that holds them.
    vi.resetModules()
    electron.handlers.clear()
    const { registerIpc } = await import('../src/main/ipc')
    registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
    await opened(p)
    await call(FILES_CHANNELS.clear)
    expect(existsSync(the(p, 'whole').path)).toBe(true)
    expect(existsSync(other)).toBe(false)
  })

  /** So many prints of the photo, each its own look, small enough that hundreds are made in a second. */
  const many = (count: number): MediaAsset[] =>
    Array.from({ length: count }, (_, i) => ({ ...print(`p${i}`, '0123456789abcdef-1274.png', { look: { ...cutout().look, dot: 0.01 + i * 1e-5 } }), width: 8, height: 8 }))
  const files = (): string[] => (existsSync(join(electron.userData, 'prints')) ? readdirSync(join(electron.userData, 'prints')) : [])

  it.each(['project:open', 'project:recover'] as const)('makes only what a clip shows: the others are marked as not here, and wait until they are placed (%s)', async (channel) => {
    const all = many(5)
    const p = await opened({ ...project(...all), clips: project(...all.slice(0, 2)).clips }, channel)
    expect(files()).toHaveLength(2)
    expect(all.map(({ id }) => the(p, id).offline)).toEqual([undefined, undefined, true, true, true])
    // A clip shows none of the three, so nothing is refused for them.
    expect(offlineAssets(p)).toEqual([])
  })

  it('makes no more than one press may ask for, whatever a file lists', async () => {
    const p = await opened(project(...many(MOST_PICTURES + 3)))
    expect(files()).toHaveLength(MOST_PICTURES)
    expect(p.assets.filter((a) => a.offline).map((a) => a.id)).toEqual(['p200', 'p201', 'p202'])
  })

  it('says after a second which of how many it is at, and its Stop opens the project without the rest', async () => {
    let now = 1_000_000
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 400))
    electron.onTold = (update) => {
      if (update.of > 0) void call(CUTOUT_CHANNELS.cancel, { id: update.id })
    }
    const p = await opened(project(...many(9)))
    clock.mockRestore()
    const { id, at } = electron.told[0].update
    expect(madeWithNoPress(id)).toBe(true)
    expect(at).toBeGreaterThan(1)
    // The one it was at is made, the line goes, and the rest are not made.
    expect(electron.told).toEqual([{ id, stage: 'print', at, of: 9 }, { id, stage: 'print', at: 0, of: 0 }].map((update) => ({ channel: CUTOUT_CHANNELS.progress, update })))
    expect([files().length, p.assets.filter((a) => a.offline).length]).toEqual([at, 9 - at])
    // Opened again, nothing of the Stop is left. Nobody presses it now: on a busy computer this opening is told of too.
    electron.onTold = null
    expect((await opened(p)).assets.some((a) => a.offline)).toBe(false)
  })

  it('says nothing when it is soon over', async () => {
    await opened(project(...many(3)))
    expect(electron.told).toEqual([])
  })

  it('is missing when its photo is, and only when it is not here itself', async () => {
    const p = await opened(project(WHOLE))
    renameSync(photo, join(root, `moved-${made}.png`))
    const still = await opened(p)
    expect(the(still, 'photo').offline).toBe(true)
    expect(the(still, 'whole').offline).toBeUndefined()
    // The photo is on no clip itself, so there is nothing to refuse an export for.
    expect(offlineAssets(still)).toEqual([])
    rmSync(join(electron.userData, 'prints'), { recursive: true })
    const gone = await opened(p)
    expect(offlineAssets(gone).map((a) => a.id)).toEqual(['whole'])
  })

  it('is found in this computer’s own folder when the project comes from another, with or without its photo', async () => {
    const p = project(WHOLE)
    const own = join(electron.userData, 'prints', basename(WHOLE.path))
    mkdirSync(dirname(own), { recursive: true })
    writeFileSync(own, 'the print')
    renameSync(photo, join(root, `moved-${made}.png`))
    expect(the(await opened(p), 'whole')).toMatchObject({ path: own })
    expect(offlineAssets(await opened(p))).toEqual([])
  })

  it('is no place to look for a person’s own files in', async () => {
    const p = await opened(project(WHOLE))
    writeFileSync(join(dirname(the(p, 'whole').path), 'cake.png'), 'not theirs')
    const cake = { ...the(project(), 'photo'), id: 'cake', path: join(root, 'moved away', 'cake.png'), name: 'cake.png' }
    // A print is known for the app's own by its mark, and one that has lost it by where it is.
    for (const library of [true, undefined] as const) {
      const after = await opened({ ...p, assets: [...p.assets.map((a) => (a.id === 'whole' ? { ...a, library } : a)), cake] })
      expect(the(after, 'cake')).toMatchObject({ path: cake.path, offline: true })
      expect(the(after, 'whole').library).toBe(true)
    }
  })

  it('never prints a size 3dit does not make, whatever a file says', async () => {
    const p = await opened(project({ ...WHOLE, width: 3000, height: 4000 }))
    expect(the(p, 'whole').offline).toBe(true)
    expect(existsSync(join(electron.userData, 'prints'))).toBe(false)
  })
})

describe('a print of a film', () => {
  /** Its video is only looked for here, and never read. */
  const talk = (): MediaAsset => ({ id: 'talk', path: join(wedding, 'Talk.mp4'), name: 'Talk.mp4', kind: 'video', durationFrames: 900, width: 1080, height: 1920, fps: 30, hasVideo: true, hasAudio: true, size: 4 })
  const film = (folder: string, name = '0123456789abcdef-1274.mp4'): MediaAsset => ({
    ...print('film', name, { of: 'talk', cut: 'subject', film: { fps: 30, runs: [{ at: 1, frames: 90 }] } }),
    kind: 'video', path: join(folder, name), matte: join(folder, name.replace('.mp4', '.matte.mp4'))
  })
  const withTalk = (...prints: MediaAsset[]): Project => ({ ...project(...prints), assets: [talk(), ...prints] })
  beforeEach(() => writeFileSync(talk().path, 'film'))

  it('is not waited for: the project opens at once, and says that it is not here', async () => {
    const p = await opened(withTalk(film(join(root, 'another', 'forge', 'prints'))))
    expect([the(p, 'film').offline, the(p, 'talk').offline]).toEqual([true, undefined])
    expect(electron.told).toEqual([])
    expect(existsSync(join(electron.userData, 'prints'))).toBe(false)
    // Nor counted among those that are made now.
    const rows: number[] = []
    const prints: Reprinter = { again: async () => { throw new Error('a film was asked for') }, hold: () => undefined, row: (of) => (rows.push(of), { next: () => true, done: () => undefined }) }
    await withPrintsHere(withTalk(film('/x')), prints)
    expect(rows).toEqual([0])
  })

  it('is here only with its outline, which stays with it when the working files are cleared', async () => {
    const own = join(electron.userData, 'prints')
    mkdirSync(own, { recursive: true })
    const f = film(own)
    writeFileSync(f.path, 'colours')
    expect(the(await opened(withTalk(f)), 'film').offline).toBe(true)
    writeFileSync(f.matte!, 'outline')
    const old = new Date(Date.now() - 86_400_000)
    for (const file of [f.path, f.matte!]) utimesSync(file, old, old)
    const p = await opened(withTalk(f))
    expect(the(p, 'film')).toMatchObject({ path: f.path, matte: f.matte })
    expect(the(p, 'film').offline).toBeUndefined()
    await call(FILES_CHANNELS.clear)
    expect(readdirSync(own).sort()).toEqual([f.path, f.matte!].map((file) => basename(file)).sort())
  })

  it('is not made by Relink either, whatever else is', async () => {
    const asked: string[] = []
    const prints: Pick<Reprinter, 'again' | 'row'> = { again: async (_print, picture) => (asked.push(picture), { path: '/prints/made.png', size: 1 }), row: () => ({ next: () => true, done: () => undefined }) }
    const lost = film('/x')
    const still = { ...print('still', '0123456789abcdef-1274.png', { of: 'talk' }) }
    expect(await withPrintsOf({ talk: '/found/Talk.mp4' }, [lost, still], 1080, prints)).toEqual({ talk: '/found/Talk.mp4', still: '/prints/made.png' })
    expect(asked).toEqual(['/found/Talk.mp4'])
  })
})

describe('a photo that is found again', () => {
  it('brings its prints with it, by its own file or by a folder', async () => {
    const moved = join(root, `found-${made}`)
    mkdirSync(moved)
    const there = join(moved, basename(photo))
    const p = project(WHOLE, CUT)
    renameSync(photo, there)
    const lost = await opened(p)
    const asked = lost.assets.filter((a) => a.offline).map(({ id, path, size, width, height, cutout: of }) => ({ id, path, size, width, height, ...(of ? { cutout: of } : {}) }))
    expect(asked.map((a) => a.id)).toEqual(['photo', 'whole', 'cut'])
    for (const [picked, assetId] of [[there, 'photo'], [moved, undefined]] as const) {
      rmSync(join(electron.userData, 'prints'), { recursive: true, force: true })
      electron.picked = [picked]
      const found = (await call('project:relink', { assets: asked, assetId, side: 1080 })) as Record<string, string>
      expect(found.photo).toBe(there)
      for (const id of ['whole', 'cut']) expect(existsSync(found[id]), id).toBe(true)
      expect(isUncut(found.cut)).toBe(true)
    }
    // Another file found is not theirs.
    electron.picked = [there]
    expect(Object.keys((await call('project:relink', { assets: asked.filter((a) => a.id !== 'photo'), assetId: 'whole', side: 1080 })) as object)).toEqual(['whole'])
  })
})

describe('what a project file or the page says is not taken on its word', () => {
  /** What is asked of the printing. */
  const asked: { picture: string; box: Cutout['box'] }[] = []
  const prints: Reprinter = {
    again: async ({ cutout: { box } }, picture) => {
      asked.push({ picture, box })
      return { path: '/prints/made.png', size: 1 }
    },
    hold: () => undefined,
    row: () => ({ next: () => true, done: () => undefined })
  }
  beforeEach(() => void asked.splice(0))

  it('a photo on another machine’s share is not reached for', async () => {
    const p = project(WHOLE)
    const at = (path: string): Project => ({ ...p, assets: p.assets.map((a) => (a.id === 'photo' ? { ...a, path } : a)) })
    await withPrintsHere(at(photo), prints)
    expect(asked).toHaveLength(1)
    // Two that this computer would open: a share's way of beginning, which a Mac reads as its own disk, and a path from no disk.
    for (const path of [`/${photo}`, 'package.json']) await withPrintsHere(at(path), prints)
    expect(asked).toHaveLength(1)
  })

  it('a photo found again brings a print only as 3dit makes them, and no more than one press may ask for', async () => {
    const lost = (id: string, box: Cutout['box']): object => ({ id, path: '/x/0123456789abcdef-1274.png', width: 540, height: 720, cutout: cutout({ box }) })
    const found = { photo: '/wedding/bride.png' }
    expect(await withPrintsOf(found, [lost('past the edge', { x: 0.5, y: 0, width: 0.75, height: 1 })], 1080, prints)).toEqual(found)
    expect(asked).toEqual([])
    const good = Array.from({ length: MOST_PICTURES + 5 }, (_, i) => lost(`p${i}`, { x: 0, y: 0, width: 1, height: 1 }))
    expect(Object.keys(await withPrintsOf(found, good, 1080, prints))).toHaveLength(MOST_PICTURES + 1)
    expect(asked).toHaveLength(MOST_PICTURES)
  })
})
