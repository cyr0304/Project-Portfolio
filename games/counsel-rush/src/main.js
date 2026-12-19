import { Game } from './game.js';

function boot() {
  const canvas = document.getElementById('game-canvas');
  try {
    const game = new Game(canvas);
    window.__game = game;
  } catch (error) {
    console.error('[COUNSEL RUSH] failed to boot', error);
    const loader = document.getElementById('loader');
    if (loader) {
      loader.classList.remove('is-done');
      loader.innerHTML = `
        <div class="loader-mark">CR</div>
        <div class="loader-rule"><i></i></div>
        <p style="max-width:340px;line-height:1.8;text-align:center;letter-spacing:.12em">
          无法创建游戏画面。请确认浏览器已开启 WebGL，
          然后刷新页面再试一次。
        </p>
      `;
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
