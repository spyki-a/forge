import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

/*
 * scripts/check-mac-signature.sh is what CI's package job runs on the built
 * Mac app (docs/BETA.md R8). The app itself can never be packed on the
 * development Mac (CLAUDE.md), so this runs the script on what it can make
 * here: APFS clones of Electron's own app (node_modules/electron/dist), each
 * signed as electron-builder.yml signs the real one (ad-hoc, `-s -`, with the
 * hardened runtime and build/entitlements.mac.plist), or signed wrongly on
 * purpose. Each wrong one must fail with the check that names it, and the
 * right one must pass: so the script, and the entitlements file, are proved
 * on the same Electron the app ships, measured on macOS (2026-12-08):
 *
 *   right                          passes, the binary says 44.12.1
 *   no hardened runtime            starts fine, so only the flag check catches it
 *   audio-input left out           starts fine, so only the entitlement check catches it
 *   disable-library-validation     dyld refuses Electron Framework ("different Team
 *     present but <false/>           IDs", exit 134): only the start check catches it
 *   Electron's own linker-signed   fails verification (no sealed resources)
 *     app, unsigned by us
 *
 * macOS only: codesign is Apple's. On the macos-15 CI runner too.
 */

const ROOT = resolve(__dirname, '..', '..')
const SCRIPT = join(ROOT, 'scripts', 'check-mac-signature.sh')
const PLIST = join(ROOT, 'build', 'entitlements.mac.plist')
const ELECTRON_APP = join(ROOT, 'node_modules', 'electron', 'dist', 'Electron.app')
const electronVersion = (JSON.parse(readFileSync(join(ROOT, 'node_modules', 'electron', 'package.json'), 'utf8')) as { version: string }).version

const isMac = process.platform === 'darwin'
const dir = isMac ? mkdtempSync(join(tmpdir(), 'forge-macsig-')) : ''
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

/** A copy of Electron's app: an APFS clone where the disk allows, a full copy where it does not. */
function cloneElectron(name: string): string {
  const out = join(dir, `${name}.app`)
  const clone = spawnSync('cp', ['-cR', ELECTRON_APP, out])
  if (clone.status !== 0) execFileSync('cp', ['-R', ELECTRON_APP, out])
  return out
}

function sign(app: string, opts: { runtime: boolean; entitlements: string }): void {
  const args = ['--force', '--deep', '-s', '-', '--entitlements', opts.entitlements]
  if (opts.runtime) args.push('--options', 'runtime')
  execFileSync('codesign', [...args, app], { stdio: 'pipe' })
}

function check(app: string): { status: number | null; out: string } {
  const r = spawnSync('bash', [SCRIPT, app, electronVersion], { encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}${r.stderr}` }
}

/** build/entitlements.mac.plist with one change, written beside the clones. */
function plistWith(name: string, from: string, to: string): string {
  const src = readFileSync(PLIST, 'utf8')
  expect(src.split(from), `the anchor ${from} once`).toHaveLength(2)
  const file = join(dir, name)
  writeFileSync(file, src.replace(from, to))
  return file
}

const DLV = '<key>com.apple.security.cs.disable-library-validation</key>\n    <true/>'
const AUDIO = '<key>com.apple.security.device.audio-input</key>\n    <true/>'

describe.skipIf(!isMac)('scripts/check-mac-signature.sh, on signed copies of Electron’s own app', () => {
  it('names the same four entitlements build/entitlements.mac.plist holds, each set to true', () => {
    const script = readFileSync(SCRIPT, 'utf8')
    const listed = /REQUIRED_ENTITLEMENTS=\(\n([\s\S]*?)\n\)/.exec(script)
    expect(listed).not.toBeNull()
    const keys = listed![1].split('\n').map((l) => l.trim()).filter(Boolean)
    expect(keys).toHaveLength(4)
    const plist = readFileSync(PLIST, 'utf8')
    for (const key of keys) expect(plist, key).toContain(`<key>${key}</key>\n    <true/>`)
    expect([...plist.matchAll(/<key>/g)]).toHaveLength(4)
  })

  it('passes the app signed as electron-builder.yml signs it, and the binary starts and says its version', () => {
    const app = cloneElectron('right')
    sign(app, { runtime: true, entitlements: PLIST })
    const r = check(app)
    expect(r.out).not.toContain('::error::')
    expect(r.status, r.out).toBe(0)
    expect(r.out).toContain(`started in node mode: exit 0, said: ${electronVersion}`)
    expect(r.out).toContain('entitlements: all 4 present')
  })

  it('fails an app signed without the hardened runtime (which starts, so only the flag check sees it)', () => {
    const app = cloneElectron('no-runtime')
    sign(app, { runtime: false, entitlements: PLIST })
    const r = check(app)
    expect(r.status).toBe(1)
    expect(r.out).toContain('::error::The Mac app is signed without the hardened runtime')
  })

  it('fails an app signed without the microphone’s entitlement (which starts, so only the entitlement check sees it)', () => {
    const app = cloneElectron('no-audio')
    sign(app, { runtime: true, entitlements: plistWith('no-audio.plist', AUDIO, '') })
    const r = check(app)
    expect(r.status).toBe(1)
    expect(r.out).toContain('::error::The Mac app is signed without the entitlement com.apple.security.device.audio-input')
  })

  it('fails an app whose library validation is on, because dyld then refuses Electron Framework and it cannot start', () => {
    // The key is there (so the entitlement check passes) but false: the start is the only check left.
    const app = cloneElectron('dlv-false')
    sign(app, { runtime: true, entitlements: plistWith('dlv-false.plist', DLV, DLV.replace('<true/>', '<false/>')) })
    const r = check(app)
    expect(r.status).toBe(1)
    expect(r.out).toContain('entitlements: all 4 present')
    expect(r.out).toContain('::error::The signed Mac app did not start')
    expect(r.out).toContain('different Team IDs')
  })

  it('fails Electron’s own app as it comes, which nobody re-signed', () => {
    const r = check(cloneElectron('as-shipped'))
    expect(r.status).toBe(1)
    expect(r.out).toContain("::error::The Mac app's signature does not verify")
  })

  it('fails a signature that is not ad hoc (a certificate’s, which this Mac cannot make: codesign’s answer is rewritten)', () => {
    // A stand-in codesign first on PATH: the real one, with its "Signature=adhoc" line replaced by
    // what a certificate's signature prints instead. Everything else about the app is right.
    const bin = join(dir, 'fake-bin')
    execFileSync('mkdir', ['-p', bin])
    const fake = join(bin, 'codesign')
    writeFileSync(fake, '#!/bin/bash\n/usr/bin/codesign "$@" 2>&1 | sed "s/^Signature=adhoc$/Authority=Developer ID Application: Someone (ABCDE12345)/"\nexit ${PIPESTATUS[0]}\n', { mode: 0o755 })
    const app = cloneElectron('certificate')
    sign(app, { runtime: true, entitlements: PLIST })
    const r = spawnSync('bash', [SCRIPT, app, electronVersion], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } })
    expect(`${r.stdout}`).toContain('Authority=Developer ID Application: Someone')
    expect(r.status).toBe(1)
    expect(`${r.stdout}`).toContain("::error::The Mac app is not ad-hoc signed (no 'Signature=adhoc')")
  })

  it('fails when the binary answers with another Electron than the one expected', () => {
    const app = cloneElectron('version')
    sign(app, { runtime: true, entitlements: PLIST })
    const r = spawnSync('bash', [SCRIPT, app, '0.0.1'], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(`${r.stdout}`).toContain(`::error::The signed Mac app started but said '${electronVersion}', not Electron 0.0.1.`)
  })
})
