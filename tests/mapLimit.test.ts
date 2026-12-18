import { describe, expect, it } from 'vitest'
import { mapLimit } from '@shared/mapLimit'
import type { MediaInfo } from '@shared/types'
import { PROBE_LIMIT, probeMany } from '../src/main/ffmpeg/probe'
import { probeImports } from '../src/main/imports'

/*
 * A big drop (POLISH.md Round 6 item 5): 300 files started 300 ffprobes at
 * once. mapLimit runs at most `limit` at a time and keeps every answer in its
 * item's place; probeMany uses it with 8 and the import's still step with 4
 * (tests/heicConvert.test.ts counts that one through its sips stand-in).
 */

/** A stand-in that counts how many run at once, and waits a little in each. */
function counting<T>(answer: (item: T, i: number) => unknown, ms = (i: number) => 2 + ((i * 7) % 5)) {
  const seen = { now: 0, most: 0, started: 0 }
  const fn = async (item: T, i: number): Promise<unknown> => {
    seen.started++
    seen.now++
    seen.most = Math.max(seen.most, seen.now)
    await new Promise((r) => setTimeout(r, ms(i)))
    seen.now--
    const value = answer(item, i)
    if (value instanceof Error) throw value
    return value
  }
  return { fn, seen }
}

const info = (path: string): MediaInfo => ({
  path, name: path.split(/[\\/]/).pop()!, size: 1, kind: 'video', durationMs: 1000, width: 64, height: 64,
  rotation: 0, videoCodec: 'h264', audioCodec: null, fps: 30
})

describe('mapLimit', () => {
  it('never runs more than the limit at once, and every result is at its item’s place', async () => {
    const { fn, seen } = counting((n: number) => n * 10)
    const items = Array.from({ length: 20 }, (_, i) => i)
    const got = await mapLimit(items, 8, fn)
    expect(seen.most).toBe(8)
    expect(seen.started).toBe(20)
    expect(got).toEqual(items.map((n) => ({ status: 'fulfilled', value: n * 10 })))
  })

  it('settles every item when some reject; a rejection stays in its slot and stops nothing', async () => {
    const { fn } = counting((n: number) => (n % 3 === 0 ? new Error(`no ${n}`) : n))
    const got = await mapLimit(Array.from({ length: 10 }, (_, i) => i), 4, fn)
    expect(got).toHaveLength(10)
    got.forEach((r, i) => {
      if (i % 3 === 0) expect(r).toEqual({ status: 'rejected', reason: new Error(`no ${i}`) })
      else expect(r).toEqual({ status: 'fulfilled', value: i })
    })
  })

  it('a function that throws before its first await is a rejection in its slot too', async () => {
    const got = await mapLimit(['a', 'b'], 2, (s) => {
      if (s === 'a') throw new Error('at once')
      return Promise.resolve(s)
    })
    expect(got).toEqual([{ status: 'rejected', reason: new Error('at once') }, { status: 'fulfilled', value: 'b' }])
  })

  it('handles an empty list, and a limit larger than the list', async () => {
    const { fn, seen } = counting((n: number) => n)
    expect(await mapLimit([], 8, fn)).toEqual([])
    expect(seen.started).toBe(0)
    const got = await mapLimit([1, 2, 3], 50, fn)
    expect(got.map((r) => (r.status === 'fulfilled' ? r.value : null))).toEqual([1, 2, 3])
    expect(seen.most).toBe(3)
  })
})

describe('probeMany, PROBE_LIMIT at a time', () => {
  it('runs at most eight ffprobes at once for a 300-file import, the answers in the paths’ order', async () => {
    expect(PROBE_LIMIT).toBe(8)
    const paths = Array.from({ length: 300 }, (_, i) => `/card/clip ${i}.mp4`)
    // The slow ones are early: an answer that arrives late must still come back at its own place.
    const { fn, seen } = counting((p: string) => (p.endsWith('7.mp4') ? new Error(`refused ${p}`) : info(p)), (i) => (i < 20 ? 12 : 1))
    const got = await probeMany(paths, (p) => fn(p, paths.indexOf(p)) as Promise<MediaInfo>)
    expect(seen.most).toBe(8)
    expect(got.ok.map((m) => m.path)).toEqual(paths.filter((p) => !p.endsWith('7.mp4')))
    expect(got.failed.map((f) => f.path)).toEqual(paths.filter((p) => p.endsWith('7.mp4')))
    expect(got.failed[0].error).toBe('refused /card/clip 7.mp4')
  })
})

describe('an import of 300 files', () => {
  it('gives its assets and its failures back in the order the files were given', async () => {
    // A share's file is refused, a missing one fails at the still step: both in input order, nothing reaches the probe.
    const paths = Array.from({ length: 300 }, (_, i) => (i % 7 === 3 ? `\\\\host.example\\share\\gone ${i}.mp4` : `/no such card/clip ${i}.mp4`))
    const probe = async (asked: string[]) => ({ ok: [], failed: asked.map((path) => ({ path, error: `refused ${path}` })) })
    const { assets, failed } = await probeImports(paths, 30, '/no such cache', probe)
    expect(assets).toEqual([])
    expect(failed.map((f) => f.path)).toEqual(paths)
  })

  it('interleaves what came in and what did not, each list in the files’ order', async () => {
    const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const dir = mkdtempSync(join(tmpdir(), 'forge-order-'))
    try {
      const paths = Array.from({ length: 300 }, (_, i) => join(dir, `clip ${i}.mp4`))
      paths.forEach((p, i) => i % 5 !== 2 && writeFileSync(p, 'x'))
      const probe = async (asked: string[]) => {
        // Answered shuffled: the import must not lean on the probe's order.
        const shuffled = [...asked].reverse()
        return {
          ok: shuffled.filter((p) => !p.endsWith('9.mp4')).map(info),
          failed: shuffled.filter((p) => p.endsWith('9.mp4')).map((path) => ({ path, error: 'refused' }))
        }
      }
      const { assets, failed } = await probeImports(paths, 30, join(dir, 'converted'), probe)
      const gone = (i: number): boolean => i % 5 === 2
      expect(assets.map((a) => a.path)).toEqual(paths.filter((p, i) => !gone(i) && !p.endsWith('9.mp4')))
      expect(failed.map((f) => f.path)).toEqual(paths.filter((p, i) => gone(i) || p.endsWith('9.mp4')))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
