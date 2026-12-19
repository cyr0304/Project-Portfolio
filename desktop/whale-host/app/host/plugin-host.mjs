// 宿主半区适配器：把安装好的 dsh-whale-widget 宿主插件跑在一个最小化的伪 Cordis ctx 上，
// 由本进程内置的 HTTP 服务把它的 26 条 /dsh-whale/* 路由原样提供给 Electron 里的真实前端脚本。
//
// 这样桌面版用的就是**插件本身**（角色、泡泡、音效、面板、记账全部同一套代码、同一份
// $DSH_HOME 数据），而不是另写一套简化界面。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { pathToFileURL } from 'node:url'

const PROFILE_CANDIDATES = ['desktop', 'web', 'default']

function dshHome() {
  const env = process.env.DSH_HOME
  if (env && fs.existsSync(env)) return env
  return path.join(os.homedir(), '.dsh')
}

function packageOk(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'))
    if (pkg.name !== 'dsh-whale-widget') return false
    return fs.existsSync(path.join(dir, 'lib', 'index.js')) && fs.existsSync(path.join(dir, 'assets', 'whale-widget.js'))
  } catch (err) {
    return false
  }
}

export function findPluginDir(extraDirs = []) {
  const home = dshHome()
  const dirs = []
  for (const d of extraDirs) if (d) dirs.push(d)
  for (const profile of PROFILE_CANDIDATES) {
    dirs.push(path.join(home, 'profiles', profile, 'node_modules', 'dsh-whale-widget'))
  }
  try {
    const profilesDir = path.join(home, 'profiles')
    for (const name of fs.readdirSync(profilesDir)) {
      dirs.push(path.join(profilesDir, name, 'node_modules', 'dsh-whale-widget'))
    }
  } catch (err) {}
  dirs.push(path.join(home, 'node_modules', 'dsh-whale-widget'))
  const seen = new Set()
  const found = []
  for (const dir of dirs) {
    const real = path.resolve(dir)
    if (seen.has(real)) continue
    seen.add(real)
    if (packageOk(real)) found.push(real)
  }
  if (!found.length) return null
  // 多个 profile 都装了：取 package.json 最新的那个（用户实际在用的通常最后安装）
  found.sort((a, b) => mtime(path.join(b, 'package.json')) - mtime(path.join(a, 'package.json')))
  return found[0]
}

function mtime(file) {
  try { return fs.statSync(file).mtimeMs } catch (err) { return 0 }
}

/* ------------------------------------------------------------------ */
/* 凭据：优先读 DSH 的 .credentials.yaml 的 refs 段；面板里新加的 key    */
/* 只写入本应用自己的覆盖文件，不碰 DSH 的凭据库。                        */
/* ------------------------------------------------------------------ */

function parseRefs(text) {
  const refs = {}
  const lines = String(text || '').split(/\r?\n/)
  let inRefs = false
  for (const line of lines) {
    if (!inRefs && /^refs:\s*$/.test(line)) { inRefs = true; continue }
    if (inRefs) {
      if (/^\S/.test(line)) break
      const m = /^\s{2,}([^:\s][^:]*):\s*(.*)$/.exec(line)
      if (!m) continue
      let value = m[2].trim()
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1)
      }
      if (value) refs[m[1].trim()] = value
    }
  }
  return refs
}

function readCredentialRefs(home) {
  const out = {}
  try {
    const text = fs.readFileSync(path.join(home, '.credentials.yaml'), 'utf8')
    Object.assign(out, parseRefs(text))
  } catch (err) {}
  try {
    const local = path.join(home, 'whale-desktop-credentials.json')
    Object.assign(out, JSON.parse(fs.readFileSync(local, 'utf8')))
  } catch (err) {}
  return out
}

function writeLocalCredential(home, ref, value) {
  const file = path.join(home, 'whale-desktop-credentials.json')
  let data = {}
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (err) { data = {} }
  if (!data || typeof data !== 'object') data = {}
  if (value === null || value === undefined) delete data[ref]
  else data[ref] = String(value)
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
}

/* ------------------------------------------------------------------ */
/* HTTP 服务 + 伪 Cordis 宿主                                           */
/* ------------------------------------------------------------------ */

const MIME = {
  '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
}

function mimeOf(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
}

const PAGE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>小鲸鱼</title>
<style>
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent !important;
    overflow: hidden;
    -webkit-user-select: none; user-select: none;
  }
  /* 真实挂件只认 DSH 主聊天界面里的 composer；给一个不可见的替身让它完成启动判定，
     之后它只在 body 上挂自己的节点，不会碰这里。 */
  #root { display: none !important; }
</style>
</head>
<body>
<div id="root"><div data-composer-input="true" aria-hidden="true"></div><div data-composer-seat aria-hidden="true"></div></div>
<script src="/dsh-desktop/bridge.js"></script>
<script defer src="/dsh-whale/widget.js"></script>
</body>
</html>`

const BRIDGE_JS = `(function () {
  if (window.__whaleDesktopBridge) return
  window.__whaleDesktopBridge = true
  var api = window.desktopWhale || {}

  // 桌面版是独立 origin，localStorage 与 DSH 页面里那份不共享：
  // 首次启动时按 roles.json 选「最新创建的非默认角色」，并给一个离任务栏远一点的初始位置。
  // 必须在挂件脚本（defer）之前同步完成，挂件启动时才会用上 dshw-role / dshw-pos。
  try {
    if (!localStorage.getItem('dshw-role')) {
      var rolesXhr = new XMLHttpRequest()
      rolesXhr.open('GET', '/dsh-whale/roles.json', false)
      rolesXhr.send()
      var roleData = JSON.parse(rolesXhr.responseText || '{}')
      var roleList = (roleData && roleData.roles) || []
      var newest = null
      for (var ri = 0; ri < roleList.length; ri++) {
        var role = roleList[ri]
        if (!role || !role.id || role.id === 'default') continue
        if (!newest || Number(role.createdAt || 0) > Number(newest.createdAt || 0)) newest = role
      }
      if (newest) localStorage.setItem('dshw-role', newest.id)
    }
  } catch (err) {}
  try {
    if (!localStorage.getItem('dshw-pos')) {
      localStorage.setItem('dshw-pos', JSON.stringify({ v: 2, hAnchor: 'right', hDist: 32, vAnchor: 'bottom', vDist: 64 }))
    }
  } catch (err) {}

  function isInteractiveAt(x, y) {
    try {
      var el = document.elementFromPoint(x, y)
      if (!el) return false
      if (el === document.documentElement || el === document.body) return false
      var tag = String(el.tagName || '')
      if (tag === 'HTML' || tag === 'BODY') return false
      return true
    } catch (err) { return false }
  }

  if (api.onHitTest) {
    api.onHitTest(function (p) {
      var hit = isInteractiveAt(Number(p && p.x), Number(p && p.y))
      if (api.hitTestResult) api.hitTestResult(p && p.id, hit)
    })
  }

  // 光标一动就立刻判定（主进程每 60ms 的命中测试是兜底）。窗口处于穿透状态时
  // Electron 的 forward:true 仍会把 mousemove 送进来，所以贴到鲸鱼上的第一下就能及时接管。
  if (api.setInteractive) {
    var lastSent = null
    var moveTimer = 0
    var lastMove = null
    document.addEventListener('pointermove', function (e) {
      lastMove = { x: e.clientX, y: e.clientY }
      if (moveTimer) return
      moveTimer = setTimeout(function () {
        moveTimer = 0
        if (!lastMove) return
        var hit = isInteractiveAt(lastMove.x, lastMove.y)
        if (hit !== lastSent) {
          lastSent = hit
          api.setInteractive(hit)
        }
      }, 20)
    }, true)
  }

  // 拖动/按住时冻结点击穿透切换，避免拖出鲸鱼矩形的一瞬间窗口变成穿透、丢掉 pointerup。
  var locked = false
  function lock(v) {
    if (locked === !!v) return
    locked = !!v
    if (api.setPointerDown) api.setPointerDown(locked)
  }
  document.addEventListener('pointerdown', function (e) {
    try {
      var el = e.target
      if (el && el !== document.body && el !== document.documentElement) lock(true)
    } catch (err) {}
  }, true)
  function unlock() { lock(false); reportSoon() }
  document.addEventListener('pointerup', unlock, true)
  document.addEventListener('pointercancel', unlock, true)
  window.addEventListener('blur', unlock)
  document.addEventListener('visibilitychange', function () { if (document.hidden) unlock() })

  // 兜底：每 500ms 上报一次可见节点范围（主进程用来快速跳过远离鲸鱼的命中测试）
  function reportBounds() {
    try {
      var rects = []
      var root = document.querySelector('.dshwv-root')
      if (root) rects.push(root.getBoundingClientRect())
      var kids = document.body ? document.body.children : []
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i]
        var cls = String((el && el.className) || '')
        if (cls.indexOf('dshwv-') < 0) continue
        var cs = window.getComputedStyle(el)
        if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue
        rects.push(el.getBoundingClientRect())
      }
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
      for (var j = 0; j < rects.length; j++) {
        var r = rects[j]
        if (!r || r.width <= 0 || r.height <= 0) continue
        if (r.left < minX) minX = r.left
        if (r.top < minY) minY = r.top
        if (r.right > maxX) maxX = r.right
        if (r.bottom > maxY) maxY = r.bottom
      }
      if (minX !== Infinity && api.reportBounds) {
        api.reportBounds({ left: minX, top: minY, right: maxX, bottom: maxY })
      }
    } catch (err) {}
  }
  var reportTimer = null
  function reportSoon() {
    if (reportTimer) return
    reportTimer = setTimeout(function () { reportTimer = null; reportBounds() }, 60)
  }
  setInterval(reportBounds, 500)
  setTimeout(reportBounds, 300)
  try {
    // 气泡/菜单/设置面板出现或关闭、鲸鱼被拖动时，尽快更新“可交互范围”，
    // 让主进程的全屏穿透判断跟上（面板通常在挂件矩形之外）。
    new MutationObserver(reportSoon).observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']
    })
  } catch (err) {}

  window.addEventListener('error', function (e) {
    try { if (api.log) api.log('page error: ' + (e && (e.message || e.error && e.error.message))) } catch (err) {}
  })
  window.addEventListener('unhandledrejection', function (e) {
    try { if (api.log) api.log('page rejection: ' + (e && e.reason && (e.reason.stack || e.reason.message || e.reason))) } catch (err) {}
  })
})()`

export async function createWhaleHost({ port = 45910, log = () => {}, extraPluginDirs = [], controlToken = '', onQuit = null, startedAt = Date.now() } = {}) {
  const home = dshHome()
  const pluginDir = findPluginDir(extraPluginDirs)
  if (!pluginDir) throw new Error('找不到已安装的 dsh-whale-widget（在 $DSH_HOME/profiles/*/node_modules 下）')

  const routes = new Map()
  const disposers = []
  const status = { pluginDir, pluginVersion: null, routeCount: 0 }

  try {
    status.pluginVersion = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8')).version
  } catch (err) {}

  function credentialRefs() { return readCredentialRefs(home) }

  const ctx = {
    credentials: {
      async resolve(ref) {
        const key = String(ref || '')
        const refs = credentialRefs()
        const value = refs[key]
        if (!value) {
          const err = new Error('credential not found: ' + key)
          err.code = 'ENOENT'
          throw err
        }
        return { value }
      },
      async set(ref, value) {
        writeLocalCredential(home, String(ref), String(value))
        return { ok: true }
      },
      async delete(ref) {
        writeLocalCredential(home, String(ref), null)
        return { ok: true }
      },
    },
    webServer: {
      register(route) {
        if (!route || typeof route.path !== 'string' || typeof route.handler !== 'function') return () => {}
        routes.set(route.path, route)
        return () => { if (routes.get(route.path) === route) routes.delete(route.path) }
      },
      tapIndex() { return () => {} },
    },
    get(name) {
      // connection / deepseekAccount / sessionTitle：桌面独立进程里没有对应的宿主服务。
      // 插件对它们都做了「缺失即降级」处理（余额退回 API key 路）。
      void name
      return null
    },
    on() { return () => {} },
    effect(fn) {
      try {
        const dispose = fn()
        if (typeof dispose === 'function') disposers.push(dispose)
        return () => { try { if (typeof dispose === 'function') dispose() } catch (err) {} }
      } catch (err) { log('ctx.effect failed: ' + (err && err.stack || err)); return () => {} }
    },
    connection: null,
  }

  const root = {
    effect: ctx.effect,
    on() { return () => {} },
    inject(_deps, cb) {
      try { cb(ctx) } catch (err) { log('plugin inject failed: ' + (err && err.stack || err)) }
    },
  }

  const pluginUrl = pathToFileURL(path.join(pluginDir, 'lib', 'index.js')).href
  const mod = await import(pluginUrl)
  const plugin = mod && mod.default
  if (!plugin || typeof plugin.apply !== 'function') throw new Error('dsh-whale-widget 入口不是可用的 Cordis 插件')
  plugin.apply(root)
  status.routeCount = routes.size

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://' + (req.headers.host || '127.0.0.1'))
      req.__whalePath = url.pathname
      // —— 桌面版控制面（供 DSH 插件启停；需要随机 token）——
      if (url.pathname === '/dsh-desktop/status' || url.pathname === '/dsh-desktop/quit') {
        const token = String(req.headers['x-whale-token'] || '')
        if (!controlToken || token !== controlToken) {
          res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end(JSON.stringify({ ok: false, error: 'unauthorized' }))
          return
        }
        if (url.pathname === '/dsh-desktop/status') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
          res.end(JSON.stringify({
            ok: true, pid: process.pid, port: boundPort,
            url: 'http://127.0.0.1:' + boundPort + '/', startedAt,
          }))
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: 'POST required' }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(JSON.stringify({ ok: true }))
        setTimeout(() => {
          try { if (typeof onQuit === 'function') onQuit() } catch (err) { log('control quit failed: ' + (err && err.stack || err)) }
        }, 30)
        return
      }
      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(PAGE_HTML)
        return
      }
      if (url.pathname === '/dsh-desktop/bridge.js') {
        res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' })
        res.end(BRIDGE_JS)
        return
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      const route = routes.get(url.pathname)
      if (route) {
        await route.handler(req, res)
        return
      }
      // 插件本体资源（icon 等）兜底：只允许包内、只读
      const rel = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
      const file = path.resolve(pluginDir, rel)
      if (file.startsWith(pluginDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        const bytes = fs.readFileSync(file)
        res.writeHead(200, { 'content-type': mimeOf(file), 'content-length': String(bytes.length), 'cache-control': 'no-store' })
        res.end(bytes)
        return
      }
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
    } catch (err) {
      log('http handler failed: ' + (err && err.stack || err))
      try {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('internal error')
      } catch (err2) {}
    }
  })

  const listen = (p) => new Promise((resolve, reject) => {
    const onError = (err) => { server.removeListener('listening', onListening); reject(err) }
    const onListening = () => { server.removeListener('error', onError); resolve() }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(p, '127.0.0.1')
  })

  let boundPort = port
  let listening = false
  for (let i = 0; i < 20; i++) {
    try {
      await listen(port + i)
      boundPort = port + i
      listening = true
      break
    } catch (err) {
      if (!(err && err.code === 'EADDRINUSE')) throw err
    }
  }
  if (!listening) throw new Error('没有可用的本地端口（' + port + '-' + (port + 19) + '）')

  status.port = boundPort
  status.url = 'http://127.0.0.1:' + boundPort + '/'
  status.home = home
  log('whale host ready: ' + status.url + ' plugin=' + pluginDir + ' routes=' + status.routeCount)

  return {
    ...status,
    async close() {
      for (const d of disposers.reverse()) { try { d() } catch (err) {} }
      await new Promise((resolve) => {
        try { server.close(() => resolve()) } catch (err) { resolve() }
        setTimeout(resolve, 1500)
      })
    },
  }
}
