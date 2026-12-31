import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Trash2 } from 'lucide-react';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from '../components/Layout';

const KENYA_COUNTIES = [
  'Nairobi',
  'Mombasa',
  'Kisumu',
  'Nakuru',
  'Kiambu',
  'Uasin Gishu',
  'Kajiado',
  'Machakos',
  'Nyeri',
  'Laikipia',
];

export function CartPage() {
  const { user } = useAuth();
  const { items, subtotalKes, updateQuantity, removeItem, toast } = useCart();

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Your Shopping Bag</h1>
        <p className="text-sm text-[#5C655F] mb-6">Sign in to save items to your bag and check out.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41] border-b border-[#DDD8CB] pb-5 mb-8">
        Shopping Bag
      </h1>

      {items.length === 0 ? (
        <div className="kladi-glass-medium rounded-2xl p-12 text-center">
          <p className="text-sm text-[#5C655F] mb-5">Your bag is currently empty.</p>
          <Link to="/marketplace" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm">
            Explore Marketplace
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          <div className="lg:col-span-8 space-y-5">
            {items.map((item) => (
              <div
                key={item.id}
                className="kladi-glass-medium rounded-2xl p-4 flex flex-col sm:flex-row gap-5 items-start sm:items-center"
              >
                <Link to={`/product/${item.productId}`} className="w-28 h-24 shrink-0 bg-[#EFECE3] overflow-hidden">
                  <ProductImage src={item.image} alt={item.title} className="w-full h-full object-cover" />
                </Link>
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">{item.sellerShopName}</p>
                  <Link to={`/product/${item.productId}`} className="font-display text-2xl text-[#222B26] hover:text-[#3A4B41]">
                    {item.title}
                  </Link>
                  <p className="text-xs text-[#5C655F] mt-0.5">
                    Size {item.size} · {item.color} · {formatKes(item.unitPriceKes)}
                  </p>
                </div>
                <div className="flex items-center gap-4 self-end sm:self-center">
                  <div className="flex items-center border border-[#DDD8CB]">
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.id, Math.max(0, item.quantity - 1)).catch((e) => toast(e.message, 'error'))}
                      className="px-2.5 py-1.5 text-sm hover:bg-[#EFECE3]"
                    >
                      −
                    </button>
                    <span className="px-3 text-sm tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateQuantity(item.id, item.quantity + 1).catch((e) => toast(e.message, 'error'))}
                      className="px-2.5 py-1.5 text-sm hover:bg-[#EFECE3]"
                    >
                      +
                    </button>
                  </div>
                  <span className="text-sm tabular-nums font-medium text-[#3A4B41] w-24 text-right">
                    {formatKes(item.lineTotalKes)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label="Remove item"
                    className="text-[#5C655F] hover:text-[#6F2929]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <aside className="lg:col-span-4 kladi-glass-medium rounded-2xl p-6 h-fit space-y-5">
            <h2 className="font-display text-2xl text-[#3A4B41]">Order Summary</h2>
            <div className="space-y-2 text-sm border-y border-[#DDD8CB] py-4">
              <div className="flex justify-between">
                <span className="text-[#5C655F]">Subtotal</span>
                <span className="tabular-nums">{formatKes(subtotalKes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C655F]">Delivery (Kenya)</span>
                <span className="text-xs text-[#5C655F]">Calculated at checkout</span>
              </div>
            </div>
            <Link
              to="/checkout"
              className="w-full bg-[#3A4B41] text-[#F7F5EF] py-3 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#2B3830]"
            >
              Proceed to Checkout <ArrowRight className="w-4 h-4" />
            </Link>
          </aside>
        </div>
      )}
    </div>
  );
}

export function CheckoutPage() {
  const { user } = useAuth();
  const { items, subtotalKes, refreshCart, toast } = useCart();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(user?.displayName || '');
  const [phoneKe, setPhoneKe] = useState(user?.phoneKe || '');
  const [county, setCounty] = useState('Nairobi');
  const [address, setAddress] = useState('');
  const [method, setMethod] = useState<'mpesa_stk' | 'intasend' | 'bank_transfer' | 'sandbox_mock'>('mpesa_stk');
  const [submitting, setSubmitting] = useState(false);
  const [quote, setQuote] = useState<{
    groups: Array<{
      sellerId: string;
      sellerShopName: string;
      subtotalKes: number;
      deliveryFeeKes: number;
      estimatedDelivery: string;
    }>;
    subtotalKes: number;
    totalDeliveryFeeKes: number;
    totalPayableKes: number;
  } | null>(null);
  const [result, setResult] = useState<{
    orderNumber: string;
    totalKes: number;
    providerRef?: string;
    providerEnv?: string;
    notice?: string;
  } | null>(null);

  const idempotencyKey = useMemo(() => `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`, []);
  const fallbackDeliveryFee = county.toLowerCase() === 'nairobi' ? 250 : 500;
  const deliveryFee = quote ? quote.totalDeliveryFeeKes : fallbackDeliveryFee;
  const totalKes = quote ? quote.totalPayableKes : subtotalKes + deliveryFee;

  React.useEffect(() => {
    if (!user || items.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    apiFetch<{
      groups: Array<{
        sellerId: string;
        sellerShopName: string;
        subtotalKes: number;
        deliveryFeeKes: number;
        estimatedDelivery: string;
      }>;
      subtotalKes: number;
      totalDeliveryFeeKes: number;
      totalPayableKes: number;
    }>('/api/checkout/quote', {
      method: 'POST',
      json: { county },
    })
      .then((res) => {
        if (!cancelled) setQuote(res);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [user, county, items.length, subtotalKes]);

  if (!user) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center">
        <h1 className="font-display text-4xl text-[#3A4B41] mb-3">Checkout</h1>
        <p className="text-sm text-[#5C655F] mb-6">Please sign in to place an order.</p>
        <Link to="/auth" className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-3 text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  if (result) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16">
        <div className="kladi-glass-medium rounded-2xl p-8 sm:p-10 space-y-5">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#5C655F]">Order Created</p>
          <h1 className="font-display text-4xl text-[#3A4B41]">Receipt #{result.orderNumber}</h1>
          <p className="text-sm text-[#222B26]">
            Total due: <strong className="tabular-nums">{formatKes(result.totalKes)}</strong>
            {result.providerRef ? ` · Ref: ${result.providerRef}` : ''}
            {result.providerEnv ? ` (${result.providerEnv})` : ''}
          </p>
          <div className="bg-[#EFECE3] border border-[#DDD8CB] p-4 text-xs text-[#222B26] leading-relaxed">
            {result.notice ||
              'Order recorded in sandbox mode. Open Orders to simulate payment verification, view your Delivery OTP, and test buyer protection.'}
          </div>
          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={() => navigate('/orders')}
              className="bg-[#3A4B41] text-[#F7F5EF] px-6 py-2.5 text-sm"
            >
              View Orders
            </button>
            <Link to="/marketplace" className="border border-[#3A4B41] text-[#3A4B41] px-6 py-2.5 text-sm">
              Continue Shopping
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        order: { orderNumber: string; totalKes: number };
        payment?: { providerRef: string; providerEnv: string } | null;
        paymentNotice?: string;
      }>('/api/orders', {
        method: 'POST',
        json: {
          idempotencyKey,
          shippingFullName: fullName,
          shippingPhoneKe: phoneKe,
          shippingCounty: county,
          shippingAddress: address,
          paymentMethod: method,
        },
      });
      await refreshCart();
      setResult({
        orderNumber: res.order.orderNumber,
        totalKes: res.order.totalKes,
        providerRef: res.payment?.providerRef,
        providerEnv: res.payment?.providerEnv,
        notice: res.paymentNotice,
      });
      toast('Order created successfully.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Checkout failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 className="font-display text-4xl sm:text-5xl text-[#3A4B41] border-b border-[#DDD8CB] pb-5 mb-8">
        Checkout
      </h1>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <form onSubmit={handleSubmit} className="lg:col-span-7 kladi-glass-medium rounded-2xl p-6 sm:p-8 space-y-5">
          <h2 className="font-display text-2xl text-[#3A4B41]">Delivery Details (Kenya)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1.5">Full Name</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full border border-[#DDD8CB] px-3 py-2.5 text-sm bg-[#F7F5EF]"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1.5">M-Pesa / Phone</label>
              <input
                required
                placeholder="0712345678"
                value={phoneKe}
                onChange={(e) => setPhoneKe(e.target.value)}
                className="w-full border border-[#DDD8CB] px-3 py-2.5 text-sm bg-[#F7F5EF]"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1.5">County</label>
              <select
                value={county}
                onChange={(e) => setCounty(e.target.value)}
                className="w-full border border-[#DDD8CB] px-3 py-2.5 text-sm bg-[#F7F5EF]"
              >
                {KENYA_COUNTIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.1em] text-[#5C655F] mb-1.5">Street / Estate</label>
              <input
                required
                placeholder="Westlands, Woodvale Lane"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full border border-[#DDD8CB] px-3 py-2.5 text-sm bg-[#F7F5EF]"
              />
            </div>
          </div>

          <div className="border-t border-[#DDD8CB] pt-5 space-y-3">
            <h2 className="font-display text-2xl text-[#3A4B41]">Payment Method</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  { id: 'mpesa_stk', title: 'M-Pesa STK Push', sub: 'Safaricom Daraja (Sandbox)' },
                  { id: 'intasend', title: 'IntaSend Checkout', sub: 'Pending Provider Activation' },
                  { id: 'bank_transfer', title: 'Bank Transfer', sub: 'Sandbox Reference Only' },
                  { id: 'sandbox_mock', title: 'Sandbox Test Payment', sub: 'Test Paid / Failed Flow' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMethod(opt.id)}
                  className={`p-3 text-left border text-sm transition-colors ${
                    method === opt.id
                      ? 'border-[#3A4B41] bg-[#3A4B41]/5'
                      : 'border-[#DDD8CB] bg-[#F7F5EF] hover:border-[#3A4B41]/60'
                  }`}
                >
                  <div className="font-medium text-[#222B26]">{opt.title}</div>
                  <span className="block text-xs text-[#5C655F] font-normal mt-0.5">{opt.sub}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-[#4A534E] bg-[#EFECE3] border border-[#DDD8CB] p-3 leading-relaxed rounded">
              <strong>Secure Payment &amp; No Hidden Fees:</strong> KLADI never stores raw card numbers, CVVs, or
              M-Pesa PINs on its servers. Payments are offloaded to PCI-DSS-compliant gateways or Safaricom Daraja STK
              Push (with AVS, CVV, and 3D Secure required once card rails are activated). Buyers pay KES 0 in hidden
              KLADI commission. Currently running in sandbox mode — see our{' '}
              <Link to="/refunds" className="underline text-[#3A4B41] font-medium">Refund Policy</Link> and{' '}
              <Link to="/terms" className="underline text-[#3A4B41] font-medium">Terms of Service</Link>.
            </p>
          </div>

          <button
            type="submit"
            disabled={submitting || items.length === 0}
            className="w-full bg-[#3A4B41] text-[#F7F5EF] py-3.5 text-sm font-medium hover:bg-[#2B3830] disabled:opacity-50"
          >
            {submitting ? 'Creating Order...' : `Place Order · ${formatKes(totalKes)}`}
          </button>
        </form>

        <aside className="lg:col-span-5 kladi-glass-medium rounded-2xl p-6 h-fit space-y-4">
          <h2 className="font-display text-2xl text-[#3A4B41]">Summary</h2>
          <div className="space-y-3 border-b border-[#DDD8CB] pb-4">
            {items.map((item) => (
              <div key={item.id} className="flex justify-between text-sm">
                <span className="text-[#222B26]">
                  {item.title} × {item.quantity} ({item.size})
                </span>
                <span className="tabular-nums text-[#5C655F]">{formatKes(item.lineTotalKes)}</span>
              </div>
            ))}
          </div>
          {quote && quote.groups.length > 0 && (
            <div className="space-y-2 border-b border-[#DDD8CB] pb-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-[#5C655F]">
                Shipments by Seller ({quote.groups.length})
              </p>
              {quote.groups.map((g) => (
                <div key={g.sellerId} className="flex justify-between text-xs text-[#222B26]">
                  <span>
                    {g.sellerShopName} · <span className="text-[#5C655F]">{g.estimatedDelivery}</span>
                  </span>
                  <span className="tabular-nums text-[#5C655F]">{formatKes(g.deliveryFeeKes)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-[#5C655F]">Subtotal</span>
              <span className="tabular-nums">{formatKes(subtotalKes)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5C655F]">Delivery ({county})</span>
              <span className="tabular-nums">{formatKes(deliveryFee)}</span>
            </div>
            <div className="flex justify-between text-xs text-[#5C655F]">
              <span>Buyer Platform Fee</span>
              <span className="tabular-nums">{formatKes(0)}</span>
            </div>
            <div className="flex justify-between font-medium text-base text-[#3A4B41] border-t border-[#DDD8CB] pt-3">
              <span>Total</span>
              <span className="tabular-nums">{formatKes(totalKes)}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
