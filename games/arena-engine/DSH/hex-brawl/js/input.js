/* input.js — 鼠标/键盘操作与镜头
 * 依赖 engine.js(E)、hud.js(HUD)、render.js(RENDER)
 */
'use strict';

const INPUT = {
  mouse: { x: 0, y: 0, wx: 0, wy: 0 },
  keys: {},
  held: {},
  pendingAttackMove: false,
  inited: false,
  minimapDrag: false,
};

INPUT.init = function (canvas) {
  if (this.inited) return;
  this.inited = true;
  this.canvas = canvas;
  const self = this;

  const updateMouse = (e) => {
    const r = canvas.getBoundingClientRect();
    self.mouse.x = e.clientX - r.left;
    self.mouse.y = e.clientY - r.top;
  };
  canvas.addEventListener('mousemove', updateMouse);
  canvas.addEventListener('mousedown', (e) => {
    updateMouse(e);
    if (e.button === 2) return; // 由 contextmenu 处理
    if (e.button === 0) {
      if (self.pinging) return;
      if (e.altKey) {
        // Alt + 左键 = 快捷信号
        const w = RENDER.screenToWorld ? RENDER.screenToWorld(self.mouse.x, self.mouse.y) : { x: self.mouse.x, y: self.mouse.y };
        if (E.W && E.W.player) E.ping(w.x, w.y, 'alert', E.W.player);
        return;
      }
      if (self.pendingAttackMove) { self.attackMoveAt(self.mouse.x, self.mouse.y); self.pendingAttackMove = false; }
      else self.selectAt(self.mouse.x, self.mouse.y);
    }
  });
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    updateMouse(e);
    if (HUD.isBlocking()) return;
    const W = E.W; if (!W || W.state === 'ended') return;
    const p = W.player; if (!p || !p.alive) return;
    const w = RENDER.screenToWorld ? RENDER.screenToWorld(self.mouse.x, self.mouse.y) : { x: self.mouse.x, y: self.mouse.y };
    const target = self.unitAt(w.x, w.y, p.team);
    if (target) E.orderAttack(p, target);
    else E.orderMove(p, w.x, w.y);
    E.fx('click', { x: w.x, y: w.y, r: 12, color: '#7dffb0', dur: 0.25 });
  });
  canvas.addEventListener('mouseleave', () => { self.mouse.x = -999; self.mouse.y = -999; });

  // 小地图
  const mini = document.getElementById('minimap');
  if (mini) {
    const miniPos = (e) => {
      const r = mini.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    };
    const toWorld = (e) => {
      const m = miniPos(e);
      if (RENDER.minimapToWorld) return RENDER.minimapToWorld(m.x, m.y, m.w, m.h);
      const pad = 4;
      const W = E.W;
      const sx = (W.map.w) / Math.max(1, (m.w - pad * 2)), sy = (W.map.h) / Math.max(1, (m.h - pad * 2));
      const s = Math.max(sx, sy);
      return { x: U.clamp((m.x - pad) * s, 0, W.map.w), y: U.clamp((m.y - pad) * s, 0, W.map.h) };
    };
    mini.addEventListener('contextmenu', (e) => {
      e.preventDefault(); e.stopPropagation();
      const W = E.W; if (!W || !W.player || !W.player.alive || HUD.isBlocking()) return;
      const w = toWorld(e);
      E.orderMove(W.player, w.x, w.y);
    });
    mini.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      const w = toWorld(e);
      E.ping(w.x, w.y, 'alert', E.W.player ? E.W.player.team : 'blue');
    });
    mini.addEventListener('click', (e) => e.stopPropagation());
  }

  // 键盘
  const SLOTS = ['q', 'w', 'e', 'r'];
  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (self.keys[k]) return; // 忽略自动重复
    self.keys[k] = true;
    const W = E.W;
    if (k === 'escape') {
      HUD.togglePanel('help-overlay', false);
      HUD.togglePanel('shop', false);
      HUD.togglePanel('scoreboard', false);
      if (typeof HUD2 !== 'undefined' && HUD2.chatClose) HUD2.chatClose();
      return;
    }
    if (k === 'enter') { if (typeof HUD2 !== 'undefined' && HUD2.chatOpen) { HUD2.chatOpen(); e.preventDefault(); } return; }
    if (!W) return;
    if (k === 'tab') { e.preventDefault(); HUD.toggleScoreboard(); return; }
    if (k === 'p') { HUD.toggleShop(); return; }
    if (k === 'h') { HUD.togglePanel('help-overlay'); return; }
    if (k === 'm') { const on = AUDIO.toggle(); HUD.toast(on ? '音效已开启' : '音效已关闭'); return; }
    if (k === 'y') { W.camera.locked = !W.camera.locked; HUD.toast(W.camera.locked ? '镜头已锁定' : '镜头已解锁'); return; }
    if (k === 's') { if (W.player) E.stop(W.player); return; }
    if (k === 'a') { self.pendingAttackMove = true; HUD.toast('攻击移动：点击地面'); return; }
    if (k === 'g') { self.pinging = true; if (typeof HUD2 !== 'undefined' && HUD2.pingWheel) HUD2.pingWheel(true, self.mouse.x, self.mouse.y); return; }
    if (k === 'b') {
      const r = E.recall(W.player);
      HUD.toast(r.ok ? '正在回城…（受到伤害会打断）' : r.msg);
      return;
    }
    if (k === ' ') { e.preventDefault(); if (W.player) E.centerOn(W.player); return; }
    if (HUD.isBlocking()) return;
    const p = W.player; if (!p) return;
    if (SLOTS.indexOf(k) >= 0) {
      if (e.ctrlKey) { E.levelAbility(p, k); return; }
      self.held[k] = performance.now();
      self.aimSlot = k;
      return;
    }
    if (k === 'd' || k === 'f') { self.castSummoner(k); return; }
    // 装备主动技能：1 2 3 5 6 7；4 = 饰品/先锋之眼
    const ITEM_KEYS = { '1': 0, '2': 1, '3': 2, '5': 3, '6': 4, '7': 5 };
    if (ITEM_KEYS[k] != null) {
      const idx = ITEM_KEYS[k];
      const w = RENDER.screenToWorld ? RENDER.screenToWorld(self.mouse.x, self.mouse.y) : { x: self.mouse.x, y: self.mouse.y };
      if (!E.useItem(p, idx, w.x, w.y)) HUD.toast('该装备没有主动效果或正在冷却');
      return;
    }
    if (k === '4') {
      const w = RENDER.screenToWorld ? RENDER.screenToWorld(self.mouse.x, self.mouse.y) : { x: self.mouse.x, y: self.mouse.y };
      if (p.K.heraldEye && E.useHeraldEye) { E.useHeraldEye(p); return; }
      const ws = E.wardState ? E.wardState(p) : null;
      if (ws && ws.charges > 0) { if (!E.placeWard(p, ws.type, w.x, w.y)) HUD.toast('无法在这里放置守卫'); }
      else HUD.toast('饰品充能中（' + Math.ceil((ws && ws.rechargeIn) || 0) + ' 秒）');
      return;
    }
  });
  window.addEventListener('keyup', (e) => {
    const k = e.key.toLowerCase();
    self.keys[k] = false;
    const W = E.W;
    if (k === 'g' && self.pinging) {
      self.pinging = false;
      if (typeof HUD2 !== 'undefined' && HUD2.pingWheel) HUD2.pingWheel(false, self.mouse.x, self.mouse.y);
      return;
    }
    if (!W || !W.player) return;
    if (SLOTS.indexOf(k) >= 0 && self.held[k]) {
      const held = performance.now() - self.held[k];
      delete self.held[k];
      self.aimSlot = null;
      W.indicators = [];
      if (HUD.isBlocking()) return;
      self.castAbility(k);
    }
  });
  window.addEventListener('blur', () => { self.keys = {}; self.held = {}; if (E.W) E.W.indicators = []; });
};

INPUT.unitAt = function (wx, wy, team) {
  const W = E.W;
  let best = null, bestD = 1e9;
  for (const u of W.units) {
    if (!u.alive || u.kind === 'relic' || u.kind === 'gate') continue;
    if (u.team === team && u.kind !== 'champ') continue;
    if (!E.canSee(team, u)) continue;
    const d = U.dist(wx, wy, u.x, u.y);
    if (d < u.r + 16 && d < bestD) { best = u; bestD = d; }
  }
  return best;
};
INPUT.selectAt = function (sx, sy) {
  const W = E.W; if (!W) return;
  const w = RENDER.screenToWorld ? RENDER.screenToWorld(sx, sy) : { x: sx, y: sy };
  const u = this.unitAt(w.x, w.y, W.player.team);
  if (u && u.kind === 'champ') {
    W.selected = u;
    const ch = DATA.champ(u.champKey);
    HUD.tip('<div class="tt-title">' + u.name + '</div><div class="tt-sub">' + ch.title + ' · ' + u.level + ' 级</div>' +
      '<div class="tt-stats"><div class="tt-stat">生命 ' + Math.round(u.hp) + ' / ' + Math.round(u.maxHp) + '</div>' +
      '<div class="tt-stat">攻击力 ' + Math.round(u.stats.ad) + '</div>' +
      '<div class="tt-stat">护甲 ' + Math.round(u.stats.armor) + '　魔抗 ' + Math.round(u.stats.mr) + '</div>' +
      '<div class="tt-stat">KDA ' + u.kills + ' / ' + u.deaths + ' / ' + u.assists + '</div></div>');
  } else W.selected = null;
};
INPUT.attackMoveAt = function (sx, sy) {
  const W = E.W; if (!W || !W.player) return;
  const w = RENDER.screenToWorld ? RENDER.screenToWorld(sx, sy) : { x: sx, y: sy };
  E.orderAttackMove(W.player, w.x, w.y);
  E.fx('click', { x: w.x, y: w.y, r: 16, color: '#ff9a3c', dur: 0.3 });
};
INPUT.castAbility = function (slot) {
  const W = E.W; if (!W || !W.player || !W.player.alive) return;
  const w = RENDER.screenToWorld ? RENDER.screenToWorld(this.mouse.x, this.mouse.y) : { x: this.mouse.x, y: this.mouse.y };
  if (!E.castAbility(W.player, slot, w.x, w.y)) {
    const st = W.player.abilities[slot];
    if (st && st.level <= 0) HUD.toast('技能尚未学习（Ctrl + ' + slot.toUpperCase() + ' 升级）');
    else if (st && st.mana > W.player.mana) HUD.toast('法力不足');
  }
};
INPUT.castSummoner = function (key) {
  const W = E.W; if (!W || !W.player || !W.player.alive) return;
  const w = RENDER.screenToWorld ? RENDER.screenToWorld(this.mouse.x, this.mouse.y) : { x: this.mouse.x, y: this.mouse.y };
  E.castSummoner(W.player, key, w.x, w.y);
};
INPUT.update = function (W, dt) {
  if (!W || !W.player) return;
  // 世界坐标
  if (RENDER.screenToWorld) { const w = RENDER.screenToWorld(this.mouse.x, this.mouse.y); this.mouse.wx = w.x; this.mouse.wy = w.y; }
  // 镜头
  const cam = W.camera;
  if (cam.locked) { cam.x = U.lerp(cam.x, W.player.x, Math.min(1, dt * 8)); cam.y = U.lerp(cam.y, W.player.y, Math.min(1, dt * 8)); }
  else {
    const speed = 900 * dt;
    let dx = 0, dy = 0;
    if (this.keys['arrowleft']) dx -= 1; if (this.keys['arrowright']) dx += 1;
    if (this.keys['arrowup']) dy -= 1; if (this.keys['arrowdown']) dy += 1;
    const vw = this.canvas.clientWidth || 1600, vh = this.canvas.clientHeight || 900;
    const edge = 24;
    if (this.mouse.x >= 0 && this.mouse.x < edge) dx -= 1;
    if (this.mouse.x > vw - edge) dx += 1;
    if (this.mouse.y >= 0 && this.mouse.y < edge) dy -= 1;
    if (this.mouse.y > vh - edge) dy += 1;
    cam.x += dx * speed; cam.y += dy * speed;
  }
  const vw = (this.canvas.clientWidth || 1600) / 2, vh = (this.canvas.clientHeight || 900) / 2;
  cam.x = U.clamp(cam.x, Math.min(vw, W.map.w / 2), Math.max(W.map.w - vw, W.map.w / 2));
  cam.y = U.clamp(cam.y, Math.min(vh, W.map.h / 2), Math.max(W.map.h - vh, W.map.h / 2));

  // 施法指示器（按住技能键时显示）
  W.indicators = [];
  if (this.aimSlot && !HUD.isBlocking()) {
    const p = W.player, st = p.abilities[this.aimSlot], ch = DATA.champ(p.champKey), ab = ch.abilities[this.aimSlot];
    if (st && st.level > 0) {
      const w = this.mouse;
      const ang = U.angle(p.x, p.y, w.wx, w.wy);
      if (ab.type === 'cone') W.indicators.push({ type: 'cone', x: p.x, y: p.y, angle: ang, range: ab.range, arc: 22, color: '#8fe3ff' });
      else if (ab.type === 'dash') W.indicators.push({ type: 'line', x: p.x, y: p.y, angle: ang, range: Math.min(800, Math.max(200, U.dist(p.x, p.y, w.wx, w.wy))), color: '#8fe3ff' });
      else if (ab.type === 'aoe' || ab.type === 'buff') W.indicators.push({ type: 'circle', x: p.x, y: p.y, r: Math.min(ab.range || 500, 550), color: '#8fe3ff' });
      else W.indicators.push({ type: 'line', x: p.x, y: p.y, angle: ang, range: ab.range, color: '#8fe3ff' });
    }
  }
};
