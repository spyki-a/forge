#!/usr/bin/env node
/**
 * `node scripts/release-tag.mjs [tag]` checks that a release tag is "v" +
 * package.json's version, read through the app's own tagVersion
 * (src/shared/update.ts), so a tag always names the version the installers
 * carry (docs/BETA.md R9). The tag is the argument, else GITHUB_REF_NAME.
 * The update notice no longer reads tags: it reads the bare version in
 * latest.json on downloads.3dit.meme, which scripts/publish-downloads.mjs
 * writes from package.json.
 *
 * Wrong: a GitHub annotation saying what to do, and exit 1. CI's package job
 * runs it on a tag before `npm ci` (a wrong tag packs nothing), and the
 * release job runs it again before making the draft, the private archive of
 * the release. The danger it closes: installers and a draft filed under a
 * version they do not carry.
 *
 * Right: it prints the version and the release's title (APP_NAME and the
 * version, "3dit 0.1.0-beta.1"), and when GITHUB_OUTPUT is set it writes
 * both there as `version=` and `title=` for the steps after it.
 *
 * Node 24 imports the two .ts files directly (it strips their types), as
 * ci.yml's helper-pack steps already do.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { tagVersion } = await import(pathToFileURL(join(root, 'src', 'shared', 'update.ts')).href)
const { APP_NAME } = await import(pathToFileURL(join(root, 'src', 'shared', 'appName.ts')).href)
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? ''

if (tagVersion(tag) !== version) {
  console.log(`::error::The tag '${tag}' is not v${version}, package.json's version. Tag v${version}, or change the version first.`)
  process.exit(1)
}

const title = `${APP_NAME} ${version}`
console.log(`tag ${tag}: version ${version}, release title "${title}"`)
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntitle=${title}\n`)
