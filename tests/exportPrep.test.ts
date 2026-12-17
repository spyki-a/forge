import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import {
  heldPreparations,
  removeOtherPreparations,
  removePreparation,
  sweepPreparations,
  takeEnded
} from '../src/main/render/exportPrep'
import { EXPORT_CARD_NAME, exportKey, isExportId, newExportId } from '@shared/render/exportId'
import type { Job } from '@shared/types'

/*
 * Round 2, items 2 and 16: each export's preparation is its own, and goes
 * when the export ends.
 *
 * Every export used to draw its cards under one name per clip
 * (`titles/<clip>-export.png`) and its caption pictures into one folder
 * (`caption-bake/`), so a second export prepared while the first rendered
 * rewrote the files the first one's ffmpeg was reading, and none of them was
 * ever removed. Now an export's cards are `titles/e-<id>-<n>` and its captions
 * `caption-bake/<id>/`, and main removes exactly those (main/render/exportPrep.ts).
 * Everything here is on the real file system, in this test's own temp folder,
 * which stands in for userData; the electron stand-in (tests/stubs/electron.ts)
 * puts captions.ts's userData under FORGE_TEST_USERDATA.
 */

const A = '0123456789ab'
const B = 'ba9876543210'
let root = ''
let n = 0

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-prep-'))
})

afterAll(() => {
  delete process.env.FORGE_TEST_USERDATA
  rmSync(root, { recursive: true, force: true })
})

/** A fresh userData, with two exports' preparations and the files that are not any export's. */
function userData(): { dir: string; file: (rel: string) => string } {
  const dir = join(root, `u${n++}`)
  const put = (rel: string, body = rel): void => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true })
    writeFileSync(join(dir, rel), body)
  }
  for (const id of [A, B]) {
    put(`caption-bake/${id}/00000.png`)
    put(`caption-bake/${id}/captions.txt`)
    put(`titles/${exportKey(id, 0)}.png`)
    put(`titles/${exportKey(id, 4)}.seq/00000.png`)
  }
  // The edit's own cards, beta.1's export cards (a clip id can end in -export), a long id's hashed card,
  // a name that is nearly an export's, and a folder in caption-bake that is not an id.
  put('titles/clip-1.png')
  put('titles/clip-1.seq/00000.png')
  put('titles/text-mo3x2k-export.png')
  put(`titles/h-${'a'.repeat(40)}.png`)
  put(`titles/e-${A}-0.txt`)
  // (Not an upper-case twin of A's: on the Mac's file system that is A's own file.)
  put(`titles/e-${A}-x.png`)
  put('caption-bake/notes/keep.txt')
  // Beside userData: what a climb out of the folders would reach.
  put(`../outside-${basename(dir)}/e-${A}-0.png`)
  return { dir, file: (rel) => join(dir, rel) }
}

const there = (path: string): boolean => existsSync(path)

describe('one export’s preparation goes, and only it', () => {
  it('removes its caption folder and its cards, and leaves the other export’s byte for byte', async () => {
    const { dir, file } = userData()
    const removed = await removePreparation(dir, A)
    expect(removed.sort()).toEqual([`caption-bake/${A}`, `titles/e-${A}-0.png`, `titles/e-${A}-4.seq`].sort())
    expect(there(file(`caption-bake/${A}`))).toBe(false)
    expect(there(file(`titles/e-${A}-0.png`))).toBe(false)
    expect(there(file(`titles/e-${A}-4.seq`))).toBe(false)
    // The other export, still rendering: every file it reads is there, unchanged.
    for (const rel of [`caption-bake/${B}/00000.png`, `caption-bake/${B}/captions.txt`, `titles/e-${B}-0.png`, `titles/e-${B}-4.seq/00000.png`]) {
      expect(readFileSync(file(rel), 'utf8'), rel).toBe(rel)
    }
  })

  it('never removes an edit’s own card, beta.1’s, a hashed one, a near name, or anything outside the folders', async () => {
    const { dir, file } = userData()
    await removePreparation(dir, A)
    for (const rel of [
      'titles/clip-1.png',
      'titles/clip-1.seq/00000.png',
      'titles/text-mo3x2k-export.png',
      `titles/h-${'a'.repeat(40)}.png`,
      `titles/e-${A}-0.txt`,
      `titles/e-${A}-x.png`,
      'caption-bake/notes/keep.txt',
      `../outside-${basename(dir)}/e-${A}-0.png`
    ]) {
      expect(there(file(rel)), rel).toBe(true)
    }
  })

  it('removes nothing for an id that is not of the export’s shape', async () => {
    const { dir } = userData()
    const before = readdirSync(join(dir, 'titles')).length + readdirSync(join(dir, 'caption-bake')).length
    for (const bad of ['../x', '..', 'CON', A.toUpperCase(), `${A}0`, A.slice(1), '', 'notes', null, 12]) {
      expect(await removePreparation(dir, bad), String(bad)).toEqual([])
    }
    expect(readdirSync(join(dir, 'titles')).length + readdirSync(join(dir, 'caption-bake')).length).toBe(before)
  })
})

describe('at render:start: every preparation no export holds', () => {
  it('removes the other ids’ and keeps those it is told to keep', async () => {
    const { dir, file } = userData()
    const removed = await removeOtherPreparations(dir, new Set([A]))
    expect(removed.sort()).toEqual([`caption-bake/${B}`, `titles/e-${B}-0.png`, `titles/e-${B}-4.seq`].sort())
    expect(there(file(`caption-bake/${A}/captions.txt`))).toBe(true)
    expect(there(file(`titles/e-${A}-4.seq/00000.png`))).toBe(true)
    expect(there(file('titles/clip-1.png'))).toBe(true)
    expect(there(file('titles/text-mo3x2k-export.png'))).toBe(true)
    expect(there(file('caption-bake/notes/keep.txt'))).toBe(true)
  })

  it('keeps this export’s own and the queued or running ones’, not the ended ones’', () => {
    const byJob = new Map([['j1', A], ['j2', B], ['j3', 'cccccccccccc'], ['j4', 'dddddddddddd']])
    const jobs: Pick<Job, 'id' | 'status'>[] = [
      { id: 'j1', status: 'running' },
      { id: 'j2', status: 'queued' },
      { id: 'j3', status: 'done' },
      { id: 'j4', status: 'failed' },
      { id: 'j5', status: 'running' }
    ]
    expect([...heldPreparations('eeeeeeeeeeee', jobs, byJob)].sort()).toEqual([A, B, 'eeeeeeeeeeee'].sort())
  })
})

describe('when an export ends', () => {
  it('its preparation goes on every ending, a failure and a queued cancel included, and once', () => {
    const byJob = new Map([['done', A], ['failed', B], ['cancelled', 'cccccccccccc'], ['queued', 'dddddddddddd'], ['running', 'eeeeeeeeeeee']])
    const jobs: Pick<Job, 'id' | 'status'>[] = (['done', 'failed', 'cancelled', 'queued', 'running'] as const).map((s) => ({ id: s, status: s }))
    expect(takeEnded(jobs, byJob).sort()).toEqual([A, B, 'cccccccccccc'].sort())
    expect([...byJob.keys()].sort()).toEqual(['queued', 'running'])
    // The listener hears every change: an ended job is taken once.
    expect(takeEnded(jobs, byJob)).toEqual([])
  })
})

describe('the launch sweep', () => {
  const WEEK = 7 * 24 * 60 * 60 * 1000
  const now = Date.now()
  const age = (path: string, ms: number): void => utimesSync(path, (now - ms) / 1000, (now - ms) / 1000)

  it('takes week-old preparations and beta.1’s shared caption files, and nothing of the edit’s', async () => {
    const { dir, file } = userData()
    // A's are old (a quit during its export); B's are fresh (another instance may be preparing it).
    for (const rel of [`caption-bake/${A}`, `titles/e-${A}-0.png`, `titles/e-${A}-4.seq`]) age(file(rel), WEEK + 60_000)
    // Everything that is not an export's preparation, old as well.
    for (const rel of ['titles/clip-1.png', 'titles/clip-1.seq', 'titles/text-mo3x2k-export.png', `titles/h-${'a'.repeat(40)}.png`, 'caption-bake/notes']) {
      age(file(rel), WEEK * 4)
    }
    // What beta.1 left at the top of the one folder it had, and a folder shaped like one of its files.
    writeFileSync(file('caption-bake/00000.png'), 'x')
    writeFileSync(file('caption-bake/00017.png'), 'x')
    writeFileSync(file('caption-bake/captions.txt'), 'x')
    mkdirSync(file('caption-bake/00001.png'))
    const removed = await sweepPreparations(dir, WEEK, now)
    expect(removed.sort()).toEqual(
      [`caption-bake/${A}`, `titles/e-${A}-0.png`, `titles/e-${A}-4.seq`, 'caption-bake/00000.png', 'caption-bake/00017.png', 'caption-bake/captions.txt'].sort()
    )
    for (const rel of [`caption-bake/${B}/00000.png`, `titles/e-${B}-0.png`, 'titles/clip-1.png', 'titles/clip-1.seq/00000.png', 'titles/text-mo3x2k-export.png', `titles/h-${'a'.repeat(40)}.png`, 'caption-bake/notes/keep.txt', 'caption-bake/00001.png']) {
      expect(there(file(rel)), rel).toBe(true)
    }
  })

  it('reads a userData with neither folder without complaint', async () => {
    expect(await sweepPreparations(join(root, 'nothing-here'), WEEK, now)).toEqual([])
    expect(await removeOtherPreparations(join(root, 'nothing-here'), new Set())).toEqual([])
  })
})

describe('the shapes', () => {
  it('an export id is 12 lowercase hex characters, and a fresh one is one', () => {
    for (let i = 0; i < 50; i++) expect(isExportId(newExportId())).toBe(true)
    expect(new Set(Array.from({ length: 50 }, newExportId)).size).toBe(50)
    for (const bad of ['../x', 'CON', A.toUpperCase(), `${A}0`, A.slice(1), '', `${A}\n`, null, 7]) expect(isExportId(bad), String(bad)).toBe(false)
  })

  it('a card’s key is of the title cache’s name shape, and its file is found by the removal’s', () => {
    expect(exportKey(A, 12)).toBe(`e-${A}-12`)
    expect(EXPORT_CARD_NAME.exec(`${exportKey(A, 12)}.png`)?.[1]).toBe(A)
    expect(EXPORT_CARD_NAME.exec(`${exportKey(A, 12)}.seq`)?.[1]).toBe(A)
    expect(EXPORT_CARD_NAME.test(`${exportKey(A, 12)}.png.bak`)).toBe(false)
  })
})

describe('each export’s caption pictures in a folder of its own (main/captions.ts)', () => {
  async function captions(): Promise<typeof import('../src/main/captions')> {
    process.env.FORGE_TEST_USERDATA = join(root, 'captions-user')
    return import('../src/main/captions')
  }

  it('writes A’s and B’s apart, and clearing B’s leaves A’s list and pictures where they were', async () => {
    const c = await captions()
    const a0 = await c.writeCaptionFrame(A, 0, Buffer.from('a0'))
    const aList = await c.writeCaptionList(A, `file '${a0}'\n`)
    const b0 = await c.writeCaptionFrame(B, 0, Buffer.from('b0'))
    await c.writeCaptionList(B, `file '${b0}'\n`)
    expect(basename(dirname(a0))).toBe(A)
    expect(basename(dirname(b0))).toBe(B)
    expect(resolve(dirname(dirname(a0)))).toBe(resolve(root, 'captions-user', 'userData', 'caption-bake'))
    expect(aList).toBe(c.captionListPath(A))
    await c.clearCaptionFrames(B)
    expect(there(b0)).toBe(false)
    expect(readFileSync(a0, 'utf8')).toBe('a0')
    expect(readFileSync(aList, 'utf8')).toBe(`file '${a0}'\n`)
  })

  it('refuses an id that is not of the export’s shape before it touches the disk', async () => {
    const c = await captions()
    const victim = join(root, 'captions-user', 'userData', 'victim')
    mkdirSync(victim, { recursive: true })
    writeFileSync(join(victim, 'keep.txt'), 'the person’s own')
    for (const bad of ['../victim', '..', 'CON', A.toUpperCase(), '', `${A}/..`]) {
      expect(() => c.captionBakeDir(bad), bad).toThrow()
      await expect(c.writeCaptionFrame(bad, 0, Buffer.from('x')), bad).rejects.toThrow()
      await expect(c.writeCaptionList(bad, 'x'), bad).rejects.toThrow()
      await expect(c.clearCaptionFrames(bad), bad).rejects.toThrow()
    }
    expect(readFileSync(join(victim, 'keep.txt'), 'utf8')).toBe('the person’s own')
    expect(there(join(root, 'captions-user', 'userData', '00000.png'))).toBe(false)
  })
})

describe('the wiring in main/ipc.ts', () => {
  const ipc = readFileSync(resolve(__dirname, '../src/main/ipc.ts'), 'utf8')
  const count = (pattern: RegExp): number => [...ipc.matchAll(pattern)].length
  const start = ipc.slice(ipc.indexOf("ipcMain.handle('render:start'"), ipc.indexOf("ipcMain.handle('render:encoders'"))
  const LISTENS = "\n  queue.on('changed', (jobs: Job[]) => {"
  const listener = ipc.slice(ipc.indexOf(LISTENS), ipc.indexOf("downloads.on('changed'"))

  it('anchors once each', () => {
    expect(count(/ipcMain\.handle\('render:start'/g)).toBe(1)
    // The export queue's own listener (reframe's and the helper's queues have theirs).
    expect(ipc.split(LISTENS)).toHaveLength(2)
    expect(start.length).toBeGreaterThan(200)
    expect(listener.length).toBeGreaterThan(100)
  })

  it('registers each export’s id when it is queued, and removes it on EVERY ending, outside the failed-keeps-its-.ass rule', () => {
    expect(count(/preparations\.set\(/g)).toBe(1)
    const add = start.slice(start.indexOf('return queue.add('))
    expect(add).toContain('preparations.set(id, request.exportId)')
    expect(count(/takeEnded\(/g)).toBe(1)
    const at = listener.indexOf('for (const exportId of takeEnded(jobs, preparations)) void removePreparation(app.getPath(\'userData\'), exportId)')
    expect(at).toBeGreaterThan(-1)
    // After the loop whose cleanup only done and cancelled release: not inside it.
    expect(at).toBeGreaterThan(listener.lastIndexOf('if (releasesTemporaries(job.status)) void cleanup()'))
    // Outside the loop whose `if (cleanup)` runs only when a .ass was made: every brace it opened is closed before it.
    const before = listener.slice(listener.indexOf('for (const job of jobs)'), at)
    expect(before).not.toContain('removePreparation')
    expect([...before.matchAll(/\{/g)].length).toBe([...before.matchAll(/\}/g)].length)
  })

  it('checks the id and the caption list first, sweeps the preparations no export holds, and releases a refused one’s', () => {
    expect([...start.matchAll(/isExportId\(request\.exportId\)/g)]).toHaveLength(1)
    const idCheck = start.indexOf('if (!isExportId(request.exportId)) throw new Error(SOMETHING_WENT_WRONG)')
    const listCheck = start.indexOf('request.captionOverlay.listPath !== captionListPath(request.exportId)) throw new Error(SOMETHING_WENT_WRONG)')
    const sweep = start.indexOf("await removeOtherPreparations(app.getPath('userData'), heldPreparations(request.exportId, queue.list(), preparations))")
    expect(idCheck).toBeGreaterThan(-1)
    expect(listCheck).toBeGreaterThan(idCheck)
    expect(sweep).toBeGreaterThan(listCheck)
    expect(sweep).toBeLessThan(start.indexOf('captionsForExport('))
    const refused = start.slice(start.indexOf('if (outputInUse('), start.indexOf('return queue.add('))
    expect(refused).toContain("await removePreparation(app.getPath('userData'), request.exportId)")
    expect(refused.indexOf('removePreparation')).toBeLessThan(refused.indexOf('throw new Error(PLAIN_EXPORT_NAME_IN_USE)'))
  })

  it('the caption channels check the id before they write', () => {
    for (const channel of ['captions:frame', 'captions:list', 'captions:clearFrames']) {
      expect(count(new RegExp(`ipcMain\\.handle\\('${channel}'`, 'g')), channel).toBe(1)
      const at = ipc.indexOf(`ipcMain.handle('${channel}'`)
      const body = ipc.slice(at, ipc.indexOf('\n  })', at))
      expect(body.indexOf('if (!isExportId(exportId)) throw new Error(SOMETHING_WENT_WRONG)'), channel).toBeGreaterThan(-1)
    }
  })

  it('sweeps at launch, beside the temporaries’ sweep', () => {
    expect(count(/void sweepPreparations\(app\.getPath\('userData'\), 7 \* 24 \* 60 \* 60 \* 1000\)/g)).toBe(1)
  })
})
