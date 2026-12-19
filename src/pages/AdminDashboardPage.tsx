import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { Campus, EventRecord, PickupPoint, Restaurant } from '../types/api';

interface AdminOverview {
  campuses: Campus[];
  pickupPoints: PickupPoint[];
  restaurants: Restaurant[];
  users: Array<{ id: number; email: string; fullName: string; role: string; createdAt: string }>;
  events: EventRecord[];
  orderStats: { totalOrders: number; totalRevenue: number };
  auditLogs: Array<{ id: number; action: string; entityType: string; entityId: string; createdAt: string }>;
}

interface ConfigHealthReport {
  razorpay: {
    configured: boolean;
    webhookConfigured: boolean;
    mode: 'test' | 'live' | 'unconfigured';
    missingVars: string[];
  };
  resend: {
    configured: boolean;
    fromConfigured: boolean;
    missingVars: string[];
  };
  cloudinary: {
    configured: boolean;
    missingVars: string[];
  };
  gemini: {
    configured: boolean;
    missingVars: string[];
  };
  database: {
    configured: boolean;
    missingVars: string[];
  };
  superAdmin: {
    configured: boolean;
    missingVars: string[];
  };
  cors: {
    allowedOriginCount: number;
    productionStrict: boolean;
    missingVars: string[];
  };
  unrecognizedVars: {
    raypayIdPresent: boolean;
    note: string;
  };
  checkedAt: string;
}

type ProbeResults = Record<
  string,
  { status: 'ok' | 'error' | 'unconfigured'; message: string; httpStatus?: number }
>;

export const AdminDashboardPage: React.FC = () => {
  const { dbUser, setAuthModalOpen, toast } = useApp();
  const queryClient = useQueryClient();

  const [announcement, setAnnouncement] = useState('');
  const [podName, setPodName] = useState('');
  const [podZone, setPodZone] = useState('');
  const [podInstructions, setPodInstructions] = useState('');
  const [podLat, setPodLat] = useState('12.9912');
  const [podLng, setPodLng] = useState('80.2345');
  const [probeResults, setProbeResults] = useState<ProbeResults | null>(null);
  const [testingIntegrations, setTestingIntegrations] = useState(false);

  const isAdmin = dbUser?.role === 'campus_admin' || dbUser?.role === 'super_admin';

  const overviewQuery = useQuery<AdminOverview>({
    queryKey: ['admin-overview', dbUser?.id],
    enabled: Boolean(isAdmin),
    queryFn: async () => {
      const res = await authFetch('/api/admin/overview');
      if (!res.ok) throw new Error('Failed to load admin console');
      return res.json();
    },
  });

  const configHealthQuery = useQuery<ConfigHealthReport>({
    queryKey: ['admin-config-health', dbUser?.id],
    enabled: Boolean(isAdmin),
    queryFn: async () => {
      const res = await authFetch('/api/config/health');
      if (!res.ok) throw new Error('Failed to load integration health');
      return res.json();
    },
  });

  const runIntegrationTests = async () => {
    setTestingIntegrations(true);
    try {
      const res = await authFetch('/api/config/health/test', { method: 'POST' });
      const data = (await res.json()) as { results?: ProbeResults; error?: string };
      if (!res.ok || !data.results) {
        throw new Error(data.error || 'Integration probe failed');
      }
      setProbeResults(data.results);
      toast('Integration connectivity check complete', 'info');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setTestingIntegrations(false);
    }
  };

  if (!dbUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold">Campus Admin Console</h1>
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-6 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium cursor-pointer"
        >
          Sign in
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 pt-16 text-center space-y-2">
        <h1 className="font-display text-2xl font-bold">Administrator access required</h1>
        <p className="text-sm text-slate-600">
          Set <code className="font-mono">SUPER_ADMIN_EMAIL</code> in server environment variables
          or ask a Super Admin to grant campus administrator permissions.
        </p>
      </div>
    );
  }

  const primaryCampus = overviewQuery.data?.campuses[0];

  const updateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryCampus) return;
    const res = await authFetch(`/api/admin/campus/${primaryCampus.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ announcement }),
    });
    if (res.ok) {
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      setAnnouncement('');
      toast('Campus announcement updated', 'success');
    }
  };

  const addPickupPod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryCampus) return;
    const res = await authFetch('/api/admin/pickup-points', {
      method: 'POST',
      body: JSON.stringify({
        campusId: primaryCampus.id,
        name: podName,
        zone: podZone,
        instructions: podInstructions,
        latitude: Number(podLat),
        longitude: Number(podLng),
      }),
    });
    if (res.ok) {
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      setPodName('');
      setPodZone('');
      setPodInstructions('');
      toast('Verified pickup pod added', 'success');
    }
  };

  const approveRestaurant = async (id: number, approvalStatus: 'approved' | 'rejected') => {
    const res = await authFetch(`/api/admin/restaurants/${id}/approval`, {
      method: 'PATCH',
      body: JSON.stringify({ approvalStatus }),
    });
    if (res.ok) {
      await queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      toast(`Restaurant ${approvalStatus}`, 'success');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">Campus Administration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Verify pickup locations, approve partner restaurants, publish campus announcements, and
          review audit logs.
        </p>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total orders</p>
          <p className="font-mono text-2xl font-bold tabular-nums mt-1">
            {overviewQuery.data?.orderStats.totalOrders ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Total volume</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-[#0D7A5F] mt-1">
            ₹{(overviewQuery.data?.orderStats.totalRevenue ?? 0).toLocaleString('en-IN')}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Registered users</p>
          <p className="font-mono text-2xl font-bold tabular-nums mt-1">
            {overviewQuery.data?.users.length ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Verified pods</p>
          <p className="font-mono text-2xl font-bold tabular-nums mt-1">
            {overviewQuery.data?.pickupPoints.length ?? 0}
          </p>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={updateAnnouncement}
          className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3"
        >
          <h2 className="font-display text-lg font-bold">Campus announcement</h2>
          <p className="text-xs text-slate-500">Current: {primaryCampus?.announcement ?? 'None'}</p>
          <textarea
            required
            rows={2}
            value={announcement}
            onChange={(e) => setAnnouncement(e.target.value)}
            placeholder="Publish updated dining hours or event guidance..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium cursor-pointer"
          >
            Publish announcement
          </button>
        </form>

        <form
          onSubmit={addPickupPod}
          className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3"
        >
          <h2 className="font-display text-lg font-bold">Add verified CampusPod</h2>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              value={podName}
              onChange={(e) => setPodName(e.target.value)}
              placeholder="Pod name"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <input
              required
              value={podZone}
              onChange={(e) => setPodZone(e.target.value)}
              placeholder="Campus zone"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <input
            required
            value={podInstructions}
            onChange={(e) => setPodInstructions(e.target.value)}
            placeholder="Pickup landmark instructions"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              value={podLat}
              onChange={(e) => setPodLat(e.target.value)}
              placeholder="Latitude"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
            <input
              required
              value={podLng}
              onChange={(e) => setPodLng(e.target.value)}
              placeholder="Longitude"
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-sm font-medium cursor-pointer"
          >
            Add verified pod
          </button>
        </form>
      </section>

      <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-lg font-bold">Restaurant approvals</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-4">Restaurant</th>
                <th className="py-2 pr-4">Cuisine</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(overviewQuery.data?.restaurants ?? []).map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-4 font-medium">{r.name}</td>
                  <td className="py-2.5 pr-4 text-slate-600">{r.cuisineType}</td>
                  <td className="py-2.5 pr-4 capitalize">{r.approvalStatus}</td>
                  <td className="py-2.5 flex gap-2">
                    {r.approvalStatus !== 'approved' && (
                      <button
                        type="button"
                        onClick={() => approveRestaurant(r.id, 'approved')}
                        className="text-xs font-medium text-[#0D7A5F] hover:underline cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    {r.approvalStatus !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => approveRestaurant(r.id, 'rejected')}
                        className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
                      >
                        Reject
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Integrations &amp; secrets health</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Reports configuration presence only — secret values are never returned or displayed.
            </p>
          </div>
          <button
            type="button"
            disabled={testingIntegrations}
            onClick={runIntegrationTests}
            className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-medium cursor-pointer disabled:opacity-60"
          >
            {testingIntegrations ? 'Testing…' : 'Test configured integrations'}
          </button>
        </div>

        {configHealthQuery.data ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                    <th className="py-2 pr-4">Integration</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Missing env vars</th>
                    <th className="py-2">Live test</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    {
                      key: 'database',
                      label: 'PostgreSQL (Cloud SQL)',
                      ok: configHealthQuery.data.database.configured,
                      state: configHealthQuery.data.database.configured ? 'Configured' : 'Missing',
                      missing: configHealthQuery.data.database.missingVars,
                    },
                    {
                      key: 'gemini',
                      label: 'Gemini API',
                      ok: configHealthQuery.data.gemini.configured,
                      state: configHealthQuery.data.gemini.configured ? 'Configured' : 'Missing',
                      missing: configHealthQuery.data.gemini.missingVars,
                    },
                    {
                      key: 'razorpay',
                      label: 'Razorpay Checkout & Webhook',
                      ok: configHealthQuery.data.razorpay.configured,
                      state: configHealthQuery.data.razorpay.configured
                        ? `Configured (${configHealthQuery.data.razorpay.mode})`
                        : 'Missing',
                      missing: configHealthQuery.data.razorpay.missingVars,
                    },
                    {
                      key: 'resend',
                      label: 'Resend Transactional Email',
                      ok: configHealthQuery.data.resend.configured,
                      state: configHealthQuery.data.resend.configured ? 'Configured' : 'Missing',
                      missing: configHealthQuery.data.resend.missingVars,
                    },
                    {
                      key: 'cloudinary',
                      label: 'Cloudinary Image Uploads',
                      ok: configHealthQuery.data.cloudinary.configured,
                      state: configHealthQuery.data.cloudinary.configured ? 'Configured' : 'Missing',
                      missing: configHealthQuery.data.cloudinary.missingVars,
                    },
                    {
                      key: 'superAdmin',
                      label: 'Super Admin Email',
                      ok: configHealthQuery.data.superAdmin.configured,
                      state: configHealthQuery.data.superAdmin.configured ? 'Configured' : 'Missing',
                      missing: configHealthQuery.data.superAdmin.missingVars,
                    },
                    {
                      key: 'cors',
                      label: 'CORS Strict Allowlist',
                      ok: configHealthQuery.data.cors.allowedOriginCount > 0,
                      state: `${configHealthQuery.data.cors.allowedOriginCount} origin(s) allowed`,
                      missing: configHealthQuery.data.cors.missingVars,
                    },
                  ].map((row) => {
                    const probe = probeResults?.[row.key];
                    return (
                      <tr key={row.key}>
                        <td className="py-2.5 pr-4 font-medium text-[#0F172A]">{row.label}</td>
                        <td
                          className={`py-2.5 pr-4 text-xs font-medium ${
                            row.ok ? 'text-[#0D7A5F]' : 'text-amber-700'
                          }`}
                        >
                          {row.state}
                        </td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-slate-600">
                          {row.missing.length > 0 ? row.missing.join(', ') : '—'}
                        </td>
                        <td className="py-2.5 text-xs text-slate-600">
                          {probe ? (
                            <span
                              className={
                                probe.status === 'ok'
                                  ? 'text-[#0D7A5F] font-medium'
                                  : probe.status === 'error'
                                    ? 'text-red-700 font-medium'
                                    : 'text-slate-500'
                              }
                            >
                              {probe.message}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
              <span className="font-semibold">RAYPAY_ID check:</span>{' '}
              {configHealthQuery.data.unrecognizedVars.raypayIdPresent
                ? 'Detected in runtime environment, but NOT mapped to Razorpay.'
                : 'Not set in runtime environment.'}{' '}
              {configHealthQuery.data.unrecognizedVars.note}
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">Loading configuration report…</p>
        )}
      </section>

      <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3">
        <h2 className="font-display text-lg font-bold">Recent audit logs</h2>
        {(overviewQuery.data?.auditLogs.length ?? 0) === 0 ? (
          <p className="text-sm text-slate-500">No sensitive actions logged yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-xs font-mono">
            {(overviewQuery.data?.auditLogs ?? []).map((log) => (
              <li key={log.id} className="py-2 flex flex-wrap justify-between gap-2 text-slate-600">
                <span>
                  {log.action} · {log.entityType}#{log.entityId}
                </span>
                <span className="tabular-nums">
                  {new Date(log.createdAt).toLocaleString('en-IN')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
