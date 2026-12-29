import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'
// @ts-expect-error -- js-yaml ships no types; packaging.test.ts reads the config the same way
import { load } from 'js-yaml'
import { DOWNLOAD_PAGE, UPDATE_FILE_ADDRESS, readUpdateFile } from '@shared/update'

/*
 * scripts/publish-downloads.mjs: the owner runs it by hand after a tag's CI
 * run, to put the two installers on downloads.3dit.meme and then, LAST, the
 * update file every tester's app reads. Here it runs on made-up files in a
 * temp folder. wrangler is never reached: `npx` on the PATH is a stand-in
 * that only writes down what it was asked (and on Windows the real puts
 * refuse before any npx), so not even a mistake here can upload anything.
 */

const run = promisify(execFile)
const ROOT = join(__dirname, '..')
const SCRIPT = join(ROOT, 'scripts', 'publish-downloads.mjs')
const TEXT = readFileSync(SCRIPT, 'utf8')
const PKG = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }
const BUILDER = load(readFileSync(join(ROOT, 'electron-builder.yml'), 'utf8')) as {
  productName: string
  win: { artifactName: string }
  mac: { artifactName: string }
}
const VERSION = PKG.version
const nameFor = (pattern: string, version: string, arch: string, ext: string): string =>
  pattern.replace('${productName}', BUILDER.productName).replace('${version}', version).replace('${arch}', arch).replace('${ext}', ext)
const DMG = nameFor(BUILDER.mac.artifactName, VERSION, 'arm64', 'dmg')
const EXE = nameFor(BUILDER.win.artifactName, VERSION, 'x64', 'exe')
const POSIX = process.platform !== 'win32'

const made: string[] = []
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A temp folder holding the named files (each a few bytes unless given). */
function folderWith(files: Record<string, string | number>): string {
  const dir = mkdtempSync(join(tmpdir(), 'forge-publish-'))
  made.push(dir)
  for (const [name, body] of Object.entries(files)) {
    if (typeof body === 'number') {
      writeFileSync(join(dir, name), '')
      truncateSync(join(dir, name), body)
    } else writeFileSync(join(dir, name), body)
  }
  return dir
}

/** A stand-in `npx` that writes each call's arguments, and the file it was handed, to a log; FAKE_FAIL_ON fails a call. */
function standInNpx(): { bin: string; log: string } {
  const bin = mkdtempSync(join(tmpdir(), 'forge-fake-npx-'))
  made.push(bin)
  const log = join(bin, 'calls.log')
  const npx = join(bin, 'npx')
  writeFileSync(
    npx,
    [
      '#!/bin/sh',
      'printf "%s\\n" "$*" >> "$FAKE_LOG"',
      'prev=""',
      'for a in "$@"; do if [ "$prev" = "--file" ]; then printf "file: " >> "$FAKE_LOG"; cat "$a" >> "$FAKE_LOG"; printf "\\n" >> "$FAKE_LOG"; fi; prev="$a"; done',
      'case "$*" in *"$FAKE_FAIL_ON"*) [ -n "$FAKE_FAIL_ON" ] && exit 1;; esac',
      'exit 0',
      ''
    ].join('\n')
  )
  chmodSync(npx, 0o755)
  return { bin, log }
}

/**
 * The script, run with the stand-in npx first on the PATH, and on the Mac and
 * Linux NOTHING else of the person's PATH (only /usr/bin and /bin, for sh and
 * cat): a mutation that let a dry run through reaches the stand-in, never
 * wrangler. On Windows the real puts refuse before any npx.
 */
async function publish(
  dir: string | null,
  flags: string[],
  env: Record<string, string> = {}
): Promise<{ code: number; out: string; err: string; calls: string[]; log: string }> {
  const npx = standInNpx()
  const PATH = POSIX ? `${npx.bin}${delimiter}/usr/bin${delimiter}/bin` : `${npx.bin}${delimiter}${process.env.PATH}`
  const argv = dir === null ? [SCRIPT, ...flags] : [SCRIPT, dir, ...flags]
  const logged = (): { calls: string[]; log: string } => {
    const log = existsSync(npx.log) ? readFileSync(npx.log, 'utf8') : ''
    return { log, calls: log.split('\n').filter((l) => l.startsWith('wrangler ')) }
  }
  try {
    const r = await run(process.execPath, argv, { cwd: ROOT, env: { ...process.env, PATH, FAKE_LOG: npx.log, ...env } })
    return { code: 0, out: r.stdout, err: r.stderr, ...logged() }
  } catch (e) {
    const x = e as { code: number; stdout: string; stderr: string }
    return { code: x.code, out: x.stdout, err: x.stderr, ...logged() }
  }
}

const sha = (body: string): string => createHash('sha256').update(body).digest('hex')

describe('scripts/publish-downloads.mjs --dry-run', () => {
  it('names the installers as electron-builder.yml does for package.json’s version', () => {
    expect(DMG).toBe(`3dit-${VERSION}-mac-arm64.dmg`)
    expect(EXE).toBe(`3dit-${VERSION}-windows-x64.exe`)
  })

  it('takes the right two files: prints each size and sha256, then the commands, the update file last, and runs none', async () => {
    const dir = folderWith({ [DMG]: 'MAC-INSTALLER', [EXE]: 'WINDOWS-INSTALLER!', 'notes.txt': 'left alone' })
    const r = await publish(dir, ['--dry-run'])
    expect(r.code, r.err).toBe(0)
    expect(r.out).toContain(`${DMG}  13 bytes  sha256 ${sha('MAC-INSTALLER')}`)
    expect(r.out).toContain(`${EXE}  18 bytes  sha256 ${sha('WINDOWS-INSTALLER!')}`)
    expect(r.out).toContain(`https://downloads.3dit.meme/releases/${VERSION}/${DMG}`)

    const commands = r.out.split('\n').filter((line) => line.startsWith('  npx '))
    expect(commands).toHaveLength(3)
    expect(commands[0]).toMatch(new RegExp(`^  npx wrangler r2 object put 3dit-downloads/releases/${VERSION.replace(/\./g, '\\.')}/${DMG.replace(/\./g, '\\.')} --file .+ --remote$`))
    expect(commands[1]).toMatch(new RegExp(`^  npx wrangler r2 object put 3dit-downloads/releases/${VERSION.replace(/\./g, '\\.')}/${EXE.replace(/\./g, '\\.')} --file .+ --remote$`))
    // The update file LAST, with a short cache lifetime.
    expect(commands[2]).toMatch(/^ {2}npx wrangler r2 object put 3dit-downloads\/latest\.json --file .+ --remote --content-type application\/json --cache-control "public, max-age=60"$/)
    expect(basename(commands[0].split(' --file ')[1].split(' --remote')[0])).toBe(DMG)

    // The update file it would write, read by the app's own reader.
    const latest = /the update file, (\S+): (\{.*\})$/m.exec(r.out)!
    expect(latest[1]).toBe(UPDATE_FILE_ADDRESS)
    expect(JSON.parse(latest[2])).toEqual({ version: VERSION, page: DOWNLOAD_PAGE })
    expect(readUpdateFile(JSON.parse(latest[2]))).toEqual({ version: VERSION, page: DOWNLOAD_PAGE })

    // Nothing ran.
    expect(r.log).toBe('')
  })

  const refusals: [string, Record<string, string | number>, RegExp][] = [
    ['a wrong version', { [nameFor(BUILDER.mac.artifactName, '0.0.9', 'arm64', 'dmg')]: 'x', [EXE]: 'x' }, /is not 3dit-.*-mac-arm64\.dmg, the name electron-builder\.yml makes for version/],
    ['a second .dmg', { [DMG]: 'x', 'other.dmg': 'x', [EXE]: 'x' }, /more than one \.dmg/],
    ['a missing .exe', { [DMG]: 'x' }, /There is no \.exe/],
    ['a missing .dmg', { [EXE]: 'x' }, /There is no \.dmg/],
    ['the arch swapped', { [nameFor(BUILDER.mac.artifactName, VERSION, 'x64', 'dmg')]: 'x', [EXE]: 'x' }, /is not 3dit-/],
    ['an empty installer', { [DMG]: '', [EXE]: 'x' }, /is empty/],
    ['an installer over what wrangler puts at once', { [DMG]: 'x', [EXE]: 314_572_801 }, /more than wrangler puts at once \(314572800 bytes\)/]
  ]
  for (const [label, files, sentence] of refusals) {
    it(`refuses ${label}, and prints no command`, async () => {
      const r = await publish(folderWith(files), ['--dry-run'])
      expect(r.code).toBe(1)
      expect(r.err).toMatch(sentence)
      expect(r.out).not.toContain('wrangler')
      expect(r.log).toBe('')
    })
  }

  // Once more if it took too long: 300 MB of a file is slow to come by on CI's Windows disk on some days.
  it('takes an installer of exactly the size wrangler puts at once', { retry: 1 }, async () => {
    const r = await publish(folderWith({ [DMG]: 'x', [EXE]: 314_572_800 }), ['--dry-run'])
    expect(r.code, r.err).toBe(0)
  })

  it('refuses no folder, or two', async () => {
    expect((await publish(join(tmpdir(), 'forge-publish-no-such-folder'), ['--dry-run'])).err).toMatch(/There is no folder/)
    const none = await publish(null, ['--dry-run'])
    expect(none.code).toBe(1)
    expect(none.err).toMatch(/Give one folder/)
    const two = await publish(folderWith({ [DMG]: 'x', [EXE]: 'x' }), [folderWith({}), '--dry-run'])
    expect(two.code).toBe(1)
    expect(two.err).toMatch(/Give one folder/)
    expect(none.log + two.log).toBe('')
  })
})

describe('scripts/publish-downloads.mjs for real, against a stand-in npx', () => {
  it.runIf(POSIX)('puts both installers, then the update file last, holding the version and the page', async () => {
    const r = await publish(folderWith({ [DMG]: 'MAC', [EXE]: 'WIN' }), [])
    expect(r.code, r.err).toBe(0)
    const calls = r.calls
    expect(calls.map((c) => c.split(' ').slice(0, 5).join(' '))).toEqual([
      `wrangler r2 object put 3dit-downloads/releases/${VERSION}/${DMG}`,
      `wrangler r2 object put 3dit-downloads/releases/${VERSION}/${EXE}`,
      'wrangler r2 object put 3dit-downloads/latest.json'
    ])
    for (const c of calls) expect(c).toContain(' --remote')
    const files = r.log.split('\n').filter((l) => l.startsWith('file: ')).map((l) => l.slice(6))
    expect(files).toEqual(['MAC', 'WIN', JSON.stringify({ version: VERSION, page: DOWNLOAD_PAGE })])
    // The temporary latest.json is gone.
    const latestPath = calls[2].split(' --file ')[1].split(' --remote')[0]
    expect(existsSync(latestPath)).toBe(false)
  })

  it.runIf(POSIX)('stops at a failed put: the update file is never put', async () => {
    const r = await publish(folderWith({ [DMG]: 'MAC', [EXE]: 'WIN' }), [], { FAKE_FAIL_ON: EXE })
    expect(r.code).toBe(1)
    expect(r.err).toContain('the update file still names the old version')
    const calls = r.calls
    expect(calls).toHaveLength(2)
    expect(calls.some((c) => c.includes('latest.json'))).toBe(false)
  })

  it.runIf(!POSIX)('refuses the real puts on Windows, before any npx', async () => {
    const r = await publish(folderWith({ [DMG]: 'MAC', [EXE]: 'WIN' }), [])
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/Run this on the Mac/)
    expect(r.log).toBe('')
  })
})

describe('what the script holds', () => {
  it('takes the update file’s address and the download page from the app’s own constants, and holds no copy', () => {
    expect(TEXT).toContain("const { UPDATE_FILE_ADDRESS, DOWNLOAD_PAGE, readUpdateFile } = await import(")
    expect(TEXT).toContain("join(root, 'src', 'shared', 'update.ts')")
    // No address of its own written out: every https:// in it is in a comment or built from the constants.
    const code = TEXT.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
    expect(code.match(/https:\/\/[^`$]/g) ?? []).toEqual([])
    expect(code).toContain('https://${host}/releases/${version}/${file.name}')
  })

  it('names the bucket served at the update file’s host', () => {
    expect(TEXT).toContain("const BUCKET = '3dit-downloads'")
    expect(new URL(UPDATE_FILE_ADDRESS).host).toBe('downloads.3dit.meme')
    expect(new URL(UPDATE_FILE_ADDRESS).pathname).toBe('/latest.json')
  })

  it('holds no key, reads no environment, and runs wrangler with an argument array, never a shell', () => {
    expect(TEXT).not.toMatch(/process\.env|TOKEN|SECRET|API_KEY|ACCOUNT_ID/)
    expect(TEXT).toContain("execFileSync('npx', real, { stdio: 'inherit' })")
    expect(TEXT).not.toMatch(/shell:\s*true|\bexecSync\b|\bexec\(|spawnSync?\(/)
  })
})
