import { fontFamilyFromFilename } from './assets/catalog'
import { PACK_FONTS, type PackFont } from './assets/packFonts'

/**
 * The credits on Settings > About 3dit: whose work the app is made with, and
 * under which licence.
 *
 * A licence is named here only where it was READ in the package itself
 * (2026-12-25: each npm package's package.json, each Python package's metadata
 * or licence file, each font's own name table, tests/packFonts.test.ts).
 * Where it was not, the name stands alone: FFmpeg, whose builds and wrappers
 * contradict each other; the models and yt-dlp, which are downloaded; and
 * colorama, which only the Windows helper has. tests/credits.test.ts holds the
 * lists to what the app and the helper ship.
 *
 * NO GITHUB LINKS (tests/noOwnerGitHub.test.ts), so names and no addresses.
 */

/** One line: what is found first, then the rest. */
export interface CreditLine {
  lead: string
  rest: string
}

export interface CreditGroup {
  title: string
  lines: CreditLine[]
}

export const CREDITS_TITLE = 'Credits and licences'
export const CREDITS_THANKS = '3dit is made with the work of these people. Thank you.'

/** What a person meets in the app, by what it does for them. */
const AT_WORK: CreditLine[] = [
  { lead: 'FFmpeg', rest: 'reads and writes the video files' },
  { lead: 'Electron, React, three.js', rest: 'the app itself' },
  { lead: 'Whisper, by OpenAI', rest: 'turns speech into words, in the form SYSTRAN made of it' },
  { lead: 'UVR-MDX-NET Inst HQ 4', rest: 'splits voice from music, from Ultimate Vocal Remover by Anjok07, aufr33 and its contributors' },
  { lead: 'BlazeFace, from Google MediaPipe', rest: 'finds faces to follow' },
  { lead: 'Selfie Segmenter, from Google MediaPipe', rest: 'finds the person in a video' },
  { lead: 'BiRefNet lite', rest: 'finds the subject of a photo' },
  { lead: 'Depth Anything V2 Small', rest: 'finds what is near and far in a photo' },
  { lead: 'yt-dlp', rest: "brings in a link's video" }
]

/** The emoji line is in the words OpenMoji asks for; every file is in OpenMoji's own wrapper. */
const LIBRARY: CreditLine[] = [
  { lead: 'Emoji', rest: 'All emojis designed by OpenMoji. License: CC BY-SA 4.0' },
  { lead: 'Title cards', rest: 'from OpenShot' },
  { lead: "The props' sounds", rest: 'real recordings by Joseph Sardin, from BigSoundBank. CC0 1.0 (public domain)' }
]

/** The licences as their packages write them, each with the packages under it. */
export const APP_PACKAGES: Readonly<Record<string, readonly string[]>> = {
  MIT: ['electron', 'react', 'react-dom', 'scheduler', 'zustand', 'three', 'tailwindcss', 'react-resizable-panels', 'tinykeys', '@img/colour'],
  ISC: ['lucide-react', 'semver'],
  'Apache-2.0': ['sharp', 'detect-libc'],
  'LGPL-3.0-or-later': ['sharp-libvips']
}

export const HELPER_PACKAGES: Readonly<Record<string, readonly string[]>> = {
  'PSF-2.0': ['Python', 'typing-extensions'],
  MIT: [
    'anyio', 'charset-normalizer', 'ctranslate2', 'faster-whisper', 'filelock', 'h11', 'narwhals', 'onnxruntime', 'platformdirs', 'pyyaml',
    'sounddevice', 'urllib3'
  ],
  'MIT-0': ['cffi'],
  ISC: ['librosa'],
  'BSD-2-Clause': ['decorator', 'numba'],
  'BSD-3-Clause': [
    'av', 'click', 'cloudpickle', 'fsspec', 'httpcore', 'httpx', 'idna', 'joblib', 'lazy-loader', 'pooch', 'protobuf', 'pycparser',
    'scikit-learn', 'scipy', 'soundfile', 'threadpoolctl'
  ],
  'Apache-2.0': ['absl-py', 'flatbuffers', 'huggingface-hub', 'mediapipe', 'msgpack', 'requests', 'tokenizers'],
  'Apache-2.0 OR BSD-2-Clause': ['packaging'],
  'BSD-2-Clause AND Apache-2.0 WITH LLVM-exception': ['llvmlite'],
  'BSD-3-Clause AND 0BSD AND MIT AND Zlib AND CC0-1.0': ['numpy'],
  'MPL-2.0': ['certifi'],
  'MPL-2.0 AND MIT': ['tqdm'],
  'LGPL-2.1-or-later': ['soxr']
}

/** In the helper's lists, with no licence read. */
export const HELPER_UNREAD: readonly string[] = ['colorama']

const FONT_LICENCES: Record<PackFont['licence'], string> = {
  'OFL-1.1': 'SIL Open Font License 1.1',
  'Apache-2.0': 'Apache License 2.0'
}

const byLicence = (packages: Readonly<Record<string, readonly string[]>>): CreditLine[] =>
  Object.entries(packages).map(([licence, names]) => ({ lead: licence, rest: names.join(', ') }))

/** Every face the app or the Library brings (the app's own are among the Library's), a family once. */
const fonts = (Object.keys(FONT_LICENCES) as PackFont['licence'][]).map((licence) => ({
  lead: FONT_LICENCES[licence],
  rest: [...new Set(PACK_FONTS.filter((f) => f.licence === licence).map((f) => fontFamilyFromFilename(f.file)))].join(', ')
}))

export const CREDITS: readonly CreditGroup[] = [
  { title: 'At work in it', lines: AT_WORK },
  { title: 'In the Library', lines: LIBRARY },
  { title: 'Fonts', lines: fonts },
  { title: "The app's code", lines: byLicence(APP_PACKAGES) },
  { title: "The AI helper's code", lines: [...byLicence(HELPER_PACKAGES), { lead: 'On Windows also', rest: HELPER_UNREAD.join(', ') }] }
]
