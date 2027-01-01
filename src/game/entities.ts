import * as THREE from 'three';
import {
  BossKind,
  COLORS,
  COLOR_HEX,
  EnemyKind,
  HazardKind,
  ShapeType,
} from './types';
import {
  buildBulwarkMesh,
  buildDartDroneMesh,
  buildPrismSplitterMesh,
  buildPulseOrbMesh,
  createAsteroidGeometry,
  createRadialHaloMesh,
  disposeObjectTree,
} from './geometry';
import {
  BOSS_ROSTER,
  BossDefinition,
  BossRigInstance,
  buildBossRigById,
} from './bossRoster';
import {
  createAccretionDiskMaterial,
  createHydrogenRingMaterial,
  createStarCoronaMaterial,
  createStarSurfaceMaterial,
} from './shaders';
import { ProceduralTexturePack } from './textures';

let entityTexPack: ProceduralTexturePack | null = null;
export function setEntityTextures(tex: ProceduralTexturePack): void {
  entityTexPack = tex;
}

// Hoisted module-scope scratch objects (zero per-frame GC allocation)
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

export type ProjectileVisualKind = 'bolt' | 'sphere' | 'wave';

export interface PlayerFireOptions {
  x: number;
  z: number;
  vx: number;
  vz: number;
  colorType: ShapeType;
  damage: number;
  radius: number;
  life: number;
  pierce: boolean;
  isFlak?: boolean;
  isReflected?: boolean;
  isCrit?: boolean;
  isExplosiveReflect?: boolean;
  ownerId?: 0 | 1 | 2;
}

/**
 * Fully instanced zero-GC ProjectilePool:
 * Converts up to 300 active projectiles into just 3 ultra-clean InstancedMesh draw calls:
 * - bolt   (Sleek tapered energy bolts — SphereGeometry scaled (0.35, 0.35, 1.8) for fast directional shots: Striker & Crimson Raider)
 * - sphere (Glowing 3D spheres — SphereGeometry for heavy, radial, area, spiral & boss patterns: Bastion, Bulwark, Flux, Prism, Bosses)
 * - wave   (Flux expanding harmonic shockwave ring)
 *
 * Uses HDR-boosted instanceColor with MeshBasicMaterial(toneMapped: false) so UnrealBloomPass
 * produces crisp glowing emissive cores against the deep-space void.
 */
export class ProjectilePool {
  public readonly group = new THREE.Group();
  public readonly items: Projectile[] = [];

  private readonly geoBolt: THREE.BufferGeometry;
  private readonly geoSphere: THREE.BufferGeometry;
  private readonly geoWave: THREE.BufferGeometry;

  private readonly matSolid: THREE.MeshBasicMaterial;
  private readonly matAdditive: THREE.MeshBasicMaterial;

  private readonly instBolt: THREE.InstancedMesh;
  private readonly instSphere: THREE.InstancedMesh;
  private readonly instWave: THREE.InstancedMesh;

  private readonly maxCount: number;

  constructor(maxCount = 300) {
    this.maxCount = maxCount;

    // Sleek tapered energy bolt: smooth SphereGeometry stretched along forward velocity axis (0.35, 0.35, 1.8)
    this.geoBolt = new THREE.SphereGeometry(0.45, 12, 10);
    this.geoBolt.scale(0.35, 0.35, 1.8);

    // Smooth glowing 3D sphere for heavy, radial, area, spiral, and boss ring patterns
    this.geoSphere = new THREE.SphereGeometry(0.32, 14, 12);

    // Harmonic shockwave ring for Flux AoE pulse
    this.geoWave = new THREE.TorusGeometry(1.0, 0.085, 8, 40);
    this.geoWave.rotateX(Math.PI / 2);

    this.matSolid = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });

    this.matAdditive = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.instBolt = this.makeInstanced(this.geoBolt, this.matSolid, maxCount);
    this.instSphere = this.makeInstanced(this.geoSphere, this.matSolid, maxCount);
    this.instWave = this.makeInstanced(this.geoWave, this.matAdditive, 24);

    for (let i = 0; i < maxCount; i++) {
      this.items.push(new Projectile());
    }
  }

  private makeInstanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    capacity: number,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, capacity);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.frustumCulled = false;
    inst.count = 0;
    inst.visible = false;
    _color.setRGB(1, 1, 1);
    for (let i = 0; i < capacity; i++) {
      inst.setColorAt(i, _color);
    }
    if (inst.instanceColor) inst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(inst);
    return inst;
  }

  public spawnPlayerShot(opts: PlayerFireOptions): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = true;
    p.ownerId = opts.ownerId ?? 1;
    p.isShockwave = false;
    p.fromBoss = false;
    p.x = opts.x;
    p.y = 0.52;
    p.z = opts.z;
    p.vx = opts.vx;
    p.vz = opts.vz;
    p.colorType = opts.colorType;
    p.colorHex = opts.isCrit ? COLORS.GOLD : opts.isReflected ? COLORS.GOLD : COLOR_HEX[opts.colorType];
    p.hdrBoost = opts.isCrit ? 2.45 : opts.isReflected ? 2.15 : 1.75;
    p.damage = opts.damage;
    p.radius = opts.radius;
    p.life = 0;
    p.maxLife = opts.life;
    p.pierce = opts.pierce;
    p.reflected = !!opts.isReflected;
    p.grazed = false;
    p.isCrit = !!opts.isCrit;
    p.isExplosiveReflect = !!opts.isExplosiveReflect;
    p.hitIds.clear();
    p.rotX = 0;
    p.rotY = Math.atan2(-opts.vx, -opts.vz);
    p.opacity = 1;

    if (opts.isFlak) {
      // Bastion Amber flak bursts -> bright glowing 3D sphere
      p.visualKind = 'sphere';
      const s = opts.isReflected ? 1.32 : 1.04;
      p.scaleX = s;
      p.scaleY = s;
      p.scaleZ = s;
      p.hdrBoost = opts.isCrit ? 2.5 : opts.isReflected ? 2.25 : 1.95;
    } else {
      // Striker Cyan rapid-fire & reflected fast directional shots -> sleek tapered energy bolt
      p.visualKind = 'bolt';
      const w = opts.isReflected ? 1.35 : 1.15;
      const l = opts.isReflected ? 1.35 : 1.25;
      p.scaleX = w;
      p.scaleY = w;
      p.scaleZ = l;
      p.hdrBoost = opts.isCrit ? 2.55 : opts.isReflected ? 2.3 : 1.95;
    }
    return p;
  }

  public spawnCircleShockwave(
    x: number,
    z: number,
    damage: number,
    maxRadius = 5.4,
    ownerId: 0 | 1 | 2 = 1,
  ): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = true;
    p.ownerId = ownerId;
    p.isShockwave = true;
    p.fromBoss = false;
    p.visualKind = 'wave';
    p.x = x;
    p.y = 0.45;
    p.z = z;
    p.vx = 0;
    p.vz = 0;
    p.colorType = ShapeType.CIRCLE;
    p.colorHex = COLORS.MAGENTA;
    p.hdrBoost = 1.85;
    p.damage = damage;
    p.radius = 0.7;
    p.maxRadius = maxRadius;
    p.life = 0;
    p.maxLife = 0.34;
    p.pierce = true;
    p.reflected = false;
    p.grazed = false;
    p.isCrit = false;
    p.isExplosiveReflect = false;
    p.hitIds.clear();
    p.rotX = 0;
    p.rotY = 0;
    p.scaleX = 0.7;
    p.scaleY = 0.7;
    p.scaleZ = 0.7;
    p.opacity = 0.95;
    return p;
  }

  public spawnEnemyShot(
    x: number,
    z: number,
    vx: number,
    vz: number,
    colorType: ShapeType,
    fromBoss = false,
    radius = 0.36,
    tintHex?: number,
    usePrismDrop = false,
  ): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = false;
    p.ownerId = 0;
    p.isShockwave = false;
    p.fromBoss = fromBoss;
    p.x = x;
    p.y = 0.56;
    p.z = z;
    p.vx = vx;
    p.vz = vz;
    p.colorType = colorType;
    p.colorHex = tintHex ?? COLOR_HEX[colorType];
    p.hdrBoost = fromBoss ? 1.8 : 1.62;
    p.damage = 1;
    p.radius = radius;
    p.life = 0;
    p.maxLife = 7.5;
    p.pierce = false;
    p.reflected = false;
    p.grazed = false;
    p.isCrit = false;
    p.isExplosiveReflect = false;
    p.hitIds.clear();
    p.rotX = 0;
    p.rotY = Math.atan2(-vx, -vz);
    p.opacity = 1;

    if (!fromBoss && !usePrismDrop && colorType === ShapeType.TRIANGLE) {
      // Crimson Raider fast directional interceptor bursts -> sleek tapered energy bolt
      p.visualKind = 'bolt';
      p.scaleX = 1.18;
      p.scaleY = 1.18;
      p.scaleZ = 1.15;
      p.hdrBoost = 1.88;
    } else {
      // Heavy, radial, area, spiral & boss ring patterns -> bright glowing 3D spheres
      p.visualKind = 'sphere';
      const s = fromBoss ? 1.26 : usePrismDrop ? 1.06 : colorType === ShapeType.SQUARE ? 1.08 : 1.1;
      p.scaleX = s;
      p.scaleY = s;
      p.scaleZ = s;
      p.hdrBoost = fromBoss ? 2.05 : usePrismDrop ? 1.95 : 1.85;
    }
    return p;
  }

  /**
   * Packs all active projectiles into 3 sleek InstancedMesh buffers in a single zero-GC pass.
   */
  public syncInstances(globalScale = 1.0): void {
    let bIdx = 0;
    let sIdx = 0;
    let wIdx = 0;

    for (let i = 0; i < this.maxCount; i++) {
      const p = this.items[i];
      if (!p.active) continue;

      _pos.set(p.x, p.y, p.z);
      _euler.set(p.rotX, p.rotY, 0);
      _quat.setFromEuler(_euler);

      if (p.visualKind === 'wave') {
        if (wIdx >= this.instWave.instanceMatrix.count) continue;
        _scale.set(p.scaleX, p.scaleY, p.scaleZ);
        _mat4.compose(_pos, _quat, _scale);
        this.instWave.setMatrixAt(wIdx, _mat4);
        _color.setHex(p.colorHex).multiplyScalar(p.hdrBoost * p.opacity);
        this.instWave.setColorAt(wIdx, _color);
        wIdx++;
        continue;
      }

      _scale.set(p.scaleX * globalScale, p.scaleY * globalScale, p.scaleZ * globalScale);
      _mat4.compose(_pos, _quat, _scale);
      _color.setHex(p.colorHex).multiplyScalar(p.hdrBoost);

      if (p.visualKind === 'bolt') {
        if (bIdx >= this.instBolt.instanceMatrix.count) continue;
        this.instBolt.setMatrixAt(bIdx, _mat4);
        this.instBolt.setColorAt(bIdx, _color);
        bIdx++;
      } else {
        if (sIdx >= this.instSphere.instanceMatrix.count) continue;
        this.instSphere.setMatrixAt(sIdx, _mat4);
        this.instSphere.setColorAt(sIdx, _color);
        sIdx++;
      }
    }

    this.flushBatch(this.instBolt, bIdx);
    this.flushBatch(this.instSphere, sIdx);
    this.flushBatch(this.instWave, wIdx);
  }

  private flushBatch(inst: THREE.InstancedMesh, count: number): void {
    inst.count = count;
    inst.visible = count > 0;
    if (count > 0) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }

  private acquire(): Projectile | null {
    for (let i = 0; i < this.items.length; i++) {
      if (!this.items[i].active) return this.items[i];
    }
    return null;
  }

  public clear(): void {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i].active = false;
    }
    this.flushBatch(this.instBolt, 0);
    this.flushBatch(this.instSphere, 0);
    this.flushBatch(this.instWave, 0);
  }

  public dispose(): void {
    this.geoBolt.dispose();
    this.geoSphere.dispose();
    this.geoWave.dispose();
    this.matSolid.dispose();
    this.matAdditive.dispose();
    this.instBolt.dispose();
    this.instSphere.dispose();
    this.instWave.dispose();
  }
}

export class Projectile {
  public active = false;
  public fromPlayer = true;
  public ownerId: 0 | 1 | 2 = 0;
  public isShockwave = false;
  public fromBoss = false;
  public visualKind: ProjectileVisualKind = 'sphere';
  public x = 0;
  public y = 0.52;
  public z = 0;
  public vx = 0;
  public vz = 0;
  public rotX = 0;
  public rotY = 0;
  public scaleX = 1;
  public scaleY = 1;
  public scaleZ = 1;
  public colorType: ShapeType = ShapeType.TRIANGLE;
  public colorHex: number = COLORS.CYAN;
  public hdrBoost = 1.7;
  public opacity = 1;
  public damage = 1;
  public radius = 0.35;
  public maxRadius = 5.4;
  public life = 0;
  public maxLife = 2;
  public pierce = false;
  public reflected = false;
  public grazed = false;
  public isCrit = false;
  public isExplosiveReflect = false;
  public readonly hitIds = new Set<number>();

  public update(dt: number): void {
    if (!this.active) return;
    this.life += dt;
    if (this.life >= this.maxLife) {
      this.active = false;
      return;
    }

    if (this.isShockwave) {
      const p = this.life / this.maxLife;
      const eased = 1 - (1 - p) * (1 - p);
      this.radius = 0.7 + (this.maxRadius - 0.7) * eased;
      this.scaleX = this.radius;
      this.scaleY = this.radius;
      this.scaleZ = this.radius;
      this.opacity = 1 - p;
      return;
    }

    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Keep tapered energy bolts continuously aligned with velocity (including gravity-bent paths)
    if (this.visualKind === 'bolt' && (this.vx !== 0 || this.vz !== 0)) {
      this.rotY = Math.atan2(-this.vx, -this.vz);
    }
  }

  public deactivate(): void {
    this.active = false;
  }
}

export interface ShardItem {
  active: boolean;
  x: number;
  z: number;
  vx: number;
  vz: number;
  rotY: number;
  rotX: number;
  value: number;
  colorHex: number;
  life: number;
  maxLife: number;
}

/**
 * Instanced zero-allocation pool of dropped Synthesis Shards.
 * Renders up to 80 glowing crystal shards in ONE draw call!
 */
export class ShardPool {
  public readonly group = new THREE.Group();
  public readonly items: ShardItem[] = [];
  private readonly sharedGeo: THREE.BufferGeometry;
  private readonly sharedMat: THREE.MeshBasicMaterial;
  private readonly inst: THREE.InstancedMesh;

  constructor(maxCount = 80, radius = 0.38) {
    this.sharedGeo = new THREE.OctahedronGeometry(radius, 0);
    this.sharedMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.inst = new THREE.InstancedMesh(this.sharedGeo, this.sharedMat, maxCount);
    this.inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.inst.frustumCulled = false;
    this.inst.count = 0;
    this.inst.visible = false;
    _color.setRGB(1, 1, 1);
    for (let i = 0; i < maxCount; i++) {
      this.inst.setColorAt(i, _color);
    }
    if (this.inst.instanceColor) this.inst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.inst);

    for (let i = 0; i < maxCount; i++) {
      this.items.push({
        active: false,
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        rotY: 0,
        rotX: 0,
        value: 7,
        colorHex: COLORS.GOLD,
        life: 0,
        maxLife: 11,
      });
    }
  }

  public spawn(x: number, z: number, colorHex: number, value = 7): ShardItem | null {
    for (let i = 0; i < this.items.length; i++) {
      const s = this.items[i];
      if (s.active) continue;
      s.active = true;
      s.x = x;
      s.z = z;
      const angle = Math.random() * Math.PI * 2;
      const spd = 2.5 + Math.random() * 2.5;
      s.vx = Math.cos(angle) * spd;
      s.vz = Math.sin(angle) * spd;
      s.rotY = Math.random() * Math.PI * 2;
      s.rotX = Math.random() * Math.PI;
      s.value = value;
      s.colorHex = colorHex;
      s.life = 0;
      s.maxLife = 11;
      return s;
    }
    return null;
  }

  public updateItem(
    s: ShardItem,
    dt: number,
    px: number,
    pz: number,
    magnetRangeMult = 1,
    pullSpeedMult = 1,
  ): boolean {
    if (!s.active) return false;
    s.life += dt;
    if (s.life >= s.maxLife) {
      s.active = false;
      return false;
    }

    const drag = Math.pow(0.08, dt);
    s.vx *= drag;
    s.vz *= drag;

    const dx = px - s.x;
    const dz = pz - s.z;
    const distSq = dx * dx + dz * dz;
    const magnetRange = 6.2 * magnetRangeMult;
    const magnetRangeSq = magnetRange * magnetRange;
    if (distSq < magnetRangeSq && distSq > 0.001) {
      const dist = Math.sqrt(distSq);
      const pull = (1 - dist / magnetRange) * 28 * pullSpeedMult;
      s.vx += (dx / dist) * pull * dt;
      s.vz += (dz / dist) * pull * dt;
    }

    s.x += s.vx * dt;
    s.z += s.vz * dt;
    s.rotY += dt * 3.4;
    s.rotX += dt * 1.9;

    if (distSq < 1.15 * 1.15) {
      s.active = false;
      return true;
    }
    return false;
  }

  public syncInstances(time: number): void {
    let writeIdx = 0;
    for (let i = 0; i < this.items.length; i++) {
      const s = this.items[i];
      if (!s.active) continue;
      // Blink near expiration
      if (s.life > s.maxLife - 2.5 && Math.floor(s.life * 10) % 2 !== 0) {
        continue;
      }
      _pos.set(s.x, 0.52 + Math.sin(time * 5 + s.x) * 0.14, s.z);
      _euler.set(s.rotX, s.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _mat4.compose(_pos, _quat, _scale);
      this.inst.setMatrixAt(writeIdx, _mat4);
      _color.setHex(s.colorHex).multiplyScalar(1.75);
      this.inst.setColorAt(writeIdx, _color);
      writeIdx++;
    }
    this.inst.count = writeIdx;
    this.inst.visible = writeIdx > 0;
    if (writeIdx > 0) {
      this.inst.instanceMatrix.needsUpdate = true;
      if (this.inst.instanceColor) this.inst.instanceColor.needsUpdate = true;
    }
  }

  public clear(): void {
    for (let i = 0; i < this.items.length; i++) {
      this.items[i].active = false;
    }
    this.inst.count = 0;
    this.inst.visible = false;
  }

  public dispose(): void {
    this.sharedGeo.dispose();
    this.sharedMat.dispose();
    this.inst.dispose();
  }
}

let nextEnemyId = 1;

export class Enemy {
  public id = nextEnemyId++;
  public active = false;
  public readonly group: THREE.Group;
  public hp = 28;
  public maxHp = 28;
  public readonly radius: number;
  public readonly scoreValue: number;
  public readonly colorHex: number;
  public readonly colorType: ShapeType;
  public thrustPower = 4.5;
  public hitFlash = 0;

  private shootTimer = 1.6;
  private stateTimer = 0;
  private dashPhase: 'aim' | 'charge' | 'dash' | 'recover' = 'aim';
  private dashDirX = 0;
  private dashDirZ = 1;
  private telegraphLine: THREE.Line | null = null;
  private dartWingL: THREE.Mesh | null = null;
  private dartWingR: THREE.Mesh | null = null;
  private wingFold = 0;
  private bulwarkTurrets: THREE.Mesh[] = [];
  private turretRecoil = 0;
  private waspAbdomen: THREE.Mesh | null = null;
  private waspWings: THREE.Mesh[] = [];
  private gyroA: THREE.Mesh | null = null;
  private coreMesh: THREE.Mesh | null = null;
  private splitterFrame: THREE.LineSegments | null = null;
  private splitterOrbiters: THREE.Group | null = null;
  private spiralAngle = 0;
  private orbitPhase = 0;

  constructor(
    public readonly kind: EnemyKind,
    public x = 0,
    public z = 0,
    parentScene: THREE.Scene,
  ) {
    if (kind === EnemyKind.DART) {
      const built = buildDartDroneMesh();
      this.group = built.group;
      this.dartWingL = built.wingL;
      this.dartWingR = built.wingR;
      this.radius = 0.82;
      this.scoreValue = 120;
      this.colorHex = COLORS.CYAN;
      this.colorType = ShapeType.TRIANGLE;

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.12, 0),
        new THREE.Vector3(0, 0.12, 0),
      ]);
      const lineMat = new THREE.LineBasicMaterial({
        color: COLORS.DANGER,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.telegraphLine = new THREE.Line(lineGeo, lineMat);
      this.telegraphLine.frustumCulled = false;
      this.hideTelegraphLine();
      this.group.add(this.telegraphLine);
    } else if (kind === EnemyKind.BULWARK) {
      const built = buildBulwarkMesh();
      this.group = built.group;
      this.coreMesh = built.core;
      this.bulwarkTurrets = built.turrets;
      this.radius = 1.32;
      this.scoreValue = 280;
      this.colorHex = COLORS.AMBER;
      this.colorType = ShapeType.SQUARE;
    } else if (kind === EnemyKind.PULSE) {
      const built = buildPulseOrbMesh();
      this.group = built.group;
      this.waspAbdomen = built.abdomen;
      this.waspWings = built.wings;
      this.gyroA = built.gyroA;
      this.radius = 1.05;
      this.scoreValue = 240;
      this.colorHex = COLORS.MAGENTA;
      this.colorType = ShapeType.CIRCLE;
    } else if (kind === EnemyKind.SPLITTER) {
      const built = buildPrismSplitterMesh();
      this.group = built.group;
      this.splitterFrame = built.frame;
      this.splitterOrbiters = built.orbiters;
      this.radius = 1.55;
      this.scoreValue = 650;
      this.colorHex = COLORS.PRISM;
      this.colorType = ShapeType.TRIANGLE;
    } else {
      const built = buildDartDroneMesh();
      this.group = built.group;
      this.dartWingL = built.wingL;
      this.dartWingR = built.wingR;
      this.group.scale.setScalar(0.72);
      this.radius = 0.56;
      this.scoreValue = 90;
      this.colorHex = COLORS.PRISM;
      this.colorType = ShapeType.CIRCLE;
    }

    // Zero-cost soft radial under-glow halo in hostile non-player colors so every enemy contrasts against player forms
    const haloColor =
      kind === EnemyKind.SPLITTER
        ? 0x7c3aed
        : kind === EnemyKind.BULWARK
          ? 0x10b981
          : kind === EnemyKind.PULSE
            ? 0x7c3aed
            : kind === EnemyKind.MINI
              ? 0xdc2626
              : 0xff2a4b;
    const haloRadius =
      kind === EnemyKind.SPLITTER
        ? 3.4
        : kind === EnemyKind.BULWARK
          ? 2.8
          : kind === EnemyKind.PULSE
            ? 2.45
            : kind === EnemyKind.MINI
              ? 1.5
              : 2.15;
    const enemyHalo = createRadialHaloMesh(haloColor, haloRadius, kind === EnemyKind.SPLITTER ? 0.44 : 0.32);
    enemyHalo.position.y = -0.52;
    this.group.add(enemyHalo);

    this.group.visible = false;
    parentScene.add(this.group);
  }

  public resetForSpawn(x: number, z: number, waveScale = 1): void {
    this.id = nextEnemyId++;
    this.active = true;
    this.x = x;
    this.z = z;
    this.hitFlash = 0;
    this.stateTimer = 0;
    this.dashPhase = 'aim';
    this.wingFold = 0;
    this.turretRecoil = 0;
    this.spiralAngle = Math.random() * Math.PI * 2;
    this.orbitPhase = Math.random() * Math.PI * 2;

    this.hideTelegraphLine();

    if (this.kind === EnemyKind.DART) {
      this.maxHp = Math.round(28 * waveScale);
      this.thrustPower = 4.5;
      this.shootTimer = 1.6 + Math.random() * 0.8;
      this.group.position.set(x, 0.72, z);
    } else if (this.kind === EnemyKind.BULWARK) {
      this.maxHp = Math.round(105 * waveScale);
      this.thrustPower = 8.8;
      this.shootTimer = 1.8 + Math.random() * 0.9;
      this.group.position.set(x, 0.72, z);
    } else if (this.kind === EnemyKind.PULSE) {
      this.maxHp = Math.round(70 * waveScale);
      this.thrustPower = 6.2;
      this.shootTimer = 1.4 + Math.random() * 0.8;
      this.group.position.set(x, 1.05, z);
    } else if (this.kind === EnemyKind.SPLITTER) {
      this.maxHp = Math.round(190 * waveScale);
      this.thrustPower = 12.2;
      this.shootTimer = 0.75;
      this.group.position.set(x, 1.25, z);
    } else {
      this.maxHp = Math.round(22 * waveScale);
      this.thrustPower = 3.2;
      this.shootTimer = 2.0 + Math.random();
      this.group.position.set(x, 0.72, z);
    }

    this.hp = this.maxHp;
    this.group.rotation.set(0, 0, 0);
    this.group.scale.setScalar(this.kind === EnemyKind.MINI ? 0.72 : 1.0);
    this.group.visible = true;
  }

  private showTelegraphLine(length = 12): void {
    if (!this.telegraphLine) return;
    const clampedLen = Math.min(length, 14);
    const pos = this.telegraphLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, 0, 0.14, 0);
    pos.setXYZ(1, 0, 0.14, -clampedLen);
    pos.needsUpdate = true;
    this.telegraphLine.scale.set(1, 1, 1);
    this.telegraphLine.visible = true;
  }

  private hideTelegraphLine(): void {
    if (!this.telegraphLine) return;
    this.telegraphLine.visible = false;
    this.telegraphLine.scale.set(1, 1, 0.0001);
    const pos = this.telegraphLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, 0, 0, 0);
    pos.setXYZ(1, 0, 0, 0);
    pos.needsUpdate = true;
  }

  public release(): void {
    this.active = false;
    this.group.visible = false;
    this.hideTelegraphLine();
  }

  public takeDamage(amount: number): boolean {
    this.hp -= amount;
    this.hitFlash = 0.1;
    if (this.hp <= 0) {
      this.active = false;
      this.hideTelegraphLine();
      return true;
    }
    return false;
  }

  public update(
    dt: number,
    px: number,
    pz: number,
    time: number,
    projectiles: ProjectilePool,
  ): void {
    if (!this.active) {
      this.hideTelegraphLine();
      return;
    }

    this.hitFlash = Math.max(0, this.hitFlash - dt);
    const scaleBounce = this.hitFlash > 0 ? 1.12 : 1.0;

    const dx = px - this.x;
    const dz = pz - this.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const dirX = dx / dist;
    const dirZ = dz / dist;

    if (this.kind === EnemyKind.DART) {
      this.stateTimer += dt;
      if (this.dashPhase === 'aim') {
        this.hideTelegraphLine();
        this.x += dirX * 2.5 * dt;
        this.z += dirZ * 2.5 * dt;
        this.group.rotation.y = Math.atan2(-dirX, -dirZ);
        if (this.stateTimer > 1.25) {
          this.dashPhase = 'charge';
          this.stateTimer = 0;
          this.dashDirX = dirX;
          this.dashDirZ = dirZ;
          this.showTelegraphLine(11);
        }
      } else if (this.dashPhase === 'charge') {
        if (this.telegraphLine) {
          (this.telegraphLine.material as THREE.LineBasicMaterial).color.setHex(
            this.stateTimer > 0.35 ? COLORS.CYAN : COLORS.DANGER,
          );
        }
        if (this.stateTimer > 0.6) {
          this.dashPhase = 'dash';
          this.stateTimer = 0;
          this.hideTelegraphLine();
          for (const offset of [-0.42, 0.42]) {
            projectiles.spawnEnemyShot(
              this.x - this.dashDirZ * offset,
              this.z + this.dashDirX * offset,
              this.dashDirX * 13.2,
              this.dashDirZ * 13.2,
              ShapeType.TRIANGLE,
              false,
              0.34,
              0x00ffaa,
            );
          }
        }
      } else if (this.dashPhase === 'dash') {
        this.x += this.dashDirX * 19.5 * dt;
        this.z += this.dashDirZ * 19.5 * dt;
        if (this.stateTimer > 0.55) {
          this.dashPhase = 'recover';
          this.stateTimer = 0;
        }
      } else {
        this.x += this.dashDirX * 3.0 * dt;
        this.z += this.dashDirZ * 3.0 * dt;
        if (this.stateTimer > 0.55) {
          this.dashPhase = 'aim';
          this.stateTimer = 0;
        }
      }
      const targetFold = this.dashPhase === 'dash' ? 0.68 : this.dashPhase === 'charge' ? 0.36 : 0.08;
      this.wingFold += (targetFold - this.wingFold) * Math.min(1, dt * 12);
      if (this.dartWingL && this.dartWingR) {
        this.dartWingL.rotation.y = this.wingFold;
        this.dartWingR.rotation.y = -this.wingFold;
      }
      this.group.scale.setScalar(scaleBounce);
    } else if (this.kind === EnemyKind.BULWARK) {
      const targetDist = 8.5;
      if (dist > targetDist) {
        this.x += dirX * 2.1 * dt;
        this.z += dirZ * 2.1 * dt;
      } else {
        this.x += -dirZ * 1.4 * dt;
        this.z += dirX * 1.4 * dt;
      }
      this.group.rotation.y = Math.atan2(-dirX, -dirZ);
      if (this.coreMesh) {
        const pulse = 0.94 + Math.sin(time * 5 + this.id) * 0.08;
        this.coreMesh.scale.set(pulse, 1, pulse);
      }
      this.turretRecoil = Math.max(0, this.turretRecoil - dt * 3.8);
      if (this.bulwarkTurrets.length === 4) {
        const offZ = -1.12 + this.turretRecoil * 0.24;
        const offX = 0.92 - this.turretRecoil * 0.24;
        this.bulwarkTurrets[0].position.z = offZ;
        this.bulwarkTurrets[1].position.z = offZ;
        this.bulwarkTurrets[2].position.x = -offX;
        this.bulwarkTurrets[3].position.x = offX;
      }
      this.shootTimer -= dt;
      if (this.shootTimer <= 0) {
        this.shootTimer = 2.65;
        this.turretRecoil = 1.0;
        const perpX = -dirZ;
        const perpZ = dirX;
        for (let i = -2; i <= 2; i++) {
          projectiles.spawnEnemyShot(
            this.x + perpX * i * 1.15,
            this.z + perpZ * i * 1.15,
            dirX * 8.2,
            dirZ * 8.2,
            ShapeType.SQUARE,
            false,
            0.4,
          );
        }
      }
      this.group.scale.setScalar(scaleBounce);
    } else if (this.kind === EnemyKind.PULSE) {
      // Bio-Wasp Swarmer: weaves erratically while orbiting player
      this.orbitPhase += dt * 1.15;
      const weave = Math.sin(time * 5.2 + this.id * 1.7) * 2.8;
      const goalX = px + Math.cos(this.orbitPhase) * (9.0 + weave * 0.6);
      const goalZ = pz + Math.sin(this.orbitPhase) * (9.0 - weave * 0.5);
      this.x += (goalX - this.x) * Math.min(1, dt * 1.15);
      this.z += (goalZ - this.z) * Math.min(1, dt * 1.15);
      this.group.rotation.y = Math.atan2(-dirX, -dirZ) + Math.sin(time * 6 + this.id) * 0.2;

      if (this.gyroA) {
        this.gyroA.rotation.z += dt * 3.2;
      }
      // Rapid insectoid wing flutter
      const flutter = Math.sin(time * 36 + this.id * 2.1) * 0.34;
      for (let i = 0; i < this.waspWings.length; i++) {
        const w = this.waspWings[i];
        const isRight = i % 2 === 0;
        w.rotation.z = (isRight ? 0.14 : -0.14) + (isRight ? flutter : -flutter);
      }
      // Pulsing magenta abdomen sac
      if (this.waspAbdomen) {
        const charge = this.shootTimer < 0.7 ? 1 - Math.max(0, this.shootTimer / 0.7) : 0;
        const p = 0.86 + Math.sin(time * 7 + this.id) * 0.08 + charge * 0.28;
        this.waspAbdomen.scale.set(p, p * 0.95, 1.48 * (1 + charge * 0.15));
      }
      this.group.position.y = 1.05 + Math.sin(time * 4.5 + this.id) * 0.22;

      this.shootTimer -= dt;
      if (this.shootTimer <= 0) {
        this.shootTimer = 2.65;
        const count = 12;
        const gapStart = Math.floor(Math.random() * count);
        for (let i = 0; i < count; i++) {
          if (i === gapStart || i === (gapStart + 1) % count) continue;
          const a = (i / count) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 7.6,
            Math.sin(a) * 7.6,
            ShapeType.CIRCLE,
          );
        }
        if (Math.random() < 0.28) {
          const ang = Math.random() * Math.PI * 2;
          this.x = px + Math.cos(ang) * 12.5;
          this.z = pz + Math.sin(ang) * 10.5;
        }
      }
      this.group.scale.setScalar(scaleBounce);
    } else if (this.kind === EnemyKind.SPLITTER) {
      const speed = 2.25;
      this.x += dirX * speed * (dist > 6 ? 1 : -0.3) * dt;
      this.z += dirZ * speed * (dist > 6 ? 1 : -0.3) * dt;
      this.group.rotation.y = Math.atan2(-dirX, -dirZ) + Math.sin(time * 0.9 + this.id) * 0.25;
      if (this.splitterFrame) {
        this.splitterFrame.rotation.y += dt * 1.4;
        this.splitterFrame.rotation.x += dt * 0.85;
      }
      if (this.splitterOrbiters) {
        this.splitterOrbiters.rotation.y -= dt * 2.8;
        this.splitterOrbiters.rotation.z += dt * 0.95;
      }
      this.group.position.y = 1.25 + Math.sin(time * 2.6 + this.id) * 0.25;
      this.shootTimer -= dt;
      if (this.shootTimer <= 0) {
        this.shootTimer = 0.42;
        this.spiralAngle += 0.48;
        const shapes = [ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE];
        for (let i = 0; i < 3; i++) {
          const a = this.spiralAngle + (i * Math.PI * 2) / 3;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 8.6,
            Math.sin(a) * 8.6,
            shapes[i],
            false,
            0.38,
            undefined,
            true,
          );
        }
      }
      this.group.scale.setScalar(scaleBounce);
    } else {
      this.x += dirX * 6.5 * dt;
      this.z += dirZ * 6.5 * dt;
      this.group.rotation.y = Math.atan2(-dirX, -dirZ);
      this.shootTimer -= dt;
      if (this.shootTimer <= 0) {
        this.shootTimer = 2.2;
        projectiles.spawnEnemyShot(this.x, this.z, dirX * 9.5, dirZ * 9.5, ShapeType.CIRCLE);
      }
      this.group.scale.setScalar(0.72 * scaleBounce);
    }

    this.group.position.x = this.x;
    this.group.position.z = this.z;
  }

  public dispose(parentScene: THREE.Scene): void {
    parentScene.remove(this.group);
    if (this.telegraphLine) {
      this.telegraphLine.geometry.dispose();
      (this.telegraphLine.material as THREE.Material).dispose();
    }
  }
}

/**
 * Pre-allocated reusable EnemyPool so scene.add()/scene.remove() are NEVER called mid-wave.
 */
export class EnemyPool {
  private readonly pools: Record<EnemyKind, Enemy[]>;

  constructor(private readonly scene: THREE.Scene) {
    this.pools = {
      [EnemyKind.DART]: this.buildPool(EnemyKind.DART, 14),
      [EnemyKind.BULWARK]: this.buildPool(EnemyKind.BULWARK, 6),
      [EnemyKind.PULSE]: this.buildPool(EnemyKind.PULSE, 6),
      [EnemyKind.SPLITTER]: this.buildPool(EnemyKind.SPLITTER, 4),
      [EnemyKind.MINI]: this.buildPool(EnemyKind.MINI, 12),
    };
  }

  private buildPool(kind: EnemyKind, count: number): Enemy[] {
    const arr: Enemy[] = [];
    for (let i = 0; i < count; i++) {
      arr.push(new Enemy(kind, 0, 0, this.scene));
    }
    return arr;
  }

  public acquire(kind: EnemyKind, x: number, z: number, waveScale = 1): Enemy | null {
    const pool = this.pools[kind];
    for (let i = 0; i < pool.length; i++) {
      const e = pool[i];
      if (!e.active) {
        e.resetForSpawn(x, z, waveScale);
        return e;
      }
    }
    return null;
  }

  public releaseAll(): void {
    for (const k of Object.keys(this.pools)) {
      const pool = this.pools[k as unknown as EnemyKind];
      for (let i = 0; i < pool.length; i++) {
        pool[i].release();
      }
    }
  }

  public dispose(): void {
    for (const k of Object.keys(this.pools)) {
      const pool = this.pools[k as unknown as EnemyKind];
      for (let i = 0; i < pool.length; i++) {
        pool[i].dispose(this.scene);
      }
    }
  }
}

/**
 * 24-BOSS PROCEDURAL CAPITAL DREADNOUGHT CONTROLLER:
 * Lazily builds & swaps unique multi-part 3D capital bosses from BOSS_ROSTER
 * (cycling without back-to-back repeats) with bespoke attack choreography.
 */
const _tmpModWorld = new THREE.Vector3();

export class Boss {
  public active = false;
  public kind: BossKind = BossKind.RING_DREADNOUGHT;
  public bossId = 0;
  public x = 0;
  public z = -12;
  public readonly group = new THREE.Group();

  public onSpawnRaider?: (x: number, z: number) => void;

  private activeRig: BossRigInstance | null = null;
  private activeDef: BossDefinition = BOSS_ROSTER[0];
  private anchorX = 0;
  private anchorZ = 0;
  private lastBossId = -1;
  private bossOrder: number[] = [];
  private bossOrderIdx = 0;

  public modulesHp: number[] = [];
  public modulesMax = 160;
  public coreHp = 0;
  public coreMax = 520;

  // Legacy aggregate aliases for compatibility
  public outerHp = 0;
  public outerMax = 1;
  public midHp = 0;
  public midMax = 1;
  public innerHp = 0;
  public innerMax = 1;

  private timer = 0;
  private patternTimer = 1.1;
  private secondaryTimer = 2.0;
  private dashTimer = 0;
  private dashActive = false;
  private dashVx = 0;
  private dashVz = 0;
  private hitFlash = 0;

  private readonly bossHalo: THREE.Mesh;

  constructor(private readonly scene: THREE.Scene) {
    this.bossHalo = createRadialHaloMesh(COLORS.AMBER, 13.5, 0.34);
    this.bossHalo.position.y = -1.6;
    this.group.add(this.bossHalo);
    this.group.position.set(this.x, 2.0, this.z);
    this.group.visible = false;
    scene.add(this.group);
  }

  private nextBossId(): number {
    if (this.bossOrderIdx >= this.bossOrder.length) {
      this.bossOrder = BOSS_ROSTER.map((b) => b.id);
      for (let i = this.bossOrder.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = this.bossOrder[i];
        this.bossOrder[i] = this.bossOrder[j];
        this.bossOrder[j] = tmp;
      }
      if (this.bossOrder.length > 1 && this.bossOrder[0] === this.lastBossId) {
        const swap = 1 + Math.floor(Math.random() * (this.bossOrder.length - 1));
        const tmp = this.bossOrder[0];
        this.bossOrder[0] = this.bossOrder[swap];
        this.bossOrder[swap] = tmp;
      }
      this.bossOrderIdx = 0;
    }
    const id = this.bossOrder[this.bossOrderIdx++];
    this.lastBossId = id;
    return id;
  }

  private loadRig(id: number): void {
    const safeId = ((id % BOSS_ROSTER.length) + BOSS_ROSTER.length) % BOSS_ROSTER.length;
    if (this.activeRig && this.bossId === safeId) {
      this.activeRig.modules.forEach((m) => (m.visible = true));
      if (this.activeRig.coreRays) this.activeRig.coreRays.visible = false;
      return;
    }
    if (this.activeRig) {
      this.group.remove(this.activeRig.group);
      disposeObjectTree(this.activeRig.group);
      this.activeRig = null;
    }
    this.bossId = safeId;
    this.activeDef = BOSS_ROSTER[safeId];
    this.kind =
      this.activeDef.moduleCount >= 6
        ? BossKind.RING_DREADNOUGHT
        : BossKind.ASPHODEL_LEVIATHAN;
    this.activeRig = buildBossRigById(safeId);
    this.group.add(this.activeRig.group);
    (this.bossHalo.material as THREE.MeshBasicMaterial).color.setHex(
      this.activeDef.primaryColor,
    );
    const hRad = this.activeDef.outerRadius * 1.95;
    this.bossHalo.scale.set(hRad, 1, hRad);
  }

  public getBossName(): string {
    return this.activeDef.name;
  }

  public getPrimaryColor(): number {
    return this.activeDef.primaryColor;
  }

  public getBannerCss(): string {
    return this.activeDef.bannerCss;
  }

  public spawnForWave(
    wave: number,
    forceKind?: BossKind,
    forceId?: number,
    centerX = 0,
    centerZ = 0,
  ): void {
    let chosenId: number;
    if (forceId !== undefined) {
      chosenId = forceId;
    } else if (forceKind !== undefined) {
      chosenId = forceKind === BossKind.RING_DREADNOUGHT ? 0 : 1;
    } else {
      chosenId = this.nextBossId();
    }

    this.loadRig(chosenId);
    const def = this.activeDef;
    const scale = 1 + Math.max(0, Math.floor(wave / 4) - 1) * 0.38;

    this.modulesMax = Math.round(135 * def.moduleHpScale * scale);
    this.modulesHp = Array.from({ length: def.moduleCount }, () => this.modulesMax);
    this.coreMax = Math.round(620 * def.coreHpScale * scale);
    this.coreHp = this.coreMax;
    this.syncAggregateHp();

    if (this.activeRig) {
      this.activeRig.modules.forEach((m) => (m.visible = true));
      if (this.activeRig.coreRays) this.activeRig.coreRays.visible = false;
    }

    this.anchorX = centerX;
    this.anchorZ = centerZ;
    this.x = centerX;
    this.z = centerZ - 15;
    this.timer = 0;
    this.patternTimer = 0.95;
    this.secondaryTimer = 1.9;
    this.dashTimer = 3.2;
    this.dashActive = false;
    this.hitFlash = 0;
    this.group.position.set(this.x, 2.0, this.z);
    this.group.rotation.set(0, 0, 0);
    this.group.scale.setScalar(1.0);
    this.active = true;
    this.group.visible = true;
  }

  public syncAggregateHp(): void {
    const aliveSum = this.modulesHp.reduce((a, b) => a + b, 0);
    const totalMax = Math.max(1, this.modulesHp.length * this.modulesMax);
    this.outerHp = aliveSum;
    this.outerMax = totalMax;
    this.midHp = 0;
    this.midMax = 1;
    this.innerHp = 0;
    this.innerMax = 1;
  }

  public getAliveModuleCount(): number {
    let n = 0;
    for (let i = 0; i < this.modulesHp.length; i++) {
      if (this.modulesHp[i] > 0) n++;
    }
    return n;
  }

  public getModuleWorldPos(idx: number, out = _tmpModWorld): THREE.Vector3 {
    const obj = this.activeRig?.modules[idx];
    if (!obj) return out.set(this.x, 1.5, this.z);
    this.group.updateMatrixWorld(true);
    return obj.getWorldPosition(out);
  }

  public hide(): void {
    this.active = false;
    this.group.visible = false;
  }

  public getActiveRadius(): number {
    if (this.getAliveModuleCount() > 0) {
      return this.activeDef.outerRadius;
    }
    return this.activeDef.coreRadius;
  }

  public applyNetworkState(
    kind: BossKind,
    x: number,
    z: number,
    coreHp: number,
    coreMax: number,
    modulesHp: number[],
    modulesMax: number,
    bossId?: number,
  ): void {
    const targetId =
      bossId !== undefined ? bossId : kind === BossKind.RING_DREADNOUGHT ? 0 : 1;
    this.loadRig(targetId);
    this.x = x;
    this.z = z;
    this.coreHp = coreHp;
    this.coreMax = coreMax;
    this.modulesHp = modulesHp;
    this.modulesMax = modulesMax;
    this.syncAggregateHp();

    if (this.activeRig) {
      for (let i = 0; i < this.activeRig.modules.length; i++) {
        this.activeRig.modules[i].visible = (modulesHp[i] ?? 0) > 0;
      }
    }
    this.group.position.set(x, 2.0, z);
    this.active = true;
    this.group.visible = true;
  }

  public takeDamageAt(
    wx: number,
    wz: number,
    amount: number,
    bulletColor?: ShapeType,
  ): { destroyedRing: number | null; destroyedModuleLabel: string | null; defeated: boolean } {
    this.hitFlash = 0.08;
    const mods = this.activeRig?.modules ?? [];
    const aliveCount = this.getAliveModuleCount();

    // Prioritize hitting nearby alive peripheral module / shield segment
    let bestIdx = -1;
    let bestDistSq = 2.6 * 2.6;
    for (let i = 0; i < this.modulesHp.length; i++) {
      if (this.modulesHp[i] <= 0) continue;
      const wp = this.getModuleWorldPos(i, _tmpModWorld);
      const dx = wp.x - wx;
      const dz = wp.z - wz;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1) {
      // Zenith Aegis chromatic shield segments resist mismatched colors slightly
      let effDmg = amount;
      if (
        this.activeDef.attackMode === 'zenith_shield' &&
        bulletColor !== undefined &&
        this.activeRig?.shieldSegments?.[bestIdx] &&
        this.activeRig.shieldSegments[bestIdx].colorType !== bulletColor
      ) {
        effDmg *= 0.45;
      }
      this.modulesHp[bestIdx] = Math.max(0, this.modulesHp[bestIdx] - effDmg);
      this.syncAggregateHp();
      if (this.modulesHp[bestIdx] === 0) {
        if (mods[bestIdx]) mods[bestIdx].visible = false;
        return {
          destroyedRing: this.activeDef.primaryColor,
          destroyedModuleLabel: this.activeDef.moduleLabel,
          defeated: false,
        };
      }
      return { destroyedRing: null, destroyedModuleLabel: null, defeated: false };
    }

    // Core damage (reduced by 55% while peripheral modules remain online)
    const dmgScale = aliveCount > 0 ? 0.45 : 1.0;
    this.coreHp = Math.max(0, this.coreHp - amount * dmgScale);
    if (this.coreHp === 0) {
      this.hide();
      return {
        destroyedRing: COLORS.GOLD,
        destroyedModuleLabel: null,
        defeated: true,
      };
    }
    return { destroyedRing: null, destroyedModuleLabel: null, defeated: false };
  }

  public takeDamage(amount: number): { destroyedRing: number | null; defeated: boolean } {
    const res = this.takeDamageAt(this.x, this.z, amount);
    return { destroyedRing: res.destroyedRing, defeated: res.defeated };
  }

  public update(dt: number, px: number, pz: number, projectiles: ProjectilePool): void {
    if (!this.active || !this.activeRig) return;
    this.timer += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    const def = this.activeDef;
    const mode = def.attackMode;
    const alive = this.getAliveModuleCount();
    const rig = this.activeRig;

    // Gentle endless-space tether: boss smoothly orbits around the player so you never lose it
    const distFromPlayer = Math.hypot(this.x - px, this.z - pz);
    if (distFromPlayer > 30) {
      this.anchorX = px;
      this.anchorZ = pz;
    } else {
      this.anchorX += (px - this.anchorX) * Math.min(1, dt * 0.42);
      this.anchorZ += (pz - this.anchorZ) * Math.min(1, dt * 0.42);
    }

    // Movement choreography
    if (mode === 'valkyrie_dash' || mode === 'juggernaut_ram') {
      if (this.dashActive) {
        this.x += this.dashVx * dt;
        this.z += this.dashVz * dt;
        this.dashTimer -= dt;
        if (this.dashTimer <= 0) {
          this.dashActive = false;
          this.dashTimer = 2.6;
        }
      } else {
        const orbitX = this.anchorX + Math.sin(this.timer * 0.55) * 12;
        const orbitZ = this.anchorZ - 12 + Math.cos(this.timer * 0.4) * 5;
        this.x += (orbitX - this.x) * Math.min(1, dt * 1.15);
        this.z += (orbitZ - this.z) * Math.min(1, dt * 1.15);
        this.dashTimer -= dt;
        if (this.dashTimer <= 0) {
          const ang = Math.atan2(pz - this.z, px - this.x);
          const spd = mode === 'valkyrie_dash' ? 22 : 16;
          this.dashVx = Math.cos(ang) * spd;
          this.dashVz = Math.sin(ang) * spd;
          this.dashActive = true;
          this.dashTimer = 0.65;
        }
      }
      this.group.rotation.y = Math.atan2(this.x - px, this.z - pz) + Math.PI;
    } else {
      const orbitR = def.outerRadius > 6.8 ? 13.5 : 11.5;
      const spd = mode === 'catalyst_pinwheel' ? 0.55 : mode === 'broadside' ? 0.3 : 0.38;
      const targetX = this.anchorX + Math.sin(this.timer * spd) * orbitR * 0.72;
      const targetZ = this.anchorZ - 11.5 + Math.cos(this.timer * spd * 0.7) * 5.2;
      this.x += (targetX - this.x) * Math.min(1, dt * 0.9);
      this.z += (targetZ - this.z) * Math.min(1, dt * 0.9);
      if (mode !== 'mandala_ring' && mode !== 'protocol_zero') {
        this.group.rotation.y = Math.sin(this.timer * 0.35) * 0.22;
      }
    }

    this.group.position.set(this.x, 2.0 + Math.sin(this.timer * 1.55) * 0.24, this.z);

    // Rig animations
    rig.core.rotation.x += dt * 1.2;
    rig.core.rotation.y -= dt * 1.6;
    if (rig.coreHalo) {
      rig.coreHalo.rotation.z += dt * 1.65;
    }
    rig.spinFast.forEach((o, idx) => {
      o.rotation.y += dt * (idx % 2 === 0 ? 1.4 : -1.25);
    });
    rig.spinCounter.forEach((o, idx) => {
      o.rotation.y -= dt * (idx % 2 === 0 ? 0.55 : -0.65);
    });
    if (rig.engineGlows) {
      rig.engineGlows.forEach((eng, idx) => {
        const s = 0.85 + Math.sin(this.timer * 28 + idx) * 0.18;
        eng.scale.set(1, 1, s);
      });
    }
    if (rig.coreRays) {
      const threshold = Math.max(1, Math.floor(def.moduleCount * 0.5));
      if (alive <= threshold) {
        rig.coreRays.visible = true;
        const boost = 0.7 + (def.moduleCount - alive) * 0.11 + Math.sin(this.timer * 7) * 0.12;
        rig.coreRays.scale.setScalar(Math.min(2.2, boost));
        rig.coreRays.rotation.y += dt * 1.4;
      } else {
        rig.coreRays.visible = false;
      }
    }

    // Track turret heads toward player on Architect rig
    if (rig.turretHeads && rig.spinCounter.length > 0) {
      this.group.updateMatrixWorld(true);
      const parentRotY = rig.spinCounter[0].rotation.y + this.group.rotation.y;
      for (let i = 0; i < rig.turretHeads.length; i++) {
        if ((this.modulesHp[i] ?? 0) <= 0) continue;
        const wp = this.getModuleWorldPos(i, _tmpModWorld);
        const desired = Math.atan2(wp.x - px, wp.z - pz) - parentRotY;
        const head = rig.turretHeads[i];
        let diff = desired - head.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        head.rotation.y += diff * Math.min(1, dt * 4.5);
      }
    }

    // Bespoke Attack Choreography across all 24 bosses
    const colors: ShapeType[] = [ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE];
    const aimAngle = Math.atan2(pz - this.z, px - this.x);

    this.patternTimer -= dt;
    if (this.patternTimer <= 0) {
      if (mode === 'protocol_zero') {
        this.patternTimer = alive > 0 ? 0.62 : 0.42;
        const arms = alive > 0 ? 9 : 12;
        const base = this.timer * 2.2;
        for (let i = 0; i < arms; i++) {
          const a = base + (i / arms) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 10.2,
            Math.sin(a) * 10.2,
            colors[i % 3],
            true,
            0.44,
            undefined,
            true,
          );
        }
      } else if (mode === 'eclipse_gravity') {
        this.patternTimer = alive > 0 ? 0.92 : 0.56;
        const n = 8;
        for (let i = 0; i < n; i++) {
          const a = this.timer * 1.9 + (i / n) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x + Math.cos(a) * 2.5,
            this.z + Math.sin(a) * 2.5,
            Math.cos(a + 0.5) * 9.0,
            Math.sin(a + 0.5) * 9.0,
            i % 2 === 0 ? ShapeType.CIRCLE : ShapeType.SQUARE,
            true,
            0.42,
            def.primaryColor,
          );
        }
      } else if (mode === 'scorpion_rapid' || mode === 'trident_lance') {
        this.patternTimer = alive > 0 ? 0.58 : 0.36;
        const spread = mode === 'trident_lance' ? 3 : 2;
        for (let i = -spread; i <= spread; i++) {
          const a = aimAngle + i * (mode === 'trident_lance' ? 0.14 : 0.11);
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 13.8,
            Math.sin(a) * 13.8,
            ShapeType.TRIANGLE,
            true,
            0.36,
            def.primaryColor,
          );
        }
      } else if (mode === 'hydra_arcs' || mode === 'kraken_sweep' || mode === 'broadside') {
        this.patternTimer = alive > 0 ? 1.1 : 0.65;
        const count = alive > 0 ? 6 : 9;
        for (let i = 0; i < count; i++) {
          const a = aimAngle + (i - (count - 1) / 2) * 0.19;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 10.6,
            Math.sin(a) * 10.6,
            colors[i % 3],
            true,
            0.42,
          );
        }
      } else if (mode === 'catalyst_pinwheel' || mode === 'astral_bloom' || mode === 'triple_gyro') {
        this.patternTimer = alive > 0 ? 0.72 : 0.45;
        const spokes = mode === 'triple_gyro' ? 6 : 8;
        const base = this.timer * (mode === 'catalyst_pinwheel' ? 3.1 : 2.1);
        for (let i = 0; i < spokes; i++) {
          const a = base + (i / spokes) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 9.5,
            Math.sin(a) * 9.5,
            colors[i % 3],
            true,
            0.4,
            i % 2 === 0 ? def.primaryColor : def.secondaryColor,
          );
        }
      } else {
        // Default radial/module volley (Architect, Citadel, Monolith, Seraph, Solar, Omega, etc.)
        this.patternTimer = alive > 0 ? 1.05 : 0.58;
        if (alive > 0 && rig.modules.length > 0) {
          for (let i = 0; i < rig.modules.length; i++) {
            if ((this.modulesHp[i] ?? 0) <= 0) continue;
            const wp = this.getModuleWorldPos(i, _tmpModWorld);
            const ang = Math.atan2(wp.z - this.z, wp.x - this.x);
            const sh = colors[i % 3];
            projectiles.spawnEnemyShot(
              wp.x,
              wp.z,
              Math.cos(ang) * 8.8,
              Math.sin(ang) * 8.8,
              sh,
              true,
              sh === ShapeType.SQUARE ? 0.45 : 0.4,
            );
          }
        } else {
          const base = this.timer * 2.5;
          for (let i = 0; i < 8; i++) {
            const a = base + (i / 8) * Math.PI * 2;
            projectiles.spawnEnemyShot(
              this.x,
              this.z,
              Math.cos(a) * 10.0,
              Math.sin(a) * 10.0,
              colors[i % 3],
              true,
              0.42,
              undefined,
              true,
            );
          }
        }
      }
    }

    // Secondary signature attack (raider spawns, amber broadsides, supernova rings)
    this.secondaryTimer -= dt;
    if (this.secondaryTimer <= 0) {
      if (mode === 'harbinger_spawn' || mode === 'phalanx_drones') {
        this.secondaryTimer = 5.4;
        if (this.onSpawnRaider) {
          this.onSpawnRaider(this.x - 4.5, this.z + 2.5);
          this.onSpawnRaider(this.x + 4.5, this.z + 2.5);
        }
      } else if (mode === 'broadside' || mode === 'foundry_molten' || mode === 'solar_mortar') {
        this.secondaryTimer = alive > 0 ? 2.1 : 1.3;
        for (const side of [-1, 1]) {
          for (let j = -1; j <= 1; j++) {
            projectiles.spawnEnemyShot(
              this.x + side * 5.2,
              this.z + j * 1.1,
              side * 7.8,
              3.4 + j * 1.8,
              ShapeType.SQUARE,
              true,
              0.46,
              def.primaryColor,
            );
          }
        }
      } else if (mode === 'supernova_pulse' || mode === 'protocol_zero') {
        this.secondaryTimer = alive > 0 ? 2.8 : 1.9;
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 7.4,
            Math.sin(a) * 7.4,
            i % 2 === 0 ? ShapeType.CIRCLE : ShapeType.SQUARE,
            true,
            0.46,
            def.primaryColor,
          );
        }
      } else {
        this.secondaryTimer = 3.2;
      }
    }

    this.group.scale.setScalar(this.hitFlash > 0 ? 1.035 : 1.0);
  }

  public dispose(): void {
    this.scene.remove(this.group);
    disposeObjectTree(this.group);
  }
}

/**
 * Pooled 3D CELESTIAL HAZARDS affecting BOTH Player & Enemy mobs:
 * 1. ASTEROID    — Large, slow dark-cratered rock tumbling across arena; crushes player & enemies
 * 2. METEOR      — Fast, smaller magma-fissured rock with fiery orange-red plasma entry trail cone
 * 3. BLACK_HOLE  — Event horizon + warped accretion disk + spiraling InstancedMesh particles
 * 4. SMALL_STAR  — Boiling yellow-orange star + pulsing corona; continuous heat DPS (no gravity pull)
 * 5. BIG_STAR    — Hydrogen-depleting blue-white/red supergiant with shrinking fuel ring;
 *                  compresses for 0.6s then detonates in a colossal SUPERNOVA shockwave!
 */
export const BIG_STAR_LIFETIME = 13.5;
export const BIG_STAR_COMPRESS_START = 12.9;

export class Hazard {
  public active = false;
  public readonly group = new THREE.Group();
  public timer = 0;
  public isLive = false;
  public x = 0;
  public z = 0;
  public vx = 0;
  public vz = 0;
  public radius = 1.4;
  public hp = 60;
  public maxHp = 60;
  public variant = 0; // Big star: 0 = Blue-White, 1 = Red Supergiant; Rocks: seed

  // Big Star Supernova state
  public fuelRatio = 1;
  public compressing = false;
  private chargeTriggered = false;

  // Legacy compatibility properties kept minimal for network helpers
  public colorType: ShapeType = ShapeType.TRIANGLE;
  public horizontal = true;
  public posCoord = 0;
  public sweepDir = 1;
  public readonly tileHalf = 2.6;

  // Asteroid / Meteor visuals
  private meteorMesh: THREE.Mesh | null = null;
  private comaGroup: THREE.Group | null = null;
  private comaMat: THREE.MeshBasicMaterial | null = null;
  private rotSpeedX = 0.8;
  private rotSpeedY = 1.1;
  private rotSpeedZ = 0.5;

  // Black hole visuals
  private accretionMat: THREE.ShaderMaterial | null = null;
  private accretionPlane: THREE.Mesh | null = null;
  private bhCore: THREE.Mesh | null = null;
  private bhRing: THREE.Mesh | null = null;
  private bhParticles: THREE.InstancedMesh | null = null;
  private bhParticleSeeds: Array<{ ang: number; r: number; spd: number; y: number }> = [];

  // Star visuals
  private starMesh: THREE.Mesh | null = null;
  private starMat: THREE.ShaderMaterial | null = null;
  private coronaMat: THREE.ShaderMaterial | null = null;
  private coronaMesh: THREE.Mesh | null = null;
  private fuelRingMat: THREE.ShaderMaterial | null = null;
  private fuelRingMesh: THREE.Mesh | null = null;
  private flareInst: THREE.InstancedMesh | null = null;
  private wellRing: THREE.Mesh | null = null;
  private heatRing: THREE.Mesh | null = null;

  public coreRadius = 1.1;
  public heatRadius = 3.7;
  public pullRadius = 7.4;
  public blastRadius = 13.8;

  constructor(
    public readonly kind: HazardKind,
    private readonly scene: THREE.Scene,
    seed = 0,
  ) {
    this.variant = seed;

    if (kind === HazardKind.ASTEROID) {
      const geo = createAsteroidGeometry(seed + 11);
      const mat = new THREE.MeshStandardMaterial({
        color: 0x9aa4b5,
        map: entityTexPack?.rockMap ?? undefined,
        bumpMap: entityTexPack?.rockBumpMap ?? undefined,
        bumpScale: 0.24,
        roughness: 0.78,
        metalness: 0.2,
        emissive: 0x1e2433,
        emissiveIntensity: 0.16,
      });
      this.meteorMesh = new THREE.Mesh(geo, mat);
      this.group.add(this.meteorMesh);
      this.radius = 2.0;
    } else if (kind === HazardKind.METEOR) {
      const geo = createAsteroidGeometry(seed);
      const mat = new THREE.MeshStandardMaterial({
        color: 0xc9703a,
        map: entityTexPack?.rockMap ?? undefined,
        bumpMap: entityTexPack?.rockBumpMap ?? undefined,
        bumpScale: 0.2,
        roughness: 0.62,
        metalness: 0.22,
        emissive: 0xff5500,
        emissiveIntensity: 0.78,
      });
      this.meteorMesh = new THREE.Mesh(geo, mat);
      this.group.add(this.meteorMesh);

      // Fiery orange-red plasma entry trail coma cone trailing behind velocity
      this.comaGroup = new THREE.Group();
      this.comaMat = new THREE.MeshBasicMaterial({
        color: 0xff6218,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      });
      const outerCone = new THREE.ConeGeometry(1.12, 4.4, 12, 1, true);
      outerCone.rotateX(-Math.PI / 2);
      outerCone.translate(0, 0, -2.0);
      this.comaGroup.add(new THREE.Mesh(outerCone, this.comaMat));

      const innerCone = new THREE.ConeGeometry(0.62, 2.8, 10, 1, true);
      innerCone.rotateX(-Math.PI / 2);
      innerCone.translate(0, 0, -1.2);
      this.comaGroup.add(
        new THREE.Mesh(
          innerCone,
          new THREE.MeshBasicMaterial({
            color: 0xffe066,
            transparent: true,
            opacity: 0.78,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
            toneMapped: false,
          }),
        ),
      );

      // Leading fiery bow-shock shell
      const bow = new THREE.Mesh(
        new THREE.SphereGeometry(1.06, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshBasicMaterial({
          color: 0xffaa33,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
      );
      bow.rotation.x = Math.PI / 2;
      bow.position.z = 0.08;
      this.comaGroup.add(bow);

      this.group.add(this.comaGroup);
      this.radius = 1.05;
    } else if (kind === HazardKind.BLACK_HOLE) {
      this.pullRadius = 7.4;
      this.coreRadius = 1.0;

      // Pitch-black event horizon sphere
      this.bhCore = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 22, 16),
        new THREE.MeshBasicMaterial({ color: 0x010006 }),
      );
      this.bhCore.position.y = 0.55;
      this.group.add(this.bhCore);

      // Photon ring outline (NormalBlending dark-violet/indigo, no additive white blowout)
      this.bhRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.06, 0.085, 10, 36),
        new THREE.MeshStandardMaterial({
          color: 0x6d28d9,
          emissive: 0x7c3aed,
          emissiveIntensity: 0.30,
          roughness: 0.35,
          metalness: 0.2,
          transparent: true,
          opacity: 0.55,
          blending: THREE.NormalBlending,
          depthWrite: false,
        }),
      );
      this.bhRing.position.y = 0.55;
      this.bhRing.rotation.x = Math.PI * 0.42;
      this.group.add(this.bhRing);

      // Warped relativistic accretion disk shader (NormalBlending translucent violet/indigo)
      this.accretionMat = createAccretionDiskMaterial();
      const diskGeo = new THREE.PlaneGeometry(11.6, 11.6);
      diskGeo.rotateX(-Math.PI / 2);
      this.accretionPlane = new THREE.Mesh(diskGeo, this.accretionMat);
      this.accretionPlane.position.y = 0.14;
      this.group.add(this.accretionPlane);

      // 40 spiraling accretion debris particles in ONE InstancedMesh draw call
      const pGeo = new THREE.OctahedronGeometry(0.14, 0);
      const pMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.55,
        blending: THREE.NormalBlending,
        depthWrite: false,
      });
      const count = 40;
      this.bhParticles = new THREE.InstancedMesh(pGeo, pMat, count);
      this.bhParticles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.bhParticles.frustumCulled = false;
      for (let i = 0; i < count; i++) {
        this.bhParticleSeeds.push({
          ang: (i / count) * Math.PI * 2 * 3,
          r: 1.3 + (i / count) * 5.2,
          spd: 1.8 + (i % 5) * 0.45,
          y: 0.18 + (i % 4) * 0.14,
        });
        _color.setHex(i % 3 === 0 ? 0xa855f7 : i % 3 === 1 ? 0x6d28d9 : 0x4f46e5);
        this.bhParticles.setColorAt(i, _color);
      }
      if (this.bhParticles.instanceColor) this.bhParticles.instanceColor.needsUpdate = true;
      this.group.add(this.bhParticles);
    } else if (kind === HazardKind.SMALL_STAR) {
      this.coreRadius = 1.15;
      this.heatRadius = 3.7;
      this.radius = this.heatRadius;

      this.starMat = createStarSurfaceMaterial(0xffd24c, 0xff5a00, 0xffe4b5);
      this.starMesh = new THREE.Mesh(new THREE.SphereGeometry(1.08, 22, 16), this.starMat);
      this.starMesh.position.y = 0.9;
      this.group.add(this.starMesh);

      this.coronaMat = createStarCoronaMaterial(0xf59e0b);
      this.coronaMesh = new THREE.Mesh(new THREE.SphereGeometry(1.78, 20, 14), this.coronaMat);
      this.coronaMesh.position.y = 0.9;
      this.group.add(this.coronaMesh);

      // Clean semi-transparent heat-hazard perimeter ring on floor
      const ringGeo = new THREE.RingGeometry(this.heatRadius - 0.14, this.heatRadius, 48).rotateX(-Math.PI / 2);
      this.heatRing = new THREE.Mesh(
        ringGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff8822,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          depthWrite: false,
        }),
      );
      this.heatRing.position.y = 0.06;
      this.group.add(this.heatRing);

      // Solar flare orbiting sparks (1 InstancedMesh)
      const fGeo = new THREE.OctahedronGeometry(0.16, 0);
      const fMat = new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.55,
        blending: THREE.NormalBlending,
        depthWrite: false,
      });
      this.flareInst = new THREE.InstancedMesh(fGeo, fMat, 18);
      this.flareInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.flareInst.frustumCulled = false;
      this.group.add(this.flareInst);
    } else {
      // BIG_STAR — Massive Hydrogen-Depleting Blue-White or Orange-Red Supergiant
      this.coreRadius = 2.05;
      this.pullRadius = 12.6;
      this.heatRadius = 4.6;
      this.blastRadius = 13.8;
      this.radius = this.pullRadius;

      this.starMat = createStarSurfaceMaterial(0x7dd3fc, 0x2563eb, 0xe0f2fe);
      this.starMesh = new THREE.Mesh(new THREE.SphereGeometry(1.98, 26, 20), this.starMat);
      this.starMesh.position.y = 1.25;
      this.group.add(this.starMesh);

      this.coronaMat = createStarCoronaMaterial(0x38bdf8);
      this.coronaMesh = new THREE.Mesh(new THREE.SphereGeometry(3.25, 22, 16), this.coronaMat);
      this.coronaMesh.position.y = 1.25;
      this.group.add(this.coronaMesh);

      // Diegetic Hydrogen Fuel Ring (shrinks steadily from 1.0 -> 0.0 over 12.9s!)
      this.fuelRingMat = createHydrogenRingMaterial(0x38bdf8);
      const fuelGeo = new THREE.RingGeometry(2.65, 3.18, 64).rotateX(-Math.PI / 2);
      this.fuelRingMesh = new THREE.Mesh(fuelGeo, this.fuelRingMat);
      this.fuelRingMesh.position.y = 0.14;
      this.group.add(this.fuelRingMesh);

      // Clean semi-transparent gravity-well perimeter indicator (opacity 0.35)
      const wellGeo = new THREE.RingGeometry(this.pullRadius - 0.22, this.pullRadius, 64).rotateX(-Math.PI / 2);
      this.wellRing = new THREE.Mesh(
        wellGeo,
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.35,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          depthWrite: false,
        }),
      );
      this.wellRing.position.y = 0.05;
      this.group.add(this.wellRing);

      // Lethal core event horizon warning ring (soft cyan-white, NormalBlending)
      const coreRingGeo = new THREE.RingGeometry(this.coreRadius - 0.12, this.coreRadius + 0.14, 48).rotateX(-Math.PI / 2);
      this.heatRing = new THREE.Mesh(
        coreRingGeo,
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.42,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          depthWrite: false,
        }),
      );
      this.heatRing.position.y = 0.07;
      this.group.add(this.heatRing);

      const fGeo = new THREE.OctahedronGeometry(0.22, 0);
      const fMat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.55,
        blending: THREE.NormalBlending,
        depthWrite: false,
      });
      this.flareInst = new THREE.InstancedMesh(fGeo, fMat, 28);
      this.flareInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.flareInst.frustumCulled = false;
      this.group.add(this.flareInst);
    }

    this.group.visible = false;
    scene.add(this.group);
  }

  public isRockHazard(): boolean {
    return this.kind === HazardKind.ASTEROID || this.kind === HazardKind.METEOR;
  }

  public activate(opts?: {
    x?: number;
    z?: number;
    vx?: number;
    vz?: number;
    radius?: number;
    variant?: number;
    colorType?: ShapeType;
    focusX?: number;
    focusZ?: number;
  }): void {
    this.active = true;
    this.timer = 0;
    this.isLive = false;
    this.fuelRatio = 1;
    this.compressing = false;
    this.chargeTriggered = false;
    const fx = opts?.focusX ?? 0;
    const fz = opts?.focusZ ?? 0;

    if (this.kind === HazardKind.ASTEROID || this.kind === HazardKind.METEOR) {
      const isAst = this.kind === HazardKind.ASTEROID;
      const r = opts?.radius ?? (isAst ? 1.65 + Math.random() * 0.7 : 0.88 + Math.random() * 0.4);
      this.radius = r;
      this.maxHp = Math.round((isAst ? 95 : 32) * r);
      this.hp = this.maxHp;
      if (opts?.x !== undefined && opts?.z !== undefined) {
        this.x = opts.x;
        this.z = opts.z;
      } else {
        const ang = Math.random() * Math.PI * 2;
        const spawnR = 30 + Math.random() * 8;
        this.x = fx + Math.cos(ang) * spawnR;
        this.z = fz + Math.sin(ang) * spawnR;
      }
      if (opts?.vx !== undefined && opts?.vz !== undefined) {
        this.vx = opts.vx;
        this.vz = opts.vz;
      } else {
        const tx = fx + (Math.random() - 0.5) * 18;
        const tz = fz + (Math.random() - 0.5) * 14;
        const ang = Math.atan2(tz - this.z, tx - this.x);
        const spd = isAst ? 2.4 + Math.random() * 1.8 : 8.2 + Math.random() * 4.2;
        this.vx = Math.cos(ang) * spd;
        this.vz = Math.sin(ang) * spd;
      }
      this.rotSpeedX = (Math.random() - 0.5) * (isAst ? 0.9 : 3.2);
      this.rotSpeedY = (Math.random() - 0.5) * (isAst ? 1.1 : 3.6);
      this.rotSpeedZ = (Math.random() - 0.5) * (isAst ? 0.7 : 2.8);
      if (this.meteorMesh) {
        this.meteorMesh.scale.setScalar(this.radius);
      }
      if (this.comaGroup) {
        this.comaGroup.scale.setScalar(this.radius);
        this.comaGroup.rotation.y = Math.atan2(this.vx, this.vz);
      }
      this.isLive = true;
      this.group.position.set(this.x, isAst ? 1.15 : 0.92, this.z);
    } else if (this.kind === HazardKind.BLACK_HOLE) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 14;
      this.x = opts?.x ?? fx + Math.cos(ang) * dist;
      this.z = opts?.z ?? fz + Math.sin(ang) * dist;
      this.group.position.set(this.x, 0, this.z);
    } else if (this.kind === HazardKind.SMALL_STAR) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 16;
      this.x = opts?.x ?? fx + Math.cos(ang) * dist;
      this.z = opts?.z ?? fz + Math.sin(ang) * dist;
      this.group.position.set(this.x, 0, this.z);
    } else {
      // BIG_STAR — alternate Blue-White (0) & Orange-Red Supergiant (1)
      this.variant = opts?.variant ?? (Math.random() < 0.5 ? 0 : 1);
      const ang = Math.random() * Math.PI * 2;
      const dist = 11 + Math.random() * 11;
      this.x = opts?.x ?? fx + Math.cos(ang) * dist;
      this.z = opts?.z ?? fz + Math.sin(ang) * dist;
      const isBlue = this.variant === 0;
      if (this.starMat) {
        this.starMat.uniforms.uCore.value.setHex(isBlue ? 0xd8f5ff : 0xffaa42);
        this.starMat.uniforms.uEdge.value.setHex(isBlue ? 0x2a7bff : 0xc2200a);
        this.starMat.uniforms.uHot.value.setHex(isBlue ? 0xffffff : 0xfff0b0);
      }
      if (this.coronaMat) {
        this.coronaMat.uniforms.uColor.value.setHex(isBlue ? 0x66d4ff : 0xff6220);
      }
      if (this.fuelRingMat) {
        this.fuelRingMat.uniforms.uColor.value.setHex(isBlue ? 0x66d4ff : 0xff9a36);
        this.fuelRingMat.uniforms.uFuel.value = 1.0;
      }
      if (this.wellRing) {
        (this.wellRing.material as THREE.MeshBasicMaterial).color.setHex(
          isBlue ? 0x66d4ff : 0xff7036,
        );
      }
      if (this.flareInst) {
        (this.flareInst.material as THREE.MeshBasicMaterial).color.setHex(
          isBlue ? 0xbbeeff : 0xffbe66,
        );
      }
      this.group.position.set(this.x, 0, this.z);
    }

    this.group.visible = true;
    this.animateVisuals(0, this.isLive);
  }

  public release(): void {
    this.active = false;
    this.isLive = false;
    this.compressing = false;
    this.chargeTriggered = false;
    this.group.visible = false;
  }

  public takeDamage(amount: number): boolean {
    if (!this.isRockHazard()) return false;
    this.hp -= amount;
    if (this.hp <= 0) {
      this.release();
      return true;
    }
    return false;
  }

  private animateVisuals(timer: number, isLive: boolean): void {
    if (this.kind === HazardKind.ASTEROID || this.kind === HazardKind.METEOR) {
      const isAst = this.kind === HazardKind.ASTEROID;
      if (this.meteorMesh) {
        this.meteorMesh.rotation.x = timer * this.rotSpeedX;
        this.meteorMesh.rotation.y = timer * this.rotSpeedY;
        this.meteorMesh.rotation.z = timer * this.rotSpeedZ;
      }
      if (this.comaGroup) {
        this.comaGroup.rotation.y = Math.atan2(this.vx, this.vz);
        const flicker = 0.92 + Math.sin(timer * 42 + this.variant) * 0.14;
        this.comaGroup.scale.set(this.radius, this.radius, this.radius * flicker);
      }
      this.group.position.set(
        this.x,
        (isAst ? 1.15 : 0.92) + Math.sin(timer * (isAst ? 1.8 : 3.5) + this.variant) * 0.08,
        this.z,
      );
    } else if (this.kind === HazardKind.BLACK_HOLE) {
      const maxLife = 8.5;
      const enter = Math.min(1, timer / 0.6);
      const exit = timer > maxLife - 1.2 ? Math.max(0, (maxLife - timer) / 1.2) : 1;
      const s = enter * exit;
      if (this.accretionMat) {
        this.accretionMat.uniforms.uTime.value = timer;
        this.accretionMat.uniforms.uFade.value = s;
      }
      if (this.accretionPlane) this.accretionPlane.scale.setScalar(Math.max(0.05, s));
      if (this.bhCore) this.bhCore.scale.setScalar(Math.max(0.05, s));
      if (this.bhRing) {
        this.bhRing.scale.setScalar(Math.max(0.05, s));
        this.bhRing.rotation.z = timer * 1.4;
      }
      if (this.bhParticles) {
        for (let i = 0; i < this.bhParticleSeeds.length; i++) {
          const ps = this.bhParticleSeeds[i];
          const frac = ((timer * 0.42 * ps.spd + i / this.bhParticleSeeds.length) % 1);
          const rad = (1.1 + (1 - frac) * 5.6) * s;
          const ang = ps.ang + timer * (2.6 + (1 - frac) * 2.5);
          _pos.set(Math.cos(ang) * rad, ps.y + frac * 0.45, Math.sin(ang) * rad);
          _euler.set(timer * 2, ang, 0);
          _quat.setFromEuler(_euler);
          const sc = (0.65 + (1 - frac) * 0.75) * s;
          _scale.set(sc, sc, sc);
          _mat4.compose(_pos, _quat, _scale);
          this.bhParticles.setMatrixAt(i, _mat4);
        }
        this.bhParticles.instanceMatrix.needsUpdate = true;
      }
    } else {
      // SMALL_STAR or BIG_STAR
      const isBig = this.kind === HazardKind.BIG_STAR;
      const enter = Math.min(1, timer / 0.75);
      let s = enter;
      let strobe = 1.0;

      if (!isBig) {
        const exit = timer > 9.0 - 1.3 ? Math.max(0, (9.0 - timer) / 1.3) : 1;
        s = enter * exit;
      } else {
        // Hydrogen Fuel Ring smoothly shrinks from 1.0 -> 0.0 over 12.9s
        this.fuelRatio = Math.max(0, 1 - timer / BIG_STAR_COMPRESS_START);
        this.compressing = timer >= BIG_STAR_COMPRESS_START;
        if (this.compressing) {
          const cProg = Math.min(1, (timer - BIG_STAR_COMPRESS_START) / (BIG_STAR_LIFETIME - BIG_STAR_COMPRESS_START));
          s = 1.0 - cProg * 0.72;
          strobe = 1.0 + Math.abs(Math.sin(timer * 48)) * 0.55;
        }
        if (this.fuelRingMat) {
          this.fuelRingMat.uniforms.uTime.value = timer;
          this.fuelRingMat.uniforms.uFuel.value = this.fuelRatio;
          this.fuelRingMat.uniforms.uFade.value = this.compressing ? Math.max(0, 1 - (timer - BIG_STAR_COMPRESS_START) * 2.5) : enter;
        }
        if (this.fuelRingMesh) {
          this.fuelRingMesh.scale.setScalar(Math.max(0.25, enter * (this.compressing ? s : 1)));
        }
      }

      if (this.starMat) {
        this.starMat.uniforms.uTime.value = timer;
        this.starMat.uniforms.uPulse.value = isLive
          ? (0.94 + Math.sin(timer * (this.compressing ? 26 : 6)) * 0.08) * strobe
          : 0.72;
      }
      if (this.coronaMat) {
        this.coronaMat.uniforms.uTime.value = timer;
        this.coronaMat.uniforms.uFade.value = Math.min(1, s * (this.compressing ? 1.15 : 1));
      }
      if (this.starMesh) {
        this.starMesh.scale.setScalar(Math.max(0.05, s));
        this.starMesh.rotation.y = timer * (isBig ? (this.compressing ? 2.4 : 0.35) : 0.6);
      }
      if (this.coronaMesh) {
        const cPulse = 1 + Math.sin(timer * (this.compressing ? 24 : 4.5)) * 0.06;
        this.coronaMesh.scale.setScalar(Math.max(0.05, s * cPulse));
      }
      if (this.heatRing) {
        (this.heatRing.material as THREE.MeshBasicMaterial).opacity =
          (isBig ? (this.compressing ? 0.56 : 0.36) : 0.28) * enter + Math.sin(timer * (this.compressing ? 36 : 10)) * 0.07 * enter;
        this.heatRing.scale.setScalar(Math.max(0.05, s));
      }
      if (this.wellRing) {
        const wMat = this.wellRing.material as THREE.MeshBasicMaterial;
        if (this.compressing) {
          wMat.color.setHex(0xfde68a);
          wMat.opacity = 0.38 + Math.abs(Math.sin(timer * 32)) * 0.22;
          const cProg = Math.min(1, (timer - BIG_STAR_COMPRESS_START) / (BIG_STAR_LIFETIME - BIG_STAR_COMPRESS_START));
          this.wellRing.scale.setScalar(Math.max(0.22, 1.0 - cProg * 0.65));
        } else {
          wMat.color.setHex(this.variant === 0 ? 0x38bdf8 : 0xf97316);
          wMat.opacity = (0.28 + Math.sin(timer * 5.2) * 0.07) * enter;
          this.wellRing.scale.setScalar(Math.max(0.05, enter));
        }
      }
      if (this.flareInst) {
        const cnt = this.flareInst.count;
        const baseR = isBig ? 2.2 * s : 1.35 * s;
        const maxR = isBig ? 4.4 * s : 2.6 * s;
        for (let i = 0; i < cnt; i++) {
          const cyc = (timer * (isBig ? (this.compressing ? 2.0 : 0.75) : 0.95) + i / cnt) % 1;
          const ang = (i / cnt) * Math.PI * 2 + timer * (i % 2 === 0 ? 1.4 : -1.1);
          const rad = baseR + cyc * (maxR - baseR);
          _pos.set(Math.cos(ang) * rad, (isBig ? 1.25 : 0.9) + Math.sin(cyc * Math.PI) * 0.6, Math.sin(ang) * rad);
          _euler.set(timer * 3, ang, timer * 2);
          _quat.setFromEuler(_euler);
          const sc = Math.sin(cyc * Math.PI) * (isBig ? 1.25 : 0.9) * Math.max(0.25, s);
          _scale.set(sc, sc, sc);
          _mat4.compose(_pos, _quat, _scale);
          this.flareInst.setMatrixAt(i, _mat4);
        }
        this.flareInst.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public update(dt: number): { imploded?: boolean; supernovaCharge?: boolean; supernova?: boolean } {
    if (!this.active) return {};
    this.timer += dt;

    if (this.isRockHazard()) {
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      this.isLive = true;
      if (this.timer > 22.0) {
        this.release();
        return {};
      }
      this.animateVisuals(this.timer, true);
    } else if (this.kind === HazardKind.BLACK_HOLE) {
      this.isLive = this.timer > 0.55;
      this.animateVisuals(this.timer, this.isLive);
      if (this.timer >= 8.5) {
        this.release();
        return { imploded: true };
      }
    } else if (this.kind === HazardKind.SMALL_STAR) {
      this.isLive = this.timer > 0.7;
      this.animateVisuals(this.timer, this.isLive);
      if (this.timer >= 9.0) {
        this.release();
      }
    } else {
      // BIG_STAR — hydrogen depletion -> 0.6s compression warning -> SUPERNOVA detonation
      this.isLive = this.timer > 0.8;
      this.animateVisuals(this.timer, this.isLive);
      if (!this.chargeTriggered && this.timer >= BIG_STAR_COMPRESS_START) {
        this.chargeTriggered = true;
        return { supernovaCharge: true };
      }
      if (this.timer >= BIG_STAR_LIFETIME) {
        this.release();
        return { supernova: true };
      }
    }
    return {};
  }

  public syncClientSnapshot(
    x: number,
    z: number,
    isLive: boolean,
    timer: number,
    radius?: number,
    variant?: number,
  ): void {
    this.x = x;
    this.z = z;
    this.isLive = isLive;
    this.timer = timer;
    if (radius && this.isRockHazard()) {
      this.radius = radius;
      if (this.meteorMesh) this.meteorMesh.scale.setScalar(radius);
      if (this.comaGroup) this.comaGroup.scale.setScalar(radius);
    }
    if (variant !== undefined && this.kind === HazardKind.BIG_STAR && variant !== this.variant) {
      this.variant = variant;
      const isBlue = variant === 0;
      if (this.starMat) {
        this.starMat.uniforms.uCore.value.setHex(isBlue ? 0xd8f5ff : 0xffaa42);
        this.starMat.uniforms.uEdge.value.setHex(isBlue ? 0x2a7bff : 0xc2200a);
        this.starMat.uniforms.uHot.value.setHex(isBlue ? 0xffffff : 0xfff0b0);
      }
      if (this.coronaMat) {
        this.coronaMat.uniforms.uColor.value.setHex(isBlue ? 0x66d4ff : 0xff6220);
      }
      if (this.fuelRingMat) {
        this.fuelRingMat.uniforms.uColor.value.setHex(isBlue ? 0x66d4ff : 0xff9a36);
      }
      if (this.wellRing) {
        (this.wellRing.material as THREE.MeshBasicMaterial).color.setHex(isBlue ? 0x66d4ff : 0xff7036);
      }
    }
    this.group.position.set(x, 0, z);
    this.animateVisuals(timer, isLive);
  }

  public setMobileVisuals(isMobile: boolean): void {
    if (this.coronaMat && this.coronaMat.uniforms.uIntensity) {
      this.coronaMat.uniforms.uIntensity.value = isMobile ? 0.45 : 0.65;
    }
    if (this.starMat && this.starMat.uniforms.uIntensity) {
      this.starMat.uniforms.uIntensity.value = isMobile ? 0.68 : 0.86;
    }
    if (this.accretionMat && this.accretionMat.uniforms.uIntensity) {
      this.accretionMat.uniforms.uIntensity.value = isMobile ? 0.24 : 0.32;
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    if (this.bhParticles) this.bhParticles.dispose();
    if (this.flareInst) this.flareInst.dispose();
    disposeObjectTree(this.group);
  }
}

/**
 * Pre-allocated reusable HazardPool for celestial hazards (zero runtime allocations).
 */
export class HazardPool {
  private readonly asteroids: Hazard[] = [];
  private readonly meteors: Hazard[] = [];
  private readonly blackHoles: Hazard[] = [];
  private readonly smallStars: Hazard[] = [];
  private readonly bigStars: Hazard[] = [];

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i < 6; i++) {
      this.asteroids.push(new Hazard(HazardKind.ASTEROID, scene, i));
      this.meteors.push(new Hazard(HazardKind.METEOR, scene, i));
    }
    for (let i = 0; i < 2; i++) {
      this.blackHoles.push(new Hazard(HazardKind.BLACK_HOLE, scene, i));
      this.smallStars.push(new Hazard(HazardKind.SMALL_STAR, scene, i));
    }
    this.bigStars.push(new Hazard(HazardKind.BIG_STAR, scene, 0));
  }

  public acquire(
    kind: HazardKind,
    opts?: {
      x?: number;
      z?: number;
      vx?: number;
      vz?: number;
      radius?: number;
      variant?: number;
      colorType?: ShapeType;
      focusX?: number;
      focusZ?: number;
    },
  ): Hazard | null {
    let pool: Hazard[];
    if (kind === HazardKind.ASTEROID) pool = this.asteroids;
    else if (kind === HazardKind.METEOR) pool = this.meteors;
    else if (kind === HazardKind.BLACK_HOLE) pool = this.blackHoles;
    else if (kind === HazardKind.SMALL_STAR) pool = this.smallStars;
    else pool = this.bigStars;

    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) {
        pool[i].activate(opts);
        return pool[i];
      }
    }
    return null;
  }

  public releaseAll(): void {
    for (const arr of [this.asteroids, this.meteors, this.blackHoles, this.smallStars, this.bigStars]) {
      for (let i = 0; i < arr.length; i++) {
        arr[i].release();
      }
    }
  }

  public setMobileVisuals(isMobile: boolean): void {
    for (const arr of [this.blackHoles, this.smallStars, this.bigStars]) {
      for (let i = 0; i < arr.length; i++) {
        arr[i].setMobileVisuals(isMobile);
      }
    }
  }

  public dispose(): void {
    for (const arr of [this.asteroids, this.meteors, this.blackHoles, this.smallStars, this.bigStars]) {
      for (let i = 0; i < arr.length; i++) {
        arr[i].dispose();
      }
    }
  }
}
