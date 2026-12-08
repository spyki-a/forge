import { describe, expect, it } from 'vitest'
import {
  RELEASES_ADDRESS,
  RELEASE_PAGE_PREFIX,
  UPDATE_LAUNCH_DELAY_MS,
  UPDATE_TIMEOUT_MS,
  UPDATE_USER_AGENT,
  isNewer,
  newestRelease,
  noticeFor,
  parseVersion,
  readUpdateFound,
  safeReleasePage,
  tagVersion,
  updateLine
} from '@shared/update'

/*
 * The update notice's pure half (src/shared/update.ts): which version is
 * newer, which release in GitHub's answer is the newest, and which address
 * the Download button may open. Main's request is tests/updateMain.test.ts.
 */

const page = (tag: string): string => `${RELEASE_PAGE_PREFIX}tag/${tag}`
const release = (tag: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  draft: false,
  prerelease: typeof tag === 'string' && tag.includes('-'),
  tag_name: tag,
  html_url: typeof tag === 'string' ? page(tag) : null,
  ...extra
})

describe('the fixed parts', () => {
  it('asks the project’s public list, with a generic name and the limits the design gives', () => {
    expect(RELEASES_ADDRESS).toBe('https://api.github.com/repos/spyki-a/forge/releases?per_page=20')
    expect(RELEASE_PAGE_PREFIX).toBe('https://github.com/spyki-a/forge/releases/')
    expect(UPDATE_USER_AGENT).toBe('3dit')
    expect(UPDATE_TIMEOUT_MS).toBe(10_000)
    expect(UPDATE_LAUNCH_DELAY_MS).toBe(15_000)
  })

  it('says the line with the name it is given', () => {
    expect(updateLine('3dit', '0.1.0-beta.2')).toBe('3dit 0.1.0-beta.2 is out.')
  })
})

describe('"newer"', () => {
  it.each([
    ['0.1.0-beta.2', '0.1.0-beta.1'],
    ['0.1.0-beta.10', '0.1.0-beta.9'],
    ['0.1.0', '0.1.0-beta.99'],
    ['0.1.0', '0.1.0-beta.1'],
    ['0.2.0', '0.1.9'],
    ['1.0.0', '0.99.99'],
    ['0.1.1', '0.1.0'],
    ['0.1.0-beta.1', '0.0.9'],
    ['0.1.0-rc.1', '0.1.0-beta.9'],
    ['0.1.0-beta.2.1', '0.1.0-beta.2'],
    ['0.1.0-beta', '0.1.0-1']
  ])('%s is newer than %s, and not the other way', (a, b) => {
    expect(isNewer(a, b)).toBe(true)
    expect(isNewer(b, a)).toBe(false)
  })

  it('an app at 1.0.0 (package.json’s version before R7) gets no notice for the first beta: why R7 set 0.1.0-beta.1 (tests/appVersion.test.ts reads package.json)', () => {
    expect(isNewer('0.1.0-beta.1', '1.0.0')).toBe(false)
    expect(noticeFor({ version: '0.1.0-beta.1', page: page('v0.1.0-beta.1') }, '1.0.0', '')).toBeNull()
  })

  it('a version longer than the cap is not one, though its form is right: it never reaches the bar or Later', () => {
    expect(parseVersion('0.1.0-' + 'a'.repeat(100))).toBeNull()
    expect(tagVersion('v0.1.0-' + 'a'.repeat(10000))).toBeNull()
    expect(newestRelease([release('v9.0.0-' + 'a'.repeat(10000)), release('v0.1.0-beta.1')])?.version).toBe('0.1.0-beta.1')
  })

  it('the same version is not newer', () => {
    expect(isNewer('0.1.0-beta.1', '0.1.0-beta.1')).toBe(false)
    expect(isNewer('1.0.0', '1.0.0')).toBe(false)
  })

  it('the app’s own version unreadable means no notice, whatever is out', () => {
    for (const current of ['', 'dev', '1.0', '1.0.0.0', 'v1.0.0', undefined, null, 1, '01.0.0', 'x'.repeat(100)]) {
      expect(isNewer('9.9.9', current), String(current)).toBe(false)
    }
  })

  it('reads a version’s parts, and refuses what is not one', () => {
    expect(parseVersion('0.1.0-beta.10')).toEqual({ major: 0, minor: 1, patch: 0, pre: ['beta', 10] })
    expect(parseVersion('1.2.3')).toEqual({ major: 1, minor: 2, patch: 3, pre: [] })
    for (const bad of ['1.2', '1.2.3.4', '1.2.3+build', '1.02.3', '1.2.3-', '1.2.3-beta..1', '1.2.3-01', ' 1.2.3', 'latest']) {
      expect(parseVersion(bad), bad).toBeNull()
    }
  })

  it('a tag is "v" and a version; anything else is not a version', () => {
    expect(tagVersion('v0.1.0-beta.2')).toBe('0.1.0-beta.2')
    expect(tagVersion('v1.2.3')).toBe('1.2.3')
    for (const bad of ['0.1.0', 'V0.1.0', 'v0.1', 'nightly', 'release-1.0.0', '', 7, null]) expect(tagVersion(bad), String(bad)).toBeNull()
  })
})

describe('the newest release in the answer', () => {
  it('is the highest version, not the first in the list, and a pre-release counts', () => {
    const found = newestRelease([release('v0.1.0-beta.9'), release('v0.1.0-beta.10'), release('v0.1.0-beta.2')])
    expect(found).toEqual({ version: '0.1.0-beta.10', page: page('v0.1.0-beta.10') })
  })

  it('leaves out a draft, and a release with no draft field', () => {
    expect(newestRelease([release('v0.1.0-beta.1'), release('v0.9.0', { draft: true })])?.version).toBe('0.1.0-beta.1')
    const unsaid = release('v0.9.0')
    delete unsaid.draft
    expect(newestRelease([release('v0.1.0-beta.1'), unsaid])?.version).toBe('0.1.0-beta.1')
  })

  it('ignores a tag that is not a version', () => {
    expect(newestRelease([release('nightly'), release('v0.1.0-beta.3'), release('v9'), release(42)])?.version).toBe('0.1.0-beta.3')
  })

  it('reads no further than the first 100 entries of the answer', () => {
    const list = [...Array.from({ length: 100 }, () => release('v0.1.0-beta.1')), release('v9.0.0')]
    expect(newestRelease(list)?.version).toBe('0.1.0-beta.1')
  })

  it('a release’s page is kept only when it is that release’s own tag page', () => {
    expect(newestRelease([release('v0.2.0', { html_url: page('v0.1.0') })])).toEqual({ version: '0.2.0', page: null })
  })

  it('a release whose page is not the project’s own is still newer, with no page', () => {
    expect(newestRelease([release('v0.2.0', { html_url: 'https://evil.example/forge/releases/tag/v0.2.0' })])).toEqual({ version: '0.2.0', page: null })
  })

  it('none at all is null, and an answer that is not a list is undefined (a failed check)', () => {
    expect(newestRelease([])).toBeNull()
    expect(newestRelease([release('nightly')])).toBeNull()
    expect(newestRelease({ message: 'API rate limit exceeded' })).toBeUndefined()
    expect(newestRelease(null)).toBeUndefined()
  })
})

describe('the Download button’s address', () => {
  it('is a page under the project’s own releases, over https, as written', () => {
    expect(safeReleasePage(page('v0.1.0-beta.2'))).toBe(page('v0.1.0-beta.2'))
  })

  it.each([
    ['http, not https', 'http://github.com/spyki-a/forge/releases/tag/v1.0.0'],
    ['another project', 'https://github.com/someone/forge/releases/tag/v1.0.0'],
    ['another host', 'https://github.com.evil.example/spyki-a/forge/releases/tag/v1.0.0'],
    ['a name in it', 'https://x@github.com/spyki-a/forge/releases/tag/v1.0.0'],
    ['a walk out of the releases', 'https://github.com/spyki-a/forge/releases/../../../evil'],
    ['an encoded walk', 'https://github.com/spyki-a/forge/releases/%2e%2e/%2e%2e/evil'],
    ['the prefix alone', RELEASE_PAGE_PREFIX],
    ['a dot segment that stays inside (read otherwise than written)', `${RELEASE_PAGE_PREFIX}tag/../v1.0.0`],
    ['a host in capitals (read otherwise than written)', 'https://GITHUB.com/spyki-a/forge/releases/tag/v1.0.0'],
    ['a line break inside (read otherwise than written)', `${RELEASE_PAGE_PREFIX}tag/v1.0.0\n`],
    ['a release asset', 'https://objects.githubusercontent.com/github-production-release-asset/1/x.exe'],
    ['a file under the releases (the browser would download it)', `${RELEASE_PAGE_PREFIX}download/v1.0.0/3dit.exe`],
    ['the releases list, not a release', `${RELEASE_PAGE_PREFIX}latest`],
    ['a tag page with more after it', `${RELEASE_PAGE_PREFIX}tag/v1.0.0/x`],
    ['a tag page of something that is not a version', `${RELEASE_PAGE_PREFIX}tag/nightly`],
    ['a file address', 'file:///Users/someone/forge/releases/x'],
    ['not a string', 7],
    ['too long', `${RELEASE_PAGE_PREFIX}${'a'.repeat(600)}`]
  ])('refuses %s', (_why, address) => {
    expect(safeReleasePage(address)).toBeNull()
  })

  it('a notice the page is handed is read again: a bad page is dropped, a bad version drops the notice', () => {
    expect(readUpdateFound({ version: '0.2.0', page: page('v0.2.0') })).toEqual({ version: '0.2.0', page: page('v0.2.0') })
    expect(readUpdateFound({ version: '0.2.0', page: 'https://evil.example/' })).toEqual({ version: '0.2.0', page: null })
    expect(readUpdateFound({ version: '<img>', page: page('v0.2.0') })).toBeNull()
    expect(readUpdateFound('0.2.0')).toBeNull()
  })
})

describe('the launch notice and Later', () => {
  const found = { version: '0.1.0-beta.3', page: page('v0.1.0-beta.3') }

  it('shows a version newer than the app', () => {
    expect(noticeFor(found, '0.1.0-beta.2', '')).toBe(found)
    expect(noticeFor(found, '0.1.0-beta.3', '')).toBeNull()
    expect(noticeFor(found, 'not a version', '')).toBeNull()
    expect(noticeFor(null, '0.1.0-beta.2', '')).toBeNull()
  })

  it('a version put off with Later comes back only when a still newer one is out', () => {
    expect(noticeFor(found, '0.1.0-beta.1', '0.1.0-beta.3')).toBeNull()
    expect(noticeFor(found, '0.1.0-beta.1', '0.1.0-beta.2')).toBe(found)
    // A Later that is not a version puts nothing off.
    expect(noticeFor(found, '0.1.0-beta.1', 'junk')).toBe(found)
  })
})
