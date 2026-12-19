import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { io, type Socket } from 'socket.io-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { auth, authFetch, getFreshIdToken, logOut } from '../lib/firebase';
import type {
  Campus,
  CartItem,
  DbUser,
  FoodCategory,
  FoodItem,
  PickupPoint,
  Restaurant,
  StudentProfile,
} from '../types/api';

interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface CatalogPayload {
  campuses: Campus[];
  pickupPoints: PickupPoint[];
  categories: FoodCategory[];
  restaurants: Restaurant[];
  foodItems: FoodItem[];
  integrations: {
    geminiConfigured: boolean;
    razorpayConfigured: boolean;
    razorpayMode?: 'test' | 'live' | 'unconfigured';
    resendConfigured?: boolean;
    emailConfigured: boolean;
    cloudinaryConfigured?: boolean;
  };
}

interface AuthMePayload {
  user: DbUser;
  studentProfile: StudentProfile | null;
  ownedRestaurants: Restaurant[];
  savedFoodIds: number[];
  unreadNotifications: number;
}

interface AppContextValue {
  firebaseUser: FirebaseUser | null;
  authLoading: boolean;
  dbUser: DbUser | null;
  studentProfile: StudentProfile | null;
  ownedRestaurants: Restaurant[];
  savedFoodIds: number[];
  unreadNotifications: number;
  refreshMe: () => Promise<void>;
  signOutUser: () => Promise<void>;
  authModalOpen: boolean;
  setAuthModalOpen: (open: boolean) => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  activeCampusId: number | undefined;
  setActiveCampusId: (id: number) => void;
  catalog: CatalogPayload | undefined;
  catalogLoading: boolean;
  catalogError: boolean;
  refetchCatalog: () => void;
  cart: CartItem[];
  addToCart: (item: FoodItem) => void;
  updateCartQty: (foodItemId: number, delta: number) => void;
  clearCart: () => void;
  cartRestaurantId: number | null;
  cartSubtotal: number;
  cartItemCount: number;
  appliedGroupDealId: number | null;
  setAppliedGroupDealId: (id: number | null) => void;
  socket: Socket | null;
  toast: (text: string, tone?: 'success' | 'error' | 'info') => void;
  toggleSaveFood: (foodItemId: number) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [activeCampusId, setActiveCampusIdState] = useState<number | undefined>(undefined);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [appliedGroupDealId, setAppliedGroupDealId] = useState<number | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastSeq = useRef(1);

  const toast = useCallback((text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthLoading(false);
      if (!user) {
        queryClient.removeQueries({ queryKey: ['auth-me'] });
      }
    });
    return unsub;
  }, [queryClient]);

  // Fetch public catalog from PostgreSQL
  const catalogQuery = useQuery<CatalogPayload>({
    queryKey: ['catalog', activeCampusId ?? 'all'],
    queryFn: async () => {
      const qs = activeCampusId ? `?campusId=${activeCampusId}` : '';
      const res = await fetch(`/api/catalog${qs}`);
      if (!res.ok) throw new Error('Unable to load campus catalog');
      return res.json();
    },
  });

  useEffect(() => {
    if (!activeCampusId && catalogQuery.data?.campuses?.length) {
      setActiveCampusIdState(catalogQuery.data.campuses[0].id);
    }
  }, [activeCampusId, catalogQuery.data]);

  // Fetch authenticated DB user profile
  const meQuery = useQuery<AuthMePayload>({
    queryKey: ['auth-me', firebaseUser?.uid],
    enabled: Boolean(firebaseUser),
    queryFn: async () => {
      const res = await authFetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed to load profile');
      return res.json();
    },
  });

  useEffect(() => {
    if (meQuery.data?.user.campusId && !activeCampusId) {
      setActiveCampusIdState(meQuery.data.user.campusId);
    }
  }, [meQuery.data, activeCampusId]);

  // Connect Socket.IO with fresh Firebase ID token
  useEffect(() => {
    let active = true;
    let instance: Socket | null = null;

    const connect = async () => {
      const token = firebaseUser ? await getFreshIdToken() : null;
      if (!active) return;
      instance = io({
        auth: token ? { token } : undefined,
        transports: ['websocket', 'polling'],
      });
      instance.on('connect', () => {
        if (activeCampusId) instance?.emit('join:campus', activeCampusId);
      });
      instance.on('notification:new', (note: { title?: string }) => {
        queryClient.invalidateQueries({ queryKey: ['auth-me'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
        if (note?.title) toast(note.title, 'info');
      });
      instance.on('deal:updated', () => {
        queryClient.invalidateQueries({ queryKey: ['group-deals'] });
      });
      instance.on('deal:created', () => {
        queryClient.invalidateQueries({ queryKey: ['group-deals'] });
      });
      instance.on('deal:threshold_reached', (deal: { title?: string; discountPercent?: number }) => {
        queryClient.invalidateQueries({ queryKey: ['group-deals'] });
        if (deal?.title) {
          toast(`Group deal unlocked: ${deal.title} (${deal.discountPercent}% off)`, 'success');
        }
      });
      instance.on('order:updated', () => {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      });
      instance.on('order:created', () => {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      });
      setSocket(instance);
    };

    connect();
    return () => {
      active = false;
      instance?.disconnect();
    };
  }, [firebaseUser, queryClient, toast]);

  useEffect(() => {
    if (socket && activeCampusId) {
      socket.emit('join:campus', activeCampusId);
    }
  }, [socket, activeCampusId]);

  const setActiveCampusId = useCallback((id: number) => {
    setActiveCampusIdState(id);
    setCart([]);
    setAppliedGroupDealId(null);
  }, []);

  const addToCart = useCallback(
    (item: FoodItem) => {
      setCart((prev) => {
        if (prev.length > 0 && prev[0].foodItem.restaurantId !== item.restaurantId) {
          toast(`Switched cart to ${item.restaurantName} (one restaurant per order).`, 'info');
          setAppliedGroupDealId(null);
          return [{ foodItem: item, quantity: 1 }];
        }
        const existing = prev.find((c) => c.foodItem.id === item.id);
        if (existing) {
          return prev.map((c) =>
            c.foodItem.id === item.id ? { ...c, quantity: c.quantity + 1 } : c,
          );
        }
        return [...prev, { foodItem: item, quantity: 1 }];
      });
      toast(`Added ${item.name} to cart`, 'success');
    },
    [toast],
  );

  const updateCartQty = useCallback((foodItemId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.foodItem.id === foodItemId ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0),
    );
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedGroupDealId(null);
  }, []);

  const cartRestaurantId = cart.length > 0 ? cart[0].foodItem.restaurantId : null;
  const cartSubtotal = useMemo(
    () => cart.reduce((sum, c) => sum + c.foodItem.effectivePrice * c.quantity, 0),
    [cart],
  );
  const cartItemCount = useMemo(() => cart.reduce((sum, c) => sum + c.quantity, 0), [cart]);

  const toggleSaveFood = useCallback(
    async (foodItemId: number) => {
      if (!firebaseUser) {
        setAuthModalOpen(true);
        return;
      }
      try {
        const res = await authFetch(`/api/saved-foods/${foodItemId}/toggle`, { method: 'POST' });
        if (!res.ok) throw new Error('Could not update saved meals');
        const data = (await res.json()) as { saved: boolean };
        await queryClient.invalidateQueries({ queryKey: ['auth-me'] });
        toast(data.saved ? 'Saved to favourites' : 'Removed from favourites', 'info');
      } catch (err) {
        toast((err as Error).message, 'error');
      }
    },
    [firebaseUser, queryClient, toast],
  );

  const refreshMe = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth-me'] });
  }, [queryClient]);

  const signOutUser = useCallback(async () => {
    await logOut();
    setCart([]);
    setAppliedGroupDealId(null);
    toast('Signed out safely', 'info');
  }, [toast]);

  const value: AppContextValue = {
    firebaseUser,
    authLoading,
    dbUser: meQuery.data?.user ?? null,
    studentProfile: meQuery.data?.studentProfile ?? null,
    ownedRestaurants: meQuery.data?.ownedRestaurants ?? [],
    savedFoodIds: meQuery.data?.savedFoodIds ?? [],
    unreadNotifications: meQuery.data?.unreadNotifications ?? 0,
    refreshMe,
    signOutUser,
    authModalOpen,
    setAuthModalOpen,
    cartOpen,
    setCartOpen,
    activeCampusId,
    setActiveCampusId,
    catalog: catalogQuery.data,
    catalogLoading: catalogQuery.isLoading,
    catalogError: catalogQuery.isError,
    refetchCatalog: () => catalogQuery.refetch(),
    cart,
    addToCart,
    updateCartQty,
    clearCart,
    cartRestaurantId,
    cartSubtotal,
    cartItemCount,
    appliedGroupDealId,
    setAppliedGroupDealId,
    socket,
    toast,
    toggleSaveFood,
  };

  return (
    <AppContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 z-[90] flex flex-col gap-2 max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-3 rounded-lg text-sm font-medium border shadow-sm transition-all ${
                t.tone === 'success'
                  ? 'bg-[#0D7A5F] text-white border-[#0A624C]'
                  : t.tone === 'error'
                    ? 'bg-[#991B1B] text-white border-[#7F1D1D]'
                    : 'bg-[#0F172A] text-white border-[#1E293B]'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
