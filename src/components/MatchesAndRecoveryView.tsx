import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, MapPin, ShieldAlert, ShieldCheck } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AIMatch, UserProfile } from '../types/app.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface MatchesAndRecoveryViewProps {
  user: UserProfile;
  focusedMatchId?: number | null;
  onUpdated?: () => void;
}

const LIFECYCLE_STEPS = [
  'Match Detected',
  'Verification Pending',
  'Admin Review',
  'Approved',
  'Handover',
  'Recovered',
];

function getLifecycleIndex(match: AIMatch): number {
  const status = match.recoveryRequest?.status ?? match.status;
  if (status === 'Recovered') return 5;
  if (status === 'Handover Scheduled') return 4;
  if (status === 'Approved') return 3;
  if (status === 'Admin Review') return 2;
  if (status === 'Verification Pending' || status === 'Verification Sent') return 1;
  return 0;
}

export function MatchesAndRecoveryView({
  user,
  focusedMatchId,
  onUpdated,
}: MatchesAndRecoveryViewProps) {
  const [matches, setMatches] = useState<AIMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeMatchId, setActiveMatchId] = useState<number | null>(focusedMatchId ?? null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = async () => {
    try {
      const res = await authFetch('/api/matches');
      if (res.ok) {
        const data = await res.json();
        setMatches(data.matches ?? []);
        if (!activeMatchId && data.matches?.length > 0) {
          setActiveMatchId(focusedMatchId ?? data.matches[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (focusedMatchId) {
      setActiveMatchId(focusedMatchId);
    }
  }, [focusedMatchId]);

  useEffect(() => {
    loadMatches();
  }, [focusedMatchId]);

  const activeMatch = matches.find((m) => m.id === activeMatchId) ?? matches[0] ?? null;

  const handleSubmitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const answers = activeMatch.questions.map((q) => ({
        questionId: q.id,
        answerText: answerDrafts[q.id] ?? '',
      }));
      const res = await authFetch(`/api/matches/${activeMatch.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Verification failed.');
      setFeedback(
        `Verification submitted (AI Verification Score: ${data.evaluation.overallScore}%). Status: Admin Review required before handover instructions are released.`,
      );
      await loadMatches();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit answers.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmHandover = async (recoveryId: number) => {
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/recoveries/${recoveryId}/confirm-handover`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to confirm handover.');
      setFeedback(
        data.recoveryRequest.status === 'Recovered'
          ? 'Both parties confirmed handover. Case marked as Recovered!'
          : 'Your handover confirmation has been recorded. Waiting for the other party to confirm.',
      );
      await loadMatches();
      onUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Handover confirmation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="h-96 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
        <div className="lg:col-span-2 h-96 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (matches.length === 0) {
    return (
      <div className="rounded-2xl glass-surface border border-slate-800 p-10 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-indigo-400 mx-auto" />
        <h3 className="text-lg font-semibold text-white">No AI Matches Available Yet</h3>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Submit a lost or found report, or run a Multi-Agent Scan from the Control Center to discover matching items.
        </p>
      </div>
    );
  }

  const lifecycleIdx = activeMatch ? getLifecycleIndex(activeMatch) : 0;
  const recovery = activeMatch?.recoveryRequest ?? null;
  const isClaimant = recovery?.claimantUserId === user.id || activeMatch?.lostItem?.userId === user.id;
  const isFinder = recovery?.finderUserId === user.id || activeMatch?.foundItem?.userId === user.id;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-white tracking-tight">
          AI Matches & Ownership Verification
        </h2>
        <p className="text-sm text-slate-400 mt-1">
          Ownership is never granted on image similarity alone. Claimants must answer private verification questions before handover approval.
        </p>
      </div>

      {error && (
        <div
          aria-live="assertive"
          className="p-3.5 rounded-xl bg-red-950/50 border border-red-800/60 text-xs text-red-200"
        >
          {error}
        </div>
      )}
      {feedback && (
        <div
          aria-live="polite"
          className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200"
        >
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-3">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setActiveMatchId(m.id);
                setFeedback(null);
                setError(null);
              }}
              className={`w-full text-left p-4 rounded-2xl border transition-all ${
                activeMatch?.id === m.id
                  ? 'bg-indigo-950/40 border-indigo-500/70'
                  : 'glass-surface border-slate-800/90 hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  Match #{m.id} · {m.recoveryRequest?.status ?? m.status}
                </span>
                <span className="text-sm font-bold font-mono text-cyan-300 tabular-nums">
                  {m.confidenceScore}%
                </span>
              </div>
              <p className="text-sm font-semibold text-white truncate">
                {m.lostItem?.itemName} ↔ {m.foundItem?.itemName}
              </p>
              <p className="text-xs text-slate-400 mt-1 truncate">
                {m.lostItem?.locationText} / {m.foundItem?.locationText}
              </p>
            </button>
          ))}
        </div>

        {/* Right Detail & Verification */}
        {activeMatch && (
          <div className="lg:col-span-8 rounded-2xl glass-surface border border-slate-800/90 p-6 space-y-6">
            {/* Recovery Progress Stepper */}
            <div>
              <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
                <span>Recovery Lifecycle Status</span>
                <span className="font-semibold text-white">
                  {recovery?.status ?? activeMatch.status}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {LIFECYCLE_STEPS.map((step, idx) => (
                  <div key={step} className="space-y-1.5">
                    <div
                      className={`h-1.5 rounded-full ${
                        idx <= lifecycleIdx ? 'bg-indigo-500' : 'bg-slate-800'
                      }`}
                    />
                    <p
                      className={`text-[11px] truncate ${
                        idx <= lifecycleIdx ? 'text-slate-200 font-medium' : 'text-slate-500'
                      }`}
                    >
                      {step}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Side-by-Side Comparison */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-slate-800/80">
              <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5">
                <div className="text-xs text-slate-400">
                  Lost Report · {activeMatch.lostItem?.category}
                </div>
                <ImageWithFallback
                  src={activeMatch.lostItem?.imageUrl}
                  alt={activeMatch.lostItem?.itemName || 'Lost item'}
                  className="w-full h-36 rounded-lg object-cover"
                />
                <h4 className="text-sm font-semibold text-white">
                  {activeMatch.lostItem?.itemName}
                </h4>
                <p className="text-xs text-slate-400">{activeMatch.lostItem?.description}</p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {activeMatch.lostItem?.locationText} ·{' '}
                  {activeMatch.lostItem?.lastSeenAt
                    ? new Date(activeMatch.lostItem.lastSeenAt).toLocaleDateString()
                    : ''}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5">
                <div className="text-xs text-slate-400">
                  Found Report · {activeMatch.foundItem?.custodyStatus}
                </div>
                <ImageWithFallback
                  src={activeMatch.foundItem?.imageUrl}
                  alt={activeMatch.foundItem?.itemName || 'Found item'}
                  className="w-full h-36 rounded-lg object-cover"
                />
                <h4 className="text-sm font-semibold text-white">
                  {activeMatch.foundItem?.itemName}
                </h4>
                <p className="text-xs text-slate-400">
                  {activeMatch.foundItem?.visibleCharacteristics}
                </p>
                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  {activeMatch.foundItem?.locationText} ·{' '}
                  {activeMatch.foundItem?.foundAt
                    ? new Date(activeMatch.foundItem.foundAt).toLocaleDateString()
                    : ''}
                </p>
              </div>
            </div>

            {/* Similarity Breakdown */}
            <div className="pt-4 border-t border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-white">
                  Multi-Agent Similarity Breakdown
                </h4>
                <span className="text-xs text-slate-400">
                  Mode:{' '}
                  {activeMatch.analysisMode === 'gemini_ai'
                    ? 'Gemini Multimodal AI'
                    : 'Simulated Heuristic Fallback'}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Image', score: activeMatch.imageSimilarity },
                  { label: 'Category', score: activeMatch.categorySimilarity },
                  { label: 'Description', score: activeMatch.descriptionSimilarity },
                  { label: 'Location', score: activeMatch.locationSimilarity },
                  { label: 'Date / Time', score: activeMatch.timeSimilarity },
                ].map((metric) => (
                  <div
                    key={metric.label}
                    className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80"
                  >
                    <div className="text-[11px] text-slate-400">{metric.label}</div>
                    <div className="text-base font-bold text-white font-mono tabular-nums mt-0.5">
                      {metric.score}%
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{activeMatch.explanation}</p>
            </div>

            {/* Private Pickup Instructions (Visible only after Approval) */}
            {recovery &&
              (recovery.status === 'Approved' ||
                recovery.status === 'Handover Scheduled' ||
                recovery.status === 'Recovered') && (
                <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-700/50 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-300 text-sm font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    Ownership Approved — Private Pickup Details
                  </div>
                  {recovery.pickupLocation && (
                    <div className="text-xs text-slate-200 space-y-1">
                      <p className="flex items-center gap-1.5 font-medium">
                        <MapPin className="w-3.5 h-3.5 text-emerald-400" />
                        Location: {recovery.pickupLocation}
                      </p>
                      <p className="text-slate-300">{recovery.pickupInstructions}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-emerald-800/40 text-xs">
                    <div className="text-slate-300">
                      Owner Confirmed: {recovery.claimantConfirmed ? 'Yes' : 'Pending'} · Finder Confirmed:{' '}
                      {recovery.finderConfirmed ? 'Yes' : 'Pending'}
                    </div>
                    {recovery.status !== 'Recovered' && (isClaimant || isFinder || user.role === 'admin') && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleConfirmHandover(recovery.id)}
                        className="px-4 py-2 min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
                      >
                        Confirm Successful Handover
                      </button>
                    )}
                  </div>
                </div>
              )}

            {/* Ownership Verification Form */}
            {(!recovery || recovery.status === 'Verification Pending') &&
              !isFinder &&
              activeMatch.questions.length > 0 && (
                <form
                  onSubmit={handleSubmitVerification}
                  className="pt-4 border-t border-slate-800/80 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Lock className="w-4 h-4 text-indigo-400" />
                      Verification Agent Ownership Challenge
                    </h4>
                    <span className="text-xs text-slate-400">
                      Private details stay hidden
                    </span>
                  </div>

                  {activeMatch.questions.map((q) => (
                    <div key={q.id} className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-200">
                        {q.questionOrder}. {q.questionText}
                      </label>
                      <input
                        type="text"
                        required
                        value={answerDrafts[q.id] ?? ''}
                        onChange={(e) =>
                          setAnswerDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Enter specific private details..."
                        className="w-full rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                  ))}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-5 py-2.5 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold transition-all disabled:opacity-60"
                  >
                    {submitting ? 'Evaluating Answers...' : 'Submit Verification Answers'}
                  </button>
                </form>
              )}

            {recovery && recovery.status === 'Admin Review' && (
              <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-700/50 flex items-start gap-3 text-xs text-amber-100">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Pending Administrator Review (AI Score: {recovery.aiVerificationScore ?? 0}%)
                  </p>
                  <p className="text-amber-200/80 mt-1">{recovery.aiVerificationSummary}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
