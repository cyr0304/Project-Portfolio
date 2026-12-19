const { app, BrowserWindow, Menu, dialog, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const pages = {
  home: path.join(__dirname, "index.html"),
  cap: path.join(projectRoot, "game", "dist", "solar-panel.html"),
  panda: path.join(projectRoot, "game-panda", "dist", "solar-panel.html"),
};

let mainWindow = null;
const smokeMode = process.argv.includes("--smoke");
if (smokeMode) {
  // Never overwrite the player's run or records while validating the software.
  app.setPath("userData", fs.mkdtempSync(path.join(app.getPath("temp"), "solar-fleet-smoke-")));
}

function loadPage(name) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.loadFile(pages[name] || pages.home);
}

function createMenu() {
  return Menu.buildFromTemplate([
    {
      label: "游戏",
      submenu: [
        { label: "选择太阳", accelerator: "Alt+Left", click: () => loadPage("home") },
        { type: "separator" },
        { label: "橙帽秋游版", click: () => loadPage("cap") },
        { label: "熊猫镜中自拍版", click: () => loadPage("panda") },
        { type: "separator" },
        { role: "quit", label: "退出" },
      ],
    },
    {
      label: "显示",
      submenu: [
        { role: "togglefullscreen", label: "全屏", accelerator: "F11" },
        { role: "reload", label: "重新载入" },
        { role: "resetZoom", label: "恢复缩放" },
        { role: "zoomIn", label: "放大" },
        { role: "zoomOut", label: "缩小" },
      ],
    },
    {
      label: "帮助",
      submenu: [
        {
          label: "玩法说明",
          click: () => dialog.showMessageBox(mainWindow, {
            type: "info",
            title: "双人行星防御",
            message: "中后期先看 #1–#3 危机航路",
            detail: "按 B 打开背包：击杀赚金币，8 金币刷新 3 个可领取的小行星。选择小行星后点击战场部署。3 个同种同星自动升星（最高 3 星）。布阵时战斗暂停。\n\n按 Q 或点击右上角 ◎ 智能拦截头号威胁。第 4 级后危机堆叠会进入战术聚焦：敌人减速并暂停刷怪。\n\nAlt+← 随时返回人物选择。",
            buttons: ["知道了"],
          }),
        },
        {
          label: "打开项目说明",
          click: () => shell.openPath(path.join(projectRoot, "README.md")),
        },
        { type: "separator" },
        {
          label: "关于",
          click: () => dialog.showMessageBox(mainWindow, {
            type: "info",
            title: "关于双人行星防御",
            message: `双人行星防御 ${app.getVersion()}`,
            detail: "橙帽秋游版 · 熊猫镜中自拍版\n共享危机导航，角色机制与战绩相互独立。",
            buttons: ["确定"],
          }),
        },
      ],
    },
  ]);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 920,
    minHeight: 640,
    backgroundColor: "#030812",
    title: "双人行星防御",
    icon: path.join(__dirname, "build", "icon.ico"),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (targetUrl.startsWith("file://")) return;
    event.preventDefault();
  });
  mainWindow.once("ready-to-show", () => mainWindow.show());
  mainWindow.on("closed", () => { mainWindow = null; });
  Menu.setApplicationMenu(createMenu());
  loadPage("home");
}

async function runSmokeTest() {
  const report = { version: app.getVersion(), checks: {}, errors: [] };
  const testWindow = new BrowserWindow({
    width: 1280, height: 840,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  try {
    await testWindow.loadFile(pages.home);
    report.checks.home = await testWindow.webContents.executeJavaScript(`({
      title: document.title,
      cards: document.querySelectorAll('.card').length,
      links: [...document.querySelectorAll('a.play')].length,
      imagesReady: [...document.images].every((image) => image.complete && image.naturalWidth > 0)
    })`);
    for (const name of ["cap", "panda"]) {
      await testWindow.loadFile(pages[name]);
      report.checks[name] = await testWindow.webContents.executeJavaScript(`(() => {
        const panel = window.__solarPanel;
        const snapshot = panel?.snapshot?.();
        return {
          panel: Boolean(panel),
          phase: snapshot?.phase,
          gameplayRevision: snapshot?.gameplayRevision,
          threatHud: Boolean(document.getElementById('stat-threat')),
          focusButton: Boolean(document.getElementById('btn-focus')),
          fleetUi: Boolean(document.getElementById('btn-fleet')) && Boolean(document.getElementById('fleet-panel')),
          fleetRevision: panel.fleet?.inspect?.().revision,
          portraitInlined: panel?.portrait?.().src?.startsWith('data:image/svg+xml;base64,') === true
        };
      })()`);
      const { prepareFleetScene, checkRestoredScene } = require("./fleet-smoke.cjs");
      report.checks[name].fleetFlow = await prepareFleetScene(testWindow);
      const reportArg = process.argv.find((arg) => arg.startsWith("--smoke-report="));
      if (reportArg) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        const capture = await testWindow.webContents.capturePage();
        fs.writeFileSync(path.join(path.dirname(path.resolve(reportArg.slice("--smoke-report=".length))), `fleet-${name}.png`), capture.toPNG());
      }
      await testWindow.loadFile(pages[name]);
      report.checks[name].restoredFleet = await checkRestoredScene(testWindow);
    }
    const home = report.checks.home;
    const games = [report.checks.cap, report.checks.panda];
    report.ok = home.title === "双人行星防御" && home.cards === 2 && home.links === 2 && home.imagesReady &&
      games.every((game) => game.panel && game.phase === "ready" && game.gameplayRevision === "coin-fleet-v1" &&
        game.threatHud && game.focusButton && game.portraitInlined && game.fleetUi && game.fleetRevision === "coin-fleet-v1" &&
        game.fleetFlow.opened && game.fleetFlow.threeOffers && game.fleetFlow.placed && game.fleetFlow.starUpgrade && game.fleetFlow.coins === 2 && game.fleetFlow.errors.length === 0 &&
        game.restoredFleet.paused && game.restoredFleet.coins === 2 && game.restoredFleet.threeStarDeployed && game.restoredFleet.claimedOffers && game.restoredFleet.errors.length === 0);
  } catch (error) {
    report.ok = false;
    report.errors.push(error?.stack || String(error));
  } finally {
    const reportArg = process.argv.find((arg) => arg.startsWith("--smoke-report="));
    if (reportArg) fs.writeFileSync(path.resolve(reportArg.slice("--smoke-report=".length)), JSON.stringify(report, null, 2));
    testWindow.destroy();
    app.exit(report.ok ? 0 : 1);
  }
}

app.setAppUserModelId("com.cyr.solarDefenseDuo");
app.whenReady().then(() => {
  if (smokeMode) return runSmokeTest();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => app.quit());

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});
