import sharp from 'sharp'
import {
  COMPLETION_TIMEOUT_MS,
  DEFAULT_DIRECTOR,
  DEFAULT_ROOM,
  MOST_OLLAMA_ROOM,
  PICTURE_NOT_OPENED,
  carriesReasoningEffort,
  STATUS_TIMEOUT_MS,
  chooseProvider,
  hasModel,
  hostNameOf,
  isLoopback,
  keptAside,
  keptHere,
  lmStudioModelsUrl,
  lmStudioRoom,
  modelRunsAt,
  ollamaAnswer,
  ollamaChatUrl,
  ollamaIsHere,
  ollamaMost,
  ollamaRequestBody,
  ollamaRoom,
  ollamaRunsAt,
  ollamaShowUrl,
  ollamaTagsUrl,
  openaiAnswer,
  openaiChatUrl,
  openaiConfigured,
  openaiModelsUrl,
  openaiRequestBody,
  publicConfig,
  redactKey,
  onSide,
  onlyChatModel,
  suggestModel,
  type CompletionRequest,
  type CompletionResult,
  type DirectorConfig,
  type LlmProviderChoice,
  type LlmStatus,
  type OllamaConfig,
  type OllamaTag,
  type OpenAiConfig,
  type OtherServer,
  type PublicDirectorConfig,
  type ServerSide
} from '@shared/director/provider'
import { KEY_NOT_SENT_ON, keyOriginOf, keyRule, keyStateLine } from '@shared/director/keyBinding'
import type { WhoAnswers } from '@shared/talk'
import { getSettings, setSettings } from './store'

/**
 * The model providers, behind one door.
 *
 * The contract and the decisions are in shared/director/provider.ts, where
 * they are pure and tested. This is the part that actually talks to things:
 * Ollama's API, and any OpenAI-shaped server — LM Studio on this machine, or
 * a hosted API with the user's key. Both return the same thing, the model's
 * text, and everything upstream parses and validates it without learning
 * which one answered.
 *
 * Nothing here knows what a plan IS. It sends a system prompt, a user prompt
 * and a schema, and hands the text back.
 */

/** Longest edge for a picture shown to the model. A card-sized photo, not a 12-megapixel one. */
const IMAGE_EDGE = 640

/* ----------------------------------------------------------------- config */

export function directorConfig(): DirectorConfig {
  const saved = getSettings().director
  return {
    provider: saved?.provider ?? DEFAULT_DIRECTOR.provider,
    ollama: { ...DEFAULT_DIRECTOR.ollama, ...(saved?.ollama ?? {}) },
    openai: { ...DEFAULT_DIRECTOR.openai, ...(saved?.openai ?? {}) },
    ...(saved?.other ? { other: { ...saved.other } } : {})
  }
}

/** The config as the renderer may see it — the key replaced by whether there is one. */
export function directorSettings(): PublicDirectorConfig {
  return publicConfig(directorConfig())
}

/**
 * Change part of the config.
 *
 * A patch carries only what changed, so the settings panel can save the model
 * without resending the key it never had. `openai.apiKey: ''` is how the key
 * is cleared — a field that is absent keeps what is there.
 *
 * The key is bound to the address it is saved with (security review B7): a
 * patch that carries a key binds it to the address it lands beside, and any
 * other patch keeps the binding it had, so a new address does NOT take the
 * saved key with it. The binding is main's alone: a `keyOrigin` in the patch
 * is never read (the IPC drops it too, ipc.ts 'director:setSettings').
 *
 * `side` is LM Studio or Hosted pressed: the kept server and the one in use
 * change places first (`onSide`), then the rest of the patch lands on what is
 * in use. `other.model` is main's alone, for a kept server's one model
 * (adoptOnlyModel); the page cannot send it.
 */
export function setDirectorSettings(patch: {
  provider?: LlmProviderChoice
  side?: ServerSide
  ollama?: Partial<OllamaConfig>
  openai?: Partial<OpenAiConfig>
  other?: { model: string }
}): PublicDirectorConfig {
  const saved = directorConfig()
  const current = patch.side ? onSide(saved, patch.side) : saved
  const openai: OpenAiConfig = { ...current.openai, ...(patch.openai ?? {}) }
  openai.keyOrigin =
    patch.openai?.apiKey !== undefined
      ? openai.apiKey.trim()
        ? keyOriginOf(openai.baseUrl)
        : ''
      : (current.openai.keyOrigin ?? '')
  const other = keptAside(current, openai.baseUrl)
  const next: DirectorConfig = {
    provider: patch.side ? 'openai' : (patch.provider ?? current.provider),
    ollama: { ...current.ollama, ...(patch.ollama ?? {}) },
    openai,
    ...(other ? { other: { ...other, ...(patch.other ?? {}) } } : {})
  }
  return publicConfig(setSettings({ director: next }).director ?? next)
}

/* ------------------------------------------------------------------ fetch */

/**
 * A fetch that gives up.
 *
 * Every call here is either to a local server that may not be running — where
 * the default is to hang on a connection that will never open — or to a model
 * that may take minutes. Both need a bound, and the message when it is hit
 * should say what was being waited for.
 *
 * `init.signal` is the asker's own stop (the phone's "stop"): it ends the
 * request itself, so the model stops working too, and is not a timeout.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  onTimeout: string
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const stop = init.signal
  try {
    return await fetch(url, { ...init, signal: stop ? AbortSignal.any([stop, controller.signal]) : controller.signal })
  } catch (err) {
    if (stop?.aborted) throw err
    if (err instanceof Error && err.name === 'AbortError') throw new Error(onTimeout)
    throw err
  } finally {
    clearTimeout(timer)
  }
}

/**
 * The key's header for a request to `url`, or none (security review B7):
 * only when `keyRule` says this key goes to this address and this URL.
 */
function keyHeaders(config: OpenAiConfig, url: string): Record<string, string> {
  const rule = keyRule({ address: config.baseUrl, apiKey: config.apiKey, keyOrigin: config.keyOrigin, askUrl: url })
  return rule.send ? { authorization: `Bearer ${config.apiKey.trim()}` } : {}
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])
/** How many times a server may send a keyed request on within its own address. */
const MOST_HOPS = 5

/**
 * A request to the OpenAI-shaped server, with the key when it goes there.
 *
 * Without a key it is an ordinary fetch. With one, the fetch does not follow
 * a server's "ask over there" on its own (`redirect: 'manual'`: undici hands
 * the 3xx answer back as it is in Node, node_modules/undici/lib/web/fetch/
 * index.js, the 'manual' branch); a hop within the address the key was saved
 * for is followed here, key and all, and a hop anywhere else is refused with
 * KEY_NOT_SENT_ON: neither the key nor the prompt and pictures go there.
 * (A web-style opaque answer with no readable address is refused the same way.)
 */
async function askServer(
  config: OpenAiConfig,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  onTimeout: string
): Promise<Response> {
  const keyed = keyHeaders(config, url)
  if (!keyed.authorization) return fetchWithTimeout(url, init, timeoutMs, onTimeout)
  let at = url
  for (let hop = 0; hop <= MOST_HOPS; hop++) {
    // Every hop is held to the key's own address: the first is (keyed above), a later one may not be.
    const headers = { ...((init.headers ?? {}) as Record<string, string>), ...keyHeaders(config, at) }
    if (!headers.authorization) throw new Error(KEY_NOT_SENT_ON)
    const response = await fetchWithTimeout(at, { ...init, headers, redirect: 'manual' }, timeoutMs, onTimeout)
    if (!REDIRECTS.has(response.status) && response.type !== 'opaqueredirect') return response
    await response.body?.cancel().catch(() => undefined)
    const location = response.headers.get('location')
    let next = ''
    try {
      next = location ? new URL(location, at).href : ''
    } catch {
      next = ''
    }
    // Another address is refused at the top of the next hop, before anything is sent there.
    if (!next) throw new Error(KEY_NOT_SENT_ON)
    at = next
  }
  throw new Error(KEY_NOT_SENT_ON)
}

/** A host name for a message — never the whole URL, which may carry a path with a key in it. */
function hostOf(baseUrl: string): string {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(baseUrl.trim()) ? baseUrl.trim() : `http://${baseUrl.trim()}`).host
  } catch {
    return 'that address'
  }
}

/* ----------------------------------------------------------------- status */

/** What the Ollama server lists, with where a model runs when it is not there (`ollamaRunsAt`). Throws when it is not there. */
async function ollamaTags(config: OllamaConfig): Promise<OllamaTag[]> {
  const response = await fetchWithTimeout(
    ollamaTagsUrl(config.baseUrl),
    {},
    STATUS_TIMEOUT_MS,
    'Ollama did not answer'
  )
  if (!response.ok) throw new Error(`Ollama returned ${response.status} when asked for its models`)
  const data = (await response.json()) as { models?: Partial<Record<keyof OllamaTag, unknown>>[] }
  return (data.models ?? []).filter((m): m is OllamaTag => typeof m.name === 'string')
}

/** The names of what the Ollama server has pulled. Throws when it is not there. */
export async function ollamaModels(config: OllamaConfig = directorConfig().ollama): Promise<string[]> {
  return (await ollamaTags(config)).map((m) => m.name)
}

/** What an OpenAI-shaped server offers. Throws when it is not there. */
export async function openaiModels(config: OpenAiConfig = directorConfig().openai): Promise<string[]> {
  const response = await askServer(config, openaiModelsUrl(config.baseUrl), {}, STATUS_TIMEOUT_MS, 'The server did not answer')
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(
      `The server returned ${response.status} when asked for its models. ${redactKey(detail, config.apiKey)}`.trim()
    )
  }
  const data = (await response.json()) as { data?: { id?: unknown }[] }
  return (data.data ?? []).map((m) => m.id).filter((id): id is string => typeof id === 'string')
}

/**
 * What each provider can currently do, and why not when it cannot.
 *
 * Each server is asked, not assumed: it may be down, may have no models, or
 * may not have the one that was chosen — and each of those has a different
 * fix, so each gets its own sentence. The list of models rides along for the
 * picker.
 *
 * On Auto the kept server is asked too, as a third row, when it is on this
 * computer. A hosted one that is only kept is never asked: its key and the
 * list of its models are nobody's business until Hosted is pressed.
 */
export async function directorStatus(choice: LlmProviderChoice = directorConfig().provider): Promise<LlmStatus[]> {
  const config = directorConfig()
  const kept = choice === 'auto' ? keptHere(config) : null
  const [ollama, openai, aside] = await Promise.all([
    ollamaStatus(config.ollama),
    openaiStatus(config.openai),
    kept ? openaiStatus(asOpenAi(config, kept)) : null
  ])
  return [
    adoptOnlyModel(ollama, config.ollama.baseUrl),
    adoptOnlyModel(openai, config.openai.baseUrl),
    ...(kept && aside ? [adoptOnlyModel({ ...aside, aside: true }, kept.baseUrl)] : [])
  ]
}

/** The kept server as one that can be asked. The key comes along, and `keyRule` still sends it only where it was saved for. */
const asOpenAi = (config: DirectorConfig, kept: OtherServer): OpenAiConfig => ({
  ...config.openai,
  baseUrl: kept.baseUrl,
  model: kept.model
})

/**
 * The patch that saves a row's one chat model (fine-tuning Round 7, item 4):
 * only when no model is saved for that row and the server, already asked,
 * lists EXACTLY one chat model (`onlyChatModel`). Two or more: null, the
 * person chooses. The patch names the model alone, never the key, so the
 * key and its binding stay as they are (setDirectorSettings keeps keyOrigin
 * for a patch without apiKey). A model that runs somewhere else is never
 * chosen for the person: what it is asked would leave this computer. Pure.
 */
export function onlyModelPatch(
  status: LlmStatus,
  savedModel: string
): { ollama: { model: string } } | { openai: { model: string } } | { other: { model: string } } | null {
  if (savedModel.trim() || !status.models) return null
  const model = onlyChatModel(status.models)
  if (!model || modelRunsAt(model, status.elsewhere) !== null) return null
  if (status.id === 'ollama') return { ollama: { model } }
  return status.aside ? { other: { model } } : { openai: { model } }
}

/**
 * A row with no model chosen and one chat model listed: that model is saved,
 * once, and the row answers ready. No new request (the list was already asked)
 * and nothing logged. The saved model is read again just before, so a choice
 * the person saved meanwhile is never overwritten; and so is the saved
 * address, so a model listed by the server that was asked is never saved
 * under an address the person changed while the list was out (`askedAddress`
 * is the address that list came from). Only the address is compared, never
 * anything of the key.
 */
function adoptOnlyModel(status: LlmStatus, askedAddress: string): LlmStatus {
  const config = directorConfig()
  const now = status.aside ? config.other : config[status.id]
  if (now?.baseUrl !== askedAddress) return status
  const patch = onlyModelPatch(status, now.model)
  if (!patch) return status
  setDirectorSettings(patch)
  return { ...status, ready: true, reason: null }
}

async function ollamaStatus(config: OllamaConfig): Promise<LlmStatus> {
  let models: string[] | null = null
  let elsewhere: LlmStatus['elsewhere'] = []
  let reason: string | null = null
  try {
    const tags = await ollamaTags(config)
    models = tags.map((m) => m.name)
    elsewhere = tags.flatMap((m) => {
      const host = ollamaRunsAt(m)
      return host === null ? [] : [{ model: m.name, host }]
    })
  } catch {
    reason = 'Ollama is not running. Start it, or install it from ollama.com'
  }

  const here = ollamaIsHere(config.baseUrl)
  const runsAt = modelRunsAt(config.model, elsewhere)

  let ready = false
  if (models) {
    const chosen = config.model.trim()
    if (models.length === 0) {
      reason = 'Ollama has no models yet — pull one, for example `ollama pull gemma4:e2b`'
    } else if (!chosen) {
      // One that runs on the server itself is offered first, and "on this machine" is said only of one that does.
      const own = suggestModel(models.filter((m) => modelRunsAt(m, elsewhere) === null))
      const suggestion = own ?? suggestModel(models)
      reason = suggestion
        ? `Choose a model in Settings > AI models. ${suggestion} is ${here && own ? 'on this machine' : 'available'}.`
        : 'Choose a model in Settings > AI models.'
    } else if (!hasModel(models, chosen)) {
      reason = `${chosen} is not pulled — run \`ollama pull ${chosen}\``
    } else {
      ready = true
    }
  }

  return {
    id: 'ollama',
    // Said of where the work is done: Direct's line shows it beside the model that would answer.
    label: runsAt ? `Ollama (runs at ${runsAt})` : here ? 'Ollama (on this machine)' : `Ollama (at ${hostNameOf(config.baseUrl)})`,
    kind: here && !runsAt ? 'local' : 'hosted',
    ready,
    reason: ready ? null : reason,
    ...(models ? { models } : {}),
    ...(elsewhere.length > 0 ? { elsewhere } : {})
  }
}

/** The row's line when the hosted address or key is missing (as it was before B7). */
const NO_ENDPOINT = 'Add the address and your key in Settings > AI models.'

/**
 * Why a hosted address cannot be asked: no key, a key saved for another
 * address (enter it again for this one), or plain http across a network.
 */
function hostedKeyReason(config: OpenAiConfig): string {
  // No address at all: say so, not "enter the key again" (the key is fine; the address is missing).
  if (config.baseUrl.trim() === '') return NO_ENDPOINT
  const { state } = keyRule({ address: config.baseUrl, apiKey: config.apiKey, keyOrigin: config.keyOrigin })
  return keyStateLine(state) ?? NO_ENDPOINT
}

async function openaiStatus(config: OpenAiConfig): Promise<LlmStatus> {
  const local = isLoopback(config.baseUrl)
  const label = local ? 'Local server (LM Studio, llama.cpp)' : 'Hosted API'
  const kind = local ? 'local' : 'hosted'

  if (!openaiConfigured(config)) {
    return {
      id: 'openai',
      label,
      kind,
      ready: false,
      // Deliberately not "invalid key": nothing has been tried yet.
      reason: local
        ? 'Add the server address in Settings > AI models. LM Studio uses http://127.0.0.1:1234/v1'
        : hostedKeyReason(config)
    }
  }

  let models: string[] | null = null
  let reason: string | null = null
  try {
    models = await openaiModels(config)
  } catch (err) {
    reason = local
      ? `No server answering at ${hostOf(config.baseUrl)} — in LM Studio, start the server from the Developer tab`
      : redactKey(err instanceof Error ? err.message : String(err), config.apiKey)
  }

  let ready = false
  if (models) {
    const chosen = config.model.trim()
    if (models.length === 0) {
      reason = local ? 'The server has no model — load one in LM Studio' : 'The endpoint lists no models'
    } else if (!chosen) {
      const suggestion = suggestModel(models)
      reason = suggestion
        ? `Choose a model in Settings > AI models. ${suggestion} is available.`
        : 'Choose a model in Settings > AI models.'
    } else if (!hasModel(models, chosen)) {
      reason = `${chosen} is not on the server${local ? ' — load it in LM Studio' : ''}`
    } else {
      ready = true
    }
  }

  return { id: 'openai', label, kind, ready, reason: ready ? null : reason, ...(models ? { models } : {}) }
}

/* --------------------------------------------------------------- complete */

/** The window's own asks out now, and when the last one ended. The phone's wait for them (`afterTheWindow`). */
let windowAsks = 0
let windowDoneAt = -Infinity

/** An ask of the window's: chosen anew each time, as the person has it set at that moment. */
export async function complete(request: CompletionRequest): Promise<CompletionResult> {
  windowAsks++
  try {
    return await completeNow(request)
  } finally {
    windowAsks--
    windowDoneAt = performance.now()
  }
}

async function completeNow(request: CompletionRequest): Promise<CompletionResult> {
  const choice: LlmProviderChoice = request.provider ?? directorConfig().provider
  const status = await directorStatus(choice)
  // Read AFTER the status: a model that status just saved (adoptOnlyModel) is the one sent.
  const config = directorConfig()
  const picked = chooseProvider(choice, status)
  if ('error' in picked) throw new Error(picked.error)
  /*
   * The status takes a second or more, and the person may have pressed Hosted
   * in it, or typed another address or model. An ask that was meant for this
   * computer stays on it, whatever was changed meanwhile.
   */
  const row = status.find((p) => p.id === picked.id && p.aside === picked.aside)
  const here = row?.kind === 'local'
  const ollama = config.ollama
  if (here && picked.id === 'ollama' && !(ollamaIsHere(ollama.baseUrl) && modelRunsAt(ollama.model, row.elsewhere) === null)) throw new Error(CHANGED_MEANWHILE)
  const server = here && picked.id === 'openai' ? serverHere(config) : config.openai
  const images = request.images && request.images.length > 0 ? await encodeImages(request.images) : []
  if (request.images?.length && images.length === 0) throw new Error(PICTURE_NOT_OPENED)
  return picked.id === 'ollama'
    ? completeOllama(request, images, ollama)
    : completeOpenAi(request, images, server)
}

const CHANGED_MEANWHILE = 'The AI model was changed while it was being asked. Try again.'

/* ------------------------------------------------ one AI for a whole job */

/** The AI the phone's job was given, for all of its asks. */
export interface HeldAi {
  who: WhoAnswers
  /** The room, in tokens, that an ask needing `need` of them gets, its answer in it; with no `need`, the most there is. */
  room: (need?: number) => number
  /** Rejects as `complete` does. With `signal`, the request ends with it. `request.room` is what `room` gave. */
  ask: (request: CompletionRequest, signal?: AbortSignal) => Promise<CompletionResult>
}

/**
 * Who answers the phone, chosen once and held until the job is done. Null when
 * nobody can.
 *
 * Not `complete`, which chooses again at every ask. With nobody at the
 * computer that is the way a video's words could reach a paid server: LM
 * Studio is closed in the middle of a talk, and on Auto the rest of it goes to
 * the hosted one with the saved key. So the address and the model are taken
 * here, once, and no press in Settings moves a job that has started. On Auto
 * only a model on this computer is taken, and a server that is elsewhere is
 * asked nothing at all, not even its list; one that is elsewhere is taken only
 * when the person's own saved choice names it, which the page then says (`here`).
 * With a choice by name no other server is asked for anything.
 *
 * The hold can only end early: a server elsewhere that the person has left
 * since (Auto or LM Studio pressed, its key emptied) gets no more of the video.
 * The job then fails, and moves nowhere.
 *
 * A server with one model and none chosen is used as `directorStatus` uses it,
 * but nothing is saved: a message from a phone changes no setting.
 */
export async function holdAi(): Promise<HeldAi | null> {
  const config = directorConfig()
  const auto = config.provider === 'auto'
  const kept = auto ? keptHere(config) : null
  const servers: { config: OllamaConfig | OpenAiConfig; row: Promise<LlmStatus> }[] = []
  if (auto ? ollamaIsHere(config.ollama.baseUrl) : config.provider === 'ollama') servers.push({ config: config.ollama, row: ollamaStatus(config.ollama) })
  if (auto ? isLoopback(config.openai.baseUrl) : config.provider === 'openai') servers.push({ config: config.openai, row: openaiStatus(config.openai) })
  if (kept) {
    const aside = asOpenAi(config, kept)
    servers.push({ config: aside, row: openaiStatus(aside).then((row) => ({ ...row, aside: true as const })) })
  }
  const asked = await Promise.all(
    servers.map(async (server) => {
      const row = await server.row
      const only = !row.ready && onlyModelPatch(row, server.config.model) ? onlyChatModel(row.models ?? []) : null
      return { server: { ...server.config, model: only ?? server.config.model }, row: only ? { ...row, ready: true } : row }
    })
  )
  const usable = auto ? asked.filter(({ row }) => row.kind === 'local') : asked
  const picked = chooseProvider(config.provider, usable.map(({ row }) => row))
  const chosen = 'error' in picked ? undefined : usable.find(({ row }) => row.id === picked.id && row.aside === picked.aside)
  if (!chosen) return null
  const { server, row } = chosen
  const here = row.kind === 'local'
  const ready = async (signal?: AbortSignal): Promise<void> => {
    await afterTheWindow(signal)
    if (here) return
    const now = directorConfig()
    // The one model of a server may have been saved as the chosen one since: that is the same server and the same model.
    const same = (a: OllamaConfig | OpenAiConfig, b: OllamaConfig | OpenAiConfig): boolean => a.baseUrl === b.baseUrl && (a.model === b.model || a.model === server.model)
    const held = now.provider === config.provider && (row.id === 'ollama' ? same(now.ollama, config.ollama) : same(now.openai, config.openai) && now.openai.apiKey === config.openai.apiKey)
    if (!held) throw new Error(CHANGED_MEANWHILE)
  }

  if (row.id === 'ollama') {
    const most = await ollamaMostRoom(server)
    return {
      who: { label: here ? 'Ollama on this computer' : (modelRunsAt(server.model, row.elsewhere) ?? hostNameOf(server.baseUrl)), here },
      room: (need = Infinity) => ollamaRoom(need, most),
      ask: async (request, signal) => {
        await ready(signal)
        return completeOllama(request, [], server, signal)
      }
    }
  }
  const openai: OpenAiConfig = { ...config.openai, ...server }
  const lmStudio = here ? await lmStudioLoaded(openai) : null
  return {
    who: { label: here ? (lmStudio ? 'LM Studio on this computer' : 'The AI server on this computer') : hostNameOf(openai.baseUrl), here },
    room: () => lmStudio ?? DEFAULT_ROOM,
    ask: async (request, signal) => {
      await ready(signal)
      return completeOpenAi(request, [], openai, signal)
    }
  }
}

/**
 * The server elsewhere that the person chose by its name, answering or not. When
 * `holdAi` finds nobody the phone names it: "Open LM Studio there" is no help
 * with a server that refused the key.
 */
export function chosenElsewhere(): WhoAnswers | null {
  const { provider, ollama, openai } = directorConfig()
  const away = provider === 'openai' ? !isLoopback(openai.baseUrl) : provider === 'ollama' && !ollamaIsHere(ollama.baseUrl)
  const label = away ? hostNameOf(provider === 'openai' ? openai.baseUrl : ollama.baseUrl) : ''
  return label ? { label, here: false } : null
}

/** The room LM Studio loaded the model with; null when the server is not LM Studio, or does not know the model. */
async function lmStudioLoaded(config: OpenAiConfig): Promise<number | null> {
  try {
    const response = await fetchWithTimeout(lmStudioModelsUrl(config.baseUrl), {}, STATUS_TIMEOUT_MS, 'The server did not answer')
    return response.ok ? lmStudioRoom(await response.json(), config.model) : null
  } catch {
    return null
  }
}

/** The most this Ollama model may be asked with: what it can hold, up to MOST_OLLAMA_ROOM; the usual room when it does not say. */
async function ollamaMostRoom(config: OllamaConfig): Promise<number> {
  try {
    const response = await fetchWithTimeout(
      ollamaShowUrl(config.baseUrl),
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: config.model }) },
      STATUS_TIMEOUT_MS,
      'Ollama did not answer'
    )
    const most = response.ok ? ollamaMost(await response.json()) : null
    return most === null ? DEFAULT_ROOM : Math.min(MOST_OLLAMA_ROOM, most)
  } catch {
    return DEFAULT_ROOM
  }
}

/** Direct and Best clips ask several times in a row: the phone does not slip in between two of those. */
const WINDOW_NEXT_ASK_MS = 1_000

/**
 * The person at the computer goes first: an ask of the phone's starts only
 * when none of the window's is out. Neither is ever cut for the other.
 */
async function afterTheWindow(signal?: AbortSignal): Promise<void> {
  while (windowAsks > 0 || performance.now() - windowDoneAt < WINDOW_NEXT_ASK_MS) {
    signal?.throwIfAborted()
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  signal?.throwIfAborted()
}

/** The server on this computer, in use or kept: a press of LM Studio or Hosted makes the two change places. Never the hosted one. */
function serverHere(config: DirectorConfig): OpenAiConfig {
  const kept = keptHere(config)
  if (kept) return asOpenAi(config, kept)
  if (isLoopback(config.openai.baseUrl)) return config.openai
  throw new Error(CHANGED_MEANWHILE)
}

/**
 * Pictures for the model, as base64 JPEG.
 *
 * Downscaled first: a phone photograph is 12 megapixels and the model sees it
 * at a few hundred pixels a side, so the rest is upload and tokens spent on
 * detail nobody reads. `rotate()` with no argument honours the EXIF
 * orientation — a portrait shot would otherwise arrive on its side. A clear
 * part is laid on grey, for a JPEG makes it black, and a dark logo was a black
 * square to the model. A picture that will not open is left out; with none
 * left nothing is asked (`completeNow`).
 */
export async function encodeImages(paths: string[]): Promise<string[]> {
  const out: string[] = []
  for (const path of paths) {
    try {
      const buffer = await sharp(path)
        .rotate()
        .resize({ width: IMAGE_EDGE, height: IMAGE_EDGE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#808080' })
        .jpeg({ quality: 80 })
        .toBuffer()
      out.push(buffer.toString('base64'))
    } catch {
      // Skipped on purpose; see above.
    }
  }
  return out
}

/** What an ask that ran out of its time is refused with. */
export const NOT_IN_TIME = 'The model did not answer in time'

/**
 * One structured completion from Ollama. The body — the schema as `format`,
 * thinking off unless asked, pinned sampling — is `ollamaRequestBody`, in
 * shared/director/provider.ts, so the eval sends exactly the same thing.
 */
async function completeOllama(
  request: CompletionRequest,
  images: string[],
  config: OllamaConfig,
  signal?: AbortSignal
): Promise<CompletionResult> {
  const body = ollamaRequestBody(request, images, config.model)

  const started = Date.now()
  const response = await fetchWithTimeout(
    ollamaChatUrl(config.baseUrl),
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal },
    request.limitMs ?? COMPLETION_TIMEOUT_MS,
    NOT_IN_TIME
  )

  if (!response.ok) {
    /*
     * Ollama's error bodies are `{"error": "..."}` and the sentence inside is
     * the useful part — "model 'x' not found" is exactly what the user needs
     * to read. Shown whole; there is no key on this path.
     */
    const detail = await response.text().catch(() => '')
    throw new Error(`Ollama returned ${response.status}. ${clip(errorSentence(detail))}`.trim())
  }

  const answer = ollamaAnswer(await response.json())
  return { ...answer, provider: 'ollama', model: config.model, durationMs: Date.now() - started }
}

/**
 * The OpenAI-shaped endpoints that refused `reasoning_effort` and took the
 * same ask without it, for the rest of this app run: each keyed by its chat
 * URL and model (`refusalKey`), never by the key. Held in this process only:
 * never written to disk, never sent to the renderer, never logged.
 */
const refusesReasoningEffort = new Set<string>()

const refusalKey = (config: OpenAiConfig): string => `${openaiChatUrl(config.baseUrl)}\n${config.model}`

/** A refusal of a parameter, by status: the two a server answers to a field it does not take. */
const refusedAField = (status: number): boolean => status === 400 || status === 422

/**
 * One structured completion from an OpenAI-shaped server. The body —
 * `json_schema` strict, images as data URLs, `reasoning_effort: "none"`
 * unless thinking was asked for — is `openaiRequestBody` in
 * shared/director/provider.ts. The key, when there is one, goes only to this
 * endpoint and is stripped from anything that comes back as an error.
 *
 * A body that carried `reasoning_effort` and was answered 400 or 422 is asked
 * ONCE more without it (a hosted endpoint may refuse a field its model does
 * not take; unmeasured, so nothing depends on any server taking it). If that
 * second ask is answered, the endpoint and model are remembered for this run
 * (`refusesReasoningEffort`) and later asks leave the field out at once; if
 * it is refused too, the error is the second response's. A body without the
 * field is never asked again, and no other status is (a 401 or 429 is not a
 * refusal of a field: asking again would only send the key once more).
 *
 * Known, unmeasured: a one-off 400 from the server itself (a model still
 * loading) followed by a 200 also remembers the endpoint, so a model that
 * thinks by default thinks again until the app restarts; the cut-off retry
 * is then what stands. And each of the two posts has its own
 * COMPLETION_TIMEOUT_MS, so one complete() can run past the renderer's own
 * timers (Best clips' 3 minutes) if the refusal itself was slow.
 */
async function completeOpenAi(
  request: CompletionRequest,
  images: string[],
  config: OpenAiConfig,
  signal?: AbortSignal
): Promise<CompletionResult> {
  const key = refusalKey(config)
  const body = openaiRequestBody(request, images, config.model, { reasoningEffort: !refusesReasoningEffort.has(key) })
  const post = (sent: object): Promise<Response> =>
    askServer(
      config,
      openaiChatUrl(config.baseUrl),
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(sent),
        signal
      },
      request.limitMs ?? COMPLETION_TIMEOUT_MS,
      NOT_IN_TIME
    )

  const started = Date.now()
  try {
    let response = await post(body)

    if (!response.ok && carriesReasoningEffort(body) && refusedAField(response.status)) {
      // The refusal's own body is not shown: the second answer is what the user reads.
      await response.text().catch(() => '')
      response = await post(openaiRequestBody(request, images, config.model, { reasoningEffort: false }))
      if (response.ok) refusesReasoningEffort.add(key)
    }

    if (!response.ok) {
      /*
       * The body often explains the problem — a bad model name, a quota —
       * and it is worth showing. It is also the one place a key could be
       * echoed back, so the key is taken out of the whole of it, and only then
       * is it cut short for the screen.
       */
      const detail = await response.text().catch(() => '')
      throw new Error(
        `The server returned ${response.status}. ${redactKey(errorSentence(detail), config.apiKey)}`.trim()
      )
    }

    const answer = openaiAnswer(await response.json())
    return { ...answer, provider: 'openai', model: config.model, durationMs: Date.now() - started }
  } catch (err) {
    throw new Error(redactKey(err instanceof Error ? err.message : String(err), config.apiKey))
  }
}

/**
 * The sentence inside an API error body.
 *
 * Ollama says `{"error": "…"}`; the OpenAI shape says `{"error": {"message":
 * "…"}}`. Either way the sentence is what the user needs and the envelope is
 * not. Anything else is returned as it came.
 *
 * NOT clipped here. On the keyed path the clip belongs to `redactKey`, after
 * the key is taken out: cut first, and a key straddling the cut survives as a
 * prefix nothing matches. The keyless Ollama path clips for itself.
 */
function errorSentence(detail: string): string {
  try {
    const parsed = JSON.parse(detail) as { error?: unknown }
    if (typeof parsed.error === 'string') return parsed.error
    if (typeof parsed.error === 'object' && parsed.error !== null) {
      const message = (parsed.error as { message?: unknown }).message
      if (typeof message === 'string') return message
    }
  } catch {
    // Not JSON; the raw text will do.
  }
  return detail
}

/** A 4xx body can be a whole HTML page; the screen gets its first 400 characters. */
function clip(text: string): string {
  return text.length > 400 ? `${text.slice(0, 400)}…` : text
}
