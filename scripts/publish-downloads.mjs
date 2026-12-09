#!/usr/bin/env node
/**
 * `node scripts/publish-downloads.mjs <folder> [--dry-run]` puts a release's
 * two installers on the owner's own storage, then the update file that makes
 * every tester's app say the version is out.
 *
 * Run BY HAND, from the owner's Terminal on the Mac, after a CI run has built
 * both installers (download its two artifacts into one folder): a `v*` tag's
 * run from beta.2 on; for 0.1.0-beta.1 a MANUAL run at the commit the owner
 * checks, put again over the same addresses after each fix, and the tag's
 * own pair is not put (docs/PACKAGING.md, "Off GitHub"). Never CI, never the
 * app. It holds no key and reads none: wrangler's own sign-in
 * (`npx wrangler login`) is the owner's.
 *
 * What it does, in this order, and it stops at the first thing wrong:
 *
 *   1. The folder must hold exactly one .dmg and one .exe (anything else in
 *      it is left alone), each named exactly as electron-builder.yml's
 *      artifactName makes it for package.json's version:
 *      3dit-<version>-mac-arm64.dmg and 3dit-<version>-windows-x64.exe.
 *   2. No empty file, and none over WRANGLER_PUT_MAX_BYTES, which wrangler
 *      cannot put in one go.
 *   3. Each file's size and sha256, printed.
 *   4. With --dry-run: the exact wrangler commands it would run, and stop.
 *   5. Without it: each installer put at
 *      3dit-downloads/releases/<version>/<name> (served as
 *      https://downloads.3dit.meme/releases/<version>/<name>), then LAST the
 *      update file, {"version": <version>, "page": DOWNLOAD_PAGE}, at
 *      3dit-downloads/latest.json with a short cache lifetime. Last, so the
 *      notice never names a version whose files are not up: a put that fails
 *      stops the script before the update file is touched.
 *
 * The update file's address and the download page are the app's own
 * constants (src/shared/update.ts, imported here as release-tag.mjs imports
 * it: Node 24 strips the types), and the file is checked with the app's own
 * readUpdateFile before anything is put, so the script cannot write a file
 * the app would not read. wrangler runs through execFileSync with an argument
 * array, never a shell string. The real puts refuse to run on Windows, where
 * `npx` is a .cmd that Node runs only through a shell; --dry-run works there.
 */
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, readdirSync, statSync } from 'node:fs'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { load } from 'js-yaml'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { UPDATE_FILE_ADDRESS, DOWNLOAD_PAGE, readUpdateFile } = await import(
  pathToFileURL(join(root, 'src', 'shared', 'update.ts')).href
)

/** The owner's storage bucket, served at downloads.3dit.meme (the update file's host). */
const BUCKET = '3dit-downloads'
/**
 * The most wrangler puts in one `r2 object put`: 300 MiB. Read in wrangler
 * 4.172.1 (wrangler-dist/cli.js, MAX_UPLOAD_SIZE_BYTES = 314572800, checked
 * by its validateUploadSize before a remote put) on 2026-12-08.
 */
const WRANGLER_PUT_MAX_BYTES = 314_572_800
/** How long a cache may keep the update file: a minute, so a new version shows soon. */
const UPDATE_FILE_CACHE = 'public, max-age=60'

/** A refusal: one plain sentence and exit 1. */
function refuse(sentence) {
  console.error(sentence)
  process.exit(1)
}

/** For printing only: an argument with a space or a quote is shown quoted. */
const shown = (arg) => (/[\s"']/.test(arg) ? JSON.stringify(arg) : arg)

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const rest = args.filter((a) => a !== '--dry-run')
if (rest.length !== 1) refuse('Give one folder holding the .dmg and the .exe, and --dry-run to see what would be put.')
const folder = resolve(rest[0])

let entries
try {
  if (!statSync(folder).isDirectory()) refuse(`${folder} is not a folder.`)
  entries = readdirSync(folder)
} catch {
  refuse(`There is no folder at ${folder}.`)
}

// 1. The names, as electron-builder.yml makes them for package.json's version.
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const builder = load(readFileSync(join(root, 'electron-builder.yml'), 'utf8'))
const nameFor = (platform, ext) => {
  const arch = builder[platform].target[0].arch[0]
  return builder[platform].artifactName
    .replace('${productName}', builder.productName)
    .replace('${version}', version)
    .replace('${arch}', arch)
    .replace('${ext}', ext)
}
const want = { dmg: nameFor('mac', 'dmg'), exe: nameFor('win', 'exe') }

const installers = []
for (const ext of ['dmg', 'exe']) {
  const found = entries.filter((name) => name.toLowerCase().endsWith(`.${ext}`))
  if (found.length === 0) refuse(`There is no .${ext} in ${folder}. It needs ${want[ext]}.`)
  if (found.length > 1) refuse(`There is more than one .${ext} in ${folder} (${found.join(', ')}). Leave only ${want[ext]}.`)
  if (found[0] !== want[ext]) {
    refuse(`${found[0]} is not ${want[ext]}, the name electron-builder.yml makes for version ${version} (package.json). Nothing was put.`)
  }
  installers.push({ name: found[0], path: join(folder, found[0]) })
}

// 2. Within what one put can carry.
for (const file of installers) {
  file.bytes = statSync(file.path).size
  if (file.bytes === 0) refuse(`${file.name} is empty. Nothing was put.`)
  if (file.bytes > WRANGLER_PUT_MAX_BYTES) {
    refuse(`${file.name} is ${file.bytes} bytes, more than wrangler puts at once (${WRANGLER_PUT_MAX_BYTES} bytes). Nothing was put.`)
  }
}

// The update file, checked with the app's own reader before anything is put.
const latest = JSON.stringify({ version, page: DOWNLOAD_PAGE })
const read = readUpdateFile(JSON.parse(latest))
if (!read || read.version !== version || read.page !== DOWNLOAD_PAGE) {
  refuse(`The app would not read an update file naming ${version}. Nothing was put.`)
}
const host = new URL(UPDATE_FILE_ADDRESS).host
const latestKey = new URL(UPDATE_FILE_ADDRESS).pathname.slice(1)

// 3. Sizes and checksums.
const sha256 = (path) =>
  new Promise((done, fail) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => done(hash.digest('hex')))
      .on('error', fail)
  })
for (const file of installers) {
  file.sha256 = await sha256(file.path)
  console.log(`${file.name}  ${file.bytes} bytes  sha256 ${file.sha256}`)
  console.log(`  will be https://${host}/releases/${version}/${file.name}`)
}
console.log(`the update file, ${UPDATE_FILE_ADDRESS}: ${latest}`)

// 4. The commands, in the order they run; the update file last.
const put = (key, file, extra = []) => ['wrangler', 'r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--remote', ...extra]
const LATEST_FILE = '<a temporary latest.json>'
const plan = [
  ...installers.map((file) => put(`releases/${version}/${file.name}`, file.path)),
  put(latestKey, LATEST_FILE, ['--content-type', 'application/json', '--cache-control', UPDATE_FILE_CACHE])
]

if (dryRun) {
  console.log('--dry-run: these would run, in this order, and nothing was put:')
  for (const command of plan) console.log(`  npx ${command.map(shown).join(' ')}`)
  process.exit(0)
}

// 5. For real.
if (process.platform === 'win32') refuse('Run this on the Mac: on Windows, npx runs only through a shell. Nothing was put.')

const temp = mkdtempSync(join(tmpdir(), '3dit-publish-'))
let failed = null
try {
  const latestPath = join(temp, 'latest.json')
  writeFileSync(latestPath, latest)
  for (const command of plan) {
    const real = command.map((arg) => (arg === LATEST_FILE ? latestPath : arg))
    console.log(`running: npx ${real.map(shown).join(' ')}`)
    try {
      execFileSync('npx', real, { stdio: 'inherit' })
    } catch {
      failed = command
      break
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
if (failed) {
  refuse(`That put failed, so nothing after it ran${failed.includes(LATEST_FILE) ? '' : ': the update file still names the old version'}. Run this again once it is fixed.`)
}
console.log(`Done: ${version} is up, and ${UPDATE_FILE_ADDRESS} names it.`)
