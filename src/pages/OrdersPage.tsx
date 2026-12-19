import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApp } from '../context/AppContext';
import { authFetch } from '../lib/firebase';
import type { OrderRecord } from '../types/api';

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      order_id: string;
      prefill?: { name?: string; email?: string };
      theme?: { color?: string };
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void | Promise<void>;
      modal?: { ondismiss?: () => void };
    }) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const existing = document.querySelector('script[data-razorpay-checkout="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.razorpayCheckout = 'true';
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export const OrdersPage: React.FC = () => {
  const { dbUser, setAuthModalOpen, catalog, toast } = useApp();
  const queryClient = useQueryClient();
  const [reviewOrder, setReviewOrder] = useState<OrderRecord | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);
  const [payingOrderId, setPayingOrderId] = useState<number | null>(null);

  const ordersQuery = useQuery<{ orders: OrderRecord[] }>({
    queryKey: ['orders', 'mine', dbUser?.id],
    enabled: Boolean(dbUser),
    queryFn: async () => {
      const res = await authFetch('/api/orders?scope=mine');
      if (!res.ok) throw new Error('Failed to load orders');
      return res.json();
    },
  });

  const cancelOrder = async (id: number) => {
    try {
      const res = await authFetch(`/api/orders/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cannot cancel order');
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast('Order cancelled', 'info');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const startPayment = async (order: OrderRecord) => {
    setPaymentMessage(null);
    setPayingOrderId(order.id);
    try {
      const res = await authFetch('/api/payments/razorpay/order', {
        method: 'POST',
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = (await res.json()) as {
        error?: string;
        missingVars?: string[];
        razorpayOrderId?: string;
        amount?: number;
        currency?: string;
        keyId?: string;
        mode?: string;
      };
      if (res.status === 503) {
        const missing = data.missingVars?.length
          ? data.missingVars.join(', ')
          : 'RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET';
        setPaymentMessage(
          `Razorpay is not configured on the server (missing: ${missing}). Orders remain Unpaid until verified through Razorpay.`,
        );
        setPayingOrderId(null);
        return;
      }
      if (!res.ok || !data.razorpayOrderId || !data.keyId || !data.amount) {
        throw new Error(data.error || 'Unable to start Razorpay checkout');
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error(
          'Unable to load Razorpay Checkout script. Please check your network connection and try again.',
        );
      }

      const checkout = new window.Razorpay({
        key: data.keyId,
        amount: data.amount,
        currency: data.currency || 'INR',
        name: 'CampusSphere',
        description: `Order ${order.orderCode} (${data.mode === 'test' ? 'Test Mode' : 'Razorpay'})`,
        order_id: data.razorpayOrderId,
        prefill: {
          name: dbUser?.fullName || undefined,
          email: dbUser?.email || undefined,
        },
        theme: { color: '#0D7A5F' },
        handler: async (response) => {
          try {
            const verifyRes = await authFetch('/api/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify({
                orderId: order.id,
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            const verifyData = (await verifyRes.json()) as { verified?: boolean; error?: string };
            if (!verifyRes.ok || !verifyData.verified) {
              throw new Error(
                verifyData.error || 'Payment signature verification failed. Order remains Unpaid.',
              );
            }
            await queryClient.invalidateQueries({ queryKey: ['orders'] });
            toast(`Payment verified for ${order.orderCode}`, 'success');
          } catch (verifyErr) {
            setPaymentMessage((verifyErr as Error).message);
            toast((verifyErr as Error).message, 'error');
          } finally {
            setPayingOrderId(null);
          }
        },
        modal: {
          ondismiss: () => {
            setPayingOrderId(null);
          },
        },
      });
      checkout.open();
    } catch (err) {
      setPayingOrderId(null);
      toast((err as Error).message, 'error');
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewOrder) return;
    try {
      const res = await authFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: reviewOrder.restaurantId,
          orderId: reviewOrder.id,
          rating,
          comment,
        }),
      });
      if (!res.ok) throw new Error('Failed to submit review');
      setReviewOrder(null);
      setComment('');
      toast('Review saved — thank you!', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  if (!dbUser) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-16 text-center space-y-4">
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">My Orders</h1>
        <p className="text-sm text-slate-600">
          Sign in to view your live orders, receipts, payment verification status, and history.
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

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-[#0F172A]">My Orders</h1>
        <p className="text-sm text-slate-600 mt-1">
          Every order total is calculated server-side. Payments only show Paid after verified
          Razorpay signature confirmation.
        </p>
      </div>

      {paymentMessage && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-sm text-amber-900">
          {paymentMessage}
        </div>
      )}

      {!catalog?.integrations.razorpayConfigured && (
        <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-4 py-2.5">
          Payment gateway note: Razorpay test mode is awaiting server credentials. No payment will
          ever be marked paid without cryptographic verification.
        </p>
      )}

      {ordersQuery.isLoading ? (
        <div className="space-y-4">
          {[1, 2].map((n) => (
            <div key={n} className="h-36 rounded-xl bg-slate-200/70 animate-pulse" />
          ))}
        </div>
      ) : (ordersQuery.data?.orders.length ?? 0) === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-xl p-10 text-center space-y-3">
          <p className="font-display text-lg font-bold text-[#0F172A]">No orders placed yet</p>
          <p className="text-sm text-slate-600">
            Explore BudgetBite to build your first campus meal order.
          </p>
          <Link
            to="/budgetbite"
            className="inline-block px-5 py-2.5 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium"
          >
            Browse dishes
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {(ordersQuery.data?.orders ?? []).map((ord) => (
            <article
              key={ord.id}
              className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-slate-500">
                    {ord.orderCode} · {new Date(ord.createdAt).toLocaleString('en-IN')}
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#0F172A]">
                    {ord.restaurantName}
                  </h2>
                  {ord.pickupPoint && (
                    <p className="text-xs text-slate-600">Pickup pod: {ord.pickupPoint.name}</p>
                  )}
                </div>
                <div className="text-right text-xs space-y-0.5">
                  <p className="font-semibold text-[#0F172A] capitalize">
                    {ord.status.replace(/_/g, ' ')}
                  </p>
                  <p
                    className={
                      ord.paymentStatus === 'paid' ? 'text-[#0D7A5F] font-medium' : 'text-amber-700'
                    }
                  >
                    Payment: {ord.paymentStatus.replace(/_/g, ' ')}
                  </p>
                </div>
              </div>

              <ul className="text-sm divide-y divide-slate-100 border-y border-slate-100">
                {ord.items.map((item) => (
                  <li key={item.id} className="py-2 flex justify-between text-slate-700">
                    <span>
                      {item.quantity} × {item.itemName}
                    </span>
                    <span className="font-mono tabular-nums">₹{item.lineTotal}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="text-xs text-slate-500 space-y-0.5 tabular-nums">
                  <p>
                    Subtotal ₹{ord.subtotal}
                    {ord.discountAmount > 0 ? ` · Discount -₹${ord.discountAmount}` : ''} · GST ₹
                    {ord.taxAmount} · Delivery ₹{ord.deliveryFee}
                  </p>
                  <p className="text-sm font-mono font-semibold text-[#0F172A]">
                    Total: ₹{ord.totalAmount}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {ord.paymentStatus !== 'paid' && ord.status !== 'cancelled' && (
                    <button
                      type="button"
                      disabled={payingOrderId === ord.id}
                      onClick={() => startPayment(ord)}
                      className="px-3.5 py-2 rounded-lg bg-[#0D7A5F] text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                    >
                      {payingOrderId === ord.id ? 'Opening Checkout…' : 'Pay with Razorpay'}
                    </button>
                  )}
                  <Link
                    to="/campuspods"
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Track pod
                  </Link>
                  {ord.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => cancelOrder(ord.id)}
                      className="px-3.5 py-2 rounded-lg border border-red-300 text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                  {ord.status === 'delivered' && (
                    <button
                      type="button"
                      onClick={() => setReviewOrder(ord)}
                      className="px-3.5 py-2 rounded-lg border border-[#0D7A5F] text-[#0D7A5F] text-xs font-medium cursor-pointer"
                    >
                      Leave review
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {reviewOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={submitReview}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-4"
          >
            <h2 className="font-display text-lg font-bold">Review {reviewOrder.restaurantName}</h2>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rating</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {[5, 4, 3, 2, 1].map((r) => (
                  <option key={r} value={r}>
                    {r} / 5
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Comment</label>
              <textarea
                required
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share feedback on food quality and delivery time..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewOrder(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-[#0D7A5F] text-white rounded-lg cursor-pointer"
              >
                Submit review
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
