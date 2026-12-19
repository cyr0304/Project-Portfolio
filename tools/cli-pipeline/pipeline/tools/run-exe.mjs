import { spawn } from "node:child_process";
import fs from "node:fs";
const [exe, argsJson, outFile, errFile, cwd, stdinFile, timeoutMs] = process.argv.slice(2);
const args = JSON.parse(fs.readFileSync(argsJson, "utf8"));
const fdOut = fs.openSync(outFile, "w");
const fdErr = fs.openSync(errFile, "w");
const stdio = [stdinFile && stdinFile !== "-" ? fs.openSync(stdinFile, "r") : "ignore", fdOut, fdErr];
const child = spawn(exe, args, { cwd, stdio, windowsHide: true });
let killed = false;
const timer = timeoutMs ? setTimeout(() => { killed = true; try { child.kill(); } catch {} }, Number(timeoutMs)) : null;
child.on("close", (code) => {
  if (timer) clearTimeout(timer);
  fs.writeFileSync(outFile + ".exit", String(code) + (killed ? " (timeout-killed)" : ""));
  process.exit(code === 0 ? 0 : 1);
});
