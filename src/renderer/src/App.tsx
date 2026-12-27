import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { caughtError } from '@shared/errorText'
import { Group, Panel, Separator } from 'react-resizable-panels'
import { tinykeys } from 'tinykeys'
import { Minimize2, Settings } from 'lucide-react'
import { escapeLeavesFullScreen } from '@shared/fullScreen'
import { windowButtonsRoom } from '@shared/windowButtons'
import { APP_NAME } from '@shared/appName'
import { projectDuration } from '@shared/timeline'
import { AUTOSAVE_INTERVAL_MS } from '@shared/project/recovery'
import { reframeHelperFrom } from '@shared/reframe/job'
import type { SidecarStatus } from '@shared/sidecar/status'
import { inOneStep, saveTheOpen, useEditor } from './store'
import { focusArrival, heldNudge, runShortcut, selectGivesBackFocus, shortcutIgnored } from './shortcutKeys'
import { useCatalog } from './catalog'
import { activeCaptionStyle } from './captionPreview'
import { stopVoiceOver } from './recorder'
import { DOCK_FLOOR, SHELF_FLOOR, dockSubject, holderFloor } from './dock'
import { leftColumn } from './leftColumn'
import { Shelf } from './components/shelf/Shelf'
import { Preview } from './components/Preview'
import { Timeline } from './components/Timeline'
import { Transport } from './components/Transport'
import { TrimmerDock } from './components/TrimmerDock'
import { Toolbox } from './components/Toolbox'
import { CanvasBar } from './components/CanvasBar'
import { Shortcuts } from './components/Shortcuts'
import { ReportProblem } from './components/ReportProblem'
import { UpdateBar } from './components/UpdateBar'
import { NewProject } from './components/NewProject'
import { CurveTray, useTrayPanel } from './components/CurveTray'
import { Foldout, useFoldoutPanel } from './components/Foldout'
import { dotClass, useHelperRow } from './components/SettingsPanel'
import { SettingsWindow } from './components/SettingsWindow'
import { SetupScreen } from './components/SetupScreen'
import { OutputStrip } from './components/OutputStrip'
import { ExportStrip } from './components/ExportStrip'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Notices } from './components/Notices'
import { NotepadButton } from './components/Notepad'
import { followPhone } from './phone'
import { ReminderCard } from './components/ReminderCard'
import { onePress } from './components/tools/shared'
import { menuTextFocus } from './components/ui/cardKeys'
import { discardedAutosave, makeProjectRoutes } from './projectRoutes'

/** The house divider between two side-by-side panels: shared with FoldoutDivider, so the two never drift apart. */
const DIVIDER_ACROSS = 'w-px bg-ink-800 transition-colors hover:bg-accent-500 active:bg-accent-500'

function Divider({ vertical = false }: { vertical?: boolean }): ReactNode {
  return (
    <Separator
      className={vertical ? 'h-px bg-ink-800 transition-colors hover:bg-accent-500 active:bg-accent-500' : DIVIDER_ACROSS}
    />
  )
}

/**
 * The divider between the fold-out panel and the picture (components/Foldout.tsx).
 *
 * The house Divider while the panel is open. Shut, it is disabled — the
 * library then gives it no place to grab, no keyboard stop and no cursor — and
 * drawn at no width, so nothing of the panel is on screen at all. Its own
 * component, reading the store itself, so an open or a close re-renders this
 * line and not App. No double-click: the panel's default size is shut, so a
 * double-click "back to the default" would close it under the pointer.
 */
function FoldoutDivider(): ReactNode {
  const open = useEditor((s) => s.foldout.open)
  return (
    <Separator
      disabled={!open}
      disableDoubleClick
      className={open ? DIVIDER_ACROSS : 'w-0'}
    />
  )
}

/**
 * The AI helper's status into the store, whole: the header's dot and the
 * Settings row both read it through `helperRow` (src/shared/sidecar/row.ts,
 * where every state is tested), and each control greys by its own method
 * through `helperCan`. Follow the subject's grey is `reframeHelperFrom`.
 */
function applyHelperStatus(status: SidecarStatus): void {
  const state = useEditor.getState()
  state.setHelperStatus(status)
  // Follow the subject's grey: decided from the capabilities, not the prose (shared/reframe/job.ts).
  state.setReframeHelper(reframeHelperFrom(status))
}

function Header(): ReactNode {
  const project = useEditor((s) => s.project)
  const dirty = useEditor((s) => s.dirty)
  const projectPath = useEditor((s) => s.projectPath)
  const settingsOpen = useEditor((s) => s.settingsOpen)
  const setSettingsOpen = useEditor((s) => s.setSettingsOpen)
  // The row's own reading, so the gear's dot and the Settings row cannot disagree.
  const helper = useHelperRow()

  return (
    <div className="drag-region flex h-9 shrink-0 items-center justify-center border-b border-ink-800">
      {/* Never wider than the room between the window's buttons and the Notepad's: a long path is cut, not drawn under them. */}
      <span className="max-w-[calc(100%-400px)] truncate text-[11.5px] text-ink-400">
        <span className="font-medium text-ink-200">{project.name || 'Untitled'}</span>
        {dirty && <span className="ml-1 text-accent-500">•</span>}
        {projectPath && <span className="ml-2 text-ink-600">{projectPath}</span>}
      </span>
      <div className="absolute right-2 flex items-center gap-1">
        {/* The build's time, for development only (Round 8, item 12): an installed app's header has no clock. */}
        {import.meta.env.DEV && (
          <span
            className="no-drag mr-1 font-mono text-[9px] text-ink-600"
            title={`Build ${BUILD_STAMP} — if this timestamp is old, the running app is stale`}
          >
            {BUILD_STAMP.slice(11, 19)}
          </span>
        )}
        <NotepadButton />
        {/*
          Settings, on its six cards (SettingsWindow.tsx). The dot is the AI
          helper's, as the "AI" dot that stood here was. The header is a drag
          region, so without no-drag the gear would move the window instead of
          being pressed. The first click of a burst alone: the second landed on
          the dimmed part under the pointer and closed what the first had opened.
        */}
        <button
          data-settings-gear
          onClick={(e) => {
            if (e.detail === 1) onePress()
            setSettingsOpen(!settingsOpen)
          }}
          title="Settings"
          aria-pressed={settingsOpen}
          className={`no-drag flex items-center gap-1 rounded px-1.5 py-1 transition-colors ${
            settingsOpen ? 'bg-ink-800 text-ink-100' : 'text-ink-500 hover:bg-ink-800 hover:text-ink-200'
          }`}
        >
          <Settings size={13} />
          <span className={`size-1.5 rounded-full ${dotClass(helper.dot)}`} />
        </button>
      </div>
    </div>
  )
}

/**
 * The top of the left column: the Shelf (its tiles, or the tool one of them
 * opened — WINDOW.md §3.2), and under it the Trimmer dock while there is
 * something to trim (§3.18) — two panels of one vertical Group, so the split
 * between them can be dragged.
 *
 * A component of its own so that selecting a first clip, or letting go of the
 * last, re-renders this and not the whole window: App renders the Preview, and
 * the Curve tray keeps App out of its toggles for the same reason. The dock's
 * panel is in the Group only while `dockSubject` says there is something to
 * show (a selected clip that exists, or a Library sound being auditioned).
 * Both panels carry an id because the library remembers a layout per SET of
 * panel ids: the split dragged with the dock open comes back when it reopens,
 * and with it shut the Shelf has the whole height, never a split left over.
 *
 * Clipped, with a min-height that keeps the Shelf — and the dock, when it is
 * there — their floors against an open OUTPUT or EXPORT strip, as long as the
 * strips' two headers still fit (dock.ts; tests/windowStrips.test.ts).
 */
function LeftSplit(): ReactNode {
  const subject = useEditor((s) => dockSubject(s.project, s.selectedClipId, s.audition))
  return (
    <div className="flex-1 overflow-hidden" style={{ minHeight: holderFloor(subject !== null) }}>
      <Group orientation="vertical">
        <Panel id="left-shelf" defaultSize="45%" minSize={SHELF_FLOOR}>
          <Shelf />
        </Panel>
        {subject && (
          <>
            <Divider vertical />
            <Panel id="left-dock" defaultSize="55%" minSize={DOCK_FLOOR}>
              <TrimmerDock />
            </Panel>
          </>
        )}
      </Group>
    </div>
  )
}

declare const __BUILD_STAMP__: string
/** Falls back when running outside the Vite build (tests, type-checking). */
const BUILD_STAMP = typeof __BUILD_STAMP__ === 'string' ? __BUILD_STAMP__ : 'dev'

/** Which system the window is on, for the room its own buttons need (shared/windowButtons.ts). */
const PLATFORM = typeof navigator === 'undefined' ? '' : navigator.platform

/**
 * The menu's commands that still run under the window's crash card (App's `crashed`): none of them edits the
 * project, and none opens a card (a card sits inside the crashed layout: it showed nothing, then came up after
 * Try again).
 */
const WHILE_CRASHED = new Set(['save', 'saveAs', 'stopRecording'])
/** The keys that still answer under it: Save and Save As. */
const KEYS_WHILE_CRASHED = new Set(['$mod+s', '$mod+Shift+s'])

export default function App(): ReactNode {
  const setJobs = useEditor((s) => s.setJobs)
  const notify = useEditor((s) => s.notify)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** Help > Report a Problem…'s card (components/ReportProblem.tsx). */
  const [reportOpen, setReportOpen] = useState(false)
  /** Settings, the setup card, the shortcuts list or the Report card is over the editor: the Edit menu's keys are not the timeline's. */
  const cardOpen = useEditor((s) => s.settingsOpen || s.setupOpen) || shortcutsOpen || reportOpen
  /** The window is full screen — so the way out has to be on screen too. */
  const [fullScreen, setFullScreen] = useState(false)
  /** The Curve tray's Panel, opened and closed by the store's `trayOpen` (CurveTray.tsx). */
  const tray = useTrayPanel()
  /** The fold-out panel's, opened and closed by the store's `foldout` (Foldout.tsx). */
  const foldout = useFoldoutPanel()

  /*
   * Out of full screen, by Escape or by the button below.
   *
   * Escape is decided after the event has finished travelling: a menu, a
   * picker, the shortcuts sheet or a text edit that used the key either stops
   * it or marks it handled, and only an Escape nobody wanted leaves full
   * screen. See src/shared/fullScreen.ts.
   */
  useEffect(() => window.forge.onFullScreen(setFullScreen), [])
  useEffect(() => {
    if (!fullScreen) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      setTimeout(() => {
        if (escapeLeavesFullScreen(e, true)) window.forge.exitFullScreen()
      }, 0)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullScreen])
  /**
   * The New Project screen.
   *
   * Opened by File > New, which is the moment the aspect decision is free.
   * Asking later, over work, would be asking someone to throw it away. (It
   * does not open at first launch: the first-run setup card does.)
   */
  const [newOpen, setNewOpen] = useState(false)
  /** An autosave holding work the saved file does not, offered once at launch (in the store: `recoveryOffer`). */
  const recovery = useEditor((s) => s.recoveryOffer)
  const setRecovery = useEditor((s) => s.setRecoveryOffer)

  useEffect(() => window.forge.onJobsChanged(setJobs), [setJobs])

  useEffect(
    () =>
      window.forge.onTranscribeProgress(({ assetId, progress, message }) =>
        useEditor.getState().setTranscribeProgress(assetId, progress, message)
      ),
    []
  )

  // "Transcribe with Whisper" for a link: its two stages' progress (shared/ingest/listen.ts).
  useEffect(() => window.forge.onListenProgress((update) => useEditor.getState().setListenProgress(update)), [])

  useEffect(
    () =>
      window.forge.onParallaxProgress(({ assetId, progress, message }) =>
        useEditor.getState().setBakeProgress(assetId, progress, message)
      ),
    []
  )

  useEffect(() => window.forge.onSidecarStatus(applyHelperStatus), [])

  // The helper may already be up before the window finished loading, in which
  // case its status broadcast was missed. Main answers from its last
  // broadcast and never starts anything for the ask.
  useEffect(() => {
    void window.forge
      .sidecarStatus()
      .then(applyHelperStatus)
      .catch(() => undefined)
  }, [])

  // The phone's state, for the Settings window's cards and its Telegram page.
  useEffect(() => followPhone(), [])

  useEffect(() => {
    void window.forge.listJobs().then(setJobs).catch(() => undefined)
  }, [setJobs])

  // The first-run setup card: opened once, when this window's settings have not seen it (shared/setup.ts).
  useEffect(() => {
    void useEditor.getState().checkSetup()
  }, [])

  // Saved export settings, read once at startup.
  useEffect(() => {
    void useEditor.getState().loadPresets()
    // The creator's saved looks (docs/CLIPS.md §10): settings too, beside the presets.
    void useEditor.getState().loadSavedLooks()
  }, [])

  /*
   * The libraries the whole window draws from, loaded by the shell.
   *
   * These lived in the Inspector, and ran at startup only because the
   * Inspector was always on screen. The window does not depend on that any
   * more (docs/WINDOW.md §3.20): the Preview's wipes and the Timeline's labels
   * read the transition table, `ensureFont` needs the catalog to find a face,
   * and the live captions need their font whether or not a panel is open.
   */
  const catalogLoaded = useCatalog((s) => s.catalog !== null)
  /**
   * The caption face, resolved exactly as the Preview draws it — the style's
   * preset with the project's overrides on top. Selected as a string so the
   * shell re-renders when the family changes, not on every edit. With caption
   * looks in turn (captions/looks.ts) this is look 1's; the other looks'
   * faces are the Preview's caption font effect's (`captionFaces`).
   */
  const captionFont = useEditor((s) => activeCaptionStyle(s.project).fontFamily)
  /** Moves when a new catalogue forgets the failed faces (catalog.ts `load`): the caption face is asked for again. */
  const fontsEpoch = useCatalog((s) => s.fontsEpoch)

  useEffect(() => {
    void useCatalog.getState().loadTransitions()
  }, [])

  useEffect(() => {
    if (!catalogLoaded) void useCatalog.getState().load()
  }, [catalogLoaded])

  useEffect(() => {
    void useCatalog.getState().loadLooks()
  }, [])

  // Once the catalog has landed: before it, there is nothing to find the face in.
  // And again after a new catalogue (the asset library installed), which forgot the face's failure.
  useEffect(() => {
    if (catalogLoaded) void useCatalog.getState().ensureFont(captionFont)
  }, [captionFont, catalogLoaded, fontsEpoch])

  /*
   * Save, from wherever the request came from.
   *
   * One function so the hotkey, the menu, the header button and the close
   * guard cannot drift — and so the close guard gets a truthful answer about
   * whether the write happened. A cancelled Save dialog returns null, which is
   * "not saved", which is a reason to stay open rather than to close and hope.
   * So is work that landed during the write and is not in the file.
   */
  const saveNow = useCallback(
    async (forceDialog = false): Promise<boolean> => {
      try {
        return (await saveTheOpen(forceDialog)) === 'saved'
      } catch (err) {
        notify(caughtError(err))
        return false
      }
    },
    [notify]
  )

  /*
   * Every way the project in the window is replaced (File > Open, Open
   * Recent, Cmd/Ctrl+O, New Project's Start, Recover) goes through one flow
   * that asks the close question first when there are changes
   * (projectRoutes.ts, where its rules are and are tested).
   */
  const routes = useMemo(
    () =>
      makeProjectRoutes({
        current: () => {
          const s = useEditor.getState()
          return { dirty: s.dirty, recording: s.recording !== null, projectId: s.project.id ?? null }
        },
        stopRecording: () => stopVoiceOver(),
        askSave: () => window.forge.askSave(),
        save: () => saveNow(),
        clearAutosave: (projectId) => window.forge.clearAutosave(projectId),
        openProject: (path) => window.forge.openProject(path),
        recoverProject: (file) => window.forge.recoverProject(file),
        load: (opened, opts) => useEditor.getState().loadProject(opened.project, opened.path, opened.decisions, opts),
        newProject: (choice) => useEditor.getState().newProject(choice),
        rememberRecent: (path) => window.forge.rememberRecent(path),
        notify: (text) => useEditor.getState().notify(text)
      }),
    [saveNow]
  )

  /** File > Open, Open Recent and Cmd/Ctrl+O: routes.openFromFile, which returns the project it loaded. */
  const openNow = useCallback(
    async (path?: string): Promise<void> => {
      try {
        await routes.openFromFile(path)
      } catch (err) {
        notify(caughtError(err))
      }
    },
    [notify, routes]
  )

  /**
   * The window-level crash card is up (the inner ErrorBoundary below): the
   * editing keys do nothing to a project nobody can see. Save, Save As and
   * Open still work, from the keys and the menu.
   */
  const crashed = useRef(false)

  /*
   * Autosave, every minute, only while there is something to save.
   *
   * Written beside the project rather than over it: an autosave is a copy to
   * recover FROM, and overwriting the file the user has not chosen to save
   * would be the crash doing the saving. The clock is an interval rather than
   * a debounce on every edit — on a busy timeline a debounce never fires.
   */
  useEffect(() => {
    const timer = window.setInterval(() => {
      // What is typed in Narration this moment is work too.
      useEditor.getState().settlePosters()
      const { project, projectPath, decisions, dirty } = useEditor.getState()
      if (!dirty) return
      void window.forge.autosaveProject(project, projectPath, decisions).catch(() => undefined)
    }, AUTOSAVE_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [])

  /*
   * What the menu needs to know, whenever it changes.
   *
   * Subscribed to the store rather than read on a timer: the items have to be
   * right the instant the menu is opened, and a menu that enables Undo a
   * second after you could have used it is worse than one that never does.
   */
  useEffect(() => {
    const report = (): void => {
      const s = useEditor.getState()
      window.forge.reportMenuState({
        canUndo: s.past.length > 0,
        canRedo: s.future.length > 0,
        hasSelection: s.selectedClipIds.length > 0,
        dirty: s.dirty,
        // Closing or quitting mid-take asks first (main/leaving.ts).
        recording: s.recording !== null,
        // In a text box or under a card, Cut, Copy, Paste, Delete and Select All are the text's (main/menu.ts editSubmenu).
        textFocus: menuTextFocus(document.activeElement, cardOpen),
        // The close question's Don't Save deletes this project's autosave copy (main/leaving.ts).
        projectId: s.project.id ?? null
      })
    }
    report()
    // The keyboard moving into or out of a text box changes no store state, so it is listened for.
    document.addEventListener('focusin', report)
    document.addEventListener('focusout', report)
    const off = useEditor.subscribe(report)
    return () => {
      off()
      document.removeEventListener('focusin', report)
      document.removeEventListener('focusout', report)
    }
    // A card closing runs this again once it is off the page, so the keys are the timeline's at once: no focus event says so.
  }, [cardOpen])

  /** The menu is a remote control; the store is where the editor lives. */
  useEffect(() => {
    const offCommand = window.forge.onMenuCommand((command) => {
      const s = useEditor.getState()
      if (crashed.current && !WHILE_CRASHED.has(command)) return
      switch (command) {
        case 'new': setNewOpen(true); break
        case 'open': void openNow(); break
        // The close guard is waiting on this answer, so it is always sent.
        case 'save': void saveNow().then((ok) => window.forge.reportSaved(ok)); break
        case 'saveAs': void saveNow(true); break
        case 'export': s.requestExport(); break
        case 'undo': s.undo(); break
        case 'redo': s.redo(); break
        case 'cut': s.cutSelection(); break
        case 'copy': s.copySelection(); break
        case 'paste': void s.pasteClipboard(); break
        case 'duplicate': void s.duplicateSelection(); break
        case 'delete': s.deleteSelection(); break
        case 'selectAll': s.selectAll(); break
        case 'zoomIn': s.setZoom(s.zoom * 1.4); break
        case 'zoomOut': s.setZoom(s.zoom / 1.4); break
        case 'zoomFit': window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Z', shiftKey: true })); break
        case 'shortcuts': setShortcutsOpen(true); break
        case 'report': setReportOpen(true); break
        // Help > Set Up…: the first-run setup card again (SetupScreen.tsx); it closes Settings.
        case 'setup': s.setSetupOpen(true); break
        // The close guard waits for `recording` to clear in the state report.
        case 'stopRecording': void stopVoiceOver(); break
        default: break
      }
    })
    const offOpen = window.forge.onMenuOpen((path) => void openNow(path))
    return () => {
      offCommand()
      offOpen()
    }
  }, [openNow, saveNow])

  /*
   * Anything to recover, asked once at launch.
   *
   * Only autosaves NEWER than their saved file reach here — see
   * project/recovery.ts — so this prompt appears when something was actually
   * lost and stays quiet otherwise. A prompt that appears every launch is one
   * nobody reads.
   */
  useEffect(() => {
    void window.forge
      .recoveries()
      .then((found) => setRecovery(found[0] ?? null))
      .catch(() => undefined)
  }, [setRecovery])

  // A newer version, found by main's launch check (src/main/update.ts): the update bar (UpdateBar.tsx).
  useEffect(() => window.forge.onUpdateAvailable((found) => useEditor.getState().offerUpdate(found)), [])

  // Keyboard is how an NLE is actually driven.
  useEffect(() => {
    const state = useEditor.getState
    const nudge = heldNudge(inOneStep, (frames) => state().nudgeSelection(frames))
    const keys: Record<string, (e: KeyboardEvent) => void> = {
      Space: (e) => {
        e.preventDefault()
        state().togglePlay()
      },
      KeyS: () => state().splitAtPlayhead(),
      ArrowLeft: () => state().setPlayhead(state().playhead - 1),
      ArrowRight: () => state().setPlayhead(state().playhead + 1),
      '$mod+ArrowLeft': () => state().setPlayhead(state().playhead - state().project.settings.fps),
      '$mod+ArrowRight': () => state().setPlayhead(state().playhead + state().project.settings.fps),
      Home: () => state().setPlayhead(0),
      End: () => state().setPlayhead(projectDuration(state().project)),
      '$mod+z': (e) => {
        e.preventDefault()
        state().undo()
      },
      '$mod+Shift+z': (e) => {
        e.preventDefault()
        state().redo()
      },
      /*
       * Delete leaves the gap; SHIFT-Delete closes it.
       *
       * Premiere's split, and the right way round for this app: everything the
       * automations place sits on a beat, so rippling by default would drag the
       * rest of a reel off the music. Rippling is the deliberate gesture.
       */
      Delete: (e) => {
        e.preventDefault()
        state().deleteSelection()
      },
      Backspace: () => state().deleteSelection(),
      'Shift+Delete': () => state().rippleDeleteSelection(),
      'Shift+Backspace': () => state().rippleDeleteSelection(),

      // I and O: Premiere's, Resolve's, and every NLE's since.
      i: () => state().setRangeIn(state().playhead),
      o: () => state().setRangeOut(state().playhead),
      // By the key's place, not its letter: on a Mac Option+X types a character, so its `key` is never 'x'.
      'Alt+KeyX': () => state().clearRange(),

      '$mod+a': (e) => {
        e.preventDefault()
        state().selectAll()
      },
      /*
       * Copy, cut, paste and the forward Delete are the menu's keys too
       * (main/menu.ts editSubmenu): cancelled here, as z, a and d are, so one
       * press is one action whether or not the menu would also have taken it.
       * In a text box the page ignores them, and the text's own copy, cut and paste run.
       */
      '$mod+c': (e) => {
        e.preventDefault()
        state().copySelection()
      },
      '$mod+x': (e) => {
        e.preventDefault()
        state().cutSelection()
      },
      '$mod+v': (e) => {
        e.preventDefault()
        void state().pasteClipboard()
      },
      '$mod+d': (e) => {
        e.preventDefault()
        void state().duplicateSelection()
      },

      /*
       * Nudge on ALT-arrow, not on the bare arrows.
       *
       * FIX.md asked for the bare arrows, and they were already taken: they
       * step the PLAYHEAD one frame, which is the more fundamental gesture and
       * has been there since the beginning. Alt-arrow is what Premiere nudges
       * with, so this is the convention rather than a compromise. One frame,
       * ten with shift, the whole selection, one undo entry: a HELD nudge
       * repeats, and the whole hold is that one entry (shortcutKeys.ts heldNudge).
       */
      'Alt+ArrowLeft': (e) => nudge(e, -1),
      'Alt+ArrowRight': (e) => nudge(e, 1),
      'Alt+Shift+ArrowLeft': (e) => nudge(e, -10),
      'Alt+Shift+ArrowRight': (e) => nudge(e, 10),
      // Save and Open go through the same functions the menu uses, so the
      // hotkey and the menu item cannot drift apart.
      '$mod+s': (e) => {
        e.preventDefault()
        void saveNow()
      },
      '$mod+Shift+s': (e) => {
        e.preventDefault()
        void saveNow(true)
      },
      '$mod+o': (e) => {
        e.preventDefault()
        void openNow()
      },
      '$mod+/': (e) => {
        e.preventDefault()
        setShortcutsOpen(true)
      }
    }
    // Under the crash card only Save and Save As answer (`crashed`).
    const live = (key: string, run: (e: KeyboardEvent) => void) => (e: KeyboardEvent): void => {
      if (!crashed.current || KEYS_WHILE_CRASHED.has(key)) runShortcut(e, run)
    }
    /*
     * Which keys are the editor's and which the focused thing's
     * (shortcutKeys.ts): text boxes, selects and a control reached with Tab
     * keep theirs; a control the pointer clicked does not; only the arrows repeat.
     */
    const arrival = focusArrival()
    const onPointer = (e: Event): void => arrival.pointerDown(e.target, document.activeElement)
    const onKey = (): void => arrival.keyDown()
    const onFocus = (e: FocusEvent): void => arrival.focusIn(e.target)
    // A select the pointer opened gives the keys back once it is picked from.
    const onChange = (e: Event): void => {
      if (selectGivesBackFocus(e.target, arrival.byPointer)) (e.target as HTMLElement).blur()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('focusin', onFocus, true)
    window.addEventListener('change', onChange, true)
    const off = tinykeys(window, Object.fromEntries(Object.entries(keys).map(([key, run]) => [key, live(key, run)])), {
      ignore: (e) => shortcutIgnored(e, arrival.byPointer)
    })
    return () => {
      off()
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('focusin', onFocus, true)
      window.removeEventListener('change', onChange, true)
    }
  }, [notify, saveNow, openNow])

  return (
    <div className="relative flex h-full flex-col overflow-hidden text-ink-200">
      {/*
        The window's own crash boundary, inside App: a throw while drawing the layout shows the crash card here
        and App stays mounted, so the autosave, the menu (Save, and the close question's Save) and the keys keep
        working, and the card has a Save of its own. The Notices stay outside, so a failed save still shows over
        the card. main.tsx's boundary around App is the last resort, for a throw in App itself.
      */}
      <ErrorBoundary
        onSave={() => void saveNow()}
        onCrashChange={(down) => {
          crashed.current = down
        }}
      >
        {/*
          Work the app saved for you while you were not looking.
        
          Shown only when an autosave is genuinely newer than its file — which
          means something was lost — and dismissed for good either way, so a
          prompt that appeared once does not appear again at the next launch.
        */}
        {recovery && (
          <div
            data-recovery-bar
            // On a Mac the window's own close, minimise and zoom buttons are drawn over this corner.
            style={{ paddingLeft: Math.max(16, windowButtonsRoom(PLATFORM, fullScreen)) }}
            className="flex items-center gap-3 border-b border-accent-500/40 bg-accent-500/10 px-4 py-2 text-[12px]"
          >
            <span className="text-ink-200">
              {`${APP_NAME} has unsaved work from `}<strong>{recovery.name}</strong>, autosaved{' '}
              {new Date(recovery.savedAt).toLocaleString()}.
            </span>
            <button
              onClick={() => {
                // The bar goes once the autosave is in the window: Cancel on the question keeps it.
                void routes
                  .recover(recovery.file)
                  .then((recovered) => {
                    if (recovered) setRecovery(null)
                  })
                  .catch((err: unknown) =>
                    notify(caughtError(err))
                  )
              }}
              className="rounded bg-accent-500 px-2 py-1 font-medium text-ink-950 hover:bg-accent-400"
            >
              Recover
            </button>
            <button
              onClick={() => {
                // Discarded for good: the autosave copy goes, so the next launch does not offer it again,
                // unless it is the copy of the project open now (projectRoutes.ts discardedAutosave).
                const projectId = discardedAutosave(recovery.projectId, useEditor.getState().project.id)
                setRecovery(null)
                if (projectId) void window.forge.clearAutosave(projectId).catch(() => undefined)
              }}
              className="rounded px-2 py-1 text-ink-400 hover:bg-ink-800 hover:text-ink-200"
            >
              Discard
            </button>
          </div>
        )}

        {/* A newer version is out (src/shared/update.ts): under the recovery bar, above the header, the same room for the Mac's buttons. */}
        <UpdateBar fullScreen={fullScreen} />

        {/*
          The way out of full screen, where anyone looks for it. On Windows full
          screen hides the menu bar, so without this the toggle that went in was
          the only thing that could come out — and it was hidden.
        */}
        {fullScreen && (
          <button
            onClick={() => window.forge.exitFullScreen()}
            title="Leave full screen (Esc)"
            className="absolute left-1/2 top-2 z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-ink-700 bg-ink-900/90 px-3 py-1 text-[11px] text-ink-200 shadow-lg backdrop-blur hover:bg-ink-800"
          >
            <Minimize2 size={12} />
            Exit full screen
            <span className="text-ink-600">Esc</span>
          </button>
        )}

        {newOpen && (
          <NewProject
            onStart={(choice) => {
              // The card stays open when the question is answered Cancel or the Save is not made.
              void routes
                .startNew(choice)
                .then((started) => {
                  if (started) setNewOpen(false)
                })
                .catch((err: unknown) => notify(caughtError(err)))
            }}
            onCancel={() => setNewOpen(false)}
          />
        )}

        <Header />

        {/*
          Sizes: a NUMBER is pixels and a STRING is percent in
          react-resizable-panels 4.x — and every string here says its unit. The
          library writes `defaultSize` straight into the panel's flex-basis for
          the first frame, so a bare "17" is invalid CSS there: the panels take
          their content's width, the library measures the group as the sum of
          those, converts a pixel minSize against that short sum, and keeps the
          percentage it got when the real width arrives. That opened the left
          column at its maxSize, then 30 % (420 px at 1400 px), instead of 17 %
          (tests/trimmerDock.test.ts); with maxSize now 45 % the same trap would
          open it at 45 % (630 px).
        */}
        <Group orientation="horizontal" className="flex-1">
          {/*
            The left column, full height (the user's answers to WINDOW.md §7.1
            and §7.2), and the only side panel: the Inspector column on the right
            is gone, its clip editor now the Trimmer dock in here, so the picture
            has the room. About 240 px at the 1400 px default — 17 %, and never
            under 240 px, the width a Slider row's fixed chrome and the Camera
            rows need. At most 45 % — it was 30 % until the clip maker's layout
            (the user, 2026-11-27: "now there is a boundry just extend it a
            little bit").
          */}
          <Panel id="left" defaultSize="17%" minSize={240} maxSize="45%" panelRef={leftColumn}>
            {/*
              The Shelf with the Trimmer dock under it (LeftSplit), then the
              OUTPUT and EXPORT strips (WINDOW.md §3.16-3.17), at the foot of
              the column. Where material comes from is three of the Shelf's
              tiles now (Upload, URL, Narration), so nothing heads the column
              any more. Both strips are rendered unconditionally — closing one
              hides its body by class — because EXPORT holds the export flow and
              the File › Export listener, which must run with the strip shut
              (tests/windowStrips.test.ts). An open strip takes what the Shelf
              and the dock leave, and its body scrolls; they do not give way to
              it (dock.ts holderFloor).
            */}
            <div className="flex h-full flex-col">
              <LeftSplit />
              <OutputStrip />
              <ExportStrip />
            </div>
          </Panel>
          <Divider />
          <Panel defaultSize="83%" minSize="30%">
            {/*
              The right column: the picture over the timeline, which runs under
              the picture only. The picture's share is 64 % — not the 62 % it had
              when a source row ran across the whole window above it — so a 9:16
              frame is taller than it was before the step (tests/trimmerDock.test.ts),
              and the timeline keeps the height it had.
            */}
            <Group orientation="vertical">
              <Panel defaultSize="64%" minSize="30%">
                {/*
                  The canvas bar sits over the picture it shapes, and is always
                  rendered: the Preview below it must never move or remount (its
                  rAF loop is the playback clock, WINDOW.md §5).
                */}
                <div className="flex h-full flex-col">
                  <CanvasBar />
                  {/* The tool strip belongs to the picture, so it travels with it. */}
                  <div className="flex min-h-0 flex-1">
                    <Toolbox />
                    {/*
                      The fold-out panel (Clips, Transcript) and the picture, in
                      the user's sketch's order: tool strip, panel, picture. This
                      Group is ALWAYS rendered and the panel's Panel collapses to
                      nothing, so opening and closing it only resizes — the
                      Preview never moves or remounts (its rAF loop is the
                      playback clock). Open: 40 % of the row at first, never under
                      280 px nor over 60 %, and the picture never under 35 %: it
                      shrinks beside the panel, never covered by it. The height is
                      the picture's, so the divider over the timeline sets it.
                      Shut, the panel and its divider take no width at all.
                    */}
                    <Group orientation="horizontal" className="min-w-0 flex-1">
                      <Panel
                        id="foldout"
                        collapsible
                        collapsedSize={0}
                        defaultSize={0}
                        minSize={280}
                        maxSize="60%"
                        panelRef={foldout.panelRef}
                        onResize={foldout.onResize}
                      >
                        <Foldout />
                      </Panel>
                      <FoldoutDivider />
                      <Panel id="picture" minSize="35%">
                        <div className="h-full min-w-0">
                          <Preview />
                        </div>
                      </Panel>
                    </Group>
                  </div>
                </div>
              </Panel>

              <Divider vertical />

              <Panel defaultSize="36%" minSize="18%">
                {/*
                  The curve sits beside the timeline, on the same horizontal axis, so
                  the shape of a move and the clip it belongs to line up.

                  In the Curve tray (WINDOW.md §3.19): closed to a 28 px rail by
                  default, and opened only by a person. The timeline takes
                  whatever the tray leaves, so it has no default of its own; and the
                  tray keeps its width in pixels when the window is resized, so the
                  rail stays a rail. Always rendered, open or closed: CurveTray
                  draws the rail itself.
                */}
                <Group orientation="horizontal">
                  <Panel minSize="40%">
                    <div className="flex h-full flex-col">
                      <Transport />
                      <div className="min-h-0 flex-1">
                        <Timeline />
                      </div>
                    </div>
                  </Panel>
                  <Divider />
                  <Panel
                    collapsible
                    collapsedSize={28}
                    minSize={240}
                    defaultSize={28}
                    maxSize="45%"
                    groupResizeBehavior="preserve-pixel-size"
                    panelRef={tray.panelRef}
                    onResize={tray.onResize}
                  >
                    <CurveTray />
                  </Panel>
                </Group>
              </Panel>
            </Group>
          </Panel>
        </Group>

        {/*
          The cards over the editor, after the Group: on a Mac the header is the window's drag strip, and where a bar
          pushes it down onto a card, the card's own no-drag wins only when it stands later in the page
          (SettingsWindow.tsx). Settings and the setup card draw nothing while closed.

          The setup card (shared/setup.ts) stands BEFORE the Shortcuts and Report cards, which share its z-[60]: a
          later sibling paints on top, so Help's cards open over it, not under its scrim. `covered` hands them the
          keyboard (and Escape) while they are open; New project is z-[70], over all of them.
        */}
        <SettingsWindow covered={shortcutsOpen || reportOpen || newOpen} onReport={() => setReportOpen(true)} />
        <SetupScreen covered={shortcutsOpen || reportOpen || newOpen} />

        {shortcutsOpen && <Shortcuts covered={reportOpen || newOpen} onClose={() => setShortcutsOpen(false)} />}
        {reportOpen && <ReportProblem covered={newOpen} onClose={() => setReportOpen(false)} />}
      </ErrorBoundary>

      <Notices />
      <ReminderCard />
    </div>
  )
}
