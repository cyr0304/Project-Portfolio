/**
 * Solar-system panel — canvas game view.
 *
 * Orbits eight planets, lets the player defend the sun by clicking a planet to
 * launch a homing energy pulse at the nearest incoming asteroid, and keeps the
 * finished-run records in the plugin server (host widget state only carries the
 * in-session snapshot).
 *
 * Gameplay depth on top of the base loop:
 *   - every planet carries a distinct weapon (rapid / dual / standard / heavy /
 *     spread / expanding ring / cryo / piercing), so which planet you click and
 *     when actually matters;
 *   - kill streaks build a combo multiplier that decays on a 2.2s timer;
 *   - asteroids come in kinds (rock, comet, splitter, armored) plus a periodic
 *     boss that parks in orbit and keeps releasing minions;
 *   - destroyed asteroids drop clickable pickups (shield, slow-mo, overdrive,
 *     flare charge) and every 12 kills charges a solar flare that the player
 *     detonates by clicking the sun.
 *
 * The photo (assets/source-photo.jpg) is used three ways, not as wallpaper:
 *   - the sun's core IS the player — orange cap, glasses, the snack he is eating
 *     and the uniform collar — framed as a circular badge, flinching and talking
 *     back in speech bubbles as the shields drop;
 *   - the orange cap is cut out as a sprite and becomes an orbiting DEFLECTOR
 *     ally: it bounces asteroids back outward on contact, with limited charges;
 *   - the snack pays off: every 20 kills he takes a bite and recovers a shield,
 *     and the flare blows the cap off in three spinning ghosts.
 *
 * Compared with the sibling plugin (solar-system-plus), this variant trades
 * offence for sustain: no auto-firing turret, but asteroids get parried and the
 * shields slowly come back.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { EmptyResultSchema } from "@modelcontextprotocol/core";
import { SUN_PORTRAIT, CAP } from "virtual:sprites";
import { createLeaderboard } from "./leaderboard.mjs";
import { createFleet } from "../../shared/fleet.mjs";

const APP_INFO = { name: "solar-system-plus2-panel", version: "0.5.0" };
const GAMEPLAY_REVISION = "coin-fleet-v1";
const PANEL_URI = "ui://solar-system-plus2/panel.html";
const SURFACE_ID = "game";
const WIDGET_STATE_VERSION = 5; // v5 adds coin inventory and deployable fleets
const STATE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const TAU = Math.PI * 2;
const SUN_RADIUS = 0.045;
const MAX_ORBIT = 0.47;
const START_SHIELDS = 3;
const MAX_SHIELDS = 5;
const KILLS_PER_LEVEL = 10;
const BASE_PERIOD = 16; // seconds for one Earth year at 1x
const PERIOD_EXPONENT = 0.35; // compresses the 165:1 real period spread
const URGENT_DISTANCE = 0.3;
const MAX_ASTEROIDS = 32;

/** The badge portrait is drawn larger than the collision core so he reads. */
const SUN_VISUAL_SCALE = 1.5;
const CAP_LIFE = 16; // seconds an orbiting cap keeps parrying
const CAP_CHARGES = 4; // asteroids one cap can bounce before it pops
const CAP_ORBIT = 0.115;
const CAP_REFLECT_RADIUS = 0.035;
const CAP_REFLECT_COOLDOWN = 0.45;
const MAX_CAPS = 3;
const BITE_EVERY = 20; // kills per bite: +1 shield while eating a snack
const FLARE_FLASH_LIFE = 0.9; // the cap-blown-off wash after a flare
const SPEECH_LIFE = 2.1;

const COMBO_WINDOW = 2.2; // seconds a kill streak stays alive
const FLARE_PER_CHARGE = 12; // kills needed for one solar-flare charge
const MAX_FLARE = 3;
const BOSS_EVERY = 5; // levels between bosses
const BOSS_MINION_INTERVAL = 5.2; // seconds between a boss's minion drops
const BOSS_SIEGE_RADIUS = 0.215; // orbit a boss settles into instead of diving
const OVERDRIVE_COOLDOWN_SCALE = 0.35;
const SLOWMO_SCALE = 0.45;
const MAX_PICKUPS = 4;
const PICKUP_LIFE = 9;

// Crisis navigation keeps the late game readable without playing it for the
// player: it ranks incoming routes, briefly slows a pile-up, and leaves the
// actual shot choice manual (or available through the Q smart-intercept key).
const THREAT_ROUTE_COUNT = 3;
const TACTICAL_FOCUS_LEVEL = 4;
const TACTICAL_FOCUS_TRIGGER = 3;
const TACTICAL_FOCUS_DURATION = 2.8;
const TACTICAL_FOCUS_COOLDOWN = 11;
const TACTICAL_FOCUS_SCALE = 0.5;
const CRITICAL_ETA = 4.2;

/** Per-planet weapons. `cooldown` is in scaled seconds at 1x. */
const WEAPONS = {
  rapid: {
    id: "rapid",
    name: "速射",
    hint: "0.5s 高频点射",
    cooldown: 0.5,
    damage: 1,
    speed: 1.4,
    count: 1,
    bolt: 6,
  },
  dual: {
    id: "dual",
    name: "双联",
    hint: "双管齐射",
    cooldown: 0.95,
    damage: 1,
    speed: 1.1,
    count: 2,
    spread: 0.18,
    bolt: 7,
  },
  standard: {
    id: "standard",
    name: "标准",
    hint: "稳定追踪脉冲",
    cooldown: 1.1,
    damage: 1,
    speed: 0.95,
    count: 1,
    bolt: 9,
  },
  heavy: {
    id: "heavy",
    name: "重炮",
    hint: "3 倍伤害 · 溅射",
    cooldown: 1.75,
    damage: 3,
    speed: 0.8,
    count: 1,
    splash: 0.05,
    bolt: 12,
  },
  spread: {
    id: "spread",
    name: "散射",
    hint: "三向扇形覆盖",
    cooldown: 1.5,
    damage: 1,
    speed: 0.95,
    count: 3,
    spread: 0.3,
    bolt: 8,
  },
  ring: {
    id: "ring",
    name: "环刃",
    hint: "扩散冲击环 · 扫过全部",
    cooldown: 2.7,
    kind: "ring",
    damage: 2,
    ringSpeed: 0.5,
  },
  cryo: {
    id: "cryo",
    name: "冰晶",
    hint: "命中减速 60%",
    cooldown: 1.25,
    damage: 1,
    speed: 0.9,
    count: 1,
    slow: 2.6,
    bolt: 9,
  },
  pierce: {
    id: "pierce",
    name: "贯穿",
    hint: "穿透 4 个目标",
    cooldown: 1.6,
    damage: 2,
    speed: 1.25,
    count: 1,
    pierce: 4,
    bolt: 10,
  },
};

const WEAPON_BY_PLANET = {
  mercury: "rapid",
  venus: "dual",
  earth: "standard",
  mars: "heavy",
  jupiter: "spread",
  saturn: "ring",
  uranus: "cryo",
  neptune: "pierce",
};

/** Asteroid kinds. `hp`/`radius`/`points` may be arrays indexed by the rock tier. */
const KINDS = {
  rock: { id: "rock", hp: [1, 2, 3], radius: [0.0125, 0.019, 0.027], points: [10, 20, 35] },
  comet: { id: "comet", hp: 1, radius: 0.0085, points: 30, speed: 1.9 },
  splitter: { id: "splitter", hp: 2, radius: 0.02, points: 30, split: 2 },
  armored: { id: "armored", hp: 5, radius: 0.023, points: 55, speed: 0.72, armored: true },
  shard: { id: "shard", hp: 1, radius: 0.009, points: 10, speed: 1.35 },
  boss: { id: "boss", hp: 24, radius: 0.05, points: 220, speed: 0.5, armored: true, boss: true },
};

const POWERUPS = {
  shield: { id: "shield", glyph: "🛡", color: "#6ee7ff", label: "护盾 +1", weight: 0.26 },
  slow: { id: "slow", glyph: "⏳", color: "#a5b4fc", label: "时间缓速", weight: 0.2 },
  spark: { id: "spark", glyph: "⚡", color: "#facc15", label: "行星超载", weight: 0.2 },
  flare: { id: "flare", glyph: "☀", color: "#ffb347", label: "耀斑充能", weight: 0.18 },
  // The orange cap, cut out of the photo: an orbiting deflector, not a turret.
  cap: { id: "cap", glyph: "🧢", color: "#ff8a3c", label: "帽子反弹", weight: 0.22 },
};

/** Planet table: `a` is the orbit radius as a fraction of the panel's min side. */
const PLANETS = [
  { id: "mercury", name: "水星", en: "Mercury", color: "#a8a29a", r: 0.0075, a: 0.13, period: 0.2408 },
  { id: "venus", name: "金星", en: "Venus", color: "#e0bb74", r: 0.0115, a: 0.19, period: 0.6152 },
  { id: "earth", name: "地球", en: "Earth", color: "#4a9de0", r: 0.012, a: 0.255, period: 1.0, moon: true },
  { id: "mars", name: "火星", en: "Mars", color: "#cf5f3f", r: 0.0095, a: 0.315, period: 1.8808 },
  { id: "jupiter", name: "木星", en: "Jupiter", color: "#cf9a63", r: 0.0225, a: 0.375, period: 11.862, bands: true },
  { id: "saturn", name: "土星", en: "Saturn", color: "#dcc287", r: 0.019, a: 0.42, period: 29.457, ring: true },
  { id: "uranus", name: "天王星", en: "Uranus", color: "#8ad3d6", r: 0.0145, a: 0.45, period: 84.017 },
  { id: "neptune", name: "海王星", en: "Neptune", color: "#5c7fd6", r: 0.014, a: MAX_ORBIT, period: 164.79 },
];

/** Unique id source for asteroids/pickups; also used when restoring a save. */
let entitySeq = 0;

for (const [index, planet] of PLANETS.entries()) {
  planet.orbitSpeed = TAU / (BASE_PERIOD * planet.period ** PERIOD_EXPONENT);
  planet.angle = (index / PLANETS.length) * TAU + 0.4;
  planet.light = shade(planet.color, 0.42);
  planet.shadow = shade(planet.color, -0.62);
  planet.cooldown = 0;
  planet.x = 0;
  planet.y = 0;
  planet.weapon = WEAPONS[WEAPON_BY_PLANET[planet.id]] ?? WEAPONS.standard;
  planet.flash = 0;
}

const els = {
  root: document.documentElement,
  stage: document.getElementById("stage"),
  score: document.getElementById("stat-score"),
  best: document.getElementById("stat-best"),
  level: document.getElementById("stat-level"),
  shields: document.getElementById("stat-shields"),
  kills: document.getElementById("stat-kills"),
  combo: document.getElementById("stat-combo"),
  flare: document.getElementById("stat-flare"),
  buffs: document.getElementById("stat-buffs"),
  threat: document.getElementById("stat-threat"),
  overlay: document.getElementById("overlay"),
  overlayCard: document.getElementById("overlay-card"),
  badge: document.getElementById("badge"),
  btnPause: document.getElementById("btn-pause"),
  btnSpeed: document.getElementById("btn-speed"),
  btnSound: document.getElementById("btn-sound"),
  btnFull: document.getElementById("btn-full"),
  btnRestart: document.getElementById("btn-restart"),
  btnBoard: document.getElementById("btn-board"),
  btnFocus: document.getElementById("btn-focus"),
};

const ctx = els.stage.getContext("2d");

const state = {
  phase: "ready", // ready | playing | paused | gameover
  score: 0,
  best: null,
  level: 1,
  killsInLevel: 0,
  destroyed: 0,
  shields: START_SHIELDS,
  speed: 1,
  soundOn: false,
  elapsed: 0,
  playMs: 0,
  spawnTimer: 2.2,
  grace: 0,
  combo: 0,
  comboTimer: 0,
  maxCombo: 0,
  flareCharges: 0,
  flareProgress: 0,
  slowmo: 0,
  overdrive: 0,
  bossesSpawned: 0,
  bossesKilled: 0,
  collected: 0,
  allies: [],
  speech: null,
  sunHurt: 0,
  flareFlash: 0,
  bite: 0,
  biteProgress: 0,
  tacticalFocus: 0,
  tacticalFocusCooldown: 0,
  tacticalFocusCount: 0,
  smartShots: 0,
  asteroids: [],
  bolts: [],
  rings: [],
  pickups: [],
  particles: [],
  floaters: [],
  ripples: [],
  stars: [],
  banner: null,
  shake: 0,
  sunFlash: 0,
  hover: null,
  hoverPickup: null,
  lastSaveAt: 0,
  lastRun: null,
  frames: 0,
  errors: [],
};

const view = { w: 0, h: 0, unit: 0, cx: 0, cy: 0, dpr: 1 };

let host = {
  ready: false,
  canSaveState: false,
  canUpdateContext: false,
  canFullscreen: false,
  local: false,
  store: null,
};

const app = new App(APP_INFO, {});
const fleet = createFleet({
  root: document.getElementById("fleet-panel"),
  coinLabel: document.getElementById("stat-coins"),
  phase: () => state.phase,
  enemies: () => state.asteroids,
  priority: (asteroid) => describeThreat(asteroid).score,
  damage: (asteroid, source) => damageAsteroid(asteroid, source),
  floater: (...args) => addFloater(...args),
  validPosition: (x, y) => {
    const px = view.cx + x * view.unit, py = view.cy + y * view.unit;
    return px > 28 && px < view.w - 28 && py > 100 && py < view.h - 40;
  },
  changed: () => { void persistState(true); },
});

// ------------------------------------------------------------------ sprites

/**
 * Both sprites are data URIs injected by build.mjs, so they decode without a
 * network round trip. A host whose CSP forbids `data:` images simply never fires
 * onload: the sun then keeps its procedural look and the panda allies fall back
 * to a plain ring, so the game never depends on the photo being drawable.
 */
function loadSprite(source) {
  if (typeof Image === "undefined") return null;
  const image = new Image();
  image.decoding = "async";
  image.src = source;
  return image;
}

const sprites = {
  sun: loadSprite(SUN_PORTRAIT),
  cap: loadSprite(CAP),
};

function spriteReady(image) {
  return Boolean(image && image.complete && image.naturalWidth > 0);
}

// ------------------------------------------------------------------ speech

/**
 * The sun is a person, so he talks: short reactions to whatever just happened.
 * Only one line is on screen at a time; a newer line always wins.
 */
const LINES = {
  start: ["开饭了，先打两局", "帽檐压低，稳住", "等我吃完这口", "秋游也不能丢太阳"],
  hurt: ["哎哟，饭差点掉了！", "别撞我帽子！", "我刚咬一口啊！", "校服要脏了！", "疼疼疼！"],
  lowShield: ["帽子都要飞了！", "护盾见底了！", "同学们呢？！"],
  levelUp: ["稳住了！", "还有这种操作？", "越打越顺手"],
  flareReady: ["耀斑充满了，点我！", "来，点我！", "帽子准备好了！"],
  flare: ["帽子都飞了！", "别吹我帽子！", "我帽子呢？！"],
  boss: ["那是什么东西？！", "大块头来了！", "老师救命！"],
  bossKill: ["干得漂亮！", "耶！", "这才对嘛！"],
  cap: ["帽子也上！", "帽子替我挡一下！", "飞帽攻击！"],
  bite: ["补一口，护盾回来了", "干饭使我强大", "吃饱才有力气守"],
};

function say(text, duration = SPEECH_LIFE) {
  state.speech = { text, life: duration, maxLife: duration };
}

function sayFrom(lines) {
  say(lines[Math.floor(Math.random() * lines.length)]);
}


// ---------------------------------------------------------------- utilities

function shade(hex, amount) {
  const value = hex.replace("#", "");
  const num = parseInt(value, 16);
  const mix = (channel) => {
    const target = amount >= 0 ? 255 : 0;
    const scaled = channel + (target - channel) * Math.abs(amount);
    return Math.max(0, Math.min(255, Math.round(scaled)));
  };
  const r = mix((num >> 16) & 255);
  const g = mix((num >> 8) & 255);
  const b = mix(num & 255);
  return `rgb(${r}, ${g}, ${b})`;
}

const random = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function difficulty(level) {
  return {
    spawnInterval: Math.max(1.15, 4.1 - 0.24 * (level - 1)),
    speed: 0.034 * (1 + 0.13 * (level - 1)),
    doubleChance: Math.min(0.5, 0.07 * (level - 1)),
    hpBonus: level >= 6 ? 1 : 0,
  };
}

/** Kill streaks: +0.5x per 4 kills, capped at 3x. */
function comboMultiplier() {
  return Math.min(3, 1 + Math.floor(state.combo / 4) * 0.5);
}

function planetById(id) {
  return PLANETS.find((planet) => planet.id === id) ?? null;
}

// ------------------------------------------------------------------ audio

let audioCtx = null;

function ensureAudio() {
  if (!state.soundOn) return null;
  if (!audioCtx) {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

const SOUNDS = {
  fire: { type: "square", from: 900, to: 520, dur: 0.07, gain: 0.03 },
  heavy: { type: "sawtooth", from: 420, to: 180, dur: 0.16, gain: 0.05 },
  hit: { type: "triangle", from: 380, to: 200, dur: 0.12, gain: 0.05 },
  boom: { type: "sawtooth", from: 190, to: 60, dur: 0.34, gain: 0.07 },
  hurt: { type: "sawtooth", from: 150, to: 55, dur: 0.45, gain: 0.08 },
  pickup: { type: "sine", from: 660, to: 1320, dur: 0.18, gain: 0.05 },
  levelup: { type: "square", from: 620, to: 1180, dur: 0.28, gain: 0.05 },
  combo: { type: "triangle", from: 880, to: 1400, dur: 0.12, gain: 0.04 },
  flare: { type: "sawtooth", from: 320, to: 40, dur: 0.85, gain: 0.09 },
  boss: { type: "square", from: 120, to: 70, dur: 0.7, gain: 0.08 },
  over: { type: "triangle", from: 420, to: 90, dur: 0.9, gain: 0.07 },
};

function playSound(name) {
  const audio = ensureAudio();
  if (!audio) return;
  const spec = SOUNDS[name];
  if (!spec) return;
  const now = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = spec.type;
  osc.frequency.setValueAtTime(spec.from, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, spec.to), now + spec.dur);
  gain.gain.setValueAtTime(spec.gain, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + spec.dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(now);
  osc.stop(now + spec.dur + 0.02);
}

// ------------------------------------------------------------------ canvas

function resize() {
  const rect = els.stage.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  view.w = Math.max(240, Math.round(rect.width));
  view.h = Math.max(240, Math.round(rect.height));
  view.dpr = dpr;
  view.unit = Math.min(view.w, view.h);
  view.cx = view.w / 2;
  view.cy = view.h / 2;
  els.stage.width = Math.round(view.w * dpr);
  els.stage.height = Math.round(view.h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  buildStars();
}

function buildStars() {
  const count = Math.round((view.w * view.h) / 5200);
  state.stars = Array.from({ length: count }, () => ({
    x: Math.random() * view.w,
    y: Math.random() * view.h,
    r: random(0.3, 1.3),
    phase: random(0, TAU),
    rate: random(0.4, 1.6),
  }));
}

const toScreenX = (x) => view.cx + x * view.unit;
const toScreenY = (y) => view.cy + y * view.unit;
const toWorldX = (px) => (px - view.cx) / view.unit;
const toWorldY = (py) => (py - view.cy) / view.unit;

function planetPositions() {
  for (const planet of PLANETS) {
    planet.x = Math.cos(planet.angle) * planet.a;
    planet.y = Math.sin(planet.angle) * planet.a;
  }
}

// ------------------------------------------------------------------ entities

/** Enemy mix unlocks with the level so early waves stay readable. */
function chooseSpawnKind() {
  const level = state.level;
  const weights = [
    ["rock", 1],
    ["comet", level >= 2 ? 0.35 : 0],
    ["splitter", level >= 3 ? 0.42 : 0],
    ["armored", level >= 4 ? 0.34 : 0],
  ];
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const [kind, weight] of weights) {
    roll -= weight;
    if (roll <= 0) return kind;
  }
  return "rock";
}

function rockTier() {
  const roll = Math.random();
  const smallChance = Math.max(0.3, 0.55 - 0.02 * (state.level - 1));
  if (roll < smallChance) return 0;
  return roll < 0.88 ? 1 : 2;
}

/**
 * Spawn one asteroid. `kind` defaults to rock; `options` lets automation place a
 * deterministic one (angle/distance/speed/velocity/tier/hp). Bosses ignore the
 * global asteroid cap because they come from the level-up path.
 */
function spawnAsteroid(kind, options = {}) {
  const spec = KINDS[kind] ?? KINDS.rock;
  if (!spec.boss && state.asteroids.length >= MAX_ASTEROIDS) return null;

  const tuning = difficulty(state.level);
  const isRock = spec.id === "rock";
  const tier = isRock ? (options.tier ?? rockTier()) : 0;
  const radius = options.r ?? (Array.isArray(spec.radius) ? spec.radius[tier] : spec.radius);
  const baseHp = Array.isArray(spec.hp) ? spec.hp[tier] : spec.hp;
  const points = options.points ?? (Array.isArray(spec.points) ? spec.points[tier] : spec.points);
  const hp = Math.max(1, options.hp ?? baseHp + tuning.hpBonus);

  const angle = options.angle ?? random(0, TAU);
  const distance = options.distance ?? MAX_ORBIT * 1.16;
  const speed = options.speed ?? tuning.speed * random(0.9, 1.15) * (spec.speed ?? 1) * (tier === 2 ? 0.88 : 1);

  const x = Math.cos(angle) * distance;
  const y = Math.sin(angle) * distance;
  const toSun = Math.hypot(x, y) || 1;

  const asteroid = {
    id: `a${(entitySeq += 1)}`,
    kind: spec.id,
    x,
    y,
    vx: options.vx ?? (-x / toSun) * speed + (Math.random() - 0.5) * speed * 0.22,
    vy: options.vy ?? (-y / toSun) * speed + (Math.random() - 0.5) * speed * 0.22,
    r: radius,
    hp,
    maxHp: hp,
    points,
    rot: random(0, TAU),
    spin: random(-1.6, 1.6),
    verts: Array.from({ length: spec.boss ? 11 : 7 }, () => random(0.72, 1.28)),
    armored: Boolean(spec.armored),
    split: spec.split ?? 0,
    boss: Boolean(spec.boss),
    slowTimer: 0,
    angle: Math.atan2(y, x),
    minionTimer: BOSS_MINION_INTERVAL * 0.6,
    sieging: false,
  };

  state.asteroids.push(asteroid);
  return asteroid;
}

function spawnBoss() {
  const tuning = difficulty(state.level);
  const number = state.bossesSpawned + 1;
  const boss = spawnAsteroid("boss", {
    angle: random(0, TAU),
    // Just inside the outermost orbit so the boss, its banner and its health bar
    // are all on screen the moment the announcement appears.
    distance: MAX_ORBIT * 0.98,
    hp: KINDS.boss.hp + state.bossesSpawned * 8 + Math.round(tuning.speed * 160),
  });
  if (!boss) return null;
  state.bossesSpawned = number;
  state.banner = { text: `⚠ 首领来袭 · 第 ${number} 号`, life: 2.6, maxLife: 2.6, color: "#ff9d7a" };
  state.shake = Math.max(state.shake, 0.6);
  playSound("boss");
  addFloater(0, 0.09, "首领来袭", "#ffb3a7");
  return boss;
}

function fireFrom(planet, target) {
  const weapon = planet.weapon;
  if (!target && weapon.kind !== "ring") return;
  planet.cooldown = weapon.cooldown * (state.overdrive > 0 ? OVERDRIVE_COOLDOWN_SCALE : 1);
  planet.flash = 0.35;

  // Saturn's ring weapon is a travelling shockwave, not a projectile.
  if (weapon.kind === "ring") {
    const life = (MAX_ORBIT * 1.5) / weapon.ringSpeed;
    state.rings.push({
      x: planet.x,
      y: planet.y,
      r: planet.r,
      speed: weapon.ringSpeed,
      life,
      maxLife: life,
      damage: weapon.damage,
      color: planet.color,
      hits: new Set(),
    });
    playSound("heavy");
    return;
  }

  const count = weapon.count ?? 1;
  const spread = weapon.spread ?? 0;
  const baseAngle = Math.atan2(target.y - planet.y, target.x - planet.x);
  for (let i = 0; i < count; i += 1) {
    const offset = count === 1 ? 0 : (i - (count - 1) / 2) * spread;
    const bolt = {
      x: planet.x,
      y: planet.y,
      vx: 0,
      vy: 0,
      angle: baseAngle + offset,
      speed: weapon.speed ?? 0.95,
      target,
      color: planet.color,
      trail: [],
      life: 3.5,
      damage: weapon.damage ?? 1,
      pierce: weapon.pierce ?? 0,
      splash: weapon.splash ?? 0,
      slow: weapon.slow ?? 0,
      size: weapon.bolt ?? 9,
      hits: new Set(),
    };
    aimBolt(bolt);
    state.bolts.push(bolt);
  }
  playSound((weapon.damage ?? 1) >= 3 ? "heavy" : "fire");
}

/** Home in on the target while it lives, then refresh the velocity vector. */
function aimBolt(bolt) {
  if (bolt.target && state.asteroids.includes(bolt.target)) {
    bolt.angle = Math.atan2(bolt.target.y - bolt.y, bolt.target.x - bolt.x);
  }
  bolt.vx = Math.cos(bolt.angle) * bolt.speed;
  bolt.vy = Math.sin(bolt.angle) * bolt.speed;
}

function nearestAsteroidTo(x, y) {
  let best = null;
  let bestDistance = Infinity;
  for (const asteroid of state.asteroids) {
    const distance = Math.hypot(asteroid.x - x, asteroid.y - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = asteroid;
    }
  }
  return best;
}

/**
 * Estimate how soon an asteroid will cross the solar core. Reflected rocks have
 * no finite ETA until they turn inward again, while a sieging boss is treated as
 * a strategic threat instead of pretending it is about to collide.
 */
function describeThreat(asteroid) {
  const distance = Math.hypot(asteroid.x, asteroid.y);
  const impactRadius = SUN_RADIUS + asteroid.r * (asteroid.boss ? 0.5 : 0.7);
  const radialClosing = distance > 0 ? -(asteroid.x * asteroid.vx + asteroid.y * asteroid.vy) / distance : 0;
  const eta = !asteroid.sieging && radialClosing > 0.004
    ? Math.max(0, (distance - impactRadius) / radialClosing)
    : Infinity;
  const kindBonus = asteroid.kind === "comet" ? 18 : asteroid.kind === "splitter" ? 10 : asteroid.armored ? 7 : 0;
  const routePressure = Number.isFinite(eta) ? 150 / (eta + 0.45) : 0;
  const corePressure = Math.max(0, (URGENT_DISTANCE - distance) * 260);
  const bossPressure = asteroid.boss ? (asteroid.sieging ? 24 : 38) : 0;
  const score = routePressure + corePressure + kindBonus + bossPressure + Math.min(12, asteroid.hp * 0.7);
  return {
    asteroid,
    id: asteroid.id,
    kind: asteroid.kind,
    distance,
    eta,
    score,
    critical: !asteroid.boss && (distance < URGENT_DISTANCE || eta <= CRITICAL_ETA),
  };
}

function rankedThreats(limit = THREAT_ROUTE_COUNT) {
  return state.asteroids
    .map(describeThreat)
    .sort((left, right) => right.score - left.score || left.distance - right.distance)
    .slice(0, limit);
}

function weaponFit(planet, threat) {
  const weapon = planet.weapon;
  const asteroid = threat.asteroid;
  let score = threat.score + (weapon.damage ?? 1) * 5 - Math.hypot(planet.x - asteroid.x, planet.y - asteroid.y) * 8;
  if (asteroid.boss || asteroid.armored) {
    if (weapon.id === "heavy") score += 28;
    if (weapon.id === "pierce") score += 12;
  }
  if (asteroid.kind === "comet") {
    if (weapon.id === "rapid") score += 24;
    if (weapon.id === "dual") score += 12;
  }
  if (asteroid.kind === "splitter" && (weapon.id === "spread" || weapon.id === "ring")) score += 16;
  if (threat.critical && (weapon.id === "rapid" || weapon.id === "dual")) score += 10;
  if (weapon.id === "cryo" && !asteroid.armored && Number.isFinite(threat.eta) && threat.eta > 1.2) score += 14;
  return score;
}

/** A planet click now favors the dangerous route over the merely nearest rock. */
function bestTargetForPlanet(planet) {
  const threats = rankedThreats(Math.min(8, state.asteroids.length));
  let best = null;
  let bestScore = -Infinity;
  for (const threat of threats) {
    const score = weaponFit(planet, threat);
    if (score > bestScore) {
      bestScore = score;
      best = threat.asteroid;
    }
  }
  return best;
}

/** Fire the best ready weapon at route #1. Exact asteroid clicks still override it. */
function smartIntercept() {
  if (state.phase !== "playing" || fleet.isPlanning()) return false;
  const threat = rankedThreats(1)[0];
  if (!threat) {
    addFloater(0, 0.16, "航路安全", "#9fe8ff");
    return false;
  }
  let shooter = null;
  let bestScore = -Infinity;
  for (const planet of PLANETS) {
    if (planet.cooldown > 0) continue;
    const score = weaponFit(planet, threat);
    if (score > bestScore) {
      bestScore = score;
      shooter = planet;
    }
  }
  if (!shooter) {
    addFloater(threat.asteroid.x, threat.asteroid.y, "全体冷却中", "#ffb3a7");
    return false;
  }
  fireFrom(shooter, threat.asteroid);
  state.smartShots += 1;
  addFloater(threat.asteroid.x, threat.asteroid.y, `Q ${shooter.name}拦截 #1`, "#9fe8ff");
  return true;
}

function explode(x, y, color, power = 1) {
  const count = Math.round(10 + 10 * power);
  for (let i = 0; i < count; i += 1) {
    const angle = random(0, TAU);
    const speed = random(0.05, 0.3) * power;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: random(0.35, 0.85),
      maxLife: 0.85,
      color: i % 3 === 0 ? "#ffd9a0" : color,
      r: random(0.0015, 0.004),
    });
  }
  state.ripples.push({ x, y, life: 0.45, maxLife: 0.45, power, color: "#ffd9a0" });
  playSound(power > 1 ? "boom" : "hit");
}

function addFloater(x, y, text, color = "#ffe6a8") {
  state.floaters.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
}

function dropPickup(x, y, forcedType) {
  if (state.pickups.length >= MAX_PICKUPS) return null;
  let type = forcedType && POWERUPS[forcedType] ? forcedType : null;
  if (!type) {
    // A shield drop is wasted at full shields, so it is excluded from the roll.
    const entries = Object.values(POWERUPS).filter(
      (entry) => !(entry.id === "shield" && state.shields >= MAX_SHIELDS),
    );
    const total = entries.reduce((sum, entry) => sum + entry.weight, 0);
    let roll = Math.random() * total;
    type = entries[entries.length - 1]?.id ?? "flare";
    for (const entry of entries) {
      roll -= entry.weight;
      if (roll <= 0) {
        type = entry.id;
        break;
      }
    }
  }
  const angle = Math.atan2(y, x) || random(0, TAU);
  const speed = random(0.01, 0.03);
  const pickup = {
    id: `p${(entitySeq += 1)}`,
    type,
    x,
    y,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    life: PICKUP_LIFE,
    maxLife: PICKUP_LIFE,
    rot: random(0, TAU),
  };
  state.pickups.push(pickup);
  return pickup;
}

function collectPickup(pickup) {
  const index = state.pickups.indexOf(pickup);
  if (index < 0) return false;
  state.pickups.splice(index, 1);
  const spec = POWERUPS[pickup.type];
  state.collected += 1;
  playSound("pickup");
  addFloater(pickup.x, pickup.y, spec?.label ?? "道具", spec?.color ?? "#ffe6a8");
  if (pickup.type === "shield") {
    state.shields = Math.min(MAX_SHIELDS, state.shields + 1);
  } else if (pickup.type === "slow") {
    state.slowmo = Math.max(state.slowmo, 6);
  } else if (pickup.type === "spark") {
    state.overdrive = Math.max(state.overdrive, 6);
    for (const planet of PLANETS) planet.cooldown = 0;
  } else if (pickup.type === "flare") {
    state.flareCharges = Math.min(MAX_FLARE, state.flareCharges + 1);
  } else if (pickup.type === "cap") {
    spawnCapAlly();
    sayFrom(LINES.cap);
  }
  refreshHud(true);
  return true;
}

/**
 * The orange cap from the photo, alive and orbiting the sun. It does not shoot:
 * it parries — any asteroid that touches it is thrown back outward, which buys
 * time instead of clearing the board.
 */
function spawnCapAlly() {
  if (state.allies.length >= MAX_CAPS) state.allies.shift();
  const ally = {
    id: `c${(entitySeq += 1)}`,
    angle: random(0, TAU),
    radius: CAP_ORBIT,
    cooldown: 0,
    life: CAP_LIFE,
    maxLife: CAP_LIFE,
    charges: CAP_CHARGES,
    flash: 0,
    dir: Math.random() < 0.5 ? 1 : -1,
    x: 0,
    y: 0,
  };
  ally.x = Math.cos(ally.angle) * ally.radius;
  ally.y = Math.sin(ally.angle) * ally.radius;
  state.allies.push(ally);
  return ally;
}

function updateCaps(dt) {
  const survivors = [];
  for (const ally of state.allies) {
    ally.life -= dt;
    if (ally.life <= 0 || ally.charges <= 0) {
      // Spent or expired: it pops and is gone.
      explode(ally.x, ally.y, "#ff8a3c", 0.7);
      continue;
    }

    ally.angle += 0.72 * dt * ally.dir;
    ally.radius = CAP_ORBIT + 0.008 * Math.sin(state.elapsed * 2.4 + ally.angle);
    ally.x = Math.cos(ally.angle) * ally.radius;
    ally.y = Math.sin(ally.angle) * ally.radius;
    if (ally.flash > 0) ally.flash = Math.max(0, ally.flash - dt * 3);
    ally.cooldown = Math.max(0, ally.cooldown - dt);

    if (ally.cooldown <= 0) {
      // Parry the closest asteroid touching the cap. A parked boss is too heavy.
      let target = null;
      let bestDistance = Infinity;
      for (const asteroid of state.asteroids) {
        if (asteroid.boss && asteroid.sieging) continue;
        const distance = Math.hypot(asteroid.x - ally.x, asteroid.y - ally.y);
        if (distance <= CAP_REFLECT_RADIUS + asteroid.r && distance < bestDistance) {
          bestDistance = distance;
          target = asteroid;
        }
      }
      if (target) {
        const distance = Math.hypot(target.x, target.y) || 1;
        const nx = target.x / distance;
        const ny = target.y / distance;
        // Always throw it outward with a usable minimum speed, even if it was
        // drifting slowly when it touched the cap.
        const speed = Math.max(0.1, Math.hypot(target.vx, target.vy) * 1.15 + 0.02);
        target.vx = nx * speed;
        target.vy = ny * speed;
        // Nudge it clear so the next frame does not parry the same rock again.
        target.x = nx * (distance + 0.012);
        target.y = ny * (distance + 0.012);
        ally.charges -= 1;
        ally.cooldown = CAP_REFLECT_COOLDOWN;
        ally.flash = 0.5;
        addFloater(ally.x, ally.y, "反弹！", "#ffb066");
        explode(ally.x, ally.y, "#ff8a3c", 0.5);
        playSound("hit");
      }
    }
    survivors.push(ally);
  }
  state.allies = survivors;
}

// ------------------------------------------------------------------ updates

function update(dt) {
  if (fleet.isPlanning()) { updateEffects(dt); return; }
  if (state.tacticalFocus > 0) state.tacticalFocus = Math.max(0, state.tacticalFocus - dt);
  if (state.tacticalFocusCooldown > 0) {
    state.tacticalFocusCooldown = Math.max(0, state.tacticalFocusCooldown - dt);
  }
  maybeStartTacticalFocus();

  const focusScale = state.tacticalFocus > 0 ? TACTICAL_FOCUS_SCALE : 1;
  const scaled = dt * state.speed * focusScale;
  state.elapsed += scaled;
  planetPositions();

  for (const planet of PLANETS) {
    if (planet.cooldown > 0) planet.cooldown = Math.max(0, planet.cooldown - scaled);
    if (planet.flash > 0) planet.flash = Math.max(0, planet.flash - dt * 2.4);
  }

  if (state.slowmo > 0) state.slowmo = Math.max(0, state.slowmo - scaled);
  if (state.overdrive > 0) state.overdrive = Math.max(0, state.overdrive - scaled);
  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - scaled);
    if (state.comboTimer === 0) state.combo = 0;
  }
  if (state.banner) {
    state.banner.life -= dt;
    if (state.banner.life <= 0) state.banner = null;
  }
  if (state.speech) {
    state.speech.life -= dt;
    if (state.speech.life <= 0) state.speech = null;
  }
  if (state.sunHurt > 0) state.sunHurt = Math.max(0, state.sunHurt - dt * 1.3);
  if (state.flareFlash > 0) state.flareFlash = Math.max(0, state.flareFlash - dt);
  if (state.bite > 0) state.bite = Math.max(0, state.bite - dt * 1.1);

  if (state.phase === "playing") {
    state.playMs += dt * 1000;
    // A focus window is deliberately a decision window: existing threats keep
    // moving in slow motion, but no new route enters the board until it ends.
    if (state.tacticalFocus <= 0) updateSpawning(scaled);
  }

  updateAsteroids(scaled);
  fleet.update(scaled);
  updateBolts(scaled);
  updateRings(scaled);
  updateCaps(scaled);
  updatePickups(scaled);
  updateEffects(dt);

  state.shake = Math.max(0, state.shake - dt * 1.8);
  state.sunFlash = Math.max(0, state.sunFlash - dt * 1.6);
}

function maybeStartTacticalFocus() {
  if (state.phase !== "playing" || state.level < TACTICAL_FOCUS_LEVEL) return false;
  if (state.tacticalFocus > 0 || state.tacticalFocusCooldown > 0) return false;
  const critical = rankedThreats(state.asteroids.length).filter((threat) => threat.critical);
  if (critical.length < TACTICAL_FOCUS_TRIGGER) return false;
  state.tacticalFocus = TACTICAL_FOCUS_DURATION;
  state.tacticalFocusCooldown = TACTICAL_FOCUS_COOLDOWN;
  state.tacticalFocusCount += 1;
  state.banner = {
    text: "航路锁定 · Q 拦截 #1",
    life: 1.8,
    maxLife: 1.8,
    color: "#9fe8ff",
  };
  addFloater(0, 0.2, "战术聚焦", "#9fe8ff");
  playSound("pickup");
  return true;
}

function updateSpawning(dt) {
  state.spawnTimer -= dt;
  if (state.grace > 0) {
    state.grace -= dt;
    return;
  }
  if (state.spawnTimer > 0) return;
  const tuning = difficulty(state.level);
  state.spawnTimer = tuning.spawnInterval * random(0.85, 1.15);
  spawnAsteroid(chooseSpawnKind());
  if (Math.random() < tuning.doubleChance) spawnAsteroid(chooseSpawnKind());
}

/** The ⏳ pickup dilates time globally; the ❄ cryo weapon slows one asteroid. */
function asteroidTimeScale(asteroid) {
  const global = state.slowmo > 0 ? SLOWMO_SCALE : 1;
  const local = asteroid.slowTimer > 0 ? 0.4 : 1;
  return global * local;
}

function updateAsteroids(dt) {
  const current = state.asteroids.slice();
  const survivors = [];

  for (const asteroid of current) {
    if (asteroid.slowTimer > 0) asteroid.slowTimer = Math.max(0, asteroid.slowTimer - dt);
    const scale = asteroidTimeScale(asteroid);

    if (asteroid.boss) {
      asteroid.minionTimer -= dt;
      if (asteroid.minionTimer <= 0) {
        asteroid.minionTimer = BOSS_MINION_INTERVAL * random(0.85, 1.15);
        for (let i = 0; i < 2; i += 1) {
          spawnAsteroid(state.level >= 4 ? "splitter" : "rock", {
            angle: asteroid.angle + random(-0.5, 0.5),
            distance: Math.hypot(asteroid.x, asteroid.y) + 0.02,
            tier: 1,
          });
        }
      }
    }

    if (asteroid.sieging) {
      asteroid.angle += 0.32 * dt * scale;
      asteroid.x = Math.cos(asteroid.angle) * BOSS_SIEGE_RADIUS;
      asteroid.y = Math.sin(asteroid.angle) * BOSS_SIEGE_RADIUS;
    } else {
      asteroid.x += asteroid.vx * dt * scale;
      asteroid.y += asteroid.vy * dt * scale;
    }

    asteroid.rot += asteroid.spin * dt * scale;
    const distance = Math.hypot(asteroid.x, asteroid.y);

    // A boss parks in orbit instead of diving into the sun.
    if (asteroid.boss && !asteroid.sieging && distance <= BOSS_SIEGE_RADIUS) {
      asteroid.sieging = true;
      asteroid.angle = Math.atan2(asteroid.y, asteroid.x);
      asteroid.vx = 0;
      asteroid.vy = 0;
      addFloater(asteroid.x, asteroid.y, "首领就位", "#ffb3a7");
    }

    if (!asteroid.boss && distance <= SUN_RADIUS + asteroid.r * 0.7) {
      hitSun(asteroid);
      continue;
    }
    if (asteroid.boss && distance <= SUN_RADIUS + asteroid.r * 0.5) {
      // Safety net: a boss that somehow reaches the core costs two shields.
      hitSun(asteroid, 2);
      continue;
    }
    survivors.push(asteroid);
  }

  // Keep anything spawned during this pass (boss minions) in the live list.
  const spawned = state.asteroids.filter((asteroid) => !current.includes(asteroid));
  state.asteroids = survivors.concat(spawned);
}

function updateBolts(dt) {
  const surviving = [];
  for (const bolt of state.bolts) {
    if (!bolt.target || !state.asteroids.includes(bolt.target)) {
      bolt.target = nearestAsteroidTo(bolt.x, bolt.y);
    }
    aimBolt(bolt);
    bolt.x += bolt.vx * dt;
    bolt.y += bolt.vy * dt;
    bolt.life -= dt;
    bolt.trail.push({ x: bolt.x, y: bolt.y });
    if (bolt.trail.length > 9) bolt.trail.shift();

    let consumed = false;
    for (const asteroid of state.asteroids.slice()) {
      if (bolt.hits.has(asteroid.id)) continue;
      if (Math.hypot(asteroid.x - bolt.x, asteroid.y - bolt.y) >= asteroid.r + 0.006) continue;
      bolt.hits.add(asteroid.id);
      damageAsteroid(asteroid, bolt);
      if (bolt.pierce > 0) bolt.pierce -= 1;
      else {
        consumed = true;
        break;
      }
    }

    if (consumed) continue;
    if (bolt.life <= 0) continue;
    surviving.push(bolt);
  }
  state.bolts = surviving;
}

function updateRings(dt) {
  const surviving = [];
  for (const ring of state.rings) {
    ring.r += ring.speed * dt;
    ring.life -= dt;
    for (const asteroid of state.asteroids.slice()) {
      if (ring.hits.has(asteroid.id)) continue;
      if (Math.hypot(asteroid.x - ring.x, asteroid.y - ring.y) <= ring.r + asteroid.r) {
        ring.hits.add(asteroid.id);
        damageAsteroid(asteroid, ring);
      }
    }
    if (ring.life > 0) surviving.push(ring);
  }
  state.rings = surviving;
}

function updatePickups(dt) {
  const surviving = [];
  for (const pickup of state.pickups) {
    pickup.x += pickup.vx * dt;
    pickup.y += pickup.vy * dt;
    pickup.vx *= 0.985;
    pickup.vy *= 0.985;
    pickup.rot += dt * 1.6;
    pickup.life -= dt;
    if (pickup.life > 0) surviving.push(pickup);
  }
  state.pickups = surviving;
}

function updateEffects(dt) {
  state.particles = state.particles.filter((particle) => {
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vx *= 0.965;
    particle.vy *= 0.965;
    particle.life -= dt;
    return particle.life > 0;
  });
  state.ripples = state.ripples.filter((ripple) => {
    ripple.life -= dt;
    return ripple.life > 0;
  });
  state.floaters = state.floaters.filter((floater) => {
    floater.y -= dt * 0.05;
    floater.life -= dt;
    return floater.life > 0;
  });
}

// ------------------------------------------------------------------- events

/** Apply damage from a bolt/ring/splash source; returns true when it killed. */
function damageAsteroid(asteroid, source) {
  asteroid.hp -= source.damage ?? 1;
  if (source.slow && !asteroid.armored) {
    asteroid.slowTimer = Math.max(asteroid.slowTimer, source.slow);
  }
  if (asteroid.hp > 0) {
    asteroid.x += (source.vx ?? 0) * 0.004;
    asteroid.y += (source.vy ?? 0) * 0.004;
    explode(asteroid.x, asteroid.y, source.color ?? "#e2a45f", 0.5);
    return false;
  }

  if (source.splash) {
    for (const other of state.asteroids.slice()) {
      if (other === asteroid) continue;
      if (Math.hypot(other.x - asteroid.x, other.y - asteroid.y) <= source.splash) {
        damageAsteroid(other, { damage: 1, color: source.color });
      }
    }
  }
  killAsteroid(asteroid, source);
  return true;
}

function killAsteroid(asteroid, source) {
  const index = state.asteroids.indexOf(asteroid);
  if (index < 0) return; // A destroyed meteor must never reward twice.
  state.asteroids.splice(index, 1);
  fleet.reward(asteroid);

  const multiplier = comboMultiplier();
  const bonus = Math.round(asteroid.points * (1 + 0.1 * (state.level - 1)) * multiplier);
  state.score += bonus;
  state.destroyed += 1;
  state.killsInLevel += 1;

  state.combo += 1;
  state.comboTimer = COMBO_WINDOW;
  state.maxCombo = Math.max(state.maxCombo, state.combo);
  if (state.combo % 4 === 0) playSound("combo");

  state.flareProgress += 1;
  if (state.flareProgress >= FLARE_PER_CHARGE) {
    state.flareProgress -= FLARE_PER_CHARGE;
    if (state.flareCharges < MAX_FLARE) {
      state.flareCharges += 1;
      // Floaters sit below the badge so they never cover his face.
      addFloater(0, 0.16, "☀ 耀斑就绪 · 点击太阳", "#ffd08a");
      playSound("levelup");
      sayFrom(LINES.flareReady);
    }
  }

  // The snack pays off: a bite every so many kills brings a shield back.
  state.biteProgress += 1;
  if (state.biteProgress >= BITE_EVERY) {
    state.biteProgress = 0;
    if (state.shields < MAX_SHIELDS) {
      state.shields += 1;
      state.bite = 1;
      addFloater(0, 0.23, "干饭回盾 +1", "#ffb066");
      playSound("pickup");
      sayFrom(LINES.bite);
    }
  }

  explode(
    asteroid.x,
    asteroid.y,
    asteroid.boss ? "#ff9d7a" : "#e2a45f",
    asteroid.boss ? 2.6 : asteroid.points > 20 ? 1.6 : 1,
  );
  const label = state.combo >= 4 ? `+${bonus} ×${multiplier}` : `+${bonus}`;
  addFloater(asteroid.x, asteroid.y, label, state.combo >= 8 ? "#8ef0ff" : "#ffe6a8");

  if (asteroid.boss) {
    state.bossesKilled += 1;
    state.shake = 1.2;
    state.sunFlash = 0.4;
    state.banner = { text: "首领已被击毁", life: 2, maxLife: 2, color: "#9fe8ff" };
    sayFrom(LINES.bossKill);
    const distance = Math.hypot(asteroid.x, asteroid.y) || BOSS_SIEGE_RADIUS;
    for (let i = 0; i < 4; i += 1) spawnAsteroid("shard", { angle: random(0, TAU), distance });
    dropPickup(asteroid.x, asteroid.y, "shield");
    dropPickup(asteroid.x + 0.02, asteroid.y, "flare");
  } else if (asteroid.split > 0) {
    for (let i = 0; i < asteroid.split; i += 1) {
      spawnAsteroid("shard", {
        angle: Math.atan2(asteroid.y, asteroid.x) + random(-0.6, 0.6),
        distance: Math.hypot(asteroid.x, asteroid.y),
      });
    }
  } else if (Math.random() < 0.09) {
    dropPickup(asteroid.x, asteroid.y);
  }

  if (state.killsInLevel >= KILLS_PER_LEVEL) {
    state.killsInLevel = 0;
    state.level += 1;
    playSound("levelup");
    addFloater(0, 0.11, `等级 ${state.level}`, "#9fe8ff");
    if (state.level % BOSS_EVERY === 0) sayFrom(LINES.boss);
    else sayFrom(LINES.levelUp);
    if (state.level % BOSS_EVERY === 0) spawnBoss();
    persistState(true);
  }
  refreshHud();
}

function hitSun(asteroid, damage = 1) {
  const index = state.asteroids.indexOf(asteroid);
  if (index >= 0) state.asteroids.splice(index, 1);
  // After the run has ended the remaining asteroids simply burn up: without this
  // guard every later impact re-ran the end-game path and re-reported the run.
  if (state.phase !== "playing") return;
  state.shields -= damage;
  state.shake = 1;
  state.sunFlash = 1;
  state.sunHurt = 1;
  state.combo = 0;
  state.comboTimer = 0;
  explode(asteroid.x, asteroid.y, "#ff8a6b", 1.4);
  playSound("hurt");
  if (state.shields <= 1) sayFrom(LINES.lowShield);
  else sayFrom(LINES.hurt);
  refreshHud();
  if (state.shields <= 0) endGame();
}

/** Detonate one stored solar flare: heavy damage plus knockback to everything. */
function fireFlare() {
  if (state.phase !== "playing" || fleet.isPlanning()) return false;
  if (state.flareCharges <= 0) {
    addFloater(0, 0, `耀斑充能中 ${state.flareProgress}/${FLARE_PER_CHARGE}`, "#ffb3a7");
    return false;
  }
  state.flareCharges -= 1;
  state.shake = 1.4;
  state.sunFlash = 1;
  state.sunHurt = 0;
  state.flareFlash = FLARE_FLASH_LIFE;
  state.banner = { text: "☀ 帽子冲击波", life: 1.6, maxLife: 1.6, color: "#ffb066" };
  state.ripples.push({ x: 0, y: 0, life: 0.9, maxLife: 0.9, power: 3.2, color: "#ffd08a" });
  playSound("flare");
  sayFrom(LINES.flare);

  for (const asteroid of state.asteroids.slice()) {
    const distance = Math.hypot(asteroid.x, asteroid.y) || 1;
    asteroid.x += (asteroid.x / distance) * 0.03;
    asteroid.y += (asteroid.y / distance) * 0.03;
    damageAsteroid(asteroid, { damage: asteroid.boss ? 6 : 5, color: "#ffcf6b" });
  }
  refreshHud(true);
  return true;
}

function endGame() {
  if (state.phase === "gameover") return; // a finished run is reported exactly once
  state.phase = "gameover";
  state.lastRun = {
    score: state.score,
    level: state.level,
    destroyed: state.destroyed,
    playMs: Math.round(state.playMs),
    shieldsLeft: 0,
    maxCombo: state.maxCombo,
    bosses: state.bossesKilled,
  };
  playSound("over");
  showOverlay("gameover");
  persistState(true);
  reportRun(state.lastRun);
}

function startGame() {
  fleet.reset();
  state.phase = "playing";
  state.score = 0;
  state.level = 1;
  state.killsInLevel = 0;
  state.destroyed = 0;
  state.shields = START_SHIELDS;
  state.elapsed = 0;
  state.playMs = 0;
  state.spawnTimer = 1.6;
  state.grace = 1.1;
  state.combo = 0;
  state.comboTimer = 0;
  state.maxCombo = 0;
  state.flareCharges = 0;
  state.flareProgress = 0;
  state.tacticalFocus = 0;
  state.tacticalFocusCooldown = 0;
  state.tacticalFocusCount = 0;
  state.smartShots = 0;
  state.slowmo = 0;
  state.overdrive = 0;
  state.bossesSpawned = 0;
  state.bossesKilled = 0;
  state.collected = 0;
  state.allies = [];
  state.speech = null;
  state.sunHurt = 0;
  state.flareFlash = 0;
  state.bite = 0;
  state.biteProgress = 0;
  state.banner = null;
  state.asteroids = [];
  state.bolts = [];
  state.rings = [];
  state.pickups = [];
  state.particles = [];
  state.floaters = [];
  state.ripples = [];
  state.hover = null;
  state.hoverPickup = null;
  state.lastRun = null;
  for (const planet of PLANETS) {
    planet.cooldown = 0;
    planet.flash = 0;
  }
  hideOverlay();
  refreshHud(true);
  sayFrom(LINES.start);
  persistState(true);
}

function togglePause(force) {
  if (state.phase === "gameover" || state.phase === "ready") return;
  const pause = force ?? state.phase === "playing";
  state.phase = pause ? "paused" : "playing";
  if (pause) {
    showOverlay("paused");
  } else {
    hideOverlay();
    state.grace = 0.9;
  }
  refreshHud(true);
  persistState(true);
}

function setSpeed(next) {
  state.speed = next;
  els.btnSpeed.textContent = `${state.speed}×`;
  persistState(true);
}

function toggleSound() {
  state.soundOn = !state.soundOn;
  els.btnSound.textContent = state.soundOn ? "🔊" : "🔇";
  els.btnSound.setAttribute("aria-pressed", String(state.soundOn));
  if (state.soundOn) playSound("levelup");
  persistState(true);
}

/**
 * The HUD is repainted from the frame loop; the signature keeps that cheap by
 * skipping DOM writes while nothing the player can see has changed.
 */
let hudSignature = "";

function refreshHud(force = false) {
  fleet.sync();
  const buffs = [];
  if (state.slowmo > 0) buffs.push(`⏳${state.slowmo.toFixed(1)}`);
  if (state.overdrive > 0) buffs.push(`⚡${state.overdrive.toFixed(1)}`);
  if (state.allies.length > 0) {
    const charges = state.allies.reduce((sum, ally) => sum + ally.charges, 0);
    const longest = state.allies.reduce((best, ally) => Math.max(best, ally.life), 0);
    buffs.push(`🧢×${state.allies.length} 挡${charges} ${longest.toFixed(1)}`);
  }
  const buffText = buffs.join(" ");
  const topThreat = rankedThreats(1)[0];
  const threatText = !topThreat
    ? "安全"
    : topThreat.asteroid.boss && topThreat.asteroid.sieging
      ? "#1 首领压制"
      : Number.isFinite(topThreat.eta)
        ? `#1 ${topThreat.eta.toFixed(1)}s`
        : "#1 外圈";
  const signature = [
    state.score,
    state.best,
    state.level,
    state.killsInLevel,
    state.shields,
    state.combo,
    state.flareCharges,
    state.flareProgress,
    buffText,
    threatText,
    state.tacticalFocus > 0 ? state.tacticalFocus.toFixed(1) : "",
    state.phase,
  ].join("|");
  if (!force && signature === hudSignature) return;
  hudSignature = signature;

  els.score.textContent = String(state.score);
  els.best.textContent = state.best === null ? "–" : String(state.best);
  els.level.textContent = String(state.level);
  els.kills.textContent = `${state.killsInLevel}/${KILLS_PER_LEVEL}`;
  els.shields.textContent = "◆".repeat(Math.max(0, state.shields)) || "–";
  els.shields.dataset.low = String(state.shields <= 1);
  if (els.combo) {
    els.combo.textContent = state.combo >= 2 ? `${state.combo} 连 ×${comboMultiplier()}` : "–";
    els.combo.dataset.hot = String(state.combo >= 8);
  }
  if (els.flare) {
    els.flare.textContent = state.flareCharges
      ? "☀".repeat(state.flareCharges) + "·".repeat(MAX_FLARE - state.flareCharges)
      : `${state.flareProgress}/${FLARE_PER_CHARGE}`;
    els.flare.dataset.ready = String(state.flareCharges > 0);
  }
  if (els.buffs) els.buffs.textContent = buffText || "–";
  if (els.threat) {
    els.threat.textContent = state.tacticalFocus > 0
      ? `聚焦 ${state.tacticalFocus.toFixed(1)}s`
      : threatText;
    els.threat.dataset.critical = String(Boolean(topThreat?.critical));
    els.threat.dataset.focus = String(state.tacticalFocus > 0);
  }
  if (els.btnFocus) {
    els.btnFocus.dataset.ready = String(Boolean(topThreat) && state.phase === "playing");
  }
  els.btnPause.textContent = state.phase === "paused" ? "▶" : "⏸";
  els.btnPause.setAttribute("aria-pressed", String(state.phase === "paused"));
}

// ------------------------------------------------------------------ overlay

function hideOverlay() {
  els.overlay.classList.add("hidden");
  els.overlayCard.innerHTML = "";
}

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

/**
 * Leaderboard card. It doubles as the setup screen: when no endpoint answers, the
 * player can paste the leaderboard URL here and it is remembered for next time.
 */
function boardCard() {
  const { status, entries, total, name, endpoint, error, rank } = leaderboard.state;
  const rows = entries.length
    ? entries
        .map(
          (row) => `<tr class="${rank && row.rank === rank ? "mine" : ""}">
            <td class="rank r${row.rank <= 3 ? row.rank : ""}">${row.rank}</td>
            <td class="name">${escapeHtml(row.name)}</td>
            <td class="score">${row.score}</td>
            <td class="lvl">${row.level}</td>
            <td class="combo">×${row.maxCombo}</td>
          </tr>`,
        )
        .join("")
    : `<tr><td colspan="5" class="empty">${
        status === "ready" ? "还没有成绩，快去打一局" : "排行榜未连接"
      }</td></tr>`;

  const statusLine =
    status === "ready"
      ? `已连接${endpoint ? ` · ${escapeHtml(endpoint)}` : ""}${total ? ` · 共 ${total} 条` : ""}`
      : status === "error"
        ? `连接失败：${escapeHtml(error)}`
        : status === "unknown"
          ? "正在检测…"
          : "未连接（可以填下面的地址接入公网排行榜）";

  return `
    <h2>排行榜 <span class="tag">TOP 20</span></h2>
    <p class="meta">${statusLine}${rank ? ` · 你上一局第 <b>${rank}</b> 名` : ""}</p>
    <table class="board">
      <thead><tr><th>#</th><th>玩家</th><th>分数</th><th>等级</th><th>连击</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="board-form">
      <label><span>昵称</span><input id="lb-name" maxlength="12" value="${escapeHtml(name)}" placeholder="上榜用的名字" /></label>
      <label><span>排行榜地址</span><input id="lb-endpoint" value="${escapeHtml(endpoint)}" placeholder="留空 = 与游戏同源" /></label>
      <div class="actions">
        <button class="primary" data-action="board-save">保存并刷新</button>
        <button data-action="board-refresh">刷新</button>
        <button data-action="board-close">返回游戏</button>
      </div>
    </div>
    <p class="meta">成绩会在每局结束时自动提交。服务端会拒绝不合理的分数并限制提交频率。</p>`;
}

/** Pause the run while the board is open, then put the player back where they were. */
let boardResume = false;

async function openLeaderboard() {
  boardResume = state.phase === "playing";
  if (boardResume) togglePause(true);
  showOverlay("board");
  await leaderboard.refresh(20);
  if (els.overlay.dataset.kind === "board") showOverlay("board");
}

function closeLeaderboard() {
  hideOverlay();
  if (boardResume && state.phase === "paused") togglePause(false);
  boardResume = false;
}

function recordSourceNote() {
  if (host.ready) return "";
  if (host.local) return " · 本地网页模式（成绩写入战绩）";
  if (host.store) return " · 本机存档模式（成绩存在这台浏览器）";
  return " · 离线预览模式（成绩不会保存）";
}

function leaderboardNote() {
  const { status, total, rank } = leaderboard.state;
  if (status === "ready") {
    return ` · 🏆 排行榜已连接${total ? `（共 ${total} 条）` : ""}${rank ? `，上局第 ${rank} 名` : ""}`;
  }
  if (status === "error") return " · 🏆 排行榜连接失败";
  if (status === "off") return "";
  return "";
}

function showOverlay(kind) {
  const best = state.best === null ? "–" : state.best;
  const roster = PLANETS.map((planet) => `${planet.name}·${planet.weapon.name}`).join(" · ");
  const loot = Object.values(POWERUPS)
    .map((entry) => `${entry.glyph}${entry.label}`)
    .join(" / ");
  const cards = {
    ready: `
      <h2>太阳系行星防御 <span class="tag">PLUS 2 · 导航版</span></h2>
      <div class="who">
        <img class="avatar" src="${SUN_PORTRAIT}" alt="太阳本尊" />
        <div>
          <b>太阳本尊</b>
          <span>橙帽 · 蓝白校服 · 秋游值班中（还在吃）</span>
        </div>
      </div>
      <p>八颗行星沿各自轨道公转。小行星从外圈冲向太阳——点击行星发射脉冲拦截它们，
      护盾耗尽即结束。点到小行星时，最近的行星会自动开火。</p>
      <ul class="facts">
        <li><b>每颗行星武器不同</b>：${roster}</li>
        <li><b>连击</b>：${COMBO_WINDOW} 秒内连续击杀累积连击，每 4 连 +0.5 倍分数（最高 3 倍）</li>
        <li><b>道具</b>：击落小行星会掉落可点击的道具：${loot}</li>
        <li><b>帽子反弹</b>：橙帽绕太阳公转，<b>撞到的小行星会被弹回外圈</b>（每顶 ${CAP_CHARGES} 次，最多 ${MAX_CAPS} 顶，${CAP_LIFE} 秒）——防守用，不伤敌</li>
        <li><b>干饭回盾</b>：每 ${BITE_EVERY} 次击杀他吃一口，<b>护盾 +1</b>（上限 ${MAX_SHIELDS}）——所以这版比 PLUS 更能扛</li>
        <li><b>太阳耀斑</b>：每 ${FLARE_PER_CHARGE} 次击杀充能 1 次，<b>点击太阳</b>引爆——顺便把帽子吹飞（最多存 ${MAX_FLARE} 次）</li>
        <li><b>敌人</b>：彗星快、分裂体死后分裂、装甲体耐打；每 ${BOSS_EVERY} 级出现<b>首领</b>，它停在轨道上不断放出小行星</li>
        <li><b>金币布阵</b>：击杀陨石自动收金币；按 <kbd>B</kbd> 打开背包，8 金币招募 3 颗小行星，全图选位自动攻击，3 个同种同星自动合成（最高 3 星）。布阵时暂停战斗。</li>
        <li><b>危机导航</b>：中后期自动标出 3 条最危险航路；危机堆叠时短暂减速且暂停刷怪。按 <kbd>Q</kbd>（或点右上角瞄准键）让最合适的就绪行星拦截 #1</li>
        <li>每击落 ${KILLS_PER_LEVEL} 颗升一级，来袭更密、更快</li>
        <li>快捷键：<kbd>Q</kbd> 智能拦截 · <kbd>空格</kbd> 暂停 · <kbd>F</kbd> 耀斑 · <kbd>R</kbd> 重开 · <kbd>M</kbd> 静音 · <kbd>1</kbd>/<kbd>2</kbd> 变速</li>
      </ul>
      <div class="actions">
        <button class="primary" data-action="start">开始游戏</button>
        <button data-action="board-open">🏆 排行榜</button>
      </div>
      <p class="meta">历史最高：<b>${best}</b>${recordSourceNote()}${leaderboardNote()}</p>`,
    paused: `
      <h2>已暂停</h2>
      <div class="who">
        <img class="avatar" src="${SUN_PORTRAIT}" alt="太阳本尊" />
        <div>
          <b>太阳本尊</b>
          <span>“先歇会儿，饭要凉了……”</span>
        </div>
      </div>
      <p>得分 <b>${state.score}</b> · 等级 <b>${state.level}</b> · 击落 <b>${state.destroyed}</b></p>
      <p class="meta">最高连击 <b>${state.maxCombo}</b> · 耀斑存量 <b>${state.flareCharges}</b> · 拾取道具 <b>${state.collected}</b> · 击毁首领 <b>${state.bossesKilled}</b></p>
      <div class="actions">
        <button class="primary" data-action="resume">继续</button>
        <button data-action="restart">重新开始</button>
      </div>`,
    gameover: `
      <h2>太阳护盾耗尽</h2>
      <div class="who">
        <img class="avatar" src="${SUN_PORTRAIT}" alt="太阳本尊" />
        <div>
          <b>太阳本尊</b>
          <span>“帽子没了，饭也没吃完……”</span>
        </div>
      </div>
      <p class="score">${state.score}<span>分</span></p>
      <p>等级 ${state.level} · 击落 ${state.destroyed} 颗 · 用时 ${Math.round(state.playMs / 1000)} 秒</p>
      <p class="meta">最高连击 <b>${state.maxCombo}</b> · 击毁首领 <b>${state.bossesKilled}</b> · 拾取道具 <b>${state.collected}</b></p>
      <div class="actions">
        <button class="primary" data-action="restart">再来一局</button>
        <button data-action="board-open">🏆 排行榜</button>
        ${host.ready ? '<button data-action="sync">把成绩发给助手</button>' : ""}
      </div>
      <p class="meta" id="record-note">正在存档…</p>`,
    board: boardCard(),
  };
  els.overlayCard.innerHTML = cards[kind] ?? "";
  els.overlay.classList.remove("hidden");
  els.overlay.dataset.kind = kind;
}

// ------------------------------------------------------------------- render

function render(time) {
  const seconds = time / 1000;
  ctx.save();
  if (state.shake > 0) {
    const amount = state.shake * 6;
    ctx.translate(random(-amount, amount), random(-amount, amount));
  }
  drawBackground(seconds);
  drawOrbits();
  drawSun(seconds);
  drawAllies(seconds);
  drawPickups(seconds);
  drawThreatRoutes();
  drawAsteroids();
  drawRings();
  drawBolts();
  drawPlanets(seconds);
  fleet.draw(ctx, view);
  drawEffects();
  drawSpeech();
  drawFlareFlash();
  drawBossBar();
  drawBanner();
  drawDangerVignette();
  drawTacticalFocus();
  ctx.restore();
}

function drawBackground(seconds) {
  const slow = state.slowmo > 0;
  const gradient = ctx.createRadialGradient(view.cx, view.cy, view.unit * 0.05, view.cx, view.cy, view.unit * 0.85);
  gradient.addColorStop(0, slow ? "#0d1a33" : "#101a30");
  gradient.addColorStop(0.55, "#0a1020");
  gradient.addColorStop(1, "#05070f");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, view.w, view.h);

  for (const star of state.stars) {
    const alpha = 0.28 + 0.34 * (0.5 + 0.5 * Math.sin(seconds * star.rate + star.phase));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#cfe2ff";
    ctx.beginPath();
    ctx.arc(star.x, star.y, star.r, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawOrbits() {
  ctx.lineWidth = 1;
  for (const planet of PLANETS) {
    ctx.strokeStyle = `rgba(140, 180, 255, ${planet.id === "earth" ? 0.18 : 0.1})`;
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, planet.a * view.unit, 0, TAU);
    ctx.stroke();
  }
}

function drawSun(seconds) {
  const radius = SUN_RADIUS * view.unit;
  const pulse = 1 + 0.03 * Math.sin(seconds * 1.7);

  // A charged flare makes the sun itself the obvious next click.
  if (state.flareCharges > 0) {
    ctx.globalAlpha = 0.4 + 0.25 * Math.sin(seconds * 3.4);
    ctx.strokeStyle = "#ffd08a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, radius * (2 + 0.12 * Math.sin(seconds * 2.2)), 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const glow = ctx.createRadialGradient(view.cx, view.cy, radius * 0.25, view.cx, view.cy, radius * 3.4);
  glow.addColorStop(0, "rgba(255, 214, 140, 0.55)");
  glow.addColorStop(0.35, "rgba(255, 158, 74, 0.16)");
  glow.addColorStop(1, "rgba(255, 120, 40, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(view.cx, view.cy, radius * 3.4, 0, TAU);
  ctx.fill();

  const body = ctx.createRadialGradient(
    view.cx - radius * 0.25,
    view.cy - radius * 0.3,
    radius * 0.1,
    view.cx,
    view.cy,
    radius * pulse,
  );
  body.addColorStop(0, "#fff6d8");
  body.addColorStop(0.45, "#ffcf6b");
  body.addColorStop(1, "#ff8a2b");

  // The core itself: his school-trip photo, framed as a circular badge.
  const face = radius * SUN_VISUAL_SCALE;
  if (spriteReady(sprites.sun)) {
    // A bite squashes the badge sideways for a moment, like a chew.
    const chew = state.bite > 0 ? state.bite * Math.sin((1 - state.bite) * TAU * 2) : 0;
    const breathing = 1 + 0.014 * Math.sin(seconds * 2.3);
    const jitter = state.sunHurt > 0 ? Math.sin(seconds * 62) * 0.05 * state.sunHurt : 0;
    ctx.save();
    ctx.translate(view.cx, view.cy);
    ctx.rotate(Math.sin(seconds * 0.63) * 0.022 + jitter);
    ctx.scale(breathing * (1 + 0.05 * chew), breathing * (1 - 0.05 * chew));
    ctx.beginPath();
    ctx.arc(0, 0, face, 0, TAU);
    ctx.clip();
    ctx.drawImage(sprites.sun, -face, -face, face * 2, face * 2);
    if (state.sunHurt > 0) {
      ctx.globalAlpha = state.sunHurt * 0.45;
      ctx.fillStyle = "#ff4a36";
      ctx.fillRect(-face, -face, face * 2, face * 2);
      ctx.globalAlpha = 1;
    }
    // Glass: a soft sheen sweeping the upper-left of the badge.
    const sheen = ctx.createLinearGradient(-face, -face, face * 0.4, face * 0.6);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.28)");
    sheen.addColorStop(0.45, "rgba(255, 255, 255, 0.05)");
    sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(-face, -face, face * 2, face * 2);
    ctx.restore();

    // Badge ring, in the cap's orange while a flare is stored.
    const charged = state.flareCharges > 0;
    ctx.strokeStyle = charged
      ? `rgba(255, 138, 60, ${0.75 + 0.25 * Math.sin(seconds * 3.4)})`
      : "rgba(255, 236, 190, 0.85)";
    ctx.lineWidth = Math.max(2, face * 0.1);
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, face + face * 0.04, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(90, 70, 50, 0.5)";
    ctx.lineWidth = Math.max(1, face * 0.03);
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, face + face * 0.1, 0, TAU);
    ctx.stroke();
  } else {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, radius * pulse, 0, TAU);
    ctx.fill();
  }

  if (state.sunFlash > 0) {
    // A hot gradient reads as a flash; a flat red disc reads as a small planet.
    const spread = radius * (1.6 + (1 - state.sunFlash) * 1.4);
    const flash = ctx.createRadialGradient(view.cx, view.cy, radius * 0.2, view.cx, view.cy, spread);
    flash.addColorStop(0, `rgba(255, 246, 216, ${state.sunFlash * 0.85})`);
    flash.addColorStop(0.45, `rgba(255, 176, 96, ${state.sunFlash * 0.45})`);
    flash.addColorStop(1, "rgba(255, 90, 50, 0)");
    ctx.fillStyle = flash;
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, spread, 0, TAU);
    ctx.fill();
  }
}

/**
 * The cap cut out of the photo, orbiting the sun on a short tether. Its remaining
 * parries are drawn as pips around the ring so the player can see it wearing out.
 */
function drawAllies(seconds) {
  for (const ally of state.allies) {
    const x = toScreenX(ally.x);
    const y = toScreenY(ally.y);
    const size = Math.max(10, view.unit * 0.019);
    const fading = ally.life < 3 || ally.charges <= 1;
    const alpha = fading ? 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(seconds * 12)) : 1;
    const bob = 1 + 0.07 * Math.sin(seconds * 4.2 + ally.angle);

    ctx.globalAlpha = alpha;
    // Tether back to the sun so it is obvious who this belongs to.
    ctx.strokeStyle = "rgba(255, 138, 60, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(view.cx, view.cy);
    ctx.lineTo(x, y);
    ctx.stroke();

    ctx.save();
    ctx.translate(x, y);
    if (spriteReady(sprites.cap)) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, TAU);
      ctx.clip();
      ctx.drawImage(sprites.cap, -size * bob, -size * bob, size * 2 * bob, size * 2 * bob);
      ctx.restore();
    } else {
      // Fallback when the sprite cannot be decoded: a bare orange disc.
      ctx.fillStyle = "rgba(255, 138, 60, 0.35)";
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, TAU);
      ctx.fill();
    }
    ctx.strokeStyle = "#ff8a3c";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, TAU);
    ctx.stroke();

    // Charge pips: one dot per remaining parry.
    for (let i = 0; i < CAP_CHARGES; i += 1) {
      const angle = -Math.PI / 2 + (i / CAP_CHARGES) * TAU;
      ctx.beginPath();
      ctx.arc(
        Math.cos(angle) * (size + 4),
        Math.sin(angle) * (size + 4),
        1.6,
        0,
        TAU,
      );
      ctx.fillStyle = i < ally.charges ? "#ffd08a" : "rgba(255, 208, 138, 0.25)";
      ctx.fill();
    }

    if (ally.flash > 0) {
      ctx.globalAlpha = alpha * ally.flash * 2;
      ctx.strokeStyle = "#fff3c4";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, size + 5 * (1 - ally.flash), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

/** Speech bubble for the sun's current line. */
function drawSpeech() {
  if (!state.speech) return;
  const life = state.speech.life;
  const alpha = life < 0.4 ? life / 0.4 : 1;
  const face = SUN_RADIUS * SUN_VISUAL_SCALE * view.unit;
  const x = view.cx + face * 0.75;
  const y = view.cy - face * 1.5;

  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = "600 13px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const width = ctx.measureText(state.speech.text).width + 20;
  ctx.fillStyle = "rgba(9, 14, 26, 0.88)";
  ctx.beginPath();
  ctx.roundRect(x, y - 13, width, 26, 9);
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 217, 74, 0.55)";
  ctx.lineWidth = 1;
  ctx.stroke();
  // Tail pointing back at the mirror.
  ctx.fillStyle = "rgba(9, 14, 26, 0.88)";
  ctx.beginPath();
  ctx.moveTo(x, y - 1);
  ctx.lineTo(x - 9, y + 7);
  ctx.lineTo(x, y + 8);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ffeec2";
  ctx.fillText(state.speech.text, x + 10, y);
  ctx.globalAlpha = 1;
}

/**
 * The flare blows his cap off: three spinning caps fly outward with a bright
 * shockwave ring, and the badge flashes behind them.
 */
function drawFlareFlash() {
  if (state.flareFlash <= 0) return;
  const progress = 1 - state.flareFlash / FLARE_FLASH_LIFE;
  const alpha = clamp(1 - progress, 0, 1);
  const face = view.unit * 0.0675;

  // The badge itself flashes hot for a moment.
  if (spriteReady(sprites.sun)) {
    const grow = face * (1 + progress * 0.6);
    ctx.save();
    ctx.globalAlpha = clamp((1 - progress) * 0.5, 0, 1);
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, grow, 0, TAU);
    ctx.clip();
    ctx.drawImage(sprites.sun, view.cx - grow, view.cy - grow, grow * 2, grow * 2);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  ctx.globalAlpha = alpha * 0.7;
  ctx.strokeStyle = "#ffb066";
  ctx.lineWidth = 3 + 12 * alpha;
  ctx.beginPath();
  ctx.arc(view.cx, view.cy, view.unit * (0.12 + progress * 0.5), 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 1;

  ctx.globalAlpha = alpha * 0.85;
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * TAU + 0.6;
    const fly = view.unit * (0.12 + progress * 0.44);
    const spin = progress * (i % 2 === 0 ? 7 : -7);
    const size = view.unit * (0.045 - progress * 0.015);
    ctx.save();
    ctx.translate(view.cx + Math.cos(angle) * fly, view.cy + Math.sin(angle) * fly);
    ctx.rotate(spin);
    if (spriteReady(sprites.cap)) {
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, TAU);
      ctx.clip();
      ctx.drawImage(sprites.cap, -size, -size, size * 2, size * 2);
    } else {
      ctx.fillStyle = "#ff8a3c";
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function drawPlanets(seconds) {
  for (const planet of PLANETS) {
    const x = toScreenX(planet.x);
    const y = toScreenY(planet.y);
    const radius = planet.r * view.unit;
    const hovered = state.hover === planet.id;

    if (planet.ring) drawRing(x, y, radius, false);
    drawSphere(x, y, radius, planet, hovered);
    if (planet.ring) drawRing(x, y, radius, true);

    if (planet.moon) {
      const angle = seconds * 2.1;
      const mx = x + Math.cos(angle) * radius * 2.3;
      const my = y + Math.sin(angle) * radius * 2.3;
      ctx.fillStyle = "#cfd6e4";
      ctx.beginPath();
      ctx.arc(mx, my, Math.max(1.4, radius * 0.28), 0, TAU);
      ctx.fill();
    }

    if (state.overdrive > 0 || planet.flash > 0) {
      ctx.globalAlpha = state.overdrive > 0 ? 0.45 : planet.flash * 1.6;
      ctx.strokeStyle = state.overdrive > 0 ? "#facc15" : "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, radius + 4, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (planet.cooldown > 0) {
      const ratio = clamp(planet.cooldown / planet.weapon.cooldown, 0, 1);
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, radius + 6, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - ratio));
      ctx.stroke();
    } else {
      ctx.strokeStyle = hovered ? "rgba(160, 220, 255, 0.95)" : "rgba(150, 210, 255, 0.28)";
      ctx.setLineDash([3, 5]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, radius + 6, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (hovered) {
      ctx.font = "600 12px system-ui, -apple-system, 'Segoe UI', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const label = `${planet.name} · ${planet.weapon.name}｜${planet.weapon.hint}`;
      const width = ctx.measureText(label).width + 16;
      ctx.fillStyle = "rgba(8, 12, 22, 0.78)";
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - radius - 32, width, 21, 6);
      ctx.fill();
      ctx.fillStyle = "#e8f2ff";
      ctx.fillText(label, x, y - radius - 15);
    }
  }
}

function drawSphere(x, y, radius, planet, hovered) {
  const sunX = view.cx;
  const sunY = view.cy;
  const dx = sunX - x;
  const dy = sunY - y;
  const length = Math.hypot(dx, dy) || 1;
  const lx = x + (dx / length) * radius * 0.5;
  const ly = y + (dy / length) * radius * 0.5;
  const gradient = ctx.createRadialGradient(lx, ly, radius * 0.08, x, y, radius * 1.1);
  gradient.addColorStop(0, planet.light);
  gradient.addColorStop(0.5, planet.color);
  gradient.addColorStop(1, planet.shadow);
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();

  if (planet.bands && radius > 6) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.clip();
    ctx.strokeStyle = "rgba(120, 78, 46, 0.4)";
    ctx.lineWidth = Math.max(1, radius * 0.16);
    for (let i = -1; i <= 1; i += 1) {
      ctx.beginPath();
      ctx.ellipse(x, y + i * radius * 0.46, radius * 1.02, radius * 0.16, 0, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (hovered) {
    ctx.strokeStyle = "rgba(190, 235, 255, 0.85)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, radius + 2, 0, TAU);
    ctx.stroke();
  }
}

function drawRing(x, y, radius, front) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 0.42);
  ctx.beginPath();
  if (front) {
    ctx.arc(0, 0, radius * 1.85, 0, Math.PI);
  } else {
    ctx.arc(0, 0, radius * 1.85, Math.PI, TAU);
  }
  ctx.strokeStyle = front ? "rgba(232, 210, 152, 0.9)" : "rgba(210, 190, 140, 0.5)";
  ctx.lineWidth = Math.max(2, radius * 0.5);
  ctx.stroke();
  ctx.restore();
}

/** Numbered collision routes turn a late-game cloud into three readable choices. */
function drawThreatRoutes() {
  if (state.phase !== "playing") return;
  const threats = rankedThreats();
  const colors = ["#ff7869", "#ffbf69", "#7dd3fc"];
  threats.forEach((threat, index) => {
    const asteroid = threat.asteroid;
    const x = toScreenX(asteroid.x);
    const y = toScreenY(asteroid.y);
    const color = colors[index] ?? colors[colors.length - 1];
    const pulse = 0.65 + 0.35 * Math.sin(state.elapsed * 5 + index);

    ctx.save();
    ctx.globalAlpha = index === 0 ? 0.5 + pulse * 0.35 : 0.28 + pulse * 0.18;
    ctx.strokeStyle = color;
    ctx.lineWidth = index === 0 ? 2 : 1.2;
    ctx.setLineDash(index === 0 ? [7, 6] : [4, 8]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(view.cx, view.cy);
    ctx.stroke();
    ctx.setLineDash([]);

    const badgeX = x + Math.max(13, asteroid.r * view.unit + 8);
    const badgeY = y - Math.max(13, asteroid.r * view.unit + 8);
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = "rgba(7, 12, 24, 0.9)";
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, index === 0 ? 12 : 10, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.font = `800 ${index === 0 ? 12 : 10}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(index + 1), badgeX, badgeY + 0.5);

    if (index === 0) {
      const etaLabel = asteroid.boss && asteroid.sieging
        ? "压制中"
        : Number.isFinite(threat.eta)
          ? `${threat.eta.toFixed(1)}s`
          : "外移";
      ctx.font = "700 10px system-ui, -apple-system, 'Segoe UI', sans-serif";
      const labelWidth = ctx.measureText(etaLabel).width + 10;
      ctx.fillStyle = "rgba(7, 12, 24, 0.86)";
      ctx.beginPath();
      ctx.roundRect(badgeX - labelWidth / 2, badgeY + 14, labelWidth, 16, 5);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillText(etaLabel, badgeX, badgeY + 22);
    }
    ctx.restore();
  });
}

function drawTacticalFocus() {
  if (state.tacticalFocus <= 0 || state.phase !== "playing") return;
  const progress = state.tacticalFocus / TACTICAL_FOCUS_DURATION;
  ctx.save();
  ctx.strokeStyle = `rgba(125, 211, 252, ${0.18 + progress * 0.28})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(view.cx, view.cy, view.unit * (0.49 - (1 - progress) * 0.03), 0, TAU);
  ctx.stroke();
  ctx.fillStyle = `rgba(80, 170, 255, ${0.025 + progress * 0.035})`;
  ctx.fillRect(0, 0, view.w, view.h);
  ctx.restore();
}

function asteroidPalette(asteroid) {
  if (asteroid.boss) return { light: "#d08a72", dark: "#421f28", edge: "rgba(255, 158, 138, 0.8)" };
  if (asteroid.kind === "comet") return { light: "#dff2ff", dark: "#5f7f9c", edge: "rgba(200, 240, 255, 0.6)" };
  if (asteroid.kind === "splitter") return { light: "#9d86b8", dark: "#3c2f4d", edge: "rgba(214, 180, 255, 0.5)" };
  if (asteroid.kind === "armored") return { light: "#b9c2cc", dark: "#3d444d", edge: "rgba(210, 230, 255, 0.6)" };
  if (asteroid.kind === "shard") return { light: "#a58a6a", dark: "#3f362f", edge: "rgba(255, 226, 178, 0.3)" };
  return {
    light: asteroid.maxHp > 2 ? "#a58a6a" : "#8d8177",
    dark: "#4a423c",
    edge: "rgba(255, 226, 178, 0.35)",
  };
}

function drawAsteroids() {
  for (const asteroid of state.asteroids) {
    const x = toScreenX(asteroid.x);
    const y = toScreenY(asteroid.y);
    const radius = asteroid.r * view.unit;
    const distance = Math.hypot(asteroid.x, asteroid.y);
    const palette = asteroidPalette(asteroid);

    if (asteroid.kind === "comet") {
      const speed = Math.hypot(asteroid.vx, asteroid.vy) || 1;
      const tailX = toScreenX(asteroid.x - (asteroid.vx / speed) * 0.05);
      const tailY = toScreenY(asteroid.y - (asteroid.vy / speed) * 0.05);
      const tail = ctx.createLinearGradient(x, y, tailX, tailY);
      tail.addColorStop(0, "rgba(200, 240, 255, 0.55)");
      tail.addColorStop(1, "rgba(200, 240, 255, 0)");
      ctx.strokeStyle = tail;
      ctx.lineWidth = Math.max(1.5, radius * 1.1);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(tailX, tailY);
      ctx.stroke();
    }

    if (asteroid.slowTimer > 0) {
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = "#a5f3fc";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, radius + 5, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    asteroid.verts.forEach((factor, index) => {
      const angle = (index / asteroid.verts.length) * TAU + asteroid.rot;
      const px = Math.cos(angle) * radius * factor;
      const py = Math.sin(angle) * radius * factor;
      if (index === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    const gradient = ctx.createRadialGradient(-radius * 0.3, -radius * 0.3, radius * 0.1, 0, 0, radius);
    gradient.addColorStop(0, palette.light);
    gradient.addColorStop(1, palette.dark);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = palette.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (asteroid.armored) {
      ctx.strokeStyle = asteroid.boss ? "rgba(255, 176, 150, 0.75)" : "rgba(220, 235, 255, 0.5)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, radius * 1.22, 0, TAU);
      ctx.stroke();
    }
    if (asteroid.boss) {
      // Glowing inner rings read as molten cracks in the boss's crust.
      ctx.strokeStyle = "rgba(255, 132, 104, 0.5)";
      ctx.lineWidth = Math.max(1.5, radius * 0.09);
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.66, 0.4, 0.4 + Math.PI * 1.25);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, radius * 0.4, 2.6, 2.6 + Math.PI * 1.1);
      ctx.stroke();
    }
    ctx.restore();

    if (asteroid.maxHp > 1 && !asteroid.boss) {
      ctx.strokeStyle = "rgba(255, 190, 120, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, radius + 3.5, 0, TAU * (asteroid.hp / asteroid.maxHp));
      ctx.stroke();
    }

    if (distance < URGENT_DISTANCE && !asteroid.boss) {
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 6);
      ctx.strokeStyle = `rgba(255, 96, 84, ${0.35 + pulse * 0.45})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, radius + 7 + pulse * 3, 0, TAU);
      ctx.stroke();
    }
  }
}

/**
 * Pickup icons are drawn as vector paths rather than emoji: a canvas emoji glyph
 * is rendered in the current fillStyle on platforms without a colour emoji font,
 * which would paint a near-black icon onto the near-black pickup diamond.
 */
function drawPickupGlyph(kind, size) {
  const s = size * 0.68;
  ctx.lineWidth = Math.max(1.6, size * 0.15);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (kind === "shield") {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.85, -s * 0.55);
    ctx.lineTo(s * 0.85, s * 0.1);
    ctx.quadraticCurveTo(s * 0.85, s * 0.85, 0, s);
    ctx.quadraticCurveTo(-s * 0.85, s * 0.85, -s * 0.85, s * 0.1);
    ctx.lineTo(-s * 0.85, -s * 0.55);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.34);
    ctx.lineTo(0, s * 0.34);
    ctx.moveTo(-s * 0.34, 0);
    ctx.lineTo(s * 0.34, 0);
    ctx.stroke();
  } else if (kind === "slow") {
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, -s * 0.85);
    ctx.lineTo(s * 0.72, -s * 0.85);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, s * 0.85);
    ctx.lineTo(s * 0.72, s * 0.85);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.stroke();
  } else if (kind === "spark") {
    ctx.beginPath();
    ctx.moveTo(s * 0.3, -s);
    ctx.lineTo(-s * 0.6, s * 0.12);
    ctx.lineTo(-s * 0.05, s * 0.12);
    ctx.lineTo(-s * 0.3, s);
    ctx.lineTo(s * 0.6, -s * 0.12);
    ctx.lineTo(s * 0.05, -s * 0.12);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.36, 0, TAU);
    ctx.fill();
    for (let i = 0; i < 8; i += 1) {
      const angle = (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * s * 0.58, Math.sin(angle) * s * 0.58);
      ctx.lineTo(Math.cos(angle) * s * 0.95, Math.sin(angle) * s * 0.95);
      ctx.stroke();
    }
  }
  ctx.lineCap = "butt";
}

function drawPickups(seconds) {
  for (const pickup of state.pickups) {
    const spec = POWERUPS[pickup.type] ?? POWERUPS.flare;
    const x = toScreenX(pickup.x);
    const y = toScreenY(pickup.y);
    const size = Math.max(11, view.unit * 0.022);
    const blink = pickup.life < 2.5 ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(seconds * 12)) : 1;
    const hovered = state.hoverPickup === pickup.id;

    ctx.save();
    ctx.globalAlpha = blink;
    ctx.translate(x, y);
    ctx.rotate(pickup.rot);
    ctx.beginPath();
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * TAU;
      const extent = size * (hovered ? 1.16 : 1);
      const px = Math.cos(angle) * extent;
      const py = Math.sin(angle) * extent;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = "rgba(8, 12, 22, 0.82)";
    ctx.fill();
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Un-rotate so the icon stays upright while the diamond spins.
    ctx.rotate(-pickup.rot);
    ctx.strokeStyle = spec.color;
    ctx.fillStyle = spec.color;
    drawPickupGlyph(pickup.type, size);
    ctx.restore();
    ctx.globalAlpha = 1;
  }
}

function drawRings() {
  for (const ring of state.rings) {
    const alpha = clamp(ring.life / ring.maxLife, 0, 1);
    ctx.globalAlpha = 0.25 + alpha * 0.55;
    ctx.strokeStyle = ring.color;
    ctx.lineWidth = Math.max(2, 0.02 * view.unit * (0.6 + alpha));
    ctx.beginPath();
    ctx.arc(toScreenX(ring.x), toScreenY(ring.y), ring.r * view.unit, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawBolts() {
  for (const bolt of state.bolts) {
    if (bolt.trail.length > 1) {
      ctx.strokeStyle = bolt.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = bolt.damage >= 3 ? 3.6 : 2.4;
      ctx.beginPath();
      bolt.trail.forEach((point, index) => {
        const x = toScreenX(point.x);
        const y = toScreenY(point.y);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    const x = toScreenX(bolt.x);
    const y = toScreenY(bolt.y);
    const glow = ctx.createRadialGradient(x, y, 0.5, x, y, bolt.size);
    glow.addColorStop(0, "#ffffff");
    glow.addColorStop(0.4, bolt.color);
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, bolt.size, 0, TAU);
    ctx.fill();
  }
}

function drawEffects() {
  for (const particle of state.particles) {
    const alpha = Math.max(0, particle.life / particle.maxLife);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = particle.color;
    ctx.beginPath();
    ctx.arc(toScreenX(particle.x), toScreenY(particle.y), Math.max(0.6, particle.r * view.unit), 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const ripple of state.ripples) {
    const progress = 1 - ripple.life / ripple.maxLife;
    ctx.globalAlpha = (1 - progress) * 0.65;
    ctx.strokeStyle = ripple.color ?? "#ffd9a0";
    ctx.lineWidth = 2 * (1 - progress) + 0.5;
    ctx.beginPath();
    ctx.arc(
      toScreenX(ripple.x),
      toScreenY(ripple.y),
      progress * (0.05 + 0.05 * ripple.power) * view.unit,
      0,
      TAU,
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "700 14px system-ui, -apple-system, 'Segoe UI', sans-serif";
  for (const floater of state.floaters) {
    ctx.globalAlpha = Math.max(0, floater.life / floater.maxLife);
    ctx.fillStyle = floater.color;
    ctx.fillText(floater.text, toScreenX(floater.x), toScreenY(floater.y));
  }
  ctx.globalAlpha = 1;
}

function drawBossBar() {
  let boss = null;
  for (const asteroid of state.asteroids) {
    if (asteroid.boss && (!boss || asteroid.hp > boss.hp)) boss = asteroid;
  }
  if (!boss) return;

  const width = Math.min(420, view.w * 0.62);
  const height = 9;
  const x = view.cx - width / 2;
  const y = 58;

  ctx.fillStyle = "rgba(8, 12, 22, 0.72)";
  ctx.beginPath();
  ctx.roundRect(x - 6, y - 20, width + 12, height + 26, 9);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, 5);
  ctx.fill();
  const bar = ctx.createLinearGradient(x, y, x + width, y);
  bar.addColorStop(0, "#ff8a6b");
  bar.addColorStop(1, "#ffcf6b");
  ctx.fillStyle = bar;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(2, width * clamp(boss.hp / boss.maxHp, 0, 1)), height, 5);
  ctx.fill();

  ctx.font = "700 12px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#ffd9c9";
  ctx.fillText(`首领 ${boss.hp}/${boss.maxHp}`, view.cx, y - 5);
  ctx.textBaseline = "middle";
}

function drawBanner() {
  if (!state.banner) return;
  const progress = 1 - state.banner.life / state.banner.maxLife;
  const alpha = state.banner.life < 0.5 ? state.banner.life / 0.5 : Math.min(1, progress * 6);
  const y = view.cy - view.unit * 0.3;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = "800 30px system-ui, -apple-system, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // Announcements land on top of a busy field, so they get their own backdrop.
  const width = ctx.measureText(state.banner.text).width + 44;
  ctx.fillStyle = "rgba(6, 10, 20, 0.74)";
  ctx.beginPath();
  ctx.roundRect(view.cx - width / 2, y - 25, width, 50, 13);
  ctx.fill();
  ctx.strokeStyle = "rgba(140, 180, 255, 0.25)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = state.banner.color;
  ctx.fillText(state.banner.text, view.cx, y);
  ctx.globalAlpha = 1;
}

function drawDangerVignette() {
  if (state.phase !== "playing" || state.shields > 1) return;
  const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 4);
  const gradient = ctx.createRadialGradient(view.cx, view.cy, view.unit * 0.28, view.cx, view.cy, view.unit * 0.72);
  gradient.addColorStop(0, "rgba(255, 60, 40, 0)");
  gradient.addColorStop(1, `rgba(255, 60, 40, ${0.1 + pulse * 0.16})`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, view.w, view.h);
}

// -------------------------------------------------------------------- input

function pointerToWorld(event) {
  const rect = els.stage.getBoundingClientRect();
  return {
    x: toWorldX(event.clientX - rect.left),
    y: toWorldY(event.clientY - rect.top),
  };
}

function pickPlanet(point) {
  let best = null;
  let bestDistance = Infinity;
  for (const planet of PLANETS) {
    const distance = Math.hypot(planet.x - point.x, planet.y - point.y);
    if (distance < planet.r + 0.022 && distance < bestDistance) {
      bestDistance = distance;
      best = planet;
    }
  }
  return best;
}

function pickAsteroid(point) {
  let best = null;
  let bestDistance = Infinity;
  for (const asteroid of state.asteroids) {
    const distance = Math.hypot(asteroid.x - point.x, asteroid.y - point.y);
    if (distance < asteroid.r + 0.018 && distance < bestDistance) {
      bestDistance = distance;
      best = asteroid;
    }
  }
  return best;
}

function pickPickup(point) {
  let best = null;
  let bestDistance = Infinity;
  for (const pickup of state.pickups) {
    const distance = Math.hypot(pickup.x - point.x, pickup.y - point.y);
    if (distance < 0.032 && distance < bestDistance) {
      bestDistance = distance;
      best = pickup;
    }
  }
  return best;
}

function readyPlanetNearest(x, y) {
  let best = null;
  let bestDistance = Infinity;
  for (const planet of PLANETS) {
    if (planet.cooldown > 0) continue;
    const distance = Math.hypot(planet.x - x, planet.y - y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = planet;
    }
  }
  return best;
}

function handlePointerDown(event) {
  // While an overlay is up it captures the click, so stage input only matters mid-run.
  if (state.phase !== "playing") return;
  const point = pointerToWorld(event);
  if (fleet.isPlanning()) { fleet.place(point.x, point.y); return; }

  const pickup = pickPickup(point);
  if (pickup) {
    collectPickup(pickup);
    return;
  }

  // The sun detonates a charged flare; it is also the shortest click target.
  if (Math.hypot(point.x, point.y) <= SUN_RADIUS * 1.9) {
    if (!fireFlare()) state.ripples.push({ x: 0, y: 0, life: 0.3, maxLife: 0.3, power: 0.5 });
    return;
  }

  const planet = pickPlanet(point);
  if (planet) {
    if (planet.cooldown <= 0) fireFrom(planet, bestTargetForPlanet(planet));
    return;
  }

  const asteroid = pickAsteroid(point);
  if (asteroid) {
    const shooter = readyPlanetNearest(asteroid.x, asteroid.y);
    if (shooter) fireFrom(shooter, asteroid);
    else addFloater(asteroid.x, asteroid.y, "冷却中", "#ffb3a7");
    return;
  }

  state.ripples.push({ x: point.x, y: point.y, life: 0.3, maxLife: 0.3, power: 0.5 });
}

function handlePointerMove(event) {
  if (state.phase !== "playing") {
    state.hover = null;
    state.hoverPickup = null;
    return;
  }
  const point = pointerToWorld(event);
  fleet.pointer(point);
  const planet = pickPlanet(point);
  state.hover = planet ? planet.id : null;
  const pickup = pickPickup(point);
  state.hoverPickup = pickup ? pickup.id : null;
  const sun = Math.hypot(point.x, point.y) <= SUN_RADIUS * 1.9 && state.flareCharges > 0;
  els.stage.style.cursor = planet || pickup || sun || pickAsteroid(point) ? "pointer" : "crosshair";
}

function handleKeyDown(event) {
  if (typeof HTMLInputElement !== "undefined" && event.target instanceof HTMLInputElement) return;
  if (event.key === "Escape" && fleet.isPlanning()) { fleet.cancel(); return; }
  if ((event.key === "b" || event.key === "B") && state.phase === "playing") { fleet.toggle(); return; }
  if (fleet.isPlanning()) return;
  if (event.code === "Space") {
    event.preventDefault();
    if (state.phase === "ready" || state.phase === "gameover") startGame();
    else togglePause();
  } else if (event.key === "r" || event.key === "R") {
    startGame();
  } else if (event.key === "m" || event.key === "M") {
    toggleSound();
  } else if (event.key === "f" || event.key === "F") {
    fireFlare();
  } else if (event.key === "q" || event.key === "Q") {
    smartIntercept();
  } else if (event.key === "1") {
    setSpeed(1);
  } else if (event.key === "2") {
    setSpeed(2);
  }
}

async function handleOverlayClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "start" || action === "restart") startGame();
  else if (action === "resume") togglePause(false);
  else if (action === "sync") syncScoreWithAssistant();
  else if (action === "board-open" || action === "board-refresh") await openLeaderboard();
  else if (action === "board-close") closeLeaderboard();
  else if (action === "board-save") {
    const nameInput = document.getElementById("lb-name");
    const endpointInput = document.getElementById("lb-endpoint");
    if (nameInput) leaderboard.setName(nameInput.value);
    if (endpointInput) leaderboard.setEndpoint(endpointInput.value.trim());
    await leaderboard.discover({ queryEndpoint: endpointInput?.value.trim() });
    await leaderboard.refresh(20);
    showOverlay("board");
  }
}

// ------------------------------------------------------------- host bridge

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)),
  ]);
}

/**
 * Local-web mode. When the panel is served by the dev static server
 * (src/test-server.mjs) there is no ZCode host, but the same origin exposes a
 * small records API backed by the plugin's real records.json — so playing in a
 * plain browser still writes scores. Probed only after the host handshake fails.
 */
const LOCAL_API = "/__solar";

/** localStorage namespace for this panel (records + leaderboard settings). */
const STORAGE_NAMESPACE = "solar-system-plus2";

/**
 * Public leaderboard (optional). Same-origin when the panel is served by
 * leaderboard/server.mjs, or pointed at a remote host with `?lb=https://…`.
 */
const GAME_ID = "plus2";
const leaderboard = createLeaderboard({ game: GAME_ID, storageKey: STORAGE_NAMESPACE });

async function probeLocalApi() {
  try {
    const response = await fetch(`${LOCAL_API}/records`, { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/** The run fields both report paths carry; the servers ignore unknown extras. */
function reportPayload(run) {
  return {
    score: run.score,
    level: run.level,
    destroyed: run.destroyed,
    durationMs: run.playMs,
    shieldsLeft: run.shieldsLeft,
    maxCombo: run.maxCombo ?? 0,
    bosses: run.bosses ?? 0,
  };
}

// ------------------------------------------------- browser-local scoreboard

/**
 * Third storage backend, used when there is neither a ZCode host nor the dev
 * records API: opening dist/solar-panel.html straight from disk (file://) still
 * keeps a scoreboard in this browser's localStorage. The merge below mirrors the
 * plugin server's, so all three backends produce the same record shape.
 */
const BROWSER_STORE_KEY = `${STORAGE_NAMESPACE}/records-v1`;
const HISTORY_LIMIT = 10;

function emptyRecords() {
  return {
    best: 0,
    bestCombo: 0,
    games: 0,
    totalDestroyed: 0,
    totalBosses: 0,
    totalScore: 0,
    averageScore: 0,
    lastPlayedAt: null,
    history: [],
  };
}

/** localStorage throws in sandboxed frames and can be disabled, so probe it. */
function browserStore() {
  try {
    const store = window.localStorage;
    const probe = "__solar_probe__";
    store.setItem(probe, "1");
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

function readBrowserRecords(store) {
  const empty = emptyRecords();
  try {
    const raw = store.getItem(BROWSER_STORE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return empty;
    const intOrZero = (value) => (Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
    const records = {
      best: intOrZero(parsed.best),
      bestCombo: intOrZero(parsed.bestCombo),
      games: intOrZero(parsed.games),
      totalDestroyed: intOrZero(parsed.totalDestroyed),
      totalBosses: intOrZero(parsed.totalBosses),
      totalScore: intOrZero(parsed.totalScore),
      lastPlayedAt: typeof parsed.lastPlayedAt === "string" ? parsed.lastPlayedAt : null,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, HISTORY_LIMIT) : [],
    };
    records.averageScore = records.games > 0 ? Math.round(records.totalScore / records.games) : 0;
    return records;
  } catch {
    return empty;
  }
}

function mergeReport(records, run) {
  const score = Math.max(0, Math.round(run.score || 0));
  const combo = Math.max(0, Math.round(run.maxCombo ?? 0));
  const bossKills = Math.max(0, Math.round(run.bosses ?? 0));
  const isNewBest = score > records.best;
  records.best = Math.max(records.best, score);
  records.bestCombo = Math.max(records.bestCombo, combo);
  records.games += 1;
  records.totalScore += score;
  records.totalDestroyed += Math.max(0, Math.round(run.destroyed ?? 0));
  records.totalBosses += bossKills;
  records.averageScore = Math.round(records.totalScore / records.games);
  records.lastPlayedAt = new Date().toISOString();
  records.history = [
    {
      score,
      level: run.level ?? 1,
      destroyed: Math.max(0, Math.round(run.destroyed ?? 0)),
      durationMs: run.playMs ?? null,
      shieldsLeft: run.shieldsLeft ?? null,
      maxCombo: combo,
      bosses: bossKills,
      at: records.lastPlayedAt,
    },
    ...records.history,
  ].slice(0, HISTORY_LIMIT);
  return { ...records, isNewBest };
}

async function postLocalReport(run) {
  const response = await fetch(`${LOCAL_API}/report`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(reportPayload(run)),
  });
  if (!response.ok) throw new Error(`report failed: ${response.status}`);
  return await response.json();
}

async function connectHost() {
  app.ontoolresult = (params) => {
    // A tool call result may carry records; the panel uses the latest best score.
    const best = params?.structuredContent?.best;
    if (typeof best === "number") {
      state.best = Math.max(state.best ?? 0, best);
      refreshHud();
      if (state.phase === "ready") showOverlay("ready");
    }
  };
  app.onhostcontextchanged = () => applyHostContext();
  app.onteardown = async () => {
    await persistState(true);
    return {};
  };

  if (window.parent === window) {
    // Opened directly (dev preview): there is no host to handshake with.
    throw new Error("no host frame");
  }
  await withTimeout(app.connect(), 6000, "host handshake");
  host.ready = true;
  host.canSaveState = Boolean(app.getHostCapabilities()?.experimental?.["zcode/widgetState"]);
  host.canUpdateContext = Boolean(app.getHostCapabilities()?.updateModelContext);
  host.canFullscreen = Boolean(app.getHostContext()?.availableDisplayModes?.includes("fullscreen"));
  els.badge.classList.add("hidden");
  applyHostContext();
  els.btnFull.classList.toggle("hidden", !host.canFullscreen);
  await loadRecords();
  restoreState(app.getHostContext()?.["zcode/widgetState"]);
  // The ready card depends on host.ready and on the records just loaded.
  if (state.phase === "ready") showOverlay("ready");
}

function applyHostContext() {
  const context = app.getHostContext();
  els.root.dataset.theme = context?.theme === "light" ? "light" : "dark";
}

async function loadRecords() {
  try {
    const result = await withTimeout(
      app.callServerTool({ name: "solar_system_records", arguments: {} }),
      5000,
      "solar_system_records",
    );
    const best = result?.structuredContent?.best;
    if (typeof best === "number") {
      state.best = best;
      refreshHud();
    }
  } catch (error) {
    console.warn("[solar-system] records unavailable", error);
  }
}

function savedNote(record) {
  return record.isNewBest
    ? `🏆 新纪录！已保存到战绩（历史最高 ${record.best} 分）`
    : `已保存。历史最高 ${record.best} 分，累计 ${record.games} 局`;
}

async function reportRun(run) {
  await Promise.all([reportRunToScoreboard(run), submitToLeaderboard(run)]);
}

/** Submit the finished run to the public board, when one is connected. */
async function submitToLeaderboard(run) {
  const result = await leaderboard.submit(run);
  if (!result) return null;
  run.rank = result.rank;
  run.boardTotal = result.total;
  const note = document.getElementById("record-note");
  if (note && typeof note.textContent === "string" && !note.textContent.includes("排行榜")) {
    note.textContent = `${note.textContent} · 🏆 排行榜第 ${result.rank} 名`;
  }
  refreshHud(true);
  return result;
}

async function reportRunToScoreboard(run) {
  const note = document.getElementById("record-note");
  if (!host.ready) {
    if (host.local) {
      try {
        const record = await postLocalReport(run);
        if (typeof record.best === "number") state.best = record.best;
        refreshHud();
        if (note) note.textContent = savedNote(record);
      } catch (error) {
        console.warn("[solar-system] local report failed", error);
        if (note) note.textContent = "存档失败（本地服务未响应）";
      }
      return;
    }
    if (host.store) {
      try {
        const record = mergeReport(readBrowserRecords(host.store), run);
        host.store.setItem(BROWSER_STORE_KEY, JSON.stringify(record));
        if (typeof record.best === "number") state.best = record.best;
        refreshHud(true);
        if (note) note.textContent = `${savedNote(record)}（存在这台浏览器）`;
      } catch (error) {
        console.warn("[solar-system] browser record write failed", error);
        if (note) note.textContent = "存档失败（浏览器存储不可用）";
      }
      return;
    }
    if (note) note.textContent = "离线预览模式：本局成绩未保存";
    return;
  }
  try {
    const result = await withTimeout(
      app.callServerTool({ name: "solar_system_report", arguments: reportPayload(run) }),
      6000,
      "solar_system_report",
    );
    const record = result?.structuredContent ?? {};
    if (typeof record.best === "number") state.best = record.best;
    refreshHud();
    if (note) note.textContent = savedNote(record);
    if (host.canUpdateContext) {
      await app.updateModelContext({
        content: [
          {
            type: "text",
            text:
              `用户在「太阳系行星防御」小游戏中本局得分 ${run.score}，等级 ${run.level}，` +
              `击落 ${run.destroyed} 颗小行星，最高连击 ${run.maxCombo ?? 0}，击毁首领 ${run.bosses ?? 0}；` +
              `历史最高 ${record.best ?? run.score} 分。`,
          },
        ],
        structuredContent: {
          score: run.score,
          level: run.level,
          destroyed: run.destroyed,
          maxCombo: run.maxCombo ?? 0,
          bosses: run.bosses ?? 0,
          best: record.best,
        },
      });
    }
  } catch (error) {
    console.warn("[solar-system] report failed", error);
    if (note) note.textContent = "存档失败（服务器未响应）";
  }
}

async function syncScoreWithAssistant() {
  if (!host.ready || !state.lastRun) return;
  try {
    await app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text:
            `我刚在太阳系行星防御里拿了 ${state.lastRun.score} 分（等级 ${state.lastRun.level}，` +
            `击落 ${state.lastRun.destroyed} 颗小行星，最高连击 ${state.lastRun.maxCombo ?? 0}）。`,
        },
      ],
    });
  } catch (error) {
    console.warn("[solar-system] sendMessage failed", error);
  }
}

// ------------------------------------------------------------- persistence

function serializeAsteroid(asteroid) {
  return {
    kind: asteroid.kind,
    x: asteroid.x,
    y: asteroid.y,
    vx: asteroid.vx,
    vy: asteroid.vy,
    r: asteroid.r,
    hp: asteroid.hp,
    maxHp: asteroid.maxHp,
    points: asteroid.points,
    rot: asteroid.rot,
    spin: asteroid.spin,
    verts: asteroid.verts,
    slowTimer: asteroid.slowTimer,
    sieging: asteroid.sieging,
    angle: asteroid.angle,
    minionTimer: asteroid.minionTimer,
  };
}

function snapshot() {
  return {
    v: WIDGET_STATE_VERSION,
    fleet: fleet.save(),
    savedAt: Date.now(),
    phase: state.phase === "paused" ? "paused" : state.phase,
    score: state.score,
    level: state.level,
    killsInLevel: state.killsInLevel,
    destroyed: state.destroyed,
    shields: state.shields,
    speed: state.speed,
    soundOn: state.soundOn,
    playMs: Math.round(state.playMs),
    spawnTimer: state.spawnTimer,
    combo: state.combo,
    comboTimer: state.comboTimer,
    maxCombo: state.maxCombo,
    flareCharges: state.flareCharges,
    flareProgress: state.flareProgress,
    slowmo: state.slowmo,
    overdrive: state.overdrive,
    tacticalFocus: state.tacticalFocus,
    tacticalFocusCooldown: state.tacticalFocusCooldown,
    tacticalFocusCount: state.tacticalFocusCount,
    smartShots: state.smartShots,
    bosses: state.bossesKilled,
    bossesSpawned: state.bossesSpawned,
    collected: state.collected,
    asteroids: state.asteroids.slice(0, MAX_ASTEROIDS).map(serializeAsteroid),
    allies: state.allies.map((ally) => ({
      angle: ally.angle,
      radius: ally.radius,
      life: ally.life,
      charges: ally.charges,
      dir: ally.dir,
    })),
    biteProgress: state.biteProgress,
    pickups: state.pickups.map((pickup) => ({
      type: pickup.type,
      x: pickup.x,
      y: pickup.y,
      vx: pickup.vx,
      vy: pickup.vy,
      life: pickup.life,
    })),
  };
}

let saving = false;

async function persistState(force) {
  const now = Date.now();
  if (!force && now - state.lastSaveAt < 2500) return;
  try {
    const store = host.store || browserStore();
    if (state.phase === "playing" || state.phase === "paused") store?.setItem(`${PANEL_URI}/run-v5`, JSON.stringify(snapshot()));
    else if (state.phase === "gameover") store?.removeItem(`${PANEL_URI}/run-v5`);
  } catch { /* Storage being unavailable must not interrupt combat. */ }
  if (!host.ready || !host.canSaveState) { state.lastSaveAt = now; return; }
  if (!force && now - state.lastSaveAt < 2500) return;
  if (saving) return;
  saving = true;
  state.lastSaveAt = now;
  try {
    await app.request(
      { method: "ui/set-widget-state", params: { widgetState: snapshot() } },
      EmptyResultSchema,
    );
  } catch (error) {
    console.warn("[solar-system] widget state save failed", error);
  } finally {
    saving = false;
  }
}

/** Rebuild an asteroid from widget state; unknown kinds fall back to rock. */
function deserializeAsteroid(item) {
  const kind = KINDS[item?.kind] ? item.kind : "rock";
  const spec = KINDS[kind];
  const x = Number.isFinite(item?.x) ? item.x : MAX_ORBIT;
  const y = Number.isFinite(item?.y) ? item.y : 0;
  const maxHp = Math.max(1, Number.isFinite(item?.maxHp) ? item.maxHp : (Array.isArray(spec.hp) ? spec.hp[0] : spec.hp));
  return {
    id: `a${(entitySeq += 1)}`,
    kind,
    x,
    y,
    vx: Number.isFinite(item?.vx) ? item.vx : 0,
    vy: Number.isFinite(item?.vy) ? item.vy : 0,
    r: Number.isFinite(item?.r) ? item.r : 0.015,
    hp: clamp(Number.isFinite(item?.hp) ? item.hp : maxHp, 1, maxHp),
    maxHp,
    points: Number.isFinite(item?.points) ? item.points : 10,
    rot: Number.isFinite(item?.rot) ? item.rot : 0,
    spin: Number.isFinite(item?.spin) ? item.spin : 0,
    // Only the 7-point rock silhouette is restorable; bosses get 11 fresh points.
    verts:
      Array.isArray(item?.verts) && item.verts.length === (spec.boss ? 11 : 7)
        ? item.verts
        : Array.from({ length: spec.boss ? 11 : 7 }, () => 1),
    slowTimer: Number.isFinite(item?.slowTimer) ? item.slowTimer : 0,
    sieging: Boolean(item?.sieging),
    angle: Number.isFinite(item?.angle) ? item.angle : Math.atan2(y, x),
    minionTimer: Number.isFinite(item?.minionTimer) ? item.minionTimer : BOSS_MINION_INTERVAL,
    armored: Boolean(spec.armored),
    split: spec.split ?? 0,
    boss: Boolean(spec.boss),
  };
}

function restoreState(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== WIDGET_STATE_VERSION) return false;
  if (typeof raw.savedAt !== "number" || Date.now() - raw.savedAt > STATE_MAX_AGE_MS) return false;

  const num = (value, fallback) => (Number.isFinite(value) ? value : fallback);
  state.speed = raw.speed === 2 ? 2 : 1;
  state.soundOn = Boolean(raw.soundOn);
  els.btnSpeed.textContent = `${state.speed}×`;
  els.btnSound.textContent = state.soundOn ? "🔊" : "🔇";
  state.maxCombo = num(raw.maxCombo, 0);
  state.bossesSpawned = num(raw.bossesSpawned, 0);
  state.bossesKilled = num(raw.bosses, 0);
  state.collected = num(raw.collected, 0);

  if (raw.phase === "playing" || raw.phase === "paused") {
    state.score = num(raw.score, 0);
    state.level = Math.max(1, num(raw.level, 1));
    state.killsInLevel = num(raw.killsInLevel, 0);
    state.destroyed = num(raw.destroyed, 0);
    state.shields = clamp(num(raw.shields, START_SHIELDS), 1, MAX_SHIELDS);
    state.playMs = num(raw.playMs, 0);
    state.spawnTimer = num(raw.spawnTimer, 2);
    state.combo = num(raw.combo, 0);
    state.comboTimer = num(raw.comboTimer, 0);
    state.flareCharges = clamp(num(raw.flareCharges, 0), 0, MAX_FLARE);
    state.flareProgress = num(raw.flareProgress, 0);
    state.slowmo = num(raw.slowmo, 0);
    state.overdrive = num(raw.overdrive, 0);
    state.tacticalFocus = clamp(num(raw.tacticalFocus, 0), 0, TACTICAL_FOCUS_DURATION);
    state.tacticalFocusCooldown = clamp(num(raw.tacticalFocusCooldown, 0), 0, TACTICAL_FOCUS_COOLDOWN);
    state.tacticalFocusCount = Math.max(0, num(raw.tacticalFocusCount, 0));
    state.smartShots = Math.max(0, num(raw.smartShots, 0));
    state.asteroids = Array.isArray(raw.asteroids) ? raw.asteroids.map(deserializeAsteroid) : [];
    state.allies = Array.isArray(raw.allies)
      ? raw.allies.slice(0, MAX_CAPS).map((item) => {
          const angle = num(item?.angle, 0);
          const radius = num(item?.radius, CAP_ORBIT);
          return {
            id: `c${(entitySeq += 1)}`,
            angle,
            radius,
            life: clamp(num(item?.life, CAP_LIFE), 0.1, CAP_LIFE),
            maxLife: CAP_LIFE,
            charges: clamp(num(item?.charges, CAP_CHARGES), 1, CAP_CHARGES),
            cooldown: 0,
            flash: 0,
            dir: item?.dir === -1 ? -1 : 1,
            x: Math.cos(angle) * radius,
            y: Math.sin(angle) * radius,
          };
        })
      : [];
    state.biteProgress = clamp(num(raw.biteProgress, 0), 0, BITE_EVERY);
    state.pickups = Array.isArray(raw.pickups)
      ? raw.pickups.slice(0, MAX_PICKUPS).map((item) => ({
          id: `p${(entitySeq += 1)}`,
          type: POWERUPS[item?.type] ? item.type : "flare",
          x: num(item?.x, MAX_ORBIT),
          y: num(item?.y, 0),
          vx: num(item?.vx, 0),
          vy: num(item?.vy, 0),
          life: num(item?.life, PICKUP_LIFE),
          maxLife: PICKUP_LIFE,
          rot: 0,
        }))
      : [];
    fleet.restore(raw.fleet);
    state.phase = raw.phase;
    state.grace = 1.2;
    if (state.phase === "playing") hideOverlay();
    else showOverlay("paused");
  }
  refreshHud(true);
  return true;
}

// ------------------------------------------------------------------- boot

/**
 * Automation/debug handle. Canvas content cannot be inspected from the DOM, so
 * a host page (or a test harness) needs live positions to aim real clicks at a
 * planet and to read the run state without scraping pixels. The control methods
 * below are what src/panel-sim-test.mjs drives headlessly.
 */
window.__solarPanel = {
  fleet,
  snapshot: () => ({
    phase: state.phase,
    score: state.score,
    level: state.level,
    killsInLevel: state.killsInLevel,
    shields: state.shields,
    destroyed: state.destroyed,
    combo: state.combo,
    maxCombo: state.maxCombo,
    comboMultiplier: comboMultiplier(),
    flareCharges: state.flareCharges,
    flareProgress: state.flareProgress,
    slowmo: state.slowmo,
    overdrive: state.overdrive,
    bosses: state.bossesKilled,
    bossesSpawned: state.bossesSpawned,
    collected: state.collected,
    allies: state.allies.length,
    allyLife: state.allies.length ? Number(Math.max(...state.allies.map((ally) => ally.life)).toFixed(1)) : 0,
    allyCharges: state.allies.reduce((sum, ally) => sum + ally.charges, 0),
    biteProgress: state.biteProgress,
    bite: Number(state.bite.toFixed(2)),
    speech: state.speech?.text ?? null,
    sunHurt: Number(state.sunHurt.toFixed(2)),
    flareFlash: Number(state.flareFlash.toFixed(2)),
    gameplayRevision: GAMEPLAY_REVISION,
    fleet: fleet.inspect(),
    tacticalFocus: Number(state.tacticalFocus.toFixed(2)),
    tacticalFocusCooldown: Number(state.tacticalFocusCooldown.toFixed(2)),
    tacticalFocusCount: state.tacticalFocusCount,
    smartShots: state.smartShots,
    spawnTimer: Number(state.spawnTimer.toFixed(3)),
    topThreats: rankedThreats().map((threat, index) => ({
      rank: index + 1,
      id: threat.id,
      kind: threat.kind,
      eta: Number.isFinite(threat.eta) ? Number(threat.eta.toFixed(2)) : null,
      critical: threat.critical,
    })),
    sprites: { sun: spriteReady(sprites.sun), cap: spriteReady(sprites.cap) },
    asteroids: state.asteroids.length,
    bolts: state.bolts.length,
    rings: state.rings.length,
    pickups: state.pickups.length,
    best: state.best,
    hostReady: host.ready,
    local: host.local,
    browserStore: Boolean(host.store),
    canSaveState: host.canSaveState,
    frames: state.frames,
    elapsed: Number(state.elapsed.toFixed(2)),
    errors: state.errors.slice(),
  }),
  planets: () =>
    PLANETS.map((planet) => ({
      id: planet.id,
      name: planet.name,
      weapon: planet.weapon.name,
      weaponId: planet.weapon.id,
      cooldownSeconds: planet.weapon.cooldown,
      x: toScreenX(planet.x),
      y: toScreenY(planet.y),
      worldX: planet.x,
      worldY: planet.y,
      radius: planet.r * view.unit,
      cooldown: planet.cooldown,
      ready: planet.cooldown <= 0,
    })),
  aim: (planetId) => window.__solarPanel.planets().find((planet) => planet.id === planetId) ?? null,
  asteroids: () =>
    state.asteroids.map((asteroid) => ({
      id: asteroid.id,
      kind: asteroid.kind,
      boss: asteroid.boss,
      hp: asteroid.hp,
      maxHp: asteroid.maxHp,
      x: asteroid.x,
      y: asteroid.y,
      r: asteroid.r,
      slowTimer: asteroid.slowTimer,
      sieging: asteroid.sieging,
      screenX: toScreenX(asteroid.x),
      screenY: toScreenY(asteroid.y),
    })),
  pickups: () =>
    state.pickups.map((pickup, index) => ({
      index,
      id: pickup.id,
      type: pickup.type,
      x: pickup.x,
      y: pickup.y,
      screenX: toScreenX(pickup.x),
      screenY: toScreenY(pickup.y),
      life: pickup.life,
    })),
  caps: () =>
    state.allies.map((ally, index) => ({
      index,
      id: ally.id,
      x: ally.x,
      y: ally.y,
      radius: ally.radius,
      angle: ally.angle,
      life: ally.life,
      charges: ally.charges,
      screenX: toScreenX(ally.x),
      screenY: toScreenY(ally.y),
    })),
  powerupTypes: () => Object.keys(POWERUPS),
  weapons: () => PLANETS.map((planet) => ({ id: planet.id, weapon: planet.weapon.id })),
  threats: () =>
    rankedThreats().map((threat, index) => ({
      rank: index + 1,
      id: threat.id,
      kind: threat.kind,
      eta: Number.isFinite(threat.eta) ? threat.eta : null,
      score: threat.score,
      critical: threat.critical,
    })),

  // --- control surface (headless tests / host-side automation) --------------
  start: () => startGame(),
  pause: (force) => togglePause(force),
  restart: () => startGame(),
  fire: (planetId) => {
    const planet = planetById(planetId);
    if (!planet || planet.cooldown > 0) return false;
    fireFrom(planet, bestTargetForPlanet(planet));
    return true;
  },
  fireAt: (planetId, asteroidId) => {
    const planet = planetById(planetId);
    const target = state.asteroids.find((asteroid) => asteroid.id === asteroidId);
    if (!planet || !target || planet.cooldown > 0) return false;
    fireFrom(planet, target);
    return true;
  },
  flare: () => fireFlare(),
  smartIntercept: () => smartIntercept(),
  spawn: (kind, options = {}) => {
    const asteroid = spawnAsteroid(kind, options);
    return asteroid ? asteroid.id : null;
  },
  dropPickup: (type, x = 0.2, y = 0) => {
    const pickup = dropPickup(x, y, type);
    return pickup ? pickup.id : null;
  },
  collect: (index) => {
    const pickup = state.pickups[index];
    return pickup ? collectPickup(pickup) : false;
  },
  damageAsteroid: (id, damage) => {
    const asteroid = state.asteroids.find((item) => item.id === id);
    if (!asteroid) return false;
    return damageAsteroid(asteroid, { damage, color: "#ffffff" });
  },
  grant: (type, amount = 1) => {
    if (type === "flare") state.flareCharges = clamp(state.flareCharges + amount, 0, MAX_FLARE);
    else if (type === "shield") state.shields = clamp(state.shields + amount, 0, MAX_SHIELDS);
    else if (type === "panda" || type === "cap") {
      for (let i = 0; i < amount; i += 1) spawnCapAlly();
    } else if (type === "combo") {
      state.combo += amount;
      state.comboTimer = COMBO_WINDOW;
      state.maxCombo = Math.max(state.maxCombo, state.combo);
    } else return false;
    refreshHud(true);
    return true;
  },
  say: (text) => {
    say(String(text));
    return state.speech.text;
  },
  portrait: () => ({ src: SUN_PORTRAIT, cap: CAP, sun: spriteReady(sprites.sun), capSprite: spriteReady(sprites.cap) }),
  setLevel: (level) => {
    state.level = Math.max(1, Math.floor(level));
    refreshHud(true);
  },
  setKillsInLevel: (kills) => {
    state.killsInLevel = Math.max(0, Math.floor(kills));
    refreshHud(true);
  },
  clearAsteroids: () => {
    state.asteroids = [];
  },
  heal: () => {
    state.shields = MAX_SHIELDS;
    state.phase = "playing";
    hideOverlay();
    refreshHud(true);
  },
  persist: () => snapshot(),
  restore: (raw) => restoreState(raw),

  // --- scoreboard inspection (used by the headless tests and host pages) ----
  records: () => {
    if (host.store) return { source: "browser", ...readBrowserRecords(host.store) };
    if (host.local) return { source: "local-api", best: state.best };
    if (host.ready) return { source: "host", best: state.best };
    return { source: "none", best: state.best };
  },
  leaderboard: () => ({
    status: leaderboard.state.status,
    endpoint: leaderboard.state.endpoint,
    name: leaderboard.state.name,
    rank: leaderboard.state.rank,
    total: leaderboard.state.total,
    entries: leaderboard.state.entries.length,
    error: leaderboard.state.error,
    game: leaderboard.state.game,
  }),
  openLeaderboard: () => openLeaderboard(),
  closeLeaderboard: () => closeLeaderboard(),
  setPlayerName: (name) => leaderboard.setName(name),
  submitToLeaderboard: (run) => submitToLeaderboard(run),
  /** Force a run to end, so tests can exercise the whole report path. */
  killRun: () => {
    if (state.phase !== "playing") startGame();
    state.shields = 1;
    spawnAsteroid("rock", { angle: 0, distance: 0.05, speed: 0 });
    return true;
  },
};

function loop(time) {
  state.frames += 1;
  try {
    const dt = Math.min(0.05, (time - (loop.last ?? time)) / 1000);
    loop.last = time;
    if (state.phase !== "paused") {
      update(dt);
    } else {
      planetPositions();
      updateEffects(dt * 0.4);
    }
    render(time);
    refreshHud();
    if (state.phase === "playing") persistState(false);
  } catch (error) {
    // One bad frame must not stop the game: keep animating and keep the error readable.
    recordError(error);
  }
  requestAnimationFrame(loop);
}

function recordError(error) {
  const entry = { at: Date.now(), message: String(error?.message ?? error) };
  state.errors.push(entry);
  if (state.errors.length > 5) state.errors.shift();
  console.error("[solar-system] frame error", error);
}

function onVisibilityChange() {
  if (document.hidden && state.phase === "playing") togglePause(true);
}

function init() {
  resize();
  refreshHud(true);
  showOverlay("ready");
  els.btnSpeed.textContent = `${state.speed}×`;
  els.btnSound.textContent = state.soundOn ? "🔊" : "🔇";
  els.badge.classList.remove("hidden");

  els.stage.addEventListener("pointerdown", handlePointerDown);
  els.stage.addEventListener("pointermove", handlePointerMove);
  els.stage.addEventListener("pointerleave", () => {
    state.hover = null;
    state.hoverPickup = null;
  });
  els.overlay.addEventListener("click", handleOverlayClick);
  els.btnPause.addEventListener("click", () => {
    if (state.phase === "ready" || state.phase === "gameover") startGame();
    else togglePause();
  });
  els.btnSpeed.addEventListener("click", () => setSpeed(state.speed === 1 ? 2 : 1));
  els.btnSound.addEventListener("click", toggleSound);
  els.btnRestart.addEventListener("click", startGame);
  els.btnFocus.addEventListener("click", smartIntercept);
  document.getElementById("btn-fleet")?.addEventListener("click", () => fleet.toggle());
  els.btnBoard.addEventListener("click", () => {
    void openLeaderboard();
  });
  els.btnFull.addEventListener("click", async () => {
    if (!host.canFullscreen) return;
    const current = app.getHostContext()?.displayMode;
    try {
      await app.requestDisplayMode({ mode: current === "fullscreen" ? "inline" : "fullscreen" });
    } catch (error) {
      console.warn("[solar-system] display mode change failed", error);
    }
  });
  window.addEventListener("keydown", handleKeyDown);
  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pagehide", () => { void persistState(true); });
  new ResizeObserver(() => resize()).observe(els.stage);

  requestAnimationFrame(loop);

  // Probe the public leaderboard in the background: `?lb=https://host` wins, then
  // a remembered endpoint, then same-origin (i.e. served by the board server).
  const lbQuery = new URLSearchParams(window.location.search).get("lb");
  leaderboard.discover({ queryEndpoint: lbQuery }).then(() => {
    refreshHud(true);
    if (state.phase === "ready") showOverlay("ready");
  });

  connectHost().catch(async (error) => {
    host.ready = false;
    console.warn("[solar-system] running without a host:", error.message);
    const record = await probeLocalApi();
    if (record) {
      // Best: the dev records API, which writes the plugin's real records.json.
      host.local = true;
      if (typeof record.best === "number") {
        state.best = record.best;
        refreshHud(true);
      }
      els.badge.textContent = "本地网页模式 · 成绩写入战绩";
    } else {
      // Otherwise keep a scoreboard in this browser rather than saving nothing.
      host.store = browserStore();
      if (host.store) {
        const local = readBrowserRecords(host.store);
        if (state.phase === "ready") {
          try {
            const saved = JSON.parse(host.store.getItem(`${PANEL_URI}/run-v5`) || "null");
            if (saved && (saved.phase === "playing" || saved.phase === "paused")) restoreState({ ...saved, phase: "paused" });
          } catch { /* Ignore invalid or incompatible local run snapshots. */ }
        }
        if (local.best > 0) {
          state.best = local.best;
          refreshHud(true);
        }
        els.badge.textContent = local.games
          ? `本机存档模式 · 已存 ${local.games} 局（最高 ${local.best}）`
          : "本机存档模式 · 成绩存在这台浏览器";
      } else {
        els.badge.textContent = "离线预览模式 · 成绩不会保存";
      }
    }
    els.badge.classList.remove("hidden");
    if (state.phase === "ready") showOverlay("ready");
  });
}

init();
