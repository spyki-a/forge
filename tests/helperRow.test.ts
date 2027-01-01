import { describe, expect, it } from 'vitest'
import { formatBytes } from '@shared/assets/pack'
import {
  PLAIN_HELPER_DAMAGED,
  PLAIN_HELPER_INSTALL_FAILED,
  PLAIN_HELPER_NEEDS_UPDATE,
  PLAIN_HELPER_NOT_INSTALLED,
  PLAIN_HELPER_NO_START,
  PLAIN_HELPER_PART_MISSING,
  PLAIN_HELPER_STOPPED
} from '@shared/errorText'
import { SPEECH_MODELS, speechModelLabel, speechModelPin, type SpeechModelName, type SpeechModelStatus } from '@shared/asr/speechModel'
import { HELPER_PACK } from '@shared/sidecar/packManifest'
import { packBytes, packHosts } from '@shared/sidecar/pack'
import { HELPER_PYTHON_MISSING, HELPER_RECEIPT_UNREADABLE } from '@shared/sidecar/helperPython'
import { SIDECAR_METHODS, type HelloResult, type ModelStatus } from '@shared/sidecar/protocol'
import { SELFTEST_GROUP_NAMES, VCRUNTIME_SENTENCE, degradedBySelftest, helperFeatureCount } from '@shared/sidecar/selftest'
import { helperCan } from '@shared/sidecar/helperCan'
import { HELPER_PRESET, HELPER_REPAIRED_ELSEWHERE } from '@shared/sidecar/install'
import { HELPER_BLOCKED_BY_POLICY, type PackOffer, type SidecarStatus } from '@shared/sidecar/status'
import type { Job } from '@shared/types'
import {
  INSTEAD_OF_FORGE_PYTHON,
  JOB_IN_EXPORT,
  JOB_STARTING,
  JOB_WAITING,
  OLD_PACK_UNUSED,
  ROW_WORDS,
  helperJobFrom,
  helperParts,
  helperRow,
  hostsSentence,
  packFactsFor,
  saidAtTheRow,
  speechModelLines,
  transcribeGate,
  type HelperJob,
  type HelperRow,
  type PackFacts
} from '@shared/sidecar/row'

/*
 * The AI helper's Settings row, state by state (docs/CLIPS.md §3a.4's table,
 * §16.41/42/46/47/51), and the header's dot, which is the same reading.
 *
 * Every size is computed here from the fixture's own offer or the manifest,
 * never written down: the pack's bytes change whenever its lock does. The
 * offers use odd byte counts so a size written into the row by hand cannot
 * pass by coincidence.
 */

const WIN = HELPER_PACK.platforms['win32-x64']
const PACK: PackFacts = packFactsFor(HELPER_PACK, 'Win32')
const HOSTS = packHosts(WIN)

const offer = (over: Partial<Extract<PackOffer, { supported: true }>> = {}): Extract<PackOffer, { supported: true }> => ({
  supported: true,
  kind: 'install',
  bytes: 213_456_789,
  bytesOnDisk: 731_234_567,
  hosts: HOSTS,
  ...over
})

const hello = (capabilities: readonly string[], degraded: Record<string, string> = {}): HelloResult => ({
  protocolVersion: 1,
  python: '3.14.8',
  platform: 'Windows-AMD64',
  capabilities: [...capabilities],
  degraded,
  executable: 'C:\\Users\\a\\AppData\\Roaming\\Forge\\python\\1\\python\\python.exe',
  prefix: 'C:\\Users\\a\\AppData\\Roaming\\Forge\\python\\1\\python',
  path: []
})

const allOk = (): Record<string, string> => Object.fromEntries(SELFTEST_GROUP_NAMES.map((g) => [g, 'ok']))
const packSource = { kind: 'pack', pack: 1, root: 'C:\\Users\\a\\AppData\\Roaming\\Forge\\python\\1' } as const
const envSource = { kind: 'env', python: 'C:\\Python312\\python.exe' } as const
const venvSource = { kind: 'venv', python: '/repo/sidecar/.venv/bin/python' } as const

const readyPack = (over: Partial<Extract<SidecarStatus, { state: 'ready' }>> = {}): SidecarStatus => ({
  state: 'ready',
  hello: hello(PACK.expects),
  source: packSource,
  selftest: allOk(),
  ...over
})

const row = (status: SidecarStatus | null, job: HelperJob | null = null, pack: PackFacts = PACK): HelperRow => helperRow({ status, pack, job })
const kinds = (r: HelperRow): string[] => r.actions.map((a) => a.kind)
const labelOf = (r: HelperRow, kind: string): string | undefined => r.actions.find((a) => a.kind === kind)?.label
const downloadsOf = (r: HelperRow, kind: string): string | undefined => r.actions.find((a) => a.kind === kind)?.downloads

/** The words a row puts on screen, every one of them. */
const wordsOf = (r: HelperRow): string[] => [r.word, r.line ?? '', r.title ?? '', ...(r.detail ?? []), ...r.actions.flatMap((a) => [a.label, a.disabled ?? '', a.downloads ?? ''])]

/** The plan's hosts sentence for the real manifest (§3a.4's table, §16.40 (a)), the size the offer's. */
const PLAN_HOSTS = (bytesOnDisk: number): string =>
  `Uses about ${formatBytes(bytesOnDisk)} on disk. Downloads from github.com (and the host it redirects to, today release-assets.githubusercontent.com) and files.pythonhosted.org. Its own Python; any Python on this machine is left alone.`

describe('Not installed', () => {
  const r = row({ state: 'absent', offer: offer() })

  it('is grey, never red: every tester’s first state, not a fault', () => {
    expect(r.word).toBe(ROW_WORDS.notInstalled)
    expect(r.dot).toBe('grey')
  })

  it('offers Install with the offer’s size on the button, through formatBytes', () => {
    expect(r.actions).toMatchObject([{ kind: 'install', label: `Install the AI helper · ${formatBytes(213_456_789)}` }])
    // Another offer, another size: nothing on the button is fixed.
    expect(labelOf(row({ state: 'absent', offer: offer({ bytes: 178_190_592 }) }), 'install')).toBe(`Install the AI helper · ${formatBytes(178_190_592)}`)
  })

  it('has, for the button’s title, the size on disk and every host a restricted network must allow, and no sentence in sight', () => {
    expect(downloadsOf(r, 'install')).toBe(PLAN_HOSTS(731_234_567))
    for (const host of HOSTS) expect(downloadsOf(r, 'install')).toContain(host)
    expect(r.detail).toBeUndefined()
  })

  it('says what is left after a cancel, and the whole size when nothing is', () => {
    const part = row({ state: 'absent', offer: offer({ bytesLeft: 125_829_120 }) })
    expect(labelOf(part, 'install')).toBe(`Install the AI helper · ${formatBytes(125_829_120)} left`)
    expect(part.dot).toBe('grey')
    expect(labelOf(row({ state: 'absent', offer: offer({ bytesLeft: 213_456_789 }) }), 'install')).toBe(`Install the AI helper · ${formatBytes(213_456_789)}`)
    // After a pack that did not start, everything is verified on disk (§3a.3's built note).
    expect(labelOf(row({ state: 'absent', offer: offer({ bytesLeft: 0 }) }), 'install')).toBe(`Install the AI helper · ${formatBytes(0)} left`)
  })
})

describe('Installing', () => {
  it('reads the job list’s stage, grey, every press waiting for it with its reason, and no second cancel', () => {
    const job: HelperJob = { kind: 'install', stage: 'downloading · 31 of 205 MB · 4.2 MB/s' }
    const r = row({ state: 'absent', offer: offer() }, job)
    expect(r.word).toBe(ROW_WORDS.installing)
    expect(r.line).toBe('downloading · 31 of 205 MB · 4.2 MB/s')
    expect(r.dot).toBe('grey')
    expect(r.detail).toEqual([JOB_IN_EXPORT])
    expect(r.actions.length).toBeGreaterThan(0)
    for (const action of r.actions) expect(action.disabled).toContain('Installing the AI helper')
  })

  it('names a Repair and an Update as themselves, over a running helper too', () => {
    const repairing = row(readyPack(), { kind: 'repair', stage: 'checking space' })
    expect(repairing.word).toBe(ROW_WORDS.repairing)
    expect(repairing.dot).toBe('grey')
    expect(kinds(repairing)).toEqual(['repair', 'remove'])
    for (const action of repairing.actions) expect(action.disabled).toContain('Repairing the AI helper')
    expect(row({ state: 'absent', offer: offer({ kind: 'update' }) }, { kind: 'update', stage: JOB_WAITING }).word).toBe(ROW_WORDS.updating)
  })

  it('reads the installing status itself when no job is listed', () => {
    const r = row({ state: 'installing', stage: 'Installing the libraries' })
    expect([r.word, r.line, r.dot]).toEqual([ROW_WORDS.installing, 'Installing the libraries', 'grey'])
    expect(r.actions).toEqual([])
  })

  it('takes the job from the list: presetId helper, running before queued, its kind from params', () => {
    const job = (over: Partial<Job>): Pick<Job, 'presetId' | 'status' | 'speed' | 'params'> => ({ presetId: HELPER_PRESET, status: 'running', speed: null, params: {}, ...over })
    expect(helperJobFrom([])).toBeNull()
    expect(helperJobFrom([job({ presetId: 'render', status: 'running', speed: '2.1x' })])).toBeNull()
    expect(helperJobFrom([job({ status: 'done' }), job({ status: 'failed' }), job({ status: 'cancelled' })])).toBeNull()
    expect(helperJobFrom([job({ status: 'queued', params: { kind: 'update' } }), job({ status: 'running', speed: 'unpacking Python', params: { kind: 'repair' } })])).toEqual({ kind: 'repair', stage: 'unpacking Python' })
    expect(helperJobFrom([job({ status: 'queued' })])).toEqual({ kind: 'install', stage: JOB_WAITING })
    expect(helperJobFrom([job({ status: 'running', speed: null })])).toEqual({ kind: 'install', stage: JOB_STARTING })
  })
})

describe('Running, from the pack', () => {
  it('is green with every expected method, every group ok and nothing outside the pack: its size, Repair and Remove, and on the title what runs', () => {
    const r = row(readyPack())
    expect(r.word).toBe(ROW_WORDS.running)
    expect(r.dot).toBe('green')
    expect([r.line, r.title, r.detail]).toEqual([formatBytes(PACK.bytesOnDisk), 'Python 3.14.8 · pack 1', undefined])
    expect(r.actions).toEqual([
      { kind: 'repair', label: `Repair · ${formatBytes(packBytes(WIN))}`, downloads: PLAN_HOSTS(PACK.bytesOnDisk) },
      { kind: 'remove', label: 'Remove' }
    ])
  })

  it('takes Repair’s size and the size on disk from the facts it is given, never a number of its own', () => {
    const facts: PackFacts = { ...PACK, bytes: 99_999_999, bytesOnDisk: 1_234_567_890 }
    const r = row(readyPack(), null, facts)
    expect(labelOf(r, 'repair')).toBe(`Repair · ${formatBytes(99_999_999)}`)
    expect(r.line).toBe(formatBytes(1_234_567_890))
    expect(downloadsOf(r, 'repair')).toBe(PLAN_HOSTS(1_234_567_890))
  })

  it('names what a Repair still fetches after one was cancelled beside it: the manifest’s bytes less the downloads it kept', () => {
    // An odd number, so no size written into the row by hand passes by coincidence.
    const left = 77_123_457
    expect(labelOf(row(readyPack({ bytesLeft: left })), 'repair')).toBe(`Repair · ${formatBytes(left)}`)
    expect(formatBytes(left)).not.toBe(formatBytes(PACK.bytes))
    // Short of a feature, or with an integrity problem, the same number.
    const short = readyPack({ bytesLeft: left, hello: hello(PACK.expects, { [SIDECAR_METHODS.faces]: 'x' }) })
    expect(labelOf(row(short), 'repair')).toBe(`Repair · ${formatBytes(left)}`)
    expect(labelOf(row(readyPack({ bytesLeft: left, integrity: ['p'] })), 'repair')).toBe(`Repair · ${formatBytes(left)}`)
    // A pack that will not start, the same.
    expect(labelOf(row({ state: 'failed', error: HELPER_BLOCKED_BY_POLICY, source: packSource, bytesLeft: left }), 'repair')).toBe(`Repair · ${formatBytes(left)}`)
    // Nothing kept, or a number that is no remainder: the whole pack.
    for (const odd of [undefined, PACK.bytes, PACK.bytes + 1, -1, Number.NaN]) {
      expect(labelOf(row(readyPack({ bytesLeft: odd })), 'repair'), String(odd)).toBe(`Repair · ${formatBytes(PACK.bytes)}`)
    }
  })

  it('is grey with a degraded expected method: "N of <expects> helper features", the reason, Check again and Repair', () => {
    const r = row(readyPack({ hello: hello(PACK.expects, { [SIDECAR_METHODS.faces]: 'No module named mediapipe' }) }))
    expect(r.dot).toBe('grey')
    expect(r.line).toBe(`${PACK.expects.length - 1} of ${PACK.expects.length} helper features · No module named mediapipe`)
    expect(kinds(r)).toEqual(['checkAgain', 'repair', 'remove'])
    expect(labelOf(r, 'repair')).toBe(`Repair · ${formatBytes(PACK.bytes)}`)
  })

  it('counts out of the manifest’s expects, never a number of its own', () => {
    const three: PackFacts = { ...PACK, expects: [SIDECAR_METHODS.transcribe, SIDECAR_METHODS.beats, SIDECAR_METHODS.faces] }
    const r = row(readyPack({ hello: hello([SIDECAR_METHODS.transcribe, SIDECAR_METHODS.beats]) }), null, three)
    expect(r.line).toBe(`2 of 3 helper features · the AI helper has no ${SIDECAR_METHODS.faces}`)
  })

  it('names the Visual C++ runtime when a group failed for it: its head on the line, the sentence with Microsoft’s link under it', () => {
    const reason = `beats ${VCRUNTIME_SENTENCE}`
    // As main merges it (service.ts readyStatus): the group's methods degraded, the record carried.
    const r = row(readyPack({ hello: hello(PACK.expects, { [SIDECAR_METHODS.beats]: reason }), selftest: { ...allOk(), beats: reason } }))
    expect(r.dot).toBe('grey')
    expect(r.line).toBe(`${PACK.expects.length - 1} of ${PACK.expects.length} helper features · beats needs Microsoft's Visual C++ runtime`)
    expect(r.detail).toEqual([reason])
    expect(r.detail![0]).toContain('https://aka.ms/vs/17/release/vc_redist.x64.exe')
    expect(kinds(r)).toContain('checkAgain')
    expect(kinds(r)).toContain('repair')
  })

  it('is grey when a group with no method of its own failed, though every method counts', () => {
    const r = row(readyPack({ selftest: { ...allOk(), sklearn: 'sklearn failed: DLL load failed' } }))
    expect(r.line).toBe(`${PACK.expects.length} of ${PACK.expects.length} helper features · sklearn failed: DLL load failed`)
    expect(r.dot).toBe('grey')
    expect(kinds(r)).toContain('checkAgain')
  })

  it('takes both of asr’s methods out with a failed asr group: Transcribe and the speech model’s press stand on one import', () => {
    const reason = 'asr failed: ImportError: DLL load failed while importing _ext'
    // As main merges it (service.ts readyStatus): every method of the failed group degraded, the record carried.
    const merged = { ...degradedBySelftest({ ...allOk(), asr: reason }) }
    expect(Object.keys(merged).sort()).toEqual([SIDECAR_METHODS.asrModel, SIDECAR_METHODS.transcribe].sort())
    const status = readyPack({ hello: hello(PACK.expects, merged), selftest: { ...allOk(), asr: reason } })
    expect(PACK.expects).toEqual(expect.arrayContaining([SIDECAR_METHODS.transcribe, SIDECAR_METHODS.asrModel]))
    expect(row(status).line).toBe(`${PACK.expects.length - 2} of ${PACK.expects.length} helper features · ${reason}`)
    // The record alone, before any merge, counts the same: the row and the dot never read one method as working.
    expect(helperFeatureCount(PACK.expects, hello(PACK.expects), { ...allOk(), asr: reason })).toEqual({ ok: PACK.expects.length - 2, total: PACK.expects.length })
    expect(helperCan(status, SIDECAR_METHODS.transcribe)).toBe(false)
    expect(helperCan(status, SIDECAR_METHODS.asrModel)).toBe(false)
  })

  it('reads integrity problems as not green: the first on the line, each one under it, and Repair (§16.51)', () => {
    const integrity = [
      "the AI helper's Python path reaches outside its folder: C:\\Users\\a\\AppData\\Roaming\\Python\\Python314\\site-packages",
      'the AI helper runs Python 3.14.7, not 3.14.8'
    ]
    const r = row(readyPack({ integrity }))
    expect(r.word).toBe(ROW_WORDS.running)
    expect(r.dot).toBe('grey')
    expect(r.line).toBe(`${PACK.expects.length} of ${PACK.expects.length} helper features · ${integrity[0]}`)
    expect(r.detail).toEqual(integrity)
    expect(kinds(r)).toContain('repair')
    // An empty list is a pack as it should be.
    expect(row(readyPack({ integrity: [] })).dot).toBe('green')
  })
})

describe('Running, from somewhere else', () => {
  it('a bare hello on FORGE_PYTHON is never green: the process is up and can do nothing', () => {
    const r = row({ state: 'ready', hello: hello([]), source: envSource })
    expect(r.dot).toBe('grey')
    expect([r.line, r.title]).toEqual([`0 of ${PACK.expects.length} helper features`, 'from FORGE_PYTHON C:\\Python312\\python.exe'])
    // Install stays (§16.42 (b)): in an installed app the pack comes first.
    expect(r.actions).toEqual([{ kind: 'install', label: `Install the AI helper · ${formatBytes(PACK.bytes)}`, downloads: `${INSTEAD_OF_FORGE_PYTHON} ${PLAN_HOSTS(PACK.bytesOnDisk)}` }])
  })

  it('FORGE_PYTHON with every expected method is green, and still offers the Install that replaces it', () => {
    const r = row({ state: 'ready', hello: hello(PACK.expects), source: envSource })
    expect(r.dot).toBe('green')
    expect([r.line, r.title]).toEqual([undefined, 'from FORGE_PYTHON C:\\Python312\\python.exe'])
    expect(kinds(r)).toEqual(['install'])
    expect(downloadsOf(r, 'install')).toContain(PLAN_HOSTS(PACK.bytesOnDisk))
  })

  it('the development venv has no presses, and is green only with every method', () => {
    const full = row({ state: 'ready', hello: hello(PACK.expects), source: venvSource })
    expect([full.word, full.line, full.title, full.dot]).toEqual([ROW_WORDS.running, undefined, 'development venv', 'green'])
    expect(full.actions).toEqual([])
    const short = row({ state: 'ready', hello: hello(PACK.expects.slice(1)), source: venvSource })
    expect(short.dot).toBe('grey')
    expect([short.line, short.title]).toEqual([`${PACK.expects.length - 1} of ${PACK.expects.length} helper features`, 'development venv'])
    expect(short.actions).toEqual([])
  })
})

describe('Update, Not running, Not available', () => {
  it('an older pack on disk reads Update with its size, grey, and what the old one needs', () => {
    const r = row({ state: 'absent', offer: offer({ kind: 'update', bytesLeft: 52_428_800 }) })
    expect(r.word).toBe(ROW_WORDS.needsUpdate)
    expect(r.dot).toBe('grey')
    expect(r.actions).toEqual([{ kind: 'update', label: `Update the AI helper · ${formatBytes(52_428_800)}`, downloads: PLAN_HOSTS(731_234_567) }])
    expect(r.detail).toEqual([OLD_PACK_UNUSED])
  })

  it('a damaged pack is red and offers Repair with its size, never an Install over it', () => {
    for (const reason of [HELPER_PYTHON_MISSING, HELPER_RECEIPT_UNREADABLE]) {
      const r = row({ state: 'damaged', reason, offer: offer({ kind: 'repair' }) })
      expect([r.word, r.dot, r.line]).toEqual([ROW_WORDS.notRunning, 'red', reason])
      expect(r.actions[0]).toEqual({ kind: 'repair', label: `Repair · ${formatBytes(213_456_789)}`, downloads: PLAN_HOSTS(731_234_567) })
      expect(kinds(r)).not.toContain('install')
    }
  })

  it('a pack that will not start is red with main’s sentence, Repair first; FORGE_PYTHON’s gets Install; a dev rung, nothing', () => {
    const pack = row({ state: 'failed', error: HELPER_BLOCKED_BY_POLICY, source: packSource })
    expect([pack.word, pack.dot, pack.line]).toEqual([ROW_WORDS.notRunning, 'red', HELPER_BLOCKED_BY_POLICY])
    expect(pack.actions[0]).toEqual({ kind: 'repair', label: `Repair · ${formatBytes(PACK.bytes)}`, downloads: PLAN_HOSTS(PACK.bytesOnDisk) })
    const env = row({ state: 'failed', error: 'The AI helper stopped (code 9009)', source: envSource })
    expect(env.dot).toBe('red')
    expect(kinds(env)).toEqual(['install'])
    expect(row({ state: 'failed', error: 'x', source: venvSource }).actions).toEqual([])
    // A status that names no rung (the harness bridge's) still reads, with nothing to press.
    const bare = row({ state: 'failed', error: 'harness: no helper' } as unknown as SidecarStatus)
    expect([bare.word, bare.dot, bare.line, bare.actions]).toEqual([ROW_WORDS.notRunning, 'red', 'harness: no helper', []])
  })

  it('a failure’s line is in plain words: no exit code, no folder (R2 item 5)', () => {
    const code = row({ state: 'failed', error: 'The AI helper stopped (code 9009)', source: envSource })
    expect(code.line).toBe('The AI helper could not start. Press Install to try again.')
    const spawn = row({ state: 'failed', error: 'Could not start the AI helper: spawn /Users/someone/forge/.venv/bin/python3 ENOENT', source: venvSource })
    expect(spawn.line).toBe('The AI helper could not start.')
    expect(row({ state: 'failed', error: 'The AI helper stopped (signal SIGKILL)', source: packSource }).line).toBe('The AI helper stopped unexpectedly. Press Repair to fix it.')
  })

  it('a pack another Forge window holds is grey and offers nothing: every press would be refused (§16.53)', () => {
    const r = row({ state: 'failed', error: HELPER_REPAIRED_ELSEWHERE, source: packSource })
    expect([r.word, r.dot, r.line, r.actions]).toEqual([ROW_WORDS.notRunning, 'grey', HELPER_REPAIRED_ELSEWHERE, []])
  })

  it('a machine with no pack says why, grey, with no button', () => {
    const r = row({ state: 'absent', offer: { supported: false, reason: 'The AI helper needs macOS 14 or later' } })
    expect([r.word, r.line, r.dot]).toEqual([ROW_WORDS.unavailable, 'The AI helper needs macOS 14 or later', 'grey'])
    expect(r.actions).toEqual([])
  })

  it('reads Starting, grey, before main answers and while a helper starts', () => {
    expect([row(null).word, row(null).dot]).toEqual([ROW_WORDS.starting, 'grey'])
    const starting = row({ state: 'starting', source: packSource })
    expect([starting.word, starting.dot, starting.line, starting.title]).toEqual([ROW_WORDS.starting, 'grey', undefined, 'installed by the app · pack 1'])
  })
})

describe('the parts with no press of their own on the page', () => {
  it('each has its size, and that it is there or comes on first use; one main has not answered for has no line', () => {
    expect(helperParts({ present: true, bytes: 59_074_342 }, { present: false, bytes: 1_083_786 }, { present: false, bytes: 249_537 })).toEqual([
      'Voice splitter · 59 MB · installed',
      'Face finder · 1.1 MB · on first use',
      'Person finder · 0.2 MB · on first use'
    ])
    expect(helperParts({ present: false, bytes: 59_074_342 }, null, null)).toEqual(['Voice splitter · 59 MB · on first use'])
    expect(helperParts(null, null, { present: true, bytes: 249_537 })).toEqual(['Person finder · 0.2 MB · installed'])
    expect(helperParts(null, null, null)).toEqual([])
  })
})

describe('a sentence said at the row itself (N26)', () => {
  const at = (...kinds: string[]) => kinds.map((kind) => ({ kind }) as never)

  it('names the press there instead of the way to Settings, or says nothing of one when there is none', () => {
    expect(saidAtTheRow(PLAIN_HELPER_NO_START, at('repair', 'remove'))).toBe('The AI helper could not start. Press Repair to fix it.')
    expect(saidAtTheRow(PLAIN_HELPER_NO_START, at('update'))).toBe('The AI helper could not start. Press Update to fix it.')
    expect(saidAtTheRow(PLAIN_HELPER_NO_START, at('install'))).toBe('The AI helper could not start. Press Install to try again.')
    expect(saidAtTheRow(PLAIN_HELPER_NO_START, [])).toBe('The AI helper could not start.')
    expect(saidAtTheRow(HELPER_BLOCKED_BY_POLICY, at('repair'))).toBe(HELPER_BLOCKED_BY_POLICY)
  })

  it('no sentence of the app about the helper is left sending the person where they are, and none is emptied', () => {
    const all = [PLAIN_HELPER_NO_START, PLAIN_HELPER_STOPPED, PLAIN_HELPER_PART_MISSING, PLAIN_HELPER_NOT_INSTALLED, PLAIN_HELPER_NEEDS_UPDATE, PLAIN_HELPER_DAMAGED, PLAIN_HELPER_INSTALL_FAILED]
    for (const sentence of all) {
      const said = saidAtTheRow(sentence, at('repair'))
      expect(said).not.toMatch(/\bin Settings\b/)
      expect(said).toMatch(/^\w.{10,}\. Press Repair to fix it\.$/)
    }
  })
})

describe('the words', () => {
  it('say "AI helper", never the code’s name for it, in every state', () => {
    const all: (SidecarStatus | null)[] = [
      null,
      { state: 'absent', offer: offer() },
      { state: 'absent', offer: offer({ kind: 'update' }) },
      { state: 'absent', offer: { supported: false, reason: 'The AI helper is not available on Windows on Arm yet' } },
      { state: 'damaged', reason: HELPER_PYTHON_MISSING, offer: offer({ kind: 'repair' }) },
      { state: 'installing', stage: 'Downloading' },
      { state: 'starting', source: packSource },
      readyPack(),
      readyPack({ selftest: { ...allOk(), beats: `beats ${VCRUNTIME_SENTENCE}` } }),
      { state: 'ready', hello: hello([]), source: envSource },
      { state: 'failed', error: 'The AI helper keeps crashing and has been stopped', source: packSource }
    ]
    for (const status of all) {
      for (const job of [null, { kind: 'repair' as const, stage: 'checking the AI helper' }]) {
        for (const text of wordsOf(row(status, job))) expect(text.toLowerCase()).not.toContain('sidecar')
      }
    }
  })

  it('build the hosts sentence from the hosts, the redirect named beside github.com', () => {
    expect(hostsSentence(1024 * 1024 * 700, HOSTS)).toBe(PLAN_HOSTS(1024 * 1024 * 700))
    expect(hostsSentence(1, ['files.pythonhosted.org'])).toBe(
      `Uses about ${formatBytes(1)} on disk. Downloads from files.pythonhosted.org. Its own Python; any Python on this machine is left alone.`
    )
  })

  it('say where it comes from on every press that downloads, and on no other', () => {
    const states: SidecarStatus[] = [
      { state: 'absent', offer: offer() },
      { state: 'absent', offer: offer({ kind: 'update' }) },
      { state: 'absent', offer: offer({ kind: 'repair' }) },
      { state: 'damaged', reason: HELPER_PYTHON_MISSING, offer: offer({ kind: 'repair' }) },
      readyPack(),
      readyPack({ integrity: ['p'] }),
      readyPack({ selftest: { ...allOk(), beats: 'x' } }),
      { state: 'ready', hello: hello([]), source: envSource },
      { state: 'failed', error: 'x', source: packSource },
      { state: 'failed', error: 'x', source: envSource }
    ]
    for (const status of states) {
      for (const { kind, downloads } of row(status).actions) expect([kind, downloads?.includes('files.pythonhosted.org') ?? false]).toEqual([kind, kind !== 'remove' && kind !== 'checkAgain'])
    }
  })

  it('pick this window’s pack by its platform', () => {
    expect(packFactsFor(HELPER_PACK, 'Win32').bytes).toBe(packBytes(WIN))
    expect(packFactsFor(HELPER_PACK, 'MacIntel').bytes).toBe(packBytes(HELPER_PACK.platforms['darwin-arm64']))
    expect(packFactsFor(HELPER_PACK, 'MacIntel').expects).toEqual(HELPER_PACK.platforms['darwin-arm64'].expects)
  })
})

describe('the speech model', () => {
  const SPEECH: ModelStatus = { present: false, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co' }

  const of = (model: SpeechModelName, present: boolean): SpeechModelStatus => ({ ...SPEECH, present, bytes: speechModelPin(model).bytes, model })
  const line = (lines: ReturnType<typeof speechModelLines>, model: SpeechModelName) => lines?.find((l) => l.name === model)

  it('lists the three in order, each with its label, size and a hint of one word, and marks the chosen one only', () => {
    const lines = speechModelLines({ small: of('small', true), medium: of('medium', false), 'large-v3': of('large-v3', false) }, 'medium', true, null)
    expect(lines?.map((l) => [l.name, l.label, l.hint])).toEqual([
      ['small', 'Small', 'fastest'],
      ['medium', 'Medium', 'balanced'],
      ['large-v3', 'Large', 'best']
    ])
    // That the best is also the slowest is on the word's title.
    expect(line(lines, 'large-v3')?.about).toBe('The most accurate, and the slowest')
    expect(lines?.map((l) => l.size)).toEqual([formatBytes(486_212_372), formatBytes(1_530_571_735), formatBytes(3_090_835_702)])
    expect(lines?.filter((l) => l.chosen).map((l) => l.name)).toEqual(['medium'])
  })

  it('says each one is there, or offers its own sized press, or nothing before main has answered for it', () => {
    const lines = speechModelLines({ small: of('small', true), 'large-v3': of('large-v3', false) }, 'small', true, null)
    expect(line(lines, 'small')).toMatchObject({ state: 'present' })
    expect(line(lines, 'small')?.get).toBeUndefined()
    // Each press is sized from ITS model's answer: Large's 2.9 GB, never the chosen Small's 464 MB.
    expect(line(lines, 'large-v3')).toMatchObject({ state: 'absent', get: speechModelLabel({ bytes: 3_090_835_702 }) })
    expect(line(lines, 'large-v3')?.busy).toBeUndefined()
    expect(line(lines, 'medium')).toMatchObject({ state: 'unknown', size: formatBytes(speechModelPin('medium').bytes) })
    expect(line(lines, 'medium')?.get).toBeUndefined()
  })

  it('puts a fetch on the line of the model being fetched, whatever is chosen, and greys the other presses', () => {
    const models = { small: of('small', true), medium: of('medium', false), 'large-v3': of('large-v3', false) }
    const lines = speechModelLines(models, 'small', true, { progress: 0.42, model: 'medium' })
    expect(line(lines, 'medium')).toMatchObject({ state: 'fetching', progress: 'Getting the speech model… 42%' })
    expect(line(lines, 'medium')?.get).toBeUndefined()
    expect(line(lines, 'large-v3')).toMatchObject({ state: 'absent', get: speechModelLabel(models['large-v3']), busy: true })
    expect(line(lines, 'small')).toMatchObject({ state: 'present', chosen: true })
    expect(line(speechModelLines(models, 'small', true, { progress: null, model: 'large-v3' }), 'large-v3')?.progress).toBe('Getting the speech model…')
  })

  it('is nothing while the helper cannot transcribe', () => {
    expect(speechModelLines({ small: of('small', false) }, 'small', false, null)).toBeNull()
    expect(SPEECH_MODELS).toHaveLength(3)
  })

  it('gates Transcribe by asr.transcribe and the model on disk', () => {
    const can: SidecarStatus = { state: 'ready', hello: hello([SIDECAR_METHODS.transcribe]), source: envSource }
    expect(transcribeGate(can, { present: true })).toBe('ready')
    expect(transcribeGate(can, { present: false })).toBe('no-model')
    expect(transcribeGate(can, null)).toBe('no-model')
    expect(transcribeGate({ state: 'ready', hello: hello([SIDECAR_METHODS.beats]), source: envSource }, { present: true })).toBe('no-helper')
    expect(transcribeGate({ state: 'absent', offer: offer() }, { present: true })).toBe('no-helper')
    expect(transcribeGate({ state: 'installing', stage: 'Downloading' }, null)).toBe('no-helper')
    expect(transcribeGate(null, null)).toBe('starting')
    expect(transcribeGate({ state: 'starting', source: packSource }, null)).toBe('starting')
  })
})
