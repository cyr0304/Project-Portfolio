import path from 'node:path';
import { spawn } from 'node:child_process';
import { powershell } from './codex.mjs';

export class SleepGuard {
  constructor(root, { spawnImpl = spawn, log = () => {} } = {}) {
    this.root = root;
    this.spawnImpl = spawnImpl;
    this.log = log;
    this.child = null;
    this.active = false;
    this.required = false;
    this.error = null;
  }
  setRequired(required) {
    this.required = Boolean(required);
    if (!this.required) {
      this.active = false;
      this.error = null;
      // Closing stdin releases the request. Parent exit closes it as well.
      this.child?.stdin.end();
      return;
    }
    if (this.child) return;
    let child;
    try {
      child = this.spawnImpl(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(this.root, 'keep-awake.ps1')], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      this.error = '防睡眠启动失败，正在重试。';
      this.log('sleep_guard_failed', { code: error.code || 'spawn' });
      return;
    }
    this.child = child;
    let output = '', acknowledged = false;
    const startupTimer = setTimeout(() => {
      if (!acknowledged && this.child === child) {
        this.error = '防睡眠启动超时，正在重试。';
        child.kill();
      }
    }, 15000);
    startupTimer.unref();
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (!acknowledged && output.split(/\r?\n/).includes('ready')) {
        acknowledged = true;
        clearTimeout(startupTimer);
        if (this.child === child && this.required) {
          this.active = true;
          this.error = null;
          this.log('sleep_prevention_active');
        }
      }
      if (output.length > 4096) output = output.slice(-4096);
    });
    child.stderr.resume();
    child.on('error', error => {
      this.error = '防睡眠启动失败，正在重试。';
      this.log('sleep_guard_failed', { code: error.code || 'spawn' });
    });
    child.on('close', code => {
      clearTimeout(startupTimer);
      if (this.child !== child) return;
      this.child = null;
      this.active = false;
      if (this.required) this.error = '防睡眠连接中断，正在重试。';
      this.log('sleep_prevention_released', { code });
    });
  }
}
