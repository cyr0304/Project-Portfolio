import * as THREE from 'three';
import {
  asphaltTexture, sidewalkTexture, getFacadeTexture, facadeStyles,
  signTexture, billboardTexture, hazardTexture, particleTexture,
} from './textures.js';
import { rand, randInt, choice, clamp } from './constants.js';
import { mergeStaticMeshes } from './merge.js';

const SHOP_NAMES = [
  ['ESQ. COFFEE', 'COUNSEL & CAPPUCCINO', '#27211c', '#f2e2c2'],
  ['MIDTOWN DELI', 'OPEN 24 HOURS', '#1d2c26', '#f1e6cd'],
  ['BAGELS & BRIEFS', 'HAND ROLLED DAILY', '#39231c', '#f5e4c3'],
  ['MADISON BOOKS', 'RARE · USED · LEGAL', '#1a2732', '#eadfc9'],
  ['THE 42ND GRILL', 'STEAK · MARTINIS', '#2c1b1d', '#f1dfc5'],
  ['CLEANERS', 'SAME DAY SERVICE', '#21302d', '#f4ead7'],
  ['PIZZA SUPREME', 'BY THE SLICE', '#4b2018', '#f5e5c4'],
  ['DRY CLEANING', 'TAILORING · PRESSING', '#242c35', '#f2e6cf'],
];

const BILLBOARDS = [
  ['BILLABLE', 'EVERY. MINUTE. COUNTS.', '#702834'],
  ['LEX & CO.', 'COUNSEL SINCE 1891', '#1b2a34'],
  ['THE DOCKET', 'NEW YORK’S FINEST COFFEE', '#3a2d22'],
  ['NO SLEEP', '‘TIL VERDICT', '#232b3b'],
  ['MADISON AVE.', 'SELL THE TRUTH', '#5c2a22'],
];

function shadowify(group, cast = true, receive = true) {
  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = cast;
      o.receiveShadow = receive;
    }
  });
  return group;
}

function makeMat(color, roughness = 0.8, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export class City {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.time = 0;
    this.props = [];
    this.buildings = [];
    this.buildingsSpan = 338;
    this.crosswalks = [];
    this.dashes = [];
    this.pedestrians = [];
    this.blinkers = [];
    this.sky = null;
    this.landmark = null;

    this.buildSky();
    this.buildLights();
    this.buildGround();
    this.buildSkyline();
    this.buildBuildings();
    this.buildCrosswalks();
    this.buildProps();
    this.buildPedestrians();
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(280, 40, 24);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x4d7596) },
        upperColor: { value: new THREE.Color(0x87a9bd) },
        horizonColor: { value: new THREE.Color(0xf0c997) },
        sunColor: { value: new THREE.Color(0xffe3ae) },
        sunDir: { value: new THREE.Vector3(-0.48, 0.15, -0.86).normalize() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 upperColor;
        uniform vec3 horizonColor;
        uniform vec3 sunColor;
        uniform vec3 sunDir;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 45758.21); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(horizonColor, upperColor, smoothstep(0.0, 0.36, h));
          col = mix(col, topColor, smoothstep(0.28, 0.9, h));
          float sun = max(dot(d, sunDir), 0.0);
          col += sunColor * (pow(sun, 420.0) * 2.6 + pow(sun, 22.0) * 0.28 + pow(sun, 4.0) * 0.045);
          float cloudBand = smoothstep(0.0, 0.14, d.y) * (1.0 - smoothstep(0.35, 0.65, d.y));
          float n = noise(d.xz * (4.0 + d.y * 2.0) + vec2(d.y * 3.0, -d.y * 1.5));
          n = smoothstep(0.58, 0.85, n) * cloudBand;
          col = mix(col, vec3(1.0, 0.9, 0.78), n * 0.22);
          float horizonGlow = smoothstep(0.0, 0.08, d.y) * (1.0 - smoothstep(0.08, 0.28, d.y));
          col += vec3(0.22, 0.1, 0.03) * horizonGlow;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(geo, material);
    this.sky.position.z = -25;
    this.scene.add(this.sky);
    this.scene.fog = new THREE.Fog(0xd6bb98, 44, 190);
    this.scene.background = new THREE.Color(0xb5c5cf);
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xdbe9f4, 0x78624b, 1.75);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffd39a, 3.15);
    sun.position.set(-34, 45, -32);
    sun.castShadow = true;
    const shadowSize = window.innerWidth < 760 ? 1024 : 2048;
    sun.shadow.mapSize.set(shadowSize, shadowSize);
    sun.shadow.camera.left = -38;
    sun.shadow.camera.right = 38;
    sun.shadow.camera.top = 35;
    sun.shadow.camera.bottom = -25;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 150;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.045;
    this.scene.add(sun);
    this.scene.add(sun.target);
    sun.target.position.set(0, 0, -25);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(0xa5c8e4, 0.9);
    fill.position.set(25, 18, 20);
    this.scene.add(fill);

    const bounce = new THREE.PointLight(0xffc98e, 0.8, 48, 2);
    bounce.position.set(-4, 2.5, -16);
    this.scene.add(bounce);

    const cameraFill = new THREE.DirectionalLight(0xffe4be, 0.85);
    cameraFill.position.set(5, 7, 12);
    cameraFill.target.position.set(0, 1.2, -6);
    this.scene.add(cameraFill);
    this.scene.add(cameraFill.target);
  }

  buildGround() {
    const asphalt = asphaltTexture();
    const sidewalk = sidewalkTexture();
    this.asphaltTexture = asphalt;
    this.sidewalkTexture = sidewalk;

    const roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0.02, color: 0xd8d8d8 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(13, 320), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0, -130);
    road.receiveShadow = true;
    this.scene.add(road);
    this.road = road;

    const walkMat = new THREE.MeshStandardMaterial({ map: sidewalk, roughness: 0.94, metalness: 0, color: 0xd0cabd });
    for (const side of [-1, 1]) {
      const walk = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 320), walkMat);
      walk.rotation.x = -Math.PI / 2;
      walk.position.set(side * 10.2, 0.19, -130);
      walk.receiveShadow = true;
      this.scene.add(walk);

      const curb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 320), makeMat(0x7e786c, 0.9));
      curb.position.set(side * 6.65, 0.1, -130);
      curb.receiveShadow = true;
      curb.castShadow = true;
      this.scene.add(curb);
    }

    const lineMat = new THREE.MeshStandardMaterial({ color: 0xbaa77e, roughness: 0.8, emissive: 0x2b2316, emissiveIntensity: 0.15 });
    for (const x of [-4.88, 4.88]) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.012, 320), lineMat);
      line.position.set(x, 0.012, -130);
      line.receiveShadow = true;
      this.scene.add(line);
    }

    const dashGeo = new THREE.BoxGeometry(0.11, 0.014, 2.6);
    const dashMat = new THREE.MeshStandardMaterial({ color: 0xd5ccb6, roughness: 0.72, emissive: 0x2b251b, emissiveIntensity: 0.1 });
    const dashCount = 36 * 2;
    const inst = new THREE.InstancedMesh(dashGeo, dashMat, dashCount);
    inst.receiveShadow = true;
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dashMesh = inst;
    this.scene.add(inst);
    const matrix = new THREE.Matrix4();
    for (const x of [-1.6, 1.6]) {
      for (let i = 0; i < 36; i++) {
        const z = 12 - i * 5.2;
        this.dashes.push({ x, z });
        matrix.makeTranslation(x, 0.018, z);
        inst.setMatrixAt(this.dashes.length - 1, matrix);
      }
    }
    inst.instanceMatrix.needsUpdate = true;

    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.5);
    arrowShape.lineTo(0.55, 0.3);
    arrowShape.lineTo(0.22, 0.3);
    arrowShape.lineTo(0.22, -1.3);
    arrowShape.lineTo(-0.22, -1.3);
    arrowShape.lineTo(-0.22, 0.3);
    arrowShape.lineTo(-0.55, 0.3);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(Math.PI / 2);
    this.arrows = [];
    for (let i = 0; i < 8; i++) {
      const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({
        color: 0xc7bfae, transparent: true, opacity: 0.24, depthWrite: false,
      }));
      arrow.rotation.z = Math.PI;
      arrow.position.set(0, 0.022, -10 - i * 37);
      arrow.scale.set(1.2, 1.2, 1.2);
      this.scene.add(arrow);
      this.arrows.push(arrow);
    }

    const manholeMat = makeMat(0x373632, 0.66, 0.45);
    this.manholes = [];
    for (let i = 0; i < 6; i++) {
      const manhole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.025, 24), manholeMat);
      manhole.position.set((i % 2 ? 1 : -1) * 2.1, 0.02, -13 - i * 26);
      manhole.receiveShadow = true;
      this.scene.add(manhole);
      this.manholes.push(manhole);
    }
  }

  buildBuildings() {
    const count = 13;
    const spacing = 26;
    const styles = facadeStyles;
    const styleMaterials = {};
    for (const style of styles) {
      styleMaterials[style] = new THREE.MeshStandardMaterial({
        map: getFacadeTexture(style), roughness: 0.88, metalness: style === 'glass' ? 0.26 : 0.02,
        color: 0xf0e8dc,
      });
    }
    const roofMat = makeMat(0x5d5750, 0.92);
    const trimMat = makeMat(0x9b8d78, 0.85);
    const darkMetal = makeMat(0x343a3d, 0.55, 0.4);
    const awningColors = [0x315a44, 0x7d2f2d, 0x3b465c, 0x7c5a25, 0x2f3538];
    const billboardIndexes = new Set([1, 4, 7, 10, 12]);
    let billboardCounter = 0;

    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const style = styles[(i * 3 + (side > 0 ? 2 : 0)) % styles.length];
        const width = rand(18, 24);
        const depth = rand(11, 16);
        const height = rand(22, 52) + (i % 5 === 0 ? 12 : 0);
        const z = 8 - i * spacing;
        const group = new THREE.Group();
        group.position.z = z;

        const main = new THREE.Mesh(new THREE.BoxGeometry(depth, height, width), styleMaterials[style]);
        main.position.x = side * (14 + depth / 2);
        main.position.y = height / 2;
        main.castShadow = true;
        main.receiveShadow = true;
        group.add(main);

        const cornice = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.55, 0.55, width + 0.55), trimMat);
        cornice.position.set(side * (14 + depth / 2), height - 0.2, 0);
        cornice.castShadow = true;
        group.add(cornice);

        if (height > 38 && i % 3 !== 0) {
          const crown = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.7, height * 0.16, width * 0.72), styleMaterials[style]);
          crown.position.set(side * (14 + depth * 0.62), height + height * 0.08, 0);
          crown.castShadow = true;
          group.add(crown);
          const cap = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.74, 0.35, width * 0.76), roofMat);
          cap.position.set(crown.position.x, height + height * 0.16, 0);
          group.add(cap);
        }

        const roof = new THREE.Mesh(new THREE.BoxGeometry(depth * 0.2, 2.1, width * 0.22), roofMat);
        roof.position.set(side * (16 + depth * 0.25), height + 1.05, rand(-width * 0.25, width * 0.25));
        roof.castShadow = true;
        group.add(roof);

        if (i % 3 === 1) {
          this.addWaterTower(group, side, height, z, width, depth);
        }
        if (i % 4 === 2) {
          this.addAntenna(group, side, height, width, depth);
        }

        const storefrontX = side * 13.94;
        const shop = SHOP_NAMES[(i + (side > 0 ? 4 : 0)) % SHOP_NAMES.length];
        const shopWidth = Math.min(width * 0.52, 10.5);
        const signTex = signTexture(`shop-${i}-${side}`, shop[0], shop[1], {
          bg: shop[2], fg: shop[3], accent: '#d6b477', width: 512, height: 160,
          font: '700 66px Georgia, serif',
        });
        const sign = new THREE.Mesh(
          new THREE.PlaneGeometry(shopWidth, shopWidth * 0.31),
          new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false })
        );
        sign.position.set(storefrontX, 4.25, 0);
        sign.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        group.add(sign);

        const glassMat = new THREE.MeshStandardMaterial({
          color: 0x232f30, roughness: 0.24, metalness: 0.45,
          emissive: 0x9d5b25, emissiveIntensity: 0.52,
        });
        for (const off of [-shopWidth * 0.3, 0, shopWidth * 0.3]) {
          const glass = new THREE.Mesh(new THREE.PlaneGeometry(shopWidth * 0.25, 2.1), glassMat);
          glass.position.set(storefrontX + side * 0.01, 1.62, off);
          glass.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          group.add(glass);
        }

        const awning = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, shopWidth * 0.7), makeMat(awningColors[i % awningColors.length], 0.9));
        awning.position.set(side * 13.05, 3.05, 0);
        awning.rotation.z = side * 0.13;
        awning.castShadow = true;
        group.add(awning);
        const awningLip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, shopWidth * 0.7), makeMat(awningColors[i % awningColors.length], 0.9));
        awningLip.position.set(side * 12.2, 2.87, 0);
        group.add(awningLip);

        const door = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.45, 1.15), makeMat(0x2a2722, 0.5, 0.2));
        door.position.set(storefrontX - side * 0.02, 1.23, shopWidth * 0.43);
        group.add(door);

        if (style === 'brick' || style === 'brownstone' || style === 'limestone') {
          if (i % 3 === 0) this.addFireEscape(group, side, height);
        }

        if (billboardIndexes.has(i + (side > 0 ? 2 : 0)) && height > 30) {
          const bb = BILLBOARDS[billboardCounter % BILLBOARDS.length];
          const boardHeight = rand(7, 9);
          const boardWidth = rand(9, 12);
          const board = new THREE.Mesh(
            new THREE.PlaneGeometry(boardWidth, boardHeight),
            new THREE.MeshBasicMaterial({ map: billboardTexture(`bb-${billboardCounter}`, bb[0], bb[1], bb[2]), toneMapped: false })
          );
          board.position.set(side * 13.87, rand(height * 0.4, height * 0.7), 0);
          board.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          group.add(board);
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.25, boardHeight + 0.45, boardWidth + 0.45), darkMetal);
          frame.position.copy(board.position);
          frame.position.x += side * 0.13;
          frame.castShadow = true;
          group.add(frame);
          const lightBar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, boardWidth * 0.8), new THREE.MeshBasicMaterial({ color: 0xffe3a6 }));
          lightBar.position.set(side * 13.5, board.position.y + boardHeight / 2 + 0.6, 0);
          group.add(lightBar);
          billboardCounter++;
        }

        mergeStaticMeshes(group);
        this.scene.add(group);
        this.buildings.push({ group, baseZ: z, side, style, height });
      }
    }
  }

  addWaterTower(group, side, height, z, width, depth) {
    const wood = makeMat(0x6b4a34, 0.94);
    const darkWood = makeMat(0x3f2c20, 0.95);
    const tower = new THREE.Group();
    tower.position.set(side * (14 + depth * 0.35), height, rand(-width * 0.3, width * 0.3));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.1, 0.15), darkWood);
      leg.position.set(x * 0.9, 1.55, z * 0.9);
      leg.castShadow = true;
      tower.add(leg);
    }
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.22, 3.2, 14), wood);
    tank.position.y = 4.4;
    tank.castShadow = true;
    tower.add(tank);
    for (let i = 0; i < 4; i++) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.045, 4, 14), darkWood);
      band.rotation.x = Math.PI / 2;
      band.position.y = 3.25 + i * 0.7;
      tower.add(band);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.5, 1.15, 14), darkWood);
    roof.position.y = 6.58;
    roof.castShadow = true;
    tower.add(roof);
    group.add(tower);
  }

  addAntenna(group, side, height, width, depth) {
    const poleMat = makeMat(0x3c3d3b, 0.5, 0.5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 5.5, 6), poleMat);
    pole.position.set(side * (16 + depth * 0.3), height + 2.75, rand(-width * 0.25, width * 0.25));
    pole.castShadow = true;
    group.add(pole);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xff3c2f });
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), lightMat);
    light.position.copy(pole.position);
    light.position.y += 2.8;
    group.add(light);
    this.blinkers.push(lightMat);
  }

  addFireEscape(group, side, height) {
    const iron = makeMat(0x2c2d2b, 0.58, 0.4);
    const levels = Math.min(4, Math.floor((height - 8) / 4));
    for (let level = 0; level < levels; level++) {
      const y = 7.5 + level * 3.7;
      const platform = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.09, 4.8), iron);
      platform.position.set(side * 13.3, y, 0);
      platform.castShadow = true;
      group.add(platform);
      for (const zOff of [-2.25, 0, 2.25]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.02, 0.05), iron);
        rail.position.set(side * 12.65, y + 0.51, zOff);
        group.add(rail);
      }
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.05, 0.05), iron);
      topRail.position.set(side * 13.3, y + 1.02, 2.38);
      group.add(topRail);
      const topRail2 = topRail.clone();
      topRail2.position.z = -2.38;
      group.add(topRail2);
      if (level < levels - 1) {
        const ladder = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.1, 0.52), iron);
        ladder.position.set(side * 13.25, y + 1.8, 1.45);
        ladder.rotation.z = side * 0.3;
        ladder.castShadow = true;
        group.add(ladder);
      }
    }
  }

  buildSkyline() {
    const group = new THREE.Group();
    const materials = [
      new THREE.MeshStandardMaterial({ color: 0x7a8590, roughness: 0.92 }),
      new THREE.MeshStandardMaterial({ color: 0x68747f, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x8d8b84, roughness: 0.92 }),
    ];
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1;
      const w = rand(10, 25);
      const d = rand(10, 22);
      const h = rand(28, 78);
      const b = new THREE.Mesh(new THREE.BoxGeometry(d, h, w), materials[i % 3]);
      b.position.set(side * rand(28, 65), h / 2, -60 - rand(0, 150));
      group.add(b);
    }
    const spireBase = new THREE.Mesh(new THREE.CylinderGeometry(5, 7.5, 44, 8), materials[2]);
    spireBase.position.set(-38, 22, -178);
    group.add(spireBase);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.2, 23, 8), materials[2]);
    spire.position.set(-38, 55.5, -178);
    group.add(spire);
    mergeStaticMeshes(group);
    this.scene.add(group);
    this.landmark = group;
  }

  buildCrosswalks() {
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd5cbb5, roughness: 0.88, transparent: true, opacity: 0.56 });
    const poleMat = makeMat(0x474b48, 0.55, 0.35);
    const signalMat = makeMat(0x1b1d1d, 0.6, 0.2);
    const glowMats = {
      red: new THREE.MeshBasicMaterial({ color: 0xff4530 }),
      amber: new THREE.MeshBasicMaterial({ color: 0xffb23b }),
      green: new THREE.MeshBasicMaterial({ color: 0x6bff85 }),
    };

    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      group.position.z = -15 - i * 63;
      for (let s = 0; s < 7; s++) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.01, 3.5), stripeMat);
        stripe.position.set(-5.1 + s * 1.7, 0.02, 0);
        stripe.receiveShadow = true;
        group.add(stripe);
      }
      const stop = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.01, 0.35), stripeMat);
      stop.position.set(0, 0.018, 2.35);
      group.add(stop);

      for (const side of [-1, 1]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 5.3, 8), poleMat);
        pole.position.set(side * 7.25, 2.65, 2.9);
        pole.castShadow = true;
        group.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.1, 0.1), poleMat);
        arm.position.set(side * 5.3, 5.22, 2.9);
        arm.castShadow = true;
        group.add(arm);
        const signal = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.1, 0.38), signalMat);
        signal.position.set(side * 4.1, 4.92, 2.9);
        group.add(signal);
        for (let l = 0; l < 3; l++) {
          const lens = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 6), [glowMats.red, glowMats.amber, glowMats.green][l]);
          lens.position.set(side * 4.1, 5.22 - l * 0.29, 2.7);
          lens.scale.z = 0.5;
          group.add(lens);
        }
        const streetSign = new THREE.Mesh(
          new THREE.PlaneGeometry(2.3, 0.55),
          new THREE.MeshBasicMaterial({ map: signTexture(`street-${i}-${side}`, 'W 42 ST', '', { bg: '#17513f', fg: '#f2ecdc', width: 512, height: 128, font: '600 70px Bahnschrift, sans-serif', border: false }), toneMapped: false })
        );
        streetSign.position.set(side * 7.25, 4.2, 2.86);
        streetSign.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
        group.add(streetSign);
      }
      mergeStaticMeshes(group);
      this.scene.add(group);
      this.crosswalks.push(group);
    }
  }

  buildProps() {
    const sideZ = [
      { side: -1, x: 7.65, z: -6 }, { side: 1, x: 7.65, z: -24 },
    ];
    const lampCount = 4;
    for (const side of [-1, 1]) {
      for (let i = 0; i < lampCount; i++) {
        const group = this.makeStreetLamp();
        group.position.set(side * 7.55, 0.19, 8 - i * 72 - (side > 0 ? 36 : 0));
        group.rotation.y = side > 0 ? Math.PI : 0;
        this.scene.add(group);
        this.props.push({ group, span: lampCount * 72, threshold: 24 });
      }
    }

    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const group = this.makeTree(i % 2);
        group.position.set(side * 8.7, 0.19, -2 - i * 81 - (side > 0 ? 40 : 0));
        this.scene.add(group);
        this.props.push({ group, span: 4 * 81, threshold: 24 });
      }
    }

    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const hydrant = this.makeHydrant();
        hydrant.position.set(side * 7.15, 0.2, -19 - i * 106 - (side > 0 ? 53 : 0));
        this.scene.add(hydrant);
        this.props.push({ group: hydrant, span: 3 * 106, threshold: 24 });
      }
      for (let i = 0; i < 2; i++) {
        const news = this.makeNewsBox(i);
        news.position.set(side * 8.15, 0.2, -33 - i * 139 - (side > 0 ? 69 : 0));
        this.scene.add(news);
        this.props.push({ group: news, span: 2 * 139, threshold: 24 });
      }
      for (let i = 0; i < 2; i++) {
        const vent = this.makeSteamVent();
        vent.group.position.set(side * 7.0, 0.2, -47 - i * 118 - (side > 0 ? 59 : 0));
        this.scene.add(vent.group);
        this.props.push({ group: vent.group, span: 2 * 118, threshold: 24, steam: vent.sprites });
      }
    }

    const cart = this.makeFoodCart();
    cart.position.set(-8.55, 0.2, -65);
    cart.rotation.y = 0.18;
    this.scene.add(cart);
    this.props.push({ group: cart, span: 400, threshold: 28 });

    const subway = this.makeSubwayEntrance();
    subway.position.set(9.25, 0.2, -44);
    subway.rotation.y = -0.08;
    this.scene.add(subway);
    this.props.push({ group: subway, span: 400, threshold: 30 });

    const busStop = this.makeBusStop();
    busStop.position.set(8.8, 0.2, -118);
    busStop.rotation.y = Math.PI;
    this.scene.add(busStop);
    this.props.push({ group: busStop, span: 400, threshold: 30 });

    for (const prop of this.props) mergeStaticMeshes(prop.group);
  }

  makeStreetLamp() {
    const group = new THREE.Group();
    const metal = makeMat(0x233026, 0.5, 0.4);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.55, 10), metal);
    base.position.y = 0.28;
    base.castShadow = true;
    group.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 6.8, 8), metal);
    pole.position.y = 3.6;
    pole.castShadow = true;
    group.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.08), metal);
    arm.position.set(-1.0, 6.92, 0);
    arm.rotation.z = -0.1;
    arm.castShadow = true;
    group.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.3), metal);
    head.position.set(-2.0, 6.82, 0);
    head.castShadow = true;
    group.add(head);
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.22), new THREE.MeshBasicMaterial({ color: 0xffe0a4 }));
    bulb.position.set(-2.0, 6.73, 0);
    group.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: particleTexture(), color: 0xffc36d, transparent: true, opacity: 0.32,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.scale.set(1.5, 1.5, 1);
    glow.position.set(-2.0, 6.68, 0);
    group.add(glow);
    return group;
  }

  makeTree(alt) {
    const group = new THREE.Group();
    const planter = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.65, 1.35), makeMat(0x4b4b45, 0.9));
    planter.position.y = 0.33;
    planter.castShadow = true;
    planter.receiveShadow = true;
    group.add(planter);
    const dirt = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.06, 1.12), makeMat(0x383027, 1));
    dirt.position.y = 0.67;
    group.add(dirt);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 3.6, 7), makeMat(0x574231, 0.95));
    trunk.position.y = 2.35;
    trunk.rotation.z = alt ? 0.04 : -0.05;
    trunk.castShadow = true;
    group.add(trunk);
    const leafMats = [makeMat(0x3e5b37, 0.92), makeMat(0x4b673f, 0.92), makeMat(0x334c33, 0.92)];
    for (let i = 0; i < 5; i++) {
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.9, 1.4), 1), leafMats[i % 3]);
      crown.position.set(rand(-0.8, 0.8), 4.35 + rand(-0.4, 1.0), rand(-0.8, 0.8));
      crown.castShadow = true;
      group.add(crown);
    }
    return group;
  }

  makeHydrant() {
    const group = new THREE.Group();
    const red = makeMat(0x9b3730, 0.7);
    const dark = makeMat(0x5d2622, 0.7);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.18, 10), dark);
    base.position.y = 0.09;
    group.add(base);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.18, 0.56, 10), red);
    body.position.y = 0.46;
    body.castShadow = true;
    group.add(body);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), red);
    dome.position.y = 0.74;
    group.add(dome);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.13, 8), dark);
    cap.position.y = 0.86;
    group.add(cap);
    for (const side of [-1, 1]) {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.24, 8), red);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(side * 0.21, 0.5, 0);
      group.add(nozzle);
    }
    return shadowify(group);
  }

  makeNewsBox(variant) {
    const group = new THREE.Group();
    const colors = [0x334b3d, 0x6c2e2c, 0x2d3c51];
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.42), makeMat(colors[variant % 3], 0.72));
    box.position.y = 0.48;
    box.castShadow = true;
    group.add(box);
    const window = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.3), new THREE.MeshBasicMaterial({ color: 0xf5ddb0 }));
    window.position.set(0, 0.65, 0.216);
    group.add(window);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.17), new THREE.MeshBasicMaterial({ map: signTexture(`news-${variant}`, 'NEWS', '', { bg: '#ece1c9', fg: '#232323', width: 256, height: 128, font: '900 82px Bahnschrift, sans-serif', border: false }), toneMapped: false }));
    label.position.set(0, 0.3, 0.217);
    group.add(label);
    return group;
  }

  makeSteamVent() {
    const group = new THREE.Group();
    const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.045, 18), makeMat(0x302f2b, 0.75, 0.3));
    cover.position.y = 0.02;
    cover.receiveShadow = true;
    group.add(cover);
    const sprites = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({
        map: particleTexture(), color: 0xe1ddd4, transparent: true, opacity: 0.16,
        depthWrite: false, blending: THREE.NormalBlending,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.scale.set(1.3 + i * 0.25, 2.0 + i * 0.4, 1);
      sprite.position.set(rand(-0.15, 0.15), 0.4, rand(-0.15, 0.15));
      sprite.userData.offset = i * 1.2 + rand(0, 0.6);
      group.add(sprite);
      sprites.push(sprite);
    }
    return { group, sprites };
  }

  makeFoodCart() {
    const group = new THREE.Group();
    const metal = makeMat(0x9aa09b, 0.35, 0.7);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.0, 2.5), metal);
    body.position.y = 0.85;
    body.castShadow = true;
    group.add(body);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.09, 2.65), makeMat(0x4f4a40, 0.45));
    counter.position.y = 1.38;
    group.add(counter);
    const umbrellaPole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.9, 7), makeMat(0x777064, 0.5, 0.4));
    umbrellaPole.position.set(0, 2.75, 0);
    group.add(umbrellaPole);
    const umbMat = makeMat(0xb03b31, 0.8);
    const umbrella = new THREE.Mesh(new THREE.ConeGeometry(1.8, 0.6, 8, 1, true), umbMat);
    umbrella.position.y = 4.1;
    umbrella.rotation.y = Math.PI / 8;
    umbrella.castShadow = true;
    group.add(umbrella);
    const stripeMat = makeMat(0xe9dfc9, 0.8);
    for (let i = 0; i < 8; i++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.015, 1.6), stripeMat);
      stripe.position.set(Math.cos(i / 8 * Math.PI * 2) * 0.86, 4.41, Math.sin(i / 8 * Math.PI * 2) * 0.86);
      stripe.rotation.y = -i / 8 * Math.PI * 2 + Math.PI / 2;
      stripe.rotation.z = 0.33;
      group.add(stripe);
    }
    for (const z of [-0.8, 0.8]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.13, 12), makeMat(0x1f2020, 0.7));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(0.92, 0.3, z);
      group.add(wheel);
      const wheel2 = wheel.clone();
      wheel2.position.x = -0.92;
      group.add(wheel2);
    }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.44), new THREE.MeshBasicMaterial({
      map: signTexture('cart', 'HOT DOGS', 'PRETZELS · COFFEE', { bg: '#e7d9b6', fg: '#8e2f24', width: 512, height: 180, font: '900 78px Georgia, serif', border: false }), toneMapped: false,
    }));
    sign.position.set(0, 1.08, 1.28);
    group.add(sign);
    return shadowify(group);
  }

  makeSubwayEntrance() {
    const group = new THREE.Group();
    const iron = makeMat(0x234735, 0.55, 0.35);
    const dark = makeMat(0x0d1110, 1);
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.4), dark);
    hole.rotation.x = -Math.PI / 2;
    hole.position.y = 0.02;
    group.add(hole);
    for (const x of [-1.3, 1.3]) {
      for (const z of [-1.8, 1.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.1, 0.09), iron);
        post.position.set(x, 0.55, z);
        post.castShadow = true;
        group.add(post);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.6), iron);
      rail.position.set(x, 1.08, 0);
      group.add(rail);
    }
    const globePole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 2.3, 6), iron);
    globePole.position.set(1.3, 1.15, -1.8);
    group.add(globePole);
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), new THREE.MeshBasicMaterial({ color: 0x67c67c }));
    globe.position.set(1.3, 2.3, -1.8);
    group.add(globe);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.48), new THREE.MeshBasicMaterial({
      map: signTexture('subway', 'SUBWAY', 'UPTOWN & QUEENS', { bg: '#1a4a31', fg: '#f2ebd7', width: 512, height: 190, font: '700 72px Bahnschrift, sans-serif', border: true, accent: '#d9c596' }), toneMapped: false,
    }));
    sign.position.set(0, 1.44, 0.5);
    sign.rotation.x = -0.12;
    group.add(sign);
    return group;
  }

  makeBusStop() {
    const group = new THREE.Group();
    const metal = makeMat(0x313a38, 0.5, 0.5);
    const glass = new THREE.MeshStandardMaterial({ color: 0x8cb5ba, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.6 });
    for (const z of [-2.7, 2.7]) {
      for (const x of [-0.9, 0.9]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.7, 0.08), metal);
        post.position.set(x, 1.35, z);
        post.castShadow = true;
        group.add(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 5.8), metal);
    roof.position.y = 2.72;
    roof.castShadow = true;
    group.add(roof);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.2), glass);
    back.rotation.y = Math.PI / 2;
    back.position.set(0, 1.45, 0);
    group.add(back);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 3.4), makeMat(0x5a4632, 0.8));
    bench.position.set(-0.4, 0.55, 0);
    group.add(bench);
    const ad = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.1), new THREE.MeshBasicMaterial({
      map: billboardTexture('bus-ad', 'OBJECT!', 'COUNSEL RUSH · THE CITY AWAITS', '#2b3038'), toneMapped: false,
    }));
    ad.rotation.y = -Math.PI / 2;
    ad.position.set(0.04, 1.5, 0);
    group.add(ad);
    return group;
  }

  buildPedestrians() {
    const coatColors = [0x3b4354, 0x5a3e36, 0x2f453d, 0x494149, 0x6b5b43, 0x29363f];
    const skinColors = [0xd6a27d, 0x8e6146, 0xe0b08d, 0x6f4a35, 0xc79372];
    for (let i = 0; i < 12; i++) {
      const side = i % 2 ? 1 : -1;
      const coat = new THREE.MeshStandardMaterial({ color: coatColors[i % coatColors.length], roughness: 0.88 });
      const skin = new THREE.MeshStandardMaterial({ color: skinColors[i % skinColors.length], roughness: 0.9 });
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.26, 0.88, 7), coat);
      body.position.y = 1.15;
      body.castShadow = true;
      group.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin);
      head.position.y = 1.73;
      head.castShadow = true;
      group.add(head);
      const legs = [];
      for (const sideL of [-1, 1]) {
        const leg = new THREE.Group();
        leg.position.set(sideL * 0.1, 0.72, 0);
        const pant = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.68, 0.12), makeMat(0x24272b, 0.9));
        pant.position.y = -0.32;
        pant.castShadow = true;
        leg.add(pant);
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.24), makeMat(0x171819, 0.8));
        shoe.position.set(0, -0.68, -0.05);
        leg.add(shoe);
        group.add(leg);
        legs.push(leg);
      }
      const scale = rand(0.82, 1.02);
      group.scale.setScalar(scale);
      group.position.set(side * rand(9.2, 12.2), 0.19, rand(-140, 5));
      group.rotation.y = Math.PI;
      this.scene.add(group);
      this.pedestrians.push({
        group, legs, phase: rand(0, Math.PI * 2), speed: rand(0.6, 1.2), side,
        x: group.position.x,
      });
    }
  }

  update(dt, speed, playerX = 0) {
    this.time += dt;
    const dz = speed * dt;
    this.asphaltTexture.offset.y -= dz / 25.5;
    this.sidewalkTexture.offset.y -= dz / 22.0;

    for (let i = 0; i < this.dashes.length; i++) {
      const d = this.dashes[i];
      d.z += dz;
      if (d.z > 14) d.z -= 36 * 5.2;
      this._dashMatrix ??= new THREE.Matrix4();
      this._dashMatrix.makeTranslation(d.x, 0.018, d.z);
      this.dashMesh.setMatrixAt(i, this._dashMatrix);
    }
    this.dashMesh.instanceMatrix.needsUpdate = true;

    for (const arrow of this.arrows) {
      arrow.position.z += dz;
      if (arrow.position.z > 16) arrow.position.z -= 8 * 37;
    }

    for (const manhole of this.manholes) {
      manhole.position.z += dz;
      if (manhole.position.z > 18) manhole.position.z -= 6 * 26;
    }

    for (const cw of this.crosswalks) {
      cw.position.z += dz;
      if (cw.position.z > 22) cw.position.z -= 4 * 63;
      cw.visible = cw.position.z > -188;
    }

    for (const b of this.buildings) {
      b.group.position.z += dz;
      if (b.group.position.z > 40) b.group.position.z -= this.buildingsSpan;
      b.group.visible = b.group.position.z > -188;
    }

    for (const p of this.props) {
      p.group.position.z += dz;
      if (p.group.position.z > p.threshold) p.group.position.z -= p.span;
      p.group.visible = p.group.position.z > -188;
      if (p.steam) {
        for (const sprite of p.steam) {
          const t = (this.time * 0.32 + sprite.userData.offset) % 1;
          sprite.position.y = 0.2 + t * 2.5;
          sprite.position.x = Math.sin((this.time + sprite.userData.offset) * 0.5) * 0.3;
          sprite.material.opacity = 0.19 * (1 - t) * Math.min(1, t * 5);
          const s = 0.9 + t * 1.5;
          sprite.scale.set(s, s * 1.45, 1);
        }
      }
    }

    for (const p of this.pedestrians) {
      const walk = p.speed * dt;
      p.group.position.z += dz + walk;
      p.group.position.x = p.x + Math.sin(this.time * 0.25 + p.phase) * 0.08 * p.side;
      p.phase += dt * p.speed * 5.5;
      const s = Math.sin(p.phase);
      p.legs[0].rotation.x = s * 0.5;
      p.legs[1].rotation.x = -s * 0.5;
      p.group.position.y = 0.19 + Math.abs(Math.cos(p.phase)) * 0.035;
      p.group.visible = p.group.position.z > -176;
      if (p.group.position.z > 18) {
        p.group.position.z -= 160;
        p.group.position.x = p.side * rand(9.2, 12.2);
        p.x = p.group.position.x;
      }
    }

    const blink = Math.sin(this.time * 3.2) > 0.72;
    for (const mat of this.blinkers) mat.color.setHex(blink ? 0xff2d24 : 0x3d1714);

    if (this.landmark) this.landmark.position.z = Math.sin(this.time * 0.004) * 4;
  }
}
