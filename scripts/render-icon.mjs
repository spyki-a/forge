#!/usr/bin/env node
/**
 * `node scripts/render-icon.mjs` draws the app's icon, build/icon.png, from
 * its source, build/icon.svg (docs/BETA.md R7).
 *
 * The design is the owner's (2026-09-27, "yes the blue icon" on 2026-12-01):
 * a reversed E built from blue clip bars on a dark tile with a blue rim, its
 * edges on a 32-unit grid so the 32 px icon stays sharp. The SVG is the
 * source; the PNG is what electron-builder takes (electron-builder.yml's
 * `icon:`) and converts to the Mac's icns and Windows' ico itself at pack
 * time, so neither of those is committed.
 *
 * 1024 x 1024, RGBA, the corners outside the rounded tile transparent.
 * tests/appIcon.test.ts runs this again into a temp folder and compares the
 * result with the committed PNG by size and by sampled pixels, not by bytes:
 * sharp's encoder may write the same picture differently.
 *
 * It also draws build/icon-mac.png, the Mac's (electron-builder.yml
 * `mac.icon`, docs/BETA.md R8): the SAME art from the same SVG, drawn at
 * 824 px and centred in a clear 1024 square, Apple's icon grid. A Dock icon
 * that fills its whole square looks larger than its neighbours, which all
 * keep that margin. Nothing is redrawn and no shadow is added. Windows and
 * the top-level `icon` keep the full square.
 */
import sharp from 'sharp'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ICON_SIZE = 1024

/** Draw `svgPath` as a `size` x `size` RGBA PNG at `outPath`. */
export async function renderIcon(svgPath, outPath, size = ICON_SIZE) {
  // The SVG says width="1024": at 72 dpi that is 1024 px, drawn once and not scaled up.
  await sharp(svgPath, { density: 72 * (size / ICON_SIZE) })
    .resize(size, size)
    .ensureAlpha()
    .png({ compressionLevel: 9 })
    .toFile(outPath)
  return outPath
}

/** The Mac icon's art: 824 of the 1024 px, Apple's grid. */
export const MAC_ART_SIZE = 824

/**
 * Draw `svgPath` at MAC_ART_SIZE px and centre it in a clear `ICON_SIZE`
 * square: a 100 px fully transparent margin on every side.
 */
export async function renderMacIcon(svgPath, outPath) {
  const margin = (ICON_SIZE - MAC_ART_SIZE) / 2
  const art = await sharp(svgPath, { density: 72 * (MAC_ART_SIZE / ICON_SIZE) })
    .resize(MAC_ART_SIZE, MAC_ART_SIZE)
    .ensureAlpha()
    .png()
    .toBuffer()
  await sharp(art)
    .extend({ top: margin, bottom: margin, left: margin, right: margin, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath)
  return outPath
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const svg = join(root, 'build', 'icon.svg')
  console.log(`wrote ${await renderIcon(svg, join(root, 'build', 'icon.png'))}`)
  console.log(`wrote ${await renderMacIcon(svg, join(root, 'build', 'icon-mac.png'))}`)
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) main()
