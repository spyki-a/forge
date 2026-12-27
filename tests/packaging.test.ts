import { describe, it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, type Stats } from 'node:fs'
import { basename, join, resolve } from 'node:path'
// electron-builder's own matcher, so the filter is judged as the build judges it.
import { getFileMatchers } from 'app-builder-lib/out/fileMatcher'
// js-yaml ships no types and is used only here, so the shape is declared at
// the point of use rather than adding a dependency for one function.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- no bundled type declarations
import { load } from 'js-yaml'
import { APP_FONT_FILES, APP_PROP_FILES, APP_PROPS_FOLDER } from '@shared/assets/catalog'
import { APP_SOUNDS_FOLDER, APP_SOUND_SECONDS } from '@shared/assets/propSounds'

/*
 * The packaging config has to agree with the code, and nothing else checks it.
 *
 * Three places in `src/main` resolve a path that only exists because
 * `electron-builder.yml` puts something there. None of them can fail in
 * development — `app.isPackaged` is false, so every one takes the other branch
 * — and none of them is exercised by any other test. The first sign of a
 * mismatch is a user's install: an error dialog, an empty asset library, or a
 * sidecar that never starts.
 *
 * So this reads the real config and asserts the coupling. It is a cheap test
 * for an expensive failure, and it is the only thing standing between "someone
 * tidied the builder config" and "the app is inert on a machine we cannot see".
 */

const ROOT = resolve(__dirname, '..')

interface BuilderConfig {
  appId?: string
  productName?: string
  files?: string[]
  asarUnpack?: string[]
  extraResources?: { from: string; to: string; filter?: string[] }[]
  win?: { target?: unknown }
  mac?: {
    target?: unknown
    extendInfo?: Record<string, unknown>
    icon?: string
    identity?: string | null
    hardenedRuntime?: boolean
    gatekeeperAssess?: boolean
    entitlements?: string
    entitlementsInherit?: string
  }
  nsis?: { oneClick?: boolean; include?: string; deleteAppDataOnUninstall?: boolean }
  directories?: { buildResources?: string }
  publish?: unknown
}

const config = load(readFileSync(resolve(ROOT, 'electron-builder.yml'), 'utf8')) as BuilderConfig
const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))

describe('the packaged app can find its binaries', () => {
  it('unpacks both ffmpeg installers from the asar', () => {
    /*
     * `resolveBinary` in src/main/ffmpeg/paths.ts rewrites `app.asar` to
     * `app.asar.unpacked` for these two. Nothing can be EXECUTED from inside
     * an asar archive, so without the unpack rule `assertBinaries()` puts up
     * its dialog at startup and the app cannot process a single frame.
     */
    const unpack = (config.asarUnpack ?? []).join('\n')
    expect(unpack).toContain('@ffmpeg-installer')
    expect(unpack).toContain('@ffprobe-installer')
  })

  it('unpacks sharp, which has native bindings with the same problem', () => {
    const unpack = (config.asarUnpack ?? []).join('\n')
    expect(unpack).toContain('sharp')
  })

  it('keeps both installers as runtime dependencies', () => {
    // In devDependencies they would not be packaged at all, and the unpack
    // rule above would have nothing to unpack.
    expect(Object.keys(pkg.dependencies)).toContain('@ffmpeg-installer/ffmpeg')
    expect(Object.keys(pkg.dependencies)).toContain('@ffprobe-installer/ffprobe')
  })
})

describe('the packaged app can find its resources', () => {
  const resourceFor = (name: string): { from: string; to: string; filter?: string[] } | undefined =>
    (config.extraResources ?? []).find((r) => r.to === name)

  const assets = resolve(ROOT, 'assets')
  const stat = (dir: boolean): Stats => ({ isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false }) as Stats
  /** What git tracks under assets/, forward slashes on both systems. */
  const trackedAssets = (): string[] =>
    execFileSync('git', ['ls-files', '-z', 'assets'], { cwd: ROOT, encoding: 'utf8', windowsHide: true }).split('\0').filter(Boolean)
  /** Whether the build packs a path under assets/, asked of electron-builder's own matcher over the real config. */
  const assetsShips = (): ((rel: string, dir?: boolean) => boolean) => {
    const matchers = getFileMatchers(config as never, 'extraResources', resolve(ROOT, 'resources-under-test'), {
      macroExpander: (pattern: string) => pattern,
      customBuildOptions: {} as never,
      globalOutDir: resolve(ROOT, 'dist'),
      defaultSrc: ROOT
    })
    const matcher = (matchers ?? []).filter((m) => basename(m.to) === 'assets')
    expect(matcher, 'one extraResources entry lands at assets/').toHaveLength(1)
    expect(matcher[0].from).toBe(assets)
    const ships = matcher[0].createFilter()
    return (rel, dir = false) => ships(join(assets, ...rel.split('/')), stat(dir))
  }

  it('puts the asset library where scanAssets looks for it', () => {
    // assetsRoot() -> join(process.resourcesPath, 'assets')
    expect(resourceFor('assets')?.from).toBe('assets')
  })

  it('ships under assets/ every file git tracks there and nothing else, by electron-builder’s own matcher (docs/BETA.md R6)', () => {
    /*
     * A development Mac's assets/ is the whole library, its system,
     * personal-use and commercial fonts included; an installer packed there
     * carried all of it. The filter lets through only the tracked files (the
     * app's own faces, their licences and its props), so "never pack an installer
     * on this Mac" is no longer the only thing between those files and a
     * download. Judged as the build judges it, file by file.
     */
    const ships = assetsShips()

    // Every tracked file ships, and the folder that holds them is walked.
    const tracked = trackedAssets()
    expect(tracked.length, 'git tracks the app’s own faces under assets/').toBeGreaterThanOrEqual(APP_FONT_FILES.length)
    for (const name of APP_FONT_FILES) expect(tracked, name).toContain(`assets/fonts/${name}`)
    for (const rel of tracked) expect(ships(rel.slice('assets/'.length)), rel).toBe(true)
    expect(ships('fonts', true), 'fonts/').toBe(true)

    // Nothing untracked: the library's kinds, its fonts by every kind of licence, and whatever this disk holds.
    const untracked = [
      'fonts/Oswald-Bold.ttf', 'fonts/Arial Bold.ttf', 'fonts/Faster Break.otf', 'fonts/Dunker_PERSONAL_USE_ONLY.otf',
      'fonts/OFL-Oswald.txt', 'fonts/sub/NotoSansTelugu-Regular.ttf', 'sfxx/pop_bubble.wav', 'sfxx/cinematic/CREDITS.md',
      'color/svg/1F600.svg', 'transitions/wipe.jpg', 'titles/a.svg', 'props_3d/a.glb', 'NotoSansTelugu-Regular.ttf'
    ]
    const onDisk: string[] = []
    const walk = (dir: string): void => {
      if (!existsSync(dir)) return
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name)
        if (entry.isDirectory()) walk(full)
        else onDisk.push(full.slice(assets.length + 1).split('\\').join('/'))
      }
    }
    walk(assets)
    const trackedHere = new Set(tracked.map((rel) => rel.slice('assets/'.length)))
    for (const rel of new Set([...untracked, ...onDisk.filter((rel) => !trackedHere.has(rel))])) {
      expect(ships(rel), rel).toBe(false)
    }
    for (const dir of ['sfxx', 'color', 'transitions', 'titles', 'props_3d']) expect(ships(dir, true), `${dir}/`).toBe(false)
  })

  it('ships the app’s own props: the names in code, the files git tracks and the files on disk are one list, and nothing else in the folder ships', () => {
    /*
     * The scan lists exactly APP_PROP_FILES, so a picture tracked and not
     * named there is packed and never shown, and one named and not tracked is
     * missing from every copy CI builds while it shows on the machine that
     * drew it. A stray picture dropped into the folder would pass the filter:
     * the third list is what catches it, on the machine that packs.
     */
    const names = [...APP_PROP_FILES].sort()
    expect(new Set(names).size, 'no name twice').toBe(names.length)
    expect(names.length).toBeGreaterThanOrEqual(78)
    const prefix = `assets/${APP_PROPS_FOLDER}/`
    const tracked = trackedAssets().filter((rel) => rel.startsWith(prefix)).map((rel) => rel.slice(prefix.length))
    expect(tracked.sort(), 'git tracks what the code names').toEqual(names)
    // The Finder's file and a coding session's folder are nobody's picture, and the filter refuses both (below).
    const onDisk = readdirSync(join(assets, APP_PROPS_FOLDER)).filter((name) => name !== '.DS_Store' && name !== '.claude')
    expect(onDisk.sort(), 'the folder holds what the code names').toEqual(names)

    const ships = assetsShips()
    expect(ships(APP_PROPS_FOLDER, true), 'the folder is walked').toBe(true)
    for (const name of names) expect(ships(`${APP_PROPS_FOLDER}/${name}`), name).toBe(true)
    for (const rel of ['app_props/x.blend', 'app_props/sub/x.png', 'app_props/.DS_Store', 'app_props/.claude/x', 'props_3d/fire_3d.png']) expect(ships(rel), rel).toBe(false)
  })

  it('ships the sound of each of those props, with the note of where they come from: named in code, tracked and packed', () => {
    // One not tracked plays on the machine that made it and is silent in every copy CI builds.
    const names = [...Object.keys(APP_SOUND_SECONDS).map((name) => `${name}.wav`), 'SOURCES.txt'].sort()
    const prefix = `assets/${APP_SOUNDS_FOLDER}/`
    const tracked = trackedAssets().filter((rel) => rel.startsWith(prefix)).map((rel) => rel.slice(prefix.length))
    expect(tracked.sort(), 'git tracks what the code names').toEqual(names)

    const ships = assetsShips()
    expect(ships(APP_SOUNDS_FOLDER, true), 'the folder is walked').toBe(true)
    for (const name of names) expect(ships(`${APP_SOUNDS_FOLDER}/${name}`), name).toBe(true)
    for (const rel of ['app_sounds/x.mp3', 'app_sounds/sub/x.wav', 'app_sounds/sounds.json', 'app_sounds/.DS_Store', 'app_sounds/.claude/x']) expect(ships(rel), rel).toBe(false)
  })

  it('puts the sidecar beside the app, not inside the asar', () => {
    // sidecarDir() -> join(process.resourcesPath, 'sidecar'). Python cannot
    // import from inside an archive any more than ffmpeg can execute from one.
    expect(resourceFor('sidecar')?.from).toBe('sidecar')
  })

  it('leaves the virtualenv out — it is half a gigabyte and platform-specific', () => {
    const filter = (resourceFor('sidecar')?.filter ?? []).join('\n')
    expect(filter).toContain('!.venv')
    expect(filter).toMatch(/!.*__pycache__/)
  })

  it('leaves out every virtualenv in sidecar/, by electron-builder’s own matcher, and still ships what the helper needs', () => {
    /*
     * `toContain('!.venv')` above is a substring of the joined filter, so it
     * could never tell `.venv-faces` (108 MB, docs/CLIPS.md §4.3's measured
     * mediapipe venv) from `.venv`. And a list of names can only hold the
     * venvs somebody remembered (docs/CLIPS.md §3a.6: the filter became
     * `!.venv*`). So the config is read through app-builder-lib's
     * `getFileMatchers`, the function the build itself calls, and every
     * `.venv*` folder on this disk, the two named ones, and one nobody has
     * made yet are each refused: the folder, and a file deep inside it (a
     * pattern with a dot gets no implied `/**`, fileMatcher.js, so the folder
     * entry alone would let its contents through).
     */
    const sidecar = resolve(ROOT, 'sidecar')
    const matchers = getFileMatchers(config as never, 'extraResources', resolve(ROOT, 'resources-under-test'), {
      macroExpander: (pattern: string) => pattern,
      customBuildOptions: {} as never,
      globalOutDir: resolve(ROOT, 'dist'),
      defaultSrc: ROOT
    })
    const matcher = (matchers ?? []).filter((m) => basename(m.to) === 'sidecar')
    expect(matcher, 'one extraResources entry lands at sidecar/').toHaveLength(1)
    expect(matcher[0].from).toBe(sidecar)
    const ships = matcher[0].createFilter()
    const stat = (dir: boolean): Stats => ({ isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false }) as Stats

    const onDisk = readdirSync(sidecar, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith('.venv'))
      .map((entry) => entry.name)
    for (const name of new Set(['.venv', '.venv-faces', '.venv-stems', ...onDisk])) {
      expect(ships(join(sidecar, name), stat(true)), `${name}/`).toBe(false)
      expect(ships(join(sidecar, name, 'lib', 'python3.14', 'site-packages', 'numpy', '__init__.py'), stat(false)), `a file inside ${name}`).toBe(false)
      expect(ships(join(sidecar, name, 'Scripts', 'python.exe'), stat(false)), `${name}'s python.exe`).toBe(false)
    }
    // Not a filter that drops everything: the helper's code, both locks, resolved.json and the self-test's model ship.
    for (const kept of [
      'forge_sidecar/__main__.py',
      'forge_sidecar/selftest/identity.onnx',
      'pack/lock-darwin-arm64.txt',
      'pack/lock-win32-x64.txt',
      'pack/resolved.json'
    ]) {
      const path = join(sidecar, ...kept.split('/'))
      expect(existsSync(path), `${kept} is on disk`).toBe(true)
      expect(ships(path, stat(false)), kept).toBe(true)
    }
    expect(ships(join(sidecar, 'forge_sidecar'), stat(true)), 'forge_sidecar/').toBe(true)
    // Nor what a coding session or the Finder leaves beside it: both were on this disk and in the installer.
    expect(ships(join(sidecar, '.claude'), stat(true)), '.claude/').toBe(false)
    expect(ships(join(sidecar, '.claude', '.cc-writes', 'x'), stat(false)), 'a file inside .claude').toBe(false)
    expect(ships(join(sidecar, '.DS_Store'), stat(false)), '.DS_Store').toBe(false)
    expect(ships(join(sidecar, 'forge_sidecar', 'capabilities', '.DS_Store'), stat(false)), 'a .DS_Store deeper in').toBe(false)
  })

  it('leaves out the filename Windows cannot extract', () => {
    /*
     * `sidecar/:memory:.ses` is still on disk here: onnxruntime wrote its
     * session's file under that name. A colon is illegal in a Windows filename,
     * so an installer carrying it would fail to extract on the one platform it
     * is aimed at. It is gitignored, which is NOT the same as unpackaged.
     */
    const filter = (resourceFor('sidecar')?.filter ?? []).join('\n')
    expect(filter).toMatch(/!.*:memory:/)
  })

  it('ships the requirements files, so the sidecar can be set up after install', () => {
    // They are not excluded by any filter. An installed app runs the helper on
    // the pack it installs (from sidecar/pack/'s locks, which the matcher test
    // above holds), or on FORGE_PYTHON, which a person sets up from these.
    const filter = (resourceFor('sidecar')?.filter ?? []).join('\n')
    expect(filter).not.toMatch(/!.*requirements/)
  })
})

describe('what the installer is', () => {
  it('builds an NSIS installer for Windows, not a portable exe', () => {
    // The app writes to userData — downloads, stems, the fetched yt-dlp — and
    // an installed app is the shape that has a sensible place for those.
    expect(JSON.stringify(config.win?.target)).toContain('nsis')
  })

  it('does not install with one click', () => {
    // A first install on a machine nobody has tested is exactly when someone
    // wants to see where it is going and be able to undo it.
    expect(config.nsis?.oneClick).toBe(false)
  })

  it('uninstalls the AI helper’s pack, and only the pack, and not on an update (docs/CLIPS.md §3a.6)', () => {
    /*
     * The pack is ~0.7 GB the app put in userData itself, and electron-builder
     * leaves userData on an uninstall. build/installer.nsh's customUnInstall
     * removes `$APPDATA\${PRODUCT_NAME}\python`, inside `${ifNot}
     * ${isUpdated}`: an update runs the old uninstaller silently with
     * --updated, and the pack must survive it. One ordered shape: the include
     * names the file; the macro is exactly one guard from its first line to
     * its last; every RMDir in the file is inside that guard and ends in
     * `\python` (never models, never userData itself). The guard's runtime
     * behaviour is unmeasured until the Surface's update run (§3a.9).
     */
    expect(config.nsis?.include).toBe('build/installer.nsh')
    expect(config.directories?.buildResources).toBe('build')
    // Unset: the models, the projects and the settings are the user's.
    expect(config.nsis?.deleteAppDataOnUninstall).toBeUndefined()
    const text = readFileSync(resolve(ROOT, config.nsis!.include!), 'utf8')
    // The script's lines without its comments (NSIS: `;` or `#` to the end of a line).
    const code = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith(';') && !line.startsWith('#'))

    expect([...text.matchAll(/^\s*!macro\s+customUnInstall\b/gim)], 'one customUnInstall').toHaveLength(1)
    const start = code.indexOf('!macro customUnInstall')
    const end = code.indexOf('!macroend', start)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(end).toBeGreaterThan(start)
    const body = code.slice(start + 1, end)

    // The guard opens on the macro's first line and closes on its last, so nothing in it runs on an update.
    expect(body[0]).toBe('${ifNot} ${isUpdated}')
    let depth = 0
    let closes = -1
    body.forEach((line, i) => {
      if (/^\$\{(if|ifNot)\}/i.test(line)) depth++
      else if (/^\$\{endif\}$/i.test(line)) {
        depth--
        if (depth === 0 && closes < 0) closes = i
      }
    })
    expect(closes, 'the guard’s ${endif} is the macro’s last line').toBe(body.length - 1)

    // Every RMDir in the file, by matchAll: inside the guard, and only ever a `python` folder of userData.
    const removes = [...text.matchAll(/^\s*RMDir\b.*$/gim)].map((m) => m[0].trim())
    expect(removes.length).toBeGreaterThan(0)
    expect(removes).toContain('RMDir /r "$APPDATA\\${PRODUCT_NAME}\\python"')
    // 3dit's own pack only: since R7 the package name ('forge') names development's folder and the old installed
    // Forge's, which 3dit installs beside, so its `python` is not 3dit's to remove (the critics, 2026-12-08).
    expect(removes).toEqual(['RMDir /r "$APPDATA\\${PRODUCT_NAME}\\python"'])
    expect(code.join('\n')).not.toMatch(/APP_PACKAGE_NAME/)
    for (const line of removes) {
      expect(line).toMatch(/^RMDir \/r "\$APPDATA\\\$\{[A-Z_]+\}\\python"$/)
      expect(body.indexOf(line), `${line} is inside the guard`).toBeGreaterThan(0)
    }
    expect(code.join('\n')).not.toMatch(/models|projects/i)

    // Every line of the macro is one of these kinds, and nothing in the file stands outside it: a Delete, an
    // Exec or a RMDir of anything but a userData `python` folder fails here, not only an RMDir (a verifier's
    // mutation added `Delete "$APPDATA\${PRODUCT_NAME}\settings.json"` inside the guard and this test passed).
    const allowed = [
      /^\$\{ifNot\} \$\{isUpdated\}$/,
      /^\$\{if\} \$installMode == "all"$/,
      /^SetShellVarContext (current|all)$/,
      /^\$\{endif\}$/,
      /^RMDir \/r "\$APPDATA\\\$\{[A-Z_]+\}\\python"$/
    ]
    expect(body.filter((line) => !allowed.some((re) => re.test(line))), 'lines of a kind the uninstaller has no business running').toEqual([])
    expect(code, 'the file is the macro and nothing else').toEqual(['!macro customUnInstall', ...body, '!macroend'])
  })

  it('publishes nothing as a side effect of building', () => {
    expect(config.publish).toBeNull()
  })

  it('names the app and its id', () => {
    expect(config.appId).toMatch(/^[a-z0-9.-]+$/)
    expect(config.productName).toBeTruthy()
    // Every segment starts with a letter (a bundle id rule), and the id is the
    // one decided on 2026-12-08: it is permanent once a tester installs, since
    // the Mac's bundle id and the Windows installer's product id come from it.
    expect(config.appId?.split('.').every((part) => /^[a-z]/.test(part))).toBe(true)
    expect(config.appId).toBe('meme.threedit.app')
  })

  it('points at the entry electron-vite actually writes', () => {
    expect(pkg.main).toBe('./out/main/index.js')
    expect((config.files ?? []).some((f) => f.startsWith('out'))).toBe(true)
  })

  it('has both pack scripts, because each platform must build itself', () => {
    /*
     * `@ffmpeg-installer` ships the binary as an OPTIONAL dependency per
     * platform, so `npm ci` on a Mac installs only darwin-arm64 — packing
     * Windows from macOS yields an installer with NO ffmpeg in it. CI runs
     * each script on its own runner.
     */
    expect(pkg.scripts['pack:win']).toContain('--win')
    expect(pkg.scripts['pack:mac']).toContain('--mac')
  })
})


describe('the installed app’s name, data folder, artifacts and icon (docs/BETA.md R7)', () => {
  it('writes the product’s name into the packaged package.json and keeps the code name, by electron-builder’s own transformer', async () => {
    /*
     * The packaged package.json is what Electron reads its name from, and the
     * name is what its data folder is called (electron.d.ts getName(): the
     * productName is preferred over the name). electron-builder writes that
     * file through this transformer, with `config.extraMetadata` and nothing
     * else of the config (platformPackager.js passes config.extraMetadata;
     * fileTransformer.js modifyMainPackageJson deepAssigns it). So this is the
     * installed app's folder, measured with the builder's own code: `3dit`,
     * while development, reading the repository's file, stays `forge`.
     */
    const { createTransformer } = (await import('app-builder-lib/out/fileTransformer')) as unknown as {
      createTransformer: (srcDir: string, configuration: object, extraMetadata: object | null, extra: null) => (file: string) => Promise<string | null> | null
    }
    const transform = createTransformer(ROOT, config, (config as { extraMetadata?: object }).extraMetadata ?? null, null)
    const written = await transform(join(ROOT, 'package.json'))
    expect(typeof written).toBe('string')
    const packaged = JSON.parse(String(written)) as Record<string, unknown>
    expect(packaged.productName).toBe('3dit')
    expect(packaged.name).toBe('forge')
    expect(packaged.version).toBe(pkg.version)
    expect(packaged.main).toBe(pkg.main)
  })

  it('is a configuration electron-builder itself accepts (its own schema: the new keys are where it reads them)', async () => {
    const { validateConfiguration } = (await import('app-builder-lib/out/util/config/config')) as unknown as {
      validateConfiguration: (config: object, logger: object) => Promise<void>
    }
    const { DebugLogger } = (await import('builder-util')) as unknown as { DebugLogger: new (enabled: boolean) => object }
    const full = load(readFileSync(resolve(ROOT, 'electron-builder.yml'), 'utf8')) as object
    await expect(validateConfiguration(full, new DebugLogger(false))).resolves.toBeUndefined()
    // And it refuses what it does not know, so the line above means something.
    await expect(validateConfiguration({ ...full, notAKey: 1 }, new DebugLogger(false))).rejects.toThrow(/notAKey/)
  })

  it('gives artifacts names GitHub keeps as they are', async () => {
    // What the release job will upload (R9): electron-builder renames a file
    // with any other character, and the update notice links to the release page.
    // The builder's own rule, read from its source: importing platformPackager
    // alone trips its circular imports, so the test takes the one expression.
    const source = readFileSync(resolve(ROOT, 'node_modules', 'app-builder-lib', 'out', 'platformPackager.js'), 'utf8')
    const rule = /function isSafeGithubName\(name\) \{\s*return \/(.+?)\/\.test\(name\);/.exec(source)
    expect(rule).not.toBeNull()
    const safe = new RegExp(rule![1])
    const isSafeGithubName = (name: string): boolean => safe.test(name)
    expect(isSafeGithubName('Forge 1.0.0.exe')).toBe(false)
    const full = load(readFileSync(resolve(ROOT, 'electron-builder.yml'), 'utf8')) as { win: { artifactName: string }; mac: { artifactName: string } }
    const expand = (pattern: string, arch: string, ext: string): string =>
      pattern.replace('${productName}', String(config.productName)).replace('${version}', pkg.version).replace('${arch}', arch).replace('${ext}', ext)
    const names = [expand(full.win.artifactName, 'x64', 'exe'), expand(full.mac.artifactName, 'arm64', 'dmg')]
    expect(names).toEqual([`3dit-${pkg.version}-windows-x64.exe`, `3dit-${pkg.version}-mac-arm64.dmg`])
    for (const name of names) expect(isSafeGithubName(name), name).toBe(true)
  })

  it('gives Windows a four-part PRODUCT version from the beta version, by electron-builder’s own rule', async () => {
    // The exe's product version and the installer's VIProductVersion (winPackager.js productVersion,
    // NsisTarget.js) must be X.X.X.X; '0.1.0-beta.1' would throw if a part were not a number.
    const { AppInfo } = await import('app-builder-lib/out/appInfo')
    const weird = AppInfo.prototype.getVersionInWeirdWindowsForm.call({ version: pkg.version, buildNumber: undefined } as unknown as InstanceType<typeof AppInfo>)
    expect(weird).toMatch(/^\d+\.\d+\.\d+\.\d+$/)
    expect(weird).toBe('0.1.0.0')
  })

  it('gives the exe a FILE version resedit makes from the version string itself (so 0.1.0 sits below its betas)', async () => {
    /*
     * winPackager.js hands resedit `fileVersion: appInfo.shortVersion || appInfo.buildVersion`, the plain
     * version, and resedit splits it on '.' and clamps what is not a number to 0: '0.1.0-beta.1' is 0.1.0.1,
     * and the release 0.1.0 is 0.1.0.0, LOWER than its betas. Nothing compares these today (NSIS does not);
     * this records it so the release job knows (a critic measured it, 2026-12-08).
     */
    const { Resource } = await import('resedit')
    const fileVersion = (version: string): string => {
      const info = Resource.VersionInfo.createEmpty()
      info.setFileVersion(version)
      const { fileVersionMS: ms, fileVersionLS: ls } = info.fixedInfo
      return [ms >>> 16, ms & 0xffff, ls >>> 16, ls & 0xffff].join('.')
    }
    // Worked from the version, not written out, so the next beta's bump does not break it: 'X.Y.Z-beta.N'
    // splits into X, Y, 'Z-beta' (not a number, so 0) and N.
    const [major, minor] = pkg.version.split('.')
    const n = pkg.version.split('.').pop()
    expect(fileVersion(pkg.version)).toBe(`${major}.${minor}.0.${n}`)
    expect(fileVersion('0.1.0-beta.1')).toBe('0.1.0.1')
    expect(fileVersion('0.1.0')).toBe('0.1.0.0')
  })

  it('takes Windows’ icon from build/icon.png and the Mac’s from build/icon-mac.png, never the SVG they are drawn from', async () => {
    /*
     * electron-builder looks for the icon among candidates in order, the
     * build folder first, then the project (platformPackager.js resolveIcon,
     * iconConverter.js buildSourceCandidates), and the list it starts from is
     * the platform's own `icon` before the top-level one
     * (platformPackager.js getIconPath: `platformSpecificBuildOptions.icon ||
     * config.icon`). The first candidate that exists is the one converted:
     * the Mac's icns from build/icon-mac.png (the art with Apple's margin,
     * docs/BETA.md R8), Windows' ico from build/icon.png (the full square).
     */
    const source = readFileSync(resolve(ROOT, 'node_modules', 'app-builder-lib', 'out', 'platformPackager.js'), 'utf8')
    expect(source).toContain('this.resolveIcon((0, builder_util_1.asArray)(this.platformSpecificBuildOptions.icon || this.config.icon), [], format)')
    const { buildSourceCandidates } = await import('app-builder-lib/out/util/iconConverter')
    const icon = (config as { icon?: string }).icon
    expect(icon).toBe('build/icon.png')
    expect(config.mac?.icon).toBe('build/icon-mac.png')
    expect((config.win as { icon?: string } | undefined)?.icon).toBeUndefined()
    const roots = [resolve(ROOT, config.directories?.buildResources ?? 'build'), ROOT]
    const want = { icns: ['icon-mac.png', config.mac?.icon || icon], ico: ['icon.png', (config.win as { icon?: string } | undefined)?.icon || icon] } as const
    for (const format of ['icns', 'ico'] as const) {
      const [name, configured] = want[format]
      const candidates = buildSourceCandidates([String(configured)], format)
      const found = candidates.flatMap((c) => roots.map((r) => join(r, c))).find((p) => existsSync(p))
      expect(found && basename(found), format).toBe(name)
      expect(found?.split('\\').join('/').endsWith(`/build/${name}`), format).toBe(true)
    }
  })
})

describe('the Mac app is signed ad hoc, with the hardened runtime and its entitlements (docs/BETA.md R8)', () => {
  /*
   * electron-builder 26.15.3, read in node_modules: `identity: null` skips
   * signing (macPackager.js sign → handleNullIdentity); `'-'` builds an
   * ad-hoc Identity (mac/MacTargetHelper.js findSigningIdentity) and warns
   * that the hardened runtime then needs disable-library-validation; the
   * runtime is on unless set to false (getOptionsForFile); the app takes
   * `entitlements`, everything inside it `entitlementsInherit`
   * (getOptionsForFile's getEntitlements). The schema's own words, held below
   * so a builder upgrade that changes them is seen.
   */
  const ENTITLEMENTS = [
    'com.apple.security.cs.allow-jit',
    'com.apple.security.cs.allow-unsigned-executable-memory',
    'com.apple.security.cs.disable-library-validation',
    'com.apple.security.device.audio-input'
  ]
  const scheme = JSON.parse(readFileSync(resolve(ROOT, 'node_modules', 'app-builder-lib', 'scheme.json'), 'utf8')) as {
    definitions: { MacConfiguration: { properties: Record<string, { description?: string; default?: unknown; type?: unknown }> } }
  }
  const macKeys = scheme.definitions.MacConfiguration.properties

  it('signs ad hoc: identity is "-" (null skipped signing; unset would search the keychain)', () => {
    expect(config.mac?.identity).toBe('-')
    expect(macKeys.identity.description).toContain('**`"-"`**: opt in to ad-hoc signing explicitly')
  })

  it('keeps the hardened runtime on and Gatekeeper’s assessment off', () => {
    expect(config.mac?.hardenedRuntime).not.toBe(false)
    expect(macKeys.hardenedRuntime.default).toBe(true)
    // An ad-hoc app always fails the assessment, so true would fail every Mac pack.
    expect(config.mac?.gatekeeperAssess).not.toBe(true)
    expect(macKeys.gatekeeperAssess.default).toBe(false)
  })

  it('names one entitlements file, in the build folder, for the app and everything inside it', () => {
    const app = config.mac?.entitlements
    const inherit = config.mac?.entitlementsInherit
    expect(app).toBe('build/entitlements.mac.plist')
    expect(inherit).toBe(app)
    for (const file of [app, inherit]) expect(existsSync(resolve(ROOT, String(file))), String(file)).toBe(true)
    expect(macKeys.entitlementsInherit.description).toContain('This option only applies when signing with `entitlements` provided.')
  })

  it('grants each of the four entitlements it needs, each true, and nothing else', () => {
    /*
     * Measured on Electron 44.12.1 (tests/integration/macSignatureCheck.int.test.ts):
     * without disable-library-validation an ad-hoc, hardened app cannot start;
     * the two JIT keys are V8's; audio-input is the microphone for voice-over.
     */
    const plist = readFileSync(resolve(ROOT, String(config.mac?.entitlements)), 'utf8')
    for (const key of ENTITLEMENTS) expect(plist, key).toMatch(new RegExp(`<key>${key.replace(/\./g, '\\.')}</key>\\s*<true/>`))
    const keys = [...plist.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1])
    expect(keys.filter((k) => !ENTITLEMENTS.includes(k)), 'entitlements nobody asked for').toEqual([])
    expect(plist).not.toContain('<false/>')
  })

  it('still publishes nothing and keeps the DMG itself unsigned', () => {
    expect(config.publish).toBeNull()
    expect((config as { dmg?: { sign?: unknown } }).dmg?.sign).toBeUndefined()
  })
})

describe('privacy strings macOS demands before a device opens', () => {
  it('says why it wants the microphone, or recording a voice-over crashes the app', () => {
    /*
     * macOS terminates — does not merely deny — an app that opens a privacy-
     * protected device without a usage description in its Info.plist. It cannot
     * be caught in development, where the process is Electron's own and carries
     * Electron's plist; the first sign would be a user pressing record on an
     * installed app and watching it vanish.
     */
    const reason = config.mac?.extendInfo?.NSMicrophoneUsageDescription
    expect(typeof reason).toBe('string')
    // A reason a person can read in the system prompt, not a placeholder.
    expect(String(reason).length).toBeGreaterThan(20)
    expect(String(reason).toLowerCase()).toContain('voice')
    // It names the app as the prompt's own title does: the product's name.
    expect(String(reason).startsWith(`${config.productName} `)).toBe(true)
  })
})
