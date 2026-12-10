import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  BrainCircuit,
  Clock,
  Eye,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { PlatformStatsResponse, UserProfile } from '../types/app.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface LandingViewProps {
  statsData: PlatformStatsResponse | null;
  user: UserProfile | null;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onEnterWorkspace: (tab?: string) => void;
}

export function LandingView({
  statsData,
  user,
  onOpenAuth,
  onEnterWorkspace,
}: LandingViewProps) {
  const [legalModal, setLegalModal] = useState<'contact' | 'privacy' | null>(null);

  useEffect(() => {
    if (!legalModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLegalModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [legalModal]);

  const stats = statsData?.stats ?? {
    totalItemsReported: 0,
    successfulRecoveries: 0,
    activeAiMatches: 0,
    pendingReports: 0,
  };

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 bg-detective-grid">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#home"
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Lost & Found Detective
          </a>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
          >
            <a href="#home" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Home
            </a>
            <a
              href="#how-it-works"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#features"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <button
              type="button"
              onClick={() => (user ? onEnterWorkspace('report-lost') : onOpenAuth('login'))}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Report Lost
            </button>
            <button
              type="button"
              onClick={() => (user ? onEnterWorkspace('report-found') : onOpenAuth('login'))}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Report Found
            </button>
          </nav>

          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onEnterWorkspace('overview')}
                className="px-4 py-2 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold transition-all whitespace-nowrap shrink-0"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="px-4 py-2 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold transition-all whitespace-nowrap shrink-0"
              >
                Login
              </button>
            )}
          </div>
        </div>
      </header>

      <main>
        {/* Hero Section */}
        <section id="home" className="max-w-7xl mx-auto px-6 pt-14 pb-12">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="lg:col-span-6 flex flex-col justify-center space-y-6"
            >
              <p className="text-xs font-medium text-indigo-300 tracking-wide">
                Campus Intelligent Recovery Platform ·{' '}
                {statsData?.aiProviderConfigured
                  ? 'Gemini Multimodal Engine Ready'
                  : 'Heuristic Matching Mode Active'}
              </p>

              <h1
                className="font-display font-bold text-white tracking-tight leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.75rem)', textWrap: 'balance' }}
              >
                Lost Something? Let AI Find It.
              </h1>

              <p className="text-base text-slate-300 leading-relaxed max-w-xl">
                Six specialized detective agents examine uploaded photos, descriptions, campus proximity, and timestamps to reunite lost belongings with their rightful owners—protected by blind ownership verification.
              </p>

              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <button
                  type="button"
                  onClick={() => (user ? onEnterWorkspace('report-lost') : onOpenAuth('login'))}
                  className="px-5 py-3 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 via-blue-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-lg shadow-indigo-950/50 transition-all whitespace-nowrap"
                >
                  Report Lost Item
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => (user ? onEnterWorkspace('report-found') : onOpenAuth('login'))}
                  className="px-5 py-3 min-h-[44px] rounded-xl border border-slate-700 hover:border-indigo-500/70 bg-slate-900/70 hover:bg-slate-900 text-slate-100 text-sm font-semibold transition-all whitespace-nowrap"
                >
                  Report Found Item
                </button>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('control-center')}
                  className="px-4 py-3 min-h-[44px] text-sm font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap"
                >
                  View Control Center
                </button>
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45 }}
              className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-800/90 min-h-[300px]"
            >
              <ImageWithFallback
                src="/src/assets/images/hero_detective_console_1796891854493.jpg"
                alt="Lost and Found Detective optical scanner workstation"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#060913]/90 via-[#060913]/25 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-cyan-300">
                    Multi-Agent Match Evaluation
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5">
                    Image, Description, Campus Location & Time Correlation
                  </p>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <span className="text-2xl font-bold text-white">94%</span>
                  <span className="block text-[11px] text-slate-300">Top Active Match</span>
                </div>
              </div>
            </motion.div>
          </div>

          {/* 4-Column Statistics Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10">
            {[
              { label: 'Total Items Reported', value: stats.totalItemsReported },
              { label: 'Successful Recoveries', value: stats.successfulRecoveries },
              { label: 'Active AI Matches', value: stats.activeAiMatches },
              { label: 'Pending Reports', value: stats.pendingReports },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-5 rounded-2xl glass-surface border border-slate-800/90"
              >
                <div className="text-xs text-slate-400">{kpi.label}</div>
                <div className="text-3xl font-bold text-white font-mono tabular-nums mt-1.5">
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works — 4 Steps */}
        <section id="how-it-works" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-800/60">
          <div className="max-w-2xl mb-10">
            <h2 className="text-3xl font-bold text-white tracking-tight">How It Works</h2>
            <p className="text-sm text-slate-400 mt-2">
              Every lost or found report moves through a structured pipeline designed to maximize recovery speed while protecting claimant privacy.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: '01. Report',
                title: 'Submit Lost or Found Item',
                desc: 'Upload an item photo, campus building, and timestamp. Owners add hidden identifying clues that remain completely private.',
              },
              {
                step: '02. Multi-Agent Scan',
                title: 'Six Detectives Coordinate',
                desc: 'Image, Description, Location, and Time Detectives score every candidate pair and feed the Match Coordinator.',
              },
              {
                step: '03. Blind Verification',
                title: 'Prove True Ownership',
                desc: 'Potential owners answer AI-crafted challenge questions about private details before any handover is approved.',
              },
              {
                step: '04. Safe Handover',
                title: 'Verified Campus Pickup',
                desc: 'Administrators approve verified claims, share private desk instructions, and record dual-party recovery confirmation.',
              },
            ].map((item) => (
              <div
                key={item.step}
                className="p-5 rounded-2xl glass-surface border border-slate-800/80 space-y-2.5"
              >
                <div className="text-xs font-mono text-indigo-300">{item.step}</div>
                <h3 className="text-base font-semibold text-white">{item.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* AI Features & Live Match Showcase (Asymmetric Bento) */}
        <section id="features" className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-800/60">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* Marquee Match Explanation */}
            <div className="lg:col-span-7 p-6 rounded-2xl glass-surface border border-slate-800/90 flex flex-col justify-between space-y-6">
              <div>
                <p className="text-xs font-medium text-cyan-300">
                  Match Coordinator Showcase
                </p>
                <h2 className="text-2xl font-bold text-white mt-1">
                  Transparent Confidence Scoring Across Five Signals
                </h2>
                <p className="text-sm text-slate-400 mt-2">
                  When a student loses a black commuter backpack at Central Science Library and a staff member logs a black laptop bag near the Library Plaza two hours later, the agents resolve phrasing differences automatically.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center gap-3">
                  <ImageWithFallback
                    src="/src/assets/images/item_black_backpack_1796891854132.jpg"
                    alt="Black commuter backpack"
                    className="w-16 h-16 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400">Lost Report · Dec 9</div>
                    <div className="text-sm font-semibold text-white truncate">
                      Black commuter backpack
                    </div>
                    <div className="text-xs text-slate-400 truncate">Central Science Library</div>
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center gap-3">
                  <ImageWithFallback
                    src="/src/assets/images/item_black_backpack_1796891854132.jpg"
                    alt="Black laptop bag"
                    className="w-16 h-16 rounded-lg object-cover shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="text-xs text-slate-400">Found Report · Dec 9</div>
                    <div className="text-sm font-semibold text-white truncate">
                      Black laptop bag
                    </div>
                    <div className="text-xs text-slate-400 truncate">Near Main Library Plaza</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
                {[
                  { label: 'Overall', val: '94%' },
                  { label: 'Image', val: '95%' },
                  { label: 'Description', val: '92%' },
                  { label: 'Location', val: '94%' },
                  { label: 'Time', val: '93%' },
                ].map((s) => (
                  <div key={s.label} className="p-2.5 rounded-lg bg-slate-950/70 border border-slate-800">
                    <div className="text-[11px] text-slate-400">{s.label}</div>
                    <div className="text-base font-bold font-mono text-cyan-300 tabular-nums">
                      {s.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 6-Agent Capabilities Grid */}
            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  icon: Eye,
                  title: 'Image Detective',
                  desc: 'Extracts color palette, silhouette, zippers, and surface marks from uploaded item photos.',
                },
                {
                  icon: Search,
                  title: 'Description Detective',
                  desc: 'Understands synonyms like backpack vs. laptop bag and matches nuanced descriptions.',
                },
                {
                  icon: MapPin,
                  title: 'Location Detective',
                  desc: 'Measures campus building coordinates and adjacent study zones.',
                },
                {
                  icon: Clock,
                  title: 'Time Detective',
                  desc: 'Validates realistic recovery windows between last-seen and found timestamps.',
                },
                {
                  icon: BrainCircuit,
                  title: 'Match Coordinator',
                  desc: 'Synthesizes weighted signals into ranked matches with explainable reasoning.',
                },
                {
                  icon: Lock,
                  title: 'Verification Agent',
                  desc: 'Generates blind ownership challenge questions and escalates uncertain cases to admins.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="p-4 rounded-2xl glass-surface border border-slate-800/80 space-y-2"
                  >
                    <Icon className="w-4 h-4 text-indigo-400" />
                    <h3 className="text-sm font-semibold text-white">{feat.title}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed">{feat.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Testimonials */}
        <section className="max-w-7xl mx-auto px-6 py-16 border-t border-slate-800/60">
          <h2 className="text-2xl font-bold text-white tracking-tight mb-8">
            Trusted Across Campus Departments
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                name: 'Maya Lin',
                role: 'B.S. Computer Science Student · North Campus',
                quote:
                  'Before using Detective, lost bags sat unlinked in separate building logs for weeks. Within three hours of filing my report, the Verification Agent matched my backpack near the library and verified my USB drive clue.',
              },
              {
                name: 'Dr. Julian Vance',
                role: 'Associate Professor · Electrical Engineering',
                quote:
                  'Logging found equipment used to require emailing three department lists. Now a single photo triggers proximity matching and routes the verified faculty owner straight to our custody desk.',
              },
              {
                name: 'Elena Rostova',
                role: 'Operations Coordinator · Student Union Property Desk',
                quote:
                  'Administrator review with blind verification questions cut disputed claims to zero. Every handover has a complete audit trail and dual-party confirmation.',
              },
            ].map((t) => (
              <div
                key={t.name}
                className="p-5 rounded-2xl glass-surface border border-slate-800/80 flex flex-col justify-between space-y-4"
              >
                <p className="text-sm text-slate-300 leading-relaxed">"{t.quote}"</p>
                <div className="pt-3 border-t border-slate-800/70">
                  <div className="text-sm font-semibold text-white">{t.name}</div>
                  <div className="text-xs text-slate-400">{t.role}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-800/80 bg-[#050710]">
        <div className="max-w-7xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="font-display font-semibold text-slate-200">
            The Lost & Found Detective
          </div>
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => onEnterWorkspace('control-center')}
              className="py-2 min-h-[44px] hover:text-white transition-colors"
            >
              Control Center
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('contact')}
              className="py-2 min-h-[44px] hover:text-white transition-colors"
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="py-2 min-h-[44px] hover:text-white transition-colors"
            >
              Privacy Policy
            </button>
          </div>
        </div>
      </footer>

      {/* Contact / Privacy Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLegalModal(null);
          }}
        >
          <div className="w-full max-w-md rounded-2xl glass-surface border border-slate-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-white">
                {legalModal === 'contact' ? 'Campus Property Support' : 'Privacy & Verification Policy'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close modal"
                className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {legalModal === 'contact' ? (
              <div className="text-xs text-slate-300 space-y-2 leading-relaxed">
                <p>Central Property Custody Desk: Building SEC-01, Central Campus Quad.</p>
                <p>Support Email: campus-support@detective.edu</p>
                <p>Hours: Monday – Sunday, 7:00 AM to 10:00 PM local campus time.</p>
              </div>
            ) : (
              <div className="text-xs text-slate-300 space-y-2 leading-relaxed">
                <p className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  Private identifying clues and custody notes are never displayed on public catalogs or shared with unverified claimants.
                </p>
                <p>
                  Pickup locations and contact details are released exclusively after ownership verification and administrator approval.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
