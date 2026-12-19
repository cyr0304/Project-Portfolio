/* engine.ai.js — 单位 AI：英雄 / 小兵 / 防御塔 / 宠物
 * 依赖 engine.js(E) 与 data.champs.js(DATA)
 */
'use strict';

/* 目标价值评估 */
function scoreTarget(u, t) {
  let s = 0;
  const hpPct = t.hp / t.maxHp;
  s += (1 - hpPct) * 60;
  if (t.kind === 'champ') s += 60;
  if (t.kind === 'minion') s += 26 - (t.type === 'siege' ? 0 : (t.type === 'super' ? 10 : 0));
  s -= U.dist(u.x, u.y, t.x, t.y) / 60;
  if (t === u.K.attackTarget) s += 12;
  if (t.K && t.K.talonReady > E.W.time) s -= 20;
  return s;
}
function nearestStructureEnemy(u) {
  const W = E.W;
  const list = W.structures.filter(s => s.alive && s.team !== u.team && s.kind !== 'nexus');
  if (!list.length) return W.structures.find(s => s.alive && s.team !== u.team) || null;
  list.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
  return list[0];
}
function ownFountain(u) { return u.team === 'blue' ? E.W.map.blueSpawn : E.W.map.redSpawn; }
function enemyFountain(u) { return u.team === 'blue' ? E.W.map.redSpawn : E.W.map.blueSpawn; }

/* 附近是否有敌方塔威胁 */
function towerDanger(u, x, y) {
  const W = E.W;
  for (const s of W.structures) {
    if (!s.alive || s.kind !== 'tower' || s.team === u.team) continue;
    if (U.dist(x, y, s.x, s.y) > s.stats.range + 40) continue;
    // 有己方小兵顶塔就不算危险
    const allyMinion = W.units.some(m => m.alive && m.kind === 'minion' && m.team === u.team && !m.pet && U.dist(m.x, m.y, s.x, s.y) < s.stats.range);
    if (!allyMinion) return s;
  }
  return null;
}

function botBuy(u) {
  const ch = DATA.champ(u.champKey); if (!ch || !ch.bot) return;
  const list = ch.bot.items || [];
  const atShop = E.atFountain(u) || !u.alive;
  if (!atShop) return;
  for (const id of list) {
    const it = DATA.item(id); if (!it) continue;
    if (u.items.indexOf(id) >= 0) continue;
    if (u.gold >= it.cost) { const r = E.buyItem(u, id); if (r.ok) return; }
    break; // 按顺序出装，买不起就攒钱
  }
}

/* ============================ 英雄 AI ============================ */
function aiChamp(u, dt) {
  const W = E.W;
  const K = u.K;
  const ch = DATA.champ(u.champKey); if (!ch) return;
  K.aiThink = (K.aiThink || 0) - dt;
  // 强化选择
  if (u.augmentOffer) {
    const pick = u.augmentOffer.choices[0];
    if (pick) E.pickAugment(u, pick);
    return;
  }
  // 购买（泉水内随时购买，阵亡时也可以）
  K.aiBuy = (K.aiBuy || 0) - dt;
  if (K.aiBuy <= 0 || E.atFountain(u)) { K.aiBuy = 2; botBuy(u); }
  // 技能加点
  if (u.skillPoints > 0) E.autoLevel(u);

  const hpPct = u.hp / u.maxHp;
  const fountain = ownFountain(u);
  const nearFountain = U.dist(u.x, u.y, fountain.x, fountain.y) < 700;
  // 附近人数对比：劣势时后撤，避免无脑送死
  const alliesNear = W.champs.filter(c => c.alive && c.team === u.team && c !== u && U.dist(u.x, u.y, c.x, c.y) < 900).length;
  const enemiesNear = W.champs.filter(c => c.alive && c.team !== u.team && U.dist(u.x, u.y, c.x, c.y) < 900).length;
  const outnumbered = enemiesNear > alliesNear + 1;
  const retreating = K.aiState === 'retreat';
  if (!retreating && (hpPct < 0.35 || (E.W.time - (K.lastHurt || -99) < 1.2 && hpPct < 0.5) || (outnumbered && hpPct < 0.6))) K.aiState = 'retreat';
  else if (retreating && (hpPct > 0.78 || nearFountain) && !outnumbered) K.aiState = 'fight';
  if (K.aiThink > 0) return;
  K.aiThink = CFG.BOT_DIFFICULTY.reaction;

  // 撤退
  if (K.aiState === 'retreat') {
    const f = fountain;
    E.orderMove(u, f.x + U.rand(-60, 60), f.y + U.rand(-60, 60));
    // 保命技能
    if (u.summoners.d.key === 'flash' || u.summoners.f.key === 'flash') {
      const key = u.summoners.d.key === 'flash' ? 'd' : 'f';
      if (hpPct < 0.18 && U.dist(u.x, u.y, enemyFountain(u).x, enemyFountain(u).y) < 3000) {
        const ang = U.angle(enemyFountain(u).x, enemyFountain(u).y, u.x, u.y);
        E.castSummoner(u, key, u.x + Math.cos(ang) * 300, u.y + Math.sin(ang) * 300);
      }
    }
    for (const slot of ['w', 'q']) {
      const st = u.abilities[slot];
      if (st && st.level > 0 && st.cd <= 0 && st.mana <= u.mana && ch.abilities[slot].ai && ch.abilities[slot].ai.when === 'selfLowHp') E.castAbility(u, slot, u.x, u.y);
    }
    return;
  }

  // 选目标
  const enemies = W.units.filter(o => o.alive && o.team !== u.team && (o.kind === 'champ' || o.kind === 'minion'));
  let target = null, best = -1e9;
  for (const t of enemies) {
    const d = U.dist(u.x, u.y, t.x, t.y);
    if (d > 1500 + u.stats.range) continue;
    if (!E.canSee(u.team, t)) continue;
    if (t.kind === 'tower') continue;
    let sc = scoreTarget(u, t);
    if (d < u.stats.range + 60) sc += 25;
    if (sc > best) { best = sc; target = t; }
  }
  K.aiTarget = target;

  // 塔威胁
  if (target && target.kind === 'champ') {
    const danger = towerDanger(u, u.x, u.y);
    if (danger && !W.units.some(m => m.alive && m.kind === 'minion' && m.team === u.team && !m.pet && U.dist(m.x, m.y, danger.x, danger.y) < danger.stats.range)) {
      const away = U.angle(danger.x, danger.y, u.x, u.y);
      E.orderMove(u, u.x + Math.cos(away) * 320, u.y + Math.sin(away) * 320);
      target = null;
    }
  }

  // 技能释放
  const aimErr = CFG.BOT_DIFFICULTY.aimError;
  const jitter = () => ({ x: (target ? target.x : u.x) + U.rand(-aimErr, aimErr), y: (target ? target.y : u.y) + U.rand(-aimErr, aimErr) });
  const slots = ['r', 'q', 'w', 'e'];
  for (const slot of slots) {
    const st = u.abilities[slot], ab = ch.abilities[slot];
    if (!st || !ab || st.level <= 0 || st.cd > 0 || st.mana > u.mana) continue;
    const a = ab.ai || {};
    const want = a.when || 'enemyChamp';
    const range = a.range || ab.range;
    let aim = null;
    if (want === 'selfLowHp') { if (hpPct < 0.5) aim = { x: u.x, y: u.y }; }
    else if (want === 'allyLowHp') {
      const ally = W.champs.filter(c => c.alive && c.team === u.team && c !== u && c.hp / c.maxHp < 0.62 && U.dist(u.x, u.y, c.x, c.y) < range)
        .sort((p, q) => p.hp / p.maxHp - q.hp / q.maxHp)[0];
      if (ally) aim = { x: ally.x, y: ally.y };
    } else if (want === 'enemyAny') {
      const t = enemies.filter(o => U.dist(u.x, u.y, o.x, o.y) < range && E.canSee(u.team, o)).sort((p, q) => p.hp - q.hp)[0];
      if (t) { target = t; aim = jitter(); }
    } else if (want === 'always') { aim = jitter(); }
    else { // enemyChamp
      const t = W.champs.filter(c => c.alive && c.team !== u.team && E.canSee(u.team, c) && U.dist(u.x, u.y, c.x, c.y) < range)
        .sort((p, q) => p.hp / p.maxHp - q.hp / q.maxHp)[0];
      if (t) { target = t; aim = jitter(); }
    }
    if (!aim && target && (a.aim === 'target' || a.aim === 'towardTarget')) {
      if (U.dist(u.x, u.y, target.x, target.y) <= range) aim = jitter();
    }
    if (aim) {
      if (a.aim === 'self') aim = { x: u.x, y: u.y };
      if (E.castAbility(u, slot, aim.x, aim.y)) break; // 一次只放一个技能
    }
  }

  // 召唤师技能
  if (target && target.kind === 'champ') {
    const d = U.dist(u.x, u.y, target.x, target.y);
    for (const key of ['d', 'f']) {
      const sm = u.summoners[key];
      if (!sm || sm.cd > 0) continue;
      if (sm.key === 'ignite' && d < 600 && target.hp / target.maxHp < 0.45) E.castSummoner(u, key, target.x, target.y);
      else if (sm.key === 'heal' && hpPct < 0.45) E.castSummoner(u, key, u.x, u.y);
      else if (sm.key === 'mark' && d < 1400 && d > 300 && target.hp / target.maxHp < 0.7) E.castSummoner(u, key, target.x, target.y);
      else if (sm.key === 'exhaust' && d < 600 && hpPct < 0.6) E.castSummoner(u, key, target.x, target.y);
      else if (sm.key === 'barrier' && hpPct < 0.35) E.castSummoner(u, key, u.x, u.y);
    }
  }

  // 攻击 / 移动
  if (target) {
    const range = u.stats.range + u.r + target.r;
    const d = U.dist(u.x, u.y, target.x, target.y);
    if (d <= range) {
      if (u.K.attackTarget !== target) E.orderAttack(u, target);
      else { u.K.order = { type: 'attack', target: target }; }
    } else {
      const stopAt = target.kind === 'champ' ? range * 0.85 : range * 0.9;
      const ang = U.angle(u.x, u.y, target.x, target.y);
      E.orderMove(u, target.x - Math.cos(ang) * stopAt, target.y - Math.sin(ang) * stopAt);
    }
    return;
  }

  // 无目标：推进兵线
  const st = nearestStructureEnemy(u);
  if (st) {
    const d = U.dist(u.x, u.y, st.x, st.y);
    if (d > st.stats.range + 60) {
      const tx = st.x - (u.team === 'blue' ? 1 : -1) * (st.stats.range + 120);
      E.orderMove(u, tx, CFG.MAP.laneY + U.rand(-90, 90));
    } else {
      // 攻击建筑
      E.orderAttack(u, st);
    }
  }
  // 拾取圣物
  for (const r of W.relics) {
    if (r.available && hpPct < 0.6 && U.dist(u.x, u.y, r.x, r.y) < 900) { E.orderMove(u, r.x, r.y); break; }
  }
}

/* ============================ 小兵 AI ============================ */
function aiMinion(u, dt) {
  const W = E.W;
  const K = u.K;
  // 宠物
  if (u.pet) {
    const owner = E.unitById(u.ownerId);
    K.attackCd = (K.attackCd || 0) - dt;
    if (u.expiring && W.time > u.expiring) { E.removeUnit(u); return; }
    if (u.burn) {
      K.burnAcc = (K.burnAcc || 0) + dt;
      if (K.burnAcc >= (u.burn.interval || 1)) {
        K.burnAcc = 0;
        for (const t of E.hit(u.x, u.y, u.burn.radius || 200, { team: u.team }, { team: 'enemy' })) {
          E.damage(owner || u, t, { magic: u.burn.magic, tags: ['ability'], label: '灼烧' });
        }
      }
    }
    K.aiThink = (K.aiThink || 0) - dt;
    if (K.aiThink <= 0) {
      K.aiThink = 0.3;
      const t = E.hit(u.x, u.y, 900, u, { team: 'enemy', max: 1, nearest: { x: u.x, y: u.y } })[0];
      K.aiTarget = t || null;
    }
    const t = K.aiTarget;
    if (t && t.alive) {
      const range = u.stats.range + u.r + t.r;
      if (U.dist(u.x, u.y, t.x, t.y) > range) E.orderMove(u, t.x, t.y);
      else if (K.attackCd <= 0) { if (E.basicAttack(u, t)) K.attackCd = 1 / u.stats.as; }
    } else {
      const o = owner && owner.alive ? owner : null;
      if (o && U.dist(u.x, u.y, o.x, o.y) > 200) E.orderMove(u, o.x + U.rand(-60, 60), o.y + U.rand(-60, 60));
    }
    return;
  }

  K.attackCd = (K.attackCd || 0) - dt;
  K.aiThink = (K.aiThink || 0) - dt;
  if (K.aiThink <= 0) {
    K.aiThink = 0.35;
    // 小兵仇恨：优先攻击正在攻击友方英雄的敌方英雄，其次最近敌人
    let best = null, bestScore = -1e9;
    const cands = W.units.filter(o => o.alive && o.team !== u.team && (o.kind === 'champ' || o.kind === 'minion') && U.dist(u.x, u.y, o.x, o.y) < 620);
    for (const o of cands) {
      let s = 40 - U.dist(u.x, u.y, o.x, o.y) / 30;
      if (o.kind === 'champ') {
        s += 10;
        const alliedChampNear = W.champs.some(c => c.alive && c.team === u.team && U.dist(c.x, c.y, o.x, o.y) < 400 && W.time - (o.K.lastCombat || -99) < 2.5);
        if (alliedChampNear) s += 60;
      } else s += 20;
      if (o === K.aiTarget) s += 8;
      if (s > bestScore) { bestScore = s; best = o; }
    }
    K.aiTarget = best;
    // 建筑
    if (!best) {
      const st = W.structures.filter(s => s.alive && s.team !== u.team && U.dist(u.x, u.y, s.x, s.y) < 400).sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y))[0];
      if (st) K.aiTarget = st;
    }
  }
  const t = K.aiTarget;
  if (t && t.alive && U.dist(u.x, u.y, t.x, t.y) < 800) {
    const range = u.stats.range + u.r + t.r;
    if (U.dist(u.x, u.y, t.x, t.y) <= range) {
      u.K.order = null;
      if (K.attackCd <= 0) {
        if (u.projectile || u.kind === 'minion' && u.type !== 'melee' && u.type !== 'siege' && u.type !== 'super') {
          if (E.basicAttack(u, t)) K.attackCd = 1 / u.stats.as;
        } else if (E.basicAttack(u, t)) K.attackCd = 1 / u.stats.as;
      }
    } else E.orderMove(u, t.x, t.y);
    return;
  }
  K.aiTarget = null;
  // 沿路推进
  const dir = u.team === 'blue' ? 1 : -1;
  const st = nearestStructureEnemy(u);
  const goalX = st ? st.x + dir * -1 * (st.kind === 'nexus' ? 0 : 220) : (u.team === 'blue' ? W.map.w - 300 : 300);
  const goalY = CFG.MAP.laneY;
  if (U.dist(u.x, u.y, goalX, goalY) > 30) E.orderMove(u, goalX, goalY + u.wave % 2 * 10);
}

/* ============================ 防御塔 AI ============================ */
function aiTower(u, dt) {
  const W = E.W;
  if (!u.alive || !u.stats.ad) return;
  const K = u.K;
  K.attackCd = (K.attackCd || 0) - dt;
  K.aiThink = (K.aiThink || 0) - dt;
  if (K.aiThink <= 0) {
    K.aiThink = 0.2;
    const inRange = W.units.filter(o => o.alive && o.team !== u.team && (o.kind === 'champ' || o.kind === 'minion'));
    let target = null;
    // 1) 优先攻击在塔范围内攻击友方英雄的敌方英雄
    for (const o of inRange) {
      if (o.kind !== 'champ') continue;
      if (U.dist(u.x, u.y, o.x, o.y) > u.stats.range) continue;
      const attacked = W.champs.some(c => c.alive && c.team === u.team && W.time - (o.K.lastCombat || -99) < 1.0 && U.dist(c.x, c.y, o.x, o.y) < 900);
      if (attacked) { target = o; break; }
    }
    // 2) 否则攻击最近的敌方小兵
    if (!target) {
      const minions = inRange.filter(o => o.kind === 'minion' && U.dist(u.x, u.y, o.x, o.y) <= u.stats.range + o.r)
        .sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
      target = minions[0] || null;
    }
    // 3) 没小兵就打英雄
    if (!target) {
      const champs = inRange.filter(o => o.kind === 'champ' && U.dist(u.x, u.y, o.x, o.y) <= u.stats.range + o.r)
        .sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
      target = champs[0] || null;
    }
    if (target !== K.aiTarget) { K.aiTarget = target; K.rampStacks = 0; }
  }
  const t = K.aiTarget;
  if (!t || !t.alive || U.dist(u.x, u.y, t.x, t.y) > u.stats.range + t.r) { K.aiTarget = null; K.rampStacks = 0; return; }
  if (K.attackCd <= 0) {
    K.attackCd = 1 / u.stats.as;
    let dmg = u.stats.ad;
    if (t.kind === 'champ') { dmg *= (1 + 0.4 * Math.min(3, K.rampStacks || 0)); K.rampStacks = (K.rampStacks || 0) + 1; }
    E.fx('towerShot', { x: u.x, y: u.y, x2: t.x, y2: t.y, color: '#ffd166', dur: 0.22 });
    E.damage(u, t, { phys: dmg, tags: ['tower'], label: '防御塔' });
    if (t.isPlayer) AUDIO.play('tower');
    E.event('towerHit', { x: t.x, y: t.y, unit: t, amount: dmg });
  }
}

/* 导出给引擎使用（经典脚本共享作用域，同时挂到 E 上便于测试） */
E.aiChamp = aiChamp;
E.aiMinion = aiMinion;
E.aiTower = aiTower;
E.towerDanger = towerDanger;
E.botShop = botBuy;
