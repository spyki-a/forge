import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
 * The app needs nothing of the owner's on GitHub (the owner's decision of
 * 2026-12-08: after the launch the repository github.com/spyki-a/forge is
 * PRIVATE, and the app, the guide and the website stay public). So nothing
 * in src/ names api.github.com at all, nor a github.com address of any owner
 * but the third parties the app really downloads from: the AI helper's
 * interpreter (github.com/astral-sh/python-build-standalone) and yt-dlp's own
 * release (github.com/yt-dlp/yt-dlp). The owner's name appears nowhere.
 *
 * The update check (src/shared/update.ts) and the Report card
 * (src/shared/report.ts) left GitHub in piece 1 of the run "Beta, off
 * GitHub"; the asset packs' addresses move in piece 2, which empties
 * TEMPORARY below. Read by text, comments included: a comment that names the
 * owner's GitHub is as wrong as an address.
 */

const ROOT = join(__dirname, '..')
const SRC = join(ROOT, 'src')

/** Third-party owners whose GitHub releases the app downloads from. */
const ALLOWED_OWNERS = ['astral-sh', 'yt-dlp']
/** The owner's own name on GitHub: in no file of src/ but the ones TEMPORARY still lists. */
const OWNER = 'spyki-a'
/** Files that may still name the owner's GitHub until piece 2 moves the packs to downloads.3dit.meme. Piece 2 empties this. */
const TEMPORARY = new Set(['src/shared/assets/pack.ts'])

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return walk(path)
    return /\.(ts|tsx|mts|cts|js|mjs|cjs|html|css|json)$/.test(e.name) ? [path] : []
  })
}

const files = walk(SRC).map((path) => ({ name: relative(ROOT, path).split(sep).join('/'), text: readFileSync(path, 'utf8') }))

/**
 * Every github.com address's owner in a text: the first path part after the
 * host. A template part ("${OWNER_REPO}") is read through the same file's
 * `const NAME = 'owner/repo'`, so an owner held in a name is not passed over.
 */
function gitHubOwners(text: string): string[] {
  const owners: string[] = []
  for (const m of text.matchAll(/(?<![a-z0-9.-])(?:www\.)?github\.com\/([^\s/'"`)\]>]+)/gi)) {
    let owner = m[1]
    const held = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(owner)
    if (held) {
      const value = new RegExp(`const ${held[1]}\\s*=\\s*['"\`]([^'"\`]+)['"\`]`).exec(text)
      owner = value ? value[1].split('/')[0] : owner
    }
    // GitHub reads an owner's name in any case: compare it in lower case.
    owners.push(owner.toLowerCase())
  }
  return owners
}

describe('nothing in src/ needs the owner’s GitHub', () => {
  it('the scan reads src/, and finds the third parties it allows', () => {
    expect(files.length).toBeGreaterThan(100)
    const all = files.flatMap((f) => gitHubOwners(f.text))
    // Membership: the helper's interpreter and yt-dlp are found, so an empty scan cannot pass for a clean one.
    expect(all).toEqual(expect.arrayContaining(['astral-sh', 'yt-dlp']))
  })

  it('reads an owner written out, after "repos/", and held in a name', () => {
    expect(gitHubOwners("'https://github.com/someone/x/releases'")).toEqual(['someone'])
    expect(gitHubOwners('see GitHub (github.com) for it')).toEqual([])
    expect(gitHubOwners("const OWNER_REPO = 'yt-dlp/yt-dlp'\n`https://github.com/${OWNER_REPO}/releases`")).toEqual(['yt-dlp'])
    expect(gitHubOwners('https://api.github.com/repos/someone/x')).toEqual([])
    expect(gitHubOwners('https://www.github.com/someone/x')).toEqual(['someone'])
    expect(gitHubOwners('https://github.com/Spyki-A/forge')).toEqual(['spyki-a'])
    expect(gitHubOwners('https://notgithub.com/someone/x')).toEqual([])
  })

  it('names no GitHub API address at all', () => {
    const named = files.filter((f) => /api\.github\.com/i.test(f.text)).map((f) => f.name)
    expect(named).toEqual([])
  })

  it('names no github.com owner but the third parties', () => {
    const foreign = files.flatMap((f) =>
      gitHubOwners(f.text)
        .filter((owner) => !ALLOWED_OWNERS.includes(owner) && !(TEMPORARY.has(f.name) && owner === OWNER))
        .map((owner) => `${f.name}: ${owner}`)
    )
    expect(foreign).toEqual([])
  })

  it('names the owner nowhere, by any host', () => {
    // In any case: GitHub reads 'Spyki-A' as the owner too.
    const named = files.filter((f) => f.text.toLowerCase().includes(OWNER) && !TEMPORARY.has(f.name)).map((f) => f.name)
    expect(named).toEqual([])
  })
})
