import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { APP_FONT_FILES, fontFamilyFromFilename } from '@shared/assets/catalog'
import { PACK_FONTS } from '@shared/assets/packFonts'
import { APP_PACKAGES, CREDITS, HELPER_PACKAGES, HELPER_UNREAD } from '@shared/credits'

/*
 * Settings > About 3dit, "Licences": whole, and true.
 *
 * Whole: every package an installer carries, every package the AI helper
 * installs, every font, and every model the helper fetches has its line. A new
 * one fails here until it has. True: a licence is compared with the one the
 * package itself gives, wherever the package is on this machine; what is only
 * on the other platform is compared with package-lock.json, which is written
 * from it.
 */

const root = resolve(__dirname, '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')
const lineOf = (group: string, lead: string): string => {
  const line = CREDITS.find((g) => g.title === group)?.lines.find((l) => l.lead === lead)
  expect(line, `${group}: ${lead}`).toBeDefined()
  return line!.rest
}
const named = (group: string, lead: string): string[] => lineOf(group, lead).split(', ')

describe('the app\'s code', () => {
  interface Entry { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; os?: string[]; cpu?: string[]; license?: string }
  const lock = (JSON.parse(read('package-lock.json')) as { packages: Record<string, Entry> }).packages
  /** FFmpeg's own line answers for these four: the wrappers' word on a licence and the builds' do not agree. */
  const FFMPEG = /^@(ffmpeg|ffprobe)-installer\//
  /** What the two installers carry: Windows on x64 and the Mac on arm64 (electron-builder.yml). */
  const shipped = (e: Entry): boolean => {
    const on = (os: string, cpu: string): boolean => (!e.os || e.os.includes(os)) && (!e.cpu || e.cpu.includes(cpu))
    return on('darwin', 'arm64') || on('win32', 'x64')
  }

  /** The page's own imports, which the build puts into it whatever package.json calls them. */
  const drawnWith = (): string[] => {
    const out = new Set<string>()
    const walk = (dir: string): void => {
      for (const e of readdirSync(join(root, dir), { withFileTypes: true })) {
        const path = `${dir}/${e.name}`
        if (e.isDirectory()) {
          if (e.name !== 'harness') walk(path)
        } else if (/\.tsx?$/.test(e.name)) {
          const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest)
          for (const s of file.statements) {
            if (!ts.isImportDeclaration(s) || s.importClause?.isTypeOnly) continue
            const from = (s.moduleSpecifier as ts.StringLiteral).text
            if (!/^(\.|@shared|@\/|node:|electron$)/.test(from)) out.add(from.split('/').slice(0, from.startsWith('@') ? 2 : 1).join('/'))
          }
        }
      }
    }
    walk('src/renderer/src')
    return [...out]
  }

  /** Every package in an installer, by name, with its licence as the lock has it. */
  const carried = (): Map<string, string> => {
    const out = new Map<string, string>()
    const take = (name: string, from: string): void => {
      // Where Node would find it: beside the one that asks, then up to the root.
      let at = `${from}/node_modules/${name}`.replace(/^\//, '')
      while (!lock[at]) {
        const up = at.lastIndexOf('/node_modules/', at.length - name.length - '/node_modules/'.length - 1)
        const next = up < 0 ? `node_modules/${name}` : `${at.slice(0, up)}/node_modules/${name}`
        if (next === at) return
        at = next
      }
      const entry = lock[at]
      if (!shipped(entry) || out.has(name)) return
      out.set(name, entry.license ?? '')
      for (const more of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) take(more, at)
    }
    for (const name of [...Object.keys(lock[''].dependencies ?? {}), 'electron', 'tailwindcss', ...drawnWith()]) {
      // electron's own dependencies fetch its binary at install and are in no installer.
      if (name === 'electron') out.set(name, lock['node_modules/electron'].license ?? '')
      else take(name, '')
    }
    return out
  }

  /** sharp's binaries come as a package per platform: one name for the credits, as sharp itself says it. */
  const oneName = (name: string): string => name.replace(/^@img\/sharp-libvips-.*$/, 'sharp-libvips').replace(/^@img\/sharp-(darwin|win32)-.*$/, 'sharp')

  it('names every package an installer carries, and none it does not', () => {
    const names = [...new Set([...carried().keys()].filter((n) => !FFMPEG.test(n)).map(oneName))].sort()
    expect(names).toEqual(Object.values(APP_PACKAGES).flat().sort())
    expect([...carried().keys()].filter((n) => FFMPEG.test(n)).length).toBeGreaterThan(0)
  })

  it('under the licence each gives itself', () => {
    const licence = new Map(Object.entries(APP_PACKAGES).flatMap(([l, names]) => names.map((n) => [n, l])))
    for (const [name, inLock] of carried()) {
      if (FFMPEG.test(name)) continue
      // The Windows build of sharp holds libvips too, and says so: libvips has its own line.
      const want = name === '@img/sharp-win32-x64' ? 'Apache-2.0 AND LGPL-3.0-or-later' : licence.get(oneName(name))
      expect(inLock, name).toBe(want)
      const own = join(root, 'node_modules', name, 'package.json')
      if (existsSync(own)) expect((JSON.parse(readFileSync(own, 'utf8')) as { license: string }).license, name).toBe(want)
    }
  })

  it('and the page draws them all, a licence a line', () => {
    for (const [licence, names] of Object.entries(APP_PACKAGES)) expect(named("The app's code", licence)).toEqual([...names])
    for (const [licence, names] of Object.entries(HELPER_PACKAGES)) expect(named("The AI helper's code", licence)).toEqual([...names])
    expect(named("The AI helper's code", 'On Windows also')).toEqual([...HELPER_UNREAD])
  })
})

describe('the AI helper\'s code', () => {
  const plain = (name: string): string => name.toLowerCase().replace(/[_.]/g, '-')
  const inLock = (platform: string): string[] => [...read(`sidecar/pack/lock-${platform}.txt`).matchAll(/^([\w.-]+)==/gm)].map((m) => plain(m[1]))

  it('names every package both packs install, and Python', () => {
    const packs = [...new Set([...inLock('darwin-arm64'), ...inLock('win32-x64')])]
    expect([...packs, 'python'].sort()).toEqual([...Object.values(HELPER_PACKAGES).flat(), ...HELPER_UNREAD].map(plain).sort())
    // "On Windows also": in that pack and not in the other.
    for (const name of HELPER_UNREAD) expect([inLock('win32-x64').includes(name), inLock('darwin-arm64').includes(name)], name).toEqual([true, false])
  })

  /**
   * The helper's own environment, where there is one (this Mac's; CI's bare
   * interpreter has no packages). Old packages give their licence in words,
   * so those are read as the words they use.
   */
  const site = ((): string | null => {
    const python = process.env.FORGE_PYTHON ?? join(root, 'sidecar', '.venv', 'bin', 'python')
    const lib = join(python, '..', '..', 'lib')
    if (!existsSync(lib)) return null
    const version = readdirSync(lib).find((d) => /^python3\.\d+$/.test(d) && existsSync(join(lib, d, 'site-packages', 'faster_whisper')))
    return version ? join(lib, version, 'site-packages') : null
  })()
  const WORDS: Record<string, RegExp> = {
    MIT: /\bMIT\b|mit license/i,
    ISC: /\bISC\b/i,
    'BSD-2-Clause': /BSD-2-Clause|BSD License|Simplified BSD|new BSD|BSD 2/i,
    'BSD-3-Clause': /BSD-3-Clause|BSD License|new BSD|3-Clause BSD/i,
    'Apache-2.0': /Apache/i,
    'MPL-2.0': /MPL|Mozilla/i,
    'PSF-2.0': /PSF/i,
    'LGPL-2.1-or-later': /LGPL|Lesser General Public/i
  }

  it.skipIf(site === null)('under the licence each gives itself, where the helper is installed', () => {
    const folders = readdirSync(site!).filter((d) => d.endsWith('.dist-info'))
    let read = 0
    for (const [licence, names] of Object.entries(HELPER_PACKAGES)) {
      for (const name of names) {
        const folder = folders.find((d) => plain(d.replace(/-[^-]+\.dist-info$/, '')) === plain(name))
        if (!folder) continue
        const meta = readFileSync(join(site!, folder, 'METADATA'), 'utf8').split('\n\n')[0]
        const said = [...meta.matchAll(/^(?:License|License-Expression|Classifier: License ::)[: ]+(.*)$/gm)].map((m) => m[1]).join('\n')
        if (said.trim() === '') continue
        read++
        if (/^License-Expression: /m.test(meta)) expect(said.split('\n'), name).toContain(licence)
        else for (const part of licence.split(/ (?:AND|OR) /)) if (WORDS[part]) expect(said, `${name}: ${licence}`).toMatch(WORDS[part])
      }
    }
    expect(read).toBeGreaterThan(35)
  })
})

describe('the fonts', () => {
  it('every face the Library brings and every face in the app, each under its own licence, a family once', () => {
    const lines = { 'OFL-1.1': named('Fonts', 'SIL Open Font License 1.1'), 'Apache-2.0': named('Fonts', 'Apache License 2.0') }
    for (const { file, licence } of PACK_FONTS) expect(lines[licence], file).toContain(fontFamilyFromFilename(file))
    const all = [...lines['OFL-1.1'], ...lines['Apache-2.0']]
    for (const file of APP_FONT_FILES) expect(all, file).toContain(fontFamilyFromFilename(file))
    expect(new Set(all).size).toBe(all.length)
    expect(all.length).toBe(new Set(PACK_FONTS.map((f) => fontFamilyFromFilename(f.file))).size)
  })
})

describe('what is at work in it, and what the Library holds', () => {
  const at = (file: string): string => read(`sidecar/forge_sidecar/capabilities/${file}`)

  it('every model the helper fetches has its line, by the name its file has', () => {
    const models: [file: string, inCode: RegExp, lead: string][] = [
      ['asr.py', /Systran\/faster-whisper-/, 'Whisper, by OpenAI'],
      ['separate.py', /UVR-MDX-NET-Inst_HQ_4\.onnx/, 'UVR-MDX-NET Inst HQ 4'],
      ['faces.py', /mediapipe-models\/face_detector\//, 'BlazeFace, from Google MediaPipe'],
      ['people.py', /mediapipe-models\/image_segmenter\/"\s+"selfie_segmenter\//, 'Selfie Segmenter, from Google MediaPipe'],
      ['depth.py', /MATTE_REPO = "onnx-community\/BiRefNet_lite"/, 'BiRefNet lite'],
      ['depth.py', /^REPO = "onnx-community\/depth-anything-v2-small"/m, 'Depth Anything V2 Small']
    ]
    for (const [file, inCode, lead] of models) {
      expect(at(file), lead).toMatch(inCode)
      lineOf('At work in it', lead)
    }
    // No other: a model is an address, or a repository by its name.
    const code = readdirSync(join(root, 'sidecar/forge_sidecar/capabilities')).filter((f) => f.endsWith('.py')).map(at).join('\n')
    const from = [...code.matchAll(/^(?:\w+_)?(?:REPO|MODEL_URL) = /gm)]
    expect(from).toHaveLength(5)
  })

  /** What each does was said beside it until 2027-01-01, when the owner took the making out of About. */
  it('at work in it are names alone, but for the credits two of them are due', () => {
    const more = CREDITS.find((g) => g.title === 'At work in it')!.lines.filter((l) => l.rest !== '').map((l) => [l.lead, l.rest])
    expect(more).toEqual([
      ['Whisper, by OpenAI', 'in the form SYSTRAN made of it'],
      ['UVR-MDX-NET Inst HQ 4', 'from Ultimate Vocal Remover by Anjok07, aufr33 and its contributors']
    ])
  })

  it('OpenMoji in the words it asks for, the titles\' maker, and every program that comes with the app or is fetched', () => {
    expect(lineOf('In the Library', 'Emoji')).toBe('All emojis designed by OpenMoji. License: CC BY-SA 4.0')
    expect(lineOf('In the Library', 'Title cards')).toBe('from OpenShot')
    expect(lineOf('In the Library', "The props' sounds")).toBe('real recordings by Joseph Sardin, from BigSoundBank. CC0 1.0 (public domain)')
    for (const lead of ['FFmpeg', 'Electron, React, three.js', 'yt-dlp']) lineOf('At work in it', lead)
  })

  it('has no link, and no address of anyone\'s on GitHub', () => {
    expect(JSON.stringify(CREDITS)).not.toMatch(/https?:|github|\.com\b/i)
  })
})
