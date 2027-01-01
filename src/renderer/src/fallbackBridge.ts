import type { SidecarStatus } from '@shared/sidecar/status'
import { APP_NAME } from '@shared/appName'
import { SETUP_SETTING, SETUP_VERSION } from '@shared/setup'

/** What every press says when the preload did not load, and what the window shows for the AI helper then. */
export const BRIDGE_DID_NOT_LOAD = `The app bridge did not load — restart ${APP_NAME}`

/**
 * If the preload script fails to load, every window.forge call throws and the
 * window goes blank with nothing useful in it. Install inert stubs so the UI
 * still renders and can say what went wrong.
 *
 * Its own module so a test can install it without rendering the app
 * (tests/renderer/fallbackBridge.test.ts calls every bridge method App's mount
 * effects call, read from App.tsx).
 */
export function installFallbackBridge(): void {
  if (window.forge) return
  const unavailable = (): never => {
    throw new Error(BRIDGE_DID_NOT_LOAD)
  }
  // The AI helper's row reads this: "Not running · The app bridge did not load — restart 3dit", nothing to press.
  const noHelper = { state: 'failed', error: BRIDGE_DID_NOT_LOAD } as unknown as SidecarStatus
  window.forge = {
    getPathForFile: () => '',
    probe: async () => ({ assets: [], failed: [] }),
    // Every picker, Best clips' song included: nothing to pick without the bridge.
    pickMedia: async () => [],
    // A drop reaches this only with a path, which getPathForFile above never gives.
    listDropped: async (paths: string[]) => ({ loose: paths, folders: [] }),
    startRender: unavailable,
    encoders: async () => [],
    cancelRender: async () => undefined,
    listJobs: async () => [],
    clearFinished: async () => undefined,
    chooseExportPath: async () => null,
    saveProject: unavailable,
    openProject: async () => null,
    revealPath: async () => undefined,
    onJobsChanged: () => () => undefined,
    /*
     * The ones the app calls while it is STARTING UP.
     *
     * The stubs above can throw because nothing calls them until a button is
     * pressed, by which time the warning is on screen. These are different:
     * the app reports its menu state and asks for its settings during the
     * first render, so a throw here takes the window down with a stack trace
     * instead of the message explaining that the bridge did not load.
     */
    // Seen: the first-run setup card stays shut, since every press on it would throw BRIDGE_DID_NOT_LOAD.
    getSettings: async () => ({ [SETUP_SETTING]: SETUP_VERSION }),
    setSetting: async () => ({}),
    autosaveProject: async () => null,
    recoveries: async () => [],
    recoverProject: async () => null,
    clearAutosave: async () => undefined,
    // Only from a press (Open, New Project's Start, Recover), by which time the warning is on screen.
    askSave: unavailable,
    reportMenuState: () => undefined,
    rememberRecent: () => undefined,
    reportSaved: () => undefined,
    onMenuCommand: () => () => undefined,
    onMenuOpen: () => () => undefined,
    onFullScreen: () => () => undefined,
    // App's mount subscribes to the update notice (UpdateBar.tsx); the Settings row asks only when drawn.
    onUpdateAvailable: () => () => undefined,
    exitFullScreen: () => undefined,
    // Asked for by the app shell at startup (App.tsx), no longer by a panel.
    builtInLooks: async () => [],
    microphonePermission: async () => false,
    saveVoiceOver: unavailable,
    // App's mount subscribes to these progress channels and to the AI helper's status, and asks for it once.
    onTranscribeProgress: () => () => undefined,
    onListenProgress: () => () => undefined,
    onParallaxProgress: () => () => undefined,
    onSidecarStatus: () => () => undefined,
    sidecarStatus: async () => noHelper,
    onSpeechModelProgress: () => () => undefined,
    // The AI helper's presses: only from a button, by which time the row says why nothing works.
    installHelper: unavailable,
    removeHelper: unavailable,
    checkHelperAgain: unavailable,
    helperModelsBytes: async () => null,
    speechModel: unavailable,
    subjectModel: unavailable,
    cancelSubjectModel: async () => undefined,
    onSubjectModelProgress: () => () => undefined,
    // Split vocals and music: asked only of an AI helper that can, which this window never has.
    splitModel: unavailable,
    splitVocals: unavailable,
    cancelSplit: async () => undefined,
    onSplitProgress: () => () => undefined,
    // A talk's pauses: without its sound there are none to show.
    levels: unavailable,
    cancelLevels: async () => undefined,
    // A reel with videos: asked by its Build, which has no beats to begin with here.
    findVideoCuts: async () => ({ cuts: [], ends: null }),
    cancelVideoCuts: async () => undefined,
    onVideoCutsProgress: () => () => undefined,
    // Printed dots: asked from a photo's panel, by which time the warning is on screen.
    findCutouts: unavailable,
    findFilms: unavailable,
    peopleModel: unavailable,
    cancelPeopleModel: async () => undefined,
    onPeopleModelProgress: () => () => undefined,
    printCutouts: unavailable,
    cancelCutouts: async () => undefined,
    onCutoutProgress: () => () => undefined,
    cancelSpeechModel: async () => undefined,
    // A look's file: only from a button, by which time the warning is on screen; the store says the reason.
    exportLook: unavailable,
    importLook: unavailable,
    // The Notepad's boxes stay grey: a word typed here would be kept nowhere.
    readPad: async () => ({ pad: { notes: [], reminders: [], drafts: [] }, problem: 'unread' as const, firstDay: 1 }),
    putPad: async () => 'unread' as const,
    // The phone: the page that says it is not ready, with nothing to press.
    phoneStatus: async () => ({ is: 'closed' as const }),
    onPhoneChanged: () => () => undefined,
    phoneConnect: unavailable,
    phoneDigits: unavailable,
    phoneCancel: unavailable,
    phoneStay: unavailable,
    phoneDisconnect: unavailable,
    // The Settings row's update calls: a press says why nothing works, as every other press does.
    updateState: unavailable,
    setUpdateNotice: unavailable,
    checkUpdate: unavailable,
    updateLater: async () => undefined,
    copyContact: unavailable,
    // The files 3dit made: the section says its sizes could not be read, and there is nothing to press.
    measureFiles: unavailable,
    clearFiles: unavailable
  } as unknown as Window['forge']

  queueMicrotask(() => {
    console.warn('The preload bridge did not load; the window runs without app services.')
  })
}
