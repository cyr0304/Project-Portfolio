/* 敌方 AI：撤退 / 对拼 / 推线 三段式决策 */
(function () {
  const LA = window.LA;

  LA.AI = {
    update(bot, world, dt) {
      if (bot.dead) return;
      if (bot._aiT == null) bot._aiT = 0;
      bot._aiT -= dt;
      if (bot._aiT > 0) return;
      bot._aiT = 0.25 + Math.random() * 0.15;

      // 自动买装备（约每 4 秒评估一次）
      bot._buyT = bot._buyT == null ? 2 : bot._buyT - 0.3;
      if (bot._buyT <= 0) {
        bot._buyT = 4;
        LA.Game.botBuy(bot);
      }

      const foe = world.champs[1 - bot.team];
      const ownBase = world.bases[bot.team];
      const d = foe && !foe.dead ? LA.dist(bot, foe) : 1e9;
      const lowHp = bot.hp / bot.maxHp < 0.32;
      const enemyTower = world.towers.find((t) => t.team !== bot.team && t.hp > 0);
      const nearEnemyTower = enemyTower && LA.dist(bot, enemyTower) < enemyTower.range + 60;
      const alliedMinionNear = world.minions.some((m) => m.team === bot.team && m.hp > 0 && LA.dist(m, bot) < 360);

      // 1) 撤退：残血，或孤身压进敌方塔下
      if (lowHp || (nearEnemyTower && !alliedMinionNear)) {
        bot.order = { type: 'move', x: ownBase.x, y: ownBase.y + (bot.team === 0 ? -90 : 90) };
        return;
      }

      // 2) 与玩家交战：追打 + 按冷却丢技能
      if (foe && !foe.dead && d < 950) {
        bot.order = { type: 'attack', target: foe };
        const aim = { x: foe.x + (Math.random() * 50 - 25), y: foe.y + (Math.random() * 50 - 25) };
        if (bot.cds[0] <= 0 && d < 900 && Math.random() < 0.55) bot.cast(0, world, aim.x, aim.y);
        if (bot.cds[1] <= 0 && d < 220 && Math.random() < 0.6) bot.cast(1, world, aim.x, aim.y);
        if (bot.cds[2] <= 0 && d > 280 && d < 620 && Math.random() < 0.25) bot.cast(2, world, aim.x, aim.y);
        if (bot.cds[3] <= 0 && d < 430 && Math.random() < 0.75) bot.cast(3, world, aim.x, aim.y);
        return;
      }

      // 3) 推线：优先打单位，其次打塔，否则跟着兵线推进
      const unit = LA.pickTarget(world, bot, 520, false);
      if (unit) {
        bot.order = { type: 'attack', target: unit };
        return;
      }
      const struct = LA.pickTarget(world, bot, bot.range + 60, true);
      if (struct && (struct.kind === 'tower' || struct.kind === 'base')) {
        bot.order = { type: 'attack', target: struct };
        return;
      }
      const allies = world.minions.filter((m) => m.team === bot.team && m.hp > 0);
      let goal;
      if (allies.length) {
        const front = allies.reduce((a, b) => (bot.team === 0 ? (a.y < b.y ? a : b) : (a.y > b.y ? a : b)));
        goal = { x: front.x, y: front.y + (bot.team === 0 ? 70 : -70) };
      } else {
        goal = { x: LA.CFG.laneX, y: LA.H / 2 + (bot.team === 0 ? 60 : -60) };
      }
      bot.order = { type: 'move', x: goal.x, y: goal.y };
    },
  };
})();
