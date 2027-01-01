import { describe, expect, it } from 'vitest'
import { pathToFileURL } from 'node:url'
import { CONTACT_ADDRESS, CONTACT_MAILTO } from '@shared/contact'
import {
  appPages,
  devRendererUrl,
  isAllowedNavigation,
  linkToOpen,
  permissionAllowed,
  permissionCheckAllowed
} from '@shared/windowGuard'

/*
 * Security review 2026-12-01, B1 and B2, the rules (src/shared/windowGuard.ts),
 * from the attacker's side: what a dropped file, a dragged link, a page's
 * window.open and a page's permission request may reach. Each rule is an
 * address in and an answer out; main/windowGuard.ts wires them (its own test,
 * windowGuardMain.test.ts, fires the real events at the real handlers).
 */

// The built pages as main computes them: pathToFileURL of out/renderer/*.html. A folder with a space, as this repo's own.
const editorFile = pathToFileURL('/Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html').href
const graphicsFile = pathToFileURL('/Applications/3dit.app/Contents/Resources/app.asar/out/renderer/graphics.html').href
const devUrl = 'http://localhost:5173'
const packaged = appPages(editorFile, graphicsFile, null)
const dev = appPages(editorFile, graphicsFile, devUrl)

describe('a navigation of a window (will-navigate, will-frame-navigate, will-redirect)', () => {
  it('is refused for a dropped file, a dropped page and a dragged link', () => {
    const hostile = [
      'file:///Users/someone/Downloads/sticker.svg',
      'file:///Users/someone/Downloads/invite.html',
      'file:///Users/someone/Pictures/Bride%205%3A30pm.jpg',
      'file:///C:/Users/someone/Downloads/x.html',
      'https://attacker.example/steal.html',
      'http://attacker.example/',
      'forge-media://m/?p=%2FUsers%2Fsomeone%2Fsticker.svg',
      'data:text/html,<script>1</script>',
      'blob:file:///6c1a',
      'javascript:alert(1)',
      'about:blank',
      'smb://attacker.example/share/x.html',
      'not an address'
    ]
    for (const url of hostile) {
      expect(isAllowedNavigation(url, packaged), url).toBe(false)
      expect(isAllowedNavigation(url, dev), url).toBe(false)
    }
  })

  it("is refused for a page of the same name on another machine, or beside the app's own", () => {
    // file://host/... is a file on another computer: never ours, whatever the path.
    const elsewhere = editorFile.replace('file:///', 'file://attacker.example/')
    expect(elsewhere.startsWith('file://attacker.example/')).toBe(true)
    expect(isAllowedNavigation(elsewhere, packaged)).toBe(false)
    expect(isAllowedNavigation(editorFile.replace('index.html', 'evil.html'), packaged)).toBe(false)
    expect(isAllowedNavigation(pathToFileURL('/tmp/out/renderer/index.html').href, packaged)).toBe(false)
  })

  it("is allowed to the app's own pages, as they were loaded", () => {
    expect(isAllowedNavigation(editorFile, packaged)).toBe(true)
    expect(isAllowedNavigation(graphicsFile, packaged)).toBe(true)
    // The same page with a query or a part after # is the same page.
    expect(isAllowedNavigation(`${editorFile}#x`, packaged)).toBe(true)
    // Windows writes the drive letter either way.
    const win = appPages('file:///C:/Program%20Files/3dit/resources/app.asar/out/renderer/index.html', 'file:///C:/x/graphics.html', null)
    expect(isAllowedNavigation('file:///c:/Program%20Files/3dit/resources/app.asar/out/renderer/index.html', win)).toBe(true)
  })

  it('allows the development server only when not packaged', () => {
    expect(isAllowedNavigation('http://localhost:5173/', dev)).toBe(true)
    expect(isAllowedNavigation('http://localhost:5173/index.html', dev)).toBe(true)
    expect(isAllowedNavigation('http://localhost:5173/graphics.html', dev)).toBe(true)
    // Another path on the same server (Vite serves files from the disk under /@fs/) is not the app's page.
    expect(isAllowedNavigation('http://localhost:5173/@fs/Users/someone/x.html', dev)).toBe(false)
    expect(isAllowedNavigation('http://localhost:5174/', dev)).toBe(false)
    expect(isAllowedNavigation('http://localhost:5173/', packaged)).toBe(false)
  })
})

describe('the development address (ELECTRON_RENDERER_URL)', () => {
  it('is never honoured in a packaged app', () => {
    expect(devRendererUrl(true, 'https://attacker.example')).toBeNull()
    expect(devRendererUrl(true, 'http://localhost:5173')).toBeNull()
  })

  it('is honoured in development, and an empty one is none', () => {
    expect(devRendererUrl(false, 'http://localhost:5173')).toBe('http://localhost:5173')
    expect(devRendererUrl(false, undefined)).toBeNull()
    expect(devRendererUrl(false, '  ')).toBeNull()
  })
})

describe("a page's request to open a link (the window-open handler)", () => {
  it('opens nothing for a file, a share, a custom app or plain http', () => {
    const hostile = [
      'file:///C:/Users/someone/Downloads/x.exe',
      'file://attacker.example/share/x.exe',
      'smb://attacker.example/share',
      'ms-msdt:/id PCWDiagnostic',
      'search-ms:query=x',
      'vscode://file/x',
      'javascript:alert(1)',
      'http://example.com/',
      'mailto:someone@example.com',
      'https://',
      'C:\\Windows\\system32\\calc.exe',
      ''
    ]
    for (const url of hostile) expect(linkToOpen(url), url).toBeNull()
  })

  /*
   * The contact card's Write. The system's mail program reads more than an
   * address out of a mail link: a second reader, a subject, words, and with
   * some of them a file to attach. So it is one string, and no rule that could
   * be satisfied some other way.
   */
  it("opens the contact card's own mail link, letter for letter, and no other mail link", () => {
    expect(CONTACT_MAILTO).toBe(`mailto:${CONTACT_ADDRESS}`)
    expect(CONTACT_ADDRESS).toBe('hello@3dit.meme')
    expect(linkToOpen('mailto:hello@3dit.meme')).toBe('mailto:hello@3dit.meme')
    const others = [
      'mailto:someone@example.com',
      'mailto:hello@3dit.meme?subject=x',
      'mailto:hello@3dit.meme?bcc=someone@example.com',
      'mailto:hello@3dit.meme?attach=/Users/someone/Documents/x.pdf',
      'mailto:hello@3dit.meme,someone@example.com',
      'mailto:someone@example.com,hello@3dit.meme',
      'mailto:hello@3dit.meme.example.com',
      'mailto:hello%403dit.meme',
      'mailto:hello@3dit.meme#x',
      'mailto:hello@3dit.meme ',
      ' mailto:hello@3dit.meme',
      'mailto:hello@3dit.meme\n',
      'mailto://hello@3dit.meme',
      'mailto:Hello@3dit.meme',
      'MAILTO:hello@3dit.meme',
      'mailto:hello@3DIT.meme',
      'mailto:',
      'mailto:?to=hello@3dit.meme',
      'sms:hello@3dit.meme'
    ]
    for (const url of others) expect(linkToOpen(url), JSON.stringify(url)).toBeNull()
  })

  it('opens an https link (the Settings panel says where a model comes from)', () => {
    expect(linkToOpen('https://lmstudio.ai')).toBe('https://lmstudio.ai/')
    expect(linkToOpen('https://github.com/spyki-a/forge/issues')).toBe('https://github.com/spyki-a/forge/issues')
  })
})

describe('a web permission asked for by a page', () => {
  const editorUrl = editorFile
  it('grants the microphone, for sound only, to the editor page alone', () => {
    expect(permissionAllowed('media', editorUrl, ['audio'], packaged)).toBe(true)
    expect(permissionAllowed('media', 'http://localhost:5173/', ['audio'], dev)).toBe(true)
  })

  it('refuses the camera, a dropped page, the graphics page and every other permission', () => {
    expect(permissionAllowed('media', editorUrl, ['video'], packaged)).toBe(false)
    expect(permissionAllowed('media', editorUrl, ['audio', 'video'], packaged)).toBe(false)
    expect(permissionAllowed('media', editorUrl, [], packaged)).toBe(false)
    expect(permissionAllowed('media', editorUrl, undefined, packaged)).toBe(false)
    expect(permissionAllowed('media', 'file:///Users/someone/Downloads/invite.html', ['audio'], packaged)).toBe(false)
    expect(permissionAllowed('media', 'https://attacker.example/', ['audio'], packaged)).toBe(false)
    expect(permissionAllowed('media', graphicsFile, ['audio'], packaged)).toBe(false)
    expect(permissionAllowed('media', undefined, ['audio'], packaged)).toBe(false)
    expect(permissionAllowed('media', 'http://localhost:5173/', ['audio'], packaged)).toBe(false)
    for (const permission of ['notifications', 'geolocation', 'clipboard-read', 'openExternal', 'fullscreen', 'display-capture', 'hid', 'usb', 'midi']) {
      expect(permissionAllowed(permission, editorUrl, ['audio'], packaged), permission).toBe(false)
    }
  })

  it("answers Chromium's quiet check the same way", () => {
    expect(permissionCheckAllowed('media', editorUrl, 'audio', packaged)).toBe(true)
    expect(permissionCheckAllowed('media', editorUrl, 'video', packaged)).toBe(false)
    expect(permissionCheckAllowed('media', 'https://attacker.example/', 'audio', packaged)).toBe(false)
    expect(permissionCheckAllowed('clipboard-read', editorUrl, undefined, packaged)).toBe(false)
    expect(permissionCheckAllowed('notifications', editorUrl, undefined, packaged)).toBe(false)
  })
})
