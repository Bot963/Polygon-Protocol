import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Pause,
  Play,
  Crosshair,
  Smartphone,
  Copy,
  Check,
  Users,
  Zap,
  RefreshCw,
  Trophy,
  ChevronDown,
  ChevronUp,
  Send,
  Target,
  Swords,
} from 'lucide-react';
import { Game } from './game/Game';
import {
  LeaderboardEntry,
  LeaderboardStatus,
  fetchTopScores,
  getSavedCallsign,
  initLeaderboard,
  saveCallsign,
  submitScore,
} from './game/LeaderboardService';
import {
  BossKind,
  EvolutionState,
  FORM_META,
  GameMode,
  GamePhase,
  HudState,
  NetRole,
  ShapeType,
  UPGRADE_CATALOG,
  UpgradeId,
  createInitialHudState,
} from './game/types';

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function ShapeIcon({ type, size = 22 }: { type: ShapeType; size?: number }) {
  if (type === ShapeType.TRIANGLE) {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <polygon
          points="14,3 25,24 3,24"
          fill="rgba(0,240,255,0.22)"
          stroke="#00F0FF"
          strokeWidth="2.3"
          strokeLinejoin="round"
        />
        <line x1="14" y1="8" x2="14" y2="21" stroke="#00F0FF" strokeWidth="1.4" opacity="0.85" />
      </svg>
    );
  }
  if (type === ShapeType.SQUARE) {
    return (
      <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
        <rect
          x="5"
          y="5"
          width="18"
          height="18"
          rx="2"
          fill="rgba(255,184,0,0.22)"
          stroke="#FFB800"
          strokeWidth="2.3"
        />
        <rect x="10" y="10" width="8" height="8" fill="#FFB800" opacity="0.75" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle
        cx="14"
        cy="14"
        r="9.5"
        fill="rgba(255,0,122,0.22)"
        stroke="#FF007A"
        strokeWidth="2.3"
      />
      <ellipse
        cx="14"
        cy="14"
        rx="11.5"
        ry="4.2"
        fill="none"
        stroke="#FF77C8"
        strokeWidth="1.4"
        transform="rotate(-24 14 14)"
      />
    </svg>
  );
}

function shapeBadgeColor(shape: string): string {
  const s = shape.toUpperCase();
  if (s.includes('OCTAGON')) return '#FFE066';
  if (s.includes('PENTAGON')) return '#00F0FF';
  if (s.includes('SQUARE')) return '#FFB800';
  if (s.includes('CIRCLE')) return '#FF007A';
  return '#00F0FF';
}

function formatShapeShort(shape: string): string {
  const s = shape.toUpperCase();
  if (s.includes('OCTAGON')) return 'OCTAGON';
  if (s.includes('PENTAGON')) return 'PENTAGON';
  return s;
}

function UpgradeGraphic({ id, color }: { id: UpgradeId; color: string }) {
  const glowId = `ug-${id}`;
  return (
    <svg
      viewBox="0 0 80 80"
      className="w-16 h-16 md:w-20 md:h-20 overflow-visible shrink-0"
      aria-hidden="true"
    >
      <defs>
        <filter id={glowId} x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {id === 'chromatic_siphon' && (
        <g filter={`url(#${glowId})`}>
          <circle cx="40" cy="40" r="24" fill="none" stroke={color} strokeWidth="1.4" strokeDasharray="6 5" opacity="0.55" />
          <path d="M12 18 Q26 24 34 34" fill="none" stroke="#00F0FF" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M68 18 Q54 24 46 34" fill="none" stroke="#FFB800" strokeWidth="2.8" strokeLinecap="round" />
          <path d="M40 70 Q40 56 40 48" fill="none" stroke="#FF007A" strokeWidth="2.8" strokeLinecap="round" />
          <circle cx="12" cy="18" r="3.6" fill="#00F0FF" />
          <circle cx="68" cy="18" r="3.6" fill="#FFB800" />
          <circle cx="40" cy="70" r="3.6" fill="#FF007A" />
          <polygon
            points="40,25 53,32.5 53,47.5 40,55 27,47.5 27,32.5"
            fill={`${color}30`}
            stroke="#FFFFFF"
            strokeWidth="2.2"
          />
          <polygon points="40,32 47,36 47,44 40,48 33,44 33,36" fill={color} />
        </g>
      )}

      {id === 'overcharge_capacitor' && (
        <g filter={`url(#${glowId})`}>
          {Array.from({ length: 10 }).map((_, i) => {
            const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
            const x1 = 40 + Math.cos(a) * 24;
            const y1 = 40 + Math.sin(a) * 24;
            const x2 = 40 + Math.cos(a) * 31;
            const y2 = 40 + Math.sin(a) * 31;
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={i < 8 ? color : 'rgba(255,255,255,0.28)'}
                strokeWidth="3.6"
                strokeLinecap="round"
              />
            );
          })}
          <circle cx="40" cy="40" r="18" fill={`${color}26`} stroke={color} strokeWidth="2" />
          <polygon
            points="40,18 45,33 60,33 48,42 53,57 40,47 27,57 32,42 20,33 35,33"
            fill="#FFE066"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </g>
      )}

      {id === 'twin_rail_needles' && (
        <g filter={`url(#${glowId})`}>
          <line x1="28" y1="68" x2="28" y2="30" stroke={color} strokeWidth="2" opacity="0.4" />
          <line x1="52" y1="68" x2="52" y2="30" stroke={color} strokeWidth="2" opacity="0.4" />
          <polygon points="28,12 36,36 28,31 20,36" fill={color} stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="52,12 60,36 52,31 44,36" fill={color} stroke="#FFFFFF" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="28,34 32,58 28,53 24,58" fill="#FFFFFF" opacity="0.85" />
          <polygon points="52,34 56,58 52,53 48,58" fill="#FFFFFF" opacity="0.85" />
          <polyline points="14,62 40,48 66,62" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.7" />
        </g>
      )}

      {id === 'prismatic_aegis' && (
        <g filter={`url(#${glowId})`}>
          <path
            d="M14 48 C14 20 66 20 66 48"
            fill={`${color}22`}
            stroke={color}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M21 48 C21 28 59 28 59 48"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeDasharray="4 4"
            opacity="0.85"
          />
          <polygon points="40,36 49,42 49,54 40,60 31,54 31,42" fill={`${color}35`} stroke="#FFB800" strokeWidth="2" />
          <rect x="36" y="44" width="8" height="8" rx="1" fill="#FFE066" />
          <circle cx="24" cy="18" r="3" fill="#FFE066" />
          <circle cx="40" cy="13" r="3.5" fill="#00F0FF" />
          <circle cx="56" cy="18" r="3" fill="#FF007A" />
          <line x1="40" y1="24" x2="40" y2="16" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      )}

      {id === 'phase_resonance' && (
        <g filter={`url(#${glowId})`}>
          <circle cx="40" cy="40" r="30" fill="none" stroke={color} strokeWidth="1.8" opacity="0.45" />
          <circle cx="40" cy="40" r="22" fill="none" stroke={color} strokeWidth="2.6" strokeDasharray="10 5" opacity="0.85" />
          <circle cx="40" cy="40" r="12" fill={`${color}35`} stroke="#FFFFFF" strokeWidth="2.4" />
          <path d="M10 40 L24 40 M56 40 L70 40" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="22" cy="22" r="2.8" fill="#FFFFFF" opacity="0.7" />
          <circle cx="58" cy="58" r="2.8" fill="#FFFFFF" opacity="0.7" />
        </g>
      )}

      {id === 'overdrive_extender' && (
        <g filter={`url(#${glowId})`}>
          <path d="M40 40 L72 8 L76 22 Z" fill="url(#beamGrad)" opacity="0.9" />
          <defs>
            <linearGradient id="beamGrad" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="45%" stopColor="#00F0FF" />
              <stop offset="100%" stopColor="#FF007A" />
            </linearGradient>
          </defs>
          <polygon
            points="40,12 47,26 62,18 54,33 68,40 54,47 62,62 47,54 40,68 33,54 18,62 26,47 12,40 26,33 18,18 33,26"
            fill={`${color}35`}
            stroke="#FFE066"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="40" cy="40" r="8" fill="#FFFFFF" />
        </g>
      )}

      {id === 'graze_converter' && (
        <g filter={`url(#${glowId})`}>
          <circle cx="40" cy="40" r="26" fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="4 4" opacity="0.5" />
          <path d="M16 58 Q18 22 52 16" fill="none" stroke="#FF007A" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="52" cy="16" r="4.5" fill="#FF007A" stroke="#FFFFFF" strokeWidth="1.4" />
          <polygon points="40,26 52,40 40,54 28,40" fill="rgba(226,232,240,0.22)" stroke="#FFFFFF" strokeWidth="2.2" />
          <path d="M27 25 L31 28 L29 31 M33 21 L36 25" stroke="#00F0FF" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {id === 'hull_reinforcement' && (
        <g filter={`url(#${glowId})`}>
          <polygon
            points="40,10 66,24 66,54 40,70 14,54 14,24"
            fill={`${color}20`}
            stroke={color}
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <polygon
            points="40,20 56,29 56,49 40,60 24,49 24,29"
            fill={`${color}30`}
            stroke="#FFFFFF"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <rect x="35.5" y="29" width="9" height="22" rx="1.5" fill="#FFFFFF" />
          <rect x="29" y="35.5" width="22" height="9" rx="1.5" fill="#FFFFFF" />
        </g>
      )}

      {id === 'ion_afterburners' && (
        <g filter={`url(#${glowId})`}>
          <defs>
            <linearGradient id="ionPlume" x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="35%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Long glowing exhaust plumes */}
          <polygon points="22,42 30,42 26,72" fill="url(#ionPlume)" opacity="0.88" />
          <polygon points="50,42 58,42 54,72" fill="url(#ionPlume)" opacity="0.88" />
          <polygon points="31,40 49,40 40,76" fill="url(#ionPlume)" />
          {/* Shock diamonds inside center plume */}
          <polygon points="40,46 44,52 40,58 36,52" fill="#FFFFFF" opacity="0.92" />
          <polygon points="40,59 42.5,63 40,67 37.5,63" fill="#E0F2FE" opacity="0.8" />
          {/* Armored triple thruster bell assembly */}
          <polygon points="20,24 32,24 31,42 21,42" fill="#1E293B" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="48,24 60,24 59,42 49,42" fill="#1E293B" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="29,12 51,12 49,40 31,40" fill="#0F172A" stroke="#FFFFFF" strokeWidth="2" strokeLinejoin="round" />
          <rect x="33" y="20" width="14" height="5" rx="1" fill={color} />
          {/* Upward thrust speed chevrons */}
          <polyline points="12,18 18,12 24,18" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
          <polyline points="56,18 62,12 68,18" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.75" />
        </g>
      )}

      {id === 'grav_vector_thrusters' && (
        <g filter={`url(#${glowId})`}>
          {/* Gravity-well spiral ring being resisted */}
          <circle cx="40" cy="40" r="28" fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="5 5" opacity="0.52" />
          {/* Twin cyan inertial stabilizer barrier arcs */}
          <path d="M16 50 C14 26 28 16 40 16" fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M64 50 C66 26 52 16 40 16" fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M22 46 C22 30 31 23 40 23 C49 23 58 30 58 46" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.82" />
          {/* Vector thruster housing */}
          <polygon points="31,26 49,26 54,48 40,56 26,48" fill="#0F172A" stroke="#FFFFFF" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="35,32 45,32 47,44 40,48 33,44" fill={`${color}44`} stroke={color} strokeWidth="1.6" />
          {/* Vectoring escape exhaust jets */}
          <polygon points="28,48 35,52 20,70" fill={color} opacity="0.88" />
          <polygon points="52,48 45,52 60,70" fill={color} opacity="0.88" />
          <polygon points="36,52 44,52 40,72" fill="#FFFFFF" opacity="0.92" />
          {/* Escape arrow chevron */}
          <polyline points="34,14 40,7 46,14" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
    </svg>
  );
}

const DPAD_ARROWS = [
  { label: 'N', dx: 0, dz: -1, x: '50%', y: '14%', rot: 0 },
  { label: 'S', dx: 0, dz: 1, x: '50%', y: '86%', rot: 180 },
  { label: 'W', dx: -1, dz: 0, x: '14%', y: '50%', rot: -90 },
  { label: 'E', dx: 1, dz: 0, x: '86%', y: '50%', rot: 90 },
] as const;

function TouchDPad({ onMove }: { onMove: (dx: number, dz: number) => void }) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [vec, setVec] = useState<{ x: number; z: number }>({ x: 0, z: 0 });

  const updateFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width * 0.42;
    const rx = (e.clientX - cx) / radius;
    const ry = (e.clientY - cy) / radius;
    const mag = Math.hypot(rx, ry);

    if (mag < 0.16) {
      setVec({ x: 0, z: 0 });
      onMove(0, 0);
      return;
    }

    // Snap angle to crisp 8-directional movement with zero dead-zones
    const angle = Math.atan2(ry, rx);
    const snapped = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
    const dx = Math.abs(Math.cos(snapped)) < 0.1 ? 0 : Math.sign(Math.cos(snapped));
    const dz = Math.abs(Math.sin(snapped)) < 0.1 ? 0 : Math.sign(Math.sin(snapped));
    const norm = Math.hypot(dx, dz) || 1;
    const nx = dx / norm;
    const nz = dz / norm;
    setVec({ x: nx, z: nz });
    onMove(nx, nz);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setVec({ x: 0, z: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Movement D-Pad"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromEvent(e);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        updateFromEvent(e);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        reset();
      }}
      onPointerCancel={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        reset();
      }}
      className="pointer-events-auto relative w-32 h-32 sm:w-36 sm:h-36 rounded-full border-2 border-cyan-400/45 bg-[#060914]/55 backdrop-blur-sm touch-none select-none shrink-0"
      style={{
        boxShadow: '0 0 24px rgba(0,240,255,0.16), inset 0 0 18px rgba(0,240,255,0.10)',
      }}
    >
      {/* Subtle 8-way crosshair rails */}
      <div className="pointer-events-none absolute inset-3 rounded-full border border-cyan-400/20" />
      <div className="pointer-events-none absolute left-1/2 top-3 bottom-3 w-[1px] -translate-x-1/2 bg-cyan-400/18" />
      <div className="pointer-events-none absolute top-1/2 left-3 right-3 h-[1px] -translate-y-1/2 bg-cyan-400/18" />

      {DPAD_ARROWS.map((dir) => {
        const active =
          (dir.dx !== 0 && Math.sign(vec.x) === dir.dx) ||
          (dir.dz !== 0 && Math.sign(vec.z) === dir.dz);
        return (
          <div
            key={dir.label}
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 transition-opacity"
            style={{
              left: dir.x,
              top: dir.y,
              opacity: active ? 1 : 0.42,
              transform: `translate(-50%, -50%) rotate(${dir.rot}deg)`,
            }}
          >
            <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true">
              <polygon
                points="8,1 15,12 1,12"
                fill={active ? '#00F0FF' : 'rgba(0,240,255,0.35)'}
                stroke="#00F0FF"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        );
      })}

      {/* Responsive thumb puck */}
      <div
        className="pointer-events-none absolute w-11 h-11 rounded-full border-2 border-cyan-300 transition-transform duration-75"
        style={{
          left: '50%',
          top: '50%',
          transform: `translate(calc(-50% + ${vec.x * 34}px), calc(-50% + ${vec.z * 34}px))`,
          backgroundColor: vec.x !== 0 || vec.z !== 0 ? 'rgba(0,240,255,0.42)' : 'rgba(0,240,255,0.18)',
          boxShadow: vec.x !== 0 || vec.z !== 0 ? '0 0 18px rgba(0,240,255,0.75)' : '0 0 8px rgba(0,240,255,0.3)',
        }}
      />
    </div>
  );
}

function TouchAimStick({
  onAim,
}: {
  onAim: (active: boolean, dx: number, dz: number) => void;
}) {
  const stickRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastDirRef = useRef<{ x: number; z: number }>({ x: 0, z: -1 });
  const [puck, setPuck] = useState<{ x: number; z: number; active: boolean }>({ x: 0, z: 0, active: false });

  const updateFromEvent = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const radius = rect.width * 0.36;
    const rx = e.clientX - cx;
    const ry = e.clientY - cy;
    const dist = Math.hypot(rx, ry);
    if (dist < 6) {
      setPuck({ x: 0, z: 0, active: true });
      onAim(true, lastDirRef.current.x, lastDirRef.current.z);
      return;
    }
    const clamped = Math.min(radius, dist);
    const nx = rx / dist;
    const nz = ry / dist;
    lastDirRef.current = { x: nx, z: nz };
    setPuck({ x: nx * clamped, z: nz * clamped, active: true });
    onAim(true, nx, nz);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setPuck({ x: 0, z: 0, active: false });
    onAim(false, 0, 0);
  };

  return (
    <div
      ref={stickRef}
      role="application"
      aria-label="Aim Joystick"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        updateFromEvent(e);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        updateFromEvent(e);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        reset();
      }}
      onPointerCancel={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        reset();
      }}
      className="pointer-events-auto relative w-28 h-28 sm:w-32 sm:h-32 rounded-full border-2 border-pink-400/55 bg-[#120718]/60 backdrop-blur-sm touch-none select-none shrink-0"
      style={{
        boxShadow: '0 0 24px rgba(255,0,122,0.22), inset 0 0 18px rgba(255,0,122,0.14)',
      }}
    >
      <div className="pointer-events-none absolute inset-3 rounded-full border border-pink-400/25 border-dashed" />
      <span className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-[8px] font-mono font-bold tracking-widest text-pink-200/75">
        AIM
      </span>
      <div
        className="pointer-events-none absolute w-10 h-10 rounded-full border-2 border-pink-300 flex items-center justify-center"
        style={{
          left: '50%',
          top: '50%',
          transform: `translate(calc(-50% + ${puck.x}px), calc(-50% + ${puck.z}px))`,
          backgroundColor: puck.active ? 'rgba(255,0,122,0.52)' : 'rgba(255,0,122,0.22)',
          boxShadow: puck.active ? '0 0 18px rgba(255,0,122,0.85)' : '0 0 8px rgba(255,0,122,0.3)',
        }}
      >
        <Target className="w-4 h-4 text-white" />
      </div>
    </div>
  );
}

function LeaderboardTable({
  status,
  entries,
  highlightName,
  highlightScore,
  compact = false,
}: {
  status: LeaderboardStatus;
  entries: LeaderboardEntry[];
  highlightName?: string;
  highlightScore?: number;
  compact?: boolean;
}) {
  if (status === 'loading') {
    return (
      <div className="py-4 text-center text-[11px] font-mono text-cyan-300/80">
        SYNCING TOP PROTOCOLS...
      </div>
    );
  }
  if (status === 'offline') {
    return (
      <div className="py-3 text-center text-[11px] font-mono text-slate-400">
        LEADERBOARD OFFLINE · LOCAL MODE ACTIVE
      </div>
    );
  }
  if (entries.length === 0) {
    return (
      <div className="py-4 text-center text-[11px] font-mono text-slate-400">
        NO PROTOCOLS LOGGED YET
      </div>
    );
  }

  return (
    <div className={`overflow-x-auto ${compact ? 'max-h-44 overflow-y-auto' : 'max-h-56 overflow-y-auto'}`}>
      <table className="w-full text-left border-collapse font-mono text-[11px]">
        <thead>
          <tr className="text-[9px] tracking-widest text-slate-400 border-b border-white/10">
            <th className="py-1.5 pr-2 w-8">#</th>
            <th className="py-1.5 pr-2">CALLSIGN</th>
            <th className="py-1.5 pr-2 hidden sm:table-cell">SHAPE</th>
            <th className="py-1.5 pr-2 text-right">WV</th>
            <th className="py-1.5 text-right">SCORE</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, idx) => {
            const isHighlighted =
              highlightName &&
              highlightScore !== undefined &&
              entry.name === highlightName &&
              entry.score === Math.floor(highlightScore);
            const rankColor =
              idx === 0 ? '#FFE066' : idx === 1 ? '#E2E8F0' : idx === 2 ? '#FFB800' : '#94A3B8';
            return (
              <tr
                key={entry.id}
                className={`border-b border-white/5 last:border-b-0 ${isHighlighted ? 'bg-cyan-400/15' : ''}`}
              >
                <td className="py-1.5 pr-2 font-bold tabular-nums" style={{ color: rankColor }}>
                  {idx + 1}
                </td>
                <td className="py-1.5 pr-2 font-semibold text-white truncate max-w-[110px]">
                  {entry.name}
                </td>
                <td
                  className="py-1.5 pr-2 text-[10px] hidden sm:table-cell whitespace-nowrap"
                  style={{ color: shapeBadgeColor(entry.shape) }}
                >
                  {formatShapeShort(entry.shape)}
                </td>
                <td className="py-1.5 pr-2 text-right text-slate-300 tabular-nums">
                  {entry.wave}
                </td>
                <td className="py-1.5 text-right font-bold text-cyan-300 tabular-nums">
                  {entry.score.toLocaleString()}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState>(() => createInitialHudState());
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [mpTab, setMpTab] = useState<'coop' | 'pvp'>('coop');

  // Firebase Live Leaderboard state
  const [lbOpen, setLbOpen] = useState(false);
  const [lbStatus, setLbStatus] = useState<LeaderboardStatus>('idle');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [callsign, setCallsign] = useState<string>(() => getSavedCallsign());
  const [submitting, setSubmitting] = useState(false);
  const [submittedScore, setSubmittedScore] = useState<number | null>(null);
  const [submitFailed, setSubmitFailed] = useState(false);
  const prevPhaseRef = useRef<GamePhase>(GamePhase.MENU);
  const [isCompactHud, setIsCompactHud] = useState<boolean>(() =>
    typeof window !== 'undefined' && (window.innerHeight <= 540 || window.innerWidth <= 950),
  );

  useEffect(() => {
    const updateViewport = () => {
      setIsCompactHud(window.innerHeight <= 540 || window.innerWidth <= 950);
    };
    window.addEventListener('resize', updateViewport);
    return () => window.removeEventListener('resize', updateViewport);
  }, []);

  const loadLeaderboard = async () => {
    setLbStatus('loading');
    const res = await fetchTopScores();
    if (res.ok) {
      setLbEntries(res.entries);
      setLbStatus('ready');
    } else {
      setLbStatus('offline');
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const game = new Game(container, (snapshot) => {
      setHud(snapshot);
    });
    gameRef.current = game;

    // Initialize Firebase anonymously in the background without blocking startup
    initLeaderboard().then((ok) => {
      if (!ok) setLbStatus('offline');
    });

    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, []);

  // Reset submission state & refresh live standings whenever entering Game Over
  useEffect(() => {
    const prev = prevPhaseRef.current;
    prevPhaseRef.current = hud.phase;
    if (hud.phase === GamePhase.GAMEOVER && prev !== GamePhase.GAMEOVER) {
      setSubmittedScore(null);
      setSubmitFailed(false);
      setSubmitting(false);
      loadLeaderboard();
    }
  }, [hud.phase]);

  const handleToggleLeaderboard = () => {
    const next = !lbOpen;
    setLbOpen(next);
    if (next) {
      loadLeaderboard();
    }
  };

  const handleTransmitScore = async () => {
    if (submitting || submittedScore !== null || lbStatus === 'offline') return;
    const cleaned = callsign.trim().toUpperCase().slice(0, 12) || 'ANON';
    setCallsign(cleaned);
    saveCallsign(cleaned);
    setSubmitting(true);
    setSubmitFailed(false);
    const ok = await submitScore(cleaned, hud.score, hud.wave, hud.highestShapeLabel);
    setSubmitting(false);
    if (ok) {
      setSubmittedScore(Math.floor(hud.score));
      await loadLeaderboard();
    } else {
      setSubmitFailed(true);
      setLbStatus('offline');
    }
  };

  const handleCopyCode = () => {
    if (!hud.roomCode) return;
    navigator.clipboard?.writeText(hud.roomCode).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const synthSegments = 16;
  const filledSegments = Math.round((hud.synthesis / 100) * synthSegments);
  const isOverdrive = hud.evolution === EvolutionState.OCTAGON;
  const isPentagon = hud.evolution === EvolutionState.PENTAGON;
  const isCoop = hud.netRole !== NetRole.SOLO;
  const isPvp = hud.mode === GameMode.PVP;
  const currentMeta = FORM_META[hud.form];
  const dashReady = hud.dashCooldownRatio <= 0.01;
  const dashHighlighted = dashReady && (hud.form === ShapeType.CIRCLE || isOverdrive);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#06060C] text-white">
      {/* Isolated WebGL canvas mount */}
      <div ref={mountRef} className="fixed inset-0 z-0" />

      {/* Subtle ambient scanline veil */}
      <div className="pp-scanlines pointer-events-none fixed inset-0 z-10 opacity-35" />

      {/* Non-blocking Toast Notification */}
      {hud.toastAlpha > 0.02 && (
        <div
          className="pointer-events-none fixed top-20 md:top-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-md border border-cyan-400/50 bg-[#090c18]/92 text-xs md:text-sm font-mono tracking-wider text-cyan-200 whitespace-nowrap"
          style={{
            opacity: hud.toastAlpha,
            boxShadow: '0 8px 28px rgba(0, 0, 0, 0.55)',
          }}
        >
          {hud.toastText}
        </div>
      )}

      {/* Transient Evolution / Wave / Boss Banner — higher (top 22%), smaller (14px), unobstructed */}
      {hud.phase !== GamePhase.MENU && hud.bannerAlpha > 0.02 && (
        <div
          className="pointer-events-none fixed top-[22%] left-1/2 -translate-x-1/2 z-[25] font-bold tracking-[0.18em] uppercase text-center whitespace-nowrap"
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: isCompactHud ? '14px' : 'clamp(14px, 2vw, 18px)',
            color: hud.bannerColor,
            opacity: hud.bannerAlpha,
            textShadow: `0 0 12px ${hud.bannerColor}88`,
          }}
        >
          {hud.bannerText}
        </div>
      )}

      {/* Active Gameplay HUD — ultra-compact single strip (< 15% height) on mobile landscape */}
      {hud.phase !== GamePhase.MENU && (
        <>
          <div
            className={
              isCompactHud
                ? 'pointer-events-none fixed top-0 left-0 right-0 z-50 flex flex-col p-1'
                : 'pointer-events-none fixed top-0 left-0 right-0 z-50 flex flex-col p-2 md:p-4'
            }
          >
          {isCompactHud ? (
            /* ===== COMPACT SINGLE-STRIP TOP HUD (MOBILE LANDSCAPE / SHORT VIEWPORTS) ===== */
            <div className="flex flex-col items-center w-full gap-1">
              <div
                className="pointer-events-auto flex items-center justify-between w-full rounded-md bg-[#06060C]/55 backdrop-blur-sm border border-white/10"
                style={{ padding: '4px 8px', gap: '6px', fontSize: 'clamp(9px, 1.4vw, 12px)' }}
              >
                {/* Left: Compact HULL blocks (8px tall) + small active shape badge */}
                <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                  <span className="font-mono font-bold tracking-wider text-slate-300 text-[9px] uppercase">
                    {isCoop ? (hud.netRole === NetRole.CLIENT ? 'P2' : 'P1') : 'HULL'}
                  </span>
                  <div
                    className="flex items-center gap-0.5"
                    role="meter"
                    aria-label="Hull Integrity"
                    aria-valuenow={hud.hp}
                    aria-valuemin={0}
                    aria-valuemax={hud.maxHp}
                  >
                    {Array.from({ length: hud.maxHp }).map((_, i) => {
                      const active = i < hud.hp;
                      const color = hud.localDowned
                        ? '#FF2A4B'
                        : hud.hp <= 1
                          ? '#FF2A4B'
                          : hud.hp === 2
                            ? '#FFB800'
                            : '#00F0FF';
                      return (
                        <div
                          key={i}
                          className="h-[8px] w-2.5 rounded-[1px]"
                          style={{
                            backgroundColor: active ? color : 'rgba(255,255,255,0.12)',
                            boxShadow: active ? `0 0 5px ${color}55` : 'none',
                          }}
                        />
                      );
                    })}
                  </div>
                  <div
                    className="flex items-center gap-1 px-1 py-[1px] rounded border border-white/10 bg-black/35 shrink-0"
                    style={{ borderColor: `${currentMeta.colorCss}55` }}
                  >
                    <ShapeIcon type={hud.form} size={11} />
                    <span
                      className="font-mono font-bold text-[9px] tracking-wider hidden xs:inline sm:inline"
                      style={{ color: isOverdrive ? '#FFE066' : currentMeta.colorCss }}
                    >
                      {isOverdrive ? 'OCT' : currentMeta.name}
                    </span>
                  </div>
                  {hud.absorbShield > 0 && (
                    <span className="font-mono text-[8px] font-bold text-cyan-300 tabular-nums">
                      S{Math.round(hud.absorbShield)}%
                    </span>
                  )}
                  {hud.localDowned && (
                    <span className="font-mono text-[9px] font-bold text-rose-400">
                      {hud.localReviveTimer.toFixed(1)}s
                    </span>
                  )}
                </div>

                {/* Center: Live PVP Scoreboard OR Combined Synthesis + Wave Strip */}
                {isPvp ? (
                  <div
                    className="flex-1 max-w-[260px] min-w-[140px] rounded bg-[#0c0816]/80 border border-pink-400/40 flex items-center justify-between gap-1.5"
                    style={{ padding: '4px 8px' }}
                  >
                    <span className="font-mono font-bold text-[9px] text-cyan-300 tabular-nums whitespace-nowrap">
                      YOU: {hud.pvpMyKills}
                    </span>
                    <span
                      className="font-mono font-extrabold text-[11px] tabular-nums px-1.5 py-[1px] rounded bg-black/55 border border-white/15"
                      style={{ color: hud.pvpTimeLeft <= 10 ? '#FF4D6D' : '#FFE066' }}
                    >
                      {formatTime(hud.pvpTimeLeft)}
                    </span>
                    <span className="font-mono font-bold text-[9px] text-rose-300 tabular-nums whitespace-nowrap">
                      RIVAL: {hud.pvpRivalKills}
                    </span>
                  </div>
                ) : (
                  <div
                    className="flex-1 max-w-[240px] min-w-[105px] rounded bg-black/35 border border-white/10"
                    style={{ padding: '3px 8px' }}
                  >
                    <div className="flex items-center justify-between text-[9px] font-mono font-bold leading-none mb-[2px]">
                      <span
                        className="truncate"
                        style={{
                          color: isOverdrive ? '#FFE066' : isPentagon ? '#00F0FF' : '#e2e8f0',
                        }}
                      >
                        {isOverdrive
                          ? `DRIVE ${hud.overdriveTimer.toFixed(1)}s`
                          : isPentagon
                            ? 'PENTAGON'
                            : 'SYNTH'}
                      </span>
                      <span className="tabular-nums text-slate-200 ml-1">
                        {Math.round(hud.synthesis)}%
                      </span>
                    </div>
                    <div className="w-full h-[5px] bg-white/10 rounded-[1px] overflow-hidden mb-[2px]">
                      <div
                        className="h-full transition-[width] duration-100"
                        style={{
                          width: `${Math.max(0, Math.min(100, hud.synthesis))}%`,
                          backgroundColor: isOverdrive
                            ? '#FFE066'
                            : hud.synthesis >= 50
                              ? '#FFB800'
                              : '#00F0FF',
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5 leading-none">
                      <span className="text-[8px] font-mono text-slate-300 tabular-nums shrink-0">
                        W{hud.wave} • {Math.round(hud.waveProgress * 100)}%
                      </span>
                      <div className="flex-1 h-[2px] bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-[width] duration-150"
                          style={{
                            width: `${Math.max(0, Math.min(100, hud.waveProgress * 100))}%`,
                            background: 'linear-gradient(90deg, #00F0FF 0%, #FFB800 60%, #FF007A 100%)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Right: Compact Score + 24x24 Icon Buttons (all blur on click for clean Spacebar Dash!) */}
                <div className="flex items-center gap-1 shrink-0">
                  <div className="flex flex-col items-end leading-none mr-1">
                    <span className="font-mono font-bold text-white tabular-nums text-[11px]">
                      {hud.score.toLocaleString()}
                    </span>
                    <span className="font-mono text-[8px] text-cyan-300 tabular-nums">
                      x{hud.multiplier}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleAutoAim();
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center border bg-black/40 cursor-pointer shrink-0"
                    style={{
                      color: hud.autoAim ? '#00F0FF' : '#FF77C8',
                      borderColor: hud.autoAim ? 'rgba(0,240,255,0.5)' : 'rgba(255,0,122,0.5)',
                    }}
                    aria-label="Toggle Auto-Aim"
                    title="Auto-Aim"
                  >
                    <Target className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleTouchUi();
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center border bg-black/40 cursor-pointer shrink-0"
                    style={{
                      color: hud.touchUi ? '#00F0FF' : '#94a3b8',
                      borderColor: hud.touchUi ? 'rgba(0,240,255,0.5)' : 'rgba(255,255,255,0.16)',
                    }}
                    aria-label="Toggle Touch Controls"
                    title="Touch Controls"
                  >
                    <Smartphone className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleAutoFire();
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center border bg-black/40 cursor-pointer shrink-0"
                    style={{
                      color: hud.autoFire ? '#00F0FF' : '#94a3b8',
                      borderColor: hud.autoFire ? 'rgba(0,240,255,0.45)' : 'rgba(255,255,255,0.16)',
                    }}
                    aria-label="Toggle Auto-Fire"
                    title="Auto-Fire (F)"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleMute();
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center border border-white/16 bg-black/40 text-slate-200 cursor-pointer shrink-0"
                    aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                  >
                    {hud.muted ? <VolumeX className="w-3 h-3 text-rose-400" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.togglePause();
                    }}
                    className="w-6 h-6 rounded flex items-center justify-center border border-white/16 bg-black/40 text-slate-200 cursor-pointer shrink-0"
                    aria-label="Pause"
                  >
                    {hud.phase === GamePhase.PAUSED ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              {/* Slim, Borderless, Non-Blocking Boss Health Bar right under top-center strip */}
              {hud.boss.active && (() => {
                const isRing = hud.boss.kind === BossKind.RING_DREADNOUGHT;
                const aliveMods = hud.boss.modulesHp.filter((h) => h > 0).length;
                const totalMods = hud.boss.modulesHp.length;
                const corePct = Math.max(0, Math.min(100, (hud.boss.coreHp / Math.max(1, hud.boss.coreMax)) * 100));
                const accent = hud.boss.accentCss || (isRing ? '#FFB800' : '#FF007A');
                const modShort = totalMods >= 8 ? 'TUR' : 'GENS';
                return (
                  <div
                    className="pointer-events-none w-full max-w-[300px] px-2 py-[2px] rounded"
                    style={{ backgroundColor: 'rgba(6, 6, 12, 0.35)' }}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-bold uppercase leading-tight tracking-wider mb-[2px]">
                      <span className="truncate" style={{ color: accent, fontFamily: 'var(--font-display)' }}>
                        {hud.boss.name}
                      </span>
                      <span
                        className="font-mono text-[9px] tabular-nums shrink-0"
                        style={{ color: aliveMods > 0 ? accent : '#FF4455' }}
                      >
                        {totalMods > 0 ? `${modShort} ${aliveMods}/${totalMods}` : `${Math.round(corePct)}%`}
                      </span>
                    </div>
                    <div className="w-full h-[5px] bg-white/12 rounded-[1px] overflow-hidden flex gap-[1px]">
                      {totalMods > 0 && (
                        <div className="flex gap-[1px] h-full" style={{ width: '42%' }}>
                          {hud.boss.modulesHp.map((mHp, idx) => {
                            const pct = Math.max(0, Math.min(100, (mHp / Math.max(1, hud.boss.modulesMax)) * 100));
                            const pipColor = idx % 3 === 0 ? accent : idx % 3 === 1 ? '#00F0FF' : '#FF007A';
                            return (
                              <div key={idx} className="flex-1 h-full bg-white/10">
                                <div className="h-full" style={{ width: `${pct}%`, backgroundColor: pipColor }} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex-1 h-full bg-white/10">
                        <div
                          className="h-full transition-all duration-100"
                          style={{
                            width: `${corePct}%`,
                            background: `linear-gradient(90deg, ${accent} 0%, #FFE066 70%, #FFFFFF 100%)`,
                          }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            /* ===== FULL DESKTOP TOP BAR ===== */
            <div className="flex items-start justify-between gap-2 md:gap-4 w-full">
              {/* Top-Left: Hull Integrity + Form Selector (Desktop) + Co-Op Teammate Status */}
              <div className="pointer-events-auto flex flex-col gap-1.5 min-w-0">
                <div className="pp-hud-panel rounded-md px-2 py-1 md:px-3 md:py-1.5 flex items-center gap-2">
                  <span className="text-[clamp(9px,1.9vw,11px)] font-semibold tracking-wider text-slate-300 uppercase">
                    {isCoop ? (hud.netRole === NetRole.CLIENT ? 'P2' : 'P1') : 'HULL'}
                  </span>
                  <div
                    className="flex items-center gap-1"
                    role="meter"
                    aria-label="Hull Integrity"
                    aria-valuenow={hud.hp}
                    aria-valuemin={0}
                    aria-valuemax={hud.maxHp}
                  >
                    {Array.from({ length: hud.maxHp }).map((_, i) => {
                      const active = i < hud.hp;
                      const color = hud.localDowned
                        ? '#FF2A4B'
                        : hud.hp <= 1
                          ? '#FF2A4B'
                          : hud.hp === 2
                            ? '#FFB800'
                            : '#00F0FF';
                      return (
                        <div
                          key={i}
                          className="h-2.5 md:h-3.5 w-3.5 md:w-5 rounded-[2px] border transition-colors duration-150"
                          style={{
                            borderColor: active ? color : 'rgba(255,255,255,0.16)',
                            backgroundColor: active ? color : 'rgba(255,255,255,0.05)',
                            boxShadow: active ? `0 0 8px ${color}66` : 'none',
                          }}
                        />
                      );
                    })}
                  </div>
                  {hud.localDowned && (
                    <span className="text-[10px] font-mono font-bold text-rose-400">
                      {hud.localReviveTimer.toFixed(1)}s
                    </span>
                  )}
                </div>

                {/* Absorb Shield & Overcharge Capacitor Mini-Pips */}
                {(hud.absorbShield > 0 || hud.upgradeStacks.overcharge_capacitor > 0) && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {hud.absorbShield > 0 && (
                      <div
                        className="pp-hud-panel rounded-md px-2 py-0.5 flex items-center gap-1.5 text-[9px] font-mono"
                        style={{
                          borderColor: hud.absorbShield >= 100 ? 'rgba(0,240,255,0.85)' : 'rgba(0,240,255,0.3)',
                        }}
                      >
                        <span className={hud.absorbShield >= 100 ? 'text-cyan-200 font-bold' : 'text-cyan-300/80'}>
                          {hud.absorbShield >= 100 ? 'SHIELD READY' : 'SHIELD'}
                        </span>
                        <div className="w-12 h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-cyan-300 transition-[width] duration-150"
                            style={{ width: `${Math.min(100, hud.absorbShield)}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {hud.upgradeStacks.overcharge_capacitor > 0 && (
                      <div className="pp-hud-panel rounded-md px-2 py-0.5 text-[9px] font-mono font-bold text-pink-300 border-pink-400/40 tabular-nums">
                        CAP {hud.capacitorCharge}/10
                      </div>
                    )}
                  </div>
                )}

                {/* Teammate Mini Status / Host Waiting Code */}
                {isCoop && hud.peerConnected && (
                  <div className="pp-hud-panel rounded-md px-2 py-0.5 md:px-2.5 md:py-1 flex items-center gap-2 text-[clamp(9px,1.8vw,11px)] font-mono">
                    <span className="text-cyan-200 font-semibold">
                      {hud.netRole === NetRole.CLIENT ? 'P1' : 'P2'}
                    </span>
                    {hud.remoteDowned ? (
                      <span className="text-rose-400 font-bold">
                        DOWN · {hud.remoteReviveTimer.toFixed(1)}s
                      </span>
                    ) : (
                      <span className="text-slate-300 tabular-nums">
                        HP {hud.remoteHp}/{hud.remoteMaxHp}
                      </span>
                    )}
                  </div>
                )}

                {hud.netRole === NetRole.HOST && !hud.peerConnected && hud.roomCode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      handleCopyCode();
                    }}
                    className="pp-hud-panel rounded-md px-2 py-1 flex items-center gap-1.5 text-[10px] font-mono text-cyan-300 cursor-pointer hover:border-cyan-400/60"
                  >
                    <Users className="w-3 h-3" />
                    <span>{hud.roomCode}</span>
                    {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  </button>
                )}

                {/* Desktop Direct Form Selector */}
                {!hud.touchUi && (
                  <div className="hidden md:flex items-center gap-1.5">
                    {[ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE].map((type) => {
                      const meta = FORM_META[type];
                      const active = hud.evolution !== EvolutionState.OCTAGON && hud.form === type;
                      return (
                        <button
                          key={type}
                          type="button"
                          onClick={(e) => {
                            e.currentTarget.blur();
                            gameRef.current?.selectForm(type);
                          }}
                          className="flex items-center gap-1.5 rounded-md px-2.5 py-1 border text-left transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0"
                          style={{
                            backgroundColor: active ? `${meta.colorCss}22` : 'rgba(8,9,18,0.78)',
                            borderColor: active ? meta.colorCss : 'rgba(255,255,255,0.12)',
                            boxShadow: active ? `0 0 12px ${meta.colorCss}38` : 'none',
                          }}
                        >
                          <ShapeIcon type={type} size={16} />
                          <span
                            className="text-[11px] font-semibold tracking-wider"
                            style={{ color: active ? meta.colorCss : '#cbd5e1' }}
                          >
                            [{meta.key}] {meta.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Top-Center: Live PVP Scoreboard OR Synthesis Evolution Bar + Wave Progress + Boss Integrity */}
              <div className="flex flex-col items-center gap-1 flex-1 max-w-[380px]">
                {isPvp ? (
                  <div
                    className="pp-hud-panel w-full rounded-lg px-4 py-2 flex items-center justify-between gap-3"
                    style={{
                      borderColor: 'rgba(255,0,122,0.55)',
                      boxShadow: '0 0 22px rgba(255,0,122,0.22)',
                    }}
                  >
                    <div className="flex flex-col items-start leading-tight">
                      <span className="text-[9px] font-mono tracking-widest text-cyan-300/80">YOU</span>
                      <span className="text-lg font-extrabold font-mono tabular-nums text-cyan-300">
                        {hud.pvpMyKills} <span className="text-[10px] font-semibold">KILLS</span>
                      </span>
                    </div>
                    <div className="flex flex-col items-center">
                      <span className="text-[8px] font-mono tracking-[0.22em] text-pink-300/90">PVP ARENA</span>
                      <span
                        className="text-xl font-extrabold font-mono tabular-nums px-2.5 py-0.5 rounded bg-black/55 border border-white/15"
                        style={{ color: hud.pvpTimeLeft <= 10 ? '#FF4D6D' : '#FFE066' }}
                      >
                        {formatTime(hud.pvpTimeLeft)}
                      </span>
                    </div>
                    <div className="flex flex-col items-end leading-tight">
                      <span className="text-[9px] font-mono tracking-widest text-rose-300/80">RIVAL</span>
                      <span className="text-lg font-extrabold font-mono tabular-nums text-rose-400">
                        {hud.pvpRivalKills} <span className="text-[10px] font-semibold">KILLS</span>
                      </span>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="pp-hud-panel w-full rounded-md px-3 py-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider mb-1">
                        <span
                          className="truncate"
                          style={{
                            color: isOverdrive ? '#FFE066' : isPentagon ? '#00F0FF' : '#e2e8f0',
                          }}
                        >
                          {isOverdrive
                            ? `OVERDRIVE ${hud.overdriveTimer.toFixed(1)}s`
                            : isCoop
                              ? 'TEAM SYNTHESIS'
                              : isPentagon
                                ? 'PENTAGON'
                                : 'SYNTHESIS'}
                        </span>
                        <span className="font-mono tabular-nums text-slate-300 ml-1">
                          {Math.round(hud.synthesis)}%
                        </span>
                      </div>

                      <div className="relative flex items-center gap-1 h-2.5">
                        {Array.from({ length: synthSegments }).map((_, i) => {
                          const filled = i < filledSegments;
                          const segColor = isOverdrive
                            ? '#FFE066'
                            : i >= synthSegments / 2
                              ? '#FFB800'
                              : '#00F0FF';
                          return (
                            <div
                              key={i}
                              className="h-full flex-1 rounded-[1px]"
                              style={{
                                backgroundColor: filled ? segColor : 'rgba(255,255,255,0.08)',
                              }}
                            />
                          );
                        })}
                        <div
                          className="absolute top-[-2px] bottom-[-2px] w-[1.5px] bg-white/80"
                          style={{ left: '50%' }}
                          aria-hidden="true"
                        />
                      </div>
                    </div>

                    <div className="pp-hud-panel w-full rounded-md px-2.5 py-1">
                      <div className="flex items-center justify-between text-[9px] font-mono tracking-widest text-slate-300 mb-0.5">
                        <span>WAVE {hud.wave}</span>
                        <span className="tabular-nums text-cyan-300">
                          {Math.round(hud.waveProgress * 100)}%
                        </span>
                      </div>
                      <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
                        <div
                          className="h-full transition-[width] duration-150"
                          style={{
                            width: `${Math.max(0, Math.min(100, hud.waveProgress * 100))}%`,
                            background: 'linear-gradient(90deg, #00F0FF 0%, #FFB800 60%, #FF007A 100%)',
                          }}
                        />
                      </div>
                    </div>
                  </>
                )}

                {hud.boss.active && (() => {
                  const isRing = hud.boss.kind === BossKind.RING_DREADNOUGHT;
                  const aliveMods = hud.boss.modulesHp.filter((h) => h > 0).length;
                  const totalMods = hud.boss.modulesHp.length;
                  const corePct = Math.round(
                    Math.max(0, Math.min(100, (hud.boss.coreHp / Math.max(1, hud.boss.coreMax)) * 100)),
                  );
                  const accent = hud.boss.accentCss || (isRing ? '#FFB800' : '#FF007A');
                  const labelColor = hud.boss.accentCss || (isRing ? '#FFE066' : '#FF77C8');
                  const modLabel = totalMods >= 8 ? 'TURRETS' : isRing ? 'MODULES' : 'SHIELD GENS';
                  return (
                    <div
                      className="pp-hud-panel w-full rounded-md px-2.5 py-1.5 shadow-lg"
                      style={{
                        borderColor: `${accent}99`,
                        boxShadow: `0 0 18px ${accent}33`,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-bold tracking-[0.14em] mb-1">
                        <span className="truncate uppercase" style={{ color: labelColor, fontFamily: 'var(--font-display)' }}>
                          {hud.boss.name}
                        </span>
                        <span
                          className="font-mono text-[9px] shrink-0 tabular-nums px-1.5 py-[1px] rounded-[2px] border"
                          style={{
                            color: aliveMods > 0 ? labelColor : '#FF4455',
                            borderColor: aliveMods > 0 ? `${accent}66` : 'rgba(255,68,85,0.65)',
                            backgroundColor: aliveMods > 0 ? `${accent}18` : 'rgba(255,68,85,0.16)',
                          }}
                        >
                          {`${modLabel} ${aliveMods}/${totalMods}`}
                        </span>
                      </div>
                      {totalMods > 0 && (
                        <div
                          className="grid gap-1 h-1.5 mb-1.5"
                          style={{ gridTemplateColumns: `repeat(${totalMods}, minmax(0, 1fr))` }}
                        >
                          {hud.boss.modulesHp.map((mHp, idx) => {
                            const pct = Math.max(0, Math.min(100, (mHp / Math.max(1, hud.boss.modulesMax)) * 100));
                            const pipColor = idx % 3 === 0 ? accent : idx % 3 === 1 ? '#00F0FF' : '#FF007A';
                            return (
                              <div key={idx} className="bg-white/10 rounded-[1px] overflow-hidden border border-white/10">
                                <div className="h-full transition-all duration-100" style={{ width: `${pct}%`, backgroundColor: pipColor }} />
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[8.5px] font-mono tracking-wider text-slate-300/90 mb-0.5">
                        <span style={{ color: aliveMods > 0 ? '#94A3B8' : '#FFE066' }}>
                          {aliveMods > 0 ? 'CORE ARMORED (-55% DMG)' : 'CORE EXPOSED!'}
                        </span>
                        <span className="tabular-nums font-semibold text-white">{corePct}%</span>
                      </div>
                      <div className="w-full h-2 bg-white/10 rounded-[2px] overflow-hidden border border-white/10">
                        <div
                          className="h-full transition-all duration-100"
                          style={{
                            width: `${corePct}%`,
                            background: `linear-gradient(90deg, ${accent} 0%, #FFE066 65%, #FFFFFF 100%)`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Top-Right: Score, Multiplier, Wave, Utility Buttons */}
              <div className="pointer-events-auto flex flex-col items-end gap-1.5 shrink-0">
                <div className="pp-hud-panel rounded-md px-3 py-1.5 flex items-center gap-3">
                  <div className="flex flex-col items-end leading-none">
                    <span className="text-[19px] font-bold font-mono tabular-nums text-white">
                      {hud.score.toLocaleString()}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      W{hud.wave} · <span className="text-cyan-300">x{hud.multiplier}</span>
                    </span>
                  </div>
                </div>

                {hud.grazeCombo > 0 && (
                  <div className="pp-hud-panel rounded-md px-2 py-0.5 border-white/35 flex flex-col items-end min-w-[78px]">
                    <span className="text-[10px] font-mono font-bold tracking-wider text-white tabular-nums">
                      GRAZE x{hud.grazeCombo}
                    </span>
                    <div className="w-full h-0.5 bg-white/15 rounded-full overflow-hidden mt-0.5">
                      <div
                        className="h-full bg-white"
                        style={{ width: `${Math.max(0, Math.min(100, hud.grazeComboProgress * 100))}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleAutoAim();
                    }}
                    className="pp-hud-panel rounded-md px-2 py-1 text-[10px] font-mono font-bold flex items-center gap-1 cursor-pointer hover:border-white/35 whitespace-nowrap"
                    style={{
                      color: hud.autoAim ? '#00F0FF' : '#FF77C8',
                      borderColor: hud.autoAim ? 'rgba(0,240,255,0.55)' : 'rgba(255,0,122,0.55)',
                    }}
                    aria-label="Toggle Auto-Aim"
                    title="Auto-Aim On/Off"
                  >
                    <Target className="w-3 h-3" />
                    <span>AUTO-AIM: {hud.autoAim ? 'ON' : 'OFF'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleTouchUi();
                    }}
                    className="pp-hud-panel rounded-md px-2 py-1 text-[10px] font-mono flex items-center gap-1 cursor-pointer hover:border-white/35"
                    style={{
                      color: hud.touchUi ? '#00F0FF' : '#94a3b8',
                      borderColor: hud.touchUi ? 'rgba(0,240,255,0.45)' : undefined,
                    }}
                    aria-label="Toggle Touch Controls"
                    title="Toggle Touch UI"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>TOUCH</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleAutoFire();
                    }}
                    className="pp-hud-panel rounded-md px-2 py-1 text-[10px] font-mono flex items-center gap-1 cursor-pointer hover:border-white/35"
                    style={{ color: hud.autoFire ? '#00F0FF' : '#94a3b8' }}
                    aria-label="Toggle Auto-Fire"
                    title="Auto-Fire (F)"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>{hud.autoFire ? 'AUTO' : 'MAN'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.toggleMute();
                    }}
                    className="pp-hud-panel rounded-md p-1 text-slate-200 cursor-pointer hover:border-white/35"
                    aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                  >
                    {hud.muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      gameRef.current?.togglePause();
                    }}
                    className="pp-hud-panel rounded-md p-1 text-slate-200 cursor-pointer hover:border-white/35"
                    aria-label="Pause"
                  >
                    {hud.phase === GamePhase.PAUSED ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          )}

          </div>

          {/* Bottom Area: Dual-Thumb D-Pad + Aim Joystick + Shape/Dash Cluster OR Minimal Desktop Legend */}
          <div
            className={
              isCompactHud
                ? 'pointer-events-none fixed bottom-0 left-0 right-0 z-20 p-1'
                : 'pointer-events-none fixed bottom-0 left-0 right-0 z-20 p-2 md:p-4'
            }
          >
          {hud.touchUi && (hud.phase === GamePhase.PLAYING || hud.phase === GamePhase.PAUSED) ? (
            <div
              className={`flex items-end justify-between w-full pb-1 px-1 gap-2 transition-opacity ${
                hud.phase === GamePhase.PAUSED ? 'opacity-70' : ''
              }`}
            >
              {/* Bottom-Left 8-Way Neon-Cyan Movement D-Pad */}
              <div
                className={`flex flex-col items-start gap-1 ${
                  hud.phase === GamePhase.PAUSED ? 'pointer-events-none' : ''
                }`}
              >
                <TouchDPad
                  onMove={(dx, dz) => gameRef.current?.setVirtualMove(dx, dz)}
                />
              </div>

              {/* Bottom-Right Thumb-Friendly Action Cluster + Optional Aim Joystick */}
              <div
                className={`flex flex-col items-end gap-2 ${
                  hud.phase === GamePhase.PAUSED ? 'pointer-events-none' : 'pointer-events-auto'
                }`}
                onPointerDown={(e) => e.stopPropagation()}
              >
                {/* 3 Direct-Tap Shape Icons */}
                <div className="flex items-center gap-1.5">
                  {[ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE].map((type) => {
                    const meta = FORM_META[type];
                    const active = hud.evolution !== EvolutionState.OCTAGON && hud.form === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          gameRef.current?.selectForm(type);
                        }}
                        className="w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center border-2 transition-transform active:scale-90 touch-none"
                        style={{
                          backgroundColor: active ? `${meta.colorCss}38` : 'rgba(8,10,20,0.82)',
                          borderColor: active ? meta.colorCss : 'rgba(255,255,255,0.22)',
                          boxShadow: active ? `0 0 14px ${meta.colorCss}66` : 'none',
                        }}
                        aria-label={`Morph to ${meta.name}`}
                      >
                        <ShapeIcon type={type} size={20} />
                      </button>
                    );
                  })}
                </div>

                {/* Primary DASH + SHIFT SHAPE (+ Aim Stick when AUTO-AIM is OFF) */}
                <div className="flex items-end gap-2">
                  <div className="flex flex-col items-center gap-1.5">
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        gameRef.current?.triggerDash();
                      }}
                      className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex flex-col items-center justify-center border-2 font-mono text-[9px] font-bold tracking-wider transition-transform active:scale-90 touch-none"
                      style={{
                        backgroundColor: dashHighlighted
                          ? isOverdrive
                            ? 'rgba(255,224,102,0.3)'
                            : 'rgba(255,0,122,0.32)'
                          : 'rgba(8,10,20,0.78)',
                        borderColor: dashHighlighted
                          ? isOverdrive
                            ? '#FFE066'
                            : '#FF007A'
                          : 'rgba(255,255,255,0.22)',
                        color: dashHighlighted ? '#FFFFFF' : '#94a3b8',
                        boxShadow: dashHighlighted
                          ? `0 0 20px ${isOverdrive ? 'rgba(255,224,102,0.55)' : 'rgba(255,0,122,0.55)'}`
                          : 'none',
                      }}
                    >
                      <Zap className="w-4 h-4 mb-0.5" />
                      DASH
                    </button>
                    {!hud.autoAim && (
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          gameRef.current?.shiftShape();
                        }}
                        className="w-14 h-12 rounded-full flex flex-col items-center justify-center border-2 font-mono text-[8px] font-bold tracking-wider transition-transform active:scale-90 touch-none"
                        style={{
                          backgroundColor: `${currentMeta.colorCss}28`,
                          borderColor: currentMeta.colorCss,
                          color: '#FFFFFF',
                          boxShadow: `0 0 14px ${currentMeta.colorCss}45`,
                        }}
                      >
                        <RefreshCw className="w-3.5 h-3.5 mb-0.5" />
                        SHIFT
                      </button>
                    )}
                  </div>

                  {!hud.autoAim ? (
                    <TouchAimStick
                      onAim={(active, dx, dz) => gameRef.current?.setVirtualAim(active, dx, dz)}
                    />
                  ) : (
                    <button
                      type="button"
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        gameRef.current?.shiftShape();
                      }}
                      className="w-20 h-20 rounded-full flex flex-col items-center justify-center border-2 font-mono text-[10px] font-bold tracking-wider transition-transform active:scale-90 touch-none"
                      style={{
                        backgroundColor: `${currentMeta.colorCss}28`,
                        borderColor: currentMeta.colorCss,
                        color: '#FFFFFF',
                        boxShadow: `0 0 22px ${currentMeta.colorCss}55`,
                      }}
                    >
                      <ShapeIcon type={hud.form} size={28} />
                      <span className="mt-0.5 flex items-center gap-0.5 text-[9px]">
                        <RefreshCw className="w-2.5 h-2.5" />
                        SHIFT
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-end justify-between text-[11px] font-mono text-slate-400/90">
              <div className="flex items-center gap-3 flex-wrap">
                <span>WASD Move</span>
                <span aria-hidden="true">·</span>
                <span>Mouse Aim</span>
                <span aria-hidden="true">·</span>
                <span>1/2/3/RMB/Q/E Morph</span>
                <span aria-hidden="true">·</span>
                <span>Space Dash</span>
              </div>
              {!hud.boss.active && (
                <span className="tabular-nums text-amber-300/90">
                  ARCHITECT {Math.ceil(hud.bossTimer)}s
                </span>
              )}
            </div>
          )}
          </div>
        </>
      )}

      {/* START OVERLAY */}
      {hud.phase === GamePhase.MENU && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-3 md:p-5 overflow-y-auto">
          <div className="pp-overlay-card w-full max-w-3xl rounded-xl p-5 md:p-8 text-center my-auto">
            <div className="text-[10px] md:text-xs font-mono tracking-[0.26em] text-cyan-300 mb-1.5">
              SHAPE UP · 2.5D ARCADE BULLET-HELL
            </div>
            <h1
              className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-white mb-2"
              style={{
                fontFamily: 'var(--font-display)',
                textShadow: '0 0 28px rgba(0, 240, 255, 0.35)',
                textWrap: 'balance',
              }}
            >
              POLYGON PROTOCOL
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl mx-auto mb-5">
              Morph to match incoming fire, charge the Synthesis bar to evolve, and dismantle The Architect — solo or online in 2-player co-op.
            </p>

            {/* 3-Column Visual Legend */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 md:gap-3.5 text-left mb-5">
              {[ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE].map((type) => {
                const meta = FORM_META[type];
                return (
                  <div
                    key={type}
                    className="rounded-lg p-3 border bg-black/35"
                    style={{ borderColor: `${meta.colorCss}44` }}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <ShapeIcon type={type} size={22} />
                      <div>
                        <div
                          className="text-xs font-bold tracking-wider"
                          style={{ color: meta.colorCss, fontFamily: 'var(--font-display)' }}
                        >
                          [{meta.key}] {meta.name}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {meta.label} · {Math.round(meta.speedFactor * 100)}% SPD
                        </div>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">
                      {type === ShapeType.TRIANGLE && 'Piercing lasers · Absorbs Cyan for fire boost.'}
                      {type === ShapeType.SQUARE && 'Flak + Shield · Reflects Amber 2x.'}
                      {type === ShapeType.CIRCLE && 'Shockwave + Dash · Absorbs Magenta.'}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Primary Mode Button: CAMPAIGN: WAVE SURVIVAL */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 mb-5">
              <button
                type="button"
                onClick={() => gameRef.current?.startGame()}
                className="w-full sm:w-auto px-7 py-3 rounded-lg text-sm md:text-base font-bold tracking-[0.12em] text-[#06060C] bg-[#00F0FF] hover:bg-[#5df7ff] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  fontFamily: 'var(--font-display)',
                  boxShadow: '0 0 26px rgba(0,240,255,0.42)',
                }}
              >
                CAMPAIGN: WAVE SURVIVAL
              </button>
              <button
                type="button"
                onClick={() => gameRef.current?.toggleMute()}
                className="w-full sm:w-auto px-4 py-3 rounded-lg text-xs font-mono text-slate-200 border border-white/15 hover:border-white/35 bg-white/5 cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                {hud.muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
                {hud.muted ? 'MUTED' : 'AUDIO ON'}
              </button>
            </div>

            {/* PeerJS Multiplayer Lobby: CO-OP LINK & PVP ARENA */}
            <div className="rounded-lg border border-cyan-400/25 bg-black/45 p-3.5 text-left">
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMpTab('coop')}
                    className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
                      mpTab === 'coop' && !hud.pvpInLobby
                        ? 'bg-cyan-400/20 border-cyan-400/60 text-cyan-200'
                        : 'bg-black/40 border-white/15 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5" />
                    CO-OP LINK
                  </button>
                  <button
                    type="button"
                    onClick={() => setMpTab('pvp')}
                    className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold tracking-wider flex items-center gap-1.5 border cursor-pointer transition-colors ${
                      mpTab === 'pvp' || hud.pvpInLobby
                        ? 'bg-pink-500/25 border-pink-400/70 text-pink-200'
                        : 'bg-black/40 border-white/15 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Swords className="w-3.5 h-3.5" />
                    PVP ARENA
                  </button>
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  {mpTab === 'pvp' || hud.pvpInLobby
                    ? '1–2 Min Deathmatch · Chromatic Absorb · Live Hazards'
                    : 'Shared Synthesis · Dual Overdrive · Revive'}
                </span>
              </div>

              {hud.pvpInLobby && hud.mode === GameMode.PVP ? (
                /* Active PVP Lobby Room */
                <div className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-pink-950/25 border border-pink-400/35 rounded-md px-3 py-2">
                    <div className="text-xs font-mono text-pink-200">
                      ROOM: <strong className="text-white tracking-wider">{hud.roomCode || 'LINKED'}</strong>
                      <span className={`ml-2 text-[10px] font-bold ${hud.peerConnected ? 'text-emerald-300' : 'text-amber-300'}`}>
                        {hud.peerConnected ? '2/2 CONNECTED' : '1/2 WAITING FOR RIVAL'}
                      </span>
                    </div>
                    {hud.roomCode && (
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="flex items-center gap-1 text-[11px] font-mono text-cyan-200 hover:text-white cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'COPIED' : 'COPY CODE'}
                      </button>
                    )}
                  </div>

                  {/* Match Duration Selector */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-mono tracking-widest text-slate-300">
                      MATCH DURATION
                    </span>
                    <div className="flex items-center gap-1.5">
                      {([60, 120] as const).map((sec) => {
                        const active = hud.pvpDurationSec === sec;
                        const isHost = hud.netRole === NetRole.HOST;
                        return (
                          <button
                            key={sec}
                            type="button"
                            disabled={!isHost}
                            onClick={() => gameRef.current?.setPvpDuration(sec)}
                            className={`px-3 py-1.5 rounded text-[11px] font-mono font-bold border transition-colors ${
                              active
                                ? 'bg-amber-400/25 border-amber-400 text-amber-200'
                                : 'bg-black/45 border-white/15 text-slate-400 hover:text-white'
                            } ${isHost ? 'cursor-pointer' : 'cursor-default opacity-80'}`}
                          >
                            {sec === 60 ? '1 MIN' : '2 MIN'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    {hud.netRole === NetRole.HOST ? (
                      <button
                        type="button"
                        disabled={!hud.peerConnected}
                        onClick={() => gameRef.current?.startPvpMatch()}
                        className="flex-1 py-2.5 px-4 rounded-md text-xs font-mono font-extrabold tracking-[0.14em] bg-pink-500 hover:bg-pink-400 text-white cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
                        style={{ boxShadow: hud.peerConnected ? '0 0 20px rgba(255,0,122,0.45)' : 'none' }}
                      >
                        {hud.peerConnected ? 'START PVP MATCH' : 'WAITING FOR OPPONENT...'}
                      </button>
                    ) : (
                      <div className="flex-1 py-2.5 px-4 rounded-md text-xs font-mono font-bold tracking-widest text-center bg-black/50 border border-pink-400/35 text-pink-200 animate-pulse">
                        WAITING FOR HOST TO START...
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => gameRef.current?.leaveCoopRoom()}
                      className="px-4 py-2.5 rounded-md text-xs font-mono tracking-wider border border-white/20 text-slate-300 hover:bg-white/10 cursor-pointer"
                    >
                      LEAVE
                    </button>
                  </div>
                </div>
              ) : (
                /* Host / Join Form */
                <>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    {mpTab === 'pvp' ? (
                      <button
                        type="button"
                        onClick={() => gameRef.current?.hostPvpRoom()}
                        className="px-4 py-2 rounded-md text-xs font-mono font-bold tracking-wider bg-pink-500/25 hover:bg-pink-500/40 border border-pink-400/60 text-pink-100 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        HOST PVP ROOM
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => gameRef.current?.hostCoopRoom()}
                        className="px-4 py-2 rounded-md text-xs font-mono font-bold tracking-wider bg-white/10 hover:bg-cyan-400/25 border border-cyan-400/40 text-cyan-200 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        HOST CO-OP ROOM
                      </button>
                    )}

                    <div className="flex-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={joinInput}
                        onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                        placeholder="ROOM ID (E.G. POLY-4829)"
                        maxLength={10}
                        className="flex-1 min-w-0 px-3 py-2 rounded-md bg-black/60 border border-white/15 text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400"
                      />
                      <button
                        type="button"
                        onClick={() => gameRef.current?.joinCoopRoom(joinInput)}
                        disabled={hud.netStatus === 'connecting'}
                        className="px-4 py-2 rounded-md text-xs font-mono font-bold tracking-wider bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-100 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {hud.netStatus === 'connecting' ? 'LINKING...' : 'CONNECT'}
                      </button>
                    </div>
                  </div>

                  {hud.roomCode && hud.netStatus === 'waiting' && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 text-xs font-mono text-cyan-200 bg-cyan-950/30 border border-cyan-400/30 rounded px-3 py-1.5">
                      <span>ROOM: <strong>{hud.roomCode}</strong> · Waiting for P2</span>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="flex items-center gap-1 text-[11px] hover:text-white cursor-pointer"
                      >
                        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied ? 'COPIED' : 'COPY'}
                      </button>
                    </div>
                  )}
                </>
              )}

              {hud.netError && (
                <div className="mt-2 text-[11px] font-mono text-rose-400">
                  {hud.netError}
                </div>
              )}
            </div>

            {/* Collapsible Live Global Leaderboard Panel */}
            <div className="mt-3 rounded-lg border border-amber-400/25 bg-black/45 overflow-hidden text-left">
              <button
                type="button"
                onClick={handleToggleLeaderboard}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-mono font-semibold tracking-widest text-amber-300 hover:bg-white/5 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  TOP PROTOCOLS · GLOBAL
                </span>
                {lbOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {lbOpen && (
                <div className="px-3.5 pb-3 pt-1 border-t border-white/10">
                  <LeaderboardTable status={lbStatus} entries={lbEntries} />
                  {lbStatus === 'ready' && (
                    <div className="mt-2 flex justify-end">
                      <button
                        type="button"
                        onClick={loadLeaderboard}
                        className="text-[10px] font-mono text-slate-400 hover:text-cyan-300 cursor-pointer"
                      >
                        REFRESH
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {hud.bestScore > 0 && (
              <div className="text-[11px] font-mono text-slate-400 mt-3 tabular-nums">
                LOCAL BEST · {hud.bestScore.toLocaleString()}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Upgrade Badges: tucked left above D-Pad (9px, 0.7 opacity) on compact/mobile screens; bottom-center on desktop */}
      {hud.phase === GamePhase.PLAYING && !hud.upgradeOpen && (
        (() => {
          const owned = UPGRADE_CATALOG.filter((u) => (hud.upgradeStacks[u.id] || 0) > 0);
          if (owned.length === 0) return null;
          if (isCompactHud) {
            return (
              <div
                className={`pointer-events-none fixed left-2 z-[18] flex flex-wrap gap-1 max-w-[165px] opacity-70 ${
                  hud.touchUi ? 'bottom-[148px]' : 'bottom-2'
                }`}
              >
                {owned.map((u) => (
                  <div
                    key={u.id}
                    className="px-1.5 py-[1px] rounded bg-black/55 border text-[9px] font-mono font-bold tracking-wide tabular-nums leading-tight"
                    style={{
                      borderColor: `${u.accentCss}55`,
                      color: u.accentCss,
                    }}
                  >
                    {u.shortTag} ×{hud.upgradeStacks[u.id]}
                  </div>
                ))}
              </div>
            );
          }
          return (
            <div className="pointer-events-none fixed bottom-2 left-1/2 -translate-x-1/2 z-[18] flex items-center gap-1.5 flex-wrap justify-center max-w-[70vw]">
              {owned.map((u) => (
                <div
                  key={u.id}
                  className="px-2 py-0.5 rounded bg-black/65 border text-[9px] font-mono font-bold tracking-wider tabular-nums"
                  style={{
                    borderColor: `${u.accentCss}66`,
                    color: u.accentCss,
                  }}
                >
                  {u.shortTag} ×{hud.upgradeStacks[u.id]}
                </div>
              ))}
            </div>
          );
        })()
      )}

      {/* BETWEEN-WAVE ROGUELIKE UPGRADE OVERLAY (GRAPHIC-DOMINANT) */}
      {hud.phase === GamePhase.PLAYING && hud.upgradeOpen && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-2.5 sm:p-5 bg-[#06060C]/62 backdrop-blur-[4px]">
          <div className="w-full max-w-3xl text-center">
            <div className="text-[9px] sm:text-[11px] font-mono tracking-[0.28em] text-cyan-300 mb-0.5">
              WAVE {hud.wave} COMPLETE · TIME DILATION
            </div>
            <h2
              className="text-xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-white mb-3 sm:mb-5"
              style={{
                fontFamily: 'var(--font-display)',
                textShadow: '0 0 24px rgba(0,240,255,0.45)',
              }}
            >
              PROTOCOL UPGRADE
            </h2>

            {hud.upgradeWaitingForPeer ? (
              <div className="pp-overlay-card rounded-xl px-6 py-8 max-w-md mx-auto">
                <div className="text-sm font-mono font-bold tracking-widest text-cyan-300 animate-pulse">
                  SYNCING WITH TEAMMATE...
                </div>
                <p className="text-xs font-mono text-slate-400 mt-2">
                  Waiting for co-op partner to lock in their upgrade.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
                {hud.upgradeChoices.map((card, idx) => {
                  const stacks = hud.upgradeStacks[card.id] || 0;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => gameRef.current?.selectUpgrade(idx)}
                      className="group relative flex flex-row sm:flex-col items-center sm:items-stretch text-left sm:text-center rounded-xl p-3 sm:p-4 bg-[#0b0e1d]/90 backdrop-blur-md border transition-all duration-150 cursor-pointer hover:-translate-y-1 active:scale-[0.98] gap-3 sm:gap-0"
                      style={{
                        borderColor: `${card.accentCss}77`,
                        boxShadow: `0 10px 30px rgba(0,0,0,0.58), inset 0 0 28px ${card.accentCss}14`,
                      }}
                    >
                      {/* Compact Top-Right Key Badge */}
                      <div className="absolute top-2 right-2 flex items-center gap-1">
                        {stacks > 0 && (
                          <span className="text-[8px] sm:text-[9px] font-mono font-bold text-amber-300 bg-black/55 px-1.5 py-0.5 rounded tabular-nums">
                            L{stacks}→{stacks + 1}
                          </span>
                        )}
                        <span
                          className="text-[9px] sm:text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-black/60 border"
                          style={{
                            borderColor: `${card.accentCss}66`,
                            color: card.accentCss,
                          }}
                        >
                          [{idx + 1}]
                        </span>
                      </div>

                      {/* Large Dominant SVG Illustration inside Radial Neon Glow Ring */}
                      <div
                        className="relative flex items-center justify-center w-20 h-20 sm:w-full sm:h-32 md:h-36 rounded-lg shrink-0 sm:mb-3 border border-white/5"
                        style={{
                          background: `radial-gradient(circle at 50% 50%, ${card.accentCss}36 0%, ${card.accentCss}10 48%, rgba(6,6,12,0.2) 78%)`,
                        }}
                      >
                        <div
                          className="pointer-events-none absolute w-16 h-16 sm:w-24 sm:h-24 rounded-full border opacity-45 group-hover:scale-110 transition-transform duration-200"
                          style={{ borderColor: card.accentCss }}
                        />
                        <div className="group-hover:scale-105 transition-transform duration-200">
                          <UpgradeGraphic id={card.id} color={card.accentCss} />
                        </div>
                      </div>

                      {/* Crisp Title + 2 Punchy Stat Lines */}
                      <div className="flex-1 flex flex-col justify-between min-w-0">
                        <div>
                          <div
                            className="text-[8px] sm:text-[9px] font-mono font-bold tracking-[0.2em] mb-0.5 opacity-85"
                            style={{ color: card.accentCss }}
                          >
                            {card.category}
                          </div>
                          <div
                            className="text-sm sm:text-base font-extrabold tracking-wide text-white leading-tight mb-1.5"
                            style={{ fontFamily: 'var(--font-display)' }}
                          >
                            {card.name}
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <div
                              className="text-[11px] sm:text-xs font-mono font-bold tracking-wide"
                              style={{ color: card.accentCss }}
                            >
                              {card.stat1}
                            </div>
                            <div className="text-[10px] sm:text-[11px] font-mono font-semibold text-slate-200 tracking-wide">
                              {card.stat2}
                            </div>
                          </div>
                        </div>

                        <div
                          className="mt-2.5 sm:mt-3.5 pt-1.5 border-t text-[9px] sm:text-[10px] font-mono font-bold tracking-widest flex items-center justify-between"
                          style={{
                            borderColor: `${card.accentCss}30`,
                            color: card.accentCss,
                          }}
                        >
                          <span>INSTALL MODULE</span>
                          <span className="group-hover:translate-x-1 transition-transform">→</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY (z-40 sits below top HUD z-50 so all top-bar toggles remain clickable) */}
      {hud.phase === GamePhase.PAUSED && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4 bg-[#06060C]/45 backdrop-blur-[2px] overflow-y-auto">
          <div className="pp-overlay-card w-full max-w-sm rounded-xl p-4 sm:p-6 text-center my-auto">
            <h2
              className="text-3xl font-bold tracking-wider text-white mb-2"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              PAUSED
            </h2>
            <p className="text-xs font-mono text-slate-400 mb-4">
              {isPvp
                ? `PVP DEATHMATCH · ${formatTime(hud.pvpTimeLeft)} · YOU ${hud.pvpMyKills} - ${hud.pvpRivalKills} RIVAL`
                : `WAVE ${hud.wave} · SCORE ${hud.score.toLocaleString()}`}
            </p>

            {/* Interactive Control & Utility Toggle Pills inside Pause Menu */}
            <div className="grid grid-cols-2 gap-1.5 mb-4">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  gameRef.current?.toggleAutoAim();
                }}
                className="rounded-md px-2.5 py-2 text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 border bg-black/45 cursor-pointer hover:bg-white/10"
                style={{
                  color: hud.autoAim ? '#00F0FF' : '#FF77C8',
                  borderColor: hud.autoAim ? 'rgba(0,240,255,0.55)' : 'rgba(255,0,122,0.55)',
                }}
                aria-label="Toggle Auto-Aim"
              >
                <Target className="w-3.5 h-3.5 shrink-0" />
                <span>AIM: {hud.autoAim ? 'AUTO' : 'MAN'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  gameRef.current?.toggleTouchUi();
                }}
                className="rounded-md px-2.5 py-2 text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 border bg-black/45 cursor-pointer hover:bg-white/10"
                style={{
                  color: hud.touchUi ? '#00F0FF' : '#cbd5e1',
                  borderColor: hud.touchUi ? 'rgba(0,240,255,0.55)' : 'rgba(255,255,255,0.2)',
                }}
                aria-label="Toggle Touch Controls"
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                <span>{hud.touchUi ? 'TOUCH: ON' : 'KEY / MOUSE'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  gameRef.current?.toggleAutoFire();
                }}
                className="rounded-md px-2.5 py-2 text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 border bg-black/45 cursor-pointer hover:bg-white/10"
                style={{
                  color: hud.autoFire ? '#00F0FF' : '#cbd5e1',
                  borderColor: hud.autoFire ? 'rgba(0,240,255,0.55)' : 'rgba(255,255,255,0.2)',
                }}
                aria-label="Toggle Auto-Fire"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span>FIRE: {hud.autoFire ? 'AUTO' : 'MAN'}</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  gameRef.current?.toggleMute();
                }}
                className="rounded-md px-2.5 py-2 text-[10px] font-mono font-bold flex items-center justify-center gap-1.5 border bg-black/45 cursor-pointer hover:bg-white/10"
                style={{
                  color: hud.muted ? '#fb7185' : '#00F0FF',
                  borderColor: hud.muted ? 'rgba(244,63,94,0.55)' : 'rgba(0,240,255,0.45)',
                }}
                aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
              >
                {hud.muted ? (
                  <VolumeX className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>AUDIO: {hud.muted ? 'OFF' : 'ON'}</span>
              </button>
            </div>

            <div className="mb-4 text-left">
              <div className="flex items-center justify-between text-xs font-mono text-slate-300 mb-1.5">
                <span>AUDIO VOLUME</span>
                <span className="tabular-nums">{Math.round(hud.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={hud.muted ? 0 : hud.volume}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (hud.muted && val > 0) gameRef.current?.toggleMute();
                  gameRef.current?.setVolume(val);
                }}
                className="w-full accent-cyan-400 cursor-pointer"
              />
            </div>

            {(() => {
              const owned = UPGRADE_CATALOG.filter((u) => (hud.upgradeStacks[u.id] || 0) > 0);
              if (owned.length === 0) return null;
              return (
                <div className="mb-4 text-left">
                  <div className="text-[10px] font-mono tracking-widest text-slate-400 mb-1.5">
                    INSTALLED MODULES ({owned.length})
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    {owned.map((u) => (
                      <span
                        key={u.id}
                        className="px-2 py-0.5 rounded bg-black/55 border text-[10px] font-mono font-bold tabular-nums"
                        style={{ borderColor: `${u.accentCss}55`, color: u.accentCss }}
                      >
                        {u.shortTag} ×{hud.upgradeStacks[u.id]}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.currentTarget.blur();
                  gameRef.current?.togglePause();
                }}
                className="w-full py-2.5 rounded-lg text-sm font-bold tracking-widest bg-[#00F0FF] text-[#06060C] hover:bg-[#5df7ff] cursor-pointer"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                RESUME [P]
              </button>
              <button
                type="button"
                onClick={() => gameRef.current?.startGame()}
                className="w-full py-2.5 rounded-lg text-xs font-mono tracking-widest border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                RESTART PROTOCOL [R]
              </button>
              {isCoop && (
                <button
                  type="button"
                  onClick={() => gameRef.current?.leaveCoopRoom()}
                  className="w-full py-2 rounded-lg text-xs font-mono tracking-widest border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                >
                  {isPvp ? 'LEAVE PVP MATCH' : 'LEAVE CO-OP ROOM'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* PVP Respawn Countdown Badge */}
      {isPvp && hud.phase === GamePhase.PLAYING && !hud.pvpMatchComplete && hud.pvpRespawnTimer > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[28] flex items-center justify-center">
          <div className="px-6 py-3 rounded-xl border border-rose-400/60 bg-[#0b0714]/85 backdrop-blur-sm text-center shadow-2xl">
            <div className="text-[10px] font-mono tracking-[0.25em] text-rose-300 mb-0.5">
              SHIP DESTROYED
            </div>
            <div
              className="text-2xl font-extrabold font-mono text-white tabular-nums"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              RESPAWNING {hud.pvpRespawnTimer.toFixed(1)}s
            </div>
          </div>
        </div>
      )}

      {/* PVP MATCH COMPLETE VICTORY SCREEN */}
      {isPvp && hud.pvpMatchComplete && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#06060C]/75 backdrop-blur-sm">
          <div className="pp-overlay-card w-full max-w-md rounded-xl p-6 text-center">
            <div className="text-[10px] font-mono tracking-[0.28em] text-pink-300 mb-1">
              PVP MATCH COMPLETE
            </div>
            <h2
              className="text-3xl md:text-4xl font-extrabold tracking-wider mb-5"
              style={{
                fontFamily: 'var(--font-display)',
                color:
                  hud.pvpWinner === 'you'
                    ? '#00F0FF'
                    : hud.pvpWinner === 'rival'
                      ? '#FF4D6D'
                      : '#FFE066',
                textShadow:
                  hud.pvpWinner === 'you'
                    ? '0 0 26px rgba(0,240,255,0.45)'
                    : hud.pvpWinner === 'rival'
                      ? '0 0 26px rgba(255,77,109,0.45)'
                      : '0 0 26px rgba(255,224,102,0.45)',
              }}
            >
              {hud.pvpWinner === 'you'
                ? 'VICTORY'
                : hud.pvpWinner === 'rival'
                  ? 'DEFEAT'
                  : 'DRAW'}
            </h2>

            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="rounded-lg bg-cyan-950/30 border border-cyan-400/40 p-3">
                <div className="text-[10px] font-mono text-cyan-300/80">YOU</div>
                <div className="text-3xl font-extrabold font-mono text-cyan-300 tabular-nums mt-0.5">
                  {hud.pvpMyKills}
                </div>
                <div className="text-[9px] font-mono text-slate-400 tracking-widest">KILLS</div>
              </div>
              <div className="rounded-lg bg-rose-950/30 border border-rose-400/40 p-3">
                <div className="text-[10px] font-mono text-rose-300/80">RIVAL</div>
                <div className="text-3xl font-extrabold font-mono text-rose-400 tabular-nums mt-0.5">
                  {hud.pvpRivalKills}
                </div>
                <div className="text-[9px] font-mono text-slate-400 tracking-widest">KILLS</div>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => gameRef.current?.rematchPvp()}
                className="w-full py-3 rounded-lg text-sm font-extrabold tracking-[0.16em] text-[#06060C] bg-[#00F0FF] hover:bg-[#5df7ff] cursor-pointer transition-colors"
                style={{
                  fontFamily: 'var(--font-display)',
                  boxShadow: '0 0 24px rgba(0,240,255,0.42)',
                }}
              >
                REMATCH
              </button>
              <button
                type="button"
                onClick={() => gameRef.current?.leaveCoopRoom()}
                className="w-full py-2.5 rounded-lg text-xs font-mono tracking-widest border border-white/20 text-slate-200 hover:bg-white/10 cursor-pointer"
              >
                LEAVE TO MENU
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER OVERLAY */}
      {hud.phase === GamePhase.GAMEOVER && !isPvp && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-3 md:p-4 overflow-y-auto">
          <div className="pp-overlay-card w-full max-w-lg rounded-xl p-5 md:p-6 text-center my-auto">
            <div className="text-[10px] md:text-xs font-mono tracking-[0.25em] text-rose-400 mb-1">
              HULL BREACHED
            </div>
            <h2
              className="text-2xl md:text-4xl font-extrabold tracking-tight text-white mb-4"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              PROTOCOL TERMINATED
            </h2>

            <div className="grid grid-cols-2 gap-2 text-left mb-4">
              <div className="rounded-lg bg-black/40 border border-white/10 p-2.5">
                <div className="text-[9px] font-mono text-slate-400">FINAL SCORE</div>
                <div className="text-xl md:text-2xl font-bold font-mono tabular-nums text-cyan-300 mt-0.5">
                  {hud.score.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-black/40 border border-white/10 p-2.5">
                <div className="text-[9px] font-mono text-slate-400">BEST SCORE</div>
                <div className="text-xl md:text-2xl font-bold font-mono tabular-nums text-amber-300 mt-0.5">
                  {hud.bestScore.toLocaleString()}
                </div>
              </div>
              <div className="rounded-lg bg-black/40 border border-white/10 p-2.5">
                <div className="text-[9px] font-mono text-slate-400">SURVIVAL TIME</div>
                <div className="text-base font-bold font-mono tabular-nums text-white mt-0.5">
                  {formatTime(hud.survivalTime)}
                </div>
              </div>
              <div className="rounded-lg bg-black/40 border border-white/10 p-2.5">
                <div className="text-[9px] font-mono text-slate-400">ABSORBED / GRAZES</div>
                <div className="text-base font-bold font-mono tabular-nums text-pink-400 mt-0.5">
                  {hud.bulletsAbsorbed} <span className="text-slate-400 text-xs">/</span>{' '}
                  <span className="text-white">{hud.grazeCount}</span>
                </div>
              </div>
              <div className="col-span-2 rounded-lg bg-black/40 border border-white/10 p-2.5 flex items-center justify-between">
                <div>
                  <div className="text-[9px] font-mono text-slate-400">HIGHEST SHAPE REACHED</div>
                  <div className="text-xs md:text-sm font-bold tracking-wider text-amber-300 mt-0.5">
                    {hud.highestShapeLabel}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[9px] font-mono text-slate-400">WAVE / DEFEATED</div>
                  <div className="text-xs md:text-sm font-mono tabular-nums text-slate-200 mt-0.5">
                    W{hud.wave} · {hud.enemiesDefeated}
                  </div>
                </div>
              </div>
            </div>

            {/* Global Leaderboard Submission */}
            <div className="rounded-lg border border-amber-400/25 bg-black/45 p-3 text-left mb-4">
              <div className="flex items-center justify-between text-[10px] font-mono font-semibold tracking-widest text-amber-300 mb-2">
                <span className="flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5" />
                  GLOBAL LEADERBOARD
                </span>
                {submittedScore !== null && (
                  <span className="text-emerald-400 flex items-center gap-1">
                    <Check className="w-3 h-3" /> TRANSMITTED
                  </span>
                )}
              </div>

              {lbStatus !== 'offline' ? (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 mb-2.5">
                  <input
                    type="text"
                    value={callsign}
                    onChange={(e) => {
                      const val = e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9 _-]/g, '')
                        .slice(0, 12);
                      setCallsign(val);
                      saveCallsign(val);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleTransmitScore();
                    }}
                    placeholder="CALLSIGN (MAX 12)"
                    maxLength={12}
                    disabled={submittedScore !== null || submitting}
                    className="flex-1 min-w-0 px-3 py-2 rounded-md bg-black/65 border border-cyan-400/35 text-xs font-mono tracking-wider text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400 disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={handleTransmitScore}
                    disabled={submittedScore !== null || submitting}
                    className="px-3.5 py-2 rounded-md text-xs font-mono font-bold tracking-wider flex items-center justify-center gap-1.5 bg-amber-400/20 hover:bg-amber-400/35 border border-amber-400/60 text-amber-200 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Send className="w-3 h-3" />
                    {submittedScore !== null
                      ? 'LOGGED'
                      : submitting
                        ? 'SENDING...'
                        : 'TRANSMIT SCORE'}
                  </button>
                </div>
              ) : (
                submitFailed && (
                  <div className="text-[10px] font-mono text-rose-400 mb-2">
                    Unable to reach leaderboard server right now.
                  </div>
                )
              )}

              <LeaderboardTable
                status={lbStatus}
                entries={lbEntries}
                highlightName={submittedScore !== null ? callsign || 'ANON' : undefined}
                highlightScore={submittedScore ?? undefined}
                compact
              />
            </div>

            <button
              type="button"
              onClick={() => gameRef.current?.startGame()}
              className="w-full py-3 rounded-lg text-sm md:text-base font-bold tracking-[0.14em] text-[#06060C] bg-[#00F0FF] hover:bg-[#5df7ff] transition-colors cursor-pointer"
              style={{
                fontFamily: 'var(--font-display)',
                boxShadow: '0 0 24px rgba(0,240,255,0.4)',
              }}
            >
              PLAY AGAIN [R]
            </button>
          </div>
        </div>
      )}

      {/* WebGL Error Fallback */}
      {hud.glError && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-md border border-rose-500/50 bg-[#1a0910] px-4 py-2 text-xs font-mono text-rose-200">
          {hud.glError}
        </div>
      )}
    </div>
  );
}
