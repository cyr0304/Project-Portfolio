/* engine2.js — 野区系统：野怪营地 / 红蓝 BUFF / 史诗野怪（元素龙·男爵·先锋）/ 植物 / 守卫 / 团队增益
 * 依赖 core.js(U,CFG)、data.champs.js(DATA)、engine.js(E)
 */
'use strict';

/* ============================ 野怪与史诗数据 ============================ */
const MON = (typeof window !== 'undefined' && window.DATA) || (globalThis.DATA = globalThis.DATA || {});
MON.MONSTERS = {
  red_buff: {
    name: '红霸符', hp: 2300, hpG: 130, ad: 42, adG: 2, armor: 30, mr: 30, as: 0.6, ms: 330, range: 220, r: 34,
    gold: 80, xp: 180, respawn: 300, aggro: 500, leash: 700, buffId: 'red_buff',
    color: '#c0392b', icon: '🦀',
    buff: { id: 'red_buff', name: '红霸符', icon: '🔥', duration: 120, mods: { hpRegen: 12 }, desc: '普攻附带灼烧与减速' },
  },
  blue_buff: {
    name: '蓝霸符', hp: 2300, hpG: 130, ad: 40, adG: 2, armor: 30, mr: 30, as: 0.6, ms: 330, range: 220, r: 34,
    gold: 80, xp: 180, respawn: 300, aggro: 500, leash: 700, buffId: 'blue_buff',
    color: '#2e7dd1', icon: '🔵',
    buff: { id: 'blue_buff', name: '蓝霸符', icon: '🔷', duration: 120, mods: { haste: 20, manaRegen: 20 }, desc: '技能急速与法力回复提升' },
  },
  gromp: {
    name: '魔沼蛙', hp: 1800, hpG: 100, ad: 38, adG: 1.6, armor: 20, mr: 20, as: 0.6, ms: 330, range: 250, r: 32,
    gold: 80, xp: 150, respawn: 135, aggro: 500, leash: 700, color: '#4caf50', icon: '🐸',
  },
  wolves: {
    name: '暗影狼', hp: 1300, hpG: 80, ad: 30, adG: 1.4, armor: 20, mr: 20, as: 0.7, ms: 350, range: 200, r: 26,
    gold: 55, xp: 110, respawn: 135, aggro: 500, leash: 700, color: '#7e8ba3', icon: '🐺',
    minors: { count: 2, hp: 380, ad: 14, gold: 12, xp: 20 },
  },
  raptors: {
    name: '锋喙鸟', hp: 1000, hpG: 60, ad: 26, adG: 1.2, armor: 15, mr: 15, as: 0.8, ms: 350, range: 200, r: 24,
    gold: 50, xp: 100, respawn: 135, aggro: 500, leash: 700, color: '#e08b3c', icon: '🐦',
    minors: { count: 4, hp: 250, ad: 9, gold: 8, xp: 12 },
  },
  krugs: {
    name: '石甲虫', hp: 1400, hpG: 90, ad: 32, adG: 1.4, armor: 25, mr: 25, as: 0.55, ms: 300, range: 200, r: 28,
    gold: 70, xp: 130, respawn: 135, aggro: 500, leash: 700, color: '#a1887f', icon: '🪨',
    minors: { count: 2, hp: 500, ad: 16, gold: 15, xp: 25 },
  },
  scuttle: {
    name: '迅捷蟹', hp: 1000, hpG: 0, ad: 0, adG: 0, armor: 20, mr: 20, as: 0, ms: 220, range: 0, r: 26,
    gold: 55, xp: 80, respawn: 150, aggro: 0, leash: 900, color: '#7fd4ff', icon: '🦀', shrine: true, flees: true,
  },
};
MON.EPICS = {
  dragon: {
    name: '元素龙', hp: 5500, hpG: 320, ad: 100, adG: 6, armor: 35, mr: 35, as: 0.6, ms: 280, range: 320, r: 60,
    gold: 150, xp: 300, firstSpawn: 300, respawn: 300, aggro: 900, leash: 1400, color: '#ff7a2f', icon: '🐉',
    types: ['infernal', 'ocean', 'cloud', 'mountain', 'hextech', 'chemtech'],
  },
  herald: {
    name: '峡谷先锋', hp: 6500, hpG: 0, ad: 120, adG: 0, armor: 40, mr: 40, as: 0.5, ms: 260, range: 300, r: 56,
    gold: 100, xp: 250, firstSpawn: 480, respawn: 0, once: true, aggro: 900, leash: 1400, color: '#b39ddb', icon: '👁',
  },
  baron: {
    name: '纳什男爵', hp: 9000, hpG: 0, ad: 200, adG: 0, armor: 50, mr: 50, as: 0.7, ms: 0, range: 500, r: 72,
    gold: 300, xp: 800, firstSpawn: 1200, respawn: 360, aggro: 1000, leash: 1600, color: '#9c27b0', icon: '🦑',
  },
};
MON.DRAGON_BUFFS = {
  infernal: { name: '炼狱亚龙', desc: '每层提供 4% 攻击力与法术强度', stats: { adPct: 0.04, apPct: 0.04 } },
  ocean: { name: '海洋亚龙', desc: '每层提供 2.5% 已损生命回复', stats: { hpRegenPct: 0.025 } },
  cloud: { name: '云端亚龙', desc: '每层提供 3.5% 移动速度', stats: { msPct: 0.035 } },
  mountain: { name: '山脉亚龙', desc: '每层提供 5% 护甲与魔抗', stats: { armorPct: 0.05, mrPct: 0.05 } },
  hextech: { name: '海克斯亚龙', desc: '每层提供 5 技能急速与 5% 攻速', stats: { haste: 5, asPct: 0.05 } },
  chemtech: { name: '炼金亚龙', desc: '每层提供 4% 韧性与 3% 生命偷取', stats: { tenacity: 0.04, lifesteal: 0.03 } },
};
MON.DRAGON_SOULS = {
  infernal: { name: '炼狱龙魂', desc: '额外获得 12% 攻击力与法术强度', stats: { adPct: 0.12, apPct: 0.12 }, extra: 'dragon_soul_infernal' },
  ocean: { name: '海洋龙魂', desc: '造成伤害时回复生命', extra: 'dragon_soul_ocean' },
  cloud: { name: '云端龙魂', desc: '额外获得 12% 移动速度', stats: { msPct: 0.12 } },
  mountain: { name: '山脉龙魂', desc: '获得 15% 护甲与魔抗', stats: { armorPct: 0.15, mrPct: 0.15 } },
  hextech: { name: '海克斯龙魂', desc: '额外获得 20 技能急速', stats: { haste: 20 } },
  chemtech: { name: '炼金龙魂', desc: '获得 10% 全能吸血', stats: { omnivamp: 0.1 } },
};
MON.PLANTS = {
  blast_cone: { name: '爆破锥', icon: '🌵', color: '#aed581', respawn: 150, radius: 90, desc: '把靠近的单位弹开' },
  scrying_bloom: { name: '探照花', icon: '🌸', color: '#7fd4ff', respawn: 120, radius: 90, desc: '揭示一片区域' },
  honeyfruit: { name: '蜜糖果实', icon: '🍯', color: '#ffb74d', respawn: 120, radius: 90, desc: '拾取回复生命与法力' },
};

/* ============================ 营地 ============================ */
E.initJungle = function (W) {
  const map = (W.map && W.map.data) ? W.map.data : W.map;
  const off = (W.mode && W.mode.official) || null;
  const offEpics = (off && off.epics) || null;
  W.objectives = W.objectives || {};
  W.objectives.camps = (map.camps || []).map(c => ({
    id: c.id, kind: c.kind, side: c.side, x: c.x, y: c.y, respawn: c.respawn || 135,
    alive: false, respawnAt: 0, aliveSince: 0, monsters: [], killed: 0,
  }));
  W.objectives.epics = (map.epics || []).map(e => {
    const od = offEpics && offEpics[e.id];
    return {
      id: e.id, x: e.x, y: e.y,
      firstSpawn: (od && (od.first != null ? od.first : od.spawn)) || e.firstSpawn || 300,
      respawn: (od && od.respawn != null ? od.respawn : e.respawn) || 0,
      alive: false, respawnAt: 0, killed: 0, nextType: null, unit: null, once: !!(od && od.spawnsOnce) || !!e.once,
    };
  });
  W.objectives.dragon = { types: [], stacks: { blue: 0, red: 0 }, nextType: null };
  // 地图数据可能只声明了部分史诗野怪（官方峡谷有 龙/先锋/男爵 三个）：缺哪个就按男爵坑补一个
  {
    const have = {};
    for (const e of W.objectives.epics) have[e.id] = true;
    const pitOf = (id) => (map.epics || []).find(x => x.id === id) || null;
    const baronPit = pitOf('baron');
    if (!have.herald && baronPit) {
      const od = offEpics && offEpics.herald;
      W.objectives.epics.push({
        id: 'herald', x: baronPit.x, y: baronPit.y,
        firstSpawn: (od && od.first) || 900, respawn: 0,
        alive: false, respawnAt: 0, killed: 0, nextType: null, unit: null, once: true,
      });
    }
  }
  W.teamBuffs = { blue: { dragons: {}, soul: null, baronUntil: 0, empowerMinionsUntil: 0 }, red: { dragons: {}, soul: null, baronUntil: 0, empowerMinionsUntil: 0 } };
  W.plants = (map.plants || []).map(p => ({ kind: p.kind, x: p.x, y: p.y, available: true, respawnAt: 0, respawn: (MON.PLANTS[p.kind] || {}).respawn || 120 }));
  // 首次刷新时间
  for (const c of W.objectives.camps) c.respawnAt = (c.kind === 'scuttle' ? 210 : 105);
  // 元素龙的属性轮换（官方为随机，这里用固定轮换保证可复现性）
  const types = MON.EPICS.dragon.types.slice();
  W.objectives.dragon.nextType = types[Math.floor(Math.random() * types.length)];
};

E.spawnCampMonsters = function (camp) {
  const d = MON.MONSTERS[camp.kind];
  if (!d) return;
  const mins = W0();
  const minutes = E.W.time / 60;
  const mk = (x, y, hp, ad, gold, xp, isMain, r) => {
    const u = E.makeUnit({
      kind: 'monster', team: 'neutral', name: d.name, monsterKind: camp.kind, campId: camp.id,
      x: x, y: y, r: r || d.r, hp: hp, maxHp: hp, level: Math.max(1, Math.round(minutes)),
      gold: gold, xp: xp, visionRadius: 0, color: d.color, icon: d.icon,
      facing: U.rand(0, 6.28), homeX: camp.x, homeY: camp.y, isBuff: !!d.buffId, main: !!isMain,
      aggroRange: d.aggro, leash: d.leash, flee: !!d.flees, shrine: !!d.shrine,
      stats: {
        hp: hp, maxHp: hp, ad: ad, ap: 0, armor: d.armor, mr: d.mr, as: d.as, baseAs: d.as, ms: d.ms, baseMs: d.ms,
        range: d.range, crit: 0, critDmg: 1, lifesteal: 0, spellvamp: 0, omnivamp: 0, haste: 0, armorPen: 0,
        armorPenPct: 0, magicPen: 0, magicPenPct: 0, tenacity: 1, dr: 0, dmgOut: 1, hpRegen: 0, manaRegen: 0, mana: 0, maxMana: 0, baseAd: ad,
      },
    });
    E.W.units.push(u);
    camp.monsters.push(u);
    return u;
  };
  const scale = 1 + minutes * 0.06;
  mk(camp.x, camp.y, Math.round(d.hp * scale), Math.round(d.ad * scale), d.gold, d.xp, true);
  if (d.minors) {
    for (let i = 0; i < d.minors.count; i++) {
      const a = (i / d.minors.count) * U.TAU;
      mk(camp.x + Math.cos(a) * 70, camp.y + Math.sin(a) * 70, Math.round(d.minors.hp * scale), Math.round(d.minors.ad * scale), d.minors.gold, d.minors.xp, false, Math.max(16, d.r - 8));
    }
  }
  camp.alive = true;
  camp.aliveSince = E.W.time;
};
function W0() { return E.W; }

/* 野怪死亡 → 营地冷却 + 红蓝 buff */
E.onMonsterKill = function (u, killer) {
  const camp = (E.W.objectives.camps || []).find(c => c.id === u.campId);
  const d = MON.MONSTERS[u.monsterKind];
  if (u.isBuff && killer && killer.kind === 'champ' && d && d.buff) {
    E.applyBuff(killer, DATA.buff(Object.assign({}, d.buff, { kind: 'buff' })));
    E.popup(killer.x, killer.y - 48, d.buff.name, 'shield');
  }
  if (camp) {
    camp.monsters = camp.monsters.filter(m => m !== u && m.alive);
    if (!camp.monsters.length) {
      camp.alive = false;
      camp.killed = (camp.killed || 0) + 1;
      camp.respawnAt = E.W.time + (camp.kind === 'scuttle' ? 150 : (d ? d.respawn : 135));
    }
  }
};

/* ============================ 史诗野怪 ============================ */
E.spawnEpic = function (obj) {
  const d = MON.EPICS[obj.id];
  if (!d) return null;
  const minutes = E.W.time / 60;
  const scale = 1 + minutes * 0.05;
  let type = null;
  if (obj.id === 'dragon') {
    type = MON.DRAGON_BUFFS[E.W.objectives.dragon.nextType] ? E.W.objectives.dragon.nextType : 'infernal';
  }
  const u = E.makeUnit({
    kind: 'epic', team: 'neutral', name: d.name + (type ? '（' + MON.DRAGON_BUFFS[type].name + '）' : ''), epicId: obj.id, dragonType: type,
    x: obj.x, y: obj.y, r: d.r, hp: Math.round(d.hp * scale), maxHp: Math.round(d.hp * scale), level: Math.max(1, Math.round(minutes)),
    gold: d.gold, xp: d.xp, visionRadius: 0, color: d.color, icon: d.icon,
    homeX: obj.x, homeY: obj.y, aggroRange: d.aggro, leash: d.leash, facing: Math.PI,
    stats: {
      hp: Math.round(d.hp * scale), maxHp: Math.round(d.hp * scale), ad: Math.round(d.ad * scale), ap: 0, armor: d.armor, mr: d.mr,
      as: d.as, baseAs: d.as, ms: d.ms, baseMs: d.ms, range: d.range, crit: 0, critDmg: 1, lifesteal: 0, spellvamp: 0, omnivamp: 0,
      haste: 0, armorPen: 0, armorPenPct: 0, magicPen: 0, magicPenPct: 0, tenacity: 1, dr: 0, dmgOut: 1, hpRegen: 0, manaRegen: 0, mana: 0, maxMana: 0, baseAd: Math.round(d.ad * scale),
    },
  });
  E.W.units.push(u);
  // 官方数值覆盖（男爵 16300 起、先锋 7000 起等）
  const offEp = (E.W.mode && E.W.mode.official && E.W.mode.official.epics) ? E.W.mode.official.epics[obj.id] : null;
  if (offEp) {
    const lvl = Math.max(6, Math.min(18, Math.floor(E.W.time / 120) + 6));
    const hpObj = offEp.hp;
    const base = typeof hpObj === 'number' ? hpObj : ((hpObj && hpObj.base) || d.hp);
    const per = (hpObj && hpObj.perLevel) || 0;
    const from = (hpObj && hpObj.fromLevel) || 1;
    const hp = base + per * Math.max(0, lvl - from);
    u.stats.maxHp = hp; u.maxHp = hp; u.hp = hp;
    const adObj = offEp.ad;
    const ad = typeof adObj === 'number' ? adObj : ((adObj && adObj.base) || d.ad);
    u.stats.ad = ad; u.stats.baseAd = ad;
    if (offEp.attackSpeed) u.stats.as = offEp.attackSpeed;
    if (offEp.range) u.stats.range = offEp.range;
  }
  obj.alive = true; obj.unit = u; obj.aliveSince = E.W.time;
  E.announce(d.name + '已刷新', obj.id === 'baron' ? '纳什男爵降临峡谷' : (obj.id === 'dragon' ? MON.DRAGON_BUFFS[type].name + '出现' : '峡谷先锋出现在河道'));
  E.log(E.fmtEpicSpawn ? E.fmtEpicSpawn(obj) : (d.name + ' 已刷新'), 'objective');
  return u;
};

E.onEpicKill = function (u, killer) {
  const W = E.W;
  const obj = (W.objectives.epics || []).find(o => o.unit === u || o.id === u.epicId);
  const team = killer ? killer.team : 'blue';
  const enemy = team === 'blue' ? 'red' : 'blue';
  const tb = W.teamBuffs[team];
  if (u.epicId === 'dragon') {
    const type = u.dragonType || 'infernal';
    tb.dragons[type] = (tb.dragons[type] || 0) + 1;
    W.objectives.dragon.stacks[team]++;
    const total = W.objectives.dragon.stacks[team];
    const buffDef = MON.DRAGON_BUFFS[type];
    E.applyTeamBuff(team, DATA.buff({
      id: 'dragon_' + type, name: buffDef.name, icon: '🐉', duration: 99999, mods: Object.assign({}, buffDef.stats),
      desc: buffDef.desc + '（' + tb.dragons[type] + ' 层）',
    }));
    E.announce((team === 'blue' ? '蓝色方' : '红色方') + '击杀了' + buffDef.name, buffDef.desc);
    if (total >= 4 && !tb.soul) {
      const soul = MON.DRAGON_SOULS[type];
      tb.soul = type;
      E.applyTeamBuff(team, DATA.buff({ id: 'dragon_soul', name: soul.name, icon: '🌟', duration: 99999, mods: Object.assign({}, soul.stats || {}), desc: soul.desc }));
      E.announce((team === 'blue' ? '蓝色方' : '红色方') + '获得' + soul.name, soul.desc);
    }
    // 轮换下一个元素
    const types = MON.EPICS.dragon.types;
    W.objectives.dragon.nextType = types[Math.floor(Math.random() * types.length)];
  } else if (u.epicId === 'baron') {
    tb.baronUntil = W.time + 180;
    tb.empowerMinionsUntil = W.time + 180;
    E.applyTeamBuff(team, DATA.buff({
      id: 'baron_buff', name: '纳什男爵的恩赐', icon: '🦑', duration: 180,
      mods: { ad: 30, ap: 50, msPct: 0.1 }, desc: '攻击力/法术强度大幅提升，回城速度加快，小兵获得强化',
    }));
    E.announce((team === 'blue' ? '蓝色方' : '红色方') + '击杀纳什男爵', '男爵恩赐：小兵被强化，3 分钟内推进力大幅提升');
  } else if (u.epicId === 'herald') {
    if (killer && killer.kind === 'champ') {
      killer.K.heraldEye = true;
      E.popup(killer.x, killer.y - 50, '获得先锋之眼', 'gold');
      E.announce('峡谷先锋被击杀', killer.name + ' 获得先锋之眼（按 4 释放）');
    }
  }
  if (obj) {
    obj.killed++;
    obj.alive = false; obj.unit = null;
    obj.respawnAt = obj.once ? Infinity : (E.W.time + (MON.EPICS[obj.id].respawn || 300));
  }
  for (const c of W.champs) if (c.team === team && c.alive) E.giveGold(c, (MON.EPICS[u.epicId].gold || 100) / 2, '史诗野怪');
  AUDIO.play('towerFall');
};

E.applyTeamBuff = function (team, buff) {
  const W = E.W;
  W._teamBuffs = W._teamBuffs || { blue: [], red: [] };
  const list = W._teamBuffs[team];
  const i = list.findIndex(b => b.id === buff.id);
  if (i >= 0) list[i] = buff; else list.push(buff);
  for (const c of W.champs) {
    if (c.team !== team) continue;
    E.applyBuff(c, Object.assign({}, buff, { duration: 99999, remain: 99999 }));
  }
};

/* 团队增益在复活的英雄身上重新套用 */
E.reapplyTeamBuffs = function (u) {
  const W = E.W;
  const list = (W._teamBuffs && W._teamBuffs[u.team]) || [];
  for (const b of list) E.applyBuff(u, Object.assign({}, b, { duration: 99999, remain: 99999 }));
};

/* ============================ 植物 ============================ */
E.updatePlants = function (dt) {
  const W = E.W;
  if (!W.plants) return;
  for (const p of W.plants) {
    if (!p.available) {
      if (W.time >= p.respawnAt) { p.available = true; E.fx('ring', { x: p.x, y: p.y, r: 40, color: '#aed581', dur: 0.5 }); }
      continue;
    }
    for (const u of W.units) {
      if (!u.alive || (u.kind !== 'champ' && u.kind !== 'minion' && u.kind !== 'monster')) continue;
      if (U.dist(u.x, u.y, p.x, p.y) > 60 + u.r) continue;
      if (p.kind === 'blast_cone') {
        const ang = U.angle(p.x, p.y, u.x, u.y);
        E.dash(u, { x: u.x + Math.cos(ang) * 500, y: u.y + Math.sin(ang) * 500, speed: 1700, passWall: true });
        E.fx('explosion', { x: p.x, y: p.y, r: 120, color: '#aed581', dur: 0.4 });
        E.popup(u.x, u.y - 40, '爆破锥!', 'true');
      } else if (p.kind === 'scrying_bloom') {
        const ang = U.angle(p.x, p.y, u.x, u.y);
        const tx = p.x + Math.cos(ang) * 900, ty = p.y + Math.sin(ang) * 900;
        E.groundArea({ x: tx, y: ty, r: 700, team: u.team, src: u, duration: 3, visual: 'vision', vision: true, color: '#7fd4ff' });
        E.fx('beam', { x: p.x, y: p.y, x2: tx, y2: ty, color: '#7fd4ff', dur: 0.5 });
        E.popup(u.x, u.y - 40, '探照花!', 'magic');
      } else if (p.kind === 'honeyfruit') {
        const hp = (u.maxHp - u.hp) * 0.1, mp = (u.maxMana - u.mana) * 0.1;
        u.hp = Math.min(u.maxHp, u.hp + hp); u.mana = Math.min(u.maxMana, u.mana + mp);
        E.fx('heal', { x: u.x, y: u.y, r: 40, color: '#ffb74d', dur: 0.4 });
        E.popup(u.x, u.y - 40, '蜜糖果实 +' + Math.round(hp), 'heal');
      }
      if (u.kind === 'champ' || p.kind === 'blast_cone') {
        p.available = false; p.respawnAt = W.time + (MON.PLANTS[p.kind] || {}).respawn || 120;
        AUDIO.play('relic');
        break;
      }
    }
  }
};

/* ============================ 守卫 ============================ */
E.WARD_TYPES = {
  yellow: { name: '黄色饰品守卫', hp: 3, duration: 90, vision: 900, stealth: true, icon: '🟢' },
  control: { name: '控制守卫', hp: 4, duration: 99999, vision: 1000, stealth: false, icon: '🔴' },
  blue: { name: '蓝色饰品', hp: 1, duration: 8, vision: 1400, stealth: true, icon: '🔵' },
};
E.placeWard = function (u, type, x, y) {
  const W = E.W;
  const d = E.WARD_TYPES[type || 'yellow'];
  if (!d) return false;
  if (u.kind !== 'champ') return false;
  if (type === 'yellow' || !type) {
    u.K.wardCharges = u.K.wardCharges == null ? 2 : u.K.wardCharges;
    if (u.K.wardCharges <= 0) { if (u.isPlayer) E.popup(u.x, u.y - 60, '饰品充能不足', 'miss'); return false; }
    u.K.wardCharges--;
    u.K.wardRecharge = u.K.wardRecharge || W.time + 60;
  }
  const spot = E.nearestWalkable(x, y, 8);
  const w = E.makeUnit({
    kind: 'ward', team: u.team, wardType: type || 'yellow', name: d.name, x: spot.x, y: spot.y, r: 12,
    hp: d.hp, maxHp: d.hp, visionRadius: d.vision, stealth: d.stealth, expire: W.time + d.duration,
    color: type === 'control' ? '#ff6b9d' : (type === 'blue' ? '#7fd4ff' : '#a5d6a7'),
  });
  W.units.push(w);
  u.stat.wards = (u.stat.wards || 0) + 1;
  E.addStat(u, 'vision', 1);
  E.fx('ring', { x: w.x, y: w.y, r: 40, color: w.color, dur: 0.4 });
  E.event('ward', { unit: u, x: w.x, y: w.y, wardType: w.wardType });
  return true;
};
E.wardState = function (u) {
  if (!u || u.kind !== 'champ') return { charges: 0, max: 2, rechargeIn: 0, type: 'yellow' };
  const hasControl = (u.items || []).some(id => { const it = DATA.item(id); return it && it.isWard && /控制/.test(it.name); });
  const max = hasControl ? 1 : 2;
  return {
    charges: u.K.wardCharges == null ? max : u.K.wardCharges,
    max: max,
    rechargeIn: Math.max(0, (u.K.wardRecharge || 0) - E.W.time),
    type: hasControl ? 'control' : 'yellow',
  };
};
E.updateWards = function (dt) {
  const W = E.W;
  for (const u of W.units.slice()) {
    if (u.kind === 'ward') {
      if (W.time >= u.expire) { E.removeUnit(u); continue; }
      u.stealth = u.wardType === 'yellow' || u.wardType === 'blue';
    }
  }
  // 饰品充能恢复
  for (const c of W.champs) {
    if (!c.alive) continue;
    const max = E.wardState(c).max;
    if ((c.K.wardCharges || 0) < max && W.time >= (c.K.wardRecharge || 0)) {
      c.K.wardCharges = Math.min(max, (c.K.wardCharges || 0) + 1);
      c.K.wardRecharge = W.time + 60;
    }
  }
};

/* ============================ 主循环 ============================ */
E.updateJungle = function (dt) {
  const W = E.W;
  if (!W.mode || !W.mode.jungleOn) { return; }
  // 营地刷新
  for (const c of (W.objectives.camps || [])) {
    if (!c.alive && W.time >= c.respawnAt && c.respawnAt > 0) E.spawnCampMonsters(c);
  }
  // 史诗刷新
  for (const o of (W.objectives.epics || [])) {
    if (!o.alive && W.time >= o.respawnAt) {
      if (o.killed > 0 && o.once) continue;
      E.spawnEpic(o);
    }
  }
  E.updatePlants(dt);
  E.updateWards(dt);
  // 野怪 / 史诗 AI
  for (const u of W.units.slice()) {
    if (!u.alive) continue;
    if (u.kind === 'monster') monsterAI(u, dt);
    else if (u.kind === 'epic') epicAI(u, dt);
  }
  // 男爵恩赐到期
  for (const team of ['blue', 'red']) {
    const tb = W.teamBuffs[team];
    if (tb.baronUntil && W.time > tb.baronUntil) {
      tb.baronUntil = 0; tb.empowerMinionsUntil = 0;
      for (const c of W.champs) if (c.team === team) E.removeBuff(c, 'baron_buff');
    }
  }
};

/* 野怪 AI：拉怪上限 → 回巢回血；否则攻击最近的敌人 */
function monsterAI(u, dt) {
  const W = E.W;
  u.K.attackCd = (u.K.attackCd || 0) - dt;
  const home = U.dist(u.x, u.y, u.homeX, u.homeY);
  const t = u.K.target;
  if (home > (u.leash || 700)) {
    u.K.target = null;
    if (U.dist(u.x, u.y, u.homeX, u.homeY) > 8) {
      const ang = U.angle(u.x, u.y, u.homeX, u.homeY);
      u.x += Math.cos(ang) * (u.stats.ms * 1.6) * dt;
      u.y += Math.sin(ang) * (u.stats.ms * 1.6) * dt;
    } else { u.hp = u.maxHp; }
    return;
  }
  if (u.shrine) { // 河蟹：被打就跑，但不会攻击
    if (t && t.alive) {
      const ang = U.angle(t.x, t.y, u.x, u.y);
      u.x += Math.cos(ang) * u.stats.ms * dt;
      u.y += Math.sin(ang) * u.stats.ms * dt;
      E.resolveWalls(u);
    }
    return;
  }
  if (!t || !t.alive || U.dist(u.x, u.y, t.x, t.y) > (u.aggroRange || 500) + 200) {
    // 野怪被动：只有被攻击过才反击（避免路过的英雄在野区被野怪打死）
    u.K.target = u.K.retaliate && u.K.retaliate.alive ? u.K.retaliate : null;
  }
  const tgt = u.K.target;
  if (!tgt) {
    // 回巢
    if (home > 20) {
      const ang = U.angle(u.x, u.y, u.homeX, u.homeY);
      u.x += Math.cos(ang) * u.stats.ms * 0.7 * dt;
      u.y += Math.sin(ang) * u.stats.ms * 0.7 * dt;
      if (home < 30) u.hp = u.maxHp;
    }
    return;
  }
  const range = (u.stats.range || 200) + u.r + tgt.r;
  const d = U.dist(u.x, u.y, tgt.x, tgt.y);
  if (d > range) {
    const ang = U.angle(u.x, u.y, tgt.x, tgt.y);
    u.x += Math.cos(ang) * u.stats.ms * dt;
    u.y += Math.sin(ang) * u.stats.ms * dt;
    E.resolveWalls(u);
    u.facing = ang;
  } else if (u.K.attackCd <= 0) {
    u.K.attackCd = 1 / (u.stats.as || 0.6);
    E.damage(u, tgt, { phys: u.stats.ad, tags: ['basic'], label: u.name });
    E.event('hit', { x: tgt.x, y: tgt.y, unit: tgt, src: u, amount: u.stats.ad });
  }
}

/* 史诗野怪 AI：攻击范围内目标，带回血与特殊技能 */
function epicAI(u, dt) {
  const W = E.W;
  u.K.attackCd = (u.K.attackCd || 0) - dt;
  u.K.skillCd = (u.K.skillCd || 0) - dt;
  const home = U.dist(u.x, u.y, u.homeX, u.homeY);
  if (home > (u.leash || 1400)) {
    u.K.target = null;
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.1 * dt);
    const ang = U.angle(u.x, u.y, u.homeX, u.homeY);
    u.x += Math.cos(ang) * (u.stats.ms || 260) * 2 * dt;
    u.y += Math.sin(ang) * (u.stats.ms || 260) * 2 * dt;
    return;
  }
  if (!u.K.target || !u.K.target.alive) {
    const cands = W.units.filter(o => o.alive && (o.kind === 'champ' || o.kind === 'pet') && o.team !== 'neutral' && U.dist(o.x, o.y, u.x, u.y) < (u.aggroRange || 900));
    cands.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
    u.K.target = cands[0] || null;
  }
  const t = u.K.target;
  if (!t) return;
  const range = (u.stats.range || 300) + u.r + t.r;
  if (U.dist(u.x, u.y, t.x, t.y) > range) {
    if (u.stats.ms > 0) {
      const ang = U.angle(u.x, u.y, t.x, t.y);
      u.x += Math.cos(ang) * u.stats.ms * dt;
      u.y += Math.sin(ang) * u.stats.ms * dt;
      u.facing = ang;
    }
  } else if (u.K.attackCd <= 0) {
    u.K.attackCd = 1 / (u.stats.as || 0.6);
    E.damage(u, t, { phys: u.stats.ad, tags: ['basic'], label: u.name });
  }
  // 特殊技能
  if (u.K.skillCd <= 0) {
    if (u.epicId === 'dragon') {
      u.K.skillCd = 6;
      const ang = u.facing;
      E.fx('beam', { x: u.x, y: u.y, x2: u.x + Math.cos(ang) * 500, y2: u.y + Math.sin(ang) * 500, color: u.color, dur: 0.5 });
      for (const o of E.hitLine(u.x, u.y, ang, 500, 140, u, { team: 'any' })) {
        E.damage(u, o, { magic: u.stats.ad * 0.8, tags: ['ability'], label: '龙息' });
      }
    } else if (u.epicId === 'baron') {
      u.K.skillCd = 8;
      E.fx('ring', { x: u.x, y: u.y, r: 520, color: '#9c27b0', dur: 0.6 });
      for (const o of E.hit(u.x, u.y, 520, u, { team: 'any' })) {
        E.applyCC(o, { airborne: 1 }, 1, u);
        E.damage(u, o, { magic: u.stats.ad * 0.6, tags: ['ability'], label: '男爵之怒' });
      }
    } else if (u.epicId === 'herald') {
      u.K.skillCd = 10;
      const ang = U.angle(u.x, u.y, t.x, t.y);
      E.dash(u, { x: u.x + Math.cos(ang) * 600, y: u.y + Math.sin(ang) * 600, speed: 900, passWall: false });
      for (const o of E.hit(u.x, u.y, 260, u, { team: 'any' })) E.applyCC(o, { airborne: 1 }, 1, u);
    }
  }
}

/* ============================ 目标信息（供 HUD） ============================ */
E.objectiveInfo = function () {
  const W = E.W;
  if (!W.objectives || !W.objectives.epics) return { dragon: null, baron: null, herald: null, camps: [] };
  const pick = (id) => {
    const o = (W.objectives.epics || []).find(x => x.id === id);
    if (!o) return null;
    return {
      id: id, alive: o.alive, killed: o.killed, x: o.x, y: o.y,
      inSpawn: Math.max(0, o.respawnAt - W.time),
      hpPct: o.unit && o.unit.alive ? o.unit.hp / o.unit.maxHp : 0,
      nextType: id === 'dragon' ? W.objectives.dragon.nextType : null,
      nextName: id === 'dragon' && W.objectives.dragon.nextType ? (MON.DRAGON_BUFFS[W.objectives.dragon.nextType] || {}).name : null,
      stacks: id === 'dragon' ? W.objectives.dragon.stacks : null,
      once: !!o.once,
    };
  };
  return {
    dragon: pick('dragon'), baron: pick('baron'), herald: pick('herald'),
    camps: (W.objectives.camps || []).map(c => ({ id: c.id, kind: c.kind, side: c.side, alive: c.alive, inSpawn: Math.max(0, c.respawnAt - W.time), x: c.x, y: c.y })),
    teamBuffs: W.teamBuffs,
  };
};

/* 惩戒：对野怪/史诗造成真实伤害 */
E.SMITE_DAMAGE = { 1: 600, 5: 700, 9: 900, 13: 1100, 17: 1200 };
E.smiteDamage = function (u) {
  const lv = u.level;
  if (lv >= 17) return 1200; if (lv >= 13) return 1100; if (lv >= 9) return 900; if (lv >= 5) return 700; return 600;
};
E.smiteReady = function (u) {
  u.K.smiteCharges = u.K.smiteCharges == null ? 2 : u.K.smiteCharges;
  return { charges: u.K.smiteCharges, rechargeIn: Math.max(0, (u.K.smiteRecharge || 0) - E.W.time) };
};
E.useSmite = function (u, aim) {
  const st = E.smiteReady(u);
  if (st.charges <= 0) return false;
  const cands = E.W.units.filter(o => o.alive && (o.kind === 'monster' || o.kind === 'epic') && o.team !== u.team && U.dist(o.x, o.y, u.x, u.y) < 700);
  cands.sort((a, b) => U.dist2(a.x, a.y, aim.x, aim.y) - U.dist2(b.x, b.y, aim.x, aim.y));
  const t = cands[0];
  if (!t) return false;
  E.fx('beam', { x: u.x, y: u.y, x2: t.x, y2: t.y, color: '#ffd166', dur: 0.3 });
  E.damage(u, t, { trueDmg: E.smiteDamage(u), tags: ['summoner'], label: '惩戒' });
  u.K.smiteCharges--;
  u.K.smiteRecharge = E.W.time + 15;
  return true;
};

/* 先锋之眼：把峡谷先锋召唤到最近的敌方防御塔前推进 */
E.useHeraldEye = function (u) {
  if (!u.K.heraldEye) return false;
  u.K.heraldEye = false;
  const structs = E.W.structures.filter(s => s.alive && s.team !== u.team && s.kind === 'tower');
  structs.sort((a, b) => U.dist2(u.x, u.y, a.x, a.y) - U.dist2(u.x, u.y, b.x, b.y));
  const target = structs[0];
  const spot = E.nearestWalkable(u.x + 200, u.y, 40);
  E.spawnPet(u, {
    name: '峡谷先锋', icon: '👁', duration: 60, hp: 4000, ad: 200, armor: 40, mr: 40, ms: 340, range: 300, as: 0.6,
    size: 56, color: '#b39ddb', x: spot.x, y: spot.y, siege: true,
  });
  E.announce('峡谷先锋被召唤', u.name + ' 召唤先锋推进' + (target ? '' : ''));
  return true;
};
