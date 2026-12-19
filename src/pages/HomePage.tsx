import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, MapPin, Sparkles, Users, UtensilsCrossed } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import { DishCard } from '../components/DishCard';
import type { GroupDeal, OrderRecord } from '../types/api';

const HERO_IMAGE = '/src/assets/images/hero_campus_food_1797676598214.jpg';

export const HomePage: React.FC = () => {
  const {
    catalog,
    catalogLoading,
    catalogError,
    refetchCatalog,
    activeCampusId,
    setActiveCampusId,
    dbUser,
    studentProfile,
    savedFoodIds,
    addToCart,
    toggleSaveFood,
  } = useApp();

  const activeCampus = catalog?.campuses.find((c) => c.id === activeCampusId) ?? catalog?.campuses[0];

  const dealsQuery = useQuery<{ deals: GroupDeal[] }>({
    queryKey: ['group-deals', activeCampusId ?? 'all'],
    queryFn: async () => {
      const qs = activeCampusId ? `?campusId=${activeCampusId}` : '';
      const res = await fetch(`/api/group-deals${qs}`);
      if (!res.ok) throw new Error('Failed to load deals');
      return res.json();
    },
  });

  const ordersQuery = useQuery<{ orders: OrderRecord[] }>({
    queryKey: ['orders', 'mine', dbUser?.id],
    enabled: Boolean(dbUser),
    queryFn: async () => {
      const res = await authFetch('/api/orders?scope=mine');
      if (!res.ok) throw new Error('Failed to load orders');
      return res.json();
    },
  });

  const activeOrders = (ordersQuery.data?.orders ?? []).filter(
    (o) => o.status !== 'delivered' && o.status !== 'cancelled',
  );
  const monthlySpent = (ordersQuery.data?.orders ?? [])
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.totalAmount, 0);
  const monthlyBudget = studentProfile?.monthlyFoodBudget ?? 4500;
  const activeDeals = (dealsQuery.data?.deals ?? []).filter(
    (d) => d.status === 'active' || d.status === 'threshold_reached',
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-12">
      {/* Live campus announcement */}
      {activeCampus?.announcement && (
        <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <p className="text-slate-700">
            <span className="font-semibold text-[#0F172A]">{activeCampus.name}:</span>{' '}
            {activeCampus.announcement}
          </p>
          {catalog && catalog.campuses.length > 1 && (
            <select
              aria-label="Select campus"
              value={activeCampusId ?? ''}
              onChange={(e) => setActiveCampusId(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white shrink-0"
            >
              {catalog.campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.city}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* Split Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center py-4 lg:py-8">
          <p className="text-sm font-medium text-[#0D7A5F] mb-3">
            {dbUser
              ? `Welcome back, ${dbUser.fullName.split(' ')[0]}`
              : 'India’s Connected Campus Food Ecosystem'}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#0F172A] leading-[1.08]">
            Better meals, shared deals, and live pod delivery on campus.
          </h1>
          <p className="mt-4 text-base text-slate-600 max-w-xl leading-relaxed">
            Discover real menu prices that fit your daily budget, unlock restaurant-approved group
            discounts with hostel friends, and track deliveries to verified pickup pods using real
            GPS updates.
          </p>

          <div className="mt-7 flex flex-wrap items-center gap-4">
            <Link
              to="/budgetbite"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#0D7A5F] text-white text-sm font-semibold hover:bg-[#0A624C] transition-colors whitespace-nowrap"
            >
              <span>Explore BudgetBite</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/crowdcrave"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-lg border border-slate-300 bg-white text-[#0F172A] text-sm font-medium hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              Browse CrowdCrave
            </Link>
          </div>

          {dbUser && (
            <div className="mt-8 pt-6 border-t border-slate-200 grid grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Order spend</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                  ₹{monthlySpent}
                </p>
                <p className="text-[11px] text-slate-500 tabular-nums">of ₹{monthlyBudget} budget</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Active orders</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                  {activeOrders.length}
                </p>
                <p className="text-[11px] text-slate-500">in progress</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Open deals</p>
                <p className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                  {activeDeals.length}
                </p>
                <p className="text-[11px] text-slate-500">on campus</p>
              </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-6">
          <div className="h-72 sm:h-96 lg:h-full rounded-2xl overflow-hidden border border-slate-200/80 bg-slate-200">
            <img
              src={HERO_IMAGE}
              alt="Students dining together at an Indian university campus courtyard"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>
      </section>

      {/* 4-column ecosystem strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          {
            to: '/budgetbite',
            title: 'BudgetBite AI',
            desc: 'Filter real menus by rupee budget, dietary needs, and prep speed.',
            icon: Sparkles,
          },
          {
            to: '/crowdcrave',
            title: 'CrowdCrave',
            desc: 'Pool campus demand to unlock restaurant-approved group discounts.',
            icon: Users,
          },
          {
            to: '/campuspods',
            title: 'CampusPods',
            desc: 'Verified campus pickup zones with real delivery-partner GPS tracking.',
            icon: MapPin,
          },
          {
            to: '/campusfeast',
            title: 'CampusFeast',
            desc: 'Demand estimation, quotations, and admin approvals for college events.',
            icon: UtensilsCrossed,
          },
        ].map((mod) => {
          const Icon = mod.icon;
          return (
            <Link
              key={mod.to}
              to={mod.to}
              className="bg-white border border-slate-200/80 rounded-xl p-5 hover:border-[#0D7A5F] transition-colors flex flex-col justify-between gap-3"
            >
              <div>
                <Icon className="w-5 h-5 text-[#0D7A5F] mb-3" />
                <h2 className="font-display text-lg font-bold text-[#0F172A]">{mod.title}</h2>
                <p className="text-sm text-slate-600 mt-1">{mod.desc}</p>
              </div>
              <span className="text-xs font-medium text-[#0D7A5F] inline-flex items-center gap-1">
                Open module <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          );
        })}
      </section>

      {/* Featured Campus Kitchens */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F172A]">Nearby campus kitchens</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Verified outlets serving {activeCampus?.name ?? 'your campus'}.
            </p>
          </div>
          <Link to="/budgetbite" className="text-sm font-medium text-[#0D7A5F] hover:underline whitespace-nowrap">
            View full menu
          </Link>
        </div>

        {catalogLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-64 rounded-xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : catalogError ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-5 text-sm text-red-800 flex items-center justify-between">
            <span>Unable to load campus kitchens from the database.</span>
            <button type="button" onClick={refetchCatalog} className="font-medium underline cursor-pointer">
              Retry
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {(catalog?.restaurants ?? []).map((rest) => (
              <Link
                key={rest.id}
                to="/budgetbite"
                className="bg-white border border-slate-200/80 rounded-xl overflow-hidden hover:border-slate-300 transition-colors"
              >
                <div className="aspect-[16/10] bg-slate-100 overflow-hidden">
                  {rest.imageUrl && (
                    <img
                      src={rest.imageUrl}
                      alt={rest.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="p-4">
                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    <span>{rest.cuisineType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{rest.avgPrepMins} min</span>
                  </div>
                  <h3 className="font-display text-base font-bold text-[#0F172A] mt-1">
                    {rest.name}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{rest.locationText}</p>
                  <div className="text-xs text-slate-500 mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between tabular-nums">
                    <span>Rating {Number(rest.rating).toFixed(1)}</span>
                    <span>{rest.isOpen ? 'Open now' : 'Closed'}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Featured Menu Items */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#0F172A]">Popular dishes right now</h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Live prices and student offers pulled directly from partner menus.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {(catalog?.foodItems ?? []).slice(0, 8).map((item) => (
            <DishCard
              key={item.id}
              item={item}
              isSaved={savedFoodIds.includes(item.id)}
              onAdd={() => addToCart(item)}
              onToggleSave={() => toggleSaveFood(item.id)}
            />
          ))}
        </div>
      </section>
    </div>
  );
};
