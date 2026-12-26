import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { AudioLines, Info, Send, ShieldCheck, Sparkles, Wrench, X, type LucideIcon } from 'lucide-react'
import { APP_NAME } from '@shared/appName'
import { CREDITS, CREDITS_THANKS, CREDITS_TITLE } from '@shared/credits'
import type { PhoneStatus } from '@shared/phone'
import { REPORT_TITLE } from '@shared/report'
import { SETTINGS_PAGES, type SettingsPageId } from '@shared/settingsPages'
import { SETUP_AFTER_HELPER, SETUP_NOT_HERE, SETUP_REOPEN, SETUP_SPEECH_UNLOCKS, helperDependency } from '@shared/setup'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { UPDATE_VERSION } from '@shared/update'
import { LEAVES_TITLE, LEAVES_TOP, whatLeaves } from '@shared/whatLeaves'
import { useEditor } from '../store'
import { ErrorBoundary } from './ErrorBoundary'
import { FilesSection } from './settings/FilesSection'
import { TelegramPage } from './settings/TelegramPage'
import {
  ComingSoon,
  HelperPartsSection,
  HelperStatusSection,
  ModelServersSection,
  SpeechModelSection,
  UpdatesSection,
  dotClass,
  heading,
  small,
  useHelperRow,
  useSpeechModelsAsked
} from './SettingsPanel'
import { once } from './tools/shared'
import { stopInside, useCardFocus } from './ui/cardKeys'

/**
 * The settings window (UI Round 2, the owner's drawing of 2026-12-25): one
 * rounded window over the dimmed editor, with six cards in it
 * (settingsPages.ts). A press on a card makes all six small, in one row at the
 * top, and opens its page under them: the sections SettingsPanel.tsx holds.
 * Another card changes the page; the open one, pressed again, shuts it. There
 * was a page behind each card and a Back until the owner tried it the same day
 * ("make those cards small ... show the card info down there it self").
 *
 * WHO LANDS WHERE. The header's gear opens it on the six cards; everything else
 * opens a page (the store's `openSettingsAt`): the Director's gear AI models,
 * every "needs the AI helper" AI helper.
 *
 * NOTHING IS ASKED while the cards show: each section asks for itself when its
 * page is drawn. A page is taken off the screen when it is left (the body's
 * key), never hidden, because that is when a half-typed address is saved
 * (AddressBox), and it brings the next page up at its top.
 *
 * IT IS MOUNTED AFTER THE PANEL GROUP (App.tsx), and carries `no-drag`: on a
 * Mac the header is the window's drag strip, and of two rects that overlap the
 * later one in the page wins, so mounted before the header its X would drag
 * the window where a bar has pushed the header down onto it.
 *
 * Its top edge never moves: it is as tall as what is in it, and grows and
 * shrinks at its foot. So the X and the row stay in one place, and only the page
 * scrolls. Keys: ui/cardKeys.ts. A card App draws over it
 * (`covered`: Report a problem, Keyboard shortcuts, New project) has the keys
 * and the one Escape.
 */
export function SettingsWindow({ covered = false, onReport }: { covered?: boolean; onReport: () => void }): ReactNode {
  const open = useEditor((s) => s.settingsOpen)
  if (!open) return null
  return <SettingsCard covered={covered} onReport={onReport} />
}

const ICONS: Record<SettingsPageId, LucideIcon> = {
  ai: Sparkles,
  voice: AudioLines,
  helper: Wrench,
  telegram: Send,
  security: ShieldCheck,
  about: Info
}

const line = 'text-[10.5px] leading-snug text-ink-500'

function SettingsCard({ covered, onReport }: { covered: boolean; onReport: () => void }): ReactNode {
  const id = useEditor((s) => s.settingsPage)
  const show = useEditor((s) => s.setSettingsPage)
  const setOpen = useEditor((s) => s.setSettingsOpen)
  const onClose = useCallback(() => setOpen(false), [setOpen])
  const page = SETTINGS_PAGES.find((p) => p.id === id)
  const card = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const row = useRef<HTMLDivElement>(null)
  const coveredNow = useRef(covered)
  coveredNow.current = covered

  // The title has the focus on opening. After that it is on the card whose page opened or shut: "Open AI helper" goes with its page, and a screen reader says "expanded" there.
  const from = useRef<SettingsPageId | null | undefined>(undefined)
  useEffect(() => {
    const at = from.current === undefined ? null : (id ?? from.current)
    const pressed = at === null ? null : card.current?.querySelector<HTMLElement>(`[data-settings-go="${at}"]`)
    ;(pressed ?? title.current)?.focus({ preventScroll: true })
    from.current = id
  }, [id])

  const beforeMove = useShrink(card, row)
  const go = (to: SettingsPageId | null) =>
    once(() => {
      beforeMove()
      show(to)
    })

  // The card over it closed: the focus is where it was in here.
  const last = useRef<HTMLElement | null>(null)
  const wasCovered = useRef(covered)
  useEffect(() => {
    if (wasCovered.current && !covered) (last.current?.isConnected ? last.current : card.current)?.focus({ preventScroll: true })
    wasCovered.current = covered
  }, [covered])

  useCardFocus(card, coveredNow)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // A card over this one has its own Escape, and may have taken this one already: React can draw between two listeners.
      if (coveredNow.current || e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        // Handled: closing settings must not also leave full screen.
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  /*
   * The dimmed part closes it, on the click and not on the way down: the click
   * would land on the gear under it. Only a first click that both began and
   * ended here: a press that has one end in the window clicks here too, because
   * the browser gives it to the nearest thing that holds both ends.
   */
  const whole = useRef(false)

  return (
    <div
      data-settings-scrim=""
      onMouseDown={(e) => {
        whole.current = e.target === e.currentTarget && e.detail === 1
      }}
      onMouseUp={(e) => {
        if (e.target !== e.currentTarget) whole.current = false
      }}
      onClick={(e) => {
        if (whole.current && e.target === e.currentTarget && e.detail === 1) once(onClose)(e)
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/70 p-6 pt-12"
    >
      {/* As tall as the window may grow, so its top edge is in one place whatever is open; a press beside the window goes through to the dimmed part. */}
      <div className="pointer-events-none flex h-[560px] max-h-full w-full max-w-[720px] flex-col xl:h-[640px]">
        <div
          ref={card}
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-title"
          data-settings-card=""
          data-own-keys=""
          tabIndex={-1}
          onKeyDown={stopInside}
          onFocus={(e) => {
            last.current = e.target
          }}
          className="no-drag pointer-events-auto flex max-h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-ink-700 bg-ink-900 shadow-2xl"
        >
          <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-ink-800 pl-5 pr-3">
            <h2 id="settings-title" ref={title} tabIndex={-1} className="truncate text-[13px] font-semibold text-ink-100">
              Settings
            </h2>
            <button
              type="button"
              onClick={once(onClose)}
              title="Close settings"
              aria-label="Close settings"
              className="shrink-0 rounded p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200"
            >
              <X size={15} />
            </button>
          </div>

          <Cards row={row} open={id} go={go} />

          {page && (
            <div key={page.id} id="settings-page" role="region" aria-label={page.name} data-settings-body={page.id} className="min-h-[180px] overflow-y-auto border-t border-ink-800 p-5" style={{ scrollbarGutter: 'stable both-edges' }}>
              {/* Its own boundary, as the fold-out panel's: a page that throws leaves the window, its cards and its X. */}
              <ErrorBoundary>
                <div className="mx-auto w-full max-w-[560px] space-y-5">
                  {id === 'ai' && <AiModels />}
                  {id === 'voice' && <VoiceModels openHelper={once(() => show('helper'))} />}
                  {id === 'helper' && (
                    <>
                      <HelperStatusSection titled={false} />
                      <HelperPartsSection />
                    </>
                  )}
                  {id === 'telegram' && <Telegram />}
                  {id === 'security' && <Security onReport={once(onReport)} />}
                  {id === 'about' && <About />}
                </div>
              </ErrorBoundary>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const MOVE: KeyframeAnimationOptions = { duration: 180, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }

/**
 * The cards are seen to shrink into the row and to grow back, and the window
 * with them. A grid of three columns cannot be eased into one of six, so each
 * card is drawn in its new place at once and moved there from where it stood.
 * The answer is called just before a press changes the page; opened at a page
 * by something else, nothing stood anywhere, and nothing moves.
 */
function useShrink(card: RefObject<HTMLDivElement | null>, row: RefObject<HTMLDivElement | null>): () => void {
  const stood = useRef<{ tall: number; cards: DOMRect[] } | null>(null)
  useLayoutEffect(() => {
    const was = stood.current
    stood.current = null
    if (!was || !card.current || !row.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    card.current.animate([{ height: `${was.tall}px`, minHeight: `${was.tall}px` }, { height: `${card.current.offsetHeight}px`, minHeight: `${card.current.offsetHeight}px` }], MOVE)
    ;[...row.current.children].forEach((el, i) => {
      const from = was.cards[i]
      const to = el.getBoundingClientRect()
      el.animate([{ transformOrigin: '0 0', transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width}, ${from.height / to.height})` }, { transformOrigin: '0 0', transform: 'none' }], MOVE)
    })
  })
  return () => {
    if (card.current && row.current) stood.current = { tall: card.current.offsetHeight, cards: [...row.current.children].map((el) => el.getBoundingClientRect()) }
  }
}

/** The six cards, or the row of them over an open page. The gear's dot stands on AI helper too, so a red one leads somewhere. */
function Cards({ row, open, go }: { row: RefObject<HTMLDivElement | null>; open: SettingsPageId | null; go: (to: SettingsPageId | null) => (e: MouseEvent) => void }): ReactNode {
  const helper = useHelperRow()
  const phone = usePhone()
  const small = open !== null
  return (
    <div ref={row} data-settings-cards={small ? 'row' : 'cards'} className={`grid shrink-0 ${small ? 'grid-cols-6 gap-2 px-4 py-3' : 'grid-cols-3 gap-3 p-5'}`}>
      {SETTINGS_PAGES.map(({ id, name, words }) => {
        const Icon = ICONS[id]
        const here = id === open
        return (
          <button
            key={id}
            type="button"
            data-settings-go={id}
            aria-expanded={here}
            aria-controls={here ? 'settings-page' : undefined}
            title={here ? `Close ${name}` : small ? words : undefined}
            onClick={go(here ? null : id)}
            className={`group relative flex min-w-0 flex-col items-center justify-center rounded-xl text-center ${small ? 'h-16 gap-1 px-1' : 'h-24 gap-1 px-2'} ${
              here ? 'bg-ink-900 shadow-pressed' : `bg-ink-950 active:bg-ink-850 ${small ? 'shadow-raised-sm' : 'shadow-raised'}`
            }`}
          >
            <Icon size={small ? 16 : 20} strokeWidth={1.75} className={here ? 'text-accent-400' : 'text-ink-400 group-hover:text-accent-400'} />
            <span className={`font-semibold leading-tight ${small ? 'text-[10.5px]' : 'text-[12px]'} ${here ? 'text-accent-400' : 'text-ink-100'}`}>{name}</span>
            {!small && <span className="text-[10.5px] leading-tight text-ink-500">{words}</span>}
            {id === 'helper' && <span title={helper.word} className={`absolute right-2 top-2 size-1.5 rounded-full ${dotClass(helper.dot)}`} />}
            {id === 'telegram' && !phone && !small && <span className="absolute right-2 top-2 rounded bg-ink-800 px-1.5 py-0.5 text-[10px] text-ink-500">later</span>}
          </button>
        )
      })}
    </div>
  )
}

function AiModels(): ReactNode {
  return (
    <>
      <ModelServersSection titled={false} />
      <p aria-disabled="true" className="text-[10.5px] leading-snug text-ink-600">
        Stock photos and clips (Pexels) · coming with Narration
      </p>
    </>
  )
}

/**
 * Why the speech lines are not there, true of this helper: "comes after" is
 * only for one not on this computer yet. An installed one is starting at every
 * launch; one that stopped, waits for its update or runs without its
 * transcriber is here too.
 */
function speechWaits(status: SidecarStatus | null): string {
  if (status === null || status.state === 'starting') return 'The AI helper is starting.'
  if (status.state === 'installing' || (status.state === 'absent' && status.offer.supported && status.offer.kind === 'install')) return SETUP_AFTER_HELPER
  return 'Needs the AI helper, which is not fully working.'
}

/** The speech models, or why there are none yet and the press that goes to the AI helper: never an empty page. */
function VoiceModels({ openHelper }: { openHelper: (e: MouseEvent) => void }): ReactNode {
  const helperStatus = useEditor((s) => s.helperStatus)
  useSpeechModelsAsked()
  const speech = helperDependency(helperStatus, SIDECAR_METHODS.transcribe)
  return (
    <>
      <section className="space-y-1">
        <h3 className={heading}>Speech to words</h3>
        <p className={line}>{SETUP_SPEECH_UNLOCKS}</p>
        {speech === 'ready' && <SpeechModelSection />}
        {speech === 'unavailable' && <p className={line}>{SETUP_NOT_HERE}</p>}
        {speech === 'after' && (
          <>
            <p className={line}>{speechWaits(helperStatus)}</p>
            {/* Nothing to press while it starts: it is a moment. */}
            {helperStatus !== null && helperStatus.state !== 'starting' && (
              <button type="button" data-settings-open-helper="" onClick={openHelper} className={small}>
                Open AI helper
              </button>
            )}
          </>
        )}
      </section>
      <ComingSoon name="Hosted voice" what="Narration read by a hosted voice: its server, model and voice, and your key for it." />
    </>
  )
}

/** The phone, where one can be connected; null in an installed app, for now, and until main has said. */
function usePhone(): Exclude<PhoneStatus, { is: 'closed' }> | null {
  const phone = useEditor((s) => s.phoneStatus)
  return phone === null || phone.is === 'closed' ? null : phone
}

/** Without a phone to connect it says so: a page that looked ready would have people wait for clips that never come. */
function Telegram(): ReactNode {
  const phone = usePhone()
  if (phone) return <TelegramPage status={phone} />
  return (
    <section className="space-y-2">
      <p className="text-[12px] leading-snug text-ink-200">Not ready yet.</p>
      <p className="text-[11px] leading-snug text-ink-400">The plan: send 3dit a link from your phone, and get clips back.</p>
      <p className={line}>Nothing is connected now, and nothing is sent.</p>
    </section>
  )
}

/**
 * Every place 3dit reaches (shared/whatLeaves.ts). It asks main for the saved
 * addresses and no AI for anything: opening the page that says what goes out
 * must not itself send a key to a server.
 */
function WhatLeaves(): ReactNode {
  const config = useEditor((s) => s.directorConfig)
  const status = useEditor((s) => s.directorStatus)
  const read = useEditor((s) => s.readDirectorConfig)
  const phone = usePhone() !== null
  useEffect(() => {
    void read()
  }, [read])
  return (
    <section data-what-leaves="" className="space-y-1.5">
      <h3 className={heading}>{LEAVES_TITLE}</h3>
      <p className={line}>{LEAVES_TOP}</p>
      {/* In a box, as the credits are: its rows' names are not the page's headings, and two of them are called what a part of the page is. */}
      <ul className="space-y-1.5 rounded border border-ink-800 bg-ink-950 p-2">
        {whatLeaves(config, status, phone).map(({ lead, words }) => (
          <li key={words} className={`break-words ${line}`}>
            <span className="font-medium text-ink-200">{lead}</span>
            <span className="block">{words}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Four parts in the approved drawing's order: the switch is over the sentence that says "above". */
function Security({ onReport }: { onReport: (e: MouseEvent) => void }): ReactNode {
  return (
    <>
      <UpdatesSection />
      <WhatLeaves />
      <FilesSection />
      <section className="space-y-1.5">
        <h3 className={heading}>Reports</h3>
        <button type="button" data-settings-report="" onClick={onReport} className={small}>
          {REPORT_TITLE}
        </button>
        <p className={line}>You see every word before anything is sent.</p>
        <p className={line}>{'The log is a file on this computer. Help > Show Logs opens its folder.'}</p>
      </section>
    </>
  )
}

function About(): ReactNode {
  const info = useEditor((s) => s.updateInfo)
  const askMain = useEditor((s) => s.refreshUpdateInfo)
  const openSetup = useEditor((s) => s.setSetupOpen)
  useEffect(() => {
    void askMain()
  }, [askMain])
  return (
    <>
      <section className="space-y-1 text-[11px] text-ink-400">
        <h3 className="text-[15px] font-semibold text-ink-100">{APP_NAME}</h3>
        {info && (
          <p>
            {UPDATE_VERSION} {info.version}
          </p>
        )}
        <p>
          Made by 3dit
          {' · '}
          {/* Opened in the browser by the window guard, as every link here is. */}
          <a href="https://3dit.meme" target="_blank" rel="noreferrer" className="text-accent-400 underline">
            https://3dit.meme
          </a>
        </p>
      </section>
      {/* The first-run setup card again (SetupScreen.tsx): opening it closes this window. */}
      <button type="button" data-setup-reopen="" onClick={once(() => openSetup(true))} className={small}>
        {SETUP_REOPEN}
      </button>
      <section data-credits="" className="space-y-1.5">
        <h3 className={heading}>{CREDITS_TITLE}</h3>
        <p className={line}>{CREDITS_THANKS}</p>
        {CREDITS.map(({ title, lines }) => (
          <div key={title} className="space-y-1 rounded border border-ink-800 bg-ink-950 p-2">
            <h4 className="text-[10.5px] font-medium text-ink-300">{title}</h4>
            {lines.map(({ lead, rest }) => (
              <p key={lead} className={`break-words ${line}`}>
                <span className="text-ink-200">{lead}</span>
                {' · '}
                {rest}
              </p>
            ))}
          </div>
        ))}
      </section>
    </>
  )
}
