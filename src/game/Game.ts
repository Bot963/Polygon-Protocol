import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import {
  ARENA_HALF_H,
  ARENA_HALF_W,
  COLORS,
  COLOR_HEX,
  EnemyKind,
  EvolutionState,
  GamePhase,
  HazardKind,
  HudState,
  NetRole,
  NetStatus,
  ShapeType,
  createInitialHudState,
} from './types';
import { AudioEngine } from './AudioEngine';
import { ArenaFloorRig, createArenaFloor, setGeometryContext } from './geometry';
import { ParticleSystem } from './ParticleSystem';
import { ProceduralTexturePack, createCyberEnvironmentMap, createProceduralTextures } from './textures';
import { ChromaticVignetteShader } from './shaders';
import { Boss, Enemy, Hazard, ProjectilePool, ShardPickup } from './entities';
import { Player, RemotePlayer } from './Player';
import {
  ClientInputPacket,
  HostStatePacket,
  NetPacket,
  NetworkManager,
} from './NetworkManager';

// Module-scope reusable math helpers (zero GC in render loop)
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _intersectPt = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768;
}

export class Game {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (state: HudState) => void;
  private readonly isSoftwareGl: boolean;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer | null = null;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly vignettePass: ShaderPass | null = null;
  private readonly textures: ProceduralTexturePack;
  private readonly envTexture: THREE.Texture;

  private readonly floorRig: ArenaFloorRig;
  private readonly player: Player;
  private readonly remotePlayer: RemotePlayer;
  private readonly projectiles: ProjectilePool;
  private readonly particles: ParticleSystem;
  private readonly audio: AudioEngine;
  private readonly sharedShardGeo: THREE.BufferGeometry;
  private readonly net: NetworkManager;

  private enemies: Enemy[] = [];
  private clientEnemyMap = new Map<number, Enemy>();
  private shards: ShardPickup[] = [];
  private hazards: Hazard[] = [];
  private boss: Boss | null = null;

  // Game state
  private phase: GamePhase = GamePhase.MENU;
  private score = 0;
  private bestScore = 0;
  private multiplier = 1;
  private comboTimer = 0;
  private wave = 1;
  private waveTimer = 0;
  private bossTimer = 60;
  private spawnTimer = 0.8;
  private hazardTimer = 9.0;
  private survivalTime = 0;
  private bulletsAbsorbed = 0;
  private enemiesDefeated = 0;
  private autoFire = true;

  // Mobile & camera state
  private isMobile = false;
  private touchUi = false;
  private baseCamY = 33.8;
  private baseCamZ = 11.2;

  // Networking state
  private netRole: NetRole = NetRole.SOLO;
  private netStatus: NetStatus = 'idle';
  private roomCode = '';
  private netError: string | null = null;
  private netSendTimer = 0;
  private toastText = '';
  private toastTimer = 0;

  // Juice
  private elapsedTime = 0;
  private hitStopTimer = 0;
  private shakeStrength = 0;
  private bannerText = '';
  private bannerColor = '#00F0FF';
  private bannerTimer = 0;
  private hudEmitTimer = 0;
  private disposed = false;
  private glError: string | null = null;

  // Input (desktop + multi-touch finger-drag)
  private readonly keys = new Set<string>();
  private mouseDown = false;
  private pointerX = 0;
  private pointerY = 0;
  private aimWorldX = 0;
  private aimWorldZ = -2;

  private dragPointerId: number | null = null;
  private lastDragX = 0;
  private lastDragY = 0;
  private touchMoveAccumX = 0;
  private touchMoveAccumZ = 0;
  private touchActive = false;

  // Loop management
  private frameId = 0;
  private lastFrameTime = performance.now();

  constructor(container: HTMLElement, onHudUpdate: (state: HudState) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();

    this.isMobile = detectTouchDevice();
    this.touchUi = this.isMobile;

    try {
      const saved = window.localStorage.getItem('polygon_protocol_best_score');
      if (saved) this.bestScore = Math.max(0, parseInt(saved, 10) || 0);
    } catch {
      this.bestScore = 0;
    }

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.isMobile ? 1.16 : 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = false;
    this.renderer.setClearColor(COLORS.BG, 1);

    container.appendChild(this.renderer.domElement);

    // Scene & obsidian void atmosphere
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.BG);
    this.scene.fog = new THREE.FogExp2(COLORS.BG, 0.01);

    // Procedural dark-nebula / cyber-grid PBR environment map
    this.envTexture = createCyberEnvironmentMap(this.renderer);
    this.scene.environment = this.envTexture;

    // Generate 512x512 procedural PBR textures & inject into geometry builders
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    setGeometryContext(this.textures, this.isSoftwareGl);

    // Responsive high-angle perspective camera (~72 deg elevation)
    this.camera = new THREE.PerspectiveCamera(48, width / Math.max(1, height), 0.5, 240);
    this.updateCameraFraming(width, height);
    this.camera.position.set(0, this.baseCamY, this.baseCamZ);
    this.camera.lookAt(0, 0, 0.4);

    // Balanced 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0x88b4ff, 0x16122c, this.isMobile ? 1.0 : 0.85);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.38);
    keyLight.position.set(14, 30, 16);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x4f78ff, 0.78);
    rimLight.position.set(-18, 12, -20);
    this.scene.add(rimLight);

    // Post-Processing Bloom + Impact Chromatic Aberration & Vignette (GPU only)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        this.isMobile ? 1.02 : 0.88,
        0.38,
        this.isMobile ? 0.52 : 0.58,
      );
      this.composer.addPass(this.bloomPass);
      this.vignettePass = new ShaderPass(ChromaticVignetteShader);
      this.composer.addPass(this.vignettePass);
    }

    // Core systems
    this.floorRig = createArenaFloor();
    this.scene.add(this.floorRig.group);

    this.particles = new ParticleSystem();
    this.particles.setScorchTexture(this.textures.scorchTexture);
    this.scene.add(this.particles.group);

    this.projectiles = new ProjectilePool(300);
    this.scene.add(this.projectiles.group);

    this.sharedShardGeo = new THREE.OctahedronGeometry(this.isMobile ? 0.45 : 0.38, 0);
    this.audio = new AudioEngine();
    this.player = new Player(this.scene);
    this.player.visualScale = this.isMobile ? 1.15 : 1.0;

    this.remotePlayer = new RemotePlayer(this.scene, 'P2');
    this.remotePlayer.visualScale = this.isMobile ? 1.15 : 1.0;

    // PeerJS Serverless Co-Op Manager
    this.net = new NetworkManager({
      onStatus: (status, roomCode, error) => {
        this.netStatus = status;
        this.roomCode = roomCode;
        this.netError = error;
        this.emitHud();
      },
      onPeerConnected: (role) => {
        this.netRole = role;
        this.netStatus = 'connected';
        this.netError = null;
        if (role === NetRole.HOST) {
          this.remotePlayer.setLabel('P2');
          this.remotePlayer.setVisible(true);
          this.remotePlayer.hp = this.remotePlayer.maxHp;
          this.remotePlayer.downed = false;
          this.remotePlayer.x = 3.5;
          this.remotePlayer.z = 6;
          this.remotePlayer.targetX = 3.5;
          this.remotePlayer.targetZ = 6;
          this.showToast('P2 CONNECTED — CO-OP ACTIVE', 3.0);
          if (this.phase === GamePhase.MENU) {
            this.startGame(true);
          } else {
            this.showBanner('CO-OP LINKED · P2 JOINED', '#00F0FF', 2.4);
          }
        } else if (role === NetRole.CLIENT) {
          this.remotePlayer.setLabel('P1');
          this.remotePlayer.setVisible(true);
          this.player.setLabel('P2', '#E6FFFF');
          this.showToast('CONNECTED TO HOST', 2.5);
          this.startClientGame();
        }
        this.emitHud();
      },
      onPeerDisconnected: () => {
        const wasCoop = this.netRole !== NetRole.SOLO;
        const msg =
          this.netRole === NetRole.CLIENT
            ? 'HOST DISCONNECTED — CONTINUING SOLO'
            : 'P2 DISCONNECTED — CONTINUING SOLO';
        this.netRole = NetRole.SOLO;
        this.netStatus = 'idle';
        this.roomCode = '';
        this.remotePlayer.setVisible(false);
        this.player.setLabel(null);
        if (wasCoop && this.phase === GamePhase.PLAYING) {
          this.showToast(msg, 4.2);
          // If client drops out mid-game, continue locally seamlessly!
          this.waveTimer = 0;
          this.spawnTimer = 1.2;
        }
        this.emitHud();
      },
      onPacket: (packet) => this.handleNetPacket(packet),
    });

    this.seedAttractPreview();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.lastFrameTime = performance.now();
    this.tick();
  }

  private updateCameraFraming(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    const mobilePortrait = width < 768 || aspect < 1.0;
    this.isMobile = detectTouchDevice() || width < 768;

    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * aspect);

    // Ensure full horizontal arena ([-ARENA_HALF_W, ARENA_HALF_W]) stays visible
    const desiredHalfW = ARENA_HALF_W + (mobilePortrait ? 2.8 : 2.0);
    const distForWidth = desiredHalfW / Math.max(0.25, Math.tan(hFovRad / 2));
    const desiredHalfH = ARENA_HALF_H + (mobilePortrait ? 5.5 : 2.5);
    const distForHeight = desiredHalfH / Math.max(0.25, Math.tan(vFovRad / 2));

    const targetDist = Math.max(35, distForWidth * 0.92, distForHeight * 0.88);
    // Keep crisp ~72-degree tilt so 3D depth shines while hitboxes remain clear
    this.baseCamY = targetDist * Math.sin(THREE.MathUtils.degToRad(mobilePortrait ? 75 : 71));
    this.baseCamZ = targetDist * Math.cos(THREE.MathUtils.degToRad(mobilePortrait ? 75 : 71));

    if (this.player) this.player.visualScale = this.isMobile ? 1.15 : 1.0;
    if (this.remotePlayer) this.remotePlayer.visualScale = this.isMobile ? 1.15 : 1.0;
  }

  private seedAttractPreview(): void {
    this.clearEntities();
    const scale = this.isMobile ? 1.15 : 1.0;
    const e1 = new Enemy(EnemyKind.DART, -11, -6, 1, this.scene);
    const e2 = new Enemy(EnemyKind.BULWARK, 11, -7, 1, this.scene);
    const e3 = new Enemy(EnemyKind.PULSE, 0, -9, 1, this.scene);
    [e1, e2, e3].forEach((e) => {
      e.group.scale.multiplyScalar(scale);
      this.enemies.push(e);
    });
    this.floorRig.pushRipple(0, 0, 0.8, COLORS.CYAN);
  }

  public startGame(isCoopHost = false): void {
    this.audio.init();
    this.audio.startMusic();
    this.audio.setPaused(false);

    if (isCoopHost) {
      this.netRole = NetRole.HOST;
    } else if (this.netRole === NetRole.CLIENT) {
      // Request restart from host
      this.net.send({ t: 'ev', kind: 'restart' });
      return;
    } else if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'restart' });
    }

    this.clearEntities();
    this.player.reset();
    this.player.x = this.netRole === NetRole.HOST ? -3.0 : 0;
    this.player.z = 6;
    if (this.netRole === NetRole.HOST) {
      this.remotePlayer.hp = this.remotePlayer.maxHp;
      this.remotePlayer.downed = false;
      this.remotePlayer.reviveTimer = 0;
      this.remotePlayer.evolution = EvolutionState.BASE;
      this.remotePlayer.setVisible(this.net.isConnected());
    } else {
      this.remotePlayer.setVisible(false);
    }

    this.score = 0;
    this.multiplier = 1;
    this.comboTimer = 0;
    this.wave = 1;
    this.waveTimer = 0;
    this.bossTimer = 60;
    this.spawnTimer = 0.7;
    this.hazardTimer = 10.5;
    this.survivalTime = 0;
    this.bulletsAbsorbed = 0;
    this.enemiesDefeated = 0;
    this.hitStopTimer = 0;
    this.shakeStrength = 0;
    this.phase = GamePhase.PLAYING;
    this.showBanner(
      this.netRole === NetRole.HOST ? 'CO-OP ARENA — WAITING FOR P2' : 'WAVE 1 — PROTOCOL ACTIVE',
      '#00F0FF',
      2.2,
    );
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.0, COLORS.CYAN);
    this.spawnWavePack();
    this.emitHud();
  }

  private startClientGame(): void {
    this.audio.init();
    this.audio.startMusic();
    this.audio.setPaused(false);
    this.clearEntities();
    this.player.reset();
    this.player.x = 3.2;
    this.player.z = 6;
    this.remotePlayer.setVisible(true);
    this.phase = GamePhase.PLAYING;
    this.showBanner('CO-OP CONNECTED — YOU ARE P2', '#E6FFFF', 2.4);
    this.emitHud();
  }

  public hostCoopRoom(): void {
    this.audio.init();
    this.netRole = NetRole.HOST;
    this.net.hostRoom();
    this.startGame(true);
    this.showToast('HOSTING — SHARE ROOM ID WITH P2', 3.5);
  }

  public joinCoopRoom(code: string): void {
    this.audio.init();
    this.net.joinRoom(code);
  }

  public leaveCoopRoom(): void {
    this.net.disconnect(true);
    this.netRole = NetRole.SOLO;
    this.remotePlayer.setVisible(false);
    this.player.setLabel(null);
    this.emitHud();
  }

  public togglePause(): void {
    if (this.phase === GamePhase.PLAYING) {
      this.phase = GamePhase.PAUSED;
      this.audio.setPaused(true);
      this.emitHud();
    } else if (this.phase === GamePhase.PAUSED) {
      this.phase = GamePhase.PLAYING;
      this.audio.setPaused(false);
      this.lastFrameTime = performance.now();
      this.emitHud();
    }
  }

  public toggleMute(): void {
    this.audio.init();
    this.audio.setMuted(!this.audio.isMuted());
    this.emitHud();
  }

  public setVolume(vol: number): void {
    this.audio.init();
    this.audio.setVolume(vol);
    this.emitHud();
  }

  public toggleAutoFire(): void {
    this.autoFire = !this.autoFire;
    this.emitHud();
  }

  public toggleTouchUi(): void {
    this.touchUi = !this.touchUi;
    this.emitHud();
  }

  public selectForm(form: ShapeType): void {
    if (this.phase !== GamePhase.PLAYING || this.player.downed) return;
    this.audio.init();
    this.player.setForm(form, this.particles, this.audio);
    this.emitHud();
  }

  public shiftShape(): void {
    if (this.phase !== GamePhase.PLAYING || this.player.downed) return;
    this.audio.init();
    this.player.cycleForm(1, this.particles, this.audio);
    this.emitHud();
  }

  public triggerDash(): void {
    if (this.phase !== GamePhase.PLAYING || this.player.downed) return;
    this.audio.init();
    const { mx, mz } = this.getMoveVector();
    this.player.triggerDash(mx, mz, this.particles, this.audio);
    this.emitHud();
  }

  private showToast(text: string, duration = 3.2): void {
    this.toastText = text;
    this.toastTimer = duration;
  }

  private showBanner(text: string, color: string, duration = 2.2): void {
    this.bannerText = text;
    this.bannerColor = color;
    this.bannerTimer = duration;
  }

  private clearEntities(): void {
    this.enemies.forEach((e) => e.dispose(this.scene));
    this.enemies = [];
    this.clientEnemyMap.forEach((e) => e.dispose(this.scene));
    this.clientEnemyMap.clear();
    this.shards.forEach((s) => {
      this.scene.remove(s.mesh);
      s.dispose();
    });
    this.shards = [];
    this.hazards.forEach((h) => h.dispose());
    this.hazards = [];
    if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
    this.projectiles.clear();
    this.particles.clear();
  }

  private addScore(points: number): void {
    this.score += Math.round(points * this.multiplier);
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        window.localStorage.setItem('polygon_protocol_best_score', String(this.bestScore));
      } catch {
        // ignore storage errors
      }
    }
  }

  private bumpCombo(): void {
    this.comboTimer = 4.2;
    this.multiplier = Math.min(8, this.multiplier + 0.34);
  }

  private spawnShard(x: number, z: number, colorHex: number, value = 7): void {
    if (this.shards.length >= 42) return;
    const s = new ShardPickup(x, z, colorHex, value, this.sharedShardGeo);
    this.scene.add(s.mesh);
    this.shards.push(s);
  }

  private randomEdgeSpawn(): { x: number; z: number } {
    const side = Math.floor(Math.random() * 4);
    if (side === 0) return { x: (Math.random() - 0.5) * (ARENA_HALF_W * 1.7), z: -ARENA_HALF_H + 1.5 };
    if (side === 1) return { x: (Math.random() - 0.5) * (ARENA_HALF_W * 1.7), z: ARENA_HALF_H - 1.5 };
    if (side === 2) return { x: -ARENA_HALF_W + 1.5, z: (Math.random() - 0.5) * (ARENA_HALF_H * 1.7) };
    return { x: ARENA_HALF_W - 1.5, z: (Math.random() - 0.5) * (ARENA_HALF_H * 1.7) };
  }

  private spawnWavePack(): void {
    if (this.enemies.length >= 16) return;
    const scale = 1 + (this.wave - 1) * 0.14;
    const roll = Math.random();

    if (roll < 0.38) {
      const pt = this.randomEdgeSpawn();
      const count = 2 + Math.min(3, Math.floor(this.wave / 2));
      for (let i = 0; i < count; i++) {
        const ox = (Math.random() - 0.5) * 3.5;
        const oz = (Math.random() - 0.5) * 3.5;
        this.enemies.push(
          new Enemy(
            EnemyKind.DART,
            THREE.MathUtils.clamp(pt.x + ox, -ARENA_HALF_W + 1.5, ARENA_HALF_W - 1.5),
            THREE.MathUtils.clamp(pt.z + oz, -ARENA_HALF_H + 1.5, ARENA_HALF_H - 1.5),
            scale,
            this.scene,
          ),
        );
      }
    } else if (roll < 0.64) {
      const pt = this.randomEdgeSpawn();
      this.enemies.push(new Enemy(EnemyKind.BULWARK, pt.x, pt.z, scale, this.scene));
      if (this.wave >= 2) {
        const pt2 = this.randomEdgeSpawn();
        this.enemies.push(new Enemy(EnemyKind.DART, pt2.x, pt2.z, scale, this.scene));
      }
    } else if (roll < 0.86) {
      const pt = this.randomEdgeSpawn();
      this.enemies.push(new Enemy(EnemyKind.PULSE, pt.x, pt.z, scale, this.scene));
      const pt2 = this.randomEdgeSpawn();
      this.enemies.push(new Enemy(EnemyKind.DART, pt2.x, pt2.z, scale, this.scene));
    } else {
      const pt = this.randomEdgeSpawn();
      this.enemies.push(new Enemy(EnemyKind.SPLITTER, pt.x, pt.z, scale, this.scene));
    }
  }

  private spawnBoss(): void {
    if (this.boss) return;
    this.boss = new Boss(this.wave, this.scene);
    this.audio.playBossSpawn();
    this.shakeStrength = Math.max(this.shakeStrength, 0.75);
    this.floorRig.pushRipple(0, -4, 1.5, COLORS.GOLD);
    this.showBanner('WARNING — THE ARCHITECT', '#FFE066', 3.0);
  }

  private spawnHazard(): void {
    if (this.hazards.length >= 3) return;
    const roll = Math.random();
    if (roll < 0.44) {
      this.hazards.push(new Hazard(HazardKind.LASER_GATE, this.scene));
    } else if (roll < 0.74) {
      this.hazards.push(new Hazard(HazardKind.GRAVITY_WELL, this.scene));
    } else {
      this.hazards.push(new Hazard(HazardKind.GLITCH_TILE, this.scene));
    }
  }

  private handleEnemyDeath(enemy: Enemy): void {
    this.enemiesDefeated++;
    this.addScore(enemy.scoreValue);
    this.bumpCombo();

    const isElite = enemy.kind === EnemyKind.SPLITTER;
    this.audio.playExplosion(isElite ? 1.5 : 0.9);
    this.particles.spawnBurst(enemy.x, 0.8, enemy.z, enemy.colorHex, isElite ? 26 : 14, isElite ? 14 : 10, isElite ? 1.25 : 0.9);
    this.particles.spawnRing(enemy.x, 0.35, enemy.z, enemy.colorHex, 0.5, isElite ? 5.2 : 2.8, 0.36);
    this.floorRig.pushRipple(enemy.x, enemy.z, isElite ? 1.3 : 0.72, enemy.colorHex);
    this.shakeStrength = Math.max(this.shakeStrength, isElite ? 0.55 : 0.2);

    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'sfx_boom', x: enemy.x, z: enemy.z, c: enemy.colorHex, v: isElite ? 1.5 : 0.9 });
    }

    if (isElite) {
      this.hitStopTimer = 0.05;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        this.enemies.push(
          new Enemy(
            EnemyKind.MINI,
            THREE.MathUtils.clamp(enemy.x + Math.cos(a) * 1.6, -ARENA_HALF_W + 1.2, ARENA_HALF_W - 1.2),
            THREE.MathUtils.clamp(enemy.z + Math.sin(a) * 1.6, -ARENA_HALF_H + 1.2, ARENA_HALF_H - 1.2),
            1 + (this.wave - 1) * 0.12,
            this.scene,
          ),
        );
      }
      this.spawnShard(enemy.x - 0.8, enemy.z, COLORS.CYAN, 11);
      this.spawnShard(enemy.x + 0.8, enemy.z, COLORS.AMBER, 11);
      this.spawnShard(enemy.x, enemy.z + 0.8, COLORS.MAGENTA, 11);
    } else {
      const shardCount = enemy.kind === EnemyKind.BULWARK || enemy.kind === EnemyKind.PULSE ? 2 : 1;
      for (let i = 0; i < shardCount; i++) {
        this.spawnShard(enemy.x, enemy.z, enemy.colorHex, 7);
      }
    }

    enemy.dispose(this.scene);
  }

  private damagePlayer(reasonColor: number = COLORS.DANGER): void {
    if (!this.player.takeDamage(1)) return;
    this.audio.playDamage();
    this.shakeStrength = Math.max(this.shakeStrength, 0.75);
    this.multiplier = Math.max(1, Math.floor(this.multiplier * 0.6));
    this.comboTimer = 0;
    this.particles.spawnBurst(this.player.x, 0.9, this.player.z, reasonColor, 20, 12, 1.0);
    this.particles.spawnRing(this.player.x, 0.4, this.player.z, COLORS.DANGER, 0.6, 5.5, 0.42);
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.4, COLORS.DANGER);

    if (this.player.hp <= 0) {
      if (this.netRole === NetRole.HOST && this.net.isConnected() && !this.remotePlayer.downed) {
        // Enter downed ghost state for 8s so P2 can revive!
        this.player.enterDowned();
        this.showBanner('P1 DOWN — P2 CAN REVIVE', '#FF2A4B', 2.8);
      } else if (this.netRole === NetRole.SOLO || !this.net.isConnected() || this.remotePlayer.downed) {
        this.phase = GamePhase.GAMEOVER;
        this.audio.setBeamActive(false);
        this.audio.playExplosion(1.8);
        this.emitHud();
      }
    }
  }

  private damageRemotePlayer(reasonColor: number = COLORS.DANGER): void {
    if (this.remotePlayer.downed || this.remotePlayer.invulnTimer > 0 || this.remotePlayer.dashing || this.player.evolution === EvolutionState.OCTAGON) {
      return;
    }
    this.remotePlayer.hp = Math.max(0, this.remotePlayer.hp - 1);
    this.remotePlayer.invulnTimer = 1.35;
    this.particles.spawnBurst(this.remotePlayer.x, 0.9, this.remotePlayer.z, reasonColor, 16, 10, 0.9);
    if (this.remotePlayer.hp <= 0) {
      if (!this.player.downed) {
        this.remotePlayer.downed = true;
        this.remotePlayer.reviveTimer = this.remotePlayer.reviveMax;
        this.showBanner('P2 DOWN — TOUCH TO REVIVE', '#FF2A4B', 2.8);
      } else {
        this.phase = GamePhase.GAMEOVER;
        this.audio.setBeamActive(false);
        this.emitHud();
      }
    }
  }

  private getMoveVector(): { mx: number; mz: number } {
    let mx = 0;
    let mz = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
    return { mx, mz };
  }

  private findNearestTarget(x: number, z: number): { tx: number; tz: number } | null {
    let bestD = Infinity;
    let best: { tx: number; tz: number } | null = null;
    for (const e of this.enemies) {
      const d = (e.x - x) * (e.x - x) + (e.z - z) * (e.z - z);
      if (d < bestD) {
        bestD = d;
        best = { tx: e.x, tz: e.z };
      }
    }
    this.clientEnemyMap.forEach((e) => {
      const d = (e.x - x) * (e.x - x) + (e.z - z) * (e.z - z);
      if (d < bestD) {
        bestD = d;
        best = { tx: e.x, tz: e.z };
      }
    });
    if (this.boss && this.boss.active) {
      const d = (this.boss.x - x) * (this.boss.x - x) + (this.boss.z - z) * (this.boss.z - z);
      if (d < bestD) {
        best = { tx: this.boss.x, tz: this.boss.z };
      }
    }
    return best;
  }

  private applyTouchDragMovement(): void {
    if (Math.abs(this.touchMoveAccumX) > 0.001 || Math.abs(this.touchMoveAccumZ) > 0.001) {
      this.player.x = THREE.MathUtils.clamp(
        this.player.x + this.touchMoveAccumX,
        -ARENA_HALF_W + 1.0,
        ARENA_HALF_W - 1.0,
      );
      this.player.z = THREE.MathUtils.clamp(
        this.player.z + this.touchMoveAccumZ,
        -ARENA_HALF_H + 1.0,
        ARENA_HALF_H - 1.0,
      );
      this.touchMoveAccumX = 0;
      this.touchMoveAccumZ = 0;
    }
  }

  private updateHostOrSoloGameplay(dt: number): void {
    this.survivalTime += dt;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.multiplier = Math.max(1, this.multiplier - 1);
        if (this.multiplier > 1) this.comboTimer = 2.0;
      }
    }

    this.waveTimer += dt;
    if (this.waveTimer >= 15) {
      this.waveTimer = 0;
      this.wave++;
      this.showBanner(`WAVE ${this.wave}`, '#00F0FF', 1.8);
      if (this.wave % 5 === 0 && !this.boss) {
        this.spawnBoss();
      }
    }

    if (!this.boss) {
      this.bossTimer -= dt;
      if (this.bossTimer <= 0) {
        this.bossTimer = 60;
        this.spawnBoss();
      }
    }

    this.spawnTimer -= dt;
    const targetInterval = this.boss ? 5.6 : Math.max(1.5, 3.6 - this.wave * 0.22);
    if (this.spawnTimer <= 0) {
      this.spawnTimer = targetInterval;
      this.spawnWavePack();
    }

    this.hazardTimer -= dt;
    if (this.hazardTimer <= 0) {
      this.hazardTimer = Math.max(6.2, 11.2 - this.wave * 0.35);
      this.spawnHazard();
    }

    // Local Player movement & touch-auto-aim
    const { mx, mz } = this.getMoveVector();
    this.applyTouchDragMovement();

    if (this.touchUi && this.touchActive) {
      const target = this.findNearestTarget(this.player.x, this.player.z);
      if (target) {
        this.aimWorldX = target.tx;
        this.aimWorldZ = target.tz;
      }
    } else {
      this.updateAimRaycast();
    }

    const isFiring = this.autoFire || this.mouseDown || this.touchActive;
    this.player.update(
      dt,
      this.elapsedTime,
      mx,
      mz,
      this.aimWorldX,
      this.aimWorldZ,
      isFiring,
      this.projectiles,
      this.particles,
      this.audio,
    );

    // Handle Co-Op Player 2 simulation (authoritative host)
    const coopActive = this.netRole === NetRole.HOST && this.net.isConnected();
    if (coopActive) {
      this.remotePlayer.evolution = this.player.evolution;
      this.remotePlayer.updateVisual(dt, this.elapsedTime, this.particles);

      // Revive countdowns
      if (this.player.downed) {
        this.player.reviveTimer -= dt;
        const d = Math.hypot(this.player.x - this.remotePlayer.x, this.player.z - this.remotePlayer.z);
        if (!this.remotePlayer.downed && d < 2.3) {
          this.player.revive(3);
          this.particles.spawnRing(this.player.x, 0.6, this.player.z, COLORS.CYAN, 0.6, 4.5, 0.4);
          this.showBanner('P1 REVIVED!', '#00F0FF', 1.8);
        } else if (this.player.reviveTimer <= 0) {
          this.phase = GamePhase.GAMEOVER;
          this.emitHud();
          return;
        }
      }
      if (this.remotePlayer.downed) {
        this.remotePlayer.reviveTimer -= dt;
        const d = Math.hypot(this.player.x - this.remotePlayer.x, this.player.z - this.remotePlayer.z);
        if (!this.player.downed && d < 2.3) {
          this.remotePlayer.downed = false;
          this.remotePlayer.hp = 3;
          this.remotePlayer.invulnTimer = 2.0;
          this.particles.spawnRing(this.remotePlayer.x, 0.6, this.remotePlayer.z, 0xe6ffff, 0.6, 4.5, 0.4);
          this.showBanner('P2 REVIVED!', '#E6FFFF', 1.8);
        } else if (this.remotePlayer.reviveTimer <= 0) {
          this.phase = GamePhase.GAMEOVER;
          this.emitHud();
          return;
        }
      }

      // Spawn P2 weapons authoritatively on host
      if (!this.remotePlayer.downed && this.remotePlayer.firing && this.remotePlayer.shootCooldown <= 0) {
        const rx = this.remotePlayer.x;
        const rz = this.remotePlayer.z;
        const dx = -Math.sin(this.remotePlayer.aimAngle);
        const dz = -Math.cos(this.remotePlayer.aimAngle);
        if (this.remotePlayer.evolution === EvolutionState.OCTAGON) {
          this.remotePlayer.beamActive = true;
        } else if (this.remotePlayer.evolution === EvolutionState.PENTAGON) {
          this.remotePlayer.beamActive = false;
          this.remotePlayer.shootCooldown = 0.16;
          this.projectiles.spawnPlayerShot({
            x: rx + dx * 1.1,
            z: rz + dz * 1.1,
            vx: dx * 32,
            vz: dz * 32,
            colorType: ShapeType.TRIANGLE,
            damage: 20,
            radius: 0.42,
            life: 1.4,
            pierce: true,
          });
        } else if (this.remotePlayer.form === ShapeType.TRIANGLE) {
          this.remotePlayer.beamActive = false;
          this.remotePlayer.shootCooldown = this.remotePlayer.fireBoostTimer > 0 ? 0.09 : 0.13;
          this.projectiles.spawnPlayerShot({
            x: rx + dx * 1.1,
            z: rz + dz * 1.1,
            vx: dx * 36,
            vz: dz * 36,
            colorType: ShapeType.TRIANGLE,
            damage: 19,
            radius: 0.38,
            life: 1.35,
            pierce: true,
          });
        } else if (this.remotePlayer.form === ShapeType.SQUARE) {
          this.remotePlayer.beamActive = false;
          this.remotePlayer.shootCooldown = 0.46;
          const baseAng = Math.atan2(dz, dx);
          for (let i = -2; i <= 2; i++) {
            const a = baseAng + i * 0.16;
            this.projectiles.spawnPlayerShot({
              x: rx + Math.cos(a),
              z: rz + Math.sin(a),
              vx: Math.cos(a) * 22,
              vz: Math.sin(a) * 22,
              colorType: ShapeType.SQUARE,
              damage: 17,
              radius: 0.44,
              life: 0.48,
              pierce: false,
              isFlak: true,
            });
          }
        } else {
          this.remotePlayer.beamActive = false;
          this.remotePlayer.shootCooldown = 0.52;
          this.projectiles.spawnCircleShockwave(rx, rz, 24, 5.5);
        }
      } else {
        this.remotePlayer.beamActive =
          !this.remotePlayer.downed &&
          this.remotePlayer.firing &&
          this.remotePlayer.evolution === EvolutionState.OCTAGON;
      }
    }

    // Hazards
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      const res = h.update(dt);

      if (h.kind === HazardKind.LASER_GATE && h.isLive) {
        const dist = h.horizontal
          ? Math.abs(this.player.z - h.posCoord)
          : Math.abs(this.player.x - h.posCoord);
        if (dist < 0.72 + this.player.getHitboxRadius()) {
          const matching =
            this.player.evolution === EvolutionState.OCTAGON ||
            this.player.isDashing() ||
            (this.player.evolution === EvolutionState.PENTAGON &&
              (h.colorType === ShapeType.TRIANGLE || h.colorType === ShapeType.SQUARE)) ||
            (this.player.evolution === EvolutionState.BASE && this.player.form === h.colorType);
          if (!matching) this.damagePlayer(COLOR_HEX[h.colorType]);
        }
      } else if (h.kind === HazardKind.GRAVITY_WELL && h.isLive) {
        const dx = h.x - this.player.x;
        const dz = h.z - this.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist < h.radius && dist > 0.2) {
          const pull = (1 - dist / h.radius) * 8.2 * dt;
          this.player.x = THREE.MathUtils.clamp(this.player.x + (dx / dist) * pull, -ARENA_HALF_W + 1, ARENA_HALF_W - 1);
          this.player.z = THREE.MathUtils.clamp(this.player.z + (dz / dist) * pull, -ARENA_HALF_H + 1, ARENA_HALF_H - 1);
        }
        for (const p of this.projectiles.items) {
          if (!p.active || p.fromPlayer || p.isShockwave) continue;
          const bdx = h.x - p.x;
          const bdz = h.z - p.z;
          const bd = Math.hypot(bdx, bdz);
          if (bd < h.radius * 1.15 && bd > 0.2) {
            p.vx += (bdx / bd) * 9.0 * dt;
            p.vz += (bdz / bd) * 9.0 * dt;
          }
        }
      } else if (h.kind === HazardKind.GLITCH_TILE && h.isLive) {
        if (Math.abs(this.player.x - h.x) < h.tileHalf && Math.abs(this.player.z - h.z) < h.tileHalf) {
          this.player.drainSynthesis(24 * dt);
        }
      }

      if (res.imploded) {
        this.particles.spawnRing(h.x, 0.4, h.z, COLORS.VIOLET, 0.8, 6.2, 0.45);
        this.particles.spawnBurst(h.x, 0.7, h.z, COLORS.VIOLET, 18, 12, 1.0);
        this.floorRig.pushRipple(h.x, h.z, 1.2, COLORS.VIOLET);
        this.audio.playExplosion(1.1);
        if (Math.hypot(this.player.x - h.x, this.player.z - h.z) < 4.0) {
          this.damagePlayer(COLORS.VIOLET);
        }
      }

      if (!h.active) {
        h.dispose();
        this.hazards.splice(i, 1);
      }
    }

    // Update enemies (target nearest alive player!)
    const enemyScale = this.isMobile ? 1.15 : 1.0;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      let targetX = this.player.x;
      let targetZ = this.player.z;
      if (coopActive && !this.remotePlayer.downed) {
        const d1 = this.player.downed ? Infinity : Math.hypot(e.x - this.player.x, e.z - this.player.z);
        const d2 = Math.hypot(e.x - this.remotePlayer.x, e.z - this.remotePlayer.z);
        if (d2 < d1) {
          targetX = this.remotePlayer.x;
          targetZ = this.remotePlayer.z;
        }
      }
      e.update(dt, targetX, targetZ, this.elapsedTime, this.projectiles);
      e.group.scale.multiplyScalar(enemyScale);

      const d = Math.hypot(e.x - this.player.x, e.z - this.player.z);
      if (!this.player.downed && d < e.radius + this.player.getHitboxRadius()) {
        if (this.player.evolution === EvolutionState.OCTAGON) {
          if (e.takeDamage(120 * dt)) {
            this.handleEnemyDeath(e);
            this.enemies.splice(i, 1);
            continue;
          }
        } else {
          this.damagePlayer(e.colorHex);
        }
      }
      if (coopActive && !this.remotePlayer.downed) {
        const d2 = Math.hypot(e.x - this.remotePlayer.x, e.z - this.remotePlayer.z);
        if (d2 < e.radius + 0.65) {
          this.damageRemotePlayer(e.colorHex);
        }
      }
    }

    // Update Boss
    if (this.boss && this.boss.active) {
      this.boss.update(dt, this.player.x, this.player.z, this.projectiles);
      const bd = Math.hypot(this.boss.x - this.player.x, this.boss.z - this.player.z);
      if (bd < this.boss.getActiveRadius() + this.player.getHitboxRadius() - 0.6) {
        this.damagePlayer(COLORS.GOLD);
      }
    }

    // Octagon Overdrive continuous prismatic laser beam (P1 + optional P2)
    const beamSources: Array<{ x: number; z: number; angle: number }> = [];
    if (this.player.beamActive && this.player.evolution === EvolutionState.OCTAGON) {
      beamSources.push({ x: this.player.x, z: this.player.z, angle: this.player.aimAngle });
    }
    if (coopActive && this.remotePlayer.beamActive && this.remotePlayer.evolution === EvolutionState.OCTAGON) {
      beamSources.push({ x: this.remotePlayer.x, z: this.remotePlayer.z, angle: this.remotePlayer.aimAngle });
    }

    for (const bs of beamSources) {
      const dirX = -Math.sin(bs.angle);
      const dirZ = -Math.cos(bs.angle);
      const beamHalfW = 1.45;
      const beamLen = 46;
      for (let i = this.enemies.length - 1; i >= 0; i--) {
        const e = this.enemies[i];
        const rx = e.x - bs.x;
        const rz = e.z - bs.z;
        const along = rx * dirX + rz * dirZ;
        if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + e.radius) {
          if (e.takeDamage(210 * dt)) {
            this.handleEnemyDeath(e);
            this.enemies.splice(i, 1);
          }
        }
      }
      if (this.boss && this.boss.active) {
        const rx = this.boss.x - bs.x;
        const rz = this.boss.z - bs.z;
        const along = rx * dirX + rz * dirZ;
        if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + this.boss.getActiveRadius()) {
          this.handleBossHitResult(this.boss.takeDamage(240 * dt));
        }
      }
      for (const p of this.projectiles.items) {
        if (!p.active || p.fromPlayer) continue;
        const rx = p.x - bs.x;
        const rz = p.z - bs.z;
        const along = rx * dirX + rz * dirZ;
        if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + p.radius) {
          p.deactivate();
          this.bulletsAbsorbed++;
          this.addScore(15);
        }
      }
    }

    // Update projectiles & collisions
    const pDirX = -Math.sin(this.player.aimAngle);
    const pDirZ = -Math.cos(this.player.aimAngle);
    const playerHitR = this.player.getHitboxRadius();
    const projScale = this.isMobile ? 1.15 : 1.0;

    for (const p of this.projectiles.items) {
      if (!p.active) continue;
      p.update(dt);
      if (!p.active) continue;
      if (!p.isShockwave && this.isMobile) {
        p.mesh.scale.setScalar(projScale);
      }

      if (p.fromPlayer) {
        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (p.hitIds.has(e.id)) continue;
          if (Math.hypot(p.x - e.x, p.z - e.z) < p.radius + e.radius) {
            p.hitIds.add(e.id);
            const killed = e.takeDamage(p.damage);
            this.particles.spawnTrail(p.x, 0.65, p.z, e.colorHex, 0.55, 0.16);
            if (killed) {
              this.handleEnemyDeath(e);
              this.enemies.splice(i, 1);
            }
            if (!p.pierce) {
              p.deactivate();
              break;
            }
          }
        }

        if (p.active && this.boss && this.boss.active && !p.hitIds.has(-999)) {
          if (Math.hypot(p.x - this.boss.x, p.z - this.boss.z) < p.radius + this.boss.getActiveRadius()) {
            p.hitIds.add(-999);
            this.handleBossHitResult(this.boss.takeDamage(p.damage));
            if (!p.pierce) p.deactivate();
          }
        }
      } else {
        // Enemy bullet vs P1 shield / hull
        if (!this.player.downed) {
          const dx = p.x - this.player.x;
          const dz = p.z - this.player.z;
          const dist = Math.hypot(dx, dz);

          if (this.player.hasFrontalShield() && dist < 2.15 + p.radius && dist > 0.65) {
            const dot = (dx * pDirX + dz * pDirZ) / dist;
            if (dot > 0.42) {
              if (p.colorType === ShapeType.SQUARE) {
                this.audio.playAbsorb(true);
                this.bulletsAbsorbed++;
                this.addScore(45);
                this.player.addSynthesis(5.5, this.particles, this.audio, this.onPlayerEvolve);
                const speed = Math.hypot(p.vx, p.vz) * 1.45;
                p.deactivate();
                this.projectiles.spawnPlayerShot({
                  x: this.player.x + pDirX * 1.9,
                  z: this.player.z + pDirZ * 1.9,
                  vx: pDirX * Math.max(22, speed),
                  vz: pDirZ * Math.max(22, speed),
                  colorType: ShapeType.SQUARE,
                  damage: 56,
                  radius: 0.56,
                  life: 2.0,
                  pierce: true,
                  isFlak: true,
                  isReflected: true,
                });
                this.player.triggerShieldRipple(p.x, p.z, this.elapsedTime);
                this.particles.spawnRing(p.x, 0.6, p.z, COLORS.GOLD, 0.3, 1.8, 0.2);
                continue;
              } else if (!p.fromBoss) {
                this.player.triggerShieldRipple(p.x, p.z, this.elapsedTime);
                this.particles.spawnTrail(p.x, 0.6, p.z, COLORS.AMBER, 0.65, 0.16);
                p.deactivate();
                continue;
              }
            }
          }

          if (dist < playerHitR + p.radius) {
            const inOverdrive = this.player.evolution === EvolutionState.OCTAGON;
            const matchingCyan =
              p.colorType === ShapeType.TRIANGLE &&
              (this.player.form === ShapeType.TRIANGLE || this.player.evolution === EvolutionState.PENTAGON);
            const matchingMagenta =
              p.colorType === ShapeType.CIRCLE && this.player.evolution === EvolutionState.BASE && this.player.form === ShapeType.CIRCLE;
            const matchingAmber =
              p.colorType === ShapeType.SQUARE &&
              (this.player.form === ShapeType.SQUARE || this.player.evolution === EvolutionState.PENTAGON);

            if (inOverdrive || matchingCyan || matchingMagenta || matchingAmber) {
              this.bulletsAbsorbed++;
              this.addScore(35);
              this.bumpCombo();
              this.audio.playAbsorb(false);
              this.particles.spawnRing(p.x, 0.55, p.z, COLOR_HEX[p.colorType], 0.25, 1.5, 0.18);
              if (matchingCyan) {
                this.player.grantFireBoost();
                this.player.addSynthesis(6.0, this.particles, this.audio, this.onPlayerEvolve);
              } else if (matchingMagenta) {
                this.player.resetDashCooldown();
                this.player.addSynthesis(6.0, this.particles, this.audio, this.onPlayerEvolve);
              } else if (matchingAmber) {
                this.player.addSynthesis(5.5, this.particles, this.audio, this.onPlayerEvolve);
              }
              p.deactivate();
              continue;
            } else {
              p.deactivate();
              this.damagePlayer(COLOR_HEX[p.colorType]);
              continue;
            }
          }
        }

        // Enemy bullet vs P2 (Co-Op Host check)
        if (coopActive && !this.remotePlayer.downed) {
          const dist2 = Math.hypot(p.x - this.remotePlayer.x, p.z - this.remotePlayer.z);
          if (dist2 < 0.6 + p.radius) {
            const match =
              this.player.evolution === EvolutionState.OCTAGON ||
              this.remotePlayer.form === p.colorType;
            if (match) {
              this.bulletsAbsorbed++;
              this.addScore(35);
              this.bumpCombo();
              this.player.addSynthesis(5.5, this.particles, this.audio, this.onPlayerEvolve);
              if (p.colorType === ShapeType.TRIANGLE) this.remotePlayer.fireBoostTimer = 2.4;
              if (p.colorType === ShapeType.CIRCLE) this.remotePlayer.dashCooldown = 0;
              p.deactivate();
            } else {
              p.deactivate();
              this.damageRemotePlayer(COLOR_HEX[p.colorType]);
            }
          }
        }
      }
    }

    // Update Shards (either player can collect into Team Synthesis!)
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i];
      let targetX = this.player.x;
      let targetZ = this.player.z;
      if (coopActive && !this.remotePlayer.downed) {
        const d1 = Math.hypot(s.x - this.player.x, s.z - this.player.z);
        const d2 = Math.hypot(s.x - this.remotePlayer.x, s.z - this.remotePlayer.z);
        if (d2 < d1) {
          targetX = this.remotePlayer.x;
          targetZ = this.remotePlayer.z;
        }
      }
      const collected = s.update(dt, targetX, targetZ, this.elapsedTime);
      if (collected) {
        this.audio.playAbsorb(false);
        this.addScore(50);
        this.player.addSynthesis(s.value, this.particles, this.audio, this.onPlayerEvolve);
        this.particles.spawnRing(s.x, 0.4, s.z, COLORS.GOLD, 0.2, 1.4, 0.2);
        this.scene.remove(s.mesh);
        s.dispose();
        this.shards.splice(i, 1);
      } else if (!s.active) {
        this.scene.remove(s.mesh);
        s.dispose();
        this.shards.splice(i, 1);
      }
    }
  }

  private updateClientGameplay(dt: number): void {
    // Client moves locally with zero input lag, sends input packets to Host
    const { mx, mz } = this.getMoveVector();
    this.applyTouchDragMovement();

    if (this.touchUi && this.touchActive) {
      const target = this.findNearestTarget(this.player.x, this.player.z);
      if (target) {
        this.aimWorldX = target.tx;
        this.aimWorldZ = target.tz;
      }
    } else {
      this.updateAimRaycast();
    }

    const firing = this.autoFire || this.mouseDown || this.touchActive;
    // Update local ship visually (no local spawning of projectiles—Host spawns authoritatively!)
    this.player.update(
      dt,
      this.elapsedTime,
      mx,
      mz,
      this.aimWorldX,
      this.aimWorldZ,
      false, // suppress duplicate local shots on client
      this.projectiles,
      this.particles,
      this.audio,
    );
    this.player.beamActive = firing && this.player.evolution === EvolutionState.OCTAGON && !this.player.downed;
    this.remotePlayer.updateVisual(dt, this.elapsedTime, this.particles);

    // Smoothly move client's visual bullets between Host snapshots
    for (const p of this.projectiles.items) {
      if (p.active) p.update(dt);
    }

    // Send input packet (~25 Hz)
    this.netSendTimer -= dt;
    if (this.netSendTimer <= 0 && this.net.isConnected()) {
      this.netSendTimer = 0.04;
      const pkt: ClientInputPacket = {
        t: 'in',
        x: Number(this.player.x.toFixed(2)),
        z: Number(this.player.z.toFixed(2)),
        a: Number(this.player.aimAngle.toFixed(3)),
        f: this.player.form,
        fi: firing,
        d: this.player.isDashing(),
        r: false,
      };
      this.net.send(pkt);
    }
  }

  private broadcastHostSnapshot(): void {
    if (this.netRole !== NetRole.HOST || !this.net.isConnected()) return;

    const pkt: HostStatePacket = {
      t: 'st',
      ph:
        this.phase === GamePhase.GAMEOVER
          ? 'gameover'
          : this.phase === GamePhase.PAUSED
            ? 'paused'
            : 'playing',
      sc: this.score,
      mu: Math.floor(this.multiplier),
      wv: this.wave,
      sv: Number(this.survivalTime.toFixed(1)),
      ab: this.bulletsAbsorbed,
      ed: this.enemiesDefeated,
      bt: Number(this.bossTimer.toFixed(1)),
      sy: Number(this.player.synthesis.toFixed(1)),
      ev: this.player.evolution,
      ov: Number(this.player.overdriveTimer.toFixed(2)),
      bn: this.bannerText,
      bc: this.bannerColor,
      ba: Number(Math.min(1, this.bannerTimer * 1.6).toFixed(2)),
      p1: {
        x: Number(this.player.x.toFixed(2)),
        z: Number(this.player.z.toFixed(2)),
        a: Number(this.player.aimAngle.toFixed(3)),
        f: this.player.form,
        hp: this.player.hp,
        dw: this.player.downed,
        rt: Number(this.player.reviveTimer.toFixed(1)),
        bm: this.player.beamActive,
      },
      p2: {
        hp: this.remotePlayer.hp,
        dw: this.remotePlayer.downed,
        rt: Number(this.remotePlayer.reviveTimer.toFixed(1)),
        fb: this.remotePlayer.fireBoostTimer > 0,
        dc: Number((this.remotePlayer.dashCooldown / 2.1).toFixed(2)),
      },
      en: this.enemies.slice(0, 24).map((e) => ({
        id: e.id,
        k: e.kind,
        x: Number(e.x.toFixed(2)),
        z: Number(e.z.toFixed(2)),
        ry: Number(e.group.rotation.y.toFixed(2)),
        hp: e.hp,
        mhp: e.maxHp,
      })),
      pr: this.projectiles.items
        .filter((p) => p.active)
        .slice(0, 90)
        .map((p) => ({
          x: Number(p.x.toFixed(2)),
          z: Number(p.z.toFixed(2)),
          vx: Number(p.vx.toFixed(1)),
          vz: Number(p.vz.toFixed(1)),
          c: p.colorType,
          p: p.fromPlayer,
          b: p.fromBoss,
          w: p.isShockwave,
          r: Number(p.radius.toFixed(2)),
        })),
      sh: this.shards.slice(0, 20).map((s) => ({
        x: Number(s.x.toFixed(2)),
        z: Number(s.z.toFixed(2)),
        c: (s.mesh.material as THREE.MeshStandardMaterial).color.getHex(),
      })),
      hz: this.hazards.map((h) => ({
        k: h.kind,
        x: Number(h.x.toFixed(2)),
        z: Number(h.z.toFixed(2)),
        pos: Number(h.posCoord.toFixed(2)),
        h: h.horizontal,
        c: h.colorType,
        live: h.isLive,
        tm: Number(h.timer.toFixed(2)),
      })),
      bo:
        this.boss && this.boss.active
          ? {
              x: Number(this.boss.x.toFixed(2)),
              z: Number(this.boss.z.toFixed(2)),
              oh: Math.round(this.boss.outerHp),
              om: this.boss.outerMax,
              mh: Math.round(this.boss.midHp),
              mm: this.boss.midMax,
              ih: Math.round(this.boss.innerHp),
              im: this.boss.innerMax,
              ch: Math.round(this.boss.coreHp),
              cm: this.boss.coreMax,
            }
          : null,
    };

    this.net.send(pkt);
  }

  private handleNetPacket(packet: NetPacket): void {
    if (packet.t === 'in' && this.netRole === NetRole.HOST) {
      this.remotePlayer.targetX = packet.x;
      this.remotePlayer.targetZ = packet.z;
      this.remotePlayer.targetAim = packet.a;
      this.remotePlayer.form = packet.f;
      this.remotePlayer.firing = packet.fi;
      this.remotePlayer.dashing = packet.d;
    } else if (packet.t === 'ev') {
      if (packet.kind === 'restart') {
        if (this.netRole === NetRole.CLIENT) {
          this.startClientGame();
        } else if (this.netRole === NetRole.HOST) {
          this.startGame(true);
        }
      } else if (packet.kind === 'sfx_boom' && packet.x !== undefined && packet.z !== undefined) {
        this.audio.playExplosion(packet.v ?? 0.9);
        this.particles.spawnBurst(packet.x, 0.8, packet.z, packet.c ?? COLORS.CYAN, 14, 10, 0.95);
        this.floorRig.pushRipple(packet.x, packet.z, 0.8, packet.c ?? COLORS.CYAN);
      } else if (packet.kind === 'sfx_evo') {
        this.audio.playEvolution((packet.v ?? 0) > 0.5);
      }
    } else if (packet.t === 'st' && this.netRole === NetRole.CLIENT) {
      this.applyHostSnapshot(packet);
    }
  }

  private applyHostSnapshot(st: HostStatePacket): void {
    this.score = st.sc;
    if (this.score > this.bestScore) this.bestScore = this.score;
    this.multiplier = st.mu;
    this.wave = st.wv;
    this.survivalTime = st.sv;
    this.bulletsAbsorbed = st.ab;
    this.enemiesDefeated = st.ed;
    this.bossTimer = st.bt;
    this.bannerText = st.bn;
    this.bannerColor = st.bc;
    this.bannerTimer = st.ba > 0.05 ? 0.5 : 0;

    if (st.ph === 'gameover' && this.phase !== GamePhase.GAMEOVER) {
      this.phase = GamePhase.GAMEOVER;
      this.audio.setBeamActive(false);
    }

    // Team Synthesis & dual Octagon Overdrive sync
    this.player.applyTeamEvolution(st.sy, st.ev, st.ov);
    this.remotePlayer.evolution = st.ev;

    // P1 remote mirror
    this.remotePlayer.setVisible(true);
    this.remotePlayer.targetX = st.p1.x;
    this.remotePlayer.targetZ = st.p1.z;
    this.remotePlayer.targetAim = st.p1.a;
    this.remotePlayer.form = st.p1.f;
    this.remotePlayer.hp = st.p1.hp;
    this.remotePlayer.downed = st.p1.dw;
    this.remotePlayer.reviveTimer = st.p1.rt;
    this.remotePlayer.beamActive = st.p1.bm;

    // P2 authoritative HP/downed state
    this.player.hp = st.p2.hp;
    this.player.downed = st.p2.dw;
    this.player.reviveTimer = st.p2.rt;
    if (st.p2.fb) this.player.grantFireBoost();

    // Sync Enemies cleanly by ID
    const seenIds = new Set<number>();
    const eScale = this.isMobile ? 1.15 : 1.0;
    for (const sn of st.en) {
      seenIds.add(sn.id);
      let e = this.clientEnemyMap.get(sn.id);
      if (!e) {
        e = new Enemy(sn.k, sn.x, sn.z, 1, this.scene);
        this.clientEnemyMap.set(sn.id, e);
      }
      e.x += (sn.x - e.x) * 0.45;
      e.z += (sn.z - e.z) * 0.45;
      e.hp = sn.hp;
      e.group.position.set(e.x, e.group.position.y, e.z);
      e.group.rotation.y = sn.ry;
      e.group.scale.setScalar(sn.k === EnemyKind.MINI ? 0.72 * eScale : eScale);
    }
    this.clientEnemyMap.forEach((e, id) => {
      if (!seenIds.has(id)) {
        e.dispose(this.scene);
        this.clientEnemyMap.delete(id);
      }
    });

    // Sync Projectiles snapshot
    this.projectiles.clear();
    for (const bp of st.pr) {
      if (bp.w) {
        const sw = this.projectiles.spawnCircleShockwave(bp.x, bp.z, 0, Math.max(2, bp.r));
        if (sw) {
          sw.radius = bp.r;
          sw.mesh.scale.setScalar(bp.r);
        }
      } else if (bp.p) {
        this.projectiles.spawnPlayerShot({
          x: bp.x,
          z: bp.z,
          vx: bp.vx,
          vz: bp.vz,
          colorType: bp.c,
          damage: 0,
          radius: bp.r,
          life: 0.4,
          pierce: false,
          isFlak: bp.c === ShapeType.SQUARE,
        });
      } else {
        this.projectiles.spawnEnemyShot(bp.x, bp.z, bp.vx, bp.vz, bp.c, bp.b, bp.r);
      }
    }

    // Sync Shards
    this.shards.forEach((s) => {
      this.scene.remove(s.mesh);
      s.dispose();
    });
    this.shards = [];
    for (const sh of st.sh) {
      this.spawnShard(sh.x, sh.z, sh.c, 0);
    }

    // Sync Hazards
    this.hazards.forEach((h) => h.dispose());
    this.hazards = [];
    for (const hz of st.hz) {
      const hObj = new Hazard(hz.k, this.scene, {
        colorType: hz.c,
        x: hz.x,
        z: hz.z,
        horizontal: hz.h,
      });
      hObj.syncClientSnapshot(hz.pos, hz.live, hz.tm);
      this.hazards.push(hObj);
    }

    // Sync Boss
    if (st.bo) {
      if (!this.boss) {
        this.boss = new Boss(this.wave, this.scene);
      }
      this.boss.x = st.bo.x;
      this.boss.z = st.bo.z;
      this.boss.outerHp = st.bo.oh;
      this.boss.midHp = st.bo.mh;
      this.boss.innerHp = st.bo.ih;
      this.boss.coreHp = st.bo.ch;
      this.boss.group.position.set(st.bo.x, 1.9, st.bo.z);
    } else if (this.boss) {
      this.boss.dispose();
      this.boss = null;
    }
  }

  private readonly onPlayerEvolve = (evo: EvolutionState): void => {
    this.hitStopTimer = 0.055;
    this.shakeStrength = Math.max(this.shakeStrength, evo === EvolutionState.OCTAGON ? 0.85 : 0.45);
    this.floorRig.pushRipple(
      this.player.x,
      this.player.z,
      evo === EvolutionState.OCTAGON ? 1.8 : 1.2,
      evo === EvolutionState.OCTAGON ? COLORS.GOLD : COLORS.CYAN,
    );
    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'sfx_evo', v: evo === EvolutionState.OCTAGON ? 1 : 0 });
    }
    this.showBanner(
      evo === EvolutionState.OCTAGON
        ? this.netRole !== NetRole.SOLO
          ? 'TEAM OVERDRIVE — DUAL OCTAGON!'
          : 'OCTAGON OVERDRIVE — INVULNERABLE'
        : 'SHAPE UP — PENTAGON EVOLVED',
      evo === EvolutionState.OCTAGON ? '#FFE066' : '#00F0FF',
      2.4,
    );
  };

  private handleBossHitResult(res: { destroyedRing: number | null; defeated: boolean }): void {
    if (!this.boss) return;
    if (res.destroyedRing !== null) {
      this.hitStopTimer = 0.06;
      this.shakeStrength = Math.max(this.shakeStrength, 0.9);
      this.audio.playExplosion(1.65);
      this.particles.spawnBurst(this.boss.x, 1.9, this.boss.z, res.destroyedRing, 32, 16, 1.35);
      this.particles.spawnRing(this.boss.x, 0.5, this.boss.z, res.destroyedRing, 1.2, 10.5, 0.62);
      this.floorRig.pushRipple(this.boss.x, this.boss.z, 1.7, res.destroyedRing);
      this.addScore(1200);
      for (let i = 0; i < 4; i++) {
        this.spawnShard(
          this.boss.x + (Math.random() - 0.5) * 4,
          this.boss.z + (Math.random() - 0.5) * 4,
          res.destroyedRing,
          12,
        );
      }
    }

    if (res.defeated) {
      this.addScore(4500);
      this.showBanner('THE ARCHITECT DEFEATED', '#FFE066', 3.0);
      this.boss.dispose();
      this.boss = null;
      this.bossTimer = 60;
      this.wave++;
    }
  }

  private updateAimRaycast(): void {
    _ndc.set(this.pointerX, this.pointerY);
    _raycaster.setFromCamera(_ndc, this.camera);
    if (_raycaster.ray.intersectPlane(_groundPlane, _intersectPt)) {
      this.aimWorldX = THREE.MathUtils.clamp(_intersectPt.x, -ARENA_HALF_W, ARENA_HALF_W);
      this.aimWorldZ = THREE.MathUtils.clamp(_intersectPt.z, -ARENA_HALF_H, ARENA_HALF_H);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    let dt = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    dt = Math.min(0.05, Math.max(0.001, dt));

    this.elapsedTime += dt;

    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
    }

    if (this.phase === GamePhase.MENU) {
      const swayX = Math.sin(this.elapsedTime * 0.28) * 3.8;
      const swayZ = this.baseCamZ + 1.2 + Math.cos(this.elapsedTime * 0.22) * 1.4;
      this.camera.position.set(swayX, this.baseCamY, swayZ);
      this.camera.lookAt(0, 0, -1);
      this.player.root.position.set(0, 0.8 + Math.sin(this.elapsedTime * 2.5) * 0.14, 2.5);
      this.player.root.rotation.y = this.elapsedTime * 0.65;
      this.player.diegetic.group.position.set(0, 0, 2.5);
      this.player.diegetic.reticle.visible = false;
      this.floorRig.update(this.elapsedTime, COLORS.CYAN);
      this.enemies.forEach((e, i) => {
        e.group.rotation.y = this.elapsedTime * (0.6 + i * 0.2);
        e.group.position.y = 0.85 + Math.sin(this.elapsedTime * 2.2 + i) * 0.18;
      });
      this.particles.update(dt);
    } else if (this.phase === GamePhase.PLAYING) {
      this.player.diegetic.reticle.visible = !this.touchUi;
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= dt;
      } else if (this.netRole === NetRole.CLIENT) {
        this.updateClientGameplay(dt);
      } else {
        this.updateHostOrSoloGameplay(dt);
        if (this.netRole === NetRole.HOST && this.net.isConnected()) {
          this.netSendTimer -= dt;
          if (this.netSendTimer <= 0) {
            this.netSendTimer = 0.042; // ~24 Hz snapshot broadcast
            this.broadcastHostSnapshot();
          }
        }
      }
      this.particles.update(dt);
      this.floorRig.update(this.elapsedTime, this.player.getAccentColor());

      // Camera slight follow + impact shake
      this.shakeStrength = Math.max(0, this.shakeStrength - dt * 2.8);
      const sx = (Math.random() - 0.5) * this.shakeStrength * 1.25;
      const sz = (Math.random() - 0.5) * this.shakeStrength * 1.25;
      const targetCamX = this.isMobile ? 0 : this.player.x * 0.16;
      const targetCamZ = this.baseCamZ + (this.isMobile ? 0 : this.player.z * 0.12);
      const damp = 1 - Math.exp(-7 * dt);
      this.camera.position.x += (targetCamX - this.camera.position.x) * damp;
      this.camera.position.z += (targetCamZ - this.camera.position.z) * damp;
      this.camera.position.y = this.baseCamY;
      this.camera.lookAt((this.isMobile ? 0 : this.player.x * 0.08) + sx, 0, (this.isMobile ? 0 : this.player.z * 0.06) + sz);
      this.camera.position.x += sx * 0.4;
    } else {
      this.particles.update(dt * 0.25);
      this.floorRig.update(this.elapsedTime, this.player.getAccentColor());
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }

    this.audio.updateMusicState(
      Math.floor(this.multiplier),
      this.player.evolution === EvolutionState.OCTAGON,
      dt,
    );

    if (this.vignettePass) {
      this.vignettePass.uniforms.uAberration.value = 0.001 + this.shakeStrength * 0.009;
    }

    if (this.isSoftwareGl || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    this.hudEmitTimer -= dt;
    if (this.hudEmitTimer <= 0) {
      this.hudEmitTimer = 0.05;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private emitHud(): void {
    const state: HudState = createInitialHudState();
    state.phase = this.phase;
    state.hp = this.player.hp;
    state.maxHp = this.player.maxHp;
    state.form = this.player.form;
    state.evolution = this.player.evolution;
    state.synthesis = this.player.synthesis;
    state.overdriveTimer = this.player.overdriveTimer;
    state.overdriveMax = this.player.overdriveMax;
    state.dashCooldownRatio = this.player.dashCooldown / this.player.dashCooldownMax;
    state.score = this.score;
    state.bestScore = this.bestScore;
    state.multiplier = Math.floor(this.multiplier);
    state.comboProgress = Math.max(0, Math.min(1, this.comboTimer / 4.2));
    state.wave = this.wave;
    state.survivalTime = this.survivalTime;
    state.bulletsAbsorbed = this.bulletsAbsorbed;
    state.enemiesDefeated = this.enemiesDefeated;
    state.highestShapeRank = this.player.highestShapeRank;
    state.highestShapeLabel = this.player.highestShapeLabel;
    state.autoFire = this.autoFire;
    state.muted = this.audio.isMuted();
    state.volume = this.audio.getVolume();
    state.fireBoostActive = this.player.fireBoostTimer > 0;
    state.bannerText = this.bannerText;
    state.bannerColor = this.bannerColor;
    state.bannerAlpha = Math.min(1, this.bannerTimer * 1.6);
    state.bossTimer = Math.max(0, this.bossTimer);
    state.glError = this.glError;
    state.isMobile = this.isMobile;
    state.touchUi = this.touchUi;
    state.netRole = this.netRole;
    state.netStatus = this.netStatus;
    state.roomCode = this.roomCode;
    state.peerConnected = this.net.isConnected();
    state.netError = this.netError;
    state.toastText = this.toastText;
    state.toastAlpha = Math.min(1, this.toastTimer * 1.4);
    state.localDowned = this.player.downed;
    state.localReviveTimer = this.player.reviveTimer;
    state.remoteDowned = this.remotePlayer.downed;
    state.remoteReviveTimer = this.remotePlayer.reviveTimer;
    state.remoteHp = this.remotePlayer.hp;
    state.remoteMaxHp = this.remotePlayer.maxHp;
    state.remoteForm = this.remotePlayer.form;

    if (this.boss && this.boss.active) {
      state.boss = {
        active: true,
        name: 'THE ARCHITECT',
        outerHp: this.boss.outerHp,
        outerMax: this.boss.outerMax,
        midHp: this.boss.midHp,
        midMax: this.boss.midMax,
        innerHp: this.boss.innerHp,
        innerMax: this.boss.innerMax,
        coreHp: this.boss.coreHp,
        coreMax: this.boss.coreMax,
      };
    }

    this.onHudUpdate(state);
  }

  private readonly onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.updateCameraFraming(w, h);
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) this.bloomPass.resolution.set(w, h);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // Allow normal typing in Room Code input box on Menu
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      return;
    }

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (e.code === 'KeyM') {
      this.toggleMute();
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (this.phase === GamePhase.PLAYING || this.phase === GamePhase.PAUSED) {
        this.togglePause();
      }
      return;
    }
    if (e.code === 'KeyF') {
      this.toggleAutoFire();
      return;
    }

    if (this.phase !== GamePhase.PLAYING) {
      if (e.code === 'Enter' || e.code === 'Space') {
        this.startGame();
      }
      return;
    }

    this.audio.init();
    if (e.code === 'Digit1') this.player.setForm(ShapeType.TRIANGLE, this.particles, this.audio);
    else if (e.code === 'Digit2') this.player.setForm(ShapeType.SQUARE, this.particles, this.audio);
    else if (e.code === 'Digit3') this.player.setForm(ShapeType.CIRCLE, this.particles, this.audio);
    else if (e.code === 'KeyQ') this.player.cycleForm(-1, this.particles, this.audio);
    else if (e.code === 'KeyE') this.player.cycleForm(1, this.particles, this.audio);
    else if (e.code === 'Space') {
      this.triggerDash();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerY = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    // Multi-touch relative finger-drag movement (finger never hides the ship!)
    if (e.pointerId === this.dragPointerId && this.phase === GamePhase.PLAYING) {
      const dxPx = e.clientX - this.lastDragX;
      const dyPx = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      const worldPerPx = (this.isMobile ? 48 : 42) / Math.max(300, Math.min(rect.width, rect.height));
      this.touchMoveAccumX += dxPx * worldPerPx * 1.15;
      this.touchMoveAccumZ += dyPx * worldPerPx * 1.15;
    }
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.audio.init();
    if (e.pointerType === 'touch' || (this.touchUi && e.button === 0)) {
      if (this.dragPointerId === null) {
        this.dragPointerId = e.pointerId;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.touchActive = true;
      }
      return;
    }
    if (e.button === 2) {
      if (this.phase === GamePhase.PLAYING) {
        this.player.cycleForm(1, this.particles, this.audio);
      }
      return;
    }
    if (e.button === 0) {
      this.mouseDown = true;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.dragPointerId) {
      this.dragPointerId = null;
      this.touchActive = false;
    }
    if (e.button === 0) this.mouseDown = false;
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.glError = 'WebGL context lost. Waiting for graphics driver recovery...';
    this.emitHud();
  };

  private readonly onContextRestored = (): void => {
    this.glError = null;
    this.emitHud();
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.addEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.net.disconnect(false);
    this.clearEntities();
    this.player.dispose();
    this.remotePlayer.dispose();
    this.projectiles.dispose();
    this.particles.dispose();
    this.sharedShardGeo.dispose();
    this.floorRig.material.dispose();
    this.floorRig.borderMat.dispose();
    this.textures.dispose();
    this.envTexture.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
