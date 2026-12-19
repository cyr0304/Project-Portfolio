#!/usr/bin/env node
/*
 * 「科技新闻简报」开机首触触发器
 *
 * 由 Windows 计划任务 ZCode-Boot-Brief 调用（登录时 + 06:00-23:00 每 10 分钟一次）。
 * ZCode 的自动化只有「定时」和「手动」两种触发方式，没有开机触发器；本脚本在 OS 层
 * 补上这个触发条件：当天还没有生成简报、且 ZCode 正在运行时，把对应的 automation
 * 的 next_run_at 置为当前时间，ZCode 调度器会在 20 秒内认领并执行（复用原有推送链路）。
 *
 * 当天简报已存在、或不在时间窗内、或 ZCode 没运行 —— 都只是几十毫秒的脚本开销，不产生模型调用。
 * 用法：node boot-trigger.cjs [--dry-run]
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CONFIG = {
  automationId: process.env.BRIEF_ID || 'not-configured',
  workspace: process.env.BRIEF_WORKSPACE || __dirname,
  dbPath: process.env.BRIEF_DATABASE || path.join(__dirname, 'example.sqlite'),
  zcodeExe: 'C:\\Program Files\\ZCode\\ZCode.exe',
  // 时间窗：只在 [06:00, 23:00) 之间触发，避免整夜开机的机器刚过零点就推
  activeFromHour: 6,
  activeToHour: 23,
  cooldownMinutes: 45,      // 两次触发请求的最小间隔，防止频繁重试
  maxAttemptsPerDay: 4,     // 当天最多请求几次（防跑失败后无限重试）
  startZCodeIfMissing: false, // 是否在 ZCode 未运行时自动拉起。true 才等于「开机自动推」
  zcodeStartWaitSeconds: 90,  // 自动拉起后等待调度器就绪的秒数
};

const DRY_RUN = process.argv.includes('--dry-run');
const logsDir = path.join(CONFIG.workspace, 'news-brief', 'logs');
const stateFile = path.join(logsDir, 'trigger-state.json');
const briefsDir = path.join(CONFIG.workspace, 'news-brief', 'briefs');

function log(msg) {
  const line = `[${new Date().toISOString()}] [pid:${process.pid}] ${msg}`;
  console.log(line);
  try {
    fs.mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, `trigger-${todayStr()}.log`);
    fs.appendFileSync(logFile, line + '\n', 'utf8');
  } catch { /* 日志失败不影响主流程 */ }
}

function todayStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function loadState() {
  try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return {}; }
}

function saveState(s) {
  try {
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(stateFile, JSON.stringify(s, null, 2), 'utf8');
  } catch (e) { log(`写状态文件失败：${e.message}`); }
}

function zcodeRunning() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq ZCode.exe', '/FO', 'CSV', '/NH'], {
      encoding: 'utf8', windowsHide: true, timeout: 20000,
    });
    return out.includes('ZCode.exe');
  } catch (e) {
    log(`查询进程失败（按未运行处理）：${e.message}`);
    return false;
  }
}

function startZCode() {
  try {
    log('ZCode 未运行，按配置尝试拉起');
    execFileSync('cmd', ['/c', 'start', '', CONFIG.zcodeExe], { windowsHide: true, timeout: 20000 });
    return true;
  } catch (e) {
    log(`拉起 ZCode 失败：${e.message}`);
    return false;
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function main() {
  const now = new Date();
  const today = todayStr(now);
  const briefFile = path.join(briefsDir, `${today}.md`);

  if (fs.existsSync(briefFile)) { log(`今天（${today}）的简报已存在，无需触发`); return; }

  const hour = now.getHours();
  if (hour < CONFIG.activeFromHour || hour >= CONFIG.activeToHour) {
    log(`当前 ${hour} 点不在触发时间窗 [${CONFIG.activeFromHour}:00, ${CONFIG.activeToHour}:00) 内，跳过`);
    return;
  }

  const state = loadState();
  if (state.date !== today) { state.date = today; state.attempts = 0; state.lastAttemptAt = 0; }
  const attempts = Number(state.attempts) || 0;
  if (attempts >= CONFIG.maxAttemptsPerDay) { log(`今天已请求 ${attempts} 次，达到上限，跳过`); return; }
  const since = Date.now() - (Number(state.lastAttemptAt) || 0);
  if (since < CONFIG.cooldownMinutes * 60000) {
    log(`距上次请求仅 ${Math.round(since / 60000)} 分钟（<${CONFIG.cooldownMinutes} 分钟），等待中`);
    return;
  }

  if (!fs.existsSync(CONFIG.dbPath)) { log(`找不到自动化数据库：${CONFIG.dbPath}`); return; }

  let running = zcodeRunning();
  if (!running && CONFIG.startZCodeIfMissing) {
    if (startZCode()) {
      const deadline = Date.now() + CONFIG.zcodeStartWaitSeconds * 1000;
      while (Date.now() < deadline) {
        if (zcodeRunning()) { running = true; break; }
        // 同步等待调度器起来；这是登录触发路径，等一会儿不影响任何交互
        sleepSync(3000);
      }
      if (!running) { log('等待 ZCode 启动超时，本次跳过'); return; }
      log('ZCode 已起来，继续触发');
    }
  }
  if (!running) { log('ZCode 未运行（本脚本不负责启动它），等下一次计划任务再试'); return; }

  if (DRY_RUN) { log('[dry-run] 条件满足，本应把 next_run_at 置为当前时间'); return; }

  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); }
  catch (e) { log(`当前 Node 不支持 node:sqlite，无法触发：${e.message}`); return; }

  let db;
  try {
    db = new DatabaseSync(CONFIG.dbPath);
    db.exec('PRAGMA busy_timeout = 8000;');
  } catch (e) { log(`打开数据库失败（可能被占用）：${e.message}`); return; }

  try {
    const row = db.prepare(
      'SELECT enabled, running, claimed_at, next_run_at, lifecycle_status FROM automations WHERE automation_id = ?'
    ).get(CONFIG.automationId);
    if (!row) { log(`数据库里找不到自动化 ${CONFIG.automationId}`); return; }
    if (!row.enabled) { log('该自动化当前是停用状态（enabled=0），不触发。要恢复请在 ZCode 里启用。'); return; }

    const claimedAgo = row.claimed_at ? Date.now() - Number(row.claimed_at) : Infinity;
    if (row.running && claimedAgo < CONFIG.cooldownMinutes * 60000) {
      log(`已有正在运行的简报任务（${Math.round(claimedAgo / 60000)} 分钟前认领），本轮跳过`);
      return;
    }

    const nowMs = Date.now();
    const res = db.prepare(
      `UPDATE automations
          SET next_run_at = ?, retry_at = NULL, running = 0, claimed_at = NULL,
              dispatch_status = 'idle', enabled = 1, lifecycle_status = 'active',
              updated_at = ?
        WHERE automation_id = ?`
    ).run(nowMs, nowMs, CONFIG.automationId);

    if (res.changes !== 1) { log(`更新生效行数异常：${res.changes}`); return; }

    state.attempts = attempts + 1;
    state.lastAttemptAt = nowMs;
    saveState(state);
    log(`已请求立即执行简报任务（当天第 ${state.attempts} 次请求，ZCode 将在 20 秒内认领）`);
  } catch (e) {
    log(`触发失败：${e.message}`);
  } finally {
    try { db.close(); } catch { /* ignore */ }
  }
}

main();
