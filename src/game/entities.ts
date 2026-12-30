import * as THREE from 'three';
import {
  ARENA_HALF_H,
  ARENA_HALF_W,
  COLORS,
  COLOR_HEX,
  EnemyKind,
  HazardKind,
  ShapeType,
} from './types';
import {
  buildArchitectBossMesh,
  buildBulwarkMesh,
  buildDartDroneMesh,
  buildPrismSplitterMesh,
  buildPulseOrbMesh,
  disposeObjectTree,
} from './geometry';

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
}

export class ProjectilePool {
  public readonly group = new THREE.Group();
  public readonly items: Projectile[] = [];

  private readonly geoNeedle: THREE.BufferGeometry;
  private readonly geoCube: THREE.BufferGeometry;
  private readonly geoSphere: THREE.BufferGeometry;
  private readonly geoWave: THREE.BufferGeometry;

  constructor(maxCount = 260) {
    this.geoNeedle = new THREE.CylinderGeometry(0.11, 0.11, 1.35, 8);
    this.geoNeedle.rotateX(Math.PI / 2);
    this.geoCube = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    this.geoSphere = new THREE.SphereGeometry(0.28, 10, 10);
    this.geoWave = new THREE.TorusGeometry(1.0, 0.09, 8, 28);
    this.geoWave.rotateX(Math.PI / 2);

    for (let i = 0; i < maxCount; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS.CYAN,
        emissive: COLORS.CYAN,
        emissiveIntensity: 2.0,
        roughness: 0.18,
        metalness: 0.1,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.geoSphere, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.items.push(new Projectile(mesh, mat));
    }
  }

  public spawnPlayerShot(opts: PlayerFireOptions): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = true;
    p.isShockwave = false;
    p.fromBoss = false;
    p.x = opts.x;
    p.z = opts.z;
    p.vx = opts.vx;
    p.vz = opts.vz;
    p.colorType = opts.colorType;
    p.damage = opts.damage;
    p.radius = opts.radius;
    p.life = 0;
    p.maxLife = opts.life;
    p.pierce = opts.pierce;
    p.reflected = !!opts.isReflected;
    p.hitIds.clear();

    const hex = opts.isReflected ? COLORS.GOLD : COLOR_HEX[opts.colorType];
    p.mat.color.setHex(hex);
    p.mat.emissive.setHex(hex);
    p.mat.emissiveIntensity = opts.isReflected ? 2.6 : 2.1;
    p.mat.opacity = 1;

    if (opts.isFlak) {
      p.mesh.geometry = this.geoCube;
      p.mesh.scale.setScalar(opts.isReflected ? 1.25 : 0.85);
    } else {
      p.mesh.geometry = this.geoNeedle;
      p.mesh.scale.set(opts.isReflected ? 1.3 : 1, 1, opts.isReflected ? 1.3 : 1.15);
    }

    p.mesh.position.set(opts.x, 0.52, opts.z);
    p.mesh.rotation.set(0, Math.atan2(-opts.vx, -opts.vz), 0);
    p.mesh.visible = true;
    return p;
  }

  public spawnCircleShockwave(x: number, z: number, damage: number, maxRadius = 5.4): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = true;
    p.isShockwave = true;
    p.fromBoss = false;
    p.x = x;
    p.z = z;
    p.vx = 0;
    p.vz = 0;
    p.colorType = ShapeType.CIRCLE;
    p.damage = damage;
    p.radius = 0.7;
    p.maxRadius = maxRadius;
    p.life = 0;
    p.maxLife = 0.34;
    p.pierce = true;
    p.reflected = false;
    p.hitIds.clear();

    p.mat.color.setHex(COLORS.MAGENTA);
    p.mat.emissive.setHex(COLORS.MAGENTA);
    p.mat.emissiveIntensity = 2.2;
    p.mat.opacity = 0.9;
    p.mesh.geometry = this.geoWave;
    p.mesh.scale.setScalar(0.7);
    p.mesh.position.set(x, 0.45, z);
    p.mesh.rotation.set(0, 0, 0);
    p.mesh.visible = true;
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
  ): Projectile | null {
    const p = this.acquire();
    if (!p) return null;
    p.active = true;
    p.fromPlayer = false;
    p.isShockwave = false;
    p.fromBoss = fromBoss;
    p.x = x;
    p.z = z;
    p.vx = vx;
    p.vz = vz;
    p.colorType = colorType;
    p.damage = 1;
    p.radius = radius;
    p.life = 0;
    p.maxLife = 7.5;
    p.pierce = false;
    p.reflected = false;
    p.hitIds.clear();

    const hex = COLOR_HEX[colorType];
    p.mat.color.setHex(hex);
    p.mat.emissive.setHex(hex);
    p.mat.emissiveIntensity = fromBoss ? 2.1 : 1.9;
    p.mat.opacity = 1;

    if (colorType === ShapeType.SQUARE) {
      p.mesh.geometry = this.geoCube;
      p.mesh.scale.setScalar(fromBoss ? 1.2 : 1.0);
    } else if (colorType === ShapeType.TRIANGLE) {
      p.mesh.geometry = this.geoNeedle;
      p.mesh.scale.set(1.25, 1.25, 0.92);
    } else {
      p.mesh.geometry = this.geoSphere;
      p.mesh.scale.setScalar(fromBoss ? 1.32 : 1.12);
    }

    p.mesh.position.set(x, 0.56, z);
    p.mesh.rotation.set(0, Math.atan2(-vx, -vz), 0);
    p.mesh.visible = true;
    return p;
  }

  private acquire(): Projectile | null {
    for (let i = 0; i < this.items.length; i++) {
      if (!this.items[i].active) return this.items[i];
    }
    return null;
  }

  public clear(): void {
    for (const p of this.items) {
      p.active = false;
      p.mesh.visible = false;
    }
  }

  public dispose(): void {
    this.geoNeedle.dispose();
    this.geoCube.dispose();
    this.geoSphere.dispose();
    this.geoWave.dispose();
    this.items.forEach((p) => p.mat.dispose());
  }
}

export class Projectile {
  public active = false;
  public fromPlayer = true;
  public isShockwave = false;
  public fromBoss = false;
  public x = 0;
  public z = 0;
  public vx = 0;
  public vz = 0;
  public colorType: ShapeType = ShapeType.TRIANGLE;
  public damage = 1;
  public radius = 0.35;
  public maxRadius = 5.4;
  public life = 0;
  public maxLife = 2;
  public pierce = false;
  public reflected = false;
  public readonly hitIds = new Set<number>();

  constructor(
    public readonly mesh: THREE.Mesh,
    public readonly mat: THREE.MeshStandardMaterial,
  ) {}

  public update(dt: number): void {
    if (!this.active) return;
    this.life += dt;
    if (this.life >= this.maxLife) {
      this.deactivate();
      return;
    }

    if (this.isShockwave) {
      const p = this.life / this.maxLife;
      const eased = 1 - (1 - p) * (1 - p);
      this.radius = 0.7 + (this.maxRadius - 0.7) * eased;
      this.mesh.scale.setScalar(this.radius);
      this.mat.opacity = (1 - p) * 0.92;
      return;
    }

    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.mesh.position.x = this.x;
    this.mesh.position.z = this.z;

    if (!this.fromPlayer && this.colorType === ShapeType.SQUARE) {
      this.mesh.rotation.x += dt * 4;
      this.mesh.rotation.y += dt * 3;
    }

    if (
      Math.abs(this.x) > ARENA_HALF_W + 6 ||
      Math.abs(this.z) > ARENA_HALF_H + 6
    ) {
      this.deactivate();
    }
  }

  public deactivate(): void {
    this.active = false;
    this.mesh.visible = false;
  }
}

export class ShardPickup {
  public active = true;
  public readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshStandardMaterial;
  public life = 0;
  public readonly maxLife = 11;
  public readonly value: number;
  private vx: number;
  private vz: number;

  constructor(
    public x: number,
    public z: number,
    colorHex: number,
    value: number,
    sharedGeo: THREE.BufferGeometry,
  ) {
    this.value = value;
    const angle = Math.random() * Math.PI * 2;
    const spd = 2.5 + Math.random() * 2.5;
    this.vx = Math.cos(angle) * spd;
    this.vz = Math.sin(angle) * spd;

    this.mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 2.0,
      roughness: 0.15,
      metalness: 0.25,
    });
    this.mesh = new THREE.Mesh(sharedGeo, this.mat);
    this.mesh.position.set(x, 0.55, z);
  }

  public update(dt: number, px: number, pz: number, time: number): boolean {
    if (!this.active) return false;
    this.life += dt;
    if (this.life >= this.maxLife) {
      this.active = false;
      return false;
    }

    this.vx *= Math.pow(0.08, dt);
    this.vz *= Math.pow(0.08, dt);

    const dx = px - this.x;
    const dz = pz - this.z;
    const distSq = dx * dx + dz * dz;
    const magnetRange = 6.2;
    if (distSq < magnetRange * magnetRange && distSq > 0.001) {
      const dist = Math.sqrt(distSq);
      const pull = (1 - dist / magnetRange) * 28;
      this.vx += (dx / dist) * pull * dt;
      this.vz += (dz / dist) * pull * dt;
    }

    this.x = THREE.MathUtils.clamp(this.x + this.vx * dt, -ARENA_HALF_W + 0.8, ARENA_HALF_W - 0.8);
    this.z = THREE.MathUtils.clamp(this.z + this.vz * dt, -ARENA_HALF_H + 0.8, ARENA_HALF_H - 0.8);
    this.mesh.position.set(this.x, 0.52 + Math.sin(time * 5 + this.x) * 0.14, this.z);
    this.mesh.rotation.y += dt * 3.4;
    this.mesh.rotation.x += dt * 1.9;

    // Blink near expiration
    if (this.life > this.maxLife - 2.5) {
      this.mesh.visible = Math.floor(this.life * 10) % 2 === 0;
    }
    return distSq < 1.15 * 1.15;
  }

  public dispose(): void {
    this.mat.dispose();
  }
}

let nextEnemyId = 1;

export class Enemy {
  public readonly id = nextEnemyId++;
  public active = true;
  public readonly group: THREE.Group;
  public hp: number;
  public readonly maxHp: number;
  public readonly radius: number;
  public readonly scoreValue: number;
  public readonly colorHex: number;
  public readonly colorType: ShapeType;
  public hitFlash = 0;

  private shootTimer: number;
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
  private pulseShellHalves: THREE.Mesh[] = [];
  private gyroA: THREE.Mesh | null = null;
  private gyroB: THREE.Mesh | null = null;
  private coreMesh: THREE.Mesh | null = null;
  private splitterFrame: THREE.LineSegments | null = null;
  private splitterOrbiters: THREE.Group | null = null;
  private spiralAngle = Math.random() * Math.PI * 2;
  private orbitPhase = Math.random() * Math.PI * 2;

  constructor(
    public readonly kind: EnemyKind,
    public x: number,
    public z: number,
    waveScale = 1,
    parentScene: THREE.Scene,
  ) {
    if (kind === EnemyKind.DART) {
      const built = buildDartDroneMesh();
      this.group = built.group;
      this.dartWingL = built.wingL;
      this.dartWingR = built.wingR;
      this.maxHp = Math.round(28 * waveScale);
      this.radius = 0.78;
      this.scoreValue = 120;
      this.colorHex = COLORS.CYAN;
      this.colorType = ShapeType.TRIANGLE;
      this.shootTimer = 1.6 + Math.random() * 0.8;

      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0.12, 0),
        new THREE.Vector3(0, 0.12, -16),
      ]);
      const lineMat = new THREE.LineBasicMaterial({
        color: COLORS.DANGER,
        transparent: true,
        opacity: 0.75,
      });
      this.telegraphLine = new THREE.Line(lineGeo, lineMat);
      this.telegraphLine.visible = false;
      this.group.add(this.telegraphLine);
    } else if (kind === EnemyKind.BULWARK) {
      const built = buildBulwarkMesh();
      this.group = built.group;
      this.coreMesh = built.core;
      this.bulwarkTurrets = built.turrets;
      this.maxHp = Math.round(105 * waveScale);
      this.radius = 1.2;
      this.scoreValue = 280;
      this.colorHex = COLORS.AMBER;
      this.colorType = ShapeType.SQUARE;
      this.shootTimer = 1.8 + Math.random() * 0.9;
    } else if (kind === EnemyKind.PULSE) {
      const built = buildPulseOrbMesh();
      this.group = built.group;
      this.gyroA = built.gyroA;
      this.gyroB = built.gyroB;
      this.pulseShellHalves = built.shellHalves;
      this.maxHp = Math.round(70 * waveScale);
      this.radius = 1.0;
      this.scoreValue = 240;
      this.colorHex = COLORS.MAGENTA;
      this.colorType = ShapeType.CIRCLE;
      this.shootTimer = 1.4 + Math.random() * 0.8;
    } else if (kind === EnemyKind.SPLITTER) {
      const built = buildPrismSplitterMesh();
      this.group = built.group;
      this.splitterFrame = built.frame;
      this.splitterOrbiters = built.orbiters;
      this.maxHp = Math.round(190 * waveScale);
      this.radius = 1.55;
      this.scoreValue = 650;
      this.colorHex = COLORS.PRISM;
      this.colorType = ShapeType.TRIANGLE;
      this.shootTimer = 0.75;
    } else {
      // Mini drone spawned by Prism Splitter
      const built = buildDartDroneMesh();
      this.group = built.group;
      this.dartWingL = built.wingL;
      this.dartWingR = built.wingR;
      this.group.scale.setScalar(0.72);
      this.maxHp = Math.round(22 * waveScale);
      this.radius = 0.56;
      this.scoreValue = 90;
      this.colorHex = COLORS.PRISM;
      this.colorType = ShapeType.CIRCLE;
      this.shootTimer = 2.0 + Math.random();
    }

    this.hp = this.maxHp;
    this.group.position.set(x, 0.72, z);
    parentScene.add(this.group);
  }

  public takeDamage(amount: number): boolean {
    this.hp -= amount;
    this.hitFlash = 0.1;
    if (this.hp <= 0) {
      this.active = false;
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
    if (!this.active) return;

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
        this.x += dirX * 2.5 * dt;
        this.z += dirZ * 2.5 * dt;
        this.group.rotation.y = Math.atan2(-dirX, -dirZ);
        if (this.stateTimer > 1.25) {
          this.dashPhase = 'charge';
          this.stateTimer = 0;
          this.dashDirX = dirX;
          this.dashDirZ = dirZ;
          if (this.telegraphLine) this.telegraphLine.visible = true;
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
          if (this.telegraphLine) this.telegraphLine.visible = false;
          // Fire a quick cyan dart along dash vector
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            this.dashDirX * 13,
            this.dashDirZ * 13,
            ShapeType.TRIANGLE,
          );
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
      // Heavy fortress slowly advancing and rotating
      const targetDist = 8.5;
      if (dist > targetDist) {
        this.x += dirX * 2.1 * dt;
        this.z += dirZ * 2.1 * dt;
      } else {
        this.x += -dirZ * 1.4 * dt;
        this.z += dirX * 1.4 * dt;
      }
      this.group.rotation.y += dt * 0.7;
      if (this.coreMesh) {
        this.coreMesh.rotation.y -= dt * 1.5;
      }
      this.turretRecoil = Math.max(0, this.turretRecoil - dt * 3.8);
      if (this.bulwarkTurrets.length === 4) {
        const off = 0.98 - this.turretRecoil * 0.28;
        this.bulwarkTurrets[0].position.z = -off;
        this.bulwarkTurrets[1].position.z = off;
        this.bulwarkTurrets[2].position.x = -off;
        this.bulwarkTurrets[3].position.x = off;
      }
      this.shootTimer -= dt;
      if (this.shootTimer <= 0) {
        this.shootTimer = 2.65;
        this.turretRecoil = 1.0;
        // Dense horizontal wall of Amber 3D cubes perpendicular to player
        const perpX = -dirZ;
        const perpZ = dirX;
        for (let i = -2; i <= 2; i++) {
          const ox = perpX * i * 1.15;
          const oz = perpZ * i * 1.15;
          projectiles.spawnEnemyShot(
            this.x + ox,
            this.z + oz,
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
      this.orbitPhase += dt * 0.9;
      const goalX = px + Math.cos(this.orbitPhase) * 9.5;
      const goalZ = pz + Math.sin(this.orbitPhase) * 9.5;
      this.x += (goalX - this.x) * Math.min(1, dt * 0.8);
      this.z += (goalZ - this.z) * Math.min(1, dt * 0.8);

      if (this.gyroA) {
        this.gyroA.rotation.x += dt * 2.4;
        this.gyroA.rotation.y += dt * 1.6;
      }
      if (this.gyroB) {
        this.gyroB.rotation.z += dt * 2.8;
        this.gyroB.rotation.y -= dt * 1.4;
      }
      this.group.position.y = 1.05 + Math.sin(time * 3.5 + this.id) * 0.22;

      this.shootTimer -= dt;
      // Dyson containment halves smoothly open right before shockwave release
      if (this.pulseShellHalves.length === 2) {
        const charge = this.shootTimer < 0.85 ? 1 - Math.max(0, this.shootTimer / 0.85) : 0;
        const openAmt = 0.04 + charge * 0.42;
        this.pulseShellHalves[0].position.y = openAmt;
        this.pulseShellHalves[1].position.y = -openAmt;
      }
      if (this.shootTimer <= 0) {
        this.shootTimer = 2.7;
        // Circular ring of magenta spheres with a clear dodgeable gap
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
        // Subtle teleport blink occasionally
        if (Math.random() < 0.32) {
          const ang = Math.random() * Math.PI * 2;
          this.x = THREE.MathUtils.clamp(px + Math.cos(ang) * 11, -ARENA_HALF_W + 2.5, ARENA_HALF_W - 2.5);
          this.z = THREE.MathUtils.clamp(pz + Math.sin(ang) * 9, -ARENA_HALF_H + 2.5, ARENA_HALF_H - 2.5);
        }
      }
      this.group.scale.setScalar(scaleBounce);
    } else if (this.kind === EnemyKind.SPLITTER) {
      // Elite Prism Splitter: orbits slowly, fires tri-color spiral pattern
      const speed = 2.2;
      this.x += dirX * speed * (dist > 6 ? 1 : -0.3) * dt;
      this.z += dirZ * speed * (dist > 6 ? 1 : -0.3) * dt;
      if (this.splitterFrame) {
        this.splitterFrame.rotation.y += dt * 1.1;
        this.splitterFrame.rotation.x += dt * 0.65;
      }
      if (this.splitterOrbiters) {
        this.splitterOrbiters.rotation.y -= dt * 2.5;
        this.splitterOrbiters.rotation.z += dt * 0.8;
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
          );
        }
      }
      this.group.scale.setScalar(scaleBounce);
    } else {
      // Mini drone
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

    this.x = THREE.MathUtils.clamp(this.x, -ARENA_HALF_W + 1.0, ARENA_HALF_W - 1.0);
    this.z = THREE.MathUtils.clamp(this.z, -ARENA_HALF_H + 1.0, ARENA_HALF_H - 1.0);
    this.group.position.x = this.x;
    this.group.position.z = this.z;
  }

  public dispose(parentScene: THREE.Scene): void {
    parentScene.remove(this.group);
    disposeObjectTree(this.group);
  }
}

/**
 * BOSS — "THE ARCHITECT"
 * 3 concentric counter-rotating rings (Outer Amber, Middle Magenta, Inner Cyan) + White Core
 */
export class Boss {
  public active = true;
  public x = 0;
  public z = -4;
  public readonly group: THREE.Group;
  private readonly outerRing: THREE.Group;
  private readonly midRing: THREE.Group;
  private readonly innerRing: THREE.Group;
  private readonly core: THREE.Mesh;
  private readonly coreHalo: THREE.Mesh;
  private readonly coreRays: THREE.Group;

  public outerHp: number;
  public readonly outerMax: number;
  public midHp: number;
  public readonly midMax: number;
  public innerHp: number;
  public readonly innerMax: number;
  public coreHp: number;
  public readonly coreMax: number;

  private timer = 0;
  private patternTimer = 1.2;
  private hitFlash = 0;

  constructor(wave: number, private readonly scene: THREE.Scene) {
    const scale = 1 + Math.max(0, Math.floor(wave / 5) - 1) * 0.45;
    this.outerMax = Math.round(520 * scale);
    this.midMax = Math.round(440 * scale);
    this.innerMax = Math.round(360 * scale);
    this.coreMax = Math.round(320 * scale);

    this.outerHp = this.outerMax;
    this.midHp = this.midMax;
    this.innerHp = this.innerMax;
    this.coreHp = this.coreMax;

    const built = buildArchitectBossMesh();
    this.group = built.group;
    this.outerRing = built.outerRing;
    this.midRing = built.midRing;
    this.innerRing = built.innerRing;
    this.core = built.core;
    this.coreHalo = built.coreHalo;
    this.coreRays = built.coreRays;

    this.group.position.set(this.x, 2.0, this.z);
    scene.add(this.group);
  }

  public getActiveRadius(): number {
    if (this.outerHp > 0) return 5.6;
    if (this.midHp > 0) return 3.9;
    if (this.innerHp > 0) return 2.4;
    return 1.5;
  }

  public takeDamage(amount: number): { destroyedRing: number | null; defeated: boolean } {
    this.hitFlash = 0.08;
    if (this.outerHp > 0) {
      this.outerHp = Math.max(0, this.outerHp - amount);
      if (this.outerHp === 0) {
        this.outerRing.visible = false;
        return { destroyedRing: COLORS.AMBER, defeated: false };
      }
      return { destroyedRing: null, defeated: false };
    }
    if (this.midHp > 0) {
      this.midHp = Math.max(0, this.midHp - amount);
      if (this.midHp === 0) {
        this.midRing.visible = false;
        return { destroyedRing: COLORS.MAGENTA, defeated: false };
      }
      return { destroyedRing: null, defeated: false };
    }
    if (this.innerHp > 0) {
      this.innerHp = Math.max(0, this.innerHp - amount);
      if (this.innerHp === 0) {
        this.innerRing.visible = false;
        return { destroyedRing: COLORS.CYAN, defeated: false };
      }
      return { destroyedRing: null, defeated: false };
    }
    this.coreHp = Math.max(0, this.coreHp - amount);
    if (this.coreHp === 0) {
      this.active = false;
      return { destroyedRing: COLORS.GOLD, defeated: true };
    }
    return { destroyedRing: null, defeated: false };
  }

  public update(dt: number, px: number, pz: number, projectiles: ProjectilePool): void {
    if (!this.active) return;
    this.timer += dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt);

    // Gentle hover drift across upper/center arena
    const targetX = Math.sin(this.timer * 0.38) * 6.5;
    const targetZ = -3.8 + Math.cos(this.timer * 0.28) * 3.2;
    this.x += (targetX - this.x) * Math.min(1, dt * 0.8);
    this.z += (targetZ - this.z) * Math.min(1, dt * 0.8);
    this.group.position.set(this.x, 1.9 + Math.sin(this.timer * 1.8) * 0.28, this.z);

    this.outerRing.rotation.y += dt * 0.45;
    this.midRing.rotation.y -= dt * 0.72;
    this.midRing.rotation.z = Math.sin(this.timer * 0.6) * 0.14;
    this.innerRing.rotation.y += dt * 1.15;
    this.core.rotation.x += dt * 1.4;
    this.core.rotation.y -= dt * 1.8;
    this.coreHalo.rotation.x = Math.PI * 0.5 + Math.sin(this.timer) * 0.3;
    this.coreHalo.rotation.z += dt * 1.6;

    // Volumetric core rays leak out and intensify as rings shatter
    const ringsLost = (this.outerHp === 0 ? 1 : 0) + (this.midHp === 0 ? 1 : 0) + (this.innerHp === 0 ? 1 : 0);
    if (ringsLost > 0) {
      this.coreRays.visible = true;
      const intensity = 0.55 + ringsLost * 0.35 + Math.sin(this.timer * (4 + ringsLost * 3)) * 0.14;
      this.coreRays.scale.setScalar(intensity);
      this.coreRays.rotation.y += dt * (0.8 + ringsLost * 0.75);
      this.coreRays.rotation.z += dt * (0.35 + ringsLost * 0.25);
    } else {
      this.coreRays.visible = false;
    }

    const pulse = this.hitFlash > 0 ? 1.04 : 1.0;
    this.group.scale.setScalar(pulse);

    this.patternTimer -= dt;
    if (this.patternTimer <= 0) {
      if (this.outerHp > 0) {
        this.patternTimer = 1.65;
        // Outer Amber Ring: rotating cube salvos
        const arms = 8;
        const base = this.outerRing.rotation.y;
        for (let i = 0; i < arms; i++) {
          const a = base + (i / arms) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x + Math.cos(a) * 5.2,
            this.z + Math.sin(a) * 5.2,
            Math.cos(a) * 7.8,
            Math.sin(a) * 7.8,
            ShapeType.SQUARE,
            true,
            0.46,
          );
        }
      } else if (this.midHp > 0) {
        this.patternTimer = 1.05;
        // Middle Magenta Ring: dense radial rings with gaps
        const arms = 10;
        const base = this.midRing.rotation.y;
        for (let i = 0; i < arms; i++) {
          const a = base + (i / arms) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x + Math.cos(a) * 3.5,
            this.z + Math.sin(a) * 3.5,
            Math.cos(a) * 8.8,
            Math.sin(a) * 8.8,
            ShapeType.CIRCLE,
            true,
            0.42,
          );
        }
      } else if (this.innerHp > 0) {
        this.patternTimer = 0.72;
        // Inner Cyan Ring: aimed rapid tri-needles + spiral
        const aimAngle = Math.atan2(pz - this.z, px - this.x);
        for (let i = -1; i <= 1; i++) {
          const a = aimAngle + i * 0.22;
          projectiles.spawnEnemyShot(
            this.x + Math.cos(a) * 2.2,
            this.z + Math.sin(a) * 2.2,
            Math.cos(a) * 12.2,
            Math.sin(a) * 12.2,
            ShapeType.TRIANGLE,
            true,
            0.38,
          );
        }
      } else {
        this.patternTimer = 0.52;
        // Exposed Core: dramatic tri-color finale spiral
        const shapes = [ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE];
        const base = this.timer * 2.8;
        for (let i = 0; i < 6; i++) {
          const a = base + (i / 6) * Math.PI * 2;
          projectiles.spawnEnemyShot(
            this.x,
            this.z,
            Math.cos(a) * 9.5,
            Math.sin(a) * 9.5,
            shapes[i % 3],
            true,
            0.42,
          );
        }
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    disposeObjectTree(this.group);
  }
}

/**
 * 3D ARENA HAZARDS: Chromatic Laser Gates, Void Gravity Wells, Glitch Tiles
 */
export class Hazard {
  public active = true;
  public readonly group = new THREE.Group();
  public timer = 0;
  public isLive = false;

  // Laser gate state
  public colorType: ShapeType = ShapeType.TRIANGLE;
  public horizontal = true;
  public posCoord = 0;
  public sweepDir = 1;
  private beamGroup: THREE.Group | null = null;
  private beamRings: THREE.Mesh[] = [];
  private telegraphMesh: THREE.Mesh | null = null;
  private beamLength = 48;

  // Gravity well state
  public x = 0;
  public z = 0;
  public readonly radius = 5.6;
  private vortexRings: THREE.Mesh[] = [];
  private accretionDisk: THREE.Mesh | null = null;
  private lensingFunnel: THREE.Mesh | null = null;
  private spiralPoints: THREE.Points | null = null;

  // Glitch tile state
  public tileHalf = 2.6;
  private tileMesh: THREE.Mesh | null = null;
  private tileBorderMat: THREE.LineBasicMaterial | null = null;
  private dataColumns: THREE.Mesh[] = [];

  constructor(
    public readonly kind: HazardKind,
    private readonly scene: THREE.Scene,
    opts?: { colorType?: ShapeType; x?: number; z?: number; horizontal?: boolean },
  ) {
    if (kind === HazardKind.LASER_GATE) {
      this.colorType = opts?.colorType ?? (Math.floor(Math.random() * 3) as ShapeType);
      this.horizontal = opts?.horizontal ?? Math.random() < 0.5;
      this.sweepDir = Math.random() < 0.5 ? 1 : -1;
      const hex = COLOR_HEX[this.colorType];
      const len = this.horizontal ? ARENA_HALF_W * 2 : ARENA_HALF_H * 2;
      this.beamLength = len;
      this.posCoord = this.horizontal
        ? -this.sweepDir * (ARENA_HALF_H - 1.5)
        : -this.sweepDir * (ARENA_HALF_W - 1.5);

      const teleGeo = new THREE.PlaneGeometry(len, 0.52);
      teleGeo.rotateX(-Math.PI / 2);
      if (!this.horizontal) teleGeo.rotateY(Math.PI / 2);
      const teleMat = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.telegraphMesh = new THREE.Mesh(teleGeo, teleMat);
      this.telegraphMesh.position.y = 0.06;
      this.group.add(this.telegraphMesh);

      // Edge emitter pylons at both ends of the laser gate
      const pylonMat = new THREE.MeshStandardMaterial({
        color: 0x1a1e2e,
        emissive: hex,
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.25,
      });
      const pylonGeo = new THREE.CylinderGeometry(0.42, 0.62, 2.5, 6);
      const capGeo = new THREE.OctahedronGeometry(0.38, 0);
      const capMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: hex,
        emissiveIntensity: 2.4,
      });
      [-len * 0.5, len * 0.5].forEach((offset) => {
        const pylon = new THREE.Mesh(pylonGeo, pylonMat);
        pylon.position.set(this.horizontal ? offset : 0, 1.25, this.horizontal ? 0 : offset);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.y = 1.5;
        pylon.add(cap);
        this.group.add(pylon);
      });

      // Multi-layer volumetric plasma beam + scrolling containment rings
      this.beamGroup = new THREE.Group();
      const outerGeo = new THREE.CylinderGeometry(0.58, 0.58, len, 12, 1, true);
      if (this.horizontal) outerGeo.rotateZ(Math.PI / 2);
      else outerGeo.rotateX(Math.PI / 2);
      const outerMesh = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.52,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      outerMesh.position.y = 1.1;

      const coreGeo = new THREE.CylinderGeometry(0.18, 0.18, len, 10);
      if (this.horizontal) coreGeo.rotateZ(Math.PI / 2);
      else coreGeo.rotateX(Math.PI / 2);
      const coreMesh = new THREE.Mesh(
        coreGeo,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xffffff,
          emissiveIntensity: 2.8,
        }),
      );
      coreMesh.position.y = 1.1;
      this.beamGroup.add(outerMesh, coreMesh);

      const ringGeo = new THREE.TorusGeometry(0.76, 0.06, 6, 16);
      if (this.horizontal) ringGeo.rotateY(Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 6; i++) {
        const rm = new THREE.Mesh(ringGeo, ringMat);
        rm.position.y = 1.1;
        this.beamGroup.add(rm);
        this.beamRings.push(rm);
      }

      this.beamGroup.visible = false;
      this.group.add(this.beamGroup);

      this.group.position.set(this.horizontal ? 0 : this.posCoord, 0, this.horizontal ? this.posCoord : 0);
    } else if (kind === HazardKind.GRAVITY_WELL) {
      this.x = opts?.x ?? (Math.random() - 0.5) * (ARENA_HALF_W * 1.1);
      this.z = opts?.z ?? (Math.random() - 0.5) * (ARENA_HALF_H * 1.0);

      // Event horizon singularity core
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 18, 14),
        new THREE.MeshBasicMaterial({ color: 0x020108 }),
      );
      core.position.y = 0.25;
      this.group.add(core);

      // Glowing accretion disk halo
      const diskGeo = new THREE.RingGeometry(0.98, 2.25, 36);
      diskGeo.rotateX(-Math.PI / 2);
      this.accretionDisk = new THREE.Mesh(
        diskGeo,
        new THREE.MeshBasicMaterial({
          color: 0xc055ff,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.accretionDisk.position.y = 0.14;
      this.group.add(this.accretionDisk);

      // Warped wireframe gravitational lensing funnel dipping below Y = 0
      const funnelGeo = new THREE.CylinderGeometry(5.3, 0.72, 2.8, 24, 6, true);
      funnelGeo.translate(0, -1.35, 0);
      this.lensingFunnel = new THREE.Mesh(
        funnelGeo,
        new THREE.MeshBasicMaterial({
          color: COLORS.VIOLET,
          wireframe: true,
          transparent: true,
          opacity: 0.36,
          depthWrite: false,
        }),
      );
      this.group.add(this.lensingFunnel);

      // Counter-rotating hexagonal containment rings
      for (let i = 0; i < 3; i++) {
        const ringGeo = new THREE.TorusGeometry(1.5 + i * 1.35, 0.08, 6, 6);
        ringGeo.rotateX(Math.PI / 2);
        const mat = new THREE.MeshStandardMaterial({
          color: COLORS.VIOLET,
          emissive: COLORS.VIOLET,
          emissiveIntensity: 1.7 - i * 0.28,
          transparent: true,
          opacity: 0.72 - i * 0.16,
          depthWrite: false,
        });
        const r = new THREE.Mesh(ringGeo, mat);
        r.position.y = 0.14 + i * 0.05;
        this.group.add(r);
        this.vortexRings.push(r);
      }

      // Spiraling gravitational debris particles
      const pCount = 48;
      const pPos = new Float32Array(pCount * 3);
      for (let i = 0; i < pCount; i++) {
        const a = (i / pCount) * Math.PI * 2 * 3;
        const rad = 1.2 + (i / pCount) * 4.2;
        pPos[i * 3] = Math.cos(a) * rad;
        pPos[i * 3 + 1] = 0.18 + ((i % 5) * 0.16);
        pPos[i * 3 + 2] = Math.sin(a) * rad;
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
      this.spiralPoints = new THREE.Points(
        pGeo,
        new THREE.PointsMaterial({
          color: 0xe6a8ff,
          size: 0.28,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.group.add(this.spiralPoints);

      this.group.position.set(this.x, 0, this.z);
    } else {
      // Glitch tile with holographic border + rising corrupted data columns
      this.x = opts?.x ?? (Math.random() - 0.5) * (ARENA_HALF_W * 1.3);
      this.z = opts?.z ?? (Math.random() - 0.5) * (ARENA_HALF_H * 1.2);
      const size = this.tileHalf * 2;
      const geo = new THREE.PlaneGeometry(size, size);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: COLORS.DANGER,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.tileMesh = new THREE.Mesh(geo, mat);
      this.tileMesh.position.y = 0.05;
      this.group.add(this.tileMesh);

      const borderGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(size, 0.08, size));
      this.tileBorderMat = new THREE.LineBasicMaterial({
        color: COLORS.DANGER,
        transparent: true,
        opacity: 0.9,
      });
      const border = new THREE.LineSegments(borderGeo, this.tileBorderMat);
      border.position.y = 0.08;
      this.group.add(border);

      const colGeo = new THREE.BoxGeometry(0.18, 1.0, 0.18);
      const colMat = new THREE.MeshBasicMaterial({
        color: 0xff2255,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      for (let i = 0; i < 8; i++) {
        const col = new THREE.Mesh(colGeo, colMat);
        const cx = ((i % 4) - 1.5) * (size * 0.24);
        const cz = (Math.floor(i / 4) - 0.5) * (size * 0.48);
        col.position.set(cx, 0.5, cz);
        this.group.add(col);
        this.dataColumns.push(col);
      }

      this.group.position.set(this.x, 0, this.z);
    }

    scene.add(this.group);
  }

  private animateVisuals(timer: number, isLive: boolean): void {
    if (this.kind === HazardKind.LASER_GATE) {
      if (this.beamGroup) {
        this.beamGroup.visible = isLive;
        if (isLive) {
          const pulse = 0.92 + Math.sin(timer * 38) * 0.14;
          this.beamRings.forEach((rm, i) => {
            const frac = ((timer * 0.65 + i / this.beamRings.length) % 1) - 0.5;
            const along = frac * this.beamLength;
            if (this.horizontal) rm.position.x = along;
            else rm.position.z = along;
            rm.scale.setScalar(pulse);
          });
        }
      }
      if (!isLive && this.telegraphMesh) {
        (this.telegraphMesh.material as THREE.MeshBasicMaterial).opacity =
          0.25 + Math.abs(Math.sin(timer * 14)) * 0.55;
      }
    } else if (this.kind === HazardKind.GRAVITY_WELL) {
      const lifeRatio = Math.min(1, timer / 5.2);
      const s = 1 - Math.max(0, (lifeRatio - 0.7) / 0.3) * 0.75;
      this.vortexRings.forEach((r, idx) => {
        r.rotation.y = timer * (idx % 2 === 0 ? 2.4 : -3.2) * (1 + lifeRatio * 0.8);
        r.scale.setScalar(s);
      });
      if (this.accretionDisk) {
        this.accretionDisk.scale.setScalar(s * (1 + Math.sin(timer * 10) * 0.08));
      }
      if (this.lensingFunnel) {
        this.lensingFunnel.rotation.y = -timer * 0.9;
        this.lensingFunnel.scale.set(s, 1, s);
      }
      if (this.spiralPoints) {
        this.spiralPoints.rotation.y = timer * 2.8;
        this.spiralPoints.scale.setScalar(s);
      }
    } else {
      if (this.tileMesh) {
        const mat = this.tileMesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(
          Math.floor(timer * (isLive ? 24 : 14)) % 2 === 0
            ? isLive
              ? 0xff1133
              : COLORS.DANGER
            : 0x150810,
        );
        mat.opacity = isLive ? 0.58 : 0.24 + Math.min(1, timer / 1.1) * 0.22;
      }
      if (this.tileBorderMat) {
        this.tileBorderMat.opacity = isLive ? 0.95 : 0.55 + Math.sin(timer * 16) * 0.35;
      }
      this.dataColumns.forEach((col, i) => {
        col.visible = isLive;
        if (isLive) {
          const cycle = (timer * 2.4 + i * 0.19) % 1;
          col.position.y = 0.2 + cycle * 2.4;
          col.scale.y = 0.4 + Math.sin(cycle * Math.PI) * 1.4;
        }
      });
    }
  }

  public update(dt: number): { imploded?: boolean } {
    if (!this.active) return {};
    this.timer += dt;

    if (this.kind === HazardKind.LASER_GATE) {
      if (this.timer >= 1.2) {
        this.isLive = true;
        const speed = 7.4;
        this.posCoord += this.sweepDir * speed * dt;
        this.group.position.set(
          this.horizontal ? 0 : this.posCoord,
          0,
          this.horizontal ? this.posCoord : 0,
        );
        const limit = this.horizontal ? ARENA_HALF_H + 1.5 : ARENA_HALF_W + 1.5;
        if (Math.abs(this.posCoord) > limit) {
          this.active = false;
        }
      }
      this.animateVisuals(this.timer, this.isLive);
    } else if (this.kind === HazardKind.GRAVITY_WELL) {
      this.isLive = this.timer > 0.6;
      this.animateVisuals(this.timer, this.isLive);
      if (this.timer >= 5.2) {
        this.active = false;
        return { imploded: true };
      }
    } else {
      // Glitch tile: telegraph 1.1s -> active 3.4s
      if (this.timer < 1.1) {
        this.isLive = false;
      } else if (this.timer < 4.5) {
        this.isLive = true;
      } else {
        this.active = false;
      }
      this.animateVisuals(this.timer, this.isLive);
    }

    return {};
  }

  public syncClientSnapshot(pos: number, isLive: boolean, timer: number): void {
    this.posCoord = pos;
    this.isLive = isLive;
    this.timer = timer;
    if (this.kind === HazardKind.LASER_GATE) {
      this.group.position.set(this.horizontal ? 0 : pos, 0, this.horizontal ? pos : 0);
    }
    this.animateVisuals(timer, isLive);
  }

  public dispose(): void {
    this.scene.remove(this.group);
    disposeObjectTree(this.group);
  }
}
