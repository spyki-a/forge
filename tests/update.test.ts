import { describe, expect, it } from 'vitest'
import {
  DOWNLOAD_PAGE,
  DOWNLOAD_PAGE_PREFIX,
  PAGE_MAX,
  UPDATE_ANSWER_MAX_BYTES,
  UPDATE_FILE_ADDRESS,
  UPDATE_LAUNCH_DELAY_MS,
  UPDATE_TIMEOUT_MS,
  UPDATE_USER_AGENT,
  VERSION_MAX,
  downloadPageFor,
  isNewer,
  noticeFor,
  parseVersion,
  readUpdateFile,
  readUpdateFound,
  safeDownloadPage,
  tagVersion,
  updateLine
} from '@shared/update'

/*
 * The update notice's pure half (src/shared/update.ts): which version is
 * newer, what the owner's update file (one JSON object on
 * downloads.3dit.meme) is read as, and which address the Download button may
 * open. Main's request is tests/updateMain.test.ts.
 */

const PAGE = `${DOWNLOAD_PAGE_PREFIX}download`

describe('the fixed parts', () => {
  it('asks the owner’s update file, with a generic name and the limits the design gives', () => {
    expect(UPDATE_FILE_ADDRESS).toBe('https://downloads.3dit.meme/latest.json')
    expect(DOWNLOAD_PAGE_PREFIX).toBe('https://3dit.meme/')
    expect(DOWNLOAD_PAGE).toBe('https://3dit.meme/download')
    expect(UPDATE_USER_AGENT).toBe('3dit')
    expect(UPDATE_TIMEOUT_MS).toBe(10_000)
    expect(UPDATE_LAUNCH_DELAY_MS).toBe(15_000)
    // One small object: the cap is a few KiB, not the 2 MiB a list of releases needed.
    expect(UPDATE_ANSWER_MAX_BYTES).toBe(4 * 1024)
  })

  it('the fixed page is itself a page the rule takes', () => {
    expect(safeDownloadPage(DOWNLOAD_PAGE)).toBe(DOWNLOAD_PAGE)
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
    expect(noticeFor({ version: '0.1.0-beta.1', page: PAGE }, '1.0.0', '')).toBeNull()
  })

  it('a version longer than the cap is not one, though its form is right: it never reaches the bar or Later', () => {
    expect(parseVersion('0.1.0-' + 'a'.repeat(100))).toBeNull()
    expect(tagVersion('v0.1.0-' + 'a'.repeat(10000))).toBeNull()
    expect(readUpdateFile({ version: '9.0.0-' + 'a'.repeat(10000) })).toBeUndefined()
    expect(readUpdateFile({ version: '9.0.0-' + 'a'.repeat(VERSION_MAX - 6) })?.version).toHaveLength(VERSION_MAX)
    expect(readUpdateFile({ version: '9.0.0-' + 'a'.repeat(VERSION_MAX - 5) })).toBeUndefined()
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

describe('the update file', () => {
  it('is one object: its version, and its page when the page is the owner’s', () => {
    expect(readUpdateFile({ version: '0.1.0-beta.2', page: PAGE })).toEqual({ version: '0.1.0-beta.2', page: PAGE })
    expect(readUpdateFile({ version: '0.1.0-beta.2', page: `${DOWNLOAD_PAGE_PREFIX}download/mac` })).toEqual({
      version: '0.1.0-beta.2',
      page: `${DOWNLOAD_PAGE_PREFIX}download/mac`
    })
  })

  it('a file read through JSON, as main reads it', () => {
    expect(readUpdateFile(JSON.parse('{"version":"0.1.0-beta.2","page":"https://3dit.meme/download"}'))).toEqual({ version: '0.1.0-beta.2', page: DOWNLOAD_PAGE })
  })

  it('ignores everything but "version" and "page"', () => {
    const found = readUpdateFile({ version: '0.2.0', page: PAGE, notes: '<script>', assets: [{ url: 'https://evil.example/x.exe' }], tag_name: 'v9.9.9', draft: true })
    expect(found).toEqual({ version: '0.2.0', page: PAGE })
    expect(Object.keys(found!).sort()).toEqual(['page', 'version'])
  })

  it('a file with no page, or a page that is not the owner’s, still has one: the fixed download page', () => {
    expect(readUpdateFile({ version: '0.2.0' })).toEqual({ version: '0.2.0', page: DOWNLOAD_PAGE })
    for (const page of ['https://evil.example/download', 'http://3dit.meme/download', 42, null, ['x'], { href: PAGE }, `${DOWNLOAD_PAGE_PREFIX}${'a'.repeat(PAGE_MAX)}`]) {
      expect(readUpdateFile({ version: '0.2.0', page }), JSON.stringify(page)).toEqual({ version: '0.2.0', page: DOWNLOAD_PAGE })
    }
  })

  it.each([
    ['a list (GitHub’s old answer)', [{ draft: false, tag_name: 'v0.2.0', html_url: 'https://github.com/x/y/releases/tag/v0.2.0' }]],
    ['a list carrying a version of its own', Object.assign(['x'], { version: '0.2.0' })],
    ['a string', '0.2.0'],
    ['a number', 2],
    ['null', null],
    ['undefined', undefined],
    ['true', true],
    ['an empty object', {}],
    ['a version that does not parse', { version: 'latest', page: PAGE }],
    ['a tag, not a version', { version: 'v0.2.0', page: PAGE }],
    ['a version that is not a string', { version: 2, page: PAGE }],
    ['a version as an object', { version: { major: 9 }, page: PAGE }],
    ['the release list’s own fields, no version', { tag_name: 'v0.2.0', html_url: PAGE }]
  ])('refuses %s: a failed check, never a notice', (_why, answer) => {
    expect(readUpdateFile(answer)).toBeUndefined()
  })
})

describe('the Download button’s address', () => {
  it('is a page on the owner’s website, over https, as written', () => {
    expect(safeDownloadPage(PAGE)).toBe(PAGE)
    expect(safeDownloadPage(`${DOWNLOAD_PAGE_PREFIX}download/windows-x64`)).toBe(`${DOWNLOAD_PAGE_PREFIX}download/windows-x64`)
  })

  it.each([
    ['http, not https', 'http://3dit.meme/download'],
    ['another host', 'https://evil.example/download'],
    ['the storage host (a file there, not a page)', 'https://downloads.3dit.meme/latest.json'],
    ['a host that starts with the name', 'https://3dit.meme.evil.example/download'],
    ['a host that ends with the name', 'https://evil3dit.meme/download'],
    ['a sub-host', 'https://www.3dit.meme/download'],
    ['a name in it', 'https://x@3dit.meme/download'],
    ['a name and password in it', 'https://x:y@3dit.meme/download'],
    ['a port', 'https://3dit.meme:8443/download'],
    ['the default port written out (read otherwise than written)', 'https://3dit.meme:443/download'],
    ['a backslash for a slash (read otherwise than written)', 'https://3dit.meme\\download'],
    ['an encoded slash', `${DOWNLOAD_PAGE_PREFIX}download%2F..%2Fevil`],
    ['an encoded walk', `${DOWNLOAD_PAGE_PREFIX}%2e%2e/%2e%2e/evil`],
    ['a walk out and back', `${DOWNLOAD_PAGE_PREFIX}x/../download`],
    ['a dot segment that stays inside (read otherwise than written)', `${DOWNLOAD_PAGE_PREFIX}./download`],
    ['a host in capitals (read otherwise than written)', 'https://3DIT.meme/download'],
    ['a path in capitals', `${DOWNLOAD_PAGE_PREFIX}Download`],
    ['a line break inside (read otherwise than written)', `${DOWNLOAD_PAGE_PREFIX}download\n`],
    ['a file the browser would download', `${DOWNLOAD_PAGE_PREFIX}download/3dit-0.1.0-beta.2-windows-x64.exe`],
    ['a query', `${DOWNLOAD_PAGE_PREFIX}download?x=1`],
    ['a fragment', `${DOWNLOAD_PAGE_PREFIX}download#x`],
    ['a slash at the end', `${DOWNLOAD_PAGE_PREFIX}download/`],
    ['the prefix alone (the home page)', DOWNLOAD_PAGE_PREFIX],
    ['the host with no slash (read otherwise than written)', 'https://3dit.meme'],
    ['a file address', 'file:///Users/someone/3dit.meme/download'],
    ['a script', 'javascript:alert(1)'],
    ['the old release page', 'https://github.com/spyki-a/forge/releases/tag/v0.1.0-beta.2'],
    ['not a string', 7],
    ['too long', `${DOWNLOAD_PAGE_PREFIX}download/${'a'.repeat(PAGE_MAX)}`],
    ['another page of the site', `${DOWNLOAD_PAGE_PREFIX}pricing`],
    ['the report receiver', `${DOWNLOAD_PAGE_PREFIX}api/report`],
    ['a page whose name only begins with download', `${DOWNLOAD_PAGE_PREFIX}downloads`],
    ['download further down', `${DOWNLOAD_PAGE_PREFIX}x/download`]
  ])('refuses %s', (_why, address) => {
    expect(safeDownloadPage(address)).toBeNull()
    // And the button opens the fixed page instead, never the refused one.
    expect(downloadPageFor(address)).toBe(DOWNLOAD_PAGE)
  })

  it('the cap is the cap: a page just under it is taken, just over it is not', () => {
    const at = (n: number): string => `${PAGE}/${'a'.repeat(n - PAGE.length - 1)}`
    expect(safeDownloadPage(at(PAGE_MAX))).toBe(at(PAGE_MAX))
    expect(safeDownloadPage(at(PAGE_MAX + 1))).toBeNull()
  })

  it('a notice the page is handed is read again: a bad page becomes the fixed one, a bad version drops the notice', () => {
    expect(readUpdateFound({ version: '0.2.0', page: PAGE })).toEqual({ version: '0.2.0', page: PAGE })
    expect(readUpdateFound({ version: '0.2.0', page: 'https://evil.example/' })).toEqual({ version: '0.2.0', page: DOWNLOAD_PAGE })
    expect(readUpdateFound({ version: '0.2.0', page: null })).toEqual({ version: '0.2.0', page: DOWNLOAD_PAGE })
    expect(readUpdateFound({ version: '<img>', page: PAGE })).toBeNull()
    expect(readUpdateFound('0.2.0')).toBeNull()
  })
})

describe('the launch notice and Later', () => {
  const found = { version: '0.1.0-beta.3', page: PAGE }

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

describe('the file against the app (the comparison main makes)', () => {
  const file = (version: string): ReturnType<typeof readUpdateFile> => readUpdateFile({ version, page: PAGE })

  it('the same version, an older one, a newer one, a release against its beta', () => {
    expect(noticeFor(file('0.1.0-beta.2'), '0.1.0-beta.2', '')).toBeNull()
    expect(noticeFor(file('0.1.0-beta.1'), '0.1.0-beta.2', '')).toBeNull()
    expect(noticeFor(file('0.0.9'), '0.1.0-beta.2', '')).toBeNull()
    expect(noticeFor(file('0.1.0-beta.3'), '0.1.0-beta.2', '')).toEqual({ version: '0.1.0-beta.3', page: PAGE })
    expect(noticeFor(file('0.1.0'), '0.1.0-beta.9', '')).toEqual({ version: '0.1.0', page: PAGE })
    expect(noticeFor(file('0.1.0-beta.9'), '0.1.0', '')).toBeNull()
  })
})
