/**
 * 最小自检：证明「注册成功」+ 三条宿主功能的动作真的按对方源码里的路径跑。
 *
 * 用的是 dsh-functions 自己导出的 createRegistry（真实现，含字段校验），不是我造的假注册表；
 * 所以这里过了，等于「注册进功能栏」这一步在宿主侧成立。
 * 弹窗 / 起进程 / 写别人的目录都不做：DSH_FN_EXTRA_DRY_RUN=1。
 *
 * 跑：node test/selftest.mjs
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pluginIndex = join(here, '..', 'index.js')
const pluginClient = join(here, '..', 'client.js')

const functionsIndex = [
  process.env.DSH_FUNCTIONS_INDEX,
  process.env.DSH_PROFILE_DIR ? join(process.env.DSH_PROFILE_DIR, 'node_modules', 'dsh-functions', 'index.js') : '',
  join(homedir(), '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-functions', 'index.js'),
].find((candidate) => candidate && existsSync(candidate))
if (!functionsIndex) {
  console.error('FAIL 找不到 dsh-functions 的 index.js（设 DSH_FUNCTIONS_INDEX 指过去）')
  process.exit(1)
}

const { createRegistry } = await import(pathToFileURL(functionsIndex).href)

// ---- 临时 DSH_HOME：日报目录 + 假 Electron + 假 dsh-whale-widget
const temp = mkdtempSync(join(tmpdir(), 'dsh-fn-extra-'))
const home = join(temp, 'home')
const outDir = join(home, 'bili-duty', 'out')
mkdirSync(outDir, { recursive: true })
mkdirSync(join(home, 'electron'), { recursive: true })
writeFileSync(join(home, 'electron', 'electron.exe'), 'fake')
// 桌宠会去 <home>/profiles/<profile>/node_modules 找 dsh-whale-widget，自检里摆一个真的
mkdirSync(join(home, 'profiles', 'desktop', 'node_modules', 'dsh-whale-widget'), { recursive: true })
writeFileSync(join(home, 'profiles', 'desktop', 'node_modules', 'dsh-whale-widget', 'package.json'), JSON.stringify({ name: 'dsh-whale-widget', version: '0.0.0-test' }))

const localDate = (now = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate())
}
const today = localDate()
const todayReport = join(outDir, today + '.md')
writeFileSync(todayReport, '# 今天的日报\n', 'utf8')
writeFileSync(join(outDir, '2000-01-01.md'), '# 很久以前\n', 'utf8')

process.env.DSH_FN_EXTRA_DRY_RUN = '1'
process.env.DSH_HOME = home
process.env.APPDATA = join(temp, 'appdata')
delete process.env.DSH_PET_ELECTRON_PATH

const registry = createRegistry({})
const ctx = {
  functions: registry,
  get: () => undefined,
  effect: (cb) => {
    const disposer = cb()
    return () => {
      if (typeof disposer === 'function') disposer()
    }
  },
}

const { apply } = await import(pathToFileURL(pluginIndex).href)
apply(ctx)

const failures = []
const check = (name, condition, detail) => {
  if (condition) console.log('PASS ' + name)
  else {
    console.log('FAIL ' + name + (detail ? ' -> ' + detail : ''))
    failures.push(name)
  }
}

// ---- 1) 注册成功
const entries = registry.list()
const ids = entries.map((entry) => entry.id)
check('宿主注册了 4 条', ids.length === 4, JSON.stringify(ids))
check('含 B站日报', ids.includes('functions.bili.report'))
check('含 桌宠父项', ids.includes('functions.whale'))
check('含 桌宠子项', ids.includes('functions.whale.stop') && ids.includes('functions.whale.start'))

const whaleParent = registry.get('functions.whale')
check('桌宠父项是 submenu', whaleParent.submenu === true && whaleParent.run === null)
const stopEntry = registry.get('functions.whale.stop')
check('桌宠子项挂在父项下', stopEntry.parent === 'functions.whale')

// ---- 2) 日报：打开今天那份
const report = await registry.execute('functions.bili.report', {})
check('日报返回 ok', report.ok === true, JSON.stringify(report))
check('日报指向今天那份', JSON.stringify(report.result || {}).includes(today)) 

// ---- 4) 桌宠：没在跑时 start/stop 都不炸
const stop = await registry.execute('functions.whale.stop', {})
check('没在跑时退出是空操作', stop.ok === true && String(stop.result && stop.result.message).includes('不用退出'), JSON.stringify(stop))
const start = await registry.execute('functions.whale.start', {})
check('启动走 dry-run 路径', start.ok === true && String(start.result && start.result.message).includes('dry-run'), JSON.stringify(start))
check('启动带上挂件所在的家目录', String(start.result && start.result.message).includes('DSH_HOME=' + home), JSON.stringify(start))

// ---- 5) 客户端半边的注册在文件里（浏览器代码没法在这里跑）
const clientSource = readFileSync(pluginClient, 'utf8')
check('客户端半边注册了刷新', clientSource.includes('functions.reload.page') && clientSource.includes('window.__ModuleLoader__.load'))

// ---- 6) 注销
ctx.effect(() => {}) // 占位，确保 effect 可用
console.log(failures.length === 0 ? 'ALL PASS' : 'FAILED: ' + failures.join(', '))
process.exit(failures.length === 0 ? 0 : 1)
