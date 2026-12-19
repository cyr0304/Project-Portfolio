// Exercise the real bundled game, including its kill rewards and input wiring.
export function exerciseFleet(panel, { check, tick, key, elements, toScreen }) {
  const fleet = panel.fleet;
  panel.start(); tick(2); panel.clearAsteroids();
  check("an empty wallet cannot reroll", !fleet.roll() && fleet.inspect().coins === 0);
  for (let i = 0; i < 4; i += 1) {
    const id = panel.spawn("rock", { angle: i, distance: .32, speed: 0, hp: 1 });
    panel.damageAsteroid(id, 1);
  }
  check("four meteor kills deposit eight coins", fleet.inspect().coins === 8 && elements.get("stat-coins").textContent === "8");
  key("b");
  check("B opens the inventory and pauses combat planning", fleet.isPlanning());
  const elapsed = panel.snapshot().elapsed;
  tick(120);
  check("planning freezes enemy motion, spawn clock and run time", panel.snapshot().elapsed === elapsed);
  check("one roll spends exactly eight coins", fleet.roll() && fleet.inspect().coins === 0);
  check("one roll offers three distinct attack styles", fleet.inspect().offers.length === 3 && new Set(fleet.inspect().offers.map((offer) => offer.type)).size === 3);
  check("claiming is free and a slot can only be claimed once", fleet.claim(0) && !fleet.claim(0) && fleet.inspect().coins === 0);
  fleet.claim(1); fleet.claim(2);
  const first = fleet.inspect().units[0];
  fleet.select(first.id);
  check("deployment rejects the sun, off-map and non-finite coordinates", !fleet.place(0, 0) && !fleet.place(10, 10) && !fleet.place(NaN, .2));
  const p = toScreen(-.28, -.12);
  elements.get("stage").dispatch("pointerdown", { clientX: p.x, clientY: p.y });
  check("real canvas clicks deploy the selected inventory unit", fleet.inspect().units.find((unit) => unit.id === first.id)?.deployed === true);
  fleet.grant(first.type, 2);
  const merged = fleet.inspect().units.find((unit) => unit.id === first.id);
  check("three copies across board and bag combine and preserve the deployed position", merged?.star === 2 && merged.deployed && Math.abs(merged.x + .28) < .001);
  fleet.grant(first.type, 6);
  check("nine base copies recursively combine into one three-star", fleet.inspect().units.filter((unit) => unit.type === first.type).length === 1 && fleet.inspect().units.find((unit) => unit.id === first.id)?.star === 3);
  fleet.select(first.id); fleet.place(.27, .12);
  check("a three-star can be moved without losing its rank", fleet.inspect().units.find((unit) => unit.id === first.id)?.star === 3 && fleet.inspect().units.find((unit) => unit.id === first.id)?.x === .27);
  const saved = panel.persist();
  panel.start();
  check("starting a new run resets currency and fleet", fleet.inspect().units.length === 0 && fleet.inspect().coins === 0);
  check("v5 state restores currency, pending offers, units and positions", panel.restore(saved) && fleet.inspect().units.length === saved.fleet.units.length && fleet.inspect().offers.every((offer) => offer.claimed) && fleet.inspect().units.some((unit) => unit.star === 3 && unit.deployed));
  fleet.open(); fleet.recall(first.id);
  check("recalling returns a unit to the bag at its current star", !fleet.inspect().units.find((unit) => unit.id === first.id)?.deployed && fleet.inspect().units.find((unit) => unit.id === first.id)?.star === 3);
  fleet.close();

  for (const type of ["rapid", "blast", "chain", "frost", "pierce"]) {
    panel.start(); tick(2); panel.clearAsteroids();
    fleet.grant(type, 1);
    fleet.select(fleet.inspect().units[0].id); fleet.place(-.2, 0); fleet.close();
    const a = panel.spawn("rock", { angle: 0, distance: .14, speed: 0, hp: 50 });
    const b = panel.spawn("rock", { angle: 0, distance: .18, speed: 0, hp: 50 });
    if (type !== "pierce") {
      // Other units have a shorter range, so stage their targets inside it.
      panel.clearAsteroids();
      panel.spawn("rock", { angle: Math.PI / 2, distance: .14, speed: 0, hp: 50 });
      panel.spawn("rock", { angle: Math.PI / 2 + .12, distance: .16, speed: 0, hp: 50 });
    }
    tick(2);
    const enemies = panel.asteroids();
    check(`${type} deployed unit attacks automatically`, fleet.inspect().shots >= 1 && enemies.some((enemy) => enemy.hp < 50));
    if (["blast", "chain", "pierce"].includes(type)) check(`${type} hits multiple targets`, enemies.filter((enemy) => enemy.hp < 50).length === 2, JSON.stringify(enemies));
    if (type === "frost") check("frost applies a real slow timer", enemies.some((enemy) => enemy.slowTimer > 0));
    if (type === "rapid") check("rapid remains a single-target attack", enemies.filter((enemy) => enemy.hp < 50).length === 1);
    check(`${type} attack renders without frame errors`, panel.snapshot().errors.length === 0);
    void a; void b;
  }

  panel.start(); tick(2); panel.clearAsteroids();
  fleet.grant("rapid", 1);
  const id = fleet.inspect().units[0].id;
  fleet.select(id); fleet.place(-.2, 0); fleet.close();
  const victim = panel.spawn("rock", { angle: Math.PI, distance: .21, speed: 0, hp: 1 });
  tick(2);
  check("fleet kills feed the same score and coin economy", !panel.asteroids().some((enemy) => enemy.id === victim) && fleet.inspect().coins === 2 && panel.snapshot().destroyed === 1);
  const frozenBalance = fleet.inspect().coins;
  fleet.open();
  check("combat abilities cannot be used during planning", !panel.smartIntercept() && !panel.flare() && fleet.inspect().coins === frozenBalance);
  fleet.close();
  const capUnits = Array.from({ length: 9 }, (_, index) => ({ id: `fleet-${index + 1}`, type: "rapid", star: 3, deployed: false, x: 0, y: 0, cooldown: 0 }));
  fleet.restore({ units: capUnits, coins: 0, offers: [] });
  let placedCount = 0;
  for (let index = 0; index < 9; index += 1) {
    fleet.select(`fleet-${index + 1}`);
    const angle = index * Math.PI * 2 / 9;
    if (fleet.place(Math.cos(angle) * .24, Math.sin(angle) * .24)) placedCount += 1;
  }
  check("deployment is capped at eight and leaves the ninth in the bag", placedCount === 8 && fleet.inspect().units.filter((unit) => unit.deployed).length === 8);
  fleet.restore({ coins: -10, units: [{ type: "__proto__", star: 1 }, { id: "bad-id", type: "rapid", star: 9 }], offers: [{ type: "unknown" }] });
  check("corrupted fleet saves cannot create invalid units or negative currency", fleet.inspect().coins === 0 && fleet.inspect().units.length === 0 && fleet.inspect().offers.length === 0);
  panel.start(); tick(2); panel.clearAsteroids();
}
