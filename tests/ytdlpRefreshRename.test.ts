import { createHash } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { RENAME_TRIES, ensureYtDlp, ytDlpManifest } from '../src/main/ingest/binary'
import { choiceOf, createLinkTool } from '../src/main/ingest/fresh'
import { CHECKSUMS_ASSET, installedName, releaseAsset, releaseUrl } from '@shared/ingest/release'
import { YTDLP_GETTING_NEWEST } from '@shared/ingest/fresh'

/*
 * WINDOWS: a running yt-dlp.exe cannot be renamed over (docs/PRODUCT.md §7,
 * item 1, (f)). The link tool does not skip a refresh while another action
 * runs the copy; it lets binary.ts's rename fail and catches that. This holds
 * the catch, on every platform, with a stand-in failure: `rename` onto the
 * managed copy refused with EPERM, as Windows refuses it, while every other
 * file call is the real one. The fetch is a stand-in GitHub (as in
 * tests/ytdlpBinary.test.ts); nothing touches the network.
 */

const refuse = vi.hoisted(() => ({ on: false, tries: 0, times: Infinity }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    rename: async (from: Parameters<typeof real.rename>[0], to: Parameters<typeof real.rename>[1]) => {
      if (refuse.on && basename(String(to)) === installedName(process.platform) && refuse.tries < refuse.times) {
        refuse.tries++
        throw Object.assign(new Error(`EPERM: operation not permitted, rename '${String(from)}' -> '${String(to)}'`), { code: 'EPERM', errno: -4048, syscall: 'rename' })
      }
      return real.rename(from, to)
    }
  }
})

const WINDOWS = process.platform === 'win32'
const ASSET = releaseAsset(process.platform, process.arch)!
const QUICK = { attempts: 2, firstDelayMs: 1, budgetMs: 60_000 }
const DAY = 24 * 60 * 60 * 1000

let standIn: Buffer
let standInVersion: string

function fakeGitHub(bytes: Buffer): void {
  const sha = createHash('sha256').update(bytes).digest('hex')
  vi.stubGlobal('fetch', async (input: string): Promise<Response> => {
    if (input === releaseUrl(CHECKSUMS_ASSET)) return new Response(`${sha}  ${ASSET}\n`)
    if (input === releaseUrl(ASSET)) return new Response(new Uint8Array(bytes))
    throw new Error(`the fake GitHub was asked for ${input}`)
  })
}

let dir = ''
let tools = ''
const saved = { userData: process.env.FORGE_TEST_USERDATA, ytdlp: process.env.FORGE_YTDLP }

beforeAll(async () => {
  if (WINDOWS) {
    standIn = await readFile(process.execPath)
    standInVersion = process.version
  } else {
    standIn = Buffer.from('#!/bin/sh\necho 2026.08.19\n')
    standInVersion = '2026.08.19'
  }
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-ytdlp-rename-'))
  process.env.FORGE_TEST_USERDATA = dir
  delete process.env.FORGE_YTDLP
  tools = join(dir, 'userData', 'tools')
  refuse.on = false
  refuse.tries = 0
  refuse.times = Infinity
})

afterEach(async () => {
  vi.unstubAllGlobals()
  refuse.on = false
  if (saved.userData === undefined) delete process.env.FORGE_TEST_USERDATA
  else process.env.FORGE_TEST_USERDATA = saved.userData
  if (saved.ytdlp === undefined) delete process.env.FORGE_YTDLP
  else process.env.FORGE_YTDLP = saved.ytdlp
  await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined)
})

/** A working managed copy, installed as the app installs it, with a manifest from `daysAgo` days before now. */
async function installed(daysAgo: number): Promise<{ bytes: Buffer; manifest: string }> {
  fakeGitHub(standIn)
  await ensureYtDlp(undefined, { refresh: true, retry: QUICK })
  const manifest = JSON.stringify({ version: standInVersion, asset: ASSET, fetchedAt: new Date(Date.now() - daysAgo * DAY).toISOString() }, null, 2)
  await writeFile(join(tools, 'yt-dlp.json'), manifest)
  vi.unstubAllGlobals()
  return { bytes: await readFile(join(tools, installedName(process.platform))), manifest }
}

describe('a refresh whose rename is refused (a running yt-dlp.exe on Windows)', () => {
  it('fails, and leaves the copy there was, its manifest, and no temporary file', async () => {
    const before = await installed(30)
    // The next release arrives whole and verified; only its rename into place is refused.
    fakeGitHub(Buffer.concat([standIn, Buffer.from('\n')]))
    refuse.on = true
    await expect(ensureYtDlp(undefined, { refresh: true, retry: QUICK })).rejects.toThrow(/^Downloads need yt-dlp, and it could not be fetched: EPERM/)
    expect(refuse.tries).toBe(RENAME_TRIES)

    expect((await readFile(join(tools, installedName(process.platform)))).equals(before.bytes)).toBe(true)
    expect(await readFile(join(tools, 'yt-dlp.json'), 'utf8')).toBe(before.manifest)
    // `.download`, and `.download.exe` on Windows, where the temporary copy is started to ask its version.
    expect((await readdir(tools)).filter((n) => n.includes('.download'))).toEqual([])
  })

  it('tries the rename again when it is refused only for a moment (a scanner holding the just-started copy), and the new copy goes into place', async () => {
    expect(RENAME_TRIES).toBeGreaterThan(1)
    await installed(30)
    const next = Buffer.concat([standIn, Buffer.from('\n')])
    fakeGitHub(next)
    refuse.on = true
    refuse.times = 1
    const got = await ensureYtDlp(undefined, { refresh: true, retry: QUICK })
    expect(refuse.tries).toBe(1)
    expect(got.source).toBe('managed')
    expect((await readFile(join(tools, installedName(process.platform)))).equals(next)).toBe(true)
    expect((await readdir(tools)).filter((n) => n.includes('.download'))).toEqual([])
  })

  it('through the link tool: a stale copy, its refresh refused, and the action runs the copy there was', async () => {
    await installed(30)
    fakeGitHub(Buffer.concat([standIn, Buffer.from('\n')]))
    refuse.on = true
    const linkTool = createLinkTool({
      find: async (onMessage, signal) => choiceOf(await ensureYtDlp(onMessage, { signal })),
      refresh: async (onMessage, signal) => choiceOf(await ensureYtDlp(onMessage, { refresh: true, signal, retry: QUICK })),
      manifest: ytDlpManifest,
      now: Date.now
    })
    const heard: string[] = []
    const ran: string[] = []
    const answer = await linkTool.use(
      async (tool) => {
        ran.push(tool.command)
        return 'done'
      },
      { signal: new AbortController().signal, onMessage: (m) => heard.push(m) }
    )

    expect(answer).toBe('done')
    expect(refuse.tries).toBe(RENAME_TRIES)
    expect(heard[0]).toBe(YTDLP_GETTING_NEWEST)
    expect(ran).toEqual([join(tools, installedName(process.platform))])
  })
})
