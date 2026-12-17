import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle } from 'lucide-react'
import { plainError } from '@shared/errorText'

interface State {
  error: Error | null
}

interface Props {
  children: ReactNode
  /**
   * The window's own boundary only (App.tsx): a Save on the card, so the
   * project can be written while the layout is down. The Shelf's and the
   * fold-out's boundaries pass nothing and keep the card as it was.
   */
  onSave?: () => void
  /** Told when the card shows (true) and when Try again takes it away (false): App stops the editing keys meanwhile. */
  onCrashChange?: (crashed: boolean) => void
}

/**
 * Without this, any render-time throw unmounts the whole tree and the window
 * goes black with nothing to go on. A crash should name itself.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // The stack goes to the log only: the screen says what happened in plain words (R2 item 5).
    console.error('The window crashed while rendering:', error, info.componentStack)
    this.props.onCrashChange?.(true)
  }

  override render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-ink-950 p-8 text-center">
        <AlertTriangle size={22} className="text-amber-800" />
        <div className="text-sm text-ink-200">Something in the interface crashed</div>
        <div className="max-w-lg text-[11px] leading-relaxed text-red-800">{plainError(error)}</div>
        <div className="mt-1 flex gap-2">
          <button
            onClick={() => {
              this.setState({ error: null })
              this.props.onCrashChange?.(false)
            }}
            className="rounded bg-ink-800 px-3 py-1.5 text-[11px] text-ink-200 hover:bg-ink-700"
          >
            Try again
          </button>
          {this.props.onSave && (
            <button
              data-crash-save=""
              onClick={this.props.onSave}
              className="rounded bg-accent-500 px-3 py-1.5 text-[11px] font-medium text-ink-950 hover:bg-accent-400"
            >
              Save
            </button>
          )}
        </div>
        <div className="text-[10.5px] text-ink-600">
          Your project is still loaded — this only reset the view.
        </div>
      </div>
    )
  }
}
