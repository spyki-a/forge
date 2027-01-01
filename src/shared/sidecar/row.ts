/**
 * The AI helper's row in Settings (docs/CLIPS.md §3a.4), and the header's dot,
 * which is the same reading: what the status, the job list and the manifest
 * say, in the row's words, with the presses it offers and each press's size.
 *
 * One function so the gear's dot and the row cannot disagree, and so a bare
 * interpreter is never green: the dot comes from hello's capabilities, the
 * install's self-test and its integrity check, never from a process being up.
 *
 * Every size here goes through `formatBytes` from what the status's offer or
 * the manifest says, never a number written down: the pack's bytes change
 * whenever its lock does.
 *
 * Pure: no disk, no electron, no node. On screen the process is "the AI
 * helper"; the code's name for it never reaches a sentence here.
 */

import { plainError } from '../errorText'
import { formatBytes } from '../assets/pack'
import type { Job } from '../types'
import { SIDECAR_METHODS, type ModelStatus } from './protocol'
import { helperCan } from './helperCan'
import { helperSourceLabel, type HelperSource } from './helperPython'
import { HELPER_PRESET, HELPER_REPAIRED_ELSEWHERE, helperJobKind, helperJobLabel, type HelperJobKind } from './install'
import { packBytes, packHosts, type HelperPackManifest, type PackPlatform } from './pack'
import { degradedBySelftest, helperFeatureCount, VCRUNTIME_SENTENCE } from './selftest'
import type { PackOffer, SidecarStatus } from './status'
import {
  SPEECH_MODELS,
  SPEECH_MODEL_LABEL,
  speechModelLabel,
  type SpeechModelName,
  type SpeechModelProgress,
  type SpeechModelStatus
} from '../asr/speechModel'

export type HelperDot = 'grey' | 'green' | 'red'

export type HelperActionKind = 'install' | 'repair' | 'update' | 'remove' | 'checkAgain'

export interface HelperAction {
  kind: HelperActionKind
  /** The button's words, its size on it: "Install the AI helper · 170 MB", "Repair · 205 MB". */
  label: string
  /** Why it cannot be pressed now, said on its title: a helper job is running. */
  disabled?: string
  /** On the title of a press that downloads: how much room it takes and the hosts a restricted network must allow (§16.40). */
  downloads?: string
}

export interface HelperRow {
  /** The state, first on the row: "Running", "Not installed", "Not running"… */
  word: string
  dot: HelperDot
  /** What follows the word after " · ": "644 MB", "6 of 8 helper features · …". */
  line?: string
  /** What runs, on the state's title: "Python 3.14.8 · pack 1". Not in sight, and there because a report may need it. */
  title?: string
  /** The sentences under it, each its own line, and each for something a person can act on. */
  detail?: string[]
  actions: HelperAction[]
}

/** This machine's pack in the manifest: what the ready and failed rows name, whose statuses carry no offer. */
export interface PackFacts {
  /** Every name the self-test must see registered (`expects`): "N of <its length> helper features". */
  expects: readonly string[]
  /** Every byte a press fetches (`packBytes`). */
  bytes: number
  /** The pack on disk once installed. */
  bytesOnDisk: number
  hosts: string[]
}

/** A helper job in the job list, as the row names it. */
export interface HelperJob {
  kind: HelperJobKind
  /** The speed column's words as main sends them, or the queue's. */
  stage: string
}

export interface HelperRowInput {
  /** null until main has answered. */
  status: SidecarStatus | null
  pack: PackFacts
  job: HelperJob | null
}

/* ----------------------------------------------------------- the words */

/** The row's words by state. Whole literals, so the census can find each on screen. */
export const ROW_WORDS = {
  starting: 'Starting',
  installing: 'Installing',
  repairing: 'Repairing',
  updating: 'Updating',
  running: 'Running',
  notInstalled: 'Not installed',
  needsUpdate: 'Needs an update',
  notRunning: 'Not running',
  unavailable: 'Not available on this computer'
} as const

/** Under a running job's row: its bar and its X are not here (§3a.4: no second cancel). */
export const JOB_IN_EXPORT = 'See EXPORT.'

/** On the env rung's Install (§16.42 (b)): in an installed app the pack comes before FORGE_PYTHON. */
export const INSTEAD_OF_FORGE_PYTHON = 'Used instead of FORGE_PYTHON once installed.'

/** Under Update (§16.46 (a)): an older pack is not used. */
export const OLD_PACK_UNUSED = 'Update it to use it.'

/** A model whose files are all on disk. */
export const INSTALLED = 'installed'
/** One that is not, and comes by itself when it is first needed. */
const ON_FIRST_USE = 'on first use'

/** A part's size as its press says it: whole millions of bytes, one place under ten ("59 MB", "1.1 MB"). */
export const partMegabytes = (bytes: number): string => `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`

type PartStatus = Pick<ModelStatus, 'present' | 'bytes'>

/**
 * Under the row on Settings > AI helper: the parts with no press of their own
 * there, because each comes with its first use. Null is main not having
 * answered for it, and then it has no line.
 */
export function helperParts(splitter: PartStatus | null, faces: PartStatus | null, people: PartStatus | null): string[] {
  const part = (name: string, status: PartStatus | null): string[] =>
    status ? [`${name} · ${partMegabytes(status.bytes)} · ${status.present ? INSTALLED : ON_FIRST_USE}`] : []
  return [...part('Voice splitter', splitter), ...part('Face finder', faces), ...part('Person finder', people)]
}

/**
 * A plain sentence as the row says it. The app's sentences about the helper end
 * by sending a person to Settings, which is right everywhere but here, where
 * the press they mean is under the words: so that end is dropped, and the
 * press is named when there is one.
 */
export function saidAtTheRow(sentence: string, actions: readonly Pick<HelperAction, 'kind'>[]): string {
  const all = sentence.split(/(?<=\.) /)
  const kept = all.filter((part) => !/\bin Settings\b/.test(part))
  if (kept.length === all.length) return sentence
  const press = actions.some((a) => a.kind === 'repair')
    ? 'Press Repair to fix it.'
    : actions.some((a) => a.kind === 'update')
      ? 'Press Update to fix it.'
      : actions.some((a) => a.kind === 'install')
        ? 'Press Install to try again.'
        : null
  return [...kept, ...(press ? [press] : [])].join(' ')
}

/** The queue's words for a helper job not yet started. */
export const JOB_WAITING = 'waiting to start'

/** A running job's stage before its first speed report. */
export const JOB_STARTING = 'starting'

/** The redirect host GitHub answers a release URL with (measured, §3a.1); `packHosts` adds it. */
const REDIRECT_HOST = 'release-assets.githubusercontent.com'

/**
 * "Uses about 644 MB on disk. Downloads from github.com (and the host it
 * redirects to, today release-assets.githubusercontent.com) and
 * files.pythonhosted.org. Its own Python; any Python on this machine is left
 * alone." From the offer's (or the manifest's) numbers and hosts.
 */
export function hostsSentence(bytesOnDisk: number, hosts: readonly string[]): string {
  const redirects = hosts.includes(REDIRECT_HOST)
  const named = hosts
    .filter((h) => !(redirects && h === REDIRECT_HOST && hosts.includes('github.com')))
    .sort((a, b) => (a === 'github.com' ? -1 : b === 'github.com' ? 1 : a.localeCompare(b)))
    .map((h) => (h === 'github.com' && redirects ? `github.com (and the host it redirects to, today ${REDIRECT_HOST})` : h))
  const list = named.length <= 1 ? (named[0] ?? '') : `${named.slice(0, -1).join(', ')} and ${named[named.length - 1]}`
  return `Uses about ${formatBytes(bytesOnDisk)} on disk. Downloads from ${list}. Its own Python; any Python on this machine is left alone.`
}

/* ------------------------------------------------------------ the sizes */

/** What a press of this offer fetches: what is left when the service read `downloads/`, else every byte. */
function offerFetch(offer: Extract<PackOffer, { supported: true }>): { bytes: number; partial: boolean } {
  const left = offer.bytesLeft
  if (typeof left === 'number' && Number.isFinite(left) && left >= 0 && left < offer.bytes) return { bytes: left, partial: true }
  return { bytes: offer.bytes, partial: false }
}

function installLabel(fetch: { bytes: number; partial: boolean }): string {
  return fetch.partial ? `Install the AI helper · ${formatBytes(fetch.bytes)} left` : `Install the AI helper · ${formatBytes(fetch.bytes)}`
}

function updateLabel(bytes: number): string {
  return `Update the AI helper · ${formatBytes(bytes)}`
}

function repairLabel(bytes: number): string {
  return `Repair · ${formatBytes(bytes)}`
}

/**
 * Repair's number beside a pack that has no offer (ready, or failed): the
 * manifest's bytes, less the verified files a cancelled or failed Repair
 * left in `downloads/` when the status says so (`bytesLeft`, §3a.4 "Repair's
 * number", §16.47).
 */
function packRepairBytes(pack: PackFacts, left: number | undefined): number {
  return typeof left === 'number' && Number.isFinite(left) && left >= 0 && left < pack.bytes ? left : pack.bytes
}

const REMOVE: HelperAction = { kind: 'remove', label: 'Remove' }
const CHECK_AGAIN: HelperAction = { kind: 'checkAgain', label: 'Check again' }

/** Repair beside a pack with no offer. */
function packRepair(pack: PackFacts, left: number | undefined): HelperAction {
  return { kind: 'repair', label: repairLabel(packRepairBytes(pack, left)), downloads: hostsSentence(pack.bytesOnDisk, pack.hosts) }
}

/** The Install beside someone's own FORGE_PYTHON (§16.42 (b)). */
function installBeforeEnv(pack: PackFacts): HelperAction {
  const downloads = `${INSTEAD_OF_FORGE_PYTHON} ${hostsSentence(pack.bytesOnDisk, pack.hosts)}`
  return { kind: 'install', label: installLabel({ bytes: pack.bytes, partial: false }), downloads }
}

/* --------------------------------------------------------- the reasons */

/** The Visual C++ reason's head for the row's line ("beats needs Microsoft's Visual C++ runtime"); the whole sentence, with its link, goes under. */
function headOf(reason: string): string {
  const at = reason.indexOf(VCRUNTIME_SENTENCE)
  if (at === -1) return reason
  const dash = VCRUNTIME_SENTENCE.indexOf(' — ')
  return reason.slice(0, at + (dash === -1 ? VCRUNTIME_SENTENCE.length : dash)).trim()
}

/**
 * Why a ready helper is short of its features, in order: each `expects`
 * method not registered, degraded, or failed by its self-test group, then a
 * failed group no method stands for (sklearn, run for what it would mask).
 * Each sentence once.
 */
function shortfall(status: Extract<SidecarStatus, { state: 'ready' }>, expects: readonly string[]): string[] {
  const reasons: string[] = []
  const add = (reason: string): void => {
    if (!reasons.includes(reason)) reasons.push(reason)
  }
  const failed = status.selftest ? degradedBySelftest(status.selftest) : {}
  for (const method of expects) {
    const degraded = status.hello.degraded?.[method]
    if (degraded !== undefined) add(degraded)
    else if (failed[method] !== undefined) add(failed[method])
    else if (!status.hello.capabilities.includes(method)) add(`the AI helper has no ${method}`)
  }
  for (const reason of Object.values(status.selftest ?? {})) if (reason !== 'ok') add(reason)
  return reasons
}

/* -------------------------------------------------------------- the row */

/**
 * §3a.4's table, row by row. A helper job in the list comes first: its stage
 * is the row's line, and every press waits for it, with its reason.
 */
export function helperRow(input: HelperRowInput): HelperRow {
  const row = statusRow(input.status, input.pack)
  if (!input.job) return row
  const busy = `${helperJobLabel(input.job.kind)} — its bar and its X are in EXPORT`
  const word = input.job.kind === 'repair' ? ROW_WORDS.repairing : input.job.kind === 'update' ? ROW_WORDS.updating : ROW_WORDS.installing
  return {
    word,
    dot: 'grey',
    line: input.job.stage,
    detail: [JOB_IN_EXPORT],
    actions: row.actions.map((action) => ({ ...action, disabled: busy }))
  }
}

function statusRow(status: SidecarStatus | null, pack: PackFacts): HelperRow {
  if (status === null) return { word: ROW_WORDS.starting, dot: 'grey', actions: [] }
  switch (status.state) {
    case 'starting':
      return { word: ROW_WORDS.starting, dot: 'grey', ...(status.source ? { title: helperSourceLabel(status.source) } : {}), actions: [] }
    case 'installing':
      return { word: ROW_WORDS.installing, dot: 'grey', line: status.stage, detail: [JOB_IN_EXPORT], actions: [] }
    case 'absent':
      return absentRow(status.offer)
    case 'damaged':
      return damagedRow(status.reason, status.offer)
    case 'failed':
      return failedRow(status.error, status.source, pack, status.bytesLeft)
    case 'ready':
      return readyRow(status, pack)
    default: {
      const unknown: never = status
      return unknown
    }
  }
}

/** No pack to run: Install, or Update over an older one; never red, it is every tester's first state. */
function absentRow(offer: PackOffer): HelperRow {
  if (!offer.supported) return { word: ROW_WORDS.unavailable, dot: 'grey', line: offer.reason, actions: [] }
  const fetch = offerFetch(offer)
  const downloads = hostsSentence(offer.bytesOnDisk, offer.hosts)
  if (offer.kind === 'update') {
    return { word: ROW_WORDS.needsUpdate, dot: 'grey', detail: [OLD_PACK_UNUSED], actions: [{ kind: 'update', label: updateLabel(fetch.bytes), downloads }] }
  }
  if (offer.kind === 'repair') return { word: ROW_WORDS.notInstalled, dot: 'grey', actions: [{ kind: 'repair', label: repairLabel(fetch.bytes), downloads }] }
  return { word: ROW_WORDS.notInstalled, dot: 'grey', actions: [{ kind: 'install', label: installLabel(fetch), downloads }] }
}

/** A receipt that does not parse, or a pack whose Python is gone: red, and Repair, never Install over 0.7 GB on disk. */
function damagedRow(reason: string, offer: PackOffer): HelperRow {
  if (!offer.supported) return { word: ROW_WORDS.notRunning, dot: 'red', line: reason, actions: [] }
  const fetch = offerFetch(offer)
  return {
    word: ROW_WORDS.notRunning,
    dot: 'red',
    line: reason,
    actions: [{ kind: 'repair', label: repairLabel(fetch.bytes), downloads: hostsSentence(offer.bytesOnDisk, offer.hosts) }, REMOVE]
  }
}

/**
 * A helper that will not start, or keeps crashing: red, with main's sentence in
 * plain words (`plainError`: never an exit code or the Python's folder)
 * (a spawn Windows' policy refused is `HELPER_BLOCKED_BY_POLICY`). A pack
 * another window is repairing is grey and offers nothing. A pack's is Repair
 * first; someone's own FORGE_PYTHON gets the Install that replaces it; a
 * development rung, nothing.
 */
function failedRow(error: string, source: HelperSource | undefined, pack: PackFacts, left?: number): HelperRow {
  // Another Forge window holds the pack's lock (§16.53 (a)): nothing is wrong with this one, and every press would be refused.
  if (error === HELPER_REPAIRED_ELSEWHERE) return { word: ROW_WORDS.notRunning, dot: 'grey', line: error, actions: [] }
  // Main's failure in plain words (R2 item 5): never an exit code or a Python's folder.
  const base = (actions: HelperAction[]): Pick<HelperRow, 'word' | 'dot' | 'line' | 'actions'> => ({
    word: ROW_WORDS.notRunning,
    dot: 'red',
    line: saidAtTheRow(plainError(error), actions),
    actions
  })
  // A status with no source (the harness bridge's) names no rung: nothing to press.
  if (source?.kind === 'pack') return base([packRepair(pack, left), REMOVE])
  if (source?.kind === 'env') return { ...base([installBeforeEnv(pack)]), title: helperSourceLabel(source) }
  return base([])
}

function readyRow(status: Extract<SidecarStatus, { state: 'ready' }>, pack: PackFacts): HelperRow {
  const count = helperFeatureCount(pack.expects, status.hello, status.selftest)
  const features = `${count.ok} of ${count.total} helper features`
  const integrity = (status.integrity ?? []).filter((p) => typeof p === 'string' && p.trim() !== '')
  const reasons = shortfall(status, pack.expects)
  const groupsOk = Object.values(status.selftest ?? {}).every((reason) => reason === 'ok')
  // Green only with every expected method registered and usable, every group ok and nothing outside the pack.
  const whole = count.total > 0 && count.ok === count.total && groupsOk && integrity.length === 0
  const source = status.source

  if (source.kind === 'pack') {
    const repair = packRepair(pack, status.bytesLeft)
    const title = `Python ${status.hello.python} · pack ${source.pack}`
    if (integrity.length > 0) {
      return {
        word: ROW_WORDS.running,
        dot: 'grey',
        line: `${features} · ${integrity[0]}`,
        title,
        detail: [...integrity, ...reasons],
        actions: [repair, REMOVE]
      }
    }
    if (!whole) {
      return {
        word: ROW_WORDS.running,
        dot: 'grey',
        line: reasons.length > 0 ? `${features} · ${headOf(reasons[0])}` : features,
        title,
        ...(reasons.length > 0 ? { detail: reasons } : {}),
        actions: [CHECK_AGAIN, repair, REMOVE]
      }
    }
    return { word: ROW_WORDS.running, dot: 'green', line: formatBytes(pack.bytesOnDisk), title, actions: [repair, REMOVE] }
  }

  const dot: HelperDot = whole ? 'green' : 'grey'
  const detail = [...integrity, ...reasons]
  return {
    word: ROW_WORDS.running,
    dot,
    ...(whole ? {} : { line: features }),
    title: helperSourceLabel(source),
    ...(detail.length > 0 ? { detail } : {}),
    // In an installed app the pack comes before FORGE_PYTHON (§16.42 (b)): Install stays. The venv and PATH rungs are development's only: no presses.
    actions: source.kind === 'env' ? [installBeforeEnv(pack)] : []
  }
}

/* ------------------------------------------------------------ the inputs */

/**
 * The helper job the row names: the first queued or running job with
 * presetId 'helper'. Read from the job list because `installing` is
 * broadcast only while no helper is up, and a Repair runs beside one.
 */
export function helperJobFrom(jobs: readonly Pick<Job, 'presetId' | 'status' | 'speed' | 'params'>[]): HelperJob | null {
  const job = jobs.find((j) => j.presetId === HELPER_PRESET && j.status === 'running') ?? jobs.find((j) => j.presetId === HELPER_PRESET && j.status === 'queued')
  if (!job) return null
  const stage = job.status === 'queued' ? JOB_WAITING : job.speed && job.speed.trim() !== '' ? job.speed : JOB_STARTING
  return { kind: helperJobKind(job.params), stage }
}

/**
 * This window's pack in the manifest, by the renderer's `navigator.platform`
 * ('MacIntel' on every Mac Chromium runs on, 'Win32' on Windows): the app
 * ships an arm64 Mac build and an x64 Windows build, and a machine with no
 * pack has an unsupported offer, so the guess is never what decides a row.
 */
export function packFactsFor(manifest: HelperPackManifest, navigatorPlatform: string): PackFacts {
  const platform: PackPlatform = /^win/i.test(navigatorPlatform) ? 'win32-x64' : 'darwin-arm64'
  const pack = manifest.platforms[platform]
  return { expects: pack.expects, bytes: packBytes(pack), bytesOnDisk: pack.bytesOnDisk, hosts: packHosts(pack) }
}

/* ------------------------------------------------------- the speech model */

/** On the chosen model's title: the one every Transcribe uses. */
export const USED_BY_TRANSCRIBE = 'Used by Transcribe'

/** "Getting the speech model… 42%": a fetch's words, the percent once the size is known. */
export function speechFetchText(fetching: Pick<SpeechModelProgress, 'progress'>): string {
  return `Getting ${SPEECH_MODEL_LABEL}…${typeof fetching.progress === 'number' ? ` ${Math.round(fetching.progress * 100)}%` : ''}`
}

/**
 * One speech model's line on Voice models (since 2026-11-20, the choice of
 * three): its label, its size, its hint, and one of
 * - `present`: installed;
 * - `absent`: the sized press `get` ("Get the speech model · 1.4 GB"), with
 *   `busy` while ANOTHER model is being fetched (main fetches one at a time,
 *   SPEECH_MODEL_BUSY);
 * - `fetching`: this model's fetch, `progress` its words, with the X;
 * - `unknown`: main has not answered for it, so no press (its size is said
 *   only from main's answer on a press).
 * `chosen` is the one Transcribe uses. Choosing never fetches.
 */
export interface SpeechLine {
  name: SpeechModelName
  label: string
  /** formatBytes of main's answer, or of the shared table while main has not answered. */
  size: string
  hint: string
  /** The hint in full, for its title. */
  about: string
  chosen: boolean
  state: 'present' | 'absent' | 'fetching' | 'unknown'
  get?: string
  busy?: true
  progress?: string
}

/** The three lines, in the table's order; null while the helper cannot transcribe (the row says why elsewhere). */
export function speechModelLines(
  models: Partial<Record<SpeechModelName, SpeechModelStatus>>,
  choice: SpeechModelName | null,
  canTranscribe: boolean,
  fetching: (SpeechModelProgress & { model: SpeechModelName }) | null
): SpeechLine[] | null {
  if (!canTranscribe) return null
  return SPEECH_MODELS.map((pin): SpeechLine => {
    const status = models[pin.name]
    const base = {
      name: pin.name,
      label: pin.label,
      size: formatBytes(status?.bytes ?? pin.bytes),
      hint: pin.hint,
      about: pin.about,
      chosen: choice === pin.name
    }
    if (fetching?.model === pin.name) return { ...base, state: 'fetching', progress: speechFetchText(fetching) }
    if (!status) return { ...base, state: 'unknown' }
    if (status.present) return { ...base, state: 'present' }
    return fetching ? { ...base, state: 'absent', get: speechModelLabel(status), busy: true } : { ...base, state: 'absent', get: speechModelLabel(status) }
  })
}

/* ---------------------------------------------------------- Transcribe */

/**
 * Where Transcribe stands (docs/CLIPS.md §3a.4, §16.49): `ready` only when the
 * helper can `asr.transcribe` AND the speech model is on disk, so a press
 * never fetches 464 MB unnamed; `no-model` when only the model is missing
 * (the sized press stands beside it); `starting` before main has answered or
 * while a helper starts; `no-helper` for everything else, an install running
 * included (as the reframe's `missing`).
 */
export type TranscribeGate = 'ready' | 'no-model' | 'starting' | 'no-helper'

export function transcribeGate(status: SidecarStatus | null, speech: Pick<ModelStatus, 'present'> | null): TranscribeGate {
  if (helperCan(status, SIDECAR_METHODS.transcribe)) return speech?.present === true ? 'ready' : 'no-model'
  if (status === null || status.state === 'starting') return 'starting'
  return 'no-helper'
}
