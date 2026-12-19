import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 小鲸鱼桌宠的 DSH 插件半区。
//
// 插件启用 → 拉起同包 app/ 下的 Electron 桌面挂件；插件停用/DSH 退出 → 通过
// app 写出的 control.json（端口 + 随机 token）请求它退出，必要时再兜底杀进程。
// 桌面挂件本身仍然直接运行安装好的 dsh-whale-widget，界面/数据与页内挂件同一套。

const PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url))
const APP_DIR = path.join(PACKAGE_ROOT, 'app')
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const LOG_FILE = path.join(DSH_HOME, 'whale-desktop-plugin.log')

let child = null
let starting = null
let disposed = false
let logRotated = false

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function appDataDir() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(appData, 'dsh-whale-desktop')
}

function controlFile() {
  return path.join(appDataDir(), 'control.json')
}

function quitRequestFile() {
  return path.join(appDataDir(), 'quit-request')
}

function requestQuitFile() {
  try {
    fs.mkdirSync(appDataDir(), { recursive: true })
    fs.writeFileSync(quitRequestFile(), new Date().toISOString(), 'utf8')
  } catch (err) {
    log('write quit-request failed: ' + String((err && err.message) || err))
  }
}

function clearQuitRequestFile() {
  try { fs.unlinkSync(quitRequestFile()) } catch (err) {}
}

function readControl() {
  try {
    const parsed = JSON.parse(fs.readFileSync(controlFile(), 'utf8'))
    if (!parsed || !parsed.port || !parsed.token) return null
    return parsed
  } catch (err) {
    return null
  }
}

function removeControlIfToken(token) {
  try {
    const parsed = JSON.parse(fs.readFileSync(controlFile(), 'utf8'))
    if (parsed && parsed.token === token) fs.unlinkSync(controlFile())
  } catch (err) {}
}

function log(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`
  try {
    const dir = path.dirname(LOG_FILE)
    fs.mkdirSync(dir, { recursive: true })
    if (!logRotated) {
      logRotated = true
      try {
        if (fs.statSync(LOG_FILE).size > 128 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.old')
      } catch (err) {}
    }
    fs.appendFileSync(LOG_FILE, line, 'utf8')
  } catch (err) {}
  try { console.log('[whale-desktop] ' + message) } catch (err) {}
}

async function controlRequest(control, pathname, method = 'GET', timeoutMs = 900) {
  if (!control || !control.port || !control.token) return { ok: false, error: 'no control' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`http://127.0.0.1:${control.port}${pathname}`, {
      method,
      headers: { 'x-whale-token': control.token },
      signal: controller.signal,
    })
    let body = null
    try { body = await res.json() } catch (err) {}
    return { ok: res.ok, status: res.status, body }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err) }
  } finally {
    clearTimeout(timer)
  }
}

async function isRunning() {
  const control = readControl()
  if (!control) return false
  const res = await controlRequest(control, '/dsh-desktop/status')
  return !!res.ok
}

function pidAlive(pid) {
  if (!pid) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return !!(err && err.code === 'EPERM')
  }
}

function killPid(pid) {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
    } else {
      process.kill(pid, 'SIGTERM')
    }
  } catch (err) {
    log('kill ' + pid + ' failed: ' + String((err && err.message) || err))
  }
}

function resolveElectron(config) {
  const candidates = [
    config && typeof config.electronPath === 'string' ? config.electronPath : '',
    process.env.DSH_PET_ELECTRON_PATH || '',
    path.join(DSH_HOME, 'electron', process.platform === 'win32' ? 'electron.exe' : 'electron'),
    path.join(DSH_HOME, 'electron', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
  ]
  for (const candidate of candidates) {
    if (!candidate) continue
    try { if (fs.existsSync(candidate)) return candidate } catch (err) {}
  }
  return ''
}

async function ensureRunning(config) {
  if (disposed) return false
  if (await isRunning()) {
    log('already running (control.json status ok)')
    return true
  }
  if (starting) return starting
  starting = (async () => {
    const electron = resolveElectron(config)
    if (!electron) {
      log('Electron not found. Install dsh-pet once (it downloads to %USERPROFILE%\\.dsh\\electron), ' +
        'or set DSH_PET_ELECTRON_PATH / plugin config electronPath.')
      return false
    }
    if (!fs.existsSync(path.join(APP_DIR, 'main.js'))) {
      log('app/main.js missing under ' + APP_DIR)
      return false
    }
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    env.DSH_WHALE_DESKTOP_PLUGIN = '1'
    clearQuitRequestFile()
    log('starting ' + electron + ' ' + APP_DIR)
    try {
      child = spawn(electron, [APP_DIR], {
        cwd: APP_DIR,
        env,
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      })
    } catch (err) {
      log('spawn failed: ' + String((err && err.stack) || err))
      child = null
      return false
    }
    child.once('error', (err) => log('app spawn error: ' + String((err && err.message) || err)))
    child.once('exit', (code, signal) => {
      log('app exited code=' + String(code) + ' signal=' + String(signal))
      child = null
    })
    child.unref()
    for (let i = 0; i < 24; i++) {
      await sleep(250)
      if (disposed) return false
      if (await isRunning()) {
        log('app ready (control.json status ok)')
        return true
      }
    }
    log('warning: app did not answer /dsh-desktop/status within 6s (see whale-desktop.log)')
    return false
  })()
  try {
    return await starting
  } finally {
    starting = null
  }
}

async function stopPet() {
  const control = readControl()
  if (control) {
    log('stopping app (port ' + control.port + ')')
    // 文件兜底：即使宿主立刻退出、HTTP 没来得及完成，app 也会在 500ms 内看到并自行退出
    requestQuitFile()
    const quit = await controlRequest(control, '/dsh-desktop/quit', 'POST')
    if (quit.ok) {
      for (let i = 0; i < 25; i++) {
        await sleep(200)
        if (!(await controlRequest(control, '/dsh-desktop/status')).ok) break
      }
    }
    const stillAlive = (await controlRequest(control, '/dsh-desktop/status')).ok
    if (stillAlive) {
      const startedAt = Date.parse(control.startedAt || '')
      const fresh = Number.isFinite(startedAt) ? Date.now() - startedAt < 24 * 3600 * 1000 : true
      // 只杀自己拉起的那个 pid；不认识的 pid 不碰（避免 PID 复用误杀）
      if (fresh && child && child.pid === control.pid && pidAlive(control.pid)) {
        log('app still alive after quit request; killing pid ' + control.pid)
        killPid(control.pid)
      } else {
        log('app still running after quit request; leaving untracked pid ' + control.pid + ' alone')
      }
    } else {
      removeControlIfToken(control.token)
    }
  }
  if (child) {
    if (pidAlive(child.pid)) killPid(child.pid)
    child = null
  }
}

export const name = 'dsh-whale-desktop'

export function apply(ctx, config) {
  disposed = false
  log('plugin apply')
  ctx.effect(() => {
    void ensureRunning(config)
    return () => {
      disposed = true
      log('plugin dispose')
      return stopPet()
    }
  })
}
