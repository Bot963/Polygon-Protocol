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

export enum EnemyKind {
  DART = 'dart',
  BULWARK = 'bulwark',
  PULSE = 'pulse',
  SPLITTER = 'splitter',
  MINI = 'mini',
}

export enum HazardKind {
  LASER_GATE = 'laser_gate',
  GRAVITY_WELL = 'gravity_well',
  GLITCH_TILE = 'glitch_tile',
}

export const ARENA_HALF_W = 24;
export const ARENA_HALF_H = 16;

export const COLORS = {
  BG: 0x06060c,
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
  name: string;
  outerHp: number;
  outerMax: number;
  midHp: number;
  midMax: number;
  innerHp: number;
  innerMax: number;
  coreHp: number;
  coreMax: number;
}

export enum NetRole {
  SOLO = 'solo',
  HOST = 'host',
  CLIENT = 'client',
}

export type NetStatus = 'idle' | 'hosting' | 'waiting' | 'connecting' | 'connected' | 'error';

export interface HudState {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  form: ShapeType;
  evolution: EvolutionState;
  synthesis: number; // 0..100
  overdriveTimer: number; // 0..8
  overdriveMax: number;
  dashCooldownRatio: number; // 0 ready, 1 cooling
  score: number;
  bestScore: number;
  multiplier: number;
  comboProgress: number; // 0..1
  wave: number;
  survivalTime: number;
  bulletsAbsorbed: number;
  enemiesDefeated: number;
  highestShapeRank: number; // 0 base, 1 pentagon, 2 octagon
  highestShapeLabel: string;
  autoFire: boolean;
  muted: boolean;
  volume: number;
  fireBoostActive: boolean;
  bannerText: string;
  bannerColor: string;
  bannerAlpha: number;
  bossTimer: number;
  boss: BossHudInfo;
  glError: string | null;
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
    survivalTime: 0,
    bulletsAbsorbed: 0,
    enemiesDefeated: 0,
    highestShapeRank: 0,
    highestShapeLabel: 'TRIANGLE',
    autoFire: true,
    muted: false,
    volume: 0.55,
    fireBoostActive: false,
    bannerText: '',
    bannerColor: '#00F0FF',
    bannerAlpha: 0,
    bossTimer: 60,
    boss: {
      active: false,
      name: 'THE ARCHITECT',
      outerHp: 0,
      outerMax: 1,
      midHp: 0,
      midMax: 1,
      innerHp: 0,
      innerMax: 1,
      coreHp: 0,
      coreMax: 1,
    },
    glError: null,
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
  };
}
