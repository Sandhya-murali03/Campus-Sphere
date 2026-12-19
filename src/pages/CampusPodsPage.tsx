import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Navigation } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import { CampusMap } from '../components/CampusMap';
import type { LiveLocation, OrderRecord } from '../types/api';

const ORDER_STEPS: Array<{ key: OrderRecord['status']; label: string }> = [
  { key: 'pending', label: 'Pending' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready_for_pickup', label: 'Ready for Pickup' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

export const CampusPodsPage: React.FC = () => {
  const { catalog, activeCampusId, dbUser, socket } = useApp();
  const [selectedPickupId, setSelectedPickupId] = useState<number | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [liveLocations, setLiveLocations] = useState<Record<number, LiveLocation | null>>({});

  const campus = catalog?.campuses.find((c) => c.id === activeCampusId) ?? catalog?.campuses[0];
  const pickups = catalog?.pickupPoints ?? [];

  const ordersQuery = useQuery<{ orders: OrderRecord[] }>({
    queryKey: ['orders', 'mine', dbUser?.id],
    enabled: Boolean(dbUser),
    queryFn: async () => {
      const res = await authFetch('/api/orders?scope=mine');
      if (!res.ok) throw new Error('Failed to load orders');
      return res.json();
    },
  });

  const orders = ordersQuery.data?.orders ?? [];
  const activeOrder =
    orders.find((o) => o.id === selectedOrderId) ??
    orders.find((o) => o.status !== 'delivered' && o.status !== 'cancelled') ??
    orders[0] ??
    null;

  // Join Socket.IO room for authorized live GPS updates
  useEffect(() => {
    if (!socket || !activeOrder) return;
    socket.emit('join:order', activeOrder.id);

    const onLocation = (loc: LiveLocation) => {
      setLiveLocations((prev) => ({ ...prev, [loc.orderId]: loc }));
    };
    const onStop = (payload: { orderId: number }) => {
      setLiveLocations((prev) => ({ ...prev, [payload.orderId]: null }));
    };
    socket.on('delivery:location', onLocation);
    socket.on('delivery:sharing_stopped', onStop);

    return () => {
      socket.off('delivery:location', onLocation);
      socket.off('delivery:sharing_stopped', onStop);
    };
  }, [socket, activeOrder?.id]);

  // Load latest real GPS point from API when order changes
  const locationQuery = useQuery<{ location: LiveLocation | null; status: string }>({
    queryKey: ['delivery-location', activeOrder?.id],
    enabled: Boolean(dbUser && activeOrder),
    refetchInterval: 15000,
    queryFn: async () => {
      const res = await authFetch(`/api/delivery/${activeOrder!.id}/location`);
      if (!res.ok) return { location: null, status: 'unavailable' };
      return res.json();
    },
  });

  const currentLiveLocation =
    activeOrder && liveLocations[activeOrder.id] !== undefined
      ? liveLocations[activeOrder.id]
      : (locationQuery.data?.location ?? activeOrder?.latestLocation ?? null);

  const center: [number, number] = campus ? [campus.latitude, campus.longitude] : [12.9915, 80.2337];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">CampusPods</h1>
        <p className="text-sm text-slate-600 mt-1 max-w-2xl">
          Verified campus pickup points on OpenStreetMap with live, permission-based delivery
          partner GPS tracking. No simulated markers are ever displayed.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Map Column */}
        <div className="lg:col-span-8 space-y-4">
          <CampusMap
            center={center}
            pickupPoints={pickups}
            restaurants={catalog?.restaurants ?? []}
            selectedPickupId={selectedPickupId ?? activeOrder?.pickupPointId ?? null}
            onSelectPickup={setSelectedPickupId}
            liveLocation={currentLiveLocation}
            heightClass="h-[430px]"
          />

          {/* Live GPS Status Card */}
          <div className="bg-white border border-slate-200/80 rounded-xl p-5">
            {activeOrder ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 font-mono">{activeOrder.orderCode}</p>
                    <h2 className="font-display text-lg font-bold text-[#0F172A]">
                      {activeOrder.restaurantName}
                      {activeOrder.pickupPoint ? ` → ${activeOrder.pickupPoint.name}` : ''}
                    </h2>
                  </div>
                  <div className="text-right">
                    {currentLiveLocation ? (
                      <>
                        <p className="text-sm font-medium text-[#0D7A5F] inline-flex items-center gap-1.5">
                          <Navigation className="w-4 h-4" />
                          <span>Live GPS active</span>
                        </p>
                        <p className="text-xs text-slate-500 font-mono tabular-nums">
                          {currentLiveLocation.distanceKm !== undefined &&
                          currentLiveLocation.distanceKm !== null
                            ? `${currentLiveLocation.distanceKm} km · ~${currentLiveLocation.etaMinutes} min ETA`
                            : `±${Math.round(currentLiveLocation.accuracyMeters ?? 0)}m accuracy`}
                        </p>
                      </>
                    ) : (
                      <p className="text-sm text-slate-600 font-medium">Location unavailable</p>
                    )}
                  </div>
                </div>

                {!currentLiveLocation && (
                  <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
                    Location unavailable. The delivery partner has not yet shared live GPS
                    coordinates for this order. Coordinates appear here automatically once sharing
                    starts from the partner&apos;s device.
                  </p>
                )}

                {/* 8-status progression */}
                {activeOrder.status === 'cancelled' ? (
                  <p className="text-sm font-medium text-red-700">Order cancelled.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 pt-2">
                    {ORDER_STEPS.map((step, idx) => {
                      const activeIdx = ORDER_STEPS.findIndex((s) => s.key === activeOrder.status);
                      const completed = idx <= activeIdx;
                      return (
                        <div key={step.key} className="space-y-1">
                          <div
                            className={`h-1.5 rounded-full ${
                              completed ? 'bg-[#0D7A5F]' : 'bg-slate-200'
                            }`}
                          />
                          <p
                            className={`text-[11px] leading-tight ${
                              completed ? 'text-[#0F172A] font-medium' : 'text-slate-400'
                            }`}
                          >
                            {step.label}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-slate-600">
                Sign in and place an order to view live preparation milestones and real-time GPS
                tracking for your pickup pod.
              </p>
            )}
          </div>
        </div>

        {/* Sidebar: Verified pickup pods & order selector */}
        <div className="lg:col-span-4 space-y-5">
          {orders.length > 0 && (
            <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-[#0F172A]">Track an order</h2>
              <select
                value={activeOrder?.id ?? ''}
                onChange={(e) => setSelectedOrderId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderCode} · {o.restaurantName} ({o.status.replace(/_/g, ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Verified pickup pods
            </h2>
            <ul className="divide-y divide-slate-100">
              {pickups.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedPickupId(p.id)}
                    className={`w-full text-left py-3 flex items-start gap-2.5 cursor-pointer transition-colors ${
                      selectedPickupId === p.id ? 'text-[#0D7A5F]' : 'text-[#0F172A]'
                    }`}
                  >
                    <MapPin className="w-4 h-4 mt-0.5 shrink-0 text-[#0D7A5F]" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {p.zone} {p.isVerified ? '· Verified' : '· Pending'}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">{p.instructions}</p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
