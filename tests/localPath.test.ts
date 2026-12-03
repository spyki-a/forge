import { describe, expect, it } from 'vitest'
import { posix, win32 } from 'node:path'
import { isLocalAbsolutePath } from '@shared/localPath'

/*
 * The rule every project path is held to (security review B5): a file of
 * this computer, named from the top of a disk — an ALLOW rule. Each hostile
 * spelling the review named is refused; the paths the app writes on both
 * systems, built here with path.win32 and path.posix rather than typed, are
 * accepted.
 */

describe('a local absolute path', () => {
  it('refuses a network share in every spelling', () => {
    for (const share of [
      '\\\\h\\s\\a.jpg',
      '//h/s/a.jpg',
      '\\\\?\\UNC\\h\\s\\a.jpg',
      '\\\\.\\pipe\\x',
      '\\\\?\\C:\\v\\a.mp4',
      '/\\h\\s\\a.jpg',
      '\\/h/s/a.jpg',
      win32.join('\\\\h\\s', 'a.jpg'),
      `${'//h/s'}/${'a.jpg'}`
    ]) {
      expect(isLocalAbsolutePath(share), share).toBe(false)
    }
  })

  it('refuses every address, which ffmpeg would fetch', () => {
    for (const address of [
      'https://x/t.m3u8',
      'http://x/a.mp4',
      'ftp://x/a.mp4',
      'file:///etc/hosts',
      'file:C:/a.mp4',
      'smb://h/s/a.jpg',
      'rtsp://h/a',
      'tcp://h:1',
      'concat:/etc/hosts|/etc/hosts',
      'subfile,,start,0,end,1,,:/etc/hosts',
      'data:text/plain,x',
      'cache:/x/a.mp4',
      'pipe:0',
      'C:a.mp4'
    ]) {
      expect(isLocalAbsolutePath(address), address).toBe(false)
    }
  })

  it('refuses a relative path, an empty one, and one with a NUL or a line break', () => {
    for (const bad of ['a.mp4', '..\\a.mp4', '../a.mp4', '\\a.mp4', '', '/x/a\0.mp4', '/x/a\n.mp4', 42, null, undefined, {}]) {
      expect(isLocalAbsolutePath(bad), String(bad)).toBe(false)
    }
  })

  it('accepts the paths the app writes on Windows and on the Mac — a drive letter is not an address', () => {
    for (const local of [
      'C:\\v\\a.mp4',
      'C:/v/a.mp4',
      'D:\\a\\forge\\forge\\tests\\output\\x.png',
      win32.join('C:\\Users\\u\\Videos', 'Bride 5_30pm.jpg'),
      win32.join('C:\\Users\\u\\AppData\\Roaming\\forge\\titles', 'text-abc-export.seq', '%05d.png'),
      '/Users/u/a.mp4',
      posix.join('/Users/u/Movies', 'Bride 5:30pm.mov'),
      posix.join('/Volumes/NAS/wedding', 'a.mp4')
    ]) {
      expect(isLocalAbsolutePath(local), local).toBe(true)
    }
  })
})
