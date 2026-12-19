/**
 * Leaderboard client — shared by both solar-system panels.
 *
 * Talks to the public leaderboard server (see ../leaderboard/server.mjs) using
 * plain fetch + JSON, and degrades to "off" when no endpoint answers, so the game
 * keeps working exactly as before without a leaderboard.
 *
 * Endpoint discovery, in order:
 *   1. `?lb=https://host` in the panel URL (remembered in localStorage);
 *   2. a previously remembered endpoint;
 *   3. same-origin `/api/leaderboard` (i.e. the panel is served by the server).
 *
 * The player's nickname is remembered in localStorage too; a run whose name is
 * still unknown is submitted as 匿名 and the panel can offer to rename later.
 */

const NAME_MAX = 12;
const FETCH_TIMEOUT_MS = 6000;

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms)),
  ]);
}

/** Trim, drop markup, strip control characters and cap the length (CJK = one). */
export function cleanName(raw) {
  const stripped = String(raw ?? "")
    .replace(/<[^>]*>/g, " ") // drop whole tags, so "<b>ab</b>" becomes "ab"
    .replace(/[\u0000-\u001f\u007f<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return "";
  return [...stripped].slice(0, NAME_MAX).join("");
}

/**
 * @param {object} options
 * @param {string} options.game       game id the server knows ("plus" / "plus2")
 * @param {string} options.storageKey localStorage namespace for this panel
 * @param {(url: string) => string} [options.resolveUrl] map an origin to a full URL
 */
export function createLeaderboard({ game, storageKey, resolveUrl = (value) => value }) {
  const KEY = `${storageKey}/leaderboard`;
  const state = {
    game,
    endpoint: "", // "" means same-origin
    name: "",
    status: "unknown", // unknown | off | ready | error
    error: "",
    entries: [],
    total: 0,
    rank: null,
    lastSubmit: null,
    updatedAt: null,
  };

  function store() {
    try {
      const raw = window.localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function persist(patch) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify({ ...store(), ...patch }));
    } catch {
      /* private mode / sandboxed frame: the leaderboard still works this session */
    }
  }

  function api(pathname, params = {}) {
    const query = new URLSearchParams(params).toString();
    const suffix = `${pathname}${query ? `?${query}` : ""}`;
    return state.endpoint ? `${state.endpoint}${suffix}` : resolveUrl(suffix);
  }

  /** Resolve which endpoint to use, then confirm it actually answers. */
  async function discover({ queryEndpoint } = {}) {
    const saved = store();
    const explicit = cleanEndpoint(queryEndpoint) || cleanEndpoint(saved.endpoint);
    if (explicit) {
      state.endpoint = explicit;
      persist({ endpoint: explicit });
    }
    state.name = cleanName(saved.name) || state.name;

    const candidates = explicit ? [explicit] : [""];
    for (const candidate of candidates) {
      state.endpoint = candidate;
      try {
        const result = await withTimeout(
          fetch(api("/api/leaderboard", { game, limit: 1 }), { cache: "no-store" }),
          FETCH_TIMEOUT_MS,
          "leaderboard probe",
        );
        if (!result.ok) continue;
        const payload = await result.json();
        state.status = "ready";
        state.error = "";
        state.total = Number(payload?.total ?? 0);
        state.updatedAt = payload?.updatedAt ?? null;
        if (!explicit) persist({ endpoint: "" });
        return true;
      } catch (error) {
        state.error = String(error?.message ?? error);
      }
    }
    state.status = explicit ? "error" : "off";
    state.endpoint = explicit;
    return false;
  }

  function cleanEndpoint(value) {
    if (!value || typeof value !== "string") return "";
    let candidate = value.trim();
    if (!candidate) return "";
    if (candidate.startsWith("//")) candidate = `${window.location.protocol}${candidate}`;
    if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;
    try {
      const url = new URL(candidate);
      return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
    } catch {
      return "";
    }
  }

  async function refresh(limit = 20) {
    try {
      const result = await withTimeout(
        fetch(api("/api/leaderboard", { game, limit }), { cache: "no-store" }),
        FETCH_TIMEOUT_MS,
        "leaderboard",
      );
      if (!result.ok) throw new Error(`HTTP ${result.status}`);
      const payload = await result.json();
      state.status = "ready";
      state.entries = Array.isArray(payload?.entries) ? payload.entries : [];
      state.total = Number(payload?.total ?? state.entries.length);
      state.updatedAt = payload?.updatedAt ?? null;
      state.error = "";
      return state.entries;
    } catch (error) {
      state.status = "error";
      state.error = String(error?.message ?? error);
      return [];
    }
  }

  /** Submit a finished run; resolves to {rank,total} or null when it failed. */
  async function submit(run) {
    if (state.status !== "ready" && state.status !== "unknown") return null;
    const body = {
      game,
      name: state.name || "匿名",
      score: Math.max(0, Math.round(run.score || 0)),
      level: Math.max(1, Math.round(run.level || 1)),
      destroyed: Math.max(0, Math.round(run.destroyed || 0)),
      maxCombo: Math.max(0, Math.round(run.maxCombo || 0)),
      bosses: Math.max(0, Math.round(run.bosses || 0)),
      durationMs: Math.max(0, Math.round(run.playMs || 0)),
    };
    try {
      const result = await withTimeout(
        fetch(api("/api/score"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
        FETCH_TIMEOUT_MS,
        "leaderboard submit",
      );
      if (!result.ok) {
        const detail = await result.json().catch(() => ({}));
        throw new Error(detail?.error ? `${detail.error}` : `HTTP ${result.status}`);
      }
      const payload = await result.json();
      state.rank = Number(payload?.rank ?? null);
      state.total = Number(payload?.total ?? state.total);
      state.lastSubmit = { at: new Date().toISOString(), ...body, rank: state.rank };
      state.status = "ready";
      state.error = "";
      if (Array.isArray(payload?.board)) state.entries = payload.board;
      return { rank: state.rank, total: state.total };
    } catch (error) {
      state.status = "error";
      state.error = String(error?.message ?? error);
      return null;
    }
  }

  function setName(raw) {
    state.name = cleanName(raw);
    persist({ name: state.name });
    return state.name;
  }

  return {
    state,
    discover,
    refresh,
    submit,
    setName,
    needsName: () => !state.name,
    setEndpoint(value) {
      state.endpoint = cleanEndpoint(value);
      persist({ endpoint: state.endpoint });
      return state.endpoint;
    },
    /** Short human-readable status for the badges / cards. */
    describe() {
      if (state.status === "ready") return `排行榜已连接${state.name ? `（${state.name}）` : ""}`;
      if (state.status === "error") return `排行榜连接失败：${state.error}`;
      if (state.status === "off") return "排行榜未连接";
      return "排行榜检测中…";
    },
  };
}
