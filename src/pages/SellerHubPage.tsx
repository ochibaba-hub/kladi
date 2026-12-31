import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  DeliveryRecord,
  DisputeRecord,
  OrderRecord,
  PayoutDestinationRecord,
  ProductRecord,
  SellerAccountRecord,
  SellerDeliveryConfig,
  SellerPayoutRecord,
  SellerSubOrder,
  SellerVerificationRecord,
} from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';

interface EnrichedSubOrder extends SellerSubOrder {
  delivery?: DeliveryRecord | null;
}

interface SellerDashboardPayload {
  seller: SellerAccountRecord | null;
  verifications: SellerVerificationRecord[];
  destinations: PayoutDestinationRecord[];
  payouts: SellerPayoutRecord[];
  products: ProductRecord[];
  orders: OrderRecord[];
  subOrders?: EnrichedSubOrder[];
  disputes?: DisputeRecord[];
  deliveryConfig?: SellerDeliveryConfig | null;
  analytics?: {
    grossSalesKes: number;
    completedSalesKes?: number;
    heldPendingKes?: number;
    underDisputeKes?: number;
    netAfterCommissionKes: number;
    commissionRate?: number;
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

  // Manual delivery config form
  const [defaultFeeKes, setDefaultFeeKes] = useState('350');
  const [estimatedWindow, setEstimatedWindow] = useState('1–3 business days');
  const [collectionAvailable, setCollectionAvailable] = useState(false);

  // Dispatch & OTP inputs per sub-order
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [dispatchMethod, setDispatchMethod] = useState<'boda_boda' | 'local_driver' | 'courier' | 'self_delivery' | 'customer_collection'>('boda_boda');
  const [riderName, setRiderName] = useState('');
  const [riderPhone, setRiderPhone] = useState('');
  const [courierCompany, setCourierCompany] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [otpInputBySub, setOtpInputBySub] = useState<Record<string, string>>({});
  const [disputeReplyById, setDisputeReplyById] = useState<Record<string, string>>({});

  const load = () => {
    if (!user) return;
    setLoading(true);
    apiFetch<SellerDashboardPayload>('/api/seller/me')
      .then((res) => {
        setData(res);
        if (res.deliveryConfig) {
          setDefaultFeeKes(String(res.deliveryConfig.defaultFeeKes));
          setEstimatedWindow(res.deliveryConfig.estimatedDeliveryTime);
          setCollectionAvailable(res.deliveryConfig.collectionAvailable);
        }
      })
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

  const handleSaveDeliveryConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/seller/delivery-config', {
        method: 'PUT',
        json: {
          countiesServed: data?.deliveryConfig?.countiesServed || ['Nairobi'],
          zones: data?.deliveryConfig?.zones || [
            { county: 'Nairobi', townOrZone: 'CBD / Westlands', feeKes: Number(defaultFeeKes) || 250, estimatedDays: estimatedWindow },
          ],
          defaultFeeKes: Number(defaultFeeKes) || 350,
          sameDayAvailable: false,
          nextDayAvailable: true,
          collectionAvailable,
          collectionInstructions: '',
          estimatedDeliveryTime: estimatedWindow.trim() || '1–3 business days',
        },
      });
      toast('Manual delivery settings saved.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save delivery settings.', 'error');
    }
  };

  const handleSubOrderAction = async (
    subOrderId: string,
    action: 'accept' | 'reject' | 'pack' | 'ready_for_collection' | 'dispatch',
    extra?: Record<string, unknown>
  ) => {
    try {
      await apiFetch(`/api/seller/sub-orders/${subOrderId}/action`, {
        method: 'POST',
        json: { action, ...extra },
      });
      toast(`Shipment updated: ${action.replace(/_/g, ' ')}.`, 'success');
      setDispatchingId(null);
      setRiderName('');
      setRiderPhone('');
      setCourierCompany('');
      setTrackingNumber('');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleVerifyOtp = async (subOrderId: string) => {
    const otp = (otpInputBySub[subOrderId] || '').trim();
    if (!/^\d{6}$/.test(otp)) {
      toast('Enter the buyer’s 6-digit Delivery OTP.', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ note: string }>(`/api/seller/sub-orders/${subOrderId}/verify-otp`, {
        method: 'POST',
        json: { otp },
      });
      toast(res.note, 'success');
      setOtpInputBySub((prev) => ({ ...prev, [subOrderId]: '' }));
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'OTP verification failed.', 'error');
    }
  };

  const handleDisputeReply = async (disputeId: string) => {
    const note = (disputeReplyById[disputeId] || '').trim();
    if (note.length < 5) {
      toast('Enter a response note first.', 'error');
      return;
    }
    try {
      await apiFetch(`/api/disputes/${disputeId}/evidence`, {
        method: 'POST',
        json: { note, evidence: [] },
      });
      setDisputeReplyById((prev) => ({ ...prev, [disputeId]: '' }));
      toast('Seller response recorded for admin review.', 'success');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not send response.', 'error');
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
          Applications are reviewed by KLADI administrators. Default commission is 5% on product subtotal only (delivery fees excluded).
        </p>
        <form onSubmit={handleApply} className="kladi-glass-medium rounded-2xl p-6 sm:p-8 space-y-4">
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
  const subOrders = data.subOrders || [];
  const disputes = data.disputes || [];
  const commissionPct = ((analytics?.commissionRate ?? seller.commissionRate ?? 0.05) * 100).toFixed(1).replace(/\.0$/, '');

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
      <div className="border-b border-[#DDD8CB] pb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">
            Seller Hub · {seller.status.replace(/_/g, ' ')} · KYC: {seller.verificationStatus} · Fee: {commissionPct}%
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
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Gross Sales</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{formatKes(analytics?.grossSalesKes || 0)}</p>
          <p className="text-[11px] text-[#5C655F] mt-1">Fee: {commissionPct}% (items only)</p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Available Balance</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{formatKes(seller.availableBalanceKes)}</p>
          <p className="text-[11px] text-[#5C655F] mt-1">
            Held: {formatKes(analytics?.heldPendingKes || 0)}
            {(analytics?.underDisputeKes || 0) > 0 ? ` · Disputed: ${formatKes(analytics?.underDisputeKes || 0)}` : ''}
          </p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Published Products</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{analytics?.publishedProductCount || 0}</p>
        </div>
        <div className="kladi-glass-medium rounded-2xl p-5">
          <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">Paid Shipments</p>
          <p className="text-2xl tabular-nums font-display text-[#3A4B41] mt-1">{analytics?.orderCount || 0}</p>
        </div>
      </div>

      {/* Products & Create */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 space-y-6 h-fit">
          <form onSubmit={handleCreateProduct} className="kladi-glass-medium rounded-2xl p-6 space-y-3">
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

          <form onSubmit={handleSaveDeliveryConfig} className="kladi-glass-medium rounded-2xl p-6 space-y-3">
            <h2 className="font-display text-2xl text-[#3A4B41]">Manual Delivery Settings</h2>
            <p className="text-xs text-[#5C655F]">
              Arrange delivery via boda boda, driver, courier, or collection. Delivery fees are excluded from KLADI&apos;s {commissionPct}% fee.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#5C655F] mb-1">Default Fee (KES)</label>
                <input type="number" min="0" value={defaultFeeKes} onChange={(e) => setDefaultFeeKes(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
              </div>
              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#5C655F] mb-1">Est. Delivery Time</label>
                <input value={estimatedWindow} onChange={(e) => setEstimatedWindow(e.target.value)} className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]" />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#222B26]">
              <input type="checkbox" checked={collectionAvailable} onChange={(e) => setCollectionAvailable(e.target.checked)} />
              Customer collection / pickup available
            </label>
            <button type="submit" className="w-full border border-[#3A4B41] text-[#3A4B41] py-2 text-xs font-medium hover:bg-[#EFECE3]">
              Save Delivery Settings
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 space-y-6">
          <div className="kladi-glass-medium rounded-2xl p-6">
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

          <div className="kladi-glass-medium rounded-2xl p-6">
            <h2 className="font-display text-2xl text-[#3A4B41] mb-1">Paid Shipments ({subOrders.length})</h2>
            <p className="text-xs text-[#5C655F] mb-4">
              Only verified paid orders appear here. Ask the buyer for their 6-digit Delivery OTP upon handover to start the 24h inspection window.
            </p>
            {subOrders.length === 0 ? (
              <p className="text-sm text-[#5C655F]">No paid shipments awaiting fulfilment.</p>
            ) : (
              <div className="space-y-4">
                {subOrders.map((so) => (
                  <div key={so.id} className="border border-[#DDD8CB] bg-[#F7F5EF] p-4 space-y-2.5 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#222B26]">
                          {so.subOrderNumber} · <span className="uppercase text-xs text-[#3A4B41]">{so.status.replace(/_/g, ' ')}</span>
                        </p>
                        <p className="text-xs text-[#5C655F]">
                          {so.items.map((i) => `${i.titleSnapshot} ×${i.quantity}`).join(', ')}
                        </p>
                        <p className="text-xs text-[#5C655F]">
                          Expected earnings: {formatKes(so.sellerEarningsKes)} + {formatKes(so.deliveryFeeKes)} delivery · Hold: {so.holdingStatus.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {so.status === 'paid' && (
                          <>
                            <button type="button" onClick={() => handleSubOrderAction(so.id, 'accept')} className="border border-[#3A4B41] text-[#3A4B41] px-2.5 py-1 text-xs">Accept</button>
                            <button type="button" onClick={() => handleSubOrderAction(so.id, 'reject', { reason: 'Out of stock' })} className="border border-[#6F2929] text-[#6F2929] px-2.5 py-1 text-xs">Reject</button>
                          </>
                        )}
                        {['paid', 'accepted'].includes(so.status) && (
                          <button type="button" onClick={() => handleSubOrderAction(so.id, 'pack')} className="border border-[#DDD8CB] bg-white px-2.5 py-1 text-xs hover:border-[#3A4B41]">Pack</button>
                        )}
                        {['accepted', 'packed'].includes(so.status) && (
                          <button type="button" onClick={() => handleSubOrderAction(so.id, 'ready_for_collection')} className="border border-[#DDD8CB] bg-white px-2.5 py-1 text-xs hover:border-[#3A4B41]">Ready</button>
                        )}
                        {['paid', 'accepted', 'packed', 'ready_for_collection'].includes(so.status) && (
                          <button type="button" onClick={() => setDispatchingId(dispatchingId === so.id ? null : so.id)} className="bg-[#3A4B41] text-[#F7F5EF] px-2.5 py-1 text-xs">
                            Dispatch
                          </button>
                        )}
                      </div>
                    </div>

                    {dispatchingId === so.id && (
                      <div className="border-t border-[#DDD8CB] pt-3 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <select
                            value={dispatchMethod}
                            onChange={(e) => setDispatchMethod(e.target.value as typeof dispatchMethod)}
                            className="border border-[#DDD8CB] bg-white px-2.5 py-1.5 text-xs"
                          >
                            <option value="boda_boda">Boda Boda</option>
                            <option value="local_driver">Local Driver</option>
                            <option value="courier">Courier Service</option>
                            <option value="self_delivery">Self Delivery</option>
                            <option value="customer_collection">Customer Collection</option>
                          </select>
                          <input placeholder="Rider name" value={riderName} onChange={(e) => setRiderName(e.target.value)} className="border border-[#DDD8CB] bg-white px-2.5 py-1.5 text-xs" />
                          <input placeholder="Rider phone" value={riderPhone} onChange={(e) => setRiderPhone(e.target.value)} className="border border-[#DDD8CB] bg-white px-2.5 py-1.5 text-xs" />
                          <input placeholder="Courier / Tracking ref" value={courierCompany} onChange={(e) => setCourierCompany(e.target.value)} className="border border-[#DDD8CB] bg-white px-2.5 py-1.5 text-xs" />
                          <input placeholder="Waybill / Tracking #" value={trackingNumber} onChange={(e) => setTrackingNumber(e.target.value)} className="border border-[#DDD8CB] bg-white px-2.5 py-1.5 text-xs sm:col-span-2" />
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleSubOrderAction(so.id, 'dispatch', {
                              deliveryMethod: dispatchMethod,
                              riderName: riderName || undefined,
                              riderPhone: riderPhone || undefined,
                              courierCompany: courierCompany || undefined,
                              trackingNumber: trackingNumber || undefined,
                            })
                          }
                          className="bg-[#3A4B41] text-[#F7F5EF] px-4 py-1.5 text-xs"
                        >
                          Save Dispatch Details
                        </button>
                      </div>
                    )}

                    {['dispatched', 'in_transit', 'out_for_delivery', 'accepted', 'packed', 'ready_for_collection'].includes(so.status) && (
                      <div className="flex gap-2 pt-1">
                        <input
                          maxLength={6}
                          placeholder="Buyer 6-digit OTP"
                          value={otpInputBySub[so.id] || ''}
                          onChange={(e) => setOtpInputBySub((prev) => ({ ...prev, [so.id]: e.target.value.replace(/\D/g, '') }))}
                          className="border border-[#DDD8CB] bg-white px-2.5 py-1 text-xs w-40 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleVerifyOtp(so.id)}
                          className="border border-[#3A4B41] text-[#3A4B41] px-3 py-1 text-xs hover:bg-[#EFECE3]"
                        >
                          Verify Delivery OTP
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {disputes.length > 0 && (
            <div className="kladi-glass-medium rounded-2xl p-6 space-y-3">
              <h2 className="font-display text-2xl text-[#3A4B41]">Disputes ({disputes.length})</h2>
              {disputes.map((d) => (
                <div key={d.id} className="border border-[#DDD8CB] bg-[#F7F5EF] p-3 space-y-2 text-xs">
                  <p className="font-medium text-[#222B26]">
                    {d.subOrderNumber} · {d.category.replace(/_/g, ' ')} · <span className="uppercase">{d.status.replace(/_/g, ' ')}</span>
                  </p>
                  <p className="text-[#5C655F]">{d.description}</p>
                  {d.sellerResponse && <p className="text-[#3A4B41]">Your reply: {d.sellerResponse}</p>}
                  {(d.status === 'open' || d.status === 'under_review') && (
                    <div className="flex gap-2">
                      <input
                        placeholder="Add seller response / proof note..."
                        value={disputeReplyById[d.id] || ''}
                        onChange={(e) => setDisputeReplyById((prev) => ({ ...prev, [d.id]: e.target.value }))}
                        className="flex-1 border border-[#DDD8CB] bg-white px-2.5 py-1 text-xs"
                      />
                      <button type="button" onClick={() => handleDisputeReply(d.id)} className="border border-[#3A4B41] text-[#3A4B41] px-3 py-1 text-xs">
                        Reply
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="kladi-glass-medium rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-2xl text-[#3A4B41]">M-Pesa Payouts</h2>
            <p className="text-xs text-[#5C655F]">
              Destinations: {data.destinations.length ? data.destinations.map((d) => d.maskedDestination).join(', ') : 'None saved'} · Only released available balance may be withdrawn. Payouts run in sandbox simulation until live payout credentials are activated.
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
