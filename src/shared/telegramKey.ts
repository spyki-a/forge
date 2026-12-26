/**
 * The key of a person's own Telegram bot: "7123456789:AAF…", the bot's number,
 * a colon and 35 letters (BotFather's; Telegram promises no length).
 *
 * It travels in the ADDRESS of every request (`/bot<key>/getMe`), so whatever
 * prints an address prints the key: Node's own "Failed to parse URL from …"
 * holds it whole (measured with a made-up one). Its shape is therefore known to
 * everything that takes keys out of a line (errorText.ts, and with it the log,
 * the report and every sentence on screen).
 *
 * THIS FILE IMPORTS NOTHING: errorText.ts reads it, and that file was in the
 * ring that left the window blank (tests/importRings.test.ts).
 */

/**
 * Wherever a key may stand, as written or percent-encoded: wider than a real
 * one, since taking out too much of a log line costs nothing. In an address it
 * follows the letters "bot", so an expression that opens with \b misses it. As
 * text: each reader makes its own expression, because one shared with the `g`
 * flag answers every second `.test()` wrongly.
 */
export const BOT_KEY = '\\d{5,}(?::|%(?:25)?3[Aa])[A-Za-z0-9_-]{30,}'

/** The key in what was pasted, which may be BotFather's whole message; the last one in a whole chat, where the newest stands last. */
export function keyIn(text: string): string | null {
  return text.match(/(?<!\d)[1-9]\d{4,16}:[A-Za-z0-9_-]{30,64}(?![A-Za-z0-9_-])/g)?.at(-1) ?? null
}

/** Whether a text is a key and nothing else: asked before an address is ever made of it. */
export function isBotKey(text: string): boolean {
  return keyIn(text) === text
}
