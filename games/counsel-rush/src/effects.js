import * as THREE from 'three';
import { particleTexture } from './textures.js';

const MAX_PARTICLES = 900;

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.count = MAX_PARTICLES;
    this.cursor = 0;
    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);
    this.velocities = new Float32Array(MAX_PARTICLES * 3);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.baseSize = new Float32Array(MAX_PARTICLES);
    this.gravity = new Float32Array(MAX_PARTICLES);
    this.drag = new Float32Array(MAX_PARTICLES);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: particleTexture() },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: `
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (420.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float mask = texture2D(uMap, gl_PointCoord).a;
          if (mask < 0.015 || vAlpha < 0.005) discard;
          gl_FragColor = vec4(vColor, mask * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.geometry = geometry;

    this.speedLines = this.buildSpeedLines(scene);
    this.streakAccumulator = 0;
    this.steamAccumulator = 0;
  }

  buildSpeedLines(scene) {
    const count = 54;
    const positions = new Float32Array(count * 2 * 3);
    const colors = new Float32Array(count * 2 * 3);
    this.speedData = [];
    const colorNear = new THREE.Color(0xfff0d2);
    const colorFar = new THREE.Color(0xd6bba0);
    for (let i = 0; i < count; i++) {
      const x = (Math.sin(i * 7.31) * 0.5 + (i % 2 ? -1 : 1) * (3.1 + (i % 9) * 0.62));
      const y = 0.5 + ((i * 5.77) % 7.5);
      const z = -60 + ((i * 11.13) % 68);
      const len = 1.2 + (i % 5) * 0.45;
      const c = i % 3 === 0 ? colorNear : colorFar;
      for (let v = 0; v < 2; v++) {
        const idx = (i * 2 + v) * 3;
        colors[idx] = c.r;
        colors[idx + 1] = c.g;
        colors[idx + 2] = c.b;
      }
      this.speedData.push({ x, y, z, len, speed: 1.7 + (i % 7) * 0.12 });
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.12,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.frustumCulled = false;
    scene.add(lines);
    return { mesh: lines, geometry, material };
  }

  spawn(position, {
    color = 0xffc766, count = 8, speed = 4, size = 0.22, life = 0.6,
    spread = 0.3, gravity = 2, drag = 1.5, upward = 0.4, direction = null,
  } = {}) {
    const col = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      const p = idx * 3;
      this.positions[p] = position.x + (Math.random() - 0.5) * spread * 2;
      this.positions[p + 1] = position.y + (Math.random() - 0.5) * spread;
      this.positions[p + 2] = position.z + (Math.random() - 0.5) * spread * 2;
      let vx = (Math.random() - 0.5) * speed;
      let vy = (Math.random() * 0.8 + 0.2) * speed * upward;
      let vz = (Math.random() - 0.5) * speed;
      if (direction) {
        vx += direction.x * speed * (0.35 + Math.random() * 0.8);
        vy += direction.y * speed * (0.35 + Math.random() * 0.8);
        vz += direction.z * speed * (0.35 + Math.random() * 0.8);
      }
      this.velocities[p] = vx;
      this.velocities[p + 1] = vy;
      this.velocities[p + 2] = vz;
      const variation = 0.85 + Math.random() * 0.3;
      this.colors[p] = col.r * variation;
      this.colors[p + 1] = col.g * variation;
      this.colors[p + 2] = col.b * variation;
      this.baseSize[idx] = size * (0.6 + Math.random() * 0.8);
      this.sizes[idx] = this.baseSize[idx];
      this.alphas[idx] = 1;
      this.life[idx] = life * (0.7 + Math.random() * 0.6);
      this.maxLife[idx] = this.life[idx];
      this.gravity[idx] = gravity;
      this.drag[idx] = drag;
    }
  }

  coinBurst(pos) {
    this.spawn(pos, {
      color: 0xffd67a, count: 12, speed: 4.8, size: 0.14, life: 0.52, spread: 0.12, gravity: 4.2, drag: 2.4, upward: 0.7,
    });
    this.spawn(pos, {
      color: 0xfff3c4, count: 4, speed: 1.2, size: 0.34, life: 0.3, spread: 0.15, gravity: 0, drag: 3, upward: 0.2,
    });
  }

  shieldPickup(pos) {
    this.spawn(pos, {
      color: 0x8ff3ff, count: 18, speed: 4.5, size: 0.16, life: 0.7, spread: 0.18, gravity: -0.5, drag: 1.8, upward: 0.6,
    });
  }

  shieldBreak(pos) {
    this.spawn(pos, {
      color: 0xa9f7ff, count: 28, speed: 8, size: 0.18, life: 0.9, spread: 0.6, gravity: 5, drag: 1.2, upward: 0.7,
    });
    this.spawn(pos, {
      color: 0xffffff, count: 10, speed: 2.2, size: 0.45, life: 0.35, spread: 0.7, gravity: 0, drag: 2, upward: 0.2,
    });
  }

  crash(pos) {
    this.spawn(pos, {
      color: 0xffb057, count: 20, speed: 7.5, size: 0.2, life: 0.8, spread: 0.35, gravity: 8, drag: 1.4, upward: 0.9,
    });
    this.spawn(pos, {
      color: 0x78706a, count: 24, speed: 3.2, size: 0.55, life: 1.2, spread: 0.5, gravity: -1.3, drag: 1.2, upward: 0.55,
    });
  }

  boostBurst(pos) {
    this.spawn(pos, {
      color: 0xffc267, count: 22, speed: 5.4, size: 0.2, life: 0.5, spread: 0.4, gravity: 1, drag: 2.5, upward: 0.2,
    });
  }

  trail(pos) {
    this.spawn(pos, {
      color: 0xffb755, count: 2, speed: 1.4, size: 0.16, life: 0.36, spread: 0.18, gravity: 0.5, drag: 2.8, upward: 0.2,
      direction: new THREE.Vector3(0, 0, 1),
    });
  }

  steamTrail(pos) {
    this.spawn(pos, {
      color: 0xd7d5d0, count: 1, speed: 0.55, size: 0.85, life: 1.3, spread: 0.25, gravity: -0.7, drag: 1.1, upward: 0.6,
      direction: new THREE.Vector3(0, 0.5, 0.2),
    });
  }

  update(dt, camera, playerX = 0, speed = 20, boost = 0) {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      const p = i * 3;
      this.life[i] -= dt;
      const dragFactor = Math.exp(-this.drag[i] * dt);
      this.velocities[p] *= dragFactor;
      this.velocities[p + 1] = this.velocities[p + 1] * dragFactor - this.gravity[i] * dt;
      this.velocities[p + 2] *= dragFactor;
      this.positions[p] += this.velocities[p] * dt;
      this.positions[p + 1] += this.velocities[p + 1] * dt;
      this.positions[p + 2] += this.velocities[p + 2] * dt;
      const t = Math.max(0, this.life[i] / this.maxLife[i]);
      this.alphas[i] = Math.pow(t, 1.4);
      this.sizes[i] = this.baseSize[i] * (0.55 + (1 - t) * 0.9);
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;

    const positions = this.speedLines.geometry.attributes.position.array;
    const visibility = Math.max(0.06, boost * 0.32 + Math.max(0, speed - 22) * 0.007);
    this.speedLines.material.opacity = visibility;
    const drift = speed * (1.5 + boost * 1.5);
    for (let i = 0; i < this.speedData.length; i++) {
      const d = this.speedData[i];
      d.z += drift * dt * d.speed;
      if (d.z > 4) {
        d.z -= 72;
        d.x = (Math.sin((i + performance.now() * 0.0001) * 7.31) * 0.5 + (i % 2 ? -1 : 1) * (3.1 + (i % 9) * 0.62));
        d.y = 0.5 + ((i * 5.77 + Math.random() * 3) % 7.5);
      }
      const base = i * 6;
      positions[base] = d.x;
      positions[base + 1] = d.y;
      positions[base + 2] = d.z;
      positions[base + 3] = d.x - 0.015;
      positions[base + 4] = d.y + 0.02;
      positions[base + 5] = d.z + d.len;
    }
    this.speedLines.geometry.attributes.position.needsUpdate = true;
    this.speedLines.mesh.position.x = playerX * 0.45;
  }

  reset() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.sizes.fill(0);
    this.geometry.attributes.aAlpha.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
  }
}
