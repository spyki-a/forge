import { describe, it, expect } from 'vitest'
import { SPLIT_LABEL } from '@shared/edit/splitVocals'
import {
  baseNameOf,
  dirNameOf,
  joinPath,
  relativeToProject,
  candidatePaths,
  matchByName,
  applyRelink,
  offlineAssets,
  appFolderRebased,
  madeInAppFolder,
  madeElsewhereNote
} from '@shared/project/relink'
import { serializeProject } from '@shared/project'
import { playerStale } from '@shared/render/players'
import { PROP_SOUND_RULE, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'

const asset = (over: Partial<MediaAsset> = {}): MediaAsset => ({
  id: 'a', path: '/work/ad/clips/shot.mp4', name: 'shot.mp4', kind: 'video',
  durationFrames: 300, width: 1920, height: 1080, fps: 30,
  hasVideo: true, hasAudio: true, size: 5_000_000, ...over
})

describe('paths, on both platforms at once', () => {
  it('splits on either separator', () => {
    expect(baseNameOf('/a/b/c.mp4')).toBe('c.mp4')
    expect(baseNameOf('C:\\a\\b\\c.mp4')).toBe('c.mp4')
    expect(baseNameOf('c.mp4')).toBe('c.mp4')
    expect(dirNameOf('/a/b/c.mp4')).toBe('/a/b')
    expect(dirNameOf('C:\\a\\b\\c.mp4')).toBe('C:\\a\\b')
    expect(dirNameOf('c.mp4')).toBe('')
  })

  it('joins the way the ROOT would, not the way this machine would', () => {
    /*
     * A project written on Windows and opened on a Mac carries Windows roots.
     * Deciding from the shape of the root rather than from `process.platform`
     * is the same rule `assetPath` uses — and a POSIX filename is allowed to
     * contain a backslash, so guessing from the characters would mangle it.
     */
    expect(joinPath('/work/ad', 'clips/shot.mp4')).toBe('/work/ad/clips/shot.mp4')
    expect(joinPath('C:\\work\\ad', 'clips/shot.mp4')).toBe('C:\\work\\ad\\clips\\shot.mp4')
    expect(joinPath('\\\\server\\share', 'a/b.mp4')).toBe('\\\\server\\share\\a\\b.mp4')
    expect(joinPath('/work/ad/', 'shot.mp4')).toBe('/work/ad/shot.mp4')
    expect(joinPath('', 'shot.mp4')).toBe('shot.mp4')
  })
})

describe('where an asset sits relative to its project', () => {
  it('is expressed when the asset is under the project folder', () => {
    expect(relativeToProject('/work/ad/clips/shot.mp4', '/work/ad')).toBe('clips/shot.mp4')
    expect(relativeToProject('C:\\work\\ad\\clips\\shot.mp4', 'C:\\work\\ad')).toBe(
      'clips/shot.mp4'
    )
  })

  it('is not expressed for anything outside it', () => {
    /*
     * `../../..` segments stop meaning anything the moment either end moves,
     * so those assets keep their absolute path alone and rely on relinking.
     */
    expect(relativeToProject('/elsewhere/shot.mp4', '/work/ad')).toBeNull()
    // A sibling folder whose name merely STARTS with the project's.
    expect(relativeToProject('/work/adverts/shot.mp4', '/work/ad')).toBeNull()
    expect(relativeToProject('/work/ad', '/work/ad')).toBeNull()
    expect(relativeToProject('/work/ad/shot.mp4', '')).toBeNull()
  })
})

describe('where to look for a file', () => {
  it('tries absolute first', () => {
    // On the machine that made the project it is simply right, and anything
    // else first would find a same-named file in the wrong folder.
    const paths = candidatePaths(asset(), '/other/place', ['/library'])
    expect(paths[0]).toBe('/work/ad/clips/shot.mp4')
  })

  it('then relative to the project, then the folders it already knows', () => {
    const paths = candidatePaths(
      asset({ relativeTo: 'clips/shot.mp4' }),
      '/moved/ad',
      ['/library/footage']
    )
    expect(paths).toEqual([
      '/work/ad/clips/shot.mp4',
      '/moved/ad/clips/shot.mp4',
      '/library/footage/shot.mp4'
    ])
  })

  it('does not stat the same place twice', () => {
    // The stat per candidate is the expensive part, and a project sitting
    // beside its footage produces the same path twice.
    const paths = candidatePaths(asset({ relativeTo: 'clips/shot.mp4' }), '/work/ad', [
      '/work/ad/clips'
    ])
    expect(new Set(paths).size).toBe(paths.length)
  })
})

describe('matching missing assets to files', () => {
  it('matches by name, which is what makes a folder relink work', () => {
    const found = matchByName(
      [
        { id: 'a', path: '/old/shot.mp4', size: 100 },
        { id: 'b', path: '/old/music.m4a', size: 200 }
      ],
      [
        { path: '/new/shot.mp4', size: 100 },
        { path: '/new/music.m4a', size: 999 }
      ]
    )
    // Size does not have to match when the name is unambiguous: a re-encode is
    // still the take the edit was cut against.
    expect(found).toEqual({ a: '/new/shot.mp4', b: '/new/music.m4a' })
  })

  it('uses size to break a tie between duplicates', () => {
    /*
     * `IMG_0001.MOV` is the most common filename in the world, and a folder of
     * footage from two cameras has several.
     */
    const found = matchByName(
      [{ id: 'a', path: '/old/IMG_0001.MOV', size: 200 }],
      [
        { path: '/new/camA/IMG_0001.MOV', size: 100 },
        { path: '/new/camB/IMG_0001.MOV', size: 200 }
      ]
    )
    expect(found).toEqual({ a: '/new/camB/IMG_0001.MOV' })
  })

  it('leaves an ambiguous asset ALONE rather than guessing', () => {
    /*
     * A wrongly relinked clip is worse than an offline one: it renders, it
     * looks plausible, and nothing says it is the wrong take.
     */
    const found = matchByName(
      [{ id: 'a', path: '/old/IMG_0001.MOV', size: 555 }],
      [
        { path: '/new/camA/IMG_0001.MOV', size: 100 },
        { path: '/new/camB/IMG_0001.MOV', size: 200 }
      ]
    )
    expect(found).toEqual({})
  })

  it('does not let a zero-size asset match the one empty file among several', () => {
    /*
     * `size` is 0 for assets this app drew itself, and a 0-byte FILE is an
     * empty or truncated one. Without the guard those two zeroes match each
     * other and the relink points a text card at a broken file — which then
     * renders as nothing, with the offline mark cleared so nothing says why.
     *
     * Two same-size candidates cannot show this: they are ambiguous either
     * way. It takes exactly one zero-byte file among several, which is what
     * the mutation run needed and the first version of this test did not have.
     */
    const found = matchByName(
      [{ id: 'a', path: '/old/card.png', size: 0 }],
      [
        { path: '/new/one/card.png', size: 0 },
        { path: '/new/two/card.png', size: 4096 }
      ]
    )
    expect(found).toEqual({})
  })

  it('matches a name whose case differs, because Windows does', () => {
    const found = matchByName(
      [{ id: 'a', path: '/old/Shot.MP4', size: 1 }],
      [{ path: '/new/shot.mp4', size: 1 }]
    )
    expect(found).toEqual({ a: '/new/shot.mp4' })
  })
})

describe('applying a relink', () => {
  const project = (assets: MediaAsset[], clips: Clip[] = []): Project => ({
    ...emptyProject(),
    assets,
    clips
  })

  it('repoints the asset and clears its offline mark', () => {
    const before = project([asset({ offline: true })])
    const after = applyRelink(before, { a: '/found/shot.mp4' })
    expect(after.assets[0].path).toBe('/found/shot.mp4')
    expect(after.assets[0].offline).toBeUndefined()
    // Cleared rather than set false: a false would be serialised noise.
    expect('offline' in after.assets[0]).toBe(false)
  })

  it('keeps what a split half is a half of, so its song can still make it again', () => {
    const half = { of: 'song', part: 'music' as const, fromMs: 90_000 }
    const after = applyRelink(project([asset({ offline: true, half })]), { a: '/found/0123456789abcdef.music.wav' })
    expect(after.assets[0]).toEqual(asset({ path: '/found/0123456789abcdef.music.wav', half }))
  })

  it('a moving print made again is two files, of the size it was made at; printed whole for now it is one', () => {
    const cutout = { of: 'talk', film: { fps: 30, runs: [{ at: 1, frames: 90 }] }, cut: 'subject' as const, box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots' as const, dot: 0.01, ink: '#000000', paper: '#ffffff' } }
    const lost = asset({ offline: true, matte: '/another/a.matte.mp4', cutout })
    const made = { path: '/prints/a.mp4', width: 1080, height: 1440, size: 77, frames: 90, print: true as const }
    const cut = applyRelink(project([lost]), { a: { ...made, matte: '/prints/a.matte.mp4' } }).assets[0]
    expect(cut).toEqual(asset({ path: made.path, width: 1080, height: 1440, size: 77, matte: '/prints/a.matte.mp4', cutout }))
    const whole = applyRelink(project([lost]), { a: { ...made, path: '/prints/a.uncut.mp4' } }).assets[0]
    expect(whole).toEqual(asset({ path: '/prints/a.uncut.mp4', width: 1080, height: 1440, size: 77, cutout }))
    expect('matte' in whole).toBe(false)
  })

  it('leaves assets it was not asked about alone', () => {
    const before = project([asset(), asset({ id: 'b', path: '/other.mp4' })])
    const after = applyRelink(before, { a: '/found/shot.mp4' })
    expect(after.assets[1].path).toBe('/other.mp4')
    expect(applyRelink(before, {})).toBe(before)
  })
})

describe('the preview’s player after a relink (Round 10, item 10.9)', () => {
  const madeOn = (a: MediaAsset): { path: string; offline: boolean } => ({ path: a.path, offline: a.offline === true })

  it('is stale for a file found elsewhere, for the same path come back and for a converted still, and for nothing else', () => {
    const missing = ['moved', 'back', 'still', 'gone'].map((id) => asset({ id, path: `/work/${id}.mp4`, offline: true }))
    const here = asset({ id: 'here', path: '/work/here.mp4' })
    const before: Project = { ...emptyProject(), assets: [...missing, here] }
    const after = applyRelink(before, {
      moved: '/found/moved.mp4',
      back: '/work/back.mp4',
      still: { path: '/cache/still.png', source: '/found/still.avif' }
    })
    const stale = before.assets.filter((was, i) => playerStale(madeOn(was), after.assets[i].path, after.assets[i].offline)).map((a) => a.id)
    expect(stale).toEqual(['moved', 'back', 'still'])
  })
})

describe('refusing an export that would fail', () => {
  const clip = (assetId: string): Clip => ({
    id: `c-${assetId}`, assetId, trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  })

  it('names the missing files a clip actually uses', () => {
    const p: Project = {
      ...emptyProject(),
      assets: [asset({ id: 'used', offline: true }), asset({ id: 'fine' })],
      clips: [clip('used'), clip('fine')]
    }
    expect(offlineAssets(p).map((a) => a.id)).toEqual(['used'])
  })

  it('and not a prop’s sound this copy of the app does not have: the export leaves it out and goes on', () => {
    const p: Project = {
      ...emptyProject(),
      assets: [asset({ id: 'sound', kind: 'audio', offline: true }), asset({ id: 'tick', kind: 'audio', offline: true })],
      clips: [{ ...clip('sound'), trackId: 'a1', forGraphic: 'camera', generatedBy: { rule: PROP_SOUND_RULE, reason: 'comes with the camera' } }, { ...clip('tick'), trackId: 'a1', forGraphic: 'chart' }]
    }
    expect(offlineAssets(p).map((a) => a.id)).toEqual(['tick'])
    // The same file played by itself is a clip like any other.
    expect(offlineAssets({ ...p, clips: [...p.clips, { ...clip('sound'), id: 'alone', trackId: 'a2' }] }).map((a) => a.id)).toEqual(['sound', 'tick'])
  })

  it('ignores a missing file nothing references', () => {
    /*
     * A stale pool entry does not affect the render at all, and refusing over
     * it would be an export blocked by something invisible in the output.
     */
    const p: Project = {
      ...emptyProject(),
      assets: [asset({ id: 'unused', offline: true }), asset({ id: 'fine' })],
      clips: [clip('fine')]
    }
    expect(offlineAssets(p)).toEqual([])
  })
})

describe('what reaches the project file', () => {
  it('records where each asset sits relative to the project', () => {
    const p: Project = {
      ...emptyProject(),
      assets: [asset(), asset({ id: 'b', path: '/elsewhere/other.mp4' })]
    }
    const file = serializeProject(p, { appVersion: '1.0.0', projectDir: '/work/ad' })
    expect(file.project.assets[0].relativeTo).toBe('clips/shot.mp4')
    // Outside the project folder, so no relative path is claimed.
    expect(file.project.assets[1].relativeTo).toBeUndefined()
  })

  it('never writes the offline mark', () => {
    /*
     * It describes THIS machine at this moment. A saved `offline: true` would
     * mark an asset missing on a machine where it is present, and the project
     * would open showing red cards for footage sitting right there.
     */
    const p: Project = { ...emptyProject(), assets: [asset({ offline: true })] }
    const file = serializeProject(p, { appVersion: '1.0.0', projectDir: '/work/ad' })
    expect('offline' in file.project.assets[0]).toBe(false)
    expect(JSON.stringify(file)).not.toContain('offline')
  })

  it('keeps a relative path it was given when it is not told the folder', () => {
    // Autosave does not know where the project will end up; it must not drop
    // the relative paths a real save already worked out.
    const p: Project = { ...emptyProject(), assets: [asset({ relativeTo: 'clips/shot.mp4' })] }
    const file = serializeProject(p, { appVersion: '1.0.0' })
    expect(file.project.assets[0].relativeTo).toBe('clips/shot.mp4')
  })
})

describe('a converted still travels as the file it was made from', () => {
  /*
   * An AVIF or HEIC is read through a PNG in the app's cache (main/imports.ts):
   * `path` is the copy, `source` the file the user imported. Everything that
   * moves a project follows the file, never the copy — the copy is not under
   * the project, does not exist on the other machine, and is remade on open.
   */
  const converted = asset({ id: 'c', path: '/Users/me/Library/Forge/converted/123-456-photo2.png', source: '/work/ad/photos/photo2.avif', name: 'photo2.avif', kind: 'image', size: 240_000 })

  it('is looked for as its source: absolute, relative to the project, then in the known folders — never as its copy', () => {
    const where = candidatePaths({ ...converted, relativeTo: 'photos/photo2.avif' }, '/moved/ad', ['/drive/photos'])
    expect(where).toEqual(['/work/ad/photos/photo2.avif', '/moved/ad/photos/photo2.avif', '/drive/photos/photo2.avif'])
    expect(where.some((p) => p.endsWith('.png'))).toBe(false)
  })

  it('is matched to a folder by the source’s name and size', () => {
    const found = matchByName(
      [{ id: 'c', path: converted.path, size: converted.size, source: converted.source }],
      [
        { path: '/drive/photos/photo2.avif', size: 240_000 },
        { path: '/drive/photos/123-456-photo2.png', size: 999 }
      ]
    )
    expect(found).toEqual({ c: '/drive/photos/photo2.avif' })
  })

  it('is saved with a relative path to the source, so the project finds it on the other machine', () => {
    const file = serializeProject({ ...emptyProject(), assets: [converted] }, { appVersion: '1.0.0', projectDir: '/work/ad' })
    expect(file.project.assets[0].relativeTo).toBe('photos/photo2.avif')
    expect(file.project.assets[0].source).toBe('/work/ad/photos/photo2.avif')
  })

  it('a relink hands back the copy to read and the file it came from; relinked to a plain file, the source goes', () => {
    const before: Project = { ...emptyProject(), assets: [{ ...converted, offline: true }] }
    const again = applyRelink(before, { c: { path: '/cache/789-photo2.png', source: '/drive/photos/photo2.avif' } })
    expect(again.assets[0]).toMatchObject({ path: '/cache/789-photo2.png', source: '/drive/photos/photo2.avif' })
    expect('offline' in again.assets[0]).toBe(false)
    const plain = applyRelink(before, { c: '/drive/photos/photo2.jpg' })
    expect(plain.assets[0].path).toBe('/drive/photos/photo2.jpg')
    expect('source' in plain.assets[0]).toBe(false)
  })
})

describe('a stranger’s path of many separators (the whole review)', () => {
  it('is read at once, not in a time that grows with its square', () => {
    // 100,000 separators inside one path: /\/+$/ took about a minute on this, freezing a Save.
    const hostile = `/a${'/'.repeat(100_000)}b${'/'.repeat(100_000)}x`
    const began = performance.now()
    expect(relativeToProject(hostile, '/a')).toBe(`${'/'.repeat(99_999)}b${'/'.repeat(100_000)}x`)
    expect(relativeToProject('/a/clip.mp4', `/a${'/'.repeat(100_000)}`)).toBe('clip.mp4')
    expect(performance.now() - began).toBeLessThan(1000)
  })
})

/*
 * Round 1, item 6: a file the app made in its own folder on the other
 * computer (a Library sticker, an emoji raster, a voice-over, a download) is
 * looked for in this computer's same folder. Worked examples in both
 * directions, a person's name with a space, and every refusal on its own.
 */
describe('a file the app made on the other computer, looked for in this computer’s app folder', () => {
  const MAC_HOME = '/Users/Ravi Kumar/Library/Application Support/3dit'
  const WIN_HOME = 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit'
  const macRoots = [`${MAC_HOME}/assets`, '/Applications/3dit.app/Contents/Resources/assets', `${MAC_HOME}/raster`, `${MAC_HOME}/voiceover`, `${MAC_HOME}/downloads`]
  const winRoots = [`${WIN_HOME}\\assets`, 'C:\\Users\\Ravi Kumar\\AppData\\Local\\Programs\\3dit\\resources\\assets', `${WIN_HOME}\\raster`, `${WIN_HOME}\\voiceover`, `${WIN_HOME}\\downloads`]

  it('a Mac project on Windows: a Library sound lands in this computer’s library, with Windows separators', () => {
    expect(appFolderRebased(`${MAC_HOME}/assets/library/sfxx/whoosh.wav`, winRoots)).toEqual([`${WIN_HOME}\\assets\\library\\sfxx\\whoosh.wav`])
  })

  it('a Mac project on Windows: the shipped library (Resources/assets matches resources/assets without case)', () => {
    expect(appFolderRebased('/Applications/3dit.app/Contents/Resources/assets/fonts/x.ttf', winRoots)).toEqual([
      'C:\\Users\\Ravi Kumar\\AppData\\Local\\Programs\\3dit\\resources\\assets\\fonts\\x.ttf'
    ])
  })

  it('one of the app’s own props, in the app’s folder: Mac to Windows, Windows to Mac, and after the Mac app was renamed', () => {
    const mac = '/Applications/3dit.app/Contents/Resources/assets/app_props/fire.png'
    const win = 'C:\\Users\\Ravi Kumar\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_props\\fire.png'
    expect(appFolderRebased(mac, winRoots)).toEqual([win])
    expect(appFolderRebased(win, macRoots)).toEqual([mac])
    const renamed = '/Users/Ravi Kumar/Applications/3dit beta.app/Contents/Resources/assets'
    expect(appFolderRebased(mac, [`${MAC_HOME}/assets`, renamed])).toEqual([`${renamed}/app_props/fire.png`])
    // And it is one of the places a project's file is looked for.
    expect(candidatePaths({ path: mac }, null, [], winRoots)).toContain(win)
  })

  it('one of the app’s own props: its path, beside the project, the app folder, then this copy’s own; never by name in a known folder', () => {
    const win = 'C:\\Users\\Ravi Kumar\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_props\\fire.png'
    const prop = { path: win, relativeTo: 'art/fire.png' }
    const checkout = '/Users/Ravi Kumar/forge/assets'
    expect(candidatePaths(prop, '/work/ad', ['/drive/photos'], [...macRoots, checkout], `${checkout}/app_props`)).toEqual([
      win, '/work/ad/art/fire.png', '/Applications/3dit.app/Contents/Resources/assets/app_props/fire.png', `${checkout}/app_props/fire.png`
    ])
    // With no folder of its own given it is still not looked for by name.
    expect(candidatePaths({ path: win }, null, ['/drive/photos'])).toEqual([win])
    // A Mac project on Windows.
    expect(candidatePaths({ path: `${checkout}/app_props/fire.png` }, null, ['D:\\wed'], winRoots, 'C:\\3dit\\assets\\app_props')).toEqual([
      `${checkout}/app_props/fire.png`, 'C:\\3dit\\assets\\app_props\\fire.png'
    ])
    // Any other name there is looked for as before.
    expect(candidatePaths({ path: '/old/app_props/zebra.png' }, null, ['/drive/photos'], [], `${checkout}/app_props`)).toEqual([
      '/old/app_props/zebra.png', '/drive/photos/zebra.png'
    ])
  })

  it('the sound such a prop brought: this copy’s own, beside its props, and never a dog.wav of the person’s', () => {
    const win = 'C:\\Users\\Ravi Kumar\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_sounds\\dog.wav'
    const checkout = '/Users/Ravi Kumar/forge/assets'
    expect(candidatePaths({ path: win }, null, ['/drive/sounds'], [], `${checkout}/app_props`)).toEqual([win, `${checkout}/app_sounds/dog.wav`])
    expect(candidatePaths({ path: `${checkout}/app_sounds/dog.wav` }, null, ['D:\\wed'], winRoots, 'C:\\3dit\\assets\\app_props')).toEqual([
      `${checkout}/app_sounds/dog.wav`, 'C:\\3dit\\assets\\app_sounds\\dog.wav'
    ])
    expect(candidatePaths({ path: win }, null, ['/drive/sounds'])).toEqual([win])
    // Any other name there is looked for as before.
    expect(candidatePaths({ path: '/old/app_sounds/zebra.wav' }, null, ['/drive/sounds'], [], `${checkout}/app_props`)).toEqual([
      '/old/app_sounds/zebra.wav', '/drive/sounds/zebra.wav'
    ])
  })

  it('a Windows project on a Mac: a download and a voice-over, forward slashes out, the space kept', () => {
    expect(appFolderRebased(`${WIN_HOME}\\downloads\\abc123-720.mp4`, macRoots)).toEqual([`${MAC_HOME}/downloads/abc123-720.mp4`])
    expect(appFolderRebased(`${WIN_HOME}\\voiceover\\Voice-over take 1 mj0k3x2.wav`, macRoots)).toEqual([`${MAC_HOME}/voiceover/Voice-over take 1 mj0k3x2.wav`])
    expect(appFolderRebased(`${WIN_HOME}\\raster\\9f2c1a0b3d4e5f60.png`, macRoots)).toEqual([`${MAC_HOME}/raster/9f2c1a0b3d4e5f60.png`])
  })

  it('mixed separators in one path are read as one path', () => {
    expect(appFolderRebased('C:\\Users\\Ravi Kumar/AppData\\Roaming/3dit\\assets/library\\x.png', macRoots)).toEqual([`${MAC_HOME}/assets/library/x.png`])
  })

  it('refuses a path that climbs out of the folder with ..', () => {
    expect(appFolderRebased(`${MAC_HOME}/assets/../../../../Documents/a.mov`, winRoots)).toEqual([])
    expect(appFolderRebased(`${WIN_HOME}\\voiceover\\..\\..\\secret.wav`, macRoots)).toEqual([])
  })

  it('refuses a . or an empty name in what follows', () => {
    expect(appFolderRebased(`${MAC_HOME}/assets/./x.png`, winRoots)).toEqual([])
    expect(appFolderRebased(`${MAC_HOME}/assets//x.png`, winRoots)).toEqual([])
  })

  it('refuses the folder itself, with nothing after it', () => {
    expect(appFolderRebased(`${MAC_HOME}/assets`, winRoots)).toEqual([])
    expect(appFolderRebased(`${MAC_HOME}/assets/`, winRoots)).toEqual([])
  })

  it('refuses a path under no app folder', () => {
    expect(appFolderRebased('D:\\Weddings\\Assets\\IMG_0001.jpg', macRoots)).toEqual([])
    expect(appFolderRebased('/Users/Ravi Kumar/Movies/voiceover/take.wav', winRoots)).toEqual([])
  })

  it('refuses a share, even one naming an app folder', () => {
    expect(appFolderRebased('\\\\nas\\share\\3dit\\assets\\library\\x.png', macRoots)).toEqual([])
    expect(appFolderRebased('//nas/share/3dit/assets/library/x.png', winRoots)).toEqual([])
  })

  it('refuses a colon in a name under a Windows root (a stream or a second drive), and keeps it under a Mac one', () => {
    expect(appFolderRebased(`${MAC_HOME}/assets/library/a:b.png`, winRoots)).toEqual([])
    // A Mac name may hold a colon: under a Mac root it is only a name.
    expect(appFolderRebased('D:\\Old\\3dit\\assets\\library\\a:b.png', macRoots)).toEqual([`${MAC_HOME}/assets/library/a:b.png`])
  })

  it('every answer is inside one of this computer’s app folders', () => {
    const tries = [
      `${MAC_HOME}/assets/library/sfxx/whoosh.wav`,
      `${WIN_HOME}\\downloads\\x.mp4`,
      '/Applications/3dit.app/Contents/Resources/assets/fonts/x.ttf',
      `${WIN_HOME}\\raster\\k.png`
    ]
    for (const roots of [macRoots, winRoots]) {
      for (const t of tries) {
        for (const got of appFolderRebased(t, roots)) {
          expect(roots.some((r) => got.startsWith(r)), got).toBe(true)
          expect(got.split(/[\\/]/)).not.toContain('..')
        }
      }
    }
  })

  it('candidatePaths: absolute, then beside the project, then the app folder, then by name in known folders', () => {
    const a = { path: 'C:\\Users\\Ravi Kumar\\AppData\\Roaming\\3dit\\voiceover\\take.wav', relativeTo: 'audio/take.wav' }
    const paths = candidatePaths(a, '/work/ad', ['/drive/audio'], macRoots)
    const rebased = `${MAC_HOME}/voiceover/take.wav`
    expect(paths).toContain(rebased)
    expect(paths.indexOf(a.path)).toBe(0)
    expect(paths.indexOf('/work/ad/audio/take.wav')).toBeLessThan(paths.indexOf(rebased))
    expect(paths.indexOf(rebased)).toBeLessThan(paths.indexOf('/drive/audio/take.wav'))
    // No app folders given: as before.
    expect(candidatePaths(a, '/work/ad', ['/drive/audio'])).not.toContain(rebased)
  })

  it('a voice-over, a download or a split half is known as made in the app’s folder; the person’s own folder of that name is not', () => {
    expect(madeInAppFolder(`${MAC_HOME}/voiceover/take.wav`)).toBe(true)
    expect(madeInAppFolder(`${WIN_HOME}\\downloads\\x.mp4`)).toBe(true)
    expect(madeInAppFolder('C:\\Users\\x\\AppData\\Roaming\\forge\\voiceover\\t.wav')).toBe(true)
    // Half of a split song, in either separator, and in the development app's folder.
    expect(madeInAppFolder(`${MAC_HOME}/stems/0123456789abcdef.vocals.wav`)).toBe(true)
    expect(madeInAppFolder(`${WIN_HOME}\\stems\\0123456789abcdef.music.wav`)).toBe(true)
    expect(madeInAppFolder('C:\\Users\\x\\AppData\\Roaming\\forge\\stems\\0123456789abcdef.music.wav')).toBe(true)
    expect(madeInAppFolder('/Users/Ravi Kumar/Music/stems/0123456789abcdef.vocals.wav')).toBe(false)
    expect(madeInAppFolder('/Users/Ravi Kumar/Movies/voiceover/x.wav')).toBe(false)
    expect(madeInAppFolder(`${MAC_HOME}/assets/library/x.png`)).toBe(false)
    expect(madeInAppFolder(`${MAC_HOME}/downloads`)).toBe(false)
  })

  it('the offline bar’s line: singular, plural, and none', () => {
    expect(madeElsewhereNote(0)).toBeNull()
    const one = madeElsewhereNote(1)!
    expect(one).toBe(
      '1 of them is a voice-over or download, which 3dit keeps in its own folder. To bring it from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.'
    )
    const three = madeElsewhereNote(3)!
    expect(three).toBe(
      '3 of them are voice-overs or downloads, which 3dit keeps in its own folder. To bring them from another computer, copy the voiceover and downloads folders from there (Help > Show Logs opens the folder next to them), then press Relink and pick the folder you copied them into.'
    )
    // Halves of a split song need no copying: Split makes them again, and the sentence names the menu's own item.
    const pair = madeElsewhereNote(2, 2)!
    expect(pair).toBe(`2 of them are the Vocals and Music of a sound that was split. To make them again, right-click one on the timeline and press ${SPLIT_LABEL}.`)
    const single = madeElsewhereNote(1, 1)!
    expect(single).toBe(`1 of them is the Vocals or the Music of a sound that was split. To make it again, right-click it on the timeline and press ${SPLIT_LABEL}.`)
    expect(madeElsewhereNote(3, 2)).toBe(`${one} ${pair}`)
    // Of a sound that has left the project, Split is on no menu.
    const lostPair = madeElsewhereNote(2, 2, 2)!
    expect(lostPair).toBe(
      '2 of them are the Vocals and Music of a sound that is no longer in this project, so they cannot be made again. Delete their clips from the timeline, or press Relink if you have the files.'
    )
    const lostOne = madeElsewhereNote(1, 1, 1)!
    expect(lostOne).toBe(
      '1 of them is the Vocals or the Music of a sound that is no longer in this project, so it cannot be made again. Delete its clip from the timeline, or press Relink if you have the file.'
    )
    expect(madeElsewhereNote(4, 3, 1)).toBe(`${one} ${pair} ${lostOne}`)
    for (const line of [one, three, pair, single, lostPair, lostOne]) {
      // Not "on the other computer": a voice-over deleted from this computer's own folder is missing too.
      expect(line).not.toMatch(/the other computer/)
      expect(line).not.toMatch(/Forge|\u2014|[\u2018\u2019\u201c\u201d]/)
    }
  })
})
