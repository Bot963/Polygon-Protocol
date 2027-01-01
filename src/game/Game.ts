import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

import {
  BossKind,
  COLORS,
  COLOR_HEX,
  EnemyKind,
  EvolutionState,
  GameMode,
  GamePhase,
  HazardKind,
  HudState,
  NetRole,
  NetStatus,
  ShapeType,
  UPGRADE_CATALOG,
  UPGRADE_MAP,
  UpgradeDef,
  UpgradeId,
} from './types';
import { AudioEngine } from './AudioEngine';
import { ArenaFloorRig, createArenaFloor, disposeSharedGeometryAssets, setGeometryContext } from './geometry';
import { DebrisGravityWell, ParticleSystem } from './ParticleSystem';
import { ProceduralTexturePack, createCyberEnvironmentMap, createProceduralTextures } from './textures';
import { ChromaticVignetteShader } from './shaders';
import { Boss, Enemy, EnemyPool, Hazard, HazardPool, ProjectilePool, ShardPool, setEntityTextures } from './entities';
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
const _nearestTarget = { tx: 0, tz: 0 };
const _beamSource0 = { x: 0, z: 0, angle: 0 };
const _beamSource1 = { x: 0, z: 0, angle: 0 };
const _moveVec = { mx: 0, mz: 0 };
const _projVec = new THREE.Vector3();
const _debrisWells: DebrisGravityWell[] = [];
const WAVE_DURATION = 22.0;
const PVP_RESPAWN_DELAY = 2.5;
const PVP_SPAWN_INVULN = 1.4;
const PVP_SPAWN_OFFSET = 18;

// Zero-allocation swept segment-to-circle distance squared (prevents fast bolts tunneling at 30 FPS)
function distToSegmentSq(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  px: number,
  pz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + t * abx;
  const cz = az + t * abz;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

interface FloatingPopup {
  active: boolean;
  wx: number;
  wy: number;
  wz: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

interface LingeringRing {
  active: boolean;
  x: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
  tickTimer: number;
  damage: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

const _emptyBossHud = {
  active: false,
  kind: BossKind.RING_DREADNOUGHT,
  name: 'THE RING DREADNOUGHT',
  outerHp: 0,
  outerMax: 1,
  midHp: 0,
  midMax: 1,
  innerHp: 0,
  innerMax: 1,
  coreHp: 0,
  coreMax: 1,
  modulesHp: [] as number[],
  modulesMax: 1,
};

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
  private readonly shardPool: ShardPool;
  private readonly enemyPool: EnemyPool;
  private readonly hazardPool: HazardPool;
  private readonly boss: Boss;
  private readonly net: NetworkManager;

  // Strict 3-PointLight budget: Player (1) + Boss/Overdrive (1) + Shared Impact Flash (1)
  private readonly bossOverdriveLight: THREE.PointLight;
  private readonly impactFlashLight: THREE.PointLight;
  private impactFlashIntensity = 0;

  private enemies: Enemy[] = [];
  private clientEnemyMap = new Map<number, Enemy>();
  private hazards: Hazard[] = [];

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
  private autoAim = true;

  // Color-Charge Streak & Overcharge Capacitor
  private colorStreak = 0;
  private colorStreakTimer = 0;
  private capacitorCharge = 0;

  // Telegraphed Elite / Boss Spawn Queue
  private pendingEliteTimer = 0;
  private pendingBossTimer = 0;
  private starBurnCooldown = 0;
  private bigStarCooldown = 0;

  // Near-Miss Graze System
  private grazeCount = 0;
  private grazeCombo = 0;
  private grazeComboTimer = 0;

  // Between-Wave Roguelike Upgrades & Slow-Mo Time Scale
  private timeScale = 1.0;
  private upgradeOpen = false;
  private upgradeChoices: UpgradeDef[] = [];
  private localUpgradePicked = false;
  private remoteUpgradePicked = false;
  private pendingAdvanceWave = false;

  // Floating Combat Popups (Zero-GC 2D Canvas Overlay)
  private readonly popupCanvas: HTMLCanvasElement;
  private readonly popupCtx: CanvasRenderingContext2D | null;
  private readonly popups: FloatingPopup[] = [];
  private popupWidth = 1;
  private popupHeight = 1;

  // Pooled Lingering Nova Rings & Supernova Shockwave Sphere
  private readonly lingeringRings: LingeringRing[] = [];
  private readonly ringGeoShared: THREE.RingGeometry;
  private readonly supernovaSphere: THREE.Mesh;
  private readonly supernovaMat: THREE.MeshBasicMaterial;
  private supernovaTimer = 0;
  private supernovaDuration = 0.65;
  private supernovaMaxRadius = 15;

  // Mobile & camera state
  private isMobile = false;
  private touchUi = false;
  private baseCamY = 33.8;
  private baseCamZ = 11.2;
  private camFollowX = 0;
  private camFollowZ = 0;
  private dashZoom = 0;

  // Networking state
  private netRole: NetRole = NetRole.SOLO;
  private netStatus: NetStatus = 'idle';
  private roomCode = '';
  private netError: string | null = null;
  private netSendTimer = 0;
  private lastSentInputSig = '';
  private toastText = '';
  private toastTimer = 0;

  // Game Mode & Online PVP Deathmatch state
  private mode: GameMode = GameMode.CAMPAIGN;
  private pvpInLobby = false;
  private pvpDurationSec: 60 | 120 = 60;
  private pvpTimeLeft = 60;
  private pvpP1Kills = 0;
  private pvpP2Kills = 0;
  private pvpWinner: 'p1' | 'p2' | 'draw' | null = null;
  private pvpMatchComplete = false;
  private pvpRemoteBurnCooldown = 0;

  // Juice
  private elapsedTime = 0;
  private hitStopTimer = 0;
  private shakeStrength = 0;
  private shakeDecayRate = 2.8;
  private shakeDirX = 0;
  private shakeDirZ = 0;
  private bannerText = '';
  private bannerColor = '#00F0FF';
  private bannerTimer = 0;
  private hudEmitTimer = 0;
  private lastHudSig = '';
  private isTabHidden = false;
  private disposed = false;
  private glError: string | null = null;

  // Input (desktop + multi-touch D-Pad / Aim Joystick / open-arena raycast)
  private readonly keys = new Set<string>();
  private mouseDown = false;
  private pointerX = 0;
  private pointerY = 0;
  private aimWorldX = 0;
  private aimWorldZ = -2;

  private dragPointerId: number | null = null;
  private directTouchActive = false;
  private touchActive = false;
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private virtualAimActive = false;
  private virtualAimX = 0;
  private virtualAimZ = -1;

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
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.computeIsMobileView() ? 0.85 : 1.0;
    const maxDpr = this.isMobile ? 1.2 : 1.5;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = false;
    this.renderer.setClearColor(COLORS.BG, 1);

    container.appendChild(this.renderer.domElement);

    // Lightweight transparent 2D Canvas overlay for zero-GC Floating Combat Popups
    this.popupCanvas = document.createElement('canvas');
    this.popupCanvas.className = 'pointer-events-none fixed inset-0 z-[15]';
    this.popupCanvas.style.width = '100%';
    this.popupCanvas.style.height = '100%';
    this.popupCtx = this.popupCanvas.getContext('2d');
    this.popupWidth = width;
    this.popupHeight = height;
    const pDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.popupCanvas.width = Math.max(1, Math.floor(width * pDpr));
    this.popupCanvas.height = Math.max(1, Math.floor(height * pDpr));
    if (this.popupCtx) this.popupCtx.setTransform(pDpr, 0, 0, pDpr, 0, 0);
    container.appendChild(this.popupCanvas);

    for (let i = 0; i < 32; i++) {
      this.popups.push({
        active: false,
        wx: 0,
        wy: 1.4,
        wz: 0,
        text: '',
        color: '#FFFFFF',
        life: 0,
        maxLife: 0.8,
        scale: 1,
      });
    }

    // Deep outer-space void backdrop (#030308) with ultra-subtle distance fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(COLORS.BG);
    this.scene.fog = new THREE.FogExp2(COLORS.BG, 0.0042);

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

    // Crisp three-point space lighting rig so every hull pops razor-sharp against #030308
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.55);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.25);
    keyLight.position.set(14, 32, 18);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x60d5ff, 1.45);
    rimLight.position.set(-18, 14, -20);
    this.scene.add(rimLight);

    // Post-Processing Half-Res Bloom + Impact Chromatic Aberration & Vignette (GPU only)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(width * 0.5)), Math.max(1, Math.floor(height * 0.5))),
        0.50,
        0.34,
        0.78,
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

    this.shardPool = new ShardPool(80, this.isMobile ? 0.45 : 0.38);
    this.scene.add(this.shardPool.group);
    this.audio = new AudioEngine();
    this.player = new Player(this.scene);
    this.player.visualScale = this.isMobile ? 1.15 : 1.0;
    this.player.onDashEmp = (dx, dz, stacks) => this.handleDashEmp(dx, dz, stacks);
    this.player.onShockwave = (sx, sz, maxR, stacks) => this.spawnLingeringRing(sx, sz, maxR * 0.72, stacks);

    this.remotePlayer = new RemotePlayer(this.scene, 'P2');
    this.remotePlayer.visualScale = this.isMobile ? 1.15 : 1.0;

    // Pre-allocated zero-churn pools for enemies, hazards, and Boss
    setEntityTextures(this.textures);
    this.enemyPool = new EnemyPool(this.scene);
    this.hazardPool = new HazardPool(this.scene);
    this.applyDisplayQuality();
    this.boss = new Boss(this.scene);
    this.boss.onSpawnRaider = (rx, rz) => {
      if (this.enemies.length >= 20) return;
      const e = this.enemyPool.acquire(EnemyKind.DART, rx, rz, 1 + (this.wave - 1) * 0.14);
      if (e) {
        this.enemies.push(e);
        this.particles.spawnRing(rx, 0.5, rz, COLORS.CYAN, 0.4, 3.0, 0.35);
      }
    };

    // Pre-allocated Lingering Resonance Nova Rings (4 reusable additive floor rings)
    this.ringGeoShared = new THREE.RingGeometry(0.76, 1.0, 36);
    this.ringGeoShared.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: COLORS.MAGENTA,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeoShared, mat);
      mesh.position.y = 0.22;
      mesh.visible = false;
      this.scene.add(mesh);
      this.lingeringRings.push({
        active: false,
        x: 0,
        z: 0,
        radius: 3,
        life: 0,
        maxLife: 2.4,
        tickTimer: 0,
        damage: 14,
        mesh,
        mat,
      });
    }

    // Pooled blinding white-gold expanding 3D Supernova shockwave sphere (zero GC)
    const snGeo = new THREE.SphereGeometry(1, 24, 18);
    this.supernovaMat = new THREE.MeshBasicMaterial({
      color: 0xfff3cc,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.supernovaSphere = new THREE.Mesh(snGeo, this.supernovaMat);
    this.supernovaSphere.visible = false;
    this.supernovaSphere.renderOrder = 8;
    this.scene.add(this.supernovaSphere);

    // Light #2 (Boss/Overdrive) & Light #3 (Shared Impact Flash) — total 3 PointLights in scene!
    this.bossOverdriveLight = new THREE.PointLight(COLORS.GOLD, 0, 26, 1.3);
    this.bossOverdriveLight.position.set(0, 3.2, -4);
    this.scene.add(this.bossOverdriveLight);

    this.impactFlashLight = new THREE.PointLight(COLORS.CYAN, 0, 18, 1.6);
    this.impactFlashLight.position.set(0, 1.8, 0);
    this.scene.add(this.impactFlashLight);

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
          this.remotePlayer.setLabel(this.mode === GameMode.PVP ? 'RIVAL' : 'P2');
          this.remotePlayer.setVisible(true);
          this.remotePlayer.hp = this.remotePlayer.maxHp;
          this.remotePlayer.downed = false;
          this.remotePlayer.shootCooldown = 0;
          this.remotePlayer.fireBoostTimer = 0;
          this.remotePlayer.dashCooldown = 0;
          this.remotePlayer.beamActive = false;
          this.remotePlayer.synthesis = 0;
          this.remotePlayer.x = this.mode === GameMode.PVP ? PVP_SPAWN_OFFSET : 3.5;
          this.remotePlayer.z = this.mode === GameMode.PVP ? 0 : 6;
          this.remotePlayer.targetX = this.remotePlayer.x;
          this.remotePlayer.targetZ = this.remotePlayer.z;
          // Inform client of room mode & match duration
          this.net.send({
            t: 'ev',
            kind: 'pvp_config',
            mode: this.mode,
            dur: this.pvpDurationSec,
          });
          if (this.mode === GameMode.PVP) {
            this.pvpInLobby = true;
            this.showToast('CHALLENGER CONNECTED — READY TO START', 3.2);
          } else {
            this.showToast('P2 CONNECTED — CO-OP ACTIVE', 3.0);
            if (this.phase === GamePhase.MENU) {
              this.startGame(true);
            } else {
              this.showBanner('CO-OP LINKED · P2 JOINED', '#00F0FF', 2.4);
            }
          }
          // Push authoritative lobby/match snapshot immediately so client syncs mode right away
          this.broadcastHostSnapshot();
        } else if (role === NetRole.CLIENT) {
          this.remotePlayer.setLabel('P1');
          this.remotePlayer.setVisible(true);
          this.player.setLabel('P2', '#E6FFFF');
          this.showToast('CONNECTED TO HOST — SYNCING ROOM', 2.5);
          // Do NOT blindly start Co-Op; wait for Host's immediate pvp_config / snapshot
        }
        this.emitHud(true);
      },
      onPeerDisconnected: () => {
        const wasMulti = this.netRole !== NetRole.SOLO;
        const wasPvp = this.mode === GameMode.PVP;
        const msg = wasPvp
          ? 'RIVAL DISCONNECTED — MATCH ENDED'
          : this.netRole === NetRole.CLIENT
            ? 'HOST DISCONNECTED — CONTINUING SOLO'
            : 'P2 DISCONNECTED — CONTINUING SOLO';
        this.netRole = NetRole.SOLO;
        this.netStatus = 'idle';
        this.roomCode = '';
        this.pvpInLobby = false;
        this.pvpMatchComplete = false;
        this.pvpWinner = null;
        this.remotePlayer.setVisible(false);
        this.player.setLabel(null);
        if (wasPvp) {
          this.mode = GameMode.CAMPAIGN;
          this.phase = GamePhase.MENU;
          this.audio.setBeamActive(false);
          this.seedAttractPreview();
          this.showToast(msg, 4.0);
        } else if (wasMulti && this.phase === GamePhase.PLAYING) {
          this.showToast(msg, 4.2);
          if (this.upgradeOpen && this.localUpgradePicked) {
            this.finishUpgradePhase();
          }
          this.waveTimer = 0;
          this.spawnTimer = 1.2;
        }
        this.emitHud(true);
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

    // Crisp tactical viewport window panning freely through endless deep space
    const desiredHalfW = mobilePortrait ? 19.5 : 24.5;
    const distForWidth = desiredHalfW / Math.max(0.25, Math.tan(hFovRad / 2));
    const desiredHalfH = mobilePortrait ? 20.5 : 17.5;
    const distForHeight = desiredHalfH / Math.max(0.25, Math.tan(vFovRad / 2));

    const targetDist = Math.max(34, distForWidth * 0.92, distForHeight * 0.88);
    // Keep crisp ~72-degree tilt so 3D depth shines while hitboxes remain clear
    this.baseCamY = targetDist * Math.sin(THREE.MathUtils.degToRad(mobilePortrait ? 75 : 71));
    this.baseCamZ = targetDist * Math.cos(THREE.MathUtils.degToRad(mobilePortrait ? 75 : 71));

    if (this.player) this.player.visualScale = this.isMobile ? 1.15 : 1.0;
    if (this.remotePlayer) this.remotePlayer.visualScale = this.isMobile ? 1.15 : 1.0;
  }

  private seedAttractPreview(): void {
    this.clearEntities();
    const scale = this.isMobile ? 1.15 : 1.0;
    const e1 = this.enemyPool.acquire(EnemyKind.DART, -11, -6, 1);
    const e2 = this.enemyPool.acquire(EnemyKind.BULWARK, 11, -7, 1);
    const e3 = this.enemyPool.acquire(EnemyKind.PULSE, 0, -9, 1);
    for (const e of [e1, e2, e3]) {
      if (e) {
        e.group.scale.multiplyScalar(scale);
        this.enemies.push(e);
      }
    }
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
    this.pendingEliteTimer = 0;
    this.pendingBossTimer = 0;
    this.starBurnCooldown = 0;
    this.bigStarCooldown = 0;
    this.grazeCount = 0;
    this.grazeCombo = 0;
    this.grazeComboTimer = 0;
    this.colorStreak = 0;
    this.colorStreakTimer = 0;
    this.capacitorCharge = 0;
    this.camFollowX = this.player.x;
    this.camFollowZ = this.player.z;
    this.dashZoom = 0;
    this.timeScale = 1.0;
    this.upgradeOpen = false;
    this.upgradeChoices = [];
    this.localUpgradePicked = false;
    this.remoteUpgradePicked = false;
    this.pendingAdvanceWave = false;
    this.hitStopTimer = 0;
    this.shakeStrength = 0;
    this.shakeDecayRate = 2.8;
    this.shakeDirX = 0;
    this.shakeDirZ = 0;
    this.supernovaTimer = 0;
    this.supernovaSphere.visible = false;
    this.phase = GamePhase.PLAYING;
    this.showBanner(
      this.netRole === NetRole.HOST ? 'CO-OP ARENA — WAITING FOR P2' : 'WAVE 1 — PROTOCOL ACTIVE',
      '#00F0FF',
      2.2,
    );
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.0, COLORS.CYAN);
    this.spawnWavePack();
    this.emitHud(true);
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
    this.grazeCount = 0;
    this.grazeCombo = 0;
    this.grazeComboTimer = 0;
    this.timeScale = 1.0;
    this.upgradeOpen = false;
    this.upgradeChoices = [];
    this.localUpgradePicked = false;
    this.remoteUpgradePicked = false;
    this.phase = GamePhase.PLAYING;
    this.showBanner('CO-OP CONNECTED — YOU ARE P2', '#E6FFFF', 2.4);
    this.emitHud(true);
  }

  public hostCoopRoom(): void {
    this.audio.init();
    this.mode = GameMode.CAMPAIGN;
    this.pvpInLobby = false;
    this.pvpMatchComplete = false;
    this.pvpWinner = null;
    this.netRole = NetRole.HOST;
    this.net.hostRoom();
    this.startGame(true);
    this.showToast('HOSTING — SHARE ROOM ID WITH P2', 3.5);
  }

  public hostPvpRoom(): void {
    this.audio.init();
    this.mode = GameMode.PVP;
    this.pvpInLobby = true;
    this.pvpMatchComplete = false;
    this.pvpWinner = null;
    this.pvpP1Kills = 0;
    this.pvpP2Kills = 0;
    this.pvpTimeLeft = this.pvpDurationSec;
    this.netRole = NetRole.HOST;
    this.phase = GamePhase.MENU;
    this.net.hostRoom();
    this.showToast('PVP LOBBY READY — SHARE ROOM ID', 3.2);
    this.emitHud(true);
  }

  public setPvpDuration(sec: 60 | 120): void {
    this.pvpDurationSec = sec;
    this.pvpTimeLeft = sec;
    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({
        t: 'ev',
        kind: 'pvp_config',
        mode: this.mode,
        dur: sec,
      });
      this.broadcastHostSnapshot();
    }
    this.emitHud(true);
  }

  public startPvpMatch(): void {
    if (this.netRole !== NetRole.HOST || !this.net.isConnected()) return;
    this.audio.init();
    this.audio.startMusic();
    this.audio.setPaused(false);
    this.mode = GameMode.PVP;
    this.pvpInLobby = false;
    this.pvpMatchComplete = false;
    this.pvpWinner = null;
    this.pvpP1Kills = 0;
    this.pvpP2Kills = 0;
    this.pvpTimeLeft = this.pvpDurationSec;
    this.pvpRemoteBurnCooldown = 0;

    this.clearEntities();
    this.player.reset();
    this.player.setForm(ShapeType.TRIANGLE, this.particles, this.audio, true);
    this.player.x = -PVP_SPAWN_OFFSET;
    this.player.z = 0;
    this.player.aimAngle = -Math.PI / 2;
    this.player.invulnTimer = PVP_SPAWN_INVULN;
    this.player.setLabel('YOU', '#00F0FF');

    // Start P2 in a distinct form (Amber Square) so frame-1 shots deal real damage instead of mutual absorb!
    this.remotePlayer.hp = this.remotePlayer.maxHp;
    this.remotePlayer.downed = false;
    this.remotePlayer.reviveTimer = 0;
    this.remotePlayer.invulnTimer = PVP_SPAWN_INVULN;
    this.remotePlayer.shootCooldown = 0;
    this.remotePlayer.fireBoostTimer = 0;
    this.remotePlayer.dashCooldown = 0;
    this.remotePlayer.beamActive = false;
    this.remotePlayer.synthesis = 0;
    this.remotePlayer.form = ShapeType.SQUARE;
    this.remotePlayer.x = PVP_SPAWN_OFFSET;
    this.remotePlayer.z = 0;
    this.remotePlayer.targetX = PVP_SPAWN_OFFSET;
    this.remotePlayer.targetZ = 0;
    this.remotePlayer.evolution = EvolutionState.BASE;
    this.remotePlayer.setLabel('RIVAL');
    this.remotePlayer.setVisible(true);

    this.score = 0;
    this.multiplier = 1;
    this.comboTimer = 0;
    this.wave = 1;
    this.waveTimer = 0;
    this.hazardTimer = 2.0;
    this.survivalTime = 0;
    this.bulletsAbsorbed = 0;
    this.enemiesDefeated = 0;
    this.grazeCount = 0;
    this.grazeCombo = 0;
    this.grazeComboTimer = 0;
    this.colorStreak = 0;
    this.capacitorCharge = 0;
    this.upgradeOpen = false;
    this.upgradeChoices = [];
    this.localUpgradePicked = false;
    this.remoteUpgradePicked = false;
    this.timeScale = 1.0;
    this.camFollowX = this.player.x;
    this.camFollowZ = this.player.z;
    this.phase = GamePhase.PLAYING;

    // Seed initial dynamic cosmic hazards across the PVP sector
    this.spawnPvpHazard(true);
    this.spawnPvpHazard(true);
    this.spawnPvpHazard(true);

    this.net.send({
      t: 'ev',
      kind: 'pvp_start',
      mode: 'pvp',
      dur: this.pvpDurationSec,
    });
    this.showBanner('PVP DEATHMATCH — FIGHT!', '#FF4DA6', 2.2);
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.4, COLORS.CYAN);
    this.broadcastHostSnapshot();
    this.emitHud(true);
  }

  private startClientPvpMatch(): void {
    this.audio.init();
    this.audio.startMusic();
    this.audio.setPaused(false);
    this.mode = GameMode.PVP;
    this.pvpInLobby = false;
    this.pvpMatchComplete = false;
    this.pvpWinner = null;
    this.pvpP1Kills = 0;
    this.pvpP2Kills = 0;
    this.pvpTimeLeft = this.pvpDurationSec;

    this.clearEntities();
    this.player.reset();
    this.player.setForm(ShapeType.SQUARE, this.particles, this.audio, true);
    this.player.x = PVP_SPAWN_OFFSET;
    this.player.z = 0;
    this.player.aimAngle = Math.PI / 2;
    this.player.invulnTimer = PVP_SPAWN_INVULN;
    this.player.setLabel('YOU', '#FFB800');
    this.lastSentInputSig = '';

    this.remotePlayer.setLabel('RIVAL');
    this.remotePlayer.setVisible(true);
    this.remotePlayer.form = ShapeType.TRIANGLE;
    this.remotePlayer.shootCooldown = 0;
    this.remotePlayer.beamActive = false;
    this.remotePlayer.x = -PVP_SPAWN_OFFSET;
    this.remotePlayer.z = 0;
    this.remotePlayer.targetX = -PVP_SPAWN_OFFSET;
    this.remotePlayer.targetZ = 0;
    this.remotePlayer.downed = false;
    this.remotePlayer.invulnTimer = PVP_SPAWN_INVULN;

    this.upgradeOpen = false;
    this.upgradeChoices = [];
    this.timeScale = 1.0;
    this.camFollowX = this.player.x;
    this.camFollowZ = this.player.z;
    this.phase = GamePhase.PLAYING;
    this.showBanner('PVP DEATHMATCH — FIGHT!', '#FF4DA6', 2.2);
    this.emitHud(true);
  }

  public rematchPvp(): void {
    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.startPvpMatch();
    } else if (this.netRole === NetRole.CLIENT && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'pvp_rematch' });
      this.showToast('REMATCH REQUESTED...', 2.0);
    }
  }

  public joinCoopRoom(code: string): void {
    this.audio.init();
    this.pvpInLobby = false;
    this.pvpMatchComplete = false;
    this.net.joinRoom(code);
  }

  public leaveCoopRoom(): void {
    this.net.disconnect(true);
    this.netRole = NetRole.SOLO;
    this.mode = GameMode.CAMPAIGN;
    this.pvpInLobby = false;
    this.pvpMatchComplete = false;
    this.pvpWinner = null;
    this.remotePlayer.setVisible(false);
    this.player.setLabel(null);
    this.phase = GamePhase.MENU;
    this.seedAttractPreview();
    this.emitHud(true);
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
    this.emitHud(true);
  }

  public setVolume(vol: number): void {
    this.audio.init();
    this.audio.setVolume(vol);
    this.emitHud(true);
  }

  public toggleAutoFire(): void {
    this.autoFire = !this.autoFire;
    this.emitHud(true);
  }

  public toggleAutoAim(): void {
    this.autoAim = !this.autoAim;
    if (this.autoAim) {
      this.virtualAimActive = false;
    }
    this.emitHud(true);
  }

  public setVirtualMove(dx: number, dz: number): void {
    this.virtualMoveX = THREE.MathUtils.clamp(dx, -1, 1);
    this.virtualMoveZ = THREE.MathUtils.clamp(dz, -1, 1);
  }

  public setVirtualAim(active: boolean, dx: number, dz: number): void {
    this.virtualAimActive = active;
    if (active) {
      const len = Math.hypot(dx, dz);
      if (len > 0.05) {
        this.virtualAimX = dx / len;
        this.virtualAimZ = dz / len;
      }
    }
  }

  public toggleTouchUi(): void {
    this.touchUi = !this.touchUi;
    if (!this.touchUi) {
      this.virtualMoveX = 0;
      this.virtualMoveZ = 0;
      this.virtualAimActive = false;
      this.directTouchActive = false;
      this.touchActive = false;
      this.dragPointerId = null;
    }
    this.emitHud(true);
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
    if (this.phase !== GamePhase.PLAYING || this.upgradeOpen || this.player.downed) return;
    this.audio.init();
    const { mx, mz } = this.getMoveVector();
    this.player.triggerDash(mx, mz, this.particles, this.audio);
    this.emitHud();
  }

  public selectUpgrade(index: number): void {
    if (!this.upgradeOpen || this.localUpgradePicked) return;
    const def = this.upgradeChoices[index];
    if (!def) return;

    this.audio.init();
    this.audio.playUpgradePick();
    this.player.applyUpgrade(def.id);
    this.localUpgradePicked = true;
    this.spawnPopup(this.player.x, 1.8, this.player.z, `SHAPE UP: ${def.shortTag}!`, def.accentCss, 1.28, 1.15);
    this.particles.spawnRing(this.player.x, 0.55, this.player.z, def.accentHex, 0.5, 4.8, 0.42);
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.0, def.accentHex);

    if (this.netRole === NetRole.CLIENT && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'upgrade_pick', upgradeId: def.id });
      this.emitHud(true);
      return;
    }

    if (this.netRole === NetRole.HOST && this.net.isConnected() && !this.remoteUpgradePicked) {
      this.emitHud(true);
      return;
    }

    this.finishUpgradePhase();
  }

  private rollThreeUpgrades(): UpgradeDef[] {
    const indices = UPGRADE_CATALOG.map((_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = indices[i];
      indices[i] = indices[j];
      indices[j] = tmp;
    }
    return [UPGRADE_CATALOG[indices[0]], UPGRADE_CATALOG[indices[1]], UPGRADE_CATALOG[indices[2]]];
  }

  private openUpgradeSelection(advanceWaveAfter: boolean): void {
    this.upgradeOpen = true;
    this.localUpgradePicked = false;
    this.pendingAdvanceWave = advanceWaveAfter;
    this.upgradeChoices = this.rollThreeUpgrades();
    this.audio.playUpgradeOpen();
    this.audio.setBeamActive(false);

    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.remoteUpgradePicked = false;
      const p2Cards = this.rollThreeUpgrades().map((c) => c.id);
      this.net.send({ t: 'ev', kind: 'upgrade_offer', cards: p2Cards });
    } else {
      this.remoteUpgradePicked = true;
    }
    this.emitHud(true);
  }

  private finishUpgradePhase(): void {
    this.upgradeOpen = false;
    this.localUpgradePicked = false;
    this.remoteUpgradePicked = false;
    this.upgradeChoices = [];
    this.audio.setPaused(false);
    this.lastFrameTime = performance.now();

    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'upgrade_resume' });
    }

    if (this.pendingAdvanceWave) {
      this.pendingAdvanceWave = false;
      this.wave++;
      this.waveTimer = 0;
      this.showBanner(`WAVE ${this.wave} — ENGAGED`, '#00F0FF', 1.2);
      if (this.wave % 5 === 0 && !this.boss.active && this.pendingBossTimer <= 0) {
        this.telegraphBoss();
      }
    }
    this.emitHud(true);
  }

  private spawnPopup(
    wx: number,
    wy: number,
    wz: number,
    text: string,
    color: string,
    scale = 1.0,
    maxLife = 0.85,
  ): void {
    let slot: FloatingPopup | null = null;
    for (let i = 0; i < this.popups.length; i++) {
      if (!this.popups[i].active) {
        slot = this.popups[i];
        break;
      }
    }
    if (!slot) slot = this.popups[0];
    slot.active = true;
    slot.wx = wx + (Math.random() - 0.5) * 0.45;
    slot.wy = wy;
    slot.wz = wz + (Math.random() - 0.5) * 0.45;
    slot.text = text;
    slot.color = color;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.scale = scale;
  }

  private triggerDirectionalShake(fromX: number, fromZ: number, strength: number): void {
    if (strength > this.shakeStrength) {
      this.shakeStrength = strength;
    }
    const dx = this.player.x - fromX;
    const dz = this.player.z - fromZ;
    const len = Math.hypot(dx, dz) || 1;
    this.shakeDirX += (dx / len) * strength * 1.15;
    this.shakeDirZ += (dz / len) * strength * 1.15;
  }

  private spawnLingeringRing(x: number, z: number, radius: number, stacks: number): void {
    let ring: LingeringRing | null = null;
    for (let i = 0; i < this.lingeringRings.length; i++) {
      if (!this.lingeringRings[i].active) {
        ring = this.lingeringRings[i];
        break;
      }
    }
    if (!ring) ring = this.lingeringRings[0];
    ring.active = true;
    ring.x = x;
    ring.z = z;
    ring.radius = radius;
    ring.life = 0;
    ring.maxLife = 2.0 + stacks * 0.45;
    ring.tickTimer = 0;
    ring.damage = 12 + stacks * 8;
    ring.mesh.position.set(x, 0.22, z);
    ring.mesh.scale.setScalar(radius);
    ring.mat.opacity = 0.58;
    ring.mesh.visible = true;
  }

  private handleDashEmp(x: number, z: number, stacks: number): void {
    const clearR = 5.8 + stacks * 1.4;
    const clearRSq = clearR * clearR;
    let cleared = 0;
    const pItems = this.projectiles.items;
    for (let i = 0; i < pItems.length; i++) {
      const p = pItems[i];
      if (!p.active || p.fromPlayer) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz <= clearRSq) {
        this.particles.spawnTrail(p.x, 0.55, p.z, COLORS.MAGENTA, 0.6, 0.16);
        p.deactivate();
        cleared++;
        this.bulletsAbsorbed++;
        this.addScore(15);
      }
    }
    this.particles.spawnRing(x, 0.45, z, COLORS.MAGENTA, 0.6, clearR, 0.34);
    this.floorRig.pushRipple(x, z, 0.9, COLORS.MAGENTA);
    this.triggerImpactFlash(x, z, COLORS.MAGENTA, 14);
    if (cleared > 0) {
      this.spawnPopup(x, 1.7, z, `PHASE EMP ×${cleared}`, '#FF55B8', 0.98, 0.78);
    } else {
      this.spawnPopup(x, 1.6, z, 'PHASE EMP!', '#FF55B8', 0.92, 0.7);
    }
  }

  private triggerCapacitorNova(): void {
    const stacks = this.player.upgrades.overcharge_capacitor;
    const novaR = 9.5 + stacks * 1.8;
    const novaRSq = novaR * novaR;
    const dmg = 55 + stacks * 32;
    this.audio.playNovaBlast();
    this.triggerDirectionalShake(this.player.x, this.player.z, 0.95);
    this.particles.spawnBurst(this.player.x, 0.85, this.player.z, COLORS.MAGENTA, 26, 15, 1.2);
    this.particles.spawnRing(this.player.x, 0.5, this.player.z, COLORS.PRISM, 0.8, novaR, 0.55);
    this.particles.spawnRing(this.player.x, 0.55, this.player.z, COLORS.MAGENTA, 0.5, novaR * 0.82, 0.45);
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.6, COLORS.MAGENTA);
    this.triggerImpactFlash(this.player.x, this.player.z, COLORS.MAGENTA, 22);
    this.projectiles.spawnCircleShockwave(this.player.x, this.player.z, dmg * 0.6, novaR);
    this.spawnPopup(this.player.x, 2.1, this.player.z, 'OVERCHARGE NOVA!', '#FF007A', 1.32, 1.05);

    const pItems = this.projectiles.items;
    for (let i = 0; i < pItems.length; i++) {
      const p = pItems[i];
      if (!p.active || p.fromPlayer) continue;
      const dx = p.x - this.player.x;
      const dz = p.z - this.player.z;
      if (dx * dx + dz * dz <= novaRSq) {
        p.deactivate();
        this.bulletsAbsorbed++;
        this.addScore(20);
      }
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const dx = e.x - this.player.x;
      const dz = e.z - this.player.z;
      if (dx * dx + dz * dz <= novaRSq) {
        if (e.takeDamage(dmg)) {
          this.handleEnemyDeath(e);
          this.enemies.splice(i, 1);
        }
      }
    }
    if (this.boss.active) {
      const bdx = this.boss.x - this.player.x;
      const bdz = this.boss.z - this.player.z;
      const sum = novaR + this.boss.getActiveRadius();
      if (bdx * bdx + bdz * bdz <= sum * sum) {
        this.handleBossHitResult(
          this.boss.takeDamageAt(this.player.x, this.player.z, dmg * 0.7),
          this.player.x,
          this.player.z,
        );
      }
    }
  }

  private handleColorAbsorb(baseGain: number, colorCss: string): number {
    const siphonStacks = this.player.upgrades.chromatic_siphon;
    const synthMult = 1 + siphonStacks * 0.35;
    const gain = baseGain * synthMult;

    this.colorStreak++;
    this.colorStreakTimer = 4.0;
    this.audio.playColorCharge(this.colorStreak);
    this.player.addSynthesis(gain, this.particles, this.audio, this.onPlayerEvolve);

    if (siphonStacks > 0) {
      this.player.absorbShield = Math.min(100, this.player.absorbShield + 15 * siphonStacks);
    }

    this.spawnPopup(
      this.player.x,
      1.68,
      this.player.z,
      `CHARGE +${Math.round(gain)}%`,
      colorCss,
      0.92,
      0.72,
    );

    if (this.player.upgrades.overcharge_capacitor > 0) {
      this.capacitorCharge++;
      if (this.capacitorCharge >= 10) {
        this.capacitorCharge = 0;
        this.triggerCapacitorNova();
      }
    }

    return gain;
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

  private triggerImpactFlash(x: number, z: number, colorHex: number, intensity = 14): void {
    this.impactFlashLight.position.set(x, 1.8, z);
    this.impactFlashLight.color.setHex(colorHex);
    if (intensity > this.impactFlashIntensity) {
      this.impactFlashIntensity = intensity;
    }
  }

  private clearEntities(): void {
    for (let i = 0; i < this.enemies.length; i++) this.enemies[i].release();
    this.enemies.length = 0;
    this.clientEnemyMap.forEach((e) => e.release());
    this.clientEnemyMap.clear();
    this.enemyPool.releaseAll();
    this.shardPool.clear();
    for (let i = 0; i < this.hazards.length; i++) this.hazards[i].release();
    this.hazards.length = 0;
    this.hazardPool.releaseAll();
    this.boss.hide();
    this.projectiles.clear();
    this.particles.clear();
    this.impactFlashIntensity = 0;
    this.impactFlashLight.intensity = 0;
    for (let i = 0; i < this.popups.length; i++) this.popups[i].active = false;
    for (let i = 0; i < this.lingeringRings.length; i++) {
      this.lingeringRings[i].active = false;
      this.lingeringRings[i].mesh.visible = false;
    }
    if (this.popupCtx) {
      this.popupCtx.clearRect(0, 0, this.popupWidth, this.popupHeight);
    }
  }

  private getEffectiveMultiplier(): number {
    const grazeStacks = this.player.upgrades.graze_converter;
    const grazeStep = grazeStacks > 0 ? 0.5 + grazeStacks * 0.25 : 0.5;
    const grazeBonus = Math.min(4 + grazeStacks, Math.floor(this.grazeCombo / 4) * grazeStep);
    return Math.min(12 + grazeStacks * 2, this.multiplier + grazeBonus);
  }

  private addScore(points: number): void {
    this.score += Math.round(points * this.getEffectiveMultiplier());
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
    this.shardPool.spawn(x, z, colorHex, value);
  }

  private randomEdgeSpawn(): { x: number; z: number } {
    const ang = Math.random() * Math.PI * 2;
    const dist = 27 + Math.random() * 7;
    return {
      x: this.player.x + Math.cos(ang) * dist,
      z: this.player.z + Math.sin(ang) * dist,
    };
  }

  private spawnWavePack(): void {
    if (this.enemies.length >= 16) return;
    const scale = 1 + (this.wave - 1) * 0.14;
    const roll = Math.random();

    if (roll < 0.38) {
      const pt = this.randomEdgeSpawn();
      const count = 2 + Math.min(3, Math.floor(this.wave / 2));
      for (let i = 0; i < count; i++) {
        const ox = (Math.random() - 0.5) * 3.8;
        const oz = (Math.random() - 0.5) * 3.8;
        const e = this.enemyPool.acquire(
          EnemyKind.DART,
          pt.x + ox,
          pt.z + oz,
          scale,
        );
        if (e) this.enemies.push(e);
      }
    } else if (roll < 0.64) {
      const pt = this.randomEdgeSpawn();
      const e1 = this.enemyPool.acquire(EnemyKind.BULWARK, pt.x, pt.z, scale);
      if (e1) this.enemies.push(e1);
      if (this.wave >= 2) {
        const pt2 = this.randomEdgeSpawn();
        const e2 = this.enemyPool.acquire(EnemyKind.DART, pt2.x, pt2.z, scale);
        if (e2) this.enemies.push(e2);
      }
    } else if (roll < 0.86) {
      const pt = this.randomEdgeSpawn();
      const e1 = this.enemyPool.acquire(EnemyKind.PULSE, pt.x, pt.z, scale);
      if (e1) this.enemies.push(e1);
      const pt2 = this.randomEdgeSpawn();
      const e2 = this.enemyPool.acquire(EnemyKind.DART, pt2.x, pt2.z, scale);
      if (e2) this.enemies.push(e2);
    } else {
      if (this.pendingEliteTimer <= 0) {
        this.pendingEliteTimer = 1.6;
        this.showBanner('WARNING: ELITE INCOMING', '#FFFFFF', 1.75);
        this.audio.playBossSpawn();
      }
    }
  }

  private telegraphBoss(): void {
    if (this.boss.active || this.pendingBossTimer > 0) return;
    this.pendingBossTimer = 1.9;
    this.audio.playBossSpawn();
    this.showBanner('BOSS PROTOCOL DETECTED', '#FFE066', 2.4);
  }

  private spawnBoss(): void {
    if (this.boss.active) return;
    this.boss.spawnForWave(this.wave, undefined, undefined, this.player.x, this.player.z);
    const hex = this.boss.getPrimaryColor();
    const css = this.boss.getBannerCss();
    this.audio.playBossSpawn();
    this.triggerDirectionalShake(this.boss.x, this.boss.z, 0.85);
    this.floorRig.pushRipple(this.boss.x, this.boss.z, 1.5, hex);
    this.triggerImpactFlash(this.boss.x, this.boss.z, hex, 22);
    this.showBanner(`WARNING — ${this.boss.getBossName()}`, css, 2.8);
  }

  private spawnHazard(): void {
    if (this.hazards.length >= 5) return;
    const roll = Math.random();
    let kind: HazardKind;
    if (roll < 0.24) {
      kind = HazardKind.ASTEROID;
    } else if (roll < 0.48) {
      kind = HazardKind.METEOR;
    } else if (roll < 0.68) {
      kind = HazardKind.BLACK_HOLE;
    } else if (roll < 0.88) {
      kind = HazardKind.SMALL_STAR;
    } else {
      kind = HazardKind.BIG_STAR;
    }
    const h = this.hazardPool.acquire(kind, {
      focusX: this.player.x,
      focusZ: this.player.z,
    });
    if (h) this.hazards.push(h);
  }

  private spawnShipWreckage(
    x: number,
    y: number,
    z: number,
    hullColorHex: number,
    count = 8,
    speed = 7.5,
    scale = 1.0,
    broadcast = true,
  ): void {
    this.particles.spawnWreckage(x, y, z, hullColorHex, count, speed, scale);
    if (broadcast && this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({
        t: 'ev',
        kind: 'wreckage',
        x: Number(x.toFixed(2)),
        z: Number(z.toFixed(2)),
        c: hullColorHex,
        cnt: count,
        v: speed,
        sc: scale,
      });
    }
  }

  private getEnemyHullWreckColor(kind: EnemyKind): number {
    switch (kind) {
      case EnemyKind.DART:
        return 0x991b1b; // Deep Crimson
      case EnemyKind.BULWARK:
        return 0x27272a; // Dark Obsidian Gunmetal
      case EnemyKind.PULSE:
        return 0x065f46; // Toxic Acid Green
      case EnemyKind.SPLITTER:
        return 0x5b21b6; // Deep Royal Purple
      case EnemyKind.MINI:
      default:
        return 0x7f1d1d; // Dark Crimson Mini
    }
  }

  private spawnPvpHazard(initial = false): void {
    if (this.hazards.length >= 7) return;
    const roll = Math.random();
    let kind: HazardKind;
    if (roll < 0.24) {
      kind = HazardKind.ASTEROID;
    } else if (roll < 0.46) {
      kind = HazardKind.METEOR;
    } else if (roll < 0.66) {
      kind = HazardKind.SMALL_STAR;
    } else if (roll < 0.84) {
      kind = HazardKind.BLACK_HOLE;
    } else {
      kind = HazardKind.BIG_STAR;
    }
    const midX = (this.player.x + this.remotePlayer.x) * 0.5;
    const midZ = (this.player.z + this.remotePlayer.z) * 0.5;
    const spread = initial ? 16 : 22;
    const fx = midX + (Math.random() - 0.5) * spread;
    const fz = midZ + (Math.random() - 0.5) * spread;
    const h = this.hazardPool.acquire(kind, {
      focusX: fx,
      focusZ: fz,
    });
    if (h) this.hazards.push(h);
  }

  private handleEnemyDeath(enemy: Enemy): void {
    this.enemiesDefeated++;
    this.addScore(enemy.scoreValue);
    this.bumpCombo();

    const isElite = enemy.kind === EnemyKind.SPLITTER;
    const hullWreckHex = this.getEnemyHullWreckColor(enemy.kind);
    this.audio.playExplosion(isElite ? 1.5 : 0.9);
    this.particles.spawnBurst(enemy.x, 0.8, enemy.z, enemy.colorHex, isElite ? 26 : 14, isElite ? 14 : 10, isElite ? 1.25 : 0.9);
    this.particles.spawnRing(enemy.x, 0.35, enemy.z, enemy.colorHex, 0.5, isElite ? 5.2 : 2.8, 0.36);
    this.spawnShipWreckage(
      enemy.x,
      0.85,
      enemy.z,
      hullWreckHex,
      isElite ? 12 : enemy.kind === EnemyKind.MINI ? 6 : 8,
      isElite ? 10.5 : 7.2,
      isElite ? 1.25 : enemy.kind === EnemyKind.MINI ? 0.65 : 0.95,
    );
    this.floorRig.pushRipple(enemy.x, enemy.z, isElite ? 1.3 : 0.72, enemy.colorHex);
    this.triggerImpactFlash(enemy.x, enemy.z, enemy.colorHex, isElite ? 20 : 11);
    this.shakeStrength = Math.max(this.shakeStrength, isElite ? 0.55 : 0.2);

    if (this.netRole === NetRole.HOST && this.net.isConnected()) {
      this.net.send({ t: 'ev', kind: 'sfx_boom', x: enemy.x, z: enemy.z, c: enemy.colorHex, v: isElite ? 1.5 : 0.9 });
    }

    if (isElite) {
      this.hitStopTimer = 0.030;
      this.triggerDirectionalShake(enemy.x, enemy.z, 0.85);
      this.spawnPopup(enemy.x, 1.9, enemy.z, 'SHATTER!', '#FFFFFF', 1.35, 1.0);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const m = this.enemyPool.acquire(
          EnemyKind.MINI,
          enemy.x + Math.cos(a) * 1.6,
          enemy.z + Math.sin(a) * 1.6,
          1 + (this.wave - 1) * 0.12,
        );
        if (m) this.enemies.push(m);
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

    enemy.release();
  }

  private awardPvpKill(victimIsHost: boolean, reasonLabel: string, reasonColor: number): void {
    if (this.pvpMatchComplete) return;
    if (victimIsHost) {
      this.pvpP2Kills++;
      this.spawnShipWreckage(this.player.x, 0.9, this.player.z, COLOR_HEX[this.player.form], 10, 9.5, 1.0);
      this.particles.spawnBurst(this.player.x, 1.0, this.player.z, reasonColor, 26, 15, 1.2);
      this.particles.spawnRing(this.player.x, 0.5, this.player.z, reasonColor, 0.5, 6.2, 0.45);
      this.audio.playExplosion(1.6);
      this.triggerImpactFlash(this.player.x, this.player.z, reasonColor, 24);
      this.spawnPopup(this.player.x, 2.0, this.player.z, reasonLabel, '#FF6B8B', 1.25, 1.0);
      this.player.hp = 0;
      this.player.downed = true;
      this.player.reviveTimer = PVP_RESPAWN_DELAY;
      this.player.beamActive = false;
      this.showBanner('RIVAL +1 KILL · RESPAWNING', '#FF6B8B', 1.8);
    } else {
      this.pvpP1Kills++;
      this.spawnShipWreckage(this.remotePlayer.x, 0.9, this.remotePlayer.z, COLOR_HEX[this.remotePlayer.form], 10, 9.5, 1.0);
      this.particles.spawnBurst(this.remotePlayer.x, 1.0, this.remotePlayer.z, reasonColor, 26, 15, 1.2);
      this.particles.spawnRing(this.remotePlayer.x, 0.5, this.remotePlayer.z, reasonColor, 0.5, 6.2, 0.45);
      this.audio.playExplosion(1.5);
      this.triggerImpactFlash(this.remotePlayer.x, this.remotePlayer.z, reasonColor, 24);
      this.spawnPopup(this.remotePlayer.x, 2.0, this.remotePlayer.z, '+1 KILL!', '#00F0FF', 1.35, 1.0);
      this.remotePlayer.hp = 0;
      this.remotePlayer.downed = true;
      this.remotePlayer.reviveTimer = PVP_RESPAWN_DELAY;
      this.remotePlayer.beamActive = false;
      this.showBanner('ELIMINATED RIVAL! +1 KILL', '#00F0FF', 1.8);
    }
    this.broadcastHostSnapshot();
    this.emitHud(true);
  }

  private vaporizeRemotePlayer(reasonColor: number, label: string): void {
    if (this.phase !== GamePhase.PLAYING || this.remotePlayer.downed) return;
    if (this.mode === GameMode.PVP) {
      this.awardPvpKill(false, label, reasonColor);
      return;
    }
    this.remotePlayer.hp = 0;
    this.spawnShipWreckage(this.remotePlayer.x, 0.9, this.remotePlayer.z, COLOR_HEX[this.remotePlayer.form], 10, 9.5, 1.0);
    this.particles.spawnBurst(this.remotePlayer.x, 1.0, this.remotePlayer.z, reasonColor, 28, 15, 1.2);
    this.remotePlayer.downed = true;
    this.remotePlayer.reviveTimer = this.remotePlayer.reviveMax;
    this.showBanner(`P2 ${label} — TOUCH TO REVIVE`, '#FF2A4B', 2.8);
  }

  private vaporizePlayer(reasonColor: number, label: string): void {
    if (this.phase !== GamePhase.PLAYING || this.player.downed) return;
    if (this.mode === GameMode.PVP) {
      this.awardPvpKill(true, label, reasonColor);
      return;
    }
    this.player.absorbShield = 0;
    this.player.hp = 0;
    this.player.invulnTimer = 0;
    this.audio.playSupernovaBoom();
    this.shakeStrength = Math.max(this.shakeStrength, 1.35);
    this.shakeDecayRate = 2.1;
    this.multiplier = Math.max(1, Math.floor(this.multiplier * 0.5));
    this.comboTimer = 0;
    this.spawnShipWreckage(this.player.x, 0.95, this.player.z, COLOR_HEX[this.player.form], 10, 10.0, 1.05);
    this.particles.spawnBurst(this.player.x, 1.0, this.player.z, reasonColor, 36, 18, 1.35);
    this.particles.spawnBurst(this.player.x, 1.0, this.player.z, 0xffffff, 20, 14, 1.1);
    this.particles.spawnRing(this.player.x, 0.5, this.player.z, reasonColor, 0.5, 7.5, 0.48);
    this.floorRig.pushRipple(this.player.x, this.player.z, 2.0, reasonColor);
    this.triggerImpactFlash(this.player.x, this.player.z, reasonColor, 34);
    this.spawnPopup(this.player.x, 2.0, this.player.z, label, '#FFFFFF', 1.35, 1.1);

    if (this.netRole === NetRole.HOST && this.net.isConnected() && !this.remotePlayer.downed) {
      this.player.enterDowned();
      this.showBanner(`P1 ${label} — P2 CAN REVIVE`, '#FF2A4B', 2.8);
    } else {
      this.phase = GamePhase.GAMEOVER;
      this.audio.setBeamActive(false);
      this.audio.playExplosion(2.0);
      this.emitHud();
    }
  }

  private damagePlayer(reasonColor: number = COLORS.DANGER, amount = 1): void {
    if (!this.player.downed && !this.player.isInvulnerable() && this.player.absorbShield >= 100) {
      this.player.absorbShield = 0;
      this.player.invulnTimer = 1.05;
      this.audio.playAbsorb(true);
      this.particles.spawnBurst(this.player.x, 0.9, this.player.z, COLORS.CYAN, 18, 12, 0.95);
      this.particles.spawnRing(this.player.x, 0.45, this.player.z, COLORS.CYAN, 0.5, 4.8, 0.36);
      this.floorRig.pushRipple(this.player.x, this.player.z, 1.0, COLORS.CYAN);
      this.spawnPopup(this.player.x, 1.85, this.player.z, 'SHIELD BLOCK!', '#00F0FF', 1.22, 0.92);
      return;
    }
    if (!this.player.takeDamage(amount)) return;
    if (this.mode === GameMode.PVP && this.player.hp > 0) {
      this.player.invulnTimer = 0.45;
      this.spawnPopup(this.player.x, 1.8, this.player.z, `-${amount}`, '#FF4D6D', 1.15, 0.72);
      if (this.netRole === NetRole.HOST && this.net.isConnected()) {
        this.net.send({
          t: 'ev',
          kind: 'pvp_hit',
          x: Number(this.player.x.toFixed(2)),
          z: Number(this.player.z.toFixed(2)),
          c: reasonColor,
          v: amount,
        });
      }
    }
    this.audio.playDamage();
    this.shakeStrength = Math.max(this.shakeStrength, 0.75);
    this.multiplier = Math.max(1, Math.floor(this.multiplier * 0.6));
    this.comboTimer = 0;
    this.particles.spawnBurst(this.player.x, 0.9, this.player.z, reasonColor, 20, 12, 1.0);
    this.particles.spawnRing(this.player.x, 0.4, this.player.z, COLORS.DANGER, 0.6, 5.5, 0.42);
    this.floorRig.pushRipple(this.player.x, this.player.z, 1.4, COLORS.DANGER);

    if (this.player.hp <= 0) {
      if (this.mode === GameMode.PVP) {
        this.awardPvpKill(true, 'ELIMINATED', reasonColor);
        return;
      }
      this.spawnShipWreckage(this.player.x, 0.9, this.player.z, COLOR_HEX[this.player.form], 10, 9.5, 1.05);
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

  private damageRemotePlayer(reasonColor: number = COLORS.DANGER, amount = 1): void {
    const invulnOct = this.mode !== GameMode.PVP && this.player.evolution === EvolutionState.OCTAGON;
    if (this.remotePlayer.downed || this.remotePlayer.invulnTimer > 0 || this.remotePlayer.dashing || invulnOct) {
      return;
    }
    this.remotePlayer.hp = Math.max(0, this.remotePlayer.hp - amount);
    this.remotePlayer.invulnTimer = this.mode === GameMode.PVP ? 0.45 : 1.35;
    this.particles.spawnBurst(this.remotePlayer.x, 0.9, this.remotePlayer.z, reasonColor, 16, 10, 0.9);
    if (this.mode === GameMode.PVP && this.remotePlayer.hp > 0) {
      this.audio.playDamage();
      this.shakeStrength = Math.max(this.shakeStrength, 0.28);
      this.spawnPopup(this.remotePlayer.x, 1.8, this.remotePlayer.z, `-${amount}`, '#FFE066', 1.15, 0.72);
      if (this.netRole === NetRole.HOST && this.net.isConnected()) {
        this.net.send({
          t: 'ev',
          kind: 'pvp_hit',
          x: Number(this.remotePlayer.x.toFixed(2)),
          z: Number(this.remotePlayer.z.toFixed(2)),
          c: reasonColor,
          v: amount,
        });
      }
    }
    if (this.remotePlayer.hp <= 0) {
      if (this.mode === GameMode.PVP) {
        this.awardPvpKill(false, 'ELIMINATED', reasonColor);
        return;
      }
      this.spawnShipWreckage(this.remotePlayer.x, 0.9, this.remotePlayer.z, COLOR_HEX[this.remotePlayer.form], 10, 9.0, 1.0);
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
    let mx = this.virtualMoveX;
    let mz = this.virtualMoveZ;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    // Direct-touch open-arena fallback (only active when Touch UI is enabled and no keyboard/D-Pad input is held)
    if (this.touchUi && this.directTouchActive && Math.abs(mx) < 0.05 && Math.abs(mz) < 0.05) {
      _ndc.set(this.pointerX, this.pointerY);
      _raycaster.setFromCamera(_ndc, this.camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _intersectPt)) {
        const targetX = _intersectPt.x;
        const targetZ = _intersectPt.z - 1.2;
        const dx = targetX - this.player.x;
        const dz = targetZ - this.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.35) {
          const strength = Math.min(1, dist / 2.2);
          mx = (dx / dist) * strength;
          mz = (dz / dist) * strength;
        }
      }
    }

    _moveVec.mx = mx;
    _moveVec.mz = mz;
    return _moveVec;
  }

  private findNearestTarget(x: number, z: number): { tx: number; tz: number } | null {
    if (this.mode === GameMode.PVP && this.remotePlayer.root.visible && !this.remotePlayer.downed) {
      _nearestTarget.tx = this.remotePlayer.x;
      _nearestTarget.tz = this.remotePlayer.z;
      return _nearestTarget;
    }
    let bestD = Infinity;
    let found = false;
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      const dx = e.x - x;
      const dz = e.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        _nearestTarget.tx = e.x;
        _nearestTarget.tz = e.z;
        found = true;
      }
    }
    this.clientEnemyMap.forEach((e) => {
      const dx = e.x - x;
      const dz = e.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        bestD = d;
        _nearestTarget.tx = e.x;
        _nearestTarget.tz = e.z;
        found = true;
      }
    });
    if (this.boss.active) {
      const dx = this.boss.x - x;
      const dz = this.boss.z - z;
      const d = dx * dx + dz * dz;
      if (d < bestD) {
        _nearestTarget.tx = this.boss.x;
        _nearestTarget.tz = this.boss.z;
        found = true;
      }
    }
    return found ? _nearestTarget : null;
  }

  private resolveAimAndFire(): boolean {
    if (this.autoAim) {
      const target = this.findNearestTarget(this.player.x, this.player.z);
      if (target) {
        this.aimWorldX = target.tx;
        this.aimWorldZ = target.tz;
      } else if (!this.touchUi) {
        this.updateAimRaycast();
      }
      if (this.touchUi) {
        return (
          this.autoFire ||
          this.virtualAimActive ||
          this.touchActive ||
          Math.hypot(this.virtualMoveX, this.virtualMoveZ) > 0.05
        );
      }
      return this.autoFire || this.mouseDown;
    }

    // Auto-Aim OFF
    if (this.touchUi) {
      // Mobile Aim Joystick rotates 360°; remembers last aimed direction when Auto-Fire is ON
      this.aimWorldX = this.player.x + this.virtualAimX * 12;
      this.aimWorldZ = this.player.z + this.virtualAimZ * 12;
      return this.virtualAimActive || this.autoFire;
    }

    // Desktop PC: continuously aim directly at the unclamped mouse cursor world coordinates
    this.updateAimRaycast();
    return this.autoFire || this.mouseDown;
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

    // Graze combo decay timer (3.5s idle resets combo)
    if (this.grazeComboTimer > 0) {
      this.grazeComboTimer -= dt;
      if (this.grazeComboTimer <= 0) {
        this.grazeCombo = 0;
      }
    }

    // Color-charge streak decay timer (4.0s idle resets pitch streak)
    if (this.colorStreakTimer > 0) {
      this.colorStreakTimer -= dt;
      if (this.colorStreakTimer <= 0) {
        this.colorStreak = 0;
      }
    }

    const isPvp = this.mode === GameMode.PVP;
    if (isPvp && this.pvpMatchComplete) {
      this.audio.setBeamActive(false);
      return;
    }

    if (isPvp) {
      // Timed PVP countdown
      this.pvpTimeLeft = Math.max(0, this.pvpTimeLeft - dt);
      if (this.pvpTimeLeft <= 0) {
        this.pvpMatchComplete = true;
        this.pvpWinner =
          this.pvpP1Kills > this.pvpP2Kills
            ? 'p1'
            : this.pvpP2Kills > this.pvpP1Kills
              ? 'p2'
              : 'draw';
        this.audio.setBeamActive(false);
        this.audio.playEvolution(true);
        this.showBanner(
          this.pvpWinner === 'draw'
            ? 'MATCH DRAW!'
            : this.pvpWinner === 'p1'
              ? 'VICTORY!'
              : 'RIVAL WINS',
          this.pvpWinner === 'draw' ? '#FFE066' : this.pvpWinner === 'p1' ? '#00F0FF' : '#FF4DA6',
          3.0,
        );
        this.broadcastHostSnapshot();
        this.emitHud(true);
        return;
      }
      // Continuous dynamic cosmic hazards in PVP sector
      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = 4.6;
        this.spawnPvpHazard(false);
      }
    } else {
      // Telegraphed Elite Prism Splitter spawn
      if (this.pendingEliteTimer > 0) {
        this.pendingEliteTimer -= dt;
        if (this.pendingEliteTimer <= 0) {
          const pt = this.randomEdgeSpawn();
          const scale = 1 + (this.wave - 1) * 0.14;
          const e1 = this.enemyPool.acquire(EnemyKind.SPLITTER, pt.x, pt.z, scale);
          if (e1) {
            this.enemies.push(e1);
            this.particles.spawnRing(pt.x, 0.5, pt.z, COLORS.PRISM, 0.5, 4.5, 0.45);
          }
        }
      }

      // Telegraphed Boss Protocol spawn
      if (this.pendingBossTimer > 0) {
        this.pendingBossTimer -= dt;
        if (this.pendingBossTimer <= 0 && !this.boss.active) {
          this.spawnBoss();
        }
      }

      // Wave progression & between-wave roguelike upgrade choice
      if (!this.upgradeOpen) {
        this.waveTimer += dt;
        if (this.waveTimer >= WAVE_DURATION) {
          this.waveTimer = WAVE_DURATION;
          this.openUpgradeSelection(true);
        }
      }

      if (!this.boss.active && this.pendingBossTimer <= 0) {
        this.bossTimer -= dt;
        if (this.bossTimer <= 0) {
          this.bossTimer = 60;
          this.telegraphBoss();
        }
      }

      this.spawnTimer -= dt;
      const targetInterval = this.boss.active ? 5.6 : Math.max(1.5, 3.6 - this.wave * 0.22);
      if (this.spawnTimer <= 0) {
        this.spawnTimer = targetInterval;
        this.spawnWavePack();
      }

      this.hazardTimer -= dt;
      if (this.hazardTimer <= 0) {
        this.hazardTimer = Math.max(6.2, 11.2 - this.wave * 0.35);
        this.spawnHazard();
      }
    }

    // Local Player movement & aim (D-Pad / direct-touch raycast / WASD + Auto-Aim or Aim Joystick)
    const { mx, mz } = this.getMoveVector();
    const isFiring = this.resolveAimAndFire();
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

    // Handle Co-Op / PVP Player 2 simulation (authoritative host)
    const coopActive = this.netRole === NetRole.HOST && this.net.isConnected();
    if (coopActive) {
      if (!isPvp) this.remotePlayer.evolution = this.player.evolution;
      else this.remotePlayer.evolution = EvolutionState.BASE;
      this.remotePlayer.updateVisual(dt, this.elapsedTime, this.particles);

      if (isPvp) {
        // PVP 2.5s Respawn timers -> safe offset opposite rival + 2.0s spawn invulnerability
        if (this.player.downed) {
          this.player.reviveTimer = Math.max(0, this.player.reviveTimer - dt);
          if (this.player.reviveTimer <= 0) {
            const ang = Math.random() * Math.PI * 2;
            const sx = this.remotePlayer.x + Math.cos(ang) * 20;
            const sz = this.remotePlayer.z + Math.sin(ang) * 20;
            this.player.x = sx;
            this.player.z = sz;
            this.player.revive(this.player.maxHp);
            this.player.invulnTimer = PVP_SPAWN_INVULN;
            this.particles.spawnRing(sx, 0.6, sz, COLORS.CYAN, 0.6, 4.8, 0.45);
            this.showBanner('RESPAWNED!', '#00F0FF', 1.2);
          }
        }
        if (this.remotePlayer.downed) {
          this.remotePlayer.reviveTimer = Math.max(0, this.remotePlayer.reviveTimer - dt);
          if (this.remotePlayer.reviveTimer <= 0) {
            const ang = Math.random() * Math.PI * 2;
            const sx = this.player.x + Math.cos(ang) * 20;
            const sz = this.player.z + Math.sin(ang) * 20;
            this.remotePlayer.x = sx;
            this.remotePlayer.z = sz;
            this.remotePlayer.targetX = sx;
            this.remotePlayer.targetZ = sz;
            this.remotePlayer.downed = false;
            this.remotePlayer.hp = this.remotePlayer.maxHp;
            this.remotePlayer.invulnTimer = PVP_SPAWN_INVULN;
            this.particles.spawnRing(sx, 0.6, sz, COLORS.MAGENTA, 0.6, 4.8, 0.45);
          }
        }
      } else {
        // Co-Op revive countdowns (squared-distance checks)
        if (this.player.downed) {
          this.player.reviveTimer -= dt;
          const rdx = this.player.x - this.remotePlayer.x;
          const rdz = this.player.z - this.remotePlayer.z;
          if (!this.remotePlayer.downed && rdx * rdx + rdz * rdz < 2.3 * 2.3) {
            this.player.revive(3);
            this.particles.spawnRing(this.player.x, 0.6, this.player.z, COLORS.CYAN, 0.6, 4.5, 0.4);
            this.showBanner('P1 REVIVED!', '#00F0FF', 1.8);
          } else if (this.player.reviveTimer <= 0) {
            this.phase = GamePhase.GAMEOVER;
            this.emitHud(true);
            return;
          }
        }
        if (this.remotePlayer.downed) {
          this.remotePlayer.reviveTimer -= dt;
          const rdx = this.player.x - this.remotePlayer.x;
          const rdz = this.player.z - this.remotePlayer.z;
          if (!this.player.downed && rdx * rdx + rdz * rdz < 2.3 * 2.3) {
            this.remotePlayer.downed = false;
            this.remotePlayer.hp = 3;
            this.remotePlayer.invulnTimer = 2.0;
            this.particles.spawnRing(this.remotePlayer.x, 0.6, this.remotePlayer.z, 0xe6ffff, 0.6, 4.5, 0.4);
            this.showBanner('P2 REVIVED!', '#E6FFFF', 1.8);
          } else if (this.remotePlayer.reviveTimer <= 0) {
            this.phase = GamePhase.GAMEOVER;
            this.emitHud(true);
            return;
          }
        }
      }

      // Authoritative P2 auto-aim target acquisition on Host
      if (!this.remotePlayer.downed && this.remotePlayer.autoAim) {
        if (isPvp) {
          if (!this.player.downed) {
            const adx = this.player.x - this.remotePlayer.x;
            const adz = this.player.z - this.remotePlayer.z;
            if (adx * adx + adz * adz > 0.01) {
              const ang = Math.atan2(-adx, -adz);
              this.remotePlayer.aimAngle = ang;
              this.remotePlayer.targetAim = ang;
            }
          }
        } else {
          const tgt = this.findNearestTarget(this.remotePlayer.x, this.remotePlayer.z);
          if (tgt) {
            const adx = tgt.tx - this.remotePlayer.x;
            const adz = tgt.tz - this.remotePlayer.z;
            if (adx * adx + adz * adz > 0.01) {
              const ang = Math.atan2(-adx, -adz);
              this.remotePlayer.aimAngle = ang;
              this.remotePlayer.targetAim = ang;
            }
          }
        }
      }

      // Spawn P2 weapons authoritatively on host (ownerId = 2 so PVP bullets differentiate!)
      const p2WantsFire = !this.remotePlayer.downed && (this.remotePlayer.firing || this.remotePlayer.autoFire);
      if (p2WantsFire && this.remotePlayer.shootCooldown <= 0) {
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
            ownerId: 2,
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
            ownerId: 2,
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
              radius: 0.45,
              life: isPvp ? 0.68 : 0.62,
              pierce: false,
              isFlak: true,
              ownerId: 2,
            });
          }
        } else {
          this.remotePlayer.beamActive = false;
          this.remotePlayer.shootCooldown = 0.52;
          this.projectiles.spawnCircleShockwave(rx, rz, 24, 5.5, 2);
        }
      } else {
        this.remotePlayer.beamActive =
          p2WantsFire && this.remotePlayer.evolution === EvolutionState.OCTAGON;
      }
    }

    // Celestial Hazards affecting BOTH Player & Enemy mobs (plus PVP Rival & debris gravity wells)
    if (this.starBurnCooldown > 0) this.starBurnCooldown = Math.max(0, this.starBurnCooldown - dt);
    if (this.bigStarCooldown > 0) this.bigStarCooldown = Math.max(0, this.bigStarCooldown - dt);
    if (this.pvpRemoteBurnCooldown > 0) this.pvpRemoteBurnCooldown = Math.max(0, this.pvpRemoteBurnCooldown - dt);
    const hzPlayerHitR = this.player.getHitboxRadius();
    const hzDirX = -Math.sin(this.player.aimAngle);
    const hzDirZ = -Math.cos(this.player.aimAngle);
    const prevInGravityWell = this.player.inGravityWell;
    const prevGravityDepth = this.player.gravityWellDepth;
    this.player.inGravityWell = false;
    this.player.gravityWellDepth = 0;
    let strongestPullAccel = 0;
    _debrisWells.length = 0;

    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      const res = h.update(dt);

      if (h.isRockHazard() && h.active) {
        const isAst = h.kind === HazardKind.ASTEROID;
        const debrisHex = isAst ? 0x777d88 : 0xd85818;
        const ringHex = isAst ? 0x99aabb : 0xff6a1a;

        // Continuous fiery orange-red plasma spark trail behind fast Meteors
        if (!isAst && Math.random() < Math.min(1, dt * 42)) {
          const sp = Math.hypot(h.vx, h.vz) || 1;
          const bx = h.x - (h.vx / sp) * (h.radius * 0.95) + (Math.random() - 0.5) * h.radius * 0.6;
          const bz = h.z - (h.vz / sp) * (h.radius * 0.95) + (Math.random() - 0.5) * h.radius * 0.6;
          this.particles.spawnTrail(
            bx,
            0.92 + (Math.random() - 0.5) * 0.3,
            bz,
            Math.random() < 0.45 ? 0xffd24c : 0xff4c10,
            0.85,
            0.2 + Math.random() * 0.14,
          );
        }

        // Asteroid / Meteor vs Player (hull collision damage unless shielded / Overdrive / dashing)
        if (!this.player.downed) {
          const dx = h.x - this.player.x;
          const dz = h.z - this.player.z;
          const sum = h.radius + hzPlayerHitR;
          if (dx * dx + dz * dz < sum * sum) {
            const shieldBlock =
              this.player.hasFrontalShield() &&
              (dx * hzDirX + dz * hzDirZ) / Math.max(0.01, Math.hypot(dx, dz)) >
                this.player.getShieldDotThreshold();
            const safeBreak =
              this.player.evolution === EvolutionState.OCTAGON ||
              this.player.isDashing() ||
              shieldBlock;
            this.particles.spawnBurst(h.x, 1.0, h.z, debrisHex, isAst ? 28 : 20, isAst ? 14 : 12, isAst ? 1.2 : 0.95);
            this.particles.spawnRing(h.x, 0.4, h.z, ringHex, 0.4, isAst ? 4.4 : 3.4, 0.36);
            this.triggerDirectionalShake(h.x, h.z, isAst ? 0.62 : 0.45);
            this.audio.playExplosion(isAst ? 1.2 : 0.95);
            if (shieldBlock) this.player.triggerShieldRipple(h.x, h.z, this.elapsedTime);
            if (safeBreak) {
              this.addScore(isAst ? 130 : 90);
              this.spawnPopup(h.x, 1.65, h.z, 'SHATTER!', isAst ? '#CCE0FF' : '#FFB800', 1.08, 0.8);
            } else {
              this.damagePlayer(ringHex);
            }
            h.release();
            this.hazards.splice(i, 1);
            continue;
          }
        }

        // Asteroid / Meteor vs Remote Player in PVP
        if (isPvp && coopActive && !this.remotePlayer.downed) {
          const dx2 = h.x - this.remotePlayer.x;
          const dz2 = h.z - this.remotePlayer.z;
          const sum2 = h.radius + 0.65;
          if (dx2 * dx2 + dz2 * dz2 < sum2 * sum2) {
            this.particles.spawnBurst(h.x, 1.0, h.z, debrisHex, isAst ? 22 : 16, isAst ? 13 : 11, isAst ? 1.1 : 0.9);
            this.particles.spawnRing(h.x, 0.4, h.z, ringHex, 0.4, isAst ? 4.0 : 3.2, 0.34);
            this.damageRemotePlayer(ringHex, 1);
            h.release();
            this.hazards.splice(i, 1);
            continue;
          }
        }

        // Asteroid / Meteor vs Enemy mobs (crushes enemies on impact!)
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const dx = h.x - e.x;
          const dz = h.z - e.z;
          const sum = h.radius + e.radius;
          if (dx * dx + dz * dz < sum * sum) {
            this.particles.spawnBurst(e.x, 0.9, e.z, debrisHex, 14, 11, 0.9);
            this.spawnPopup(e.x, 1.55, e.z, 'CRUSHED!', isAst ? '#DDEEFF' : '#FF8833', 0.98, 0.72);
            this.shakeStrength = Math.max(this.shakeStrength, 0.28);
            if (e.takeDamage(isAst ? 210 : 145)) {
              this.handleEnemyDeath(e);
              this.enemies.splice(ei, 1);
            }
            if (h.takeDamage(isAst ? 32 : 24)) {
              this.particles.spawnBurst(h.x, 1.0, h.z, debrisHex, 24, 14, 1.15);
              this.particles.spawnRing(h.x, 0.4, h.z, ringHex, 0.4, isAst ? 4.2 : 3.2, 0.34);
              this.audio.playExplosion(isAst ? 1.15 : 0.95);
              break;
            }
          }
        }
      } else if (h.kind === HazardKind.BLACK_HOLE && h.isLive) {
        const coreSq = h.coreRadius * h.coreRadius;
        _debrisWells.push({
          x: h.x,
          z: h.z,
          pullRadius: h.pullRadius * 1.15,
          coreRadius: h.coreRadius,
          isBlackHole: true,
        });

        // Vaporize remote player if entering event horizon in PVP
        if (isPvp && coopActive && !this.remotePlayer.downed) {
          const rx = h.x - this.remotePlayer.x;
          const rz = h.z - this.remotePlayer.z;
          if (rx * rx + rz * rz <= coreSq) {
            this.vaporizeRemotePlayer(COLORS.VIOLET, 'EVENT HORIZON!');
          }
        }

        // Continuous nonlinear gravity pull vs engine thrust + INSTANT EVENT HORIZON VAPORIZATION
        if (!this.player.downed) {
          const dx = h.x - this.player.x;
          const dz = h.z - this.player.z;
          const dSq = dx * dx + dz * dz;
          const radSq = h.pullRadius * h.pullRadius;
          if (dSq <= coreSq) {
            this.vaporizePlayer(COLORS.VIOLET, 'EVENT HORIZON!');
          } else if (dSq < radSq && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(0, Math.min(1, (h.pullRadius - dist) / Math.max(0.1, h.pullRadius - h.coreRadius)));
            const pullAccel = 16.0 * (0.28 + 1.55 * depth * depth);
            const gx = dx / dist;
            const gz = dz / dist;
            this.player.applyGravityPull(gx * pullAccel, gz * pullAccel, dt);
            this.player.inGravityWell = true;
            this.player.gravityWellDepth = Math.max(this.player.gravityWellDepth, depth);
            if (pullAccel > strongestPullAccel) {
              strongestPullAccel = pullAccel;
              this.player.gravDirX = gx;
              this.player.gravDirZ = gz;
            }
          }
        }

        // Pull enemies inward (resisted by enemy innate thrustPower) & vaporize at event horizon
        const eRad = h.pullRadius * 1.18;
        const eRadSq = eRad * eRad;
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const dx = h.x - e.x;
          const dz = h.z - e.z;
          const dSq = dx * dx + dz * dz;
          if (dSq <= coreSq) {
            this.particles.spawnBurst(e.x, 1.0, e.z, COLORS.VIOLET, 24, 15, 1.2);
            this.particles.spawnRing(e.x, 0.5, e.z, 0xd8b4fe, 0.35, 3.6, 0.3);
            this.triggerImpactFlash(e.x, e.z, COLORS.VIOLET, 16);
            this.addScore(150);
            this.spawnPopup(e.x, 1.75, e.z, 'CONSUMED!', '#C084FC', 1.18, 0.85);
            this.handleEnemyDeath(e);
            this.enemies.splice(ei, 1);
          } else if (dSq < eRadSq && dSq > 0.09) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(0, Math.min(1, (eRad - dist) / Math.max(0.1, eRad - h.coreRadius)));
            const rawPull = 16.8 * (0.28 + 1.55 * depth * depth);
            const netPull = Math.max(0.85, rawPull - e.thrustPower * 0.58) * dt;
            e.x += (dx / dist) * netPull;
            e.z += (dz / dist) * netPull;
          }
        }

        // Pull asteroids & meteors inward & vaporize at event horizon
        for (let hi = this.hazards.length - 1; hi >= 0; hi--) {
          const m = this.hazards[hi];
          if (!m.isRockHazard() || !m.active) continue;
          const dx = h.x - m.x;
          const dz = h.z - m.z;
          const dSq = dx * dx + dz * dz;
          if (dSq <= (h.coreRadius + m.radius * 0.55) * (h.coreRadius + m.radius * 0.55)) {
            this.particles.spawnBurst(m.x, 1.0, m.z, COLORS.VIOLET, 20, 14, 1.15);
            m.release();
          } else if (dSq < eRadSq && dSq > 0.16) {
            const dist = Math.sqrt(dSq);
            const pullMul = m.kind === HazardKind.ASTEROID ? 5.2 : 8.0;
            m.vx += (dx / dist) * pullMul * dt;
            m.vz += (dz / dist) * pullMul * dt;
          }
        }

        // Pull synthesis shards gently
        for (let si = 0; si < this.shardPool.items.length; si++) {
          const s = this.shardPool.items[si];
          if (!s.active) continue;
          const dx = h.x - s.x;
          const dz = h.z - s.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < eRadSq && dSq > 0.16) {
            const dist = Math.sqrt(dSq);
            s.vx += (dx / dist) * 7.5 * dt;
            s.vz += (dz / dist) * 7.5 * dt;
          }
        }

        // Pull enemy bullets & bend trajectories (absorb inside event horizon core)
        const bRad = h.pullRadius * 1.2;
        const bRadSq = bRad * bRad;
        for (const p of this.projectiles.items) {
          if (!p.active || p.fromPlayer || p.isShockwave) continue;
          const bdx = h.x - p.x;
          const bdz = h.z - p.z;
          const bdSq = bdx * bdx + bdz * bdz;
          if (bdSq < coreSq) {
            p.deactivate();
          } else if (bdSq < bRadSq && bdSq > 0.04) {
            const invBd = 1 / Math.sqrt(bdSq);
            p.vx += bdx * invBd * 10.5 * dt;
            p.vz += bdz * invBd * 10.5 * dt;
          }
        }
      } else if (h.kind === HazardKind.SMALL_STAR && h.isLive) {
        // SMALL STAR: continuous heat damage to hull of BOTH enemies and player (NO gravity pull)
        const heatSq = h.heatRadius * h.heatRadius;
        if (!this.player.downed && !this.player.isDashing() && this.player.evolution !== EvolutionState.OCTAGON) {
          const dx = this.player.x - h.x;
          const dz = this.player.z - h.z;
          if (dx * dx + dz * dz < heatSq && this.starBurnCooldown <= 0) {
            this.starBurnCooldown = 0.85;
            this.particles.spawnBurst(this.player.x, 0.8, this.player.z, 0xff8822, 8, 8, 0.7);
            this.spawnPopup(this.player.x, 1.55, this.player.z, 'SCORCH!', '#FF9933', 0.9, 0.65);
            this.damagePlayer(0xff8822);
          }
        }
        if (isPvp && coopActive && !this.remotePlayer.downed && !this.remotePlayer.dashing) {
          const rdx = this.remotePlayer.x - h.x;
          const rdz = this.remotePlayer.z - h.z;
          if (rdx * rdx + rdz * rdz < heatSq && this.pvpRemoteBurnCooldown <= 0) {
            this.pvpRemoteBurnCooldown = 0.85;
            this.damageRemotePlayer(0xff8822, 1);
          }
        }
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const dx = e.x - h.x;
          const dz = e.z - h.z;
          if (dx * dx + dz * dz < heatSq) {
            if (Math.random() < dt * 8) {
              this.particles.spawnTrail(e.x, 0.75, e.z, 0xff9922, 0.65, 0.16);
            }
            if (e.takeDamage(55 * dt)) {
              this.handleEnemyDeath(e);
              this.enemies.splice(ei, 1);
            }
          }
        }
      } else if (h.kind === HazardKind.BIG_STAR && h.isLive) {
        const pullSq = h.pullRadius * h.pullRadius;
        const coreSq = h.coreRadius * h.coreRadius;
        const starColor = h.variant === 0 ? 0x66d4ff : 0xff7036;
        _debrisWells.push({
          x: h.x,
          z: h.z,
          pullRadius: h.pullRadius * 1.12,
          coreRadius: h.coreRadius,
          isBlackHole: false,
        });

        if (isPvp && coopActive && !this.remotePlayer.downed) {
          const rx = h.x - this.remotePlayer.x;
          const rz = h.z - this.remotePlayer.z;
          if (rx * rx + rz * rz <= coreSq) {
            this.vaporizeRemotePlayer(starColor, 'INCINERATED!');
          }
        }

        // Player continuous nonlinear gravity pull vs engine thrust + INSTANT CORE VAPORIZATION
        if (!this.player.downed) {
          const dx = h.x - this.player.x;
          const dz = h.z - this.player.z;
          const dSq = dx * dx + dz * dz;
          if (dSq <= coreSq) {
            this.vaporizePlayer(starColor, 'INCINERATED!');
          } else if (dSq < pullSq && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(0, Math.min(1, (h.pullRadius - dist) / Math.max(0.1, h.pullRadius - h.coreRadius)));
            const pullBase = h.compressing ? 23.0 : 17.5;
            const pullAccel = pullBase * (0.28 + 1.55 * depth * depth);
            const gx = dx / dist;
            const gz = dz / dist;
            this.player.applyGravityPull(gx * pullAccel, gz * pullAccel, dt);
            this.player.inGravityWell = true;
            this.player.gravityWellDepth = Math.max(this.player.gravityWellDepth, depth);
            if (pullAccel > strongestPullAccel) {
              strongestPullAccel = pullAccel;
              this.player.gravDirX = gx;
              this.player.gravDirZ = gz;
            }
          }
        }

        // Enemies pulled inward (grunts sucked in easily, elites resist longer) & instant core vaporization
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const dx = h.x - e.x;
          const dz = h.z - e.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < coreSq) {
            this.particles.spawnBurst(e.x, 1.1, e.z, starColor, 22, 15, 1.2);
            this.particles.spawnRing(e.x, 0.6, e.z, 0xffffff, 0.4, 3.6, 0.3);
            this.triggerImpactFlash(e.x, e.z, starColor, 22);
            this.addScore(150);
            this.spawnPopup(e.x, 1.75, e.z, 'VAPORIZED!', h.variant === 0 ? '#99EEFF' : '#FFAA66', 1.18, 0.88);
            this.handleEnemyDeath(e);
            this.enemies.splice(ei, 1);
          } else if (dSq < pullSq && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(0, Math.min(1, (h.pullRadius - dist) / Math.max(0.1, h.pullRadius - h.coreRadius)));
            const pullBase = h.compressing ? 24.5 : 18.8;
            const rawPull = pullBase * (0.28 + 1.55 * depth * depth);
            const netPull = Math.max(0.85, rawPull - e.thrustPower * 0.62) * dt;
            e.x += (dx / dist) * netPull;
            e.z += (dz / dist) * netPull;
          }
        }

        // Asteroids & Meteors pulled & shattered by supergiant
        for (let hi = this.hazards.length - 1; hi >= 0; hi--) {
          const m = this.hazards[hi];
          if (!m.isRockHazard() || !m.active) continue;
          const dx = h.x - m.x;
          const dz = h.z - m.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < (h.coreRadius + m.radius * 0.6) * (h.coreRadius + m.radius * 0.6)) {
            this.particles.spawnBurst(m.x, 1.0, m.z, starColor, 18, 13, 1.1);
            m.release();
          } else if (dSq < pullSq && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const pullMul = m.kind === HazardKind.ASTEROID ? 8.5 : 13.0;
            m.vx += (dx / dist) * pullMul * dt;
            m.vz += (dz / dist) * pullMul * dt;
          }
        }

        // Enemy bullets pulled & vaporized by supergiant
        for (const p of this.projectiles.items) {
          if (!p.active || p.fromPlayer || p.isShockwave) continue;
          const bdx = h.x - p.x;
          const bdz = h.z - p.z;
          const bdSq = bdx * bdx + bdz * bdz;
          if (bdSq < coreSq) {
            p.deactivate();
          } else if (bdSq < pullSq && bdSq > 0.04) {
            const invBd = 1 / Math.sqrt(bdSq);
            p.vx += bdx * invBd * 13.5 * dt;
            p.vz += bdz * invBd * 13.5 * dt;
          }
        }

        // Supergiant gently tugs heavy capital bosses (strong innate thrusters = 26) & scorches nearby turrets
        if (this.boss.active) {
          const bdx = h.x - this.boss.x;
          const bdz = h.z - this.boss.z;
          const bdSq = bdx * bdx + bdz * bdz;
          const bLim = h.coreRadius + 3.6;
          if (bdSq < bLim * bLim) {
            this.handleBossHitResult(this.boss.takeDamageAt(h.x, h.z, 220 * dt), h.x, h.z);
          } else if (bdSq < pullSq && bdSq > 1.0) {
            const bDist = Math.sqrt(bdSq);
            const depth = Math.max(0, Math.min(1, (h.pullRadius - bDist) / Math.max(0.1, h.pullRadius - h.coreRadius)));
            const bossPull = Math.max(0, (h.compressing ? 26.0 : 19.5) * (0.28 + 1.55 * depth * depth) - 26.0 * 0.65) * dt;
            if (bossPull > 0) {
              this.boss.x += (bdx / bDist) * bossPull;
              this.boss.z += (bdz / bDist) * bossPull;
            }
          }
        }
      }

      if (res.supernovaCharge) {
        this.audio.playSupernovaCharge();
        this.showBanner('WARNING — SUPERNOVA IMMINENT', '#FF5533', 1.4);
        this.particles.spawnRing(h.x, 0.5, h.z, 0xffffff, h.blastRadius * 0.9, 1.8, 0.58);
        this.triggerImpactFlash(h.x, h.z, 0xffffff, 24);
      }

      if (res.supernova) {
        const starHex = h.variant === 0 ? 0x88eeff : 0xff7722;
        const blastR = h.blastRadius;
        const blastSq = blastR * blastR;

        this.audio.playSupernovaBoom();
        this.hitStopTimer = 0.06;
        this.triggerDirectionalShake(h.x, h.z, 1.35);
        this.shakeDecayRate = 2.2;
        this.floorRig.pushRipple(h.x, h.z, 2.4, 0xffffff);
        this.triggerImpactFlash(h.x, h.z, 0xfff5d6, 52);

        // Blinding white-gold expanding 3D shockwave sphere
        this.supernovaSphere.position.set(h.x, 1.2, h.z);
        this.supernovaSphere.scale.setScalar(1.2);
        this.supernovaMat.color.setHex(0xfff5d6);
        this.supernovaMat.opacity = 0.96;
        this.supernovaSphere.visible = true;
        this.supernovaTimer = this.supernovaDuration;
        this.supernovaMaxRadius = blastR * 1.15;

        this.particles.spawnRing(h.x, 0.45, h.z, 0xfff2cc, 0.8, blastR * 1.12, 0.65);
        this.particles.spawnRing(h.x, 0.65, h.z, starHex, 0.6, blastR * 0.96, 0.82);
        this.particles.spawnBurst(h.x, 1.2, h.z, starHex, 38, 22, 1.55);
        this.particles.spawnBurst(h.x, 1.2, h.z, 0xffffff, 22, 18, 1.3);
        this.showBanner('SUPERNOVA DETONATION', h.variant === 0 ? '#99EEFF' : '#FF8833', 1.8);

        // Vaporize ALL enemy mobs inside blast radius
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const edx = e.x - h.x;
          const edz = e.z - h.z;
          if (edx * edx + edz * edz <= blastSq) {
            this.addScore(180);
            this.spawnPopup(e.x, 1.7, e.z, 'VAPORIZED!', '#FFFFFF', 1.12, 0.8);
            this.handleEnemyDeath(e);
            this.enemies.splice(ei, 1);
          }
        }

        // Shatter ALL asteroids & meteors inside blast radius
        for (let hi = this.hazards.length - 1; hi >= 0; hi--) {
          const m = this.hazards[hi];
          if (!m.isRockHazard() || !m.active) continue;
          const mdx = m.x - h.x;
          const mdz = m.z - h.z;
          if (mdx * mdx + mdz * mdz <= blastSq) {
            this.particles.spawnBurst(m.x, 1.0, m.z, 0xffaa44, 18, 14, 1.1);
            m.release();
          }
        }

        // Vaporize ALL enemy bullets inside blast radius
        for (const p of this.projectiles.items) {
          if (!p.active || p.fromPlayer || p.isShockwave) continue;
          const bdx = p.x - h.x;
          const bdz = p.z - h.z;
          if (bdx * bdx + bdz * bdz <= blastSq) {
            p.deactivate();
          }
        }

        // Heavy damage to boss if inside supernova blast
        if (this.boss.active) {
          const bdx = this.boss.x - h.x;
          const bdz = this.boss.z - h.z;
          const bLim = blastR + this.boss.getActiveRadius() * 0.5;
          if (bdx * bdx + bdz * bdz <= bLim * bLim) {
            this.spawnPopup(this.boss.x, 2.8, this.boss.z, 'SUPERNOVA -320!', '#FFE066', 1.35, 1.0);
            this.handleBossHitResult(this.boss.takeDamageAt(h.x, h.z, 320), this.boss.x, this.boss.z);
          }
        }

        // Heavy damage + strong outward knockback to player if caught inside blast radius
        if (!this.player.downed) {
          const pdx = this.player.x - h.x;
          const pdz = this.player.z - h.z;
          const pdSq = pdx * pdx + pdz * pdz;
          if (pdSq <= blastSq) {
            const pDist = Math.sqrt(pdSq) || 0.01;
            this.player.x += (pdx / pDist) * 5.2;
            this.player.z += (pdz / pDist) * 5.2;
            if (!this.player.isDashing() && this.player.evolution !== EvolutionState.OCTAGON) {
              this.spawnPopup(this.player.x, 1.9, this.player.z, 'SUPERNOVA!', '#FF5533', 1.3, 0.95);
              this.damagePlayer(starHex, 2);
            }
          }
        }
        if (isPvp && coopActive && !this.remotePlayer.downed) {
          const rdx = this.remotePlayer.x - h.x;
          const rdz = this.remotePlayer.z - h.z;
          if (rdx * rdx + rdz * rdz <= blastSq && !this.remotePlayer.dashing) {
            this.damageRemotePlayer(starHex, 2);
          }
        }
      }

      if (res.imploded) {
        const impColor = COLORS.VIOLET;
        this.particles.spawnRing(h.x, 0.4, h.z, impColor, 0.8, 6.8, 0.48);
        this.particles.spawnBurst(h.x, 0.8, h.z, impColor, 24, 14, 1.15);
        this.floorRig.pushRipple(h.x, h.z, 1.35, impColor);
        this.audio.playExplosion(1.2);
        const idx = this.player.x - h.x;
        const idz = this.player.z - h.z;
        if (idx * idx + idz * idz < 17.6) {
          this.damagePlayer(impColor);
        }
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const edx = e.x - h.x;
          const edz = e.z - h.z;
          if (edx * edx + edz * edz < 20.0) {
            if (e.takeDamage(120)) {
              this.handleEnemyDeath(e);
              this.enemies.splice(ei, 1);
            }
          }
        }
      }

      // Recycle hazards that drift far behind the player in endless outer space
      const hdx = h.x - this.player.x;
      const hdz = h.z - this.player.z;
      if (!h.active || hdx * hdx + hdz * hdz > 68 * 68) {
        h.release();
        this.hazards.splice(i, 1);
      }
    }

    // Trigger "GRAVITY ESCAPE! +150" bonus when breaking free from inside a gravity ring with GRAV-VECTOR THRUSTERS
    if (
      prevInGravityWell &&
      !this.player.inGravityWell &&
      !this.player.downed &&
      prevGravityDepth > 0.08 &&
      this.player.gravityEscapeCooldown <= 0 &&
      (this.player.upgrades.grav_vector_thrusters || 0) > 0
    ) {
      this.player.gravityEscapeCooldown = 2.2;
      this.addScore(150);
      this.audio.playDash();
      this.particles.spawnRing(this.player.x, 0.55, this.player.z, 0x22d3ee, 0.65, 4.6, 0.34);
      this.particles.spawnBurst(this.player.x, 0.72, this.player.z, 0x67e8f9, 14, 10, 0.85);
      this.spawnPopup(this.player.x, 1.9, this.player.z, 'GRAVITY ESCAPE! +150', '#22D3EE', 1.18, 1.05);
    }
    this.player.wasInGravityWell = this.player.inGravityWell;

    // Update enemies (target nearest alive player using squared distance!)
    const enemyScale = this.isMobile ? 1.15 : 1.0;
    const pHitR = this.player.getHitboxRadius();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      let targetX = this.player.x;
      let targetZ = this.player.z;
      const dx1 = e.x - this.player.x;
      const dz1 = e.z - this.player.z;
      const d1Sq = this.player.downed ? Infinity : dx1 * dx1 + dz1 * dz1;
      if (coopActive && !this.remotePlayer.downed) {
        const dx2 = e.x - this.remotePlayer.x;
        const dz2 = e.z - this.remotePlayer.z;
        if (dx2 * dx2 + dz2 * dz2 < d1Sq) {
          targetX = this.remotePlayer.x;
          targetZ = this.remotePlayer.z;
        }
      }
      e.update(dt, targetX, targetZ, this.elapsedTime, this.projectiles);
      e.group.scale.multiplyScalar(enemyScale);

      // Recycle enemies left far behind in endless space
      const fdx = e.x - this.player.x;
      const fdz = e.z - this.player.z;
      if (fdx * fdx + fdz * fdz > 64 * 64) {
        e.release();
        this.enemies.splice(i, 1);
        continue;
      }

      const edx = e.x - this.player.x;
      const edz = e.z - this.player.z;
      const hitSum1 = e.radius + pHitR;
      if (!this.player.downed && edx * edx + edz * edz < hitSum1 * hitSum1) {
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
        const rdx2 = e.x - this.remotePlayer.x;
        const rdz2 = e.z - this.remotePlayer.z;
        const hitSum2 = e.radius + 0.65;
        if (rdx2 * rdx2 + rdz2 * rdz2 < hitSum2 * hitSum2) {
          this.damageRemotePlayer(e.colorHex);
        }
      }
    }

    // Update Boss
    if (this.boss.active) {
      this.boss.update(dt, this.player.x, this.player.z, this.projectiles);
      const bdx = this.boss.x - this.player.x;
      const bdz = this.boss.z - this.player.z;
      const bSum = this.boss.getActiveRadius() + pHitR - 0.6;
      if (bdx * bdx + bdz * bdz < bSum * bSum) {
        this.damagePlayer(COLORS.GOLD);
      }
    }

    // Octagon Overdrive continuous prismatic laser beam (P1 + optional P2, zero-GC)
    let beamCount = 0;
    if (this.player.beamActive && this.player.evolution === EvolutionState.OCTAGON) {
      _beamSource0.x = this.player.x;
      _beamSource0.z = this.player.z;
      _beamSource0.angle = this.player.aimAngle;
      beamCount++;
    }
    if (coopActive && this.remotePlayer.beamActive && this.remotePlayer.evolution === EvolutionState.OCTAGON) {
      const target = beamCount === 0 ? _beamSource0 : _beamSource1;
      target.x = this.remotePlayer.x;
      target.z = this.remotePlayer.z;
      target.angle = this.remotePlayer.aimAngle;
      beamCount++;
    }

    for (let bIdx = 0; bIdx < beamCount; bIdx++) {
      const bs = bIdx === 0 ? _beamSource0 : _beamSource1;
      const dirX = -Math.sin(bs.angle);
      const dirZ = -Math.cos(bs.angle);
      const beamHalfW = bIdx === 0 ? this.player.getBeamHalfWidth() : 1.45;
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
      if (this.boss.active) {
        const rx = this.boss.x - bs.x;
        const rz = this.boss.z - bs.z;
        const along = rx * dirX + rz * dirZ;
        if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + this.boss.getActiveRadius()) {
          const hitX = bs.x + dirX * along;
          const hitZ = bs.z + dirZ * along;
          this.handleBossHitResult(this.boss.takeDamageAt(hitX, hitZ, 240 * dt), hitX, hitZ);
        }
      }
      const pItems = this.projectiles.items;
      for (let i = 0; i < pItems.length; i++) {
        const p = pItems[i];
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
      // PVP Overdrive beam vs rival player
      if (isPvp && coopActive) {
        const beamOwnerIsP1 =
          bIdx === 0 && this.player.beamActive && this.player.evolution === EvolutionState.OCTAGON;
        if (beamOwnerIsP1 && !this.remotePlayer.downed) {
          const rx = this.remotePlayer.x - bs.x;
          const rz = this.remotePlayer.z - bs.z;
          const along = rx * dirX + rz * dirZ;
          if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + 0.92) {
            this.damageRemotePlayer(COLORS.CYAN, 2);
          }
        } else if (!beamOwnerIsP1 && !this.player.downed) {
          const rx = this.player.x - bs.x;
          const rz = this.player.z - bs.z;
          const along = rx * dirX + rz * dirZ;
          if (along > 0 && along < beamLen && Math.abs(rx * -dirZ + rz * dirX) < beamHalfW + pHitR) {
            this.damagePlayer(COLORS.CYAN, 2);
          }
        }
      }
    }

    // Update projectiles & collisions (squared distance, zero allocations)
    const pDirX = -Math.sin(this.player.aimAngle);
    const pDirZ = -Math.cos(this.player.aimAngle);
    const playerHitR = this.player.getHitboxRadius();
    const pItems = this.projectiles.items;

    for (let pi = 0; pi < pItems.length; pi++) {
      const p = pItems[pi];
      if (!p.active) continue;
      p.update(dt);
      if (!p.active) continue;
      const pdxC = p.x - this.player.x;
      const pdzC = p.z - this.player.z;
      if (pdxC * pdxC + pdzC * pdzC > 58 * 58) {
        p.deactivate();
        continue;
      }

      if (p.fromPlayer) {
        // PVP Deathmatch: swept segment-to-circle bullet-vs-rival absorb/reflect/damage rules
        if (isPvp && coopActive) {
          const prevPx = p.isShockwave ? p.x : p.x - p.vx * dt;
          const prevPz = p.isShockwave ? p.z : p.z - p.vz * dt;
          const isFlakShot = p.visualKind === 'sphere' && p.colorType === ShapeType.SQUARE;
          if (p.ownerId === 2 && !this.player.downed) {
            // Opponent (P2) bullet vs P1
            const dx = p.x - this.player.x;
            const dz = p.z - this.player.z;
            const distSq = dx * dx + dz * dz;
            const sweptSq = p.isShockwave
              ? distSq
              : distToSegmentSq(prevPx, prevPz, p.x, p.z, this.player.x, this.player.z);
            const shieldMaxR = 2.15 + p.radius;
            if (
              !p.isShockwave &&
              !p.reflected &&
              this.player.hasFrontalShield() &&
              sweptSq < shieldMaxR * shieldMaxR &&
              distSq > 0.55 * 0.55
            ) {
              const dot = (dx * pDirX + dz * pDirZ) / Math.max(0.01, Math.sqrt(distSq));
              if (dot > this.player.getShieldDotThreshold() && p.colorType === ShapeType.SQUARE) {
                this.bulletsAbsorbed++;
                this.handleColorAbsorb(7.0, '#FFB800');
                const spd = Math.max(24, Math.hypot(p.vx, p.vz) * 1.55);
                p.deactivate();
                this.projectiles.spawnPlayerShot({
                  x: this.player.x + pDirX * 1.9,
                  z: this.player.z + pDirZ * 1.9,
                  vx: pDirX * spd,
                  vz: pDirZ * spd,
                  colorType: ShapeType.SQUARE,
                  damage: 2,
                  radius: 0.56,
                  life: 2.0,
                  pierce: false,
                  isFlak: true,
                  isReflected: true,
                  ownerId: 1,
                });
                this.player.triggerShieldRipple(p.x, p.z, this.elapsedTime);
                this.particles.spawnRing(p.x, 0.6, p.z, COLORS.GOLD, 0.3, 1.8, 0.2);
                this.spawnPopup(p.x, 1.5, p.z, 'REFLECT 2x!', '#FFE066', 1.05, 0.78);
                continue;
              }
            }
            const hitR = playerHitR + p.radius + 0.1;
            if (sweptSq < hitR * hitR) {
              const matchCyan = p.colorType === ShapeType.TRIANGLE && this.player.form === ShapeType.TRIANGLE;
              const matchMag = p.colorType === ShapeType.CIRCLE && this.player.form === ShapeType.CIRCLE;
              const matchAmb = p.colorType === ShapeType.SQUARE && this.player.form === ShapeType.SQUARE;
              if (!isFlakShot && (matchCyan || matchMag || (matchAmb && !p.reflected))) {
                this.bulletsAbsorbed++;
                if (matchCyan) this.player.grantFireBoost();
                if (matchMag) this.player.resetDashCooldown();
                this.handleColorAbsorb(7.0, matchCyan ? '#00F0FF' : matchAmb ? '#FFB800' : '#FF4DA6');
                this.particles.spawnRing(p.x, 0.55, p.z, COLOR_HEX[p.colorType], 0.25, 1.5, 0.18);
                this.spawnPopup(
                  p.x,
                  1.45,
                  p.z,
                  'ABSORB! +SYNTH',
                  matchCyan ? '#00F0FF' : matchAmb ? '#FFB800' : '#FF4DA6',
                  0.92,
                  0.62,
                );
                p.deactivate();
                continue;
              } else if (!p.hitIds.has(-101)) {
                p.hitIds.add(-101);
                if (!p.isShockwave) p.deactivate();
                if (this.player.invulnTimer > 0.55) {
                  this.particles.spawnRing(p.x, 0.55, p.z, 0xe2e8f0, 0.25, 1.4, 0.16);
                  this.spawnPopup(this.player.x, 1.65, this.player.z, 'SHIELDED', '#E2E8F0', 0.85, 0.5);
                } else {
                  this.damagePlayer(COLOR_HEX[p.colorType], p.reflected ? 2 : 1);
                }
                if (!p.isShockwave) continue;
              }
            }
          } else if (p.ownerId === 1 && !this.remotePlayer.downed) {
            // Host (P1) bullet vs P2 (Rival)
            const dx2 = p.x - this.remotePlayer.x;
            const dz2 = p.z - this.remotePlayer.z;
            const distSq2 = dx2 * dx2 + dz2 * dz2;
            const sweptSq2 = p.isShockwave
              ? distSq2
              : distToSegmentSq(prevPx, prevPz, p.x, p.z, this.remotePlayer.x, this.remotePlayer.z);
            const rDirX = -Math.sin(this.remotePlayer.aimAngle);
            const rDirZ = -Math.cos(this.remotePlayer.aimAngle);
            const shieldMaxR2 = 2.05 + p.radius;
            if (
              !p.isShockwave &&
              !p.reflected &&
              this.remotePlayer.form === ShapeType.SQUARE &&
              p.colorType === ShapeType.SQUARE &&
              sweptSq2 < shieldMaxR2 * shieldMaxR2 &&
              distSq2 > 0.55 * 0.55
            ) {
              const dot2 = (dx2 * rDirX + dz2 * rDirZ) / Math.max(0.01, Math.sqrt(distSq2));
              if (dot2 > 0.25) {
                const spd = Math.max(24, Math.hypot(p.vx, p.vz) * 1.55);
                p.deactivate();
                this.projectiles.spawnPlayerShot({
                  x: this.remotePlayer.x + rDirX * 1.85,
                  z: this.remotePlayer.z + rDirZ * 1.85,
                  vx: rDirX * spd,
                  vz: rDirZ * spd,
                  colorType: ShapeType.SQUARE,
                  damage: 2,
                  radius: 0.56,
                  life: 2.0,
                  pierce: false,
                  isFlak: true,
                  isReflected: true,
                  ownerId: 2,
                });
                this.particles.spawnRing(p.x, 0.6, p.z, COLORS.GOLD, 0.3, 1.8, 0.2);
                this.spawnPopup(p.x, 1.5, p.z, 'REFLECT 2x!', '#FFE066', 1.05, 0.78);
                continue;
              }
            }
            const rSum2 = 0.95 + p.radius;
            if (sweptSq2 < rSum2 * rSum2) {
              const matchCyan = p.colorType === ShapeType.TRIANGLE && this.remotePlayer.form === ShapeType.TRIANGLE;
              const matchMag = p.colorType === ShapeType.CIRCLE && this.remotePlayer.form === ShapeType.CIRCLE;
              const matchAmb = p.colorType === ShapeType.SQUARE && this.remotePlayer.form === ShapeType.SQUARE;
              if (!isFlakShot && (matchCyan || matchMag || (matchAmb && !p.reflected))) {
                if (matchCyan) this.remotePlayer.fireBoostTimer = 2.4;
                if (matchMag) this.remotePlayer.dashCooldown = 0;
                this.remotePlayer.synthesis = Math.min(100, this.remotePlayer.synthesis + 7.0);
                this.particles.spawnRing(p.x, 0.55, p.z, COLOR_HEX[p.colorType], 0.25, 1.5, 0.18);
                this.spawnPopup(
                  p.x,
                  1.45,
                  p.z,
                  'ABSORB! +SYNTH',
                  matchCyan ? '#00F0FF' : matchAmb ? '#FFB800' : '#FF4DA6',
                  0.92,
                  0.62,
                );
                p.deactivate();
                continue;
              } else if (!p.hitIds.has(-102)) {
                p.hitIds.add(-102);
                if (!p.isShockwave) p.deactivate();
                if (this.remotePlayer.invulnTimer > 0.55) {
                  this.particles.spawnRing(p.x, 0.55, p.z, 0xe2e8f0, 0.25, 1.4, 0.16);
                  this.spawnPopup(this.remotePlayer.x, 1.65, this.remotePlayer.z, 'SHIELDED', '#E2E8F0', 0.85, 0.5);
                } else {
                  this.damageRemotePlayer(COLOR_HEX[p.colorType], p.reflected ? 2 : 1);
                }
                if (!p.isShockwave) continue;
              }
            }
          }
        }

        for (let i = this.enemies.length - 1; i >= 0; i--) {
          const e = this.enemies[i];
          if (p.hitIds.has(e.id)) continue;
          const dx = p.x - e.x;
          const dz = p.z - e.z;
          const rSum = p.radius + e.radius;
          if (dx * dx + dz * dz < rSum * rSum) {
            p.hitIds.add(e.id);
            const killed = e.takeDamage(p.damage);
            if (p.reflected && this.player.upgrades.prismatic_aegis > 0) {
              this.spawnShard(p.x, p.z, COLORS.GOLD, 8);
              this.triggerImpactFlash(p.x, p.z, COLORS.GOLD, 12);
            }
            this.particles.spawnTrail(p.x, 0.65, p.z, p.reflected ? COLORS.GOLD : e.colorHex, p.reflected ? 0.9 : 0.55, 0.16);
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

        if (p.active && this.boss.active && !p.hitIds.has(-999)) {
          const bdx = p.x - this.boss.x;
          const bdz = p.z - this.boss.z;
          const bSum = p.radius + this.boss.getActiveRadius();
          if (bdx * bdx + bdz * bdz < bSum * bSum) {
            p.hitIds.add(-999);
            if (p.reflected && this.player.upgrades.prismatic_aegis > 0) {
              this.spawnShard(p.x, p.z, COLORS.GOLD, 8);
              this.triggerImpactFlash(p.x, p.z, COLORS.GOLD, 14);
            }
            this.handleBossHitResult(this.boss.takeDamageAt(p.x, p.z, p.damage, p.colorType), p.x, p.z);
            if (!p.pierce) p.deactivate();
          }
        }

        // Player shots can chip & shatter drifting Asteroids and Meteors
        if (p.active) {
          for (let hi = this.hazards.length - 1; hi >= 0; hi--) {
            const h = this.hazards[hi];
            if (!h.isRockHazard() || !h.active) continue;
            const mdx = p.x - h.x;
            const mdz = p.z - h.z;
            const mSum = p.radius + h.radius;
            if (mdx * mdx + mdz * mdz < mSum * mSum) {
              const isAst = h.kind === HazardKind.ASTEROID;
              this.particles.spawnTrail(p.x, 0.82, p.z, isAst ? 0x8a92a0 : 0xff7722, 0.65, 0.16);
              if (h.takeDamage(p.damage)) {
                this.particles.spawnBurst(h.x, 0.95, h.z, isAst ? 0x777d88 : 0xd85818, isAst ? 26 : 18, 13, isAst ? 1.15 : 0.95);
                this.particles.spawnRing(h.x, 0.4, h.z, isAst ? 0x99aabb : 0xff6a1a, 0.4, isAst ? 3.9 : 3.0, 0.34);
                this.audio.playExplosion(isAst ? 1.05 : 0.85);
                this.triggerImpactFlash(h.x, h.z, isAst ? 0xaabbcc : COLORS.AMBER, 11);
                this.addScore(isAst ? 110 : 65);
                this.hazards.splice(hi, 1);
              }
              if (!p.pierce) {
                p.deactivate();
                break;
              }
            }
          }
        }
      } else {
        // Enemy bullet vs P1 shield / hull / near-miss graze (squared distance)
        if (!this.player.downed) {
          const dx = p.x - this.player.x;
          const dz = p.z - this.player.z;
          const distSq = dx * dx + dz * dz;

          const aegisStacks = this.player.upgrades.prismatic_aegis;
          const shieldMaxR = 2.15 * (1 + aegisStacks * 0.3) + p.radius;
          if (this.player.hasFrontalShield() && distSq < shieldMaxR * shieldMaxR && distSq > 0.65 * 0.65) {
            const dot = (dx * pDirX + dz * pDirZ) / Math.sqrt(distSq);
            if (dot > this.player.getShieldDotThreshold()) {
              if (p.colorType === ShapeType.SQUARE) {
                this.bulletsAbsorbed++;
                this.addScore(45);
                this.handleColorAbsorb(5.5, '#FFB800');
                const speed = Math.sqrt(p.vx * p.vx + p.vz * p.vz) * 1.45;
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
                this.spawnPopup(p.x, 1.5, p.z, 'REFLECT x2!', '#FFE066', 1.0, 0.78);
                continue;
              } else if (!p.fromBoss) {
                this.player.triggerShieldRipple(p.x, p.z, this.elapsedTime);
                this.particles.spawnTrail(p.x, 0.6, p.z, COLORS.AMBER, 0.65, 0.16);
                p.deactivate();
                continue;
              }
            }
          }

          const hitR = playerHitR + p.radius;
          if (distSq < hitR * hitR) {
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
              this.particles.spawnRing(p.x, 0.55, p.z, COLOR_HEX[p.colorType], 0.25, 1.5, 0.18);
              const popColor = p.colorType === ShapeType.TRIANGLE ? '#00F0FF' : p.colorType === ShapeType.SQUARE ? '#FFB800' : '#FF4DA6';
              if (matchingCyan) {
                this.player.grantFireBoost();
                this.handleColorAbsorb(6.0, popColor);
              } else if (matchingMagenta) {
                this.player.resetDashCooldown();
                this.handleColorAbsorb(6.0, popColor);
              } else if (matchingAmber) {
                this.handleColorAbsorb(5.5, popColor);
              } else {
                this.audio.playAbsorb(false);
              }
              p.deactivate();
              continue;
            } else {
              p.deactivate();
              this.damagePlayer(COLOR_HEX[p.colorType]);
              continue;
            }
          } else if (!p.grazed) {
            // Near-miss GRAZE risk-reward detection for non-matching bullets!
            const grazeR = hitR + 1.55;
            if (distSq < grazeR * grazeR) {
              const matchesForm =
                this.player.evolution === EvolutionState.OCTAGON ||
                (p.colorType === ShapeType.TRIANGLE &&
                  (this.player.form === ShapeType.TRIANGLE || this.player.evolution === EvolutionState.PENTAGON)) ||
                (p.colorType === ShapeType.CIRCLE &&
                  this.player.evolution === EvolutionState.BASE &&
                  this.player.form === ShapeType.CIRCLE) ||
                (p.colorType === ShapeType.SQUARE &&
                  (this.player.form === ShapeType.SQUARE || this.player.evolution === EvolutionState.PENTAGON));
              if (!matchesForm) {
                p.grazed = true;
                this.grazeCount++;
                this.grazeCombo++;
                this.grazeComboTimer = 3.5;
                this.audio.playGraze(this.grazeCombo);
                this.particles.spawnTrail(
                  (p.x + this.player.x) * 0.5,
                  0.68,
                  (p.z + this.player.z) * 0.5,
                  0xffffff,
                  0.68,
                  0.18,
                );
                const siphonMult = 1 + this.player.upgrades.chromatic_siphon * 0.35;
                const grazeSynth = (2.0 + this.player.upgrades.graze_converter * 2.0) * siphonMult;
                this.player.addSynthesis(grazeSynth, this.particles, this.audio, this.onPlayerEvolve);
                this.addScore(50);
                this.spawnPopup(
                  (p.x + this.player.x) * 0.5,
                  1.55,
                  (p.z + this.player.z) * 0.5,
                  'GRAZE!',
                  '#F8FAFC',
                  0.86,
                  0.65,
                );
              }
            }
          }
        }

        // Enemy bullet vs P2 (Co-Op Host squared-distance check)
        if (coopActive && !this.remotePlayer.downed) {
          const dx2 = p.x - this.remotePlayer.x;
          const dz2 = p.z - this.remotePlayer.z;
          const rSum2 = 0.6 + p.radius;
          if (dx2 * dx2 + dz2 * dz2 < rSum2 * rSum2) {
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

    // Update Lingering Resonance Nova damage rings
    for (let i = 0; i < this.lingeringRings.length; i++) {
      const r = this.lingeringRings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const fade = 1 - r.life / r.maxLife;
      r.mat.opacity = 0.25 + fade * 0.35 + Math.sin(r.life * 18) * 0.08;
      r.tickTimer -= dt;
      if (r.tickTimer <= 0) {
        r.tickTimer = 0.35;
        const rSq = r.radius * r.radius;
        for (let ei = this.enemies.length - 1; ei >= 0; ei--) {
          const e = this.enemies[ei];
          const dx = e.x - r.x;
          const dz = e.z - r.z;
          if (dx * dx + dz * dz < rSq) {
            if (e.takeDamage(r.damage)) {
              this.handleEnemyDeath(e);
              this.enemies.splice(ei, 1);
            }
          }
        }
        if (this.boss.active) {
          const bdx = this.boss.x - r.x;
          const bdz = this.boss.z - r.z;
          const sum = r.radius + this.boss.getActiveRadius();
          if (bdx * bdx + bdz * bdz < sum * sum) {
            this.handleBossHitResult(this.boss.takeDamageAt(r.x, r.z, r.damage * 0.65), r.x, r.z);
          }
        }
      }
    }

    // Update Pre-allocated Shards (zero allocation, squared distance targeting)
    const shardItems = this.shardPool.items;
    for (let i = 0; i < shardItems.length; i++) {
      const s = shardItems[i];
      if (!s.active) continue;
      let targetX = this.player.x;
      let targetZ = this.player.z;
      if (coopActive && !this.remotePlayer.downed) {
        const dx1 = s.x - this.player.x;
        const dz1 = s.z - this.player.z;
        const dx2 = s.x - this.remotePlayer.x;
        const dz2 = s.z - this.remotePlayer.z;
        if (dx2 * dx2 + dz2 * dz2 < dx1 * dx1 + dz1 * dz1) {
          targetX = this.remotePlayer.x;
          targetZ = this.remotePlayer.z;
        }
      }
      if (this.shardPool.updateItem(s, dt, targetX, targetZ, 1.0, 1.0)) {
        this.audio.playAbsorb(false);
        this.addScore(50);
        this.player.addSynthesis(s.value, this.particles, this.audio, this.onPlayerEvolve);
        this.particles.spawnRing(s.x, 0.4, s.z, COLORS.GOLD, 0.2, 1.4, 0.2);
      }
    }
  }

  private updateClientGameplay(dt: number): void {
    // Client moves locally with zero input lag, sends input packets to Host
    const { mx, mz } = this.getMoveVector();
    const firing = this.resolveAimAndFire();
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

    // Build debris gravity wells & apply smooth local gravity pull on client in PVP
    _debrisWells.length = 0;
    this.player.inGravityWell = false;
    this.player.gravityWellDepth = 0;
    for (let i = 0; i < this.hazards.length; i++) {
      const h = this.hazards[i];
      if (!h.isLive) continue;
      if (h.kind === HazardKind.BLACK_HOLE || h.kind === HazardKind.BIG_STAR) {
        _debrisWells.push({
          x: h.x,
          z: h.z,
          pullRadius: h.pullRadius * 1.12,
          coreRadius: h.coreRadius,
          isBlackHole: h.kind === HazardKind.BLACK_HOLE,
        });
        if (!this.player.downed && this.mode === GameMode.PVP && !this.pvpMatchComplete) {
          const dx = h.x - this.player.x;
          const dz = h.z - this.player.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < h.pullRadius * h.pullRadius && dSq > 0.04) {
            const dist = Math.sqrt(dSq);
            const depth = Math.max(0, Math.min(1, (h.pullRadius - dist) / Math.max(0.1, h.pullRadius - h.coreRadius)));
            const pullAccel = (h.kind === HazardKind.BLACK_HOLE ? 16.0 : 17.5) * (0.28 + 1.55 * depth * depth);
            this.player.applyGravityPull((dx / dist) * pullAccel, (dz / dist) * pullAccel, dt);
            this.player.inGravityWell = true;
            this.player.gravityWellDepth = Math.max(this.player.gravityWellDepth, depth);
          }
        }
      }
    }

    // Send input packet (~40 Hz + immediate flush on fire/form/toggle changes)
    const isFiring = firing && !this.player.downed;
    const isDashing = this.player.isDashing();
    const inputSig = `${isFiring ? 1 : 0}|${this.player.form}|${this.autoAim ? 1 : 0}|${this.autoFire ? 1 : 0}|${isDashing ? 1 : 0}`;
    const changed = inputSig !== this.lastSentInputSig;
    this.netSendTimer -= dt;
    if ((changed || this.netSendTimer <= 0) && this.net.isConnected()) {
      this.netSendTimer = 0.025;
      this.lastSentInputSig = inputSig;
      const pkt: ClientInputPacket = {
        t: 'in',
        x: Number(this.player.x.toFixed(2)),
        z: Number(this.player.z.toFixed(2)),
        a: Number(this.player.aimAngle.toFixed(3)),
        f: this.player.form,
        fi: isFiring,
        d: isDashing,
        r: false,
        aa: this.autoAim,
        af: this.autoFire,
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
      mu: Math.floor(this.getEffectiveMultiplier()),
      wv: this.wave,
      wvp: Number(Math.min(1, this.waveTimer / WAVE_DURATION).toFixed(3)),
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
        mhp: this.player.maxHp,
        dw: this.player.downed,
        rt: Number(this.player.reviveTimer.toFixed(1)),
        bm: this.player.beamActive,
      },
      p2: {
        hp: this.remotePlayer.hp,
        mhp: this.remotePlayer.maxHp,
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
        .slice(0, 140)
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
          o: p.ownerId,
          rf: p.reflected,
          fl: p.visualKind === 'sphere' && p.colorType === ShapeType.SQUARE,
        })),
      sh: this.shardPool.items
        .filter((s) => s.active)
        .slice(0, 20)
        .map((s) => ({
          x: Number(s.x.toFixed(2)),
          z: Number(s.z.toFixed(2)),
          c: s.colorHex,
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
        r: Number(h.radius.toFixed(2)),
        v: h.variant,
      })),
      bo: this.boss.active
        ? {
            bk: this.boss.kind,
            bi: this.boss.bossId,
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
            mhps: this.boss.modulesHp.map((hp) => Math.round(hp)),
            mmax: this.boss.modulesMax,
          }
        : null,
      md: this.mode,
      pvpLob: this.pvpInLobby,
      pvpD: this.pvpDurationSec,
      pvpT: Number(this.pvpTimeLeft.toFixed(1)),
      p1K: this.pvpP1Kills,
      p2K: this.pvpP2Kills,
      p1Iv: Number(this.player.invulnTimer.toFixed(2)),
      p2Iv: Number(this.remotePlayer.invulnTimer.toFixed(2)),
      p2Sy: Number(this.remotePlayer.synthesis.toFixed(1)),
      pvpW: this.pvpWinner,
      pvpDone: this.pvpMatchComplete,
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
      if (packet.aa !== undefined) this.remotePlayer.autoAim = packet.aa;
      if (packet.af !== undefined) this.remotePlayer.autoFire = packet.af;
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
        this.triggerImpactFlash(packet.x, packet.z, packet.c ?? COLORS.CYAN, 12);
      } else if (packet.kind === 'sfx_evo') {
        this.audio.playEvolution((packet.v ?? 0) > 0.5);
      } else if (packet.kind === 'upgrade_offer' && this.netRole === NetRole.CLIENT && packet.cards) {
        this.upgradeOpen = true;
        this.localUpgradePicked = false;
        this.remoteUpgradePicked = false;
        this.upgradeChoices = packet.cards.map((id) => UPGRADE_MAP[id]).filter(Boolean);
        this.audio.playUpgradeOpen();
        this.audio.setBeamActive(false);
        this.emitHud(true);
      } else if (packet.kind === 'upgrade_pick' && this.netRole === NetRole.HOST) {
        this.remoteUpgradePicked = true;
        if (packet.upgradeId === 'hull_reinforcement') {
          this.remotePlayer.maxHp += 1;
          this.remotePlayer.hp = Math.min(this.remotePlayer.maxHp, this.remotePlayer.hp + 1);
        }
        if (this.upgradeOpen && this.localUpgradePicked) {
          this.finishUpgradePhase();
        }
      } else if (packet.kind === 'upgrade_resume' && this.netRole === NetRole.CLIENT) {
        this.upgradeOpen = false;
        this.localUpgradePicked = false;
        this.upgradeChoices = [];
        this.emitHud(true);
      } else if (packet.kind === 'pvp_config' && this.netRole === NetRole.CLIENT) {
        this.mode = packet.mode === 'pvp' ? GameMode.PVP : GameMode.CAMPAIGN;
        if (packet.dur === 60 || packet.dur === 120) {
          this.pvpDurationSec = packet.dur;
          this.pvpTimeLeft = packet.dur;
        }
        if (this.mode === GameMode.PVP) {
          this.pvpInLobby = true;
          this.phase = GamePhase.MENU;
        } else if (this.phase === GamePhase.MENU) {
          this.startClientGame();
        }
        this.emitHud(true);
      } else if (packet.kind === 'pvp_start' && this.netRole === NetRole.CLIENT) {
        if (packet.dur === 60 || packet.dur === 120) {
          this.pvpDurationSec = packet.dur;
          this.pvpTimeLeft = packet.dur;
        }
        this.startClientPvpMatch();
      } else if (packet.kind === 'pvp_rematch' && this.netRole === NetRole.HOST) {
        this.startPvpMatch();
      } else if (packet.kind === 'pvp_hit' && packet.x !== undefined && packet.z !== undefined) {
        const hitColor = packet.c ?? COLORS.DANGER;
        this.audio.playDamage();
        this.shakeStrength = Math.max(this.shakeStrength, 0.35);
        this.particles.spawnBurst(packet.x, 0.9, packet.z, hitColor, 16, 10, 0.9);
        this.particles.spawnRing(packet.x, 0.45, packet.z, hitColor, 0.4, 3.2, 0.25);
        this.spawnPopup(packet.x, 1.8, packet.z, `-${packet.v ?? 1}`, '#FFE066', 1.15, 0.72);
      } else if (packet.kind === 'wreckage' && packet.x !== undefined && packet.z !== undefined) {
        this.particles.spawnWreckage(
          packet.x,
          0.9,
          packet.z,
          packet.c ?? 0x3f3f46,
          packet.cnt ?? 8,
          packet.v ?? 7.5,
          packet.sc ?? 1.0,
        );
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
    if (st.wvp !== undefined) this.waveTimer = st.wvp * WAVE_DURATION;
    this.survivalTime = st.sv;
    this.bulletsAbsorbed = st.ab;
    this.enemiesDefeated = st.ed;
    this.bossTimer = st.bt;
    this.bannerText = st.bn;
    this.bannerColor = st.bc;
    this.bannerTimer = st.ba > 0.05 ? 0.5 : 0;

    if (st.md === 'pvp') {
      const wasPvp = this.mode === GameMode.PVP;
      this.mode = GameMode.PVP;
      if (st.pvpLob !== undefined) this.pvpInLobby = st.pvpLob;
      if (st.pvpD === 60 || st.pvpD === 120) this.pvpDurationSec = st.pvpD;
      if (st.pvpT !== undefined) this.pvpTimeLeft = st.pvpT;
      if (st.p1K !== undefined) this.pvpP1Kills = st.p1K;
      if (st.p2K !== undefined) this.pvpP2Kills = st.p2K;
      if (st.pvpW !== undefined) this.pvpWinner = st.pvpW;
      if (st.pvpDone !== undefined) this.pvpMatchComplete = st.pvpDone;
      // Authoritative state sync so P2 always leaves Co-Op/Wave 1 and enters PVP cleanly
      if (this.pvpInLobby) {
        if (this.phase !== GamePhase.MENU) {
          this.phase = GamePhase.MENU;
          this.clearEntities();
        }
      } else if ((!wasPvp || this.phase !== GamePhase.PLAYING) && !this.pvpMatchComplete) {
        this.startClientPvpMatch();
      }
      if (st.p2Iv !== undefined && st.p2Iv > 0.5 && this.player.invulnTimer < st.p2Iv - 0.3) {
        this.player.invulnTimer = st.p2Iv;
      }
      if (st.p1Iv !== undefined) this.remotePlayer.invulnTimer = st.p1Iv;
      if (st.p2.dw && !this.player.downed) {
        this.player.downed = true;
      } else if (!st.p2.dw && this.player.downed) {
        // Respawn snap from host
        this.player.downed = false;
        const ang = Math.random() * Math.PI * 2;
        this.player.x = st.p1.x + Math.cos(ang) * 18;
        this.player.z = st.p1.z + Math.sin(ang) * 18;
        this.player.invulnTimer = PVP_SPAWN_INVULN;
      }
    } else if (st.md === 'campaign' && this.phase === GamePhase.MENU) {
      this.mode = GameMode.CAMPAIGN;
      this.startClientGame();
    }

    if (st.ph === 'gameover' && this.phase !== GamePhase.GAMEOVER && this.mode !== GameMode.PVP) {
      this.phase = GamePhase.GAMEOVER;
      this.audio.setBeamActive(false);
    }

    // Team Synthesis & dual Octagon Overdrive sync (Campaign Co-Op only)
    if (this.mode !== GameMode.PVP) {
      this.player.applyTeamEvolution(st.sy, st.ev, st.ov);
      this.remotePlayer.evolution = st.ev;
    } else {
      this.remotePlayer.evolution = EvolutionState.BASE;
      if (st.p2Sy !== undefined) {
        this.player.synthesis = st.p2Sy;
      }
    }

    // P1 remote mirror
    this.remotePlayer.setVisible(true);
    this.remotePlayer.targetX = st.p1.x;
    this.remotePlayer.targetZ = st.p1.z;
    this.remotePlayer.targetAim = st.p1.a;
    this.remotePlayer.form = st.p1.f;
    this.remotePlayer.hp = st.p1.hp;
    if (st.p1.mhp !== undefined) this.remotePlayer.maxHp = st.p1.mhp;
    this.remotePlayer.downed = st.p1.dw;
    this.remotePlayer.reviveTimer = st.p1.rt;
    this.remotePlayer.beamActive = st.p1.bm;

    // P2 authoritative HP/downed state
    this.player.hp = st.p2.hp;
    if (st.p2.mhp !== undefined) this.player.maxHp = st.p2.mhp;
    this.player.downed = st.p2.dw;
    this.player.reviveTimer = st.p2.rt;
    if (st.p2.fb) this.player.grantFireBoost();

    // Sync Enemies cleanly by ID using pre-allocated EnemyPool
    const seenIds = new Set<number>();
    const eScale = this.isMobile ? 1.15 : 1.0;
    for (const sn of st.en) {
      seenIds.add(sn.id);
      let e = this.clientEnemyMap.get(sn.id);
      if (!e) {
        const acquired = this.enemyPool.acquire(sn.k, sn.x, sn.z, 1);
        if (!acquired) continue;
        e = acquired;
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
        e.release();
        this.clientEnemyMap.delete(id);
      }
    });

    // Sync Projectiles snapshot (instanced!)
    this.projectiles.clear();
    for (const bp of st.pr) {
      if (bp.w) {
        const sw = this.projectiles.spawnCircleShockwave(bp.x, bp.z, 0, Math.max(2, bp.r), bp.o ?? 1);
        if (sw) {
          sw.radius = bp.r;
          sw.scaleX = bp.r;
          sw.scaleY = bp.r;
          sw.scaleZ = bp.r;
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
          life: 0.8,
          pierce: false,
          isFlak: !!bp.fl || bp.c === ShapeType.SQUARE,
          isReflected: !!bp.rf,
          ownerId: bp.o ?? 1,
        });
      } else {
        this.projectiles.spawnEnemyShot(bp.x, bp.z, bp.vx, bp.vz, bp.c, bp.b, bp.r);
      }
    }

    // Sync Shards using instanced ShardPool
    this.shardPool.clear();
    for (const sh of st.sh) {
      this.shardPool.spawn(sh.x, sh.z, sh.c, 0);
    }

    // Sync Hazards using pre-allocated HazardPool (zero scene.add/remove!)
    for (let i = 0; i < this.hazards.length; i++) this.hazards[i].release();
    this.hazards.length = 0;
    for (const hz of st.hz) {
      const hObj = this.hazardPool.acquire(hz.k, {
        colorType: hz.c,
        x: hz.x,
        z: hz.z,
        radius: hz.r,
        variant: hz.v,
      });
      if (hObj) {
        hObj.syncClientSnapshot(hz.x, hz.z, hz.live, hz.tm, hz.r, hz.v);
        this.hazards.push(hObj);
      }
    }

    // Sync reusable Boss
    if (st.bo) {
      const bKind =
        st.bo.bk === BossKind.ASPHODEL_LEVIATHAN
          ? BossKind.ASPHODEL_LEVIATHAN
          : BossKind.RING_DREADNOUGHT;
      this.boss.applyNetworkState(
        bKind,
        st.bo.x,
        st.bo.z,
        st.bo.ch,
        st.bo.cm,
        st.bo.mhps ?? [],
        st.bo.mmax ?? 1,
        st.bo.bi,
      );
    } else if (this.boss.active) {
      this.boss.hide();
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
    if (evo === EvolutionState.OCTAGON) {
      this.spawnPopup(this.player.x, 2.2, this.player.z, 'OVERDRIVE!', '#FFE066', 1.45, 1.15);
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

  private handleBossHitResult(
    res: { destroyedRing: number | null; destroyedModuleLabel?: string | null; defeated: boolean },
    hitX?: number,
    hitZ?: number,
  ): void {
    if (!this.boss.active && !res.defeated) return;
    const fx = hitX ?? this.boss.x;
    const fz = hitZ ?? this.boss.z;
    if (res.destroyedRing !== null && !res.defeated) {
      this.hitStopTimer = 0.030;
      this.triggerDirectionalShake(fx, fz, 0.95);
      this.audio.playExplosion(1.45);
      this.particles.spawnBurst(fx, 1.8, fz, res.destroyedRing, 28, 15, 1.25);
      this.particles.spawnRing(fx, 0.5, fz, res.destroyedRing, 0.9, 7.8, 0.52);
      this.spawnShipWreckage(fx, 1.6, fz, 0x27272a, 9, 9.5, 1.15);
      this.floorRig.pushRipple(fx, fz, 1.5, res.destroyedRing);
      this.triggerImpactFlash(fx, fz, res.destroyedRing, 22);
      this.spawnPopup(
        fx,
        2.5,
        fz,
        res.destroyedModuleLabel ?? 'MODULE DOWN!',
        '#FFE066',
        1.28,
        0.95,
      );
      this.addScore(800);
      for (let i = 0; i < 2; i++) {
        this.spawnShard(fx + (Math.random() - 0.5) * 2.4, fz + (Math.random() - 0.5) * 2.4, res.destroyedRing, 12);
      }
    }

    if (res.defeated) {
      const defeatedName = this.boss.getBossName();
      this.hitStopTimer = 0.045;
      this.triggerDirectionalShake(this.boss.x, this.boss.z, 1.2);
      this.audio.playExplosion(1.9);
      this.particles.spawnBurst(this.boss.x, 2.0, this.boss.z, COLORS.GOLD, 42, 18, 1.5);
      this.particles.spawnRing(this.boss.x, 0.6, this.boss.z, COLORS.GOLD, 1.2, 12.5, 0.72);
      this.spawnShipWreckage(this.boss.x, 1.8, this.boss.z, 0x991b1b, 12, 12.5, 1.55);
      this.floorRig.pushRipple(this.boss.x, this.boss.z, 1.9, COLORS.GOLD);
      this.addScore(4500);
      this.showBanner(`${defeatedName} DEFEATED`, '#FFE066', 3.0);
      this.boss.hide();
      this.bossTimer = 60;
      if (!this.upgradeOpen) {
        this.openUpgradeSelection(true);
      } else {
        this.wave++;
      }
    }
  }

  private updateAimRaycast(): void {
    _ndc.set(this.pointerX, this.pointerY);
    _raycaster.setFromCamera(_ndc, this.camera);
    if (_raycaster.ray.intersectPlane(_groundPlane, _intersectPt)) {
      this.aimWorldX = _intersectPt.x;
      this.aimWorldZ = _intersectPt.z;
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    // Pause deltaTime accumulation while tab is hidden (prevents huge jumps on return)
    if (this.isTabHidden) {
      this.lastFrameTime = performance.now();
      this.frameId = requestAnimationFrame(this.tick);
      return;
    }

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
      // Smooth slow-mo transition for between-wave upgrade cards!
      const targetTimeScale = this.upgradeOpen ? 0.06 : 1.0;
      this.timeScale += (targetTimeScale - this.timeScale) * Math.min(1, dt * 8.5);
      const simDt = dt * this.timeScale;

      this.player.diegetic.reticle.visible = !this.touchUi && !this.upgradeOpen;
      if (this.hitStopTimer > 0) {
        this.hitStopTimer -= dt;
      } else if (this.netRole === NetRole.CLIENT) {
        this.updateClientGameplay(simDt);
      } else {
        this.updateHostOrSoloGameplay(simDt);
        if (this.netRole === NetRole.HOST && this.net.isConnected()) {
          this.netSendTimer -= dt;
          if (this.netSendTimer <= 0) {
            this.netSendTimer = this.mode === GameMode.PVP ? 0.035 : 0.042; // ~28 Hz PVP / ~24 Hz Co-Op
            this.broadcastHostSnapshot();
          }
        }
      }
      this.particles.update(simDt, _debrisWells);
      this.floorRig.update(this.elapsedTime, this.player.getAccentColor(), this.camFollowX, this.camFollowZ);

      // Animate pooled blinding white-gold expanding Supernova shockwave sphere
      if (this.supernovaTimer > 0) {
        this.supernovaTimer = Math.max(0, this.supernovaTimer - dt);
        const progress = 1 - this.supernovaTimer / this.supernovaDuration;
        const eased = 1 - Math.pow(1 - progress, 2.6);
        this.supernovaSphere.scale.setScalar(1.2 + eased * this.supernovaMaxRadius);
        this.supernovaMat.opacity = Math.pow(1 - progress, 1.65) * 0.95;
        if (this.supernovaTimer <= 0) {
          this.supernovaSphere.visible = false;
        }
      }

      // Endless Deep Space Player-Following Camera (zero arena boundary clamping!)
      this.shakeStrength = Math.max(0, this.shakeStrength - dt * this.shakeDecayRate);
      if (this.shakeStrength <= 0.01) this.shakeDecayRate = 2.8;
      this.shakeDirX *= Math.pow(0.02, dt);
      this.shakeDirZ *= Math.pow(0.02, dt);
      const sx = (Math.random() - 0.5) * this.shakeStrength * 1.25 + this.shakeDirX;
      const sz = (Math.random() - 0.5) * this.shakeStrength * 1.25 + this.shakeDirZ;

      const damp = 1 - Math.exp(-8 * dt);
      this.camFollowX += (this.player.x - this.camFollowX) * damp;
      this.camFollowZ += (this.player.z - this.camFollowZ) * damp;

      const targetZoom = this.player.isDashing()
        ? 1.8
        : this.player.evolution === EvolutionState.OCTAGON
          ? -2.2
          : 0;
      this.dashZoom += (targetZoom - this.dashZoom) * (1 - Math.exp(-6 * dt));
      const camHeight = this.baseCamY + this.dashZoom;

      this.camera.position.set(
        this.camFollowX + sx * 0.4,
        camHeight,
        this.camFollowZ + this.baseCamZ + sz * 0.25,
      );
      this.camera.lookAt(this.camFollowX + sx, 0, this.camFollowZ + sz);
    } else {
      this.particles.update(dt * 0.25, _debrisWells);
      this.floorRig.update(this.elapsedTime, this.player.getAccentColor(), this.camFollowX, this.camFollowZ);
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
    }

    this.audio.updateMusicState(
      Math.floor(this.getEffectiveMultiplier()),
      this.player.evolution === EvolutionState.OCTAGON,
      dt,
    );

    // Update strict 3-PointLight budget: Boss/Overdrive light + Shared Impact Flash light
    if (this.boss.active) {
      this.bossOverdriveLight.position.set(this.boss.x, 3.6, this.boss.z);
      const aliveMods = this.boss.getAliveModuleCount();
      this.bossOverdriveLight.color.setHex(
        aliveMods === 0 ? COLORS.GOLD : this.boss.getPrimaryColor(),
      );
      this.bossOverdriveLight.intensity = 3.2 + Math.sin(this.elapsedTime * 5) * 0.55;
    } else if (this.player.evolution === EvolutionState.OCTAGON) {
      this.bossOverdriveLight.position.set(this.player.x, 2.8, this.player.z);
      this.bossOverdriveLight.color.setHex(COLORS.GOLD);
      this.bossOverdriveLight.intensity = 8.5 + Math.sin(this.elapsedTime * 12) * 2.0;
    } else {
      this.bossOverdriveLight.intensity = 0;
    }
    if (this.impactFlashIntensity > 0.05) {
      this.impactFlashIntensity = Math.max(0, this.impactFlashIntensity - dt * 52);
      this.impactFlashLight.intensity = this.impactFlashIntensity;
    } else if (this.impactFlashLight.intensity !== 0) {
      this.impactFlashLight.intensity = 0;
    }

    // Flush instanced GPU buffers ONCE per frame (6 draw calls for all 300 bullets, 1 for all 80 shards!)
    this.projectiles.syncInstances(this.isMobile ? 1.15 : 1.0);
    this.shardPool.syncInstances(this.elapsedTime);

    if (this.vignettePass) {
      this.vignettePass.uniforms.uAberration.value = 0.001 + this.shakeStrength * 0.009;
    }

    if (this.isSoftwareGl || !this.composer) {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
    }

    // Draw crisp zero-GC floating combat popups on 2D canvas overlay
    this.renderPopups(dt);

    this.hudEmitTimer -= dt;
    if (this.hudEmitTimer <= 0) {
      this.hudEmitTimer = 0.083; // Throttled to ~12 Hz & dirty-checked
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

  private renderPopups(dt: number): void {
    const ctx = this.popupCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.popupWidth, this.popupHeight);
    let any = false;
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      any = true;
      const t = p.life / p.maxLife;
      const wy = p.wy + t * 2.2;
      _projVec.set(p.wx, wy, p.wz);
      _projVec.project(this.camera);
      if (_projVec.z > 1) continue;
      const sx = (_projVec.x * 0.5 + 0.5) * this.popupWidth;
      const sy = (-_projVec.y * 0.5 + 0.5) * this.popupHeight;
      const alpha = t < 0.2 ? t / 0.2 : Math.max(0, 1 - (t - 0.2) / 0.8);
      const pop = t < 0.14 ? 0.7 + (t / 0.14) * 0.45 : 1.05;
      const fontSize = Math.round((this.isMobile ? 12 : 14) * p.scale * pop);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(6, 6, 12, 0.88)';
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 10;
      ctx.strokeText(p.text, sx, sy);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, sx, sy);
      ctx.restore();
    }
    void any;
  }

  private emitHud(force = false): void {
    const mult = Math.floor(this.getEffectiveMultiplier());
    const dashRatio = Number((this.player.dashCooldown / Math.max(0.1, this.player.dashCooldownMax)).toFixed(2));
    const bannerAlpha = Math.min(1, Number((this.bannerTimer * 1.6).toFixed(2)));
    const toastAlpha = Math.min(1, Number((this.toastTimer * 1.4).toFixed(2)));
    const synthInt = Math.round(this.player.synthesis);
    const waveProgress = Math.max(0, Math.min(1, this.waveTimer / WAVE_DURATION));
    const bossActive = this.boss.active;
    const bossSig = bossActive
      ? `${this.boss.kind}_${Math.floor(this.boss.coreHp)}_${this.boss.modulesHp.map((h) => Math.floor(h)).join(',')}`
      : '0';
    const peerConn = this.net.isConnected();
    const upgradeSig = `${this.upgradeOpen ? 1 : 0}_${this.localUpgradePicked ? 1 : 0}_${this.remoteUpgradePicked ? 1 : 0}_${this.upgradeChoices.map((c) => c.id).join(',')}`;

    const pvpMyKills = this.netRole === NetRole.CLIENT ? this.pvpP2Kills : this.pvpP1Kills;
    const pvpRivalKills = this.netRole === NetRole.CLIENT ? this.pvpP1Kills : this.pvpP2Kills;
    const pvpWinner: 'you' | 'rival' | 'draw' | null = !this.pvpWinner
      ? null
      : this.pvpWinner === 'draw'
        ? 'draw'
        : this.netRole === NetRole.CLIENT
          ? this.pvpWinner === 'p2'
            ? 'you'
            : 'rival'
          : this.pvpWinner === 'p1'
            ? 'you'
            : 'rival';

    const sig = [
      this.phase,
      this.mode,
      this.pvpInLobby ? 1 : 0,
      this.pvpDurationSec,
      Math.ceil(this.pvpTimeLeft),
      pvpMyKills,
      pvpRivalKills,
      this.pvpMatchComplete ? 1 : 0,
      pvpWinner ?? '',
      this.player.hp,
      this.player.maxHp,
      Math.round(this.player.absorbShield),
      this.player.form,
      this.player.evolution,
      synthInt,
      this.player.overdriveTimer.toFixed(1),
      dashRatio,
      this.score,
      this.bestScore,
      mult,
      this.wave,
      Math.round(waveProgress * 50),
      Math.floor(this.survivalTime),
      this.bulletsAbsorbed,
      this.enemiesDefeated,
      this.grazeCount,
      this.grazeCombo,
      this.colorStreak,
      this.capacitorCharge,
      this.player.highestShapeRank,
      this.autoFire ? 1 : 0,
      this.autoAim ? 1 : 0,
      this.audio.isMuted() ? 1 : 0,
      this.audio.getVolume().toFixed(2),
      this.bannerText,
      bannerAlpha,
      Math.ceil(this.bossTimer),
      this.touchUi ? 1 : 0,
      this.netRole,
      this.netStatus,
      this.roomCode,
      peerConn ? 1 : 0,
      this.netError ?? '',
      this.toastText,
      toastAlpha,
      this.player.downed ? 1 : 0,
      this.player.reviveTimer.toFixed(1),
      this.remotePlayer.downed ? 1 : 0,
      this.remotePlayer.reviveTimer.toFixed(1),
      this.remotePlayer.hp,
      bossSig,
      upgradeSig,
      this.glError ?? '',
    ].join('|');

    if (!force && sig === this.lastHudSig) return;
    this.lastHudSig = sig;

    const state: HudState = {
      phase: this.phase,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      absorbShield: Math.round(this.player.absorbShield),
      form: this.player.form,
      evolution: this.player.evolution,
      synthesis: this.player.synthesis,
      overdriveTimer: this.player.overdriveTimer,
      overdriveMax: this.player.overdriveMax,
      dashCooldownRatio: dashRatio,
      score: this.score,
      bestScore: this.bestScore,
      multiplier: mult,
      comboProgress: Math.max(0, Math.min(1, this.comboTimer / 4.2)),
      wave: this.wave,
      waveProgress,
      survivalTime: this.survivalTime,
      bulletsAbsorbed: this.bulletsAbsorbed,
      enemiesDefeated: this.enemiesDefeated,
      highestShapeRank: this.player.highestShapeRank,
      highestShapeLabel: this.player.highestShapeLabel,
      autoFire: this.autoFire,
      autoAim: this.autoAim,
      muted: this.audio.isMuted(),
      volume: this.audio.getVolume(),
      fireBoostActive: this.player.fireBoostTimer > 0,
      bannerText: this.bannerText,
      bannerColor: this.bannerColor,
      bannerAlpha,
      bossTimer: Math.max(0, this.bossTimer),
      boss: bossActive
        ? {
            active: true,
            kind: this.boss.kind,
            bossId: this.boss.bossId,
            accentCss: this.boss.getBannerCss(),
            name: this.boss.getBossName(),
            outerHp: this.boss.outerHp,
            outerMax: this.boss.outerMax,
            midHp: this.boss.midHp,
            midMax: this.boss.midMax,
            innerHp: this.boss.innerHp,
            innerMax: this.boss.innerMax,
            coreHp: this.boss.coreHp,
            coreMax: this.boss.coreMax,
            modulesHp: [...this.boss.modulesHp],
            modulesMax: this.boss.modulesMax,
          }
        : _emptyBossHud,
      glError: this.glError,
      grazeCount: this.grazeCount,
      grazeCombo: this.grazeCombo,
      grazeComboProgress: Math.max(0, Math.min(1, this.grazeComboTimer / 3.5)),
      colorStreak: this.colorStreak,
      capacitorCharge: this.capacitorCharge,
      upgradeOpen: this.upgradeOpen,
      upgradeChoices: this.upgradeChoices,
      upgradeWaitingForPeer: this.upgradeOpen && this.localUpgradePicked && !this.remoteUpgradePicked,
      upgradeStacks: { ...this.player.upgrades },
      isMobile: this.isMobile,
      touchUi: this.touchUi,
      netRole: this.netRole,
      netStatus: this.netStatus,
      roomCode: this.roomCode,
      peerConnected: peerConn,
      netError: this.netError,
      toastText: this.toastText,
      toastAlpha,
      localDowned: this.player.downed,
      localReviveTimer: this.player.reviveTimer,
      remoteDowned: this.remotePlayer.downed,
      remoteReviveTimer: this.remotePlayer.reviveTimer,
      remoteHp: this.remotePlayer.hp,
      remoteMaxHp: this.remotePlayer.maxHp,
      remoteForm: this.remotePlayer.form,
      mode: this.mode,
      pvpDurationSec: this.pvpDurationSec,
      pvpTimeLeft: Math.max(0, this.pvpTimeLeft),
      pvpMyKills,
      pvpRivalKills,
      pvpWinner,
      pvpMatchComplete: this.pvpMatchComplete,
      pvpRespawnTimer: this.mode === GameMode.PVP && this.player.downed ? Math.max(0, this.player.reviveTimer) : 0,
      pvpRivalRespawnTimer: this.mode === GameMode.PVP && this.remotePlayer.downed ? Math.max(0, this.remotePlayer.reviveTimer) : 0,
      pvpInLobby: this.pvpInLobby,
    };

    this.onHudUpdate(state);
  }

  private computeIsMobileView(): boolean {
    return window.innerWidth < 960 || window.innerHeight < 540 || navigator.maxTouchPoints > 0;
  }

  private applyDisplayQuality(): void {
    const isMobileView = this.computeIsMobileView();
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = isMobileView ? 0.85 : 1.0;
    if (this.bloomPass) {
      if (isMobileView) {
        this.bloomPass.strength = 0.22;
        this.bloomPass.radius = 0.25;
        this.bloomPass.threshold = 0.90;
      } else {
        this.bloomPass.strength = 0.45;
        this.bloomPass.radius = 0.40;
        this.bloomPass.threshold = 0.80;
      }
    }
    this.player.setMobileVisuals(isMobileView);
    this.remotePlayer.setMobileVisuals(isMobileView);
    this.hazardPool.setMobileVisuals(isMobileView);
  }

  private readonly onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.updateCameraFraming(w, h);
    const maxDpr = this.isMobile ? 1.2 : 1.5;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.setSize(w, h);
    this.popupWidth = w;
    this.popupHeight = h;
    const pDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.popupCanvas.width = Math.max(1, Math.floor(w * pDpr));
    this.popupCanvas.height = Math.max(1, Math.floor(h * pDpr));
    if (this.popupCtx) this.popupCtx.setTransform(pDpr, 0, 0, pDpr, 0, 0);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) {
      this.bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
    }
    this.applyDisplayQuality();
  };

  private readonly onVisibilityChange = (): void => {
    this.isTabHidden = document.hidden;
    if (!document.hidden) {
      this.lastFrameTime = performance.now();
    }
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
      if (e.code === 'KeyR' && (this.phase === GamePhase.GAMEOVER || this.phase === GamePhase.PAUSED)) {
        if (this.mode === GameMode.PVP) this.rematchPvp();
        else this.startGame();
        return;
      }
      if ((e.code === 'Enter' || e.code === 'Space') && !this.pvpInLobby && this.mode === GameMode.CAMPAIGN) {
        this.startGame();
      }
      return;
    }

    // Keys 1/2/3 pick between-wave roguelike upgrade cards when overlay is open
    if (this.upgradeOpen) {
      if (e.code === 'Digit1') this.selectUpgrade(0);
      else if (e.code === 'Digit2') this.selectUpgrade(1);
      else if (e.code === 'Digit3') this.selectUpgrade(2);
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
    if (e.code === 'Space' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
    }
    this.keys.delete(e.code);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerY = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    if (e.pointerId === this.dragPointerId && this.phase === GamePhase.PLAYING) {
      this.directTouchActive = true;
    }
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.audio.init();
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this.pointerY = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    if (e.pointerType === 'touch' || (this.touchUi && e.button === 0)) {
      if (this.dragPointerId === null) {
        this.dragPointerId = e.pointerId;
        this.directTouchActive = true;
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
      this.directTouchActive = false;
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
    document.addEventListener('visibilitychange', this.onVisibilityChange);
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
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenu);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.net.disconnect(false);
    this.clearEntities();
    this.enemyPool.dispose();
    this.hazardPool.dispose();
    this.boss.dispose();
    this.player.dispose();
    this.remotePlayer.dispose();
    this.projectiles.dispose();
    this.particles.dispose();
    this.shardPool.dispose();
    for (let i = 0; i < this.lingeringRings.length; i++) {
      const r = this.lingeringRings[i];
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.ringGeoShared.dispose();
    this.floorRig.material.dispose();
    this.floorRig.borderMat.dispose();
    disposeSharedGeometryAssets();
    this.textures.dispose();
    this.envTexture.dispose();
    this.bloomPass?.dispose();
    this.vignettePass?.dispose();
    this.composer?.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.popupCanvas.parentElement === this.container) {
      this.container.removeChild(this.popupCanvas);
    }
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
