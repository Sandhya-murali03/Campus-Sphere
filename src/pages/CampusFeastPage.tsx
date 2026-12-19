import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import { estimateCampusFeastDemand } from '../lib/domain';
import type { EventRecord } from '../types/api';

const FEAST_BANNER = '/src/assets/images/campus_feast_buffet_1797676600302.jpg';
const CATEGORY_CHOICES = ['South Indian', 'North Indian Meals', 'Biryani', 'Snacks & Chai', 'Beverages'];

export const CampusFeastPage: React.FC = () => {
  const { catalog, activeCampusId, dbUser, setAuthModalOpen, toast } = useApp();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [venue, setVenue] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [expectedAttendance, setExpectedAttendance] = useState(120);
  const [vegRatioPercent, setVegRatioPercent] = useState(75);
  const [budgetPerStudent, setBudgetPerStudent] = useState(140);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([
    'North Indian Meals',
    'Snacks & Chai',
  ]);
  const [selectedRestaurants, setSelectedRestaurants] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  const preview = useMemo(
    () =>
      estimateCampusFeastDemand({
        expectedAttendance,
        vegRatioPercent,
        budgetPerStudent,
        categories: selectedCategories,
      }),
    [expectedAttendance, vegRatioPercent, budgetPerStudent, selectedCategories],
  );

  const eventsQuery = useQuery<{ events: EventRecord[] }>({
    queryKey: ['events', activeCampusId ?? 'all'],
    queryFn: async () => {
      const qs = activeCampusId ? `?campusId=${activeCampusId}` : '';
      const res = await fetch(`/api/events${qs}`);
      if (!res.ok) throw new Error('Failed to load events');
      return res.json();
    },
  });

  const toggleCategory = (cat: string) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  const toggleRestaurant = (id: number) => {
    setSelectedRestaurants((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbUser) {
      setAuthModalOpen(true);
      return;
    }
    if (!activeCampusId) return;
    if (selectedCategories.length === 0) {
      toast('Select at least one food category.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          campusId: activeCampusId,
          name,
          description,
          venue,
          eventDate: new Date(eventDate).toISOString(),
          expectedAttendance,
          vegRatioPercent,
          budgetPerStudent,
          foodCategories: selectedCategories,
          restaurantIds: selectedRestaurants,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit event request');
      setName('');
      setDescription('');
      setVenue('');
      setEventDate('');
      setSelectedRestaurants([]);
      await queryClient.invalidateQueries({ queryKey: ['events'] });
      toast('Event catering request submitted', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const decideEvent = async (id: number, status: 'approved' | 'rejected') => {
    try {
      const res = await authFetch(`/api/events/${id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error('Failed to update event decision');
      await queryClient.invalidateQueries({ queryKey: ['events'] });
      toast(`Event marked ${status}`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const isAdmin = dbUser?.role === 'campus_admin' || dbUser?.role === 'super_admin';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-10">
      {/* Banner */}
      <div className="relative h-52 sm:h-64 rounded-2xl overflow-hidden border border-slate-200">
        <img
          src={FEAST_BANNER}
          alt="Campus festival catering buffet table"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/40 to-transparent flex items-end p-6 sm:p-8">
          <div className="max-w-2xl text-white">
            <h1 className="font-display text-3xl sm:text-4xl font-bold">CampusFeast</h1>
            <p className="text-sm text-slate-200 mt-1">
              Estimate quantities transparently, request restaurant quotations, and route college
              event catering through campus administration.
            </p>
          </div>
        </div>
      </div>

      {/* Form + Live Calculation Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 bg-white border border-slate-200/80 rounded-xl p-6 space-y-4"
        >
          <h2 className="font-display text-xl font-bold text-[#0F172A]">Plan a campus event</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Event name</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Annual Robotics Hackathon Lunch"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Venue</label>
              <input
                required
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="IC&SR Auditorium Atrium"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Date & time</label>
              <input
                type="datetime-local"
                required
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Event description</label>
              <textarea
                required
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Serving lunch and evening refreshments for student teams and judges."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Expected students
              </label>
              <input
                type="number"
                min={10}
                max={10000}
                value={expectedAttendance}
                onChange={(e) => setExpectedAttendance(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Budget per student (₹)
              </label>
              <input
                type="number"
                min={40}
                max={2000}
                value={budgetPerStudent}
                onChange={(e) => setBudgetPerStudent(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <div className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                <label htmlFor="veg-ratio">Vegetarian ratio</label>
                <span className="font-mono tabular-nums">
                  {vegRatioPercent}% Veg · {100 - vegRatioPercent}% Non-Veg
                </span>
              </div>
              <input
                id="veg-ratio"
                type="range"
                min={0}
                max={100}
                step={5}
                value={vegRatioPercent}
                onChange={(e) => setVegRatioPercent(Number(e.target.value))}
                className="w-full accent-[#0D7A5F]"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">Food categories</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORY_CHOICES.map((cat) => {
                const active = selectedCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0D7A5F] text-white border-[#0A624C]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-700 mb-2">
              Invite partner kitchens for quotation (optional)
            </p>
            <div className="flex flex-wrap gap-2">
              {(catalog?.restaurants ?? []).map((r) => {
                const active = selectedRestaurants.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => toggleRestaurant(r.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full sm:w-auto px-6 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium hover:bg-[#0A624C] cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Submitting...' : dbUser ? 'Submit event request' : 'Sign in to submit'}
          </button>
        </form>

        {/* Live demand calculation */}
        <aside className="lg:col-span-5 bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Live demand & cost estimate
          </h2>
          <div className="pt-2 border-t border-slate-100">
            <p className="text-xs text-slate-500">Estimated total budget</p>
            <p className="font-mono text-3xl font-semibold tabular-nums text-[#0D7A5F]">
              ₹{preview.estimatedTotalCost.toLocaleString('en-IN')}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm pt-2 border-t border-slate-100">
            <div>
              <dt className="text-xs text-slate-500">Veg meal plates</dt>
              <dd className="font-mono font-semibold tabular-nums">
                {preview.estimatedQuantityBreakdown['vegMeals']}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Non-veg plates</dt>
              <dd className="font-mono font-semibold tabular-nums">
                {preview.estimatedQuantityBreakdown['nonVegMeals']}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Beverage cups</dt>
              <dd className="font-mono font-semibold tabular-nums">
                {preview.estimatedQuantityBreakdown['beverageCups']}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Buffer plates (10%)</dt>
              <dd className="font-mono font-semibold tabular-nums">
                {preview.estimatedQuantityBreakdown['backupBufferPlates']}
              </dd>
            </div>
          </dl>
          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
            {preview.calculationSummary}
          </p>
        </aside>
      </section>

      {/* Submitted Events */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl font-bold text-[#0F172A]">Event requests</h2>
        {(eventsQuery.data?.events.length ?? 0) === 0 ? (
          <div className="bg-white border border-slate-200/80 rounded-xl p-8 text-center text-sm text-slate-600">
            No CampusFeast event requests yet. Submit your first symposium or fest proposal above.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {(eventsQuery.data?.events ?? []).map((ev) => (
              <article
                key={ev.id}
                className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">
                      {new Date(ev.eventDate).toLocaleString('en-IN')} · {ev.venue}
                    </p>
                    <h3 className="font-display text-lg font-bold text-[#0F172A]">{ev.name}</h3>
                  </div>
                  <span className="text-xs font-medium text-[#0D7A5F] capitalize whitespace-nowrap">
                    {ev.status}
                  </span>
                </div>
                <p className="text-sm text-slate-600">{ev.description}</p>
                <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                  <span>{ev.expectedAttendance} attendees</span>
                  <span>{ev.vegRatioPercent}% veg</span>
                  <span className="font-mono font-medium text-[#0F172A]">
                    Est. ₹{ev.estimatedTotalCost.toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{ev.calculationSummary}</p>

                {ev.quotations.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                    <p className="font-medium text-slate-700">Partner quotations</p>
                    {ev.quotations.map((q) => (
                      <div key={q.id} className="flex justify-between text-slate-600">
                        <span>{q.restaurantName}</span>
                        <span className="font-mono tabular-nums">
                          {q.quotedTotalCost ? `₹${q.quotedTotalCost.toLocaleString('en-IN')}` : 'Awaiting quote'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {isAdmin && (ev.status === 'submitted' || ev.status === 'quoted') && (
                  <div className="flex gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => decideEvent(ev.id, 'approved')}
                      className="px-3.5 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium cursor-pointer"
                    >
                      Approve event
                    </button>
                    <button
                      type="button"
                      onClick={() => decideEvent(ev.id, 'rejected')}
                      className="px-3.5 py-1.5 rounded-lg border border-red-300 text-red-700 text-xs font-medium cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
