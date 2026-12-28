import { useRef, useState, type DragEvent, type ReactNode } from 'react'
import { useEditor } from '../../store'

/** Files from the disk, dropped anywhere on a page of Narration. `instead`: what to press where nothing came with them. */
export function useDrop(take: (paths: string[]) => void, instead: string): { over: boolean; handlers: Record<'onDragEnter' | 'onDragOver' | 'onDragLeave' | 'onDrop', (e: DragEvent) => void> } {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const files = (run: (e: DragEvent) => void) => (e: DragEvent): void => {
    // Words dragged into the box are the box's own.
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    run(e)
  }
  return {
    over,
    handlers: {
      onDragEnter: files(() => {
        depth.current++
        setOver(true)
      }),
      onDragOver: files(() => undefined),
      onDragLeave: files(() => {
        if (--depth.current <= 0) setOver(false)
      }),
      onDrop: files((e) => {
        depth.current = 0
        setOver(false)
        const paths = Array.from(e.dataTransfer.files).map((file) => window.forge.getPathForFile(file)).filter((path) => path !== '')
        if (paths.length === 0) useEditor.getState().notify(`Those items have no file on disk. Use ${instead} instead.`, 'info')
        else take(paths)
      })
    }
  }
}

/** Over the whole page while files are held above it. */
export const DropHere = ({ children }: { children: ReactNode }): ReactNode => (
  <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-ink-950/85">
    <div className="rounded-lg border-2 border-dashed border-accent-500 bg-ink-950 px-6 py-4 text-xs text-accent-400">{children}</div>
  </div>
)
