import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { AuthModal } from './components/AuthModal.tsx';
import { DashboardWorkspace, type WorkspaceTab } from './components/DashboardWorkspace.tsx';
import { LandingView } from './components/LandingView.tsx';
import { auth, authFetch } from './lib/firebase.ts';
import type { PlatformStatsResponse, UserProfile } from './types/app.ts';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [statsData, setStatsData] = useState<PlatformStatsResponse | null>(null);
  const [viewMode, setViewMode] = useState<'landing' | 'workspace'>('landing');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  const refreshStats = async () => {
    try {
      const res = await fetch('/api/stats');
      if (res.ok) {
        const json = (await res.json()) as PlatformStatsResponse;
        setStatsData(json);
      }
    } catch (err) {
      console.error('Failed to load platform stats:', err);
    }
  };

  useEffect(() => {
    refreshStats();
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const res = await authFetch('/api/auth/me');
          if (res.ok) {
            const json = await res.json();
            setUser(json.user);
          }
        } catch {
          // Ignore transient auth sync error
        }
      }
    });
    return () => unsub();
  }, []);

  const handleOpenAuth = (mode: 'login' | 'register' = 'login') => {
    setAuthMode(mode);
    setAuthOpen(true);
  };

  const handleEnterWorkspace = (tab: string = 'overview') => {
    setActiveTab(tab as WorkspaceTab);
    setViewMode('workspace');
  };

  return (
    <>
      {viewMode === 'landing' ? (
        <LandingView
          statsData={statsData}
          user={user}
          onOpenAuth={handleOpenAuth}
          onEnterWorkspace={handleEnterWorkspace}
        />
      ) : (
        <DashboardWorkspace
          user={user}
          statsData={statsData}
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          onBackToLanding={() => setViewMode('landing')}
          onRequireAuth={() => handleOpenAuth('login')}
          onUserUpdated={(u) => setUser(u)}
          onRefreshStats={refreshStats}
        />
      )}

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        initialMode={authMode}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          if (viewMode === 'landing') {
            setActiveTab('overview');
            setViewMode('workspace');
          }
        }}
      />
    </>
  );
}
