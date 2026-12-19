import * as THREE from 'three';
import { LANES, POWER, BEST_KEY, MUTE_KEY, clamp, damp, lerp } from './constants.js';
import { City } from './city.js';
import { Player } from './player.js';
import { Effects } from './effects.js';
import { ObstacleManager } from './obstacles.js';
import { SoundEngine } from './audio.js';

const DEATH_LABELS = {
  taxi: '一辆黄色出租车，结束了你的周一。',
  dumpster: '你一头扎进了第三大道最臭的垃圾桶。',
  cart: '热狗摊翻了，芥末酱和诉讼一起泼在你身上。',
  barrier: '施工围挡赢下了这场庭前动议。',
  cones: '三个交通锥，构成了完整的证据链。',
  scaffold: '你忘了低头。纽约从不原谅这一点。',
};

const RANKS = [
  [0, 'FIRST-YEAR ASSOCIATE', '一年级律师'],
  [420, 'ASSOCIATE', '执业律师'],
  [900, 'SENIOR ASSOCIATE', '高级律师'],
  [1600, 'JUNIOR PARTNER', '初级合伙人'],
  [2600, 'NAME PARTNER', '冠名合伙人'],
];

function formatStat(n) {
  return Math.floor(n).toLocaleString('en-US');
}

function storageGet(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function storageSet(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage can be blocked in private or file contexts */ }
}

function scoreString(n) {
  const s = String(Math.floor(n));
  return s.length < 6 ? s.padStart(6, '0') : s;
}

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.ui = this.cacheUI();
    this.mode = 'menu';
    this.time = 0;
    this.runTime = 0;
    this.frame = 0;
    this.firstFrame = true;
    this._scoreCache = '';
    this._metaCache = '';
    this._coinCache = '';
    this._toastTimer = null;
    this._coinBumpTimer = null;
    this._scoreBumpTimer = null;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.setClearColor(0x151c21, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, window.innerWidth < 760 ? 1.6 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(47, window.innerWidth / window.innerHeight, 0.1, 420);
    this.camPos = new THREE.Vector3(3.0, 2.35, 4.85);
    this.camLook = new THREE.Vector3(-0.95, 1.05, -0.05);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.city = new City(this.scene, this.renderer);
    this.player = new Player(this.scene);
    this.effects = new Effects(this.scene);
    this.obstacles = new ObstacleManager(this.scene, this.effects);
    this.heroLight = new THREE.PointLight(0xffe1bd, 4.0, 7.5, 2);
    this.heroLight.position.set(0, 2.6, 2.0);
    this.scene.add(this.heroLight);
    this.audio = new SoundEngine();

    this.best = Math.max(0, Number(storageGet(BEST_KEY) || 0) || 0);
    this.muted = storageGet(MUTE_KEY) === '1';
    this.audio.muted = this.muted;

    this.score = 0;
    this.distance = 0;
    this.coins = 0;
    this.styleBonus = 0;
    this.baseSpeed = 16.5;
    this.speed = 0;
    this.lane = 1;
    this.targetLane = 1;
    this.laneX = 0;
    this.laneV = 0;
    this.jumpY = 0;
    this.jumpV = 0;
    this.grounded = true;
    this.jumpBuffer = 0;
    this.sliding = false;
    this.slideTimer = 0;
    this.fastFall = false;
    this.powerTimers = { boost: 0, shield: 0, magnet: 0, double: 0 };
    this.powerFlags = { boost: false, shield: false, magnet: false, double: false };
    this.invulnerable = 0;
    this.shake = 0;
    this.countdownTime = 0;
    this.countdownDuration = 1.75;
    this.countdownShown = -2;
    this.goHideTimer = 0;
    this.tutorialTimer = 0;
    this.deathTimer = 0;
    this.deathCause = '你被拦在了第 42 街。';
    this.trailTimer = 0;
    this.slideFxTimer = 0;
    this.lastNearMissToast = -10;
    this.toastKind = '';
    this.lastToastAt = -10;
    this.flashTimer = 0;
    this.clock = new THREE.Clock();

    this.updateBestUI();
    this.bindEvents();
    this.setMutedVisibility();
    this.applyState('menu');
    this.updatePowerUI();
    this.renderer.render(this.scene, this.camera);
    this.firstFrame = false;
    this.ui.loader.classList.add('is-done');
    setTimeout(() => { this.ui.loader?.remove(); this.ui.loader = null; }, 1000);
    this.animate = this.animate.bind(this);
    requestAnimationFrame(this.animate);

    window.__COUNSEL_RUSH__ = this;
  }

  cacheUI() {
    const $ = (id) => document.getElementById(id);
    return {
      app: $('app'),
      canvas: $('game-canvas'),
      score: $('score'),
      distance: $('distance'),
      hudBest: $('hud-best'),
      coinCount: $('coin-count'),
      coinHud: document.querySelector('.coin-hud'),
      soundBtn: $('sound-btn'),
      pauseBtn: $('pause-btn'),
      tutorial: $('tutorial'),
      toast: $('toast'),
      toastTitle: $('toast-title'),
      toastSub: $('toast-sub'),
      countdown: $('countdown'),
      countdownNum: $('countdown-num'),
      countdownSub: $('countdown-sub'),
      startBtn: $('start-btn'),
      menuBest: $('menu-best'),
      resumeBtn: $('resume-btn'),
      quitBtn: $('quit-btn'),
      retryBtn: $('retry-btn'),
      menuBtn: $('menu-btn'),
      finalScore: $('final-score'),
      finalDistance: $('final-distance'),
      finalCoins: $('final-coins'),
      finalBest: $('final-best'),
      finalRank: $('rank-name'),
      recordBadge: $('record-badge'),
      deathCause: $('death-cause'),
      speedVignette: $('speed-vignette'),
      flash: $('flash'),
      loader: $('loader'),
      pauseScreen: $('pause-screen'),
      overScreen: $('over-screen'),
      chips: [...document.querySelectorAll('.power-chip')].map((node) => ({
        node,
        type: node.dataset.power,
        fill: node.querySelector('.power-timer'),
      })),
    };
  }

  bindEvents() {
    const prevent = (e) => e.preventDefault();
    document.addEventListener('keydown', this.onKeyDown.bind(this));
    this.ui.startBtn.addEventListener('click', () => {
      this.ui.startBtn.blur();
      this.startRun();
    });
    this.ui.retryBtn.addEventListener('click', () => {
      this.ui.retryBtn.blur();
      this.startRun();
    });
    this.ui.menuBtn.addEventListener('click', () => {
      this.ui.menuBtn.blur();
      this.audio.click();
      this.returnToMenu();
    });
    this.ui.pauseBtn.addEventListener('click', () => {
      this.ui.pauseBtn.blur();
      this.pause();
    });
    this.ui.resumeBtn.addEventListener('click', () => {
      this.ui.resumeBtn.blur();
      this.resume();
    });
    this.ui.quitBtn.addEventListener('click', () => {
      this.ui.quitBtn.blur();
      this.audio.click();
      this.returnToMenu();
    });
    this.ui.soundBtn.addEventListener('click', () => {
      this.ui.soundBtn.blur();
      this.toggleMute();
    });

    window.addEventListener('resize', this.onResize.bind(this));
    window.addEventListener('orientationchange', () => setTimeout(() => this.onResize(), 250));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.mode === 'running') this.pause();
    });
    window.addEventListener('blur', () => {
      if (this.mode === 'running') this.pause();
    });
    this.ui.canvas.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      this.touchStart = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        time: performance.now(),
      };
    }, { passive: true });
    this.ui.canvas.addEventListener('touchend', (e) => {
      if (!this.touchStart) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - this.touchStart.x;
      const dy = touch.clientY - this.touchStart.y;
      const threshold = Math.max(22, Math.min(window.innerWidth, window.innerHeight) * 0.035);
      if (this.mode === 'running') {
        if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) {
          this.handleJump();
        } else if (Math.abs(dx) > Math.abs(dy)) {
          this.changeLane(dx > 0 ? 1 : -1);
        } else if (dy < 0) {
          this.handleJump();
        } else {
          this.handleSlide();
        }
      }
      this.touchStart = null;
    }, { passive: true });
    this.ui.canvas.addEventListener('touchmove', prevent, { passive: false });
    window.addEventListener('contextmenu', (e) => {
      if (e.target === this.ui.canvas) e.preventDefault();
    });
  }

  onKeyDown(e) {
    if (e.repeat) return;
    const targetTag = e.target?.tagName;
    if (targetTag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return;
    const code = e.code;
    if (code === 'Space') {
      e.preventDefault();
      if (this.mode === 'menu' || this.mode === 'over') this.startRun();
      else if (this.mode === 'running') this.handleJump();
      else if (this.mode === 'paused') this.resume();
      return;
    }
    if (code === 'Enter') {
      if (this.mode === 'menu' || this.mode === 'over') {
        e.preventDefault();
        this.startRun();
      } else if (this.mode === 'paused') {
        e.preventDefault();
        this.resume();
      }
      return;
    }
    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (code === 'Escape' || code === 'KeyP') {
      e.preventDefault();
      if (this.mode === 'running') this.pause();
      else if (this.mode === 'paused') this.resume();
      return;
    }
    if (this.mode === 'running' || this.mode === 'countdown') {
      if (code === 'ArrowLeft' || code === 'KeyA') {
        e.preventDefault();
        this.changeLane(-1);
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        e.preventDefault();
        this.changeLane(1);
      } else if (code === 'ArrowUp' || code === 'KeyW') {
        e.preventDefault();
        if (this.mode === 'running') this.handleJump();
      } else if (code === 'ArrowDown' || code === 'KeyS') {
        e.preventDefault();
        if (this.mode === 'running') this.handleSlide();
      }
    }
  }

  setMutedVisibility() {
    this.ui.soundBtn.classList.toggle('is-muted', this.muted);
    this.ui.soundBtn.setAttribute('aria-label', this.muted ? '取消静音' : '静音');
  }

  toggleMute() {
    this.audio.unlock();
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    storageSet(MUTE_KEY, this.muted ? '1' : '0');
    this.setMutedVisibility();
    if (!this.muted) this.audio.click();
  }

  onResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, width < 760 ? 1.6 : 2));
    this.renderer.setSize(width, height, false);
  }

  updateBestUI() {
    this.ui.hudBest.textContent = formatStat(this.best);
    this.ui.menuBest.textContent = formatStat(this.best);
  }

  applyState(state) {
    this.mode = state;
    this.ui.app.dataset.state = state;
    if (state !== 'running') this.ui.tutorial.classList.remove('is-visible');
    if (state === 'menu') {
      this.ui.countdown.classList.remove('is-visible');
      this.ui.toast.classList.remove('is-visible');
      this.hideCountdown();
    }
  }

  resetRun() {
    this.score = 0;
    this.distance = 0;
    this.coins = 0;
    this.styleBonus = 0;
    this.baseSpeed = 16.5;
    this.speed = 0;
    this.lane = 1;
    this.targetLane = 1;
    this.laneX = 0;
    this.laneV = 0;
    this.jumpY = 0;
    this.jumpV = 0;
    this.grounded = true;
    this.jumpBuffer = 0;
    this.sliding = false;
    this.slideTimer = 0;
    this.fastFall = false;
    this.powerTimers = { boost: 0, shield: 0, magnet: 0, double: 0 };
    this.powerFlags = { boost: false, shield: false, magnet: false, double: false };
    this.invulnerable = 0;
    this.shake = 0;
    this.runTime = 0;
    this.tutorialTimer = 0;
    this.deathTimer = 0;
    this.trailTimer = 0;
    this.slideFxTimer = 0;
    this.lastNearMissToast = -10;
    this.lastToastAt = -10;
    this.toastKind = '';
    this.player.reset();
    this.player.root.position.set(0, 0, 0);
    this.obstacles.clear();
    this.effects.reset();
    this.updatePowerUI();
    this.updateHUD(true);
    this.ui.tutorial.classList.remove('is-visible');
    this.ui.countdown.classList.remove('is-visible');
    this.ui.speedVignette.style.opacity = '0';
    this.ui.recordBadge.classList.remove('is-visible');
    this._scoreCache = '';
    this._coinCache = '';
  }

  startRun() {
    if (this.mode === 'countdown' || this.mode === 'running' || this.mode === 'dying') return;
    this.audio.unlock();
    this.audio.click();
    this.resetRun();
    this.applyState('countdown');
    this.countdownTime = this.countdownDuration;
    this.countdownShown = -2;
    this.goHideTimer = 0;
    this.ui.countdown.classList.add('is-visible');
    this.audio.startMusic();
    this.audio.setMuted(this.muted);
    this.audio.setBoost(false);
  }

  beginRunning() {
    this.applyState('running');
    this.obstacles.reset();
    this.speed = this.baseSpeed;
    this.goHideTimer = 0.38;
    this.tutorialTimer = 8;
    this.ui.tutorial.classList.add('is-visible');
    this.audio.tone({ freq: 196, endFreq: 392, type: 'triangle', duration: 0.32, volume: 0.08 });
    this.audio.noiseBurst({ duration: 0.32, volume: 0.1, frequency: 800, type: 'bandpass' });
    this.addShake(0.08);
    this.showToast('开庭在即', '跑起来，律师。', '#d8b46e', 1800, 'start');
  }

  returnToMenu() {
    this.audio.stopMusic(0.4);
    this.audio.setBoost(false);
    this.obstacles.clear();
    this.effects.reset();
    this.player.reset();
    this.player.root.position.set(0, 0, 0);
    this.powerTimers = { boost: 0, shield: 0, magnet: 0, double: 0 };
    this.powerFlags = { boost: false, shield: false, magnet: false, double: false };
    this.player.setShield(false);
    this.player.setBoost(false);
    this.speed = 0;
    this.jumpY = 0;
    this.jumpV = 0;
    this.grounded = true;
    this.sliding = false;
    this.laneX = 0;
    this.laneV = 0;
    this.targetLane = 1;
    this.lane = 1;
    this.shake = 0;
    this.applyState('menu');
    this.hideCountdown();
    this.ui.tutorial.classList.remove('is-visible');
    this.hideToast();
    this.ui.speedVignette.style.opacity = '0';
    this.updatePowerUI();
    this.updateBestUI();
    this.updateHUD(true);
  }

  pause() {
    if (this.mode !== 'running') return;
    this.applyState('paused');
    this.audio.pauseMusic();
    this.audio.click();
    this.ui.tutorial.classList.remove('is-visible');
  }

  resume() {
    if (this.mode !== 'paused') return;
    this.audio.unlock();
    this.audio.resumeMusic();
    this.applyState('running');
    this.audio.click();
    this.clock.getDelta();
    this.ui.tutorial.classList.remove('is-visible');
  }

  changeLane(dir) {
    if (this.mode !== 'running' && this.mode !== 'countdown') return;
    const next = clamp(this.targetLane + dir, 0, 2);
    if (next === this.targetLane) return;
    this.targetLane = next;
    this.audio.lane();
  }

  handleJump() {
    if (this.mode !== 'running') return;
    if (this.grounded) {
      this.performJump();
    } else {
      this.jumpBuffer = 0.14;
    }
  }

  performJump() {
    this.grounded = false;
    this.jumpV = 9.6;
    this.jumpY = Math.max(this.jumpY, 0.015);
    this.sliding = false;
    this.slideTimer = 0;
    this.fastFall = false;
    this.jumpBuffer = 0;
    this.audio.jump();
    this.effects.spawn(new THREE.Vector3(this.laneX, 0.12, 0.2), {
      color: 0xb9a98e, count: 7, speed: 1.6, size: 0.17, life: 0.4,
      spread: 0.25, gravity: 1.2, drag: 3, upward: 0.5,
    });
  }

  handleSlide() {
    if (this.mode !== 'running') return;
    if (!this.grounded) {
      this.jumpV = Math.min(this.jumpV, -13.5);
      this.fastFall = true;
      this.audio.slide();
      return;
    }
    this.startSlide(0.66);
  }

  startSlide(duration = 0.66) {
    if (this.mode !== 'running') return;
    this.sliding = true;
    this.slideTimer = Math.max(this.slideTimer, duration);
    this.jumpBuffer = 0;
    this.audio.slide();
    this.effects.spawn(new THREE.Vector3(this.laneX, 0.14, 0.5), {
      color: 0xc1b59f, count: 5, speed: 1.1, size: 0.19, life: 0.45,
      spread: 0.3, gravity: -0.4, drag: 2.4, upward: 0.4,
      direction: new THREE.Vector3(0, 0, 1),
    });
  }

  update(dt) {
    this.time += dt;
    if (this.mode === 'menu') this.updateMenu(dt);
    else if (this.mode === 'countdown') this.updateCountdown(dt);
    else if (this.mode === 'running') this.updateRunning(dt);
    else if (this.mode === 'dying') this.updateDying(dt);
    else if (this.mode === 'paused' || this.mode === 'over') this.updateIdleWorld(dt);
    this.heroLight.position.set(this.laneX, 2.55 + this.jumpY, 2.0);
    this.heroLight.color.setHex(this.powerFlags.boost ? 0xffa951 : 0xffe1bd);
    this.heroLight.intensity = this.powerFlags.boost ? 7.0 : 4.0;
    this.audio.update(dt, this.mode === 'running' || this.mode === 'countdown' || this.mode === 'dying');
    this.updateCamera(dt);
  }

  updateMenu(dt) {
    this.player.root.position.set(0, 0, 0);
    this.player.update(dt, { state: 'menu' });
    this.city.update(dt, 2.6, 0);
    this.effects.update(dt, this.camera, 0, 2.6, 0);
    this.ui.speedVignette.style.opacity = '0';
  }

  updateIdleWorld(dt) {
    if (this.mode === 'over') {
      this.city.update(dt, 0.35, this.laneX);
      this.player.update(dt, { state: 'dead', jumpY: this.jumpY });
      this.effects.update(dt, this.camera, this.laneX, 0.35, 0);
    }
  }

  updateCountdown(dt) {
    this.countdownTime -= dt;
    const elapsed = this.countdownDuration - this.countdownTime;
    const labels = ['3', '2', '1', 'GO'];
    const index = clamp(Math.floor(elapsed / 0.5), 0, 3);
    if (index !== this.countdownShown) {
      this.countdownShown = index;
      this.showCountdown(labels[index]);
    }
    const progress = clamp(elapsed / this.countdownDuration, 0, 1);
    const citySpeed = lerp(4.5, 14.5, progress);
    this.updateLane(dt * 0.7);
    this.player.root.position.set(this.laneX, 0, 0);
    this.player.update(dt, {
      state: 'running', speed: 12, grounded: true, sliding: false,
      laneVelocity: this.laneV, jumpY: 0,
    });
    this.city.update(dt, citySpeed, this.laneX);
    this.effects.update(dt, this.camera, this.laneX, citySpeed, 0);
    this.ui.speedVignette.style.opacity = String(clamp((citySpeed - 16) / 70, 0, 0.2));
    if (this.countdownTime <= 0) this.beginRunning();
  }

  updateRunning(dt) {
    this.runTime += dt;
    this.invulnerable = Math.max(0, this.invulnerable - dt);
    if (this.goHideTimer > 0) {
      this.goHideTimer -= dt;
      if (this.goHideTimer <= 0) this.hideCountdown();
    }
    if (this.tutorialTimer > 0) {
      this.tutorialTimer -= dt;
      if (this.tutorialTimer <= 0) this.ui.tutorial.classList.remove('is-visible');
    }

    this.updatePowerTimers(dt);

    this.baseSpeed = Math.min(34, 16.5 + this.distance * 0.0067);
    const boostActive = this.powerFlags.boost;
    const desiredSpeed = this.baseSpeed * (boostActive ? 1.52 : 1);
    this.speed = damp(this.speed, desiredSpeed, boostActive ? 3.2 : 1.9, dt);
    this.distance += this.speed * dt;
    const scoreFactor = (boostActive ? 2 : 1) * (this.powerFlags.double ? 2 : 1);
    this.score += this.speed * dt * scoreFactor;

    if (this.jumpBuffer > 0) {
      this.jumpBuffer -= dt;
      if (this.grounded && this.mode === 'running') {
        this.performJump();
      }
    }

    this.updateLane(dt);

    if (!this.grounded) {
      this.jumpV -= 30 * dt;
      this.jumpY += this.jumpV * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpV = 0;
        this.grounded = true;
        this.land();
      }
    }

    if (this.sliding) {
      this.slideTimer -= dt;
      if (this.slideTimer <= 0) this.sliding = false;
    }

    this.player.root.position.set(this.laneX, this.jumpY, 0);
    this.player.update(dt, {
      state: 'running',
      speed: this.speed,
      grounded: this.grounded,
      sliding: this.sliding,
      laneVelocity: this.laneV,
      jumpY: this.jumpY,
    });

    this.city.update(dt, this.speed, this.laneX);

    const pstate = {
      x: this.laneX,
      jumpY: this.jumpY,
      sliding: this.sliding,
      shield: this.powerFlags.shield,
      boost: this.powerFlags.boost,
      magnet: this.powerFlags.magnet,
      invulnerable: this.invulnerable > 0,
    };
    const events = this.obstacles.update(dt, this.speed, pstate, { collide: true, spawn: true });
    this.handleEvents(events);

    if (this.sliding) {
      this.slideFxTimer -= dt;
      if (this.slideFxTimer <= 0) {
        this.slideFxTimer = 0.06;
        this.effects.spawn(new THREE.Vector3(this.laneX + (Math.random() - 0.5) * 0.3, 0.1, 0.4), {
          color: 0xc4b59f, count: 2, speed: 1.5, size: 0.2, life: 0.4,
          spread: 0.18, gravity: -0.4, drag: 2, upward: 0.25,
          direction: new THREE.Vector3(0, 0, 1),
        });
      }
    }
    if (boostActive) {
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.045;
        this.effects.trail(new THREE.Vector3(
          this.laneX + (Math.random() - 0.5) * 0.6,
          0.55 + this.jumpY + Math.random() * 0.9,
          0.35
        ));
      }
      this.addShake(0.018);
    }

    this.effects.update(dt, this.camera, this.laneX, this.speed, boostActive ? 1 : 0);
    const v = clamp((this.speed - 20) / 40 + (boostActive ? 0.58 : 0), 0, 0.92);
    this.ui.speedVignette.style.opacity = v.toFixed(3);
    this.updateHUD();
    this.updatePowerUI();
  }

  updateDying(dt) {
    this.deathTimer += dt;
    this.speed = damp(this.speed, 0, 2.2, dt);
    this.invulnerable = 0;
    this.player.update(dt, { state: 'dead', jumpY: this.jumpY });
    this.city.update(dt, this.speed, this.laneX);
    this.obstacles.update(dt, this.speed, {
      x: this.laneX, jumpY: this.jumpY, sliding: false,
      shield: false, boost: false, magnet: false, invulnerable: true,
    }, { collide: false, spawn: false });
    this.effects.update(dt, this.camera, this.laneX, this.speed, 0);
    const fade = clamp(1 - this.deathTimer / 0.9, 0, 1);
    this.ui.speedVignette.style.opacity = String(fade * 0.25);
    if (this.deathTimer > 1.18) this.showGameOver();
  }

  updateLane(dt) {
    const targetX = LANES[this.targetLane];
    const stiffness = 210;
    const damping = 29;
    const accel = (targetX - this.laneX) * stiffness - this.laneV * damping;
    this.laneV += accel * dt;
    this.laneX += this.laneV * dt;
    if (Math.abs(targetX - this.laneX) < 0.0015 && Math.abs(this.laneV) < 0.003) {
      this.laneX = targetX;
      this.laneV = 0;
    }
    const nearest = Math.min(2, Math.max(0, Math.round((this.laneX + 3.2) / 3.2)));
    this.lane = nearest;
  }

  land() {
    this.effects.spawn(new THREE.Vector3(this.laneX, 0.1, 0.15), {
      color: 0xb9aa93, count: 10, speed: 2.2, size: 0.18, life: 0.45,
      spread: 0.28, gravity: 1.4, drag: 3, upward: 0.35,
    });
    if (this.fastFall) {
      this.fastFall = false;
      this.startSlide(0.5);
    }
  }

  updatePowerTimers(dt) {
    const prev = { ...this.powerFlags };
    for (const type of Object.keys(this.powerTimers)) {
      if (this.powerTimers[type] > 0) {
        this.powerTimers[type] = Math.max(0, this.powerTimers[type] - dt);
      }
    }
    this.powerFlags = {
      boost: this.powerTimers.boost > 0,
      shield: this.powerTimers.shield > 0,
      magnet: this.powerTimers.magnet > 0,
      double: this.powerTimers.double > 0,
    };
    if (prev.shield !== this.powerFlags.shield) this.player.setShield(this.powerFlags.shield);
    if (prev.boost !== this.powerFlags.boost) {
      this.player.setBoost(this.powerFlags.boost);
      this.audio.setBoost(this.powerFlags.boost);
      if (!this.powerFlags.boost) {
        this.showToast('冲刺结束', '继续换道，别让计费器停下', '#d8b46e', 1600, 'minor');
      }
    }
  }

  activatePower(type) {
    if (!POWER[type]) return;
    this.powerTimers[type] = Math.max(this.powerTimers[type], POWER[type].duration);
    this.audio.powerup(type);
    this.score += 100;
    const color = POWER[type].color;
    const messages = {
      boost: ['浓缩咖啡 · 加速', '短暂无敌冲刺，障碍直接穿过'],
      shield: ['法律护盾 · 已生效', '替你挡下一次碰撞'],
      magnet: ['案卷磁吸 · 已开启', '自动吸走附近的金币'],
      double: ['双倍计费 · 已开启', '金币与冲刺分数翻倍'],
    }[type];
    this.showToast(messages[0], messages[1], color, 2300, 'power');
    if (type === 'boost') {
      this.player.setBoost(true);
      this.audio.setBoost(true);
      this.addShake(0.18);
      this.flash('rgba(255,177,88,.28)', 380);
      this.effects.boostBurst(new THREE.Vector3(this.laneX, 1.3 + this.jumpY, -0.3));
    } else if (type === 'shield') {
      this.player.setShield(true);
      this.effects.shieldPickup(new THREE.Vector3(this.laneX, 1.2 + this.jumpY, 0));
      this.flash('rgba(116,225,255,.16)', 300);
    } else {
      this.flash(`rgba(${type === 'magnet' ? '177,132,255' : '255,215,122'},.12)`, 260);
    }
    this.bumpScore();
    this.updatePowerUI();
  }

  handleEvents(events) {
    for (const ev of events) {
      if (this.mode !== 'running') break;
      if (ev.type === 'coin') {
        const mult = this.powerFlags.double ? 2 : 1;
        this.coins += mult;
        this.score += 20 * mult;
        this.effects.coinBurst(ev.position);
        this.audio.coin();
        this.bumpCoins();
      } else if (ev.type === 'powerup') {
        this.activatePower(ev.power);
      } else if (ev.type === 'clear') {
        this.score += 18;
        this.styleBonus += 18;
        if (ev.position) this.effects.spawn(ev.position, {
          color: 0xe7d3a5, count: 4, speed: 1.4, size: 0.12, life: 0.32,
          spread: 0.24, gravity: 1.2, drag: 2.5, upward: 0.5,
        });
      } else if (ev.type === 'nearMiss') {
        this.score += 30;
        this.styleBonus += 30;
        this.audio.nearMiss();
        this.addShake(0.05);
        this.effects.spawn(ev.position, {
          color: 0xffe0a1, count: 8, speed: 2.9, size: 0.12, life: 0.48,
          spread: 0.35, gravity: 2.2, drag: 2.2, upward: 0.6,
        });
        if (this.time - this.lastNearMissToast > 1.5 && this.time - this.lastToastAt > 1.2) {
          this.lastNearMissToast = this.time;
          this.showToast('CLOSE CALL', '保险杠擦着西装过去 · +30', '#e4c380', 1150, 'minor');
        }
      } else if (ev.type === 'shieldSave') {
        this.onShieldSave(ev);
      } else if (ev.type === 'smash') {
        this.score += 15;
        this.effects.spawn(ev.position, {
          color: 0xffd38d, count: 18, speed: 5.5, size: 0.2, life: 0.75,
          spread: 0.6, gravity: 5, drag: 1.6, upward: 0.9,
        });
        this.audio.nearMiss();
        this.addShake(0.09);
      } else if (ev.type === 'crash') {
        this.onCrash(ev);
      }
    }
  }

  onShieldSave(ev) {
    this.powerTimers.shield = 0;
    this.powerFlags.shield = false;
    this.player.setShield(false);
    this.invulnerable = 1.05;
    this.score += 60;
    this.audio.shieldBreak();
    this.effects.shieldBreak(ev.position);
    this.flash('rgba(124,230,255,.26)', 480);
    this.addShake(0.34);
    this.showToast('异议成立', '法律护盾碎掉了，但你还站着', '#7de5ff', 1900, 'power');
    this.bumpScore();
    this.updatePowerUI();
  }

  onCrash(ev) {
    if (this.mode !== 'running') return;
    this.deathCause = DEATH_LABELS[ev.obj?.type] || '你被拦在了第 42 街。';
    this.mode = 'dying';
    this.deathTimer = 0;
    this.audio.crash();
    this.audio.setBoost(false);
    this.audio.stopMusic(1.1);
    this.effects.crash(ev.position);
    this.flash('rgba(207,74,57,.4)', 650);
    this.addShake(0.7);
    this.shake = Math.max(this.shake, 0.7);
    this.player.setDead();
    this.powerTimers = { boost: 0, shield: 0, magnet: 0, double: 0 };
    this.powerFlags = { boost: false, shield: false, magnet: false, double: false };
    this.sliding = false;
    this.ui.tutorial.classList.remove('is-visible');
    this.ui.speedVignette.style.opacity = '0';
    this.updatePowerUI();
    this.applyState('dying');
  }

  showGameOver() {
    if (this.mode === 'over') return;
    this.applyState('over');
    this.audio.stopMusic(0.3);
    const finalScore = Math.floor(this.score);
    const finalDistance = Math.floor(this.distance);
    const isRecord = finalScore > this.best;
    if (isRecord) {
      this.best = finalScore;
      storageSet(BEST_KEY, String(this.best));
    }
    this.ui.finalScore.textContent = formatStat(finalScore);
    this.ui.finalDistance.textContent = `${formatStat(finalDistance)} m`;
    this.ui.finalCoins.textContent = formatStat(this.coins);
    this.ui.finalBest.textContent = formatStat(this.best);
    this.ui.deathCause.textContent = this.deathCause;
    const rank = [...RANKS].reverse().find(([threshold]) => finalDistance >= threshold) || RANKS[0];
    this.ui.finalRank.textContent = `${rank[1]} · ${rank[2]}`;
    this.ui.recordBadge.classList.toggle('is-visible', isRecord && finalScore > 0);
    this.updateBestUI();
    this.hideToast();
    this.audio.click();
  }

  updateHUD(force = false) {
    const score = scoreString(this.score);
    if (force || score !== this._scoreCache) {
      this.ui.score.textContent = score;
      this._scoreCache = score;
    }
    const meta = `${formatStat(this.distance)} M|${formatStat(this.best)}`;
    if (force || meta !== this._metaCache) {
      this.ui.distance.textContent = `${formatStat(this.distance)} m`;
      this.ui.hudBest.textContent = formatStat(this.best);
      this._metaCache = meta;
    }
    const coin = String(this.coins);
    if (force || coin !== this._coinCache) {
      this.ui.coinCount.textContent = coin;
      this._coinCache = coin;
    }
  }

  updatePowerUI() {
    for (const chip of this.ui.chips) {
      const timer = this.powerTimers[chip.type] || 0;
      const active = timer > 0;
      chip.node.classList.toggle('is-active', active);
      if (active) {
        const duration = POWER[chip.type].duration;
        chip.node.style.setProperty('--t', String(clamp(timer / duration, 0, 1)));
      }
    }
  }

  showCountdown(label) {
    this.ui.countdown.classList.add('is-visible');
    this.ui.countdownNum.textContent = label;
    this.ui.countdownNum.classList.toggle('is-go', label === 'GO');
    this.ui.countdownNum.classList.remove('pop');
    void this.ui.countdownNum.offsetWidth;
    this.ui.countdownNum.classList.add('pop');
    this.ui.countdownSub.textContent = label === 'GO' ? 'MAKE YOUR CASE' : 'COURT IN SESSION';
    if (label === 'GO') {
      this.audio.tone({ freq: 523.25, endFreq: 783.99, type: 'triangle', duration: 0.3, volume: 0.12 });
      this.audio.tone({ freq: 1046.5, type: 'sine', duration: 0.35, volume: 0.05, delay: 0.04 });
    } else {
      this.audio.tone({ freq: 392, type: 'sine', duration: 0.12, volume: 0.07 });
    }
  }

  hideCountdown() {
    this.ui.countdown.classList.remove('is-visible');
  }

  showToast(title, sub, color = '#d8b46e', duration = 2000, kind = 'power') {
    clearTimeout(this._toastTimer);
    this.toastKind = kind;
    this.lastToastAt = this.time;
    this.ui.toastTitle.textContent = title;
    this.ui.toastSub.textContent = sub;
    this.ui.toast.style.setProperty('--toast-color', color);
    this.ui.toast.classList.toggle('is-minor', kind === 'minor');
    this.ui.toast.classList.add('is-visible');
    this._toastTimer = setTimeout(() => {
      this.ui.toast.classList.remove('is-visible');
      this.toastKind = '';
    }, duration);
  }

  hideToast() {
    clearTimeout(this._toastTimer);
    this.ui.toast.classList.remove('is-visible');
    this.toastKind = '';
  }

  bumpScore() {
    const el = this.ui.score;
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
    clearTimeout(this._scoreBumpTimer);
    this._scoreBumpTimer = setTimeout(() => el.classList.remove('is-bump'), 320);
  }

  bumpCoins() {
    const el = this.ui.coinHud;
    el.classList.remove('is-bump');
    void el.offsetWidth;
    el.classList.add('is-bump');
    clearTimeout(this._coinBumpTimer);
    this._coinBumpTimer = setTimeout(() => el.classList.remove('is-bump'), 280);
  }

  flash(color, duration = 400) {
    const el = this.ui.flash;
    el.style.background = color;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 0.85 }, { opacity: 0 }], {
      duration, easing: 'cubic-bezier(.16,.8,.3,1)', fill: 'forwards',
    });
  }

  addShake(amount) {
    this.shake = Math.min(0.85, this.shake + amount);
  }

  updateCamera(dt) {
    const portrait = this.camera.aspect < 0.78;
    let targetX = 0;
    let targetY = 0;
    let targetZ = 0;
    let lookX = 0;
    let lookY = 1.3;
    let lookZ = -12;
    let targetFov = 58;
    let lambda = 5.5;
    let roll = 0;

    if (this.mode === 'menu') {
      const t = this.time;
      if (portrait) {
        targetX = 2.35 + Math.sin(t * 0.22) * 0.12;
        targetY = 2.72 + Math.sin(t * 0.31) * 0.04;
        targetZ = 8.2;
        lookX = -0.4;
        lookY = 1.08;
        lookZ = 0.1;
        targetFov = 52;
      } else {
        targetX = 3.0 + Math.sin(t * 0.22) * 0.16;
        targetY = 2.35 + Math.sin(t * 0.31) * 0.045;
        targetZ = 4.85;
        lookX = -0.95;
        lookY = 1.05;
        lookZ = -0.05;
        targetFov = 48;
      }
      lambda = 2.8;
    } else if (this.mode === 'paused') {
      targetX = this.camPos.x;
      targetY = this.camPos.y;
      targetZ = this.camPos.z;
      lookX = this.camLook.x;
      lookY = this.camLook.y;
      lookZ = this.camLook.z;
      targetFov = this.camera.fov;
      lambda = 20;
    } else if (this.mode === 'dying' || this.mode === 'over') {
      targetX = this.laneX + 2.6;
      targetY = 2.25;
      targetZ = 6.1;
      lookX = this.laneX;
      lookY = 0.72;
      lookZ = 0;
      targetFov = 53;
      lambda = 2.6;
    } else {
      const speedNorm = clamp(this.speed / 34, 0, 1.5);
      if (portrait) {
        targetX = this.laneX * 0.3;
        targetY = 3.7 + this.jumpY * 0.08;
        targetZ = 8.6 + speedNorm * 0.65 + (this.powerFlags.boost ? 0.4 : 0);
        lookX = this.laneX * 0.22;
        lookY = 1.28 + this.jumpY * 0.18 - (this.sliding ? 0.18 : 0);
        lookZ = -14.6 - speedNorm * 3.0;
        targetFov = 76 + speedNorm * 4 + (this.powerFlags.boost ? 4 : 0);
      } else {
        targetX = this.laneX * 0.34;
        targetY = 3.15 + this.jumpY * 0.08;
        targetZ = 6.35 + speedNorm * 0.75 + (this.powerFlags.boost ? 0.32 : 0);
        lookX = this.laneX * 0.28;
        lookY = 1.25 + this.jumpY * 0.18 - (this.sliding ? 0.14 : 0);
        lookZ = -11.5 - speedNorm * 3.0;
        targetFov = 61 + speedNorm * 4.5 + (this.powerFlags.boost ? 6 : 0);
      }
      lambda = 5;
      roll = clamp(-this.laneV * 0.0028, -0.022, 0.022);
    }

    this.camPos.x = damp(this.camPos.x, targetX, lambda, dt);
    this.camPos.y = damp(this.camPos.y, targetY, lambda, dt);
    this.camPos.z = damp(this.camPos.z, targetZ, lambda, dt);
    this.camLook.x = damp(this.camLook.x, lookX, lambda + 1.5, dt);
    this.camLook.y = damp(this.camLook.y, lookY, lambda + 1.5, dt);
    this.camLook.z = damp(this.camLook.z, lookZ, lambda + 1.5, dt);

    this.shake = damp(this.shake, 0, 5.4, dt);
    const sx = (Math.random() - 0.5) * this.shake * 0.5;
    const sy = (Math.random() - 0.5) * this.shake * 0.4;
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);
    this.camera.rotation.z += roll + (Math.random() - 0.5) * this.shake * 0.035;

    this.camera.fov = damp(this.camera.fov, targetFov, 4.2, dt);
    this.camera.updateProjectionMatrix();
  }

  animate() {
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.034);
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    if (this.firstFrame) {
      this.firstFrame = false;
      this.ui.loader.classList.add('is-done');
    }
    this.frame++;
  }
}
