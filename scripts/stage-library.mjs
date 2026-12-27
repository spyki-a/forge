#!/usr/bin/env node
/**
 * Stage the library pack's tree from a development checkout's `assets/`
 * (docs/BETA.md R6), for `scripts/build-pack.mjs` to archive:
 *
 *   node scripts/stage-library.mjs assets dist/library-v2
 *   node scripts/build-pack.mjs dist/library-v2 dist/library-v2.tar.gz
 *
 * What goes in:
 * - `fonts/`: ONLY the faces on `PACK_FONTS` (src/shared/assets/packFonts.ts),
 *   each with its licence text from scripts/library-pack/licences/ beside it.
 *   The app's own faces are on the list, so the one folder libass is handed
 *   once the pack is installed (src/main/libassFonts.ts) holds every face the
 *   app's own folder holds. Every other font in assets/fonts stays out: the
 *   system and proprietary faces, the personal-use and demo faces, the
 *   commercial ones. A listed face missing from the source stops the staging:
 *   a pack that quietly lacks Anton is not the pack the list describes.
 * - `color/`, `transitions/`, `titles/`, `props_3d/`, `sfxx/`: as pack v1 has
 *   them, EXCEPT `sfxx/cinematic/`, which pack v1 never carried and whose
 *   credits are not settled (its CREDITS.md: preview files, one CC BY 4.0).
 * Dot files are skipped, as build-pack skips them.
 *
 * The output folder must not exist, or must be one this script staged before
 * (it holds `.staged-library`): it is emptied first, and nothing else is ever
 * removed. It may not be inside the source.
 *
 * Nothing is fetched and nothing is published: the archive is built and
 * uploaded by hand (docs/ASSETS.md, "Building and publishing a pack").
 */

import { readFileSync } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { transform } from 'esbuild'

/** The folders of pack v1 besides fonts/, copied as they are. */
const COPIED = ['color', 'transitions', 'titles', 'props_3d', 'sfxx']
/** Left out of a copied folder, by its path relative to the source, forward slashes. */
const LEFT_OUT = ['sfxx/cinematic']
const MARK = '.staged-library'

async function loadShared(file) {
  const source = await readFile(new URL(`../src/shared/assets/${file}`, import.meta.url), 'utf8')
  const { code } = await transform(source, { loader: 'ts', format: 'esm' })
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** Copy `from` to `to`, skipping dot files and anything on LEFT_OUT. Returns the number of files. */
async function copyTree(source, from, to) {
  let files = 0
  await mkdir(to, { recursive: true })
  for (const item of await readdir(from, { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue
    const full = join(from, item.name)
    if (LEFT_OUT.includes(relative(source, full).split(sep).join('/'))) continue
    if (item.isDirectory()) files += await copyTree(source, full, join(to, item.name))
    else if (item.isFile()) {
      await copyFile(full, join(to, item.name))
      files++
    }
  }
  return files
}

/** Every file under `dir`, relative, forward slashes, dot files skipped (build-pack's walk). */
async function walk(dir, base = dir, out = []) {
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (item.name.startsWith('.')) continue
    const full = join(dir, item.name)
    if (item.isDirectory()) await walk(full, base, out)
    else if (item.isFile()) out.push(relative(base, full).split(sep).join('/'))
  }
  return out.sort()
}

async function main() {
  const [sourceArg, outArg] = process.argv.slice(2)
  if (!sourceArg || !outArg) fail('usage: node scripts/stage-library.mjs <assets-dir> <out-dir>')
  const source = resolve(sourceArg)
  const out = resolve(outArg)
  if (out === source || out.startsWith(source + sep)) fail(`${out} is inside the source ${source}`)
  if (await exists(out)) {
    if (!(await exists(join(out, MARK)))) fail(`${out} exists and was not staged by this script; choose a new folder`)
    await rm(out, { recursive: true, force: true })
  }
  await mkdir(out, { recursive: true })
  await writeFile(join(out, MARK), 'staged by scripts/stage-library.mjs\n')

  const { PACK_FONTS, packFontProblems } = await loadShared('packFonts.ts')
  const licences = new URL('./library-pack/licences/', import.meta.url)

  const fontsOut = join(out, 'fonts')
  await mkdir(fontsOut, { recursive: true })
  const missing = []
  for (const font of PACK_FONTS) {
    const face = join(source, 'fonts', font.file)
    if (!(await exists(face))) {
      missing.push(font.file)
      continue
    }
    await copyFile(face, join(fontsOut, font.file))
    await copyFile(new URL(font.licenceFile, licences), join(fontsOut, font.licenceFile))
  }
  if (missing.length > 0) fail(`${missing.length} listed font(s) are not in ${join(source, 'fonts')}:\n  ${missing.join('\n  ')}`)

  const counts = { fonts: PACK_FONTS.length }
  for (const folder of COPIED) {
    const from = join(source, folder)
    if (!(await exists(from))) fail(`${from} is missing`)
    counts[folder] = await copyTree(source, from, join(out, folder))
  }

  // The same check build-pack makes before it writes anything.
  const staged = await walk(out)
  const problems = packFontProblems(staged, {
    head: (name) => readFileSync(join(out, ...name.split('/'))).subarray(0, 4),
    isCommittedLicence: (name, licenceFile) => {
      try {
        return readFileSync(new URL(licenceFile, licences)).equals(readFileSync(join(out, ...name.split('/'))))
      } catch {
        return false
      }
    }
  })
  if (problems.length > 0) fail(`the staged tree breaks the pack's font rules:\n  ${problems.join('\n  ')}`)

  console.log(`\n${out}`)
  for (const [folder, n] of Object.entries(counts)) console.log(`  ${folder.padEnd(12)}${n}`)
  console.log(`  left out    ${LEFT_OUT.join(', ')}; fonts not on src/shared/assets/packFonts.ts`)
  console.log(`\nThen: node scripts/build-pack.mjs ${outArg} <out.tar.gz>\n`)
}

await main()
