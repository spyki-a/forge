/** The icon's side in pixels: 1024, what electron-builder wants for the Mac's icns (512 at least) and Windows' ico (256 at least). */
export const ICON_SIZE: number
/** Draw `svgPath` as a `size` x `size` RGBA PNG at `outPath`; resolves to `outPath`. */
export function renderIcon(svgPath: string, outPath: string, size?: number): Promise<string>
/** The Mac icon's art in pixels: 824 of the 1024, Apple's icon grid (docs/BETA.md R8). */
export const MAC_ART_SIZE: number
/** Draw `svgPath` at MAC_ART_SIZE px centred in a clear ICON_SIZE square at `outPath`; resolves to `outPath`. */
export function renderMacIcon(svgPath: string, outPath: string): Promise<string>
