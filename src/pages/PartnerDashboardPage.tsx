import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { FoodItem, GroupDeal, OrderRecord, Restaurant } from '../types/api';

export const PartnerDashboardPage: React.FC = () => {
  const { dbUser, catalog, activeCampusId, setAuthModalOpen, toast } = useApp();
  const queryClient = useQueryClient();

  const [restName, setRestName] = useState('');
  const [restCuisine, setRestCuisine] = useState('');
  const [restLoc, setRestLoc] = useState('');
  const [restDesc, setRestDesc] = useState('');
  const [restImageUrl, setRestImageUrl] = useState('');
  const [uploadingRestImage, setUploadingRestImage] = useState(false);

  const [itemRestId, setItemRestId] = useState('');
  const [itemName, setItemName] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [itemPrice, setItemPrice] = useState(90);
  const [itemCategoryId, setItemCategoryId] = useState('');
  const [itemDiet, setItemDiet] = useState<'veg' | 'non_veg' | 'vegan' | 'jain'>('veg');
  const [itemImageUrl, setItemImageUrl] = useState('');
  const [uploadingItemImage, setUploadingItemImage] = useState(false);

  const cloudinaryConfigured = Boolean(catalog?.integrations.cloudinaryConfigured);

  const isAuthorized =
    dbUser?.role === 'restaurant_partner' || dbUser?.role === 'super_admin';

  const mineQuery = useQuery<{
    restaurants: Restaurant[];
    items: FoodItem[];
    groupDeals: GroupDeal[];
  }>({
    queryKey: ['partner-mine', dbUser?.id],
    enabled: Boolean(isAuthorized),
    queryFn: async () => {
      const res = await authFetch('/api/restaurant/mine');
      if (!res.ok) throw new Error('Failed to load partner dashboard');
      return res.json();
    },
  });

  const ordersQuery = useQuery<{ orders: OrderRecord[] }>({
    queryKey: ['orders', 'restaurant', dbUser?.id],
    enabled: Boolean(isAuthorized),
    queryFn: async () => {
      const res = await authFetch('/api/orders?scope=restaurant');
      if (!res.ok) throw new Error('Failed to load incoming orders');
      return res.json();
    },
  });

  if (!dbUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold">Restaurant Partner Console</h1>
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
      <div className="max-w-3xl mx-auto px-4 pt-16 text-center space-y-3">
        <h1 className="font-display text-2xl font-bold">Partner access required</h1>
        <p className="text-sm text-slate-600">
          Switch to Restaurant Partner mode from your Profile page to register a kitchen and manage
          menus.
        </p>
      </div>
    );
  }

  const uploadToCloudinary = async (
    file: File,
    folder: 'campussphere/restaurants' | 'campussphere/dishes',
  ): Promise<string | null> => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast('Please upload a JPEG, PNG, or WEBP image.', 'error');
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast('Image must be 5 MB or smaller.', 'error');
      return null;
    }

    const sigRes = await authFetch('/api/uploads/cloudinary/signature', {
      method: 'POST',
      body: JSON.stringify({ folder }),
    });
    const sigData = (await sigRes.json()) as {
      error?: string;
      missingVars?: string[];
      cloudName?: string;
      apiKey?: string;
      timestamp?: number;
      folder?: string;
      signature?: string;
    };
    if (sigRes.status === 503) {
      toast(
        `Cloudinary not configured (missing: ${sigData.missingVars?.join(', ') || 'CLOUDINARY_*'}).`,
        'error',
      );
      return null;
    }
    if (!sigRes.ok || !sigData.cloudName || !sigData.apiKey || !sigData.signature || !sigData.timestamp) {
      toast(sigData.error || 'Unable to authorize image upload.', 'error');
      return null;
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('api_key', sigData.apiKey);
    formData.append('timestamp', String(sigData.timestamp));
    formData.append('signature', sigData.signature);
    formData.append('folder', sigData.folder || folder);

    const uploadRes = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(sigData.cloudName)}/image/upload`,
      { method: 'POST', body: formData },
    );
    const uploadJson = (await uploadRes.json()) as { secure_url?: string; error?: { message?: string } };
    if (!uploadRes.ok || !uploadJson.secure_url) {
      toast(uploadJson.error?.message || 'Cloudinary upload failed.', 'error');
      return null;
    }
    return uploadJson.secure_url;
  };

  const handleRestImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingRestImage(true);
    try {
      const url = await uploadToCloudinary(file, 'campussphere/restaurants');
      if (url) {
        setRestImageUrl(url);
        toast('Restaurant image uploaded', 'success');
      }
    } finally {
      setUploadingRestImage(false);
      e.target.value = '';
    }
  };

  const handleItemImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingItemImage(true);
    try {
      const url = await uploadToCloudinary(file, 'campussphere/dishes');
      if (url) {
        setItemImageUrl(url);
        toast('Dish image uploaded', 'success');
      }
    } finally {
      setUploadingItemImage(false);
      e.target.value = '';
    }
  };

  const registerRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    const campus = catalog?.campuses.find((c) => c.id === activeCampusId) ?? catalog?.campuses[0];
    if (!campus) return;
    try {
      const res = await authFetch('/api/restaurant/register', {
        method: 'POST',
        body: JSON.stringify({
          campusId: campus.id,
          name: restName,
          cuisineType: restCuisine,
          locationText: restLoc,
          description: restDesc,
          latitude: campus.latitude,
          longitude: campus.longitude,
          imageUrl: restImageUrl || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Registration failed');
      setRestName('');
      setRestCuisine('');
      setRestLoc('');
      setRestDesc('');
      setRestImageUrl('');
      await queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      toast('Restaurant registered for approval', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const addMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetRest = itemRestId || String(mineQuery.data?.restaurants[0]?.id ?? '');
    const targetCat = itemCategoryId || String(catalog?.categories[0]?.id ?? '');
    if (!targetRest || !targetCat) return;
    try {
      const res = await authFetch(`/api/restaurant/${targetRest}/items`, {
        method: 'POST',
        body: JSON.stringify({
          categoryId: Number(targetCat),
          name: itemName,
          description: itemDesc,
          price: itemPrice,
          dietaryType: itemDiet,
          imageUrl: itemImageUrl || null,
        }),
      });
      if (!res.ok) throw new Error('Could not add menu item');
      setItemName('');
      setItemDesc('');
      setItemImageUrl('');
      await queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      await queryClient.invalidateQueries({ queryKey: ['catalog'] });
      toast('Menu item added', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const toggleAvailability = async (item: FoodItem) => {
    await authFetch(`/api/restaurant/items/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    await queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
    await queryClient.invalidateQueries({ queryKey: ['catalog'] });
  };

  const updateOrderStatus = async (orderId: number, status: OrderRecord['status']) => {
    const res = await authFetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast(`Order marked ${status.replace(/_/g, ' ')}`, 'success');
    }
  };

  const approveDeal = async (dealId: number) => {
    const res = await authFetch(`/api/group-deals/${dealId}/approve`, { method: 'POST' });
    if (res.ok) {
      await queryClient.invalidateQueries({ queryKey: ['partner-mine'] });
      await queryClient.invalidateQueries({ queryKey: ['group-deals'] });
      toast('CrowdCrave deal approved', 'success');
    }
  };

  const orders = ordersQuery.data?.orders ?? [];
  const totalRevenue = orders
    .filter((o) => o.status !== 'cancelled')
    .reduce((sum, o) => sum + o.totalAmount, 0);

  const chartData = (mineQuery.data?.restaurants ?? []).map((r) => ({
    name: r.name.slice(0, 14),
    revenue: orders
      .filter((o) => o.restaurantId === r.id && o.status !== 'cancelled')
      .reduce((sum, o) => sum + o.totalAmount, 0),
  }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">
          Restaurant Partner Dashboard
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Manage campus kitchens, live menu availability, incoming orders, and CrowdCrave approvals.
        </p>
      </div>

      {/* KPI row */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Managed kitchens</p>
          <p className="font-mono text-2xl font-bold tabular-nums mt-1">
            {mineQuery.data?.restaurants.length ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Incoming orders</p>
          <p className="font-mono text-2xl font-bold tabular-nums mt-1">{orders.length}</p>
        </div>
        <div className="bg-white border border-slate-200/80 rounded-xl p-5">
          <p className="text-xs text-slate-500">Gross order value</p>
          <p className="font-mono text-2xl font-bold tabular-nums text-[#0D7A5F] mt-1">
            ₹{totalRevenue.toLocaleString('en-IN')}
          </p>
        </div>
      </section>

      {/* Incoming orders */}
      <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-xl font-bold">Incoming orders</h2>
        {orders.length === 0 ? (
          <p className="text-sm text-slate-500">No incoming orders yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="py-2 pr-4">Order</th>
                  <th className="py-2 pr-4">Kitchen</th>
                  <th className="py-2 pr-4">Total</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orders.map((ord) => (
                  <tr key={ord.id}>
                    <td className="py-3 pr-4 font-mono text-xs">{ord.orderCode}</td>
                    <td className="py-3 pr-4">{ord.restaurantName}</td>
                    <td className="py-3 pr-4 font-mono tabular-nums">₹{ord.totalAmount}</td>
                    <td className="py-3 pr-4 capitalize">{ord.status.replace(/_/g, ' ')}</td>
                    <td className="py-3 flex flex-wrap gap-1.5">
                      {ord.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(ord.id, 'accepted')}
                            className="px-2.5 py-1 rounded bg-[#0D7A5F] text-white text-xs cursor-pointer"
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            onClick={() => updateOrderStatus(ord.id, 'cancelled')}
                            className="px-2.5 py-1 rounded border border-red-300 text-red-700 text-xs cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {ord.status === 'accepted' && (
                        <button
                          type="button"
                          onClick={() => updateOrderStatus(ord.id, 'preparing')}
                          className="px-2.5 py-1 rounded bg-[#0F172A] text-white text-xs cursor-pointer"
                        >
                          Start preparing
                        </button>
                      )}
                      {ord.status === 'preparing' && (
                        <button
                          type="button"
                          onClick={() => updateOrderStatus(ord.id, 'ready_for_pickup')}
                          className="px-2.5 py-1 rounded bg-[#0D7A5F] text-white text-xs cursor-pointer"
                        >
                          Ready for pickup
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Revenue Chart */}
      {chartData.length > 0 && (
        <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
          <h2 className="font-display text-lg font-bold">Order volume by kitchen (INR)</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="revenue" fill="#0D7A5F" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Register kitchen + Add Menu Item */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={registerRestaurant}
          className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3"
        >
          <h2 className="font-display text-lg font-bold">Register a new restaurant</h2>
          <input
            required
            value={restName}
            onChange={(e) => setRestName(e.target.value)}
            placeholder="Kitchen name"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            required
            value={restCuisine}
            onChange={(e) => setRestCuisine(e.target.value)}
            placeholder="Cuisine type"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            required
            value={restLoc}
            onChange={(e) => setRestLoc(e.target.value)}
            placeholder="Campus location text"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <textarea
            required
            rows={2}
            value={restDesc}
            onChange={(e) => setRestDesc(e.target.value)}
            placeholder="Short description"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <div className="space-y-1.5 pt-1">
            <label className="block text-xs font-medium text-slate-700">
              Kitchen photo (JPEG/PNG/WEBP, max 5 MB)
            </label>
            {cloudinaryConfigured ? (
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingRestImage}
                onChange={handleRestImageChange}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium hover:file:bg-slate-100 cursor-pointer"
              />
            ) : (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Image upload disabled until <code className="font-mono">CLOUDINARY_CLOUD_NAME</code>,{' '}
                <code className="font-mono">CLOUDINARY_API_KEY</code>, and{' '}
                <code className="font-mono">CLOUDINARY_API_SECRET</code> are configured.
              </p>
            )}
            {uploadingRestImage && <p className="text-xs text-slate-500">Uploading to Cloudinary…</p>}
            {restImageUrl && (
              <img
                src={restImageUrl}
                alt="Restaurant preview"
                className="h-20 w-32 object-cover rounded-lg border border-slate-200"
              />
            )}
          </div>
          <button
            type="submit"
            disabled={uploadingRestImage}
            className="px-4 py-2 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
          >
            Register kitchen
          </button>
        </form>

        <form
          onSubmit={addMenuItem}
          className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3"
        >
          <h2 className="font-display text-lg font-bold">Add menu item</h2>
          <select
            value={itemRestId}
            onChange={(e) => setItemRestId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {(mineQuery.data?.restaurants ?? []).map((r) => (
              <option key={r.id} value={String(r.id)}>
                {r.name}
              </option>
            ))}
          </select>
          <input
            required
            value={itemName}
            onChange={(e) => setItemName(e.target.value)}
            placeholder="Dish name"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <input
            required
            value={itemDesc}
            onChange={(e) => setItemDesc(e.target.value)}
            placeholder="Description"
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              min={5}
              value={itemPrice}
              onChange={(e) => setItemPrice(Number(e.target.value))}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
            />
            <select
              value={itemCategoryId}
              onChange={(e) => setItemCategoryId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {(catalog?.categories ?? []).map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={itemDiet}
              onChange={(e) => setItemDiet(e.target.value as typeof itemDiet)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="veg">Veg</option>
              <option value="non_veg">Non-Veg</option>
              <option value="vegan">Vegan</option>
              <option value="jain">Jain</option>
            </select>
          </div>
          <div className="space-y-1.5 pt-1">
            <label className="block text-xs font-medium text-slate-700">
              Dish photo (JPEG/PNG/WEBP, max 5 MB)
            </label>
            {cloudinaryConfigured ? (
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploadingItemImage}
                onChange={handleItemImageChange}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-slate-300 file:bg-slate-50 file:text-xs file:font-medium hover:file:bg-slate-100 cursor-pointer"
              />
            ) : (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Image upload disabled until Cloudinary secrets are configured in Settings &gt; Secrets.
              </p>
            )}
            {uploadingItemImage && <p className="text-xs text-slate-500">Uploading to Cloudinary…</p>}
            {itemImageUrl && (
              <img
                src={itemImageUrl}
                alt="Dish preview"
                className="h-20 w-32 object-cover rounded-lg border border-slate-200"
              />
            )}
          </div>
          <button
            type="submit"
            disabled={uploadingItemImage}
            className="px-4 py-2 rounded-lg bg-[#0F172A] text-white text-sm font-medium cursor-pointer disabled:opacity-60"
          >
            Add dish
          </button>
        </form>
      </section>

      {/* Menu Availability Table */}
      <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-4">
        <h2 className="font-display text-lg font-bold">Menu availability</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                <th className="py-2 pr-4">Dish</th>
                <th className="py-2 pr-4">Price</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(mineQuery.data?.items ?? []).map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-4 font-medium">{item.name}</td>
                  <td className="py-2.5 pr-4 font-mono tabular-nums">₹{item.price}</td>
                  <td className="py-2.5 pr-4">{item.isAvailable ? 'Available' : 'Unavailable'}</td>
                  <td className="py-2.5">
                    <button
                      type="button"
                      onClick={() => toggleAvailability(item)}
                      className="text-xs font-medium text-[#0D7A5F] hover:underline cursor-pointer"
                    >
                      Mark {item.isAvailable ? 'sold out' : 'available'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* CrowdCrave Pending Approvals */}
      {(mineQuery.data?.groupDeals ?? []).some((d) => !d.restaurantApproved) && (
        <section className="bg-white border border-slate-200/80 rounded-xl p-6 space-y-3">
          <h2 className="font-display text-lg font-bold">Pending CrowdCrave requests</h2>
          {(mineQuery.data?.groupDeals ?? [])
            .filter((d) => !d.restaurantApproved)
            .map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-4 py-2 border-b border-slate-100">
                <div>
                  <p className="font-medium text-sm">{d.title}</p>
                  <p className="text-xs text-slate-500">
                    {d.discountPercent}% off requested · min {d.minParticipants} students
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => approveDeal(d.id)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium cursor-pointer"
                >
                  Approve deal
                </button>
              </div>
            ))}
        </section>
      )}
    </div>
  );
};
