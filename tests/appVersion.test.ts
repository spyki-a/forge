import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RELEASE_PAGE_PREFIX, isNewer, noticeFor, parseVersion, tagVersion } from '@shared/update'

/*
 * The app's own version (package.json, read by app.getVersion()) as the
 * update notice reads it (docs/BETA.md R7, decided 2026-12-01: 0.1.0-beta.1).
 * Behaviour, not a snapshot of the string: the version must parse, must be
 * what a release tag 'v' + version names (R9 publishes that tag), and must be
 * OLDER than the next beta, or the notice can never show. At 1.0.0, the
 * version before R7, every beta was older than the app and no notice could
 * ever appear.
 */

const ROOT = join(__dirname, '..')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }
const lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')) as { version: string; packages: Record<string, { version?: string }> }

describe('the app’s version', () => {
  it('is one the update notice can read, and the tag a release must carry names it', () => {
    expect(parseVersion(pkg.version)).not.toBeNull()
    expect(tagVersion(`v${pkg.version}`)).toBe(pkg.version)
  })

  it('is a beta: the next beta and the release are newer, so their notice can show; the same version is not', () => {
    /*
     * Built from the version itself, never written out: bumping package.json to the next beta is the next
     * release's right change, and a literal '0.1.0-beta.2' here would have failed on exactly that bump.
     */
    const parsed = parseVersion(pkg.version)!
    expect(parsed.pre.length).toBeGreaterThan(0)
    const parts = pkg.version.split('-')[1].split('.')
    const last = parts.length - 1
    expect(parts[last], 'the pre-release ends in a number (beta.N)').toMatch(/^\d+$/)
    const nextBeta = `${pkg.version.split('-')[0]}-${[...parts.slice(0, last), String(Number(parts[last]) + 1)].join('.')}`
    const release = pkg.version.split('-')[0]
    for (const next of [nextBeta, release]) {
      expect(isNewer(next, pkg.version), next).toBe(true)
      const page = `${RELEASE_PAGE_PREFIX}tag/v${next}`
      expect(noticeFor({ version: next, page }, pkg.version, ''), next).not.toBeNull()
    }
    expect(isNewer(pkg.version, pkg.version)).toBe(false)
    // The app's own version is not a notice, through the notice's own rule and not only the compare.
    expect(noticeFor({ version: pkg.version, page: `${RELEASE_PAGE_PREFIX}tag/v${pkg.version}` }, pkg.version, '')).toBeNull()
  })

  it('is the lock file’s too (edited by hand: npm install drops Electron’s binary)', () => {
    expect(lock.version).toBe(pkg.version)
    expect(lock.packages[''].version).toBe(pkg.version)
  })
})
