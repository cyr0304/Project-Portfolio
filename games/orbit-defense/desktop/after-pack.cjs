const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== "win32") return;
  const root = path.resolve(__dirname, "..");
  const editor = path.join(root, "node_modules", "electron-winstaller", "vendor", "rcedit.exe");
  const executable = path.join(context.appOutDir, `${context.packager.appInfo.productName}.exe`);
  const icon = path.join(__dirname, "build", "icon.ico");
  const version = context.packager.appInfo.version;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "solar-rcedit-"));
  const tempExecutable = path.join(tempDir, "solar-defense.exe");
  const tempIcon = path.join(tempDir, "icon.ico");
  try {
    fs.copyFileSync(executable, tempExecutable);
    fs.copyFileSync(icon, tempIcon);
    const result = spawnSync(editor, [
      tempExecutable,
      "--set-icon", tempIcon,
      "--set-file-version", version,
      "--set-product-version", version,
      "--set-version-string", "ProductName", "双人行星防御",
      "--set-version-string", "FileDescription", "双人行星防御",
      "--set-version-string", "CompanyName", "cyr",
      "--set-version-string", "LegalCopyright", "Copyright © cyr",
    ], { stdio: "inherit", windowsHide: true });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`rcedit failed with exit code ${result.status}`);
    fs.copyFileSync(tempExecutable, executable);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
};
