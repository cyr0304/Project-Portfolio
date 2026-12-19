/**
 * dsh-functions-extra —— 把机器上已经装了、但没接进「功能」栏的几条一键动作接进来。
 *
 * 注册方式按 dsh-functions 的 README「五行加一条功能（宿主半边，推荐）」：
 *   export const inject = ['functions'] -> ctx.functions.register({ id, title, run })
 *
 * 每条的接口都**从对方源码里读出来的**，不是按名字猜的（证据见 README.md）：
 *   1) dsh-bili-scroll    日报落在 <DSH_HOME>/bili-duty/out/<YYYY-MM-DD>.md
 *   2) dsh-any-background 轮换池 <DSH_HOME>/.dsh-any-background-data/rotation/
 *   3) dsh-whale-desktop  control.json（端口 + token）与 /dsh-desktop/quit
 *
 * 约束（跟 dsh-functions 一样）：不 import 任何 Harness 包，只用 node: 内置 + ctx 上的服务。
 * 本包按 junction 装进 profile，按真实路径解析 —— 解析不到 profile 的 node_modules，
 * 所以 dsh-whale-desktop 的目录先按 DSH_PROFILE_DIR 找，找不到才试 require.resolve。
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'functions-extra'
export const inject = ['functions']

/** 自检用：不真的弹窗口 / 起进程 / 写别人的目录。 */
const dryRun = () => process.env.DSH_FN_EXTRA_DRY_RUN === '1'

// ------------------------------------------------------------------ 路径

/**
 * DSH 家目录下的某个路径。
 * ctx.get('dshHomePath') 是**函数**形态（dsh-bili-scroll 踩过这个坑，见它的 lib/state.mjs:30-35），
 * 拿不到就退回 DSH_HOME / ~/.dsh。
 */
function underDshHome(ctx, ...segments) {
  try {
    const service = ctx && typeof ctx.get === 'function' ? ctx.get('dshHomePath') : null
    if (typeof service === 'function') {
      const value = segments.length > 0 ? service(...segments) : service()
      if (typeof value === 'string' && value.length > 0) return value
    } else if (typeof service === 'string' && service.length > 0) {
      return join(service, ...segments)
    }
  } catch (error) {
    /* 拿不到就用下面的兜底 */
  }
  return join(process.env.DSH_HOME || join(homedir(), '.dsh'), ...segments)
}

/** 本地日期 YYYY-MM-DD（与 dsh-bili-scroll 的 dayKey 一致，见 lib/state.mjs:177-181）。 */
function dayKey(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}

// ------------------------------------------------------- 1) B站日报（dsh-bili-scroll）

function biliReports(outDir) {
  try {
    return readdirSync(outDir)
      .filter((file) => file.endsWith('.md'))
      .sort()
      .reverse()
  } catch (error) {
    return []
  }
}

function biliReport(ctx) {
  const outDir = underDshHome(ctx, 'bili-duty', 'out')
  const today = dayKey()
  const todayFile = join(outDir, today + '.md')
  if (existsSync(todayFile)) return { outDir, file: todayFile, day: today, isToday: true }
  const list = biliReports(outDir)
  if (list.length > 0) {
    const newest = list[0]
    return { outDir, file: join(outDir, newest), day: newest.replace(/[.]md$/, ''), isToday: false }
  }
  return { outDir, file: '', day: today, isToday: false }
}

/** 在资源管理器里定位/打开一个路径。失败不抛，返回 { ok, note | error }。 */
function reveal(target, select) {
  if (dryRun()) return { ok: true, note: '（自检 dry-run，没有真的弹窗口）' }
  const win = process.platform === 'win32'
  const opener = win
    ? join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe')
    : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const args = win ? (select ? ['/select,' + target] : [target]) : [select ? dirname(target) : target]
  try {
    const child = spawn(opener, args, { detached: true, stdio: 'ignore' })
    child.on('error', (error) => console.error('[functions-extra] 打开失败：', error && error.message))
    child.unref()
    return { ok: true, note: '' }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }
}

// ------------------------------------------------------------------ 小工具

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

// ------------------------------------------------- 3) 小鲸鱼桌宠（dsh-whale-desktop）

function whalePaths() {
  const appData = process.env.APPDATA || join(homedir(), 'AppData', 'Roaming')
  const dir = join(appData, 'dsh-whale-desktop')
  return {
    dir,
    control: join(dir, 'control.json'),
    quitRequest: join(dir, 'quit-request'),
    errorLog: join(dir, 'error.log'),
  }
}

function whaleControl() {
  try {
    const parsed = readJson(whalePaths().control)
    if (!parsed || !parsed.port || !parsed.token) return null
    return parsed
  } catch (error) {
    return null
  }
}

/** 跟对方自己的 controlRequest 同一个形状（index.js:84-102）：端口 + x-whale-token。 */
async function whaleFetch(control, pathname, method = 'GET', timeoutMs = 900) {
  if (!control) return { ok: false, error: 'no control' }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch('http://127.0.0.1:' + control.port + pathname, {
      method,
      headers: { 'x-whale-token': control.token },
      signal: controller.signal,
    })
    return { ok: response.ok, status: response.status }
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  } finally {
    clearTimeout(timer)
  }
}

async function whaleRunning() {
  const control = whaleControl()
  if (!control) return false
  return (await whaleFetch(control, '/dsh-desktop/status')).ok
}

/**
 * 桌宠 app 目录的候选列表。
 *
 * 2026-10-24 现场教训：宿主进程里**没有 DSH_PROFILE_DIR**，而 require.resolve 又按 junction 的真实路径
 * 解析（解析不到 profile 的 node_modules），于是两个候选全落空，点了只会回「找不到 app 目录」。
 * 所以第一顺位改成**扫家目录**：<home>/profiles/<profile>/node_modules/dsh-whale-desktop/app
 * —— 跟桌宠自己找 dsh-whale-widget 的写法一致（app/host/plugin-host.mjs:30-40）。
 * 家目录本身从 ctx.get('dshHomePath') 拿（那个在宿主里一定有）。
 */
function whaleAppCandidates(ctx) {
  const candidates = []
  try {
    for (const profile of readdirSync(join(underDshHome(ctx), 'profiles'))) {
      candidates.push(join(underDshHome(ctx), 'profiles', profile, 'node_modules', 'dsh-whale-desktop', 'app'))
    }
  } catch (error) {
    /* 没有 profiles 目录就走后面的候选 */
  }
  const profileDir = process.env.DSH_PROFILE_DIR
  if (typeof profileDir === 'string' && profileDir.length > 0) {
    candidates.push(join(profileDir, 'node_modules', 'dsh-whale-desktop', 'app'))
  }
  try {
    candidates.push(join(dirname(createRequire(import.meta.url).resolve('dsh-whale-desktop')), 'app'))
  } catch (error) {
    /* 解析不到就算了 */
  }
  return candidates
}

function whaleAppDir(ctx) {
  for (const dir of whaleAppCandidates(ctx)) {
    if (existsSync(join(dir, 'main.js'))) return dir
  }
  return ''
}

function whaleElectron(ctx) {
  const candidates = [
    process.env.DSH_PET_ELECTRON_PATH || '',
    underDshHome(ctx, 'electron', process.platform === 'win32' ? 'electron.exe' : 'electron'),
    underDshHome(ctx, 'electron', 'Electron.app', 'Contents', 'MacOS', 'Electron'),
  ]
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return ''
}

/** 退出：control.json 里那个端口 + token（放弃时留 quit-request 兜底文件）。 */
async function whaleStop() {
  const paths = whalePaths()
  const control = whaleControl()
  if (!control) return { ok: true, running: false, requested: false }
  try {
    mkdirSync(paths.dir, { recursive: true })
    writeFileSync(paths.quitRequest, new Date().toISOString(), 'utf8')
  } catch (error) {
    /* 兜底文件写不了不影响下面的 HTTP 请求 */
  }
  const quit = await whaleFetch(control, '/dsh-desktop/quit', 'POST')
  let alive = true
  for (let i = 0; i < 25; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200))
    alive = (await whaleFetch(control, '/dsh-desktop/status')).ok
    if (!alive) break
  }
  return { ok: !alive, running: alive, requested: true, quitOk: quit.ok, quitError: quit.error || '' }
}

/**
 * 拉起桌宠。
 *
 * 用的是 dsh-whale-desktop 自己启用时那条路（index.js:134-206）：<DSH_HOME>/electron/electron.exe + app/。
 * 比它多做了四件事，都是为了「拉了但没起来」能落到原因上：
 *   1. 清掉上一次退出留下的 quit-request（它自己不干净：app 看到这个文件就立刻退，见 main.js quit-request 监听）
 *   2. 剥掉宿主进程继承来的 ELECTRON_RUN_AS_NODE / NODE_OPTIONS / ELECTRON_NO_ATTACH_CONSOLE
 *   3. 显式给 DSH_HOME，且只给「确实装着 dsh-whale-widget 的那个家目录」
 *      （app/host/plugin-host.mjs:14-18,30-40 用它去 <home>/profiles/<profile>/node_modules 找挂件；
 *       指错地方就会弹「启动失败：找不到已安装的 dsh-whale-widget」）
 *   4. 起来不了时把 app 自己的 error.log 尾巴带回来，而不是只说「没等到应答」
 */
async function whaleStart(ctx) {
  const appDir = whaleAppDir(ctx)
  const electron = whaleElectron(ctx)
  if (appDir.length === 0) return { ok: false, error: '找不到 dsh-whale-desktop 的 app 目录（它可能没装）' }
  if (electron.length === 0) return { ok: false, error: '找不到 Electron：<DSH_HOME>/electron/electron.exe 不存在' }

  const paths = whalePaths()
  try {
    mkdirSync(paths.dir, { recursive: true })
    if (existsSync(paths.quitRequest)) removeIfExists(paths.quitRequest)
  } catch (error) {
    /* 删不掉就继续，下面起来不成会带上 error.log */
  }

  const homeWithWidget = whaleHomeWithWidget(ctx)
  if (dryRun()) {
    return { ok: true, note: '（自检 dry-run）会启动 ' + electron + ' ' + appDir + '，DSH_HOME=' + homeWithWidget, appDir, electron }
  }

  const env = { ...process.env }
  for (const key of ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS', 'ELECTRON_NO_ATTACH_CONSOLE']) delete env[key]
  env.DSH_WHALE_DESKTOP_PLUGIN = '1'
  if (homeWithWidget.length > 0) env.DSH_HOME = homeWithWidget

  try {
    const child = spawn(electron, [appDir], { cwd: appDir, env, detached: true, stdio: 'ignore', windowsHide: false })
    child.on('error', (error) => console.error('[functions-extra] 启动桌宠失败：', error && error.message))
    child.unref()
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) }
  }

  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (await whaleRunning()) return { ok: true, ready: true, appDir, electron, home: env.DSH_HOME || '' }
  }
  return { ok: true, ready: false, appDir, electron, home: env.DSH_HOME || '', appError: whaleErrorTail() }
}

/** app 自己的 error.log 最后一行（它启动失败会写这里，见 main.js:156-160）。 */
function whaleErrorTail() {
  try {
    const text = readFileSync(whalePaths().errorLog, 'utf8')
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0)
    const last = lines.length > 0 ? lines[lines.length - 1] : ''
    return last.trim().slice(0, 220)
  } catch (error) {
    return ''
  }
}

/**
 * 桌宠会去 <DSH_HOME>/profiles/<desktop|web|default|*>/node_modules/dsh-whale-widget 找挂件。
 * 这里挑一个**真的存在**的家目录给它，免得它把 home 猜错。
 */
function whaleHomeWithWidget(ctx) {
  const candidates = []
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.length > 0) candidates.push(fromEnv)
  candidates.push(underDshHome(ctx))
  for (const home of candidates) {
    const profiles = join(home, 'profiles')
    try {
      for (const profile of readdirSync(profiles)) {
        if (existsSync(join(profiles, profile, 'node_modules', 'dsh-whale-widget', 'package.json'))) return home
      }
    } catch (error) {
      /* 这个 home 没有 profiles，试下一个 */
    }
  }
  return ''
}

function removeIfExists(file) {
  try {
    unlinkSync(file)
  } catch (error) {
    /* 删不掉就算了 */
  }
}

// ------------------------------------------------------------------ 注册

export function apply(ctx) {
  const functions = ctx.functions
  if (!functions || typeof functions.register !== 'function') {
    throw new Error('dsh-functions-extra 需要 functions 服务（先装 dsh-functions）')
  }
  const disposers = []

  // 1) 看今天的 B站日报（宿主半边：读文件 + 让资源管理器定位它）
  disposers.push(functions.register({
    id: 'functions.bili.report',
    title: '看今天的B站日报',
    description: '打开 B站值班今天写的日报\n由 dsh-bili-scroll 的 out/ 目录提供',
    group: 'B站',
    order: 20,
    keywords: ['bili', '日报', 'b站'],
    async run() {
      const report = biliReport(ctx)
      if (report.file.length === 0) {
        return { message: '还没有日报：' + report.outDir + ' 里没有 .md（今天这一轮还没跑？）' }
      }
      const opened = reveal(report.file, true)
      if (!opened.ok) return { message: '找到日报但打不开：' + opened.error + ' ' + report.file }
      const head = report.isToday ? '今天的日报：' : '今天还没有日报，打开最近一份（' + report.day + '）：'
      return { message: head + report.file + opened.note }
    },
  }))

  // 2) 小鲸鱼桌宠：二级菜单（父项只是容器，见 dsh-functions 字段表的 submenu）
  disposers.push(functions.register({
    id: 'functions.whale',
    title: '小鲸鱼桌宠',
    description: '启动 / 退出桌面挂件\n由 dsh-whale-desktop 的 control.json 驱动',
    group: '系统',
    order: 30,
    submenu: true,
  }))

  disposers.push(functions.register({
    id: 'functions.whale.stop',
    title: '退出桌宠',
    parent: 'functions.whale',
    order: 10,
    async prepare(stage) {
      if (stage !== 0) return null
      const running = await whaleRunning()
      return {
        title: '退出小鲸鱼桌宠',
        message: running ? '桌宠正在运行，确认退出？' : '现在没检测到桌宠在跑，仍然要发一次退出请求？',
        detail: '走它自己写出的 control.json（端口 + token）请求退出，并留一个 quit-request 兜底文件；不会结束别的进程。',
        confirmText: running ? '退出' : '仍然执行',
        cancelText: '取消',
        danger: true,
      }
    },
    async run() {
      const result = await whaleStop()
      if (!result.requested) return { message: '没检测到桌宠在跑（没有 control.json），不用退出。' }
      if (result.ok) return { message: '桌宠已退出。' }
      return { message: '退出请求发了，但它还在应答（' + (result.quitError || 'status 还没停') + '）；看一眼桌面，还开着就重启 DSH 收掉它。' }
    },
  }))

  disposers.push(functions.register({
    id: 'functions.whale.start',
    title: '启动桌宠',
    parent: 'functions.whale',
    order: 20,
    async prepare(stage) {
      if (stage !== 0) return null
      const running = await whaleRunning()
      return {
        title: '启动小鲸鱼桌宠',
        message: running ? '小鲸鱼桌宠已经在跑了，点了不会重复启动。' : '现在没在跑，启动小鲸鱼桌宠？',
        detail: '用 <DSH_HOME>/electron 里的 Electron 拉起「小鲸鱼桌宠」的 app 目录（包名是 dsh-whale-desktop，不是另一个插件）。',
        confirmText: running ? '知道了' : '启动',
        cancelText: '取消',
      }
    },
    async run() {
      if (await whaleRunning()) return { message: '桌宠已经在跑了（control.json 的 status 有应答），没有重复启动。' }
      const result = await whaleStart(ctx)
      if (!result.ok) return { message: '没启动：' + result.error }
      if (result.note) return { message: result.note }
      if (result.ready) return { message: '小鲸鱼桌宠起来了（窗口标题「小鲸鱼」，进程 electron.exe）。' }
      const reason = result.appError ? '；它自己的 error.log 最后一行：' + result.appError : ''
      return {
        message:
          '进程拉起来了，但 10 秒内没等到 control.json 应答' + reason +
          '。启动参数：' + result.electron + ' ' + result.appDir + (result.home ? '（DSH_HOME=' + result.home + '）' : ''),
      }
    },
  }))

  ctx.effect(() => () => {
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch (error) {
        /* 注销失败不该让整个插件抛 */
      }
    }
  })
}
