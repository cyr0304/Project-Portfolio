/* engine.js — 世界 / 单位 / 战斗 / 技能 / 经济 / 视野 / 投射物
 * 依赖 core.js(U,CFG,AUDIO)、data.champs.js(DATA)。AI 与兵线在 engine.ai.js。
 */
'use strict';

const E = {};
E.W = null;
E._id = 1;

/* ============================ 地图布局 ============================ */
function buildMap() {
  const M = CFG.MAP;
  const walls = [];
  const W_ = (x, y, w, h, deco) => walls.push({ x, y, w, h, deco: !!deco });
  // 上方冰墙（蓝侧凹槽 x1850-2410 与红侧凹槽 x3190-3750 留口）
  W_(0, 0, 1850, 430);
  W_(1850, 0, 560, 180);
  W_(2410, 0, 780, 430);
  W_(3190, 0, 560, 180);
  W_(3750, 0, 1850, 430);
  // 下方冰墙
  W_(0, 970, 1850, 430);
  W_(1850, 1220, 560, 180);
  W_(2410, 970, 780, 430);
  W_(3190, 1220, 560, 180);
  W_(3750, 970, 1850, 430);
  // 路中冰柱（供泰隆 E 翻越 / 走位）
  W_(2740, 470, 130, 120);
  W_(2740, 810, 130, 120);
  // 装饰
  W_(900, 300, 120, 90, true);
  W_(4400, 1010, 120, 90, true);
  return {
    w: M.w, h: M.h, laneY: M.laneY, walls,
    blueSpawn: { x: 420, y: M.laneY }, redSpawn: { x: M.w - 420, y: M.laneY },
    blueFountain: { x: 330, y: M.laneY, r: CFG.FOUNTAIN.radius },
    redFountain: { x: M.w - 330, y: M.laneY, r: CFG.FOUNTAIN.radius },
    blueBaseEdge: 620, redBaseEdge: M.w - 620,
  };
}

/* 世界是否可通行（含墙碰撞） */
E.walkable = function (x, y, r) {
  const W = E.W;
  if (x < r || y < r || x > W.map.w - r || y > W.map.h - r) return false;
  for (const w of W.map.walls) { if (U.circleRect(x, y, r, w)) return false; }
  return true;
};
/* 把位置推出墙体 */
E.resolveWalls = function (u) {
  const W = E.W;
  for (let i = 0; i < 3; i++) {
    let moved = false;
    for (const w of W.map.walls) {
      const p = U.pushOut(u.x, u.y, u.r, w);
      if (p) { u.x = p.x; u.y = p.y; moved = true; }
    }
    if (!moved) break;
  }
  u.x = U.clamp(u.x, u.r, W.map.w - u.r);
  u.y = U.clamp(u.y, u.r, W.map.h - u.r);
};
/* 找最近的可行走点（用于穿越墙体的落点修正） */
E.nearestWalkable = function (x, y, r) {
  if (E.walkable(x, y, r)) return { x, y };
  for (let step = 20; step <= 400; step += 20) {
    for (let a = 0; a < 16; a++) {
      const ang = a / 16 * U.TAU;
      const nx = x + Math.cos(ang) * step, ny = y + Math.sin(ang) * step;
      if (E.walkable(nx, ny, r)) return { x: nx, y: ny };
    }
  }
  return { x: U.clamp(x, r, E.W.map.w - r), y: U.clamp(y, r, E.W.map.h - r) };
};

/* ============================ 事件 / 特效 / 播报 ============================ */
E.event = function (type, data) { E.W.events.push(Object.assign({ type: type, t: E.W.time }, data || {})); };
E.fx = function (type, o) { E.W.fx.push(Object.assign({ type: type, x: 0, y: 0, r: 0, dur: 0.4, age: 0, color: '#fff' }, o, { fxType: type })); };
E.popup = function (x, y, text, type) {
  const W = E.W;
  if (W.popups.length > 60) W.popups.shift();
  W.popups.push({ x: x + U.rand(-22, 22), y: y, text: text, type: type || 'phys', age: 0, dur: type === 'crit' ? 1.15 : 0.9, vy: -46, vx: U.rand(-16, 16) });
};
E.log = function (text, kind, team) {
  E.W.logSeq = (E.W.logSeq || 0) + 1;
  E.W.killfeed.unshift({ text: text, kind: kind || 'system', team: team || null, t: E.W.time, seq: E.W.logSeq });
  if (E.W.killfeed.length > 8) E.W.killfeed.pop();
};
E.announce = function (text, sub) { E.W.announcer = { text: text, sub: sub || '', t: E.W.time, seq: (E.W.announcer.seq || 0) + 1 }; };
E.after = function (delay, fn) { E.W.timers.push({ t: E.W.time + delay, fn: fn }); };

/* ============================ 属性计算 ============================ */
const STAT_KEYS = ['hp', 'hpRegen', 'mana', 'manaRegen', 'ad', 'ap', 'armor', 'mr', 'asPct', 'crit', 'critDmg', 'ms', 'msPct', 'haste', 'lifesteal', 'spellvamp', 'omnivamp', 'armorPen', 'armorPenPct', 'magicPen', 'magicPenPct', 'healShieldPower', 'tenacity', 'dr', 'dmgOut', 'hpPct'];

function blankMods() { const o = {}; for (const k of STAT_KEYS) o[k] = 0; o.armorPct = 0; o.mrPct = 0; return o; }

E.collectMods = function (u) {
  const m = blankMods();
  const add = (src) => { if (!src) return; for (const k in src) if (m[k] !== undefined && typeof src[k] === 'number') m[k] += src[k]; };
  if (u.items && DATA.item) {
    for (const id of u.items) { const it = DATA.item(id); if (it && it.stats) add(it.stats); }
  }
  if (u.augments && DATA.augment) {
    for (const id of u.augments) { const a = DATA.augment(id); if (a && a.stats) add(a.stats); }
  }
  for (const b of u.buffs) if (b.mods) add(b.mods);
  // 永久成长（如“灵魂收割”直接写 bonusAd）
  if (u.K && u.K.perm) add(u.K.perm);
  return m;
};

E.recalcStats = function (u) {
  if (u.kind !== 'champ') { return; }
  const b = u.base, L = u.level - 1, m = E.collectMods(u);
  const ch = DATA.champ(u.champKey);
  const s = u.stats;
  const oldMaxHp = s.maxHp || 1;
  s.maxHp = (b.hp + b.hpG * L + m.hp) * (1 + m.hpPct);
  s.hpRegen = b.hpRegen + b.hpRegenG * L + m.hpRegen;
  s.maxMana = b.mana + b.manaG * L + m.mana;
  s.manaRegen = b.manaRegen + b.manaRegenG * L + m.manaRegen;
  s.baseAd = b.ad + b.adG * L;
  s.ad = s.baseAd + m.ad;
  s.bonusAd = s.ad - s.baseAd;
  s.ap = m.ap * (1 + (u.K.perm.apBonus || 0));
  s.armor = (b.armor + b.armorG * L + m.armor) * (1 + m.armorPct);
  s.mr = (b.mr + b.mrG * L + m.mr) * (1 + m.mrPct);
  s.baseAs = b.as * (1 + b.asG * L) * (ch && ch.asRatio ? ch.asRatio : 1);
  s.as = U.clamp(s.baseAs * (1 + m.asPct), 0.2, 2.5);
  s.baseMs = b.ms;
  let ms = (b.ms + m.ms) * (1 + m.msPct);
  if (ms > 415) ms = 415 + (ms - 415) * 0.5;
  if (ms > 490) ms = 490 + (ms - 490) * 0.35;
  s.ms = Math.max(110, ms);
  s.range = (ch ? ch.range : 125) + (u.K.rangeBonus || 0);
  s.crit = U.clamp(m.crit > 1 ? m.crit / 100 : m.crit, 0, 1);
  s.critDmg = 1.75 + m.critDmg;
  s.lifesteal = m.lifesteal;
  s.spellvamp = m.spellvamp;
  s.omnivamp = m.omnivamp;
  s.haste = m.haste;
  s.armorPen = m.armorPen;
  s.armorPenPct = U.clamp(m.armorPenPct, 0, 1);
  s.magicPen = m.magicPen;
  s.magicPenPct = U.clamp(m.magicPenPct, 0, 1);
  s.healShieldPower = m.healShieldPower;
  s.tenacity = U.clamp(m.tenacity, 0, 0.9);
  s.dr = U.clamp(m.dr, 0, 0.9);
  s.dmgOut = 1 + m.dmgOut;
  s.maxHp = Math.round(s.maxHp);
  s.maxMana = Math.round(s.maxMana);
  if (s.maxHp !== oldMaxHp) u.hp = Math.min(s.maxHp, u.hp + Math.max(0, s.maxHp - oldMaxHp));
  u.maxHp = s.maxHp; u.maxMana = s.maxMana;
  u.hp = Math.min(u.hp, u.maxHp); u.mana = Math.min(u.mana, u.maxMana);
  // 技能冷却随急速变化
  for (const slot in u.abilities) {
    const st = u.abilities[slot], ab = ch && ch.abilities[slot];
    if (!st || !ab) continue;
    const base = ab.cd[Math.max(0, st.level - 1)] || ab.cd[0];
    st.cdMax = base * 100 / (100 + s.haste);
    st.mana = ab.cost[Math.max(0, st.level - 1)] || ab.cost[0] || 0;
    st.range = ab.range;
    st.cd = Math.min(st.cd, st.cdMax);
  }
  for (const k in u.summoners) {
    const sm = u.summoners[k], d = DATA.SUMMONERS[sm.key];
    if (d) { sm.cdMax = d.cd * 100 / (100 + s.haste * 0.5); sm.cd = Math.min(sm.cd, sm.cdMax); }
  }
};

E.statOf = function (u, k) { return u.stats ? u.stats[k] : 0; };

/* ============================ 伤害 / 治疗 ============================ */
function shieldAbsorb(tgt, amount, type) {
  let remaining = amount;
  for (const sh of tgt.shields) {
    if (sh.amount <= 0) continue;
    if (sh.type !== 'all' && sh.type !== type) continue;
    const used = Math.min(sh.amount, remaining);
    sh.amount -= used; remaining -= used;
    if (remaining <= 0) break;
  }
  tgt.shields = tgt.shields.filter(s => s.amount > 0.5);
  return remaining;
}

E.damage = function (src, tgt, spec) {
  if (!tgt || !tgt.alive || tgt.dead) return 0;
  if (tgt.status.untargetable > 0 && !spec.ignoreUntargetable) return 0;
  if (tgt.kind === 'champ' && tgt.status.invuln > 0) { E.popup(tgt.x, tgt.y - 30, '免疫', 'heal'); return 0; }
  const s = spec || {};
  const W = E.W;
  let total = 0, mitigated = { phys: 0, magic: 0, trueDmg: 0 };
  const srcStats = src && src.stats ? src.stats : null;
  const isCrit = !!s.crit || (s.canCrit && srcStats && Math.random() < srcStats.crit);
  const critMult = isCrit && srcStats ? srcStats.critDmg : 1;
  let outBuffMul = 1;
  if (src && src.buffs) for (const b of src.buffs) if (b.dmgDealtMul) outBuffMul *= b.dmgDealtMul;
  let tookBuffMul = 1;
  if (tgt.buffs) for (const b of tgt.buffs) if (b.dmgTakenMul) tookBuffMul *= b.dmgTakenMul;
  const outMult = (srcStats ? srcStats.dmgOut : 1) * (1 + (s.amp || 0)) * outBuffMul;
  const tgtDr = tgt.kind === 'champ' ? (tgt.stats.dr || 0) : 0;
  const drMult = (1 - tgtDr) * tookBuffMul;
  let ampTook = 1;
  if (tgt.kind === 'champ' && tgt.K.tookMore) ampTook += tgt.K.tookMore;

  // 物理
  if (s.phys) {
    const armorEff = Math.max(0, ((tgt.stats.armor || 0) * (1 - (srcStats ? srcStats.armorPenPct : 0)) - (srcStats ? srcStats.armorPen : 0)));
    let dmg = s.phys * critMult * outMult * drMult * ampTook;
    dmg *= 100 / (100 + armorEff);
    if (isCrit) dmg *= 1;
    mitigated.phys = dmg; total += dmg;
  }
  if (s.magic) {
    const mrEff = Math.max(0, ((tgt.stats.mr || 0) * (1 - (srcStats ? srcStats.magicPenPct : 0)) - (srcStats ? srcStats.magicPen : 0)));
    let dmg = s.magic * outMult * drMult * ampTook;
    dmg *= 100 / (100 + mrEff);
    mitigated.magic = dmg; total += dmg;
  }
  if (s.trueDmg) { const dmg = s.trueDmg * outMult * drMult * ampTook; mitigated.trueDmg = dmg; total += dmg; }
  if (total <= 0) return 0;

  // 护盾吸收
  const afterShield = shieldAbsorb(tgt, total, s.magic && !s.phys ? 'magic' : 'phys');
  const shielded = total - afterShield;
  if (shielded > 0.5 && tgt.kind === 'champ') E.popup(tgt.x, tgt.y - 34, '🛡' + Math.round(shielded), 'shield');
  total = afterShield;

  tgt.hp -= total;
  if (src && src.K) src.K.damageDealt = (src.K.damageDealt || 0) + total;
  if (tgt.K) tgt.K.damageTaken = (tgt.K.damageTaken || 0) + total;
  if (tgt.kind === 'champ') {
    tgt.K.lastHurt = W.time;
    tgt.K.hpDisplay = Math.max(0, (tgt.K.hpDisplay == null ? tgt.maxHp : tgt.K.hpDisplay) - total);
    tgt.K.hpDisplayT = W.time;
    tgt.K.lastDamagedBy = src || null;
    tgt.recentDamage.push({ t: W.time, amount: total, type: s.phys ? 'phys' : (s.magic ? 'magic' : 'true'), src: src ? (src.name || src.kind) : '环境' });
    if (tgt.recentDamage.length > 12) tgt.recentDamage.shift();
    if (tgt.status.recall > 0 || tgt.status.channeling > 0) { tgt.status.recall = 0; tgt.status.channeling = 0; }
    if (tgt.K.gate) { tgt.K.gate = null; tgt.K.gateLock = W.time + CFG.HEXGATE.lockout; }
    tgt.anim.flash = 0.14;
  }
  // 飘字：只显示与玩家相关的伤害，持续伤害（DoT）按 0.45 秒合并，避免刷屏
  if (total > 1 && tgt.kind === 'champ' && !s.noPopup) {
    const tags = s.tags || [];
    const isDot = tags.indexOf('dot') >= 0;
    const mine = (src && src.isPlayer) || tgt.isPlayer;
    if (isDot) {
      if (mine) tgt.K.dotAcc = (tgt.K.dotAcc || 0) + total;
    } else if (mine) {
      const type = isCrit ? 'crit' : (s.trueDmg && !s.phys && !s.magic ? 'true' : (s.magic && !s.phys ? 'magic' : 'phys'));
      tgt.K.popIdx = ((tgt.K.popIdx || 0) + 1) % 4;
      E.popup(tgt.x, tgt.y - 28 - tgt.K.popIdx * 7, (isCrit ? Math.round(total) + '!' : Math.round(total)), type);
    }
  }
  E.event('hit', { x: tgt.x, y: tgt.y, unit: tgt, src: src, amount: total, crit: isCrit });

  // 吸血 / 法术吸血
  if (src && src.kind === 'champ' && src.alive && !s.fromAugment) {
    const tags = s.tags || [];
    let healAmt = 0;
    if (tags.indexOf('basic') >= 0) healAmt += total * src.stats.lifesteal;
    if (tags.indexOf('ability') >= 0) healAmt += total * src.stats.spellvamp;
    healAmt += total * src.stats.omnivamp;
    if (healAmt > 0.5) E.heal(src, healAmt, src, true);
  }

  // 钩子：装备 / 强化 / 英雄被动（最多两层递归，避免反伤类钩子互相触发）
  if (!s.fromAugment && src && src.kind === 'champ' && (E._hookDepth || 0) < 2) {
    E._hookDepth = (E._hookDepth || 0) + 1;
    try {
      const ch = DATA.champ(src.champKey);
      const ctx = Object.assign({}, s, { slot: s.slot, label: s.label, tags: s.tags || [] });
      const isAbility = (s.tags || []).indexOf('ability') >= 0;
      if (ch && ch.passive && ch.passive.onAbilityHit && isAbility && tgt.kind === 'champ') ch.passive.onAbilityHit(src, tgt, total, s.slot);
      if (DATA.item) for (const id of src.items) { const it = DATA.item(id); if (it && it.passive && it.passive.hooks && it.passive.hooks.onDamageDealt) it.passive.hooks.onDamageDealt(src, tgt, total, ctx); }
      if (DATA.augment) for (const id of src.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onDamageDealt) a.hooks.onDamageDealt(src, tgt, total, ctx); }
      if (DATA.augment) for (const id of src.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onAbilityHit && isAbility) a.hooks.onAbilityHit(src, tgt, total, s.slot); }
    } catch (e) { E.W.test.errors.push('dmgHook: ' + e.message); }
    E._hookDepth--;
  }
  if (tgt.kind === 'champ' && tgt.hp > 0 && !s.fromAugment) {
    // 免死钩子
    if (DATA.augment) for (const id of tgt.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onLethal && tgt.hp <= 0) { if (a.hooks.onLethal(tgt, src) === true) { tgt.hp = 1; E.popup(tgt.x, tgt.y - 40, '死亡抗拒!', 'heal'); } } }
  }
  if (tgt.hp <= 0) E.kill(tgt, src);
  return total;
};

E.heal = function (tgt, amount, src, silent) {
  if (!tgt || !tgt.alive || amount <= 0) return 0;
  let amt = amount;
  if (tgt.kind === 'champ') {
    if (tgt.buffs.some(b => b.id === 'grievous')) amt *= 0.6;
    amt *= (1 + (src && src.stats ? src.stats.healShieldPower : 0));
  }
  const before = tgt.hp;
  tgt.hp = Math.min(tgt.maxHp, tgt.hp + amt);
  const healed = tgt.hp - before;
  if (healed > 0.5 && tgt.kind === 'champ' && !silent) E.popup(tgt.x, tgt.y - 30, '+' + Math.round(healed), 'heal');
  if (healed > 0.5 && src && src.kind === 'champ' && tgt.id !== src.id) {
    const ch = DATA.champ(src.champKey);
    if (ch && ch.passive && ch.passive.onHeal) ch.passive.onHeal(src, tgt);
    if (DATA.augment) for (const id of src.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onHeal) a.hooks.onHeal(src, tgt); }
  }
  if (healed > 0.5) E.event('heal', { x: tgt.x, y: tgt.y, unit: tgt, amount: healed });
  return healed;
};

E.addShield = function (tgt, amount, dur, type) {
  if (!tgt || amount <= 0) return;
  tgt.shields.push({ amount: amount, type: type || 'all', expire: E.W.time + (dur || 3) });
  E.event('shield', { x: tgt.x, y: tgt.y, unit: tgt, amount: amount });
};

/* ============================ buff / 控制 ============================ */
E.applyBuff = function (u, def) {
  if (!u || !u.alive) return null;
  const exist = u.buffs.find(b => b.id === def.id);
  if (exist) {
    exist.remain = Math.max(exist.remain, def.remain != null ? def.remain : def.duration);
    if (def.maxStacks && exist.stacks < def.maxStacks) exist.stacks++;
    if (def.mods) exist.mods = Object.assign({}, exist.mods, def.mods);
    E.recalcStats(u);
    return exist;
  }
  const b = Object.assign({}, def);
  b.remain = def.remain != null ? def.remain : def.duration;
  b.age = 0;
  u.buffs.push(b);
  E.recalcStats(u);
  E.event('buff', { unit: u, id: b.id });
  return b;
};
E.removeBuff = function (u, id) {
  const i = u.buffs.findIndex(b => b.id === id);
  if (i >= 0) { const b = u.buffs[i]; if (b.onExpire) b.onExpire(u, b); u.buffs.splice(i, 1); E.recalcStats(u); }
};
E.hasBuff = function (u, id) { return u.buffs.some(b => b.id === id); };
E.applyCC = function (u, cc, dur, src) {
  if (!u.alive) return;
  const ten = u.kind === 'champ' ? (u.stats.tenacity || 0) : 0;
  let d = dur * (1 - ten);
  if (cc.stun != null) u.cc.stun = Math.max(u.cc.stun, d);
  if (cc.root != null) u.cc.root = Math.max(u.cc.root, d);
  if (cc.silence != null) u.cc.silence = Math.max(u.cc.silence, d);
  if (cc.airborne != null || cc.knockup != null) u.cc.airborne = Math.max(u.cc.airborne, d);
  if (cc.disarm != null) u.cc.disarm = Math.max(u.cc.disarm, d);
  if (cc.slowPct != null) {
    if (!(u.buffs.some(b => b.slowImmune))) { u.cc.slowPct = Math.max(u.cc.slowPct, cc.slowPct); u.cc.slowT = Math.max(u.cc.slowT, d); }
  }
  u.K.lastCC = { type: cc, t: E.W.time, src: src || null };
  E.event('cc', { unit: u, cc: cc, src: src });
};
E.isStunned = function (u) { return u.cc.stun > 0 || u.cc.airborne > 0; };
E.canAct = function (u) { return u.alive && !E.isStunned(u) && u.status.channeling <= 0; };
E.canMove = function (u) { return u.alive && !E.isStunned(u) && u.cc.root <= 0 && !u.K.dash && u.status.channeling <= 0; };
E.canCast = function (u) { return E.canAct(u) && u.cc.silence <= 0 && !u.K.dash; };

/* ============================ 击杀 ============================ */
E.kill = function (u, killer) {
  if (!u || !u.alive) return;
  const W = E.W;
  u.alive = false; u.dead = true; u.hp = 0;
  u.K.dash = null;
  E.event('kill', { x: u.x, y: u.y, unit: u, src: killer });
  if (u.kind === 'champ') {
    u.deaths++; u.killStreak = 0;
    u.anim.death = 0.01;
    const respawn = CFG.RESPAWN_TABLE[Math.min(u.level, 18)] || 20;
    u.respawnIn = respawn;
    u.buffShieldClear = true;
    W.teams[u.team].deaths++;
    if (killer && killer.kind === 'champ' && killer.team !== u.team) {
      const t = W.teams[killer.team];
      t.kills++; W.score[killer.team] = t.kills;
      killer.kills++; killer.killStreak++; killer.cs = killer.cs;
      const bounty = killer.killStreak >= 3 ? (CFG.BOUNTY[Math.min(killer.killStreak, 12)] || 0) : 0;
      const gold = CFG.GOLD.kill + bounty + (u.killStreak >= 2 ? (CFG.BOUNTY[Math.min(u.killStreak, 12)] || 0) : 0);
      E.giveGold(killer, gold, '击杀');
      killer.bounty = (killer.killStreak >= 3) ? (CFG.BOUNTY[Math.min(killer.killStreak, 12)] || 0) : 0;
      E.giveXP(killer, CFG.XP.champ, true);
      // 助攻
      for (const a of W.champs) {
        if (a === killer || a.team !== killer.team || !a.alive) continue;
        if (u.recentDamage.some(r => r.src === a.name && W.time - r.t < 10)) { a.assists++; E.giveGold(a, CFG.GOLD.assist, '助攻'); E.giveXP(a, CFG.XP.champ * 0.5, true); }
        else if (U.dist(a.x, a.y, u.x, u.y) < 2500 && W.time - (a.K.lastCombat || -99) < 10) { a.assists++; E.giveGold(a, CFG.GOLD.assist, '助攻'); }
      }
      killer.K.lastKill = W.time;
      // 多杀
      killer.K.killTimes = (killer.K.killTimes || []).filter(t => W.time - t < 10);
      killer.K.killTimes.push(W.time);
      const n = killer.K.killTimes.length;
      const names = { 2: '双杀', 3: '三杀', 4: '四杀', 5: '五杀', 6: '六杀' };
      if (names[n]) E.announce(names[n], killer.name);
      if (killer.killStreak === 5) E.announce('超神!', killer.name + ' 正在大杀特杀');
      if (killer.killStreak === 3) E.announce('三连杀!', killer.name);
      E.log(killer.name + ' 击杀了 ' + u.name, 'kill', killer.team);
      W.events.push({ type: 'champKill', team: killer.team, victim: u, killer: killer, t: W.time });
    } else {
      E.log(u.name + ' 被击杀', 'kill', u.team === 'blue' ? 'red' : 'blue');
    }
    if (W.time < 999 && !W.firstBlood) { W.firstBlood = true; if (killer && killer.kind === 'champ') { E.announce('第一滴血!', killer.name); E.giveGold(killer, CFG.GOLD.firstBlood - CFG.GOLD.kill, '一血'); } }
    // 团灭
    const enemyTeam = u.team === 'blue' ? 'red' : 'blue';
    if (W.champs.every(c => c.team !== enemyTeam || !c.alive) && W.time > 30) {
      if (W.time - (W.lastAce || -99) > 8) { W.lastAce = W.time; E.announce('团灭!', (enemyTeam === 'blue' ? '蓝色方' : '红色方') + '被全灭'); }
    }
    // 强化：击杀钩子
    if (killer && killer.kind === 'champ') {
      if (DATA.augment) for (const id of killer.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onKill) a.hooks.onKill(killer, u); }
      if (DATA.item) for (const id of killer.items) { const it = DATA.item(id); if (it && it.passive && it.passive.hooks && it.passive.hooks.onKill) it.passive.hooks.onKill(killer, u); }
      const ch = DATA.champ(killer.champKey);
      if (ch && ch.passive && ch.passive.onKill) ch.passive.onKill(killer, u);
    }
    if (u.isPlayer || (killer && killer.isPlayer)) AUDIO.play('kill');
    return;
  }
  if (u.kind === 'minion') {
    if (u.pet) { E.removeUnit(u); return; }
    const gold = u.gold || 15;
    if (killer && killer.kind === 'champ') {
      E.giveGold(killer, gold, u.type === 'siege' ? '炮车' : '小兵');
      killer.cs++;
    }
    const xp = u.xp || 30;
    const mode = W.mode;
    const shareR = (mode && mode.type === 'sr') ? (mode.xpRange || 1500) : CFG.XP.shareRadius;
    const farShare = (mode && mode.type === 'sr') ? 0 : CFG.XP.farShare;
    for (const c of W.champs) {
      if (c.team === u.team || !c.alive) continue;
      // 经验分享：峡谷只在范围内共享，大乱斗全队共享（远处打折）
      const d = U.dist(c.x, c.y, u.x, u.y);
      if (d < shareR) E.giveXP(c, xp, true);
      else if (farShare > 0) E.giveXP(c, xp * farShare, true);
    }
    E.removeUnit(u);
    return;
  }
  if (u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus') {
    const killerTeam = killer ? killer.team : (u.team === 'blue' ? 'red' : 'blue');
    W.teams[u.team].structuresDown++;
    u.respawnAt = null;
    if (u.kind === 'tower') {
      E.announce('防御塔被摧毁', (killerTeam === 'blue' ? '蓝色方' : '红色方') + '推掉了防御塔');
      E.log('防御塔被摧毁', 'objective', killerTeam);
      for (const c of W.champs) if (c.team === killerTeam && c.alive) { E.giveGold(c, CFG.GOLD.tower / 2, '防御塔'); E.giveXP(c, CFG.XP.tower, true); }
      if (killer && killer.kind === 'champ') E.giveGold(killer, CFG.GOLD.tower / 2, '防御塔');
      AUDIO.play('towerFall');
      E.fx('explosion', { x: u.x, y: u.y, r: 160, color: '#ffd166', dur: 0.8 });
    } else if (u.kind === 'inhib') {
      u.respawnAt = W.time + CFG.INHIB_RESPAWN;
      W.teams[u.team].inhibsDown++;
      E.announce('召唤水晶被摧毁', (killerTeam === 'blue' ? '蓝色方' : '红色方') + '将派出超级兵');
      E.log('召唤水晶被摧毁', 'objective', killerTeam);
      for (const c of W.champs) if (c.team === killerTeam && c.alive) { E.giveGold(c, CFG.GOLD.inhib, '水晶'); E.giveXP(c, CFG.XP.inhib, true); }
      E.fx('explosion', { x: u.x, y: u.y, r: 200, color: '#7bd3ff', dur: 1.0 });
    } else if (u.kind === 'nexus') {
      W.state = 'ended'; W.winner = killerTeam;
      E.announce(killerTeam === 'blue' ? '胜利' : '失败', killerTeam === 'blue' ? '敌方水晶枢纽被摧毁' : '我方水晶枢纽被摧毁');
      AUDIO.play(killerTeam === 'blue' ? 'victory' : 'defeat');
      E.event('end', { winner: killerTeam });
      for (let i = 0; i < 40; i++) E.fx('explosion', { x: u.x + U.rand(-200, 200), y: u.y + U.rand(-200, 200), r: U.rand(40, 130), color: i % 2 ? '#ffd166' : '#8fe3ff', dur: U.rand(0.6, 1.6) });
    }
    // 建筑不消失，作为废墟留在场上
    return;
  }
  E.removeUnit(u);
};

E.removeUnit = function (u) { const i = E.W.units.indexOf(u); if (i >= 0) E.W.units.splice(i, 1); };

/* 处决（收集者等装备/强化调用） */
E.execute = function (tgt, src) {
  if (!tgt || !tgt.alive || tgt.kind === 'nexus') return 0;
  const dmg = tgt.hp + 1;
  E.popup(tgt.x, tgt.y - 40, '斩杀!', 'true');
  return E.damage(src, tgt, { trueDmg: dmg, tags: ['execute'], fromAugment: true, ignoreUntargetable: false, label: '处决' });
};

E.giveGold = function (u, amount, why) {
  if (!u || !u.alive) return;
  amount = Math.round(amount);
  u.gold += amount; u.goldEarned = (u.goldEarned || 0) + amount;
  E.event('gold', { unit: u, amount: amount });
  if (u.isPlayer) { E.popup(u.x, u.y - 52, '+' + amount, 'gold'); AUDIO.play('gold'); }
};

E.giveXP = function (u, amount) {
  if (!u || u.kind !== 'champ' || !u.alive || u.level >= CFG.MAX_LEVEL) return;
  // 大乱斗有额外经验加成；召唤师峡谷用官方原始经验
  const srMode = E.W && E.W.mode && E.W.mode.type === 'sr';
  amount *= srMode ? 1 : (CFG.XP.mult || 1);
  u.xp += amount;
  E.event('xp', { unit: u, amount: amount });
  let leveled = false;
  while (u.level < CFG.MAX_LEVEL && u.xp >= CFG.XP_TABLE[u.level - 1]) {
    u.xp -= CFG.XP_TABLE[u.level - 1];
    u.level++; u.skillPoints++; leveled = true;
  }
  if (leveled) {
    E.recalcStats(u);
    u.anim.levelUp = 0.9;
    E.fx('levelup', { x: u.x, y: u.y, r: u.r + 30, color: '#ffd166', dur: 0.9 });
    E.event('levelup', { unit: u, level: u.level });
    if (u.isPlayer) { E.popup(u.x, u.y - 64, '等级 ' + u.level + '!', 'xp'); AUDIO.play('levelup'); }
    E.checkAugmentOffer(u);
  }
};

/* ============================ 查询 ============================ */
E.aliveUnits = function () { return E.W.units.filter(u => u.alive); };
E.unitById = function (id) { return E.W.units.find(u => u.id === id); };
function teamFilter(src, opts) {
  const team = opts && opts.team ? opts.team : 'enemy';
  if (team === 'any') return () => true;
  if (!src) return () => true;
  if (team === 'enemy') return (u) => u.team !== src.team;
  if (team === 'ally') return (u) => u.team === src.team && u !== src;
  return () => true;
}
function kindFilter(opts) {
  return (u) => {
    if (!u.alive) return false;
    if (opts && opts.structures) return true;
    return u.kind === 'champ' || u.kind === 'minion';
  };
}
E.hit = function (x, y, r, src, opts) {
  opts = opts || {};
  const tf = teamFilter(src, opts), kf = kindFilter(opts);
  let list = E.W.units.filter(u => {
    if (u === src && !opts.includeSelf) return false;
    if (!kf(u) || !tf(u)) return false;
    if (opts.champsOnly && u.kind !== 'champ') return false;
    if (opts.untargetable !== true && u.status.untargetable > 0) return false;
    return U.dist2(x, y, u.x, u.y) <= (r + u.r) * (r + u.r);
  });
  if (opts.nearest) list.sort((a, b) => U.dist2(opts.nearest.x, opts.nearest.y, a.x, a.y) - U.dist2(opts.nearest.x, opts.nearest.y, b.x, b.y));
  if (opts.max) list = list.slice(0, opts.max);
  return list;
};
E.hitLine = function (x, y, angle, range, width, src, opts) {
  const ex = x + Math.cos(angle) * range, ey = y + Math.sin(angle) * range;
  const tf = teamFilter(src, opts), kf = kindFilter(opts);
  return E.W.units.filter(u => {
    if (u === src) return false;
    if (!kf(u) || !tf(u)) return false;
    if (opts && opts.champsOnly && u.kind !== 'champ') return false;
    if (!(opts && opts.untargetable === true) && u.status.untargetable > 0) return false;
    return U.segDist(u.x, u.y, x, y, ex, ey) <= width / 2 + u.r;
  });
};
E.hitCone = function (x, y, angle, range, arcDeg, src, opts) {
  const half = U.rad(arcDeg / 2);
  const tf = teamFilter(src, opts), kf = kindFilter(opts);
  return E.W.units.filter(u => {
    if (u === src) return false;
    if (!kf(u) || !tf(u)) return false;
    if (opts && opts.champsOnly && u.kind !== 'champ') return false;
    if (!(opts && opts.untargetable === true) && u.status.untargetable > 0) return false;
    const d = U.dist(x, y, u.x, u.y);
    if (d > range + u.r) return false;
    const a = U.angle(x, y, u.x, u.y);
    return Math.abs(U.angleDiff(angle, a)) <= half + Math.atan2(u.r, Math.max(1, d));
  });
};
E.unitsNear = function (x, y, r, filter) { return E.W.units.filter(u => u.alive && (!filter || filter(u)) && U.dist2(x, y, u.x, u.y) <= r * r); };
E.enemiesOf = function (u) { return E.W.units.filter(o => o.alive && o.team !== u.team); };
E.alliesOf = function (u) { return E.W.units.filter(o => o.alive && o.team === u.team); };
E.champEnemies = function (u) { return E.W.champs.filter(c => c.alive && c.team !== u.team); };
E.champAllies = function (u) { return E.W.champs.filter(c => c.alive && c.team === u.team && c !== u); };

/* 视野 */
E.visionSources = function (team) {
  const out = [];
  for (const u of E.W.units) {
    if (!u.alive || u.team !== team || !u.visionRadius) continue;
    if (u.status.stealth > 0 && u.kind === 'champ') out.push({ x: u.x, y: u.y, r: u.visionRadius * 0.8 });
    else out.push({ x: u.x, y: u.y, r: u.visionRadius });
  }
  for (const a of E.W.ground) if (a.vision) out.push({ x: a.x, y: a.y, r: a.r });
  return out;
};
E.canSee = function (team, u) {
  if (!u) return false;
  if (u.team === team) return true;
  if (u.kind === 'tower' || u.kind === 'inhib' || u.kind === 'nexus' || u.kind === 'relic' || u.kind === 'gate') return true;
  if (u.K && u.K.trueSightUntil > E.W.time) return true;
  const stealthy = u.status.stealth > 0;
  const src = E.W._visionCache && E.W._visionCache[team] ? E.W._visionCache[team] : (E.W._visionCache[team] = E.visionSources(team));
  for (const s of src) {
    const r = stealthy ? Math.min(s.r, 320) : s.r;
    if (U.dist2(s.x, s.y, u.x, u.y) <= r * r) return true;
  }
  return false;
};

/* ============================ 移动 / 位移 ============================ */
E.orderMove = function (u, x, y) {
  u.K.order = { type: 'move', x: x, y: y };
  u.K.attackTarget = null;
};
E.orderAttack = function (u, target) {
  if (!target || !target.alive) return;
  u.K.order = { type: 'attack', target: target };
  u.K.attackTarget = target;
  u.K.aiHold = 0.35;
};
E.orderAttackMove = function (u, x, y) {
  u.K.order = { type: 'attackmove', x: x, y: y };
  u.K.attackTarget = null;
};
E.stop = function (u) { u.K.order = null; u.K.attackTarget = null; u.K.moveDir = null; };
E.dash = function (u, o) {
  if (!u.alive) return;
  const end = o.passWall ? E.nearestWalkable(o.x, o.y, u.r) : { x: o.x, y: o.y };
  const d = U.dist(u.x, u.y, end.x, end.y);
  const dur = o.blink ? 0.01 : Math.max(0.06, d / (o.speed || 1200));
  u.K.dash = { x0: u.x, y0: u.y, x: end.x, y: end.y, t: 0, dur: dur, passWall: !!o.passWall, forced: !!o.forced, onEnd: o.onEnd, onUpdate: o.onUpdate };
  u.facing = U.angle(u.x, u.y, end.x, end.y);
  E.event('dash', { unit: u, x: end.x, y: end.y });
};

/* 单位朝目标移动，带墙体滑动 */
function steer(u, tx, ty, dt, speedMult) {
  const dx = tx - u.x, dy = ty - u.y;
  const d = Math.hypot(dx, dy);
  if (d < 1) return true;
  const sp = (u.stats.ms || 300) * (speedMult == null ? 1 : speedMult) * (1 - (u.cc.slowT > 0 ? u.cc.slowPct : 0));
  const step = sp * dt;
  const nx = u.x + (dx / d) * Math.min(step, d), ny = u.y + (dy / d) * Math.min(step, d);
  if (E.walkable(nx, ny, u.r)) { u.x = nx; u.y = ny; }
  else if (E.walkable(nx, u.y, u.r)) { u.x = nx; }
  else if (E.walkable(u.x, ny, u.r)) { u.y = ny; }
  else {
    // 沿墙滑动
    const perp = Math.atan2(dy, dx) + Math.PI / 2;
    const sx = u.x + Math.cos(perp) * step * 0.7, sy = u.y + Math.sin(perp) * step * 0.7;
    const sx2 = u.x - Math.cos(perp) * step * 0.7, sy2 = u.y - Math.sin(perp) * step * 0.7;
    const d1 = U.dist(sx, sy, tx, ty), d2 = U.dist(sx2, sy2, tx, ty);
    if (d1 < d2) { if (E.walkable(sx, sy, u.r)) { u.x = sx; u.y = sy; } }
    else if (E.walkable(sx2, sy2, u.r)) { u.x = sx2; u.y = sy2; }
  }
  u.K.moving = true;
  if (d > 4) u.facing = U.turnTo(u.facing, Math.atan2(dy, dx), 12 * dt);
  return d < 8;
}

/* 单位分离（避免叠在一起） */
function separate(dt) {
  const list = E.W.units.filter(u => u.alive && (u.kind === 'champ' || u.kind === 'minion'));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const mind = a.r + b.r;
      if (d2 > 0.01 && d2 < mind * mind) {
        const d = Math.sqrt(d2);
        const push = (mind - d) * 0.5;
        const ux = dx / d, uy = dy / d;
        const aPush = a.K.dash ? 0 : 1, bPush = b.K.dash ? 0 : 1;
        if (E.walkable(a.x - ux * push, a.y - uy * push, a.r)) { a.x -= ux * push * aPush; a.y -= uy * push * aPush; }
        if (E.walkable(b.x + ux * push, b.y + uy * push, b.r)) { b.x += ux * push * bPush; b.y += uy * push * bPush; }
      }
    }
  }
}

/* ============================ 普攻 ============================ */
E.onHitEffects = function (src, tgt, isCrit) {
  const K = src.K;
  let bonus = 0, trueBonus = 0;
  if (K.garenQ) { bonus += K.garenQ.dmg; E.applyCC(tgt, { silence: Math.max(tgt.cc.silence, 1.5) }, 1.5, src); E.popup(tgt.x, tgt.y - 46, '沉默', 'magic'); K.garenQ = null; }
  if (K.asheQ) { bonus += K.asheQ.dmg; }
  if (K.blitzE) { bonus += K.blitzE.dmg; E.applyCC(tgt, { airborne: K.blitzE.dur }, K.blitzE.dur, src); E.popup(tgt.x, tgt.y - 46, '击飞', 'magic'); K.blitzE = null; }
  if (K.yiE) { trueBonus += K.yiE.dmg + src.stats.bonusAd * 0.3; }
  // 装备 / 强化的 on-hit 由上层调用
  return { phys: bonus, trueDmg: trueBonus };
};

E.basicAttack = function (u, tgt) {
  if (!tgt || !tgt.alive) return false;
  if (!E.canAct(u) || u.cc.disarm > 0) return false;
  const range = (u.stats.range || 125) + u.r + tgt.r + (u.K.rangeBonus || 0);
  if (U.dist(u.x, u.y, tgt.x, tgt.y) > range) return false;
  u.K.attackAnimLock = 0.25;
  u.anim.attack = 0.28;
  u.facing = U.angle(u.x, u.y, tgt.x, tgt.y);
  u.K.attackReady = false;
  const ch = u.champKey ? DATA.champ(u.champKey) : null;
  const isCrit = Math.random() < (u.stats.crit || 0);
  const base = (u.stats.ad || 10) * (isCrit ? u.stats.critDmg : 1);
  const onHit = E.onHitEffects(u, tgt, isCrit);
  const payload = (t) => {
    // 命中回调
    if (u.kind === 'champ') {
      const c = DATA.champ(u.champKey);
      if (c && c.passive && c.passive.onBasicAttackHit) c.passive.onBasicAttackHit(u, t, base, isCrit);
      if (DATA.item) for (const id of u.items) { const it = DATA.item(id); if (it && it.passive && it.passive.hooks && it.passive.hooks.onBasicAttackHit) it.passive.hooks.onBasicAttackHit(u, t, base, isCrit); }
      if (DATA.augment) for (const id of u.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onBasicAttackHit) a.hooks.onBasicAttackHit(u, t, base, isCrit); }
      u.K.lastCombat = E.W.time;
    }
    const dealt = E.damage(u, t, { phys: base + onHit.phys, trueDmg: onHit.trueDmg, tags: ['basic'], crit: isCrit, canCrit: false, label: '普攻' });
    if (dealt > 0) { E.event(isCrit ? 'crit' : 'hit', { x: t.x, y: t.y, unit: t, src: u, amount: dealt, crit: isCrit }); if (u.isPlayer || t.isPlayer) AUDIO.play(isCrit ? 'crit' : 'hit'); }
    return dealt;
  };
  if (ch && ch.ranged) {
    E.spawnProjectile({
      x: u.x, y: u.y, tx: tgt.x, ty: tgt.y, speed: ch.projSpeed || 1100, team: u.team, src: u, radius: 12,
      visual: ch.projectile || 'bolt', color: (ch.colors && ch.colors.accent) || '#fff', homing: tgt, pierce: 1, isBasic: true,
      onHit(proj, hit) { payload(hit); return true; },
    });
  } else {
    payload(tgt);
    E.fx('hit', { x: tgt.x, y: tgt.y, r: 16, color: '#ffd9a0', dur: 0.18 });
  }
  return true;
};

/* ============================ 投射物 / 地面效果 ============================ */
E.spawnProjectile = function (o) {
  const p = Object.assign({
    id: E._id++, x: 0, y: 0, tx: 0, ty: 0, speed: 1000, team: 'blue', src: null, radius: 14, visual: 'bolt', color: '#fff',
    homing: null, pierce: 1, onHit: null, onArrive: null, maxDist: 1200, dist: 0, alive: true, isBasic: false, trail: [],
  }, o);
  const ang = U.angle(p.x, p.y, p.tx, p.ty);
  p.vx = Math.cos(ang) * p.speed; p.vy = Math.sin(ang) * p.speed;
  p.angle = ang;
  E.W.projectiles.push(p);
  E.event('cast', { x: p.x, y: p.y, src: p.src, slot: p.visual });
  return p;
};
E.spawnPet = function (owner, o) {
  const W = E.W;
  const p = makeUnit({
    kind: 'minion', team: owner.team, name: o.name || '宠物', icon: o.icon || '🐾',
    x: o.x != null ? o.x : owner.x + 40, y: o.y != null ? o.y : owner.y, r: o.size || 30,
    type: 'pet', pet: true, ownerId: owner.id, expiring: W.time + (o.duration || 20),
    stats: { hp: o.hp || 800, maxHp: o.hp || 800, ad: o.ad || 40, ap: o.ap || 0, armor: o.armor || 30, mr: o.mr || 30, as: o.as || 0.9, ms: o.ms || 350, range: o.range || 175, crit: 0, critDmg: 1.75, lifesteal: 0, haste: 0, armorPen: 0, armorPenPct: 0, magicPen: 0, magicPenPct: 0, spellvamp: 0, omnivamp: 0, tenacity: 0, dr: 0, dmgOut: 1, hpRegen: 0, manaRegen: 0, mana: 0, maxMana: 0, baseAd: o.ad || 40, baseAs: o.as || 0.9, baseMs: o.ms || 350 },
    color: o.color || '#ff7a2f', visionRadius: 900, burn: o.burn || null,
  });
  W.units.push(p);
  E.fx('explosion', { x: p.x, y: p.y, r: 90, color: o.color || '#ff7a2f', dur: 0.5 });
  return p;
};
E.groundArea = function (o) {
  const a = Object.assign({ id: E._id++, x: 0, y: 0, r: 200, team: 'blue', src: null, duration: 3, remain: o.duration || 3, interval: 0.25, acc: 0, tick: null, onEnd: null, visual: 'circle', color: '#8fe3ff', follow: null, vision: false }, o);
  a.remain = o.duration || 3;
  E.W.ground.push(a);
  return a;
};

/* ============================ 技能 / 召唤师技能 ============================ */
E.levelAbility = function (u, slot) {
  const ch = DATA.champ(u.champKey); if (!ch) return false;
  const st = u.abilities[slot], ab = ch.abilities[slot];
  if (!st || !ab) return false;
  if (u.skillPoints <= 0 || st.level >= ab.maxLevel) return false;
  const reqLevel = slot === 'r' ? [6, 11, 16][st.level] : (st.level === 0 ? 1 : 0);
  if (slot === 'r') { if (u.level < [6, 11, 16][st.level]) return false; }
  st.level++; u.skillPoints--;
  E.recalcStats(u);
  st.cd = 0;
  E.event('levelup', { unit: u, slot: slot, abilityLevel: st.level });
  if (u.isPlayer) AUDIO.play('levelup');
  return true;
};
E.autoLevel = function (u, upto) {
  const ch = DATA.champ(u.champKey); if (!ch) return;
  let guard = 0;
  while (u.skillPoints > 0 && guard++ < 32) {
    let slot = null;
    for (const s of ch.skillOrder) {
      const st = u.abilities[s], ab = ch.abilities[s];
      if (!st || !ab) continue;
      if (st.level >= ab.maxLevel) continue;
      if (s === 'r' && u.level < [6, 11, 16][st.level]) continue;
      const cur = ch.skillOrder.filter(x => x === s).length;
      if (st.level >= cur) continue;
      slot = s; break;
    }
    if (!slot) break;
    if (!E.levelAbility(u, slot)) break;
  }
};
E.castAbility = function (u, slot, x, y) {
  if (!u || !u.alive) return false;
  if (!E.canCast(u)) return false;
  const ch = DATA.champ(u.champKey); if (!ch) return false;
  const st = u.abilities[slot], ab = ch.abilities[slot];
  if (!st || !ab || st.level <= 0 || st.cd > 0) return false;
  // 二次施法（如泰隆 R 收回）
  if (u.K.recast && u.K.recast[slot] && E.W.time >= (u.K.recast[slot].from || 0) && ab.recast) {
    if (ab.recast(u, { x: x, y: y }, st.level)) {
      st.cd = Math.min(st.cd, st.cdMax); if (u.isPlayer) AUDIO.play('ability');
      E.event('cast', { unit: u, slot: slot, recast: true, x: u.x, y: u.y });
      return true;
    }
  }
  if (st.mana > u.mana) { if (u.isPlayer) E.popup(u.x, u.y - 60, '法力不足', 'miss'); return false; }
  const ok = ab.cast(u, { x: x, y: y }, st.level);
  if (ok === false) return false;
  u.mana -= st.mana;
  st.cd = st.cdMax;
  u.anim.cast = 0.22;
  if (ab.channel) u.status.channeling = ab.channel;
  if (u.status.stealth > 0 && !ab.keepStealth) E.removeBuff(u, 'talon_r_stealth');
  u.K.lastCombat = E.W.time;
  E.event('cast', { unit: u, slot: slot, x: u.x, y: u.y, ability: ab.name });
  const cp = DATA.champ(u.champKey);
  if (cp && cp.passive && cp.passive.onCast) cp.passive.onCast(u, slot);
  if (DATA.augment) for (const id of u.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onCast) a.hooks.onCast(u, slot); }
  if (DATA.item) for (const id of u.items) { const it = DATA.item(id); if (it && it.passive && it.passive.hooks && it.passive.hooks.onCast) it.passive.hooks.onCast(u, slot); }
  if (u.isPlayer) AUDIO.play('cast');
  return true;
};
E.castSummoner = function (u, key, x, y) {
  if (!u || !u.alive || !E.canCast(u)) return false;
  const sm = u.summoners[key]; if (!sm || sm.cd > 0) return false;
  const d = DATA.SUMMONERS[sm.key]; if (!d) return false;
  if (d.cast(u, { x: x, y: y }, sm) === false) return false;
  sm.cd = sm.cdMax;
  E.event('cast', { unit: u, slot: 'summoner', summoner: sm.key, x: u.x, y: u.y });
  if (u.isPlayer) AUDIO.play('cast');
  return true;
};
E.recall = function () { return { ok: false, msg: '海克斯大乱斗无法回城' }; };

/* ============================ 装备 / 强化 ============================ */
E.buyItem = function (u, id, slotIndex) {
  const it = DATA.item(id); if (!it) return { ok: false, msg: '未知装备' };
  if (u.items.indexOf(id) >= 0) return { ok: false, msg: '已拥有该装备' };
  if (u.items.length >= 6) return { ok: false, msg: '装备栏已满（6 格）' };
  const atShop = E.atFountain(u);
  if (u.alive && !atShop) return { ok: false, msg: '必须在泉水范围内或死亡时才能购买' };
  if (u.gold < it.cost) return { ok: false, msg: '金币不足' };
  u.gold -= it.cost; u.goldSpent = (u.goldSpent || 0) + it.cost;
  u.items.push(id);
  E.recalcStats(u);
  E.event('buy', { unit: u, item: id });
  if (u.isPlayer) { AUDIO.play('buy'); E.log('购买了 ' + it.name, 'system'); }
  return { ok: true, item: it };
};
E.sellItem = function (u, index) {
  const id = u.items[index]; if (!id) return { ok: false, msg: '没有该装备' };
  const it = DATA.item(id);
  const refund = Math.round(it.cost * CFG.SELL_REFUND);
  u.items.splice(index, 1);
  u.gold += refund;
  E.recalcStats(u);
  E.event('sell', { unit: u, item: id, refund: refund });
  return { ok: true, refund: refund, item: it };
};
E.atFountain = function (u) {
  const f = u.team === 'blue' ? E.W.map.blueFountain : E.W.map.redFountain;
  return U.dist(u.x, u.y, f.x, f.y) <= f.r;
};
E.checkAugmentOffer = function (u) {
  if (!u || u.kind !== 'champ') return;
  if (!E.W.mode.augmentsOn) return;
  const idx = CFG.AUGMENT_LEVELS.indexOf(u.level);
  if (idx < 0) return;
  const n = (u.K.augmentOffers || 0);
  if (n > idx) return;
  u.K.augmentOffers = n + 1;
  E.offerAugments(u, 3);
};
E.offerAugments = function (u, count) {
  const pool = DATA.rollAugments(count, u.augments, Math.random);
  u.augmentOffer = { choices: pool, rerolls: CFG.AUGMENT_REROLL, seq: (u.augmentOffer ? u.augmentOffer.seq + 1 : 1) };
  E.event('augmentOffer', { unit: u });
  if (u.isPlayer) AUDIO.play('augment');
};
E.pickAugment = function (u, id) {
  if (!u.augmentOffer) return false;
  const a = DATA.augment(id);
  if (!a || u.augmentOffer.choices.indexOf(id) < 0) return false;
  if (a.unique !== false && u.augments.indexOf(id) >= 0) return false;
  u.augments.push(id);
  u.augmentOffer = null;
  E.recalcStats(u);
  E.event('augment', { unit: u, id: id });
  if (u.isPlayer) { AUDIO.play('augment'); E.log('获得海克斯强化：' + a.name, 'system'); }
  return true;
};
E.rerollAugment = function (u) {
  if (!u.augmentOffer || u.augmentOffer.rerolls <= 0) return false;
  u.augmentOffer.rerolls--;
  const pool = DATA.rollAugments(3, u.augments.concat(u.augmentOffer.choices), Math.random);
  if (pool.length) u.augmentOffer.choices = pool;
  return true;
};

/* ============================ 单位创建 ============================ */
function makeUnit(o) {
  const u = Object.assign({
    id: E._id++, kind: 'minion', team: 'blue', name: '', shortName: '', champKey: null,
    x: 0, y: 0, r: 16, facing: 0, alive: true, dead: false, respawnIn: 0,
    level: 1, xp: 0, xpNext: 100, hp: 100, maxHp: 100, mana: 0, maxMana: 0,
    shields: [], stats: {}, base: {}, items: [], augments: [], gold: 0, goldEarned: 0,
    abilities: {}, summoners: {}, buffs: [], cc: { stun: 0, root: 0, silence: 0, slowPct: 0, slowT: 0, disarm: 0, airborne: 0 },
    cs: 0, kills: 0, deaths: 0, assists: 0, killStreak: 0, bounty: 0, skillPoints: 0,
    anim: { attack: 0, cast: 0, walkPhase: 0, moving: false, death: 0, flash: 0, levelUp: 0 },
    status: { stealth: 0, ghost: false, invuln: 0, channeling: 0, recall: 0, homeguard: 0, untargetable: 0 },
    visionRadius: 0, lastDamagedBy: null, recentDamage: [], K: {},
    isPlayer: false, isBot: false, pet: false,
  }, o);
  // 属性别名：让 data.items.js / data.champs.js 的钩子可以直接读写 unit.ad / unit.armor / bonusAd 等
  u.K.perm = u.K.perm || { ad: 0, haste: 0, asPct: 0, hp: 0, ap: 0, armor: 0, mr: 0 };
  const RO = ['ad', 'ap', 'armor', 'mr', 'as', 'ms', 'range', 'crit', 'critDmg', 'armorPen', 'lifesteal', 'spellvamp', 'omnivamp'];
  for (const k of RO) {
    Object.defineProperty(u, k, {
      configurable: true, enumerable: false,
      get() { return this.stats ? (this.stats[k] || 0) : 0; },
      set(v) { if (this.stats) this.stats[k] = v; },
    });
  }
  Object.defineProperty(u, 'bonusAd', { configurable: true, enumerable: false, get() { return this.K.perm.ad || 0; }, set(v) { this.K.perm.ad = v; } });
  Object.defineProperty(u, 'bonusHaste', { configurable: true, enumerable: false, get() { return this.K.perm.haste || 0; }, set(v) { this.K.perm.haste = v; } });
  Object.defineProperty(u, 'bonusAsPct', { configurable: true, enumerable: false, get() { return this.K.perm.asPct || 0; }, set(v) { this.K.perm.asPct = v; } });
  Object.defineProperty(u, 'apBonus', { configurable: true, enumerable: false, get() { return this.K.perm.apBonus || 0; }, set(v) { this.K.perm.apBonus = v; } });
  return u;
}
E.makeUnit = makeUnit;

E.spawnChampion = function (o) {
  const ch = DATA.champ(o.champKey);
  const u = makeUnit({
    kind: 'champ', champKey: o.champKey, name: o.name || ch.name, shortName: ch.shortName, title: ch.title,
    team: o.team, x: o.x, y: o.y, r: 24, facing: o.team === 'blue' ? 0 : Math.PI,
    isPlayer: !!o.isPlayer, isBot: !o.isPlayer,
    level: CFG.START.level, xp: 0, gold: CFG.START.gold, skillPoints: 0,
    visionRadius: CFG.VISION.champ,
    base: Object.assign({}, ch.base),
    stats: {}, items: [], augments: [], buffs: [],
  });
  u.name = o.name || ch.name;
  // 技能状态
  const order = ch.skillOrder;
  for (const slot in ch.abilities) {
    const ab = ch.abilities[slot];
    u.abilities[slot] = { slot: slot, key: ab.key, name: ab.name, icon: ab.icon, level: 0, maxLevel: ab.maxLevel, cd: 0, cdMax: ab.cd[0], mana: ab.cost[0], range: ab.range, desc: ab.desc };
  }
  // 初始：QW E 各 1 级（开局 3 级）
  u.abilities.q.level = 1; u.abilities.w.level = 1; u.abilities.e.level = 1;
  u.skillPoints = 0;
  // 召唤师技能
  const sms = o.summoners || (ch.bot && ch.bot.summoners) || ['flash', 'ignite'];
  u.summoners.d = { key: sms[0], name: DATA.SUMMONERS[sms[0]].name, icon: DATA.SUMMONERS[sms[0]].icon, cd: 0, cdMax: DATA.SUMMONERS[sms[0]].cd };
  u.summoners.f = { key: sms[1], name: DATA.SUMMONERS[sms[1]].name, icon: DATA.SUMMONERS[sms[1]].icon, cd: 0, cdMax: DATA.SUMMONERS[sms[1]].cd };
  E.recalcStats(u);
  u.hp = u.maxHp; u.mana = u.maxMana;
  u.K.hpDisplay = u.maxHp;
  E.W.units.push(u);
  E.event('spawn', { unit: u });
  return u;
};

E.spawnMinion = function (type, team, x, y, waveIndex, gameMinutes) {
  const d = DATA.MINIONS[type];
  const g = DATA.MINION_GROWTH;
  const mm = gameMinutes;
  const stats = {
    hp: d.hp + g.hp * mm, maxHp: d.hp + g.hp * mm, ad: d.ad + g.ad * mm, ap: 0,
    armor: d.armor + g.armor * mm, mr: d.mr + g.mr * mm, as: d.as, baseAs: d.as, ms: d.ms, baseMs: d.ms,
    range: d.range, crit: 0, critDmg: 1, lifesteal: 0, spellvamp: 0, omnivamp: 0, haste: 0,
    armorPen: 0, armorPenPct: 0, magicPen: 0, magicPenPct: 0, tenacity: 0, dr: 0, dmgOut: 1,
    hpRegen: 0, manaRegen: 0, mana: 0, maxMana: 0, baseAd: d.ad + g.ad * mm,
  };
  const u = makeUnit({
    kind: 'minion', team: team, name: d.name, type: type, x: x, y: y, r: d.r, facing: team === 'blue' ? 0 : Math.PI,
    hp: stats.maxHp, maxHp: stats.maxHp, mana: 0, maxMana: 0, stats: stats, level: 1,
    gold: d.gold, xp: d.xp, visionRadius: CFG.VISION.minion, color: d.color, shape: d.shape,
    projectile: d.projectile || null, projSpeed: d.projSpeed || 900, wave: waveIndex || 0,
    lane: { dir: team === 'blue' ? 1 : -1 },
  });
  E.W.units.push(u);
  return u;
};

E.spawnStructure = function (kind, team, x, y, tier) {
  const d = DATA.STRUCTURES[kind];
  const u = makeUnit({
    kind: kind, team: team, name: d.name, x: x, y: y, r: d.r, tier: tier || 0,
    hp: d.hp, maxHp: d.hp, mana: 0, maxMana: 0, level: 1, visionRadius: kind === 'tower' ? CFG.VISION.tower : CFG.VISION.structure,
    stats: {
      hp: d.hp, maxHp: d.hp, ad: d.ad, ap: 0, armor: d.armor, mr: d.mr, as: d.as, baseAs: d.as, ms: 0, baseMs: 0,
      range: d.range, crit: 0, critDmg: 1, lifesteal: 0, spellvamp: 0, omnivamp: 0, haste: 0, armorPen: 0, armorPenPct: 0,
      magicPen: 0, magicPenPct: 0, tenacity: 1, dr: 0, dmgOut: 1, hpRegen: 0, manaRegen: 0, mana: 0, maxMana: 0, baseAd: d.ad,
    },
    color: d.color, gold: d.gold, xp: d.xp,
  });
  E.W.units.push(u);
  return u;
};

E.spawnRelic = function (team, x, y, idx) {
  const u = makeUnit({ kind: 'relic', team: 'neutral', name: '治疗圣物', x: x, y: y, r: 22, hp: 1, maxHp: 1, visionRadius: 0, idx: idx });
  u.available = false;
  u.respawnAt = E.W.time + (idx === 0 ? CFG.RELIC.first : CFG.RELIC.second);
  u.K.initial = u.respawnAt;
  E.W.units.push(u);
  E.W.relics.push(u);
  return u;
};
E.spawnGate = function (pairId, team, x, y, exitX, exitY) {
  const u = makeUnit({ kind: 'gate', team: team, name: '海克斯传送门', x: x, y: y, r: 46, hp: 1, maxHp: 1, visionRadius: 700, pairId: pairId });
  u.exit = { x: exitX, y: exitY };
  u.cd = 0;
  E.W.units.push(u);
  E.W.gates.push(u);
  return u;
};

/* ============================ 世界初始化 ============================ */
E.init = function (opts) {
  opts = opts || {};
  const W = E.W = {
    dt: 0, time: 0, state: 'playing', winner: null, firstBlood: false, lastAce: -99,
    units: [], champs: [], minions: [], structures: [], projectiles: [], fx: [], popups: [], ground: [],
    relics: [], gates: [], timers: [], events: [],
    teams: { blue: { kills: 0, deaths: 0, towersDown: 0, inhibsDown: 0, structuresDown: 0 }, red: { kills: 0, deaths: 0, towersDown: 0, inhibsDown: 0, structuresDown: 0 } },
    score: { blue: 0, red: 0 },
    killfeed: [], announcer: { text: '', sub: '', t: -99, seq: 0 },
    camera: { x: 0, y: CFG.MAP.laneY, zoom: 1, locked: true, shake: 0 },
    player: null, pings: [],
    mode: { name: '海克斯大乱斗', augmentsOn: opts.augments !== false, hexgatesOn: true, winCondition: 'nexus' },
    map: buildMap(),
    wave: { index: 0, next: CFG.WAVE.first },
    test: { frames: 0, errors: [] },
    _visionCache: {},
  };
  E._id = 1;
  // 建筑
  const bx = [1550, 1150, 760], rx = [CFG.MAP.w - 1550, CFG.MAP.w - 1150, CFG.MAP.w - 760];
  W.structures.push(E.spawnStructure('tower', 'blue', bx[0], 700, 0));
  W.structures.push(E.spawnStructure('tower', 'blue', bx[1], 700, 1));
  W.structures.push(E.spawnStructure('tower', 'blue', bx[2], 700, 2));
  W.structures.push(E.spawnStructure('inhib', 'blue', 520, 700));
  W.structures.push(E.spawnStructure('nexus', 'blue', 250, 700));
  W.structures.push(E.spawnStructure('tower', 'red', rx[0], 700, 0));
  W.structures.push(E.spawnStructure('tower', 'red', rx[1], 700, 1));
  W.structures.push(E.spawnStructure('tower', 'red', rx[2], 700, 2));
  W.structures.push(E.spawnStructure('inhib', 'red', CFG.MAP.w - 520, 700));
  W.structures.push(E.spawnStructure('nexus', 'red', CFG.MAP.w - 250, 700));
  // 治疗圣物（每方 2 个，位于上下凹槽）
  E.spawnRelic('blue', 2130, 300, 0); E.spawnRelic('blue', 2130, 1100, 0);
  E.spawnRelic('red', 3470, 300, 1); E.spawnRelic('red', 3470, 1100, 1);
  // 海克斯传送门：蓝上 ↔ 红下，蓝下 ↔ 红上
  E.spawnGate(0, 'blue', 2320, 250, 3300, 1150);
  E.spawnGate(0, 'red', 3300, 1150, 2320, 250);
  E.spawnGate(1, 'blue', 2320, 1150, 3300, 250);
  E.spawnGate(1, 'red', 3300, 250, 2320, 1150);
  // 英雄
  const comps = [
    { team: 'blue', list: DATA.TEAM_COMP_BLUE, names: DATA.BOT_NAMES_BLUE, playerIndex: 0 },
    { team: 'red', list: DATA.TEAM_COMP_RED, names: DATA.BOT_NAMES_RED, playerIndex: -1 },
  ];
  for (const c of comps) {
    for (let i = 0; i < c.list.length; i++) {
      const isPlayer = i === c.playerIndex && c.team === 'blue';
      const f = c.team === 'blue' ? W.map.blueSpawn : W.map.redSpawn;
      const u = E.spawnChampion({
        champKey: c.list[i], team: c.team, isPlayer: isPlayer,
        x: f.x + (c.team === 'blue' ? 1 : -1) * (i * 46) + U.rand(-10, 10),
        y: f.y + (i - 2) * 52 + U.rand(-8, 8),
        name: c.names[i],
      });
      W.champs.push(u);
      if (isPlayer) {
        W.player = u;
        u.summoners.d = { key: 'flash', name: '闪现', icon: '✨', cd: 0, cdMax: DATA.SUMMONERS.flash.cd };
        u.summoners.f = { key: 'ignite', name: '引燃', icon: '🔥', cd: 0, cdMax: DATA.SUMMONERS.ignite.cd };
      }
      E.recalcStats(u);
      u.hp = u.maxHp; u.mana = u.maxMana;
    }
  }
  E.centerOn(W.player);
  // 开局 3 级 → 第一次海克斯强化（泉水内即可选择）
  for (const c of W.champs) E.checkAugmentOffer(c);
  E.log('海克斯大乱斗开始！摧毁敌方水晶枢纽即可获胜', 'system');
  E.announce('海克斯大乱斗', '摧毁敌方水晶枢纽 · 升级可获得海克斯强化');
  return W;
};

E.centerOn = function (u) { if (!u) return; E.W.camera.x = u.x; E.W.camera.y = u.y; };
E.setCamera = function (x, y, instant) {
  const c = E.W.camera;
  c.x = instant ? x : U.lerp(c.x, x, 0.25);
  c.y = instant ? y : U.lerp(c.y, y, 0.25);
};
E.ping = function (x, y, type, team) {
  E.W.pings.push({ x: x, y: y, type: type || 'alert', t: E.W.time, team: team || (E.W.player ? E.W.player.team : 'blue'), age: 0 });
  if (E.W.pings.length > 12) E.W.pings.shift();
  AUDIO.play('ping');
};

/* ============================ 逐帧更新（主逻辑） ============================ */
E.update = function (dt) {
  const W = E.W;
  if (W.state === 'ended') { updateVisuals(dt); return; }
  dt = Math.min(dt, 0.05);
  W.dt = dt; W.time += dt; W.test.frames++;
  W._visionCache = {};

  // 定时器
  for (let i = W.timers.length - 1; i >= 0; i--) {
    if (W.time >= W.timers[i].t) { const fn = W.timers[i].fn; W.timers.splice(i, 1); try { fn(); } catch (e) { W.test.errors.push('timer: ' + e.message); } }
  }

  (E.updateStructures || updateStructures)(dt);
  (E.updateWaves || updateWaves)(dt);
  (E.updateRelics || updateRelics)(dt);

  // 单位
  for (const u of W.units.slice()) {
    if (u.kind === 'gate' || u.kind === 'relic') continue;
    if (!u.alive) {
      if (u.kind === 'champ') {
        u.respawnIn -= dt;
        if (u.isBot && E.botShop) E.botShop(u); // 死亡期间可以购买装备
        if (u.respawnIn <= 0) E.respawnChamp(u);
      } else if (u.anim.death < 1) u.anim.death = Math.min(1, u.anim.death + dt * 0.6);
      continue;
    }
    // 状态计时
    u.cc.stun = Math.max(0, u.cc.stun - dt);
    u.cc.root = Math.max(0, u.cc.root - dt);
    u.cc.silence = Math.max(0, u.cc.silence - dt);
    u.cc.airborne = Math.max(0, u.cc.airborne - dt);
    u.cc.disarm = Math.max(0, u.cc.disarm - dt);
    u.cc.slowT = Math.max(0, u.cc.slowT - dt);
    if (u.cc.slowT <= 0) u.cc.slowPct = 0;
    u.status.invuln = Math.max(0, u.status.invuln - dt);
    u.status.channeling = Math.max(0, u.status.channeling - dt);
    u.status.untargetable = Math.max(0, u.status.untargetable - dt);
    u.status.homeguard = Math.max(0, u.status.homeguard - dt);
    u.anim.attack = Math.max(0, u.anim.attack - dt);
    u.anim.cast = Math.max(0, u.anim.cast - dt);
    u.anim.flash = Math.max(0, u.anim.flash - dt);
    u.anim.levelUp = Math.max(0, u.anim.levelUp - dt);
    u.status.stealth = 0;
    for (const b of u.buffs) if (b.stealth) u.status.stealth = Math.max(u.status.stealth, b.remain);
    // buff
    for (let i = u.buffs.length - 1; i >= 0; i--) {
      const b = u.buffs[i];
      b.remain -= dt; b.age += dt;
      if (b.dot) {
        b.dot.acc = (b.dot.acc || 0) + dt;
        if (b.dot.acc >= b.dot.interval) {
          b.dot.acc -= b.dot.interval;
          const dur = b.duration || 1;
          const totalDot = b.dot.amount != null ? b.dot.amount : (b.dot.pctMaxHp ? u.maxHp * b.dot.pctMaxHp * dur : 0);
          const per = totalDot * (b.dot.interval / dur);
          const dt2 = b.dot.type === 'magic' ? 'magic' : (b.dot.type === 'true' ? 'trueDmg' : 'phys');
          if (b.dot.src && b.dot.src.alive) E.damage(b.dot.src, u, { [dt2]: per, tags: ['dot'], fromAugment: true, label: b.name });
          else { u.hp -= per; if (u.hp <= 0) E.kill(u, null); }
        }
      }
      if (b.onTick) { try { b.onTick(u, dt, b); } catch (e) { W.test.errors.push('buff: ' + e.message); } }
      if (b.remain <= 0) { if (b.onExpire) b.onExpire(u, b); u.buffs.splice(i, 1); E.recalcStats(u); }
    }
    // 护盾过期
    if (u.shields.length) u.shields = u.shields.filter(s => s.expire > W.time);
    // 技能冷却
    for (const s in u.abilities) { const st = u.abilities[s]; if (st.cd > 0) st.cd = Math.max(0, st.cd - dt); }
    for (const s in u.summoners) { const sm = u.summoners[s]; if (sm.cd > 0) sm.cd = Math.max(0, sm.cd - dt); }
    // 泉水和回复
    (E.regen || regen)(u, dt);
    // 移动 / 位移
    (E.updateMovement || updateMovement)(u, dt);
    // 攻击计时
    u.K.attackCd = (u.K.attackCd || 0) - dt;
    // 被动 / 装备 / 强化 tick
    (E.champTick || champTick)(u, dt);
    // AI
    if (u.kind === 'champ' && u.isBot && u.alive) (E.aiChamp || aiChamp)(u, dt);
    else if (u.kind === 'minion') (E.aiMinion || aiMinion)(u, dt);
    else if (u.kind === 'tower') (E.aiTower || aiTower)(u, dt);
    // 死亡检查
    if (u.hp <= 0 && u.alive) E.kill(u, u.lastDamagedBy);
  }
  separate(dt);
  updateProjectiles(dt);
  updateGround(dt);
  updateVisuals(dt);
  (E.checkGameEnd || checkGameEnd)();
};

function regen(u, dt) {
  const W = E.W;
  // 泉水
  const f = u.team === 'blue' ? W.map.blueFountain : W.map.redFountain;
  if (u.kind === 'champ' && u.team !== 'neutral' && U.dist(u.x, u.y, f.x, f.y) <= f.r) {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * CFG.FOUNTAIN.regenHp * dt * 4);
    u.mana = Math.min(u.maxMana, u.mana + u.maxMana * CFG.FOUNTAIN.regenMana * dt * 4);
  } else if (u.kind === 'champ') {
    if (W.time - (u.K.lastHurt || -99) > 6) u.hp = Math.min(u.maxHp, u.hp + u.stats.hpRegen * dt);
    u.mana = Math.min(u.maxMana, u.mana + u.stats.manaRegen * dt);
  }
}

function champTick(u, dt) {
  if (u.kind !== 'champ') return;
  const W = E.W;
  const K = u.K;
  // 家园区 / 隐身
  if (u.status.stealth > 0 && (W.time - (K.lastCombat || -99) < 0.4)) { /* 攻击会脱离隐身，由 cast/attack 处理 */ }
  // 金币
  u.gold += CFG.GOLD.passive * dt;
  u.K.goldTimer = (u.K.goldTimer || 0) + dt;
  if (u.K.goldTimer >= 1) { u.K.goldTimer -= 1; u.goldEarned = (u.goldEarned || 0) + Math.round(CFG.GOLD.passive); }
  // 被动
  const ch = DATA.champ(u.champKey);
  if (ch && ch.passive && ch.passive.onTick) { try { ch.passive.onTick(u, dt); } catch (e) { W.test.errors.push('passive: ' + e.message); } }
  if (DATA.item) for (const id of u.items) { const it = DATA.item(id); if (it && it.passive && it.passive.hooks && it.passive.hooks.onTick) { try { it.passive.hooks.onTick(u, dt); } catch (e) { W.test.errors.push('item: ' + e.message); } } }
  if (DATA.augment) for (const id of u.augments) { const a = DATA.augment(id); if (a && a.hooks && a.hooks.onTick) { try { a.hooks.onTick(u, dt); } catch (e) { W.test.errors.push('aug: ' + e.message); } } }
  // 海克斯传送门
  const gate = W.gates.find(g => g.team === u.team && U.dist(u.x, u.y, g.x, g.y) < 60);
  if (gate && !K.gate && W.time > (K.gateLock || 0) && gate.cd <= W.time && gate.exit) {
    K.gate = { phase: 'channel', t: 0, from: gate, to: gate.exit, anim: 0 };
  }
  if (K.gate) {
    const g = K.gate;
    E.stop(u);
    g.t += dt;
    if (g.phase === 'channel' && g.t >= CFG.HEXGATE.channel) {
      g.phase = 'travel'; g.t = 0;
      u.status.untargetable = CFG.HEXGATE.travel;
      g.from.cd = W.time + CFG.HEXGATE.cooldown;
      E.fx('gate', { x: u.x, y: u.y, r: 60, color: '#8fe3ff', dur: 0.6 });
      AUDIO.play('gate');
    } else if (g.phase === 'travel') {
      const k = U.clamp01(g.t / CFG.HEXGATE.travel);
      u.x = U.lerp(g.from.x, g.to.x, k); u.y = U.lerp(g.from.y, g.to.y, k);
      if (k >= 1) {
        const spot = E.nearestWalkable(g.to.x, g.to.y + (u.team === 'blue' ? 60 : -60), u.r);
        u.x = spot.x; u.y = spot.y;
        u.status.homeguard = 2.5;
        E.applyBuff(u, DATA.buff({ id: 'gate_boost', name: '传送加速', icon: '🌀', duration: 2.5, mods: { msPct: 0.25 } }));
        K.gate = null;
        E.fx('ring', { x: u.x, y: u.y, r: 90, color: '#8fe3ff', dur: 0.5 });
      }
    }
  }
  if (K.recast) for (const s in K.recast) { if (K.recast[s] && W.time > K.recast[s].until) K.recast[s] = null; }
}

function updateMovement(u, dt) {
  const W = E.W;
  u.K.moving = false;
  // 位移
  if (u.K.dash) {
    const d = u.K.dash;
    d.t += dt;
    const k = U.clamp01(d.t / d.dur);
    const nx = U.lerp(d.x0, d.x, U.smooth(0, 1, k));
    const ny = U.lerp(d.y0, d.y, U.smooth(0, 1, k));
    if (d.passWall) { u.x = nx; u.y = ny; }
    else if (E.walkable(nx, ny, u.r)) { u.x = nx; u.y = ny; }
    u.K.moving = true;
    if (d.onUpdate) d.onUpdate(u, k);
    if (k >= 1) { u.K.dash = null; if (d.onEnd) d.onEnd(u); }
    return;
  }
  if (!E.canMove(u)) return;
  if (u.K.order) {
    const o = u.K.order;
    if (o.type === 'move') { if (steer(u, o.x, o.y, dt)) u.K.order = null; }
    else if (o.type === 'attack') {
      const t = o.target;
      if (!t || !t.alive) { u.K.order = null; u.K.attackTarget = null; }
      else {
        const range = (u.stats.range || 125) + u.r + t.r;
        const dist = U.dist(u.x, u.y, t.x, t.y);
        if (dist > range) steer(u, t.x, t.y, dt);
        else { if (u.K.attackCd <= 0) { if (E.basicAttack(u, t)) u.K.attackCd = 1 / (u.stats.as || 0.6); } }
      }
    } else if (o.type === 'attackmove') {
      const near = E.hit(u.x, u.y, (u.stats.range || 125) + 160, u, { team: 'enemy', max: 1, nearest: { x: u.x, y: u.y } });
      if (near.length) { if (u.K.attackCd <= 0) { if (E.basicAttack(u, near[0])) u.K.attackCd = 1 / (u.stats.as || 0.6); } steer(u, near[0].x, near[0].y, dt); }
      else if (steer(u, o.x, o.y, dt)) u.K.order = null;
    }
  } else if (u.K.attackTarget && u.K.attackTarget.alive) {
    const t = u.K.attackTarget;
    const range = (u.stats.range || 125) + u.r + t.r;
    const dist = U.dist(u.x, u.y, t.x, t.y);
    if (dist > range) steer(u, t.x, t.y, dt);
    else if (u.K.attackCd <= 0) { if (E.basicAttack(u, t)) u.K.attackCd = 1 / (u.stats.as || 0.6); }
  }
  if (u.K.moving) u.anim.walkPhase += dt * 9;
  u.anim.moving = u.K.moving;
}

function updateProjectiles(dt) {
  const W = E.W;
  for (let i = W.projectiles.length - 1; i >= 0; i--) {
    const p = W.projectiles[i];
    let tx = p.tx, ty = p.ty;
    if (p.homing && p.homing.alive) { tx = p.homing.x; ty = p.homing.y; }
    const ang = U.angle(p.x, p.y, tx, ty);
    const step = p.speed * dt;
    const nx = p.x + Math.cos(ang) * step, ny = p.y + Math.sin(ang) * step;
    const travelled = U.dist(p.x, p.y, nx, ny);
    p.angle = ang;
    p.x = nx; p.y = ny; p.dist += travelled;
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 6) p.trail.shift();
    // 命中判定
    const hitList = W.units.filter(u => u.alive && u.team !== p.team && u.kind !== 'relic' && u.kind !== 'gate' &&
      (!p.isBasic || u.kind !== 'minion' || true) &&
      U.dist2(u.x, u.y, p.x, p.y) <= (p.radius + u.r) * (p.radius + u.r));
    let consumed = false;
    for (const h of hitList) {
      if (p.isBasic && p.homing && h !== p.homing) continue;
      if (p.onHit) { const res = p.onHit(p, h); if (res) { p.pierce--; consumed = true; } }
      if (p.pierce <= 0) break;
    }
    if (consumed && p.pierce <= 0) { W.projectiles.splice(i, 1); if (p.onArrive) p.onArrive(p); continue; }
    if (p.homing && (!p.homing.alive || U.dist2(p.x, p.y, p.homing.x, p.homing.y) < (p.radius + p.homing.r) * (p.radius + p.homing.r))) {
      W.projectiles.splice(i, 1); if (p.onArrive) p.onArrive(p); continue;
    }
    if (p.dist >= p.maxDist || p.x < 0 || p.y < 0 || p.x > W.map.w || p.y > W.map.h || E.hitWall(p.x, p.y)) {
      W.projectiles.splice(i, 1); if (p.onArrive) p.onArrive(p); continue;
    }
  }
}
E.hitWall = function (x, y) {
  for (const w of E.W.map.walls) if (!w.deco && x > w.x && y > w.y && x < w.x + w.w && y < w.y + w.h) return true;
  return false;
};

function updateGround(dt) {
  const W = E.W;
  for (let i = W.ground.length - 1; i >= 0; i--) {
    const a = W.ground[i];
    a.remain -= dt;
    if (a.follow && a.follow.alive) { a.x = a.follow.x; a.y = a.follow.y; }
    a.acc += dt;
    if (a.tick && a.acc >= (a.interval || 0.25)) {
      a.acc = 0;
      const list = E.hit(a.x, a.y, a.r, a.src || { team: a.team }, { team: 'enemy' });
      for (const t of list) { try { a.tick(t, a); } catch (e) { W.test.errors.push('ground: ' + e.message); } }
    }
    if (a.remain <= 0) {
      if (a.onEnd) { try { a.onEnd(a); } catch (e) { W.test.errors.push('groundEnd: ' + e.message); } }
      W.ground.splice(i, 1);
    }
  }
}

function updateVisuals(dt) {
  const W = E.W;
  for (let i = W.fx.length - 1; i >= 0; i--) { const f = W.fx[i]; f.age += dt; if (f.age >= f.dur) W.fx.splice(i, 1); }
  for (let i = W.popups.length - 1; i >= 0; i--) {
    const p = W.popups[i]; p.age += dt;
    p.y += p.vy * dt; p.x += p.vx * dt; p.vy += 52 * dt;
    if (p.age >= p.dur) W.popups.splice(i, 1);
  }
  for (let i = W.pings.length - 1; i >= 0; i--) { const p = W.pings[i]; p.age += dt; if (p.age > 2.2) W.pings.splice(i, 1); }
  if (W.camera.shake > 0) W.camera.shake = Math.max(0, W.camera.shake - dt * 2.4);
  // 受伤白条回落
  for (const u of W.champs) {
    if (u.K.hpDisplayT && W.time - u.K.hpDisplayT > 0.4) u.K.hpDisplay = Math.max(u.hp, (u.K.hpDisplay || u.hp) - u.maxHp * 0.35 * dt);
    if (!u.K.hpDisplayT || u.K.hpDisplay < u.hp) u.K.hpDisplay = u.hp;
    // 合并后的持续伤害飘字
    if (u.K.dotAcc > 1 && W.time >= (u.K.dotAccT || 0) + 0.45) {
      u.K.dotAccT = W.time;
      E.popup(u.x, u.y - 34, Math.round(u.K.dotAcc), 'magic');
      u.K.dotAcc = 0;
    }
  }
}

function checkGameEnd() {
  const W = E.W;
  if (W.state === 'ended') return;
  if (W.time > CFG.GAME.timeLimit) {
    W.state = 'ended';
    W.winner = W.score.blue >= W.score.red ? 'blue' : 'red';
    E.announce(W.winner === 'blue' ? '胜利' : '失败', '时间到 · 比分判定');
    E.event('end', { winner: W.winner });
  }
}

E.endFrame = function () { E.W.events.length = 0; };

/* 把内部函数暴露到 E 上，供上层（engine3/engine4）包装替换 */
E.updateMovement = updateMovement;
E.regen = regen;
E.champTick = champTick;
E.updateStructures = updateStructures;
E.updateRelics = updateRelics;
E.checkGameEnd = checkGameEnd;
E.updateProjectiles = updateProjectiles;
E.updateGround = updateGround;
E.updateVisuals = updateVisuals;
E.separate = separate;
E.internal = { updateMovement: updateMovement, regen: regen, champTick: champTick, updateStructures: updateStructures, updateWaves: updateWaves, updateRelics: updateRelics, checkGameEnd: checkGameEnd, steer: steer, updateProjectiles: updateProjectiles, updateGround: updateGround, updateVisuals: updateVisuals };

E.respawnChamp = function (u) {
  const W = E.W;
  const f = u.team === 'blue' ? W.map.blueSpawn : W.map.redSpawn;
  u.alive = true; u.dead = false; u.hp = u.maxHp; u.mana = u.maxMana;
  u.shields = []; u.buffs = []; u.cc = { stun: 0, root: 0, silence: 0, slowPct: 0, slowT: 0, disarm: 0, airborne: 0 };
  u.x = f.x + U.rand(-40, 40); u.y = f.y + U.rand(-60, 60);
  u.anim.death = 0; u.respawnIn = 0; u.K.dash = null; u.K.order = null; u.K.attackTarget = null;
  u.status.homeguard = CFG.HOME_GUARD.duration;
  u.status.stealth = 0; u.status.untargetable = 0; u.status.invuln = 0;
  E.applyBuff(u, DATA.buff({ id: 'homeguard', name: '家园守卫', icon: '🏠', duration: CFG.HOME_GUARD.duration, mods: { msPct: CFG.HOME_GUARD.msPct } }));
  E.recalcStats(u);
  if (u.isPlayer) { E.centerOn(u); AUDIO.play('respawn'); }
  E.event('respawn', { unit: u });
};

/* ============================ 建筑 / 兵线 / 圣物 ============================ */
function updateStructures(dt) {
  const W = E.W;
  for (const u of W.structures) {
    if (!u.alive) {
      if (u.kind === 'inhib' && u.respawnAt && W.time >= u.respawnAt) {
        u.alive = true; u.dead = false; u.hp = u.maxHp; u.anim.death = 0; u.respawnAt = null;
        W.teams[u.team].inhibsDown = Math.max(0, W.teams[u.team].inhibsDown - 1);
        E.announce('召唤水晶重生', (u.team === 'blue' ? '蓝色方' : '红色方') + '水晶已重建');
        E.fx('explosion', { x: u.x, y: u.y, r: 160, color: '#7bd3ff', dur: 0.8 });
      }
      continue;
    }
    if (u.kind === 'nexus') { u.stats.dr = 0; continue; }
  }
}

function updateWaves(dt) {
  const W = E.W;
  if (W.time < W.wave.next) return;
  const minutes = W.time / 60;
  const interval = Math.max(CFG.WAVE.minInterval, CFG.WAVE.interval - minutes * CFG.WAVE.shrinkPerMin);
  W.wave.next = W.time + interval;
  W.wave.index++;
  for (const team of ['blue', 'red']) {
    const base = team === 'blue' ? W.map.blueBaseEdge : W.map.redBaseEdge;
    const dir = team === 'blue' ? 1 : -1;
    const count = { melee: CFG.WAVE.melee, caster: CFG.WAVE.caster };
    if (W.wave.index % CFG.WAVE.siegeEvery === 0) count.siege = 1;
    const enemyTeam = team === 'blue' ? 'red' : 'blue';
    const enemyInhibDown = W.structures.some(s => s.kind === 'inhib' && s.team === enemyTeam && !s.alive);
    if (enemyInhibDown) count.super = 2;
    let i = 0;
    for (const type in count) {
      for (let k = 0; k < count[type]; k++) {
        const x = base + dir * (i * 34);
        const y = CFG.MAP.laneY + ((i % 2) ? 28 : -28) + U.rand(-10, 10);
        E.spawnMinion(type, team, x, y, W.wave.index, minutes);
        i++;
      }
    }
    E.event('wave', { team: team, index: W.wave.index });
  }
}

function updateRelics(dt) {
  const W = E.W;
  for (const r of W.relics) {
    if (!r.available) {
      if (W.time >= r.respawnAt) { r.available = true; E.fx('ring', { x: r.x, y: r.y, r: 60, color: '#7dffb0', dur: 0.6 }); }
      continue;
    }
    for (const u of W.champs) {
      if (!u.alive) continue;
      if (U.dist(u.x, u.y, r.x, r.y) < 46 + u.r) {
        r.available = false; r.respawnAt = W.time + CFG.RELIC.respawn;
        const healHp = (u.maxHp - u.hp) * CFG.RELIC.healPct, healMp = (u.maxMana - u.mana) * CFG.RELIC.healPct;
        u.hp = Math.min(u.maxHp, u.hp + healHp); u.mana = Math.min(u.maxMana, u.mana + healMp);
        E.popup(u.x, u.y - 40, '圣物 +' + Math.round(healHp), 'heal');
        E.fx('heal', { x: u.x, y: u.y, r: 70, color: '#7dffb0', dur: 0.6 });
        AUDIO.play('relic');
        E.event('relic', { unit: u, x: r.x, y: r.y });
        E.after(CFG.RELIC.delay, () => {
          E.fx('ring', { x: r.x, y: r.y, r: CFG.RELIC.areaRadius, color: '#7dffb0', dur: 0.7 });
          for (const a of W.champs) {
            if (!a.alive) continue;
            if (U.dist(a.x, a.y, r.x, r.y) > CFG.RELIC.areaRadius) continue;
            const hh = (a.maxHp - a.hp) * CFG.RELIC.areaPct, hm = (a.maxMana - a.mana) * CFG.RELIC.areaPct;
            a.hp = Math.min(a.maxHp, a.hp + hh); a.mana = Math.min(a.maxMana, a.mana + hm);
            E.fx('heal', { x: a.x, y: a.y, r: 50, color: '#7dffb0', dur: 0.5 });
            E.popup(a.x, a.y - 40, '圣物祝福 +' + Math.round(hh), 'heal');
          }
        });
        break;
      }
    }
  }
}
