import * as THREE from 'three';
import {
  LANES, SPAWN_Z, POWER, rand, randInt, choice, clamp, lerp, damp,
} from './constants.js';
import { mergeStaticMeshes } from './merge.js';
import {
  hazardTexture, signTexture, powerIconTexture, coinTexture, graffitiTexture, particleTexture,
} from './textures.js';

const FULL_TYPES = ['taxi', 'dumpster', 'cart'];
const LOW_TYPES = ['barrier', 'cones'];
const OVER_TYPES = ['scaffold'];

function m(color, roughness = 0.7, metalness = 0.05, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

function bx(w, h, d, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function glowSprite(color, scale = 1.2, opacity = 0.45) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: particleTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

export class ObstacleManager {
  constructor(scene, effects) {
    this.scene = scene;
    this.effects = effects;
    this.obstacles = [];
    this.coins = [];
    this.powerups = [];
    this.pools = new Map();
    this.coinPool = [];
    this.powerPool = new Map();
    this.activeRows = [];
    this.animTime = 0;
    this.distanceSinceSpawn = 0;
    this.totalDistance = 0;
    this.rowCount = 0;
    this.nextPowerupRow = 4;
    this.difficulty = 0;
    this.spawned = false;

    this.materials = {
      taxi: m(0xe4ac22, 0.38, 0.18),
      taxiDark: m(0x1f2427, 0.28, 0.25),
      glass: m(0x18242a, 0.16, 0.45),
      tire: m(0x141516, 0.88),
      chrome: m(0xa9aaaa, 0.25, 0.8),
      headlight: new THREE.MeshBasicMaterial({ color: 0xfff2c5 }),
      brake: new THREE.MeshBasicMaterial({ color: 0xff3b25 }),
      orange: m(0xdb6d23, 0.72),
      white: m(0xe9e2d1, 0.74),
      dark: m(0x222629, 0.68),
      dumpster: m(0x315540, 0.6, 0.28),
      dumpsterDark: m(0x213c2e, 0.55, 0.35),
      metal: m(0x767d79, 0.38, 0.6),
      wood: m(0x8b6239, 0.86),
      green: m(0x264d36, 0.8),
      red: m(0x8e2e2b, 0.7),
      lightAmber: new THREE.MeshBasicMaterial({ color: 0xffa72e }),
      lightRed: new THREE.MeshBasicMaterial({ color: 0xff3f33 }),
    };
    this.hazardMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.8 });
    this.coinFace = coinTexture();
    this.coinMat = new THREE.MeshStandardMaterial({
      map: this.coinFace, color: 0xffe0a0, roughness: 0.24, metalness: 0.72,
      emissive: 0x6a440d, emissiveIntensity: 0.5,
    });
    this.powerIcons = {};
    for (const type of Object.keys(POWER)) this.powerIcons[type] = powerIconTexture(type);
  }

  clear() {
    for (const obj of this.obstacles) this.releaseObject(obj);
    for (const coin of this.coins) this.releaseCoin(coin);
    for (const power of this.powerups) this.releasePowerup(power);
    this.obstacles = [];
    this.coins = [];
    this.powerups = [];
    this.activeRows = [];
    this.distanceSinceSpawn = 0;
    this.totalDistance = 0;
    this.rowCount = 0;
    this.difficulty = 0;
    this.spawned = false;
  }

  reset() {
    this.clear();
    this.nextPowerupRow = randInt(3, 5);
    this.spawned = true;
    this.animTime = 0;
    const rows = [-46, -82, -118, -150];
    rows.forEach((z, i) => this.spawnRow(z, i < 2 ? 0 : 0.03, i === 0));
  }

  setSpawned(value) {
    this.spawned = value;
  }

  getDifficulty() {
    return clamp(this.totalDistance / 2400, 0, 1);
  }

  update(dt, speed, player, { collide = true, spawn = true } = {}) {
    this.animTime += dt;
    const dz = speed * dt;
    const events = [];
    this.difficulty = this.getDifficulty();

    for (const obj of this.obstacles) {
      const g = obj.group;
      const prevZ = g.position.z;
      g.position.z += dz;
      this.animateObstacle(obj, dt);
      if (obj.spawnScale < 1) {
        obj.spawnScale = damp(obj.spawnScale, 1, 10, dt);
        g.scale.setScalar(obj.spawnScale);
      }

      if (collide && !obj.hit && !obj.resolved && !player.invulnerable) {
        const dx = Math.abs(player.x - g.position.x);
        const overlapX = dx < obj.halfWidth + 0.34;
        const overlapZ = prevZ - obj.halfDepth <= 0.38 && g.position.z + obj.halfDepth >= -0.38;
        if (overlapX && overlapZ) {
          let safe = false;
          if (obj.dodge === 'jump') safe = player.jumpY > obj.jumpClear;
          else if (obj.dodge === 'slide') safe = player.sliding;
          else safe = false;
          if (!safe) {
            obj.resolved = true;
            if (player.boost) {
              obj.hit = true;
              events.push({ type: 'smash', obj, position: g.position.clone().setY(0.9) });
              this.explodeObject(obj);
            } else if (player.shield) {
              obj.hit = true;
              events.push({ type: 'shieldSave', obj, position: g.position.clone().setY(0.9) });
              this.explodeObject(obj);
            } else {
              obj.hit = true;
              events.push({ type: 'crash', obj, position: g.position.clone().setY(0.9) });
            }
          } else if (!obj.cleared) {
            obj.cleared = true;
            events.push({ type: 'clear', obj, dodge: obj.dodge, position: g.position.clone().setY(1.0) });
          }
        }
      }

      if (collide && !obj.hit && !obj.nearMissed && g.position.z > 1.1) {
        obj.nearMissed = true;
        if (Math.abs(player.x - g.position.x) < obj.halfWidth + 0.7) {
          events.push({ type: 'nearMiss', obj, position: g.position.clone().setY(1) });
        }
      }

      if (g.position.z > 15) {
        obj.doomed = true;
      }
    }

    for (const coin of this.coins) {
      const g = coin.group;
      const prevZ = g.position.z;
      g.position.z += dz;
      coin.spin += dt * 3.2;
      g.rotation.y = coin.spin;
      const targetY = coin.baseY + Math.sin(this.animTime * 2.4 + coin.phase) * 0.07;
      g.position.y = damp(g.position.y, targetY, 8, dt);

      if (collide && !coin.collected) {
        if (player.magnet && g.position.z > -16 && g.position.z < 3) {
          const dx = player.x - g.position.x;
          if (Math.abs(dx) < 6.8) {
            coin.magnetized = true;
          }
        }
        if (coin.magnetized) {
          const px = player.x;
          const py = player.jumpY + 0.95;
          g.position.x = damp(g.position.x, px, 8.5, dt);
          g.position.y = damp(g.position.y, py, 8.5, dt);
          if (g.position.z < -1) g.position.z += dt * 9;
          if (Math.abs(g.position.z) > 2.8) coin.magnetized = false;
        }
        const dx = Math.abs(player.x - g.position.x);
        const sweptZ = prevZ - 0.9 <= 0.38 && g.position.z + 0.9 >= -0.38;
        const closeZ = Math.abs(g.position.z) < 1.1;
        const dy = Math.abs((player.jumpY + 0.95) - g.position.y);
        if (dx < 0.74 && (sweptZ || closeZ) && dy < 1.12) {
          coin.collected = true;
          coin.doomed = true;
          g.visible = false;
          events.push({ type: 'coin', position: g.position.clone(), magnet: coin.magnetized });
        }
      }
      if (g.position.z > 2.6) coin.doomed = true;
    }

    for (const power of this.powerups) {
      const g = power.group;
      const prevZ = g.position.z;
      g.position.z += dz;
      this.animatePowerup(power, dt);
      if (collide && !power.collected) {
        const dx = Math.abs(player.x - g.position.x);
        const sweptZ = prevZ - 1.05 <= 0.38 && g.position.z + 1.05 >= -0.38;
        const closeZ = Math.abs(g.position.z) < 1.2;
        if (dx < 0.9 && (sweptZ || closeZ)) {
          power.collected = true;
          power.doomed = true;
          g.visible = false;
          events.push({ type: 'powerup', power: power.type, position: g.position.clone() });
        }
      }
      if (g.position.z > 3.4) power.doomed = true;
    }

    this.obstacles = this.obstacles.filter((obj) => {
      if (!obj.doomed) return true;
      this.releaseObject(obj);
      return false;
    });
    this.coins = this.coins.filter((c) => {
      if (!c.doomed) return true;
      this.releaseCoin(c);
      return false;
    });
    this.powerups = this.powerups.filter((p) => {
      if (!p.doomed) return true;
      this.releasePowerup(p);
      return false;
    });
    this.activeRows = this.activeRows.filter((row) => {
      row.z += dz;
      return row.z < 18;
    });

    if (spawn) {
      this.totalDistance += dz;
      this.distanceSinceSpawn += dz;
      const diff = this.difficulty = this.getDifficulty();
      const timeGap = lerp(1.72, 1.05, diff);
      const gap = Math.max(23, speed * timeGap) * rand(0.9, 1.1);
      if (this.distanceSinceSpawn >= gap) {
        this.spawnRow(SPAWN_Z, diff, false);
        this.distanceSinceSpawn %= gap;
      }
    }

    return events;
  }

  animateObstacle(obj, dt) {
    if (obj.steam) {
      for (const sprite of obj.steam) {
        const t = (this.animTime * 0.42 + sprite.userData.offset) % 1;
        sprite.position.y = 0.08 + t * 1.55;
        sprite.position.x = Math.sin((this.animTime + sprite.userData.offset * 9) * 1.2) * 0.16;
        const s = 0.5 + t * 1.1;
        sprite.scale.set(s, s * 1.25, 1);
        sprite.material.opacity = 0.3 * (1 - t) * Math.min(1, t * 6);
      }
    }
    if (obj.lights) {
      const t = this.animTime * 4.2 + (obj.phase || 0);
      for (const light of obj.lights) {
        const on = Math.sin(t) > 0.32;
        light.material.color.setHex(on ? light.userData.onColor : light.userData.offColor);
      }
    }
    if (obj.spinParts) {
      for (const part of obj.spinParts) part.rotation.z += dt * part.userData.speed;
    }
  }

  animatePowerup(power, dt) {
    const g = power.group;
    power.spin += dt;
    g.position.y = power.baseY + Math.sin(this.animTime * 2.1 + power.phase) * 0.13;
    power.ring.rotation.z += dt * 1.1;
    power.halo.material.opacity = 0.25 + Math.sin(this.animTime * 3 + power.phase) * 0.08;
    power.orbs.forEach((orb, i) => {
      const a = this.animTime * 1.35 + i * Math.PI * 2 / 3;
      orb.position.set(Math.cos(a) * 0.65, Math.sin(a * 1.3) * 0.32, Math.sin(a) * 0.22);
    });
    power.ring.scale.setScalar(1 + Math.sin(this.animTime * 3.2 + power.phase) * 0.06);
  }

  explodeObject(obj) {
    obj.doomed = true;
    obj.group.visible = false;
  }

  spawnRow(z, difficulty = this.difficulty, initial = false) {
    let safeLane = randInt(0, 2);
    const otherLanes = [0, 1, 2].filter((l) => l !== safeLane);
    const row = { z, safeLane, difficulty };
    const patterns = [];

    if (difficulty < 0.045) {
      patterns.push('singleFull', 'singleFull', 'singleLow');
    } else {
      patterns.push('singleFull', 'singleLow', 'singleOver');
      if (difficulty > 0.1) patterns.push('doubleFull', 'singleFull', 'singleLow');
      if (difficulty > 0.2) patterns.push('lowDouble', 'fullPlusLow');
      if (difficulty > 0.3) patterns.push('overDouble', 'fullPlusOver');
      if (difficulty > 0.32) patterns.push('jumpRow', 'slideRow');
      if (difficulty > 0.45) patterns.push('lowDouble', 'fullPlusLow', 'doubleFull', 'fullPlusOver', 'jumpRow', 'slideRow');
    }
    const pattern = choice(patterns);
    let placements = [];
    let tutorialArc = false;
    let fullWidthAction = null;

    const fullType = () => {
      const r = Math.random();
      if (r < 0.52) return 'taxi';
      if (r < 0.78) return 'dumpster';
      return 'cart';
    };
    const lowType = () => (Math.random() < 0.55 ? 'barrier' : 'cones');

    if (pattern === 'singleFull') {
      placements.push({ lane: otherLanes[0], type: fullType() });
    } else if (pattern === 'singleLow') {
      placements.push({ lane: otherLanes[0], type: lowType() });
      tutorialArc = this.rowCount < 3;
    } else if (pattern === 'singleOver') {
      placements.push({ lane: otherLanes[0], type: 'scaffold' });
    } else if (pattern === 'doubleFull') {
      placements.push({ lane: otherLanes[0], type: fullType() });
      placements.push({ lane: otherLanes[1], type: fullType() });
    } else if (pattern === 'lowDouble') {
      placements.push({ lane: otherLanes[0], type: lowType() });
      placements.push({ lane: otherLanes[1], type: lowType() });
    } else if (pattern === 'overDouble') {
      placements.push({ lane: otherLanes[0], type: 'scaffold' });
      placements.push({ lane: otherLanes[1], type: 'scaffold' });
    } else if (pattern === 'fullPlusLow') {
      placements.push({ lane: otherLanes[0], type: fullType() });
      placements.push({ lane: otherLanes[1], type: lowType() });
    } else if (pattern === 'fullPlusOver') {
      placements.push({ lane: otherLanes[0], type: fullType() });
      placements.push({ lane: otherLanes[1], type: 'scaffold' });
    } else if (pattern === 'jumpRow') {
      const type = lowType();
      placements = [0, 1, 2].map((lane) => ({ lane, type }));
      fullWidthAction = 'jump';
      safeLane = 1;
      row.safeLane = 1;
    } else if (pattern === 'slideRow') {
      placements = [0, 1, 2].map((lane) => ({ lane, type: 'scaffold' }));
      fullWidthAction = 'slide';
      safeLane = 1;
      row.safeLane = 1;
    }

    if (this.rowCount === 0) {
      safeLane = 0;
      row.safeLane = 0;
      placements = [{ lane: 2, type: 'taxi' }];
    }

    for (const p of placements) {
      this.spawnObstacle(p.type, p.lane, z);
    }

    if (fullWidthAction === 'jump') {
      this.spawnCoinArc(1, z, 7);
    } else if (fullWidthAction === 'slide') {
      this.spawnCoinLine(1, z + 8, 8, 2.6, 0, 0.55);
    } else if (tutorialArc) {
      const target = placements[0].lane;
      this.spawnCoinArc(target, z, 7);
    } else {
      this.spawnCoinLine(safeLane, z + 7, 5, 3.1, 0);
      if (difficulty < 0.25 || Math.random() < 0.35) {
        this.spawnCoinLine(safeLane, z + 23, 3, 2.8, 0);
      }
    }

    this.rowCount++;
    if (this.rowCount >= this.nextPowerupRow) {
      const type = choice(['boost', 'shield', 'shield', 'boost', 'magnet', 'double']);
      this.spawnPowerup(type, safeLane, z + rand(24, 29));
      this.nextPowerupRow = this.rowCount + randInt(8, 12);
    }

    this.activeRows.push(row);
    return row;
  }

  spawnObstacle(type, lane, z) {
    let group = this.acquirePooled(type);
    if (!group) {
      group = this.buildObstacle(type);
      this.pools.set(type, []);
    }
    group.visible = true;
    group.scale.setScalar(0.92);
    group.position.set(LANES[lane], 0, z);
    this.scene.add(group);
    const config = this.obstacleConfig(type);
    const obj = {
      type, lane, group, halfWidth: config.halfWidth, halfDepth: config.halfDepth,
      dodge: config.dodge, jumpClear: config.jumpClear || 0,
      hit: false, resolved: false, cleared: false, nearMissed: false, doomed: false,
      spawnScale: 0.92, phase: Math.random() * 6,
      steam: group.userData.steam || null, lights: group.userData.lights || null,
      spinParts: group.userData.spinParts || null,
    };
    this.obstacles.push(obj);
    return obj;
  }

  acquirePooled(type) {
    const pool = this.pools.get(type);
    if (pool && pool.length) return pool.pop();
    return null;
  }

  releaseObject(obj) {
    obj.group.visible = false;
    this.scene.remove(obj.group);
    const pool = this.pools.get(obj.type) || [];
    pool.push(obj.group);
    this.pools.set(obj.type, pool);
    obj.doomed = true;
  }

  obstacleConfig(type) {
    switch (type) {
      case 'taxi': return { halfWidth: 1.06, halfDepth: 2.13, dodge: 'full' };
      case 'barrier': return { halfWidth: 1.12, halfDepth: 0.4, dodge: 'jump', jumpClear: 0.68 };
      case 'cones': return { halfWidth: 1.12, halfDepth: 0.58, dodge: 'jump', jumpClear: 0.52 };
      case 'scaffold': return { halfWidth: 1.5, halfDepth: 0.5, dodge: 'slide' };
      case 'dumpster': return { halfWidth: 1.1, halfDepth: 0.86, dodge: 'full' };
      case 'cart': return { halfWidth: 1.12, halfDepth: 1.15, dodge: 'full' };
      default: return { halfWidth: 1.1, halfDepth: 0.6, dodge: 'full' };
    }
  }

  buildObstacle(type) {
    let group;
    switch (type) {
      case 'taxi': group = this.buildTaxi(); break;
      case 'barrier': group = this.buildBarrier(); break;
      case 'cones': group = this.buildCones(); break;
      case 'scaffold': group = this.buildScaffold(); break;
      case 'dumpster': group = this.buildDumpster(); break;
      case 'cart': group = this.buildCart(); break;
      default: group = this.buildBarrier();
    }
    mergeStaticMeshes(group);
    group.userData.poolType = type;
    return group;
  }

  buildTaxi() {
    const group = new THREE.Group();
    const M = this.materials;
    const body = bx(2.14, 0.54, 4.25, M.taxi, 0, 0.6, 0);
    group.add(body);
    const hood = bx(2.07, 0.24, 1.16, M.taxi, 0, 0.93, 1.43);
    group.add(hood);
    const trunk = bx(2.07, 0.28, 0.82, M.taxi, 0, 0.94, -1.58);
    group.add(trunk);
    const cabin = bx(1.86, 0.77, 2.06, M.taxi, 0, 1.19, -0.18);
    group.add(cabin);
    const roof = bx(1.94, 0.1, 2.16, M.taxi, 0, 1.6, -0.18);
    group.add(roof);

    const windshield = bx(1.62, 0.64, 0.06, M.glass, 0, 1.28, 0.88);
    windshield.rotation.x = -0.24;
    group.add(windshield);
    const rearGlass = bx(1.64, 0.56, 0.06, M.glass, 0, 1.3, -1.24);
    rearGlass.rotation.x = 0.3;
    group.add(rearGlass);
    for (const side of [-1, 1]) {
      const sideGlass = bx(0.04, 0.56, 1.45, M.glass, side * 0.945, 1.32, -0.2);
      group.add(sideGlass);
      const divider = bx(0.045, 0.6, 0.06, M.taxiDark, side * 0.955, 1.31, -0.2);
      group.add(divider);
    }

    for (const side of [-1, 1]) {
      for (const z of [-1.38, 1.38]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.24, 14), M.tire);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 1.04, 0.36, z);
        wheel.castShadow = true;
        group.add(wheel);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.25, 12), M.chrome);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(side * 1.05, 0.36, z);
        group.add(hub);
      }
      const mirror = bx(0.22, 0.13, 0.22, M.taxiDark, side * 1.12, 1.16, 0.7);
      group.add(mirror);
      const headlight = new THREE.Mesh(new THREE.CircleGeometry(0.16, 12), M.headlight);
      headlight.position.set(side * 0.64, 0.68, 2.131);
      group.add(headlight);
      const brake = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.13, 0.02), M.brake);
      brake.position.set(side * 0.64, 0.72, -2.131);
      group.add(brake);
    }

    const grille = bx(0.85, 0.2, 0.05, M.taxiDark, 0, 0.58, 2.135);
    group.add(grille);
    for (let i = 0; i < 4; i++) {
      const bar = bx(0.76, 0.018, 0.035, M.chrome, 0, 0.52 + i * 0.045, 2.166);
      group.add(bar);
    }
    const bumper = bx(2.2, 0.13, 0.17, M.chrome, 0, 0.38, 2.16);
    group.add(bumper);

    const taxiSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.25),
      new THREE.MeshBasicMaterial({
        map: signTexture('taxi-roof', 'TAXI', '', { bg: '#f4c73e', fg: '#181818', width: 256, height: 80, font: '900 58px Bahnschrift, sans-serif', border: false }),
        toneMapped: false,
      })
    );
    taxiSign.position.set(0, 1.78, 0.36);
    group.add(taxiSign);
    const signBox = bx(0.9, 0.24, 0.3, M.taxiDark, 0, 1.77, 0.2);
    group.add(signBox);

    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.17),
      new THREE.MeshBasicMaterial({
        map: signTexture('plate', '8-ESQ-42', '', { bg: '#efe8d5', fg: '#22303b', width: 256, height: 110, font: '700 56px Bahnschrift, sans-serif', border: true, accent: '#8b1f2b' }),
        toneMapped: false,
      })
    );
    plate.position.set(0, 0.44, 2.25);
    group.add(plate);

    for (const side of [-1, 1]) {
      const glow = glowSprite(0xffdf9a, 1.25, 0.32);
      glow.position.set(side * 0.64, 0.7, 2.22);
      group.add(glow);
    }

    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return group;
  }

  buildBarrier() {
    const group = new THREE.Group();
    const M = this.materials;
    for (const x of [-0.94, 0.94]) {
      const leg = bx(0.13, 1.06, 0.13, M.dark, x, 0.53, 0);
      group.add(leg);
      const foot = bx(0.52, 0.08, 0.62, M.dark, x, 0.04, 0);
      group.add(foot);
    }
    const board = bx(2.15, 0.53, 0.15, this.hazardMat, 0, 0.8, 0.02);
    group.add(board);
    const topRail = bx(2.25, 0.08, 0.17, M.metal, 0, 1.1, 0.02);
    group.add(topRail);
    const bottomRail = bx(2.2, 0.07, 0.16, M.metal, 0, 0.45, 0.02);
    group.add(bottomRail);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xffa72e });
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.085, 9, 7), lightMat);
    light.position.set(0, 1.23, 0.03);
    light.userData.onColor = 0xffc45a;
    light.userData.offColor = 0x3c270b;
    group.add(light);
    const lightBracket = bx(0.08, 0.18, 0.08, M.dark, 0, 1.16, 0.03);
    group.add(lightBracket);
    group.userData.lights = [light];
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return group;
  }

  buildCones() {
    const group = new THREE.Group();
    const M = this.materials;
    const positions = [
      [-0.68, 0.66, 0.28], [0.65, 0.75, 0.0], [0.02, 0.82, -0.32],
    ];
    for (const [x, scale, z] of positions) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.7, 12), M.orange);
      cone.scale.set(scale + 0.15, scale, scale + 0.15);
      cone.position.set(x, 0.39 * scale, z);
      cone.castShadow = true;
      group.add(cone);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.2 * scale, 0.045 * scale, 4, 14), M.white);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.set(x, 0.39 * scale, z);
      group.add(stripe);
      const base = bx(0.48 * scale, 0.055, 0.48 * scale, M.orange, x, 0.03, z);
      group.add(base);
    }
    const smallSign = new THREE.Mesh(
      new THREE.PlaneGeometry(0.9, 0.48),
      new THREE.MeshBasicMaterial({
        map: signTexture('cone-sign', 'NYC', 'DOT', { bg: '#e88825', fg: '#1f1c17', width: 256, height: 160, font: '900 88px Bahnschrift, sans-serif', border: true, accent: '#2b2721' }),
        toneMapped: false,
      })
    );
    smallSign.position.set(0, 0.35, 0.36);
    smallSign.rotation.x = -0.2;
    group.add(smallSign);
    return group;
  }

  buildScaffold() {
    const group = new THREE.Group();
    const M = this.materials;
    for (const side of [-1, 1]) {
      for (const z of [-0.24, 0.24]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.45, 7), M.metal);
        post.position.set(side * 1.47, 1.22, z);
        post.castShadow = true;
        group.add(post);
      }
      const foot = bx(0.42, 0.07, 0.75, M.dark, side * 1.47, 0.035, 0);
      group.add(foot);
      const diagonal = bx(0.045, 1.8, 0.045, M.metal, side * 1.47, 1.05, 0.01);
      diagonal.rotation.x = 0.48;
      group.add(diagonal);
    }
    const beam = bx(3.18, 0.2, 0.4, M.wood, 0, 1.39, 0);
    group.add(beam);
    const hazardEdge = bx(3.2, 0.14, 0.44, this.hazardMat, 0, 1.27, 0.01);
    group.add(hazardEdge);
    const plank = bx(3.15, 0.07, 0.82, M.wood, 0, 1.52, -0.1);
    group.add(plank);
    const tarp = bx(3.0, 0.82, 0.07, M.green, 0, 1.92, -0.44);
    group.add(tarp);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 0.72),
      new THREE.MeshBasicMaterial({
        map: signTexture('scaffold-v2', 'SLIDE', '↓ LOW CLEARANCE', { bg: '#e7b846', fg: '#1c1812', width: 512, height: 200, font: '900 92px Bahnschrift, sans-serif', border: true, accent: '#292419' }),
        toneMapped: false,
      })
    );
    sign.position.set(0, 1.83, 0.33);
    sign.rotation.x = -0.06;
    group.add(sign);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffb12e });
    const lamps = [];
    for (const side of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), lampMat);
      lamp.position.set(side * 1.35, 1.5, 0.4);
      lamp.userData.onColor = 0xffc48a;
      lamp.userData.offColor = 0x4b2e08;
      group.add(lamp);
      lamps.push(lamp);
    }
    group.userData.lights = lamps;
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return group;
  }

  buildDumpster() {
    const group = new THREE.Group();
    const M = this.materials;
    const body = bx(1.95, 1.1, 1.52, M.dumpster, 0, 0.63, 0);
    group.add(body);
    const lid = bx(1.99, 0.14, 1.6, M.dumpsterDark, 0, 1.23, -0.03);
    lid.rotation.x = -0.12;
    group.add(lid);
    const lip = bx(2.02, 0.12, 0.1, M.dumpsterDark, 0, 1.02, 0.76);
    group.add(lip);
    for (const side of [-1, 1]) {
      for (const z of [-0.55, 0.55]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 10), M.tire);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(side * 0.98, 0.16, z);
        group.add(wheel);
      }
      const handle = bx(0.06, 0.4, 0.55, M.metal, side * 1.0, 0.83, 0);
      group.add(handle);
      const graffiti = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 0.62),
        new THREE.MeshBasicMaterial({
          map: graffitiTexture('dumpster', 'OBJECT!'), transparent: true, toneMapped: false,
        })
      );
      graffiti.position.set(side * 0.98, 0.7, 0.25);
      graffiti.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      group.add(graffiti);
    }
    const bagMat = m(0x151716, 0.5);
    for (let i = 0; i < 3; i++) {
      const bag = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), bagMat);
      bag.scale.set(1, 0.7, 0.8);
      bag.position.set(rand(-0.5, 0.5), 1.35 + i * 0.1, rand(-0.2, 0.35));
      bag.castShadow = true;
      group.add(bag);
    }
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return group;
  }

  buildCart() {
    const group = new THREE.Group();
    const M = this.materials;
    const body = bx(2.0, 0.92, 2.2, M.metal, 0, 0.72, 0);
    group.add(body);
    const counter = bx(2.12, 0.09, 2.32, M.dark, 0, 1.24, 0);
    group.add(counter);
    const front = bx(1.75, 0.58, 0.08, M.red, 0, 0.7, 1.14);
    group.add(front);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 0.52),
      new THREE.MeshBasicMaterial({
        map: signTexture('cart-obstacle', 'HOT DOGS', 'PRETZELS', { bg: '#d8c59e', fg: '#7d251e', width: 512, height: 190, font: '900 92px Georgia, serif', border: false }),
        toneMapped: false,
      })
    );
    sign.position.set(0, 1.61, 1.03);
    sign.rotation.x = -0.1;
    group.add(sign);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.5, 6), M.metal);
    pole.position.set(0, 2.55, -0.2);
    group.add(pole);
    const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.75, 0.55, 8, 1, true), M.red);
    umbrella.position.set(0, 3.72, -0.2);
    umbrella.castShadow = true;
    group.add(umbrella);
    for (const [x, z] of [[-0.8, 0.65], [0.8, 0.65], [-0.8, -0.75], [0.8, -0.75]]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.1, 10), M.tire);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.25, z);
      group.add(wheel);
    }
    group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return group;
  }

  spawnCoinLine(lane, z, count = 5, spacing = 3, arcHeight = 0, baseY = 1.03) {
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0;
      const y = baseY + Math.sin(t * Math.PI) * arcHeight;
      this.spawnCoin(lane, z + i * spacing, y);
    }
  }

  spawnCoinArc(lane, rowZ, count = 7) {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const z = rowZ + 18 - i * 3.0;
      const y = 1.02 + Math.sin(t * Math.PI) * 1.18;
      this.spawnCoin(lane, z, y);
    }
  }

  spawnCoin(lane, z, y = 1.04) {
    let root = this.coinPool.pop();
    if (!root) root = this.buildCoin();
    root.visible = true;
    root.position.set(LANES[lane] + rand(-0.12, 0.12), y, z);
    this.scene.add(root);
    const coin = {
      group: root, baseY: y, phase: rand(0, Math.PI * 2), spin: rand(0, Math.PI * 2),
      collected: false, doomed: false, magnetized: false,
    };
    this.coins.push(coin);
    return coin;
  }

  buildCoin() {
    const root = new THREE.Group();
    const coinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.21, 0.21, 0.05, 22),
      this.coinMat
    );
    coinMesh.rotation.x = Math.PI / 2;
    coinMesh.castShadow = true;
    root.add(coinMesh);
    return root;
  }

  releaseCoin(coin) {
    coin.doomed = true;
    coin.group.visible = false;
    this.scene.remove(coin.group);
    this.coinPool.push(coin.group);
  }

  spawnPowerup(type, lane, z) {
    let group = this.powerPool.get(type)?.pop();
    if (!group) group = this.buildPowerup(type);
    group.visible = true;
    group.position.set(LANES[lane], 1.35, z);
    this.scene.add(group);
    const power = {
      type, group, baseY: 1.35, phase: rand(0, 6.28), spin: rand(0, 6.28),
      collected: false, doomed: false,
      ring: group.userData.ring, halo: group.userData.halo, orbs: group.userData.orbs,
    };
    this.powerups.push(power);
    return power;
  }

  buildPowerup(type) {
    const conf = POWER[type];
    const color = new THREE.Color(conf.color);
    const group = new THREE.Group();
    const haloMat = new THREE.SpriteMaterial({
      map: particleTexture(), color, transparent: true, opacity: 0.3,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.scale.set(2.6, 2.6, 1);
    group.add(halo);

    const backing = new THREE.Mesh(
      new THREE.CircleGeometry(0.56, 32),
      new THREE.MeshBasicMaterial({ color: 0x14191d, transparent: true, opacity: 0.78 })
    );
    backing.position.z = -0.01;
    group.add(backing);

    const icon = new THREE.Mesh(
      new THREE.PlaneGeometry(0.94, 0.94),
      new THREE.MeshBasicMaterial({ map: this.powerIcons[type], transparent: true, toneMapped: false, depthWrite: false })
    );
    group.add(icon);

    const ringMat = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.025, 6, 40), ringMat);
    group.add(ring);

    const orbs = [];
    for (let i = 0; i < 3; i++) {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({
        color: color.clone().lerp(new THREE.Color(0xffffff), 0.4), transparent: true, opacity: 0.9,
        blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      group.add(orb);
      orbs.push(orb);
    }

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.48, 2.2, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: 0.07, side: THREE.DoubleSide,
        depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    beam.position.y = -0.1;
    group.add(beam);

    const groundRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.58, 0.02, 4, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    groundRing.rotation.x = Math.PI / 2;
    groundRing.position.y = -1.31;
    group.add(groundRing);

    group.userData.ring = ring;
    group.userData.halo = halo;
    group.userData.orbs = orbs;
    const pool = this.powerPool.get(type) || [];
    this.powerPool.set(type, pool);
    return group;
  }

  releasePowerup(power) {
    power.doomed = true;
    power.group.visible = false;
    this.scene.remove(power.group);
    const pool = this.powerPool.get(power.type) || [];
    pool.push(power.group);
    this.powerPool.set(power.type, pool);
  }
}
