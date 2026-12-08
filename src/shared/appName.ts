/**
 * The app's name wherever a person can read it: the window's title (held
 * equal to src/renderer/index.html's <title> by tests/appName.test.ts), the
 * recovery bar ("3dit has unsaved work from …"), the update bar ("3dit
 * 0.1.0-beta.2 is out."), the macOS app menu, the microphone's refusal, the
 * AI helper's "another 3dit window" refusals, the Open and Save dialogs'
 * "3dit project", and the project file's own sentences.
 *
 * One place, so a rename is one change here, and it is the packaged app's own
 * name: tests/appName.test.ts holds it equal to `productName` in
 * electron-builder.yml AND to that file's `extraMetadata.productName` (which
 * is what names the installed app's data folder), so renaming the app there
 * and not here fails. docs/BETA.md R7 made it 3dit on 2026-12-08.
 *
 * Main's `app.getName()` is not it: in development it answers the package's
 * name, "forge" (package.json's name is the code name and does not change, so
 * development keeps its `forge` data folder), and only an installed build
 * answers "3dit". The log's start line uses `app.getName()` on purpose: it
 * names the folder the log is in.
 *
 * The code names stay: the `.forge` project extension, `forge-media`,
 * `window.forge`, every FORGE_* variable and the repository's name.
 */
export const APP_NAME = '3dit'
