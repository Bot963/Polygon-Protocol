export enum ShapeType {
  TRIANGLE = 0,
  SQUARE = 1,
  CIRCLE = 2,
}

export enum EvolutionState {
  BASE = 0,
  PENTAGON = 1,
  OCTAGON = 2,
}

export enum GamePhase {
  MENU = 'menu',
  PLAYING = 'playing',
  PAUSED = 'paused',
  GAMEOVER = 'gameover',
}

export enum GameMode {
  CAMPAIGN = 'campaign',
  PVP = 'pvp',
}

export enum EnemyKind {
  DART = 'dart',
  BULWARK = 'bulwark',
  PULSE = 'pulse',
  SPLITTER = 'splitter',
  MINI = 'mini',
}

export enum HazardKind {
  ASTEROID = 'asteroid',
  METEOR = 'meteor',
  BLACK_HOLE = 'black_hole',
  SMALL_STAR = 'small_star',
  BIG_STAR = 'big_star',
}

export enum BossKind {
  RING_DREADNOUGHT = 'ring_dreadnought',
  ASPHODEL_LEVIATHAN = 'asphodel_leviathan',
}

export const ARENA_HALF_W = 42;
export const ARENA_HALF_H = 28;

export const COLORS = {
  BG: 0x030308,
  GRID_DARK: 0x11152a,
  GRID_GLOW: 0x22305c,
  CYAN: 0x00f0ff,
  AMBER: 0xffb800,
  MAGENTA: 0xff007a,
  PRISM: 0xffffff,
  GOLD: 0xffe066,
  VIOLET: 0x8b2cff,
  DANGER: 0xff2a4b,
  ARMOR_DARK: 0x171b2b,
} as const;

export const COLOR_HEX = {
  [ShapeType.TRIANGLE]: COLORS.CYAN,
  [ShapeType.SQUARE]: COLORS.AMBER,
  [ShapeType.CIRCLE]: COLORS.MAGENTA,
} as const;

export const COLOR_CSS = {
  [ShapeType.TRIANGLE]: '#00F0FF',
  [ShapeType.SQUARE]: '#FFB800',
  [ShapeType.CIRCLE]: '#FF007A',
} as const;

export const FORM_META = {
  [ShapeType.TRIANGLE]: {
    key: '1',
    name: 'STRIKER',
    label: 'TRIANGLE',
    speedFactor: 1.25,
    colorCss: '#00F0FF',
    colorHex: COLORS.CYAN,
    rule: 'Piercing lasers · Absorbs Cyan',
  },
  [ShapeType.SQUARE]: {
    key: '2',
    name: 'BASTION',
    label: 'SQUARE',
    speedFactor: 0.75,
    colorCss: '#FFB800',
    colorHex: COLORS.AMBER,
    rule: 'Flak + Shield · Reflects Amber 2x',
  },
  [ShapeType.CIRCLE]: {
    key: '3',
    name: 'FLUX',
    label: 'CIRCLE',
    speedFactor: 1.0,
    colorCss: '#FF007A',
    colorHex: COLORS.MAGENTA,
    rule: 'Shockwave + Dash · Absorbs Magenta',
  },
} as const;

export const SHAPE_NAMES = {
  BASE_0: 'TRIANGLE',
  BASE_1: 'SQUARE',
  BASE_2: 'CIRCLE',
  PENTAGON: 'PENTAGON',
  OCTAGON: 'OCTAGON OVERDRIVE',
} as const;

export interface BossHudInfo {
  active: boolean;
  kind: BossKind;
  bossId?: number;
  accentCss?: string;
  name: string;
  outerHp: number;
  outerMax: number;
  midHp: number;
  midMax: number;
  innerHp: number;
  innerMax: number;
  coreHp: number;
  coreMax: number;
  modulesHp: number[];
  modulesMax: number;
}

export enum NetRole {
  SOLO = 'solo',
  HOST = 'host',
  CLIENT = 'client',
}

export type NetStatus = 'idle' | 'hosting' | 'waiting' | 'connecting' | 'connected' | 'error';

export type UpgradeId =
  | 'chromatic_siphon'
  | 'overcharge_capacitor'
  | 'twin_rail_needles'
  | 'prismatic_aegis'
  | 'phase_resonance'
  | 'overdrive_extender'
  | 'graze_converter'
  | 'hull_reinforcement'
  | 'ion_afterburners'
  | 'grav_vector_thrusters';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  shortTag: string;
  stat1: string;
  stat2: string;
  accentCss: string;
  accentHex: number;
  category: 'CORE' | 'STRIKER' | 'BASTION' | 'FLUX' | 'OVERDRIVE' | 'ENGINE';
}

export const UPGRADE_CATALOG: readonly UpgradeDef[] = [
  {
    id: 'chromatic_siphon',
    name: 'CHROMATIC SIPHON',
    shortTag: 'SIPHON',
    stat1: '+35% SYNTH CHARGE',
    stat2: '+15% SHIELD ON ABSORB',
    accentCss: '#00F0FF',
    accentHex: COLORS.CYAN,
    category: 'CORE',
  },
  {
    id: 'overcharge_capacitor',
    name: 'OVERCHARGE CAPACITOR',
    shortTag: 'NOVA CAP',
    stat1: '10 COLOR ABSORBS',
    stat2: 'FREE NOVA BLAST',
    accentCss: '#FF007A',
    accentHex: COLORS.MAGENTA,
    category: 'CORE',
  },
  {
    id: 'twin_rail_needles',
    name: 'TWIN RAIL-NEEDLES',
    shortTag: 'RAIL+',
    stat1: '+1 PIERCING NEEDLE',
    stat2: 'TRIANGLE PRIMARY',
    accentCss: '#00F0FF',
    accentHex: COLORS.CYAN,
    category: 'STRIKER',
  },
  {
    id: 'prismatic_aegis',
    name: 'PRISMATIC AEGIS',
    shortTag: 'AEGIS',
    stat1: '+30% SHIELD WIDTH',
    stat2: 'REFLECTS DROP SHARDS',
    accentCss: '#FFB800',
    accentHex: COLORS.AMBER,
    category: 'BASTION',
  },
  {
    id: 'phase_resonance',
    name: 'PHASE RESONANCE',
    shortTag: 'PHASE',
    stat1: '+30% NOVA RADIUS',
    stat2: 'DASH CLEARS BULLETS',
    accentCss: '#FF007A',
    accentHex: COLORS.MAGENTA,
    category: 'FLUX',
  },
  {
    id: 'overdrive_extender',
    name: 'OVERDRIVE EXTENDER',
    shortTag: 'DRIVE+',
    stat1: '+2.5s OVERDRIVE',
    stat2: 'WIDER PRISM BEAM',
    accentCss: '#FFE066',
    accentHex: COLORS.GOLD,
    category: 'OVERDRIVE',
  },
  {
    id: 'graze_converter',
    name: 'GRAZE CONVERTER',
    shortTag: 'GRAZE+',
    stat1: 'NEAR-MISS GRAZE',
    stat2: '+2% SYNTH & MULTIPLIER',
    accentCss: '#E2E8F0',
    accentHex: COLORS.PRISM,
    category: 'CORE',
  },
  {
    id: 'hull_reinforcement',
    name: 'HULL REINFORCEMENT',
    shortTag: 'HULL+',
    stat1: '+1 MAX INTEGRITY',
    stat2: 'REPAIRS +1 HULL',
    accentCss: '#34D399',
    accentHex: 0x34d399,
    category: 'CORE',
  },
  {
    id: 'ion_afterburners',
    name: 'ION AFTERBURNERS',
    shortTag: 'THRUST+',
    stat1: '+30% ENGINE THRUST',
    stat2: 'ESCAPE STAR GRAVITY',
    accentCss: '#38BDF8',
    accentHex: 0x38bdf8,
    category: 'ENGINE',
  },
  {
    id: 'grav_vector_thrusters',
    name: 'GRAV-VECTOR THRUSTERS',
    shortTag: 'GRAV-VEC',
    stat1: '+50% GRAVITY RESISTANCE',
    stat2: '+20% DASH IMPULSE',
    accentCss: '#22D3EE',
    accentHex: 0x22d3ee,
    category: 'ENGINE',
  },
] as const;

export const UPGRADE_MAP: Record<UpgradeId, UpgradeDef> = UPGRADE_CATALOG.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<UpgradeId, UpgradeDef>,
);

export type UpgradeState = Record<UpgradeId, number>;

export function createInitialUpgrades(): UpgradeState {
  return {
    chromatic_siphon: 0,
    overcharge_capacitor: 0,
    twin_rail_needles: 0,
    prismatic_aegis: 0,
    phase_resonance: 0,
    overdrive_extender: 0,
    graze_converter: 0,
    hull_reinforcement: 0,
    ion_afterburners: 0,
    grav_vector_thrusters: 0,
  };
}

export interface HudState {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  absorbShield: number; // 0..100 (at 100%, blocks 1 incoming hit!)
  form: ShapeType;
  evolution: EvolutionState;
  synthesis: number; // 0..100
  overdriveTimer: number; // 0..overdriveMax
  overdriveMax: number;
  dashCooldownRatio: number; // 0 ready, 1 cooling
  score: number;
  bestScore: number;
  multiplier: number;
  comboProgress: number; // 0..1
  wave: number;
  waveProgress: number; // 0..1
  survivalTime: number;
  bulletsAbsorbed: number;
  enemiesDefeated: number;
  highestShapeRank: number; // 0 base, 1 pentagon, 2 octagon
  highestShapeLabel: string;
  autoFire: boolean;
  autoAim: boolean;
  muted: boolean;
  volume: number;
  fireBoostActive: boolean;
  bannerText: string;
  bannerColor: string;
  bannerAlpha: number;
  bossTimer: number;
  boss: BossHudInfo;
  glError: string | null;
  // Graze & Color-Charge Loop
  grazeCount: number;
  grazeCombo: number;
  grazeComboProgress: number;
  colorStreak: number;
  capacitorCharge: number; // 0..10
  // Between-Wave Roguelike Upgrades
  upgradeOpen: boolean;
  upgradeChoices: UpgradeDef[];
  upgradeWaitingForPeer: boolean;
  upgradeStacks: UpgradeState;
  // Mobile & Touch UI
  isMobile: boolean;
  touchUi: boolean;
  // Co-Op Multiplayer
  netRole: NetRole;
  netStatus: NetStatus;
  roomCode: string;
  peerConnected: boolean;
  netError: string | null;
  toastText: string;
  toastAlpha: number;
  localDowned: boolean;
  localReviveTimer: number;
  remoteDowned: boolean;
  remoteReviveTimer: number;
  remoteHp: number;
  remoteMaxHp: number;
  remoteForm: ShapeType;
  // Campaign & Online PVP Deathmatch
  mode: GameMode;
  pvpDurationSec: 60 | 120;
  pvpTimeLeft: number;
  pvpMyKills: number;
  pvpRivalKills: number;
  pvpWinner: 'you' | 'rival' | 'draw' | null;
  pvpMatchComplete: boolean;
  pvpRespawnTimer: number;
  pvpRivalRespawnTimer: number;
  pvpInLobby: boolean;
}

export function createInitialHudState(): HudState {
  let bestScore = 0;
  try {
    const saved = window.localStorage.getItem('polygon_protocol_best_score');
    if (saved) bestScore = Math.max(0, parseInt(saved, 10) || 0);
  } catch {
    bestScore = 0;
  }

  const isTouch =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768);

  return {
    phase: GamePhase.MENU,
    hp: 5,
    maxHp: 5,
    absorbShield: 0,
    form: ShapeType.TRIANGLE,
    evolution: EvolutionState.BASE,
    synthesis: 0,
    overdriveTimer: 0,
    overdriveMax: 8,
    dashCooldownRatio: 0,
    score: 0,
    bestScore,
    multiplier: 1,
    comboProgress: 0,
    wave: 1,
    waveProgress: 0,
    survivalTime: 0,
    bulletsAbsorbed: 0,
    enemiesDefeated: 0,
    highestShapeRank: 0,
    highestShapeLabel: 'TRIANGLE',
    autoFire: true,
    autoAim: true,
    muted: false,
    volume: 0.55,
    fireBoostActive: false,
    bannerText: '',
    bannerColor: '#00F0FF',
    bannerAlpha: 0,
    bossTimer: 60,
    boss: {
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
      modulesHp: [],
      modulesMax: 1,
    },
    glError: null,
    grazeCount: 0,
    grazeCombo: 0,
    grazeComboProgress: 0,
    colorStreak: 0,
    capacitorCharge: 0,
    upgradeOpen: false,
    upgradeChoices: [],
    upgradeWaitingForPeer: false,
    upgradeStacks: createInitialUpgrades(),
    isMobile: isTouch,
    touchUi: isTouch,
    netRole: NetRole.SOLO,
    netStatus: 'idle',
    roomCode: '',
    peerConnected: false,
    netError: null,
    toastText: '',
    toastAlpha: 0,
    localDowned: false,
    localReviveTimer: 0,
    remoteDowned: false,
    remoteReviveTimer: 0,
    remoteHp: 5,
    remoteMaxHp: 5,
    remoteForm: ShapeType.TRIANGLE,
    mode: GameMode.CAMPAIGN,
    pvpDurationSec: 60,
    pvpTimeLeft: 60,
    pvpMyKills: 0,
    pvpRivalKills: 0,
    pvpWinner: null,
    pvpMatchComplete: false,
    pvpRespawnTimer: 0,
    pvpRivalRespawnTimer: 0,
    pvpInLobby: false,
  };
}
