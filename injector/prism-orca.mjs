#!/usr/bin/env node
/*
 * Prism for Orca: launcher and injector.
 *
 * Starts Orca with a local DevTools port (127.0.0.1 only) and injects the Prism visual layer
 * (payload/prism.css + payload/runtime.js) into its window, re-injecting after reloads and into
 * new windows for as long as Orca runs. Nothing on disk inside Orca is modified; quit Orca and
 * start it normally to get the stock UI back.
 *
 * Runs on Node 22+ or on Orca's own runtime (ELECTRON_RUN_AS_NODE=1 Orca.exe prism-orca.mjs ...),
 * so no separate Node install is needed. No dependencies.
 *
 *   prism-orca run [--restart]   start Orca if needed (with the port) and keep Prism applied
 *   prism-orca inject            inject once into a running Orca that has the port
 *   prism-orca watch             stay attached and re-inject (what `run` starts in background)
 *   prism-orca remove            remove Prism from the running Orca windows
 *   prism-orca status            show port, windows and whether Prism is applied
 *   prism-orca stop              stop the background watcher
 *   prism-orca shortcut          (Windows) create an “Orca Prism” desktop shortcut
 *
 * Options: --port <n> (default 9333, env PRISM_ORCA_PORT), --exe <path to Orca>, --foreground,
 *          --orca-args "<extra Orca flags>", --dev (re-inject when payload files change)
 *
 * Unofficial port of Obsidian Prism (https://github.com/RMvdesi/obsidian-prism, GPL-3.0, by RMvdesi).
 */

import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PAYLOAD_DIR = path.join(HERE, 'payload')
const STATE_DIR = path.join(HERE, '.state')
const PID_FILE = path.join(STATE_DIR, 'watch.pid')
const LOG_FILE = path.join(STATE_DIR, 'prism-orca.log')
const VERSION = JSON.parse(fs.readFileSync(path.join(HERE, 'package.json'), 'utf8')).version

const argv = process.argv.slice(2)
const command = argv.find((a) => !a.startsWith('--')) || 'run'
const flag = (name) => argv.includes(`--${name}`)
const option = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback
}
const PORT = Number(option('port', process.env.PRISM_ORCA_PORT || 9333))
const BASE = `http://127.0.0.1:${PORT}`
const RENDERER_URL = /\/out\/renderer\/(index|web-index)\.html/

const zh = /zh/i.test(Intl.DateTimeFormat().resolvedOptions().locale || process.env.LANG || '')
const say = (cn, en) => console.log(zh ? cn : en)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function log(...parts) {
  const line = `[${new Date().toISOString()}] ${parts.join(' ')}`
  if (flag('foreground') || process.stdout.isTTY) console.log(line)
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true })
    fs.appendFileSync(LOG_FILE, `${line}\n`)
  } catch {
    /* logging must never stop the watcher */
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Payload                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function buildPayload() {
  const css = fs.readFileSync(path.join(PAYLOAD_DIR, 'prism.css'), 'utf8')
  const js = ['motion.js', 'optics.js', 'runtime.js']
    .map((f) => fs.readFileSync(path.join(PAYLOAD_DIR, f), 'utf8'))
    .join('\n')
  const body = `(function (PRISM_CSS, PRISM_VERSION) {\n'use strict';\n${js}\n})(${JSON.stringify(css)}, ${JSON.stringify(VERSION)});`
  // Runs both on an existing page and, via addScriptToEvaluateOnNewDocument, before a reloaded
  // page has a <body>; wait for the DOM in that case.
  return `(() => {
  if (!${RENDERER_URL}.test(location.href)) return;
  const boot = () => { try { ${body} } catch (e) { console.error('[prism-orca]', e) } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();`
}

/* ------------------------------------------------------------------------------------------ */
/* DevTools protocol                                                                          */
/* ------------------------------------------------------------------------------------------ */

async function getJson(pathname) {
  const res = await fetch(`${BASE}${pathname}`, { signal: AbortSignal.timeout(2000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function portUp() {
  try {
    await getJson('/json/version')
    return true
  } catch {
    return false
  }
}

async function orcaPages() {
  const list = await getJson('/json/list')
  return list.filter((t) => t.type === 'page' && RENDERER_URL.test(t.url) && t.webSocketDebuggerUrl)
}

class Session {
  constructor(target) {
    this.target = target
    this.id = 0
    this.pending = new Map()
    this.scriptId = null
    this.closed = false
  }

  open() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.target.webSocketDebuggerUrl)
      this.ws = ws
      ws.onopen = () => resolve(this)
      ws.onerror = (e) => reject(new Error(e.message || 'websocket error'))
      ws.onclose = () => {
        this.closed = true
        for (const [, p] of this.pending) p.reject(new Error('closed'))
        this.pending.clear()
      }
      ws.onmessage = (e) => {
        const msg = JSON.parse(typeof e.data === 'string' ? e.data : e.data.toString())
        const p = msg.id && this.pending.get(msg.id)
        if (!p) return
        this.pending.delete(msg.id)
        if (msg.error) p.reject(new Error(msg.error.message))
        else p.resolve(msg.result)
      }
    })
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error('closed'))
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }

  async evaluate(expression) {
    const r = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
    return r.result?.value
  }

  async install(payload) {
    await this.send('Page.enable')
    if (this.scriptId) {
      await this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.scriptId }).catch(() => {})
    }
    const { identifier } = await this.send('Page.addScriptToEvaluateOnNewDocument', { source: payload })
    this.scriptId = identifier
    await this.evaluate(payload)
    return this.evaluate('window.__prismOrca ? window.__prismOrca.version : null')
  }

  close() {
    try {
      this.ws.close()
    } catch {
      /* already closed */
    }
  }
}

async function injectAll(payload, sessions = new Map()) {
  const pages = await orcaPages()
  let count = 0
  for (const page of pages) {
    let s = sessions.get(page.id)
    if (s && s.closed) {
      sessions.delete(page.id)
      s = null
    }
    if (s) continue
    try {
      s = await new Session(page).open()
      const v = await s.install(payload)
      sessions.set(page.id, s)
      count++
      log(`injected Prism ${v} into ${page.title || page.id}`)
    } catch (e) {
      log(`inject failed for ${page.id}: ${e.message}`)
      s?.close()
    }
  }
  return count
}

/* ------------------------------------------------------------------------------------------ */
/* Finding and starting Orca                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** Orca's main (window) processes: not its renderer/GPU helpers, and never this script, which
 * may itself run on Orca's binary as Node. */
function orcaMainProcesses() {
  const helper = /--type=|prism-orca|\.m?js\b|[\\/]cli[\\/]/i
  try {
    if (process.platform === 'win32') {
      const ps =
        "Get-CimInstance Win32_Process -Filter \"Name='Orca.exe'\" | ForEach-Object { '{0}\t{1}\t{2}' -f $_.ProcessId, $_.ExecutablePath, $_.CommandLine }"
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 15000
      })
      return out
        .split(/\r?\n/)
        .map((line) => line.split('\t'))
        .filter(([pid, exe, cmd]) => pid && Number(pid) !== process.pid && exe && !/[\\/]resources[\\/]/i.test(exe) && !helper.test(cmd || ''))
        .map(([pid, exe]) => ({ pid: Number(pid), path: exe }))
    }
    const name = process.platform === 'darwin' ? /^\S*\/Orca\.app\/Contents\/MacOS\/Orca(\s|$)/ : /^(\S*\/)?orca-ide(\s|$)/
    const out = execFileSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' })
    return out
      .split('\n')
      .map((line) => line.trim().match(/^(\d+)\s+(.*)$/))
      .filter((m) => m && Number(m[1]) !== process.pid && name.test(m[2]) && !helper.test(m[2]))
      .map((m) => ({ pid: Number(m[1]), path: m[2].split(/\s+--/)[0] }))
  } catch {
    return []
  }
}

function runningOrcaPath() {
  return orcaMainProcesses()[0]?.path || null
}

function findOrcaExe() {
  const explicit = option('exe', process.env.PRISM_ORCA_EXE)
  if (explicit) return explicit
  // Run on Orca's own runtime: that binary is Orca.
  if (process.versions.electron && /orca/i.test(path.basename(process.execPath))) return process.execPath
  const candidates = []
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    candidates.push(
      path.join(local, 'Programs', 'orca', 'Orca.exe'),
      path.join(local, 'Programs', 'Orca', 'Orca.exe'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Orca', 'Orca.exe')
    )
    const running = runningOrcaPath()
    if (running) candidates.unshift(running)
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Orca.app/Contents/MacOS/Orca', path.join(os.homedir(), 'Applications/Orca.app/Contents/MacOS/Orca'))
  } else {
    candidates.push('/opt/Orca/orca-ide', '/usr/bin/orca-ide', path.join(os.homedir(), 'Applications/orca-linux-arm64.AppImage'))
  }
  return candidates.find((p) => p && fs.existsSync(p)) || null
}

function quitOrca(force = false) {
  for (const { pid } of orcaMainProcesses()) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pid), '/T', ...(force ? ['/F'] : [])], { stdio: 'ignore', windowsHide: true })
      } else if (process.platform === 'darwin' && !force) {
        execFileSync('osascript', ['-e', 'quit app "Orca"'], { stdio: 'ignore' })
      } else {
        process.kill(pid, force ? 'SIGKILL' : 'SIGTERM')
      }
    } catch {
      /* already gone */
    }
  }
}

function startOrca(exe) {
  const env = { ...process.env }
  // We may be running on Orca's binary as Node; the app itself must not inherit that.
  delete env.ELECTRON_RUN_AS_NODE
  const extra = option('orca-args', process.env.PRISM_ORCA_ARGS || '')
  const args = [`--remote-debugging-port=${PORT}`, ...extra.split(/\s+/).filter(Boolean)]
  if (process.platform === 'darwin' && exe.includes('.app/')) {
    const app = exe.slice(0, exe.indexOf('.app/') + 4)
    spawn('open', ['-n', '-a', app, '--args', ...args], { detached: true, stdio: 'ignore', env }).unref()
  } else {
    spawn(exe, args, { detached: true, stdio: 'ignore', env, windowsHide: false }).unref()
  }
}

async function waitForPort(ms) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await portUp()) {
      try {
        if ((await orcaPages()).length) return true
      } catch {
        /* window not ready yet */
      }
    }
    await sleep(500)
  }
  return false
}

/* ------------------------------------------------------------------------------------------ */
/* Watcher                                                                                    */
/* ------------------------------------------------------------------------------------------ */

function watcherPid() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8'))
    if (pid && pid !== process.pid) {
      process.kill(pid, 0)
      return pid
    }
  } catch {
    /* none */
  }
  return null
}

async function watch() {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  fs.writeFileSync(PID_FILE, String(process.pid))
  const cleanup = () => {
    try {
      if (Number(fs.readFileSync(PID_FILE, 'utf8')) === process.pid) fs.unlinkSync(PID_FILE)
    } catch {
      /* already gone */
    }
  }
  process.on('exit', cleanup)
  process.on('SIGINT', () => process.exit(0))
  process.on('SIGTERM', () => process.exit(0))

  let payload = buildPayload()
  const sessions = new Map()
  let downSince = null
  let everUp = false
  log(`watching Orca on ${BASE} (Prism ${VERSION})`)

  if (flag('dev')) {
    let timer = null
    fs.watch(PAYLOAD_DIR, () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        try {
          payload = buildPayload()
          for (const s of sessions.values()) if (!s.closed) await s.install(payload)
          log('payload reloaded')
        } catch (e) {
          log(`reload failed: ${e.message}`)
        }
      }, 150)
    })
  }

  for (;;) {
    if (await portUp()) {
      everUp = true
      downSince = null
      try {
        await injectAll(payload, sessions)
      } catch (e) {
        log(`scan failed: ${e.message}`)
      }
    } else {
      downSince ??= Date.now()
      // Orca quit: stop once the port has been gone for a while (it may just be restarting).
      if (Date.now() - downSince > (everUp ? 15000 : 90000)) {
        log('Orca is gone; watcher exiting')
        process.exit(0)
      }
    }
    await sleep(1500)
  }
}

function spawnWatcher() {
  fs.mkdirSync(STATE_DIR, { recursive: true })
  const out = fs.openSync(LOG_FILE, 'a')
  const args = [fileURLToPath(import.meta.url), 'watch', '--port', String(PORT)]
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: ['ignore', out, out],
    windowsHide: true,
    env: process.env
  })
  child.unref()
  return child.pid
}

/* ------------------------------------------------------------------------------------------ */
/* Commands                                                                                   */
/* ------------------------------------------------------------------------------------------ */

async function cmdRun() {
  if (!(await portUp())) {
    const running = runningOrcaPath()
    if (running) {
      if (!flag('restart')) {
        say(
          'Orca 正在运行，但没有开启注入端口。请先完全退出 Orca（包括托盘图标），或加 --restart 让我帮你重启它。',
          'Orca is running without the DevTools port. Quit it fully (tray included) or pass --restart.'
        )
        process.exit(2)
      }
      say('正在重启 Orca 以开启 Prism…', 'Restarting Orca with Prism…')
      quitOrca()
      // Closing may only send Orca to the tray; force it after a grace period.
      for (let i = 0; i < 12 && runningOrcaPath(); i++) await sleep(500)
      if (runningOrcaPath()) quitOrca(true)
      for (let i = 0; i < 10 && runningOrcaPath(); i++) await sleep(500)
      await sleep(800)
    }
    const exe = findOrcaExe()
    if (!exe) {
      say('找不到 Orca。用 --exe "C:\\path\\to\\Orca.exe" 指定位置。', 'Orca not found. Pass --exe <path>.')
      process.exit(1)
    }
    say(`启动 Orca: ${exe}`, `Starting Orca: ${exe}`)
    startOrca(exe)
    if (!(await waitForPort(90000))) {
      say(
        `Orca 已启动，但 ${PORT} 端口没有响应。可能 Orca 已在后台运行（检查托盘），或端口被占用（用 --port 换一个）。`,
        `Orca started but port ${PORT} did not answer. It may already be running in the tray, or the port is taken (--port).`
      )
      process.exit(1)
    }
  }
  const once = new Map()
  const n = await injectAll(buildPayload(), once)
  let needsReload = false
  for (const s of once.values()) {
    try {
      await sleep(250)
      if (await s.evaluate('Boolean(window.__prismOrca && window.__prismOrca.needsReload && window.__prismOrca.needsReload())')) {
        needsReload = true
      }
    } catch { /* ignore */ }
    s.close()
  }
  say(`Prism 已注入 ${n} 个窗口。`, `Prism injected into ${n} window(s).`)
  if (needsReload) {
    say(
      '终端玻璃透明度已更新，重启一次 Orca（运行 Prism-Orca.cmd run --restart）即可让终端透光立刻生效。',
      'Terminal glass opacity updated — restart Orca (prism-orca run --restart) to apply it to open terminals.'
    )
  }
  if (flag('foreground')) return watch()
  if (!watcherPid()) {
    const pid = spawnWatcher()
    say(`后台守护已启动（pid ${pid}），Orca 刷新或开新窗口时会自动重新注入。`, `Background watcher started (pid ${pid}).`)
  }
  say('点状态栏左下角的「Prism」可以切换配色和效果。', 'Click “Prism” in the status bar for palettes and effects.')
  process.exit(0)
}

async function cmdInject() {
  if (!(await portUp())) {
    say(`连不上 ${BASE}。请用 prism-orca run 启动 Orca。`, `Cannot reach ${BASE}. Start Orca with: prism-orca run`)
    process.exit(1)
  }
  const once = new Map()
  const n = await injectAll(buildPayload(), once)
  let needsReload = false
  for (const s of once.values()) {
    try {
      await sleep(250)
      if (await s.evaluate('Boolean(window.__prismOrca && window.__prismOrca.needsReload && window.__prismOrca.needsReload())')) {
        needsReload = true
      }
    } catch { /* ignore */ }
    s.close()
  }
  say(`Prism 已注入 ${n} 个窗口（Orca 刷新后会失效，长期使用请用 run）。`, `Injected into ${n} window(s).`)
  if (needsReload) {
    say(
      '终端玻璃透明度已更新，运行 Prism-Orca.cmd run --restart 重启一次 Orca 即可让终端透光立刻生效。',
      'Terminal glass opacity updated — run `prism-orca run --restart` once to apply it to open terminals.'
    )
  }
  process.exit(0)
}

async function cmdRemove() {
  const pid = watcherPid()
  if (pid) {
    try {
      process.kill(pid)
    } catch {
      /* gone */
    }
  }
  if (!(await portUp())) {
    say('Orca 没有开启注入端口，无需移除。', 'Orca has no DevTools port; nothing to remove.')
    process.exit(0)
  }
  for (const page of await orcaPages()) {
    const s = await new Session(page).open()
    await s.evaluate('window.__prismOrca ? window.__prismOrca.uninstall().then(() => true) : true')
    s.close()
  }
  say('已移除 Prism，Orca 恢复原样。', 'Prism removed.')
  process.exit(0)
}

async function cmdStatus() {
  const up = await portUp()
  say(`端口 ${PORT}: ${up ? '已开启' : '未开启'}`, `Port ${PORT}: ${up ? 'open' : 'closed'}`)
  say(`后台守护: ${watcherPid() || '未运行'}`, `Watcher: ${watcherPid() || 'not running'}`)
  if (up) {
    for (const page of await orcaPages()) {
      const s = await new Session(page).open()
      const v = await s.evaluate('window.__prismOrca ? window.__prismOrca.version : null')
      s.close()
      say(`窗口 ${page.title}: ${v ? `Prism ${v}` : '未注入'}`, `Window ${page.title}: ${v ? `Prism ${v}` : 'not injected'}`)
    }
  }
  process.exit(0)
}

function cmdStop() {
  const pid = watcherPid()
  if (pid) process.kill(pid)
  say(pid ? `已停止后台守护（pid ${pid}）。` : '后台守护没有运行。', pid ? `Stopped watcher ${pid}.` : 'Watcher not running.')
}

function cmdShortcut() {
  if (process.platform !== 'win32') {
    say('快捷方式命令只用于 Windows；macOS/Linux 请直接运行 prism-orca.sh。', 'The shortcut command is Windows-only; use prism-orca.sh elsewhere.')
    process.exit(1)
  }
  const launcher = path.join(HERE, '..', 'Prism-Orca.cmd')
  const icon = findOrcaExe() || launcher
  const ps = [
    "$d = [Environment]::GetFolderPath('Desktop')",
    "$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Orca Prism.lnk'))",
    `$s.TargetPath = '${launcher.replace(/'/g, "''")}'`,
    `$s.WorkingDirectory = '${path.dirname(launcher).replace(/'/g, "''")}'`,
    `$s.IconLocation = '${icon.replace(/'/g, "''")},0'`,
    '$s.WindowStyle = 7',
    "$s.Description = 'Orca with Prism'",
    '$s.Save()'
  ].join('; ')
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'inherit', windowsHide: true })
  say('已在桌面创建「Orca Prism」快捷方式，以后用它启动 Orca 即可。', 'Created the “Orca Prism” desktop shortcut.')
}

const commands = { run: cmdRun, inject: cmdInject, watch, remove: cmdRemove, status: cmdStatus, stop: cmdStop, shortcut: cmdShortcut }
if (!commands[command]) {
  console.log('usage: prism-orca [run|inject|watch|remove|status|stop|shortcut] [--restart] [--port N] [--exe PATH] [--orca-args "..."] [--foreground] [--dev]')
  process.exit(1)
}
await commands[command]()
