import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Heart,
  Moon,
  Plus,
  Search,
  Store,
  Sun,
  Truck,
} from 'lucide-react';
import type { ProductRecord } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from '../components/Layout';
import { MorphingGlassPopover } from '../components/LiquidGlass';
import { KLADI_EASE, KLADI_SPRINGS } from '../lib/motion';

interface SellerSlotInfo {
  id: string;
  shopName: string;
  slug: string;
  location: string;
  productCount: number;
}

interface SellerSlotsResponse {
  activeSellers: SellerSlotInfo[];
  openSlots: number;
  totalDedicatedSlots: number;
}

type MarketplaceTheme = 'wheat' | 'feldgrau';
type SortOption = 'newest' | 'price_asc' | 'price_desc';

const GENDERS = ['All', 'Unisex', 'Female', 'Male', 'Boys', 'Girls'] as const;
const DISCOUNTS = [50, 40, 30, 20, 10] as const;
const SORT_OPTIONS: Array<{ id: SortOption; label: string; shortLabel: string }> = [
  { id: 'newest', label: 'Price · Newest', shortLabel: 'Newest' },
  { id: 'price_asc', label: 'Price · Low to High', shortLabel: 'Low–High' },
  { id: 'price_desc', label: 'Price · High to Low', shortLabel: 'High–Low' },
];

const THEME_STORAGE_KEY = 'kladi_marketplace_theme';

export default function MarketplacePage() {
  const { user } = useAuth();
  const { wishlistIds, toggleWishlist, addToCart, toast } = useCart();

  const [theme, setTheme] = useState<MarketplaceTheme>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'feldgrau' ? 'feldgrau' : 'wheat';
    } catch {
      return 'wheat';
    }
  });
  const isWheat = theme === 'wheat';

  const handleSelectTheme = (next: MarketplaceTheme) => {
    setTheme(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [sellerSlots, setSellerSlots] = useState<SellerSlotsResponse>({
    activeSellers: [],
    openSlots: 6,
    totalDedicatedSlots: 8,
  });
  const [loading, setLoading] = useState(true);

  // Filter rail state
  const [query, setQuery] = useState('');
  const [brandSearch, setBrandSearch] = useState('');
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [gender, setGender] = useState<(typeof GENDERS)[number]>('All');
  const [minPriceInput, setMinPriceInput] = useState('0');
  const [maxPriceInput, setMaxPriceInput] = useState('50000');
  const [appliedMinPrice, setAppliedMinPrice] = useState(0);
  const [appliedMaxPrice, setAppliedMaxPrice] = useState(50000);
  const [minDiscount, setMinDiscount] = useState<number>(0);
  const [expressOnly, setExpressOnly] = useState(false);
  const [showOpenSlotsOnly, setShowOpenSlotsOnly] = useState(false);
  const [sort, setSort] = useState<SortOption>('newest');
  const [sortOpen, setSortOpen] = useState(false);
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<SellerSlotsResponse>('/api/marketplace/seller-slots')
      .then(setSellerSlots)
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (appliedMaxPrice < 50000) params.set('maxPrice', String(appliedMaxPrice));
    if (sort) params.set('sort', sort);

    apiFetch<{ products: ProductRecord[] }>(`/api/products?${params.toString()}`)
      .then((res) => {
        if (!cancelled) setProducts(res.products);
      })
      .catch(() => {
        if (!cancelled) setProducts([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, appliedMaxPrice, sort]);

  const availableBrands = useMemo(() => {
    const names = new Set<string>();
    sellerSlots.activeSellers.forEach((s) => names.add(s.shopName));
    products.forEach((p) => {
      if (p.sellerShopName) names.add(p.sellerShopName);
    });
    return Array.from(names)
      .sort()
      .filter((n) => n.toLowerCase().includes(brandSearch.trim().toLowerCase()));
  }, [sellerSlots.activeSellers, products, brandSearch]);

  const filteredProducts = useMemo(() => {
    if (showOpenSlotsOnly) return [];
    return products.filter((p) => {
      if (selectedBrands.length > 0 && !selectedBrands.includes(p.sellerShopName)) return false;
      if (p.priceKes < appliedMinPrice || p.priceKes > appliedMaxPrice) return false;
      if (gender !== 'All') {
        const hay = `${p.title} ${p.description} ${p.categorySlug}`.toLowerCase();
        if (gender === 'Female' && !/dress|skirt|women|fem|heels|blouse/.test(hay)) return false;
        if (gender === 'Male' && !/men|suit|oxford|beard|trouser/.test(hay)) return false;
      }
      if (minDiscount > 0) {
        const cmp = p.compareAtPriceKes ?? 0;
        if (!cmp || cmp <= p.priceKes) return false;
        const pct = Math.round(((cmp - p.priceKes) / cmp) * 100);
        if (pct < minDiscount) return false;
      }
      if (expressOnly && !p.isSampleCatalogue) return false;
      return true;
    });
  }, [products, selectedBrands, appliedMinPrice, appliedMaxPrice, gender, minDiscount, expressOnly, showOpenSlotsOnly]);

  const toggleBrand = (name: string) => {
    setSelectedBrands((prev) => (prev.includes(name) ? prev.filter((b) => b !== name) : [...prev, name]));
  };

  const handleApplyPrice = () => {
    const min = Math.max(0, Number(minPriceInput) || 0);
    const max = Math.max(min, Number(maxPriceInput) || 50000);
    setAppliedMinPrice(min);
    setAppliedMaxPrice(max);
  };

  const handleWishlist = async (productId: string) => {
    if (!user) {
      toast('Sign in to save items to your wishlist.', 'info');
      return;
    }
    try {
      await toggleWishlist(productId);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to update wishlist.', 'error');
    }
  };

  const handleQuickAdd = async (product: ProductRecord) => {
    if (!user) {
      toast('Sign in to add garments to your bag.', 'info');
      return;
    }
    try {
      await addToCart(product.id, {
        quantity: 1,
        size: product.sizes?.[0] || 'M',
        color: product.colors?.[0] || 'Feldgrau',
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not add item to bag.', 'error');
    }
  };

  const emptySlotNumbers = Array.from(
    { length: sellerSlots.openSlots },
    (_, idx) => sellerSlots.activeSellers.length + idx + 1
  );

  const activeSortObj = SORT_OPTIONS.find((s) => s.id === sort) || SORT_OPTIONS[0];

  const headingAccent = isWheat ? 'text-[#3A4B41]' : 'text-[#E6CFA7]';
  const mutedText = isWheat ? 'text-[#5A4F3E]' : 'text-[#F7F5EF]/65';
  const bodyText = isWheat ? 'text-[#222B26]' : 'text-[#F7F5EF]/90';
  const dividerBorder = isWheat ? 'border-[#C8B28B]/55' : 'border-[#495A50]/70';
  const inputClasses = isWheat
    ? 'bg-[#FFFDF8]/78 border-[#CBB58E]/75 text-[#222B26] placeholder:text-[#756854] focus:border-[#3A4B41]'
    : 'bg-[#27342D]/85 border-[#495A50] text-[#F7F5EF] placeholder:text-[#F7F5EF]/45 focus:border-[#E6CFA7]';

  return (
    <div
      data-glass-tone={theme}
      className={`min-h-full w-full p-3 sm:p-5 transition-colors duration-300 ${
        isWheat
          ? 'kladi-marketplace-wheat-canvas text-[#222B26]'
          : 'kladi-marketplace-feldgrau-canvas text-[#F7F5EF]'
      }`}
    >
      {/* Main framed optical Liquid Glass workspace */}
      <div
        data-glass-tone={theme}
        className={`max-w-[1440px] mx-auto rounded-2xl overflow-hidden flex flex-col lg:flex-row min-h-[calc(100vh-4.5rem)] transition-colors duration-300 ${
          isWheat
            ? 'kladi-glass-wheat kladi-refract'
            : 'kladi-glass-dark-deep kladi-refract'
        }`}
      >
        {/* Left Optical Glass Filter Rail */}
        <aside
          aria-label="Marketplace filters"
          className={`w-full lg:w-[238px] shrink-0 border-b lg:border-b-0 lg:border-r p-4 space-y-5 text-[11.5px] transition-colors duration-300 ${
            isWheat
              ? 'bg-[#F8F0DF]/52 border-[#C8B28B]/45'
              : 'bg-[#28352D]/58 border-white/10'
          }`}
        >
          {/* BRAND */}
          <div>
            <p className={`text-[10.5px] font-semibold uppercase tracking-[0.12em] ${headingAccent} mb-2`}>
              Brand
            </p>
            <div className="relative mb-2">
              <Search className={`w-3 h-3 absolute left-2.5 top-1/2 -translate-y-1/2 ${isWheat ? 'text-[#6A5E4A]' : 'text-[#F7F5EF]/50'}`} />
              <input
                type="text"
                value={brandSearch}
                onChange={(e) => setBrandSearch(e.target.value)}
                placeholder="Search brands"
                className={`w-full border rounded-lg pl-7 pr-2.5 py-1.5 text-[11.5px] outline-none transition-colors ${inputClasses}`}
              />
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1 kladi-scroll">
              {availableBrands.length === 0 ? (
                <p className={`text-[11px] ${mutedText}`}>No verified brands yet</p>
              ) : (
                availableBrands.map((brand) => (
                  <label
                    key={brand}
                    className={`flex items-center gap-2 cursor-pointer transition-colors ${bodyText} ${
                      isWheat ? 'hover:text-[#3A4B41]' : 'hover:text-[#E6CFA7]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedBrands.includes(brand)}
                      onChange={() => toggleBrand(brand)}
                      className={`rounded ${isWheat ? 'accent-[#3A4B41]' : 'accent-[#E6CFA7]'}`}
                    />
                    <span className="truncate">{brand}</span>
                  </label>
                ))
              )}
              <label
                className={`flex items-center gap-2 cursor-pointer pt-1.5 border-t ${dividerBorder} ${
                  isWheat ? 'text-[#3A4B41] font-medium' : 'text-[#E6CFA7]/90'
                }`}
              >
                <input
                  type="checkbox"
                  checked={showOpenSlotsOnly}
                  onChange={(e) => setShowOpenSlotsOnly(e.target.checked)}
                  className={`rounded ${isWheat ? 'accent-[#3A4B41]' : 'accent-[#E6CFA7]'}`}
                />
                <span>Open Seller Spaces ({sellerSlots.openSlots})</span>
              </label>
            </div>
          </div>

          {/* GENDER */}
          <div className={`border-t ${dividerBorder} pt-4`}>
            <p className={`text-[10.5px] font-semibold uppercase tracking-[0.12em] ${headingAccent} mb-2`}>
              Gender
            </p>
            <div className="space-y-1.5">
              {GENDERS.map((g) => (
                <label
                  key={g}
                  className={`flex items-center gap-2 cursor-pointer transition-colors ${bodyText} ${
                    isWheat ? 'hover:text-[#3A4B41]' : 'hover:text-[#E6CFA7]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={gender === g}
                    onChange={() => setGender(g)}
                    className={`rounded ${isWheat ? 'accent-[#3A4B41]' : 'accent-[#E6CFA7]'}`}
                  />
                  <span>{g}</span>
                </label>
              ))}
            </div>
          </div>

          {/* PRICE (KSH) */}
          <div className={`border-t ${dividerBorder} pt-4`}>
            <div className="flex items-center justify-between mb-2">
              <p className={`text-[10.5px] font-semibold uppercase tracking-[0.12em] ${headingAccent}`}>
                Price (KSH)
              </p>
              <button
                type="button"
                onClick={handleApplyPrice}
                className={`text-[10.5px] font-semibold hover:underline cursor-pointer ${headingAccent}`}
              >
                Apply
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={50000}
              step={500}
              value={Number(maxPriceInput) || 50000}
              onChange={(e) => setMaxPriceInput(e.target.value)}
              className="w-full kladi-slider mb-2.5"
            />
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={minPriceInput}
                onChange={(e) => setMinPriceInput(e.target.value)}
                aria-label="Minimum price KSH"
                className={`w-full border rounded-lg px-2 py-1 text-[11px] tabular-nums outline-none ${inputClasses}`}
              />
              <span className={mutedText}>-</span>
              <input
                type="number"
                min={0}
                value={maxPriceInput}
                onChange={(e) => setMaxPriceInput(e.target.value)}
                aria-label="Maximum price KSH"
                className={`w-full border rounded-lg px-2 py-1 text-[11px] tabular-nums outline-none ${inputClasses}`}
              />
            </div>
          </div>

          {/* DISCOUNT PERCENTAGE */}
          <div className={`border-t ${dividerBorder} pt-4`}>
            <p className={`text-[10.5px] font-semibold uppercase tracking-[0.12em] ${headingAccent} mb-2`}>
              Discount Percentage
            </p>
            <div className="space-y-1.5">
              {DISCOUNTS.map((d) => (
                <label
                  key={d}
                  className={`flex items-center gap-2 cursor-pointer transition-colors ${bodyText} ${
                    isWheat ? 'hover:text-[#3A4B41]' : 'hover:text-[#E6CFA7]'
                  }`}
                >
                  <input
                    type="radio"
                    name="discount"
                    checked={minDiscount === d}
                    onChange={() => setMinDiscount(minDiscount === d ? 0 : d)}
                    className={isWheat ? 'accent-[#3A4B41]' : 'accent-[#E6CFA7]'}
                  />
                  <span>{d}% or more</span>
                </label>
              ))}
              {minDiscount > 0 && (
                <button
                  type="button"
                  onClick={() => setMinDiscount(0)}
                  className={`text-[10.5px] underline pt-1 cursor-pointer ${headingAccent}`}
                >
                  Clear discount filter
                </button>
              )}
            </div>
          </div>

          {/* SELLER-MANAGED DELIVERY */}
          <div className={`border-t ${dividerBorder} pt-4`}>
            <p className={`text-[10.5px] font-semibold uppercase tracking-[0.12em] ${headingAccent} mb-2`}>
              Delivery
            </p>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={expressOnly}
                onChange={(e) => setExpressOnly(e.target.checked)}
                className={`rounded ${isWheat ? 'accent-[#3A4B41]' : 'accent-[#E6CFA7]'}`}
              />
              <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${headingAccent}`}>
                <Truck className="w-3 h-3" /> Fast Seller Dispatch
              </span>
            </label>
          </div>
        </aside>

        {/* Right Product & Dedicated Seller Spaces Grid */}
        <section className="flex-1 flex flex-col min-w-0 p-4 sm:p-5">
          {/* Top Quick Optical Control Bar */}
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setExpressOnly((v) => !v)}
              data-glass-tone={theme}
              className={`px-3 py-1.5 rounded-full text-[11.5px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                expressOnly
                  ? isWheat
                    ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium shadow-sm'
                    : 'bg-[#E6CFA7] text-[#222B26] font-medium shadow-sm'
                  : isWheat
                  ? 'kladi-glass-light kladi-refract text-[#2B3830] hover:bg-white/80'
                  : 'kladi-glass-dark-deep kladi-refract text-[#F7F5EF]/90 hover:border-[#E6CFA7]/50'
              }`}
            >
              <Truck className="w-3 h-3" /> Fast Dispatch
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowOpenSlotsOnly((v) => !v)}
              data-glass-tone={theme}
              className={`px-3 py-1.5 rounded-full text-[11.5px] inline-flex items-center gap-1 transition-colors cursor-pointer ${
                showOpenSlotsOnly
                  ? isWheat
                    ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium shadow-sm'
                    : 'bg-[#E6CFA7] text-[#222B26] font-medium shadow-sm'
                  : isWheat
                  ? 'kladi-glass-light kladi-refract text-[#2B3830] hover:bg-white/80'
                  : 'kladi-glass-dark-deep kladi-refract text-[#F7F5EF]/90 hover:border-[#E6CFA7]/50'
              }`}
            >
              <Store className="w-3 h-3" /> Open Seller Spaces ({sellerSlots.openSlots})
            </motion.button>

            {/* Fluid Morphing Glass Sort Popover */}
            <MorphingGlassPopover
              open={sortOpen}
              onOpenChange={setSortOpen}
              layoutId="kladi-marketplace-sort-morph"
              align="left"
              tier={isWheat ? 'wheat' : 'dark-deep'}
              tone={theme}
              title="Sort marketplace outfits"
              triggerAriaLabel="Sort outfits"
              triggerClassName={`px-3 py-1.5 rounded-full text-[11.5px] font-medium inline-flex items-center gap-1.5 ${
                isWheat ? 'text-[#2B3830]' : 'text-[#F7F5EF]'
              }`}
              popoverClassName="w-56 p-1.5"
              trigger={
                <>
                  <span>{activeSortObj.label}</span>
                  <ChevronDown className="w-3 h-3 opacity-70" />
                </>
              }
            >
              <div className="space-y-0.5" role="menu">
                <p
                  className={`px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${
                    isWheat ? 'text-[#5A4F3E]' : 'text-[#E6CFA7]/75'
                  }`}
                >
                  Sort Outfits
                </p>
                {SORT_OPTIONS.map((opt) => {
                  const active = sort === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setSort(opt.id);
                        setSortOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-[12px] text-left transition-colors cursor-pointer ${
                        active
                          ? isWheat
                            ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                            : 'bg-[#E6CFA7] text-[#222B26] font-medium'
                          : isWheat
                          ? 'text-[#222B26] hover:bg-[#3A4B41]/8'
                          : 'text-[#F7F5EF] hover:bg-white/10'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </MorphingGlassPopover>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className={`w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 ${isWheat ? 'text-[#6A5E4A]' : 'text-[#F7F5EF]/50'}`} />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search outfits, brands..."
                className={`w-full border rounded-full pl-8 pr-3 py-1.5 text-[12px] outline-none transition-colors ${inputClasses}`}
              />
            </div>

            <div className="ml-auto flex items-center gap-2">
              {/* Quiet Wheat / Feldgrau Colorway Switcher */}
              <div
                role="group"
                aria-label="Marketplace colorway"
                className={`inline-flex items-center p-0.5 rounded-full text-[10.5px] font-medium ${
                  isWheat ? 'kladi-glass-light kladi-refract' : 'kladi-glass-dark-deep'
                }`}
              >
                {([
                  { id: 'wheat', label: 'Wheat', icon: Sun },
                  { id: 'feldgrau', label: 'Feldgrau', icon: Moon },
                ] as const).map(({ id, label, icon: Icon }) => {
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectTheme(id)}
                      aria-pressed={active}
                      className={`relative px-2.5 py-1 rounded-full inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        active
                          ? isWheat
                            ? 'text-[#E6CFA7]'
                            : 'text-[#222B26]'
                          : isWheat
                          ? 'text-[#4A4336] hover:text-[#222B26]'
                          : 'text-[#F7F5EF]/75 hover:text-[#F7F5EF]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="marketplace-theme-pill"
                          transition={KLADI_SPRINGS.tab}
                          className={`absolute inset-0 rounded-full shadow-sm ${
                            isWheat ? 'bg-[#3A4B41]' : 'bg-[#E6CFA7]'
                          }`}
                        />
                      )}
                      <Icon className="w-3 h-3 relative z-10" />
                      <span className="relative z-10 hidden sm:inline">{label}</span>
                    </button>
                  );
                })}
              </div>

              <Link
                to="/seller"
                className={`px-3.5 py-1.5 rounded-full text-[11.5px] font-medium transition-colors inline-flex items-center gap-1.5 shadow-sm ${
                  isWheat
                    ? 'bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830]'
                    : 'bg-[#E6CFA7] text-[#222B26] hover:bg-[#D5BA8A]'
                }`}
              >
                <Store className="w-3 h-3" /> Host Your Brand
              </Link>
            </div>
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className={`rounded-xl h-72 animate-pulse ${
                    isWheat ? 'bg-[#DFCA9F]/60' : 'bg-[#3A4B41]/60'
                  }`}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {/* Product Cards (sharp editorial imagery + adaptive depth optical glass) */}
              {filteredProducts.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredProducts.map((product, idx) => {
                    const saved = wishlistIds.has(product.id);
                    const lifted = hoveredCardId === product.id;
                    return (
                      <motion.article
                        key={product.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.28, delay: Math.min(idx * 0.025, 0.25), ease: KLADI_EASE }}
                        whileHover={{ y: -4 }}
                        onHoverStart={() => setHoveredCardId(product.id)}
                        onHoverEnd={() => setHoveredCardId((cur) => (cur === product.id ? null : cur))}
                        data-glass-tone={theme}
                        data-glass-depth={lifted ? 'lifted' : 'rest'}
                        className={`rounded-2xl overflow-hidden flex flex-col transition-all duration-200 ${
                          isWheat
                            ? 'kladi-glass-wheat kladi-refract'
                            : 'kladi-glass-dark-deep kladi-refract'
                        }`}
                      >
                        <div className="relative bg-white aspect-[4/3] overflow-hidden">
                          <Link to={`/product/${product.id}`} className="block w-full h-full">
                            <ProductImage
                              src={product.images[0]}
                              alt={product.title}
                              className="w-full h-full object-cover hover:scale-[1.035] transition-transform duration-500 ease-out"
                            />
                          </Link>
                          <span
                            className={`absolute top-2.5 left-2.5 backdrop-blur-sm text-[9.5px] font-medium tracking-[0.06em] px-2 py-0.5 rounded-md ${
                              isWheat
                                ? 'bg-[#3A4B41]/90 text-[#F4E6CB]'
                                : 'bg-[#222B26]/82 text-[#E6CFA7]'
                            }`}
                          >
                            {product.isSampleCatalogue ? 'KLADI Atelier' : product.categorySlug}
                          </span>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.84 }}
                            onClick={() => handleWishlist(product.id)}
                            aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                            className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full kladi-glass-light kladi-refract text-[#3A4B41] flex items-center justify-center transition-colors cursor-pointer ${
                              isWheat ? 'hover:bg-[#3A4B41] hover:text-[#E6CFA7]' : 'hover:bg-[#E6CFA7]'
                            }`}
                          >
                            <Heart className={`w-3.5 h-3.5 ${saved ? 'fill-current' : ''}`} />
                          </motion.button>
                        </div>

                        <div className={`p-3.5 flex-1 flex flex-col justify-between gap-2 ${isWheat ? 'text-[#222B26]' : 'text-[#F7F5EF]'}`}>
                          <div>
                            <Link to={`/product/${product.id}`}>
                              <h2
                                className={`text-[12.5px] font-medium leading-snug line-clamp-2 transition-colors ${
                                  isWheat ? 'hover:text-[#3A4B41]' : 'hover:text-[#E6CFA7]'
                                }`}
                              >
                                {product.title}
                              </h2>
                            </Link>
                            <p
                              className={`text-[13px] font-semibold tabular-nums mt-1 ${
                                isWheat ? 'text-[#3A4B41]' : 'text-[#E6CFA7]'
                              }`}
                            >
                              {formatKes(product.priceKes)}
                            </p>
                          </div>

                          <div className={`flex items-center justify-between pt-2 border-t ${isWheat ? 'border-[#C8B28B]/45' : 'border-white/10'}`}>
                            <span className={`text-[10.5px] truncate ${mutedText}`}>
                              {product.sellerShopName || 'Sample Atelier'}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.88 }}
                              transition={KLADI_SPRINGS.snappy}
                              onClick={() => {
                                void handleQuickAdd(product).then(() => {
                                  if (user) window.dispatchEvent(new CustomEvent('kladi:open-bag'));
                                });
                              }}
                              aria-label={`Add ${product.title} to bag`}
                              className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                                isWheat
                                  ? 'bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830]'
                                  : 'bg-[#3A4B41] border border-[#E6CFA7]/30 text-[#E6CFA7] hover:bg-[#E6CFA7] hover:text-[#222B26]'
                              }`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </motion.button>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </div>
              )}

              {/* Explicit Empty State when filters hide products */}
              {!showOpenSlotsOnly && filteredProducts.length === 0 && (
                <div
                  className={`rounded-2xl p-8 text-center ${
                    isWheat
                      ? 'kladi-glass-light kladi-refract border border-[#C8B28B]/55'
                      : 'bg-[#27342D]/80 border border-[#495A50]'
                  }`}
                >
                  <p className={`font-display text-2xl mb-1 ${headingAccent}`}>No matching outfits</p>
                  <p className={`text-xs mb-4 ${mutedText}`}>
                    Adjust your brand, price, or delivery filters to view approved listings.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setSelectedBrands([]);
                      setGender('All');
                      setMinPriceInput('0');
                      setMaxPriceInput('50000');
                      setAppliedMinPrice(0);
                      setAppliedMaxPrice(50000);
                      setMinDiscount(0);
                      setExpressOnly(false);
                    }}
                    className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                      isWheat ? 'bg-[#3A4B41] text-[#E6CFA7]' : 'bg-[#E6CFA7] text-[#222B26]'
                    }`}
                  >
                    Reset Filters
                  </button>
                </div>
              )}

              {/* Dedicated Seller Hosting Spaces (Empty Storefronts Ready for Onboarding) */}
              <div>
                <div className={`flex flex-wrap items-center justify-between gap-2 mb-3 pt-3 border-t ${dividerBorder}`}>
                  <div>
                    <h2 className={`text-[12px] font-semibold uppercase tracking-[0.14em] ${headingAccent}`}>
                      Dedicated Seller Hosting Spaces
                    </h2>
                    <p className={`text-[11.5px] mt-0.5 ${mutedText}`}>
                      {sellerSlots.openSlots} open spaces reserved for independent Kenyan and international fashion brands.
                    </p>
                  </div>
                  <Link
                    to="/seller"
                    className={`text-[11.5px] underline font-medium ${
                      isWheat ? 'text-[#3A4B41] hover:text-[#222B26]' : 'text-[#E6CFA7] hover:text-white'
                    }`}
                  >
                    Apply to host your brand
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {emptySlotNumbers.map((slotNum) => (
                    <Link
                      key={slotNum}
                      to="/seller"
                      className={`group rounded-2xl border border-dashed min-h-[248px] p-5 flex flex-col items-center justify-center text-center transition-all duration-200 ${
                        isWheat
                          ? 'border-[#B49A70]/75 bg-[#FAF2E1]/58 hover:bg-[#FFF9ED]/82 hover:border-[#3A4B41]'
                          : 'border-[#6D8275] bg-[#27342D]/55 hover:bg-[#27342D] hover:border-[#E6CFA7]'
                      }`}
                    >
                      <div
                        className={`w-11 h-11 rounded-full border flex items-center justify-center mb-3 transition-colors ${
                          isWheat
                            ? 'bg-[#3A4B41]/10 border-[#B49A70]/60 group-hover:bg-[#3A4B41] group-hover:border-[#3A4B41]'
                            : 'bg-[#3A4B41] border-[#5A6D61] group-hover:border-[#E6CFA7]'
                        }`}
                      >
                        <Store
                          className={`w-5 h-5 transition-colors ${
                            isWheat
                              ? 'text-[#3A4B41] group-hover:text-[#E6CFA7]'
                              : 'text-[#E6CFA7]/80 group-hover:text-[#E6CFA7]'
                          }`}
                        />
                      </div>
                      <p className={`text-[10.5px] uppercase tracking-[0.14em] mb-1 ${isWheat ? 'text-[#5A4F3E]' : 'text-[#E6CFA7]/75'}`}>
                        Dedicated Seller Space #{slotNum}
                      </p>
                      <p className={`text-[13px] font-medium mb-1 ${isWheat ? 'text-[#222B26]' : 'text-[#F7F5EF]'}`}>
                        Available for Hosting
                      </p>
                      <p className={`text-[11px] max-w-[190px] leading-relaxed mb-4 ${mutedText}`}>
                        Reserved storefront slot awaiting a verified independent fashion brand.
                      </p>
                      <span
                        className={`px-3.5 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                          isWheat
                            ? 'bg-[#3A4B41]/10 border-[#3A4B41]/35 text-[#3A4B41] group-hover:bg-[#3A4B41] group-hover:text-[#E6CFA7]'
                            : 'bg-[#3A4B41] border-[#5A6D61] text-[#E6CFA7] group-hover:bg-[#E6CFA7] group-hover:text-[#222B26]'
                        }`}
                      >
                        Host Your Storefront
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
