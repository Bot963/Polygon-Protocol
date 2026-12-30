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
  EvolutionState,
  FORM_META,
  GamePhase,
  HudState,
  NetRole,
  ShapeType,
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

  // Firebase Live Leaderboard state
  const [lbOpen, setLbOpen] = useState(false);
  const [lbStatus, setLbStatus] = useState<LeaderboardStatus>('idle');
  const [lbEntries, setLbEntries] = useState<LeaderboardEntry[]>([]);
  const [callsign, setCallsign] = useState<string>(() => getSavedCallsign());
  const [submitting, setSubmitting] = useState(false);
  const [submittedScore, setSubmittedScore] = useState<number | null>(null);
  const [submitFailed, setSubmitFailed] = useState(false);
  const prevPhaseRef = useRef<GamePhase>(GamePhase.MENU);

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

      {/* Active Gameplay HUD — compact clamp() sizing for < 10% height on mobile */}
      {hud.phase !== GamePhase.MENU && (
        <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2 md:p-4">
          {/* Top Bar */}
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
                    const color =
                      hud.localDowned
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
                  onClick={handleCopyCode}
                  className="pp-hud-panel rounded-md px-2 py-1 flex items-center gap-1.5 text-[10px] font-mono text-cyan-300 cursor-pointer hover:border-cyan-400/60"
                >
                  <Users className="w-3 h-3" />
                  <span>{hud.roomCode}</span>
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                </button>
              )}

              {/* Desktop Direct Form Selector (Hidden on compact touch screens to free arena view) */}
              {!hud.touchUi && (
                <div className="hidden md:flex items-center gap-1.5">
                  {[ShapeType.TRIANGLE, ShapeType.SQUARE, ShapeType.CIRCLE].map((type) => {
                    const meta = FORM_META[type];
                    const active = hud.evolution !== EvolutionState.OCTAGON && hud.form === type;
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => gameRef.current?.selectForm(type)}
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

            {/* Top-Center: Synthesis Evolution Bar */}
            <div className="flex flex-col items-center gap-1 flex-1 max-w-[180px] sm:max-w-[260px] md:max-w-[340px]">
              <div className="pp-hud-panel w-full rounded-md px-2 py-1 md:px-3 md:py-1.5">
                <div className="flex items-center justify-between text-[clamp(8.5px,1.7vw,11px)] font-semibold tracking-wider mb-1">
                  <span
                    className="truncate"
                    style={{
                      color: isOverdrive
                        ? '#FFE066'
                        : isPentagon
                          ? '#00F0FF'
                          : '#e2e8f0',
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

                <div className="relative flex items-center gap-0.5 md:gap-1 h-2 md:h-2.5">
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

              {/* Boss Health Bar — THE ARCHITECT */}
              {hud.boss.active && (
                <div className="pp-hud-panel w-full rounded-md px-2 py-1 border-amber-400/40">
                  <div className="flex items-center justify-between text-[9px] md:text-[10px] font-semibold tracking-wider mb-0.5">
                    <span className="text-amber-300">{hud.boss.name}</span>
                  </div>
                  <div className="grid grid-cols-4 gap-0.5 h-1.5">
                    {[
                      { hp: hud.boss.outerHp, max: hud.boss.outerMax, color: '#FFB800' },
                      { hp: hud.boss.midHp, max: hud.boss.midMax, color: '#FF007A' },
                      { hp: hud.boss.innerHp, max: hud.boss.innerMax, color: '#00F0FF' },
                      { hp: hud.boss.coreHp, max: hud.boss.coreMax, color: '#FFFFFF' },
                    ].map((ring, idx) => (
                      <div key={idx} className="bg-white/10 rounded-[1px] overflow-hidden">
                        <div
                          className="h-full transition-all duration-100"
                          style={{
                            width: `${Math.max(0, Math.min(100, (ring.hp / Math.max(1, ring.max)) * 100))}%`,
                            backgroundColor: ring.color,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Transient Evolution / Wave / Boss Banner */}
              {hud.bannerAlpha > 0.02 && (
                <div
                  className="text-[clamp(10px,2.4vw,15px)] font-bold tracking-[0.18em] uppercase text-center mt-0.5 whitespace-nowrap"
                  style={{
                    fontFamily: 'var(--font-display)',
                    color: hud.bannerColor,
                    opacity: hud.bannerAlpha,
                    textShadow: `0 0 14px ${hud.bannerColor}88`,
                  }}
                >
                  {hud.bannerText}
                </div>
              )}
            </div>

            {/* Top-Right: Score, Multiplier, Wave, Compact Utility Buttons */}
            <div className="pointer-events-auto flex flex-col items-end gap-1.5 shrink-0">
              <div className="pp-hud-panel rounded-md px-2 py-1 md:px-3 md:py-1.5 flex items-center gap-2 md:gap-3">
                <div className="flex flex-col items-end leading-none">
                  <span className="text-[clamp(12px,2.4vw,19px)] font-bold font-mono tabular-nums text-white">
                    {hud.score.toLocaleString()}
                  </span>
                  <span className="text-[clamp(8px,1.5vw,10px)] font-mono text-slate-400">
                    W{hud.wave} · <span className="text-cyan-300">x{hud.multiplier}</span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => gameRef.current?.toggleTouchUi()}
                  className="pp-hud-panel rounded-md p-1 md:px-2 md:py-1 text-[10px] font-mono flex items-center gap-1 cursor-pointer hover:border-white/35"
                  style={{
                    color: hud.touchUi ? '#00F0FF' : '#94a3b8',
                    borderColor: hud.touchUi ? 'rgba(0,240,255,0.45)' : undefined,
                  }}
                  aria-label="Toggle Touch Controls"
                  title="Toggle Touch UI"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">TOUCH</span>
                </button>
                <button
                  type="button"
                  onClick={() => gameRef.current?.toggleAutoFire()}
                  className="pp-hud-panel rounded-md p-1 md:px-2 md:py-1 text-[10px] font-mono flex items-center gap-1 cursor-pointer hover:border-white/35"
                  style={{
                    color: hud.autoFire ? '#00F0FF' : '#94a3b8',
                  }}
                  aria-label="Toggle Auto-Fire"
                  title="Auto-Fire (F)"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">{hud.autoFire ? 'AUTO' : 'MAN'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => gameRef.current?.toggleMute()}
                  className="pp-hud-panel rounded-md p-1 text-slate-200 cursor-pointer hover:border-white/35"
                  aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
                >
                  {hud.muted ? <VolumeX className="w-3.5 h-3.5 text-rose-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => gameRef.current?.togglePause()}
                  className="pp-hud-panel rounded-md p-1 text-slate-200 cursor-pointer hover:border-white/35"
                  aria-label="Pause"
                >
                  {hud.phase === GamePhase.PAUSED ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>

          {/* Bottom Area: Touch Controls Cluster (Mobile / Touch UI) OR Minimal Desktop Legend */}
          {hud.touchUi && hud.phase === GamePhase.PLAYING ? (
            <div className="flex items-end justify-between w-full pb-1 px-1">
              <div className="text-[10px] font-mono text-slate-400/80 bg-black/40 px-2 py-1 rounded">
                DRAG ARENA TO MOVE · AUTO AIM
              </div>

              {/* Bottom-Right Thumb-Friendly Action Cluster */}
              <div
                className="pointer-events-auto flex flex-col items-end gap-2"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {/* 3 Direct-Tap Shape Icons */}
                <div className="flex items-center gap-2">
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
                        className="w-11 h-11 rounded-full flex items-center justify-center border-2 transition-transform active:scale-90 touch-none"
                        style={{
                          backgroundColor: active ? `${meta.colorCss}38` : 'rgba(8,10,20,0.82)',
                          borderColor: active ? meta.colorCss : 'rgba(255,255,255,0.22)',
                          boxShadow: active ? `0 0 14px ${meta.colorCss}66` : 'none',
                        }}
                        aria-label={`Morph to ${meta.name}`}
                      >
                        <ShapeIcon type={type} size={22} />
                      </button>
                    );
                  })}
                </div>

                {/* Primary DASH + SHIFT SHAPE Buttons */}
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      gameRef.current?.triggerDash();
                    }}
                    className="w-16 h-16 rounded-full flex flex-col items-center justify-center border-2 font-mono text-[10px] font-bold tracking-wider transition-transform active:scale-90 touch-none"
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
                    <Zap className="w-5 h-5 mb-0.5" />
                    DASH
                  </button>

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

            {/* Primary SOLO PROTOCOL Button */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 mb-5">
              <button
                type="button"
                onClick={() => gameRef.current?.startGame()}
                className="w-full sm:w-auto px-8 py-3 rounded-lg text-sm md:text-base font-bold tracking-[0.14em] text-[#06060C] bg-[#00F0FF] hover:bg-[#5df7ff] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                style={{
                  fontFamily: 'var(--font-display)',
                  boxShadow: '0 0 26px rgba(0,240,255,0.42)',
                }}
              >
                SOLO PROTOCOL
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

            {/* Compact Serverless PeerJS CO-OP LINK Panel */}
            <div className="rounded-lg border border-cyan-400/25 bg-black/45 p-3.5 text-left">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-1.5 text-xs font-mono font-semibold tracking-widest text-cyan-300">
                  <Users className="w-3.5 h-3.5" />
                  CO-OP LINK · P2P
                </div>
                <span className="text-[10px] font-mono text-slate-400">
                  Shared Synthesis · Dual Overdrive · Revive
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={() => gameRef.current?.hostCoopRoom()}
                  className="px-4 py-2 rounded-md text-xs font-mono font-bold tracking-wider bg-white/10 hover:bg-cyan-400/25 border border-cyan-400/40 text-cyan-200 cursor-pointer whitespace-nowrap shrink-0"
                >
                  HOST ROOM
                </button>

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
                    className="px-4 py-2 rounded-md text-xs font-mono font-bold tracking-wider bg-pink-500/20 hover:bg-pink-500/35 border border-pink-400/50 text-pink-200 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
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

      {/* PAUSE OVERLAY */}
      {hud.phase === GamePhase.PAUSED && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4">
          <div className="pp-overlay-card w-full max-w-sm rounded-xl p-6 text-center">
            <h2
              className="text-3xl font-bold tracking-wider text-white mb-2"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              PAUSED
            </h2>
            <p className="text-xs font-mono text-slate-400 mb-5">
              WAVE {hud.wave} · SCORE {hud.score.toLocaleString()}
            </p>

            <div className="mb-5 text-left">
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

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => gameRef.current?.togglePause()}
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
                RESTART PROTOCOL
              </button>
              {isCoop && (
                <button
                  type="button"
                  onClick={() => gameRef.current?.leaveCoopRoom()}
                  className="w-full py-2 rounded-lg text-xs font-mono tracking-widest border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                >
                  LEAVE CO-OP ROOM
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* GAME OVER OVERLAY */}
      {hud.phase === GamePhase.GAMEOVER && (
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
                <div className="text-[9px] font-mono text-slate-400">BULLETS ABSORBED</div>
                <div className="text-base font-bold font-mono tabular-nums text-pink-400 mt-0.5">
                  {hud.bulletsAbsorbed}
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
              REBOOT [RETRY]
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
