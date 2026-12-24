import { describe, expect, it } from 'vitest'
import { mediaServeRule } from '@shared/mediaServe'
import { appPages } from '@shared/windowGuard'
import { assetUrl } from '../../src/renderer/src/media'

/*
 * A tile's picture, from the catalogue entry to main's answer. One of the
 * app's own props is listed by its absolute path, beside a library whose root
 * is somewhere else: the address the grid's <img> asks for must carry that
 * path as it is, and the rule main applies (shared/mediaServe.ts, the first
 * thing main/mediaProtocol.ts does) must serve it.
 */
describe('the address of one of the app’s own props', () => {
  const page = 'file:///Applications/3dit.app/Contents/Resources/app.asar/out/renderer/index.html'

  it('carries the file’s own path on both systems, and main’s rule serves it to the app’s page', () => {
    for (const [root, file] of [
      ['/Users/me/Library/Application Support/3dit/assets', '/Applications/3dit.app/Contents/Resources/assets/app_props/fire.png'],
      ['C:\\Users\\me\\AppData\\Roaming\\3dit\\assets', 'C:\\Users\\me\\AppData\\Local\\Programs\\3dit\\resources\\assets\\app_props\\fire.png']
    ]) {
      const asked = new URL(assetUrl(root, file)).searchParams.get('p')
      expect(asked).toBe(file)
      expect(mediaServeRule(asked, { origin: null, referrer: null }, appPages(page, page, null)).serve).toBe(true)
    }
  })
})
