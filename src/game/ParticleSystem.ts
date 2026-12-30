import * as THREE from 'three';

interface ShardParticle {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  baseScale: number;
}

interface RingWave {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
  startRadius: number;
}

interface TrailParticle {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  startScale: number;
}

interface GhostImage {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface ScorchDecal {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

export class ParticleSystem {
  public readonly group = new THREE.Group();

  private readonly shards: ShardParticle[] = [];
  private readonly rings: RingWave[] = [];
  private readonly trails: TrailParticle[] = [];
  private readonly ghosts: GhostImage[] = [];
  private readonly scorches: ScorchDecal[] = [];

  private readonly sharedShardGeos: THREE.BufferGeometry[];
  private readonly sharedRingGeo: THREE.BufferGeometry;
  private readonly sharedTrailGeo: THREE.BufferGeometry;
  private readonly sharedGhostGeo: THREE.BufferGeometry;
  private readonly sharedScorchGeo: THREE.BufferGeometry;
  private scorchTexture: THREE.Texture | null = null;

  constructor() {
    this.sharedShardGeos = [
      new THREE.TetrahedronGeometry(0.32, 0),
      new THREE.OctahedronGeometry(0.28, 0),
      new THREE.BoxGeometry(0.3, 0.14, 0.24), // metallic armor plate chunk
    ];
    this.sharedRingGeo = new THREE.TorusGeometry(1.0, 0.07, 8, 36);
    this.sharedRingGeo.rotateX(Math.PI / 2);
    this.sharedTrailGeo = new THREE.OctahedronGeometry(0.2, 0);
    this.sharedGhostGeo = new THREE.IcosahedronGeometry(0.75, 0);
    this.sharedScorchGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

    // Pre-allocate shard + tumbling metallic debris pool
    for (let i = 0; i < 180; i++) {
      const isArmorChunk = i % 3 === 2;
      const mat = new THREE.MeshStandardMaterial({
        color: isArmorChunk ? 0x262c3d : 0xffffff,
        emissive: isArmorChunk ? 0x111520 : 0xffffff,
        emissiveIntensity: isArmorChunk ? 0.35 : 1.65,
        roughness: isArmorChunk ? 0.32 : 0.2,
        metalness: isArmorChunk ? 0.88 : 0.35,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sharedShardGeos[i % this.sharedShardGeos.length], mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shards.push({
        active: false,
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0,
        maxLife: 0.8,
        baseScale: 1,
      });
    }

    // Shockwave rings
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sharedRingGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.4,
        startRadius: 0.5,
        maxRadius: 4,
      });
    }

    // Glowing trail particles
    for (let i = 0; i < 100; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.sharedTrailGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.trails.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.28,
        startScale: 1,
      });
    }

    // Phase-Dash afterimage ghosts
    for (let i = 0; i < 16; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff007a,
        transparent: true,
        opacity: 0.55,
        wireframe: true,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedGhostGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.ghosts.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.35,
      });
    }

    // Fading floor scorch decals
    for (let i = 0; i < 24; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedScorchGeo, mat);
      mesh.position.y = -0.3;
      mesh.visible = false;
      this.group.add(mesh);
      this.scorches.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 5.5,
      });
    }
  }

  public setScorchTexture(tex: THREE.Texture): void {
    this.scorchTexture = tex;
    this.scorches.forEach((sc) => {
      sc.mat.map = tex;
      sc.mat.needsUpdate = true;
    });
  }

  public spawnScorch(x: number, z: number, radius = 2.6): void {
    if (!this.scorchTexture) return;
    let target = this.scorches.find((s) => !s.active);
    if (!target) target = this.scorches[0];
    target.active = true;
    target.life = 0;
    target.maxLife = 5.0;
    target.mesh.position.set(x, -0.29, z);
    target.mesh.rotation.y = Math.random() * Math.PI * 2;
    target.mesh.scale.setScalar(radius);
    target.mat.opacity = 0.78;
    target.mesh.visible = true;
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 14, speed = 10, scale = 1): void {
    let spawned = 0;
    for (let i = 0; i < this.shards.length && spawned < count; i++) {
      const s = this.shards[i];
      if (s.active) continue;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.52 + Math.random() * 0.48;
      s.baseScale = scale * (0.68 + Math.random() * 0.92);
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      s.vx = Math.cos(angle) * spd;
      s.vz = Math.sin(angle) * spd;
      s.vy = 3.2 + Math.random() * 6.8 * Math.min(1.5, scale);
      s.rx = (Math.random() - 0.5) * 16;
      s.ry = (Math.random() - 0.5) * 16;
      s.rz = (Math.random() - 0.5) * 16;
      s.mesh.position.set(x, Math.max(0.25, y), z);
      s.mesh.scale.setScalar(s.baseScale);
      s.mesh.visible = true;
      const isArmorChunk = i % 3 === 2;
      if (isArmorChunk) {
        s.mat.color.setHex(0x283044);
        s.mat.emissive.setHex(colorHex);
        s.mat.emissiveIntensity = 0.42;
      } else {
        s.mat.color.setHex(colorHex);
        s.mat.emissive.setHex(colorHex);
        s.mat.emissiveIntensity = 1.9;
      }
      s.mat.opacity = 1;
      spawned++;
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
      r.life = 0;
      r.maxLife = maxLife;
      r.startRadius = startRadius;
      r.maxRadius = maxRadius;
      r.mesh.position.set(x, y, z);
      r.mesh.scale.setScalar(startRadius);
      r.mat.color.setHex(colorHex);
      r.mat.opacity = 0.95;
      r.mesh.visible = true;
      return;
    }
  }

  public spawnTrail(x: number, y: number, z: number, colorHex: number, startScale = 0.9, maxLife = 0.25): void {
    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      if (t.active) continue;
      t.active = true;
      t.life = 0;
      t.maxLife = maxLife;
      t.startScale = startScale;
      t.mesh.position.set(x, y, z);
      t.mesh.scale.setScalar(startScale);
      t.mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
      t.mat.color.setHex(colorHex);
      t.mat.opacity = 0.72;
      t.mesh.visible = true;
      return;
    }
  }

  public spawnGhost(x: number, y: number, z: number, colorHex: number, rotationY = 0): void {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (g.active) continue;
      g.active = true;
      g.life = 0;
      g.maxLife = 0.32;
      g.mesh.position.set(x, y, z);
      g.mesh.rotation.set(0, rotationY, 0);
      g.mesh.scale.setScalar(1.0);
      g.mat.color.setHex(colorHex);
      g.mat.opacity = 0.65;
      g.mesh.visible = true;
      return;
    }
  }

  public update(dt: number): void {
    for (let i = 0; i < this.shards.length; i++) {
      const s = this.shards[i];
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const p = s.life / s.maxLife;
      s.vy -= 18 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      if (s.mesh.position.y < 0.08) {
        s.mesh.position.y = 0.08;
        s.vy = Math.abs(s.vy) * 0.42;
        s.vx *= 0.72;
        s.vz *= 0.72;
      }
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.y += s.ry * dt;
      s.mesh.rotation.z += s.rz * dt;
      s.mesh.scale.setScalar(s.baseScale * (1 - p * 0.8));
      s.mat.opacity = 1 - p * p;
    }

    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.life / r.maxLife;
      const eased = 1 - (1 - p) * (1 - p);
      r.mesh.scale.setScalar(r.startRadius + (r.maxRadius - r.startRadius) * eased);
      r.mat.opacity = (1 - p) * 0.9;
    }

    for (let i = 0; i < this.trails.length; i++) {
      const t = this.trails[i];
      if (!t.active) continue;
      t.life += dt;
      if (t.life >= t.maxLife) {
        t.active = false;
        t.mesh.visible = false;
        continue;
      }
      const p = t.life / t.maxLife;
      t.mesh.scale.setScalar(t.startScale * (1 - p));
      t.mat.opacity = (1 - p) * 0.7;
    }

    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (!g.active) continue;
      g.life += dt;
      if (g.life >= g.maxLife) {
        g.active = false;
        g.mesh.visible = false;
        continue;
      }
      const p = g.life / g.maxLife;
      g.mesh.scale.setScalar(1 + p * 0.35);
      g.mat.opacity = (1 - p) * 0.65;
    }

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
    this.shards.forEach((s) => {
      s.active = false;
      s.mesh.visible = false;
    });
    this.rings.forEach((r) => {
      r.active = false;
      r.mesh.visible = false;
    });
    this.trails.forEach((t) => {
      t.active = false;
      t.mesh.visible = false;
    });
    this.ghosts.forEach((g) => {
      g.active = false;
      g.mesh.visible = false;
    });
    this.scorches.forEach((sc) => {
      sc.active = false;
      sc.mesh.visible = false;
    });
  }

  public dispose(): void {
    this.sharedShardGeos.forEach((g) => g.dispose());
    this.sharedRingGeo.dispose();
    this.sharedTrailGeo.dispose();
    this.sharedGhostGeo.dispose();
    this.sharedScorchGeo.dispose();
    this.shards.forEach((s) => s.mat.dispose());
    this.rings.forEach((r) => r.mat.dispose());
    this.trails.forEach((t) => t.mat.dispose());
    this.ghosts.forEach((g) => g.mat.dispose());
    this.scorches.forEach((sc) => sc.mat.dispose());
  }
}
