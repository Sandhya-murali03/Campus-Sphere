import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Navigation, Square } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { OrderRecord, PickupPoint, Restaurant } from '../types/api';

interface AssignmentItem {
  id: number;
  orderId: number;
  deliveryPartnerId: number | null;
  status: string;
  isSharingLocation: boolean;
  order: OrderRecord | null;
  restaurant: Restaurant | null;
  pickupPoint: PickupPoint | null;
}

export const DeliveryDashboardPage: React.FC = () => {
  const { dbUser, socket, setAuthModalOpen, toast } = useApp();
  const queryClient = useQueryClient();
  const watchIdRef = useRef<number | null>(null);
  const [sharingOrderId, setSharingOrderId] = useState<number | null>(null);
  const [lastCoords, setLastCoords] = useState<{ lat: number; lng: number; acc: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const isAuthorized =
    dbUser?.role === 'delivery_partner' ||
    dbUser?.role === 'campus_admin' ||
    dbUser?.role === 'super_admin';

  const assignmentsQuery = useQuery<{ assignments: AssignmentItem[] }>({
    queryKey: ['delivery-assignments', dbUser?.id],
    enabled: Boolean(isAuthorized),
    queryFn: async () => {
      const res = await authFetch('/api/delivery/assignments');
      if (!res.ok) throw new Error('Failed to load assignments');
      return res.json();
    },
  });

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  if (!dbUser) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold">Delivery Partner App</h1>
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

  if (!isAuthorized) {
    return (
      <div className="max-w-lg mx-auto px-4 pt-16 text-center space-y-3">
        <h1 className="font-display text-2xl font-bold">Delivery partner role required</h1>
        <p className="text-sm text-slate-600">
          Switch to Delivery Partner mode in your Profile page to accept deliveries and share real
          GPS coordinates.
        </p>
      </div>
    );
  }

  const acceptAssignment = async (orderId: number) => {
    const res = await authFetch(`/api/delivery/${orderId}/accept`, { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      toast(data.error || 'Could not accept assignment', 'error');
      return;
    }
    await queryClient.invalidateQueries({ queryKey: ['delivery-assignments'] });
    toast('Delivery accepted', 'success');
  };

  const stopGpsSharing = async (orderId: number) => {
    if (watchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setSharingOrderId(null);
    await authFetch(`/api/delivery/${orderId}/stop-sharing`, { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['delivery-assignments'] });
    toast('Live GPS sharing stopped', 'info');
  };

  const startGpsSharing = (orderId: number) => {
    setGpsError(null);
    if (!('geolocation' in navigator)) {
      setGpsError('Your browser/device does not support Geolocation GPS.');
      return;
    }
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    setSharingOrderId(orderId);
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const payload = {
          orderId,
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          heading: pos.coords.heading ?? undefined,
        };
        setLastCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: pos.coords.accuracy,
        });
        if (socket?.connected) {
          socket.emit('delivery:gps_update', payload);
        } else {
          await authFetch(`/api/delivery/${orderId}/location`, {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        }
      },
      (err) => {
        setGpsError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied. Enable GPS access in your browser to share real delivery coordinates.'
            : err.message,
        );
        setSharingOrderId(null);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    toast('Real GPS sharing started (requires device permission)', 'success');
  };

  const advanceOrder = async (orderId: number, status: OrderRecord['status']) => {
    const res = await authFetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      if (status === 'delivered' && sharingOrderId === orderId) {
        await stopGpsSharing(orderId);
      }
      await queryClient.invalidateQueries({ queryKey: ['delivery-assignments'] });
      toast(`Order marked ${status.replace(/_/g, ' ')}`, 'success');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">Delivery Partner App</h1>
        <p className="text-sm text-slate-600 mt-1">
          Accept campus delivery assignments and share real device GPS coordinates only with your
          explicit permission. Sharing stops automatically when delivered.
        </p>
      </div>

      {gpsError && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-800">
          {gpsError}
        </div>
      )}

      {lastCoords && sharingOrderId && (
        <div className="bg-[#ECFDF5] border border-[#0D7A5F]/30 rounded-xl p-4 text-sm text-[#0A624C] flex items-center justify-between">
          <div>
            <p className="font-semibold">Sharing live GPS for order #{sharingOrderId}</p>
            <p className="font-mono text-xs tabular-nums">
              {lastCoords.lat.toFixed(5)}, {lastCoords.lng.toFixed(5)} (±{Math.round(lastCoords.acc)}m)
            </p>
          </div>
          <button
            type="button"
            onClick={() => stopGpsSharing(sharingOrderId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-medium cursor-pointer"
          >
            <Square className="w-3 h-3" />
            <span>Stop</span>
          </button>
        </div>
      )}

      {(assignmentsQuery.data?.assignments.length ?? 0) === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-8 text-center text-sm text-slate-600">
          No delivery assignments ready yet. Orders appear here when a restaurant marks them Ready
          for Pickup.
        </div>
      ) : (
        <div className="space-y-4">
          {(assignmentsQuery.data?.assignments ?? []).map((a) => (
            <article
              key={a.id}
              className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-slate-500">
                    {a.order?.orderCode ?? `Order #${a.orderId}`}
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#0F172A]">
                    {a.restaurant?.name ?? 'Restaurant'}
                  </h2>
                  {a.pickupPoint && (
                    <p className="text-xs text-slate-600 inline-flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#0D7A5F]" />
                      <span>
                        {a.pickupPoint.name} · {a.pickupPoint.zone}
                      </span>
                    </p>
                  )}
                </div>
                <span className="text-xs font-medium capitalize text-[#0D7A5F]">
                  {a.status.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                {!a.deliveryPartnerId && (
                  <button
                    type="button"
                    onClick={() => acceptAssignment(a.orderId)}
                    className="px-4 py-2 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium cursor-pointer"
                  >
                    Accept delivery
                  </button>
                )}

                {a.deliveryPartnerId === dbUser.id && a.order?.status !== 'delivered' && (
                  <>
                    {sharingOrderId === a.orderId ? (
                      <button
                        type="button"
                        onClick={() => stopGpsSharing(a.orderId)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 text-white text-xs font-medium cursor-pointer"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop GPS sharing</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startGpsSharing(a.orderId)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium cursor-pointer"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        <span>Share live GPS</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => advanceOrder(a.orderId, 'picked_up')}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
                    >
                      Picked up
                    </button>
                    <button
                      type="button"
                      onClick={() => advanceOrder(a.orderId, 'out_for_delivery')}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium cursor-pointer"
                    >
                      Out for delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => advanceOrder(a.orderId, 'delivered')}
                      className="px-3.5 py-2 rounded-lg bg-[#0F172A] text-white text-xs font-medium cursor-pointer"
                    >
                      Mark delivered
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
