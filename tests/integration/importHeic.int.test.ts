import { describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { promisify } from 'node:util'
import sharp from 'sharp'
import { probeImports } from '../../src/main/imports'
import { outputDir, writeNote } from './output'
import { ciNotice, ciWarning } from './helperDiag'
import { whenSipsCannotWrite } from './sipsCannotWrite'

/*
 * An iPhone-style HEIC imports upright on a Mac (POLISH.md Round 6 item 2).
 *
 * sharp has no HEVC decoder, so the import hands a HEIC to the system's
 * /usr/bin/sips (src/main/imports.ts). The picture is made here the way the
 * session's probe made it (tests/output/_session-keep/round6-verify/
 * sips-probe.cjs): 60×30, red on the left and blue on the right, saved as a
 * JPEG whose EXIF says orientation 6 (turn a quarter clockwise), and sips
 * writes that as an HEVC HEIC. Upright, it is 30 wide and 60 high with red at
 * the top and blue at the foot. Imported through probeImports, the PNG in the
 * cache must be exactly that, and no ".sips.png" part file may be left.
 *
 * Mac only. And sips cannot write at all inside the agent sandbox this
 * project is sometimes built in (exit 13: its own temp folder is refused), so
 * when sips cannot write the HEIC or a PNG from it, the test SKIPS with a
 * note saying so; CI's macos-15 runner and the owner's Terminal run it. On
 * CI's Mac (GITHUB_ACTIONS) the same is a FAILURE naming the sips step, never
 * a skip, so a green macos-15 run means the conversion really ran
 * (./sipsCannotWrite.ts). What it measured goes out as a CI warning BEFORE it
 * asserts: a reading, not a fault (a notice was dropped by GitHub's cap).
 */

const exec = promisify(execFile)
const SIPS = '/usr/bin/sips'

async function sips(args: string[]): Promise<string | null> {
  try {
    await exec(SIPS, args, { windowsHide: true, timeout: 60_000 })
    return null
  } catch (err) {
    return (err instanceof Error ? err.message : String(err)).split('\n').slice(0, 2).join(' ')
  }
}

async function colourAt(path: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

const near = (got: number[], want: number[]): boolean => got.every((v, k) => Math.abs(v - want[k]) <= 40)

describe('an iPhone-style HEIC on a Mac', () => {
  it.skipIf(process.platform !== 'darwin' || !existsSync(SIPS))('imports upright through sips, and leaves no part file', async (ctx) => {
    const dir = await outputDir('importHeic')
    const red = await sharp({ create: { width: 30, height: 30, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()
    const jpg = join(dir, 'turned 6.jpg')
    await sharp({ create: { width: 60, height: 30, channels: 3, background: { r: 0, g: 0, b: 255 } } })
      .composite([{ input: red, left: 0, top: 0 }])
      .withMetadata({ orientation: 6 })
      .jpeg({ quality: 95 })
      .toFile(jpg)
    const heic = join(dir, 'IMG_0001.HEIC')

    const cannotWrite = async (why: string): Promise<void> => {
      if (whenSipsCannotWrite(process.env, process.platform) === 'fail') {
        const note = `importHeic: FAILED on CI, ${why}. On CI's Mac this test must run, never skip.`
        await writeNote(dir, ['# importHeic', '', note])
        ciNotice('importHeic.int: failed', note)
        throw new Error(note)
      }
      const note = `importHeic: SKIPPED, ${why}. CI's macos-15 or a Terminal outside the agent sandbox runs it.`
      await writeNote(dir, ['# importHeic', '', note])
      ciNotice('importHeic.int: skipped', note)
      ctx.skip()
    }
    const madeHeic = await sips(['-s', 'format', 'heic', jpg, '--out', heic])
    if (madeHeic !== null || !existsSync(heic)) return cannotWrite(`sips could not write the HEIC (${madeHeic ?? 'no file'})`)
    // Can sips write a PNG from it here at all? The sandbox refuses every sips write; a real Mac does not.
    const canWrite = await sips(['-s', 'format', 'png', heic, '--out', join(dir, 'can sips write.png')])
    if (canWrite !== null) return cannotWrite(`sips could not write a PNG from the HEIC (${canWrite})`)

    const heicMeta = await sharp(heic).metadata()
    const converted = join(dir, 'converted')
    const started = Date.now()
    const { assets, failed } = await probeImports([heic], 30, converted)
    const took = Date.now() - started
    const asset = assets[0]
    const meta = asset ? await sharp(asset.path).metadata() : null
    const top = asset ? await colourAt(asset.path, 15, 5) : []
    const foot = asset ? await colourAt(asset.path, 15, 55) : []
    const left = await readdir(converted).catch(() => [] as string[])
    const reading = [
      `the HEIC: ${heicMeta.format} ${heicMeta.width}x${heicMeta.height} ${heicMeta.compression ?? ''}`,
      `failed: ${JSON.stringify(failed.map((f) => f.error))}`,
      `the copy: ${asset ? basename(asset.path) : 'none'} ${meta?.width}x${meta?.height}`,
      `top rgb(${top.join(',')}), foot rgb(${foot.join(',')})`,
      `converted/ holds: ${left.join(', ')}`,
      `took ${took} ms`
    ]
    await writeNote(dir, ['# importHeic', '', ...reading.map((r) => `- ${r}`)])
    // A warning, not a notice: GitHub keeps ten notices a step and the suite prints more, so a notice here was dropped
    // (run 50412256429). A warning is a reading, as the non-Latin tests' are: the Mac job has no other.
    ciWarning('importHeic: the reading', reading.join(' | '))

    // sharp itself cannot decode it: this is the case the sips branch is for.
    expect(heicMeta.compression).toBe('hevc')
    expect(failed).toEqual([])
    expect(assets).toHaveLength(1)
    expect(asset.kind).toBe('image')
    expect(asset.source).toBe(heic)
    expect(dirname(asset.path)).toBe(converted)
    expect(basename(asset.path)).toMatch(/\.png$/)
    expect(basename(asset.path)).not.toMatch(/[<>:"|?*]/)
    expect([meta?.width, meta?.height]).toEqual([30, 60])
    expect([asset.width, asset.height]).toEqual([30, 60])
    expect(near(top, [255, 0, 0]), `top rgb(${top.join(',')})`).toBe(true)
    expect(near(foot, [0, 0, 255]), `foot rgb(${foot.join(',')})`).toBe(true)
    expect(left.filter((f) => f.endsWith('.sips.png') || f.endsWith('.part'))).toEqual([])
  }, 120_000)
})
