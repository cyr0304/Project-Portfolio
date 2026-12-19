/* engine3.js — 引擎覆盖层：把所有"英雄联盟专属系统"接进 v1 引擎
 * 依赖 core.js / data.champs*.js / data.maps.js / data.modes.js / data.gen.*.js / engine.js / engine2.js
 *
 * 手法：保留 v1 引擎（已通过测试），在其之上包装/替换关键入口：
 *   地形（格子+草丛+河道）、寻路（节点图 Dijkstra）、视野（草丛/守卫/真视）、
 *   符文、物品主动、惩戒/传送/回城、野区与史诗刷新、三路兵线、防御塔镀层、
 *   统计（伤害/承伤/治疗/视野）、聊天与信号、投降、目标计时。
 */
'use strict';

(function () {
  const DATA = (typeof window !== 'undefined' && window.DATA) || (globalThis.DATA = globalThis.DATA || {});
  if (typeof E === 'undefined') return;

  const LEGACY = {
    init: E.init, update: E.update, walkable: E.walkable, canSee: E.canSee,
    collectMods: E.collectMods, damage: E.damage, kill: E.kill, respawnChamp: E.respawnChamp,
    champTick: E.champTick, aiChamp: E.aiChamp, updateWaves: E.updateWaves, regen: E.regen,
    castSummoner: E.castSummoner, buyItem: E.buyItem,
  };

  /* ==================================================================== */
  /* 1. 格子地形                                                          */
  /* ==================================================================== */
  const GRID = { cell: 50, w: 0, h: 0, data: null, mapId: null, bushes: [], map: null };

  function rasterize(map) {
    const cell = map.cell || 50;
    const w = Math.ceil(map.w / cell), h = Math.ceil(map.h / cell);
    const data = new Uint8Array(w * h); // 0 墙 1 地面 2 草丛 3 河道 4 基地
    const fill = (rects, v) => {
      for (const r of (rects || [])) {
        const x0 = Math.max(0, Math.floor(r.x / cell)), x1 = Math.min(w - 1, Math.ceil((r.x + r.w) / cell) - 1);
        const y0 = Math.max(0, Math.floor(r.y / cell)), y1 = Math.min(h - 1, Math.ceil((r.y + r.h) / cell) - 1);
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * w + x] = v;
      }
    };
    fill(map.walkRects, 1);
    fill(map.riverRects, 3);
    fill(map.bushRects, 2);
    fill(map.baseRects ? [map.baseRects.blue, map.baseRects.red] : [], 4);
    return { cell: cell, w: w, h: h, data: data };
  }

  function buildGrid(map) {
    GRID.mapId = map.id;
    GRID.map = map;
    GRID.cell = map.cell || 50;
    const g = rasterize(map);
    GRID.w = g.w; GRID.h = g.h; GRID.data = g.data;
    GRID.bushes = (map.bushRects || []).slice();
    // 兼容：把墙以矩形形式暴露给渲染（旧渲染路径仍然可用）
    if (!map.walls || !map.walls.length) map.walls = legacyWallsFromGrid(g, map);
  }
  function legacyWallsFromGrid(g, map) {
    const out = [];
    const cell = g.cell;
    for (let y = 0; y < g.h; y++) {
      let run = 0;
      for (let x = 0; x < g.w; x++) {
        const wall = g.data[y * g.w + x] === 0;
        if (wall) run++;
        else if (run) { out.push({ x: (x - run) * cell, y: y * cell, w: run * cell, h: cell }); run = 0; }
      }
      if (run) out.push({ x: (g.w - run) * cell, y: y * cell, w: run * cell, h: cell });
    }
    return out;
  }
  function cellAt(x, y) {
    if (!GRID.data) return 1;
    const cx = Math.floor(x / GRID.cell), cy = Math.floor(y / GRID.cell);
    if (cx < 0 || cy < 0 || cx >= GRID.w || cy >= GRID.h) return 0;
    return GRID.data[cy * GRID.w + cx];
  }
  E.cellAt = cellAt;
  E.inBush = function (x, y) { return cellAt(x, y) === 2; };
  E.walkable = function (x, y, r) {
    if (!GRID.data) return LEGACY.walkable(x, y, r);
    const rr = r || 20;
    if (cellAt(x, y) === 0) return false;
    // 半径采样：四角 + 四边中点
    const k = rr * 0.7;
    return cellAt(x + k, y) !== 0 && cellAt(x - k, y) !== 0 && cellAt(x, y + k) !== 0 && cellAt(x, y - k) !== 0 &&
      cellAt(x + k * 0.7, y + k * 0.7) !== 0 && cellAt(x - k * 0.7, y + k * 0.7) !== 0 &&
      cellAt(x + k * 0.7, y - k * 0.7) !== 0 && cellAt(x - k * 0.7, y - k * 0.7) !== 0;
  };
  E.resolveWalls = function (u) {
    if (!GRID.data) return;
    let guard = 0;
    while (!E.walkable(u.x, u.y, u.r) && guard++ < 24) {
      // 朝地图中心方向推进一步，直到可通行
      const ang = U.angle(u.x, u.y, GRID.map.w / 2, GRID.map.h / 2);
      u.x += Math.cos(ang) * 30; u.y += Math.sin(ang) * 30;
    }
    const spot = E.nearestWalkable(u.x, u.y, u.r);
    u.x = spot.x; u.y = spot.y;
  };
  E.nearestWalkable = function (x, y, r) {
    if (!GRID.data) return { x: x, y: y };
    if (E.walkable(x, y, r)) return { x: x, y: y };
    for (let step = 25; step <= 900; step += 25) {
      for (let a = 0; a < 16; a++) {
        const ang = a / 16 * U.TAU;
        const nx = x + Math.cos(ang) * step, ny = y + Math.sin(ang) * step;
        if (E.walkable(nx, ny, r)) return { x: nx, y: ny };
      }
    }
    return { x: x, y: y };
  };

  /* ==================================================================== */
  /* 2. 寻路：节点图 Dijkstra + 直线平滑                                   */
  /* ==================================================================== */
  const GRAPH = { nodes: [], adj: [], mapId: null };
  function buildGraph(map) {
    GRAPH.nodes = (map.nodes || []).map(n => ({ id: n.id, x: n.x, y: n.y, kind: n.kind }));
    GRAPH.adj = GRAPH.nodes.map(() => []);
    const byId = {};
    GRAPH.nodes.forEach((n, i) => { byId[n.id] = i; });
    for (const e of (map.edges || [])) {
      const a = byId[e[0]], b = byId[e[1]];
      if (a == null || b == null) continue;
      const w = U.dist(GRAPH.nodes[a].x, GRAPH.nodes[a].y, GRAPH.nodes[b].x, GRAPH.nodes[b].y);
      GRAPH.adj[a].push({ n: b, w: w }); GRAPH.adj[b].push({ n: a, w: w });
    }
    GRAPH.mapId = map.id;
    GRAPH.byId = byId;
  }
  function nearestNodeIdx(x, y) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < GRAPH.nodes.length; i++) {
      const d = U.dist2(x, y, GRAPH.nodes[i].x, GRAPH.nodes[i].y);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  function dijkstra(fromIdx, toIdx) {
    const n = GRAPH.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const done = new Uint8Array(n);
    dist[fromIdx] = 0;
    for (let it = 0; it < n; it++) {
      let u = -1, bd = Infinity;
      for (let i = 0; i < n; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0 || u === toIdx) break;
      done[u] = 1;
      for (const e of GRAPH.adj[u]) {
        const nd = dist[u] + e.w;
        if (nd < dist[e.n]) { dist[e.n] = nd; prev[e.n] = u; }
      }
    }
    if (dist[toIdx] === Infinity) return null;
    const path = [];
    for (let v = toIdx; v >= 0; v = prev[v]) path.unshift(v);
    return path;
  }
  const routeCache = new Map();
  E.route = function (fx, fy, tx, ty) {
    if (!GRAPH.nodes.length) return [{ x: tx, y: ty }];
    const a = nearestNodeIdx(fx, fy), b = nearestNodeIdx(tx, ty);
    if (a < 0 || b < 0) return [{ x: tx, y: ty }];
    const key = a + '>' + b;
    let idxPath = routeCache.get(key);
    if (!idxPath) { idxPath = dijkstra(a, b) || [b]; routeCache.set(key, idxPath); }
    const pts = idxPath.map(i => ({ x: GRAPH.nodes[i].x, y: GRAPH.nodes[i].y }));
    // 首尾直接用真实坐标
    if (U.dist(fx, fy, pts[0].x, pts[0].y) < 400) pts[0] = { x: fx, y: fy }; else pts.unshift({ x: fx, y: fy });
    pts.push({ x: tx, y: ty });
    // 直线可达时压缩中间点
    const out = [];
    let i = 0;
    while (i < pts.length) {
      let j = pts.length - 1;
      while (j > i + 1 && !straightOk(pts[i], pts[j])) j--;
      out.push(pts[i]);
      if (j === i) break;
      i = j;
    }
    if (out[out.length - 1] !== pts[pts.length - 1]) out.push(pts[pts.length - 1]);
    return out;
  };
  function straightOk(a, b) {
    const d = U.dist(a.x, a.y, b.x, b.y);
    const steps = Math.max(2, Math.ceil(d / 60));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (!E.walkable(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 40)) return false;
    }
    return true;
  }
  E.orderRouteMove = function (u, x, y) {
    const route = E.route(u.x, u.y, x, y);
    u.K.route = route;
    u.K.routeX = x; u.K.routeY = y;
    u.K.order = { type: 'route', x: x, y: y };
    u.K.attackTarget = null;
  };
  E.routeStep = function (u, dt) {
    const r = u.K.route;
    if (!r || !r.length) return true;
    let target = r[0];
    while (target && U.dist(u.x, u.y, target.x, target.y) < 60 && r.length > 1) { r.shift(); target = r[0]; }
    if (!target) { u.K.route = null; return true; }
    const ang = U.angle(u.x, u.y, target.x, target.y);
    const sp = (u.stats.ms || 300) * (1 - (u.cc.slowT > 0 ? u.cc.slowPct : 0));
    const step = sp * dt;
    const nx = u.x + Math.cos(ang) * step, ny = u.y + Math.sin(ang) * step;
    if (E.walkable(nx, ny, u.r)) { u.x = nx; u.y = ny; u.K.stuck = 0; }
    else if (E.walkable(nx, u.y, u.r)) { u.x = nx; u.K.stuck = 0; }
    else if (E.walkable(u.x, ny, u.r)) { u.y = ny; u.K.stuck = 0; }
    else {
      // 被地形卡住：朝地图中心挪一小步，并累计卡住帧数（长时间卡住才放弃路线）
      const ca = U.angle(u.x, u.y, E.W.map.w / 2, E.W.map.h / 2);
      const sx = u.x + Math.cos(ca) * 26, sy = u.y + Math.sin(ca) * 26;
      if (E.walkable(sx, sy, u.r)) { u.x = sx; u.y = sy; }
      u.K.stuck = (u.K.stuck || 0) + 1;
      if (u.K.stuck > 150) { u.K.route = null; u.K.stuck = 0; return true; }
    }
    u.K.moving = true;
    u.facing = U.turnTo(u.facing, ang, 12 * dt);
    u.anim.moving = true;
    u.anim.walkPhase += dt * 9;
    const last = r[r.length - 1];
    if (U.dist(u.x, u.y, last.x, last.y) < 40) { u.K.route = null; return true; }
    return false;
  };

  /* ==================================================================== */
  /* 3. 视野：草丛 / 守卫 / 隐身 / 真视                                    */
  /* ==================================================================== */
  E.canSee = function (team, u) {
    if (!u) return false;
    if (u.team === team) return true;
    if (u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus' || u.kind === 'relic' || u.kind === 'gate') return true;
    const trueSight = u.K && u.K.trueSightUntil > E.W.time;
    // 守卫可见性：黄色/蓝色守卫需要目标方有视野，控制守卫永远可见
    if (u.kind === 'ward') {
      if (u.wardType === 'control' || trueSight) return true;
      const src0 = E.visionSources(team);
      for (const s of src0) if (U.dist2(s.x, s.y, u.x, u.y) <= s.r * s.r) return true;
      return false;
    }
    if (trueSight) return true;
    const src = E.visionSources(team);
    let visible = false;
    for (const s of src) {
      const r = u.status.stealth > 0 ? Math.min(s.r, 320) : s.r;
      // 草丛：观察者在草外 → 看不见草里的敌人
      if (E.inBush(u.x, u.y) && !E.inBush(s.x, s.y)) continue;
      if (U.dist2(s.x, s.y, u.x, u.y) <= r * r) { visible = true; break; }
    }
    return visible;
  };
  E.visionSources = function (team) {
    const out = [];
    for (const u of E.W.units) {
      if (!u.alive || u.team !== team || !u.visionRadius) continue;
      out.push({ x: u.x, y: u.y, r: u.visionRadius });
    }
    for (const a of E.W.ground) if (a.vision) out.push({ x: a.x, y: a.y, r: a.r });
    return out;
  };

  /* ==================================================================== */
  /* 4. 统计                                                              */
  /* ==================================================================== */
  E.addStat = function (u, key, amount) {
    if (!u) return;
    if (!u.stat) u.stat = { damage: 0, taken: 0, healed: 0, shielded: 0, vision: 0, wards: 0, ccTime: 0, kills: 0, deaths: 0, assists: 0 };
    u.stat[key] = (u.stat[key] || 0) + amount;
    if (u.team === 'blue' || u.team === 'red') {
      const t = E.W.stats && E.W.stats[u.team];
      if (t && t[key] != null) t[key] += amount;
    }
  };
  function ensureStat(u) {
    if (!u.stat) u.stat = { damage: 0, taken: 0, healed: 0, shielded: 0, vision: 0, wards: 0, ccTime: 0, kills: 0, deaths: 0, assists: 0 };
    return u.stat;
  }

  /* ==================================================================== */
  /* 5. 符文：属性 + 钩子                                                  */
  /* ==================================================================== */
  const origCollect = LEGACY.collectMods;
  E.collectMods = function (u) {
    const m = origCollect(u);
    const page = u.runes;
    if (page && DATA.runeSources) {
      for (const r of DATA.runeSources(page)) {
        if (!r || !r.stats) continue;
        for (const k in r.stats) {
          if (m[k] === undefined) continue;
          m[k] += r.stats[k];
        }
      }
    }
    return m;
  };
  function runeHooks(u, hook, a, b, c, d) {
    if (!u || !u.runes || !DATA.runeSources) return;
    for (const r of DATA.runeSources(u.runes)) {
      if (r && r.hooks && r.hooks[hook]) { try { r.hooks[hook](a, b, c, d); } catch (e) { E.W.test.errors.push('rune:' + hook + ':' + e.message); } }
    }
  }
  E.runeHooks = runeHooks;

  /* ==================================================================== */
  /* 6. 伤害 / 击杀包装：统计 + 符文钩子 + 镀层 + 野怪结算                  */
  /* ==================================================================== */
  E.damage = function (src, tgt, spec) {
    if (!src || !tgt || !tgt.alive) return LEGACY.damage.apply(this, arguments);
    // 防御塔镀层：前 14 分钟来自英雄的伤害降低 40%
    let s2 = spec;
    if (tgt.kind === 'tower' && tgt.plates > 0 && src.kind === 'champ' && E.W.time < (tgt.platingUntil || 0)) {
      s2 = Object.assign({}, spec);
      for (const k of ['phys', 'magic', 'trueDmg']) if (s2[k]) s2[k] *= 0.6;
    }
    const dealt = LEGACY.damage.call(this, src, tgt, s2);
    // 野怪/史诗被动反击：只有被打过的才追人（英雄不会因为路过野区被野怪打死）
    if (dealt > 0 && (tgt.kind === 'monster' || tgt.kind === 'epic') && src && src.kind !== 'monster' && src.kind !== 'epic' && tgt.team === 'neutral') {
      tgt.K.retaliate = src;
    }
    if (dealt > 0) {
      ensureStat(src); E.addStat(src, 'damage', dealt);
      ensureStat(tgt); E.addStat(tgt, 'taken', dealt);
      if (!spec.fromAugment) {
        if ((spec.tags || []).indexOf('basic') >= 0) runeHooks(src, 'onBasicAttackHit', src, tgt, dealt, !!spec.crit);
        if ((spec.tags || []).indexOf('ability') >= 0) runeHooks(src, 'onAbilityHit', src, tgt, dealt, spec.slot);
        runeHooks(src, 'onDamageDealt', src, tgt, dealt, spec);
      }
      // 镀层计数
      if (tgt.kind === 'tower' && tgt.plates > 0) {
        const lost = tgt.maxHp - tgt.hp;
        const perPlate = tgt.maxHp / (tgt.plates + tgt.platesLost || 5);
        while (tgt.plates > 0 && lost >= perPlate * (tgt.platesLost + 1)) {
          tgt.plates--; tgt.platesLost = (tgt.platesLost || 0) + 1;
          E.fx('explosion', { x: tgt.x, y: tgt.y - 20, r: 70, color: '#ffd166', dur: 0.5 });
          if (src.kind === 'champ') { E.giveGold(src, 160, '镀层'); E.popup(tgt.x, tgt.y - 70, '镀层 +160', 'gold'); }
        }
      }
    }
    return dealt;
  };
  E.heal = (function (origHeal) {
    return function (tgt, amount, src, silent) {
      const healed = origHeal.call(this, tgt, amount, src, silent);
      if (healed > 0) { ensureStat(tgt); E.addStat(tgt, 'healed', healed); if (tgt !== src) runeHooks(src, 'onHeal', src, tgt); }
      return healed;
    };
  })(E.heal);

  const origKill = LEGACY.kill;
  E.kill = function (u, killer) {
    if (!u || !u.alive) return;
    const kind = u.kind;
    // 统计
    if (killer) { ensureStat(killer); if (kind === 'champ') E.addStat(killer, 'kills', 1); runeHooks(killer, 'onKill', killer, u); }
    if (kind === 'monster') {
      const dealt = E.W.damage;
      origKill.call(this, u, killer);
      if (E.onMonsterKill) E.onMonsterKill(u, killer);
      return;
    }
    if (kind === 'epic') {
      origKill.call(this, u, killer);
      if (E.onEpicKill) E.onEpicKill(u, killer);
      return;
    }
    if (kind === 'ward') { E.removeUnit(u); return; }
    if (kind === 'champ') {
      // 红蓝 BUFF 转移
      const buffs = u.buffs.filter(b => (b.id === 'red_buff' || b.id === 'blue_buff'));
      if (killer && killer.kind === 'champ') {
        for (const b of buffs) E.applyBuff(killer, DATA.buff({ id: b.id, name: b.name, icon: b.icon, duration: Math.max(20, b.remain), mods: b.mods, desc: b.desc }));
        if (u.K.heraldEye) { killer.K.heraldEye = true; E.popup(killer.x, killer.y - 50, '获得先锋之眼', 'gold'); }
      }
    }
    origKill.call(this, u, killer);
    if (kind === 'champ') ensureStat(u).deaths++;
  };

  /* ==================================================================== */
  /* 7. 物品主动技能                                                      */
  /* ==================================================================== */
  E.useItem = function (u, index, x, y) {
    if (!u || !u.alive) return false;
    const id = (u.items || [])[index];
    if (!id) return false;
    const it = DATA.item(id);
    if (!it || !it.activeImpl) return false;
    if (!E.canCast(u)) return false;
    u.K.itemCd = u.K.itemCd || {};
    if ((u.K.itemCd[id] || 0) > E.W.time) return false;
    const ok = it.activeImpl.cast(u, { x: x, y: y });
    if (ok === false) return false;
    u.K.itemCd[id] = E.W.time + (it.activeImpl.cooldown || 60);
    E.event('cast', { unit: u, slot: 'item', item: id, x: u.x, y: u.y });
    if (u.isPlayer) AUDIO.play('cast');
    return true;
  };

  /* ==================================================================== */
  /* 8. 回城 / 传送 / 引导                                                */
  /* ==================================================================== */
  E.channel = function (u, seconds, onDone, tag) {
    if (!u || !u.alive) return false;
    u.K.channel = { t: 0, dur: seconds, onDone: onDone, tag: tag || 'channel' };
    u.status.channeling = seconds;
    E.event('channel', { unit: u, tag: tag, duration: seconds });
    return true;
  };
  E.recall = function (u) {
    if (!u) return { ok: false, msg: '无效单位' };
    if (!E.W.mode.recallOn) return { ok: false, msg: '海克斯大乱斗无法回城' };
    if (!u.alive) return { ok: false, msg: '死亡状态无法回城' };
    if (E.atFountain(u)) return { ok: false, msg: '已经在泉水里了' };
    const dur = (E.W.mode.recallChannel || 8);
    u.K.channel = {
      t: 0, dur: dur, tag: 'recall', heal: true,
      onDone(unit) {
        const f = unit.team === 'blue' ? E.W.map.blueSpawn : E.W.map.redSpawn;
        unit.x = f.x + U.rand(-40, 40); unit.y = f.y + U.rand(-50, 50);
        unit.status.homeguard = 3;
        E.applyBuff(unit, DATA.buff({ id: 'homeguard', name: '家园守卫', icon: '🏠', duration: 3, mods: { msPct: 0.4 } }));
        E.fx('ring', { x: unit.x, y: unit.y, r: 80, color: '#8fe3ff', dur: 0.6 });
      },
    };
    return { ok: true };
  };
  /* 传送：引导 4 秒传送到友方建筑/守卫 */
  E.teleportTo = function (u, x, y) {
    return E.channel(u, 4, function (unit) {
      const spot = E.nearestWalkable(x, y, unit.r);
      unit.x = spot.x; unit.y = spot.y;
      E.fx('ring', { x: unit.x, y: unit.y, r: 90, color: '#c9a7ff', dur: 0.7 });
      AUDIO.play('gate');
    }, 'teleport');
  };

  /* 引导推进（在 champTick 包装里调用） */
  function channelTick(u, dt) {
    const ch = u.K.channel;
    if (!ch) return;
    if (!u.alive) { u.K.channel = null; u.status.channeling = 0; return; }
    ch.t += dt;
    if (ch.t >= ch.dur) {
      u.K.channel = null; u.status.channeling = 0;
      if (ch.onDone) { try { ch.onDone(u); } catch (e) { E.W.test.errors.push('channel:' + e.message); } }
      E.event('channelDone', { unit: u, tag: ch.tag });
    }
  }

  /* ==================================================================== */
  /* 9. 召唤师技能扩展（惩戒 / 传送 / 标记的雪球键位映射）                  */
  /* ==================================================================== */
  DATA.SUMMONERS.smite = {
    key: 'smite', name: '惩戒', icon: '🔥', cd: 15, range: 700,
    desc() { return '对野怪或史诗野怪造成 600~1200 真实伤害（2 层充能，15 秒恢复一层）。'; },
    cast(c, aim) { return E.useSmite ? E.useSmite(c, aim) : false; },
  };
  DATA.SUMMONERS.teleport = {
    key: 'teleport', name: '传送', icon: '🌀', cd: 240, range: 4000,
    desc() { return '引导 4 秒后传送到目标位置的友方建筑或守卫旁（冷却 240 秒）。'; },
    cast(c, aim) {
      const targets = E.W.units.filter(o => o.alive && o.team === c.team && (o.kind === 'tower' || o.kind === 'inhib' || o.kind === 'nexus' || o.kind === 'ward'));
      let best = null, bd = Infinity;
      for (const t of targets) { const d = U.dist2(aim.x, aim.y, t.x, t.y); if (d < bd) { bd = d; best = t; } }
      if (!best || bd > 2500 * 2500) { if (c.isPlayer) E.popup(c.x, c.y - 60, '附近没有可传送目标', 'miss'); return false; }
      return E.teleportTo(c, best.x, best.y - 60);
    },
  };
  /* 官方召唤师技能列表（英雄选择界面用） */
  (function buildSummonerList() {
    const MAP = {
      SummonerFlash: 'flash', SummonerDot: 'ignite', SummonerSmite: 'smite', SummonerTeleport: 'teleport',
      SummonerHeal: 'heal', SummonerBarrier: 'barrier', SummonerExhaust: 'exhaust', SummonerHaste: 'ghost',
      SummonerBoost: 'cleanse', SummonerSnowball: 'mark',
    };
    const list = [];
    const gen = (DATA.GEN && DATA.GEN.summoners) || {};
    for (const ddid in gen) {
      const g = gen[ddid];
      const key = MAP[ddid];
      if (!key || !DATA.SUMMONERS[key]) continue;
      list.push({
        key: key, ddragonId: ddid, name: g.name || DATA.SUMMONERS[key].name,
        iconFile: g.iconFile, cd: DATA.SUMMONERS[key].cd, officialDesc: g.desc,
        modes: g.modes || [],
        desc: DATA.SUMMONERS[key].desc,
      });
    }
    if (!list.length) {
      for (const k in DATA.SUMMONERS) list.push({ key: k, name: DATA.SUMMONERS[k].name, cd: DATA.SUMMONERS[k].cd, desc: DATA.SUMMONERS[k].desc });
    }
    // 默认顺序：闪现、引燃、惩戒、传送、治疗、屏障、虚弱、疾跑、净化、标记
    const ORDER = ['flash', 'ignite', 'smite', 'teleport', 'heal', 'barrier', 'exhaust', 'ghost', 'cleanse', 'mark'];
    list.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
    DATA.SUMMONER_LIST = list;
  })();

  /* ==================================================================== */
  /* 10. 模式化初始化                                                     */
  /* ==================================================================== */
  /* 把官方模式数据（data.modes.js 的 schema）归一化成引擎用的配置 */
  function modeConfig(modeId) {
    const all = (DATA.MODES || {});
    const m = all[modeId] || all.aram || null;
    if (!m) {
      return {
        id: modeId || 'aram', name: '海克斯大乱斗', type: 'aram', mapId: 'aram', teamSize: 5,
        start: { level: 3, gold: 1400 }, gold: { passive: 6 }, xp: { shared: true, range: 2500 },
        wave: { first: 50, interval: 25, minInterval: 13, siegeEvery: 3, melee: 3, caster: 3 },
        recall: { enabled: false, channel: 8 }, augmentsOn: true, jungleOn: false, epicsOn: false,
        platingOn: false, surrenderAt: 480, urf: false,
      };
    }
    const type = m.type || 'aram';
    // 官方的地图 id（大乱斗是 'ha'）映射到本工程的地图表
    let mapId = m.mapId || 'aram';
    if (!DATA.MAPS || !DATA.MAPS[mapId]) mapId = (mapId === 'ha' || type === 'aram') ? 'aram' : (DATA.MAPS && DATA.MAPS.sr ? 'sr' : 'aram');
    const wv = m.wave || {};
    const isSr = type === 'sr' || mapId === 'sr';
    return {
      id: m.id || modeId, name: m.name || modeId, type: type, mapId: mapId,
      teamSize: m.teamSize || 5,
      start: { level: (m.start && m.start.level) || 1, gold: (m.start && m.start.gold) || 500 },
      gold: { passive: (m.gold && m.gold.passivePerSec) || (isSr ? 2.4 : 6) },
      xp: { shared: m.xp ? m.xp.shared !== false : true, range: (m.xp && m.xp.range) || 1500 },
      wave: {
        first: wv.first != null ? wv.first : (isSr ? 30 : 50),
        interval: wv.interval != null ? wv.interval : (isSr ? 30 : 25),
        minInterval: 13,
        siegeEvery: wv.siegeEvery || 3,
        melee: wv.meleePerWave || 3, caster: wv.casterPerWave || 3,
      },
      recall: { enabled: !!(m.recall && m.recall.enabled), channel: (m.recall && m.recall.channel) || 8 },
      augmentsOn: !!m.augmentsOn,
      jungleOn: isSr, epicsOn: isSr, platingOn: isSr,
      surrenderAt: (m.surrender && (m.surrender.from || m.surrender.unanimousFrom)) || 480,
      urf: modeId === 'urf',
      official: m,
    };
  }
  DATA.modeConfig = modeConfig;

  /* 供英雄选择/加载界面使用的阵容生成（不初始化世界） */
  E.buildSetup = function (opts) {
    opts = opts || {};
    const cfg = modeConfig(opts.mode || 'aram');
    const teams = defaultTeams(cfg, opts.playerChamp || 'talon', opts.playerRole || 'mid');
    const decorate = (list, team) => list.map((t, i) => {
      const isPlayer = team === 'blue' && i === 0;
      const role = t.role;
      const sums = isPlayer ? (opts.summoners || defaultSummoners(role, cfg)) : defaultSummoners(role, cfg);
      const runes = (DATA.rollRunePage && DATA.rollRunePage(t.champ, role)) || null;
      return {
        champ: t.champ, champKey: t.champ, role: role,
        name: isPlayer ? '你（' + ((DATA.CHAMPS[t.champ] || {}).name || '') + '）' : ((DATA.CHAMPS[t.champ] || {}).name || t.champ),
        summoners: sums, runes: runes, isPlayer: isPlayer, team: team,
      };
    });
    return { mode: cfg.id, modeName: cfg.name, type: cfg.type, blue: decorate(teams.blue, 'blue'), red: decorate(teams.red, 'red') };
  };

  const ROLE_ORDER = ['top', 'jungle', 'mid', 'adc', 'support'];
  function defaultTeams(mode, playerChamp, playerRole) {
    const pool = Object.keys(DATA.CHAMPS);
    // 大乱斗等模式玩家可能选的是"随机分路"，归一化到合法分路，避免阵容人数变成 6 人
    const prole = ROLE_ORDER.indexOf(playerRole) >= 0 ? playerRole : ROLE_ORDER[Math.floor(Math.random() * ROLE_ORDER.length)];
    const pickRole = (roles, used) => {
      const cands = pool.filter(k => !used.has(k) && (DATA.CHAMPS[k].roleHint || []).some(r => roles.indexOf(r) >= 0));
      const k = cands.length ? cands[Math.floor(Math.random() * cands.length)] : pool.filter(x => !used.has(x))[0];
      used.add(k);
      return k;
    };
    const used = new Set([playerChamp]);
    const blue = [{ champ: playerChamp, role: prole, name: '你（' + (DATA.CHAMPS[playerChamp] || {}).name + '）' }];
    for (const r of ROLE_ORDER) { if (r === prole) continue; blue.push({ champ: pickRole([r], used), role: r }); }
    const red = [];
    for (const r of ROLE_ORDER) red.push({ champ: pickRole([r], used), role: r });
    return { blue: blue, red: red };
  }

  E.init = function (opts) {
    opts = opts || {};
    const cfg = modeConfig(opts.mode || 'aram');
    const W = LEGACY.init.call(this, opts);            // 先建出基础世界（保留 v1 结构）
    const mapId = cfg.mapId;
    const map = (DATA.MAPS && (DATA.MAPS[mapId] || DATA.MAPS.aram)) || null;
    if (opts.mode === 'mayhem') cfg.augmentsOn = true;

    if (map && map.walkRects) {
      buildGrid(map);
      buildGraph(map);
      routeCache.clear();
      W.map = {
        id: map.id, w: map.w, h: map.h, cell: map.cell || 50, laneY: map.laneY || Math.round(map.h / 2),
        walls: map.walls || [], ambient: map.ambient || 'ice',
        grid: GRID.data, gridW: GRID.w, gridH: GRID.h,
        blueSpawn: map.spawns.blue, redSpawn: map.spawns.red,
        blueFountain: Object.assign({ r: 400 }, map.fountains.blue),
        redFountain: Object.assign({ r: 400 }, map.fountains.red),
        blueBaseEdge: map.spawns.blue.x, redBaseEdge: map.spawns.red.x,
        lanes: map.lanes || null, shopRadius: map.shopRadius || 500, data: map,
      };
      // 清掉 v1 建的默认单位，按模式重建
      W.units.length = 0; W.champs.length = 0; W.structures.length = 0; W.relics.length = 0; W.gates.length = 0;
    }
    W.mode = {
      id: cfg.id, name: cfg.name, type: cfg.type, mapId: mapId,
      augmentsOn: opts.augments != null ? !!opts.augments : cfg.augmentsOn,
      jungleOn: cfg.jungleOn, epicsOn: cfg.epicsOn,
      recallOn: cfg.recall.enabled, recallChannel: cfg.recall.channel,
      platingOn: cfg.platingOn, xpShared: cfg.xp.shared, xpRange: cfg.xp.range,
      urf: cfg.urf, wave: cfg.wave, goldPassive: cfg.gold.passive, official: cfg.official,
    };
    // 经济节奏按模式设置
    CFG.GOLD.passive = cfg.gold.passive;
    W.stats = { blue: { damage: 0, taken: 0, healed: 0, vision: 0, wards: 0, kills: 0 }, red: { damage: 0, taken: 0, healed: 0, vision: 0, wards: 0, kills: 0 } };
    W.chat = [];
    W.surrender = { open: false, t: 0, startAt: cfg.surrenderAt, votes: { blue: [], red: [] }, need: 4 };

    /* 建筑（数值取官方：外塔 9000HP / 内塔 5000HP / 镀层 / 前期保护） */
    const offT = (cfg.official && cfg.official.towers) || null;
    const tierDef = (tier) => {
      if (!offT) return null;
      if (tier === 0) return offT.outer;
      if (tier === 1) return offT.inner;
      if (tier === 2) return offT.inhibTurret || offT.highground;
      return offT.nexusTurret;
    };
    if (map && map.structures) {
      for (const s of map.structures) {
        const u = E.spawnStructure(s.kind, s.team, s.x, s.y, s.tier);
        u.lane = s.lane || null;
        if (s.kind === 'tower') {
          const def = tierDef(s.tier);
          if (def && def.hp) {
            u.stats.maxHp = def.hp; u.maxHp = def.hp; u.hp = def.hp;
            if (def.ad) { u.stats.ad = def.ad; u.stats.baseAd = def.ad; }
            if (def.armor) u.stats.armor = def.armor;
            if (def.mr) u.stats.mr = def.mr;
          }
          u.plates = (s.tier === 0 && W.mode.platingOn) ? ((offT && offT.plating && offT.plating.layers) || 5) : 0;
          u.platingUntil = ((offT && offT.protection && offT.protection.duration) || 300);
          u.platesLost = 0;
          u.tier = s.tier;
        }
        W.structures.push(u);
      }
    } else {
      W.structures.push(E.spawnStructure('tower', 'blue', 1550, 700, 0), E.spawnStructure('tower', 'blue', 1150, 700, 1), E.spawnStructure('tower', 'blue', 760, 700, 2), E.spawnStructure('inhib', 'blue', 520, 700), E.spawnStructure('nexus', 'blue', 250, 700));
      W.structures.push(E.spawnStructure('tower', 'red', 4050, 700, 0), E.spawnStructure('tower', 'red', 4450, 700, 1), E.spawnStructure('tower', 'red', 4840, 700, 2), E.spawnStructure('inhib', 'red', 5080, 700), E.spawnStructure('nexus', 'red', 5350, 700));
    }

    /* 治疗圣物（大乱斗）与传送门 */
    if (map && map.id === 'aram') {
      E.spawnRelic('blue', 2130, 300, 0); E.spawnRelic('blue', 2130, 1100, 0);
      E.spawnRelic('red', 3470, 300, 1); E.spawnRelic('red', 3470, 1100, 1);
      E.spawnGate(0, 'blue', 2320, 250, 3300, 1150);
      E.spawnGate(0, 'red', 3300, 1150, 2320, 250);
      E.spawnGate(1, 'blue', 2320, 1150, 3300, 250);
      E.spawnGate(1, 'red', 3300, 250, 2320, 1150);
    }

    /* 阵容 */
    const teams = opts.teams || defaultTeams(W.mode, opts.playerChamp || 'talon', opts.playerRole || (W.mode.type === 'sr' ? 'mid' : 'mid'));
    const startLevel = cfg.start.level;
    const startGold = cfg.start.gold;
    for (const team of ['blue', 'red']) {
      const list = teams[team] || [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const isPlayer = team === 'blue' && i === 0;
        const spawn = team === 'blue' ? W.map.blueSpawn : W.map.redSpawn;
        let sx = spawn.x + (team === 'blue' ? 1 : -1) * (i * 60) + U.rand(-20, 20);
        let sy = spawn.y + (i - 2) * 70 + U.rand(-20, 20);
        const spot = E.nearestWalkable(sx, sy, 26);
        const u = E.spawnChampion({
          champKey: t.champ, team: team, isPlayer: isPlayer, x: spot.x, y: spot.y,
          name: t.name || (DATA.CHAMPS[t.champ] || {}).name,
          summoners: (opts.summoners && isPlayer) ? opts.summoners : (t.summoners || defaultSummoners(t.role, W.mode)),
        });
        u.role = t.role || 'mid';
        u.lane = u.role === 'adc' || u.role === 'support' ? 'bot' : (u.role === 'top' ? 'top' : (u.role === 'mid' ? 'mid' : null));
        u.runes = t.runes || (DATA.rollRunePage ? DATA.rollRunePage(t.champ, u.role) : null);
        u.level = startLevel;
        u.gold = isPlayer ? (opts.gold != null ? opts.gold : startGold) : startGold;
        u.K.wardCharges = 2;
        ensureStat(u);
        E.recalcStats(u);
        u.hp = u.maxHp; u.mana = u.maxMana;
        W.champs.push(u);
        if (isPlayer) {
          W.player = u;
          if (!opts.summoners) {
            u.summoners.d = mkSummoner(t.role === 'jungle' ? 'smite' : 'flash');
            u.summoners.f = mkSummoner(t.role === 'jungle' ? 'flash' : (t.role === 'top' ? 'teleport' : 'ignite'));
          }
          E.recalcStats(u);
        }
      }
    }
    /* 野区与目标 */
    if (W.mode.jungleOn && E.initJungle) E.initJungle(W);
    W.wave.next = cfg.wave.first;
    /* 开局买出门装（对应 LoL 开局在泉水购物） */
    for (const c of W.champs) if (c.isBot && E.grantStarter) E.grantStarter(c);
    if (W.player && opts.starter !== false && E.grantStarter) E.grantStarter(W.player);
    E.centerOn(W.player);
    E.log(W.mode.name + ' 开始！' + (W.mode.type === 'sr' ? '摧毁敌方水晶枢纽即可获胜' : '摧毁敌方水晶枢纽即可获胜'), 'system');
    E.announce(W.mode.name, W.mode.type === 'sr' ? '三条兵线 · 野区与史诗野怪已就绪' : '强化符文 · 治疗圣物 · 传送门');
    if (W.mode.augmentsOn) for (const c of W.champs) E.checkAugmentOffer(c);
    return W;
  };
  function mkSummoner(key) {
    const d = DATA.SUMMONERS[key] || DATA.SUMMONERS.flash;
    return { key: key, name: d.name, icon: d.icon, cd: 0, cdMax: d.cd };
  }
  function defaultSummoners(role, mode) {
    if (mode.type === 'aram') return ['flash', 'mark'];
    if (role === 'jungle') return ['flash', 'smite'];
    if (role === 'top') return ['flash', 'teleport'];
    if (role === 'support') return ['flash', 'ignite'];
    if (role === 'adc') return ['flash', 'heal'];
    return ['flash', 'ignite'];
  }
  DATA.defaultSummoners = defaultSummoners;
  DATA.ROLE_ORDER = ROLE_ORDER;

  /* 出门装：按官方商店物品与英雄类型自动购买（对应 LoL 开局买装备） */
  E.grantStarter = function (u) {
    if (!u || u.kind !== 'champ') return;
    const isJungle = u.role === 'jungle';
    const ch = DATA.CHAMPS[u.champKey] || {};
    const tags = (ch.tags || []).join(',');
    const isAP = /Mage|Support/.test(tags) && !/Marksman/.test(tags);
    const isTank = /Tank/.test(tags);
    const byName = (re) => (DATA.ITEMS || []).filter(i => i.maps && i.maps.sr !== false && re.test(i.name) && i.cost <= u.gold)
      .sort((a, b) => b.cost - a.cost)[0];
    let main = null;
    if (isJungle) main = byName(/踏苔蜥|灰烬小刀|冰雹刀刃/) || byName(/多兰之刃/);
    else if (isAP) main = byName(/多兰之戒/) || byName(/增幅典籍/);
    else if (isTank) main = byName(/多兰之盾/) || byName(/红水晶/);
    else main = byName(/多兰之刃/) || byName(/长剑/);
    if (main) E.buyItem(u, main.id);
    const potion = byName(/生命药水|复用型药水/);
    if (potion) { E.buyItem(u, potion.id); if (u.gold >= potion.cost) E.buyItem(u, potion.id); }
    // 打野刀附带的惩戒已由召唤师技能提供
    u.K.wardCharges = 2;
  };

  /* ==================================================================== */
  /* 11. 三路兵线                                                        */
  /* ==================================================================== */
  E.updateWaves = function (dt) {
    const W = E.W;
    if (W.time < W.wave.next) return;
    const wv = (W.mode && W.mode.wave) || CFG.WAVE;
    const minutes = W.time / 60;
    const interval = Math.max(wv.minInterval || CFG.WAVE.minInterval, (wv.interval || CFG.WAVE.interval) - minutes * 1.5);
    W.wave.next = W.time + interval;
    W.wave.index++;
    const map = W.map.data;
    const lanes = (map && map.lanes) ? Object.keys(map.lanes) : ['mid'];
    for (const team of ['blue', 'red']) {
      for (const lane of lanes) {
        const laneDef = map && map.lanes ? map.lanes[lane] : null;
        const nodeIds = laneDef ? (laneDef[team] || laneDef.red || []) : [];
        const path = nodeIds.map(id => {
          const n = (map.nodes || []).find(x => x.id === id);
          return n ? { x: n.x, y: n.y } : null;
        }).filter(Boolean);
        const start = path.length ? path[0] : (team === 'blue' ? W.map.blueSpawn : W.map.redSpawn);
        const enemyTeam = team === 'blue' ? 'red' : 'blue';
        const inhibDown = W.structures.some(s => s.kind === 'inhib' && s.team === enemyTeam && !s.alive);
        const counts = { melee: wv.melee || 3, caster: wv.caster || 3 };
        if (W.wave.index % (wv.siegeEvery || 3) === 0) counts.siege = 1;
        if (inhibDown) counts.super = 2;
        let i = 0;
        for (const type in counts) {
          for (let k = 0; k < counts[type]; k++) {
            const spot = E.nearestWalkable(start.x + U.rand(-70, 70), start.y + U.rand(-70, 70), 20);
            const m = E.spawnMinion(type, team, spot.x, spot.y, W.wave.index, minutes);
            m.lane = lane;
            m.K.path = path.length ? path.slice() : null;
            // 官方小兵金币/经验（峡谷与极地不同）
            const off = W.mode.official;
            if (off) {
              const gk = { melee: 'melee', caster: 'caster', siege: 'siege', super: 'super' }[type];
              const g = off.gold && off.gold.minionBase && off.gold.minionBase[gk];
              const x = off.xp && off.xp.minionBase && off.xp.minionBase[gk];
              if (g) m.gold = g;
              if (x) m.xp = x;
            }
            // 男爵恩赐：强化小兵
            const tb = W.teamBuffs && W.teamBuffs[team];
            if (tb && tb.empowerMinionsUntil > W.time) {
              m.stats.maxHp *= 1.3; m.maxHp = m.stats.maxHp; m.hp = m.maxHp;
              m.stats.ad *= 1.4; m.stats.armor += 30; m.stats.mr += 30;
              m.empowered = true;
            }
            i++;
          }
        }
      }
    }
    E.event('wave', { index: W.wave.index });
  };

  /* ==================================================================== */
  /* 12. 更新包装：野区/守卫/植物/引导/投降/镀层到期                       */
  /* ==================================================================== */
  E.update = function (dt) {
    const W = E.W;
    if (!W) return;
    LEGACY.update.call(this, dt);
    if (W.state === 'ended') return;
    if (E.updateJungle) E.updateJungle(dt);
    // 引导（回城/传送）
    for (const u of W.champs) if (u.alive && u.K.channel) channelTick(u, dt);
    // 镀层到期
    if (W.time > 14 * 60) for (const s of W.structures) if (s.plates > 0) s.plates = 0;
    // 投降窗口
    const sur = W.surrender;
    if (!sur.open && W.time > sur.startAt) sur.open = true;
    if (sur.open && !sur.resolved && W.time > (sur.voteEnd || 0) && sur.voting) {
      if (sur.votes.blue.length >= sur.need || sur.votes.red.length >= sur.need) E.resolveSurrender(sur.votes.blue.length >= sur.need ? 'blue' : 'red');
      else { sur.voting = false; E.log('投降投票未通过', 'system'); }
    }
  };

  /* ==================================================================== */
  /* 13. 聊天 / 信号 / 投降                                               */
  /* ==================================================================== */
  E.chat = function (u, text, kind) {
    if (!u || !text) return;
    const all = /^\/all\s+/i.test(text);
    const msg = { team: all ? 'all' : u.team, name: u.name, text: text.replace(/^\/all\s+/i, ''), t: E.W.time, kind: kind || 'chat' };
    E.W.chat.push(msg);
    if (E.W.chat.length > 60) E.W.chat.shift();
    E.event('chat', msg);
  };
  E.ping = function (x, y, type, u) {
    const team = u ? u.team : (E.W.player ? E.W.player.team : 'blue');
    E.W.pings.push({ x: x, y: y, type: type || 'alert', t: E.W.time, team: team, age: 0, from: u ? u.name : '系统' });
    if (E.W.pings.length > 16) E.W.pings.shift();
    if (u) E.chat(u, '【' + ({ alert: '注意', danger: '危险', assist: '请求协助', onmyway: '正在赶来', missing: '敌人失踪', push: '推进', vision: '需要视野' }[type] || '信号') + '】', 'ping');
    AUDIO.play('ping');
  };
  E.autoPing = function (u, type, x, y) { E.ping(x, y, type, u); };
  E.startSurrenderVote = function (team) {
    const W = E.W;
    if (!W.surrender.open) return false;
    W.surrender.voting = true;
    W.surrender.voteEnd = W.time + 30;
    W.surrender.votes[team] = [W.player ? W.player.id : 0];
    E.log('发起投降投票（需要 4/5 同意）', 'system');
    return true;
  };
  E.voteSurrender = function (u, yes) {
    const W = E.W;
    if (!W.surrender.voting || !u) return false;
    const arr = W.surrender.votes[u.team];
    if (yes) { if (arr.indexOf(u.id) < 0) arr.push(u.id); } else { arr.splice(0, arr.length); W.surrender.voting = false; }
    if (arr.length >= W.surrender.need) E.resolveSurrender(u.team);
    return true;
  };
  E.resolveSurrender = function (team) {
    const W = E.W;
    if (W.state === 'ended') return;
    W.surrender.voting = false;
    W.state = 'ended';
    W.winner = team === 'blue' ? 'red' : 'blue';
    E.announce(team === (W.player ? W.player.team : 'blue') ? '投降' : '敌方投降', (team === 'blue' ? '蓝色方' : '红色方') + '投降了');
    E.event('end', { winner: W.winner, surrender: team });
  };

  /* ==================================================================== */
  /* 14. 复活时重挂团队增益 + 饰品充能                                     */
  /* ==================================================================== */
  E.respawnChamp = function (u) {
    LEGACY.respawnChamp.call(this, u);
    if (E.reapplyTeamBuffs) E.reapplyTeamBuffs(u);
    u.K.wardCharges = u.K.wardCharges == null ? 2 : u.K.wardCharges;
    u.K.smiteCharges = u.K.smiteCharges == null ? 2 : Math.min(2, u.K.smiteCharges + 1);
  };

  /* ==================================================================== */
  /* 15. 经济/经验按模式                                                   */
  /* ==================================================================== */
  (function patchPacing() {
    const origGiveXP = E.giveXP;
    E.giveXP = function (u, amount) {
      const mode = E.W && E.W.mode;
      if (mode && mode.type === 'sr') {
        // 峡谷：经验只在范围内共享
        if (u.kind === 'champ' && u.team === (E.W.player ? E.W.player.team : u.team)) { /* 仍走原逻辑 */ }
      }
      return origGiveXP.call(this, u, amount);
    };
  })();

  console.log('[引擎扩展] 已加载：格子地形/寻路/草丛视野/符文/物品主动/野区/史诗/三路兵线/镀层/统计');
})();
