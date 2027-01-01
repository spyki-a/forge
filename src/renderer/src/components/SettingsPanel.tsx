import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { keptHere, modelRunsAt, runsElsewhereLine, serverSide, type LlmStatus, type PublicDirectorConfig, type ServerSide } from '@shared/director/provider'
import { KEY_REPLACES, KEY_WAITS_FOR_ADDRESS, keyOriginOf } from '@shared/director/keyBinding'
import { formatBytes } from '@shared/assets/pack'
import { SPEECH_MODEL_BUSY, SPEECH_MODEL_HOST, SPEECH_MODEL_NAMES, STOP_SPEECH_MODEL } from '@shared/asr/speechModel'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { HELPER_PACK } from '@shared/sidecar/packManifest'
import { helperCan } from '@shared/sidecar/helperCan'
import { plainError } from '@shared/errorText'
import {
  helperParts,
  helperRow,
  packFactsFor,
  saidAtTheRow,
  INSTALLED,
  USED_BY_TRANSCRIBE,
  speechModelLines,
  type HelperActionKind,
  type HelperDot,
  type HelperRow,
  type PackFacts
} from '@shared/sidecar/row'
import { useEditor } from '../store'
import { APP_NAME } from '@shared/appName'
import {
  UPDATE_CHECK_NOW,
  UPDATE_CHECKING,
  UPDATE_DOWNLOAD,
  UPDATE_IS_OUT,
  UPDATE_NEWEST,
  UPDATE_ROW_TITLE,
  UPDATE_SWITCH,
  UPDATE_VERSION
} from '@shared/update'
import { openDownloadPage } from './UpdateBar'
import { onePress } from './tools/shared'

/**
 * Settings' sections: every outside service the app talks to, each drawn on
 * its page of the settings window (SettingsWindow.tsx, which imports from here;
 * this file must never import it, or the window's files form a ring), and some
 * of them on the first-run setup card too (SetupScreen.tsx).
 *
 *   ModelServersSection   Settings > AI models: the Director's provider block,
 *                         moved here whole from Director.tsx, which keeps only
 *                         the line saying who would answer (so Direct is never
 *                         pressed blind) and a gear that opens that page.
 *   SpeechModelSection    Settings > Voice models: the choice of three.
 *   HelperStatusSection   Settings > AI helper (docs/CLIPS.md §3a.4): its
 *                         state and the presses with their sizes (Install,
 *                         Repair, Update, Remove, Check again). The ONLY
 *                         Install in the app (§16.41): every other "needs the
 *                         AI helper" is a `HelperPointer` to that page.
 *   UpdatesSection        Settings > Security, updates, logs.
 *
 * THE KEY IS WRITE-ONLY. It lives in the settings file in the main process,
 * and what crosses the bridge is `publicConfig` (shared/director/provider.ts),
 * which puts `hasKey` in its place. So this panel can say THAT there is a key,
 * and can send a new one or an empty one, and nothing more: the field holds
 * only what is being typed, and is emptied the moment it is sent. Never read a
 * key back, render it, log it, or put it in a title or an error message —
 * tests/settingsPanel.test.ts holds this file to it.
 *
 * At rest a section is names, values and controls, and no explaining sentence
 * (SettingsWindow.tsx says why): what a control does is on its title.
 *
 * On screen the Python helper is the "AI helper", never the "sidecar": the
 * user's sidecar is the left panel (the Shelf, WINDOW.md §1).
 */

export const input =
  'min-w-0 flex-1 rounded border border-ink-800 bg-ink-950 px-1.5 py-1 text-[11px] text-ink-200 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none'
export const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-400 hover:bg-ink-700 hover:text-ink-200 disabled:opacity-40'
export const heading = 'text-[11.5px] font-medium text-ink-200'

/**
 * A model server's address: typed freely, SAVED only when the box is left,
 * Enter is pressed, or the panel closes under it (security review B7).
 *
 * It saved on every keystroke, and every save asked the half-typed address
 * ('h', 'ht', 'api.example.co') for its models, with the hosted key. Now the
 * typing stays in this box until the person is done, so nothing is asked of
 * an address they are still writing. Back, the X and Escape take the page
 * away before the box would blur, so the unmount saves too, once, if the
 * address changed. A new value from the store shows unless the person is typing.
 */
export function AddressBox({
  value,
  placeholder,
  onSave
}: {
  value: string
  placeholder?: string
  onSave: (address: string) => void
}): ReactNode {
  const [draft, setDraft] = useState(value)
  const typing = useRef(false)
  const latest = useRef({ draft: value, saved: value, onSave })
  latest.current.onSave = onSave
  useEffect(() => {
    latest.current.saved = value
    if (!typing.current) {
      latest.current.draft = value
      setDraft(value)
    }
  }, [value])
  const commit = (): void => {
    typing.current = false
    const now = latest.current
    if (now.draft === now.saved) return
    now.saved = now.draft
    now.onSave(now.draft)
  }
  useEffect(() => () => commit(), [])
  return (
    <input
      className={input}
      value={draft}
      placeholder={placeholder}
      onChange={(e) => {
        typing.current = true
        latest.current.draft = e.target.value
        setDraft(e.target.value)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit()
      }}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-[10.5px] text-ink-400">{label}</span>
      {children}
    </label>
  )
}

/**
 * This window's pack in the manifest: the sizes the ready and failed rows
 * name, whose statuses carry no offer, and the `expects` the feature count is
 * out of. By the renderer's platform ('MacIntel', 'Win32'): the app ships one
 * build per platform (row.ts `packFactsFor`).
 */
export const THIS_PACK: PackFacts = packFactsFor(HELPER_PACK, typeof navigator === 'undefined' ? '' : navigator.platform)

/**
 * The AI helper's row from the store: the one reading the header's gear and
 * this panel both show, so they cannot disagree (shared/sidecar/row.ts).
 */
export function useHelperRow(): HelperRow {
  const status = useEditor((s) => s.helperStatus)
  const job = useEditor((s) => s.helperJob)
  return helperRow({ status, pack: THIS_PACK, job })
}

const DOT_CLASS: Record<HelperDot, string> = {
  grey: 'bg-ink-600',
  green: 'bg-emerald-500',
  red: 'bg-red-500'
}

/** The dot's colour class: grey, green or red. */
export function dotClass(dot: HelperDot): string {
  return DOT_CLASS[dot]
}

/** Every pointer's words: the census rows match them, so they stay as they were. */
export const NEEDS_THE_HELPER = 'needs the AI helper'
/** A pointer's title: where the one Install is. */
export const POINTER_TITLE = 'install it in Settings'

/**
 * "needs the AI helper", as a small button that opens Settings > AI helper
 * (docs/CLIPS.md §3a.4 "Everywhere else is a pointer, not a second Install",
 * §16.41). The first click of a burst alone: the window opens under the
 * pointer, and on that page the second could press Install, a large download.
 */
export function HelperPointer({ className = '' }: { className?: string }): ReactNode {
  const openSettingsAt = useEditor((s) => s.openSettingsAt)
  return (
    <button
      type="button"
      data-helper-pointer=""
      onClick={(e) => {
        if (e.detail === 1) onePress()
        openSettingsAt('helper')
      }}
      title={POINTER_TITLE}
      className={`underline decoration-dotted underline-offset-2 hover:text-ink-200 ${className}`}
    >
      {NEEDS_THE_HELPER}
    </button>
  )
}

/** What each press does, on its title, and after it where a download comes from (row.ts `downloads`). Install's says what it is for: nothing in sight does. */
const ACTION_TITLE: Record<HelperActionKind, string> = {
  install: 'Turns speech into words, finds the beat, splits vocals and music, follows faces and cuts people out. The editor works without it',
  repair: 'Download the AI helper again and replace the one on this computer',
  update: 'Install the AI helper this version of the app needs, in place of the older one',
  remove: 'Delete the AI helper from this computer',
  checkAgain: 'Check the installed AI helper again, downloading nothing: after installing the Visual C++ runtime, say'
}

/** Each press while it runs: what its button says, and what every other button's title says. */
const ACTION_BUSY: Record<HelperActionKind, string> = {
  install: 'Starting the install…',
  repair: 'Starting the repair…',
  update: 'Starting the update…',
  remove: 'Removing…',
  checkAgain: 'Checking…'
}

/** A sentence with its links pressable: they open in the browser (main's window-open handler, shell.openExternal). */
export function linked(sentence: string): ReactNode {
  const parts = sentence.split(/(https:\/\/[^\s,]+)/)
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer" className="text-accent-400 underline">
        {part}
      </a>
    ) : (
      part
    )
  )
}

/**
 * The AI helper's row (docs/CLIPS.md §3a.4): the dot, the state, its size on
 * this machine or why not, the presses with their sizes in the Key row's
 * small style, what is wrong under them, Remove's confirm, then the last
 * refusal. `titled` off where the page's own title says it.
 *
 * No hook but the store's, so a test can call it as a function and press
 * what it returns. Every press goes through the store, which calls the
 * bridge; the EXPORT strip carries a helper job's bar and X, so there is no
 * second bar here.
 */
export function HelperStatusSection({ titled = true }: { titled?: boolean }): ReactNode {
  const row = useHelperRow()
  const ui = useEditor((s) => s.helperUi)
  const press = useEditor((s) => s.pressHelper)
  const setRemoveModels = useEditor((s) => s.setRemoveModels)
  const cancelRemove = useEditor((s) => s.cancelRemove)
  const confirmRemove = useEditor((s) => s.confirmRemove)
  const waiting = ui.busy !== null ? ACTION_BUSY[ui.busy] : null

  return (
    <section data-helper-row="" className="space-y-1">
      {titled && <h3 className={heading}>AI helper</h3>}
      <div className="flex items-start gap-1.5 text-[11px] text-ink-300">
        <span className={`mt-[5px] size-1.5 shrink-0 rounded-full ${dotClass(row.dot)}`} />
        <span title={row.title} className="min-w-0 leading-snug">
          <span>{row.word}</span>
          {row.line && <span className="text-ink-500"> · {row.line}</span>}
        </span>
      </div>
      {row.actions.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {row.actions.map((action) => (
            <button
              key={action.kind}
              type="button"
              data-helper-action={action.kind}
              className={small}
              disabled={action.disabled !== undefined || ui.busy !== null || (action.kind === 'remove' && ui.removing !== null)}
              title={action.disabled ?? waiting ?? (action.downloads ? `${ACTION_TITLE[action.kind]}. ${action.downloads}` : ACTION_TITLE[action.kind])}
              onClick={() => void press(action.kind)}
            >
              {ui.busy === action.kind ? ACTION_BUSY[action.kind] : action.label}
            </button>
          ))}
        </div>
      )}
      {/* Under the presses: the Visual C++ runtime's sentence, each integrity problem, an old pack's. */}
      {row.detail?.map((sentence, i) => (
        <p key={i} className="break-words text-[10.5px] leading-snug text-ink-500">
          {linked(sentence)}
        </p>
      ))}
      {ui.removing && (
        <div data-helper-remove="" className="space-y-1 rounded border border-ink-800 p-2">
          <p className="text-[10.5px] leading-snug text-ink-300">Remove the AI helper? Frees {formatBytes(THIS_PACK.bytesOnDisk)}.</p>
          <label className="flex items-center gap-1.5 text-[10.5px] text-ink-400">
            <input
              type="checkbox"
              checked={ui.removing.models}
              onChange={(e) => setRemoveModels(e.target.checked)}
            />
            Downloaded models too
            {typeof ui.removing.modelsBytes === 'number' && ui.removing.modelsBytes > 0 && (
              <span data-models-bytes="" className="text-ink-500">
                {' · '}
                {formatBytes(ui.removing.modelsBytes)}
              </span>
            )}
          </label>
          <div className="flex gap-1">
            <button type="button" className={small} disabled={ui.busy !== null} onClick={() => void confirmRemove()}>
              {ui.busy === 'remove' ? ACTION_BUSY.remove : 'Remove it'}
            </button>
            <button type="button" className={small} disabled={ui.busy !== null} onClick={cancelRemove}>
              Keep it
            </button>
          </div>
        </div>
      )}
      {ui.error && <p className="text-[10.5px] leading-snug text-red-800">{saidAtTheRow(ui.error, row.actions)}</p>}
    </section>
  )
}

/** Whether the person finder is on this computer, asked once the helper can answer and nobody knows; never downloads. */
export function usePersonFinderAsked(): void {
  const unknown = useEditor((s) => s.personModel === null)
  const ask = useEditor((s) => s.askPersonFinder)
  const can = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.peopleModel))
  useEffect(() => {
    if (can && unknown) void ask()
  }, [can, unknown, ask])
}

/**
 * The voice splitter and the two finders on Settings > AI helper: there, or
 * brought by their first use. Asked once the helper can answer and nobody
 * knows; never downloads. Remove with "Downloaded models too"
 * forgets the answers (store.ts `confirmRemove`), so none is still said to be
 * here.
 */
export function HelperPartsSection(): ReactNode {
  const splitter = useEditor((s) => s.splitModel)
  const faces = useEditor((s) => s.reframe.model)
  const askSplitter = useEditor((s) => s.refreshSplitModel)
  const askFaces = useEditor((s) => s.refreshReframeModel)
  const canSplit = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.splitModel))
  const canFollow = useEditor((s) => helperCan(s.helperStatus, SIDECAR_METHODS.facesModel))
  const splitterUnknown = splitter === null
  const facesUnknown = faces === null
  useEffect(() => {
    if (canSplit && splitterUnknown) void askSplitter()
  }, [canSplit, splitterUnknown, askSplitter])
  useEffect(() => {
    if (canFollow && facesUnknown) void askFaces()
  }, [canFollow, facesUnknown, askFaces])
  usePersonFinderAsked()
  const people = useEditor((s) => s.personModel)
  const parts = helperParts(splitter, faces, people)
  if (parts.length === 0) return null
  return (
    <section data-helper-parts="" className="space-y-1">
      {parts.map((part) => (
        <p key={part} className="text-[10.5px] leading-snug text-ink-500">
          {part}
        </p>
      ))}
    </section>
  )
}

/**
 * The speech models' lines and the choice, asked once the helper can
 * transcribe and one of them is not known. Never downloads. Called by both
 * places that draw `SpeechModelSection` (Settings > Voice models, the setup card): a hook,
 * not an effect inside the section, so the section stays callable as a plain
 * function in its tests.
 */
export function useSpeechModelsAsked(): void {
  const helperStatus = useEditor((s) => s.helperStatus)
  const speechModels = useEditor((s) => s.speechModels)
  const speechChoice = useEditor((s) => s.speechChoice)
  const refreshSpeechModels = useEditor((s) => s.refreshSpeechModels)
  const canTranscribe = helperCan(helperStatus, SIDECAR_METHODS.transcribe)
  const speechKnown = speechChoice !== null && SPEECH_MODEL_NAMES.every((name) => speechModels[name] !== undefined)
  useEffect(() => {
    if (canTranscribe && !speechKnown) void refreshSpeechModels()
  }, [canTranscribe, speechKnown, refreshSpeechModels])
}

/**
 * The speech model: a choice of three (since 2026-11-20), drawn once the
 * helper can transcribe. Its heading is the setup card's; on Voice models it
 * is all there is.
 */
export function SpeechModelSection(): ReactNode {
  const row = useHelperRow()
  const status = useEditor((s) => s.helperStatus)
  const speechModels = useEditor((s) => s.speechModels)
  const speechChoice = useEditor((s) => s.speechChoice)
  const speechFetch = useEditor((s) => s.speechFetch)
  const getSpeechModel = useEditor((s) => s.getSpeechModel)
  const cancelSpeechModel = useEditor((s) => s.cancelSpeechModel)
  const chooseSpeechModel = useEditor((s) => s.chooseSpeechModel)
  const speech = speechModelLines(speechModels, speechChoice, helperCan(status, SIDECAR_METHODS.transcribe), speechFetch)
  // A helper job running: every press here waits for it, with its reason (row.ts).
  const jobReason = row.actions.find((a) => a.disabled !== undefined)?.disabled

  return (
    <>
      {/*
        The speech model: a choice of three (since 2026-11-20). One radio group, so Tab reaches it and the arrows
        move the choice; choosing NEVER downloads. Each absent model has its own sized press, which fetches the
        model of its line; one fetch at a time, the other presses waiting for it with the reason said under them.
      */}
      {speech && (
        <fieldset data-speech-model="" aria-label="Speech model" className="space-y-0.5 text-[10.5px] text-ink-400">
          {speech.map((line) => (
            // The words keep the row's width: a press or a fetch's progress that does not fit beside them goes under them, to the right.
            <div key={line.name} data-speech-line={line.name} className="flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5">
              <label className="mr-auto flex min-w-0 items-center gap-1.5">
                <input
                  type="radio"
                  name="forge-speech-model"
                  value={line.name}
                  checked={line.chosen}
                  onChange={() => void chooseSpeechModel(line.name)}
                />
                <span className="min-w-0">
                  {line.chosen ? (
                    <span data-speech-chosen="" title={USED_BY_TRANSCRIBE} className="text-ink-200">
                      {line.label}
                    </span>
                  ) : (
                    <span>{line.label}</span>
                  )}
                  <span title={line.about} className="text-ink-500">
                    {' · '}
                    {line.size}
                    {' · '}
                    {line.hint}
                  </span>
                  {line.state === 'present' && (
                    <span>
                      {' · '}
                      {INSTALLED}
                    </span>
                  )}
                </span>
              </label>
              {line.get !== undefined && (
                <button
                  type="button"
                  data-speech-get={line.name}
                  className={`shrink-0 ${small}`}
                  disabled={jobReason !== undefined || line.busy === true}
                  title={
                    jobReason ??
                    (line.busy ? SPEECH_MODEL_BUSY : `Fetched once from ${speechModels[line.name]?.host ?? SPEECH_MODEL_HOST}, then kept on this computer: Transcribe needs it when it is chosen`)
                  }
                  onClick={() => void getSpeechModel(line.name)}
                >
                  {line.get}
                </button>
              )}
              {line.progress !== undefined && (
                <span className="flex shrink-0 items-center gap-1">
                  <span>{line.progress}</span>
                  <button type="button" data-speech-cancel="" className={small} title={STOP_SPEECH_MODEL} aria-label={STOP_SPEECH_MODEL} onClick={cancelSpeechModel}>
                    <X size={10} />
                  </button>
                </span>
              )}
            </div>
          ))}
          {speech.some((line) => line.busy) && (
            <p data-speech-busy="" className="leading-snug text-ink-500">
              {SPEECH_MODEL_BUSY}
            </p>
          )}
        </fieldset>
      )}
    </>
  )
}

/**
 * The update notice's row (src/shared/update.ts): the version the app is, the
 * switch for the launch check (on by default), Check now and its result line.
 * Check now is the only press here that reaches the network, and only main
 * makes the request; Download opens the download page on the owner's
 * website in the browser, as the bar's does. Asks main for the version and the switch when drawn.
 */
export function UpdatesSection(): ReactNode {
  const info = useEditor((s) => s.updateInfo)
  const askMain = useEditor((s) => s.refreshUpdateInfo)
  const setNotice = useEditor((s) => s.setUpdateNotice)
  const check = useEditor((s) => s.updateCheck)
  const checkNow = useEditor((s) => s.checkForUpdate)
  useEffect(() => {
    void askMain()
  }, [askMain])
  const notice = info?.notice !== false
  return (
    <section data-updates-row="" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className={heading}>{UPDATE_ROW_TITLE}</h3>
        {info && (
          <span className="shrink-0 text-[10.5px] text-ink-500">
            {UPDATE_VERSION} {info.version}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={notice}
        data-updates-switch=""
        onClick={() => void setNotice(!notice)}
        className="flex w-full items-center justify-between gap-2 rounded bg-ink-800 px-2 py-1 text-left text-[10.5px] text-ink-300 hover:bg-ink-700 hover:text-ink-100"
      >
        <span className="min-w-0">{UPDATE_SWITCH}</span>
        <span aria-hidden className={`relative h-3 w-6 shrink-0 rounded-full transition-colors ${notice ? 'bg-accent-500' : 'bg-ink-600'}`}>
          <span className={`absolute top-0.5 h-2 w-2 rounded-full bg-ink-950 transition-all ${notice ? 'left-3.5' : 'left-0.5'}`} />
        </span>
      </button>
      <div className="flex flex-wrap items-center gap-2">
        <button data-updates-check="" className={small} disabled={check.kind === 'checking'} onClick={() => void checkNow()}>
          {check.kind === 'checking' ? UPDATE_CHECKING : UPDATE_CHECK_NOW}
        </button>
        {check.kind === 'newest' && <span className="text-[10.5px] text-ink-500">{UPDATE_NEWEST}</span>}
        {check.kind === 'newer' && (
          <>
            <span className="min-w-0 break-words text-[10.5px] text-ink-200">
              {APP_NAME} <strong>{check.found.version}</strong> {UPDATE_IS_OUT}
            </span>
            <button data-updates-download="" className={small} onClick={() => void openDownloadPage(check.found.page)}>
              {UPDATE_DOWNLOAD}
            </button>
          </>
        )}
      </div>
      {check.kind === 'failed' && <p data-updates-failed="" className="text-[10.5px] leading-snug text-ink-500">{check.message}</p>}
    </section>
  )
}

/**
 * The four choices, as the approved drawing has them. The saved choice is one of three: LM Studio and Hosted are the two sides of one (`serverSide`).
 * The two that may send something away say so on their titles.
 */
const AI_CHOICES: readonly { id: 'auto' | 'ollama' | ServerSide; name: string; title?: string }[] = [
  { id: 'auto', name: 'Auto', title: 'Uses whichever is ready, on this computer first.' },
  { id: 'ollama', name: 'Ollama' },
  { id: 'lmstudio', name: 'LM Studio' },
  { id: 'hosted', name: 'Hosted', title: 'A server elsewhere, with your key. It is sent your words and small copies of your photos.' }
]

/** Under the hosted server's rows, on Auto too: shared/whatLeaves.ts has the whole of it. */
const HOSTED_GETS = 'Your words and photos go there.'

/** What the rows of the server in use stand under. */
const SERVER_HEADING: Record<ServerSide, string> = {
  lmstudio: 'LM Studio',
  hosted: 'Hosted'
}

const READY = 'Ready'
const NOT_READY = 'Not ready'

/** A server's reason beside its own boxes: the place it sends a person to is where they are. */
const reasonHere = (reason: string): string => plainError(reason).replace(' in Settings > AI models', '')

/** On Auto, how the server that has no rows on the page is, the kept one, and on its title what that means. Null while there is nothing to say. */
function keptLine(config: PublicDirectorConfig, aside: LlmStatus | undefined): { line: string; title: string } | null {
  if (!config.other || config.other.baseUrl.trim() === '') return null
  if (!keptHere(config)) return { line: 'Hosted · Kept', title: 'Your hosted server is kept, and Auto does not ask it. Press Hosted to use it.' }
  if (!aside) return null
  return aside.ready
    ? { line: 'LM Studio · Ready', title: `LM Studio is kept too, and is ready with ${config.other.model}.` }
    : { line: 'LM Studio · Not ready', title: 'LM Studio is kept too, but is not ready. Press LM Studio to see why.' }
}

/**
 * A server's name over its boxes, and how it is: nothing until it was asked.
 * On Auto its reason is the word's title, because nobody chose this server;
 * chosen by name, the reason is under its boxes.
 */
function ServerHead({ name, asked, auto }: { name: string; asked: LlmStatus | undefined; auto: boolean }): ReactNode {
  return (
    <div className="flex items-baseline gap-2 pt-1">
      <span className="text-[10px] uppercase tracking-wide text-ink-600">{name}</span>
      {asked && (
        <span data-ai-state={asked.id} title={auto && !asked.ready && asked.reason ? reasonHere(asked.reason) : undefined} className={`text-[10px] ${asked.ready ? 'text-ink-300' : 'text-ink-500'}`}>
          {asked.ready ? READY : NOT_READY}
        </span>
      )}
    </div>
  )
}

/** Why the server chosen by name is not ready. */
function WhyNot({ asked }: { asked: LlmStatus | undefined }): ReactNode {
  if (!asked || asked.ready || !asked.reason) return null
  return <div className="text-[10px] text-ink-500">{reasonHere(asked.reason)}</div>
}

/**
 * The hosted key's one field: what is typed, sent once, and emptied. Its own
 * component so that a press of another choice starts it afresh (`key` on it):
 * a key typed for one server and not saved must not be saved for the next.
 *
 * One key is kept, whichever server is in use. LM Studio's rows call it saved
 * only when it goes there: the hosted server's read as theirs, and their Clear
 * deleted it. Hosted's rows say whose it is in the line under them.
 */
function KeyField({
  side,
  openai,
  setProvider
}: {
  side: ServerSide
  openai: PublicDirectorConfig['openai']
  setProvider: ReturnType<typeof useEditor.getState>['setDirectorProvider']
}): ReactNode {
  const [key, setKey] = useState('')
  const typed = key.trim().length > 0
  const saved = side === 'lmstudio' ? openai.keyGoes : openai.hasKey
  const noAddress = keyOriginOf(openai.baseUrl) === ''
  const note = noAddress ? KEY_WAITS_FOR_ADDRESS : openai.hasKey && !saved ? KEY_REPLACES : null
  return (
    <>
      <Field label="Key">
        <input
          className={input}
          type="password"
          value={key}
          placeholder={saved ? '•••••••• (saved)' : side === 'lmstudio' ? 'not needed locally' : 'paste your key'}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          className={small}
          disabled={!typed || noAddress}
          onClick={() => {
            void setProvider({ openai: { apiKey: key.trim() } })
            setKey('')
          }}
        >
          Save
        </button>
        {saved && (
          <button className={small} onClick={() => void setProvider({ openai: { apiKey: '' } })}>
            Clear
          </button>
        )}
      </Field>
      {typed && note && <div className="text-[10px] text-ink-500">{note}</div>}
    </>
  )
}

/**
 * The AI the app asks: Auto, Ollama, LM Studio or Hosted, each server's
 * address and model, and the hosted key, write-only. Its own section so the
 * first-run setup card draws exactly this one (SetupScreen.tsx) and the key
 * has one field in the app, in this file (tests/settingsPanel.test.ts).
 * `titled` off on Settings > AI models, whose title says it.
 *
 * Which rows each choice shows:
 *
 *   Auto        Ollama's Server and Model, then the Server, Model and Key of
 *               the server in use, then one line on the kept one
 *   Ollama      its Server and Model
 *   LM Studio   Server, Model, Key (a local server can be set to want one)
 *   Hosted      Server, Model, Key
 *
 * Beside each server's name stands Ready or Not ready, and why not only for
 * the one chosen by name. So the Key is wherever the server's address is, and a sentence that asks for
 * the key never stands on a page without its box.
 *
 * Asks the servers again when it is drawn: the Director asks on its own mount
 * too; neither depends on the other being on screen.
 */
export function ModelServersSection({ titled = true }: { titled?: boolean }): ReactNode {
  const status = useEditor((s) => s.directorStatus)
  const config = useEditor((s) => s.directorConfig)
  const refresh = useEditor((s) => s.refreshDirector)
  const setProvider = useEditor((s) => s.setDirectorProvider)
  const [presses, setPresses] = useState(0)

  useEffect(() => {
    void refresh()
  }, [refresh])

  const ollama = status?.find((p) => p.id === 'ollama')
  const openai = status?.find((p) => p.id === 'openai' && !p.aside)
  const aside = status?.find((p) => p.aside)

  const modelPicker = (
    id: 'ollama' | 'openai',
    models: string[] | undefined,
    current: string
  ): ReactNode => {
    const options = models && models.length > 0 ? models : []
    if (options.length === 0) {
      // The address box holds a typed model name too: saved on blur, Enter or unmount, once, only when changed
      // (fine-tuning Round 7, item 14: no save and no status ask per letter).
      return (
        <AddressBox
          value={current}
          placeholder="model name"
          onSave={(model) => void setProvider({ [id]: { model } } as Parameters<typeof setProvider>[0])}
        />
      )
    }
    return (
      <select
        className={input}
        value={options.includes(current) ? current : ''}
        onChange={(e) =>
          void setProvider({ [id]: { model: e.target.value } } as Parameters<typeof setProvider>[0])
        }
      >
        <option value="">choose a model…</option>
        {options.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
    )
  }

  if (!config) {
    return (
      <section className="space-y-1.5">
        {titled && <h3 className={heading}>AI models</h3>}
        <div className="text-[10.5px] text-ink-600">Looking for your AI…</div>
      </section>
    )
  }

  const side = serverSide(config)
  const chosen = config.provider === 'openai' ? side : config.provider
  const runsAt = modelRunsAt(config.ollama.model, ollama?.elsewhere)
  const kept = keptLine(config, aside)

  return (
    <section className="space-y-1.5">
      {titled && <h3 className={heading}>AI models</h3>}
      <div className="flex gap-1">
        {AI_CHOICES.map(({ id, name, title }) => (
          <button
            key={id}
            data-ai-choice={id}
            title={title}
            aria-pressed={chosen === id}
            onClick={() => {
              setPresses((n) => n + 1)
              void setProvider(id === 'lmstudio' || id === 'hosted' ? { side: id } : { provider: id })
            }}
            className={`flex-1 rounded px-1.5 py-1 text-[10.5px] ${
              chosen === id ? 'bg-accent-500 text-ink-950' : 'bg-ink-800 text-ink-400 hover:bg-ink-700'
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      {(chosen === 'auto' || chosen === 'ollama') && (
        <>
          <ServerHead name="Ollama" asked={ollama} auto={chosen === 'auto'} />
          <Field label="Server">
            <AddressBox
              value={config.ollama.baseUrl}
              onSave={(address) => void setProvider({ ollama: { baseUrl: address } })}
            />
          </Field>
          <Field label="Model">{modelPicker('ollama', ollama?.models, config.ollama.model)}</Field>
          {runsAt && <div className="text-[10px] text-ink-500">{runsElsewhereLine(runsAt)}</div>}
          {chosen === 'ollama' && <WhyNot asked={ollama} />}
        </>
      )}

      {chosen !== 'ollama' && (
        <>
          <ServerHead name={SERVER_HEADING[side]} asked={openai} auto={chosen === 'auto'} />
          <Field label="Server">
            <AddressBox
              value={config.openai.baseUrl}
              placeholder={side === 'lmstudio' ? 'http://127.0.0.1:1234/v1' : 'https://api.example.com/v1'}
              onSave={(address) => void setProvider({ openai: { baseUrl: address } })}
            />
          </Field>
          <Field label="Model">{modelPicker('openai', openai?.models, config.openai.model)}</Field>
          <KeyField key={presses} side={side} openai={config.openai} setProvider={setProvider} />
          {/* The one fact of the page that is not seen from its boxes: what the person gives away by using it. */}
          {side === 'hosted' && <div className="text-[10px] text-ink-500">{HOSTED_GETS}</div>}
          {chosen !== 'auto' && <WhyNot asked={openai} />}
        </>
      )}
      {chosen === 'auto' && kept && (
        <div data-ai-kept="" title={kept.title} className="text-[10px] text-ink-500">
          {kept.line}
        </div>
      )}

      <button onClick={() => void refresh()} className={small}>
        Check again
      </button>
    </section>
  )
}
