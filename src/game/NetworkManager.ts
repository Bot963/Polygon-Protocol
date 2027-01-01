import PeerLib, { DataConnection } from 'peerjs';
import { EnemyKind, EvolutionState, HazardKind, NetRole, NetStatus, ShapeType, UpgradeId } from './types';

// Safe interop: handles both ESM default class and wrapped namespace object
const PeerCtor: typeof PeerLib =
  typeof PeerLib === 'function'
    ? PeerLib
    : ((PeerLib as unknown as { Peer?: typeof PeerLib; default?: typeof PeerLib }).Peer ??
      (PeerLib as unknown as { default?: typeof PeerLib }).default ??
      PeerLib);

const PEER_PREFIX = 'polygon-protocol-v1-';

export interface ClientInputPacket {
  t: 'in';
  x: number;
  z: number;
  a: number; // aimAngle
  f: ShapeType;
  fi: boolean; // firing
  d: boolean; // dashing
  r: boolean; // request revive / touch ping
  aa?: boolean; // autoAim
  af?: boolean; // autoFire
}

export interface NetEnemySnap {
  id: number;
  k: EnemyKind;
  x: number;
  z: number;
  ry: number;
  hp: number;
  mhp: number;
}

export interface NetBulletSnap {
  x: number;
  z: number;
  vx: number;
  vz: number;
  c: ShapeType;
  p: boolean; // fromPlayer
  b: boolean; // fromBoss
  w: boolean; // isShockwave
  r: number; // radius
  o?: 0 | 1 | 2; // ownerId: 0=enemy, 1=host, 2=client
  rf?: boolean; // isReflected
  fl?: boolean; // isFlak
}

export interface NetShardSnap {
  x: number;
  z: number;
  c: number;
}

export interface NetHazardSnap {
  k: HazardKind;
  x: number;
  z: number;
  pos: number;
  h: boolean;
  c: ShapeType;
  live: boolean;
  tm: number;
  r?: number;
  v?: number;
}

export interface NetBossSnap {
  bk?: string;
  bi?: number;
  x: number;
  z: number;
  oh: number;
  om: number;
  mh: number;
  mm: number;
  ih: number;
  im: number;
  ch: number;
  cm: number;
  mhps?: number[];
  mmax?: number;
}

export interface HostStatePacket {
  t: 'st';
  ph: 'playing' | 'paused' | 'gameover';
  sc: number;
  mu: number;
  wv: number;
  wvp?: number;
  sv: number;
  ab: number;
  ed: number;
  bt: number;
  sy: number;
  ev: EvolutionState;
  ov: number;
  bn: string;
  bc: string;
  ba: number;
  p1: {
    x: number;
    z: number;
    a: number;
    f: ShapeType;
    hp: number;
    mhp?: number;
    dw: boolean;
    rt: number;
    bm: boolean;
  };
  p2: {
    hp: number;
    mhp?: number;
    dw: boolean;
    rt: number;
    fb: boolean;
    dc: number;
  };
  en: NetEnemySnap[];
  pr: NetBulletSnap[];
  sh: NetShardSnap[];
  hz: NetHazardSnap[];
  bo: NetBossSnap | null;
  // PVP Deathmatch sync
  md?: 'campaign' | 'pvp';
  pvpLob?: boolean;
  pvpD?: 60 | 120;
  pvpT?: number;
  p1K?: number;
  p2K?: number;
  p1Iv?: number;
  p2Iv?: number;
  p2Sy?: number;
  pvpW?: 'p1' | 'p2' | 'draw' | null;
  pvpDone?: boolean;
}

export interface EventPacket {
  t: 'ev';
  kind:
    | 'restart'
    | 'pause'
    | 'sfx_absorb'
    | 'sfx_boom'
    | 'sfx_evo'
    | 'upgrade_offer'
    | 'upgrade_pick'
    | 'upgrade_resume'
    | 'pvp_config'
    | 'pvp_start'
    | 'pvp_rematch'
    | 'pvp_hit'
    | 'wreckage';
  x?: number;
  z?: number;
  c?: number;
  v?: number;
  cards?: UpgradeId[];
  upgradeId?: UpgradeId;
  mode?: 'campaign' | 'pvp';
  dur?: 60 | 120;
  cnt?: number;
  sc?: number;
}

export type NetPacket = ClientInputPacket | HostStatePacket | EventPacket;

export interface NetworkCallbacks {
  onStatus: (status: NetStatus, roomCode: string, error: string | null) => void;
  onPeerConnected: (role: NetRole) => void;
  onPeerDisconnected: () => void;
  onPacket: (packet: NetPacket) => void;
}

export function generateRoomCode(): string {
  const digits = Math.floor(1000 + Math.random() * 9000);
  return `POLY-${digits}`;
}

export function normalizeRoomCode(input: string): string {
  const cleaned = input.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('POLY-')) return cleaned;
  if (/^\d{4,6}$/.test(cleaned)) return `POLY-${cleaned}`;
  return cleaned;
}

export class NetworkManager {
  private peer: PeerLib | null = null;
  private conn: DataConnection | null = null;
  public role: NetRole = NetRole.SOLO;
  public status: NetStatus = 'idle';
  public roomCode = '';
  private connectTimeout: number | null = null;

  constructor(private readonly cb: NetworkCallbacks) {}

  public isConnected(): boolean {
    return !!this.conn && this.conn.open;
  }

  public hostRoom(): void {
    this.disconnect(false);
    this.role = NetRole.HOST;
    this.roomCode = generateRoomCode();
    this.setStatus('hosting', null);

    try {
      const peer = new PeerCtor(`${PEER_PREFIX}${this.roomCode}`, {
        debug: 0,
      });
      this.peer = peer;

      peer.on('open', () => {
        if (this.peer !== peer) return;
        this.setStatus('waiting', null);
      });

      peer.on('connection', (conn) => {
        if (this.conn && this.conn.open) {
          conn.close();
          return;
        }
        this.attachConnection(conn);
      });

      peer.on('error', (err) => {
        const msg = err?.type === 'unavailable-id'
          ? 'Room code busy — try again'
          : err?.message || 'PeerJS host error';
        this.setStatus('error', msg);
      });

      peer.on('disconnected', () => {
        if (this.peer === peer && this.status === 'waiting') {
          try {
            peer.reconnect();
          } catch {
            // ignore
          }
        }
      });
    } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Unable to initialize PeerJS');
    }
  }

  public joinRoom(rawCode: string): void {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      this.setStatus('error', 'Enter a valid Room ID (e.g. POLY-4829)');
      return;
    }

    this.disconnect(false);
    this.role = NetRole.CLIENT;
    this.roomCode = code;
    this.setStatus('connecting', null);

    try {
      const peer = new PeerCtor({ debug: 0 });
      this.peer = peer;

      this.connectTimeout = window.setTimeout(() => {
        if (!this.isConnected() && this.peer === peer) {
          this.setStatus('error', 'Connection timed out — check Room ID');
          this.disconnect(false);
        }
      }, 12000);

      peer.on('open', () => {
        if (this.peer !== peer) return;
        const conn = peer.connect(`${PEER_PREFIX}${code}`, {
          reliable: true,
          serialization: 'json',
        });
        this.attachConnection(conn);
      });

      peer.on('error', (err) => {
        if (this.connectTimeout) {
          window.clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        const msg = err?.type === 'peer-unavailable'
          ? `Room ${code} not found`
          : err?.message || 'Unable to connect to host';
        this.setStatus('error', msg);
      });
    } catch (e) {
      this.setStatus('error', e instanceof Error ? e.message : 'Unable to initialize PeerJS');
    }
  }

  private attachConnection(conn: DataConnection): void {
    this.conn = conn;

    conn.on('open', () => {
      if (this.connectTimeout) {
        window.clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
      this.setStatus('connected', null);
      this.cb.onPeerConnected(this.role);
    });

    conn.on('data', (data) => {
      if (data && typeof data === 'object' && 't' in data) {
        this.cb.onPacket(data as NetPacket);
      }
    });

    conn.on('close', () => {
      if (this.conn === conn) {
        this.conn = null;
        this.role = NetRole.SOLO;
        this.status = 'idle';
        this.cb.onPeerDisconnected();
      }
    });

    conn.on('error', () => {
      if (this.conn === conn) {
        this.conn = null;
        this.role = NetRole.SOLO;
        this.status = 'idle';
        this.cb.onPeerDisconnected();
      }
    });
  }

  public send(packet: NetPacket): void {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(packet);
    } catch {
      // ignore transient send failures
    }
  }

  public disconnect(notifyStatus = true): void {
    if (this.connectTimeout) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    this.conn = null;
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.peer = null;
    this.role = NetRole.SOLO;
    if (notifyStatus) {
      this.roomCode = '';
      this.setStatus('idle', null);
    }
  }

  private setStatus(status: NetStatus, error: string | null): void {
    this.status = status;
    this.cb.onStatus(status, this.roomCode, error);
  }
}
