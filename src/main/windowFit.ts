/**
 * The first window's size on a screen too small for it (fine-tuning Round 8,
 * item 4). Pure: no electron import, so a test hands it made-up work areas.
 *
 * The window's design is 1400 x 900 with a floor of 1100 x 680. A Windows
 * laptop at 125% or 150% scaling has a work area (the screen less the
 * taskbar) of 1368 x 864 or 1280 x 672, so the window opened taller than the
 * screen and its EXPORT strip sat under the taskbar. A work area that fits
 * (every Mac that fits today) gets the design back unchanged, with no place
 * set, so Electron centres it as before. Otherwise the size and the floor are
 * cut to the work area, the window is placed inside it, and it is maximised
 * when the work area is smaller than the design's floor.
 */

export interface WindowDesign {
  width: number
  height: number
  minWidth: number
  minHeight: number
}

export interface WorkArea {
  x: number
  y: number
  width: number
  height: number
}

export interface FittedWindow extends WindowDesign {
  x?: number
  y?: number
  maximize: boolean
}

export function fitFirstWindow(design: WindowDesign, workArea: WorkArea): FittedWindow {
  if (design.width <= workArea.width && design.height <= workArea.height) {
    return { width: design.width, height: design.height, minWidth: design.minWidth, minHeight: design.minHeight, maximize: false }
  }
  const width = Math.min(design.width, workArea.width)
  const height = Math.min(design.height, workArea.height)
  return {
    width,
    height,
    minWidth: Math.min(design.minWidth, workArea.width),
    minHeight: Math.min(design.minHeight, workArea.height),
    x: workArea.x + Math.floor((workArea.width - width) / 2),
    y: workArea.y + Math.floor((workArea.height - height) / 2),
    maximize: workArea.width < design.minWidth || workArea.height < design.minHeight
  }
}
