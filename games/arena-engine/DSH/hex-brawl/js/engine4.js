/* engine4.js — 分路与打野 AI + 路径跟随 + AI 出装/守卫/召唤师技能
 * 依赖 engine.js / engine.ai.js / engine2.js / engine3.js
 *
 * 做法：包装已有 AI（战斗、技能释放、撤退、购买都沿用 v1 逻辑），
 *      在没有战斗目标时接管"该去哪"（分路推进 / 清野 / 抢龙 / 回城 / 插眼）。
 */
'use strict';

(function () {
  const DATA = (typeof window !== 'undefined' && window.DATA) || (globalThis.DATA = globalThis.DATA || {});
  if (typeof E === 'undefined') return;

  const baseAiChamp = E.aiChamp;
  const baseAiMinion = E.aiMinion;
  const baseMovement = E.updateMovement;
  const baseRecall = E.recall;

  /* ---------------- 工具 ---------------- */
  function laneOf(u) { return u.lane || 'mid'; }
  function structsOf(team, lane) {
    return E.W.structures.filter(s => s.alive && s.team === team && (!lane || s.lane === lane));
  }
  function enemyStructs(team, lane) { return structsOf(team === 'blue' ? 'red' : 'blue', lane); }
  function frontTarget(u) {
    // 该路线上最靠前的敌方建筑（推进目标）
    const list = enemyStructs(u.team, u.lane);
    if (!list.length) return null;
    list.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
    return list[0];
  }
  function lanePath(u, team) {
    const map = E.W.map.data;
    if (!map || !map.lanes) return null;
    const def = map.lanes[u.lane || 'mid'];
    if (!def) return null;
    const ids = def[team] || def.blue || [];
    const pts = ids.map(id => { const n = (map.nodes || []).find(x => x.id === id); return n ? { x: n.x, y: n.y } : null; }).filter(Boolean);
    return pts.length ? pts : null;
  }
  function closestCamp(u, opts) {
    const W = E.W;
    if (!W.objectives || !W.objectives.camps) return null;
    const list = W.objectives.camps.filter(c => c.alive && (opts && opts.anySide || c.side === u.team || c.side === 'neutral'));
    if (!list.length) return null;
    list.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
    return list[0];
  }
  function epicTarget(u) {
    const info = E.objectiveInfo ? E.objectiveInfo() : null;
    if (!info) return null;
    const cands = [info.dragon, info.baron, info.herald].filter(o => o && o.alive);
    if (!cands.length) return null;
    cands.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
    return cands[0];
  }
  function underAttackStruct(u) {
    const W = E.W;
    const list = W.structures.filter(s => s.alive && s.team === u.team && (W.time - (s.K.lastHurt || -99)) < 6);
    if (!list.length) return null;
    list.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
    return list[0];
  }
  /* 沿兵线移动：用节点图寻路（能正确走出基地和野区通道），目标点吸附到最近的兵线路点 */
  function laneMove(u, x, y) {
    const W = E.W;
    const map = W.map && W.map.data;
    if (!map || !map.lanes || !u.lane) return E.orderRouteMove(u, x, y);
    const def = map.lanes[u.lane];
    if (!def) return E.orderRouteMove(u, x, y);
    const ids = def[u.team] || def.blue || [];
    const nodes = ids.map(id => { const n = (map.nodes || []).find(k => k.id === id); return n ? { x: n.x, y: n.y } : null; }).filter(Boolean);
    if (!nodes.length) return E.orderRouteMove(u, x, y);
    // 目标点吸附到最近的兵线路点
    let near = nodes[0], nd = Infinity;
    for (const n of nodes) { const d = U.dist2(x, y, n.x, n.y); if (d < nd) { nd = d; near = n; } }
    // 离该路点还很远（例如还在基地里）→ 用图寻路走过去；否则直接去精确位置
    const distToLane = U.dist(u.x, u.y, near.x, near.y);
    if (distToLane > 420) return E.orderRouteMove(u, near.x, near.y);
    return E.orderRouteMove(u, x, y);
  }
  E.laneMove = laneMove;

  /* ---------------- 路线移动 ---------------- */
  E.updateMovement = function (u, dt) {
    if (u.K.route && u.K.order && u.K.order.type === 'route') {
      if (!E.canMove(u)) return;
      const done = E.routeStep(u, dt);
      if (done) u.K.order = null;
      return;
    }
    return baseMovement.call(this, u, dt);
  };

  /* ---------------- 小兵沿兵线推进 ---------------- */
  E.aiMinion = function (u, dt) {
    baseAiMinion.call(this, u, dt);
    const W = E.W;
    if (!W.mode || W.mode.type !== 'sr') return;
    if (!u.K.path || !u.K.path.length) return;
    if (u.K.aiTarget && u.K.aiTarget.alive) return;         // 有目标时交给基础 AI
    // 沿路径推进
    let node = u.K.path[0];
    while (node && U.dist(u.x, u.y, node.x, node.y) < 70 && u.K.path.length > 1) { u.K.path.shift(); node = u.K.path[0]; }
    if (!node) return;
    const ang = U.angle(u.x, u.y, node.x, node.y);
    const sp = u.stats.ms * (1 - (u.cc.slowT > 0 ? u.cc.slowPct : 0));
    const nx = u.x + Math.cos(ang) * sp * dt, ny = u.y + Math.sin(ang) * sp * dt;
    if (E.walkable(nx, ny, u.r)) { u.x = nx; u.y = ny; }
    else { u.K.path = E.route(u.x, u.y, node.x, node.y); }
    u.facing = ang;
    u.K.order = null;
    u.anim.moving = true; u.anim.walkPhase += dt * 9;
  };

  /* ---------------- 英雄分路 / 打野 AI ---------------- */
  E.aiChamp = function (u, dt) {
    baseAiChamp.call(this, u, dt);           // 战斗 / 技能 / 撤退 / 购买 / 强化
    const W = E.W;
    if (!u.alive || !W.mode) return;
    if (u.K.channel) return;                 // 正在回城/传送
    if (u.K.aiState === 'retreat') return;   // 基础 AI 正在撤退
    if (u.K.aiTarget && u.K.aiTarget.alive && U.dist(u.x, u.y, u.K.aiTarget.x, u.K.aiTarget.y) < 900) return; // 正在交战

    const mode = W.mode;
    if (mode.type !== 'sr') {
      // 大乱斗：仍然用路线移动推进，避免被墙卡住
      const goal = frontTarget(u);
      if (goal && U.dist(u.x, u.y, goal.x, goal.y) > 500) E.orderRouteMove(u, goal.x - (u.team === 'blue' ? 1 : -1) * 200, goal.y);
      return;
    }

    // 1) 交战优先：附近敌方英雄，但要有交战的资本（血量/队友/小兵）
    const hpPctNow = u.hp / u.maxHp;
    const foe = W.champs
      .filter(c => c.alive && c.team !== u.team && U.dist(c.x, c.y, u.x, u.y) < 1300)
      .sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y))[0];
    if (foe && !E.atFountain(u)) {
      const foeHp = foe.hp / foe.maxHp;
      const alliesNear = W.champs.filter(c => c.alive && c.team === u.team && c !== u && U.dist(c.x, c.y, u.x, u.y) < 900).length;
      const minionsNear = W.units.filter(m => m.alive && m.kind === 'minion' && m.team === u.team && U.dist(m.x, m.y, u.x, u.y) < 700).length;
      const canFight = (hpPctNow > 0.5 || foeHp < 0.35) && (alliesNear >= 1 || minionsNear >= 2 || foeHp < 0.3);
      const danger = E.towerDanger ? E.towerDanger(u, foe.x, foe.y) : null;
      const covered = !danger || W.units.some(m => m.alive && m.kind === 'minion' && m.team === u.team && U.dist(m.x, m.y, danger.x, danger.y) < danger.stats.range);
      if (canFight && covered) { E.orderAttackMove(u, foe.x, foe.y); return; }
    }

    // 2) 野怪 / 史诗：直接开打（基础 AI 不认识野怪）
    const mon = W.units
      .filter(o => o.alive && (o.kind === 'monster' || o.kind === 'epic') && U.dist(o.x, o.y, u.x, u.y) < 760)
      .sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y))[0];
    if (mon) {
      const home = U.dist(u.x, u.y, mon.homeX != null ? mon.homeX : mon.x, mon.homeY != null ? mon.homeY : mon.y);
      if (home < (mon.leash || 900) - 100) { E.orderAttack(u, mon); return; }
    }

    // 3) 守卫：冷却好了就在附近草丛插眼
    const ws = E.wardState ? E.wardState(u) : null;
    if (ws && ws.charges > 0 && Math.random() < dt * 0.08) {
      const map = W.map.data;
      const bushes = (map && map.bushRects) || [];
      let best = null, bd = Infinity;
      for (const b of bushes) {
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        const d = U.dist2(u.x, u.y, cx, cy);
        if (d < bd && d < 1200 * 1200) { bd = d; best = { x: cx, y: cy }; }
      }
      if (best) E.placeWard(u, 'yellow', best.x, best.y);
    }

    // 4) 惩戒
    if (u.summoners && ((u.summoners.d && u.summoners.d.key === 'smite') || (u.summoners.f && u.summoners.f.key === 'smite'))) {
      const key = (u.summoners.d && u.summoners.d.key === 'smite') ? 'd' : 'f';
      const sm = u.summoners[key];
      const near = W.units.filter(o => o.alive && (o.kind === 'monster' || o.kind === 'epic') && U.dist(o.x, o.y, u.x, u.y) < 600)
        .sort((a, b) => a.hp - b.hp)[0];
      if (near && (E.smiteReady(u).charges > 0) && sm.cd <= 0 && near.hp / near.maxHp < 0.65) E.castSummoner(u, key, near.x, near.y);
    }

    // 5) 打野：清野 → 抢史诗 → 支援
    if (u.role === 'jungle') {
      const ep = epicTarget(u);
      if (ep && W.time > 290) { E.orderRouteMove(u, ep.x, ep.y); return; }
      const camp = closestCamp(u, { anySide: false });
      if (camp) { E.orderRouteMove(u, camp.x, camp.y); return; }
      const ally = W.champs.filter(c => c.alive && c.team === u.team && c !== u).sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0];
      if (ally && ally.hp / ally.maxHp < 0.6) { E.orderRouteMove(u, ally.x, ally.y); return; }
    }

    // 6) 回城购物
    const itemWanted = E.botNextItem ? E.botNextItem(u) : null;
    const wantRecall = mode.recallOn && !E.atFountain(u) &&
      ((itemWanted && u.gold >= itemWanted.cost) || u.hp / u.maxHp < 0.4) &&
      W.time - (u.K.lastHurt || -99) > 4;
    if (wantRecall) {
      if (!u.K.channel) baseRecall.call(E, u);
      return;
    }

    // 7) 史诗刷新后集合
    const ep2 = epicTarget(u);
    if (ep2 && W.time > 290 && (u.role === 'jungle' || u.role === 'support' || u.role === 'mid')) {
      const alliesAhead = W.champs.filter(c => c.alive && c.team === u.team && U.dist(c.x, c.y, ep2.x, ep2.y) < 900).length;
      const enemyThere = W.champs.filter(c => c.alive && c.team !== u.team && U.dist(c.x, c.y, ep2.x, ep2.y) < 900).length;
      if (alliesAhead >= 2 || enemyThere >= 2) { E.orderRouteMove(u, ep2.x + U.rand(-140, 140), ep2.y + U.rand(-140, 140)); return; }
    }

    // 8) 防守：己方建筑被攻击时回防（上路可用传送）
    const under = underAttackStruct(u);
    if (under && U.dist(u.x, u.y, under.x, under.y) > 1500) {
      if (u.role === 'top' && E.atFountain(u)) {
        const sm = (u.summoners.d && u.summoners.d.key === 'teleport') ? 'd' : ((u.summoners.f && u.summoners.f.key === 'teleport') ? 'f' : null);
        if (sm && u.summoners[sm].cd <= 0) { E.castSummoner(u, sm, under.x, under.y); return; }
      }
      E.orderRouteMove(u, under.x, under.y);
      return;
    }

    /* 9) 对线：跟着己方兵线前沿走，没有兵线就退回己方塔下等 */
    const lane = u.lane || 'mid';
    const enemyNexus = W.structures.find(s => s.team !== u.team && s.kind === 'nexus');
    const progress = (m) => enemyNexus ? U.dist(m.x, m.y, enemyNexus.x, enemyNexus.y) : 0;
    const myMinions = W.units.filter(m => m.alive && m.kind === 'minion' && m.team === u.team && (m.lane === lane || !m.lane));
    const enemyMinions = W.units.filter(m => m.alive && m.kind === 'minion' && m.team !== u.team && (m.lane === lane || !m.lane));
    if (myMinions.length) {
      let lead = null;
      for (const m of myMinions) if (!lead || progress(m) < progress(lead)) lead = m;
      let goal = { x: lead.x, y: lead.y };
      // 敌方塔威胁：小兵顶塔时也只在塔外待着（不越塔）
      const danger = E.towerDanger ? E.towerDanger(u, goal.x, goal.y) : null;
      if (danger) {
        const ang = U.angle(danger.x, danger.y, u.x, u.y);
        const safe = { x: danger.x + Math.cos(ang) * (danger.stats.range + 240), y: danger.y + Math.sin(ang) * (danger.stats.range + 240) };
        const safeSpot = E.nearestWalkable(safe.x, safe.y, u.r);
        goal = safeSpot;
      }
      if (U.dist(u.x, u.y, goal.x, goal.y) > 240) { laneMove(u, goal.x, goal.y); return; }
      return;   // 已在兵线附近：站着补刀，交给基础 AI 处理攻击
    }
    // 完全没有小兵：退回己方该路最靠前的存活防御塔
    const own = W.structures.filter(s => s.alive && s.team === u.team && s.kind === 'tower' && (!s.lane || s.lane === lane))
      .sort((a, b) => progress(a) - progress(b))[0];
    if (own) {
      const ang = U.angle(W.map.redSpawn.x, W.map.redSpawn.y, own.x, own.y);
      const spot = E.nearestWalkable(own.x + Math.cos(ang) * 360, own.y + Math.sin(ang) * 360, u.r);
      laneMove(u, spot.x, spot.y);
      return;
    }
    const goal2 = frontTarget(u);
    if (goal2) laneMove(u, goal2.x - (u.team === 'blue' ? 1 : -1) * 320, goal2.y);
  };

  /* ---------------- AI 出装（按官方装备池 + 英雄属性） ---------------- */
  E.botNextItem = function (u) {
    const isAP = (u.stats.ap || 0) > (u.stats.bonusAd || 0) + 10 ||
      (DATA.CHAMPS[u.champKey] && (DATA.CHAMPS[u.champKey].tags || []).some(t => /Mage|Support/.test(t)));
    const owned = u.items || [];
    const gold = u.gold || 0;
    const cands = (DATA.ITEMS || []).filter(it =>
      it.maps && it.maps.sr !== false && !it.consumable && it.cost > 0 && owned.indexOf(it.id) < 0 &&
      it.cost <= Math.max(gold, 3000) && !(it.from && it.from.length && it.cost < 1100 && owned.length < 1)
    );
    if (!cands.length) return null;
    // 需要补一双鞋
    const hasBoots = owned.some(id => { const it = DATA.item(id); return it && /鞋子|之靴/.test(it.name); });
    const scored = cands.map(it => {
      const s = it.stats || {};
      let sc = 0;
      sc += (isAP ? (s.ap || 0) * 1.6 : (s.ad || 0) * 1.1);
      sc += (s.hp || 0) * 0.05 + (s.armor || 0) * 0.5 + (s.mr || 0) * 0.5;
      sc += (s.asPct || 0) * 40 + (s.crit || 0) * 60 + (s.haste || 0) * 0.8 + (s.armorPen || 0) * 0.8 + (s.magicPen || 0) * 0.8;
      if (!hasBoots && /鞋子|之靴/.test(it.name)) sc += 260;
      if (it.passive) sc += 30;
      if (it.depth === 3) sc += 26;
      sc -= Math.max(0, it.cost - gold) * 0.02;
      return { it: it, sc: sc };
    }).sort((a, b) => b.sc - a.sc);
    return scored[0] ? scored[0].it : null;
  };
  // 用通用出装替换 v1 的固定出装表
  E.botShop = function (u) {
    if (!u || u.kind !== 'champ' || !u.isBot) return;
    if (u.items.length >= 6) return;
    if (!(E.atFountain(u) || !u.alive)) return;
    let guard = 0;
    while (guard++ < 3) {
      const it = E.botNextItem(u);
      if (!it || u.gold < it.cost) break;
      const r = E.buyItem(u, it.id);
      if (!r.ok) break;
    }
  };

  console.log('[AI 扩展] 分路推进 / 打野清野 / 抢史诗 / 回城购物 / 插眼 / 通用出装 已启用');
})();
