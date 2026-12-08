/** The icon's side in pixels: 1024, what electron-builder wants for the Mac's icns (512 at least) and Windows' ico (256 at least). */
export const ICON_SIZE: number
/** Draw `svgPath` as a `size` x `size` RGBA PNG at `outPath`; resolves to `outPath`. */
export function renderIcon(svgPath: string, outPath: string, size?: number): Promise<string>
