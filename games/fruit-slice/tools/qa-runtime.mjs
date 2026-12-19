import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';
const local=createRequire(import.meta.url);
let playwright;
try { playwright=local('playwright'); }
catch { const bundled=createRequire(path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')); playwright=bundled('playwright'); }
export const chromium=playwright.chromium;
