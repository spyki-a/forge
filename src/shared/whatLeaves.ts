import { hostNameOf, isLoopback, modelRunsAt, ollamaIsHere, runsElsewhereLine, type LlmStatus, type PublicDirectorConfig } from './director/provider'

/**
 * What leaves this computer, behind the word Privacy on
 * Settings > Security, updates, logs.
 *
 * A list a person may rely on, so it has to be whole, and short, so that it is
 * read: one or two sentences a row, and no word of how a thing works. tests/whatLeaves.test.ts
 * finds every request main and the AI helper can make, and every address the
 * source names, and fails for one that belongs to no row here: a new one is
 * said on this list in the same change that makes it.
 *
 * Nothing here is measured or asked: the fixed rows are the app's, and the
 * AI's follow the addresses saved in Settings.
 */

/** One line of the list: a few words to find it by, then what goes and where. */
export interface LeavesRow {
  id: 'updates' | 'downloads' | 'links' | 'phone' | 'ai' | 'report'
  lead: string
  words: string
}

export const LEAVES_TITLE = 'Privacy'

/** What stays, and what every row under it shares. Photos are not said to stay: a hosted AI is sent copies of them. */
export const LEAVES_TOP = 'No account, no tracking. Your projects and videos stay on this computer. Only these go out, and each place sees your internet address:'

const UPDATES: LeavesRow = {
  id: 'updates',
  lead: 'Updates',
  words: 'About 15 seconds after it starts, 3dit reads one small file at downloads.3dit.meme, without a press. You can turn this off above.'
}

const DOWNLOADS: LeavesRow = {
  id: 'downloads',
  lead: 'Downloads you press',
  words:
    'From github.com, files.pythonhosted.org, huggingface.co, storage.googleapis.com and downloads.3dit.meme. Two things come by themselves: what the first depth move on a photo needs, and the person finder (250 KB) with the first video in a poster.'
}

const LINKS: LeavesRow = {
  id: 'links',
  lead: 'Links you paste',
  words: 'A link is read from its own site. What reads it, yt-dlp, comes from github.com, and a newer one when a link needs it.'
}

/** Where a phone can be connected (Settings > Telegram). Nobody is here when its link comes, so that is said. */
const LINKS_AND_PHONE: LeavesRow = {
  ...LINKS,
  lead: 'Links you paste or send from your phone',
  words: `${LINKS.words} With a link from your phone, all of it happens without a press here.`
}

/** From Connect, not from the first message: the key is checked there, and the six digits come that way too. */
const PHONE: LeavesRow = {
  id: 'phone',
  lead: 'Your phone, through Telegram',
  words:
    "From Connect until Disconnect, 3dit asks api.telegram.org for your messages with the key you gave it, and sends the answers there: the video's title, key points, times and words. Telegram keeps both and can read them."
}

const REPORT: LeavesRow = {
  id: 'report',
  lead: 'Report a problem',
  words: 'When you press Send: what you wrote, your email if you give it, the version, your system and the last lines of the log, to 3dit.meme.'
}

/** What the model is asked with (director/prompt.ts and its kin, bestclips/prompt.ts, posters/ask.ts; the photos, for Direct and Match photos, are main/director.ts `encodeImages`). */
const AI_THINGS = 'your brief, your lines in Narration, the words spoken in your clips, the names of your files, your notes on them, and small copies of your photos.'

/** Every press that asks an AI: nobody thinks of their photos beside Match photos when only Direct is said. */
const AI_PRESSES = 'Direct, Best clips, Find graphics, Divide it and Match photos'

const AI_GETS = `For ${AI_PRESSES} it gets what each needs: ${AI_THINGS}`

/** Where first, since the list is of what goes out. And all 3dit knows: what that program then does with it is not 3dit's to say. */
const AI_HERE = `3dit sends this only to the AI program on this computer, for ${AI_PRESSES}: ${AI_THINGS}`

/** What the phone's asks carry (shared/talkPrompts.ts): the title and the whole talk, each time, the first time with no question at all (main/phone/reader.ts `points`). */
const AI_PHONE = 'For your phone: the title and words of each video you send, again with each question, and what you ask.'
/** On Auto a phone's ask goes to an AI on this computer or to none: nobody is there to see which one answers. */
const AI_NOT_PHONE = 'On Auto it gets nothing from your phone.'

/** An Ollama that has not answered: only its own list says of a model with a plain name that it runs somewhere else. */
const OLLAMA_NOT_ASKED = "Some Ollama models run on Ollama's own servers. AI models says so when yours does."

/**
 * The AI's lines, one for each server that is not on this computer, or the one
 * line for all of them when they are. The hosted server is there only while its
 * key goes to it: without that it is asked nothing at all (`openaiConfigured`).
 * A kept hosted server is not asked either, so it has no line.
 */
function aiRows(config: PublicDirectorConfig | null, status: readonly LlmStatus[] | null, phone: boolean): LeavesRow[] {
  const row = (lead: string, ...words: string[]): LeavesRow => ({ id: 'ai', lead, words: words.join(' ') })
  const forPhone = phone ? [AI_PHONE] : []
  if (!config) return [row('Your AI', AI_GETS, ...forPhone, 'It goes to the AI chosen on AI models.')]
  /** The phone's line under a server elsewhere: it is asked only when it is the one chosen by name. */
  const phoneAt = (id: 'ollama' | 'openai'): string[] => (!phone ? [] : config.provider === id ? [AI_PHONE] : config.provider === 'auto' ? [AI_NOT_PHONE] : [])
  const rows: LeavesRow[] = []

  // Its host alone: the address itself may carry a key in its path.
  const at = (address: string): string => `Your AI at ${hostNameOf(address) || 'another address'}`
  const { baseUrl, model } = config.ollama
  const asked = status?.find((p) => p.id === 'ollama')
  const runsAt = modelRunsAt(model, asked?.elsewhere)
  const here = ollamaIsHere(baseUrl)
  if (!here) {
    rows.push(row(at(baseUrl), '3dit asks it which models it has.', AI_GETS, ...phoneAt('ollama'), ...(runsAt ? [runsElsewhereLine(runsAt)] : [])))
  } else if (runsAt) {
    rows.push(row(`Your AI, ${model.trim()}`, runsElsewhereLine(runsAt), AI_GETS, ...phoneAt('ollama')))
  }
  const notAsked = config.provider !== 'openai' && here && !runsAt && model.trim() !== '' && !asked?.models

  if (config.openai.keyGoes && !isLoopback(config.openai.baseUrl)) {
    rows.push(row(at(config.openai.baseUrl), '3dit asks it which models it has, with your key.', AI_GETS, ...phoneAt('openai')))
  }
  if (rows.length === 0) return [row('Your AI', AI_HERE, ...forPhone, ...(notAsked ? [OLLAMA_NOT_ASKED] : []))]
  return notAsked ? [...rows, row(`Your AI, ${model.trim()}`, OLLAMA_NOT_ASKED)] : rows
}

/**
 * The rows, top to bottom. `status` may be null: a cloud model is then known by
 * its name alone. `phone`: whether one can be connected in this app. An app
 * that says "Coming soon." asks Telegram nothing, so nothing here names it.
 */
export function whatLeaves(config: PublicDirectorConfig | null, status: readonly LlmStatus[] | null, phone: boolean): LeavesRow[] {
  return [UPDATES, DOWNLOADS, ...(phone ? [LINKS_AND_PHONE, PHONE] : [LINKS]), ...aiRows(config, status, phone), REPORT]
}
