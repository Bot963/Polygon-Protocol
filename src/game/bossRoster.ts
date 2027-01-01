import * as THREE from 'three';
import { ShapeType } from './types';
import { buildAsphodelLeviathanMesh, buildRingDreadnoughtMesh } from './geometry';

export type BossAttackMode =
  | 'mandala_ring'
  | 'broadside'
  | 'triple_gyro'
  | 'trident_lance'
  | 'hydra_arcs'
  | 'monolith_prism'
  | 'citadel_flak'
  | 'valkyrie_dash'
  | 'solar_mortar'
  | 'seraph_lattice'
  | 'eclipse_gravity'
  | 'juggernaut_ram'
  | 'prism_arrays'
  | 'foundry_molten'
  | 'scorpion_rapid'
  | 'astral_bloom'
  | 'phalanx_drones'
  | 'supernova_pulse'
  | 'omega_cube'
  | 'harbinger_spawn'
  | 'kraken_sweep'
  | 'zenith_shield'
  | 'catalyst_pinwheel'
  | 'protocol_zero';

export interface BossDefinition {
  id: number;
  name: string;
  primaryColor: number;
  secondaryColor: number;
  bannerCss: string;
  attackMode: BossAttackMode;
  moduleCount: number;
  moduleLabel: string;
  moduleHpScale: number;
  coreHpScale: number;
  outerRadius: number;
  coreRadius: number;
  archetype:
    | 'architect'
    | 'leviathan'
    | 'gyro'
    | 'trident'
    | 'hydra'
    | 'monolith'
    | 'citadel'
    | 'valkyrie'
    | 'solar'
    | 'seraph'
    | 'eclipse'
    | 'juggernaut'
    | 'prism'
    | 'starforge'
    | 'scorpion'
    | 'astral'
    | 'phalanx'
    | 'herald'
    | 'omega'
    | 'harbinger'
    | 'kraken'
    | 'zenith'
    | 'catalyst'
    | 'apex';
}

// Hostile-only boss accent palette (zero player cyan, amber/gold, magenta, or white)
const NEON = {
  CRIMSON: 0xdc2626,
  BLOOD: 0xff2a4b,
  EMERALD: 0x10b981,
  ACID: 0x39ff14,
  PURPLE: 0x7c3aed,
  ORCHID: 0x9333ea,
} as const;

// Dark obsidian, deep crimson, toxic green, and royal purple hull palettes per boss
const HULL_PALETTES: Record<BossDefinition['archetype'], { base: number; alt: number; edge: number }> = {
  architect: { base: 0x18181b, alt: 0x7f1d1d, edge: NEON.BLOOD },
  leviathan: { base: 0x2e1065, alt: 0x18181b, edge: NEON.PURPLE },
  gyro: { base: 0x7f1d1d, alt: 0x18181b, edge: NEON.CRIMSON },
  trident: { base: 0x18181b, alt: 0x27272a, edge: NEON.ACID },
  hydra: { base: 0x3b0764, alt: 0x450a0a, edge: NEON.PURPLE },
  monolith: { base: 0x27272a, alt: 0x064e3b, edge: NEON.ACID },
  citadel: { base: 0x18181b, alt: 0x7f1d1d, edge: NEON.CRIMSON },
  valkyrie: { base: 0x450a0a, alt: 0x18181b, edge: NEON.BLOOD },
  solar: { base: 0x7f1d1d, alt: 0x450a0a, edge: NEON.CRIMSON },
  seraph: { base: 0x27272a, alt: 0x2e1065, edge: NEON.PURPLE },
  eclipse: { base: 0x2e1065, alt: 0x18181b, edge: NEON.ORCHID },
  juggernaut: { base: 0x18181b, alt: 0x7f1d1d, edge: NEON.BLOOD },
  prism: { base: 0x27272a, alt: 0x3b0764, edge: NEON.ACID },
  starforge: { base: 0x450a0a, alt: 0x27272a, edge: NEON.CRIMSON },
  scorpion: { base: 0x052e16, alt: 0x18181b, edge: NEON.ACID },
  astral: { base: 0x3b0764, alt: 0x27272a, edge: NEON.PURPLE },
  phalanx: { base: 0x18181b, alt: 0x064e3b, edge: NEON.EMERALD },
  herald: { base: 0x7f1d1d, alt: 0x3b0764, edge: NEON.BLOOD },
  omega: { base: 0x064e3b, alt: 0x18181b, edge: NEON.ACID },
  harbinger: { base: 0x27272a, alt: 0x450a0a, edge: NEON.CRIMSON },
  kraken: { base: 0x3b0764, alt: 0x052e16, edge: NEON.PURPLE },
  zenith: { base: 0x18181b, alt: 0x2e1065, edge: NEON.EMERALD },
  catalyst: { base: 0x450a0a, alt: 0x3b0764, edge: NEON.BLOOD },
  apex: { base: 0x18181b, alt: 0x450a0a, edge: NEON.BLOOD },
};

export const BOSS_ROSTER: readonly BossDefinition[] = [
  { id: 0, name: 'THE ARCHITECT', primaryColor: NEON.BLOOD, secondaryColor: NEON.EMERALD, bannerCss: '#FF2A4B', attackMode: 'mandala_ring', moduleCount: 8, moduleLabel: 'TURRET DOWN!', moduleHpScale: 1.0, coreHpScale: 1.0, outerRadius: 7.0, coreRadius: 3.2, archetype: 'architect' },
  { id: 1, name: 'ASPHODEL LEVIATHAN', primaryColor: NEON.PURPLE, secondaryColor: NEON.EMERALD, bannerCss: '#7C3AED', attackMode: 'broadside', moduleCount: 4, moduleLabel: 'SHIELD GEN SHATTERED!', moduleHpScale: 1.55, coreHpScale: 1.18, outerRadius: 6.6, coreRadius: 3.4, archetype: 'leviathan' },
  { id: 2, name: 'CHRONOS GYRO-CORE', primaryColor: NEON.CRIMSON, secondaryColor: NEON.ACID, bannerCss: '#DC2626', attackMode: 'triple_gyro', moduleCount: 6, moduleLabel: 'GIMBAL NODE SHATTERED!', moduleHpScale: 1.1, coreHpScale: 1.12, outerRadius: 6.2, coreRadius: 3.0, archetype: 'gyro' },
  { id: 3, name: 'OBSIDIAN TRIDENT', primaryColor: NEON.ACID, secondaryColor: NEON.PURPLE, bannerCss: '#39FF14', attackMode: 'trident_lance', moduleCount: 3, moduleLabel: 'LANCE PRONG SEVERED!', moduleHpScale: 1.65, coreHpScale: 1.15, outerRadius: 6.4, coreRadius: 3.1, archetype: 'trident' },
  { id: 4, name: 'NEBULA HYDRA', primaryColor: NEON.PURPLE, secondaryColor: NEON.BLOOD, bannerCss: '#7C3AED', attackMode: 'hydra_arcs', moduleCount: 5, moduleLabel: 'HYDRA POD DESTROYED!', moduleHpScale: 1.2, coreHpScale: 1.1, outerRadius: 6.5, coreRadius: 3.0, archetype: 'hydra' },
  { id: 5, name: 'HYPERION MONOLITH', primaryColor: NEON.EMERALD, secondaryColor: NEON.CRIMSON, bannerCss: '#10B981', attackMode: 'monolith_prism', moduleCount: 4, moduleLabel: 'SHIELD PLATE CRACKED!', moduleHpScale: 1.45, coreHpScale: 1.2, outerRadius: 5.8, coreRadius: 2.9, archetype: 'monolith' },
  { id: 6, name: 'VORTEX CITADEL', primaryColor: NEON.CRIMSON, secondaryColor: NEON.EMERALD, bannerCss: '#DC2626', attackMode: 'citadel_flak', moduleCount: 8, moduleLabel: 'SATELLITE DOWN!', moduleHpScale: 0.95, coreHpScale: 1.15, outerRadius: 7.2, coreRadius: 3.2, archetype: 'citadel' },
  { id: 7, name: 'CRIMSON VALKYRIE', primaryColor: NEON.BLOOD, secondaryColor: NEON.PURPLE, bannerCss: '#FF2A4B', attackMode: 'valkyrie_dash', moduleCount: 4, moduleLabel: 'THRUSTER WING CRIPPLED!', moduleHpScale: 1.35, coreHpScale: 1.22, outerRadius: 6.0, coreRadius: 3.0, archetype: 'valkyrie' },
  { id: 8, name: 'SOLAR BASTION', primaryColor: NEON.CRIMSON, secondaryColor: NEON.PURPLE, bannerCss: '#DC2626', attackMode: 'solar_mortar', moduleCount: 6, moduleLabel: 'BASTION SHIELD DOWN!', moduleHpScale: 1.25, coreHpScale: 1.24, outerRadius: 6.4, coreRadius: 3.1, archetype: 'solar' },
  { id: 9, name: 'AETHER SERAPH', primaryColor: NEON.PURPLE, secondaryColor: NEON.ACID, bannerCss: '#7C3AED', attackMode: 'seraph_lattice', moduleCount: 6, moduleLabel: 'SERAPH WING SHATTERED!', moduleHpScale: 1.15, coreHpScale: 1.2, outerRadius: 6.8, coreRadius: 3.0, archetype: 'seraph' },
  { id: 10, name: 'ECLIPSE SINGULARITY', primaryColor: NEON.PURPLE, secondaryColor: NEON.BLOOD, bannerCss: '#9333EA', attackMode: 'eclipse_gravity', moduleCount: 4, moduleLabel: 'ANCHOR PYLON BROKEN!', moduleHpScale: 1.5, coreHpScale: 1.25, outerRadius: 6.3, coreRadius: 3.1, archetype: 'eclipse' },
  { id: 11, name: 'TITAN JUGGERNAUT', primaryColor: NEON.BLOOD, secondaryColor: NEON.EMERALD, bannerCss: '#FF2A4B', attackMode: 'juggernaut_ram', moduleCount: 4, moduleLabel: 'RAM PLATE BREACHED!', moduleHpScale: 1.6, coreHpScale: 1.3, outerRadius: 6.6, coreRadius: 3.3, archetype: 'juggernaut' },
  { id: 12, name: 'PRISM SOVEREIGN', primaryColor: NEON.ACID, secondaryColor: NEON.PURPLE, bannerCss: '#39FF14', attackMode: 'prism_arrays', moduleCount: 6, moduleLabel: 'PRISM SHARD BROKEN!', moduleHpScale: 1.2, coreHpScale: 1.25, outerRadius: 6.4, coreRadius: 3.1, archetype: 'prism' },
  { id: 13, name: 'STARFORGE COLOSSUS', primaryColor: NEON.CRIMSON, secondaryColor: NEON.BLOOD, bannerCss: '#DC2626', attackMode: 'foundry_molten', moduleCount: 4, moduleLabel: 'FURNACE VENTED!', moduleHpScale: 1.55, coreHpScale: 1.28, outerRadius: 6.8, coreRadius: 3.3, archetype: 'starforge' },
  { id: 14, name: 'VOID SCORPION', primaryColor: NEON.ACID, secondaryColor: NEON.PURPLE, bannerCss: '#39FF14', attackMode: 'scorpion_rapid', moduleCount: 5, moduleLabel: 'CLAW TURRET SEVERED!', moduleHpScale: 1.25, coreHpScale: 1.24, outerRadius: 6.5, coreRadius: 3.0, archetype: 'scorpion' },
  { id: 15, name: 'ASTRAL MANDALA', primaryColor: NEON.PURPLE, secondaryColor: NEON.EMERALD, bannerCss: '#7C3AED', attackMode: 'astral_bloom', moduleCount: 6, moduleLabel: 'STAR NODE SHATTERED!', moduleHpScale: 1.2, coreHpScale: 1.26, outerRadius: 6.8, coreRadius: 3.1, archetype: 'astral' },
  { id: 16, name: 'IRON PHALANX', primaryColor: NEON.EMERALD, secondaryColor: NEON.CRIMSON, bannerCss: '#10B981', attackMode: 'phalanx_drones', moduleCount: 6, moduleLabel: 'SHIELD DRONE DOWN!', moduleHpScale: 1.15, coreHpScale: 1.25, outerRadius: 6.9, coreRadius: 3.0, archetype: 'phalanx' },
  { id: 17, name: 'SUPERNOVA HERALD', primaryColor: NEON.BLOOD, secondaryColor: NEON.PURPLE, bannerCss: '#FF2A4B', attackMode: 'supernova_pulse', moduleCount: 4, moduleLabel: 'CORONA NODE DOWN!', moduleHpScale: 1.55, coreHpScale: 1.32, outerRadius: 6.4, coreRadius: 3.1, archetype: 'herald' },
  { id: 18, name: 'OMEGA NEXUS', primaryColor: NEON.ACID, secondaryColor: NEON.EMERALD, bannerCss: '#39FF14', attackMode: 'omega_cube', moduleCount: 12, moduleLabel: 'NEXUS TURRET OFFLINE!', moduleHpScale: 0.72, coreHpScale: 1.35, outerRadius: 6.4, coreRadius: 3.2, archetype: 'omega' },
  { id: 19, name: 'CELESTIAL HARBINGER', primaryColor: NEON.CRIMSON, secondaryColor: NEON.EMERALD, bannerCss: '#DC2626', attackMode: 'harbinger_spawn', moduleCount: 4, moduleLabel: 'BAY PYLON DESTROYED!', moduleHpScale: 1.5, coreHpScale: 1.3, outerRadius: 6.8, coreRadius: 3.2, archetype: 'harbinger' },
  { id: 20, name: 'ABYSSAL KRAKEN', primaryColor: NEON.PURPLE, secondaryColor: NEON.ACID, bannerCss: '#7C3AED', attackMode: 'kraken_sweep', moduleCount: 6, moduleLabel: 'WEAPON ARM SEVERED!', moduleHpScale: 1.3, coreHpScale: 1.32, outerRadius: 7.1, coreRadius: 3.1, archetype: 'kraken' },
  { id: 21, name: 'ZENITH AEGIS', primaryColor: NEON.EMERALD, secondaryColor: NEON.PURPLE, bannerCss: '#10B981', attackMode: 'zenith_shield', moduleCount: 3, moduleLabel: 'CHROMATIC SHIELD DOWN!', moduleHpScale: 1.9, coreHpScale: 1.35, outerRadius: 6.4, coreRadius: 3.1, archetype: 'zenith' },
  { id: 22, name: 'COSMIC CATALYST', primaryColor: NEON.BLOOD, secondaryColor: NEON.ACID, bannerCss: '#FF2A4B', attackMode: 'catalyst_pinwheel', moduleCount: 6, moduleLabel: 'BLADE POD SHATTERED!', moduleHpScale: 1.25, coreHpScale: 1.36, outerRadius: 6.8, coreRadius: 3.0, archetype: 'catalyst' },
  { id: 23, name: 'PROTOCOL ZERO', primaryColor: NEON.BLOOD, secondaryColor: NEON.PURPLE, bannerCss: '#FF2A4B', attackMode: 'protocol_zero', moduleCount: 8, moduleLabel: 'APEX MODULE DESTROYED!', moduleHpScale: 1.45, coreHpScale: 1.75, outerRadius: 7.8, coreRadius: 3.6, archetype: 'apex' },
] as const;

export interface BossRigInstance {
  group: THREE.Group;
  modules: THREE.Object3D[];
  turretHeads?: THREE.Group[];
  spinFast: THREE.Object3D[];
  spinCounter: THREE.Object3D[];
  core: THREE.Mesh;
  coreHalo?: THREE.Mesh;
  coreRays?: THREE.Group;
  engineGlows?: THREE.Mesh[];
  shieldSegments?: Array<{ mesh: THREE.Mesh; colorType: ShapeType }>;
}

const clampHullEI = (v: number): number => Math.min(0.4, Math.max(0.2, v));

// Fresh per-boss materials (safe for Boss.loadRig() tree disposal; zero shared-material corruption)
function matArmor(color: number, emissive: number, emissiveIntensity = 0.24): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity: clampHullEI(emissiveIntensity),
    metalness: 0.45,
    roughness: 0.35,
  });
}

function matTrim(color: number, emissiveIntensity = 0.36, opacity = 1): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: clampHullEI(emissiveIntensity),
    metalness: 0.4,
    roughness: 0.28,
    transparent: opacity < 1,
    opacity,
    side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
}

// Reserved strictly for small inner reactor cores, turret muzzle tips/sensors, and rear thruster nozzles
function matCore(color: number, emissiveIntensity = 0.85): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: Math.min(0.85, emissiveIntensity),
    metalness: 0.22,
    roughness: 0.16,
  });
}

function makeEdgesOverlay(geo: THREE.BufferGeometry, color: number, opacity = 0.44): THREE.LineSegments {
  return new THREE.LineSegments(
    new THREE.EdgesGeometry(geo, 28),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
}

function makeCoreRays(color: number, len = 7.4): THREE.Group {
  const rays = new THREE.Group();
  const rayGeo = new THREE.ConeGeometry(0.4, len, 6, 1, true);
  rayGeo.translate(0, len * 0.5, 0);
  const rayMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 8; i++) {
    const r = new THREE.Mesh(rayGeo, rayMat);
    r.rotation.z = (i / 8) * Math.PI * 2;
    r.rotation.x = i % 2 === 0 ? 0.26 : -0.26;
    rays.add(r);
  }
  rays.visible = false;
  return rays;
}

interface SegmentedRingOptions {
  blockW?: number;
  blockH?: number;
  blockD?: number;
  tiltX?: number;
  addFins?: boolean;
  finHeight?: number;
  addInnerRail?: boolean;
  edgeColor?: number;
}

/**
 * Replaces plain smooth TorusGeometry rings with articulated capital-ship rings:
 * 16–24 beveled armored blocks linked by recessed glowing energy conduits and optional cooling fins.
 */
function makeSegmentedRing(
  radius: number,
  segCount: number,
  hullA: THREE.Material,
  hullB: THREE.Material,
  trimMat: THREE.Material,
  conduitMat: THREE.Material,
  opts: SegmentedRingOptions = {},
): THREE.Group {
  const ring = new THREE.Group();
  const arcLen = (Math.PI * 2 * radius) / segCount;
  const blockW = opts.blockW ?? arcLen * 0.84;
  const blockH = opts.blockH ?? 0.68;
  const blockD = opts.blockD ?? 1.05;
  const blockGeo = new THREE.BoxGeometry(blockW, blockH, blockD);
  const capGeo = new THREE.BoxGeometry(blockW * 0.72, blockH * 0.34, blockD * 0.72);
  const conduitGeo = new THREE.BoxGeometry(arcLen * 1.06, blockH * 0.22, blockD * 0.38);
  const finGeo = new THREE.BoxGeometry(blockW * 0.22, opts.finHeight ?? 0.42, blockD * 0.85);
  const innerRailGeo = new THREE.BoxGeometry(arcLen * 0.92, blockH * 0.28, blockD * 0.28);

  for (let i = 0; i < segCount; i++) {
    const a = (i / segCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    pivot.rotation.y = -a + Math.PI / 2;

    const segMat = i % 2 === 0 ? hullA : hullB;
    const block = new THREE.Mesh(blockGeo, segMat);
    if (opts.edgeColor !== undefined && i % 2 === 0) {
      block.add(makeEdgesOverlay(blockGeo, opts.edgeColor, 0.32));
    }
    pivot.add(block);

    // Beveled raised armor cap plate
    const cap = new THREE.Mesh(capGeo, i % 3 === 0 ? hullB : hullA);
    cap.position.y = blockH * 0.56;
    pivot.add(cap);

    // Recessed glowing energy conduit linking adjacent blocks
    const conduit = new THREE.Mesh(conduitGeo, conduitMat);
    conduit.position.set(0, 0.02, blockD * 0.38);
    pivot.add(conduit);

    // Outer cooling radiator fins on alternating segments
    if (opts.addFins && i % 2 === 0) {
      const fin = new THREE.Mesh(finGeo, hullB);
      fin.position.set(0, 0, blockD * 0.78);
      fin.rotation.x = 0.22;
      const finTip = new THREE.Mesh(new THREE.BoxGeometry(blockW * 0.24, (opts.finHeight ?? 0.42) * 0.35, 0.14), trimMat);
      finTip.position.set(0, 0, blockD * 0.44);
      fin.add(finTip);
      pivot.add(fin);
    }

    if (opts.addInnerRail) {
      const rail = new THREE.Mesh(innerRailGeo, trimMat);
      rail.position.set(0, -blockH * 0.12, -blockD * 0.62);
      pivot.add(rail);
    }

    ring.add(pivot);
  }

  if (opts.tiltX) ring.rotation.x = opts.tiltX;
  return ring;
}

/**
 * Containment cage surrounding the central glowing reactor core (keeps core framed, never a bare floating ball).
 */
function makeReactorCage(
  radius: number,
  barCount: number,
  barH: number,
  hullMat: THREE.Material,
  trimMat: THREE.Material,
): THREE.Group {
  const cage = new THREE.Group();
  const barGeo = new THREE.BoxGeometry(0.24, barH, 0.34);
  for (let i = 0; i < barCount; i++) {
    const a = (i / barCount) * Math.PI * 2;
    const bar = new THREE.Mesh(barGeo, hullMat);
    bar.position.set(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    bar.rotation.y = -a + Math.PI / 2;
    bar.rotation.x = 0.12;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, barH * 0.68, 0.12), trimMat);
    strip.position.z = 0.18;
    bar.add(strip);
    cage.add(bar);
  }
  // Upper and lower retaining collars
  const collarSegs = Math.max(8, barCount * 2);
  const collarUpper = makeSegmentedRing(radius * 0.94, collarSegs, hullMat, hullMat, trimMat, trimMat, {
    blockH: 0.22,
    blockD: 0.3,
  });
  collarUpper.position.y = barH * 0.44;
  const collarLower = makeSegmentedRing(radius * 0.94, collarSegs, hullMat, hullMat, trimMat, trimMat, {
    blockH: 0.22,
    blockD: 0.3,
  });
  collarLower.position.y = -barH * 0.44;
  cage.add(collarUpper, collarLower);
  return cage;
}

/**
 * Articulated twin-barrel capital turret pod with dark metallic housing,
 * subtle trim conduits, and small 0.85 emissive sensor eye + muzzle tips.
 */
function makeTwinTurretPod(
  trimColor: number,
  hullColor: number,
  scale = 1.0,
  returnHead = false,
): { pod: THREE.Group; head: THREE.Group } {
  const pod = new THREE.Group();
  pod.scale.setScalar(scale);

  const hullMat = matArmor(hullColor, trimColor, 0.22);
  const darkMat = matArmor(0x18181b, trimColor, 0.2);
  const trimMat = matTrim(trimColor, 0.36);
  const tipMat = matCore(trimColor, 0.82);

  // Octagonal stepped plinth
  const plinthGeo = new THREE.CylinderGeometry(0.72, 0.94, 0.46, 8);
  const plinth = new THREE.Mesh(plinthGeo, darkMat);
  plinth.position.y = 0.23;
  plinth.add(makeEdgesOverlay(plinthGeo, trimColor, 0.36));
  pod.add(plinth);

  const head = new THREE.Group();
  head.position.y = 0.56;

  // Armored turret housing
  const bodyGeo = new THREE.BoxGeometry(0.96, 0.52, 1.08);
  const body = new THREE.Mesh(bodyGeo, hullMat);
  body.add(makeEdgesOverlay(bodyGeo, trimColor, 0.44));
  head.add(body);

  // Sloped upper hood
  const hoodGeo = new THREE.BoxGeometry(0.72, 0.22, 0.82);
  const hood = new THREE.Mesh(hoodGeo, darkMat);
  hood.position.set(0, 0.32, -0.06);
  head.add(hood);

  // Glowing side trim strips (capped 0.36)
  [-0.5, 0.5].forEach((sx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.82), trimMat);
    rail.position.set(sx, 0, -0.04);
    head.add(rail);
  });

  // Twin parallel heavy barrels with recoil collars + tiny glowing muzzle tips
  const brlGeo = new THREE.CylinderGeometry(0.1, 0.13, 1.38, 8).rotateX(Math.PI / 2);
  const colGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.24, 8).rotateX(Math.PI / 2);
  const muzzleGeo = new THREE.SphereGeometry(0.09, 8, 6);
  [-0.24, 0.24].forEach((bx) => {
    const brl = new THREE.Mesh(brlGeo, darkMat);
    brl.position.set(bx, 0.04, 0.94);
    const col = new THREE.Mesh(colGeo, trimMat);
    col.position.set(bx, 0.04, 0.56);
    const tip = new THREE.Mesh(muzzleGeo, tipMat);
    tip.position.set(bx, 0.04, 1.62);
    head.add(brl, col, tip);
  });

  // Small central optical sensor core (0.82 max)
  const sensor = new THREE.Mesh(new THREE.OctahedronGeometry(0.19, 0), tipMat);
  sensor.position.set(0, 0.45, 0.18);
  head.add(sensor);

  pod.add(head);
  void returnHead;
  return { pod, head };
}

/**
 * Rear thruster bank with armored engine cowls, 0.85 glowing inner nozzles, and soft translucent exhaust cones.
 */
function makeThrusterBank(
  positions: Array<[number, number, number]>,
  hullMat: THREE.Material,
  nozzleColor: number,
  scale = 1.0,
): { group: THREE.Group; plumes: THREE.Mesh[] } {
  const bank = new THREE.Group();
  const plumes: THREE.Mesh[] = [];
  const cowlGeo = new THREE.CylinderGeometry(0.5 * scale, 0.64 * scale, 0.95 * scale, 8).rotateX(Math.PI / 2);
  const nozzleGeo = new THREE.CylinderGeometry(0.36 * scale, 0.36 * scale, 0.22 * scale, 10).rotateX(Math.PI / 2);
  const plumeGeo = new THREE.ConeGeometry(0.34 * scale, 1.9 * scale, 8, 1, true).rotateX(-Math.PI / 2);
  const nozzleMat = matCore(nozzleColor, 0.85);
  const plumeMat = new THREE.MeshBasicMaterial({
    color: nozzleColor,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (const [x, y, z] of positions) {
    const cowl = new THREE.Mesh(cowlGeo, hullMat);
    cowl.position.set(x, y, z);
    const nozzle = new THREE.Mesh(nozzleGeo, nozzleMat);
    nozzle.position.set(x, y, z - 0.46 * scale);
    const plume = new THREE.Mesh(plumeGeo, plumeMat);
    plume.position.set(x, y, z - 1.38 * scale);
    bank.add(cowl, nozzle, plume);
    plumes.push(plume);
  }
  return { group: bank, plumes };
}

/**
 * Layered armored hull plate with recessed glowing trench strip and beveled dorsal ridge.
 */
function makeLayeredPlate(
  w: number,
  h: number,
  d: number,
  hullA: THREE.Material,
  hullB: THREE.Material,
  trimMat: THREE.Material,
  edgeColor: number,
): THREE.Group {
  const g = new THREE.Group();
  const baseGeo = new THREE.BoxGeometry(w, h, d);
  const base = new THREE.Mesh(baseGeo, hullA);
  base.add(makeEdgesOverlay(baseGeo, edgeColor, 0.38));
  g.add(base);

  const upperGeo = new THREE.BoxGeometry(w * 0.78, h * 0.42, d * 0.76);
  const upper = new THREE.Mesh(upperGeo, hullB);
  upper.position.y = h * 0.52;
  g.add(upper);

  const trench = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, h * 0.2, d * 0.14), trimMat);
  trench.position.set(0, h * 0.08, d * 0.44);
  g.add(trench);

  return g;
}

/**
 * Procedural 3D Boss Rig Factory for ALL 24 named capital bosses.
 * Bosses 0 & 1 reuse the bespoke THE ARCHITECT & ASPHODEL LEVIATHAN builders.
 * Bosses 2–23 construct intricate multi-part volumetric 3D capital dreadnoughts,
 * segmented ring fortresses, and bio-mechanical warships with strict emissive caps.
 */
export function buildBossRigById(id: number): BossRigInstance {
  const def = BOSS_ROSTER[id] ?? BOSS_ROSTER[0];
  if (def.archetype === 'architect') {
    const r = buildRingDreadnoughtMesh();
    return {
      group: r.group,
      modules: r.turrets,
      turretHeads: r.turretHeads,
      spinFast: [r.innerRing],
      spinCounter: [r.hullRing],
      core: r.core,
      coreHalo: r.coreHalo,
      coreRays: r.coreRays,
    };
  }
  if (def.archetype === 'leviathan') {
    const r = buildAsphodelLeviathanMesh();
    return {
      group: r.group,
      modules: r.generators,
      spinFast: [],
      spinCounter: [],
      core: r.core,
      coreHalo: r.coreHalo,
      coreRays: r.coreRays,
      engineGlows: r.engineGlows,
    };
  }

  const group = new THREE.Group();
  const modules: THREE.Object3D[] = [];
  const spinFast: THREE.Object3D[] = [];
  const spinCounter: THREE.Object3D[] = [];
  const turretHeads: THREE.Group[] = [];
  const engineGlows: THREE.Mesh[] = [];

  const pal = HULL_PALETTES[def.archetype];
  const p = def.primaryColor;
  const s = def.secondaryColor;

  const hullMain = matArmor(pal.base, p, 0.24);
  const hullAlt = matArmor(pal.alt, s, 0.26);
  const hullDark = matArmor(0x18181b, p, 0.2);
  const pTrim = matTrim(p, 0.36);
  const sTrim = matTrim(s, 0.34);

  // Small inner reactor core (ONLY element using 0.85 emissive) framed inside an armored containment cage
  const coreRadius = def.archetype === 'apex' ? 1.52 : 1.18;
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(coreRadius, 1),
    matCore(p, 0.85),
  );
  group.add(core);

  const coreCage = makeReactorCage(coreRadius * 1.42, 6, coreRadius * 2.15, hullDark, sTrim);
  group.add(coreCage);
  spinFast.push(coreCage);

  const coreHalo = new THREE.Mesh(
    new THREE.TorusGeometry(coreRadius * 1.62, 0.11, 8, 28),
    sTrim,
  );
  coreHalo.rotation.x = Math.PI * 0.44;
  group.add(coreHalo);

  const coreRays = makeCoreRays(p, def.archetype === 'apex' ? 10.2 : 7.6);
  group.add(coreRays);

  let shieldSegments: Array<{ mesh: THREE.Mesh; colorType: ShapeType }> | undefined;

  switch (def.archetype) {
    case 'gyro': {
      // Triple-axis segmented golden gimbal rings with cooling fins and 6 rotating turrets
      const rA = makeSegmentedRing(4.95, 20, hullMain, hullAlt, pTrim, sTrim, {
        blockH: 0.82,
        blockD: 1.18,
        addFins: true,
        finHeight: 0.54,
        addInnerRail: true,
        edgeColor: p,
      });
      const rB = makeSegmentedRing(3.75, 16, hullAlt, hullDark, sTrim, pTrim, {
        blockH: 0.56,
        blockD: 0.78,
        tiltX: Math.PI * 0.44,
        addFins: true,
        finHeight: 0.32,
      });
      const rC = makeSegmentedRing(2.68, 12, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.42,
        blockD: 0.58,
        tiltX: Math.PI * 0.25,
      });
      rC.rotation.y = Math.PI * 0.5;
      group.add(rA, rB, rC);
      spinCounter.push(rA);
      spinFast.push(rB, rC);

      // Radial structural struts on outer gimbal
      const spokeGeo = new THREE.BoxGeometry(0.42, 0.38, 1.45);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const spoke = new THREE.Mesh(spokeGeo, hullDark);
        spoke.position.set(Math.cos(a) * 4.15, -0.1, Math.sin(a) * 4.15);
        spoke.rotation.y = -a + Math.PI / 2;
        rA.add(spoke);

        const { pod, head } = makeTwinTurretPod(i % 2 === 0 ? p : s, pal.base, 0.86, true);
        pod.position.set(Math.cos(a) * 4.95, 0.46, Math.sin(a) * 4.95);
        pod.rotation.y = -a + Math.PI / 2;
        rA.add(pod);
        modules.push(pod);
        turretHeads.push(head);
      }
      break;
    }

    case 'trident': {
      // Three-pronged obsidian siege dreadnought with dorsal spine, broadside fins, thruster bank & 3 lance turrets
      const bridge = makeLayeredPlate(8.8, 1.25, 3.3, hullMain, hullAlt, pTrim, p);
      bridge.position.set(0, 0.1, -2.0);
      group.add(bridge);

      const spine = makeLayeredPlate(2.4, 1.1, 6.2, hullAlt, hullDark, sTrim, s);
      spine.position.set(0, 0.65, -0.8);
      group.add(spine);

      // Wing shoulder armor cheeks
      [-1, 1].forEach((side) => {
        const cheek = makeLayeredPlate(2.8, 0.78, 3.8, hullMain, hullDark, pTrim, p);
        cheek.position.set(side * 4.4, -0.05, -0.8);
        cheek.rotation.y = side * -0.28;
        group.add(cheek);
      });

      [-3.45, 0, 3.45].forEach((ox, idx) => {
        const len = idx === 1 ? 7.2 : 8.8;
        const prong = makeLayeredPlate(1.55, 0.92, len, hullMain, hullDark, idx === 1 ? sTrim : pTrim, idx === 1 ? s : p);
        prong.position.set(ox, 0.1, idx === 1 ? 1.8 : 2.5);
        // Side radiator blades on each prong
        [-1, 1].forEach((side) => {
          const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, len * 0.62), hullAlt);
          blade.position.set(side * 0.92, -0.1, 0.3);
          prong.add(blade);
        });
        // Armored rail-lance prow spearhead
        const tipGeo = new THREE.ConeGeometry(0.92, 2.6, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
        const tip = new THREE.Mesh(tipGeo, hullAlt);
        tip.position.set(0, 0, len * 0.5 + 1.25);
        tip.add(makeEdgesOverlay(tipGeo, idx === 1 ? s : p, 0.52));
        const lanceCore = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, len * 0.72), idx === 1 ? sTrim : pTrim);
        lanceCore.position.set(0, 0.52, 0.2);
        prong.add(tip, lanceCore);
        group.add(prong);

        const { pod } = makeTwinTurretPod(idx === 1 ? s : p, pal.base, 0.92);
        pod.position.set(ox, 0.58, idx === 1 ? 2.5 : 3.3);
        group.add(pod);
        modules.push(pod);
      });

      const thrusters = makeThrusterBank(
        [[-3.2, 0.05, -4.1], [-1.3, 0.15, -4.2], [1.3, 0.15, -4.2], [3.2, 0.05, -4.1]],
        hullDark,
        p,
        1.05,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'hydra': {
      // Bio-mechanical octagonal citadel hub with 5 jointed armored gun arms & dorsal cooling ribs
      const hubGeo = new THREE.CylinderGeometry(2.75, 3.35, 1.35, 10);
      const hub = new THREE.Mesh(hubGeo, hullAlt);
      hub.add(makeEdgesOverlay(hubGeo, p, 0.48));
      group.add(hub);

      const collar = makeSegmentedRing(3.25, 16, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.42,
        blockD: 0.52,
      });
      collar.position.y = 0.2;
      group.add(collar);

      const ring = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const armPivot = new THREE.Group();
        armPivot.rotation.y = -a + Math.PI / 2;

        // Articulated double-segment armored neck
        const seg1 = makeLayeredPlate(1.02, 0.62, 2.35, hullMain, hullDark, pTrim, p);
        seg1.position.set(0, 0.05, 3.1);
        const seg2 = makeLayeredPlate(0.84, 0.56, 2.0, hullAlt, hullDark, sTrim, s);
        seg2.position.set(0.18, 0.18, 4.65);
        seg2.rotation.y = 0.18;
        // Cooling dorsal fins along neck
        const rib = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 2.1), hullAlt);
        rib.position.set(0, 0.44, 3.15);
        armPivot.add(seg1, seg2, rib);

        const col = [NEON.CRIMSON, NEON.ACID, NEON.PURPLE][i % 3];
        const { pod, head } = makeTwinTurretPod(col, pal.base, 0.94, true);
        pod.position.set(0.32, 0.34, 5.45);
        armPivot.add(pod);
        ring.add(armPivot);
        modules.push(pod);
        turretHeads.push(head);
      }
      group.add(ring);
      spinCounter.push(ring);
      break;
    }

    case 'monolith': {
      // Stepped armored obelisk fortress with glowing trenches & 4 orbiting shield-wall bastions
      const tierBaseGeo = new THREE.CylinderGeometry(3.2, 3.85, 1.15, 8);
      const tierBase = new THREE.Mesh(tierBaseGeo, hullMain);
      tierBase.position.y = -0.6;
      tierBase.add(makeEdgesOverlay(tierBaseGeo, p, 0.46));
      group.add(tierBase);

      const spireGeo = new THREE.OctahedronGeometry(2.35, 0);
      const spire = new THREE.Mesh(spireGeo, hullAlt);
      spire.scale.set(0.95, 1.72, 0.95);
      spire.add(makeEdgesOverlay(spireGeo, p, 0.52));
      const spireRing = makeSegmentedRing(2.95, 16, hullDark, hullMain, pTrim, sTrim, {
        blockH: 0.38,
        blockD: 0.48,
        addFins: true,
        finHeight: 0.28,
      });
      group.add(spire, spireRing);
      spinFast.push(spire);

      const shieldRing = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const bastion = new THREE.Group();
        bastion.position.set(Math.cos(a) * 4.75, 0.15, Math.sin(a) * 4.75);
        bastion.rotation.y = -a + Math.PI / 2;

        const wall = makeLayeredPlate(3.35, 1.85, 0.62, hullMain, hullAlt, i % 2 === 0 ? pTrim : sTrim, i % 2 === 0 ? p : s);
        bastion.add(wall);
        // Side buttresses & mini bastion turret
        [-1.35, 1.35].forEach((bx) => {
          const butt = new THREE.Mesh(new THREE.BoxGeometry(0.44, 2.05, 0.84), hullDark);
          butt.position.set(bx, 0, 0.18);
          bastion.add(butt);
        });
        const sensor = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.14), matCore(i % 2 === 0 ? p : s, 0.8));
        sensor.position.set(0, 0.42, 0.36);
        bastion.add(sensor);

        shieldRing.add(bastion);
        modules.push(bastion);
      }
      group.add(shieldRing);
      spinCounter.push(shieldRing);
      break;
    }

    case 'citadel': {
      // Heavy octagonal citadel fortress with 16-block segmented ring & 8 flak turret satellites
      const fortGeo = new THREE.CylinderGeometry(3.45, 4.15, 1.35, 8);
      const fort = new THREE.Mesh(fortGeo, hullMain);
      fort.add(makeEdgesOverlay(fortGeo, p, 0.45));
      group.add(fort);

      const upperDeck = makeLayeredPlate(4.6, 0.72, 4.6, hullAlt, hullDark, pTrim, s);
      upperDeck.position.y = 0.92;
      upperDeck.rotation.y = Math.PI / 4;
      group.add(upperDeck);

      const outerRing = makeSegmentedRing(5.85, 16, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.72,
        blockD: 1.05,
        addFins: true,
        finHeight: 0.42,
        edgeColor: p,
      });

      const satRing = new THREE.Group();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 1.9), hullDark);
        spoke.position.set(Math.cos(a) * 4.8, 0, Math.sin(a) * 4.8);
        spoke.rotation.y = -a + Math.PI / 2;
        satRing.add(spoke);

        const { pod, head } = makeTwinTurretPod(i % 2 === 0 ? NEON.CRIMSON : NEON.EMERALD, pal.base, 0.84, true);
        pod.position.set(Math.cos(a) * 6.0, 0.34, Math.sin(a) * 6.0);
        pod.rotation.y = -a + Math.PI / 2;
        satRing.add(pod);
        modules.push(pod);
        turretHeads.push(head);
      }
      group.add(outerRing, satRing);
      spinCounter.push(satRing);
      spinFast.push(outerRing);
      break;
    }

    case 'valkyrie': {
      // Swept-wing crimson stealth dreadnought with dorsal spine, leading conduits & rear thruster bank
      const fuseGeo = new THREE.ConeGeometry(2.05, 9.2, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
      fuseGeo.scale(1.18, 0.52, 1.0);
      const fuse = new THREE.Mesh(fuseGeo, hullMain);
      fuse.add(makeEdgesOverlay(fuseGeo, s, 0.5));
      group.add(fuse);

      const dorsal = makeLayeredPlate(1.65, 0.72, 6.4, hullAlt, hullDark, pTrim, p);
      dorsal.position.set(0, 0.62, -0.6);
      group.add(dorsal);

      [-1, 1].forEach((side) => {
        const wingMain = makeLayeredPlate(5.8, 0.46, 2.75, hullMain, hullAlt, pTrim, p);
        wingMain.position.set(side * 3.35, 0.08, -0.75);
        wingMain.rotation.y = side * -0.44;
        group.add(wingMain);

        // Swept forward canard blades
        const canard = makeLayeredPlate(2.6, 0.32, 1.15, hullAlt, hullDark, sTrim, s);
        canard.position.set(side * 2.15, 0.02, 2.3);
        canard.rotation.y = side * -0.52;
        group.add(canard);

        // Wingtip vertical stabilizer fin
        const stab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.15, 2.1), hullDark);
        stab.position.set(side * 5.75, 0.45, -2.05);
        stab.rotation.z = side * -0.22;
        group.add(stab);

        const { pod: p1 } = makeTwinTurretPod(p, pal.base, 0.8);
        p1.position.set(side * 3.1, 0.38, -0.35);
        const { pod: p2 } = makeTwinTurretPod(s, pal.alt, 0.76);
        p2.position.set(side * 5.15, 0.32, -1.75);
        group.add(p1, p2);
        modules.push(p1, p2);
      });

      const thrusters = makeThrusterBank(
        [[-2.2, 0.08, -3.5], [-0.85, 0.12, -3.9], [0.85, 0.12, -3.9], [2.2, 0.08, -3.5]],
        hullDark,
        s,
        0.95,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'solar': {
      // Heavy layered hexagonal royal-bronze fortress with glowing amber trenches & 6 beveled siege shields
      const hexGeo = new THREE.CylinderGeometry(3.85, 4.45, 1.5, 6);
      const hex = new THREE.Mesh(hexGeo, hullMain);
      hex.add(makeEdgesOverlay(hexGeo, p, 0.48));
      group.add(hex);

      const innerRing = makeSegmentedRing(3.95, 18, hullAlt, hullDark, pTrim, sTrim, {
        blockH: 0.48,
        blockD: 0.56,
        addFins: true,
        finHeight: 0.28,
      });
      innerRing.position.y = 0.52;
      group.add(innerRing);

      const shieldRing = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const shPivot = new THREE.Group();
        shPivot.position.set(Math.cos(a) * 5.25, 0.18, Math.sin(a) * 5.25);
        shPivot.rotation.y = -a + Math.PI / 2;

        const wall = makeLayeredPlate(2.85, 1.38, 0.72, hullMain, hullAlt, pTrim, p);
        shPivot.add(wall);
        const coreBar = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.22, 0.16), matCore(p, 0.78));
        coreBar.position.set(0, 0, 0.42);
        shPivot.add(coreBar);
        // Connecting support arm
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 1.2), hullDark);
        strut.position.set(0, -0.1, -0.78);
        shPivot.add(strut);

        shieldRing.add(shPivot);
        modules.push(shPivot);
      }
      group.add(shieldRing);
      spinCounter.push(shieldRing);
      break;
    }

    case 'seraph': {
      // Symmetrical 6-winged multi-segment armored mecha-cruiser with glowing wing veins
      const spine = makeLayeredPlate(2.3, 1.15, 7.8, hullMain, hullAlt, pTrim, p);
      group.add(spine);
      const prowGeo = new THREE.ConeGeometry(1.15, 2.4, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
      const prow = new THREE.Mesh(prowGeo, hullAlt);
      prow.position.set(0, 0, 4.95);
      prow.add(makeEdgesOverlay(prowGeo, p, 0.48));
      group.add(prow);

      for (let tier = 0; tier < 3; tier++) {
        [-1, 1].forEach((side) => {
          const wingGroup = new THREE.Group();
          wingGroup.position.set(side * (3.1 + tier * 0.42), 0.22 + (tier - 1) * 0.16, 1.85 - tier * 1.9);
          wingGroup.rotation.y = side * (-0.18 - tier * 0.16);

          const blade = makeLayeredPlate(5.1, 0.36, 1.32, hullMain, hullAlt, tier % 2 === 0 ? pTrim : sTrim, p);
          wingGroup.add(blade);
          const vein = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 0.18), matCore(tier % 2 === 0 ? p : s, 0.72));
          vein.position.y = 0.26;
          wingGroup.add(vein);
          const tipGeo = new THREE.OctahedronGeometry(0.42, 0);
          const tipPod = new THREE.Mesh(tipGeo, hullDark);
          tipPod.position.set(side * 2.65, 0, 0);
          tipPod.add(makeEdgesOverlay(tipGeo, p, 0.5));
          wingGroup.add(tipPod);

          group.add(wingGroup);
          modules.push(wingGroup);
        });
      }

      const thrusters = makeThrusterBank(
        [[-0.85, 0.05, -4.1], [0, 0.15, -4.2], [0.85, 0.05, -4.1]],
        hullDark,
        p,
        0.95,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'eclipse': {
      // Dark obsidian segmented ring-ship housing a black hole singularity core
      core.material = new THREE.MeshStandardMaterial({
        color: 0x05000d,
        emissive: 0x1e003d,
        emissiveIntensity: 0.32,
        metalness: 0.15,
        roughness: 0.88,
      });
      core.scale.setScalar(1.32);

      const eRing = makeSegmentedRing(4.95, 20, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.96,
        blockD: 1.28,
        addFins: true,
        finHeight: 0.52,
        addInnerRail: true,
        edgeColor: p,
      });
      group.add(eRing);

      const photon = makeSegmentedRing(2.45, 16, hullAlt, hullDark, sTrim, pTrim, {
        blockH: 0.22,
        blockD: 0.32,
      });
      group.add(photon);
      spinFast.push(photon);

      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.42, 2.3), hullDark);
        pylon.position.set(Math.cos(a) * 3.75, 0.1, Math.sin(a) * 3.75);
        pylon.rotation.y = -a + Math.PI / 2;
        eRing.add(pylon);

        const { pod, head } = makeTwinTurretPod(i % 2 === 0 ? p : s, pal.base, 0.98, true);
        pod.position.set(Math.cos(a) * 4.95, 0.52, Math.sin(a) * 4.95);
        pod.rotation.y = -a + Math.PI / 2;
        eRing.add(pod);
        modules.push(pod);
        turretHeads.push(head);
      }
      spinCounter.push(eRing);
      break;
    }

    case 'juggernaut': {
      // Twin-hulled heavy siege battering ram with sloped prow teeth, broadside cannons & 4 heavy turrets
      const deck = makeLayeredPlate(7.0, 0.88, 4.0, hullDark, hullMain, pTrim, p);
      group.add(deck);

      [-2.9, 2.9].forEach((ox) => {
        const h = makeLayeredPlate(2.7, 1.45, 7.8, hullMain, hullDark, sTrim, s);
        h.position.set(ox, 0.12, 0);
        group.add(h);

        // Broadside cannon batteries along outer flanks
        [-2.0, 0, 2.0].forEach((bz) => {
          const side = ox > 0 ? 1 : -1;
          const bBrl = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.18, 1.15, 6).rotateZ(Math.PI / 2),
            hullAlt,
          );
          bBrl.position.set(ox + side * 1.68, 0.15, bz);
          group.add(bBrl);
        });

        // Armored ramming prow with sloped teeth
        const ram = makeLayeredPlate(3.2, 1.25, 1.7, hullAlt, hullDark, pTrim, p);
        ram.position.set(ox, 0.12, 4.35);
        [-0.9, 0, 0.9].forEach((tx) => {
          const toothGeo = new THREE.ConeGeometry(0.42, 1.35, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4);
          const tooth = new THREE.Mesh(toothGeo, hullAlt);
          tooth.position.set(tx, -0.08, 1.38);
          tooth.add(makeEdgesOverlay(toothGeo, p, 0.5));
          ram.add(tooth);
        });
        group.add(ram);

        const { pod: p1 } = makeTwinTurretPod(p, pal.alt, 0.94);
        p1.position.set(ox, 0.9, 2.05);
        const { pod: p2 } = makeTwinTurretPod(s, pal.base, 0.94);
        p2.position.set(ox, 0.9, -1.85);
        group.add(p1, p2);
        modules.push(p1, p2);
      });

      const thrusters = makeThrusterBank(
        [[-3.6, 0.08, -4.2], [-2.1, 0.08, -4.2], [2.1, 0.08, -4.2], [3.6, 0.08, -4.2]],
        hullDark,
        p,
        1.1,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'prism': {
      // Armored prism crystal fortress with 6 turret bastions and orbiting shield plates
      const octGeo = new THREE.OctahedronGeometry(2.85, 0);
      const oct = new THREE.Mesh(octGeo, hullMain);
      oct.add(makeEdgesOverlay(octGeo, NEON.ACID, 0.56));
      group.add(oct);

      const prismRing = makeSegmentedRing(3.45, 18, hullAlt, hullDark, pTrim, sTrim, {
        blockH: 0.44,
        blockD: 0.58,
      });
      group.add(prismRing);
      spinFast.push(oct);

      const arr = new THREE.Group();
      const colors = [NEON.CRIMSON, NEON.ACID, NEON.PURPLE];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const col = colors[i % 3];
        const bastion = new THREE.Group();
        bastion.position.set(Math.cos(a) * 5.1, 0.15, Math.sin(a) * 5.1);
        bastion.rotation.y = -a + Math.PI / 2;

        const plate = makeLayeredPlate(1.7, 0.95, 1.35, hullMain, hullAlt, matTrim(col, 0.36), col);
        bastion.add(plate);
        const shardGeo = new THREE.ConeGeometry(0.58, 2.15, 4).rotateX(Math.PI / 2);
        const shard = new THREE.Mesh(shardGeo, hullAlt);
        shard.position.set(0, 0.12, 1.45);
        shard.add(makeEdgesOverlay(shardGeo, col, 0.58));
        const shardCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), matCore(col, 0.82));
        shardCore.position.set(0, 0.56, 0.15);
        bastion.add(shard, shardCore);

        arr.add(bastion);
        modules.push(bastion);
      }
      group.add(arr);
      spinCounter.push(arr);
      break;
    }

    case 'starforge': {
      // Heavy industrial foundry chassis with armored gantry ribs, 4 caged molten furnaces & thruster bank
      const frame = makeLayeredPlate(7.4, 1.35, 6.4, hullMain, hullDark, pTrim, p);
      group.add(frame);

      // Gantry overhead cooling arches
      [-1.8, 1.8].forEach((gz) => {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(7.9, 0.36, 0.62), hullAlt);
        rib.position.set(0, 1.05, gz);
        group.add(rib);
      });

      [[-3.25, 2.45], [3.25, 2.45], [-3.25, -2.45], [3.25, -2.45]].forEach(([fx, fz]) => {
        const furn = new THREE.Group();
        furn.position.set(fx, 0.65, fz);
        const cowlGeo = new THREE.CylinderGeometry(1.12, 1.42, 1.45, 8);
        const cowl = new THREE.Mesh(cowlGeo, hullAlt);
        cowl.add(makeEdgesOverlay(cowlGeo, p, 0.45));
        furn.add(cowl);
        // Caged furnace bars around recessed molten core
        const cage = makeReactorCage(0.95, 6, 1.35, hullDark, pTrim);
        cage.position.y = 0.72;
        const glow = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), matCore(p, 0.84));
        glow.position.y = 0.7;
        furn.add(cage, glow);
        group.add(furn);
        modules.push(furn);
      });

      const thrusters = makeThrusterBank(
        [[-2.2, -0.05, -3.55], [0, -0.05, -3.65], [2.2, -0.05, -3.55]],
        hullDark,
        p,
        1.1,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'scorpion': {
      // Bio-mechanical armored scorpion dreadnought with dual articulated pincer claws & raised tail spine
      const body = makeLayeredPlate(3.6, 1.25, 5.0, hullMain, hullAlt, pTrim, p);
      group.add(body);

      [-1, 1].forEach((side) => {
        const claw1 = makeLayeredPlate(1.5, 0.88, 3.85, hullMain, hullDark, pTrim, p);
        claw1.position.set(side * 3.15, 0.14, 2.05);
        claw1.rotation.y = side * -0.4;
        const claw2 = makeLayeredPlate(1.15, 0.82, 3.65, hullAlt, hullDark, sTrim, s);
        claw2.position.set(side * 3.95, 0.16, 4.65);
        claw2.rotation.y = side * 0.45;
        group.add(claw1, claw2);

        const { pod } = makeTwinTurretPod(p, pal.base, 0.86);
        pod.position.set(side * 3.65, 0.62, 4.45);
        group.add(pod);
        modules.push(pod);
      });

      // Articulated raised armored tail spine segments + 3 mounted turrets
      [-2.15, -3.85, -5.5].forEach((tz, i) => {
        const seg = makeLayeredPlate(1.8 - i * 0.25, 0.62, 1.55, hullAlt, hullDark, sTrim, s);
        seg.position.set(0, 0.35 + i * 0.42, tz);
        group.add(seg);
        const { pod } = makeTwinTurretPod(i === 2 ? s : p, pal.alt, 0.74 + i * 0.1);
        pod.position.set(0, 0.7 + i * 0.44, tz);
        group.add(pod);
        modules.push(pod);
      });

      const thrusters = makeThrusterBank([[-1.1, 0, -2.75], [1.1, 0, -2.75]], hullDark, s, 0.9);
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);
      break;
    }

    case 'astral': {
      // 12-point layered armored mandala fortress with glowing trenches & 6 outer star bastions
      const sA = makeLayeredPlate(6.8, 0.88, 6.8, hullMain, hullDark, pTrim, p);
      const sB = makeLayeredPlate(6.8, 0.88, 6.8, hullAlt, hullDark, sTrim, s);
      sB.rotation.y = Math.PI / 4;
      const sC = makeLayeredPlate(5.0, 1.08, 5.0, hullMain, hullAlt, pTrim, p);
      sC.rotation.y = Math.PI / 8;
      group.add(sA, sB, sC);
      spinCounter.push(sA, sB);
      spinFast.push(sC);

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const { pod, head } = makeTwinTurretPod(i % 2 === 0 ? p : s, pal.base, 0.88, true);
        pod.position.set(Math.cos(a) * 5.7, 0.46, Math.sin(a) * 5.7);
        pod.rotation.y = -a + Math.PI / 2;
        sA.add(pod);
        modules.push(pod);
        turretHeads.push(head);
      }
      break;
    }

    case 'phalanx': {
      // Hexagonal command flagship + segmented command ring + 6 armored shield-wall drone barges
      const hullGeo = new THREE.CylinderGeometry(2.65, 3.35, 1.4, 6);
      const hull = new THREE.Mesh(hullGeo, hullMain);
      hull.add(makeEdgesOverlay(hullGeo, p, 0.48));
      group.add(hull);

      const cmdRing = makeSegmentedRing(3.95, 16, hullAlt, hullDark, pTrim, sTrim, {
        blockH: 0.44,
        blockD: 0.54,
      });
      group.add(cmdRing);

      const droneRing = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const drone = new THREE.Group();
        drone.position.set(Math.cos(a) * 5.85, 0.16, Math.sin(a) * 5.85);
        const body = makeLayeredPlate(1.9, 1.05, 1.35, hullAlt, hullDark, i % 2 === 0 ? pTrim : sTrim, p);
        drone.add(body);
        const frontFace = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.24, 0.16), matCore(i % 2 === 0 ? p : s, 0.78));
        frontFace.position.set(0, 0, 0.72);
        drone.add(frontFace);
        drone.rotation.y = -a + Math.PI / 2;
        droneRing.add(drone);
        modules.push(drone);
      }
      group.add(droneRing);
      spinCounter.push(droneRing);
      break;
    }

    case 'herald': {
      // Stepped solar corona disc + 16-block segmented corona ring + radiator fins + 4 corner bastions
      const discGeo = new THREE.CylinderGeometry(3.35, 3.85, 1.15, 16);
      const disc = new THREE.Mesh(discGeo, hullMain);
      disc.add(makeEdgesOverlay(discGeo, p, 0.45));
      group.add(disc);

      const corona = makeSegmentedRing(4.8, 16, hullAlt, hullDark, sTrim, pTrim, {
        blockH: 0.62,
        blockD: 0.92,
        addFins: true,
        finHeight: 0.58,
        edgeColor: s,
      });
      group.add(corona);
      spinFast.push(corona);

      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const { pod } = makeTwinTurretPod(i % 2 === 0 ? NEON.BLOOD : NEON.PURPLE, pal.base, 0.96);
        pod.position.set(Math.cos(a) * 5.05, 0.44, Math.sin(a) * 5.05);
        pod.rotation.y = -a + Math.PI / 2;
        group.add(pod);
        modules.push(pod);
      }
      break;
    }

    case 'omega': {
      // Layered borg hyper-cube fortress with recessed glowing cross-trenches, armored ribs & 12 edge turrets
      const cubeGeo = new THREE.BoxGeometry(5.15, 4.1, 5.15);
      const cube = new THREE.Mesh(cubeGeo, hullMain);
      cube.add(makeEdgesOverlay(cubeGeo, p, 0.54));
      group.add(cube);

      // Armor bevel ribs around cube faces
      [-1.7, 0, 1.7].forEach((off) => {
        const ribA = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.34, 0.46), hullDark);
        ribA.position.set(0, off, 0);
        const ribB = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 5.4), hullDark);
        ribB.position.set(0, off, 0);
        group.add(ribA, ribB);
      });

      const trenchX = new THREE.Mesh(new THREE.BoxGeometry(5.42, 0.42, 0.58), pTrim);
      const trenchZ = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.42, 5.42), sTrim);
      const trenchY = new THREE.Mesh(new THREE.BoxGeometry(5.42, 4.3, 0.48), pTrim);
      group.add(trenchX, trenchZ, trenchY);

      let idx = 0;
      for (const cx of [-2.82, 2.82]) {
        for (const cz of [-2.82, 2.82]) {
          for (const cy of [-1.25, 0.55, 2.05]) {
            if (idx >= 12) break;
            const node = new THREE.Group();
            node.position.set(cx, cy, cz);
            const tGeo = new THREE.BoxGeometry(0.76, 0.72, 0.76);
            const tMesh = new THREE.Mesh(tGeo, hullAlt);
            tMesh.add(makeEdgesOverlay(tGeo, idx % 2 === 0 ? p : s, 0.52));
            const tCore = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.84), matCore(idx % 2 === 0 ? p : s, 0.8));
            node.add(tMesh, tCore);
            group.add(node);
            modules.push(node);
            idx++;
          }
        }
      }
      break;
    }

    case 'harbinger': {
      // Twin segmented halo carrier rings with fighter bay sponsons & thruster pods
      const ringA = makeSegmentedRing(5.05, 20, hullMain, hullAlt, pTrim, sTrim, {
        blockH: 0.88,
        blockD: 1.18,
        addFins: true,
        finHeight: 0.48,
        edgeColor: p,
      });
      const ringB = makeSegmentedRing(3.35, 16, hullAlt, hullDark, sTrim, pTrim, {
        blockH: 0.54,
        blockD: 0.72,
        tiltX: Math.PI / 3,
      });
      group.add(ringA, ringB);
      spinCounter.push(ringA);
      spinFast.push(ringB);

      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const bay = new THREE.Group();
        bay.position.set(Math.cos(a) * 5.25, 0.25, Math.sin(a) * 5.25);
        bay.rotation.y = -a + Math.PI / 2;

        const hangar = makeLayeredPlate(2.15, 0.92, 2.25, hullMain, hullDark, pTrim, p);
        bay.add(hangar);
        const { pod } = makeTwinTurretPod(i % 2 === 0 ? p : s, pal.base, 0.82);
        pod.position.y = 0.54;
        bay.add(pod);
        ringA.add(bay);
        modules.push(bay);
      }
      break;
    }

    case 'kraken': {
      // Layered armored mantle carapace + dorsal ridges + 6 articulated 3-segment sweeping weapon arms
      const mantleGeo = new THREE.SphereGeometry(2.45, 14, 10);
      const mantle = new THREE.Mesh(mantleGeo, hullAlt);
      mantle.scale.set(1.0, 0.68, 1.38);
      mantle.add(makeEdgesOverlay(mantleGeo, p, 0.42));
      group.add(mantle);

      const ridgeRing = makeSegmentedRing(2.85, 12, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.52,
        blockD: 0.62,
      });
      group.add(ridgeRing);

      const armGroup = new THREE.Group();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const pivot = new THREE.Group();
        pivot.rotation.y = a;
        const seg1 = makeLayeredPlate(0.95, 0.58, 2.5, hullMain, hullDark, pTrim, p);
        seg1.position.set(0, 0.08, 3.3);
        const seg2 = makeLayeredPlate(0.76, 0.5, 2.35, hullAlt, hullDark, sTrim, s);
        seg2.position.set(0.45, 0.12, 5.15);
        seg2.rotation.y = 0.42;
        const seg3 = makeLayeredPlate(0.56, 0.42, 1.5, hullDark, hullAlt, i % 2 === 0 ? pTrim : sTrim, p);
        seg3.position.set(1.15, 0.18, 6.45);
        seg3.rotation.y = 0.72;
        const claw = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), matCore(i % 2 === 0 ? p : s, 0.82));
        claw.position.set(1.62, 0.22, 7.1);
        pivot.add(seg1, seg2, seg3, claw);
        armGroup.add(pivot);
        modules.push(pivot);
      }
      group.add(armGroup);
      spinCounter.push(armGroup);
      break;
    }

    case 'zenith': {
      // Stepped hex fortress + armored rim + 3 framed tri-color shield-wall arcs (preserving shieldSegments!)
      const coreHullGeo = new THREE.CylinderGeometry(2.85, 3.35, 1.55, 6);
      const coreHull = new THREE.Mesh(coreHullGeo, hullMain);
      coreHull.add(makeEdgesOverlay(coreHullGeo, p, 0.48));
      group.add(coreHull);

      const rim = makeSegmentedRing(3.55, 18, hullAlt, hullDark, pTrim, sTrim, {
        blockH: 0.48,
        blockD: 0.54,
      });
      group.add(rim);

      const shGroup = new THREE.Group();
      shieldSegments = [];
      const cols: Array<{ hex: number; shape: ShapeType }> = [
        // Functional chromatic shield arcs matched by player weapon colors (hull itself is strictly hostile)
        { hex: 0x00d8ff, shape: ShapeType.TRIANGLE },
        { hex: 0xf59e0b, shape: ShapeType.SQUARE },
        { hex: 0xec4899, shape: ShapeType.CIRCLE },
      ];
      cols.forEach((c, i) => {
        const a0 = (i / 3) * Math.PI * 2;
        const arcLen = (Math.PI * 2) / 3 - 0.22;
        const arcGeo = new THREE.CylinderGeometry(5.1, 5.1, 2.2, 20, 1, true, a0, arcLen);
        const mesh = new THREE.Mesh(arcGeo, matTrim(c.hex, 0.38, 0.58));
        shGroup.add(mesh);

        // Metallic armor edge frame struts bordering each color shield arc
        [a0, a0 + arcLen].forEach((edgeA) => {
          const strut = new THREE.Mesh(new THREE.BoxGeometry(0.38, 2.42, 0.48), hullDark);
          strut.position.set(Math.sin(edgeA) * 5.1, 0, Math.cos(edgeA) * 5.1);
          strut.rotation.y = edgeA;
          shGroup.add(strut);
        });
        modules.push(mesh);
        shieldSegments!.push({ mesh, colorType: c.shape });
      });
      group.add(shGroup);
      spinCounter.push(shGroup);
      break;
    }

    case 'catalyst': {
      // High-speed segmented flywheel dreadnought with 6 bladed armored weapon pylons
      const wheel = new THREE.Group();
      const hubRing = makeSegmentedRing(4.15, 16, hullMain, hullDark, pTrim, sTrim, {
        blockH: 0.72,
        blockD: 0.96,
        addInnerRail: true,
        edgeColor: p,
      });
      wheel.add(hubRing);

      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const bladeGroup = new THREE.Group();
        bladeGroup.position.set(Math.cos(a) * 5.35, 0.14, Math.sin(a) * 5.35);
        bladeGroup.rotation.y = -a + Math.PI / 2 + 0.48;

        const arm = makeLayeredPlate(1.18, 0.68, 3.35, hullAlt, hullDark, i % 2 === 0 ? pTrim : sTrim, i % 2 === 0 ? p : s);
        const edgeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 3.1), matCore(i % 2 === 0 ? p : s, 0.8));
        edgeGlow.position.set(0.58, 0, 0);
        bladeGroup.add(arm, edgeGlow);

        wheel.add(bladeGroup);
        modules.push(bladeGroup);
      }
      group.add(wheel);
      spinFast.push(wheel);
      break;
    }

    case 'apex': {
      // PROTOCOL ZERO — Colossal multi-ring capital super-dreadnought with twin winged batteries & 8 turrets
      const ringOuter = new THREE.Group();
      const outerSegs = makeSegmentedRing(6.85, 24, hullMain, hullAlt, pTrim, sTrim, {
        blockH: 1.05,
        blockD: 1.48,
        addFins: true,
        finHeight: 0.68,
        addInnerRail: true,
        edgeColor: NEON.BLOOD,
      });
      const midSegs = makeSegmentedRing(4.85, 16, hullDark, hullMain, sTrim, matTrim(NEON.EMERALD, 0.36), {
        blockH: 0.64,
        blockD: 0.88,
        addFins: true,
        finHeight: 0.36,
      });
      ringOuter.add(outerSegs, midSegs);

      const ringInner = makeSegmentedRing(3.18, 12, hullAlt, hullDark, matTrim(NEON.EMERALD, 0.36), pTrim, {
        blockH: 0.46,
        blockD: 0.56,
        tiltX: Math.PI / 3,
      });
      group.add(ringOuter, ringInner);
      spinCounter.push(ringOuter);
      spinFast.push(ringInner);

      // Heavy armored dreadnought wings with dorsal spines & broadside cannon batteries
      [-1, 1].forEach((side) => {
        const wing = makeLayeredPlate(5.1, 0.96, 5.4, hullMain, hullDark, matTrim(NEON.EMERALD, 0.34), NEON.BLOOD);
        wing.position.set(side * 5.25, 0.08, -0.75);
        wing.rotation.y = side * -0.24;
        const spine = makeLayeredPlate(1.2, 0.62, 4.4, hullAlt, hullDark, pTrim, NEON.BLOOD);
        spine.position.set(side * 0.45, 0.72, -0.2);
        wing.add(spine);
        // Broadside cannon barrels
        [-1.6, 0, 1.6].forEach((bz) => {
          const brl = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.18, 1.35, 6).rotateZ(Math.PI / 2),
            hullDark,
          );
          brl.position.set(side * 2.85, 0.05, bz);
          wing.add(brl);
        });
        group.add(wing);
      });

      const thrusters = makeThrusterBank(
        [[-5.2, 0.08, -3.7], [-3.4, 0.12, -3.85], [3.4, 0.12, -3.85], [5.2, 0.08, -3.7]],
        hullDark,
        NEON.BLOOD,
        1.15,
      );
      group.add(thrusters.group);
      engineGlows.push(...thrusters.plumes);

      // 8 triple-hostile twin-barrel turret pods mounted on outer segmented ring
      const colors = [NEON.BLOOD, NEON.ACID, NEON.PURPLE];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const { pod, head } = makeTwinTurretPod(colors[i % 3], pal.base, 0.96, true);
        pod.position.set(Math.cos(a) * 6.85, 0.62, Math.sin(a) * 6.85);
        pod.rotation.y = -a + Math.PI / 2;
        ringOuter.add(pod);
        modules.push(pod);
        turretHeads.push(head);
      }
      break;
    }
  }

  return {
    group,
    modules,
    turretHeads: turretHeads.length > 0 ? turretHeads : undefined,
    spinFast,
    spinCounter,
    core,
    coreHalo,
    coreRays,
    engineGlows: engineGlows.length > 0 ? engineGlows : undefined,
    shieldSegments,
  };
}
