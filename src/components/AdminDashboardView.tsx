import { useEffect, useState } from 'react';
import { Flag, MapPin, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  AgentActivity,
  AIMatch,
  CampusLocation,
  FoundItem,
  ItemCategory,
  LostItem,
  RecoveryRequest,
  UserProfile,
} from '../types/app.ts';

interface AdminOverviewData {
  users: UserProfile[];
  lostItems: LostItem[];
  foundItems: FoundItem[];
  matches: AIMatch[];
  recoveries: RecoveryRequest[];
  categories: ItemCategory[];
  locations: CampusLocation[];
  auditLogs: Array<{
    id: number;
    action: string;
    entityType: string;
    details: string;
    createdAt: string;
  }>;
  agentActivities: AgentActivity[];
}

export function AdminDashboardView({ onRefreshGlobal }: { onRefreshGlobal: () => void }) {
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'recoveries' | 'reports' | 'users' | 'taxonomy' | 'audit'>(
    'recoveries',
  );
  const [pickupLocation, setPickupLocation] = useState('Campus Security & Property Desk (SEC-01)');
  const [pickupInstructions, setPickupInstructions] = useState(
    'Present a valid campus ID at Window 1 between 8:00 AM and 6:00 PM.',
  );
  const [adminNotes, setAdminNotes] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newLocationName, setNewLocationName] = useState('');
  const [newLocationCode, setNewLocationCode] = useState('');
  const [newLocationZone, setNewLocationZone] = useState('Central Campus');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadOverview = async () => {
    try {
      const res = await authFetch('/api/admin/overview');
      if (res.ok) {
        const json = (await res.json()) as AdminOverviewData;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleDecision = async (recoveryId: number, decision: 'approve' | 'reject') => {
    const res = await authFetch(`/api/admin/recoveries/${recoveryId}/decision`, {
      method: 'POST',
      body: JSON.stringify({
        decision,
        pickupLocation,
        pickupInstructions,
        adminNotes,
      }),
    });
    if (res.ok) {
      setStatusMessage(
        decision === 'approve'
          ? `Recovery #${recoveryId} approved and pickup instructions dispatched.`
          : `Recovery #${recoveryId} declined.`,
      );
      setAdminNotes('');
      await loadOverview();
      onRefreshGlobal();
    }
  };

  const handleRoleChange = async (userId: number, role: string) => {
    const res = await authFetch(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      setStatusMessage('User role updated.');
      await loadOverview();
    }
  };

  const handleToggleFlag = async (type: 'lost' | 'found', id: number, isFlagged: boolean) => {
    const res = await authFetch(`/api/admin/items/${type}/${id}/flag`, {
      method: 'PATCH',
      body: JSON.stringify({
        isFlagged: !isFlagged,
        flagReason: !isFlagged ? 'Flagged by administrator for duplicate/review check' : '',
      }),
    });
    if (res.ok) {
      await loadOverview();
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    const res = await authFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ name: newCategoryName.trim() }),
    });
    if (res.ok) {
      setNewCategoryName('');
      await loadOverview();
      onRefreshGlobal();
    }
  };

  const handleDeleteCategory = async (id: number) => {
    const res = await authFetch(`/api/admin/categories/${id}`, { method: 'DELETE' });
    if (res.ok) {
      await loadOverview();
      onRefreshGlobal();
    }
  };

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLocationName.trim() || !newLocationCode.trim()) return;
    const res = await authFetch('/api/admin/locations', {
      method: 'POST',
      body: JSON.stringify({
        name: newLocationName.trim(),
        buildingCode: newLocationCode.trim(),
        zone: newLocationZone,
      }),
    });
    if (res.ok) {
      setNewLocationName('');
      setNewLocationCode('');
      await loadOverview();
      onRefreshGlobal();
    }
  };

  if (loading) {
    return <div className="h-96 rounded-2xl bg-slate-900/60 border border-slate-800 animate-pulse" />;
  }

  if (!data) {
    return (
      <div className="p-8 rounded-2xl glass-surface border border-slate-800 text-center text-sm text-slate-400">
        Administrator privileges are required to view this console.
      </div>
    );
  }

  const flaggedCount =
    data.lostItems.filter((i) => i.isFlagged).length +
    data.foundItems.filter((i) => i.isFlagged).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white tracking-tight">
            Administrator Operations Console
          </h2>
          <p className="text-sm text-slate-400 mt-1">
            Review verification evidence, resolve disputed claims, flag suspicious reports, and manage campus taxonomy.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-950/90 border border-slate-800/80">
          {[
            { id: 'recoveries', label: `Verifications (${data.recoveries.length})` },
            { id: 'reports', label: `Reports (${data.lostItems.length + data.foundItems.length})` },
            { id: 'users', label: `Users (${data.users.length})` },
            { id: 'taxonomy', label: 'Categories & Locations' },
            { id: 'audit', label: 'Audit & Agents' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Admin Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Registered Accounts', value: data.users.length },
          { label: 'Active AI Matches', value: data.matches.length },
          {
            label: 'Pending Reviews',
            value: data.recoveries.filter((r) => r.status === 'Admin Review').length,
          },
          { label: 'Flagged Reports', value: flaggedCount },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="p-4 rounded-2xl glass-surface border border-slate-800/90"
          >
            <div className="text-xs text-slate-400">{kpi.label}</div>
            <div className="text-2xl font-bold text-white font-mono tabular-nums mt-1">
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {statusMessage && (
        <div
          aria-live="polite"
          className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-200"
        >
          {statusMessage}
        </div>
      )}

      {tab === 'recoveries' && (
        <div className="space-y-4">
          {data.recoveries.length === 0 && (
            <div className="p-8 rounded-2xl glass-surface border border-slate-800 text-center text-sm text-slate-400">
              No recovery verification requests queued.
            </div>
          )}
          {data.recoveries.map((rec) => {
            const match = data.matches.find((m) => m.id === rec.matchId);
            const lost = match ? data.lostItems.find((l) => l.id === match.lostItemId) : null;
            const found = match ? data.foundItems.find((f) => f.id === match.foundItemId) : null;
            return (
              <div
                key={rec.id}
                className="p-5 rounded-2xl glass-surface border border-slate-800/90 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-mono text-slate-400 tabular-nums">
                      Recovery #{rec.id} · Match #{rec.matchId} · Status: {rec.status}
                    </div>
                    <h3 className="text-base font-semibold text-white mt-0.5">
                      {lost?.itemName ?? 'Lost Item'} ↔ {found?.itemName ?? 'Found Item'}
                    </h3>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-mono font-bold text-cyan-300 tabular-nums">
                      Verification Score: {rec.aiVerificationScore ?? 'N/A'}%
                    </div>
                  </div>
                </div>

                {lost?.privateDetails && (
                  <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800 text-xs space-y-1">
                    <span className="font-semibold text-indigo-300">
                      Ground-Truth Owner Clues:
                    </span>
                    <p className="text-slate-300">{lost.privateDetails}</p>
                    {found?.privateCustodyNotes && (
                      <p className="text-slate-400">
                        Finder Custody Notes: {found.privateCustodyNotes}
                      </p>
                    )}
                  </div>
                )}

                {rec.answers && rec.answers.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      Claimant Submitted Answers:
                    </div>
                    {rec.answers.map((ans) => {
                      const q = rec.questions?.find((item) => item.id === ans.questionId);
                      return (
                        <div
                          key={ans.id}
                          className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs space-y-1"
                        >
                          <p className="text-slate-400">Q: {q?.questionText}</p>
                          <p className="text-white font-medium">A: {ans.answerText}</p>
                          <p className="text-indigo-300 font-mono tabular-nums">
                            Agent Score: {ans.aiEvaluationScore}% · {ans.aiEvaluationNotes}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {(rec.status === 'Admin Review' || rec.status === 'Verification Pending') && (
                  <div className="pt-3 border-t border-slate-800/80 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={pickupLocation}
                        onChange={(e) => setPickupLocation(e.target.value)}
                        placeholder="Pickup Location"
                        className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={pickupInstructions}
                        onChange={(e) => setPickupInstructions(e.target.value)}
                        placeholder="Collection Instructions"
                        className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <input
                      type="text"
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Optional administrator decision notes..."
                      className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
                    />
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => handleDecision(rec.id, 'approve')}
                        className="px-4 py-2 min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Approve Ownership & Share Pickup
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecision(rec.id, 'reject')}
                        className="px-4 py-2 min-h-[44px] rounded-lg bg-red-900/60 hover:bg-red-800/70 text-red-100 text-xs font-semibold"
                      >
                        Decline Claim
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'reports' && (
        <div className="rounded-2xl glass-surface border border-slate-800/90 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Flag</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.lostItems.map((item) => (
                <tr key={`lost-${item.id}`} className="hover:bg-slate-900/40">
                  <td className="py-3 px-4 font-mono text-amber-300">LOST #{item.id}</td>
                  <td className="py-3 px-4 font-medium text-white">{item.itemName}</td>
                  <td className="py-3 px-4 text-slate-300">{item.category}</td>
                  <td className="py-3 px-4 text-slate-400">{item.locationText}</td>
                  <td className="py-3 px-4 text-slate-300">{item.status}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleFlag('lost', item.id, item.isFlagged)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs ${
                        item.isFlagged
                          ? 'bg-red-950/70 text-red-200 border border-red-800'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Flag className="w-3 h-3" />
                      {item.isFlagged ? 'Flagged' : 'Flag'}
                    </button>
                  </td>
                </tr>
              ))}
              {data.foundItems.map((item) => (
                <tr key={`found-${item.id}`} className="hover:bg-slate-900/40">
                  <td className="py-3 px-4 font-mono text-cyan-300">FOUND #{item.id}</td>
                  <td className="py-3 px-4 font-medium text-white">{item.itemName}</td>
                  <td className="py-3 px-4 text-slate-300">{item.category}</td>
                  <td className="py-3 px-4 text-slate-400">{item.locationText}</td>
                  <td className="py-3 px-4 text-slate-300">{item.status}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleFlag('found', item.id, item.isFlagged)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs ${
                        item.isFlagged
                          ? 'bg-red-950/70 text-red-200 border border-red-800'
                          : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <Flag className="w-3 h-3" />
                      {item.isFlagged ? 'Flagged' : 'Flag'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-2xl glass-surface border border-slate-800/90 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Verified</th>
                <th className="py-3 px-4">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-900/40">
                  <td className="py-3 px-4 font-medium text-white flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-slate-500" />
                    {u.fullName}
                  </td>
                  <td className="py-3 px-4 text-slate-300">{u.email}</td>
                  <td className="py-3 px-4 text-slate-400">{u.department || '—'}</td>
                  <td className="py-3 px-4 text-slate-300">
                    {u.emailVerified ? 'Verified' : 'Unverified'}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      className="rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs text-white"
                    >
                      <option value="student">Student</option>
                      <option value="faculty">Faculty</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'taxonomy' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl glass-surface border border-slate-800/90 space-y-4">
            <h3 className="text-base font-semibold text-white">Manage Item Categories</h3>
            <form onSubmit={handleAddCategory} className="flex gap-2">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="New category name..."
                className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
            <div className="divide-y divide-slate-800/70">
              {data.categories.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">{c.name}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(c.id)}
                    className="p-1.5 text-slate-500 hover:text-red-400"
                    aria-label={`Delete ${c.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-2xl glass-surface border border-slate-800/90 space-y-4">
            <h3 className="text-base font-semibold text-white">Manage Campus Locations</h3>
            <form onSubmit={handleAddLocation} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newLocationName}
                onChange={(e) => setNewLocationName(e.target.value)}
                placeholder="Building / Area"
                className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={newLocationCode}
                onChange={(e) => setNewLocationCode(e.target.value)}
                placeholder="Code (e.g. SCI-04)"
                className="rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Spot
              </button>
            </form>
            <div className="divide-y divide-slate-800/70">
              {data.locations.map((loc) => (
                <div key={loc.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-slate-200 font-medium flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 text-cyan-400" />
                      {loc.name}
                    </span>
                    <span className="text-slate-500 font-mono">
                      {loc.buildingCode} · {loc.zone}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-2xl glass-surface border border-slate-800/90 p-5 space-y-3 max-h-[500px] overflow-y-auto">
          <h3 className="text-base font-semibold text-white">System Audit Logs</h3>
          {data.auditLogs.map((log) => (
            <div
              key={log.id}
              className="p-3 rounded-xl bg-slate-950/60 border border-slate-800/80 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <span className="font-mono text-indigo-300">{log.action}</span>
                <p className="text-slate-300 mt-0.5">{log.details}</p>
              </div>
              <span className="text-slate-500 font-mono tabular-nums shrink-0">
                {new Date(log.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
