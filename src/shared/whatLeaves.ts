import { hostNameOf, isLoopback, modelRunsAt, ollamaIsHere, runsElsewhereLine, type LlmStatus, type PublicDirectorConfig } from './director/provider'

/**
 * What leaves this computer, on Settings > Security, updates, logs.
 *
 * A list a person may rely on, so it has to be whole. tests/whatLeaves.test.ts
 * finds every request main and the AI helper can make, and every address the
 * source names, and fails for one that belongs to no row here: a new one is
 * said on this list in the same change that makes it.
 *
 * Nothing here is measured or asked: the fixed rows are the app's, and the
 * AI's follow the addresses saved in Settings.
 */

/** One line of the list: a few words to find it by, then what goes and where. */
export interface LeavesRow {
  id: 'updates' | 'downloads' | 'links' | 'ai' | 'report'
  lead: string
  words: string
}

export const LEAVES_TITLE = 'What leaves this computer'

/** What stays, and what every row under it shares. Photos are not in the first list: a hosted AI is sent copies of them. The Notepad by its name, not "notes": those on a file go to the AI too. */
export const LEAVES_TOP =
  '3dit has no account and does not count what you do. Your projects, videos, recordings, exports and Notepad stay on this computer. Only these things go out. Each place sees your internet address, as any website does.'

const UPDATES: LeavesRow = {
  id: 'updates',
  lead: 'Updates',
  words:
    'About 15 seconds after it starts, 3dit reads one small file at downloads.3dit.meme to see if a newer version is out. It says nothing about you. You can turn this off above.'
}

const DOWNLOADS: LeavesRow = {
  id: 'downloads',
  lead: 'Downloads you press',
  words:
    'The AI helper comes from github.com and files.pythonhosted.org. Its models come from huggingface.co, storage.googleapis.com and downloads.3dit.meme, and the first depth move on a photo gets its own from huggingface.co. The Library comes from downloads.3dit.meme.'
}

const LINKS: LeavesRow = {
  id: 'links',
  lead: 'Links you paste',
  words: 'A link is read from its own site. The small program that reads it, yt-dlp, comes from github.com, and 3dit gets a newer one when a link needs it.'
}

const REPORT: LeavesRow = {
  id: 'report',
  lead: 'Report a problem',
  words: 'When you press Send, it sends what you wrote, your email if you give it, the version, your system and the last lines of the log to 3dit.meme.'
}

/** What the model is asked with (director/prompt.ts and its kin, bestclips/prompt.ts; the photos are main/director.ts `encodeImages`). */
const AI_THINGS = 'your brief, the words spoken in your clips, the names of your files, your notes on them, and small copies of your photos.'

const AI_GETS = `When it works for Direct, Best clips or Find graphics it gets what they need: ${AI_THINGS}`

/** Where first, since the list is of what goes out. And all 3dit knows: what that program then does with it is not 3dit's to say. */
const AI_HERE = `3dit sends this only to the AI program on this computer, for Direct, Best clips and Find graphics: ${AI_THINGS}`

/** An Ollama that has not answered: only its own list says of a model with a plain name that it runs somewhere else. */
const OLLAMA_NOT_ASKED = "Some Ollama models run on Ollama's own servers. AI models says so when yours does."

/**
 * The AI's lines, one for each server that is not on this computer, or the one
 * line for all of them when they are. The hosted server is there only while its
 * key goes to it: without that it is asked nothing at all (`openaiConfigured`).
 * A kept hosted server is not asked either, so it has no line.
 */
function aiRows(config: PublicDirectorConfig | null, status: readonly LlmStatus[] | null): LeavesRow[] {
  const row = (lead: string, ...words: string[]): LeavesRow => ({ id: 'ai', lead, words: words.join(' ') })
  if (!config) return [row('Your AI', AI_GETS, 'It goes to the AI chosen on AI models.')]
  const rows: LeavesRow[] = []

  // Its host alone: the address itself may carry a key in its path.
  const at = (address: string): string => `Your AI at ${hostNameOf(address) || 'another address'}`
  const { baseUrl, model } = config.ollama
  const asked = status?.find((p) => p.id === 'ollama')
  const runsAt = modelRunsAt(model, asked?.elsewhere)
  const here = ollamaIsHere(baseUrl)
  if (!here) {
    rows.push(row(at(baseUrl), '3dit asks it which models it has.', AI_GETS, ...(runsAt ? [runsElsewhereLine(runsAt)] : [])))
  } else if (runsAt) {
    rows.push(row(`Your AI, ${model.trim()}`, runsElsewhereLine(runsAt), AI_GETS))
  }
  const notAsked = config.provider !== 'openai' && here && !runsAt && model.trim() !== '' && !asked?.models

  if (config.openai.keyGoes && !isLoopback(config.openai.baseUrl)) {
    rows.push(row(at(config.openai.baseUrl), '3dit asks it which models it has, with your key.', AI_GETS))
  }
  if (rows.length === 0) return [row('Your AI', AI_HERE, ...(notAsked ? [OLLAMA_NOT_ASKED] : []))]
  return notAsked ? [...rows, row(`Your AI, ${model.trim()}`, OLLAMA_NOT_ASKED)] : rows
}

/** The rows, top to bottom. `status` may be null: a cloud model is then known by its name alone. */
export function whatLeaves(config: PublicDirectorConfig | null, status: readonly LlmStatus[] | null): LeavesRow[] {
  return [UPDATES, DOWNLOADS, LINKS, ...aiRows(config, status), REPORT]
}
