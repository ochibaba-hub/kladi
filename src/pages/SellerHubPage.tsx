import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  OrderRecord,
  PayoutDestinationRecord,
  ProductRecord,
  SellerAccountRecord,
  SellerPayoutRecord,
  SellerVerificationRecord,
} from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

interface SellerDashboardPayload {
  seller: SellerAccountRecord | null;
  verifications: SellerVerificationRecord[];
  destinations: PayoutDestinationRecord[];
  payouts: SellerPayoutRecord[];
  products: ProductRecord[];
  orders: OrderRecord[];
  analytics?: {
    grossSalesKes: number;
    netAfterCommissionKes: number;
    orderCount: number;
    publishedProductCount: number;
    lowStockCount: number;
  };
}

export default function SellerHubPage() {
  const { user } = useAuth();
  const { toast } = useCart();
  const [data, setData] = useState<SellerDashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);

  // Apply form
  const [shopName, setShopName] = useState('');
  const [location, setLocation] = useState('Nairobi, Kenya');
  const [businessType, setBusinessType] = useState<'independent_designer' | 'boutique' | 'tailor_atelier' | 'registered_brand'>('independent_designer');
  const [description, setDescription] = useState('');

  // Product form
  const [prodTitle, setProdTitle] = useState('');
  const [prodSku, setProdSku] = useState('');
  const [prodCategory, setProdCategory] = useState('outerwear');
  const [prodPrice, setProdPrice] = useState('');
  const [prodStock, setProdStock] = useState('10');
  const [prodDesc, setProdDesc] = useState('');

  // Payout destination & request
  const [mpesaPhone, setMpesaPhone] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');

  const load = () => {
    if (!user) return;
    setLoading(true);
    apiFetch<SellerDashboardPayload>('/api/seller/me')
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [user]);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Sell on KLADI</h1>
        <p className="text-sm text-[#5C655F] mb-6">Sign in to apply as an independent designer or boutique seller in Kenya.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/seller/apply', {
        method: 'POST',
        json: { shopName, location, businessType, description },
      });
      toast('Seller application submitted for admin review.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to submit application.', 'error');
    }
  };

  const handleKycUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      try {
        const res = await apiFetch<{ note: string }>('/api/seller/verification', {
          method: 'POST',
          json: {
            idType: 'national_id',
            documentName: file.name,
            documentBase64: reader.result,
            documentMimeType: file.type,
          },
        });
        toast(res.note, 'success');
        load();
      } catch (err) {
        toast(err instanceof Error ? err.message : 'KYC upload failed.', 'error');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/seller/products', {
        method: 'POST',
        json: {
          title: prodTitle,
          sku: prodSku,
          categorySlug: prodCategory,
          priceKes: Number(prodPrice),
          stockQuantity: Number(prodStock),
          description: prodDesc,
          colors: ['Feldgrau', 'Wheat'],
          sizes: ['S', 'M', 'L'],
          materials: 'Cotton Linen Blend',
          images: [],
        },
      });
      setProdTitle('');
      setProdSku('');
      setProdPrice('');
      setProdDesc('');
      toast('Product submitted for admin moderation before publishing.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to create product.', 'error');
    }
  };

  const handleAddMpesa = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/seller/payout-destinations', {
        method: 'POST',
        json: { method: 'mpesa', accountLabel: 'Primary M-Pesa', mpesaPhoneKe: mpesaPhone },
      });
      setMpesaPhone('');
      toast('M-Pesa payout destination saved.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save destination.', 'error');
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const dest = data?.destinations[0];
    if (!dest) {
      toast('Add an M-Pesa payout destination first.', 'error');
      return;
    }
    try {
      await apiFetch('/api/seller/payouts', {
        method: 'POST',
        json: {
          destinationId: dest.id,
          amountKes: Number(payoutAmount),
          idempotencyKey: `po_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        },
      });
      setPayoutAmount('');
      toast('Payout request submitted.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Payout request failed.', 'error');
    }
  };

  const handleUpdateFulfilment = async (orderId: string, status: 'packed' | 'shipped' | 'delivered') => {
    try {
      await apiFetch(`/api/seller/orders/${orderId}/fulfilment`, {
        method: 'PATCH',
        json: { status },
      });
      toast(`Order marked as ${status}.`, 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to update fulfilment.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16">
        <div className="h-48 bg-[#EFECE3] animate-pulse" />
      </div>
    );
  }

  if (!data?.seller) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F] mb-1">Seller Onboarding</p>
        <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41] mb-3">Open Your KLADI Storefront</h1>
        <p className="text-sm text-[#5C655F] mb-8">
          Applications are reviewed by KLADI administrators. Commission is 10% on completed orders.
        </p>
        <form onSubmit={handleApply} className="bg-white border border-[#DDD8CB] p-6 sm:p-8 space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1">Shop / Atelier Name</label>
            <input required value={shopName} onChange={(e) => setShopName(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1">Location</label>
              <input required value={location} onChange={(e) => setLocation(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1">Business Type</label>
              <select
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value as typeof businessType)}
                className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
              >
                <option value="independent_designer">Independent Designer</option>
                <option value="boutique">Boutique</option>
                <option value="tailor_atelier">Tailor Atelier</option>
                <option value="registered_brand">Registered Brand</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1">Brand Story</label>
            <textarea required minLength={10} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
          </div>
          <button type="submit" className="w-full bg-[#3A4B41] text-[#F7F5EF] py-3 text-sm font-medium hover:bg-[#2B3830]">
            Submit Seller Application
          </button>
        </form>
      </div>
    );
  }

  const { seller, analytics } = data;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="border-b border-[#DDD8CB] pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">
            Seller Hub · {seller.status.replace(/_/g, ' ')} · KYC: {seller.verificationStatus}
          </p>
          <h1 className="font-display text-4xl text-[#3A4B41]">{seller.shopName}</h1>
        </div>
        <label className="border border-[#3A4B41] text-[#3A4B41] px-4 py-2 text-xs cursor-pointer hover:bg-[#EFECE3]">
          Upload Smile ID / KYC Document
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="hidden" onChange={handleKycUpload} />
        </label>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Gross Sales</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{formatKes(analytics?.grossSalesKes || 0)}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Available Balance</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{formatKes(seller.availableBalanceKes)}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Published Products</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{analytics?.publishedProductCount || 0}</p>
        </div>
        <div className="bg-white border border-[#DDD8CB] p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Orders</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{analytics?.orderCount || 0}</p>
        </div>
      </div>

      {/* Products & Create */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form onSubmit={handleCreateProduct} className="lg:col-span-5 bg-white border border-[#DDD8CB] p-6 space-y-3 h-fit">
          <h2 className="font-display text-2xl text-[#3A4B41]">List New Garment</h2>
          <p className="text-xs text-[#5C655F]">New listings enter admin moderation before appearing publicly.</p>
          <input required placeholder="Title" value={prodTitle} onChange={(e) => setProdTitle(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="SKU" value={prodSku} onChange={(e) => setProdSku(e.target.value)} className="border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
            <select value={prodCategory} onChange={(e) => setProdCategory(e.target.value)} className="border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]">
              <option value="outerwear">Outerwear</option>
              <option value="knitwear">Knitwear</option>
              <option value="trousers">Trousers</option>
              <option value="dresses">Dresses</option>
              <option value="tops">Tops</option>
              <option value="footwear">Footwear</option>
              <option value="accessories">Accessories</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input required type="number" min="50" placeholder="Price KES" value={prodPrice} onChange={(e) => setProdPrice(e.target.value)} className="border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
            <input required type="number" min="0" placeholder="Stock" value={prodStock} onChange={(e) => setProdStock(e.target.value)} className="border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
          </div>
          <textarea required minLength={10} rows={3} placeholder="Description" value={prodDesc} onChange={(e) => setProdDesc(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
          <button type="submit" disabled={seller.status !== 'approved'} className="w-full bg-[#3A4B41] text-[#F7F5EF] py-2.5 text-sm font-medium disabled:opacity-50">
            {seller.status === 'approved' ? 'Submit Listing' : 'Awaiting Seller Approval'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-[#DDD8CB] p-6">
            <h2 className="font-display text-2xl text-[#3A4B41] mb-4">Your Products ({data.products.length})</h2>
            {data.products.length === 0 ? (
              <p className="text-sm text-[#5C655F]">No products listed yet.</p>
            ) : (
              <div className="space-y-3">
                {data.products.map((p) => (
                  <div key={p.id} className="flex items-center justify-between border-b border-[#DDD8CB] pb-2 text-sm">
                    <div>
                      <p className="font-medium text-[#222B26]">{p.title}</p>
                      <p className="text-xs text-[#5C655F]">{p.sku} · {p.status} · Stock {p.stockQuantity}</p>
                    </div>
                    <span className="tabular-nums text-[#3A4B41]">{formatKes(p.priceKes)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#DDD8CB] p-6">
            <h2 className="font-display text-2xl text-[#3A4B41] mb-4">Orders to Fulfil ({data.orders.length})</h2>
            {data.orders.length === 0 ? (
              <p className="text-sm text-[#5C655F]">No seller orders yet.</p>
            ) : (
              <div className="space-y-3">
                {data.orders.map((o) => (
                  <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DDD8CB] pb-3 text-sm">
                    <div>
                      <p className="font-medium">{o.orderNumber} · {o.status}</p>
                      <p className="text-xs text-[#5C655F]">{o.items.map((i) => `${i.titleSnapshot} ×${i.quantity}`).join(', ')}</p>
                    </div>
                    <div className="flex gap-2">
                      {(['packed', 'shipped', 'delivered'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleUpdateFulfilment(o.id, st)}
                          className="border border-[#DDD8CB] px-2.5 py-1 text-xs capitalize hover:border-[#3A4B41]"
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#DDD8CB] p-6 space-y-4">
            <h2 className="font-display text-2xl text-[#3A4B41]">M-Pesa Payouts</h2>
            <p className="text-xs text-[#5C655F]">
              Destinations: {data.destinations.length ? data.destinations.map((d) => d.maskedDestination).join(', ') : 'None saved'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <form onSubmit={handleAddMpesa} className="flex gap-2">
                <input required placeholder="0712345678" value={mpesaPhone} onChange={(e) => setMpesaPhone(e.target.value)} className="flex-1 border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF]" />
                <button type="submit" className="border border-[#3A4B41] px-3 py-2 text-xs text-[#3A4B41]">Save M-Pesa</button>
              </form>
              <form onSubmit={handleRequestPayout} className="flex gap-2">
                <input required type="number" min="500" placeholder="Amount KES" value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} className="flex-1 border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF]" />
                <button type="submit" className="bg-[#3A4B41] text-[#F7F5EF] px-3 py-2 text-xs">Request Payout</button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
