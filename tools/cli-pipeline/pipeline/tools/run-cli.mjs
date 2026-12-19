// Generic CLI runner: avoids PowerShell Start-Process env bugs and hangs.
// usage: node run-cli.mjs <exe> <cwd> <outFile> <errFile> <timeoutSec> <arg>...
import { spawn } from "node:child_process";
import fs from "node:fs";

const [exe, cwd, outFile, errFile, timeoutSec, ...args] = process.argv.slice(2);
const secs = Number(timeoutSec) || 120;
const fdOut = fs.openSync(outFile, "w");
const fdErr = fs.openSync(errFile, "w");
const isBatch = /\.(cmd|bat)$/i.test(exe);
const quote = (s) => (/[\s"&|<>^()]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s);
const cmd = isBatch ? process.env.ComSpec || "cmd.exe" : exe;
const argv = isBatch
  ? ["/d", "/s", "/c", [`"${exe}"`, ...args.map(quote)].join(" ")]
  : args;
const child = spawn(cmd, argv, {
  cwd,
  stdio: ["ignore", fdOut, fdErr],
  windowsHide: true,
  windowsVerbatimArguments: isBatch,
});

let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  try { child.kill("SIGKILL"); } catch {}
}, secs * 1000);

child.on("close", (code, signal) => {
  clearTimeout(timer);
  const tag = timedOut ? "timeout:" + secs + "s" : (code === null ? "signal:" + signal : String(code));
  fs.writeFileSync(outFile + ".exit", tag);
  process.exit(code === 0 && !timedOut ? 0 : 1);
});
