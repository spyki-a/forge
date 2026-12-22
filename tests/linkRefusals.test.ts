/**
 * A link yt-dlp refused, in the person's words (fine-tuning Round 6, item 4).
 *
 * Every line below is yt-dlp's own, as 2026.08.19's sources write it
 * (extractor/youtube/_video.py around 4050-4075, extractor/common.py's
 * _login_hint and raise_login_required, extractor/youtube/_base.py's
 * _youtube_login_hint, extractor/instagram.py, YoutubeDL.py's format error),
 * fed through `humanError` as main does with the stderr tail, then through
 * `plainError` as the renderer does. Before this round the long ones were
 * "Something went wrong", the short ones showed yt-dlp's flags, and a 429 said
 * "check that it opens in a browser".
 */
import { describe, expect, it } from 'vitest'
import * as errorText from '@shared/errorText'
import {
  PLAIN_ENGINE_FAILED,
  PLAIN_ERROR_SENTENCES,
  PLAIN_FILE_UNREADABLE,
  PLAIN_LINK_AGE,
  PLAIN_LINK_BOT_CHECK,
  PLAIN_LINK_BUSY,
  PLAIN_LINK_DRM,
  PLAIN_LINK_NO_FORMAT,
  PLAIN_LINK_SIGN_IN,
  PLAIN_LINK_UNREADABLE,
  PLAIN_NO_ANSWER,
  PLAIN_NO_NETWORK,
  PLAIN_SERVER_BUSY,
  PLAIN_TOO_SLOW,
  SOMETHING_WENT_WRONG,
  plainError
} from '@shared/errorText'
import { humanError } from '@shared/ingest/args'

const COOKIES = 'Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies'
const YOUTUBE_HINT = `${COOKIES}. Also see  https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies  for tips on effectively exporting YouTube cookies`
const ANY_HINT = 'Use --cookies, --cookies-from-browser, --username and --password, --netrc-cmd, or --netrc (instagram) to provide account credentials. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies'

/** yt-dlp's ERROR lines, each with the sentence the person must get. */
const REFUSALS: readonly (readonly [string, string, string])[] = [
  ['bot check', `ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot. ${YOUTUBE_HINT}`, PLAIN_LINK_BOT_CHECK],
  ['bot check, a straight quote', `ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you're not a bot. ${YOUTUBE_HINT}`, PLAIN_LINK_BOT_CHECK],
  ['captcha', 'ERROR: [youtube] dQw4w9WgXcQ: Video unavailable. YouTube is requiring a captcha challenge before playback', PLAIN_LINK_BOT_CHECK],
  ['age', `ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm your age. This video may be inappropriate for some users. ${YOUTUBE_HINT}`, PLAIN_LINK_AGE],
  ['private', `ERROR: [youtube] dQw4w9WgXcQ: Private video. Sign in if you've been granted access to this video. ${YOUTUBE_HINT}`, PLAIN_LINK_SIGN_IN],
  ['members-only', 'ERROR: [youtube] dQw4w9WgXcQ: Join this channel to get access to members-only content like this video, and other exclusive perks.', PLAIN_LINK_SIGN_IN],
  ['registered users', `ERROR: [generic] abc: This video is only available for registered users. ${COOKIES}`, PLAIN_LINK_SIGN_IN],
  ['registered users who follow', `ERROR: [Instagram] Cx1abcdEFgh: This content is only available for registered users who follow this account. ${ANY_HINT}`, PLAIN_LINK_SIGN_IN],
  ['Instagram login page', `ERROR: [Instagram] Cx1abcdEFgh: The webpage request was redirected to the login page. You have exceeded the rate-limit for accessing posts anonymously. ${ANY_HINT}`, PLAIN_LINK_SIGN_IN],
  ['Instagram empty response', `ERROR: [Instagram] Cx1abcdEFgh: Instagram sent an empty media response. Check if this post is accessible in your browser without being logged-in. If it is not, then u${ANY_HINT.slice(1)}. Otherwise, if the post is accessible in browser without being logged-in, please report this issue on  https://github.com/yt-dlp/yt-dlp/issues?q= , filling out the appropriate issue template. Confirm you are on the latest version using  yt-dlp -U`, PLAIN_LINK_SIGN_IN],
  ['login details', `ERROR: [youtube:tab] x: Login details are needed to download this content. ${YOUTUBE_HINT}`, PLAIN_LINK_SIGN_IN],
  ['YouTube session rate limit', "ERROR: [youtube] dQw4w9WgXcQ: This content isn't available, try again later. The current session has been rate-limited by YouTube for up to an hour. It is recommended to use `-t sleep` to add a delay between video requests to avoid exceeding the rate limit. For more information, refer to  https://github.com/yt-dlp/yt-dlp/wiki/Extractors#this-content-isnt-available-try-again-later", PLAIN_LINK_BUSY],
  ['429 on the API page', 'ERROR: [youtube] dQw4w9WgXcQ: Unable to download API page: HTTP Error 429: Too Many Requests', PLAIN_LINK_BUSY],
  ['429 on the captions (meta.ts captionFetchFailure’s line, already without its prefix)', "Unable to download video subtitles for 'en': HTTP Error 429: Too Many Requests", PLAIN_LINK_BUSY],
  // A site that turned the request away for now (Round 10, 10.18): the video's own bytes, and the page.
  ['403 on the video', 'ERROR: unable to download video data: HTTP Error 403: Forbidden', PLAIN_LINK_BUSY],
  ['403 on the page', 'ERROR: [generic] abc: Unable to download webpage: HTTP Error 403: Forbidden (caused by <HTTPError 403: Forbidden>)', PLAIN_LINK_BUSY],
  ['403 with the sign-in hint', `ERROR: [somesite] x: Unable to download API page: HTTP Error 403: Forbidden. ${COOKIES}`, PLAIN_LINK_SIGN_IN],
  ['format', 'ERROR: [youtube] dQw4w9WgXcQ: Requested format is not available. Use --list-formats for a list of available formats', PLAIN_LINK_NO_FORMAT],
  ['DRM', 'ERROR: [generic] some-show: This video is DRM protected', PLAIN_LINK_DRM]
]

/** The ways the app wraps a line on its way to the screen. */
const WRAPS: readonly (readonly [string, (line: string) => unknown])[] = [
  ['as main rejects it (humanError on the stderr tail)', (line) => new Error(humanError(['[youtube] Extracting URL', line], 1))],
  ['through Electron’s invoke', (line) => new Error(`Error invoking remote method 'ingest:start': YtDlpExitError: ${humanError([line], 1)}`)],
  ['with a folder in it', (line) => `${humanError([line], 1)} (while writing to /Users/someone/Library/Application Support/3dit/downloads/x.part)`]
]

describe('plainError: a link yt-dlp refused says why in plain words', () => {
  for (const [what, line, sentence] of REFUSALS) {
    it(`${what}`, () => {
      for (const [how, wrap] of WRAPS) {
        const shown = plainError(wrap(line))
        expect(shown, `${what}, ${how}`).toBe(sentence)
        expect(shown).not.toMatch(/--[a-z]|github\.com|cookies|yt-dlp/i)
      }
    })
  }

  /*
   * A site's own sign-in message (Round 6 follow-up, item 4): raise_login_required
   * appends one fixed hint (common.py _login_hint) after whatever the site said,
   * so the hint alone says "sign in". The Twitter and Instagram lines are the
   * ones the review quoted (an earlier yt-dlp's wording of the site's own part);
   * the TikTok and Vimeo lines are 2026.08.19's (tiktok.py ~1011 and ~290,
   * vimeo.py ~1181, whose hint starts with a small "use").
   */
  const SESSION_COOKIES = 'Use --cookies for the authentication (--cookies-from-browser might not work). See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies'
  const SITES_OWN: readonly (readonly [string, string])[] = [
    ['Twitter', 'ERROR: [twitter] 1234: NSFW tweet requires authentication. Use --cookies, --cookies-from-browser, --username and --password, --netrc-cmd, or --netrc (twitter) to provide account credentials'],
    ['Twitter, the cookies hint', `ERROR: [twitter] 1234: NSFW tweet requires authentication. ${COOKIES}`],
    ['Instagram', 'ERROR: [Instagram] abc: Requested content is not available, rate-limit reached or login required. Use --cookies-from-browser or --cookies for the authentication'],
    ['TikTok private post', `ERROR: [TikTok] 7123456789: You do not have permission to view this post. Log into an account that has access. ${COOKIES}`],
    ['TikTok login page', `ERROR: [TikTok] 7123456789: TikTok is requiring login for access to this content. ${COOKIES}`],
    ['Vimeo by location', 'ERROR: [vimeo] 76979871: The requested video is not available. Authentication may be needed due to your location. If your IP address is located in Europe you could try using a VPN/proxy, or else use --cookies, --cookies-from-browser, --username and --password, --netrc-cmd, or --netrc (vimeo) to provide account credentials. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies'],
    ['the password hint', 'ERROR: [somesite] x: This post needs an account. Use --username and --password, --netrc-cmd, or --netrc (somesite) to provide account credentials'],
    ['the session cookies hint', `ERROR: [somesite] x: This post needs an account. ${SESSION_COOKIES}`]
  ]
  for (const [what, line] of SITES_OWN) {
    it(`a site’s own sign-in message with yt-dlp’s login hint: ${what}`, () => {
      for (const [how, wrap] of WRAPS) {
        const shown = plainError(wrap(line))
        expect(shown, `${what}, ${how}`).toBe(PLAIN_LINK_SIGN_IN)
        expect(shown).not.toMatch(/--[a-z]|github\.com|cookies|yt-dlp/i)
      }
    })
  }

  it('the bot check and the age gate carry the same hint and keep their own sentences (the hint’s rule is read last)', () => {
    const own = REFUSALS.filter(([, , sentence]) => sentence === PLAIN_LINK_BOT_CHECK || sentence === PLAIN_LINK_AGE).filter(([, line]) => line.includes(COOKIES))
    expect(own.map(([what]) => what)).toEqual(['bot check', 'bot check, a straight quote', 'age'])
    for (const [what, line, sentence] of own) {
      for (const [how, wrap] of WRAPS) expect(plainError(wrap(line)), `${what}, ${how}`).toBe(sentence)
    }
  })

  it('maps a line of 350 characters and more, which the length rule used to turn into "Something went wrong"', () => {
    const long = REFUSALS.filter(([, line]) => humanError([line], 1).length > 240)
    // Bot, age, private, the session limit, the Instagram lines, login details: the cookies hint makes each long.
    expect(long.length).toBeGreaterThanOrEqual(6)
    for (const [what, line, sentence] of long) {
      expect(plainError(humanError([line], 1)), what).toBe(sentence)
      expect(plainError(humanError([line], 1)), what).not.toBe(SOMETHING_WENT_WRONG)
    }
    // A long line of the same words padded past 350.
    const padded = `Sign in to confirm your age. ${'This video may be inappropriate for some users. '.repeat(8)}`
    expect(padded.length).toBeGreaterThan(350)
    expect(plainError(padded)).toBe(PLAIN_LINK_AGE)
  })

  it('a 429 is not a link to check in a browser, while a 404 still is', () => {
    expect(plainError('Unable to download API page: HTTP Error 429: Too Many Requests')).toBe(PLAIN_LINK_BUSY)
    expect(plainError('Unable to download webpage: HTTP Error 404: Not Found')).toBe(PLAIN_LINK_UNREADABLE)
    expect(plainError('Unsupported URL: https://example.com/x')).toBe(PLAIN_LINK_UNREADABLE)
  })

  it('a part of a video the site refused says the site’s sentence, not the engine’s (Round 10, 10.18)', () => {
    // What humanError makes of the tail when yt-dlp's ffmpeg is turned away; Windows gives its exit as an unsigned number.
    const raw = humanError(['https://example.com/v.mp4?x=1: Server returned 403 Forbidden (access denied)', 'ERROR: ffmpeg exited with code 1'], 1)
    expect(raw).toBe('ffmpeg exited with code 1: Server returned 403 Forbidden (access denied)')
    for (const line of [raw, raw.replace('code 1', 'code 4294967295'), raw.replace('code 1', 'code -1'), new Error(`Error invoking remote method 'ingest:start': YtDlpExitError: ${raw}`)]) {
      expect(plainError(line), String(line)).toBe(PLAIN_LINK_BUSY)
    }
    // Another answer from the server is still the engine's.
    expect(plainError('ffmpeg exited with code 1: Server returned 404 Not Found')).toBe(PLAIN_ENGINE_FAILED)
  })

  it('the director’s 429 keeps its own sentence (main/director.ts), and the network’s and the clock’s words keep theirs', () => {
    expect(plainError('The server returned 429. Too Many Requests')).toBe(PLAIN_SERVER_BUSY)
    expect(plainError('The server returned 429. Rate limit reached')).toBe(PLAIN_SERVER_BUSY)
    expect(plainError('Unable to download webpage: <urlopen error [Errno -3] Temporary failure in name resolution>')).toBe(PLAIN_NO_NETWORK)
    expect(plainError('Unable to download API page: Read timed out.')).toBe(PLAIN_TOO_SLOW)
    expect(plainError('Giving up after 10 retries')).toBe(PLAIN_NO_ANSWER)
  })

  it('a FILE whose name holds the same words is still a file: ffprobe’s line for it says the file sentence', () => {
    for (const name of ['Private video intro.mov', 'Too Many Requests.mov', 'DRM protected master.mxf', 'members-only content teaser.mp4', 'Requested format is not available.mp4', '403 Forbidden.mp4', 'HTTP Error 403.mp4', 'Server returned 403 Forbidden.mp4']) {
      expect(plainError(`/Users/someone/Movies/${name}: Invalid data found when processing input`), name).toBe(PLAIN_FILE_UNREADABLE)
      expect(plainError(`C:\\Users\\someone\\Videos\\${name}: Invalid data found when processing input`), name).toBe(PLAIN_FILE_UNREADABLE)
    }
  })

  it('ffmpeg’s own failure on a file whose name holds the same words is still the engine’s sentence', () => {
    for (const line of [
      'ffmpeg exited with code 1: [mov,mp4 @ 0x7f8] /Users/a/Wedding/Too Many Requests.mov: corrupt',
      'Conversion failed! /Users/a/DRM protected master.mxf',
      'ffmpeg exited with code 1 C:\\Users\\a\\age-restricted teaser.mp4',
      'ffmpeg exited with code 234: output /Users/a/Exports/Sign in to confirm your age.mp4',
      'ffmpeg exited with code 1: [mov,mp4 @ 0x7f8] /Users/a/Server returned 403 Forbidden.mp4: corrupt',
      'ffmpeg exited with code 1: Server returned 403 Forbidden.mp4: corrupt',
      'ffmpeg exited with code 1: could not open x: Server returned 403 Forbidden (access denied)'
    ]) {
      expect(plainError(line), line).toBe(PLAIN_ENGINE_FAILED)
    }
  })

  it('"Private video" alone is not a refusal (no rule on it): a sentence naming such a file is kept as written', () => {
    expect(plainError('Private video intro.mov is not in this project')).toBe('Private video intro.mov is not in this project')
  })

  it('a sentence naming a file with the 403 words is never the site’s refusal: that rule needs yt-dlp’s own whole phrase (10.18)', () => {
    expect(plainError('403 Forbidden.mp4 is not in this project')).toBe('403 Forbidden.mp4 is not in this project')
    expect(plainError('HTTP Error 403.mp4 is not in this project')).not.toBe(PLAIN_LINK_BUSY)
  })

  it('lines already plain stay as yt-dlp words them', () => {
    for (const line of [
      'Video unavailable',
      'Video unavailable. This video has been removed by the uploader',
      'Video unavailable. This video is private',
      'The uploader has not made this video available in your country',
      'This live event will begin in 3 hours.'
    ]) {
      expect(plainError(humanError([`ERROR: [youtube] dQw4w9WgXcQ: ${line}`], 1)), line).toBe(line)
    }
  })

  it('every PLAIN_LINK_ sentence is in PLAIN_ERROR_SENTENCES, comes back unchanged, and is shorter than the longest', () => {
    const exported = Object.entries(errorText).filter(([name, value]) => /^PLAIN_LINK_/.test(name) && typeof value === 'string')
    // Six refusals and the older unreadable line.
    expect(exported.map(([name]) => name).sort()).toEqual(expect.arrayContaining(['PLAIN_LINK_AGE', 'PLAIN_LINK_BOT_CHECK', 'PLAIN_LINK_BUSY', 'PLAIN_LINK_DRM', 'PLAIN_LINK_NO_FORMAT', 'PLAIN_LINK_SIGN_IN', 'PLAIN_LINK_UNREADABLE']))
    const longest = Math.max(...PLAIN_ERROR_SENTENCES.map((t) => t.length))
    for (const [name, value] of exported) {
      const sentence = value as string
      expect((PLAIN_ERROR_SENTENCES as readonly string[]).includes(sentence), name).toBe(true)
      expect(plainError(sentence), name).toBe(sentence)
      expect(plainError(plainError(sentence)), name).toBe(sentence)
      expect(sentence.length, name).toBeLessThan(longest)
      expect(sentence, name).not.toMatch(/—|Forge|yt-dlp|--/)
    }
  })
})
