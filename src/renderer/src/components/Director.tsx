import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Loader2, Settings2, Sparkles, X } from 'lucide-react'
import { songClip } from '@shared/edit/song'
import { songsWhole } from '@shared/posters/songWhole'
import { DIRECTOR_RULES } from '@shared/director/apply'
import { RECIPES, type RecipeId } from '@shared/director/recipes'
import { BEATS_NOTES, expectedRecipe, fallbackRecipe } from '@shared/director/run'
import { eyesOf } from '@shared/director/eyes'
import { buildSlots, isLeftOut, labelFor, poolOf } from '@shared/director/menu'
import { chooseProvider, type LlmStatus } from '@shared/director/provider'
import { MAX_SEGMENTS, TONES } from '@shared/director/schema'
import { framesToSeconds, type MediaAsset } from '@shared/timeline'
import { plainError } from '@shared/errorText'
import { STOP_DIRECTING, buildRunning, buildWaitsLine, useEditor } from '../store'
import { SourceLine } from './tools/SourceLine'
import { onePress } from './tools/shared'

/**
 * The director's panel: a brief in, an ad out.
 *
 * The Director tile on the Shelf opens it, whole (shelf/tools.ts); it sat at
 * the top of the Automation panel until step 10 split that panel, because ads
 * and product demos are what the product is for (docs/LLM.md). The user
 * places the pictures — the list is the media pool in order, each with a
 * line of what it shows and a switch to leave it out of the ad — types what
 * the product is, and presses Direct. Everything the director makes is an
 * ordinary clip with a reason on it, and Clear takes exactly its own work
 * away again, music trim included.
 *
 * Which model server answers, and its key, are set in Settings > AI models
 * (SettingsPanel.tsx ModelServersSection), with the other outside services in
 * the pages beside it. What stays here is the line saying who would answer
 * now — so Direct is never pressed blind — and a gear that opens them.
 */

const input =
  'min-w-0 flex-1 rounded border border-ink-800 bg-ink-950 px-1.5 py-1 text-[11px] text-ink-200 placeholder:text-ink-600 focus:border-accent-500 focus:outline-none'
const small = 'rounded bg-ink-800 px-2 py-1 text-[10.5px] text-ink-400 hover:bg-ink-700 hover:text-ink-200 disabled:opacity-40'

/**
 * Under the Recipe list when it is on Auto: how the recipe is chosen. Without a
 * model the brief's own words come first (a wedding, a product, fashion), then
 * the tone (recipes/index.ts `recipeForTone`, docs/BETA.md R2 item 4), except
 * an urgent tone, which keeps Energy whatever the words.
 */
export const RECIPE_AUTO_HINT = "Chosen for the brief and the pictures; without a model, by the brief's words, then the tone (an urgent tone is always Energy)."

/**
 * The line under Recipe on Auto (fine-tuning Round 7, item 5): the recipe the
 * standard cut would use, named, from the one function Direct uses
 * (run.ts `fallbackRecipe`). With a model ready, the model chooses and the
 * name is what lands without one. RECIPE_AUTO_HINT is the line's title.
 */
export function autoRecipeLine(recipeName: string, modelReady: boolean): string {
  return modelReady
    ? `Auto: the model chooses. Without a model, ${recipeName}.`
    : `Auto: ${recipeName}, from the brief's words and the tone.`
}

/**
 * Whether the Director tile asks the servers again when the window regains
 * focus (fine-tuning Round 7, item 4): only while the server that would answer
 * is not ready, and at most once every FOCUS_ASK_EVERY_MS, so a ready server,
 * or a hosted one with a key, is not asked on every focus. Pure.
 */
export const FOCUS_ASK_EVERY_MS = 10_000
export function shouldAskOnFocus(ready: boolean, now: number, lastAskedAt: number): boolean {
  return !ready && now - lastAskedAt >= FOCUS_ASK_EVERY_MS
}
/** When the tile last asked on focus (performance.now()), for every mount: a reopened tile does not ask again at once. */
let focusAskedAt = -Infinity

/** The Length box's bounds, in seconds. */
export const LENGTH_MIN = 6
export const LENGTH_MAX = 90
/** The Length box's tooltip: its bounds, so a 5 that becomes 6 on leaving is no surprise (written out for the census; a test ties it to LENGTH_MIN and LENGTH_MAX). */
export const LENGTH_TITLE = 'From 6 to 90 seconds'

/**
 * The Length box's text as the ad's length: empty (or not a number) is none,
 * the recipe's own; anything else is held to LENGTH_MIN…LENGTH_MAX, whole
 * seconds. Applied when the box is LEFT, or on Enter — never on each key:
 * typing "30" passes through "3", and clamping that to 6 made it "60"
 * (docs/BETA.md R2 item 1).
 */
export function adSecondsFrom(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const n = Number(trimmed)
  if (!Number.isFinite(n)) return null
  return Math.round(Math.max(LENGTH_MIN, Math.min(LENGTH_MAX, n)))
}

/**
 * The Length box's handlers, from its own text and the brief's length: each
 * key only changes the text; leaving the box, or Enter, holds the text to its
 * bounds and gives the brief the result; Escape puts back the brief's length
 * and gives the brief nothing, as the app's other boxes do. Plain props, so the box's whole
 * behaviour is testable without a page (tests/renderer/directorLeaveOut.test.ts).
 */
export function lengthBoxHandlers(box: {
  text: string
  setText: (text: string) => void
  seconds: number | null
  setSeconds: (seconds: number | null) => void
}): {
  value: string
  onChange: (e: { target: { value: string } }) => void
  onBlur: () => void
  onKeyDown: (e: { key: string }) => void
} {
  const commit = (): void => {
    const seconds = adSecondsFrom(box.text)
    box.setText(seconds === null ? '' : String(seconds))
    if (seconds !== box.seconds) box.setSeconds(seconds)
  }
  return {
    value: box.text,
    onChange: (e) => box.setText(e.target.value),
    onBlur: commit,
    onKeyDown: (e) => {
      if (e.key === 'Enter') commit()
      else if (e.key === 'Escape') box.setText(box.seconds === null ? '' : String(box.seconds))
    }
  }
}

/** The header's count: how many of the pictures are in the ad (R2 item 3). Never "slot" on screen. */
export function inTheAdLine(cast: number, pool: number): string {
  // More than an ad can hold (fine-tuning Round 7, item 6): the ad takes at most MAX_SEGMENTS of them.
  if (cast > MAX_SEGMENTS) return `up to ${MAX_SEGMENTS} of ${cast} in the ad`
  return cast === pool ? `${cast} in the ad` : `${cast} of ${pool} in the ad`
}

/** Each picture's switch (R2 item 3): its words while the picture is in the ad, and while it is left out. */
export const LEAVE_OUT = 'Leave out'
export const LEAVE_OUT_TITLE = 'Leave this out of the ad. It stays in your project.'
export const PUT_BACK = 'Put back'
export const PUT_BACK_TITLE = 'Put this back in the ad'

/**
 * Under the list when every picture in it is left out: why Direct is greyed
 * out (it needs one in the ad). The store's direct() says the same if it is
 * ever asked (store.ts ALL_LEFT_OUT).
 */
export const ALL_LEFT_OUT_LINE = 'Everything in your list is left out of the ad. Put one back to direct.'

/**
 * One picture's switch: its words, its tooltip, and what pressing it does —
 * leave it out while it is in, put it back while it is out. Plain props, so
 * the button's behaviour is testable without a page; the label flips, so the
 * button carries no pressed state as well (a screen reader would read "Put
 * back, pressed", the opposite of what pressing it does).
 */
export function leaveOutSwitch(
  asset: Pick<MediaAsset, 'id' | 'leaveOut'>,
  setAssetLeftOut: (assetId: string, leftOut: boolean) => void
): { label: string; props: { 'data-leave-out': string; title: string; onClick: () => void } } {
  const out = isLeftOut(asset)
  return {
    label: out ? PUT_BACK : LEAVE_OUT,
    props: { 'data-leave-out': asset.id, title: out ? PUT_BACK_TITLE : LEAVE_OUT_TITLE, onClick: () => setAssetLeftOut(asset.id, !out) }
  }
}

function Field({ label, children }: { label: string; children: ReactNode }): ReactNode {
  return (
    <label className="flex items-center gap-2">
      <span className="w-16 shrink-0 text-[10.5px] text-ink-400">{label}</span>
      {children}
    </label>
  )
}

export function Director(): ReactNode {
  /** The six refinements, closed until someone wants them. */
  const [moreOpen, setMoreOpen] = useState(false)
  const project = useEditor((s) => s.project)
  const brief = useEditor((s) => s.directBrief)
  const setBrief = useEditor((s) => s.setDirectBrief)
  const slotNotes = useEditor((s) => s.slotNotes)
  const setSlotNote = useEditor((s) => s.setSlotNote)
  const setAssetLeftOut = useEditor((s) => s.setAssetLeftOut)
  const directing = useEditor((s) => s.directing)
  // Another maker building: its result would wipe the ad, or the ad would wipe it (Round 7, item 2).
  const otherBuild = useEditor((s) => buildRunning(s, 'director'))
  const stage = useEditor((s) => s.directStage)
  const direct = useEditor((s) => s.direct)
  const stopDirect = useEditor((s) => s.stopDirect)
  const clear = useEditor((s) => s.clearDirectorOutput)
  const last = useEditor((s) => s.lastDirection)
  const status = useEditor((s) => s.directorStatus)
  const config = useEditor((s) => s.directorConfig)
  const refresh = useEditor((s) => s.refreshDirector)
  const openSettingsAt = useEditor((s) => s.openSettingsAt)
  const recipe = useEditor((s) => s.directRecipe)
  const setRecipe = useEditor((s) => s.setDirectRecipe)

  const [showNotes, setShowNotes] = useState(false)
  const [showSlots, setShowSlots] = useState(true)
  /*
   * The Length box's own text while it is typed in: the brief takes it, held
   * to its bounds, only when the box is left or Enter is pressed (R2 item 1).
   * Put back from the brief whenever the brief changes from elsewhere.
   */
  const [lengthText, setLengthText] = useState(brief.seconds === null ? '' : String(brief.seconds))
  useEffect(() => {
    setLengthText(brief.seconds === null ? '' : String(brief.seconds))
  }, [brief.seconds])
  const lengthBox = lengthBoxHandlers({
    text: lengthText,
    setText: setLengthText,
    seconds: brief.seconds,
    setSeconds: (seconds) => setBrief({ seconds })
  })

  useEffect(() => {
    void refresh()
  }, [refresh])

  // Every picture the Director could use, each with its switch; the ad is cut from those not left out.
  const pool = poolOf(project)
  const slots = buildSlots(project, slotNotes)
  // The notes folded under the result: all but the no-beats note (whichever of the three), which is shown on its own line.
  const notes = last ? last.problems.filter((p) => !BEATS_NOTES.includes(p)) : []
  const beatsNote = last ? last.problems.find((p) => BEATS_NOTES.includes(p)) ?? null : null
  // Everything the director made — shots, cards, the black and end card, the look.
  const made = project.clips.filter((c) => c.generatedBy !== undefined && DIRECTOR_RULES.includes(c.generatedBy.rule)).length
  const pinned = recipe === 'auto' ? null : RECIPES.find((r) => r.id === recipe) ?? null
  // Whether the eyes saw people in the pictures, from the looks already remembered: what Direct's fallback reads (run.ts menu2For).
  const peopleSeen = Object.values(eyesOf(project, slots).looks).some((l) => l.people !== 'none')

  const fps = project.settings.fps
  const musicClip = songClip(songsWhole(project))
  const musicSeconds = musicClip
    ? framesToSeconds(musicClip.directorTrim?.duration ?? musicClip.duration, fps)
    : null
  // The recipe's own default — a wedding teaser is sixty seconds — or the music, whichever is shorter (run.ts adSeconds).
  const recipeSeconds = expectedRecipe(brief, pinned).defaultSeconds
  const defaultSeconds = Math.min(recipeSeconds, musicSeconds ?? recipeSeconds)

  /*
   * Which provider would answer, and what it would say if asked now: main's
   * own choice (chooseProvider), so this line never names one server while
   * the other answers. With nothing ready on Auto, the local OpenAI shape's
   * reason (LM Studio), the one chooseProvider would try first. On Auto the
   * one that answers may be the server Settings keeps (`aside`).
   */
  const chosen: LlmStatus | undefined = (() => {
    if (!status) return undefined
    if (config && config.provider !== 'auto') return status.find((p) => p.id === config.provider && !p.aside)
    const pick = chooseProvider('auto', status)
    if ('id' in pick) return status.find((p) => p.id === pick.id && p.aside === pick.aside)
    return status.find((p) => p.id === 'openai' && !p.aside) ?? status[0]
  })()
  const modelName = chosen?.aside
    ? config?.other?.model
    : chosen?.id === 'ollama'
      ? config?.ollama.model
      : chosen?.id === 'openai'
        ? config?.openai.model
        : ''
  const canDirect = !directing && otherBuild === null && brief.product.trim().length > 0 && slots.length > 0
  // The who-answers line, once: its title is the same words, for a line too long to show whole.
  const reasonLine = chosen?.reason ? plainError(chosen.reason) : 'no model available'
  const whoLine = !status
    ? 'looking for a model…'
    : chosen?.ready
      ? `● ${chosen.label}${modelName ? ` · ${modelName}` : ''}`
      : `● ${reasonLine}`

  // Back from LM Studio or Ollama with a model loaded: the line is asked again, while it is not ready (item 4).
  const chosenReady = chosen?.ready === true
  useEffect(() => {
    if (chosenReady) return
    const onFocus = (): void => {
      const now = performance.now()
      if (!shouldAskOnFocus(chosenReady, now, focusAskedAt)) return
      focusAskedAt = now
      void refresh()
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [chosenReady, refresh])

  /*
   * How many refinements are filled in, for the collapsed header.
   *
   * Without it, a brief carefully written and then collapsed looks like an
   * empty brief — and someone would fill it in twice.
   */
  const filledExtras = [
    brief.benefit,
    brief.audience,
    brief.cta,
    brief.language
  ].filter((v) => v.trim().length > 0).length + (brief.seconds === null ? 0 : 1)

  return (
    <section className="space-y-2 border-b border-ink-800 p-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-200">
          <Sparkles size={12} className="text-accent-400" />
          Director
        </span>
        <span className="text-[10px] text-ink-600">{inTheAdLine(slots.length, pool.length)}</span>
      </div>

      <p className="text-[10.5px] leading-snug text-ink-600">
        An ad from your pictures, your music and a line about the product. The model picks the
        recipe, the hero shot and the words; the app cuts it to the beat. You place the pictures.
      </p>

      <Field label="Product">
        <input
          className={input}
          value={brief.product}
          placeholder="what is it? (required)"
          onChange={(e) => setBrief({ product: e.target.value })}
        />
      </Field>
      {/*
        The recipe: how the ad is paced, held, graded and ended (docs/PLAN.md §5).
        Auto lets the model choose among them all; without a model, the tone decides.
      */}
      <Field label="Recipe">
        <select
          className={input}
          value={recipe}
          onChange={(e) => setRecipe(e.target.value as RecipeId | 'auto')}
        >
          <option value="auto">Auto — the model chooses</option>
          {RECIPES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      {pinned ? (
        <p className="pl-[4.5rem] text-[10px] leading-snug text-ink-600">{pinned.intent}</p>
      ) : (
        <p data-recipe-auto="" className="pl-[4.5rem] text-[10px] leading-snug text-ink-600" title={RECIPE_AUTO_HINT}>
          {autoRecipeLine(fallbackRecipe(brief, peopleSeen, null).name, chosen?.ready === true)}
        </p>
      )}
      {/*
        Everything except Product, folded away.
        
        Product is the only required field and Direct is the only button that
        matters; the other six are refinements, and six empty boxes above the
        button read as six things you have to fill in before anything will
        happen. Closed by default, and it says how many are in there so it does
        not look like the panel is missing something.
      */}
      <button
        onClick={() => setMoreOpen((v) => !v)}
        className="mb-1 flex w-full items-center justify-between rounded px-1 py-1 text-[10px] uppercase tracking-wide text-ink-500 transition-colors hover:bg-ink-850 hover:text-ink-300"
      >
        <span>More {filledExtras > 0 && `· ${filledExtras} set`}</span>
        <ChevronDown
          size={12}
          className={`transition-transform ${moreOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {moreOpen && (
        <>
      <Field label="Benefit">
        <input
          className={input}
          value={brief.benefit}
          placeholder="what it does for them"
          onChange={(e) => setBrief({ benefit: e.target.value })}
        />
      </Field>
      <Field label="Audience">
        <input
          className={input}
          value={brief.audience}
          placeholder="who it is for"
          onChange={(e) => setBrief({ audience: e.target.value })}
        />
      </Field>
      <Field label="Tone">
        <select
          className={input}
          value={brief.tone}
          onChange={(e) => setBrief({ tone: e.target.value as (typeof TONES)[number] })}
        >
          {TONES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Call to action">
        <input
          className={input}
          value={brief.cta}
          placeholder="Leave empty for none"
          onChange={(e) => setBrief({ cta: e.target.value })}
        />
      </Field>
      <Field label="Length">
        <input
          className={input}
          type="number"
          min={LENGTH_MIN}
          max={LENGTH_MAX}
          step={1}
          title={LENGTH_TITLE}
          placeholder={`${defaultSeconds.toFixed(0)} s${musicSeconds !== null && musicSeconds < recipeSeconds ? ' (from the music)' : ''}`}
          {...lengthBox}
        />
      </Field>
      <Field label="Language">
        <input
          className={input}
          value={brief.language}
          placeholder="English"
          onChange={(e) => setBrief({ language: e.target.value })}
        />
      </Field>
        </>
      )}

      {/*
        Upload a file, and what the ad is cut from: the pictures listed under it
        (tools/SourceLine.tsx, step 12). Over the list rather than the brief,
        because the list is the Director's source picker. Each item has its
        switch: left out, it stays in the project and the list, and the ad is
        cut from the rest (docs/BETA.md R2 item 3).
      */}
      <SourceLine tool="director" />

      {/* The pictures: the media pool in order, with a line about each and its switch. */}
      <button
        onClick={() => setShowSlots((v) => !v)}
        className="flex w-full items-center gap-1 text-[10.5px] uppercase tracking-wide text-ink-600 hover:text-ink-400"
      >
        {showSlots ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        Your pictures, in order
      </button>
      {showSlots &&
        (pool.length === 0 ? (
          <div className="text-[10.5px] text-ink-600">Upload pictures or clips — they appear here in pool order.</div>
        ) : (
          <div className="space-y-1">
            {pool.map((asset) => {
              const out = isLeftOut(asset)
              const label = labelFor(asset.name)
              const toggle = leaveOutSwitch(asset, setAssetLeftOut)
              return (
                <div key={asset.id} data-director-item={asset.id} className="flex items-center gap-2">
                  <span
                    className={`w-16 shrink-0 truncate text-[10px] ${out ? 'text-ink-700 line-through' : 'text-ink-500'}`}
                    title={label}
                  >
                    {asset.kind === 'video' ? `▶ ${(Math.round((asset.durationFrames / fps) * 10) / 10).toFixed(1)}s` : '▦'} {label}
                  </span>
                  <input
                    className={input}
                    value={slotNotes[asset.id] ?? ''}
                    placeholder="what is in it?"
                    disabled={out}
                    onChange={(e) => setSlotNote(asset.id, e.target.value)}
                  />
                  <button {...toggle.props} className={`${small} shrink-0 whitespace-nowrap`}>
                    {toggle.label}
                  </button>
                </div>
              )
            })}
            {slots.length === 0 && <div className="text-[10.5px] text-ink-500">{ALL_LEFT_OUT_LINE}</div>}
          </div>
        ))}

      {/* Who answers. */}
      <div className="flex items-center justify-between gap-2 rounded bg-ink-950/60 px-2 py-1.5">
        <span data-who-answers="" className="min-w-0 truncate text-[10.5px] text-ink-400" title={whoLine}>
          {!status ? (
            'looking for a model…'
          ) : chosen?.ready ? (
            <>
              <span className="text-emerald-800">●</span> {chosen.label}
              {modelName ? ` · ${modelName}` : ''}
            </>
          ) : (
            <>
              <span className="text-accent-400">●</span> {reasonLine}
            </>
          )}
        </span>
        <button
          data-settings-gear
          onClick={(e) => {
            // The window opens under the pointer: the second click of a double-click would press what is on its page.
            if (e.detail === 1) onePress()
            openSettingsAt('ai')
          }}
          className={small}
          title="AI models — open Settings"
        >
          <Settings2 size={11} />
        </button>
      </div>

      <div className="flex gap-1">
        <button
          onClick={() => void direct()}
          disabled={!canDirect}
          className="flex flex-1 items-center justify-center gap-1.5 rounded bg-accent-500 px-2 py-1.5 text-[11px] font-medium text-ink-950 hover:bg-accent-400 disabled:opacity-40"
        >
          {directing ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
          {directing ? stage ?? 'Working' : made > 0 ? 'Direct again' : 'Direct'}
        </button>
        {directing && (
          // Its Stop (fine-tuning Round 7, item 11), Round 6's look: only the waiting stops; nothing is half placed.
          <button
            type="button"
            data-direct-stop=""
            onClick={() => stopDirect()}
            title={STOP_DIRECTING}
            aria-label={STOP_DIRECTING}
            className="shrink-0 rounded bg-ink-850 p-1 text-ink-400 hover:bg-ink-800 hover:text-ink-100"
          >
            <X size={10} />
          </button>
        )}
        {!directing && made > 0 && (
          <button onClick={clear} className={small}>
            Clear
          </button>
        )}
      </div>
      {otherBuild !== null && (
        <p data-build-waits="" className="text-[10.5px] leading-snug text-ink-600">
          {buildWaitsLine(otherBuild)}
        </p>
      )}

      {/* Only while the ad is in the project: an Undo of the run, New or Open takes the result with it. */}
      {last && made > 0 && (
        <div className="space-y-1 rounded bg-ink-950/60 px-2 py-1.5">
          <div className="text-[10.5px] text-ink-300">
            {last.recipe ? `${last.recipe.name} · ` : ''}
            {last.baseline ? 'standard cut' : `directed by ${last.model}`}
          </div>
          {last.hero && <div className="text-[10px] text-ink-500">Built around {last.hero}</div>}
          {/* Not folded among the notes: an ad not cut on its song's beats is the first thing to know about it (R1). */}
          {beatsNote && (
            <div data-no-beats-note className="text-[10px] leading-snug text-ink-400">
              {beatsNote}
            </div>
          )}
          {last.reasoning && <div className="text-[10.5px] italic leading-snug text-ink-500">{last.reasoning}</div>}
          {notes.length > 0 && (
            <>
              <button
                onClick={() => setShowNotes((v) => !v)}
                className="flex items-center gap-1 text-[10px] text-ink-500 hover:text-ink-300"
              >
                {showNotes ? <ChevronDown size={10} /> : <ChevronRight size={10} />}
                {notes.length} note{notes.length === 1 ? '' : 's'}
              </button>
              {showNotes && (
                <ul className="space-y-0.5">
                  {notes.map((p, i) => (
                    <li key={i} className="text-[10px] leading-snug text-ink-500">
                      {p}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}

      {made > 0 && !directing && (
        <div className="text-[10.5px] text-emerald-800">
          {made} clips placed. They are ordinary clips — move, trim or delete any of them.
        </div>
      )}
    </section>
  )
}
