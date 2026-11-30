import { parseModelJson, type CompletionRequest, type CompletionResult } from './provider'

/**
 * One structured question to a model, with the one retry this project knows it needs.
 *
 * Ollama has an open bug where `think: false` makes it drop the schema for
 * Gemma 4 and Qwen 3.5 (ollama/ollama #15260, #14645), and the answer comes
 * back as prose. So: ask with thinking off; if prose came back, ask once more
 * with thinking on and more room. Thinking costs seconds; the alternative is
 * the fallback every time, looking like a model failure.
 *
 * AN ANSWER CUT OFF at its token cap that does not parse gets the one retry
 * too, a different one: the same request with `THINKING_EXTRA_TOKENS` more
 * room, thinking still off (the answer needed room, not thought) and the user
 * prompt untouched (the model was answering in JSON). Measured on the Surface,
 * 2026-11-30: a thinking model spent 1,019 of a Best clips ask's 1,200 tokens
 * thinking, and the JSON stopped inside the third pick (`provider.ts` now
 * asks for no reasoning, and an empty answer cut off is `truncated` rather
 * than a throw). With no `maxTokens` (the body's `DEFAULT_MAX_TOKENS`) or 0,
 * there is no larger number to ask with, so there is no retry. Still ONE
 * retry in all: an answer is either cut off or not.
 *
 * Every caller that asks a model for JSON goes through this — the spine, the
 * look pass, the graphics pass and Best clips alike (docs/PLAN.md §4.1,
 * docs/CLIPS.md §6.6) — so the recovery cannot be present in one and
 * forgotten in the other.
 *
 * On the OpenAI shape thinking on means only that `openaiRequestBody` leaves
 * out its `reasoning_effort: "none"` (provider.ts); `think` itself is never
 * sent there. When the FIRST result's `provider` is 'openai', the not-JSON
 * retry also appends `JSON_ONLY_NUDGE` to the user prompt, as its own last
 * line, keeping the raised `maxTokens` (docs/CLIPS.md §6.6, "The ask").
 */

/** The line the OpenAI-shaped retry appends to the user prompt (§6.6). */
export const JSON_ONLY_NUDGE = 'Answer with the JSON object only.'

/** The note a retry leaves (shown with a run's notes, on screen): why the second ask, and how it differs. */
export function notJsonRetryNote(error: string, openai: boolean): string {
  return openai
    ? `the first answer was not JSON (${error}) — asked again for the JSON object only`
    : `the first answer was not JSON (${error}) — asked again with thinking on`
}

/** The note the cut-off retry leaves, beside `notJsonRetryNote`'s. */
export function outOfRoomRetryNote(): string {
  return 'the first answer ran out of room — asked again with more room'
}

/** How much more room the second attempt gets, either retry. */
export const THINKING_EXTRA_TOKENS = 800

/** Why `askStructured` asked a second time. */
export type RetryReason = 'not-json' | 'no-room'

export interface Asked {
  result: CompletionResult
  /** The parsed JSON, or why there is none. */
  parsed: { value: unknown } | { error: string }
  /** What happened on the way, for the notice. */
  notes: string[]
}

/**
 * An ask's answer as the passes settle it: the parsed value, or why there is
 * none. Either way `truncated` says the last answer was cut off, so a pass can
 * tell "ran out of room" from "could not be used".
 */
export type AskAnswer = { value: unknown; truncated: boolean } | { error: string; truncated?: boolean }

/** `askStructured`'s result as an `AskAnswer`: the one place each caller turns one into the other. */
export function answerOf(asked: Pick<Asked, 'parsed' | 'result'>): AskAnswer {
  return 'error' in asked.parsed
    ? { error: asked.parsed.error, truncated: asked.result.truncated }
    : { value: asked.parsed.value, truncated: asked.result.truncated }
}

export async function askStructured(
  complete: (request: CompletionRequest) => Promise<CompletionResult>,
  request: CompletionRequest,
  onRetry?: (why: RetryReason) => void
): Promise<Asked> {
  const notes: string[] = []
  let result = await complete({ ...request, think: false })
  let parsed = parseModelJson(result.text)
  if ('error' in parsed && result.truncated) {
    if ((request.maxTokens ?? 0) > 0) {
      onRetry?.('no-room')
      notes.push(outOfRoomRetryNote())
      result = await complete({ ...request, maxTokens: request.maxTokens! + THINKING_EXTRA_TOKENS, think: false })
      parsed = parseModelJson(result.text)
    }
  } else if ('error' in parsed) {
    onRetry?.('not-json')
    const openai = result.provider === 'openai'
    notes.push(notJsonRetryNote(parsed.error, openai))
    result = await complete({
      ...request,
      ...(openai ? { user: `${request.user}\n${JSON_ONLY_NUDGE}` } : {}),
      maxTokens: (request.maxTokens ?? 0) > 0 ? request.maxTokens! + THINKING_EXTRA_TOKENS : request.maxTokens,
      think: true
    })
    parsed = parseModelJson(result.text)
  }
  return { result, parsed, notes }
}
