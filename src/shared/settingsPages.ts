/**
 * Settings' six pages, in the order their cards stand (UI Round 2, the owner's
 * drawing of 2026-12-25): each one's id, the name on its card and at the head of
 * its page, and the one word under it on the card.
 *
 * A name here is also what a sentence calls the place: "Settings > AI models"
 * stands in errorText.ts and in main's messages (tests/settingsPages.test.ts
 * holds every sentence that names a place in Settings to this list).
 *
 * THIS FILE IMPORTS NOTHING. The store, the window and main's sentences all
 * meet here, and a ring of files that import each other left the window blank
 * on 2026-12-24 with every test green (tests/importRings.test.ts).
 */
export const SETTINGS_PAGES = [
  { id: 'ai', name: 'AI models', words: 'Writing' },
  { id: 'voice', name: 'Voice models', words: 'Speech' },
  { id: 'helper', name: 'AI helper', words: 'Tools' },
  { id: 'telegram', name: 'Telegram', words: 'Phone' },
  { id: 'security', name: 'Security, updates, logs', words: 'Privacy' },
  { id: 'about', name: 'About 3dit', words: 'Version' }
] as const

export type SettingsPageId = (typeof SETTINGS_PAGES)[number]['id']
