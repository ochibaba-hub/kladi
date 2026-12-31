import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Bookmark, Clock, Heart, Search, Sparkles } from 'lucide-react';
import type { ProductRecord, SavedOutfitRecord } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ProductImage } from '../components/Layout';
import { GlassTabBar } from '../components/LiquidGlass';
import { KLADI_EASE } from '../lib/motion';

export default function DiscoveryPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'explore' | 'saved' | 'wishlist' | 'recent' | 'external'>('explore');
  const [search, setSearch] = useState('');
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [wishlist, setWishlist] = useState<ProductRecord[]>([]);
  const [recent, setRecent] = useState<ProductRecord[]>([]);
  const [outfits, setOutfits] = useState<SavedOutfitRecord[]>([]);
  const [externalFeed, setExternalFeed] = useState<{ configured: boolean; note: string; items: unknown[] } | null>(null);

  useEffect(() => {
    const params = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : '';
    apiFetch<{ products: ProductRecord[] }>(`/api/products${params}`)
      .then((d) => setProducts(d.products))
      .catch(() => setProducts([]));
  }, [search]);

  useEffect(() => {
    apiFetch<{ configured: boolean; note: string; items: unknown[] }>('/api/external-feed')
      .then(setExternalFeed)
      .catch(() => setExternalFeed({ configured: false, note: 'Feed unavailable.', items: [] }));
  }, []);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiFetch<{ products: ProductRecord[] }>('/api/wishlist').catch(() => ({ products: [] })),
      apiFetch<{ products: ProductRecord[] }>('/api/recently-viewed').catch(() => ({ products: [] })),
      apiFetch<{ outfits: SavedOutfitRecord[] }>('/api/outfits').catch(() => ({ outfits: [] })),
    ]).then(([w, r, o]) => {
      setWishlist(w.products);
      setRecent(r.products);
      setOutfits(o.outfits);
    });
  }, [user]);

  const tabs = [
    { id: 'explore' as const, label: 'Search Outfits', shortLabel: 'Explore', icon: Search },
    { id: 'saved' as const, label: 'Saved Outfits', shortLabel: 'Saved', icon: Bookmark, count: outfits.length },
    { id: 'wishlist' as const, label: 'Wishlist', icon: Heart, count: wishlist.length },
    { id: 'recent' as const, label: 'Recently Viewed', shortLabel: 'Recent', icon: Clock, count: recent.length },
    { id: 'external' as const, label: 'External Feed', shortLabel: 'Feed', icon: Sparkles },
  ];

  const renderGrid = (items: ProductRecord[], emptyText: string) => {
    if (items.length === 0) {
      return (
        <div className="kladi-glass-medium rounded-2xl p-10 text-center">
          <p className="text-sm text-[#5C655F]">{emptyText}</p>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {items.map((p, idx) => (
          <motion.div
            key={p.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: Math.min(idx * 0.03, 0.24), ease: KLADI_EASE }}
            whileHover={{ y: -3 }}
          >
            <Link to={`/product/${p.id}`} className="group block">
              <div className="aspect-[4/3] rounded-xl bg-[#EFECE3] overflow-hidden mb-3 shadow-[0_6px_20px_rgba(34,43,38,0.06)]">
                <ProductImage
                  src={p.images[0]}
                  alt={p.title}
                  className="w-full h-full object-cover group-hover:scale-[1.035] transition-transform duration-500 ease-out"
                />
              </div>
              <p className="text-[11px] text-[#5C655F]">{p.categorySlug}</p>
              <h3 className="font-display text-xl text-[#222B26] group-hover:text-[#3A4B41] transition-colors">{p.title}</h3>
              <p className="text-sm tabular-nums text-[#3A4B41] font-medium">{formatKes(p.priceKes)}</p>
            </Link>
          </motion.div>
        ))}
      </div>
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="border-b border-[#DDD8CB]/80 pb-6 mb-7">
        <p className="text-[11.5px] uppercase tracking-[0.16em] text-[#5C655F] mb-1">Discovery &amp; Library</p>
        <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41]">Outfits, Wishlist &amp; Archive</h1>
      </div>

      <div className="mb-8 overflow-x-auto pb-1">
        <GlassTabBar
          items={tabs}
          activeId={tab}
          onChange={setTab}
          layoutGroupId="discovery-library-tabs"
          ariaLabel="Library and virtual wardrobe sections"
        />
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.2, ease: KLADI_EASE }}
        >
          {tab === 'explore' && (
            <div className="space-y-6">
              <div className="relative max-w-xl">
                <Search className="w-4 h-4 text-[#5C655F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search for tailored looks, linen coats, boots..."
                  className="w-full kladi-glass-medium rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#222B26] placeholder:text-[#5C655F]/75 focus:ring-2 focus:ring-[#3A4B41]/20 outline-none"
                />
              </div>
              {renderGrid(products, 'No garments matched your discovery search.')}
            </div>
          )}

          {tab === 'saved' &&
            (!user ? (
              <div className="kladi-glass-medium rounded-2xl p-10 text-center">
                <p className="text-sm text-[#5C655F] mb-4">Sign in to access saved 3D outfits from Avatar Studio.</p>
                <Link to="/auth" className="inline-block bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 rounded-xl text-sm hover:bg-[#2B3830] transition-colors">
                  Sign In
                </Link>
              </div>
            ) : outfits.length === 0 ? (
              <div className="kladi-glass-medium rounded-2xl p-10 text-center">
                <p className="text-sm text-[#5C655F] mb-4">You have not saved any 3D outfits yet.</p>
                <Link to="/avatar" className="inline-block bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 rounded-xl text-sm hover:bg-[#2B3830] transition-colors">
                  Open Avatar Studio
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {outfits.map((o, idx) => (
                  <motion.div
                    key={o.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, delay: Math.min(idx * 0.04, 0.24), ease: KLADI_EASE }}
                    whileHover={{ y: -2 }}
                    className="kladi-glass-medium rounded-2xl p-6"
                  >
                    <h3 className="font-display text-2xl text-[#3A4B41] mb-2">{o.name}</h3>
                    <p className="text-xs text-[#5C655F] mb-4">
                      Top: {o.outfit.innerTop} · Outer: {o.outfit.outerwear} · Bottom: {o.outfit.bottom} · Shoes: {o.outfit.shoes}
                    </p>
                    <div className="flex gap-2 mb-4">
                      {[o.outfit.innerTopColor, o.outfit.outerwearColor, o.outfit.bottomColor, o.outfit.shoeColor].map(
                        (hex, idxColor) => (
                          <span
                            key={idxColor}
                            className="w-6 h-6 rounded-md border border-[#DDD8CB]"
                            style={{ backgroundColor: hex }}
                            title={hex}
                          />
                        )
                      )}
                    </div>
                    <Link to="/avatar" className="text-xs uppercase tracking-[0.12em] text-[#3A4B41] underline underline-offset-4 hover:text-[#2B3830]">
                      Open in Avatar Studio
                    </Link>
                  </motion.div>
                ))}
              </div>
            ))}

          {tab === 'wishlist' &&
            (!user ? (
              <div className="kladi-glass-medium rounded-2xl p-10 text-center">
                <p className="text-sm text-[#5C655F] mb-4">Sign in to view your saved wishlist.</p>
                <Link to="/auth" className="inline-block bg-[#3A4B41] text-[#F7F5EF] px-5 py-2 rounded-xl text-sm hover:bg-[#2B3830] transition-colors">
                  Sign In
                </Link>
              </div>
            ) : (
              renderGrid(wishlist, 'Your wishlist is empty.')
            ))}

          {tab === 'recent' &&
            (!user ? (
              <div className="kladi-glass-medium rounded-2xl p-10 text-center">
                <p className="text-sm text-[#5C655F]">Sign in to track recently viewed items across devices.</p>
              </div>
            ) : (
              renderGrid(recent, 'You have not viewed any pieces yet.')
            ))}

          {tab === 'external' && (
            <div className="kladi-glass-medium rounded-2xl p-10 text-center max-w-2xl mx-auto">
              <h2 className="font-display text-3xl text-[#3A4B41] mb-2">External Commercial Product Feed</h2>
              <p className="text-sm text-[#5C655F] leading-relaxed">
                {externalFeed?.note ||
                  'No external commercial product feed is connected yet. Once EXTERNAL_FEED_URL and EXTERNAL_FEED_API_KEY are configured on the server, verified third-party items will appear here.'}
              </p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
