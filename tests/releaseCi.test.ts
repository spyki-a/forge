import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error -- js-yaml ships no types; packaging.test.ts reads the config the same way
import { load } from 'js-yaml'
import { APP_NAME } from '@shared/appName'

/*
 * The release from a tag (docs/BETA.md R9) and the Mac signature check
 * (R8), as .github/workflows/ci.yml says them. GitHub runs that file and
 * nothing here can; so this pins its SHAPE, by membership: the release job
 * runs only on a pushed `v*` tag, after both installers, holds the only
 * write permission, makes a DRAFT pre-release and never a tag; the ordinary
 * push run keeps its jobs; the tag is checked through the app's own
 * tagVersion. A YAML slip breaks every run, the ordinary push included, so
 * the file must also load.
 */

const ROOT = join(__dirname, '..')
const TEXT = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
/** The file without its comment lines: what GitHub runs. The comments name these commands too. */
const CODE = TEXT.split('\n')
  .filter((line) => !/^\s*#/.test(line))
  .join('\n')

interface Step {
  name?: string
  id?: string
  uses?: string
  if?: string
  run?: string
  shell?: string
  with?: Record<string, unknown>
  env?: Record<string, unknown>
}
interface Job {
  name?: string
  needs?: string | string[]
  if?: string
  'runs-on'?: string
  permissions?: unknown
  strategy?: { matrix?: { os?: string[]; include?: { os: string; script: string }[] } }
  steps: Step[]
}
interface Workflow {
  on: { push: { branches: string[]; tags: string[]; 'paths-ignore': string[] }; pull_request: unknown; workflow_dispatch: unknown }
  concurrency: { group: string; 'cancel-in-progress': boolean }
  permissions?: unknown
  jobs: Record<string, Job>
}

const ci = load(TEXT) as Workflow
const { test, package: pack, release } = ci.jobs
const runOf = (s: Step): string => s.run ?? ''
const indexWhere = (steps: Step[], pred: (s: Step) => boolean): number => steps.findIndex(pred)

describe('the ordinary push run stays what it was', () => {
  it('has the same triggers: main, v* tags, the docs left out, pull requests and a manual run', () => {
    expect(ci.on.push.branches).toEqual(['main'])
    expect(ci.on.push.tags).toEqual(['v*'])
    for (const ignored of ['docs/**', '**/*.md', 'LICENSE']) expect(ci.on.push['paths-ignore']).toContain(ignored)
    expect('pull_request' in ci.on).toBe(true)
    expect('workflow_dispatch' in ci.on).toBe(true)
    expect(Object.keys(ci.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch'])
  })

  it('keeps one concurrency group per ref, so a push to main never cancels a tag’s run', () => {
    // refs/heads/main and refs/tags/v… are different groups; only a newer run of the SAME ref cancels.
    expect(ci.concurrency.group).toBe('${{ github.workflow }}-${{ github.ref }}')
    expect(ci.concurrency['cancel-in-progress']).toBe(true)
  })

  it('keeps the test job on both systems, on every push, with no permissions of its own', () => {
    expect(test.strategy?.matrix?.os).toEqual(['windows-latest', 'macos-15'])
    expect(test.if).toBeUndefined()
    expect(test.permissions).toBeUndefined()
    expect(test.needs).toBeUndefined()
  })

  it('keeps the installers on a manual run or a tag only, after the tests', () => {
    expect(pack.needs).toBe('test')
    expect(pack.if).toBe("github.event_name == 'workflow_dispatch' || startsWith(github.ref, 'refs/tags/')")
    expect(pack.permissions).toBeUndefined()
    expect(pack.strategy?.matrix?.include?.map((i) => i.script).sort()).toEqual(['pack:mac', 'pack:win'])
    const upload = pack.steps.find((s) => s.uses?.startsWith('actions/upload-artifact@'))
    expect(String(upload?.with?.name).startsWith('forge-')).toBe(true)
    expect(upload?.with?.['retention-days']).toBe(14)
    expect(upload?.with?.['if-no-files-found']).toBe('error')
  })

  it('grants write permission nowhere but the release job (none at the top)', () => {
    expect(ci.permissions).toBeUndefined()
    const granted = Object.entries(ci.jobs).filter(([, job]) => job.permissions !== undefined).map(([name]) => name)
    expect(granted).toEqual(['release'])
    // And by text, so a permissions block in a step's `with` or a second job cannot hide.
    expect([...CODE.matchAll(/^\s*permissions:/gm)]).toHaveLength(1)
    expect([...CODE.matchAll(/:\s*write\b/g)]).toHaveLength(1)
  })
})

describe('the release job (docs/BETA.md R9)', () => {
  it('exists, runs only on a pushed v* tag, and only once both installers are built', () => {
    expect(release).toBeDefined()
    expect(release.needs).toBe('package')
    // `push` AND a v tag: an ordinary push (refs/heads/main), a pull request and a manual run
    // started on a tag (workflow_dispatch) all leave it skipped.
    expect(release.if).toBe("github.event_name == 'push' && startsWith(github.ref, 'refs/tags/v')")
    expect(release['runs-on']).toBe('ubuntu-latest')
  })

  it('holds contents: write, and nothing more', () => {
    expect(release.permissions).toEqual({ contents: 'write' })
  })

  it('uses only GitHub’s own actions, and gh with the job’s own token', () => {
    for (const step of release.steps) if (step.uses) expect(step.uses, step.uses).toMatch(/^actions\/[a-z-]+@v\d+$/)
    const make = release.steps.find((s) => runOf(s).includes('gh release create'))
    expect(make?.env?.GH_TOKEN).toBe('${{ github.token }}')
    expect(CODE).not.toMatch(/secrets\./)
  })

  it('checks the tag through scripts/release-tag.mjs before it takes the files or makes anything', () => {
    const check = indexWhere(release.steps, (s) => runOf(s).trim() === 'node scripts/release-tag.mjs')
    const download = indexWhere(release.steps, (s) => s.uses?.startsWith('actions/download-artifact@') === true)
    const make = indexWhere(release.steps, (s) => runOf(s).includes('gh release create'))
    expect(check).toBeGreaterThan(-1)
    expect(release.steps[check].id).toBe('tag')
    expect(check).toBeLessThan(download)
    expect(download).toBeLessThan(make)
    // The title is the script's: APP_NAME and the version.
    expect(release.steps[make].env?.TITLE).toBe('${{ steps.tag.outputs.title }}')
  })

  it('takes every installer the package job uploaded, and wants one of each', () => {
    const download = release.steps.find((s) => s.uses?.startsWith('actions/download-artifact@'))
    expect(download?.uses).toBe('actions/download-artifact@v7')
    expect(download?.with).toMatchObject({ pattern: 'forge-*', 'merge-multiple': true, path: 'release' })
    const count = release.steps.find((s) => runOf(s).includes("-name '*.dmg'"))
    expect(runOf(count!)).toContain("-name '*.exe'")
    expect(runOf(count!)).toContain('exit 1')
  })

  it('makes ONE draft pre-release on the pushed tag, never a tag of its own, never the latest', () => {
    const creates = [...CODE.matchAll(/gh release create[^\n]*/g)].map((m) => m[0])
    expect(creates).toHaveLength(1)
    const create = creates[0]
    for (const flag of ['--draft', '--prerelease', '--verify-tag', '--notes-file docs/TESTERS.md', '--title "$TITLE"']) expect(create, flag).toContain(flag)
    expect(create).toMatch(/^gh release create "\$TAG" release\/\*\.dmg release\/\*\.exe /)
    expect(CODE).not.toContain('--latest')
    expect(CODE).not.toMatch(/--draft=false|--prerelease=false/)
    expect(CODE).not.toMatch(/\bgit (tag|push)\b/)
    expect(CODE).not.toMatch(/gh release (delete|publish)/)
    // The notes file is there to be read.
    expect(existsSync(join(ROOT, 'docs', 'TESTERS.md'))).toBe(true)
  })

  it('is safe to run twice: it refreshes its own draft and refuses a published release', () => {
    const make = release.steps.find((s) => runOf(s).includes('gh release create'))!
    const run = runOf(make)
    const view = run.indexOf('gh release view "$TAG" --json isDraft --jq .isDraft')
    const refuse = run.indexOf('if [ "$DRAFT" != "true" ]; then')
    const upload = run.indexOf('gh release upload "$TAG" release/*.dmg release/*.exe --clobber')
    const create = run.indexOf('gh release create')
    expect(view).toBeGreaterThan(-1)
    expect(refuse).toBeGreaterThan(view)
    // The refusal exits before any upload.
    expect(run.slice(refuse, upload)).toContain('exit 1')
    expect(upload).toBeGreaterThan(refuse)
    expect(create).toBeGreaterThan(upload)
    const edits = [...CODE.matchAll(/gh release edit[^\n]*/g)].map((m) => m[0])
    expect(edits).toHaveLength(1)
    expect(edits[0]).toContain('--draft')
    expect(edits[0]).toContain('--prerelease')
  })
})

describe('the package job’s two new checks', () => {
  it('checks the tag before npm ci, on a tag only', () => {
    const check = indexWhere(pack.steps, (s) => runOf(s).trim() === 'node scripts/release-tag.mjs')
    const install = indexWhere(pack.steps, (s) => runOf(s).trim() === 'npm ci')
    expect(check).toBeGreaterThan(-1)
    expect(install).toBeGreaterThan(-1)
    expect(check).toBeLessThan(install)
    expect(pack.steps[check].if).toBe("startsWith(github.ref, 'refs/tags/')")
  })

  it('checks the Mac app’s signature after packing and before the upload, on the Mac only', () => {
    const packStep = indexWhere(pack.steps, (s) => runOf(s).trim() === 'npm run ${{ matrix.script }}')
    const sig = indexWhere(pack.steps, (s) => runOf(s).includes('bash scripts/check-mac-signature.sh'))
    const upload = indexWhere(pack.steps, (s) => s.uses?.startsWith('actions/upload-artifact@') === true)
    expect(packStep).toBeGreaterThan(-1)
    expect(sig).toBeGreaterThan(packStep)
    expect(sig).toBeLessThan(upload)
    expect(pack.steps[sig].if).toBe("runner.os == 'macOS'")
    // The expected version is Electron's own, so a binary that starts as something else fails.
    expect(runOf(pack.steps[sig])).toContain(`"$(node -p "require('electron/package.json').version")"`)
    expect(existsSync(join(ROOT, 'scripts', 'check-mac-signature.sh'))).toBe(true)
  })
})

describe('scripts/release-tag.mjs, the tag check both jobs run', () => {
  const dir = mkdtempSync(join(tmpdir(), 'forge-release-tag-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version
  const run = (tag: string | undefined, output?: string) =>
    spawnSync(process.execPath, [join(ROOT, 'scripts', 'release-tag.mjs')], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_REF_NAME: tag ?? '', GITHUB_OUTPUT: output ?? '' }
    })

  it('reads the tag with the app’s own tagVersion', () => {
    const script = readFileSync(join(ROOT, 'scripts', 'release-tag.mjs'), 'utf8')
    expect(script).toContain("const { tagVersion } = await import(pathToFileURL(join(root, 'src', 'shared', 'update.ts')).href)")
    expect([...script.matchAll(/tagVersion\(tag\) !== version/g)]).toHaveLength(1)
  })

  it('passes "v" + package.json’s version, and hands the next steps the version and the title', () => {
    const out = join(dir, 'output')
    const r = run(`v${version}`, out)
    expect(r.status, r.stdout + r.stderr).toBe(0)
    const written = readFileSync(out, 'utf8')
    expect(written).toContain(`version=${version}\n`)
    expect(written).toContain(`title=${APP_NAME} ${version}\n`)
  })

  it('fails any other tag with an annotation, and writes nothing', () => {
    for (const tag of ['v1.0.0', version, `v${version}.1`, `V${version}`, 'v0.1.0-beta.2', '']) {
      const out = join(dir, `bad-${tag.replace(/[^a-z0-9]/gi, '_') || 'empty'}`)
      const r = run(tag, out)
      expect(r.status, tag).toBe(1)
      expect(r.stdout, tag).toContain(`::error::The tag '${tag}' is not v${version}`)
      expect(existsSync(out), tag).toBe(false)
    }
  })
})
