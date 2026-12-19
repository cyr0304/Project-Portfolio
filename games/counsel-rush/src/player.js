import * as THREE from 'three';
import { clamp, damp, lerp } from './constants.js';

const mat = (color, roughness = 0.72, metalness = 0.02) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

const SKIN = 0xc98f6b;
const SKIN_LIGHT = 0xddab87;

function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function triangleMesh(points, material) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const sideMaterial = material.clone();
  sideMaterial.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), sideMaterial);
  mesh.castShadow = false;
  return mesh;
}

function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 5, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,.62)');
  g.addColorStop(0.5, 'rgba(0,0,0,.28)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Player {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.position.set(0, 0, 0);
    scene.add(this.root);

    this.visual = new THREE.Group();
    this.root.add(this.visual);

    this.suit = mat(0x24405d, 0.66);
    this.suitLight = mat(0x315270, 0.62);
    this.trouser = mat(0x1a2c42, 0.72);
    this.shirt = mat(0xf1eee4, 0.84);
    this.tie = mat(0x9c2f30, 0.4, 0.04);
    this.leather = mat(0x4b2e20, 0.45, 0.08);
    this.leatherDark = mat(0x2b1c15, 0.5, 0.05);
    this.skin = mat(SKIN, 0.82);
    this.skinLight = mat(SKIN_LIGHT, 0.8);
    this.hair = mat(0x1b1714, 0.9);
    this.gold = mat(0xc9a35b, 0.28, 0.72);
    this.black = mat(0x15171a, 0.5, 0.08);
    this.glass = new THREE.MeshStandardMaterial({
      color: 0xb9d5dc, roughness: 0.15, metalness: 0.15, transparent: true, opacity: 0.6,
    });

    this.buildTorso();
    this.buildHead();
    this.buildLegs();
    this.buildArms();
    this.buildBriefcase();

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 1.9),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.78 })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.018;
    this.shadow.renderOrder = 2;
    scene.add(this.shadow);

    this.buildShield();
    this.buildAura();

    this.mode = 'idle';
    this.phase = 0;
    this.airBlend = 0;
    this.slideBlend = 0;
    this.runBlend = 0;
    this.deadTime = 0;
    this.lean = 0;
    this.landTimer = 0;
    this.shieldActive = false;
    this.boostActive = false;
    this.shieldScale = 0;
    this.auraScale = 0;
    this.idleTime = 0;

    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.shield.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.aura.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    this.shield.visible = false;
    this.aura.visible = false;
  }

  buildTorso() {
    this.pelvis = box(0.46, 0.2, 0.28, this.trouser, 0, 0.96, 0);
    this.visual.add(this.pelvis);

    this.torso = new THREE.Group();
    this.torso.position.y = 0.98;
    this.visual.add(this.torso);

    const jacket = box(0.56, 0.55, 0.31, this.suit, 0, 0.28, 0);
    jacket.scale.set(1, 1, 1);
    this.torso.add(jacket);

    const shoulders = box(0.66, 0.15, 0.33, this.suitLight, 0, 0.54, 0);
    this.torso.add(shoulders);

    const waist = box(0.49, 0.14, 0.29, this.suit, 0, 0.02, 0);
    this.torso.add(waist);

    const belt = box(0.48, 0.06, 0.3, this.leatherDark, 0, 0.075, -0.005);
    this.torso.add(belt);
    const buckle = box(0.075, 0.055, 0.018, this.gold, 0, 0.075, -0.16);
    this.torso.add(buckle);

    const shirtPanel = box(0.2, 0.5, 0.02, this.shirt, 0, 0.31, -0.16);
    this.torso.add(shirtPanel);
    const leftLapel = triangleMesh([[-0.25, 0.55], [0.01, 0.55], [0.045, 0.08], [-0.06, 0.19]], this.suitLight);
    leftLapel.position.set(0, 0, -0.171);
    this.torso.add(leftLapel);
    const rightLapel = triangleMesh([[0.25, 0.55], [-0.01, 0.55], [-0.045, 0.08], [0.06, 0.19]], this.suitLight);
    rightLapel.position.set(0, 0, -0.172);
    this.torso.add(rightLapel);

    const tieKnot = box(0.065, 0.06, 0.022, this.tie, 0, 0.48, -0.185);
    this.torso.add(tieKnot);
    const tie = triangleMesh([[-0.045, 0.46], [0.045, 0.46], [0.024, 0.04], [0, -0.01], [-0.024, 0.04]], this.tie);
    tie.position.set(0, 0, -0.184);
    this.torso.add(tie);

    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), this.gold);
    pin.position.set(-0.13, 0.42, -0.185);
    this.torso.add(pin);

    const pocketSquare = triangleMesh([[-0.15, 0.39], [-0.07, 0.39], [-0.11, 0.34]], this.shirt);
    pocketSquare.position.set(0, 0, -0.177);
    this.torso.add(pocketSquare);

    const collarLeft = box(0.15, 0.09, 0.04, this.suitLight, -0.12, 0.58, -0.06);
    collarLeft.rotation.z = 0.25;
    const collarRight = collarLeft.clone();
    collarRight.position.x = 0.12;
    collarRight.rotation.z = -0.25;
    this.torso.add(collarLeft, collarRight);

    this.coatTailL = box(0.25, 0.32, 0.05, this.suit, -0.14, -0.12, 0.145);
    this.coatTailR = box(0.25, 0.32, 0.05, this.suit, 0.14, -0.12, 0.145);
    this.coatTailL.rotation.x = -0.05;
    this.coatTailR.rotation.x = -0.05;
    this.visual.add(this.coatTailL, this.coatTailR);

    this.backVent = box(0.018, 0.26, 0.012, this.leatherDark, 0, 0.23, 0.158);
    this.torso.add(this.backVent);
  }

  buildHead() {
    this.headPivot = new THREE.Group();
    this.headPivot.position.y = 0.62;
    this.torso.add(this.headPivot);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.13, 10), this.skin);
    neck.position.y = -0.01;
    this.headPivot.add(neck);

    this.head = new THREE.Group();
    this.head.position.y = 0.16;
    this.headPivot.add(this.head);

    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 16), this.skinLight);
    skull.scale.set(0.94, 1.11, 0.94);
    skull.castShadow = true;
    this.head.add(skull);

    const jaw = box(0.18, 0.11, 0.16, this.skin, 0, -0.1, -0.025);
    this.head.add(jaw);

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.167, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.62),
      this.hair
    );
    hair.position.y = 0.025;
    hair.scale.set(0.98, 1.01, 1.02);
    hair.castShadow = true;
    this.head.add(hair);

    const backHair = box(0.25, 0.2, 0.07, this.hair, 0, 0.015, 0.105);
    backHair.rotation.x = -0.15;
    this.head.add(backHair);

    const sidePart = box(0.1, 0.025, 0.13, this.hair, 0.055, 0.165, -0.045);
    sidePart.rotation.z = -0.2;
    this.head.add(sidePart);

    const earL = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), this.skin);
    earL.scale.set(0.55, 1, 0.85);
    earL.position.set(-0.148, 0.005, 0.005);
    const earR = earL.clone();
    earR.position.x = 0.148;
    this.head.add(earL, earR);

    const nose = box(0.055, 0.085, 0.09, this.skin, 0, -0.015, -0.165);
    nose.rotation.x = 0.12;
    this.head.add(nose);

    this.browL = box(0.07, 0.018, 0.022, this.hair, -0.065, 0.052, -0.151);
    this.browR = this.browL.clone();
    this.browR.position.x = 0.065;
    this.browL.rotation.z = 0.08;
    this.browR.rotation.z = -0.08;
    this.head.add(this.browL, this.browR);

    const eyeMat = mat(0x201b17, 0.3);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.021, 10, 8), eyeMat);
      eye.scale.set(1, 0.65, 0.5);
      eye.position.set(side * 0.065, 0.014, -0.156);
      this.head.add(eye);
    }

    const frame = this.black;
    for (const side of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.051, 0.0075, 6, 20), frame);
      rim.position.set(side * 0.066, 0.012, -0.168);
      rim.scale.set(1.06, 0.88, 1);
      this.head.add(rim);
      const temple = box(0.008, 0.007, 0.105, frame, side * 0.118, 0.02, -0.118);
      this.head.add(temple);
    }
    const bridge = box(0.06, 0.007, 0.009, frame, 0, 0.018, -0.172);
    this.head.add(bridge);

    const mouth = box(0.075, 0.012, 0.01, mat(0x7d4a44, 0.7), 0, -0.09, -0.168);
    this.head.add(mouth);
  }

  buildLegs() {
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.145, 0.94, 0);
      this.visual.add(hip);

      const upper = box(0.19, 0.44, 0.215, this.trouser, 0, -0.215, 0);
      hip.add(upper);

      const knee = new THREE.Group();
      knee.position.y = -0.43;
      hip.add(knee);

      const lower = box(0.16, 0.4, 0.18, this.trouser, 0, -0.195, 0.005);
      knee.add(lower);

      const sock = box(0.145, 0.08, 0.15, this.black, 0, -0.39, -0.01);
      knee.add(sock);

      const shoe = box(0.2, 0.11, 0.39, this.leatherDark, 0, -0.435, -0.09);
      shoe.rotation.x = 0.03;
      knee.add(shoe);

      const sole = box(0.205, 0.025, 0.395, this.black, 0, -0.49, -0.09);
      knee.add(sole);

      const toeCap = box(0.2, 0.085, 0.09, this.leather, 0, -0.43, -0.265);
      knee.add(toeCap);

      const lace = box(0.09, 0.012, 0.015, this.gold, 0, -0.377, -0.15);
      knee.add(lace);

      this.legs.push({ hip, knee, side });
    }
  }

  buildArms() {
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.33, 0.52, 0);
      this.torso.add(shoulder);

      const shoulderPad = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 8), this.suitLight);
      shoulderPad.scale.set(1, 0.7, 0.9);
      shoulderPad.position.y = 0.01;
      shoulder.add(shoulderPad);

      const upper = box(0.15, 0.39, 0.19, this.suit, 0, -0.19, 0);
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.38;
      shoulder.add(elbow);
      elbow.rotation.x = side > 0 ? -0.22 : -0.1;

      const lower = box(0.135, 0.32, 0.165, this.suit, 0, -0.16, 0);
      elbow.add(lower);

      const cuff = box(0.145, 0.055, 0.17, this.shirt, 0, -0.315, 0);
      elbow.add(cuff);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), this.skin);
      hand.scale.set(0.8, 1.1, 0.72);
      hand.position.y = -0.39;
      elbow.add(hand);

      if (side < 0) {
        const watch = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.012, 6, 12), this.gold);
        watch.rotation.x = Math.PI / 2;
        watch.position.y = -0.32;
        elbow.add(watch);
        const watchFace = new THREE.Mesh(new THREE.CircleGeometry(0.03, 12), this.shirt);
        watchFace.rotation.x = -Math.PI / 2;
        watchFace.position.y = -0.333;
        elbow.add(watchFace);
      }

      this.arms.push({ shoulder, elbow, hand, side });
    }
  }

  buildBriefcase() {
    const arm = this.arms.find((a) => a.side > 0);
    const caseGroup = new THREE.Group();
    caseGroup.position.set(0.01, -0.46, 0.01);
    arm.elbow.add(caseGroup);

    const caseBody = box(0.115, 0.32, 0.43, this.leather, 0, -0.15, 0);
    caseGroup.add(caseBody);

    const trim = box(0.12, 0.025, 0.44, this.leatherDark, 0, -0.02, 0);
    caseGroup.add(trim);
    const trim2 = box(0.12, 0.02, 0.44, this.leatherDark, 0, -0.29, 0);
    caseGroup.add(trim2);

    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.014, 6, 14, Math.PI), this.leatherDark);
    handle.rotation.x = Math.PI / 2;
    handle.position.y = 0.03;
    caseGroup.add(handle);

    const claspMat = this.gold;
    for (const z of [-0.13, 0.13]) {
      const clasp = box(0.02, 0.055, 0.06, claspMat, 0.066, -0.055, z);
      caseGroup.add(clasp);
    }
    const tag = box(0.005, 0.055, 0.085, this.gold, 0.06, -0.2, -0.11);
    caseGroup.add(tag);

    this.briefcase = caseGroup;
  }

  buildShield() {
    this.shield = new THREE.Group();
    this.shield.position.y = 1.02;
    this.root.add(this.shield);

    const shieldMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x6fe8ff) },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocal;
        void main() {
          vLocal = position;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying vec3 vLocal;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewDir))), 2.1);
          float bands = smoothstep(0.78, 1.0, sin(vLocal.y * 20.0 - uTime * 1.7) * 0.5 + 0.5);
          float shimmer = 0.94 + 0.06 * sin(uTime * 5.2);
          float alpha = (0.02 + rim * 0.58 + bands * 0.035) * uOpacity * shimmer;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(1.16, 3), shieldMaterial);
    this.shield.add(sphere);
    this.shieldSphere = sphere;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x9ef3ff, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.shieldRings = [];
    const configs = [
      [new THREE.Euler(Math.PI / 2, 0, 0), 1.18],
      [new THREE.Euler(0.55, 0.3, 0.25), 1.12],
      [new THREE.Euler(1.2, 0.9, -0.2), 1.08],
    ];
    for (const [rotation, radius] of configs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.009, 4, 72), ringMat);
      ring.rotation.copy(rotation);
      this.shield.add(ring);
      this.shieldRings.push(ring);
    }
  }

  buildAura() {
    this.aura = new THREE.Group();
    this.aura.position.y = 0.02;
    this.root.add(this.aura);
    this.auraRings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.8 + i * 0.22, 0.018, 4, 48),
        new THREE.MeshBasicMaterial({
          color: i === 1 ? 0xffe6a8 : 0xffa94d, transparent: true, opacity: 0.55 - i * 0.1,
          blending: THREE.AdditiveBlending, depthWrite: false,
        })
      );
      ring.rotation.x = Math.PI / 2 + (i - 1) * 0.18;
      ring.position.y = 0.5 + i * 0.32;
      this.aura.add(ring);
      this.auraRings.push(ring);
    }
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.68, 2.5, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffb257, transparent: true, opacity: 0.06, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    cone.rotation.x = -Math.PI / 2;
    cone.position.z = 1.5;
    this.aura.add(cone);
    this.auraCone = cone;
  }

  setShield(active) {
    if (active && !this.shieldActive) this.shieldScale = 0.1;
    this.shieldActive = active;
    this.shield.visible = active;
  }

  setBoost(active) {
    if (active && !this.boostActive) this.auraScale = 0.1;
    this.boostActive = active;
    this.aura.visible = active;
  }

  update(dt, opts = {}) {
    const {
      state = 'running', speed = 18, grounded = true, sliding = false,
      laneVelocity = 0, airTime = 0,
    } = opts;

    if (state === 'menu') {
      this.idleTime += dt;
      this.runBlend = damp(this.runBlend, 0, 5, dt);
      this.airBlend = damp(this.airBlend, 0, 10, dt);
      this.slideBlend = damp(this.slideBlend, 0, 9, dt);
      this.phase = damp(this.phase % (Math.PI * 2), Math.PI * 0.3, 2, dt);
      this.visual.position.y = Math.sin(this.idleTime * 1.8) * 0.008;
      this.visual.rotation.x = damp(this.visual.rotation.x, 0.015, 4, dt);
      this.visual.rotation.z = damp(this.visual.rotation.z, Math.sin(this.idleTime * 0.75) * 0.012, 3, dt);
      this.visual.rotation.y = damp(this.visual.rotation.y, Math.sin(this.idleTime * 0.4) * 0.08, 2, dt);
      this.setIdlePose(dt);
      this.applyBriefcase(0, 0.03);
      this.animateExtras(dt);
      return;
    }

    if (state === 'dead') {
      this.deadTime += dt;
      const t = Math.min(1, this.deadTime * 2.7);
      this.visual.rotation.z = damp(this.visual.rotation.z, -1.35, 8, dt);
      this.visual.rotation.x = damp(this.visual.rotation.x, 0.42, 6, dt);
      this.visual.position.y = damp(this.visual.position.y, -0.42, 7, dt);
      this.arms[0].shoulder.rotation.z = damp(this.arms[0].shoulder.rotation.z, -0.9, 5, dt);
      this.arms[1].shoulder.rotation.z = damp(this.arms[1].shoulder.rotation.z, 0.7, 5, dt);
      this.legs[0].hip.rotation.x = damp(this.legs[0].hip.rotation.x, -0.4, 6, dt);
      this.legs[1].hip.rotation.x = damp(this.legs[1].hip.rotation.x, 0.55, 6, dt);
      this.shield.visible = false;
      this.aura.visible = false;
      this.updateShadow(opts.jumpY || 0);
      return;
    }

    this.runBlend = damp(this.runBlend, state === 'running' ? 1 : 0, 7, dt);
    this.airBlend = damp(this.airBlend, grounded ? 0 : 1, grounded ? 14 : 8, dt);
    this.slideBlend = damp(this.slideBlend, sliding ? 1 : 0, sliding ? 18 : 10, dt);
    this.landTimer = Math.max(0, this.landTimer - dt);

    const pace = speed * 0.62 + 2.5;
    this.phase += dt * pace;
    const phase = this.phase;
    const run = this.runBlend;
    const air = this.airBlend;
    const slide = this.slideBlend;
    const groundRun = run * (1 - air) * (1 - slide);

    const sin = Math.sin(phase);
    const cos = Math.cos(phase);

    const hipSwing = sin * 0.72;
    const kneeLift = Math.max(0, Math.sin(phase + 0.55));
    const kneeLiftR = Math.max(0, Math.sin(phase + 0.55 + Math.PI));
    const legL = this.legs[0];
    const legR = this.legs[1];

    const runHipL = hipSwing;
    const runHipR = -hipSwing;
    const runKneeL = 0.08 + kneeLift * 1.12;
    const runKneeR = 0.08 + kneeLiftR * 1.12;

    const slideHip = 1.06;
    const slideKnee = 0.24;

    const jumpHipL = 0.92;
    const jumpHipR = 0.58;
    const jumpKneeL = 1.2;
    const jumpKneeR = 0.82;

    legL.hip.rotation.x = lerp(lerp(runHipL, jumpHipL, air), slideHip, slide);
    legR.hip.rotation.x = lerp(lerp(runHipR, jumpHipR, air), slideHip + 0.14, slide);
    legL.knee.rotation.x = lerp(lerp(runKneeL, jumpKneeL, air), slideKnee, slide);
    legR.knee.rotation.x = lerp(lerp(runKneeR, jumpKneeR, air), slideKnee, slide);

    legL.hip.rotation.z = lerp(0, -0.07, slide) + run * (1 - air) * 0.015 * cos;
    legR.hip.rotation.z = lerp(0, 0.08, slide) - run * (1 - air) * 0.015 * cos;

    const armSwing = sin * 0.48;
    const leftArm = this.arms[0];
    const rightArm = this.arms[1];

    leftArm.shoulder.rotation.x = groundRun * (-armSwing * 0.3 - 0.05) + air * -0.45 + slide * 0.75;
    rightArm.shoulder.rotation.x = groundRun * (armSwing - 0.02) + air * -0.18 + slide * -0.45;
    leftArm.shoulder.rotation.z = groundRun * -0.07 + slide * -0.25 + air * -0.62;
    rightArm.shoulder.rotation.z = groundRun * 0.05 + slide * 0.24 + air * 0.56;

    leftArm.elbow.rotation.x = -0.18 - groundRun * 0.18 - air * 0.52 - slide * 0.15;
    rightArm.elbow.rotation.x = -0.22 - groundRun * (0.25 + Math.max(0, sin) * 0.5) - air * 0.35 - slide * 0.3;

    this.headPivot.rotation.x = 0.055 * run + air * -0.05 + slide * -0.2;
    this.headPivot.rotation.y = -laneVelocity * 0.006;

    const bob = Math.abs(Math.sin(phase * 2)) * 0.045 * groundRun;
    const breathing = state === 'running' ? 0 : Math.sin(performance.now() * 0.002) * 0.006;
    const baseY = 0.035 + bob + breathing;
    const targetY = lerp(baseY, -0.5, slide);

    this.visual.position.y = damp(this.visual.position.y, targetY, 16, dt);
    this.visual.position.z = damp(this.visual.position.z, slide * -0.1, 12, dt);

    const leanTarget = clamp(-laneVelocity * 0.035, -0.28, 0.28);
    this.lean = damp(this.lean, leanTarget, 11, dt);
    this.visual.rotation.z = this.lean;
    this.visual.rotation.y = damp(this.visual.rotation.y, clamp(-laneVelocity * 0.012, -0.16, 0.16), 10, dt);
    const leanX = -0.09 * run - 0.06 * (speed / 32) + slide * 0.52 + air * 0.03;
    this.visual.rotation.x = damp(this.visual.rotation.x, leanX, 12, dt);

    this.coatTailL.rotation.x = -0.08 - run * 0.3 - air * 0.3 + sin * 0.08;
    this.coatTailR.rotation.x = -0.08 - run * 0.3 - air * 0.3 - sin * 0.08;

    this.applyBriefcase(sin, 0.04 + air * 0.25 + slide * 0.1);

    this.animateExtras(dt);
    this.updateShadow(opts.jumpY || 0);
  }

  setIdlePose(dt) {
    const t = this.idleTime;
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      leg.hip.rotation.x = damp(leg.hip.rotation.x, i === 0 ? -0.06 : 0.04, 4, dt);
      leg.knee.rotation.x = damp(leg.knee.rotation.x, 0.05, 4, dt);
      leg.hip.rotation.z = i === 0 ? -0.02 : 0.025;
    }
    this.arms[0].shoulder.rotation.x = damp(this.arms[0].shoulder.rotation.x, 0.02, 3, dt);
    this.arms[0].elbow.rotation.x = damp(this.arms[0].elbow.rotation.x, -0.24, 3, dt);
    this.arms[0].shoulder.rotation.z = -0.06;
    this.arms[1].shoulder.rotation.x = damp(this.arms[1].shoulder.rotation.x, 0.02, 3, dt);
    this.arms[1].elbow.rotation.x = damp(this.arms[1].elbow.rotation.x, -0.08, 3, dt);
    this.arms[1].shoulder.rotation.z = 0.04;
    this.headPivot.rotation.x = 0.02 + Math.sin(t * 0.9) * 0.025;
    this.headPivot.rotation.y = Math.sin(t * 0.3) * 0.18;
    this.coatTailL.rotation.x = -0.06;
    this.coatTailR.rotation.x = -0.06;
  }

  applyBriefcase(sin, amount) {
    this.briefcase.rotation.x = -0.08 + sin * amount * 0.35;
    this.briefcase.rotation.z = -sin * amount * 0.25;
  }

  animateExtras(dt) {
    if (this.shieldActive) {
      this.shieldScale = damp(this.shieldScale, 1, 9, dt);
      this.shield.scale.setScalar(this.shieldScale);
      this.shieldSphere.material.uniforms.uTime.value = performance.now() * 0.001;
      this.shieldRings.forEach((ring, i) => {
        ring.rotation.x += dt * (0.18 + i * 0.11);
        ring.rotation.y += dt * (i % 2 ? -0.24 : 0.16);
        ring.scale.setScalar(1 + Math.sin(performance.now() * 0.003 + i) * 0.012);
      });
    }
    if (this.boostActive) {
      this.auraScale = damp(this.auraScale, 1, 7, dt);
      this.aura.scale.setScalar(this.auraScale);
      this.auraRings.forEach((ring, i) => {
        ring.rotation.z += dt * (0.9 + i * 0.35) * (i % 2 ? -1 : 1);
        ring.position.y = 0.55 + i * 0.33 + Math.sin(performance.now() * 0.004 + i) * 0.04;
      });
      this.auraCone.material.opacity = 0.055 + Math.sin(performance.now() * 0.012) * 0.015;
    }
  }

  updateShadow(jumpY = 0) {
    this.shadow.position.x = this.root.position.x;
    this.shadow.position.z = this.root.position.z;
    const scale = clamp(1 - jumpY * 0.16, 0.55, 1);
    this.shadow.scale.set(scale, scale, scale);
    this.shadow.material.opacity = clamp(0.72 - jumpY * 0.16, 0.24, 0.78);
    this.shadow.visible = true;
  }

  setDead() {
    this.mode = 'dead';
    this.deadTime = 0;
    this.setShield(false);
    this.setBoost(false);
    this.shadow.visible = true;
  }

  reset() {
    this.mode = 'running';
    this.deadTime = 0;
    this.phase = 0;
    this.airBlend = 0;
    this.slideBlend = 0;
    this.runBlend = 1;
    this.visual.position.set(0, 0.04, 0);
    this.visual.rotation.set(-0.09, 0, 0);
    this.root.position.set(0, 0, 0);
    this.headPivot.rotation.set(0, 0, 0);
    this.shadow.visible = true;
    this.shield.visible = false;
    this.aura.visible = false;
    this.shieldActive = false;
    this.boostActive = false;
    this.shieldScale = 0;
    this.auraScale = 0;
    this.arms.forEach((a) => {
      a.shoulder.rotation.set(0, 0, 0);
      a.elbow.rotation.set(-0.2, 0, 0);
    });
    this.legs.forEach((l) => {
      l.hip.rotation.set(0, 0, 0);
      l.knee.rotation.set(0, 0, 0);
    });
  }
}
