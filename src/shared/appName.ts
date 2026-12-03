/**
 * The app's name as the window shows it: the recovery bar ("Forge has unsaved
 * work from …") and the update bar ("Forge 0.1.0-beta.2 is out.").
 *
 * One place, so the rename that docs/BETA.md R7 makes is one change here, and
 * it is the packaged app's own name: tests/appName.test.ts holds it equal to
 * `productName` in electron-builder.yml, so renaming the app there and not
 * here fails. (Main's `app.getName()` is not it: in development it answers
 * the package's name, "forge", and the window shows the product's.)
 */
export const APP_NAME = 'Forge'
