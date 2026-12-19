/**
 * Codex Prism — Read-Only Live DOM & CSS Contract Probe for OpenAI Codex Desktop
 * Performs zero DOM mutations and collects zero user chat/credential text.
 * Licensed under GPL-3.0-only
 */
import { pathToFileURL } from 'node:url';
import { CdpSession, listEligiblePages } from '../cdp/transport.mjs';
import { discoverActiveCodexEndpoint } from '../platform/codex-env.mjs';

const REQUIRED_SELECTORS = Object.freeze({
  appShellFrame: '[data-app-shell-frame]',
  appShellSurface: '[data-app-shell-page-surface="true"]',
  appMenuBar: '[data-app-shell-application-menu-bar="true"]',
  appTitlebar: '[data-app-shell-titlebar="true"]',
  composerVariant: '[data-composer-surface-variant]',
  composerEditable: '[data-composer-surface-variant] :is(.ProseMirror, [contenteditable="true"], textarea)',
});

const OPTIONAL_SELECTORS = Object.freeze({
  userBubble: '.bg-user-message, [class*="_compactMessageBubble_"], [class*="_accentedBubble_"]',
  prismStyles: '#codex-prism-styles',
  prismDockHost: '#codex-prism-dock-host',
  prismMascotHost: '#codex-prism-mascot-host',
});

// Run in the renderer without collecting content. A collapsed sidebar and
// an unpinned dock are both valid, including in detached chat windows.
export function inspectPrismLayout() {
  const flags = document.documentElement.dataset;
  const visible = selector => [...document.querySelectorAll(selector)].filter(node =>
    !node.closest('[hidden],[data-app-shell-active-page="false"]') &&
    node.checkVisibility({ visibilityProperty: true }) && node.offsetWidth && node.offsetHeight);
  const [legacy] = visible('#root [data-app-shell-left-panel-appearance]');
  const [aside] = visible('#root [data-app-shell-workspace-row] > aside:has([data-sidebar-navigation-root])');
  const side = legacy || aside;
  const sidebarBlur = side ? getComputedStyle(side).backdropFilter.includes('blur(') : null;
  const bars = visible('#root header[data-app-shell-titlebar="true"]');
  const issues = [];
  if (flags.codexPrismEnabled === '1' && flags.codexPrismWallpaper === '1') {
    if (!side && visible('#root [data-app-shell-sidebar-open="true"] [data-app-shell-workspace-row] > aside').length)
      issues.push('sidebarSurface');
    if (sidebarBlur === false && flags.codexPrismPerfMode !== 'performance') issues.push('sidebarBlur');
  }
  if (flags.codexPrismDocked === '1' && bars.some(bar => {
    const row = bar.closest('[data-app-shell-workspace-row]');
    const r = bar.getBoundingClientRect();
    return row && r.top >= 20 && r.right > row.getBoundingClientRect().right + 1;
  })) issues.push('titlebarOverlap');
  return { sidebar: legacy ? 'legacy' : aside ? 'workspace' : null, sidebarBlur, visibleTitlebars: bars.length, issues };
}

export async function probeCodexCompat({ port = null } = {}) {
  let targetPort = port;
  if (!targetPort) {
    const ep = await discoverActiveCodexEndpoint({ verifyProcessOwner: true });
    if (!ep.reachable) {
      return { ok: false, error: 'codex_cdp_unreachable', message: 'Codex is not running with --remote-debugging-port' };
    }
    targetPort = ep.port;
  }

  const pages = await listEligiblePages(targetPort);
  if (pages.length === 0) {
    return { ok: false, error: 'no_eligible_codex_page', port: targetPort };
  }

  const page = pages[0];
  const session = new CdpSession(page.webSocketDebuggerUrl, targetPort);
  await session.connect();
  try {
    const expr = `(() => {
      const check = (map) => {
        const out = {};
        for (const [k, sel] of Object.entries(map)) {
          out[k] = document.querySelectorAll(sel).length;
        }
        return out;
      };
      return {
        theme: document.documentElement.getAttribute('data-theme'),
        windowType: document.documentElement.getAttribute('data-codex-window-type'),
        prismVersion: window.__codexPrismVersion || null,
        layout: (${inspectPrismLayout.toString()})(),
        required: check(${JSON.stringify(REQUIRED_SELECTORS)}),
        optional: check(${JSON.stringify(OPTIONAL_SELECTORS)}),
      };
    })()`;
    const res = await session.evaluate(expr);
    const missingRequired = Object.entries(res.required)
      .filter(([, cnt]) => cnt <= 0)
      .map(([k]) => k);
    return {
      ok: missingRequired.length === 0 && res.layout.issues.length === 0,
      port: targetPort,
      pageId: page.id,
      theme: res.theme,
      windowType: res.windowType,
      prismVersion: res.prismVersion,
      layout: res.layout,
      required: res.required,
      optional: res.optional,
      missingRequired,
    };
  } finally {
    session.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const res = await probeCodexCompat();
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}
