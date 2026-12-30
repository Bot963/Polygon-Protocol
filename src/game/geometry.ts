import * as THREE from 'three';
import { ARENA_HALF_H, ARENA_HALF_W, COLORS } from './types';
import { ProceduralTexturePack } from './textures';
import { createHoloShieldMaterial, createPhaseAuraMaterial } from './shaders';

// Active procedural texture pack injected at Game boot so builders stay crisp & ergonomic
let activeTex: ProceduralTexturePack | null = null;
let softwareGlMode = false;

export function setGeometryContext(tex: ProceduralTexturePack, isSoftwareGl: boolean): void {
  activeTex = tex;
  softwareGlMode = isSoftwareGl;
}

function makeEdges(geo: THREE.BufferGeometry, color: number, opacity = 0.95, threshold = 18): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(geo, threshold);
  const mat = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
  });
  return new THREE.LineSegments(edges, mat);
}

function makeHullArmorMat(
  color = 0x1c2333,
  emissiveColor = 0x00f0ff,
  emissiveIntensity = 0.45,
  useIndustrial = false,
): THREE.MeshStandardMaterial {
  const map = useIndustrial ? activeTex?.armorMap : activeTex?.hullMap;
  const bumpMap = useIndustrial ? activeTex?.armorBumpMap : activeTex?.hullBumpMap;
  const emissiveMap = activeTex?.circuitEmissiveMap;
  return new THREE.MeshStandardMaterial({
    color,
    map: map ?? undefined,
    bumpMap: bumpMap ?? undefined,
    bumpScale: useIndustrial ? 0.08 : 0.055,
    metalness: 0.85,
    roughness: useIndustrial ? 0.3 : 0.22,
    emissive: emissiveColor,
    emissiveMap: emissiveMap ?? undefined,
    emissiveIntensity,
  });
}

function makeNeonMat(color: number, intensity = 1.8, opacity = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.16,
    metalness: 0.2,
    transparent: opacity < 1,
    opacity,
    side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
}

export interface ArenaFloorRig {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  borderMat: THREE.MeshStandardMaterial;
  ripples: THREE.Vector4[];
  rippleTimes: number[];
  pushRipple: (x: number, z: number, strength?: number, colorHex?: number) => void;
  update: (time: number, accentHex: number) => void;
}

/**
 * Multi-layered Parallax 3D Cyber-Trench Arena Floor:
 * - Reflective dark metallic sub-floor beneath Y=0 catching ship lights
 * - Floating glowing shader energy grid with dynamic explosion ripples
 * - Distant drifting monolith towers & colossal rotating cyber-rings below Y=-5
 */
export function createArenaFloor(): ArenaFloorRig {
  const group = new THREE.Group();

  // Layer 1: Dark reflective metallic sub-floor (catches dynamic PointLights)
  const subFloorGeo = new THREE.PlaneGeometry(96, 72);
  subFloorGeo.rotateX(-Math.PI / 2);
  const subFloorMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d18,
    map: activeTex?.armorMap ?? undefined,
    bumpMap: activeTex?.armorBumpMap ?? undefined,
    bumpScale: 0.04,
    metalness: 0.88,
    roughness: 0.28,
  });
  const subFloor = new THREE.Mesh(subFloorGeo, subFloorMat);
  subFloor.position.y = -0.34;
  group.add(subFloor);

  // Layer 2: Floating glowing energy grid shader (transparent between grid lines!)
  const ripples = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0));
  const rippleColors = Array.from({ length: 6 }, () => new THREE.Vector3(0, 0.94, 1.0));
  const rippleTimes = new Array<number>(6).fill(-99);
  let nextIdx = 0;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uArenaHalf: { value: new THREE.Vector2(ARENA_HALF_W, ARENA_HALF_H) },
      uAccent: { value: new THREE.Color(COLORS.CYAN) },
      uRipples: { value: ripples },
      uRippleColors: { value: rippleColors },
    },
    vertexShader: `
      uniform float uTime;
      uniform vec4 uRipples[6];
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float disp = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 r = uRipples[i];
          if (r.w > 0.001) {
            float age = uTime - r.z;
            if (age >= 0.0 && age < 1.8) {
              float d = distance(worldPos.xz, r.xy);
              float ringPos = age * 18.0;
              float band = exp(-pow((d - ringPos) * 0.55, 2.0));
              float fade = (1.0 - age / 1.8) * r.w;
              disp -= sin((d - ringPos) * 1.45) * band * fade * 0.36;
            }
          }
        }
        worldPos.y += disp;
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec2 uArenaHalf;
      uniform vec3 uAccent;
      uniform vec4 uRipples[6];
      uniform vec3 uRippleColors[6];
      varying vec3 vWorldPos;

      float gridLine(vec2 p, float scale, float width) {
        vec2 coord = p / scale;
        vec2 grid = abs(fract(coord - 0.5) - 0.5) / fwidth(coord);
        float line = min(grid.x, grid.y);
        return 1.0 - min(line / width, 1.0);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float fine = gridLine(p, 2.0, 1.15);
        float major = gridLine(p, 8.0, 1.55);

        vec2 edgeDist = abs(p) - uArenaHalf;
        float outside = max(edgeDist.x, edgeDist.y);
        float inArena = 1.0 - smoothstep(-0.15, 0.25, outside);
        float boundaryGlow = exp(-pow(abs(outside) * 2.0, 2.0));

        vec3 fineCol = mix(vec3(0.06, 0.09, 0.2), vec3(0.09, 0.16, 0.34), inArena);
        vec3 majorCol = mix(vec3(0.11, 0.18, 0.38), mix(vec3(0.18, 0.28, 0.52), uAccent * 0.72, 0.42), inArena);

        vec3 col = fineCol * fine * mix(0.24, 0.75, inArena);
        col += majorCol * major * mix(0.32, 1.0, inArena);

        float rippleAlpha = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 r = uRipples[i];
          if (r.w > 0.001) {
            float age = uTime - r.z;
            if (age >= 0.0 && age < 1.8) {
              float d = distance(p, r.xy);
              float ringPos = age * 18.0;
              float band = exp(-pow((d - ringPos) * 0.65, 2.0));
              float fade = (1.0 - age / 1.8) * r.w;
              col += uRippleColors[i] * band * fade * (0.45 + fine * 1.4 + major * 1.6);
              rippleAlpha += band * fade * 0.6;
            }
          }
        }

        float pulse = 0.8 + 0.2 * sin(uTime * 2.6);
        col += uAccent * boundaryGlow * 0.9 * pulse;

        float radialFade = exp(-pow(length(p) * 0.017, 2.1));
        float alpha = clamp((fine * 0.42 + major * 0.68 + boundaryGlow * 0.75 + rippleAlpha) * radialFade, 0.0, 0.96);
        if (alpha < 0.02) discard;

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const floorGeo = new THREE.PlaneGeometry(160, 160, 88, 88);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, material);
  floorMesh.position.y = -0.02;
  group.add(floorMesh);

  // Armored perimeter cyber-rails + glowing inner bevel strips
  const borderMat = makeNeonMat(COLORS.CYAN, 1.7);
  const railMat = makeHullArmorMat(0x131826, COLORS.CYAN, 0.28, true);

  const railT = 0.52;
  const topBotGeo = new THREE.BoxGeometry(ARENA_HALF_W * 2 + railT * 2, 0.48, railT);
  const leftRightGeo = new THREE.BoxGeometry(railT, 0.48, ARENA_HALF_H * 2);

  [
    { geo: topBotGeo, pos: [0, 0.12, -ARENA_HALF_H - railT * 0.5] as [number, number, number] },
    { geo: topBotGeo, pos: [0, 0.12, ARENA_HALF_H + railT * 0.5] as [number, number, number] },
    { geo: leftRightGeo, pos: [-ARENA_HALF_W - railT * 0.5, 0.12, 0] as [number, number, number] },
    { geo: leftRightGeo, pos: [ARENA_HALF_W + railT * 0.5, 0.12, 0] as [number, number, number] },
  ].forEach(({ geo, pos }) => {
    const m = new THREE.Mesh(geo, railMat);
    m.position.set(...pos);
    m.add(makeEdges(geo, COLORS.CYAN, 0.55));
    group.add(m);
  });

  const stripGeoH = new THREE.BoxGeometry(ARENA_HALF_W * 2, 0.1, 0.11);
  const stripGeoV = new THREE.BoxGeometry(0.11, 0.1, ARENA_HALF_H * 2);
  const sTop = new THREE.Mesh(stripGeoH, borderMat);
  sTop.position.set(0, 0.08, -ARENA_HALF_H);
  const sBot = new THREE.Mesh(stripGeoH, borderMat);
  sBot.position.set(0, 0.08, ARENA_HALF_H);
  const sLeft = new THREE.Mesh(stripGeoV, borderMat);
  sLeft.position.set(-ARENA_HALF_W, 0.08, 0);
  const sRight = new THREE.Mesh(stripGeoV, borderMat);
  sRight.position.set(ARENA_HALF_W, 0.08, 0);
  group.add(sTop, sBot, sLeft, sRight);

  // Corner monolith emitter pylons
  const pylonGeo = new THREE.OctahedronGeometry(0.68, 0);
  const baseGeo = new THREE.CylinderGeometry(0.85, 1.12, 0.9, 6);
  const cornerBeacons: THREE.Mesh[] = [];
  [
    [-ARENA_HALF_W, -ARENA_HALF_H],
    [ARENA_HALF_W, -ARENA_HALF_H],
    [-ARENA_HALF_W, ARENA_HALF_H],
    [ARENA_HALF_W, ARENA_HALF_H],
  ].forEach(([cx, cz]) => {
    const base = new THREE.Mesh(baseGeo, railMat);
    base.position.set(cx, 0.35, cz);
    base.add(makeEdges(baseGeo, COLORS.CYAN, 0.4));
    const beacon = new THREE.Mesh(pylonGeo, borderMat);
    beacon.position.set(cx, 1.55, cz);
    beacon.scale.set(0.75, 1.45, 0.75);
    beacon.add(makeEdges(pylonGeo, 0xffffff, 0.65));
    group.add(base, beacon);
    cornerBeacons.push(beacon);
  });

  // Layer 3: Deep Parallax Cyber-Trench (below Y = -5)
  const trenchRings: THREE.Mesh[] = [];
  const ringConfigs = [
    { r: 22, y: -6.5, color: 0x0f2544 },
    { r: 32, y: -9.5, color: 0x1a153a },
    { r: 44, y: -13.0, color: 0x0d2b38 },
  ];
  ringConfigs.forEach((cfg, idx) => {
    const rGeo = new THREE.TorusGeometry(cfg.r, 0.24, 6, idx % 2 === 0 ? 6 : 8);
    rGeo.rotateX(Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({
      color: cfg.color,
      transparent: true,
      opacity: 0.55,
      wireframe: idx === 1,
    });
    const rm = new THREE.Mesh(rGeo, rMat);
    rm.position.y = cfg.y;
    group.add(rm);
    trenchRings.push(rm);
  });

  // Distant floating obsidian monolith pillars below & surrounding arena
  const pillarGeo = new THREE.BoxGeometry(1, 1, 1);
  const pillarMat = makeHullArmorMat(0x0c1020, COLORS.CYAN, 0.14, true);
  const pillarCount = 32;
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < pillarCount; i++) {
    const angle = (i / pillarCount) * Math.PI * 2 + (i % 3) * 0.12;
    const dist = 28 + (i % 5) * 6.8;
    const h = 8 + (i % 5) * 4.5;
    const w = 1.4 + (i % 3) * 0.9;
    dummy.position.set(Math.cos(angle) * dist, -h * 0.72 - 3.5, Math.sin(angle) * dist * 0.8);
    dummy.rotation.set(0, angle + Math.PI * 0.25, 0);
    dummy.scale.set(w, h, w);
    dummy.updateMatrix();
    pillars.setMatrixAt(i, dummy.matrix);
  }
  pillars.instanceMatrix.needsUpdate = true;
  pillars.computeBoundingSphere();
  group.add(pillars);

  // Subtle drifting cyber dust points in the trench below Y=-2
  const dustCount = 120;
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 90;
    dustPos[i * 3 + 1] = -2.5 - Math.random() * 14;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 70;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0x5bdcff,
    size: 0.24,
    transparent: true,
    opacity: 0.45,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);

  const tmpColor = new THREE.Color();

  const pushRipple = (x: number, z: number, strength = 1.0, colorHex: number = COLORS.CYAN) => {
    const idx = nextIdx;
    nextIdx = (nextIdx + 1) % 6;
    ripples[idx].set(x, z, material.uniforms.uTime.value, strength);
    tmpColor.setHex(colorHex);
    rippleColors[idx].set(tmpColor.r, tmpColor.g, tmpColor.b);
    rippleTimes[idx] = material.uniforms.uTime.value;
  };

  const update = (time: number, accentHex: number) => {
    material.uniforms.uTime.value = time;
    material.uniforms.uAccent.value.setHex(accentHex);
    borderMat.color.setHex(accentHex);
    borderMat.emissive.setHex(accentHex);
    for (let i = 0; i < cornerBeacons.length; i++) {
      cornerBeacons[i].rotation.y = time * 1.1 + i * 1.57;
      cornerBeacons[i].position.y = 1.55 + Math.sin(time * 2.2 + i) * 0.16;
    }
    trenchRings.forEach((r, idx) => {
      r.rotation.z = time * (idx % 2 === 0 ? 0.08 : -0.06);
    });
    dust.rotation.y = time * 0.015;
  };

  return { group, material, borderMat, ripples, rippleTimes, pushRipple, update };
}

/**
 * AAA TRIANGLE — "The Striker" (Cyan)
 * Dark-titanium delta fuselage, forward-canting swept wings, recessed plasma core cage,
 * dual articulated wingtip railgun barrels with recoil, and volumetric twin thruster plumes.
 */
export function buildTriangleShip(): {
  group: THREE.Group;
  thrusters: THREE.Mesh[];
  barrels: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x162434, COLORS.CYAN, 0.52);

  // Delta main fuselage
  const bodyGeo = new THREE.ConeGeometry(0.72, 2.25, 4);
  bodyGeo.rotateX(-Math.PI / 2);
  bodyGeo.rotateZ(Math.PI / 4);
  bodyGeo.scale(1.05, 0.36, 1.0);
  const body = new THREE.Mesh(bodyGeo, hullMat);
  body.add(makeEdges(bodyGeo, COLORS.CYAN, 0.95));
  group.add(body);

  // Recessed glowing plasma core cage
  const coreGeo = new THREE.OctahedronGeometry(0.28, 0);
  const core = new THREE.Mesh(coreGeo, makeNeonMat(0x88ffff, 2.5));
  core.position.set(0, 0.22, 0.08);
  core.scale.set(0.9, 0.7, 1.8);
  group.add(core);
  const cageGeo = new THREE.CylinderGeometry(0.26, 0.32, 0.75, 6, 1, true);
  cageGeo.rotateX(Math.PI / 2);
  const cage = new THREE.Mesh(cageGeo, makeHullArmorMat(0x0c1622, COLORS.CYAN, 0.4));
  cage.position.set(0, 0.22, 0.08);
  cage.add(makeEdges(cageGeo, COLORS.CYAN, 0.9));
  group.add(cage);

  // Swept forward-canting wings
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.lineTo(1.15, -0.45);
  wingShape.lineTo(0.95, -0.78);
  wingShape.lineTo(0, -0.18);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  wingGeo.rotateX(Math.PI / 2);

  const wL = new THREE.Mesh(wingGeo, hullMat);
  wL.position.set(0.22, 0.05, 0.55);
  wL.scale.x = -1;
  wL.add(makeEdges(wingGeo, COLORS.CYAN, 0.9));
  const wR = new THREE.Mesh(wingGeo, hullMat);
  wR.position.set(-0.22, 0.05, 0.55);
  wR.add(makeEdges(wingGeo, COLORS.CYAN, 0.9));
  group.add(wL, wR);

  // Dual articulated wingtip railgun barrels (recoil on shot)
  const barrelGeo = new THREE.CylinderGeometry(0.065, 0.085, 1.05, 8);
  barrelGeo.rotateX(Math.PI / 2);
  const barrelMat = makeHullArmorMat(0x28364a, COLORS.CYAN, 0.65);
  const bL = new THREE.Mesh(barrelGeo, barrelMat);
  bL.position.set(-0.98, 0.05, -0.25);
  bL.add(makeEdges(barrelGeo, COLORS.CYAN, 0.95));
  const bR = bL.clone();
  bR.position.x = 0.98;
  group.add(bL, bR);

  // Twin volumetric thruster plumes
  const thrGeo = new THREE.ConeGeometry(0.2, 0.95, 10, 1, true);
  thrGeo.rotateX(Math.PI / 2);
  thrGeo.translate(0, 0, 0.48);
  const thrMat = new THREE.MeshBasicMaterial({
    color: 0x00f6ff,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const thrL = new THREE.Mesh(thrGeo, thrMat);
  thrL.position.set(-0.34, 0, 0.96);
  const thrR = new THREE.Mesh(thrGeo, thrMat);
  thrR.position.set(0.34, 0, 0.96);
  group.add(thrL, thrR);

  // Nose lance tip
  const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), makeNeonMat(0xffffff, 2.5));
  tip.scale.set(0.55, 0.55, 1.8);
  tip.position.set(0, 0.02, -1.16);
  group.add(tip);

  return { group, thrusters: [thrL, thrR], barrels: [bL, bR] };
}

/**
 * AAA SQUARE — "The Bastion" (Amber)
 * Heavy mech-chassis, rotating corner gyro-stabilizers, armored reactor vents,
 * twin recoiling flak cannons, and curved multi-pane GLSL holographic Aegis shield.
 */
export function buildSquareShip(): {
  group: THREE.Group;
  shield: THREE.Group;
  shieldMat: THREE.ShaderMaterial;
  gyros: THREE.Mesh[];
  barrels: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x282015, COLORS.AMBER, 0.35, true);

  // Heavy beveled mech-chassis
  const shape = new THREE.Shape();
  const s = 0.68;
  shape.moveTo(-s, -s);
  shape.lineTo(s, -s);
  shape.lineTo(s, s);
  shape.lineTo(-s, s);
  shape.closePath();
  const hullGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.48,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.12,
    bevelSegments: 2,
  });
  hullGeo.center();
  hullGeo.rotateX(Math.PI / 2);
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.add(makeEdges(hullGeo, COLORS.AMBER, 0.95, 22));
  group.add(hull);

  // Armored dorsal reactor vents with glowing amber furnace core
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.62), makeNeonMat(COLORS.AMBER, 2.0));
  core.position.y = 0.14;
  group.add(core);
  const ventGeo = new THREE.BoxGeometry(0.76, 0.12, 0.12);
  [-0.2, 0, 0.2].forEach((vz) => {
    const vent = new THREE.Mesh(ventGeo, hullMat);
    vent.position.set(0, 0.44, vz);
    group.add(vent);
  });

  // 4 rotating corner gyro-stabilizers
  const gyroGeo = new THREE.TorusGeometry(0.24, 0.06, 6, 12);
  const gyroMat = makeHullArmorMat(0x3a2d18, COLORS.GOLD, 0.55);
  const gyros: THREE.Mesh[] = [];
  [
    [-0.78, -0.78],
    [0.78, -0.78],
    [-0.78, 0.78],
    [0.78, 0.78],
  ].forEach(([gx, gz]) => {
    const g = new THREE.Mesh(gyroGeo, gyroMat);
    g.position.set(gx, 0.14, gz);
    g.add(makeEdges(gyroGeo, COLORS.GOLD, 0.85));
    group.add(g);
    gyros.push(g);
  });

  // Twin heavy recoiling flak cannons
  const barrelGeo = new THREE.BoxGeometry(0.24, 0.22, 0.66);
  const bL = new THREE.Mesh(barrelGeo, makeHullArmorMat(0x362a18, COLORS.AMBER, 0.45, true));
  bL.position.set(-0.38, 0.1, -0.92);
  bL.add(makeEdges(barrelGeo, COLORS.GOLD, 0.9));
  const bR = bL.clone();
  bR.position.x = 0.38;
  group.add(bL, bR);

  // Curved multi-pane holographic Aegis barrier using custom GLSL Fresnel/hex/ripple shader
  const shield = new THREE.Group();
  const shieldMat = createHoloShieldMaterial(COLORS.AMBER);
  const arcGeo = new THREE.CylinderGeometry(1.9, 1.9, 1.08, 32, 8, true, Math.PI - 0.96, 1.92);
  const arcMesh = new THREE.Mesh(arcGeo, shieldMat);
  arcMesh.position.y = 0.14;
  shield.add(arcMesh);

  const rimGeo = new THREE.TorusGeometry(1.9, 0.045, 8, 32, 1.92);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.rotateY(Math.PI / 2 - 0.96);
  const rimTop = new THREE.Mesh(rimGeo, makeNeonMat(COLORS.GOLD, 2.2));
  rimTop.position.y = 0.68;
  const rimBot = rimTop.clone();
  rimBot.position.y = -0.4;
  shield.add(rimTop, rimBot);
  group.add(shield);

  return { group, shield, shieldMat, gyros, barrels: [bL, bR] };
}

/**
 * AAA CIRCLE — "The Flux" (Magenta)
 * Central plasma singularity orb surrounded by 3 gimbaled counter-rotating
 * mechanical halo rings with embedded emitter nodes and a Fresnel phase aura.
 */
export function buildCircleShip(): {
  group: THREE.Group;
  ringA: THREE.Group;
  ringB: THREE.Group;
  ringC: THREE.Group;
  auraMat: THREE.ShaderMaterial;
} {
  const group = new THREE.Group();

  // Central plasma singularity core
  const coreGeo = new THREE.IcosahedronGeometry(0.56, 2);
  const core = new THREE.Mesh(coreGeo, makeNeonMat(COLORS.MAGENTA, 2.2));
  core.add(makeEdges(new THREE.IcosahedronGeometry(0.62, 0), 0xffa8df, 0.9));
  group.add(core);

  const makeGimbalRing = (r: number, tube: number, nodeCount: number, color: number): THREE.Group => {
    const g = new THREE.Group();
    const rMesh = new THREE.Mesh(
      new THREE.TorusGeometry(r, tube, 8, 36),
      makeHullArmorMat(0x2a0f22, color, 0.85),
    );
    g.add(rMesh);
    const nGeo = new THREE.OctahedronGeometry(0.14, 0);
    for (let i = 0; i < nodeCount; i++) {
      const a = (i / nodeCount) * Math.PI * 2;
      const n = new THREE.Mesh(nGeo, makeNeonMat(0xffffff, 2.1));
      n.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      g.add(n);
    }
    return g;
  };

  const ringA = makeGimbalRing(0.95, 0.068, 4, COLORS.MAGENTA);
  ringA.rotation.x = Math.PI * 0.42;
  const ringB = makeGimbalRing(1.16, 0.056, 6, 0xff5eb5);
  ringB.rotation.y = Math.PI * 0.35;
  ringB.rotation.x = -Math.PI * 0.28;
  const ringC = makeGimbalRing(1.36, 0.044, 3, COLORS.VIOLET);
  ringC.rotation.y = -Math.PI * 0.48;
  group.add(ringA, ringB, ringC);

  // Fresnel energy distortion phase aura sphere
  const auraMat = createPhaseAuraMaterial(COLORS.MAGENTA);
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.48, 24, 18), auraMat);
  group.add(aura);

  // Crisp aim chevron
  const pointer = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.46, 4).rotateX(-Math.PI / 2),
    makeNeonMat(0xffffff, 2.3),
  );
  pointer.position.set(0, 0.1, -1.2);
  group.add(pointer);

  return { group, ringA, ringB, ringC, auraMat };
}

/**
 * AAA PENTAGON (50% Synthesis)
 * Articulated unfolding armor plates around a dodecahedron reactor + holo shield.
 */
export function buildPentagonShip(): {
  group: THREE.Group;
  core: THREE.Mesh;
  shield: THREE.Group;
  shieldMat: THREE.ShaderMaterial;
  ring: THREE.Mesh;
  plates: THREE.Group[];
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x162436, COLORS.CYAN, 0.55);

  const prismGeo = new THREE.CylinderGeometry(0.94, 0.94, 0.58, 5);
  prismGeo.rotateY(Math.PI);
  const prism = new THREE.Mesh(prismGeo, hullMat);
  prism.add(makeEdges(prismGeo, COLORS.GOLD, 1.0));
  group.add(prism);

  const core = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.58, 0),
    makeNeonMat(COLORS.CYAN, 2.1),
  );
  core.position.y = 0.3;
  core.add(makeEdges(new THREE.DodecahedronGeometry(0.62, 0), 0xffffff, 0.95));
  group.add(core);

  // 5 unfolding mechanical armor wing plates
  const plates: THREE.Group[] = [];
  const plateGeo = new THREE.BoxGeometry(0.55, 0.14, 0.72);
  for (let i = 0; i < 5; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 5) * Math.PI * 2;
    const plate = new THREE.Mesh(plateGeo, makeHullArmorMat(0x282218, COLORS.AMBER, 0.45, true));
    plate.position.set(0, 0.12, -1.02);
    plate.add(makeEdges(plateGeo, COLORS.GOLD, 0.9));
    pivot.add(plate);
    group.add(pivot);
    plates.push(pivot);
  }

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.42, 0.06, 8, 5).rotateX(Math.PI / 2),
    makeNeonMat(COLORS.AMBER, 2.0),
  );
  ring.position.y = -0.06;
  group.add(ring);

  const shield = new THREE.Group();
  const shieldMat = createHoloShieldMaterial(COLORS.CYAN);
  const arcGeo = new THREE.CylinderGeometry(1.98, 1.98, 1.04, 28, 6, true, Math.PI - 0.88, 1.76);
  shield.add(new THREE.Mesh(arcGeo, shieldMat));
  group.add(shield);

  return { group, core, shield, shieldMat, ring, plates };
}

/**
 * AAA OCTAGON OVERDRIVE (100% Synthesis)
 * Spinning prismatic stellated octahedron + golden/prismatic energy wings + celestial rings.
 */
export function buildOctagonOverdriveShip(): {
  group: THREE.Group;
  starA: THREE.Mesh;
  starB: THREE.Mesh;
  halo: THREE.Mesh;
  haloOuter: THREE.Mesh;
  wings: THREE.Group;
  beam: THREE.Group;
} {
  const group = new THREE.Group();

  const tetGeo = new THREE.TetrahedronGeometry(1.18, 0);
  const starA = new THREE.Mesh(tetGeo, makeNeonMat(0xffffff, 2.2, 0.92));
  starA.add(makeEdges(tetGeo, COLORS.GOLD, 1.0));
  group.add(starA);

  const starB = new THREE.Mesh(tetGeo, makeNeonMat(COLORS.GOLD, 2.0, 0.82));
  starB.rotation.set(Math.PI, 0, Math.PI * 0.5);
  starB.add(makeEdges(tetGeo, COLORS.CYAN, 1.0));
  group.add(starB);

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), makeNeonMat(0xffffff, 3.0));
  group.add(core);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.68, 0.08, 10, 8).rotateX(Math.PI / 2),
    makeNeonMat(COLORS.GOLD, 2.4),
  );
  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(2.12, 0.045, 8, 16).rotateX(Math.PI / 3),
    makeNeonMat(COLORS.CYAN, 2.1),
  );
  group.add(halo, haloOuter);

  // Golden/prismatic energy wings unfolding outward
  const wings = new THREE.Group();
  const wingGeo = new THREE.ConeGeometry(0.38, 2.4, 3);
  wingGeo.rotateZ(Math.PI / 2);
  const wL = new THREE.Mesh(wingGeo, makeNeonMat(COLORS.GOLD, 2.1, 0.78));
  wL.position.set(-1.6, 0.12, 0.25);
  wL.rotation.y = 0.28;
  const wR = new THREE.Mesh(wingGeo, makeNeonMat(COLORS.GOLD, 2.1, 0.78));
  wR.position.set(1.6, 0.12, 0.25);
  wR.rotation.y = Math.PI - 0.28;
  wings.add(wL, wR);
  group.add(wings);

  // Multi-layered volumetric prismatic laser beam
  const beam = new THREE.Group();
  const beamLen = 46;
  const outerGeo = new THREE.CylinderGeometry(1.1, 1.32, beamLen, 16, 1, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, -beamLen * 0.5 - 0.8);
  beam.add(
    new THREE.Mesh(
      outerGeo,
      new THREE.MeshBasicMaterial({
        color: COLORS.CYAN,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  const midGeo = new THREE.CylinderGeometry(0.68, 0.8, beamLen, 12, 1, true);
  midGeo.rotateX(Math.PI / 2);
  midGeo.translate(0, 0, -beamLen * 0.5 - 0.8);
  beam.add(
    new THREE.Mesh(
      midGeo,
      new THREE.MeshBasicMaterial({
        color: COLORS.GOLD,
        transparent: true,
        opacity: 0.58,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ),
  );
  const innerGeo = new THREE.CylinderGeometry(0.32, 0.4, beamLen, 12);
  innerGeo.rotateX(Math.PI / 2);
  innerGeo.translate(0, 0, -beamLen * 0.5 - 0.8);
  beam.add(new THREE.Mesh(innerGeo, makeNeonMat(0xffffff, 3.0, 0.96)));
  beam.visible = false;
  group.add(beam);

  return { group, starA, starB, halo, haloOuter, wings, beam };
}

/**
 * AAA ENEMY 1: Dart Drone (Cyan) — Articulated razor-wing interceptor with folding wings
 */
export function buildDartDroneMesh(): {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x0c1c2c, COLORS.CYAN, 0.52);

  const fuselageGeo = new THREE.ConeGeometry(0.46, 1.85, 4);
  fuselageGeo.rotateX(-Math.PI / 2);
  fuselageGeo.scale(0.95, 0.42, 1.0);
  const body = new THREE.Mesh(fuselageGeo, hullMat);
  body.add(makeEdges(fuselageGeo, COLORS.CYAN, 1.0));
  group.add(body);

  // Articulated razor wings that fold back on dash
  const wGeo = new THREE.BoxGeometry(0.92, 0.08, 0.48);
  wGeo.translate(0.46, 0, 0);
  const wingR = new THREE.Mesh(wGeo, hullMat);
  wingR.position.set(0.18, 0, 0.35);
  wingR.add(makeEdges(wGeo, COLORS.CYAN, 0.95));
  const wingL = new THREE.Mesh(wGeo, hullMat);
  wingL.scale.x = -1;
  wingL.position.set(-0.18, 0, 0.35);
  wingL.add(makeEdges(wGeo, COLORS.CYAN, 0.95));
  group.add(wingL, wingR);

  // Glowing thruster vent
  const thr = new THREE.Mesh(
    new THREE.ConeGeometry(0.2, 0.58, 8).rotateX(Math.PI / 2),
    makeNeonMat(0x66ffff, 2.2, 0.85),
  );
  thr.position.set(0, 0, 1.05);
  group.add(thr);

  return { group, wingL, wingR };
}

/**
 * AAA ENEMY 2: Bulwark Block (Amber) — Heavy siege-cube with furnace slits & 4 recoiling turret barrels
 */
export function buildBulwarkMesh(): {
  group: THREE.Group;
  core: THREE.Mesh;
  turrets: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const armorMat = makeHullArmorMat(0x221b13, COLORS.AMBER, 0.25, true);

  const bodyGeo = new THREE.BoxGeometry(1.72, 1.38, 1.72);
  const body = new THREE.Mesh(bodyGeo, armorMat);
  body.add(makeEdges(bodyGeo, COLORS.AMBER, 0.95));
  group.add(body);

  // Glowing furnace slits
  const core = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.22, 1.86), makeNeonMat(COLORS.AMBER, 2.1));
  group.add(core);

  // Beveled corner armor plates
  const capGeo = new THREE.BoxGeometry(0.54, 0.36, 0.54);
  [
    [-0.64, 0.72, -0.64],
    [0.64, 0.72, -0.64],
    [-0.64, 0.72, 0.64],
    [0.64, 0.72, 0.64],
  ].forEach(([x, y, z]) => {
    const cap = new THREE.Mesh(capGeo, armorMat);
    cap.position.set(x, y, z);
    cap.add(makeEdges(capGeo, COLORS.GOLD, 0.8));
    group.add(cap);
  });

  // 4 recessed turret barrels (physically recoil when firing)
  const turrets: THREE.Mesh[] = [];
  const tGeo = new THREE.CylinderGeometry(0.12, 0.16, 0.62, 8);
  tGeo.rotateX(Math.PI / 2);
  [
    [0, 0.28, -0.98, 0],
    [0, 0.28, 0.98, Math.PI],
    [-0.98, 0.28, 0, Math.PI / 2],
    [0.98, 0.28, 0, -Math.PI / 2],
  ].forEach(([x, y, z, ry]) => {
    const t = new THREE.Mesh(tGeo, armorMat);
    t.position.set(x, y, z);
    t.rotation.y = ry;
    t.add(makeEdges(tGeo, COLORS.GOLD, 0.85));
    group.add(t);
    turrets.push(t);
  });

  return { group, core, turrets };
}

/**
 * AAA ENEMY 3: Pulse Orb (Magenta) — Intricate Dyson-sphere core with opening containment rings
 */
export function buildPulseOrbMesh(): {
  group: THREE.Group;
  gyroA: THREE.Mesh;
  gyroB: THREE.Mesh;
  shellHalves: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.68, 18, 14), makeNeonMat(COLORS.MAGENTA, 1.9));
  group.add(sphere);

  // Slotted Dyson containment hemispheres that open right before pulse release
  const shellMat = makeHullArmorMat(0x280c20, COLORS.MAGENTA, 0.6);
  const topGeo = new THREE.SphereGeometry(0.92, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
  const topCap = new THREE.Mesh(topGeo, shellMat);
  topCap.add(makeEdges(topGeo, COLORS.MAGENTA, 0.8));
  const botCap = new THREE.Mesh(topGeo, shellMat);
  botCap.rotation.x = Math.PI;
  botCap.add(makeEdges(topGeo, COLORS.MAGENTA, 0.8));
  group.add(topCap, botCap);

  const gyroGeo = new THREE.TorusGeometry(1.18, 0.068, 8, 28);
  const gyroA = new THREE.Mesh(gyroGeo, makeNeonMat(0xff66b8, 2.0));
  const gyroB = new THREE.Mesh(gyroGeo, makeNeonMat(COLORS.MAGENTA, 1.9));
  gyroB.rotation.x = Math.PI / 2;
  group.add(gyroA, gyroB);

  return { group, gyroA, gyroB, shellHalves: [topCap, botCap] };
}

/**
 * AAA ENEMY 4: Prism Splitter (Elite) — Translucent refractive crystal octahedron + 3 mechanical cores
 */
export function buildPrismSplitterMesh(): {
  group: THREE.Group;
  frame: THREE.LineSegments;
  orbiters: THREE.Group;
} {
  const group = new THREE.Group();
  const octGeo = new THREE.OctahedronGeometry(1.62, 0);
  const frame = makeEdges(octGeo, 0xffffff, 1.0);
  group.add(frame);

  // Translucent refractive crystal shell (software-GL safe fallback)
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8f6ff,
    metalness: 0.1,
    roughness: 0.08,
    transmission: softwareGlMode ? 0 : 0.78,
    ior: 1.65,
    thickness: 1.2,
    iridescence: 0.9,
    iridescenceIOR: 1.5,
    clearcoat: 1.0,
    transparent: true,
    opacity: softwareGlMode ? 0.32 : 0.95,
    depthWrite: false,
  });
  const crystal = new THREE.Mesh(octGeo, crystalMat);
  group.add(crystal);

  // Three floating miniature mechanical cores spinning in counter-orbits
  const orbiters = new THREE.Group();
  const tri = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.65, 3), makeNeonMat(COLORS.CYAN, 2.2));
  tri.position.set(0.75, 0, 0);
  const sq = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), makeNeonMat(COLORS.AMBER, 2.2));
  sq.position.set(-0.38, 0.16, 0.65);
  const ci = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), makeNeonMat(COLORS.MAGENTA, 2.2));
  ci.position.set(-0.38, -0.16, -0.65);
  orbiters.add(tri, sq, ci);
  group.add(orbiters);

  return { group, frame, orbiters };
}

/**
 * AAA BOSS — "THE ARCHITECT"
 * Colossal multi-tiered kinetic sculpture with brass/obsidian armor rings,
 * destructible turret nodes, glowing energy conduits, and a cracking star-core with light rays.
 */
export function buildArchitectBossMesh(): {
  group: THREE.Group;
  outerRing: THREE.Group;
  midRing: THREE.Group;
  innerRing: THREE.Group;
  core: THREE.Mesh;
  coreHalo: THREE.Mesh;
  coreRays: THREE.Group;
} {
  const group = new THREE.Group();
  const obsidianMat = makeHullArmorMat(0x16141e, COLORS.AMBER, 0.35, true);
  const brassMat = makeHullArmorMat(0x4a3818, COLORS.GOLD, 0.45, true);

  // Outer Ring — Amber Armor Blocks + Turret Nodes
  const outerRing = new THREE.Group();
  outerRing.add(
    new THREE.Mesh(new THREE.TorusGeometry(5.65, 0.24, 10, 48).rotateX(Math.PI / 2), brassMat),
    new THREE.Mesh(new THREE.TorusGeometry(5.32, 0.08, 6, 48).rotateX(Math.PI / 2), makeNeonMat(COLORS.AMBER, 1.8)),
  );
  const cubeGeo = new THREE.BoxGeometry(1.05, 0.92, 1.05);
  const turretGeo = new THREE.CylinderGeometry(0.18, 0.26, 0.72, 6).rotateX(Math.PI / 2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const node = new THREE.Group();
    node.position.set(Math.cos(a) * 5.65, 0, Math.sin(a) * 5.65);
    node.rotation.y = -a;
    const cube = new THREE.Mesh(cubeGeo, obsidianMat);
    cube.add(makeEdges(cubeGeo, COLORS.GOLD, 1.0));
    const barrel = new THREE.Mesh(turretGeo, brassMat);
    barrel.position.set(0.6, 0, 0);
    barrel.rotation.y = Math.PI / 2;
    node.add(cube, barrel);
    outerRing.add(node);
  }
  group.add(outerRing);

  // Middle Ring — Magenta Orbital Conduits
  const midRing = new THREE.Group();
  midRing.add(
    new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.18, 8, 40).rotateX(Math.PI / 2), obsidianMat),
    new THREE.Mesh(new THREE.TorusGeometry(3.85, 0.09, 6, 40).rotateX(Math.PI / 2), makeNeonMat(COLORS.MAGENTA, 1.85)),
  );
  const nodeGeo = new THREE.TorusGeometry(0.5, 0.14, 8, 18);
  const orbGeo = new THREE.SphereGeometry(0.32, 12, 12);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const node = new THREE.Group();
    node.position.set(Math.cos(a) * 3.85, 0, Math.sin(a) * 3.85);
    const t = new THREE.Mesh(nodeGeo, makeNeonMat(COLORS.MAGENTA, 2.0));
    t.rotation.y = -a;
    const s = new THREE.Mesh(orbGeo, makeNeonMat(0xff99d6, 2.4));
    node.add(t, s);
    midRing.add(node);
  }
  group.add(midRing);

  // Inner Ring — Cyan Pyramid Blade Ring
  const innerRing = new THREE.Group();
  innerRing.add(
    new THREE.Mesh(new THREE.TorusGeometry(2.38, 0.14, 8, 32).rotateX(Math.PI / 2), makeNeonMat(COLORS.CYAN, 1.9)),
  );
  const pyrGeo = new THREE.ConeGeometry(0.46, 1.05, 4);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const pyr = new THREE.Mesh(pyrGeo, makeHullArmorMat(0x0c212e, COLORS.CYAN, 0.72));
    pyr.position.set(Math.cos(a) * 2.38, 0, Math.sin(a) * 2.38);
    pyr.rotation.z = Math.PI / 2;
    pyr.rotation.y = -a;
    pyr.add(makeEdges(pyrGeo, COLORS.CYAN, 1.0));
    innerRing.add(pyr);
  }
  group.add(innerRing);

  // Spinning star-core + volumetric crack light rays
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.22, 0), makeNeonMat(0xffffff, 2.6));
  core.add(makeEdges(new THREE.IcosahedronGeometry(1.3, 0), COLORS.GOLD, 1.0));
  group.add(core);

  const coreHalo = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.09, 8, 32), makeNeonMat(COLORS.GOLD, 2.2));
  group.add(coreHalo);

  const coreRays = new THREE.Group();
  const rayGeo = new THREE.ConeGeometry(0.45, 7.5, 6, 1, true);
  rayGeo.translate(0, 3.75, 0);
  const rayMat = new THREE.MeshBasicMaterial({
    color: COLORS.GOLD,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 8; i++) {
    const ray = new THREE.Mesh(rayGeo, rayMat);
    ray.rotation.z = (i / 8) * Math.PI * 2;
    ray.rotation.x = i % 2 === 0 ? 0.3 : -0.3;
    coreRays.add(ray);
  }
  coreRays.visible = false;
  group.add(coreRays);

  return { group, outerRing, midRing, innerRing, core, coreHalo, coreRays };
}

/**
 * Diegetic 3D floor ring indicator beneath the player ship + aim reticle
 */
export function buildPlayerDiegeticRing(): {
  group: THREE.Group;
  track: THREE.Mesh;
  fillMesh: THREE.Mesh;
  reticle: THREE.Group;
  setProgress: (ratio: number, colorHex: number) => void;
} {
  const group = new THREE.Group();

  const trackGeo = new THREE.RingGeometry(1.58, 1.72, 48).rotateX(-Math.PI / 2);
  const track = new THREE.Mesh(
    trackGeo,
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }),
  );
  track.position.y = 0.05;
  group.add(track);

  const fillGeo = new THREE.RingGeometry(1.56, 1.74, 48, 1, 0, Math.PI * 2).rotateX(-Math.PI / 2);
  const fillMat = new THREE.MeshBasicMaterial({
    color: COLORS.CYAN,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const fillMesh = new THREE.Mesh(fillGeo, fillMat);
  fillMesh.position.y = 0.06;
  group.add(fillMesh);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.2, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  shadow.position.y = 0.02;
  group.add(shadow);

  const reticle = new THREE.Group();
  const rRingMat = new THREE.MeshBasicMaterial({
    color: COLORS.CYAN,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const rRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24).rotateX(-Math.PI / 2), rRingMat);
  rRing.position.y = 0.08;
  const rDot = new THREE.Mesh(new THREE.CircleGeometry(0.11, 12).rotateX(-Math.PI / 2), rRingMat);
  rDot.position.y = 0.09;
  reticle.add(rRing, rDot);

  let lastRatio = -1;
  const setProgress = (ratio: number, colorHex: number) => {
    const clamped = Math.max(0.001, Math.min(1, ratio));
    fillMat.color.setHex(colorHex);
    rRingMat.color.setHex(colorHex);
    if (Math.abs(clamped - lastRatio) > 0.015) {
      lastRatio = clamped;
      fillMesh.geometry.dispose();
      fillMesh.geometry = new THREE.RingGeometry(1.56, 1.74, 48, 1, Math.PI / 2, Math.PI * 2 * clamped).rotateX(-Math.PI / 2);
    }
    fillMesh.visible = ratio > 0.01;
  };

  return { group, track, fillMesh, reticle, setProgress };
}

/**
 * Procedural CanvasTexture floating label sprite ("P1" / "P2") for Co-Op ships
 */
export function createFloatingLabelSprite(label: string, accentCss = '#E2F8FF'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(6, 8, 18, 0.78)';
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(22, 10, 116, 40, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = '700 28px "Oxanium", "Chakra Petch", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accentCss;
    ctx.fillText(label, 80, 31);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.3, 0.92, 1);
  sprite.position.set(0, 2.25, 0);
  sprite.renderOrder = 10;
  return sprite;
}

export function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments || child instanceof THREE.Points) {
      child.geometry?.dispose();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        child.material?.dispose();
      }
    }
  });
}
