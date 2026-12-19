// Runner for codex exec: reads prompt from a file (stdin "-"), streams JSONL to outFile.
// usage: node run-agent.mjs <codex.exe> <repo> <promptFile> <outFile> <errFile> [extraArgsJson] [sandbox]
// extraArgsJson: JSON array inserted before the trailing "-" (e.g. ["-i","a.png","-i","b.png"])
import { spawn } from "node:child_process";
import fs from "node:fs";

const [exe, repo, promptFile, outFile, errFile, extraJson, sandbox] = process.argv.slice(2);
let extra = [];
if (extraJson) {
  try {
    const raw = (fs.existsSync(extraJson) ? fs.readFileSync(extraJson, "utf8") : extraJson).replace(/^\uFEFF/, "");
    extra = JSON.parse(raw);
  } catch {
    console.error("bad extraArgsJson");
    process.exit(2);
  }
}
const mode = sandbox || "workspace-write";
const args = ["exec", "--skip-git-repo-check", "--sandbox", mode, "-C", repo, "--json", ...extra, "-"];
const fdIn = fs.openSync(promptFile, "r");
const fdOut = fs.openSync(outFile, "w");
const fdErr = fs.openSync(errFile, "w");
const child = spawn(exe, args, { stdio: [fdIn, fdOut, fdErr], windowsHide: true });
child.on("close", (code, signal) => {
  fs.writeFileSync(outFile + ".exit", String(code === null ? "signal:" + signal : code));
  process.exit(code === 0 ? 0 : 1);
});
