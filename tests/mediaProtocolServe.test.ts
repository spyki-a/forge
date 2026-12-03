import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { appPages } from '@shared/windowGuard'
import { mediaUrl } from '@shared/mediaUrl'

const handled: { scheme: string; handler: unknown }[] = []
vi.mock('electron', () => ({
  protocol: { handle: (scheme: string, handler: unknown) => handled.push({ scheme, handler }) }
}))

/** Every path the handler hands the disk, so a share is proved never looked up (on Windows a look-up is a contact). */
const touched: string[] = []
/** When set, realpath fails as it does on some Windows RAM-disk and virtual drives, where the file itself reads fine. */
const realpathFails = { on: false }
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    realpath: (path: string) => {
      touched.push(String(path))
      if (realpathFails.on) return Promise.reject(Object.assign(new Error('EISDIR: illegal operation on a directory, realpath'), { code: 'EISDIR' }))
      return real.realpath(path)
    },
    lstat: (path: string) => (touched.push(String(path)), real.lstat(path)),
    stat: (path: string) => (touched.push(String(path)), real.stat(path))
  }
})
vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return { ...real, createReadStream: (path: string, options?: object) => (touched.push(String(path)), real.createReadStream(path, options)) }
})

const { mediaHandler, registerMediaProtocol } = await import('../src/main/mediaProtocol')

/*
 * Security review 2026-12-01, B6, through the real handler: made-up files in a
 * fresh folder under the test's temp directory stand in for the person's
 * userData (a settings.json with a made-up key) and their media. What the
 * attacker's page asks for is refused and its bytes never come back; what the
 * editor asks for is served exactly as before, with ranges.
 */

let dir: string
let userData: string
const SECRET = 'made-up-key-0000-not-real'
const EDITOR_FILE = 'file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html'
const pages = appPages(EDITOR_FILE, 'file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/graphics.html', null)
const serve = mediaHandler(pages)

function ask(path: string, headers: Record<string, string> = {}): Promise<Response> {
  return serve(new Request(mediaUrl(path), { headers }))
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'forge-media-b6-'))
  userData = join(dir, 'forge')
  mkdirSync(join(userData, 'cache'), { recursive: true })
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ cache: { director: { openai: { apiKey: SECRET } } } }))
  writeFileSync(join(userData, 'notes.txt'), SECRET)
  writeFileSync(join(userData, 'drop.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  writeFileSync(join(userData, 'clip.mp4'), Buffer.from('0123456789'))
  writeFileSync(join(userData, 'look.cube'), 'LUT_3D_SIZE 2\n')
  mkdirSync(join(userData, 'dir.png'))
  if (process.platform !== 'win32') symlinkSync(join(userData, 'settings.json'), join(userData, 'photo.png'))
})

afterAll(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('the media address, asked for what is not media', () => {
  it('never hands back the settings file or other non-media in the app folder', async () => {
    for (const name of ['settings.json', 'notes.txt']) {
      for (const headers of [{}, { Origin: 'https://attacker.example' }, { Origin: 'file://' }, { Origin: 'null' }] as Record<string, string>[]) {
        const response = await ask(join(userData, name), headers)
        expect(response.status, `${name} ${JSON.stringify(headers)}`).toBe(403)
        expect(await response.text()).not.toContain(SECRET)
      }
    }
  })

  it.skipIf(process.platform === 'win32')('does not serve a picture that is a link to the settings file', async () => {
    const response = await ask(join(userData, 'photo.png'))
    expect(response.status).toBe(403)
    expect(await response.text()).not.toContain(SECRET)
  })

  it('answers a page that is not ours with nothing, and never tells any page "anyone"', async () => {
    for (const headers of [
      { Origin: 'https://attacker.example' },
      { Origin: 'forge-media://local' },
      { Referer: 'https://attacker.example/x.html' },
      { Referer: mediaUrl(join(userData, 'drop.svg')) }
    ] as Record<string, string>[]) {
      const response = await ask(join(userData, 'clip.mp4'), headers)
      expect(response.status, JSON.stringify(headers)).toBe(403)
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
    }
    for (const origin of ['file://', 'null']) {
      const response = await ask(join(userData, 'clip.mp4'), { Origin: origin })
      expect(response.status).toBe(200)
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(response.headers.get('Access-Control-Allow-Origin')).not.toBe('*')
      // An answer named back to one asker must not be reused for another.
      expect(response.headers.get('Vary') ?? '').toMatch(/(^|,\s*)Origin(\s*,|$)/)
    }
  })

  it('serves an .svg so it can never run script as a page', async () => {
    const response = await ask(join(userData, 'drop.svg'), { Origin: 'file://' })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('image/svg+xml')
    const policy = response.headers.get('Content-Security-Policy') ?? ''
    expect(policy).toMatch(/(^|;\s*)sandbox(\s*;|$)/)
    expect(policy).toMatch(/default-src 'none'/)
    expect(policy).not.toMatch(/script-src/)
  })

  it('never looks up a share or an address', async () => {
    touched.length = 0
    for (const target of ['\\\\attacker-host\\share\\clip.mp4', '//attacker-host/share/clip.mp4', 'https://attacker.example/clip.mp4', 'attacker-host/clip.mp4']) {
      const response = await serve(new Request(`forge-media://local/?p=${encodeURIComponent(target)}`))
      expect(response.status, target).toBe(403)
    }
    expect(touched.filter((path) => path.includes('attacker'))).toEqual([])
  })

  it('never opens the settings file at all', async () => {
    touched.length = 0
    await ask(join(userData, 'settings.json'), { Origin: 'file://' })
    expect(touched).toEqual([])
  })
})

describe('the media address, asked by the editor', () => {
  it('serves media whole and by range, as before', async () => {
    const whole = await ask(join(userData, 'clip.mp4'))
    expect(whole.status).toBe(200)
    expect(whole.headers.get('Content-Type')).toBe('video/mp4')
    expect(whole.headers.get('Accept-Ranges')).toBe('bytes')
    expect(await whole.text()).toBe('0123456789')

    const part = await ask(join(userData, 'clip.mp4'), { Range: 'bytes=2-4', Origin: 'file://', Referer: EDITOR_FILE })
    expect(part.status).toBe(206)
    expect(part.headers.get('Content-Range')).toBe('bytes 2-4/10')
    expect(await part.text()).toBe('234')
  })

  it('serves a look the preview grades with', async () => {
    const response = await ask(join(userData, 'look.cube'), { Origin: 'file://' })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(readFileSync(join(userData, 'look.cube'), 'utf8'))
  })

  it('says a missing file is missing', async () => {
    expect((await ask(join(userData, 'gone.mp4'))).status).toBe(404)
  })

  it('says a folder with a picture\'s name is not a file, rather than starting a broken answer', async () => {
    expect((await ask(join(userData, 'dir.png'), { Origin: 'file://' })).status).toBe(404)
  })

  it('still plays a plain file on a drive where finding its real path fails', async () => {
    realpathFails.on = true
    try {
      const response = await ask(join(userData, 'clip.mp4'), { Origin: 'file://' })
      expect(response.status).toBe(200)
      expect(await response.text()).toBe('0123456789')
    } finally {
      realpathFails.on = false
    }
  })

  it('is what the app registers, with the pages index.ts loaded', () => {
    registerMediaProtocol(pages)
    expect(handled.map((h) => h.scheme)).toEqual(['forge-media'])
    const index = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
    const calls = [...index.matchAll(/registerMediaProtocol\(([^)]*)\)/g)].map((m) => m[1])
    expect(calls).toEqual(['pages'])
  })
})
