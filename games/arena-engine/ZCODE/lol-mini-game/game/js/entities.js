/* 实体：英雄 / 小兵 / 防御塔 / 基地，以及战斗结算 */
(function () {
  const LA = window.LA;
  const CFG = LA.CFG;

  // ---------- 通用战斗工具 ----------
  LA.inAtkRange = function (a, t) {
    return LA.dist(a, t) - (t.r || 12) <= (a.range || 100);
  };

  /** 半径内最近的敌方单位（含可选结构） */
  LA.pickTarget = function (world, unit, radius, includeStructures) {
    let best = null;
    let bd = radius;
    const units = world.champs.concat(world.minions);
    for (const u of units) {
      if (u.team === unit.team || u.dead || u.hp <= 0) continue;
      const d = LA.dist(unit, u);
      if (d < bd) { bd = d; best = u; }
    }
    if (includeStructures) {
      for (const s of world.towers.concat(world.bases)) {
        if (s.team === unit.team || s.hp <= 0) continue;
        const d = LA.dist(unit, s) - s.r;
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best;
  };

  /** 单次伤害：按护甲/魔抗减伤，产出飘字与击杀处理 */
  LA.dealDamage = function (world, killer, target, raw, type) {
    if (!target || target.dead || target.hp <= 0) return 0;
    let mit = 1;
    if (type === 'phys') mit = 100 / (100 + (target.armor || 0));
    else if (type === 'magic') mit = 100 / (100 + (target.mr || 0));
    const dmg = Math.max(1, Math.round(raw * mit));
    target.hp -= dmg;
    world.fx.push({
      kind: 'text',
      x: target.x + (Math.random() * 22 - 11),
      y: target.y - (target.r || 14) - 12,
      txt: String(dmg),
      color: type === 'magic' ? '#c9a3ff' : '#ffd27d',
      t: 0, dur: 0.85,
    });
    if (target.hp <= 0) {
      target.hp = 0;
      LA.onUnitDeath(world, killer, target);
    }
    return dmg;
  };

  LA.areaDamage = function (world, src, x, y, radius, dmg, type) {
    for (const u of world.champs.concat(world.minions)) {
      if (u.team === src.team || u.dead || u.hp <= 0) continue;
      if (LA.dist2(x, y, u.x, u.y) <= radius + (u.r || 12)) LA.dealDamage(world, src, u, dmg, type);
    }
  };

  LA.onUnitDeath = function (world, killer, target) {
    const isChampKiller = killer && killer.kind === 'champ';
    if (target.kind === 'champ') {
      target.dead = true;
      target.deaths++;
      target.respawnAt = world.time + CFG.respawnSec + target.level * 0.6;
      target.order = null;
      target.dash = null;
      world.fx.push({ kind: 'ring', x: target.x, y: target.y, r0: 8, r1: 76, color: 'rgba(255,255,255,0.65)', t: 0, dur: 0.5 });
      if (isChampKiller && killer !== target) {
        killer.kills++;
        killer.gold += CFG.goldChamp;
        killer.addXp(CFG.xpChamp);
      }
      world.events.push({ kind: 'kill', byTeam: isChampKiller ? killer.team : 1 - target.team, byName: isChampKiller ? killer.name : (1 - target.team === 0 ? '你的防御塔' : '敌方防御塔'), victimName: target.name });
    } else if (target.kind === 'minion') {
      target.dead = true;
      if (isChampKiller) {
        const cannon = target.mtype === 'cannon';
        const g = cannon ? CFG.goldCannon : CFG.goldMinion;
        killer.gold += g;
        killer.addXp(cannon ? CFG.xpCannon : CFG.xpMinion);
        world.fx.push({ kind: 'text', x: target.x, y: target.y - 14, txt: '+' + g, color: '#ffd76e', t: 0, dur: 0.95 });
      }
    } else if (target.kind === 'tower') {
      target.dead = true;
      world.events.push({ kind: 'tower', team: target.team });
      world.fx.push({ kind: 'ring', x: target.x, y: target.y, r0: 10, r1: 110, color: 'rgba(255,170,90,0.8)', t: 0, dur: 0.6 });
    }
    // base 的死亡由主循环判定胜负
  };

  /** 攻击者出手：进冷却、出手特效、结算伤害 */
  LA.tryAttack = function (world, a, target, dt) {
    if (!target || target.dead || target.hp <= 0) return false;
    if (!LA.inAtkRange(a, target) || a.attackCd > 0) return false;
    a.attackCd = a.attackInterval || 1 / (a.as || 0.7);
    a.facing = Math.atan2(target.y - a.y, target.x - a.x);
    const d = LA.dist(a, target);
    if ((a.range || 0) > 180) {
      // 远程弹道视觉
      world.projectiles.push({
        x: a.x, y: a.y,
        vx: Math.cos(a.facing) * 820, vy: Math.sin(a.facing) * 820,
        life: Math.min(0.4, Math.max(0.08, d / 820)),
        r: 6, color: a.team === 0 ? '#7fd0ff' : '#ff9a7f', kind: 'cosmetic', dead: false,
      });
    } else {
      world.fx.push({ kind: 'slash', x: target.x, y: target.y, t: 0, dur: 0.16, color: 'rgba(255,255,255,0.55)' });
    }
    const killer = a.kind === 'champ' ? a : null;
    LA.dealDamage(world, killer, target, a.ad, 'phys');
    return true;
  };

  // ---------- 英雄 ----------
  class Champion {
    constructor(def, team, x, y) {
      this.kind = 'champ';
      this.def = def;
      this.team = team;
      this.isBot = false;
      this.name = def.displayName || def.name;
      this.x = x; this.y = y;
      this.r = 24;
      this.level = 1;
      this.xp = 0;
      this.gold = CFG.startGold;
      this.kills = 0; this.deaths = 0;
      this.ranks = [0, 0, 0, 0];
      this.cds = [0, 0, 0, 0];
      this.cdMax = [1, 1, 1, 1];
      this.bonus = { ad: 0, ap: 0, hp: 0, ms: 0, cdr: 0 };
      this.items = {};
      this.order = null;     // {type:'move'|'attack'|'amove', x,y,target}
      this.moveDir = null;   // 方向键直控
      this.facing = team === 0 ? -Math.PI / 2 : Math.PI / 2;
      this.attackCd = 0;
      this.dash = null;
      this.dead = false;
      this.respawnAt = 0;
      this.recompute();
      this.hp = this.maxHp;
      this.mp = this.maxMp;
    }

    stat(key, growth) {
      const s = this.def.stats || {};
      return (s[key] || 0) + (growth && s[growth] ? s[growth] * (this.level - 1) : 0);
    }

    /** 按等级 + 加成重算属性（英雄真实数值：hp/ad/护甲/魔抗/攻速/射程等） */
    recompute() {
      this.maxHp = Math.round(this.stat('hp', 'hpperlevel') + this.bonus.hp);
      this.maxMp = Math.round(this.stat('mp', 'mpperlevel'));
      this.ad = this.stat('attackdamage', 'attackdamageperlevel') + this.bonus.ad;
      this.ap = this.bonus.ap;
      this.armor = this.stat('armor', 'armorperlevel');
      this.mr = this.stat('spellblock', 'spellblockperlevel');
      const st = this.def.stats || {};
      this.ms = (st.movespeed || 330) * CFG.speedScale + this.bonus.ms;
      this.as = (st.attackspeed || 0.66) * (1 + ((st.attackspeedperlevel || 0) * (this.level - 1)) / 100);
      this.range = st.attackrange || 125;
      this.hpRegen = this.stat('hpregen', 'hpregenperlevel') / 5;
      this.mpRegen = this.stat('mpregen', 'mpregenperlevel') / 5;
      this.attackInterval = 1 / this.as;
    }

    /** 技能冷却/耗蓝/射程 → 取当前等级（QWER 用真实数据） */
    spellData(i) {
      const s = this.def.spells[i] || {};
      const rank = Math.max(1, this.ranks[i]);
      const pick = (arr, dflt) => {
        if (!Array.isArray(arr) || !arr.length) return dflt;
        const v = arr[Math.min(rank - 1, arr.length - 1)];
        return v == null ? dflt : v;
      };
      return { def: s, rank, cd: Number(pick(s.cooldown, 8)) || 8, cost: Number(pick(s.cost, 40)) || 0, range: Number(pick(s.range, 600)) || 600 };
    }

    xpNeed() { return 180 + 100 * (this.level - 1); }

    addXp(n) {
      if (this.level >= 18) return;
      this.xp += n;
      let leveled = false;
      while (this.level < 18 && this.xp >= this.xpNeed()) {
        this.xp -= this.xpNeed();
        this.level++;
        this.autoRank();
        leveled = true;
      }
      if (leveled) {
        const before = this.hp;
        this.recompute();
        this.hp = Math.min(this.maxHp, before + 120);
      }
    }

    /** 自动加点：R 在 6/11/16 级，基础技能按 Q>E>W 优先；等级≤ceil(等级/2)（同联盟加点规则） */
    autoRank() {
      const capR = this.level >= 16 ? 3 : this.level >= 11 ? 2 : this.level >= 6 ? 1 : 0;
      const capB = Math.ceil(this.level / 2);
      let spent = 0;
      for (const r of this.ranks) spent += r;
      let points = this.level - spent;
      while (points-- > 0) {
        if (this.ranks[3] < capR) {
          this.ranks[3]++;
          continue;
        }
        for (const i of [0, 2, 1]) {
          if (this.ranks[i] < Math.min(5, capB)) {
            this.ranks[i]++;
            break;
          }
        }
      }
    }

    /** 施放技能：真实冷却/耗蓝，机制为骨架通用模板 */
    cast(i, world, tx, ty) {
      if (this.dead || this.dash || this.cds[i] > 0) return false;
      const sd = this.spellData(i);
      if (sd.cost > this.mp) return false;
      this.mp -= sd.cost;
      this.cds[i] = sd.cd * (1 - this.bonus.cdr);
      this.cdMax[i] = this.cds[i];
      const r = sd.rank;
      const dx = tx - this.x;
      const dy = ty - this.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = dx / len;
      const ny = dy / len;
      this.facing = Math.atan2(dy, dx);
      const scale = CFG.abilityScale[i];
      const dmg = scale.base + scale.perRank * r + scale.ad * this.ad + scale.ap * this.ap;

      if (i === 0) {
        // Q：直线弹道
        const range = LA.clamp(sd.range, 320, 1150);
        world.projectiles.push({
          x: this.x, y: this.y, vx: nx * 820, vy: ny * 820,
          life: range / 820, r: 15, color: '#c9a3ff', kind: 'skill',
          team: this.team, from: this, dmg, type: scale.type, dead: false,
        });
      } else if (i === 1) {
        // W：以自身为中心的范围伤害
        world.fx.push({ kind: 'ring', x: this.x, y: this.y, r0: 24, r1: 175, color: 'rgba(120,200,255,0.75)', t: 0, dur: 0.35 });
        LA.areaDamage(world, this, this.x, this.y, 175, dmg, scale.type);
      } else if (i === 2) {
        // E：向指针方向冲刺，落点造成范围伤害
        const range = LA.clamp(sd.range, 240, 700);
        this.dash = {
          x0: this.x, y0: this.y,
          x1: LA.clamp(this.x + nx * range, 30, LA.W - 30),
          y1: LA.clamp(this.y + ny * range, 30, LA.H - 30),
          t: 0, dur: Math.max(0.12, range / 1700), dmg,
        };
      } else {
        // R：指定位置的延迟爆发（0.5 秒预警）
        world.fx.push({ kind: 'ring', x: tx, y: ty, r0: 40, r1: 228, color: 'rgba(255,120,90,0.85)', t: -0.5, dur: 0.5 });
        world.timers.push({
          at: world.time + 0.5,
          fn: () => {
            world.fx.push({ kind: 'ring', x: tx, y: ty, r0: 16, r1: 240, color: 'rgba(255,140,90,0.95)', t: 0, dur: 0.3 });
            LA.areaDamage(world, this, tx, ty, 230, dmg, scale.type);
          },
        });
      }
      return true;
    }
  }

  // ---------- 小兵 ----------
  class Minion {
    constructor(team, x, y, mtype, waveNo) {
      this.kind = 'minion';
      this.team = team;
      this.x = x; this.y = y;
      this.mtype = mtype; // 'melee' | 'cannon'
      const C = CFG.minion;
      const cannon = mtype === 'cannon';
      this.r = cannon ? 13 : 11;
      this.maxHp = Math.round((cannon ? C.cannonHp : C.hp) + waveNo * 22);
      this.hp = this.maxHp;
      this.ad = cannon ? C.cannonAd : C.ad;
      this.range = cannon ? C.cannonRange : C.range;
      this.ms = C.speed;
      this.armor = 0; this.mr = 0;
      this.attackInterval = C.atkInterval;
      this.attackCd = 0;
      this.facing = team === 0 ? -Math.PI / 2 : Math.PI / 2;
      this.target = null;
      this.dead = false;
    }
  }

  // ---------- 防御塔 / 基地 ----------
  class Structure {
    constructor(kind, team, x, y) {
      this.kind = kind; // 'tower' | 'base'
      this.team = team;
      this.x = x; this.y = y;
      this.r = kind === 'base' ? CFG.base.radius : 26;
      this.maxHp = kind === 'base' ? CFG.base.hp : CFG.tower.hp;
      this.hp = this.maxHp;
      this.armor = 0; this.mr = 0;
      this.ad = CFG.tower.ad;
      this.range = CFG.tower.range;
      this.attackInterval = CFG.tower.atkInterval;
      this.attackCd = 0;
      this.facing = team === 0 ? -Math.PI / 2 : Math.PI / 2;
      this.target = null;
      this.dead = false;
    }
  }

  // ---------- 移动与更新 ----------
  function walk(u, x, y, dt) {
    const dx = x - u.x;
    const dy = y - u.y;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 4) return;
    u.x += (dx / d) * u.ms * dt;
    u.y += (dy / d) * u.ms * dt;
    u.facing = Math.atan2(dy, dx);
  }

  function pushOutOfStructures(world, u) {
    for (const s of world.towers.concat(world.bases)) {
      if (s.hp <= 0) continue;
      const dx = u.x - s.x;
      const dy = u.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      const min = s.r + u.r - 4;
      if (d < min) {
        u.x = s.x + (dx / d) * min;
        u.y = s.y + (dy / d) * min;
      }
    }
    // 推出后仍需留在地图内（基地贴着地图边缘时会把人推出去）
    u.x = clampX(u.x);
    u.y = clampY(u.y);
  }

  LA.updateChampion = function (ch, world, dt) {
    ch.cds = ch.cds.map((c) => Math.max(0, c - dt));
    ch.attackCd -= dt;

    if (ch.dead) {
      if (world.time >= ch.respawnAt) {
        const b = world.bases[ch.team];
        ch.dead = false;
        ch.hp = ch.maxHp;
        ch.mp = ch.maxMp;
        ch.x = b.x;
        ch.y = clampY(b.y + (ch.team === 0 ? -70 : 70));
        ch.order = null;
      }
      return;
    }

    ch.hp = Math.min(ch.maxHp, ch.hp + ch.hpRegen * dt);
    ch.mp = Math.min(ch.maxMp, ch.mp + ch.mpRegen * dt);

    // 冲刺中
    if (ch.dash) {
      const d = ch.dash;
      d.t += dt;
      const p = LA.clamp(d.t / d.dur, 0, 1);
      ch.x = LA.lerp(d.x0, d.x1, p);
      ch.y = LA.lerp(d.y0, d.y1, p);
      ch.facing = Math.atan2(d.y1 - d.y0, d.x1 - d.x0);
      if (p >= 1) {
        LA.areaDamage(world, ch, ch.x, ch.y, 100, d.dmg, 'phys');
        world.fx.push({ kind: 'ring', x: ch.x, y: ch.y, r0: 12, r1: 100, color: 'rgba(160,255,220,0.6)', t: 0, dur: 0.3 });
        ch.dash = null;
      }
      return;
    }

    if (ch.moveDir) {
      // 方向键直控
      const len = Math.hypot(ch.moveDir.x, ch.moveDir.y) || 1;
      ch.x += (ch.moveDir.x / len) * ch.ms * dt;
      ch.y += (ch.moveDir.y / len) * ch.ms * dt;
      ch.facing = Math.atan2(ch.moveDir.y, ch.moveDir.x);
    } else if (ch.order) {
      const o = ch.order;
      if (o.type === 'move') {
        walk(ch, o.x, o.y, dt);
        if (LA.dist2(ch.x, ch.y, o.x, o.y) < 12) ch.order = null;
      } else if (o.type === 'attack') {
        const t = o.target;
        if (!t || t.dead || t.hp <= 0) ch.order = null;
        else if (!LA.inAtkRange(ch, t)) walk(ch, t.x, t.y, dt);
        else {
          ch.facing = Math.atan2(t.y - ch.y, t.x - ch.x);
          LA.tryAttack(world, ch, t, dt);
        }
      } else if (o.type === 'amove') {
        const t = LA.pickTarget(world, ch, ch.range + 180, false);
        if (t) ch.order = { type: 'attack', target: t };
        else {
          walk(ch, o.x, o.y, dt);
          if (LA.dist2(ch.x, ch.y, o.x, o.y) < 12) ch.order = null;
        }
      }
    }

    ch.x = clampX(ch.x);
    ch.y = clampY(ch.y);
    pushOutOfStructures(world, ch);
  };

  function clampX(v) { return LA.clamp(v, 34, LA.W - 34); }
  function clampY(v) { return LA.clamp(v, 34, LA.H - 34); }

  LA.updateMinion = function (m, world, dt) {
    m.attackCd -= dt;
    const t = m.target;
    if (t && (t.dead || t.hp <= 0 || LA.dist(m, t) > 420)) m.target = null;
    if (!m.target) {
      m.target = LA.pickTarget(world, m, 260, false);
      if (!m.target) {
        for (const s of world.towers.concat(world.bases)) {
          if (s.team === m.team || s.hp <= 0) continue;
          if (LA.dist(m, s) - s.r <= m.range) { m.target = s; break; }
        }
      }
    }
    if (m.target) {
      if (!LA.inAtkRange(m, m.target)) walk(m, m.target.x, m.target.y, dt);
      else {
        m.facing = Math.atan2(m.target.y - m.y, m.target.x - m.x);
        LA.tryAttack(world, m, m.target, dt);
      }
    } else {
      const eb = world.bases[1 - m.team];
      walk(m, eb.x, eb.y, dt);
    }
    // 分离，避免叠成一团
    for (const o of world.minions) {
      if (o === m || o.team !== m.team || o.hp <= 0) continue;
      const dx = o.x - m.x;
      const dy = o.y - m.y;
      const d = Math.hypot(dx, dy);
      const min = m.r + o.r;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2;
        m.x -= (dx / d) * push;
        m.y -= (dy / d) * push;
      }
    }
    m.x = clampX(m.x);
    m.y = clampY(m.y);
  };

  LA.updateTower = function (t, world, dt) {
    if (t.kind !== 'tower' || t.hp <= 0) return;
    t.attackCd -= dt;
    if (!t.target || t.target.dead || t.target.hp <= 0 || !LA.inAtkRange(t, t.target)) {
      t.target = null;
      let best = null;
      let bd = 1e9;
      for (const m of world.minions) {
        if (m.team === t.team || m.hp <= 0) continue;
        const d = LA.dist(t, m);
        if (d < bd && d - m.r <= t.range) { bd = d; best = m; }
      }
      if (!best) {
        for (const c of world.champs) {
          if (c.team === t.team || c.dead) continue;
          const d = LA.dist(t, c);
          if (d < bd && d - c.r <= t.range) { bd = d; best = c; }
        }
      }
      t.target = best;
    }
    if (t.target && t.attackCd <= 0) {
      t.attackCd = t.attackInterval;
      t.facing = Math.atan2(t.target.y - t.y, t.target.x - t.x);
      world.projectiles.push({
        x: t.x, y: t.y,
        vx: Math.cos(t.facing) * 900, vy: Math.sin(t.facing) * 900,
        life: 0.45, r: 8, color: '#ffb36e', kind: 'cosmetic', dead: false,
      });
      LA.dealDamage(world, null, t.target, t.ad, 'phys');
    }
  };

  LA.Champion = Champion;
  LA.Minion = Minion;
  LA.Structure = Structure;
})();
