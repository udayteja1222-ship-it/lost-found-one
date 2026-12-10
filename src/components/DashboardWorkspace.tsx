import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BrainCircuit,
  CheckCheck,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusCircle,
  Search,
  Shield,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { authFetch, logOutAll } from '../lib/firebase.ts';
import type {
  AIMatch,
  AgentActivity,
  FoundItem,
  LostItem,
  NotificationItem,
  PlatformStatsResponse,
  RecoveryRequest,
  UserProfile,
} from '../types/app.ts';
import { AdminDashboardView } from './AdminDashboardView.tsx';
import { ControlCenterView } from './ControlCenterView.tsx';
import { ImageWithFallback } from './ImageWithFallback.tsx';
import { ItemCard, ItemCardSkeleton } from './ItemCard.tsx';
import { MatchesAndRecoveryView } from './MatchesAndRecoveryView.tsx';
import { ReportForm } from './ReportForms.tsx';

export type WorkspaceTab =
  | 'overview'
  | 'browse'
  | 'report-lost'
  | 'report-found'
  | 'matches'
  | 'control-center'
  | 'notifications'
  | 'profile'
  | 'admin';

interface DashboardData {
  summary: {
    totalLostReports: number;
    totalFoundReports: number;
    potentialMatches: number;
    recoveredCount: number;
    unreadNotifications: number;
  };
  myLostItems: LostItem[];
  myFoundItems: FoundItem[];
  relevantMatches: AIMatch[];
  recoveries: RecoveryRequest[];
  notifications: NotificationItem[];
  aiRecommendations: string[];
  recentActivities: AgentActivity[];
}

interface DashboardWorkspaceProps {
  user: UserProfile | null;
  statsData: PlatformStatsResponse | null;
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  onBackToLanding: () => void;
  onRequireAuth: () => void;
  onUserUpdated: (user: UserProfile | null) => void;
  onRefreshStats: () => void;
}

export function DashboardWorkspace({
  user,
  statsData,
  activeTab,
  onChangeTab,
  onBackToLanding,
  onRequireAuth,
  onUserUpdated,
  onRefreshStats,
}: DashboardWorkspaceProps) {
  const [dashData, setDashData] = useState<DashboardData | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [dashError, setDashError] = useState<string | null>(null);
  const [lostCatalog, setLostCatalog] = useState<LostItem[]>([]);
  const [foundCatalog, setFoundCatalog] = useState<FoundItem[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogType, setCatalogType] = useState<'lost' | 'found'>('lost');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [focusedMatchId, setFocusedMatchId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profileName, setProfileName] = useState(user?.fullName ?? '');
  const [profileCampusId, setProfileCampusId] = useState(user?.campusId ?? '');
  const [profileDept, setProfileDept] = useState(user?.department ?? '');
  const [profilePhone, setProfilePhone] = useState(user?.phone ?? '');
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState('');

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName);
      setProfileCampusId(user.campusId ?? '');
      setProfileDept(user.department ?? '');
      setProfilePhone(user.phone ?? '');
    }
  }, [user]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setDashLoading(true);
    setDashError(null);
    try {
      const res = await authFetch('/api/dashboard');
      if (!res.ok) throw new Error('Unable to load personalized dashboard.');
      const json = (await res.json()) as DashboardData;
      setDashData(json);
    } catch (err) {
      setDashError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setDashLoading(false);
    }
  }, [user]);

  const loadCatalogs = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      if (categoryFilter !== 'All') params.set('category', categoryFilter);

      const fetcher = user ? authFetch : fetch;
      const [lostRes, foundRes] = await Promise.all([
        fetcher(`/api/items/lost?${params.toString()}`),
        fetcher(`/api/items/found?${params.toString()}`),
      ]);

      if (lostRes.ok) {
        const lj = await lostRes.json();
        setLostCatalog(lj.items ?? []);
      }
      if (foundRes.ok) {
        const fj = await foundRes.json();
        setFoundCatalog(fj.items ?? []);
      }
    } finally {
      setCatalogLoading(false);
    }
  }, [debouncedSearch, categoryFilter, user]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    loadCatalogs();
  }, [loadCatalogs]);

  const handleMarkRead = async (id: number) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    await loadDashboard();
  };

  const handleMarkAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    await loadDashboard();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    const res = await authFetch('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({
        fullName: profileName,
        campusId: profileCampusId,
        department: profileDept,
        phone: profilePhone,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdated(data.user);
      setProfileMessage('Profile settings saved.');
    }
  };

  const handleVerifyToken = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: verifyTokenInput }),
    });
    const data = await res.json();
    if (res.ok) {
      setProfileMessage('Campus email verified!');
      setVerifyTokenInput('');
      if (user) onUserUpdated({ ...user, emailVerified: true });
    } else {
      setProfileMessage(data.error || 'Verification failed.');
    }
  };

  const handleLogout = async () => {
    await logOutAll();
    onUserUpdated(null);
    onBackToLanding();
  };

  const visibleNav = useMemo(() => {
    const navItems: Array<{
      id: WorkspaceTab;
      label: string;
      icon: typeof LayoutDashboard;
      badge?: number;
      requiresAuth?: boolean;
      adminOnly?: boolean;
    }> = [
      { id: 'overview', label: 'Dashboard', icon: LayoutDashboard, requiresAuth: true },
      { id: 'browse', label: 'Browse Reports', icon: Search },
      { id: 'report-lost', label: 'Report Lost Item', icon: PlusCircle, requiresAuth: true },
      { id: 'report-found', label: 'Report Found Item', icon: PlusCircle, requiresAuth: true },
      { id: 'matches', label: 'AI Matches & Verify', icon: Sparkles, requiresAuth: true },
      { id: 'control-center', label: 'Control Center', icon: BrainCircuit },
      {
        id: 'notifications',
        label: 'Notifications',
        icon: Bell,
        badge: dashData?.summary.unreadNotifications ?? 0,
        requiresAuth: true,
      },
      { id: 'profile', label: 'Profile & Security', icon: UserIcon, requiresAuth: true },
      { id: 'admin', label: 'Admin Console', icon: Shield, requiresAuth: true, adminOnly: true },
    ];
    return navItems.filter((item) => !item.adminOnly || user?.role === 'admin');
  }, [dashData?.summary.unreadNotifications, user?.role]);

  const selectTab = (item: (typeof visibleNav)[number]) => {
    setMobileMenuOpen(false);
    if (item.requiresAuth && !user) {
      onRequireAuth();
      return;
    }
    onChangeTab(item.id);
  };

  const maxChartVal = useMemo(
    () =>
      Math.max(
        1,
        ...(statsData?.categoryBreakdown ?? []).map((c) => Math.max(c.lost, c.found)),
      ),
    [statsData?.categoryBreakdown],
  );

  return (
    <div className="min-h-screen bg-[#060913] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 flex-col border-r border-slate-800/80 bg-[#080d1a] shrink-0">
        <div className="h-16 px-5 border-b border-slate-800/80 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackToLanding}
            className="font-display text-sm font-bold text-white tracking-tight text-left hover:text-indigo-300 transition-colors"
          >
            Lost & Found Detective
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item)}
                className={`w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600/20 text-white border border-indigo-500/40'
                    : 'text-slate-400 hover:text-white hover:bg-slate-900/70 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-400' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge != null && item.badge > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-cyan-300 tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-2">
          <button
            type="button"
            onClick={onBackToLanding}
            className="w-full min-h-[40px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs text-slate-400 hover:text-white hover:bg-slate-900 transition-colors"
          >
            <Home className="w-3.5 h-3.5" />
            Landing Page
          </button>
          {user ? (
            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
                <div className="text-[11px] text-slate-400 capitalize truncate">
                  {user.role} · {user.emailVerified ? 'Verified' : 'Unverified'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="p-2 rounded-lg text-slate-400 hover:text-red-300 hover:bg-slate-900"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onRequireAuth}
              className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
            >
              Sign In
            </button>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-6 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-slate-900"
              aria-label="Toggle workspace menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="text-xs text-slate-400 truncate">
              Workspace /{' '}
              <span className="text-white font-medium capitalize">
                {activeTab.replace('-', ' ')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => onChangeTab('report-lost')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                New Report
              </button>
            ) : (
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            )}
          </div>
        </header>

        {/* Mobile Nav Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-slate-800 bg-[#080d1a] p-3 grid grid-cols-2 gap-2">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item)}
                  className={`min-h-[44px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium ${
                    activeTab === item.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-300 bg-slate-900/60'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {activeTab === 'overview' && user && (
                <div className="space-y-6">
                  {dashError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-red-950/50 border border-red-800/60 text-xs text-red-200"
                    >
                      {dashError}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h1 className="text-2xl font-bold text-white tracking-tight">
                        Welcome back, {user.fullName}
                      </h1>
                      <p className="text-sm text-slate-400 mt-1">
                        {user.role.toUpperCase()} Workspace · {user.department || 'Campus Member'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => onChangeTab('report-lost')}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold whitespace-nowrap"
                      >
                        Report Lost
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeTab('report-found')}
                        className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-700 hover:border-indigo-500 text-slate-200 text-xs font-semibold whitespace-nowrap"
                      >
                        Report Found
                      </button>
                    </div>
                  </div>

                  {/* KPI Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    {[
                      { label: 'My Lost Reports', value: dashData?.summary.totalLostReports ?? 0 },
                      { label: 'My Found Reports', value: dashData?.summary.totalFoundReports ?? 0 },
                      { label: 'Potential AI Matches', value: dashData?.summary.potentialMatches ?? 0 },
                      { label: 'Recovered Items', value: dashData?.summary.recoveredCount ?? 0 },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="p-4 rounded-2xl glass-surface border border-slate-800/90"
                      >
                        <div className="text-xs text-slate-400">{stat.label}</div>
                        <div className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
                          {dashLoading && !dashData ? '—' : stat.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 p-5 rounded-2xl glass-surface border border-slate-800/90">
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm font-semibold text-white">
                          Campus Category Activity
                        </h2>
                        <span className="text-xs text-slate-400">Lost vs. Found Reports</span>
                      </div>
                      <div className="space-y-3">
                        {(statsData?.categoryBreakdown ?? []).map((row) => (
                          <div key={row.category} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-slate-300">{row.category}</span>
                              <span className="font-mono text-slate-400 tabular-nums">
                                {row.lost} lost · {row.found} found
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 h-2">
                              <div className="bg-slate-900 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-indigo-500 rounded-full transition-all duration-300"
                                  style={{ width: `${(row.lost / maxChartVal) * 100}%` }}
                                />
                              </div>
                              <div className="bg-slate-900 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-cyan-400 rounded-full transition-all duration-300"
                                  style={{ width: `${(row.found / maxChartVal) * 100}%` }}
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="lg:col-span-5 p-5 rounded-2xl glass-surface border border-slate-800/90 space-y-4">
                      <h2 className="text-sm font-semibold text-white">AI Recommendations</h2>
                      <div className="space-y-2.5">
                        {(dashData?.aiRecommendations ?? []).map((rec, i) => (
                          <div
                            key={i}
                            className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-300 leading-relaxed"
                          >
                            {rec}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => onChangeTab('matches')}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs font-semibold text-indigo-200 transition-colors"
                      >
                        Inspect AI Matches & Verify Ownership
                      </button>
                    </div>
                  </div>

                  {/* My Reported Items */}
                  <div className="p-5 rounded-2xl glass-surface border border-slate-800/90 space-y-4">
                    <h2 className="text-base font-semibold text-white">My Reported Items</h2>
                    {(dashData?.myLostItems.length ?? 0) === 0 &&
                    (dashData?.myFoundItems.length ?? 0) === 0 ? (
                      <div className="py-6 text-center space-y-3">
                        <p className="text-sm text-slate-400">
                          You have not filed any lost or found reports yet.
                        </p>
                        <button
                          type="button"
                          onClick={() => onChangeTab('report-lost')}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                        >
                          Submit Your First Report
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {(dashData?.myLostItems ?? []).map((item) => (
                          <div
                            key={`my-lost-${item.id}`}
                            className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-3.5"
                          >
                            <ImageWithFallback
                              src={item.imageUrl}
                              alt={item.itemName}
                              className="w-16 h-16 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] text-amber-300 font-mono">
                                LOST · {item.status}
                              </div>
                              <div className="text-sm font-semibold text-white truncate">
                                {item.itemName}
                              </div>
                              <div className="text-xs text-slate-400 truncate">
                                {item.category} · {item.locationText}
                              </div>
                            </div>
                          </div>
                        ))}
                        {(dashData?.myFoundItems ?? []).map((item) => (
                          <div
                            key={`my-found-${item.id}`}
                            className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex items-center gap-3.5"
                          >
                            <ImageWithFallback
                              src={item.imageUrl}
                              alt={item.itemName}
                              className="w-16 h-16 rounded-lg object-cover shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] text-cyan-300 font-mono">
                                FOUND · {item.status}
                              </div>
                              <div className="text-sm font-semibold text-white truncate">
                                {item.itemName}
                              </div>
                              <div className="text-xs text-slate-400 truncate">
                                {item.category} · {item.custodyStatus}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'browse' && (
                <div className="space-y-6">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-semibold text-white tracking-tight">
                        Browse Campus Lost & Found Reports
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Private ownership clues and sensitive personal details are strictly masked from public view.
                      </p>
                    </div>

                    <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setCatalogType('lost')}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          catalogType === 'lost'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Lost Items ({lostCatalog.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setCatalogType('found')}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          catalogType === 'found'
                            ? 'bg-indigo-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Found Items ({foundCatalog.length})
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by item name, color, description, or building..."
                        aria-label="Search lost and found reports"
                        className="w-full min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <select
                      value={categoryFilter}
                      onChange={(e) => setCategoryFilter(e.target.value)}
                      aria-label="Filter by category"
                      className="min-h-[44px] rounded-xl bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
                    >
                      <option value="All">All Categories</option>
                      {(statsData?.categories ?? []).map((cat) => (
                        <option key={cat.id} value={cat.name}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {catalogLoading ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {[1, 2, 3].map((idx) => (
                        <ItemCardSkeleton key={idx} />
                      ))}
                    </div>
                  ) : (catalogType === 'lost' ? lostCatalog : foundCatalog).length === 0 ? (
                    <div className="rounded-2xl glass-surface border border-slate-800 p-10 text-center space-y-3">
                      <p className="text-sm text-slate-400">
                        No {catalogType} items match your current filter criteria.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setCategoryFilter('All');
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-white"
                      >
                        Reset Filters
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {catalogType === 'lost'
                        ? lostCatalog.map((item) => (
                            <ItemCard
                              key={item.id}
                              title={item.itemName}
                              category={item.category}
                              status={item.status}
                              description={item.description}
                              locationText={item.locationText}
                              dateIso={item.lastSeenAt}
                              imageUrl={item.imageUrl}
                            />
                          ))
                        : foundCatalog.map((item) => (
                            <ItemCard
                              key={item.id}
                              title={item.itemName}
                              category={item.category}
                              status={item.status}
                              description={item.visibleCharacteristics}
                              locationText={item.locationText}
                              dateIso={item.foundAt}
                              imageUrl={item.imageUrl}
                              custodyStatus={item.custodyStatus}
                            />
                          ))}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'report-lost' && user && (
                <ReportForm
                  mode="lost"
                  categories={statsData?.categories ?? []}
                  locations={statsData?.locations ?? []}
                  onSubmitted={() => {
                    loadDashboard();
                    loadCatalogs();
                    onRefreshStats();
                  }}
                />
              )}

              {activeTab === 'report-found' && user && (
                <ReportForm
                  mode="found"
                  categories={statsData?.categories ?? []}
                  locations={statsData?.locations ?? []}
                  onSubmitted={() => {
                    loadDashboard();
                    loadCatalogs();
                    onRefreshStats();
                  }}
                />
              )}

              {activeTab === 'matches' && user && (
                <MatchesAndRecoveryView
                  user={user}
                  focusedMatchId={focusedMatchId}
                  onUpdated={() => {
                    loadDashboard();
                    onRefreshStats();
                  }}
                />
              )}

              {activeTab === 'control-center' && (
                <ControlCenterView
                  user={user}
                  onRequireAuth={onRequireAuth}
                  onSelectMatch={(matchId) => {
                    setFocusedMatchId(matchId);
                    if (!user) {
                      onRequireAuth();
                    } else {
                      onChangeTab('matches');
                    }
                  }}
                />
              )}

              {activeTab === 'notifications' && user && (
                <div className="max-w-3xl mx-auto space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-2xl font-semibold text-white tracking-tight">
                        Notification Center
                      </h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Real-time alerts for AI matches, verification steps, and recovery confirmations.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleMarkAllRead}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-200"
                    >
                      <CheckCheck className="w-3.5 h-3.5 text-cyan-400" />
                      Mark All Read
                    </button>
                  </div>

                  <div className="space-y-3">
                    {(dashData?.notifications ?? []).length === 0 && (
                      <div className="p-8 rounded-2xl glass-surface border border-slate-800 text-center text-sm text-slate-400">
                        You have no notifications yet.
                      </div>
                    )}
                    {(dashData?.notifications ?? []).map((n) => (
                      <div
                        key={n.id}
                        className={`p-4 rounded-2xl border flex items-start justify-between gap-4 transition-colors ${
                          n.isRead
                            ? 'glass-surface border-slate-800/70 opacity-75'
                            : 'bg-indigo-950/30 border-indigo-500/50'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="text-sm font-semibold text-white">{n.title}</div>
                          <p className="text-xs text-slate-300">{n.message}</p>
                          <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {new Date(n.createdAt).toLocaleString()}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {n.relatedMatchId && (
                            <button
                              type="button"
                              onClick={() => {
                                setFocusedMatchId(n.relatedMatchId);
                                onChangeTab('matches');
                              }}
                              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                            >
                              Open Match
                            </button>
                          )}
                          {!n.isRead && (
                            <button
                              type="button"
                              onClick={() => handleMarkRead(n.id)}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs text-slate-300"
                            >
                              Read
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'profile' && user && (
                <div className="max-w-2xl mx-auto space-y-6">
                  <div>
                    <h2 className="text-2xl font-semibold text-white tracking-tight">
                      Profile & Campus Verification
                    </h2>
                    <p className="text-sm text-slate-400 mt-1">
                      Manage your contact details and verify your campus email status.
                    </p>
                  </div>

                  <div aria-live="polite">
                    {profileMessage && (
                      <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200">
                        {profileMessage}
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={handleSaveProfile}
                    className="p-6 rounded-2xl glass-surface border border-slate-800/90 space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Role
                        </label>
                        <input
                          type="text"
                          disabled
                          value={user.role}
                          className="w-full min-h-[44px] rounded-xl bg-slate-900/70 border border-slate-800 px-3.5 py-2 text-sm text-slate-400 capitalize"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Campus ID
                        </label>
                        <input
                          type="text"
                          value={profileCampusId}
                          onChange={(e) => setProfileCampusId(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-sm text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Department
                        </label>
                        <input
                          type="text"
                          value={profileDept}
                          onChange={(e) => setProfileDept(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-sm text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Private Contact Phone (Shared only during approved handovers)
                      </label>
                      <input
                        type="text"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        placeholder="+1 (555) 000-0000"
                        className="w-full min-h-[44px] rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2 text-sm text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                    >
                      Save Profile Changes
                    </button>
                  </form>

                  {!user.emailVerified && (
                    <form
                      onSubmit={handleVerifyToken}
                      className="p-5 rounded-2xl glass-surface border border-amber-800/50 space-y-3"
                    >
                      <h3 className="text-sm font-semibold text-amber-200">
                        Verify Your Campus Email ({user.email})
                      </h3>
                      <p className="text-xs text-slate-400">
                        Paste your verification token from registration to mark your campus identity as verified.
                      </p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={verifyTokenInput}
                          onChange={(e) => setVerifyTokenInput(e.target.value)}
                          placeholder="Enter verification token"
                          className="flex-1 min-h-[44px] rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white font-mono"
                        />
                        <button
                          type="submit"
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold"
                        >
                          Verify
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {activeTab === 'admin' && user?.role === 'admin' && (
                <AdminDashboardView
                  onRefreshGlobal={() => {
                    loadDashboard();
                    onRefreshStats();
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
