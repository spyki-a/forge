/**
 * A language model, from whichever engine the user has.
 *
 * Same shape as speech (`src/shared/voice/provider.ts`), for the same reason:
 * the choice between a model on this machine and somebody's API is not ours to
 * make, and either side should be swappable without the rest of the app
 * noticing. Two ship, and they are two API SHAPES rather than two vendors:
 *
 *   ollama    Ollama's own API. Singled out because its `format` field takes
 *             a JSON schema and constrains decoding to it at the server —
 *             the primitive the whole plan architecture rests on
 *             (docs/LLM.md, docs/DIRECTOR.md §4) — and because its
 *             OpenAI-compatible endpoint does NOT honour a schema.
 *
 *   openai    Anything shaped like OpenAI's /v1/chat/completions, with the
 *             base URL, model and (optional) key supplied by the user. That
 *             shape is worth singling out because it is not only OpenAI's:
 *             LM Studio serves it on this machine at :1234, llama.cpp's
 *             `llama-server` serves it, and Gemini serves it behind a
 *             compatibility URL. So "local or hosted" is not a fork in the
 *             code — the same request reaches a model in LM Studio or a
 *             frontier model with a key, and the setting is about where the
 *             compute happens. Whether an endpoint is local is read off its
 *             address (`isLoopback`), because `auto` prefers the one that
 *             costs nothing per use.
 *
 * This module is the contract and the arithmetic around it — no network, no
 * filesystem — so the decisions are testable without either engine installed.
 * The part that talks to things is `src/main/director.ts`.
 */

import { redactKey } from '../voice/provider'
import { keyRule, withAddressScheme } from './keyBinding'

export { redactKey }

export type LlmProviderId = 'ollama' | 'openai'

/** What the user picked. `auto` means "whichever is actually usable". */
export type LlmProviderChoice = LlmProviderId | 'auto'

export interface OllamaConfig {
  /** Base URL of the Ollama server, without the `/api` path. */
  baseUrl: string
  /** A model tag Ollama has pulled, e.g. `gemma4:e2b`. Empty means not chosen. */
  model: string
}

export interface OpenAiConfig {
  /** Base URL including the version path, e.g. `http://127.0.0.1:1234/v1`. */
  baseUrl: string
  /** A model id the server lists, e.g. `google/gemma-4-e2b`. Empty means not chosen. */
  model: string
  /**
   * The user's key for the user's own account, when the endpoint wants one.
   *
   * A local server needs none. Held in the app's settings file, sent only to
   * the endpoint named here, never logged, never in an error message, and
   * never returned to the renderer — `publicConfig` is what crosses the
   * bridge.
   */
  apiKey: string
  /**
   * The address the key was saved for: its scheme, host and port
   * (`keyOriginOf`, shared/director/keyBinding.ts). The key goes only there;
   * another address in the Server box keeps it saved and unsent (security
   * review B7). Written by main alone (main/director.ts `setDirectorSettings`,
   * and once for a key saved before it existed, main/store.ts); absent or ''
   * binds the key to nothing. Never crosses the bridge either.
   */
  keyOrigin?: string
}

/** Where an OpenAI-shaped server is, as the person chooses it: LM Studio's place on this computer, or a hosted one. */
export type ServerSide = 'lmstudio' | 'hosted'

/** The OpenAI-shaped server that is not in use. It has no key: the one key there is stays bound to its own address. */
export interface OtherServer {
  side: ServerSide
  baseUrl: string
  model: string
}

export interface DirectorConfig {
  provider: LlmProviderChoice
  ollama: OllamaConfig
  /** The OpenAI-shaped server in use. Which side it is on is read from its address (`serverSide`). */
  openai: OpenAiConfig
  /**
   * The server of the other side, kept so that LM Studio and Hosted do not
   * write over each other (`onSide`). Beside the server in use and never
   * inside it: the published 0.1.0-beta.1 drops a field it does not know, so
   * a settings file written here opens there with the server in use whole.
   * Whatever rebuilds this object field by field must carry it: directorConfig
   * and setDirectorSettings (main/director.ts), and director() (main/store.ts).
   */
  other?: OtherServer
}

export const DEFAULT_OLLAMA: OllamaConfig = { baseUrl: 'http://127.0.0.1:11434', model: '' }

/** LM Studio's default server address, which is where a local OpenAI shape most often lives. */
export const DEFAULT_OPENAI: OpenAiConfig = { baseUrl: 'http://127.0.0.1:1234/v1', model: '', apiKey: '' }

export const DEFAULT_DIRECTOR: DirectorConfig = {
  provider: 'auto',
  ollama: DEFAULT_OLLAMA,
  openai: DEFAULT_OPENAI
}

/** The config as the renderer may see it: the key replaced by whether there is one. */
export interface PublicDirectorConfig {
  provider: LlmProviderChoice
  ollama: OllamaConfig
  /** `keyGoes`: whether the saved key is sent to this address (`keyRule`). Never the key, nor where it belongs. */
  openai: { baseUrl: string; model: string; hasKey: boolean; keyGoes: boolean }
  other?: OtherServer
}

export function publicConfig(config: DirectorConfig): PublicDirectorConfig {
  return {
    provider: config.provider,
    ollama: { ...config.ollama },
    openai: {
      baseUrl: config.openai.baseUrl,
      model: config.openai.model,
      hasKey: config.openai.apiKey.trim().length > 0,
      keyGoes: keyRule({ address: config.openai.baseUrl, apiKey: config.openai.apiKey, keyOrigin: config.openai.keyOrigin }).send
    },
    ...(config.other ? { other: { ...config.other } } : {})
  }
}

/* ------------------------------------------- LM Studio and Hosted, both kept */

/** What a side starts as, before the person gives it an address. */
const FRESH_SIDE: Record<ServerSide, { baseUrl: string; model: string }> = {
  lmstudio: { baseUrl: DEFAULT_OPENAI.baseUrl, model: '' },
  hosted: { baseUrl: '', model: '' }
}

const oppositeSide = (side: ServerSide): ServerSide => (side === 'lmstudio' ? 'hosted' : 'lmstudio')

/** The side of an address that is not empty: this computer is LM Studio's, anywhere else is Hosted. */
export function sideOf(baseUrl: string): ServerSide {
  return isLoopback(baseUrl) ? 'lmstudio' : 'hosted'
}

/**
 * The side of the server in use. An empty box has no side of its own: it is
 * the one the kept server is not on, so clearing LM Studio's address does not
 * make it Hosted.
 */
export function serverSide(config: { openai: { baseUrl: string }; other?: OtherServer }): ServerSide {
  if (config.openai.baseUrl.trim() !== '') return sideOf(config.openai.baseUrl)
  return config.other ? oppositeSide(config.other.side) : 'hosted'
}

/**
 * LM Studio or Hosted pressed: that side's server comes into use, with its
 * address and its model, and the one that was in use is kept. The key and the
 * address it is bound to are not part of the swap, so it still goes only
 * where it was saved for.
 */
export function onSide(config: DirectorConfig, side: ServerSide): DirectorConfig {
  const was = serverSide(config)
  if (was === side) return config
  const { baseUrl, model } = config.other?.side === side ? config.other : FRESH_SIDE[side]
  return {
    ...config,
    openai: { ...config.openai, baseUrl, model },
    other: { side: was, baseUrl: config.openai.baseUrl, model: config.openai.model }
  }
}

/**
 * The server to keep when the one in use gets the address `baseUrl`. An
 * address typed across (a hosted one in LM Studio's box) belongs to the other
 * side from then on, so the server it was typed over is kept, not lost.
 */
export function keptAside(config: DirectorConfig, baseUrl: string): OtherServer | undefined {
  const was = serverSide(config)
  if (baseUrl.trim() !== '' && sideOf(baseUrl) !== was) {
    return { side: was, baseUrl: config.openai.baseUrl, model: config.openai.model }
  }
  if (config.other) return config.other
  // LM Studio's box emptied, with nothing kept: only a hosted side beside it says whose box is empty (`serverSide`).
  return baseUrl.trim() === '' && was === 'lmstudio' ? { side: 'hosted', ...FRESH_SIDE.hosted } : undefined
}

/** The kept server, when it is on this computer: the only one of the two that Auto may ask. */
export function keptHere(config: { other?: OtherServer }): OtherServer | null {
  return config.other && isLoopback(config.other.baseUrl) ? config.other : null
}

/** What a provider says about itself, for the picker and for `auto`. */
export interface LlmStatus {
  id: LlmProviderId
  label: string
  kind: 'local' | 'hosted'
  ready: boolean
  /** Why not, when `ready` is false. Shown to the user, so no jargon. */
  reason: string | null
  /** The models the server offers, when it answered. */
  models?: string[]
  /** Those of its models that run somewhere else, and where (`ollamaRunsAt`). */
  elsewhere?: ModelElsewhere[]
  /** The kept server's row, asked only on Auto (`keptHere`). It is never the server in use. */
  aside?: true
}

/** A model a server lists and does not run itself. */
export interface ModelElsewhere {
  model: string
  host: string
}

/** One structured completion: a system prompt, a user prompt, and the shape the answer must take. */
export interface CompletionRequest {
  system: string
  user: string
  /**
   * A flat JSON schema (see conforms.ts). Sent to the decoder as its grammar.
   * Every ask of the window's has one (ipc.ts refuses one without). The phone's
   * asks for a talk's points have none: they were tried as plain lines, and the
   * second look, which thinks first, too (src/shared/talkPrompts.ts).
   */
  schema?: object
  /** Absolute paths of images to show the model, when it can see. */
  images?: string[]
  maxTokens?: number
  /**
   * Whether a thinking model may think before it answers.
   *
   * Off by default: a trace costs seconds on CPU and the schema has its own
   * `reasoning` field. But Ollama has an open bug where `think: false` makes
   * it drop `format` for Gemma 4 and Qwen 3.5, so the caller may turn this on
   * for a second try when the first answer came back as prose.
   */
  think?: boolean
  /**
   * Tokens the ask and its answer need together, when that is more than a plan
   * does: a whole talk. Only Ollama is told (`num_ctx`); an LM Studio model has
   * the room it was loaded with.
   */
  room?: number
  /** Milliseconds from the request itself, when that is less than a plan gets (COMPLETION_TIMEOUT_MS). */
  limitMs?: number
  /** Overrides the configured choice for one call. */
  provider?: LlmProviderChoice
}

/** What an ask about a picture is refused with when the picture cannot be opened: sent without it, the model describes one it never saw. */
export const PICTURE_NOT_OPENED = 'This photo could not be opened'

export interface CompletionResult {
  /** The raw text the model produced — parse it with `parseModelJson`. */
  text: string
  provider: LlmProviderId
  model: string
  promptTokens: number | null
  outputTokens: number | null
  durationMs: number
  /**
   * The decoder stopped at its token cap rather than at the end of the
   * answer. The text is almost certainly an unfinished object, and the user
   * should hear "ran out of room", not "does not parse".
   */
  truncated: boolean
}

/* ------------------------------------------------------------- the wire */

/**
 * What a server's answer comes down to, before anyone parses the JSON inside it.
 *
 * The request bodies and the answer readers live here, pure, rather than in
 * the main process's two clients, so that anything else that talks to a model
 * — the Director eval's relay (tests/eval/relay.ts), which has to send its
 * requests through a different door — sends byte for byte what the app sends
 * and reads the answer the way the app reads it.
 */
export interface ModelAnswer {
  text: string
  promptTokens: number | null
  outputTokens: number | null
  /** The decoder stopped at its token cap. */
  truncated: boolean
}

const countOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/**
 * Ollama's /api/chat body.
 *
 * `format` is the schema itself — the server constrains decoding to it, which
 * is the whole reason a plan can be trusted to have a shape (docs/DIRECTOR.md
 * §4). Thinking is off unless the caller asks, because a trace costs seconds
 * on CPU and the schema already has a `reasoning` field where thinking
 * belongs. Sampling is pinned (temperature 0, one candidate, fixed seed) for
 * repeatability on the same machine — knowing that it does not survive a
 * change of machine or quantisation, which is why the plan is saved in the
 * project rather than re-derived (§10.3).
 */
export function ollamaRequestBody(request: CompletionRequest, images: string[], model: string): object {
  return {
    model,
    stream: false,
    format: request.schema,
    think: request.think ?? false,
    // Kept loaded between passes; a cold load is most of the first call.
    keep_alive: '10m',
    options: {
      temperature: 0,
      seed: 7,
      top_k: 1,
      num_ctx: request.room ?? DEFAULT_ROOM,
      num_predict: request.maxTokens ?? DEFAULT_MAX_TOKENS
    },
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: request.user, ...(images.length > 0 ? { images } : {}) }
    ]
  }
}

/**
 * An OpenAI-shaped /chat/completions body.
 *
 * `response_format: json_schema` with `strict` is the same idea as Ollama's
 * `format`, and LM Studio, llama-server and the hosted APIs all take it.
 * Images travel as data URLs inside the user message, which is the one shape
 * every implementation agrees on.
 *
 * NO REASONING, unless the caller asks for thinking (`think: true`, the
 * not-JSON retry): `reasoning_effort: "none"`. Measured 2026-11-30 on LM
 * Studio with google/gemma-4-e2b: on the Surface, whose copy thinks by
 * default, a 300-token ask spent 297 tokens thinking and came back empty;
 * with this field it thought 0 and answered valid JSON in a quarter of the
 * time. `chat_template_kwargs.enable_thinking`, `reasoning.enabled` and
 * "/no_think" did nothing there. On the Mac, whose copy does not think by
 * default, the field was accepted and changed nothing. What a hosted
 * endpoint answers to it is unmeasured, and some refuse a parameter a model
 * does not take with a 400, so `options.reasoningEffort: false` leaves it
 * out, and main's client asks once more that way when the field is refused
 * (src/main/director.ts `completeOpenAi`).
 */
export function openaiRequestBody(
  request: CompletionRequest,
  images: string[],
  model: string,
  options: { reasoningEffort?: boolean } = {}
): object {
  const userContent =
    images.length > 0
      ? [
          { type: 'text', text: request.user },
          ...images.map((b64) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${b64}` } }))
        ]
      : request.user
  return {
    model,
    stream: false,
    temperature: 0,
    seed: 7,
    max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
    ...(request.think !== true && options.reasoningEffort !== false ? { reasoning_effort: NO_REASONING_EFFORT } : {}),
    ...(request.schema
      ? { response_format: { type: 'json_schema', json_schema: { name: 'plan', strict: true, schema: request.schema } } }
      : {}),
    messages: [
      { role: 'system', content: request.system },
      { role: 'user', content: userContent }
    ]
  }
}

/** The OpenAI shape's `reasoning_effort` on every ask that does not ask for thinking (`openaiRequestBody`). */
export const NO_REASONING_EFFORT = 'none'

/** Whether a body `openaiRequestBody` built carries `reasoning_effort`. */
export function carriesReasoningEffort(body: object): boolean {
  return 'reasoning_effort' in body
}

/**
 * The answer of a model that spent all its room before it wrote a word: a
 * thinking model whose trace ate the whole cap (the Surface, 2026-11-29 and
 * 2026-11-30). Empty, but cut off, so `askStructured` gives it the retry with
 * more room instead of the ask failing as "an empty answer".
 */
const cutOffBeforeAWord = (promptTokens: number | null, outputTokens: number | null): ModelAnswer => ({
  text: '',
  promptTokens,
  outputTokens,
  truncated: true
})

/** Ollama's answer, or a throw when it said nothing and was not cut off. */
export function ollamaAnswer(data: unknown): ModelAnswer {
  const d = (data ?? {}) as {
    message?: { content?: unknown }
    prompt_eval_count?: unknown
    eval_count?: unknown
    done_reason?: unknown
  }
  const text = typeof d.message?.content === 'string' ? d.message.content : ''
  if (!text.trim()) {
    if (d.done_reason === 'length') return cutOffBeforeAWord(countOf(d.prompt_eval_count), countOf(d.eval_count))
    throw new Error('The model returned an empty answer')
  }
  return {
    text,
    promptTokens: countOf(d.prompt_eval_count),
    outputTokens: countOf(d.eval_count),
    truncated: d.done_reason === 'length'
  }
}

/** An OpenAI-shaped answer, or a throw when it said nothing and was not cut off. */
export function openaiAnswer(data: unknown): ModelAnswer {
  const d = (data ?? {}) as {
    choices?: { message?: { content?: unknown }; finish_reason?: unknown }[]
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown }
  }
  const choice = d.choices?.[0]
  const text = typeof choice?.message?.content === 'string' ? choice.message.content : ''
  if (!text.trim()) {
    if (choice?.finish_reason === 'length') return cutOffBeforeAWord(countOf(d.usage?.prompt_tokens), countOf(d.usage?.completion_tokens))
    throw new Error('The model returned an empty answer')
  }
  return {
    text,
    promptTokens: countOf(d.usage?.prompt_tokens),
    outputTokens: countOf(d.usage?.completion_tokens),
    truncated: choice?.finish_reason === 'length'
  }
}

/** How long a plan may take. Prefill on a CPU-only laptop is seconds, not minutes; three minutes is generous. */
export const COMPLETION_TIMEOUT_MS = 180_000
/** How long to wait for a server to say it exists. */
export const STATUS_TIMEOUT_MS = 1_500
/**
 * Longest answer a plan can need when the caller gives no better number.
 *
 * Twelve segments at ~90 tokens each plus the wrapper. A flat 450 — the first
 * figure here — could not hold the schema's own `maxItems`, so long plans
 * were cut off at segment five and fell to the baseline every time.
 */
export const DEFAULT_MAX_TOKENS = 1_350

/**
 * The room, in tokens, an Ollama model is asked with, and what a model whose
 * room nobody says is counted as having.
 */
export const DEFAULT_ROOM = 8192
/** The most Ollama is asked for. It takes the memory at once, and a talk of two hours needs about 40,000. */
export const MOST_OLLAMA_ROOM = 32_768

/**
 * The `num_ctx` for an ask that needs `need` tokens: 8,192 doubled until it
 * fits, never over `most`. In steps, because Ollama loads the model again for
 * every other number, and the window's own asks are all at 8,192.
 */
export function ollamaRoom(need: number, most: number): number {
  let room = DEFAULT_ROOM
  while (room < need && room < most) room *= 2
  return Math.min(room, most)
}

/** What LM Studio says of its models (GET /api/v0/models): how much room the chosen one has. */
export function lmStudioRoom(data: unknown, model: string): number | null {
  const list = (data as { data?: unknown } | null)?.data
  const row = Array.isArray(list) ? list.find((m) => (m as { id?: unknown } | null)?.id === model) : undefined
  if (!row) return null
  const { loaded_context_length: loaded, max_context_length: most } = row as Record<string, unknown>
  if (typeof loaded === 'number' && loaded > 0) return loaded
  // Not loaded yet: the first ask loads it, with a room only LM Studio knows.
  return typeof most === 'number' && most > 0 ? Math.min(DEFAULT_ROOM, most) : DEFAULT_ROOM
}

/** The most an Ollama model can hold, from POST /api/show: `<family>.context_length`. Null when it does not say. */
export function ollamaMost(data: unknown): number | null {
  const info = (data as { model_info?: unknown } | null)?.model_info
  if (typeof info !== 'object' || info === null) return null
  const most = Object.entries(info).find(([key]) => key.endsWith('.context_length'))?.[1]
  return typeof most === 'number' && most > 0 ? most : null
}

/* ------------------------------------------------------------------ urls */

/** Does this address point at this machine? */
export function isLoopback(baseUrl: string): boolean {
  try {
    const host = new URL(withScheme(baseUrl)).hostname.replace(/^\[|\]$/g, '')
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0'
  } catch {
    return false
  }
}

function withScheme(url: string): string {
  const trimmed = url.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`
}

/**
 * The Ollama base with its path normalised.
 *
 * Users paste `http://localhost:11434`, `http://localhost:11434/`, and
 * sometimes the full `/api/chat` — as with the voice endpoint, two of those
 * three produce a doubled path and an unhelpful 404.
 */
function ollamaBase(baseUrl: string): string {
  const trimmed = (baseUrl.trim() || DEFAULT_OLLAMA.baseUrl).replace(/\/+$/, '')
  return withScheme(trimmed).replace(/\/api(\/(chat|tags|generate|show|version))?$/, '')
}

export function ollamaChatUrl(baseUrl: string): string {
  return `${ollamaBase(baseUrl)}/api/chat`
}

export function ollamaTagsUrl(baseUrl: string): string {
  return `${ollamaBase(baseUrl)}/api/tags`
}

export function ollamaShowUrl(baseUrl: string): string {
  return `${ollamaBase(baseUrl)}/api/show`
}

/**
 * An OpenAI-shaped base with its path normalised.
 *
 * The convention for these servers is that the base INCLUDES the version
 * path — LM Studio shows `http://localhost:1234/v1`, Gemini's compatibility
 * URL ends in `/v1beta/openai` — so the path is kept and only the endpoint
 * name is appended. A bare host with no path gets `/v1`, since that is what
 * every local server means by it; a pasted full endpoint has the endpoint
 * taken back off.
 */
function openaiBase(baseUrl: string): string {
  // No scheme typed: https, or http for this computer (security review B7; it was http for every address).
  const trimmed = withAddressScheme(baseUrl.trim() || DEFAULT_OPENAI.baseUrl).replace(/\/+$/, '')
  const stripped = trimmed.replace(/\/(chat\/completions|models)$/, '')
  try {
    const url = new URL(stripped)
    if (url.pathname === '' || url.pathname === '/') return `${stripped}/v1`
  } catch {
    // Not a URL at all; the caller will get a fetch error naming it.
  }
  return stripped
}

export function openaiChatUrl(baseUrl: string): string {
  return `${openaiBase(baseUrl)}/chat/completions`
}

export function openaiModelsUrl(baseUrl: string): string {
  return `${openaiBase(baseUrl)}/models`
}

/** LM Studio's own list of its models, which says the room each is loaded with; its /v1/models does not. */
export function lmStudioModelsUrl(baseUrl: string): string {
  return new URL('/api/v0/models', openaiBase(baseUrl)).href
}

/**
 * Is an OpenAI-shaped endpoint configured enough to try?
 *
 * An address, and a key unless the address is this machine — LM Studio and
 * llama-server want none, and demanding one would be inventing a requirement
 * the server does not have. Whether it is actually RUNNING is main's question.
 *
 * The key must be one that goes to THIS address (`keyRule`): a key saved for
 * another address, or for plain http across a network, does not make an
 * address elsewhere worth asking, so nothing is asked of it at all.
 */
export function openaiConfigured(config: OpenAiConfig | undefined): boolean {
  if (!config) return false
  if (config.baseUrl.trim().length === 0) return false
  return isLoopback(config.baseUrl) || keyRule({ address: config.baseUrl, apiKey: config.apiKey, keyOrigin: config.keyOrigin }).send
}

/* --------------------------------------------------------------- choosing */

/**
 * Which provider actually runs, given what the user asked for and what works.
 *
 * `auto` prefers the local one — not because it is better but because it is
 * the one that costs nothing per use, and a default that quietly starts
 * spending someone's credits is a bad default however good it sounds. Among
 * the local ones, the OpenAI shape (LM Studio, llama.cpp) first, then Ollama:
 * LM Studio with google/gemma-4-e2b is the only route ever measured here
 * (docs/EVAL.md), while Ollama has never been run against a real model here
 * and has the open think:false schema bug (ask.ts). Then a hosted endpoint —
 * local before hosted. The "nothing works" reasons follow the same order, so
 * a person with nothing installed is pointed at LM Studio first
 * (docs/BETA.md R10, 2026-12-08). An explicit choice is honoured or fails; the only thing
 * `auto` may do is fall back. Same rule as speech, same reasoning.
 *
 * The kept server's row (`aside`) counts on Auto when it is on this computer:
 * with LM Studio kept while Hosted is in use, "on this computer first" must
 * still mean LM Studio. "Local" is `kind`, which main reads from the address
 * and from the model: an Ollama model that runs on Ollama's own servers is not.
 */
export function chooseProvider(
  choice: LlmProviderChoice,
  available: LlmStatus[]
): { id: LlmProviderId; aside?: true } | { error: string } {
  const byId = (id: LlmProviderId): LlmStatus | undefined => available.find((p) => p.id === id && !p.aside)

  if (choice !== 'auto') {
    const picked = byId(choice)
    if (!picked) return { error: `There is no ${choice} model provider` }
    if (!picked.ready) return { error: picked.reason ?? `${picked.label} is not ready` }
    return { id: picked.id }
  }

  const ollama = byId('ollama')
  const openai = byId('openai')
  const kept = available.find((p) => p.aside)
  const here = [openai, kept, ollama].find((p) => p?.ready && p.kind === 'local')
  if (here) return here.aside ? { id: here.id, aside: true } : { id: here.id }
  const elsewhere = [ollama, openai].find((p) => p?.ready)
  if (elsewhere) return { id: elsewhere.id }

  // Nothing works: report every reason, so someone who meant to use their
  // key is not sent off to install Ollama. LM Studio's reason first, as above.
  const reasons = [openai, kept, ollama]
    .filter((p): p is LlmStatus => Boolean(p))
    .map((p) => `${p.label}: ${p.reason ?? 'not ready'}`)
  return {
    error: reasons.length > 0 ? `No model available. ${reasons.join('. ')}` : 'No model available'
  }
}

/** The name of the model that would answer now; empty when none does, or it is not known yet. */
export function modelNow(status: readonly LlmStatus[] | null, config: PublicDirectorConfig | null): string {
  if (!status || !config) return ''
  const picked = chooseProvider(config.provider, [...status])
  return 'error' in picked ? '' : ((picked.aside ? config.other : config[picked.id])?.model ?? '')
}

/** Where Ollama runs the models it does not run on the person's computer. */
export const OLLAMA_CLOUD = 'ollama.com'

/** One model of Ollama's /api/tags. The two `remote_` fields are there only when it runs somewhere else. */
export interface OllamaTag {
  name: string
  remote_model?: unknown
  remote_host?: unknown
}

/**
 * The host an Ollama model runs on when it is not the server that lists it,
 * or null. Ollama says so itself in /api/tags (`remote_model`, `remote_host`,
 * left out when empty: docs.ollama.com/api/tags, read 2026-12-25); an older
 * Ollama does not, and then the tag does (`gpt-oss:120b-cloud`, `glm-4.6:cloud`).
 * It matters because the words and photos go on to that host.
 */
export function ollamaRunsAt(tag: OllamaTag): string | null {
  const host = typeof tag.remote_host === 'string' ? hostNameOf(tag.remote_host) : ''
  if (host) return host
  if (typeof tag.remote_model === 'string' && tag.remote_model.trim() !== '') return OLLAMA_CLOUD
  const label = tag.name.trim().toLowerCase().split(':').slice(1).pop() ?? ''
  return label === 'cloud' || label.endsWith('-cloud') ? OLLAMA_CLOUD : null
}

/** Where the chosen model runs when it is not the server itself: as the server listed it, else by its name alone. */
export function modelRunsAt(chosen: string, elsewhere: readonly ModelElsewhere[] | undefined): string | null {
  const listed = elsewhere?.find((m) => hasModel([m.model], chosen))
  return listed ? listed.host : ollamaRunsAt({ name: chosen })
}

/** What a person is told of a model that runs somewhere else, wherever it is chosen or listed. */
export function runsElsewhereLine(host: string): string {
  const where = host === OLLAMA_CLOUD || host.endsWith(`.${OLLAMA_CLOUD}`) ? "on Ollama's own servers" : `at ${host}`
  return `This model runs ${where}, so what it is asked goes there.`
}

/** An address's host name without its port, '' when it is not an address. */
export function hostNameOf(address: string): string {
  if (address.trim() === '') return ''
  try {
    return new URL(withScheme(address)).hostname
  } catch {
    return ''
  }
}

/** Is this Ollama on this computer? An empty address is Ollama's own default, which is. */
export function ollamaIsHere(baseUrl: string): boolean {
  return isLoopback(ollamaBase(baseUrl))
}

/**
 * The model to preselect from what a server offers.
 *
 * Never an embedding model — `nomic-embed-text` cannot chat, and "the first
 * one in the list" picked it on the very machine this was written on. The
 * order is the order these were measured or designed for, newest first.
 * Matches anywhere in the id, because LM Studio names models `google/gemma-4-e2b`.
 */
const PREFERRED = [/gemma-?4\b/i, /qwen-?3\.5\b/i, /gemma-?3n\b/i, /gemma-?3\b/i, /qwen-?3\b/i, /llama-?3\.2\b/i]
const NOT_A_CHAT_MODEL = /embed|rerank|whisper|clip|text-embedding/i

export function suggestModel(models: string[]): string | null {
  const chat = models.filter((m) => !NOT_A_CHAT_MODEL.test(m))
  for (const pattern of PREFERRED) {
    const hit = chat.find((m) => pattern.test(m))
    if (hit) return hit
  }
  return chat[0] ?? null
}

/**
 * The model to use with none chosen (fine-tuning Round 7, item 4): the one
 * chat model when the server offers EXACTLY one, else null. Not
 * `suggestModel`, which names one whenever any exists: with two or more, the
 * person still chooses.
 */
export function onlyChatModel(models: string[]): string | null {
  const chat = models.filter((m) => !NOT_A_CHAT_MODEL.test(m))
  return chat.length === 1 ? chat[0] : null
}

/**
 * Is a chosen model among the ones a server offers?
 *
 * Ollama names every model with a tag and fills in `:latest` when none is
 * given, so a user who typed `gemma4` and a server that lists `gemma4:latest`
 * are talking about the same thing — and an exact comparison would tell them
 * to pull a model they already have. Other servers use exact ids.
 */
export function hasModel(models: string[], chosen: string): boolean {
  const want = chosen.trim()
  if (!want) return false
  const tagged = want.includes(':') ? want : `${want}:latest`
  return models.some((m) => m === want || m === tagged)
}

/* ---------------------------------------------------------------- parsing */

/**
 * The JSON object in a model's answer.
 *
 * With a schema enforced, a server returns bare JSON. Models that think out
 * loud put the thought in `<think>` tags first; hosted models wrap the answer
 * in a code fence or lead with a sentence; and a local server a user points
 * at may do any of these. So the thought is removed, the fence taken off, and
 * the text cut from the first `{` to the last `}` rather than trusted to
 * start with a brace. It must never depend on the provider behaving, because
 * the provider is the user's choice.
 */
export function parseModelJson(text: string): { value: unknown } | { error: string } {
  let body = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fence = body.match(/^```[a-z]*\s*([\s\S]*?)\s*```/i)
  if (fence) body = fence[1].trim()

  const first = body.indexOf('{')
  if (first === -1) return { error: 'The model returned no JSON object' }
  const last = body.lastIndexOf('}')
  /*
   * An opening brace with no closing one is not "no object" — it is the
   * common failure, an answer cut off at the token cap, and the message
   * should say so rather than send someone looking for a model that refused.
   */
  const cutOff = last < first
  const candidate = cutOff ? body.slice(first) : body.slice(first, last + 1)

  try {
    return { value: JSON.parse(candidate) as unknown }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    const hint = cutOff ? ' — the answer has no closing brace, so it was probably cut off' : ''
    return { error: `The model returned JSON that does not parse${hint}: ${detail}` }
  }
}
