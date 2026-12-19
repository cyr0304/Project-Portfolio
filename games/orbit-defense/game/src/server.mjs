#!/usr/bin/env node
/**
 * Solar-system PLUS panel — MCP server.
 *
 * Owns the committed game records (best score, best combo, games played, total
 * destroyed, bosses killed) in a JSON file inside the plugin data directory,
 * serves the self-contained canvas panel over MCP resources, and exposes the
 * small tool surface the model and the panel use to open the board and record
 * finished runs.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { readFile, rename, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_NAME = "solar-system-plus2";
const SERVER_VERSION = "0.5.0";
const PANEL_URI = "ui://solar-system-plus2/panel.html";
const SURFACE_ID = "game";

/** The built panel ships next to this file (dist/server.mjs + dist/solar-panel.html). */
const PANEL_FILE = fileURLToPath(new URL("./solar-panel.html", import.meta.url));
const PANEL_MAX_BYTES = 4 * 1024 * 1024;

const HISTORY_LIMIT = 10;

function log(...args) {
  // stdio transport: stdout is the wire, so diagnostics go to stderr only.
  console.error(`[${SERVER_NAME}]`, ...args);
}

/**
 * `${ZCODE_PLUGIN_DATA}` is substituted by the host; when the server runs
 * outside a plugin install (dev smoke tests) the literal token is absent and we
 * fall back to a temp directory so the server still works.
 */
function resolveDataDir() {
  const fromHost = process.env.SOLAR_SYSTEM_DATA_DIR;
  if (fromHost && !fromHost.includes("${")) return fromHost;
  return path.join(os.tmpdir(), "zcode-solar-system");
}

const DATA_DIR = resolveDataDir();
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
  const intOrZero = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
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
      log(`records file unreadable (${error.code ?? error.message}); starting from empty records`);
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

const StatsSchema = z.object({
  best: z.number().int().describe("Highest score across all finished games"),
  bestCombo: z.number().int().describe("Longest kill streak reached in any finished game"),
  games: z.number().int().describe("Number of finished games recorded"),
  totalDestroyed: z.number().int().describe("Asteroids destroyed across all games"),
  totalBosses: z.number().int().describe("Boss asteroids destroyed across all games"),
  totalScore: z.number().int().describe("Sum of all finished game scores"),
  averageScore: z.number().int().describe("Average score per finished game"),
  lastPlayedAt: z.string().nullable().describe("ISO timestamp of the last finished game"),
});

async function loadPanelHtml() {
  const bytes = await readFile(PANEL_FILE);
  if (bytes.byteLength > PANEL_MAX_BYTES) {
    throw new Error(
      `panel bundle is ${(bytes.byteLength / 1024 / 1024).toFixed(2)} MiB, above the 4 MiB resource limit`,
    );
  }
  return bytes.toString("utf8");
}

const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

// --- Tool: open the panel ---------------------------------------------------
registerAppTool(
  server,
  "open_solar_system",
  {
    title: "打开太阳系行星防御 PLUS 2",
    description:
      "打开「太阳系行星防御 PLUS 2」交互面板：八颗行星按各自周期绕太阳公转，小行星从外圈冲向太阳，" +
      "点击行星发射会自动追踪该行星附近的小行星，保护太阳。太阳本体就是玩家本人（秋游照，戴橙色帽子），" +
      "每颗行星武器不同（速射/双联/重炮/散射/环刃/冰晶/贯穿），连续击杀累积连击倍率，" +
      "击落小行星会掉落护盾/缓速/超载/耀斑/橙帽道具——橙帽会绕太阳把撞来的小行星弹回外圈，" +
      "每 20 次击杀吃一口零食回 1 点护盾；攒满可点击太阳引爆耀斑，每 5 级出现会持续放出小行星的首领。" +
      "返回已保存的历史战绩。面板是可交互的持久视图；当用户想看游戏、想玩、或询问太阳系小游戏时调用本工具。",
    inputSchema: z.object({}),
    outputSchema: StatsSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: PANEL_URI, surface: SURFACE_ID } },
  },
  async () => {
    const stats = publicStats(await readStats());
    return {
      content: [
        {
          type: "text",
          text:
            `太阳系面板已打开。历史战绩：最高 ${stats.best} 分（最高连击 ${stats.bestCombo}），` +
            `共 ${stats.games} 局，累计击落 ${stats.totalDestroyed} 颗小行星、${stats.totalBosses} 个首领。`,
        },
      ],
      structuredContent: stats,
    };
  },
);

// --- Tool: read records (model + panel) -------------------------------------
registerAppTool(
  server,
  "solar_system_records",
  {
    title: "查询太阳系小游戏战绩",
    description:
      "读取已保存的太阳系小游戏战绩：最高分、最高连击、总局数、累计击落小行星与首领数量、平均分和最近一次游戏时间。" +
      "当用户询问小游戏成绩、纪录或进度时调用。",
    inputSchema: z.object({}),
    outputSchema: StatsSchema,
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: PANEL_URI } },
  },
  async () => {
    const stats = publicStats(await readStats());
    return {
      content: [{ type: "text", text: JSON.stringify(stats, null, 2) }],
      structuredContent: stats,
    };
  },
);

// --- Tool: record a finished run (panel only) -------------------------------
registerAppTool(
  server,
  "solar_system_report",
  {
    title: "记录一局游戏结果",
    description: "由面板在游戏结束时调用，把本局分数与击落数量写入插件数据目录里的战绩文件。",
    inputSchema: z.object({
      score: z.number().int().min(0).describe("Score of the finished game"),
      level: z.number().int().min(1).describe("Level reached"),
      destroyed: z.number().int().min(0).describe("Asteroids destroyed in this game"),
      durationMs: z.number().int().min(0).optional().describe("Play time in milliseconds"),
      shieldsLeft: z.number().int().min(0).optional().describe("Shields remaining at the end"),
      maxCombo: z.number().int().min(0).optional().describe("Longest kill streak in this game"),
      bosses: z.number().int().min(0).optional().describe("Boss asteroids destroyed in this game"),
    }),
    outputSchema: StatsSchema.extend({ isNewBest: z.boolean() }),
    annotations: { readOnlyHint: false, openWorldHint: false },
    _meta: { ui: { resourceUri: PANEL_URI, visibility: ["app"] } },
  },
  async ({ score, level, destroyed, durationMs, shieldsLeft, maxCombo, bosses }) => {
    const stats = await readStats();
    const isNewBest = score > stats.best;
    const combo = maxCombo ?? 0;
    const bossKills = bosses ?? 0;

    stats.best = Math.max(stats.best, score);
    stats.bestCombo = Math.max(stats.bestCombo, combo);
    stats.games += 1;
    stats.totalScore += score;
    stats.totalDestroyed += destroyed;
    stats.totalBosses += bossKills;
    stats.averageScore = Math.round(stats.totalScore / stats.games);
    stats.lastPlayedAt = new Date().toISOString();
    stats.history = [
      {
        score,
        level,
        destroyed,
        durationMs: durationMs ?? null,
        shieldsLeft: shieldsLeft ?? null,
        maxCombo: combo,
        bosses: bossKills,
        at: stats.lastPlayedAt,
      },
      ...stats.history,
    ].slice(0, HISTORY_LIMIT);

    await writeStats(stats);
    log(`recorded game score=${score} level=${level} destroyed=${destroyed} combo=${combo} bosses=${bossKills}`);
    return {
      content: [
        {
          type: "text",
          text: isNewBest ? `新纪录：${score} 分！` : `本局 ${score} 分（最高 ${stats.best} 分）。`,
        },
      ],
      structuredContent: { ...publicStats(stats), isNewBest },
    };
  },
);

// --- Panel resource ---------------------------------------------------------
registerAppResource(
  server,
  "太阳系行星防御面板",
  PANEL_URI,
  {
    description: "Canvas 太阳系小游戏面板（自包含 HTML，无需外部资源）",
    _meta: { ui: { prefersBorder: false } },
  },
  async () => ({
    contents: [
      {
        uri: PANEL_URI,
        mimeType: RESOURCE_MIME_TYPE,
        text: await loadPanelHtml(),
      },
    ],
  }),
);

const transport = new StdioServerTransport();
await server.connect(transport);
log(`ready (panel: ${PANEL_FILE}, records: ${STATS_FILE})`);
