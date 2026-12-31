import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  CartItemView,
  GarmentAssetStatus,
  GarmentQualityCategory,
  OutfitConfig,
} from '../shared/types';
import { apiFetch } from '../lib/api';
import { useAuth } from './AuthContext';

export interface TryOnProductHandoff {
  productId: string;
  title: string;
  priceKes: number;
  image?: string;
  size: string;
  color: string;
  materials?: string;
  garmentCategory?: GarmentQualityCategory;
  garmentAssetUrl?: string;
  garmentAssetStatus: GarmentAssetStatus;
  outfitPatch?: Partial<OutfitConfig>;
}

interface CartContextValue {
  items: CartItemView[];
  subtotalKes: number;
  count: number;
  loading: boolean;
  wishlistIds: Set<string>;
  pendingAvatarOutfitPatch: Partial<OutfitConfig> | null;
  setPendingAvatarOutfitPatch: (patch: Partial<OutfitConfig> | null) => void;
  pendingTryOnProduct: TryOnProductHandoff | null;
  setPendingTryOnProduct: (item: TryOnProductHandoff | null) => void;
  refreshCart: () => Promise<void>;
  addToCart: (productId: string, options?: { size?: string; color?: string; quantity?: number }) => Promise<void>;
  updateQuantity: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  toggleWishlist: (productId: string) => Promise<boolean>;
  toast: (message: string, tone?: 'info' | 'success' | 'error') => void;
  activeToast: { message: string; tone: 'info' | 'success' | 'error' } | null;
  dismissToast: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [items, setItems] = useState<CartItemView[]>([]);
  const [subtotalKes, setSubtotalKes] = useState(0);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [wishlistIds, setWishlistIds] = useState<Set<string>>(new Set());
  const [pendingAvatarOutfitPatch, setPendingAvatarOutfitPatch] = useState<Partial<OutfitConfig> | null>(null);
  const [pendingTryOnProduct, setPendingTryOnProduct] = useState<TryOnProductHandoff | null>(null);
  const [activeToast, setActiveToast] = useState<{ message: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const dismissToast = useCallback(() => setActiveToast(null), []);

  const toast = useCallback((message: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setActiveToast({ message, tone });
    window.setTimeout(() => {
      setActiveToast((curr) => (curr?.message === message ? null : curr));
    }, 3600);
  }, []);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setItems([]);
      setSubtotalKes(0);
      setCount(0);
      setWishlistIds(new Set());
      return;
    }
    setLoading(true);
    try {
      const [cartData, wishData] = await Promise.all([
        apiFetch<{ items: CartItemView[]; subtotalKes: number; count: number }>('/api/cart'),
        apiFetch<{ products: { id: string }[] }>('/api/wishlist'),
      ]);
      setItems(cartData.items);
      setSubtotalKes(cartData.subtotalKes);
      setCount(cartData.count);
      setWishlistIds(new Set(wishData.products.map((p) => p.id)));
    } catch {
      // Keep quiet on transient load
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const addToCart = useCallback(
    async (productId: string, options?: { size?: string; color?: string; quantity?: number }) => {
      const data = await apiFetch<{ items: CartItemView[]; subtotalKes: number; count: number }>('/api/cart', {
        method: 'POST',
        json: {
          productId,
          size: options?.size || 'M',
          color: options?.color || 'Feldgrau',
          quantity: options?.quantity || 1,
        },
      });
      setItems(data.items);
      setSubtotalKes(data.subtotalKes);
      setCount(data.count);
      toast('Added to your bag', 'success');
    },
    [toast]
  );

  const updateQuantity = useCallback(async (itemId: string, quantity: number) => {
    const data = await apiFetch<{ items: CartItemView[]; subtotalKes: number; count: number }>(`/api/cart/${itemId}`, {
      method: 'PATCH',
      json: { quantity },
    });
    setItems(data.items);
    setSubtotalKes(data.subtotalKes);
    setCount(data.count);
  }, []);

  const removeItem = useCallback(async (itemId: string) => {
    const data = await apiFetch<{ items: CartItemView[]; subtotalKes: number; count: number }>(`/api/cart/${itemId}`, {
      method: 'DELETE',
    });
    setItems(data.items);
    setSubtotalKes(data.subtotalKes);
    setCount(data.count);
  }, []);

  const toggleWishlist = useCallback(
    async (productId: string): Promise<boolean> => {
      const data = await apiFetch<{ saved: boolean }>(`/api/wishlist/${productId}`, { method: 'POST' });
      setWishlistIds((prev) => {
        const next = new Set(prev);
        if (data.saved) next.add(productId);
        else next.delete(productId);
        return next;
      });
      toast(data.saved ? 'Saved to wishlist' : 'Removed from wishlist', 'info');
      return data.saved;
    },
    [toast]
  );

  return (
    <CartContext.Provider
      value={{
        items,
        subtotalKes,
        count,
        loading,
        wishlistIds,
        pendingAvatarOutfitPatch,
        setPendingAvatarOutfitPatch,
        pendingTryOnProduct,
        setPendingTryOnProduct,
        refreshCart,
        addToCart,
        updateQuantity,
        removeItem,
        toggleWishlist,
        toast,
        activeToast,
        dismissToast,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
