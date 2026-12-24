import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  APP_PROPS_FOLDER,
  APP_PROP_FILES,
  APP_PROP_GROUPS,
  CATALOG_VERSION,
  entriesOfKind,
  isAppProp,
  searchEntries,
  type AssetCatalog,
  type CatalogEntry
} from '@shared/assets/catalog'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'
import type { MediaAsset } from '@shared/timeline'

/*
 * The props the app ships, in the scan (UI Round 1, Build 5): listed always
 * and one way, whatever the library's root is, each once and by its absolute
 * path; a library's own picture of the same name is hidden behind the app's;
 * the cached catalogue is not kept past a change of format, a moved app or a
 * copy that lacked some of them. Run against folders of this test's own, with
 * the app's own pictures copied in and an electron stand-in, as
 * libraryPlace.int does.
 */

const electron = vi.hoisted(() => ({
  userData: '',
  appPath: '',
  packaged: false,
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return electron.packaged
    },
    getAppPath: () => electron.appPath,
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

const SHIPPED = resolve(__dirname, '..', '..', 'assets', APP_PROPS_FOLDER)
const scratch: string[] = []
const savedAssets = process.env.FORGE_ASSETS_DIR
const savedResources = Object.getOwnPropertyDescriptor(process, 'resourcesPath')

function folder(name: string): string {
  const made = mkdtempSync(join(tmpdir(), `forge-app-props-${name}-`))
  scratch.push(made)
  return made
}

/** Put these of the app's own pictures in `<assets>/app_props`; all of them unless told. */
function ship(assets: string, files: readonly string[] = APP_PROP_FILES): string {
  const dir = join(assets, APP_PROPS_FOLDER)
  mkdirSync(dir, { recursive: true })
  for (const file of files) copyFileSync(join(SHIPPED, file), join(dir, file))
  return dir
}

/** Any of the app's pictures, under another name, as a library's own prop. */
function own(...at: string[]): void {
  const file = join(...at)
  mkdirSync(dirname(file), { recursive: true })
  copyFileSync(join(SHIPPED, 'star.png'), file)
}

function resources(path: string): void {
  Object.defineProperty(process, 'resourcesPath', { value: path, configurable: true, writable: true })
}

beforeEach(() => {
  vi.resetModules()
  electron.handlers.clear()
  electron.userData = folder('data')
  electron.appPath = folder('app')
  electron.packaged = false
  delete process.env.FORGE_ASSETS_DIR
})

afterEach(() => {
  if (savedAssets === undefined) delete process.env.FORGE_ASSETS_DIR
  else process.env.FORGE_ASSETS_DIR = savedAssets
  if (savedResources) Object.defineProperty(process, 'resourcesPath', savedResources)
  else delete (process as { resourcesPath?: string }).resourcesPath
})

afterAll(() => {
  for (const dir of scratch) rmSync(dir, { recursive: true, force: true })
})

const scanner = (): Promise<typeof import('../../src/main/assets/scan')> => import('../../src/main/assets/scan')

const propsOf = (catalog: AssetCatalog): CatalogEntry[] => entriesOfKind(catalog, 'prop')

/** Every app prop once, first, by its absolute path in `dir`; and nothing listed twice. */
function expectAllFrom(catalog: AssetCatalog, dir: string): void {
  const props = propsOf(catalog)
  // First, so they are the head of the list; the order is the thing asked.
  expect(props.slice(0, APP_PROP_FILES.length).map((e) => e.file)).toEqual(APP_PROP_FILES.map((file) => join(dir, file)))
  for (const file of APP_PROP_FILES) {
    expect(props.filter((e) => basename(e.file) === file), file).toHaveLength(1)
  }
  for (const entry of props.filter(isAppProp)) expect(isAbsolute(entry.file), entry.name).toBe(true)
  const ids = catalog.entries.map((e) => e.id)
  expect(new Set(ids).size).toBe(ids.length)
}

describe('the app’s own props are listed whatever the library is', () => {
  it('development: the root is the checkout’s assets, where a props_3d folder sits beside them', async () => {
    const assets = join(electron.appPath, 'assets')
    const dir = ship(assets)
    own(assets, 'props_3d', 'fire_3d.png')
    own(assets, 'props_3d', 'holographic_badge_3d.png')
    // Not one of the app's names, so not one the app ships: the walk must not find the folder by itself.
    own(assets, APP_PROPS_FOLDER, 'zebra.png')
    const { scanAssets } = await scanner()
    const catalog = await scanAssets()
    expectAllFrom(catalog, dir)
    expect(propsOf(catalog).filter((e) => !isAppProp(e)).map((e) => e.file)).toEqual(['props_3d/holographic_badge_3d.png'])
    expect(catalog.entries.map((e) => basename(e.file))).not.toContain('zebra.png')
  })

  it('packaged with nothing downloaded: the root is the app’s resources', async () => {
    electron.packaged = true
    const res = folder('resources')
    resources(res)
    const dir = ship(join(res, 'assets'))
    const { scanAssets, assetsRoot } = await scanner()
    expect(basename(dirname(assetsRoot()))).toBe(basename(res))
    const catalog = await scanAssets()
    expectAllFrom(catalog, dir)
    expect(propsOf(catalog)).toHaveLength(APP_PROP_FILES.length)
  })

  it('packaged with the library pack installed: the root is the pack’s, and the props are still the app’s', async () => {
    electron.packaged = true
    const res = folder('resources')
    resources(res)
    const dir = ship(join(res, 'assets'))
    const packs = join(electron.userData, 'assets')
    own(packs, 'library', 'props_3d', 'fire_3d.png')
    own(packs, 'library', 'props_3d', 'holographic_badge_3d.png')
    const { scanAssets, assetsRoot, setPacksInstalled } = await scanner()
    setPacksInstalled(true)
    expect(assetsRoot()).toBe(packs)
    const catalog = await scanAssets()
    expectAllFrom(catalog, dir)
    expect(propsOf(catalog).filter((e) => !isAppProp(e)).map((e) => e.file)).toEqual(['library/props_3d/holographic_badge_3d.png'])
  })

  it('a folder of the person’s own: its fire is hidden behind the app’s, its other pictures are not', async () => {
    const dir = ship(join(electron.appPath, 'assets'))
    const mine = folder('own')
    process.env.FORGE_ASSETS_DIR = mine
    own(mine, 'props', 'fire.png')
    own(mine, 'props', 'Rocket_3D.png')
    own(mine, 'props', 'my_dog.png')
    const { scanAssets } = await scanner()
    const catalog = await scanAssets()
    expectAllFrom(catalog, dir)
    expect(propsOf(catalog).filter((e) => !isAppProp(e)).map((e) => [e.name, e.file])).toEqual([['my dog', 'props/my_dog.png']])
  })

  it('a picture missing from the app gives way to the pack’s of the same name', async () => {
    // fire.png is not there at all, and rocket.png is a folder: neither is a picture the app can list.
    const dir = ship(join(electron.appPath, 'assets'), ['star.png', 'cash_stack.png'])
    mkdirSync(join(dir, 'rocket.png'))
    const packs = folder('packs')
    process.env.FORGE_ASSETS_DIR = packs
    for (const name of ['fire', 'rocket', 'star']) own(packs, 'library', 'props_3d', `${name}_3d.png`)
    const { scanAssets } = await scanner()
    const props = propsOf(await scanAssets())
    expect(props.map((e) => e.file)).toEqual([
      join(dir, 'cash_stack.png'), join(dir, 'star.png'),
      ...props.filter((e) => !isAppProp(e)).map((e) => e.file)
    ])
    expect(props.filter((e) => !isAppProp(e)).map((e) => e.name).sort()).toEqual(['fire', 'rocket'])
  })

  it('names and tags one as the walk does, and its group’s name finds it in the search', async () => {
    const assets = join(electron.appPath, 'assets')
    ship(assets)
    own(assets, 'props_3d', 'paper_plane_3d.png')
    const { scanAssets } = await scanner()
    const catalog = await scanAssets()
    const byName = (name: string): CatalogEntry => propsOf(catalog).find((e) => e.name === name)!
    expect(byName('paper plane')).toMatchObject({ id: 'prop:paper-plane-3d-png', tags: ['paper', 'plane', '3d'] })
    const cash = byName('cash stack')
    expect(cash).toMatchObject({ id: 'prop:cash-stack-png', kind: 'prop', meta: {} })
    expect(cash.tags).toEqual(expect.arrayContaining(['cash', 'stack', '3d', 'money']))
    // What the Library's search box asks (components/Library.tsx), typed in either case.
    const tech = APP_PROP_GROUPS.find((g) => g.label === 'Tech')!.files
    for (const typed of ['tech', 'Tech']) {
      expect(searchEntries(catalog, typed, 'prop').map((e) => basename(e.file)).sort(), typed).toEqual([...tech].sort())
    }
    for (const group of APP_PROP_GROUPS) {
      const found = searchEntries(catalog, group.label, 'prop').map((e) => basename(e.file))
      expect(found, group.label).toEqual(expect.arrayContaining([...group.files]))
    }
  })
})

const cacheFile = (): string => join(electron.userData, 'asset-catalog.json')
const MARK: CatalogEntry = { id: 'prop:from-the-cache', kind: 'prop', name: 'from the cache', file: 'props_3d/from_the_cache.png', tags: [], meta: {} }

/** Scan and keep once, change what was kept, and load again as the next launch does. */
async function nextLaunch(change: (kept: AssetCatalog) => void): Promise<AssetCatalog> {
  await (await scanner()).loadCatalog()
  const kept = JSON.parse(readFileSync(cacheFile(), 'utf8')) as AssetCatalog
  kept.entries.push(MARK)
  change(kept)
  writeFileSync(cacheFile(), JSON.stringify(kept))
  vi.resetModules()
  return (await scanner()).loadCatalog()
}
const fromCache = (catalog: AssetCatalog): boolean => catalog.entries.some((e) => e.id === MARK.id)

describe('the kept catalogue and the app’s own props', () => {
  it('is used as it is when nothing changed', async () => {
    const dir = ship(join(electron.appPath, 'assets'))
    const loaded = await nextLaunch((kept) => {
      expect(kept.version).toBe(CATALOG_VERSION)
      expect(kept.appFilesFrom).toBe(dir)
    })
    expect(fromCache(loaded)).toBe(true)
  })

  it('is scanned again when it is of the format before the props', async () => {
    ship(join(electron.appPath, 'assets'))
    const loaded = await nextLaunch((kept) => {
      kept.version = 3
    })
    expect(fromCache(loaded)).toBe(false)
    expect(propsOf(loaded)).toHaveLength(APP_PROP_FILES.length)
  })

  it('is scanned again when the app moved, though the library did not', async () => {
    ship(join(electron.appPath, 'assets'))
    process.env.FORGE_ASSETS_DIR = folder('packs')
    const moved = folder('moved')
    const dir = ship(join(moved, 'assets'))
    const loaded = await nextLaunch(() => {
      electron.appPath = moved
    })
    expect(fromCache(loaded)).toBe(false)
    expectAllFrom(loaded, dir)
  })

  it('is scanned again when it lists only some of them: a damaged copy put right in the same place', async () => {
    const assets = join(electron.appPath, 'assets')
    const dir = ship(assets, APP_PROP_FILES.filter((file) => file !== 'fire.png'))
    const loaded = await nextLaunch(() => {
      ship(assets)
    })
    expect(fromCache(loaded)).toBe(false)
    expectAllFrom(loaded, dir)
  })
})

/*
 * Decision U45: the pictures can go while the app stays where it is (a cleaner,
 * an antivirus), and the kept catalogue went on listing them as tiles with no
 * picture, at every start.
 */
describe('the kept catalogue when the app’s pictures are gone', () => {
  it('is scanned again when one of them is, and that one is not listed', async () => {
    const dir = ship(join(electron.appPath, 'assets'))
    const loaded = await nextLaunch(() => rmSync(join(dir, 'fire.png')))
    expect(fromCache(loaded)).toBe(false)
    expect(propsOf(loaded).map((e) => basename(e.file))).toEqual(APP_PROP_FILES.filter((file) => file !== 'fire.png'))
  })

  it('and when a folder stands in its place', async () => {
    const dir = ship(join(electron.appPath, 'assets'))
    const loaded = await nextLaunch(() => {
      rmSync(join(dir, 'fire.png'))
      mkdirSync(join(dir, 'fire.png'))
    })
    expect(fromCache(loaded)).toBe(false)
    expect(propsOf(loaded)).toHaveLength(APP_PROP_FILES.length - 1)
  })

  it('asks for what it lists, not for the names this version knows: a newer version’s picture, gone since', async () => {
    const dir = ship(join(electron.appPath, 'assets'))
    const loaded = await nextLaunch((kept) => {
      kept.entries.push({ id: 'prop:zebra-png', kind: 'prop', name: 'zebra', file: join(dir, 'zebra.png'), tags: [], meta: {} })
    })
    expect(fromCache(loaded)).toBe(false)
    expectAllFrom(loaded, dir)
  })

  it('is used as it is while they are all there, one in a person’s own folder of that name too', async () => {
    ship(join(electron.appPath, 'assets'))
    const mine = folder('own')
    process.env.FORGE_ASSETS_DIR = mine
    own(mine, 'props', APP_PROPS_FOLDER, 'my_dog.png')
    const loaded = await nextLaunch((kept) => expect(kept.entries.map((e) => e.file)).toContain(`props/${APP_PROPS_FOLDER}/my_dog.png`))
    expect(fromCache(loaded)).toBe(true)
  })
})

describe("main's 'assets:place' and one of the app's own props", () => {
  async function placer(): Promise<(payload: unknown) => Promise<unknown>> {
    const { registerIpc } = await import('../../src/main/ipc')
    registerIpc(() => ({ webContents: { send: () => undefined } }) as never)
    return async (payload) => electron.handlers.get('assets:place')!({}, payload)
  }

  it('places the app’s own file by the absolute path the catalogue gave, marked and named as the Library has it', async () => {
    const dir = ship(join(electron.appPath, 'assets'), ['cash_stack.png'])
    process.env.FORGE_ASSETS_DIR = folder('packs')
    const { scanAssets } = await scanner()
    const [entry] = propsOf(await scanAssets())
    const place = await placer()
    const asset = (await place({ file: entry.file, fps: 30 })) as MediaAsset
    expect(asset.path).toBe(join(dir, 'cash_stack.png'))
    expect(asset).toMatchObject({ library: true, name: 'cash stack', kind: 'image', width: 768, height: 768 })
  }, 30_000)

  it('still refuses one on a share or at an address', async () => {
    ship(join(electron.appPath, 'assets'), ['fire.png'])
    const place = await placer()
    for (const file of ['\\\\server\\3dit\\app_props\\fire.png', '//server/3dit/app_props/fire.png', 'https://example.com/app_props/fire.png']) {
      await expect(place({ file, fps: 30 }), file).rejects.toThrow(NOT_A_LOCAL_FILE)
    }
  }, 30_000)
})
