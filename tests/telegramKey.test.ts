import { describe, expect, it } from 'vitest'
import { plainError, withoutKeys } from '@shared/errorText'
import { cleanMessage } from '@shared/logText'
import { BOT_KEY, isBotKey, keyIn } from '@shared/telegramKey'
import { KEY } from './fixtures/pretendTelegram'

/*
 * The key of a person's bot travels in the address of every request, so the
 * app knows its shape wherever a line is written, and finds it in what is
 * pasted. The one here opens nothing.
 */

/** As it may stand in an error, a line of the log, or what a person types. */
const WRITTEN: Record<string, string> = {
  'by itself': KEY,
  'in the address of a request': `Failed to parse URL from https://api.telegram.org/bot${KEY}/getMe`,
  'percent-encoded': `GET /bot${KEY.replace(':', '%3A')}/getUpdates`,
  'percent-encoded twice, in small letters': `next=%2Fbot${KEY.replace(':', '%253a')}`,
  'in quotes': `{"key":"${KEY}","bot":"x"}`,
  'in BotFather’s own words': `Use this token to access the HTTP API:\n${KEY}\nKeep your token secure`,
  'after a letter': `key=${KEY}, and more`
}
const SECRET = KEY.split(':')[1]

describe('the key in a line', () => {
  it.each(Object.entries(WRITTEN))('%s, it is gone from an error on screen, from a line of the log and from a line read back', (_, line) => {
    const clean = withoutKeys(line)
    expect(clean).not.toContain(SECRET)
    expect(clean).toContain('[key]')
    // The same answer at every asking: an expression shared with the `g` flag remembers where it stood.
    for (let i = 0; i < 3; i++) expect(withoutKeys(line)).toBe(clean)
    // And with no list of saved keys to go by: the phone may not be made yet.
    expect(cleanMessage(line, { home: '/Users/nobody', secrets: [] })).not.toContain(SECRET)
    for (let i = 0; i < 3; i++) expect(plainError(line)).not.toContain(SECRET)
  })

  it('leaves what is not one alone', () => {
    for (const line of ['at 12:34:56 the file was read', '1080:1920 yuv420p', 'took 12345: done', 'sha 2063e9:f2efe7', '10240:abcdef']) expect(withoutKeys(line)).toBe(line)
  })

  it('is a text, so that each reader makes an expression of its own', () => {
    expect(typeof BOT_KEY).toBe('string')
    expect(new RegExp(BOT_KEY).test(KEY)).toBe(true)
  })
})

describe('the key in what was pasted', () => {
  it('is found by itself, with spaces round it, and in BotFather’s whole message', () => {
    for (const pasted of [KEY, `  ${KEY}\n`, WRITTEN['in BotFather’s own words'], `Done! t.me/made_up_3dit_bot\n\n\`${KEY}\``]) expect(keyIn(pasted), pasted).toBe(KEY)
  })

  it('is the last one, where the whole chat was copied: a key made new stands below the old one', () => {
    const old = `7123456789:${'B'.repeat(35)}`
    expect(keyIn(`Use this token:\n${old}\n…\nYour token was replaced with a new one:\n${KEY}`)).toBe(KEY)
  })

  it('is not made of half of one, or of something else', () => {
    for (const pasted of ['', 'hello', KEY.slice(0, 30), SECRET, KEY.replace(':', ' '), `:${SECRET}`, `0${KEY}`, `${KEY}${'x'.repeat(60)}`]) expect(keyIn(pasted), pasted).toBeNull()
  })

  it('nothing but a key passes for one where an address is made of it', () => {
    expect(isBotKey(KEY)).toBe(true)
    for (const bad of [`${KEY}/`, ` ${KEY}`, `${KEY}\n`, `${KEY}/getMe?x=`, `../${KEY}`, '']) expect(isBotKey(bad), bad).toBe(false)
  })
})
