/*
 * Proof that the spell checker fetches nothing on Windows (src/main/spellChecker.ts).
 *
 *   npm run build
 *   node node_modules/electron/install.js
 *   npx electron scripts/spell-proof.cjs
 *
 * Electron starts this file, and this file starts Electron twice more, each
 * time as a program of its own with a new, empty data folder: once as the
 * control, and once with the BUILT app (out/main/index.js), where it types a
 * person's words into the Report card's box and waits. Then it reads what each
 * asked of the network. CI runs it on Windows; a Mac has nothing to fetch, so
 * there it only says what it saw. About a minute and a half.
 *
 * Two programs, because Chromium's network log is one for the whole of a
 * program: with both in one, what the app asked before it was first looked at
 * stood in the control's log, and helped the control pass. So each log is
 * asked for on the command line, begins before any code of ours runs, and is
 * judged whole; and no session of the script's is in the app's program.
 *
 * A PROOF THAT SEES NOTHING PROVES NOTHING, so:
 *   - each program's last act is a request of its own, which its log must show
 *     (everywhere): the log is written in order and may be cut off at the end,
 *     so what it asked before that is in it too;
 *   - the control is a window with the spell checker on, whose dictionary
 *     download must be seen starting, and its host in the log (Windows).
 *
 * And the app is looked at twice. Windows has spell checkers of its own, and
 * where it has one for a language Chromium may fetch nothing (not measured: it
 * is why this does not rest on English), so on a runner in English an app with
 * nothing turned off could pass. The control therefore uses languages few
 * computers have (FAR), and once the app has been watched as it is, its own
 * session is given the same ones: whatever starts then must still ask no other
 * computer.
 *
 * NOTHING LEAVES THE MACHINE: Chromium is told that no name resolves, and
 * main's own sockets are ended before they connect. What is counted is what
 * was TRIED. Nothing of the person's is read or printed: hosts alone.
 *
 * Required by a test (tests/spellChecker.test.ts) it only hands out the two
 * functions that read and judge.
 */

/** The one host the app may ask by itself: the update check (src/shared/update.ts). */
const MAY_ASK = ['downloads.3dit.meme']
/** Each program's own request, its last. `.invalid` is never a real site (RFC 6761). */
const CONTROL_HOST = 'spell-proof.invalid'
/** Languages an English Windows is unlikely to have: Welsh, Armenian, Tajik, Faroese; of these, the ones Electron lists. */
const FAR = ['cy', 'hy', 'tg', 'fo']
/** Which of the two programs this one is; neither, for the one that starts them. */
const ROLE = 'SPELL_PROOF_ROLE'
const FOLDER = 'SPELL_PROOF_FOLDER'

const hostOf = (text) => {
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}
/**
 * What Chromium looks up in the place of every name, told that none resolves
 * (NOTHING_OUT). It stands in the log beside the address that was asked for,
 * which is the one to read.
 */
const STAND_IN = '~notfound'
const isHere = (host) => host === '' || host === STAND_IN || host === 'localhost' || host === '127.0.0.1' || host === '::1'

/**
 * The hosts other than this machine that a Chromium network log names: each
 * request's URL, and each name it looked up. A program that is ended leaves its
 * log without an end: one event a line, the last perhaps half of one, so what
 * does not parse is searched for its addresses as it stands.
 */
function hostsIn(log) {
  const hosts = new Set()
  const read = (value, key) => {
    if (typeof value === 'string') {
      if (/^(https?|wss?):\/\//i.test(value) || (key === 'host' && value !== '')) hosts.add(hostOf(value))
    } else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) read(v, Array.isArray(value) ? key : k)
  }
  const parse = (text) => {
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  const whole = parse(log)
  if (whole) for (const event of whole.events ?? []) read(event.params, '')
  else {
    const [, ...lines] = log.slice(Math.max(0, log.indexOf('"events"'))).split('\n')
    for (const line of lines) {
      const event = parse(line.trim().replace(/,$/, ''))
      if (event) read(event.params, '')
      else for (const [address] of line.matchAll(/\b(?:https?|wss?):\/\/[^\s"\\/]+/gi)) hosts.add(hostOf(address))
    }
  }
  return [...hosts].filter((host) => !isHere(host)).sort()
}

/**
 * What the run proves, as lines to print, and the exit code: 0 only when it
 * could see and saw nothing. `hosts` is everything that program asked, from
 * its start to its end; `far` is the dictionaries that began after the app was
 * given the control's languages.
 */
function judge({ platform, control, app, trouble }) {
  const said = (hosts) => `asked ${hosts.join(', ') || 'no other computer'}`
  const began = (dictionaries) => `dictionary downloads started: ${dictionaries.join(', ') || 'none'}`
  const lines = [
    `control: ${said(control.hosts)}; ${began(control.dictionaries)}`,
    `the app: ${said(app.hosts)}; ${began(app.dictionaries)}`,
    `the app with languages this computer has no spell checker for: ${began(app.far)}`
  ]
  const wrong = [...trouble]
  if (!control.hosts.includes(CONTROL_HOST)) wrong.push('the control\'s network log did not show its own request, so it cannot show another')
  if (!app.hosts.includes(CONTROL_HOST)) wrong.push('the app\'s network log did not show the request made last, so it does not show all that came before')
  if (platform !== 'win32') lines.push('no dictionary download was expected of the control here: this system has a spell checker of its own')
  else if (control.dictionaries.length === 0) wrong.push('the control window started no dictionary download, so this run cannot tell whether the app would')
  else if (!control.hosts.some((host) => host !== CONTROL_HOST)) wrong.push('the network log did not show where the control\'s dictionary was asked for')
  if (!app.typed) wrong.push('the words did not reach a text box of the app')
  for (const language of app.dictionaries) wrong.push(`the app started a dictionary download (${language})`)
  for (const host of new Set(app.hosts)) if (host !== CONTROL_HOST && !MAY_ASK.includes(host)) wrong.push(`the app asked ${host}`)
  return { code: wrong.length === 0 ? 0 : 1, lines: [...lines, ...wrong.map((w) => `WRONG: ${w}`), wrong.length === 0 ? 'nothing left for the spell checker' : 'the proof failed'] }
}

module.exports = { hostsIn, judge, CONTROL_HOST }

const fs = require('node:fs')
const path = require('node:path')
/** On the command line, so that they hold from the program's first moment. A proxy would look a name up itself. */
const NOTHING_OUT = [`--host-resolver-rules=MAP * ${STAND_IN.toUpperCase()}`, '--no-proxy-server']
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

// Not `require.main`: Electron loads its main file with import(), and then there is none.
if (process.versions.electron) {
  if (process.env[ROLE]) look(process.env[ROLE], process.env[FOLDER])
  else void both()
}

/** The one that CI starts: runs the two, one after the other, reads what they left and says what it proves. */
async function both() {
  const { app } = require('electron')
  const { spawn } = require('node:child_process')
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), '3dit-spell-proof-'))
  // This one asks nothing and opens nothing, and is held to it all the same.
  for (const flag of NOTHING_OUT) app.commandLine.appendSwitch(...flag.slice(2).split('='))
  app.setPath('userData', temp)

  const trouble = []
  const run = async (role) => {
    const folder = path.join(temp, role)
    const log = path.join(folder, 'net.json')
    fs.mkdirSync(folder)
    const env = { ...process.env, [ROLE]: role, [FOLDER]: folder }
    // The built page, never a development server that happens to be up.
    delete env.ELECTRON_RENDERER_URL
    const ended = await new Promise((done) => {
      const child = spawn(process.execPath, [`--log-net-log=${log}`, ...NOTHING_OUT, __filename], { env, stdio: 'ignore' })
      const late = setTimeout(() => child.kill(), 100_000)
      child.once('error', () => done('did not start'))
      child.once('exit', (code) => {
        clearTimeout(late)
        done(code === 0 ? '' : `ended with ${code}`)
      })
    })
    if (ended) trouble.push(`${role}: it ${ended}`)
    const left = { dictionaries: [], far: [], hosts: [], typed: false, trouble: [] }
    try {
      Object.assign(left, JSON.parse(fs.readFileSync(path.join(folder, 'seen.json'), 'utf8')))
    } catch {
      trouble.push(`${role}: it left nothing to read`)
    }
    try {
      left.hosts.push(...hostsIn(fs.readFileSync(log, 'utf8')))
    } catch {
      trouble.push(`${role}: it left no network log`)
    }
    trouble.push(...left.trouble.map((what) => `${role}: ${what}`))
    return { ...left, hosts: [...new Set(left.hosts)].sort() }
  }

  const { code, lines } = judge({ platform: process.platform, control: await run('control'), app: await run('app'), trouble })
  try {
    fs.rmSync(temp, { recursive: true, force: true })
  } catch {
    // Windows may still hold a file of it; the runner is thrown away.
  }
  // In CI also as an annotation, which can be read without the job's log.
  const note = process.env.GITHUB_ACTIONS ? `::${code === 0 ? 'notice' : 'error'} title=Spell proof::${lines.join('%0A')}\n` : ''
  // A pipe on Windows is written later than it is asked: leave once it is, or after 2 s where nobody reads.
  process.stdout.write(`${lines.map((line) => `spell proof: ${line}`).join('\n')}\n${note}`, () => app.exit(code))
  setTimeout(() => app.exit(code), 2_000)
}

/** One of the two: does its part, writes down what it saw, makes its own request, and ends. */
function look(role, folder) {
  const { app, BrowserWindow, dialog, session } = require('electron')
  const net = require('node:net')

  const userData = path.join(folder, '3dit')
  fs.mkdirSync(userData)
  app.setPath('userData', userData)
  /** `hosts` here are main's own requests (Node's); Chromium's are in the log. */
  const seen = { dictionaries: [], far: [], hosts: [], typed: false, trouble: [] }
  let begins = seen.dictionaries

  /*
   * Every session, as it is made: the app's own is there before any code that
   * could be told to look at it. The default one again at `ready`, in case it
   * is not told of like the others.
   */
  const heard = new Set()
  const listen = (its) => {
    if (heard.has(its)) return
    heard.add(its)
    its.on('spellcheck-dictionary-download-begin', (_event, language) => begins.push(language))
  }
  app.on('session-created', listen)
  app.on('ready', () => listen(session.defaultSession))

  /** Main's own requests end before they connect. */
  const connect = net.Socket.prototype.connect
  net.Socket.prototype.connect = function (...args) {
    const options = Array.isArray(args[0]) ? args[0][0] : args[0]
    const host = options && typeof options === 'object' ? options.path ? '' : String(options.servername || options.host || '') : typeof args[1] === 'string' ? args[1] : ''
    if (isHere(host)) return connect.apply(this, args)
    seen.hosts.push(host)
    process.nextTick(() => this.destroy(new Error('the spell proof lets nothing out')))
    return this
  }

  let over = false
  const finish = async () => {
    if (over) return
    over = true
    fs.writeFileSync(path.join(folder, 'seen.json'), JSON.stringify(seen))
    // Chromium writes its log some events at a time: a few of these push out all that came before the first.
    for (let i = 0; i < 20; i++) await session.defaultSession.fetch(`https://${CONTROL_HOST}/${i}`).catch(() => undefined)
    await sleep(1_000)
    app.exit(0)
  }
  setTimeout(() => {
    seen.trouble.push('it was not done after 90 s')
    void finish()
    setTimeout(() => app.exit(3), 5_000)
  }, 90_000)
  process.on('uncaughtException', (err) => seen.trouble.push(`uncaught: ${err && err.name}`))
  // A dialog would wait for a person.
  dialog.showErrorBox = (title) => seen.trouble.push(`an error box: ${title}`)
  dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false })
  dialog.showMessageBoxSync = () => 0

  const until = async (test, ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await test()) return true
    return false
  }
  /** Keys as a person's, one at a time; two of the words are no words. */
  const WORDS = 'The weding film stoped at the cake'
  const type = async (contents) => {
    for (const keyCode of WORDS) {
      contents.sendInputEvent({ type: 'char', keyCode })
      await sleep(30)
    }
  }
  /** Not on a Mac, where the system's own spell checker picks its languages. */
  const speakFar = () => {
    const its = session.defaultSession
    if (process.platform !== 'darwin') its.setSpellCheckerLanguages(FAR.filter((language) => its.availableSpellCheckerLanguages.includes(language)))
  }

  const control = async () => {
    speakFar()
    const window = new BrowserWindow({ width: 500, height: 300, webPreferences: { spellcheck: true, contextIsolation: true, nodeIntegration: false, sandbox: true } })
    await window.loadURL('data:text/html,<textarea autofocus rows=5 cols=40></textarea>')
    window.webContents.focus()
    await type(window.webContents)
    await until(() => begins.length > 0, process.platform === 'win32' ? 10_000 : 1_000)
    // One that has started, on its way into the log.
    await sleep(1_000)
  }

  const watch = async () => {
    const { trouble } = seen
    const editor = () => BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
    if (!(await until(() => editor() !== undefined, 30_000))) return void trouble.push('the app made no window')
    const contents = editor().webContents
    const page = (code) => contents.executeJavaScript(`(() => { try { return ${code} } catch { return null } })()`)
    if (!(await until(() => page('typeof window.forge === "object" && document.querySelectorAll("button").length > 5'), 30_000))) return void trouble.push('the app drew no page')
    await sleep(1_000)
    // The first-run list lies over a new data folder's first window: put away as a person does.
    await page('(() => { const later = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Later"); later?.click(); return true })()')
    await sleep(500)
    contents.send('menu:command', 'report')
    const box = 'document.querySelector("[data-report-message]")'
    if (!(await until(() => page(`${box} !== null`), 10_000))) return void trouble.push('the Report card did not open')
    contents.focus()
    await page(`(${box}.focus(), true)`)
    await type(contents)
    seen.typed = (await page(`${box}.value`)) === WORDS
    // A download starts with the first window or the first words; this is long after both.
    await sleep(6_000)

    begins = seen.far
    speakFar()
    await type(contents)
    await sleep(6_000)
  }

  const ready = app.whenReady()
  if (role === 'app') {
    const repo = path.resolve(__dirname, '..')
    app.setAppPath(repo)
    process.env.FORGE_ASSETS_DIR = path.join(folder, 'no-library')
    fs.mkdirSync(process.env.FORGE_ASSETS_DIR)
    require(path.join(repo, 'out/main/index.js'))
  }
  ready
    .then(role === 'app' ? watch : control)
    .catch((err) => seen.trouble.push(`it stopped: ${err && err.message}`))
    .finally(() => void finish())
}
