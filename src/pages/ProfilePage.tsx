import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { NotificationRecord } from '../types/api';

export const ProfilePage: React.FC = () => {
  const {
    dbUser,
    studentProfile,
    catalog,
    refreshMe,
    signOutUser,
    setAuthModalOpen,
    toast,
  } = useApp();
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [campusId, setCampusId] = useState<string>('');
  const [collegeName, setCollegeName] = useState('');
  const [department, setDepartment] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState(2);
  const [monthlyFoodBudget, setMonthlyFoodBudget] = useState(4500);
  const [dietaryPreference, setDietaryPreference] = useState<'all' | 'veg' | 'non_veg' | 'vegan' | 'jain'>('veg');
  const [savedAddress, setSavedAddress] = useState('');
  const [preferredPickupPointId, setPreferredPickupPointId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (dbUser) {
      setFullName(dbUser.fullName);
      setPhone(dbUser.phone ?? '');
      setCampusId(dbUser.campusId ? String(dbUser.campusId) : '');
    }
    if (studentProfile) {
      setCollegeName(studentProfile.collegeName);
      setDepartment(studentProfile.department);
      setYearOfStudy(studentProfile.yearOfStudy);
      setMonthlyFoodBudget(studentProfile.monthlyFoodBudget);
      setDietaryPreference(studentProfile.dietaryPreference);
      setSavedAddress(studentProfile.savedAddress ?? '');
      setPreferredPickupPointId(
        studentProfile.preferredPickupPointId ? String(studentProfile.preferredPickupPointId) : '',
      );
    }
  }, [dbUser, studentProfile]);

  const notificationsQuery = useQuery<{ notifications: NotificationRecord[] }>({
    queryKey: ['notifications', dbUser?.id],
    enabled: Boolean(dbUser),
    queryFn: async () => {
      const res = await authFetch('/api/notifications');
      if (!res.ok) throw new Error('Failed to load notifications');
      return res.json();
    },
  });

  if (!dbUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">Your profile</h1>
        <p className="text-sm text-slate-600">
          Sign in to manage your campus profile, food budget, pickup pod, and notifications.
        </p>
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

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName,
          phone: phone || null,
          campusId: campusId ? Number(campusId) : undefined,
          collegeName: collegeName || 'IIT Madras',
          department: department || 'Computer Science',
          yearOfStudy,
          monthlyFoodBudget,
          dietaryPreference,
          savedAddress: savedAddress || null,
          preferredPickupPointId: preferredPickupPointId ? Number(preferredPickupPointId) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save profile');
      await refreshMe();
      toast('Profile saved to database', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const switchRole = async (role: 'student' | 'restaurant_partner' | 'delivery_partner') => {
    try {
      const res = await authFetch('/api/auth/request-role', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      if (!res.ok) throw new Error('Could not switch role');
      await refreshMe();
      toast(`Workspace switched to ${role.replace(/_/g, ' ')}`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const markAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    await refreshMe();
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">{dbUser.fullName}</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {dbUser.email} · Role: <span className="capitalize font-medium">{dbUser.role.replace(/_/g, ' ')}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={signOutUser}
          className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          Sign out
        </button>
      </div>

      {/* Role Dashboards */}
      <section className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-base font-bold text-[#0F172A]">Role workspaces</h2>
        <div className="flex flex-wrap gap-3 text-sm">
          <Link to="/partner" className="px-4 py-2 rounded-lg border border-slate-300 hover:border-[#0D7A5F]">
            Restaurant Partner Dashboard
          </Link>
          <Link to="/delivery" className="px-4 py-2 rounded-lg border border-slate-300 hover:border-[#0D7A5F]">
            Delivery Partner App
          </Link>
          {(dbUser.role === 'campus_admin' || dbUser.role === 'super_admin') && (
            <Link to="/admin" className="px-4 py-2 rounded-lg border border-[#0D7A5F] text-[#0D7A5F]">
              Campus Admin Console
            </Link>
          )}
        </div>
        {dbUser.role !== 'super_admin' && dbUser.role !== 'campus_admin' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs text-slate-600">
            <span>Switch account mode:</span>
            {(['student', 'restaurant_partner', 'delivery_partner'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => switchRole(r)}
                className={`px-3 py-1 rounded-md border cursor-pointer capitalize ${
                  dbUser.role === r
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white border-slate-300 hover:bg-slate-50'
                }`}
              >
                {r.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={saveProfile}
          className="lg:col-span-7 bg-white border border-slate-200/80 rounded-xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#0F172A]">Student details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full name</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Phone number</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Campus</label>
              <select
                value={campusId}
                onChange={(e) => setCampusId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {(catalog?.campuses ?? []).map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">College name</label>
              <input
                required
                value={collegeName}
                onChange={(e) => setCollegeName(e.target.value)}
                placeholder="IIT Madras"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
              <input
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Computer Science"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Year of study</label>
              <input
                type="number"
                min={1}
                max={6}
                value={yearOfStudy}
                onChange={(e) => setYearOfStudy(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Monthly food budget (₹)
              </label>
              <input
                type="number"
                min={500}
                max={100000}
                value={monthlyFoodBudget}
                onChange={(e) => setMonthlyFoodBudget(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dietary pref</label>
              <select
                value={dietaryPreference}
                onChange={(e) => setDietaryPreference(e.target.value as typeof dietaryPreference)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="all">All</option>
                <option value="veg">Veg</option>
                <option value="non_veg">Non-Veg</option>
                <option value="vegan">Vegan</option>
                <option value="jain">Jain</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Saved hostel / room address
              </label>
              <input
                value={savedAddress}
                onChange={(e) => setSavedAddress(e.target.value)}
                placeholder="Ganga Hostel, Room 214"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Preferred pickup pod
              </label>
              <select
                value={preferredPickupPointId}
                onChange={(e) => setPreferredPickupPointId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">None selected</option>
                {(catalog?.pickupPoints ?? []).map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} — {p.zone}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save profile'}
          </button>
        </form>

        {/* Notifications */}
        <aside className="lg:col-span-5 bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">Notifications</h2>
            <button
              type="button"
              onClick={markAllRead}
              className="text-xs font-medium text-[#0D7A5F] hover:underline cursor-pointer"
            >
              Mark all read
            </button>
          </div>
          {(notificationsQuery.data?.notifications.length ?? 0) === 0 ? (
            <p className="text-sm text-slate-500">No notifications yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {(notificationsQuery.data?.notifications ?? []).map((n) => (
                <li key={n.id} className={`py-3 ${n.isRead ? 'opacity-70' : ''}`}>
                  <p className="text-sm font-medium text-[#0F172A]">{n.title}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{n.body}</p>
                  <p className="text-[11px] text-slate-400 mt-1 tabular-nums">
                    {new Date(n.createdAt).toLocaleString('en-IN')}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
};
