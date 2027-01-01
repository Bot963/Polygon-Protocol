import * as THREE from 'three';

// Hoisted module-scope scratch objects for zero-GC updates
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

interface ShardData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ex: number;
  ey: number;
  ez: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  baseScale: number;
  colorHex: number;
}

interface RingData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  startRadius: number;
  maxRadius: number;
  colorHex: number;
}

interface TrailData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  ex: number;
  ey: number;
  life: number;
  maxLife: number;
  startScale: number;
  colorHex: number;
}

interface GhostData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  rotY: number;
  life: number;
  maxLife: number;
  colorHex: number;
}

interface ScorchDecal {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

export interface DebrisGravityWell {
  x: number;
  z: number;
  pullRadius: number;
  coreRadius: number;
  isBlackHole: boolean;
}

interface WreckageData {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ex: number;
  ey: number;
  ez: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  life: number;
  maxLife: number;
  hullColorHex: number;
  sparkTimer: number;
}

const MAX_WRECKAGE = 144;

/**
 * Instanced zero-allocation particle & debris system:
 * - 3 InstancedMesh batches for shards & metallic armor chunks (100 + 100 + 60)
 * - 1 InstancedMesh batch for shockwave rings (36)
 * - 1 InstancedMesh batch for thruster/trail exhaust particles (160)
 * - 1 InstancedMesh batch for Phase-Dash wireframe ghosts (16)
 * - Compact 24-slot floor scorch decal pool
 *
 * Reduces ~440 individual draw calls down to ~7 total draw calls with identical HDR bloom!
 */
export class ParticleSystem {
  public readonly group = new THREE.Group();

  private readonly tetraShards: ShardData[] = [];
  private readonly octaShards: ShardData[] = [];
  private readonly armorShards: ShardData[] = [];
  private readonly rings: RingData[] = [];
  private readonly trails: TrailData[] = [];
  private readonly ghosts: GhostData[] = [];
  private readonly wreckages: WreckageData[] = [];
  private readonly scorches: ScorchDecal[] = [];

  private readonly instTetra: THREE.InstancedMesh;
  private readonly instOcta: THREE.InstancedMesh;
  private readonly instArmor: THREE.InstancedMesh;
  private readonly instRings: THREE.InstancedMesh;
  private readonly instTrails: THREE.InstancedMesh;
  private readonly instGhosts: THREE.InstancedMesh;
  private readonly instWreckHull: THREE.InstancedMesh;
  private readonly instWreckEdge: THREE.InstancedMesh;

  private readonly geoTetra: THREE.BufferGeometry;
  private readonly geoOcta: THREE.BufferGeometry;
  private readonly geoArmor: THREE.BufferGeometry;
  private readonly geoRing: THREE.BufferGeometry;
  private readonly geoTrail: THREE.BufferGeometry;
  private readonly geoGhost: THREE.BufferGeometry;
  private readonly geoWreckage: THREE.BufferGeometry;
  private readonly geoScorch: THREE.BufferGeometry;

  private readonly matGlowAdditive: THREE.MeshBasicMaterial;
  private readonly matArmor: THREE.MeshStandardMaterial;
  private readonly matGhost: THREE.MeshBasicMaterial;
  private readonly matWreckHull: THREE.MeshStandardMaterial;
  private readonly matWreckEdge: THREE.MeshBasicMaterial;

  private scorchTexture: THREE.Texture | null = null;
  private nextScorchIdx = 0;

  constructor() {
    this.geoTetra = new THREE.TetrahedronGeometry(0.32, 0);
    this.geoOcta = new THREE.OctahedronGeometry(0.28, 0);
    this.geoArmor = new THREE.BoxGeometry(0.3, 0.14, 0.24);
    this.geoRing = new THREE.TorusGeometry(1.0, 0.07, 8, 36);
    this.geoRing.rotateX(Math.PI / 2);
    this.geoTrail = new THREE.OctahedronGeometry(0.2, 0);
    this.geoGhost = new THREE.IcosahedronGeometry(0.75, 0);
    this.geoWreckage = new THREE.DodecahedronGeometry(0.42, 0);
    this.geoScorch = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    // HDR Additive BasicMaterial: scaling instanceColor by (1 - p) yields smooth fade-to-black in bloom!
    this.matGlowAdditive = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.matArmor = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.36,
      metalness: 0.35,
    });

    this.matGhost = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1,
      wireframe: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.matWreckHull = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.44,
      metalness: 0.48,
    });

    this.matWreckEdge = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.instTetra = this.makeInstanced(this.geoTetra, this.matGlowAdditive, 100);
    this.instOcta = this.makeInstanced(this.geoOcta, this.matGlowAdditive, 100);
    this.instArmor = this.makeInstanced(this.geoArmor, this.matArmor, 60);
    this.instRings = this.makeInstanced(this.geoRing, this.matGlowAdditive, 36);
    this.instTrails = this.makeInstanced(this.geoTrail, this.matGlowAdditive, 160);
    this.instGhosts = this.makeInstanced(this.geoGhost, this.matGhost, 16);
    this.instWreckHull = this.makeInstanced(this.geoWreckage, this.matWreckHull, MAX_WRECKAGE);
    this.instWreckEdge = this.makeInstanced(this.geoWreckage, this.matWreckEdge, MAX_WRECKAGE);

    for (let i = 0; i < 100; i++) this.tetraShards.push(this.createEmptyShard());
    for (let i = 0; i < 100; i++) this.octaShards.push(this.createEmptyShard());
    for (let i = 0; i < 60; i++) this.armorShards.push(this.createEmptyShard());
    for (let i = 0; i < 36; i++) {
      this.rings.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        life: 0,
        maxLife: 0.4,
        startRadius: 0.5,
        maxRadius: 4,
        colorHex: 0xffffff,
      });
    }
    for (let i = 0; i < 160; i++) {
      this.trails.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        ex: 0,
        ey: 0,
        life: 0,
        maxLife: 0.28,
        startScale: 1,
        colorHex: 0x00f0ff,
      });
    }
    for (let i = 0; i < 16; i++) {
      this.ghosts.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        rotY: 0,
        life: 0,
        maxLife: 0.32,
        colorHex: 0xff007a,
      });
    }
    for (let i = 0; i < MAX_WRECKAGE; i++) {
      this.wreckages.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ex: 0,
        ey: 0,
        ez: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        sx: 1,
        sy: 0.45,
        sz: 1,
        life: 0,
        maxLife: 3.0,
        hullColorHex: 0x3f3f46,
        sparkTimer: 0,
      });
    }

    // Fading floor scorch decals (small pool, unique alpha per decal)
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.geoScorch, mat);
      mesh.position.y = -0.3;
      mesh.visible = false;
      this.group.add(mesh);
      this.scorches.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 5.0,
      });
    }
  }

  private makeInstanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    maxCount: number,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, maxCount);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.frustumCulled = false;
    inst.count = 0;
    inst.visible = false;
    // Initialize instanceColor buffer once up front
    _color.setRGB(1, 1, 1);
    for (let i = 0; i < maxCount; i++) {
      inst.setColorAt(i, _color);
    }
    if (inst.instanceColor) inst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.group.add(inst);
    return inst;
  }

  private createEmptyShard(): ShardData {
    return {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      ex: 0,
      ey: 0,
      ez: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0,
      maxLife: 0.8,
      baseScale: 1,
      colorHex: 0xffffff,
    };
  }

  public setScorchTexture(tex: THREE.Texture): void {
    this.scorchTexture = tex;
    for (let i = 0; i < this.scorches.length; i++) {
      this.scorches[i].mat.map = tex;
      this.scorches[i].mat.needsUpdate = true;
    }
  }

  public spawnScorch(x: number, z: number, radius = 2.6): void {
    if (!this.scorchTexture) return;
    const target = this.scorches[this.nextScorchIdx];
    this.nextScorchIdx = (this.nextScorchIdx + 1) % this.scorches.length;
    target.active = true;
    target.life = 0;
    target.maxLife = 5.0;
    target.mesh.position.set(x, -0.29, z);
    target.mesh.rotation.y = Math.random() * Math.PI * 2;
    target.mesh.scale.setScalar(radius);
    target.mat.opacity = 0.78;
    target.mesh.visible = true;
  }

  private activateShard(
    pool: ShardData[],
    x: number,
    y: number,
    z: number,
    colorHex: number,
    speed: number,
    scale: number,
  ): boolean {
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i];
      if (s.active) continue;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.52 + Math.random() * 0.48;
      s.baseScale = scale * (0.68 + Math.random() * 0.92);
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      s.x = x;
      s.y = y < 0.25 ? 0.25 : y;
      s.z = z;
      s.vx = Math.cos(angle) * spd;
      s.vz = Math.sin(angle) * spd;
      s.vy = 3.2 + Math.random() * 6.8 * Math.min(1.5, scale);
      s.ex = Math.random() * Math.PI;
      s.ey = Math.random() * Math.PI;
      s.ez = 0;
      s.rx = (Math.random() - 0.5) * 16;
      s.ry = (Math.random() - 0.5) * 16;
      s.rz = (Math.random() - 0.5) * 16;
      s.colorHex = colorHex;
      return true;
    }
    return false;
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 14, speed = 10, scale = 1): void {
    for (let i = 0; i < count; i++) {
      const bucket = i % 3;
      if (bucket === 0) {
        this.activateShard(this.tetraShards, x, y, z, colorHex, speed, scale);
      } else if (bucket === 1) {
        this.activateShard(this.octaShards, x, y, z, colorHex, speed, scale);
      } else {
        this.activateShard(this.armorShards, x, y, z, colorHex, speed, scale);
      }
    }
    if (count >= 12) {
      this.spawnScorch(x, z, 2.2 * scale);
    }
  }

  public spawnRing(x: number, y: number, z: number, colorHex: number, startRadius = 0.5, maxRadius = 4.5, maxLife = 0.38): void {
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.active) continue;
      r.active = true;
      r.x = x;
      r.y = y;
      r.z = z;
      r.life = 0;
      r.maxLife = maxLife;
      r.startRadius = startRadius;
      r.maxRadius = maxRadius;
      r.colorHex = colorHex;
      return;
    }
  }

  public spawnTrail(x: number, y: number, z: number, colorHex: number, startScale = 0.9, maxLife = 0.25): void {
    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      if (t.active) continue;
      t.active = true;
      t.x = x;
      t.y = y;
      t.z = z;
      t.ex = Math.random() * Math.PI;
      t.ey = Math.random() * Math.PI;
      t.life = 0;
      t.maxLife = maxLife;
      t.startScale = startScale;
      t.colorHex = colorHex;
      return;
    }
  }

  public spawnGhost(x: number, y: number, z: number, colorHex: number, rotationY = 0): void {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (g.active) continue;
      g.active = true;
      g.x = x;
      g.y = y;
      g.z = z;
      g.rotY = rotationY;
      g.life = 0;
      g.maxLife = 0.32;
      g.colorHex = colorHex;
      return;
    }
  }

  /**
   * Spawns 6–12 tumbling angular 3D hull wreckage chunks with glowing molten-orange fractured edges
   * that cool over 2.5–3.5 seconds, emit disintegration sparks, scale down to 0, and react to gravity wells.
   */
  public spawnWreckage(
    x: number,
    y: number,
    z: number,
    hullColorHex: number,
    count = 8,
    speed = 7.5,
    scale = 1.0,
  ): void {
    let spawned = 0;
    for (let i = 0; i < this.wreckages.length && spawned < count; i++) {
      const w = this.wreckages[i];
      if (w.active) continue;
      w.active = true;
      w.life = 0;
      w.maxLife = 2.5 + Math.random() * 1.0; // 2.5–3.5s cooling & disintegration
      const angle = (spawned / Math.max(1, count)) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
      const spd = speed * (0.45 + Math.random() * 0.85);
      w.x = x + Math.cos(angle) * (0.25 + Math.random() * 0.35);
      w.y = Math.max(0.45, y + (Math.random() - 0.5) * 0.4);
      w.z = z + Math.sin(angle) * (0.25 + Math.random() * 0.35);
      w.vx = Math.cos(angle) * spd;
      w.vy = (Math.random() - 0.2) * 2.2;
      w.vz = Math.sin(angle) * spd;
      w.ex = Math.random() * Math.PI * 2;
      w.ey = Math.random() * Math.PI * 2;
      w.ez = Math.random() * Math.PI * 2;
      w.rx = (Math.random() - 0.5) * 8.5;
      w.ry = (Math.random() - 0.5) * 8.5;
      w.rz = (Math.random() - 0.5) * 8.5;
      // Non-uniform angular hull plate proportions
      const plateBase = scale * (0.7 + Math.random() * 0.65);
      w.sx = plateBase * (0.85 + Math.random() * 0.75);
      w.sy = plateBase * (0.28 + Math.random() * 0.32);
      w.sz = plateBase * (0.75 + Math.random() * 0.7);
      w.hullColorHex = hullColorHex;
      w.sparkTimer = 0.08 + Math.random() * 0.22;
      spawned++;
    }
  }

  private updateShardBatch(
    pool: ShardData[],
    inst: THREE.InstancedMesh,
    dt: number,
    isArmor: boolean,
  ): void {
    let writeIdx = 0;
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        continue;
      }
      const p = s.life / s.maxLife;
      s.vy -= 18 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      if (s.y < 0.08) {
        s.y = 0.08;
        s.vy = Math.abs(s.vy) * 0.42;
        s.vx *= 0.72;
        s.vz *= 0.72;
      }
      s.ex += s.rx * dt;
      s.ey += s.ry * dt;
      s.ez += s.rz * dt;
      const sc = s.baseScale * (1 - p * 0.8);

      _pos.set(s.x, s.y, s.z);
      _euler.set(s.ex, s.ey, s.ez);
      _quat.setFromEuler(_euler);
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);
      inst.setMatrixAt(writeIdx, _mat4);

      if (isArmor) {
        // Metallic chunk darkened with slight accent sheen
        _color.setHex(s.colorHex).multiplyScalar(0.32).addScalar(0.14);
      } else {
        // HDR glow fading smoothly to black
        const fade = (1 - p * p) * 1.95;
        _color.setHex(s.colorHex).multiplyScalar(fade);
      }
      inst.setColorAt(writeIdx, _color);
      writeIdx++;
    }

    inst.count = writeIdx;
    inst.visible = writeIdx > 0;
    if (writeIdx > 0) {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }

  public update(dt: number, gravityWells?: readonly DebrisGravityWell[]): void {
    this.updateShardBatch(this.tetraShards, this.instTetra, dt, false);
    this.updateShardBatch(this.octaShards, this.instOcta, dt, false);
    this.updateShardBatch(this.armorShards, this.instArmor, dt, true);

    // Shockwave Rings batch
    let ringIdx = 0;
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        continue;
      }
      const p = r.life / r.maxLife;
      const eased = 1 - (1 - p) * (1 - p);
      const sc = r.startRadius + (r.maxRadius - r.startRadius) * eased;
      _pos.set(r.x, r.y, r.z);
      _quat.identity();
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);
      this.instRings.setMatrixAt(ringIdx, _mat4);

      _color.setHex(r.colorHex).multiplyScalar((1 - p) * 1.45);
      this.instRings.setColorAt(ringIdx, _color);
      ringIdx++;
    }
    this.instRings.count = ringIdx;
    this.instRings.visible = ringIdx > 0;
    if (ringIdx > 0) {
      this.instRings.instanceMatrix.needsUpdate = true;
      if (this.instRings.instanceColor) this.instRings.instanceColor.needsUpdate = true;
    }

    // Glowing trail & exhaust particles batch
    let trailIdx = 0;
    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      if (!t.active) continue;
      t.life += dt;
      if (t.life >= t.maxLife) {
        t.active = false;
        continue;
      }
      const p = t.life / t.maxLife;
      const sc = t.startScale * (1 - p);
      _pos.set(t.x, t.y, t.z);
      _euler.set(t.ex, t.ey, 0);
      _quat.setFromEuler(_euler);
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);
      this.instTrails.setMatrixAt(trailIdx, _mat4);

      _color.setHex(t.colorHex).multiplyScalar((1 - p) * 1.25);
      this.instTrails.setColorAt(trailIdx, _color);
      trailIdx++;
    }
    this.instTrails.count = trailIdx;
    this.instTrails.visible = trailIdx > 0;
    if (trailIdx > 0) {
      this.instTrails.instanceMatrix.needsUpdate = true;
      if (this.instTrails.instanceColor) this.instTrails.instanceColor.needsUpdate = true;
    }

    // Phase-Dash afterimage wireframe ghosts batch
    let ghostIdx = 0;
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.life += dt;
      if (g.life >= g.maxLife) {
        g.active = false;
        continue;
      }
      const p = g.life / g.maxLife;
      const sc = 1 + p * 0.35;
      _pos.set(g.x, g.y, g.z);
      _euler.set(0, g.rotY, 0);
      _quat.setFromEuler(_euler);
      _scale.set(sc, sc, sc);
      _mat4.compose(_pos, _quat, _scale);
      this.instGhosts.setMatrixAt(ghostIdx, _mat4);

      _color.setHex(g.colorHex).multiplyScalar((1 - p) * 1.3);
      this.instGhosts.setColorAt(ghostIdx, _color);
      ghostIdx++;
    }
    this.instGhosts.count = ghostIdx;
    this.instGhosts.visible = ghostIdx > 0;
    if (ghostIdx > 0) {
      this.instGhosts.instanceMatrix.needsUpdate = true;
      if (this.instGhosts.instanceColor) this.instGhosts.instanceColor.needsUpdate = true;
    }

    // Disintegrating 3D Hull Wreckage Debris (cooling molten-orange edges + gravity well reaction)
    let wIdx = 0;
    const wellCount = gravityWells ? gravityWells.length : 0;
    const drag = Math.pow(0.58, dt);
    for (let i = 0; i < this.wreckages.length; i++) {
      const w = this.wreckages[i];
      if (!w.active) continue;
      w.life += dt;
      if (w.life >= w.maxLife) {
        this.spawnTrail(w.x, w.y, w.z, 0xff7a1a, 0.52, 0.24);
        w.active = false;
        continue;
      }

      // React to Black Holes & Big Stars (continuous gravity pull + core vaporization)
      let vaporized = false;
      if (wellCount > 0 && gravityWells) {
        for (let gi = 0; gi < wellCount; gi++) {
          const well = gravityWells[gi];
          const gx = well.x - w.x;
          const gz = well.z - w.z;
          const dSq = gx * gx + gz * gz;
          if (dSq <= well.coreRadius * well.coreRadius) {
            this.spawnTrail(w.x, w.y, w.z, well.isBlackHole ? 0xb46cff : 0xffaa33, 1.05, 0.28);
            this.spawnBurst(w.x, w.y, w.z, well.isBlackHole ? 0x8b2cff : 0xff7722, 4, 7, 0.45);
            w.active = false;
            vaporized = true;
            break;
          }
          if (dSq < well.pullRadius * well.pullRadius && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(
              0,
              Math.min(1, (well.pullRadius - dist) / Math.max(0.1, well.pullRadius - well.coreRadius)),
            );
            const pullAccel = (well.isBlackHole ? 24.0 : 20.0) * (0.35 + 1.8 * depth * depth);
            w.vx += (gx / dist) * pullAccel * dt;
            w.vz += (gz / dist) * pullAccel * dt;
            // Spin faster as it spirals toward the singularity/star core
            w.rx += (w.rx >= 0 ? 1 : -1) * 4.5 * depth * dt;
            w.ry += (w.ry >= 0 ? 1 : -1) * 4.5 * depth * dt;
          }
        }
      }
      if (vaporized) continue;

      w.vx *= drag;
      w.vz *= drag;
      w.vy *= Math.pow(0.45, dt);
      w.x += w.vx * dt;
      w.y = Math.max(0.18, w.y + w.vy * dt);
      w.z += w.vz * dt;
      w.ex += w.rx * dt;
      w.ey += w.ry * dt;
      w.ez += w.rz * dt;

      const p = w.life / w.maxLife;
      // Smoothly scale down to 0 over the final 40% while dissolving into tiny sparks
      const shrink = p < 0.6 ? 1.0 : Math.max(0, 1.0 - (p - 0.6) / 0.4);
      const easeShrink = shrink * shrink;

      w.sparkTimer -= dt;
      if (w.sparkTimer <= 0) {
        w.sparkTimer = p > 0.55 ? 0.12 + Math.random() * 0.18 : 0.24 + Math.random() * 0.3;
        this.spawnTrail(
          w.x + (Math.random() - 0.5) * 0.25,
          w.y + (Math.random() - 0.5) * 0.18,
          w.z + (Math.random() - 0.5) * 0.25,
          p < 0.45 ? 0xff9b26 : 0xff4512,
          0.34 * (0.45 + shrink * 0.55),
          0.18 + Math.random() * 0.12,
        );
      }

      _pos.set(w.x, w.y, w.z);
      _euler.set(w.ex, w.ey, w.ez);
      _quat.setFromEuler(_euler);
      _scale.set(w.sx * easeShrink, w.sy * easeShrink, w.sz * easeShrink);
      _mat4.compose(_pos, _quat, _scale);
      this.instWreckHull.setMatrixAt(wIdx, _mat4);

      // Hull cools slightly darker as edges lose molten heat
      const hullDim = 0.72 * (1 - p * 0.48);
      _color.setHex(w.hullColorHex).multiplyScalar(hullDim).addScalar(0.06);
      this.instWreckHull.setColorAt(wIdx, _color);

      // Fractured edge wireframe shell glows bright molten orange -> deep ember red -> black
      _scale.set(w.sx * easeShrink * 1.07, w.sy * easeShrink * 1.07, w.sz * easeShrink * 1.07);
      _mat4.compose(_pos, _quat, _scale);
      this.instWreckEdge.setMatrixAt(wIdx, _mat4);
      const heat = Math.max(0, 1 - p * 1.08);
      const gComp = Math.pow(heat, 1.75) * 0.55;
      const bComp = Math.pow(heat, 3.0) * 0.12;
      _color.setRGB(heat * 1.45, gComp * 1.45, bComp * 1.45);
      this.instWreckEdge.setColorAt(wIdx, _color);

      wIdx++;
    }
    this.instWreckHull.count = wIdx;
    this.instWreckHull.visible = wIdx > 0;
    this.instWreckEdge.count = wIdx;
    this.instWreckEdge.visible = wIdx > 0;
    if (wIdx > 0) {
      this.instWreckHull.instanceMatrix.needsUpdate = true;
      if (this.instWreckHull.instanceColor) this.instWreckHull.instanceColor.needsUpdate = true;
      this.instWreckEdge.instanceMatrix.needsUpdate = true;
      if (this.instWreckEdge.instanceColor) this.instWreckEdge.instanceColor.needsUpdate = true;
    }

    // Floor scorch decals
    for (let i = 0; i < this.scorches.length; i++) {
      const sc = this.scorches[i];
      if (!sc.active) continue;
      sc.life += dt;
      if (sc.life >= sc.maxLife) {
        sc.active = false;
        sc.mesh.visible = false;
        continue;
      }
      const p = sc.life / sc.maxLife;
      sc.mat.opacity = 0.78 * (1 - p * p);
    }
  }

  public clear(): void {
    for (let i = 0; i < this.tetraShards.length; i++) this.tetraShards[i].active = false;
    for (let i = 0; i < this.octaShards.length; i++) this.octaShards[i].active = false;
    for (let i = 0; i < this.armorShards.length; i++) this.armorShards[i].active = false;
    for (let i = 0; i < this.rings.length; i++) this.rings[i].active = false;
    for (let i = 0; i < this.trails.length; i++) this.trails[i].active = false;
    for (let i = 0; i < this.ghosts.length; i++) this.ghosts[i].active = false;
    for (let i = 0; i < this.wreckages.length; i++) this.wreckages[i].active = false;
    this.instTetra.count = 0;
    this.instTetra.visible = false;
    this.instOcta.count = 0;
    this.instOcta.visible = false;
    this.instArmor.count = 0;
    this.instArmor.visible = false;
    this.instRings.count = 0;
    this.instRings.visible = false;
    this.instTrails.count = 0;
    this.instTrails.visible = false;
    this.instGhosts.count = 0;
    this.instGhosts.visible = false;
    this.instWreckHull.count = 0;
    this.instWreckHull.visible = false;
    this.instWreckEdge.count = 0;
    this.instWreckEdge.visible = false;
    for (let i = 0; i < this.scorches.length; i++) {
      this.scorches[i].active = false;
      this.scorches[i].mesh.visible = false;
    }
  }

  public dispose(): void {
    this.geoTetra.dispose();
    this.geoOcta.dispose();
    this.geoArmor.dispose();
    this.geoRing.dispose();
    this.geoTrail.dispose();
    this.geoGhost.dispose();
    this.geoWreckage.dispose();
    this.geoScorch.dispose();
    this.matGlowAdditive.dispose();
    this.matArmor.dispose();
    this.matGhost.dispose();
    this.matWreckHull.dispose();
    this.matWreckEdge.dispose();
    for (let i = 0; i < this.scorches.length; i++) {
      this.scorches[i].mat.dispose();
    }
    this.instTetra.dispose();
    this.instOcta.dispose();
    this.instArmor.dispose();
    this.instRings.dispose();
    this.instTrails.dispose();
    this.instGhosts.dispose();
    this.instWreckHull.dispose();
    this.instWreckEdge.dispose();
  }
}
