// One implementation is bundled into both portrait editions.
export const FLEET_REVISION = "coin-fleet-v1";
export const ROLL_COST = 8;
export const UNIT_TYPES = {
  rapid: { name: "赤焰", glyph: "›", color: "#ffb25c", role: "速射", hint: "高频单点，守住近路", cooldown: .85, damage: 1, range: .29 },
  blast: { name: "熔核", glyph: "✹", color: "#ff7b79", role: "爆破", hint: "炮击目标周围的敌群", cooldown: 2.4, damage: 2, range: .32 },
  chain: { name: "雷鸣", glyph: "ϟ", color: "#dac0ff", role: "连锁", hint: "闪电跳跃命中多个敌人", cooldown: 1.8, damage: 1, range: .3 },
  frost: { name: "霜晶", glyph: "❄", color: "#7de9ff", role: "冰冻", hint: "命中减速，给主炮争取时间", cooldown: 1.65, damage: 1, range: .3 },
  pierce: { name: "星矛", glyph: "↗", color: "#a4edac", role: "贯穿", hint: "沿射线贯穿，适合交叉火力", cooldown: 2.1, damage: 2, range: .4 },
};
const KEYS = Object.keys(UNIT_TYPES);
const MAX_UNITS = 24;
const MAX_DEPLOYED = 8;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function createFleet(api) {
  let coins = 0, earned = 0, units = [], offers = [], sequence = 0;
  let planning = false, selected = null, message = "击落陨石赚金币，8 金币招募 3 颗小行星。";
  let beams = [], cursor = null, shots = 0, merges = 0;
  const root = api.root;
  const active = () => api.phase() === "playing";
  const deployed = () => units.filter((unit) => unit.deployed);
  const stars = (star) => "★".repeat(star);
  const notify = (text) => { message = text; renderUi(); api.changed?.(); };

  function renderUi() {
    api.coinLabel && (api.coinLabel.textContent = String(coins));
    if (!root) return;
    root.classList.toggle("hidden", !planning);
    root.classList.toggle("placing", Boolean(selected));
    if (!planning) return;
    const unitCards = units.map((unit) => {
      const type = UNIT_TYPES[unit.type];
      const count = units.filter((other) => other.type === unit.type && other.star === unit.star).length;
      return `<div class="fleet-unit ${unit.id === selected ? "selected" : ""}" style="--unit-color:${type.color}">
        <button data-fleet="select" data-id="${unit.id}" title="${type.hint} · 射程 ${Math.round((type.range + .025 * (unit.star - 1)) * 100)} · 伤害 ${type.damage * [1, 2, 5][unit.star - 1]}" aria-label="${unit.deployed ? "移动" : "部署"}${type.name}${unit.star}星">
          <span class="fleet-glyph">${type.glyph}</span><b>${type.name} <i>${stars(unit.star)}</i></b>
          <small>${type.role} · ${unit.deployed ? "已部署 · 点此移动" : "背包 · 点此部署"} ${unit.star < 3 ? `· ${count}/3` : "· 满星"}</small>
        </button>${unit.deployed ? `<button class="fleet-recall" data-fleet="recall" data-id="${unit.id}">收回</button>` : ""}</div>`;
    }).join("");
    root.innerHTML = `<div class="fleet-heading"><div><small>ASTEROID FLEET</small><h2>小行星背包 <span>◈ ${coins}</span></h2></div>
      <button data-fleet="close" aria-label="关闭背包继续战斗">✕</button></div>
      <p class="fleet-status" role="status">${message}</p>
      <div class="fleet-shop-head"><b>招募信号</b><button data-fleet="roll" ${coins < ROLL_COST ? "disabled" : ""}>刷新 · ${ROLL_COST} 金币</button></div>
      <div class="fleet-offers">${offers.length ? offers.map((offer, index) => {
        const type = UNIT_TYPES[offer.type];
        return `<button data-fleet="claim" data-index="${index}" title="${type.hint}" style="--unit-color:${type.color}" ${offer.claimed ? "disabled" : ""}>
          <span class="fleet-glyph">${type.glyph}</span><b>${type.name}</b><small>${type.role}</small><small>${offer.claimed ? "已领取" : "免费领取 ★"}</small></button>`;
      }).join("") : "<p class=\"fleet-empty\">攒够 8 金币，刷新 3 个选项并领取。</p>"}</div>
      <p class="fleet-rule">3 个同种同星自动合成 · 最高 ★★★<br>1★ → 2★ → 3★，伤害 ×1 / ×2 / ×5</p>
      <div class="fleet-shop-head"><b>背包与阵地</b><small>已部署 ${deployed().length}/${MAX_DEPLOYED} · 持有 ${units.length}/${MAX_UNITS}</small></div>
      <div class="fleet-inventory">${unitCards || "<p class=\"fleet-empty\">还没有小行星。先击落来袭陨石赚取金币。</p>"}</div>
      <div class="fleet-footer"><span>布阵期间战斗暂停</span><button data-fleet="close">继续战斗</button></div>`;
  }

  function mergeCopies() {
    for (const type of KEYS) {
      for (let star = 1; star < 3; star += 1) {
        let copies = units.filter((unit) => unit.type === type && unit.star === star);
        while (copies.length >= 3) {
          // Keep a deployed unit's position and id whenever one participates.
          copies.sort((a, b) => Number(b.deployed) - Number(a.deployed));
          const [keeper, second, third] = copies;
          keeper.star += 1;
          keeper.cooldown = 0;
          units = units.filter((unit) => unit !== second && unit !== third);
          if (selected === second.id || selected === third.id) selected = keeper.id;
          merges += 1;
          message = `${UNIT_TYPES[type].name}合成 ${stars(keeper.star)}！${keeper.deployed ? "保留原阵位" : "已收入背包"}`;
          api.floater?.(keeper.deployed ? keeper.x : 0, keeper.deployed ? keeper.y : .2, `${UNIT_TYPES[type].name} ${stars(keeper.star)}`, "#ffe39c");
          copies = units.filter((unit) => unit.type === type && unit.star === star);
        }
      }
    }
  }

  function addUnit(type) {
    if (!KEYS.includes(type)) return false;
    const canMerge = units.filter((unit) => unit.type === type && unit.star === 1).length >= 2;
    if (units.length >= MAX_UNITS && !canMerge) { notify("背包已满。可继续招募能合成的同种小行星。"); return false; }
    units.push({ id: `fleet-${++sequence}`, type, star: 1, deployed: false, x: 0, y: 0, cooldown: 0 });
    message = `${UNIT_TYPES[type].name}已收入背包，点击它选择阵位。`;
    mergeCopies();
    renderUi();
    api.changed?.();
    return true;
  }

  function roll() {
    if (!active() || coins < ROLL_COST) { notify(`金币不足，需要 ${ROLL_COST} 金币。`); return false; }
    coins -= ROLL_COST;
    // Three different options per roll, but later rolls can supply merge copies.
    const pool = KEYS.slice();
    offers = Array.from({ length: 3 }, () => ({ type: pool.splice(Math.min(pool.length - 1, Math.floor(Math.random() * pool.length)), 1)[0], claimed: false }));
    notify("信号已刷新：三个选项均可免费领取一次。未领取的选项在下次刷新时替换。");
    return true;
  }

  function claim(index) {
    if (!active() || !Number.isInteger(index) || !offers[index] || offers[index].claimed) return false;
    if (!addUnit(offers[index].type)) return false;
    offers[index].claimed = true;
    renderUi();
    api.changed?.();
    return true;
  }

  function open() { if (!active()) return false; planning = true; selected = null; renderUi(); return true; }
  function close() { planning = false; selected = null; cursor = null; renderUi(); }
  function select(id) {
    if (!active() || !units.some((unit) => unit.id === id)) return false;
    planning = true; selected = id;
    message = "点击战场空位部署 / 移动；圆环表示射程。Esc 取消。";
    renderUi(); return true;
  }
  function place(x, y) {
    const unit = units.find((item) => item.id === selected);
    if (!active() || !planning || !unit) return false;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !api.validPosition(x, y) || Math.hypot(x, y) < .1) {
      notify("请选择战场可见区域，避开太阳中心与界面边缘。"); return false;
    }
    if (!unit.deployed && deployed().length >= MAX_DEPLOYED) { notify("最多部署 8 颗，请先收回一颗。"); return false; }
    if (deployed().some((other) => other.id !== unit.id && Math.hypot(other.x - x, other.y - y) < .05)) {
      notify("阵位太近，请留出一点距离。"); return false;
    }
    unit.x = x; unit.y = y; unit.deployed = true;
    selected = null; cursor = null;
    notify(`${UNIT_TYPES[unit.type].name}已部署。可继续布阵，或点“继续战斗”。`);
    return true;
  }
  function recall(id) {
    const unit = units.find((item) => item.id === id);
    if (!active() || !unit) return false;
    unit.deployed = false;
    if (selected === id) selected = null;
    notify(`${UNIT_TYPES[unit.type].name}已收回背包。`);
    return true;
  }

  function reward(asteroid) {
    if (api.phase() !== "playing") return;
    const amount = asteroid.boss ? 12 : asteroid.kind === "shard" ? 1 : asteroid.kind === "armored" ? 3 : 2;
    coins += amount; earned += amount;
    api.floater?.(asteroid.x, asteroid.y, `+${amount} ◈`, "#ffd369");
    api.coinLabel && (api.coinLabel.textContent = String(coins));
  }

  function update(dt) {
    beams = beams.filter((beam) => (beam.life -= dt) > 0);
    if (api.phase() !== "playing") return;
    for (const unit of deployed()) {
      unit.cooldown = Math.max(0, unit.cooldown - dt);
      if (unit.cooldown > 0) continue;
      const spec = UNIT_TYPES[unit.type];
      const range = spec.range + .025 * (unit.star - 1);
      const inRange = api.enemies().filter((enemy) => distance(unit, enemy) <= range);
      const target = inRange.sort((a, b) => api.priority(b) - api.priority(a))[0];
      if (!target) continue;
      const damage = spec.damage * [1, 2, 5][unit.star - 1];
      let victims = [target];
      if (unit.type === "blast") victims = api.enemies().filter((enemy) => distance(enemy, target) < .075 + unit.star * .015);
      if (unit.type === "chain") {
        let last = target;
        while (victims.length < 2 + unit.star) {
          const next = api.enemies().filter((enemy) => !victims.includes(enemy) && distance(enemy, last) < .15).sort((a, b) => distance(a, last) - distance(b, last))[0];
          if (!next) break;
          victims.push(next); last = next;
        }
      }
      if (unit.type === "pierce") {
        const dx = target.x - unit.x, dy = target.y - unit.y;
        const length = Math.hypot(dx, dy) || .001;
        victims = api.enemies().filter((enemy) => {
          const along = ((enemy.x - unit.x) * dx + (enemy.y - unit.y) * dy) / length;
          const across = Math.abs((enemy.x - unit.x) * dy - (enemy.y - unit.y) * dx) / length;
          return along > 0 && along <= range && across < enemy.r + .014;
        });
      }
      let previous = unit;
      for (const victim of victims) {
        if (!api.enemies().includes(victim)) continue;
        beams.push({ x: previous.x, y: previous.y, tx: victim.x, ty: victim.y, color: spec.color, life: .18, star: unit.star });
        api.damage(victim, { damage, color: spec.color, slow: unit.type === "frost" ? 2 + unit.star : 0 });
        if (unit.type === "chain") previous = victim;
      }
      unit.cooldown = spec.cooldown / (1 + .15 * (unit.star - 1));
      shots += 1;
    }
  }

  function draw(ctx, view) {
    const sx = (x) => view.cx + x * view.unit;
    const sy = (y) => view.cy + y * view.unit;
    ctx.save();
    for (const beam of beams) {
      ctx.globalAlpha = Math.min(1, beam.life / .18);
      ctx.strokeStyle = beam.color; ctx.lineWidth = 1.5 + beam.star;
      ctx.beginPath(); ctx.moveTo(sx(beam.x), sy(beam.y)); ctx.lineTo(sx(beam.tx), sy(beam.ty)); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const drawUnit = (unit, ghost = false) => {
      const spec = UNIT_TYPES[unit.type];
      const x = sx(unit.x), y = sy(unit.y), radius = 11 + unit.star * 2;
      if (planning && (selected === unit.id || ghost)) {
        ctx.fillStyle = `${spec.color}12`; ctx.strokeStyle = `${spec.color}66`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(x, y, (spec.range + .025 * (unit.star - 1)) * view.unit, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = "#112234"; ctx.strokeStyle = spec.color; ctx.lineWidth = unit.star;
      ctx.beginPath();
      for (let index = 0; index < 6; index += 1) {
        const angle = index * Math.PI / 3 - Math.PI / 6;
        const px = x + Math.cos(angle) * radius, py = y + Math.sin(angle) * radius;
        index ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = spec.color; ctx.textAlign = "center"; ctx.font = "bold 17px system-ui";
      ctx.fillText(spec.glyph, x, y + 5);
      ctx.font = "10px system-ui"; ctx.fillStyle = "#ffe29c"; ctx.fillText(stars(unit.star), x, y + radius + 12);
      if (planning) { ctx.fillStyle = "#d9ecff"; ctx.fillText(spec.name, x, y - radius - 6); }
    };
    for (const unit of deployed()) drawUnit(unit);
    const current = units.find((unit) => unit.id === selected);
    if (current && cursor) { ctx.globalAlpha = .65; drawUnit({ ...current, ...cursor }, true); }
    ctx.restore();
  }

  function save() {
    return { coins, earned, sequence, shots, merges, offers: offers.map((offer) => ({ ...offer })), units: units.map((unit) => ({ ...unit })) };
  }
  function restore(raw) {
    reset();
    if (!raw || typeof raw !== "object") return;
    const integer = (value, max = 1e8) => Number.isSafeInteger(value) && value >= 0 ? Math.min(max, value) : 0;
    coins = integer(raw.coins); earned = integer(raw.earned); shots = integer(raw.shots); merges = integer(raw.merges);
    const valid = Array.isArray(raw.units) ? raw.units : [];
    const ids = new Set();
    units = valid.slice(0, MAX_UNITS).filter((unit) => unit && KEYS.includes(unit.type) && [1, 2, 3].includes(unit.star)).map((unit) => {
      const placed = Boolean(unit.deployed) && Number.isFinite(unit.x) && Number.isFinite(unit.y) && Math.abs(unit.x) < 10 && Math.abs(unit.y) < 10 && Math.hypot(unit.x, unit.y) >= .1;
      let id = typeof unit.id === "string" && /^fleet-\d+$/.test(unit.id) && !ids.has(unit.id) ? unit.id : `fleet-${++sequence}`;
      while (ids.has(id)) id = `fleet-${++sequence}`;
      ids.add(id); sequence = Math.max(sequence, Number(id.slice(6)));
      return { id, type: unit.type, star: unit.star, x: placed ? unit.x : 0, y: placed ? unit.y : 0, deployed: placed, cooldown: Math.max(0, Math.min(3, Number(unit.cooldown) || 0)) };
    });
    deployed().slice(MAX_DEPLOYED).forEach((unit) => { unit.deployed = false; });
    offers = (Array.isArray(raw.offers) ? raw.offers : []).slice(0, 3).filter((offer) => offer && KEYS.includes(offer.type)).map((offer) => ({ type: offer.type, claimed: Boolean(offer.claimed) }));
    mergeCopies(); renderUi();
  }
  function reset() {
    coins = 0; earned = 0; units = []; offers = []; sequence = 0; beams = []; shots = 0; merges = 0;
    message = "击落陨石赚金币，8 金币招募 3 颗小行星。";
    close();
  }
  root?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-fleet]");
    if (!button || button.disabled) return;
    switch (button.dataset.fleet) {
      case "roll": roll(); break;
      case "claim": claim(Number(button.dataset.index)); break;
      case "select": select(button.dataset.id); break;
      case "recall": recall(button.dataset.id); break;
      case "close": close(); break;
    }
  });
  return {
    reward, roll, claim, select, place, recall, open, close, save, restore, reset, update, draw,
    isPlanning: () => planning,
    toggle: () => planning ? close() : open(),
    pointer: (point) => { cursor = point; },
    cancel: () => { selected = null; cursor = null; message = "选择背包里的小行星可部署或移动，也可继续招募。"; renderUi(); },
    // Debug-only helper, following the existing panel automation convention.
    grant: (type, count = 1) => { for (let i = 0; i < Math.min(30, count); i += 1) addUnit(type); },
    inspect: () => ({ ...save(), planning, selected, revision: FLEET_REVISION, maxDeployed: MAX_DEPLOYED, rollCost: ROLL_COST }),
    sync: () => { if (!active()) close(); },
  };
}
