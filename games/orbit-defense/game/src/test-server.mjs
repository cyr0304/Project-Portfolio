/**
 * Static file server + records API for local browser verification of the panel.
 *
 *   node src/test-server.mjs [port]
 *
 * Serves the plugin directory so src/test-host.html can iframe dist/solar-panel.html
 * from a real http origin (postMessage origins do not work from file://).
 *
 * Also exposes a small records API on the same origin:
 *   GET    /__solar/records   -> current public stats
 *   POST   /__solar/report    -> record a finished run (panel/harness report path)
 *   DELETE /__solar/records   -> reset records (dev convenience)
 *
 * The API writes the SAME records.json the installed plugin server uses
 * (data dir auto-discovered under ~/.zcode/cli/plugins/data/solar-system*,
 * overridable via SOLAR_SYSTEM_DATA_DIR), so browser play and ZCode play share
 * one scoreboard. The panel probes /__solar/records whenever it has no host
 * ("local web mode"); the harness host pages use the same endpoints.
 */
import { createServer } from "node:http";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port = Number(process.argv[2] ?? 8787);

// --- records (keep the merge logic in sync with src/server.mjs) --------------

const HISTORY_LIMIT = 10;
const MAX_BODY_BYTES = 16 * 1024;

/**
 * `${ZCODE_PLUGIN_DATA}` is substituted by the host for the installed plugin
 * server, so its value is not visible here; discover the per-plugin data
 * directory ZCode creates instead, and fall back to a plugin-local one when the
 * copy runs standalone (e.g. copied to another machine).
 */
async function resolveDataDir() {
  const override = process.env.SOLAR_SYSTEM_DATA_DIR;
  if (override && !override.includes("${")) return override;
  try {
    const base = path.join(os.homedir(), ".zcode", "cli", "plugins", "data");
    // Only accept THIS plugin's data directory: a bare "solar-system" prefix
    // would also match the sibling solar-system plugin and cross the two
    // scoreboards, so the name must start with "solar-system-plus".
    const hit = (await readdir(base)).find((name) => name.startsWith("solar-system-plus"));
    if (hit) return path.join(base, hit);
  } catch {
    // No ZCode install on this machine — use the local fallback below.
  }
  return path.join(root, "data");
}

const DATA_DIR = await resolveDataDir();
const STATS_FILE = path.join(DATA_DIR, "records.json");

const emptyStats = () => ({
  best: 0,
  bestCombo: 0,
  games: 0,
  totalDestroyed: 0,
  totalBosses: 0,
  totalScore: 0,
  averageScore: 0,
  lastPlayedAt: null,
  history: [],
});

function normalizeStats(raw) {
  const base = emptyStats();
  if (!raw || typeof raw !== "object") return base;
  const intOrZero = (value) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  const stats = {
    best: intOrZero(raw.best),
    bestCombo: intOrZero(raw.bestCombo),
    games: intOrZero(raw.games),
    totalDestroyed: intOrZero(raw.totalDestroyed),
    totalBosses: intOrZero(raw.totalBosses),
    totalScore: intOrZero(raw.totalScore),
    lastPlayedAt: typeof raw.lastPlayedAt === "string" ? raw.lastPlayedAt : null,
    history: Array.isArray(raw.history) ? raw.history.slice(0, HISTORY_LIMIT) : [],
  };
  stats.averageScore = stats.games > 0 ? Math.round(stats.totalScore / stats.games) : 0;
  return stats;
}

async function readStats() {
  try {
    const raw = await readFile(STATS_FILE, "utf8");
    return normalizeStats(JSON.parse(raw));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.log(`[test-server] records unreadable (${error.code ?? error.message}); starting empty`);
    }
    return emptyStats();
  }
}

async function writeStats(stats) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${STATS_FILE}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(stats, null, 2)}\n`, "utf8");
  await rename(tmp, STATS_FILE);
}

function publicStats(stats) {
  return {
    best: stats.best,
    bestCombo: stats.bestCombo,
    games: stats.games,
    totalDestroyed: stats.totalDestroyed,
    totalBosses: stats.totalBosses,
    totalScore: stats.totalScore,
    averageScore: stats.averageScore,
    lastPlayedAt: stats.lastPlayedAt,
  };
}

function toInt(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
}

async function reportGame(input) {
  const score = toInt(input?.score, null);
  if (score === null) throw new Error("score is required");
  const stats = await readStats();
  const isNewBest = score > stats.best;
  const combo = toInt(input?.maxCombo, 0);
  const bossKills = toInt(input?.bosses, 0);
  stats.best = Math.max(stats.best, score);
  stats.bestCombo = Math.max(stats.bestCombo, combo);
  stats.games += 1;
  stats.totalScore += score;
  stats.totalDestroyed += toInt(input.destroyed, 0);
  stats.totalBosses += bossKills;
  stats.averageScore = Math.round(stats.totalScore / stats.games);
  stats.lastPlayedAt = new Date().toISOString();
  stats.history = [
    {
      score,
      level: Math.max(1, toInt(input.level, 1)),
      destroyed: toInt(input.destroyed, 0),
      durationMs: toInt(input.durationMs, null),
      shieldsLeft: toInt(input.shieldsLeft, null),
      maxCombo: combo,
      bosses: bossKills,
      at: stats.lastPlayedAt,
    },
    ...stats.history,
  ].slice(0, HISTORY_LIMIT);
  await writeStats(stats);
  return { ...publicStats(stats), isNewBest };
}

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

async function serveRecordsApi(request, response, url) {
  try {
    if (url.pathname === "/__solar/records") {
      if (request.method === "GET") {
        sendJson(response, 200, publicStats(await readStats()));
        return;
      }
      if (request.method === "DELETE") {
        await rm(STATS_FILE, { force: true });
        console.log("[test-server] records reset");
        sendJson(response, 200, { ok: true, ...publicStats(emptyStats()) });
        return;
      }
      sendJson(response, 405, { error: "method not allowed" });
      return;
    }
    if (url.pathname === "/__solar/report") {
      if (request.method !== "POST") {
        sendJson(response, 405, { error: "method not allowed" });
        return;
      }
      // Require a JSON content type: cross-origin simple requests cannot use it,
      // so a random web page cannot write scores into the records file.
      if (!String(request.headers["content-type"] ?? "").includes("application/json")) {
        sendJson(response, 415, { error: "expected application/json" });
        return;
      }
      const body = JSON.parse(await readBody(request));
      const record = await reportGame(body);
      console.log(
        `[test-server] recorded score=${body.score} destroyed=${toInt(body.destroyed, 0)} -> ${STATS_FILE}`,
      );
      sendJson(response, 200, record);
      return;
    }
    sendJson(response, 404, { error: "not found" });
  } catch (error) {
    console.error("[test-server] records api error:", error.message);
    sendJson(response, 500, { error: error.message });
  }
}

// --- static files ------------------------------------------------------------

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith("/__solar/")) {
    await serveRecordsApi(request, response, url);
    return;
  }
  const target = path.join(root, path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, ""));
  if (!target.startsWith(root)) {
    response.writeHead(403).end("forbidden");
    return;
  }
  try {
    const body = await readFile(target);
    response.writeHead(200, {
      "content-type": TYPES[path.extname(target)] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end("not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`serving ${root}`);
  console.log(`  records  ${STATS_FILE}`);
  console.log(`  harness  http://127.0.0.1:${port}/src/test-host.html`);
  console.log(`  panel    http://127.0.0.1:${port}/dist/solar-panel.html`);
});
