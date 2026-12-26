import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { app } from 'electron'
import type { Settings } from '@shared/types'
import { DEFAULT_DIRECTOR, sideOf, type OtherServer } from '@shared/director/provider'
import { keyOriginOf } from '@shared/director/keyBinding'
import { defaultConcurrency } from './queue'
import { parseVersion } from '@shared/update'
import { cleanRecent } from '@shared/recentProjects'

/**
 * A tiny JSON settings file. electron-store would do this too, but it is
 * ESM-only now and fights the CJS main bundle for no gain at this size.
 *
 * ONE owner for the file, holding two halves of it:
 *
 *  - `cache`, the main process's own fields (`Settings`): output folder,
 *    concurrency, the voice and Director configs — and with those, the hosted
 *    API keys. Sanitised on the way in.
 *  - `rest`, every other key: the renderer's (export presets, the export
 *    choice), kept as written and handed back through `settings:get`.
 *
 * Both are written together, so neither side's save drops the other's keys.
 * They used to be two writers — this module and a raw read-modify-write in
 * ipc.ts — and a Director save rewrote the file through `sanitize`, which kept
 * only `Settings` and silently deleted every saved export preset. The raw one
 * also returned the whole file to the renderer, keys included.
 *
 * The renderer only ever sees `rest`. A hosted key lives in `cache`, so it
 * cannot reach the renderer through here, and the renderer cannot write a
 * main-process field (a key among them) by naming it either: those go through
 * their own IPC, which sanitises and never answers with the key.
 */
let cache: Settings | null = null
let rest: Record<string, unknown> = {}

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function defaults(): Settings {
  return {
    outputDir: null,
    concurrency: defaultConcurrency(),
    overwrite: false,
    lastPresetId: null,
    voiceProvider: 'auto',
    voiceHosted: { baseUrl: '', model: 'tts-1', voice: 'alloy', apiKey: '' },
    director: {
      provider: DEFAULT_DIRECTOR.provider,
      ollama: { ...DEFAULT_DIRECTOR.ollama },
      openai: { ...DEFAULT_DIRECTOR.openai }
    },
    updates: { notice: true, later: '' },
    recentProjects: []
  }
}

function sanitize(raw: unknown): Settings {
  const base = defaults()
  if (typeof raw !== 'object' || raw === null) return base
  const input = raw as Record<string, unknown>
  return {
    outputDir: typeof input.outputDir === 'string' ? input.outputDir : base.outputDir,
    concurrency:
      typeof input.concurrency === 'number' && input.concurrency >= 1 && input.concurrency <= 8
        ? Math.floor(input.concurrency)
        : base.concurrency,
    overwrite: typeof input.overwrite === 'boolean' ? input.overwrite : base.overwrite,
    lastPresetId: typeof input.lastPresetId === 'string' ? input.lastPresetId : base.lastPresetId,
    voiceProvider:
      input.voiceProvider === 'kokoro' || input.voiceProvider === 'hosted'
        ? input.voiceProvider
        : 'auto',
    voiceHosted: voiceHosted(input.voiceHosted, base.voiceHosted!),
    director: director(input.director, base.director!),
    updates: updates(input.updates, base.updates!),
    recentProjects: cleanRecent(input.recentProjects)
  }
}

/**
 * The update notice's switch and its Later: a boolean, and a version or ''.
 * A file written before the notice existed has neither, and loads as on with
 * nothing put off.
 */
function updates(raw: unknown, base: NonNullable<Settings['updates']>): NonNullable<Settings['updates']> {
  if (typeof raw !== 'object' || raw === null) return { ...base }
  const input = raw as Record<string, unknown>
  return {
    notice: typeof input.notice === 'boolean' ? input.notice : base.notice,
    later: parseVersion(input.later) ? (input.later as string) : ''
  }
}

/**
 * Same discipline as the voice config: strings only, an enum for the choice,
 * and never a partial object. A settings file written before the director
 * existed has no `director` key at all and must load as the defaults.
 */
function director(raw: unknown, base: NonNullable<Settings['director']>): NonNullable<Settings['director']> {
  if (typeof raw !== 'object' || raw === null) return base
  const input = raw as Record<string, unknown>
  const str = (value: unknown, fallback: string): string =>
    typeof value === 'string' ? value : fallback
  const ollama = typeof input.ollama === 'object' && input.ollama !== null ? (input.ollama as Record<string, unknown>) : {}
  const openai = typeof input.openai === 'object' && input.openai !== null ? (input.openai as Record<string, unknown>) : {}
  const apiKey = str(openai.apiKey, base.openai.apiKey)
  const baseUrl = str(openai.baseUrl, base.openai.baseUrl)
  return {
    provider:
      input.provider === 'ollama' || input.provider === 'openai' || input.provider === 'auto'
        ? input.provider
        : base.provider,
    ollama: {
      baseUrl: str(ollama.baseUrl, base.ollama.baseUrl),
      model: str(ollama.model, base.ollama.model)
    },
    openai: {
      baseUrl,
      model: str(openai.model, base.openai.model),
      apiKey,
      /*
       * The address the key was saved for (security review B7). A file written
       * before the binding existed has a key and no `keyOrigin`: the key is
       * bound, once, to the address saved beside it, so it keeps working with
       * no step by the person, and the binding is on disk from the next save.
       * A string already there, '' included, is kept as it is: never re-bound
       * to whatever the address has since become.
       */
      keyOrigin:
        typeof openai.keyOrigin === 'string' ? openai.keyOrigin : apiKey.trim() ? keyOriginOf(baseUrl) : ''
    },
    ...otherServer(input.other, baseUrl)
  }
}

/**
 * The server kept beside the one in use: whole, on the side its own address
 * says, and not on the side of the one in use (`inUse`), or not at all. A file
 * from before the two were kept apart has none.
 */
function otherServer(raw: unknown, inUse: string): { other?: OtherServer } {
  if (typeof raw !== 'object' || raw === null) return {}
  const { side, baseUrl, model } = raw as Record<string, unknown>
  if ((side !== 'lmstudio' && side !== 'hosted') || typeof baseUrl !== 'string' || typeof model !== 'string') return {}
  const at = baseUrl.trim() === '' ? side : sideOf(baseUrl)
  if (inUse.trim() !== '' && sideOf(inUse) === at) return {}
  return { other: { side: at, baseUrl, model } }
}

/** Strings only, and never a partial object — every field has a usable default. */
function voiceHosted(
  raw: unknown,
  base: NonNullable<Settings['voiceHosted']>
): NonNullable<Settings['voiceHosted']> {
  if (typeof raw !== 'object' || raw === null) return base
  const input = raw as Record<string, unknown>
  const str = (value: unknown, fallback: string): string =>
    typeof value === 'string' ? value : fallback
  return {
    baseUrl: str(input.baseUrl, base.baseUrl),
    model: str(input.model, base.model),
    voice: str(input.voice, base.voice),
    apiKey: str(input.apiKey, base.apiKey)
  }
}

/**
 * The keys this module owns — every field of `Settings`, read off the defaults
 * so a field added there is covered here without a second list to forget.
 */
function mainKeys(): Set<string> {
  return new Set(Object.keys(defaults()))
}

/** Everything in a parsed file that is not the main process's. */
function rendererKeys(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
  const owned = mainKeys()
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !owned.has(key)))
}

/**
 * Whether the file is there and could not be read (a scanner holding it, a
 * refused open). It is not an empty one: saved over, it lost the hosted keys
 * and every preset. So until it has been read nothing is written, it is asked
 * for again at each use, and what is changed meanwhile lasts until it opens.
 */
let unread = false

function load(): Settings {
  if (cache && !unread) return cache
  let text = ''
  try {
    text = readFileSync(file(), 'utf8')
    unread = false
  } catch (err) {
    unread = (err as NodeJS.ErrnoException).code !== 'ENOENT'
    if (cache) return cache
  }
  try {
    const raw: unknown = JSON.parse(text)
    cache = sanitize(raw)
    rest = rendererKeys(raw)
  } catch {
    // Missing is the normal first run, and a corrupt file must not stop the
    // app — defaults are a better answer than a dialog nobody can act on.
    cache = defaults()
    rest = {}
  }
  return cache
}

/**
 * Both halves, atomically.
 *
 * A truncated settings file would lose every preset rather than the one being
 * written, so it goes to a temp name and is renamed into place — atomic within
 * one directory on both platforms. The pid keeps two app instances off each
 * other's temp file.
 *
 * If the rename itself is refused (on Windows a scanner holding the old file
 * open can do that), the file is written in place, as it always was before:
 * a save that is not atomic beats a save that silently did not happen.
 */
function write(): void {
  if (unread) return
  const target = file()
  const temp = `${target}.${process.pid}.tmp`
  const text = JSON.stringify({ ...rest, ...cache }, null, 2)
  try {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(temp, text, 'utf8')
    renameSync(temp, target)
    return
  } catch {
    try {
      unlinkSync(temp)
    } catch {
      // Never written, or already gone.
    }
  }
  try {
    writeFileSync(target, text, 'utf8')
  } catch {
    // A read-only home directory should not take the app down; the in-memory
    // value still applies for this session.
  }
}

export function getSettings(): Settings {
  return load()
}

/**
 * The keys the settings hold, as saved (the Director's hosted key and the
 * hosted voice's), for the log to take out of every line (docs/BETA.md R11).
 * Only main's log asks; never sent to the window, never written anywhere.
 */
export function savedKeys(): string[] {
  const s = load()
  return [s.director?.openai.apiKey ?? '', s.voiceHosted?.apiKey ?? ''].filter((key) => key.trim() !== '')
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = sanitize({ ...load(), ...patch })
  cache = next
  write()
  return next
}

/**
 * The renderer's half of the file — what `settings:get` answers with.
 *
 * Never a `Settings` field: those hold the hosted keys, and the renderer learns
 * about a key only as `hasKey`, through the Director's own IPC.
 */
export function rendererSettings(): Record<string, unknown> {
  load()
  return { ...rest }
}

/**
 * Write one renderer key — what `settings:set` does.
 *
 * A main-process field is refused rather than written: it would land in `rest`
 * beside the real one, and either be ignored or, worse, shadow it. The message
 * names the key, which is a field name, never a value.
 */
export function setRendererSetting(key: string, value: unknown): Record<string, unknown> {
  if (!key) throw new Error('Expected a settings key')
  if (mainKeys().has(key)) throw new Error(`"${key}" is not a setting the window can write`)
  load()
  rest = { ...rest, [key]: value }
  write()
  return { ...rest }
}
