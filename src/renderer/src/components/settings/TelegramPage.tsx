import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PhoneStatus } from '@shared/phone'
import {
  BEFORE_CONNECT,
  BOT_STEPS,
  BOT_WHAT,
  CANCEL,
  CANCEL_TITLE,
  CHECKING_KEY,
  CONNECT,
  CONNECT_PROBLEMS,
  DIGITS_NONE,
  DIGITS_TITLE,
  DIGITS_WRONG,
  DISCONNECT,
  DISCONNECTING,
  DISCONNECT_ASK,
  FETCHES_READER,
  KEPT_UNTIL,
  KEY_LABEL,
  KEY_PLACE,
  LEFT_AGAIN,
  LEFT_TITLE,
  LEFT_WORDS,
  LINE_TROUBLE,
  LINE_WELL,
  NEW_DIGITS,
  NO_AI,
  OPEN_AI_MODELS,
  PHONE_FAILED,
  PHONE_TITLE,
  PHONE_WHAT,
  STAY,
  STAY_CONNECTED,
  STAY_NOT_HELD,
  STAY_WORDS,
  WORKS_WHILE,
  answersWords,
  connectedWith,
  digitsShown,
  digitsWords,
  sendTo,
  workWords
} from '@shared/phonePageWords'
import { useEditor } from '../../store'
import { Field, dotClass, heading, input, linked, small } from '../SettingsPanel'
import { once } from '../tools/shared'

type Of<K extends PhoneStatus['is']> = Extract<PhoneStatus, { is: K }>

const line = 'text-[10.5px] leading-snug text-ink-500'
const text = 'text-[11px] leading-snug text-ink-400'
const trouble = 'text-[10.5px] leading-snug text-red-800'

const intoView = (el: HTMLElement | null): void => el?.scrollIntoView({ block: 'nearest' })

/** Main looks which AI answers only when it is asked how the phone is; what it finds is pushed, so the answer itself is not used. */
const lookAgain = (): void => void window.forge.phoneStatus().catch(() => undefined)

/**
 * Settings > Telegram, while a phone can be connected (an installed app keeps
 * the page in SettingsWindow.tsx that says it is not ready): make a bot and
 * paste its key, send six digits from the phone, connected.
 *
 * What main says of the phone comes by itself, to the store (phone.ts), and each
 * press here is answered the same way: a press that brought a state back too
 * could land after a newer one.
 */
export function TelegramPage({ status }: { status: Exclude<PhoneStatus, { is: 'closed' }> }): ReactNode {
  if (status.is === 'on') return <Connected status={status} />
  if (status.is === 'digits') return <Digits status={status} />
  return <MakeABot status={status} />
}

/** One press on its way to main, and whether the last one failed. */
function useAsk(): { busy: boolean; failed: boolean; ask: (asked: Promise<void>) => void } {
  const [at, setAt] = useState<'rest' | 'busy' | 'failed'>('rest')
  const ask = (asked: Promise<void>): void => {
    setAt('busy')
    asked.then(
      () => setAt('rest'),
      () => setAt('failed')
    )
  }
  return { busy: at === 'busy', failed: at === 'failed', ask }
}

/**
 * The key's box is the browser's own, not React's: given a `value`, React
 * writes what is typed into the box's `value` ATTRIBUTE as well (React 19.3,
 * read in its source), where the page's HTML holds it. So nothing here has the
 * key: whether there is anything typed is all the page knows, and the box is
 * emptied in the same step that sends it.
 */
function MakeABot({ status }: { status: Of<'off'> | Of<'checking'> }): ReactNode {
  const box = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState(false)
  const { busy, failed, ask } = useAsk()
  const checking = busy || status.is === 'checking'
  const problem = checking ? null : status.is === 'off' && status.problem ? CONNECT_PROBLEMS[status.problem] : failed ? PHONE_FAILED : null

  const connect = (): void => {
    const field = box.current
    if (!field || checking || field.value.trim() === '') return
    ask(window.forge.phoneConnect(field.value))
    field.value = ''
    setTyped(false)
  }

  return (
    <>
      <section className="space-y-1.5">
        <h3 className={heading}>{PHONE_TITLE}</h3>
        <p className={text}>{PHONE_WHAT}</p>
        <p className={text}>{BOT_WHAT}</p>
      </section>
      <ol data-phone-steps="" className="space-y-2.5">
        {BOT_STEPS.map(({ lead, lines }, i) => (
          <li key={lead} className="flex gap-2.5">
            <span aria-hidden className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-ink-800 text-[10.5px] font-semibold text-ink-300">
              {i + 1}
            </span>
            <div className="min-w-0 space-y-0.5 pt-px">
              <p className="text-[11.5px] font-medium leading-snug text-ink-200">{lead}</p>
              {lines.map((words) => (
                <p key={words} className={`break-words ${text}`}>
                  {linked(words)}
                </p>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <section className="space-y-1.5">
        <Field label={KEY_LABEL}>
          <input
            ref={box}
            data-phone-key=""
            type="password"
            autoComplete="off"
            className={`${input} disabled:opacity-40`}
            placeholder={KEY_PLACE}
            disabled={checking}
            onChange={(e) => setTyped(e.target.value.trim() !== '')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) connect()
            }}
          />
          <button type="button" data-phone-connect="" className={`shrink-0 ${small}`} disabled={checking || !typed} onClick={once(connect)}>
            {checking ? CHECKING_KEY : CONNECT}
          </button>
        </Field>
        {problem && (
          <p ref={intoView} role="alert" data-phone-problem="" className={trouble}>
            {problem}
          </p>
        )}
        <p className={line}>{BEFORE_CONNECT}</p>
        <p className={line}>{FETCHES_READER}</p>
      </section>
    </>
  )
}

function Digits({ status }: { status: Of<'digits'> }): ReactNode {
  const { busy, failed, ask } = useAsk()
  const { bot, digits, why, wrong } = status
  return (
    <section className="space-y-2.5">
      <h3 className={heading}>{DIGITS_TITLE}</h3>
      {digits === null ? (
        <p role="alert" className={text}>
          {DIGITS_NONE[why ?? 'over']}
        </p>
      ) : (
        <>
          <p data-phone-digits="" className="font-mono text-[30px] font-medium leading-none tracking-[0.08em] text-ink-100">
            {digitsShown(digits)}
          </p>
          <p className={`break-words ${text}`}>{digitsWords(bot)}</p>
          {wrong && (
            <p role="alert" className={trouble}>
              {DIGITS_WRONG}
            </p>
          )}
        </>
      )}
      <div className="flex gap-1">
        <button type="button" data-phone-new-digits="" className={small} disabled={busy} onClick={once(() => ask(window.forge.phoneDigits()))}>
          {NEW_DIGITS}
        </button>
        <button type="button" data-phone-cancel="" className={small} disabled={busy} title={CANCEL_TITLE} onClick={once(() => ask(window.forge.phoneCancel()))}>
          {CANCEL}
        </button>
      </div>
      {failed && (
        <p role="alert" className={trouble}>
          {PHONE_FAILED}
        </p>
      )}
    </section>
  )
}

function Connected({ status }: { status: Of<'on'> }): ReactNode {
  const openPage = useEditor((s) => s.setSettingsPage)
  const [asking, setAsking] = useState(false)
  const { busy, failed, ask } = useAsk()
  const disconnect = once(() => ask(window.forge.phoneDisconnect()))
  const { bot, phone, line: at, reading, waiting, ai, stay } = status
  // Now, and at every return to the window: LM Studio or Ollama may have been opened or closed in between.
  useEffect(() => {
    lookAgain()
    window.addEventListener('focus', lookAgain)
    return () => window.removeEventListener('focus', lookAgain)
  }, [])
  const failure = failed && (
    <p role="alert" className={trouble}>
      {PHONE_FAILED}
    </p>
  )

  if (status.leftBehind) {
    return (
      <section data-phone-left="" className="space-y-1.5">
        <Heading dot="red">{LEFT_TITLE}</Heading>
        <p className={text}>{LEFT_WORDS}</p>
        <button type="button" className={small} disabled={busy} onClick={disconnect}>
          {busy ? DISCONNECTING : LEFT_AGAIN}
        </button>
        {failure}
      </section>
    )
  }
  // The copy that listens holds the key and the file: nothing pressed in this one could do what it says.
  if (at === 'twice') {
    return (
      <section className="space-y-1.5">
        <Heading dot="red">{connectedWith(phone)}</Heading>
        <p className={text}>{LINE_TROUBLE.twice}</p>
      </section>
    )
  }

  const work = workWords(reading, waiting)
  return (
    <>
      <section className="space-y-1.5">
        {at === 'starting' || at === 'listening' ? (
          <>
            <Heading dot={at === 'listening' ? 'green' : 'grey'} word={LINE_WELL[at]}>
              {connectedWith(phone)}
            </Heading>
            <p className={`break-words ${text}`}>{sendTo(bot)}</p>
          </>
        ) : (
          <>
            <Heading dot="red">{connectedWith(phone)}</Heading>
            <p role="alert" className={trouble}>
              {LINE_TROUBLE[at]}
            </p>
          </>
        )}
        {work && (
          <p data-phone-work="" className="text-[11px] leading-snug text-ink-200">
            {work}
          </p>
        )}
        {ai ? (
          <p data-phone-ai="" className={`break-words ${text}`}>
            {answersWords(ai)}
          </p>
        ) : (
          <div data-phone-ai="" className="flex items-center justify-between gap-2">
            <p className="text-[11px] leading-snug text-ink-200">{NO_AI}</p>
            <button type="button" data-phone-open-ai="" className={`shrink-0 ${small}`} onClick={once(() => openPage('ai'))}>
              {OPEN_AI_MODELS}
            </button>
          </div>
        )}
      </section>
      {stay && (
        <section className="space-y-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={stay.on}
            data-phone-stay=""
            onClick={() => ask(window.forge.phoneStay(!stay.on))}
            className="flex w-full items-center justify-between gap-2 rounded bg-ink-800 px-2 py-1 text-left text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100"
          >
            <span className="min-w-0">{STAY}</span>
            <span aria-hidden className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${stay.on ? 'bg-accent-500' : 'bg-ink-600'}`}>
              <span className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${stay.on ? 'left-3.5' : 'left-0.5'}`} />
            </span>
          </button>
          {stay.on && stay.held !== 'yes' && (
            <p data-phone-not-held="" className="text-[10.5px] leading-snug text-ink-300">
              {STAY_NOT_HELD[stay.held]}
            </p>
          )}
          <p className={line}>{STAY_WORDS}</p>
        </section>
      )}
      <section className="space-y-1.5">
        <p className={line}>{WORKS_WHILE}</p>
        <p className={line}>{KEPT_UNTIL}</p>
        <button type="button" data-phone-disconnect="" className={small} disabled={asking} onClick={once(() => setAsking(true))}>
          {DISCONNECT}
        </button>
        {asking && (
          <div ref={intoView} data-phone-ask="" className="space-y-1 rounded border border-ink-800 p-2">
            <p className="text-[10.5px] leading-snug text-ink-300">{DISCONNECT_ASK}</p>
            <div className="flex gap-1">
              <button type="button" data-phone-disconnect-now="" className={small} disabled={busy} onClick={disconnect}>
                {busy ? DISCONNECTING : DISCONNECT}
              </button>
              <button type="button" className={small} disabled={busy} onClick={once(() => setAsking(false))}>
                {STAY_CONNECTED}
              </button>
            </div>
          </div>
        )}
        {failure}
      </section>
    </>
  )
}

/** The AI helper's dot, for the phone, and beside the name how it goes while it goes well. */
function Heading({ dot, word, children }: { dot: 'green' | 'grey' | 'red'; word?: string; children: string }): ReactNode {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className={`size-1.5 shrink-0 self-center rounded-full ${dotClass(dot)}`} />
      <h3 className={`min-w-0 break-words ${heading}`}>{children}</h3>
      {word && (
        <span aria-live="polite" className="shrink-0 text-[10.5px] text-ink-500">
          {word}
        </span>
      )}
    </div>
  )
}
