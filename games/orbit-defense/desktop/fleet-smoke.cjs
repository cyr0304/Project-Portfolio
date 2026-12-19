// Runs inside the real Electron renderer, using DOM buttons and canvas input.
exports.prepareFleetScene = async function prepareFleetScene(win) {
  return win.webContents.executeJavaScript(`(${rendererScenario.toString()})()`);
};

async function rendererScenario() {
  const panel = window.__solarPanel;
  for (let attempt = 0; attempt < 60 && !panel.snapshot().browserStore; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  panel.start(); panel.clearAsteroids();
  for (let i = 0; i < 5; i += 1) {
    const id = panel.spawn("rock", { angle: i, distance: .34, speed: 0, hp: 1 });
    panel.damageAsteroid(id, 1);
  }
  document.getElementById("btn-fleet").click();
  const opened = !document.getElementById("fleet-panel").classList.contains("hidden");
  document.querySelector('[data-fleet="roll"]').click();
  const offers = [...document.querySelectorAll('[data-fleet="claim"]')];
  const threeOffers = offers.length === 3;
  for (let index = 0; index < 3; index += 1) document.querySelector(`[data-fleet="claim"][data-index="${index}"]`).click();
  const original = panel.fleet.inspect().units[0];
  document.querySelector(`[data-fleet="select"][data-id="${original.id}"]`).click();
  const canvas = document.getElementById("stage");
  const rect = canvas.getBoundingClientRect(), unit = Math.min(rect.width, rect.height);
  canvas.dispatchEvent(new PointerEvent("pointerdown", {
    clientX: rect.left + rect.width / 2 - .28 * unit,
    clientY: rect.top + rect.height / 2 - .14 * unit,
    bubbles: true,
  }));
  panel.fleet.grant(original.type, 8);
  const promoted = panel.fleet.inspect().units.find((item) => item.id === original.id);
  const starUpgrade = promoted?.star === 3 && promoted.deployed;
  const placed = Math.abs(promoted?.x + .28) < .001;
  for (const type of ["rapid", "blast", "chain", "frost", "pierce"]) {
    if (!panel.fleet.inspect().units.some((item) => item.type === type)) panel.fleet.grant(type, 1);
  }
  const positions = [[.29, -.2], [.3, .17], [-.28, .21], [-.08, .31], [.12, -.31]];
  let positionIndex = 0;
  for (const item of panel.fleet.inspect().units) {
    if (item.id === original.id || positionIndex >= positions.length) continue;
    const [x, y] = positions[positionIndex++];
    panel.fleet.select(item.id); panel.fleet.place(x, y);
  }
  panel.clearAsteroids();
  for (let i = 0; i < 5; i += 1) panel.spawn("rock", { angle: i * 1.1, distance: .4, speed: .025, hp: 4 });
  panel.fleet.cancel();
  return {
    opened, threeOffers, placed, starUpgrade,
    coins: panel.fleet.inspect().coins,
    deployed: panel.fleet.inspect().units.filter((item) => item.deployed).length,
    unitCount: panel.fleet.inspect().units.length,
    selected: panel.fleet.inspect().selected,
    errors: panel.snapshot().errors,
  };
}

exports.checkRestoredScene = async function checkRestoredScene(win) {
  return win.webContents.executeJavaScript(`(async () => {
    for (let i = 0; i < 60 && !window.__solarPanel.snapshot().browserStore; i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    const panel = window.__solarPanel;
    const fleet = panel.fleet.inspect();
    return {
      paused: panel.snapshot().phase === "paused",
      coins: fleet.coins,
      units: fleet.units.length,
      threeStarDeployed: fleet.units.some((unit) => unit.star === 3 && unit.deployed),
      claimedOffers: fleet.offers.length === 3 && fleet.offers.every((offer) => offer.claimed),
      errors: panel.snapshot().errors,
    };
  })()`);
};
