import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Home,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  User,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authFetch, resetUserPassword, signInWithEmail, signInWithGoogle, signUpWithEmail } from '../lib/firebase';
import { useQueryClient } from '@tanstack/react-query';

const NAV_LINKS = [
  { to: '/budgetbite', label: 'BudgetBite' },
  { to: '/crowdcrave', label: 'CrowdCrave' },
  { to: '/campuspods', label: 'CampusPods' },
  { to: '/campusfeast', label: 'CampusFeast' },
  { to: '/orders', label: 'Orders' },
];

export const Layout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    dbUser,
    authLoading,
    authModalOpen,
    setAuthModalOpen,
    cartOpen,
    setCartOpen,
    cartItemCount,
    cartSubtotal,
    unreadNotifications,
  } = useApp();

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F9] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element brand wordmark */}
          <Link
            to="/"
            className="font-display text-xl font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            CampusSphere
          </Link>

          {/* Zone 2: 5 single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 transition-colors hover:text-[#0F172A] pb-0.5 ${
                    isActive
                      ? 'text-[#0D7A5F] border-b-2 border-[#0D7A5F]'
                      : 'border-b-2 border-transparent'
                  }`
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {authLoading ? (
              <span className="text-sm text-slate-500 whitespace-nowrap">Loading...</span>
            ) : dbUser ? (
              <Link
                to="/profile"
                className="px-4 py-2 text-sm font-medium rounded-lg bg-[#0D7A5F] text-white hover:bg-[#0A624C] transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-2"
              >
                <User className="w-4 h-4" />
                <span className="truncate max-w-[110px]">{dbUser.fullName.split(' ')[0]}</span>
                {unreadNotifications > 0 && (
                  <span className="font-mono text-xs tabular-nums">({unreadNotifications})</span>
                )}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-[#0D7A5F] text-white hover:bg-[#0A624C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 pb-24 md:pb-12">{children}</main>

      {/* Floating Cart Strip (only visible when cart contains items) */}
      {cartItemCount > 0 && (
        <div className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 z-40 px-4 w-full max-w-md">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="w-full flex items-center justify-between gap-4 px-5 py-3 rounded-xl bg-[#0F172A] text-white shadow-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-sm font-medium">
              <ShoppingBag className="w-4 h-4" />
              <span className="tabular-nums">
                {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'}
              </span>
            </span>
            <span className="text-sm font-mono tabular-nums font-medium">
              View cart · ₹{cartSubtotal}
            </span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Nav */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-14"
      >
        {[
          { to: '/', label: 'Home', icon: Home },
          { to: '/budgetbite', label: 'Budget', icon: Sparkles },
          { to: '/crowdcrave', label: 'Deals', icon: Users },
          { to: '/campuspods', label: 'Pods', icon: MapPin },
          { to: '/orders', label: 'Orders', icon: UtensilsCrossed },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center text-[11px] font-medium gap-0.5 ${
                  isActive ? 'text-[#0D7A5F]' : 'text-slate-500'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Clean Footer */}
      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-sm text-slate-600">
          <div>
            <span className="font-display font-bold text-[#0F172A]">CampusSphere</span>
            <span className="mx-2 text-slate-300">·</span>
            <span>Smarter dining for India&apos;s college campuses</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link to="/partner" className="hover:text-[#0F172A]">
              Partner Console
            </Link>
            <Link to="/delivery" className="hover:text-[#0F172A]">
              Delivery App
            </Link>
            <Link to="/admin" className="hover:text-[#0F172A]">
              Campus Admin
            </Link>
            <a href="/api/docs" target="_blank" rel="noreferrer" className="hover:text-[#0F172A]">
              API Docs
            </a>
          </div>
        </div>
      </footer>

      {authModalOpen && <AuthModal onClose={() => setAuthModalOpen(false)} />}
      {cartOpen && <CartDrawer onClose={() => setCartOpen(false)} />}
    </div>
  );
};

const AuthModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { toast, catalog } = useApp();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      toast('Signed in with Google', 'success');
      onClose();
    } catch (err) {
      setError((err as Error).message || 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        toast('Welcome back to CampusSphere', 'success');
        onClose();
      } else if (mode === 'register') {
        await signUpWithEmail(email, password, fullName);
        toast('Account created! Verification email sent.', 'success');
        onClose();
      } else {
        if (catalog?.integrations.resendConfigured) {
          const res = await fetch('/api/auth/send-password-reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          const data = (await res.json()) as { error?: string; message?: string };
          if (!res.ok) throw new Error(data.error || 'Could not send password reset email');
          toast(data.message || 'If an account exists for that email, a reset link has been sent.', 'info');
        } else {
          await resetUserPassword(email);
          toast('Password reset link sent to your email.', 'info');
        }
        setMode('login');
      }
    } catch (err) {
      const msg = (err as Error).message || 'Authentication failed';
      setError(
        msg.includes('operation-not-allowed')
          ? 'Email/Password sign-in is not yet enabled in Firebase Console. Please continue with Google Sign-In.'
          : msg,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="absolute right-4 top-4 p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="font-display text-2xl font-bold text-[#0F172A]">
          {mode === 'login' ? 'Sign in to CampusSphere' : mode === 'register' ? 'Create student account' : 'Reset password'}
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Use your college Google account or email to place orders, join deals, and manage profiles.
        </p>

        <button
          type="button"
          onClick={handleGoogle}
          disabled={busy}
          className="w-full mt-5 py-2.5 px-4 border border-slate-300 rounded-lg text-sm font-medium text-[#0F172A] hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
        >
          Continue with Google
        </button>

        <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
          <div className="flex-1 h-px bg-slate-200" />
          <span>or with email</span>
          <div className="flex-1 h-px bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Full name</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ananya Krishnan"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">College email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@college.ac.in"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
            />
          </div>
          {mode !== 'reset' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D7A5F]"
              />
            </div>
          )}

          {error && <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 px-4 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium hover:bg-[#0A624C] transition-colors cursor-pointer disabled:opacity-60"
          >
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : 'Send reset email'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
          {mode === 'login' ? (
            <>
              <button type="button" onClick={() => setMode('register')} className="hover:text-[#0D7A5F] cursor-pointer">
                Need an account? Register
              </button>
              <button type="button" onClick={() => setMode('reset')} className="hover:text-[#0D7A5F] cursor-pointer">
                Forgot password?
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setMode('login')} className="hover:text-[#0D7A5F] cursor-pointer">
              Back to sign in
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

const CartDrawer: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const {
    cart,
    cartRestaurantId,
    cartSubtotal,
    updateCartQty,
    clearCart,
    catalog,
    activeCampusId,
    dbUser,
    setAuthModalOpen,
    appliedGroupDealId,
    setAppliedGroupDealId,
    toast,
  } = useApp();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const pickups = (catalog?.pickupPoints ?? []).filter(
    (p) => !activeCampusId || p.campusId === activeCampusId,
  );
  const [pickupPointId, setPickupPointId] = useState<string>(pickups[0]?.id ? String(pickups[0].id) : '');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const gstEstimate = Math.round(cartSubtotal * 0.05);
  const deliveryFee = pickupPointId ? (cartSubtotal >= 249 ? 0 : 18) : 0;
  const totalEstimate = cartSubtotal + gstEstimate + deliveryFee;

  const placeOrder = async () => {
    if (!dbUser) {
      onClose();
      setAuthModalOpen(true);
      return;
    }
    if (!cartRestaurantId || cart.length === 0) return;

    setSubmitting(true);
    try {
      const res = await authFetch('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: cartRestaurantId,
          pickupPointId: pickupPointId ? Number(pickupPointId) : null,
          groupDealId: appliedGroupDealId,
          notes: notes.trim() || null,
          items: cart.map((c) => ({ foodItemId: c.foodItem.id, quantity: c.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not place order');
      clearCart();
      await queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast(`Order ${data.order.orderCode} created`, 'success');
      onClose();
      navigate('/orders');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex justify-end">
      <div className="bg-white w-full max-w-md h-full flex flex-col border-l border-slate-200">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold">Your order</h2>
            {cart[0] && (
              <p className="text-xs text-slate-500">{cart[0].foodItem.restaurantName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="p-2 text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {cart.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Your cart is empty.</p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {cart.map((c) => (
                  <li key={c.foodItem.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#0F172A] truncate">{c.foodItem.name}</p>
                      <p className="text-xs font-mono tabular-nums text-slate-500">
                        ₹{c.foodItem.effectivePrice} each
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(c.foodItem.id, -1)}
                        className="w-7 h-7 rounded-md border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-sm font-mono tabular-nums w-5 text-center">{c.quantity}</span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(c.foodItem.id, 1)}
                        className="w-7 h-7 rounded-md border border-slate-200 flex items-center justify-center hover:bg-slate-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="pt-2 space-y-3 border-t border-slate-200">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    CampusPod delivery / pickup location
                  </label>
                  <select
                    value={pickupPointId}
                    onChange={(e) => setPickupPointId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Self-pickup at restaurant counter (₹0 fee)</option>
                    {pickups.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} — {p.zone} {p.isVerified ? '(Verified)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preparation notes (optional)
                  </label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Less spicy, extra chutney"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                {appliedGroupDealId && (
                  <div className="flex items-center justify-between text-xs bg-[#ECFDF5] text-[#0A624C] px-3 py-2 rounded-lg">
                    <span>CrowdCrave deal #{appliedGroupDealId} attached (verified at checkout)</span>
                    <button
                      type="button"
                      onClick={() => setAppliedGroupDealId(null)}
                      className="cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {cart.length > 0 && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 space-y-3">
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">₹{cartSubtotal}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST (5%)</span>
                <span className="font-mono tabular-nums">₹{gstEstimate}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Pod delivery fee</span>
                <span className="font-mono tabular-nums">{deliveryFee === 0 ? 'Free' : `₹${deliveryFee}`}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#0F172A] pt-2 border-t border-slate-200">
                <span>Estimated total</span>
                <span className="font-mono tabular-nums">₹{totalEstimate}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={clearCart}
                aria-label="Clear cart"
                className="px-3 py-2.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-white cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={placeOrder}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#0D7A5F] text-white text-sm font-medium hover:bg-[#0A624C] transition-colors cursor-pointer disabled:opacity-60"
              >
                {submitting ? 'Placing order...' : dbUser ? 'Place order' : 'Sign in to order'}
              </button>
            </div>
            <p className="text-[11px] text-slate-500">
              Final prices and eligible CrowdCrave discounts are calculated server-side from live PostgreSQL records.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

// Re-export Bell icon usage helper if needed
export { Bell };
