import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  Heart,
  Plus,
  Search,
  Store,
  Truck,
} from 'lucide-react';
import type { ProductRecord } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from '../components/Layout';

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

const GENDERS = ['All', 'Unisex', 'Female', 'Male', 'Boys', 'Girls'] as const;
const DISCOUNTS = [50, 40, 30, 20, 10] as const;

export default function MarketplacePage() {
  const { user } = useAuth();
  const { wishlistIds, toggleWishlist, addToCart, toast } = useCart();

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
  const [sort, setSort] = useState<'newest' | 'price_asc' | 'price_desc'>('newest');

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
      // Honest discount filter based solely on real compareAtPriceKes values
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

  return (
    <div className="min-h-full w-full bg-[#3A4B41] text-[#F7F5EF] p-3 sm:p-5">
      {/* Main framed dark workspace matching OUTFIT SEARCH screenshot */}
      <div className="max-w-[1440px] mx-auto bg-[#2F3D35] border border-[#495A50] rounded-xl overflow-hidden flex flex-col lg:flex-row min-h-[calc(100vh-2.5rem)]">
        {/* Left Filter Rail */}
        <aside className="w-full lg:w-[235px] shrink-0 bg-[#324138] border-b lg:border-b-0 lg:border-r border-[#495A50] p-4 space-y-5 text-[11.5px]">
          {/* BRAND */}
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E6CFA7] mb-2">
              Brand
            </p>
            <div className="relative mb-2">
              <Search className="w-3 h-3 text-[#F7F5EF]/50 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={brandSearch}
                onChange={(e) => setBrandSearch(e.target.value)}
                placeholder="Search"
                className="w-full bg-[#27342D] border border-[#495A50] rounded-md pl-7 pr-2.5 py-1.5 text-[11.5px] text-[#F7F5EF] placeholder:text-[#F7F5EF]/45 focus:border-[#E6CFA7] outline-none"
              />
            </div>
            <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
              {availableBrands.length === 0 ? (
                <p className="text-[11px] text-[#F7F5EF]/50">No verified brands yet</p>
              ) : (
                availableBrands.map((brand) => (
                  <label key={brand} className="flex items-center gap-2 cursor-pointer text-[#F7F5EF]/85 hover:text-[#E6CFA7]">
                    <input
                      type="checkbox"
                      checked={selectedBrands.includes(brand)}
                      onChange={() => toggleBrand(brand)}
                      className="rounded border-[#5A6D61] bg-[#27342D] accent-[#E6CFA7]"
                    />
                    <span className="truncate">{brand}</span>
                  </label>
                ))
              )}
              <label className="flex items-center gap-2 cursor-pointer text-[#E6CFA7]/90 pt-1 border-t border-[#495A50]/60">
                <input
                  type="checkbox"
                  checked={showOpenSlotsOnly}
                  onChange={(e) => setShowOpenSlotsOnly(e.target.checked)}
                  className="rounded border-[#5A6D61] bg-[#27342D] accent-[#E6CFA7]"
                />
                <span>Open Seller Spaces ({sellerSlots.openSlots})</span>
              </label>
            </div>
          </div>

          {/* GENDER */}
          <div className="border-t border-[#495A50]/70 pt-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E6CFA7] mb-2">
              Gender
            </p>
            <div className="space-y-1.5">
              {GENDERS.map((g) => (
                <label key={g} className="flex items-center gap-2 cursor-pointer text-[#F7F5EF]/85 hover:text-[#E6CFA7]">
                  <input
                    type="checkbox"
                    checked={gender === g}
                    onChange={() => setGender(g)}
                    className="rounded border-[#5A6D61] bg-[#27342D] accent-[#E6CFA7]"
                  />
                  <span>{g}</span>
                </label>
              ))}
            </div>
          </div>

          {/* PRICE (KSH) */}
          <div className="border-t border-[#495A50]/70 pt-4">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E6CFA7]">
                Price (KSH)
              </p>
              <button
                type="button"
                onClick={handleApplyPrice}
                className="text-[10.5px] font-medium text-[#E6CFA7] hover:underline"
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
              className="w-full accent-[#E6CFA7] mb-2.5"
            />
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                value={minPriceInput}
                onChange={(e) => setMinPriceInput(e.target.value)}
                aria-label="Minimum price KSH"
                className="w-full bg-[#27342D] border border-[#495A50] rounded px-2 py-1 text-[11px] tabular-nums text-[#F7F5EF]"
              />
              <span className="text-[#F7F5EF]/45">-</span>
              <input
                type="number"
                min={0}
                value={maxPriceInput}
                onChange={(e) => setMaxPriceInput(e.target.value)}
                aria-label="Maximum price KSH"
                className="w-full bg-[#27342D] border border-[#495A50] rounded px-2 py-1 text-[11px] tabular-nums text-[#F7F5EF]"
              />
            </div>
          </div>

          {/* DISCOUNT PERCENTAGE */}
          <div className="border-t border-[#495A50]/70 pt-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E6CFA7] mb-2">
              Discount Percentage
            </p>
            <div className="space-y-1.5">
              {DISCOUNTS.map((d) => (
                <label key={d} className="flex items-center gap-2 cursor-pointer text-[#F7F5EF]/80 hover:text-[#E6CFA7]">
                  <input
                    type="radio"
                    name="discount"
                    checked={minDiscount === d}
                    onChange={() => setMinDiscount(minDiscount === d ? 0 : d)}
                    className="accent-[#E6CFA7]"
                  />
                  <span>{d}% or more</span>
                </label>
              ))}
              {minDiscount > 0 && (
                <button
                  type="button"
                  onClick={() => setMinDiscount(0)}
                  className="text-[10.5px] text-[#E6CFA7] underline pt-1"
                >
                  Clear discount filter
                </button>
              )}
            </div>
          </div>

          {/* EXPRESS DELIVERY */}
          <div className="border-t border-[#495A50]/70 pt-4">
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#E6CFA7] mb-2">
              Express Delivery
            </p>
            <label className="flex items-center gap-2 cursor-pointer text-[#F7F5EF]/85">
              <input
                type="checkbox"
                checked={expressOnly}
                onChange={(e) => setExpressOnly(e.target.checked)}
                className="rounded border-[#5A6D61] bg-[#27342D] accent-[#E6CFA7]"
              />
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E6CFA7]">
                <Truck className="w-3 h-3" /> KLADI Express
              </span>
            </label>
          </div>
        </aside>

        {/* Right Product & Dedicated Seller Spaces Grid */}
        <section className="flex-1 flex flex-col min-w-0 p-4 sm:p-5">
          {/* Top Quick Filter Pill Bar */}
          <div className="flex flex-wrap items-center gap-2 mb-5">
            <button
              type="button"
              onClick={() => setExpressOnly((v) => !v)}
              className={`px-3 py-1 rounded-full text-[11.5px] border inline-flex items-center gap-1.5 transition-colors ${
                expressOnly
                  ? 'bg-[#E6CFA7] text-[#222B26] border-[#E6CFA7] font-medium'
                  : 'bg-[#3A4B41] text-[#F7F5EF]/90 border-[#516358] hover:border-[#E6CFA7]'
              }`}
            >
              <Truck className="w-3 h-3" /> Express
            </button>

            <button
              type="button"
              onClick={() => setShowOpenSlotsOnly((v) => !v)}
              className={`px-3 py-1 rounded-full text-[11.5px] border inline-flex items-center gap-1 transition-colors ${
                showOpenSlotsOnly
                  ? 'bg-[#E6CFA7] text-[#222B26] border-[#E6CFA7] font-medium'
                  : 'bg-[#3A4B41] text-[#F7F5EF]/90 border-[#516358] hover:border-[#E6CFA7]'
              }`}
            >
              <Store className="w-3 h-3" /> Open Seller Spaces ({sellerSlots.openSlots})
            </button>

            <div className="relative">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                aria-label="Sort outfits"
                className="appearance-none bg-[#3A4B41] text-[#F7F5EF] border border-[#516358] rounded-full pl-3 pr-7 py-1 text-[11.5px] focus:border-[#E6CFA7] outline-none"
              >
                <option value="newest">Price · Newest</option>
                <option value="price_asc">Price · Low to High</option>
                <option value="price_desc">Price · High to Low</option>
              </select>
              <ChevronDown className="w-3 h-3 text-[#F7F5EF]/65 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#F7F5EF]/50 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search outfits, brands..."
                className="w-full bg-[#27342D] border border-[#495A50] rounded-full pl-8 pr-3 py-1 text-[12px] text-[#F7F5EF] placeholder:text-[#F7F5EF]/45 focus:border-[#E6CFA7] outline-none"
              />
            </div>

            <Link
              to="/seller"
              className="ml-auto bg-[#E6CFA7] text-[#222B26] px-3.5 py-1 rounded-full text-[11.5px] font-medium hover:bg-[#D5BA8A] transition-colors inline-flex items-center gap-1.5"
            >
              <Store className="w-3 h-3" /> Host Your Brand
            </Link>
          </div>

          {/* Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="bg-[#3A4B41]/60 rounded-lg h-72 animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-8">
              {/* Product Cards (white upper card + dark Feldgrau bottom bar matching screenshot) */}
              {filteredProducts.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredProducts.map((product) => {
                    const saved = wishlistIds.has(product.id);
                    return (
                      <article
                        key={product.id}
                        className="rounded-lg overflow-hidden bg-[#26322B] border border-[#495A50] flex flex-col shadow-sm hover:border-[#E6CFA7]/70 transition-colors"
                      >
                        <div className="relative bg-white aspect-[4/3] overflow-hidden">
                          <Link to={`/product/${product.id}`} className="block w-full h-full">
                            <ProductImage
                              src={product.images[0]}
                              alt={product.title}
                              className="w-full h-full object-cover hover:scale-[1.03] transition-transform duration-500"
                            />
                          </Link>
                          <span className="absolute top-2 left-2 bg-[#222B26]/85 text-[#E6CFA7] text-[9.5px] font-semibold uppercase tracking-[0.08em] px-2 py-0.5 rounded">
                            {product.isSampleCatalogue ? 'KLADI Atelier' : product.categorySlug}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleWishlist(product.id)}
                            aria-label={saved ? 'Remove from wishlist' : 'Save to wishlist'}
                            className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/90 text-[#3A4B41] flex items-center justify-center shadow hover:bg-[#E6CFA7] transition-colors"
                          >
                            <Heart className={`w-3.5 h-3.5 ${saved ? 'fill-[#3A4B41]' : ''}`} />
                          </button>
                        </div>

                        <div className="p-3 flex-1 flex flex-col justify-between gap-2 text-[#F7F5EF]">
                          <div>
                            <Link to={`/product/${product.id}`}>
                              <h2 className="text-[12.5px] font-medium leading-snug line-clamp-2 hover:text-[#E6CFA7] transition-colors">
                                {product.title}
                              </h2>
                            </Link>
                            <p className="text-[13px] font-semibold tabular-nums text-[#E6CFA7] mt-1">
                              {formatKes(product.priceKes)}
                            </p>
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-[#3E4F45]">
                            <span className="text-[10.5px] text-[#F7F5EF]/60 truncate">
                              {product.sellerShopName || 'Sample Atelier'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(product)}
                              aria-label={`Add ${product.title} to bag`}
                              className="w-6 h-6 rounded-full bg-[#3A4B41] border border-[#5A6D61] text-[#E6CFA7] flex items-center justify-center hover:bg-[#E6CFA7] hover:text-[#222B26] transition-colors shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              {/* Explicit Empty State when filters hide products */}
              {!showOpenSlotsOnly && filteredProducts.length === 0 && (
                <div className="bg-[#27342D] border border-[#495A50] rounded-lg p-8 text-center">
                  <p className="font-display text-2xl text-[#E6CFA7] mb-1">No matching outfits</p>
                  <p className="text-xs text-[#F7F5EF]/65 mb-4">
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
                    className="bg-[#E6CFA7] text-[#222B26] px-4 py-1.5 rounded-full text-xs font-medium"
                  >
                    Reset Filters
                  </button>
                </div>
              )}

              {/* Dedicated Seller Hosting Spaces (Empty Storefronts Ready for Onboarding) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pt-2 border-t border-[#495A50]/70">
                  <div>
                    <h2 className="text-[12px] font-semibold uppercase tracking-[0.14em] text-[#E6CFA7]">
                      Dedicated Seller Hosting Spaces
                    </h2>
                    <p className="text-[11.5px] text-[#F7F5EF]/65 mt-0.5">
                      {sellerSlots.openSlots} open spaces reserved for independent Kenyan and international fashion brands.
                    </p>
                  </div>
                  <Link
                    to="/seller"
                    className="text-[11.5px] text-[#E6CFA7] underline hover:text-white"
                  >
                    Apply to host your brand
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {emptySlotNumbers.map((slotNum) => (
                    <Link
                      key={slotNum}
                      to="/seller"
                      className="group rounded-lg border border-dashed border-[#6D8275] bg-[#27342D]/60 hover:bg-[#27342D] hover:border-[#E6CFA7] transition-colors min-h-[248px] p-5 flex flex-col items-center justify-center text-center"
                    >
                      <div className="w-11 h-11 rounded-full bg-[#3A4B41] border border-[#5A6D61] group-hover:border-[#E6CFA7] flex items-center justify-center mb-3 transition-colors">
                        <Store className="w-5 h-5 text-[#E6CFA7]/80 group-hover:text-[#E6CFA7]" />
                      </div>
                      <p className="text-[10.5px] uppercase tracking-[0.14em] text-[#E6CFA7]/75 mb-1">
                        Dedicated Seller Space #{slotNum}
                      </p>
                      <p className="text-[13px] font-medium text-[#F7F5EF] mb-1">
                        Available for Hosting
                      </p>
                      <p className="text-[11px] text-[#F7F5EF]/55 max-w-[190px] leading-relaxed mb-4">
                        Reserved storefront slot awaiting a verified independent fashion brand.
                      </p>
                      <span className="px-3.5 py-1.5 rounded-full text-[11px] font-medium bg-[#3A4B41] border border-[#5A6D61] text-[#E6CFA7] group-hover:bg-[#E6CFA7] group-hover:text-[#222B26] transition-colors">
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
