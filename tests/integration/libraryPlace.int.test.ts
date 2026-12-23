import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '../../src/shared/timeline'
import { serializeProject } from '../../src/shared/project'
import { bakeForExport, type Bakers } from '../../src/shared/render/exportBake'
import { buildRenderPlan } from '../../src/shared/render/plan'
import { ciWarning } from './helperDiag'
import { FFMPEG, outputDir, pixelAt, run, saveFrame, writeNote } from './output'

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
  /** The app's own folder; userData unless a test sets another (the shipped library is <app path>/assets). */
  appPath: '',
  handlers: new Map<string, (event: unknown, payload?: unknown) => unknown>()
}))

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => electron.appPath || electron.userData,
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
  electron.appPath = ''
  scratch.push(electron.userData)
})

afterEach(() => {
  delete process.env.FORGE_ASSETS_DIR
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

  /*
   * Round 8 item 5: a catalogue file is named in the Media pool as the
   * Library names it (the entry's name: 'fire' for props/fire_3d.png, which
   * the file name made 'fire 3d'); a file with no entry keeps its file name
   * (a .png under stickers/ is no emoji, so it has none; a still the editor
   * rendered never has one).
   */
  it('names a catalogue file by its entry and a file with no entry by its file name', async () => {
    await png(join(electron.userData, 'assets', 'props', 'fire_3d.png'), 'red')
    await png(join(electron.userData, 'assets', 'stickers', 'dot_one.png'), 'red')
    await png(join(electron.userData, 'titles', 'solid-x.png'), 'blue')
    const place = await handler('assets:place')
    const prop = (await place({ file: 'props/fire_3d.png', fps: 30 })) as MediaAsset
    const loose = (await place({ file: 'stickers/dot_one.png', fps: 30 })) as MediaAsset
    const solid = (await place({ file: join(electron.userData, 'titles', 'solid-x.png'), fps: 30 })) as MediaAsset
    expect([prop.name, loose.name, solid.name]).toEqual(['fire', 'dot one', 'solid x'])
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

const still = (id: string, path: string): MediaAsset => ({
  id, path, name: basename(path), kind: 'image', durationFrames: 90, width: 32, height: 32, fps: null, hasVideo: true, hasAudio: false, size: 100
})

describe("main's 'project:recover'", () => {
  it('marks an older autosave’s files in the app’s folders, and not the person’s', async () => {
    const own = join(electron.userData, 'Weddings', 'Bride.png')
    const raster = join(electron.userData, 'raster', '4567cdef.png')
    for (const file of [own, raster]) await png(file, 'green')
    const file = join(electron.userData, 'autosave', 'autosave.json')
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(
      file,
      JSON.stringify({ ...serializeProject({ ...emptyProject(), assets: [still('own', own), still('raster', raster)] }), autosave: { projectPath: null } })
    )
    const recovered = (await (await handler('project:recover'))(file)) as { project: { assets: MediaAsset[] } }
    const library = Object.fromEntries(recovered.project.assets.map((a) => [a.id, a.library === true]))
    expect(library).toEqual({ own: false, raster: true })
  }, 30_000)
})

describe('the shipped library is the app’s whatever library is in use', () => {
  it('a sticker placed from the shipped library is marked on open after the library in use moved', async () => {
    // The shipped library at <app path>/assets; the one in use somewhere else (as installed packs make it).
    electron.appPath = mkdtempSync(join(tmpdir(), 'forge-library-app-'))
    scratch.push(electron.appPath)
    process.env.FORGE_ASSETS_DIR = join(electron.userData, 'elsewhere')
    const shipped = join(electron.appPath, 'assets', 'stickers', 'dot.png')
    const own = join(electron.userData, 'Weddings', 'Groom.png')
    for (const f of [shipped, own]) await png(f, 'red')
    const file = join(electron.userData, 'old.forge')
    writeFileSync(file, JSON.stringify(serializeProject({ ...emptyProject(), assets: [still('shipped', shipped), still('own', own)] })))
    const opened = (await (await handler('project:open'))(file)) as { project: { assets: MediaAsset[] } }
    const library = Object.fromEntries(opened.project.assets.map((a) => [a.id, a.library === true]))
    expect(library).toEqual({ shipped: true, own: false })
  }, 30_000)
})

/*
 * Fine-tuning Round 10, 10.6 to 10.8: what the app drew for a project is made
 * here when it opens (src/main/openCards.ts). The cases of the open itself are
 * in tests/projectOpenPaths.test.ts and tests/openCards.test.ts; here the
 * opened project is EXPORTED with the bundled ffmpeg and its pixels read, an
 * autosave is recovered, and a first and a second open are timed.
 */
const TEMPLATE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect width="1920" height="360" fill="#0000ff"/>' +
  '<text x="80" y="900" font-size="120" fill="#ffffff"><tspan>The Title</tspan></text></svg>'
const EMOJI = 'color/1F7E9.svg'

const drawnClip = (id: string, assetId: string, trackId: string, start: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration: 30, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})

function template(): void {
  const at = join(electron.userData, 'assets', 'titles', 't.svg')
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, TEMPLATE)
}

describe('a project from the other computer, opened here and exported', () => {
  const FOREIGN = { windows: 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit', mac: '/Users/Ravi Kumar/Library/Application Support/3dit' }
  const SIZE = { width: 320, height: 180 }

  for (const shape of ['windows', 'mac'] as const) {
    it(`from a ${shape} app folder: its title, its colour card, its graded adjustment layer and its emoji are all in the file`, async () => {
      const dir = await outputDir(`other-computer-${shape}`)
      // A folder named `3dit`, as the installed app's is: the looks are found by that name.
      electron.userData = join(electron.userData, '3dit')
      template()
      mkdirSync(join(electron.userData, 'assets', 'color'), { recursive: true })
      writeFileSync(
        join(electron.userData, 'assets', ...EMOJI.split('/')),
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72"><rect width="72" height="72" fill="#00ff00"/></svg>'
      )
      const grey = join(electron.userData, 'Weddings', 'grey.png')
      await png(grey, '0x808080')
      const there = (...rest: string[]): string => [FOREIGN[shape], ...rest].join(shape === 'windows' ? '\\' : '/')
      const raster = `${createHash('sha1').update(EMOJI).digest('hex').slice(0, 16)}.png`
      const base = emptyProject()
      const project: Project = {
        ...base,
        settings: { ...base.settings, ...SIZE },
        assets: [
          still('grey', grey),
          { ...still('sol', there('titles', 'solid-1.png')), ...SIZE },
          { ...still('tit', there('titles', 'title-1.png')), ...SIZE },
          { ...still('adj', there('titles', 'adjust-1.png')), width: 16, height: 16 },
          { ...still('emo', there('raster', raster)), width: 1024, height: 1024 }
        ],
        clips: [
          drawnClip('grey-1', 'grey', 'v1', 0, { duration: 90 }),
          drawnClip('solid-1', 'sol', 'v1', 90, { solid: { color: '#ff0000', opacity: 1, version: 2 } }),
          drawnClip('title-1', 'tit', 'v2', 0, { title: { template: 'titles/t.svg', texts: ['Priya'], version: 1 } }),
          drawnClip('adjust-1', 'adj', 'v2', 30, {
            adjustment: true,
            // Only the look grades it: a layer whose look was not found would leave the photo as it is.
            color: { brightness: 0, contrast: 1, saturation: 1, lut: { file: there('looks', 'v1', 'warm-film.cube'), name: 'Warm Film', intensity: 1 } }
          }),
          drawnClip('emoji-1', 'emo', 'v2', 60)
        ]
      }
      const file = join(electron.userData, 'from-there.forge')
      writeFileSync(file, JSON.stringify(serializeProject(project)))
      const { project: opened } = (await (await handler('project:open'))(file)) as { project: Project }
      expect(opened.assets.filter((a) => a.offline).map((a) => a.id)).toEqual([])
      expect(opened.assets.map((a) => a.library === true)).toEqual([false, true, true, true, true])

      const { renderSolid, renderTitle } = await import('../../src/main/titles')
      const none = async (): Promise<never> => {
        throw new Error('nothing of this kind is in the project')
      }
      const bakers: Bakers = {
        solid: (spec, clipId, width, height) => renderSolid({ color: spec.color, opacity: spec.opacity, gradient: spec.gradient, clipId, width, height }),
        title: (spec, clipId, width, height) => renderTitle({ template: spec.template, texts: spec.texts, clipId, width, height, pin: spec.pin === true }),
        text: none, textSequence: none, paper: none, carousel: none, moment: none, graphic: none
      }
      const outputPath = join(dir, 'export.mp4')
      await run(FFMPEG, buildRenderPlan({ project: await bakeForExport(opened, SIZE, bakers), outputPath, canvas: SIZE }).args)

      const read = async (name: string, seconds: number, x: number, y: number): Promise<number[]> => {
        await saveFrame(outputPath, seconds, join(dir, `${name}.png`))
        return pixelAt(outputPath, seconds, x, y, SIZE)
      }
      const bar = await read('title', 0.5, 160, 20)
      const plain = await read('title', 0.5, 160, 90)
      const graded = await read('graded', 1.5, 160, 90)
      const emoji = await read('emoji', 2.5, 160, 90)
      const card = await read('card', 3.5, 160, 90)
      await writeNote(dir, [
        `# A project saved in a ${shape} app folder, opened here and exported`,
        `title's bar ${bar}; the grey photo under it ${plain}; the same photo under the graded layer ${graded}`,
        `emoji ${emoji}; the colour card ${card}`
      ])
      expect(bar[2]).toBeGreaterThan(200)
      expect(bar[0]).toBeLessThan(60)
      expect(Math.max(...plain) - Math.min(...plain)).toBeLessThan(12)
      expect(Math.abs(plain[0] - 128)).toBeLessThan(12)
      // Warm Film turns a neutral grey warm: red above blue.
      expect(graded[0] - graded[2]).toBeGreaterThan(8)
      expect(emoji[1]).toBeGreaterThan(200)
      expect(emoji[0]).toBeLessThan(60)
      expect(card[0]).toBeGreaterThan(200)
      expect(card[1]).toBeLessThan(60)
    }, 60_000)
  }
})

describe("main's 'project:recover' and the app's own pictures", () => {
  it('a recovered autosave shows its own title, though its copy drew over the shared picture', async () => {
    template()
    const { renderTitle } = await import('../../src/main/titles')
    const draw = (words: string, clipId: string): Promise<string> =>
      renderTitle({ template: 'titles/t.svg', texts: [words], clipId, width: 320, height: 180, pin: false })
    const shared = await draw('Anna', 'title-1')
    const want = readFileSync(await draw('Priya', 'want'))
    const base = emptyProject()
    const project: Project = {
      ...base,
      settings: { ...base.settings, width: 320, height: 180 },
      assets: [still('tit', shared)],
      clips: [drawnClip('title-1', 'tit', 'v1', 0, { title: { template: 'titles/t.svg', texts: ['Priya'], version: 1 } })]
    }
    const file = join(electron.userData, 'autosave', 'autosave.json')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify({ ...serializeProject(project), autosave: { projectPath: null } }))
    const recovered = (await (await handler('project:recover'))(file)) as { project: Project }
    expect(readFileSync(recovered.project.assets[0].path).equals(want)).toBe(true)
    expect(recovered.project.assets[0].library).toBe(true)
  }, 30_000)
})

/*
 * A reading, not a bound: how long the first and the second open of a project
 * with 60 different cards take at 1080p. Said on Windows, where nobody has
 * measured it (`ciWarning`); on the Mac it is in tests/output/open-cards.
 */
describe('the first and the second open of a project with 60 different titles and colour cards', () => {
  it('draws each once, and the second open draws none', async () => {
    const dir = await outputDir('open-cards')
    template()
    const base = emptyProject()
    const cards = Array.from({ length: 60 }, (_, i) => i)
    // Half of them there, as an ordinary project's are on its own computer; half missing, as another computer's are.
    for (const i of cards) if (i % 4 < 2) await png(join(electron.userData, 'titles', `card-${i}.png`), 'green')
    const project: Project = {
      ...base,
      settings: { ...base.settings, width: 1920, height: 1080 },
      assets: cards.map((i) => still(`a${i}`, join(electron.userData, 'titles', `card-${i}.png`))),
      clips: cards.map((i) =>
        drawnClip(`card-${i}`, `a${i}`, 'v1', i * 30, i % 2 === 0
          ? { title: { template: 'titles/t.svg', texts: [`Table ${i}`], version: 1 } }
          : { solid: { color: `#${(i * 4096 + 255).toString(16).padStart(6, '0')}`, opacity: 1, version: 1 } })
      )
    }
    const file = join(electron.userData, 'cards.forge')
    writeFileSync(file, JSON.stringify(serializeProject(project)))
    const open = await handler('project:open')
    const timed = async (): Promise<{ ms: number; project: Project }> => {
      const from = performance.now()
      const answer = (await open(file)) as { project: Project }
      return { ms: Math.round(performance.now() - from), project: answer.project }
    }
    const first = await timed()
    const second = await timed()
    const line = `60 different titles and colour cards at 1920x1080: first open ${first.ms} ms, second open ${second.ms} ms`
    await writeNote(dir, [line])
    if (process.platform === 'win32') ciWarning('openCards: the reading', line)
    expect(new Set(first.project.assets.map((a) => a.path)).size).toBe(60)
    for (const a of first.project.assets) expect(existsSync(a.path)).toBe(true)
    expect(second.project.assets).toEqual(first.project.assets)
  }, 120_000)
})
