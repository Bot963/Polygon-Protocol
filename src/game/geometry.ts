import * as THREE from 'three';
import { ARENA_HALF_H, ARENA_HALF_W, COLORS } from './types';
import { ProceduralTexturePack } from './textures';
import { createHoloShieldMaterial, createPhaseAuraMaterial, createPrismaticBeamMaterial } from './shaders';

// Active procedural texture pack injected at Game boot so builders stay crisp & ergonomic
let activeTex: ProceduralTexturePack | null = null;
let softwareGlMode = false;

export function setGeometryContext(tex: ProceduralTexturePack, isSoftwareGl: boolean): void {
  activeTex = tex;
  softwareGlMode = isSoftwareGl;
}

// Singleton shared GPU asset caches so repeated multi-part ships/enemies reuse identical buffers & shaders
const sharedEdgeGeoCache = new Map<string, THREE.EdgesGeometry>();
const sharedLineMatCache = new Map<string, THREE.LineBasicMaterial>();
const sharedHullMatCache = new Map<string, THREE.MeshStandardMaterial>();
const sharedNeonMatCache = new Map<string, THREE.MeshStandardMaterial>();
const sharedBasicGeoCache = new Map<string, THREE.BufferGeometry>();

export function getCachedGeo<T extends THREE.BufferGeometry>(key: string, factory: () => T): T {
  let g = sharedBasicGeoCache.get(key) as T | undefined;
  if (!g) {
    g = factory();
    sharedBasicGeoCache.set(key, g);
  }
  return g;
}

export function disposeSharedGeometryAssets(): void {
  sharedEdgeGeoCache.forEach((g) => g.dispose());
  sharedEdgeGeoCache.clear();
  sharedLineMatCache.forEach((m) => m.dispose());
  sharedLineMatCache.clear();
  sharedHullMatCache.forEach((m) => m.dispose());
  sharedHullMatCache.clear();
  sharedNeonMatCache.forEach((m) => m.dispose());
  sharedNeonMatCache.clear();
  sharedBasicGeoCache.forEach((g) => g.dispose());
  sharedBasicGeoCache.clear();
}

function makeEdges(geo: THREE.BufferGeometry, color: number, opacity = 0.58, threshold = 32): THREE.LineSegments {
  const eKey = `${geo.uuid}_${threshold}`;
  let edges = sharedEdgeGeoCache.get(eKey);
  if (!edges) {
    edges = new THREE.EdgesGeometry(geo, threshold);
    sharedEdgeGeoCache.set(eKey, edges);
  }
  const safeOpacity = Math.min(opacity, 0.72);
  const mKey = `${color}_${safeOpacity.toFixed(2)}`;
  let mat = sharedLineMatCache.get(mKey);
  if (!mat) {
    mat = new THREE.LineBasicMaterial({
      color,
      transparent: safeOpacity < 1,
      opacity: safeOpacity,
      depthWrite: false,
    });
    sharedLineMatCache.set(mKey, mat);
  }
  return new THREE.LineSegments(edges, mat);
}

function makeHullArmorMat(
  color = 0x1e607a,
  emissiveColor = 0x00f0ff,
  emissiveIntensity = 0.38,
  useIndustrial = false,
): THREE.MeshStandardMaterial {
  const key = `${color}_${emissiveColor}_${emissiveIntensity.toFixed(2)}_${useIndustrial ? 1 : 0}`;
  let mat = sharedHullMatCache.get(key);
  if (!mat) {
    const map = useIndustrial ? activeTex?.armorMap : activeTex?.hullMap;
    const bumpMap = useIndustrial ? activeTex?.armorBumpMap : activeTex?.hullBumpMap;
    const emissiveMap = activeTex?.circuitEmissiveMap;
    mat = new THREE.MeshStandardMaterial({
      color,
      map: map ?? undefined,
      bumpMap: bumpMap ?? undefined,
      bumpScale: useIndustrial ? 0.08 : 0.06,
      metalness: 0.35,
      roughness: 0.32,
      emissive: emissiveColor,
      emissiveMap: emissiveMap ?? undefined,
      emissiveIntensity,
    });
    sharedHullMatCache.set(key, mat);
  }
  return mat;
}

function makeNeonMat(color: number, intensity = 1.8, opacity = 1): THREE.MeshStandardMaterial {
  const key = `${color}_${intensity.toFixed(2)}_${opacity.toFixed(2)}`;
  let mat = sharedNeonMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: intensity,
      roughness: 0.16,
      metalness: 0.2,
      transparent: opacity < 1,
      opacity,
      side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
    });
    sharedNeonMatCache.set(key, mat);
  }
  return mat;
}


/**
 * Generates a jagged, cratered 3D rock polyhedron for drifting Meteor/Asteroid hazards.
 */
export function createAsteroidGeometry(seed: number): THREE.BufferGeometry {
  return getCachedGeo(`asteroid_${seed % 4}`, () => {
    const geo = new THREE.IcosahedronGeometry(1, 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const s = (seed % 4) * 13.7 + 1.3;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const nx = v.x;
      const ny = v.y;
      const nz = v.z;
      const n1 = Math.sin(nx * 3.1 + s) * Math.cos(ny * 2.7 - s * 0.5) * Math.sin(nz * 3.3 + s * 0.8);
      const n2 = Math.cos(nx * 5.8 - nz * 4.9 + s) * Math.sin(ny * 6.2 + s * 1.4);
      // Crater dimple modulation
      const crater = Math.max(0, Math.sin(nx * 4.2 + ny * 3.6 + s) - 0.65) * 0.55;
      const scale = 0.88 + n1 * 0.18 + n2 * 0.075 - crater;
      // Slightly flattened tumble ratio
      pos.setXYZ(i, nx * scale * 1.08, ny * scale * 0.82, nz * scale * 1.02);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  });
}

let sharedHaloTexture: THREE.CanvasTexture | null = null;
function getRadialHaloTexture(): THREE.CanvasTexture {
  if (!sharedHaloTexture) {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
      grad.addColorStop(0.0, 'rgba(255,255,255,0.92)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.42)');
      grad.addColorStop(0.7, 'rgba(255,255,255,0.1)');
      grad.addColorStop(1.0, 'rgba(255,255,255,0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    sharedHaloTexture = new THREE.CanvasTexture(canvas);
    sharedHaloTexture.colorSpace = THREE.SRGBColorSpace;
  }
  return sharedHaloTexture;
}

/**
 * Zero-cost soft radial additive under-glow halo disc beneath ships so metallic
 * hulls stand out with razor-sharp silhouette clarity against deep space void.
 */
export function createRadialHaloMesh(colorHex: number, radius: number, opacity = 0.42): THREE.Mesh {
  const geo = getCachedGeo('ship_radial_halo', () => {
    const g = new THREE.PlaneGeometry(2, 2);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const mat = new THREE.MeshBasicMaterial({
    map: getRadialHaloTexture(),
    color: colorHex,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.scale.set(radius, 1, radius);
  mesh.renderOrder = -2;
  return mesh;
}

function createNebulaCloudTexture(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  seed: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const data = img.data;
    const hash = (ix: number, iy: number) => {
      const n = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    };
    const noise = (x: number, y: number) => {
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const fx = x - ix;
      const fy = y - iy;
      const ux = fx * fx * (3 - 2 * fx);
      const uy = fy * fy * (3 - 2 * fy);
      const a = hash(ix, iy);
      const b = hash(ix + 1, iy);
      const c = hash(ix, iy + 1);
      const d = hash(ix + 1, iy + 1);
      return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
    };
    const fbm = (x: number, y: number) => {
      let val = 0;
      let amp = 0.52;
      let freq = 1;
      for (let o = 0; o < 4; o++) {
        val += amp * noise(x * freq, y * freq);
        freq *= 2.04;
        amp *= 0.5;
      }
      return val;
    };

    for (let y = 0; y < size; y++) {
      const ny = (y / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const nx = (x / size) * 2 - 1;
        const dist = Math.hypot(nx, ny);
        const radial = Math.max(0, 1 - dist * 1.04);
        const falloff = radial * radial * (3 - 2 * radial);
        if (falloff <= 0.001) continue;

        const w1 = fbm(nx * 2.1 + 3.2, ny * 2.1 + 1.7);
        const w2 = fbm(nx * 3.4 - w1 * 1.3 + seed, ny * 3.4 + w1 * 1.1);
        const cloud = Math.max(0, Math.min(1, (w2 - 0.16) * 1.45));
        const alpha = falloff * cloud;
        const mixT = Math.max(0, Math.min(1, w1));
        const idx = (y * size + x) * 4;
        data[idx] = Math.round(r1 + (r2 - r1) * mixT);
        data[idx + 1] = Math.round(g1 + (g2 - g1) * mixT);
        data[idx + 2] = Math.round(b1 + (b2 - b1) * mixT);
        data[idx + 3] = Math.round(Math.min(255, alpha * 235));
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface ArenaFloorRig {
  group: THREE.Group;
  material: THREE.ShaderMaterial;
  borderMat: THREE.MeshStandardMaterial;
  ripples: THREE.Vector4[];
  rippleTimes: number[];
  pushRipple: (x: number, z: number, strength?: number, colorHex?: number) => void;
  update: (time: number, accentHex: number, focusX?: number, focusZ?: number) => void;
}

/**
 * Boundless Endless Deep Outer-Space Backdrop:
 * - Zero arena walls, fences, rails, beacons, or floor grid box.
 * - Floating localized shockwave ripple plane centered seamlessly on the camera.
 * - Infinite vertex-wrapped multi-layer 2,100-star twinkling parallax starfield.
 * - Large, soft, additive-blended drifting procedural FBM cosmic nebula clouds
 *   positioned far below the gameplay plane (Y = -18 to -45), 100% cosmetic.
 */
export function createArenaFloor(): ArenaFloorRig {
  const group = new THREE.Group();

  // Layer 1: Invisible ripple-only wave plane tracking the player camera in endless space
  const ripples = Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0));
  const rippleColors = Array.from({ length: 6 }, () => new THREE.Vector3(0, 0.94, 1.0));
  const rippleTimes = new Array<number>(6).fill(-99);
  let nextIdx = 0;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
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
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec4 uRipples[6];
      uniform vec3 uRippleColors[6];
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vWorldPos.xz;
        vec3 col = vec3(0.0);
        float rippleAlpha = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 r = uRipples[i];
          if (r.w > 0.001) {
            float age = uTime - r.z;
            if (age >= 0.0 && age < 1.8) {
              float d = distance(p, r.xy);
              float ringPos = age * 20.0;
              float band = exp(-pow((d - ringPos) * 0.68, 2.0));
              float fade = (1.0 - age / 1.8) * r.w;
              col += uRippleColors[i] * band * fade * 0.42;
              rippleAlpha += band * fade * 0.36;
            }
          }
        }
        float alpha = clamp(rippleAlpha, 0.0, 0.72);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const floorGeo = new THREE.PlaneGeometry(140, 140, 1, 1);
  floorGeo.rotateX(-Math.PI / 2);
  const floorMesh = new THREE.Mesh(floorGeo, material);
  floorMesh.position.y = -0.05;
  group.add(floorMesh);

  // Layer 2: Infinite Vertex-Wrapped 2,100-Star Multi-Layer Parallax Starfield
  const starCount = 2100;
  const starPos = new Float32Array(starCount * 3);
  const starColor = new Float32Array(starCount * 3);
  const starSize = new Float32Array(starCount);
  const starPhase = new Float32Array(starCount);
  const starParallax = new Float32Array(starCount);
  const palette = [
    new THREE.Color(0xf4f8ff), // cool white
    new THREE.Color(0xe2eeff), // crisp white
    new THREE.Color(0x93c5fd), // pale blue
    new THREE.Color(0x67e8f9), // faint cyan
    new THREE.Color(0xfde68a), // warm gold
    new THREE.Color(0xd8b4fe), // faint violet star
  ];
  const starSpanX = 180;
  const starSpanZ = 140;
  for (let i = 0; i < starCount; i++) {
    const layer = i % 3;
    starPos[i * 3] = (Math.random() - 0.5) * starSpanX;
    starPos[i * 3 + 1] = -6.0 - layer * 13.5 - Math.random() * 10.5;
    starPos[i * 3 + 2] = (Math.random() - 0.5) * starSpanZ;

    const c =
      Math.random() < 0.13
        ? palette[4]
        : Math.random() < 0.12
          ? palette[5]
          : palette[Math.floor(Math.random() * 4)];
    const brightness = 0.62 + Math.random() * 0.48;
    starColor[i * 3] = c.r * brightness;
    starColor[i * 3 + 1] = c.g * brightness;
    starColor[i * 3 + 2] = c.b * brightness;

    starSize[i] = 1.6 + Math.pow(Math.random(), 2.5) * 4.5;
    starPhase[i] = Math.random() * Math.PI * 2;
    starParallax[i] = layer === 0 ? 0.85 : layer === 1 ? 0.55 : 0.3;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setAttribute('aParallax', new THREE.BufferAttribute(starParallax, 1));

  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uFocus: { value: new THREE.Vector2(0, 0) },
      uSpan: { value: new THREE.Vector2(starSpanX, starSpanZ) },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      attribute float aParallax;
      uniform float uTime;
      uniform vec2 uFocus;
      uniform vec2 uSpan;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 halfSpan = uSpan * 0.5;
        vec2 wrapped = mod(position.xz - uFocus * aParallax + halfSpan, uSpan) - halfSpan + uFocus;
        vec3 wp = vec3(wrapped.x, position.y, wrapped.y);
        vec4 mvPos = modelViewMatrix * vec4(wp, 1.0);
        float twinkle = 0.62 + 0.38 * sin(uTime * (1.1 + fract(aPhase) * 2.3) + aPhase);
        vColor = aColor;
        vAlpha = twinkle;
        gl_PointSize = aSize * (95.0 / max(12.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float glow = smoothstep(0.5, 0.04, d);
        gl_FragColor = vec4(vColor * (0.9 + glow * 0.6), glow * vAlpha);
      }
    `,
  });
  const starField = new THREE.Points(starGeo, starMat);
  starField.frustumCulled = false;
  group.add(starField);

  // Layer 3: Large Soft Drifting Procedural FBM Cosmic Nebula Clouds (Y = -18 to -45, 100% cosmetic)
  const nebulaTexViolet = createNebulaCloudTexture(98, 38, 178, 198, 42, 168, 1.3);
  const nebulaTexTeal = createNebulaCloudTexture(16, 118, 168, 42, 72, 196, 4.7);
  const nebulaTexMagenta = createNebulaCloudTexture(168, 28, 128, 68, 34, 152, 9.2);
  const nebulaTexMidnight = createNebulaCloudTexture(24, 52, 138, 14, 136, 168, 13.8);

  const nebGeo = new THREE.PlaneGeometry(1, 1);
  nebGeo.rotateX(-Math.PI / 2);

  interface NebulaCloud {
    mesh: THREE.Mesh;
    baseX: number;
    baseZ: number;
    y: number;
    driftX: number;
    driftZ: number;
    rotSpeed: number;
    parallax: number;
  }

  const nebWrapX = 220;
  const nebWrapZ = 180;
  const nebConfigs = [
    { tex: nebulaTexViolet, x: -45, y: -22, z: -28, sx: 118, sz: 96, op: 0.24, p: 0.28, dx: 0.5, dz: 0.2, rs: 0.008 },
    { tex: nebulaTexTeal, x: 52, y: -26, z: 24, sx: 124, sz: 102, op: 0.22, p: 0.24, dx: -0.45, dz: 0.15, rs: -0.006 },
    { tex: nebulaTexMagenta, x: -18, y: -32, z: 48, sx: 132, sz: 108, op: 0.20, p: 0.20, dx: 0.35, dz: -0.25, rs: 0.005 },
    { tex: nebulaTexMidnight, x: 28, y: -19, z: -52, sx: 110, sz: 94, op: 0.26, p: 0.32, dx: -0.3, dz: 0.28, rs: -0.007 },
    { tex: nebulaTexViolet, x: -82, y: -38, z: 12, sx: 148, sz: 118, op: 0.22, p: 0.16, dx: 0.28, dz: 0.12, rs: 0.004 },
    { tex: nebulaTexTeal, x: 8, y: -44, z: -8, sx: 164, sz: 136, op: 0.24, p: 0.12, dx: -0.2, dz: -0.18, rs: -0.003 },
    { tex: nebulaTexMagenta, x: 74, y: -29, z: -36, sx: 104, sz: 88, op: 0.19, p: 0.22, dx: -0.4, dz: 0.22, rs: 0.009 },
    { tex: nebulaTexMidnight, x: -64, y: -24, z: 62, sx: 114, sz: 92, op: 0.22, p: 0.26, dx: 0.38, dz: -0.16, rs: -0.005 },
  ];

  const nebulaClouds: NebulaCloud[] = nebConfigs.map((cfg) => {
    const mat = new THREE.MeshBasicMaterial({
      map: cfg.tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: cfg.op,
    });
    const mesh = new THREE.Mesh(nebGeo, mat);
    mesh.position.set(cfg.x, cfg.y, cfg.z);
    mesh.scale.set(cfg.sx, 1, cfg.sz);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    mesh.frustumCulled = false;
    group.add(mesh);
    return {
      mesh,
      baseX: cfg.x,
      baseZ: cfg.z,
      y: cfg.y,
      driftX: cfg.dx,
      driftZ: cfg.dz,
      rotSpeed: cfg.rs,
      parallax: cfg.p,
    };
  });

  // Retained compatibility material reference (not rendered in endless space)
  const borderMat = makeNeonMat(COLORS.CYAN, 2.0);
  const tmpColor = new THREE.Color();
  const wrapCoord = (val: number, span: number) => {
    const h = span * 0.5;
    return ((((val + h) % span) + span) % span) - h;
  };

  const pushRipple = (x: number, z: number, strength = 1.0, colorHex: number = COLORS.CYAN) => {
    const idx = nextIdx;
    nextIdx = (nextIdx + 1) % 6;
    ripples[idx].set(x, z, material.uniforms.uTime.value, strength);
    tmpColor.setHex(colorHex);
    rippleColors[idx].set(tmpColor.r, tmpColor.g, tmpColor.b);
    rippleTimes[idx] = material.uniforms.uTime.value;
  };

  const update = (time: number, accentHex: number, focusX = 0, focusZ = 0) => {
    material.uniforms.uTime.value = time;
    material.uniforms.uAccent.value.setHex(accentHex);
    floorMesh.position.x = focusX;
    floorMesh.position.z = focusZ;

    starMat.uniforms.uTime.value = time;
    starMat.uniforms.uFocus.value.set(focusX, focusZ);

    borderMat.color.setHex(accentHex);
    borderMat.emissive.setHex(accentHex);

    for (let i = 0; i < nebulaClouds.length; i++) {
      const c = nebulaClouds[i];
      const wx = wrapCoord(c.baseX + time * c.driftX - focusX * c.parallax, nebWrapX) + focusX;
      const wz = wrapCoord(c.baseZ + time * c.driftZ - focusZ * c.parallax, nebWrapZ) + focusZ;
      c.mesh.position.set(wx, c.y, wz);
      c.mesh.rotation.y += c.rotSpeed * 0.016;
    }
  };

  return { group, material, borderMat, ripples, rippleTimes, pushRipple, update };
}

/**
 * STRIKER — Solid Faceted Cyan Delta Interceptor (#1e607a metallic slate-cyan armor)
 * - Sculpted faceted pyramid/delta fuselage with thick extruded beveled side wing pods
 * - Glowing cyan canopy glass & recessed cyan energy trims
 * - 3 bright cyan thruster nozzles with glowing additive exhaust plumes
 */
export function buildTriangleShip(): {
  group: THREE.Group;
  thrusters: THREE.Mesh[];
  barrels: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x1e607a, COLORS.CYAN, 0.36);
  const trimArmorMat = makeHullArmorMat(0x2d87a8, COLORS.CYAN, 0.48, true);
  const cyanNeon = makeNeonMat(COLORS.CYAN, 2.35);

  // Solid faceted cyan-blue pyramid/delta fuselage core
  const pyramidGeo = new THREE.ConeGeometry(0.95, 2.85, 4);
  pyramidGeo.rotateX(-Math.PI / 2);
  pyramidGeo.rotateZ(Math.PI / 4);
  pyramidGeo.scale(1.18, 0.56, 1.0);
  const fuselage = new THREE.Mesh(pyramidGeo, hullMat);
  fuselage.position.set(0, 0.08, -0.15);
  fuselage.add(makeEdges(pyramidGeo, COLORS.CYAN, 0.42, 30));
  group.add(fuselage);

  // Lower solid delta armored keel plate
  const keelShape = new THREE.Shape();
  keelShape.moveTo(0, 1.48);
  keelShape.lineTo(1.28, -0.78);
  keelShape.lineTo(0.68, -1.04);
  keelShape.lineTo(0, -0.82);
  keelShape.lineTo(-0.68, -1.04);
  keelShape.lineTo(-1.28, -0.78);
  keelShape.closePath();
  const keelGeo = new THREE.ExtrudeGeometry(keelShape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.06,
    bevelSegments: 2,
  });
  keelGeo.rotateX(-Math.PI / 2);
  keelGeo.translate(0, -0.2, 0);
  const keel = new THREE.Mesh(keelGeo, trimArmorMat);
  keel.add(makeEdges(keelGeo, 0x88f8ff, 0.36, 32));
  group.add(keel);

  // Raised beveled dorsal ridge + glowing cyan canopy glass
  const canopyGeo = new THREE.OctahedronGeometry(0.32, 1);
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x70f8ff,
    emissive: COLORS.CYAN,
    emissiveIntensity: 1.45,
    metalness: 0.25,
    roughness: 0.1,
  });
  const canopy = new THREE.Mesh(canopyGeo, canopyMat);
  canopy.scale.set(0.9, 0.62, 2.05);
  canopy.position.set(0, 0.34, -0.18);
  group.add(canopy);

  // Beveled wing energy seam strips
  const seamGeo = new THREE.BoxGeometry(0.08, 0.08, 1.35);
  [-0.58, 0.58].forEach((ox) => {
    const seam = new THREE.Mesh(seamGeo, cyanNeon);
    seam.position.set(ox, 0.22, 0.26);
    seam.rotation.y = ox > 0 ? -0.45 : 0.45;
    group.add(seam);
  });

  // Thick solid beveled side wing pods + twin railgun barrels
  const podShape = new THREE.Shape();
  podShape.moveTo(0, 0.58);
  podShape.lineTo(0.46, 0.12);
  podShape.lineTo(0.68, -0.62);
  podShape.lineTo(0.28, -0.92);
  podShape.lineTo(-0.08, -0.62);
  podShape.lineTo(-0.08, 0.42);
  podShape.closePath();
  const podGeo = new THREE.ExtrudeGeometry(podShape, {
    depth: 0.26,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  podGeo.rotateX(-Math.PI / 2);
  podGeo.translate(0, -0.13, 0);

  const barrelGeo = new THREE.CylinderGeometry(0.065, 0.085, 1.15, 8).rotateX(Math.PI / 2);
  const barrelMat = makeHullArmorMat(0x45a4c7, COLORS.CYAN, 0.65);
  const barrels: THREE.Mesh[] = [];
  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(podGeo, hullMat);
    pod.position.set(side * 0.84, 0.04, 0.18);
    pod.scale.x = side;
    pod.add(makeEdges(podGeo, 0x77f6ff, 0.38, 32));
    group.add(pod);

    const brl = new THREE.Mesh(barrelGeo, barrelMat);
    brl.position.set(side * 1.02, 0.06, -0.35);
    group.add(brl);
    barrels.push(brl);
  });

  // 3 bright cyan thruster nozzles with glowing exhaust plumes
  const nozzleGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.34, 10).rotateX(Math.PI / 2);
  const thrGeo = new THREE.ConeGeometry(0.18, 1.05, 10, 1, true);
  thrGeo.rotateX(Math.PI / 2);
  thrGeo.translate(0, 0, 0.52);
  const thrMat = new THREE.MeshBasicMaterial({
    color: 0x00f6ff,
    transparent: true,
    opacity: 0.84,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const thrusterOffsets: Array<[number, number, number]> = [
    [-0.58, 0.02, 0.96],
    [0.0, 0.08, 1.05],
    [0.58, 0.02, 0.96],
  ];
  const thrusters: THREE.Mesh[] = [];
  thrusterOffsets.forEach(([tx, ty, tz]) => {
    const noz = new THREE.Mesh(nozzleGeo, trimArmorMat);
    noz.position.set(tx, ty, tz - 0.1);
    group.add(noz);

    const plume = new THREE.Mesh(thrGeo, thrMat);
    plume.position.set(tx, ty, tz);
    group.add(plume);
    thrusters.push(plume);
  });

  // Bright nose tip emitter
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.42, 4).rotateX(-Math.PI / 2), makeNeonMat(0xffffff, 2.7));
  tip.position.set(0, 0.06, -1.58);
  group.add(tip);

  return { group, thrusters, barrels };
}

/**
 * BASTION — Thick Solid 3D Golden-Amber Armored Cube (#8a5a10 bronze-gold armor)
 * - Interlocking raised bevel-plates on all 6 faces
 * - Glowing molten-gold inner core seams
 * - Quad heavy flak cannons & curved translucent hexagonal front energy shield
 */
export function buildSquareShip(): {
  group: THREE.Group;
  shield: THREE.Group;
  shieldMat: THREE.ShaderMaterial;
  gyros: THREE.Mesh[];
  barrels: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const goldArmorMat = makeHullArmorMat(0x8a5a10, COLORS.AMBER, 0.34, true);
  const brightGoldMat = makeHullArmorMat(0xc48b22, COLORS.GOLD, 0.42, true);
  const moltenCoreMat = makeNeonMat(0xffd04a, 2.45);

  // Inner glowing molten-gold reactor cube visible through the armor plate seams
  const coreCube = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.18, 1.42), moltenCoreMat);
  group.add(coreCube);

  // Solid primary bronze-gold armor hull chassis
  const hullGeo = new THREE.BoxGeometry(1.56, 1.06, 1.56);
  const hull = new THREE.Mesh(hullGeo, goldArmorMat);
  hull.add(makeEdges(hullGeo, COLORS.GOLD, 0.45, 32));
  group.add(hull);

  // Interlocking raised beveled armor plates on ALL 6 faces
  const plateGeoX = new THREE.BoxGeometry(0.24, 0.72, 0.72);
  const plateGeoY = new THREE.BoxGeometry(0.76, 0.24, 0.76);
  const plateGeoZ = new THREE.BoxGeometry(0.76, 0.72, 0.24);
  const gyros: THREE.Mesh[] = [];

  // Top & bottom interlocking plates
  [0.6, -0.6].forEach((py) => {
    const p = new THREE.Mesh(plateGeoY, brightGoldMat);
    p.position.set(0, py, 0);
    p.add(makeEdges(plateGeoY, 0xffe680, 0.4, 32));
    group.add(p);
    gyros.push(p);
  });

  // Left & right interlocking flank bevel-plates
  [-0.84, 0.84].forEach((px) => {
    const p = new THREE.Mesh(plateGeoX, brightGoldMat);
    p.position.set(px, 0, 0);
    p.add(makeEdges(plateGeoX, 0xffe680, 0.4, 32));
    group.add(p);
    // Glowing recessed seam strips
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 1.28), moltenCoreMat);
    seam.position.set(px * 0.96, 0.34, 0);
    group.add(seam);
  });

  // Front & rear interlocking face plates
  [-0.84, 0.84].forEach((pz) => {
    const p = new THREE.Mesh(plateGeoZ, brightGoldMat);
    p.position.set(0, 0, pz);
    p.add(makeEdges(plateGeoZ, 0xffe680, 0.4, 32));
    group.add(p);
  });

  // 8 thick beveled corner bumper blocks locking the cube silhouette
  const cornerGeo = new THREE.BoxGeometry(0.46, 0.42, 0.46);
  for (const cx of [-0.68, 0.68]) {
    for (const cy of [-0.42, 0.42]) {
      for (const cz of [-0.68, 0.68]) {
        const c = new THREE.Mesh(cornerGeo, goldArmorMat);
        c.position.set(cx, cy, cz);
        group.add(c);
      }
    }
  }

  // Quad heavy recoiling flak cannons (z = -0.96 matches Player.ts recoil)
  const barrelGeo = new THREE.BoxGeometry(0.22, 0.2, 0.68);
  const barrelOffsets = [-0.96, -0.44, 0.44, 0.96];
  const barrels: THREE.Mesh[] = [];
  barrelOffsets.forEach((ox) => {
    const b = new THREE.Mesh(barrelGeo, brightGoldMat);
    b.position.set(ox, 0.08, -0.96);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.1), moltenCoreMat);
    muzzle.position.set(0, 0, -0.36);
    b.add(muzzle);
    group.add(b);
    barrels.push(b);
  });

  // Rear twin heavy amber thruster glow blocks
  const thrGeo = new THREE.BoxGeometry(0.36, 0.28, 0.34);
  [-0.48, 0.48].forEach((tx) => {
    const t = new THREE.Mesh(thrGeo, makeNeonMat(COLORS.AMBER, 2.3, 0.92));
    t.position.set(tx, 0.0, 1.05);
    group.add(t);
  });

  // Curved translucent hexagonal front energy shield
  const shield = new THREE.Group();
  const shieldMat = createHoloShieldMaterial(COLORS.AMBER);
  const arcGeo = new THREE.CylinderGeometry(2.22, 2.22, 1.24, 36, 8, true, Math.PI - 1.04, 2.08);
  const arcMesh = new THREE.Mesh(arcGeo, shieldMat);
  arcMesh.position.y = 0.1;
  shield.add(arcMesh);

  const rimGeo = new THREE.TorusGeometry(2.22, 0.055, 8, 36, 2.08);
  rimGeo.rotateX(Math.PI / 2);
  rimGeo.rotateY(Math.PI / 2 - 1.04);
  const rimTop = new THREE.Mesh(rimGeo, makeNeonMat(COLORS.GOLD, 2.25));
  rimTop.position.y = 0.72;
  const rimBot = rimTop.clone();
  rimBot.position.y = -0.52;
  shield.add(rimTop, rimBot);
  group.add(shield);

  return { group, shield, shieldMat, gyros, barrels };
}

/**
 * FLUX — Solid Glossy Magenta Gyro-Sphere (#6b184c deep metallic magenta-violet)
 * - Solid glossy magenta-violet sphere core
 * - Thick solid 3D metallic-magenta TorusGeometry gimbal rings with glowing emitter tips
 * - Fresnel phase aura sphere
 */
export function buildCircleShip(): {
  group: THREE.Group;
  ringA: THREE.Group;
  ringB: THREE.Group;
  ringC: THREE.Group;
  auraMat: THREE.ShaderMaterial;
} {
  const group = new THREE.Group();
  const magHullMat = makeHullArmorMat(0x6b184c, COLORS.MAGENTA, 0.42);
  const magMetalMat = new THREE.MeshStandardMaterial({
    color: 0xb82e84,
    emissive: COLORS.MAGENTA,
    emissiveIntensity: 0.48,
    metalness: 0.35,
    roughness: 0.24,
  });

  // Solid glossy magenta-violet central sphere core
  const coreSphereMat = new THREE.MeshStandardMaterial({
    color: 0xff2fa0,
    emissive: COLORS.MAGENTA,
    emissiveIntensity: 0.92,
    metalness: 0.25,
    roughness: 0.16,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.68, 22, 18), coreSphereMat);
  group.add(core);

  // Sculpted metallic collar bands & solid equatorial ring armor
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.12, 10, 28).rotateX(Math.PI / 2), magHullMat);
  group.add(collar);

  const makeSolidGimbalRing = (r: number, tube: number, nodeCount: number, color: number): THREE.Group => {
    const g = new THREE.Group();
    const rMesh = new THREE.Mesh(
      new THREE.TorusGeometry(r, tube, 12, 36),
      magMetalMat,
    );
    g.add(rMesh);
    const nGeo = new THREE.SphereGeometry(tube * 1.45, 10, 8);
    const tipMat = makeNeonMat(color, 2.5);
    for (let i = 0; i < nodeCount; i++) {
      const a = (i / nodeCount) * Math.PI * 2;
      const n = new THREE.Mesh(nGeo, tipMat);
      n.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
      g.add(n);
    }
    return g;
  };

  // Three thick solid 3D metallic-magenta gimbal rings piercing around the core
  const ringA = makeSolidGimbalRing(0.98, 0.11, 4, 0xff85d0);
  ringA.rotation.x = Math.PI * 0.42;
  const ringB = makeSolidGimbalRing(1.22, 0.095, 6, COLORS.MAGENTA);
  ringB.rotation.y = Math.PI * 0.35;
  ringB.rotation.x = -Math.PI * 0.28;
  const ringC = makeSolidGimbalRing(1.48, 0.08, 3, 0xffaaee);
  ringC.rotation.y = -Math.PI * 0.48;
  group.add(ringA, ringB, ringC);

  // Fresnel energy distortion phase aura sphere
  const auraMat = createPhaseAuraMaterial(COLORS.MAGENTA);
  const aura = new THREE.Mesh(new THREE.SphereGeometry(1.62, 24, 18), auraMat);
  group.add(aura);

  // Crisp solid forward emitter chevron
  const pointer = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.54, 4).rotateX(-Math.PI / 2),
    makeNeonMat(0xffffff, 2.4),
  );
  pointer.position.set(0, 0.16, -1.28);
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
 * OVERDRIVE — Prismatic Capital Vanguard Dreadnought (White/Gold Trim)
 * Multi-winged angular dreadnought with unfolded dorsal/wing armor fins,
 * blazing prismatic core, dual halo rings, and continuous wide rainbow hyper-beam.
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
  const hullWhiteMat = makeHullArmorMat(0xdce6f5, COLORS.GOLD, 0.52);
  const wingGoldMat = makeHullArmorMat(0x2d2418, COLORS.GOLD, 0.72, true);

  // Blazing prismatic crystalline core
  const tetGeo = new THREE.OctahedronGeometry(0.95, 0);
  const crystalMatA = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    emissive: 0xfff4cc,
    emissiveIntensity: 0.9,
    metalness: 0.45,
    roughness: 0.08,
    iridescence: 1.0,
    iridescenceIOR: 1.85,
    clearcoat: 1.0,
  });
  const starA = new THREE.Mesh(tetGeo, crystalMatA);
  starA.scale.set(1.0, 1.25, 1.0);
  starA.add(makeEdges(tetGeo, 0xffffff, 1.0));
  group.add(starA);

  const starB = new THREE.Mesh(
    new THREE.TetrahedronGeometry(1.18, 0),
    makeNeonMat(COLORS.GOLD, 2.05, 0.88),
  );
  starB.rotation.set(Math.PI * 0.25, Math.PI * 0.25, Math.PI * 0.5);
  starB.add(makeEdges(new THREE.TetrahedronGeometry(1.18, 0), COLORS.CYAN, 1.0));
  group.add(starB);

  // Forward armored dreadnought prow & unfolded flanking wing fins
  const prowGeo = new THREE.ConeGeometry(0.68, 2.4, 4);
  prowGeo.rotateX(-Math.PI / 2);
  prowGeo.rotateZ(Math.PI / 4);
  prowGeo.scale(1.15, 0.42, 1.0);
  const prow = new THREE.Mesh(prowGeo, hullWhiteMat);
  prow.position.set(0, 0.02, -0.55);
  prow.add(makeEdges(prowGeo, COLORS.GOLD, 0.98));
  group.add(prow);

  const wings = new THREE.Group();
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.75, 0.36);
  finShape.lineTo(1.45, -0.35);
  finShape.lineTo(0.32, -0.58);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.1,
    bevelEnabled: true,
    bevelThickness: 0.028,
    bevelSize: 0.028,
    bevelSegments: 1,
  });
  finGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.y = a;
    const fin = new THREE.Mesh(finGeo, i % 2 === 0 ? wingGoldMat : hullWhiteMat);
    fin.position.set(0.45, i % 2 === 0 ? 0.14 : -0.06, 0.1);
    fin.rotation.z = i % 2 === 0 ? 0.2 : -0.15;
    fin.add(makeEdges(finGeo, i % 3 === 0 ? COLORS.CYAN : i % 3 === 1 ? COLORS.MAGENTA : COLORS.GOLD, 0.98, 22));
    pivot.add(fin);
    wings.add(pivot);
  }
  group.add(wings);

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 1), makeNeonMat(0xffffff, 3.2));
  group.add(core);

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.78, 0.075, 10, 8).rotateX(Math.PI / 2),
    makeNeonMat(COLORS.GOLD, 2.45),
  );
  const haloOuter = new THREE.Mesh(
    new THREE.TorusGeometry(2.26, 0.048, 8, 16).rotateX(Math.PI / 3),
    makeNeonMat(COLORS.CYAN, 2.2),
  );
  group.add(halo, haloOuter);

  // Vivid multi-colored Prismatic Hyper-Beam (NormalBlending, strict low emissivity for crisp mobile clarity)
  const isInitialMobile =
    typeof window !== 'undefined' &&
    (window.innerWidth < 960 || window.innerHeight < 540 || navigator.maxTouchPoints > 0);
  const bandOpacity = isInitialMobile ? 0.40 : 0.55;

  const beam = new THREE.Group();
  const beamLen = 26;
  const rainbowMat = createPrismaticBeamMaterial();
  rainbowMat.uniforms.uOpacity.value = bandOpacity;
  rainbowMat.uniforms.uIntensity.value = isInitialMobile ? 0.28 : 0.34;
  const outerGeo = new THREE.CylinderGeometry(1.18, 1.42, beamLen, 16, 1, true);
  outerGeo.rotateX(Math.PI / 2);
  outerGeo.translate(0, 0, -beamLen * 0.5 - 0.8);
  beam.add(new THREE.Mesh(outerGeo, rainbowMat));

  // Wide horizontal prismatic ribbon (Cyan / Magenta / Amber)
  const ribbonGeo = new THREE.PlaneGeometry(2.95, beamLen);
  ribbonGeo.rotateX(-Math.PI / 2);
  ribbonGeo.translate(0, 0.08, -beamLen * 0.5 - 0.8);
  beam.add(new THREE.Mesh(ribbonGeo, rainbowMat));

  // Distinct saturated outer color bands (Cyan #00d8ff, Magenta #ec4899, Amber #f59e0b)
  const bandSpecs: Array<{ color: number; xOffset: number; width: number; yOffset: number }> = [
    { color: 0x00d8ff, xOffset: -0.68, width: 0.92, yOffset: 0.14 },
    { color: 0xec4899, xOffset: 0.68, width: 0.92, yOffset: 0.14 },
    { color: 0xf59e0b, xOffset: 0.0, width: 1.45, yOffset: 0.02 },
  ];
  for (const b of bandSpecs) {
    const bGeo = new THREE.PlaneGeometry(b.width, beamLen);
    bGeo.rotateX(-Math.PI / 2);
    bGeo.translate(b.xOffset, b.yOffset, -beamLen * 0.5 - 0.8);
    const bMat = new THREE.MeshStandardMaterial({
      color: b.color,
      emissive: b.color,
      emissiveIntensity: 0.30,
      roughness: 0.35,
      metalness: 0.08,
      transparent: true,
      opacity: bandOpacity,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bMesh = new THREE.Mesh(bGeo, bMat);
    bMesh.userData.isBeamBand = true;
    beam.add(bMesh);
  }

  // Thin crisp inner core line (radius 0.18, opacity 0.70, emissivity 0.35 — never clips to solid white)
  const innerGeo = new THREE.CylinderGeometry(0.18, 0.18, beamLen, 10);
  innerGeo.rotateX(Math.PI / 2);
  innerGeo.translate(0, 0.06, -beamLen * 0.5 - 0.8);
  const innerCoreMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x00d8ff,
    emissiveIntensity: 0.35,
    roughness: 0.25,
    metalness: 0.05,
    transparent: true,
    opacity: 0.70,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });
  beam.add(new THREE.Mesh(innerGeo, innerCoreMat));
  beam.visible = false;
  group.add(beam);

  return { group, starA, starB, halo, haloOuter, wings, beam };
}

/**
 * ENEMY 1: Crimson Talon Raider (Dashes in packs, fires Cyan trail darts)
 * Spiked forward-swept crimson-and-gunmetal fighter with serrated wing blades & glowing engine vents.
 */
export function buildDartDroneMesh(): {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
} {
  const group = new THREE.Group();
  const crimsonMat = makeHullArmorMat(0xa32642, COLORS.DANGER, 0.28);
  const gunmetalMat = makeHullArmorMat(0x2d6478, COLORS.CYAN, 0.42, true);

  // Forward-swept solid volumetric fuselage
  const fuselageGeo = getCachedGeo('talon_fuselage', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 1.32);
    sh.lineTo(0.34, 0.28);
    sh.lineTo(0.48, -0.68);
    sh.lineTo(0.24, -0.96);
    sh.lineTo(0, -0.68);
    sh.lineTo(-0.24, -0.96);
    sh.lineTo(-0.48, -0.68);
    sh.lineTo(-0.34, 0.28);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.36,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.18, 0);
    return g;
  });
  const body = new THREE.Mesh(fuselageGeo, crimsonMat);
  body.add(makeEdges(fuselageGeo, COLORS.CYAN, 0.44, 32));
  group.add(body);

  // Gunmetal spine + cyan sensor optic eye
  const spineGeo = getCachedGeo('talon_spine', () => new THREE.BoxGeometry(0.22, 0.22, 1.25));
  const spine = new THREE.Mesh(spineGeo, gunmetalMat);
  spine.position.set(0, 0.24, 0.08);
  group.add(spine);

  const eyeGeo = getCachedGeo('dart_eye', () => new THREE.SphereGeometry(0.16, 10, 8));
  const eye = new THREE.Mesh(eyeGeo, makeNeonMat(COLORS.CYAN, 2.55));
  eye.scale.set(0.95, 0.7, 1.35);
  eye.position.set(0, 0.28, -0.22);
  group.add(eye);

  // Thick solid beveled wing blades (fold back on dash)
  const wGeo = getCachedGeo('talon_wing', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.25);
    sh.lineTo(0.88, 0.72);
    sh.lineTo(0.62, 0.28);
    sh.lineTo(1.12, 0.14);
    sh.lineTo(0.76, -0.18);
    sh.lineTo(0.28, -0.45);
    sh.lineTo(0, -0.32);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.025,
      bevelSegments: 1,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.08, 0);
    return g;
  });
  const wingR = new THREE.Mesh(wGeo, crimsonMat);
  wingR.position.set(0.26, 0.02, 0.12);
  wingR.add(makeEdges(wGeo, 0xff6688, 0.42, 32));
  const wingL = new THREE.Mesh(wGeo, crimsonMat);
  wingL.scale.x = -1;
  wingL.position.set(-0.26, 0.02, 0.12);
  wingL.add(makeEdges(wGeo, 0xff6688, 0.42, 32));
  group.add(wingL, wingR);

  // Twin cyan glowing rear engine vents (signifies cyan bullet absorption!)
  const thrGeo = getCachedGeo('dart_thr', () => new THREE.ConeGeometry(0.14, 0.62, 8).rotateX(Math.PI / 2));
  const thrMat = makeNeonMat(COLORS.CYAN, 2.45, 0.9);
  const thrL = new THREE.Mesh(thrGeo, thrMat);
  thrL.position.set(-0.24, 0, 1.02);
  const thrR = new THREE.Mesh(thrGeo, thrMat);
  thrR.position.set(0.24, 0, 1.02);
  group.add(thrL, thrR);

  return { group, wingL, wingR };
}

/**
 * ENEMY 2: Amber Twin-Engine Assault Gunship (Fires grid walls of amber square pellets)
 * Crisp, angular, solid volumetric gunship with sloped forward armor, dual flak sponsons,
 * glowing amber reactor spine, and twin heavy rear thruster nacelles. Zero flat planes.
 */
export function buildBulwarkMesh(): {
  group: THREE.Group;
  core: THREE.Mesh;
  turrets: THREE.Mesh[];
} {
  const group = new THREE.Group();
  const hullMat = makeHullArmorMat(0x6e4710, COLORS.AMBER, 0.32, true);
  const armorGoldMat = makeHullArmorMat(0xc0861c, COLORS.GOLD, 0.42, true);
  const gunmetalMat = makeHullArmorMat(0x3a4a5e, COLORS.AMBER, 0.24, true);
  const amberGlowMat = makeNeonMat(COLORS.GOLD, 2.35);

  // Solid sculpted angular arrowhead gunship fuselage
  const hullGeo = getCachedGeo('gunship_hull', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 1.55);
    sh.lineTo(0.66, 0.98);
    sh.lineTo(1.18, 0.12);
    sh.lineTo(1.02, -1.06);
    sh.lineTo(0.42, -1.24);
    sh.lineTo(0, -0.98);
    sh.lineTo(-0.42, -1.24);
    sh.lineTo(-1.02, -1.06);
    sh.lineTo(-1.18, 0.12);
    sh.lineTo(-0.66, 0.98);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.62,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.08,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.31, 0);
    return g;
  });
  const body = new THREE.Mesh(hullGeo, hullMat);
  body.add(makeEdges(hullGeo, COLORS.GOLD, 0.48, 32));
  group.add(body);

  // Raised beveled upper nose prow armor plate
  const prowGeo = getCachedGeo('gunship_prow', () => {
    const g = new THREE.ConeGeometry(0.76, 1.38, 4);
    g.rotateX(-Math.PI / 2);
    g.rotateZ(Math.PI / 4);
    g.scale(1.18, 0.48, 1.0);
    return g;
  });
  const prow = new THREE.Mesh(prowGeo, armorGoldMat);
  prow.position.set(0, 0.22, -0.82);
  prow.add(makeEdges(prowGeo, 0xffe680, 0.46, 32));
  group.add(prow);

  // Glowing amber reactor core canopy embedded along dorsal spine
  const coreGeo = getCachedGeo('gunship_core', () => new THREE.OctahedronGeometry(0.46, 1));
  const core = new THREE.Mesh(coreGeo, amberGlowMat);
  core.scale.set(0.95, 0.62, 1.85);
  core.position.set(0, 0.42, 0.05);
  group.add(core);

  // Heavy swept solid shoulder wing pods housing twin engines
  const podGeo = getCachedGeo('gunship_pod', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.78);
    sh.lineTo(0.48, 0.34);
    sh.lineTo(0.56, -0.88);
    sh.lineTo(0.16, -1.06);
    sh.lineTo(-0.08, -0.78);
    sh.lineTo(-0.08, 0.56);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.46,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.23, 0);
    return g;
  });

  // Twin heavy rear thruster nozzles + amber exhaust plumes
  const cowlGeo = getCachedGeo('gunship_cowl', () =>
    new THREE.CylinderGeometry(0.24, 0.3, 0.55, 8).rotateX(Math.PI / 2),
  );
  const plumeGeo = getCachedGeo('gunship_plume', () => {
    const g = new THREE.ConeGeometry(0.22, 0.92, 8, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.46);
    return g;
  });
  const plumeMat = makeNeonMat(COLORS.AMBER, 2.55, 0.86);

  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(podGeo, armorGoldMat);
    pod.position.set(side * 0.98, 0.02, 0.24);
    pod.scale.x = side;
    pod.add(makeEdges(podGeo, 0xffe066, 0.45, 32));
    group.add(pod);

    const cowl = new THREE.Mesh(cowlGeo, gunmetalMat);
    cowl.position.set(side * 0.66, 0.06, 1.24);
    group.add(cowl);

    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(side * 0.66, 0.06, 1.48);
    group.add(plume);
  });

  // 4 recoiling flak cannons matching Enemy.update() offsets (0,1 forward Z; 2,3 side X)
  const turrets: THREE.Mesh[] = [];
  const tGeo = getCachedGeo('bulwark_turret', () => {
    const g = new THREE.CylinderGeometry(0.11, 0.15, 0.72, 8);
    g.rotateX(Math.PI / 2);
    return g;
  });
  const muzGeo = getCachedGeo('bulwark_muz', () => new THREE.BoxGeometry(0.18, 0.16, 0.12));
  [
    [-0.58, 0.14, -1.12, 0],
    [0.58, 0.14, -1.12, 0],
    [-0.92, 0.18, -0.06, Math.PI / 2],
    [0.92, 0.18, -0.06, -Math.PI / 2],
  ].forEach(([x, y, z, ry]) => {
    const t = new THREE.Mesh(tGeo, gunmetalMat);
    t.position.set(x, y, z);
    t.rotation.y = ry;
    const muz = new THREE.Mesh(muzGeo, amberGlowMat);
    muz.position.set(0, 0, -0.36);
    t.add(muz);
    group.add(t);
    turrets.push(t);
  });

  return { group, core, turrets };
}

/**
 * ENEMY 3: Magenta Vector Interceptor (Replaces Bio-Wasp bug mesh — fires Magenta plasma orbs)
 * Sleek, metallic, solid 3D starfighter cruiser with gunmetal-magenta faceted hull,
 * thick beveled swept wings, glowing magenta reactor core, twin thruster nacelles,
 * and an orbiting magenta energy ring for unmistakable bullet-absorption color readability.
 */
export function buildPulseOrbMesh(): {
  group: THREE.Group;
  abdomen: THREE.Mesh;
  wings: THREE.Mesh[];
  gyroA: THREE.Mesh;
} {
  const group = new THREE.Group();
  const magArmorMat = makeHullArmorMat(0x5c1a48, COLORS.MAGENTA, 0.36, true);
  const brightMagMat = makeHullArmorMat(0x9b2878, COLORS.MAGENTA, 0.46, true);
  const titaniumMat = makeHullArmorMat(0x3b4860, COLORS.MAGENTA, 0.28, true);
  const magGlowMat = makeNeonMat(COLORS.MAGENTA, 2.35);

  // Solid faceted interceptor fuselage (sleek delta-dart cruiser profile)
  const hullGeo = getCachedGeo('mag_interceptor_hull', () => {
    const g = new THREE.ConeGeometry(0.68, 2.6, 4);
    g.rotateX(-Math.PI / 2);
    g.rotateZ(Math.PI / 4);
    g.scale(1.12, 0.56, 1.0);
    return g;
  });
  const hull = new THREE.Mesh(hullGeo, magArmorMat);
  hull.position.set(0, 0.04, -0.18);
  hull.add(makeEdges(hullGeo, 0xff80d4, 0.46, 32));
  group.add(hull);

  // Lower solid beveled cruiser chassis keel
  const keelGeo = getCachedGeo('mag_interceptor_keel', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 1.24);
    sh.lineTo(0.46, 0.48);
    sh.lineTo(1.26, -0.44);
    sh.lineTo(1.02, -0.82);
    sh.lineTo(0.44, -0.68);
    sh.lineTo(0.24, -1.04);
    sh.lineTo(-0.24, -1.04);
    sh.lineTo(-0.44, -0.68);
    sh.lineTo(-1.02, -0.82);
    sh.lineTo(-1.26, -0.44);
    sh.lineTo(-0.46, 0.48);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.34,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.22, 0);
    return g;
  });
  const keel = new THREE.Mesh(keelGeo, titaniumMat);
  keel.add(makeEdges(keelGeo, COLORS.MAGENTA, 0.46, 32));
  group.add(keel);

  // Thick solid wing-tip engine nacelles & twin glowing magenta thruster cones
  const podGeo = getCachedGeo('mag_interceptor_pod', () => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.68);
    sh.lineTo(0.32, 0.16);
    sh.lineTo(0.42, -0.66);
    sh.lineTo(0.08, -0.84);
    sh.lineTo(-0.12, -0.56);
    sh.lineTo(-0.12, 0.42);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, {
      depth: 0.3,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, -0.15, 0);
    return g;
  });
  const thrGeo = getCachedGeo('mag_interceptor_thr', () => {
    const g = new THREE.ConeGeometry(0.16, 0.78, 8, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.39);
    return g;
  });
  const thrMat = makeNeonMat(0xff42aa, 2.5, 0.88);
  const seamGeo = getCachedGeo('mag_interceptor_seam', () => new THREE.BoxGeometry(0.08, 0.09, 1.05));

  [-1, 1].forEach((side) => {
    const pod = new THREE.Mesh(podGeo, brightMagMat);
    pod.position.set(side * 0.82, 0.02, 0.24);
    pod.scale.x = side;
    pod.add(makeEdges(podGeo, 0xffaaee, 0.44, 32));
    group.add(pod);

    const seam = new THREE.Mesh(seamGeo, magGlowMat);
    seam.position.set(side * 0.62, 0.18, 0.18);
    seam.rotation.y = side > 0 ? -0.4 : 0.4;
    group.add(seam);

    const thr = new THREE.Mesh(thrGeo, thrMat);
    thr.position.set(side * 0.56, 0.02, 1.06);
    group.add(thr);
  });

  // Pulsing glossy magenta reactor core mounted cleanly on dorsal hull (reuses abdomen anim slot)
  const coreGeo = getCachedGeo('mag_interceptor_core', () => new THREE.SphereGeometry(0.38, 16, 12));
  const abdomen = new THREE.Mesh(coreGeo, magGlowMat);
  abdomen.scale.set(0.86, 0.82, 1.48);
  abdomen.position.set(0, 0.26, 0.05);
  group.add(abdomen);

  // Sleek metallic canopy nose emitter
  const noseGeo = getCachedGeo('mag_interceptor_nose', () => new THREE.ConeGeometry(0.14, 0.42, 4).rotateX(-Math.PI / 2));
  const nose = new THREE.Mesh(noseGeo, makeNeonMat(0xffa6e6, 2.6));
  nose.position.set(0, 0.04, -1.48);
  group.add(nose);

  // Orbiting magenta energy gyro ring around the cruiser's mid-section
  const gyroGeo = getCachedGeo('mag_interceptor_gyro', () => new THREE.TorusGeometry(0.96, 0.058, 8, 28));
  const gyroA = new THREE.Mesh(gyroGeo, makeNeonMat(0xff66c2, 2.15));
  gyroA.position.set(0, 0.08, 0.16);
  gyroA.rotation.x = Math.PI * 0.48;
  group.add(gyroA);

  // Empty wings array keeps rigid solid starfighter wings steady (zero insect wing flapping)
  return { group, abdomen, wings: [], gyroA };
}

/**
 * ENEMY 4: Crystalline Iridescent Twin-Prong Elite Fighter (Replaces flat purple-spired mesh)
 * Heavy solid volumetric twin-prong interceptor housing a spinning tri-color singularity core,
 * with solid sculpted multi-facet armored prongs, rear swept stabilizer wings, and twin thrusters.
 */
export function buildPrismSplitterMesh(): {
  group: THREE.Group;
  frame: THREE.LineSegments;
  orbiters: THREE.Group;
} {
  const group = new THREE.Group();
  const titaniumMat = makeHullArmorMat(0x4c5d78, COLORS.CYAN, 0.36, true);
  const silverHullMat = makeHullArmorMat(0x7d92b0, COLORS.VIOLET, 0.34, true);
  const iridMat = new THREE.MeshPhysicalMaterial({
    color: 0xdff6ff,
    metalness: 0.4,
    roughness: 0.12,
    iridescence: 1.0,
    iridescenceIOR: 1.8,
    clearcoat: 1.0,
    emissive: 0x3b82f6,
    emissiveIntensity: 0.25,
  });

  // Heavy solid armored rear bridge housing the engine block
  const chassisGeo = getCachedGeo('elite_chassis', () => new THREE.BoxGeometry(2.15, 0.62, 1.38));
  const chassis = new THREE.Mesh(chassisGeo, titaniumMat);
  chassis.position.set(0, 0.0, 0.68);
  chassis.add(makeEdges(chassisGeo, COLORS.CYAN, 0.52, 32));
  group.add(chassis);

  // Upper beveled dorsal armor cowling
  const cowlGeo = getCachedGeo('elite_cowl', () => new THREE.BoxGeometry(1.42, 0.3, 0.96));
  const cowl = new THREE.Mesh(cowlGeo, silverHullMat);
  cowl.position.set(0, 0.42, 0.72);
  cowl.add(makeEdges(cowlGeo, COLORS.GOLD, 0.48, 32));
  group.add(cowl);

  // Two massive SOLID volumetric 3D forward armored prongs (sculpted tapered hulls, zero flat slabs!)
  const prongBodyGeo = getCachedGeo('elite_prong_body', () => {
    const g = new THREE.BoxGeometry(0.56, 0.54, 1.85);
    return g;
  });
  const prongTipGeo = getCachedGeo('elite_prong_tip', () => {
    const g = new THREE.ConeGeometry(0.42, 1.48, 4);
    g.rotateX(-Math.PI / 2);
    g.rotateZ(Math.PI / 4);
    g.scale(0.95, 0.88, 1.0);
    return g;
  });
  const prongPlateGeo = getCachedGeo('elite_prong_plate', () => {
    const g = new THREE.BoxGeometry(0.68, 0.2, 1.28);
    return g;
  });
  const wingPodGeo = getCachedGeo('elite_wing_pod', () => {
    const g = new THREE.ConeGeometry(0.58, 1.65, 4);
    g.rotateX(Math.PI / 2);
    g.rotateZ(Math.PI / 4);
    g.scale(1.65, 0.46, 1.0);
    return g;
  });
  const thrGeo = getCachedGeo('elite_thr', () => {
    const g = new THREE.ConeGeometry(0.2, 0.95, 8, 1, true);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.48);
    return g;
  });

  [-1, 1].forEach((side) => {
    const xPos = side * 1.1;
    const prong = new THREE.Mesh(prongBodyGeo, iridMat);
    prong.position.set(xPos, 0.02, -0.45);
    prong.add(makeEdges(prongBodyGeo, side < 0 ? COLORS.CYAN : COLORS.MAGENTA, 0.5, 32));
    group.add(prong);

    const tip = new THREE.Mesh(prongTipGeo, silverHullMat);
    tip.position.set(xPos, 0.02, -2.08);
    tip.add(makeEdges(prongTipGeo, side < 0 ? COLORS.CYAN : COLORS.GOLD, 0.54, 32));
    group.add(tip);

    const plate = new THREE.Mesh(prongPlateGeo, titaniumMat);
    plate.position.set(xPos, 0.34, -0.25);
    group.add(plate);

    // Glowing inner conduit rail along the firing bay facing the central prism core
    const conduit = new THREE.Mesh(
      getCachedGeo('elite_conduit', () => new THREE.BoxGeometry(0.1, 0.16, 1.95)),
      makeNeonMat(side < 0 ? COLORS.CYAN : COLORS.MAGENTA, 2.55),
    );
    conduit.position.set(side * 0.78, 0.04, -0.42);
    group.add(conduit);

    // Solid thick swept rear stabilizer wing pod
    const fin = new THREE.Mesh(wingPodGeo, titaniumMat);
    fin.position.set(side * 1.62, -0.02, 0.92);
    fin.rotation.y = side * -0.42;
    fin.add(makeEdges(wingPodGeo, COLORS.GOLD, 0.46, 32));
    group.add(fin);

    // Twin bright thruster exhaust plumes
    const thr = new THREE.Mesh(thrGeo, makeNeonMat(side < 0 ? COLORS.CYAN : COLORS.AMBER, 2.45, 0.88));
    thr.position.set(side * 0.72, 0.02, 1.42);
    group.add(thr);
  });

  // Glowing iridescent faceted cage around multi-color core suspended between the twin prongs
  const octGeo = getCachedGeo('prism_oct', () => new THREE.OctahedronGeometry(0.84, 0));
  const frame = makeEdges(octGeo, 0xffffff, 0.92);
  frame.position.set(0, 0.14, -0.35);
  group.add(frame);

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf8ff,
    metalness: 0.22,
    roughness: 0.08,
    transmission: softwareGlMode ? 0 : 0.72,
    ior: 1.65,
    thickness: 1.0,
    iridescence: 1.0,
    iridescenceIOR: 1.65,
    clearcoat: 1.0,
    transparent: true,
    opacity: softwareGlMode ? 0.36 : 0.92,
    depthWrite: false,
  });
  const crystal = new THREE.Mesh(octGeo, crystalMat);
  crystal.position.set(0, 0.14, -0.35);
  group.add(crystal);

  // Three floating glowing elemental cores spinning inside the open twin-prong rift bay
  const orbiters = new THREE.Group();
  orbiters.position.set(0, 0.14, -0.35);
  const tri = new THREE.Mesh(getCachedGeo('prism_orb_t', () => new THREE.ConeGeometry(0.26, 0.52, 3)), makeNeonMat(COLORS.CYAN, 2.4));
  tri.position.set(0.48, 0, 0);
  const sq = new THREE.Mesh(getCachedGeo('prism_orb_s', () => new THREE.BoxGeometry(0.32, 0.32, 0.32)), makeNeonMat(COLORS.AMBER, 2.4));
  sq.position.set(-0.24, 0.14, 0.44);
  const ci = new THREE.Mesh(getCachedGeo('prism_orb_c', () => new THREE.SphereGeometry(0.22, 12, 12)), makeNeonMat(COLORS.MAGENTA, 2.4));
  ci.position.set(-0.24, -0.14, -0.44);
  orbiters.add(tri, sq, ci);
  group.add(orbiters);

  return { group, frame, orbiters };
}

/**
 * BOSS 1 — "THE ARCHITECT" (Colossal Concentric 3D Mandala Fortress)
 * - Outer Ring: 24 thick beveled golden-amber cube armor segments + 8 rotating twin-barrel turrets
 * - Middle Ring: 16 glowing glossy magenta-violet sphere nodes on a solid metallic torus rail
 * - Inner Ring: 8 solid faceted cyan pyramid turrets orbiting the center
 * - Center: Blazing radial star-core with crisp crystalline containment halo
 */
export function buildRingDreadnoughtMesh(): {
  group: THREE.Group;
  hullRing: THREE.Group;
  innerRing: THREE.Group;
  turrets: THREE.Group[];
  turretHeads: THREE.Group[];
  core: THREE.Mesh;
  coreHalo: THREE.Mesh;
  coreRays: THREE.Group;
} {
  // Fresh per-boss materials so swapping bosses in endless play never disposes shared player/enemy caches
  const bossArmor = (color: number, emissive: number, ei = 0.24) =>
    new THREE.MeshStandardMaterial({
      color,
      map: activeTex?.armorMap ?? undefined,
      bumpMap: activeTex?.armorBumpMap ?? undefined,
      bumpScale: 0.08,
      metalness: 0.45,
      roughness: 0.35,
      emissive,
      emissiveIntensity: Math.min(0.4, Math.max(0.2, ei)),
    });
  const bossTrim = (color: number, ei = 0.36) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.42,
      roughness: 0.28,
      emissive: color,
      emissiveIntensity: Math.min(0.4, Math.max(0.2, ei)),
    });
  const bossCoreMat = (color: number, ei = 0.85) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.2,
      roughness: 0.16,
      emissive: color,
      emissiveIntensity: Math.min(0.85, ei),
    });
  const localEdges = (geo: THREE.BufferGeometry, color: number, opacity = 0.55) =>
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geo, 30),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );

  const group = new THREE.Group();
  const slateMat = bossArmor(0x1e293b, 0x00d8ff, 0.22);
  const bronzeMat = bossArmor(0x78350f, 0xf59e0b, 0.26);
  const bronzeDarkMat = bossArmor(0x451a03, 0xf59e0b, 0.22);
  const cyanTrimMat = bossTrim(0x00d8ff, 0.38);
  const amberTrimMat = bossTrim(0xf59e0b, 0.38);
  const magTrimMat = bossTrim(0xec4899, 0.36);

  const hullRing = new THREE.Group();
  const outerR = 6.2;
  const midR = 4.45;
  const innerR = 2.85;

  // Segmented armored outer ring hull: 24 beveled bronze/slate armor blocks linked by recessed glowing conduits
  const segGeo = new THREE.BoxGeometry(1.36, 0.96, 1.38);
  const segCapGeo = new THREE.BoxGeometry(0.92, 0.34, 0.98);
  const finGeo = new THREE.BoxGeometry(0.32, 0.44, 1.28);
  const conduitGeo = new THREE.BoxGeometry(1.68, 0.18, 0.28);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const block = new THREE.Mesh(segGeo, i % 2 === 0 ? bronzeMat : slateMat);
    block.position.set(Math.cos(a) * outerR, 0.16, Math.sin(a) * outerR);
    block.rotation.y = -a + Math.PI / 2;
    block.add(localEdges(segGeo, 0xf59e0b, 0.45));
    hullRing.add(block);

    const cap = new THREE.Mesh(segCapGeo, i % 2 === 0 ? bronzeDarkMat : bronzeMat);
    cap.position.set(Math.cos(a) * outerR, 0.72, Math.sin(a) * outerR);
    cap.rotation.y = -a + Math.PI / 2;
    hullRing.add(cap);

    // Outer cooling radiator fins protruding around perimeter
    const fin = new THREE.Mesh(finGeo, i % 3 === 0 ? bronzeMat : slateMat);
    fin.position.set(Math.cos(a) * (outerR + 0.92), 0.1, Math.sin(a) * (outerR + 0.92));
    fin.rotation.y = -a + Math.PI / 2;
    fin.add(localEdges(finGeo, 0x00d8ff, 0.42));
    hullRing.add(fin);

    // Recessed glowing energy conduit linking adjacent ring blocks
    const ca = a + Math.PI / 24;
    const cond = new THREE.Mesh(conduitGeo, i % 2 === 0 ? amberTrimMat : cyanTrimMat);
    cond.position.set(Math.cos(ca) * outerR, 0.2, Math.sin(ca) * outerR);
    cond.rotation.y = -ca + Math.PI / 2;
    hullRing.add(cond);
  }

  // MIDDLE RING: segmented gunmetal rail + 16 magenta-trimmed reactor nodes
  const midSegGeo = new THREE.BoxGeometry(1.18, 0.34, 0.56);
  const nodeGeo = new THREE.OctahedronGeometry(0.46, 0);
  const nodeCapGeo = new THREE.CylinderGeometry(0.56, 0.62, 0.22, 6);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const nx = Math.cos(a) * midR;
    const nz = Math.sin(a) * midR;

    const mSeg = new THREE.Mesh(midSegGeo, slateMat);
    mSeg.position.set(nx, 0.08, nz);
    mSeg.rotation.y = -a + Math.PI / 2;
    hullRing.add(mSeg);

    const nCap = new THREE.Mesh(nodeCapGeo, bronzeDarkMat);
    nCap.position.set(nx, 0.22, nz);
    hullRing.add(nCap);

    const node = new THREE.Mesh(nodeGeo, magTrimMat);
    node.position.set(nx, 0.46, nz);
    node.add(localEdges(nodeGeo, 0xec4899, 0.5));
    hullRing.add(node);
  }

  // 8 Individually Destructible Rotating Twin-Barrel Turret Pods on outer segmented ring
  const turrets: THREE.Group[] = [];
  const turretHeads: THREE.Group[] = [];
  const tPlinthGeo = new THREE.CylinderGeometry(0.76, 0.96, 0.46, 8);
  const tHousingGeo = new THREE.BoxGeometry(0.98, 0.54, 0.96);
  const tBarrelGeo = new THREE.CylinderGeometry(0.11, 0.15, 1.75, 8).rotateX(Math.PI / 2);
  const tCoreColors = [
    0x00d8ff,
    0xf59e0b,
    0xec4899,
    0x00d8ff,
    0xf59e0b,
    0xec4899,
    0x00d8ff,
    0xf59e0b,
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const tGroup = new THREE.Group();
    tGroup.position.set(Math.cos(a) * outerR, 1.0, Math.sin(a) * outerR);

    const plinth = new THREE.Mesh(tPlinthGeo, bronzeDarkMat);
    tGroup.add(plinth);

    const head = new THREE.Group();
    head.position.y = 0.4;
    const housing = new THREE.Mesh(tHousingGeo, i % 2 === 0 ? slateMat : bronzeMat);
    housing.add(localEdges(tHousingGeo, tCoreColors[i], 0.52));
    const sensor = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      bossCoreMat(tCoreColors[i], 0.85),
    );
    sensor.position.set(0, 0.36, 0);

    const bL = new THREE.Mesh(tBarrelGeo, slateMat);
    bL.position.set(-0.26, 0.04, -1.04);
    const bR = bL.clone();
    bR.position.x = 0.26;

    const muzGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.18, 6).rotateX(Math.PI / 2);
    const muzL = new THREE.Mesh(muzGeo, bossCoreMat(tCoreColors[i], 0.85));
    muzL.position.set(-0.26, 0.04, -1.9);
    const muzR = muzL.clone();
    muzR.position.x = 0.26;

    head.add(housing, sensor, bL, bR, muzL, muzR);
    tGroup.add(head);
    hullRing.add(tGroup);
    turrets.push(tGroup);
    turretHeads.push(head);
  }

  // 4 solid structural radial spoke bridges with recessed energy conduits
  const spokeGeo = new THREE.BoxGeometry(0.84, 0.48, 5.2);
  const spokeStripGeo = new THREE.BoxGeometry(0.18, 0.52, 4.4);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const spoke = new THREE.Mesh(spokeGeo, slateMat);
    spoke.position.set(Math.cos(a) * 3.15, -0.02, Math.sin(a) * 3.15);
    spoke.rotation.y = -a + Math.PI / 2;
    spoke.add(localEdges(spokeGeo, 0xf59e0b, 0.42));
    const strip = new THREE.Mesh(spokeStripGeo, i % 2 === 0 ? amberTrimMat : cyanTrimMat);
    spoke.add(strip);
    hullRing.add(spoke);
  }
  group.add(hullRing);

  // INNER RING: 8 armored cyan-slate wedge shields orbiting the reactor cage
  const innerRing = new THREE.Group();
  const inBlockGeo = new THREE.BoxGeometry(1.18, 0.46, 0.56);
  const pyrGeo = new THREE.ConeGeometry(0.54, 1.32, 4);
  pyrGeo.rotateX(Math.PI / 2);
  pyrGeo.rotateZ(Math.PI / 4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const blk = new THREE.Mesh(inBlockGeo, slateMat);
    blk.position.set(Math.cos(a) * innerR, 0.14, Math.sin(a) * innerR);
    blk.rotation.y = -a + Math.PI / 2;
    innerRing.add(blk);

    const pyr = new THREE.Mesh(pyrGeo, bronzeMat);
    pyr.position.set(Math.cos(a) * (innerR + 0.35), 0.36, Math.sin(a) * (innerR + 0.35));
    pyr.rotation.y = -a + Math.PI / 2;
    pyr.add(localEdges(pyrGeo, 0x00d8ff, 0.55));
    innerRing.add(pyr);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), bossCoreMat(0x00d8ff, 0.85));
    tip.position.set(Math.cos(a) * (innerR + 0.96), 0.36, Math.sin(a) * (innerR + 0.96));
    innerRing.add(tip);
  }
  group.add(innerRing);

  // Central Reactor Cage housing a saturated amber-gold inner core (capped at 0.85 emissive)
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.12, 1), bossCoreMat(0xf59e0b, 0.85));
  group.add(core);

  const cageGroup = new THREE.Group();
  const cageBarGeo = new THREE.BoxGeometry(0.18, 2.55, 0.24);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const bar = new THREE.Mesh(cageBarGeo, bronzeDarkMat);
    bar.position.set(Math.cos(a) * 1.56, 0, Math.sin(a) * 1.56);
    bar.rotation.y = -a;
    cageGroup.add(bar);
  }
  group.add(cageGroup);

  const coreHalo = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.14, 8, 24), cyanTrimMat);
  coreHalo.rotation.x = Math.PI * 0.44;
  group.add(coreHalo);

  const coreRays = new THREE.Group();
  const rayGeo = new THREE.ConeGeometry(0.52, 8.6, 6, 1, true);
  rayGeo.translate(0, 4.3, 0);
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.28,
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

  return { group, hullRing, innerRing, turrets, turretHeads, core, coreHalo, coreRays };
}

/**
 * BOSS 2 — "ASPHODEL LEVIATHAN" (Heavy Gothic-Industrial Capital Cruiser)
 * Obsidian-violet & gunmetal-slate armor with royal bronze bevels, cyan/magenta energy trim.
 */
export function buildAsphodelLeviathanMesh(): {
  group: THREE.Group;
  generators: THREE.Group[];
  core: THREE.Mesh;
  coreHalo: THREE.Mesh;
  coreRays: THREE.Group;
  engineGlows: THREE.Mesh[];
} {
  const bossArmor = (color: number, emissive: number, ei = 0.24) =>
    new THREE.MeshStandardMaterial({
      color,
      map: activeTex?.armorMap ?? undefined,
      bumpMap: activeTex?.armorBumpMap ?? undefined,
      bumpScale: 0.08,
      metalness: 0.45,
      roughness: 0.35,
      emissive,
      emissiveIntensity: Math.min(0.4, Math.max(0.2, ei)),
    });
  const bossTrim = (color: number, ei = 0.36) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.42,
      roughness: 0.28,
      emissive: color,
      emissiveIntensity: Math.min(0.4, Math.max(0.2, ei)),
    });
  const bossCoreMat = (color: number, ei = 0.85) =>
    new THREE.MeshStandardMaterial({
      color,
      metalness: 0.2,
      roughness: 0.16,
      emissive: color,
      emissiveIntensity: Math.min(0.85, ei),
    });
  const localEdges = (geo: THREE.BufferGeometry, color: number, opacity = 0.55) =>
    new THREE.LineSegments(
      new THREE.EdgesGeometry(geo, 30),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );

  const group = new THREE.Group();
  const hullMat = bossArmor(0x1e293b, 0x00d8ff, 0.22);
  const deckMat = bossArmor(0x3b0764, 0xec4899, 0.26);
  const spireMat = bossArmor(0x334155, 0x00d8ff, 0.24);
  const trimGoldMat = bossArmor(0x78350f, 0xf59e0b, 0.28);
  const magGlow = bossTrim(0xec4899, 0.38);
  const cyanNozzle = bossCoreMat(0x00d8ff, 0.85);
  const magNozzle = bossCoreMat(0xec4899, 0.85);

  // Colossal lower main battlecruiser keel
  const keelShape = new THREE.Shape();
  keelShape.moveTo(0, 6.2);
  keelShape.lineTo(1.75, 4.1);
  keelShape.lineTo(3.4, 1.8);
  keelShape.lineTo(6.2, -1.2);
  keelShape.lineTo(5.8, -3.5);
  keelShape.lineTo(3.6, -5.2);
  keelShape.lineTo(-3.6, -5.2);
  keelShape.lineTo(-5.8, -3.5);
  keelShape.lineTo(-6.2, -1.2);
  keelShape.lineTo(-3.4, 1.8);
  keelShape.lineTo(-1.75, 4.1);
  keelShape.closePath();
  const keelGeo = new THREE.ExtrudeGeometry(keelShape, {
    depth: 1.35,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.16,
    bevelSegments: 2,
  });
  keelGeo.rotateX(-Math.PI / 2);
  keelGeo.translate(0, -0.68, 0);
  const keel = new THREE.Mesh(keelGeo, hullMat);
  keel.add(localEdges(keelGeo, 0xec4899, 0.45));
  group.add(keel);

  // Layered central armored spine deck + recessed magenta reactor ribs
  const spineDeckGeo = new THREE.BoxGeometry(3.4, 0.92, 8.8);
  const spineDeck = new THREE.Mesh(spineDeckGeo, deckMat);
  spineDeck.position.set(0, 0.72, -0.35);
  spineDeck.add(localEdges(spineDeckGeo, 0xec4899, 0.5));
  group.add(spineDeck);

  const upperBridgeGeo = new THREE.BoxGeometry(2.3, 0.85, 5.2);
  const upperBridge = new THREE.Mesh(upperBridgeGeo, spireMat);
  upperBridge.position.set(0, 1.48, -1.4);
  upperBridge.add(localEdges(upperBridgeGeo, 0x00d8ff, 0.52));
  group.add(upperBridge);

  const ribGeo = new THREE.BoxGeometry(3.68, 0.22, 0.24);
  [-3.2, -2.0, -0.8, 0.4, 1.6, 2.8].forEach((oz) => {
    const rib = new THREE.Mesh(ribGeo, magGlow);
    rib.position.set(0, 1.02, oz);
    group.add(rib);
  });

  // Forward armored ramming prow spearhead
  const prowGeo = new THREE.ConeGeometry(1.5, 3.2, 4);
  prowGeo.rotateX(Math.PI / 2);
  prowGeo.rotateZ(Math.PI / 4);
  prowGeo.scale(1.1, 0.48, 1.0);
  const prow = new THREE.Mesh(prowGeo, trimGoldMat);
  prow.position.set(0, 0.12, 6.25);
  prow.add(localEdges(prowGeo, 0xf59e0b, 0.58));
  group.add(prow);

  // Swept heavy wing-armor plates along both flanks
  const wingShape = new THREE.Shape();
  wingShape.moveTo(1.6, 1.8);
  wingShape.lineTo(6.3, -1.1);
  wingShape.lineTo(6.0, -3.1);
  wingShape.lineTo(2.4, -3.6);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.07,
    bevelSegments: 1,
  });
  wingGeo.rotateX(-Math.PI / 2);
  const wingR = new THREE.Mesh(wingGeo, trimGoldMat);
  wingR.position.set(0.2, 0.48, -0.15);
  wingR.add(localEdges(wingGeo, 0x00d8ff, 0.48));
  const wingL = new THREE.Mesh(wingGeo, trimGoldMat);
  wingL.scale.x = -1;
  wingL.position.set(-0.2, 0.48, -0.15);
  wingL.add(localEdges(wingGeo, 0x00d8ff, 0.48));
  group.add(wingL, wingR);

  // Towering gothic-industrial bridge & cathedral citadel spires (7 stepped towers)
  const spireGeo = new THREE.ConeGeometry(0.46, 3.2, 4);
  const buttressGeo = new THREE.BoxGeometry(0.32, 1.45, 0.68);
  [
    [0, 3.05, -2.55, 1.38],
    [-1.25, 2.35, -1.85, 1.05],
    [1.25, 2.35, -1.85, 1.05],
    [-2.15, 1.82, -2.9, 0.88],
    [2.15, 1.82, -2.9, 0.88],
    [-0.9, 2.1, -0.15, 0.78],
    [0.9, 2.1, -0.15, 0.78],
  ].forEach(([sx, sy, sz, sc]) => {
    const sp = new THREE.Mesh(spireGeo, spireMat);
    sp.position.set(sx, sy * 0.72 + 0.6, sz);
    sp.scale.set(sc * 0.82, sc, sc * 0.82);
    sp.add(localEdges(spireGeo, 0xf59e0b, 0.55));
    group.add(sp);

    const b = new THREE.Mesh(buttressGeo, deckMat);
    b.position.set(sx, 1.15, sz);
    b.scale.setScalar(sc * 0.85);
    group.add(b);
  });

  // 6 armored broadside twin-cannon sponsons along both flanks
  const sponsonGeo = new THREE.BoxGeometry(0.95, 0.56, 0.92);
  const brlGeo = new THREE.CylinderGeometry(0.11, 0.14, 1.85, 8).rotateZ(Math.PI / 2);
  [-1, 1].forEach((side) => {
    [-2.4, -0.95, 0.55].forEach((oz) => {
      const sponson = new THREE.Mesh(sponsonGeo, deckMat);
      sponson.position.set(side * 5.35, 0.42, oz);
      sponson.add(localEdges(sponsonGeo, 0xf59e0b, 0.5));
      group.add(sponson);

      const gTop = new THREE.Mesh(brlGeo, spireMat);
      gTop.position.set(side * 6.35, 0.52, oz - 0.18);
      gTop.add(localEdges(brlGeo, 0x00d8ff, 0.45));
      const gBot = gTop.clone();
      gBot.position.z = oz + 0.18;
      group.add(gTop, gBot);
    });
  });

  // Bank of 6 rear thrusters with armored cowls & capped 0.85 nozzle glow
  const engineGlows: THREE.Mesh[] = [];
  const cowlGeo = new THREE.CylinderGeometry(0.54, 0.68, 0.85, 8).rotateX(Math.PI / 2);
  const plumeGeo = new THREE.ConeGeometry(0.42, 1.9, 10, 1, true).rotateX(-Math.PI / 2);
  plumeGeo.translate(0, 0, -0.95);
  const plumeMat = new THREE.MeshBasicMaterial({
    color: 0x00d8ff,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  [-4.1, -2.75, -1.4, 1.4, 2.75, 4.1].forEach((ex, i) => {
    const cowl = new THREE.Mesh(cowlGeo, hullMat);
    cowl.position.set(ex, 0.12, -5.28);
    cowl.add(localEdges(cowlGeo, i % 2 === 0 ? 0x00d8ff : 0xec4899, 0.5));
    group.add(cowl);

    const nozzle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.25, 8).rotateX(Math.PI / 2),
      i % 2 === 0 ? cyanNozzle : magNozzle,
    );
    nozzle.position.set(ex, 0.12, -5.68);
    group.add(nozzle);

    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(ex, 0.12, -5.7);
    group.add(plume);
    engineGlows.push(plume);
  });

  // 4 Destructible Shield Generator Nodes with crisp metallic housings
  const generators: THREE.Group[] = [];
  const genCoords: Array<[number, number, number]> = [
    [-4.6, 1.05, 1.35],
    [4.6, 1.05, 1.35],
    [-4.05, 1.25, -2.25],
    [4.05, 1.25, -2.25],
  ];
  const genBaseGeo = new THREE.CylinderGeometry(0.76, 0.96, 0.62, 6);
  const genCoreGeo = new THREE.OctahedronGeometry(0.46, 0);
  const domeGeo = new THREE.SphereGeometry(0.98, 16, 12);
  const domeMat = createPhaseAuraMaterial(0x00d8ff);
  genCoords.forEach(([gx, gy, gz], idx) => {
    const g = new THREE.Group();
    g.position.set(gx, gy, gz);
    const base = new THREE.Mesh(genBaseGeo, deckMat);
    base.add(localEdges(genBaseGeo, idx < 2 ? 0x00d8ff : 0xec4899, 0.55));
    const genCore = new THREE.Mesh(
      genCoreGeo,
      bossCoreMat(idx < 2 ? 0x00d8ff : 0xec4899, 0.85),
    );
    genCore.position.y = 0.56;
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = 0.45;
    g.add(base, genCore, dome);
    group.add(g);
    generators.push(g);
  });

  // Saturated Magenta inner forward reactor core (capped at 0.85)
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.18, 1), bossCoreMat(0xec4899, 0.85));
  core.position.set(0, 1.48, 2.25);
  core.add(localEdges(new THREE.IcosahedronGeometry(1.48, 0), 0x00d8ff, 0.6));
  group.add(core);

  const coreHalo = new THREE.Mesh(
    new THREE.TorusGeometry(1.92, 0.11, 8, 24),
    bossTrim(0xf59e0b, 0.36),
  );
  coreHalo.position.set(0, 1.48, 2.25);
  group.add(coreHalo);

  const coreRays = new THREE.Group();
  coreRays.position.set(0, 1.48, 2.25);
  const rayGeo = new THREE.ConeGeometry(0.58, 10.2, 6, 1, true);
  rayGeo.translate(0, 5.1, 0);
  const rayMat = new THREE.MeshBasicMaterial({
    color: 0xec4899,
    transparent: true,
    opacity: 0.28,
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

  return { group, generators, core, coreHalo, coreRays, engineGlows };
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

  // Static RingGeometry + GLSL radial sweep shader (ZERO GPU buffer allocation during cooldown!)
  const fillGeo = new THREE.RingGeometry(1.55, 1.75, 48).rotateX(-Math.PI / 2);
  const fillMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uProgress: { value: 1.0 },
      uColor: { value: new THREE.Color(COLORS.CYAN) },
    },
    vertexShader: `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uProgress;
      uniform vec3 uColor;
      varying vec3 vLocal;
      void main() {
        float ang = atan(vLocal.x, -vLocal.z);
        float norm = (ang + 3.14159265) / 6.2831853;
        if (norm > uProgress) discard;
        gl_FragColor = vec4(uColor * 1.15, 0.88);
      }
    `,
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

  const setProgress = (ratio: number, colorHex: number) => {
    const clamped = Math.max(0.0, Math.min(1, ratio));
    fillMat.uniforms.uProgress.value = clamped;
    fillMat.uniforms.uColor.value.setHex(colorHex);
    rRingMat.color.setHex(colorHex);
    fillMesh.visible = clamped > 0.01;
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
