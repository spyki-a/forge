import { lstatSync, lutimesSync, mkdirSync, readFileSync, readdirSync, readlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/*
 * One of every kind of file 3dit keeps in its folder (userData), by the names
 * its writers give them: read on 2026-12-25 from every `userData` join in
 * src/main and every cache_dir and models_dir in the AI helper. For the tests of
 * Clear (tests/appFiles.test.ts, tests/filesIpc.test.ts), which hold all but
 * the last group to be the same afterwards, byte for byte.
 */

const HEX16 = '0123456789abcdef'
export const HEX24 = '0123456789abcdef01234567'
const HEX32 = `${HEX16}${HEX16}`
const HEX40 = `${HEX32}01234567`
export const UUID = '01234567-89ab-4def-8123-456789abcdef'
const EXPORT = 'abcdef012345'

export const KEPT_FILES: readonly string[] = [
  // The person's own: settings (main/store.ts), the Notepad (main/notepad.ts), autosaves (ipc.ts writeAtomic).
  'settings.json',
  'settings.json.4242.tmp',
  'notepad.json',
  'notepad.json.tmp',
  'notepad.previous.json',
  'notepad.damaged-20261225143000.json',
  'autosave/p-m3x-abc123.forge',
  'autosave/p-m3x-abc123.forge.4242.tmp',
  // Pointed at by projects: ingest/download.ts, stems.ts and separate.py, ipc.ts voiceover:save, voice.ts.
  'downloads/youtube-dQw4w9WgXcQ.video-1080p.mp4',
  'downloads/youtube-dQw4w9WgXcQ.video-1080p.f137.mp4.part',
  'downloads/youtube-dQw4w9WgXcQ.video-1080p.title.txt',
  `stems/${HEX16}.vocals.wav`,
  `stems/${HEX16}.music.wav`,
  `stems/${HEX16}.voice.wav`,
  `stems/${HEX16}.instrumental.wav`,
  `stems/${HEX16}.music.wav.4242-7.part`,
  'voiceover/Voice-over 1.wav',
  'voiceover/Voice-over 1.webm',
  `voice/${HEX40}.wav`,
  // titles.ts, openCards.ts, assets/place.ts, imports.ts, depth.py.
  'titles/c-m3x-abc123.png',
  'titles/c-m3x-abc123.seq/00001.png',
  `titles/h-${HEX40}.png`,
  `titles/kept/${HEX40}.png`,
  `titles/e-${EXPORT}-0.png`,
  `titles/e-${EXPORT}-1.seq/00001.png`,
  `raster/${HEX16}.png`,
  'converted/123-456-Bride 5.30pm.png',
  'converted/77-88-IMG_2001.jpg',
  'converted/77-88-IMG_2001.jpg.4242-ab12cd.part',
  // What was cut out of the person's pictures (main/cutouts.ts), beside the prints made from it, which Clear does take.
  `cutouts/${HEX16}.matte.png`,
  `cutouts/${HEX16}.matte.png.part`,
  `helper-cache/parallax/${HEX16}/plane0.png`,
  `helper-cache/parallax/${HEX16}/manifest.json`,
  // looks.ts, ingest/meta.ts, reframe/analyse.ts, faces.py, separate.py, numba.
  'looks/v1/warm.cube',
  'url/youtube-dQw4w9WgXcQ/youtube-dQw4w9WgXcQ.captions.en.json3',
  'subjects/123-456-v3.json',
  `helper-cache/faces/123-456-${HEX16}.json`,
  `helper-cache/coreml/${HEX16}-1x4x3072x256/model.mlmodelc`,
  'helper-cache/numba/index.nbi',
  // media.py and Hugging Face's own layout, sidecar/install.ts, service.ts, lock.ts, assets/packs.ts.
  `models/files/${HEX16}-inst_hq_4.onnx`,
  `models/files/${HEX16}-inst_hq_4.onnx.4242-1.part`,
  `models/models--Systran--faster-whisper-small/blobs/${HEX40}`,
  'python/2/pack.json',
  'python/2/python/bin/python3',
  'python/downloads/2/numpy.whl',
  'python/in-use/4242',
  'python/.lock',
  'python-dev/2/pack.json',
  // The phone's (Settings > Telegram, main/phone/): the key, the videos it read, its lock.
  'phone/phone.json',
  'phone/talks/dQw4w9WgXcQ.json',
  'phone/.lock',
  'assets/.packs/library.json',
  'assets/library/fonts/Inter.ttf',
  'assets/.library.installing/fonts/Inter.ttf',
  // What an export leaves, yt-dlp, the log, the list of the Library.
  `tmp/graph-${UUID}.txt`,
  `tmp/captions-${UUID}.ass`,
  `tmp/look-${HEX32}.cube`,
  `caption-bake/${EXPORT}/00000.png`,
  `caption-bake/${EXPORT}/captions.txt`,
  'tools/yt-dlp',
  'tools/yt-dlp.json',
  'logs/main.log',
  'logs/main.1.log',
  'asset-catalog.json',
  // Chromium's own, in the same folder.
  'Preferences',
  'Local Storage/leveldb/000003.log',
  'Cache/Cache_Data/index',
  // In the folders Clear empties, under names 3dit does not give.
  'steady/notes.txt',
  `steady/${HEX24}.trf.bak`,
  `steady/${HEX24}0.trf`,
  'steady/Bride/first dance.mov',
  'moments/holiday.png',
  `moments/${HEX24}x/00001.png`,
  `moments/${HEX24}.pulling-me/00001.png`,
  'prints/my poster.png',
  `prints/${HEX16}.png`,
  `prints/${HEX16}-1274.png.bak`
]

/** What Clear takes: a motion file, a moment's frames, what a pull that died and a sweep cut short leave, and the pictures printed for a project that is not open. */
export const WORKING: readonly string[] = [
  `steady/${HEX24}.trf`,
  'steady/fedcba9876543210fedcba98.trf',
  `moments/${HEX24}/00001.png`,
  `moments/${HEX24}/00002.png`,
  `moments/${HEX24}.pulling-${UUID}/00001.png`,
  `moments/${HEX24}.pulling-sweep-${UUID}/00001.png`,
  `prints/${HEX16}-1274.png`,
  `prints/${HEX16}-1274.uncut.png`,
  `prints/${HEX16}-972.png.${UUID}.part`
]

/** Every folder, file and link under `dir` last touched `ago` milliseconds ago, folders after what is in them. A link's own time, not its target's. */
export function touchAll(dir: string, ago: number, now = Date.now()): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) touchAll(join(dir, entry.name), ago, now)
    else if (entry.isFile()) utimesSync(join(dir, entry.name), (now - ago) / 1000, (now - ago) / 1000)
    else {
      try {
        lutimesSync(join(dir, entry.name), (now - ago) / 1000, (now - ago) / 1000)
      } catch {
        // A disk that cannot set a link's own time: it stays new.
      }
    }
  }
  utimesSync(dir, (now - ago) / 1000, (now - ago) / 1000)
}

/** Each name written under `dir`, its own name (or `body`) in it. */
export function put(dir: string, names: readonly string[], body?: string): void {
  for (const name of names) {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), body ?? `the bytes of ${name}`)
  }
}

/** Every file and link under `dir` by its name from there, with its time and its bytes, and every folder. */
export function snapshot(dir: string, at = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const name of readdirSync(join(dir, at)).sort()) {
    const rel = at ? `${at}/${name}` : name
    const info = lstatSync(join(dir, rel))
    if (info.isDirectory()) {
      out[`${rel}/`] = 'a folder'
      Object.assign(out, snapshot(dir, rel))
    } else out[rel] = `${info.mtimeMs}:${info.isFile() ? readFileSync(join(dir, rel)).toString('base64') : `-> ${readlinkSync(join(dir, rel))}`}`
  }
  return out
}
