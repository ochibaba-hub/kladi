import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Heart, ShoppingBag, Sparkles, Star } from 'lucide-react';
import type { ProductRecord, ProductReview } from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from '../components/Layout';
import { setPageSeo } from '../components/SeoHead';
import VirtualTryOnPanel from '../components/VirtualTryOnPanel';

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    addToCart,
    wishlistIds,
    toggleWishlist,
    setPendingAvatarOutfitPatch,
    setPendingTryOnProduct,
    toast,
  } = useCart();

  const [product, setProduct] = useState<ProductRecord | null>(null);
  const [reviews, setReviews] = useState<ProductReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSize, setSelectedSize] = useState('');
  const [selectedColor, setSelectedColor] = useState('');
  const [qty, setQty] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    apiFetch<{ product: ProductRecord; reviews: ProductReview[] }>(`/api/products/${id}`)
      .then((res) => {
        setProduct(res.product);
        setReviews(res.reviews);
        setSelectedSize(res.product.sizes[0] || 'M');
        setSelectedColor(res.product.colors[0] || 'Feldgrau');
        setPageSeo({
          title: `${res.product.title} — KLADI Marketplace`,
          description: `${res.product.description.slice(0, 145)} Available from ${res.product.sellerShopName} on KLADI Kenya.`,
          canonicalPath: `/product/${res.product.id}`,
          image: res.product.images[0],
        });
        const scriptId = 'kladi-product-jsonld';
        document.getElementById(scriptId)?.remove();
        const script = document.createElement('script');
        script.id = scriptId;
        script.type = 'application/ld+json';
        script.text = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: res.product.title,
          description: res.product.description,
          sku: res.product.sku,
          image: res.product.images[0]
            ? res.product.images[0].startsWith('https://')
              ? res.product.images[0]
              : `https://kladi.co.ke${res.product.images[0].startsWith('/') ? '' : '/'}${res.product.images[0]}`
            : 'https://kladi.co.ke/og-kladi.jpg',
          brand: { '@type': 'Brand', name: res.product.sellerShopName },
          offers: {
            '@type': 'Offer',
            priceCurrency: 'KES',
            price: String(res.product.priceKes),
            availability:
              res.product.stockQuantity > 0
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            url: `https://kladi.co.ke/product/${res.product.id}`,
          },
        });
        document.head.appendChild(script);
        if (user) {
          apiFetch(`/api/recently-viewed/${id}`, { method: 'POST' }).catch(() => {});
        }
      })
      .catch(() => setProduct(null))
      .finally(() => setLoading(false));
    return () => {
      document.getElementById('kladi-product-jsonld')?.remove();
    };
  }, [id, user]);

  const handleAddToBag = async () => {
    if (!product) return;
    if (!user) {
      toast('Please sign in to add items to your bag.', 'info');
      navigate('/auth');
      return;
    }
    setSubmitting(true);
    try {
      await addToCart(product.id, { size: selectedSize, color: selectedColor, quantity: qty });
      window.dispatchEvent(new CustomEvent('kladi:open-bag'));
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to add item.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTryOnAvatar = () => {
    if (!product) return;
    const status = product.garmentAssetStatus || (product.garmentAssetUrl ? 'ready' : 'unavailable');
    setPendingTryOnProduct({
      productId: product.id,
      title: product.title,
      priceKes: product.priceKes,
      image: product.images[0],
      size: selectedSize || product.sizes[0] || 'M',
      color: selectedColor || product.colors[0] || 'Feldgrau',
      materials: product.materials,
      garmentCategory: product.garmentCategory ?? undefined,
      garmentAssetUrl: product.garmentAssetUrl ?? undefined,
      garmentAssetStatus: status,
      outfitPatch: product.avatarOutfitPatch ?? undefined,
    });
    if (product.avatarOutfitPatch) {
      setPendingAvatarOutfitPatch(product.avatarOutfitPatch);
    }
    navigate('/avatar');
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !product) {
      toast('Please sign in to post a review.', 'info');
      return;
    }
    try {
      const res = await apiFetch<{ review: ProductReview }>(`/api/products/${product.id}/reviews`, {
        method: 'POST',
        json: { rating: reviewRating, comment: reviewComment },
      });
      setReviews((prev) => [res.review, ...prev]);
      setReviewComment('');
      toast('Review published.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not submit review.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <div className="h-96 rounded-2xl bg-[#EFECE3] animate-pulse" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Piece not found</h1>
        <p className="text-sm text-[#5C655F] mb-6">This product may have been removed or is pending moderation.</p>
        <Link to="/marketplace" className="inline-block bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 rounded-xl text-sm">
          Back to Marketplace
        </Link>
      </div>
    );
  }

  const isSaved = wishlistIds.has(product.id);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <Link
        to="/marketplace"
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[#5C655F] hover:text-[#3A4B41] mb-8 transition-colors"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to Marketplace
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Image Column */}
        <div className="lg:col-span-7 space-y-4">
          <div className="aspect-[4/3] rounded-2xl bg-[#EFECE3] overflow-hidden shadow-[0_14px_38px_rgba(34,43,38,0.08)]">
            <ProductImage
              src={product.images[0]}
              alt={product.title}
              className="w-full h-full object-cover transition-transform duration-700 hover:scale-[1.02]"
            />
          </div>
          {product.images.length > 1 && (
            <div className="grid grid-cols-4 gap-3">
              {product.images.slice(1).map((img, i) => (
                <div key={i} className="aspect-square rounded-xl bg-[#EFECE3] overflow-hidden shadow-sm">
                  <ProductImage src={img} alt={`${product.title} ${i + 2}`} className="w-full h-full object-cover" />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Details Column — Refined Frosted Contiguous Purchase Module */}
        <div className="lg:col-span-5 kladi-glass-medium rounded-2xl p-6 sm:p-7 flex flex-col lg:sticky lg:top-6">
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#5C655F] mb-2">
            {product.categorySlug} · {product.sellerShopName}
          </p>
          <h1 className="font-display text-4xl text-[#222B26] mb-3">{product.title}</h1>
          <div className="flex items-baseline gap-3 mb-6">
            <span className="text-2xl tabular-nums font-medium text-[#3A4B41]">
              {formatKes(product.priceKes)}
            </span>
            {product.compareAtPriceKes && (
              <span className="text-sm tabular-nums line-through text-[#5C655F]">
                {formatKes(product.compareAtPriceKes)}
              </span>
            )}
          </div>

          <p className="text-sm text-[#5C655F] leading-relaxed mb-6">{product.description}</p>

          {product.materials && (
            <p className="text-xs text-[#222B26] border-y border-[#DDD8CB] py-3 mb-6">
              Materials: <span className="text-[#5C655F]">{product.materials}</span> · SKU{' '}
              <span className="tabular-nums text-[#5C655F]">{product.sku}</span>
            </p>
          )}

          {/* Color Selection */}
          <div className="mb-5">
            <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">
              Color: <span className="text-[#222B26]">{selectedColor}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {product.colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedColor(c)}
                  className={`px-4 py-2 text-xs border transition-colors ${
                    selectedColor === c
                      ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#3A4B41]'
                      : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Size Selection */}
          <div className="mb-6">
            <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">
              Size: <span className="text-[#222B26]">{selectedSize}</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {product.sizes.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSelectedSize(s)}
                  className={`min-w-[46px] px-3 py-2 text-xs border transition-colors ${
                    selectedSize === s
                      ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#3A4B41]'
                      : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Quantity & Availability */}
          <div className="flex items-center gap-4 mb-6">
            <div className="flex items-center border border-[#DDD8CB] bg-white">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQty((n) => Math.max(1, n - 1))}
                className="px-3 py-2 text-sm hover:bg-[#EFECE3]"
              >
                −
              </button>
              <span className="px-4 py-2 text-sm tabular-nums" aria-live="polite">{qty}</span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQty((n) => Math.min(Math.max(1, product.stockQuantity), n + 1))}
                className="px-3 py-2 text-sm hover:bg-[#EFECE3]"
              >
                +
              </button>
            </div>
            <span className="text-xs text-[#5C655F] tabular-nums">
              {product.stockQuantity > 0 ? `${product.stockQuantity} available` : 'Out of stock'}
            </span>
          </div>

          {/* Actions */}
          <div className="space-y-3">
            <div className="flex gap-3">
              <button
                type="button"
                disabled={product.stockQuantity <= 0 || submitting}
                onClick={handleAddToBag}
                className="flex-1 bg-[#3A4B41] text-[#F7F5EF] py-3.5 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#2B3830] disabled:opacity-50 transition-colors"
              >
                <ShoppingBag className="w-4 h-4 text-[#E6CFA7]" />
                {product.stockQuantity > 0 ? (submitting ? 'Adding...' : 'Add to Bag') : 'Sold Out'}
              </button>
              <button
                type="button"
                onClick={() =>
                  user ? toggleWishlist(product.id).catch((e) => toast(e.message, 'error')) : toast('Sign in to save items.', 'info')
                }
                aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
                className="px-4 border border-[#3A4B41] text-[#3A4B41] hover:bg-[#EFECE3] transition-colors"
              >
                <Heart className={`w-4 h-4 ${isSaved ? 'fill-[#3A4B41]' : ''}`} />
              </button>
            </div>
            <button
              type="button"
              onClick={handleTryOnAvatar}
              className="w-full border border-[#DDD8CB] bg-[#E6CFA7]/35 text-[#222B26] py-3 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#E6CFA7]/60 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-[#3A4B41]" />
              Preview Style on 3D Avatar
            </button>
            {(() => {
              const assetStatus =
                product.garmentAssetStatus || (product.garmentAssetUrl ? 'ready' : 'unavailable');
              const label =
                assetStatus === 'ready'
                  ? '3D garment asset: Ready for 3D Try-On'
                  : assetStatus === 'requires_adjustment'
                  ? '3D garment asset: Requires Adjustment'
                  : '3D garment asset: Unavailable (style preview & photo try-on available)';
              const tone =
                assetStatus === 'ready'
                  ? 'text-[#2D6242]'
                  : assetStatus === 'requires_adjustment'
                  ? 'text-[#8B4D18]'
                  : 'text-[#5C655F]';
              return (
                <p className={`text-[11px] ${tone} pt-0.5`}>
                  {label}
                </p>
              );
            })()}
            {product.isSampleCatalogue && (
              <p className="text-xs text-[#5C655F] pt-2">
                Note: This item is part of the local sample catalogue seed for preview and end-to-end testing.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Reviews */}
      <section className="mt-16 border-t border-[#DDD8CB] pt-10 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <div className="lg:col-span-7">
          <h2 className="font-display text-3xl text-[#3A4B41] mb-2">
            Customer Reviews <span className="text-lg text-[#5C655F] tabular-nums">({reviews.length})</span>
          </h2>
          <p className="text-xs text-[#4A534E] mb-6">
            Reviews are submitted exclusively by signed-in KLADI members. No synthetic or paid reviews are seeded.
          </p>
          {reviews.length === 0 ? (
            <p className="text-sm text-[#5C655F]">No reviews yet. Be the first to share your thoughts on fit and fabric.</p>
          ) : (
            <div className="space-y-6">
              {reviews.map((rev) => (
                <div key={rev.id} className="border-b border-[#DDD8CB] pb-5">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-medium text-[#222B26]">{rev.authorName}</span>
                    <span className="inline-flex items-center gap-1 text-xs text-[#3A4B41]">
                      <Star className="w-3.5 h-3.5 fill-[#E6CFA7] text-[#3A4B41]" /> {rev.rating}/5
                    </span>
                  </div>
                  <p className="text-sm text-[#5C655F]">{rev.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="lg:col-span-5">
          <form onSubmit={handleReviewSubmit} className="bg-white border border-[#DDD8CB] p-6 space-y-4">
            <h3 className="font-display text-2xl text-[#3A4B41]">Leave a Review</h3>
            <div>
              <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Rating</label>
              <select
                value={reviewRating}
                onChange={(e) => setReviewRating(Number(e.target.value))}
                className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>
                    {n} star{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Comment</label>
              <textarea
                required
                minLength={4}
                rows={3}
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                placeholder="Share notes on tailoring, sizing, and fabric weight..."
                className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
              />
            </div>
            <button
              type="submit"
              className="w-full bg-[#3A4B41] text-[#F7F5EF] py-2.5 text-sm font-medium hover:bg-[#2B3830]"
            >
              Publish Review
            </button>
          </form>
        </div>
      </section>

      {/* Live Photographic Virtual Try-On (FASHN AI v1.6 via fal.ai) */}
      <VirtualTryOnPanel currentProduct={product} />
    </div>
  );
}
