'use strict'

// 小鲸鱼桌宠（完整挂件版）
//
// 与上一版（自己重画一个余额气泡）不同：这一版把**安装好的 dsh-whale-widget 插件本身**
// 跑在 Electron 主进程里（伪 Cordis ctx + 本地 HTTP 服务），窗口里加载的是它真正的
// assets/whale-widget.js。因此拖动/吸附/翻转、自定义泡泡序列、音效、角色、记账面板
// 全部与 DSH 页内挂件是同一套代码、同一份 $DSH_HOME 数据。
//
// 窗口是一整块透明、置顶、可点击穿透的全屏画布：鲸鱼在窗口里拖动 == 在整张桌面上拖动，
// 屏幕边缘的吸附/翻转也由挂件自己按真实视口计算。

const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, shell, dialog, globalShortcut } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const crypto = require('node:crypto')

const APP_NAME = '小鲸鱼桌宠'
const CAPTURE = process.argv.includes('--capture')
const PROBE = process.argv.includes('--probe')
const OPEN_DEVTOOLS = process.argv.includes('--devtools')
const FIXED_PORT = 45910
const CONTROL_TOKEN = crypto.randomUUID()
const STARTED_AT = Date.now()
// DSH 插件拉起时：退出/关窗只隐藏，真正的退出交给插件停用/DSH 退出
const PLUGIN_MANAGED = process.env.DSH_WHALE_DESKTOP_PLUGIN === '1'

// 命中测试兜底节流：约 16 次/秒；指针按住（拖动鲸鱼）期间冻结切换
const HIT_INTERVAL_MS = 60
const HIT_TIMEOUT_MS = 250
const DRAG_SAFETY_MS = 3000

let win = null
let tray = null
let host = null
let quitting = false
let alwaysOnTop = true
let hidden = false
let interactive = false
let forcePassthrough = false
let pointerDown = false
let dragSafetyTimer = null
let hitTimer = null
let hitSeq = 0
let pendingHit = null
let widgetBounds = null
let captureStarted = false
const crashTimes = []

app.setName('dsh-whale-desktop')
app.setAppUserModelId('local.dsh.whale.desktop')
app.setPath('userData', path.join(app.getPath('appData'), 'dsh-whale-desktop'))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => showPet())
  app.whenReady().then(boot).catch((err) => fail(err))
}

/* ------------------------------------------------------------------ */
/* 状态与日志                                                          */
/* ------------------------------------------------------------------ */

function userDataDir() {
  const dir = app.getPath('userData')
  try { fs.mkdirSync(dir, { recursive: true }) } catch (err) {}
  return dir
}

function stateFile() {
  return path.join(userDataDir(), 'state.json')
}

function controlFile() {
  return path.join(userDataDir(), 'control.json')
}

function quitRequestFile() {
  return path.join(userDataDir(), 'quit-request')
}

function startQuitWatcher() {
  try { fs.unlinkSync(quitRequestFile()) } catch (err) {}
  const timer = setInterval(() => {
    try {
      if (!fs.existsSync(quitRequestFile())) return
      fs.unlinkSync(quitRequestFile())
      quitting = true
      app.quit()
    } catch (err) {}
  }, 500)
  timer.unref?.()
}

function writeControlFile() {
  try {
    fs.writeFileSync(controlFile(), JSON.stringify({
      pid: process.pid,
      port: host && host.port,
      url: host && host.url,
      token: CONTROL_TOKEN,
      startedAt: new Date(STARTED_AT).toISOString(),
    }, null, 2), 'utf8')
  } catch (err) {
    logError(err)
  }
}

function removeControlFile() {
  try {
    const parsed = JSON.parse(fs.readFileSync(controlFile(), 'utf8'))
    if (parsed && parsed.token === CONTROL_TOKEN) fs.unlinkSync(controlFile())
  } catch (err) {}
}

function readState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile(), 'utf8'))
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (err) {
    return {}
  }
}

function writeState(patch) {
  try {
    const next = Object.assign({}, readState(), patch)
    fs.writeFileSync(stateFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch (err) {
    logError(err)
  }
}

function logError(error) {
  try {
    const line = `[${new Date().toISOString()}] ${(error && (error.stack || error.message)) || error}\n`
    fs.appendFileSync(path.join(userDataDir(), 'error.log'), line, 'utf8')
  } catch (ignored) {}
}

function logInfo(message) {
  try {
    const file = path.join(userDataDir(), 'whale-desktop.log')
    try {
      const st = fs.statSync(file)
      if (st.size > 256 * 1024) fs.renameSync(file, file + '.old')
    } catch (err) {}
    fs.appendFileSync(file, `[${new Date().toISOString()}] ${message}\n`, 'utf8')
  } catch (ignored) {}
}

function fail(error) {
  logError(error)
  try {
    dialog.showErrorBox(APP_NAME, '启动失败：\n' + ((error && (error.message || error)) || 'unknown error') +
      '\n\n请确认已安装 dsh-whale-widget 插件（DSH 插件市场或 dsh plugin add），或查看\n' +
      path.join(userDataDir(), 'error.log'))
  } catch (err) {}
  app.quit()
}

/* ------------------------------------------------------------------ */
/* 主进程启动                                                          */
/* ------------------------------------------------------------------ */

async function boot() {
  app.setAppUserModelId('local.dsh.whale.desktop')
  if (PROBE) {
    try {
      const { createWhaleHost } = await import('./host/plugin-host.mjs')
      const probe = await createWhaleHost({ port: FIXED_PORT + 50, log: logInfo })
      const info = {
        pluginDir: probe.pluginDir, pluginVersion: probe.pluginVersion,
        routeCount: probe.routeCount, url: probe.url, home: probe.home,
        display: {
          bounds: screen.getPrimaryDisplay().bounds,
          workArea: screen.getPrimaryDisplay().workArea,
          scaleFactor: screen.getPrimaryDisplay().scaleFactor,
        },
      }
      console.log(JSON.stringify(info))
      try { fs.writeFileSync(path.join(userDataDir(), 'probe.json'), JSON.stringify(info, null, 2), 'utf8') } catch (err) {}
      await probe.close()
      app.quit()
      return
    } catch (err) {
      console.error(String((err && err.stack) || err))
      app.exit(1)
      return
    }
  }

  const state = readState()
  hidden = state.hidden === true
  alwaysOnTop = state.alwaysOnTop !== false

  const { createWhaleHost } = await import('./host/plugin-host.mjs')
  host = await createWhaleHost({
    port: FIXED_PORT,
    log: logInfo,
    controlToken: CONTROL_TOKEN,
    startedAt: STARTED_AT,
    onQuit: () => { quitting = true; app.quit() },
  })
  logInfo('host: ' + host.url + ' plugin=' + host.pluginDir + ' v' + host.pluginVersion + ' routes=' + host.routeCount)
  writeControlFile()
  startQuitWatcher()

  createWindow()
  if (alwaysOnTop) win.setAlwaysOnTop(true, 'screen-saver')
  createTray()
  if (hidden) win.hide()
  try {
    globalShortcut.register('CommandOrControl+Alt+Shift+W', () => toggleForcePassthrough())
  } catch (err) { logError(err) }

  screen.on('display-metrics-changed', () => fitWindow())
  screen.on('display-added', () => fitWindow())
  screen.on('display-removed', () => fitWindow())
}

function createWindow() {
  const display = screen.getPrimaryDisplay()
  const bounds = display.bounds
  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    title: APP_NAME,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: true,
    acceptFirstMouse: true,
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  })

  win.setMenuBarVisibility(false)
  win.setIgnoreMouseEvents(true, { forward: true })

  win.on('closed', () => { win = null })
  win.on('close', (event) => {
    if (!PLUGIN_MANAGED || quitting) return
    event.preventDefault()
    if (!win || win.isDestroyed()) return
    win.hide()
    hidden = true
    writeState({ hidden })
    refreshTrayMenu()
  })
  win.on('hide', () => { stopHitTimer(); setInteractive(false) })
  win.on('show', () => { startHitTimer() })
  win.on('render-process-gone', (_event, details) => {
    logError(new Error('renderer gone: ' + JSON.stringify(details)))
    // 渲染层没了就立刻恢复点击穿透，否则整块全屏窗口会卡在“可点击”状态挡住桌面
    setInteractive(false)
    if (quitting) return
    const now = Date.now()
    crashTimes.push(now)
    while (crashTimes.length && now - crashTimes[0] > 60000) crashTimes.shift()
    if (crashTimes.length > 5) {
      logError(new Error('renderer crashed more than 5 times in 60s; stop'))
      dialog.showErrorBox(APP_NAME, '挂件渲染进程反复崩溃，已停止重载。\n请查看 error.log，或重新打开桌面挂件。')
      quitting = true
      app.quit()
      return
    }
    setTimeout(reloadPage, 1200)
  })
  win.on('unresponsive', () => {
    logError(new Error('renderer unresponsive'))
    setInteractive(false)
  })
  win.webContents.on('unresponsive', () => { setInteractive(false) })
  win.webContents.on('did-fail-load', (_event, code, desc, url) => {
    logError(new Error('did-fail-load ' + code + ' ' + desc + ' ' + url))
  })
  // 挂件里可能有钱包/文档等外链：交给系统浏览器，不在透明窗口里开新窗口
  win.webContents.setWindowOpenHandler(({ url }) => {
    try { if (/^https?:|^mailto:/i.test(url)) shell.openExternal(url) } catch (err) {}
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event, url) => {
    try {
      if (url !== host.url && url.indexOf(host.url) !== 0) {
        event.preventDefault()
        if (/^https?:|^mailto:/i.test(url)) shell.openExternal(url)
      }
    } catch (err) {}
  })
  win.webContents.on('did-finish-load', () => {
    if (OPEN_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' })
    if (CAPTURE) capturePreview()
  })
  win.webContents.on('console-message', (event, level, message, line, sourceId) => {
    // Electron 43 起第一个参数是事件对象；旧签名仍可用但会告警
    const text = message || (event && event.message) || ''
    const lvl = level === undefined ? (event && event.level) : level
    const isError = lvl === 'error' || lvl === 3
    if (isError) logInfo('renderer console: ' + String(text).slice(0, 500))
  })

  win.loadURL(host.url).catch((err) => logError(err))
  win.once('ready-to-show', () => {
    fitWindow()
    if (!hidden) win.showInactive()
    startHitTimer()
    if (CAPTURE) setTimeout(capturePreview, 2500)
  })
}

function fitWindow() {
  if (!win || win.isDestroyed()) return
  try {
    const bounds = screen.getPrimaryDisplay().bounds
    win.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height })
  } catch (err) {
    logError(err)
  }
}

async function capturePreview() {
  if (!win || win.isDestroyed() || !CAPTURE || captureStarted) return
  captureStarted = true
  try {
    await new Promise((r) => setTimeout(r, 2800))
    const image = await win.webContents.capturePage()
    const target = path.join(__dirname, 'preview.png')
    fs.writeFileSync(target, image.toPNG())
    logInfo('capture: ' + target)
    setTimeout(() => app.quit(), 300)
  } catch (err) {
    logError(err)
    app.quit()
  }
}

function reloadPage() {
  if (!win || win.isDestroyed()) return
  try { win.webContents.reload() } catch (err) { logError(err) }
}

/* ------------------------------------------------------------------ */
/* 点击穿透：主进程按光标位置问渲染层「这里是不是挂件」                  */
/* ------------------------------------------------------------------ */

function setInteractive(next) {
  if (forcePassthrough) next = false
  if (next === interactive) return
  interactive = next
  if (process.env.WHALE_DEBUG === '1') logInfo('interactive -> ' + next)
  if (!win || win.isDestroyed()) return
  try {
    win.setIgnoreMouseEvents(!next, { forward: true })
  } catch (err) {
    logError(err)
  }
}

function startHitTimer() {
  if (hitTimer || CAPTURE) return
  hitTimer = setInterval(hitTick, HIT_INTERVAL_MS)
}

function stopHitTimer() {
  if (hitTimer) clearInterval(hitTimer)
  hitTimer = null
  if (pendingHit) pendingHit = null
}

function hitTick() {
  if (!win || win.isDestroyed() || !win.isVisible()) return
  if (forcePassthrough || pointerDown) return
  if (pendingHit) {
    if (Date.now() - pendingHit.at > HIT_TIMEOUT_MS) pendingHit = null
    else return
  }
  let point
  try { point = screen.getCursorScreenPoint() } catch (err) { return }
  let content
  try { content = win.getContentBounds() } catch (err) { return }
  const x = point.x - content.x
  const y = point.y - content.y
  if (x < 0 || y < 0 || x >= content.width || y >= content.height) {
    setInteractive(false)
    return
  }
  // 远离挂件时直接判为穿透，省掉 IPC；面板/气泡会通过 widget-bounds 扩大这个范围
  if (widgetBounds) {
    const pad = 12
    if (x < widgetBounds.left - pad || x > widgetBounds.right + pad ||
        y < widgetBounds.top - pad || y > widgetBounds.bottom + pad) {
      setInteractive(false)
      return
    }
  }
  const id = ++hitSeq
  pendingHit = { id, at: Date.now() }
  try {
    win.webContents.send('hit-test', { id, x: Math.round(x), y: Math.round(y) })
  } catch (err) {
    pendingHit = null
  }
}

ipcMain.on('hit-test-result', (_event, payload) => {
  if (!payload || !pendingHit || payload.id !== pendingHit.id) return
  pendingHit = null
  if (pointerDown) { setInteractive(true); return }
  setInteractive(!!payload.hit)
})

ipcMain.on('set-interactive', (_event, value) => {
  if (forcePassthrough) { setInteractive(false); return }
  if (pointerDown) { setInteractive(true); return }
  setInteractive(!!value)
})

ipcMain.on('pointer-state', (_event, down) => {
  pointerDown = !!down
  if (pointerDown) {
    setInteractive(true)
    if (dragSafetyTimer) clearTimeout(dragSafetyTimer)
    dragSafetyTimer = setTimeout(() => {
      pointerDown = false
      dragSafetyTimer = null
    }, DRAG_SAFETY_MS)
  } else {
    if (dragSafetyTimer) { clearTimeout(dragSafetyTimer); dragSafetyTimer = null }
    // 松开后不主动切穿透：光标可能还停在鲸鱼上，交给下一拍命中测试决定。
    // （bridge 会在 pointerup 时立即上报一次新的挂件范围。）
  }
})

ipcMain.on('widget-bounds', (_event, rect) => {
  if (!rect) { widgetBounds = null; return }
  const left = Number(rect.left)
  const top = Number(rect.top)
  const right = Number(rect.right)
  const bottom = Number(rect.bottom)
  if (![left, top, right, bottom].every(Number.isFinite)) return
  if (right <= left || bottom <= top) return
  widgetBounds = { left, top, right, bottom }
})

ipcMain.on('renderer-log', (_event, message) => {
  logInfo('renderer: ' + String(message || '').slice(0, 800))
})

/* ------------------------------------------------------------------ */
/* 托盘                                                                */
/* ------------------------------------------------------------------ */

function createTray() {
  let image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'))
  if (image.isEmpty()) image = nativeImage.createFromPath(path.join(__dirname, 'assets', 'icon.png'))
  if (image.isEmpty()) {
    image = nativeImage.createEmpty()
  } else if (process.platform === 'win32') {
    image = image.resize({ width: 16, height: 16 })
  }
  tray = new Tray(image)
  tray.setToolTip(APP_NAME + ' · 拖动鲸鱼可放到桌面任意位置')
  refreshTrayMenu()
  tray.on('click', () => togglePet())
  tray.on('double-click', () => openDsh())
}

function refreshTrayMenu() {
  if (!tray) return
  const menu = Menu.buildFromTemplate([
    { label: (win && win.isVisible()) ? '隐藏小鲸鱼' : '显示小鲸鱼', click: () => togglePet() },
    { type: 'separator' },
    {
      label: '总在最前', type: 'checkbox', checked: alwaysOnTop,
      click: (item) => {
        alwaysOnTop = !!item.checked
        if (win && !win.isDestroyed()) win.setAlwaysOnTop(alwaysOnTop, 'screen-saver')
        writeState({ alwaysOnTop })
        refreshTrayMenu()
      },
    },
    { label: '刷新余额/挂件', click: () => { reloadPage(); showPet() } },
    {
      label: '全部点击穿透（紧急）', type: 'checkbox', checked: forcePassthrough,
      click: () => toggleForcePassthrough(),
    },
    { type: 'separator' },
    { label: '打开 DeepSeek Harness', click: () => openDsh() },
    { label: '打开挂件设置', click: () => { showPet(); win && win.webContents.executeJavaScript("document.querySelector('.dshwv-menu-btn')&&document.querySelector('.dshwv-menu-btn').click()", true).catch(() => {}) } },
    { type: 'separator' },
    {
      label: PLUGIN_MANAGED ? '隐藏（停用 DSH 插件可彻底退出）' : '退出',
      click: () => {
        if (PLUGIN_MANAGED) {
          if (!win || win.isDestroyed()) return
          win.hide()
          hidden = true
          writeState({ hidden })
          refreshTrayMenu()
          return
        }
        quitting = true
        app.quit()
      },
    },
  ])
  tray.setContextMenu(menu)
}

function toggleForcePassthrough() {
  forcePassthrough = !forcePassthrough
  if (forcePassthrough) {
    pointerDown = false
    if (dragSafetyTimer) { clearTimeout(dragSafetyTimer); dragSafetyTimer = null }
    setInteractive(false)
  }
  logInfo('forcePassthrough -> ' + forcePassthrough)
  refreshTrayMenu()
}

function togglePet() {
  if (!win || win.isDestroyed()) return
  if (win.isVisible()) {
    win.hide()
    hidden = true
  } else {
    win.showInactive()
    hidden = false
    startHitTimer()
  }
  writeState({ hidden })
  refreshTrayMenu()
}

function showPet() {
  if (!win || win.isDestroyed()) return
  if (!win.isVisible()) {
    win.showInactive()
    hidden = false
    writeState({ hidden: false })
    startHitTimer()
  }
  refreshTrayMenu()
}

function openDsh() {
  try {
    shell.openExternal('dsh://open').catch(() => openDshExe())
  } catch (err) {
    openDshExe()
  }
}

function openDshExe() {
  try {
    const candidates = [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
      'C:\\Program Files\\DeepSeek Harness\\DeepSeek Harness.exe',
    ]
    for (const file of candidates) {
      if (fs.existsSync(file)) { shell.openPath(file); return }
    }
    shell.openExternal('http://127.0.0.1:58093/')
  } catch (err) {
    logError(err)
  }
}

/* ------------------------------------------------------------------ */
/* 退出                                                                */
/* ------------------------------------------------------------------ */

app.on('before-quit', () => { quitting = true })
app.on('will-quit', () => {
  stopHitTimer()
  removeControlFile()
  try { fs.unlinkSync(quitRequestFile()) } catch (err) {}
  try { globalShortcut.unregisterAll() } catch (err) {}
  if (host) {
    const closing = host
    host = null
    closing.close().catch((err) => logError(err))
  }
  if (tray) { try { tray.destroy() } catch (err) {} tray = null }
})
app.on('window-all-closed', () => { if (!quitting) app.quit() })
