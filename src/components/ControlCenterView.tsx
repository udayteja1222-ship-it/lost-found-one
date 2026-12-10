import { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  BrainCircuit,
  Clock,
  Eye,
  FileText,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ControlCenterResponse, UserProfile } from '../types/app.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface ControlCenterViewProps {
  user: UserProfile | null;
  onRequireAuth: () => void;
  onSelectMatch?: (matchId: number) => void;
}

const AGENT_META: Record<
  string,
  { icon: typeof Eye; accent: string; roleLabel: string; coords: { x: number; y: number } }
> = {
  'Image Detective': {
    icon: Eye,
    accent: 'text-cyan-400',
    roleLabel: 'Visual & Color Analysis',
    coords: { x: 110, y: 70 },
  },
  'Description Detective': {
    icon: FileText,
    accent: 'text-indigo-400',
    roleLabel: 'Semantic NLP Extraction',
    coords: { x: 110, y: 210 },
  },
  'Location Detective': {
    icon: MapPin,
    accent: 'text-blue-400',
    roleLabel: 'Campus Spatial Proximity',
    coords: { x: 690, y: 70 },
  },
  'Time Detective': {
    icon: Clock,
    accent: 'text-violet-400',
    roleLabel: 'Temporal Window Alignment',
    coords: { x: 690, y: 210 },
  },
  'Match Coordinator': {
    icon: BrainCircuit,
    accent: 'text-indigo-300',
    roleLabel: 'Weighted Fusion & Ranking',
    coords: { x: 400, y: 140 },
  },
  'Verification Agent': {
    icon: ShieldCheck,
    accent: 'text-emerald-400',
    roleLabel: 'Blind Ownership Challenge',
    coords: { x: 400, y: 265 },
  },
};

export function ControlCenterView({
  user,
  onRequireAuth,
  onSelectMatch,
}: ControlCenterViewProps) {
  const [data, setData] = useState<ControlCenterResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const loadData = async () => {
    try {
      const res = await fetch('/api/control-center');
      if (res.ok) {
        const json = (await res.json()) as ControlCenterResponse;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRunScan = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setScanning(true);
    setScanMessage(null);
    try {
      const res = await authFetch('/api/matches/run-scan', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Scan failed.');
      setScanMessage(
        `Multi-agent scan complete (${json.aiMode === 'gemini_ai' ? 'Gemini Multimodal AI' : 'Simulated Heuristic Fallback'}). ${json.newMatchesCount} new match(es) detected.`,
      );
      await loadData();
    } catch (err) {
      setScanMessage(err instanceof Error ? err.message : 'Unable to run scan.');
    } finally {
      setScanning(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-64 rounded-2xl bg-slate-900/60 border border-slate-800/80 animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-2xl bg-slate-900/60 border border-slate-800/80 animate-pulse" />
          <div className="h-72 rounded-2xl bg-slate-900/60 border border-slate-800/80 animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Provider Transparency Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">
            AI Detective Control Center
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Six specialized agents coordinate visual, semantic, spatial, and temporal evidence before ownership verification.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="text-xs text-slate-300 flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                data?.aiProviderConfigured ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span>
              {data?.aiProviderConfigured
                ? 'Gemini Multimodal Engine Connected'
                : 'Simulated Heuristic Fallback Mode (GEMINI_API_KEY not configured)'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleRunScan}
            disabled={scanning}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-semibold transition-all whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? 'Coordinating Agents...' : 'Run Multi-Agent Scan'}
          </button>
        </div>
      </div>

      {scanMessage && (
        <div
          aria-live="polite"
          className="p-3.5 rounded-xl bg-indigo-950/40 border border-indigo-800/60 text-xs text-indigo-100"
        >
          {scanMessage}
        </div>
      )}

      {/* Animated Multi-Agent Topology Diagram */}
      <div className="rounded-2xl glass-surface border border-slate-800/90 p-5 overflow-hidden">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-white">
            Multi-Agent Coordination Graph
          </h3>
          <span className="text-xs text-slate-400 tabular-nums">
            6 Active Nodes · Real-Time Pipeline
          </span>
        </div>

        <div className="relative w-full overflow-x-auto">
          <svg
            viewBox="0 0 800 315"
            className="w-full min-w-[640px] h-auto select-none"
            aria-label="Multi-Agent AI Detective Network"
          >
            <defs>
              <linearGradient id="pulseLine" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.25" />
                <stop offset="50%" stopColor="#38bdf8" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#6366f1" stopOpacity="0.25" />
              </linearGradient>
            </defs>

            {/* Curved Paths from 4 Specialist Agents to Match Coordinator (400, 140) */}
            {[
              { d: 'M 190 70 C 270 70, 310 130, 345 135', delay: 0 },
              { d: 'M 190 210 C 270 210, 310 150, 345 145', delay: 0.6 },
              { d: 'M 610 70 C 530 70, 490 130, 455 135', delay: 0.3 },
              { d: 'M 610 210 C 530 210, 490 150, 455 145', delay: 0.9 },
              { d: 'M 400 175 L 400 232', delay: 1.2 },
            ].map((edge, idx) => (
              <g key={idx}>
                <path
                  d={edge.d}
                  fill="none"
                  stroke="rgba(99, 102, 241, 0.25)"
                  strokeWidth="2"
                  strokeDasharray="5 5"
                />
                {!prefersReducedMotion && (
                  <motion.path
                    d={edge.d}
                    fill="none"
                    stroke="url(#pulseLine)"
                    strokeWidth="2.5"
                    initial={{ pathLength: 0.2, pathOffset: 0 }}
                    animate={{ pathOffset: [0, 1] }}
                    transition={{
                      duration: 2.6,
                      repeat: Infinity,
                      ease: 'linear',
                      delay: edge.delay,
                    }}
                  />
                )}
              </g>
            ))}

            {/* Render 6 Agent Nodes */}
            {(data?.agents ?? []).map((agent) => {
              const meta = AGENT_META[agent.name] ?? AGENT_META['Match Coordinator'];
              const { x, y } = meta.coords;
              const isCoordinator = agent.name === 'Match Coordinator';
              const w = isCoordinator ? 176 : 164;
              const h = 62;
              return (
                <g key={agent.name} transform={`translate(${x - w / 2}, ${y - h / 2})`}>
                  <rect
                    width={w}
                    height={h}
                    rx="12"
                    fill={isCoordinator ? 'rgba(49, 46, 129, 0.55)' : 'rgba(15, 23, 42, 0.9)'}
                    stroke={isCoordinator ? 'rgba(99, 102, 241, 0.8)' : 'rgba(51, 65, 85, 0.9)'}
                    strokeWidth="1.2"
                  />
                  <text
                    x={14}
                    y={24}
                    fill="#f8fafc"
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="Plus Jakarta Sans, sans-serif"
                  >
                    {agent.name}
                  </text>
                  <text
                    x={14}
                    y={44}
                    fill="#94a3b8"
                    fontSize="10.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {meta.roleLabel} ({agent.processedCount})
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Agent Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-4 pt-4 border-t border-slate-800/80">
          {(data?.agents ?? []).map((agent) => {
            const meta = AGENT_META[agent.name] ?? AGENT_META['Match Coordinator'];
            const Icon = meta.icon;
            return (
              <div
                key={agent.name}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 ${meta.accent}`} />
                    <span className="text-sm font-semibold text-white">{agent.name}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {agent.processedCount} tasks
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-300 truncate">{agent.latestTask}</p>
                <p className="text-xs text-slate-400 line-clamp-2">{agent.latestFindings}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Split: Top AI Matches + Agent Communication Timeline */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl glass-surface border border-slate-800/90 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-white">Recently Identified Matches</h3>
            <span className="text-xs text-slate-400 tabular-nums">
              {data?.recentMatches.length ?? 0} ranked pairs
            </span>
          </div>
          <div className="space-y-3">
            {(data?.recentMatches ?? []).length === 0 && (
              <p className="text-sm text-slate-400 py-8 text-center">
                No match pairs evaluated yet. Submit a lost or found report to trigger coordination.
              </p>
            )}
            {(data?.recentMatches ?? []).map((m) => (
              <div
                key={m.id}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 hover:border-indigo-500/50 transition-colors"
              >
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <ImageWithFallback
                      src={m.foundItem?.imageUrl ?? m.lostItem?.imageUrl}
                      alt={m.lostItem?.itemName || 'Matched item'}
                      className="w-12 h-12 rounded-lg object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">
                        {m.lostItem?.itemName} ↔ {m.foundItem?.itemName}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {m.lostItem?.locationText} · {m.foundItem?.locationText} · {m.status}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-bold text-cyan-300 font-mono tabular-nums">
                      {m.confidenceScore}%
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {m.analysisMode === 'gemini_ai' ? 'Gemini AI' : 'Simulated'}
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-400 line-clamp-2">{m.explanation}</p>
                {onSelectMatch && (
                  <button
                    type="button"
                    onClick={() => onSelectMatch(m.id)}
                    className="mt-2.5 text-xs font-medium text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-1"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Inspect Breakdown & Verification
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl glass-surface border border-slate-800/90 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-semibold text-white">Agent Communication Timeline</h3>
            <span className="text-xs text-slate-400">Chronological Log</span>
          </div>
          <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
            {(data?.activities ?? []).map((act) => (
              <div
                key={act.id}
                className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-indigo-300">{act.agentName}</span>
                  <span className="text-slate-500 font-mono tabular-nums">
                    {new Date(act.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-xs font-medium text-white">{act.taskTitle}</p>
                <p className="text-xs text-slate-400">{act.findings}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
