import { describe, expect, it } from 'vitest'
import { FILE_WORD, LOG_FILE_EXTENSIONS, LOG_LINE_MAX, cleanMessage, redactText, withoutFileNames } from '@shared/logText'
import { ALL_EXTENSIONS } from '@shared/media'
import { LOOK_EXTENSION } from '@shared/look'
import { commandLine } from '@shared/render/graphFile'

/*
 * The log never holds a file's name or its folders (the owner's answer of
 * 2026-12-08 to docs/CHECKLIST.md's decision 2): src/shared/logText.ts,
 * withoutFileNames, run last in redactText, so on every line written AND on
 * every line read back for a report. The lines below are the shapes measured
 * on 2026-12-08: the bundled ffmpeg (darwin-arm64, "version 4.4") run on
 * files in a temp folder "Wedding 2026", Node's and Python's own messages,
 * main's own sentences, the export's command line on both systems, and the
 * Windows forms as strings (drive letters in either case, both slashes,
 * doubled backslashes, a share, ffmpeg's filter escapes, percent-encoding),
 * since this suite runs on both CI runners.
 */

const none = { home: '', secrets: [] as string[] }
/** Any of these surviving is a name or a folder of the person's. Assert absence of parts, never a whole snapshot. */
const PERSONAL = /Bride|Groom|Wedding|Śrī|take 2|camera|Rahul|Jane|Jana|Volumes|\bnas\b|Profiles|Weddings|é/i

const UUID = '0f8e7c2a-1b3d-4e5f-8a9b-0c1d2e3f4a5b'

/** [the line, the words around the name that must stay, the extension the name keeps]. */
const CORPUS: Array<[string, string, string]> = [
  // ffmpeg, measured: a missing input, bare, at the line's start.
  ["/Volumes/Work/Wedding 2026/Bride's 5.30pm (camera B) Śrī é.mp4: No such file or directory", ': No such file or directory', '.mp4'],
  ['/Volumes/Work/Wedding 2026/bad (take 2).mov: Invalid data found when processing input', ': Invalid data found when processing input', '.mov'],
  ['[Parsed_subtitles_0 @ 0x133f07020] Unable to open /Volumes/Work/Wedding 2026/miss:ing.ass', '[Parsed_subtitles_0 @ 0x133f07020] Unable to open ', '.ass'],
  ["[AVFilterGraph @ 0x133f06ea0] Error initializing filter 'subtitles' with args '/Volumes/Work/Wedding 2026/miss\\:ing.ass'", "Error initializing filter 'subtitles' with args '", '.ass'],
  ["[Parsed_movie_0 @ 0x153f04080] Failed to avformat_open_input '/Volumes/Work/Wedding 2026/Bride.mov'", 'Failed to avformat_open_input', '.mov'],
  ["movie='/Volumes/Work/Wedding 2026/Bride.mov': No such file or directory", ': No such file or directory', '.mov'],
  ['Error opening file /Volumes/Work/Wedding 2026/Bride cut.txt.', 'Error opening file ', '.txt'],
  // A name with no known extension: the whole name goes, and "Groom" is no extension to keep.
  ['/Volumes/Work/Wedding 2026/Bride.Groom: No such file or directory', ': No such file or directory', ''],
  ["Failed to set value '/Volumes/Work/Wedding 2026/Bride cut.txt' for option 'filter_complex_script': Invalid argument", "for option 'filter_complex_script': Invalid argument", '.txt'],
  // A quoted path with no known extension: the closing quote ends it, so the words after it stay.
  ["Failed to set value '/Volumes/Work/Wedding 2026/Bride graph' for option 'filter_complex_script': Invalid argument", "' for option 'filter_complex_script': Invalid argument", ''],
  ["Input #0, mov,mp4,m4a,3gp,3g2,mj2, from '/Volumes/Work/Wedding 2026/Bride's 5.30pm (camera B) Śrī é.mp4':", 'Input #0, mov,mp4,m4a,3gp,3g2,mj2, from ', '.mp4'],
  ["Output #0, mp4, to '/Volumes/Work/Wedding 2026/out [take 2].mp4':", 'Output #0, mp4, to ', '.mp4'],
  // Node's own messages, as the IPC wrapper writes them: an inner apostrophe is not escaped; a rename names two.
  ["media:probe failed: ENOENT: no such file or directory, open '/Volumes/Work/Bride's é (1).mp4'", 'media:probe failed: ENOENT: no such file or directory, open ', '.mp4'],
  ["project:save failed: ENOENT: no such file or directory, rename '/Volumes/Work/Bride a.forge' -> '/Volumes/Work/Groom b.forge'", "project:save failed: ENOENT: no such file or directory, rename '", '.forge'],
  // The AI helper's Python: double quotes when the name holds an apostrophe; doubled backslashes on Windows.
  ['[Errno 2] No such file or directory: "/Volumes/Work/Bride\'s é.mp4"', '[Errno 2] No such file or directory: ', '.mp4'],
  ["[Errno 2] No such file or directory: 'D:\\\\Weddings\\\\Bride 5.30pm.wav'", '[Errno 2] No such file or directory: ', '.wav'],
  // Windows forms: an account folder already "~", a drive letter in either case, an upper-case extension, a share.
  ["~\\Videos\\Wedding 2026\\Bride's 5.30pm (camera B).mp4: No such file or directory", ': No such file or directory', '.mp4'],
  ['d:/Weddings/Śrī & Rahul/clip [take 2].MOV: Invalid data found when processing input', ': Invalid data found when processing input', '.mov'],
  ['\\\\nas\\Weddings\\Bride and Groom.mov: No such file or directory', ': No such file or directory', '.mov'],
  ['{"path":"E:\\\\Weddings\\\\Bride.mov","ok":false}', '{"path":"', '.mov'],
  // ffmpeg's filter escapes on Windows: C\:/ and C\\:/.
  ["Error initializing filter 'subtitles' with args 'C\\:/Weddings/Bride\\:Groom.ass'", "with args '", '.ass'],
  ["Error initializing filter 'subtitles' with args 'c\\\\:/Weddings/Bride.ass'", "with args '", '.ass'],
  // The media address and a file: address, percent-encoded.
  ['GET forge-media://local/?p=D%3A%5CWeddings%5CBride%205.mov net::ERR_FILE_NOT_FOUND', ' net::ERR_FILE_NOT_FOUND', '.mov'],
  ['GET forge-media://local/?p=%2FVolumes%2FWork%2FBride.mov&v=2 failed', '&v=2 failed', '.mov'],
  ['GET forge-media://local/?p=~%2FMovies%2FWedding%202026%2FBride.mov failed', ' failed', '.mov'],
  // The same address on Windows (src/shared/mediaUrl.ts encodes the whole path) with NO known extension, so only the root and separator rules can catch it: a drive "%3A", and an account folder turned "~" then "%5C".
  ['GET forge-media://local/?p=D%3A%5CWeddings%5CBride%20Groom%5Cnotes failed', 'GET forge-media://local/?p=', ''],
  ['GET forge-media://local/?p=C%3A%5CUsers%5CJane%5CMovies%5CBride%20Groom%5Cdance failed', 'GET forge-media://local/?p=', ''],
  // A second path joined to the first by ";" with no space; a relative path with no space.
  ['/Volumes/Work/Bride a.mov;/Volumes/Work/Groom b.mov', '.mov;', '.mov'],
  ['thumbs/Bride.jpg and a/Groom/Wedding.mov were not found', ' and ', '.jpg'],
  ['Not allowed to load local resource: file:///D:/Weddings/Bride%20Groom.png', 'Not allowed to load local resource: ', '.png'],
  // A home outside any account folder, after the account rule: "~/..." with spaces and brackets.
  ['ingest failed: ~/Movies/Wedding 2026/Ceremony/Bride and groom first look 5.30pm (camera B) 3.mov', 'ingest failed: ', '.mov'],
  // main's own sentences that start with a bare name (src/main/imports.ts), after the wrapper and after Electron's handler line.
  ['media:import failed: Bride 5.30pm.jpg could not be read', 'media:import failed: ', '.jpg'],
  ["Error occurred in handler for 'media:import': Error: Bride and Groom 5:30pm.heic could not be converted — HEIC needs an HEVC decoder", "Error occurred in handler for 'media:import': Error: ", '.heic'],
  ['Bride 5.30pm.png could not be converted: bad seek', ' could not be converted: bad seek', '.png'],
  // A bare name with no space, in any sentence.
  ['[forge] could not read Bride_Groom_2026.MP4 today', '[forge] could not read ', '.mp4'],
  ["the look 'Bride-warm.forgelook' is from a newer app", "the look '", '.forgelook']
]

describe("what is never written: a file's name or its folders", () => {
  it('takes every measured shape out, keeping the words around it and the extension', () => {
    for (const [line, around, ext] of CORPUS) {
      const out = redactText(line, none)
      expect(out, line).not.toMatch(PERSONAL)
      expect(out, line).toContain(`${FILE_WORD}${ext}`)
      expect(out, line).toContain(around)
      // Through the writer's own step too, one line or two.
      expect(cleanMessage(line, none), line).not.toMatch(PERSONAL)
    }
  })

  it('takes the names out of a failed export\'s command line, on both systems, as commandLine quotes it', () => {
    const args = (platform: 'posix' | 'win32'): string[] =>
      platform === 'win32'
        ? ['-y', '-i', "D:\\Weddings\\Bride's 5.30pm.mp4", '-filter_complex_script', `~\\AppData\\Local\\Temp\\forge\\graph-${UUID}.txt`, 'D:\\Out\\Bride final.mp4']
        : ['-y', '-i', "/Volumes/Work/Wedding 2026/Bride's 5.30pm.mp4", '-i', '/Volumes/Work/Groom.mov', '-filter_complex_script', `/var/folders/ab/T/forge/graph-${UUID}.txt`, '/Volumes/Out/Bride_final.mp4']
    const lines = [
      `[forge] export failed — its graph is in /var/folders/ab/T/forge/graph-${UUID}.txt; the command: | ${commandLine('~/my claude/node_modules/@ffmpeg-installer/darwin-arm64/ffmpeg', args('posix'), 'darwin')}`,
      `[forge] export failed — its graph is in ~\\AppData\\Local\\Temp\\forge\\graph-${UUID}.txt; the command: | ${commandLine('C:\\Program Files\\3dit\\resources\\app.asar.unpacked\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe', args('win32'), 'win32')}`
    ]
    for (const line of lines) {
      const out = redactText(line, none)
      expect(out, line).not.toMatch(PERSONAL)
      // The app's own graph name stays (it holds nothing of the person's); its folders go.
      expect(out, line).toContain(`its graph is in graph-${UUID}.txt; the command:`)
      expect(out, line).not.toMatch(/var\/folders|AppData/)
      // The flags and the bundled ffmpeg stay.
      expect(out, line).toContain(' -y -i ')
      expect(out, line).toContain('-filter_complex_script')
      expect(out, line).toMatch(/@ffmpeg-installer[\\/](?:darwin-arm64|win32-x64)[\\/]ffmpeg/)
    }
  })

  it('keeps the app\'s own code paths, ffmpeg\'s stream text, addresses, versions and times untouched', () => {
    for (const line of [
      'at handler (file:///~/AppData/Local/Programs/3dit/resources/app.asar/out/main/index.js:1:23456)',
      'at handler (C:\\Program Files\\3dit\\resources\\app.asar\\out\\main\\index.js:12:5)',
      'at async Promise.all (index 0) | at file:///~/AppData/Local/Programs/3dit/resources/app.asar/out/renderer/assets/index-abc123.js:9:8',
      'at Object.<anonymous> (/Applications/3dit.app/Contents/Resources/app.asar/out/main/index.js:5:7)',
      'at open (node:internal/fs/promises:638:11) | at electron/js2c/browser_init:2:113',
      'at f (~/my claude/src/main/ipc.ts:10:3) and at g (src/shared/logText.ts:1:2)',
      'at h (~/my claude/node_modules/vitest/dist/index.js:3:4)',
      "spawn '~/my claude/node_modules/@ffmpeg-installer/darwin-arm64/ffmpeg' ENOENT",
      '[mov,mp4,m4a,3gp,3g2,mj2 @ 0x14b00dc00] moov atom not found',
      'Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1920x1080 [SAR 1:1 DAR 16:9], 30 kb/s, 25 fps',
      'Error while processing the decoded data for stream #0:0',
      'frame= 1000 fps= 30 q=28.0 size=    1024kB time=00:00:33.33 bitrate= 251.7kbits/s speed=1.02x',
      'Lavc58.134.100 libx264 at 0x7f8a1c000',
      'POST https://3dit.meme/api/report returned 500',
      'update check: https://api.github.com/repos/spyki-a/forge/releases/latest said 404',
      '3dit 0.1.0-beta.1 started (packaged); win32 10.0.22631, x64; Electron 44.12.1, Chrome 140.0',
      '2026-12-08T12:30:00.000Z error ipc project:open failed: the project could not be opened',
      'aspect 16:9 at 12:30:00, the AI helper said: ready',
      'open ~: refused',
      // Frames with no brackets (an anonymous function), whose path holds a space: the mounted disk image, a checkout in "my claude".
      '    at /Volumes/3dit 0.1.0-beta.1-arm64/3dit.app/Contents/Resources/app.asar/out/main/index.js:12:5',
      'Error: boom |     at async ~/my claude/out/main/index.js:3:4 |     at ~/my claude/out/main/index.js:5:6',
      // The AI helper's own Python frames: its pack's site-packages and its own forge_sidecar.
      'File "~/AppData/Local/3dit/python/1/Lib/site-packages/faster_whisper/transcribe.py", line 312, in transcribe',
      'File "~/my claude/sidecar/forge_sidecar/media.py", line 40, in probe',
      '[file].mov and [folder] were written by an earlier pass'
    ]) {
      expect(redactText(line, none), line).toBe(line)
    }
  })

  it('treats a media name as the person\'s even under a folder named like the app\'s code', () => {
    // .ts is a video extension AND a code one: only a code marker AND a code file is the app's.
    for (const line of ['at f (/Volumes/Work/src/main/Bride.mov:1:2)', 'open /Volumes/Work/out/main/Bride.mov failed', 'at (/Volumes/Bride.mov/app.asar/out/main/index.js:1:2)']) {
      expect(redactText(line, none), line).not.toMatch(PERSONAL)
    }
  })

  it('writes a folder as a folder', () => {
    expect(redactText('cwd /Volumes/Work/Wedding 2026/', none)).toBe('cwd [folder]')
  })

  it('keeps the words a filter or an address puts before the name', () => {
    // Measured on the bundled ffmpeg: -vf "subtitles=filename=<a folder with a space>/Bride caps.ass:fontsdir=<it>/fonts".
    const measured = "[AVFilterGraph @ 0x14c6040c0] Error initializing filter 'subtitles' with args 'filename=/Volumes/Work/Wedding 2026/Bride caps.ass:fontsdir=/Volumes/Work/Wedding 2026/fonts'"
    expect(redactText(measured, none)).toContain("with args 'filename=[file].ass:fontsdir=[file]")
    expect(redactText('subtitles=/Volumes/Work/Bride.ass', none)).toBe('subtitles=[file].ass')
    expect(redactText('name=Bride.mov', none)).toBe('name=[file].mov')
  })

  it('changes nothing when run again (a line read back for a report goes through it twice)', () => {
    const all = [
      ...CORPUS.map(([line]) => line),
      '[forge] could not read Bride.mov and [Bride].mov',
      "[AVFilterGraph @ 0x14c6040c0] Error initializing filter 'subtitles' with args 'filename=/Volumes/Work/Wedding 2026/Bride caps.ass:fontsdir=/Volumes/Work/Wedding 2026/fonts'",
      'subtitles=/Volumes/Work/Bride.ass',
      'GET forge-media://local/?p=/Volumes/Work/Bride.mov&x=1',
      'name=Bride.mov',
      '/Volumes/Work/Bride a.mov;/Volumes/Work/Groom b.mov'
    ]
    for (const line of all) {
      const once = redactText(line, none)
      expect(redactText(once, none), line).toBe(once)
      expect(withoutFileNames(withoutFileNames(once)), line).toBe(once)
    }
  })

  it('takes the name out before the cut, so no part of a name straddling the cut survives', () => {
    const name = '/Volumes/Work/Wedding 2026/Bride and Groom.mov'
    const out = cleanMessage('x'.repeat(LOG_LINE_MAX - 20) + ' ' + name + ' failed', none)
    expect(out.length).toBeLessThanOrEqual(LOG_LINE_MAX)
    expect(out).not.toMatch(PERSONAL)
    // A BARE name (no root) is the case the order decides: cut first, "Bride_Gro" has no extension and no rule would take it.
    const head = '[forge] could not read '
    const pad = 'x'.repeat(LOG_LINE_MAX - 1 - head.length - ' Bride_Gro'.length)
    const line = `${head}${pad} Bride_Groom_2026.mov`
    expect(line.slice(0, LOG_LINE_MAX - 1).endsWith(' Bride_Gro')).toBe(true)
    const bare = cleanMessage(line, none)
    expect(bare).not.toMatch(PERSONAL)
    expect(bare).toContain(`${FILE_WORD}.mov`)
  })

  it('still takes a saved key out of a path, and the account folder, before the name', () => {
    const key = 'made-up-key-in-a-folder-123'
    const out = redactText(`open /Users/jane/${key}/Bride.mov failed`, { home: '/Users/jane', secrets: [key] })
    expect(out).toBe('open [file].mov failed')
  })

  it('runs AFTER the account and home rules, so a path glued to a word (no root of its own) is still caught once it is "~"', () => {
    expect(redactText('cwd:/Users/jane/Wedding/Bride.mov', { home: '/Users/jane', secrets: [] })).toBe('cwd:[file].mov')
    expect(redactText('HOME:/Volumes/Work/jane doe/Bride.mov', { home: '/Volumes/Work/jane doe', secrets: [] })).toBe('HOME:[file].mov')
  })

  it('covers every media kind the app imports, the project and a saved look', () => {
    for (const ext of [...ALL_EXTENSIONS, 'forge', LOOK_EXTENSION]) expect(LOG_FILE_EXTENSIONS).toContain(ext)
  })

  it("takes out a camera's own bare file names too (AVCHD, broadcast, cinema raw, photo raw)", () => {
    const names = ['00012.MTS', 'clip.m2ts', 'A001_C002.MXF', 'take.braw', 'A001_C002.R3D', 'Bride.CR3', 'IMG_1.cr2', 'DSC_0042.NEF', 'DSC0001.ARW', 'shot.dng', 'X.RAF', 'P1.ORF', 'P2.RW2']
    for (const name of names) {
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
      const out = withoutFileNames(`ffprobe: ${name}: Invalid data found when processing input`)
      expect(out).toBe(`ffprobe: [file].${ext}: Invalid data found when processing input`)
      expect(out).not.toContain(name.slice(0, name.lastIndexOf('.')))
    }
  })
})
