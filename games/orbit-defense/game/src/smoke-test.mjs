/**
 * End-to-end smoke test for the built plugin: spawns dist/server.mjs over stdio
 * with the real MCP client, exercises every tool and the panel resource,
 * syntax-checks the inlined panel script, and asserts the gameplay additions are
 * present in the shipped bundle.
 *
 *   node src/smoke-test.mjs
 */
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PANEL_URI = "ui://solar-system-plus2/panel.html";

let failures = 0;
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

// Keep the isolated smoke data inside the consolidated workspace. The desktop
// sandbox may virtualize the system temp directory for child processes.
const dataDir = await mkdtemp(path.join(root, ".solar-smoke-"));
const html = await readFile(path.join(root, "dist/solar-panel.html"), "utf8");

console.log("plugin manifest");
const manifest = JSON.parse(await readFile(path.join(root, ".zcode-plugin/plugin.json"), "utf8"));
const surface = manifest.ui?.surfaces?.[0];
const server = surface ? manifest.mcpServers?.[surface.server] : null;
check("manifest keeps the stable plugin identity", manifest.name === "solar-system-plus2");
check("manifest carries the navigation-edition version", manifest.version === "0.5.0");
check("panel surface points at a declared server", Boolean(surface && server));
check("panel surface resourceUri matches the served resource", surface?.resourceUri === PANEL_URI);
check("server command resolves to the built server", server?.args?.[0] === "${ZCODE_PLUGIN_ROOT}/dist/server.mjs");
const placeholders = [...JSON.stringify(manifest).matchAll(/\$\{[^}]+\}/g)].map((match) => match[0]);
check(
  "only documented placeholders are used",
  placeholders.length > 0 &&
    placeholders.every((token) => ["${ZCODE_PLUGIN_ROOT}", "${ZCODE_PROJECT_DIR}", "${ZCODE_PLUGIN_DATA}"].includes(token)),
  placeholders.join(" "),
);

console.log("panel bundle");
check("HTML declares the canvas stage", html.includes('<canvas id="stage"'));
check("HTML has no leftover build placeholders", !html.includes("__SCRIPT__") && !html.includes("__STYLES__"));
check(
  "HUD exposes combo, flare, buff and crisis-navigation controls",
  ["stat-combo", "stat-flare", "stat-buffs", "stat-threat", "btn-focus"].every((id) =>
    html.includes(`id="${id}"`),
  ),
);
check(
  "the built panel includes tactical focus and smart interception",
  ["战术聚焦", "危机导航", "Q 拦截 #1", "智能拦截头号威胁"].every((token) => html.includes(token)),
);
check(
  "all eight planet weapons are inlined",
  ["速射", "双联", "标准", "重炮", "散射", "环刃", "冰晶", "贯穿"].every((name) => html.includes(name)),
);
check(
  "enemy kinds, pickups and bosses are inlined",
  ["splitter", "armored", "comet", "boss", "overdrive", "flare"].every((token) => html.includes(token)),
);
const dataUris = html.match(/data:image\/jpeg;base64,/g) ?? [];
check(
  "the portrait and cap sprites are inlined as data URIs",
  dataUris.length >= 2,
  `${dataUris.length} data URI(s)`,
);
// The minifier binds the avatar's src to the inlined constant, so accept both a
// literal data URI and a `${constant}` interpolation — but never a file path.
const imgSources = [...html.matchAll(/<img[^>]*?\ssrc="([^"]*)"/g)].map((match) => match[1]);
check(
  "every embedded image is inlined",
  imgSources.length >= 1 && imgSources.every((src) => src.startsWith("data:") || /^\$\{[\w$]+\}$/.test(src)),
  imgSources.map((src) => src.slice(0, 26)).join(" | "),
);
check(
  "no external asset path leaked into the panel",
  !html.includes("assets/") && !html.includes(".jpg") && !html.includes(".png"),
);
check(
  "the sun is the player's own photo",
  html.includes("秋游") || html.includes("太阳本尊"),
);
check("the cap deflector is part of the loot table", html.includes("帽子反弹"));
check("the snack shield regen is inlined", html.includes("干饭回盾"));
check(
  "no auto-turret code leaked in from the sibling plugin",
  !html.includes("熊猫分身") && !html.includes("firePandaBolt"),
);

// A `</script>` sequence inside the inlined payload would terminate the tag early.
const scriptStart = html.indexOf("<script>") + "<script>".length;
const scriptEnd = html.lastIndexOf("</script>");
const inlineScript = html.slice(scriptStart, scriptEnd);
check("single inlined <script> block", scriptStart > 8 && scriptEnd > scriptStart);
check("payload contains no raw </script>", !inlineScript.includes("</script>"));

const scriptFile = path.join(dataDir, "panel-inline.js");
await writeFile(scriptFile, inlineScript, "utf8");
try {
  await execFileAsync(process.execPath, ["--check", scriptFile]);
  check("inlined panel script parses", true);
} catch (error) {
  check("inlined panel script parses", false, String(error.stderr || error.message).split("\n")[0]);
}

console.log("server over stdio");
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(root, "dist/server.mjs")],
  cwd: root,
  env: { ...process.env, SOLAR_SYSTEM_DATA_DIR: dataDir },
  stderr: "pipe",
});
const stderrChunks = [];
transport.stderr?.on("data", (chunk) => stderrChunks.push(chunk.toString()));

const client = new Client({ name: "solar-smoke", version: "0.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
check(
  "three tools registered",
  tools.length === 3 && ["open_solar_system", "solar_system_records", "solar_system_report"].every((name) => byName[name]),
  tools.map((tool) => tool.name).join(", "),
);
check(
  "open_solar_system targets the panel surface",
  byName.open_solar_system?._meta?.ui?.resourceUri === PANEL_URI &&
    byName.open_solar_system?._meta?.ui?.surface === "game",
);
check(
  "solar_system_records is model-visible with the panel resource",
  byName.solar_system_records?._meta?.ui?.resourceUri === PANEL_URI &&
    byName.solar_system_records?._meta?.ui?.visibility === undefined,
);
check(
  "solar_system_report is app-only",
  JSON.stringify(byName.solar_system_report?._meta?.ui?.visibility) === '["app"]',
  JSON.stringify(byName.solar_system_report?._meta?.ui),
);

const { resources } = await client.listResources();
const panelEntry = resources.find((resource) => resource.uri === PANEL_URI);
check("panel resource listed with the app MIME type", panelEntry?.mimeType === "text/html;profile=mcp-app", panelEntry?.mimeType);

const read = await client.readResource({ uri: PANEL_URI });
const content = read.contents[0];
check("panel resource content is HTML text", typeof content?.text === "string" && content.text.includes('<canvas id="stage"'));
check(
  "panel bundle stays under the 4 MiB resource limit",
  Buffer.byteLength(content?.text ?? "") < 4 * 1024 * 1024,
  `${(Buffer.byteLength(content?.text ?? "") / 1024).toFixed(1)} KiB`,
);

const empty = await client.callTool({ name: "solar_system_records", arguments: {} });
check(
  "fresh records start empty",
  empty.structuredContent?.best === 0 &&
    empty.structuredContent?.games === 0 &&
    empty.structuredContent?.bestCombo === 0 &&
    empty.structuredContent?.totalBosses === 0,
  JSON.stringify(empty.structuredContent),
);

const opened = await client.callTool({ name: "open_solar_system", arguments: {} });
check("open_solar_system returns records and text", typeof opened.structuredContent?.best === "number" && opened.content?.[0]?.text?.includes("太阳系面板已打开"));

const first = await client.callTool({
  name: "solar_system_report",
  arguments: { score: 340, level: 4, destroyed: 22, durationMs: 96_000, shieldsLeft: 0, maxCombo: 17, bosses: 1 },
});
check("first run is the new best", first.structuredContent?.isNewBest === true && first.structuredContent?.best === 340);
check(
  "combo and boss counts are recorded",
  first.structuredContent?.bestCombo === 17 && first.structuredContent?.totalBosses === 1,
  JSON.stringify(first.structuredContent),
);

const second = await client.callTool({
  name: "solar_system_report",
  arguments: { score: 120, level: 2, destroyed: 9, durationMs: 41_000, shieldsLeft: 0, maxCombo: 6, bosses: 0 },
});
check(
  "lower run keeps the record but counts the game",
  second.structuredContent?.isNewBest === false &&
    second.structuredContent?.best === 340 &&
    second.structuredContent?.games === 2 &&
    second.structuredContent?.totalDestroyed === 31,
  JSON.stringify(second.structuredContent),
);
check(
  "a shorter streak does not lower the best combo",
  second.structuredContent?.bestCombo === 17 && second.structuredContent?.totalBosses === 1,
  JSON.stringify(second.structuredContent),
);

// The extra fields are optional so an older panel build still reports cleanly.
const legacy = await client.callTool({
  name: "solar_system_report",
  arguments: { score: 10, level: 1, destroyed: 1 },
});
check(
  "reports without combo/boss fields still succeed",
  legacy.structuredContent?.games === 3 && legacy.structuredContent?.bestCombo === 17,
  JSON.stringify(legacy.structuredContent),
);

const reread = await client.callTool({ name: "solar_system_records", arguments: {} });
check("records persist across tool calls", reread.structuredContent?.best === 340 && reread.structuredContent?.averageScore === 157);

const stored = JSON.parse(await readFile(path.join(dataDir, "records.json"), "utf8"));
check(
  "records are committed to the plugin data directory",
  stored.best === 340 &&
    stored.bestCombo === 17 &&
    stored.totalBosses === 1 &&
    stored.history.length === 3 &&
    // history is newest-first: the legacy report has no combo, the first run has 17.
    stored.history[0].maxCombo === 0 &&
    stored.history[2].maxCombo === 17,
  JSON.stringify({ history: stored.history.map((run) => ({ score: run.score, maxCombo: run.maxCombo })) }),
);

await client.close();
check("server logged only to stderr", stderrChunks.join("").includes("solar-system"));
await rm(dataDir, { recursive: true, force: true });

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
