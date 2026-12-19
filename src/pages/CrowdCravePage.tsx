import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Copy, Plus, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { GroupDeal } from '../types/api';

export const CrowdCravePage: React.FC = () => {
  const {
    catalog,
    activeCampusId,
    dbUser,
    setAuthModalOpen,
    setAppliedGroupDealId,
    addToCart,
    setCartOpen,
    toast,
  } = useApp();
  const queryClient = useQueryClient();

  const [showCreate, setShowCreate] = useState(false);
  const [restaurantId, setRestaurantId] = useState<string>('');
  const [foodItemId, setFoodItemId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [discountPercent, setDiscountPercent] = useState(20);
  const [minParticipants, setMinParticipants] = useState(5);
  const [expiresInHours, setExpiresInHours] = useState(12);
  const [busy, setBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const dealsQuery = useQuery<{ deals: GroupDeal[] }>({
    queryKey: ['group-deals', activeCampusId ?? 'all', dbUser?.id],
    queryFn: async () => {
      const qs = activeCampusId ? `?campusId=${activeCampusId}` : '';
      const res = dbUser
        ? await authFetch(`/api/group-deals${qs}`)
        : await fetch(`/api/group-deals${qs}`);
      if (!res.ok) throw new Error('Failed to load group deals');
      return res.json();
    },
  });

  const restaurants = catalog?.restaurants ?? [];
  const selectedRestItems = (catalog?.foodItems ?? []).filter(
    (i) => String(i.restaurantId) === restaurantId,
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbUser) {
      setAuthModalOpen(true);
      return;
    }
    setBusy(true);
    try {
      const res = await authFetch('/api/group-deals', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: Number(restaurantId),
          foodItemId: foodItemId ? Number(foodItemId) : null,
          title,
          description,
          discountPercent,
          minParticipants,
          expiresInHours,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to propose deal');
      setShowCreate(false);
      setTitle('');
      setDescription('');
      await queryClient.invalidateQueries({ queryKey: ['group-deals'] });
      toast(
        data.deal.restaurantApproved
          ? 'Group deal published and active'
          : 'Group deal requested — waiting for restaurant approval',
        'success',
      );
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const actOnDeal = async (id: number, action: 'join' | 'leave' | 'approve' | 'cancel') => {
    if (!dbUser) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await authFetch(`/api/group-deals/${id}/${action}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Could not ${action} deal`);
      await queryClient.invalidateQueries({ queryKey: ['group-deals'] });
      toast(`Deal ${action === 'join' ? 'joined' : action === 'leave' ? 'left' : action === 'approve' ? 'approved' : 'cancelled'}`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const handleOrderWithDeal = (deal: GroupDeal) => {
    const matched = (catalog?.foodItems ?? []).find((f) =>
      deal.foodItemId ? f.id === deal.foodItemId : f.restaurantId === deal.restaurantId,
    );
    if (!matched) {
      toast('Add an item from this restaurant to apply the deal.', 'info');
      return;
    }
    addToCart(matched);
    setAppliedGroupDealId(deal.id);
    setCartOpen(true);
  };

  const copyInvite = (deal: GroupDeal) => {
    navigator.clipboard?.writeText(
      `Join "${deal.title}" on CampusSphere using invite code ${deal.inviteCode}`,
    );
    setCopiedId(deal.id);
    setTimeout(() => setCopiedId(null), 2000);
    toast('Invite code copied', 'info');
  };

  const canApprove =
    dbUser?.role === 'restaurant_partner' ||
    dbUser?.role === 'campus_admin' ||
    dbUser?.role === 'super_admin';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-[#0F172A]">CrowdCrave</h1>
          <p className="text-sm text-slate-600 mt-1 max-w-2xl">
            Pool demand with friends to unlock group discounts. Discounts only activate after the
            restaurant approves the request and the minimum headcount is met.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (!dbUser) {
              setAuthModalOpen(true);
              return;
            }
            if (!restaurantId && restaurants[0]) setRestaurantId(String(restaurants[0].id));
            setShowCreate((v) => !v);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium hover:bg-[#0A624C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{showCreate ? 'Close form' : 'Create group deal'}</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white border border-slate-200/80 rounded-xl p-6 grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Restaurant</label>
            <select
              required
              value={restaurantId}
              onChange={(e) => {
                setRestaurantId(e.target.value);
                setFoodItemId('');
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Select restaurant</option>
              {restaurants.map((r) => (
                <option key={r.id} value={String(r.id)}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Menu item (optional)</label>
            <select
              value={foodItemId}
              onChange={(e) => setFoodItemId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Entire restaurant menu</option>
              {selectedRestItems.map((i) => (
                <option key={i.id} value={String(i.id)}>
                  {i.name} (₹{i.price})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Deal title</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Hostel Block B Biryani Group Order"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
            <textarea
              required
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Looking for 5 students ordering before 8:30 PM delivery."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-3 gap-3 md:col-span-2">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Discount (%)</label>
              <input
                type="number"
                min={5}
                max={50}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min participants</label>
              <input
                type="number"
                min={2}
                max={100}
                value={minParticipants}
                onChange={(e) => setMinParticipants(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Expires in (hrs)</label>
              <input
                type="number"
                min={1}
                max={168}
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-[#0F172A] text-white text-sm font-medium hover:bg-[#0D7A5F] cursor-pointer disabled:opacity-60"
            >
              {busy ? 'Submitting...' : 'Submit deal proposal'}
            </button>
          </div>
        </form>
      )}

      {dealsQuery.isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 rounded-xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (dealsQuery.data?.deals.length ?? 0) === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-10 text-center space-y-2">
          <Users className="w-8 h-8 text-slate-400 mx-auto" />
          <h2 className="font-display text-lg font-bold text-[#0F172A]">No active group deals yet</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Start a real CrowdCrave proposal for your hostel or department. Once the restaurant
            approves it, classmates receive real-time updates as each person joins.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {(dealsQuery.data?.deals ?? []).map((deal) => {
            const pct = Math.min(100, Math.round((deal.currentParticipants / deal.minParticipants) * 100));
            const statusText =
              deal.status === 'threshold_reached'
                ? 'Threshold reached'
                : deal.status === 'requested'
                  ? 'Awaiting restaurant approval'
                  : deal.status === 'active'
                    ? 'Active'
                    : deal.status === 'expired'
                      ? 'Expired'
                      : deal.status === 'cancelled'
                        ? 'Cancelled'
                        : 'Approved';

            return (
              <article
                key={deal.id}
                className="bg-white border border-slate-200/80 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="text-xs text-slate-500 flex items-center justify-between gap-2">
                    <span className="truncate">{deal.restaurantName}</span>
                    <span
                      className={`font-medium whitespace-nowrap ${
                        deal.status === 'threshold_reached'
                          ? 'text-[#0D7A5F]'
                          : deal.status === 'requested'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {statusText}
                    </span>
                  </div>

                  <div>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">{deal.title}</h2>
                    <p className="text-sm text-slate-600 mt-1">{deal.description}</p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs text-slate-600 tabular-nums">
                      <span>
                        {deal.currentParticipants} of {deal.minParticipants} joined
                      </span>
                      <span className="font-mono">{deal.discountPercent}% requested off</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-[#0D7A5F] transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="text-xs text-slate-500 space-y-1 tabular-nums">
                    <div>
                      Invite code: <span className="font-mono text-[#0F172A]">{deal.inviteCode}</span>
                    </div>
                    <div>Expires: {new Date(deal.expiresAt).toLocaleString('en-IN')}</div>
                    {!deal.restaurantApproved && (
                      <div className="text-amber-700">
                        Discount is not guaranteed until the restaurant approves this deal.
                      </div>
                    )}
                    {deal.restaurantApproved && deal.discountedPrice !== null && (
                      <div className="text-[#0A624C] font-mono">
                        Target price: ₹{deal.discountedPrice} (was ₹{deal.originalPrice})
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100">
                  {deal.status !== 'expired' && deal.status !== 'cancelled' && (
                    <>
                      {deal.hasJoined ? (
                        <button
                          type="button"
                          onClick={() => actOnDeal(deal.id, 'leave')}
                          className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Leave deal
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => actOnDeal(deal.id, 'join')}
                          className="px-3.5 py-2 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium hover:bg-[#0A624C] cursor-pointer"
                        >
                          Join deal
                        </button>
                      )}

                      {deal.status === 'threshold_reached' && deal.restaurantApproved && deal.hasJoined && (
                        <button
                          type="button"
                          onClick={() => handleOrderWithDeal(deal)}
                          className="px-3.5 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                        >
                          Place my order
                        </button>
                      )}

                      {canApprove && !deal.restaurantApproved && (
                        <button
                          type="button"
                          onClick={() => actOnDeal(deal.id, 'approve')}
                          className="px-3.5 py-2 rounded-lg border border-[#0D7A5F] text-[#0D7A5F] text-xs font-medium hover:bg-[#ECFDF5] cursor-pointer"
                        >
                          Approve discount
                        </button>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => copyInvite(deal)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer ml-auto"
                  >
                    {copiedId === deal.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy invite</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
