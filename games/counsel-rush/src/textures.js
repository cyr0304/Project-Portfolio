import * as THREE from 'three';

const cache = new Map();

function canvasTexture(key, width, height, draw, { repeat = [1, 1], srgb = true, wrap = true } = {}) {
  if (cache.has(key)) return cache.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.repeat.set(repeat[0], repeat[1]);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function asphaltTexture() {
  return canvasTexture('asphalt', 512, 1024, (ctx, w, h) => {
    const rng = mulberry32(41);
    ctx.fillStyle = '#292c30';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 32000; i++) {
      const v = 26 + Math.floor(rng() * 28);
      ctx.fillStyle = `rgba(${v},${v + 1},${v + 3},${0.12 + rng() * 0.32})`;
      const s = rng() * 2.2 + 0.3;
      ctx.fillRect(rng() * w, rng() * h, s, s);
    }
    for (let i = 0; i < 20; i++) {
      ctx.strokeStyle = `rgba(12,14,16,${0.12 + rng() * 0.12})`;
      ctx.lineWidth = 1 + rng() * 2;
      ctx.beginPath();
      let x = rng() * w;
      let y = rng() * h;
      ctx.moveTo(x, y);
      for (let j = 0; j < 5; j++) {
        x += (rng() - 0.5) * 45;
        y += rng() * 70;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(0,0,0,.3)');
    grad.addColorStop(0.16, 'rgba(255,255,255,.02)');
    grad.addColorStop(0.5, 'rgba(255,255,255,.04)');
    grad.addColorStop(0.84, 'rgba(255,255,255,.02)');
    grad.addColorStop(1, 'rgba(0,0,0,.3)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(10,11,12,${0.04 + rng() * 0.08})`;
      ctx.beginPath();
      ctx.ellipse(rng() * w, rng() * h, 13 + rng() * 44, 8 + rng() * 26, rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeat: [1.4, 11] });
}

export function sidewalkTexture() {
  return canvasTexture('sidewalk', 256, 512, (ctx, w, h) => {
    const rng = mulberry32(77);
    ctx.fillStyle = '#918a7d';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 7000; i++) {
      const v = 100 + Math.floor(rng() * 55);
      ctx.fillStyle = `rgba(${v},${v - 3},${v - 10},${0.08 + rng() * 0.16})`;
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 2, 1 + rng() * 2);
    }
    ctx.strokeStyle = 'rgba(52,49,44,.5)';
    ctx.lineWidth = 3;
    for (let y = 0; y <= h; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(w * 0.5, 0);
    ctx.lineTo(w * 0.5, h);
    ctx.stroke();
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = `rgba(40,37,33,${0.05 + rng() * 0.08})`;
      ctx.beginPath();
      ctx.ellipse(rng() * w, rng() * h, 6 + rng() * 24, 3 + rng() * 12, rng(), 0, Math.PI * 2);
      ctx.fill();
    }
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(60,55,48,.26)');
    grad.addColorStop(0.5, 'rgba(255,255,255,.04)');
    grad.addColorStop(1, 'rgba(60,55,48,.26)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }, { repeat: [1.2, 14] });
}

function drawWindows(ctx, x, y, w, h, lit, rng) {
  if (lit) {
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, 'rgba(255,220,157,.98)');
    g.addColorStop(1, 'rgba(214,151,78,.9)');
    ctx.fillStyle = g;
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, 'rgba(26,38,48,.92)');
    g.addColorStop(0.55, 'rgba(48,65,76,.82)');
    g.addColorStop(1, 'rgba(18,28,36,.95)');
    ctx.fillStyle = g;
  }
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.1)';
  ctx.fillRect(x, y, w, 1);
  ctx.fillStyle = 'rgba(8,10,12,.35)';
  ctx.fillRect(x + w * 0.47, y, 1.2, h);
  if (!lit && rng() > 0.82) {
    ctx.fillStyle = 'rgba(255,203,127,.55)';
    ctx.fillRect(x + 2, y + 2, w * 0.45, h * 0.4);
  }
  if (rng() > 0.94) {
    ctx.fillStyle = 'rgba(255,250,230,.7)';
    ctx.fillRect(x + 1, y + h - 3, w - 2, 2);
  }
}

function facadeTexture(style) {
  const config = {
    limestone: { bg: '#b7a891', bg2: '#91836f', frame: '#d1c4ad', win: '#23333d', cols: 6, rows: 14, seed: 11 },
    brick: { bg: '#8a5748', bg2: '#683f35', frame: '#b9957f', win: '#26343a', cols: 7, rows: 15, seed: 22 },
    glass: { bg: '#627e8a', bg2: '#38525f', frame: '#89a3ab', win: '#29444f', cols: 8, rows: 17, seed: 33 },
    deco: { bg: '#c0af91', bg2: '#9c896c', frame: '#ded0b5', win: '#25343d', cols: 5, rows: 13, seed: 44 },
    modern: { bg: '#42484b', bg2: '#292f33', frame: '#737a7b', win: '#1d2b31', cols: 8, rows: 18, seed: 55 },
    brownstone: { bg: '#765049', bg2: '#553832', frame: '#a77c6b', win: '#28363b', cols: 5, rows: 10, seed: 66 },
  }[style];
  const { cols, rows, seed } = config;
  return canvasTexture(`facade-${style}`, 256, 512, (ctx, w, h) => {
    const rng = mulberry32(seed);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, config.bg2);
    g.addColorStop(0.5, config.bg);
    g.addColorStop(1, config.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 2200; i++) {
      ctx.fillStyle = `rgba(${rng() > 0.5 ? '255,255,255' : '22,20,17'},${0.015 + rng() * 0.035})`;
      ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
    }

    if (style === 'glass') {
      for (let row = 0; row < rows; row++) {
        const y = 10 + row * ((h - 22) / rows);
        const floorH = (h - 22) / rows;
        ctx.fillStyle = 'rgba(255,255,255,.17)';
        ctx.fillRect(0, y, w, 1.5);
        for (let col = 0; col < cols; col++) {
          const x = 5 + col * ((w - 10) / cols);
          const cw = (w - 14) / cols;
          const lit = rng() > 0.84;
          const wg = ctx.createLinearGradient(x, y, x + cw, y + floorH);
          if (lit) {
            wg.addColorStop(0, 'rgba(255,211,143,.9)');
            wg.addColorStop(1, 'rgba(191,127,70,.72)');
          } else {
            wg.addColorStop(0, 'rgba(135,184,195,.65)');
            wg.addColorStop(0.5, 'rgba(42,72,84,.88)');
            wg.addColorStop(1, 'rgba(112,154,163,.55)');
          }
          ctx.fillStyle = wg;
          ctx.fillRect(x, y + 4, cw, floorH - 7);
        }
      }
      ctx.fillStyle = 'rgba(237,246,245,.17)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.12);
      ctx.lineTo(w, h * 0.02);
      ctx.lineTo(w, h * 0.12);
      ctx.lineTo(0, h * 0.24);
      ctx.fill();
      return;
    }

    const marginX = 14;
    const usableW = w - marginX * 2;
    const cw = usableW / cols;
    const floorH = (h - 20) / rows;
    for (let row = 0; row < rows; row++) {
      const y = 12 + row * floorH;
      ctx.fillStyle = `rgba(30,26,22,${style === 'modern' ? 0.08 : 0.16})`;
      ctx.fillRect(0, y + floorH - 2, w, 2);
      for (let col = 0; col < cols; col++) {
        const x = marginX + col * cw + cw * 0.17;
        const ww = cw * 0.66;
        const wh = floorH * 0.58;
        ctx.fillStyle = config.frame;
        ctx.fillRect(x - 2, y + floorH * 0.16 - 2, ww + 4, wh + 4);
        drawWindows(ctx, x, y + floorH * 0.16, ww, wh, rng() > (style === 'modern' ? 0.82 : 0.86), rng);
        ctx.fillStyle = 'rgba(18,15,12,.26)';
        ctx.fillRect(x - 4, y + floorH * 0.16 + wh + 1, ww + 8, 2.5);
      }
    }

    if (style === 'deco') {
      ctx.fillStyle = 'rgba(232,218,190,.3)';
      for (let col = 0; col < cols; col++) {
        const x = marginX + col * cw;
        ctx.fillRect(x - 1, 0, 2, h);
      }
    }
    if (style === 'brick') {
      for (let y = 0; y < h; y += 9) {
        ctx.fillStyle = `rgba(37,22,19,${0.04 + rng() * 0.045})`;
        ctx.fillRect(0, y, w, 1);
      }
    }
    const shade = ctx.createLinearGradient(0, 0, 0, h);
    shade.addColorStop(0, 'rgba(21,20,20,.36)');
    shade.addColorStop(0.15, 'rgba(21,20,20,.03)');
    shade.addColorStop(0.84, 'rgba(11,12,12,.04)');
    shade.addColorStop(1, 'rgba(11,12,12,.46)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  }, { wrap: false });
}

export function getFacadeTexture(style) {
  return facadeTexture(style);
}

export const facadeStyles = ['limestone', 'brick', 'glass', 'deco', 'modern', 'brownstone'];

export function signTexture(key, main, sub = '', options = {}) {
  const {
    bg = '#1b252d',
    fg = '#f3e8d2',
    accent = '#d8b36c',
    width = 512,
    height = 256,
    font = '700 92px Georgia, serif',
    align = 'center',
    border = true,
  } = options;
  return canvasTexture(`sign-${key}-${main}-${sub}`, width, height, (ctx, w, h) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (border) {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 8;
      ctx.strokeRect(10, 10, w - 20, h - 20);
    }
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fg;
    ctx.font = font;
    ctx.fillText(main, align === 'center' ? w / 2 : 34, h * (sub ? 0.42 : 0.52));
    if (sub) {
      ctx.fillStyle = accent;
      ctx.font = '500 34px Bahnschrift, "Segoe UI", sans-serif';
      ctx.letterSpacing = '8px';
      ctx.fillText(sub, align === 'center' ? w / 2 : 36, h * 0.71);
    }
    const glow = ctx.createLinearGradient(0, 0, 0, h);
    glow.addColorStop(0, 'rgba(255,255,255,.08)');
    glow.addColorStop(0.5, 'rgba(255,255,255,.01)');
    glow.addColorStop(1, 'rgba(0,0,0,.2)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }, { wrap: false });
}

export function billboardTexture(key, main, sub, bg = '#7d2431', fg = '#fff4dd') {
  return canvasTexture(`billboard-${key}`, 512, 640, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, bg);
    g.addColorStop(1, '#171d22');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 0.18;
    for (let i = 0; i < 16; i++) {
      ctx.strokeStyle = fg;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-50, i * 48);
      ctx.lineTo(w + 50, i * 48 - 140);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'center';
    ctx.fillStyle = fg;
    ctx.font = 'italic 800 84px Georgia, serif';
    ctx.fillText(main, w / 2, h * 0.45);
    ctx.fillStyle = 'rgba(255,244,221,.75)';
    ctx.font = '500 25px Bahnschrift, "Segoe UI", sans-serif';
    ctx.letterSpacing = '5px';
    ctx.fillText(sub, w / 2, h * 0.58);
    ctx.strokeStyle = 'rgba(255,244,221,.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.fillRect(0, h - 52, w, 52);
    ctx.fillStyle = fg;
    ctx.font = '500 18px Bahnschrift, "Segoe UI", sans-serif';
    ctx.letterSpacing = '10px';
    ctx.fillText('MIDTOWN · NEW YORK', w / 2, h - 24);
  }, { wrap: false });
}

export function hazardTexture() {
  return canvasTexture('hazard', 256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#ef8c27';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#272521';
    for (let x = -w; x < w * 2; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 34, 0);
      ctx.lineTo(x + 34 + h, h);
      ctx.lineTo(x + h, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    ctx.fillRect(0, 0, w, 7);
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.fillRect(0, h - 7, w, 7);
  }, { repeat: [2, 1] });
}

export function coinTexture() {
  return canvasTexture('coin-face', 256, 256, (ctx, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx - 22, cy - 30, 8, cx, cy, 120);
    g.addColorStop(0, '#fff2b8');
    g.addColorStop(0.36, '#eac46d');
    g.addColorStop(0.8, '#b4832e');
    g.addColorStop(1, '#80581e');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,245,190,.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy, 103, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(100,67,17,.8)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 92, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(120,80,22,.92)';
    ctx.font = '800 116px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('$', cx, cy + 5);
    ctx.strokeStyle = 'rgba(255,247,206,.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 60, 0.2, Math.PI * 1.2);
    ctx.stroke();
  }, { wrap: false });
}

export function powerIconTexture(type) {
  return canvasTexture(`power-${type}`, 256, 256, (ctx, w, h) => {
    const palette = {
      boost: ['#ffd384', '#f18b32'],
      shield: ['#baf6ff', '#3aaec9'],
      magnet: ['#e3c9ff', '#8e5ee8'],
      double: ['#ffe7a4', '#d5a647'],
    }[type];
    const g = ctx.createRadialGradient(w / 2 - 30, h / 2 - 40, 4, w / 2, h / 2, 112);
    g.addColorStop(0, palette[0]);
    g.addColorStop(1, palette[1]);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 104, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.78)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 96, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(24,28,32,.72)';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.fillStyle = 'rgba(20,24,28,.92)';
    if (type === 'boost') {
      ctx.beginPath();
      ctx.moveTo(146, 44);
      ctx.lineTo(94, 136);
      ctx.lineTo(130, 136);
      ctx.lineTo(105, 212);
      ctx.lineTo(174, 111);
      ctx.lineTo(137, 111);
      ctx.closePath();
      ctx.fill();
    } else if (type === 'shield') {
      ctx.beginPath();
      ctx.moveTo(128, 44);
      ctx.lineTo(188, 72);
      ctx.lineTo(181, 142);
      ctx.quadraticCurveTo(168, 188, 128, 212);
      ctx.quadraticCurveTo(88, 188, 75, 142);
      ctx.lineTo(68, 72);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(98, 124);
      ctx.lineTo(120, 146);
      ctx.lineTo(160, 102);
      ctx.stroke();
    } else if (type === 'magnet') {
      ctx.beginPath();
      ctx.arc(128, 118, 52, Math.PI, 0);
      ctx.lineTo(180, 184);
      ctx.lineTo(148, 184);
      ctx.lineTo(148, 140);
      ctx.arc(128, 140, 20, 0, Math.PI, true);
      ctx.lineTo(108, 184);
      ctx.lineTo(76, 184);
      ctx.lineTo(76, 118);
      ctx.stroke();
    } else {
      ctx.font = '900 120px Bahnschrift, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2×', 128, 134);
    }
  }, { wrap: false });
}

export function particleTexture() {
  return canvasTexture('particle', 64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,.65)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, { wrap: false, srgb: false });
}

export function graffitiTexture(key, text, color = '#e7c567') {
  return canvasTexture(`graffiti-${key}`, 512, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-0.08);
    ctx.font = 'italic 900 116px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.strokeStyle = 'rgba(20,20,20,.75)';
    ctx.lineWidth = 14;
    ctx.strokeText(text, 0, 0);
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.font = 'italic 900 112px Georgia, serif';
    ctx.fillText(text, -3, -5);
    ctx.restore();
  }, { wrap: false });
}

export function disposeTextureCache() {
  for (const texture of cache.values()) texture.dispose();
  cache.clear();
}
