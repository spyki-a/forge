import type { Transcript } from '../transcript'

/**
 * Keyword triggering for props and stickers.
 *
 * Deliberately model-free: the transcript already carries word-level timing, so
 * a match gives a frame-accurate insertion point for nothing. The engineering
 * here is not the matching — it is avoiding false positives, which is what makes
 * the difference between "this feels intentional" and "this fires constantly".
 * See docs/AUTOMATION.md §2.
 */

export interface PropTrigger {
  /** Catalog entry id of the prop or sticker. */
  assetId: string
  /** The catalogue's path: relative to the assets root, or absolute for one of the app's own props. */
  file: string
  name: string
  /** Words that fire it. Matched on whole tokens after light stemming. */
  tags: string[]
}

export interface TriggerOptions {
  /** The most props that may start in any one minute of the timeline. Zero or less places none. */
  perMinute: number
  /** Minimum gap before the SAME prop may fire again, in ms of the timeline. */
  cooldownMs: number
  fps: number
}

export interface TriggerHit {
  assetId: string
  file: string
  name: string
  /** Index of the word that fired it. */
  wordIndex: number
  /** Word that matched, for showing the user why this fired. */
  matchedWord: string
  tag: string
  startMs: number
}

export const DEFAULT_TRIGGER_OPTIONS: Omit<TriggerOptions, 'fps'> = {
  // A rate is something a user can reason about; a probability is not.
  perMinute: 4,
  cooldownMs: 12_000
}

/** Lowercase and strip punctuation. No stemming — see wordMatchesTag. */
export function normaliseToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, '')
}

/**
 * Inflections generated FROM a tag, rather than stemming the incoming word.
 *
 * Stemming both sides over-reaches: "flames" stems to "flam" while "flame"
 * stays whole, so they never meet — and loosening the stemmer to fix that is
 * exactly what starts matching "fired" to fire. Expanding a known base form is
 * bounded and predictable.
 *
 * "-ed" is deliberately absent: "fired" means dismissed far more often than it
 * means aflame, and a prop that fires on it feels broken.
 */
export function inflectionsOf(tag: string): string[] {
  const base = normaliseToken(tag)
  if (base.length < 3) return [base]

  const forms = new Set([base, `${base}s`, `${base}es`, `${base}ing`])
  // "flame" -> "flaming": a silent e is dropped before -ing.
  if (base.endsWith('e')) forms.add(`${base.slice(0, -1)}ing`)
  // "run" -> "running": a final consonant doubles.
  if (/[^aeiou]$/.test(base)) forms.add(`${base}${base.slice(-1)}ing`)
  return [...forms]
}

/**
 * Whole-token match, never substring.
 *
 * "fired" must not trigger the fire prop and "brainstorm" must not trigger
 * brain — substring matching gets both wrong, and it is the single most common
 * way this feature becomes annoying.
 */
export function wordMatchesTag(word: string, tag: string): boolean {
  return inflectionsOf(tag).includes(normaliseToken(word))
}

/**
 * Every word of a transcript that one of the props may be placed on, in the
 * order spoken. How many of them are used, and how far apart, is planPropClips'
 * to decide: only the timeline knows which of these words are ever heard.
 *
 * A word belongs to the first trigger with a tag that matches it, by the rule
 * wordMatchesTag states. The forms are looked up rather than compared one by
 * one: with the app's own props there are some 700 tags, and ten minutes of
 * speech took a third of a second to compare against them all.
 */
export function matchTriggers(transcript: Transcript, triggers: PropTrigger[]): TriggerHit[] {
  const byForm = new Map<string, { trigger: PropTrigger; tag: string }>()
  for (const trigger of triggers) {
    for (const tag of trigger.tags) {
      for (const form of inflectionsOf(tag)) {
        if (!byForm.has(form)) byForm.set(form, { trigger, tag })
      }
    }
  }

  const hits: TriggerHit[] = []
  for (const word of transcript.words) {
    const match = byForm.get(normaliseToken(word.text))
    if (!match) continue
    hits.push({
      assetId: match.trigger.assetId,
      file: match.trigger.file,
      name: match.trigger.name,
      wordIndex: word.index,
      matchedWord: word.text,
      tag: match.tag,
      startMs: word.startMs
    })
  }
  return hits
}

/**
 * The words each prop is placed on, by its display name.
 *
 * Filenames alone catch a fraction of real hits: `fire.png` should fire on
 * flame, burn, hot and lit as well as fire. Every one of the app's own props
 * (APP_PROP_FILES) has its entry here, because a name of two words has no word
 * of its own to fall back on.
 *
 * NO WORD BELONGS TO TWO PROPS, in any form inflectionsOf makes of it: "ring"
 * makes "ringing", so the bell may not have it. The first prop listed would
 * take the word and the other would never be seen. tests/keywords.test.ts holds
 * it over every pair.
 */
export const PROP_TAGS: Record<string, string[]> = {
  // Money.
  'cash stack': ['cash', 'salary', 'salaries', 'income', 'earn', 'paycheck', 'payday', 'bucks', 'paid'],
  'money bag': [
    'money', 'rich', 'wealth', 'wealthy', 'profit', 'million', 'millionaire', 'billion', 'fortune', 'jackpot'
  ],
  coin: ['coin', 'cent', 'penny', 'pennies', 'token', 'revenue'],
  'dollar sign': [
    'dollar', 'price', 'cost', 'pay', 'fee', 'cheap', 'expensive', 'budget', 'sale', 'discount', 'deal'
  ],
  'chart up': ['grow', 'growth', 'increase', 'rise', 'trend', 'stats', 'chart', 'graph', 'analytics', 'double'],
  'piggy bank': ['save', 'savings', 'bank', 'invest', 'investment', 'deposit', 'fund', 'afford'],
  gem: ['gem', 'diamond', 'rare', 'premium', 'luxury', 'precious', 'valuable', 'treasure', 'jewel'],

  // Ideas and how things work.
  lightbulb: [
    'idea', 'tip', 'trick', 'hack', 'insight', 'realise', 'realize', 'solution', 'creative', 'inspiration',
    'inspire', 'eureka'
  ],
  brain: [
    'brain', 'think', 'smart', 'mind', 'genius', 'learn', 'knowledge', 'psychology', 'memory', 'memories', 'mental',
    'intelligent', 'thought'
  ],
  target: ['target', 'goal', 'aim', 'focus', 'objective', 'hit', 'niche', 'precise', 'accurate', 'bullseye'],
  magnet: ['magnet', 'attract', 'attraction', 'hook', 'retention', 'sticky', 'irresistible'],
  key: ['key', 'secret', 'unlock', 'access', 'answer', 'essential', 'crucial'],
  lock: ['lock', 'locked', 'secure', 'security', 'safe', 'private', 'privacy', 'protect', 'password', 'guarantee'],
  'magnifying glass': [
    'search', 'research', 'discover', 'detail', 'inspect', 'analyse', 'analyze', 'investigate', 'clue', 'zoom',
    'closer'
  ],
  gear: ['gear', 'settings', 'automate', 'automation', 'automatic', 'workflow', 'engine', 'setup'],

  // Hype.
  fire: ['fire', 'flame', 'burn', 'hot', 'lit', 'heat', 'blaze', 'spicy'],
  rocket: [
    'rocket', 'launch', 'scale', 'fast', 'boost', 'skyrocket', 'speed', 'quick', 'viral', 'takeoff', 'startup'
  ],
  hundred: ['hundred', '100', 'percent', 'absolutely', 'exactly', 'facts', 'truth', 'perfect'],
  lightning: [
    'lightning', 'energy', 'power', 'powerful', 'electric', 'shock', 'instant', 'instantly', 'flash', 'bolt',
    'thunder', 'charge'
  ],
  bomb: ['bomb', 'boom', 'explode', 'explosion', 'blast', 'destroy', 'kaboom', 'bombshell', 'disaster'],
  trophy: [
    'trophy', 'win', 'winner', 'champion', 'award', 'victory', 'victories', 'success', 'successful', 'achieve',
    'achievement', 'prize', 'best'
  ],
  crown: ['crown', 'king', 'queen', 'royal', 'boss', 'legend', 'legendary', 'goat', 'throne', 'elite'],
  star: [
    'star', 'favourite', 'favorite', 'rating', 'famous', 'celebrity', 'celebrities', 'shine', 'amazing', 'awesome',
    'excellent', 'superstar'
  ],
  medal: ['medal', 'gold', 'rank', 'compete', 'competition', 'podium', 'expert', 'master', 'skill'],

  // Reactions.
  heart: ['heart', 'love', 'lovely', 'romantic', 'romance', 'adore', 'crush', 'sweetheart', 'darling', 'beloved'],
  'thumbs up': ['approve', 'agree', 'recommend', 'thumbs', 'solid', 'kudos', 'bravo', 'respect'],
  check: ['check', 'correct', 'complete', 'finish', 'confirm', 'tick', 'checklist'],
  cross: [
    'wrong', 'never', 'stop', 'avoid', 'fail', 'failure', 'mistake', 'error', 'cancel', 'reject', 'false', 'quit',
    'banned'
  ],
  warning: [
    'warn', 'careful', 'caution', 'danger', 'dangerous', 'risk', 'risky', 'alert', 'beware', 'attention', 'problem',
    'issue', 'scam'
  ],
  question: ['question', 'why', 'wonder', 'confused', 'confusing', 'curious', 'mystery', 'mysteries', 'doubt'],
  exclamation: [
    'important', 'urgent', 'wow', 'omg', 'seriously', 'listen', 'wait', 'breaking', 'crazy', 'insane',
    'unbelievable', 'huge'
  ],
  eyes: ['eye', 'watch', 'notice', 'peek', 'witness', 'visible', 'viewer'],

  // What a creator works with.
  phone: ['phone', 'mobile', 'scroll', 'swipe', 'smartphone'],
  camera: [
    'camera', 'photo', 'shoot', 'film', 'record', 'lens', 'photography', 'photographer', 'selfie', 'footage', 'snap'
  ],
  microphone: [
    'microphone', 'mic', 'podcast', 'voice', 'speak', 'speaker', 'sing', 'audio', 'interview', 'episode', 'guest',
    'host'
  ],
  megaphone: [
    'megaphone', 'announce', 'announcement', 'loud', 'shout', 'marketing', 'promote', 'promotion', 'advertise',
    'advert', 'campaign', 'news', 'publicity'
  ],
  bell: [
    'bell', 'notification', 'notify', 'subscribe', 'subscriber', 'reminder', 'remind', 'ding', 'follow', 'follower'
  ],
  play: ['play', 'video', 'stream', 'tutorial', 'clip', 'reel', 'content', 'replay'],
  clock: ['clock', 'deadline', 'timer', 'alarm', 'hurry', 'overnight', 'patience', 'countdown'],
  calendar: [
    'calendar', 'date', 'schedule', 'plan', 'tomorrow', 'daily', 'weekly', 'monthly', 'event', 'appointment',
    'weekend'
  ],

  // Celebrations.
  gift: ['gift', 'free', 'bonus', 'giveaway', 'surprise', 'reward', 'offer', 'christmas', 'unbox', 'freebie'],
  rings: [
    'ring', 'wedding', 'engaged', 'engagement', 'marry', 'married', 'marriage', 'propose', 'proposal', 'husband',
    'wife', 'vow', 'forever', 'groom'
  ],
  cake: [
    'cake', 'birthday', 'dessert', 'sweet', 'bake', 'slice', 'delicious', 'tasty', 'yummy', 'anniversary', 'sugar'
  ],
  champagne: ['champagne', 'cheers', 'toast', 'cocktail', 'bubbly', 'sip', 'reception', 'pour'],
  bouquet: [
    'bouquet', 'flower', 'floral', 'rose', 'bloom', 'bride', 'bridal', 'bridesmaid', 'garden', 'petal', 'blossom',
    'florist'
  ],
  balloons: ['balloon', 'party', 'parties', 'playful', 'float', 'festival', 'happy', 'joy', 'cheerful', 'carnival'],
  'party popper': [
    'celebrate', 'celebration', 'congratulations', 'congrats', 'hooray', 'yay', 'confetti', 'finally', 'milestone',
    'popper', 'tada', 'festive'
  ],

  // Later additions to the groups above.
  badge: [
    'badge', 'verified', 'verify', 'official', 'certified', 'certificate', 'authentic', 'trusted', 'trust', 'legit',
    'genuine', 'proof', 'proven', 'original'
  ],
  bitcoin: ['bitcoin', 'crypto', 'blockchain', 'btc', 'ethereum', 'web3', 'nft'],
  'chart down': ['decline', 'decrease', 'loss', 'crash', 'recession', 'plummet', 'slump'],
  'shopping cart': ['buy', 'shop', 'cart', 'purchase', 'checkout', 'customer', 'ecommerce'],
  'thumbs down': ['dislike', 'hate', 'worst', 'terrible', 'awful', 'boring', 'trash', 'garbage', 'suck', 'disagree'],
  skull: ['skull', 'dead', 'die', 'died', 'dying', 'death', 'kill', 'killed', 'deadly', 'rip', 'cooked', 'toxic'],
  arrow: ['arrow', 'direction'],
  siren: ['siren', 'emergency', 'police', 'sos', 'panic', 'ambulance', 'rescue'],

  // Tech. The product names bring the robot: no company's logo ships with the app.
  robot: [
    'robot', 'bot', 'chatbot', 'assistant', 'agent', 'chatgpt', 'gpt', 'openai', 'claude', 'anthropic', 'gemini',
    'grok', 'deepseek', 'perplexity', 'copilot', 'llm'
  ],
  'ai chip': ['chip', 'processor', 'gpu', 'cpu', 'hardware', 'compute', 'semiconductor', 'silicon'],
  sparkles: [
    'ai', 'generate', 'generated', 'generative', 'prompt', 'magic', 'magical', 'sparkle', 'shiny', 'glow',
    'midjourney', 'muse'
  ],
  'neural net': ['neural', 'network', 'algorithm', 'dataset', 'machine'],
  'chat bubble': ['chat', 'comment', 'reply', 'conversation', 'dm', 'texting'],
  laptop: ['laptop', 'computer', 'desktop', 'software', 'remote', 'freelance', 'freelancer'],
  code: ['code', 'coder', 'developer', 'dev', 'programming', 'programmer', 'javascript', 'python', 'html', 'api'],
  browser: ['website', 'site', 'web', 'browser', 'webpage', 'homepage', 'domain', 'seo'],
  cloud: ['cloud', 'upload', 'download', 'storage', 'backup', 'sync'],
  wifi: ['wifi', 'internet', 'online', 'connection', 'signal', 'router', 'hotspot', 'offline'],
  battery: ['battery', 'recharge', 'drained', 'exhausted', 'burnout', 'tired'],
  cursor: ['click', 'tap', 'cursor', 'pointer', 'button'],
  globe: [
    'world', 'global', 'worldwide', 'international', 'earth', 'planet', 'country', 'countries', 'abroad', 'travel'
  ],
  link: ['link', 'url', 'bio', 'connect', 'chain'],
  email: ['email', 'mail', 'inbox', 'newsletter', 'outreach'],
  hashtag: ['hashtag', 'tag', 'topic', 'keyword', 'caption'],
  'at sign': ['mention', 'username', 'account', 'profile', 'contact'],
  toggle: ['toggle', 'switch', 'enable', 'disable'],
  'game controller': ['game', 'gamer', 'controller', 'console', 'esports', 'player'],
  headphones: ['headphones', 'music', 'song', 'playlist', 'tune', 'melody'],
  'vr headset': ['vr', 'virtual', 'metaverse', 'headset', 'immersive', 'meta', 'simulation'],
  database: ['database', 'server', 'data', 'backend', 'sql', 'spreadsheet'],
  bug: ['bug', 'glitch', 'broken', 'buggy', 'debug'],

  // The library pack's old picture: listed in the drawer, never placed by word. Its own
  // empty list also keeps it from taking badge's words.
  'holographic badge': []
}

/**
 * The words for a prop, from its display name.
 *
 * The longest entry that stands in the name as WHOLE words: the name's own
 * where it has one, since no other can be longer, and "gold coin" gets the
 * coin's. Never as part of a word: "monkey" is not a key, nor "starfish" a
 * star. Else the name itself, when it is one word a transcript
 * can be asked for. Else nothing, and the prop is only placed by hand: a name of
 * two words matches no single word, and a name in another script normalises to
 * '', which is also what every Hindi or Telugu word spoken normalises to, so it
 * would fire on all of them.
 */
export function tagsForProp(name: string): string[] {
  const key = name.toLowerCase().trim()
  const inName = ` ${key.split(/[^\p{L}\p{M}\p{N}']+/u).join(' ')} `
  let longest = ''
  for (const known of Object.keys(PROP_TAGS)) {
    if (known.length > longest.length && inName.includes(` ${known} `)) longest = known
  }
  if (longest) return PROP_TAGS[longest]

  return key !== '' && normaliseToken(key) === key ? [key] : []
}
