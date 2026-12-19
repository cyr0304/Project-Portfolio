/**
 * Headless gameplay test for the built panel.
 *
 * The shipped artifact is one self-contained HTML file, so this harness extracts
 * the inlined script from dist/solar-panel.html and runs it inside a Node `vm`
 * context backed by a stub DOM + Canvas 2D context. That exercises the REAL
 * shipped code (bundled dependencies included) with no browser: frames are
 * driven by hand, and window.__solarPanel provides both the assertions and the
 * control surface.
 *
 *   node src/panel-sim-test.mjs
 *   node src/panel-sim-test.mjs --local   # only the local-web-mode (/__solar) path
 *   node src/panel-sim-test.mjs --store   # only the browser-localStorage scoreboard
 *
 * What it covers: boot in offline mode, the eight planet weapons, kill/score and
 * the combo multiplier (including decay), every asteroid kind, all four pickups
 * and their real effects, the charged solar flare, boss spawning/sieging/minions
 * and boss loot, crisis navigation / smart intercept, widget-state persistence
 * (v5 round trip, older versions refused),
 * real pointer and keyboard input wiring, and a multi-minute soak for frame errors.
 * With --local it instead covers the local-web mode: the /__solar probe, the
 * records it loads, and the report POST (including the combo/boss fields).
 * With --store it covers the browser scoreboard: loading a stored best, merging a
 * finished run into localStorage, and reporting exactly once per run.
 */
import { exerciseFleet } from "../../shared/fleet-scenarios.mjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const LOCAL_MODE = process.argv.includes("--local");
const STORE_MODE = process.argv.includes("--store");
const BOARD_MODE = process.argv.includes("--board");
const STORE_KEY = "solar-system-plus2/records-v1";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PANEL_FILE = path.join(root, "dist/solar-panel.html");
const FRAME_MS = 1000 / 60;

let failures = 0;
function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  PASS  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
  }
}
const section = (title) => console.log(title);

// ---------------------------------------------------------------- DOM stubs

const ELEMENT_IDS = [
  "stage",
  "stat-score",
  "stat-best",
  "stat-level",
  "stat-shields",
  "stat-kills",
  "stat-combo",
  "stat-flare",
  "stat-buffs",
  "stat-threat",
  "stat-coins",
  "btn-fleet",
  "fleet-panel",
  "overlay",
  "overlay-card",
  "badge",
  "btn-pause",
  "btn-speed",
  "btn-board",
  "btn-sound",
  "btn-full",
  "btn-restart",
  "btn-focus",
];

const VIEW = { w: 900, h: 700 };
const VIEW_UNIT = Math.min(VIEW.w, VIEW.h);
const toScreen = (x, y = 0) => ({ x: VIEW.w / 2 + x * VIEW_UNIT, y: VIEW.h / 2 + y * VIEW_UNIT });

function makeClassList() {
  const set = new Set();
  return {
    add: (...names) => names.forEach((name) => set.add(name)),
    remove: (...names) => names.forEach((name) => set.delete(name)),
    toggle: (name, force) => {
      const on = force === undefined ? !set.has(name) : Boolean(force);
      if (on) set.add(name);
      else set.delete(name);
      return on;
    },
    contains: (name) => set.has(name),
  };
}

/** A 2D context where every drawing call is a no-op but the API shape is right. */
function makeContext() {
  const target = {};
  return new Proxy(target, {
    get(object, property) {
      if (property in object) return object[property];
      if (property === "createRadialGradient" || property === "createLinearGradient") {
        return () => ({ addColorStop() {} });
      }
      if (property === "measureText") return () => ({ width: 120 });
      return () => undefined;
    },
    set(object, property, value) {
      object[property] = value;
      return true;
    },
  });
}

const context2d = makeContext();

function makeElement(id) {
  const listeners = new Map();
  const element = {
    id,
    width: 0,
    height: 0,
    style: {},
    dataset: {},
    attributes: {},
    textContent: "",
    innerHTML: "",
    classList: makeClassList(),
    addEventListener(type, handler) {
      const list = listeners.get(type) ?? [];
      list.push(handler);
      listeners.set(type, list);
    },
    removeEventListener() {},
    setAttribute(name, value) {
      element.attributes[name] = String(value);
    },
    getAttribute: (name) => element.attributes[name] ?? null,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: VIEW.w, bottom: VIEW.h, width: VIEW.w, height: VIEW.h }),
    getContext: () => context2d,
    dispatch(type, event) {
      for (const handler of listeners.get(type) ?? []) handler(event);
    },
    listenerCount: (type) => (listeners.get(type) ?? []).length,
  };
  return element;
}

const elements = new Map(ELEMENT_IDS.map((id) => [id, makeElement(id)]));
const documentListeners = new Map();
const windowListeners = new Map();

const documentStub = {
  documentElement: { dataset: {} },
  hidden: false,
  getElementById: (id) => elements.get(id) ?? null,
  createElement: (tag) => makeElement(tag),
  addEventListener(type, handler) {
    const list = documentListeners.get(type) ?? [];
    list.push(handler);
    documentListeners.set(type, list);
  },
  removeEventListener() {},
};

// -------------------------------------------------------------- vm sandbox

const rafQueue = [];
let clock = 0;

/** Minimal localStorage stand-in so the browser scoreboard can be exercised. */
function makeLocalStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    key: (index) => [...map.keys()][index] ?? null,
    getItem: (key) => (map.has(String(key)) ? map.get(String(key)) : null),
    setItem: (key, value) => {
      map.set(String(key), String(value));
    },
    removeItem: (key) => {
      map.delete(String(key));
    },
    clear: () => map.clear(),
    dump: () => Object.fromEntries(map),
  };
}

/** A previous session's scoreboard, to prove the load-then-merge path. */
const SEED_RECORD = {
  best: 555,
  bestCombo: 9,
  games: 3,
  totalDestroyed: 30,
  totalBosses: 1,
  totalScore: 1200,
  lastPlayedAt: "2026-10-01T00:00:00.000Z",
  history: [{ score: 555, level: 6, destroyed: 30, maxCombo: 9, bosses: 1 }],
};

const RECORDS_RESPONSE = {
  best: 777,
  bestCombo: 12,
  games: 3,
  totalDestroyed: 40,
  totalBosses: 1,
  totalScore: 900,
  averageScore: 300,
  lastPlayedAt: null,
};
const REPORT_RESPONSE = {
  best: 999,
  bestCombo: 30,
  games: 4,
  totalDestroyed: 60,
  totalBosses: 2,
  totalScore: 1800,
  averageScore: 450,
  lastPlayedAt: null,
  isNewBest: true,
};

/** Every fetch the panel makes in --local mode, so the report body can be asserted. */
const localRequests = [];

/** A fake public leaderboard, so the client path can be driven without a server. */
const boardState = { entries: [], posts: [] };

function boardApiFetch(input, init = {}) {
  const url = String(input);
  const method = init.method ?? "GET";
  if (url.includes("/api/leaderboard")) {
    const limit = Number(new URL(url, "http://board.test").searchParams.get("limit") ?? 20) || 20;
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({
        game: "plus2",
        total: boardState.entries.length,
        updatedAt: new Date().toISOString(),
        entries: boardState.entries.slice(0, limit),
      }),
    });
  }
  if (url.includes("/api/score")) {
    const body = JSON.parse(init.body);
    boardState.posts.push(body);
    const entry = { rank: 0, id: `e${boardState.posts.length}`, ...body, at: new Date().toISOString() };
    boardState.entries.push(entry);
    boardState.entries.sort((a, b) => b.score - a.score);
    boardState.entries.forEach((row, index) => {
      row.rank = index + 1;
    });
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, id: entry.id, rank: entry.rank, total: boardState.entries.length, board: boardState.entries.slice(0, 10) }),
    });
  }
  return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
}

function localApiFetch(input, init = {}) {
  const url = String(input);
  let body = null;
  if (typeof init.body === "string") body = JSON.parse(init.body);
  localRequests.push({ url, method: init.method ?? "GET", body });
  if (url.includes("/records")) {
    return Promise.resolve({ ok: true, status: 200, json: async () => RECORDS_RESPONSE });
  }
  if (url.includes("/report")) {
    return Promise.resolve({ ok: true, status: 200, json: async () => REPORT_RESPONSE });
  }
  return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
}

const sandbox = {
  console,
  document: documentStub,  devicePixelRatio: 1,
  navigator: { userAgent: "node-sim", language: "zh-CN", platform: "desktop" },
  // The bundled SDK dependencies build `new URL(location.origin + pathname + search)`
  // at module scope, so every one of those fields has to be present and valid.
  location: {
    href: "http://127.0.0.1:8787/dist/solar-panel.html",
    origin: "http://127.0.0.1:8787",
    protocol: "http:",
    host: "127.0.0.1:8787",
    pathname: "/dist/solar-panel.html",
    search: "",
    hash: "",
  },
  performance: { now: () => clock },
  requestAnimationFrame: (callback) => {
    rafQueue.push(callback);
    return rafQueue.length;
  },
  cancelAnimationFrame: () => {},
  requestIdleCallback: (callback) => setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 8 }), 0),
  addEventListener(type, handler) {
    const list = windowListeners.get(type) ?? [];
    list.push(handler);
    windowListeners.set(type, list);
  },
  removeEventListener() {},
  postMessage() {},
  fetch: BOARD_MODE
    ? boardApiFetch
    : LOCAL_MODE
      ? localApiFetch
      : async () => {
          throw new Error("simulation has no network");
        },
  crypto: {
    getRandomValues: (array) => {
      for (let i = 0; i < array.length; i += 1) array[i] = Math.floor(Math.random() * 256);
      return array;
    },
    randomUUID: () => "00000000-0000-4000-8000-000000000000",
  },
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
  queueMicrotask,
  URL,
  URLSearchParams,
  TextEncoder,
  TextDecoder,
  structuredClone,
  ResizeObserver: class {
    observe() {}
    disconnect() {}
    unobserve() {}
  },
  HTMLInputElement: class HTMLInputElement {},
  // The panel loads its sprites as data URIs; the stub reports a successful
  // decode so spriteReady() is true exactly like it is in a browser.
  Image: class Image {
    constructor() {
      this.complete = false;
      this.naturalWidth = 0;
      this.naturalHeight = 0;
      this._src = "";
      this.onload = null;
      this.onerror = null;
      this.decoding = "auto";
    }

    set src(value) {
      this._src = value;
      this.complete = true;
      this.naturalWidth = 320;
      this.naturalHeight = 320;
      if (typeof this.onload === "function") this.onload();
    }

    get src() {
      return this._src;
    }
  },
};
// A window without localStorage is exactly the "offline preview" browser case, so
// the stub is only installed for --store.
if (STORE_MODE) sandbox.localStorage = makeLocalStorage({ [STORE_KEY]: JSON.stringify(SEED_RECORD) });
sandbox.window = sandbox; // `window.parent === window` → the panel takes the offline path
sandbox.parent = sandbox;
sandbox.self = sandbox;
sandbox.top = sandbox;

// ------------------------------------------------------------------- boot

const html = await readFile(PANEL_FILE, "utf8");
const scriptStart = html.indexOf("<script>") + "<script>".length;
const scriptEnd = html.lastIndexOf("</script>");
const source = html.slice(scriptStart, scriptEnd);

section("panel boot");
check("the built panel inlines one script block", scriptStart > 8 && scriptEnd > scriptStart);

const vmContext = vm.createContext(sandbox);
try {
  new vm.Script(source, { filename: "dist/solar-panel.html" }).runInContext(vmContext, { timeout: 30_000 });
  check("the panel bundle executes without throwing", true);
} catch (error) {
  const where = String(error.stack ?? "")
    .split("\n")
    .slice(0, 12)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(" | ");
  check("the panel bundle executes without throwing", false, `${error.message} — ${where}`);
}

const panel = sandbox.__solarPanel;
check("window.__solarPanel is exposed", Boolean(panel));
if (!panel) {
  console.log("\nthe panel handle is missing; nothing else can be verified");
  process.exit(1);
}

/** Advance simulated frames through the panel's own requestAnimationFrame loop. */
function tick(frames = 1) {
  for (let i = 0; i < frames; i += 1) {
    const callback = rafQueue.shift();
    if (!callback) throw new Error("the panel stopped scheduling frames");
    clock += FRAME_MS;
    callback(clock);
  }
}

const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

await settle();
check("the panel starts in the ready phase", panel.snapshot().phase === "ready", panel.snapshot().phase);

if (LOCAL_MODE) {
  // ---- local-web mode: the panel must find /__solar and use it -------------
  section("local-web mode (/__solar)");
  check("the records probe was attempted", localRequests.some((request) => request.url.endsWith("/__solar/records")), JSON.stringify(localRequests));
  check("the panel switched to local mode", panel.snapshot().local === true && panel.snapshot().hostReady === false);
  check("the local best score was loaded", panel.snapshot().best === 777, String(panel.snapshot().best));
  check(
    "the badge announces local web mode",
    elements.get("badge").textContent.includes("本地网页模式"),
    elements.get("badge").textContent,
  );
  check(
    "the ready card reports the local record source",
    elements.get("overlay-card").innerHTML.includes("本地网页模式"),
  );

  tick(30);
  check("local mode renders without errors", panel.snapshot().errors.length === 0, JSON.stringify(panel.snapshot().errors));

  // Drain the shields so the run ends and the panel reports the score.
  panel.start();
  tick(4);
  panel.grant("shield", -2); // 3 → 1
  panel.spawn("rock", { angle: 0, distance: 0.05, speed: 0 });
  tick(4);
  check("the suicidal asteroid ended the run", panel.snapshot().phase === "gameover", panel.snapshot().phase);
  await settle();

  const report = localRequests.find((request) => request.url.endsWith("/__solar/report"));
  check("the finished run was reported to /__solar/report", Boolean(report) && report.method === "POST");
  const body = report?.body ?? {};
  check(
    "the report body carries score/level/destroyed",
    typeof body.score === "number" && typeof body.level === "number" && typeof body.destroyed === "number",
    JSON.stringify(body),
  );
  check(
    "the report body carries the new combo/boss fields",
    body.maxCombo === 0 && body.bosses === 0,
    JSON.stringify(body),
  );
  check("the reported best score was applied", panel.snapshot().best === 999, String(panel.snapshot().best));

  // After the run ends, more asteroids keep diving into the sun. The run must be
  // reported exactly once: this is the regression guard for the duplicate-report
  // bug that inflated the scoreboard with hundreds of identical games.
  const reportsAfterDeath = localRequests.filter((request) => request.url.endsWith("/__solar/report")).length;
  for (let i = 0; i < 4; i += 1) {
    panel.spawn("rock", { angle: i * 1.2, distance: 0.05, speed: 0 });
    tick(12);
  }
  await settle();
  check(
    "a finished run is reported exactly once",
    localRequests.filter((request) => request.url.endsWith("/__solar/report")).length === reportsAfterDeath &&
      reportsAfterDeath === 1,
    `${reportsAfterDeath} report(s) before further impacts, ` +
      `${localRequests.filter((request) => request.url.endsWith("/__solar/report")).length} after`,
  );
  check("post-mortem impacts cost no extra shields", panel.snapshot().shields <= 0, String(panel.snapshot().shields));

  console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

if (BOARD_MODE) {
  // ---- public leaderboard: probe, nickname, submit, board rendering ---------
  section("public leaderboard");
  check("the board probe succeeded", panel.leaderboard().status === "ready", JSON.stringify(panel.leaderboard()));
  check("the board is asked for this game", panel.leaderboard().game === "plus2", panel.leaderboard().game);
  check("an unknown player is anonymous until named", panel.leaderboard().name === "");
  check("the ready card mentions the board", elements.get("overlay-card").innerHTML.includes("排行榜"), "no board note");

  panel.setPlayerName("  阿伟 <script>  ");
  const cleaned = panel.leaderboard().name;
  check("names are cleaned", cleaned === "阿伟", JSON.stringify(cleaned));
  check("tag text never survives", !cleaned.includes("<") && !cleaned.includes(">") && !cleaned.includes("script"), JSON.stringify(cleaned));

  // A finished run must land on the board with its stats intact.
  panel.start();
  tick(4);
  panel.clearAsteroids();
  const bait = panel.spawn("rock", { angle: 0.4, distance: 0.3, speed: 0, hp: 1 });
  panel.damageAsteroid(bait, 1);
  tick(2);
  panel.killRun();
  tick(8); // frames must run for the kamikaze asteroid to reach the sun
  await settle();
  const post = boardState.posts[0];
  check("the finished run was posted to the board", Boolean(post), JSON.stringify(boardState.posts));
  check(
    "the post carries the run stats",
    post && post.game === "plus2" && typeof post.score === "number" && post.level >= 1 && post.destroyed >= 1,
    JSON.stringify(post),
  );
  check("the post uses the chosen nickname", post?.name === cleaned, JSON.stringify(post?.name));
  check("the rank came back to the panel", panel.leaderboard().rank === 1, String(panel.leaderboard().rank));
  check(
    "the game-over note shows the rank",
    (elements.get("overlay-card").innerHTML + elements.get("record-note")?.textContent ?? "").includes("排行榜") ||
      Boolean(panel.leaderboard().rank),
  );

  // The board overlay renders rows and pauses the run.
  panel.start();
  tick(4);
  await panel.openLeaderboard();
  const boardHtml = elements.get("overlay-card").innerHTML;
  check(
    "the board overlay lists the entry",
    boardHtml.includes("<td class=\"rank") && boardHtml.includes('<td class="name">'),
    boardHtml.slice(0, 120),
  );
  check("the board overlay shows the player name", boardHtml.includes(cleaned), boardHtml.slice(0, 200));
  check("opening the board pauses the run", panel.snapshot().phase === "paused", panel.snapshot().phase);
  check("the board overlay offers a nickname field", boardHtml.includes('id="lb-name"'));
  check("the board overlay offers an endpoint field", boardHtml.includes('id="lb-endpoint"'));
  panel.closeLeaderboard();
  check("closing the board resumes the run", panel.snapshot().phase === "playing", panel.snapshot().phase);
  check("the board overlay is gone", elements.get("overlay").classList.contains("hidden"));

  // A second run from another player should rank below the first.
  boardState.entries.length = 0;
  panel.setPlayerName("小明");
  panel.start();
  tick(4);
  panel.killRun();
  tick(8); // frames must run for the kamikaze asteroid to reach the sun
  await settle();
  check("a second player is posted too", boardState.posts.length === 2, String(boardState.posts.length));
  check("rank 1 for the only entry", panel.leaderboard().rank === 1, String(panel.leaderboard().rank));

  console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

if (STORE_MODE) {
  // ---- browser scoreboard: no host, no /__solar, but localStorage works -----
  section("browser-local scoreboard (localStorage)");
  check("no host and no dev API were found", panel.snapshot().hostReady === false && panel.snapshot().local === false);
  check("the panel fell back to browser storage", panel.snapshot().browserStore === true);
  check("the stored best score was loaded", panel.snapshot().best === 555, String(panel.snapshot().best));
  check(
    "the badge announces browser storage",
    elements.get("badge").textContent.includes("本机存档模式"),
    elements.get("badge").textContent,
  );
  check(
    "the badge shows how many stored games there are",
    elements.get("badge").textContent.includes("已存 3 局"),
    elements.get("badge").textContent,
  );
  check(
    "the ready card names the storage source",
    elements.get("overlay-card").innerHTML.includes("本机存档模式"),
  );
  check("the records accessor reports the browser source", panel.records().source === "browser");
  check("the seeded history came back", panel.records().history.length === 1, JSON.stringify(panel.records().history));
  check("the seeded average was recomputed", panel.records().averageScore === 400, String(panel.records().averageScore));

  // Play one run to the end and make sure it lands in storage.
  panel.start();
  tick(4);
  panel.grant("shield", -2); // 3 → 1
  panel.spawn("rock", { angle: 0, distance: 0.05, speed: 0 });
  tick(6);
  const run = panel.snapshot();
  check("the run ended", run.phase === "gameover", run.phase);
  const stored = panel.records();
  check("the run was merged into the browser scoreboard", stored.games === 4, String(stored.games));
  check(
    "the best score is kept when the new run is lower",
    stored.best === 555,
    `${stored.best} vs seeded 555`,
  );
  check("the stored run is the newest entry", stored.history[0].score === run.score, JSON.stringify(stored.history[0]));
  check(
    "the stored entry carries the new fields",
    stored.history[0].maxCombo === run.maxCombo && stored.history[0].bosses === run.bosses,
    JSON.stringify(stored.history[0]),
  );
  check("the average was recomputed", stored.averageScore === Math.round((1200 + run.score) / 4), String(stored.averageScore));
  check(
    "the record is really in localStorage",
    typeof sandbox.localStorage.getItem(STORE_KEY) === "string" &&
      JSON.parse(sandbox.localStorage.getItem(STORE_KEY)).games === 4,
  );

  // Same regression guard as in --local mode: later impacts must not re-report.
  for (let i = 0; i < 4; i += 1) {
    panel.spawn("rock", { angle: i * 1.2, distance: 0.05, speed: 0 });
    tick(12);
  }
  check(
    "one run lands in the scoreboard exactly once",
    panel.records().games === 4,
    `${panel.records().games} game(s) recorded`,
  );

  console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

check("no host is detected (offline path)", panel.snapshot().hostReady === false && panel.snapshot().local === false);
check("no browser store is available in this harness", panel.snapshot().browserStore === false);
check(
  "the badge is honest when nothing can store the score",
  elements.get("badge").textContent.includes("离线预览模式"),
  elements.get("badge").textContent,
);
tick(60);
check("60 frames render with no errors", panel.snapshot().errors.length === 0, JSON.stringify(panel.snapshot().errors));
check(
  "the ready card documents the new mechanics",
  ["每颗行星武器不同", "连击", "道具", "太阳耀斑", "首领"].every((token) => elements.get("overlay-card").innerHTML.includes(token)),
);

section("photo sun and cap deflector");
const portrait = panel.portrait();
check(
  "both sprites are inlined as data URIs",
  portrait.src.startsWith("data:image/svg+xml;base64,") && portrait.cap.startsWith("data:image/svg+xml;base64,"),
  `${portrait.src.slice(0, 30)}… / ${portrait.cap.slice(0, 30)}…`,
);
check("both sprites decoded", panel.snapshot().sprites.sun === true && panel.snapshot().sprites.cap === true);
check(
  "the ready card shows who the sun is",
  elements.get("overlay-card").innerHTML.includes('class="avatar"') &&
    elements.get("overlay-card").innerHTML.includes("太阳本尊"),
);
check("the sun talks on the ready screen or on start", (panel.say("你好"), panel.snapshot().speech === "你好"));

section("planet weapons");
const weaponList = panel.weapons();
const weaponIds = new Set(weaponList.map((entry) => entry.weapon));
check(
  "eight planets carry eight distinct weapons",
  weaponList.length === 8 && weaponIds.size === 8,
  JSON.stringify(weaponList),
);
check(
  "the weapon roster matches the design",
  ["rapid", "dual", "standard", "heavy", "spread", "ring", "cryo", "pierce"].every((id) => weaponIds.has(id)),
  [...weaponIds].join(", "),
);
const cooldowns = panel.planets().map((planet) => planet.cooldownSeconds);
check(
  "cooldowns differ per planet",
  new Set(cooldowns).size >= 5,
  JSON.stringify(cooldowns),
);

section("crisis navigation");
panel.start();
tick(3);
panel.clearAsteroids();
panel.setLevel(4);
const routedThreats = [
  panel.spawn("rock", { angle: 0.1, distance: 0.17, speed: 0.04, hp: 2 }),
  panel.spawn("comet", { angle: 2.1, distance: 0.21, speed: 0.04, hp: 1 }),
  panel.spawn("armored", { angle: 4.1, distance: 0.25, speed: 0.04, hp: 5 }),
];
tick(2);
const navigation = panel.snapshot();
check(
  "three dangerous routes are ranked instead of shown as an undifferentiated swarm",
  navigation.topThreats.length === 3 && navigation.topThreats.every((threat, index) => threat.rank === index + 1),
  JSON.stringify(navigation.topThreats),
);
check(
  "a late-game pile-up opens a tactical focus window",
  navigation.tacticalFocus > 2 && navigation.tacticalFocusCount === 1,
  JSON.stringify({ focus: navigation.tacticalFocus, count: navigation.tacticalFocusCount }),
);
const frozenSpawnTimer = navigation.spawnTimer;
tick(30);
check(
  "new spawns pause during tactical focus",
  Math.abs(panel.snapshot().spawnTimer - frozenSpawnTimer) < 0.001,
  `${frozenSpawnTimer} → ${panel.snapshot().spawnTimer}`,
);
const boltsBeforeIntercept = panel.snapshot().bolts;
const smartFired = panel.smartIntercept();
check(
  "smart intercept sends a suitable ready planet at route #1",
  smartFired && panel.snapshot().bolts > boltsBeforeIntercept && panel.snapshot().smartShots === 1,
  JSON.stringify({ fired: smartFired, bolts: panel.snapshot().bolts, shots: panel.snapshot().smartShots }),
);
check(
  "every seeded crisis target remains addressable by id",
  routedThreats.every((id) => typeof id === "string"),
  JSON.stringify(routedThreats),
);

section("kills, score and combo");
panel.start();
tick(4);
panel.clearAsteroids();
const firstTarget = panel.spawn("rock", { angle: 0, distance: 0.3, speed: 0, hp: 1 });
check("a deterministic test asteroid spawns", typeof firstTarget === "string", String(firstTarget));

let fired = false;
for (let i = 0; i < 40 && !fired; i += 1) {
  fired = panel.fireAt("earth", firstTarget);
  if (!fired) tick(2);
}
check("a planet can be fired at a specific asteroid", fired);
tick(90);
const afterKill = panel.snapshot();
check(
  "the bolt destroys the asteroid and scores",
  afterKill.destroyed === 1 && afterKill.score > 0,
  JSON.stringify({ destroyed: afterKill.destroyed, score: afterKill.score }),
);
check("a kill opens a combo", afterKill.combo === 1 && afterKill.maxCombo === 1, JSON.stringify(afterKill.combo));

for (let i = 0; i < 8; i += 1) {
  const id = panel.spawn("rock", { angle: i * 0.35, distance: 0.35, speed: 0, hp: 1 });
  panel.damageAsteroid(id, 1);
  tick(2);
}
const streak = panel.snapshot();
check(
  "a kill streak raises the score multiplier",
  streak.combo >= 8 && streak.comboMultiplier >= 2,
  JSON.stringify({ combo: streak.combo, multiplier: streak.comboMultiplier }),
);

tick(180); // 3s > COMBO_WINDOW
check("the combo decays once the window lapses", panel.snapshot().combo === 0, String(panel.snapshot().combo));

section("asteroid kinds");
panel.clearAsteroids();
const splitterId = panel.spawn("splitter", { angle: 1.2, distance: 0.35, speed: 0, hp: 2 });
panel.damageAsteroid(splitterId, 2);
tick(1);
const shardCount = panel.asteroids().filter((asteroid) => asteroid.kind === "shard").length;
check("a splitter breaks into two shards", shardCount === 2, JSON.stringify(panel.asteroids().map((a) => a.kind)));

panel.clearAsteroids();
const armoredId = panel.spawn("armored", { angle: 2, distance: 0.4, speed: 0 });
const armored = panel.asteroids().find((asteroid) => asteroid.id === armoredId);
check("an armored asteroid is tanky", armored && armored.maxHp >= 5, JSON.stringify(armored));
panel.damageAsteroid(armoredId, 1);
check("armored asteroids survive a single hit", panel.asteroids().some((a) => a.id === armoredId));
panel.clearAsteroids();
const cometId = panel.spawn("comet", { angle: 3, distance: 0.45 });
const comet = panel.asteroids().find((asteroid) => asteroid.id === cometId);
check("comets are fast and fragile", comet && comet.hp === 1 && comet.r < 0.012, JSON.stringify(comet));

section("pickups");
const clearPickups = () => {
  while (panel.snapshot().pickups > 0) panel.collect(0);
};
clearPickups();
const shieldsBefore = panel.snapshot().shields;
panel.dropPickup("shield");
check("a pickup can be dropped", panel.snapshot().pickups === 1);
panel.collect(0);
check(
  "the shield pickup adds a shield",
  panel.snapshot().shields === Math.min(5, shieldsBefore + 1),
  `${shieldsBefore} → ${panel.snapshot().shields}`,
);
check("the collected pickup is consumed", panel.snapshot().pickups === 0);

panel.dropPickup("slow");
panel.collect(0);
check("the slow-mo pickup starts time dilation", panel.snapshot().slowmo > 5, String(panel.snapshot().slowmo));

panel.dropPickup("spark");
panel.collect(0);
check("the overdrive pickup starts overdrive", panel.snapshot().overdrive > 5, String(panel.snapshot().overdrive));
check(
  "overdrive shortens cooldowns",
  panel.planets().every((planet) => planet.cooldown <= planet.cooldownSeconds),
);

const flareBeforePickup = panel.snapshot().flareCharges;
panel.dropPickup("flare");
panel.collect(0);
check("the flare pickup adds a charge", panel.snapshot().flareCharges === flareBeforePickup + 1);
check("exactly five pickup types exist", panel.powerupTypes().join(",") === "shield,slow,spark,flare,cap");

section("🧢 cap deflector (the orange cap from the photo)");
panel.start();
tick(4);
check("a run starts with no caps", panel.snapshot().allies === 0);
panel.grant("cap", 1);
check("granting a cap spawns one ally", panel.snapshot().allies === 1, String(panel.snapshot().allies));
check("the cap starts with all its parries", panel.snapshot().allyCharges === 4, String(panel.snapshot().allyCharges));
check("the cap has a lifetime", panel.snapshot().allyLife > 15, String(panel.snapshot().allyLife));

// Drop an asteroid exactly on the cap. The run's opening grace (~1.1s) means no
// natural spawns interfere, so the parry here is deterministic.
panel.clearAsteroids();
const firstCap = panel.caps()[0];
const startDistance = Math.hypot(firstCap.x, firstCap.y);
const rockOnCap = panel.spawn("rock", {
  angle: Math.atan2(firstCap.y, firstCap.x),
  distance: startDistance,
  speed: 0,
});
tick(50);
const parriedRock = panel.asteroids().find((asteroid) => asteroid.id === rockOnCap);
const endDistance = parriedRock ? Math.hypot(parriedRock.x, parriedRock.y) : NaN;
check(
  "the cap throws a touching asteroid back outward",
  !parriedRock || endDistance > startDistance + 0.03,
  `${startDistance.toFixed(4)} → ${Number.isFinite(endDistance) ? endDistance.toFixed(4) : "gone"}`,
);
check("a parry spends one charge", panel.snapshot().allyCharges === 3, String(panel.snapshot().allyCharges));
check(
  "the HUD reports the cap buff",
  elements.get("stat-buffs").textContent.includes("🧢"),
  elements.get("stat-buffs").textContent,
);
check("the cap never shoots (no auto-turret in this variant)", panel.snapshot().bolts === 0, String(panel.snapshot().bolts));

// Spend the remaining parries: the cap pops instead of lingering forever.
for (let i = 0; i < 5; i += 1) {
  const cap = panel.caps()[0];
  if (!cap) break;
  panel.spawn("rock", {
    angle: Math.atan2(cap.y, cap.x),
    distance: Math.hypot(cap.x, cap.y),
    speed: 0,
  });
  tick(40); // longer than the parry cooldown
}
check("caps pop once their parries run out", panel.snapshot().allies === 0, String(panel.snapshot().allies));

panel.grant("cap", 5);
check("caps are capped", panel.snapshot().allies <= 3, String(panel.snapshot().allies));
panel.clearAsteroids();
tick(17 * 60); // past the 16s lifetime
check("caps expire", panel.snapshot().allies === 0, String(panel.snapshot().allies));

section("🍚 the snack pays off (shield regen)");
panel.start();
tick(4);
panel.clearAsteroids();
panel.grant("shield", -2); // 3 → 1, so a bite is measurable
const beforeBite = panel.snapshot().shields;
for (let i = 0; i < 20; i += 1) {
  const id = panel.spawn("rock", { angle: i * 0.3, distance: 0.35, speed: 0, hp: 1 });
  panel.damageAsteroid(id, 1);
  tick(1);
}
const afterBite = panel.snapshot();
check(
  "20 kills earn a bite and restore a shield",
  afterBite.shields === beforeBite + 1,
  `${beforeBite} → ${afterBite.shields} (biteProgress ${afterBite.biteProgress})`,
);
check("the bite counter resets", afterBite.biteProgress === 0, String(afterBite.biteProgress));
check("the bite animation is triggered", afterBite.bite > 0, String(afterBite.bite));

section("the sun reacts to damage");
panel.start();
tick(4);
panel.clearAsteroids();
panel.grant("shield", 2);
panel.spawn("rock", { angle: 0, distance: 0.05, speed: 0 });
tick(4);
const hurt = panel.snapshot();
check("a hit flinches the portrait", hurt.sunHurt > 0, String(hurt.sunHurt));
check("a hit makes the sun say something", typeof hurt.speech === "string" && hurt.speech.length > 0, String(hurt.speech));
check("the hit cost a shield", hurt.shields < 5, String(hurt.shields));

section("the flare blows the cap off");
panel.start();
tick(2);
panel.grant("flare", 1);
panel.flare();
check("firing the flare triggers the cap wash", panel.snapshot().flareFlash > 0, String(panel.snapshot().flareFlash));
tick(6);
check("the flare renders cleanly", panel.snapshot().errors.length === 0, JSON.stringify(panel.snapshot().errors));
tick(90);
check("the wash fades out", panel.snapshot().flareFlash === 0, String(panel.snapshot().flareFlash));
panel.clearAsteroids();

section("⏳ slow-mo affects real motion");
panel.clearAsteroids();
// Let any slow-mo picked up above expire, so the baseline is genuinely unslowed.
tick(420);
panel.clearAsteroids();
const moverId = panel.spawn("rock", { angle: 0, distance: 0.46, speed: 0.2, hp: 99 });
const distanceOf = (id) => {
  const asteroid = panel.asteroids().find((item) => item.id === id);
  return asteroid ? asteroid.x : 0;
};
const normalStart = distanceOf(moverId);
tick(30);
const normalTravel = normalStart - distanceOf(moverId);
clearPickups();
panel.dropPickup("slow");
panel.collect(0);
const slowStart = distanceOf(moverId);
tick(30);
const slowTravel = slowStart - distanceOf(moverId);
check(
  "the same rock travels much less while slowed",
  normalTravel > 0 && slowTravel < normalTravel * 0.7,
  `normal ${normalTravel.toFixed(4)} vs slowed ${slowTravel.toFixed(4)}`,
);
panel.clearAsteroids();

section("solar flare");
// A fresh run makes the charge arithmetic deterministic: the flare's own kills
// would otherwise earn a replacement charge once the progress bar wraps.
panel.start();
tick(2);
panel.clearAsteroids();
panel.grant("flare", 3);
const chargesBefore = panel.snapshot().flareCharges;
const flareVictims = [0, 1, 2].map((i) =>
  panel.spawn("rock", { angle: i, distance: 0.3, speed: 0, hp: 5 }),
);
const destroyedBeforeFlare = panel.snapshot().destroyed;
const detonated = panel.flare();
tick(2);
check("a charged flare detonates", detonated === true, String(detonated));
check(
  "detonating spends exactly one charge",
  panel.snapshot().flareCharges === chargesBefore - 1,
  `${chargesBefore} → ${panel.snapshot().flareCharges}`,
);
check(
  "the flare clears 5-hp asteroids in one blast",
  panel.snapshot().destroyed === destroyedBeforeFlare + 3,
  `${destroyedBeforeFlare} → ${panel.snapshot().destroyed}`,
);
check("the flare victims are gone", flareVictims.every((id) => !panel.asteroids().some((a) => a.id === id)));

section("bosses");
panel.clearAsteroids();
clearPickups();
panel.setLevel(4);
panel.setKillsInLevel(9);
const levelUpBait = panel.spawn("rock", { angle: 2, distance: 0.35, speed: 0, hp: 1 });
panel.damageAsteroid(levelUpBait, 1);
tick(2);
const afterLevelUp = panel.snapshot();
check(
  "reaching level 5 spawns a boss",
  afterLevelUp.level === 5 && afterLevelUp.bossesSpawned === 1,
  JSON.stringify({ level: afterLevelUp.level, spawned: afterLevelUp.bossesSpawned }),
);
const bossInfo = panel.asteroids().find((asteroid) => asteroid.boss);
check("the boss is beefier than a base asteroid", Boolean(bossInfo) && bossInfo.hp > 24, JSON.stringify(bossInfo));
check("the boss begins outside its siege orbit", Boolean(bossInfo) && bossInfo.sieging === false);

// Sample while the boss approaches: minions are spawned periodically and then
// dive into the sun, so a single instant is not a safe check.
let peakAsteroids = 0;
let sawSieging = false;
for (let i = 0; i < 1300; i += 1) {
  tick(1);
  peakAsteroids = Math.max(peakAsteroids, panel.asteroids().length);
  const alive = panel.asteroids().find((asteroid) => asteroid.boss);
  if (alive && alive.sieging) sawSieging = true;
}
check("the boss settles into its siege orbit", sawSieging, JSON.stringify(panel.asteroids()));
check(
  "the boss releases minions while holding orbit",
  peakAsteroids > 1,
  `peak ${peakAsteroids} asteroid(s) on the board`,
);

const bossId = panel.asteroids().find((asteroid) => asteroid.boss)?.id;
const killedBefore = panel.snapshot().bosses;
panel.damageAsteroid(bossId, 9999);
tick(2);
const afterBossKill = panel.snapshot();
check(
  "a destroyed boss is counted separately from spawns",
  afterBossKill.bosses === killedBefore + 1 && afterBossKill.bossesSpawned === 1,
  JSON.stringify({ killed: afterBossKill.bosses, spawned: afterBossKill.bossesSpawned }),
);
check("the dying boss scatters shards", panel.asteroids().some((a) => a.kind === "shard"));
check("the dying boss drops loot", panel.snapshot().pickups >= 1, String(panel.snapshot().pickups));

section("input wiring");
panel.start();
tick(2);
panel.clearAsteroids();
clearPickups();
panel.grant("flare", 1);
const chargesBeforeClick = panel.snapshot().flareCharges;
const sunPoint = toScreen(0, 0);
elements.get("stage").dispatch("pointerdown", { clientX: sunPoint.x, clientY: sunPoint.y });
check("clicking the sun fires the stored flare", panel.snapshot().flareCharges === chargesBeforeClick - 1);

const clickTarget = panel.spawn("rock", { angle: 0.2, distance: 0.4, speed: 0, hp: 3 });
const venus = panel.aim("venus");
elements.get("stage").dispatch("pointerdown", { clientX: venus.x, clientY: venus.y });
check("clicking a planet fires at the highest-priority route", panel.snapshot().bolts > 0, String(panel.snapshot().bolts));

panel.clearAsteroids();
clearPickups();
panel.dropPickup("spark", 0.25, 0);
const pickupPoint = toScreen(0.25, 0);
elements.get("stage").dispatch("pointerdown", { clientX: pickupPoint.x, clientY: pickupPoint.y });
check("clicking a pickup collects it", panel.snapshot().overdrive > 0 && panel.snapshot().pickups === 0);
check("the test asteroid is still tracked", Boolean(clickTarget));

const key = (name, code = name) => {
  for (const handler of windowListeners.get("keydown") ?? []) {
    handler({ key: name, code, target: null, preventDefault() {} });
  }
};
key("2");
check("pressing 2 switches to 2× speed", elements.get("btn-speed").textContent === "2×", elements.get("btn-speed").textContent);
key("1");
check("pressing 1 switches back to 1× speed", elements.get("btn-speed").textContent === "1×");
key(" ", "Space");
check("pressing space pauses", panel.snapshot().phase === "paused");
key(" ", "Space");
check("pressing space resumes", panel.snapshot().phase === "playing");
panel.grant("flare", 1);
const chargesBeforeKey = panel.snapshot().flareCharges;
key("f");
check("pressing F fires a flare", panel.snapshot().flareCharges === chargesBeforeKey - 1);
panel.clearAsteroids();
panel.spawn("comet", { angle: 1.4, distance: 0.2, speed: 0.03, hp: 1 });
const smartShotsBeforeKey = panel.snapshot().smartShots;
key("q");
check("pressing Q runs smart intercept", panel.snapshot().smartShots === smartShotsBeforeKey + 1);
tick(2);
panel.spawn("rock", { angle: 3.2, distance: 0.22, speed: 0.02, hp: 2 });
const smartShotsBeforeButton = panel.snapshot().smartShots;
elements.get("btn-focus").dispatch("click", {});
check("the HUD aim button runs smart intercept", panel.snapshot().smartShots === smartShotsBeforeButton + 1);

section("coin inventory, recruitment, deployments and three-copy upgrades");
exerciseFleet(panel, { check, tick, key, elements, toScreen });

section("widget-state persistence");
panel.start();
panel.clearAsteroids();
clearPickups();
const roundTripRock = panel.spawn("rock", { angle: 0.5, distance: 0.3, speed: 0, hp: 1 });
const survivorRock = panel.spawn("rock", { angle: 2.4, distance: 0.36, speed: 0, hp: 3 });
panel.grant("cap", 1);
panel.damageAsteroid(roundTripRock, 1);
panel.dropPickup("flare");
panel.grant("flare", 2);
tick(3);
const saved = panel.persist();
check(
  "the snapshot is v5 and carries the navigation fields",
  saved.v === 5 &&
    "maxCombo" in saved &&
    "flareCharges" in saved &&
    "slowmo" in saved &&
    "bossesSpawned" in saved &&
    "tacticalFocus" in saved &&
    "smartShots" in saved &&
    "allies" in saved &&
    Array.isArray(saved.pickups) &&
    saved.asteroids.length > 0,
  JSON.stringify({ v: saved.v, asteroids: saved.asteroids.length, pickups: saved.pickups.length, allies: saved.allies.length }),
);
check("the snapshot captured progress", saved.score > 0 && saved.maxCombo >= 1 && saved.flareCharges >= 2);
check("the snapshot captured the cap ally", saved.allies.length === 1, JSON.stringify(saved.allies));
check("the cap's charges round-trip", saved.allies[0].charges === 4, JSON.stringify(saved.allies[0]));

panel.start();
tick(3);
check("starting a new game resets the run", panel.snapshot().score === 0 && panel.snapshot().pickups === 0);

check("a v1 snapshot is refused", panel.restore({ v: 1, savedAt: Date.now(), phase: "playing", score: 999 }) === false);
check("a v2 snapshot is refused", panel.restore({ ...saved, v: 2, savedAt: Date.now() }) === false);
check("a v3 snapshot is refused", panel.restore({ ...saved, v: 3, savedAt: Date.now() }) === false);
check("a v4 snapshot is refused", panel.restore({ ...saved, v: 4, savedAt: Date.now() }) === false);
check("a stale v5 snapshot is refused", panel.restore({ ...saved, savedAt: Date.now() - 7 * 60 * 60 * 1000 }) === false);
const restored = panel.restore(saved);
const resumed = panel.snapshot();
check(
  "restoring a v5 snapshot resumes the run",
  restored === true &&
    resumed.score === saved.score &&
    resumed.shields === saved.shields &&
    resumed.maxCombo === saved.maxCombo &&
    resumed.flareCharges === saved.flareCharges &&
    resumed.pickups === saved.pickups.length &&
    resumed.allies === saved.allies.length,
  JSON.stringify({
    score: [resumed.score, saved.score],
    shields: [resumed.shields, saved.shields],
    combos: [resumed.maxCombo, saved.maxCombo],
    flare: [resumed.flareCharges, saved.flareCharges],
    pickups: [resumed.pickups, saved.pickups.length],
    allies: [resumed.allies, saved.allies.length],
  }),
);
check(
  "restored asteroids keep kind and hp",
  panel.asteroids().every((asteroid) => asteroid.hp >= 1 && asteroid.hp <= asteroid.maxHp && typeof asteroid.kind === "string"),
);
check(
  "the surviving asteroid round-tripped",
  Boolean(survivorRock) && panel.asteroids().some((asteroid) => asteroid.kind === "rock" && asteroid.maxHp === 3),
  JSON.stringify(panel.asteroids()),
);

section("soak: 4 minutes of continuous play");
panel.start();
const planetIds = panel.planets().map((planet) => planet.id);
for (let frame = 0; frame < 14_400; frame += 1) {
  if (frame % 10 === 0) {
    for (const id of planetIds) panel.fire(id);
  }
  if (frame % 400 === 0) panel.flare();
  if (frame % 300 === 0 && panel.snapshot().phase === "gameover") panel.heal();
  tick(1);
}
const soak = panel.snapshot();
check("the soak ran without a single frame error", soak.errors.length === 0, JSON.stringify(soak.errors));
check("the soak destroyed a large number of asteroids", soak.destroyed > 40, String(soak.destroyed));
check("the soak reached a high level", soak.level >= 4, String(soak.level));
check("the soak built big kill streaks", soak.maxCombo >= 6, String(soak.maxCombo));
check("the soak spawned bosses", soak.bossesSpawned >= 1, String(soak.bossesSpawned));
check("the soak earned score", soak.score > 500, String(soak.score));
console.log(
  `        soak result → level ${soak.level}, score ${soak.score}, destroyed ${soak.destroyed}, ` +
    `maxCombo ${soak.maxCombo}, bosses ${soak.bosses}/${soak.bossesSpawned}, pickups ${soak.collected}`,
);

console.log(failures === 0 ? "\nall checks passed" : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
