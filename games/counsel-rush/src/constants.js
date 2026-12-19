export const LANES = [-3.2, 0, 3.2];
export const LANE_HALF = 1.6;
export const ROAD_HALF = 4.9;
export const SPAWN_Z = -155;
export const DESPAWN_Z = 16;
export const PLAYER_Z = 0;

export const COLORS = {
  gold: 0xd8b36c,
  goldDeep: 0xa97f3c,
  cream: 0xf4ead8,
  red: 0xa64137,
  navy: 0x182433,
  cyan: 0x71e6ff,
  violet: 0xb084ff,
  orange: 0xff8b3d,
  asphalt: 0x24272b,
};

export const POWER = {
  boost: { duration: 6.0, label: '加速', color: '#ffb45c', icon: '⚡' },
  shield: { duration: 12.0, label: '护盾', color: '#7de5ff', icon: '◇' },
  magnet: { duration: 9.0, label: '磁吸', color: '#c39bff', icon: '∩' },
  double: { duration: 10.0, label: '双倍计费', color: '#ffd77a', icon: '×2' },
};

export const BEST_KEY = 'counsel-rush-best-v2';
export const MUTE_KEY = 'counsel-rush-muted-v1';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const choice = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
