import { describe, it, expect } from 'vitest'
import { mediaServeRule, appOrigins, isServedKind } from '../src/shared/mediaServe'
import { SERVED_EXT, VIDEO_EXT, AUDIO_EXT, IMAGE_EXT, FONT_EXT } from '../src/shared/media'
import { MEDIA_TYPES } from '../src/main/mediaProtocol'
import { appPages } from '../src/shared/windowGuard'

/*
 * Security review 2026-12-01, B6: the app's internal media address served ANY
 * file on the disk (the settings file with the saved key included) to any
 * page in the window, and told every page it could read the answer ("*").
 * These cases are the attacker's asks; each must be refused, and what the
 * editor itself asks for must still be served.
 */

const PACKAGED = appPages('file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html', 'file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/graphics.html', null)
const DEV = appPages('file:///repo/out/renderer/index.html', 'file:///repo/out/renderer/graphics.html', 'http://localhost:5173')
const EDITOR = { origin: null, referrer: null }

describe('the media address, asked by a page that is not ours', () => {
  it('never hands out the settings file, or anything in the app folder that is not media', () => {
    for (const target of [
      '/Users/someone/Library/Application Support/forge/settings.json',
      'C:\\Users\\someone\\AppData\\Roaming\\forge\\settings.json',
      '/Users/someone/Library/Application Support/forge/asset-catalog.json',
      '/Users/someone/.ssh/id_ed25519',
      '/Users/someone/notes.txt',
      '/Users/someone/page.html',
      '/Users/someone/Library/Cookies/Cookies.binarycookies',
      '/Users/someone/clip.mp4.json',
      '/Users/someone/clip.',
      '/Users/someone/noextension'
    ]) {
      expect(mediaServeRule(target, EDITOR, PACKAGED), target).toEqual({ serve: false, status: 403 })
    }
  })

  it('never reads a share, an address or a relative path', () => {
    for (const target of [
      '\\\\attacker-host\\share\\clip.mp4',
      '//attacker-host/share/clip.mp4',
      'https://attacker.example/clip.mp4',
      'file:///Users/someone/clip.mp4',
      'smb://attacker-host/clip.mp4',
      'concat:/a.mp4|/b.mp4',
      'clip.mp4',
      '..\\..\\clip.mp4'
    ]) {
      expect(mediaServeRule(target, EDITOR, PACKAGED), target).toEqual({ serve: false, status: 403 })
    }
    expect(mediaServeRule(null, EDITOR, PACKAGED)).toEqual({ serve: false, status: 400 })
  })

  it('answers no page but the app\'s own, and never "anyone"', () => {
    const clip = '/Users/someone/Movies/clip.mp4'
    for (const origin of ['https://attacker.example', 'forge-media://local', 'http://localhost:5173', 'http://localhost:9999', 'file://attacker-host']) {
      expect(mediaServeRule(clip, { origin, referrer: null }, PACKAGED), origin).toEqual({ serve: false, status: 403 })
    }
    for (const referrer of [
      'https://attacker.example/page.html',
      'forge-media://local/?p=%2FUsers%2Fsomeone%2Fdrop.svg',
      'file://attacker-host/share/index.html',
      'data:text/html,hi',
      'http://localhost:5173/'
    ]) {
      expect(mediaServeRule(clip, { origin: null, referrer }, PACKAGED), referrer).toEqual({ serve: false, status: 403 })
    }
  })

  it('takes the development server only while the app is not packaged', () => {
    expect(appOrigins(PACKAGED).has('http://localhost:5173')).toBe(false)
    expect(appOrigins(DEV).has('http://localhost:5173')).toBe(true)
  })
})

describe('the media address, asked by the editor', () => {
  it('serves every kind the editor shows, named back to the page that asked', () => {
    for (const target of [
      '/Users/someone/Movies/clip.mp4',
      '/Users/someone/Movies/CLIP.MOV',
      'C:\\Users\\someone\\Videos\\Bride 5-30pm.mp4',
      'C:/Users/someone/Music/song.mp3',
      '/Users/someone/Library/Application Support/forge/looks/teal-orange.cube',
      '/Users/someone/Library/Application Support/forge/packs/stickers/1f600.svg',
      '/Users/someone/Library/Application Support/forge/cache/titles/t1.png',
      '/Users/someone/Library/Application Support/forge/packs/stickers/a.colour.mp4',
      '/Users/someone/fonts/Inter.ttc',
      '/Users/someone/Pictures/shot.jpg'
    ]) {
      expect(mediaServeRule(target, EDITOR, PACKAGED), target).toEqual({ serve: true, allowOrigin: null })
      for (const origin of ['file://', 'null']) {
        expect(mediaServeRule(target, { origin, referrer: null }, PACKAGED), `${target} ${origin}`).toEqual({ serve: true, allowOrigin: origin })
      }
      expect(mediaServeRule(target, { origin: null, referrer: 'file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html' }, PACKAGED)).toEqual({ serve: true, allowOrigin: null })
      expect(mediaServeRule(target, { origin: 'http://localhost:5173', referrer: 'http://localhost:5173/' }, DEV)).toEqual({ serve: true, allowOrigin: 'http://localhost:5173' })
    }
  })

  it('serves every kind the app imports, and every kind it has a type for', () => {
    for (const ext of [...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT, ...FONT_EXT, 'svg', 'cube']) {
      expect(SERVED_EXT.has(ext), ext).toBe(true)
      expect(isServedKind(`/a/b.${ext.toUpperCase()}`), ext).toBe(true)
    }
    for (const dotted of Object.keys(MEDIA_TYPES)) expect(SERVED_EXT.has(dotted.slice(1)), dotted).toBe(true)
    // The kinds main itself writes into its folders and the preview shows
    // (titles, captions, moment frames, converted photos, stems, voice-overs,
    // the recorder, stickers and their thumbs, bakes, looks), named here
    // rather than taken from the import lists, so narrowing those lists can
    // never silently blank the preview.
    for (const written of ['png', 'jpg', 'wav', 'webm', 'mp4', 'mov', 'webp', 'svg', 'cube']) {
      expect(SERVED_EXT.has(written), written).toBe(true)
    }
    for (const never of ['json', 'txt', 'html', 'htm', 'js', 'xml', 'plist', 'db', 'sqlite', 'key', 'pem', '']) {
      expect(SERVED_EXT.has(never), never).toBe(false)
    }
  })
})
