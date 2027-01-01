import * as THREE from 'three';
import {
  COLORS,
  COLOR_HEX,
  EvolutionState,
  ShapeType,
  UpgradeId,
  UpgradeState,
  createInitialUpgrades,
} from './types';
import {
  buildCircleShip,
  buildOctagonOverdriveShip,
  buildPentagonShip,
  buildPlayerDiegeticRing,
  buildSquareShip,
  buildTriangleShip,
  createFloatingLabelSprite,
  createRadialHaloMesh,
  disposeObjectTree,
} from './geometry';
import { ProjectilePool } from './entities';
import { ParticleSystem } from './ParticleSystem';
import { AudioEngine } from './AudioEngine';

export class Player {
  public readonly root = new THREE.Group();
  public readonly shipLight: THREE.PointLight;
  public readonly diegetic: ReturnType<typeof buildPlayerDiegeticRing>;

  public x = 0;
  public z = 6;
  public vx = 0;
  public vz = 0;
  public aimAngle = 0; // 0 faces -Z
  public aimX = 0;
  public aimZ = -2;

  public hp = 5;
  public maxHp = 5;
  public absorbShield = 0; // 0..100 (blocks next hit when reaching 100)
  public form: ShapeType = ShapeType.TRIANGLE;
  public evolution: EvolutionState = EvolutionState.BASE;
  public synthesis = 0; // 0..100
  public overdriveTimer = 0;
  public overdriveMax = 8;

  public invulnTimer = 0;
  public fireBoostTimer = 0;
  public dashCooldown = 0;
  public dashCooldownMax = 2.1;
  public upgrades: UpgradeState = createInitialUpgrades();
  public onDashEmp?: (x: number, z: number, stacks: number) => void;
  public onShockwave?: (x: number, z: number, maxRadius: number, stacks: number) => void;
  private dashActiveTimer = 0;
  private dashDirX = 0;
  private dashDirZ = -1;
  private dashGhostTimer = 0;

  private shootCooldown = 0;
  private trailTimer = 0;
  private morphPulse = 0;
  private barrelRecoil = 0;
  private readonly _localHit = new THREE.Vector3();

  public highestShapeRank = 0; // 0 base, 1 pentagon, 2 octagon
  public highestShapeLabel = 'TRIANGLE';
  public visualScale = 1.0;
  public downed = false;
  public reviveTimer = 0;
  public readonly reviveMax = 8.0;
  private labelSprite: THREE.Sprite | null = null;
  private downedRing: THREE.Mesh;
  private readonly underGlowHalo: THREE.Mesh;
  private readonly underGlowMat: THREE.MeshBasicMaterial;
  // Engine thruster propulsion & gravity-well resistance state
  public thrustPower = 12.0;
  public inGravityWell = false;
  public gravityWellDepth = 0; // 0..1 max depth inside any active ring this frame
  public gravDirX = 0;
  public gravDirZ = 0;
  public fightingGravity = false;
  public wasInGravityWell = false;
  public gravityEscapeCooldown = 0;
  private readonly afterburnerGroup = new THREE.Group();
  private readonly afterburnerPlumes: THREE.Mesh[] = [];
  private readonly afterburnerMat: THREE.MeshBasicMaterial;
  private readonly gravStabilizerRing: THREE.Mesh;
  private readonly gravStabilizerMat: THREE.MeshBasicMaterial;
  private gravTrailTimer = 0;

  // Form meshes
  private readonly triangleBuilt: ReturnType<typeof buildTriangleShip>;
  private readonly squareBuilt: ReturnType<typeof buildSquareShip>;
  private readonly circleBuilt: ReturnType<typeof buildCircleShip>;
  private readonly pentagonBuilt: ReturnType<typeof buildPentagonShip>;
  private readonly octagonBuilt: ReturnType<typeof buildOctagonOverdriveShip>;

  public beamActive = false;

  constructor(private readonly scene: THREE.Scene) {
    this.triangleBuilt = buildTriangleShip();
    this.squareBuilt = buildSquareShip();
    this.circleBuilt = buildCircleShip();
    this.pentagonBuilt = buildPentagonShip();
    this.octagonBuilt = buildOctagonOverdriveShip();

    this.root.add(
      this.triangleBuilt.group,
      this.squareBuilt.group,
      this.circleBuilt.group,
      this.pentagonBuilt.group,
      this.octagonBuilt.group,
    );

    this.shipLight = new THREE.PointLight(COLORS.CYAN, 7.2, 18, 1.35);
    this.shipLight.position.set(0, 1.9, 0);
    this.root.add(this.shipLight);

    // Zero-cost soft radial under-glow halo beneath ship for crisp deep-space visibility
    this.underGlowHalo = createRadialHaloMesh(COLORS.CYAN, 2.85, 0.44);
    this.underGlowHalo.position.y = -0.58;
    this.underGlowMat = this.underGlowHalo.material as THREE.MeshBasicMaterial;
    this.root.add(this.underGlowHalo);

    this.diegetic = buildPlayerDiegeticRing();
    this.scene.add(this.diegetic.group);
    this.scene.add(this.diegetic.reticle);

    const dRingGeo = new THREE.TorusGeometry(1.45, 0.09, 8, 28);
    dRingGeo.rotateX(Math.PI / 2);
    const dRingMat = new THREE.MeshBasicMaterial({
      color: COLORS.DANGER,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.downedRing = new THREE.Mesh(dRingGeo, dRingMat);
    this.downedRing.position.y = 0.25;
    this.downedRing.visible = false;
    this.root.add(this.downedRing);

    // Universal 3D afterburner exhaust cones (scale dramatically with ION AFTERBURNERS across all forms)
    const abGeo = new THREE.ConeGeometry(0.19, 1.35, 10, 1, true);
    abGeo.rotateX(Math.PI / 2);
    abGeo.translate(0, 0, 0.67);
    this.afterburnerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const abOffsets: Array<[number, number, number]> = [
      [-0.44, 0.02, 1.05],
      [0.44, 0.02, 1.05],
      [0.0, 0.04, 1.12],
    ];
    abOffsets.forEach(([ox, oy, oz]) => {
      const cone = new THREE.Mesh(abGeo, this.afterburnerMat);
      cone.position.set(ox, oy, oz);
      this.afterburnerGroup.add(cone);
      this.afterburnerPlumes.push(cone);
    });
    this.afterburnerGroup.visible = false;
    this.root.add(this.afterburnerGroup);

    // Blue-cyan inertial stabilizer halo shown when fighting star/black hole gravity pull
    const gsGeo = new THREE.RingGeometry(1.18, 1.44, 32);
    gsGeo.rotateX(-Math.PI / 2);
    this.gravStabilizerMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.gravStabilizerRing = new THREE.Mesh(gsGeo, this.gravStabilizerMat);
    this.gravStabilizerRing.position.y = -0.36;
    this.gravStabilizerRing.visible = false;
    this.root.add(this.gravStabilizerRing);

    this.scene.add(this.root);

    this.root.position.set(this.x, 0.72, this.z);
    this.syncVisibleForm();
  }

  public setLabel(text: string | null, colorCss = '#00F0FF'): void {
    if (this.labelSprite) {
      this.root.remove(this.labelSprite);
      (this.labelSprite.material as THREE.SpriteMaterial).map?.dispose();
      this.labelSprite.material.dispose();
      this.labelSprite = null;
    }
    if (text) {
      this.labelSprite = createFloatingLabelSprite(text, colorCss);
      this.root.add(this.labelSprite);
    }
  }

  public getHitboxRadius(): number {
    if (this.evolution === EvolutionState.OCTAGON) return 0.9;
    if (this.form === ShapeType.TRIANGLE) return 0.44;
    if (this.form === ShapeType.SQUARE) return 0.68;
    return 0.56;
  }

  public getAccentColor(): number {
    if (this.evolution === EvolutionState.OCTAGON) return COLORS.GOLD;
    if (this.evolution === EvolutionState.PENTAGON) return COLORS.CYAN;
    return COLOR_HEX[this.form];
  }

  public hasFrontalShield(): boolean {
    return (
      this.evolution === EvolutionState.PENTAGON ||
      (this.evolution === EvolutionState.BASE && this.form === ShapeType.SQUARE)
    );
  }

  public getShieldDotThreshold(): number {
    // Base ~130 deg arc (dot > 0.42); each Prismatic Aegis stack widens the arc dramatically
    const stacks = this.upgrades.prismatic_aegis;
    return Math.max(-0.25, 0.42 - stacks * 0.22);
  }

  public getBeamHalfWidth(): number {
    return 1.45 * (1 + this.upgrades.overdrive_extender * 0.28);
  }

  public getThrustMultiplier(): number {
    return 1 + (this.upgrades.ion_afterburners || 0) * 0.3;
  }

  public getMoveSpeedBonus(): number {
    return 1 + (this.upgrades.ion_afterburners || 0) * 0.12;
  }

  public getGravityResistance(): number {
    return 1 + (this.upgrades.grav_vector_thrusters || 0) * 0.5;
  }

  public getDashImpulseSpeed(): number {
    return 36 * (1 + (this.upgrades.grav_vector_thrusters || 0) * 0.2);
  }

  public applyGravityPull(accelX: number, accelZ: number, dt: number): void {
    // Dashing with Flux Phase-Dash strongly breaks through gravity pull
    const dashMitigation = this.dashActiveTimer > 0 ? 0.22 : 1.0;
    const totalResist =
      this.getGravityResistance() * (1 + (this.upgrades.ion_afterburners || 0) * 0.2);
    const scale = dashMitigation / totalResist;
    const pullVx = accelX * scale;
    const pullVz = accelZ * scale;
    this.x += pullVx * dt;
    this.z += pullVz * dt;
    this.vx += pullVx * dt * 2.1;
    this.vz += pullVz * dt * 2.1;
  }

  public applyUpgrade(id: UpgradeId): void {
    this.upgrades[id] = (this.upgrades[id] || 0) + 1;
    if (id === 'hull_reinforcement') {
      this.maxHp += 1;
      this.hp = Math.min(this.maxHp, this.hp + 1);
    } else if (id === 'overdrive_extender') {
      this.overdriveMax = 8 + this.upgrades.overdrive_extender * 2.5;
      if (this.evolution === EvolutionState.OCTAGON) {
        this.overdriveTimer += 2.5;
      }
      this.octagonBuilt.beam.scale.x = 1 + this.upgrades.overdrive_extender * 0.28;
    } else if (id === 'prismatic_aegis') {
      const wScale = 1 + this.upgrades.prismatic_aegis * 0.3;
      this.squareBuilt.shield.scale.set(wScale, 1, 1 + this.upgrades.prismatic_aegis * 0.14);
      this.pentagonBuilt.shield.scale.set(wScale, 1, 1 + this.upgrades.prismatic_aegis * 0.14);
    } else if (id === 'phase_resonance') {
      this.dashCooldownMax = Math.max(0.85, 2.1 * Math.pow(0.88, this.upgrades.phase_resonance));
      this.dashCooldown = Math.min(this.dashCooldown, this.dashCooldownMax);
    } else if (id === 'ion_afterburners') {
      this.thrustPower = 12.0 * this.getThrustMultiplier();
    }
    this.morphPulse = 1.15;
  }

  public isInvulnerable(): boolean {
    return this.invulnTimer > 0 || this.dashActiveTimer > 0 || this.evolution === EvolutionState.OCTAGON;
  }

  public isDashing(): boolean {
    return this.dashActiveTimer > 0;
  }

  public triggerShieldRipple(worldX: number, worldZ: number, time: number): void {
    // Convert world impact coordinates into ship-local shield space
    const dx = worldX - this.x;
    const dz = worldZ - this.z;
    const c = Math.cos(-this.aimAngle);
    const s = Math.sin(-this.aimAngle);
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    this._localHit.set(lx, 0.14, lz);

    this.squareBuilt.shieldMat.uniforms.uHitTime.value = time;
    this.squareBuilt.shieldMat.uniforms.uHitPos.value.copy(this._localHit);
    this.pentagonBuilt.shieldMat.uniforms.uHitTime.value = time;
    this.pentagonBuilt.shieldMat.uniforms.uHitPos.value.copy(this._localHit);
  }

  public reset(): void {
    this.x = 0;
    this.z = 6;
    this.vx = 0;
    this.vz = 0;
    this.maxHp = 5;
    this.hp = this.maxHp;
    this.absorbShield = 0;
    this.overdriveMax = 8;
    this.dashCooldownMax = 2.1;
    this.thrustPower = 12.0;
    this.inGravityWell = false;
    this.gravityWellDepth = 0;
    this.fightingGravity = false;
    this.wasInGravityWell = false;
    this.gravityEscapeCooldown = 0;
    this.afterburnerGroup.visible = false;
    this.gravStabilizerRing.visible = false;
    this.upgrades = createInitialUpgrades();
    this.squareBuilt.shield.scale.set(1, 1, 1);
    this.pentagonBuilt.shield.scale.set(1, 1, 1);
    this.octagonBuilt.beam.scale.set(1, 1, 1);
    this.form = ShapeType.TRIANGLE;
    this.evolution = EvolutionState.BASE;
    this.synthesis = 0;
    this.overdriveTimer = 0;
    this.invulnTimer = 1.0;
    this.fireBoostTimer = 0;
    this.dashCooldown = 0;
    this.dashActiveTimer = 0;
    this.shootCooldown = 0;
    this.beamActive = false;
    this.downed = false;
    this.reviveTimer = 0;
    this.downedRing.visible = false;
    this.highestShapeRank = 0;
    this.highestShapeLabel = 'TRIANGLE';
    this.syncVisibleForm();
    this.root.position.set(this.x, 0.72, this.z);
    this.root.visible = true;
  }

  public enterDowned(): void {
    this.hp = 0;
    this.downed = true;
    this.reviveTimer = this.reviveMax;
    this.beamActive = false;
    this.octagonBuilt.beam.visible = false;
    this.downedRing.visible = true;
  }

  public revive(hpRestore = 3): void {
    this.downed = false;
    this.reviveTimer = 0;
    this.hp = Math.min(this.maxHp, hpRestore);
    this.invulnTimer = 2.0;
    this.downedRing.visible = false;
  }

  public applyTeamEvolution(synthesis: number, evo: EvolutionState, overdriveTimer: number): void {
    this.synthesis = synthesis;
    const prev = this.evolution;
    this.evolution = evo;
    this.overdriveTimer = overdriveTimer;
    if (evo === EvolutionState.OCTAGON) {
      this.highestShapeRank = 2;
      this.highestShapeLabel = 'OCTAGON OVERDRIVE';
    } else if (evo === EvolutionState.PENTAGON && this.highestShapeRank < 1) {
      this.highestShapeRank = 1;
      this.highestShapeLabel = 'PENTAGON';
    }
    if (prev !== evo) {
      this.morphPulse = 1.2;
      this.syncVisibleForm();
    }
  }

  public setForm(nextForm: ShapeType, particles: ParticleSystem, audio: AudioEngine, silent = false): void {
    if (this.evolution === EvolutionState.OCTAGON) return;
    if (this.form === nextForm) return;
    this.form = nextForm;
    this.morphPulse = 1.0;
    this.syncVisibleForm();
    if (!silent) {
      audio.playMorph(nextForm);
      particles.spawnRing(this.x, 0.55, this.z, COLOR_HEX[nextForm], 0.6, 2.8, 0.25);
    }
  }

  public cycleForm(dir: number, particles: ParticleSystem, audio: AudioEngine): void {
    const next = (((this.form + dir) % 3) + 3) % 3;
    this.setForm(next as ShapeType, particles, audio);
  }

  public addSynthesis(
    amount: number,
    particles: ParticleSystem,
    audio: AudioEngine,
    onEvolve: (evo: EvolutionState) => void,
  ): void {
    if (this.evolution === EvolutionState.OCTAGON) return;
    this.synthesis = Math.max(0, Math.min(100, this.synthesis + amount));

    if (this.synthesis >= 100) {
      this.evolution = EvolutionState.OCTAGON;
      this.overdriveTimer = this.overdriveMax;
      this.morphPulse = 1.35;
      this.highestShapeRank = 2;
      this.highestShapeLabel = 'OCTAGON OVERDRIVE';
      this.syncVisibleForm();
      audio.playEvolution(true);
      particles.spawnRing(this.x, 0.6, this.z, COLORS.GOLD, 0.9, 9.5, 0.65);
      particles.spawnBurst(this.x, 0.8, this.z, COLORS.GOLD, 28, 16, 1.25);
      onEvolve(EvolutionState.OCTAGON);
    } else if (this.synthesis >= 50 && this.evolution === EvolutionState.BASE) {
      this.evolution = EvolutionState.PENTAGON;
      this.morphPulse = 1.2;
      if (this.highestShapeRank < 1) {
        this.highestShapeRank = 1;
        this.highestShapeLabel = 'PENTAGON';
      }
      this.syncVisibleForm();
      audio.playEvolution(false);
      particles.spawnRing(this.x, 0.6, this.z, COLORS.CYAN, 0.8, 6.2, 0.48);
      particles.spawnBurst(this.x, 0.8, this.z, COLORS.AMBER, 18, 13, 1.1);
      onEvolve(EvolutionState.PENTAGON);
    } else if (this.synthesis < 50 && this.evolution === EvolutionState.PENTAGON) {
      // Drained below 50% by Glitch Tile
      this.evolution = EvolutionState.BASE;
      this.syncVisibleForm();
    }
  }

  public drainSynthesis(amount: number): void {
    if (this.evolution === EvolutionState.OCTAGON) return;
    this.synthesis = Math.max(0, this.synthesis - amount);
    if (this.synthesis < 50 && this.evolution === EvolutionState.PENTAGON) {
      this.evolution = EvolutionState.BASE;
      this.syncVisibleForm();
    }
  }

  public triggerDash(moveX: number, moveZ: number, particles: ParticleSystem, audio: AudioEngine): void {
    if (this.dashCooldown > 0 || this.dashActiveTimer > 0) return;
    // Prompt notes Spacebar Phase-Dash in Circle form; allow quick intuitive dash in Flux or Overdrive
    if (this.form !== ShapeType.CIRCLE && this.evolution !== EvolutionState.OCTAGON) {
      // Morph smoothly to Circle if player hits Space to dash
      this.setForm(ShapeType.CIRCLE, particles, audio);
    }
    const len = Math.hypot(moveX, moveZ);
    if (len > 0.1) {
      this.dashDirX = moveX / len;
      this.dashDirZ = moveZ / len;
    } else {
      this.dashDirX = -Math.sin(this.aimAngle);
      this.dashDirZ = -Math.cos(this.aimAngle);
    }
    const originX = this.x;
    const originZ = this.z;
    this.dashActiveTimer = 0.2;
    this.dashCooldown = this.dashCooldownMax;
    this.dashGhostTimer = 0;
    audio.playDash();
    particles.spawnRing(this.x, 0.55, this.z, COLORS.MAGENTA, 0.6, 3.6, 0.3);
    if (this.upgrades.phase_resonance > 0 && this.onDashEmp) {
      this.onDashEmp(originX, originZ, this.upgrades.phase_resonance);
    }
  }

  public resetDashCooldown(): void {
    this.dashCooldown = 0;
  }

  public grantFireBoost(): void {
    this.fireBoostTimer = Math.max(this.fireBoostTimer, 2.4);
  }

  public takeDamage(amount = 1): boolean {
    if (this.downed || this.isInvulnerable()) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 1.35;
    return true;
  }

  public isFiringExternal(): boolean {
    return this.shootCooldown <= 0;
  }

  public update(
    dt: number,
    time: number,
    moveX: number,
    moveZ: number,
    aimX: number,
    aimZ: number,
    firing: boolean,
    projectiles: ProjectilePool,
    particles: ParticleSystem,
    audio: AudioEngine,
  ): void {
    this.aimX = aimX;
    this.aimZ = aimZ;

    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.fireBoostTimer = Math.max(0, this.fireBoostTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.shootCooldown = Math.max(0, this.shootCooldown - dt);
    this.morphPulse = Math.max(0, this.morphPulse - dt * 4.5);
    this.gravityEscapeCooldown = Math.max(0, this.gravityEscapeCooldown - dt);
    this.thrustPower = 12.0 * this.getThrustMultiplier();

    // Handle Overdrive countdown
    if (this.evolution === EvolutionState.OCTAGON) {
      this.overdriveTimer -= dt;
      this.synthesis = Math.max(0, (this.overdriveTimer / this.overdriveMax) * 100);
      if (this.overdriveTimer <= 0) {
        this.evolution = EvolutionState.BASE;
        this.synthesis = 0;
        this.overdriveTimer = 0;
        this.beamActive = false;
        this.invulnTimer = 1.0;
        this.syncVisibleForm();
        particles.spawnRing(this.x, 0.6, this.z, COLORS.CYAN, 0.7, 4.5, 0.38);
      }
    }

    // Aim towards ground raycast point
    const dx = aimX - this.x;
    const dz = aimZ - this.z;
    if (dx * dx + dz * dz > 0.01) {
      this.aimAngle = Math.atan2(-dx, -dz);
    }

    // Movement speed scaling per form + ION AFTERBURNERS boost
    const baseSpeed = 12.2 * this.getMoveSpeedBonus();
    let speedMult = 1.0;
    if (this.evolution === EvolutionState.OCTAGON) speedMult = 1.32;
    else if (this.evolution === EvolutionState.PENTAGON) speedMult = 1.18;
    else if (this.form === ShapeType.TRIANGLE) speedMult = 1.25;
    else if (this.form === ShapeType.SQUARE) speedMult = 0.75;

    const mLen = Math.hypot(moveX, moveZ);
    const nx = mLen > 0.001 ? moveX / Math.max(1, mLen) : 0;
    const nz = mLen > 0.001 ? moveZ / Math.max(1, mLen) : 0;

    if (this.dashActiveTimer > 0) {
      this.dashActiveTimer -= dt;
      const dashSpd = this.getDashImpulseSpeed();
      this.x += this.dashDirX * dashSpd * dt;
      this.z += this.dashDirZ * dashSpd * dt;
      this.dashGhostTimer -= dt;
      if (this.dashGhostTimer <= 0) {
        this.dashGhostTimer = 0.04;
        particles.spawnGhost(this.x, 0.72, this.z, this.getAccentColor(), this.aimAngle);
      }
      this.fightingGravity = this.inGravityWell && (this.dashDirX * this.gravDirX + this.dashDirZ * this.gravDirZ < -0.15);
    } else {
      const targetVx = nx * baseSpeed * speedMult;
      const targetVz = nz * baseSpeed * speedMult;
      const damp = 1 - Math.exp(-16 * dt);
      this.vx += (targetVx - this.vx) * damp;
      this.vz += (targetVz - this.vz) * damp;
      this.x += this.vx * dt;
      this.z += this.vz * dt;
      this.fightingGravity =
        this.inGravityWell && mLen > 0.1 && (nx * this.gravDirX + nz * this.gravDirZ < -0.1);
    }

    // Endless deep space — no arena boundary clamping

    // Transform & animations
    this.root.position.set(this.x, 0.74 + Math.sin(time * 4) * 0.06, this.z);
    this.root.rotation.y = this.aimAngle;
    const scaleVal = this.visualScale * (1 + this.morphPulse * 0.28);
    this.root.scale.setScalar(scaleVal);

    if (this.downed) {
      this.beamActive = false;
      this.octagonBuilt.beam.visible = false;
      this.downedRing.visible = true;
      this.downedRing.rotation.z = time * 2.2;
      this.downedRing.scale.setScalar(0.85 + Math.sin(time * 8) * 0.12);
      this.root.visible = Math.floor(time * 10) % 2 === 0;
      this.diegetic.group.position.set(this.x, 0, this.z);
      this.diegetic.setProgress(Math.max(0, this.reviveTimer / this.reviveMax), COLORS.DANGER);
      this.diegetic.reticle.visible = false;
      audio.setBeamActive(false);
      return;
    }
    this.downedRing.visible = false;

    // Subtle invuln flicker
    if (this.invulnTimer > 0 && this.evolution !== EvolutionState.OCTAGON) {
      this.root.visible = Math.floor(this.invulnTimer * 18) % 2 === 0;
    } else {
      this.root.visible = true;
    }

    // Update attached dynamic PointLight color & radial under-glow halo
    const accent = this.getAccentColor();
    this.shipLight.color.setHex(accent);
    this.shipLight.intensity = this.evolution === EvolutionState.OCTAGON ? 11.5 : 7.4;
    this.underGlowMat.color.setHex(accent);
    const haloR = this.evolution === EvolutionState.OCTAGON ? 3.8 : 2.85;
    this.underGlowHalo.scale.set(haloR, 1, haloR);
    this.underGlowMat.opacity = this.evolution === EvolutionState.OCTAGON ? 0.56 : 0.44;

    // Form-specific AAA articulated kinematics & shader uniforms
    this.barrelRecoil = Math.max(0, this.barrelRecoil - dt * 5.2);
    const ionStacks = this.upgrades.ion_afterburners || 0;
    const gravStacks = this.upgrades.grav_vector_thrusters || 0;
    const isMoving = this.vx * this.vx + this.vz * this.vz > 16 || this.dashActiveTimer > 0;
    const plumeBoost = 1 + ionStacks * 0.48 + (this.fightingGravity ? 0.35 : 0);
    const tPulse =
      (0.78 + Math.sin(time * 36) * 0.24 + (isMoving ? 0.25 : 0)) * plumeBoost;
    this.triangleBuilt.thrusters.forEach((thr) =>
      thr.scale.set(1 + ionStacks * 0.14, 1 + ionStacks * 0.14, tPulse),
    );

    // Universal afterburner exhaust cones for ALL ship forms when upgraded or dashing/fighting gravity
    if (ionStacks > 0 || this.fightingGravity || this.dashActiveTimer > 0) {
      this.afterburnerGroup.visible = true;
      const abLen =
        (0.45 + ionStacks * 0.55 + (isMoving ? 0.35 : 0) + (this.fightingGravity ? 0.45 : 0)) *
        (0.88 + Math.sin(time * 42) * 0.18);
      const abW = 0.72 + ionStacks * 0.18;
      this.afterburnerMat.opacity = Math.min(0.92, 0.38 + ionStacks * 0.14 + (this.fightingGravity ? 0.2 : 0));
      this.afterburnerMat.color.setHex(
        this.fightingGravity && gravStacks > 0 ? 0x67e8f9 : ionStacks >= 2 ? 0xe0f2fe : 0x38bdf8,
      );
      this.afterburnerPlumes.forEach((cone, idx) => {
        const centerMul = idx === 2 ? 1.28 : 0.92;
        cone.scale.set(abW, abW, abLen * centerMul);
      });
    } else {
      this.afterburnerGroup.visible = false;
    }

    // Subtle blue-cyan inertial stabilizer halo + trail when resisting gravity pull
    if (this.inGravityWell && (gravStacks > 0 || this.fightingGravity)) {
      this.gravStabilizerRing.visible = true;
      const pulse = 1 + Math.sin(time * 18) * 0.06;
      this.gravStabilizerRing.scale.set(pulse, 1, pulse);
      this.gravStabilizerMat.opacity =
        gravStacks > 0
          ? Math.min(0.75, 0.32 + this.gravityWellDepth * 0.35 + (this.fightingGravity ? 0.16 : 0))
          : 0.22;
      this.gravTrailTimer -= dt;
      if (this.gravTrailTimer <= 0 && (gravStacks > 0 || this.fightingGravity)) {
        this.gravTrailTimer = gravStacks > 0 ? 0.032 : 0.065;
        particles.spawnTrail(
          this.x + (Math.random() - 0.5) * 0.55,
          0.54,
          this.z + (Math.random() - 0.5) * 0.55,
          gravStacks > 0 ? 0x22d3ee : 0x7dd3fc,
          gravStacks > 0 ? 0.92 : 0.62,
          0.32,
        );
      }
    } else {
      this.gravStabilizerRing.visible = false;
    }

    this.triangleBuilt.barrels.forEach((b) => {
      b.position.z = -0.35 + this.barrelRecoil * 0.22;
    });

    this.squareBuilt.barrels.forEach((b) => {
      b.position.z = -0.96 + this.barrelRecoil * 0.24;
    });
    this.squareBuilt.shieldMat.uniforms.uTime.value = time;

    this.circleBuilt.ringA.rotation.z += dt * 3.1;
    this.circleBuilt.ringB.rotation.x += dt * 2.4;
    this.circleBuilt.ringC.rotation.y -= dt * 2.0;
    this.circleBuilt.auraMat.uniforms.uTime.value = time;
    this.circleBuilt.auraMat.uniforms.uIntensity.value = this.dashActiveTimer > 0 ? 2.2 : 1.0;

    this.pentagonBuilt.core.rotation.y += dt * 2.2;
    this.pentagonBuilt.ring.rotation.z -= dt * 1.4;
    this.pentagonBuilt.shieldMat.uniforms.uTime.value = time;
    this.pentagonBuilt.plates.forEach((pivot, i) => {
      const unfold = this.morphPulse * 0.35 + Math.sin(time * 3.0 + i * 1.2) * 0.05;
      pivot.children[0].position.z = -1.02 - unfold * 0.25;
      pivot.children[0].rotation.x = unfold * 0.6;
    });

    this.octagonBuilt.starA.rotation.y += dt * 4.2;
    this.octagonBuilt.starA.rotation.x += dt * 2.1;
    this.octagonBuilt.starB.rotation.y -= dt * 3.6;
    this.octagonBuilt.starB.rotation.z += dt * 2.8;
    this.octagonBuilt.halo.rotation.z += dt * 3.2;
    this.octagonBuilt.haloOuter.rotation.y -= dt * 2.4;
    this.octagonBuilt.haloOuter.rotation.z += dt * 1.5;
    this.octagonBuilt.wings.rotation.y -= dt * 1.4;
    this.octagonBuilt.wings.scale.setScalar(1 + Math.sin(time * 6) * 0.05);
    const playerBeamChild = this.octagonBuilt.beam.children[0] as THREE.Mesh | undefined;
    if (playerBeamChild && playerBeamChild.material instanceof THREE.ShaderMaterial && playerBeamChild.material.uniforms.uTime) {
      playerBeamChild.material.uniforms.uTime.value = time;
    }

    // Fast ship glowing trail particles (brighter/denser with ION AFTERBURNERS)
    const speedMag = Math.hypot(this.vx, this.vz);
    this.trailTimer -= dt;
    if ((speedMag > 6.5 || this.evolution === EvolutionState.OCTAGON || ionStacks > 0) && this.trailTimer <= 0) {
      this.trailTimer =
        this.evolution === EvolutionState.OCTAGON ? 0.03 : ionStacks > 0 ? 0.036 : 0.055;
      particles.spawnTrail(
        this.x + (Math.random() - 0.5) * 0.35,
        0.58,
        this.z + (Math.random() - 0.5) * 0.35,
        ionStacks > 0 && this.evolution !== EvolutionState.OCTAGON ? 0x38bdf8 : accent,
        this.evolution === EvolutionState.OCTAGON ? 1.15 : 0.72 + ionStacks * 0.16,
        0.24 + ionStacks * 0.05,
      );
    }

    // Diegetic floor ring & aim reticle
    this.diegetic.group.position.set(this.x, 0, this.z);
    this.diegetic.reticle.position.set(aimX, 0, aimZ);
    this.diegetic.reticle.rotation.y = time * 1.5;

    if (this.evolution === EvolutionState.OCTAGON) {
      this.diegetic.setProgress(this.overdriveTimer / this.overdriveMax, COLORS.GOLD);
    } else {
      const ready = 1 - this.dashCooldown / this.dashCooldownMax;
      this.diegetic.setProgress(ready, this.dashCooldown <= 0 ? accent : 0x55607a);
    }

    // Weapon firing
    const dirX = -Math.sin(this.aimAngle);
    const dirZ = -Math.cos(this.aimAngle);
    const boostMult = this.fireBoostTimer > 0 ? 1.55 : 1.0;

    if (this.evolution === EvolutionState.OCTAGON) {
      this.beamActive = firing;
      this.octagonBuilt.beam.visible = firing;
      audio.setBeamActive(firing);
    } else {
      this.beamActive = false;
      this.octagonBuilt.beam.visible = false;
      audio.setBeamActive(false);

      if (firing && this.shootCooldown <= 0) {
        if (this.evolution === EvolutionState.PENTAGON) {
          this.shootCooldown = 0.14 / boostMult;
          const perpX = -dirZ;
          const perpZ = dirX;
          const count = 3 + this.upgrades.twin_rail_needles;
          const spacing = 0.48;
          const halfSpan = ((count - 1) * spacing) / 2;
          for (let i = 0; i < count; i++) {
            const side = -halfSpan + i * spacing;
            projectiles.spawnPlayerShot({
              x: this.x + dirX * 1.1 + perpX * side,
              z: this.z + dirZ * 1.1 + perpZ * side,
              vx: dirX * 33,
              vz: dirZ * 33,
              colorType: ShapeType.TRIANGLE,
              damage: Math.abs(side) < 0.05 ? 22 : 16,
              radius: 0.42,
              life: 1.5,
              pierce: true,
            });
          }
          audio.playShoot(ShapeType.TRIANGLE, true);
        } else if (this.form === ShapeType.TRIANGLE) {
          // Rapid-fire piercing cyan laser needles (+1 parallel per Twin Rail-Needles stack)
          this.shootCooldown = 0.115 / boostMult;
          this.barrelRecoil = 0.85;
          const count = 1 + this.upgrades.twin_rail_needles;
          const perpX = -dirZ;
          const perpZ = dirX;
          const spacing = 0.46;
          const halfSpan = ((count - 1) * spacing) / 2;
          for (let i = 0; i < count; i++) {
            const side = count === 1 ? 0 : -halfSpan + i * spacing;
            projectiles.spawnPlayerShot({
              x: this.x + dirX * 1.15 + perpX * side,
              z: this.z + dirZ * 1.15 + perpZ * side,
              vx: dirX * 38,
              vz: dirZ * 38,
              colorType: ShapeType.TRIANGLE,
              damage: 20,
              radius: 0.38,
              life: 1.4,
              pierce: true,
            });
          }
          audio.playShoot(ShapeType.TRIANGLE);
        } else if (this.form === ShapeType.SQUARE) {
          // Short-range heavy amber flak burst
          this.shootCooldown = 0.44 / boostMult;
          this.barrelRecoil = 1.0;
          const baseAng = Math.atan2(dirZ, dirX);
          for (let i = -2; i <= 2; i++) {
            const a = baseAng + i * 0.15;
            projectiles.spawnPlayerShot({
              x: this.x + Math.cos(a) * 1.0,
              z: this.z + Math.sin(a) * 1.0,
              vx: Math.cos(a) * 23,
              vz: Math.sin(a) * 23,
              colorType: ShapeType.SQUARE,
              damage: 18,
              radius: 0.45,
              life: 0.62,
              pierce: false,
              isFlak: true,
            });
          }
          audio.playShoot(ShapeType.SQUARE);
        } else {
          // Circle: expanding 3D torus shockwave ring (+30% radius per Phase Resonance stack)
          this.shootCooldown = 0.5 / boostMult;
          const novaStacks = this.upgrades.phase_resonance;
          const maxR = 5.8 * (1 + novaStacks * 0.3);
          projectiles.spawnCircleShockwave(this.x, this.z, 26, maxR);
          if (novaStacks > 0 && this.onShockwave) {
            this.onShockwave(this.x, this.z, maxR, novaStacks);
          }
          audio.playShoot(ShapeType.CIRCLE);
        }
      }
    }
  }

  private syncVisibleForm(): void {
    this.triangleBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.TRIANGLE;
    this.squareBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.SQUARE;
    this.circleBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.CIRCLE;
    this.pentagonBuilt.group.visible = this.evolution === EvolutionState.PENTAGON;
    this.octagonBuilt.group.visible = this.evolution === EvolutionState.OCTAGON;
  }

  public setMobileVisuals(isMobile: boolean): void {
    const bandOpacity = isMobile ? 0.40 : 0.55;
    for (const child of this.octagonBuilt.beam.children) {
      const mesh = child as THREE.Mesh;
      if (mesh.material instanceof THREE.ShaderMaterial && mesh.material.uniforms.uOpacity) {
        mesh.material.uniforms.uOpacity.value = bandOpacity;
        if (mesh.material.uniforms.uIntensity) {
          mesh.material.uniforms.uIntensity.value = isMobile ? 0.28 : 0.34;
        }
      } else if (mesh.userData.isBeamBand && mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.opacity = bandOpacity;
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.root);
    this.scene.remove(this.diegetic.group);
    this.scene.remove(this.diegetic.reticle);
    this.setLabel(null);
    disposeObjectTree(this.root);
    disposeObjectTree(this.diegetic.group);
    disposeObjectTree(this.diegetic.reticle);
  }
}

/**
 * Remote Co-Op Teammate ship (Player 2 on Host, Player 1 on Client)
 * Distinct white/cyan wing-trail + floating world-space "P2"/"P1" label.
 */
export class RemotePlayer {
  public readonly root = new THREE.Group();
  public x = 3.5;
  public z = 6;
  public targetX = 3.5;
  public targetZ = 6;
  public aimAngle = 0;
  public targetAim = 0;
  public form: ShapeType = ShapeType.TRIANGLE;
  public evolution: EvolutionState = EvolutionState.BASE;
  public hp = 5;
  public maxHp = 5;
  public downed = false;
  public reviveTimer = 0;
  public readonly reviveMax = 8.0;
  public firing = false;
  public autoAim = true;
  public autoFire = true;
  public dashing = false;
  public beamActive = false;
  public fireBoostTimer = 0;
  public dashCooldown = 0;
  public shootCooldown = 0;
  public invulnTimer = 0;
  public synthesis = 0;
  public visualScale = 1.0;

  private readonly triangleBuilt: ReturnType<typeof buildTriangleShip>;
  private readonly squareBuilt: ReturnType<typeof buildSquareShip>;
  private readonly circleBuilt: ReturnType<typeof buildCircleShip>;
  private readonly pentagonBuilt: ReturnType<typeof buildPentagonShip>;
  private readonly octagonBuilt: ReturnType<typeof buildOctagonOverdriveShip>;
  private readonly downedRing: THREE.Mesh;
  private labelSprite: THREE.Sprite;
  private trailTimer = 0;

  constructor(private readonly scene: THREE.Scene, label = 'P2') {
    this.triangleBuilt = buildTriangleShip();
    this.squareBuilt = buildSquareShip();
    this.circleBuilt = buildCircleShip();
    this.pentagonBuilt = buildPentagonShip();
    this.octagonBuilt = buildOctagonOverdriveShip();

    this.root.add(
      this.triangleBuilt.group,
      this.squareBuilt.group,
      this.circleBuilt.group,
      this.pentagonBuilt.group,
      this.octagonBuilt.group,
    );

    // Distinct white/cyan teammate beacon ring beneath ship
    const beaconGeo = new THREE.RingGeometry(1.32, 1.48, 32);
    beaconGeo.rotateX(-Math.PI / 2);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xe6ffff,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beacon = new THREE.Mesh(beaconGeo, beaconMat);
    beacon.position.y = -0.58;
    this.root.add(beacon);

    const p2Halo = createRadialHaloMesh(0x7beeff, 2.75, 0.4);
    p2Halo.position.y = -0.6;
    this.root.add(p2Halo);

    const dRingGeo = new THREE.TorusGeometry(1.5, 0.1, 8, 28);
    dRingGeo.rotateX(Math.PI / 2);
    const dRingMat = new THREE.MeshBasicMaterial({
      color: COLORS.DANGER,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.downedRing = new THREE.Mesh(dRingGeo, dRingMat);
    this.downedRing.position.y = 0.25;
    this.downedRing.visible = false;
    this.root.add(this.downedRing);

    this.labelSprite = createFloatingLabelSprite(label, '#E6FFFF');
    this.root.add(this.labelSprite);

    this.root.visible = false;
    this.scene.add(this.root);
    this.syncVisibleForm();
  }

  public setLabel(label: string): void {
    this.root.remove(this.labelSprite);
    (this.labelSprite.material as THREE.SpriteMaterial).map?.dispose();
    this.labelSprite.material.dispose();
    this.labelSprite = createFloatingLabelSprite(label, '#E6FFFF');
    this.root.add(this.labelSprite);
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  public updateVisual(dt: number, time: number, particles: ParticleSystem): void {
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.fireBoostTimer = Math.max(0, this.fireBoostTimer - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.shootCooldown = Math.max(0, this.shootCooldown - dt);
    if (!this.root.visible) return;
    const damp = 1 - Math.exp(-18 * dt);
    this.x += (this.targetX - this.x) * damp;
    this.z += (this.targetZ - this.z) * damp;
    this.aimAngle = this.targetAim;

    this.root.position.set(this.x, 0.76 + Math.sin(time * 4 + 1.2) * 0.06, this.z);
    this.root.rotation.y = this.aimAngle;
    this.root.scale.setScalar(this.visualScale);
    this.syncVisibleForm();

    this.octagonBuilt.beam.visible = !this.downed && this.evolution === EvolutionState.OCTAGON && this.beamActive;
    this.downedRing.visible = this.downed;

    if (this.downed) {
      this.downedRing.rotation.z = time * 2.5;
      this.downedRing.scale.setScalar(0.88 + Math.sin(time * 9) * 0.14);
      this.circleBuilt.group.visible = false;
      this.triangleBuilt.group.visible = Math.floor(time * 8) % 2 === 0;
    } else {
      this.squareBuilt.shieldMat.uniforms.uTime.value = time;
      this.circleBuilt.ringA.rotation.z += dt * 3.0;
      this.circleBuilt.ringB.rotation.x += dt * 2.3;
      this.circleBuilt.ringC.rotation.y -= dt * 2.0;
      this.circleBuilt.auraMat.uniforms.uTime.value = time;
      this.pentagonBuilt.core.rotation.y += dt * 2.2;
      this.pentagonBuilt.shieldMat.uniforms.uTime.value = time;
      this.octagonBuilt.starA.rotation.y += dt * 4.2;
      this.octagonBuilt.starB.rotation.y -= dt * 3.6;
      this.octagonBuilt.haloOuter.rotation.y -= dt * 2.2;
      this.octagonBuilt.wings.rotation.y -= dt * 1.4;
      this.octagonBuilt.wings.scale.setScalar(1 + Math.sin(time * 6) * 0.05);
      const remoteBeamChild = this.octagonBuilt.beam.children[0] as THREE.Mesh | undefined;
      if (remoteBeamChild && remoteBeamChild.material instanceof THREE.ShaderMaterial && remoteBeamChild.material.uniforms.uTime) {
        remoteBeamChild.material.uniforms.uTime.value = time;
      }

      // Distinct white/cyan wing-trail
      this.trailTimer -= dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = this.dashing ? 0.025 : 0.06;
        particles.spawnTrail(
          this.x + (Math.random() - 0.5) * 0.4,
          0.56,
          this.z + (Math.random() - 0.5) * 0.4,
          this.dashing ? COLORS.PRISM : 0xc8faff,
          this.dashing ? 1.0 : 0.62,
          0.26,
        );
      }
    }
  }

  private syncVisibleForm(): void {
    this.triangleBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.TRIANGLE;
    this.squareBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.SQUARE;
    this.circleBuilt.group.visible =
      this.evolution === EvolutionState.BASE && this.form === ShapeType.CIRCLE;
    this.pentagonBuilt.group.visible = this.evolution === EvolutionState.PENTAGON;
    this.octagonBuilt.group.visible = this.evolution === EvolutionState.OCTAGON;
  }

  public setMobileVisuals(isMobile: boolean): void {
    const bandOpacity = isMobile ? 0.40 : 0.55;
    for (const child of this.octagonBuilt.beam.children) {
      const mesh = child as THREE.Mesh;
      if (mesh.material instanceof THREE.ShaderMaterial && mesh.material.uniforms.uOpacity) {
        mesh.material.uniforms.uOpacity.value = bandOpacity;
        if (mesh.material.uniforms.uIntensity) {
          mesh.material.uniforms.uIntensity.value = isMobile ? 0.28 : 0.34;
        }
      } else if (mesh.userData.isBeamBand && mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.opacity = bandOpacity;
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.root);
    (this.labelSprite.material as THREE.SpriteMaterial).map?.dispose();
    this.labelSprite.material.dispose();
    disposeObjectTree(this.root);
  }
}
