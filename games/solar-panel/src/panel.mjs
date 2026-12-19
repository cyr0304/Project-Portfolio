/**
 * Solar-system panel — canvas game view.
 *
 * Orbits eight planets, lets the player defend the sun by clicking a planet to
 * launch a homing energy pulse at the nearest incoming asteroid, and keeps the
 * finished-run records in the plugin server (host widget state only carries the
 * in-session snapshot).
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { EmptyResultSchema } from "@modelcontextprotocol/core";

const APP_INFO = { name: "solar-system-panel", version: "0.1.0" };
const PANEL_URI = "ui://solar-system/panel.html";
const SURFACE_ID = "game";
const WIDGET_STATE_VERSION = 1;
const STATE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const TAU = Math.PI * 2;
const SUN_RADIUS = 0.045;
const MAX_ORBIT = 0.47;
const START_SHIELDS = 3;
const COOLDOWN = 1.1;
const BOLT_SPEED = 0.95;
const BOLT_LIFE = 3.5;
const KILLS_PER_LEVEL = 10;
const BASE_PERIOD = 16; // seconds for one Earth year at 1x
const PERIOD_EXPONENT = 0.35; // compresses the 165:1 real period spread
const URGENT_DISTANCE = 0.3;
const MAX_ASTEROIDS = 26;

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

for (const [index, planet] of PLANETS.entries()) {
  planet.orbitSpeed = TAU / (BASE_PERIOD * planet.period ** PERIOD_EXPONENT);
  planet.angle = (index / PLANETS.length) * TAU + 0.4;
  planet.light = shade(planet.color, 0.42);
  planet.shadow = shade(planet.color, -0.62);
  planet.cooldown = 0;
  planet.x = 0;
  planet.y = 0;
}

const els = {
  root: document.documentElement,
  stage: document.getElementById("stage"),
  score: document.getElementById("stat-score"),
  best: document.getElementById("stat-best"),
  level: document.getElementById("stat-level"),
  shields: document.getElementById("stat-shields"),
  kills: document.getElementById("stat-kills"),
  overlay: document.getElementById("overlay"),
  overlayCard: document.getElementById("overlay-card"),
  badge: document.getElementById("badge"),
  btnPause: document.getElementById("btn-pause"),
  btnSpeed: document.getElementById("btn-speed"),
  btnSound: document.getElementById("btn-sound"),
  btnFull: document.getElementById("btn-full"),
  btnRestart: document.getElementById("btn-restart"),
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
  asteroids: [],
  bolts: [],
  particles: [],
  floaters: [],
  ripples: [],
  stars: [],
  shake: 0,
  sunFlash: 0,
  hover: null,
  lastSaveAt: 0,
  lastRun: null,
  frames: 0,
  errors: [],
};

const view = { w: 0, h: 0, unit: 0, cx: 0, cy: 0, dpr: 1 };

let host = { ready: false, canSaveState: false, canUpdateContext: false, canFullscreen: false, local: false };

const app = new App(APP_INFO, {});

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

function difficulty(level) {
  return {
    spawnInterval: Math.max(1.35, 4.1 - 0.24 * (level - 1)),
    speed: 0.034 * (1 + 0.13 * (level - 1)),
    doubleChance: Math.min(0.45, 0.07 * (level - 1)),
    hpBonus: level >= 6 ? 1 : 0,
  };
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
  hit: { type: "triangle", from: 380, to: 200, dur: 0.12, gain: 0.05 },
  boom: { type: "sawtooth", from: 190, to: 60, dur: 0.34, gain: 0.07 },
  hurt: { type: "sawtooth", from: 150, to: 55, dur: 0.45, gain: 0.08 },
  levelup: { type: "square", from: 620, to: 1180, dur: 0.28, gain: 0.05 },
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

function spawnAsteroid(forcedAngle) {
  if (state.asteroids.length >= MAX_ASTEROIDS) return;
  const tuning = difficulty(state.level);
  const roll = Math.random();
  const tier = roll < 0.55 ? 0 : roll < 0.85 ? 1 : 2; // small / medium / large
  const radius = [0.0125, 0.019, 0.027][tier];
  const hp = [1, 2, 3][tier] + tuning.hpBonus;
  const points = [10, 20, 35][tier];
  const angle = forcedAngle ?? random(0, TAU);
  const distance = MAX_ORBIT * 1.16;
  const x = Math.cos(angle) * distance;
  const y = Math.sin(angle) * distance;
  const speed = tuning.speed * random(0.9, 1.15) * (tier === 2 ? 0.84 : 1);
  const toSun = Math.hypot(x, y);
  const spin = random(-1.6, 1.6);
  state.asteroids.push({
    x,
    y,
    vx: (-x / toSun) * speed + (Math.random() - 0.5) * speed * 0.22,
    vy: (-y / toSun) * speed + (Math.random() - 0.5) * speed * 0.22,
    r: radius,
    hp,
    maxHp: hp,
    points,
    rot: random(0, TAU),
    spin,
    verts: Array.from({ length: 7 }, () => random(0.72, 1.28)),
  });
}

function fireFrom(planet, target) {
  if (!target) return;
  planet.cooldown = COOLDOWN;
  const bolt = {
    x: planet.x,
    y: planet.y,
    vx: 0,
    vy: 0,
    target,
    color: planet.color,
    trail: [],
    life: BOLT_LIFE,
  };
  aimBolt(bolt);
  state.bolts.push(bolt);
  playSound("fire");
}

function aimBolt(bolt) {
  const target = bolt.target;
  const dx = target.x - bolt.x;
  const dy = target.y - bolt.y;
  const len = Math.hypot(dx, dy) || 1;
  bolt.vx = (dx / len) * BOLT_SPEED;
  bolt.vy = (dy / len) * BOLT_SPEED;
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
  state.ripples.push({ x, y, life: 0.45, maxLife: 0.45, power });
  playSound(power > 1 ? "boom" : "hit");
}

function addFloater(x, y, text, color = "#ffe6a8") {
  state.floaters.push({ x, y, text, color, life: 0.9, maxLife: 0.9 });
}

// ------------------------------------------------------------------ updates

function update(dt) {
  const scaled = dt * state.speed;
  state.elapsed += scaled;
  planetPositions();

  for (const planet of PLANETS) {
    if (planet.cooldown > 0) planet.cooldown = Math.max(0, planet.cooldown - scaled);
  }

  if (state.phase === "playing") {
    state.playMs += dt * 1000;
    updateSpawning(scaled);
  }

  updateAsteroids(scaled);
  updateBolts(dt * state.speed);
  updateEffects(dt);

  state.shake = Math.max(0, state.shake - dt * 1.8);
  state.sunFlash = Math.max(0, state.sunFlash - dt * 1.6);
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
  spawnAsteroid();
  if (Math.random() < tuning.doubleChance) spawnAsteroid();
}

function updateAsteroids(dt) {
  const surviving = [];
  for (const asteroid of state.asteroids) {
    asteroid.x += asteroid.vx * dt;
    asteroid.y += asteroid.vy * dt;
    asteroid.rot += asteroid.spin * dt;
    const distance = Math.hypot(asteroid.x, asteroid.y);
    if (distance <= SUN_RADIUS + asteroid.r * 0.7) {
      // After the run is over the remaining asteroids still play out, but they
      // must not keep draining shields or re-trigger the game-over report.
      if (state.phase === "playing") hitSun(asteroid);
      else explode(asteroid.x, asteroid.y, "#ff8a6b", 1);
      continue;
    }
    surviving.push(asteroid);
  }
  state.asteroids = surviving;
}

function updateBolts(dt) {
  const surviving = [];
  for (const bolt of state.bolts) {
    if (!state.asteroids.includes(bolt.target)) {
      bolt.target = nearestAsteroidTo(bolt.x, bolt.y);
    }
    if (bolt.target) {
      aimBolt(bolt);
    }
    bolt.x += bolt.vx * dt;
    bolt.y += bolt.vy * dt;
    bolt.life -= dt;
    bolt.trail.push({ x: bolt.x, y: bolt.y });
    if (bolt.trail.length > 9) bolt.trail.shift();

    const target = bolt.target;
    if (target && Math.hypot(target.x - bolt.x, target.y - bolt.y) < target.r + 0.006) {
      damageAsteroid(target, bolt);
      continue;
    }
    if (bolt.life <= 0) continue;
    surviving.push(bolt);
  }
  state.bolts = surviving;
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

function damageAsteroid(asteroid, bolt) {
  asteroid.hp -= 1;
  asteroid.x += bolt.vx * 0.004;
  asteroid.y += bolt.vy * 0.004;
  if (asteroid.hp > 0) {
    explode(asteroid.x, asteroid.y, bolt.color, 0.5);
    return;
  }
  const index = state.asteroids.indexOf(asteroid);
  if (index >= 0) state.asteroids.splice(index, 1);
  const bonus = Math.round(asteroid.points * (1 + 0.1 * (state.level - 1)));
  state.score += bonus;
  state.destroyed += 1;
  state.killsInLevel += 1;
  explode(asteroid.x, asteroid.y, "#e2a45f", asteroid.points > 20 ? 1.6 : 1);
  addFloater(asteroid.x, asteroid.y, `+${bonus}`);
  if (state.killsInLevel >= KILLS_PER_LEVEL) {
    state.killsInLevel = 0;
    state.level += 1;
    playSound("levelup");
    addFloater(0, 0, `等级 ${state.level}`, "#9fe8ff");
    persistState(true);
  }
  refreshHud();
}

function hitSun(asteroid) {
  state.shields -= 1;
  state.shake = 1;
  state.sunFlash = 1;
  explode(asteroid.x, asteroid.y, "#ff8a6b", 1.4);
  playSound("hurt");
  refreshHud();
  if (state.shields <= 0) endGame();
}

function endGame() {
  if (state.phase === "gameover") return;
  state.phase = "gameover";
  state.lastRun = {
    score: state.score,
    level: state.level,
    destroyed: state.destroyed,
    playMs: Math.round(state.playMs),
    shieldsLeft: 0,
  };
  playSound("over");
  showOverlay("gameover");
  persistState(true);
  reportRun(state.lastRun);
}

function startGame() {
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
  state.asteroids = [];
  state.bolts = [];
  state.particles = [];
  state.floaters = [];
  state.ripples = [];
  state.lastRun = null;
  for (const planet of PLANETS) planet.cooldown = 0;
  hideOverlay();
  refreshHud();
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
  refreshHud();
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

function refreshHud() {
  els.score.textContent = String(state.score);
  els.best.textContent = state.best === null ? "–" : String(state.best);
  els.level.textContent = String(state.level);
  els.kills.textContent = `${state.killsInLevel}/${KILLS_PER_LEVEL}`;
  els.shields.textContent = "◆".repeat(Math.max(0, state.shields)) || "–";
  els.shields.dataset.low = String(state.shields <= 1);
  els.btnPause.textContent = state.phase === "paused" ? "▶" : "⏸";
  els.btnPause.setAttribute("aria-pressed", String(state.phase === "paused"));
}

// ------------------------------------------------------------------ overlay

function hideOverlay() {
  els.overlay.classList.add("hidden");
  els.overlayCard.innerHTML = "";
}

function recordSourceNote() {
  if (host.ready) return "";
  return host.local ? " · 本地网页模式（成绩写入战绩）" : " · 离线预览模式（成绩不会保存）";
}

function showOverlay(kind) {
  const best = state.best === null ? "–" : state.best;
  const cards = {
    ready: `
      <h2>太阳系行星防御</h2>
      <p>八颗行星沿各自轨道公转。小行星从外圈冲向太阳——点击行星发射能量脉冲拦截它们，
      护盾耗尽即结束。点到小行星时，最近的行星会自动开火。</p>
      <ul class="facts">
        <li>行星轨道速度按真实周期压缩，水星最快、海王星最慢</li>
        <li>每颗行星发射后有 ${COOLDOWN}s 冷却，换一颗行星就是换一条火力线</li>
        <li>每击落 ${KILLS_PER_LEVEL} 颗小行星升一级，来袭更快、更硬</li>
        <li>快捷键：<kbd>空格</kbd> 暂停 · <kbd>R</kbd> 重开 · <kbd>M</kbd> 静音</li>
      </ul>
      <div class="actions">
        <button class="primary" data-action="start">开始游戏</button>
      </div>
      <p class="meta">历史最高：<b>${best}</b>${recordSourceNote()}</p>`,
    paused: `
      <h2>已暂停</h2>
      <p>得分 <b>${state.score}</b> · 等级 <b>${state.level}</b> · 击落 <b>${state.destroyed}</b></p>
      <div class="actions">
        <button class="primary" data-action="resume">继续</button>
        <button data-action="restart">重新开始</button>
      </div>`,
    gameover: `
      <h2>太阳护盾耗尽</h2>
      <p class="score">${state.score}<span>分</span></p>
      <p>等级 ${state.level} · 击落 ${state.destroyed} 颗 · 用时 ${Math.round(state.playMs / 1000)} 秒</p>
      <div class="actions">
        <button class="primary" data-action="restart">再来一局</button>
        ${host.ready ? '<button data-action="sync">把成绩发给助手</button>' : ""}
      </div>
      <p class="meta" id="record-note">正在存档…</p>`,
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
  drawAsteroids();
  drawBolts();
  drawPlanets(seconds);
  drawEffects();
  ctx.restore();
}

function drawBackground(seconds) {
  const gradient = ctx.createRadialGradient(view.cx, view.cy, view.unit * 0.05, view.cx, view.cy, view.unit * 0.85);
  gradient.addColorStop(0, "#101a30");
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
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(view.cx, view.cy, radius * pulse, 0, TAU);
  ctx.fill();

  if (state.sunFlash > 0) {
    ctx.globalAlpha = state.sunFlash * 0.5;
    ctx.fillStyle = "#ff6b5a";
    ctx.beginPath();
    ctx.arc(view.cx, view.cy, radius * (1.6 + (1 - state.sunFlash) * 1.4), 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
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

    if (planet.cooldown > 0) {
      const ratio = planet.cooldown / COOLDOWN;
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
      ctx.fillStyle = "rgba(8, 12, 22, 0.72)";
      const label = `${planet.name} ${planet.en}`;
      const width = ctx.measureText(label).width + 14;
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - radius - 30, width, 20, 6);
      ctx.fill();
      ctx.fillStyle = "#e8f2ff";
      ctx.fillText(label, x, y - radius - 14);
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

function drawAsteroids() {
  for (const asteroid of state.asteroids) {
    const x = toScreenX(asteroid.x);
    const y = toScreenY(asteroid.y);
    const radius = asteroid.r * view.unit;
    const distance = Math.hypot(asteroid.x, asteroid.y);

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
    gradient.addColorStop(0, asteroid.maxHp > 2 ? "#a58a6a" : "#8d8177");
    gradient.addColorStop(1, "#4a423c");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 226, 178, 0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    if (asteroid.maxHp > 1) {
      ctx.strokeStyle = "rgba(255, 190, 120, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, radius + 3.5, 0, TAU * (asteroid.hp / asteroid.maxHp));
      ctx.stroke();
    }

    if (distance < URGENT_DISTANCE) {
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsed * 6);
      ctx.strokeStyle = `rgba(255, 96, 84, ${0.35 + pulse * 0.45})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, radius + 7 + pulse * 3, 0, TAU);
      ctx.stroke();
    }
  }
}

function drawBolts() {
  for (const bolt of state.bolts) {
    if (bolt.trail.length > 1) {
      ctx.strokeStyle = bolt.color;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 2.4;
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
    const glow = ctx.createRadialGradient(x, y, 0.5, x, y, 9);
    glow.addColorStop(0, "#ffffff");
    glow.addColorStop(0.4, bolt.color);
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, TAU);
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
    ctx.strokeStyle = "#ffd9a0";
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

  const planet = pickPlanet(point);
  if (planet) {
    if (planet.cooldown <= 0) {
      fireFrom(planet, nearestAsteroidTo(planet.x, planet.y));
    }
    return;
  }

  const asteroid = pickAsteroid(point);
  if (asteroid) {
    const shooter = readyPlanetNearest(asteroid.x, asteroid.y);
    if (shooter) {
      fireFrom(shooter, asteroid);
    } else {
      addFloater(asteroid.x, asteroid.y, "冷却中", "#ffb3a7");
    }
    return;
  }

  state.ripples.push({ x: point.x, y: point.y, life: 0.3, maxLife: 0.3, power: 0.5 });
}

function handlePointerMove(event) {
  if (state.phase !== "playing") {
    state.hover = null;
    return;
  }
  const planet = pickPlanet(pointerToWorld(event));
  state.hover = planet ? planet.id : null;
  els.stage.style.cursor = planet || pickAsteroid(pointerToWorld(event)) ? "pointer" : "crosshair";
}

function handleKeyDown(event) {
  if (event.target instanceof HTMLInputElement) return;
  if (event.code === "Space") {
    event.preventDefault();
    if (state.phase === "ready" || state.phase === "gameover") startGame();
    else togglePause();
  } else if (event.key === "r" || event.key === "R") {
    startGame();
  } else if (event.key === "m" || event.key === "M") {
    toggleSound();
  } else if (event.key === "1") {
    setSpeed(1);
  } else if (event.key === "2") {
    setSpeed(2);
  }
}

function handleOverlayClick(event) {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action === "start" || action === "restart") startGame();
  else if (action === "resume") togglePause(false);
  else if (action === "sync") syncScoreWithAssistant();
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

async function probeLocalApi() {
  try {
    const response = await fetch(`${LOCAL_API}/records`, { cache: "no-store" });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function postLocalReport(run) {
  const response = await fetch(`${LOCAL_API}/report`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      score: run.score,
      level: run.level,
      destroyed: run.destroyed,
      durationMs: run.playMs,
      shieldsLeft: run.shieldsLeft,
    }),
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
  const note = document.getElementById("record-note");
  if (!host.ready) {
    if (!host.local) {
      if (note) note.textContent = "离线预览模式：本局成绩未保存";
      return;
    }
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
  try {
    const result = await withTimeout(
      app.callServerTool({
        name: "solar_system_report",
        arguments: {
          score: run.score,
          level: run.level,
          destroyed: run.destroyed,
          durationMs: run.playMs,
          shieldsLeft: run.shieldsLeft,
        },
      }),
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
            text: `用户在「太阳系行星防御」小游戏中本局得分 ${run.score}，等级 ${run.level}，击落 ${run.destroyed} 颗小行星；历史最高 ${record.best ?? run.score} 分。`,
          },
        ],
        structuredContent: { score: run.score, level: run.level, destroyed: run.destroyed, best: record.best },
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
          text: `我刚在太阳系行星防御里拿了 ${state.lastRun.score} 分（等级 ${state.lastRun.level}，击落 ${state.lastRun.destroyed} 颗小行星）。`,
        },
      ],
    });
  } catch (error) {
    console.warn("[solar-system] sendMessage failed", error);
  }
}

// ------------------------------------------------------------- persistence

function snapshot() {
  return {
    v: WIDGET_STATE_VERSION,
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
    asteroids: state.asteroids.slice(0, MAX_ASTEROIDS).map((asteroid) => ({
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
    })),
  };
}

let saving = false;

async function persistState(force) {
  if (!host.ready || !host.canSaveState) return;
  const now = Date.now();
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

function restoreState(raw) {
  if (!raw || typeof raw !== "object" || raw.v !== WIDGET_STATE_VERSION) return;
  if (typeof raw.savedAt !== "number" || Date.now() - raw.savedAt > STATE_MAX_AGE_MS) return;

  state.speed = raw.speed === 2 ? 2 : 1;
  state.soundOn = Boolean(raw.soundOn);
  els.btnSpeed.textContent = `${state.speed}×`;
  els.btnSound.textContent = state.soundOn ? "🔊" : "🔇";

  if (raw.phase === "playing" || raw.phase === "paused") {
    state.score = Number.isFinite(raw.score) ? raw.score : 0;
    state.level = Number.isFinite(raw.level) ? Math.max(1, raw.level) : 1;
    state.killsInLevel = Number.isFinite(raw.killsInLevel) ? raw.killsInLevel : 0;
    state.destroyed = Number.isFinite(raw.destroyed) ? raw.destroyed : 0;
    state.shields = Number.isFinite(raw.shields) ? Math.max(1, raw.shields) : START_SHIELDS;
    state.playMs = Number.isFinite(raw.playMs) ? raw.playMs : 0;
    state.spawnTimer = Number.isFinite(raw.spawnTimer) ? raw.spawnTimer : 2;
    state.asteroids = Array.isArray(raw.asteroids) ? raw.asteroids : [];
    state.phase = raw.phase;
    state.grace = 1.2;
    if (state.phase === "playing") hideOverlay();
    else showOverlay("paused");
  }
  refreshHud();
}

// ------------------------------------------------------------------- boot

/**
 * Automation/debug handle. Canvas content cannot be inspected from the DOM, so
 * a host page (or a test harness) needs live positions to aim real clicks at a
 * planet and to read the run state without scraping pixels.
 */
window.__solarPanel = {
  snapshot: () => ({
    phase: state.phase,
    score: state.score,
    level: state.level,
    shields: state.shields,
    destroyed: state.destroyed,
    asteroids: state.asteroids.length,
    bolts: state.bolts.length,
    best: state.best,
    hostReady: host.ready,
    local: host.local,
    canSaveState: host.canSaveState,
    frames: state.frames,
    elapsed: Number(state.elapsed.toFixed(2)),
    errors: state.errors.slice(),
  }),
  planets: () =>
    PLANETS.map((planet) => ({
      id: planet.id,
      name: planet.name,
      x: toScreenX(planet.x),
      y: toScreenY(planet.y),
      radius: planet.r * view.unit,
      cooldown: planet.cooldown,
    })),
  aim: (planetId) => window.__solarPanel.planets().find((planet) => planet.id === planetId) ?? null,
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
  refreshHud();
  showOverlay("ready");
  els.btnSpeed.textContent = `${state.speed}×`;
  els.btnSound.textContent = state.soundOn ? "🔊" : "🔇";
  els.badge.classList.remove("hidden");

  els.stage.addEventListener("pointerdown", handlePointerDown);
  els.stage.addEventListener("pointermove", handlePointerMove);
  els.stage.addEventListener("pointerleave", () => {
    state.hover = null;
  });
  els.overlay.addEventListener("click", handleOverlayClick);
  els.btnPause.addEventListener("click", () => {
    if (state.phase === "ready" || state.phase === "gameover") startGame();
    else togglePause();
  });
  els.btnSpeed.addEventListener("click", () => setSpeed(state.speed === 1 ? 2 : 1));
  els.btnSound.addEventListener("click", toggleSound);
  els.btnRestart.addEventListener("click", startGame);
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
  new ResizeObserver(() => resize()).observe(els.stage);

  requestAnimationFrame(loop);

  connectHost().catch(async (error) => {
    host.ready = false;
    console.warn("[solar-system] running without a host:", error.message);
    const record = await probeLocalApi();
    if (record) {
      host.local = true;
      if (typeof record.best === "number") {
        state.best = record.best;
        refreshHud();
      }
      els.badge.textContent = "本地网页模式 · 成绩写入战绩";
    } else {
      els.badge.textContent = "离线预览模式 · 成绩不会保存";
    }
    els.badge.classList.remove("hidden");
    if (state.phase === "ready") showOverlay("ready");
  });
}

init();
