import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import { lstat, realpath, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { isServedKind, mediaServeRule, SERVED_DOCUMENT_POLICY, type MediaAsker } from '@shared/mediaServe'
import type { AppPages } from '@shared/windowGuard'

/**
 * Serving local media to the renderer over the privileged `forge-media` scheme.
 *
 * Separate from index.ts so the range parsing can be tested without booting
 * Electron — importing index.ts runs protocol registration at module load.
 */

/** What the media stack needs to decode a file without sniffing it. */
export const MEDIA_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2'
}

/** `bytes=0-1023`, `bytes=500-`, `bytes=-500`. Null when absent or unusable. */
export function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match

  let start: number
  let end: number
  if (rawStart === '') {
    // A suffix range: the LAST n bytes.
    const length = Number(rawEnd)
    if (!Number.isFinite(length) || length <= 0) return null
    start = Math.max(0, size - length)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (start > end || start >= size) return null
  return { start, end: Math.min(end, size - 1) }
}

/** The asking page, as the request names it: its Origin header, and the page it came from (the Referer header, or the request's own referrer when it is a real address). */
function askerOf(request: Request): MediaAsker {
  const origin = request.headers.get('Origin')
  const header = request.headers.get('Referer')
  const own = typeof request.referrer === 'string' && request.referrer !== '' && request.referrer !== 'about:client' ? request.referrer : null
  return { origin, referrer: header ?? own }
}

/**
 * The media address's answer to one request: the rule decides
 * (shared/mediaServe.ts, security review B6), this only applies it.
 *
 * The rule is applied twice: to the path the request names, and, when that
 * name is a link, to the file it really is, so a picture's name that is a link
 * to the settings file is still not served. The second time only the kind is read again: a
 * mapped network drive's real path is a share's, and the first check already
 * held the named path to this computer.
 */
export function mediaHandler(pages: AppPages): (request: Request) => Promise<Response> {
  return async (request) => {
    // The path travels as a query parameter so Windows drive letters and
    // backslashes never have to survive URL path encoding.
    const target = new URL(request.url).searchParams.get('p')
    const answer = mediaServeRule(target, askerOf(request), pages)
    if (!answer.serve) return new Response(answer.status === 400 ? 'Missing path' : 'Not served', { status: answer.status })
    const file = target as string

    let size: number
    try {
      // Only a name that is itself a link is followed and its real kind read
      // again: the last part of the path alone decides the kind, so a plain
      // file needs no realpath (which, on Windows, fails on some RAM-disk and
      // virtual drives where the file plays fine).
      const named = await lstat(file)
      if (named.isSymbolicLink() && !isServedKind(await realpath(file))) return new Response('Not served', { status: 403 })
      const info = named.isSymbolicLink() ? await stat(file) : named
      // A folder, a pipe or a device that carries a media name is not a file to play.
      if (!info.isFile()) return new Response('Not found', { status: 404 })
      size = info.size
    } catch {
      return new Response('Not found', { status: 404 })
    }

    const headers = new Headers({
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Content-Type': MEDIA_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      // Were a served file ever opened as a page, it could run nothing.
      'Content-Security-Policy': SERVED_DOCUMENT_POLICY,
      Vary: 'Origin',
      // Announce range support, or the media stack will not ask for one.
      'Accept-Ranges': 'bytes'
    })
    // Fonts and the GPU grade's pictures are fetched in CORS mode: without the
    // asking page named back every FontFace.load() failed with an opaque
    // "network error" even though the file was served. Named back is the app's
    // own page only, never "*" (the rule refused every other).
    if (answer.allowOrigin !== null) headers.set('Access-Control-Allow-Origin', answer.allowOrigin)

    /*
     * Serve byte ranges.
     *
     * This used to hand every request the whole file with a 200 and no
     * Accept-Ranges. Video survived that, because it just buffers forward from
     * the start; audio did not. Chromium's audio pipeline asks for ranges, got a
     * fresh full-file response each time, and restarted its decode over and
     * over — which came out of the speakers as a continuous crackle while the
     * exported file, which ffmpeg reads straight off disk, was perfect.
     */
    const range = parseRange(request.headers.get('Range'), size)
    if (!range) {
      headers.set('Content-Length', String(size))
      return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
        status: 200,
        headers
      })
    }

    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
    headers.set('Content-Length', String(range.end - range.start + 1))
    return new Response(
      Readable.toWeb(createReadStream(file, { start: range.start, end: range.end })) as ReadableStream,
      { status: 206, headers }
    )
  }
}

/** Serve the media address, to the app's own pages only (`pages`, as index.ts loaded them). */
export function registerMediaProtocol(pages: AppPages): void {
  protocol.handle('forge-media', mediaHandler(pages))
}
