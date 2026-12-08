import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isPicked, parsePickList, unknownPicks } from '@shared/assets/pickList'

/*
 * The owner's sticker pick (src/shared/assets/pickList.ts): an optional list
 * that narrows what scripts/build-stickers.mjs builds. No list builds every
 * clip, as before; a list builds only what it names; a name that matches no
 * clip, or a list that names nothing, stops the build. The script is run
 * here with --dry-run on a made-up vault, so nothing is encoded.
 */

const run = promisify(execFile)
const ROOT = resolve(__dirname, '..')
let tmp = ''
let vault = ''

beforeAll(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'forge-stickerpick-'))
  vault = join(tmp, 'vault')
  for (const [category, files] of [
    ['01_Reactions', ['shock.mp4', 'laugh.mp4', 'notes.txt']],
    ['02_Telugu_Memes', ['Brahmi shock.mp4', 'clap.MP4']]
  ] as const) {
    await mkdir(join(vault, category), { recursive: true })
    for (const f of files) await writeFile(join(vault, category, f), '')
  }
})

afterAll(async () => {
  await rm(tmp, { recursive: true, force: true })
})

async function dryRun(...extra: string[]): Promise<string[]> {
  const out = join(tmp, 'out')
  const { stdout } = await run(process.execPath, ['scripts/build-stickers.mjs', vault, out, '--dry-run', ...extra], { cwd: ROOT })
  expect(existsSync(out), 'a dry run writes nothing').toBe(false)
  return stdout.split('\n').filter(Boolean)
}

describe('the pick list', () => {
  it('reads one category/file a line, skipping blanks and comments, a backslash read as a slash', () => {
    const parsed = parsePickList('# mine\n\n01_Reactions/shock.mp4\r\n02_Telugu_Memes\\Brahmi shock.mp4\n')
    expect('names' in parsed && [...parsed.names].sort()).toEqual(['01_Reactions/shock.mp4', '02_Telugu_Memes/Brahmi shock.mp4'])
  })

  it('refuses a list that names nothing, and a line that is not category/file', () => {
    expect(parsePickList('# nothing\n\n')).toHaveProperty('error')
    expect(parsePickList('shock.mp4')).toHaveProperty('error')
    expect(parsePickList('a/b/c.mp4')).toHaveProperty('error')
  })

  it('no list picks everything; a list picks only its names', () => {
    expect(isPicked(null, '01_Reactions', 'laugh.mp4')).toBe(true)
    const pick = new Set(['01_Reactions/shock.mp4'])
    expect(isPicked(pick, '01_Reactions', 'shock.mp4')).toBe(true)
    expect(isPicked(pick, '01_Reactions', 'laugh.mp4')).toBe(false)
    expect(unknownPicks(new Set(['01_Reactions/shock.mp4', '01_Reactions/typo.mp4']), ['01_Reactions/shock.mp4'])).toEqual(['01_Reactions/typo.mp4'])
  })
})

describe('scripts/build-stickers.mjs with a pick list', () => {
  it('with no list, every clip, as before', async () => {
    expect(await dryRun()).toEqual(['01_Reactions/laugh.mp4', '01_Reactions/shock.mp4', '02_Telugu_Memes/Brahmi shock.mp4', '02_Telugu_Memes/clap.MP4'])
  })

  it('with a list, only the clips it names', async () => {
    const list = join(tmp, 'pick.txt')
    await writeFile(list, '01_Reactions/shock.mp4\n02_Telugu_Memes/Brahmi shock.mp4\n')
    expect(await dryRun('--pick', list)).toEqual(['01_Reactions/shock.mp4', '02_Telugu_Memes/Brahmi shock.mp4'])
  })

  it('a name that matches no clip stops it', async () => {
    const list = join(tmp, 'typo.txt')
    await writeFile(list, '01_Reactions/shock.mp4\n01_Reactions/shok.mp4\n')
    await expect(dryRun('--pick', list)).rejects.toMatchObject({ stderr: expect.stringContaining('01_Reactions/shok.mp4') })
  })

  it('a list that names nothing stops it', async () => {
    const list = join(tmp, 'empty.txt')
    await writeFile(list, '# to come\n')
    await expect(dryRun('--pick', list)).rejects.toMatchObject({ stderr: expect.stringContaining('names no sticker') })
  })
})
